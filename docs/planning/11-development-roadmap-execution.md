# 11 — Development Roadmap and Engineering Execution

**BREAKLINE · v0.1.0 · Proposed**  
Execution contract for founder, Claude Code and independent reviewer. Scope and timing estimates are planning assumptions, not a delivery promise. No infrastructure, repo, code, asset purchase or deployment is authorized by this document alone.

> **ADR-0010 amendment (14 Dec 2026, founder directive).** 14 Dec founder directive inserted a frontline correction before commercial features and level production: one polished vertical slice level (L12) with a giant boss comes first. Founder approval still required for paid assets, infrastructure spend, protected merges, production deploys and live payments.

## 1. Roles and governance

Founder: product owner, commercial/brand decisions, budget, final approval for protected repository operations, infrastructure, database migrations, deployments and live payment. Claude Code: implementation, tests, documentation, evidence; does not self-approve milestone. ChatGPT/independent reviewer: architecture, product, security and release oversight, independently checks accessible evidence, makes scoped recommendation. A separate human art/QA/compliance specialist may be required; founder decides procurement. Reuse familiar GitHub/Vercel/Neon/R2 stack only after actual project names, account/regions and budget approved. Separate this game from other founder projects; no reuse of their DB, auth accounts, merchant secrets, or code without review.

Continuous execution: when a phase is authorized, Claude may execute scoped local tasks, tests and fixes continuously; stop only for protected action, scope change, blocker or failed gate requiring decision. Do not repeatedly audit accepted work. Approval must identify phase, commit range/environment, allowed actions, budget and exclusions. A broad GO for prototype is not live commerce approval. Reviewer reports GO/CONDITIONAL GO/HOLD/NO-GO, remaining conditions, next eligible action. Founder final decision recorded. No invented signoff. For each ADR: context, options, decision, impact, risks, tests, approval, date. Proposed baseline doc changes tracked; update all affected docs, not silent divergence.

## 2. Sequenced roadmap and dependencies

| Gate | Phase / estimated focused effort | Deliverables | Exit criteria / permission |
|---|---|---|---|
| G0 | Planning, 2–4 working days | Approve this pack; ADR list; brand codename; repo/stack/budget decisions; license inventory | Founder baseline approval, explicit local prototype scope |
| G1 | Graphics + sim spike, 5–10 days | Minimal 3D corridor, 120+24 stress, drag/keyboard, WebGL2 fallback, headless replay, benchmark | Physical device proof + deterministic parity + cost evidence; no payment/backend build required |
| G2 | Core game, 5–10 days | 02 movement/gates/combat/formation, spawn/debt/hazards, W01–W05, pause/lifecycle, test fixtures | Core mechanics accepted; content validator; no silent cap change |
| G3 | Polished vertical slice, 5–10 days | L01 and L06 boss, world A kit, finished HUD/audio, tutorial, result screen, asset licenses | Real footage, 10 tester feedback, QA-001–004/006, free path; founder look/fun approval |
| G4 | Progression + content tools, 5–8 days | All 15 stats, rewards and challenge spec, versioned content compiler, mock inventory, 30 configs | Exact schemas, economy balance traces, no real-money dependence |
| G5 | Backend + identity, 7–12 days | Auth/guest claim, API, Postgres, replay/settlement, ledger, admin draft roles, jobs, backups | Integration and security proof in isolated test; founder DB/preview approval |
| G6 | Commerce sandbox, 4–8 days | Provider adapter, quote/order/refund, signed webhook, reconciliation, store UX | Sandbox tests, no unauthorized grants; merchant eligibility/approval tracked separately |
| G7 | Full content + polish, 8–15 days | Three worlds, 30 levels, 8 enemies, 5 bosses, 15 weapon art, audio, PWA | All licenses, authored content, free completion, device benchmarks |
| G8 | QA + closed beta, 5–10 days | Full QA matrix, load test, security review, recovery, consent/support, beta telemetry | No critical/high/S0/S1; rollout plan, approved markets and legal review |
| G9 | Commercial release, 2–5 days | Approved live merchant config, authorized controlled test, deploy, smoke, monitoring | Founder production/payment approval; reconciliation verified; rollback ready |

