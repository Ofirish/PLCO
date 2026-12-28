const puppeteer = require("/tmp/plco-test/node_modules/puppeteer-core");
const fs = require("fs");

const BASE = process.env.PLCO_URL || "http://127.0.0.1:8080/index.html";
const ART = "/opt/cursor/artifacts";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function isBlue(rgb) {
  const m = String(rgb || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return false;
  const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
  return b > r + 30 && b > g + 20 && b > 80;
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
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("plco.helpHintSeen", "1");
    localStorage.setItem("plco.tutorialDone", "1");
    localStorage.setItem("plco.menuExplain", "0");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.PLC && document.getElementById("appVersion"));

  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.14.11", "version");
  const html = fs.readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
  assert(!html.includes("outline: 4px solid #7ec8ff") && !html.includes("@keyframes hint"), "idle-hint blue frame CSS is gone");

  await page.evaluate(() => {
    window.PLC.setTheme("bw");
    window.PLC.loadTemplate(2);
    document.getElementById("controlsDock").classList.add("open");
    document.getElementById("controlsDock").classList.remove("collapsed");
    document.getElementById("varsPanel").classList.add("open");
  });
  await new Promise((r) => setTimeout(r, 4200));
  const idle = await page.evaluate(() => {
    const blink = [...document.querySelectorAll(".hint-blink")];
    const cards = [...document.querySelectorAll(".tag-card")].map((card) => {
      const cs = getComputedStyle(card);
      const btn = card.querySelector("button, .switch, .pbtn");
      const bs = btn ? getComputedStyle(btn) : null;
      return {
        tag: card.dataset.tag,
        outline: cs.outlineColor,
        shadow: cs.boxShadow,
        btnOutline: bs ? bs.outlineColor : "",
        btnShadow: bs ? bs.boxShadow : ""
      };
    });
    return { blink: blink.length, cards };
  });
  assert(idle.blink === 0, "idle hint frame did not activate, found " + idle.blink);
  idle.cards.forEach((card) => {
    assert(!isBlue(card.outline) && !isBlue(card.btnOutline), "no blue idle frame on " + card.tag + " " + JSON.stringify(card));
  });

  const start = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start"));
    const r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(start.x, start.y);
  await new Promise((r) => setTimeout(r, 80));
  const tapped = await page.evaluate(() => {
    const node = document.querySelector("#world .elem.selected") || [...document.querySelectorAll("#world .elem")].find((n) => n.innerText.includes("Start"));
    const cs = getComputedStyle(node);
    return { outline: cs.outlineColor, shadow: cs.boxShadow, blink: document.querySelectorAll(".hint-blink").length };
  });
  assert(tapped.blink === 0, "tap does not create an idle-hint frame");
  assert(!isBlue(tapped.outline), "tap selection is not a blue frame, got " + tapped.outline);
  await page.screenshot({ path: ART + "/plco_v1147_no_idle_hint_1024x768.png" });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V1147_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
