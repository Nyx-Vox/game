/**
 * Compiles the 03 template tables into explicit, pinned LevelConfig objects.
 * Spike note: 07 puts this in packages/content; it lives beside the sim until G4.
 */
import { floorDiv } from "./fixed";
import { BALANCE_V2 } from "./balance-v2";
import { BALANCE_V3 } from "./balance-v3";
import { normalizeSeed, xorshift32 } from "./prng";
import type { Barricade, Batch, BossId, EnemyType, GateOp, HordeSpawn, LevelConfig, Station, Wave } from "./types";

const add = (n: number): GateOp => ({ kind: "add", n });
const sub = (n: number): GateOp => ({ kind: "sub", n });
const mul = (num: number, den = 1): GateOp => ({ kind: "mul", num, den });
const div = (d: number): GateOp => ({ kind: "div", d });

/** 03 §3 gate sets: [left, right] per station S1..S4. */
export const GATE_SETS: Record<string, Array<[GateOp, GateOp]>> = {
  G1: [[add(4), add(1)], [add(2), mul(2)], [add(5), sub(2)], [div(2), add(4)]],
  G2: [[add(5), sub(1)], [add(2), mul(2)], [add(6), div(2)], [sub(4), mul(2)]],
  G3: [[add(6), add(2)], [sub(3), mul(2)], [mul(3, 2), add(1)], [div(2), add(7)]],
  G4: [[add(7), add(1)], [div(2), mul(2)], [add(7), sub(4)], [add(2), mul(3, 2)]],
  G5: [[add(8), sub(1)], [add(2), mul(2)], [mul(3, 2), div(3)], [sub(6), add(8)]],
  G6: [[add(8), add(2)], [sub(4), mul(2)], [add(9), div(2)], [div(3), mul(2)]],
};

const b = (...parts: Array<[number, EnemyType]>): Batch => parts.map(([n, t]) => [t, n]);

/** 03 §3 wave sets W1..W5 (base counts before Q). */
export const WAVE_SETS: Record<string, Batch[]> = {
  A: [b([8, "E1"]), b([10, "E1"], [3, "E2"]), b([12, "E1"], [4, "E2"]), b([15, "E1"], [5, "E2"]), b([10, "E1"], [4, "E2"])],
  B: [b([10, "E1"], [4, "E2"]), b([12, "E1"], [2, "E3"]), b([10, "E2"], [3, "E3"]), b([18, "E1"], [6, "E2"]), b([12, "E1"], [4, "E3"])],
  C: [b([10, "E1"], [5, "E2"]), b([8, "E2"], [4, "E4"]), b([12, "E1"], [5, "E3"]), b([10, "E2"], [5, "E4"]), b([8, "E1"], [6, "E3"])],
  D: [b([12, "E1"], [6, "E5"]), b([8, "E2"], [5, "E4"]), b([10, "E5"], [4, "E6"]), b([16, "E1"], [6, "E4"], [3, "E6"]), b([10, "E5"], [4, "E6"])],
  E: [b([10, "E2"], [8, "E5"]), b([12, "E4"], [4, "E6"]), b([12, "E2"], [6, "E7"]), b([10, "E5"], [8, "E7"], [3, "E6"]), b([8, "E4"], [6, "E7"])],
  F: [b([12, "E2"], [8, "E7"]), b([12, "E4"], [5, "E8"]), b([10, "E5"], [8, "E6"], [5, "E8"]), b([12, "E7"], [8, "E4"], [5, "E8"]), b([10, "E7"], [6, "E8"])],
};

/**
 * 03 §3 hazard sets, reinterpreted by ADR-0010 as moving barricades: [timeline pct, xMin, xMax].
 * A barricade eliminates every soldier it physically overlaps (the old damage values no longer apply).
 */
export const BARRICADE_SETS: Record<string, Array<[number, number, number]>> = {
  H0: [],
  H1: [[48, -400, -100]],
  H2: [[48, -400, -100], [69, 100, 400]],
  H3: [[30, 100, 400], [68, -400, -100]],
  H4: [[31, -400, -120], [67, 120, 400], [90, -400, -150]],
};

export const STATION_PCTS = [18, 36, 56, 76] as const;
export const WAVE_PCTS = [25, 44, 64, 84] as const;

