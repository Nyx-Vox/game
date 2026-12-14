# 07 — Technical Design Document (TDD)

**BREAKLINE · v0.1.0 · Proposed**  
Architecture owner. 02–04 define normative content; 08 persistence/API transaction semantics; 09 trust boundaries; 10 measurable budgets; 11 execution. This is a design, not implemented or benchmarked code.

> **ADR-0010 amendment (14 Dec 2026, founder directive).** SIM 0.5.0 (ADR-0010): timeline `progress`, physical item z, per-soldier slots frozen during barricade crossings, breach line at -400 cm, phases ASSAULT/FINAL/WON/LOST, loss reasons SQUAD_DEFEATED/LINE_BREACHED/FINAL_TIMEOUT/HARD_CAP. Replays and fixtures regenerated (61). Determinism and integer-only rules unchanged.

## 1. Architecture decisions

| ADR | Proposal | Rationale / gate |
|---|---|---|
| ADR-001 | Single-player local 3D simulation; server validates meaningful outcomes | Avoid cloud GPU and continuous networking; replay CPU must be measured |
| ADR-002 | Babylon.js, WebGL2 required, WebGPU opt-in after device proof | Native web TS engine, no reliance on universal WebGPU |
| ADR-003 | Next.js App Router, React menus, TypeScript strict, Node runtime for server | Familiar stack; pin supported versions after compatibility spike |
| ADR-004 | Shared deterministic pure TypeScript sim, 30 Hz | Browser/Node identical replay; rendering not game truth |
| ADR-005 | Neon PostgreSQL + Prisma, migrations in reviewed CI | Transactional inventory/ledger; bounded pooled runtime connections |
| ADR-006 | Vercel commercial plan for web/API; R2 + CDN asset delivery | Separate heavy assets from dynamic functions; verify cost at load |
| ADR-007 | Managed identity (Auth.js or approved managed provider; decide in spike) | Avoid custom password/crypto; session/guest migration tests mandatory |
| ADR-008 | Paystack hosted checkout candidate; test/live separated | Apple Pay supported conditionally; no PCI card handling by game |
| ADR-009 | Versioned JSON release manifests and replay pins | No silent live content mutation or nondeterministic validation |

No real-time multiplayer or WebSockets, cloud streaming, Unity runtime, custom ECS framework dependency, mandatory WebGPU, Redis or microservice fleet in MVP. Introduce components only from measurement. Use current supported Node LTS and stable package releases, lockfile and CI pinned; avoid pinning an unverified "latest" major. Babylon docs confirm WebGPU support and scene optimization; WebGPU and WebGL engines chosen before creating scene, fallback requires disposal/recreation.

## 2. Logical architecture

```
Browser (untrusted)
  React/DOM shell -- input + settings --> GameRuntime
       |                                 |-- Pure sim (shared)
       |                                 |-- Babylon renderer + pools + audio
       |                                 |-- Replay recorder / bounded retry buffer
       |                                 `-- CDN/R2 immutable assets
       v HTTPS, authenticated or short-lived guest session
Next.js API (trusted boundaries, no trust in client result)
  auth / catalog / session / run / economy / order / admin
       |-- pinned content registry + release flags
       |-- bounded replay validator (shared sim, Node)
       |-- transactional service layer --> Neon PostgreSQL
       |-- payment adapter <--> Paystack verify/checkout/webhooks
       `-- durable job/outbox + scheduled reconciler (if needed)
```

Browser receives public assets, public rule config and scoped tickets; all are inspectable. Backend holds identity, ownership, progression, pricing, transaction truth and release approval. Client simulation is a prediction, not authority for rewards. Server replay recomputes all results; it proves a legal input sequence, not that a human played. No claim of perfect anti-cheat. Use separate fixed-loadout challenge; detect suspicious patterns with review, not irreversible bans based only on heuristics.

## 3. Repository layout and dependency direction

```
apps/web/                 # Next.js routes, DOM UI, API handlers
  app/(public)/, app/(game)/, app/api/v1/, app/admin/
  src/game/               # client-only runtime, Babylon scene, controls
  src/features/           # menu, inventory, checkout, campaign, results
packages/sim/             # no DOM, engine, network, DB, time or secrets
  src/state, input, movement, gate, combat, spawn, boss, scoring, replay
packages/content/         # schema, immutable releases, generated fixtures
packages/contracts/       # runtime validation, DTOs, shared error codes
packages/server/          # server-only auth, runs, economy, payments, jobs
packages/db/              # Prisma schema, migrations, seed fixtures
packages/ui/              # shared accessible DOM components
assets/manifests/         # runtime hashes, license IDs (no huge binaries)
docs/                     # this pack + ADRs, acceptance and runbooks
scripts/                  # content compile, license audit, load tests
```

