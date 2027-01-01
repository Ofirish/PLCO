const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function boot(page) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("plco.helpHintSeen", "1");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC);
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/local/bin/google-chrome",
    headless: "new",
    args: ["--no-sandbox", "--disable-gpu"]
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewport({ width: 1280, height: 800 });
  await boot(page);

  const result = await page.evaluate(() => {
    const fails = [];
    const check = (cond, msg) => { if (!cond) fails.push(msg); };
    const P = window.PLC;

    const load = (tags, rungs) => {
      P.restoreSnapshot({ version: 1, tags, rungs });
      P.state.running = false;
      P.scanOnce(20);
    };
    const scans = (n, dt) => { for (let i = 0; i < n; i++) P.scanOnce(dt || 20); };

    // NO / NC / OTE
    load(
      [{ name: "In", type: "BOOL", value: false }, { name: "Out", type: "BOOL" }],
      [{ elements: [{ type: "NO", tag: "In" }, { type: "OTE", tag: "Out" }] }]
    );
    check(P.getTag("Out") === false, "NO false keeps OTE off");
    P.setTag("In", true); P.scanOnce(20);
    check(P.getTag("Out") === true, "NO true drives OTE");
    load(
      [{ name: "In", type: "BOOL", value: false }, { name: "Out", type: "BOOL" }],
      [{ elements: [{ type: "NC", tag: "In" }, { type: "OTE", tag: "Out" }] }]
    );
    check(P.getTag("Out") === true, "NC passes when In is off");
    P.setTag("In", true); P.scanOnce(20);
    check(P.getTag("Out") === false, "NC blocks when In is on");

    // Series AND and parallel OR
    load(
      [
        { name: "A", type: "BOOL", value: true },
        { name: "B", type: "BOOL", value: false },
        { name: "C", type: "BOOL", value: true },
        { name: "Out", type: "BOOL" }
      ],
      [{ elements: [
        { type: "BRANCH", legs: [[{ type: "NO", tag: "A" }, { type: "NO", tag: "B" }], [{ type: "NO", tag: "C" }]] },
        { type: "OTE", tag: "Out" }
      ] }]
    );
    check(P.getTag("Out") === true, "parallel branch OR passes on second leg");
    P.setTag("C", false); P.scanOnce(20);
    check(P.getTag("Out") === false, "series inside branch still ANDs");

    // SET / RST latch
    load(
      [{ name: "S", type: "BOOL" }, { name: "R", type: "BOOL" }, { name: "L", type: "BOOL" }],
      [
        { elements: [{ type: "NO", tag: "S" }, { type: "SET", tag: "L" }] },
        { elements: [{ type: "NO", tag: "R" }, { type: "RST", tag: "L" }] }
      ]
    );
    P.setTag("S", true); P.scanOnce(20); P.setTag("S", false); P.scanOnce(20);
    check(P.getTag("L") === true, "SET latches");
    P.setTag("R", true); P.scanOnce(20);
    check(P.getTag("L") === false, "RST unlatches");

    // Later rung sees earlier coil
    load(
      [{ name: "In", type: "BOOL", value: true }, { name: "M", type: "BOOL" }, { name: "Out", type: "BOOL" }],
      [
        { elements: [{ type: "NO", tag: "In" }, { type: "OTE", tag: "M" }] },
        { elements: [{ type: "NO", tag: "M" }, { type: "OTE", tag: "Out" }] }
      ]
    );
    check(P.getTag("Out") === true, "scan order lets a later rung read an earlier coil");

    // TON elapsed time, pause is just not scanning
    load(
      [{ name: "In", type: "BOOL", value: true }, { name: "T1", type: "TIMER", pre: 100, unit: "ms" }],
      [{ elements: [{ type: "NO", tag: "In" }, { type: "TON", tag: "T1" }] }]
    );
    scans(4, 20);
    check(P.getTag("T1").acc === 100 && P.getTag("T1").dn === true, "TON reaches PRE using scan dt, acc=" + P.getTag("T1").acc);
    const held = P.getTag("T1").acc;
    check(held === 100, "TON ACC stays while not scanning");
    P.setTag("In", false); P.scanOnce(20);
    check(P.getTag("T1").acc === 0 && P.getTag("T1").dn === false, "TON resets when rung goes false");

    // TOF
    load(
      [{ name: "In", type: "BOOL", value: true }, { name: "T1", type: "TIMER", pre: 60, unit: "ms" }],
      [{ elements: [{ type: "NO", tag: "In" }, { type: "TOF", tag: "T1" }] }]
    );
    check(P.getTag("T1").dn === true, "TOF DN on while enabled");
    P.setTag("In", false); scans(2, 20);
    check(P.getTag("T1").dn === true && P.getTag("T1").tt === true, "TOF holds DN during off-delay");
    P.scanOnce(20);
    check(P.getTag("T1").dn === false, "TOF DN drops after PRE");

    // RTO retains, RES clears
    load(
      [{ name: "In", type: "BOOL", value: true }, { name: "Rst", type: "BOOL" }, { name: "T1", type: "TIMER", pre: 1000, unit: "ms" }],
      [
        { elements: [{ type: "NO", tag: "In" }, { type: "RTO", tag: "T1" }] },
        { elements: [{ type: "NO", tag: "Rst" }, { type: "RES", tag: "T1" }] }
      ]
    );
    scans(3, 20);
    P.setTag("In", false); P.scanOnce(20);
    const kept = P.getTag("T1").acc;
    check(kept >= 60, "RTO accumulated, got " + kept);
    P.scanOnce(20);
    check(P.getTag("T1").acc === kept, "RTO keeps ACC, got " + P.getTag("T1").acc);
    P.setTag("Rst", true); P.scanOnce(20);
    check(P.getTag("T1").acc === 0 && P.getTag("T1").dn === false, "RES clears RTO");

    // CTU rising edge, held input counts once, DN at PRE
    load(
      [{ name: "P", type: "BOOL" }, { name: "C1", type: "COUNTER", pre: 2 }],
      [{ elements: [{ type: "NO", tag: "P" }, { type: "CTU", tag: "C1" }] }]
    );
    P.setTag("P", true); scans(5, 20);
    check(P.getTag("C1").acc === 1 && P.getTag("C1").cu === true, "CTU counts one rising edge while held");
    P.setTag("P", false); P.scanOnce(20);
    P.setTag("P", true); P.scanOnce(20);
    check(P.getTag("C1").acc === 2 && P.getTag("C1").dn === true, "CTU DN when ACC >= PRE");

    // CTD Allen-Bradley DN: DN when ACC >= PRE, not merely ACC <= 0
    load(
      [{ name: "P", type: "BOOL" }, { name: "C1", type: "COUNTER", pre: 3, acc: 3 }],
      [{ elements: [{ type: "NO", tag: "P" }, { type: "CTD", tag: "C1" }] }]
    );
    check(P.getTag("C1").dn === true, "CTD DN is true when ACC >= PRE");
    P.setTag("P", true); P.scanOnce(20);
    check(P.getTag("C1").acc === 2 && P.getTag("C1").dn === false, "CTD DN clears when ACC falls below PRE");
    P.setTag("P", false); P.scanOnce(20);
    P.setTag("P", true); P.scanOnce(20);
    P.setTag("P", false); P.scanOnce(20);
    P.setTag("P", true); P.scanOnce(20);
    check(P.getTag("C1").acc === 0, "CTD decrements on each rising edge");

    // Compare and math, constants and tags, INT trunc, DIV by zero, REAL
    load(
      [
        { name: "A", type: "INT", value: 7 },
        { name: "B", type: "INT", value: 2 },
        { name: "Q", type: "INT", value: 0 },
        { name: "R", type: "REAL", value: 0 },
        { name: "Go", type: "BOOL", value: true },
        { name: "Eq", type: "BOOL" }
      ],
      [
        { elements: [{ type: "NO", tag: "Go" }, { type: "DIV", srcA: "A", srcB: "B", dest: "Q" }] },
        { elements: [{ type: "NO", tag: "Go" }, { type: "DIV", srcA: "A", srcB: "B", dest: "R" }] },
        { elements: [{ type: "EQU", srcA: "A", srcB: "7" }, { type: "OTE", tag: "Eq" }] },
        { elements: [{ type: "NO", tag: "Go" }, { type: "DIV", srcA: "A", srcB: "0", dest: "Q" }] }
      ]
    );
    check(P.getTag("Q") === 3, "INT DIV truncates toward zero, got " + P.getTag("Q"));
    check(Math.abs(P.getTag("R") - 3.5) < 1e-9, "REAL DIV keeps the fraction, got " + P.getTag("R"));
    check(P.getTag("Eq") === true, "EQU accepts a constant");
    P.setTag("B", 0);
    P.state.tags.find((t) => t.name === "Q").value = 9;
    P.scanOnce(20);
    check(P.getTag("Q") === 9, "DIV by zero leaves destination unchanged");

    // INT overflow wraps to 16-bit
    load(
      [{ name: "A", type: "INT", value: 32767 }, { name: "S", type: "INT", value: 0 }, { name: "Go", type: "BOOL", value: true }],
      [{ elements: [{ type: "NO", tag: "Go" }, { type: "ADD", srcA: "A", srcB: "1", dest: "S" }] }]
    );
    check(P.getTag("S") === -32768, "INT ADD wraps at 16 bits, got " + P.getTag("S"));

    // Diagnostics
    load(
      [{ name: "Out", type: "BOOL" }],
      [
        { elements: [{ type: "OTE", tag: "Out" }] },
        { elements: [{ type: "OTE", tag: "Out" }] },
        { elements: [{ type: "NO", tag: "Missing" }, { type: "OTE", tag: "Out" }] },
        { elements: [{ type: "NO", tag: "" }, { type: "OTE", tag: "Out" }] },
        { elements: [{ type: "DIV", srcA: "1", srcB: "0", dest: "Out" }] }
      ]
    );
    const codes = P.diagnose().map((e) => e.code);
    check(codes.includes("doubleCoil"), "double coil diagnosed");
    check(P.state.tags.some((tg) => tg.name === "Missing"), "undeclared referenced tag is declared for the variables list");
    check(codes.includes("unassigned") || codes.includes("missingTag"), "missing tag diagnosed");
    check(codes.includes("divZero"), "unguarded DIV by zero diagnosed");

    // Import validation
    let rejected = false;
    try { P.restoreSnapshot({ tags: "nope", rungs: [] }); } catch (e) { rejected = true; }
    check(rejected, "import rejects a bad snapshot");
    rejected = false;
    try {
      P.restoreSnapshot({ tags: [{ name: "A", type: "BOOL" }], rungs: [{ elements: [{ type: "NOPE", tag: "A" }] }] });
    } catch (e) { rejected = true; }
    check(rejected, "import rejects an unknown instruction");

    // Templates
    const pulse = (name) => P.pulse(name);
    const runScans = (n) => scans(n, 20);

    P.loadTemplate(1);
    P.setTag("Start", true); P.scanOnce(20);
    check(P.getTag("Motor") === true, "T1 motor runs while Start held");
    P.setTag("Stop", true); P.scanOnce(20);
    check(P.getTag("Motor") === false, "T1 Stop drops motor");

    P.loadTemplate(2);
    pulse("Start"); P.scanOnce(20);
    check(P.getTag("Motor") === true, "T2 seal-in holds after Start release");
    pulse("Stop");
    check(P.getTag("Motor") === false, "T2 Stop breaks the seal");

    P.loadTemplate(3);
    pulse("Start");
    check(P.getTag("Motor") === true, "T3 starts");
    P.setTag("EStop", true); P.scanOnce(20);
    check(P.getTag("Motor") === false, "T3 E-Stop drops motor");

    P.loadTemplate(4);
    P.setTag("LeftHand", true); P.scanOnce(20);
    check(P.getTag("Press") === false, "T4 needs both hands");
    P.setTag("RightHand", true); P.scanOnce(20);
    check(P.getTag("Press") === true, "T4 both hands run press");

    P.loadTemplate(5);
    pulse("Start2");
    check(P.getTag("Motor") === true, "T5 second station starts");
    pulse("Stop1");
    check(P.getTag("Motor") === false, "T5 either stop drops motor");

    P.loadTemplate(6);
    pulse("Start");
    check(P.getTag("Relay") === true && P.getTag("Lamp") === true, "T6 set latches lamp");
    pulse("Stop");
    check(P.getTag("Relay") === false && P.getTag("Lamp") === false, "T6 reset clears lamp");

    P.loadTemplate(7);
    pulse("FwdPB");
    check(P.getTag("Fwd") === true && P.getTag("Rev") === false, "T7 forward seals");
    pulse("RevPB");
    check(P.getTag("Rev") === false, "T7 reverse blocked while forward is on");
    pulse("Stop");
    pulse("RevPB");
    check(P.getTag("Rev") === true && P.getTag("Fwd") === false, "T7 reverse after stop");

    P.loadTemplate(8);
    P.setTag("Start", true); runScans(99);
    check(P.getTag("Motor") === false, "T8 motor still off before 2s");
    runScans(2);
    check(P.getTag("Motor") === true, "T8 motor on after TON 2s");

    P.loadTemplate(9);
    P.setTag("Motor", true); P.scanOnce(20);
    check(P.getTag("Fan") === true, "T9 fan follows motor");
    P.setTag("Motor", false); runScans(50);
    check(P.getTag("Fan") === true, "T9 fan stays on during off-delay");
    runScans(51);
    check(P.getTag("Fan") === false, "T9 fan stops after 2s");

    P.loadTemplate(10);
    P.setTag("Enable", true); P.scanOnce(20);
    const lamp0 = P.getTag("Lamp");
    runScans(30);
    check(P.getTag("Lamp") !== lamp0, "T10 lamp toggles while Enable is on");

    P.loadTemplate(11);
    P.setTag("Input", true); P.scanOnce(20);
    check(P.getTag("Pulse") === true && P.getTag("Seen") === true, "T11 rising edge makes a one-scan pulse");
    P.scanOnce(20);
    check(P.getTag("Pulse") === false && P.getTag("Seen") === true, "T11 pulse lasts one scan");

    P.loadTemplate(12);
    pulse("Pulse"); pulse("Pulse");
    check(P.getTag("Done") === false && P.getTag("C1").acc === 2, "T12 counts pulses");
    pulse("Pulse");
    check(P.getTag("Done") === true, "T12 Done at PRE 3");
    pulse("Reset");
    check(P.getTag("C1").acc === 0 && P.getTag("Done") === false, "T12 Reset clears counter");

    P.loadTemplate(13);
    check(P.getTag("Empty") === false, "T13 not empty at ACC 3");
    pulse("Count"); pulse("Count"); pulse("Count");
    check(P.getTag("C1").acc === 0 && P.getTag("Empty") === true, "T13 Empty at ACC 0");
    pulse("Load");
    check(P.getTag("C1").acc === 3 && P.getTag("Empty") === false, "T13 Load restores ACC");

    P.loadTemplate(14);
    pulse("Up"); pulse("Up"); pulse("Up");
    check(P.getTag("AtLimit") === true, "T14 AtLimit at ACC 3");
    pulse("Down");
    check(P.getTag("C1").acc === 2 && P.getTag("AtLimit") === false, "T14 Down decrements");
    pulse("Reset");
    check(P.getTag("C1").acc === 0, "T14 Reset");

    P.loadTemplate(15);
    pulse("Pulse"); pulse("Pulse"); pulse("Pulse");
    check(P.getTag("L_EQU") && P.getTag("L_GEQ") && P.getTag("L_LEQ"), "T15 ACC 3 lights EQU GEQ LEQ");
    check(!P.getTag("L_NEQ") && !P.getTag("L_GRT") && !P.getTag("L_LES"), "T15 ACC 3 clears NEQ GRT LES");

    P.loadTemplate(16);
    P.setTag("Compute", true); P.scanOnce(20);
    check(P.getTag("Sum") === 15 && P.getTag("Diff") === 9 && P.getTag("Prod") === 36 && P.getTag("Quot") === 4, "T16 math results");
    P.setTag("B", 0); P.scanOnce(20);
    check(P.getTag("Quot") === 4, "T16 DIV guard holds last quotient");

    P.loadTemplate(17);
    P.setTag("Start", true); runScans(30);
    check(P.getTag("Stage1") === true && P.getTag("Stage2") === false, "T17 stage 1 after T1");
    runScans(30);
    check(P.getTag("Stage2") === true, "T17 stage 2 after T2");
    runScans(30);
    check(P.getTag("Stage3") === true, "T17 stage 3 after T3");

    P.loadTemplate(18);
    P.setTag("Run", true); P.scanOnce(20);
    check(P.getTag("Red") === true && P.getTag("Green") === false, "T18 starts red");
    runScans(41);
    check(P.getTag("Green") === true && P.getTag("Red") === false, "T18 red to green");
    runScans(41);
    check(P.getTag("Yellow") === true && P.getTag("Green") === false, "T18 green to yellow");
    runScans(21);
    check(P.getTag("Red") === true, "T18 yellow back to red");

    P.loadTemplate(19);
    P.setTag("Run", true); P.scanOnce(20);
    check(P.getTag("Conveyor") === true, "T19 conveyor runs");
    pulse("Sensor"); pulse("Sensor"); pulse("Sensor");
    check(P.getTag("Diverter") === true, "T19 diverter at 3 bottles");

    P.loadTemplate(20);
    runScans(2);
    check(P.getTag("Fill") === true, "T20 Low starts Fill");
    P.state.tankLevel = 90; runScans(2);
    check(P.getTag("Fill") === false && P.getTag("Drain") === true, "T20 High starts Drain and stops Fill");
    P.state.tankLevel = 10; runScans(2);
    check(P.getTag("Drain") === false && P.getTag("Fill") === true, "T20 Low stops Drain and starts Fill");

    // Persistence round trip
    P.loadTemplate(12);
    pulse("Pulse");
    const snap = P.snapshot();
    P.restoreSnapshot(snap);
    check(P.getTag("C1").acc === 1, "snapshot restores counter ACC");

    // REAL tolerance vs INT exact
    load(
      [
        { name: "RA", type: "REAL", value: 1 },
        { name: "RB", type: "REAL", value: 1.0000004 },
        { name: "IA", type: "INT", value: 1 },
        { name: "EqR", type: "BOOL" },
        { name: "NeR", type: "BOOL" },
        { name: "EqI", type: "BOOL" }
      ],
      [
        { elements: [{ type: "EQU", srcA: "RA", srcB: "RB" }, { type: "OTE", tag: "EqR" }] },
        { elements: [{ type: "NEQ", srcA: "RA", srcB: "RB" }, { type: "OTE", tag: "NeR" }] },
        { elements: [{ type: "EQU", srcA: "IA", srcB: "1" }, { type: "OTE", tag: "EqI" }] }
      ]
    );
    check(P.getTag("EqR") === true && P.getTag("NeR") === false, "REAL EQU uses 1e-6 tolerance");
    check(P.getTag("EqI") === true, "INT EQU stays exact");
    P.state.tags.find((t) => t.name === "RB").value = 1.01;
    P.scanOnce(20);
    check(P.getTag("EqR") === false && P.getTag("NeR") === true, "REAL NEQ outside tolerance");

    // Counter 16-bit wrap and negative CTD
    load(
      [{ name: "P", type: "BOOL" }, { name: "C1", type: "COUNTER", pre: 10, acc: 32767 }],
      [{ elements: [{ type: "NO", tag: "P" }, { type: "CTU", tag: "C1" }] }]
    );
    P.setTag("P", true); P.scanOnce(20);
    check(P.getTag("C1").acc === -32768 && P.getTag("C1").ov === true, "CTU overflow wraps and sets OV");
    load(
      [{ name: "P", type: "BOOL" }, { name: "C1", type: "COUNTER", pre: 10, acc: 0 }],
      [{ elements: [{ type: "NO", tag: "P" }, { type: "CTD", tag: "C1" }] }]
    );
    P.setTag("P", true); P.scanOnce(20);
    check(P.getTag("C1").acc === -1, "CTD may count below zero");
    P.state.tags.find((t) => t.name === "C1").acc = -32768;
    P.setTag("P", false); P.scanOnce(20);
    P.setTag("P", true); P.scanOnce(20);
    check(P.getTag("C1").acc === 32767 && P.getTag("C1").un === true, "CTD underflow wraps and sets UN");

    // Coil diagnostics
    for (let id = 1; id <= 20; id++) {
      P.loadTemplate(id);
      const d = P.diagnose();
      check(d.length === 0, "T" + id + " diagnostics clean " + JSON.stringify(d));
    }
    P.loadTemplate(6);
    check(P.diagnose().length === 0, "T6 SR latch stays clean");
    load(
      [{ name: "M", type: "BOOL" }],
      [
        { elements: [{ type: "OTE", tag: "M" }] },
        { elements: [{ type: "SET", tag: "M" }] }
      ]
    );
    check(P.diagnose().some((e) => e.code === "coilConflict" && !e.warn), "OTE plus SET is an error");
    load(
      [{ name: "M", type: "BOOL" }],
      [{ elements: [{ type: "SET", tag: "M" }] }]
    );
    check(P.diagnose().some((e) => e.code === "latchForever" && e.warn), "SET without RST is a warning");

    // Tank level persistence and backward compatible import
    P.loadTemplate(20);
    P.state.tankLevel = 44;
    const tankSnap = P.snapshot();
    check(tankSnap.tankLevel === 44, "snapshot stores tank level");
    P.state.tankLevel = 10;
    P.restoreSnapshot(tankSnap);
    check(P.state.tankLevel === 44, "import restores tank level");
    const old = P.snapshot();
    delete old.tankLevel;
    P.restoreSnapshot(old);
    check(isFinite(P.state.tankLevel), "old designs without tankLevel still load");

    // Undo / redo of an edit, runtime ACC preserved
    P.loadTemplate(12);
    pulse("Pulse");
    const accBefore = P.getTag("C1").acc;
    const rungsBefore = P.state.rungs.length;
    P.setEditMode(true);
    document.getElementById("btnAddRung").click();
    check(P.state.rungs.length === rungsBefore + 1, "add rung edits the program");
    P.undo();
    check(P.state.rungs.length === rungsBefore, "undo removes the added rung");
    check(P.getTag("C1").acc === accBefore, "undo keeps runtime counter ACC");
    P.redo();
    check(P.state.rungs.length === rungsBefore + 1, "redo restores the added rung");
    P.setLang("he");
    check(document.getElementById("btnUndo").textContent === "בטל", "Hebrew undo label");
    check(document.getElementById("btnRedo").title.indexOf("בוטלה") >= 0, "Hebrew redo tooltip");
    P.setLang("en");
    check(document.getElementById("btnUndo").title === "Undo the last edit", "English undo tooltip");

    return fails;
  });

  if (result.length) {
    console.error("FAILURES\n" + result.join("\n"));
    process.exit(1);
  }
  if (errors.length) throw new Error(errors.join("\n"));
  console.log("PLC_REVIEW_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
