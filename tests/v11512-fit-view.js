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

async function rungsFit(page) {
  return page.evaluate(() => {
    const stage = document.getElementById("stage").getBoundingClientRect();
    const fabs = document.querySelector(".canvas-fabs");
    const fab = fabs ? fabs.getBoundingClientRect() : null;
    const rungs = [...document.querySelectorAll("#world .rung")].map((rung) => {
      const r = rung.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
    });
    const pad = 3;
    const inside = rungs.length > 0 && rungs.every((r) =>
      r.w > 0 && r.h > 0 &&
      r.left >= stage.left - pad &&
      r.right <= stage.right + pad &&
      r.top >= stage.top - pad &&
      r.bottom <= stage.bottom + pad
    );
    const clearOfFabs = !fab || rungs.every((r) => r.right <= fab.left + 2 || r.left >= fab.right - 2 || r.bottom <= fab.top + 2 || r.top >= fab.bottom - 2);
    return {
      inside,
      clearOfFabs,
      count: rungs.length,
      zoom: window.PLC.state.zoom,
      stage: { w: stage.width, h: stage.height },
      sample: rungs[0] || null,
      last: rungs[rungs.length - 1] || null
    };
  });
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

  const cases = [
    { w: 1366, h: 768, touch: false, lang: "he", templates: [2, 15, 17] },
    { w: 1366, h: 768, touch: false, lang: "en", templates: [2, 15] },
    { w: 1024, h: 768, touch: true, lang: "he", templates: [2, 15] },
    { w: 1024, h: 500, touch: false, lang: "he", templates: [2, 15] }
  ];

  for (const spec of cases) {
    await boot(page, spec);
    for (const id of spec.templates) {
      await page.evaluate((lang, tid) => {
        window.PLC.setLang(lang);
        window.PLC.setTheme("bw");
        window.PLC.loadTemplate(tid);
      }, spec.lang, id);
      await new Promise((r) => setTimeout(r, 280));
      const fitted = await rungsFit(page);
      const label = spec.w + "x" + spec.h + " " + spec.lang + " template " + id;
      assert(fitted.inside, label + " rungs fit after load " + JSON.stringify(fitted));

      await page.click("#btnZoomIn");
      await page.click("#btnZoomIn");
      await page.mouse.move(spec.w / 2, spec.h / 2);
      await page.mouse.down();
      await page.mouse.move(spec.w / 2 + 80, spec.h / 2 + 60);
      await page.mouse.up();
      await new Promise((r) => setTimeout(r, 80));
      await page.click("#btnFit");
      await new Promise((r) => setTimeout(r, 200));
      const again = await rungsFit(page);
      assert(again.inside, label + " Fit restores every rung " + JSON.stringify(again));
    }
  }

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V11512_FIT_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
