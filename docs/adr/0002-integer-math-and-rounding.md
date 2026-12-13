# ADR-0002: Integer-only sim math and floor semantics

Status: Accepted for spike · 2026-12-13

## Context
02 uses "floor" everywhere, but lateral enemy movement and remainder accumulators can be negative, where `Math.floor` and truncation (`|0`, `Math.trunc`) differ. Any mismatch breaks browser/Node replay parity (G0 review #2).

## Decision
- All sim division goes through `floorDiv(a, b)` in `packages/sim/src/fixed.ts` (rounds toward negative infinity; positive divisor only).
- ESLint forbids in `packages/sim/src` (except `fixed.ts`): the `/` and `**` operators, float literals, `Math.random/sqrt/sin/cos/round/floor/trunc/...`, and `Date`, `performance`, timers, DOM globals.
- Distances are compared as squared integers. PIERCE2 uses integer cross/dot products.
- Digest: FNV-1a 32-bit over canonical integer state every 300 ticks (debug aid only; the server recomputes, it never trusts a client digest). SHA-256 can replace it at G5.

## Evidence
61 golden replays (all 30 levels x 2 bot styles + a 5,400-tick stress run) give identical results in Node 22 and headless Chrome 158.
