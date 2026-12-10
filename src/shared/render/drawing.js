// Isometric projection drawing (browser-safe, no fs): replicad HLR projection + dimensions + top-left text block -> SVG string,
// with the geometric text-overlap check and an automatic layout adjustment (label shifts, dimension offsets, other layout, shrink).
import { projectSolid, projectSplit } from "./projection.js";
import { buildDim, pt } from "./dimensions.js";
import { layoutTextBlock, textSvg, headerLineCount } from "./text.js";
import { overlapCheck, labelContribution } from "./overlap.js";
import { buildLeader, leaderPts } from "./leaders.js";
import { buildArc, arcPts } from "./arcs.js";
export { dim, dimAB } from "./dimhelpers.js";

const ext = (pts) => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
const nRows = (block, style, W) => headerLineCount(block, style, W);
const hdrH = (nText, titleTop, titleToBody, step, pad) => (nText > 1 ? titleTop + titleToBody + Math.max(0, nText - 2) * step + pad : 100);

// ---- the three layouts of the Python originals ----
// "forms": forms/kdrender.py (1200x1400, fit to the free region below the header)
// "leg":   0090/0011 reference render script (render_*.py) (1200x1400, fixed margins, drawing at the bottom)
// "table": H098 reference render script (render_*.py) (1600x1000, equal-aspect axes with fixed data margins)
// opt.shrink (<=1) additionally scales the drawing down about the centre of its free region (used by the auto-adjust).
export const LAYOUTS = {
  forms(lines, dimPts, textBlock, opt = {}) {
    const W = 1200, H = 1400, shrink = opt.shrink ?? 1;
    const col = { sizes: [30, 17], left: 30, right: 30, colGap: 20, titleTop: 36, bodyTop: 88, lineStep: 40 };
    const hdr = hdrH(nRows(textBlock, col, W), 36, 52, 40, 50);
    const all = [...lines.flat(), ...dimPts], [xmin, ymin, xmax, ymax] = ext(all);
    const padx = 120, padb = 90, padt = 25;
    const px = Math.min((W - 2 * padx) / (xmax - xmin), (H - hdr - padb - padt) / (ymax - ymin)) * shrink;
    const cx = (xmin + xmax) / 2, cy = (ymin + ymax) / 2, regCy = padb + (H - hdr - padb - padt) / 2;
    const X0 = cx - W / 2 / px, Y0 = cy - regCy / px, Y1 = Y0 + H / px;
    return { W, H, scale: px, toPx: (p) => [(p[0] - X0) * px, (Y1 - p[1]) * px],
      style: { geomLW: pt(1.8), dimLW: pt(0.9), fs: 16, extGap: (L, s) => Math.min(24 / s, L * 0.25), extOver: (s) => 14 / s,
        ...col, pos: (i) => ({ x: 30, top: 36 + (i === 0 ? 0 : 52 + (i - 1) * 40) }) } };
  },
  // "wide": как "forms", но страница 1600×1000 (альбомная) — для длинных фигур (Тумба кух.)
  wide(lines, dimPts, textBlock, opt = {}) {
    const W = 1600, H = 1000, shrink = opt.shrink ?? 1;
    const col = { sizes: [30, 17], left: 30, right: 30, colGap: 24, titleTop: 36, bodyTop: 88, lineStep: 40 };
    const hdr = hdrH(nRows(textBlock, col, W), 36, 52, 40, 50);
    const all = [...lines.flat(), ...dimPts], [xmin, ymin, xmax, ymax] = ext(all);
    const padx = 90, padb = 50, padt = 15;
    const px = Math.min((W - 2 * padx) / (xmax - xmin), (H - hdr - padb - padt) / (ymax - ymin)) * shrink;
    const cx = (xmin + xmax) / 2, cy = (ymin + ymax) / 2, regCy = padb + (H - hdr - padb - padt) / 2;
    const X0 = cx - W / 2 / px, Y0 = cy - regCy / px, Y1 = Y0 + H / px;
    return { W, H, scale: px, toPx: (p) => [(p[0] - X0) * px, (Y1 - p[1]) * px],
      style: { geomLW: pt(1.8), dimLW: pt(0.9), fs: 16, extGap: (L, s) => Math.min(24 / s, L * 0.25), extOver: (s) => 14 / s,
        ...col, pos: (i) => ({ x: 30, top: 36 + (i === 0 ? 0 : 52 + (i - 1) * 40) }) } };
  },
  leg(lines, dimPts, textBlock, opt = {}) {
    const W = 1200, H = 1400, [xmin, ymin, xmax, ymax] = ext(lines.flat()), cx = (xmin + xmax) / 2, mx = 150, mb = 150, shrink = opt.shrink ?? 1;
    const px = Math.min(W / (xmax - xmin + 2 * mx), (H - 315 - 20) / (ymax - ymin + mb)) * shrink;
    const Y0 = ymin - mb - 20 / px, Y1 = Y0 + H / px, X0 = cx - W / px / 2;
    return { W, H, scale: px, toPx: (p) => [(p[0] - X0) * px, (Y1 - p[1]) * px],
      style: { geomLW: pt(1.8), dimLW: pt(0.9), fs: 16, extGap: (L) => Math.min(25, L * 0.2), extOver: () => 30,
        sizes: [26, 17], left: 30, right: 30, colGap: 20, titleTop: 35, bodyTop: 85, lineStep: 42,
        pos: (i) => ({ x: 30, top: 35 + (i === 0 ? 0 : 50 + (i - 1) * 42) }) } };
  },
  table(lines, dimPts, textBlock, opt = {}) {
    const W = 1600, H = 1000, [xmin, ymin, xmax, ymax] = ext(lines.flat()), shrink = opt.shrink ?? 1;
    const X0 = xmin - 300, X1 = xmax + 250, Y0 = ymin - 250, Y1 = ymax + 330;
    const sc = Math.min(W / (X1 - X0), H / (Y1 - Y0)) * shrink, offx = (W - (X1 - X0) * sc) / 2, offy = (H - (Y1 - Y0) * sc) / 2;
    const toPx = (p) => [(p[0] - X0) * sc + offx, (Y1 - p[1]) * sc + offy];
    const [left, titleTop] = toPx([X0 + 40, Y1 - 45]);
    return { W, H, scale: sc, toPx,
      style: { geomLW: pt(1.5), dimLW: pt(0.9), fs: 15, extGap: (L) => Math.min(60, L * 0.2), extOver: () => 40,
        sizes: [22, 15], left, right: 40, colGap: 24, titleTop, bodyTop: titleTop + 62, lineStep: 62,
        pos: (i) => { const [x, top] = toPx([X0 + 40, Y1 - 45 - i * 62]); return { x, top }; } } };
  },
};

