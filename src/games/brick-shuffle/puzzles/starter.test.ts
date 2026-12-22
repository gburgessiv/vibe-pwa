import { describe, expect, it } from 'vitest';
import { decodePuzzleEntry } from '../format.ts';
import { solvePuzzle } from '../solver.ts';
import type { Difficulty } from '../types.ts';
import { STARTER_PACKS } from './starter.ts';

describe('brick-shuffle starter packs', () => {
  const difficulties: Difficulty[] = ['easy', 'medium', 'hard'];

  it('decodes every starter puzzle canonically with zero duplicates and exact BFS par', () => {
    const seen = new Set<string>();
    for (const difficulty of difficulties) {
      const pack = STARTER_PACKS[difficulty];
      expect(pack.version).toBe(1);
      expect(pack.difficulty).toBe(difficulty);
      expect(pack.puzzles.length).toBeGreaterThanOrEqual(2);

      for (const entry of pack.puzzles) {
        const puzzle = decodePuzzleEntry(entry);
        expect(entry).toBe(`${puzzle.par}:${puzzle.encoded}`);
        expect(seen.has(puzzle.encoded)).toBe(false);
        seen.add(puzzle.encoded);

        const result = solvePuzzle(puzzle.blocks);
        expect(result.solvable).toBe(true);
        if (result.solvable) {
          expect(result.minMoves).toBe(puzzle.par);
        }
      }
    }
  });
});
