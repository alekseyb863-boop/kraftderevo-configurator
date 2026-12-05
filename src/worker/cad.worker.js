// Web Worker: OpenCascade (WASM) + replicad + отрисовка чертежа. UI-поток остаётся свободным.
// main -> {type:"init", base}                       => worker -> {type:"meta", articles} (сразу) и {type:"ready"} (после загрузки WASM)
// main -> {id, type:"draw", article, params, showLen} (showLen: строка «Метраж профиля» в текстовом блоке; showRodLen: «Метраж прутка» (у артикулов с rodLengthLines); showSway: «Раскачка…» (у подстолий с sway(), см. lib/sway.js); order: номер заказа — крупный заголовок, "" — нет; orderOn: галочка «№ заказа» включена — у артикулов с orderDims() на чертёж добавляются их размеры, напр. углы и длина наклона у 1187)       => {id, type:"drawn", svg, W, H, check, warnings, params, bbox, solid, adjust, ms}
// main -> {id, type:"export", format, article, params} => {id, type:"file", buffer, name} (одно тело) или {id, type:"files", name, files:[{name,buffer}]} (стол: столешница + подстолье)
import { setOC } from "replicad";
import opencascade from "replicad-opencascadejs";
import wasmUrl from "replicad-opencascadejs/wasm?url";
import { BY_ID, meta } from "../shared/registry.js";
import { fuseAll, checkSolid, assemble, checkAssembly, free } from "../shared/lib/model.js";
import { tableStlFiles } from "../shared/lib/tableExport.js";
import { buildDrawing } from "../shared/render/drawing.js";
import { setFonts } from "../shared/render/fonts.js";
import { lengthLine } from "../shared/lib/length.js";
import { withOrder } from "../shared/lib/order.js";
import { appendTextLines } from "../shared/render/text.js";
import { swayLine } from "../shared/lib/sway.js";
/** строка «Раскачка…» (если включена и у артикула есть расчёт) */
const swayLines = (S, p, on) => { if (!on || !S.sway) return []; const r = S.sway(p); return r ? [swayLine(r)] : []; };

let resolveBase;
const basePromise = new Promise((r) => (resolveBase = r));
const WASM_SIZE_HINT = 22_980_260;                       // ~23 МБ: ориентир для процентов (сервер отдаёт gzip, content-length не совпадает с реальным размером)
const stage = (text, extra = {}) => self.postMessage({ type: "stage", text, ...extra });
/** скачать файл с отчётом о ходе загрузки (мобильный интернет: 23 МБ видно, что идёт, а не «висит») */
async function fetchBytes(url, label, sizeHint, report = false) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`не скачался файл ${url.split("/").pop()}: HTTP ${resp.status} ${resp.statusText}`);
  const enc = resp.headers.get("content-encoding"), cl = Number(resp.headers.get("content-length")) || 0;
  const total = !enc && cl ? cl : sizeHint || cl;
  if (!resp.body || !resp.body.getReader || !total) return new Uint8Array(await resp.arrayBuffer());
  const reader = resp.body.getReader(), chunks = []; let loaded = 0, lastPost = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); loaded += value.length;
    const now = performance.now();
    if (report && now - lastPost > 150) { lastPost = now; stage(label, { loaded, total }); }
  }
  const out = new Uint8Array(loaded); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  if (report) stage(label, { loaded, total });
  return out;
}
async function init() {
  const base = await basePromise, url = (n) => new URL(`fonts/${n}`, base).href;
  stage("Скачиваю CAD-ядро (OpenCascade WASM, ~23 МБ)…", { loaded: 0, total: WASM_SIZE_HINT });
  const [wasmBinary, reg, bold] = await Promise.all([
    fetchBytes(wasmUrl, "Скачиваю CAD-ядро (OpenCascade WASM, ~23 МБ)…", WASM_SIZE_HINT, true),
    fetchBytes(url("DejaVuSans.ttf"), "Шрифт…").then((u) => u.buffer),
    fetchBytes(url("DejaVuSans-Bold.ttf"), "Шрифт…").then((u) => u.buffer)]);
  stage("Запускаю CAD-ядро (компиляция WASM, на телефоне до 10–20 секунд)…", { loaded: wasmBinary.length, total: wasmBinary.length, compiling: true });
  let oc;
  try {
    // wasmBinary: без instantiateStreaming (не зависит от MIME-типа ответа), любая ошибка компиляции/памяти попадает сюда
    oc = await opencascade({ wasmBinary, locateFile: () => wasmUrl });
  } catch (e) {
    const mem = /memory|alloc|RangeError/i.test(String(e && (e.stack || e.message || e))) ? " (похоже, браузеру не хватило памяти под WASM)" : "";
    throw new Error("не удалось запустить WASM: " + String((e && e.message) || e) + mem);
  }
  setOC(oc);
  setFonts(reg, bold);
}
const fail = (e) => self.postMessage({ type: "initerror", message: String((e && e.message) || e), stack: String((e && e.stack) || "").split("\n").slice(0, 4).join(" | ") });
const ready = init().then(() => self.postMessage({ type: "ready" }), (e) => { fail(e); throw e; });
ready.catch(() => {});                                   // ошибка уже отправлена в UI; без unhandled rejection
self.addEventListener("unhandledrejection", (ev) => fail(ev.reason));
self.postMessage({ type: "meta", articles: meta() });

