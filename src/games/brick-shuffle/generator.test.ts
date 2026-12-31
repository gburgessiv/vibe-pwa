import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { parseGeneratorArgs } from '../../../scripts/generate-puzzles.ts';
import { decodePuzzleEntry } from './format.ts';
import { DIFFICULTY_FILTERS, generatePuzzlePack } from './generator.ts';
import { solvePuzzle } from './solver.ts';
import { getTargetWinX, type Difficulty } from './types.ts';

describe('brick-shuffle generator', () => {
  it('generates identical packs deterministically and normalizes uint32 seeds', () => {
    const first = generatePuzzlePack({
      difficulty: 'easy',
      seed: 42,
      count: 2,
    });
    const second = generatePuzzlePack({
      difficulty: 'easy',
      seed: 42,
      count: 2,
    });
    expect(first).toEqual(second);
    expect(first.nextSeed).not.toBe(first.seed);

    const neg = generatePuzzlePack({ difficulty: 'easy', seed: -1, count: 1 });
    const max = generatePuzzlePack({
      difficulty: 'easy',
      seed: 0xffff_ffff,
      count: 1,
    });
    expect(neg.seed).toBe(0xffff_ffff);
    expect(neg).toEqual(max);
  });

  it('supports deterministic paging via nextSeed and skips excluded encodings', () => {
    const combined = generatePuzzlePack({
      difficulty: 'easy',
      seed: 100,
      count: 4,
    });
    const page1 = generatePuzzlePack({
      difficulty: 'easy',
      seed: 100,
      count: 2,
    });
    const page1Encodings = new Set(
      page1.puzzles.map((entry) => decodePuzzleEntry(entry).encoded),
    );
    const page2 = generatePuzzlePack({
      difficulty: 'easy',
      seed: page1.nextSeed,
      count: 2,
      exclude: page1Encodings,
    });
    expect([...page1.puzzles, ...page2.puzzles]).toEqual(combined.puzzles);
    expect(page2.nextSeed).toBe(combined.nextSeed);

    // Explicitly verify exclude skips the exact first puzzle when re-run from the same seed.
    const firstEncoded = decodePuzzleEntry(combined.puzzles[0] ?? '').encoded;
    const skippedFirst = generatePuzzlePack({
      difficulty: 'easy',
      seed: 100,
      count: 1,
      exclude: new Set([firstEncoded]),
    });
    expect(skippedFirst.puzzles[0]).toBe(combined.puzzles[1]);
  });

  it(
    'produces unique BFS-verified puzzles inside each difficulty band',
    { timeout: 15_000 },
    () => {
      const difficulties: Difficulty[] = ['easy', 'medium', 'hard'];
      for (const difficulty of difficulties) {
        const filter = DIFFICULTY_FILTERS[difficulty];
        const pack = generatePuzzlePack({
          difficulty,
          seed: 700,
          count: 2,
        });
        expect(pack.version).toBe(1);
        expect(pack.difficulty).toBe(difficulty);
        expect(pack.puzzles).toHaveLength(2);

        const seen = new Set<string>();
        for (const entry of pack.puzzles) {
          const puzzle = decodePuzzleEntry(entry);
          expect(entry).toBe(`${puzzle.par}:${puzzle.encoded}`);
          expect(seen.has(puzzle.encoded)).toBe(false);
          seen.add(puzzle.encoded);

          const target = puzzle.blocks[0];
          expect(target).toBeDefined();
          if (target) {
            expect(filter.targetLengths).toContain(target.length);
            expect(target.x).toBeLessThanOrEqual(
              Math.min(filter.maxTargetX, getTargetWinX(target.length) - 1),
            );
          }
          expect(puzzle.blocks.length).toBeGreaterThanOrEqual(filter.minBlocks);
          expect(puzzle.blocks.length).toBeLessThanOrEqual(filter.maxBlocks);
          expect(puzzle.par).toBeGreaterThanOrEqual(filter.minPar);
          expect(puzzle.par).toBeLessThanOrEqual(filter.maxPar);

          const solved = solvePuzzle(puzzle.blocks);
          expect(solved.solvable).toBe(true);
          if (solved.solvable) {
            expect(solved.minMoves).toBe(puzzle.par);
          }
        }
      }
    },
  );

  it('excludes 1x1 targets on easy while mixing 1x2 and 1x3', () => {
    expect(DIFFICULTY_FILTERS.easy.targetLengths).not.toContain(1);
    expect(DIFFICULTY_FILTERS.medium.targetLengths).toContain(1);
    expect(DIFFICULTY_FILTERS.hard.targetLengths).toContain(1);
    const easyBatch = generatePuzzlePack({
      difficulty: 'easy',
      seed: 700,
      count: 15,
    });
    const easyLengths = new Set(
      easyBatch.puzzles.map((e) => decodePuzzleEntry(e).blocks[0]?.length),
    );
    expect(easyLengths).toEqual(new Set([2, 3]));
  });

  it('validates generator options and maxAttempts exhaustion', () => {
    for (const badCount of [0, -1, 1.5, Number.NaN]) {
      expect(() =>
        generatePuzzlePack({ difficulty: 'easy', seed: 1, count: badCount }),
      ).toThrow(RangeError);
    }
    for (const badAttempts of [0, -1, 1.5, Number.NaN]) {
      expect(() =>
        generatePuzzlePack({
          difficulty: 'easy',
          seed: 1,
          count: 1,
          maxAttempts: badAttempts,
        }),
      ).toThrow(RangeError);
    }
    expect(() =>
      generatePuzzlePack({
        difficulty: 'hard',
        seed: 1,
        count: 50,
        maxAttempts: 1,
      }),
    ).toThrow(/Generated only/);
  });
});

