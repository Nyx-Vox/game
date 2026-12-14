# 10 — Performance, Testing and Quality Assurance

**BREAKLINE · v0.1.0 · Proposed**  
Performance and acceptance owner. These are measurable targets, not achieved results. Evidence must identify build, release, hardware, OS/browser version, network, graphics tier and test date. 02/03 rules, 05 asset budgets, 07/08 protocol and 09 security are dependencies.

> **ADR-0010 amendment (14 Dec 2026, founder directive).** New acceptance tests GD-T08 (frontline 1-14, ADR-0010). Validator budget still 150 ms p95: stress 127 ms, L30 132 ms. Visual acceptance needs a recording and close-ups judged against the founder's reference pack, plus a 24 soldiers + 120 zombies + boss trace on real hardware.

## 1. Compatibility and device matrix

Baseline modern WebGL2-capable mobile/desktop browsers; WebGPU experimental until per-browser/device proof. Do not assume WebGL2 exists merely because device is recent. Probe initialization and graphics capabilities, shader compilation, texture compression, audio gesture, storage availability. Unsupported devices receive graceful message, no paid checkout. Select current stable and prior supported major browser versions at test time rather than stale version claims. Physical devices required for thermal/memory/graphics acceptance; emulator useful only for viewport/input coverage.

| Device class | Representative hardware target (actual units TBD) | Browser | Tier / acceptance |
|---|---|---|---|
| Low Android | 3–4 GB RAM, older entry/mid mobile GPU | Chrome Android | Low, ≥30 FPS median; memory/thermal |
| Mid Android | 6 GB RAM, recent mainstream device | Chrome Android, Samsung Internet if supported | Medium, ≥30 FPS median |
| Modern Android | 8 GB RAM, current mainstream flagship | Chrome Android | High, target 60 FPS |
| Older supported iPhone | iPhone 11/SE-class where OS/browser supported | Safari, Chrome iOS | Low/medium, ≥30 FPS median |
| Modern iPhone | iPhone 14-class or newer | Safari, Chrome iOS | High target 60 FPS, Apple Pay eligible-device test |
| Tablet | Android or iPad | Chrome/Safari | Portrait, landscape inset, touch |
| Windows laptop | Integrated GPU, 8 GB RAM | Edge/Chrome, Firefox | Medium, ≥30 FPS median |
| Mac | Apple silicon | Safari/Chrome | High target 60 FPS |

Use at least one physical low Android, one mid Android, one older supported iPhone, one modern iPhone and integrated-GPU desktop for release gate; acquire/borrow with founder approval. Record unavailable devices as coverage gaps, not passes. Add compatibility browser only after explicit testing. Full desktop keyboard path and iOS PWA install/return behavior tested separately. No guaranteed support for all devices.

## 2. Performance budgets

Measure cold load with empty HTTP/SW cache, warm with versioned assets. Sim/render budgets on worst stress scene and actual mission. Network test profiles: reference mobile 10 Mbps download, 2 Mbps upload, 100 ms RTT; constrained 2 Mbps/0.5 Mbps, 200 ms RTT; normal Wi-Fi; offline transitions. Sim may continue locally during network loss if valid ticket. CDN data total counts compressed transfers. Report p50/p75/p95 and sample counts (≥20 cold/warm runs per primary device at beta when practical; physical evidence minimum 5 repeated per device and disclose smaller sample). Measure actual device clocks, not just synthetic Lighthouse score.

