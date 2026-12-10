// E2E «Скачать PNG» (desktop + Pixel 7): кнопки SVG/STEP убраны, PNG скачивается (высота 1280, ширина по кадрированному viewBox), валидный, не пустой, белый фон.
//   node test/e2e_png.mjs  (локально: vite preview на :4176)   |   URL=https://… node test/e2e_png.mjs  (живой сайт)   |   OUT=dir — куда класть скачанные PNG
import { spawn } from "node:child_process";
import fs from "node:fs";
import { chromium, devices } from "playwright";
const ROOT = new URL("..", import.meta.url).pathname, PORT = 4176, URL_ = process.env.URL || `http://localhost:${PORT}/`, OUT = process.env.OUT || "/tmp";
let srv; if (!process.env.URL) { srv = spawn("node", ["node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort"], { cwd: ROOT, stdio: "pipe" }); await new Promise((r) => srv.stdout.on("data", (d) => /localhost/.test(String(d)) && r())); }
const browser = await chromium.launch({ executablePath: fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined, args: ["--no-sandbox"] });
const fails = [], ok = (c, m) => { console.log(c ? "PASS" : "FAIL", m); if (!c) fails.push(m); };
for (const [name, opts] of [["desktop", { viewport: { width: 1500, height: 950 }, acceptDownloads: true }], ["mobile", { ...devices["Pixel 7"], acceptDownloads: true }]]) {
  const ctx = await browser.newContext(opts), page = await ctx.newPage(), errs = [];
  page.on("pageerror", (e) => errs.push(String(e))); page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await page.goto(URL_ + "#H027-1"); await page.waitForSelector("#view svg", { timeout: 120000 });
  await page.waitForFunction(() => window.__configurator.last && window.__configurator.last.article === "H027-1" && !document.getElementById("dl-png").disabled, null, { timeout: 60000 });
  const btns = await page.$$eval(".buttons button", (b) => b.map((x) => x.textContent));
  ok(JSON.stringify(btns) === JSON.stringify(["Скачать PNG", "Скачать PDF", "Скачать STL", "Сбросить", "Сбросить размеры"]), `${name}: кнопки: ${btns.join(" | ")}`);
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click("#dl-png")]);
  const file = `${OUT}/png_${name}_${d.suggestedFilename()}`; await d.saveAs(file);
  const buf = fs.readFileSync(file), w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), W = await page.evaluate(() => window.__configurator.last.W), H = await page.evaluate(() => window.__configurator.last.H);
  // не пусто: считаем тёмные и белые пиксели на canvas в отдельной странице
  const probe = await ctx.newPage(); await probe.goto("about:blank");
  const st = await probe.evaluate(async (b64) => { const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode(); const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const x = c.getContext("2d"); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let dark = 0, white = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] < 100 && d[i + 3] > 200) dark++; if (d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250 && d[i + 3] === 255) white++; } return { dark, white, total: d.length / 4, corner: Array.from(d.slice(0, 4)) }; }, buf.toString("base64"));
  const vb = await page.evaluate(() => { const v = document.querySelector("#view svg").viewBox.baseVal; return [v.width, v.height]; });
  ok(buf.subarray(1, 4).toString() === "PNG" && h === 1280 && w === Math.round(W * 1280 / H) && Math.abs(W - vb[0]) < 0.05 && Math.abs(H - vb[1]) < 0.05, `${name}: файл ${d.suggestedFilename()} ${w}×${h} (кадр ${W}×${H}, viewBox ${vb.map((n) => n.toFixed(2)).join("×")}), ${buf.length} байт`);
  ok(st.dark > 3000 && st.white / st.total > 0.9 && st.corner.join() === "255,255,255,255", `${name}: не пустой: тёмных пикселей ${st.dark}, белых ${(100 * st.white / st.total).toFixed(1)}%, фон белый непрозрачный`);
  for (const id of ["H098", "0011", "H050"]) {
    await page.click(`#tiles .tile[data-article="${id}"]`); await page.waitForFunction((a) => window.__configurator.last && window.__configurator.last.article === a, id, { timeout: 60000 });
    const [d2] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click("#dl-png")]); const f2 = `${OUT}/png_${name}_${d2.suggestedFilename()}`; await d2.saveAs(f2);
    const b2 = fs.readFileSync(f2), svgWH = await page.evaluate(() => [window.__configurator.last.W, window.__configurator.last.H]);
    ok(b2.readUInt32BE(20) === 1280 && b2.readUInt32BE(16) === Math.round(svgWH[0] * 1280 / svgWH[1]), `${name}: ${id}: ${b2.readUInt32BE(16)}×${b2.readUInt32BE(20)} (чертёж ${svgWH.join("×")})`);
  }
  ok(errs.length === 0, `${name}: ошибок консоли нет ${errs.join(" | ")}`);
  await page.screenshot({ path: `${OUT}/page_${name}.png` });
  await ctx.close();
}
await browser.close(); srv?.kill();
console.log(fails.length ? "FAILS" : "ALL PASS"); process.exit(fails.length ? 1 : 0);
