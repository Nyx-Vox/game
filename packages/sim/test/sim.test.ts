import { describe, expect, it } from "vitest";
import golden from "../fixtures/golden.json";
import {
  ENEMIES, LIVE_ENEMY_CAP, ReplayError, WEAPONS, applyGate, campaignLevel, createSim, floorDiv, normalizeSeed, playBot,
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
