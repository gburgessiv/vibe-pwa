export type Difficulty = 'easy' | 'medium' | 'hard';
export type GameStatus = 'ready' | 'playing' | 'won' | 'lost';
export type InputMode = 'dig' | 'flag';
export type CellGesture = 'tap' | 'hold';

export interface DifficultyPreset {
  readonly rows: number;
  readonly cols: number;
  readonly mines: number;
}

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

export const PRESETS: Record<Difficulty, DifficultyPreset> = {
  easy: { rows: 9, cols: 9, mines: 10 },
  medium: { rows: 12, cols: 12, mines: 24 },
  hard: { rows: 16, cols: 16, mines: 45 },
};

export interface Cell {
  readonly isMine: boolean;
  readonly revealed: boolean;
  readonly flagged: boolean;
  readonly adjacentMines: number;
}

export interface MinesweeperState {
  readonly difficulty: Difficulty;
  readonly rows: number;
  readonly cols: number;
  readonly mineCount: number;
  readonly status: GameStatus;
  readonly cells: readonly Cell[];
  readonly flagCount: number;
  readonly revealedCount: number;
}

export type BestTimes = Partial<Record<Difficulty, number>>;
