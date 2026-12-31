export const BOARD_SIZE = 6;
export const EXIT_ROW = 2;

export type Orientation = 'h' | 'v';
export type BlockLength = 1 | 2 | 3;
export type BlockerLength = 2 | 3;
export type Difficulty = 'easy' | 'medium' | 'hard';

export function getTargetWinX(targetLength: BlockLength): number {
  return BOARD_SIZE - targetLength;
}

export interface Block {
  readonly x: number;
  readonly y: number;
  readonly length: BlockLength;
  readonly orientation: Orientation;
}

export interface BrickMove {
  readonly blockIndex: number;
  readonly to: number;
}

export interface HistoryEntry {
  readonly blockIndex: number;
  readonly from: number;
}

export interface BrickPuzzle {
  readonly par: number;
  readonly blocks: readonly Block[];
  readonly encoded: string;
}

export interface PuzzlePack {
  readonly version: 1;
  readonly difficulty: Difficulty;
  readonly seed: number;
  readonly nextSeed: number;
  readonly puzzles: readonly string[];
}

export interface BrickShuffleState {
  readonly initialBlocks: readonly Block[];
  readonly blocks: readonly Block[];
  readonly par: number;
  readonly moves: number;
  readonly history: readonly HistoryEntry[];
  readonly solved: boolean;
}
