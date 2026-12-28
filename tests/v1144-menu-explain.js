const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");
const path = require("path");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function fresh(page) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("plco.helpHintSeen", "1");
    localStorage.setItem("plco.tutorialDone", "1");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC && document.getElementById("appVersion"));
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
  await fresh(page);

  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.14.11", "version");
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert(!html.includes("כפיות") && !html.includes("אטימות"), "Hebrew spoons/opacity mistranslations are gone");
  assert(html.includes("אילוצים") && html.includes("החזקה עצמית"), "Hebrew PLC force and seal-in terms are present");
  const toggleHe = await page.$eval("#btnExplainToggle", (el) => el.textContent);
  assert(toggleHe.includes("פעיל"), "default explain setting is ON in Hebrew, got " + toggleHe);

  await page.click("#btnMenu");
  await page.click("#btnTiming");
  const heModal = await page.evaluate(() => ({
    open: !document.getElementById("menuExplainBack").hidden,
    title: document.getElementById("menuExplainTitle").textContent,
    he: document.getElementById("menuExplainPrimary").textContent,
    en: document.getElementById("menuExplainSecondary").textContent,
    primaryDir: document.getElementById("menuExplainPrimary").getAttribute("dir"),
    secondaryDir: document.getElementById("menuExplainSecondary").getAttribute("dir"),
    run: document.getElementById("menuExplainRun").textContent,
    cancel: document.getElementById("menuExplainCancel").textContent,
    runH: document.getElementById("menuExplainRun").getBoundingClientRect().height,
    timingOpen: !document.getElementById("timingBack").hidden
  }));
  assert(heModal.open, "menu explanation modal opens");
  assert(heModal.he.length > 20 && /[\u0590-\u05FF]/.test(heModal.he), "Hebrew explanation is present");
  assert(heModal.en.length > 20, "English explanation is also shown");
  assert(heModal.primaryDir === "rtl" && heModal.secondaryDir === "ltr", "Hebrew modal keeps English secondary line LTR");
  assert(!/^\./.test(heModal.en.trim()), "English secondary line does not start with a jumped period");
  assert(heModal.run === "הפעל" && heModal.cancel === "ביטול", "Hebrew execute and cancel");
  assert(heModal.runH >= 44, "Execute button is at least 44px");
  assert(!heModal.timingOpen, "timing does not open before Execute");
  await page.screenshot({ path: ART + "/plco_v1144_menu_explain_he_1024x768.png" });

  await page.click("#menuExplainCancel");
  const afterCancel = await page.evaluate(() => ({
    modal: !document.getElementById("menuExplainBack").hidden,
    timing: !document.getElementById("timingBack").hidden
  }));
  assert(!afterCancel.modal && !afterCancel.timing, "Cancel closes the modal without running the action");

  await page.click("#btnMenu");
  await page.click("#btnPlantToggle");
  await page.click("#menuExplainRun");
  await new Promise((r) => setTimeout(r, 150));
  assert(await page.evaluate(() => window.PLC.state.plantOpen), "Execute opens Machine view");
  await page.evaluate(() => { window.PLC.state.plantOpen = false; window.PLC.state && null; });
  await page.evaluate(() => {
    window.PLC.state.plantOpen = false;
    document.getElementById("plantPanel").classList.remove("open");
  });

  await page.evaluate(() => window.PLC.setLang("en"));
  await page.click("#btnMenu");
  await page.click("#btnTiming");
  const enModal = await page.evaluate(() => ({
    text: document.getElementById("menuExplainPrimary").textContent,
    secondary: document.getElementById("menuExplainSecondary").textContent,
    primaryDir: document.getElementById("menuExplainPrimary").getAttribute("dir"),
    secondaryDir: document.getElementById("menuExplainSecondary").getAttribute("dir"),
    run: document.getElementById("menuExplainRun").textContent,
    cancel: document.getElementById("menuExplainCancel").textContent,
    timing: !document.getElementById("timingBack").hidden
  }));
  assert(/[A-Za-z]/.test(enModal.text) && enModal.text.length > 20, "English explanation");
  assert(enModal.primaryDir === "ltr" && enModal.secondaryDir === "rtl", "English modal keeps Hebrew secondary line RTL");
  assert(/[\u0590-\u05FF]/.test(enModal.secondary), "Hebrew explanation is also shown in English UI");
  assert(enModal.run === "Execute" && enModal.cancel === "Cancel", "English buttons");
  assert(!enModal.timing, "English preview does not run yet");
  await page.screenshot({ path: ART + "/plco_v1144_menu_explain_en_1024x768.png" });
  await page.click("#menuExplainRun");
  await new Promise((r) => setTimeout(r, 150));
  assert(await page.$eval("#timingBack", (el) => !el.hidden), "Execute opens the timing diagram");
  await page.click("#timingClose");

  await page.click("#btnMenu");
  await page.click("#btnExplainToggle");
  const offLabel = await page.$eval("#btnExplainToggle", (el) => el.textContent);
  assert(/OFF|כבוי/.test(offLabel), "settings toggle turns explanations off immediately, got " + offLabel);
  assert(await page.$eval("#menuExplainBack", (el) => el.hidden), "settings toggle does not open its own explanation");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC);
  const persisted = await page.evaluate(() => localStorage.getItem("plco.menuExplain"));
  assert(persisted === "0", "OFF setting persists across reload");

  await page.evaluate(() => {
    window.PLC.setLang("en");
    document.getElementById("btnMenu").click();
    document.getElementById("btnTiming").click();
  });
  await new Promise((r) => setTimeout(r, 150));
  const direct = await page.evaluate(() => ({
    modal: !document.getElementById("menuExplainBack").hidden,
    timing: !document.getElementById("timingBack").hidden
  }));
  assert(!direct.modal && direct.timing, "with explanations OFF, the menu item runs immediately");

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1144_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
