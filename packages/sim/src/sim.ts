/**
 * BREAKLINE authoritative simulation (02 §2–§6, 03 §2/§5, 07 §4).
 * Pure, integer-only, 30 Hz. No DOM, clock, renderer or Math.random.
 * The renderer only reads `state` and `events`; it never writes.
 */
import { BOSSES, BOSS_BODY, BOSS_FIRST_PATTERN_AGE, BOSS_TELEGRAPH_TICKS, ENEMIES, SPITTER_TELEGRAPH_TICKS } from "./catalog";
import { accumulate, assertInt, clamp, floorDiv, toInt } from "./fixed";
import { normalizeSeed, xorshift32 } from "./prng";
import { registerDevInternals } from "./dev";
import type {
  Barricade, Batch, BossId, BossState, Enemy, EnemyType, GateOp, LevelConfig, LossReason, Phase, QueuedSpawn, RunResult, SimEvent, Soldier, Station, WeaponStats,
} from "./types";

export const SIM_VERSION = "0.5.0";
export const TICK_HZ = 30;
/** ADR-0010: absolute run cap (240 s). Levels last route / ASSAULT_RATE seconds plus the final wave. */
export const HARD_CAP_TICKS = 7200;
export const FINAL_TICKS = 2700;
export const FINAL_SPAWN_DELAY = 30;

export const CORRIDOR_HALF = 400;
export const ANCHOR_CLAMP = 330;
export const LATERAL_STEP = 20; // 600 cm/s at 30 Hz
/**
 * ADR-0010 stationary frontline. The squad never travels: its front row stays on FRONT_Z and only moves
 * left/right. Level content is authored on a timeline measured in cm of "assault progress", which advances
 * at ASSAULT_RATE cm/s; it schedules when zombies enter and when gates/barricades reach the line.
 */
export const ASSAULT_RATE = 350; // timeline cm per second
export const FRONT_Z = 0;
/** Gates and barricades slide toward the squad at this speed (cm/s) and become visible ITEM_VIEW_Z away. */
export const ITEM_SPEED = 400;
export const ITEM_VIEW_Z = 3600;
export const BARRICADE_DEPTH = 70;
/** Zombies enter at the far end of the street: SPAWN_Z plus a per-zombie jitter below SPAWN_JITTER. */
export const SPAWN_Z = 3400;
export const SPAWN_JITTER = 400;
export const BOSS_SPAWN_Z = 3400;
/** A zombie that walks past this line (behind the squad) breaches the frontline. */
export const BREACH_Z = -400;
/** Provisional (ADR-0010): breach points that lose a level. Large zombies (E3/E4/E8) weigh 2. */
export const BREACH_LIMIT = 12;
/** Formation re-forming speed (cm per tick). Lateral is faster than LATERAL_STEP so the block keeps up. */
export const REFORM_X = 24;
export const REFORM_Z = 8;
/** Recruits join from behind the squad and move into their slots. */
export const RECRUIT_Z = -320;
export const SOLDIER_RADIUS = 22;
export const SOLDIER_HP = 100;
/** ADR-0010: raised from 24 so gate chains like 8+10=18, x2=36 work. */
export const SQUAD_CAP = 48;
/** Horde-mode formation (ADR-0006): wide, compact hex-packed block. Spacing > 2 radii, so no overlap. */
export const COL_SPACING = 50;
export const ROW_SPACING = 46;
export const MAX_COLS = 9;
export const LIVE_ENEMY_CAP = 120;
export const QUEUE_CAP = 600;
export const SPAWNS_PER_TICK = 12;
export const LATERAL_TOLERANCE = 350;
/** ADR-0008: regular zombies only turn toward a soldier inside this engagement box (cm ahead, cm lateral). */
export const ENGAGE_AHEAD = 450;
export const ENGAGE_LATERAL = 150;
/** Special pursuers (crawlers, sprinters) start hunting the nearest soldier from this far ahead. */
export const PURSUE_AHEAD = 700;
export const PURSUERS: ReadonlySet<string> = new Set(["E5", "E7"]);
/** Lane sway: amplitude (cm) and period (ticks) of each zombie's side-to-side drift. */
export const SWAY_CM = 45;
export const SWAY_TICKS = 96;
/** Local separation (every other tick): zombies closer than their radii sum push apart sideways, at most this far per pass. */
export const SEPARATION_STEP = 6;
export const SPAWN_SLOTS = [-300, -180, -60, 60, 180, 300] as const;

/** Runtime copy of a barricade: hits counts the soldiers it eliminated; done once it is behind the squad. */
export interface BarricadeState extends Barricade {
  hits: number;
  done: boolean;
}

export interface SimState {
  tick: number;
  phase: Phase;
  lossReason: LossReason;
  anchorX: number;
  /** ADR-0010 timeline position (cm). Nothing in the world moves with it; it only schedules content. */
  progress: number;
  progRem: number;
  target: number;
  soldiers: Soldier[];
  nextSoldierId: number;
  /** Formation shape in force: columns and slot count (slots can hold gaps while a barricade crosses). */
  formCols: number;
  formN: number;
  /** True while a barricade overlaps the squad: casualties leave gaps, the block closes up afterwards. */
  frozen: boolean;
  layoutDirty: boolean;
  enemies: Enemy[];
  nextEnemyId: number;
  queue: QueuedSpawn[];
  queueHead: number;
  prng: number;
  stations: Station[];
  stationsUsed: number;
  barricades: BarricadeState[];
  wavesFired: number;
  finalTick: number;
  finalWaveSpawned: boolean;
  boss: BossState | null;
  bossSpawned: boolean;
  bossDefeats: number;
  kills: number;
  breaches: number;
  breachLimit: number;
  gateChoices: Array<{ stationId: number; lane: "L" | "R"; before: number; after: number }>;
  refillCursor: number;
  hordeCursor: number;
  /** Rolling FNV-1a digest of per-checkpoint state. */
  digest: number;
}

