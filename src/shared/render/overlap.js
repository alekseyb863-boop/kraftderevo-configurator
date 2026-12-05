// Geometric overlap check: every text rectangle (+margin) against every drawn segment / label box (not by pixels).
import { segRect, inflate, segPoly, polyRect, polyEdges, rectsOverlap } from "./geom.js";
/**
 * geom: array of px polylines; dims: array of buildDim results; header: array of items with .rect
 * returns { ok, margin, hdrVsLines, hdrVsDimSegs, hdrVsLabels, labelVsGeom, labelVsOtherDims, labelVsLabel, hdrVsHdr, inside, minClearance }
 */
// Быстрые отсечения (результат тот же, что у полного перебора): точная проверка segRect/segPoly/polyRect — только если пересекаются
// осевые габаритные прямоугольники. Сегменты геометрии и сегменты/подписи построенного размера неизменны -> кэш по объекту (WeakMap).
const hit = (a, b) => !(a.x1 < b.x0 || a.x0 > b.x1 || a.y1 < b.y0 || a.y0 > b.y1);
const bbOf = (pts) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; } return { x0, y0, x1, y1 }; };
const segBox = (s) => ({ s, ...bbOf(s) });
const geomCache = new WeakMap(), dimCache = new WeakMap();
/** сегменты геометрии [{s:[a,b], x0,y0,x1,y1}] (geom — массив px-полилиний, неизменный в пределах одной попытки раскладки) */
function geomSegs(geom) {
  let g = geomCache.get(geom);
  if (!g) { g = []; for (const pl of geom) for (let i = 0; i < pl.length - 1; i++) g.push(segBox([pl[i], pl[i + 1]])); geomCache.set(geom, g); }
  return g;
}
/** для построенного размера: { segs: его сегменты с габаритами, own: собственные линия+стрелки, lb: габарит подписи } */
function dimInfo(d) {
  let c = dimCache.get(d);
  if (!c) { c = { segs: [...d.ext, ...d.line, ...d.arrows].map(segBox), own: new Set([...d.line, ...d.arrows]), lb: bbOf(d.label.poly) }; dimCache.set(d, c); }
  return c;
}
const outsideCount = (pts, W, H) => pts.reduce((n, p) => n + (p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H ? 1 : 0), 0);

export function overlapCheck({ geom, dims, header, W, H, margin = 8 }) {
  const gB = geomSegs(geom), info = dims.map(dimInfo), dB = info.flatMap((c) => c.segs);
  const r = { margin, segments: gB.length + dB.length, hdrVsLines: 0, hdrVsDimSegs: 0, hdrVsLabels: 0, labelVsGeom: 0, labelVsOtherDims: 0, labelVsLabel: 0, hdrVsHdr: 0, outside: [] };
  const bad = [];
  for (const it of header) {
    const q = inflate(it.rect, margin);
    for (const g of gB) if (hit(g, q) && segRect(g.s[0], g.s[1], q)) r.hdrVsLines++;
    for (const g of dB) if (hit(g, q) && segRect(g.s[0], g.s[1], q)) r.hdrVsDimSegs++;
    dims.forEach((d, i) => { if (hit(info[i].lb, q) && polyRect(d.label.poly, q)) r.hdrVsLabels++; });
    if (r.hdrVsLines + r.hdrVsDimSegs + r.hdrVsLabels) bad.push(it.t);
    for (const o of header) if (o !== it && rectsOverlap(it.rect, o.rect)) r.hdrVsHdr++;
    const c = [it.rect.x0, it.rect.y0, it.rect.x1, it.rect.y1];
    if (c[0] < 0 || c[1] < 0 || c[2] > W || c[3] > H) r.outside.push(it.t);
  }
  dims.forEach((d, i) => {
    const poly = d.label.poly, { lb, own } = info[i];
    if (!d.overGeom) for (const g of gB) if (hit(g, lb) && segPoly(g.s[0], g.s[1], poly)) r.labelVsGeom++;   // overGeom: подпись может заезжать на модель
    for (const g of dB) if (!own.has(g.s) && hit(g, lb) && segPoly(g.s[0], g.s[1], poly)) r.labelVsOtherDims++;
    for (let j = i + 1; j < dims.length; j++) if (hit(lb, info[j].lb) && polyRect(poly, info[j].lb)) r.labelVsLabel++;
    for (const p of [...poly, ...d.ends]) if (p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H) r.outside.push("dim:" + d.label.text);
  });
  r.violatingLines = bad;
  r.ok = !(r.hdrVsLines || r.hdrVsDimSegs || r.hdrVsLabels || r.labelVsGeom || r.labelVsOtherDims || r.labelVsLabel || r.hdrVsHdr || r.outside.length);
  return r;
}

/**
 * Часть суммарного счёта конфликтов (score в drawing.js), зависящая от подписи размера i. Сдвиг подписи вдоль линии меняет только её
 * прямоугольник (выносные, размерная линия и стрелки от shift не зависят), поэтому score(сдвиг) = score − вклад(старая) + вклад(новая):
 * перебор кандидатов не пересчитывает остальные размеры. Считает те же пары, что overlapCheck: подпись/шапка, подпись/геометрия,
 * подпись/чужие сегменты размеров, пары подписей с i (в том же порядке аргументов polyRect), точки за краем листа.
 */
export function labelContribution(i, dims, header, geom, W, H, margin = 8) {
  const d = dims[i], poly = d.label.poly, { lb, own } = dimInfo(d); let n = 0;
  for (const it of header) { const q = inflate(it.rect, margin); if (hit(lb, q) && polyRect(poly, q)) n++; }
  if (!d.overGeom) for (const g of geomSegs(geom)) if (hit(g, lb) && segPoly(g.s[0], g.s[1], poly)) n++;
  for (const o of dims) for (const g of dimInfo(o).segs) if (!own.has(g.s) && hit(g, lb) && segPoly(g.s[0], g.s[1], poly)) n++;
  for (let j = 0; j < dims.length; j++) {
    if (j === i) continue;
    const oj = dimInfo(dims[j]).lb;
    if (j > i ? hit(lb, oj) && polyRect(poly, oj) : hit(oj, lb) && polyRect(dims[j].label.poly, lb)) n++;
  }
  return n + outsideCount([...poly, ...d.ends], W, H);
}
