// Кэш хэшированных ассетов (имя уже содержит хэш содержимого). После деплоя GitHub Pages
// меняет ETag, но файл assets/replicad_single-<hash>.wasm тот же — его не качаем заново.
const ASSET_CACHE = "kraftderevo-assets-v1";
const PAGE_CACHE = "kraftderevo-pages-v1";
const META_CACHE = "kraftderevo-meta-v1";
const KEEP_WASM = 2;
const KEEP_OTHER = 30;

const HASHED = /\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.[A-Za-z0-9]+$/i;
const isHashedAsset = (url) => HASHED.test(new URL(url, self.location.href).pathname);
const isWasm = (url) => /\.wasm$/i.test(new URL(url, self.location.href).pathname);
const metaKey = (url) => new Request(self.location.origin + "/.__kd_meta?u=" + encodeURIComponent(url));

function isPageRequest(req) {
  if (req.mode === "navigate" || req.destination === "document") return true;
  const path = new URL(req.url).pathname;
  return path.endsWith("/index.html") || /\/index\.html$/.test(path) || path.endsWith("/");
}

/** ответ WASM всегда с MIME application/wasm (instantiateStreaming). X-KD-Cache — hit/miss для проверки. */
function tagged(url, res, hit) {
  const headers = new Headers(res.headers);
  headers.set("X-KD-Cache", hit ? "hit" : "miss");
  if (isWasm(url)) {
    const type = (headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (type !== "application/wasm") {
      headers.set("Content-Type", "application/wasm");
      headers.delete("content-encoding");
    }
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function touch(url) {
  try {
    const c = await caches.open(META_CACHE);
    await c.put(metaKey(url), new Response(JSON.stringify({ t: Date.now() }), { headers: { "content-type": "application/json" } }));
  } catch { /* квота / приватный режим */ }
}

async function lastAccess(url) {
  try {
    const c = await caches.open(META_CACHE);
    const r = await c.match(metaKey(url));
    if (!r) return 0;
    return (await r.json()).t || 0;
  } catch { return 0; }
}

async function prune() {
  const assets = await caches.open(ASSET_CACHE);
  const keys = await assets.keys();
  const timed = await Promise.all(keys.map(async (k) => ({ k, t: await lastAccess(k.url), wasm: isWasm(k.url) })));
  const drop = (list, keep) => list.sort((a, b) => a.t - b.t).slice(0, Math.max(0, list.length - keep));
  const gone = [...drop(timed.filter((x) => x.wasm), KEEP_WASM), ...drop(timed.filter((x) => !x.wasm), KEEP_OTHER)];
  const meta = await caches.open(META_CACHE);
  for (const { k } of gone) {
    await assets.delete(k);
    await meta.delete(metaKey(k.url));
  }
}

// Попадание отдаём ровно тем Response, что лежит в Cache Storage (без new Response): к нему Chrome привязывает кэш скомпилированного
// кода WASM (WebAssembly.compileStreaming в воркере) — повторный заход не компилирует ядро заново. Поэтому в кэш кладётся копия,
// уже помеченная X-KD-Cache: hit и с MIME application/wasm, а по сети (первый заход) уходит копия с пометкой miss.
async function cacheFirst(req, event) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(req);
  if (hit) {
    touch(req.url);
    return hit.headers.get("X-KD-Cache") === "hit" ? hit : tagged(req.url, hit, true);   // старые записи (до этой версии SW) — как раньше
  }
  const fresh = await fetch(req);
  if (fresh && fresh.ok) {
    const toCache = tagged(req.url, fresh.clone(), true), out = tagged(req.url, fresh, false);
    event.waitUntil((async () => {
      try {
        await cache.put(req, toCache);
        await touch(req.url);
        prune();
      } catch (e) {
        if (e && e.name === "QuotaExceededError") {
          try { await prune(); await cache.put(req, tagged(req.url, await fetch(req), true)); await touch(req.url); } catch { /* нет места */ }
        }
      }
    })());
    return out;
  }
  return fresh;
}

async function networkFirst(req) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.ok) {
      try { await cache.put(req, fresh.clone()); } catch { /* */ }
    }
    return fresh;
  } catch (err) {
    const cached = await cache.match(req) || await cache.match(new Request(new URL("index.html", self.registration.scope)));
    if (cached) return cached;
    throw err;
  }
}

self.addEventListener("install", (e) => { e.waitUntil(self.skipWaiting()); });
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keep = new Set([ASSET_CACHE, PAGE_CACHE, META_CACHE]);
    for (const n of await caches.keys()) if (!keep.has(n)) await caches.delete(n);
    await prune();
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/\/sw\.js$/i.test(url.pathname)) return;
  if (isPageRequest(req)) {
    event.respondWith(networkFirst(req));
    return;
  }
  if (isHashedAsset(req.url)) event.respondWith(cacheFirst(req, event));
});
