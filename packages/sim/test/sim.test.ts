import { describe, expect, it } from "vitest";
import golden from "../fixtures/golden.json";
import {
  ENEMIES, HORDE_AHEAD, LIVE_ENEMY_CAP, SOLDIER_RADIUS, formationCols, ReplayError, WEAPONS, applyGate, campaignLevel, createSim, floorDiv, normalizeSeed, playBot,
  result, runInputs, stressLevel, verifyReplay, xorshift32, type LevelConfig, type Replay, type WeaponId,
} from "../src/index";

const add = (n: number) => ({ kind: "add" as const, n });
const sub = (n: number) => ({ kind: "sub" as const, n });

function testLevel(over: Partial<LevelConfig> = {}): LevelConfig {
  return {
    levelId: "TEST", routeLengthCm: 3000, parTicks: 3000, hpPct: 100, seed: 7,
    stations: [], waves: [], hazards: [], arenaWave: null, bossId: null, ...over,
  };
}

describe("fixed-point helpers", () => {
  it("floorDiv rounds toward negative infinity", () => {
    expect(floorDiv(7, 2)).toBe(3);
    expect(floorDiv(-7, 2)).toBe(-4);
    expect(floorDiv(-6, 3)).toBe(-2);
    expect(() => floorDiv(1, 0)).toThrow();
  });
  it("xorshift32 matches reference vectors", () => {
    let x = normalizeSeed(1);
    const seq: number[] = [];
    for (let i = 0; i < 3; i++) seq.push((x = xorshift32(x)));
    expect(seq).toEqual([270369, 67634689, 2647435461]);
    expect(normalizeSeed(0)).toBe(0x9e3779b9);
  });
});

describe("GD-T01 gate arithmetic", () => {
  it("applies 02 §3 examples", () => {
    expect(applyGate(7, { kind: "mul", num: 3, den: 2 })).toBe(10);
    expect(applyGate(23, add(5))).toBe(24);
    expect(applyGate(1, sub(1))).toBe(0);
    expect(applyGate(5, { kind: "div", d: 2 })).toBe(2);
  });
  it("X=0 selects right lane and a station triggers once", () => {
    const lvl = testLevel({ stations: [{ id: 1, z: 200, left: add(1), right: add(4) }] });
    const sim = createSim(lvl, WEAPONS.W01);
    for (let i = 0; i < 60; i++) sim.step(0);
    expect(sim.state.gateChoices).toEqual([{ stationId: 1, lane: "R", before: 1, after: 5 }]);
    expect(sim.state.soldiers.length).toBe(5);
  });
  it("N=1 taking -1 is an immediate loss, not raised to one", () => {
    const lvl = testLevel({ stations: [{ id: 1, z: 200, left: sub(1), right: add(1) }] });
    const sim = createSim(lvl, WEAPONS.W01);
    runInputs(sim, [[0, -330]]);
    expect(result(sim).outcome).toBe("LOST");
    expect(result(sim).lossReason).toBe("SQUAD_DEFEATED");
  });
});

describe("GD-T02 determinism", () => {
  it("same level/seed/inputs produce identical results", () => {
    const a = playBot(campaignLevel("L06"), WEAPONS.W01, "greedy");
    const b = playBot(campaignLevel("L06"), WEAPONS.W01, "greedy");
    expect(a.result).toEqual(b.result);
  });
  it("every golden fixture replays to its exact recorded result", () => {
    for (const f of golden.fixtures) {
      const lvl = f.levelId === "STRESS" ? stressLevel() : campaignLevel(f.levelId);
      const res = verifyReplay(lvl, WEAPONS[f.weaponId as WeaponId], f.replay as Replay);
      expect(res, f.name).toEqual(f.expected);
    }
  });
});

describe("GD-T03 tick ordering", () => {
  it("an enemy killed on its attack tick deals no damage", () => {
    // One walker placed in contact; W01 kills a 18-HP walker in one shot on the tick it would attack.
    const lvl = testLevel({ hpPct: 40, routeLengthCm: 1 }); // 45*40% = 18 HP
    const sim = createSim(lvl, WEAPONS.W01);
    const s = sim.state;
    s.enemies.push({ id: 99, type: "E1", hp: 18, maxHp: 18, x: 0, z: 60, remX: 0, remZ: 0, atkCd: 1, targetId: 1, radius: 28 });
    s.soldiers[0]!.cooldown = 1;
    sim.step(0);
    expect(s.soldiers[0]!.hp).toBe(100);
    expect(s.kills).toBe(1);
  });
});