export interface Sim {
  readonly level: LevelConfig;
  readonly weapon: WeaponStats;
  readonly state: SimState;
  /** Events produced by the most recent step(). */
  events: SimEvent[];
  step(targetCm: number): void;
  isOver(): boolean;
}

// ---------- helpers ----------

export function applyGate(n: number, op: GateOp): number {
  let r: number;
  switch (op.kind) {
    case "add": r = n + op.n; break;
    case "sub": r = n - op.n; break;
    case "mul": r = floorDiv(n * op.num, op.den); break;
    case "div": r = floorDiv(n, op.d); break;
  }
  return clamp(r, 0, SQUAD_CAP);
}

export function quantizeTarget(v: number): number {
  return clamp(toInt(v), -ANCHOR_CLAMP, ANCHOR_CLAMP);
}

function scaledHp(base: number, hpPct: number): number {
  return Math.max(1, floorDiv(base * hpPct, 100));
}

function dist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

const FNV_PRIME = 0x01000193;
function fnvMix(h: number, v: number): number {
  // Mix a 32-bit signed int as 4 bytes.
  let x = v | 0;
  for (let i = 0; i < 4; i++) {
    h ^= x & 0xff;
    h = Math.imul(h, FNV_PRIME) >>> 0;
    x >>>= 8;
  }
  return h;
}

export function stateDigest(s: SimState, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  const phaseCode = s.phase === "ASSAULT" ? 0 : s.phase === "FINAL" ? 1 : s.phase === "WON" ? 2 : 3;
  for (const v of [s.tick, phaseCode, s.anchorX, s.progress, s.progRem, s.kills, s.breaches, s.prng | 0, s.soldiers.length, s.enemies.length]) h = fnvMix(h, v);
  for (const so of s.soldiers) for (const v of [so.id, so.hp, so.x, so.z, so.cooldown, so.slot]) h = fnvMix(h, v);
  for (const e of s.enemies) for (const v of [e.id, e.hp, e.x, e.z, e.remX, e.remZ, e.atkCd, e.targetId, e.laneX ?? 0]) h = fnvMix(h, v);
  return h;
}

export const hex32 = (n: number): string => (n >>> 0).toString(16).padStart(8, "0");

/**
 * ADR-0010: physical z (cm from the front line) of a gate or barricade whose timeline point is `timelineZ`.
 * It reaches FRONT_Z exactly when progress reaches timelineZ. Renderers may pass a fractional progress.
 */
export function itemZ(timelineZ: number, progress: number): number {
  return floorDiv((timelineZ - progress) * ITEM_SPEED, ASSAULT_RATE);
}

// ---------- construction ----------

export function createSim(level: LevelConfig, weapon: WeaponStats): Sim {
  const startSoldiers = clamp(level.startSoldiers ?? 1, 1, SQUAD_CAP);
  const s: SimState = {
    tick: 0,
    phase: "ASSAULT",
    lossReason: null,
    anchorX: 0,
    progress: 0,
    progRem: 0,
    target: 0,
    soldiers: [],
    nextSoldierId: 1,
    formCols: 1,
    formN: 0,
    frozen: false,
    layoutDirty: false,
    enemies: [],
    nextEnemyId: 1,
    queue: [],
    queueHead: 0,
    prng: normalizeSeed(level.seed),
    stations: level.stations.slice(),
    stationsUsed: 0,
    barricades: level.barricades.map((b) => ({ ...b, hits: 0, done: false })),
    wavesFired: 0,
    finalTick: 0,
    finalWaveSpawned: false,
    boss: null,
    bossSpawned: false,
    bossDefeats: 0,
    kills: 0,
    breaches: 0,
    breachLimit: level.breachLimit ?? BREACH_LIMIT,
    gateChoices: [],
    refillCursor: 0,
    hordeCursor: 0,
    digest: 0x811c9dc5,
  };
  // Validate ordering of authored content once.
  for (let i = 1; i < level.stations.length; i++) if (level.stations[i]!.z <= level.stations[i - 1]!.z) throw new Error("stations not strictly ordered");
  for (let i = 1; i < level.waves.length; i++) if (level.waves[i]!.z < level.waves[i - 1]!.z) throw new Error("waves not ordered");
  const horde = level.horde ?? [];
  for (let i = 1; i < horde.length; i++) if (horde[i]!.z < horde[i - 1]!.z) throw new Error("horde not ordered");

  const sim: Sim = {
    level,
    weapon,
    state: s,
    events: [],
    step(targetCm: number) {
      if (s.phase === "WON" || s.phase === "LOST") return;
      sim.events = [];
      tick(sim, quantizeTarget(targetCm));
    },
    isOver: () => s.phase === "WON" || s.phase === "LOST",
  };
  addSoldiers(sim, startSoldiers);
  assignSlots(s, true);
  for (const so of s.soldiers) { const [x, z] = slotPos(s, so.slot); so.x = x; so.z = z; } // the opening squad starts in formation
  if (level.bossAtStart && level.bossId) spawnBoss(sim);
  registerDevInternals(sim, {
    enqueue: (batch) => enqueueBatch(s, batch),
    addSoldiers: (n) => { addSoldiers(sim, n); assignSlots(s, !s.frozen); },
    spawnBoss: (id) => spawnBoss(sim, id),
    addStation: (st) => insertStation(s, st),
    addBarricade: (b) => insertBarricade(s, b),
    removeSoldiers: (n) => { removeHighestSoldiers(sim, Math.min(n, s.soldiers.length - 1)); assignSlots(s, !s.frozen); },
    setWeapon: (w) => { (sim as { weapon: WeaponStats }).weapon = w; },
  });
  return sim;
}

