export const GRID_SIZE = 4;
export const CELL_COUNT = GRID_SIZE * GRID_SIZE;
export const WIN_VALUE = 2048;
export const MAX_UNDO = 20;

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Tile {
  readonly id: number;
  readonly value: number;
  readonly row: number;
  readonly col: number;
  readonly merged?: boolean;
  readonly isNew?: boolean;
}

export interface Game2048Snapshot {
  readonly board: readonly (Tile | null)[];
  readonly score: number;
  readonly won: boolean;
  readonly wonAcknowledged: boolean;
}

export interface Game2048State extends Game2048Snapshot {
  readonly nextId: number;
  readonly gameOver: boolean;
  readonly history: readonly Game2048Snapshot[];
}
