// H099 Подстолье целиком: как 0320 (две верхние балки-царги, без нижней балки), но ножки — не трапеции, а две ножки Н027-1 («V» в плане),
// повёрнутые вершиной «V» (острием угла) друг к другу, к центру. мм, Z вверх, по центру в XY, основание на Z = 0.
//
// ОСИ. X — длина (вдоль балок), Y — ширина, Z — вверх.
// НОЖКА: Н027-1 без изменений (src/shared/H027-1): «Ширина верха» WT, «Ширина низа» WB, «Глубина» D (габарит ножки по X), высота H, профиль a×b.
//   Левая ножка занимает x ∈ [0, D] (острие «V» на x = D, торцы крыльев у x ≈ 0), правая — зеркально, x ∈ [L − D, L].
//   Поворот как у Н027-1 в «Столах»: левая −90°, правая +90°. Размер «Длина» L — от наружной кромки левой ножки до наружной правой.
// БАЛКИ (царги): профиль лёжа (ширина по Y = ra, высота по Z = rb), верх вровень с верхом ножек; две балки вдоль длины,
//   y ∈ [S, S + ra] и [WT − S − ra, WT − S] от краёв верха (как у 0320). Торец балки — на передней (обращённой к торцу стола) грани
//   верхней перекладины «V» (по линии этой грани, заподлицо), дальше балка идёт сквозь перекладину к центру и до такой же грани другой ножки;
//   у самого края (S = 0) торец следует косому торцу крыла. Всё сливается в ОДНО тело (fuseAll + simplify).
// Ограничения: как у Н027-1 (derive), L − 2·D ≥ MIN_BEAM; S ≤ ⌊(WT − 2·ra − GAP_MIN)/2⌋ (зазор между балками ≥ 20 мм).
import { draw } from "replicad";
import { PROFILES, range, profileCtl, colorCtl, findIn, baseNormalize } from "../lib/params.js";
import { free, fuseAll } from "../lib/model.js";
import { dim, dimAB } from "../render/dimhelpers.js";
import { frameMembers, sum } from "../lib/length.js";
import { spec as LEG, derive as legDerive } from "../H027-1/model.js";

export const GAP_MIN = 20, MIN_BEAM = 100;
const prof = (p) => findIn(PROFILES, p.profile);
const rprof = (p) => findIn(PROFILES, p.railProfile);
export const maxOffset = (W, a) => Math.floor((W - 2 * a - GAP_MIN) / 2);
const controls = [range("L", "Длина", 600, 3000, 10, 1600), range("WT", "Ширина верха", 200, 1000, 10, 800), range("WB", "Ширина низа", 150, 1000, 10, 500),
  { ...range("D", "Глубина", 60, 800, 1, 330), under: "galka" },
  range("H", "Высота", 300, 1100, 10, 710), range("S", "Отступ от края", 0, 460, 5, 100), profileCtl("60x30", "profile", "Профиль подстолья", PROFILES),
  profileCtl("60x30", "railProfile", "Профиль царг", PROFILES), colorCtl("черный")];
const legParams = (p) => ({ WT: p.WT, WB: p.WB, D: p.D, H: p.H, profile: p.profile, color: p.color });
const dv = (p) => { const pr = prof(p), g = legDerive({ A: p.WT, B: p.WB, C: p.D, H: p.H }, pr.a, pr.b); return g.error ? g : p.L - 2 * p.D < MIN_BEAM ? { error: `«Длина» слишком мала: между ножками должно остаться не меньше ${MIN_BEAM} мм` } : g; };
/** передняя (к торцу стола) кромка верхней перекладины «V» в плане: x от торца ножки (x = 0) для |y| ≤ WT/2 */
function frontX(g, t, y) {
  const Yfi = g.plan.frontInner[0], tan = Math.tan(g.alpha);
  if (y <= Yfi) return tan * (Yfi - y);
  return t * Math.cos(g.alpha) * (y - Yfi) / (g.halfA - Yfi);          // косой торец крыла
}

