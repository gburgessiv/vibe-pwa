import type { Difficulty, PuzzlePack } from '../types.ts';

// Temporary BFS-verified starter packs (replaced by 300 prebuilt puzzles in Commit 5).
export const STARTER_PACKS: Record<Difficulty, PuzzlePack> = {
  easy: {
    version: 1,
    difficulty: 'easy',
    seed: 777,
    nextSeed: 777,
    puzzles: ['5:hev0v1h2h4h9vbvdhmhpHrhv', '7:hcv0H1v9VevhviVjvlHx'],
  },
  medium: {
    version: 1,
    difficulty: 'medium',
    seed: 777,
    nextSeed: 777,
    puzzles: ['10:hdv0v2H3v9VaVjhk', '11:hcH8vbvevfhmvqhr'],
  },
  hard: {
    version: 1,
    difficulty: 'hard',
    seed: 777,
    nextSeed: 777,
    puzzles: ['19:hcH0v3v4v8Vfhivohphshw', '7:hdv0h1V3v4V5hivkhrHu'],
  },
};