function insertStation(s: SimState, st: Omit<Station, "id" | "z"> & { leadCm: number }): void {
  const z = s.progress + Math.max(1, st.leadCm);
  let i = s.stations.length;
  while (i > s.stationsUsed && s.stations[i - 1]!.z >= z) i--;
  const id = 1 + s.stations.reduce((m, x) => Math.max(m, x.id), 0);
  s.stations.splice(i, 0, { id, z, left: st.left, right: st.right });
  // Keep strictly ascending z after the insertion point.
  for (let k = i + 1; k < s.stations.length; k++) if (s.stations[k]!.z <= s.stations[k - 1]!.z) s.stations[k] = { ...s.stations[k]!, z: s.stations[k - 1]!.z + 1 };
}

function insertBarricade(s: SimState, b: Omit<Barricade, "id" | "z"> & { leadCm: number }): void {
  const id = 1 + s.barricades.reduce((m, x) => Math.max(m, x.id), 0);
  s.barricades.push({ id, z: s.progress + Math.max(1, b.leadCm), xMin: b.xMin, xMax: b.xMax, hits: 0, done: false });
}

function addSoldiers(sim: Sim, n: number, recruit = false): void {
  const s = sim.state;
  for (let i = 0; i < n; i++) {
    const id = s.nextSoldierId++;
    // 02 §4: first eligible shot staggered by soldier ID modulo interval. Recruits arrive from behind the line.
    s.soldiers.push({ id, hp: SOLDIER_HP, x: s.anchorX, z: recruit ? RECRUIT_Z : FRONT_Z, cooldown: id % sim.weapon.intervalTicks, slot: 0 });
  }
}

function removeHighestSoldiers(sim: Sim, n: number): void {
  // Soldiers are kept sorted by ascending ID, so the highest IDs are at the end.
  const s = sim.state;
  const gone = s.soldiers.splice(Math.max(0, s.soldiers.length - n), n);
  for (const so of gone) sim.events.push({ t: "soldierDied", soldierId: so.id, cause: "gate" });
}

/** Columns for a squad of n (ADR-0006): smallest c with 5c^2 >= 8n (c ~ 1.26 sqrt n), capped at MAX_COLS. */
export function formationCols(n: number): number {
  let c = 1;
  while (c < MAX_COLS && c < n && 5 * c * c < 8 * n) c++;
  return c;
}

/**
 * Formation slots (ADR-0006 shape, ADR-0010 stability). compact = re-rank living soldiers by ID into
 * slots 0..n-1 (front row first). Without compaction, new soldiers take slots after the last one and
 * casualties leave gaps: used while a barricade crosses the squad, so survivors never step into its path.
 */
function assignSlots(s: SimState, compact: boolean): void {
  const n = s.soldiers.length;
  if (compact) {
    s.formCols = formationCols(Math.max(1, n));
    s.formN = n;
    for (let i = 0; i < n; i++) s.soldiers[i]!.slot = i;
    s.layoutDirty = false;
    return;
  }
  let maxSlot = -1;
  for (const so of s.soldiers) if (so.slot >= 0 && so.slot < s.formN) maxSlot = Math.max(maxSlot, so.slot);
  for (const so of s.soldiers) if (so.slot >= s.formN || so.slot < 0 || (so.slot === 0 && so.id > 0 && isNew(s, so))) so.slot = ++maxSlot;
  s.formN = Math.max(s.formN, maxSlot + 1);
  s.layoutDirty = true;
}
// A soldier added since the last slot assignment carries slot 0 and has never been placed (it sits on its spawn point).
function isNew(s: SimState, so: Soldier): boolean {
  for (const o of s.soldiers) if (o !== so && o.slot === 0 && o.id < so.id) return true;
  return false;
}

/** Target position of a formation slot: hex-packed rows, each centred on the anchor, shifted to fit the street. */
export function slotPos(s: Pick<SimState, "formCols" | "formN" | "anchorX">, slot: number): [number, number] {
  const cols = s.formCols;
  const lim = CORRIDOR_HALF - SOLDIER_RADIUS;
  const half = floorDiv(cols * COL_SPACING, 2); // includes the hex offset
  const cx = clamp(s.anchorX, -lim + half, lim - half);
  const row = floorDiv(slot, cols);
  const inRow = Math.max(1, Math.min(cols, s.formN - row * cols));
  const col = slot - row * cols;
  const halfSteps = 2 * col - (inRow - 1);
  const hex = row % 2 === 1 ? floorDiv(COL_SPACING, 2) : 0;
  return [clamp(cx + floorDiv(halfSteps * COL_SPACING, 2) + hex, -lim, lim), FRONT_Z - ROW_SPACING * row];
}

function moveSoldiers(s: SimState): void {
  for (const so of s.soldiers) {
    const [tx, tz] = slotPos(s, so.slot);
    so.x += clamp(tx - so.x, -REFORM_X, REFORM_X);
    so.z += clamp(tz - so.z, -REFORM_Z, REFORM_Z);
  }
}

function enqueueBatch(s: SimState, batch: Batch): void {
  const rotation = (s.prng = xorshift32(s.prng)) % 6;
  let k = 0;
  for (const [type, count] of batch) {
    for (let i = 0; i < count; i++) {
      if (s.queue.length - s.queueHead >= QUEUE_CAP * 2) throw new Error("spawn queue cap exceeded: content invalid");
      s.queue.push({ type, k: k++, rotation });
    }
  }
}

