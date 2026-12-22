import { describe, expect, it } from 'vitest';
import { createRng } from '../../lib/rng.ts';
import {
  chordCell,
  createInitialState,
  getNeighborIndices,
  parseBestTimes,
  recordBestTime,
  revealCell,
  toggleFlag,
} from './engine.ts';
import { PRESETS, type Cell, type MinesweeperState } from './types.ts';

function freezeState(state: MinesweeperState): MinesweeperState {
  for (const cell of state.cells) {
    Object.freeze(cell);
  }
  Object.freeze(state.cells);
  return Object.freeze(state);
}

function buildCustomState(
  rows: number,
  cols: number,
  mineIndices: readonly number[],
  overrides: Partial<MinesweeperState> = {},
): MinesweeperState {
  const mineSet = new Set(mineIndices);
  const cells: Cell[] = Array.from({ length: rows * cols }, (_, i) => {
    const isMine = mineSet.has(i);
    let adjacentMines = 0;
    if (!isMine) {
      for (const n of getNeighborIndices(rows, cols, i)) {
        if (mineSet.has(n)) adjacentMines += 1;
      }
    }
    return { isMine, revealed: false, flagged: false, adjacentMines };
  });
  return {
    difficulty: 'easy',
    rows,
    cols,
    mineCount: mineSet.size,
    status: 'playing',
    cells,
    flagCount: 0,
    revealedCount: 0,
    ...overrides,
  };
}

