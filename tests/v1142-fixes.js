const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function parseRgb(value) {
  const m = String(value || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return null;
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
}

function isGray(value) {
  const c = parseRgb(value);
  if (!c) return true;
  return c.r === c.g && c.g === c.b;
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
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(2);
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
  await page.setViewport({ width: 1024, height: 768, deviceScaleFactor: 1 });
  await boot(page);

  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.16.1", "version badge");

  const bw = await page.evaluate(() => {
    const stage = getComputedStyle(document.querySelector(".stage"));
    const rail = document.querySelector(".rail.hot") || document.querySelector(".rail");
    const wire = document.querySelector(".wire.hot") || document.querySelector(".wire");
    const run = document.getElementById("btnRun");
    return {
      theme: document.documentElement.dataset.theme,
      body: getComputedStyle(document.body).backgroundColor,
      stage: stage.backgroundColor,
      stageImage: stage.backgroundImage,
      rail: rail ? getComputedStyle(rail).backgroundColor : "",
      wire: wire ? getComputedStyle(wire).backgroundColor : "",
      runBg: getComputedStyle(run).backgroundColor,
      runBorder: getComputedStyle(run).borderTopColor,
      runColor: getComputedStyle(run).color
    };
  });
  assert(bw.theme === "bw", "bw theme active");
  assert(isGray(bw.body) && isGray(bw.stage) && isGray(bw.rail) && isGray(bw.wire), "bw surfaces are grayscale " + JSON.stringify(bw));
  assert(isGray(bw.runBg) && isGray(bw.runBorder) && isGray(bw.runColor), "bw active button is grayscale " + JSON.stringify(bw));
  assert(bw.stageImage === "none", "bw stage has no CRT scanlines");

  await page.evaluate(() => window.PLC.setEditMode(true));
  await new Promise((r) => setTimeout(r, 120));
  const coil = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Motor") || n.innerText.includes("( )"));
    const r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(coil.x, coil.y);
  await new Promise((r) => setTimeout(r, 200));
  const selected = await page.evaluate(() => {
    const node = document.querySelector("#world .elem.selected");
    if (!node) return null;
    const cs = getComputedStyle(node);
    return { outline: cs.outlineColor, bg: cs.backgroundColor, color: cs.color, width: cs.outlineWidth };
  });
  assert(selected, "an element is selected");
  assert(isGray(selected.outline) && isGray(selected.bg) && isGray(selected.color), "selection highlight has zero green " + JSON.stringify(selected));
  assert(parseFloat(selected.width) >= 2, "selection outline is visible");
  await page.evaluate(() => { const tip = document.getElementById("tooltip"); if (tip) tip.classList.remove("show"); });
  await page.screenshot({ path: ART + "/plco_v1142_bw_selected_1024x768.png" });

  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    document.getElementById("btnViewGates").click();
  });
  await new Promise((r) => setTimeout(r, 250));
  const gates = await page.evaluate(() => {
    const svg = document.querySelector("#studyPanel .gate-svg");
    const node = svg && (svg.querySelector("path, rect, circle, line"));
    const sr = svg && svg.getBoundingClientRect();
    const nr = node && node.getBoundingClientRect();
    const stroke = node ? getComputedStyle(node).stroke : "";
    const fill = node ? getComputedStyle(node).fill : "";
    return {
      open: !document.getElementById("studyPanel").hidden,
      svgW: sr ? sr.width : 0,
      svgH: sr ? sr.height : 0,
      nodeW: nr ? nr.width : 0,
      nodeH: nr ? nr.height : 0,
      inView: !!(sr && sr.top >= 0 && sr.bottom <= window.innerHeight + 2 && sr.width > 0 && sr.height > 0),
      stroke, fill,
      text: svg ? svg.textContent : ""
    };
  });
  assert(gates.open && gates.svgW > 200 && gates.svgH > 80, "gates svg has a real size " + JSON.stringify(gates));
  assert(gates.nodeW > 0 && gates.nodeH > 0 && gates.inView, "gate nodes are visible in the viewport " + JSON.stringify(gates));
  assert(gates.text.includes("Start") && gates.text.includes("Motor"), "gates show the circuit tags");
  assert(isGray(gates.stroke) || gates.stroke === "none", "gate stroke is grayscale " + gates.stroke);
  await page.screenshot({ path: ART + "/plco_v1142_gates_he_bw_1024x768.png" });

  await page.evaluate(() => {
    window.PLC.setLang("en");
    document.getElementById("btnViewGates").click();
  });
  await new Promise((r) => setTimeout(r, 200));
  const gatesEn = await page.evaluate(() => {
    const svg = document.querySelector("#studyPanel .gate-svg");
    const r = svg && svg.getBoundingClientRect();
    return { w: r ? r.width : 0, h: r ? r.height : 0, dir: document.documentElement.dir };
  });
  assert(gatesEn.dir === "ltr" && gatesEn.w > 200 && gatesEn.h > 80, "gates stay visible in English LTR " + JSON.stringify(gatesEn));

  await page.setViewport({ width: 412, height: 915, deviceScaleFactor: 1 });
  await page.evaluate(() => {
    window.PLC.setLang("he");
    document.getElementById("btnViewSt").click();
  });
  await new Promise((r) => setTimeout(r, 200));
  const st = await page.evaluate(() => {
    const pre = document.getElementById("stCode");
    const r = pre && pre.getBoundingClientRect();
    return { w: r ? r.width : 0, h: r ? r.height : 0, text: pre ? pre.textContent : "" };
  });
  assert(st.w > 200 && st.h > 40 && st.text.includes("IF"), "structured text is visible on a phone " + JSON.stringify(st));

  await page.setViewport({ width: 1024, height: 768, deviceScaleFactor: 1 });
  await page.evaluate(() => {
    document.getElementById("studyClose").click();
    document.getElementById("btnMenu").click();
    document.getElementById("btnTiming").click();
    for (let i = 0; i < 12; i++) window.PLC.scanOnce(20);
    document.getElementById("timingPause").click();
    document.getElementById("timingPause").click();
  });
  await new Promise((r) => setTimeout(r, 200));
  const timing = await page.evaluate(() => {
    const panel = document.getElementById("timingPanel");
    const close = document.getElementById("timingClose");
    const canvas = document.getElementById("timingCanvas");
    const pr = panel.getBoundingClientRect();
    const cr = close.getBoundingClientRect();
    const wr = canvas.getBoundingClientRect();
    return {
      hidden: document.getElementById("timingBack").hidden,
      w: pr.width, h: pr.height,
      closeW: cr.width, closeH: cr.height,
      canvasH: wr.height,
      studyOpen: !document.getElementById("studyPanel").hidden
    };
  });
  assert(!timing.hidden && timing.h >= 160 && timing.w >= 280, "timing panel is open and usable " + JSON.stringify(timing));
  assert(timing.closeW >= 32 && timing.closeH >= 32, "timing close button is tappable");
  assert(timing.canvasH >= 80 && !timing.studyOpen, "timing canvas is visible and gates closed");
  const canvasFree = await page.evaluate(() => {
    const stage = document.getElementById("stage").getBoundingClientRect();
    const panel = document.getElementById("timingPanel").getBoundingClientRect();
    return stage.bottom > panel.top + 40 || stage.right > panel.left + 40;
  });
  assert(canvasFree, "timing panel leaves the ladder canvas usable");
  await page.screenshot({ path: ART + "/plco_v1142_timing_modal_1024x768.png" });
  await page.click("#timingClose");
  assert(await page.$eval("#timingBack", (el) => el.hidden), "timing close button hides the modal");

  await page.click("#btnMenu");
  await new Promise((r) => setTimeout(r, 150));
  const menu = await page.evaluate(() => ({
    sections: [...document.querySelectorAll("#appMenu .menu-section h3")].map((h) => h.textContent.trim()),
    grids: document.querySelectorAll("#appMenu .menu-grid").length,
    help: !!document.getElementById("btnHelp")
  }));
  assert(menu.sections.length >= 4 && menu.grids >= 4 && menu.help, "menu is sectionized " + JSON.stringify(menu));
  await page.screenshot({ path: ART + "/plco_v1142_menu_1024x768.png" });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1142_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
