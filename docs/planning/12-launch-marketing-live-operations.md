# 12 — Launch, Marketing and Live Operations

**BREAKLINE · v0.1.0 · Proposed**  
Commercial operating plan, not marketing results or spend authorization. Dependencies: G3 polished slice, G8 beta, G9 commercial approval (11), payment/age/privacy requirements (04/09), telemetry and QA (10). Public name, legal entity, domains and regional launch list pending founder approval.

## 1. Launch strategy and positioning

Sell the actual experience: playable browser link, large zombie crowds, smart gates, weapon progression, no install. Use original name/identity and legally cleared art. Advertising must depict gameplay from actual release or label prototype/illustration honestly. No claim of features not shipped, free unlimited premium weapons, guaranteed wins, cash earnings, misleading gameplay or fake player counts. Adult-targeted creative, no targeting minors. Test small English-speaking cohorts in Nigeria and eligible international markets (e.g., UK/US/Canada after legal and processor review); do not assume all countries/cards eligible. Offer localized payment currency only when approved catalog and processor support; no automatic hidden FX. Free beta possible without commerce if legal/privacy and hosting requirements met.

| Stage | Audience | Deliverable / gate |
|---|---|---|
| Internal | Founder + engineering/art | L01/L06 actual recordings, device and fun evidence; no public paid campaigns |
| Closed alpha | 10–20 consenting adult testers | Controlled invite, qualitative usability, no live charges |
| Closed beta | 50–200 eligible adults, proposed | Full MVP or explicitly reduced beta, retention/performance/replay metrics, support and bugs |
| Soft launch | Limited approved territories/campaigns | Live payment approved, reconciliation smoke, budget caps, cohort data |
| Public launch | Expanded approved markets | Stable QA/security, support, cost and acquisition criteria met |

Do not buy ads before vertical slice approval. Create assets from verified gameplay: 6–15 second vertical clip with genuine gate choice, squad growth, boss warning and real result; 30s gameplay walkthrough; lightweight landing screenshot; no deceptive playable simulation. CTA 'Play in your browser'. Campaign deep link `/play` with allowlisted non-sensitive campaign parameters (UTM), no mandatory signup. Landing should remain fast on low network. Social channels: TikTok, Instagram Reels, Facebook, YouTube Shorts; organic clips first, paid experiments later. Community feedback via support/official channels; no in-game chat MVP. No unsolicited messaging or spam. Creator partnerships disclose sponsorship; licensing and platform ad rules reviewed before spend.

## 2. Acquisition experiment plan

| Test | Variable | Primary metric | Stop condition |
|---|---|---|---|
| A | Gate multiplication vs boss fight opening clip | Cost per qualified first play, start rate | Materially misleading creative, low completion, budget cap |
| B | Direct Play link vs informative landing | First-play start/complete, p75 load | Error/slow load regression |
| C | Organic creator content vs small paid cohort | D1/D7 retention and cost per retained player | Low-quality traffic, fraud signals |
| D | Device-specific asset quality messaging | Crash-free and first win | Unsupported devices drawn in |
| E | Weapon store comparison layout (after approval) | Purchase clarity, refund rate, conversion | Pressure/dark pattern or support complaints |

Founder approves budget per test, e.g. initial total $100–$300 small experiment only after G8/G9; not a required expense or guaranteed acquisition. Predefine duration/sample, compare like cohorts; avoid premature conclusions from tiny samples. Stop when spend cap reached, payment/quality incident or low evidence of retention. Do not increase spend based on clicks alone. No ad SDK/personalized tracking MVP; use privacy-reviewed minimal campaign attribution. Use approved consent flows and honor opt-outs. Test return paths on iOS social in-app browsers; if unsupported offer open in supported browser, not forced app install.

## 3. Analytics specification

Events versioned, UTC timestamp, releaseId, anonymous/session or pseudonymous account ID where permitted, levelId, coarse device/quality, campaign code (allowlist), eventId unique for dedup. No raw IP/email/card data in analytics; consent and retention policy 09. Server events authority for rewards/payment; client performance sampled. Events:

| Event | Source | Fields / purpose |
|---|---|---|
| landing_view, play_click | client consent where required | campaign, coarse device; funnel |
| eligibility_result | server/minimal | eligible bool only, no DOB; access audit |
| asset_load_complete/fail | client | bytes, duration, bundle, error category |
| run_started | server | runId, level, mode, release; denominator |
| run_terminal_local | client | diagnostic only, outcome, ticks; never reward |
| run_verified / rejected | server | outcome, reason category, ticks, stars, survivors, kills |
| gate_choice | sampled from verified replay | station/lane, counts; balance |
| coin_granted/spent | server ledger | delta, kind/source, no private details |
| weapon_equipped | server | weaponId, level unlocked |
| store_view, quote_created | client/server | SKU/currency availability, funnel |
| order_initialized, fulfilled, refunded, disputed | server | amountMinor, currency, order status, anonymized analytics |
| challenge_verified | server | day, score, fixed loadout |
| crash/context_loss/perf_sample | client | coarse device, frame times, tier, release |
| support_case_created | server | category/status only, no message content |

