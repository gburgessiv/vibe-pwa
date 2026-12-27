export interface SeededRng {
  next(): number;
  nextUint32(): number;
  nextInt(max: number): number;
  nextRange(min: number, max: number): number;
  shuffle<T>(items: readonly T[]): T[];
  getSeed(): number;
  setSeed(seed: number): void;
}

const UINT32_MOD = 0x1_0000_0000;

export function randomSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * UINT32_MOD)) >>> 0;
}

/**
 * Deterministic 32-bit Mulberry32 PRNG (algorithm by Tommy Ettinger, 2017;
 * public domain / CC0). Entire state is a single uint32 so `getSeed()` /
 * `setSeed()` rewind exactly.
 */
export function createRng(initialSeed: number): SeededRng {
  let state = initialSeed >>> 0;

  const nextUint32 = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };

  const next = (): number => nextUint32() / UINT32_MOD;

  // Unbiased rejection sampling over 32-bit unsigned outputs (max <= 2^32).
  const nextInt = (max: number): number => {
    if (!Number.isSafeInteger(max) || max <= 0 || max > UINT32_MOD) {
      throw new RangeError(
        `max must be an integer in [1, ${UINT32_MOD}], got ${max}`,
      );
    }
    if (max === UINT32_MOD) {
      return nextUint32();
    }
    const limit = UINT32_MOD - (UINT32_MOD % max);
    let sample = nextUint32();
    while (sample >= limit) {
      sample = nextUint32();
    }
    return sample % max;
  };

  const nextRange = (min: number, max: number): number => {
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max) {
      throw new RangeError(`Invalid integer range: [${min}, ${max}]`);
    }
    const span = max - min + 1;
    if (!Number.isSafeInteger(span) || span > UINT32_MOD) {
      throw new RangeError(
        `Integer range span must be <= ${UINT32_MOD}: [${min}, ${max}]`,
      );
    }
    return min + nextInt(span);
  };

  const shuffle = <T>(items: readonly T[]): T[] => {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = nextInt(i + 1);
      const tmp = out[i];
      out[i] = out[j] as T;
      out[j] = tmp as T;
    }
    return out;
  };

  return {
    next,
    nextUint32,
    nextInt,
    nextRange,
    shuffle,
    getSeed: () => state,
    setSeed: (seed: number) => {
      state = seed >>> 0;
    },
  };
}
