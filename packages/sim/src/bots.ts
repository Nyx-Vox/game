/**
 * Deterministic scripted players for golden fixtures and balance traces (ADR-0010 frontline).
 * They read sim state only; their output is an ordinary replay input log.
 */
import {
  ANCHOR_CLAMP, BARRICADE_DEPTH, COL_SPACING, CORRIDOR_HALF, ITEM_VIEW_Z, SOLDIER_RADIUS, applyGate, createSim, itemZ, result, type Sim,
} from "./sim";
import { floorDiv } from "./fixed";
import { ReplayRecorder, type Replay } from "./replay";
import type { LevelConfig, RunResult, WeaponStats } from "./types";

export type BotKind = "greedy" | "poor" | "idle";

export function botTarget(sim: Sim, kind: BotKind): number {
  const s = sim.state;
  if (kind === "idle") return 0;
  // Half formation width + radius + margin.
  const FORMATION_HALF = floorDiv(s.formCols * COL_SPACING, 2) + SOLDIER_RADIUS + 12;
  let target = 0;
  // Greedy covers the crowd: aim at the mean lateral position of zombies that are close to the line.
  if (kind === "greedy") {
    let sum = 0;
    let n = 0;
    for (const e of s.enemies) if (e.type !== "BOSS" && e.z < 1600 && e.z > -100) { sum += e.x; n++; }
    if (n > 0) target = Math.max(-200, Math.min(200, floorDiv(floorDiv(sum, n), 40) * 40));
  }
  // Gates: once the next pair is in view, steer toward the better (greedy) or worse-but-nonfatal (poor) lane.
  const st = s.stations[s.stationsUsed];
  if (st && itemZ(st.z, s.progress) < ITEM_VIEW_Z - 800) {
    const n = s.soldiers.length;
    const l = applyGate(n, st.left);
    const r = applyGate(n, st.right);
    let pickLeft = l > r;
    if (kind === "poor") pickLeft = l < r ? l > 0 : !(r > 0);
    target = pickLeft ? -200 : 200;
  }
  // Barricades in view and not yet past the squad: stay on the open side.
  for (const b of s.barricades) {
    if (b.done) continue;
    const front = itemZ(b.z, s.progress);
    if (front > 1500 || front + BARRICADE_DEPTH < -300) continue;
    if (b.xMin <= -CORRIDOR_HALF) target = Math.max(target, b.xMax + FORMATION_HALF);
    else target = Math.min(target, b.xMin - FORMATION_HALF);
  }
  // Boss telegraph: leave the marked region toward the roomier side.
  const bs = s.boss;
  if (bs && bs.telegraphStart >= 0) {
    const leftRoom = bs.regionXMin - -CORRIDOR_HALF;
    const rightRoom = CORRIDOR_HALF - bs.regionXMax;
    target = rightRoom >= leftRoom ? bs.regionXMax + FORMATION_HALF : bs.regionXMin - FORMATION_HALF;
  }
  return Math.max(-ANCHOR_CLAMP, Math.min(ANCHOR_CLAMP, target));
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
