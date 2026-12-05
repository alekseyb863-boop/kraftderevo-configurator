// Shared geometry for the kraftderevo previews (replicad).  Frame plane = XZ, depth = +Y, mm, Z up.
// Port of forms/kdlib.py (prism / box / inner_polygon / frame) + fuse + validity checks.
import * as R from "replicad";
import { getOC } from "replicad";
import { MESH, meshOf } from "../render/mesh.js";

/** Extrude polygon pts=[[x,z],...] (plane XZ) over y0..y1. */
export function prism(pts, y0, y1) {
  // replicad plane "XZ" has local x = X, local y = Z and normal = -Y, so extrude(h) goes towards -Y.
  let d = R.draw(pts[0]);
  for (const p of pts.slice(1)) d = d.lineTo(p);
  return d.close().sketchOnPlane("XZ").extrude(y1 - y0).translate([0, y1, 0]);
}
/** Extrude polygon pts=[[y,z],...] (plane YZ) over x0..x1 (for members whose profile lies in the side view). */
export function prismYZ(pts, x0, x1) {
  let d = R.draw(pts[0]);
  for (const p of pts.slice(1)) d = d.lineTo(p);
  return d.close().sketchOnPlane("YZ").extrude(x1 - x0).translate([x0, 0, 0]);
}
/** Axis-aligned box (profile block) x0..x1, y0..y1, z0..z1. */
export const box = (x0, x1, y0, y1, z0, z1) => prism([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y0, y1);

function inter([p, d], [q, e]) {            // intersection of lines p+t d and q+s e
  const det = d[0] * -e[1] - -e[0] * d[1];
  const rx = q[0] - p[0], ry = q[1] - p[1];
  const t = (rx * -e[1] - -e[0] * ry) / det;
  return [p[0] + t * d[0], p[1] + t * d[1]];
}
/**
 * Corner-joint rule: the outer contour is a sharp polygon (like a bent strip); every member's inner face is the outer
 * edge offset inwards by its thickness; inner faces of neighbouring members meet along ONE line (no steps).
 * thick[i] = thickness of the member along edge i (pts[i] -> pts[i+1], polygon CCW); open edges = member absent.
 */
export function innerPolygon(outer, thick, openEdges = []) {
  const n = outer.length, lines = [];
  for (let i = 0; i < n; i++) {
    const a = outer[i], b = outer[(i + 1) % n];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], nr = [-d[1], d[0]];
    const t = openEdges.includes(i) ? -400 : thick[i];
    lines.push([[a[0] + nr[0] * t, a[1] + nr[1] * t], d]);
  }
  return outer.map((_, i) => inter(lines[(i + n - 1) % n], lines[i]));
}
/** Bent-strip-like frame = outer prism minus inner prism.  Outer corners sharp, nothing protrudes. */
export function frame(outer, thick, y0, y1, openEdges = []) {
  const o = prism(outer, y0, y1);
  const inn = prism(innerPolygon(outer, thick, openEdges), y0 - 1, y1 + 1);
  const r = o.cut(inn);
  free(o, inn);
  return r;
}
/** release WASM memory of intermediate shapes (safe to call twice) */
export function free(...shapes) { for (const s of shapes.flat()) { try { s && s.delete(); } catch { /* already freed */ } } }
/**
 * Fuse all parts into ONE solid and merge coplanar faces (= CadQuery union().clean()) -> no seam lines.
 * Одна операция General Fuse (первая деталь — аргумент, остальные — инструменты) и один SimplifyResult вместо n−1 попарных fuse
 * с упрощением на каждом шаге: в ~3 раза быстрее, результат тот же. Склейку (glue / optimisation:"commonFace") не включать:
 * детали пересекаются, а не только касаются, и склейка даёт неверное тело. Входные детали освобождаются.
 */