function liveRegulars(s: SimState): number {
  let n = 0;
  for (const e of s.enemies) if (e.type !== "BOSS") n++;
  return n;
}

function spawnRegular(sim: Sim, q: QueuedSpawn): void {
  const s = sim.state;
  const st = ENEMIES[q.type];
  const hp = scaledHp(st.hp, sim.level.hpPct);
  const id = s.nextEnemyId++;
  // Per-zombie variation from an integer hash of the ID: pace 85-115%, sway phase, entry depth.
  const hsh = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  const x0 = q.x ?? SPAWN_SLOTS[(q.k + q.rotation) % 6]!;
  const z0 = SPAWN_Z + ((hsh >>> 16) % SPAWN_JITTER) + (q.x === undefined ? 120 * floorDiv(q.k, 6) : 0);
  s.enemies.push({
    id,
    type: q.type,
    hp,
    maxHp: hp,
    x: x0,
    z: z0,
    remX: 0,
    remZ: 0,
    atkCd: -1,
    targetId: 0,
    radius: st.radius,
    laneX: x0,
    pace: 85 + (hsh % 31),
    phase: (hsh >>> 8) % SWAY_TICKS,
  });
}

function spawnBoss(sim: Sim, override?: BossId): void {
  const s = sim.state;
  const stats = BOSSES[override ?? sim.level.bossId!];
  const id = s.nextEnemyId++;
  const bossHp = Math.max(1, floorDiv(stats.hp * (sim.level.bossHpPct ?? 100), 100));
  s.enemies.push({ id, type: "BOSS", hp: bossHp, maxHp: bossHp, x: 0, z: BOSS_SPAWN_Z, remX: 0, remZ: 0, atkCd: -1, targetId: 0, radius: BOSS_BODY.radius });
  s.boss = { enemyId: id, stats, age: 0, telegraphStart: -1, regionXMin: 0, regionXMax: 0, patternIndex: 0, summonsDone: 0 };
  s.bossSpawned = true;
}

const BOSS_AS_ENEMY = { speedX: BOSS_BODY.speedX, speedZ: BOSS_BODY.speedZ, damage: BOSS_BODY.contactDamage, attackTicks: BOSS_BODY.contactTicks, reach: BOSS_BODY.reach };
function enemyStats(e: Enemy) {
  return e.type === "BOSS" ? BOSS_AS_ENEMY : ENEMIES[e.type];
}

function nearestSoldier(s: SimState, x: number, z: number): Soldier | null {
  let best: Soldier | null = null;
  let bestD = 0;
  for (const so of s.soldiers) {
    if (so.hp <= 0) continue;
    const d = dist2(x, z, so.x, so.z);
    if (best === null || d < bestD || (d === bestD && so.id < best.id)) { best = so; bestD = d; }
  }
  return best;
}

/** Live soldiers sorted by z descending (front first), rebuilt each tick before enemies move. */
const byZ: Soldier[] = [];
function sortByZ(s: SimState): void {
  byZ.length = 0;
  for (const so of s.soldiers) if (so.hp > 0) byZ.push(so);
  byZ.sort((a, b) => b.z - a.z || a.id - b.id);
}

/**
 * nearestSoldier for a point at or ahead of the front soldier: walking front to back, dz only grows,
 * so the search stops once dz^2 exceeds the best distance. Same result and tie-break (lowest id).
 */
function nearestSoldierAhead(x: number, z: number): Soldier | null {
  let best: Soldier | null = null;
  let bestD = 0;
  for (const so of byZ) {
    const dz = z - so.z;
    if (best !== null && dz * dz > bestD) break;
    const d = dist2(x, z, so.x, so.z);
    if (best === null || d < bestD || (d === bestD && so.id < best.id)) { best = so; bestD = d; }
  }
  return best;
}

const soldierById: Array<Soldier | undefined> = [];

/** Rear-most slot depth of the current formation. */
function rearZ(s: SimState): number {
  const rows = floorDiv(Math.max(0, s.formN - 1), Math.max(1, s.formCols));
  return FRONT_Z - ROW_SPACING * rows;
}

/** True while any barricade overlaps the band the squad occupies (front row to rear row, plus a body). */
function barricadeOverSquad(s: SimState): boolean {
  const lo = Math.min(rearZ(s), RECRUIT_Z) - SOLDIER_RADIUS;
  for (const b of s.barricades) {
    if (b.done) continue;
    const front = itemZ(b.z, s.progress);
    if (front <= FRONT_Z + SOLDIER_RADIUS && front + BARRICADE_DEPTH >= lo) return true;
  }
  return false;
}

/** Soldiers felled by a boss strike this tick (only labels the death event; not state). */
const bossKills = new Set<number>();

// ---------- the tick (02 §5 ordering, ADR-0010) ----------

