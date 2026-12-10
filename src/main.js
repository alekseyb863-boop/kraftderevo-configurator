// UI конфигуратора: выбор артикула (плитки) -> ползунки/поля из описания параметров -> (debounce) -> воркер -> SVG на странице.
// Скачивание: SVG, PDF, STL, STEP.  Здесь нет ни replicad, ни OpenCascade: всё тяжёлое делает воркер.
import { svgToPngBlob } from "./png.js";
import { zipStore } from "./zip.js";
import { galkaLabel } from "./shared/H027-1/angle.js";
import { createDimDrag } from "./shared/render/dimdrag.js";
import { frameSvg, pinFrameBase } from "./shared/render/frame.js";

const $ = (id) => document.getElementById(id);
const BASE = import.meta.env.BASE_URL;
let articles = [], byId = {}, cur = null, values = {}, last = null, ready = false;
const dimDrag = createDimDrag();
/** Кадр: горизонталь исходного viewBox, вертикаль по содержимому. last.W/H — этот кадр (PNG/PDF берут ту же пропорцию). */
function fitFrame() {
  const svg = $("view").querySelector("svg");
  if (!svg || !last) return;
  const framed = frameSvg(svg);
  if (framed) {
    last.W = framed.W; last.H = framed.H;
    $("view").style.setProperty("--aw", framed.W);
    $("view").style.setProperty("--ah", framed.H);
  }
}
$("view").addEventListener("drawingframe", () => fitFrame());
let manual = new Set();                                                      // поля с auto, изменённые вручную (их умолчание больше не подставляется)
let reqId = 0, inflight = null, dirty = false, timer = 0, syncAll = false;
const pending = new Map();