Use workspace package manager with frozen lockfile, no server-only package imports in client; ESLint boundary rules and build inspection. `sim` imports contracts/content types only; renderer observes sim events, no writes to sim state. Server service layer imports sim/content/db; routes parse input and authorize before services. UI does not perform DB access. Content schema validates exact bounds and references; compile table templates to immutable expanded JSON. Avoid giant React per-frame state updates: mutable runtime outside React, HUD updates at 5–10 Hz or state transition. Dynamic client-only import for Babylon on Play page, no SSR of canvas; menus remain lightweight. Use server rendering for public shell where beneficial.

## 4. Deterministic simulation contract

State uses integer cm, integer HP, ticks, ordered IDs, fixed seed, cooldowns and explicit remainder accumulators. JS integer safe range checked at build/test (no values exceeding safe integer); avoid float normalization, trig, Date, Math.random and renderer collision. Use unsigned 32-bit xorshift32 with nonzero seed (`x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0`), seed 0 substituted with documented constant 0x9E3779B9; modulo for authored pattern rotation, no monetized randomness. PRNG consumption pinned by wave generation. Canonical iteration ascending entity IDs and order in 02. Cooldowns decrement per tick, zero ready; reset to intervalTicks on shot. Spawn cooldown ID modulo interval. Canonical state serialization fixed field order/arrays, UTF-8, versioned schema; optional SHA-256 checkpoint digest every 300 active ticks and terminal digest. Digest helps debugging, not proof; server recomputes, never trusts client digest. Replay output includes final outcome, activeTicks, kills, escapes, gate choices, survivors, score, stars and objective counters. Unit fixtures cross runtime exact match. Golden fixtures versioned alongside sim changes.

Runtime time loop: accumulate `requestAnimationFrame` deltas only while running, execute fixed steps up to 5/frame, interpolate visuals; if sustained lag/backlog >250 ms pause with performance warning rather than skip ticks or advance state in background. On visibility pause clear accumulator, input neutral hold, no catch-up. Tick input target retains last sample, initial target 0. Engine init WebGPU only after feature probe + successful initialization, otherwise WebGL2; on context loss stop simulation and show recovery UI; recreate renderer from authoritative local snapshot while preserving run log if possible. Renderer owns meshes, textures, animation, audio and disposables; no wall-clock damage. Canvas resolution dynamic; profile heap/resource disposal at repeated runs. Sim and render can begin main thread; worker offload only after profiling and protocol validation. Avoid copying full state each frame; render events and snapshot views.

## 5. Run protocol and replay verification

1. `POST /api/v1/runs/start`: authorize account/guest, eligibility, level unlock, active entitlement or fixed challenge, release enabled. Client passes levelId, requested weaponId, mode and requestId only. Server pins `runId, ownerType, ownerId, releaseId, simVersion, levelRevision, contentHash, seed, weaponStatsSnapshotId, mode, challengeDay, issuedAt, expiresAt` (30 minutes), server-created ticket/session binding. Server stores authoritative record and returns public config/ticket; ticket scoped to run and owner. Only one outstanding ranked/reward run per owner; start retry idempotent; explicitly abandon old run before new, rate limit. Practice mode can use local cached release but no API rewards. Guest L01–L03 allowed based on verified guest progress, offline practice explicitly separate.
2. Client logs target changes as ordered pairs `[tick,targetCm]`, no more than one per tick, strictly increasing tick, first default zero at tick 0 unless first input changes. Hard 5400 ticks; JSON max 128 KiB uncompressed; no compressed uploads MVP; terminal tick and claimed summary optional diagnostics; client cannot choose seed/config/loadout. Tick indexing zero-based; endTick exclusive equals number of processed ticks. Record final terminal transition, not arbitrary quit; submit quit separately.
3. `POST /runs/{id}/submit`: authenticate owner, verify ticket binding/expiry, release and status, strict schema and max body before parsing, reject out-of-range targets/ticks and noncanonical duplicates. Persist normalized replay SHA and submission idempotently; status SUBMITTED. Replay using server-pinned content and pure sim to terminal, check actual terminal tick equals supplied endTick. Check wall duration: active seconds cannot exceed elapsed server time plus 3s tolerance (allows latency/clock skew only server clocks); verify received before expiry, worker may complete later. Do not accept missing terminal, impossible ordering or client rewards. Do not hold DB transaction across CPU replay. Deterministic loss accepted if legitimate. Inactive/malformed/expired/abandoned outcomes no reward. Mark invalid with non-sensitive reason, no automatic ban.
4. Process immediate bounded validator if benchmark p95 ≤150ms CPU under worst valid workload; otherwise durable job queue table and scheduled worker. Design both paths around same state machine. Claim using atomic job lease and `FOR UPDATE SKIP LOCKED` or equivalent; lease 60s, attempts max 5 with jittered backoff, dead-letter alert; idempotent finalization. No fire-and-forget promises after response. Return 202 for durable pending, 200 for verified terminal. If deployment CPU budget exceeded, fail closed and pause reward runs, not trust client.
5. `settleRun` transaction locks owner and run, compares immutable replay hash/version, updates level progress, coin ledger, challenge result and state exactly once (08). Guest runs verify but no actual wallet until claim. Store replay for fraud/repro within retention; store hash and summary longer as needed. Client polls with bounded exponential delays 2/4/8/15s, manual retry after 60s, no continuous live polling. A repeated identical submission returns existing result; different payload same run yields conflict. `GET /runs/{id}` owner only, sanitized output. User can query past result after reload.