/** 03 §4 campaign schedule: [len m, gate, waves, H, Q, hazard, boss, par s]. */
type Row = [number, string, string, number, number, string, BossId | null, number];
export const CAMPAIGN: Record<string, Row> = {
  L01: [300, "G1", "A", 70, 65, "H0", null, 80],
  L02: [310, "G1", "A", 80, 75, "H0", null, 83],
  L03: [320, "G2", "A", 85, 85, "H0", null, 85],
  L04: [330, "G2", "B", 90, 80, "H1", null, 88],
  L05: [340, "G2", "B", 95, 90, "H1", null, 90],
  L06: [350, "G3", "B", 100, 90, "H1", "B1", 100],
  L07: [350, "G3", "B", 105, 100, "H2", null, 96],
  L08: [360, "G3", "C", 105, 90, "H2", null, 98],
  L09: [370, "G4", "C", 110, 100, "H2", null, 100],
  L10: [380, "G4", "C", 115, 105, "H2", null, 103],
  L11: [350, "G3", "D", 110, 85, "H1", null, 96],
  L12: [360, "G4", "D", 115, 90, "H2", "B2", 106],
  L13: [370, "G4", "D", 120, 100, "H2", null, 103],
  L14: [380, "G4", "D", 125, 105, "H3", null, 105],
  L15: [390, "G5", "D", 125, 110, "H3", null, 107],
  L16: [400, "G5", "E", 125, 85, "H3", null, 110],
  L17: [410, "G5", "E", 130, 90, "H3", null, 112],
  L18: [420, "G5", "E", 130, 95, "H3", "B3", 121],
  L19: [420, "G6", "E", 135, 105, "H3", null, 115],
  L20: [430, "G6", "E", 140, 110, "H3", null, 117],
  L21: [400, "G5", "F", 135, 75, "H2", null, 110],
  L22: [410, "G5", "F", 140, 80, "H3", null, 112],
  L23: [420, "G6", "F", 145, 85, "H3", null, 115],
  L24: [430, "G6", "F", 145, 90, "H3", "B4", 125],
  L25: [440, "G6", "F", 150, 95, "H4", null, 119],
  L26: [450, "G6", "F", 155, 100, "H4", null, 121],
  L27: [460, "G6", "F", 160, 105, "H4", null, 124],
  L28: [470, "G6", "F", 165, 110, "H4", null, 126],
  L29: [480, "G6", "F", 170, 115, "H4", null, 129],
  L30: [480, "G6", "F", 175, 120, "H4", "B5", 135],
};

export function scaleBatch(batch: Batch, qtyPct: number): Batch {
  return batch.map(([t, n]) => [t, Math.max(1, floorDiv(n * qtyPct, 100))]);
}

/** Frontline finale (ADR-0010): the last-stand wave is capped so a good squad can clear it inside the final window. */
export const FINALE_CAP = 160;
export function scaleFinale(batch: Batch, qtyPct: number): Batch {
  const full = scaleBatch(batch, qtyPct);
  let total = 0;
  for (const [, n] of full) total += n;
  if (total <= FINALE_CAP) return full;
  return full.map(([t, n]) => [t, Math.max(1, floorDiv(n * FINALE_CAP, total))]);
}

/** Balance v2 globals (ADR-0005): contact damage x2 and a 0.2 s wind-up before the first bite. */
export const V2_DAMAGE_PCT = 200;
export const V2_FIRST_ATTACK_TICKS = 6;

export type BalanceVersion = "v1" | "v2" | "v3";
/**
 * Balance in force for the campaign. v1 = 03 tables as written; v2 = tuned discrete waves (ADR-0005);
 * v3 = horde mode: continuous spawning along the whole road (ADR-0006, core gameplay correction).
 */
export const CURRENT_BALANCE: BalanceVersion = "v3";

/** Horde segment boundaries in percent of the route; segment i uses wave-set batch i. */
export const HORDE_SEGMENTS = [3, 20, 40, 60, 80, 97] as const;
/**
 * Share of the level quantity per segment, in percent. The opening is light (the squad is small
 * until the first gates), then pressure builds to large late hordes (core gameplay correction).
 */
export const HORDE_SEGMENT_WEIGHT = [20, 55, 110, 190, 290] as const;
/** First horde spawn is never closer than this to the start line (the opening pressure). */
export const HORDE_FIRST_Z = 1400;
/** Baseline trickle so no stretch of road is ever empty: one weak walker (batch type 1) per this many cm. */
export const HORDE_TRICKLE_CM = 350;
/** Boss walks in with the crowd at this share of the route (horde mode). */
export const HORDE_BOSS_PCT = 78;

/**
 * Pins a level's continuous horde (ADR-0006): each segment spreads its batch over its stretch of
 * road, denser toward the segment end, with a deterministic type shuffle and lateral scatter.
 */
