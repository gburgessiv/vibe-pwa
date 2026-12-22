import { decodePuzzleEntry } from '../format.ts';
import type { BrickPuzzle, Difficulty, PuzzlePack } from '../types.ts';
import easyData from './easy.json';
import hardData from './hard.json';
import mediumData from './medium.json';

function isUint32(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

export function toPack(
  difficulty: Difficulty,
  data: {
    readonly version: number;
    readonly difficulty: string;
    readonly seed: number;
    readonly nextSeed: number;
    readonly puzzles: readonly string[];
  },
): PuzzlePack {
  if (
    data.version !== 1 ||
    data.difficulty !== difficulty ||
    !isUint32(data.seed) ||
    !isUint32(data.nextSeed) ||
    data.puzzles.length === 0
  ) {
    throw new Error(`Invalid ${difficulty} puzzle pack metadata`);
  }
  return {
    ...data,
    version: 1,
    difficulty,
  };
}

export const PUZZLE_PACKS: Record<Difficulty, PuzzlePack> = {
  easy: toPack('easy', easyData),
  medium: toPack('medium', mediumData),
  hard: toPack('hard', hardData),
};

const decodedCache = new Map<string, BrickPuzzle>();

export function getPuzzle(difficulty: Difficulty, index: number): BrickPuzzle {
  const key = `${difficulty}:${index}`;
  if (!Number.isInteger(index)) {
    throw new Error(`Missing puzzle ${key}`);
  }
  const cached = decodedCache.get(key);
  if (cached) {
    return cached;
  }
  const entry = PUZZLE_PACKS[difficulty].puzzles[index];
  if (entry === undefined) {
    throw new Error(`Missing puzzle ${key}`);
  }
  const puzzle = decodePuzzleEntry(entry);
  decodedCache.set(key, puzzle);
  return puzzle;
}
