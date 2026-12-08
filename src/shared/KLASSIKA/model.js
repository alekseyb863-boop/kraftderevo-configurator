// KLASSIKA Подстолье «Классика» (арт. Н018, 0130): две ножки Н027-1 без верхней галки + нижний лонжерон + верхняя рамка. мм, Z вверх, по центру в XY.
//
// ОСИ. X — длина (вдоль лонжерона), Y — ширина, Z — вверх. Профиль a×b как у Н027-1: a — размер «в глубину» (в плане), b — в плоскости рамы.
//
// НОЖКА = крыло Н027-1 (трапеция, согнутая по вертикальной оси в «V»; α — половина угла «V», внутренний угол галки 180° − 2α).
//   Верхняя перекладина (галка) отсечена горизонтальной плоскостью z = h = H − b: остаются нижняя перекладина-«V» и две наклонные стойки
//   с плоскими торцами. Вершина «V» нижней перекладины смотрит к центру стола, стойки — к торцам; каждая стойка наклонена наружу
//   в плоскости своего крыла, т.е. в плане сразу в двух направлениях (по длине и по ширине).
//   «Ширина низа» WB — как у Н027-1: хорда между внешними (задними) углами торцов нижней перекладины.
//   «Глубина галки» D — глубина нижнего «V» в плане: от внешней вершины до линии внешних (задних) углов торцов нижней перекладины.
//     Это первый член формулы глубины Н027-1, C = (ширина/2)·tg α + t·cos α: здесь без t·cos α, потому что мерим саму галку
//     (до задней кромки), а не габарит целой ножки до внутреннего переднего угла перекладины.  D = (WB/2)·tg α  ⇒  α = arctg(2D/WB).
//     При D = 140, WB = 400: α = 35.0° (как у Н027-1 по умолчанию).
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
//   ⇒ U = (WT/2 − a/2)/c + a s/(c + s),   q = WT/2 + U (s − c) + a c,   CE = BD = a/2 − a s c/(s + c).
//   Поворот торца в плане: кромка BC идёт под углом α к длине стола (плоскость крыла — под α к торцу рамки).
//   Стойка в плоскости крыла: от u = WB/(2c) на полу до u = U на высоте h.
//   Торец и тело стойки сразу под рамкой (на высоту профиля) должны целиком лежать в материале рамки — между наружным
//   и внутренним контурами (допуск 0,1 мм), ничего не торчит в проём. Если не получается, или условие A ∈ BC и CE = BD
//   не выполняется, или лонжерон слишком короткий — возвращается error, значение D не подрезается.
// Всё сливается в ОДНО тело (fuseAll + simplify).
import { frame, box, innerPolygon, free } from "../lib/model.js";
import { PROFILES, range, profileCtl, colorCtl, findIn, baseNormalize } from "../lib/params.js";
import { dim, dimAB } from "../render/dimhelpers.js";
import { frameMembers, sum } from "../lib/length.js";

const D2R = Math.PI / 180, MAX_ALPHA = 75, MIN_EDGE = 12, MIN_BEAM = 100, FIT_TOL = 0.1;

/** точка в материале рамки (наружный прямоугольник минус внутренний проём), допуск FIT_TOL */
function inFrame(p, a, L, WT) {
  if (p.dX < -FIT_TOL || p.dY < -FIT_TOL || p.dX > L + FIT_TOL || p.dY > WT + FIT_TOL) return false;
  return !(p.dX > a + FIT_TOL && p.dY > a + FIT_TOL);
}
function segHitsOpening(p, q, a) {
  const thr = a + FIT_TOL, tSpan = (u0, u1) => {
    if (Math.abs(u1 - u0) < 1e-12) return u0 > thr ? [0, 1] : [1, 0];
    const t = (thr - u0) / (u1 - u0);
    return u1 > u0 ? [Math.max(0, t), 1] : [0, Math.min(1, t)];
  };
  const [x0, x1] = tSpan(p.dX, q.dX), [y0, y1] = tSpan(p.dY, q.dY);
  return Math.max(x0, y0) < Math.min(x1, y1) - 1e-12;
}
function pointInConvex(p, pts) {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const cr = (b.dX - a.dX) * (p.dY - a.dY) - (b.dY - a.dY) * (p.dX - a.dX);
    if (Math.abs(cr) <= FIT_TOL * Math.hypot(b.dX - a.dX, b.dY - a.dY)) continue;   // на ребре — ещё материал
    const s = Math.sign(cr);
    if (!sign) sign = s; else if (s !== sign) return false;
  }
  return pts.length > 0;
}
/** выпуклый многоугольник целиком в материале рамки (вершины, рёбра и внутренний угол проёма) */
function polyInFrame(pts, a, L, WT) {
  if (!pts.every((p) => inFrame(p, a, L, WT))) return false;
  for (let i = 0; i < pts.length; i++) if (segHitsOpening(pts[i], pts[(i + 1) % pts.length], a)) return false;
  if (pointInConvex({ dX: a + 2 * FIT_TOL, dY: a + 2 * FIT_TOL }, pts)) return false;   // внутренний угол проёма внутри многоугольника
  return true;
}

const controls = [range("L", "Длина", 800, 3000, 10, 1200), range("WT", "Ширина верха", 400, 1000, 10, 610), range("WB", "Ширина низа", 200, 1000, 10, 400),
  range("D", "Глубина галки", 40, 600, 1, 140), range("H", "Высота", 400, 1100, 10, 710), profileCtl("50x25"), colorCtl("черный")];
const prof = (p) => findIn(PROFILES, p.profile);

