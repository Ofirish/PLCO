const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function boot(page, spec) {
  await page.setViewport({ width: spec.w, height: spec.h, deviceScaleFactor: 1, hasTouch: !!spec.touch, isMobile: !!spec.touch });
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

function flowAnimations() {
  const flowSel = ".wire, .rail, .plc-wire, .device .rotor, .device .glow, .belt, .bottle";
  return document.getAnimations().filter((anim) => {
    const node = anim.effect && anim.effect.target;
    if (!node || !node.closest) return false;
    if (anim.playState !== "running") return false;
    return node.matches(flowSel) || !!node.closest(".wire, .rail, .plc-wire, .device, .belt");
  }).map((anim) => {
    const node = anim.effect.target;
    return (node.className && node.className.baseVal) || node.className || node.tagName;
  });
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

  await boot(page, { w: 1366, h: 768 });
  assert(await page.evaluate(() => window.PLC.state.theme) === "bw", "default theme stays B&W");
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("color");
    window.PLC.loadTemplate(2);
  });
  await new Promise((r) => setTimeout(r, 250));
  const theme = await page.evaluate(() => {
    const input = document.querySelector("#world .elem.kind-in");
    const output = document.querySelector("#world .elem.kind-out");
    return {
      theme: document.documentElement.dataset.theme,
      input: input ? getComputedStyle(input).borderTopColor : "",
      output: output ? getComputedStyle(output).borderTopColor : "",
      settings: !!document.getElementById("btnTheme")
    };
  });
  assert(theme.theme === "color" && theme.settings, "Colorful theme is active and Theme is listed in the menu");
  assert(theme.input !== theme.output, "Colorful theme gives inputs and outputs different colours: " + JSON.stringify(theme));

  const paused = await page.evaluate(flowAnimations);
  assert(paused.length === 0, "paused mode has no flow animations: " + paused.join(", "));

  await page.evaluate(() => window.PLC.setEditMode(true));
  await new Promise((r) => setTimeout(r, 80));
  const editing = await page.evaluate(flowAnimations);
  assert(editing.length === 0, "Edit Mode has no flow animations: " + editing.join(", "));
  await page.evaluate(() => window.PLC.setEditMode(false));

  await page.evaluate(() => {
    window.PLC.setTag("Start", true);
    window.PLC.state.runAnyway = true;
    window.PLC.state.running = true;
  });
  await page.click("#btnRun");
  await page.evaluate(() => {
    if (!window.PLC.state.running) {
      window.PLC.state.running = true;
      window.PLC.setTag("Start", true);
    }
  });
  // Ensure a real run with an energized seal-in.
  await page.evaluate(() => {
    window.PLC.state.running = false;
  });
  await page.evaluate(() => {
    window.PLC.setTag("Start", true);
    window.PLC.setTag("Motor", false);
  });
  await page.click("#btnRun");
  await new Promise((r) => setTimeout(r, 200));
  const running = await page.evaluate(() => {
    const anims = document.getAnimations().filter((anim) => anim.playState === "running");
    const hot = [...document.querySelectorAll("#world .wire.hot, #world .rail.hot")];
    const cold = [...document.querySelectorAll("#world .wire:not(.hot), #world .rail:not(.hot)")];
    const hotAnimated = hot.filter((node) => node.getAnimations().some((a) => a.playState === "running") || getComputedStyle(node, "::after").animationName !== "none");
    const coldAnimated = cold.filter((node) => node.getAnimations().some((a) => a.playState === "running") || (node.classList.contains("wire") && getComputedStyle(node, "::after").animationName !== "none" && getComputedStyle(node, "::after").animationName !== ""));
    return {
      running: window.PLC.state.running,
      motor: window.PLC.getTag("Motor"),
      animCount: anims.length,
      hot: hot.length,
      hotAnimated: hotAnimated.length,
      coldAnimated: coldAnimated.length
    };
  });
  assert(running.running, "Run started for the flow check");
  assert(running.hot > 0 && running.hotAnimated > 0, "running energized paths have flow animation: " + JSON.stringify(running));
  assert(running.coldAnimated === 0, "de-energized paths do not animate: " + JSON.stringify(running));

  await page.evaluate(() => {
    window.PLC.setTag("Start", true);
    window.PLC.state.running = true;
  });
  await new Promise((r) => setTimeout(r, 250));
  await page.screenshot({ path: ART + "/plco_v1160_color_run_1366x768_he.png" });

  await boot(page, { w: 1024, h: 768, touch: true });
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("color");
    window.PLC.loadTemplate(2);
  });
  await new Promise((r) => setTimeout(r, 250));
  await page.screenshot({ path: ART + "/plco_v1160_color_tablet_1024x768_he.png" });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1160_THEME_FLOW_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
