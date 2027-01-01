const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function boot(page) {
  await page.setViewport({ width: 1366, height: 768, deviceScaleFactor: 1, hasTouch: false, isMobile: false });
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

async function hover(page, selector) {
  const box = await page.$eval(selector, (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(box.x, box.y);
  await new Promise((r) => setTimeout(r, 500));
}

function headerCheck(expectedEn) {
  const tip = document.getElementById("tooltip");
  const strong = tip && tip.querySelector("strong");
  const ltr = strong && [...strong.querySelectorAll('[dir="ltr"]')];
  const rtl = strong && strong.querySelector('[dir="rtl"]');
  return {
    show: !!(tip && tip.classList.contains("show")),
    ltrCount: ltr ? ltr.length : 0,
    ltrText: ltr && ltr[0] ? ltr[0].textContent : "",
    ltrDir: ltr && ltr[0] ? ltr[0].getAttribute("dir") : "",
    rtlText: rtl ? rtl.textContent : "",
    expectedEn
  };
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

  await boot(page);
  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.16.1", "version");
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(2);
  });
  await new Promise((r) => setTimeout(r, 200));

  const noSel = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start"));
    return node ? '#world .elem[data-el="' + node.dataset.el + '"]' : null;
  });
  assert(noSel, "NO contact is on the canvas");
  await hover(page, noSel);
  const noHead = await page.evaluate(headerCheck, "NO — Normally Open");
  assert(noHead.show && noHead.ltrCount === 1 && noHead.ltrDir === "ltr", "NO tooltip header has one LTR isolate " + JSON.stringify(noHead));
  assert(noHead.ltrText === "NO — Normally Open", "NO English expansion stays in LTR order, got " + noHead.ltrText);
  assert(/מגע פתוח במנוחה/.test(noHead.rtlText), "Hebrew meaning is in its own RTL run, got " + noHead.rtlText);
  await page.screenshot({ path: ART + "/plco_v11511_hover_no_1366x768_he_bw.png" });

  await page.evaluate(() => window.PLC.setEditMode(true));
  await new Promise((r) => setTimeout(r, 180));
  if (!(await page.evaluate(() => document.getElementById("palettePanel").classList.contains("open")))) {
    await page.click("#btnPalette");
    await new Promise((r) => setTimeout(r, 80));
  }

  const tabs = ["contacts", "oneshot", "timers", "counters", "compare", "math", "program", "advanced"];
  for (const tab of tabs) {
    await page.evaluate((tab) => {
      window.PLC.state.paletteTab = tab;
      const btn = [...document.querySelectorAll("#paletteTabs button")][ ["contacts", "oneshot", "timers", "counters", "compare", "math", "program", "advanced"].indexOf(tab) ];
      if (btn) btn.click();
    }, tab);
    await new Promise((r) => setTimeout(r, 60));
    const items = await page.evaluate(() => [...document.querySelectorAll("#paletteItems .pal-item")].map((b, i) => {
      b.dataset.tipIndex = String(i);
      return { i, typeGuess: b.textContent };
    }));
    const types = await page.evaluate((tab) => window.PLC.paletteTypes(tab), tab);
    assert(items.length === types.length, tab + " palette item count");
    for (let i = 0; i < types.length; i++) {
      const type = types[i];
      await hover(page, '#paletteItems .pal-item[data-tip-index="' + i + '"]');
      const expected = await page.evaluate((type) => window.PLC.acronymEnglish(type), type);
      const head = await page.evaluate(headerCheck, expected);
      assert(head.show && head.ltrCount === 1, type + " tooltip header has one LTR isolate " + JSON.stringify(head));
      assert(head.ltrText === expected, type + " English expansion is one LTR run, expected " + expected + " got " + head.ltrText);
      assert(head.ltrText.indexOf("Normally Open") >= 0 || !/Open Normally|Energize Output|Delay On-Timer|Down\/Up Count|Equal or Than Greater/.test(head.ltrText), type + " English words are not reversed");
      await page.mouse.move(30, 40);
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  await page.evaluate(() => {
    window.PLC.state.paletteTab = "timers";
    const btn = [...document.querySelectorAll("#paletteTabs button")].find((b) => /טיימרים|Timers/.test(b.textContent));
    if (btn) btn.click();
  });
  await new Promise((r) => setTimeout(r, 80));
  const tonSel = await page.evaluate(() => {
    const item = [...document.querySelectorAll("#paletteItems .pal-item")].find((b) => /\bTON\b/.test(b.textContent));
    if (!item) return null;
    item.dataset.tip = "ton";
    return '#paletteItems .pal-item[data-tip="ton"]';
  });
  assert(tonSel, "TON palette item");
  await hover(page, tonSel);
  const tonHead = await page.evaluate(headerCheck, "TON — Timer On-Delay");
  assert(tonHead.ltrCount === 1 && tonHead.ltrText === "TON — Timer On-Delay", "TON English expansion stays LTR, got " + tonHead.ltrText);
  await page.screenshot({ path: ART + "/plco_v11511_hover_ton_palette_1366x768_he_bw.png" });

  await page.evaluate(() => {
    window.PLC.state && null;
    document.getElementById("btnGlossary").click();
  });
  await page.waitForFunction(() => document.getElementById("glossList"));
  const gloss = await page.evaluate(() => {
    const items = [...document.querySelectorAll("#glossList .gloss-item .tip-acro")];
    return items.map((el) => {
      const ltr = el.querySelector('[dir="ltr"]');
      return { ltrCount: el.querySelectorAll('[dir="ltr"]').length, text: ltr ? ltr.textContent : "" };
    });
  });
  assert(gloss.length > 10, "glossary includes acronym expansion rows");
  gloss.forEach((row, i) => {
    assert(row.ltrCount === 1 && / — /.test(row.text), "glossary row " + i + " keeps English in one LTR isolate " + JSON.stringify(row));
  });
  const geq = gloss.find((row) => row.text === "GEQ — Greater Than or Equal");
  const ctud = gloss.find((row) => row.text === "CTUD — Count Up/Down");
  const ote = gloss.find((row) => row.text === "OTE — Output Energize");
  assert(geq && ctud && ote, "glossary keeps multi-word English expansions intact");

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V11511_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
