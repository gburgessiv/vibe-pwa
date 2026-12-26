import type { SeededRng } from '../../lib/rng.ts';
import {
  DIFFICULTIES,
  PRESETS,
  type BestTimes,
  type Cell,
  type CellGesture,
  type Difficulty,
  type InputMode,
  type MinesweeperState,
} from './types.ts';

export interface ElapsedClock {
  readonly accumulatedMs: number;
  readonly runningSinceMs: number | null;
  readonly elapsedSec: number;
}

export function createClock(): ElapsedClock {
  return { accumulatedMs: 0, runningSinceMs: null, elapsedSec: 0 };
}

export function startClock(clock: ElapsedClock, nowMs: number): ElapsedClock {
  if (clock.runningSinceMs !== null) {
    return clock;
  }
  return { ...clock, runningSinceMs: nowMs };
}

export function pauseClock(clock: ElapsedClock, nowMs: number): ElapsedClock {
  if (clock.runningSinceMs === null) {
    return clock;
  }
  const accumulatedMs =
    clock.accumulatedMs + Math.max(0, nowMs - clock.runningSinceMs);
  return {
    accumulatedMs,
    runningSinceMs: null,
    elapsedSec: Math.floor(accumulatedMs / 1000),
  };
}

export function readClockSeconds(clock: ElapsedClock, nowMs: number): number {
  const runningMs =
    clock.runningSinceMs !== null
      ? Math.max(0, nowMs - clock.runningSinceMs)
      : 0;
  return Math.floor((clock.accumulatedMs + runningMs) / 1000);
}

export function finalizeWinClock(
  clock: ElapsedClock,
  nowMs: number,
): ElapsedClock {
  const paused = pauseClock(clock, nowMs);
  const winSec = Math.max(1, paused.elapsedSec);
  return {
    accumulatedMs: Math.max(paused.accumulatedMs, winSec * 1000),
    runningSinceMs: null,
    elapsedSec: winSec,
  };
}

function isValidIndex(state: MinesweeperState, index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < state.cells.length;
}

export function getNeighborIndices(
  rows: number,
  cols: number,
  index: number,
): number[] {
  const row = Math.floor(index / cols);
  const col = index % cols;
  const neighbors: number[] = [];
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const nr = row + dr;
      const nc = col + dc;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
        neighbors.push(nr * cols + nc);
      }
    }
  }
  return neighbors;
}

export function createInitialState(difficulty: Difficulty): MinesweeperState {
  const { rows, cols, mines } = PRESETS[difficulty];
  const cells: Cell[] = Array.from({ length: rows * cols }, () => ({
    isMine: false,
    revealed: false,
    flagged: false,
    adjacentMines: 0,
  }));
  return {
    difficulty,
    rows,
    cols,
    mineCount: mines,
    status: 'ready',
    cells,
    flagCount: 0,
    revealedCount: 0,
  };
}

function populateMines(
  state: MinesweeperState,
  safeIndex: number,
  rng: SeededRng,
): Cell[] {
  const total = state.rows * state.cols;
  const safeSet = new Set<number>([
    safeIndex,
    ...getNeighborIndices(state.rows, state.cols, safeIndex),
  ]);
  const excludeSafeZone = total - safeSet.size >= state.mineCount;

  const candidates: number[] = [];
  for (let i = 0; i < total; i += 1) {
    if (excludeSafeZone ? !safeSet.has(i) : i !== safeIndex) {
      candidates.push(i);
    }
  }

  const mineSet = new Set(rng.shuffle(candidates).slice(0, state.mineCount));
  return state.cells.map((cell, i) => {
    if (mineSet.has(i)) {
      return {
        isMine: true,
        revealed: false,
        flagged: cell.flagged,
        adjacentMines: 0,
      };
    }
    let adjacentMines = 0;
    for (const n of getNeighborIndices(state.rows, state.cols, i)) {
      if (mineSet.has(n)) {
        adjacentMines += 1;
      }
    }
    return {
      isMine: false,
      revealed: false,
      flagged: cell.flagged,
      adjacentMines,
    };
  });
}

function floodReveal(
  cells: Cell[],
  rows: number,
  cols: number,
  seeds: readonly number[],
): number {
  const queue = [...seeds];
  const queued = new Set(seeds);
  let newlyRevealed = 0;

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head];
    head += 1;
    if (idx === undefined) continue;
    const cell = cells[idx];
    if (!cell || cell.revealed || cell.flagged || cell.isMine) continue;

    cells[idx] = { ...cell, revealed: true };
    newlyRevealed += 1;

    if (cell.adjacentMines === 0) {
      for (const n of getNeighborIndices(rows, cols, idx)) {
        const neighbor = cells[n];
        if (
          neighbor &&
          !neighbor.revealed &&
          !neighbor.flagged &&
          !neighbor.isMine &&
          !queued.has(n)
        ) {
          queued.add(n);
          queue.push(n);
        }
      }
    }
  }
  return newlyRevealed;
}