Define denominators: MAU distinct eligible players with run start in UTC calendar month (guest and accounts dedup after claim where possible, disclose limitations); DAU analogous day; D1/D7 cohort return on exact UTC day after first eligible run; payer conversion unique fulfilled purchasers / MAU; ARPPU gross fulfilled sales / purchasers; ARPMAU gross / MAU; first win first verified L01 wins / first starts; report verification dropoff separately. Currency reports separate or convert with documented accounting FX source, never mix raw minor units. Gross sales not net. Net contribution 04. Measure session duration from active ticks not tab-open time. Reconcile analytics against ledger/order counts daily. Dashboards: funnel, retention cohort, progression heatmap, free vs paid paths (avoid discriminatory tuning), device performance, verification, payment, cost. Targets initial 01/10; alert thresholds below. No fabricated stats.

## 4. Commercial operations and support

Store support email/domain approved before launch. FAQ: supported browsers, Play controls, progress save, guest limits, weapon stats, purchase pending, refunds, privacy and contact. Proposed response target ≤1 business day for payment/access cases, ≤2 business days other cases; critical security/payment incident immediate escalation during staffed hours. Clearly state actual support hours; small founder team cannot promise 24/7 staffing. Ticket workflow open→triage→investigating→resolved/reopened. Verify ownership before account/order discussion; never request card data, password, OTP or Apple Pay credentials. Give order reference and status, not secrets. Refund requests governed by approved consumer policy; finance evidence and approval per 08. Do not tell user pay again for pending order. Chargebacks handled with provider process and minimum records. Appeals for suspension reviewed; reversible actions logged. No automated ban or unsupported accusation. Privacy/export/deletion workflow and published contact.

Daily operations: check uptime, crash/asset error, replay queue, ledger invariants, stale pending order, provider reconciliation, refunds/disputes, support. Weekly: device performance, levels with excessive failure, free-path integrity, retention, acquisition spend and cohort contribution; review feedback and planned fixes. Monthly: provider costs, gross/net sales by currency, refunds, margin, tax/accounting with professional, license/dep review, backup restore sample, access review. Owner assigned for each cadence; manual initially, automation only after approval. No background obligations created by this document.

## 5. Live content policy

MVP daily challenge rotation (03), no live-service monetization beyond direct purchases. Suggested post-launch cadence only if core retention and operational capacity: biweekly balance/bug patch, monthly 5–10 levels or new environment content, optional cosmetics, seasonal challenge. Each new content update pinned release, balance notes, QA free-path replay, license checks, no forced paid upgrade. Avoid changing paid weapon stats without transparent notice and appropriate remedy review. Do not use undisclosed personalized difficulty to force purchases. No loot boxes, gambling, cash prizes or ads to minors. Rewarded ads or premium membership deferred: require standalone product/security/privacy/payment review, explicit opt-in, transparent value and cancellation; never interrupt active runs. No live price changes without versioned catalog, founder approval, old quote honor/reconciliation. Existing ticket/manifest pinned; release rollout phased. If severe bug disable affected content safely; retain past results and inform players, no silent rewriting.

## 6. Alert thresholds and runbooks

| Signal | Initial threshold | Action |
|---|---|---|
| Duplicate paid grant / negative wallet / wrong-env fulfillment | Any | S0; stop new commerce/rewards as relevant, preserve reconcile, alert founder |
| Verified payment mismatch | Any | Quarantine order, investigate, no grant |
| Pending verified paid order | >10 min healthy provider | Reconcile, support case, notify operator |
| Replay queue age | p95 >60s or oldest >5min | Inspect CPU/jobs, scale within approved budget, pause issuance if risk |
| Unexpected API errors | >1% over 15 min with adequate volume | Investigate dependency, rollback/kill switch if required |
| Crash-free rate | <99% measured cohort | Device breakdown, low-tier fixes or restrict affected browsers |
| Cold L01 load | p75 >12s ref profile | CDN/cache/asset optimization |
| L01 completion | <65% or >85% after useful cohort | Review tutorial/difficulty, no immediate hidden change |
| Acquisition spend | 80% approved cap | Review; stop at cap unless approval |
| Infrastructure spend | 50/80/100% target | Review trend, constrain optional workload, founder approval for increase |

Low volume makes rates noisy; include counts. Incident sequence 09, notify users factual status, postmortem. For provider outage, disable new orders, show pending status and keep verification; replay outage allow explicit practice with no coins if safe, preserve accepted jobs. Release rollback only compatible schema; restore drill per 08. Operator runbook includes contact owner, provider status pages, deployed release IDs, feature flags, support templates, rollback, reconciliation commands; no secret values in document.

## 7. Launch acceptance and open decisions

Before commercial launch: founder approves public name/domain/brand and legal entity; merchant confirms digital goods, currencies and Apple Pay eligibility; test/live separated; counsel/qualified review of territories, privacy, age, tax/refund/terms; all 30 levels and free paths tested; licenses complete; QA/security signoff; production backup/restore rehearsal; payment kill switch and verified reconciliation; controlled authorized live Apple Pay/card transaction on eligible device if enabled; support staffed and published; telemetry verified with consent; spend cap and monitoring; rollback ready. If merchant approval unavailable, no live sales; free beta only under separate approval. If graphics proof fails, reduce scope/adjust assets with founder decision, not misrepresent product. Public release GO only after all mandatory checks. Post-launch first 7 days daily review, then weekly/monthly cadence. Launch report includes actual results, denominators, bugs, costs, revenue gross/net, cohort comparison, no guarantees, next prioritized experiments.
