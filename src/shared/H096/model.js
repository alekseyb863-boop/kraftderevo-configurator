// H096 Подстолье Н096 (заказ 835): 2 ножки Н028 + 2 лонжерона. мм, Z вверх, основание на Z=0, по центру в XY.
//
// ОСИ. X — длина, Y — ширина, Z — вверх.
// НОЖКА Н028 у каждого торца длины: торцевая прямоугольная рама по ширине (2 стойки, верхняя и нижняя перемычки)
//   и внутренняя стойка посередине ширины, сдвинутая к центру стола. Глубина ножки LEG_DEPTH = 230 мм —
//   от наружной грани торцевой рамы до внутренней грани внутренней стойки.
//   Внутренняя стойка соединена с серединой нижней перемычки короткой перемычкой вдоль длины и с серединой
//   верхней перемычки такой же перемычкой: в плане сверху и снизу это «Т».
// ЛОНЖЕРОНЫ идут вдоль длины сверху и связывают ножки. Профиль квадратный по стороне a (умолчание 30×30):
//   прямоугольный профиль берётся по первой цифре, как в черновике модели.
//
// S «Отступ от края» — как у Н114 (ползунок, шаг 5, умолчание 100, если оно помещается, иначе 0).
//   На сколько каждый лонжерон отступает от своего длинного края ножки: от Y = −D/2 для первого, от Y = +D/2 для второго.
//   S = 0 — лонжероны вровень с наружными гранями рам (наружная грань лонжерона = наружная грань стойки).
//   Лонжерон всегда упирается торцом во внутреннюю грань верхней зоны ножки (стойки при S = 0, верхняя перемычка при S > 0).
//
// ОГРАНИЧЕНИЕ. Внутренняя стойка и верхняя перемычка «Т» занимают Y ∈ [−a/2, a/2] наверху (z ∈ [H − a, H]), там же, где лонжероны.
//   Между лонжероном и этой средней деталью остаётся зазор g ≥ GAP_MIN = 20 мм (тот же зазор, что у Н114):
//     D/2 − S − a − a/2 ≥ GAP_MIN  ⇒  S ≤ (D − 3a − 2·GAP_MIN)/2
//     s_max = ⌊(D − 3a − 2·GAP_MIN)/2⌋.
//   При умолчаниях D = 710, профиль 30×30: s_max = ⌊(710 − 90 − 40)/2⌋ = 290 мм, поэтому умолчание Н114 (100) помещается.
//   Минимум ширины 400 и самый широкий профиль 80×40 дают s_max = 60 ≥ 0, так что зазор выполним при любом профиле из списка.
// Всё сливается в ОДНО тело (fuseAll): внешние углы общие, швов нет.
import { box } from "../lib/model.js";
import { PROFILES, range, profileCtl, colorCtl, findIn, baseNormalize } from "../lib/params.js";
import { dim } from "../render/dimhelpers.js";

export const GAP_MIN = 20;
const LEG_DEPTH = 230;   // глубина ножки Н028: от наружной грани торцевой рамы до внутренней грани внутренней стойки
const prof = (p) => findIn(PROFILES, p.profile);
/** max «Отступ от края» for the given width and profile side */
export const maxOffset = (D, a) => Math.floor((D - 3 * a - 2 * GAP_MIN) / 2);

const D_DEF = 710, A_DEF = 30, H114_S = 100;
const S_DEF = maxOffset(D_DEF, A_DEF) >= H114_S ? H114_S : 0;
const D_MAX = 1200;
const S_MAX = maxOffset(D_MAX, Math.min(...PROFILES.map((r) => r.a)));
const controls = [range("L", "Длина", 600, 3000, 10, 1500), range("D", "Ширина", 400, D_MAX, 10, D_DEF), range("H", "Высота", 300, 1100, 10, 710),
  range("S", "Отступ от края", 0, S_MAX, 5, S_DEF), profileCtl("30x30", "profile", "Профиль"), colorCtl("Черный")];

export const spec = {
  id: "H096", type: "Подстолье", category: "Подстолья", name: "Подстолье Н096", about: "Подстолье: 2 ножки Н028 и 2 лонжерона", controls,
  normalize(raw) {
    const { p, warnings } = baseNormalize(controls, raw), a = prof(p).a, max = Math.max(0, maxOffset(p.D, a));
    if (p.S > max) {
      warnings.push(`«Отступ от края»: максимум при ширине ${p.D} мм и профиле ${prof(p).label} — ${max} мм (до внутренней стойки и верхней перемычки «Т» остаётся зазор ${GAP_MIN} мм): ${p.S} → ${max} мм.`);
      p.S = max;
    }
    return { p, warnings };
  },
  /** derived numbers: max offset and the gap from a longeron to the centre post / top T-bar */
  derive: (p) => { const a = prof(p).a; return { maxOffset: maxOffset(p.D, a), gap: p.D / 2 - p.S - 1.5 * a }; },
  parts(p) {
    const { a: A } = prof(p), { L, D, H, S } = p, hx = L / 2, hy = D / 2, out = [];
    for (const sx of [-1, 1]) {
      const X = (d) => sx * (hx - d);                                   // расстояние d от наружного торца, знак по стороне
      const xa = X(0), xb = X(A);                                      // торцевая рама: толщина A вдоль длины
      const x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
      for (const sy of [-1, 1]) { const y0 = sy < 0 ? -hy : hy - A, y1 = y0 + A; out.push(box(x0, x1, y0, y1, 0, H)); }   // 2 стойки рамы
      out.push(box(x0, x1, -hy + A, hy - A, 0, A));                                                                     // нижняя перемычка рамы
      out.push(box(x0, x1, -hy + A, hy - A, H - A, H));                                                                 // верхняя перемычка рамы
      const ia = X(LEG_DEPTH - A), ib = X(LEG_DEPTH);                                                                   // внутренняя стойка
      out.push(box(Math.min(ia, ib), Math.max(ia, ib), -A / 2, A / 2, 0, H));
      const ca = X(A), cb = X(LEG_DEPTH - A);                                                                           // перемычки «Т»
      out.push(box(Math.min(ca, cb), Math.max(ca, cb), -A / 2, A / 2, 0, A));                                           // нижняя
      out.push(box(Math.min(ca, cb), Math.max(ca, cb), -A / 2, A / 2, H - A, H));                                       // верхняя, к середине верхней перемычки рамы
    }
    for (const sy of [-1, 1]) {                                                                                         // лонжероны: S = 0 — вровень с наружными гранями
      const y0 = sy < 0 ? -hy + S : hy - S - A, y1 = y0 + A;
      out.push(box(-hx + A, hx - A, y0, y1, H - A, H));
    }
    return out;
  },
  expectBBox: (p) => [p.L, p.D, p.H],
  view: { az: 30, el: 22 }, layout: "table",
  dims(p, k = 1) {
    const { L, D, H } = p, hx = L / 2, hy = D / 2, O = 130 * k;
    return [dim([-hx, -hy, 0], [hx, -hy, 0], `${L} мм`, [0, -O, 0]), dim([hx, -hy, 0], [hx, hy, 0], `${D} мм`, [O, 0, 0]), dim([-hx, -hy, 0], [-hx, -hy, H], `${H} мм`, [-O, 0, 0])];
  },
  textLines: (p) => ["Подстолье Н096", `Профиль ${prof(p).label} мм`, `Цвет: ${p.color}`, `Длина: ${p.L} мм`, `Ширина: ${p.D} мм`, `Высота: ${p.H} мм`, `Отступ от края: ${p.S} мм`],
};
