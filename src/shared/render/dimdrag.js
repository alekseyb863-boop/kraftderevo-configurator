// Перетаскивание размеров по уже построенному SVG. Трёхмерная модель не пересчитывается.
// Смещения — дельты от положения по умолчанию (пиксели viewBox): линейный размер скользит
// вдоль направления своих выносных (они только удлиняются), подпись — вдоль линии, дуга — радиусом.
const STORE = "kraftderevo.dimOffsets.v2";
const STORE_V1 = "kraftderevo.dimOffsets";
const SVGNS = "http://www.w3.org/2000/svg";
const PT = 100 / 72;
const HL = 0.4 * PT * 14, HW = 0.2 * PT * 14;   // стрелка как в dimensions.js
const EPS = 0.01;

const f = (v) => +(+v).toFixed(2);
const pair = (x, y) => f(x) + "," + f(y);
function unit2(x, y) { const L = Math.hypot(x, y) || 1; return [x / L, y / L]; }

function load() {
  try { localStorage.removeItem(STORE_V1); } catch { /* старый формат (экранная нормаль) не читаем */ }
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
function save(mem) {
  try { localStorage.setItem(STORE, JSON.stringify(mem)); } catch { /* приватный режим, квота */ }
}

function svgPoint(svg, ev) {
  const pt = svg.createSVGPoint();
  pt.x = ev.clientX; pt.y = ev.clientY;
  const m = svg.getScreenCTM();
  if (!m) return { x: ev.clientX, y: ev.clientY };
  const p = pt.matrixTransform(m.inverse());
  return { x: p.x, y: p.y };
}
function byId(svg, id) { return id ? svg.querySelector("#" + CSS.escape(id)) : null; }
function parseExt(s) {
  if (!s) return [];
  return s.split(";").filter(Boolean).map((seg) => {
    const n = seg.split(",").map(Number);
    return { x: n[0], y: n[1], over: n[2], side: n[3] };
  });
}
function parseChain(s) {
  if (!s) return [];
  return s.trim().split(/\s+/).map((p) => p.split(",").map(Number));
}
function extEnd(anchor, tip, over) {
  const dx = tip[0] - anchor[0], dy = tip[1] - anchor[1], L = Math.hypot(dx, dy) || 1;
  return [tip[0] + (dx / L) * over, tip[1] + (dy / L) * over];
}
function el(name, attrs) {
  const n = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}
function arrows(parent, A, B) {
  const dx = B[0] - A[0], dy = B[1] - A[1], Ln = Math.hypot(dx, dy) || 1;
  const u = [dx / Ln, dy / Ln], nv = [-u[1], u[0]];
  const A2 = [A[0] + u[0] * HL * 0.9, A[1] + u[1] * HL * 0.9];
  const B2 = [B[0] - u[0] * HL * 0.9, B[1] - u[1] * HL * 0.9];
  parent.appendChild(el("line", { x1: f(A2[0]), y1: f(A2[1]), x2: f(B2[0]), y2: f(B2[1]) }));
  for (const [tip, dir] of [[A, u], [B, [-u[0], -u[1]]]]) {
    const base = [tip[0] + dir[0] * HL, tip[1] + dir[1] * HL];
    const p1 = [base[0] + nv[0] * HW, base[1] + nv[1] * HW], p2 = [base[0] - nv[0] * HW, base[1] - nv[1] * HW];
    parent.appendChild(el("polygon", { points: [tip, p1, p2].map((p) => pair(p[0], p[1])).join(" "), stroke: "none" }));
  }
}
function showGeom(g, on) {
  const geom = g.querySelector(":scope > .dim-geom");
  const live = g.querySelector(":scope > .dim-live");
  if (geom) geom.style.display = on ? "" : "none";
  if (live) live.style.display = on ? "none" : "";
}
function liveOf(g) {
  let live = g.querySelector(":scope > .dim-live");
  if (!live) {
    live = el("g", { class: "dim-live" });
    g.querySelector(":scope > .dim-geom").after(live);
  }
  while (live.firstChild) live.removeChild(live.firstChild);
  live.style.display = "";
  return live;
}
function hitPoints(pts) { return pts.map((p) => pair(p[0], p[1])).join(" "); }
function ensureHits(g) {
  if (g.querySelector(":scope > .dim-hit")) return;
  const label = g.querySelector(":scope > .dim-label");
  const add = (pts) => {
    const p = hitPoints(pts);
    const n = el("polyline", { class: "dim-hit", "data-pts0": p, points: p, fill: "none", stroke: "none" });
    if (label) g.insertBefore(n, label); else g.appendChild(n);
  };
  if (g.dataset.kind === "linear") {
    const a = g.dataset.a.split(",").map(Number), b = g.dataset.b.split(",").map(Number);
    add([a, b]);
    for (const e of parseExt(g.dataset.ext)) add([[e.x, e.y], extEnd([e.x, e.y], e.side === 0 ? a : b, e.over)]);
  } else if (g.dataset.kind === "arc") add(parseChain(g.dataset.pts));
}
function updateHits(g, polylines) {
  const hits = [...g.querySelectorAll(":scope > .dim-hit")];
  polylines.forEach((pts, i) => { if (hits[i]) hits[i].setAttribute("points", hitPoints(pts)); });
}
function restoreHits(g) {
  for (const h of g.querySelectorAll(":scope > .dim-hit")) if (h.dataset.pts0) h.setAttribute("points", h.dataset.pts0);
}
function scaleAbout(c, p, s) { return [c[0] + (p[0] - c[0]) * s, c[1] + (p[1] - c[1]) * s]; }
function axis(g) {
  const ex = +g.dataset.ex, ey = +g.dataset.ey;
  if (Number.isFinite(ex) && Number.isFinite(ey) && Math.hypot(ex, ey) > 1e-6) return unit2(ex, ey);
  return unit2(+g.dataset.nx || 0, +g.dataset.ny || -1);           // старый чертёж без data-e: экранная нормаль
}

function applyLinear(svg, g, delta) {
  const slide = delta.off || 0, along = delta.along || 0;
  const [ux, uy] = unit2(+g.dataset.ux, +g.dataset.uy), [ex, ey] = axis(g);
  const a = g.dataset.a.split(",").map(Number), b = g.dataset.b.split(",").map(Number);
  const label = byId(svg, g.id + "-label");
  const lineMoved = Math.abs(slide) >= EPS, labelMoved = lineMoved || Math.abs(along) >= EPS;
  if (!lineMoved) { showGeom(g, true); restoreHits(g); }
  else {
    const Ap = [a[0] + ex * slide, a[1] + ey * slide], Bp = [b[0] + ex * slide, b[1] + ey * slide];
    const live = liveOf(g), hits = [[Ap, Bp]];
    for (const e of parseExt(g.dataset.ext)) {
      const tip0 = e.side === 0 ? a : b, dx = tip0[0] - e.x, dy = tip0[1] - e.y, L = Math.hypot(dx, dy) || 1;
      const ux = dx / L, uy = dy / L;                                 // исходное направление этой выносной, не меняется
      const grown = (e.side === 0 ? Ap[0] - a[0] : Bp[0] - b[0]) * ux + (e.side === 0 ? Ap[1] - a[1] : Bp[1] - b[1]) * uy;
      const end = [e.x + ux * (L + grown + e.over), e.y + uy * (L + grown + e.over)];
      live.appendChild(el("line", { x1: f(e.x), y1: f(e.y), x2: f(end[0]), y2: f(end[1]) }));
      hits.push([[e.x, e.y], end]);
    }
    arrows(live, Ap, Bp);
    showGeom(g, false);
    updateHits(g, hits);
  }
  if (label) {
    if (!labelMoved) label.setAttribute("transform", label.dataset.t0 || "");
    else label.setAttribute("transform", `translate(${f(+label.dataset.ox + ex * slide + ux * along)} ${f(+label.dataset.oy + ey * slide + uy * along)}) rotate(${label.dataset.rot})`);
  }
  if (lineMoved) g.dataset.moved = "line";
  else if (labelMoved) g.dataset.moved = "label";
  else delete g.dataset.moved;
}

function clampRadius(r, raw) {
  if (Math.abs(raw) < EPS) return 0;                                 // нулевая дельта — дуга как на чертеже, даже если радиус < 8
  const min = 8 - r, max = Math.max(r * 4, r + 400) - r;
  return Math.max(min, Math.min(max, raw));
}
function applyArc(svg, g, off) {
  const c = [+g.dataset.cx, +g.dataset.cy], r = +g.dataset.r || 1;
  const dr = clampRadius(r, off.dr || 0);
  const label = byId(svg, g.id + "-label");
  const lead = g.querySelector(":scope > .dim-lead");
  const moved = Math.abs(dr) >= EPS;
  if (!moved) {
    showGeom(g, true); restoreHits(g);
    if (lead && lead.dataset.pts0) lead.setAttribute("points", lead.dataset.pts0);
    if (label) label.removeAttribute("transform");
    delete g.dataset.moved;
    return { dr: 0 };
  }
  const s = (r + dr) / r, [mx, my] = unit2(+g.dataset.mx, +g.dataset.my);
  const pts = parseChain(g.dataset.pts).map((p) => scaleAbout(c, p, s));
  const live = liveOf(g);
  live.appendChild(el("polyline", { points: hitPoints(pts), fill: "none" }));
  if (g.dataset.arrows) for (const poly of g.dataset.arrows.split(";")) {
    const sp = parseChain(poly).map((p) => scaleAbout(c, p, s));
    live.appendChild(el("polygon", { points: hitPoints(sp), stroke: "none" }));
  }
  showGeom(g, false);
  updateHits(g, [pts]);
  if (lead && g.dataset.lead) {
    const [m, e] = parseChain(g.dataset.lead), ms = scaleAbout(c, m, s);
    lead.setAttribute("points", `${pair(ms[0], ms[1])} ${pair(e[0] + mx * dr, e[1] + my * dr)}`);
  }
  if (label) label.setAttribute("transform", `translate(${f(mx * dr)} ${f(my * dr)})`);
  g.dataset.moved = "line";
  return { dr };
}

function placeLabel(g, lab) {
  if (lab.parentNode === g) return;
  const lead = g.querySelector(":scope > .dim-lead");
  if (lead) g.insertBefore(lab, lead); else g.appendChild(lab);
}
function syncCover(svg) {
  const cover = svg.querySelector("#dim-cover"), host = svg.querySelector("#dim-labels");
  if (!cover || !host) return;
  const bases = ["geometry", "box", "holes"].map((id) => svg.getElementById(id)).filter(Boolean);
  const need = [...svg.querySelectorAll("g.dim")].some((g) => g.dataset.moved === "line");
  if (!need) {
    for (const src of bases) if (src.style.display) src.style.display = "";
    for (const g of svg.querySelectorAll("g.dim")) {
      const lab = byId(svg, g.id + "-label");
      if (lab) placeLabel(g, lab);
    }
    cover.replaceChildren();
    return;
  }
  // Клон линий модели поверх размеров — один раз. Исходные группы скрыты, иначе обводка рисуется дважды и темнеет.
  if (!cover.childElementCount) for (const src of bases) {
    const c = src.cloneNode(true);
    c.removeAttribute("id");
    c.setAttribute("pointer-events", "none");
    c.querySelectorAll("*").forEach((n) => n.setAttribute("pointer-events", "none"));
    cover.appendChild(c);
  }
  for (const src of bases) src.style.display = "none";
  for (const g of svg.querySelectorAll("g.dim")) {
    const lab = byId(svg, g.id + "-label");
    if (lab && lab.parentNode !== host) host.appendChild(lab);
  }
}

function prune(o) {
  if (!o) return null;
  if (o.dr != null) return Math.abs(o.dr) < EPS ? null : { dr: f(o.dr) };
  const off = o.off || 0, along = o.along || 0;
  if (Math.abs(off) < EPS && Math.abs(along) < EPS) return null;
  const out = {};
  if (Math.abs(off) >= EPS) out.off = f(off);
  if (Math.abs(along) >= EPS) out.along = f(along);
  return out;
}

/** Память + localStorage. mount вешает жесты на текущий чертёж и применяет сохранённые дельты. */
export function createDimDrag() {
  const mem = load();
  let drag = null;
  const persist = () => save(mem);
  if (typeof document !== "undefined") document.addEventListener("touchmove", (ev) => { if (drag) ev.preventDefault(); }, { passive: false });
  const bag = (article) => (mem[article] ||= {});
  function applyAll(svg, article) {
    const stored = mem[article] || {};
    for (const g of svg.querySelectorAll("g.dim")) {
      ensureHits(g);
      const off = stored[g.dataset.i] || {};
      if (g.dataset.kind === "arc") applyArc(svg, g, off);
      else applyLinear(svg, g, off);
    }
    syncCover(svg);
  }
  function mount(view, article) {
    const was = drag;
    drag = null;
    view.classList.remove("dim-dragging");
    const svg = view.querySelector("svg");
    if (!svg || !article) return;
    applyAll(svg, article);
    if (was) persist();
    if (svg.dataset.dimDrag) return;
    svg.dataset.dimDrag = "1";
    const end = (ev) => {
      if (!drag || (ev && ev.pointerId !== drag.pointerId)) return;
      drag = null;
      view.classList.remove("dim-dragging");
      persist();
    };
    svg.addEventListener("pointerdown", (ev) => {
      const label = ev.target.closest?.("g.dim-label[data-dim]");
      const g = label ? byId(svg, label.dataset.dim) : ev.target.closest?.("g.dim");
      if (!g || !g.classList.contains("dim")) return;
      if (view.dataset.article && view.dataset.article !== article) return;
      ev.preventDefault();
      try { svg.setPointerCapture(ev.pointerId); } catch { /* старый жест уже отпущен */ }
      const p = svgPoint(svg, ev), cur = (mem[article] && mem[article][g.dataset.i]) || {};
      drag = {
        pointerId: ev.pointerId, g, svg, article,
        mode: g.dataset.kind === "arc" ? "radius" : (label ? "along" : "ext"),
        x: p.x, y: p.y, base: { off: cur.off || 0, along: cur.along || 0, dr: cur.dr || 0 },
      };
      view.classList.add("dim-dragging");
    }, { passive: false });
    svg.addEventListener("pointermove", (ev) => {
      if (!drag || ev.pointerId !== drag.pointerId) return;
      ev.preventDefault();
      const p = svgPoint(drag.svg, ev), dx = p.x - drag.x, dy = p.y - drag.y, g = drag.g;
      const slot = bag(drag.article);
      let next = null;
      if (drag.mode === "radius") {
        const [mx, my] = unit2(+g.dataset.mx, +g.dataset.my);
        next = prune(applyArc(drag.svg, g, { dr: drag.base.dr + dx * mx + dy * my }));
      }
      else {
        const [ux, uy] = unit2(+g.dataset.ux, +g.dataset.uy), [ex, ey] = axis(g);
        const off = drag.base.off + (drag.mode === "ext" ? dx * ex + dy * ey : 0);
        const along = drag.base.along + (drag.mode === "along" ? dx * ux + dy * uy : 0);
        applyLinear(drag.svg, g, { off, along });
        next = prune({ off, along });
      }
      if (next) slot[g.dataset.i] = next; else delete slot[g.dataset.i];
      syncCover(drag.svg);
    }, { passive: false });
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
  }
  function reset(article) { drag = null; delete mem[article]; persist(); }
  function isCustom(view) { return !!view?.querySelector("g.dim[data-moved]"); }
  function serialize(view) {
    const svg = view.querySelector("svg");
    if (!svg) return "";
    const clone = svg.cloneNode(true);
    clone.removeAttribute("data-dim-drag");
    clone.querySelectorAll(".dim-hit").forEach((n) => n.remove());
    // Скрытые исходные линии (до сдвига и под слоем модели) не попадают в файл: PNG/PDF не зависят от display:none.
    clone.querySelectorAll("*").forEach((n) => { if (n.style.display === "none") n.remove(); });
    return new XMLSerializer().serializeToString(clone);
  }
  return { mount, reset, isCustom, serialize };
}
