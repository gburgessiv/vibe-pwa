import { describe, expect, it } from 'vitest';
import { createRng } from './rng.ts';

describe('createRng (Mulberry32)', () => {
  it('matches golden Mulberry32 vectors and differs across seeds', () => {
    const zero = createRng(0);
    expect([zero.nextUint32(), zero.nextUint32(), zero.nextUint32()]).toEqual([
      1144304738, 1416247, 958946056,
    ]);

    const a = createRng(42);
    const b = createRng(42);
    const c = createRng(43);

    const seqA = [a.nextUint32(), a.nextUint32(), a.nextUint32()];
    expect(seqA).toEqual([2581720956, 1925393290, 3661312704]);
    expect([b.nextUint32(), b.nextUint32(), b.nextUint32()]).toEqual(seqA);
    expect([c.nextUint32(), c.nextUint32(), c.nextUint32()]).not.toEqual(seqA);
  });

  it('reports and restores exact state via getSeed/setSeed', () => {
    const rng = createRng(12345);
    expect(rng.getSeed()).toBe(12345);

    const first = rng.nextInt(100);
    const saved = rng.getSeed();
    expect(saved).not.toBe(12345);

    const expectedNext = rng.next();
    const expectedInt = rng.nextInt(1000);
    const expectedRange = rng.nextRange(-5, 5);
    const expectedShuffle = rng.shuffle([1, 2, 3, 4, 5, 6]);

    rng.setSeed(saved);
    expect(rng.getSeed()).toBe(saved);
    expect(rng.next()).toBe(expectedNext);
    expect(rng.nextInt(1000)).toBe(expectedInt);
    expect(rng.nextRange(-5, 5)).toBe(expectedRange);
    expect(rng.shuffle([1, 2, 3, 4, 5, 6])).toEqual(expectedShuffle);

    rng.setSeed(12345);
    expect(rng.nextInt(100)).toBe(first);
  });

  it('wraps negative, overflowing, and zero seeds to uint32 in both createRng and setSeed', () => {
    const neg = createRng(-1);
    const max = createRng(0xffff_ffff);
    expect(neg.getSeed()).toBe(0xffff_ffff);
    expect(neg.nextUint32()).toBe(max.nextUint32());

    const overflow = createRng(0x1_0000_0005);
    const small = createRng(5);
    expect(overflow.getSeed()).toBe(5);
    expect(overflow.nextUint32()).toBe(small.nextUint32());

    // State addition wraps cleanly past uint32 max.
    const wrapSeed = (0x1_0000_0000 - 0x6d2b79f5) >>> 0;
    const wrapping = createRng(wrapSeed);
    wrapping.nextUint32();
    expect(wrapping.getSeed()).toBe(0);

    wrapping.setSeed(-1);
    expect(wrapping.getSeed()).toBe(0xffff_ffff);
    wrapping.setSeed(0x1_0000_0005);
    expect(wrapping.getSeed()).toBe(5);
  });

  it('keeps outputs inside integer and float bounds including endpoints', () => {
    const rng = createRng(99);
    const seenRange = new Set<number>();
    for (let i = 0; i < 200; i += 1) {
      const f = rng.next();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);

      const u = rng.nextUint32();
      expect(Number.isInteger(u)).toBe(true);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThanOrEqual(0xffff_ffff);

      const k = rng.nextInt(7);
      expect(Number.isInteger(k)).toBe(true);
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThan(7);

      const r = rng.nextRange(-3, 4);
      expect(Number.isInteger(r)).toBe(true);
      expect(r).toBeGreaterThanOrEqual(-3);
      expect(r).toBeLessThanOrEqual(4);
      seenRange.add(r);
    }

    expect(seenRange.has(-3)).toBe(true);
    expect(seenRange.has(4)).toBe(true);
    expect(rng.nextInt(1)).toBe(0);
    expect(rng.nextRange(5, 5)).toBe(5);
    expect(rng.nextRange(0, 0)).toBe(0);

    const negRange = rng.nextRange(-10, -5);
    expect(negRange).toBeGreaterThanOrEqual(-10);
    expect(negRange).toBeLessThanOrEqual(-5);

    const fullUint32 = rng.nextInt(0x1_0000_0000);
    expect(fullUint32).toBeGreaterThanOrEqual(0);
    expect(fullUint32).toBeLessThanOrEqual(0xffff_ffff);
  });

  it('shuffles without mutating input and handles edge cases', () => {
    const rng = createRng(123);
    const empty: number[] = [];
    const single = [42];
    const seedBefore = rng.getSeed();
    expect(rng.shuffle(empty)).toEqual([]);
    expect(rng.shuffle(empty)).not.toBe(empty);
    expect(rng.shuffle(single)).toEqual([42]);
    expect(rng.shuffle(single)).not.toBe(single);
    expect(rng.getSeed()).toBe(seedBefore);

    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const shuffled = rng.shuffle(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(shuffled).not.toBe(input);
    expect(shuffled).not.toEqual(input);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(input);
  });

  it('rejects invalid bounds and spans exceeding 32-bit entropy', () => {
    const rng = createRng(7);
    for (const badMax of [
      0,
      -0,
      -2,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      0x1_0000_0001,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(() => rng.nextInt(badMax)).toThrow(RangeError);
    }

    expect(() => rng.nextRange(5, 4)).toThrow(RangeError);
    expect(() => rng.nextRange(1.5, 4)).toThrow(RangeError);
    expect(() => rng.nextRange(1, 4.5)).toThrow(RangeError);
    expect(() => rng.nextRange(Number.NaN, 4)).toThrow(RangeError);
    expect(() => rng.nextRange(1, Number.NaN)).toThrow(RangeError);
    expect(() => rng.nextRange(0, 0x1_0000_0000)).toThrow(RangeError);
    expect(() => rng.nextRange(0, Number.MAX_SAFE_INTEGER)).toThrow(RangeError);
    expect(() =>
      rng.nextRange(Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    ).toThrow(RangeError);
  });
});
