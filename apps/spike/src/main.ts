import { BOSSES, CAMPAIGN, WEAPONS, dev, type BossId, type EnemyType, type GateOp, type Sim, type SimEvent, type WeaponId } from "@breakline/sim";
import { Game, type Mode } from "./game";
import type { EngineKind, Tier } from "./renderer";
import { audio } from "./audio";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("view");
const hud = $("hud");
const banner = $("banner");
const menu = $("menu");
const pauseBox = $("pause");
const report = $("report");
const devBox = $("dev");
const gameHud = $("gameHud");
const ctrls = document.querySelector<HTMLElement>(".ctrls")!;
const params = new URLSearchParams(location.search);

let game: Game | null = null;
declare global { interface Window { __bench?: unknown; __parity?: unknown; __cycles?: unknown; __game?: Game | null } }

// ---------- menu population ----------
/** Free (no-payment) weapon path, ADR-0005: the default weapon for each level. */
const FREE_PATH: Array<[number, WeaponId]> = [[1, "W01"], [3, "W03"], [5, "W05"], [11, "W08"], [15, "W10"], [21, "W13"], [27, "W15"]];
const freeWeaponAt = (n: number): WeaponId => FREE_PATH.filter(([l]) => l <= n).pop()![1];
const modeSel = $<HTMLSelectElement>("mode");
const weaponSel = $<HTMLSelectElement>("weapon");
for (const id of Object.keys(CAMPAIGN)) {
  const row = CAMPAIGN[id]!;
  const o = document.createElement("option");
  o.value = id;
  o.textContent = `${id} · world ${Number(id.slice(1)) <= 10 ? "A" : Number(id.slice(1)) <= 20 ? "B" : "C"}${row[6] ? ` · boss ${row[6]}` : ""}`;
  modeSel.append(o);
}
modeSel.append(new Option("Stress: 120 enemies + 24 squad + boss", "STRESS"));
for (const w of Object.values(WEAPONS)) weaponSel.append(new Option(`${w.id} · ${w.mode} · dmg ${w.damage} · ${(30 / w.intervalTicks).toFixed(1)}/s`, w.id));
const syncWeapon = () => { weaponSel.value = modeSel.value === "STRESS" ? "W05" : freeWeaponAt(Number(modeSel.value.slice(1))); };
modeSel.addEventListener("change", syncWeapon);
modeSel.value = params.get("mode") ?? "L01";
syncWeapon();

// ---------- HUD ----------
function setBanner(text: string | null) {
  banner.hidden = text === null;
  if (text !== null) banner.textContent = text;
}

function pop(text: string, good: boolean) {
  const el = document.createElement("div");
  el.className = `pop ${good ? "good" : "bad"}`;
  el.textContent = text;
  $("pops").append(el);
  setTimeout(() => el.remove(), 1200);
}

function flashEdge() {
  const el = $("breachFlash");
  el.classList.remove("on");
  void el.offsetWidth;
  el.classList.add("on");
}

let lastSquad = -1;
function onState(sim: Sim, events: SimEvent[]) {
  const s = sim.state;
  const route = sim.level.routeLengthCm;
  ($("hudProgress") as HTMLElement).style.width = `${Math.min(100, (s.progress / route) * 100)}%`;
  // ADR-0010 frontline integrity: breach points left before the line falls.
  const line = $("hudLine");
  if (s.breachLimit > 0) {
    const left = Math.max(0, s.breachLimit - s.breaches);
    line.hidden = false;
    ($("hudLineFill") as HTMLElement).style.width = `${(left / s.breachLimit) * 100}%`;
    line.classList.toggle("low", left * 3 <= s.breachLimit);
  } else line.hidden = true;
  if (s.soldiers.length !== lastSquad) {
    const badge = $("squadBadge");
    $("hudSquad").textContent = String(s.soldiers.length);
    badge.classList.remove("bump");
    void badge.offsetWidth;
    if (s.soldiers.length > lastSquad && lastSquad >= 0) badge.classList.add("bump");
    lastSquad = s.soldiers.length;
  }
  for (const ev of events) {
    if (ev.t === "gate") {
      const d = ev.after - ev.before;
      pop(d > 0 ? `+${d} recruits` : d < 0 ? `−${-d} soldiers` : "Squad full", d >= 0);
    } else if (ev.t === "final") pop(sim.level.bossId ? "Final wave: stop the boss!" : "Final wave: hold the line!", true);
    else if (ev.t === "telegraph") pop("Dodge!", false);
    else if (ev.t === "breach") { pop(`Breach! ${Math.max(0, s.breachLimit - ev.total)} left`, false); flashEdge(); }
  }
  // Keep the squad counter floating just above the front of the formation.
  if (game) {
    const pt = game.renderer.screenOf(s.anchorX, 2.3, 30);
    const badge = $("squadBadge");
    badge.style.left = `${pt.x}px`;
    badge.style.top = `${pt.y}px`;
    badge.style.bottom = "auto";
  }
  const bossEnemy = s.boss ? s.enemies.find((e) => e.id === s.boss!.enemyId) : undefined;
  $("bossBar").hidden = !bossEnemy;
  if (bossEnemy && s.boss) {
    $("bossName").textContent = `${s.boss.stats.id} · ${({ B1: "BREAKER", B2: "VENOM", B3: "IRONHIDE", B4: "BROODKEEPER", B5: "COLOSSUS" } as const)[s.boss.stats.id]}`;
    ($("bossFill") as HTMLElement).style.width = `${(bossEnemy.hp / bossEnemy.maxHp) * 100}%`;
  }
}

