// Поля карточки чертежа равны с четырёх сторон (мобильный вид ~400px): габарит текста, модели и размеров.
//   node test/e2e_margins.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
import { chromium } from "playwright";

const ROOT = new URL("..", import.meta.url).pathname, PORT = 4194, URL_ = `http://localhost:${PORT}/`;
const srv = spawn("node", ["node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort"], { cwd: ROOT, stdio: "pipe" });
let err = "";
srv.stderr.on("data", (d) => { err += d; });
await new Promise((res, rej) => { srv.stdout.on("data", (d) => /localhost/.test(String(d)) && res()); setTimeout(() => rej(new Error("preview не стартовал " + err)), 20000); });
const browser = await chromium.launch({ executablePath: fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined, args: ["--no-sandbox"] });
const fails = [], ok = (c, m) => { console.log(c ? "PASS" : "FAIL", m); if (!c) fails.push(m); };

const marginsOf = () => ({
  article: window.__configurator?.last?.article,
  texts: [...document.querySelectorAll("#view #info [data-text]")].map((e) => e.dataset.text),
  ...(() => {
    const card = document.querySelector("#view").getBoundingClientRect();
    const svg = document.querySelector("#view svg");
    const svgBox = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity, n = 0;
    for (const el of svg.querySelectorAll("path, polyline, polygon, line, rect, ellipse, circle, text")) {
      if (el.closest("defs, clipPath, .dim-hit")) continue;
      if (el.id === "bg" || (el.parentElement === svg && el.localName === "rect")) continue;
      let hidden = false;
      for (let p = el; p && p !== svg; p = p.parentElement) if (p.style.display === "none") { hidden = true; break; }
      if (hidden) continue;
      const b = el.getBoundingClientRect();
      if (b.width < 0.5 && b.height < 0.5) continue;
      if (b.left < L) L = b.left;
      if (b.top < T) T = b.top;
      if (b.right > R) R = b.right;
      if (b.bottom > B) B = b.bottom;
      n++;
    }
    const m = { left: L - card.left, right: card.right - R, top: T - card.top, bottom: card.bottom - B };
    const vals = [m.left, m.right, m.top, m.bottom];
    return {
      n, m,
      spread: Math.max(...vals) - Math.min(...vals),
      aspect: Math.abs(svgBox.width / svgBox.height - vb.width / vb.height),
      vb: `${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.width.toFixed(1)} ${vb.height.toFixed(1)}`,
      card: [card.width, card.height],
    };
  })(),
});

try {
  const page = await browser.newPage({ viewport: { width: 400, height: 800 } });
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  const waitArt = (id) => page.waitForFunction((a) => window.__configurator?.last?.article === a && document.querySelector("#view svg"), id, { timeout: 120000 });
  const check = async (label) => {
    const r = await page.evaluate(marginsOf);
    const eq = r.spread <= 2 && r.n > 5 && [r.m.left, r.m.right, r.m.top, r.m.bottom].every((v) => v > 0);
    ok(eq && r.aspect < 0.02, `${label}: поля L${r.m.left.toFixed(1)} R${r.m.right.toFixed(1)} T${r.m.top.toFixed(1)} B${r.m.bottom.toFixed(1)} (разброс ${r.spread.toFixed(2)} px, viewBox ${r.vb}, карточка ${r.card.map((n) => n.toFixed(0)).join("×")})`);
    return r;
  };

  await page.goto(URL_ + "#H031");
  await waitArt("H031");
  const h031 = await check("H031 мобильный");
  ok(h031.texts[0] === "Прямоугольная опора" && h031.texts.some((t) => t.startsWith("Профиль 40×20")) && h031.texts.includes("Ширина: 450 мм") && h031.texts.includes("Высота: 1050 мм"), "H031: «Прямоугольная опора», профиль 40×20, 450×1050");

  await page.locator("#view").scrollIntoViewIfNeeded();
  const drag = await page.evaluate(() => {
    const g = document.querySelector("g.dim-linear");
    const svg = g.ownerSVGElement;
    const a = g.dataset.a.split(",").map(Number), b = g.dataset.b.split(",").map(Number);
    const exts = g.dataset.ext.split(";").map((seg) => {
      const n = seg.split(",").map(Number);
      return { x: n[0], y: n[1], tip: n[3] === 0 ? a : b };
    });
    let x = 0, y = 0, found = false;
    for (const e of exts) for (const t of [0.25, 0.5, 0.75]) {
      const p = svg.createSVGPoint();
      p.x = e.x + (e.tip[0] - e.x) * t; p.y = e.y + (e.tip[1] - e.y) * t;
      const s = p.matrixTransform(svg.getScreenCTM());
      const hit = document.elementFromPoint(s.x, s.y);
      if (hit && hit.closest("g.dim")?.id === g.id && !hit.closest(".dim-label")) { x = s.x; y = s.y; found = true; break; }
    }
    const o = svg.createSVGPoint(), d = svg.createSVGPoint();
    d.x = +g.dataset.ex * 220; d.y = +g.dataset.ey * 220;
    const so = o.matrixTransform(svg.getScreenCTM()), sd = d.matrixTransform(svg.getScreenCTM());
    return { id: g.id, found, x, y, x2: x + (sd.x - so.x), y2: y + (sd.y - so.y), vb: svg.getAttribute("viewBox") };
  });
  ok(drag.found, "H031: точка захвата на выносной, не на подписи");
  await page.mouse.move(drag.x, drag.y);
  await page.mouse.down();
  await page.mouse.move(drag.x2, drag.y2, { steps: 8 });
  await page.mouse.up();
  const moved = await page.evaluate((id) => document.getElementById(id)?.dataset.moved || "", drag.id);
  ok(moved === "line", `H031: размер сдвинут за прежний кадр (${moved || "нет"})`);
  const afterDrag = await check("H031 после перетаскивания");
  ok(afterDrag.vb !== drag.vb, "H031: viewBox подогнан на отпускании");

  await page.click("#reset-dims");
  await page.waitForTimeout(100);
  await check("H031 после сброса размеров");

  for (const id of ["0011", "H098"]) {
    await page.click(`#tiles .tile[data-article="${id}"]`);
    await waitArt(id);
    await check(`${id} мобильный`);
  }
  await page.click('.tab[data-tab="tables"]');
  await waitArt("TABLE_H098");
  await check("TABLE_H098 (Столы) мобильный");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('.tab[data-tab="legs"]');
  await waitArt("H098");
  await page.click('#tiles .tile[data-article="H031"]');
  await waitArt("H031");
  await check("H031 десктоп");

  ok(errs.length === 0, "нет ошибок в консоли" + (errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""));
} finally { await browser.close(); srv.kill(); }
if (fails.length) { console.error("ПРОВАЛЕНО:", fails); process.exit(1); }
console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
