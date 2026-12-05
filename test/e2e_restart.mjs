// Перезапуск воркера после сбоя ядра: фатальная ошибка WASM (memory access out of bounds) и необработанная ошибка в воркере —
// ожидающий запрос отклоняется, поднимается новый воркер, чертёж перерисовывается; после этого обычная работа продолжается.
//   npm run build && node test/e2e_restart.mjs
import { spawn } from "node:child_process"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { chromium } from "playwright";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), PORT = 4183;
const srv = spawn("node", ["node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort"], { cwd: ROOT, stdio: "pipe" });
await new Promise((res, rej) => { srv.stdout.on("data", (d) => /localhost/.test(String(d)) && res()); setTimeout(() => rej(new Error("preview не стартовал")), 20000); });
const chrome = process.env.CHROME_PATH || (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined);
const browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
const fail = [], ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fail.push(m); };
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto(`http://localhost:${PORT}/`); await page.waitForSelector("#view svg", { timeout: 90000 });
  await page.waitForFunction(() => window.__configurator.last && window.__wasm);
  for (const mode of ["fatal", "uncaught"]) {
    const id0 = await page.evaluate(() => window.__configurator.last.id), n0 = await page.evaluate(() => window.__restarts || 0);
    const rej = await page.evaluate((m) => window.__configurator.crash(m).then(() => "resolved", (e) => e.message), mode);
    ok(mode === "uncaught" || /перезапускается|memory access/.test(rej), `${mode}: ожидающий запрос отклонён: ${rej}`);
    await page.waitForFunction((n) => (window.__restarts || 0) > n, n0, { timeout: 30000 });
    await page.waitForFunction((id) => window.__configurator.last && window.__configurator.last.id !== id && document.querySelector("#status").textContent.startsWith("готово"), id0, { timeout: 90000 });
    ok(true, `${mode}: воркер перезапущен (${await page.evaluate(() => window.__restarts)}), чертёж перерисован: ${await page.textContent("#status")}`);
  }
  // после перезапусков — обычная работа: смена артикула и параметра
  await page.click('#tiles .tile[data-article="KONSOL"]');
  await page.waitForFunction(() => window.__configurator.last?.article === "KONSOL", null, { timeout: 60000 });
  await page.fill('#controls [data-key="L"] input[type=number]', "1300"); await page.dispatchEvent('#controls [data-key="L"] input[type=number]', "change");
  await page.waitForFunction(() => window.__configurator.last?.params.L === 1300, null, { timeout: 60000 });
  ok(await page.evaluate(() => window.__configurator.last.solid.ok), "после перезапуска: KONSOL L=1300 построен, тело OK");
  ok(!(await page.isVisible("#diag")), "окно ошибки не показано");
  ok(errs.length === 0, "ошибок страницы нет" + (errs.length ? ": " + errs.join(" | ") : ""));
} finally { await browser.close(); srv.kill(); }
if (fail.length) { console.log(`FAIL ${fail.length}`); process.exit(1); } else console.log("ALL PASS");
