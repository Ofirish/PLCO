const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function boot(page) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("plco.helpHintSeen", "1");
    localStorage.setItem("plco.tutorialDone", "1");
    localStorage.setItem("plco.menuExplain", "0");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC && document.getElementById("appVersion"));
}

async function elemCenter(page, needle) {
  return page.evaluate((text) => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes(text));
    const pill = node.querySelector(".state-pill");
    const r = (pill || node).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, needle);
}

(async () => {
  fs.mkdirSync(ART, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: "new",
    args: ["--no-sandbox", "--disable-gpu"]
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewport({ width: 1024, height: 768, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await boot(page);
  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.16.1", "version");

  await page.evaluate(() => {
    window.PLC.loadTemplate(2);
    window.PLC.state.running = false;
    window.PLC.state.plantOpen = true;
  });
  await page.evaluate(() => {
    document.getElementById("plantPanel").classList.add("open");
    document.getElementById("plantPanel").classList.remove("collapsed");
  });
  await new Promise((r) => setTimeout(r, 220));

  const start = await elemCenter(page, "Start");
  const scanBefore = await page.evaluate(() => window.PLC.state.scanCount);
  await page.touchscreen.tap(start.x, start.y);
  await new Promise((r) => setTimeout(r, 120));
  const pausedTap = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start"));
    const motor = [...document.querySelectorAll("#world .elem.coil")].find((n) => n.innerText.includes("Motor"));
    const plant = document.querySelector("[data-device='Motor']");
    const rotor = plant && plant.querySelector(".rotor");
    return {
      start: window.PLC.getTag("Start"),
      motor: window.PLC.getTag("Motor"),
      scan: window.PLC.state.scanCount,
      startOn: !!(node && node.classList.contains("bit-on")),
      startMeta: node ? node.querySelector(".meta").textContent : "",
      motorHot: !!(motor && motor.classList.contains("hot")),
      plantOn: !!(plant && plant.classList.contains("on")),
      rotorAnim: rotor ? getComputedStyle(rotor).animationName : "none"
    };
  });
  assert(pausedTap.start === true, "paused tap turns Start ON");
  assert(pausedTap.startOn && /פועל|ON/i.test(pausedTap.startMeta), "paused tap updates Start visual");
  assert(pausedTap.motor === false && !pausedTap.motorHot, "paused tap does not energize Motor");
  assert(pausedTap.scan === scanBefore, "paused tap does not advance scan count");
  assert(!pausedTap.plantOn, "paused tap does not turn on machine motor");

  const motor = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem.coil")].find((n) => n.innerText.includes("Motor"));
    const r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.touchscreen.tap(motor.x, motor.y);
  await new Promise((r) => setTimeout(r, 80));
  const coilTap = await page.evaluate(() => ({
    motor: window.PLC.getTag("Motor"),
    scan: window.PLC.state.scanCount,
    plantOn: !!document.querySelector("[data-device='Motor'].on")
  }));
  assert(coilTap.motor === false && coilTap.scan === scanBefore && !coilTap.plantOn, "paused coil tap does not run the ladder or spin the motor");

  await page.click("#btnStep");
  await new Promise((r) => setTimeout(r, 80));
  const stepped = await page.evaluate(() => ({
    motor: window.PLC.getTag("Motor"),
    scan: window.PLC.state.scanCount,
    motorHot: !![...document.querySelectorAll("#world .elem.coil")].find((n) => n.innerText.includes("Motor") && n.classList.contains("hot"))
  }));
  assert(stepped.scan === scanBefore + 1, "Step advances one scan");
  assert(stepped.motor === true, "Step energizes Motor from the current Start input");

  await page.evaluate(() => {
    if (!window.PLC.state.running) document.getElementById("btnRun").click();
  });
  await new Promise((r) => setTimeout(r, 250));
  const running = await page.evaluate(() => window.PLC.getTag("Motor"));
  assert(running === true, "Run keeps Motor energized while Start is sealed");

  await page.click("#btnRun");
  await new Promise((r) => setTimeout(r, 80));
  const paused = await page.evaluate(() => {
    const plant = document.querySelector("[data-device='Motor']");
    const rotor = plant && plant.querySelector(".rotor");
    return {
      running: window.PLC.state.running,
      motor: window.PLC.getTag("Motor"),
      plantOn: !!(plant && plant.classList.contains("on")),
      rotorAnim: rotor ? getComputedStyle(rotor).animationName : "none",
      bodyRunning: document.body.classList.contains("plc-running")
    };
  });
  assert(!paused.running && !paused.bodyRunning, "Pause leaves STOP mode");
  assert(paused.motor === true, "Pause holds the last Motor output");
  assert(paused.rotorAnim === "none", "Pause freezes motor animation, got " + paused.rotorAnim);
  await page.screenshot({ path: ART + "/plco_v1149_pause_freeze_1024x768.png" });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1149_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
