// KLASSIKA Подстолье «Классика» (арт. Н018, 0130): две ножки Н027-1 без верхней галки + нижний лонжерон + верхняя рамка. мм, Z вверх, по центру в XY.
//
// ОСИ. X — длина (вдоль лонжерона), Y — ширина, Z — вверх. Профиль a×b как у Н027-1: a — размер «в глубину» (в плане), b — в плоскости рамы.
//
// НОЖКА = крыло Н027-1 (трапеция, согнутая по вертикальной оси в «V»; α — половина угла «V», внутренний угол галки 180° − 2α).
//   Верхняя перекладина (галка) отсечена горизонтальной плоскостью z = h = H − b: остаются нижняя перекладина-«V» и две наклонные стойки
//   с плоскими торцами. Вершина «V» нижней перекладины смотрит к центру стола, стойки — к торцам; каждая стойка наклонена наружу
//   в плоскости своего крыла, т.е. в плане сразу в двух направлениях (по длине и по ширине). α = 35° (галка 110°, как у Н027-1 по умолчанию).
//   «Ширина низа» WB — как у Н027-1: хорда между внешними (задними) углами торцов нижней перекладины.
//
// РАМКА: L × WT по наружному контуру, профиль лёжа (в плане a, по высоте b), z ∈ [h, H]. Лонжерон: тот же профиль лёжа на полу,
//   между вершинами «V» двух ножек, по оси ширины.
//
// СТЫК СТОЙКИ И РАМКИ (вид сверху, один угол, F — наружный угол рамки):
//   A — центр углового квадрата a×a рамки (пересечение диагоналей): на a/2 от обеих наружных сторон.
//   Торец стойки — прямоугольник; «касательная грань» BC — его наружная кромка (торец крыла, u = U), B — внешний угол крыла (v = 0),
//   C — внутренний (v = −a). Условия: A лежит на прямой BC; CE = BD, где CE — расстояние от C до торцевой стороны рамки (∥ DF),
//   BD — от B до продольной стороны (∥ EF).
//   В координатах угла (dX — от торцевой стороны, dY — от продольной), c = cos α, s = sin α, q — от торца рамки до вершины «V»:
//     B: dX = q − U s,          dY = WT/2 − U c
//     C: dX = q − U s − a c,    dY = WT/2 − U c + a s
//   A на BC:  U = (q − a/2) s + (WT/2 − a/2) c;   CE = BD:  WT/2 − U c = q − U s − a c.
//   ⇒ U = (WT/2 − a/2)/c + a s/(c + s),   q = WT/2 + U (s − c) + a c,   CE = BD = a/2 − a s c/(s + c)  (не зависит от размеров стола).
//   Поворот торца в плане: кромка BC идёт под углом α к длине стола (плоскость крыла — под α к торцу рамки).
//   Стойка в плоскости крыла: от u = WB/(2c) на полу до u = U на высоте h.
// Всё сливается в ОДНО тело (fuseAll + simplify): ничего не выступает за наружный контур рамки (B и C на CE внутри от сторон).
import { frame, box, innerPolygon, free } from "../lib/model.js";
import { PROFILES, range, profileCtl, colorCtl, findIn, baseNormalize, relax } from "../lib/params.js";
import { dim, dimAB } from "../render/dimhelpers.js";
import { frameMembers, sum } from "../lib/length.js";

const D2R = Math.PI / 180, ALPHA = 35, MIN_EDGE = 12, MIN_BEAM = 100;
const controls = [range("L", "Длина", 800, 3000, 10, 1200), range("WT", "Ширина верха", 400, 1000, 10, 610), range("WB", "Ширина низа", 200, 1000, 10, 400),
  range("H", "Высота", 400, 1100, 10, 710), profileCtl("50x25"), colorCtl("черный")];
const prof = (p) => findIn(PROFILES, p.profile);

/** (L, WT, WB, H, profile) -> geometry of one corner, or { error } */
export function derive({ L, WT, WB, H }, a, b) {
  const al = ALPHA * D2R, c = Math.cos(al), s = Math.sin(al), h = H - b;
  const U = (WT / 2 - a / 2) / c + (a * s) / (c + s), q = WT / 2 + U * (s - c) + a * c, CE = a / 2 - (a * s * c) / (s + c);
  const lb = WB / (2 * c), Xa = L / 2 - q, k = (U - lb) / h, Hv = h + b + 20, ltv = lb + k * Hv, um = a * Math.tan(al);
  const outer = [[-5, 0], [lb, 0], [ltv, Hv], [-5, Hv]], inner = innerPolygon(outer, [b, b, b, b], [3]);
  const lean = Math.atan(k), w = b / Math.cos(lean), uInTop = U - w;
  const g = { alphaDeg: ALPHA, galkaDeg: 180 - 2 * ALPHA, c, s, h, U, q, CE, lb, Xa, lean, leanDeg: lean / D2R, w, um, outer, inner,
    B: { dX: q - U * s, dY: WT / 2 - U * c }, C: { dX: q - U * s - a * c, dY: WT / 2 - U * c + a * s }, beam: 2 * Xa };
  if (2 * Xa < MIN_BEAM) return { ...g, error: `«Длина» слишком мала: лонжерон короче ${MIN_BEAM} мм` };
  if (inner[1][0] - um < MIN_EDGE || uInTop - um < MIN_EDGE) return { ...g, error: "стойки слишком близко к вершине «V»: профиль не помещается" };
  if (h - b < 4 * b) return { ...g, error: "«Высота» слишком мала для профиля" };
  return g;
}
const dv = (p) => { const pr = prof(p); return derive(p, pr.a, pr.b); };

