// Web Worker: OpenCascade (WASM) + replicad + отрисовка чертежа. UI-поток остаётся свободным.
// main -> {type:"init", base}                       => worker -> {type:"meta", articles} (сразу) и {type:"ready"} (после загрузки WASM)
// main -> {id, type:"draw", article, params, showLen} (showLen: строка «Метраж профиля» в текстовом блоке; showRodLen: «Метраж прутка» (у артикулов с rodLengthLines); showSway: «Раскачка…» (у подстолий с sway(), см. lib/sway.js); order: номер заказа — крупный заголовок, "" — нет; orderOn: галочка «№ заказа» включена — у артикулов с orderDims() на чертёж добавляются их размеры, напр. углы и длина наклона у 1187)       => {id, type:"drawn", svg, W, H, check, warnings, params, bbox, solid, adjust, ms}
// worker -> {id, type:"checked", solid, bbox, ms} — полная проверка тела того же id, отдельно и позже (когда нет новых запросов)
// main -> {id, type:"export", format, article, params} => {id, type:"file", buffer, name} (одно тело) или {id, type:"files", name, files:[{name,buffer}]} (стол: столешница + подстолье)
import { setOC } from "replicad";
import opencascade from "replicad-opencascadejs";
import wasmUrl from "replicad-opencascadejs/wasm?url";
import { meta } from "../shared/registry.js";
import { free } from "../shared/lib/model.js";
import { tableStlFiles } from "../shared/lib/tableExport.js";
import { setFonts } from "../shared/render/fonts.js";
import { build, drawModel, fullCheck, release, sizeName, geoCache } from "../shared/pipeline.js";

let resolveBase;
const basePromise = new Promise((r) => (resolveBase = r));
const WASM_SIZE_HINT = 22_942_327;                       // ~23 МБ: ориентир для процентов (сервер отдаёт gzip, content-length не совпадает с реальным размером)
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
/**
 * WASM через WebAssembly.compileStreaming(fetch): компиляция идёт во время скачивания, и Chrome кэширует скомпилированный код
 * между заходами (code cache привязан к исходному Response из сети / HTTP-кэша / Cache Storage SW — поэтому Response не пересобираем,
 * прогресс считаем по его клону). Нет compileStreaming, не тот MIME, ошибка — прежний путь: байты + wasmBinary.
 */
async function compileStreaming(url, label) {
  if (typeof WebAssembly.compileStreaming !== "function") return null;
  let resp;
  try { resp = await fetch(url); } catch { return null; }
  if (!resp.ok) throw new Error(`не скачался файл ${url.split("/").pop()}: HTTP ${resp.status} ${resp.statusText}`);
  const type = (resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/wasm") { try { resp.body?.cancel(); } catch { /* */ } return null; }
  const enc = resp.headers.get("content-encoding"), cl = Number(resp.headers.get("content-length")) || 0, total = !enc && cl ? cl : WASM_SIZE_HINT;
  const counter = resp.clone();
  const progress = (async () => {                         // только индикатор: ошибки чтения клона не мешают компиляции
    try {
      const reader = counter.body.getReader(); let loaded = 0, lastPost = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        loaded += value.length;
        const now = performance.now();
        if (now - lastPost > 150) { lastPost = now; stage(label, { loaded, total }); }
      }
      stage("Запускаю CAD-ядро (компиляция WASM)…", { loaded, total: loaded, compiling: true });
    } catch { /* */ }
  })();
  try {
    const module = await WebAssembly.compileStreaming(resp);
    await progress;
    return module;
  } catch (e) {
    if (/memory|alloc|RangeError/i.test(String(e && (e.stack || e.message || e)))) throw e;
    console.warn("compileStreaming не удался, загружаю WASM байтами:", e);
    return null;
  }
}
async function init() {
  const base = await basePromise, url = (n) => new URL(`fonts/${n}`, base).href;
  const label = "Скачиваю CAD-ядро (OpenCascade WASM, ~23 МБ)…";
  stage(label, { loaded: 0, total: WASM_SIZE_HINT });
  const fontsP = Promise.all([fetchBytes(url("DejaVuSans.ttf"), "Шрифт…").then((u) => u.buffer), fetchBytes(url("DejaVuSans-Bold.ttf"), "Шрифт…").then((u) => u.buffer)]);
  let oc;
  try {
    const t0 = performance.now();
    const module = await compileStreaming(wasmUrl, label);
    if (module) {
      // готовый WebAssembly.Module -> instantiateWasm (emscripten): ошибка инстанцирования отклоняет ожидание, а не вешает его
      let rejectInst;
      const instFailed = new Promise((_, rej) => (rejectInst = rej));
      oc = await Promise.race([opencascade({ locateFile: () => wasmUrl, instantiateWasm(imports, done) { WebAssembly.instantiate(module, imports).then(done, rejectInst); return {}; } }), instFailed]);
      wasmInfo = { via: "compileStreaming", ms: Math.round(performance.now() - t0) };
    } else {
      const wasmBinary = await fetchBytes(wasmUrl, label, WASM_SIZE_HINT, true);
      stage("Запускаю CAD-ядро (компиляция WASM, на телефоне до 10–20 секунд)…", { loaded: wasmBinary.length, total: wasmBinary.length, compiling: true });
      // wasmBinary: без instantiateStreaming (не зависит от MIME-типа ответа), любая ошибка компиляции/памяти попадает сюда
      oc = await opencascade({ wasmBinary, locateFile: () => wasmUrl });
      wasmInfo = { via: "bytes", ms: Math.round(performance.now() - t0) };
    }
  } catch (e) {
    const mem = /memory|alloc|RangeError/i.test(String(e && (e.stack || e.message || e))) ? " (похоже, браузеру не хватило памяти под WASM)" : "";
    throw new Error("не удалось запустить WASM: " + String((e && e.message) || e) + mem);
  }
  const [reg, bold] = await fontsP;
  setOC(oc);
  setFonts(reg, bold);
}
let wasmInfo = null;
const fail = (e) => self.postMessage({ type: "initerror", message: String((e && e.message) || e), stack: String((e && e.stack) || "").split("\n").slice(0, 4).join(" | ") });
const ready = init().then(() => self.postMessage({ type: "ready", wasm: wasmInfo }), (e) => { fail(e); throw e; });
ready.catch(() => {});                                   // ошибка уже отправлена в UI; без unhandled rejection
self.addEventListener("unhandledrejection", (ev) => fail(ev.reason));
self.postMessage({ type: "meta", articles: meta() });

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

