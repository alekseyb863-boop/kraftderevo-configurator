// Кадр чертежа: горизонталь как до PR #4 (viewBox x и ширина рендерера), вертикаль — габарит содержимого
// с полем сверху и снизу, равным старому левому полю. Высота карточки следует пропорции SVG.
// Ожидания левого/правого на viewport 400×800 сняты с рендерера cb92932 (родитель fae01e3).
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

// Поля карточки (край #view → чернила) на 400×800 до обрезки вертикали. Левое = верх = низ после правки.
const BEFORE = {
  H031: { left: 18.86, right: 138.55 },
  "0011": { left: 18.86, right: 113.85 },
  H098: { left: 66.42, right: 74.08 },
  TABLE_H098: { left: 18.13, right: 16.53 },
};

const marginsOf = () => {
  const card = document.querySelector("#view").getBoundingClientRect();
  const view = document.querySelector("#view");
  const svg = view.querySelector("svg");
  const svgBox = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  const cs = getComputedStyle(view);
  let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity, n = 0;
  for (const el of svg.querySelectorAll("path, polyline, polygon, line, rect, ellipse, circle, text")) {
    if (el.closest("defs, clipPath, .dim-hit")) continue;
    if (el.id === "bg" || (el.parentElement === svg && el.localName === "rect")) continue;
    let hidden = false;
    for (let p = el; p && p !== svg; p = p.parentElement) if (p.style.display === "none" || p.getAttribute("display") === "none") { hidden = true; break; }
    if (hidden) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 0.5 && b.height < 0.5) continue;
    if (b.left < L) L = b.left;
    if (b.top < T) T = b.top;
    if (b.right > R) R = b.right;
    if (b.bottom > B) B = b.bottom;
    n++;
  }
  const inv = svg.getScreenCTM().inverse();
  const toU = (x, y) => { const p = svg.createSVGPoint(); p.x = x; p.y = y; const q = p.matrixTransform(inv); return [q.x, q.y]; };
  const corners = [[L, T], [R, T], [R, B], [L, B]].map(([x, y]) => toU(x, y));
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
  const baseX = +svg.dataset.frameX, baseW = +svg.dataset.frameW, pad = +svg.dataset.framePad;
  const extra = Math.max(0, baseX - x0, x1 - (baseX + baseW));
  const extended = extra > 0.05;
  const expX = extended ? baseX - extra : baseX, expW = extended ? baseW + 2 * extra : baseW;
  const expY = y0 - pad, expH = y1 - y0 + 2 * pad;
  const m = { left: L - card.left, right: card.right - R, top: T - card.top, bottom: card.bottom - B };
  return {
    article: window.__configurator?.last?.article,
    texts: [...document.querySelectorAll("#view #info [data-text]")].map((e) => e.dataset.text),
    n, m,
    aspect: Math.abs(svgBox.width / svgBox.height - vb.width / vb.height),
    vb: { x: vb.x, y: vb.y, w: vb.width, h: vb.height, attr: svg.getAttribute("viewBox") },
    baseX, baseW, pad, extended, exp: { x: expX, y: expY, w: expW, h: expH },
    card: { w: card.width, h: card.height },
    svgBox: { w: svgBox.width, h: svgBox.height },
    minH: cs.minHeight,
    tight: Math.abs(card.width - svgBox.width - 18) < 2 && Math.abs(card.height - svgBox.height - 18) < 2,
    frameOk: Math.abs(vb.x - expX) < 0.2 && Math.abs(vb.y - expY) < 0.2 && Math.abs(vb.width - expW) < 0.2 && Math.abs(vb.height - expH) < 0.2,
    horizLocked: !extended && Math.abs(vb.x - baseX) < 0.05 && Math.abs(vb.width - baseW) < 0.05,
  };
};

