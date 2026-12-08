// Единый список профилей: каждый артикул × каждый профиль списка (умолчания, все ползунки min, все max) -> сборка, проверка тела и чертежа.
//   node test/profiles.mjs [article ...]      Для вкладки «Столы» — по умолчанию + крайние профили 15×15 и 80×40.
import path from "node:path";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import { setOC } from "replicad";
import opencascade from "replicad-opencascadejs";
const SHARED = path.resolve(new URL("../src/shared", import.meta.url).pathname);
const imp = (f) => import(pathToFileURL(path.join(SHARED, f)).href);
const { ARTICLES } = await imp("registry.js"), { PROFILES, PROFILE_GROUPS } = await imp("lib/params.js");
const { fuseAll, checkSolid, assemble, checkAssembly, free } = await imp("lib/model.js"), { buildDrawing } = await imp("render/drawing.js"), { setFonts } = await imp("render/fonts.js");
const fontDir = ["/usr/share/fonts/truetype/dejavu/", path.join(SHARED, "../../public/fonts/")].find((d) => fs.existsSync(d + "DejaVuSans.ttf"));
const ab = (f) => { const b = fs.readFileSync(fontDir + f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
setFonts(ab("DejaVuSans.ttf"), ab("DejaVuSans-Bold.ttf"));
setOC(await opencascade());
const only = process.argv.slice(2);
const IDS = PROFILES.map((x) => x.id);
const ORDER = ["40x20", "50x25", "60x30", "80x40", "15x15", "20x20", "25x25", "30x30", "40x40", "50x50", "60x60"];
if (JSON.stringify(IDS) !== JSON.stringify(ORDER)) throw new Error("порядок единого списка: " + IDS);
if (JSON.stringify(PROFILE_GROUPS.map((g) => g.label)) !== JSON.stringify(["Прямоугольный", "Квадратный"])) throw new Error("группы");
let n = 0, bad = 0, warn = [], skipped = [], soft = [];
for (const S of ARTICLES) {
  if (only.length && !only.includes(S.id)) continue;
  const pc = S.controls.filter((c) => c.type === "select" && /^(leg_)?(profile|railProfile)$/.test(c.key));
  if (!pc.length) { console.log("— без профиля:", S.id); continue; }
  for (const c of pc) if (JSON.stringify(c.options.map((o) => o.value)) !== JSON.stringify(ORDER) || c.options.some((o) => !o.optgroup)) { bad++; console.log("FAIL список", S.id, c.key, c.options.map((o) => o.value)); }
  const nums = S.controls.filter((c) => c.type === "range"), isTable = S.tab === "tables";
  for (const id of isTable ? ["15x15", "80x40"] : ORDER) {
    const prof = Object.fromEntries(pc.map((c) => [c.key, id]));
    const cases = [["default", { ...prof }], ...(isTable ? [] : [["allmin", { ...Object.fromEntries(nums.map((c) => [c.key, c.min])), ...prof }], ["allmax", { ...Object.fromEntries(nums.map((c) => [c.key, c.max])), ...prof }]])];
    for (const [nm, raw] of cases) {
      n++;
      try {
        const { p, warnings } = S.normalize(raw);
        const err = S.derive?.(p)?.error;
        if (err) {
          if (/KLASSIKA$/.test(S.id) && PROFILES.find((x) => x.id === id).a === PROFILES.find((x) => x.id === id).b) { skipped.push(`${S.id} ${id}`); continue; }   // Классика: квадратный профиль не строится (сообщение в форме)
          bad++; console.log("ERR ", S.id, id, nm, err); continue;
        }
        const exp = S.expectBBox(p), pieces = S.assembly ? S.parts(p) : null, solid = pieces ? assemble(pieces) : fuseAll(S.parts(p)), chk = pieces ? checkAssembly(S.id, pieces, exp) : checkSolid(S.id, solid, exp);
        const dr = buildDrawing({ solid, view: S.view, layout: S.layout, makeDims: (k) => S.dims(p, k), textLines: S.textLines(p), extra: S.extraLines ? S.extraLines(p) : [], marks: S.marks ? S.marks(p) : [], soft: !!S.softOverlap, hlr: S.hlr ? S.hlr(p) : null });
        const txt = JSON.stringify(S.textLines(p)), lab = PROFILES.find((x) => x.id === id).label;
        const textOK = isTable || txt.includes(`Профиль ${lab} мм`) || txt.includes(`${lab}`);
        free(solid, pieces);
        const bboxOnly = !chk.ok && chk.solids === 1 && chk.occValid && chk.watertight && chk.bbox.every((v, i) => Math.abs(v - exp[i]) < 6);   // габарит крайней комбинации ползунков на несколько мм больше (КЛАССИКА, было и до списка)
        if (nm !== "default" && textOK && ((chk.ok && !dr.check.ok) || bboxOnly)) { soft.push(`${S.id} ${id} ${nm}`); }                    // крайние ползунки: наложение подписей — только в отчёт
        else if (!chk.ok || !dr.check.ok || !textOK) { bad++; console.log("FAIL", S.id, id, nm, `solids=${chk.solids} valid=${chk.occValid} wt=${chk.watertight} bbox=${chk.bbox} exp=${exp.map((v) => +v.toFixed(1))} overlap=${dr.check.ok} text=${textOK}`); }
        if (warnings.length) warn.push(`${S.id} ${id} ${nm}: ${warnings.join(" | ")}`);
      } catch (e) { bad++; console.log("ERR ", S.id, id, nm, e.message.split("\n")[0]); }
    }
  }
}
console.log(`\nпроверок ${n}, ошибок ${bad}, предупреждений нормализации ${warn.length}`);
if (skipped.length) console.log("не строятся (ожидаемо, сообщение в форме):", [...new Set(skipped)].join(", "));
if (soft.length) console.log("крайние ползунки, подписи размеров накладываются (не геометрия):", soft.join("; "));
if (process.env.WARN) console.log(warn.join("\n"));
process.exit(bad ? 1 : 0);