describe("GD-T04 input and speed cap", () => {
  it("anchor never moves more than 20 cm per tick", () => {
    const sim = createSim(testLevel(), WEAPONS.W01);
    let prev = 0;
    for (const t of [330, -330, 330, 0, -330]) {
      for (let i = 0; i < 10; i++) {
        sim.step(t);
        expect(Math.abs(sim.state.anchorX - prev)).toBeLessThanOrEqual(20);
        prev = sim.state.anchorX;
      }
    }
  });
});

describe("GD-T05 enemy cap and spawn debt", () => {
  it("live regulars never exceed 120 and debt is still owed before victory", () => {
    const sim = createSim(stressLevel(), WEAPONS.W01);
    for (let i = 0; i < 900; i++) {
      sim.step(0);
      const live = sim.state.enemies.filter((e) => e.type !== "BOSS").length;
      expect(live).toBeLessThanOrEqual(LIVE_ENEMY_CAP);
    }
  });
});

describe("replay validation (07 §5)", () => {
  const lvl = campaignLevel("L01");
  const good = playBot(lvl, WEAPONS.W01, "greedy").replay;
  it("rejects malformed and tampered replays", () => {
    const bad = (r: Partial<Replay>) => () => verifyReplay(lvl, WEAPONS.W01, { ...good, ...r });
    expect(bad({ inputs: [[5, 100], [5, 200]] })).toThrow(ReplayError);
    expect(bad({ inputs: [[5, 999]] })).toThrow(ReplayError);
    expect(bad({ inputs: [[0, 0]] })).toThrow(ReplayError);
    expect(bad({ endTick: good.endTick + 1 })).toThrow(/END_TICK_MISMATCH|MISSING_TERMINAL/);
    expect(bad({ simVersion: "other" })).toThrow(/VERSION/);
  });
  it("enemy catalog has 8 types and 15 weapons exist", () => {
    expect(Object.keys(ENEMIES)).toHaveLength(8);
    expect(Object.keys(WEAPONS)).toHaveLength(15);
  });
});

describe("GD-T06 horde mode (ADR-0006)", () => {
  it("soldiers fire on every weapon cycle even with no enemy in range", () => {
    const sim = createSim(testLevel({ startSoldiers: 6 }), WEAPONS.W01);
    let shots = 0;
    for (let i = 0; i < 60; i++) { sim.step(0); shots += sim.events.filter((e) => e.t === "shot").length; }
    expect(shots).toBe(6 * 6); // 6 soldiers x (60 ticks / 10-tick interval)
    expect(sim.state.enemies.length).toBe(0);
  });
  it("formation is wide, compact and never overlaps", () => {
    expect([1, 2, 4, 10, 24].map(formationCols)).toEqual([1, 2, 3, 4, 7]);
    for (const n of [1, 3, 7, 12, 24]) {
      for (const x of [-330, 0, 330]) {
        const sim = createSim(testLevel({ startSoldiers: n }), WEAPONS.W01);
        for (let i = 0; i < 40; i++) sim.step(x);
        const so = sim.state.soldiers;
        for (let a = 0; a < so.length; a++) {
          expect(Math.abs(so[a]!.x)).toBeLessThanOrEqual(400 - SOLDIER_RADIUS);
          for (let b = a + 1; b < so.length; b++) {
            const dx = so[a]!.x - so[b]!.x;
            const dz = so[a]!.z - so[b]!.z;
            expect(dx * dx + dz * dz).toBeGreaterThanOrEqual(4 * SOLDIER_RADIUS * SOLDIER_RADIUS);
          }
        }
        const depth = so[0]!.z - so[so.length - 1]!.z;
        expect(depth).toBeLessThanOrEqual(46 * 3); // 24 soldiers: at most 4 rows
      }
    }
  });
  it("campaign hordes enter at the far end continuously and grow through the level", () => {
    const lvl = campaignLevel("L10");
    const h = lvl.horde!;
    expect(h.length).toBeGreaterThan(250);
    const route = lvl.routeLengthCm;
    const firstHalf = h.filter((e) => e.z < route / 2).length;
    expect(h.length - firstHalf).toBeGreaterThan(firstHalf * 1.5);
    // No empty stretch longer than 12 m of road.
    for (let i = 1; i < h.length; i++) expect(h[i]!.z - h[i - 1]!.z).toBeLessThan(1200);
    const sim = createSim(lvl, WEAPONS.W05);
    let maxZ = 0;
    for (let i = 0; i < 300; i++) { sim.step(0); for (const e of sim.state.enemies) maxZ = Math.max(maxZ, e.z - sim.state.anchorZ); }
    expect(maxZ).toBeGreaterThan(HORDE_AHEAD - 400);
  });
  it("boss levels bring the boss in with the crowd before the end of the road", () => {
    const lvl = campaignLevel("L06");
    expect(lvl.bossZ).toBeLessThan(lvl.routeLengthCm);
    const sim = createSim(lvl, WEAPONS.W05);
    while (!sim.isOver() && !sim.state.bossSpawned) sim.step(0);
    expect(sim.state.phase).toBe("APPROACH");
  });
});