function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function showPlaying(on: boolean) {
  gameHud.hidden = !on;
  ctrls.hidden = !on;
  if (!on) { devBox.hidden = true; hud.hidden = true; }
}

async function startGame(mode: Mode, tier: Tier, engine: EngineKind, countdown = true, weapon?: WeaponId, god = false): Promise<Game> {
  game?.dispose();
  lastSquad = -1;
  $("pops").replaceChildren();
  const g = new Game(canvas, mode, tier, {
    onHud: (t) => (hud.textContent = t),
    onState,
    onBanner: setBanner,
    onPause: (reason) => { $("pauseText").textContent = reason; pauseBox.hidden = false; },
    onEnd: (res) => {
      const tag = g.devModified ? " (dev-modified)" : "";
      setBanner(`${res.outcome === "WON" ? "Line held" : res.lossReason === "LINE_BREACHED" ? "The line was breached" : `Defeated: ${res.lossReason?.toLowerCase().replace("_", " ")}`}\nscore ${res.score} · ${"★".repeat(res.stars)}${"☆".repeat(3 - res.stars)}${tag}`);
      report.textContent = JSON.stringify(res, null, 1);
      setTimeout(() => { menu.hidden = false; showPlaying(false); }, 1800);
    },
  }, { countdown, ...(weapon ? { weapon } : {}), god, models: !($<HTMLInputElement>("placeholders").checked || params.get("models") === "off") });
  await g.init(engine);
  menu.hidden = true;
  showPlaying(true);
  g.start();
  game = g;
  window.__game = g;
  (window as unknown as { __dev: typeof dev }).__dev = dev; // dev evidence scripts
  $("hudLevel").textContent = mode === "STRESS" ? "STRESS" : mode;
  onState(g.sim, []);
  return g;
}

const soundBox = $<HTMLInputElement>("sound");
soundBox.checked = !audio.muted;
soundBox.addEventListener("change", () => audio.setMuted(!soundBox.checked));
window.addEventListener("keydown", (e) => { if (e.key === "m" || e.key === "M") { audio.setMuted(!audio.muted); soundBox.checked = !audio.muted; } });
$("start").addEventListener("click", () => {
  audio.unlock();
  void startGame(modeSel.value, $<HTMLSelectElement>("tier").value as Tier, $<HTMLSelectElement>("engine").value as EngineKind, true,
    weaponSel.value as WeaponId, $<HTMLInputElement>("god").checked)
    .catch((e: unknown) => { report.textContent = String(e); menu.hidden = false; });
});
$("resume").addEventListener("click", () => { pauseBox.hidden = true; game?.resume(); });
$("quit").addEventListener("click", () => { pauseBox.hidden = true; game?.dispose(); game = null; setBanner(null); menu.hidden = false; showPlaying(false); });
$("trace").addEventListener("click", () => { if (game) download(`breakline-trace-${game.mode}-${game.tier}-${Date.now()}.json`, game.trace()); });
$("btnPause").addEventListener("click", () => game?.pause("Paused."));
for (const [id, dir] of [["btnL", -1], ["btnR", 1]] as const) {
  const b = $(id);
  b.addEventListener("pointerdown", () => game?.setButtonDir(dir));
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, () => game?.setButtonDir(0));
}