function tick(sim: Sim, target: number): void {
  const s = sim.state;
  const lvl = sim.level;
  const ev = sim.events;
  s.target = target;
  bossKills.clear();

  // (1) input: the anchor moves left/right only; the timeline advances; soldiers re-form toward their slots.
  const dx = clamp(target - s.anchorX, -LATERAL_STEP, LATERAL_STEP);
  s.anchorX = clamp(s.anchorX + dx, -ANCHOR_CLAMP, ANCHOR_CLAMP);
  const [step, rem] = accumulate(s.progRem, ASSAULT_RATE);
  s.progRem = rem;
  s.progress += step;
  s.frozen = barricadeOverSquad(s);
  if (!s.frozen && s.layoutDirty) assignSlots(s, true);
  moveSoldiers(s);

  // (2) gates reaching the front line, in ascending timeline order; each applies once to the whole squad.
  // Lane rule (ADR-0010): the formation centre (anchor) picks the lane; anchorX < 0 is left, X = 0 is right.
  while (s.stationsUsed < s.stations.length) {
    const st = s.stations[s.stationsUsed]!;
    if (st.z > s.progress) break;
    const lane: "L" | "R" = s.anchorX < 0 ? "L" : "R";
    const before = s.soldiers.length;
    const after = applyGate(before, lane === "L" ? st.left : st.right);
    if (after > before) addSoldiers(sim, after - before, true);
    else if (after < before) removeHighestSoldiers(sim, before - after);
    s.gateChoices.push({ stationId: st.id, lane, before, after });
    ev.push({ t: "gate", stationId: st.id, lane, before, after });
    s.stationsUsed++;
    assignSlots(s, !s.frozen);
  }
  // Barricades: every soldier whose body overlaps the barricade's footprint is eliminated, once.
  for (const b of s.barricades) {
    if (b.done) continue;
    const front = itemZ(b.z, s.progress);
    if (front > FRONT_Z + SOLDIER_RADIUS) continue;
    const back = front + BARRICADE_DEPTH;
    if (back < BREACH_Z) { b.done = true; continue; }
    let hit = false;
    for (const so of s.soldiers) {
      if (so.hp <= 0) continue;
      if (so.x + SOLDIER_RADIUS > b.xMin && so.x - SOLDIER_RADIUS < b.xMax && so.z + SOLDIER_RADIUS > front && so.z - SOLDIER_RADIUS < back) {
        if (lvl.invulnerableSquad) continue;
        so.hp = 0;
        b.hits++;
        hit = true;
        ev.push({ t: "barricade", barricadeId: b.id, soldierId: so.id, x: so.x, z: so.z });
        ev.push({ t: "soldierDied", soldierId: so.id, cause: "barricade" });
      }
    }
    if (hit) {
      s.soldiers = s.soldiers.filter((so) => so.hp > 0);
      s.layoutDirty = true; // the block closes up once the barricade has passed (frozen covers this tick)
    }
  }

  // (3) spawns: due waves and horde entries (by timeline), boss, final wave, then FIFO release within caps.
  while (s.wavesFired < lvl.waves.length && lvl.waves[s.wavesFired]!.z <= s.progress) {
    enqueueBatch(s, lvl.waves[s.wavesFired]!.batch);
    s.wavesFired++;
  }
  const horde = lvl.horde;
  if (horde) {
    // A full queue (the live cap is binding because the squad is not killing fast enough) holds further
    // horde entries back; they enter later, in order. Deterministic, never an error.
    while (s.hordeCursor < horde.length && horde[s.hordeCursor]!.z <= s.progress && s.queue.length - s.queueHead < QUEUE_CAP) {
      const h = horde[s.hordeCursor++]!;
      s.queue.push({ type: h.type, k: 0, rotation: 0, x: h.x, z: h.z });
    }
  }
  if (lvl.bossId && lvl.bossZ !== undefined && !s.bossSpawned && s.progress >= lvl.bossZ) spawnBoss(sim);
  if (s.phase === "ASSAULT" && s.progress >= lvl.routeLengthCm) {
    s.phase = "FINAL";
    s.finalTick = 0;
    ev.push({ t: "final" });
  }
  if (s.phase === "FINAL") {
    // The last-stand clock runs only while nothing waits to enter: a backlog held at the far end
    // (live cap binding) never eats the final window.
    if (s.finalTick < FINAL_SPAWN_DELAY || s.queue.length === s.queueHead) s.finalTick++;
    if (s.finalTick === FINAL_SPAWN_DELAY) {
      if (lvl.arenaWave && !s.finalWaveSpawned) { enqueueBatch(s, lvl.arenaWave); s.finalWaveSpawned = true; }
      if (lvl.bossId && !s.bossSpawned) spawnBoss(sim);
    }
  }
  if (lvl.refillTo) {
    const types: EnemyType[] = lvl.refillTypes ?? ["E1"];
    while (liveRegulars(s) + (s.queue.length - s.queueHead) < lvl.refillTo) {
      enqueueBatch(s, [[types[s.refillCursor % types.length]!, 1]]);
      s.refillCursor++;
    }
  }
  let live = liveRegulars(s);
  let released = 0;
  while (s.queueHead < s.queue.length && live < LIVE_ENEMY_CAP && released < SPAWNS_PER_TICK) {
    spawnRegular(sim, s.queue[s.queueHead++]!);
    live++;
    released++;
  }
  if (s.queueHead > 512 && s.queueHead * 2 > s.queue.length) { s.queue = s.queue.slice(s.queueHead); s.queueHead = 0; }

  // (4) enemy movement (ADR-0008), contact push (ADR-0001), boss telegraphs.
  // Regular zombies walk their own lane toward the line with a personal pace and sway; they only turn
  // toward a soldier inside a short engagement box. Pursuers and the boss hunt from range.
  // Zombies far beyond any soldier only lane-walk (no hunt, no contact can apply), so the nearest-soldier
  // search (O(enemies x soldiers)) is skipped for them; their target stays 0. Same movement, cheaper tick.
  let frontZ = FRONT_Z;
  for (const so of s.soldiers) if (so.z > frontZ) frontZ = so.z;
  const farZ = frontZ + Math.max(PURSUE_AHEAD, ENGAGE_AHEAD) + SOLDIER_RADIUS + 200;
  sortByZ(s);
  for (const e of s.enemies) {
    if (s.soldiers.length === 0) break;
    const st = enemyStats(e);
    const far = e.type !== "BOSS" && e.z - e.radius - st.reach > farZ;
    const tgt = far ? null : e.z >= frontZ ? nearestSoldierAhead(e.x, e.z) : nearestSoldier(s, e.x, e.z);
    if (!far && !tgt) break;
    e.targetId = tgt ? tgt.id : 0;
    const contact = e.radius + SOLDIER_RADIUS + st.reach;
    if (!tgt || dist2(e.x, e.z, tgt.x, tgt.z) > contact * contact) {
      const pace = e.pace ?? 100;
      const tx = e.remX + st.speedX;
      const sx = floorDiv(tx, 30);
      e.remX = tx - sx * 30;
      const tz = e.remZ + floorDiv(st.speedZ * pace, 100);
      const sz = floorDiv(tz, 30);
      e.remZ = tz - sz * 30;
      const hunting = tgt !== null && (e.type === "BOSS" || (PURSUERS.has(e.type) && e.z - tgt.z < PURSUE_AHEAD && e.z - tgt.z > -ENGAGE_AHEAD)
        || (e.z - tgt.z < ENGAGE_AHEAD && e.z - tgt.z > -ENGAGE_AHEAD && Math.abs(e.x - tgt.x) < ENGAGE_LATERAL + e.radius));
      if (hunting && tgt) {
        e.x = e.x + clamp(tgt.x - e.x, -sx, sx);
        e.z = e.z + clamp(tgt.z - e.z, -sz, sz);
      } else {
        // Lane walk: toward the line (-Z) with a triangle-wave sway around the lane; never steered by input.
        const ph = (s.tick + (e.phase ?? 0)) % SWAY_TICKS;
        const half = floorDiv(SWAY_TICKS, 2);
        const sway = floorDiv((Math.abs(ph - half) * 4 - SWAY_TICKS) * SWAY_CM, SWAY_TICKS);
        const lx = (e.laneX ?? e.x) + sway;
        e.x = e.x + clamp(lx - e.x, -sx, sx);
        e.z -= sz;
      }
      e.x = clamp(e.x, -CORRIDOR_HALF + e.radius, CORRIDOR_HALF - e.radius);
    }
    // ADR-0001: an enemy never ends inside its target. One laterally overlapping it from the front is held
    // just in front of the soldier's body.
    if (!tgt) continue;
    const body = e.radius + SOLDIER_RADIUS;
    if (Math.abs(e.x - tgt.x) < body && e.z >= tgt.z - body && e.z < tgt.z + body) e.z = tgt.z + body;
  }
  if ((s.tick & 1) === 0) separate(s); // every other tick keeps the validator inside its budget
  if (s.boss) bossPattern(sim);

  // (5) soldier shots, ascending soldier ID, live targets selected per shot.
  for (const so of s.soldiers) {
    if (so.hp <= 0) continue;
    if (so.cooldown > 0) so.cooldown--;
    if (so.cooldown !== 0) continue;
    so.cooldown = sim.weapon.intervalTicks;
    const primary = selectTarget(sim, so);
    // ADR-0006: soldiers fire continuously. With no eligible target the shot goes straight up the
    // street and deals no damage (the event exists so every client draws the same gunfire).
    if (!primary) {
      ev.push({ t: "shot", soldierId: so.id, enemyId: 0, x1: so.x, z1: so.z, x2: so.x, z2: so.z + sim.weapon.rangeCm });
      continue;
    }
    fire(sim, so, primary);
  }

  // (6) attacks by still-live enemies and bosses, ascending IDs. Each hits only its own target soldier,
  // on its own deterministic interval (never every frame).
  const inTelegraph = s.boss !== null && s.boss.telegraphStart >= 0;
  for (const so of s.soldiers) soldierById[so.id] = so;
  for (const e of s.enemies) {
    if (e.hp <= 0) continue;
    const st = enemyStats(e);
    const tgt = e.targetId > 0 ? (soldierById[e.targetId] ?? null) : null;
    const contact = e.radius + SOLDIER_RADIUS + st.reach;
    if (!tgt || tgt.hp <= 0 || dist2(e.x, e.z, tgt.x, tgt.z) > contact * contact) { e.atkCd = -1; continue; }
    if (e.type === "BOSS" && inTelegraph) continue; // patterns replace contact attacks on telegraph/strike ticks
    // v1: first attack after a full interval (02 §4). v2 balance: short wind-up (ADR-0005).
    if (e.atkCd < 0) { e.atkCd = lvl.firstAttackTicks ?? st.attackTicks; continue; }
    e.atkCd--;
    if (e.atkCd > 0) continue;
    e.atkCd = st.attackTicks;
    const dmg = Math.max(1, floorDiv(st.damage * (lvl.dmgPct ?? 100), 100));
    if (!lvl.invulnerableSquad) tgt.hp = Math.max(0, tgt.hp - dmg);
    ev.push({ t: "soldierHit", soldierId: tgt.id, damage: dmg, enemyId: e.id });
  }

  for (const so of s.soldiers) soldierById[so.id] = undefined;

  // (7) remove dead enemies and breaches, then fallen soldiers; boss summons happen on damage.
  const keepE: Enemy[] = [];
  for (const e of s.enemies) {
    if (e.hp <= 0) {
      if (e.type === "BOSS") { s.bossDefeats++; s.boss = null; } else s.kills++;
      ev.push({ t: "kill", enemyId: e.id, x: e.x, z: e.z });
      continue;
    }
    if (e.type !== "BOSS" && e.z < BREACH_Z) {
      const weight = e.radius >= 42 ? 2 : 1;
      s.breaches += weight;
      ev.push({ t: "breach", enemyId: e.id, x: e.x, weight, total: s.breaches });
      continue;
    }
    keepE.push(e);
  }
  s.enemies = keepE;
  let changed = false;
  const keepS: Soldier[] = [];
  for (const so of s.soldiers) {
    if (so.hp <= 0) {
      ev.push({ t: "soldierDied", soldierId: so.id, cause: bossKills.has(so.id) ? "boss" : "zombie" });
      changed = true;
      continue;
    }
    keepS.push(so);
  }
  s.soldiers = keepS;
  if (changed) { if (s.frozen) s.layoutDirty = true; else assignSlots(s, true); }

  // (8) loss before win; digest checkpoint.
  s.tick++;
  const breachLoss = s.breachLimit > 0 && !lvl.invulnerableSquad && s.breaches >= s.breachLimit;
  if (s.soldiers.length === 0) end(sim, "LOST", "SQUAD_DEFEATED");
  else if (breachLoss) end(sim, "LOST", "LINE_BREACHED");
  else if (s.phase === "FINAL" && finalCleared(sim)) end(sim, "WON", null);
  else if (s.phase === "FINAL" && s.finalTick >= FINAL_TICKS) end(sim, "LOST", "FINAL_TIMEOUT");
  else if (s.tick >= Math.min(HARD_CAP_TICKS, lvl.maxTicks ?? HARD_CAP_TICKS)) end(sim, "LOST", "HARD_CAP");
  if (s.tick % 300 === 0 || sim.isOver()) s.digest = stateDigest(s, s.digest);
  assertInt(s.progress, "progress");
}