## 6. API, availability and state

Use HTTPS same-origin API, version `/api/v1`. JSON schema validation (e.g., Zod selected after spike), error envelope `{error:{code,message,requestId,retryable}}`; no stack traces. 400 invalid, 401 missing session, 403 ineligible/locked, 404 private/missing, 409 conflict, 410 expired, 413 oversized, 429 limit with Retry-After, 503 disabled/dependency. Server-side sessions secure HttpOnly SameSite appropriate to auth provider, CSRF/origin for writes, no tokens in URLs/logs. Idempotency keys scoped to actor/action with canonical body hash. 08 endpoint contract. DB connect via pooled runtime URL; migration direct credential separate; prepared statements/transaction compatibility verified. Avoid connection creation per call if supported. Asset CDN CORS restricted to app domains where possible; immutable public assets do not carry cookies, proper MIME and cache-control. Release manifest public cache short TTL; content files immutable hashed. R2 upload via CI restricted service role, no browser write keys.

PWA: manifest, icons, theme, service worker with explicit version update; cache public shell and immutable assets under budget, never cache authenticated APIs, checkout, webhooks or private responses. No background purchase, no offline coin grants. If service worker update while run active, defer reload until result; preserve old release until in-flight runs expire plus support retention. Storage quota failure nonfatal. Browser fallback normal website when installation unavailable. No promise of full offline game.

## 7. Observability and deployment

Request correlation ID, run/order IDs, release ID, coarse quality tier; log durations, status, retries, validation failures, provider mismatch, DB saturation, asset failures, budget anomalies. Do not log tokens, raw email or card payload. Structured logs with redaction and environment. Client reports sampled FPS/frame times, asset bytes, crash/context loss and device class with consent where required; no fingerprinting. Metrics in 10/12. Feature flags server-owned for campaign release, guest practice, checkout, challenge, replay workers, region. Kill switches independent: stop new checkout, preserve reconcile; stop new reward runs, preserve settlement for accepted runs. No production credentials in preview. Deploy immutable release IDs, migration backward compatibility and rollback per 11. Use supported region close to DB; measure client global latency but combat not network dependent.

## 8. Definition of done and references

Technical spike must produce actual cross-runtime replay fixtures, 120-enemy stress scene, device results, shader fallback, cold asset load, lifecycle/disposal profile, validator CPU p95 and rough cost. Architecture review before content scale. Include CI unit/integration/e2e, dependency audit, license check and reproducible build. No claims of performance until measured. Decisions on identity provider, exact versions, job scheduling, region, assets and commercial plan remain open. Sources checked 13 Dec 2026: Babylon WebGPU https://doc.babylonjs.com/setup/support/webGPU ; optimization https://doc.babylonjs.com/features/featuresDeepDive/scene/optimize_your_scene/ ; Next App Router https://nextjs.org/docs/app ; route handlers https://nextjs.org/docs/app/getting-started/route-handlers ; Vercel functions https://vercel.com/docs/functions/usage-and-pricing ; R2 https://developers.cloudflare.com/r2/pricing/ .
