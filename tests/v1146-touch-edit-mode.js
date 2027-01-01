const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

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

async function elemCenter(page, needle) {
  return page.evaluate((text) => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes(text));
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + Math.min(18, r.height / 3), id: node.dataset.el };
  }, needle);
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
  await page.setViewport({ width: 1024, height: 768 });
  await boot(page);

  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.16.1", "version");
  assert(await page.evaluate(() => window.PLC.state.editMode === false), "edit mode defaults off");
  assert(await page.$eval("#btnEditMode", (el) => el.textContent.trim()) === "עריכה", "Hebrew edit label");
  assert(await page.$eval("#btnPalette", (el) => getComputedStyle(el).display !== "none"), "palette tab stays available while edit is off");
  assert(await page.$eval("#palettePanel", (el) => !el.classList.contains("open")), "palette starts hidden on a non-empty circuit");
  assert(await page.$eval("#btnAddRung", (el) => getComputedStyle(el).display === "none"), "add rung hidden while edit is off");

  await page.evaluate(() => window.PLC.loadTemplate(2));
  await new Promise((r) => setTimeout(r, 200));

  const start = await elemCenter(page, "Start");
  const startPill = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start"));
    const pill = node && node.querySelector(".state-pill");
    const r = pill.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  assert(start, "Start contact is visible");
  assert(await page.evaluate(() => window.PLC.getTag("Start")) === false, "Start begins OFF");
  await page.mouse.click(startPill.x, startPill.y);
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.evaluate(() => window.PLC.getTag("Start")) === true, "quick tap turns Start ON");
  const focusedAfterTap = await page.evaluate(() => {
    const active = document.activeElement;
    return !!(active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA"));
  });
  assert(!focusedAfterTap, "quick tap does not focus an input");
  await page.mouse.click(startPill.x, startPill.y);
  await new Promise((r) => setTimeout(r, 80));
  assert(await page.evaluate(() => window.PLC.getTag("Start")) === false, "second quick tap turns Start OFF");

  const startLong = await elemCenter(page, "Start");
  await page.mouse.move(startLong.x, startLong.y);
  await page.mouse.down();
  await new Promise((r) => setTimeout(r, 500));
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 80));
  const longPress = await page.evaluate(() => {
    const menu = document.getElementById("elemMenu");
    const active = document.activeElement;
    return {
      open: menu && !menu.hidden,
      force: !!(menu && menu.querySelector("#compForceOn")),
      edit: !!(menu && menu.querySelector("#compEdit")),
      del: !!(menu && menu.querySelector("#elemDel")),
      start: window.PLC.getTag("Start"),
      focusedInput: !!(active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA"))
    };
  });
  assert(longPress.open && longPress.force, "long press opens the component menu");
  assert(!longPress.edit && !longPress.del, "edit and delete stay hidden while edit mode is off");
  assert(longPress.start === false, "long press does not toggle the variable");
  assert(!longPress.focusedInput, "long press does not focus an input");
  await page.screenshot({ path: ART + "/plco_v1146_longpress_menu_1024x768.png" });
  await page.click("#elemCancel");

  const panel = await page.evaluate(() => ({
    tools: document.querySelectorAll(".rung-tools, .rung-move, .del-rung").length,
    buttons: [...document.querySelectorAll("#world .rung button")].map((b) => b.className + ":" + b.textContent)
  }));
  assert(panel.tools === 0, "floating rung action panel is gone " + JSON.stringify(panel));

  const beforeDrag = await page.evaluate(() => window.PLC.state.rungs[0].elements.map((e) => e.type + ":" + (e.tag || "")).join("|"));
  const motor = await elemCenter(page, "Motor");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(motor.x, motor.y, { steps: 8 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 80));
  const afterBlockedDrag = await page.evaluate(() => window.PLC.state.rungs[0].elements.map((e) => e.type + ":" + (e.tag || "")).join("|"));
  assert(afterBlockedDrag === beforeDrag, "dragging a component is blocked while edit mode is off");

  const countBefore = await page.evaluate(() => window.PLC.state.rungs.reduce((n, r) => n + r.elements.length, 0));
  await page.evaluate(() => {
    window.PLC.state.selected = { id: window.PLC.state.rungs[0].elements[0].id };
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
  });
  const countAfterDeleteKey = await page.evaluate(() => window.PLC.state.rungs.reduce((n, r) => n + r.elements.length, 0));
  assert(countAfterDeleteKey === countBefore, "Delete is blocked while edit mode is off");

  await page.click("#btnEditMode");
  await new Promise((r) => setTimeout(r, 120));
  assert(await page.evaluate(() => window.PLC.state.editMode === true), "Edit button turns edit mode on");
  assert(await page.$eval("#editBadge", (el) => !el.hidden), "edit badge is visible");
  const desktopEdit = await page.evaluate(() => document.body.classList.contains("desktop-layout"));
  if (desktopEdit) {
    await page.click("#btnPalette");
    await new Promise((r) => setTimeout(r, 80));
    assert(await page.$eval("#btnPaletteToggle", (el) => el.getBoundingClientRect().width > 0), "desktop palette header appears when the palette is open");
    assert(await page.$eval("#btnPaletteAddRung", (el) => el.getBoundingClientRect().width > 0), "desktop add rung appears in the palette");
    await page.click("#btnPaletteAddRung");
  } else {
    assert(await page.$eval("#btnPalette", (el) => getComputedStyle(el).display !== "none"), "palette button appears in edit mode");
    assert(await page.$eval("#btnAddRung", (el) => getComputedStyle(el).display !== "none"), "add rung appears in edit mode");
    await page.click("#btnAddRung");
  }
  const rungsAfterAdd = await page.evaluate(() => window.PLC.state.rungs.length);
  assert(rungsAfterAdd === 2, "add rung works in edit mode");

  await page.evaluate(() => window.PLC.loadTemplate(2));
  await page.evaluate(() => window.PLC.setEditMode(true));
  await new Promise((r) => setTimeout(r, 200));
  const stopEdit = await elemCenter(page, "Stop");
  await page.mouse.click(stopEdit.x, stopEdit.y, { button: "right" });
  await page.waitForFunction(() => !document.getElementById("elemMenu").hidden);
  assert(await page.$("#elemDel"), "delete appears in the component menu during edit mode");
  const elemsBeforeDel = await page.evaluate(() => window.PLC.state.rungs[0].elements.length);
  await page.click("#elemDel");
  await new Promise((r) => setTimeout(r, 80));
  const elemsAfterDel = await page.evaluate(() => window.PLC.state.rungs[0].elements.length);
  assert(elemsAfterDel === elemsBeforeDel - 1, "delete works in edit mode");

  await page.evaluate(() => window.PLC.loadTemplate(16));
  await page.evaluate(() => window.PLC.setEditMode(true));
  await new Promise((r) => setTimeout(r, 250));
  const dragInfo = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll("#world .elem")];
    const first = nodes[0];
    const slots = [...document.querySelectorAll("#world .slot")];
    const lastSlot = slots[slots.length - 1];
    const a = first.getBoundingClientRect();
    const b = lastSlot.getBoundingClientRect();
    return {
      from: { x: a.left + a.width / 2, y: a.top + a.height / 2 },
      to: { x: b.left + b.width / 2, y: b.top + b.height / 2 },
      order: window.PLC.state.rungs[0].elements.map((e) => e.type).join("|")
    };
  });
  await page.mouse.move(dragInfo.from.x, dragInfo.from.y);
  await page.mouse.down();
  await page.mouse.move(dragInfo.to.x, dragInfo.to.y, { steps: 10 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 120));
  const orderAfter = await page.evaluate(() => window.PLC.state.rungs[0].elements.map((e) => e.type).join("|"));
  assert(orderAfter !== dragInfo.order, "dragging a component works in edit mode, still " + orderAfter);

  await page.evaluate(() => {
    window.PLC.setTheme("bw");
    window.PLC.setEditMode(true);
  });
  const bw = await page.evaluate(() => {
    const stage = getComputedStyle(document.getElementById("stage"));
    const badge = getComputedStyle(document.getElementById("editBadge"));
    return { outline: stage.outlineColor, badge: badge.color, border: badge.borderTopColor };
  });
  assert(bw.outline === "rgb(255, 255, 255)", "B&W edit outline stays white, got " + bw.outline);
  assert(bw.badge === "rgb(255, 255, 255)" && bw.border === "rgb(255, 255, 255)", "B&W edit badge stays white " + JSON.stringify(bw));
  await page.screenshot({ path: ART + "/plco_v1146_edit_mode_bw_1024x768.png" });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1146_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