export const spec = {
  id: "H099", type: "Подстолье", category: "Подстолья", name: "Подстолье Н099", about: "Подстолье целиком: 2 ножки Н027-1 («V» в плане, вершинами друг к другу) и 2 верхние балки, без нижней балки", controls,
  normalize(raw) {
    const { p, warnings } = baseNormalize(controls, raw), ra = rprof(p).a, lab = Object.fromEntries(controls.map((c) => [c.key, c]));
    if (p.WB > p.WT) { warnings.push(`«Ширина низа» не может быть больше ширины верха: ${p.WB} → ${p.WT} мм.`); p.WB = p.WT; }
    const ok = (q) => !dv(q).error;
    if (!ok(p)) {
      const why = dv(p).error, orig = { ...p };
      let done = false;
      for (const key of ["D", "WB", "WT", "H", "L"]) {                   // наименьшее одиночное изменение, после которого ножка строится
        const c = lab[key];
        for (let d = 1; d <= c.max - c.min && !done; d++) {
          const cand = [orig[key] - d, orig[key] + d].filter((v) => v >= c.min && v <= c.max && (key !== "WB" || v <= p.WT) && (key !== "WT" || v >= p.WB));
          const hit = cand.find((v) => ok({ ...orig, [key]: v }));
          if (hit != null) { p[key] = hit; warnings.push(`«${c.label}»: ${orig[key]} → ${hit} мм (${why}).`); done = true; }
        }
        if (done) break;
      }
      if (!done) { for (const c of controls) if (c.type === "range") p[c.key] = c.def; warnings.push("Сочетание параметров невозможно построить — возвращены размеры по умолчанию."); }
    }
    const max = maxOffset(p.WT, ra);
    if (p.S > max) {
      warnings.push(`«Отступ от края»: максимум при ширине верха ${p.WT} мм и профиле царг ${rprof(p).label} — ${max} мм (между верхними балками остаётся зазор ${GAP_MIN} мм): ${p.S} → ${max} мм.`);
      p.S = Math.max(0, max);
    }
    return { p, warnings };
  },
  derive: (p) => dv(p),
  parts(p) {
    const g = dv(p); if (g.error) throw new Error(g.error);
    const pr = prof(p), { a: ra, b: rb } = rprof(p), { L, WT, H, S } = p, t = pr.a, zb = H - rb;
    const leg = fuseAll(LEG.parts(legParams(p)));
    const left = leg.rotate(-90, [0, 0, 0], [0, 0, 1]);                                         // острие «V» к +X (к центру); x ∈ [0, D]
    const right = left.clone().mirror("YZ", [0, 0, 0]).translate([L, 0, 0]); free(leg);          // зеркало: острие к −X; x ∈ [L − D, L]
    const beam = (y1, y2) => {                                                                  // y1 < y2 — |y| от оси; балка на стороне +Y (и зеркально −Y)
      const Yfi = g.plan.frontInner[0], kink = Yfi > y1 + 1e-6 && Yfi < y2 - 1e-6;
      const lo = [[frontX(g, t, y1), y1], ...(kink ? [[0, Yfi]] : []), [frontX(g, t, y2), y2]];
      const pts = [...lo, ...lo.map(([x, y]) => [L - x, y]).reverse()];
      const mk = (sgn) => { let d = draw([pts[0][0], sgn * pts[0][1]]); for (const q of pts.slice(1)) d = d.lineTo([q[0], sgn * q[1]]); return d.close().sketchOnPlane("XY", zb).extrude(rb); };
      return [mk(1), mk(-1)];
    };
    const yo = WT / 2 - S, parts = [left, right, ...beam(yo - ra, yo)];
    return parts.map((s) => s.translate([-L / 2, 0, 0]));
  },
  /** метраж: 2 ножки Н027-1 + 2 балки (по оси, от передней грани перекладины до передней грани другой ножки) */
  profileLength(p) {
    const g = dv(p); if (g.error) return 0;
    const yc = p.WT / 2 - p.S - rprof(p).a / 2;
    return 2 * LEG.profileLength(legParams(p)) + 2 * (p.L - 2 * frontX(g, prof(p).a, yc));
  },
  expectBBox: (p) => [p.L, p.WT, p.H],
  view: { az: 30, el: 22 }, layout: "table", shaded: true, auto: true,
  dims(p, k = 1) {
    const { L, WT, WB, H, D } = p, g = dv(p), hx = L / 2, hy = WT / 2, hb = WB / 2, O = 130 * k, P = g.plan, t = prof(p).a;
    const xt = -hx + t * Math.cos(g.alpha), xb = -hx + P.botEnd[1];        // наружные задние углы торцов: верх и низ левой ножки
    return [
      dim([xt, -hy, H], [xt, hy, H], `${WT} мм`, [0, 0, O]),                                        // ширина верха — над левой ножкой
      dim([-hx, hy, H], [hx, hy, H], `${L} мм`, [0, 0, O]),                                         // длина — над дальней балкой
      dimAB([xb, -hb, 0], [xt, -hy, H], [xb - O, -hb - O, 0], [xt - O, -hy - O, H], `${H} мм`),    // высота — слева
      dim([xb, -hb, 0], [xb, hb, 0], `${WB} мм`, [-O, 0, 0]),                                       // ширина низа — у нижней перекладины левой ножки
    ];
  },
  textLines: (p) => ["Подстолье Н099", `Профиль подстолья: ${prof(p).label} мм`, `Профиль царг: ${rprof(p).label} мм`, `Цвет: ${p.color}`, `Длина: ${p.L} мм`, `Ширина верха: ${p.WT} мм`, `Ширина низа: ${p.WB} мм`, `Глубина: ${p.D} мм`, `Высота: ${p.H} мм`, `Отступ царг от края: ${p.S} мм`],
};
