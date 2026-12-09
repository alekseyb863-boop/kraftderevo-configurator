// Столы (вкладка «Столы»): столешница (как на вкладке «Столешницы») + ножки одного из артикулов вкладки «Ножки».
// Оси: X — длина столешницы, Y — ширина, Z — вверх; z = 0 — пол. Столешница: x ∈ [0, L], y ∈ [0, W], z ∈ [Hн, Hн + T] (Hн — высота ножек).
// Ширина ножки (параметр «Ширина» артикула) не задаётся: = ширина столешницы − 2 × «Отступ по ширине от края столешницы».
// «Отступ по длине от края столешницы» — расстояние от торца столешницы до наружной грани опоры (0 — вровень).
// Виды размещения:
//   pair   — 2 плоские опоры (рама в плоскости XZ артикула, глубина +Y) у торцов, поперёк ширины; деталь «сзади» (площадка, боковая рама Н028) — внутрь стола;
//   base   — подстолье целиком (Н114, Классика, Н098, Ёж): длина = L − 2·отступ по длине, ширина = W − 2·отступ по ширине, по центру под столешницей;
//   corner — 4 угловые ножки (Шпилька 3 прутка): наружный угол уголка — в углу столешницы, смещён внутрь на оба отступа.
// Окрашивание (по умолчанию выключено): при включённой галочке ножки на чертеже заливаются выбранным цветом (с освещением), иначе — белые (только линии); в тексте цвет указывается всегда.
// Отверстия ножек (окружности) на чертеже стола не рисуются.
import { fuseAll, box, free } from "../lib/model.js";
import { range, baseNormalize } from "../lib/params.js";
import { dimAB } from "../render/dimhelpers.js";
import { TOP_CONTROLS, topFills, topLines, fixTone, fixT, topSolid, topHlr } from "../STOL/model.js";
const TOP_KEYS = TOP_CONTROLS.map((c) => c.key);
import { spec as H031 } from "../H031/model.js";
import { spec as H050 } from "../H050/model.js";
import { spec as H027_1 } from "../H027-1/model.js";
import { spec as H028 } from "../H028/model.js";
import { spec as A0106 } from "../0106/model.js";
import { spec as A0090 } from "../0090/model.js";
import { spec as H105 } from "../H105/model.js";
import { spec as SHP3, PL as SHP3_ARM } from "../SHP3/model.js";
import { spec as H114 } from "../H114/model.js";
import { spec as H098 } from "../H098/model.js";
import { spec as YOZH } from "../YOZH/model.js";
import { spec as H099 } from "../H099/model.js";
import { spec as KLASSIKA } from "../KLASSIKA/model.js";

export const LEG_COLORS = [
  { id: "Черный", dark: [22, 22, 24], light: [92, 94, 98] },
  { id: "Серый", dark: [104, 107, 111], light: [184, 187, 191] },
  { id: "Белый", dark: [200, 200, 198], light: [252, 252, 250] },
  { id: "Матовое золото (RAL 1036)", dark: [112, 88, 52], light: [206, 172, 112] },
  { id: "Хром", dark: [118, 124, 132], light: [246, 248, 251] },
];
// leg: артикул; kind: вид размещения; w: ключ ширины (заменяется отступом), l: ключ длины (base)
const LEGS = [
  { leg: H031, kind: "pair", w: "W" },
  { leg: H050, kind: "pair", w: "WT" },
  { leg: H027_1, kind: "pair", w: "WT" },   // Н027-1: «галки» обращены острием (вершиной «V») друг к другу, к центру стола; ширина верха = ширина столешницы − 2·отступ
  { leg: H028, kind: "pair", w: "W" },
  { leg: A0106, kind: "pair", w: "WT" },   // 0106: ширина верха = ширина столешницы − 2·отступ; низ, глубины и профиль — свои
  { leg: A0090, kind: "pair", w: "W" },
  { leg: H105, kind: "pair", w: "WT", same: true },                     // Н105: правая опора — тот же поворот, что у левой (только перенос)
  { leg: SHP3, kind: "corner", w: null, arm: SHP3_ARM },
  { leg: H114, kind: "base", w: "W", l: "L" },
  { leg: KLASSIKA, kind: "base", w: "WT", l: "L" },
  { leg: H098, kind: "base", w: "D", l: "L" },
  { leg: YOZH, kind: "base", w: "D", l: "W" },
  { leg: H099, kind: "base", w: "WT", l: "L" },   // Н099: длина = длина столешницы − 2·отступ по длине, ширина верха = ширина столешницы − 2·отступ по ширине
];
/** «Живой край» у слэба: умолчание отступов ножек — offW 100 / offL 200 мм (не запрет: вручную можно меньше; ручное значение интерфейс не трогает) */
const LIVE_AUTO = (value) => ({ when: { species: "Слэб" }, any: ["edgeL", "edgeB", "edgeF", "edgeR"], value });
const SLAB_AUTO = (value) => ({ when: { species: "Слэб" }, value });   // умолчания вкладки «Столы» при материале «Слэб» (ручные значения applyAuto не трогает)
const KLASSIKA_SLAB = { WB: 600, D: 170, H: 710, profile: "60x30" };
const PFX = "leg_", LEG_H_DEF = 710;
const rot = (s, a) => { if (!a) return s; const r = s.rotate(a, [0, 0, 0], [0, 0, 1]); free(s); return r; };
const mov = (s, v) => { const r = s.translate(v); free(s); return r; };
const bboxOf = (ss) => { const lo = [0, 1, 2].map((k) => Math.min(...ss.map((s) => s.boundingBox.bounds[0][k]))), hi = [0, 1, 2].map((k) => Math.max(...ss.map((s) => s.boundingBox.bounds[1][k]))); return [lo, hi]; };

