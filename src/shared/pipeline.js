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

/**
 * p под наблюдением: какие параметры (и поля вложенных объектов, напр. p.lp у столов) читает S.parts.
 * Запись: путь -> "v" (значение), "o" (только вид: объект/массив/null), "w" (объект целиком: перечисление ключей, spread, JSON).
 */
function tracked(p) {
  const reads = new Map(), proxies = new WeakMap();
  const mark = (path, mode) => { const k = JSON.stringify(path), m = reads.get(k); if (m !== "w" && !(m === "v" && mode === "o")) reads.set(k, mode); };
  const wrap = (obj, path) => {
    if (proxies.has(obj)) return proxies.get(obj);
    const px = new Proxy(obj, {
      get(t, k, r) {
        const v = Reflect.get(t, k, r);
        if (typeof k !== "string" || !Object.prototype.hasOwnProperty.call(t, k)) { if (typeof k === "string") mark([...path, k], "v"); return v; }
        if (v !== null && typeof v === "object") { mark([...path, k], "o"); return wrap(v, [...path, k]); }
        mark([...path, k], "v"); return v;
      },
      has(t, k) { if (typeof k === "string") mark([...path, k], "v"); return Reflect.has(t, k); },
      ownKeys(t) { if (path.length) mark(path, "w"); else for (const k of Object.keys(t)) mark([k], "w"); return Reflect.ownKeys(t); },
      getOwnPropertyDescriptor(t, k) { if (typeof k === "string") mark([...path, k], "w"); return Reflect.getOwnPropertyDescriptor(t, k); },
    });
    proxies.set(obj, px); return px;
  };
  return { proxy: wrap(p, []), reads: () => [...reads].map(([k, m]) => [JSON.parse(k), m]) };
}
/** геометрия: тело(а) + то, что от них зависит (сетка, проекции, результат полной проверки); refs — счётчик владельцев (кэш, чертёж, отложенная проверка) */
function makeGeo(S, p) {
  const t = tracked(p);
  // spec.assembly: тела касаются только в точках и не сливаются — один compound из отдельных тел (проверка по каждому телу), а не fuseAll
  const pieces = S.assembly ? S.parts(t.proxy) : null, solid = pieces ? assemble(pieces) : fuseAll(S.parts(t.proxy));
  const keys = t.reads();
  return { S, keys, sig: signature(p, keys), solid, pieces, mesh: null, proj: null, checked: null, refs: 1 };
}
/** значения прочитанных параметров по путям (см. tracked); функция среди значений -> null (без кэша) */
function signature(p, reads) {
  let fn = false;
  const at = (path) => path.reduce((o, k) => (o == null ? undefined : o[k]), p);
  const v = reads.map(([path, m]) => {
    const x = at(path);
    if (typeof x === "function") fn = true;
    return m === "o" ? (x === null ? "null" : Array.isArray(x) ? "array" : typeof x) : x === undefined ? "\u0000undef" : x;
  });
  return fn ? null : JSON.stringify(v);
}
function unref(g) { if (g && --g.refs === 0) { free(g.solid); free(g.pieces); g.solid = g.pieces = g.mesh = g.proj = null; } }

/**
 * Кэш геометрии (воркер держит один): тот же артикул и те же значения параметров, которые читала S.parts при построении,
 * -> то же тело (S.parts детерминирована); «Цвет», «Тон», № заказа и галочки текстового блока модель не пересобирают.
 */
export const geoCache = () => ({ geo: null, hits: 0, misses: 0 });
function cachedGeo(cache, S, p) {
  const g = cache && cache.geo;
  if (g && g.S === S && g.sig !== null && g.sig === signature(p, g.keys)) { cache.hits++; g.refs++; g.hit = true; return g; }
  const ng = makeGeo(S, p); ng.hit = false;
  if (cache) { cache.misses++; unref(cache.geo); cache.geo = ng; ng.refs++; }
  return ng;
}
export function clearCache(cache) { if (cache) { unref(cache.geo); cache.geo = null; if (cache.slab) cache.slab.clear(); } }

/** модель: { S, p, warnings, solid, pieces, error } (освободить через release; при cache тело общее с кэшем и освобождается, когда не нужно никому) */
export function build(article, raw, cache = null) {
  const S = spec(article), { p, warnings } = S.normalize(raw);
  const error = S.derive?.(p)?.error || null;
  if (error) return { S, p, warnings: warnings.includes(error) ? warnings : [...warnings, error], solid: null, pieces: null, error };
  const geo = cachedGeo(cache, S, p);
  return { S, p, warnings, solid: geo.solid, pieces: geo.pieces, geo, cached: geo.hit };
}
export const release = (m) => { if (m && m.geo) { const g = m.geo; m.geo = null; m.solid = m.pieces = null; unref(g); } };

