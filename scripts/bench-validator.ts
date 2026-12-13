/**
 * WP1-F: server replay-validation CPU (07 §5 step 4 budget: p95 <= 150 ms).
 * Runs each worst-case replay N times in Node and reports p50/p95/max wall time.
 */
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { WEAPONS, campaignLevel, stressLevel, verifyReplay, type Replay, type WeaponId } from "../packages/sim/src/index";

const golden = JSON.parse(readFileSync("packages/sim/fixtures/golden.json", "utf8")) as {
  fixtures: Array<{ name: string; levelId: string; weaponId: string; replay: Replay }>;
};
const runs = Number(process.argv[2] ?? 30);
const pick = ["STRESS-weave-W05", "L30-greedy-W01", "L29-greedy-W01", "L06-greedy-W01", "L01-greedy-W01"];
const pct = (a: number[], p: number) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)]!;
console.log(`node ${process.version}, ${runs} runs each`);
for (const name of pick) {
  const f = golden.fixtures.find((x) => x.name === name)!;
  const lvl = f.levelId === "STRESS" ? stressLevel() : campaignLevel(f.levelId);
  const w = WEAPONS[f.weaponId as WeaponId];
  for (let i = 0; i < 3; i++) verifyReplay(lvl, w, f.replay); // warm-up
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    verifyReplay(lvl, w, f.replay);
    times.push(performance.now() - t0);
  }
  console.log(`${name.padEnd(20)} ticks=${f.replay.endTick}  p50=${pct(times, 50).toFixed(1)}ms  p95=${pct(times, 95).toFixed(1)}ms  max=${Math.max(...times).toFixed(1)}ms  per-tick-p95=${((pct(times, 95) / f.replay.endTick) * 1000).toFixed(1)}us`);
}
