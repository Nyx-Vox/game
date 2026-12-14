export type EnemyType = "E1" | "E2" | "E3" | "E4" | "E5" | "E6" | "E7" | "E8";
export type BossId = "B1" | "B2" | "B3" | "B4" | "B5";
export type WeaponId = `W${"01" | "02" | "03" | "04" | "05" | "06" | "07" | "08" | "09" | "10" | "11" | "12" | "13" | "14" | "15"}`;
export type WeaponMode = "SINGLE" | "PIERCE2" | "SPLASH";

export type GateOp =
  | { kind: "add"; n: number }
  | { kind: "sub"; n: number }
  | { kind: "mul"; num: number; den: number }
  | { kind: "div"; d: number };

export interface EnemyStats {
  hp: number;
  speedX: number; // cm/s
  speedZ: number; // cm/s
  damage: number;
  attackTicks: number;
  reach: number; // cm
  radius: number; // cm
}

export interface WeaponStats {
  id: WeaponId;
  damage: number;
  intervalTicks: number;
  rangeCm: number;
  mode: WeaponMode;
}

export interface BossStats {
  id: BossId;
  hp: number;
  intervalTicks: number;
  strikeDamage: number;
  /** Pattern kind per 03 §5. */
  pattern: "centered" | "alternateHalves" | "centeredThenHalf";
  laneWidthCm: number;
  summons: Array<{ atPct: number; batch: Batch }>;
}

export type Batch = Array<[EnemyType, number]>;

export interface Station {
  id: number;
  z: number;
  left: GateOp;
  right: GateOp;
}

export interface Wave {
  id: number;
  z: number;
  batch: Batch;
}

/**
 * Horde mode (ADR-0006, ADR-0010): one pinned spawn. `z` is a point on the level timeline (cm of assault
 * progress, see ASSAULT_RATE): the zombie enters at the far end of the street when progress reaches it.
 */
export interface HordeSpawn {
  z: number;
  x: number;
  type: EnemyType;
}

/**
 * ADR-0010 moving barricade. `z` is the timeline point at which its front edge reaches the front line;
 * it travels toward the squad at ITEM_SPEED and eliminates every soldier it physically overlaps.
 */
export interface Barricade {
  id: number;
  z: number;
  xMin: number;
  xMax: number;
}

/** Fully expanded, pinned level data. Nothing here is computed at runtime from randomness. */
export interface LevelConfig {
  levelId: string;
  routeLengthCm: number;
  parTicks: number;
  hpPct: number;
  seed: number;
  stations: Station[];
  waves: Wave[];
  barricades: Barricade[];
  /** Arena wave for non-boss levels; null on boss levels. */
  arenaWave: Batch | null;
  bossId: BossId | null;
  /** Horde mode (ADR-0006): continuous pinned spawns along the road, ascending z. */
  horde?: HordeSpawn[];
  /** Horde mode: the boss enters with the crowd when assault progress reaches this timeline point (else at the final wave). */
  bossZ?: number;
  /** Balance v2: boss HP scales with this percent (03 table HP x bossHpPct / 100). Default 100. */
  bossHpPct?: number;
  /** Balance v2: regular/boss contact damage percent. Default 100. */
  dmgPct?: number;
  /** Balance v2: ticks from first contact to first attack (v1 = the enemy's full attack interval). */
  firstAttackTicks?: number;
  /** Spike/bench extensions. Real campaign levels leave these at defaults. */
  startSoldiers?: number;
  invulnerableSquad?: boolean;
  refillTo?: number;
  refillTypes?: EnemyType[];
  bossAtStart?: boolean;
  /** ADR-0010 breach rule: breach points that lose the level (0 = no limit). Default BREACH_LIMIT. */
  breachLimit?: number;
  /** Bench only: ends the run (HARD_CAP) earlier than HARD_CAP_TICKS. */
  maxTicks?: number;
}

/** ADR-0010: ASSAULT while the timeline runs, FINAL once it has reached the route end (last wave or boss). */
export type Phase = "ASSAULT" | "FINAL" | "WON" | "LOST";
export type LossReason = "SQUAD_DEFEATED" | "LINE_BREACHED" | "FINAL_TIMEOUT" | "HARD_CAP" | null;

/** ADR-0010: every soldier is an individual with its own formation slot, body (SOLDIER_RADIUS) and health. */
export interface Soldier {
  id: number;
  hp: number;
  x: number;
  z: number;
  cooldown: number;
  /** Formation slot (front row first). Slots are only compacted when no barricade is crossing the squad. */
  slot: number;
}

export interface Enemy {
  id: number;
  type: EnemyType | "BOSS";
  hp: number;
  maxHp: number;
  x: number;
  z: number;
  remX: number;
  remZ: number;
  /** ADR-0008 crowd movement: the lateral lane this zombie walks (cm), its pace (% of base speed) and sway phase. */
  laneX?: number;
  pace?: number;
  phase?: number;
  /** -1 when not in contact. */
  atkCd: number;
  targetId: number;
  radius: number;
}

export interface BossState {
  enemyId: number;
  stats: BossStats;
  age: number;
  /** Tick (boss age) when the current telegraph started; -1 if none active. */
  telegraphStart: number;
  regionXMin: number;
  regionXMax: number;
  patternIndex: number;
  summonsDone: number;
}

export interface QueuedSpawn {
  type: EnemyType;
  k: number;
  rotation: number;
  /** Horde spawns carry their own position; batch spawns use slots. */
  x?: number;
  z?: number;
}

export type SimEvent =
  /** enemyId 0 = no target in range: the soldier still fires straight ahead (cosmetic, no damage). */
  | { t: "shot"; soldierId: number; enemyId: number; x1: number; z1: number; x2: number; z2: number }
  | { t: "kill"; enemyId: number; x: number; z: number }
  | { t: "gate"; stationId: number; lane: "L" | "R"; before: number; after: number }
  | { t: "barricade"; barricadeId: number; soldierId: number; x: number; z: number }
  | { t: "soldierHit"; soldierId: number; damage: number; enemyId: number }
  | { t: "soldierDied"; soldierId: number; cause: "zombie" | "boss" | "barricade" | "gate" }
  | { t: "breach"; enemyId: number; x: number; weight: number; total: number }
  | { t: "telegraph"; xMin: number; xMax: number; strikeInTicks: number }
  | { t: "strike"; xMin: number; xMax: number }
  | { t: "final" }
  | { t: "end"; phase: Phase; reason: LossReason };

export interface RunResult {
  outcome: "WON" | "LOST";
  lossReason: LossReason;
  activeTicks: number;
  kills: number;
  bossDefeats: number;
  breaches: number;
  breachLimit: number;
  survivors: number;
  gateChoices: Array<{ stationId: number; lane: "L" | "R"; before: number; after: number }>;
  score: number;
  stars: number;
  digest: string;
}
