/**
 * Deterministic scripted players for golden fixtures and balance traces.
 * They read sim state only; their output is an ordinary replay input log.
 */
import { COL_SPACING, CORRIDOR_HALF, SOLDIER_RADIUS, applyGate, createSim, formationCols, result, type Sim } from "./sim";
import { floorDiv } from "./fixed";
import { ReplayRecorder, type Replay } from "./replay";
import type { LevelConfig, RunResult, WeaponStats } from "./types";

export type BotKind = "greedy" | "poor" | "idle";


function botTarget(sim: Sim, kind: BotKind): number {
  const s = sim.state;
  const lvl = sim.level;
  if (kind === "idle") return 0;
  // Half formation width + radius + margin (ADR-0006 formation grows with the squad).
  const FORMATION_HALF = floorDiv(formationCols(s.soldiers.length) * COL_SPACING, 2) + SOLDIER_RADIUS + 12;
  let target = s.target;
  // Gates: steer early toward the better (greedy) or worse-but-nonfatal (poor) lane.
  const st = lvl.stations[s.stationsUsed];
  if (st && st.z - s.anchorZ < 2500) {
    const n = s.soldiers.length;
    const l = applyGate(n, st.left);
    const r = applyGate(n, st.right);
    let pickLeft = l > r;
    if (kind === "poor") pickLeft = l < r ? l > 0 : !(r > 0);
    target = pickLeft ? -200 : 200;
  } else {
    target = 0;
  }
  // Hazards ahead of the last soldier: stay on the safe side.
  const tail = s.soldiers.length ? s.soldiers[s.soldiers.length - 1]!.z : s.anchorZ;
  for (const hz of lvl.hazards) {
    if (hz.z <= tail || hz.z - s.anchorZ > 1500) continue;
    if (hz.xMin <= -CORRIDOR_HALF) target = Math.max(target, hz.xMax + FORMATION_HALF);
    else target = Math.min(target, hz.xMin - FORMATION_HALF);
  }
  // Boss telegraph: leave the marked region toward the roomier side.
  const b = s.boss;
  if (b && b.telegraphStart >= 0) {
    const leftRoom = b.regionXMin - -CORRIDOR_HALF;
    const rightRoom = CORRIDOR_HALF - b.regionXMax;
    target = rightRoom >= leftRoom ? b.regionXMax + FORMATION_HALF : b.regionXMin - FORMATION_HALF;
  }
  return Math.max(-330, Math.min(330, target));
}

export function playBot(level: LevelConfig, weapon: WeaponStats, kind: BotKind): { replay: Replay; result: RunResult } {
  const sim = createSim(level, weapon);
  const rec = new ReplayRecorder();
  while (!sim.isOver()) {
    const t = botTarget(sim, kind);
    rec.record(sim.state.tick, t);
    sim.step(t);
  }
  return { replay: rec.build(level.levelId, weapon.id, sim.state.tick), result: result(sim) };
}