export function fuseAll(parts) {
  if (!parts.length) throw new Error("fuseAll: нет деталей");
  if (parts.length === 1) { const r = parts[0].simplify(); free(parts); return r; }
  const oc = getOC(), args = new oc.NCollection_List_TopoDS_Shape(), tools = new oc.NCollection_List_TopoDS_Shape();
  const b = new oc.BRepAlgoAPI_Fuse();
  try {
    args.Append(parts[0].wrapped); for (let i = 1; i < parts.length; i++) tools.Append(parts[i].wrapped);
    b.SetArguments(args); b.SetTools(tools); b.Build();
    if (!b.IsDone() || b.HasErrors()) throw new Error("fuseAll: слияние деталей не удалось");
    b.SimplifyResult(true, true, 1e-3);
    return R.cast(b.Shape());
  } finally { free(b, args, tools, parts); }
}
/** Solve f(a)=0 on [lo,hi] by bisection (replaces scipy brentq). */
export function bisect(f, lo, hi, it = 200) {
  let flo = f(lo);
  for (let i = 0; i < it; i++) { const m = (lo + hi) / 2, fm = f(m); if ((fm < 0) === (flo < 0)) { lo = m; flo = fm; } else hi = m; }
  return (lo + hi) / 2;
}

/** Verification: one solid, valid, closed (watertight 2-manifold mesh), bbox == intended size. */
export function checkSolid(name, shape, expectBBox, tol = 0.01, mesh = null) {
  const oc = getOC();
  const res = { name, solids: shape.solids.length, faces: shape.faces.length };
  res.shapeType = shape.wrapped.ShapeType ? String(shape.wrapped.ShapeType().value ?? shape.wrapped.ShapeType()) : "n/a";
  // объекты OpenCascade, созданные через new, освобождаются явно (иначе память WASM растёт с каждой проверкой)
  let an = null;
  try { an = new oc.BRepCheck_Analyzer(shape.wrapped, true); res.occValid = an.IsValid(); } catch (e) { res.occValid = "n/a: " + e.message; } finally { free(an); }
  let ex = null;
  try {
    ex = new oc.TopExp_Explorer(shape.wrapped, oc.TopAbs_ShapeEnum.TopAbs_SHELL, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
    let n = 0, closed = true;
    for (; ex.More(); ex.Next()) { n++; const cur = ex.Current(), sh = oc.TopoDS.Shell(cur); closed = closed && oc.BRep_Tool.IsClosed(sh); free(sh, cur); }
    res.shells = n; res.shellClosed = closed;
  } catch (e) { res.shells = "n/a: " + e.message; } finally { free(ex); }
  res.volume = R.measureVolume(shape);
  // watertight mesh: weld vertices, every edge shared by exactly two triangles with opposite orientation
  const m = mesh || meshOf(shape, MESH);                                     // общая сетка тела (render/mesh.js), если уже построена
  const key = new Map(), idx = (i) => { const k = [0, 1, 2].map((c) => Math.round(m.vertices[3 * i + c] * 1e3)).join(","); if (!key.has(k)) key.set(k, key.size); return key.get(k); };
  const edges = new Map(); let bad = 0;
  for (let t = 0; t < m.triangles.length; t += 3) {
    const v = [idx(m.triangles[t]), idx(m.triangles[t + 1]), idx(m.triangles[t + 2])];
    for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3]; if (a === b) continue; const e = a + ">" + b; edges.set(e, (edges.get(e) || 0) + 1); }
  }
  for (const [e, c] of edges) { const [a, b] = e.split(">"); if (c !== 1 || edges.get(b + ">" + a) !== 1) bad++; }
  res.meshTriangles = m.triangles.length / 3; res.meshVertices = key.size; res.meshBadEdges = bad;
  res.meshEuler = key.size - edges.size / 2 + m.triangles.length / 3;       // V - E + F  (2 for a genus-0 solid)
  res.watertight = bad === 0;
  const bb = shape.boundingBox, size = [bb.bounds[1][0] - bb.bounds[0][0], bb.bounds[1][1] - bb.bounds[0][1], bb.bounds[1][2] - bb.bounds[0][2]];
  res.bbox = size.map((v) => +v.toFixed(4)); res.bboxMin = bb.bounds[0].map((v) => +v.toFixed(3));
  res.bboxOK = expectBBox ? size.every((v, i) => Math.abs(v - expectBBox[i]) <= tol) : null;
  res.ok = res.solids === 1 && res.watertight && res.bboxOK !== false && res.occValid === true && res.shellClosed !== false;
  return res;
}