/** простой чертёж-заглушка с текстом ошибки (без тела), чтобы UI показал сообщение и не оставил старый чертёж */
function errorSvg(msg) {
  const t = String(msg).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="400" viewBox="0 0 1600 400"><rect id="bg" width="1600" height="400" fill="#fff"/><text x="80" y="200" font-size="36" font-family="DejaVu Sans, Arial, sans-serif" fill="#b00000">${t}</text></svg>`;
}
const solidInfo = (chk) => ({ solids: chk.solids, valid: chk.occValid, watertight: chk.watertight, bboxOK: chk.bboxOK, ok: chk.ok, full: chk.full !== false });

/**
 * Чертёж. opts: { showLen, showRodLen, showSway, order, orderOn, texUri(id) -> Promise<dataURI> }.
 * Возвращает { result (поля сообщения "drawn"), model } — model остаётся живым для fullCheck (освободить: release(model)).
 */
export async function drawModel(article, raw, opts = {}, cache = null) {
  const t0 = performance.now(), model = build(article, raw, cache), { S, p, warnings, solid, pieces, error } = model;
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
    // проекция зависит только от тела, вида и hlr -> хранится в геометрии и переиспользуется (пересчитываются лишь размеры и раскладка)
    const geo = model.geo, hlr = S.hlr ? S.hlr(p) : null, projKey = JSON.stringify([S.view, hlr]);
    const projected = geo.proj && geo.proj.key === projKey ? geo.proj.val : null;
    // стол со слэбом (живой край, hlr.dropEdges): столешница и ножки проецируются отдельно, проекция столешницы — из кэша (render/projection.js projectSplit)
    let split = null;
    if (!projected && S.splitTop && pieces && pieces.length >= 2 && hlr && hlr.dropEdges) {
      const { dropEdges, dropSharpIn, ...common } = hlr, st = S.splitTop(p);
      if (cache && !cache.slab) cache.slab = new Map();
      split = { top: pieces[0], rest: pieces.slice(1), topKey: st.key, z0: st.z0, hlrTop: { ...common, dropEdges }, hlrRest: { ...common, ...(dropSharpIn ? { dropSharpIn } : {}) }, cache: cache ? cache.slab : null };
    }
    const d = buildDrawing({ fills, textures, paint: S.paint ? S.paint(p, pieces || [solid]) : null, solid, view: S.view, layout: S.layout, article: S.id,
      makeDims: (k) => [...S.dims(p, k), ...(opts.orderOn && S.orderDims ? S.orderDims(p, k) : [])], textLines,
      extra: S.extraLines ? S.extraLines(p) : [], marks: S.marks ? S.marks(p) : [], soft: !!S.softOverlap, hlr, projected, split });
    if (!projected) geo.proj = { key: projKey, val: d.projected };
    if (d.mesh) geo.mesh = d.mesh;                                          // та же сетка — в полной проверке тела (если тело одно)
    return { model, result: { type: "drawn", article: S.id, svg: d.svg, W: d.W, H: d.H, check: d.check, adjust: d.adjust, params: p, warnings, occ: d.occ,
      bbox: chk.bbox, expectBBox: exp.map((v) => +v.toFixed(3)), solid: solidInfo(chk), name: sizeName(S, p), cached: !!model.cached, ms: Math.round(performance.now() - t0) } };
  } catch (e) { release(model); throw e; }
}
/** полная проверка тела модели из drawModel: { solid, bbox, ms } */
export function fullCheck(model) {
  const t0 = performance.now(), { S, p, solid, pieces, geo } = model, exp = S.expectBBox(p), key = JSON.stringify(exp);
  if (geo.checked && geo.checked.key === key) return { ...geo.checked.val, ms: Math.round(performance.now() - t0), cached: true };
  const chk = pieces ? checkAssembly(S.id, pieces, exp) : checkSolid(S.id, solid, exp, 0.01, geo.mesh || null);
  const val = { solid: solidInfo(chk), bbox: chk.bbox };
  geo.checked = { key, val };
  return { ...val, ms: Math.round(performance.now() - t0) };
}
/** для тестов/бенчмарков: чертёж + сразу полная проверка, модель освобождается */
export async function draw(article, raw, opts = {}, cache = null) {
  const { model, result } = await drawModel(article, raw, opts, cache);
  try { if (!result.error) Object.assign(result, { solid: fullCheck(model).solid }); return result; } finally { release(model); }
}
