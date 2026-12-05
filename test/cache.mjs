// Кэш геометрии (pipeline.geoCache): негеометрические поля (цвет, тон, № заказа, галочки текстового блока) не пересобирают тело,
// а чертёж из кэша байт в байт совпадает с чертежом без кэша; геометрический параметр — пересборка.
//   node test/cache.mjs
import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { setOC } from "replicad"; import opencascade from "replicad-opencascadejs";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), rd = (f) => fs.readFileSync(path.join(ROOT, f));
const ab = (f) => { const b = rd("public/fonts/" + f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
setOC(await opencascade({ wasmBinary: rd("node_modules/replicad-opencascadejs/dist/replicad_single.wasm") }));
const P = await import("../src/shared/pipeline.js"); P.init({ fonts: [ab("DejaVuSans.ttf"), ab("DejaVuSans-Bold.ttf")] });
const texUri = async (id) => "data:image/jpeg;base64," + rd(`public/tex/${id}.jpg`).toString("base64");
let n = 0; const t = async (name, f) => { await f(); n++; console.log("PASS", name); };
const O = { showLen: true, showSway: true, showRodLen: true, order: "", orderOn: false, texUri };
const ref = (a, raw, o) => P.draw(a, raw, { ...O, ...o });
const cache = P.geoCache();
const viaCache = (a, raw, o) => P.draw(a, raw, { ...O, ...o }, cache);
const CASES = [["KONSOL", { color: "белый" }, { L: 1300 }], ["H031", { color: "серый" }, { H: 500 }], ["TUMBA_KUH", {}, { H: 500 }],
  ["STOL", { tone: "__last" }, { L: 1500 }], ["TABLE_SHP3", { legColor: "__last", tone: "__last", paint: true }, { L: 1500 }]];
for (const [a, nonGeo, geo] of CASES) {
  await t(`${a}: цвет/тон/№ заказа/галочки — из кэша, SVG как без кэша; геометрия — пересборка`, async () => {
    const S = (await import("../src/shared/registry.js")).BY_ID[a], last = (k) => { const c = S.controls.find((c) => c.key === k); return c.options ? c.options[c.options.length - 1].value : c.suggestions?.[1]; };
    const ng = Object.fromEntries(Object.entries(nonGeo).map(([k, v]) => [k, v === "__last" ? last(k) : v]));
    const r0 = await viaCache(a, {}, {});
    assert.equal(r0.cached, false);
    for (const [raw, o] of [[ng, {}], [{}, { order: "А-17", orderOn: true }], [{}, { showLen: false, showSway: false, showRodLen: false }]]) {
      const r = await viaCache(a, raw, o), e = await ref(a, raw, o);
      assert.equal(r.cached, true, JSON.stringify([raw, o]));
      assert.equal(r.svg, e.svg); assert.deepEqual(r.solid, e.solid); assert.deepEqual(r.check, e.check);
    }
    const r = await viaCache(a, geo, {}), e = await ref(a, geo, {});
    assert.equal(r.cached, false); assert.equal(r.svg, e.svg); assert.deepEqual(r.solid, e.solid);
  });
}
await t("стол со слэбом: смена высоты ножек берёт проекцию столешницы из кэша, чертёж как без кэша", async () => {
  const a = "TABLE_H098", A = { species: "Слэб", L: 2400, W: 900 }, B = { ...A, leg_H: 650 };
  await viaCache(a, A, {});
  const n0 = cache.slab.size, r = await viaCache(a, B, {}), e = await ref(a, B, {});
  assert.equal(r.cached, false); assert.equal(cache.slab.size, n0);       // новой записи столешницы нет — попадание
  const pts = (svg) => (svg.match(/<g id="geometry"[^>]*>([\s\S]*?)<\/g>/) || [])[1].match(/-?\d+(\.\d+)?/g).map(Number);
  const x = pts(r.svg), y = pts(e.svg);
  assert.equal(x.length, y.length); assert.ok(x.every((v, i) => Math.abs(v - y[i]) <= 0.011), "геометрия совпадает до 0.01 px");
  assert.equal(r.svg.replace(/<g id="geometry"[\s\S]*?<\/g>/, ""), e.svg.replace(/<g id="geometry"[\s\S]*?<\/g>/, ""));
  assert.deepEqual(r.solid, e.solid);
});
await t("кэш освобождается", async () => { P.clearCache(cache); assert.equal(cache.geo, null); });
console.log(`${n} PASS`);
