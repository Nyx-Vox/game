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
  Batch, BossId, BossState, Enemy, EnemyType, GateOp, LevelConfig, LossReason, Phase, QueuedSpawn, RunResult, SimEvent, Soldier, WeaponStats,
} from "./types";

export const SIM_VERSION = "0.4.0";
export const TICK_HZ = 30;
export const HARD_CAP_TICKS = 5400;
export const ARENA_TICKS = 1350;
export const ARENA_SPAWN_DELAY = 30;

export const CORRIDOR_HALF = 400;
export const ANCHOR_CLAMP = 330;
export const LATERAL_STEP = 20; // 600 cm/s at 30 Hz
export const FORWARD_SPEED = 500; // cm/s
export const SOLDIER_RADIUS = 22;
export const SOLDIER_HP = 100;
export const SQUAD_CAP = 24;
/** Horde-mode formation (ADR-0006): wide, compact hex-packed block. Spacing > 2 radii, so no overlap. */
export const COL_SPACING = 50;
export const ROW_SPACING = 46;
export const MAX_COLS = 7;
export const LIVE_ENEMY_CAP = 120;
export const QUEUE_CAP = 240;
export const SPAWNS_PER_TICK = 12;
export const SPAWN_AHEAD = 1800;
export const BOSS_SPAWN_AHEAD = 1600;
export const ESCAPE_BEHIND = 1200;
export const LATERAL_TOLERANCE = 350;
/** Horde spawns enter this far ahead of the anchor (the far end of the visible road). */
export const HORDE_AHEAD = 4200;
/** A delayed horde spawn that the squad has nearly reached re-enters at the far end instead. */
export const HORDE_MIN_AHEAD = 1000;
/** ADR-0008: regular zombies only turn toward a soldier inside this engagement box (cm ahead, cm lateral). */
export const ENGAGE_AHEAD = 450;
export const ENGAGE_LATERAL = 150;
/** Special pursuers (crawlers, sprinters) start hunting the nearest soldier from this far ahead. */
export const PURSUE_AHEAD = 1500;
export const PURSUERS: ReadonlySet<string> = new Set(["E5", "E7"]);
/** Lane sway: amplitude (cm) and period (ticks) of each zombie's side-to-side drift. */
export const SWAY_CM = 45;
export const SWAY_TICKS = 96;
/** Local separation (every other tick): zombies closer than their radii sum push apart sideways, at most this far per pass. */
export const SEPARATION_STEP = 6;
export const SPAWN_SLOTS = [-300, -180, -60, 60, 180, 300] as const;

export interface SimState {
  tick: number;
  phase: Phase;
  lossReason: LossReason;
  anchorX: number;
  anchorZ: number;
  fwdRem: number;
  target: number;
  soldiers: Soldier[];
  nextSoldierId: number;
  enemies: Enemy[];
  nextEnemyId: number;
  queue: QueuedSpawn[];
  queueHead: number;
  prng: number;
  stationsUsed: number;
  wavesFired: number;
  arenaTick: number;
  arenaWaveSpawned: boolean;
  boss: BossState | null;
  bossSpawned: boolean;
  bossDefeats: number;
  kills: number;
  escapes: number;
  gateChoices: Array<{ stationId: number; lane: "L" | "R"; before: number; after: number }>;
  hazardHits: Array<Set<number>>;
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
  const phaseCode = s.phase === "APPROACH" ? 0 : s.phase === "ARENA" ? 1 : s.phase === "WON" ? 2 : 3;
  for (const v of [s.tick, phaseCode, s.anchorX, s.anchorZ, s.fwdRem, s.kills, s.escapes, s.prng | 0, s.soldiers.length, s.enemies.length]) h = fnvMix(h, v);
  for (const so of s.soldiers) for (const v of [so.id, so.hp, so.x, so.z, so.cooldown]) h = fnvMix(h, v);
  for (const e of s.enemies) for (const v of [e.id, e.hp, e.x, e.z, e.remX, e.remZ, e.atkCd, e.targetId, e.laneX ?? 0]) h = fnvMix(h, v);
  return h;
}