describe('generate-puzzles CLI', () => {
  it('parses valid arguments, boundaries, and applies defaults', () => {
    expect(parseGeneratorArgs(['--help'])).toEqual({ help: true });
    expect(parseGeneratorArgs(['--difficulty=easy'])).toEqual({
      help: false,
      difficulty: 'easy',
      seed: 1,
      count: 100,
    });
    expect(
      parseGeneratorArgs(['--difficulty=easy', '--seed=0', '--count=1']),
    ).toEqual({
      help: false,
      difficulty: 'easy',
      seed: 0,
      count: 1,
    });
    expect(
      parseGeneratorArgs([
        '--difficulty=hard',
        '--seed=4294967295',
        '--count=25',
        '--out=puzzles/hard.json',
      ]),
    ).toEqual({
      help: false,
      difficulty: 'hard',
      seed: 4294967295,
      count: 25,
      out: 'puzzles/hard.json',
    });
  });

  it('rejects missing, positional, or invalid flags', () => {
    expect(() => parseGeneratorArgs([])).toThrow();
    expect(() => parseGeneratorArgs(['--difficulty=extreme'])).toThrow();
    expect(() =>
      parseGeneratorArgs(['--difficulty=easy', '--seed=-1']),
    ).toThrow();
    expect(() =>
      parseGeneratorArgs(['--difficulty=easy', '--seed=1.5']),
    ).toThrow();
    expect(() =>
      parseGeneratorArgs(['--difficulty=easy', '--seed=4294967296']),
    ).toThrow();
    expect(() =>
      parseGeneratorArgs(['--difficulty=easy', '--count=0']),
    ).toThrow();
    expect(() =>
      parseGeneratorArgs(['--difficulty=easy', '--count=1.5']),
    ).toThrow();
    expect(() =>
      parseGeneratorArgs(['--difficulty=easy', '--out=   ']),
    ).toThrow();
    expect(() =>
      parseGeneratorArgs(['--difficulty=easy', '--unknown']),
    ).toThrow();
    expect(() => parseGeneratorArgs(['--difficulty=easy', 'extra'])).toThrow();
  });

  it('runs natively in Node 22 for --help and JSON stdout output', () => {
    const helpOut = execFileSync(
      process.execPath,
      ['scripts/generate-puzzles.ts', '--help'],
      { encoding: 'utf8' },
    );
    expect(helpOut).toContain('Usage: node scripts/generate-puzzles.ts');

    const jsonOut = execFileSync(
      process.execPath,
      [
        'scripts/generate-puzzles.ts',
        '--difficulty=easy',
        '--seed=42',
        '--count=1',
      ],
      { encoding: 'utf8' },
    );
    const parsed = JSON.parse(jsonOut) as {
      version: number;
      difficulty: string;
      puzzles: string[];
    };
    expect(parsed.version).toBe(1);
    expect(parsed.difficulty).toBe('easy');
    expect(parsed.puzzles).toHaveLength(1);
  });
});