// Полная проверка тела (BRepCheck, сетка, объём, попарные пересечения) не задерживает чертёж: она запускается, когда новых запросов
// не было CHECK_IDLE_MS, и приходит отдельным сообщением {id, type:"checked", solid, bbox}. Новый запрос отменяет отложенную проверку.
const FATAL = /out of memory|memory access out of bounds|Aborted\(|abort\(|unreachable|Cannot enlarge memory|Array buffer allocation failed|RuntimeError|could not allocate memory/i;
const CHECK_IDLE_MS = 400;
// кэш геометрии (одна последняя модель + её проекция и результат полной проверки): «№ заказа», галочки, цвет/тон не пересобирают тело
const cache = geoCache();
let pendingCheck = null;
function cancelCheck() { if (pendingCheck) { clearTimeout(pendingCheck.timer); release(pendingCheck.model); pendingCheck = null; } }
function scheduleCheck(id, model) {
  cancelCheck();
  if (model.geo && model.geo.checked) {                    // та же геометрия уже проверена -> результат сразу, без ожидания
    try { self.postMessage({ id, type: "checked", ...fullCheck(model) }); } finally { release(model); }
    return;
  }
  const job = { model, timer: 0 };
  job.timer = setTimeout(() => {
    if (pendingCheck !== job) return;
    pendingCheck = null;
    try { const r = fullCheck(model); self.postMessage({ id, type: "checked", ...r }); }
    catch (e) {
      const message = String((e && e.message) || e);
      self.postMessage({ id, type: "checked", solid: { solids: 0, valid: false, watertight: false, bboxOK: false, ok: false, full: true }, error: message });
      if (FATAL.test(message) || e instanceof WebAssembly.RuntimeError) self.postMessage({ id: null, type: "error", message, fatal: true });
    }
    finally { release(model); }
  }, CHECK_IDLE_MS);
  pendingCheck = job;
}

self.onmessage = async ({ data }) => {
  const { id, type } = data;
  if (type === "init") return resolveBase(data.base);
  try {
    await ready;
    if (type === "__crash") {                             // только для автотеста перезапуска: имитация сбоя ядра
      if (data.mode === "uncaught") { setTimeout(() => { throw new Error("тестовый необработанный сбой воркера"); }); return; }
      throw new Error("RuntimeError: memory access out of bounds (тестовый сбой)");
    }
    if (type === "draw") {
      cancelCheck();
      const opts = { showLen: data.showLen, showRodLen: data.showRodLen, showSway: data.showSway, order: data.order, orderOn: data.orderOn, texUri };
      const { model, result } = await drawModel(data.article, data.params, opts, cache);
      self.postMessage({ id, ...result });
      if (result.error) release(model); else scheduleCheck(id, model);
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
    const message = String((e && e.message) || e);
    // после такой ошибки состояние WASM испорчено: главный поток перезапустит воркер (main.js restartWorker)
    self.postMessage({ id, type: "error", message, fatal: FATAL.test(message) || e instanceof WebAssembly.RuntimeError });
  }
};
