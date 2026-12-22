import type { SeededRng } from '../../lib/rng.ts';
import {
  BOARD_SIZE,
  TRAY_SIZE,
  type BlockFitState,
  type BlockShape,
  type CellOffset,
  type ClearedLines,
} from './types.ts';

export const GRID_PAD_PX = 2;
export const GRID_GAP_PX = 2;
export const TOUCH_LIFT_PX = 70;

export interface GridRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface DragPlacement {
  readonly ghostCellPx: number;
  readonly ghostLeft: number;
  readonly ghostTop: number;
  readonly target: { readonly row: number; readonly col: number } | null;
}

function defineShape(
  id: string,
  color: number,
  coords: readonly (readonly [number, number])[],
): BlockShape {
  let maxRow = 0;
  let maxCol = 0;
  const cells: CellOffset[] = coords.map(([row, col]) => {
    if (row > maxRow) maxRow = row;
    if (col > maxCol) maxCol = col;
    return { row, col };
  });
  return {
    id,
    cells,
    width: maxCol + 1,
    height: maxRow + 1,
    color,
  };
}

export const SHAPES: readonly BlockShape[] = [
  defineShape('dot', 1, [[0, 0]]),
  defineShape('h2', 2, [
    [0, 0],
    [0, 1],
  ]),
  defineShape('v2', 2, [
    [0, 0],
    [1, 0],
  ]),
  defineShape('h3', 3, [
    [0, 0],
    [0, 1],
    [0, 2],
  ]),
  defineShape('v3', 3, [
    [0, 0],
    [1, 0],
    [2, 0],
  ]),
  defineShape('sq2', 4, [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ]),
  defineShape('l2-tl', 5, [
    [0, 0],
    [0, 1],
    [1, 0],
  ]),
  defineShape('l2-tr', 5, [
    [0, 0],
    [0, 1],
    [1, 1],
  ]),
  defineShape('l2-bl', 5, [
    [0, 0],
    [1, 0],
    [1, 1],
  ]),
  defineShape('l2-br', 5, [
    [0, 1],
    [1, 0],
    [1, 1],
  ]),
  defineShape('h4', 6, [
    [0, 0],
    [0, 1],
    [0, 2],
    [0, 3],
  ]),
  defineShape('v4', 6, [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
  ]),
  defineShape('h5', 7, [
    [0, 0],
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
  ]),
  defineShape('v5', 7, [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
    [4, 0],
  ]),
  defineShape('sq3', 4, [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 1],
    [1, 2],
    [2, 0],
    [2, 1],
    [2, 2],
  ]),
  defineShape('l3-tl', 1, [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [2, 0],
  ]),
  defineShape('l3-tr', 1, [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 2],
    [2, 2],
  ]),
  defineShape('l3-bl', 1, [
    [0, 0],
    [1, 0],
    [2, 0],
    [2, 1],
    [2, 2],
  ]),
  defineShape('l3-br', 1, [
    [0, 2],
    [1, 2],
    [2, 0],
    [2, 1],
    [2, 2],
  ]),
];

const EMPTY_CLEARED: ClearedLines = { rows: [], cols: [] };

export function cellIndex(row: number, col: number): number {
  return row * BOARD_SIZE + col;
}

export function createEmptyBoard(): number[] {
  return new Array<number>(BOARD_SIZE * BOARD_SIZE).fill(0);
}

export function dealTray(rng: SeededRng): BlockShape[] {
  const tray: BlockShape[] = [];
  for (let i = 0; i < TRAY_SIZE; i += 1) {
    const shape = SHAPES[rng.nextInt(SHAPES.length)];
    if (shape) {
      tray.push(shape);
    }
  }
  return tray;
}

export function createInitialState(rng: SeededRng): BlockFitState {
  return {
    board: createEmptyBoard(),
    tray: dealTray(rng),
    score: 0,
    streak: 0,
    gameOver: false,
    lastCleared: EMPTY_CLEARED,
  };
}

export function canPlace(
  board: readonly number[],
  shape: BlockShape,
  row: number,
  col: number,
): boolean {
  if (!Number.isInteger(row) || !Number.isInteger(col)) {
    return false;
  }
  if (
    row < 0 ||
    col < 0 ||
    row + shape.height > BOARD_SIZE ||
    col + shape.width > BOARD_SIZE
  ) {
    return false;
  }
  for (const offset of shape.cells) {
    if (board[cellIndex(row + offset.row, col + offset.col)] !== 0) {
      return false;
    }
  }
  return true;
}

