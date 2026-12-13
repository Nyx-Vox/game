# 01 — Game Concept Document (GCD)

**Project:** BREAKLINE (internal codename; not a cleared public name)  
**Revision:** 0.1.0 · 13 December 2026 · Proposed baseline, founder approval pending  
**Owner:** Founder / product owner · **Implementation:** Claude Code · **Review:** independent reviewer  
**Companion documents:** 02 gameplay, 03 levels, 04 economy, 05 art, 06 UX, 07–10 engineering, 11 execution, 12 launch.

## 1. Product definition

BREAKLINE is an original, portrait-first, browser-native 3D zombie crowd shooter. A small squad advances along a dangerous route while firing automatically. The player moves the formation left or right, chooses numerical gates, recruits soldiers, avoids obstacles, defeats approaching enemy waves and survives boss encounters. A session is a short, satisfying action experience rather than a city-building or alliance-management game.

The reference advertisement establishes the desired *type of experience*: third-person elevated camera, dense enemies, visible numerical gates, realistic military-inspired characters, continuous shooting and easily understood progression. It does not establish source assets, code, identity, exact mechanics or a right to copy the original. Develop original artwork, names, models, layouts, levels, music and interface. The original game is inspiration, not a specification to clone.

**Product promise:** Start shooting within seconds of visiting a link; experience satisfying crowd combat and smart gate decisions; earn upgrades and return for a harder mission.

**Design pillars**

| Pillar | Requirement | Anti-goal |
|---|---|---|
| Instant action | No mandatory account or tutorial wall before the first playable level | Long onboarding, base construction |
| Visually credible | Readable realistic-stylized 3D scenes with high-quality animation | Photorealism at the cost of stable mobile performance |
| Easy control, meaningful decisions | One-finger horizontal movement, auto-fire, gate and positioning choices | Complex touch controls, automatic wins |
| Earnable progression | Every standard campaign mission is completable without payment | Paywall at a boss, loss-triggered pressure sales |
| Web-first | Modern mobile and desktop browsers; optional PWA installation | Native app requirement, cloud GPU streaming |
| Fair and trustworthy | Server-owned entitlements, verified rewards, transparent pricing | Client-authoritative purchases, deceptive advertising |

## 2. Audience and positioning

Primary initial audience: adults who enjoy short action, crowd-shooter and survival games, especially mobile players who discover a game from social media. Secondary: desktop casual gamers and players who enjoy replaying missions to improve scores. Launch design is intended for adults (18+ account/purchase policy pending local review); not marketed to children. No graphic gore, real-world political conflict, named real-world military units or real-money prizes. Localization-ready English first; regional payment and legal eligibility determine launch availability. Test Nigeria and selected English-speaking international markets only after processor eligibility and compliance review.

| Audience need | Product response |
|---|---|
| Short break | Approximately 1–2.5 minute missions, rapid restart |
| Enjoy power growth | Visibly larger squads, weapon unlocks, improved wave clear |
| Limited storage/device | No installation; progressive asset loading and quality adaptation |
| Skeptical of misleading ads | Marketing footage from actual shipping build |
| Wants fair progression | Free coins, transparent unlock prerequisites, no paid random loot |

## 3. Market hypotheses and differentiation

Comparator categories: mobile crowd runners, zombie wave shooters, hypercasual math-gate games, browser arcade portals. These are categories for competitor research, not verified current market shares or commercial benchmarks. During discovery, sample at least five legally accessible competing games, record onboarding friction, time to play, controls, monetization timing, visual readability and device load; do not copy their content. Founder approves a positioning brief before any paid campaign.

Hypotheses: playable links reduce install friction; deterministic gate choices make short missions replayable; attractive shooting effects increase satisfaction; optional permanent unlocks convert a small fraction of repeat players; genuine gameplay advertisements build trust. None is yet proven. Falsify with user tests and cohort data, not opinions alone.

## 4. Player lifecycle

Discover link → lightweight loading → guest mission L01 → result and earned trial coins → optional account to preserve verified progress → campaign selection → play/earn → unlock/equip weapon → harder mission → return for challenge or next world. Purchase is optional, requires authenticated eligible player, and never interrupts active combat. Guest is allowed the first three campaign levels and local trial progression; guest transfer requires replay validation. See 06 and 07 for exact identity semantics.

## 5. Commercial MVP (proposed scope freeze)

