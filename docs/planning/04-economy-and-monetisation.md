# 04 — Game Economy and Monetisation

**BREAKLINE · v0.1.0 · Proposed**  
Owner of weapon stats, earned-coin economy, prices, entitlement and commercial balance. Related: 02, 03, 06, 08, 09, 12. All prices and economic targets require founder approval, merchant eligibility and playtesting.

> **ADR-0010 amendment (14 Dec 2026, founder directive).** No price or weapon stat changes. Weapons now fire continuously from a fixed line (ADR-0010); weapon value is judged by how well it holds the line (breaches) rather than distance covered. The tuner requires W15 to clear every level the free path clears.

## 1. Principles and scope

Coins are earned, integer, nontransferable, not redeemable for cash. No purchasable currency, loot boxes, paid random rewards, pay-to-enter missions, wagering, withdrawal, resale, paid energy, paid revives or gambling. Direct permanent virtual weapon unlocks only at MVP. Every weapon is also obtainable with earned coins, subject to same campaign prerequisites. A payment changes ownership, never player health, enemy difficulty, score validation, level completion or ranked loadout. Weapon appearance and effects are original fictional game assets, not real items. No payment while a run is active. Pricing and effects visible before purchase. No subscription or ads until separately approved after launch.

## 2. Weapon catalog (canonical)

A weapon is equipped by the whole squad, not multiplied inventory. Stats use 02's deterministic modes and cooldown. Range in cm, damage integer per primary hit. `Unlock` means campaign level available (previous level won), not level already completed. Coin prices are proposed one-time purchases. USD displayed for eligible USD checkout only; NGN prices separately approved as integer kobo, never client-converted. W01 granted on account creation and guest start. All remaining items accessible through either coins or direct payment. No consumable ammunition. W05 is fixed in daily challenge even when unowned. No purchase may be required to unlock campaign progression.

| ID | Fictional weapon | Damage | Interval ticks | Range cm | Mode | Unlock | Coins | USD |
|---|---|---:|---:|---:|---|---|---:|---:|
| W01 | Sentinel | 18 | 10 | 2000 | SINGLE | L01 | 0 | Free |
| W02 | Sparrow | 15 | 7 | 2100 | SINGLE | L02 | 80 | 0.99 |
| W03 | Vanguard | 27 | 11 | 2200 | SINGLE | L03 | 160 | 0.99 |
| W04 | Raptor | 22 | 7 | 2200 | SINGLE | L04 | 250 | 1.99 |
| W05 | Striker | 35 | 10 | 2300 | PIERCE2 | L05 | 350 | 1.99 |
| W06 | Hammer | 42 | 12 | 2300 | SPLASH | L07 | 450 | 2.99 |
| W07 | Tempest | 26 | 6 | 2400 | SINGLE | L09 | 550 | 2.99 |
| W08 | Bulwark | 52 | 12 | 2450 | PIERCE2 | L11 | 650 | 3.99 |
| W09 | Avalanche | 48 | 10 | 2450 | SPLASH | L13 | 800 | 4.99 |
| W10 | Cyclone | 34 | 6 | 2500 | PIERCE2 | L15 | 950 | 4.99 |
| W11 | Stormforge | 65 | 12 | 2600 | SPLASH | L17 | 1100 | 5.99 |
| W12 | Titan | 42 | 5 | 2600 | SINGLE | L19 | 1250 | 7.99 |
| W13 | Nova | 78 | 12 | 2700 | SPLASH | L21 | 1500 | 9.99 |
| W14 | Eclipse | 65 | 8 | 2800 | PIERCE2 | L24 | 1800 | 9.99 |
| W15 | Dawnbreaker | 92 | 11 | 2800 | SPLASH | L27 | 2200 | 14.99 |

Display actual fire rate `30/intervalTicks` rounded to two decimals; primary single-target DPS `damage*30/intervalTicks`, not splash maximum. Explain secondary damage separately. These are archetypes (no real weapon brands). Later weapons offer alternative styles as well as power; compare actual clear times and enemy composition rather than rarity. No silent nerfs to paid purchases; version changes disclosed, consider remedies for material changes with counsel.

## 3. Earned rewards and progression

Coins granted only by authoritative settlement of a validated run. Tier in 03. `firstWin = 120+40×tier` (160/200/240); boss first win adds 100. Repeat campaign win `20+10×tier` (30/40/50); only first five repeat wins per account per UTC day across campaign; no limit to gameplay, zero coins after cap with clear notice. Valid first loss on each distinct level grants 10 coins once per account (active ticks≥300); additional losses 0. Quit/expired/rejected runs zero. No coins from score, gate overflow, kills alone, or client-reported wins. Daily challenge first verified win/day 30 coins, subsequent challenge runs zero coins; stars do not alter grants. Day boundary uses server UTC at run start, not device date. Account deletion does not guarantee a new entitlement on re-registration; no intrusive tracking to enforce this.

Economic example: L01 win 160 coins, W02 available and costs 80; L02 first win +160 →240 total after W02 purchase; W03 costs160; player may skip W03 and save toward W05. L01–L05 first wins 800 total ignoring spending; first boss at L06 adds 300. All 30 first wins provide 6,540 coins under the current level table (including five boss bonuses, before spending or other rewards); players are not expected to own every item at launch. Replay path supports additional coins. Test a reasonable nonpayer progression (W01→W03→W05→W08→W10→W13→W15 as available, adjust only via versioned tuning). Do not force excessive grinding: target median required extra repeat wins ≤3 per five-level block; if not, rebalance before release. No coins lost on defeat or unequip. Guest L01–L03 earnings are trial only until validated account claim; no paid or coin purchases before account claim. 07 defines verification.