Total sequential estimate ~48–92 working days (roughly 10–19 weeks at 5 days/week). Some art and backend tasks can overlap only after relevant contracts/gates; earlier conversational 8–12 week MVP was optimistic, feasible only if scope and reusable assets support it. Prototype target 1–3 weeks including planning; commercial quality depends on asset procurement, devices, review, merchant onboarding and actual QA. No guaranteed finish date. If funds or graphics proof limited, launch a smaller free beta (e.g. L01–L06) via explicit scope amendment, not label incomplete content as full MVP.

## 3. First authorized work package (proposal, not yet approval)

**WP-001 — local-only vertical feasibility spike**. Inputs: 02 coordinate/tick rules, 05 low budgets, 07 sim architecture, 10 device matrix. Output: local TypeScript workspace, Babylon scene with legally cleared placeholders, 8m corridor, one soldier drag/auto-fire, deterministic gate +4/×2, walker pool, 120-enemy/24-squad synthetic benchmark, headless replay parity, simple debug HUD, disposal test. No accounts, checkout, store, DB, external deployment, paid assets or public brand. Start with WebGL2; optional WebGPU initialization experiment. Use local generated primitives or approved permissive assets; label placeholders. Sim and renderer isolated; produce screenshot/video and metrics. Task breakdown:

| Task | Acceptance |
|---|---|
| WP1-A scaffold | Pinned package lock, strict TS, lint/unit, README setup, no secrets; local only |
| WP1-B sim core | 30Hz integer movement, gates, cooldown, target/damage, seed, caps, golden fixture |
| WP1-C renderer | Instanced/batched static/character strategy, camera and actual pointer/keyboard controls |
| WP1-D stress | 120 regular+24 squad+boss placeholder; 30FPS low target, p95 frame trace, no altered sim |
| WP1-E lifecycle | Pause/resume, hidden tab, disposal, context recovery strategy |
| WP1-F evidence | Browser/Node replay equality, device measurements or explicit missing physical device, actual cost estimates, ADR decisions |

If no physical device available, mark G1 partial/HOLD for performance claim; can continue reversible local work only within authorized scope. If low tier fails, profile bottleneck and propose art/LOD changes; do not start payments to compensate. Founder must approve repo creation/push, paid assets, cloud preview before those occur.

## 4. Engineering workflow

Repository proposal private; branch `main` protected; use feature branches `feat/g1-*`, `fix/*`, PR with scope, doc IDs, risk, tests, screenshots/profile, migration plan if relevant, rollback and known gaps. Require independent review for protected merges; no force push or bypass. Commit small coherent changes; lockfile checked. CI on PR typecheck/lint/test/content/secret/dependency/license; isolated DB integration and e2e as relevant. No production keys in CI/preview. Avoid huge binary Git history; use licensed private source storage and R2 runtime pipeline after approval. Release tags `v0.x.y` and immutable `releaseId`, build commit and manifest hash. Content schema changes backward-compatible with active replay pins; keep prior validator/version until all issued tickets expire plus support retention, or explicit invalidation policy. Versioned migrations expand→backfill→switch→contract only with approval, rehearse on disposable branch, validate backup. Never run destructive migration without scoped approval. Test user identities synthetic; no actual player accounts for load tests.

Environments: local development and mock provider; disposable test DB; restricted Preview/staging separate isolated credentials and test merchant; production separate DB, R2 prefix/bucket and live provider secrets. Preview not public commerce. `.env.example` only placeholder names: DATABASE_URL, DIRECT_DATABASE_URL (migration only), AUTH provider vars, PAYSTACK_TEST/LIVE credentials scoped by environment, webhook signing config, R2 upload credentials CI only, ASSET_BASE_URL, RELEASE_ID. Validate environment at startup, fail closed. Production deploy from approved commit, migration gate before enable, smoke checks, monitor and rollback. No direct edits in prod DB; audited admin workflow only. 08/09 recovery: block new purchases/runs, preserve reconcile, restore disposable first, forward fix if schema incompatible. Record deployment ID, release hash, change approver, timestamps.