| Metric | Initial target / limit |
|---|---|
| Public landing compressed JS+CSS | ≤300 KiB excluding optional media; game engine lazy-loaded |
| First playable required compressed transfer | ≤8 MiB total incl game JS, low L01 assets; strive ≤5 MiB |
| Additional world on-demand | ≤12 MiB compressed low assets/world; high assets optional |
| Warm level transition | p75 ≤3s (cached required assets) |
| Cold L01 first control | p75 ≤12s on 10 Mbps reference mid-tier; constrained ≤40s target; show progress |
| Initial package cache | ≤80 MiB per user device default; evict optional old assets first |
| Frame time low/mid | p50 ≤33.3ms and p95 ≤50ms in 120-enemy stress; no sustained <24 FPS |
| High tier modern device | p50 ≤16.7ms, p95 ≤33.3ms, downgrade gracefully |
| Sim CPU on low tier | p95 ≤8ms/tick (separate from render) |
| Visible triangles/draw calls | Low ≤180k/120; high ≤450k/220 p95 (05) |
| Estimated JS heap | ≤160 MiB low tier target where measurable; track GPU estimates separately |
| Memory stability | After 10 run/reload cycles retained heap ≤15% above warmed baseline; no monotonic GPU leaks |
| Thermal soak | 30 min continuous play, no crash/OS termination, median FPS last 5 min ≥80% of first 5 min or controlled downgrade |
| API read latency | p95 ≤500ms server + network on reference region, exclude cold dependency separately report |
| Run start/submit | p95 ≤1s acknowledgement; immediate verifier CPU p95 ≤150ms or durable pending path |
| Pending settlement | p95 ≤60s, p99 ≤5min under target load; no loss of accepted replay |
| Payment reconciliation | p95 ≤60s after verifiable success while provider healthy; stale pending alert at 10 min |
| Crash-free sessions | ≥99% beta target; report sample/measurement limitations |

FPS median alone insufficient: report p95 frame time, long tasks, input response, draw calls, memory, context loss and power/thermal observations. Low graphics quality retains identical enemy/soldier count and collisions. If 120 cap cannot meet target, first optimize assets/animation/render; any global gameplay cap change requires founder-approved GDD update and rebalance, never per-device hidden cap.

## 3. Test layers and fixtures

- Pure unit: gate arithmetic, signed lane boundary, fixed step/remainder, movement clamp, HP, cooldown, radius/target tie, splash/pierce, boss thresholds/telegraph, escape, hazard once, loss-before-win, score/stars, PRNG vectors. Property tests population/HP nonnegative, cap, no duplicate IDs, deterministic state, legal target moves, bounded spawn debt. Fuzz malformed replay and content. Golden replay fixtures 30 levels plus losses, cap, pause, guest/challenge; exact browser/Node digest.
- Content tests: compile templates, validate references, geometry reachability, par, asset hashes/license, seed uniqueness where intended, all 30 free path wins and three-star feasibility; verify exact 15 W, 8 E, 5 B and 3 world definitions; challenge fixed W05. Stress 120 enemies+24 soldiers+boss, 240 debt bound, worst valid max ticks, burst effects. No missing art in release.
- Integration: real disposable PostgreSQL, migrations fresh/upgrade, account/guest claim, concurrent run settlement and caps, wallet spends, one reservation, duplicate callbacks, wrong amount/currency/environment, late success, refunds/chargebacks, outbox retry/lease, provider sandbox and mocked timeout. Verify durable result across process restarts. No production test accounts/data. Mock provider outage and DB failure.
- Browser end-to-end: Playwright or approved equivalent for Chromium/Firefox/WebKit plus physical Safari/Android touch. Guest start→win→claim→next level; sign-in existing; equip; coin unlock; checkout sandbox→pending→confirmed; failure/cancel; restore session; challenge rank; admin role. Browser automated WebKit is not proof on physical iOS. Accessibility automated + manual keyboard/screen-reader menus. Device quality tiers and PWA update. Test only sandbox until explicit live payment permission.
- Security: SEC-01–16 matrix from 09, negative auth every object endpoint, CSRF, XSS alias, rate/body limits, secret/lockfile scans, signature validation and raw body, immutable manifests, replay bot limitation, admin approvals. No high/critical issues release.
- Manual play: 10 new adult testers for onboarding, independent testers play all worlds, feedback on visual fidelity/satisfaction; balance benchmark on every level with reasonable free progression. Record actual inputs and observed failures; no fabricated pass counts. Moderate with consent; no pressure purchase tests.

## 4. Acceptance matrix (minimum)

