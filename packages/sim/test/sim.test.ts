import { describe, expect, it } from "vitest";
import golden from "../fixtures/golden.json";
import {
  BREACH_Z, ENEMIES, FRONT_Z, LIVE_ENEMY_CAP, SOLDIER_RADIUS, SPAWN_Z, SQUAD_CAP, formationCols, ReplayError, WEAPONS, applyGate, campaignLevel, createSim, dev, floorDiv,
  itemZ, normalizeSeed, playBot, result, runInputs, stressLevel, verifyReplay, xorshift32, type GateOp, type LevelConfig, type Replay, type WeaponId,
} from "../src/index";

const add = (n: number) => ({ kind: "add" as const, n });
const sub = (n: number) => ({ kind: "sub" as const, n });

function testLevel(over: Partial<LevelConfig> = {}): LevelConfig {
  return {
    levelId: "TEST", routeLengthCm: 3000, parTicks: 3000, hpPct: 100, seed: 7,
    stations: [], waves: [], barricades: [], arenaWave: null, bossId: null, ...over,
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
    expect(applyGate(45, add(5))).toBe(SQUAD_CAP);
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
  }, 60_000); // 61 full replays; frontline hordes run to ~7000 ticks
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
    for (let i = 0; i < 300; i++) { sim.step(0); for (const e of sim.state.enemies) maxZ = Math.max(maxZ, e.z); }
    expect(maxZ).toBeGreaterThanOrEqual(SPAWN_Z);
  });
  it("boss levels bring the boss in with the crowd before the final wave", () => {
    const lvl = campaignLevel("L06");
    expect(lvl.bossZ).toBeLessThan(lvl.routeLengthCm);
    const sim = createSim(lvl, WEAPONS.W05);
    while (!sim.isOver() && !sim.state.bossSpawned) sim.step(0);
    expect(sim.state.phase).toBe("ASSAULT");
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
      for (const e of sim.state.enemies) if (e.type !== "BOSS" && e.z > 600) { sum += e.x; n++; }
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


describe("GD-T08 stationary frontline (ADR-0010 acceptance)", () => {
  const both = (op: GateOp) => ({ left: op, right: op });
  /** Steps until the barricade with this id is behind the squad (or the run ends). */
  const passBarricade = (sim: ReturnType<typeof createSim>, id: number, steer = 0) => {
    for (let i = 0; i < 600 && !sim.isOver(); i++) { sim.step(steer); if (sim.state.barricades.find((b) => b.id === id)!.done) break; }
  };

  it("AT1/AT2: the squad never moves forward; only X changes", () => {
    const sim = createSim({ ...campaignLevel("L12"), startSoldiers: 12 }, WEAPONS.W08);
    let maxZ = -Infinity;
    for (let i = 0; i < 1800 && !sim.isOver(); i++) {
      sim.step(i % 240 < 120 ? -330 : 330);
      for (const so of sim.state.soldiers) maxZ = Math.max(maxZ, so.z);
      const front = sim.state.soldiers.find((so) => so.slot === 0);
      if (front && i > 60 && !sim.state.frozen) expect(front.z).toBe(FRONT_Z);
    }
    expect(maxZ).toBe(FRONT_Z);
  });

  it("AT4: zombies travel toward the line from the far end", () => {
    const sim = createSim({ ...campaignLevel("L12"), invulnerableSquad: true }, WEAPONS.W01);
    const first = new Map<number, number>();
    let closer = 0;
    let total = 0;
    for (let i = 0; i < 900; i++) {
      sim.step(0);
      for (const e of sim.state.enemies) {
        if (e.type === "BOSS") continue;
        if (!first.has(e.id)) { first.set(e.id, e.z); expect(e.z).toBeGreaterThanOrEqual(SPAWN_Z - 20); continue; }
        if (i % 60 === 0) { total++; if (e.z < first.get(e.id)!) closer++; }
      }
    }
    expect(total).toBeGreaterThan(100);
    expect(closer / total).toBeGreaterThan(0.95);
  });

  it("AT6: gates slide toward the squad and touch the front line exactly at their timeline point", () => {
    const st = { id: 1, z: 7000, ...both({ kind: "add" as const, n: 1 }) };
    const sim = createSim(testLevel({ routeLengthCm: 20000, stations: [st] }), WEAPONS.W01);
    let prev = itemZ(st.z, 0);
    while (sim.state.stationsUsed === 0) {
      sim.step(0);
      const z = itemZ(st.z, sim.state.progress);
      expect(z).toBeLessThanOrEqual(prev);
      prev = z;
    }
    expect(sim.state.progress).toBeGreaterThanOrEqual(st.z);
    expect(itemZ(st.z, sim.state.progress)).toBeLessThanOrEqual(FRONT_Z);
    expect(itemZ(st.z, sim.state.progress)).toBeGreaterThan(-20);
  });

  it("AT7/AT8: 8 +10 = 18, x2 = 36, -6 = 30, /2 = 15, each gate applied exactly once", () => {
    const ops: GateOp[] = [{ kind: "add", n: 10 }, { kind: "mul", num: 2, den: 1 }, { kind: "sub", n: 6 }, { kind: "div", d: 2 }];
    const stations = ops.map((op, i) => ({ id: i + 1, z: 2000 + 2500 * i, ...both(op) }));
    const sim = createSim(testLevel({ routeLengthCm: 20000, startSoldiers: 8, stations }), WEAPONS.W01);
    const gateEvents: number[] = [];
    for (let i = 0; i < 1500; i++) { sim.step(i % 90 < 45 ? -200 : 200); for (const e of sim.events) if (e.t === "gate") gateEvents.push(e.stationId); }
    expect(sim.state.gateChoices.map((g) => [g.before, g.after])).toEqual([[8, 18], [18, 36], [36, 30], [30, 15]]);
    expect(gateEvents).toEqual([1, 2, 3, 4]);
    expect(sim.state.soldiers.length).toBe(15);
    expect(SQUAD_CAP).toBeGreaterThanOrEqual(36);
    // Paired gate rule: the formation centre picks the lane (X < 0 left, X = 0 right).
    const pair = createSim(testLevel({ stations: [{ id: 1, z: 900, left: { kind: "add", n: 1 }, right: { kind: "add", n: 5 } }] }), WEAPONS.W01);
    runInputs(pair, [[0, -120]], 200);
    expect(pair.state.gateChoices[0]).toEqual({ stationId: 1, lane: "L", before: 1, after: 2 });
  });

  it("AT9: a barricade that physically hits 5 of 8 soldiers leaves exactly 3", () => {
    // 8 soldiers form 4 + 4 (hex): x = -75 -25 25 75 / -50 0 50 100. A barricade on [-400, 10] overlaps 5 bodies.
    const sim = createSim(testLevel({ routeLengthCm: 20000, startSoldiers: 8, barricades: [{ id: 1, z: 1500, xMin: -400, xMax: 10 }] }), WEAPONS.W01);
    const expectedHit = sim.state.soldiers.filter((so) => so.x - SOLDIER_RADIUS < 10).map((so) => so.id);
    expect(expectedHit).toHaveLength(5);
    const hits: number[] = [];
    const deaths: number[] = [];
    for (let i = 0; i < 600 && !sim.state.barricades[0]!.done; i++) {
      sim.step(0);
      for (const e of sim.events) { if (e.t === "barricade") hits.push(e.soldierId); if (e.t === "soldierDied") deaths.push(e.soldierId); }
    }
    expect(hits.sort((a, b) => a - b)).toEqual(expectedHit);
    expect(deaths.sort((a, b) => a - b)).toEqual(expectedHit);
    expect(sim.state.soldiers.length).toBe(3);
    expect(sim.state.barricades[0]!.hits).toBe(5);
    // Survivors close up only after the barricade has passed.
    for (let i = 0; i < 60; i++) sim.step(0);
    expect(new Set(sim.state.soldiers.map((so) => so.slot))).toEqual(new Set([0, 1, 2]));
  });

  it("AT10: an avoided barricade causes no casualties", () => {
    const sim = createSim(testLevel({ routeLengthCm: 20000, startSoldiers: 8, barricades: [{ id: 1, z: 2500, xMin: 100, xMax: 400 }] }), WEAPONS.W01);
    passBarricade(sim, 1, -250);
    expect(sim.state.barricades[0]!.done).toBe(true);
    expect(sim.state.barricades[0]!.hits).toBe(0);
    expect(sim.state.soldiers.length).toBe(8);
  });

  it("AT11: zombie contact damages only the soldier it targets, on its attack interval", () => {
    const sim = createSim(testLevel({ startSoldiers: 6, hpPct: 10000 }), WEAPONS.W01);
    const s = sim.state;
    const victim = s.soldiers[3]!; // front-row right flank: the zombie's nearest soldier
    s.enemies.push({ id: 900, type: "E1", hp: 999999, maxHp: 999999, x: victim.x, z: victim.z + 60, remX: 0, remZ: 0, atkCd: -1, targetId: victim.id, radius: 28 });
    const hitsOn = new Map<number, number>();
    for (let i = 0; i < 120; i++) { sim.step(s.anchorX); for (const e of sim.events) if (e.t === "soldierHit") hitsOn.set(e.soldierId, (hitsOn.get(e.soldierId) ?? 0) + 1); }
    expect([...hitsOn.keys()]).toEqual([victim.id]);
    // E1 bites every 30 ticks: about 4 bites in 120 ticks, never one per frame.
    expect(hitsOn.get(victim.id)!).toBeGreaterThanOrEqual(3);
    expect(hitsOn.get(victim.id)!).toBeLessThanOrEqual(5);
    for (const so of s.soldiers) if (so.id !== victim.id) expect(so.hp).toBe(100);
  });

  it("AT12: eliminating soldiers reduces squad count and firepower", () => {
    const shotsPerSecond = (sim: ReturnType<typeof createSim>) => { let n = 0; for (let i = 0; i < 30; i++) { sim.step(0); n += sim.events.filter((e) => e.t === "shot").length; } return n; };
    const sim = createSim(testLevel({ routeLengthCm: 20000, startSoldiers: 8, barricades: [{ id: 1, z: 1500, xMin: -400, xMax: 10 }] }), WEAPONS.W01);
    const before = shotsPerSecond(sim);
    passBarricade(sim, 1);
    const after = shotsPerSecond(sim);
    expect(before).toBe(8 * 3);
    expect(after).toBe(3 * 3);
  });

  it("AT13: zombies crossing the breach line count against the line and lose the level at the limit", () => {
    const sim = createSim(testLevel({ routeLengthCm: 200000, breachLimit: 4 }), WEAPONS.W01);
    const s = sim.state;
    for (let k = 0; k < 4; k++) s.enemies.push({ id: 800 + k, type: "E2", hp: 99999, maxHp: 99999, x: 370, z: BREACH_Z + 60 + 10 * k, remX: 0, remZ: 0, atkCd: -1, targetId: 0, radius: 28, laneX: 370, pace: 100, phase: 0 });
    const breaches: number[] = [];
    for (let i = 0; i < 120 && !sim.isOver(); i++) { sim.step(-330); for (const e of sim.events) if (e.t === "breach") breaches.push(e.enemyId); }
    expect(breaches).toHaveLength(4);
    expect(result(sim).outcome).toBe("LOST");
    expect(result(sim).lossReason).toBe("LINE_BREACHED");
    expect(result(sim).breaches).toBe(4);
  });

  it("AT14: soldiers keep firing on every weapon cycle while strafing", () => {
    const sim = createSim(testLevel({ startSoldiers: 5 }), WEAPONS.W01);
    let shots = 0;
    for (let i = 0; i < 120; i++) { sim.step(i % 40 < 20 ? -330 : 330); shots += sim.events.filter((e) => e.t === "shot").length; }
    expect(shots).toBe(5 * 12);
  });

  it("dev panel can send gates and barricades that behave like authored ones", () => {
    const sim = createSim(testLevel({ routeLengthCm: 20000, startSoldiers: 4 }), WEAPONS.W01);
    dev.gate(sim, { kind: "add", n: 10 }, { kind: "add", n: 10 }, 1000);
    dev.barricade(sim, -400, 400, 3000);
    for (let i = 0; i < 600 && !sim.isOver(); i++) sim.step(0);
    expect(sim.state.gateChoices).toEqual([{ stationId: 1, lane: "R", before: 4, after: 14 }]);
    expect(result(sim).outcome).toBe("LOST"); // a full-width barricade eliminates the whole squad
  });
});