## 5. Infrastructure cost worksheet (USD, illustrative)

Earlier $30–$70/month assumed client-only gameplay and light backend; replay verification adds CPU/DB, so measure before promising. 10 simultaneous independent slots ×720h=7200h/month; at 2.5 min/run ~172,800 runs/month, 345,600 start+submit requests, plus status/read/guest/auth. CPU at 150ms per replay ~7.2 CPU-hours; at 1s ~48 hours. DB may stay active continuously. Example 0.25 CU ×720h=180 CU-hours; at illustrative $0.106/CU-hour ~$19.08 compute plus storage/network; 1 CU continuous ~720 CU-hours ~$76.32. Confirm actual plan/rates/usage at procurement, do not assume fixed monthly cost or free plan commercial eligibility. Vercel commercial plan baseline estimate $20 plus usage/seat/tax; actual provider pricing. R2 egress-free but storage/operations charged; announced 2027 rate changes verify before launch. Use budget target, not hard promise.

| Line | Initial target allowance/month |
|---|---:|
| Web/API hosting and functions | $20–$40 |
| Neon compute/storage/transfer | $20–$45 |
| R2 runtime storage + requests/CDN | $0–$10 |
| Auth/monitoring/email | $0–$15 |
| Reserve | $10–$25 |
| Total illustrative range | $50–$135 |

$100/month launch budget target, alert at 50/80/100%, stop or seek founder approval before incremental spend; actual possible above target. One-time art $300–$2,000+ (05), domain/legal/device testing separately, labor and ads not included. Payment processing not included; see 04. Estimate usage from actual billing after isolated load test, count polling, retry and DB active time. Avoid background compute when idle; durable jobs scheduled according to measured need and provider plan. If budget at risk stop new optional traffic, never abandon paid-order reconciliation. Scaling model 10→50→100 concurrent only after load/cost gate; do not linear-extrapolate unmeasured bill.

## 6. Risk register and release evidence

| Risk | Owner | Trigger | Response |
|---|---|---|---|
| Low mobile FPS/thermal | Claude + art | QA target fail | Profile, LOD/batching, reduced effects; re-test; scope amendment if needed |
| Unsatisfying combat | Founder/product | novice feedback <4/5 | Tune core, no commerce work before G3 |
| Replay CPU expensive | Engineer | p95 >150ms | Durable bounded validator, optimize, cost test |
| Payment eligibility blocked | Founder | provider rejection | Free beta only, review alternative processor legally |
| Unlicensed assets | Art/reviewer | missing rights | quarantine/replace, no release |
| Fraud or double grant | Security | invariant failure | kill switch, reconcile, S0 block |
| Legal/age uncertainty | Founder/counsel | no approved territory | region disable, no live sale |
| Budget overrun | Founder | alerts ≥80% | usage review, cap optional workloads, seek approval |
| Scope creep | Reviewer | new feature without ADR | defer, document decision |

Milestone evidence template: exact scope/commit, what changed, files, tests command/result/failed/skipped, device evidence, DB/provider environment, cost impact, security/license risk, unresolved decisions, next eligible work, rollback. Reviewer verifies where accessible; if no access, say evidence not independently verified. Acceptance requires measured outcomes, not counts alone. Founder may approve limited next phase despite nonblocking gaps only explicitly. Stop after G0 to obtain approval; no code or deployment from this document pack.

## Pricing references checked 13 Dec 2026
- https://vercel.com/pricing and https://vercel.com/docs/functions/usage-and-pricing
- https://neon.com/pricing and Neon usage docs: https://github.com/neondatabase/website/blob/main/content/docs/introduction/plans.md
- https://developers.cloudflare.com/r2/pricing/ and announced change https://developers.cloudflare.com/changelog/post/2026-12-08-r2-pricing-update/
