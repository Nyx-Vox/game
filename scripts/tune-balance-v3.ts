/**
 * Balance v3 tuner (ADR-0006 horde mode, re-run for the ADR-0010 stationary frontline). Per level:
 *  - enemy HP follows a fixed gentle curve so zombies stay quick to drop (100% at L01 to ~270% at L30);
 *  - the horde quantity is the largest value that still lets a good-gate player on the free
 *    (no-payment) weapon path keep a target share of their squad, with forgiveness constraints;
 *  - a density floor keeps the road busy (no empty stretches) even when the constraints bind,
 *    in which case HP is lowered instead.
 * Writes packages/sim/src/balance-v3.ts. Deterministic and reproducible.
 */
import { writeFileSync } from "node:fs";
import { CAMPAIGN, WEAPONS, campaignLevel, playBot, type WeaponStats } from "../packages/sim/src/index";
import { FREE_PATH, freeWeaponAt } from "./tune-balance-path";

const hpCurve = (n: number) => Math.floor((100 + 6 * (n - 1)) / 5) * 5;
/** Breach points a good free-path player may concede (of BREACH_LIMIT 12). */
const breachBudget = (n: number) => 1 + Math.floor(((n - 1) * 4) / 29);
/** Minimum horde density, spawns per metre of road: 0.45 at L01 rising to ~1.0 at L30. */
const densityFloor = (n: number) => 0.45 + 0.019 * (n - 1);
/** Surviving share of the ideal squad that a good-gate free-path player keeps: 85% -> 45%. */
const targetShare = (n: number) => 0.85 - ((n - 1) / 29) * 0.4;
const behind = (n: number): WeaponStats => {
  const i = FREE_PATH.findIndex(([, w]) => w === freeWeaponAt(n));
  return WEAPONS[FREE_PATH[Math.max(0, i - 1)]![1]];
};

function largest(lo: number, hi: number, ok: (v: number) => boolean): number {
  if (!ok(lo)) return -1;
  for (let i = 0; i < 14 && hi - lo > 2; i++) {
    const mid = Math.floor((lo + hi) / 2);
    if (ok(mid)) lo = mid; else hi = mid;
  }
  return lo;
}

/** Difficulty must climb smoothly: at most +30% spawns over the previous level, and at most 6 per metre (ADR-0010). */
let prevSpawns = 0;
const out: Record<string, { hp: number; q: number; boss?: number }> = {};
const rows: string[] = [];
for (const id of Object.keys(CAMPAIGN)) {
  const n = Number(id.slice(1));
  const w = WEAPONS[freeWeaponAt(n)];
  const lenM = CAMPAIGN[id]![0];
  let boss: number | undefined;
  const play = (hp: number, q: number, weapon = w, kind: "greedy" | "poor" | "idle" = "greedy") => {
    try { return playBot(campaignLevel(id, "v3", hp, q, boss ?? hp), weapon, kind).result; }
    catch { return { outcome: "LOST", survivors: 0, breaches: 99, breachLimit: 1, kills: 0 } as unknown as ReturnType<typeof playBot>["result"]; } // queue overflow = invalid content
  };
  const ideal = playBot(campaignLevel(id, "v3", 10, 1), w, "greedy").result.survivors;
  const want = Math.max(1, Math.round(ideal * targetShare(n)));
  const ok = (hp: number, q: number) => {
    const a = play(hp, q);
    // ADR-0010 frontline: a good player wins, keeps a share of the squad, and lets only a few zombies through
    // (breach budget rises from 1 point at L01 to 5 of 12 at L30). Breaches are the graded difficulty signal;
    // squad losses are near all-or-nothing on a stationary line.
    if (a.outcome !== "WON" || a.survivors < want || a.breaches > breachBudget(n)) return false;
    // The strongest (paid) weapon must never do worse than the free path.
    if (w.id !== "W15" && play(hp, q, WEAPONS.W15).outcome !== "WON") return false;
    // Forgiveness: on L01-L02 a player who never steers still wins; L03-L20, one weapon behind still wins.
    // From L21 the current free-path weapon is required (higher levels demand better weapons).
    if (n <= 2) return play(hp, q, w, "idle").outcome === "WON";
    return n > 20 || play(hp, q, behind(n)).outcome === "WON";
  };
  // Smallest q meeting the density floor.
  let qMin = 20;
  // Hordes never shrink much from one level to the next (higher levels bring larger hordes).
  const floorSpawns = Math.max(densityFloor(n) * lenM, prevSpawns);
  while (campaignLevel(id, "v3", 100, qMin).horde!.length < floorSpawns && qMin < 3000) qMin += 10;
  const cap = Math.min(6 * lenM, prevSpawns ? prevSpawns * 1.3 + 20 : Infinity);
  let qMax = qMin;
  while (qMax < 4000 && campaignLevel(id, "v3", 100, qMax + 10).horde!.length <= cap) qMax += 10;
  let hp = hpCurve(n);
  let q = largest(qMin, qMax, (v) => ok(hp, v));
  const bossId = CAMPAIGN[id]![6];
  if (q < 0 && bossId) {
    // Boss levels: the boss must fall inside the final window. Lower the boss's HP (steps of 5%) before the horde's.
    const b = largest(4, Math.floor(hp / 5), (v) => { boss = v * 5; return ok(hp, qMin); });
    boss = b >= 0 ? b * 5 : undefined;
    if (b >= 0) q = largest(qMin, qMax, (v) => ok(hp, v));
  }
  if (q < 0) {
    // Constraints bind below the density floor at curve HP: lower HP (not below 60%), then quantity.
    const h = largest(60, hp, (v) => ok(v, qMin));
    if (h >= 0) { hp = h; q = qMin; } else { hp = 60; q = Math.max(20, largest(20, qMin, (v) => ok(60, v))); }
  }
  else {
    // ADR-0008: zombies walk their own lanes, so the density cap usually binds before the target is met.
    // Toughen the horde (HP up to 1000%) as far as the survivor target still holds.
    // HP stays on the curve (ADR-0010): the horde size carries the difficulty, so higher levels bring bigger hordes.
  }
  q = Math.floor(q / 5) * 5;
  hp = Math.floor(hp / 5) * 5;
  out[id] = boss !== undefined ? { hp, q, boss } : { hp, q };
  const r = play(hp, q);
  const spawns = campaignLevel(id, "v3", hp, q, boss ?? hp).horde!.length;
  prevSpawns = spawns;
  rows.push(`${id} ${w.id} hp ${hp}%${boss !== undefined ? ` boss ${boss}%` : ""} q ${q}% (floor ${qMin}) spawns ${spawns} (${(spawns / lenM).toFixed(2)}/m) target ${want}/${ideal} got ${r.outcome} ${r.survivors} kills ${r.kills}`);
  console.log(rows.at(-1));
}
writeFileSync(
  "packages/sim/src/balance-v3.ts",
  `/** Generated by scripts/tune-balance-v3.ts (ADR-0006). Per level: enemy/boss HP percent and horde quantity percent. */\nexport const BALANCE_V3: Record<string, { hp: number; q: number; boss?: number }> = ${JSON.stringify(out, null, 1)};\n`,
);
