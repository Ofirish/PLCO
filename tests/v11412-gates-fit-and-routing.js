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

function inspectGates() {
  const fails = [];
  const svgs = [...document.querySelectorAll(".gate-svg")];
  if (!svgs.length) fails.push("no gate svg");
  svgs.forEach((svg, svgIdx) => {
    const segs = [];
    const addSeg = (x1, y1, x2, y2, src) => {
      if (Math.hypot(x2 - x1, y2 - y1) < 0.8) return;
      segs.push({ x1, y1, x2, y2, src });
    };
    svg.querySelectorAll("line.gate-wire").forEach((line, i) => {
      addSeg(line.x1.baseVal.value, line.y1.baseVal.value, line.x2.baseVal.value, line.y2.baseVal.value, "line" + i);
    });
    svg.querySelectorAll("path.gate-wire").forEach((path, i) => {
      const d = path.getAttribute("d") || "";
      const tokens = d.replace(/,/g, " ").trim().split(/\s+/);
      let x = 0, y = 0, k = 0;
      while (k < tokens.length) {
        const cmd = tokens[k++];
        if (cmd === "M" || cmd === "L") {
          const nx = Number(tokens[k++]), ny = Number(tokens[k++]);
          if (cmd === "L") addSeg(x, y, nx, ny, "path" + i);
          x = nx; y = ny;
        } else if (cmd === "H") {
          const nx = Number(tokens[k++]);
          addSeg(x, y, nx, y, "path" + i);
          x = nx;
        } else if (cmd === "V") {
          const ny = Number(tokens[k++]);
          addSeg(x, y, x, ny, "path" + i);
          y = ny;
        } else if (!Number.isNaN(Number(cmd))) {
          k -= 1;
          const nx = Number(tokens[k++]), ny = Number(tokens[k++]);
          addSeg(x, y, nx, ny, "path" + i);
          x = nx; y = ny;
        }
      }
    });
    const overlapLen = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        const a = segs[i], b = segs[j];
        const aH = Math.abs(a.y1 - a.y2) < 0.7;
        const aV = Math.abs(a.x1 - a.x2) < 0.7;
        const bH = Math.abs(b.y1 - b.y2) < 0.7;
        const bV = Math.abs(b.x1 - b.x2) < 0.7;
        if (aH && bH && Math.abs(a.y1 - b.y1) < 1.2) {
          const o = overlapLen(Math.min(a.x1, a.x2), Math.max(a.x1, a.x2), Math.min(b.x1, b.x2), Math.max(b.x1, b.x2));
          if (o > 2.5) fails.push("svg" + svgIdx + " horizontal overlap " + a.src + "/" + b.src + " y=" + a.y1 + " len=" + o.toFixed(1));
        }
        if (aV && bV && Math.abs(a.x1 - b.x1) < 1.2) {
          const o = overlapLen(Math.min(a.y1, a.y2), Math.max(a.y1, a.y2), Math.min(b.y1, b.y2), Math.max(b.y1, b.y2));
          if (o > 2.5) fails.push("svg" + svgIdx + " vertical overlap " + a.src + "/" + b.src + " x=" + a.x1 + " len=" + o.toFixed(1));
        }
      }
    }
    const bodies = [...svg.querySelectorAll(".gate-body")].map((el) => {
      const b = el.getBBox();
      return { x: b.x + 3, y: b.y + 3, r: b.x + b.width - 3, btm: b.y + b.height - 3 };
    }).filter((b) => b.r > b.x && b.btm > b.y);
    const hitsBox = (seg, box) => {
      const minX = Math.min(seg.x1, seg.x2), maxX = Math.max(seg.x1, seg.x2);
      const minY = Math.min(seg.y1, seg.y2), maxY = Math.max(seg.y1, seg.y2);
      if (Math.abs(seg.y1 - seg.y2) < 0.7) {
        return seg.y1 > box.y && seg.y1 < box.btm && maxX > box.x && minX < box.r;
      }
      if (Math.abs(seg.x1 - seg.x2) < 0.7) {
        return seg.x1 > box.x && seg.x1 < box.r && maxY > box.y && minY < box.btm;
      }
      return false;
    };
    segs.forEach((seg) => {
      bodies.forEach((box, bi) => {
        if (hitsBox(seg, box)) fails.push("svg" + svgIdx + " wire " + seg.src + " crosses gate body " + bi);
      });
    });
    const feedback = [...svg.querySelectorAll(".gate-feedback")];
    feedback.forEach((p) => {
      if ((p.getAttribute("fill") || "none") !== "none" && getComputedStyle(p).fill !== "none") {
        fails.push("feedback wire fill is not none");
      }
    });
  });
  return fails;
}

async function fittedState(page) {
  return page.evaluate(() => {
    const fit = document.getElementById("btnGatesFit");
    const vp = document.querySelector(".gate-viewport");
    const svg = document.querySelector(".gate-svg");
    if (!fit || !vp || !svg) return { missing: true };
    const vr = vp.getBoundingClientRect();
    const sr = svg.getBoundingClientRect();
    return {
      fitText: fit.textContent.trim(),
      fitVisible: fit.getClientRects().length > 0 && getComputedStyle(fit).display !== "none",
      zoomIn: !!document.getElementById("btnGatesZoomIn"),
      zoomOut: !!document.getElementById("btnGatesZoomOut"),
      inside: sr.left >= vr.left - 2 && sr.top >= vr.top - 2 && sr.right <= vr.right + 2 && sr.bottom <= vr.bottom + 2,
      cx: Math.abs((sr.left + sr.right) / 2 - (vr.left + vr.right) / 2),
      cy: Math.abs((sr.top + sr.bottom) / 2 - (vr.top + vr.bottom) / 2),
      fillW: sr.width / Math.max(1, vr.width),
      fillH: sr.height / Math.max(1, vr.height),
      svgW: sr.width,
      svgH: sr.height,
      vpW: vr.width,
      vpH: vr.height
    };
  });
}