/** Сборка из нескольких тел, которые касаются только в точках (не сливаются): один compound; исходные тела остаются живыми (берутся копии). */
export function assemble(parts) { return R.makeCompound(parts.map((s) => s.clone())); }
/**
 * Проверка сборки из отдельных тел: каждое тело валидно (1 solid, OCC-valid, замкнутая оболочка, герметичная сетка), габарит объединения == ожидаемому,
 * попарные объёмы пересечения ~ 0.  Поля как у checkSolid (solids = число тел), плюс maxPairVolume.
 */
export function checkAssembly(name, parts, expectBBox, tol = 0.01) {
  const per = parts.map((s, i) => checkSolid(name + "#" + (i + 1), s, null));
  const lo = [0, 1, 2].map((k) => Math.min(...parts.map((s) => s.boundingBox.bounds[0][k]))), hi = [0, 1, 2].map((k) => Math.max(...parts.map((s) => s.boundingBox.bounds[1][k])));
  let maxPairVolume = 0;
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    let v = 0; try { const c = parts[i].intersect(parts[j]); v = c ? Math.abs(R.measureVolume(c)) : 0; free(c); } catch { v = Infinity; }
    maxPairVolume = Math.max(maxPairVolume, v);
  }
  const size = hi.map((v, k) => v - lo[k]);
  const res = { name, solids: parts.length, faces: per.reduce((s, c) => s + c.faces, 0), occValid: per.every((c) => c.occValid === true), shellClosed: per.every((c) => c.shellClosed !== false),
    watertight: per.every((c) => c.watertight), volume: per.reduce((s, c) => s + c.volume, 0), maxPairVolume, perPartOK: per.every((c) => c.ok) };
  res.bbox = size.map((v) => +v.toFixed(4)); res.bboxMin = lo.map((v) => +v.toFixed(3));
  res.bboxOK = expectBBox ? size.every((v, i) => Math.abs(v - expectBBox[i]) <= tol) : null;
  res.ok = res.perPartOK && res.bboxOK !== false && maxPairVolume < 1e-3;
  return res;
}

/**
 * Быстрая проверка для каждой перерисовки (единицы миллисекунд): число тел и габарит == ожидаемому.
 * Полная проверка (BRepCheck, герметичность сетки, объём, попарные пересечения тел) — checkSolid/checkAssembly, её воркер запускает
 * вторым шагом, когда пользователь перестал менять параметры (см. src/shared/pipeline.js).
 * Поля как у checkSolid/checkAssembly; valid/watertight = null (ещё не проверено), full = false.
 */
export function quickCheck(name, solid, pieces, expectBBox, tol = 0.01) {
  const shapes = pieces || [solid], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const s of shapes) { const bb = s.boundingBox; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], bb.bounds[0][k]); hi[k] = Math.max(hi[k], bb.bounds[1][k]); } free(bb); }
  const size = hi.map((v, k) => v - lo[k]), solids = pieces ? pieces.length : solid.solids.length;
  const bboxOK = expectBBox ? size.every((v, i) => Math.abs(v - expectBBox[i]) <= tol) : null;
  return { name, solids, bbox: size.map((v) => +v.toFixed(4)), bboxMin: lo.map((v) => +v.toFixed(3)), bboxOK, occValid: null, watertight: null, full: false,
    ok: (pieces ? true : solids === 1) && bboxOK !== false };
}
