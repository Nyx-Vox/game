# 03 — Level and World Design Document (LDD)

**BREAKLINE · v0.1.0 · Proposed**  
Canonical campaign content specification; data is a starting balance sheet and requires playtests. 02 defines mechanics, 04 weapons, 05 art. Levels are authored, not procedurally infinite.

> **ADR-0010 amendment (14 Dec 2026, founder directive).** Level content is a timeline consumed at 350 cm/s (ADR-0010). Station and barricade z values are timeline positions; on screen they roll toward the fixed line at 4 m/s. Hazards are now barricades with an x span (`BARRICADE_SETS`), not lane hazards. The finale wave is capped at 160 zombies. Balance v3 is retuned for the frontline (see ADR-0010); route lengths are unchanged.

## 1. Worlds and visual progression

| World | Levels | Location / mood | Visual signature | Mechanical emphasis |
|---|---|---|---|---|
| A | L01–L10 | Evacuation corridor, damaged streets and elevated bridge | Daylight, barricades, blue-gray concrete, orange warning signs | Steering, addition, multiplication, walkers/runners |
| B | L11–L20 | Desert quarantine base | Warm dusk, sand, hangars, floodlights | Armored enemies, split hazards, ranged attacks |
| C | L21–L30 | Industrial research zone | Overcast cyan/steel, pipelines, laboratories | Mixed waves, higher density, berserkers/mutants, boss combinations |

Each world reuses modular 20 m tiles, seamless transitions, visible lane markings, non-colliding scenery outside the corridor. Extraction zone begins at route end; keep a clear firing corridor and readable silhouettes. Original environments only. No mandatory jumps, doors or precision platforming. Terrain is flat in sim; apparent slopes decorative.

## 2. Authoring schema and placement

Level manifest fields: `levelId`, `worldId`, `revision`, `routeLengthCm`, `parTicks`, `hpPct`, `gateSet`, `waveSet`, `hazardSet`, `bossId|null`, `assetBundleId`, `seed`, `rewardTier`, `unlockAfter`. Release manifest pins exact expanded station/wave data and asset hashes. Distances are `floor(routeLengthCm * percent / 100)`; distinct station order validated. L01 uses 4 waves/gates like other levels, with onboarding text at 0–10%. Standard stations at 18%, 36%, 56%, 76%. First waves at 25%, 44%, 64%, 84%; spawn +1800 cm ahead of anchor, in front of route end where needed; arena may extend beyond route end. Last wave must have ≥6 s before extraction. Use deterministic pattern (slot k X = [-300,-180,-60,60,180,300][(k+rotation)%6]; Z = anchorZ+1800+120*floor(k/6), cm; rotation from seeded PRNG once per batch). Spawn FIFO, at most 12/tick, max 120 live regulars, queue max 240; reject content that exceeds debt cap in scripted slow-clear test. If cap remains, pause release of debt, never silently drop enemies. At arena entry add fifth wave after 30 ticks for nonboss levels; boss levels instead spawn one boss at Z=anchorZ+1600,X=0 after 30 ticks. Arena time 1350 ticks; clear all live and queued regulars and boss if present. No spawn after objective completion; all scripted waves must have occurred before win. Escape rules 02; arena enemies never marked escaped solely due to movement as anchor stationary.

## 3. Gate, wave and hazard templates (expand to explicit JSON)

Notation L/R pair at four stations. `x1.5` means 3/2 rational, not float. Both lane signs visible; recommended free path alternates left/right. All numbers below deterministic.

| Set | S1 left / right | S2 left / right | S3 left / right | S4 left / right |
|---|---|---|---|---|
| G1 | +4 / +1 | +2 / ×2 | +5 / −2 | ÷2 / +4 |
| G2 | +5 / −1 | +2 / ×2 | +6 / ÷2 | −4 / ×2 |
| G3 | +6 / +2 | −3 / ×2 | ×1.5 / +1 | ÷2 / +7 |
| G4 | +7 / +1 | ÷2 / ×2 | +7 / −4 | +2 / ×1.5 |
| G5 | +8 / −1 | +2 / ×2 | ×1.5 / ÷3 | −6 / +8 |
| G6 | +8 / +2 | −4 / ×2 | +9 / ÷2 | ÷3 / ×2 |

Wave sets list base quantities per batch; E1–E8 in 02. Multiplier Q applies to each listed count with floor and min 1; not to boss summons. W1–W5 columns correspond four approach waves and arena wave on nonboss levels. Boss replaces W5 entirely. HP multiplier separate in level table. At most 12 spawns/tick.

