# 06 — UI/UX and Player Journey

**BREAKLINE · v0.1.0 · Proposed**  
Design requirements for mobile portrait-first browser play and desktop. All screens must be original. Art 05; game rules 02; commerce 04/08; privacy 09.

## 1. Journey and interaction principles

No registration wall; one prominent Play action. No forced PWA install, full-screen prompt, newsletter, advertisement or checkout before first play. Use obvious controls, readable labels, fast loading, truthful availability and accessible status. Adults-first policy: neutral eligibility gate before guest play and account/payment, collect age-band confirmation rather than full date of birth unless reviewed necessity; ineligible players blocked without retention of unnecessary data. Region gating as required (09). No claim that age self-attestation alone is legal compliance. Do not add chat, public profile details or social feed. Gameplay view uses responsive aspect ratio and safe-area padding. Separate DOM UI from canvas so accessible buttons, settings and status remain navigable.

Flow:
```
Landing -> eligibility -> Play -> capability/loading -> L01 tutorial -> results
   -> continue guest L02/L03 -> guest limit -> account -> claim verified runs -> campaign
   -> optional sign-in from results/menu -> campaign -> choose level/equip -> play
Campaign -> inventory -> weapon detail -> earn coins OR eligible purchase -> checkout
   -> pending/confirmed/cancelled -> inventory -> equip -> campaign
Campaign -> daily challenge -> fixed loadout -> verified result -> leaderboard
Any menu -> settings/support/privacy -> return; active game -> pause -> resume/quit
```
Guest identity local random ID plus server-signed run ticket when online; guest allowed L01–L03 only; no email before voluntary sign-in, no purchase/coin spend/daily ranking. Local trial result marked unsynced until verified; online guest can submit run for replay validation under short-lived guest session, account claim revalidates ownership of guest session. If offline, practice only, no transfer or paid unlocks; explicit banner. Do not promise saved progress until backend confirms. Guest claim merges only verified guest runs once, re-evaluates first-win and repeat eligibility, never copies local coin balance. Account sign-in must not silently overwrite existing account progress. Explain claim failure and allow replay.

## 2. Navigation and screen inventory

| Screen / route (proposed) | Primary action | Required states / content |
|---|---|---|
| `/` | Play now | Actual gameplay still or lightweight short muted clip, game description, settings/legal/support, no false claims |
| `/play` | Start/continue | Eligibility, WebGL2 check, asset progress, retry, unsupported device, orientation guidance |
| `/play/[level]` | Steer / pause | HUD, gates, tutorial, countdown, pause, network status, context recovery |
| `/results/[run]` | Continue / replay | Win/loss, stars, survivors, kills, active time, pending/verified rewards, optional account |
| `/campaign` | Play next | World tiles, L01–L30, unlocked/locked, clear prerequisite, personal best |
| `/inventory` | Equip | Owned items, equipped marker, filters, weapon stats and unlock route |
| `/store` | View weapon | Coin/real-money availability, prices, eligibility, no purchase CTA while active |
| `/store/[weapon]` | Unlock | Comparison to equipped, range/mode/interval, permanent entitlement, consent and confirmation |
| `/checkout/[order]` | Continue payment | Immutable price/currency, provider method, cancel, pending, expired, receipt |
| `/checkout/return` | Check status | Verify via backend, do not trust redirect, pending retry/support reference |
| `/challenge` | Play daily | UTC date/reset, fixed W05, rules, prize coins, leaderboard |
| `/leaderboard` | View rank | Today and recent days, display aliases only, pagination, no sensitive info |
| `/account` | Manage account | Sign-in state, transaction history, privacy, deletion/export request, sign out |
| `/settings` | Save preferences | Audio, motion, controls, graphics auto/low/medium/high, language placeholder |
| `/support` | Send request | Category, order ID optional, email/account binding, response expectation, privacy |
| `/legal/*` | Read terms | Terms, privacy, refund, eligibility, license attribution, contact |
| `/admin/*` | Authorized operator action | Role-restricted, separate shell, no links exposed as authorization |

Routing semantics: reload game prompts restart or restores valid in-memory context if available; no promise of cross-device mid-run resume. Results stable via server run ID for account; guest result local/session. Back navigation during run pauses and confirms quit; never trap browser history. Deep links to locked level redirect with reason. Unauthenticated store browsing permitted only if founder wants later; MVP requires account to access store checkout. Session expiry during gameplay preserves pending replay until ticket expiry; reauthenticate and same account, no grant if identity cannot bind.

## 3. Gameplay HUD wireframe (portrait)

```
┌────────────────────────────────┐
│ L01       progress ━━━    II  │  safe top, pause
│ Squad  12         health hint  │  number visible, not screen filling
│        [ +6 ]       [ ×2 ]    │  labels on gates in 3D
│          approaching enemies   │
│            muzzle/tracers      │
│          ● ● ● ●               │
│          ● ● ● ●               │  lower third formation
│    ← Drag left or right →     │  tutorial fades after mastery
│      optional ◀       ▶       │  controls with safe bottom
└────────────────────────────────┘
```
Health hint may show aggregate living-soldier HP as average or bar, explicitly labeled; authoritative population always shown. Boss bar appears above combat area, no obstruction. Score/kills small, coins not during active game. Progress tied to route distance and arena state (not time). Gate pop `+4 recruits` or `−3 soldiers`, no unreadable particle overload. Warning zones visible 1–2s before strike. Pause overlay Resume, Settings, Quit; no store upsell. Auto-pause on visibility/context loss. Countdown 3 seconds; touch gestures active after countdown. No auto-scroll/zoom conflict within game canvas (touch-action none only on interaction area, not site), no gesture capture when menu open. Pointer events and pointer capture handle cancel/lost focus safely. On-screen accessibility controls optional, same speed limit. Desktop keyboard, mouse drag same movement; canvas aspect ratio bounded, no gameplay advantage. Landscape shows playable portrait inset if dimensions allow, otherwise clear rotate instruction and pause. Test iOS safe area, browser address bar resize, dynamic viewport; no unintentional full screen changes.

