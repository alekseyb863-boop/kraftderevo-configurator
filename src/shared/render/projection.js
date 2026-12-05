// HLR projection (replicad drawProjection + ProjectionCamera), hidden lines removed, with self-validation of the 2D frame.
import * as R from "replicad";
import { makeOccluder, clipOutside } from "./occlude.js";
import { meshOf, meshOptions, FINE } from "./mesh.js";
const nrm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** same camera as the Python renderers: azimuth/elevation of the viewer, Z up, screen x right. */
export function makeView(azDeg, elDeg) {
  const az = (azDeg * Math.PI) / 180, el = (elDeg * Math.PI) / 180;
  const N = nrm([Math.sin(az) * Math.cos(el), -Math.cos(az) * Math.cos(el), Math.sin(el)]);   // towards the viewer
  const RIGHT = nrm(cross([0, 0, 1], N)), UP = cross(N, RIGHT);
  return { N, RIGHT, UP, P2: (x, y, z) => [dot(RIGHT, [x, y, z]), dot(UP, [x, y, z])] };
}
function drawingPolylines(drawing) {
  const out = [], bps = drawing.innerShape.blueprints || [drawing.innerShape];
  for (const bp of bps) for (const c of bp.curves) {
    if (c.geomType === "LINE") out.push([c.firstPoint, c.lastPoint]);
    else { const a = c.firstParameter, b = c.lastParameter, pl = []; for (let i = 0; i <= 48; i++) pl.push(c.value(a + ((b - a) * i) / 48)); out.push(pl); }
  }
  return out;
}
const edgePolyline = (e) => {
  if (e.geomType === "LINE") { const a = e.startPoint, b = e.endPoint; return [[a.x, a.y], [b.x, b.y]]; }
  const pl = []; for (let i = 0; i <= 48; i++) { const q = e.pointAt(i / 48); pl.push([q.x, q.y]); } return pl;
};
const inHull = (H) => (q) => { let s = 0; for (let i = 0; i < H.length; i++) { const a = H[i], b = H[(i + 1) % H.length], c = (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]); if (c) { if (s && Math.sign(c) !== s) return false; s = Math.sign(c); } } return true; };
const hull2 = (P) => { P = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const q of P) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of P.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)]; };
/** returns { lines: polylines [[x,y]..] in screen mm (y up), P2, checks }
 *  hlr (опц.): { smooth: false — не рисовать гладкие (касательные) рёбра; dropSharpIn: [[x0,y0,z0],[x1,y1,z1]] — убрать острые рёбра (линии пересечений),
 *  целиком попадающие в проекцию этого 3D-бокса }. Силуэтные контуры (outline) остаются всегда. */