| Set | W1 | W2 | W3 | W4 | W5 |
|---|---|---|---|---|---|
| A | 8E1 | 10E1+3E2 | 12E1+4E2 | 15E1+5E2 | 10E1+4E2 |
| B | 10E1+4E2 | 12E1+2E3 | 10E2+3E3 | 18E1+6E2 | 12E1+4E3 |
| C | 10E1+5E2 | 8E2+4E4 | 12E1+5E3 | 10E2+5E4 | 8E1+6E3 |
| D | 12E1+6E5 | 8E2+5E4 | 10E5+4E6 | 16E1+6E4+3E6 | 10E5+4E6 |
| E | 10E2+8E5 | 12E4+4E6 | 12E2+6E7 | 10E5+8E7+3E6 | 8E4+6E7 |
| F | 12E2+8E7 | 12E4+5E8 | 10E5+8E6+5E8 | 12E7+8E4+5E8 | 10E7+6E8 |

Hazards: H0 none; H1 low barricade at 48% X[-400,-100], 25 HP; H2 H1 + debris at 69% X[100,400], 30 HP; H3 at 30% X[100,400] 30 HP and 68% X[-400,-100] 35 HP; H4 at 31% X[-400,-120] 35 HP and 67% X[120,400] 40 HP and 90% X[-400,-150] 25 HP. Visual width includes soldier radius; remaining safe side can fit entire three-column formation. Warn 2 s before crossing, no hidden or moving hazards in MVP. At damage event apply to each intersecting soldier only once. Check feasible route within 600 cm/s lateral speed; hazards never on gate station. H0 for L01–L03.

## 4. Campaign level schedule (30 explicit configurations)

`Len` in meters; `H/Q` integer percent; `Par` active seconds converted to ticks; `Tier` reward formula (04); seed = 1000+level number, fixed for standard campaign; unlock level n after verified win n−1. L01 unlocked initially; guest may play through L03. Challenge separate. Boss parameters below. Default arena timeout 45s.

| Level | World | Len | Gate | Waves | H/Q | Hazard | Boss | Par s | Tier | Purpose |
|---|---|---:|---|---|---|---|---|---:|---:|---|
| L01 | A | 300 | G1 | A | 70/65 | H0 | — | 80 | 1 | Learn drag, auto-fire, + and × |
| L02 | A | 310 | G1 | A | 80/75 | H0 | — | 83 | 1 | Count preservation |
| L03 | A | 320 | G2 | A | 85/85 | H0 | — | 85 | 1 | Avoid negative gate |
| L04 | A | 330 | G2 | B | 90/80 | H1 | — | 88 | 1 | First obstacle, brutes |
| L05 | A | 340 | G2 | B | 95/90 | H1 | — | 90 | 1 | Mixed speed waves |
| L06 | A | 350 | G3 | B | 100/90 | H1 | B1 | 100 | 2 | First boss |
| L07 | A | 350 | G3 | B | 105/100 | H2 | — | 96 | 1 | Side switching |
| L08 | A | 360 | G3 | C | 105/90 | H2 | — | 98 | 1 | Armored targets |
| L09 | A | 370 | G4 | C | 110/100 | H2 | — | 100 | 1 | Sustained density |
| L10 | A | 380 | G4 | C | 115/105 | H2 | — | 103 | 1 | World mastery |
| L11 | B | 350 | G3 | D | 110/85 | H1 | — | 96 | 2 | Introduce crawlers/spitters |
| L12 | B | 360 | G4 | D | 115/90 | H2 | B2 | 106 | 2 | Dodge ranged telegraphs |
| L13 | B | 370 | G4 | D | 120/100 | H2 | — | 103 | 2 | Ranged priority positioning |
| L14 | B | 380 | G4 | D | 125/105 | H3 | — | 105 | 2 | Alternating hazards |
| L15 | B | 390 | G5 | D | 125/110 | H3 | — | 107 | 2 | Dense corridor |
| L16 | B | 400 | G5 | E | 125/85 | H3 | — | 110 | 2 | Berserker introduction |
| L17 | B | 410 | G5 | E | 130/90 | H3 | — | 112 | 2 | Formation protection |
| L18 | B | 420 | G5 | E | 130/95 | H3 | B3 | 121 | 2 | Lane sweep boss |
| L19 | B | 420 | G6 | E | 135/105 | H3 | — | 115 | 2 | Faster gate decisions |
| L20 | B | 430 | G6 | E | 140/110 | H3 | — | 117 | 2 | World mastery |
| L21 | C | 400 | G5 | F | 135/75 | H2 | — | 110 | 3 | Mutant introduction |
| L22 | C | 410 | G5 | F | 140/80 | H3 | — | 112 | 3 | Multiple tank enemies |
| L23 | C | 420 | G6 | F | 145/85 | H3 | — | 115 | 3 | Density control |
| L24 | C | 430 | G6 | F | 145/90 | H3 | B4 | 125 | 3 | Summoner boss |
| L25 | C | 440 | G6 | F | 150/95 | H4 | — | 119 | 3 | Late hazard |
| L26 | C | 450 | G6 | F | 155/100 | H4 | — | 121 | 3 | Mixed heavy waves |
| L27 | C | 460 | G6 | F | 160/105 | H4 | — | 124 | 3 | Endurance |
| L28 | C | 470 | G6 | F | 165/110 | H4 | — | 126 | 3 | High density |
| L29 | C | 480 | G6 | F | 170/115 | H4 | — | 129 | 3 | Final rehearsal |
| L30 | C | 480 | G6 | F | 175/120 | H4 | B5 | 135 | 3 | Campaign finale |

