/** xorshift32 per 07 §4. Seed 0 is replaced by 0x9E3779B9. */
export const ZERO_SEED_SUBSTITUTE = 0x9e3779b9;

export function normalizeSeed(seed: number): number {
  const s = seed >>> 0;
  return s === 0 ? ZERO_SEED_SUBSTITUTE : s;
}

/** Returns [value, nextState]; both unsigned 32-bit. */
export function xorshift32(state: number): number {
  let x = state >>> 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}