const score = (r) => r.hdrVsLines + r.hdrVsDimSegs + r.hdrVsLabels + r.labelVsGeom + r.labelVsOtherDims + r.labelVsLabel + r.hdrVsHdr + r.outside.length;
const f2 = (v) => +v.toFixed(2);
const n2 = (v) => +(+v).toFixed(2);
const pair = (p) => n2(p[0]) + "," + n2(p[1]);
const chain = (pts) => pts.map(pair).join(" ");

/** Группа одного размера: id стабилен (артикул + порядок). Линии и подпись в том же порядке, что и раньше — обёртка не меняет картинку. */
function dimMarkup(b, i, article) {
  const id = `dim-${article || "x"}-${i}`;
  const label = (b.labelSvg || "").replaceAll("%%ID%%", id);
  if ((b.kind !== "linear" && b.kind !== "arc") || !b.drag) {
    return `<g id="${id}" class="dim-leader" data-kind="${b.kind || "leader"}" data-i="${i}"><g class="dim-geom">${b.svg.join("\n")}</g></g>`;
  }
  const d = b.drag;
  if (b.kind === "arc") {
    const arrows = d.arrows?.length ? ` data-arrows="${d.arrows.map(chain).join(";")}"` : "";
    const lead = d.lead ? ` data-lead="${chain(d.lead)}"` : "";
    const aclip = d.aclip ? ` data-aclip="${d.aclip}"` : "";
    return `<g id="${id}" class="dim dim-arc" data-kind="arc" data-i="${i}" data-cx="${n2(d.c[0])}" data-cy="${n2(d.c[1])}" data-r="${n2(d.r)}" data-mx="${n2(d.mx)}" data-my="${n2(d.my)}" data-pts="${chain(d.pts)}"${arrows}${lead}${aclip}><g class="dim-geom">${b.svg.join("\n")}</g>${label}${b.leadSvg || ""}</g>`;
  }
  const ext = d.ext?.length ? ` data-ext="${d.ext.map((e) => e.map(n2).join(",")).join(";")}"` : "";
  const clip = d.clip ? ` data-clip="${d.clip}"` : "";
  const n4 = (v) => +(+v).toFixed(4);
  return `<g id="${id}" class="dim dim-linear" data-kind="linear" data-i="${i}" data-ux="${n2(d.u[0])}" data-uy="${n2(d.u[1])}" data-ex="${n4(d.e[0])}" data-ey="${n4(d.e[1])}" data-a="${pair(d.a)}" data-b="${pair(d.b)}"${ext}${clip}><g class="dim-geom">${b.svg.join("\n")}</g>${label}</g>`;
}

