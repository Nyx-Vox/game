/**
 * Replay format and verifier (07 §5 steps 2–3). The same code runs in the browser
 * and in Node; the server would call verifyReplay with server-pinned config.
 */
import { ANCHOR_CLAMP, HARD_CAP_TICKS, SIM_VERSION, createSim, result, type Sim } from "./sim";
import type { LevelConfig, RunResult, WeaponStats } from "./types";

export interface Replay {
  simVersion: string;
  levelId: string;
  weaponId: string;
  /** Ordered [tick, targetCm] pairs: strictly increasing ticks, at most one per tick. */
  inputs: Array<[number, number]>;
  /** Exclusive: number of processed ticks. */
  endTick: number;
}

export const MAX_REPLAY_BYTES = 128 * 1024;

export class ReplayError extends Error {}

export function validateReplayShape(r: Replay): void {
  if (r.simVersion !== SIM_VERSION) throw new ReplayError("VERSION_UNAVAILABLE");
  if (!Number.isInteger(r.endTick) || r.endTick < 1 || r.endTick > HARD_CAP_TICKS) throw new ReplayError("BAD_END_TICK");
  if (!Array.isArray(r.inputs)) throw new ReplayError("BAD_INPUTS");
  let last = -1;
  let lastTarget = 0;
  for (const pair of r.inputs) {
    if (!Array.isArray(pair) || pair.length !== 2) throw new ReplayError("BAD_INPUT_PAIR");
    const [t, v] = pair;
    if (!Number.isInteger(t) || t <= last || t >= r.endTick) throw new ReplayError("BAD_INPUT_TICK");
    if (!Number.isInteger(v) || v < -ANCHOR_CLAMP || v > ANCHOR_CLAMP) throw new ReplayError("BAD_INPUT_VALUE");
    if (v === lastTarget) throw new ReplayError("NONCANONICAL_DUPLICATE");
    last = t;
    lastTarget = v;
  }
}

/** Runs the replay to its terminal state and checks the claimed endTick. */
export function verifyReplay(level: LevelConfig, weapon: WeaponStats, r: Replay): RunResult {
  if (JSON.stringify(r).length > MAX_REPLAY_BYTES) throw new ReplayError("PAYLOAD_TOO_LARGE");
  validateReplayShape(r);
  if (r.levelId !== level.levelId || r.weaponId !== weapon.id) throw new ReplayError("CONFIG_MISMATCH");
  const sim = createSim(level, weapon);
  runInputs(sim, r.inputs, r.endTick);
  if (!sim.isOver()) throw new ReplayError("MISSING_TERMINAL");
  if (sim.state.tick !== r.endTick) throw new ReplayError("END_TICK_MISMATCH");
  return result(sim);
}

/** Drives a sim with a sparse input log until it ends or maxTicks is reached. */
export function runInputs(sim: Sim, inputs: ReadonlyArray<readonly [number, number]>, maxTicks = HARD_CAP_TICKS): void {
  let i = 0;
  let target = 0;
  while (!sim.isOver() && sim.state.tick < maxTicks) {
    const next = inputs[i];
    if (next && next[0] === sim.state.tick) { target = next[1]; i++; }
    sim.step(target);
  }
}

/** Records per-tick targets into the canonical sparse log. */
export class ReplayRecorder {
  private inputs: Array<[number, number]> = [];
  private last = 0;
  record(tick: number, target: number): void {
    if (target !== this.last) { this.inputs.push([tick, target]); this.last = target; }
  }
  build(levelId: string, weaponId: string, endTick: number): Replay {
    return { simVersion: SIM_VERSION, levelId, weaponId, inputs: this.inputs.slice(), endTick };
  }
}
