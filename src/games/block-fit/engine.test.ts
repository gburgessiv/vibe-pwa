import { describe, expect, it } from 'vitest';
import { createRng } from '../../lib/rng.ts';
import {
  GRID_GAP_PX,
  GRID_PAD_PX,
  TOUCH_LIFT_PX,
  canPlace,
  cellIndex,
  computeDragPlacement,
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

  it('creates deterministic states, consumes tray slots partially, and refills playable trays', () => {
    const rngA = createRng(42);
    const rngB = createRng(42);
    const initA = createInitialState(rngA);
    const initB = createInitialState(rngB);

    expect(initA.board).toHaveLength(BOARD_SIZE * BOARD_SIZE);
    expect(initA.board.every((v) => v === 0)).toBe(true);
    expect(initA.tray).toHaveLength(TRAY_SIZE);
    expect(initA.score).toBe(0);
    expect(initA.streak).toBe(0);
    expect(initA.gameOver).toBe(false);
    expect(initA.lastCleared).toEqual({ rows: [], cols: [] });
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
    expect(thirdA.gameOver).toBe(false);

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

  it('clears single row, single col, far edges (9,9), and multi-line cross clears keeping survivors intact', () => {
    const dot = shapeById('dot');
    const sq2 = shapeById('sq2');
    const rng = createRng(1);

    // Far-edge row 9 + col 9 simultaneous clear
    const edgeBoard = createEmptyBoard();
    for (let i = 0; i < BOARD_SIZE - 1; i += 1) {
      edgeBoard[cellIndex(BOARD_SIZE - 1, i)] = 3;
      edgeBoard[cellIndex(i, BOARD_SIZE - 1)] = 5;
    }
    edgeBoard[cellIndex(4, 4)] = 2;
    const afterEdge = placePiece(
      stateWith(edgeBoard, [dot, dot, dot]),
      0,
      BOARD_SIZE - 1,
      BOARD_SIZE - 1,
      rng,
    );
    expect(afterEdge.lastCleared).toEqual({
      rows: [BOARD_SIZE - 1],
      cols: [BOARD_SIZE - 1],
    });
    expect(afterEdge.board[cellIndex(BOARD_SIZE - 1, 0)]).toBe(0);
    expect(afterEdge.board[cellIndex(0, BOARD_SIZE - 1)]).toBe(0);
    expect(afterEdge.board[cellIndex(4, 4)]).toBe(2);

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
    // Multi-line clear increments streak by 1 (not by linesCleared)
    expect(afterMulti.streak).toBe(1);
    // 4 placed + (3 * 10 + 2 * 10) = 54
    expect(afterMulti.score).toBe(54);
  });

  it('tracks streak >= 3, combines multi-line and streak bonuses, and resets on non-clear', () => {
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

    // Combined multi-line clear (1 row + 1 col) while streak is already 2
    const comboBoard = createEmptyBoard();
    for (let i = 0; i < BOARD_SIZE - 1; i += 1) {
      comboBoard[cellIndex(0, i)] = 3;
      comboBoard[cellIndex(i + 1, 9)] = 4;
    }
    const combo = placePiece(
      stateWith(comboBoard, [dot, dot, dot], { score: 100, streak: 2 }),
      0,
      0,
      9,
      rng,
    );
    expect(combo.lastCleared).toEqual({ rows: [0], cols: [9] });
    expect(combo.streak).toBe(3);
    // 100 + 1 cell + (2 * 10 + 10) lineBonus + (2 * 5) streakBonus = 141
    expect(combo.score).toBe(141);

    const reset = placePiece(
      stateWith([...s3.board], [dot, dot, dot], {
        score: s3.score,
        streak: s3.streak,
      }),
      0,
      5,
      5,
      rng,
    );
    expect(reset.streak).toBe(0);
    expect(reset.score).toBe(52);
    expect(reset.lastCleared).toEqual({ rows: [], cols: [] });
    expect(reset.board[cellIndex(5, 5)]).toBe(dot.color);
    expect(reset.board[cellIndex(5, 4)]).toBe(0);
  });

  it('handles game-over, multi-slot hasAnyValidMove, post-clear game-over, and invalid moves', () => {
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
    // Skipping an unplaceable non-null earlier slot finds a valid later slot
    expect(hasAnyValidMove(stuckBoard, [sq3, dot, null])).toBe(true);
    expect(hasAnyValidMove(stuckBoard, [sq3, null, dot])).toBe(true);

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

    // Rows 0 and 1 are filled except col 9; row 2 is empty; rows 3+ prevent any 3x3.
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
    for (const r of [4, 5, 7, 8]) {
      for (const c of [2, 5, 8]) {
        rescueBoard[cellIndex(r, c)] = 4;
      }
    }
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

    // Post-refill game over: isolated diagonal holes keep every row/col incomplete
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

  it('computes drag placement geometry, touch lift, edge snapping, and collapsed-grid guards', () => {
    const empty = createEmptyBoard();
    const dot = shapeById('dot');
    const sq2 = shapeById('sq2');
    // Exact 322x322 grid => usable 300 => cellW/cellH = 30, step = 32
    const rect = { left: 100, top: 200, width: 322, height: 322 };

    // Mouse centered on cell (0, 0)
    const originX = rect.left + GRID_PAD_PX + 15;
    const originY = rect.top + GRID_PAD_PX + 15;
    const mouseOrigin = computeDragPlacement(
      rect,
      dot,
      originX,
      originY,
      false,
      empty,
    );
    expect(mouseOrigin.ghostCellPx).toBe(30);
    expect(mouseOrigin.target).toEqual({ row: 0, col: 0 });

    // Touch lifts ghost upward by TOUCH_LIFT_PX
    const touchHit = computeDragPlacement(
      rect,
      dot,
      originX,
      originY + TOUCH_LIFT_PX,
      true,
      empty,
    );
    expect(touchHit.ghostTop).toBe(mouseOrigin.ghostTop);
    expect(touchHit.target).toEqual({ row: 0, col: 0 });

    // Even-sized shape (2x2) snapped at bottom-right edge (8, 8)
    const step = 30 + GRID_GAP_PX;
    const sq2Width = 2 * 30 + GRID_GAP_PX;
    const bottomRight = computeDragPlacement(
      rect,
      sq2,
      rect.left + GRID_PAD_PX + 8 * step + sq2Width / 2,
      rect.top + GRID_PAD_PX + 8 * step + sq2Width / 2,
      false,
      empty,
    );
    expect(bottomRight.target).toEqual({ row: 8, col: 8 });

    // Overlap and out-of-bounds return null target
    const blocked = createEmptyBoard();
    blocked[cellIndex(0, 0)] = 2;
    expect(
      computeDragPlacement(rect, dot, originX, originY, false, blocked).target,
    ).toBeNull();
    expect(
      computeDragPlacement(rect, dot, rect.left - 80, originY, false, empty)
        .target,
    ).toBeNull();

    // Fractional rect dimensions still snap cleanly
    const fracRect = { left: 10.5, top: 20.5, width: 315.4, height: 315.4 };
    const fracPlacement = computeDragPlacement(
      fracRect,
      dot,
      fracRect.left + fracRect.width / 2,
      fracRect.top + fracRect.height / 2,
      false,
      empty,
    );
    expect(fracPlacement.target).not.toBeNull();

    // Collapsed 0x0 and 22x22 rects (usable === 0) must return target: null
    expect(
      computeDragPlacement(
        { left: 0, top: 0, width: 0, height: 0 },
        dot,
        0,
        0,
        false,
        empty,
      ).target,
    ).toBeNull();
    expect(
      computeDragPlacement(
        { left: 0, top: 0, width: 22, height: 22 },
        dot,
        11,
        11,
        false,
        empty,
      ).target,
    ).toBeNull();
  });
});