| Test ID | Scenario | Expected evidence |
|---|---|---|
| QA-001 | L01 on physical low/mid | Video, timings, FPS/thermal, novice task completion |
| QA-002 | Same canonical replay on Node/browser and graphics tiers | Exact terminal state and digest across all 30 golden fixtures |
| QA-003 | Crowd saturation | 120 regular+24 squad+boss, no missing sim entities, frame profile |
| QA-004 | Gate boundary and removal | Exact N and loss semantics (02 fixtures) |
| QA-005 | All campaign levels free path | Verified wins, weapon purchase path based on earned coins, three-star trace |
| QA-006 | Hidden tab, phone call, context loss, resize | Pauses, no extra ticks, recover or explicit restart |
| QA-007 | Disconnect + reconnect before expiry | Accepted replay settled once; expired no reward |
| QA-008 | Guest claim race | Same guest cannot claim twice/across accounts; correct wallet |
| QA-009 | Coin purchases race | No negative wallet, one active entitlement, ledger consistent |
| QA-010 | Payment forged/duplicate/mismatch/late | 0 unauthorized grants; one valid grant; pending/late reconcile |
| QA-011 | Refund with independent grant | Paid revoked only; earned preserved; W01 fallback otherwise |
| QA-012 | Ranked challenge | Fixed loadout same across payers; best score and UTC tie rule |
| QA-013 | Private/API/admin auth | No cross-user leaks or unauthorized actions, audit trail |
| QA-014 | PWA update and release pin | In-flight old run valid; private API not cached; no forced reload |
| QA-015 | Restore drill | Disposable restore, ledger/provider compare, measured RPO/RTO |
| QA-016 | Cost/load | 10 concurrent active clients plus bursts; CPU, DB, costs measured |
| QA-017 | Asset license and UI | Complete manifest, no unlicensed/placeholder, screenshots, contrast |
| QA-018 | Provider/DB outage | Kill switch stops new sales/runs, pending reconcile survives restart |
| QA-019 | Privacy/eligibility | Adult gate, disabled markets, export/delete dry run, no sensitive logs |
| QA-020 | Real eligible Apple Pay test | Separate founder permission, provider approval, receipt/entitlement and refund if authorized |

## 5. Load and cost test design

10 concurrent continuous player slots = 7200 gameplay hours/30-day month. Assuming 2.5 min per run incl menu, ~172,800 starts and submits/month each (345,600 combined), before reads/polls/abandon. At 150ms CPU per replay ≈7.2 CPU-hours/month for 172,800 replays (exclude framework, DB, failed requests). 10 slots can keep DB awake even though graphics local; do not assume scale-to-zero. Test using synthetic legal replays on isolated environment with simulated wall time via controlled test clock, never bypass production checks. Soak 10 concurrent for ≥2h, 50 burst for 15min, then 100/500 logical clients if approved budget and measured need. Include login/catalog reads, periodic status, maximum replay size and duplicate events, no actual card charges. Record throughput, p95/p99, DB connection/compute, queue backlog, error rate, function CPU/memory and estimated spend. Target <1% unexpected request errors and zero incorrect grants. Test rate limiting from realistic independent actors; prevent load generator cost surprises. Simulate provider timeouts and retry backoff. Stop if costs/latency exceed approved caps. Model R2 requests/storage/cache hits separately; no egress fee does not mean free operations. See 11 cost worksheet.

## 6. Release gate and defect workflow

CI on every PR: typecheck, lint, unit/replay/content, dependency/license/secret scans, integration on isolated DB, critical e2e; full matrix before milestone. Test artifacts raw logs + summary, exact commit and release hash. Defect severity S0 security/payment/data integrity, S1 core unusable/free path impossible/crash, S2 degraded feature, S3 polish. S0/S1 and high/critical security block release. S2 exception requires founder explicit acceptance and mitigation, date/owner; no waived payment integrity. No passing by test count alone; explain failed/skipped tests and environment. QA signoff includes reviewer verdict GO/CONDITIONAL GO/HOLD/NO-GO; founder approves release. QA report template: build, scope, environment, IDs expected/actual, links/artifacts, limitations, open defects, cost, rollback, recommendation. Post-launch smoke and regression after any balance or provider change. Do not report QA as completed until actually executed.
