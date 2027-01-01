const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";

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

function inspectLayout(touch) {
  const visible = (el) => {
    if (!el || el.hidden) return false;
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || s.pointerEvents === "none") return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false;
    const closed = el.closest(".elem-list:not(.open), .controls-dock:not(.open), .explain-dock:not(.open), .plant:not(.open)");
    if (closed && !document.body.classList.contains("desktop-layout")) return false;
    return true;
  };
  const nodes = [...document.querySelectorAll("button, input, select, textarea")].filter(visible);
  const boxes = nodes.map((el) => ({ el, id: el.id || el.className, r: el.getBoundingClientRect() }));
  const overlaps = [];
  const overlay = (el) => el.closest("#appMenu, #modalBack, #menuExplainBack, #fixBack, #studyPanel, #watchPanel, #timingBack, #tutorial, #varBack, #plcWirePanel");
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (overlay(a.el) || overlay(b.el)) continue;
      const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (x > 6 && y > 6) overlaps.push(a.id + " ∩ " + b.id);
    }
  }
  const clipped = boxes.filter((b) => b.r.left < -2 || b.r.right > innerWidth + 2 || b.r.top < -2 || b.r.bottom > innerHeight + 2)
    .filter((b) => !b.el.closest("#world, .vars-list, .palette-items, .study-body, .app-menu"))
    .map((b) => b.id);
  const small = touch ? boxes.filter((b) => (b.r.width < 43 || b.r.height < 43) && !b.el.closest("#world .elem, .tag-card")).map((b) => b.id + " " + Math.round(b.r.width) + "x" + Math.round(b.r.height)) : [];
  return {
    overlaps: overlaps.slice(0, 12),
    overlapCount: overlaps.length,
    clipped: clipped.slice(0, 12),
    small: small.slice(0, 12),
    hscroll: document.documentElement.scrollWidth > innerWidth + 2,
    menuVisible: (() => {
      const m = document.getElementById("btnMenu").getBoundingClientRect();
      return m.width >= 32 && m.left >= -1 && m.right <= innerWidth + 1;
    })()
  };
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

  const views = [
    { w: 1366, h: 768, touch: false, lang: "he" },
    { w: 1920, h: 1080, touch: false, lang: "en" },
    { w: 1024, h: 768, touch: true, lang: "he" },
    { w: 768, h: 1024, touch: true, lang: "he" },
    { w: 412, h: 915, touch: true, lang: "he" },
    { w: 412, h: 915, touch: true, lang: "en" }
  ];

  for (const spec of views) {
    await boot(page, spec);
    await page.evaluate((lang) => {
      window.PLC.setLang(lang);
      window.PLC.setTheme("bw");
      window.PLC.loadTemplate(2);
    }, spec.lang);
    await new Promise((r) => setTimeout(r, 280));
    const main = await page.evaluate(inspectLayout, spec.touch);
    const label = spec.w + "x" + spec.h + " " + spec.lang;
    assert(main.menuVisible, label + " menu button is on screen " + JSON.stringify(main));
    assert(!main.hscroll, label + " no horizontal page scroll");
    assert(main.overlapCount === 0, label + " overlapping controls " + main.overlaps.join("; "));
    assert(main.clipped.length === 0, label + " clipped controls " + main.clipped.join(", "));
    if (spec.touch) assert(main.small.length === 0, label + " touch targets under 44px " + main.small.join(", "));

    await page.click("#btnMenu");
    await new Promise((r) => setTimeout(r, 80));
    const menu = await page.evaluate(inspectLayout, spec.touch);
    assert(menu.overlapCount === 0, label + " menu overlaps " + menu.overlaps.join("; "));
    await page.keyboard.press("Escape");
  }

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1160_LAYOUT_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
