import { describe, expect, it } from 'vitest';
import { createRng } from '../../lib/rng.ts';
import {
  applyCellGesture,
  chordCell,
  createClock,
  createInitialState,
  finalizeWinClock,
  getNeighborIndices,
  parseBestTimes,
  pauseClock,
  readClockSeconds,
  recordBestTime,
  resolveCellAction,
  revealCell,
  startClock,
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

  it('preserves pre-placed flags inside safe zone and on guaranteed generated mines', () => {
    // Flag neighbor cell 1 inside cell 0's 3x3 safe zone before first click
    let ready = freezeState(createInitialState('easy'));
    ready = freezeState(toggleFlag(ready, 1));
    const afterSafe = revealCell(ready, 0, createRng(7));
    expect(afterSafe.cells[1]?.isMine).toBe(false);
    expect(afterSafe.cells[1]?.flagged).toBe(true);
    expect(afterSafe.cells[1]?.revealed).toBe(false);
    expect(afterSafe.flagCount).toBe(1);

    // 2x2 with 3 mines guarantees cells 1, 2, 3 are all mines regardless of seed
    let tiny = freezeState(
      buildCustomState(2, 2, [], { mineCount: 3, status: 'ready' }),
    );
    tiny = freezeState(toggleFlag(tiny, 1));
    const afterTiny = revealCell(tiny, 0, createRng(11));
    expect(afterTiny.cells[0]?.isMine).toBe(false);
    expect(afterTiny.cells[0]?.revealed).toBe(true);
    expect(afterTiny.cells[1]?.isMine).toBe(true);
    expect(afterTiny.cells[1]?.flagged).toBe(true);
    expect(afterTiny.cells.filter((c) => c.isMine)).toHaveLength(3);
    expect(afterTiny.status).toBe('won');
    expect(afterTiny.flagCount).toBe(3);
  });

  it('flood-fills zero regions on rectangular boards while respecting flags', () => {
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

  it('toggles flags on and off, protects flagged cells, and guards invalid or revealed indices', () => {
    let state = freezeState(createInitialState('easy'));
    state = freezeState(toggleFlag(state, 20));
    expect(state.flagCount).toBe(1);
    expect(revealCell(state, 20, createRng(1))).toBe(state);

    const unflagged = toggleFlag(state, 20);
    expect(unflagged.flagCount).toBe(0);
    expect(unflagged.cells[20]?.flagged).toBe(false);

    const playing = revealCell(state, 0, createRng(5));
    expect(playing.cells[20]?.flagged).toBe(true);
    expect(playing.flagCount).toBe(1);

    // Already-revealed cell is a no-op for both flag and reveal
    expect(toggleFlag(playing, 0)).toBe(playing);
    expect(revealCell(playing, 0, createRng(1))).toBe(playing);
    expect(toggleFlag(playing, -1)).toBe(playing);
    expect(toggleFlag(playing, 81)).toBe(playing);
    expect(toggleFlag(playing, 1.5)).toBe(playing);
    expect(revealCell(playing, -1, createRng(1))).toBe(playing);
    expect(revealCell(playing, 81, createRng(1))).toBe(playing);
    expect(revealCell(playing, Number.NaN, createRng(1))).toBe(playing);
  });

  it('covers chordCell flood-fill counts, win path, over-flag/zero-hidden guards, and multi-mine loss', () => {
    const ready = createInitialState('easy');
    expect(chordCell(ready, 0)).toBe(ready);

    // 4x4 with mines at [0, 11, 14]. Reveal (0,1)=1, flag 0, chord 1 -> overlapping seeds [2, 4, 5, 6]
    let floodBoard = buildCustomState(4, 4, [0, 11, 14]);
    floodBoard = revealCell(floodBoard, 1, createRng(1));
    expect(chordCell(floodBoard, 2)).toBe(floodBoard); // unrevealed
    expect(chordCell(floodBoard, 1)).toBe(floodBoard); // under-flagged (0 < 1)
    expect(chordCell(floodBoard, -1)).toBe(floodBoard);
    expect(chordCell(floodBoard, 16)).toBe(floodBoard);
    expect(chordCell(floodBoard, 1.5)).toBe(floodBoard);

    // Over-flagged chord (2 > 1) must be a no-op
    const overFlagged = toggleFlag(toggleFlag(floodBoard, 0), 4);
    expect(chordCell(overFlagged, 1)).toBe(overFlagged);

    floodBoard = toggleFlag(floodBoard, 0);
    const afterChordFlood = chordCell(freezeState(floodBoard), 1);
    expect(afterChordFlood.status).toBe('playing');
    expect(afterChordFlood.revealedCount).toBe(7);
    expect(afterChordFlood.cells.filter((c) => c.revealed)).toHaveLength(7);
    for (const idx of [1, 2, 3, 4, 5, 6, 7]) {
      expect(afterChordFlood.cells[idx]?.revealed).toBe(true);
    }
    for (let idx = 8; idx < 16; idx += 1) {
      expect(afterChordFlood.cells[idx]?.revealed).toBe(false);
    }
    // Chord on revealed 0-cell and on satisfied cell with zero hidden unflagged neighbors while 'playing'
    expect(chordCell(afterChordFlood, 2)).toBe(afterChordFlood);
    expect(chordCell(afterChordFlood, 1)).toBe(afterChordFlood);

    // chordCell win path with mixed pre-flagged mine (0) and unflagged mine (8)
    let chordWin = buildCustomState(3, 3, [0, 8]);
    chordWin = toggleFlag(chordWin, 0);
    for (const idx of [1, 2, 3, 4, 5, 7]) {
      chordWin = revealCell(chordWin, idx, createRng(1));
    }
    expect(chordWin.status).toBe('playing');
    const won = chordCell(freezeState(chordWin), 3);
    expect(won.status).toBe('won');
    expect(won.flagCount).toBe(2);
    expect(won.cells[0]?.flagged).toBe(true);
    expect(won.cells[8]?.flagged).toBe(true);
    // Post-win guards on all three actions
    expect(revealCell(won, 0, createRng(1))).toBe(won);
    expect(toggleFlag(won, 0)).toBe(won);
    expect(chordCell(won, 1)).toBe(won);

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
  });

  it('tracks ElapsedClock pauses, sub-1s wins without visibilitychange clobber, and clock skew', () => {
    let clock = createClock();
    clock = startClock(clock, 1_000);
    expect(readClockSeconds(clock, 1_400)).toBe(0);
    // Backward clock skew never produces negative elapsed time
    expect(readClockSeconds(clock, 500)).toBe(0);
    clock = pauseClock(clock, 2_600);
    expect(clock.accumulatedMs).toBe(1_600);
    expect(clock.elapsedSec).toBe(1);
    // Backgrounded time (2_600 -> 12_600) is excluded
    clock = startClock(clock, 12_600);
    expect(readClockSeconds(clock, 13_100)).toBe(2);
    clock = pauseClock(clock, 13_100);
    expect(clock.elapsedSec).toBe(2);

    // Sub-1s win locks accumulatedMs >= 1000 so subsequent pauseClock/read stays 1s
    const fastStart = startClock(createClock(), 1_000);
    const fastWin = finalizeWinClock(fastStart, 1_350);
    expect(fastWin.elapsedSec).toBe(1);
    expect(fastWin.accumulatedMs).toBe(1_000);
    expect(pauseClock(fastWin, 5_000).elapsedSec).toBe(1);
    expect(readClockSeconds(fastWin, 5_000)).toBe(1);
  });

  it('auto-flags only unflagged mines on win without double-counting pre-flagged mines', () => {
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

  it('resolves mode-aware tap/hold gestures in dig and flag modes', () => {
    expect(resolveCellAction('dig', 'tap')).toBe('dig');
    expect(resolveCellAction('dig', 'hold')).toBe('flag');
    expect(resolveCellAction('flag', 'tap')).toBe('flag');
    expect(resolveCellAction('flag', 'hold')).toBe('dig');

    const rng = createRng(1);
    const ready = freezeState(createInitialState('easy'));

    // Dig mode: hold flags/unflags in ready; tap reveals safe first click and protects flags
    const heldFlag = applyCellGesture(ready, 1, 'dig', 'hold', rng);
    expect(heldFlag.cells[1]?.flagged).toBe(true);
    expect(heldFlag.status).toBe('ready');
    expect(applyCellGesture(freezeState(heldFlag), 1, 'dig', 'tap', rng)).toBe(
      heldFlag,
    );
    const heldUnflag = applyCellGesture(heldFlag, 1, 'dig', 'hold', rng);
    expect(heldUnflag.cells[1]?.flagged).toBe(false);

    const tappedDig = applyCellGesture(ready, 40, 'dig', 'tap', createRng(3));
    expect(tappedDig.status).toBe('playing');
    expect(tappedDig.cells[40]?.revealed).toBe(true);
    const playingFlag = applyCellGesture(
      freezeState(tappedDig),
      0,
      'dig',
      'hold',
      rng,
    );
    expect(playingFlag.cells[0]?.flagged).toBe(true);

    // Flag mode: tap flags/unflags; hold digs (incl. safe first click) and protects flags
    const tappedFlag = applyCellGesture(ready, 2, 'flag', 'tap', rng);
    expect(tappedFlag.cells[2]?.flagged).toBe(true);
    expect(tappedFlag.status).toBe('ready');
    expect(
      applyCellGesture(freezeState(tappedFlag), 2, 'flag', 'hold', rng),
    ).toBe(tappedFlag);
    const heldDig = applyCellGesture(ready, 40, 'flag', 'hold', createRng(3));
    expect(heldDig.status).toBe('playing');
    expect(heldDig.cells[40]?.revealed).toBe(true);
    const tappedUnflag = applyCellGesture(tappedFlag, 2, 'flag', 'tap', rng);
    expect(tappedUnflag.cells[2]?.flagged).toBe(false);

    // Hold in flag mode can hit a mine while playing
    const mineBoard = freezeState(buildCustomState(3, 3, [0, 8]));
    const lostByHold = applyCellGesture(mineBoard, 0, 'flag', 'hold', rng);
    expect(lostByHold.status).toBe('lost');
    expect(lostByHold.cells[0]?.revealed).toBe(true);
  });

  it('chords revealed numbers on tap in both modes and guards zero, OOB, and terminal cells', () => {
    const rng = createRng(1);
    let chordBoard = buildCustomState(3, 3, [0, 8]);
    chordBoard = revealCell(chordBoard, 3, rng);
    chordBoard = toggleFlag(chordBoard, 0);
    const frozenChord = freezeState(chordBoard);

    // Hold on a revealed numbered cell is a no-op in both modes
    expect(applyCellGesture(frozenChord, 3, 'dig', 'hold', rng)).toBe(
      frozenChord,
    );
    expect(applyCellGesture(frozenChord, 3, 'flag', 'hold', rng)).toBe(
      frozenChord,
    );

    // Tap chords satisfied revealed numbers in both dig and flag modes
    const chordedInDig = applyCellGesture(frozenChord, 3, 'dig', 'tap', rng);
    expect(chordedInDig.cells[1]?.revealed).toBe(true);
    expect(chordedInDig.cells[4]?.revealed).toBe(true);
    const chordedInFlag = applyCellGesture(frozenChord, 3, 'flag', 'tap', rng);
    expect(chordedInFlag.cells[1]?.revealed).toBe(true);
    expect(chordedInFlag.cells[4]?.revealed).toBe(true);

    // Revealed 0-cell safely no-ops on tap in both modes
    let zeroBoard = buildCustomState(3, 3, [8]);
    zeroBoard = revealCell(zeroBoard, 0, rng);
    const frozenZero = freezeState(zeroBoard);
    expect(applyCellGesture(frozenZero, 0, 'dig', 'tap', rng)).toBe(frozenZero);
    expect(applyCellGesture(frozenZero, 0, 'flag', 'tap', rng)).toBe(
      frozenZero,
    );

    // Out-of-bounds and terminal-state guards (including tap on revealed number)
    expect(applyCellGesture(frozenChord, -1, 'dig', 'tap', rng)).toBe(
      frozenChord,
    );
    expect(applyCellGesture(frozenChord, 9, 'flag', 'hold', rng)).toBe(
      frozenChord,
    );
    const lostWithNumber = freezeState(
      buildCustomState(3, 3, [0, 8], {
        status: 'lost',
        cells: chordBoard.cells.map((c, i) =>
          i === 0 ? { ...c, revealed: true } : c,
        ),
      }),
    );
    expect(applyCellGesture(lostWithNumber, 1, 'dig', 'tap', rng)).toBe(
      lostWithNumber,
    );
    expect(applyCellGesture(lostWithNumber, 3, 'dig', 'tap', rng)).toBe(
      lostWithNumber,
    );
    const wonBoard = freezeState(
      buildCustomState(3, 3, [0, 8], {
        status: 'won',
        flagCount: 2,
        cells: chordBoard.cells.map((c) =>
          c.isMine ? { ...c, flagged: true } : { ...c, revealed: true },
        ),
      }),
    );
    expect(applyCellGesture(wonBoard, 3, 'flag', 'tap', rng)).toBe(wonBoard);
    expect(applyCellGesture(wonBoard, 0, 'flag', 'hold', rng)).toBe(wonBoard);
  });
});
