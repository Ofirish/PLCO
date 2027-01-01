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
    localStorage.setItem("plco.tutorialDone", "1");
    localStorage.setItem("plco.menuExplain", "0");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC && document.getElementById("appVersion"));
}

async function measure(page) {
  return page.evaluate(() => {
    const view = document.getElementById("plcWireView");
    const labels = [...document.querySelectorAll(".plc-label-term")].map((n) => {
      const box = n.getBoundingClientRect();
      const css = parseFloat(getComputedStyle(n).fontSize) || 0;
      return { t: n.textContent, screen: box.height, css };
    });
    const chips = [...document.querySelectorAll(".plc-card-bar button")].map((b) => b.getBoundingClientRect().height);
    return {
      version: document.getElementById("appVersion").textContent,
      labels,
      chips,
      scrollable: view.scrollHeight > view.clientHeight + 8,
      scrollHeight: view.scrollHeight,
      clientHeight: view.clientHeight,
      scaleFit: document.getElementById("btnPlcWireFit").textContent
    };
  });
}

async function openRack(page, cards) {
  await page.evaluate((kinds) => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.openPlcWire();
    const st = window.PLC.plcWireState();
    st.cards.splice(0, st.cards.length);
    kinds.forEach((kind) => window.PLC.plcWireAddCard(kind, 4));
    window.PLC.openPlcWire();
  }, cards);
  await new Promise((r) => setTimeout(r, 280));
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
    { w: 1024, h: 768, cards: ["dcInSink", "dcOutSource"] },
    { w: 1024, h: 768, cards: ["dcInSink", "dcOutSource", "dcInSource", "relayOut"] },
    { w: 412, h: 915, cards: ["dcInSink", "dcOutSource"] },
    { w: 412, h: 915, cards: ["dcInSink", "dcOutSource", "dcInSource", "relayOut"] }
  ];

  for (const spec of cases) {
    await page.setViewport({ width: spec.w, height: spec.h, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await boot(page);
    assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.15.10", "version");
    await openRack(page, spec.cards);
    let shot = await measure(page);
    const tag = spec.w + "x" + spec.h + " cards=" + spec.cards.length;
    assert(shot.labels.length > 0, tag + " terminal labels missing");
    const small = shot.labels.filter((n) => n.screen < 16);
    assert(small.length === 0, tag + " terminal labels below 16px " + JSON.stringify(small.slice(0, 4)));
    assert(shot.scrollable, tag + " wiring view is not vertically scrollable " + shot.scrollHeight + "/" + shot.clientHeight);
    assert(shot.chips.length > 0 && shot.chips.every((h) => h >= 44), tag + " chips smaller than 44px " + shot.chips.join(","));

    await page.click("#btnPlcWireFit");
    await new Promise((r) => setTimeout(r, 200));
    shot = await measure(page);
    const smallFit = shot.labels.filter((n) => n.screen < 16);
    assert(smallFit.length === 0, tag + " fit button shrank terminal labels " + JSON.stringify(smallFit.slice(0, 4)));
    assert(shot.scrollable, tag + " fit button left the view not vertically scrollable");
  }

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1156_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
