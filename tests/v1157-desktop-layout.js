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
  assert(layout.version === "v1.15.7", tag + " version");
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
  await page.click('#varsList .tag-card[data-tag="Motor"] .tag-live-pill');
  await new Promise((r) => setTimeout(r, 80));
  const motorAfter = await page.evaluate(() => ({
    motor: window.PLC.getTag("Motor"),
    expanded: document.querySelector('#varsList .tag-card[data-tag="Motor"]').classList.contains("expanded")
  }));
  assert(motorAfter.motor === motorBefore, tag + " Motor pill does not toggle Motor");
  assert(motorAfter.expanded, tag + " Motor pill expands Force controls");

  await page.click('#varsList .tag-card[data-tag="Start"] .tag-compact-name');
  await new Promise((r) => setTimeout(r, 80));
  const expanded = await page.evaluate(() => {
    const card = document.querySelector('#varsList .tag-card[data-tag="Start"]');
    return {
      expanded: card.classList.contains("expanded"),
      controls: !!(card.querySelector(".switch, .tag-pick button") && card.querySelector(".tag-body").getClientRects().length)
    };
  });
  assert(expanded.expanded && expanded.controls, tag + " clicking the card name expands controls");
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
  await page.screenshot({ path: ART + "/plco_v1157_desktop_1366x768_he_bw.png" });
  await page.click('#varsList .tag-card[data-tag="Start"] .tag-compact-name');
  await new Promise((r) => setTimeout(r, 80));
  await page.screenshot({ path: ART + "/plco_v1157_desktop_expanded_1366x768_he_bw.png" });

  await desktopCase(page, { w: 1366, h: 768, lang: "he" });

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