// ---------- developer tools ----------
const toggleDev = () => { if (game) devBox.hidden = !devBox.hidden; };
$("btnDev").addEventListener("click", toggleDev);
window.addEventListener("keydown", (e) => { if (e.key === "`") toggleDev(); });
const touch = () => { if (game) { game.devModified = true; $("devNote").textContent = "This run is dev-modified (no rewards)."; } };
$<HTMLSelectElement>("devSpeed").addEventListener("change", (e) => { if (game) game.timeScale = Number((e.target as HTMLSelectElement).value); });
$("devSpawn").addEventListener("click", () => { if (game) { touch(); dev.spawn(game.sim, $<HTMLSelectElement>("devEnemy").value as EnemyType, 10); } });
$("devBoss").addEventListener("click", () => { if (game) { touch(); dev.boss(game.sim, $<HTMLSelectElement>("devBossId").value as BossId); } });
$("devRecruit").addEventListener("click", () => { if (game) { touch(); dev.addSoldiers(game.sim, 5); } });
$("devKill").addEventListener("click", () => { if (game) { touch(); dev.killAll(game.sim); } });
$("devStats").addEventListener("click", () => { hud.hidden = !hud.hidden; });
// ADR-0010 frontline dev controls: squad size, health, weapon, incoming gates and barricades, breach rule, collision view.
const parseGate = (v: string): GateOp =>
  v.startsWith("+") ? { kind: "add", n: Number(v.slice(1)) }
  : v.startsWith("-") ? { kind: "sub", n: Number(v.slice(1)) }
  : v.startsWith("x") ? { kind: "mul", num: Number(v.slice(1)), den: 1 }
  : { kind: "div", d: Number(v.slice(1)) };
const devWeapon = $<HTMLSelectElement>("devWeapon");
for (const id of Object.keys(WEAPONS)) devWeapon.add(new Option(`${id} ${WEAPONS[id as WeaponId].mode}`, id));
$("devSquad").addEventListener("click", () => { if (game) { touch(); dev.setSquad(game.sim, Number($<HTMLInputElement>("devSquadN").value)); } });
$("devHp").addEventListener("click", () => { if (game) { touch(); dev.setHealth(game.sim, Number($<HTMLInputElement>("devHpPct").value)); } });
$("devWeaponSet").addEventListener("click", () => {
  if (!game) return;
  touch();
  const w = WEAPONS[devWeapon.value as WeaponId];
  dev.setWeapon(game.sim, w);
  game.renderer.setWeapon(w);
});
$("devGate").addEventListener("click", () => {
  if (game) { touch(); dev.gate(game.sim, parseGate($<HTMLSelectElement>("devGateL").value), parseGate($<HTMLSelectElement>("devGateR").value)); }
});
$("devBar").addEventListener("click", () => {
  if (!game) return;
  touch();
  const w = Number($<HTMLInputElement>("devBarW").value);
  const cx = Number($<HTMLInputElement>("devBarX").value);
  dev.barricade(game.sim, Math.round(cx - w / 2), Math.round(cx + w / 2));
});
$<HTMLSelectElement>("devBreach").addEventListener("change", (e) => { if (game) { touch(); dev.setBreachLimit(game.sim, Number((e.target as HTMLSelectElement).value)); } });
$<HTMLInputElement>("devColliders").addEventListener("change", (e) => { if (game) game.renderer.showColliders = (e.target as HTMLInputElement).checked; });
$("devAnims").addEventListener("click", () => { window.open(`${location.pathname}?viewer=all`, "_blank"); });
void BOSSES;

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
  showPlaying(false);
  const base = rows[1]?.heapMB ?? rows[0]!.heapMB;
  const last = rows[rows.length - 1]!.heapMB;
  const out = { rows, warmedBaselineMB: base, finalMB: last, growthPct: +(((last - base) / base) * 100).toFixed(1), gcExposed: !!gc };
  report.textContent += `\ngrowth vs warmed baseline: ${out.growthPct}% (target <= 15%)`;
  window.__cycles = out;
  return out;
}
$("cycle").addEventListener("click", () => void disposalCycles());

// ---------- automation hooks for local evidence runs (README "Evidence") ----------
async function auto() {
  if (params.has("viewer")) {
    menu.hidden = true;
    const { runViewer } = await import("./viewer");
    (window as unknown as { __viewer: unknown }).__viewer = await runViewer(canvas, params.get("viewer") || "all");
    return;
  }
  if (params.has("parity")) {
    const { runParity } = await import("./parity");
    window.__parity = await runParity();
    report.textContent = JSON.stringify(window.__parity, null, 1).slice(0, 4000);
    return;
  }
  if (params.has("cycles")) { await disposalCycles(Number(params.get("cycles")) || 10); return; }
  if (params.has("auto")) {
    const mode = params.get("mode") ?? "STRESS";
    const tier = (params.get("tier") ?? "low") as Tier;
    const eng = (params.get("engine") ?? "webgl2") as EngineKind;
    const weapon = (params.get("weapon") ?? undefined) as WeaponId | undefined;
    const g = await startGame(mode, tier, eng, false, weapon, params.has("god"));
    if (params.has("capture")) g.fixedStep = true;
    if (params.has("skip")) { g.fastForward(Number(params.get("skip")) || 0); g.devModified = true; }
    if (params.has("stats")) hud.hidden = false;
    if (params.has("colliders")) g.renderer.showColliders = true;
    if (params.has("squad")) { dev.addSoldiers(g.sim, Math.max(0, Number(params.get("squad")) - 1)); g.devModified = true; }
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
