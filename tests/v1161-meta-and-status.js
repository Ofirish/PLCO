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

function luminance(rgb) {
  const m = String(rgb).match(/[\d.]+/g);
  if (!m) return 0;
  const lin = m.slice(0, 3).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function plain(text) {
  return String(text || "").replace(/[\u2066\u2067\u2068\u2069\u200E\u200F\u202A-\u202E]/g, "");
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
    { w: 1366, h: 768, touch: false, name: "desktop" },
    { w: 1024, h: 768, touch: true, name: "tablet" },
    { w: 412, h: 915, touch: true, name: "phone" }
  ];
  const themes = ["bw", "color", "crt", "neon"];

  await boot(page, views[0]);
  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.16.1", "version");

  for (const spec of views) {
    for (const theme of themes) {
      await boot(page, spec);
      await page.evaluate((themeName) => {
        window.PLC.setLang("he");
        window.PLC.setTheme(themeName);
        window.PLC.restoreSnapshot({
          version: 1,
          tags: [
            { name: "Start", type: "BOOL", control: "momentary" },
            { name: "Stop", type: "BOOL", control: "momentary" },
            { name: "Motor", type: "BOOL", control: "lamp", device: "motor" }
          ],
          rungs: [
            { id: "r1", elements: [
              { id: "e1", type: "BRANCH", legs: [[{ id: "e1a", type: "NO", tag: "Start" }], [{ id: "e1b", type: "NO", tag: "Motor" }]] },
              { id: "e2", type: "NC", tag: "Stop" },
              { id: "e3", type: "OTE", tag: "Motor" }
            ] },
            { id: "r2", elements: [{ id: "e4", type: "NC", tag: "Start" }, { id: "e5", type: "CTU", tag: "" }] }
          ]
        });
        window.PLC.setTag("Motor", true);
        window.PLC.setLang("he");
        const dock = document.getElementById("controlsDock");
        const vars = document.getElementById("varsPanel");
        if (dock) {
          dock.classList.add("open");
          dock.classList.remove("collapsed");
        }
        if (vars) vars.classList.add("open");
      }, theme);
      await new Promise((r) => setTimeout(r, 220));

      const label = spec.name + " " + theme;
      const shot = await page.evaluate(() => {
        const ctu = [...document.querySelectorAll("#world .elem")].find((n) => (n.querySelector(".sym") || {}).textContent === "CTU" || n.innerText.includes("CTU"));
        const card = document.querySelector('#varsList .tag-card[data-tag="Motor"]');
        const pill = card && card.querySelector(".tag-live-pill");
        const expand = card && card.querySelector(".tag-expand");
        const compact = card && card.querySelector(".tag-compact");
        const pr = pill && pill.getBoundingClientRect();
        const er = expand && expand.getBoundingClientRect();
        const overlapX = pr && er ? Math.min(pr.right, er.right) - Math.max(pr.left, er.left) : 0;
        const overlapY = pr && er ? Math.min(pr.bottom, er.bottom) - Math.max(pr.top, er.top) : 0;
        const cs = pill ? getComputedStyle(pill) : null;
        const bgEl = compact || card;
        return {
          tag: ctu ? ctu.querySelector(".tag").textContent : "",
          meta: ctu ? ctu.querySelector(".meta").textContent : "",
          missingCount: ctu ? (ctu.innerText.match(/חסר תג/g) || []).length : 0,
          pillText: pill ? pill.textContent : "",
          statusOnly: !!(pill && pill.classList.contains("status-only")),
          on: !!(pill && pill.classList.contains("on")),
          color: cs ? cs.color : "",
          bg: bgEl ? getComputedStyle(bgEl).backgroundColor : "",
          pad: cs ? cs.paddingLeft : "",
          minH: cs ? cs.minHeight : "",
          pillW: pr ? pr.width : 0,
          pillH: pr ? pr.height : 0,
          overlap: overlapX > 1 && overlapY > 1,
          gap: pr && er ? Math.abs((document.documentElement.dir === "rtl" ? pr.left - er.right : er.left - pr.right)) : 0
        };
      });

      assert(plain(shot.tag) === "חסר תג", label + " CTU tag line is missing tag: " + JSON.stringify(shot));
      assert(plain(shot.meta) === "חסר PRE", label + " CTU meta is PRE state: " + JSON.stringify(shot));
      assert(shot.missingCount === 1, label + " CTU shows missing tag once: " + JSON.stringify(shot));
      assert(shot.statusOnly && shot.on && /פועל/.test(shot.pillText), label + " Motor ON status is plain text: " + JSON.stringify(shot));
      assert(!shot.overlap, label + " Motor status does not overlap expand: " + JSON.stringify(shot));
      assert(shot.pillW >= 40 && shot.pillH >= 24, label + " Motor status keeps the pill slot: " + JSON.stringify(shot));
      assert(parseFloat(shot.pad) >= 6, label + " Motor status keeps pill padding: " + JSON.stringify(shot));
      const ratio = contrast(shot.color, shot.bg);
      assert(ratio >= 4.5, label + " Motor status contrast " + ratio.toFixed(2) + " " + JSON.stringify(shot));
    }
  }

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1161_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