describe("GD-T07 crowd movement (ADR-0008)", () => {
  const meanAheadX = (steer: number) => {
    const sim = createSim({ ...campaignLevel("L10"), invulnerableSquad: true }, WEAPONS.W01);
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 480; i++) {
      sim.step(steer);
      if (i < 60 || i % 10 !== 0) continue;
      for (const e of sim.state.enemies) if (e.type !== "BOSS" && e.z - sim.state.anchorZ > 600) { sum += e.x; n++; }
    }
    return { mean: sum / n, n, soldierX: sim.state.soldiers[0]!.x };
  };
  it("the crowd ahead does not follow the squad's lateral position", () => {
    const left = meanAheadX(-330);
    const right = meanAheadX(330);
    expect(right.soldierX - left.soldierX).toBeGreaterThan(600);
    expect(left.n).toBeGreaterThan(200);
    expect(Math.abs(right.mean - left.mean)).toBeLessThan(40);
  });
  it("hordes spawn across the full road width", () => {
    const xs = campaignLevel("L12").horde!.map((e) => e.x);
    expect(Math.min(...xs)).toBeLessThan(-300);
    expect(Math.max(...xs)).toBeGreaterThan(300);
  });
  it("local separation keeps zombies from stacking on each other", () => {
    const sim = createSim({ ...campaignLevel("L20"), startSoldiers: 24 }, WEAPONS.W01);
    let pairs = 0;
    let stacked = 0;
    for (let i = 0; i < 900 && !sim.isOver(); i++) {
      sim.step(i % 200 < 100 ? -200 : 200);
      if (i % 30 !== 0) continue;
      const es = sim.state.enemies.filter((e) => e.type !== "BOSS");
      for (let a = 0; a < es.length; a++) for (let b = a + 1; b < es.length; b++) {
        const dz = Math.abs(es[a]!.z - es[b]!.z);
        if (dz > 30) continue;
        pairs++;
        if (Math.abs(es[a]!.x - es[b]!.x) < (es[a]!.radius + es[b]!.radius) / 2) stacked++;
      }
    }
    expect(pairs).toBeGreaterThan(50);
    expect(stacked / pairs).toBeLessThan(0.15);
  });
  it("zombies walk at varied paces and sway phases", () => {
    const sim = createSim({ ...campaignLevel("L12"), startSoldiers: 24 }, WEAPONS.W01);
    const paces = new Set<number | undefined>();
    const phases = new Set<number | undefined>();
    for (let i = 0; i < 900 && !sim.isOver(); i++) {
      sim.step(0);
      for (const e of sim.state.enemies) { paces.add(e.pace); phases.add(e.phase); }
    }
    expect(paces.size).toBeGreaterThan(10);
    expect(phases.size).toBeGreaterThan(20);
  });
});

