const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function boot(page, width, height, mobile) {
  await page.setViewport({
    width, height,
    isMobile: !!mobile,
    hasTouch: !!mobile,
    deviceScaleFactor: 1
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

async function openList(page) {
  const desktop = await page.evaluate(() => document.body.classList.contains("desktop-layout"));
  if (desktop) {
    await page.waitForSelector("#varsList .tag-card");
    return;
  }
  const collapsed = await page.$eval("#elemList", (el) => !el.classList.contains("open"));
  if (collapsed) {
    await page.click("#btnMenu");
    await new Promise((r) => setTimeout(r, 80));
    await page.$eval("#btnElemList", (el) => el.click());
    await new Promise((r) => setTimeout(r, 250));
  }
  await page.waitForSelector(".elem-list-item");
}

async function selectListItem(page, index) {
  const desktop = await page.evaluate(() => document.body.classList.contains("desktop-layout"));
  const items = desktop ? await page.$$("#varsList .tag-card .tag-compact-name") : await page.$$(".elem-list-item");
  const item = items[index < 0 ? items.length + index : index];
  assert(item, "missing list item " + index);
  await item.evaluate((el) => el.scrollIntoView({ block: "nearest" }));
  const box = await item.boundingBox();
  assert(box, "list item has no box");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await new Promise((r) => setTimeout(r, 280));
  if (desktop) {
    const selected = await page.evaluate(() => !!(window.PLC.state.selected && window.PLC.state.selected.id));
    if (!selected) {
      await item.evaluate((el) => el.click());
      await new Promise((r) => setTimeout(r, 280));
    }
  }
}

async function selectionVisible(page) {
  return page.evaluate(() => {
    const stage = document.getElementById("stage").getBoundingClientRect();
    const id = window.PLC.state.selected && window.PLC.state.selected.id;
    const node = id && document.querySelector('#world .elem[data-el="' + id + '"]');
    const r = node && node.getBoundingClientRect();
    const vis = [...document.querySelectorAll("#world .elem")].filter((n) => {
      const b = n.getBoundingClientRect();
      return b.width > 0 && b.bottom > stage.top + 2 && b.top < stage.bottom - 2 && b.right > stage.left + 2 && b.left < stage.right - 2;
    }).length;
    const inStage = !!(r && r.width > 0 && r.bottom > stage.top && r.top < stage.bottom && r.right > stage.left && r.left < stage.right);
    return {
      vis,
      inStage,
      selected: !!(node && node.classList.contains("selected")),
      zoom: window.PLC.state.zoom,
      panX: window.PLC.state.panX,
      panY: window.PLC.state.panY,
      id
    };
  });
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/local/bin/google-chrome",
    headless: "new",
    args: ["--no-sandbox", "--disable-gpu"]
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  const views = [
    { name: "desktop-en", w: 1366, h: 768, mobile: false, lang: "en" },
    { name: "desktop-he", w: 1366, h: 768, mobile: false, lang: "he" },
    { name: "phone-en", w: 412, h: 915, mobile: true, lang: "en" },
    { name: "phone-he", w: 412, h: 915, mobile: true, lang: "he" }
  ];

  for (const view of views) {
    await boot(page, view.w, view.h, view.mobile);
    await page.evaluate((lang) => {
      window.PLC.setLang(lang);
      window.PLC.loadTemplate(15);
    }, view.lang);
    await openList(page);
    await selectListItem(page, 0);
    const first = await selectionVisible(page);
    assert(first.vis > 0 && first.inStage && first.selected, view.name + " first select failed " + JSON.stringify(first));
    assert(first.zoom >= 0.12 && first.zoom <= 2.6 && isFinite(first.panX) && isFinite(first.panY), view.name + " bad transform");
    await selectListItem(page, -1);
    const last = await selectionVisible(page);
    assert(last.vis > 0 && last.inStage && last.selected, view.name + " last select failed " + JSON.stringify(last));
    console.log("SELECT", view.name, { first: first.inStage, last: last.inStage, vis: last.vis });
  }

  await boot(page, 1366, 768, false);
  await page.evaluate(() => {
    window.PLC.loadTemplate(12);
    window.PLC.setEditMode(true);
  });
  const ctu = await page.evaluate(() => {
    const n = [...document.querySelectorAll("#world .elem")].find((el) => el.innerText.includes("CTU"));
    const r = n.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(ctu.x, ctu.y, { button: "right" });
  await page.waitForFunction(() => !document.getElementById("elemMenu").hidden);
  await page.click("#compEdit");
  await page.waitForFunction(() => !!document.querySelector("#elemMenu input[data-pre]"));
  const pre = await page.$("#elemMenu input[data-pre]");
  const tag = await page.$("#elemMenu input[data-key='tag']");
  assert(pre && tag, "editor fields missing");
  await pre.click({ clickCount: 3 });
  await page.keyboard.type("12");
  await tag.click({ clickCount: 3 });
  await page.keyboard.type("C9");
  const mid = await page.evaluate(() => ({
    pre: document.querySelector("#elemMenu input[data-pre]").value,
    tag: document.querySelector("#elemMenu input[data-key='tag']").value,
    hidden: document.getElementById("elemMenu").hidden
  }));
  assert(!mid.hidden && mid.pre === "12" && mid.tag === "C9", "typing failed " + JSON.stringify(mid));
  await page.screenshot({ path: ART + "/editor_mid_edit.png" });
  await page.click("#elemApply");
  const saved = await page.evaluate(() => {
    const el = window.PLC.state.rungs[0].elements.find((e) => e.type === "CTU");
    const text = [...document.querySelectorAll("#world .elem")].map((n) => n.innerText.replace(/\s+/g, " ")).find((t) => t.includes("CTU"));
    return {
      tag: el.tag,
      pre: window.PLC.getTag("C9") && window.PLC.getTag("C9").pre,
      text,
      stored: localStorage.getItem("plco.design.v1") || ""
    };
  });
  assert(saved.tag === "C9", "model tag " + saved.tag);
  assert(saved.pre === 12, "model pre " + saved.pre);
  assert(/C9/.test(saved.text) && /\/\s*12/.test(saved.text), "render " + saved.text);
  assert(saved.stored.includes("C9") && saved.stored.includes("\"pre\":12") || saved.stored.includes("\"pre\": 12"), "localStorage missing edit");
  await page.screenshot({ path: ART + "/editor_after_save.png" });
  console.log("EDIT", saved.tag, saved.pre, saved.text);

  const desktopNow = await page.evaluate(() => document.body.classList.contains("desktop-layout"));
  if (!desktopNow) await page.click("#btnDrawer");
  await new Promise((r) => setTimeout(r, 250));
  await page.click("#newTagName", { clickCount: 3 });
  await page.keyboard.type("Tag-1");
  assert(await page.$eval("#newTagName", (e) => e.value) === "Tag-1", "shortcut stole minus");

  assert(!(await page.$("#fab")), "FAB still present");
  assert(!(await page.$("#radial")), "radial menu still present");
  await page.evaluate(() => window.PLC.setEditMode(true));
  const stage = await (await page.$("#stage")).boundingBox();
  await page.mouse.click(stage.x + stage.width - 24, stage.y + 24, { button: "right" });
  await page.waitForFunction(() => document.getElementById("addMenu").classList.contains("open"));
  const beforeCount = await page.evaluate(() => window.PLC.state.rungs.reduce((n, r) => n + r.elements.length, 0));
  await page.click("#addMenu [data-add='NO']");
  const afterCount = await page.evaluate(() => window.PLC.state.rungs.reduce((n, r) => n + r.elements.length, 0));
  assert(afterCount === beforeCount + 1, "add menu did not insert");

  await page.evaluate(() => window.PLC.loadTemplate(16));
  await page.evaluate(() => {
    document.getElementById("controlsDock").classList.add("open");
    document.getElementById("controlsDock").classList.remove("collapsed");
    document.getElementById("varsPanel").classList.add("open");
  });
  await page.evaluate(() => {
    const card = document.querySelector('.tag-card[data-tag="A"]');
    if (card && card.classList.contains("collapsed")) card.querySelector(".tag-expand").click();
  });
  const intBox = await page.evaluate(() => {
    const card = document.querySelector('.tag-card[data-tag="A"]');
    const inp = card.querySelector('input[type="number"]');
    inp.scrollIntoView({ block: "center", inline: "nearest" });
    const r = inp.getBoundingClientRect();
    return { x: r.left + 8, y: r.top + r.height / 2 };
  });
  await page.mouse.click(intBox.x, intBox.y, { clickCount: 3 });
  await page.keyboard.type("42");
  await page.keyboard.press("Enter");
  assert(await page.evaluate(() => window.PLC.getTag("A")) === 42, "INT edit failed");

  await boot(page, 412, 915, true);
  await page.evaluate(() => window.PLC.setEditMode(true));
  assert(await page.$eval("#palettePanel", (el) => !el.classList.contains("open")), "phone palette should start collapsed");
  assert(await page.$eval("#plantTitle", (el) => el.textContent) === "תצוגת מכונה", "machine view title");
  await page.click("#btnPalette");
  await new Promise((r) => setTimeout(r, 280));
  assert(await page.$eval("#palettePanel", (el) => el.classList.contains("open")), "palette did not open");
  const pal = await page.$(".pal-item");
  const slot = await page.$("#world .slot");
  const pb = await pal.boundingBox();
  const sb = await slot.boundingBox();
  assert(pb && sb, "drag targets missing");
  await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
  await page.mouse.down();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2, { steps: 8 });
  await page.mouse.up();
  assert(await page.$eval("#palettePanel", (el) => !el.classList.contains("open")), "palette should close after drop");
  await page.evaluate(() => window.PLC.setLang("he"));
  assert(await page.$eval("#plantTitle", (el) => el.textContent) === "תצוגת מכונה", "hebrew machine view");
  await page.click("#btnMenu");
  await page.click("#btnHelp");
  const helpHe = await page.$eval("#modal", (el) => el.innerText);
  assert(helpHe.includes("תצוגת מכונה") || helpHe.includes("התקנים"), "hebrew machine help missing");
  await page.click("#modalClose");

  const help = helpHe;
  assert(help.includes("תצוגת מכונה") || help.includes("Machine view"), "help missing machine view");
  assert(!/FAB|instruction wheel|גלגל הפקודות|כפתור צף/i.test(help), "help still mentions the wheel menu");

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("ALL_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