export function buildHorde(route: number, waveSet: string, qtyPct: number, seed: number): HordeSpawn[] {
  const batches = WAVE_SETS[waveSet]!;
  let r = normalizeSeed(seed ^ 0x5bd1e995);
  const next = (): number => (r = xorshift32(r));
  const out: HordeSpawn[] = [];
  for (let i = 0; i < 5; i++) {
    const start = Math.max(HORDE_FIRST_Z, floorDiv(route * HORDE_SEGMENTS[i]!, 100));
    const end = floorDiv(route * HORDE_SEGMENTS[i + 1]!, 100);
    const segPct = floorDiv(qtyPct * HORDE_SEGMENT_WEIGHT[i]!, 100);
    const types: EnemyType[] = [];
    for (const [t, n] of batches[i]!) for (let k = 0; k < Math.max(1, floorDiv(n * segPct, 100)); k++) types.push(t);
    const trickle = floorDiv(end - start, HORDE_TRICKLE_CM);
    for (let k = 0; k < trickle; k++) types.push(batches[i]![0]![0]);
    for (let k = types.length - 1; k > 0; k--) {
      const j = next() % (k + 1);
      const tmp = types[k]!;
      types[k] = types[j]!;
      types[j] = tmp;
    }
    const n = types.length;
    const len = end - start;
    for (let k = 0; k < n; k++) {
      // u*(2-u) placement: spacing shrinks toward the end of the segment, so density builds.
      const z = start + floorDiv(len * k * (2 * n - k), n * n);
      out.push({ z, x: (next() % 681) - 340, type: types[k]! });
    }
  }
  out.sort((a, b) => a.z - b.z);
  return out;
}

export function campaignLevel(levelId: string, balance: BalanceVersion = CURRENT_BALANCE, overrideHpPct?: number, overrideQtyPct?: number, overrideBossPct?: number): LevelConfig {
  const row = CAMPAIGN[levelId];
  if (!row) throw new Error(`unknown level ${levelId}`);
  const [lenM, gateSet, waveSet, docHpPct, qtyPct, hazardSet, bossId, parS] = row;
  const v3 = BALANCE_V3[levelId];
  const hpPct = overrideHpPct ?? (balance === "v3" ? (v3?.hp ?? docHpPct) : balance === "v2" ? (BALANCE_V2[levelId] ?? docHpPct) : docHpPct);
  const route = lenM * 100;
  const gates = GATE_SETS[gateSet]!;
  const waves = WAVE_SETS[waveSet]!;
  const stations: Station[] = STATION_PCTS.map((p, i) => ({ id: i + 1, z: floorDiv(route * p, 100), left: gates[i]![0], right: gates[i]![1] }));
  const barricades: Barricade[] = BARRICADE_SETS[hazardSet]!.map(([p, xMin, xMax], i) => ({ id: i + 1, z: floorDiv(route * p, 100), xMin, xMax }));
  const levelNo = Number(levelId.slice(1));
  const base = {
    levelId,
    routeLengthCm: route,
    parTicks: parS * 30,
    hpPct,
    seed: 1000 + levelNo,
    stations,
    barricades,
    bossId,
  };
  if (balance === "v3") {
    const hq = overrideQtyPct ?? v3?.q ?? 300;
    return {
      ...base,
      waves: [],
      horde: buildHorde(route, waveSet, hq, 1000 + levelNo),
      // Finale: a survival horde at the end of the road, or the boss arriving with the crowd.
      arenaWave: bossId ? null : scaleFinale(waves[4]!, hq),
      ...(bossId ? { bossZ: floorDiv(route * HORDE_BOSS_PCT, 100) } : {}),
      // The boss has its own HP knob (ADR-0010): it must fall inside the final window while the horde still presses.
      bossHpPct: overrideBossPct ?? v3?.boss ?? hpPct,
      dmgPct: V2_DAMAGE_PCT,
      firstAttackTicks: V2_FIRST_ATTACK_TICKS,
    };
  }
  const waveList: Wave[] = WAVE_PCTS.map((p, i) => ({ id: i + 1, z: floorDiv(route * p, 100), batch: scaleBatch(waves[i]!, qtyPct) }));
  return {
    ...base,
    waves: waveList,
    arenaWave: bossId ? null : scaleBatch(waves[4]!, qtyPct),
    bossHpPct: balance === "v1" && overrideHpPct === undefined ? 100 : hpPct,
    ...(balance === "v2" ? { dmgPct: V2_DAMAGE_PCT, firstAttackTicks: V2_FIRST_ATTACK_TICKS } : {}),
  };
}

/**
 * WP1-D synthetic stress: 24 soldiers, live regulars refilled to 120, plus a boss,
 * for 5400 ticks. Squad is invulnerable so the scene never ends early.
 * Not campaign content; used for render and validator worst-case measurements.
 */
export function stressLevel(): LevelConfig {
  return {
    levelId: "STRESS",
    routeLengthCm: 100_000,
    parTicks: 5400,
    hpPct: 1000,
    seed: 4242,
    stations: [],
    waves: [],
    barricades: [],
    arenaWave: null,
    bossId: "B5",
    startSoldiers: 24,
    invulnerableSquad: true,
    refillTo: 120,
    refillTypes: ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"],
    bossAtStart: true,
    breachLimit: 0,
    // The validator budget (07 §5: p95 <= 150 ms) was set for a 5400-tick worst case; keep the bench comparable.
    maxTicks: 5400,
  };
}
