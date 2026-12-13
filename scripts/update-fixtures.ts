/** Regenerates golden replay fixtures (all 30 levels x greedy/poor bot on the free weapon path) plus a stress fixture. */
import { writeFileSync, mkdirSync } from "node:fs";
import { freeWeaponAt } from "./tune-balance-path";
import { CAMPAIGN, WEAPONS, campaignLevel, playBot, stressLevel, createSim, runInputs, result, SIM_VERSION } from "../packages/sim/src/index";

const out: unknown[] = [];
for (const id of Object.keys(CAMPAIGN)) {
  // Good gates on the free weapon path, and poor gates on the same weapon.
  const w = freeWeaponAt(Number(id.slice(1)));
  for (const kind of ["greedy", "poor"] as const) {
    const { replay, result } = playBot(campaignLevel(id), WEAPONS[w], kind);
    out.push({ name: `${id}-${kind}-${w}`, levelId: id, weaponId: w, replay, expected: result });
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
