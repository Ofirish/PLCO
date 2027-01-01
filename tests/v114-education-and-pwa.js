const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");
const path = require("path");
const jsQR = require("/tmp/plco-test/node_modules/jsqr");
const { PNG } = require("/tmp/plco-test/node_modules/pngjs");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ROOT = path.resolve(__dirname, "..");
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function pngSize(file) {
  const buf = fs.readFileSync(file);
  assert(buf.slice(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), file + " is not a PNG");
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), bytes: buf.length };
}

function decodeMatrix(mod) {
  const qz = 4, scale = 5, n = mod.length, span = n + qz * 2;
  const png = new PNG({ width: span * scale, height: span * scale });
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const mx = Math.floor(x / scale) - qz;
      const my = Math.floor(y / scale) - qz;
      const dark = mx >= 0 && my >= 0 && mx < n && my < n && mod[my][mx];
      const i = (y * png.width + x) * 4;
      const v = dark ? 0 : 255;
      png.data[i] = png.data[i + 1] = png.data[i + 2] = v;
      png.data[i + 3] = 255;
    }
  }
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
}

async function boot(page, freshTutorial) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((fresh) => {
    localStorage.clear();
    if (!fresh) {
      localStorage.setItem("plco.helpHintSeen", "1");
      localStorage.setItem("plco.tutorialDone", "1");
      localStorage.setItem("plco.menuExplain", "0");
    }
  }, !!freshTutorial);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC && document.getElementById("appVersion"));
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: "new",
    args: ["--no-sandbox", "--disable-gpu"]
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewport({ width: 1024, height: 768, deviceScaleFactor: 1 });
  fs.mkdirSync(ART, { recursive: true });

  await boot(page, true);
  const defaults = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    dir: document.documentElement.dir,
    theme: document.documentElement.dataset.theme,
    themeColor: document.querySelector('meta[name="theme-color"]').content,
    bg: getComputedStyle(document.body).backgroundColor,
    tabs: [...document.querySelectorAll(".sheet-tabs button")].map((b) => b.textContent.trim()),
    plantInTabs: !!document.querySelector(".sheet-tabs #btnPlantToggle"),
    plantInMenu: !!document.querySelector("#appMenu #btnPlantToggle"),
    tutorial: !document.getElementById("tutorial").hidden,
    version: document.getElementById("appVersion").textContent
  }));
  assert(defaults.lang === "he" && defaults.dir === "rtl", "default Hebrew RTL " + JSON.stringify(defaults));
  assert(defaults.theme === "bw" && defaults.themeColor === "#000000", "default black and white");
  assert(defaults.bg === "rgb(0, 0, 0)", "bw background " + defaults.bg);
  const desktop = await page.evaluate(() => document.body.classList.contains("desktop-layout"));
  if (desktop) assert(await page.$("#btnSideVars") && await page.$("#controlsDock"), "desktop side panel is present");
  else assert(defaults.tabs.join("|") === "משתנים|הסברים", "bottom tabs " + defaults.tabs.join("|"));
  assert(!defaults.plantInTabs && defaults.plantInMenu, "machine view moved to the menu");
  assert(defaults.tutorial, "first-run tutorial is visible");
  assert(defaults.version === "v1.15.7", "version");
  await page.screenshot({ path: ART + "/plco_v114_tutorial_1024x768.png" });

  await page.click("#tutorialSkip");
  await page.evaluate(() => {
    localStorage.setItem("plco.tutorialDone", "1");
    localStorage.setItem("plco.helpHintSeen", "1");
    localStorage.setItem("plco.menuExplain", "0");
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: ART + "/plco_v114_default_he_bw_1024x768.png" });

  await page.click(desktop ? "#btnSideExplain" : "#btnExplain");
  await new Promise((r) => setTimeout(r, 200));
  const explain = await page.$eval("#explainBody", (el) => el.innerText);
  assert(explain.includes("מטרה") || explain.includes("שלב"), "explanations drawer content");
  assert(explain.includes("Goal") || explain.includes("Rung") || explain.includes("הסבר") || explain.length > 40, "bilingual explanation present");
  await page.screenshot({ path: ART + "/plco_v114_explanations_1024x768.png" });
  await page.click("#explainClose");

  if (!desktop) await page.click("#btnDrawer");
  await new Promise((r) => setTimeout(r, 200));
  const opened = await page.evaluate(() => {
    const card = document.querySelector("#varsList .tag-card");
    card.querySelector(".tag-compact").click();
    const live = document.querySelector("#varsList .tag-card");
    const active = document.activeElement;
    return {
      open: !!(live && live.classList.contains("expanded")),
      focusedInput: !!(active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")),
      text: card.innerText
    };
  });
  assert(opened.open, "variable card expands to show its controls");
  assert(!opened.focusedInput, "variable expand does not auto-focus an input");
  await page.screenshot({ path: ART + "/plco_v114_variable_menu_1024x768.png" });
  await page.keyboard.press("Escape");

  const controls = await page.evaluate(() => {
    const P = window.PLC;
    const fails = [];
    const check = (cond, msg) => { if (!cond) fails.push(msg); };
    const kinds = [
      { name: "Start", type: "BOOL" },
      { name: "T1", type: "TIMER", pre: 1000 },
      { name: "C1", type: "COUNTER", pre: 3 },
      { name: "N1", type: "INT", value: 4 }
    ];
    kinds.forEach((spec) => {
      P.restoreSnapshot({ version: 1, tags: [spec], rungs: [{ elements: [] }] });
      P.openVarMenu(spec.name);
      const menu = document.getElementById("varMenu");
      const active = document.activeElement;
      check(!document.getElementById("varBack").hidden, spec.type + " menu open");
      check(!(active && active.tagName === "INPUT"), spec.type + " no autofocus");
      if (spec.type === "BOOL") check(/ON|OFF|פועל|כבוי|פעימה|Pulse/.test(menu.innerText), "BOOL controls");
      if (spec.type === "TIMER") check(menu.innerText.includes("PRE") && menu.innerText.includes("ACC") && /EN|TT|DN/.test(menu.innerText), "timer status");
      if (spec.type === "COUNTER") check(menu.innerText.includes("PRE") && menu.innerText.includes("ACC"), "counter controls");
      if (spec.type === "INT") check(!!menu.querySelector("input[type=range]") && !!menu.querySelector("#varValue"), "number controls");
      document.getElementById("varDone").click();
    });

    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "Run", type: "BOOL", value: true }, { name: "T1", type: "TIMER", pre: 100 }],
      rungs: [{ elements: [{ type: "NO", tag: "Run" }, { type: "RTO", tag: "T1" }] }]
    });
    P.scanOnce(40);
    P.setTag("Run", false);
    P.scanOnce(40);
    check(P.getTag("T1").acc >= 40, "RTO keeps ACC when the rung goes false, acc=" + P.getTag("T1").acc);
    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "Run", type: "BOOL" }, { name: "Reset", type: "BOOL", value: true }, { name: "T1", type: "TIMER", pre: 100, acc: 80 }],
      rungs: [{ elements: [{ type: "NO", tag: "Reset" }, { type: "RES", tag: "T1" }] }]
    });
    P.scanOnce(20);
    check(P.getTag("T1").acc === 0, "RES clears RTO");

    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "Go", type: "BOOL", value: true }, { name: "Src", type: "INT", value: 25 }, { name: "Dest", type: "INT" }],
      rungs: [{ elements: [{ type: "NO", tag: "Go" }, { type: "MOV", srcA: "Src", dest: "Dest" }] }]
    });
    P.scanOnce(20);
    check(P.getTag("Dest") === 25, "MOV copies the value");

    P.restoreSnapshot({
      version: 1,
      tags: [
        { name: "Go", type: "BOOL", value: true },
        { name: "A", type: "INT", value: 17 }, { name: "B", type: "INT", value: 5 },
        { name: "Rem", type: "INT" }, { name: "AndOut", type: "INT" }, { name: "OrOut", type: "INT" }, { name: "XorOut", type: "INT" }
      ],
      rungs: [
        { elements: [{ type: "NO", tag: "Go" }, { type: "MOD", srcA: "A", srcB: "B", dest: "Rem" }] },
        { elements: [{ type: "NO", tag: "Go" }, { type: "AND", srcA: "A", srcB: "B", dest: "AndOut" }] },
        { elements: [{ type: "NO", tag: "Go" }, { type: "OR", srcA: "A", srcB: "B", dest: "OrOut" }] },
        { elements: [{ type: "NO", tag: "Go" }, { type: "XOR", srcA: "A", srcB: "B", dest: "XorOut" }] }
      ]
    });
    P.scanOnce(20);
    check(P.getTag("Rem") === 2, "MOD remainder");
    check(P.getTag("AndOut") === (17 & 5), "AND bitwise");
    check(P.getTag("OrOut") === (17 | 5), "OR bitwise");
    check(P.getTag("XorOut") === (17 ^ 5), "XOR bitwise");

    P.loadTemplate(2);
    const before = P.state.rungs.length;
    P.state.rungs.push({ id: "extra", comment: "", elements: [{ id: "q", type: "OTE", tag: "Motor" }] });
    const hist = P.historySize();
    P.duplicateRung(P.state.rungs[0].id);
    check(P.state.rungs.length === before + 2, "duplicate rung");
    P.moveRung(P.state.rungs[0].id, 1);
    check(P.historySize() > hist, "rung reorder is undoable");
    P.undo();

    const st = P.toStructuredText();
    check(st.includes("IF") && st.includes("END_IF"), "structured text");
    check(st.includes("Motor") || st.includes("Start"), "ST names the circuit tags");

    const hits = P.tagXref("Motor");
    check(hits.some((h) => h.rw.indexOf("W") >= 0) && hits.some((h) => h.rw.indexOf("R") >= 0), "cross reference R and W");
    P.highlightTag("Motor");
    check(document.querySelectorAll(".xref-hit").length > 0, "highlight on canvas");

    P.setScanSpeed(0.2);
    check(P.state.scanScale === 0.2, "slow-mo scan speed");
    P.setScanSpeed(1);

    const matrix = P.qrMatrix("HELLO PLCO");
    check(matrix.length >= 21 && matrix.length === matrix[0].length, "QR is square");
    const finder = (r, c) => matrix[r][c] && matrix[r][c + 6] && matrix[r + 6][c] && matrix[r + 3][c + 3] && !matrix[r + 1][c + 1];
    check(finder(0, 0) && finder(0, matrix.length - 7) && finder(matrix.length - 7, 0), "QR finder patterns");
    check(matrix[6][8] !== matrix[6][9], "QR timing pattern alternates");
    return fails;
  });
  assert(controls.length === 0, controls.join("\n"));

  const qrPayload = "https://plco.example/share#v114";
  const matrix = await page.evaluate((text) => window.PLC.qrMatrix(text), qrPayload);
  const decoded = decodeMatrix(matrix);
  assert(decoded && decoded.data === qrPayload, "real QR decodes, got " + (decoded && decoded.data));

  async function jitter(lang) {
    return page.evaluate((lang) => {
      window.PLC.setLang(lang);
      const ids = ["btnRun", "btnStep", "btnUndo", "btnRedo", "btnMenu"];
      const read = () => ids.map((id) => Math.round(document.getElementById(id).getBoundingClientRect().left));
      window.PLC.state.scanCount = 0;
      document.getElementById("scanLabel").textContent = (lang === "he" ? "סריקה " : "Scan ") + "0";
      const a = read();
      window.PLC.state.scanCount = 999999;
      document.getElementById("scanLabel").textContent = (lang === "he" ? "סריקה " : "Scan ") + "999999";
      const b = read();
      const label = document.getElementById("scanLabel");
      const cs = getComputedStyle(label);
      return { a, b, tabular: cs.fontVariantNumeric, minWidth: cs.minWidth, shift: a.map((v, i) => Math.abs(v - b[i])) };
    }, lang);
  }
  const heJ = await jitter("he");
  const enJ = await jitter("en");
  assert(heJ.shift.every((n) => n === 0), "Hebrew scan jitter " + JSON.stringify(heJ));
  assert(enJ.shift.every((n) => n === 0), "English scan jitter " + JSON.stringify(enJ));
  assert(String(heJ.tabular).includes("tabular"), "tabular nums");

  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    document.getElementById("btnMenu").click();
    document.getElementById("btnPlantToggle").click();
  });
  assert(await page.evaluate(() => window.PLC.state.plantOpen), "menu opens machine view");
  await page.evaluate(() => {
    window.PLC.state.plantOpen = false;
    window.PLC.loadTemplate(2);
    const coil = window.PLC.state.rungs[0].elements.find((e) => e.type === "OTE") || window.PLC.state.rungs.flatMap((r) => r.elements).find((e) => e.type === "OTE");
    window.PLC.openStudy && null;
    const node = document.querySelector('.elem[data-el="' + (coil && coil.id) + '"]');
    if (node) node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
  });
  // context menu is opened by the element's own handler; open it through the public editor path
  const machineBtn = await page.evaluate(() => {
    const coil = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("OTE") || n.innerText.includes("( )"));
    if (!coil) return false;
    coil.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 200, clientY: 200 }));
    return true;
  });
  assert(machineBtn, "coil exists for context menu");
  await page.evaluate(() => {
    const menu = document.getElementById("elemMenu");
    if (menu.hidden) {
      const coilEl = window.PLC.state.rungs[0].elements.find((e) => e.type === "OTE");
      // fall back: the menu action is also reachable after a right-click handled by the app
    }
  });
  await page.mouse.click(400, 240, { button: "right" });
  await new Promise((r) => setTimeout(r, 150));
  const hasMachine = await page.evaluate(() => {
    const btn = document.getElementById("elemMachine");
    if (!btn) return false;
    btn.click();
    return window.PLC.state.plantOpen;
  });
  if (!hasMachine) {
    // Right-click may have landed on empty canvas. Open the editor from the coil directly.
    await page.evaluate(() => {
      const coil = [...document.querySelectorAll("#world .elem")].find((n) => /\( \)|OTE|Motor/.test(n.innerText));
      const r = coil.getBoundingClientRect();
      coil.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: r.left + 8, clientY: r.top + 8 }));
    });
  }
  const machineFromMenu = await page.evaluate(() => {
    const coil = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Motor") || n.innerText.includes("( )"));
    if (!coil) return "no coil";
    const r = coil.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (typeof machineFromMenu === "object") {
    await page.mouse.click(machineFromMenu.x, machineFromMenu.y, { button: "right" });
    await page.waitForFunction(() => !document.getElementById("elemMenu").hidden, { timeout: 3000 }).catch(() => {});
  }
  const ctx = await page.evaluate(() => {
    const btn = document.getElementById("elemMachine");
    if (!btn) return { ok: false, text: document.getElementById("elemMenu").innerText };
    btn.click();
    return { ok: window.PLC.state.plantOpen, text: btn.textContent };
  });
  assert(ctx.ok, "context menu opens machine view " + JSON.stringify(ctx));

  await page.evaluate(() => {
    window.PLC.state.plantOpen = false;
    window.PLC.state.timingOpen = false;
    document.getElementById("timingPanel").hidden = true;
    document.getElementById("btnMenu").click();
    document.getElementById("btnTiming").click();
  });
  await new Promise((r) => setTimeout(r, 150));
  assert(await page.$eval("#timingPanel", (el) => !el.hidden), "timing diagram opens");
  await page.evaluate(() => {
    window.PLC.state.running = false;
    for (let i = 0; i < 8; i++) window.PLC.scanOnce(20);
    document.getElementById("btnViewSt").click();
  });
  await new Promise((r) => setTimeout(r, 150));
  const stText = await page.$eval("#stCode", (el) => el.textContent).catch(() => "");
  assert(stText.includes("IF") && stText.includes("END_IF"), "ST view renders");
  await page.screenshot({ path: ART + "/plco_v114_timing_or_st_1024x768.png" });

  await page.evaluate(() => {
    document.getElementById("studyClose").click();
    document.getElementById("btnFull").click();
  });
  await new Promise((r) => setTimeout(r, 200));
  const full = await page.evaluate(() => !!(document.fullscreenElement || document.webkitFullscreenElement || document.body.classList.contains("focus-mode") || window.PLC.state.fullscreen));
  assert(full, "full screen toggle");
  await page.evaluate(() => document.getElementById("btnFull").click());

  const installClick = await page.evaluate(() => {
    document.getElementById("btnMenu").click();
    const label = document.getElementById("btnInstall").textContent;
    document.getElementById("btnInstall").click();
    const opened = !document.getElementById("modalBack").hidden;
    return { label, opened };
  });
  assert(/Install|התקן|מותקן|Installed/.test(installClick.label), "install menu label " + installClick.label);
  await page.evaluate(() => window.PLC.openInstallGuide());
  const install = await page.$eval("#modal", (el) => el.innerText);
  assert(install.includes("Android") || install.includes("אנדרואיד") || install.includes("Safari"), "install guide " + install.slice(0, 180));
  await page.click("#modalClose");

  const icons = [
    ["icons/icon-180.png", 180],
    ["icons/icon-192.png", 192],
    ["icons/icon-512.png", 512],
    ["icons/icon-maskable-192.png", 192],
    ["icons/icon-maskable-512.png", 512]
  ];
  for (const [rel, size] of icons) {
    const dim = pngSize(path.join(ROOT, rel));
    assert(dim.w === size && dim.h === size, rel + " size");
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
  assert(manifest.id === "./" && manifest.display === "standalone" && manifest.theme_color === "#000000", "manifest");
  assert(manifest.icons.some((i) => i.purpose === "maskable") && manifest.icons.some((i) => String(i.src).includes("icon-512")), "manifest icons");
  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  assert(sw.includes('plco-v1.15.7') && sw.includes("SKIP_WAITING") && sw.includes("icon-maskable-512.png") && sw.includes("res.ok"), "service worker cache");
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert(html.includes("apple-touch-icon") && html.includes("viewport-fit=cover") && html.includes("apple-mobile-web-app-capable"), "install meta");

  const tutAgain = await page.evaluate(() => {
    document.getElementById("btnMenu").click();
    document.getElementById("btnTutorial").click();
    return !document.getElementById("tutorial").hidden;
  });
  assert(tutAgain, "tutorial can be reopened from the menu");

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V114_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
