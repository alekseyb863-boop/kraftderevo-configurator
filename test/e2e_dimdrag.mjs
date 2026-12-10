// Выносные линейного размера после перетаскивания сохраняют направление (H031, 450×1050, изометрия).
//   node test/e2e_dimdrag.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
import { chromium } from "playwright";
const ROOT = new URL("..", import.meta.url).pathname, PORT = 4186, URL_ = `http://localhost:${PORT}/`;
const srv = spawn("node", ["node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort"], { cwd: ROOT, stdio: "pipe" });
let err = "";
srv.stderr.on("data", (d) => { err += d; });
await new Promise((res, rej) => { srv.stdout.on("data", (d) => /localhost/.test(String(d)) && res()); setTimeout(() => rej(new Error("preview не стартовал " + err)), 20000); });
const browser = await chromium.launch({ executablePath: fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined, args: ["--no-sandbox"] });
const fails = [], ok = (c, m) => { console.log(c ? "PASS" : "FAIL", m); if (!c) fails.push(m); };
const ang = (u, v) => Math.acos(Math.min(1, Math.max(-1, u[0] * v[0] + u[1] * v[1]))) * 180 / Math.PI;
const unit = (dx, dy) => { const L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await page.goto(URL_ + "#H031");
  await page.evaluate(() => { localStorage.setItem("kraftderevo.dimOffsets", JSON.stringify({ H031: { 0: { perp: 80 } } })); localStorage.removeItem("kraftderevo.dimOffsets.v2"); });
  await page.reload();
  await page.waitForFunction(() => window.__configurator?.last?.article === "H031" && document.querySelectorAll("g.dim-linear").length >= 2, null, { timeout: 120000 });
  ok(!await page.evaluate(() => document.querySelector("g.dim[data-moved]")), "старые смещения v1 (perp) не применяются");
  for (const text of ["450 мм", "1050 мм"]) {
    const before = await page.evaluate((text) => {
      const lab = document.querySelector(`g.dim-label[data-text="${text}"]`);
      const g = document.getElementById(lab.dataset.dim);
      const a = g.dataset.a.split(",").map(Number), b = g.dataset.b.split(",").map(Number);
      const exts = g.dataset.ext.split(";").map((seg) => {
        const n = seg.split(",").map(Number), tip = n[3] === 0 ? a : b;
        return { x: n[0], y: n[1], tip, dir: null };
      });
      for (const e of exts) { const dx = e.tip[0] - e.x, dy = e.tip[1] - e.y, L = Math.hypot(dx, dy) || 1; e.dir = [dx / L, dy / L]; }
      const svg = g.ownerSVGElement, spots = [];
      for (const e of exts) for (const t of [0.2, 0.5, 0.8]) spots.push([e.x + (e.tip[0] - e.x) * t, e.y + (e.tip[1] - e.y) * t]);
      for (const t of [0.08, 0.92]) spots.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      let x = 0, y = 0, found = false;
      for (const [px, py] of spots) {
        const p = svg.createSVGPoint(); p.x = px; p.y = py;
        const s = p.matrixTransform(svg.getScreenCTM());
        const n = document.elementFromPoint(s.x, s.y);
        if (n && n.closest("g.dim")?.id === g.id && !n.closest(".dim-label")) { x = s.x; y = s.y; found = true; break; }
      }
      const ldx = b[0] - a[0], ldy = b[1] - a[1], lL = Math.hypot(ldx, ldy) || 1, line = [ldx / lL, ldy / lL];
      return { id: g.id, x, y, found, dirs: exts.map((e) => e.dir), line, ex: +g.dataset.ex, ey: +g.dataset.ey };
    }, text);
    const n = [-before.line[1], before.line[0]], e = unit(before.ex, before.ey), tilt = Math.min(ang(n, e), 180 - ang(n, e));
    ok(tilt > 5, `${text}: выносная не перпендикулярна размерной линии на экране (угол с нормалью ${tilt.toFixed(1)}°)`);
    await page.mouse.move(before.x, before.y);
    await page.mouse.down();
    await page.mouse.move(before.x, before.y + 50, { steps: 6 });
    await page.mouse.up();
    const after = await page.evaluate((id) => {
      const g = document.getElementById(id);
      const lines = [...g.querySelectorAll(":scope > .dim-live > line")];
      const dirs = lines.slice(0, -1).map((l) => {
        const dx = +l.getAttribute("x2") - +l.getAttribute("x1"), dy = +l.getAttribute("y2") - +l.getAttribute("y1"), L = Math.hypot(dx, dy) || 1;
        return [dx / L, dy / L];
      });
      const shaft = lines[lines.length - 1];
      let shaftDir = null;
      if (shaft) {
        const sdx = +shaft.getAttribute("x2") - +shaft.getAttribute("x1"), sdy = +shaft.getAttribute("y2") - +shaft.getAttribute("y1"), sL = Math.hypot(sdx, sdy) || 1;
        shaftDir = [sdx / sL, sdy / sL];
      }
      return { moved: g.dataset.moved || "", n: lines.length, dirs, shaft: shaftDir, store: localStorage.getItem("kraftderevo.dimOffsets.v2"), v1: localStorage.getItem("kraftderevo.dimOffsets") };
    }, before.id);
    ok(before.found && after.moved === "line" && after.dirs.length === before.dirs.length, `${text}: размер сдвинут, выносных ${after.dirs.length}`);
    if (after.dirs.length === before.dirs.length) after.dirs.forEach((d, i) => ok(ang(before.dirs[i], d) < 0.5, `${text}: выносная ${i} — угол ${ang(before.dirs[i], d).toFixed(3)}°`));
    if (after.shaft) ok(ang(before.line, after.shaft) < 0.5, `${text}: размерная линия параллельна себе (${ang(before.line, after.shaft).toFixed(3)}°)`);
    const saved = JSON.parse(after.store || "{}");
    ok(saved.H031 && Object.values(saved.H031).some((v) => typeof v.off === "number") && !("perp" in (Object.values(saved.H031)[0] || {})) && after.v1 == null, `${text}: смещение — скаляр off в kraftderevo.dimOffsets.v2`);
  }
  ok(errs.length === 0, "нет ошибок в консоли" + (errs.length ? ": " + errs.slice(0, 2).join(" | ") : ""));
} finally { await browser.close(); srv.kill(); }
if (fails.length) { console.error("ПРОВАЛЕНО:", fails); process.exit(1); }
console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
