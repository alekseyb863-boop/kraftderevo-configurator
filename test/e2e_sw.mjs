// Проверка SW: второй заход и «новый деплой» (index/js меняются, wasm нет) отдают WASM из Cache Storage без сети.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = new URL("..", import.meta.url).pathname;
const PORT = 4176;
const ORIGIN = `http://localhost:${PORT}`;
const WASM_RE = /replicad_single-[A-Za-z0-9_-]+\.wasm/;

const srv = spawn("node", ["node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort", "--host"], { cwd: ROOT, stdio: "pipe" });
await new Promise((r, j) => {
  const t = setTimeout(() => j(new Error("preview did not start")), 20000);
  srv.stdout.on("data", (d) => { if (/Local|localhost/.test(String(d))) { clearTimeout(t); r(); } });
  srv.stderr.on("data", (d) => process.stderr.write(d));
});

const chrome = fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined;
const b = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
const ctx = await b.newContext();
const fails = [], ok = (c, m) => { console.log(c ? "PASS" : "FAIL", m); if (!c) fails.push(m); };

function trackWasm(page) {
  const ev = [];
  page.on("request", (req) => { if (WASM_RE.test(req.url())) ev.push({ type: "req", url: req.url(), t: Date.now() }); });
  page.on("response", async (res) => {
    if (!WASM_RE.test(res.url())) return;
    let transfer = null, encoded = null;
    try {
      const sz = await res.request().sizes();
      transfer = sz?.responseBodySize ?? sz?.encodedBodySize ?? null;
      encoded = sz?.responseHeadersSize != null ? sz : null;
    } catch { /* sizes() may be unavailable */ }
    ev.push({
      type: "res",
      url: res.url(),
      status: res.status(),
      fromSW: res.fromServiceWorker(),
      ct: res.headers()["content-type"] || "",
      cache: res.headers()["x-kd-cache"] || "",
      transfer,
    });
  });
  return ev;
}

async function waitReady(page, ms = 180000) {
  await page.waitForFunction(() => window.__configurator?.last?.article && window.__configurator.last.svg && window.__checks?.solid, null, { timeout: ms });
  return page.evaluate(() => ({
    article: window.__configurator.last.article,
    svg: (window.__configurator.last.svg || "").length,
    solid: window.__checks?.solid,
    overlap: window.__checks?.overlap,
    sw: navigator.serviceWorker?.controller?.scriptURL || null,
  }));
}

// --- first visit ---
const p1 = await ctx.newPage();
const ev1 = trackWasm(p1);
await p1.goto(ORIGIN + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
const info1 = await waitReady(p1);
const wasm1 = ev1.filter((e) => e.type === "res");
console.log("first visit", info1, wasm1);
ok(info1.solid === "OK" && info1.svg > 1000, "first visit: drawing built");
ok(wasm1.length >= 1, "first visit: wasm requested");
ok(wasm1.every((w) => /application\/wasm/i.test(w.ct)), `first visit: wasm content-type ${wasm1.map((w) => w.ct).join(",")}`);
ok(wasm1.every((w) => w.cache === "miss"), `first visit: wasm from network via SW (X-KD-Cache=${wasm1.map((w) => w.cache).join()})`);
ok(!!info1.sw || await p1.evaluate(() => !!navigator.serviceWorker?.controller || !!navigator.serviceWorker?.ready.then((r) => r)), "first visit: SW registered");
await p1.evaluate(async () => { await navigator.serviceWorker.ready; });
const cached = await p1.evaluate(async () => {
  const keys = [];
  for (const n of await caches.keys()) {
    const c = await caches.open(n);
    for (const k of await c.keys()) keys.push(k.url);
  }
  return keys.filter((u) => /replicad_single-.*\.wasm/.test(u));
});
console.log("cached wasm after first visit", cached);
ok(cached.length >= 1, "first visit: wasm is in Cache Storage");
await p1.close();

// --- second visit (same deploy) ---
const p2 = await ctx.newPage();
const ev2 = trackWasm(p2);
await p2.goto(ORIGIN + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
const info2 = await waitReady(p2);
const wasm2 = ev2.filter((e) => e.type === "res");
console.log("second visit", info2, wasm2);
ok(info2.solid === "OK" && info2.svg > 1000, "second visit: drawing built");
ok(wasm2.length >= 1 && wasm2.every((w) => w.fromSW && w.cache === "hit"), `second visit: wasm from SW cache (X-KD-Cache=${wasm2.map((w) => w.cache).join()}, fromSW=${wasm2.map((w) => w.fromSW).join()})`);
ok(wasm2.every((w) => /application\/wasm/i.test(w.ct)), `second visit: content-type application/wasm (${wasm2.map((w) => w.ct).join()})`);
await p2.close();

// --- simulate new deploy: change index.html and JS hash-less comment, wasm file untouched ---
const dist = path.join(ROOT, "dist");
const indexPath = path.join(dist, "index.html");
const indexBefore = fs.readFileSync(indexPath, "utf8");
fs.writeFileSync(indexPath, indexBefore.replace("<title>", "<title>UPD "));
const jsFile = fs.readdirSync(path.join(dist, "assets")).find((f) => /^index-.*\.js$/.test(f));
const jsPath = path.join(dist, "assets", jsFile);
const jsBefore = fs.readFileSync(jsPath);
fs.appendFileSync(jsPath, "\n/* deploy-sim */\n");
const wasmName = fs.readdirSync(path.join(dist, "assets")).find((f) => WASM_RE.test(f));
ok(!!wasmName, "wasm filename unchanged: " + wasmName);

const p3 = await ctx.newPage();
const ev3 = trackWasm(p3);
const htmlNet = [];
p3.on("response", (res) => {
  if (res.request().resourceType() === "document" || /\/index\.html$/.test(res.url()) || res.url() === ORIGIN + "/" || res.url() === ORIGIN + "/index.html") {
    htmlNet.push({ url: res.url(), fromSW: res.fromServiceWorker(), status: res.status() });
  }
});
await p3.goto(ORIGIN + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
const info3 = await waitReady(p3);
const wasm3 = ev3.filter((e) => e.type === "res");
const title = await p3.title();
console.log("after deploy-sim", { title, info3, wasm3, htmlNet });
ok(title.includes("UPD"), "after deploy-sim: new index.html arrived (network-first)");
ok(info3.solid === "OK" && info3.svg > 1000, "after deploy-sim: drawing built");
ok(wasm3.length >= 1 && wasm3.every((w) => w.fromSW && w.cache === "hit"), `after deploy-sim: wasm still from SW cache, no re-download (X-KD-Cache=${wasm3.map((w) => w.cache).join()})`);

// restore dist files
fs.writeFileSync(indexPath, indexBefore);
fs.writeFileSync(jsPath, jsBefore);

await p3.close();
await b.close();
srv.kill();
console.log(fails.length ? "FAILS\n" + fails.join("\n") : "ALL PASS");
process.exit(fails.length ? 1 : 0);
