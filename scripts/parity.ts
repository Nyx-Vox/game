/**
 * Browser evidence runner (WP1-E/F). Builds nothing: expects `pnpm build` output served by
 * `pnpm --filter @breakline/spike preview` on PREVIEW_URL (default http://localhost:4173).
 * Uses a locally installed Chrome via CHROME_PATH. Frame times from a GPU-less/headless
 * machine are NOT device evidence; this checks correctness (parity, lifecycle, errors).
 */
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.PREVIEW_URL ?? "http://localhost:4173";
const exe = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const out = process.env.OUT_DIR ?? "evidence/browser";
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: exe,
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--js-flags=--expose-gc", "--enable-precise-memory-info"],
});
const page = await browser.newPage({ viewport: { width: 405, height: 720 } });
const errors: string[] = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));

const results: Record<string, unknown> = {};

await page.goto(`${base}/?parity=1`);
results.parity = await page.waitForFunction(() => window.__parity, null, { timeout: 120_000 }).then((h) => h.jsonValue());
console.log("parity", JSON.stringify(results.parity).slice(0, 300));

for (const mode of ["L01", "L06", "STRESS"]) {
  await page.goto(`${base}/?auto=1&mode=${mode}&tier=low&bench=12`);
  const trace = (await page.waitForFunction(() => window.__bench, null, { timeout: 60_000 }).then((h) => h.jsonValue())) as Record<string, unknown>;
  await page.screenshot({ path: `${out}/${mode}-low.png` });
  delete trace.frames;
  results[`run-${mode}`] = trace;
  console.log(mode, JSON.stringify(trace).slice(0, 400));
}

// Context loss + restore during a run.
await page.goto(`${base}/?auto=1&mode=L01&tier=low&losecontext=1`);
await page.waitForTimeout(4000);
results.contextLoss = await page.evaluate(() => ({
  pausedText: document.getElementById("pauseText")?.textContent,
  banner: document.getElementById("banner")?.textContent,
  paused: window.__game?.paused,
  tickAfter: window.__game?.sim.state.tick,
}));
console.log("contextLoss", results.contextLoss);

// Hidden tab: pause, wait, confirm no ticks advanced.
await page.goto(`${base}/?auto=1&mode=L01&tier=low`);
await page.waitForTimeout(1500);
results.hiddenTab = await page.evaluate(`(async () => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
  document.dispatchEvent(new Event("visibilitychange"));
  const t1 = window.__game.sim.state.tick;
  await new Promise((r) => setTimeout(r, 2000));
  const t2 = window.__game.sim.state.tick;
  return { paused: window.__game.paused, tickBefore: t1, tickAfter2s: t2, extraTicks: t2 - t1 };
})()`);
console.log("hiddenTab", results.hiddenTab);

await page.goto(`${base}/?cycles=10`);
results.disposal = await page.waitForFunction(() => window.__cycles, null, { timeout: 180_000 }).then((h) => h.jsonValue());
console.log("disposal", JSON.stringify(results.disposal));

results.consoleErrors = errors;
results.note = "Headless Chrome with SwiftShader (CPU rendering, no GPU). Frame times here are not device evidence.";
writeFileSync(`${out}/browser-evidence.json`, JSON.stringify(results, null, 1));
await browser.close();
console.log("errors:", errors.length, errors.slice(0, 5));
