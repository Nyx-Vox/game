# 02 — Game Design Document (GDD)

**BREAKLINE · v0.1.0 · 13 December 2026 · Proposed**  
Normative gameplay design; 03 owns content, 04 owns weapon/economy values, 07 owns deterministic implementation. All values are tuning candidates, not experimentally balanced results. IDs persist through revisions.

> **ADR-0010 amendment (14 Dec 2026, founder directive).** Gameplay is a stationary frontline defence (ADR-0010). The squad holds the line at z = 0 and moves on X only; zombies, gates, barricades and the boss approach it. Gates apply once on reaching the line; barricades eliminate exactly the soldiers whose bodies they overlap; each soldier has its own body (22 cm) and 100 HP; zombie bites hit only the latched soldier; 12 breach points lose the level. Sections below that describe the squad advancing, camera follow or hazards as lanes are superseded where they conflict.

## 1. Core loop and camera

Choose level and owned weapon → start a run with one soldier → advance and auto-fire → steer through gates and obstacles → clear waves → defeat any boss / reach extraction → results → claim server-verified coins and progression → equip/upgrade or replay. Each standard run has 60–96 seconds of approach plus up to 45 seconds at extraction; hard simulation cap 180 active seconds. One equipped weapon is shared by every soldier. No manual aiming, grenades, paid revives, reload consumables, armor purchases or stamina in MVP.

World coordinates: X lateral, Z forward, Y up. Track playable width 8 m (X -4 to +4); squad anchor clamped ±3.3 m; static decorative scenery is outside playable corridor. Camera follows anchor from behind and above, proposed offset (0, 8, -10) m, looking 6 m ahead; vertical FOV 48°, adjustable by UX testing. Keep numerical gates, player and incoming enemies visible; no camera collision or aim advantage from wider screens. Render interpolation/camera effects are non-authoritative. Portrait is preferred; desktop uses bounded portrait gameplay viewport (06).

## 2. Controls and simulation

| ID | Requirement |
|---|---|
| GD-01 | Drag left/right anywhere in safe play area; normalized drag-to-target across corridor. Keyboard A/D or arrows changes target at same speed cap; optional on-screen left/right buttons. No motion control. |
| GD-02 | Simulation 30 Hz, integer coordinates in cm, max lateral speed 600 cm/s (=20 cm/tick); forward advance 500 cm/s with integer remainder accumulator (16/17 cm ticks). |
| GD-03 | Canonical control sample signed integer [-330,330] cm; clamp and quantize; simulation applies speed cap. Record target changes per tick, not browser events. |
| GD-04 | Tab hidden, context loss, settings menu or orientation warning pauses local simulation; no catch-up ticks. Run wall expiry 30 min (07); active tick max 5400. Resume after explicit confirmation. |
| GD-05 | Run starts with 1 soldier at 100 HP, player-selected weapon or W01; no carry-over squad health or size. Squad cap 24; live regular enemy cap 120; boss adds count within that cap. |

State machine: READY → COUNTDOWN (3s, no simulation) → APPROACH → ARENA → WON/LOST. PAUSED is an overlay on APPROACH/ARENA, not a second authoritative simulation path. READY cancellation produces no reward. At approach end enter arena and halt forward motion; boss or remaining enemies must be cleared within 45 active seconds. No enemy can silently disappear except as defined by route cleanup below. If zero soldiers, timeout, or hard cap, loss. End state final and only one submission. Win only when arena objectives satisfied with ≥1 survivor. Tie on same tick: soldier elimination beats victory. User quit has no reward; valid loss may grant first-attempt consolation (04).

## 3. Squad mechanics and gates

Formation grid: three columns, spacing 55 cm, rows extend behind anchor by 60 cm; rank order ascending immutable soldier ID. Slots shift smoothly in rendering only; simulation slots recomputed after each population change. Clamp slots to corridor; validate gate/obstacle clearance in 03. Soldier collision radius 22 cm. Individual HP integers (0–100). Recruit adds 100 HP soldiers; removal discards highest soldier IDs first; death removes the affected ID; no HP redistribution. At 0 soldiers immediate loss. No physics engine required for core collision.

