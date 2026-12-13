import type { BossId, BossStats, EnemyStats, EnemyType, WeaponId, WeaponStats } from "./types";

/** 02 §4 regular enemy catalog (canonical base values). */
export const ENEMIES: Record<EnemyType, EnemyStats> = {
  E1: { hp: 45, speedX: 80, speedZ: 150, damage: 10, attackTicks: 30, reach: 15, radius: 28 },
  E2: { hp: 32, speedX: 180, speedZ: 300, damage: 8, attackTicks: 24, reach: 10, radius: 28 },
  E3: { hp: 150, speedX: 55, speedZ: 90, damage: 24, attackTicks: 45, reach: 25, radius: 42 },
  E4: { hp: 200, speedX: 65, speedZ: 110, damage: 18, attackTicks: 36, reach: 15, radius: 42 },
  E5: { hp: 55, speedX: 130, speedZ: 200, damage: 12, attackTicks: 24, reach: 10, radius: 28 },
  E6: { hp: 85, speedX: 90, speedZ: 120, damage: 15, attackTicks: 60, reach: 200, radius: 28 },
  E7: { hp: 120, speedX: 160, speedZ: 245, damage: 20, attackTicks: 30, reach: 20, radius: 28 },
  E8: { hp: 280, speedX: 75, speedZ: 135, damage: 30, attackTicks: 54, reach: 30, radius: 42 },
};

export const SPITTER_TELEGRAPH_TICKS = 15;

/** 03 §5 shared boss body values. */
export const BOSS_BODY = { radius: 85, speedX: 60, speedZ: 80, reach: 50, contactDamage: 20, contactTicks: 45 } as const;
export const BOSS_TELEGRAPH_TICKS = 30;
export const BOSS_FIRST_PATTERN_AGE = 90;

export const BOSSES: Record<BossId, BossStats> = {
  B1: { id: "B1", hp: 1200, intervalTicks: 120, strikeDamage: 25, pattern: "centered", laneWidthCm: 160, summons: [] },
  B2: { id: "B2", hp: 2100, intervalTicks: 120, strikeDamage: 30, pattern: "centered", laneWidthCm: 240, summons: [{ atPct: 50, batch: [["E2", 4]] }] },
  B3: { id: "B3", hp: 3300, intervalTicks: 105, strikeDamage: 35, pattern: "alternateHalves", laneWidthCm: 400, summons: [{ atPct: 50, batch: [["E3", 4]] }] },
  B4: {
    id: "B4", hp: 4800, intervalTicks: 105, strikeDamage: 35, pattern: "centered", laneWidthCm: 260,
    summons: [{ atPct: 75, batch: [["E5", 6], ["E6", 2]] }, { atPct: 35, batch: [["E5", 6], ["E6", 2]] }],
  },
  B5: {
    id: "B5", hp: 7200, intervalTicks: 90, strikeDamage: 40, pattern: "centeredThenHalf", laneWidthCm: 280,
    summons: [{ atPct: 75, batch: [["E7", 4]] }, { atPct: 35, batch: [["E8", 2], ["E7", 4]] }],
  },
};

/** 04 §2 weapon catalog (stats only; prices live in economy, not the sim). */
export const WEAPONS: Record<WeaponId, WeaponStats> = {
  W01: { id: "W01", damage: 18, intervalTicks: 10, rangeCm: 2000, mode: "SINGLE" },
  W02: { id: "W02", damage: 15, intervalTicks: 7, rangeCm: 2100, mode: "SINGLE" },
  W03: { id: "W03", damage: 27, intervalTicks: 11, rangeCm: 2200, mode: "SINGLE" },
  W04: { id: "W04", damage: 22, intervalTicks: 7, rangeCm: 2200, mode: "SINGLE" },
  W05: { id: "W05", damage: 35, intervalTicks: 10, rangeCm: 2300, mode: "PIERCE2" },
  W06: { id: "W06", damage: 42, intervalTicks: 12, rangeCm: 2300, mode: "SPLASH" },
  W07: { id: "W07", damage: 26, intervalTicks: 6, rangeCm: 2400, mode: "SINGLE" },
  W08: { id: "W08", damage: 52, intervalTicks: 12, rangeCm: 2450, mode: "PIERCE2" },
  W09: { id: "W09", damage: 48, intervalTicks: 10, rangeCm: 2450, mode: "SPLASH" },
  W10: { id: "W10", damage: 34, intervalTicks: 6, rangeCm: 2500, mode: "PIERCE2" },
  W11: { id: "W11", damage: 65, intervalTicks: 12, rangeCm: 2600, mode: "SPLASH" },
  W12: { id: "W12", damage: 42, intervalTicks: 5, rangeCm: 2600, mode: "SINGLE" },
  W13: { id: "W13", damage: 78, intervalTicks: 12, rangeCm: 2700, mode: "SPLASH" },
  W14: { id: "W14", damage: 65, intervalTicks: 8, rangeCm: 2800, mode: "PIERCE2" },
  W15: { id: "W15", damage: 92, intervalTicks: 11, rangeCm: 2800, mode: "SPLASH" },
};
