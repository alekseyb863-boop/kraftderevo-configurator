// Top-left text block: bold title, then regular lines (one column) or three side-by-side columns (tables).
import { layoutBox, textPathD, textWidth } from "./fonts.js";
import { pt } from "./dimensions.js";

const isBlock = (t) => t && !Array.isArray(t) && typeof t === "object" && (t.columns || t.title != null);
const COL_HEADERS = /^(Столешница|Ножки:)$/;

/** plain lines for copy/export: title, then each column, blank line between columns */
export function flattenTextLines(block) {
  if (!isBlock(block)) return block || [];
  const out = [];
  if (block.title) out.push(block.title);
  if (block.lead?.length) out.push(...block.lead);
  for (const [i, col] of (block.columns || []).entries()) {
    if (i) out.push("");
    out.push(...col);
  }
  if (block.extras?.length) { out.push(""); out.push(...block.extras); }
  return out;
}

/** append extra lines (метраж, раскачка) to a legacy array or a column block */
export function appendTextLines(block, extra) {
  if (!extra?.length) return block;
  if (!isBlock(block)) return [...(block || []), ...extra];
  return { ...block, extras: [...(block.extras || []), ...extra] };
}

function wrapText(s, maxW, size, bold) {
  if (maxW <= 0 || textWidth(s, size, bold) <= maxW) return [s];
  const words = String(s).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const trial = cur ? `${cur} ${w}` : w;
    if (cur && textWidth(trial, size, bold) > maxW) { lines.push(cur); cur = w; }
    else cur = trial;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [s];
}

function colMetrics(style, pageW) {
  const left = style.left ?? 30, right = style.right ?? 30, gap = style.colGap ?? 20;
  const n = 3;
  const inner = Math.max(0, pageW - left - right - gap * (n - 1));
  const colW = inner / n;
  return { left, gap, colW, xs: [0, 1, 2].map((i) => left + i * (colW + gap)) };
}

function item(t, bold, size, x, top) {
  const lb = layoutBox(t, size, bold), baseline = top + lb.top;
  return { t, bold, size, x, baseline, rect: { x0: x, x1: x + lb.width, y0: baseline - lb.top, y1: baseline + lb.bottom } };
}

function measureBlock(block, style, pageW) {
  const body = pt(style.sizes[1]), titleSize = pt(style.sizes[0]);
  const titleTop = style.titleTop ?? 36, bodyTop = style.bodyTop ?? (titleTop + 52), step = style.lineStep ?? 40;
  const lead = block.lead || [];
  const { colW, xs } = colMetrics(style, pageW);
  const cols = (block.columns || []).map((col, ci) => {
    const out = [];
    for (const [i, t] of col.entries()) {
      const bold = i === 0 && COL_HEADERS.test(t);
      for (const w of wrapText(t, colW, body, bold)) out.push({ t: w, bold });
    }
    return out;
  });
  const maxCol = Math.max(0, ...cols.map((c) => c.length));
  const extraW = Math.max(0, pageW - (style.left ?? 30) - (style.right ?? 30));
  const extras = [];
  for (const t of block.extras || []) for (const w of wrapText(t, extraW, body, false)) extras.push(w);
  const nText = 1 + lead.length + maxCol + extras.length;
  return { body, titleSize, titleTop, bodyTop, step, colW, xs, lead, cols, maxCol, extras, nText };
}

/** number of vertical text rows reserved for the header band (title + columns / extras) */
export function headerLineCount(block, style, pageW) {
  if (!isBlock(block)) return (block || []).length;
  return measureBlock(block, style, pageW).nText;
}

/**
 * style.pos(i) -> { x, top } in px (top = top of the matplotlib text box); style.sizes = [titlePt, linePt]
 * For a {title, columns} block, style.left/right/colGap/titleTop/bodyTop/lineStep and pageW lay out three columns.
 */
export function layoutTextBlock(lines, style, pageW) {
  if (!isBlock(lines)) {
    return (lines || []).map((t, i) => {
      const bold = i === 0, size = pt(bold ? style.sizes[0] : style.sizes[1]);
      const { x, top } = style.pos(i);
      return item(t, bold, size, x, top);
    });
  }
  const m = measureBlock(lines, style, pageW ?? 1200);
  const out = [];
  if (lines.title) out.push(item(lines.title, true, m.titleSize, style.left ?? style.pos?.(0)?.x ?? 30, m.titleTop));
  m.lead.forEach((t, i) => out.push(item(t, false, m.body, style.left ?? 30, m.bodyTop + i * m.step)));
  const colTop = m.bodyTop + m.lead.length * m.step;
  m.cols.forEach((col, ci) => {
    const x = m.xs[ci] ?? (style.left ?? 30);
    col.forEach((row, ri) => out.push(item(row.t, row.bold, m.body, x, colTop + ri * m.step)));
  });
  const exTop = colTop + m.maxCol * m.step;
  m.extras.forEach((t, i) => out.push(item(t, false, m.body, style.left ?? 30, exTop + i * m.step)));
  return out;
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
export const textSvg = (items) => items.map((it) => `<path data-text="${esc(it.t)}" d="${textPathD(it.t, it.x, it.baseline, it.size, it.bold)}"/>`).join("\n    ");