const setStatus = (t, cls = "") => { const s = $("status"); s.textContent = t; s.className = "status " + cls; };
const call = (msg) => new Promise((resolve, reject) => { if (!worker) return reject(new Error("CAD-ядро не запущено")); const id = ++reqId; pending.set(id, { resolve, reject }); worker.postMessage({ id, ...msg }); });
// ---------- воркер, прогресс загрузки и показ ошибок (чтобы «загрузка CAD-ядра» никогда не висела молча) ----------
const mb = (n) => (n / 1048576).toFixed(1);
const diagText = () => [
  "Страница: " + location.href,
  "Браузер: " + navigator.userAgent,
  "Память устройства (deviceMemory, ГБ): " + (navigator.deviceMemory ?? "н/д") + "; ядер: " + (navigator.hardwareConcurrency ?? "н/д"),
  "Сеть: " + (navigator.connection ? [navigator.connection.effectiveType, navigator.connection.downlink && navigator.connection.downlink + " Мбит/с", navigator.connection.saveData && "экономия трафика ВКЛ"].filter(Boolean).join(", ") : "н/д"),
  "WebAssembly: " + (typeof WebAssembly === "object" ? "есть" : "НЕТ") + "; Worker: " + (typeof Worker === "function" ? "есть" : "НЕТ"),
  "Последний этап: " + lastStage,
].join("\n");
let lastStage = "старт", t0 = performance.now(), watchdog = 0;
function showError(text) {
  clearTimeout(watchdog); $("progress").hidden = true;
  setStatus("Ошибка: " + text, "err");
  const d = $("diag"); d.hidden = false; $("diag-text").textContent = "Ошибка: " + text + "\n" + diagText() + "\nВремя с начала загрузки: " + Math.round((performance.now() - t0) / 1000) + " с";
}
function showProgress(m) {
  lastStage = m.text + (m.total ? ` [${mb(m.loaded)} из ${mb(m.total)} МБ]` : "");
  const bar = $("progress"); bar.hidden = false;
  if (m.compiling) { bar.removeAttribute("value"); setStatus(m.text, "busy"); return; }
  if (m.total) { const pc = Math.min(99, Math.floor((m.loaded / m.total) * 100)); bar.value = pc; setStatus(`${m.text} ${pc}% (${mb(m.loaded)} МБ)`, "busy"); } else setStatus(m.text, "busy");
}
/** зарегистрировать SW (только в сборке) и коротко подождать готовности, чтобы первая загрузка WASM уже шла через кэш SW */
async function prepareServiceWorker() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  try {
    const root = new URL(import.meta.env.BASE_URL, location.href);
    await navigator.serviceWorker.register(new URL("sw.js", root).href, { scope: root.href });
    await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 2500))]);
  } catch { /* приватный режим, http, отказ — работаем без кэша */ }
}
// Воркер можно перезапустить: после фатального сбоя WASM (нехватка памяти, abort, memory access out of bounds — состояние ядра испорчено)
// или необработанной ошибки в уже готовом воркере старый поток завершается, ожидающие запросы отклоняются, новый поток грузит ядро
// (WASM — из кэша SW/кода) и перерисовывает текущий чертёж. Больше MAX_RESTARTS перезапусков за RESTART_WINDOW_MS — показать ошибку.
let worker = null, metaSeen = false, swReady = null, restarts = [];
const MAX_RESTARTS = 3, RESTART_WINDOW_MS = 5 * 60000;
function startWorker() {
  let w;
  try { w = new Worker(new URL("./worker/cad.worker.js", import.meta.url), { type: "module" }); }
  catch (e) { showError("не удалось создать фоновый поток (Web Worker): " + e.message + ". Нужен современный браузер (Chrome 80+/Safari 15+)."); return; }
  worker = w;
  w.onmessage = ({ data }) => {
    if (w !== worker) return;                                              // сообщение от уже остановленного потока
    if (data.type === "meta") { if (metaSeen) return; metaSeen = true; articles = data.articles; byId = Object.fromEntries(articles.map((a) => [a.id, a])); buildTiles(); const h = decodeURIComponent(location.hash.slice(1)); if (h === "tables") setTab("tables"); else if (h in byId) { tabArticle[byId[h].tab] = h; if (byId[h].tab === "tables") tableBaseManual = true; setTab(byId[h].tab); } else setTab("legs"); return; }
    if (data.type === "stage") return showProgress(data);
    if (data.type === "initerror") return showError(data.message + (data.stack ? "\n" + data.stack : ""));
    if (data.type === "ready") { window.__wasm = data.wasm; console.info("[wasm]", data.wasm); ready = true; clearTimeout(watchdog); $("progress").hidden = true; $("diag").hidden = true; setStatus("готово"); request(0); return; }
    if (data.type === "checked") return onChecked(data);
    const p = pending.get(data.id); if (p) pending.delete(data.id);
    if (p) data.type === "error" ? p.reject(new Error(data.message)) : p.resolve(data);
    if (data.type === "error" && data.fatal) restartWorker(data.message);
  };
  w.onerror = (e) => {
    if (w !== worker) return;
    const msg = (e.message || "скрипт воркера не загрузился или упал") + (e.filename ? ` (${e.filename}:${e.lineno})` : "");
    if (ready) { e.preventDefault?.(); restartWorker(msg); return; }      // ядро уже работало — перезапуск, а не тупик
    showError("воркер: " + msg + (e.message ? "" : ". Возможные причины: блокировка скриптов, нехватка памяти, устаревший браузер."));
  };
  w.onmessageerror = () => { if (w === worker) showError("воркер: ошибка передачи данных"); };
  // init (скачивание WASM) — после готовности SW, чтобы ядро попало в Cache Storage уже с первого визита
  (swReady ||= prepareServiceWorker()).finally(() => { if (worker === w) w.postMessage({ type: "init", base: new URL(BASE, location.href).href }); });
  // если за минуту CAD-ядро не готово: не пугаем ошибкой (мобильный интернет может быть медленным), но показываем диагностику
  clearTimeout(watchdog);
  watchdog = setTimeout(() => { if (!ready) { const d = $("diag"); d.hidden = false; $("diag-text").textContent = "Загрузка идёт дольше обычного (> 60 с).\n" + diagText(); } }, 60000);
}
function restartWorker(reason) {
  const now = Date.now(); restarts = restarts.filter((t) => now - t < RESTART_WINDOW_MS);
  console.warn("[воркер] сбой, перезапуск:", reason);
  const old = worker; worker = null; ready = false;
  try { old && old.terminate(); } catch { /* уже остановлен */ }
  const err = new Error("CAD-ядро перезапускается после сбоя (" + reason + ")");
  for (const [, p] of pending) p.reject(err);
  pending.clear();
  if (restarts.length >= MAX_RESTARTS) { showError(`CAD-ядро падает повторно (${restarts.length + 1} раз за 5 минут): ${reason}. Обновите страницу; если повторяется — уменьшите размеры или закройте другие вкладки.`); return; }
  restarts.push(now); window.__restarts = (window.__restarts || 0) + 1;
  setStatus("Сбой CAD-ядра — перезапускаю…", "busy");
  startWorker();
}
startWorker();
addEventListener("error", (e) => { if (!ready && e.message) showError(e.message); });
addEventListener("unhandledrejection", (e) => { if (!ready) showError(String(e.reason && e.reason.message || e.reason)); });
$("diag-copy").onclick = async () => { try { await navigator.clipboard.writeText($("diag-text").textContent); $("diag-copy").textContent = "Скопировано"; } catch { const r = document.createRange(); r.selectNodeContents($("diag-text")); getSelection().removeAllRanges(); getSelection().addRange(r); } };

