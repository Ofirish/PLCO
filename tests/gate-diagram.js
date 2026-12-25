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
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC && window.PLC.rungGateModel);

  const result = await page.evaluate(() => {
    const fails = [];
    const check = (cond, msg) => { if (!cond) fails.push(msg); };
    const P = window.PLC;

    const loadCombo = () => {
      P.restoreSnapshot({
        version: 1,
        tags: [
          { name: "I1", type: "BOOL" }, { name: "I2", type: "BOOL" }, { name: "I3", type: "BOOL" },
          { name: "Q1", type: "BOOL", control: "lamp", device: "lamp" }
        ],
        rungs: [{ elements: [
          { type: "BRANCH", legs: [
            [{ type: "NO", tag: "I1" }, { type: "NC", tag: "I2" }],
            [{ type: "NO", tag: "I3" }]
          ]},
          { type: "OTE", tag: "Q1" }
        ]}]
      });
    };

    loadCombo();
    const model = P.rungGateModel(P.state.rungs[0]);
    const astGate = P.astToGate(P.parseBool("(I1 * !I2) + I3"));
    check(model.sig === P.gateSig(astGate), "combo gate sig matches expression tree: " + model.sig);
    check(model.sig === "OR(AND(I1,NOT I2),I3)", "combo signature " + model.sig);
    for (let mask = 0; mask < 8; mask++) {
      const env = { I1: !!(mask & 4), I2: !!(mask & 2), I3: !!(mask & 1) };
      P.setTag("I1", env.I1); P.setTag("I2", env.I2); P.setTag("I3", env.I3); P.setTag("Q1", false);
      P.scanOnce(20);
      check(P.evalGate(model.tree, env) === !!P.getTag("Q1"), "combo live " + mask);
    }

    P.restoreSnapshot({
      version: 1,
      tags: [
        { name: "A", type: "BOOL" }, { name: "B", type: "BOOL" }, { name: "C", type: "BOOL" },
        { name: "Q1", type: "BOOL", control: "lamp", device: "lamp" }
      ],
      rungs: [{ elements: [
        { type: "BRANCH", legs: [
          [{ type: "NO", tag: "A" }, { type: "BRANCH", legs: [[{ type: "NO", tag: "B" }], [{ type: "NC", tag: "C" }]] }],
          [{ type: "NO", tag: "C" }]
        ]},
        { type: "OTE", tag: "Q1" }
      ]}]
    });
    const nested = P.rungGateModel(P.state.rungs[0]);
    check(nested.sig === "OR(AND(A,OR(B,NOT C)),C)", "nested signature " + nested.sig);
    for (let mask = 0; mask < 8; mask++) {
      const env = { A: !!(mask & 4), B: !!(mask & 2), C: !!(mask & 1) };
      P.setTag("A", env.A); P.setTag("B", env.B); P.setTag("C", env.C); P.setTag("Q1", false);
      P.scanOnce(20);
      check(P.evalGate(nested.tree, env) === !!P.getTag("Q1"), "nested live " + mask);
    }

    P.loadTemplate(8);
    const timer = P.rungGateModel(P.state.rungs[0]);
    check(timer.skip === true, "timer rung is marked as function-block logic");
    check(timer.sig.indexOf("TON") >= 0, "timer appears as a function block " + timer.sig);

    P.state.gateStyle = "iec";
    const snap = P.snapshot();
    check(snap.gateStyle === "iec", "snapshot stores IEC style");
    P.state.gateStyle = "ansi";
    P.restoreSnapshot(snap);
    check(P.state.gateStyle === "iec", "import restores gate style");
    return fails;
  });
  assert(result.length === 0, result.join("\n"));

  await page.evaluate(() => {
    const P = window.PLC;
    P.restoreSnapshot({
      version: 1,
      tags: [
        { name: "I1", type: "BOOL", value: true }, { name: "I2", type: "BOOL", value: false }, { name: "I3", type: "BOOL", value: false },
        { name: "Q1", type: "BOOL", control: "lamp", device: "lamp" }
      ],
      rungs: [{ elements: [
        { type: "BRANCH", legs: [
          [{ type: "NO", tag: "I1" }, { type: "NC", tag: "I2" }],
          [{ type: "NO", tag: "I3" }]
        ]},
        { type: "OTE", tag: "Q1" }
      ]}],
      gateStyle: "iec"
    });
    P.scanOnce(20);
    P.setLang("en");
    P.openStudy("gates");
  });
  await new Promise((r) => setTimeout(r, 200));
  const labels = await page.$$eval(".gate-svg text", (nodes) => nodes.map((n) => n.textContent));
  assert(labels.includes("I1") && labels.includes("I2") && labels.includes("I3") && labels.includes("Q1"), "gate labels missing " + labels.join(","));
  await page.screenshot({ path: ART + "/plco_gates_iec_1024x620.png" });

  await page.evaluate(() => {
    document.getElementById("gateAnsi").click();
  });
  await new Promise((r) => setTimeout(r, 150));
  await page.screenshot({ path: ART + "/plco_gates_ansi_1024x620.png" });

  await page.evaluate(() => {
    window.PLC.state.gateStyle = "iec";
    window.PLC.setLang("he");
    window.PLC.openStudy("gates");
  });
  await new Promise((r) => setTimeout(r, 150));
  await page.screenshot({ path: ART + "/plco_gates_he_1024x620.png" });

  await page.evaluate(() => {
    window.PLC.setLang("en");
    window.PLC.loadTemplate(2);
  });
  await page.setViewport({ width: 1024, height: 620, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await new Promise((r) => setTimeout(r, 200));
  const box = await page.$eval("#world .elem", (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.touchscreen.touchStart(box.x, box.y);
  await new Promise((r) => setTimeout(r, 700));
  await page.touchscreen.touchEnd();
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: ART + "/plco_touch_editor_picker_1024x620.png" });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("GATE_DIAGRAM_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
