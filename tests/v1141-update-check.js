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
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC && document.getElementById("appVersion"));
}

async function waitToast(page, needle) {
  await page.waitForFunction((text) => {
    const box = document.getElementById("updateToast");
    return box && !box.hidden && document.getElementById("updateToastText").textContent.includes(text);
  }, { timeout: 8000 }, needle);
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
  await page.setViewport({ width: 1024, height: 768 });
  await boot(page);

  const badge = await page.evaluate(() => {
    const el = document.getElementById("appVersion");
    return {
      tag: el.tagName,
      type: el.getAttribute("type"),
      text: el.textContent,
      label: el.getAttribute("aria-label"),
      title: el.getAttribute("title")
    };
  });
  assert(badge.tag === "BUTTON" && badge.type === "button", "version badge is a button " + JSON.stringify(badge));
  assert(badge.text === "v1.14.11", "badge shows v1.14.11");
  assert(badge.label === "בדוק עדכונים" && badge.title === "בדוק עדכונים", "Hebrew update label");

  const checkingHe = await page.evaluate(() => {
    document.getElementById("appVersion").click();
    return document.getElementById("updateToastText").textContent;
  });
  assert(checkingHe.includes("בודק עדכונים"), "Hebrew checking status, got " + checkingHe);
  await waitToast(page, "מעודכן לגרסה האחרונה (v1.14.11)");
  assert(await page.$eval("#btnUpdateNow", (el) => el.hidden), "up to date hides Update now");

  await page.evaluate(() => window.PLC.setLang("en"));
  const enLabel = await page.$eval("#appVersion", (el) => el.getAttribute("aria-label"));
  assert(enLabel === "Check for updates", "English update label");
  const checkingEn = await page.evaluate(() => {
    document.getElementById("appVersion").click();
    return document.getElementById("updateToastText").textContent;
  });
  assert(checkingEn.includes("Checking for updates"), "English checking status, got " + checkingEn);
  await waitToast(page, "Up to date (v1.14.11)");

  await page.evaluate(() => {
    const orig = window.fetch.bind(window);
    window.fetch = (url, opts) => {
      if (String(url).includes("_vcheck=")) {
        return Promise.resolve(new Response('const APP_VERSION = "v9.9.9";', { status: 200, headers: { "Content-Type": "text/html" } }));
      }
      return orig(url, opts);
    };
  });
  await page.click("#appVersion");
  await waitToast(page, "New version available (v9.9.9)!");
  const updateBtn = await page.evaluate(() => {
    const btn = document.getElementById("btnUpdateNow");
    return { hidden: btn.hidden, text: btn.textContent, h: btn.getBoundingClientRect().height };
  });
  assert(!updateBtn.hidden && updateBtn.text === "Update now" && updateBtn.h >= 44, "English Update now button " + JSON.stringify(updateBtn));

  await page.evaluate(() => window.PLC.setLang("he"));
  await page.click("#appVersion");
  await waitToast(page, "גרסה חדשה זמינה (v9.9.9)!");
  assert(await page.$eval("#btnUpdateNow", (el) => el.textContent) === "עדכן עכשיו", "Hebrew Update now");

  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
  });
  await page.click("#appVersion");
  await waitToast(page, "אין חיבור לאינטרנט — לא ניתן לבדוק עדכונים");
  await page.evaluate(() => window.PLC.setLang("en"));
  await page.click("#appVersion");
  await waitToast(page, "Offline — cannot check for updates");

  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    window.fetch = () => Promise.reject(new Error("network down"));
  });
  await page.click("#appVersion");
  await waitToast(page, "Offline — cannot check for updates");

  const sw = require("fs").readFileSync(require("path").join(__dirname, "..", "sw.js"), "utf8");
  assert(sw.includes('plco-v1.14.11') && sw.includes("SKIP_WAITING"), "service worker version and skip waiting");

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1141_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
