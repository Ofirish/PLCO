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

function plain(text) {
  return String(text || "").replace(/[\u2066\u2067\u2068\u2069\u200E\u200F\u202A-\u202E]/g, "");
}

function inspectPicker() {
  const back = document.getElementById("themeBack");
  const cards = [...document.querySelectorAll("#themeGrid .theme-card")];
  const boxes = cards.map((card) => card.getBoundingClientRect());
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (x > 2 && y > 2) overlaps.push(i + "∩" + j);
    }
  }
  return {
    open: !!(back && !back.hidden && back.classList.contains("open")),
    ids: cards.map((card) => card.dataset.themePick),
    names: cards.map((card) => String((card.querySelector(".theme-card-name") || {}).textContent || "").replace(/[\u2066\u2067\u2068\u2069\u200E\u200F\u202A-\u202E]/g, "")),
    swatches: cards.map((card) => !!card.querySelector(".theme-swatch .theme-mini-contact") && !!card.querySelector(".theme-mini-coil") && !!card.querySelector(".theme-mini-wire")),
    selected: cards.filter((card) => card.classList.contains("selected")).map((card) => card.dataset.themePick),
    overlaps,
    clipped: boxes.filter((r) => r.width < 80 || r.height < 80 || r.left < -2 || r.right > innerWidth + 2).length,
    themeBtn: document.getElementById("btnTheme") && document.getElementById("btnTheme").textContent,
      settingsBtn: document.getElementById("btnTheme") && document.getElementById("btnTheme").textContent,
    oldCycle: !!document.getElementById("btnThemeColor") || !!document.getElementById("btnThemeBw")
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
    { w: 1366, h: 768, touch: false, name: "desktop" },
    { w: 1024, h: 768, touch: true, name: "tablet" },
    { w: 412, h: 915, touch: true, name: "phone" }
  ];

  for (const spec of views) {
    await boot(page, spec);
    assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.16.1", spec.name + " version");
    await page.evaluate(() => {
      window.PLC.setLang("he");
      window.PLC.setTheme("bw");
    });
    await page.click("#btnMenu");
    await new Promise((r) => setTimeout(r, 80));
    const labels = await page.evaluate(() => ({
      view: document.getElementById("btnTheme").textContent,
      settings: document.getElementById("btnTheme").textContent
    }));
    assert(plain(labels.view) === "ערכת נושא" && plain(labels.settings) === "ערכת נושא", spec.name + " Theme buttons are labeled, not a cycle target: " + JSON.stringify(labels));
    await page.click("#btnTheme");
    await new Promise((r) => setTimeout(r, 80));
    const he = await page.evaluate(inspectPicker);
    assert(he.open, spec.name + " Theme opens the picker");
    assert(he.ids.join(",") === "bw,crt,neon,color", spec.name + " picker lists every theme: " + he.ids.join(","));
    assert(he.names.join("|") === "שחור-לבן|ירוק CRT רטרו|כחול ניאון|צבעוני", spec.name + " Hebrew theme names: " + he.names.join("|"));
    assert(he.swatches.every(Boolean), spec.name + " every card has a mini rung preview");
    assert(he.selected.join(",") === "bw", spec.name + " current theme is marked selected");
    assert(he.overlaps.length === 0, spec.name + " theme cards overlap: " + he.overlaps.join(","));
    assert(he.clipped === 0, spec.name + " theme cards stay on screen");
    assert(!he.oldCycle, spec.name + " old per-theme cycle buttons are gone");

    await page.click('#themeGrid .theme-card[data-theme-pick="color"]');
    await new Promise((r) => setTimeout(r, 80));
    const applied = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      state: window.PLC.state.theme,
      selected: [...document.querySelectorAll("#themeGrid .theme-card.selected")].map((card) => card.dataset.themePick),
      open: !document.getElementById("themeBack").hidden
    }));
    assert(applied.theme === "color" && applied.state === "color", spec.name + " Colorful applies immediately: " + JSON.stringify(applied));
    assert(applied.selected.join(",") === "color" && applied.open, spec.name + " Colorful card is marked selected");

    await page.keyboard.press("Escape");
    await new Promise((r) => setTimeout(r, 50));
    assert(await page.$eval("#themeBack", (el) => el.hidden), spec.name + " Escape closes the picker");

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.PLC && document.getElementById("appVersion"));
    const persisted = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      state: window.PLC.state.theme
    }));
    assert(persisted.theme === "color" && persisted.state === "color", spec.name + " Colorful persists after reload: " + JSON.stringify(persisted));

    await page.evaluate(() => window.PLC.setLang("en"));
    await page.click("#btnMenu");
    await new Promise((r) => setTimeout(r, 80));
    await page.click("#btnTheme");
    await new Promise((r) => setTimeout(r, 80));
    const en = await page.evaluate(inspectPicker);
    assert(en.open && plain(en.themeBtn) === "Theme" && plain(en.settingsBtn) === "Theme", spec.name + " English Theme buttons: " + JSON.stringify(en));
    assert(en.names.join("|") === "Black & White|Retro Green CRT|Sci-Fi Neon Blue|Colorful", spec.name + " English theme names: " + en.names.join("|"));
    assert(en.selected.join(",") === "color", spec.name + " Colorful stays selected after reload");
    await page.click("#btnThemeClose");
    await new Promise((r) => setTimeout(r, 50));
    assert(await page.$eval("#themeBack", (el) => el.hidden), spec.name + " X closes the picker");

    await page.click("#btnMenu");
    await page.click("#btnTheme");
    await new Promise((r) => setTimeout(r, 50));
    await page.mouse.click(8, 8);
    await new Promise((r) => setTimeout(r, 50));
    assert(await page.$eval("#themeBack", (el) => el.hidden), spec.name + " backdrop closes the picker");
  }

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1161_THEME_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
