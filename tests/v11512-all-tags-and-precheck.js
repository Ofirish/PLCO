const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function boot(page, spec) {
  await page.setViewport({
    width: spec.w,
    height: spec.h,
    deviceScaleFactor: 1,
    hasTouch: !!spec.touch,
    isMobile: !!spec.touch
  });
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

async function shownTags(page) {
  return page.evaluate(() => [...document.querySelectorAll("#varsList .tag-card")].map((c) => c.dataset.tag));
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
  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.16.1", "version");
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.restoreSnapshot({
      version: 1,
      tags: [
        { name: "Start", type: "BOOL", control: "switch" },
        { name: "T1", type: "TIMER", pre: 1000, unit: "s" },
        { name: "C1", type: "COUNTER", pre: 3 },
        { name: "Lamp", type: "BOOL", control: "lamp", device: "lamp" }
      ],
      rungs: [
        { id: "r1", elements: [{ id: "e1", type: "NO", tag: "Start" }, { id: "e2", type: "TON", tag: "T1" }] },
        { id: "r2", elements: [{ id: "e3", type: "NO", tag: "Start" }, { id: "e4", type: "CTU", tag: "C1" }] },
        { id: "r3", elements: [{ id: "e5", type: "GEQ", srcA: "C1.ACC", srcB: "3" }, { id: "e6", type: "OTE", tag: "Lamp" }] }
      ]
    });
  });
  await new Promise((r) => setTimeout(r, 200));
  let names = await shownTags(page);
  ["Start", "T1", "C1", "Lamp"].forEach((name) => assert(names.includes(name), "side panel shows " + name + " in " + names.join(",")));
  assert(new Set(names).size === names.length, "each tag appears once");
  await page.click('#varsList .tag-card[data-tag="T1"] .tag-expand');
  await new Promise((r) => setTimeout(r, 80));
  const timerCard = await page.$eval('#varsList .tag-card[data-tag="T1"]', (el) => el.innerText);
  assert(/PRE/.test(timerCard) && /ACC/.test(timerCard) && /DN/.test(timerCard) && /TT/.test(timerCard) && /EN/.test(timerCard), "expanded timer shows PRE/ACC/DN/TT/EN: " + timerCard);
  await page.screenshot({ path: ART + "/plco_v11512_side_tags_1366x768_he_bw.png" });

  await page.evaluate(() => {
    window.PLC.state.rungs.push({
      id: "r4",
      elements: [{ id: "e7", type: "NO", tag: "GhostIn" }, { id: "e8", type: "OTE", tag: "GhostOut" }]
    });
    window.PLC.setLang("he");
  });
  await new Promise((r) => setTimeout(r, 120));
  names = await shownTags(page);
  assert(names.includes("GhostIn") && names.includes("GhostOut"), "undeclared referenced tags appear: " + names.join(","));
  assert(await page.evaluate(() => window.PLC.state.tags.some((t) => t.name === "GhostIn" && t.type === "BOOL")), "undeclared contact tag is auto-declared BOOL");

  await page.evaluate(() => {
    const t1 = window.PLC.state.tags.find((t) => t.name === "T1");
    t1.pre = 0;
    window.PLC.state.rungs = window.PLC.state.rungs.filter((r) => r.id !== "r4");
    window.PLC.setLang("he");
  });
  await page.click("#btnRun");
  await new Promise((r) => setTimeout(r, 150));
  const blocked = await page.evaluate(() => ({
    running: window.PLC.state.running,
    panel: document.getElementById("problemsPanel").classList.contains("open") || document.getElementById("problemsStrip").classList.contains("open"),
    text: (document.getElementById("problemsList").innerText + " " + document.getElementById("problemsStrip").innerText),
    badge: document.querySelector("#world .elem.problem-mark")
  }));
  assert(!blocked.running, "TON PRE 0 blocks Run");
  assert(blocked.panel && /PRE/.test(blocked.text), "problems panel explains the timer PRE error: " + blocked.text);
  assert(blocked.badge, "canvas shows a problem badge on the broken timer");
  await page.screenshot({ path: ART + "/plco_v11512_problems_1366x768_he_bw.png" });

  await page.click("#problemsList .problem-fix");
  await new Promise((r) => setTimeout(r, 80));
  const fixOpen = await page.evaluate(() => ({
    open: document.getElementById("fixBack").classList.contains("open"),
    pre: document.getElementById("fixPre") && document.getElementById("fixPre").value,
    saveRun: document.getElementById("fixSaveRun").textContent
  }));
  assert(fixOpen.open && Number(fixOpen.pre) > 0, "Fix dialog opens with a suggested PRE");
  assert(fixOpen.saveRun === "שמור והרץ", "Hebrew Save & run");
  await page.screenshot({ path: ART + "/plco_v11512_fix_dialog_1366x768_he_bw.png" });
  await page.click("#fixSaveRun");
  await new Promise((r) => setTimeout(r, 150));
  assert(await page.evaluate(() => window.PLC.state.running && window.PLC.state.tags.find((t) => t.name === "T1").pre > 0), "Save & run sets PRE and starts Run");
  await page.click("#btnRun");

  await page.evaluate(() => {
    window.PLC.state.running = false;
    const ton = window.PLC.state.rungs[0].elements.find((e) => e.type === "TON");
    ton.tag = "";
    window.PLC.setLang("he");
  });
  await page.click("#btnRun");
  await new Promise((r) => setTimeout(r, 120));
  assert(!(await page.evaluate(() => window.PLC.state.running)), "missing tag blocks Run");
  const fixSel = await page.evaluate(() => document.querySelector("#problemsList .problem-fix") ? "#problemsList .problem-fix" : "#problemsStrip .problem-fix");
  assert(await page.$(fixSel), "missing tag problem has a Fix link");
  await page.click(fixSel);
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.$("#fixTag"), "missing tag Fix dialog has a tag field");
  await page.$eval("#fixTag", (el) => { el.value = "T1"; });
  await page.click("#fixSave");
  await new Promise((r) => setTimeout(r, 120));
  assert(await page.evaluate(() => window.PLC.state.rungs[0].elements.some((e) => e.type === "TON" && e.tag === "T1")), "missing tag fix saves the tag");

  await page.evaluate(() => {
    window.PLC.restoreSnapshot({
      version: 1,
      tags: [
        { name: "Start", type: "BOOL", control: "switch" },
        { name: "Motor", type: "BOOL", control: "lamp", device: "motor" }
      ],
      rungs: [
        { id: "r1", elements: [{ id: "e1", type: "NO", tag: "Start" }, { id: "e2", type: "OTE", tag: "Motor" }] },
        { id: "r2", elements: [{ id: "e3", type: "NO", tag: "Start" }, { id: "e4", type: "OTE", tag: "Motor" }] }
      ]
    });
    window.PLC.setLang("en");
  });
  await page.click("#btnRun");
  await new Promise((r) => setTimeout(r, 120));
  const warn = await page.evaluate(() => ({
    running: window.PLC.state.running,
    text: document.getElementById("problemsList").innerText + document.getElementById("problemsStrip").innerText,
    anyway: !!document.querySelector("#problemsActions .btnRunAnyway, #problemsStripActions .btnRunAnyway")
  }));
  assert(!warn.running && warn.anyway && /OTE|coil|Motor/i.test(warn.text), "double-coil warning is shown in English: " + warn.text);
  const anywaySel = await page.evaluate(() => document.getElementById("problemsPanel").classList.contains("open") ? "#problemsActions .btnRunAnyway" : "#problemsStripActions .btnRunAnyway");
  await page.click(anywaySel);
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.evaluate(() => window.PLC.state.running), "Run anyway starts after a warning");

  await boot(page, { w: 1024, h: 768, touch: true });
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(15);
  });
  await new Promise((r) => setTimeout(r, 150));
  const tabletDesktop = await page.evaluate(() => document.body.classList.contains("desktop-layout"));
  if (!tabletDesktop) {
    await page.click("#btnDrawer");
    await new Promise((r) => setTimeout(r, 150));
  }
  const tabletNames = await shownTags(page);
  ["Pulse", "Reset", "C1", "L_EQU", "L_LEQ"].forEach((name) => assert(tabletNames.includes(name), "tablet variables list shows " + name));
  await page.evaluate(() => {
    const c1 = window.PLC.state.tags.find((t) => t.name === "C1");
    c1.pre = 0;
  });
  await page.click("#btnStep");
  await new Promise((r) => setTimeout(r, 120));
  const tabletProblem = await page.evaluate(() => ({
    scan: window.PLC.state.scanCount,
    open: document.getElementById("problemsPanel").classList.contains("open") || document.getElementById("problemsStrip").classList.contains("open"),
    text: document.getElementById("problemsList").innerText + document.getElementById("problemsStrip").innerText
  }));
  assert(tabletProblem.scan === 0 && tabletProblem.open && /PRE|מונה/.test(tabletProblem.text), "tablet Step is blocked by counter PRE 0: " + JSON.stringify(tabletProblem));

  await boot(page, { w: 1366, h: 768 });
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
  });
  for (const width of [260, 340, 480]) {
    await page.evaluate((w) => { document.body.style.setProperty("--desk-side", w + "px"); }, width);
    await new Promise((r) => setTimeout(r, 80));
    const header = await page.evaluate(() => {
      const panel = document.getElementById("varsPanel");
      const ids = ["varsTitle", "btnVarsDensity", "newTagName", "newTagType", "btnAddTag", "btnSideVars", "btnSideExplain", "btnSideProblems", "btnVarsGroup", "btnSideCollapse"];
      const box = panel.getBoundingClientRect();
      const hidden = ids.filter((id) => {
        const el = document.getElementById(id);
        if (!el) return true;
        const r = el.getBoundingClientRect();
        return r.width < 8 || r.height < 8 || r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1;
      });
      return {
        panelOverflow: panel.scrollWidth > panel.clientWidth + 1,
        toolbarOverflow: document.querySelector(".vars-toolbar").scrollWidth > document.querySelector(".vars-toolbar").clientWidth + 1,
        toolsOverflow: document.getElementById("sideTools").scrollWidth > document.getElementById("sideTools").clientWidth + 1,
        hidden
      };
    });
    assert(!header.panelOverflow && !header.toolbarOverflow && !header.toolsOverflow, "panel " + width + "px has no horizontal overflow " + JSON.stringify(header));
    assert(header.hidden.length === 0, "panel " + width + "px header controls fully visible: " + header.hidden.join(","));
  }
  await page.evaluate(() => { document.body.style.setProperty("--desk-side", "340px"); });

  await page.evaluate(() => {
    window.PLC.restoreSnapshot({
      version: 1,
      tags: [
        { name: "Start", type: "BOOL", control: "momentary" },
        { name: "Stop", type: "BOOL", control: "momentary" },
        { name: "Motor", type: "BOOL", control: "lamp", device: "motor" }
      ],
      rungs: [
        { id: "r1", elements: [
          { id: "e1", type: "BRANCH", legs: [[{ id: "e1a", type: "NO", tag: "Start" }], [{ id: "e1b", type: "NO", tag: "Motor" }]] },
          { id: "e2", type: "NC", tag: "Stop" },
          { id: "e3", type: "OTE", tag: "Motor" }
        ] },
        { id: "r2", elements: [{ id: "e4", type: "NC", tag: "Start" }, { id: "e5", type: "CTU", tag: "" }] },
        { id: "r3", elements: [] }
      ]
    });
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
  });
  await new Promise((r) => setTimeout(r, 200));
  const shotPanel = await page.evaluate(() => ({
    tags: [...document.querySelectorAll("#varsList .tag-card")].map((c) => c.dataset.tag).filter(Boolean),
    untagged: [...document.querySelectorAll("#varsList .tag-card.untagged")].map((c) => c.innerText),
    ctu: [...document.querySelectorAll("#world .elem")].map((n) => n.innerText).find((t) => t.includes("CTU")) || "",
    ctuTag: ([...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("CTU")) || {}).querySelector?.(".tag")?.textContent || "",
    ctuMeta: ([...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("CTU")) || {}).querySelector?.(".meta")?.textContent || ""
  }));
  ["Start", "Stop", "Motor"].forEach((name) => assert(shotPanel.tags.includes(name), "screenshot circuit panel shows " + name));
  assert(shotPanel.untagged.some((t) => /CTU/.test(t) && /חסר תג/.test(t)), "untagged CTU appears in the side panel: " + shotPanel.untagged.join(" | "));
  assert(/חסר תג/.test(shotPanel.ctu), "untagged CTU canvas placeholder: " + shotPanel.ctu);
  const plain = (text) => String(text || "").replace(/[\u2066\u2067\u2068\u2069\u200E\u200F\u202A-\u202E]/g, "");
  assert(plain(shotPanel.ctuTag) === "חסר תג", "untagged CTU tag line shows missing tag once: " + shotPanel.ctuTag);
  assert(plain(shotPanel.ctuMeta) === "חסר PRE", "untagged CTU meta shows PRE state: " + shotPanel.ctuMeta);
  assert((shotPanel.ctu.match(/חסר תג/g) || []).length === 1, "untagged CTU shows missing tag only once: " + shotPanel.ctu);
  await page.screenshot({ path: ART + "/plco_v11512_untagged_panel_1366x768_he_bw.png" });

  await page.click("#btnRun");
  await new Promise((r) => setTimeout(r, 150));
  const shotRun = await page.evaluate(() => ({
    running: window.PLC.state.running,
    text: document.getElementById("problemsList").innerText + " " + document.getElementById("problemsStrip").innerText,
    fix: !!document.querySelector("#problemsList .problem-fix, #problemsStrip .problem-fix")
  }));
  assert(!shotRun.running, "untagged CTU blocks Run");
  assert(/CTU/.test(shotRun.text) && /תג/.test(shotRun.text) && shotRun.fix, "Run lists the CTU missing-tag error with Fix: " + shotRun.text);
  assert(/ריק|שלב 3/.test(shotRun.text), "empty rung 3 is listed as a warning: " + shotRun.text);
  await page.screenshot({ path: ART + "/plco_v11512_ctu_missing_tag_problems_1366x768_he_bw.png" });
  const ctuFix = await page.evaluate(() => {
    const rows = [...document.querySelectorAll("#problemsList .problem-row, #problemsStrip .problem-row")];
    const row = rows.find((r) => /CTU/.test(r.innerText) && /תג/.test(r.innerText));
    return row && row.querySelector(".problem-fix") ? true : false;
  });
  assert(ctuFix, "CTU missing-tag row has a Fix link");
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll("#problemsList .problem-row, #problemsStrip .problem-row")];
    const row = rows.find((r) => /CTU/.test(r.innerText) && /תג/.test(r.innerText));
    row.querySelector(".problem-fix").click();
  });
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.$("#fixTag") && await page.$("#fixPre"), "Fix dialog sets tag and PRE");
  await page.$eval("#fixTag", (el) => { el.value = "C1"; });
  await page.$eval("#fixPre", (el) => { el.value = "5"; });
  await page.screenshot({ path: ART + "/plco_v11512_ctu_fix_dialog_1366x768_he_bw.png" });
  await page.click("#fixSaveRun");
  await new Promise((r) => setTimeout(r, 150));
  const afterFix = await page.evaluate(() => ({
    running: window.PLC.state.running,
    tag: window.PLC.state.rungs[1].elements.find((e) => e.type === "CTU").tag,
    pre: window.PLC.getTag("C1") && window.PLC.getTag("C1").pre
  }));
  assert(afterFix.tag === "C1" && afterFix.pre === 5 && afterFix.running, "Fix sets C1 and PRE, then Run starts: " + JSON.stringify(afterFix));
  await page.click("#btnRun");

  await page.evaluate(() => {
    window.PLC.restoreSnapshot({
      version: 1,
      tags: [
        { name: "Pulse", type: "BOOL", control: "momentary" },
        { name: "C1", type: "COUNTER", pre: 5 }
      ],
      rungs: [{ id: "r1", elements: [{ id: "e1", type: "NO", tag: "Pulse" }, { id: "e2", type: "CTU", tag: "C1" }] }]
    });
    window.PLC.setLang("he");
  });
  await new Promise((r) => setTimeout(r, 150));
  const beforeCount = await page.evaluate(() => [...document.querySelectorAll("#world .elem")].map((n) => n.innerText.replace(/\s+/g, " ")).find((t) => t.includes("CTU")));
  assert(/0\s*\/\s*5/.test(beforeCount) && /C1/.test(beforeCount) && /DN/.test(beforeCount), "CTU block shows tag and ACC / PRE: " + beforeCount);
  await page.click("#btnRun");
  await new Promise((r) => setTimeout(r, 80));
  await page.evaluate(() => { window.PLC.pulse("Pulse"); });
  await new Promise((r) => setTimeout(r, 80));
  const afterCount = await page.evaluate(() => ({
    acc: window.PLC.getTag("C1").acc,
    text: [...document.querySelectorAll("#world .elem")].map((n) => n.innerText.replace(/\s+/g, " ")).find((t) => t.includes("CTU")),
    bar: !!document.querySelector("#world .elem .bar")
  }));
  assert(afterCount.acc === 1 && /1\s*\/\s*5/.test(afterCount.text) && afterCount.bar, "CTU counting increments ACC on the block: " + JSON.stringify(afterCount));
  await page.click("#btnRun");

  await page.evaluate(() => {
    window.PLC.loadTemplate(2);
    window.PLC.setEditMode(true);
    window.PLC.state.paletteTab = "counters";
  });
  await page.evaluate(() => window.PLC.setLang("he"));
  await new Promise((r) => setTimeout(r, 120));
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll("#paletteTabs button")].find((b) => /מונים|Counters/.test(b.textContent));
    if (tab) tab.click();
  });
  await new Promise((r) => setTimeout(r, 80));
  await page.evaluate(() => {
    const item = [...document.querySelectorAll("#paletteItems .pal-item")].find((b) => b.textContent.trim() === "CTU");
    if (item) item.click();
  });
  await new Promise((r) => setTimeout(r, 150));
  const dropped = await page.evaluate(() => {
    const el = window.PLC.state.rungs[0].elements.find((e) => e.type === "CTU");
    const tag = el && window.PLC.state.tags.find((t) => t.name === el.tag);
    return {
      tag: el && el.tag,
      pre: tag && tag.pre,
      panel: [...document.querySelectorAll("#varsList .tag-card")].map((c) => c.dataset.tag)
    };
  });
  assert(dropped.tag === "C1" && dropped.pre === 5 && dropped.panel.includes("C1"), "palette CTU gets C1 with PRE and appears in the panel: " + JSON.stringify(dropped));

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V11512_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
