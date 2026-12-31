import { describe, expect, it } from 'vitest';
import { encodeBlocks } from '../format.ts';
import { DIFFICULTY_FILTERS } from '../generator.ts';
import { solvePuzzle } from '../solver.ts';
import { getTargetWinX, type BlockLength, type Difficulty } from '../types.ts';
import { getPuzzle, PUZZLE_PACKS, toPack } from './index.ts';

const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];
const EXPECTED_COUNTS: Record<Difficulty, number> = {
  easy: 200,
  medium: 500,
  hard: 750,
};

describe('prebuilt brick-shuffle puzzle packs', () => {
  it(
    'bundles 200 easy, 500 medium, and 750 hard valid, unique, BFS-verified puzzles',
    { timeout: 60_000 },
    () => {
      const allEncodings = new Set<string>();
      let expectedTotal = 0;

      for (const difficulty of DIFFICULTIES) {
        const pack = PUZZLE_PACKS[difficulty];
        const filter = DIFFICULTY_FILTERS[difficulty];
        const expectedCount = EXPECTED_COUNTS[difficulty];
        expectedTotal += expectedCount;

        expect(pack.version).toBe(1);
        expect(pack.difficulty).toBe(difficulty);
        expect(
          Number.isInteger(pack.seed) &&
            pack.seed >= 0 &&
            pack.seed <= 0xffff_ffff,
        ).toBe(true);
        expect(
          Number.isInteger(pack.nextSeed) &&
            pack.nextSeed >= 0 &&
            pack.nextSeed <= 0xffff_ffff,
        ).toBe(true);
        expect(pack.puzzles).toHaveLength(expectedCount);

        const seenTargetLengths = new Set<BlockLength>();
        for (let i = 0; i < pack.puzzles.length; i += 1) {
          const entry = pack.puzzles[i];
          const puzzle = getPuzzle(difficulty, i);
          const canonical = encodeBlocks(puzzle.blocks);

          expect(puzzle.encoded).toBe(canonical);
          expect(entry).toBe(`${puzzle.par}:${canonical}`);
          expect(allEncodings.has(canonical)).toBe(false);
          allEncodings.add(canonical);

          const target = puzzle.blocks[0];
          expect(target).toBeDefined();
          if (target) {
            seenTargetLengths.add(target.length);
            expect(target.x).toBeLessThanOrEqual(
              Math.min(filter.maxTargetX, getTargetWinX(target.length) - 1),
            );
          }

          expect(puzzle.par).toBeGreaterThanOrEqual(filter.minPar);
          expect(puzzle.par).toBeLessThanOrEqual(filter.maxPar);
          expect(puzzle.blocks.length).toBeGreaterThanOrEqual(filter.minBlocks);
          expect(puzzle.blocks.length).toBeLessThanOrEqual(filter.maxBlocks);

          const solved = solvePuzzle(puzzle.blocks);
          expect(solved.solvable).toBe(true);
          if (solved.solvable) {
            expect(solved.minMoves).toBe(puzzle.par);
          }
        }

        expect(seenTargetLengths).toEqual(new Set(filter.targetLengths));
      }

      expect(allEncodings.size).toBe(expectedTotal);
    },
  );

  it('caches decoded puzzles per difficulty and rejects invalid indices', () => {
    const easy0 = getPuzzle('easy', 0);
    const medium0 = getPuzzle('medium', 0);
    const hard0 = getPuzzle('hard', 0);
    expect(getPuzzle('easy', 0)).toBe(easy0);
    expect(medium0.encoded).not.toBe(easy0.encoded);
    expect(hard0.encoded).not.toBe(easy0.encoded);
    expect(hard0.encoded).not.toBe(medium0.encoded);

    expect(() => getPuzzle('easy', -1)).toThrow('Missing puzzle easy:-1');
    for (const difficulty of DIFFICULTIES) {
      const count = EXPECTED_COUNTS[difficulty];
      expect(() => getPuzzle(difficulty, count)).toThrow(
        `Missing puzzle ${difficulty}:${count}`,
      );
    }
    expect(() => getPuzzle('easy', 0.5)).toThrow('Missing puzzle easy:0.5');
    expect(() => getPuzzle('easy', Number.NaN)).toThrow(
      'Missing puzzle easy:NaN',
    );
    expect(() => getPuzzle('easy', Number.POSITIVE_INFINITY)).toThrow(
      'Missing puzzle easy:Infinity',
    );
  });

  it('validates pack metadata in toPack', () => {
    const valid = {
      version: 1,
      difficulty: 'easy',
      seed: 1,
      nextSeed: 2,
      puzzles: ['5:hev0v1h2h4h9vbvdhmhpHrhv'],
    };
    expect(toPack('easy', valid)).toEqual(valid);
    expect(() => toPack('easy', { ...valid, version: 2 })).toThrow(
      /Invalid easy puzzle pack metadata/,
    );
    expect(() => toPack('easy', { ...valid, difficulty: 'hard' })).toThrow(
      /Invalid easy puzzle pack metadata/,
    );
    expect(() => toPack('easy', { ...valid, puzzles: [] })).toThrow(
      /Invalid easy puzzle pack metadata/,
    );
    expect(() => toPack('easy', { ...valid, seed: -1 })).toThrow(
      /Invalid easy puzzle pack metadata/,
    );
    expect(() => toPack('easy', { ...valid, nextSeed: 0x1_0000_0000 })).toThrow(
      /Invalid easy puzzle pack metadata/,
    );
  });
});