## 5. Bosses and arena behavior

Boss HP listed fixed (not level HP scaling). Boss radius 85 cm; moves Z 80 cm/s toward nearest live soldier, X 60 cm/s, contact reach 50 cm, contact attack 20 HP every 45 ticks; damage and timing integer. Boss attack patterns replace contact attack on telegraph/strike ticks; telegraph 30 ticks, deterministic first pattern at boss age 90 ticks, repeat interval below. At strike apply listed damage to soldiers in marked region, based on current position. Attack region fixed at telegraph start (no last-frame tracking), clipped to corridor. Stop pattern if boss dies. Spawned adds count toward regular cap, use base level HP multiplier, same FIFO; summons occur once at threshold crossing (if multiple thresholds crossed same tick, both queue ordered). Boss does not despawn. Must clear summons to win.

| Boss | Name | HP | Special interval | Pattern |
|---|---|---:|---:|---|
| B1 | Breaker | 1200 | 120 ticks | Mark anchor-centered 160 cm-wide lane; strike 25 HP; no adds |
| B2 | Venom | 2100 | 120 | Mark 240 cm lane; 30 HP; at 50% HP summon 4 E2 |
| B3 | Ironhide | 3300 | 105 | Alternate left/right half track (first left); 35 HP; at 50% 4 E3 |
| B4 | Broodkeeper | 4800 | 105 | Anchor-centered 260 cm lane, 35 HP; at 75% and 35% each 6 E5 + 2 E6 |
| B5 | Colossus | 7200 | 90 | Alternate centered 280 cm and opposite-half lane based on anchor at telegraph; 40 HP; 75%: 4 E7, 35%: 2 E8+4 E7 |

A clear escape path must exist from any normal anchor position given one-second warning, speed cap and formation width; test exact bound for every pattern and arena combination. If contact overlap or spawn timing makes dodge impossible, change content version before release, not hidden player-specific immunity.

## 6. Daily challenge

UTC day selects rotating authored level from L04–L10 using day index modulo 7; same seed derived from day index, W05 fixed, starting one soldier, fixed rules/content version for entire day. Any authenticated eligible player who has completed L03 can enter, regardless of W05 ownership. Unlimited attempts within rate limits; first verified win per day grants 30 coins (04); best score ranked. Campaign purchase advantages disabled. No challenges for guests or cash rewards. At day rollover runs may finish within expiry but rank under original day; board read-only thereafter. Release cannot change daily version mid-day unless safety disable, which invalidates affected day and notifies players.

## 7. Authoring QA and progression

Generate versioned JSON from table (not runtime procedural randomization); content validator checks unique IDs, valid gates/denominators, reachability, distance, lane labels, enemy references, cap, timer, boss assets and par bounds. Produce headless scripted baseline free-loadout trace for every level; require at least one legitimate no-payment win on first-release economy path. Produce manual QA run for all 30 and physical-device samples per world. L01–L03 target novice completion; if telemetry shows repeated blocker, use new balance release, not live mutation of pinned levels. Confirm at least one achievable three-star path per level; revise par if not. Loss rate and enemy counts reviewed per cohort. Boss telegraph contrast and avoidance tested with reduced motion enabled. Document known failures and block release for impossible progression.


## Amendment A1 (13 Dec 2026): horde mode
The founder's Core Gameplay Correction Directive replaces discrete waves with a continuous, deterministic horde, makes soldiers fire continuously, and widens the formation. Normative details: docs/adr/0006-horde-mode.md (SIM_VERSION 0.3.0). Where this document conflicts with ADR-0006, ADR-0006 wins.

Amendment (14 Dec 2026, quality directive): zombies no longer steer toward the squad from afar. Each walks its own lane at its own pace with a gentle sway, spawns across the full road width, and only turns toward a soldier inside a close engagement box; crawlers and sprinters pursue from 15 m. Normative details: docs/adr/0008-crowd-movement.md (SIM_VERSION 0.4.0).