// ---------- вкладки: Ножки (каталог артикулов), Столешницы (параметрическая столешница без артикулов), Столы (позже) ----------
let tab = "legs";
const tabArticle = {};
const TABLE_DEFAULT = "TABLE_H098";                             // вкладка «Столы»: ножки по умолчанию — подстолье Н098
const TABLE_SLAB_DEFAULT = "TABLE_KLASSIKA";                    // для столешницы из слэба — подстолье Классика (если пользователь сам не выбрал другие ножки)
let tableBaseManual = false;                                   // true: ножки на «Столах» выбраны вручную (плитка или ссылка), автосмену на Классику не делать
let accOpen = "top";                                            // «Столы»: открытый блок аккордеона (top | legs)                                          // последний выбранный артикул на каждой вкладке
function preferredTableBase(species) {
  return species === "Слэб" && byId[TABLE_SLAB_DEFAULT] ? TABLE_SLAB_DEFAULT : TABLE_DEFAULT;
}
function setTab(t) {
  tab = t; document.body.className = "tab-" + t;
  for (const b of document.querySelectorAll(".tabs .tab")) b.setAttribute("aria-selected", String(b.dataset.tab === t));
  const legs = t === "legs";
  for (const id of ["tiles", "about"]) $(id).hidden = !legs;
  document.querySelector(".search").hidden = !legs; if (!legs) $("search-empty").hidden = true; else applySearch();
  $("show-len-row").hidden = t !== "legs";
  $("params-h").hidden = t === "tables";
  const list = articles.filter((a) => a.tab === t), id = tabArticle[t] && byId[tabArticle[t]]?.tab === t ? tabArticle[t] : t === "tables" && byId[TABLE_DEFAULT] ? TABLE_DEFAULT : list[0]?.id;
  if (id) selectArticle(id);
}
for (const b of document.querySelectorAll(".tabs .tab")) b.onclick = () => { if (b.dataset.tab !== tab) setTab(b.dataset.tab); };

