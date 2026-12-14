/**
 * Developer-only state edits for testing (spawn enemies/boss, add soldiers, skip ahead).
 * They run between ticks, are deterministic, but are NOT part of the replay format:
 * a run touched by these is marked dev-modified and can never earn rewards.
 */
import { BOSSES } from "./catalog";
import { floorDiv } from "./fixed";
import { SOLDIER_HP, SQUAD_CAP, type Sim } from "./sim";
import type { BossId, EnemyType, GateOp, WeaponStats } from "./types";

type Internals = {
  enqueue(batch: Array<[EnemyType, number]>): void;
  addSoldiers(n: number): void;
  spawnBoss(id: BossId): void;
  addStation(st: { left: GateOp; right: GateOp; leadCm: number }): void;
  addBarricade(b: { xMin: number; xMax: number; leadCm: number }): void;
  removeSoldiers(n: number): void;
  setWeapon(w: WeaponStats): void;
};

const internals = new WeakMap<Sim, Internals>();
export function registerDevInternals(sim: Sim, api: Internals): void {
  internals.set(sim, api);
}

export const dev = {
  spawn(sim: Sim, type: EnemyType, count: number): void {
    internals.get(sim)?.enqueue([[type, count]]);
  },
  addSoldiers(sim: Sim, n: number): void {
    const room = SQUAD_CAP - sim.state.soldiers.length;
    if (room > 0) internals.get(sim)?.addSoldiers(Math.min(room, n));
  },
  boss(sim: Sim, id: BossId): void {
    if (sim.state.boss) return;
    internals.get(sim)?.spawnBoss(id);
  },
  /** Sends a gate pair that reaches the line after leadCm of timeline (ADR-0010). */
  gate(sim: Sim, left: GateOp, right: GateOp, leadCm = 2800): void {
    internals.get(sim)?.addStation({ left, right, leadCm });
  },
  /** Sends a barricade spanning [xMin, xMax] that reaches the line after leadCm of timeline. */
  barricade(sim: Sim, xMin: number, xMax: number, leadCm = 2800): void {
    if (xMax > xMin) internals.get(sim)?.addBarricade({ xMin, xMax, leadCm });
  },
  /** Sets the squad to n soldiers (1..SQUAD_CAP): recruits arrive from behind, extras leave from the back. */
  setSquad(sim: Sim, n: number): void {
    const want = Math.max(1, Math.min(SQUAD_CAP, n | 0));
    const have = sim.state.soldiers.length;
    if (want > have) internals.get(sim)?.addSoldiers(want - have);
    else if (want < have) internals.get(sim)?.removeSoldiers(have - want);
  },
  /** Sets every soldier's health to pct of its maximum (1..100). */
  setHealth(sim: Sim, pct: number): void {
    for (const so of sim.state.soldiers) so.hp = Math.max(1, floorDiv(SOLDIER_HP * Math.max(1, Math.min(100, pct | 0)), 100));
  },
  setWeapon(sim: Sim, w: WeaponStats): void {
    internals.get(sim)?.setWeapon(w);
  },
  /** Breach points that lose the level; 0 turns the breach loss off. */
  setBreachLimit(sim: Sim, n: number): void {
    sim.state.breachLimit = Math.max(0, n | 0);
  },
  killAll(sim: Sim): void {
    for (const e of sim.state.enemies) e.hp = 0;
  },
  bossIds: Object.keys(BOSSES) as BossId[],
};