## 4. Tutorial and result details

L01 first run contextual labels: 'Drag to move' at start, 'Your squad fires automatically', 'Choose a gate to add soldiers' before S1, 'Multiply the squad' before S2, 'Keep at least one soldier alive', 'Clear the extraction zone'. No forced wrong lane. Tutorial can be dismissed, re-enabled in settings, and must not halt active simulation unexpectedly. If repeated failure, show factual tip based on outcome (e.g., take positive gate); no forced purchase.

Victory result: outcome, stars, elapsed active time, kills, survivors, next level, verified earned coins, first-clear bonus breakdown, retry button. Loss: reason (squad defeated / arena timeout / run expired / invalid verification), tips, retry. No purchased weapon pitch unless user opens store. Pending verification shows `Checking your run…` and disables duplicate submission; status remains retrievable after navigation. Practice explicitly `Practice — no saved rewards`. If valid result pending offline, bounded local queue and retry on reconnect before ticket expiry; no optimistic wallet credit. If rejected provide generic reason, support reference, allow new run, avoid disclosing anti-cheat internals.

## 5. Store and checkout UX

Weapon card shows icon, name, actual damage, fire rate, range, mode, owned/locked, coin cost, eligible local currency price. Detail compares equipped and candidate without deceptive DPS claims; secondary mode explained. Unlock prerequisite shown. For coins, show balance and resulting balance, confirm once. For real money, select SKU currency and confirm exact total before redirect. Apple Pay button only provider-supported; no fake Apple Pay mark or manually styled simulation in production. Card alternative subject to provider. Explicit adult/account/region checks, terms and refund link. On return, `Payment received, checking…` only when provider says received; otherwise `Checking payment`. `Confirmed` requires entitlement server. If pending longer than 60 seconds show order ID and check later; do not ask pay again. `Cancelled` if provider/user cancels and no verified payment; late success handled. Receipt and inventory refresh. Order list with pending/fulfilled/refunded/disputed state; support action. No store modal after loss; no subscription recurring billing at MVP.

## 6. Visual system and accessibility

Mobile min target 360 CSS px wide (support narrower gracefully); touch hit area target ≥44×44 CSS px, 8px spacing where feasible. WCAG 2.2 AA target for website/menus including contrast, focus visibility, labels, error association, status live regions, keyboard-only paths. Real-time 3D game cannot promise full screen-reader play without dedicated design; disclose accessibility limitations and test menus, settings, purchase, tutorial text. Accessible pause and equivalent keyboard controls, reduced motion, no strobing, no audio-only cues, high contrast sign text plus shapes. Use semantic buttons and forms, not canvas-only checkout or controls. Zoom allowed in menus, focus order logical, respect `prefers-reduced-motion` as default and user override. Fonts system sans or licensed subset, 16px body baseline, HUD contrast scrim. Color palette 05; no font distribution without license. Loading progress actual manifest bytes where feasible; animation not blocking. All user copy localization-ready, English first, avoid hard-coded currency symbols except display formatter.

## 7. UX failure matrix and tests

| Case | Required behavior |
|---|---|
| Unsupported GPU / no WebGL2 | Explain requirement; retry or exit, no charge |
| Asset fetch timeout/corrupt | Retry only failed objects; fallback quality if valid; support error code |
| Tab hidden / phone call | Pause; explicit resume; ticket expiry visible on return |
| Network disconnected | Local sim may finish if valid ticket; submit on reconnect; practice for new offline runs |
| Browser reload during checkout | Retrieve order by authenticated ID, never duplicate charge |
| Session expires | Sign in again; same account binding; no public order data |
| Locked weapon / level | Show prerequisite, no misleading purchase CTA |
| Paid order disputed | Show support state, access based on active grants; no accusatory message |
| Account deletion requested | Explain loss of access and retained legal records per policy; confirmation and tracking |
| Graphics settings fail | Roll back to safe tier/recreate scene, do not invalidate legitimate run unnecessarily |

UX-T01 8/10 new adults understand steering/gates with no verbal help. UX-T02 first play ≤2 primary taps after eligibility; no account before guest run. UX-T03 browser back, resize, touch cancel, keyboard and pause tested on matrix. UX-T04 store shows exact charged currency, pending state and confirmed entitlement only. UX-T05 keyboard/screen reader checks menus and forms; contrast audit; reduced-motion settings survive reload. UX-T06 guest claim does not duplicate rewards; errors actionable. UX-T07 challenge explains fixed loadout. UX-T08 10 moderated sessions review readability and frustration; record findings, not fabricated usability results. Deliver clickable flow/wireframes before vertical slice, then screenshots of actual responsive implementation. Design sketches above are text specifications, not finished visual mockups.