export const spec = {
  id: "KLASSIKA", type: "Подстолье", category: "Ножки и опоры", name: "Подстолье «Классика»",
  about: "Подстолье «Классика»: две ножки Н027-1 без верхней галки, лонжерон внизу и рамка сверху", controls,
  cardLabel: "Классика", cardSubtitle: "Арт. Н018, 0130", cardTooltip: ["Подстолье «Классика»", "Арт. Н018, 0130"],
  normalize(raw) {
    const { p, warnings } = baseNormalize(controls, raw);
    relax(p, controls, (q) => !dv(q).error, [["L", 10], ["WB", -10], ["WT", 10], ["H", 10]], warnings, "иначе подстолье не строится");
    return { p, warnings };
  },
  derive: (p) => dv(p),
  parts(p) {
    const pr = prof(p), { a, b } = pr, g = dv(p), { L, WT, H } = p;
    const wing = frame(g.outer, [b, b, b, b], -a, 0, [3]);                                       // Н027-1 wing, top bar above the cut
    const rot = wing.rotate(-ALPHA, [0, 0, 0], [0, 0, 1]); free(wing);
    const keep = box(0, 5000, -5000, 5000, -10, g.h + 1), cut = rot.intersect(keep); free(rot, keep);   // mitre x = 0, galka cut at z = h (+1 into the frame)
    const leg0 = cut.fuse(cut.clone().mirror("YZ", [0, 0, 0])).simplify(); free(cut);
    const legR = leg0.rotate(90, [0, 0, 0], [0, 0, 1]).translate([g.Xa, 0, 0]); free(leg0);       // apex inward, posts towards +X end
    const legL = legR.clone().mirror("YZ", [0, 0, 0]);
    const e = a / (2 * g.c);                                                                      // beam ends inside the bottom «V»
    const beam = box(-g.Xa - e, g.Xa + e, -a / 2, a / 2, 0, b);
    const o = box(-L / 2, L / 2, -WT / 2, WT / 2, g.h, H), i = box(-L / 2 + a, L / 2 - a, -WT / 2 + a, WT / 2 - a, g.h - 1, H + 1), top = o.cut(i); free(o, i);
    return [legR, legL, beam, top];
  },
  /** метраж: 4 крыла (нижняя полуперекладина + стойка), лонжерон, рамка по оси */
  profileLength(p) {
    const { a, b } = prof(p), g = dv(p); if (g.error) return 0;
    const u0 = (a / 2) * Math.tan(ALPHA * D2R), post = Math.hypot(g.U - g.lb, g.h);
    const bottom = g.lb - u0 - b / 2, beam = 2 * g.Xa;
    return 4 * (bottom + post) + beam + 2 * (p.L - a) + 2 * (p.WT - a);
  },
  expectBBox: (p) => [p.L, p.WT, p.H],
  view: { az: 30, el: 22 }, layout: "table", shaded: true, auto: true,
  dims(p, k = 1) {
    const { L, WT, WB, H } = p, g = dv(p), hx = L / 2, hy = WT / 2, O = 110 * k, xb = g.Xa + g.lb * g.s;
    return [dim([-hx, hy, H], [hx, hy, H], `${L} мм`, [0, 0, O]), dim([hx, -hy, H], [hx, hy, H], `${WT} мм`, [O, 0, 0]),
      dimAB([xb, -WB / 2, 0], [xb, WB / 2, 0], [hx + O, -WB / 2, 0], [hx + O, WB / 2, 0], `${WB} мм`),
      dim([-hx, -hy, 0], [-hx, -hy, H], `${H} мм`, [-O, 0, 0])];
  },
  textLines: (p) => ["Подстолье «Классика» Н018, 0130", `Профиль ${prof(p).label} мм`, `Цвет: ${p.color}`, `Длина: ${p.L} мм`, `Ширина верха: ${p.WT} мм`, `Ширина низа: ${p.WB} мм`, `Высота: ${p.H} мм`],
};
