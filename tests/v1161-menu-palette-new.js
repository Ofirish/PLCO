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
    for (const lang of ["he", "en"]) {
      await boot(page, spec);
      assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.16.1", spec.name + " version");
      await page.evaluate((langName) => {
        window.PLC.setLang(langName);
        window.PLC.setTheme("bw");
        window.PLC.loadTemplate(2);
      }, lang);
      await new Promise((r) => setTimeout(r, 180));
      const label = spec.name + " " + lang;

      await page.click("#btnMenu");
      await new Promise((r) => setTimeout(r, 80));
      const menu = await page.evaluate(() => {
        const ids = [...document.querySelectorAll("#appMenu button")].map((b) => b.id);
        const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
        return {
          sections: [...document.querySelectorAll("#appMenu .menu-section h3")].map((h) => h.textContent.trim()),
          ids,
          dup,
          themeCount: ids.filter((id) => id === "btnTheme").length,
          orphan: ids.filter((id) => !id)
        };
      });
      const expectSections = lang === "he"
        ? ["קובץ", "עריכה", "תצוגה", "הרצה", "כלים", "לימוד", "יישום"]
        : ["File", "Edit", "View", "Run", "Tools", "Learn", "App"];
      assert(menu.sections.join("|") === expectSections.join("|"), label + " menu sections: " + menu.sections.join("|"));
      assert(menu.dup.length === 0, label + " duplicate menu ids " + menu.dup.join(","));
      assert(menu.themeCount === 1 && menu.ids.includes("btnNewMenu") && menu.ids.includes("btnAbout"), label + " menu has New, one Theme, and About");
      await page.evaluate(() => {
        const menuEl = document.getElementById("appMenu");
        menuEl.hidden = true;
        menuEl.classList.remove("open");
        document.body.classList.remove("menu-open");
        document.getElementById("btnMenu").setAttribute("aria-expanded", "false");
      });

      const start = await page.evaluate(() => ({
        open: document.getElementById("palettePanel").classList.contains("open"),
        tab: getComputedStyle(document.getElementById("btnPalette")).display !== "none",
        rungs: window.PLC.state.rungs.length,
        elems: window.PLC.state.rungs[0].elements.length
      }));
      assert(!start.open && start.tab && start.elems > 0, label + " palette starts hidden on a filled circuit " + JSON.stringify(start));

      await page.click("#btnPalette");
      await new Promise((r) => setTimeout(r, 80));
      const opened = await page.evaluate(() => {
        const panel = document.getElementById("palettePanel").getBoundingClientRect();
        const items = [...document.querySelectorAll("#paletteItems .pal-item")];
        return {
          open: document.getElementById("palettePanel").classList.contains("open"),
          items: items.length,
          labeled: items.every((b) => b.textContent.trim().length > 0),
          onScreen: panel.width > 80 && panel.left >= -2 && panel.right <= innerWidth + 2
        };
      });
      assert(opened.open && opened.items > 0 && opened.labeled && opened.onScreen, label + " palette opens with labeled components " + JSON.stringify(opened));

      await page.click("#paletteItems .pal-item");
      await new Promise((r) => setTimeout(r, 80));
      const prompt = await page.evaluate(() => ({
        modal: !document.getElementById("modalBack").hidden,
        edit: window.PLC.state.editMode
      }));
      assert(prompt.modal && !prompt.edit, label + " adding a component asks for Edit Mode " + JSON.stringify(prompt));
      await page.click("#modalOk");
      await new Promise((r) => setTimeout(r, 80));
      const added = await page.evaluate(() => {
        let count = 0;
        const walk = (list) => (list || []).forEach((el) => {
          count += 1;
          if (el.type === "BRANCH") (el.legs || []).forEach(walk);
        });
        window.PLC.state.rungs.forEach((r) => walk(r.elements));
        return { edit: window.PLC.state.editMode, count };
      });
      assert(added.edit && added.count > start.elems, label + " confirming Edit Mode inserts the component " + JSON.stringify(added) + " start " + start.elems);

      if (spec.name === "desktop") await page.click("#btnNew");
      else {
        await page.click("#btnMenu");
        await new Promise((r) => setTimeout(r, 60));
        await page.click("#btnNewMenu");
      }
      await new Promise((r) => setTimeout(r, 80));
      const dialog = await page.evaluate(() => ({
        open: document.getElementById("newBack").classList.contains("open"),
        body: document.getElementById("newBody").textContent,
        save: document.getElementById("btnNewSave").textContent,
        discard: document.getElementById("btnNewDiscard").textContent,
        cancel: document.getElementById("btnNewCancel").textContent,
        danger: document.getElementById("btnNewDiscard").classList.contains("danger")
      }));
      const expectBody = lang === "he" ? "פעולה זו תנקה את המעגל הנוכחי" : "This will clear the current circuit";
      assert(dialog.open && dialog.body === expectBody && dialog.danger, label + " New warning dialog " + JSON.stringify(dialog));
      await page.click("#btnNewCancel");
      assert(await page.evaluate(() => window.PLC.state.rungs[0].elements.length > 0), label + " Cancel keeps the circuit");

      await page.evaluate(() => {
        window.PLC.state.running = true;
        window.PLC.state.forcesEnabled = true;
        const motor = window.PLC.state.tags.find((tg) => tg.name === "Motor");
        if (motor) motor.forced = true;
      });
      await page.evaluate(() => {
        window.__saved = 0;
        const orig = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () {
          if (this.download) window.__saved += 1;
          else orig.call(this);
        };
      });
      if (spec.name === "desktop") await page.click("#btnNew");
      else {
        await page.click("#btnMenu");
        await new Promise((r) => setTimeout(r, 60));
        await page.click("#btnNewMenu");
      }
      await page.click("#btnNewSave");
      await new Promise((r) => setTimeout(r, 120));
      const blank = await page.evaluate(() => ({
        saved: window.__saved,
        tags: window.PLC.state.tags.length,
        rungs: window.PLC.state.rungs.length,
        elems: window.PLC.state.rungs[0] ? window.PLC.state.rungs[0].elements.length : -1,
        running: window.PLC.state.running,
        forces: window.PLC.state.forcesEnabled,
        palette: document.getElementById("palettePanel").classList.contains("open"),
        storedTags: (JSON.parse(localStorage.getItem("plco.design.v1") || "{}").tags || []).length
      }));
      assert(blank.saved === 1, label + " Save & New downloads the circuit");
      assert(blank.tags === 0 && blank.rungs === 1 && blank.elems === 0, label + " New clears tags and leaves one empty rung " + JSON.stringify(blank));
      assert(!blank.running && !blank.forces, label + " New stops the simulation and clears forces " + JSON.stringify(blank));
      assert(blank.palette, label + " empty rung shows the components palette");
    }
  }

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1161_MENU_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
