const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function isBlue(value) {
  const m = String(value || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return false;
  const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
  return b > r + 30 && b > g + 20 && b > 80;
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

async function centerOf(page, pred) {
  return page.evaluate((kind) => {
    const nodes = [...document.querySelectorAll("#world .elem")];
    const node = nodes.find((n) => {
      const text = n.innerText.replace(/\s+/g, " ");
      if (kind === "Start1") return text.includes("Start1");
      if (kind === "Stop1") return text.includes("Stop1");
      if (kind === "MotorCoil") return n.classList.contains("coil") && text.includes("Motor");
      if (kind === "MotorSeal") return !n.classList.contains("coil") && text.includes("Motor") && text.includes("] [");
      return false;
    });
    if (!node) return null;
    const pill = (kind === "Start1" || kind === "Stop1") ? node.querySelector(".state-pill") : null;
    const r = (pill || node).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, pred);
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
  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.16.0", "version");

  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("crt");
    window.PLC.loadTemplate(5);
    window.PLC.setEditMode(false);
    window.PLC.state.running = false;
  });
  await new Promise((r) => setTimeout(r, 250));

  const branchOff = await page.evaluate(() => {
    const tools = [...document.querySelectorAll("#world .leg-tools")];
    return {
      count: tools.length,
      visible: tools.filter((n) => getComputedStyle(n).display !== "none" && n.getClientRects().length).length,
      labels: tools.map((n) => n.innerText.replace(/\s+/g, " ").trim())
    };
  });
  assert(branchOff.visible === 0, "OR branch edit controls hidden while Edit Mode is OFF " + JSON.stringify(branchOff));

  const start1 = await centerOf(page, "Start1");
  assert(start1, "Start1 contact visible");
  assert(await page.evaluate(() => window.PLC.getTag("Start1")) === false, "Start1 begins OFF");
  await page.touchscreen.tap(start1.x, start1.y);
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.evaluate(() => window.PLC.getTag("Start1")) === true, "tapping Start1 turns it ON");
  const startAgain = await centerOf(page, "Start1");
  await page.touchscreen.tap(startAgain.x, startAgain.y);
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.evaluate(() => window.PLC.getTag("Start1")) === false, "tapping Start1 again turns it OFF");

  const stop1 = await centerOf(page, "Stop1");
  assert(stop1, "Stop1 contact visible");
  const stopBefore = await page.evaluate(() => window.PLC.getTag("Stop1"));
  await page.touchscreen.tap(stop1.x, stop1.y);
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.evaluate(() => window.PLC.getTag("Stop1")) === !stopBefore, "tapping Stop1 toggles the input");

  await page.evaluate(() => {
    window.PLC.setTag("Motor", false);
    const motor = window.PLC.state.tags.find((t) => t.name === "Motor");
    if (motor) motor.forced = false;
  });
  const coil = await centerOf(page, "MotorCoil");
  assert(coil, "Motor coil visible");
  await page.touchscreen.tap(coil.x, coil.y);
  await new Promise((r) => setTimeout(r, 80));
  const afterCoil = await page.evaluate(() => {
    const tag = window.PLC.state.tags.find((t) => t.name === "Motor");
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.classList.contains("coil") && n.innerText.includes("Motor"));
    const cs = node ? getComputedStyle(node) : null;
    return {
      value: window.PLC.getTag("Motor"),
      forced: !!(tag && tag.forced),
      selected: !!(node && node.classList.contains("selected")),
      outline: cs ? cs.outlineColor : "",
      outlineWidth: cs ? cs.outlineWidth : "",
      info: node ? getComputedStyle(node.querySelector(".info-badge")).opacity : ""
    };
  });
  assert(afterCoil.value === false && !afterCoil.forced, "tapping Motor coil does not toggle or force Motor " + JSON.stringify(afterCoil));
  assert(afterCoil.selected || afterCoil.outlineWidth !== "0px", "tapping a coil highlights it");
  assert(!isBlue(afterCoil.outline), "tapped coil has no blue selection frame " + afterCoil.outline);

  const seal = await centerOf(page, "MotorSeal");
  assert(seal, "Motor seal-in contact visible");
  await page.touchscreen.tap(seal.x, seal.y);
  await new Promise((r) => setTimeout(r, 80));
  const afterSeal = await page.evaluate(() => {
    const tag = window.PLC.state.tags.find((t) => t.name === "Motor");
    return { value: window.PLC.getTag("Motor"), forced: !!(tag && tag.forced) };
  });
  assert(afterSeal.value === false && !afterSeal.forced, "tapping Motor seal-in contact does not toggle or force Motor");

  await page.touchscreen.touchStart(coil.x, coil.y);
  await new Promise((r) => setTimeout(r, 520));
  await page.touchscreen.touchEnd();
  await new Promise((r) => setTimeout(r, 80));
  const menu = await page.evaluate(() => ({
    open: !document.getElementById("elemMenu").hidden,
    forceOn: !!document.getElementById("compForceOn"),
    forceOff: !!document.getElementById("compForceOff"),
    motor: window.PLC.getTag("Motor")
  }));
  assert(menu.open && menu.forceOn && menu.forceOff, "long press on Motor opens Force ON/OFF menu");
  assert(menu.motor === false, "long press does not toggle Motor");
  await page.screenshot({ path: ART + "/plco_v11410_motor_menu_1024x768.png" });
  await page.click("#elemCancel");

  await page.evaluate(() => window.PLC.setEditMode(true));
  await new Promise((r) => setTimeout(r, 150));
  const branchOn = await page.evaluate(() => {
    const tools = [...document.querySelectorAll("#world .leg-tools")];
    const text = tools.map((n) => n.innerText.replace(/[\u2066\u2067\u2068\u2069]/g, "").replace(/\s+/g, " ")).join(" | ");
    return {
      visible: tools.filter((n) => getComputedStyle(n).display !== "none" && n.getClientRects().length).length,
      text
    };
  });
  assert(branchOn.visible > 0, "OR branch edit controls visible while Edit Mode is ON");
  assert(/הוסף ענף OR|Add OR/.test(branchOn.text) && /\bOR\b/.test(branchOn.text), "Add OR and OR buttons are present " + branchOn.text);

  for (const theme of ["bw", "crt", "neon"]) {
    await page.evaluate((name) => {
      window.PLC.setTheme(name);
      window.PLC.setEditMode(false);
    }, theme);
    await new Promise((r) => setTimeout(r, 80));
    const start = await centerOf(page, "Start1");
    await page.touchscreen.tap(start.x, start.y);
    await new Promise((r) => setTimeout(r, 60));
    const frame = await page.evaluate(() => {
      const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start1"));
      const cs = getComputedStyle(node);
      return { outline: cs.outlineColor, width: cs.outlineWidth, selected: node.classList.contains("selected") };
    });
    assert(frame.selected || frame.width !== "0px", theme + " tap highlights the contact");
    assert(!isBlue(frame.outline), theme + " tap leaves no blue frame " + frame.outline);
  }
  await page.screenshot({ path: ART + "/plco_v11410_clean_view_1024x768.png" });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V11410_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