export function projectSolid(solid, azDeg, elDeg, hlr = null, mesh = null) {
  const view = makeView(azDeg, elDeg), { N, RIGHT, P2 } = view;
  const del = (...o) => { for (const x of o) { try { x && x.delete(); } catch { /* already freed */ } } };
  const camera = new R.ProjectionCamera(N.map((x) => x * 5000), N, RIGHT);
  let lines, sharp = null;
  try {
    if (!hlr || (hlr.smooth !== false && !hlr.dropSharpIn && !hlr.dropEdges)) {                               // hlr только с occTol — обычная проекция
      const { visible, hidden } = R.drawProjection(solid, camera);
      try { lines = drawingPolylines(visible); } finally { del(visible, hidden); }
    } else {
      const oc = R.getOC(), hl = new oc.HLRBRep_Algo(); let pj = null, h = null;
      try {
        hl.Add(solid.wrapped, 0);
        pj = new oc.HLRAlgo_Projector(camera.wrapped); hl.Projector(pj); hl.Update(); hl.Hide();
        h = new oc.HLRBRep_HLRToShape(hl);
        // компаунд рёбер -> полилинии; и компаунд, и его рёбра (обёртки replicad) освобождаются сразу
        const conv = (sh) => {
          if (sh.IsNull()) { del(sh); return []; }
          const c = R.cast(sh), es = c.edges;
          try { return es.map((e) => { oc.BRepLib.BuildCurves3d(e.wrapped); return edgePolyline(e); }); } finally { del(...es, c); }
        };
        sharp = conv(h.VCompound());
        lines = [...(hlr.smooth === false ? [] : conv(h.Rg1LineVCompound())), ...conv(h.OutLineVCompound())];
      } finally { del(h, pj, hl); }
    }
  } finally { del(camera); }
  if (sharp) { lines = [...sharp, ...lines]; }
  const rawLines = lines, rawSharp = sharp;
  // самопроверка проекции по вершинам сетки m (сдвиг линий к опорным вершинам, отбор рёбер, проверка крайних вершин)
  const verify = (m) => {
    let lines = rawLines, sharp = rawSharp;
    let nSharp = sharp ? sharp.length : 0;                                                 // острые рёбра идут первыми в lines
    // reference projection of the true model vertices (mesh vertices of a polyhedron = its vertices)
    const ref = [];
    for (let i = 0; i < m.vertices.length; i += 3) ref.push(P2(m.vertices[i], m.vertices[i + 1], m.vertices[i + 2]));
    const ext = (pts) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of pts) { if (p[0] < a) a = p[0]; if (p[1] < b) b = p[1]; if (p[0] > c) c = p[0]; if (p[1] > d) d = p[1]; } return [a, b, c, d]; };
    const rb = ext(ref), db = ext(lines.flat());
    const err = [rb[2] - rb[0] - (db[2] - db[0]), rb[3] - rb[1] - (db[3] - db[1])];
    const shift = [rb[0] - db[0], rb[1] - db[1]];
    lines = lines.map((pl) => pl.map((p) => [p[0] + shift[0], p[1] + shift[1]]));
    if (sharp && hlr.dropSharpIn) {                                                       // острые рёбра внутри зоны — убрать (силуэты не трогаем)
      // один бокс [[x0,y0,z0],[x1,y1,z1]] или список боксов
      const boxes = Array.isArray(hlr.dropSharpIn[0][0]) ? hlr.dropSharpIn : [hlr.dropSharpIn];
      const ins = boxes.map(([a, b]) => inHull(hull2([0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => P2(i ? b[0] : a[0], j ? b[1] : a[1], k ? b[2] : a[2])))))));
      const keep = lines.map((pl, i) => i >= sharp.length || !ins.some((inside) => pl.every(inside)));
      nSharp = keep.slice(0, sharp.length).filter(Boolean).length;
      lines = lines.filter((_, i) => keep[i]);
    }
    if (sharp && hlr.dropEdges) {
      // dropEdges: [{ a, b, n1, n2 }] — 3D-рёбра (вертикали живой кромки) между почти касательными гранями: не рисовать,
      // если обе грани смотрят в одну сторону (не силуэт); линия убирается, только если целиком лежит на проекции ребра
      const dot = (n) => n[0] * N[0] + n[1] * N[1] + n[2] * N[2];
      const segs = hlr.dropEdges.filter((e) => (dot(e.n1) > 0) === (dot(e.n2) > 0)).map((e) => [P2(...e.a), P2(...e.b)]);
      const dseg = (q, [a, b]) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2)) : 0; return Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]); };
      lines = lines.filter((pl, i) => i >= nSharp || !segs.some((sg) => pl.every((q) => dseg(q, sg) < 0.05)));
    }
    // mirror/orientation check: each extreme model vertex (min/max x, min/max y) must coincide with a visible line end point
    const ends = lines.flatMap((pl) => [pl[0], pl[pl.length - 1]]);
    // curved edges (e.g. cylinders) are sampled polylines: an extreme mesh vertex on a circle lies on the curve, not at its end point
    const segD = (q, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2)) : 0; return Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]); };
    const curves = lines.filter((pl) => pl.length > 2);
    const onCurve = (q) => curves.some((pl) => pl.some((p, i) => i > 0 && segD(q, pl[i - 1], p) < 0.2));
    const near = (q) => ends.some((e) => Math.hypot(e[0] - q[0], e[1] - q[1]) < 0.05) || onCurve(q);
    const extremeOK = [0, 1].every((c) => [rb[c], rb[c + 2]]                       // min/max опорных вершин = их габарит rb
      .every((v) => ref.filter((p) => Math.abs(p[c] - v) < 1e-6).some(near)));
    const checks = { extentErr: err.map((e) => +e.toFixed(4)), extremeVerticesMatch: extremeOK, lineCount: lines.length };
    // curved edges are drawn as 48-point polylines and the reference mesh is tessellated (0.1 mm): their extents may differ by a fraction of a mm
    const tolE = curves.length ? 1 : 0.05;
    if (Math.abs(err[0]) > tolE || Math.abs(err[1]) > tolE || !extremeOK) throw new Error("replicad projection does not match reference camera: " + JSON.stringify(checks));
    return { lines, checks };
  };
  // одна сетка тела (render/mesh.js): опорные вершины для самопроверки + окклюдер размерных линий (+ проверка тела в pipeline).
  // Если с общей (0,5 мм) сеткой самопроверка не сходится (крайняя вершина грубой сетки на кривой поверхности не попадает
  // на нарисованный силуэт, напр. кольца 0118), — повтор с прежней точной сеткой 0,1 мм: чертёж как раньше.
  let m = mesh || meshOf(solid, meshOptions(hlr)), v;
  try { v = verify(m); }
  catch (e) { if (m.opts && m.opts.tolerance <= FINE.tolerance) throw e; m = meshOf(solid, FINE); v = verify(m); }
  return { lines: v.lines, P2, N, checks: v.checks, mesh: m, occ: makeOccluder(m, P2, N, !!(hlr && hlr.occTol)) };
}