describe('minesweeper engine', () => {
  it('computes neighbor indices accurately on a rectangular 3x4 board', () => {
    expect(getNeighborIndices(3, 4, 0)).toEqual([1, 4, 5]);
    expect(getNeighborIndices(3, 4, 1)).toEqual([0, 2, 4, 5, 6]);
    expect(getNeighborIndices(3, 4, 5)).toEqual([0, 1, 2, 4, 6, 8, 9, 10]);
    expect(getNeighborIndices(3, 4, 11)).toEqual([6, 7, 10]);
  });

  it('initializes presets with matching board size and ready status', () => {
    for (const [difficulty, preset] of Object.entries(PRESETS) as [
      keyof typeof PRESETS,
      (typeof PRESETS)[keyof typeof PRESETS],
    ][]) {
      const state = createInitialState(difficulty);
      expect(state.rows).toBe(preset.rows);
      expect(state.cols).toBe(preset.cols);
      expect(state.mineCount).toBe(preset.mines);
      expect(state.cells).toHaveLength(preset.rows * preset.cols);
      expect(state.status).toBe('ready');
      expect(state.flagCount).toBe(0);
      expect(state.revealedCount).toBe(0);
    }
  });

  it('guarantees a 3x3 safe first click and accurate adjacency counts across corners and center', () => {
    for (const [firstIdx, seed] of [
      [0, 1],
      [8, 2],
      [40, 3],
      [80, 4],
    ] as const) {
      const ready = freezeState(createInitialState('easy'));
      const after = revealCell(ready, firstIdx, createRng(seed));
      expect(after.status).toBe('playing');

      const safeZone = new Set([
        firstIdx,
        ...getNeighborIndices(after.rows, after.cols, firstIdx),
      ]);
      for (const idx of safeZone) {
        expect(after.cells[idx]?.isMine).toBe(false);
        expect(after.cells[idx]?.revealed).toBe(true);
      }

      const mineTotal = after.cells.filter((c) => c.isMine).length;
      expect(mineTotal).toBe(PRESETS.easy.mines);

      for (let i = 0; i < after.cells.length; i += 1) {
        const cell = after.cells[i];
        if (!cell || cell.isMine) continue;
        const expected = getNeighborIndices(after.rows, after.cols, i).filter(
          (n) => after.cells[n]?.isMine,
        ).length;
        expect(cell.adjacentMines).toBe(expected);
      }
    }
  });

  it('falls back to single-cell first-click safety when the board is too small for 3x3', () => {
    const tiny = freezeState(
      buildCustomState(2, 2, [], {
        mineCount: 3,
        status: 'ready',
      }),
    );
    const after = revealCell(tiny, 0, createRng(11));
    expect(after.cells[0]?.isMine).toBe(false);
    expect(after.cells[0]?.revealed).toBe(true);
    expect(after.cells.filter((c) => c.isMine)).toHaveLength(3);
    expect(after.status).toBe('won');
    expect(after.flagCount).toBe(3);
  });

  it('flood-fills zero regions on rectangular boards while respecting flags', () => {
    // 3x4 with mine at bottom-right (11). Flag cell (1,1)=5 before revealing (0,0)=0.
    let state = freezeState(buildCustomState(3, 4, [11]));
    state = freezeState(toggleFlag(state, 5));
    expect(state.flagCount).toBe(1);
    const revealed = revealCell(state, 0, createRng(1));
    expect(revealed.cells[5]?.flagged).toBe(true);
    expect(revealed.cells[5]?.revealed).toBe(false);
    expect(revealed.cells[10]?.revealed).toBe(true);
    expect(revealed.cells[11]?.revealed).toBe(false);
    expect(revealed.status).toBe('playing');
    expect(revealed.revealedCount).toBe(10);
  });

  it('handles direct mine hits in playing state and post-loss guards', () => {
    const state = freezeState(buildCustomState(3, 3, [0, 8]));
    const lost = revealCell(state, 0, createRng(1));
    expect(lost.status).toBe('lost');
    expect(lost.cells[0]?.revealed).toBe(true);
    expect(lost.cells[8]?.revealed).toBe(false);
    expect(lost.revealedCount).toBe(0);
    expect(revealCell(lost, 1, createRng(1))).toBe(lost);
    expect(toggleFlag(lost, 1)).toBe(lost);
    expect(chordCell(lost, 1)).toBe(lost);
  });

  it('toggles flags on and off, protects flagged cells, and guards invalid indices', () => {
    let state = freezeState(createInitialState('easy'));
    state = freezeState(toggleFlag(state, 20));
    expect(state.flagCount).toBe(1);
    expect(revealCell(state, 20, createRng(1))).toBe(state);

    // Unflagging decrements flagCount
    const unflagged = toggleFlag(state, 20);
    expect(unflagged.flagCount).toBe(0);
    expect(unflagged.cells[20]?.flagged).toBe(false);

    // First click elsewhere keeps flag on cell 20
    const playing = revealCell(state, 0, createRng(5));
    expect(playing.cells[20]?.flagged).toBe(true);
    expect(playing.flagCount).toBe(1);

    // Cannot flag revealed cells or invalid indices
    expect(toggleFlag(playing, 0)).toBe(playing);
    expect(toggleFlag(playing, -1)).toBe(playing);
    expect(toggleFlag(playing, 81)).toBe(playing);
    expect(toggleFlag(playing, 1.5)).toBe(playing);
    expect(revealCell(playing, -1, createRng(1))).toBe(playing);
    expect(revealCell(playing, 81, createRng(1))).toBe(playing);
    expect(revealCell(playing, Number.NaN, createRng(1))).toBe(playing);
  });

  it('chords flood-fills while playing, guards invalid states, and reveals multiple unflagged mines on wrong chord', () => {
    // Guard: 'ready' state
    const ready = createInitialState('easy');
    expect(chordCell(ready, 0)).toBe(ready);

    // 4x4 with mine at (0,0)=0 and (3,3)=15. Reveal (0,1)=1 (adj=1) and (1,1)=5 (adj=1).
    let state = buildCustomState(4, 4, [0, 15]);
    state = revealCell(state, 1, createRng(1));
    expect(state.cells[1]?.adjacentMines).toBe(1);
    // Guard: unrevealed cell, mismatch flag count, invalid indices
    expect(chordCell(state, 2)).toBe(state);
    expect(chordCell(state, 1)).toBe(state);
    expect(chordCell(state, -1)).toBe(state);
    expect(chordCell(state, 16)).toBe(state);
    expect(chordCell(state, 1.5)).toBe(state);

    // Flag mine 0, chord cell 1 -> opens neighbor (0,2)=2 (0-adj) causing flood-fill while still 'playing' (Wait: (3,3)=15 keeps all safe cells revealed -> won!)
    // Put a second pocket mine at (3,2)=14? Just put mines at (0,0)=0 and (2,3)=11 and reveal (0,1)=1 -> (3,3)=15 stays hidden behind wall!
    let floodBoard = buildCustomState(4, 4, [0, 11, 14]);
    floodBoard = revealCell(floodBoard, 1, createRng(1));
    floodBoard = toggleFlag(floodBoard, 0);
    const afterChordFlood = chordCell(freezeState(floodBoard), 1);
    expect(afterChordFlood.status).toBe('playing');
    expect(afterChordFlood.cells[2]?.revealed).toBe(true);
    expect(afterChordFlood.cells[15]?.revealed).toBe(false);
    // Guard: chord on revealed 0-cell
    expect(chordCell(afterChordFlood, 2)).toBe(afterChordFlood);

    // Multi-mine wrong chord: 3x3 with mines at 0 and 2, reveal center 4 (adj=2), wrongly flag 1 and 3
    let multi = buildCustomState(3, 3, [0, 2]);
    multi = revealCell(multi, 4, createRng(1));
    multi = toggleFlag(multi, 1);
    multi = toggleFlag(multi, 3);
    const lost = chordCell(freezeState(multi), 4);
    expect(lost.status).toBe('lost');
    expect(lost.cells[0]?.revealed).toBe(true);
    expect(lost.cells[2]?.revealed).toBe(true);
    expect(lost.cells[5]?.revealed).toBe(false);

    // Satisfied cell with zero hidden unflagged neighbors returns same state
    let doneNeighbors = buildCustomState(2, 2, [0]);
    doneNeighbors = toggleFlag(doneNeighbors, 0);
    doneNeighbors = revealCell(doneNeighbors, 1, createRng(1));
    doneNeighbors = revealCell(doneNeighbors, 2, createRng(1));
    // Reveal 3 finishes game (won); verify chordCell returns same state on won board
    const won = revealCell(doneNeighbors, 3, createRng(1));
    expect(won.status).toBe('won');
    expect(chordCell(won, 1)).toBe(won);
  });

  it('auto-flags only unflagged mines on win without double-counting pre-flagged mines', () => {
    // 3x3 with mines at 0 and 8; pre-flag mine 0 before winning
    let state = buildCustomState(3, 3, [0, 8]);
    state = toggleFlag(state, 0);
    for (const idx of [1, 2, 3, 4, 5, 7]) {
      state = revealCell(state, idx, createRng(1));
    }
    expect(state.status).toBe('playing');
    expect(state.flagCount).toBe(1);
    const won = revealCell(freezeState(state), 6, createRng(1));
    expect(won.status).toBe('won');
    expect(won.flagCount).toBe(2);
    expect(won.cells[0]?.flagged).toBe(true);
    expect(won.cells[8]?.flagged).toBe(true);
  });

  it('parses and updates best times safely', () => {
    expect(parseBestTimes(null)).toEqual({});
    expect(parseBestTimes('')).toEqual({});
    expect(parseBestTimes('bad json')).toEqual({});
    expect(parseBestTimes('[]')).toEqual({});
    expect(parseBestTimes('null')).toEqual({});
    expect(parseBestTimes('123')).toEqual({});
    expect(
      parseBestTimes(
        JSON.stringify({
          easy: 42,
          medium: 0,
          hard: '10',
          extra: 10,
        }),
      ),
    ).toEqual({ easy: 42 });
    expect(
      parseBestTimes(
        JSON.stringify({
          easy: -1,
          medium: 1.5,
          hard: Number.MAX_SAFE_INTEGER + 1,
        }),
      ),
    ).toEqual({});

    const r1 = recordBestTime({}, 'easy', 50);
    expect(r1).toEqual({ times: { easy: 50 }, isNewBest: true });
    // Tie returns same object and isNewBest: false
    const tie = recordBestTime(r1.times, 'easy', 50);
    expect(tie.isNewBest).toBe(false);
    expect(tie.times).toBe(r1.times);
    const worse = recordBestTime(r1.times, 'easy', 55);
    expect(worse.isNewBest).toBe(false);
    expect(worse.times).toBe(r1.times);
    const r2 = recordBestTime(r1.times, 'medium', 80);
    expect(r2).toEqual({ times: { easy: 50, medium: 80 }, isNewBest: true });
    const r3 = recordBestTime(r2.times, 'easy', 30);
    expect(r3).toEqual({ times: { easy: 30, medium: 80 }, isNewBest: true });
    for (const invalid of [
      0,
      -5,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(recordBestTime(r3.times, 'easy', invalid).isNewBest).toBe(false);
    }
  });
});
