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
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(15);
    document.getElementById("controlsDock").classList.add("open");
    document.getElementById("controlsDock").classList.remove("collapsed");
    document.getElementById("varsPanel").classList.add("open");
  });
  await new Promise((r) => setTimeout(r, 200));

  const compact = await page.evaluate(() => {
    const list = document.getElementById("varsList");
    const cards = [...list.querySelectorAll(".tag-card")];
    const first = cards[0];
    const switchBtn = first && first.querySelector(".switch, .pbtn, .tag-pick button");
    const cols = getComputedStyle(list).gridTemplateColumns.split(" ").filter(Boolean).length;
    return {
      compact: window.PLC.state.varsCompact !== false,
      density: document.getElementById("btnVarsDensity").textContent,
      count: cards.length,
      cols,
      collapsed: cards.every((c) => c.classList.contains("collapsed")),
      bodyHidden: first ? getComputedStyle(first.querySelector(".tag-body")).display === "none" : false,
      controlsVisible: !!(switchBtn && switchBtn.getClientRects().length),
      height: first ? first.getBoundingClientRect().height : 0,
      pill: first ? first.querySelector(".tag-live-pill").textContent : ""
    };
  });
  assert(compact.compact && compact.density === "מצומצם", "variables open in Compact mode by default");
  assert(compact.count >= 6, "template has several variables, got " + compact.count);
  assert(compact.cols >= 2, "compact cards use a multi-column grid, cols " + compact.cols);
  assert(compact.collapsed && compact.bodyHidden && !compact.controlsVisible, "collapsed cards hide toggles and force controls");
  assert(compact.height >= 44 && compact.height <= 72, "compact card stays touch-friendly and short, height " + compact.height);
  assert(compact.pill.length > 0, "compact card shows a live value pill");

  await page.evaluate(() => {
    const tags = [];
    for (let i = 1; i <= 16; i++) tags.push({ id: "vx" + i, name: "V" + i, type: "BOOL", value: false, pressed: false, control: "switch" });
    window.PLC.state.tags = tags;
    window.PLC.state.varsCompact = true;
    window.PLC.state.expandedVars = {};
    window.PLC.setLang("he");
  });
  await new Promise((r) => setTimeout(r, 80));
  const many = await page.evaluate(() => {
    const list = document.getElementById("varsList");
    const cards = [...list.querySelectorAll(".tag-card")];
    const cols = getComputedStyle(list).gridTemplateColumns.split(" ").filter(Boolean).length;
    const heights = cards.map((c) => c.getBoundingClientRect().height);
    return { count: cards.length, cols, maxH: Math.max(...heights), compact: list.classList.contains("compact-grid") };
  });
  assert(many.count >= 16, "16 compact cards render, got " + many.count);
  assert(many.compact && many.cols >= 3, "16 tags fit a multi-column compact grid, cols " + many.cols);
  assert(many.maxH <= 72, "compact cards stay short with many variables, max " + many.maxH);

  await page.click('#varsList .tag-card[data-tag="V1"] .tag-expand');
  await new Promise((r) => setTimeout(r, 80));
  const expanded = await page.evaluate(() => {
    const card = document.querySelector('#varsList .tag-card[data-tag="V1"]');
    const active = document.activeElement;
    const sw = card.querySelector(".switch");
    return {
      expanded: card.classList.contains("expanded"),
      span: getComputedStyle(card).gridColumnStart,
      switchVisible: !!(sw && sw.getClientRects().length),
      forceVisible: [...card.querySelectorAll(".tag-pick button")].some((b) => /אלץ|Force/.test(b.textContent) && b.getClientRects().length),
      focusedInput: !!(active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA"))
    };
  });
  assert(expanded.expanded && expanded.switchVisible && expanded.forceVisible, "tapping the expand arrow expands its toggles");
  assert(!expanded.focusedInput, "expanding a card does not focus an input");
  await page.screenshot({ path: ART + "/plco_v11411_compact_expanded_1024x768.png" });

  await page.click('#varsList .tag-card[data-tag="V1"] .tag-expand');
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.$eval('#varsList .tag-card[data-tag="V1"]', (el) => el.classList.contains("collapsed")), "tapping the header again collapses the card");

  await page.evaluate(() => {
    window.PLC.loadTemplate(5);
    window.PLC.setLang("he");
    window.PLC.state.running = false;
    window.PLC.state.varsCompact = true;
    window.PLC.state.expandedVars = {};
    document.getElementById("controlsDock").classList.add("open");
    document.getElementById("controlsDock").classList.remove("collapsed");
    document.getElementById("varsPanel").classList.add("open");
  });
  await new Promise((r) => setTimeout(r, 120));
  const startBefore = await page.evaluate(() => ({
    value: window.PLC.getTag("Start1"),
    collapsed: document.querySelector('#varsList .tag-card[data-tag="Start1"]').classList.contains("collapsed"),
    pill: document.querySelector('#varsList .tag-card[data-tag="Start1"] .tag-live-pill').textContent
  }));
  assert(startBefore.collapsed && startBefore.value === false, "Start1 compact card starts collapsed and OFF");
  await page.click('#varsList .tag-card[data-tag="Start1"] .tag-live-pill');
  await new Promise((r) => setTimeout(r, 80));
  const startAfter = await page.evaluate(() => ({
    value: window.PLC.getTag("Start1"),
    collapsed: document.querySelector('#varsList .tag-card[data-tag="Start1"]').classList.contains("collapsed"),
    expanded: document.querySelector('#varsList .tag-card[data-tag="Start1"]').classList.contains("expanded"),
    pill: document.querySelector('#varsList .tag-card[data-tag="Start1"] .tag-live-pill').textContent
  }));
  assert(startAfter.value === true, "tapping the Start1 ON/OFF pill toggles the input");
  assert(startAfter.collapsed && !startAfter.expanded, "tapping the input pill does not expand the card");
  assert(/פועל|ON/.test(startAfter.pill), "Start1 pill shows ON after tap, got " + startAfter.pill);

  await page.click('#varsList .tag-card[data-tag="Start1"] .tag-expand');
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.$eval('#varsList .tag-card[data-tag="Start1"]', (el) => el.classList.contains("expanded")), "tapping the expand arrow expands the card");
  await page.click('#varsList .tag-card[data-tag="Start1"] .tag-expand');
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.$eval('#varsList .tag-card[data-tag="Start1"]', (el) => el.classList.contains("collapsed")), "tapping the expand arrow collapses the card");

  const motorBefore = await page.evaluate(() => window.PLC.getTag("Motor"));
  const motorStatus = await page.$eval('#varsList .tag-card[data-tag="Motor"] .tag-live-pill', (el) => ({
    statusOnly: el.classList.contains("status-only"),
    cursor: getComputedStyle(el).cursor,
    canToggle: el.classList.contains("can-toggle")
  }));
  assert(motorStatus.statusOnly && !motorStatus.canToggle && motorStatus.cursor !== "pointer", "Motor output status is not a clickable pill " + JSON.stringify(motorStatus));
  await page.click('#varsList .tag-card[data-tag="Motor"] .tag-expand');
  await new Promise((r) => setTimeout(r, 80));
  const motorAfter = await page.evaluate(() => ({
    value: window.PLC.getTag("Motor"),
    expanded: document.querySelector('#varsList .tag-card[data-tag="Motor"]').classList.contains("expanded"),
    forceVisible: [...document.querySelectorAll('#varsList .tag-card[data-tag="Motor"] .tag-pick button')].some((b) => /אלץ|Force/.test(b.textContent) && b.getClientRects().length)
  }));
  assert(motorAfter.value === motorBefore, "output status does not toggle the output");
  assert(motorAfter.expanded && motorAfter.forceVisible, "expanding the Motor card shows Force controls");

  await page.evaluate(() => {
    const tags = [];
    for (let i = 1; i <= 16; i++) tags.push({ id: "vx" + i, name: "V" + i, type: "BOOL", value: false, pressed: false, control: "switch" });
    window.PLC.state.tags = tags;
    window.PLC.state.varsCompact = true;
    window.PLC.state.expandedVars = {};
    window.PLC.setLang("he");
  });
  await new Promise((r) => setTimeout(r, 80));

  await page.click("#btnVarsDensity");
  await new Promise((r) => setTimeout(r, 80));
  const allOpen = await page.evaluate(() => ({
    label: document.getElementById("btnVarsDensity").textContent,
    collapsed: [...document.querySelectorAll("#varsList .tag-card")].some((c) => c.classList.contains("collapsed")),
    switchVisible: !!document.querySelector("#varsList .switch") && document.querySelector("#varsList .switch").getClientRects().length > 0
  }));
  assert(allOpen.label === "מורחב" && !allOpen.collapsed && allOpen.switchVisible, "Expanded view shows every variable's controls");

  await page.evaluate(() => window.PLC.setTheme("crt"));
  await page.screenshot({ path: ART + "/plco_v11411_expanded_crt_1024x768.png" });
  await page.evaluate(() => {
    window.PLC.setTheme("bw");
    window.PLC.setLang("en");
  });
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.$eval("#btnVarsDensity", (el) => el.textContent) === "Expanded", "English expanded label");

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V11411_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