| ID | Capability | Release outcome |
|---|---|---|
| GCD-01 | Three environments, 30 authored levels (L01–L30) | Fully playable, no placeholder content |
| GCD-02 | 15 original weapon archetypes, eight regular enemy types, five bosses | All stats and content versioned; no paid exclusivity |
| GCD-03 | Squad movement, auto-fire, gate arithmetic, recruitment, obstacles | Deterministic combat, meaningful choices |
| GCD-04 | Mobile portrait, desktop controls, WebGL2 baseline | Low-tier 30 FPS target; WebGPU optional |
| GCD-05 | Guest L01–L03; accounts, save, campaign results, inventory | Reliable reconnect and account sync |
| GCD-06 | Coins, direct permanent weapon unlocks, hosted payment checkout | Verified entitlements, eligible Apple Pay/card fallback |
| GCD-07 | Daily standardized challenge leaderboard | Fixed loadout, server replay verification, no cash prizes |
| GCD-08 | Administration, analytics, support, audit and recovery | Governed content releases and purchase operations |
| GCD-09 | Installable web experience where supported | Installation optional; offline shell not offline economy |
| GCD-10 | Original commercially licensed assets and music | Complete asset manifest and provenance |

Defer native applications, PvP, synchronous multiplayer, chat/guilds, trading, cash-out, loot boxes, subscriptions, rewarded ads, procedural infinite worlds, user-generated content, large-scale live events and complex physics. Ads/subscription are a post-launch hypothesis, not an MVP dependency. Do not build an admin game engine editor; admin manages validated, versioned configuration.

## 6. Business model and unit economics

Free campaign; nonwithdrawable earned coins; optional direct weapon unlock for real money; later cosmetics, opt-in ads and premium membership only after separate review. Initial USD test price ladder $0.99–$14.99 for individual virtual weapons, subject to processor minimums/fees and regional availability (04). No blockchain or gambling. No advertising claim that purchases guarantee winning. No sale of real weapons.

Illustrative planning: 10,000 monthly active players × 3% monthly payer conversion × $10 gross monthly spend per payer = $3,000 gross sales before costs. Low/base/high hypotheses appear in 04. Prior $30–$70 monthly infrastructure estimate for 10 simultaneous players is a hypothesis, not a quote; use a $100 monthly launch budget target and measure actual cost (11/12). Marketing, content, labor, payment fees, taxes and refunds are separate.

## 7. Product success and research gates

| Metric | Definition | Initial target / decision |
|---|---|---|
| First-play start rate | Unique eligible landing visitors who start L01 / eligible visitors | ≥60% in controlled test; validate instrumentation |
| First level completion | First valid L01 wins / first valid L01 starts | 65–85% target; investigate both extremes |
| Time to first control | Cold navigation to interactive scene | p75 ≤12 s on defined mid-tier 10 Mbps test (10) |
| Fun / clarity | Moderated tester rating 1–5, unaided gate understanding | ≥4 median, ≥8/10 understand gates |
| Stability | Crash-free sessions / measurable sessions | ≥99% beta target |
| D1/D7 retention | Returning cohort on day 1 / 7 after first play, UTC | ≥25% / ≥8% exploratory targets, not guarantees |
| Conversion | Unique monthly purchasers / MAU | 1–5% scenario; do not gate quality on revenue |
| Payment integrity | Fulfilled paid orders reconciled to verified successful payments | 100%; zero duplicate grants |

Early results must show denominator, cohort definition, date, device and sample size. No claims of statistical certainty from 10 testers. Review session recordings only with consent; do not collect sensitive identifiers for game analytics.

## 8. Primary risks and controls

- Rendering and thermal limits: test physical mid/budget Android and iPhone before scaling content; lower decorative quality, never alter combat rules.
- Unfun core: vertical slice gate before building commerce; evaluate free loadout victory and gate readability.
- Fraud and tampering: deterministic replay, server ledger, ranked fixed challenge, idempotent payment finalization.
- Merchant approval: do not enable live payments until digital game goods and intended currencies/markets are approved; closed free beta may proceed separately.
- Art provenance: no scraped game assets or trademarked equipment; license and archive every external asset.
- Acquisition economics: cap ad experiments; compare contribution margin to acquisition costs before scaling.
- Privacy and age: launch allowlist and adult policy; local counsel and payment provider review before commerce; no personalized ads in MVP.

## 9. Decisions and governance

Founder owns brand, scope, pricing, approved launch regions, spending, production deployment and live payment release. Reviewer independently challenges evidence; Claude implements only authorized phases. This pack is proposed design, not blanket authorization to create repositories, buy assets, provision services, publish or spend money. Before coding, record accepted decisions in ADRs, select actual legal entity, repository and domain, approve test budget, approve device matrix and establish content license process. Final public brand needs domain and trademark checks. Technical design changes require a decision record and updated affected documents.

Acceptance: founder signs document baseline; prototype demonstrates pillar 1–4 on real devices; every GCD ID maps to test or milestone; MVP exclusions remain explicit. If rendering proof fails, reduce scope or change visual approach before further production. See 11 for gates.
