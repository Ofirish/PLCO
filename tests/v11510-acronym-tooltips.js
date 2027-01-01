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

async function hoverCenter(page, selector) {
  const box = await page.$eval(selector, (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(box.x, box.y);
  return box;
}

async function tipText(page) {
  return page.$eval("#tooltip", (el) => ({
    show: el.classList.contains("show"),
    text: el.innerText.replace(/[\u2066\u2067\u2068\u2069\u200E\u200F\u202A-\u202E]/g, "")
  }));
}

function countElems(rung) {
  let n = 0;
  const walk = (list) => (list || []).forEach((el) => {
    n += 1;
    if (el.type === "BRANCH") (el.legs || []).forEach(walk);
  });
  walk(rung.elements);
  return n;
}

async function dragNo(page, target) {
  const before = await page.evaluate(() => window.PLC.state.rungs.map((r) => {
    let n = 0;
    const walk = (list) => (list || []).forEach((el) => {
      n += 1;
      if (el.type === "BRANCH") (el.legs || []).forEach(walk);
    });
    walk(r.elements);
    return n;
  }));
  const renderedBefore = await page.evaluate((rungIndex) => {
    const rendered = [...document.querySelectorAll("#world .rung")][rungIndex];
    return rendered ? rendered.querySelectorAll(".elem").length : 0;
  }, target.rung);
  const pts = await page.evaluate((target) => {
    const item = [...document.querySelectorAll("#paletteItems .pal-item")].find((b) => /\bNO\b/.test(b.textContent));
    const a = item.getBoundingClientRect();
    const rung = document.querySelectorAll("#world .rung")[target.rung];
    const box = rung.getBoundingClientRect();
    let x = box.left + box.width / 2;
    let y = box.top + box.height / 2;
    if (target.kind === "element") {
      const el = rung.querySelector(".elem");
      const r = el.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top + r.height / 2;
    } else if (target.kind === "gap") {
      const slots = [...rung.querySelectorAll(".slot")];
      const slot = slots[Math.min(1, slots.length - 1)];
      const r = slot.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top + r.height / 2;
    } else if (target.kind === "right") {
      x = box.right - 28;
      y = box.top + box.height / 2;
    }
    return {
      from: { x: a.left + a.width / 2, y: a.top + a.height / 2 },
      to: { x, y }
    };
  }, target);
  await page.mouse.move(pts.from.x, pts.from.y);
  await page.mouse.down();
  await page.mouse.move(pts.to.x, pts.to.y, { steps: 20 });
  const indicator = await page.evaluate(() => {
    const over = document.querySelector("#world .slot.over");
    return !!(over && over.getBoundingClientRect().width > 0);
  });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 140));
  const after = await page.evaluate((rungIndex) => {
    const rung = window.PLC.state.rungs[rungIndex];
    let count = 0;
    const walk = (list) => (list || []).forEach((el) => {
      count += 1;
      if (el.type === "BRANCH") (el.legs || []).forEach(walk);
    });
    walk(rung.elements);
    const rendered = [...document.querySelectorAll("#world .rung")][rungIndex];
    return {
      count,
      types: rung.elements.map((e) => e.type).join(","),
      rendered: rendered ? rendered.querySelectorAll(".elem").length : 0
    };
  }, target.rung);
  return { before: before[target.rung], renderedBefore, after, indicator };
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
    window.PLC.loadTemplate(2);
  });
  await new Promise((r) => setTimeout(r, 200));

  const noSel = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start"));
    return node ? '#world .elem[data-el="' + node.dataset.el + '"]' : null;
  });
  assert(noSel, "NO contact is on the canvas");
  await hoverCenter(page, noSel);
  await new Promise((r) => setTimeout(r, 500));
  const heTip = await tipText(page);
  assert(heTip.show, "hover tooltip appears for NO");
  assert(/Normally Open/.test(heTip.text), "NO tooltip includes Normally Open, got " + heTip.text);
  assert(/מגע פתוח במנוחה/.test(heTip.text), "Hebrew NO tooltip includes the Hebrew meaning, got " + heTip.text);
  assert(/Start/.test(heTip.text) && /כבוי|פועל/.test(heTip.text), "canvas tooltip includes tag and live state, got " + heTip.text);
  await page.screenshot({ path: ART + "/plco_v11510_hover_no_1366x768_he_bw.png" });

  await page.mouse.move(20, 20);
  await new Promise((r) => setTimeout(r, 80));
  assert(!(await tipText(page)).show, "tooltip hides on mouse leave");

  await page.evaluate(() => window.PLC.setEditMode(true));
  await new Promise((r) => setTimeout(r, 200));
  if (!(await page.evaluate(() => document.getElementById("palettePanel").classList.contains("open")))) {
    await page.click("#btnPalette");
    await new Promise((r) => setTimeout(r, 80));
  }
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll("#paletteTabs button")].find((b) => /טיימרים|Timers/.test(b.textContent));
    if (tab) tab.click();
  });
  await new Promise((r) => setTimeout(r, 80));
  const tonSel = await page.evaluate(() => {
    const item = [...document.querySelectorAll("#paletteItems .pal-item")].find((b) => /\bTON\b/.test(b.textContent));
    if (!item) return null;
    item.dataset.tip = "ton";
    return '#paletteItems .pal-item[data-tip="ton"]';
  });
  assert(tonSel, "TON palette item exists");
  await hoverCenter(page, tonSel);
  await new Promise((r) => setTimeout(r, 500));
  const tonTip = await tipText(page);
  assert(tonTip.show && /Timer On-Delay/.test(tonTip.text), "palette TON tooltip shows Timer On-Delay, got " + tonTip.text);
  assert(/טיימר השהיית הפעלה/.test(tonTip.text), "Hebrew TON tooltip includes the Hebrew meaning");

  const expansions = await page.evaluate(() => {
    const tabs = ["contacts", "oneshot", "timers", "counters", "compare", "math", "program", "advanced"];
    const missing = [];
    tabs.forEach((tab) => {
      window.PLC.paletteTypes(tab).forEach((type) => {
        const line = window.PLC.acronymLine(type);
        if (!line || !/—/.test(line)) missing.push(type + ":" + line);
      });
    });
    return missing;
  });
  assert(expansions.length === 0, "every palette item has a non-empty expansion " + expansions.join(","));

  await page.evaluate(() => window.PLC.setLang("en"));
  await page.evaluate(() => window.PLC.loadTemplate(2));
  await new Promise((r) => setTimeout(r, 80));
  const noSelEn = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start"));
    return node ? '#world .elem[data-el="' + node.dataset.el + '"]' : null;
  });
  await hoverCenter(page, noSelEn);
  await new Promise((r) => setTimeout(r, 500));
  const enTip = await tipText(page);
  assert(enTip.show && /NO — Normally Open/.test(enTip.text), "English NO tooltip format, got " + enTip.text);
  assert(!/מגע פתוח/.test(enTip.text), "English tooltip does not add the Hebrew meaning");

  for (const spec of [
    { w: 1366, h: 768, lang: "he" },
    { w: 1366, h: 768, lang: "en" },
    { w: 1920, h: 1080, lang: "he" },
    { w: 1920, h: 1080, lang: "en" }
  ]) {
    await boot(page, spec);
    await page.evaluate((lang) => {
      window.PLC.setLang(lang);
      window.PLC.setTheme("bw");
      window.PLC.loadTemplate(2);
      window.PLC.setEditMode(true);
    }, spec.lang);
    await new Promise((r) => setTimeout(r, 220));
    const tag = spec.w + "x" + spec.h + " " + spec.lang;
    for (const target of [
      { rung: 0, kind: "middle" },
      { rung: 0, kind: "element" },
      { rung: 0, kind: "gap" },
      { rung: 0, kind: "right" }
    ]) {
      await page.evaluate(() => {
        window.PLC.loadTemplate(2);
        window.PLC.setEditMode(true);
      });
      await new Promise((r) => setTimeout(r, 160));
      if (!(await page.evaluate(() => document.getElementById("palettePanel").classList.contains("open")))) {
        await page.click("#btnPalette");
        await new Promise((r) => setTimeout(r, 80));
      }
      const result = await dragNo(page, target);
      assert(result.indicator, tag + " shows an insertion indicator while dragging to " + target.kind);
      assert(result.after.count === result.before + 1, tag + " drop on " + target.kind + " adds one element, before " + result.before + " after " + result.after.count + " " + result.after.types);
      assert(result.after.rendered === result.renderedBefore + 1, tag + " dropped element renders on " + target.kind + ", before " + result.renderedBefore + " after " + result.after.rendered);
    }
  }

  await boot(page, { w: 1366, h: 768 });
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.loadTemplate(12);
    window.PLC.setEditMode(true);
  });
  await new Promise((r) => setTimeout(r, 220));
  if (!(await page.evaluate(() => document.getElementById("palettePanel").classList.contains("open")))) {
    await page.click("#btnPalette");
    await new Promise((r) => setTimeout(r, 80));
  }
  const rung2 = await dragNo(page, { rung: 1, kind: "middle" });
  assert(rung2.after.count === rung2.before + 1, "drop onto rung 2 adds the element, before " + rung2.before + " after " + rung2.after.count);

  await boot(page, { w: 1024, h: 768, touch: true });
  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(2);
    window.PLC.setEditMode(true);
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.click("#btnPalette");
  await new Promise((r) => setTimeout(r, 220));
  const tabletBefore = await page.evaluate(() => {
    let n = 0;
    const walk = (list) => (list || []).forEach((el) => {
      n += 1;
      if (el.type === "BRANCH") (el.legs || []).forEach(walk);
    });
    walk(window.PLC.state.rungs[0].elements);
    return n;
  });
  const tabletPts = await page.evaluate(() => {
    const item = [...document.querySelectorAll("#paletteItems .pal-item")].find((b) => /\bNO\b/.test(b.textContent));
    const rung = document.querySelector("#world .rung");
    const a = item.getBoundingClientRect();
    const b = rung.getBoundingClientRect();
    return {
      from: { x: a.left + a.width / 2, y: a.top + a.height / 2 },
      to: { x: b.left + b.width / 2, y: b.top + b.height / 2 }
    };
  });
  await page.mouse.move(tabletPts.from.x, tabletPts.from.y);
  await page.mouse.down();
  await page.mouse.move(tabletPts.to.x, tabletPts.to.y, { steps: 20 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 160));
  const tabletAfter = await page.evaluate(() => {
    let n = 0;
    const walk = (list) => (list || []).forEach((el) => {
      n += 1;
      if (el.type === "BRANCH") (el.legs || []).forEach(walk);
    });
    walk(window.PLC.state.rungs[0].elements);
    return n;
  });
  assert(tabletAfter === tabletBefore + 1, "tablet drag onto the rung still adds the element");

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V11510_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
