/** WP1-F: replays every golden fixture in this browser and reports exact-match vs the Node-recorded results. */
import golden from "../../../packages/sim/fixtures/golden.json";
import { WEAPONS, campaignLevel, stressLevel, verifyReplay, type Replay, type WeaponId } from "@breakline/sim";

export async function runParity(): Promise<{ total: number; matched: number; mismatches: string[]; ms: number; userAgent: string }> {
  const t0 = performance.now();
  const mismatches: string[] = [];
  let matched = 0;
  for (const f of golden.fixtures) {
    const lvl = f.levelId === "STRESS" ? stressLevel() : campaignLevel(f.levelId);
    const res = verifyReplay(lvl, WEAPONS[f.weaponId as WeaponId], f.replay as Replay);
    if (JSON.stringify(res) === JSON.stringify(f.expected)) matched++;
    else mismatches.push(`${f.name}: got ${res.digest} want ${f.expected.digest}`);
    await new Promise((r) => setTimeout(r, 0));
  }
  return { total: golden.fixtures.length, matched, mismatches, ms: Math.round(performance.now() - t0), userAgent: navigator.userAgent };
}