## 4. Catalog, purchase and entitlement semantics

Server catalog has immutable version, SKU, currency, amount minor units, weapon ID, validity interval, availability, eligibility and region. UI sends SKU + quote ID, never trusted price. Quote valid 10 minutes; existing initialized orders retain immutable amount even when price changes, for 30-minute checkout expiry; late success always reconciled. Hide unavailable channels, never silently convert currency. Require confirmed account, region and adult eligibility, level access and no active entitlement for weapon. Checkout initiated server-side using approved provider. The store may show pending, owned, unavailable, and unlocked/not yet affordable. No urgency countdown except actual quote/checkout expiration; no false discounts.

Entitlement is derived from active ownership grants (`STARTER`, `COINS`, `PAID`, approved `SUPPORT`). Each acquisition has unique source ID, status and audit. Coin spend and grant atomic; paid order and grant atomic after verification; purchase idempotency per account/request; one active purchase path per account/weapon. Pending paid checkout reserves that weapon against another coin/payment purchase until resolved or expiry; if late verified payment arrives after coin acquisition, preserve both sources, flag duplicate value and follow refund/reconciliation policy. No duplicate usable weapon; do not discard real payment. Refund/chargeback revokes paid source after confirmed event, preserves independent valid grant. If none left, next run defaults W01; already-started run retains pinned loadout unless abuse/security invalidation. Preserve completed legitimate progress. Refund of coin spend only approved corrective action with compensating ledger entry, no direct balance edits. No negative coin balance.

## 5. Payments: Apple Pay and card checkout

Paystack is first-choice candidate because documentation supports Apple Pay for eligible merchants, not because approval for this specific game has been confirmed. Complete merchant verification, get explicit confirmation for digital game items, permitted markets and settlement currencies; enable international payments and Apple Pay in dashboard. Prefer provider-hosted checkout first; if using embedded Popup, register actual payment domain/subdomain and publish provider verification file under `.well-known` as instructed. Display Apple Pay only where provider/device/account supports it; provide eligible card methods, no guarantee for local cards or every browser. Use test keys and signed test events before live; real Apple Pay acceptance may require controlled eligible-device live test explicitly authorized by founder. Do not collect card details or create own Apple Pay token flow. Never claim Google Pay or PayPal availability without separate provider confirmation.

Order states and webhook implementation in 08: CREATED→PENDING→VERIFIED_PAID→FULFILLED; FAILED/EXPIRED may later reconcile if provider confirms success. Refund/chargeback reviewed separately. Return URL is a UX signal, not proof of payment. Verify provider status/reference/amount/currency/customer binding and environment; signed webhook and verification call; atomically fulfill. UI polls order status with backoff until final/pending confirmation. Receipt includes actual charged amount/currency, transaction reference, purchased item and support channel; do not expose sensitive provider payloads. Publish refund policy, statutory rights and support SLA before commerce. Do not store card PAN/CVV.

## 6. Revenue sensitivity and commercial guardrails

| Scenario | MAU | Payer rate | Monthly gross per payer | Gross monthly |
|---|---:|---:|---:|---:|
| Low | 1,000 | 1% | $5 | $50 |
| Initial base | 5,000 | 3% | $10 | $1,500 |
| Growth | 10,000 | 3% | $10 | $3,000 |
| Upside test | 50,000 | 5% | $15 | $37,500 |

Not forecasts. Payer rate = distinct paying accounts / unique monthly active players, ARPPU = gross sales / distinct payers; actual fees depend on currencies, methods, fixed/minimum charges. Compute contribution = gross−refunds−chargebacks−processor fees−taxes collected/owed as applicable−variable service costs; then subtract labor, acquisition, art and fixed overhead. Use actual cohort LTV; avoid extrapolating first month. Small-price economics may be unattractive with fixed fees; approve higher minimum or disable specific currency/SKU instead of hidden surcharge. Budget cap on experiments; no pressure targeting high spenders. Provide accessible transaction history and purchase confirmation, self-imposed spending limits as post-launch feature; MVP configurable daily order frequency and fraud limits, transparent support.

## 7. Tests and approval

EC-T01 every SKU maps to exactly one weapon, amount immutable, currency correct; zero/negative/unknown currency invalid. EC-T02 simultaneous coin spend cannot go below zero; duplicate request same result. EC-T03 repeat cap race across levels, first win/first loss race and UTC boundary produce correct single awards. EC-T04 signed callback/webhook duplicates cannot double-grant; incorrect amount/currency/customer/test environment quarantined. EC-T05 refund preserves independently earned entitlement and falls back W01 otherwise. EC-T06 all 30 levels proven completable through earned progression; no payment screen required. EC-T07 fixed challenge loadout and scores identical for free and paid accounts. EC-T08 buyer sees final cost, permanent ownership and eligibility; cancellation restores menu. EC-T09 guest cannot buy, no secret keys in frontend. EC-T10 approved refund/chargeback and reconciled ledger tested in sandbox. Founder signs final price sheet, regional taxes and payment policy before live sales.

## References checked 13 December 2026
- Paystack Apple Pay: https://paystack.com/docs/payments/apple-pay/
- International eligibility: https://support.paystack.com/en/articles/2127682
- International payments: https://support.paystack.com/en/articles/2130690
- Verification: https://paystack.com/docs/payments/verify-payments/
- Webhooks: https://paystack.com/docs/v2/developer-tools/integration/webhooks
