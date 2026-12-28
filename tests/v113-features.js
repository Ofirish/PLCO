const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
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
  await page.setViewport({ width: 1024, height: 620, deviceScaleFactor: 1 });
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("plco.helpHintSeen", "1");
    localStorage.setItem("plco.menuExplain", "0");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC && window.PLC.limTrue);

  const result = await page.evaluate(async () => {
    const fails = [];
    const check = (cond, msg) => { if (!cond) fails.push(msg); };
    const P = window.PLC;
    check(document.getElementById("appVersion").textContent === "v1.14.12", "version");

    check(P.limTrue(10, 15, 20) && !P.limTrue(10, 9, 20), "LIM normal window");
    check(P.limTrue(90, 95, 10) && P.limTrue(90, 5, 10) && !P.limTrue(90, 40, 10), "LIM wrap when low > high");

    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "I1", type: "BOOL" }, { name: "S1", type: "BOOL" }, { name: "Q1", type: "BOOL" }],
      rungs: [{ elements: [{ type: "NO", tag: "I1" }, { type: "ONS", tag: "S1" }, { type: "OTE", tag: "Q1" }] }]
    });
    P.setTag("I1", true); P.scanOnce(20);
    check(P.getTag("Q1") === true, "ONS first scan");
    P.scanOnce(20);
    check(P.getTag("Q1") === false, "ONS second scan");

    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "I1", type: "BOOL" }, { name: "OS1", type: "CONTROL" }, { name: "Q1", type: "BOOL" }],
      rungs: [{ elements: [{ type: "NO", tag: "I1" }, { type: "OSR", tag: "OS1", dest: "Q1" }] }]
    });
    P.setTag("I1", true); P.scanOnce(20);
    check(P.getTag("Q1") === true, "OSR rise");
    P.scanOnce(20);
    check(P.getTag("Q1") === false, "OSR holds one scan");

    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "I1", type: "BOOL", value: true }, { name: "OS1", type: "CONTROL" }, { name: "Q1", type: "BOOL" }],
      rungs: [{ elements: [{ type: "NO", tag: "I1" }, { type: "OSF", tag: "OS1", dest: "Q1" }] }]
    });
    P.scanOnce(20);
    P.setTag("I1", false); P.scanOnce(20);
    check(P.getTag("Q1") === true, "OSF fall");

    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "N1", type: "INT", value: -7 }, { name: "N2", type: "INT" }],
      rungs: [
        { elements: [{ type: "NEG", srcA: "N1", dest: "N2" }] },
        { elements: [{ type: "CLR", dest: "N1" }] }
      ]
    });
    P.scanOnce(20);
    check(P.getTag("N2") === 7, "NEG");
    check(P.getTag("N1") === 0, "CLR");

    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "N1", type: "INT", value: 0x15 }, { name: "Q1", type: "BOOL" }],
      rungs: [{ elements: [{ type: "MEQ", srcA: "N1", srcB: "15", srcC: "5" }, { type: "OTE", tag: "Q1" }] }]
    });
    P.scanOnce(20);
    check(P.getTag("Q1") === true, "MEQ masked equal");

    P.restoreSnapshot({
      version: 1,
      tags: [
        { name: "Up", type: "BOOL" }, { name: "Down", type: "BOOL" },
        { name: "C1", type: "COUNTER", pre: 2 }
      ],
      rungs: [{ elements: [{ type: "NO", tag: "Up" }, { type: "CTUD", tag: "C1", srcA: "Down" }] }]
    });
    P.setTag("Up", true); P.scanOnce(20);
    P.setTag("Up", false); P.scanOnce(20);
    P.setTag("Up", true); P.scanOnce(20);
    check(P.getTag("C1").acc === 2 && P.getTag("C1").dn === true, "CTUD counts up to DN");
    P.setTag("Up", false); P.setTag("Down", true); P.scanOnce(20);
    check(P.getTag("C1").acc === 1, "CTUD counts down");

    P.restoreSnapshot({
      version: 1,
      tags: [
        { name: "Shift", type: "BOOL" }, { name: "Load", type: "BOOL", value: true },
        { name: "CTL", type: "CONTROL" }, { name: "Word", type: "INT", value: 1 }
      ],
      rungs: [{ elements: [{ type: "NO", tag: "Shift" }, { type: "BSL", tag: "CTL", srcA: "Word", srcC: "Load", length: "8" }] }]
    });
    P.setTag("Shift", true); P.scanOnce(20);
    check(P.getTag("Word") === 3, "BSL shifts left and loads bit 0, got " + P.getTag("Word"));

    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "W", type: "INT", value: 0 }, { name: "In", type: "BOOL", value: true }],
      rungs: [{ elements: [{ type: "NO", tag: "In" }, { type: "OTE", tag: "W.3" }] }]
    });
    P.scanOnce(20);
    check(P.getTag("W") === 8, "bit coil sets INT bit 3");

    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "Skip", type: "BOOL", value: true }, { name: "Q1", type: "BOOL" }],
      rungs: [
        { elements: [{ type: "NO", tag: "Skip" }, { type: "JMP", tag: "L1" }] },
        { elements: [{ type: "OTE", tag: "Q1" }] },
        { elements: [{ type: "LBL", tag: "L1" }] }
      ]
    });
    P.scanOnce(20);
    check(P.getTag("Q1") === false, "JMP skips the Q1 rung");

    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "En", type: "BOOL", value: false }, { name: "Q1", type: "BOOL", value: true }],
      rungs: [
        { elements: [{ type: "NO", tag: "En" }, { type: "MCR", tag: "En" }] },
        { elements: [{ type: "OTE", tag: "Q1" }] }
      ]
    });
    P.scanOnce(20);
    check(P.getTag("Q1") === false, "MCR false zone de-energizes OTE");

    P.restoreSnapshot({
      version: 1,
      tags: [
        { name: "Step", type: "BOOL" }, { name: "SQC", type: "CONTROL" },
        { name: "Recipe", type: "ARRAY", len: 4, data: [1, 2, 4, 8] }, { name: "Dest", type: "INT" }
      ],
      rungs: [{ elements: [{ type: "NO", tag: "Step" }, { type: "SQO", tag: "SQC", srcA: "Recipe", dest: "Dest", length: "4", mask: "15" }] }]
    });
    P.setTag("Step", true); P.scanOnce(20);
    check(P.getTag("Dest") === 2, "SQO advances and writes step, got " + P.getTag("Dest"));

    P.restoreSnapshot({
      version: 1,
      tags: [
        { name: "Load", type: "BOOL" }, { name: "Unload", type: "BOOL" },
        { name: "FFC", type: "CONTROL" }, { name: "Queue", type: "ARRAY", len: 4, data: [0, 0, 0, 0] },
        { name: "Src", type: "INT", value: 7 }, { name: "Out", type: "INT" }
      ],
      rungs: [
        { elements: [{ type: "NO", tag: "Load" }, { type: "FFL", tag: "FFC", srcA: "Queue", srcB: "Src", length: "4" }] },
        { elements: [{ type: "NO", tag: "Unload" }, { type: "FFU", tag: "FFC", srcA: "Queue", dest: "Out", length: "4" }] }
      ]
    });
    P.setTag("Load", true); P.scanOnce(20);
    P.setTag("Load", false); P.setTag("Unload", true); P.scanOnce(20);
    check(P.getTag("Out") === 7, "FIFO load then unload");

    P.restoreSnapshot({
      version: 1,
      tags: [
        { name: "SP", type: "REAL", value: 60 }, { name: "PV", type: "REAL", value: 20 },
        { name: "CV", type: "REAL" }, { name: "PID1", type: "PID", kp: 1, ki: 0, kd: 0 }
      ],
      rungs: [{ elements: [{ type: "PID", tag: "PID1", srcA: "SP", srcB: "PV", dest: "CV" }] }]
    });
    P.scanOnce(20);
    check(P.getTag("CV") > 0, "PID produces a control value");

    const packed = await P.encodeShare();
    const decoded = await P.decodeShare(packed);
    check(decoded && Array.isArray(decoded.rungs), "share round-trip");

    P.restoreSnapshot({
      version: 1,
      tags: [{ name: "I1", type: "BOOL", value: false }, { name: "Q1", type: "BOOL" }],
      rungs: [{ elements: [{ type: "NO", tag: "I1" }, { type: "OTE", tag: "Q1" }] }]
    });
    const i1 = P.state.tags.find((t) => t.name === "I1");
    i1.forced = true; i1.forceValue = true;
    P.state.forcesEnabled = true;
    P.applyForces();
    P.scanOnce(20);
    check(P.getTag("I1") === true && P.getTag("Q1") === true, "force input ON drives logic");

    P.loadTemplate(1);
    const lesson = P.LESSONS[0];
    P.state.rungs = [{ id: "r", elements: [{ id: "a", type: "NO", tag: "I1" }, { id: "b", type: "OTE", tag: "Q1" }] }];
    const grade = P.gradeLesson(lesson);
    check(grade.every((g) => g.pass), "Code School grades a correct lesson 1");

    for (let id = 30; id <= 37; id++) {
      P.loadTemplate(id);
      check(P.diagnose().length === 0, "T" + id + " diagnostics " + JSON.stringify(P.diagnose()));
    }
    return fails;
  });
  assert(result.length === 0, result.join("\n"));

  await page.evaluate(() => {
    window.PLC.loadTemplate(2);
    window.PLC.setEditMode(true);
    window.PLC.state.paletteTab = "advanced";
    window.PLC.state.paletteOpen = true;
    document.getElementById("palettePanel").classList.add("open");
    document.getElementById("btnPalette").click();
  });
  await page.evaluate(() => {
    window.PLC.setEditMode(true);
    window.PLC.state.paletteOpen = true;
    window.PLC.state.paletteTab = "advanced";
    const panel = document.getElementById("palettePanel");
    panel.classList.add("open");
    panel.classList.remove("collapsed");
    const tabs = [...document.querySelectorAll("#paletteTabs button")];
    const adv = tabs.find((b) => /Advanced/.test(b.textContent));
    if (adv) adv.click();
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: ART + "/plco_v113_palette_1024x620.png" });

  await page.evaluate(() => {
    window.PLC.loadTemplate(2);
    const start = window.PLC.state.tags.find((t) => t.name === "Start");
    start.forced = true; start.forceValue = true;
    window.PLC.state.forcesEnabled = true;
    window.PLC.applyForces();
    window.PLC.state.watch = ["Start", "Stop", "Motor"];
    window.PLC.state.watchOpen = true;
    window.PLC.scanOnce(20);
    window.PLC.state.watchOpen = true;
    document.getElementById("watchPanel").hidden = false;
    document.getElementById("watchPanel").classList.add("open");
    document.getElementById("forcesWarn").hidden = false;
  });
  await page.evaluate(() => {
    window.PLC.state.watchOpen = true;
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC);
  await page.evaluate(() => {
    window.PLC.loadTemplate(2);
    const start = window.PLC.state.tags.find((t) => t.name === "Start");
    start.forced = true; start.forceValue = true;
    window.PLC.state.forcesEnabled = true;
    window.PLC.applyForces();
    window.PLC.state.watch = ["Start", "Stop", "Motor"];
    window.PLC.state.watchOpen = true;
    window.PLC.scanOnce(20);
    document.getElementById("btnWatch").click();
  });
  await page.evaluate(() => {
    if (document.getElementById("watchPanel").hidden) document.getElementById("btnWatch").click();
    window.PLC.state.watchOpen = true;
    document.getElementById("watchPanel").hidden = false;
    const start = window.PLC.state.tags.find((t) => t.name === "Start");
    start.forced = true; start.forceValue = true;
    window.PLC.applyForces();
    window.PLC.scanOnce(20);
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: ART + "/plco_v113_watch_forces_1024x620.png" });

  await page.evaluate(() => {
    window.PLC.loadTemplate(37);
    for (let i = 0; i < 50; i++) window.PLC.scanOnce(20);
    window.PLC.state.plantOpen = true;
    document.getElementById("plantPanel").classList.add("open");
    document.getElementById("plantPanel").classList.remove("collapsed");
    document.getElementById("btnPlantToggle").click();
  });
  await page.evaluate(() => {
    window.PLC.state.plantOpen = true;
    const panel = document.getElementById("plantPanel");
    panel.classList.add("open");
    panel.classList.remove("collapsed");
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: ART + "/plco_v113_pid_1024x620.png" });

  await page.evaluate(() => {
    window.PLC.state.plantOpen = false;
    window.PLC.openStudy("school");
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: ART + "/plco_v113_school_1024x620.png" });

  await page.evaluate(() => {
    document.getElementById("studyPanel").hidden = true;
    document.getElementById("btnMenu").click();
    document.getElementById("btnShare").click();
  });
  await new Promise((r) => setTimeout(r, 500));
  await page.screenshot({ path: ART + "/plco_v113_share_qr_1024x620.png" });

  await page.evaluate(() => {
    const close = document.getElementById("modalClose");
    if (close) close.click();
    window.PLC.setLang("he");
    window.PLC.openStudy("school");
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: ART + "/plco_v113_he_1024x620.png" });

  // layout overflow checks
  for (const vp of [{ w: 1024, h: 620 }, { w: 800, h: 1280 }, { w: 1440, h: 900 }]) {
    await page.setViewport({ width: vp.w, height: vp.h });
    await page.evaluate(() => window.PLC.loadTemplate(2));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    assert(!overflow, "horizontal overflow at " + vp.w + "x" + vp.h);
  }

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V113_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
