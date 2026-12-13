# BREAKLINE — WP-001 local feasibility spike (G1)

Local-only prototype for the BREAKLINE planning pack (`docs/planning/`). It proves the
deterministic 30 Hz simulation, browser/Node replay parity, and a crowd renderer that keeps
120 enemies + 24 soldiers + a boss to a handful of draw calls. All art is generated
placeholder geometry. There are no accounts, servers, payments or deployments here.

Results so far: [`docs/evidence/G1-report.md`](docs/evidence/G1-report.md).

## Requirements

- Node.js 22 LTS or newer (https://nodejs.org)
- pnpm via Corepack: `corepack enable` (once, in an admin terminal on Windows)
- A browser with WebGL2 (current Chrome, Edge, Safari, Firefox)

## Run it

```sh
pnpm install
pnpm dev            # opens http://localhost:5173 and prints a Network URL
```

Pick a mode (L01, L06 boss, L30, or Stress), a quality tier, then Play.
Drag left/right anywhere on the game view, or use A/D or the arrow keys. The squad fires automatically.
The HUD shows FPS, p50/p95 frame time, sim cost per tick, draw calls and triangles.

### Test on a phone (same Wi-Fi)

1. Run `pnpm dev` on the computer. Vite prints a `Network:` URL such as `http://192.168.1.20:5173`.
2. Open that URL on the phone. On Windows, allow Node.js through the firewall on private networks if asked.
3. Choose **Stress** and **Low**, press Play, let it run about 60 seconds, then press **II** (pause) and **Download trace**.
4. Repeat with **L06** on **Low** and **Medium**. Send the downloaded JSON files back; they hold device, GPU, frame times and draw calls.

Nothing is uploaded anywhere; the dev server only listens on your local network while it runs.

## Commands

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests + all 61 golden replay fixtures |
| `pnpm typecheck` | Strict TypeScript for sim and app |
| `pnpm lint` | ESLint, including sim determinism rules (no floats, no `Math.random`, no clock) |
| `pnpm bench:validator` | Server-style replay validation CPU, worst case vs the 150 ms budget |
| `pnpm fixtures:update` | Regenerate golden fixtures after an intentional sim change |
| `pnpm build` then `pnpm --filter @breakline/spike preview` | Production build served on :4173 |
| `pnpm parity` | With preview running: headless Chrome parity, lifecycle and disposal checks (`CHROME_PATH` to set the browser) |

## Layout

```
packages/sim/        pure deterministic simulation (no DOM, engine, clock or randomness)
  src/sim.ts         tick loop in 02 §5 order: input, gates/hazards, spawns, enemies, shots, attacks, cleanup, end
  src/content.ts     03 tables compiled to explicit L01–L30 configs, plus the stress scene
  src/replay.ts      replay format, validation and verifier (07 §5)
  src/bots.ts        scripted players used for fixtures and balance traces
  fixtures/          golden replays + expected results
apps/spike/          Vite + Babylon.js 9 renderer, input, HUD, lifecycle, trace export
docs/adr/            decisions taken in the spike
docs/evidence/       G1 report
evidence/            raw outputs from the last evidence run
```
