# ADR-0001: Squad/enemy contact during approach

Status: Proposed (spike default, needs founder approval) · 2026-12-13

## Context
02 §2/§4 forces the squad forward at 500 cm/s and says an enemy "cannot pass a contacted soldier toward negative Z", but never says what happens when the squad runs into an enemy. G0 review item #1.

## Options
1. Enemies block the squad (forward motion stops). Changes run length and par; breaks the "always advancing" feel.
2. Overlap allowed (purely cosmetic). Enemies visually pass through soldiers.
3. **Push:** the squad is never blocked; an enemy that laterally overlaps its target soldier and is not behind it is carried forward to sit exactly at body contact distance (enemy radius + soldier radius) in front of that soldier.

## Decision (proposed)
Option 3. Enemies also never block lateral steering. Implemented in `packages/sim/src/sim.ts` step (4).

## Impact and tests
Contacting enemies stay in attack reach while the squad advances, so contact damage happens as designed. Escapes only count enemies not in contact. Covered by golden replays; re-tune at G2 if playtests disagree.