function finalizeWin(cells: Cell[], currentFlags: number): number {
  let flags = currentFlags;
  for (let i = 0; i < cells.length; i += 1) {
    const cell = cells[i];
    if (cell && cell.isMine && !cell.flagged) {
      cells[i] = { ...cell, flagged: true };
      flags += 1;
    }
  }
  return flags;
}

function completeReveal(
  state: MinesweeperState,
  cells: Cell[],
  seeds: readonly number[],
): MinesweeperState {
  const added = floodReveal(cells, state.rows, state.cols, seeds);
  const revealedCount = state.revealedCount + added;
  const safeTotal = state.rows * state.cols - state.mineCount;

  if (revealedCount >= safeTotal) {
    const flagCount = finalizeWin(cells, state.flagCount);
    return {
      ...state,
      status: 'won',
      cells,
      flagCount,
      revealedCount,
    };
  }

  return {
    ...state,
    status: 'playing',
    cells,
    revealedCount,
  };
}

export function revealCell(
  state: MinesweeperState,
  index: number,
  rng: SeededRng,
): MinesweeperState {
  if (
    (state.status !== 'ready' && state.status !== 'playing') ||
    !isValidIndex(state, index)
  ) {
    return state;
  }
  const initialCell = state.cells[index];
  if (!initialCell || initialCell.revealed || initialCell.flagged) {
    return state;
  }

  const cells =
    state.status === 'ready'
      ? populateMines(state, index, rng)
      : state.cells.slice();
  const target = cells[index];
  if (!target) {
    return state;
  }

  if (target.isMine) {
    cells[index] = { ...target, revealed: true };
    return {
      ...state,
      status: 'lost',
      cells,
    };
  }

  return completeReveal(state, cells, [index]);
}

export function toggleFlag(
  state: MinesweeperState,
  index: number,
): MinesweeperState {
  if (
    (state.status !== 'ready' && state.status !== 'playing') ||
    !isValidIndex(state, index)
  ) {
    return state;
  }
  const target = state.cells[index];
  if (!target || target.revealed) {
    return state;
  }

  const cells = state.cells.slice();
  const nextFlagged = !target.flagged;
  cells[index] = { ...target, flagged: nextFlagged };
  return {
    ...state,
    cells,
    flagCount: state.flagCount + (nextFlagged ? 1 : -1),
  };
}

export function chordCell(
  state: MinesweeperState,
  index: number,
): MinesweeperState {
  if (state.status !== 'playing' || !isValidIndex(state, index)) {
    return state;
  }
  const target = state.cells[index];
  if (!target || !target.revealed || target.adjacentMines === 0) {
    return state;
  }

  const neighbors = getNeighborIndices(state.rows, state.cols, index);
  let flaggedNeighbors = 0;
  const hiddenUnflagged: number[] = [];
  for (const n of neighbors) {
    const neighbor = state.cells[n];
    if (!neighbor) continue;
    if (neighbor.flagged) {
      flaggedNeighbors += 1;
    } else if (!neighbor.revealed) {
      hiddenUnflagged.push(n);
    }
  }

  if (
    flaggedNeighbors !== target.adjacentMines ||
    hiddenUnflagged.length === 0
  ) {
    return state;
  }

  const cells = state.cells.slice();
  let hitMine = false;
  for (const n of hiddenUnflagged) {
    const cell = cells[n];
    if (cell?.isMine) {
      cells[n] = { ...cell, revealed: true };
      hitMine = true;
    }
  }

  if (hitMine) {
    return {
      ...state,
      status: 'lost',
      cells,
    };
  }

  return completeReveal(state, cells, hiddenUnflagged);
}

export function resolveCellAction(
  mode: InputMode,
  gesture: CellGesture,
): InputMode {
  return gesture === 'tap' ? mode : mode === 'dig' ? 'flag' : 'dig';
}

export function applyCellGesture(
  state: MinesweeperState,
  index: number,
  mode: InputMode,
  gesture: CellGesture,
  rng: SeededRng,
): MinesweeperState {
  if (gesture === 'tap' && isValidIndex(state, index)) {
    const cell = state.cells[index];
    if (cell?.revealed && cell.adjacentMines > 0) {
      return chordCell(state, index);
    }
  }
  return resolveCellAction(mode, gesture) === 'flag'
    ? toggleFlag(state, index)
    : revealCell(state, index, rng);
}

export function parseBestTimes(raw: string | null): BestTimes {
  const result: BestTimes = {};
  if (!raw) {
    return result;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return result;
    }
    const obj = parsed as Record<string, unknown>;
    for (const diff of DIFFICULTIES) {
      const value = obj[diff];
      if (
        typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value > 0
      ) {
        result[diff] = value;
      }
    }
  } catch {
    // Ignore corrupt persisted best times.
  }
  return result;
}

export function recordBestTime(
  times: BestTimes,
  difficulty: Difficulty,
  seconds: number,
): { times: BestTimes; isNewBest: boolean } {
  if (!Number.isSafeInteger(seconds) || seconds <= 0) {
    return { times, isNewBest: false };
  }
  const prev = times[difficulty];
  if (prev !== undefined && seconds >= prev) {
    return { times, isNewBest: false };
  }
  return {
    times: { ...times, [difficulty]: seconds },
    isNewBest: true,
  };
}
