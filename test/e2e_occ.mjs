// После перетаскивания «200 мм» (ножка 0106, глубина низа) выносная пересекает нижнюю перемычку,
// но участки за моделью не рисуются — ни на экране, ни в SVG для PNG/PDF.
//   node test/e2e_occ.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
import { chromium } from "playwright";
const ROOT = new URL("..", import.meta.url).pathname, PORT = 4187, URL_ = `http://localhost:${PORT}/`;
const srv = spawn("node", ["node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort"], { cwd: ROOT, stdio: "pipe" });
let err = "";
srv.stderr.on("data", (d) => { err += d; });
await new Promise((res, rej) => { srv.stdout.on("data", (d) => /localhost/.test(String(d)) && res()); setTimeout(() => rej(new Error("preview не стартовал " + err)), 20000); });
const browser = await chromium.launch({ executablePath: fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined, args: ["--no-sandbox"] });
const fails = [], ok = (c, m) => { console.log(c ? "PASS" : "FAIL", m); if (!c) fails.push(m); };
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await page.goto(URL_ + "#0106");
  await page.evaluate(() => localStorage.removeItem("kraftderevo.dimOffsets.v2"));
  await page.reload();
  await page.waitForFunction(() => window.__configurator?.last?.article === "0106" && window.__configurator.occ?.tris?.length > 10 && document.querySelector('g.dim-label[data-text="200 мм"]'), null, { timeout: 120000 });
  const before = await page.evaluate(() => {
    const lab = document.querySelector('g.dim-label[data-text="200 мм"]');
    const g = document.getElementById(lab.dataset.dim);
    const a = g.dataset.a.split(",").map(Number), b = g.dataset.b.split(",").map(Number);
    const ext = g.dataset.ext.split(";").map((seg) => seg.split(",").map(Number)).map((n) => ({ x: n[0], y: n[1], over: n[2], side: n[3] }));
    const e0 = ext[0], tip = e0.side === 0 ? a : b, dx = tip[0] - e0.x, dy = tip[1] - e0.y, L = Math.hypot(dx, dy) || 1;
    const svg = g.ownerSVGElement, spots = [];
    for (const t of [0.35, 0.65]) spots.push([e0.x + dx * t, e0.y + dy * t]);
    for (const t of [0.15, 0.85]) spots.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    let x = 0, y = 0, vx = 0, vy = 0, found = false;
    for (const [px, py] of spots) {
      const p = svg.createSVGPoint(); p.x = px; p.y = py;
      const s = p.matrixTransform(svg.getScreenCTM());
      const n = document.elementFromPoint(s.x, s.y);
      if (n && n.closest("g.dim")?.id === g.id && !n.closest(".dim-label")) { x = s.x; y = s.y; vx = px; vy = py; found = true; break; }
    }
    const dist = L + 70;
    const p2 = svg.createSVGPoint(); p2.x = vx - g.dataset.ex * dist; p2.y = vy - g.dataset.ey * dist;
    const s2 = p2.matrixTransform(svg.getScreenCTM());
    return {
      id: g.id, found, x, y, x2: s2.x, y2: s2.y, clip: !!g.dataset.clip,
      live: !!g.querySelector(":scope > .dim-live line"), geom: g.querySelector(":scope > .dim-geom").style.display,
      tris: window.__configurator.occ.tris.length,
    };
  });
  ok(before.clip && !before.live && before.geom !== "none", `чертёж по умолчанию без перерисовки (граней ${before.tris})`);
  await page.mouse.move(before.x, before.y);
  await page.mouse.down();
  await page.mouse.move(before.x2, before.y2, { steps: 8 });
  await page.mouse.up();
  const after = await page.evaluate((id) => {
    const occ = window.__configurator.occ, g = document.getElementById(id);
    const covered = (p, depth, eps = 1) => {
      for (const T of occ.tris) {
        if (p[0] < T.bb[0] || p[0] > T.bb[2] || p[1] < T.bb[1] || p[1] > T.bb[3]) continue;
        const [a, b, c] = T.p, [da, db, dc] = T.d;
        const lam = (qx, qy, ax, ay, bx, by) => ((bx - ax) * (qy - ay) - (by - ay) * (qx - ax)) / T.det;
        const l0 = lam(p[0], p[1], b[0], b[1], c[0], c[1]), l1 = lam(p[0], p[1], c[0], c[1], a[0], a[1]), l2 = lam(p[0], p[1], a[0], a[1], b[0], b[1]);
        if (l0 < -1e-9 || l1 < -1e-9 || l2 < -1e-9) continue;
        if (l0 * da + l1 * db + l2 * dc > depth + eps) return true;
      }
      return false;
    };
    const toPx = (p) => [(p[0] - occ.x0) * occ.scale, (occ.y1 - p[1]) * occ.scale];
    const mmOf = (px, py) => [occ.x0 + px / occ.scale, occ.y1 - py / occ.scale];
    const [head, extS, lineS] = g.dataset.clip.split("|"), h = head.split(",").map(Number);
    const dS = [h[0], h[1]], dD = h[2];
    const exts = extS.split(";").map((seg) => { const n = seg.split(",").map(Number); return { s: [n[0], n[1]], e: [n[2], n[3]], ds: n[4], de: n[5], gap: n[6] }; });
    const ln = lineS.split(",").map(Number), shaft0 = { s: [ln[0], ln[1]], e: [ln[2], ln[3]], ds: ln[4], de: ln[5] };
    const slide = JSON.parse(localStorage.getItem("kraftderevo.dimOffsets.v2") || "{}")["0106"]?.[g.dataset.i]?.off || 0;
    const shaft = { s: [shaft0.s[0] + slide * dS[0], shaft0.s[1] + slide * dS[1]], e: [shaft0.e[0] + slide * dS[0], shaft0.e[1] + slide * dS[1]], ds: shaft0.ds + slide * dD, de: shaft0.de + slide * dD };
    const segs = [...exts, shaft];
    const depthAt = (px, py) => {
      let best = null;
      for (const rec of segs) {
        const O = toPx(rec.s), E = toPx(rec.e), vx = E[0] - O[0], vy = E[1] - O[1], ld2 = vx * vx + vy * vy || 1;
        const u = ((px - O[0]) * vx + (py - O[1]) * vy) / ld2;
        const qx = O[0] + vx * u, qy = O[1] + vy * u, dist = Math.hypot(px - qx, py - qy);
        if (!best || dist < best.dist) best = { dist, depth: rec.ds + u * (rec.de - rec.ds) };
      }
      return best;
    };
    const a = g.dataset.a.split(",").map(Number), b = g.dataset.b.split(",").map(Number);
    const [ex, ey] = [+g.dataset.ex, +g.dataset.ey];
    let fullCovered = 0, fullN = 0;
    for (const seg of g.dataset.ext.split(";")) {
      const n = seg.split(",").map(Number), tip0 = n[3] === 0 ? a : b;
      const dx = tip0[0] - n[0], dy = tip0[1] - n[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      const grown = slide * ex * ux + slide * ey * uy;
      const end = [n[0] + ux * (L + grown + n[2]), n[1] + uy * (L + grown + n[2])];
      const len = Math.hypot(end[0] - n[0], end[1] - n[1]);
      for (let d = 2; d < len - 2; d += 2) {
        const t = d / len, px = n[0] + (end[0] - n[0]) * t, py = n[1] + (end[1] - n[1]) * t;
        const hit = depthAt(px, py); fullN++;
        if (hit && hit.dist < 1.5 && covered(mmOf(px, py), hit.depth)) fullCovered++;
      }
    }
    const countLines = (root) => {
      let bad = 0, n = 0;
      for (const l of root.querySelectorAll(".dim-live line, .dim-live polyline")) {
        const pts = l.tagName === "line"
          ? [[+l.getAttribute("x1"), +l.getAttribute("y1")], [+l.getAttribute("x2"), +l.getAttribute("y2")]]
          : l.getAttribute("points").trim().split(/\s+/).map((s) => s.split(",").map(Number));
        for (let i = 1; i < pts.length; i++) {
          const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
          for (let d = 1.5; d < len - 1.5; d += 2) {
            const t = d / len, px = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, py = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
            const hit = depthAt(px, py); n++;
            if (hit && hit.dist < 1.5 && covered(mmOf(px, py), hit.depth)) bad++;
          }
        }
      }
      return { bad, n };
    };
    const live = countLines(g);
    const doc = new DOMParser().parseFromString(window.__configurator.drawingSvg, "image/svg+xml");
    const eg = doc.getElementById(id);
    const exp = countLines(eg);
    const svg = g.ownerSVGElement, W = +svg.getAttribute("width"), H = +svg.getAttribute("height");
    const mask = document.createElement("canvas"), ink = document.createElement("canvas");
    mask.width = ink.width = W; mask.height = ink.height = H;
    const mc = mask.getContext("2d"), ic = ink.getContext("2d");
    mc.fillStyle = "#000";
    for (const T of occ.tris) {
      const p = T.p.map(toPx);
      mc.beginPath(); mc.moveTo(p[0][0], p[0][1]); mc.lineTo(p[1][0], p[1][1]); mc.lineTo(p[2][0], p[2][1]); mc.closePath(); mc.fill();
    }
    const sw = parseFloat(getComputedStyle(g.closest("#dimensions")).strokeWidth) || 1.2;
    ic.strokeStyle = "#000"; ic.fillStyle = "#000"; ic.lineWidth = sw; ic.lineCap = "butt";
    for (const l of g.querySelectorAll(":scope > .dim-live line, :scope > .dim-live polyline, :scope > .dim-live polygon")) {
      const pts = l.tagName === "line"
        ? [[+l.getAttribute("x1"), +l.getAttribute("y1")], [+l.getAttribute("x2"), +l.getAttribute("y2")]]
        : l.getAttribute("points").trim().split(/\s+/).map((s) => s.split(",").map(Number));
      ic.beginPath(); ic.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ic.lineTo(pts[i][0], pts[i][1]);
      if (l.tagName === "polygon") { ic.closePath(); ic.fill(); } else ic.stroke();
    }
    const md = mc.getImageData(0, 0, W, H).data, idt = ic.getImageData(0, 0, W, H).data;
    const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && md[(y * W + x) * 4 + 3] > 200;
    let overlap = 0;
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      if (idt[(y * W + x) * 4 + 3] < 200) continue;
      let deep = true;
      for (let dy = -2; dy <= 2 && deep; dy++) for (let dx = -2; dx <= 2; dx++) if (!inside(x + dx, y + dy)) { deep = false; break; }
      if (deep) overlap++;
    }
    return { moved: g.dataset.moved || "", slide, fullCovered, fullN, live, exp, overlap, geomHidden: g.querySelector(":scope > .dim-geom").style.display === "none", exportGeom: !!eg.querySelector(".dim-geom"), exportHit: !!doc.querySelector(".dim-hit") };
  }, before.id);
  console.log("occ", JSON.stringify({ slide: after.slide, full: after.fullCovered + "/" + after.fullN, live: after.live, exp: after.exp, overlap: after.overlap }));
  ok(before.found && after.moved === "line" && after.slide < -20, `размер «200 мм» сдвинут к модели (off ${after.slide})`);
  ok(after.fullCovered > 8, `без обрезки выносная заходит за модель (${after.fullCovered} точек)`);
  ok(after.live.n > 0 && after.live.bad === 0, `нарисованные линии не попадают за грани (${after.live.bad} из ${after.live.n})`);
  ok(after.overlap === 0, `пиксели обводки размера не внутри заливки модели (перекрытие ${after.overlap})`);
  ok(after.geomHidden && !after.exportGeom && !after.exportHit && after.exp.bad === 0 && after.exp.n > 0, "PNG/PDF берёт уже обрезанные линии");
  ok(errs.length === 0, "нет ошибок в консоли" + (errs.length ? ": " + errs.slice(0, 2).join(" | ") : ""));
} finally { await browser.close(); srv.kill(); }
if (fails.length) { console.error("ПРОВАЛЕНО:", fails); process.exit(1); }
console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
