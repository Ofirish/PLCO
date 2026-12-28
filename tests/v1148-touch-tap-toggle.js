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
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, needle);
}

async function tapToggleCycle(page, label) {
  const start = await elemCenter(page, "Start");
  assert(start, label + " Start contact visible");
  await page.evaluate(() => {
    if (!window.__runningWanted) window.PLC.loadTemplate(2);
    window.PLC.setTag("Start", false);
    window.PLC.setTag("Motor", false);
    window.PLC.state.heldOutputs = { Motor: false };
    window.PLC.state.running = window.__runningWanted;
  });
  await new Promise((r) => setTimeout(r, 180));
  const startReady = await elemCenter(page, "Start");
  start.x = startReady.x;
  start.y = startReady.y;
  await page.touchscreen.tap(start.x, start.y);
  await new Promise((r) => setTimeout(r, 80));
  const on = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start"));
    const motor = [...document.querySelectorAll("#world .elem.coil")].find((n) => n.innerText.includes("Motor"));
    return {
      value: window.PLC.getTag("Start"),
      motor: window.PLC.getTag("Motor"),
      bitOn: !!(node && node.classList.contains("bit-on")),
      meta: node ? (node.querySelector(".meta") || {}).textContent : "",
      hot: !!(node && node.classList.contains("hot")),
      motorHot: !!(motor && motor.classList.contains("hot")),
      scan: window.PLC.state.scanCount,
      running: window.PLC.state.running
    };
  });
  assert(on.value === true, label + " tap turns Start ON, got " + JSON.stringify(on));
  assert(on.bitOn && /פועל|ON/i.test(on.meta), label + " Start contact shows its ON state");
  if (!on.running) {
    assert(on.motor === false, label + " paused tap does not energize Motor");
  }
  await new Promise((r) => setTimeout(r, 300));
  assert(await page.evaluate(() => window.PLC.getTag("Start")) === true, label + " Start stays ON after 300ms");

  const startAgain = await elemCenter(page, "Start");
  await page.touchscreen.tap(startAgain.x, startAgain.y);
  await new Promise((r) => setTimeout(r, 80));
  const off = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start"));
    return { value: window.PLC.getTag("Start"), bitOn: !!(node && node.classList.contains("bit-on")), meta: node ? node.querySelector(".meta").textContent : "" };
  });
  assert(off.value === false, label + " second tap turns Start OFF");
  assert(!off.bitOn && /כבוי|OFF/i.test(off.meta), label + " Start contact shows its OFF state");
  await new Promise((r) => setTimeout(r, 300));
  assert(await page.evaluate(() => window.PLC.getTag("Start")) === false, label + " Start stays OFF after 300ms");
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
  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.14.12", "version");

  await page.evaluate(() => {
    window.PLC.loadTemplate(2);
    window.PLC.setEditMode(false);
    window.__runningWanted = false;
    window.PLC.state.running = false;
  });
  await new Promise((r) => setTimeout(r, 220));
  await tapToggleCycle(page, "edit off paused");

  await page.evaluate(() => {
    window.__runningWanted = true;
    window.PLC.state.running = true;
  });
  await tapToggleCycle(page, "edit off running");

  await page.evaluate(() => {
    window.PLC.setEditMode(true);
    window.__runningWanted = false;
    window.PLC.state.running = false;
  });
  await new Promise((r) => setTimeout(r, 120));
  await tapToggleCycle(page, "edit on paused");

  await page.evaluate(() => {
    window.__runningWanted = true;
    window.PLC.state.running = true;
  });
  await tapToggleCycle(page, "edit on running");

  await page.evaluate(() => {
    window.PLC.setEditMode(false);
    window.PLC.state.running = false;
    window.PLC.setTag("Start", false);
  });
  const start = await elemCenter(page, "Start");
  await page.evaluate(({ x, y }) => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start"));
    const fire = (type, cx, cy) => node.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch",
      clientX: cx, clientY: cy, button: 0, buttons: type === "pointerup" ? 0 : 1
    }));
    fire("pointerdown", x, y);
    fire("pointermove", x + 10, y + 4);
    fire("pointerup", x + 10, y + 4);
  }, start);
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.evaluate(() => window.PLC.getTag("Start")) === true, "touch tap with 10px drift still toggles ON");

  await page.evaluate(() => window.PLC.setTag("Start", false));
  const startAfterDrift = await elemCenter(page, "Start");
  await page.mouse.click(startAfterDrift.x, startAfterDrift.y);
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.evaluate(() => window.PLC.getTag("Start")) === true, "mouse click still toggles ON");

  await page.evaluate(() => window.PLC.setTag("Start", false));
  const startForLong = await elemCenter(page, "Start");
  await page.touchscreen.touchStart(startForLong.x, startForLong.y);
  await new Promise((r) => setTimeout(r, 520));
  await page.touchscreen.touchEnd();
  await new Promise((r) => setTimeout(r, 80));
  const longPress = await page.evaluate(() => ({
    open: !document.getElementById("elemMenu").hidden,
    start: window.PLC.getTag("Start")
  }));
  assert(longPress.open, "long press opens the component menu");
  assert(longPress.start === false, "long press does not toggle Start");
  await page.click("#elemCancel");

  const startForPan = await elemCenter(page, "Start");
  const panBefore = await page.evaluate(() => ({ x: window.PLC.state.panX, y: window.PLC.state.panY, start: window.PLC.getTag("Start") }));
  await page.touchscreen.touchStart(startForPan.x, startForPan.y);
  await page.touchscreen.touchMove(startForPan.x + 48, startForPan.y + 36);
  await page.touchscreen.touchEnd();
  await new Promise((r) => setTimeout(r, 80));
  const panAfter = await page.evaluate(() => ({ x: window.PLC.state.panX, y: window.PLC.state.panY, start: window.PLC.getTag("Start") }));
  assert(panAfter.start === panBefore.start, "canvas drag does not toggle Start");
  assert(Math.hypot(panAfter.x - panBefore.x, panAfter.y - panBefore.y) > 8, "canvas drag still pans");
  await page.screenshot({ path: ART + "/plco_v1148_touch_tap_1024x768.png" });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1148_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
