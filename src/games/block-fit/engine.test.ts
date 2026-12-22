import { describe, expect, it } from 'vitest';
import { createRng } from '../../lib/rng.ts';
import {
  canPlace,
  cellIndex,
  createEmptyBoard,
  createInitialState,
  getClearPreview,
  hasAnyValidMove,
  placePiece,
  SHAPES,
} from './engine.ts';
import { BOARD_SIZE, TRAY_SIZE, type BlockFitState } from './types.ts';

function shapeById(id: string) {
  const shape = SHAPES.find((item) => item.id === id);
  if (!shape) {
    throw new Error(`Unknown shape ${id}`);
  }
  return shape;
}

function stateWith(
  board: number[],
  tray: BlockFitState['tray'],
  overrides: Partial<BlockFitState> = {},
): BlockFitState {
  return {
    board,
    tray,
    score: 0,
    streak: 0,
    gameOver: false,
    lastCleared: { rows: [], cols: [] },
    ...overrides,
  };
}

describe('block-fit engine', () => {
  it('defines normalized, unique-footprint shapes within the 10x10 board', () => {
    const ids = new Set<string>();
    const footprints = new Set<string>();
    for (const shape of SHAPES) {
      expect(ids.has(shape.id)).toBe(false);
      ids.add(shape.id);
      expect(shape.cells.length).toBeGreaterThan(0);
      expect(shape.width).toBeGreaterThanOrEqual(1);
      expect(shape.height).toBeGreaterThanOrEqual(1);
      expect(shape.width).toBeLessThanOrEqual(BOARD_SIZE);
      expect(shape.height).toBeLessThanOrEqual(BOARD_SIZE);
      expect(shape.color).toBeGreaterThanOrEqual(1);

      const cellKeys: string[] = [];
      let minRow = Infinity;
      let minCol = Infinity;
      let maxRow = -1;
      let maxCol = -1;
      for (const c of shape.cells) {
        expect(c.row).toBeGreaterThanOrEqual(0);
        expect(c.col).toBeGreaterThanOrEqual(0);
        cellKeys.push(`${c.row}:${c.col}`);
        minRow = Math.min(minRow, c.row);
        minCol = Math.min(minCol, c.col);
        maxRow = Math.max(maxRow, c.row);
        maxCol = Math.max(maxCol, c.col);
      }
      expect(new Set(cellKeys).size).toBe(cellKeys.length);
      const footprint = cellKeys.sort().join('|');
      expect(footprints.has(footprint)).toBe(false);
      footprints.add(footprint);
      expect(minRow).toBe(0);
      expect(minCol).toBe(0);
      expect(maxRow + 1).toBe(shape.height);
      expect(maxCol + 1).toBe(shape.width);
    }
  });

  it('creates deterministic states, consumes tray slots partially, and refills identically', () => {
    const rngA = createRng(42);
    const rngB = createRng(42);
    const initA = createInitialState(rngA);
    const initB = createInitialState(rngB);

    expect(initA.board).toHaveLength(BOARD_SIZE * BOARD_SIZE);
    expect(initA.board.every((v) => v === 0)).toBe(true);
    expect(initA.tray).toHaveLength(TRAY_SIZE);
    expect(initA.tray.map((s) => s?.id)).toEqual(initB.tray.map((s) => s?.id));

    const firstA = placePiece(initA, 0, 0, 0, rngA);
    expect(firstA.tray[0]).toBeNull();
    expect(firstA.tray[1]).toBe(initA.tray[1]);
    expect(firstA.tray[2]).toBe(initA.tray[2]);
    expect(initA.tray[0]).not.toBeNull();

    const secondA = placePiece(firstA, 1, 0, 5, rngA);
    expect(secondA.tray[0]).toBeNull();
    expect(secondA.tray[1]).toBeNull();
    expect(secondA.tray[2]).toBe(initA.tray[2]);

    const thirdA = placePiece(secondA, 2, 5, 0, rngA);
    expect(thirdA.tray.every((s) => s !== null)).toBe(true);
    expect(thirdA.tray).not.toBe(secondA.tray);

    let curB = initB;
    curB = placePiece(curB, 0, 0, 0, rngB);
    curB = placePiece(curB, 1, 0, 5, rngB);
    curB = placePiece(curB, 2, 5, 0, rngB);
    expect(thirdA.tray.map((s) => s?.id)).toEqual(curB.tray.map((s) => s?.id));
  });

  it('validates all borders, non-integers, overlaps, and hollow L-shape corners in canPlace', () => {
    const empty = createEmptyBoard();
    for (const shape of SHAPES) {
      const maxRow = BOARD_SIZE - shape.height;
      const maxCol = BOARD_SIZE - shape.width;
      expect(canPlace(empty, shape, 0, 0)).toBe(true);
      expect(canPlace(empty, shape, 0, maxCol)).toBe(true);
      expect(canPlace(empty, shape, maxRow, 0)).toBe(true);
      expect(canPlace(empty, shape, maxRow, maxCol)).toBe(true);
      expect(canPlace(empty, shape, -1, 0)).toBe(false);
      expect(canPlace(empty, shape, 0, -1)).toBe(false);
      expect(canPlace(empty, shape, maxRow + 1, 0)).toBe(false);
      expect(canPlace(empty, shape, 0, maxCol + 1)).toBe(false);
    }

    const h3 = shapeById('h3');
    expect(canPlace(empty, h3, 0.5, 0)).toBe(false);
    expect(canPlace(empty, h3, 0, 0.5)).toBe(false);
    expect(canPlace(empty, h3, Number.NaN, 0)).toBe(false);

    // l3-br leaves (0,0), (0,1), (1,0), (1,1) empty inside its 3x3 bounding box
    const l3br = shapeById('l3-br');
    const hollowBoard = createEmptyBoard();
    hollowBoard[cellIndex(0, 0)] = 2;
    hollowBoard[cellIndex(0, 1)] = 2;
    hollowBoard[cellIndex(1, 0)] = 2;
    hollowBoard[cellIndex(1, 1)] = 2;
    expect(canPlace(hollowBoard, l3br, 0, 0)).toBe(true);
    hollowBoard[cellIndex(1, 2)] = 3;
    expect(canPlace(hollowBoard, l3br, 0, 0)).toBe(false);
  });

  it('clears single row, single col, multi-line cross clears, and keeps survivors intact', () => {
    const dot = shapeById('dot');
    const sq2 = shapeById('sq2');
    const rng = createRng(1);

    // Single column clear with unrelated survivor cell
    const colBoard = createEmptyBoard();
    for (let r = 0; r < BOARD_SIZE - 1; r += 1) {
      colBoard[cellIndex(r, 2)] = 3;
    }
    colBoard[cellIndex(0, 0)] = 7;
    const afterCol = placePiece(
      stateWith(colBoard, [dot, dot, dot]),
      0,
      9,
      2,
      rng,
    );
    expect(afterCol.lastCleared).toEqual({ rows: [], cols: [2] });
    expect(afterCol.board[cellIndex(0, 2)]).toBe(0);
    expect(afterCol.board[cellIndex(9, 2)]).toBe(0);
    expect(afterCol.board[cellIndex(0, 0)]).toBe(7);
    expect(afterCol.score).toBe(11);
    expect(afterCol.streak).toBe(1);

    // 2 rows + 1 col simultaneous clear with survivor cell and immutability check
    const multiBoard = createEmptyBoard();
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (c < 8) {
        multiBoard[cellIndex(0, c)] = 2;
        multiBoard[cellIndex(1, c)] = 2;
      }
    }
    for (let r = 2; r < BOARD_SIZE; r += 1) {
      multiBoard[cellIndex(r, 8)] = 5;
    }
    multiBoard[cellIndex(6, 1)] = 6;
    const snapshot = multiBoard.slice();

    expect(getClearPreview(multiBoard, sq2, 0, 8)).toEqual({
      rows: [0, 1],
      cols: [8],
    });
    expect(getClearPreview(multiBoard, sq2, 0, 9)).toBeNull();
    expect(getClearPreview(multiBoard, dot, 5, 5)).toEqual({
      rows: [],
      cols: [],
    });
    expect(multiBoard).toEqual(snapshot);

    const before = stateWith(multiBoard, [sq2, dot, dot]);
    const afterMulti = placePiece(before, 0, 0, 8, rng);
    expect(before.board).toEqual(snapshot);
    expect(afterMulti.board).not.toBe(before.board);
    expect(afterMulti.lastCleared).toEqual({ rows: [0, 1], cols: [8] });
    expect(afterMulti.board[cellIndex(0, 9)]).toBe(0);
    expect(afterMulti.board[cellIndex(1, 9)]).toBe(0);
    expect(afterMulti.board[cellIndex(0, 8)]).toBe(0);
    expect(afterMulti.board[cellIndex(5, 8)]).toBe(0);
    expect(afterMulti.board[cellIndex(6, 1)]).toBe(6);
    // 4 placed + (3 * 10 + 2 * 10) = 54
    expect(afterMulti.score).toBe(54);
  });

  it('tracks streak >= 3 with multi-cell shapes and resets cleanly on non-clear', () => {
    const h2 = shapeById('h2');
    const dot = shapeById('dot');
    const rng = createRng(7);
    const board = createEmptyBoard();
    for (let c = 0; c < BOARD_SIZE - 2; c += 1) {
      board[cellIndex(0, c)] = 1;
      board[cellIndex(1, c)] = 1;
      board[cellIndex(2, c)] = 1;
    }
    const s1 = placePiece(stateWith(board, [h2, h2, h2]), 0, 0, 8, rng);
    // 2 + 10 = 12, streak 1
    expect(s1.streak).toBe(1);
    expect(s1.score).toBe(12);

    const s2 = placePiece(s1, 1, 1, 8, rng);
    // 2 + 10 + 5 = 17 => total 29, streak 2
    expect(s2.streak).toBe(2);
    expect(s2.score).toBe(29);

    const s3 = placePiece(s2, 2, 2, 8, rng);
    // 2 + 10 + 10 = 22 => total 51, streak 3
    expect(s3.streak).toBe(3);
    expect(s3.score).toBe(51);

    const s4 = placePiece(
      stateWith([...s3.board], [dot, dot, dot], {
        score: s3.score,
        streak: s3.streak,
      }),
      0,
      5,
      5,
      rng,
    );
    expect(s4.streak).toBe(0);
    expect(s4.score).toBe(52);
    expect(s4.lastCleared).toEqual({ rows: [], cols: [] });
    expect(s4.board[cellIndex(5, 5)]).toBe(dot.color);
    expect(s4.board[cellIndex(5, 4)]).toBe(0);
  });

  it('handles game-over, line-clear rescue, post-clear game-over, and invalid moves', () => {
    const sq3 = shapeById('sq3');
    const dot = shapeById('dot');
    const rng = createRng(9);

    // hasAnyValidMove boundary: only bottom-right 3x3 is open
    const edgeBoard = createEmptyBoard().fill(1);
    for (let r = BOARD_SIZE - 3; r < BOARD_SIZE; r += 1) {
      for (let c = BOARD_SIZE - 3; c < BOARD_SIZE; c += 1) {
        edgeBoard[cellIndex(r, c)] = 0;
      }
    }
    expect(hasAnyValidMove(edgeBoard, [sq3, null, null])).toBe(true);

    // Post-clear game over: row 0 clears (leaving 1 empty row), but checkerboard dots still block every 3x3
    const stuckBoard = createEmptyBoard();
    for (let c = 0; c < BOARD_SIZE - 1; c += 1) {
      stuckBoard[cellIndex(0, c)] = 2;
    }
    for (let r = 2; r < BOARD_SIZE; r += 3) {
      for (let c = 2; c < BOARD_SIZE; c += 3) {
        stuckBoard[cellIndex(r, c)] = 4;
      }
    }
    stuckBoard[cellIndex(1, 2)] = 4;
    stuckBoard[cellIndex(1, 5)] = 4;
    stuckBoard[cellIndex(1, 8)] = 4;
    expect(hasAnyValidMove(stuckBoard, [sq3, null, null])).toBe(false);
    const stuckAfterClear = placePiece(
      stateWith(stuckBoard, [dot, sq3, null]),
      0,
      0,
      9,
      rng,
    );
    expect(stuckAfterClear.lastCleared).toEqual({ rows: [0], cols: [] });
    expect(stuckAfterClear.gameOver).toBe(true);

    // Invalid moves return same state and leave rng untouched
    const seedBefore = rng.getSeed();
    const before = stateWith(createEmptyBoard(), [dot, sq3, null]);
    expect(placePiece(before, -1, 0, 0, rng)).toBe(before);
    expect(placePiece(before, TRAY_SIZE, 0, 0, rng)).toBe(before);
    expect(placePiece(before, 0.5, 0, 0, rng)).toBe(before);
    expect(placePiece(before, Number.NaN, 0, 0, rng)).toBe(before);
    expect(placePiece(before, 2, 0, 0, rng)).toBe(before);
    expect(placePiece(before, 0, 0.5, 0, rng)).toBe(before);
    expect(placePiece(stuckAfterClear, 1, 0, 0, rng)).toBe(stuckAfterClear);
    expect(rng.getSeed()).toBe(seedBefore);
  });

  it('detects rescue when a clear opens a 3x3 slot and game over after tray refill', () => {
    const sq3 = shapeById('sq3');
    const v2 = shapeById('v2');
    const dot = shapeById('dot');

    // Rows 0 and 1 are filled except col 9; row 2 is empty; rows 3+ have blockers preventing any 3x3.
    // Clearing rows 0 & 1 opens the full 3x10 band at rows 0..2, rescuing sq3.
    const rescueBoard = createEmptyBoard();
    for (let c = 0; c < BOARD_SIZE - 1; c += 1) {
      rescueBoard[cellIndex(0, c)] = 2;
      rescueBoard[cellIndex(1, c)] = 2;
    }
    for (let r = 3; r < BOARD_SIZE; r += 3) {
      for (let c = 2; c < BOARD_SIZE; c += 3) {
        rescueBoard[cellIndex(r, c)] = 4;
      }
    }
    // Block row 3's final gap so no 3x3 fits starting at rows 2..4 (and rows 4,7 check 3,6,9)
    rescueBoard[cellIndex(4, 2)] = 4;
    rescueBoard[cellIndex(4, 5)] = 4;
    rescueBoard[cellIndex(4, 8)] = 4;
    rescueBoard[cellIndex(5, 2)] = 4;
    rescueBoard[cellIndex(5, 5)] = 4;
    rescueBoard[cellIndex(5, 8)] = 4;
    rescueBoard[cellIndex(7, 2)] = 4;
    rescueBoard[cellIndex(7, 5)] = 4;
    rescueBoard[cellIndex(7, 8)] = 4;
    rescueBoard[cellIndex(8, 2)] = 4;
    rescueBoard[cellIndex(8, 5)] = 4;
    rescueBoard[cellIndex(8, 8)] = 4;
    expect(hasAnyValidMove(rescueBoard, [sq3, null, null])).toBe(false);
    const rescued = placePiece(
      stateWith(rescueBoard, [v2, sq3, null]),
      0,
      0,
      9,
      createRng(1),
    );
    expect(rescued.lastCleared).toEqual({ rows: [0, 1], cols: [] });
    expect(rescued.gameOver).toBe(false);

    // Post-refill game over: diagonal holes keep every row/col incomplete without allowing any >=2-cell shape
    const tightBoard = createEmptyBoard().fill(2);
    for (let i = 0; i < BOARD_SIZE - 1; i += 1) {
      tightBoard[cellIndex(i, i)] = 0;
    }
    tightBoard[cellIndex(0, BOARD_SIZE - 1)] = 0;
    tightBoard[cellIndex(BOARD_SIZE - 1, 0)] = 0;
    let chosenRng = createRng(1);
    for (let seed = 1; seed < 500; seed += 1) {
      const probe = createRng(seed);
      const nextIds = [0, 1, 2].map(
        () => SHAPES[probe.nextInt(SHAPES.length)]?.id,
      );
      if (!nextIds.includes('dot')) {
        chosenRng = createRng(seed);
        break;
      }
    }
    const afterRefill = placePiece(
      stateWith(tightBoard, [dot, null, null]),
      0,
      0,
      0,
      chosenRng,
    );
    expect(afterRefill.tray.every((s) => s !== null)).toBe(true);
    expect(afterRefill.gameOver).toBe(true);
  });
});
