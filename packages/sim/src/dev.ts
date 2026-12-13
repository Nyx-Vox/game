/**
 * Developer-only state edits for testing (spawn enemies/boss, add soldiers, skip ahead).
 * They run between ticks, are deterministic, but are NOT part of the replay format:
 * a run touched by these is marked dev-modified and can never earn rewards.
 */
import { BOSSES } from "./catalog";
import { SQUAD_CAP, type Sim } from "./sim";
import type { BossId, EnemyType } from "./types";

type Internals = {
  enqueue(batch: Array<[EnemyType, number]>): void;
  addSoldiers(n: number): void;
  spawnBoss(id: BossId): void;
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
  killAll(sim: Sim): void {
    for (const e of sim.state.enemies) e.hp = 0;
  },
  bossIds: Object.keys(BOSSES) as BossId[],
};