/**
 * Проекция стола со слэбом по частям: столешница (HLR живого края — самая дорогая часть, 0,1–0,9 с) и ножки проецируются отдельно.
 * Все ножки ниже низа столешницы (z <= z0), вид сверху (N.z > 0): точка ножки и точка столешницы в одной точке экрана — столешница всегда
 * ближе к зрителю. Значит, ножки столешницу не закрывают, а линии ножек видны ровно вне экранного контура столешницы (clipOutside по её сетке:
 * грани живого края плоские, сетка точна). Если условие не выполняется — null (обычная проекция целиком).
 * Проекция столешницы кэшируется (cache: Map) по её параметрам topKey: правка ножек, в том числе высоты (столешница лишь сдвигается —
 * в ортогональной проекции это сдвиг линий на P2(0,0,dz)), HLR слэба не повторяет.
 * split: { top, rest: [тела], topKey, z0, hlrTop, hlrRest, cache }
 */
export function projectSplit(split, azDeg, elDeg) {
  const { top, rest, topKey, z0, hlrTop, hlrRest, cache } = split;
  // ключ — в системе столешницы (рёбра dropEdges относительно её низа), чтобы смена высоты ножек давала попадание
  const rel = (q) => [q[0], q[1], q[2] - z0];
  const key = JSON.stringify([topKey, azDeg, elDeg, { ...hlrTop, dropEdges: (hlrTop.dropEdges || []).map((e) => ({ ...e, a: rel(e.a), b: rel(e.b) })) }]);
  const view = makeView(azDeg, elDeg), { N, P2 } = view;
  if (!(N[2] > 0) || rest.some((s) => s.boundingBox.bounds[1][2] > z0 + 0.01)) return null;
  let tp = cache && cache.get(key);
  const hit = !!tp;
  if (!tp) {
    const pr = projectSolid(top, azDeg, elDeg, hlrTop);
    tp = { lines: pr.lines, checks: pr.checks, mesh: pr.mesh, z0 };
    if (cache) { cache.delete(key); cache.set(key, tp); while (cache.size > 2) cache.delete(cache.keys().next().value); }
  }
  // кэшированная столешница — на текущую высоту
  const dz = z0 - tp.z0, [sx, sy] = P2(0, 0, dz);
  const topLines = dz ? tp.lines.map((pl) => pl.map((q) => [q[0] + sx, q[1] + sy])) : tp.lines;
  let topV = tp.mesh.vertices;
  if (dz) { topV = Array.from(topV); for (let i = 2; i < topV.length; i += 3) topV[i] += dz; }
  const comp = R.makeCompound(rest.map((s) => s.clone()));
  let rp;
  try { rp = projectSolid(comp, azDeg, elDeg, hlrRest); } finally { try { comp.delete(); } catch { /* ok */ } }
  const occTop = makeOccluder({ vertices: topV, triangles: tp.mesh.triangles }, P2, N, true);
  const lines = [...topLines, ...clipOutside(rp.lines, occTop)];
  // общая сетка (окклюдер размерных линий)
  const nv = topV.length / 3, V = Array.from(topV).concat(Array.from(rp.mesh.vertices)), T = Array.from(tp.mesh.triangles);
  for (let i = 0; i < rp.mesh.triangles.length; i++) T.push(rp.mesh.triangles[i] + nv);
  const mesh = { vertices: V, triangles: T, opts: rp.mesh.opts };
  const checks = { top: tp.checks, rest: rp.checks, topCached: hit, lineCount: lines.length };
  return { lines, P2, N, checks, mesh, occ: makeOccluder(mesh, P2, N, !!((hlrRest && hlrRest.occTol) || (hlrTop && hlrTop.occTol))) };
}
