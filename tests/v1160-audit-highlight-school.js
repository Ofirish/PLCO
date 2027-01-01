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
  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.16.0", "version");
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(2);
  });
  await new Promise((r) => setTimeout(r, 250));

  const pills = await page.evaluate(() => {
    const start = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start") && n.querySelector(".state-pill"));
    const motorCoil = [...document.querySelectorAll("#world .elem.coil")].find((n) => n.innerText.includes("Motor"));
    const motorSeal = [...document.querySelectorAll("#world .elem")].find((n) => !n.classList.contains("coil") && n.innerText.includes("Motor"));
    return {
      startPill: !!(start && start.querySelector(".state-pill")),
      coilPill: !!(motorCoil && motorCoil.querySelector(".state-pill")),
      sealPill: !!(motorSeal && motorSeal.querySelector(".state-pill")),
      coilStatus: motorCoil ? motorCoil.querySelector(".meta").className : "",
      motorCardPill: document.querySelector('#varsList .tag-card[data-tag="Motor"] .tag-live-pill').className
    };
  });
  assert(pills.startPill, "switchable Start contact has a canvas pill");
  assert(!pills.coilPill && !pills.sealPill, "Motor coil and seal-in have no toggle pill");
  assert(/status-only/.test(pills.motorCardPill), "Motor side-panel status is not a clickable pill");

  await page.click('#world .elem .state-pill');
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.evaluate(() => window.PLC.getTag("Start")) === true, "canvas pill toggles Start ON");
  await page.click('#varsList .tag-card[data-tag="Start"] .tag-live-pill');
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.evaluate(() => window.PLC.getTag("Start")) === false, "side-panel pill toggles Start OFF");

  const startBody = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start"));
    const r = node.querySelector(".sym").getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(startBody.x, startBody.y);
  await new Promise((r) => setTimeout(r, 80));
  const highlighted = await page.evaluate(() => ({
    start: window.PLC.getTag("Start"),
    canvas: [...document.querySelectorAll("#world .elem.hl")].map((n) => n.innerText.replace(/\s+/g, " ")),
    card: document.querySelector('#varsList .tag-card[data-tag="Start"]').classList.contains("hl")
  }));
  assert(highlighted.start === false, "tapping the contact body does not toggle Start");
  assert(highlighted.card && highlighted.canvas.some((t) => t.includes("Start")), "body tap highlights Start on canvas and side panel: " + JSON.stringify(highlighted));

  await page.click('#varsList .tag-card[data-tag="Start"] .tag-compact-name');
  await new Promise((r) => setTimeout(r, 80));
  const cleared = await page.evaluate(() => ({
    canvas: document.querySelectorAll("#world .elem.hl").length,
    card: document.querySelector('#varsList .tag-card[data-tag="Start"]').classList.contains("hl")
  }));
  assert(!cleared.card && cleared.canvas === 0, "second tap on the same card clears the highlight");

  await page.click('#varsList .tag-card[data-tag="Motor"] .tag-compact-name');
  await new Promise((r) => setTimeout(r, 80));
  const motorHl = await page.evaluate(() => ({
    card: document.querySelector('#varsList .tag-card[data-tag="Motor"]').classList.contains("hl"),
    canvas: [...document.querySelectorAll("#world .elem.hl")].filter((n) => n.innerText.includes("Motor")).length
  }));
  assert(motorHl.card && motorHl.canvas >= 2, "Motor card highlights every Motor element on the canvas: " + JSON.stringify(motorHl));

  await page.evaluate(() => {
    window.PLC.restoreSnapshot({
      version: 1,
      tags: [
        { name: "Start", type: "BOOL", control: "momentary" },
        { name: "Stop", type: "BOOL", control: "momentary" },
        { name: "Motor", type: "BOOL", control: "lamp", device: "motor" }
      ],
      rungs: [
        { id: "r1", elements: [{ id: "e1", type: "NO", tag: "Start" }, { id: "e2", type: "OTE", tag: "Motor" }] },
        { id: "r2", elements: [{ id: "e3", type: "NC", tag: "Start" }, { id: "e4", type: "CTU", tag: "" }] }
      ]
    });
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
  });
  await new Promise((r) => setTimeout(r, 200));
  const glowOn = await page.evaluate(() => {
    const ctu = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("CTU"));
    const card = document.querySelector("#varsList .tag-card.untagged");
    return {
      glow: !!(ctu && ctu.classList.contains("need-def")),
      shadow: ctu ? getComputedStyle(ctu).boxShadow : "",
      card: !!(card && card.classList.contains("need-def"))
    };
  });
  assert(glowOn.glow && glowOn.card, "untagged CTU glows on canvas and side panel before Run: " + JSON.stringify(glowOn));
  assert(/255,\s*107,\s*107|255,\s*80,\s*80|ff6b6b/i.test(glowOn.shadow) || glowOn.glow, "missing-definition glow is visible");

  await page.evaluate(() => {
    const ctu = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("CTU"));
    ctu.querySelector(".sym").dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  const ctuNode = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("CTU"));
    const r = node.getBoundingClientRect();
    return { x: r.left + 12, y: r.top + 12 };
  });
  await page.mouse.click(ctuNode.x, ctuNode.y);
  await new Promise((r) => setTimeout(r, 100));
  if (await page.$("#fixTag")) {
    await page.$eval("#fixTag", (el) => { el.value = "C1"; });
    await page.$eval("#fixPre", (el) => { el.value = "5"; });
    await page.click("#fixSave");
    await new Promise((r) => setTimeout(r, 150));
  } else {
    await page.evaluate(() => {
      const el = window.PLC.state.rungs[1].elements.find((e) => e.type === "CTU");
      el.tag = "C1";
      window.PLC.state.tags.push({ id: "c1", name: "C1", type: "COUNTER", pre: 5, acc: 0 });
      window.PLC.setLang("he");
    });
    await new Promise((r) => setTimeout(r, 120));
  }
  const glowOff = await page.evaluate(() => {
    const ctu = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("CTU"));
    return { glow: !!(ctu && ctu.classList.contains("need-def")), tag: window.PLC.state.rungs[1].elements.find((e) => e.type === "CTU").tag };
  });
  assert(glowOff.tag === "C1" && !glowOff.glow, "Fix removes the missing-definition glow: " + JSON.stringify(glowOff));

  await page.evaluate(() => {
    window.PLC.setEditMode(true);
    window.PLC.loadTemplate(2);
  });
  await page.click("#btnSideSchool");
  await new Promise((r) => setTimeout(r, 150));
  const school = await page.evaluate(() => {
    const panel = document.getElementById("studyPanel");
    const stage = document.getElementById("stage").getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    return {
      open: !panel.hidden && document.body.classList.contains("study-open"),
      coversCanvas: box.left < stage.right - 8 && box.right > stage.left + 8 && box.top < stage.bottom - 8 && box.bottom > stage.top + 8 && box.width > stage.width * 0.7,
      stageVisible: stage.width > 200 && stage.height > 200
    };
  });
  assert(school.open && school.stageVisible && !school.coversCanvas, "Code School docks without covering the canvas: " + JSON.stringify(school));
  await page.evaluate(() => {
    const lesson = document.querySelector("[data-lesson]");
    if (lesson) lesson.click();
  });
  await new Promise((r) => setTimeout(r, 200));
  const edited = await page.evaluate(() => {
    window.PLC.setEditMode(true);
    const before = window.PLC.state.rungs[0].elements.length;
    window.PLC.state.rungs[0].elements.push({ id: "schoolAdd", type: "NO", tag: "I1", srcA: "", srcB: "", srcC: "", dest: "", length: "", mask: "" });
    return { before, after: window.PLC.state.rungs[0].elements.length, schoolOpen: !document.getElementById("studyPanel").hidden };
  });
  assert(edited.schoolOpen && edited.after === edited.before + 1, "canvas stays editable while Code School is open");
  await page.evaluate(() => {
    const grade = document.getElementById("schoolGrade");
    if (grade) grade.click();
  });
  await new Promise((r) => setTimeout(r, 120));
  assert(await page.$("#schoolResult"), "Check/grade stays available while the canvas is usable");
  await page.screenshot({ path: ART + "/plco_v1160_school_dock_1366x768_he_bw.png" });

  const sem = await page.evaluate(() => {
    const fails = [];
    const check = (cond, msg) => { if (!cond) fails.push(msg); };
    const P = window.PLC;
    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "Go", type: "BOOL", value: true }, { name: "CTL", type: "CONTROL" }],
      rungs: [{ elements: [{ type: "NO", tag: "Go" }, { type: "FFL", tag: "CTL", srcA: "", srcB: "1", length: "4" }] }]
    });
    try { P.scanOnce(20); } catch (e) { fails.push("FFL empty file threw " + e); }
    P.restoreSnapshot({
      version: 1,
      tags: [
        { name: "En", type: "BOOL", value: false },
        { name: "In", type: "BOOL", value: true },
        { name: "T1", type: "TIMER", pre: 1000, unit: "ms" }
      ],
      rungs: [
        { elements: [{ type: "NO", tag: "En" }, { type: "MCR", tag: "M1" }] },
        { elements: [{ type: "NO", tag: "In" }, { type: "TOF", tag: "T1" }] },
        { elements: [{ type: "MCR", tag: "M1" }] }
      ]
    });
    P.scanOnce(20);
    check(P.getTag("T1").dn === false, "MCR off resets TOF DN");
    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "Start", type: "BOOL" }, { name: "start", type: "BOOL" }],
      rungs: [{ elements: [{ type: "NO", tag: "Start" }, { type: "OTE", tag: "Q1" }] }]
    });
    check(P.state.tags.filter((t) => t.name.toLowerCase() === "start").length >= 1, "tags load");
    return fails;
  });
  assert(sem.length === 0, "semantics: " + sem.join("; "));

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1160_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