async function openGates(page, style) {
  await page.evaluate((gateStyle) => {
    window.PLC.state.gateStyle = gateStyle;
    window.PLC.openStudy("gates");
  }, style);
  await new Promise((r) => setTimeout(r, 380));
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
  await page.setViewport({ width: 1024, height: 768, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await boot(page);
  assert(await page.$eval("#appVersion", (el) => el.textContent) === "v1.15.12", "version");

  await page.evaluate(() => {
    window.PLC.setLang("he");
    window.PLC.setTheme("bw");
    window.PLC.restoreSnapshot({
      version: 1,
      tags: [
        { name: "I1", type: "BOOL" }, { name: "I2", type: "BOOL" }, { name: "I3", type: "BOOL" },
        { name: "Q1", type: "BOOL", control: "lamp", device: "lamp" }
      ],
      rungs: [{ elements: [
        { type: "BRANCH", legs: [
          [{ type: "NO", tag: "I1" }, { type: "NC", tag: "I2" }],
          [{ type: "NO", tag: "I3" }]
        ]},
        { type: "OTE", tag: "Q1" }
      ]}]
    });
  });

  for (const style of ["iec", "ansi"]) {
    await openGates(page, style);
    const fit = await fittedState(page);
    assert(!fit.missing && fit.fitVisible, style + " Fit button visible");
    assert(String(fit.fitText || "").replace(/[\u2066\u2067\u2068\u2069]/g, "") === "התאם למסך", style + " Hebrew Fit label, got " + fit.fitText);
    assert(fit.zoomIn && fit.zoomOut, style + " zoom buttons visible");
    assert(fit.inside, style + " auto-fit keeps diagram inside viewport " + JSON.stringify(fit));
    assert(fit.fillW > 0.35 || fit.fillH > 0.35, style + " auto-fit is not tiny " + JSON.stringify(fit));
    assert(fit.cx < 36 && fit.cy < 36, style + " auto-fit centers diagram " + JSON.stringify(fit));
    const route = await page.evaluate(inspectGates);
    assert(route.length === 0, style + " combo routing: " + route.join(" | "));
    await page.screenshot({ path: ART + "/plco_v11412_combo_" + style + "_1024x768.png" });
  }

  await page.evaluate(() => {
    window.PLC.loadTemplate(5);
    window.PLC.setLang("en");
    window.PLC.setTheme("crt");
  });
  for (const style of ["iec", "ansi"]) {
    await openGates(page, style);
    const fit = await fittedState(page);
    assert(fit.fitText === "Fit", style + " English Fit label, got " + fit.fitText);
    assert(fit.inside && fit.cx < 40 && fit.cy < 40, style + " seal-in auto-fit " + JSON.stringify(fit));
    const route = await page.evaluate(inspectGates);
    assert(route.length === 0, style + " seal-in routing: " + route.join(" | "));
    const fb = await page.evaluate(() => document.querySelectorAll(".gate-feedback").length);
    assert(fb >= 1, style + " seal-in draws a feedback wire");
    await page.screenshot({ path: ART + "/plco_v11412_seal_" + style + "_1024x768.png" });
  }

  await page.evaluate(() => {
    window.PLC.setTheme("neon");
    window.PLC.setLang("he");
    window.PLC.openStudy("gates");
  });
  await new Promise((r) => setTimeout(r, 300));
  await page.click("#btnGatesZoomIn");
  await page.click("#btnGatesZoomIn");
  await new Promise((r) => setTimeout(r, 80));
  const vp = await page.$eval(".gate-viewport", (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(vp.x, vp.y);
  await page.mouse.down();
  await page.mouse.move(vp.x + 90, vp.y + 70);
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 80));
  const moved = await fittedState(page);
  await page.click("#btnGatesFit");
  await new Promise((r) => setTimeout(r, 360));
  const afterFit = await fittedState(page);
  assert(afterFit.inside, "Fit brings the diagram back inside the viewport " + JSON.stringify(afterFit));
  assert(afterFit.cx < 36 && afterFit.cy < 36, "Fit recenters the diagram " + JSON.stringify(afterFit));
  assert(afterFit.fillW > 0.35 || afterFit.fillH > 0.35, "Fit rescales the diagram " + JSON.stringify(afterFit));
  assert(moved.svgW !== afterFit.svgW || moved.cx > afterFit.cx + 4, "Fit changed the zoomed/panned view");
  await page.screenshot({ path: ART + "/plco_v11412_fit_he_neon_1024x768.png" });

  await page.setViewport({ width: 768, height: 1024, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await new Promise((r) => setTimeout(r, 420));
  const resized = await fittedState(page);
  assert(resized.inside && resized.cx < 40 && resized.cy < 40, "resize auto-fits the diagram " + JSON.stringify(resized));
  await page.screenshot({ path: ART + "/plco_v11412_fit_portrait_768x1024.png" });

  if (errors.length) throw new Error(errors.join("\n"));
  console.log("V11412_OK");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
