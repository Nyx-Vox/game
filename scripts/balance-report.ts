/** Prints how the current balance plays for several scripted player profiles (ADR-0005). */
import { CAMPAIGN, WEAPONS, campaignLevel, playBot, type WeaponId } from "../packages/sim/src/index";
import { FREE_PATH, freeWeaponAt } from "./tune-balance-path";

const prevWeapon = (n: number): WeaponId => { const i = FREE_PATH.findIndex(([, w]) => w === freeWeaponAt(n)); return FREE_PATH[Math.max(0, i - 1)]![1]; };
const cell = (r: { outcome: string; survivors: number; stars: number }) => (r.outcome === "WON" ? `W${String(r.survivors).padStart(2)}${"*".repeat(r.stars)}`.padEnd(7) : "LOST   ");
console.log("level  free-path(greedy)  free-path(poor)  one-weapon-behind  W01-only  W15(paid-max)");
const tally = { fp: 0, poor: 0, behind: 0, w1: 0, max: 0 };
for (const id of Object.keys(CAMPAIGN)) {
  const n = Number(id.slice(1));
  const lvl = campaignLevel(id);
  const fp = playBot(lvl, WEAPONS[freeWeaponAt(n)], "greedy").result;
  const poor = playBot(lvl, WEAPONS[freeWeaponAt(n)], "poor").result;
  const behind = playBot(lvl, WEAPONS[prevWeapon(n)], "greedy").result;
  const w1 = playBot(lvl, WEAPONS.W01, "greedy").result;
  const max = playBot(lvl, WEAPONS.W15, "greedy").result;
  for (const [k, r] of [["fp", fp], ["poor", poor], ["behind", behind], ["w1", w1], ["max", max]] as const) if (r.outcome === "WON") tally[k]++;
  console.log(`${id}    ${freeWeaponAt(n)} ${cell(fp)}        ${cell(poor)}          ${prevWeapon(n)} ${cell(behind)}       ${cell(w1)}   ${cell(max)}`);
}
console.log("wins /30:", tally);