function build(article, raw) {
  const S = BY_ID[article];
  if (!S) throw new Error("неизвестный артикул " + article);
  const { p, warnings } = S.normalize(raw);
  const error = S.derive?.(p)?.error || null;
  if (error) return { S, p, warnings: warnings.includes(error) ? warnings : [...warnings, error], solid: null, pieces: null, error };
  // spec.assembly: тела касаются только в точках и не сливаются — один compound из отдельных тел (проверка по каждому телу), а не fuseAll
  const pieces = S.assembly ? S.parts(p) : null, solid = pieces ? assemble(pieces) : fuseAll(S.parts(p));
  return { S, p, warnings, solid, pieces };
}
/** простой чертёж-заглушка с текстом ошибки (без тела), чтобы UI показал сообщение и не оставил старый чертёж */
function errorSvg(msg) {
  const t = String(msg).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="400" viewBox="0 0 1600 400"><rect width="1600" height="400" fill="#fff"/><text x="80" y="200" font-size="36" font-family="DejaVu Sans, Arial, sans-serif" fill="#b00000">${t}</text></svg>`;
}
// текстуры тонов (public/tex/<id>.jpg) -> data:URI: SVG чертежа самодостаточен (PNG через canvas и PDF не подгружают внешние картинки)
const texCache = new Map();
async function texUri(id) {
  if (!texCache.has(id)) texCache.set(id, (async () => {
    const b = await fetchBytes(new URL(`tex/${id}.jpg`, await basePromise).href, "Текстура…");
    let bin = ""; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return "data:image/jpeg;base64," + btoa(bin);
  })().catch((e) => { texCache.delete(id); throw e; }));
  return texCache.get(id);
}
async function loadTextures(fills) { const ids = [...new Set(fills.filter((f) => f.tex).map((f) => f.tex))]; return Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await texUri(id)]))); }
const sizeName = (S, p) => `${S.id}_${S.expectBBox(p).map((v) => Math.round(v)).join("x")}`;

self.onmessage = async ({ data }) => {
  const { id, type } = data;
  if (type === "init") return resolveBase(data.base);
  try {
    await ready;
    if (type === "draw") {
      const t0 = performance.now(), built = build(data.article, data.params), { S, p, warnings, solid, pieces, error } = built;
      if (error) {
        self.postMessage({ id, type: "drawn", article: S.id, svg: errorSvg(error), W: 1600, H: 400, error,
          check: { ok: true, segments: 0, margin: 8 }, adjust: { attempts: 0, layout: S.layout, offsetK: 1, shrink: 1, labelShifts: [] },
          params: p, warnings, bbox: [0, 0, 0], expectBBox: S.expectBBox(p), solid: { solids: 0, valid: false, watertight: false, bboxOK: false, ok: false },
          name: sizeName(S, p), ms: Math.round(performance.now() - t0) });
        return;
      }
      try {
        const exp = S.expectBBox(p), chk = pieces ? checkAssembly(S.id, pieces, exp) : checkSolid(S.id, solid, exp);
        const fills = S.fills ? S.fills(p) : [], textures = await loadTextures(fills);
        const d = buildDrawing({ fills, textures, paint: S.paint ? S.paint(p, pieces || [solid]) : null, solid, view: S.view, layout: S.layout, makeDims: (k) => [...S.dims(p, k), ...(data.orderOn && S.orderDims ? S.orderDims(p, k) : [])], textLines: withOrder(appendTextLines(S.textLines(p), [...(data.showLen && S.profileLength ? [lengthLine(S.profileLength(p))] : []), ...(data.showRodLen && S.rodLengthLines ? S.rodLengthLines(p) : []), ...swayLines(S, p, data.showSway)]), data.order), extra: S.extraLines ? S.extraLines(p) : [], marks: S.marks ? S.marks(p) : [], soft: !!S.softOverlap, hlr: S.hlr ? S.hlr(p) : null });
        self.postMessage({ id, type: "drawn", article: S.id, svg: d.svg, W: d.W, H: d.H, check: d.check, adjust: d.adjust, params: p, warnings,
          bbox: chk.bbox, expectBBox: exp.map((v) => +v.toFixed(3)), solid: { solids: chk.solids, valid: chk.occValid, watertight: chk.watertight, bboxOK: chk.bboxOK, ok: chk.ok },
          name: sizeName(S, p), ms: Math.round(performance.now() - t0) });
      } finally { free(solid); free(pieces); }
    } else if (type === "export") {
      const { S, p, solid, pieces, error } = build(data.article, data.params);
      if (error) throw new Error(error);
      try {
        const baseName = sizeName(S, p);
        if (S.tab === "tables" && pieces && pieces.length >= 2) {
          const { files } = await tableStlFiles(pieces, p, baseName);
          const transfer = files.map((f) => f.buffer);
          self.postMessage({ id, type: "files", name: baseName, files }, transfer);
        } else {
          const blob = solid.blobSTL({ tolerance: 0.05, angularTolerance: 0.1, binary: true });
          const buffer = await blob.arrayBuffer();
          self.postMessage({ id, type: "file", buffer, name: `${baseName}.${data.format}` }, [buffer]);
        }
      } finally { free(solid); free(pieces); }
    }
  } catch (e) {
    self.postMessage({ id, type: "error", message: String((e && e.message) || e) });
  }
};