/** (L, WT, WB, H, D, profile) -> geometry of one corner, or { error } */
export function derive({ L, WT, WB, H, D }, a, b) {
  const al = Math.atan((2 * D) / WB), alphaDeg = al / D2R, c = Math.cos(al), s = Math.sin(al), h = H - b;
  const fail = (error, extra = {}) => ({ error, alphaDeg, galkaDeg: 180 - 2 * alphaDeg, c, s, h, ...extra });
  if (!(D > 0 && WB > 0 && WT > 0 && L > 0 && H > 0)) return fail("размеры должны быть положительными");
  // у квадратного профиля наклонная стойка в плане (a × b/cos) не помещается под рамкой шириной a: конструкция строится только на прямоугольных профилях
  if (a <= b) return fail("Подстолье Классика не строится на квадратном профиле: наклонная стойка не помещается под рамкой. Выберите прямоугольный профиль (40×20 … 80×40).");
  if (alphaDeg > MAX_ALPHA) return fail(`При такой глубине галки и ширине низа угол «V» получается больше ${MAX_ALPHA}°`);
  const U = (WT / 2 - a / 2) / c + (a * s) / (c + s), q = WT / 2 + U * (s - c) + a * c, CE = a / 2 - (a * s * c) / (s + c);
  const lb = WB / (2 * c), Xa = L / 2 - q, k = (U - lb) / h, lean = Math.atan(k), w = b / Math.cos(lean);
  const Hv = h + b + 20, ltv = lb + k * Hv, um = a * Math.tan(al);
  const outer = [[-5, 0], [lb, 0], [ltv, Hv], [-5, Hv]], inner = innerPolygon(outer, [b, b, b, b], [3]);
  const B = { dX: q - U * s, dY: WT / 2 - U * c }, C = { dX: q - U * s - a * c, dY: WT / 2 - U * c + a * s };
  const B2 = { dX: B.dX + w * s, dY: B.dY + w * c }, C2 = { dX: C.dX + w * s, dY: C.dY + w * c };
  const Bot = { dX: q - lb * s, dY: WT / 2 - lb * c };
  const g = { alpha: al, alphaDeg, galkaDeg: 180 - 2 * alphaDeg, c, s, h, U, q, CE, lb, Xa, lean, leanDeg: lean / D2R, w, um, outer, inner,
    B, C, B2, C2, Bot, beam: 2 * Xa };
  const tA = s + c > 0 ? c / (s + c) : -1;
  const ceEq = Math.abs(B.dY - C.dX) < 0.05 && Math.abs(B.dY - CE) < 0.05;
  if (!(tA > 0 && tA < 1) || !ceEq) return fail("При такой глубине галки стойка не стыкуется с рамкой", g);
  // Торец и участок стойки сразу под рамкой (на толщину профиля b) должны целиком лежать в материале рамки:
  // между наружным и внутренним контурами, допуск 0,1 мм. Условия A ∈ BC и CE = BD однозначно задают U и q при данном α,
  // другого положения стыка, которое удовлетворяло бы правилу, нет.
  const add = (p, u) => ({ dX: p.dX + u * s, dY: p.dY + u * c });
  const du = k * b;                                                                   // сдвиг сечения вниз на высоту рамки, вглубь по u
  const top = [B, C, C2, B2], under = top.map((p) => add(p, du)), swept = [B2, C2, add(C2, du), add(B2, du)];
  const outBot = Bot.dX < -FIT_TOL || Bot.dY < -FIT_TOL || Bot.dX > L + FIT_TOL || Bot.dY > WT + FIT_TOL;
  if (![top, under, swept].every((poly) => polyInFrame(poly, a, L, WT)) || outBot || WB > WT)
    return fail("При такой глубине галки стойка выходит за пределы рамки", g);
  if (2 * Xa < MIN_BEAM) return fail("При такой глубине галки лонжерон получается короче 100 мм", g);
  if (inner[1][0] - um < MIN_EDGE || U - w - um < MIN_EDGE) return fail("При такой глубине галки профиль не помещается в галку", g);
  if (h - b < 4 * b) return fail("«Высота» слишком мала для профиля", g);
  return g;
}
const dv = (p) => { const pr = prof(p); return derive(p, pr.a, pr.b); };

export const spec = {
  id: "KLASSIKA", type: "Подстолье", category: "Подстолья", name: "Подстолье Классика",
  about: "Подстолье Классика: две ножки Н027-1 без верхней галки, лонжерон внизу и рамка сверху", controls,
  cardLabel: "Классика", cardSubtitle: "Арт. Н018, 0130", cardTooltip: ["Подстолье Классика", "Арт. Н018, 0130"],
  normalize(raw) {
    const { p, warnings } = baseNormalize(controls, raw);
    const err = dv(p).error;
    if (err) warnings.push(err);                    // значение «Глубина галки» не подрезаем: ошибка остаётся на экране
    return { p, warnings };
  },
  derive: (p) => dv(p),
  parts(p) {
    const pr = prof(p), { a, b } = pr, g = dv(p), { L, WT, H } = p;
    if (g.error) throw new Error(g.error);
    const wing = frame(g.outer, [b, b, b, b], -a, 0, [3]);                                       // Н027-1 wing, top bar above the cut
    const rot = wing.rotate(-g.alphaDeg, [0, 0, 0], [0, 0, 1]); free(wing);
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
    const u0 = (a / 2) * Math.tan(g.alpha), post = Math.hypot(g.U - g.lb, g.h);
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
  textLines: (p) => ["Подстолье Классика", `Профиль ${prof(p).label} мм`, `Цвет: ${p.color}`, `Длина: ${p.L} мм`, `Ширина верха: ${p.WT} мм`, `Ширина низа: ${p.WB} мм`, `Высота: ${p.H} мм`],
};
