# Quality milestone evidence (14 Dec 2026, vertical slice L12)

Captured in the cloud container: headless Chrome with SwiftShader (software rendering, no GPU), 430x932 phone viewport unless noted. Frame rates here are not representative; draw calls, triangles, memory and load times are.

| File | Shows |
|---|---|
| `steer-left-right.png` | Same level, seed and tick (560), steering hard left vs hard right: the horde ahead keeps its own lanes. Sim test GD-T07 checks it numerically (mean x of zombies more than 6 m ahead moves < 40 cm while the squad moves > 6 m). |
| `before-after-lighting.png` | Left: previous build (ACES, contrast 1.25, dark characters). Right: daylight grade, licensed street, High tier. |
| `l12-high-and-ultra.png` | L12 on High (left) and an Ultra close camera (right, hi builds near the squad, SSAO). |
| `shooting-effects-closeup.png` | Short warm tracer streaks, star muzzle flash at the rifle tip, blood puffs on hits; no glow layer. |
| `camera-framings.png` | Old camera (left), chosen framing (middle: y 15 m, 50° FOV), wider option (right). |
| `asset-audit.md`, `asset-audit-table.md` | Asset quality audit. The comparison sheet crops raw Mixamo textures, so it stays out of this public repo: `art/evidence/asset-audit-sheet.png` in D:\game and in the project files. |

## Performance: STRESS, 24 soldiers + 121 zombies + boss, god mode
| Tier | Draw calls | Triangles submitted* | JS heap | Character load | Environment load |
|---|---|---|---|---|---|
| Low | 82 | 1.08 M | 119 MB | 0.5 s | 0.4 s |
| Medium | 108 | 1.08 M | 120 MB | 0.5 s | 0.3 s |
| High | 192 | 3.29 M | 244 MB | 1.5 s | 2.3 s |
| Ultra | 299 | 4.28 M | 368 MB | 4.4 s | 2.5 s |

*All thin instances, before frustum culling (an upper bound). Ultra draw calls include the 4K shadow pass and SSAO.

The desktop target (60 FPS at High) can only be measured on a real GPU. On Simba's PC: open `http://localhost:5173/?auto&mode=STRESS&tier=high&squad=24&god&stats&bench=20`, or use the in-game Trace button after 20 s, and send the downloaded JSON.

## Regression checks
- `pnpm test`: 20/20 (GD-T01..T07). Golden fixtures regenerated for SIM 0.4.0.
- Replay parity in the production build: 61/61, 0 page errors; hidden tab 0 extra ticks; context loss pause and restore; 10 dispose cycles +3.6% heap.
- `pnpm bench:validator`: stress 144 ms p95 (budget 150 ms); real levels <= 35 ms.
- `pnpm balance:report`: free path 30/30, W15 30/30, one weapon behind 25/30, W01 only 5/30, poor gates 1/30.
- Dev build (`pnpm --filter @breakline/spike dev`) and production build (`vite build`, 7.8 MB JS / 1.7 MB gzip) both run.