try {
  const page = await browser.newPage({ viewport: { width: 400, height: 800 } });
  await page.addInitScript(() => localStorage.clear());
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  const waitArt = (id) => page.waitForFunction((a) => window.__configurator?.last?.article === a && document.querySelector("#view svg") && !document.getElementById("dl-png").disabled, id, { timeout: 120000 });
  const check = async (label, expectLR) => {
    const r = await page.evaluate(marginsOf);
    const tb = Math.abs(r.m.top - r.m.bottom), tl = Math.abs(r.m.top - r.m.left), bl = Math.abs(r.m.bottom - r.m.left);
    const eq = r.n > 5 && tb <= 2 && tl <= 2 && bl <= 2 && r.m.left > 0 && r.m.right > 0;
    ok(eq && r.aspect < 0.02 && r.frameOk && r.horizLocked && r.tight && r.minH === "0px",
      `${label}: поля L${r.m.left.toFixed(1)} R${r.m.right.toFixed(1)} T${r.m.top.toFixed(1)} B${r.m.bottom.toFixed(1)} (viewBox ${r.vb.w.toFixed(0)}×${r.vb.h.toFixed(0)}, база ${r.baseW}, карточка ${r.card.w.toFixed(0)}×${r.card.h.toFixed(0)})`);
    if (expectLR) {
      ok(Math.abs(r.m.left - expectLR.left) <= 2 && Math.abs(r.m.right - expectLR.right) <= 2,
        `${label}: левое/правое как до PR #4 (ждали ${expectLR.left} / ${expectLR.right}, получили ${r.m.left.toFixed(2)} / ${r.m.right.toFixed(2)})`);
    }
    return r;
  };

  await page.goto(URL_ + "#H031");
  await waitArt("H031");
  const h031 = await check("H031 мобильный", BEFORE.H031);
  ok(h031.texts[0] === "Прямоугольная опора" && h031.texts.some((t) => t.startsWith("Профиль 40×20")) && h031.texts.includes("Ширина: 450 мм") && h031.texts.includes("Высота: 1050 мм"), "H031: «Прямоугольная опора», профиль 40×20, 450×1050");
  ok(Math.abs(h031.baseX) < 0.01 && Math.abs(h031.baseW - 1200) < 0.01, `H031: исходный кадр x=${h031.baseX} ширина=${h031.baseW}`);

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
    return { id: g.id, found, x, y, x2: x + (sd.x - so.x), y2: y + (sd.y - so.y), vb: svg.getAttribute("viewBox"), ex: +g.dataset.ex, ey: +g.dataset.ey };
  });
  ok(drag.found, "H031: точка захвата на выносной, не на подписи");
  await page.mouse.move(drag.x, drag.y);
  await page.mouse.down();
  await page.mouse.move(drag.x2, drag.y2, { steps: 8 });
  const during = await page.evaluate(() => document.querySelector("#view svg").getAttribute("viewBox"));
  ok(during === drag.vb, "H031: во время перетаскивания viewBox не меняется");
  await page.mouse.up();
  const moved = await page.evaluate((id) => document.getElementById(id)?.dataset.moved || "", drag.id);
  ok(moved === "line", `H031: размер сдвинут (${moved || "нет"})`);
  const afterDrag = await page.evaluate(marginsOf);
  ok(afterDrag.frameOk && Math.abs(afterDrag.m.top - afterDrag.m.bottom) <= 2,
    `H031 после перетаскивания: верх ${afterDrag.m.top.toFixed(1)} низ ${afterDrag.m.bottom.toFixed(1)}, кадр ${afterDrag.horizLocked ? "по горизонтали прежний" : "расширен симметрично"}`);
  if (afterDrag.horizLocked) {
    ok(Math.abs(afterDrag.m.top - afterDrag.m.left) <= 2 && Math.abs(afterDrag.m.left - BEFORE.H031.left) <= 2 && Math.abs(afterDrag.m.right - BEFORE.H031.right) <= 2,
      "H031: небольшой сдвиг не меняет левое/правое");
  }

  // Далеко вдоль выносной — содержимое выходит за исходный горизонтальный кадр, расширение симметричное.
  const far = await page.evaluate(() => {
    const dims = [...document.querySelectorAll("g.dim-linear")];
    const g = dims.sort((a, b) => Math.abs(+b.dataset.ex) - Math.abs(+a.dataset.ex))[0];
    const svg = g.ownerSVGElement;
    const ex = +g.dataset.ex, ey = +g.dataset.ey;
    const dir = ex >= 0 ? 1 : -1;
    const dist = dir * 1600;
    const a = g.dataset.a.split(",").map(Number);
    const toScreen = (x, y) => { const p = svg.createSVGPoint(); p.x = x; p.y = y; return p.matrixTransform(svg.getScreenCTM()); };
    const s0 = toScreen(a[0], a[1]);
    const s1 = toScreen(a[0] + ex * dist, a[1] + ey * dist);
    const fire = (type, s, buttons) => g.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", clientX: s.x, clientY: s.y, button: 0, buttons }));
    const before = svg.getAttribute("viewBox");
    fire("pointerdown", s0, 1);
    fire("pointermove", s1, 1);
    const mid = svg.getAttribute("viewBox");
    fire("pointerup", s1, 0);
    return { id: g.id, ex, ey, before, mid, after: svg.getAttribute("viewBox"), moved: g.dataset.moved || "" };
  });
  ok(far.mid === far.before, "H031: при дальнем сдвиге кадр ждёт отпускания");
  const farFrame = await page.evaluate(marginsOf);
  ok(far.moved === "line" && farFrame.frameOk && farFrame.extended && Math.abs(farFrame.m.top - farFrame.m.bottom) <= 2,
    `H031: размер за исходным кадром, расширение симметричное (ex ${far.ex.toFixed(2)}, viewBox x ${farFrame.vb.x.toFixed(1)} ширина ${farFrame.vb.w.toFixed(1)}, база ${farFrame.baseW})`);
  ok(Math.abs((farFrame.baseX - farFrame.vb.x) - (farFrame.vb.w - farFrame.baseW) / 2) < 0.2, "H031: добавка слева и справа одинаковая");

  await page.click("#reset-dims");
  await page.waitForTimeout(100);
  await check("H031 после сброса размеров", BEFORE.H031);

  for (const id of ["0011", "H098"]) {
    await page.click(`#tiles .tile[data-article="${id}"]`);
    await waitArt(id);
    await check(`${id} мобильный`, BEFORE[id]);
  }
  await page.click('.tab[data-tab="tables"]');
  await waitArt("TABLE_H098");
  await check("TABLE_H098 (Столы) мобильный", BEFORE.TABLE_H098);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('.tab[data-tab="legs"]');
  await waitArt("H098");
  await page.click('#tiles .tile[data-article="H031"]');
  await waitArt("H031");
  const desk = await check("H031 десктоп");
  ok(Math.abs(desk.baseW - 1200) < 0.01 && desk.horizLocked, "H031 десктоп: горизонтальный кадр по-прежнему 1200");

  ok(errs.length === 0, "нет ошибок в консоли" + (errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""));
} finally { await browser.close(); srv.kill(); }
if (fails.length) { console.error("ПРОВАЛЕНО:", fails); process.exit(1); }
console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