/** На вкладке «Столы» длина/ширина подстолья (или ширина ножки) считаются от столешницы минус отступы.
 *  У артикула свой диапазон (у Н114 длина до 3000, ширина до 1000), и его normalize() обрезал бы значение.
 *  Временно поднимаем max только на этот вызов; диапазоны во вкладке «Ножки» не меняются. */
function normalizeDerived(LS, lr, keys) {
  const saved = [];
  for (const key of keys) {
    const c = LS.controls.find((x) => x.key === key), v = lr[key];
    if (!c || v == null || typeof c.max !== "number" || v <= c.max) continue;
    saved.push([c, c.max]);
    c.max = v;
  }
  try { return LS.normalize(lr); }
  finally { for (const [c, max] of saved) c.max = max; }
}
function makeTable({ leg: LS, kind, w, l, arm, same }) {
  const own = LS.controls.filter((c) => c.key !== w && c.key !== l && c.key !== "color");
  // высота ножек на вкладке «Столы» по умолчанию 710 мм (у артикулов на этой вкладке; на вкладке «Ножки» — свои значения)
  const legCtls = own.map((c) => ({ ...c, key: PFX + c.key, group: "legs", ...(c.key === "H" ? { def: LEG_H_DEF } : {}), ...(c.depends ? { depends: PFX + c.depends } : {}), ...(LS.id === "KLASSIKA" && KLASSIKA_SLAB[c.key] != null ? { auto: SLAB_AUTO(KLASSIKA_SLAB[c.key]) } : {}) }));
  const tableCtls = [
    { ...range("offW", "Отступ по ширине от края столешницы", 0, 500, 1, 0), group: "legs", auto: LIVE_AUTO(100) },
    { ...range("offL", "Отступ по длине от края столешницы", 0, 1000, 1, 0), group: "legs", auto: LIVE_AUTO(200) },
    { type: "select", key: "legColor", label: "Цвет", def: "Черный", unit: "", group: "legs", options: LEG_COLORS.map((c) => ({ value: c.id, label: c.id })), auto: SLAB_AUTO("Белый") },
    { type: "check", key: "paint", label: "Окрашивание", def: false, group: "legs", auto: SLAB_AUTO(true) },
  ];
  // во вкладке «Столы» длина до 5000; у слэба: 2000×1000×40, покрытие «Лак», «Текстура» включена
  const topCtls = TOP_CONTROLS.map((c) => ({ ...c, group: "top", ...(c.key === "L" ? { max: 5000, auto: SLAB_AUTO(2000) } : {}), ...(c.key === "W" ? { auto: SLAB_AUTO(1000) } : {}), ...(c.key === "T" ? { auto: SLAB_AUTO("40") } : {}), ...(c.key === "coat" ? { auto: SLAB_AUTO("Лак") } : {}), ...(c.key === "texture" ? { auto: SLAB_AUTO(true) } : {}) }));
  const controls = [...topCtls, ...legCtls.filter((c) => !c.extra), ...tableCtls, ...legCtls.filter((c) => c.extra)];
  const legName = LS.name;
  const S = {
    id: "TABLE_" + LS.id, tab: "tables", legId: LS.id, type: "Стол", category: "Столы", name: "Стол", cardLabel: LS.cardLabel ?? LS.name.replace(/^(Ножка|Подстолье|Опора) /, ""), cardSubtitle: LS.type,
    about: `Стол: столешница + ${legName}`, controls, legName,
    normalize(raw) {
      const warnings = [], { p } = baseNormalize([...topCtls, ...tableCtls], raw);
      p.T = Number(p.T); fixTone(p); fixT(p);
      const maxW = Math.floor((p.W - 50) / 2), maxL = Math.floor(p.L / 2 - 50);
      if (p.offW > maxW) { warnings.push(`«Отступ по ширине»: ${p.offW} → ${maxW} мм (иначе ножка уже 50 мм).`); p.offW = maxW; }
      if (p.offL > maxL) { warnings.push(`«Отступ по длине»: ${p.offL} → ${maxL} мм.`); p.offL = maxL; }
      const lr = { color: p.legColor };
      for (const c of legCtls) { const v = raw[c.key] !== undefined ? raw[c.key] : c.def; if (v !== undefined) lr[c.key.slice(PFX.length)] = v; }   // нет значения — умолчание вкладки «Столы» (высота 710)
      if (w) lr[w] = p.W - 2 * p.offW;
      if (l) lr[l] = p.L - 2 * p.offL;
      const r = normalizeDerived(LS, lr, [w, l].filter(Boolean));
      for (const m of r.warnings) warnings.push("Ножки: " + m);
      const lp = r.p;
      for (const c of own) p[PFX + c.key] = lp[c.key];
      p.lp = lp; p.legBB = LS.expectBBox(lp); p.legH = p.legBB[2];
      return { p, warnings };
    },
    // ошибка построения ножки (например, стойка «Классики» не вписывается в рамку) — как у артикула, чтобы вкладка «Столы» показала её же
    derive: (p) => (LS.derive && p.lp ? LS.derive(p.lp) : {}),
    /** тела: [столешница, ножки…] (assembly — не сливаются; ножка = одно тело или детали сборки артикула) */
    parts(p) {
      const { L, W, T, offL, offW, lp, legH } = p;
      // ножка строится один раз, остальные — копии (clone + поворот/перенос), а не повторное построение той же модели
      const proto = LS.assembly ? LS.parts(lp) : [fuseAll(LS.parts(lp))];
      const one = () => proto.map((s) => s.clone());
      const place = (ss, a, fn) => { ss = ss.map((s) => rot(s, a)); const [lo, hi] = bboxOf(ss), v = fn(lo, hi); return ss.map((s) => mov(s, v)); };
      let legs = [];
      if (kind === "pair") {
        const cy = (lo, hi) => W / 2 - (lo[1] + hi[1]) / 2;
        legs = [...place(one(), -90, (lo, hi) => [offL - lo[0], cy(lo, hi), -lo[2]]), ...place(one(), same ? -90 : 90, (lo, hi) => [L - offL - hi[0], cy(lo, hi), -lo[2]])];
      } else if (kind === "base") {
        legs = place(one(), 0, (lo, hi) => [L / 2 - (lo[0] + hi[0]) / 2, W / 2 - (lo[1] + hi[1]) / 2, -lo[2]]);
      } else {
        const C = [[offL, offW, 0], [L - offL, offW, 90], [L - offL, W - offW, 180], [offL, W - offW, -90]];
        for (const [x, y, a] of C) legs.push(...one().map((s) => mov(rot(s, a), [x, y, 0])));
      }
      free(proto);
      return [topSolid(p, legH), ...legs];                                       // столешница (живой край у слэба); ножки — от номинала
    },
    assembly: true,
    expectBBox(p) {
      const { L, W, T, offL, offW, legBB } = p;
      if (kind === "pair") return [L, Math.max(W, legBB[0]), legBB[2] + T];
      if (kind === "base") return [Math.max(L, legBB[0]), Math.max(W, legBB[1]), legBB[2] + T];
      const o = legBB[0] - arm;                                               // угловая ножка выступает за наружный угол уголка (петля внизу)
      return [Math.max(L, L - 2 * offL + 2 * o), Math.max(W, W - 2 * offW + 2 * o), legBB[2] + T];
    },
    fills: (p) => topFills(p, p.legH, p.paint),
    paint: (p, pieces) => (p.paint ? { shapes: pieces.slice(1), ...LEG_COLORS.find((c) => c.id === p.legColor) } : null),
    /** ножки с гладкими рёбрами (Шпилька): без касательных швов; швы стыка прутков у каждой из 4 ножек убираются, как на её карточке */
    hlr: (p) => ({ ...(kind === "corner" && LS.hlr ? cornerHlr(p) : { occTol: 1 }), ...(topHlr(p, p.legH) || {}) }),
    /** столешница = pieces[0] строится только из полей TOP_CONTROLS и стоит на высоте legH: проекция слэба кэшируется отдельно от ножек (pipeline) */
    splitTop: (p) => ({ key: TOP_KEYS.map((k) => p[k]), z0: p.legH }),
  };
  const cornerHlr = (p) => {
      const h = LS.hlr(p.lp), [a, b] = h.dropSharpIn, { L, W, offL, offW } = p;
      const C = [[offL, offW, 0], [L - offL, offW, 90], [L - offL, W - offW, 180], [offL, W - offW, -90]];
      const tr = ([x, y, z], [cx, cy, ang]) => { const r = (ang * Math.PI) / 180, c = Math.round(Math.cos(r)), s = Math.round(Math.sin(r)); return [cx + c * x - s * y, cy + s * x + c * y, z]; };
      return { occTol: 1, smooth: false, dropSharpIn: C.map((cc) => { const q = [tr(a, cc), tr(b, cc)]; return [[0, 1, 2].map((k) => Math.min(q[0][k], q[1][k])), [0, 1, 2].map((k) => Math.max(q[0][k], q[1][k]))]; }) };
  };
  Object.assign(S, {
    view: { az: 32, el: 22 }, layout: "forms", auto: true,
    dims(p, k = 1) {
      // только основные размеры: длина, ширина, высота стола (отступы ножек от краёв на чертеже не показываются)
      const { L, W, T, legH } = p, Z = legH + T, O = 70 * k;
      return [
        dimAB([0, W, Z], [L, W, Z], [0, W, Z + O], [L, W, Z + O], `${L} мм`),
        dimAB([L, 0, Z], [L, W, Z], [L + O, 0, Z], [L + O, W, Z], `${W} мм`),
        dimAB([0, 0, 0], [0, 0, Z], [-O, 0, 0], [-O, 0, Z], `${Z} мм`),
      ];
    },
    textLines(p) {
      const top = topLines(p);
      const used = new Set();
      const pick = (re) => { const a = top.filter((t) => re.test(t)); a.forEach((s) => used.add(s)); return a; };
      const material = pick(/^Материал:/), len = pick(/^Длина:/), wid = pick(/^Ширина:/);
      const tone = pick(/^Тон:/), coat = pick(/^Покрытие:/);
      pick(/^Толщина:/);                                          // толщина — в третьей колонке
      const other = top.filter((t) => !used.has(t));              // прочие строки столешницы (кромка, форма), если появятся
      const col1 = ["Столешница", ...material, ...len, ...wid, ...tone, ...coat, ...other];
      const prof = (LS.textLines(p.lp) || [])
        .filter((t) => /^Профиль/.test(t) && !/прутк|диаметр|Ø/i.test(t))
        .map((t) => t
          .replace(/^Профиль ножек:\s*/, "Профиль: ")
          .replace(/^Профиль подстолья:\s*/, "Профиль: ")
          .replace(/^Профиль\s+(?=\d)/, "Профиль: "));
      const col2 = ["Ножки", ...prof, `Цвет: ${p.legColor}`];
      const col3 = [`Высота ножек: ${p.legH} мм`, `Толщина столешницы: ${p.T} мм`, `Общая высота стола: ${p.legH + p.T} мм`];
      return { title: "Стол", columns: [col1, col2, col3] };
    },
  });
  return S;
}
export const TABLES = LEGS.map(makeTable);