/**
 * ADR-0008 local separation: zombies whose bodies overlap push apart sideways (and drag their lanes with
 * them), at most SEPARATION_STEP cm per pass each. Pairs are found on a (z, id)-sorted list: O(n log n + k).
 */
function separate(s: SimState): void {
  const list: Enemy[] = [];
  // Bosses and zombies already latched onto a soldier (they crowd the squad by design) are skipped.
  for (const e of s.enemies) if (e.type !== "BOSS" && e.atkCd < 0) list.push(e);
  list.sort((a, b) => a.z - b.z || a.id - b.id); // total order: deterministic
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      const minD = a.radius + b.radius;
      if (b.z - a.z >= minD) break;
      const dx = b.x - a.x;
      if (Math.abs(dx) >= minD) continue;
      const push = Math.min(SEPARATION_STEP, floorDiv(minD - Math.abs(dx) + 1, 2));
      const dir = dx > 0 || (dx === 0 && a.id < b.id) ? 1 : -1;
      a.x = clamp(a.x - dir * push, -CORRIDOR_HALF + a.radius, CORRIDOR_HALF - a.radius);
      b.x = clamp(b.x + dir * push, -CORRIDOR_HALF + b.radius, CORRIDOR_HALF - b.radius);
      if (a.laneX !== undefined) a.laneX = clamp(a.laneX - dir * push, -CORRIDOR_HALF, CORRIDOR_HALF);
      if (b.laneX !== undefined) b.laneX = clamp(b.laneX + dir * push, -CORRIDOR_HALF, CORRIDOR_HALF);
    }
  }
}

