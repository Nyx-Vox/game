# G1 evidence report — WP-001 local feasibility spike

Date: 13 Dec 2026 · Branch: `feat/g1-spike` · Sim version `0.1.0-spike` · Babylon.js 9.39.0
Environment: cloud workspace, 4 vCPU, **no GPU**, Node 22.23.5, headless Chrome 158 with SwiftShader (CPU rendering).

**Recommendation: PARTIAL.** Determinism, replay verification, lifecycle and the crowd-rendering approach are proven.
The G1 performance claim stays on **HOLD** until traces from physical phones arrive (10 §1). No other blocker found.

## What passed

| Check | Result | Evidence |
|---|---|---|
| Unit tests (GD-T01 to T05, replay validation, PRNG vectors) | 12/12 pass | `pnpm test` |
| Golden replays: all 30 levels x greedy/poor bot + 5,400-tick stress | 61 fixtures, exact results reproduced | `packages/sim/fixtures/golden.json` |
| Browser vs Node parity (QA-002) | **61/61 identical** (outcome, ticks, kills, score, stars, digest) | `evidence/browser/browser-evidence.json` |
| Sim determinism guard | ESLint bans floats, `/`, `Math.random`, clocks in the sim | `eslint.config.js`, ADR-0002 |
| Hidden tab pause (GD-T04) | Paused; 0 extra ticks over 2 s hidden | browser evidence `hiddenTab` |
| WebGL context loss | Pauses, restores, waits for explicit Resume | browser evidence `contextLoss` |
| 10 create/run/dispose cycles | JS heap +3.3% vs warmed baseline (target <= 15%) | browser evidence `disposal` |
| Enemy cap / spawn debt (GD-T05) | Never above 120 live regulars | unit test |
| Bundle size | ~7.3 MB raw / **~1.6 MB gzip** JS (budget 8 MiB) | `pnpm build` |

## Rendering (not device evidence)

Measured on CPU-only SwiftShader, so absolute FPS means little; draw calls and triangles carry over to real GPUs.

| Scene (low tier) | Draw calls | Visible tris | Frame p50 / p95 | Sim per tick p95 |
|---|---:|---:|---|---:|
| L01 | 23 | ~6k | 16.7 / 16.8 ms (vsync cap) | 0.2 ms |
| L06 boss level | 22 | ~6k | 16.7 / 16.9 ms | 0.1 ms |
| Stress: 24 squad + 120 regulars + boss | **17** | ~56k | 21.3 / 27.0 ms | 0.4 ms |

Budgets (05/10): low tier <= 120 draw calls and <= 180k triangles; sim <= 8 ms/tick. The crowd costs one draw call per character type via baked vertex animation + thin instances (ADR-0003). Placeholder characters are ~300 triangles; real low-LOD art targets 650, which would put the stress scene near ~100k, still inside budget.

## Server replay validation CPU (07 §5: p95 <= 150 ms)

Bundled Node build, 30 runs each, this container (noisy shared CPU, runs varied ±20%):

| Replay | Ticks | p95 |
|---|---:|---:|
| Synthetic worst case (120 enemies + boss + 24 soldiers for all 5,400 ticks, W05 pierce) | 5,400 | **196–260 ms (over budget)** |
| L30 greedy (real content) | 3,159 | 9–10 ms |
| L06 greedy | 2,149 | 2–4 ms |

Real campaign content is ~15x under budget. Only the synthetic worst case exceeds it, because targeting is a 24 x 120 scan every tick.
Options for G5: index enemies by Z bands to cut the scan, or use 07's durable pending-validation path for long runs. Either is cheap to do; neither blocks G2.

**Cost (doc 11 worksheet, 10 concurrent players, ~172,800 replays/month):** at the measured ~10 ms real-content p95 that is ~0.5 CPU-hours/month; even at the worst case it is ~12.5 CPU-hours. Replay CPU is not a cost driver. Database active time will dominate, as doc 11 suspected.

## Balance findings from scripted bots (input for G2/G4)

- A greedy gate-picking bot with **only the free W01** wins **all 30 levels with 3 stars**, ending most with 22–24 soldiers.
- A "poor" bot that always takes the weaker non-fatal gate loses 13 of 30 levels, mostly from L19 onward.
- Enemies spawn 18 m ahead and W01 reaches 20 m, so most enemies die before contact. Difficulty currently comes almost entirely from gate choices, not combat or weapons. Weapon purchases would add little.
- Bosses with fixed HP fall quickly to a full 24-soldier squad (B5 ~6 s); this matches G0 review item #7.

## Not done / gaps

- **Physical devices:** none tested (no GPU here). Needed: one low Android, one mid Android, an older and a newer iPhone, integrated-GPU laptop (10 §1). README explains how to collect traces over Wi-Fi.
- Thermal soak (30 min) and cold-load timings need real devices and network profiles.
- WebGPU: option is wired (falls back to WebGL2) but untested here.
- Audio, real art, HUD polish, tutorial: G3 scope.

## Decisions taken in the spike (founder to confirm)

- ADR-0001 contact push rule · ADR-0002 integer math and floor · ADR-0003 VAT crowd rendering · ADR-0004 Vite for the spike.
- Boss B5 "opposite-half" pattern interpreted as the half containing the anchor (03 wording ambiguous).

## How to reproduce

```sh
pnpm install && pnpm test && pnpm lint && pnpm typecheck
pnpm bench:validator
pnpm build && pnpm --filter @breakline/spike preview &   # then:
CHROME_PATH=/path/to/chrome pnpm parity
```
