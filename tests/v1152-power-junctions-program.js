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
  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.15.12", "version");

  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadPlcWireTemplate("examAbc");
    window.PLC.state.rungs = [{
      id: "r1", comment: "",
      elements: [{ id: "e1", type: "NO", tag: "A" }, { id: "e2", type: "OTE", tag: "F" }]
    }];
    window.PLC.openPlcWire();
  });
  await new Promise((r) => setTimeout(r, 250));
  const powered = await page.evaluate(() => ({
    cpu: !!document.querySelector(".plc-cpu-svg"),
    poles: [...document.querySelectorAll(".plc-pole")].map((n) => n.textContent),
    run: document.querySelector("[data-cpu-led='RUN']").classList.contains("on"),
    powered: window.PLC.plcCpuPowered()
  }));
  assert(powered.cpu && powered.powered, "CPU power card is present and powered");
  assert(powered.poles.includes("+") && powered.poles.includes("−"), "supply poles are labeled + and − " + powered.poles.join(","));
  await page.evaluate(() => {
    window.PLC.state.running = true;
    window.PLC.openPlcWire();
  });
  await new Promise((r) => setTimeout(r, 160));
  assert(await page.$eval("[data-cpu-led='RUN']", (el) => el.classList.contains("on")), "powered CPU shows RUN");
  assert((await page.$eval("#plcCpuPower", (el) => el.textContent)).includes("מחוברת"), "CPU supply chip says connected");
  assert((await page.$eval("#plcCpuPolarity", (el) => el.textContent)).replace(/[\u2066\u2067\u2068\u2069]/g, "") === "הפוך קוטביות", "CPU polarity chip");
  await page.screenshot({ path: ART + "/plco_v1153_wiring_cpu_exam_run_he_bw_1024x768.png" });

  const fault = await page.evaluate(() => {
    window.PLC.plcWireState().cpu.connected = false;
    window.PLC.setTag("A", true);
    window.PLC.state.running = true;
    const before = window.PLC.state.scanCount;
    window.PLC.scanOnce(20);
    window.PLC.openPlcWire();
    return {
      scan: window.PLC.state.scanCount,
      before,
      f: window.PLC.getTag("F"),
      issues: window.PLC.plcValidate().map((x) => x.code),
      faultLed: true
    };
  });
  await new Promise((r) => setTimeout(r, 160));
  const faultUi = await page.evaluate(() => ({
    fault: document.querySelector("[data-cpu-led='FAULT']").classList.contains("on"),
    run: document.querySelector("[data-cpu-led='RUN']").classList.contains("on"),
    diag: document.getElementById("plcWireDiag").innerText
  }));
  assert(fault.scan === fault.before, "unpowered CPU does not scan");
  assert(fault.f === false, "unpowered CPU turns outputs off");
  assert(fault.issues.includes("cpuPower"), "unpowered CPU adds a diagnostic");
  assert(faultUi.fault && !faultUi.run, "FAULT LED on and RUN LED off");
  assert(/הזנה|power|L\+|ספק/i.test(faultUi.diag), "diagnostic explains missing CPU power");

  await page.evaluate(() => {
    window.PLC.plcWireState().cpu.connected = true;
    window.PLC.plcWireState().cpu.polarity = "normal";
    window.PLC.state.running = true;
    window.PLC.scanOnce(20);
    window.PLC.openPlcWire();
  });
  await new Promise((r) => setTimeout(r, 140));
  const runOk = await page.evaluate(() => ({
    powered: window.PLC.plcCpuPowered(),
    run: document.querySelector("[data-cpu-led='RUN']").classList.contains("on"),
    scan: window.PLC.state.scanCount
  }));
  assert(runOk.powered && runOk.run && runOk.scan > fault.scan, "correct supply restores RUN and scan");

  const graph = await page.evaluate(() => {
    window.PLC.setEditMode(true);
    const wire = window.PLC.plcWireState();
    const card = wire.cards[0];
    wire.customWire = true;
    wire.junctions = [{ id: "j1", x: 520, y: 430 }];
    wire.wires = [
      { id: "w0", a: "PS+", b: "CPU+" },
      { id: "w1", a: "PS-", b: "CPU-" },
      { id: "w2", a: "PS+", b: "J:j1" },
      { id: "w3", a: "J:j1", b: card.id + ":devB:I1" },
      { id: "w4", a: card.id + ":devA:I1", b: card.id + ":I1" },
      { id: "w5", a: card.id + ":COM", b: "PS-" },
      { id: "w6", a: "J:j1", b: card.id + ":devB:I2" },
      { id: "w7", a: card.id + ":devA:I2", b: card.id + ":I2" }
    ];
    card.terminals[0].device.pressed = true;
    card.terminals[1].device.pressed = true;
    window.PLC.openPlcWire();
    return window.PLC.plcAnalyze();
  });
  await new Promise((r) => setTimeout(r, 200));
  const fan = await page.evaluate(() => ({
    junc: document.querySelectorAll(".plc-junc").length,
    wires: document.querySelectorAll(".plc-user-wire").length,
    a: window.PLC.getTag("A"),
    b: window.PLC.getTag("B")
  }));
  assert(fan.junc >= 1 && fan.wires >= 4, "junction fan-out wires are drawn");
  assert(fan.a === true && fan.b === true, "simulation follows junction fan-out " + JSON.stringify(fan));
  await page.screenshot({ path: ART + "/plco_v1153_edit_junction_he_bw_1024x768.png" });

  const opened = await page.evaluate(() => {
    const wire = window.PLC.plcWireState();
    wire.wires = wire.wires.filter((w) => w.id !== "w4");
    const card = wire.cards[0];
    card.terminals[0].device.pressed = true;
    window.PLC.openPlcWire();
    return { a: window.PLC.getTag("A"), live: window.PLC.plcAnalyze().live };
  });
  assert(opened.a === false, "deleting the terminal wire opens the input circuit");

  const shorted = await page.evaluate(() => {
    const wire = window.PLC.plcWireState();
    wire.wires.push({ id: "short", a: "PS+", b: "PS-" });
    window.PLC.openPlcWire();
    return window.PLC.plcValidate().map((x) => x.code);
  });
  assert(shorted.includes("short"), "short between + and − is detected");

  await page.evaluate(() => {
    window.PLC.loadPlcWireTemplate("examAbc");
    window.PLC.programPlcFromWiring();
  });
  await new Promise((r) => setTimeout(r, 160));
  const prog = await page.evaluate(() => ({
    wiringHidden: document.getElementById("plcWirePanel").hidden,
    back: !document.getElementById("btnBackWiring").hidden,
    tags: window.PLC.state.tags.map((t) => t.name),
    desc: (window.PLC.state.tags.find((t) => t.name === "A") || {}).desc || ""
  }));
  assert(prog.wiringHidden && prog.back, "Program PLC opens the ladder and shows Back to wiring");
  assert(prog.tags.includes("A") && prog.tags.includes("F") && /I1|לחצן|Pushbutton/.test(prog.desc), "wired tags are in Variables " + prog.desc);
  await page.click("#btnBackWiring");
  await new Promise((r) => setTimeout(r, 160));
  assert(await page.$eval("#plcWirePanel", (el) => !el.hidden), "Back to wiring returns to the rack");

  const round = await page.evaluate(() => {
    const wire = window.PLC.plcWireState();
    wire.customWire = true;
    wire.junctions = [{ id: "j9", x: 400, y: 220 }];
    wire.wires = [{ id: "wj", a: "PS+", b: "J:j9" }];
    const snap = window.PLC.snapshot();
    window.PLC.restoreSnapshot({ version: 1, tags: [{ name: "Z", type: "BOOL" }], rungs: [] });
    window.PLC.restoreSnapshot(snap);
    return {
      j: window.PLC.state.plcWire.junctions.length,
      w: window.PLC.state.plcWire.wires.length,
      custom: window.PLC.state.plcWire.customWire,
      cpu: window.PLC.state.plcWire.cpu.supply
    };
  });
  assert(round.j === 1 && round.w === 1 && round.custom && round.cpu === "24VDC", "wires and junctions survive snapshot " + JSON.stringify(round));

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1152_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