function finalCleared(sim: Sim): boolean {
  const s = sim.state;
  const lvl = sim.level;
  if (s.finalTick < FINAL_SPAWN_DELAY) return false;
  if (lvl.arenaWave && !s.finalWaveSpawned) return false;
  if (lvl.bossId && (!s.bossSpawned || s.boss !== null)) return false;
  if (s.wavesFired < lvl.waves.length) return false;
  if (lvl.horde && s.hordeCursor < lvl.horde.length) return false;
  return s.enemies.length === 0 && s.queueHead >= s.queue.length;
}

function end(sim: Sim, phase: "WON" | "LOST", reason: LossReason): void {
  sim.state.phase = phase;
  sim.state.lossReason = reason;
  sim.events.push({ t: "end", phase, reason });
}

function eligible(so: Soldier, e: Enemy, range2: number): boolean {
  return e.hp > 0 && e.z >= so.z && Math.abs(e.x - so.x) <= LATERAL_TOLERANCE && dist2(so.x, so.z, e.x, e.z) <= range2;
}

function selectTarget(sim: Sim, so: Soldier): Enemy | null {
  const r2 = sim.weapon.rangeCm * sim.weapon.rangeCm;
  let best: Enemy | null = null;
  let bestD = 0;
  for (const e of sim.state.enemies) {
    if (!eligible(so, e, r2)) continue;
    const d = dist2(so.x, so.z, e.x, e.z);
    if (best === null || d < bestD || (d === bestD && e.id < best.id)) { best = e; bestD = d; }
  }
  return best;
}

function damageEnemy(sim: Sim, e: Enemy, dmg: number): void {
  e.hp = Math.max(0, e.hp - dmg);
  if (e.type === "BOSS" && sim.state.boss) checkSummons(sim, e);
}