Gate station contains two lanes: left X < 0, right X ≥ 0 (exact boundary picks right). Gate triggers once on anchor crossing station Z; choose by anchor position, not individual soldiers. Visual lane fills half track and labels must be readable ≥1.5 s before crossing. Gate arithmetic operates on current living count N:

| Operation | Result before clamp |
|---|---|
| +k | N+k |
| −k | N−k |
| ×m | floor(N×m), rational m represented as integer numerator/denominator |
| ÷d | floor(N/d), integer d≥1 |

Clamp final count to [0,24]. A zero count is a loss, not silently raised to one. Positive deltas spawn fresh soldiers, negative deltas remove highest IDs. Overflow gives no coins or hidden benefits. Zero or negative gates are avoidable with visible alternative; do not force an unavoidable elimination. Gate events include station ID, lane, before/after counts. Mark gate used even when cap prevents increase. Simultaneous gate and combat order below. Optional rescue pickups add fixed recruits only if anchor crosses X band at marker; same cap; MVP authoring can omit all pickups (03 templates use none).

## 4. Combat specification

Auto-fire begins immediately after countdown. Each living soldier uses weapon stats from 04. Each soldier has an integer cooldown: decrement toward zero once per tick, fire when zero and an eligible target exists, then reset to intervalTicks so consecutive fire ticks differ exactly by intervalTicks (actual fire rate = 30/intervalTicks). At spawn, first eligible shot is staggered by soldier ID modulo intervalTicks; cooldown progresses even with no target; once ready, fire when target exists. All shots are deterministic hitscan with visual tracers, not physics bullets. Target must be alive, within forward/arena firing range and lateral corridor tolerance 350 cm relative to soldier. In approach, target ahead of soldier (Z>=soldier Z); arena same restriction for regular enemies, which stop on contact. Candidate sort: squared integer distance, then enemy ID ascending. No random crit, spread or headshot in MVP. Damage subtract integer HP; no negative health; overkill does not transfer except explicit splash.

Weapon modes: SINGLE targets one; PIERCE2 targets primary and next eligible enemy within 45 cm of the segment extending through primary to range end; secondary 60% floored damage; SPLASH targets primary + up to 3 additional enemies within 120 cm of primary, half damage floored; no friendly fire. Primary killed during shot cannot be targeted again; sorted stable selection. No weapon knockback in authoritative gameplay; particles and animation are cosmetic.

Enemy movement: advance toward nearest live soldier using fixed-point axis movement (X then Z with per-axis caps; no normalized floats); target tie by ID. Enemy cannot pass contacted soldier toward negative Z; stop when distance ≤ collision radius sum + enemy reach. Attack at cooldown interval when in reach; first contact attack after full interval, reset when target leaves reach. At corridor edges clamp X. Enemies attack individually; bosses use their defined patterns and telegraphs (03). No damage from visual projectile. Obstacles: each named hazard applies its documented integer damage once per intersecting soldier as soldier crosses obstacle Z, with X band and radius intersection; never attack scenery. Enemy separation is cosmetic or deterministic optional after benchmark; do not change path per graphics tier.

### Regular enemy catalog (canonical base values)

| ID | Enemy | HP | Speed cm/s X/Z | Damage | Attack ticks | Reach cm |
|---|---|---:|---|---:|---:|---:|
| E1 | Walker | 45 | 80/150 | 10 | 30 | 15 |
| E2 | Runner | 32 | 180/300 | 8 | 24 | 10 |
| E3 | Brute | 150 | 55/90 | 24 | 45 | 25 |
| E4 | Armored | 200 | 65/110 | 18 | 36 | 15 |
| E5 | Crawler | 55 | 130/200 | 12 | 24 | 10 |
| E6 | Spitter | 85 | 90/120 | 15 | 60 | 200 |
| E7 | Berserker | 120 | 160/245 | 20 | 30 | 20 |
| E8 | Mutant | 280 | 75/135 | 30 | 54 | 30 |