export const hex32 = (n: number): string => (n >>> 0).toString(16).padStart(8, "0");

// ---------- construction ----------

export function createSim(level: LevelConfig, weapon: WeaponStats): Sim {
  const startSoldiers = clamp(level.startSoldiers ?? 1, 1, SQUAD_CAP);
  const s: SimState = {
    tick: 0,
    phase: "APPROACH",
    lossReason: null,
    anchorX: 0,
    anchorZ: 0,
    fwdRem: 0,
    target: 0,
    soldiers: [],
    nextSoldierId: 1,
    enemies: [],
    nextEnemyId: 1,
    queue: [],
    queueHead: 0,
    prng: normalizeSeed(level.seed),
    stationsUsed: 0,
    wavesFired: 0,
    arenaTick: 0,
    arenaWaveSpawned: false,
    boss: null,
    bossSpawned: false,
    bossDefeats: 0,
    kills: 0,
    escapes: 0,
    gateChoices: [],
    hazardHits: level.hazards.map(() => new Set<number>()),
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
  layoutFormation(s);
  if (level.bossAtStart && level.bossId) spawnBoss(sim);
  registerDevInternals(sim, {
    enqueue: (batch) => enqueueBatch(s, batch),
    addSoldiers: (n) => { addSoldiers(sim, n); layoutFormation(s); },
    spawnBoss: (id) => spawnBoss(sim, id),
  });
  return sim;
}

function addSoldiers(sim: Sim, n: number): void {
  const s = sim.state;
  for (let i = 0; i < n; i++) {
    const id = s.nextSoldierId++;
    // 02 §4: first eligible shot staggered by soldier ID modulo interval.
    s.soldiers.push({ id, hp: SOLDIER_HP, x: s.anchorX, z: s.anchorZ, cooldown: id % sim.weapon.intervalTicks });
  }
}

function removeHighestSoldiers(s: SimState, n: number): void {
  // Soldiers are kept sorted by ascending ID, so the highest IDs are at the end.
  s.soldiers.splice(Math.max(0, s.soldiers.length - n), n);
}

/** Columns for a squad of n (ADR-0006): smallest c with 5c^2 >= 8n (c ~ 1.26 sqrt n), capped at MAX_COLS. */
export function formationCols(n: number): number {
  let c = 1;
  while (c < MAX_COLS && c < n && 5 * c * c < 8 * n) c++;
  return c;
}

/**
 * Horde-mode formation (ADR-0006): a wide, shallow block that grows in width first, then depth.
 * Rank by ascending ID, front row first; each row is centred; odd rows are offset by half a
 * column (hex packing). The block is shifted inward so it always fits the corridor.
 */
function layoutFormation(s: SimState): void {
  const n = s.soldiers.length;
  if (n === 0) return;
  const cols = formationCols(n);
  const lim = CORRIDOR_HALF - SOLDIER_RADIUS;
  const half = floorDiv((cols - 1) * COL_SPACING + COL_SPACING, 2); // includes the hex offset
  const cx = clamp(s.anchorX, -lim + half, lim - half);
  for (let i = 0; i < n; i++) {
    const so = s.soldiers[i]!;
    const row = floorDiv(i, cols);
    const inRow = Math.min(cols, n - row * cols);
    const col = i - row * cols;
    // Centre each row: offsets in half-spacings, -(inRow-1) .. +(inRow-1).
    const halfSteps = 2 * col - (inRow - 1);
    const hex = row % 2 === 1 ? floorDiv(COL_SPACING, 2) : 0;
    so.x = clamp(cx + floorDiv(halfSteps * COL_SPACING, 2) + hex, -lim, lim);
    so.z = s.anchorZ - ROW_SPACING * row;
  }
}

function enqueueBatch(s: SimState, batch: Batch): void {
  const rotation = (s.prng = xorshift32(s.prng)) % 6;
  let k = 0;
  for (const [type, count] of batch) {
    for (let i = 0; i < count; i++) {
      if (s.queue.length - s.queueHead >= QUEUE_CAP) throw new Error("spawn queue cap exceeded: content invalid");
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
  // Per-zombie variation from an integer hash of the ID: pace 85-115%, sway phase.
  const hsh = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  const x0 = q.x ?? SPAWN_SLOTS[(q.k + q.rotation) % 6]!;
  s.enemies.push({
    id,
    type: q.type,
    hp,
    maxHp: hp,
    x: x0,
    z: q.z !== undefined ? (q.z >= s.anchorZ + HORDE_MIN_AHEAD ? q.z : s.anchorZ + HORDE_AHEAD) : s.anchorZ + SPAWN_AHEAD + 120 * floorDiv(q.k, 6),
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
  s.enemies.push({ id, type: "BOSS", hp: bossHp, maxHp: bossHp, x: 0, z: s.anchorZ + BOSS_SPAWN_AHEAD, remX: 0, remZ: 0, atkCd: -1, targetId: 0, radius: BOSS_BODY.radius });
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

// ---------- the tick (02 §5 ordering) ----------

function tick(sim: Sim, target: number): void {
  const s = sim.state;
  const lvl = sim.level;
  const ev = sim.events;
  s.target = target;

  // (1) input, anchor and formation movement.
  const dx = clamp(target - s.anchorX, -LATERAL_STEP, LATERAL_STEP);
  s.anchorX = clamp(s.anchorX + dx, -ANCHOR_CLAMP, ANCHOR_CLAMP);
  const prevAnchorZ = s.anchorZ;
  const prevSoldierZ = new Map<number, number>();
  if (lvl.hazards.length > 0) for (const so of s.soldiers) prevSoldierZ.set(so.id, so.z);
  if (s.phase === "APPROACH") {
    const [step, rem] = accumulate(s.fwdRem, FORWARD_SPEED);
    s.fwdRem = rem;
    s.anchorZ = Math.min(lvl.routeLengthCm, s.anchorZ + step);
  }
  layoutFormation(s);

  // (2) gates in ascending station Z, then hazards in stable ID order.
  while (s.stationsUsed < lvl.stations.length) {
    const st = lvl.stations[s.stationsUsed]!;
    if (!(prevAnchorZ < st.z && st.z <= s.anchorZ)) break;
    const lane: "L" | "R" = s.anchorX < 0 ? "L" : "R";
    const before = s.soldiers.length;
    const after = applyGate(before, lane === "L" ? st.left : st.right);
    if (after > before) addSoldiers(sim, after - before);
    else if (after < before) removeHighestSoldiers(s, before - after);
    s.gateChoices.push({ stationId: st.id, lane, before, after });
    ev.push({ t: "gate", stationId: st.id, lane, before, after });
    s.stationsUsed++;
    layoutFormation(s);
  }
  for (let h = 0; h < lvl.hazards.length; h++) {
    const hz = lvl.hazards[h]!;
    const hit = s.hazardHits[h]!;
    for (const so of s.soldiers) {
      if (hit.has(so.id)) continue;
      const pz = prevSoldierZ.get(so.id) ?? so.z - 1;
      if (!(pz < hz.z && hz.z <= so.z)) continue;
      if (so.x + SOLDIER_RADIUS > hz.xMin && so.x - SOLDIER_RADIUS < hz.xMax) {
        hit.add(so.id);
        if (!lvl.invulnerableSquad) so.hp = Math.max(0, so.hp - hz.damage);
        ev.push({ t: "hazard", hazardId: hz.id, soldierId: so.id, damage: hz.damage });
      }
    }
  }

  // (3) waves: enqueue due waves, arena wave/boss, then release FIFO within caps.
  while (s.wavesFired < lvl.waves.length && lvl.waves[s.wavesFired]!.z <= s.anchorZ) {
    enqueueBatch(s, lvl.waves[s.wavesFired]!.batch);
    s.wavesFired++;
  }
  const horde = lvl.horde;
  if (horde) {
    while (s.hordeCursor < horde.length && horde[s.hordeCursor]!.z <= s.anchorZ + HORDE_AHEAD) {
      const h = horde[s.hordeCursor++]!;
      if (s.queue.length - s.queueHead >= QUEUE_CAP) throw new Error("spawn queue cap exceeded: content invalid");
      s.queue.push({ type: h.type, k: 0, rotation: 0, x: h.x, z: h.z });
    }
  }
  if (lvl.bossId && lvl.bossZ !== undefined && !s.bossSpawned && s.anchorZ >= lvl.bossZ) spawnBoss(sim);
  if (s.phase === "APPROACH" && s.anchorZ >= lvl.routeLengthCm) {
    s.phase = "ARENA";
    s.arenaTick = 0;
    ev.push({ t: "arena" });
  }
  if (s.phase === "ARENA") {
    s.arenaTick++;
    if (s.arenaTick === ARENA_SPAWN_DELAY) {
      if (lvl.arenaWave && !s.arenaWaveSpawned) { enqueueBatch(s, lvl.arenaWave); s.arenaWaveSpawned = true; }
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
  // Regular zombies walk their own lane toward the squad's end of the road with a personal pace and sway;
  // they only turn toward a soldier inside a short engagement box. Pursuers and the boss hunt from range.
  for (const e of s.enemies) {
    const st = enemyStats(e);
    const tgt = nearestSoldier(s, e.x, e.z);
    if (!tgt) break;
    e.targetId = tgt.id;
    const contact = e.radius + SOLDIER_RADIUS + st.reach;
    if (e.atkCd >= 0) {
      // ADR-0001 rev 2: an enemy already in contact latches on and keeps pace with the squad.
      e.z += s.anchorZ - prevAnchorZ;
    }
    if (dist2(e.x, e.z, tgt.x, tgt.z) > contact * contact) {
      const pace = e.pace ?? 100;
      const tx = e.remX + st.speedX;
      const sx = floorDiv(tx, 30);
      e.remX = tx - sx * 30;
      const tz = e.remZ + floorDiv(st.speedZ * pace, 100);
      const sz = floorDiv(tz, 30);
      e.remZ = tz - sz * 30;
      const ahead = e.z - tgt.z;
      const hunting = e.type === "BOSS" || (PURSUERS.has(e.type) && ahead < PURSUE_AHEAD)
        || (ahead < ENGAGE_AHEAD && Math.abs(e.x - tgt.x) < ENGAGE_LATERAL + e.radius);
      if (hunting) {
        e.x = e.x + clamp(tgt.x - e.x, -sx, sx);
        e.z = e.z + clamp(tgt.z - e.z, -sz, sz);
      } else {
        // Lane walk: forward (toward -Z) with a triangle-wave sway around the lane; never steered by input.
        const ph = (s.tick + (e.phase ?? 0)) % SWAY_TICKS;
        const half = floorDiv(SWAY_TICKS, 2);
        const sway = floorDiv((Math.abs(ph - half) * 4 - SWAY_TICKS) * SWAY_CM, SWAY_TICKS);
        const lx = (e.laneX ?? e.x) + sway;
        e.x = e.x + clamp(lx - e.x, -sx, sx);
        e.z -= sz;
      }
      e.x = clamp(e.x, -CORRIDOR_HALF + e.radius, CORRIDOR_HALF - e.radius);
    }
    // ADR-0001: the squad is never blocked. An enemy laterally overlapping its target
    // and not behind it is carried forward so it never ends inside the soldier.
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
    // ADR-0006: soldiers fire continuously. With no eligible target the shot goes straight down
    // the road and deals no damage (the event exists so every client draws the same gunfire).
    if (!primary) {
      ev.push({ t: "shot", soldierId: so.id, enemyId: 0, x1: so.x, z1: so.z, x2: so.x, z2: so.z + sim.weapon.rangeCm });
      continue;
    }
    fire(sim, so, primary);
  }

  // (6) attacks by still-live enemies and bosses, ascending IDs.
  const inTelegraph = s.boss !== null && s.boss.telegraphStart >= 0;
  const byId = new Map<number, Soldier>();
  for (const so of s.soldiers) byId.set(so.id, so);
  for (const e of s.enemies) {
    if (e.hp <= 0) continue;
    const st = enemyStats(e);
    const tgt = byId.get(e.targetId) ?? null;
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
    ev.push({ t: "soldierHit", soldierId: tgt.id, damage: dmg });
  }

  // (7) remove dead/escaped, update counters, boss summons.
  let changed = false;
  const keepE: Enemy[] = [];
  for (const e of s.enemies) {
    if (e.hp <= 0) {
      if (e.type === "BOSS") { s.bossDefeats++; s.boss = null; } else s.kills++;
      ev.push({ t: "kill", enemyId: e.id, x: e.x, z: e.z });
      continue;
    }
    if (s.phase === "APPROACH" && e.type !== "BOSS" && e.z < s.anchorZ - ESCAPE_BEHIND && e.atkCd < 0) { s.escapes++; continue; }
    keepE.push(e);
  }
  s.enemies = keepE;
  const keepS: Soldier[] = [];
  for (const so of s.soldiers) {
    if (so.hp <= 0) { ev.push({ t: "soldierDied", soldierId: so.id }); changed = true; continue; }
    keepS.push(so);
  }
  s.soldiers = keepS;
  if (changed) layoutFormation(s);

  // (8) loss before win; digest checkpoint.
  s.tick++;
  if (s.soldiers.length === 0) end(sim, "LOST", "SQUAD_DEFEATED");
  else if (s.phase === "ARENA" && s.arenaTick >= ARENA_TICKS && !arenaCleared(sim)) end(sim, "LOST", "ARENA_TIMEOUT");
  else if (s.phase === "ARENA" && arenaCleared(sim)) end(sim, "WON", null);
  else if (s.tick >= HARD_CAP_TICKS) end(sim, "LOST", "HARD_CAP");
  if (s.tick % 300 === 0 || sim.isOver()) s.digest = stateDigest(s, s.digest);
  assertInt(s.anchorZ, "anchorZ");
}

/**
 * ADR-0008 local separation: zombies whose bodies overlap push apart sideways (and drag their lanes with
 * them), at most SEPARATION_STEP cm per tick each. Pairs are found on a Z-sorted list, so it is O(n log n + k).
 */
function separate(s: SimState): void {
  // Enemies are kept in id order, which is nearly z order (hordes enter at the far end), so an
  // insertion sort by (z, id) is close to linear. The result is a total order: deterministic.
  const list: Enemy[] = [];
  for (const e of s.enemies) {
    // Bosses and zombies already latched onto a soldier (they crowd the squad by design) are skipped.
    if (e.type === "BOSS" || e.atkCd >= 0) continue;
    let k = list.length;
    while (k > 0 && (list[k - 1]!.z > e.z || (list[k - 1]!.z === e.z && list[k - 1]!.id > e.id))) k--;
    list.splice(k, 0, e);
  }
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

function arenaCleared(sim: Sim): boolean {
  const s = sim.state;
  const lvl = sim.level;
  if (s.arenaTick < ARENA_SPAWN_DELAY) return false;
  if (lvl.arenaWave && !s.arenaWaveSpawned) return false;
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
        sim.events.push({ t: "soldierHit", soldierId: so.id, damage: st.strikeDamage });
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
  const score = won ? 10 * s.kills + 500 * s.bossDefeats + 20 * survivors + floorDiv(Math.max(0, HARD_CAP_TICKS - s.tick), 30) : 0;
  const stars = won ? 1 + (survivors >= 8 ? 1 : 0) + (s.tick <= sim.level.parTicks ? 1 : 0) : 0;
  return {
    outcome: won ? "WON" : "LOST",
    lossReason: s.lossReason,
    activeTicks: s.tick,
    kills: s.kills,
    bossDefeats: s.bossDefeats,
    escapes: s.escapes,
    survivors,
    gateChoices: s.gateChoices.slice(),
    score,
    stars,
    digest: hex32(s.digest),
  };
}
