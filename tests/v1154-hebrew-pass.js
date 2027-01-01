const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function strip(s) {
  return String(s || "").replace(/[\u2066\u2067\u2068\u2069\u200E\u200F\u202A-\u202E]/g, "");
}

const PLURAL = [
  "הקישו", "השתמשו", "בחרו", "גררו", "לחצו", "פתחו", "אשרו", "הקלידו", "סרקו",
  "הגדירו", "מחקו", "ודאו", "הוסיפו", "חברו", "תקנו", "בדקו", "שמרו", "הפעילו",
  "החליפו", "נסו", "הזיזו", "העתיקו", "קראו", "שנו", "ערכו", "קבעו", "בנו",
  "טענו", "החזיקו", "התניעו", "דלגו", "קדמו", "בצעו", "ראו", "חפשו", "פרקו",
  "הזינו", "התקינו", "הדליקו", "עצרו"
];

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
  const html = fs.readFileSync("/agent/repos/PLCO/index.html", "utf8");
  ["הקישו", "מגע דרך מגען", "נורת מגדל", "מעבד / ספק PLC", "כניסת DC שוקעת", "לחצן NO", "צור סולם"].forEach((bad) => {
    const re = new RegExp("(^|[^\\u0590-\\u05FF])" + bad.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^\\u0590-\\u05FF]|$)");
    assert(!re.test(html), "old literal still in source: " + bad);
  });
  assert(!/plcPoints:\s*"נקודות"/.test(html), "card subtitle still uses נקודות");
  assert(html.includes("כרטיס כניסות DC – Sink"), "required sink input title");
  assert(html.includes("כרטיס כניסות DC – Source"), "required source input title");
  assert(html.includes("כרטיס יציאות DC – Sink"), "required sink output title");
  assert(html.includes("כרטיס יציאות DC – Source"), "required source output title");
  const hebrewStrings = html.match(/["'`][^"'`]*[\u0590-\u05FF][^"'`]*["'`]/g) || [];
  const bannedSinkSource = ["שוקע", "שוקעת", "שוקעים", "שוקעות", "בולע", "בולעת", "שקיעה", "מספק", "מספקת", "מספקים", "מספקות"];
  hebrewStrings.forEach((raw) => {
    const s = raw.slice(1, -1);
    bannedSinkSource.forEach((bad) => {
      const re = new RegExp("(^|[^\\u0590-\\u05FF])" + bad + "([^\\u0590-\\u05FF]|$)");
      assert(!re.test(s), "Hebrew sink/source word remains: " + bad + " :: " + s);
    });
    const ioContext = /Sink|Source|SINK|SOURCE|PNP|NPN|כניס|יציא|שוקע|שקיעה|בולע/;
    const sourceWord = /(^|[^\u0590-\u05FF])מקור([^\u0590-\u05FF]|$)/;
    if (sourceWord.test(s) && ioContext.test(s) && !/מקור א|מקור ב/.test(s)) {
      assert(false, "Hebrew I/O source word מקור remains: " + s);
    }
  });
  assert(html.includes("יחידת מעבד (CPU) וספק כוח"), "required CPU title");
  assert(html.includes("הקש לבחירת רכיב"), "required assign hint");
  assert(html.includes("החיווט תקין. כשהמעגל סגור, עובר בו זרם."), "required wiring-ok sentence");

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
  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.15.10", "version");

  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadPlcWireTemplate("examAbc");
    window.PLC.openPlcWire();
  });
  await new Promise((r) => setTimeout(r, 280));

  const ui = await page.evaluate(() => {
    const texts = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        const t = node.textContent.trim();
        if (t) texts.push(t);
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.hidden || node.getAttribute("hidden") != null) return;
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") return;
      [...node.childNodes].forEach(walk);
    };
    walk(document.body);
    document.querySelectorAll("[title],[aria-label],[placeholder]").forEach((el) => {
      ["title", "aria-label", "placeholder"].forEach((a) => {
        const v = el.getAttribute(a);
        if (v) texts.push(v);
      });
    });
    const cards = [...document.querySelectorAll(".plc-card-svg")].map((svg) => {
      const title = svg.querySelector(".plc-label-title");
      const cap = svg.querySelector(".plc-label-cap");
      return {
        title: title ? title.textContent : "",
        cap: cap ? cap.textContent : "",
        titleBox: title ? title.getBoundingClientRect() : null,
        dir: title ? title.getAttribute("direction") : ""
      };
    });
    return {
      texts,
      cards,
      scan: document.getElementById("scanLabel").textContent,
      step: document.getElementById("btnStep").textContent,
      redo: document.getElementById("btnRedo").textContent,
      st: document.getElementById("btnMenuSt").textContent,
      gen: document.getElementById("btnPlcWireGen").textContent,
      fit: document.getElementById("btnPlcWireFit").textContent,
      cpu: document.querySelector(".plc-cpu-svg .plc-label-title") && document.querySelector(".plc-cpu-svg .plc-label-title").textContent,
      diag: document.getElementById("plcWireDiag").innerText,
      assign: document.querySelector(".plc-assign") && document.querySelector(".plc-assign").textContent
    };
  });

  const blob = ui.texts.map(strip).join("\n");
  ["הקישו", "מגע דרך מגען", "נורת מגדל", "נקודות"].forEach((bad) => {
    const re = new RegExp("(^|[^\\u0590-\\u05FF])" + bad + "([^\\u0590-\\u05FF]|$)");
    assert(!re.test(blob), "old literal still visible: " + bad);
  });
  PLURAL.forEach((verb) => {
    const re = new RegExp("(^|[^\\u0590-\\u05FF])" + verb + "([^\\u0590-\\u05FF]|$)");
    const hit = ui.texts.map(strip).find((t) => re.test(t));
    assert(!hit, "plural imperative still in Hebrew UI: " + verb + " :: " + hit);
  });

  assert(strip(ui.scan).indexOf("מחזורי סריקה") === 0, "scan counter label " + ui.scan);
  assert(strip(ui.step) === "צעד בודד", "single step label " + ui.step);
  assert(strip(ui.redo) === "בצע מחדש", "redo label " + ui.redo);
  assert(strip(ui.st) === "טקסט מובנה (ST)", "ST label " + ui.st);
  assert(strip(ui.gen) === "צור דיאגרמת סולם", "generate label " + ui.gen);
  assert(strip(ui.fit) === "התאם למסך", "fit label " + ui.fit);
  assert(strip(ui.cpu) === "יחידת מעבד (CPU) וספק כוח", "CPU title " + ui.cpu);
  assert(ui.cards.some((c) => strip(c.title) === "כרטיס כניסות DC – Sink"), "sink input card title " + JSON.stringify(ui.cards));
  ui.texts.map(strip).forEach((s) => {
    ["שוקע", "שוקעת", "בולע", "שקיעה", "מספק", "מספקת"].forEach((bad) => {
      const re = new RegExp("(^|[^\\u0590-\\u05FF])" + bad + "([^\\u0590-\\u05FF]|$)");
      assert(!re.test(s), "visible Hebrew sink/source word: " + bad + " :: " + s);
    });
  });
  assert(ui.cards.every((c) => /ערוצים/.test(strip(c.cap)) && !/נקודות/.test(strip(c.cap))), "card subtitle uses ערוצים " + JSON.stringify(ui.cards.map((c) => c.cap)));
  assert(strip(ui.diag).includes("החיווט תקין. כשהמעגל סגור, עובר בו זרם."), "wiring ok sentence " + ui.diag);
  if (ui.assign) assert(strip(ui.assign) === "הקש לבחירת רכיב", "assign hint " + ui.assign);

  const order = await page.evaluate(() => {
    const title = [...document.querySelectorAll(".plc-label-title")].find((n) => n.textContent.includes("Sink"));
    if (!title) return { missing: true };
    const raw = title.textContent;
    const chars = [];
    for (let i = 0; i < raw.length; i++) {
      const range = document.createRange();
      range.setStart(title.firstChild, i);
      range.setEnd(title.firstChild, i + 1);
      const r = range.getBoundingClientRect();
      chars.push({ ch: raw[i], x: r.left, w: r.width });
    }
    const visible = chars.filter((c) => c.w > 0 && !/[\u2066\u2067\u2068\u2069]/.test(c.ch));
    const heb = visible.filter((c) => /[\u0590-\u05FF]/.test(c.ch));
    const latin = visible.filter((c) => /[A-Za-z]/.test(c.ch));
    const firstHeb = heb[0];
    const sink = latin.filter((c) => "Sink".includes(c.ch));
    return {
      raw,
      firstHebX: firstHeb && firstHeb.x,
      lastHebX: heb[heb.length - 1] && heb[heb.length - 1].x,
      sinkXs: sink.map((c) => c.x),
      sinkOrder: sink.map((c) => c.ch).join(""),
      visual: visible.slice().sort((a, b) => a.x - b.x).map((c) => c.ch).join("")
    };
  });
  assert(!order.missing, "sink card title missing");
  assert(order.sinkOrder === "Sink" || order.sinkXs.every((x, i, arr) => i === 0 || x >= arr[i - 1] - 1), "Sink letters stay left-to-right " + JSON.stringify(order));
  assert(order.firstHebX > order.lastHebX, "Hebrew title reads right-to-left " + JSON.stringify(order));
  const sinkLeft = Math.min.apply(null, order.sinkXs);
  const cardWord = await page.evaluate(() => {
    const title = [...document.querySelectorAll(".plc-label-title")].find((n) => n.textContent.includes("Sink"));
    const raw = title.textContent;
    const idx = raw.indexOf("כרטיס");
    const range = document.createRange();
    range.setStart(title.firstChild, idx);
    range.setEnd(title.firstChild, idx + "כרטיס".length);
    return range.getBoundingClientRect().left;
  });
  assert(cardWord > sinkLeft, "RTL title places כרטיס to the right of Sink " + JSON.stringify({ cardWord, sinkLeft, visual: order.visual }));

  await page.screenshot({ path: ART + "/plco_v1154_hebrew_wiring_he_bw_1024x768.png" });

  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.openPlcWire();
  });
  await page.evaluate(() => {
    const panel = document.getElementById("plcWirePanel");
    if (panel) panel.hidden = true;
    document.body.classList.remove("plc-wire-open");
  });
  await page.click("#btnMenu");
  await new Promise((r) => setTimeout(r, 120));
  await page.screenshot({ path: ART + "/plco_v1154_hebrew_menu_he_bw_1024x768.png" });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1154_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