All regular enemy radii 28 cm (E3/E4/E8 42 cm). Spitter telegraph 15 ticks before attack; cancels if target leaves range. No armor formula beyond HP at MVP. Enemy HP scales by level multiplier H in 03, floor(baseHP*H/100), min 1; damage unchanged unless a versioned balance change is approved. Attack range uses radius + reach. Speed movement uses integer remainder per axis, max speed caps. Spawn ahead +1800 cm at wave marker in pattern; no behind-player spawns. Approach enemies left behind due to route advance must not be erased for score: if enemy Z < anchorZ−1200 cm and no longer contact, escape (removed, not killed); at extraction remove only those already classified escaped. Arena spawn locations always ahead. Bosses are defined in 03.

## 5. Authoritative tick ordering

At tick t: (1) sample input and move anchor/formation; (2) process crossed gates in ascending station Z and hazard intersections in stable ID order; (3) enqueue/spawn due waves (cap and FIFO per 03); (4) update enemy movement/telegraphs; (5) resolve soldier shots ascending soldier ID, select live targets at each shot; (6) resolve attacks of still-live enemies and bosses ascending IDs; (7) remove dead/escaped, update counters and objective; (8) evaluate loss then win, update digest/checkpoint. A killed enemy cannot attack later same tick. If cap hit, spawn debt waits; no unbounded backlog. No device wall clock, physics floats, GPU, animation callbacks or Math.random in sim. Initial seed and pinned manifest drive deterministic patterns; 07 specifies PRNG and replay serialization.

## 6. Results and score

Track kills (regular), boss defeats, gates, surviving soldiers, active ticks and outcome. Score = 10×regular kills + 500×boss defeats + 20×survivors + max(0, 5400−activeTicks) div 30 for wins; no leaderboard placement for losses. Score is never currency. Challenge uses fixed L configuration and W loadout independent of owned purchases. Standard campaign best score shown privately. Award coins only per 04, not per gate or score. Score calculated server-side from validated run. Stars (campaign wins only): 1 for win, +1 for ≥8 survivors, +1 for activeTicks≤level par ticks (03); stars cosmetic, no reward multiplication. Challenge rank ties by earliest accepted timestamp then run ID. No cash prizes.

## 7. Balance and accessibility rules

Free progression test: all levels winnable via W01 and earned-coin upgrades at their unlock levels; no required purchase. Simulate baseline strategy and perfect/poor gate paths; human-test with novices. Do not use paid items to set unbeatable enemy HP. Difficulty rises via authored composition, not hidden purchase-based scaling. Display damage/rate/mode/range; no fake rarity probability. Screen shake reduced/off option, no strobe, no gore, distinct shape/sign labels beyond color, volume sliders. Pause allowed without punishment within expiry. No random monetized rewards. Never show a store modal on loss without player request.

## 8. Acceptance cases

- GD-T01: N=7, ×1.5 →10; N=23,+5→24; N=1,−1→loss; X=0 selects right; station triggers once.
- GD-T02: same pinned manifest/seed/inputs produce same outcome, exact HP/kills/score/ticks in browser and Node; frame rate does not affect result.
- GD-T03: a shot kills an enemy on attack tick; enemy does not damage soldier; simultaneous last soldier death defeats win.
- GD-T04: user drags, releases, switches to keyboard; speed cannot exceed cap; pause for 10s adds zero ticks.
- GD-T05: enemy cap holds during bursts; delayed waves remain accounted; no victory with debt.
- GD-T06: all three quality tiers reproduce identical input-log outcome; show no misleading gate collisions.
- GD-T07: verify splash and pierce bounds, stable tie-breaks, no duplicate damage; recruits only from legitimate stations.
- GD-T08: L01 is understandable by eight of ten testers; each level has documented free path and three-star feasibility before release.


## Amendment A1 (13 Dec 2026): horde mode
The founder's Core Gameplay Correction Directive replaces discrete waves with a continuous, deterministic horde, makes soldiers fire continuously, and widens the formation. Normative details: docs/adr/0006-horde-mode.md (SIM_VERSION 0.3.0). Where this document conflicts with ADR-0006, ADR-0006 wins.

Amendment (14 Dec 2026, quality directive): zombies no longer steer toward the squad from afar. Each walks its own lane at its own pace with a gentle sway, spawns across the full road width, and only turns toward a soldier inside a close engagement box; crawlers and sprinters pursue from 15 m. Normative details: docs/adr/0008-crowd-movement.md (SIM_VERSION 0.4.0).
