# Frontline evidence (ADR-0010, 14 Dec 2026)

Captured in the cloud container: headless Chrome with SwiftShader (software rendering, no GPU), 430x932 phone viewport. Frame times here are NOT representative of a phone or desktop GPU; draw calls, triangles, instances and memory are. Real-GPU traces are still needed from the founder's devices.

Build: branch `feat/g2-core` (commit in the git log entry that adds this file), SIM 0.5.0, balance v3 (frontline retune). Settings: L12, W08, High unless noted, fixed portrait camera (y 22 m, z -10 m, look 10 m, FOV 36).

| File | What it shows |
|---|---|
| `before-after-L12-high.png` | Same level, tier and viewport: the 14 Dec 01:00 runner build (left) vs the frontline build (right). |
| `closeups-squad-horde-boss.jpg` | Ultra, 2x pixel ratio: squad firing (standing fire pose, warm teardrop tracers, muzzle flash), the horde with red hit flash and gates, B2 boss arriving with its strike lane telegraph. |
| `perf-24s-120z-boss-summary.json` | 24 soldiers + 120 zombies + 1 boss on every tier (`/tools/perf2.mjs`). Raw per-frame traces are kept outside git (project files: `breakline/evidence-frontline/traces/`). |
| `validator-bench.txt` | Server replay validator, p95 per run (budget 150 ms). |
| `../balance-v3-tune.txt`, `../balance-v3-report.txt` | Frontline retune and bot report (free path 30/30). |

The 45 s gameplay recording (`frontline-L12-45s.mp4`, 30 fps, one sim tick per frame) is in project files (`breakline/evidence-frontline/`), not in git. Script: start L12 with 10 soldiers; a +10 / x2 gate pair (10 -> 20); strafe; a barricade spanning -420..-40 cm crosses the left of the squad (21 -> 12, the rest untouched); weave left/right while firing; B2 boss arrives and telegraphs strikes; a second gate pair.

## Draw calls and triangles (24 + 120 + boss)
| Tier | Draw calls | Triangles | Heap MB |
|---|---|---|---|
| Low | 85 | 390k | 131 |
| Medium | 112 | 390k | 128 |
| High | 196 | 693k | 252 |
| Ultra (desktop) | 305 | 1.61M | 363 |

## Known gaps against the 8/10 bar (honest)
- Characters are free Mixamo models with a procedural rifle; the left hand does not grip the rifle and rear-row rifles can clip through the row ahead at close range.
- Strafe clips are synthesised from the rifle run (legs turned 90 degrees); real in-place strafe clips would look better.
- Zombie animation variety is limited to the clips in the asset set; no dedicated hit-reaction clips (hit flash + knock-back only).
- The boss is large but not yet the screen-filling giant of the reference.
- Frame rates on real phones and the High/Ultra GPU cost are unmeasured.
