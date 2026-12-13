/** Regenerates golden replay fixtures (all 30 levels x greedy/poor bot, W01) plus a stress fixture. */
import { writeFileSync, mkdirSync } from "node:fs";
import { CAMPAIGN, WEAPONS, campaignLevel, playBot, stressLevel, createSim, runInputs, result, SIM_VERSION } from "../packages/sim/src/index";

const out: unknown[] = [];
for (const id of Object.keys(CAMPAIGN)) {
  for (const kind of ["greedy", "poor"] as const) {
    const { replay, result } = playBot(campaignLevel(id), WEAPONS.W01, kind);
    out.push({ name: `${id}-${kind}-W01`, levelId: id, weaponId: "W01", replay, expected: result });
  }
}
// Stress: full 5400-tick worst case with scripted weaving input.
const inputs: Array<[number, number]> = [];
for (let t = 0; t < 5400; t += 45) inputs.push([t, ((t / 45) % 2 === 0 ? 1 : -1) * (120 + ((t * 7) % 200))]);
const sim = createSim(stressLevel(), WEAPONS.W05);
runInputs(sim, inputs);
out.push({ name: "STRESS-weave-W05", levelId: "STRESS", weaponId: "W05", replay: { simVersion: SIM_VERSION, levelId: "STRESS", weaponId: "W05", inputs, endTick: sim.state.tick }, expected: result(sim) });

mkdirSync("packages/sim/fixtures", { recursive: true });
writeFileSync("packages/sim/fixtures/golden.json", JSON.stringify({ simVersion: SIM_VERSION, fixtures: out }, null, 1));
console.log(`wrote ${out.length} fixtures`);
