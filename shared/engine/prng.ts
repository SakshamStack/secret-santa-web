import { randomInt } from 'crypto';

/**
 * Function returning an integer in [0, maxExclusive).
 */
export type RandomIntFn = (maxExclusive: number) => number;

/**
 * Default cryptographically strong RNG backed by Node's crypto.randomInt.
 */
export const cryptoRandomInt: RandomIntFn = (maxExclusive: number): number => {
  if (maxExclusive <= 1) return 0;
  return randomInt(0, maxExclusive);
};

/**
 * Creates a deterministic Mulberry32 PRNG for reproducible unit tests.
 */
export function createSeededRng(seed: number): RandomIntFn {
  let state = seed >>> 0;
  return (maxExclusive: number): number => {
    if (maxExclusive <= 1) return 0;
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const float = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.floor(float * maxExclusive);
  };
}

/**
 * Returns a Fisher-Yates shuffled copy of an array.
 */
export function shuffleArray<T>(items: readonly T[], rng: RandomIntFn = cryptoRandomInt): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}
