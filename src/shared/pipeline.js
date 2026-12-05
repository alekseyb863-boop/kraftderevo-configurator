// Конвейер «параметры -> модель -> чертёж» без привязки к воркеру (его же используют тесты и бенчмарки в Node).
// draw() строит модель и чертёж с быстрой проверкой тела; полная проверка (fullCheck) — отдельным вызовом для того же результата.
import { BY_ID } from "./registry.js";
import { fuseAll, checkSolid, assemble, checkAssembly, quickCheck, free } from "./lib/model.js";
import { buildDrawing } from "./render/drawing.js";
import { setFonts } from "./render/fonts.js";
import { lengthLine } from "./lib/length.js";
import { withOrder } from "./lib/order.js";
import { appendTextLines } from "./render/text.js";
import { swayLine } from "./lib/sway.js";

export function init({ fonts } = {}) { if (fonts) setFonts(fonts[0], fonts[1]); }

/** строка «Раскачка…» (если включена и у артикула есть расчёт) */
const swayLines = (S, p, on) => { if (!on || !S.sway) return []; const r = S.sway(p); return r ? [swayLine(r)] : []; };
export const sizeName = (S, p) => `${S.id}_${S.expectBBox(p).map((v) => Math.round(v)).join("x")}`;
const spec = (article) => { const S = BY_ID[article]; if (!S) throw new Error("неизвестный артикул " + article); return S; };

/** модель: { S, p, warnings, solid, pieces, error } (solid/pieces нужно освободить через release) */
export function build(article, raw) {
  const S = spec(article), { p, warnings } = S.normalize(raw);
  const error = S.derive?.(p)?.error || null;
  if (error) return { S, p, warnings: warnings.includes(error) ? warnings : [...warnings, error], solid: null, pieces: null, error };
  // spec.assembly: тела касаются только в точках и не сливаются — один compound из отдельных тел (проверка по каждому телу), а не fuseAll
  const pieces = S.assembly ? S.parts(p) : null, solid = pieces ? assemble(pieces) : fuseAll(S.parts(p));
  return { S, p, warnings, solid, pieces };
}
export const release = (m) => { if (m) { free(m.solid); free(m.pieces); m.solid = m.pieces = null; } };

/** простой чертёж-заглушка с текстом ошибки (без тела), чтобы UI показал сообщение и не оставил старый чертёж */
function errorSvg(msg) {
  const t = String(msg).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="400" viewBox="0 0 1600 400"><rect width="1600" height="400" fill="#fff"/><text x="80" y="200" font-size="36" font-family="DejaVu Sans, Arial, sans-serif" fill="#b00000">${t}</text></svg>`;
}
const solidInfo = (chk) => ({ solids: chk.solids, valid: chk.occValid, watertight: chk.watertight, bboxOK: chk.bboxOK, ok: chk.ok, full: chk.full !== false });

/**
 * Чертёж. opts: { showLen, showRodLen, showSway, order, orderOn, texUri(id) -> Promise<dataURI> }.
 * Возвращает { result (поля сообщения "drawn"), model } — model остаётся живым для fullCheck (освободить: release(model)).
 */
export async function drawModel(article, raw, opts = {}) {
  const t0 = performance.now(), model = build(article, raw), { S, p, warnings, solid, pieces, error } = model;
  if (error) {
    return { model, result: { type: "drawn", article: S.id, svg: errorSvg(error), W: 1600, H: 400, error,
      check: { ok: true, segments: 0, margin: 8 }, adjust: { attempts: 0, layout: S.layout, offsetK: 1, shrink: 1, labelShifts: [] },
      params: p, warnings, bbox: [0, 0, 0], expectBBox: S.expectBBox(p), solid: { solids: 0, valid: false, watertight: false, bboxOK: false, ok: false, full: true },
      name: sizeName(S, p), ms: Math.round(performance.now() - t0) } };
  }
  try {
    const exp = S.expectBBox(p), chk = quickCheck(S.id, solid, pieces, exp);
    const fills = S.fills ? S.fills(p) : [], ids = [...new Set(fills.filter((f) => f.tex).map((f) => f.tex))];
    const textures = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await opts.texUri(id)])));
    const textLines = withOrder(appendTextLines(S.textLines(p), [...(opts.showLen && S.profileLength ? [lengthLine(S.profileLength(p))] : []), ...(opts.showRodLen && S.rodLengthLines ? S.rodLengthLines(p) : []), ...swayLines(S, p, opts.showSway)]), opts.order);
    const d = buildDrawing({ fills, textures, paint: S.paint ? S.paint(p, pieces || [solid]) : null, solid, view: S.view, layout: S.layout,
      makeDims: (k) => [...S.dims(p, k), ...(opts.orderOn && S.orderDims ? S.orderDims(p, k) : [])], textLines,
      extra: S.extraLines ? S.extraLines(p) : [], marks: S.marks ? S.marks(p) : [], soft: !!S.softOverlap, hlr: S.hlr ? S.hlr(p) : null });
    model.mesh = d.mesh;                                                    // та же сетка — в полной проверке тела (если тело одно)
    return { model, result: { type: "drawn", article: S.id, svg: d.svg, W: d.W, H: d.H, check: d.check, adjust: d.adjust, params: p, warnings,
      bbox: chk.bbox, expectBBox: exp.map((v) => +v.toFixed(3)), solid: solidInfo(chk), name: sizeName(S, p), ms: Math.round(performance.now() - t0) } };
  } catch (e) { release(model); throw e; }
}
/** полная проверка тела модели из drawModel: { solid, bbox, ms } */
export function fullCheck(model) {
  const t0 = performance.now(), { S, p, solid, pieces } = model, exp = S.expectBBox(p);
  const chk = pieces ? checkAssembly(S.id, pieces, exp) : checkSolid(S.id, solid, exp, 0.01, model.mesh || null);
  return { solid: solidInfo(chk), bbox: chk.bbox, ms: Math.round(performance.now() - t0) };
}
/** для тестов/бенчмарков: чертёж + сразу полная проверка, модель освобождается */
export async function draw(article, raw, opts = {}) {
  const { model, result } = await drawModel(article, raw, opts);
  try { if (!result.error) Object.assign(result, { solid: fullCheck(model).solid }); return result; } finally { release(model); }
}