function findFullLines(board: readonly number[]): ClearedLines {
  const rows: number[] = [];
  const cols: number[] = [];

  for (let i = 0; i < BOARD_SIZE; i += 1) {
    let rowFull = true;
    let colFull = true;
    for (let j = 0; j < BOARD_SIZE; j += 1) {
      if (board[cellIndex(i, j)] === 0) rowFull = false;
      if (board[cellIndex(j, i)] === 0) colFull = false;
      if (!rowFull && !colFull) break;
    }
    if (rowFull) rows.push(i);
    if (colFull) cols.push(i);
  }

  return { rows, cols };
}

export function getClearPreview(
  board: readonly number[],
  shape: BlockShape,
  row: number,
  col: number,
): ClearedLines | null {
  if (!canPlace(board, shape, row, col)) {
    return null;
  }
  const next = board.slice();
  for (const offset of shape.cells) {
    next[cellIndex(row + offset.row, col + offset.col)] = shape.color;
  }
  return findFullLines(next);
}

export function hasAnyValidMove(
  board: readonly number[],
  tray: readonly (BlockShape | null)[],
): boolean {
  for (const shape of tray) {
    if (!shape) continue;
    const maxRow = BOARD_SIZE - shape.height;
    const maxCol = BOARD_SIZE - shape.width;
    for (let r = 0; r <= maxRow; r += 1) {
      for (let c = 0; c <= maxCol; c += 1) {
        if (canPlace(board, shape, r, c)) {
          return true;
        }
      }
    }
  }
  return false;
}

export function placePiece(
  state: BlockFitState,
  slotIndex: number,
  row: number,
  col: number,
  rng: SeededRng,
): BlockFitState {
  if (state.gameOver || !Number.isInteger(slotIndex)) {
    return state;
  }
  const shape = state.tray[slotIndex];
  if (!shape || !canPlace(state.board, shape, row, col)) {
    return state;
  }

  const nextBoard = state.board.slice();
  for (const offset of shape.cells) {
    nextBoard[cellIndex(row + offset.row, col + offset.col)] = shape.color;
  }

  const cleared = findFullLines(nextBoard);
  for (const r of cleared.rows) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      nextBoard[cellIndex(r, c)] = 0;
    }
  }
  for (const c of cleared.cols) {
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      nextBoard[cellIndex(r, c)] = 0;
    }
  }

  const linesCleared = cleared.rows.length + cleared.cols.length;
  const nextStreak = linesCleared > 0 ? state.streak + 1 : 0;
  const lineBonus =
    linesCleared > 0 ? linesCleared * 10 + (linesCleared - 1) * 10 : 0;
  const streakBonus = nextStreak > 1 ? (nextStreak - 1) * 5 : 0;
  const scoreDelta = shape.cells.length + lineBonus + streakBonus;

  const remainingTray = state.tray.slice();
  remainingTray[slotIndex] = null;
  const nextTray = remainingTray.every((slot) => slot === null)
    ? dealTray(rng)
    : remainingTray;

  return {
    board: nextBoard,
    tray: nextTray,
    score: state.score + scoreDelta,
    streak: nextStreak,
    gameOver: !hasAnyValidMove(nextBoard, nextTray),
    lastCleared: cleared,
  };
}

export function computeDragPlacement(
  rect: GridRect,
  shape: BlockShape,
  clientX: number,
  clientY: number,
  isTouch: boolean,
  board: readonly number[],
): DragPlacement {
  const usableW = rect.width - 2 * GRID_PAD_PX - (BOARD_SIZE - 1) * GRID_GAP_PX;
  const usableH =
    rect.height - 2 * GRID_PAD_PX - (BOARD_SIZE - 1) * GRID_GAP_PX;
  const cellW = usableW / BOARD_SIZE;
  const cellH = usableH / BOARD_SIZE;
  const ghostCellPx = Math.max(4, Math.floor(Math.max(0, cellW)));
  const ghostWidth =
    shape.width * ghostCellPx + (shape.width - 1) * GRID_GAP_PX;
  const ghostHeight =
    shape.height * ghostCellPx + (shape.height - 1) * GRID_GAP_PX;
  const lift = isTouch ? TOUCH_LIFT_PX : 0;
  const ghostLeft = clientX - ghostWidth / 2;
  const ghostTop = clientY - ghostHeight / 2 - lift;

  if (cellW <= 0 || cellH <= 0) {
    return { ghostCellPx, ghostLeft, ghostTop, target: null };
  }
  const stepX = cellW + GRID_GAP_PX;
  const stepY = cellH + GRID_GAP_PX;
  const row = Math.round((ghostTop - (rect.top + GRID_PAD_PX)) / stepY);
  const col = Math.round((ghostLeft - (rect.left + GRID_PAD_PX)) / stepX);
  const target = canPlace(board, shape, row, col) ? { row, col } : null;
  return { ghostCellPx, ghostLeft, ghostTop, target };
}
