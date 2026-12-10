// Рамка чертежа: viewBox = габарит содержимого (текст + модель + размеры) с одинаковым полем со всех сторон.
// Сам чертёж не двигается и не масштабируется — меняется только кадр. Повторный вызов с тем же содержимым даёт тот же viewBox.
export const FRAME_PAD = 32;
const CONTENT = "path, polyline, polygon, line, rect, ellipse, circle, text";
const fmt = (v) => +(+v).toFixed(2);

function hidden(el, svg) {
  for (let n = el; n && n !== svg; n = n.parentElement) {
    if (n.style?.display === "none" || n.getAttribute?.("display") === "none") return true;
  }
  return false;
}

/** Экранный габарит видимого содержимого (без подложки и невидимых зон захвата размеров). */
export function contentScreenBox(svg) {
  let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity;
  for (const el of svg.querySelectorAll(CONTENT)) {
    if (el.closest("defs, clipPath, .dim-hit")) continue;
    if (el.id === "bg" || (el.parentElement === svg && el.localName === "rect")) continue;
    if (hidden(el, svg)) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 0.5 && b.height < 0.5) continue;
    if (b.left < L) L = b.left;
    if (b.top < T) T = b.top;
    if (b.right > R) R = b.right;
    if (b.bottom > B) B = b.bottom;
  }
  if (!Number.isFinite(L)) return null;
  return { left: L, top: T, right: R, bottom: B };
}

function toUser(svg, inv, x, y) {
  const p = svg.createSVGPoint();
  p.x = x; p.y = y;
  const q = p.matrixTransform(inv);
  return [q.x, q.y];
}

/** Ставит viewBox и белую подложку по габариту содержимого. Возвращает {W, H} или null, если мерить нечего. */
export function frameSvg(svg, pad = FRAME_PAD) {
  if (!svg?.getScreenCTM) return null;
  svg.getBoundingClientRect();
  const ctm = svg.getScreenCTM();
  const box = ctm && contentScreenBox(svg);
  if (!ctm || !box) return null;
  let inv;
  try { inv = ctm.inverse(); } catch { return null; }
  if (!inv) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [sx, sy] of [[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]]) {
    const [x, y] = toUser(svg, inv, sx, sy);
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  if (!(x1 - x0 > 1) || !(y1 - y0 > 1)) return null;
  const x = x0 - pad, y = y0 - pad, w = x1 - x0 + 2 * pad, h = y1 - y0 + 2 * pad;
  const cur = svg.viewBox?.baseVal;
  const same = cur && cur.width > 0
    && Math.abs(cur.x - x) < 0.5 && Math.abs(cur.y - y) < 0.5
    && Math.abs(cur.width - w) < 0.5 && Math.abs(cur.height - h) < 0.5;
  if (!same) {
    const X = fmt(x), Y = fmt(y), W = fmt(w), H = fmt(h);
    svg.setAttribute("viewBox", `${X} ${Y} ${W} ${H}`);
    svg.setAttribute("width", String(W));
    svg.setAttribute("height", String(H));
    const bg = svg.querySelector("#bg") || [...svg.children].find((n) => n.localName === "rect");
    if (bg) {
      bg.id = "bg";
      bg.setAttribute("x", X);
      bg.setAttribute("y", Y);
      bg.setAttribute("width", String(W));
      bg.setAttribute("height", String(H));
      bg.setAttribute("fill", "#fff");
    }
  }
  const vb = svg.viewBox.baseVal;
  return { W: fmt(vb.width), H: fmt(vb.height) };
}

/** То же для строки SVG (экспорт PNG/PDF): элемент ненадолго вставляется в документ, чтобы снять габарит. */
export function frameSvgString(svgString, pad = FRAME_PAD) {
  const svg = new DOMParser().parseFromString(svgString, "image/svg+xml").documentElement;
  if (!svg || svg.localName !== "svg" || typeof document === "undefined") return { svg: svgString, W: null, H: null };
  svg.style.cssText = "position:fixed;left:0;top:0;visibility:hidden;pointer-events:none";
  document.body.appendChild(svg);
  try {
    const r = frameSvg(svg, pad);
    svg.removeAttribute("style");
    return { svg: new XMLSerializer().serializeToString(svg), W: r?.W ?? null, H: r?.H ?? null };
  } finally {
    svg.remove();
  }
}
