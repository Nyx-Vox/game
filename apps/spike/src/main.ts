import { Game, type Mode } from "./game";
import type { EngineKind, Tier } from "./renderer";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("view");
const hud = $("hud");
const banner = $("banner");
const menu = $("menu");
const pauseBox = $("pause");
const report = $("report");
const params = new URLSearchParams(location.search);

let game: Game | null = null;
declare global { interface Window { __bench?: unknown; __parity?: unknown; __cycles?: unknown; __game?: Game | null } }

function setBanner(text: string | null) {
  banner.hidden = text === null;
  if (text !== null) banner.textContent = text;
}

function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function startGame(mode: Mode, tier: Tier, engine: EngineKind, countdown = true): Promise<Game> {
  game?.dispose();
  const g = new Game(canvas, mode, tier, {
    onHud: (t) => (hud.textContent = t),
    onBanner: setBanner,
    onPause: (reason) => { $("pauseText").textContent = reason; pauseBox.hidden = false; },
    onEnd: (res) => {
      setBanner(`${res.outcome === "WON" ? "Extraction complete" : `Defeated (${res.lossReason})`} · score ${res.score} · stars ${res.stars}`);
      report.textContent = JSON.stringify(res, null, 1);
      setTimeout(() => { menu.hidden = false; }, 1500);
    },
  }, { countdown });
  await g.init(engine);
  menu.hidden = true;
  g.start();
  game = g;
  window.__game = g;
  return g;
}

$("start").addEventListener("click", () => {
  void startGame($<HTMLSelectElement>("mode").value as Mode, $<HTMLSelectElement>("tier").value as Tier, $<HTMLSelectElement>("engine").value as EngineKind)
    .catch((e: unknown) => { report.textContent = String(e); menu.hidden = false; });
});
$("resume").addEventListener("click", () => { pauseBox.hidden = true; game?.resume(); });
$("quit").addEventListener("click", () => { pauseBox.hidden = true; game?.dispose(); game = null; setBanner(null); menu.hidden = false; });
$("trace").addEventListener("click", () => { if (game) download(`breakline-trace-${game.mode}-${game.tier}-${Date.now()}.json`, game.trace()); });
$("btnPause").addEventListener("click", () => game?.pause("Paused."));
for (const [id, dir] of [["btnL", -1], ["btnR", 1]] as const) {
  const b = $(id);
  b.addEventListener("pointerdown", () => game?.setButtonDir(dir));
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, () => game?.setButtonDir(0));
}

/** WP1-E: create/run/dispose 10 times and report JS heap growth (Chrome exposes performance.memory). */
async function disposalCycles(n = 10): Promise<object> {
  const heap = () => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? NaN;
  const gc = (globalThis as { gc?: () => void }).gc;
  const rows: Array<{ cycle: number; heapMB: number }> = [];
  for (let i = 0; i < n; i++) {
    const g = await startGame("STRESS", "low", "webgl2", false);
    await new Promise((r) => setTimeout(r, 1500));
    g.dispose();
    game = null;
    gc?.();
    await new Promise((r) => setTimeout(r, 300));
    rows.push({ cycle: i + 1, heapMB: +(heap() / 1048576).toFixed(1) });
    report.textContent = rows.map((r) => `cycle ${r.cycle}: heap ${r.heapMB} MB`).join("\n");
  }
  menu.hidden = false;
  const base = rows[1]?.heapMB ?? rows[0]!.heapMB;
  const last = rows[rows.length - 1]!.heapMB;
  const out = { rows, warmedBaselineMB: base, finalMB: last, growthPct: +(((last - base) / base) * 100).toFixed(1), gcExposed: !!gc };
  report.textContent += `\ngrowth vs warmed baseline: ${out.growthPct}% (target <= 15%)`;
  window.__cycles = out;
  return out;
}
$("cycle").addEventListener("click", () => void disposalCycles());

// Automation hooks for local evidence runs (see README "Evidence").
async function auto() {
  if (params.has("parity")) {
    const { runParity } = await import("./parity");
    window.__parity = await runParity();
    report.textContent = JSON.stringify(window.__parity, null, 1).slice(0, 4000);
    return;
  }
  if (params.has("cycles")) { await disposalCycles(Number(params.get("cycles")) || 10); return; }
  if (params.has("auto")) {
    const mode = (params.get("mode") ?? "STRESS") as Mode;
    const tier = (params.get("tier") ?? "low") as Tier;
    const eng = (params.get("engine") ?? "webgl2") as EngineKind;
    const g = await startGame(mode, tier, eng, false);
    const secs = Number(params.get("bench") ?? 0);
    if (params.has("losecontext")) {
      setTimeout(() => {
        const gl = canvas.getContext("webgl2");
        const ext = gl?.getExtension("WEBGL_lose_context");
        ext?.loseContext();
        setTimeout(() => ext?.restoreContext(), 1000);
      }, 1500);
    }
    if (secs > 0) setTimeout(() => { window.__bench = g.trace(); }, secs * 1000);
  }
}
void auto();
