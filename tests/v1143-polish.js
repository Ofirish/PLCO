const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function rgb(value) {
  const m = String(value || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?/);
  if (!m) return null;
  return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] };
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
  await page.setViewport({ width: 1024, height: 768 });
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("plco.helpHintSeen", "1");
    localStorage.setItem("plco.tutorialDone", "1");
    localStorage.setItem("plco.menuExplain", "0");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC);
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(2);
  });
  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.15.10", "version");

  await page.evaluate(() => window.PLC.setEditMode(true));
  await new Promise((r) => setTimeout(r, 120));
  const coil = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Motor"));
    const r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(coil.x, coil.y);
  await page.mouse.move(8, 8);
  await page.evaluate(() => { const tip = document.getElementById("tooltip"); if (tip) tip.classList.remove("show"); });
  const selection = await page.evaluate(() => {
    const rung = document.querySelector("#world .rung.selected");
    const elem = document.querySelector("#world .elem.selected");
    const rs = getComputedStyle(rung);
    const es = getComputedStyle(elem);
    return {
      rungBg: rs.backgroundColor,
      rungOutline: rs.outlineColor,
      elemBg: es.backgroundColor,
      elemColor: es.color,
      elemBorder: es.borderTopColor
    };
  });
  const rungBg = rgb(selection.rungBg);
  const elemBg = rgb(selection.elemBg);
  assert(rungBg && rungBg.r < 40 && rungBg.g < 40 && rungBg.b < 40, "selected rung stays dark " + selection.rungBg);
  assert(elemBg && elemBg.r < 40 && elemBg.g < 40 && elemBg.b < 40, "selected element stays dark " + selection.elemBg);
  assert(selection.rungOutline === "rgb(255, 255, 255)", "selected rung outline is white");
  assert(selection.elemColor === "rgb(255, 255, 255)", "selected element text stays white");
  await page.screenshot({ path: ART + "/plco_v1143_bw_selected_1024x768.png" });

  await page.evaluate(() => document.getElementById("btnViewGates").click());
  await new Promise((r) => setTimeout(r, 200));
  const feedback = await page.evaluate(() => {
    const path = [...document.querySelectorAll("#studyPanel .gate-svg path")].find((p) => (p.getAttribute("stroke-dasharray") || "").includes("6"));
    if (!path) return null;
    const cs = getComputedStyle(path);
    return { attr: path.getAttribute("fill"), fill: cs.fill };
  });
  assert(feedback && (feedback.attr === "none" || feedback.fill === "none" || feedback.fill === "rgba(0, 0, 0, 0)"), "feedback path has no fill " + JSON.stringify(feedback));
  await page.screenshot({ path: ART + "/plco_v1143_gates_he_bw_1024x768.png" });

  await page.evaluate(() => {
    document.getElementById("studyClose").click();
    document.getElementById("btnMenu").click();
    document.getElementById("btnTiming").click();
    for (let i = 0; i < 8; i++) window.PLC.scanOnce(20);
    document.getElementById("timingPause").click();
    document.getElementById("timingPause").click();
  });
  await new Promise((r) => setTimeout(r, 200));
  const labels = await page.evaluate(() => {
    const canvas = document.getElementById("timingCanvas");
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    const data = ctx.getImageData(0, 0, Math.min(90, w), h).data;
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 180 && data[i + 1] > 180 && data[i + 2] > 180) ink++;
    }
    return { dir: getComputedStyle(canvas).direction, ink, w, h };
  });
  assert(labels.dir === "ltr", "timing canvas is LTR");
  assert(labels.ink > 40, "timing tag labels paint in the left gutter, ink=" + labels.ink);
  await page.screenshot({ path: ART + "/plco_v1143_timing_modal_1024x768.png" });

  const chip = await page.evaluate(() => {
    document.getElementById("timingClose").click();
    const desktop = document.body.classList.contains("desktop-layout");
    const chip = document.getElementById("installChip");
    chip.hidden = false;
    const cr = chip.getBoundingClientRect();
    const insert = document.getElementById("btnInsertRung").getBoundingClientRect();
    const overlap = !(cr.right < insert.left || cr.left > insert.right || cr.bottom < insert.top || cr.top > insert.bottom);
    const menuZ = Number(getComputedStyle(document.getElementById("appMenu")).zIndex);
    const chipZ = Number(getComputedStyle(chip).zIndex);
    const menuInstall = document.getElementById("btnInstall");
    return {
      desktop,
      overlap,
      chipZ,
      menuZ,
      chipDisplay: getComputedStyle(chip).display,
      menuInstall: !!(menuInstall && menuInstall.textContent.trim()),
      cx: cr.left + cr.width / 2,
      mid: window.innerWidth / 2
    };
  });
  if (chip.desktop) {
    assert(chip.chipDisplay === "none", "desktop install chip stays off the canvas");
    assert(chip.menuInstall, "desktop install stays in the menu");
  } else {
    assert(!chip.overlap, "install chip does not overlap the insert-rung button");
    assert(chip.chipZ < chip.menuZ, "install chip sits below the menu");
    assert(Math.abs(chip.cx - chip.mid) < 80, "install chip is centered");
  }
  await page.click("#btnMenu");
  await new Promise((r) => setTimeout(r, 150));
  if (!chip.desktop) assert(await page.$eval("#installChip", (el) => el.hidden), "install chip hides while the menu is open");
  await page.evaluate(() => { document.getElementById("installChip").hidden = true; });
  await page.keyboard.press("Escape");
  await page.evaluate(() => { const menu = document.getElementById("appMenu"); menu.hidden = true; menu.classList.remove("open"); });
  await page.screenshot({ path: ART + "/plco_v1143_menu_1024x768.png" });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1143_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
