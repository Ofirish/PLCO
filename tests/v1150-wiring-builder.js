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
    window.PLC.openPlcWire();
  });
  await new Promise((r) => setTimeout(r, 200));
  const chrome = await page.evaluate(() => ({
    open: !document.getElementById("plcWirePanel").hidden,
    title: document.getElementById("plcWireTitle").textContent,
    fit: document.getElementById("btnPlcWireFit").textContent,
    menu: document.getElementById("btnPlcWire").textContent,
    dir: document.documentElement.getAttribute("dir"),
    theme: document.documentElement.getAttribute("data-theme"),
    bg: getComputedStyle(document.getElementById("plcWirePanel")).backgroundColor
  }));
  const strip = (s) => String(s || "").replace(/[\u2066\u2067\u2068\u2069]/g, "");
  assert(chrome.open && strip(chrome.title) === "חיווט PLC" && strip(chrome.fit) === "התאם למסך", "Hebrew wiring view chrome " + JSON.stringify(chrome));
  assert(strip(chrome.menu) === "חיווט PLC" && chrome.dir === "rtl" && chrome.theme === "bw", "Hebrew menu label and B&W theme");
  assert(chrome.bg === "rgb(0, 0, 0)", "B&W wiring background " + chrome.bg);

  const added = await page.evaluate(() => {
    window.PLC.plcWireAddCard("dcInSink", 4);
    window.PLC.plcWireAddCard("dcOutSink", 4);
    return window.PLC.plcWireState().cards.map((c) => ({ kind: c.kind, n: c.terminals.length, addr: c.terminals[0].addr }));
  });
  assert(added.length === 2 && added[0].kind === "dcInSink" && added[0].n === 4, "add cards " + JSON.stringify(added));
  const removed = await page.evaluate(() => {
    const id = window.PLC.plcWireState().cards[1].id;
    window.PLC.plcWireRemoveCard(id);
    return window.PLC.plcWireState().cards.length;
  });
  assert(removed === 1, "remove card");

  await page.evaluate(() => {
    const card = window.PLC.plcWireState().cards[0];
    window.PLC.plcWireAssign(card.terminals[0].addr, "pnp", "Sensor1");
  });
  const assigned = await page.evaluate(() => window.PLC.plcWireState().cards[0].terminals[0].device);
  assert(assigned && assigned.kind === "pnp" && assigned.tag === "Sensor1", "assign PNP device");

  const mismatch = await page.evaluate(() => {
    window.PLC.plcWireAddCard("dcInSource", 4);
    const card = window.PLC.plcWireState().cards.find((c) => c.kind === "dcInSource");
    window.PLC.plcWireAssign(card.terminals[0].addr, "pnp", "BadPnp");
    card.supply = "230VAC";
    card.polarity = "reversed";
    card.comConnected = false;
    return window.PLC.plcValidate().map((x) => x.code);
  });
  assert(mismatch.includes("needNpn"), "PNP on sourcing input is flagged " + mismatch.join(","));
  assert(mismatch.includes("acOnDc"), "AC supply on DC card is flagged");
  assert(mismatch.includes("polarity"), "reversed DC polarity is flagged");
  assert(mismatch.includes("missingCom"), "missing COM is flagged");

  await page.evaluate(() => {
    window.PLC.loadPlcWireTemplate("pnpLamp");
    window.PLC.openPlcWire();
  });
  await new Promise((r) => setTimeout(r, 180));
  const beforeTap = await page.evaluate(() => window.PLC.getTag("Sensor1"));
  await page.click("[data-plc-act]");
  await new Promise((r) => setTimeout(r, 80));
  const afterTap = await page.evaluate(() => ({
    tag: window.PLC.getTag("Sensor1"),
    led: !!document.querySelector(".plc-led.on")
  }));
  assert(beforeTap === false && afterTap.tag === true, "tapping a switch sets the input tag");

  await page.evaluate(() => {
    window.PLC.loadPlcWireTemplate("pnpLamp");
    window.PLC.state.rungs = [{
      id: "r1",
      comment: "",
      elements: [{ id: "e1", type: "NO", tag: "Sensor1" }, { id: "e2", type: "OTE", tag: "Light1" }]
    }];
    const card = window.PLC.plcWireState().cards[0];
    card.terminals[0].device.actuated = true;
    window.PLC.state.running = true;
    window.PLC.scanOnce(20);
    window.PLC.openPlcWire();
  });
  await new Promise((r) => setTimeout(r, 180));
  const liveOut = await page.evaluate(() => ({
    light: window.PLC.getTag("Light1"),
    lampOn: !!document.querySelector("[data-plc-dev='Light1'].on, .plc-dev.on")
  }));
  assert(liveOut.light === true, "ladder scan turns Light1 ON");
  assert(liveOut.lampOn, "ladder output energizes the field lamp");

  await page.evaluate(() => {
    window.PLC.state.running = false;
    window.PLC.loadPlcWireTemplate("motorSink");
    window.PLC.plcWireGenerate(["Start", "Stop", "Motor"], "seal", "replace");
  });
  const gen = await page.evaluate(() => {
    const rung = window.PLC.state.rungs[0];
    const types = [];
    const walk = (els) => (els || []).forEach((el) => {
      types.push(el.type + (el.tag ? ":" + el.tag : ""));
      if (el.legs) el.legs.forEach(walk);
    });
    walk(rung && rung.elements);
    return { count: window.PLC.state.rungs.length, types, comment: rung && rung.comment, stopPhys: window.PLC.state.tags.find((t) => t.name === "Stop").phys };
  });
  assert(gen.count === 1, "generate creates one seal-in rung");
  assert(gen.types.includes("BRANCH") && gen.types.includes("NO:Start") && gen.types.includes("NO:Stop") && gen.types.includes("OTE:Motor"), "seal-in uses NO contacts including NC stop " + gen.types.join(","));
  assert(gen.stopPhys === "NC", "Stop remains a physical NC device");
  assert(/NC|מנוחה|rest/i.test(gen.comment || ""), "generated rung explains NC stop handling");

  const round = await page.evaluate(() => {
    const snap = window.PLC.snapshot();
    window.PLC.restoreSnapshot({ version: 1, tags: [{ name: "Z", type: "BOOL" }], rungs: [] });
    window.PLC.restoreSnapshot(snap);
    return {
      cards: window.PLC.state.plcWire.cards.length,
      start: window.PLC.state.plcWire.cards[0].terminals[0].device.tag,
      json: JSON.stringify(snap.plcWire).includes("motorSink") || snap.plcWire.cards.length === 2
    };
  });
  assert(round.cards === 2 && round.start === "Start" && round.json, "wiring survives snapshot round-trip " + JSON.stringify(round));

  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadPlcWireTemplate("motorSink");
    window.PLC.openPlcWire();
  });
  await new Promise((r) => setTimeout(r, 280));
  await page.screenshot({ path: ART + "/plco_v1151_wiring_he_bw_1024x768.png" });
  const heBw = await page.evaluate(() => {
    const svg = document.querySelector(".plc-card-svg");
    const text = svg ? [...svg.querySelectorAll("text")].map((n) => n.textContent).join(" ") : "";
    const fills = svg ? [...svg.querySelectorAll("[fill], [stroke]")].map((n) => (n.getAttribute("fill") || "") + (n.getAttribute("stroke") || "")).join(" ") : "";
    const labels = [...document.querySelectorAll(".plc-card-svg text")].map((n) => ({
      t: n.textContent,
      size: Number(n.getAttribute("font-size") || 0),
      screen: n.getBoundingClientRect().height,
      cls: n.getAttribute("class") || ""
    }));
    const chips = [...document.querySelectorAll(".plc-card-bar button")].map((b) => b.getBoundingClientRect().height);
    const cardW = document.querySelector(".plc-card") ? document.querySelector(".plc-card").getBoundingClientRect().width : 0;
    const viewW = document.getElementById("plcWireView").getBoundingClientRect().width;
    const supply = document.querySelectorAll(".plc-supply-sym").length;
    const loops = document.querySelectorAll(".plc-loop").length;
    const assign = document.querySelector(".plc-assign");
    const segs = [];
    document.querySelectorAll(".plc-card-svg path.plc-wire").forEach((path) => {
      const d = path.getAttribute("d") || "";
      const tokens = d.replace(/,/g, " ").trim().split(/\s+/);
      let x = 0, y = 0, k = 0;
      while (k < tokens.length) {
        const cmd = tokens[k++];
        if (cmd === "M") { x = Number(tokens[k++]); y = Number(tokens[k++]); }
        else if (cmd === "H") { const nx = Number(tokens[k++]); segs.push({ x1: x, y1: y, x2: nx, y2: y, svg: path.ownerSVGElement }); x = nx; }
        else if (cmd === "V") { const ny = Number(tokens[k++]); segs.push({ x1: x, y1: y, x2: x, y2: ny, svg: path.ownerSVGElement }); y = ny; }
      }
    });
    const hits = [];
    document.querySelectorAll(".plc-label-term, .plc-label-title, .plc-label-cap, .plc-pole, .plc-supply-text").forEach((lab) => {
      const b = lab.getBBox();
      const box = { x: b.x - 1, y: b.y - 1, r: b.x + b.width + 1, btm: b.y + b.height + 1 };
      segs.forEach((s) => {
        if (s.svg !== lab.ownerSVGElement) return;
        const minX = Math.min(s.x1, s.x2), maxX = Math.max(s.x1, s.x2);
        const minY = Math.min(s.y1, s.y2), maxY = Math.max(s.y1, s.y2);
        const overlap = maxX >= box.x && minX <= box.r && maxY >= box.y && minY <= box.btm;
        if (overlap) hits.push(lab.textContent + " crossed by wire");
      });
    });
    return {
      text, green: /#3dff7a|#9dffb8|#1d6b38/i.test(fills), cards: document.querySelectorAll(".plc-card").length,
      labels, chips, cardW, viewW, supply, loops, hits,
      assignFill: assign ? getComputedStyle(assign).fill : "",
      assignSize: assign ? Number(assign.getAttribute("font-size") || 0) : 0
    };
  });
  assert(heBw.cards >= 2 && /Start|Stop|Motor|כרטיס|כניסות/.test(heBw.text), "Hebrew B&W wiring drawing " + heBw.text);
  assert(!heBw.green, "B&W wiring drawing has no CRT green");
  const small = heBw.labels.filter((n) => n.size < 16 || n.screen < 15);
  assert(small.length === 0, "wiring labels stay large " + JSON.stringify(small.slice(0, 6)));
  const names = heBw.labels.filter((n) => /plc-label-dev|plc-label-term/.test(n.cls));
  assert(names.every((n) => n.size >= 18), "device and terminal labels are at least 18px");
  assert(heBw.chips.every((h) => h >= 44), "card chips stay touch-sized " + heBw.chips.join(","));
  assert(heBw.cardW > heBw.viewW * 0.82, "cards use the available width " + heBw.cardW + "/" + heBw.viewW);
  assert(heBw.hits.length === 0, "wires do not cross terminal labels, titles, supply text, or polarity marks " + heBw.hits.join(" | "));
  const supplyGeom = await page.evaluate(() => {
    const fails = [];
    document.querySelectorAll(".plc-card-svg").forEach((svg) => {
      const circle = svg.querySelector(".plc-supply-sym");
      if (!circle) return;
      const cx = Number(circle.getAttribute("cx"));
      const cy = Number(circle.getAttribute("cy"));
      const r = Number(circle.getAttribute("r"));
      const card = svg.querySelector("rect");
      const cardBox = {
        x: Number(card.getAttribute("x")),
        y: Number(card.getAttribute("y")),
        r: Number(card.getAttribute("x")) + Number(card.getAttribute("width")),
        b: Number(card.getAttribute("y")) + Number(card.getAttribute("height"))
      };
      svg.querySelectorAll(".plc-pole").forEach((pole) => {
        const b = pole.getBBox();
        if (b.x < cardBox.x || b.y < cardBox.y || b.x + b.width > cardBox.r || b.y + b.height > cardBox.b) {
          fails.push(pole.textContent + " clipped by card");
        }
        const nearestX = Math.max(b.x, Math.min(cx, b.x + b.width));
        const nearestY = Math.max(b.y, Math.min(cy, b.y + b.height));
        if (Math.hypot(nearestX - cx, nearestY - cy) < r + 2) fails.push(pole.textContent + " intersects supply circle");
      });
    });
    return fails;
  });
  assert(supplyGeom.length === 0, "polarity marks stay inside the card and off the supply circle " + supplyGeom.join(" | "));
  const poles = await page.evaluate(() => [...document.querySelectorAll(".plc-pole")].map((n) => ({
    t: n.textContent,
    size: Number(n.getAttribute("font-size") || 0),
    screen: n.getBoundingClientRect().height
  })));
  assert(poles.length >= 4 && poles.every((p) => p.size >= 22 && p.screen >= 18), "supply polarity marks are large " + JSON.stringify(poles.slice(0, 6)));
  assert(heBw.supply >= 2 && heBw.loops >= 8, "supply symbol and loop wires are drawn");
  assert(heBw.assignSize >= 16, "unassigned terminal text is large");

  await page.evaluate(() => {
    window.PLC.setLang("en");
    window.PLC.openPlcWire();
  });
  await new Promise((r) => setTimeout(r, 160));
  assert(await page.$eval("#plcWireTitle", (el) => el.textContent) === "PLC Wiring", "English wiring title");
  assert(await page.$eval("#btnPlcWireGen", (el) => el.textContent) === "Generate ladder", "English generate label");
  await page.screenshot({ path: ART + "/plco_v1150_wiring_en_1024x768.png" });

  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadPlcWireTemplate("examAbc");
    window.PLC.openPlcWire();
  });
  await new Promise((r) => setTimeout(r, 220));
  await page.screenshot({ path: ART + "/plco_v1151_wiring_exam_he_bw_1024x768.png" });
  const aHit = await page.$("[data-plc-act='I1']");
  const aBox = await aHit.boundingBox();
  await page.mouse.move(aBox.x + aBox.width / 2, aBox.y + 20);
  await page.mouse.down();
  await new Promise((r) => setTimeout(r, 80));
  await page.screenshot({ path: ART + "/plco_v1151_wiring_exam_a_pressed_he_bw_1024x768.png" });
  await page.mouse.up();

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1150_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
