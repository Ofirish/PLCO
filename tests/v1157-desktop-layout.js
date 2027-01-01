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

async function desktopCase(page, spec) {
  await page.setViewport({ width: spec.w, height: spec.h, deviceScaleFactor: 1, hasTouch: false, isMobile: false });
  await boot(page);
  await page.evaluate((lang) => {
    window.PLC.setLang(lang);
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(2);
  }, spec.lang);
  await new Promise((r) => setTimeout(r, 250));
  const layout = await page.evaluate(() => {
    const stage = document.getElementById("stage").getBoundingClientRect();
    const dock = document.getElementById("controlsDock");
    const dockBox = dock.getBoundingClientRect();
    const tabs = document.querySelector(".sheet-tabs");
    const names = [...document.querySelectorAll("#varsList .tag-card")].map((c) => c.dataset.tag);
    const font = parseFloat(getComputedStyle(document.body).fontSize);
    const btn = document.getElementById("btnRun").getBoundingClientRect().height;
    const row = document.querySelector("#varsList .tag-compact");
    return {
      desktop: document.body.classList.contains("desktop-layout"),
      canvasRatio: stage.height / window.innerHeight,
      dockBottom: Math.round(window.innerHeight - dockBox.bottom),
      dockRight: Math.round(window.innerWidth - dockBox.right),
      dockWidth: Math.round(dockBox.width),
      tabsHidden: !tabs || getComputedStyle(tabs).display === "none",
      names,
      unique: new Set(names).size === names.length,
      font,
      btn,
      rowH: row ? row.getBoundingClientRect().height : 0,
      version: document.getElementById("appVersion").textContent
    };
  });
  const tag = spec.w + "x" + spec.h + " " + spec.lang;
  assert(layout.version === "v1.16.1", tag + " version");
  assert(layout.desktop, tag + " desktop layout class");
  assert(layout.canvasRatio >= 0.7, tag + " canvas height ratio " + layout.canvasRatio);
  assert(layout.tabsHidden, tag + " bottom tabs hidden");
  assert(layout.dockRight <= 2 && layout.dockWidth >= 280 && layout.dockWidth <= 360, tag + " side panel docked on the right " + JSON.stringify(layout));
  assert(layout.unique && layout.names.includes("Start") && layout.names.includes("Motor") && layout.names.filter((n) => n === "Motor").length === 1, tag + " each tag once " + layout.names.join(","));
  assert(layout.font >= 14 && layout.font <= 15.5, tag + " desktop body font " + layout.font);
  assert(layout.btn >= 32 && layout.btn <= 36, tag + " desktop button height " + layout.btn);
  assert(layout.rowH >= 32 && layout.rowH <= 40, tag + " compact row height " + layout.rowH);

  const startPill = '#varsList .tag-card[data-tag="Start"] .tag-live-pill';
  await page.click(startPill);
  await new Promise((r) => setTimeout(r, 80));
  const on = await page.evaluate(() => ({
    start: window.PLC.getTag("Start"),
    contact: [...document.querySelectorAll("#world .elem")].some((n) => n.innerText.includes("Start") && (n.classList.contains("bit-on") || /פועל|ON/.test(n.innerText)))
  }));
  assert(on.start === true, tag + " Start pill turns Start ON");
  await page.click(startPill);
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.evaluate(() => window.PLC.getTag("Start")) === false, tag + " Start pill turns Start OFF");

  const motorBefore = await page.evaluate(() => window.PLC.getTag("Motor"));
  await page.click('#varsList .tag-card[data-tag="Motor"] .tag-expand');
  await new Promise((r) => setTimeout(r, 80));
  const motorAfter = await page.evaluate(() => ({
    motor: window.PLC.getTag("Motor"),
    expanded: document.querySelector('#varsList .tag-card[data-tag="Motor"]').classList.contains("expanded")
  }));
  assert(motorAfter.motor === motorBefore, tag + " Motor pill does not toggle Motor");
  assert(motorAfter.expanded, tag + " Motor expand shows Force controls");

  await page.click('#varsList .tag-card[data-tag="Start"] .tag-compact-name');
  await new Promise((r) => setTimeout(r, 80));
  const highlighted = await page.evaluate(() => {
    const card = document.querySelector('#varsList .tag-card[data-tag="Start"]');
    return {
      hl: card.classList.contains("hl"),
      canvas: [...document.querySelectorAll("#world .elem.hl")].some((n) => n.innerText.includes("Start"))
    };
  });
  assert(highlighted.hl && highlighted.canvas, tag + " clicking the card name highlights Start");
  return layout;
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

  await page.setViewport({ width: 1366, height: 768, deviceScaleFactor: 1 });
  await boot(page);
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(2);
  });
  await new Promise((r) => setTimeout(r, 250));
  const scanStyle = await page.evaluate(() => {
    const label = document.getElementById("scanLabelText") || document.getElementById("scanLabel");
    const count = document.getElementById("scanCount");
    const ls = getComputedStyle(label);
    const cs = count ? getComputedStyle(count) : null;
    const stage = document.getElementById("stage").getBoundingClientRect();
    const world = document.getElementById("world").getBoundingClientRect();
    return {
      text: label.textContent,
      spacing: ls.letterSpacing,
      font: ls.fontFamily,
      countFont: cs ? cs.fontFamily : "",
      fill: world.width / stage.width
    };
  });
  assert(scanStyle.text === "מחזורי סריקה", "Hebrew scan label text " + scanStyle.text);
  assert(scanStyle.spacing === "normal" || scanStyle.spacing === "0px", "scan label letter-spacing is normal, got " + scanStyle.spacing);
  assert(!/mono|consolas|courier/i.test(scanStyle.font), "scan label is not monospace, got " + scanStyle.font);
  assert(/mono|consolas|courier/i.test(scanStyle.countFont), "scan counter stays monospace, got " + scanStyle.countFont);
  assert(scanStyle.fill >= 0.72, "desktop fit fills most of the canvas width, fill " + scanStyle.fill);
  await page.screenshot({ path: ART + "/plco_v1159_desktop_1366x768_he_bw.png" });
  await page.click('#varsList .tag-card[data-tag="Start"] .tag-compact-name');
  await new Promise((r) => setTimeout(r, 80));
  await page.screenshot({ path: ART + "/plco_v1157_desktop_expanded_1366x768_he_bw.png" });

  await desktopCase(page, { w: 1366, h: 768, lang: "he" });

  await page.setViewport({ width: 1366, height: 768, deviceScaleFactor: 1, hasTouch: false, isMobile: false });
  await boot(page);
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(2);
  });
  await new Promise((r) => setTimeout(r, 200));

  await page.click("#btnSideCollapse");
  await new Promise((r) => setTimeout(r, 120));
  const collapsed = await page.evaluate(() => {
    const dock = document.getElementById("controlsDock");
    const restore = document.getElementById("btnSideRestore");
    const tab = document.getElementById("btnSideRestoreTab");
    return {
      collapsed: document.body.classList.contains("desktop-side-collapsed"),
      dockHidden: getComputedStyle(dock).display === "none",
      restore: restore && !restore.hidden && restore.getBoundingClientRect().width > 0,
      restoreText: restore && restore.textContent.trim(),
      tab: tab && !tab.hidden && tab.getBoundingClientRect().width > 0,
      stored: localStorage.getItem("plco.desktopSideCollapsed")
    };
  });
  assert(collapsed.collapsed && collapsed.dockHidden, "hide panel collapses the desktop side panel " + JSON.stringify(collapsed));
  assert(collapsed.restore && collapsed.restoreText === "הצג לוח", "Show panel button is visible after collapse " + JSON.stringify(collapsed));
  assert(collapsed.tab, "edge restore tab is visible after collapse");
  assert(collapsed.stored === "1", "collapsed state is persisted");

  await page.click("#btnSideRestore");
  await new Promise((r) => setTimeout(r, 120));
  const restored = await page.evaluate(() => ({
    collapsed: document.body.classList.contains("desktop-side-collapsed"),
    dock: getComputedStyle(document.getElementById("controlsDock")).display !== "none",
    restoreHidden: document.getElementById("btnSideRestore").hidden,
    stored: localStorage.getItem("plco.desktopSideCollapsed")
  }));
  assert(!restored.collapsed && restored.dock && restored.restoreHidden, "Show panel restores the side panel " + JSON.stringify(restored));
  assert(restored.stored === "0", "expanded state is persisted");

  await page.click("#btnSideCollapse");
  await page.click("#btnMenu");
  await page.click("#btnMenuSidePanel");
  await new Promise((r) => setTimeout(r, 120));
  assert(await page.evaluate(() => !document.body.classList.contains("desktop-side-collapsed") && getComputedStyle(document.getElementById("controlsDock")).display !== "none"), "menu Side panel restores the collapsed panel");

  await page.click("#btnSideCollapse");
  await page.evaluate(() => {
    localStorage.setItem("plco.helpHintSeen", "1");
    localStorage.setItem("plco.tutorialDone", "1");
    localStorage.setItem("plco.menuExplain", "0");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC && document.getElementById("appVersion"));
  await page.evaluate(() => { window.PLC.setLang("he"); window.PLC.setTheme("bw"); });
  await new Promise((r) => setTimeout(r, 200));
  assert(await page.evaluate(() => document.body.classList.contains("desktop-side-collapsed") && !document.getElementById("btnSideRestore").hidden), "collapsed side panel stays hidden after reload");
  await page.click("#btnSideRestore");
  await new Promise((r) => setTimeout(r, 120));

  await page.click("#btnEditMode");
  await new Promise((r) => setTimeout(r, 200));
  const visibleControls = () => page.evaluate(() => {
    const shown = (el) => {
      if (!el || el.hidden) return false;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 1 && r.height > 1;
    };
    const nodes = [...document.querySelectorAll("button")].filter(shown);
    return {
      components: nodes.filter((el) => el.textContent.trim() === "רכיבים" || el.textContent.trim() === "Components").map((el) => el.id),
      addRung: nodes.filter((el) => /\+?\s*(הוסף שלב|Add Rung|Add rung)/.test(el.textContent.trim()) || el.id === "btnAddRung" || el.id === "btnPaletteAddRung").map((el) => el.id + ":" + el.textContent.trim()),
      chip: shown(document.getElementById("installChip")),
      fab: shown(document.getElementById("btnPalette")),
      canvasAdd: shown(document.getElementById("btnAddRung"))
    };
  });
  const editOn = await page.evaluate(() => {
    const pal = document.getElementById("palettePanel");
    const labels = [...document.querySelectorAll("#paletteItems .pal-item")].map((b) => b.textContent);
    const add = document.getElementById("btnPaletteAddRung");
    const toggle = document.getElementById("btnPaletteToggle");
    return {
      edit: document.body.classList.contains("edit-mode"),
      paletteOpen: pal.classList.contains("open") && getComputedStyle(pal).display !== "none" && pal.getBoundingClientRect().width > 80,
      labels,
      hasNo: labels.some((t) => /\bNO\b/.test(t)),
      hasNc: labels.some((t) => /\bNC\b/.test(t)),
      addText: add.textContent.trim(),
      addAria: add.getAttribute("aria-label"),
      addTitle: add.title,
      toggleText: toggle.textContent.trim(),
      toggleAria: toggle.getAttribute("aria-label"),
      toggleTitle: toggle.title,
      rungs: window.PLC.state.rungs.length
    };
  });
  if (!editOn.paletteOpen) {
    await page.click("#btnPalette");
    await new Promise((r) => setTimeout(r, 80));
  }
  const controlsOn = await visibleControls();
  const editOpened = await page.evaluate(() => {
    const pal = document.getElementById("palettePanel");
    const labels = [...document.querySelectorAll("#paletteItems .pal-item")].map((b) => b.textContent);
    const add = document.getElementById("btnPaletteAddRung");
    const toggle = document.getElementById("btnPaletteToggle");
    return {
      edit: document.body.classList.contains("edit-mode"),
      paletteOpen: pal.classList.contains("open") && getComputedStyle(pal).display !== "none" && pal.getBoundingClientRect().width > 80,
      labels,
      hasNo: labels.some((t) => /\bNO\b/.test(t)),
      hasNc: labels.some((t) => /\bNC\b/.test(t)),
      addText: add.textContent.trim(),
      addAria: add.getAttribute("aria-label"),
      addTitle: add.title,
      toggleText: toggle.textContent.trim(),
      toggleAria: toggle.getAttribute("aria-label"),
      toggleTitle: toggle.title,
      rungs: window.PLC.state.rungs.length
    };
  });
  Object.assign(editOn, editOpened);
  assert(editOn.edit && editOn.paletteOpen, "Edit Mode on desktop shows the docked components palette " + JSON.stringify(editOn));
  const palettePlace = await page.evaluate(() => {
    const pal = document.getElementById("palettePanel").getBoundingClientRect();
    const dock = document.getElementById("controlsDock").getBoundingClientRect();
    return { palLeft: pal.left, palRight: pal.right, dockLeft: dock.left, overlap: pal.right > dock.left + 2 && pal.left < dock.right - 2 };
  });
  assert(palettePlace.palLeft <= 2 && !palettePlace.overlap, "desktop palette docks on the left and does not cover the side panel " + JSON.stringify(palettePlace));
  await page.screenshot({ path: ART + "/plco_v1159_desktop_edit_palette_1366x768_he_bw.png" });
  assert(editOn.hasNo && editOn.hasNc, "palette shows labeled NO and NC buttons " + editOn.labels.join(","));
  assert(/\+?\s*הוסף שלב/.test(editOn.addText) && /הוסף שלב/.test(editOn.addAria) && /הוסף שלב/.test(editOn.addTitle), "add-rung control is labeled " + JSON.stringify(editOn));
  assert(editOn.toggleText === "רכיבים" && editOn.toggleAria === "רכיבים" && editOn.toggleTitle === "רכיבים", "palette header is the Components toggle " + JSON.stringify(editOn));
  assert(controlsOn.components.length === 1 && (controlsOn.components[0] === "btnPaletteToggle" || controlsOn.components[0] === "btnPalette"), "exactly one Components control is visible on desktop " + JSON.stringify(controlsOn));
  assert(controlsOn.addRung.length === 1 && controlsOn.addRung[0].startsWith("btnPaletteAddRung:"), "exactly one Add rung control is visible on desktop " + JSON.stringify(controlsOn));
  assert(!controlsOn.canvasAdd, "desktop canvas has no add-rung duplicate " + JSON.stringify(controlsOn));
  assert(!controlsOn.chip, "desktop install chip is not on the canvas");

  const rungsBeforePalette = editOn.rungs;
  if (await page.evaluate(() => document.getElementById("palettePanel").classList.contains("open"))) {
    await page.click("#btnPaletteToggle");
    await new Promise((r) => setTimeout(r, 80));
  }
  assert(await page.evaluate(() => !document.getElementById("palettePanel").classList.contains("open")), "palette header can collapse the palette");
  await page.click("#btnPalette");
  await new Promise((r) => setTimeout(r, 80));
  const afterPaletteClick = await page.evaluate(() => ({
    open: document.getElementById("palettePanel").classList.contains("open"),
    rungs: window.PLC.state.rungs.length
  }));
  assert(afterPaletteClick.open, "clicking the palette tab opens the palette");
  assert(afterPaletteClick.rungs === rungsBeforePalette, "clicking the palette header does not add a rung");

  await page.click("#btnPaletteAddRung");
  await new Promise((r) => setTimeout(r, 80));
  const afterAdd = await page.evaluate(() => window.PLC.state.rungs.length);
  assert(afterAdd === rungsBeforePalette + 1, "add-rung control adds exactly one rung, got " + afterAdd);

  await page.evaluate(() => window.PLC.loadTemplate(2));
  await page.evaluate(() => window.PLC.setEditMode(true));
  await new Promise((r) => setTimeout(r, 200));
  if (!(await page.evaluate(() => document.getElementById("palettePanel").classList.contains("open")))) {
    await page.click("#btnPalette");
    await new Promise((r) => setTimeout(r, 80));
  }
  const beforeDrag = await page.evaluate(() => {
    let n = 0;
    const walk = (list) => (list || []).forEach((el) => {
      if (el.type === "NO") n += 1;
      if (el.type === "BRANCH") (el.legs || []).forEach(walk);
    });
    walk(window.PLC.state.rungs[0].elements);
    return n;
  });
  const dragBoxes = await page.evaluate(() => {
    const item = [...document.querySelectorAll("#paletteItems .pal-item")].find((b) => /\bNO\b/.test(b.textContent));
    const rung = document.querySelector("#world .rung");
    if (!item || !rung) return null;
    const a = item.getBoundingClientRect();
    const b = rung.getBoundingClientRect();
    return {
      from: { x: a.left + a.width / 2, y: a.top + a.height / 2 },
      to: { x: b.left + b.width / 2, y: b.top + b.height / 2 }
    };
  });
  assert(dragBoxes, "NO palette button and rung slot are available");
  await page.mouse.move(dragBoxes.from.x, dragBoxes.from.y);
  await page.mouse.down();
  await page.mouse.move(dragBoxes.to.x, dragBoxes.to.y, { steps: 16 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 160));
  const afterDrag = await page.evaluate(() => {
    let n = 0;
    const walk = (list) => (list || []).forEach((el) => {
      if (el.type === "NO") n += 1;
      if (el.type === "BRANCH") (el.legs || []).forEach(walk);
    });
    walk(window.PLC.state.rungs[0].elements);
    return n;
  });
  assert(afterDrag === beforeDrag + 1, "dragging NO from the palette onto rung 1 adds it, before " + beforeDrag + " after " + afterDrag);

  await page.click("#btnSideCollapse");
  await new Promise((r) => setTimeout(r, 120));
  const collapsedEdit = await page.evaluate(() => {
    const pal = document.getElementById("palettePanel");
    return {
      collapsed: document.body.classList.contains("desktop-side-collapsed"),
      palette: pal.classList.contains("open") && pal.getBoundingClientRect().width > 80,
      add: document.getElementById("btnPaletteAddRung").getBoundingClientRect().width > 0
    };
  });
  assert(collapsedEdit.collapsed && collapsedEdit.palette && collapsedEdit.add, "palette stays reachable when the side panel is collapsed " + JSON.stringify(collapsedEdit));
  await page.screenshot({ path: ART + "/plco_v1159_desktop_edit_palette_collapsed_1366x768_he_bw.png" });

  await page.click("#btnEditMode");
  await new Promise((r) => setTimeout(r, 120));
  const editOff = await page.evaluate(() => {
    const pal = document.getElementById("palettePanel");
    return {
      edit: document.body.classList.contains("edit-mode"),
      paletteHidden: pal.hidden || getComputedStyle(pal).display === "none" || !pal.classList.contains("open"),
      addHidden: document.getElementById("btnPaletteAddRung").getBoundingClientRect().width === 0,
      fabHidden: getComputedStyle(document.getElementById("btnPalette")).display === "none",
      toggleHidden: document.getElementById("btnPaletteToggle").getBoundingClientRect().width === 0
    };
  });
  assert(!editOff.edit && editOff.addHidden, "Edit Mode off hides add-rung " + JSON.stringify(editOff));

  await desktopCase(page, { w: 1366, h: 768, lang: "en" });
  await page.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1 });
  await boot(page);
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(2);
  });
  await new Promise((r) => setTimeout(r, 250));
  await page.screenshot({ path: ART + "/plco_v1157_desktop_1024x600_he_bw.png" });
  await desktopCase(page, { w: 1024, h: 600, lang: "he" });
  await desktopCase(page, { w: 1024, h: 600, lang: "en" });

  await page.setViewport({ width: 1024, height: 768, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await boot(page);
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(2);
  });
  await new Promise((r) => setTimeout(r, 200));
  const tablet = await page.evaluate(() => {
    const tabs = document.querySelector(".sheet-tabs");
    const drawer = document.getElementById("btnDrawer");
    return {
      desktop: document.body.classList.contains("desktop-layout"),
      tabs: tabs && getComputedStyle(tabs).display !== "none",
      drawer: drawer && drawer.getBoundingClientRect().height >= 44,
      pointer: window.matchMedia("(pointer: fine)").matches
    };
  });
  assert(!tablet.desktop && tablet.tabs && tablet.drawer, "tablet touch layout stays unchanged " + JSON.stringify(tablet));

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1157_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