export function svgString({ W, H, style, geom, built, header, extra = [], marks = [], fillsSvg = "", article = "" }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect id="bg" width="${W}" height="${H}" fill="#fff"/>
${fillsSvg}  <g id="geometry" fill="none" stroke="#000" stroke-width="${f2(style.geomLW)}" stroke-linecap="round" stroke-linejoin="round">
    ${geom.map((pl) => `<polyline points="${pl.map((p) => f2(p[0]) + "," + f2(p[1])).join(" ")}"/>`).join("\n    ")}
  </g>
${extra.length ? `  <g id="box" fill="none" stroke="#000" stroke-width="${f2(pt(0.7))}" stroke-linecap="round">
    ${extra.map((pl) => `<polyline points="${pl.map((p) => f2(p[0]) + "," + f2(p[1])).join(" ")}"/>`).join("\n    ")}
  </g>
` : ""}${marks.length ? `  <g id="holes" fill="none" stroke="#000" stroke-width="${f2(style.geomLW * 0.6)}" stroke-linecap="round" stroke-linejoin="round">
    ${marks.map((pl) => `<polyline points="${pl.map((p) => f2(p[0]) + "," + f2(p[1])).join(" ")}"/>`).join("\n    ")}
  </g>
` : ""}  <g id="dimensions" fill="#000" stroke="#000" stroke-width="${f2(style.dimLW)}" stroke-linecap="butt">
    ${built.map((b, i) => dimMarkup(b, i, article)).join("\n    ")}
  </g>
  <g id="dim-cover" pointer-events="none"></g>
  <g id="dim-labels" fill="#000" stroke="none"></g>
  <g id="info" fill="#000" stroke="none">
    ${textSvg(header)}
  </g>
</svg>
`;
}

/**
 * solid, view {az,el}, layout name, makeDims(k) -> dims (k = offset multiplier), textLines.
 * auto=false -> exactly one pass with the reference layout (what build.js uses so previews stay identical).
 * returns { svg, W, H, check, projection, header, adjust }
 */
/**
 * Текстуры на гранях (под чёрными линиями модели): fills = [{ tex, o, u, v, lu, lv, n, shade, tile:[tu,tv] }] — плоская прямоугольная грань
 * o + s·u + t·v (s ∈ [0,lu], t ∈ [0,lv], мм), n — наружная нормаль (рисуются только грани, обращённые к зрителю); textures = { id: href (data:URI) }.
 * Параллельная проекция переводит грань аффинно: плитки текстуры (tile мм) ставятся в координатах грани, обрезка — по контуру грани в px;
 * shade (0..1) — полупрозрачное затемнение боковых граней для объёма.
 */
export function texturesSvg(fills, textures, P2, N, toPx) {
  const vis = fills.filter((F) => (F.color || textures[F.tex]) && F.n[0] * N[0] + F.n[1] * N[1] + F.n[2] * N[2] > 1e-6);
  if (!vis.length) return "";
  // порядок: сначала дальние грани (по глубине центра), чтобы ближние их перекрывали
  const dep = (F) => { const c = F.o.map((x, i) => x + (F.lu * F.u[i] + F.lv * F.v[i]) / 2); return c[0] * N[0] + c[1] * N[1] + c[2] * N[2]; };
  vis.sort((a, b) => (a.last ? 1 : 0) - (b.last ? 1 : 0) || dep(a) - dep(b));        // last — грань, которую ничто не перекрывает (верх слэба)
  const at = (F, s, t) => toPx(P2(...F.o.map((x, i) => x + s * F.u[i] + t * F.v[i])));
  const ids = [...new Set(vis.filter((F) => !F.color).map((F) => F.tex))], defs = [], body = [];
  ids.forEach((id, k) => defs.push(`<image id="tx${k}" xlink:href="${textures[id]}" href="${textures[id]}" x="0" y="0" width="1" height="1" preserveAspectRatio="none"/>`));
  vis.forEach((F, j) => {
    const p0 = at(F, 0, 0), pu = at(F, 1, 0), pv = at(F, 0, 1), k = ids.indexOf(F.tex), [tu, tv] = F.tile;
    // контур грани: прямоугольник, clip3 — один многоугольник (3D), clips3 — объединение нескольких многоугольников (кромка живого края)
    const pts3 = F.clips3 || [F.clip3 || null], px = pts3.map((c) => (c ? c.map((q) => toPx(P2(...q))) : [at(F, 0, 0), at(F, F.lu, 0), at(F, F.lu, F.lv), at(F, 0, F.lv)]));
    const pstr = (c) => c.map((q) => f2(q[0]) + "," + f2(q[1])).join(" "), polys = px.map(pstr);
    let poly = polys[0];
    if (px.length > 1) { const all = px.flat(), xs = all.map((q) => q[0]), ys = all.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); poly = `${f2(x0)},${f2(y0)} ${f2(x1)},${f2(y0)} ${f2(x1)},${f2(y1)} ${f2(x0)},${f2(y1)}`; }   // затемнение — по рамке, обрезается clipPath
    if (F.color) { for (const pg of polys) body.push(`<polygon points="${pg}" fill="${F.color}" stroke="${F.color}" stroke-width="0.6"/>`); return; }
    defs.push(`<clipPath id="tc${j}">${polys.map((pg) => `<polygon points="${pg}"/>`).join("")}</clipPath>`);
    const uses = [];
    // pad (мм) — плитки и за пределами номинальной грани: кромка живого края лежит внутри и в проекции на номинал выходит за [0, lu]
    const pu0 = F.pad ? -Math.ceil(F.pad / tu) * tu : 0, pv0 = F.pad ? -Math.ceil(F.pad / tv) * tv : 0, pad = F.pad || 0;
    for (let s = pu0; s < F.lu + pad; s += tu) for (let t = pv0; t < F.lv + pad; t += tv) uses.push(`<use xlink:href="#tx${k}" href="#tx${k}" transform="translate(${f2(s)} ${f2(t)}) scale(${f2(tu + 3)} ${f2(tv + 3)})"/>`);
    const m = [pu[0] - p0[0], pu[1] - p0[1], pv[0] - p0[0], pv[1] - p0[1], p0[0], p0[1]].map((x) => +x.toFixed(5));
    body.push(`<g clip-path="url(#tc${j})"><g transform="matrix(${m.join(" ")})">${uses.join("")}</g>${F.shade ? `<polygon points="${poly}" fill="#000" fill-opacity="${F.shade}" stroke="none"/>` : ""}</g>`);
  });
  return `${defs.length ? `  <defs>\n    ${defs.join("\n    ")}\n  </defs>\n` : ""}  <g id="texture">\n    ${body.join("\n    ")}\n  </g>\n`;
}

/**
 * Окраска тел (ножки стола): треугольники сетки, обращённые к зрителю, мелко делятся и рисуются от дальних к ближним (алгоритм художника);
 * цвет — между dark и light по освещённости грани. paint = { shapes, dark:[r,g,b], light:[r,g,b] }.
 */
export function paintSvg(paint, P2, N, toPx, { maxEdge = 150, light = [-0.45, -0.6, 0.66] } = {}) {
  const sub = (a, b) => a.map((x, i) => x - b[i]), mid = (a, b) => a.map((x, i) => (x + b[i]) / 2), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(...a);
  const Ln = (() => { const n = len(light); return light.map((x) => x / n); })(), tris = [];
  const split = (a, b, c, nrm) => {
    const e = [len(sub(b, a)), len(sub(c, b)), len(sub(a, c))], mx = Math.max(...e);
    if (mx <= maxEdge) { tris.push([a, b, c, nrm]); return; }
    const i = e.indexOf(mx), [p, q, r] = i === 0 ? [a, b, c] : i === 1 ? [b, c, a] : [c, a, b], h = mid(p, q);
    split(p, h, r, nrm); split(h, q, r, nrm);
  };
  for (const s of paint.shapes) {
    const m = s.mesh({ tolerance: 1, angularTolerance: 0.6 }), V = (i) => [m.vertices[3 * i], m.vertices[3 * i + 1], m.vertices[3 * i + 2]];
    for (let t = 0; t < m.triangles.length; t += 3) {
      const a = V(m.triangles[t]), b = V(m.triangles[t + 1]), c = V(m.triangles[t + 2]), n = cross(sub(b, a), sub(c, a)), l = len(n);
      if (l < 1e-9) continue;
      const nn = n.map((x) => x / l);
      if (dot(nn, N) <= 1e-6) continue;
      split(a, b, c, nn);
    }
  }
  tris.sort((x, y) => dot(N, x[0].map((v, i) => v + x[1][i] + x[2][i])) - dot(N, y[0].map((v, i) => v + y[1][i] + y[2][i])));
  // Без светлых швов сглаживания между соседними треугольниками: подряд идущие треугольники одного цвета — один <path> (растеризуется целиком),
  // и обводка тем же цветом шириной 2 (перекрывает стыки и при уменьшении на экране / в PNG / PDF). Обводка выходит за грань на 1 —
  // меньше половины чёрной линии контура (2,5), поэтому на рёбрах и силуэте не видна.
  const colOf = (n) => { const k = Math.max(0, Math.min(1, 0.45 + 0.55 * dot(n, Ln))); return `rgb(${paint.dark.map((d, i) => Math.round(d + (paint.light[i] - d) * k)).join(",")})`; };
  const out = []; let col = null, d = [];
  const flush = () => { if (d.length) out.push(`<path d="${d.join("")}" fill="${col}" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>`); d = []; };
  for (const [a, b, c, n] of tris) {
    const cc = colOf(n); if (cc !== col) { flush(); col = cc; }
    const [p0, p1, p2] = [a, b, c].map((p) => toPx(P2(...p)).map(f2));
    d.push(`M${p0[0]} ${p0[1]}L${p1[0]} ${p1[1]}L${p2[0]} ${p2[1]}Z`);
  }
  flush();
  return `  <g id="paint">\n    ${out.join("\n    ")}\n  </g>\n`;
}

/** проекция тела для вида (HLR + сетка/окклюдер): только JS-данные, её можно переиспользовать для того же тела, вида и hlr (см. pipeline) */
export function projectView(solid, view, hlr = null, split = null) {
  if (split && !view.mirrorY) { const proj = projectSplit(split, view.az, view.el); if (proj) return { proj, mesh: null }; }   // стол со слэбом: по частям (projection.js)
  if (!view.mirrorY) { const proj = projectSolid(solid, view.az, view.el, hlr); return { proj, mesh: proj.mesh }; }
  const bb = solid.boundingBox, midY = (bb.bounds[0][1] + bb.bounds[1][1]) / 2, m = solid.clone().mirror("XZ", [0, midY, 0]);
  try { return { proj: projectSolid(m, view.az, view.el, hlr), mesh: null }; }   // сетка зеркальной копии не годится для проверки исходного тела
  finally { try { m.delete(); } catch { /* ok */ } }
}

/** view: готовая проекция из projectView (иначе строится здесь) */
export function buildDrawing({ solid, view, layout, makeDims, textLines, auto = true, margin = 8, extra = [], marks = [], soft = false, hlr = null, fills = [], textures = {}, paint = null, projected = null, split = null, article = "" }) {
  const pv = projected || projectView(solid, view, hlr, split), proj = pv.proj;
  const mesh = pv.mesh;                                                     // сетка исходного тела — для проверки тела (pipeline.fullCheck)
  const attempt = (layoutName, k, shrink, search) => {
    const dims = makeDims(k);
    const dimPts = [...dims.flatMap((d) => d.leader ? leaderPts(d, proj.P2) : d.arc ? arcPts(d, proj.P2) : [proj.P2(...d.a), proj.P2(...d.b)]), ...extra.flatMap(([a, b]) => [proj.P2(...a), proj.P2(...b)]), ...marks.flat().map((q) => proj.P2(...q))];
    const L = LAYOUTS[layoutName](proj.lines, dimPts, textLines, { shrink }), { W, H, toPx, style } = L;
    const geom = proj.lines.map((pl) => pl.map(toPx)), extraPx = extra.map(([a, b]) => [toPx(proj.P2(...a)), toPx(proj.P2(...b))]), marksPx = marks.map((pl) => pl.map((q) => toPx(proj.P2(...q)))), geomAll = [...geom, ...extraPx, ...marksPx];
    const header = layoutTextBlock(textLines, style, W);
    const shifts = dims.map((d) => d.shift || 0);
    // построенный размер зависит только от своего сдвига (остальное в попытке неизменно) -> кэш по (i, shift): поиск не перестраивает
    // выносные/размерные линии (visibleIntervals по треугольникам модели) и подписи для уже встречавшихся сдвигов
    const memo = dims.map(() => new Map());
    const buildOne = (d, i) => {
      const key = d.leader || d.arc ? 0 : shifts[i], m = memo[i];
      let b = m.get(key);
      if (!b) {
        b = d.leader ? buildLeader(d, { P2: proj.P2, toPx, style, occ: proj.occ }) : d.arc ? buildArc(d, { P2: proj.P2, toPx, style, occ: proj.occ }) : buildDim({ ...d, shift: shifts[i] }, { P2: proj.P2, toPx, scale: L.scale, style, occ: proj.occ });
        m.set(key, b);
      }
      return b;
    };
    const build = () => dims.map(buildOne);
    const run = () => { const built = build(); return { built, check: overlapCheck({ geom: geomAll, dims: built, header, W, H, margin }) }; };
    let cur = run();
    // part of the score that moving the labels can never change (header vs geometry / dimension lines / header, header outside the page)
    const fixed = (c) => c.hdrVsLines + c.hdrVsDimSegs + c.hdrVsHdr + c.outside.filter((o) => !o.startsWith("dim:")).length;
    const finish = () => {
    if (search && !cur.check.ok) {
      // coordinate descent: slide every dimension label along its line to the position with the fewest conflicts
      for (let pass = 0; pass < 3 && !cur.check.ok; pass++) {
        let improved = false;
        dims.forEach((d, i) => {
          if (d.leader || d.arc || d.fixed) return;                        // выноски, угловые размеры и размеры с fixed не сдвигаются
          const base = d.shift || 0, a = toPx(proj.P2(...d.a)), b = toPx(proj.P2(...d.b)), Ln = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const range = Ln / 2 + 120, cands = [shifts[i]];
          for (let s = 0; s <= range * 2; s += 12) { cands.push(base + s, base - s); }
          // инкрементально: меняется только подпись i -> score(s) = (score − вклад текущей подписи i) + вклад подписи i со сдвигом s
          let best = score(cur.check), bestS = shifts[i];
          const rest = best - labelContribution(i, cur.built, header, geomAll, W, H, margin);
          for (const s of cands) {
            if (s === shifts[i]) continue;
            const old = shifts[i]; shifts[i] = s; const built = build(); shifts[i] = old;
            const sc = rest + labelContribution(i, built, header, geomAll, W, H, margin);
            if (sc < best) { best = sc; bestS = s; if (sc === 0) break; }
          }
          if (bestS !== shifts[i]) { shifts[i] = bestS; improved = true; }
          cur = run();
        });
        if (!improved) break;
      }
    }
    return { ...cur, geom, extra: extraPx, marks: marksPx, header, W, H, style, toPx, layoutName, k, shrink, shifts, sc: score(cur.check) };
    };
    // search can only help if the unfixable part of the score is zero; otherwise it is deferred (see buildDrawing)
    return { sc0: score(cur.check), hopeless: !!search && fixed(cur.check) > 0, finish };
  };
  const tries = auto
    ? [[layout, 1, 1, false], [layout, 1, 1, true], [layout, 1.5, 1, true], [layout, 2, 1, true],
       ["forms", 1, 1, true], ["forms", 1.5, 1, true], ["forms", 1, 0.85, true], ["forms", 1.5, 0.85, true], ["forms", 1.5, 0.7, true], ["forms", 2, 0.7, true]]
    : [[layout, 1, 1, false]];
  if (soft) tries.length = Math.min(tries.length, 4);                        // смягчённая проверка: только варианты основной раскладки (портретная "forms" не годится)
  // Identical result to running every search in order, but a search that cannot reach score 0 (its label-independent conflicts are non-zero) is postponed:
  // if a later attempt gets a clean layout the postponed ones were not needed at all (this is what made H114 build ~10x slower than the other articles).
  const results = [], deferred = []; let n = 0;
  for (const t of tries) {
    n++;
    const a = attempt(...t), i = results.length;
    if (a.sc0 === 0 || !a.hopeless) { const r = a.finish(); results.push(r); if (r.sc === 0) break; }
    else { results.push(null); deferred.push([i, a]); }
  }
  if (!results.some((r) => r && r.sc === 0)) for (const [i, a] of deferred) results[i] = a.finish();
  let best = null;
  for (const r of results) if (r && (!best || r.sc < best.sc)) best = r;
  // soft (смягчённая проверка, только для фигур с флагом softOverlap): допускаются лишь касания подписей размеров друг с другом / с чужими размерными линиями;
  // подписи на модели, на шапке, за краем страницы — по-прежнему ошибка
  const c0 = best.check, softOk = soft && !c0.ok && !c0.hdrVsLines && !c0.hdrVsDimSegs && !c0.hdrVsLabels && !c0.hdrVsHdr && !c0.labelVsGeom && !c0.outside.length && !c0.violatingLines.length;
  if (softOk) best.check = { ...c0, ok: true, soft: true, softConflicts: c0.labelVsLabel + c0.labelVsOtherDims };
  const svg = svgString({ ...best, article, fillsSvg: (paint ? paintSvg(paint, proj.P2, proj.N, best.toPx) : "") + (fills.length ? texturesSvg(fills, textures, proj.P2, proj.N, best.toPx) : "") });
  return { svg, mesh, projected: pv, W: best.W, H: best.H, toPx: best.toPx, P2: proj.P2, N: proj.N, check: best.check, projection: proj.checks, header: best.header,
    occ: packOcc(proj.occ, best.toPx),
    adjust: { attempts: n, layout: best.layoutName, offsetK: best.k, shrink: best.shrink, labelShifts: best.shifts.map(f2) } };
}

/** Грани модели в экранных мм (без функции depth — её нельзя передать из воркера) и параметры toPx. В SVG не входят: картинка по умолчанию не меняется. */
function packOcc(occ, toPx) {
  if (!occ?.tris?.length || !toPx) return null;
  const o = toPx([0, 0]), ux = toPx([1, 0]), scale = ux[0] - o[0];
  if (!(scale > 1e-9)) return null;
  return { scale, x0: -o[0] / scale, y1: o[1] / scale, tris: occ.tris.map((T) => ({ p: T.p, d: T.d, det: T.det, bb: T.bb })) };
}
