import { describe, expect, it } from 'vitest';
import {
  decodeBlocks,
  decodePuzzleEntry,
  encodeBlocks,
  encodePuzzleEntry,
} from './format.ts';
import type { Block } from './types.ts';

describe('brick-shuffle format', () => {
  const target: Block = { x: 1, y: 2, length: 2, orientation: 'h' };
  const b1: Block = { x: 3, y: 0, length: 3, orientation: 'v' };
  const b2: Block = { x: 0, y: 0, length: 2, orientation: 'h' };
  const b3: Block = { x: 0, y: 4, length: 3, orientation: 'h' };
  const b4: Block = { x: 5, y: 2, length: 2, orientation: 'v' };
  const b5: Block = { x: 4, y: 5, length: 2, orientation: 'h' };
  const sampleBlocks: Block[] = [target, b1, b2, b3, b4, b5];

  it('round-trips all block kinds canonically including cell y (34) covering cell 35', () => {
    const withCornerZ: Block[] = [target, b1, b2, b3, b4, b5];
    const encodedA = encodeBlocks(withCornerZ);
    const reordered: Block[] = [target, b4, b3, b1, b5, b2];
    const encodedB = encodeBlocks(reordered);

    expect(encodedA).toBe(encodedB);
    expect(encodedA).toHaveLength(withCornerZ.length * 2);

    const decoded = decodeBlocks(encodedA);
    expect(decoded[0]).toEqual(target);
    expect(decoded).toHaveLength(withCornerZ.length);
    for (const block of withCornerZ) {
      expect(decoded).toContainEqual(block);
    }

    // Single-cell anchor at index 35 ('z') is impossible for len >= 2, verify rejected.
    expect(() => decodeBlocks('hchz')).toThrow();
    // Anchor at index 34 ('y') = (4,5) horizontal len 2 covers (4,5)-(5,5)
    expect(decodeBlocks('hchy')).toEqual([
      { x: 0, y: 2, length: 2, orientation: 'h' },
      { x: 4, y: 5, length: 2, orientation: 'h' },
    ]);
  });

  it('canonicalizes blocks inside decodePuzzleEntry so indices match encoded', () => {
    const nonCanonical = '5:hcvfv0';
    const puzzle = decodePuzzleEntry(nonCanonical);
    expect(puzzle.par).toBe(5);
    expect(puzzle.encoded).toBe('hcv0vf');
    expect(puzzle.blocks).toEqual(decodeBlocks(puzzle.encoded));
  });

  it('round-trips puzzle entries with par', () => {
    const entry = encodePuzzleEntry(14, sampleBlocks);
    expect(entry).toMatch(/^14:/);

    const puzzle = decodePuzzleEntry(entry);
    expect(puzzle.par).toBe(14);
    expect(puzzle.encoded).toBe(encodeBlocks(sampleBlocks));
    expect(puzzle.blocks).toHaveLength(sampleBlocks.length);
  });

  it('round-trips 1x1 and 1x3 target bricks and rejects 1x1 non-target blockers', () => {
    const target1: Block[] = [
      { x: 5, y: 2, length: 1, orientation: 'h' },
      { x: 0, y: 0, length: 2, orientation: 'v' },
    ];
    const encoded1 = encodeBlocks(target1);
    expect(encoded1).toBe('thv0');
    expect(decodeBlocks(encoded1)).toEqual(target1);
    expect(decodePuzzleEntry(`7:${encoded1}`).blocks).toEqual(target1);

    const target3: Block[] = [
      { x: 0, y: 2, length: 3, orientation: 'h' },
      { x: 3, y: 1, length: 2, orientation: 'v' },
    ];
    const encoded3 = encodeBlocks(target3);
    expect(encoded3).toBe('Hcv9');
    expect(decodeBlocks(encoded3)).toEqual(target3);
    expect(decodePuzzleEntry(`8:${encoded3}`).blocks).toEqual(target3);

    // Non-target length-1 bricks must be rejected.
    expect(() =>
      encodeBlocks([
        { x: 0, y: 2, length: 2, orientation: 'h' },
        { x: 0, y: 0, length: 1, orientation: 'h' },
      ]),
    ).toThrow();
    expect(() => decodeBlocks('hct0')).toThrow();

    // Vertical length-1 target and out-of-bounds 1x3 target must be rejected.
    expect(() =>
      encodeBlocks([{ x: 0, y: 2, length: 1, orientation: 'v' }]),
    ).toThrow();
    expect(() =>
      encodeBlocks([{ x: 4, y: 2, length: 3, orientation: 'h' }]),
    ).toThrow();
    expect(() => decodeBlocks('Hg')).toThrow();
  });

  it('rejects malformed encodings, invalid targets, bounds errors, and overlaps', () => {
    for (const bad of ['', 'h', 'x0', 'hZ', 'v0', 'h0', 'H0', 't0', 'h5']) {
      expect(() => decodeBlocks(bad)).toThrow();
    }

    // Overlapping decoded blocks (target at (0,2)-(1,2) and vertical at (1,1)-(1,2))
    expect(() => decodeBlocks('hcv7')).toThrow();

    // Target block 0 wrong orientation / length / row / bounds
    expect(() =>
      encodeBlocks([{ x: 0, y: 2, length: 4 as 2, orientation: 'h' }]),
    ).toThrow();
    expect(() =>
      encodeBlocks([{ x: 0, y: 2, length: 2, orientation: 'v' }]),
    ).toThrow();
    expect(() =>
      encodeBlocks([{ x: 0, y: 1, length: 2, orientation: 'h' }]),
    ).toThrow();
    expect(() =>
      encodeBlocks([{ x: 5, y: 2, length: 2, orientation: 'h' }]),
    ).toThrow();
    expect(() => encodeBlocks([])).toThrow();

    // Non-integer / negative / vertical OOB / invalid runtime length or orientation
    expect(() =>
      encodeBlocks([
        { x: 0, y: 2, length: 2, orientation: 'h' },
        { x: 1.5, y: 0, length: 2, orientation: 'h' },
      ]),
    ).toThrow();
    expect(() =>
      encodeBlocks([
        { x: 0, y: 2, length: 2, orientation: 'h' },
        { x: -1, y: 0, length: 2, orientation: 'h' },
      ]),
    ).toThrow();
    expect(() =>
      encodeBlocks([
        { x: 0, y: 2, length: 2, orientation: 'h' },
        { x: 4, y: 0, length: 3, orientation: 'h' },
      ]),
    ).toThrow();
    expect(() =>
      encodeBlocks([
        { x: 0, y: 2, length: 2, orientation: 'h' },
        { x: 0, y: 4, length: 3, orientation: 'v' },
      ]),
    ).toThrow();
    expect(() =>
      encodeBlocks([
        { x: 0, y: 2, length: 2, orientation: 'h' },
        {
          x: 0,
          y: 0,
          length: Number.NaN as 2,
          orientation: 'h',
        },
      ]),
    ).toThrow();
    expect(() =>
      encodeBlocks([
        { x: 0, y: 2, length: 2, orientation: 'h' },
        { x: 1, y: 1, length: 2, orientation: 'v' },
      ]),
    ).toThrow();

    // Invalid par / entry format
    for (const badPar of [
      0,
      -3,
      2.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(() => encodePuzzleEntry(badPar, sampleBlocks)).toThrow(RangeError);
    }
    for (const badEntry of [
      '0:hc',
      '05:hc',
      'abc:hc',
      '5:',
      '5',
      '5:hc:1',
      ' 5:hc',
      '9007199254740992:hc',
      '5:h0',
      '5:hcv7',
    ]) {
      expect(() => decodePuzzleEntry(badEntry)).toThrow();
    }
  });
});