function fire(sim: Sim, so: Soldier, primary: Enemy): void {
  const w = sim.weapon;
  const s = sim.state;
  damageEnemy(sim, primary, w.damage);
  sim.events.push({ t: "shot", soldierId: so.id, enemyId: primary.id, x1: so.x, z1: so.z, x2: primary.x, z2: primary.z });
  if (w.mode === "PIERCE2") {
    // Next eligible enemy within 45 cm of the ray from the soldier through the primary,
    // beyond the primary and within range. Integer cross/dot products only.
    const dx = primary.x - so.x;
    const dz = primary.z - so.z;
    const len2 = dx * dx + dz * dz;
    const pDot = len2;
    const r2 = w.rangeCm * w.rangeCm;
    let best: Enemy | null = null;
    let bestD = 0;
    for (const e of s.enemies) {
      if (e === primary || !eligible(so, e, r2)) continue;
      const ex = e.x - so.x;
      const ez = e.z - so.z;
      const dot = ex * dx + ez * dz;
      if (dot <= pDot) continue;
      const cross = ex * dz - ez * dx;
      if (cross * cross > 45 * 45 * len2) continue;
      const d = ex * ex + ez * ez;
      if (best === null || d < bestD || (d === bestD && e.id < best.id)) { best = e; bestD = d; }
    }
    if (best) damageEnemy(sim, best, floorDiv(w.damage * 60, 100));
  } else if (w.mode === "SPLASH") {
    const cands: Array<[number, Enemy]> = [];
    for (const e of s.enemies) {
      if (e === primary || e.hp <= 0) continue;
      const d = dist2(primary.x, primary.z, e.x, e.z);
      if (d <= 120 * 120) cands.push([d, e]);
    }
    cands.sort((a, b) => a[0] - b[0] || a[1].id - b[1].id);
    for (let i = 0; i < cands.length && i < 3; i++) damageEnemy(sim, cands[i]![1], floorDiv(w.damage, 2));
  }
}

function checkSummons(sim: Sim, bossEnemy: Enemy): void {
  const s = sim.state;
  const b = s.boss!;
  const list = b.stats.summons;
  // Multiple thresholds crossed in one tick queue in order (03 §5).
  while (b.summonsDone < list.length && bossEnemy.hp * 100 <= bossEnemy.maxHp * list[b.summonsDone]!.atPct && bossEnemy.hp > 0) {
    enqueueBatch(s, list[b.summonsDone]!.batch);
    b.summonsDone++;
  }
}

function bossPattern(sim: Sim): void {
  const s = sim.state;
  const b = s.boss!;
  const st = b.stats;
  b.age++;
  if (b.telegraphStart < 0) {
    const due = b.age >= BOSS_FIRST_PATTERN_AGE && (b.age - BOSS_FIRST_PATTERN_AGE) % st.intervalTicks === 0;
    if (!due) return;
    b.telegraphStart = b.age;
    // Region fixed at telegraph start from the anchor position, clipped to the corridor.
    const idx = b.patternIndex++;
    let xMin: number;
    let xMax: number;
    const half = floorDiv(st.laneWidthCm, 2);
    const centered = (): void => { xMin = s.anchorX - half; xMax = s.anchorX + half; };
    if (st.pattern === "centered") centered();
    else if (st.pattern === "alternateHalves") { if (idx % 2 === 0) { xMin = -CORRIDOR_HALF; xMax = 0; } else { xMin = 0; xMax = CORRIDOR_HALF; } }
    else if (idx % 2 === 0) centered();
    // B5 alternate: the half containing the anchor (03 wording ambiguous; see review #10).
    else if (s.anchorX < 0) { xMin = -CORRIDOR_HALF; xMax = 0; } else { xMin = 0; xMax = CORRIDOR_HALF; }
    b.regionXMin = clamp(xMin!, -CORRIDOR_HALF, CORRIDOR_HALF);
    b.regionXMax = clamp(xMax!, -CORRIDOR_HALF, CORRIDOR_HALF);
    sim.events.push({ t: "telegraph", xMin: b.regionXMin, xMax: b.regionXMax, strikeInTicks: BOSS_TELEGRAPH_TICKS });
    return;
  }
  if (b.age - b.telegraphStart >= BOSS_TELEGRAPH_TICKS) {
    for (const so of s.soldiers) {
      if (so.x + SOLDIER_RADIUS > b.regionXMin && so.x - SOLDIER_RADIUS < b.regionXMax) {
        if (!sim.level.invulnerableSquad) so.hp = Math.max(0, so.hp - st.strikeDamage);
        if (so.hp <= 0) bossKills.add(so.id);
        sim.events.push({ t: "soldierHit", soldierId: so.id, damage: st.strikeDamage, enemyId: b.enemyId });
      }
    }
    sim.events.push({ t: "strike", xMin: b.regionXMin, xMax: b.regionXMax });
    b.telegraphStart = -1;
  }
}

/** Spitter telegraph flag for the renderer (cosmetic). */
export function isTelegraphing(e: Enemy): boolean {
  return e.type === "E6" && e.atkCd >= 0 && e.atkCd <= SPITTER_TELEGRAPH_TICKS;
}

// ---------- results (02 §6) ----------

export function result(sim: Sim): RunResult {
  const s = sim.state;
  if (s.phase !== "WON" && s.phase !== "LOST") throw new Error("run not finished");
  const won = s.phase === "WON";
  const survivors = s.soldiers.length;
  // ADR-0010 progression: kills, bosses, squad remaining and how well the line held (not distance or speed).
  const lineLeft = s.breachLimit > 0 ? Math.max(0, s.breachLimit - s.breaches) : 0;
  const score = won ? 10 * s.kills + 500 * s.bossDefeats + 20 * survivors + 25 * lineLeft : 0;
  const lineHeld = s.breachLimit <= 0 || s.breaches * 4 <= s.breachLimit;
  const stars = won ? 1 + (survivors >= 8 ? 1 : 0) + (lineHeld ? 1 : 0) : 0;
  return {
    outcome: won ? "WON" : "LOST",
    lossReason: s.lossReason,
    activeTicks: s.tick,
    kills: s.kills,
    bossDefeats: s.bossDefeats,
    breaches: s.breaches,
    breachLimit: s.breachLimit,
    survivors,
    gateChoices: s.gateChoices.slice(),
    score,
    stars,
    digest: hex32(s.digest),
  };
}