// ---------- плитки артикулов ----------
function buildTiles() {
  const label = (a) => a.cardLabel ?? (a.name.startsWith(a.type + " ") ? a.name.slice(a.type.length + 1) : a.name);
  // длинное название не уменьшается, а обрезается с «…» (CSS); полное название — во всплывающей подсказке
  // необязательные поля артикула: cardSubtitle — подпись вместо типа, cardTooltip — строки всплывающей подсказки (вместо стандартной title)
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const tile = (a) => a.cardTooltip
    ? `<button type="button" class="tile" role="radio" aria-checked="false" data-article="${a.id}" data-search="${esc(searchKey(a, label(a)))}" data-tip="${esc(a.cardTooltip.join("\n"))}" aria-description="${esc(a.cardTooltip.join(". "))}"><b>${label(a)}</b><small>${a.cardSubtitle ?? a.type}</small></button>`
    : `<button type="button" class="tile" role="radio" aria-checked="false" data-article="${a.id}" data-search="${esc(searchKey(a, label(a)))}" title="${a.about}"><b title="${label(a)}">${label(a)}</b><small>${a.cardSubtitle ?? a.type}</small></button>`;
  const legs = articles.filter((a) => a.tab === "legs");                          // плитки — только вкладка «Ножки»
  const cats = [...new Set(legs.map((a) => a.category))];                       // категории — в порядке реестра: Ножки и опоры, Подстолья, Подстолья Круглые, Рейлы, Вешалки, Под раковины, Другое
  $("tiles").innerHTML = cats.map((c) => `<section class="cat" data-category="${c}"><h2>${c}</h2><div class="tiles">${legs.filter((a) => a.category === c).map(tile).join("")}</div></section>`).join("");
  for (const b of $("tiles").querySelectorAll(".tile")) b.onclick = () => selectArticle(b.dataset.article);
  for (const b of $("tiles").querySelectorAll(".tile[data-tip]")) {
    b.addEventListener("mouseenter", () => showTip(b)); b.addEventListener("focus", () => showTip(b));
    b.addEventListener("mouseleave", hideTip); b.addEventListener("blur", hideTip);
  }
}
// ---------- поиск по карточкам: форма (название карточки) и артикулы (id, название, подпись с кодами) ----------
// регистр не важен; латинские буквы, похожие на кириллические (H/Н, A/А, B/В, K/К …), считаются одинаковыми; «_» = «-», «ё» = «е»
const LOOKALIKE = { a: "а", b: "в", c: "с", e: "е", h: "н", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у", "ё": "е", _: "-" };
const normSearch = (s) => String(s).toLowerCase().replace(/[abcehkmoptxyё_]/g, (ch) => LOOKALIKE[ch]).replace(/\s+/g, " ").trim();
function searchKey(a, lbl) { return normSearch([lbl, a.name, a.id, a.cardSubtitle ?? ""].join(" | ")); }
const SEARCH_MIN = 3, SEARCH_DEBOUNCE_MS = 300;
let searchTimer = 0;
function applySearch() {
  const q = normSearch($("search").value), on = q.length >= SEARCH_MIN;
  let total = 0;
  for (const sec of $("tiles").querySelectorAll(".cat")) {
    let n = 0;
    for (const t of sec.querySelectorAll(".tile")) { const ok = !on || t.dataset.search.includes(q); t.hidden = !ok; n += ok; }
    sec.hidden = n === 0; total += n;
  }
  $("search-empty").hidden = !(on && total === 0);
  hideTip();
}
$("search").addEventListener("input", () => { $("search-clear").hidden = !$("search").value; clearTimeout(searchTimer); searchTimer = setTimeout(applySearch, SEARCH_DEBOUNCE_MS); });
$("search").addEventListener("keydown", (e) => { if (e.key === "Escape" && $("search").value) { e.preventDefault(); $("search-clear").click(); } });
$("search-clear").onclick = () => { clearTimeout(searchTimer); $("search").value = ""; $("search-clear").hidden = true; applySearch(); $("search").focus(); };

// всплывающая подсказка карточки: один элемент в body (position: fixed — не обрезается сеткой карточек), прижимается к краям окна
const tipEl = Object.assign(document.createElement("div"), { className: "card-tip", role: "tooltip", hidden: true });
document.body.append(tipEl);
function showTip(b) {
  tipEl.innerHTML = b.dataset.tip.split("\n").map((t, i) => `<div${i === 0 ? ' class="t"' : ""}></div>`).join("");
  b.dataset.tip.split("\n").forEach((t, i) => { tipEl.children[i].textContent = t; });
  tipEl.hidden = false;
  const r = b.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight, m = 8;
  let x = Math.min(Math.max(m, r.left), window.innerWidth - w - m), y = r.bottom + 6;
  if (y + h > window.innerHeight - m) y = Math.max(m, r.top - h - 6);
  tipEl.style.left = x + "px"; tipEl.style.top = y + "px";
}
function hideTip() { tipEl.hidden = true; }
// мобильные: после касания подсказка остаётся (нет mouseleave) — прячем при прокрутке страницы или любого контейнера (capture), при движении пальца и касании вне карточки
window.addEventListener("scroll", hideTip, { capture: true, passive: true });
window.addEventListener("touchmove", hideTip, { passive: true });
document.addEventListener("pointerdown", (e) => { if (!tipEl.hidden && !e.target.closest?.(".tile[data-tip]")) hideTip(); }, { passive: true });
function selectArticle(id) {
  const prev = cur, keep = prev && prev.tab === "tables" && byId[id].tab === "tables" ? values : null;
  cur = byId[id]; values = { ...cur.defaults }; last = null; tabArticle[cur.tab] = id;
  // «Столы»: при смене ножек столешница, отступы, цвет и окрашивание сохраняются
  if (keep) for (const c of cur.controls) if (!c.key.startsWith("leg_") && c.key in keep) values[c.key] = keep[c.key];
  if (!keep) manual = new Set();
  applyAuto();
  // слэб: если ножки ещё не выбирали вручную, ставим Классику (в том числе при первом заходе, если материал по умолчанию — слэб)
  if (cur.tab === "tables" && !tableBaseManual) {
    const want = preferredTableBase(values.species);
    if (want && id !== want && byId[want]) return selectArticle(want);
  }
  for (const b of $("tiles").querySelectorAll(".tile")) b.setAttribute("aria-checked", String(b.dataset.article === id));
  $("about").textContent = cur.about; history.replaceState(null, "", "#" + id);
  $("show-rodlen-row").hidden = !cur.hasRodLength;
  $("show-sway-row").hidden = !cur.hasSway;                              // «Раскачка» — только у подстолий                     // флажок метража прутка — только у артикулов с прутками (Н105)
  buildControls(); setButtons(false); request(0);
}

// ---------- поля параметров ----------
function controlRow(c) {
  const row = document.createElement("div"); row.dataset.key = c.key;
  if (c.depends) row.dataset.depends = c.depends;
  if (c.hideIf) row.__hideIf = c.hideIf;
  if (c.showIf) row.__showIf = c.showIf;
  if (c.box) row.__box = c.box;                                   // показать только при значениях других полей (живой край у слэба)                                   // скрыть поле при значениях других полей (покрытие у камня)
  if (c.type === "range") {
    row.className = "row";
    row.innerHTML = `<span>${c.label}</span><input type="range" min="${c.min}" max="${c.max}" step="${c.step}" aria-label="${c.label}"><input type="number" min="${c.min}" max="${c.max}" step="${c.step}" aria-label="${c.label}, число"><span class="unit">${c.unit}</span>`;
    const [r, n] = row.querySelectorAll("input"); r.value = n.value = values[c.key];
    r.oninput = () => { n.value = r.value; values[c.key] = Number(r.value); if (c.auto) manual.add(c.key); request(); };
    n.oninput = () => { if (n.value === "" || !Number.isFinite(Number(n.value))) return; r.value = n.value; values[c.key] = Number(n.value); if (c.auto) manual.add(c.key); request(); };
    n.onchange = () => { if (n.value === "") n.value = values[c.key]; syncAll = true; request(0); };
    r.onchange = () => { syncAll = true; request(0); };
    if (c.under === "galka") {
      const note = document.createElement("div");
      note.className = "live-note"; note.dataset.liveNote = "galka";
      row.append(note);
    }
  } else if (c.type === "int") {
    row.className = "row int";
    row.innerHTML = `<span>${c.label}</span><input type="number" min="${c.min}" max="${c.max}" step="1" aria-label="${c.label}">`;
    const n = row.querySelector("input"); n.value = values[c.key];
    n.oninput = () => { if (n.value === "" || !Number.isFinite(Number(n.value))) return; values[c.key] = Number(n.value); request(); };
    n.onchange = () => { if (n.value === "") n.value = values[c.key]; syncAll = true; request(0); };
  } else if (c.type === "check") {
    row.className = "row check";
    row.innerHTML = `<span>${c.label}</span><input type="checkbox" aria-label="${c.label}">`;
    const box = row.querySelector("input"); box.checked = !!values[c.key];
    box.onchange = () => { values[c.key] = box.checked; if (c.auto) manual.add(c.key); applyAuto(); applyDepends(); syncAll = true; request(0); };
  } else if (c.type === "select") {
    row.className = "row sel";
    const unit = c.unit ?? "мм";
    row.innerHTML = `<span>${c.label}</span><select aria-label="${c.label}">${optionsHtml(c.options, unit)}</select>`;
    const s = row.querySelector("select"); s.value = values[c.key];
    s.onchange = () => { values[c.key] = s.value; if (c.auto) manual.add(c.key); refreshThumbs(); applyAuto(); applyDepends(); refreshSelects(); if (c.key === "species") maybeSwitchTableBase(); syncAll = true; request(0); };
  } else if (c.type === "swatch") {
    // выбор тона: сетка миниатюр текстур выбранного материала
    row.className = "row swatch";
    const nm = (v) => (c.options.find((o) => o.value === v) || c.options[0]).label;
    row.innerHTML = `<span>${c.label}: <b></b></span><div class="swatches" role="radiogroup" aria-label="${c.label}">${c.options.map((o) => `<button type="button" class="sw" role="radio" aria-checked="false" data-v="${o.value}" title="${o.label}"><i></i><span>${o.label}</span></button>`).join("")}</div>`;
    // миниатюры: шаблон {dir} заменяется папкой текущего значения c.thumbBy (материал) — сетка обновляется при смене материала
    const thumbs = () => {
      // набор тонов зависит от материала (c.groupBy): лишние скрыть, недоступный текущий тон -> тон по умолчанию материала
      if (c.groupBy) {
        const g = (c.groupOf || {})[values[c.groupBy]] || "wood";
        for (const b of row.querySelectorAll(".sw")) b.hidden = (c.options.find((x) => x.value === b.dataset.v).group || "wood") !== g;
        if (!c.options.some((o) => o.value === values[c.key] && (o.group || "wood") === g)) values[c.key] = c.groupDef[g];
        mark();
      }
      const dir = c.thumbBy ? (c.thumbDir || {})[values[c.thumbBy]] ?? values[c.thumbBy] : "";
      for (const b of row.querySelectorAll(".sw")) { const o = c.options.find((x) => x.value === b.dataset.v); b.querySelector("i").style.backgroundImage = o.thumb ? `url('${BASE}${o.thumb.replace("{dir}", dir)}')` : ""; }
    };
    const mark = () => { row.querySelector("b").textContent = nm(values[c.key]); for (const b of row.querySelectorAll(".sw")) b.setAttribute("aria-checked", String(b.dataset.v === values[c.key])); };
    for (const b of row.querySelectorAll(".sw")) b.onclick = () => { values[c.key] = b.dataset.v; mark(); syncAll = true; request(0); };
    row.__mark = mark; row.__thumbs = thumbs; thumbs(); mark();
  } else {
    row.className = "row txt";
    const dl = `dl-${c.key}`;
    row.innerHTML = `<span>${c.label}</span><input type="text" list="${dl}" maxlength="40" aria-label="${c.label}"><datalist id="${dl}">${(c.suggestions || []).map((s) => `<option value="${s}">`).join("")}</datalist>`;
    const t = row.querySelector("input"); t.value = values[c.key];
    t.oninput = () => { values[c.key] = t.value; request(); };
    t.onchange = () => { if (!t.value.trim()) { t.value = c.def; values[c.key] = c.def; request(0); } };
  }
  return row;
}
/** умолчания, зависящие от других полей (c.auto): у слэба на «Столах» — 2000×1000×40, отступы 100/200 мм, текстура, лак, цвет «Белый», окрашивание, Классика WB 600 / D 170 / профиль 60×30; иначе c.def; ручные значения не трогаются */
function applyAuto() {
  for (const c of cur.controls) {
    if (!c.auto || manual.has(c.key)) continue;
    const on = Object.entries(c.auto.when || {}).every(([k, v]) => values[k] === v) && (!c.auto.any || c.auto.any.some((k) => values[k]));
    const v = on ? c.auto.value : c.def;
    if (values[c.key] === v) continue;
    values[c.key] = v;
    const row = $("controls").querySelector(`[data-key="${c.key}"]`);
    if (!row) continue;
    for (const el of row.querySelectorAll("input, select")) {
      if (el.type === "checkbox") el.checked = !!v;
      else el.value = v;
    }
  }
}
/** смена материала на «Слэб»: переключить ножки на Классику, если пользователь сам их ещё не выбирал */
function maybeSwitchTableBase() {
  if (cur?.tab !== "tables" || tableBaseManual) return;
  const want = preferredTableBase(values.species);
  if (want && cur.id !== want && byId[want]) selectArticle(want);
}
/** перерисовать миниатюры, зависящие от других полей (тон -> порода) */
function refreshThumbs() { for (const r of $("controls").querySelectorAll(".row.swatch")) r.__thumbs?.(); }
/** соседние поля с общим c.box («Живой край») — в один блок с заголовком; видимость блока — по showIf/hideIf первого поля */
function groupBoxes(container) {
  const rows = [...container.querySelectorAll(":scope > .row, :scope .acc-body > .row")];
  let box = null, name = null;
  for (const row of rows) {
    const b = row.__box;
    if (!b) { box = null; name = null; continue; }
    if (b !== name || !box || box.nextElementSibling !== row) {
      box = document.createElement("div"); box.className = "row checks"; box.dataset.box = b;
      box.innerHTML = `<span>${b}</span><div class="checks-list" role="group" aria-label="${b}"></div>`;
      box.__showIf = row.__showIf; box.__hideIf = row.__hideIf; row.before(box); name = b;
    }
    row.__showIf = row.__hideIf = undefined; box.querySelector(".checks-list").append(row);
  }
}
function applyDepends() {
  for (const row of $("controls").querySelectorAll("[data-depends]")) row.hidden = !values[row.dataset.depends];
  for (const row of $("controls").querySelectorAll(".row")) {
    if (row.__hideIf) row.hidden = Object.entries(row.__hideIf).some(([k, v]) => values[k] === v);
    if (row.__showIf) row.hidden = !Object.entries(row.__showIf).every(([k, v]) => values[k] === v);
  }
}
/** <option>-ы выпадающего списка; пункты с o.optgroup собираются в <optgroup label="…"> (подпись видна, не выбирается), порядок групп — как в списке */
function optionsHtml(options, unit) {
  const opt = (o) => `<option value="${o.value}">${o.label}${unit ? " " + unit : ""}</option>`;
  if (!options.some((o) => o.optgroup)) return options.map(opt).join("");
  const out = []; let cur = null;
  for (const o of options) {
    if (!o.optgroup) { cur = null; out.push(opt(o)); continue; }
    if (!cur || cur.label !== o.optgroup) { cur = { label: o.optgroup, items: [] }; out.push(cur); }
    cur.items.push(opt(o));
  }
  return out.map((x) => (typeof x === "string" ? x : `<optgroup label="${x.label}">${x.items.join("")}</optgroup>`)).join("");
}
/** видимость пунктов <select> с c.groupBy: пункт без group — для всех материалов; иначе только своя группа. Недоступное значение -> groupDef/def */
function optionInGroup(o, g) {
  if (Array.isArray(o.groups)) return o.groups.includes(g);
  if (o.group) return o.group === g;
  return true;
}
function refreshSelects() {
  if (!cur) return;
  for (const c of cur.controls) {
    if (c.type !== "select" || !c.groupBy) continue;
    const row = $("controls").querySelector(`[data-key="${c.key}"]`);
    if (!row) continue;
    const g = (c.groupOf || {})[values[c.groupBy]] || "wood";
    const unit = c.unit ?? "мм";
    const allowed = c.options.filter((o) => optionInGroup(o, g));
    if (!allowed.some((o) => o.value === String(values[c.key]))) values[c.key] = (c.groupDef && c.groupDef[g]) || c.def;
    const sel = row.querySelector("select");
    sel.innerHTML = optionsHtml(allowed, unit);
    sel.value = values[c.key];
  }
}
// «Столы»: два раскрывающихся блока — «Столешница» и «Ножки»; открыт всегда ровно один (открытие одного закрывает другой)
function buildTableControls(box) {
  const mk = (key, title) => {
    const d = document.createElement("details"); d.className = "acc"; d.dataset.acc = key; d.open = accOpen === key;
    d.innerHTML = `<summary><span>${title}</span><i aria-hidden="true"></i></summary><div class="acc-body"></div>`;
    d.querySelector("summary").addEventListener("click", (e) => {
      e.preventDefault();
      if (accOpen === key) return;                                  // открытый блок не закрывается щелчком — всегда открыт один
      accOpen = key; for (const x of box.querySelectorAll("details.acc")) x.open = x.dataset.acc === key;
    });
    box.append(d); return d.querySelector(".acc-body");
  };
  const top = mk("top", "Столешница"), legs = mk("legs", "Ножки");
  for (const c of cur.controls.filter((c) => c.group === "top")) top.append(controlRow(c));
  const tables = articles.filter((a) => a.tab === "tables"), esc = (x) => String(x).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const grid = document.createElement("div"); grid.className = "tiles leg-tiles"; grid.setAttribute("role", "radiogroup"); grid.setAttribute("aria-label", "Ножки");
  grid.innerHTML = tables.map((a) => `<button type="button" class="tile" role="radio" aria-checked="${a.id === cur.id}" data-article="${a.id}" title="${esc(a.about)}"><b>${esc(a.cardLabel)}</b><small>${esc(a.cardSubtitle ?? "")}</small></button>`).join("");
  for (const b of grid.querySelectorAll(".tile")) b.onclick = () => { if (b.dataset.article !== cur.id) { tableBaseManual = true; selectArticle(b.dataset.article); } };
  legs.append(grid);
  const lc = cur.controls.filter((c) => c.group === "legs"), main = lc.filter((c) => !c.extra), extra = lc.filter((c) => c.extra);
  for (const c of main) legs.append(controlRow(c));
  if (extra.length) {
    const det = document.createElement("details"); det.className = "extra"; det.open = false;
    det.innerHTML = "<summary>Дополнительно</summary>";
    for (const c of extra) det.append(controlRow(c));
    legs.append(det);
  }
  box.querySelector('details.acc[data-acc="legs"] summary span').textContent = "Ножки: " + cur.cardLabel;
}
function buildControls() {
  const box = $("controls"); box.innerHTML = "";
  if (cur.tab === "tables") { buildTableControls(box); groupBoxes(box); applyDepends(); refreshSelects(); return; }
  const main = cur.controls.filter((c) => !c.extra), extra = cur.controls.filter((c) => c.extra);
  for (const c of main) box.append(controlRow(c));
  if (extra.length) {
    const det = document.createElement("details"); det.className = "extra"; det.open = true;
    det.innerHTML = "<summary>Дополнительно</summary>";
    for (const c of extra) det.append(controlRow(c));
    box.append(det);
  }
  groupBoxes(box); applyDepends(); refreshSelects(); refreshLiveNotes();
}
/** показать в полях значения, которые вернул воркер после проверки (ограничения диапазонов, согласование параметров) */
function syncControls(p, force) {
  for (const row of $("controls").querySelectorAll("[data-key]")) {
    const k = row.dataset.key, box = row.querySelector("input[type=checkbox]");
    if (row.__mark) { values[k] = p[k]; row.__mark(); continue; }
    if (box) {
      if (!force && document.activeElement === box) continue;
      values[k] = !!p[k]; box.checked = !!p[k];
      continue;
    }
    const el = row.querySelector("select, input[type=number], input[type=text]"), r = row.querySelector("input[type=range]");
    if (!el) continue;
    if (!force && document.activeElement === el) continue;
    if (String(p[k]) === String(values[k]) && !force) continue;
    values[k] = p[k]; el.value = p[k]; if (r) r.value = p[k];
  }
  refreshThumbs(); applyDepends(); refreshLiveNotes();
}
$("show-len").onchange = () => request(0);
$("show-rodlen").onchange = () => request(0);
$("show-sway").onchange = () => request(0);
// «№ заказа»: поле активно только при включённой галочке; номер — крупный заголовок чертежа
$("show-order").onchange = () => { const on = $("show-order").checked; $("order-no").disabled = !on; if (on) $("order-no").focus(); if ($("order-no").value.trim() || cur?.hasOrderDims) request(0); };
$("order-no").oninput = () => request();                                  // «Показать метраж»: перерисовать с/без строки метража
$("reset").onclick = () => { values = { ...cur.defaults }; manual = new Set(); tableBaseManual = false; applyAuto(); buildControls(); request(0); };

function refreshLiveNotes() {
  for (const el of $("controls").querySelectorAll("[data-live-note]")) {
    el.textContent = el.dataset.liveNote === "galka" ? galkaLabel(values) : "";
  }
}
// ---------- перерисовка: debounce + «последний запрос побеждает» ----------
// правка во время расчёта (edited): чертёж показываем, но поля из его параметров не обновляем — иначе syncControls вернёт в них старые значения
// (с кэшем модели ответ приходит за 1–2 мс, раньше, чем закончился ввод); новый запрос уже стоит в очереди
let edited = false;
function request(delay = 220) { refreshLiveNotes(); if (inflight) edited = true; clearTimeout(timer); timer = setTimeout(pump, delay); }
async function pump() {
  if (!ready || !cur) return;
  if (inflight) { dirty = true; return; }
  const art = cur.id, snapshot = { ...values }, force = syncAll; syncAll = false;
  inflight = art; dirty = false; edited = false; setStatus("считаю…", "busy");
  try {
    const r = await call({ type: "draw", article: art, params: snapshot, showLen: $("show-len").checked, showRodLen: !$("show-rodlen-row").hidden && $("show-rodlen").checked, showSway: !$("show-sway-row").hidden && $("show-sway").checked, order: $("show-order").checked ? $("order-no").value : "", orderOn: $("show-order").checked });
    if (!dirty && cur.id === art) show(r, force, edited);
  } catch (e) { setStatus("ошибка: " + e.message, "err"); console.error(e); }
  finally { inflight = null; if (dirty) request(0); }
}
function show(r, force, stale = false) {
  const occ = r.occ || null;
  delete r.occ;                                                              // грани только для обрезки при перетаскивании, не в объекте чертежа (тесты его сериализуют)
  last = r; $("view").innerHTML = r.svg; $("view").dataset.article = r.article;
  pinFrameBase($("view").querySelector("svg"));                         // левое поле — до сдвига сохранённых размеров
  if (!r.error) dimDrag.mount($("view"), r.article, occ);
  fitFrame();
  if (stale) syncAll = syncAll || force; else syncControls(r.params, force);
  $("warnings").innerHTML = r.warnings.map((w) => `<li${r.error && w === r.error ? ' class="err"' : ""}>${w}</li>`).join("");
  showChecks(r);
  if (r.error) { setStatus("ошибка", "err"); setButtons(false); return; }
  setStatus(`готово · ${r.ms} мс`); setButtons(true);
}
/** полная проверка тела пришла отдельным сообщением воркера (позже чертежа) — дополнить результат текущего чертежа */
function onChecked(m) {
  if (!last || last.id !== m.id) return;                                   // чертёж уже сменился
  last.solid = m.solid; if (m.bbox) last.bbox = m.bbox;
  showChecks(last);
}
function showChecks(r) {
  const c = r.check, s = r.solid, a = r.adjust;
  // Отчёт о проверках в интерфейсе не показываем: результаты доступны тестам (window.__checks, data-атрибуты на #checks) и в console.debug.
  // solid.full === false: пока только быстрая проверка (число тел, габарит); полная придёт сообщением "checked"
  const checks = { overlap: c.ok ? "OK" : "FAIL", solid: s.ok ? "OK" : "FAIL", solidFull: s.full !== false, article: r.article, segments: c.segments, margin: c.margin, attempts: a.attempts, layout: a.layout,
    solids: s.solids, bbox: r.bbox, bboxOK: s.bboxOK };
  window.__checks = checks; Object.assign($("checks").dataset, { overlap: checks.overlap, solid: checks.solid, solidFull: String(checks.solidFull), attempts: String(a.attempts), solids: String(s.solids), bboxOk: String(!!s.bboxOK) });
  console.debug("[проверки]", checks);
  if (!c.ok) console.warn("[проверки] есть пересечения текста с линиями чертежа", c);        // для пользователя — ничего (чертёж всё равно подобран лучшим из вариантов)
  // r.error — явная ошибка артикула (например, стойка «Классики» не вписывается в рамку): не подрезаем параметр, показываем текст
  $("info").textContent = r.error || (s.ok ? "" : "Не удалось построить корректное тело для этих параметров — измените размеры или профиль.");
  $("info").hidden = !(r.error || !s.ok);
}
const setButtons = (on) => { for (const id of ["dl-png", "dl-pdf", "dl-stl", "reset-dims"]) $(id).disabled = !on; };
function drawingSvg() { return $("view").querySelector("svg") ? dimDrag.serialize($("view")) : (last?.svg || ""); }

// ---------- скачивание ----------
/** имя файла: при галочке «№ заказа» и непустом номере — сам номер (недопустимые в именах файлов символы / \ : * ? " < > | → «_»), иначе — обычное имя */
function fileBase(def) { const v = $("order-no").value.trim(); return $("show-order").checked && v ? v.replace(/[\/\\:*?"<>|]/g, "_") : def; }
function save(blob, name) { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
$("reset-dims").onclick = () => {
  if (!cur || !last || last.article !== cur.id) return;
  dimDrag.reset(cur.id);
  $("view").innerHTML = last.svg; $("view").dataset.article = cur.id;
  pinFrameBase($("view").querySelector("svg"));
  if (!last.error) dimDrag.mount($("view"), cur.id);
  fitFrame();
};
$("dl-png").onclick = async () => { if (!last) return; setStatus("PNG…", "busy"); try { save(await svgToPngBlob(drawingSvg(), last.W, last.H), fileBase(last.name) + ".png"); setStatus("PNG готов"); } catch (e) { setStatus("PNG: " + e.message, "err"); console.error(e); } };
// jsPDF + svg2pdf (+ html2canvas, DOMPurify) — отдельный чанк, грузится только при первом экспорте в PDF
let pdfModule = null;
const loadPdf = () => (pdfModule ||= import("./pdf.js").catch((e) => { pdfModule = null; throw new Error("не загрузился модуль PDF: " + e.message); }));
$("dl-pdf").onclick = async () => { if (!last) return; setStatus("PDF…", "busy"); try { const r = last, { svgToPdfBlob } = await loadPdf(); save(await svgToPdfBlob(drawingSvg(), r.W, r.H), fileBase(r.name) + ".pdf"); setStatus("PDF готов"); } catch (e) { setStatus("PDF: " + e.message, "err"); console.error(e); } };
$("dl-stl").onclick = async () => {
  if (!last) return; setStatus("STL…", "busy");
  try {
    const r = await call({ type: "export", format: "stl", article: last.article, params: last.params });
    const stem = fileBase((r.name || "").replace(/\.stl$/i, ""));
    if (r.files && r.files.length) {
      // стол: два STL в одном ZIP — один клик надёжно срабатывает в Chrome, в том числе на Android
      const entries = r.files.map((f) => ({ name: f.name.replace(r.name, stem), data: f.buffer }));
      save(new Blob([zipStore(entries)], { type: "application/zip" }), stem + ".zip");
      setStatus("STL готов");
    } else {
      save(new Blob([r.buffer], { type: "model/stl" }), stem + ".stl");
      setStatus("STL готов");
    }
  } catch (e) { setStatus("STL: " + e.message, "err"); }
};
setButtons(false);
window.__configurator = { get last() { return last; }, get values() { return values; }, get occ() { return dimDrag.occ(); }, get drawingSvg() { return drawingSvg(); }, crash: (mode) => call({ type: "__crash", mode }) };   // для автотестов (crash: проверка перезапуска воркера)
