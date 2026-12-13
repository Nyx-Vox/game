/**
 * Integer helpers for the deterministic simulation (ADR-0002).
 * All sim arithmetic goes through these so negative values round the same way
 * in every runtime: floorDiv rounds toward negative infinity, like 02's "floor".
 */

/** floor(a / b) for integers, b > 0. -7/2 -> -4 (not -3 as with truncation). */
export function floorDiv(a: number, b: number): number {
  if (b <= 0 || !Number.isInteger(b)) throw new Error(`floorDiv: bad divisor ${b}`);
  return Math.floor(a / b);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Throws if a value left the safe integer range or became fractional. */
export function assertInt(v: number, what: string): number {
  if (!Number.isSafeInteger(v)) throw new Error(`non-integer sim value for ${what}: ${v}`);
  return v;
}

/**
 * Advance an integer accumulator by speed (units per second) at 30 Hz.
 * Returns [step this tick, new remainder]. Remainder stays in [0, 30).
 */
export function accumulate(rem: number, speedPerSecond: number): [number, number] {
  const total = rem + speedPerSecond;
  const step = floorDiv(total, 30);
  return [step, total - step * 30];
}

/** Truncate an untrusted number (e.g. live pointer input) to an integer; NaN -> 0. */
export function toInt(v: number): number {
  return Number.isFinite(v) ? Math.trunc(v) : 0;
}
