export const BOARD_SIZE = 10;
export const TRAY_SIZE = 3;

export interface CellOffset {
  readonly row: number;
  readonly col: number;
}

export interface BlockShape {
  readonly id: string;
  readonly cells: readonly CellOffset[];
  readonly width: number;
  readonly height: number;
  readonly color: number;
}

export interface ClearedLines {
  readonly rows: readonly number[];
  readonly cols: readonly number[];
}

export interface BlockFitState {
  readonly board: readonly number[];
  readonly tray: readonly (BlockShape | null)[];
  readonly score: number;
  readonly streak: number;
  readonly gameOver: boolean;
  readonly lastCleared: ClearedLines;
}
