const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function boot(page, mobile) {
  await page.setViewport({
    width: mobile ? 1024 : 1280,
    height: mobile ? 620 : 800,
    isMobile: !!mobile,
    hasTouch: !!mobile,
    deviceScaleFactor: 1
  });
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("plco.helpHintSeen", "1");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC && window.PLC.parseBool);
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
  await boot(page, false);

  const logic = await page.evaluate(() => {
    const fails = [];
    const check = (cond, msg) => { if (!cond) fails.push(msg); };
    const P = window.PLC;
    const ast = P.parseBool("(I1 * !I2) + I3");
    check(P.printAst(ast).indexOf("I1") >= 0, "print keeps I1");
    P.restoreSnapshot({
      version: 1,
      tags: [
        { name: "I1", type: "BOOL" }, { name: "I2", type: "BOOL" }, { name: "I3", type: "BOOL" },
        { name: "Q1", type: "BOOL", control: "lamp", device: "lamp" }
      ],
      rungs: [{ elements: P.astToElems(ast).concat([{ type: "OTE", tag: "Q1" }]) }]
    });
    const info = P.outputAst("Q1");
    check(!!info.ast, "output AST exists");
    for (let mask = 0; mask < 8; mask++) {
      const env = { I1: !!(mask & 4), I2: !!(mask & 2), I3: !!(mask & 1) };
      P.setTag("I1", env.I1); P.setTag("I2", env.I2); P.setTag("I3", env.I3); P.setTag("Q1", false);
      P.scanOnce(20);
      const expect = (env.I1 && !env.I2) || env.I3;
      check(!!P.getTag("Q1") === expect, "round trip combo " + mask);
    }
    P.loadTemplate(21);
    check(P.state.examId === 21, "exam template sets examId");
    check(P.checkExam().indexOf("Correct") < 0 && P.checkExam().indexOf("נכון") < 0, "empty exam answer is not accepted");
    document.getElementById("btnExam");
    P.openStudy("exam");
    const show = true;
    P.restoreSnapshot({
      version: 1,
      tags: [
        { name: "I1", type: "BOOL", control: "momentary" },
        { name: "I2", type: "BOOL", control: "momentary" },
        { name: "Q1", type: "BOOL", control: "lamp", device: "lamp" }
      ],
      rungs: [{ elements: [{ type: "NO", tag: "I1" }, { type: "NO", tag: "I2" }, { type: "OTE", tag: "Q1" }] }]
    });
    P.state.examId = 21;
    P.setLang("en");
    check(P.checkExam().indexOf("Correct") >= 0, "AND exam accepts matching ladder: " + P.checkExam());
    return fails;
  });
  assert(logic.length === 0, logic.join("\n"));

  await boot(page, true);
  await page.evaluate(() => window.PLC.loadTemplate(2));
  await new Promise((r) => setTimeout(r, 200));
  const box = await page.$eval("#world .elem", (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.touchscreen.touchStart(box.x, box.y);
  await new Promise((r) => setTimeout(r, 700));
  await page.touchscreen.touchEnd();
  await new Promise((r) => setTimeout(r, 150));
  const focus = await page.evaluate(() => {
    const menu = document.getElementById("elemMenu");
    const active = document.activeElement;
    return {
      open: menu && !menu.hidden,
      menuActions: !!(menu && menu.querySelector("#elemMachine")),
      focusedInput: !!(active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")),
      activeTag: active ? active.tagName : ""
    };
  });
  assert(focus.open, "touch long-press opens the component menu");
  assert(focus.menuActions, "touch component menu shows machine view");
  assert(!focus.focusedInput, "touch long-press must not focus a text input, focused " + focus.activeTag);

  await page.evaluate(() => {
    window.PLC.setLang("en");
    window.PLC.openStudy("gates");
  });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("EXAM_FEATURES_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
