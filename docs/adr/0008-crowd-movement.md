# ADR-0008: Crowd movement (zombies walk their own lanes)

Status: Accepted by founder directive (14 Dec 2026, "Major Gameplay and Visual Quality Correction", item 1). Amends 02 §4 enemy movement and ADR-0006. SIM_VERSION 0.4.0. Needs human playtests.

## Context
Every regular zombie stepped toward the nearest soldier from the moment it entered. When the player steered left, the whole horde slid left with them: the crowd mirrored the squad and read as a formation, not a crowd.

## Decision
1. **Full-width entry.** Horde entries spawn anywhere across the road (x in -340..340 cm, from the level seed).
2. **Own lane, own pace, own sway.** At spawn each regular zombie gets, from a hash of its id: `laneX` = its spawn x, `pace` = 85-115% of its type's forward speed, and a sway `phase`. Outside the engagement box it walks toward the squad along its lane (z decreases by its paced speed) while drifting side to side around the lane on a triangle wave (±45 cm, 96-tick period). Player input never moves it.
3. **Engagement box.** A regular zombie only turns toward a soldier when it is within 450 cm ahead of its nearest soldier and within 150 cm + its radius sideways. Then it closes in as before (02 §4 speeds).
4. **Pursuers.** Crawlers (E5) and sprinters (E7) hunt the nearest soldier from 15 m out. The boss always tracks the squad.
5. **Local separation.** Every other tick, regular zombies that are not latched onto a soldier and whose bodies overlap push apart sideways, up to 6 cm per pass. Their lanes move with the push. Order is a z-then-id sort, so the result is deterministic.
6. Unchanged: the ADR-0001 contact latch and push-ahead, contact attacks, the live cap, the digest rules (`laneX` is now part of the digest).

## Balance (v3 retune)
Lane-walking zombies make far fewer contacts, so with the old tune greedy bots finished every level untouched. `pnpm balance:tune3` now also raises horde HP (up to 400%) as far as the survivor target still holds, and requires the strongest weapon (W15) to clear every level the free path clears.
- Spawns per level never decrease: 148 (L01) -> 468 (L06) -> 607 (L12) -> 829 (L20) -> 1008 (L30).
- `pnpm balance:report`: free path 30/30, W15 30/30, one weapon behind 25/30, W01 only 5/30, poor gates 1/30.
- Validator: stress fixture 144-150 ms p95 (budget 150 ms); real levels under 35 ms.
- Outcomes for bots are close to all-or-nothing: either the squad out-shoots the crowd or it is overrun. Real-player difficulty and attrition must be checked at the G3 playtest.

## Tests
GD-T07: steering hard left vs hard right moves the squad by more than 6 m but moves the mean x of zombies more than 6 m ahead by less than 40 cm; hordes span the full width; overlapping zombie pairs stay under 15%; pace and phase vary.
