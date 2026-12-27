import { getNeighborIndices } from './engine.ts';
import type { MinesweeperState } from './types.ts';

const UNKNOWN = 0;
const SAFE = 1;
const MINE = 2;

type MarkValue = typeof SAFE | typeof MINE;
type MarkResult = 'added' | 'unchanged' | 'contradiction';

interface ActiveClue {
  readonly cells: number[];
  mines: number;
  readonly global?: boolean;
}

/**
 * Deduces all unrevealed cells that are guaranteed safe using visible revealed
 * numbers alone (never inspecting `cell.isMine` or trusting `cell.flagged`).
 *
 * Uses fixed-point propagation over:
 * 1. Single-clue forced-mine / forced-safe rules (including revealed 0s with
 *    hidden neighbors, such as wrong flags skipped by flood-reveal) and global
 *    remaining mine-count exhaustion
 * 2. Pairwise overlapping local-clue subtraction (covers 1-1, 1-2, 1-2-1,
 *    1-2-2-1, and general subset/overlap differences)
 */
export function findSafeHints(state: MinesweeperState): number[] {
  if (
    state.status !== 'playing' ||
    !Number.isInteger(state.rows) ||
    !Number.isInteger(state.cols) ||
    state.rows <= 0 ||
    state.cols <= 0 ||
    state.cells.length !== state.rows * state.cols ||
    !Number.isInteger(state.mineCount) ||
    state.mineCount < 0
  ) {
    return [];
  }

  const clues: ActiveClue[] = [];
  const unrevealed: number[] = [];

  for (const [i, cell] of state.cells.entries()) {
    if (!cell.revealed) {
      unrevealed.push(i);
      continue;
    }
    if (!Number.isInteger(cell.adjacentMines) || cell.adjacentMines < 0) {
      return [];
    }

    const hiddenNeighbors: number[] = [];
    for (const n of getNeighborIndices(state.rows, state.cols, i)) {
      const neighbor = state.cells[n];
      if (neighbor && !neighbor.revealed) {
        hiddenNeighbors.push(n);
      }
    }
    if (cell.adjacentMines > hiddenNeighbors.length) {
      return [];
    }
    if (hiddenNeighbors.length > 0) {
      clues.push({ cells: hiddenNeighbors, mines: cell.adjacentMines });
    }
  }

  if (unrevealed.length === 0) {
    return [];
  }
  clues.push({ cells: unrevealed, mines: state.mineCount, global: true });

  const total = state.cells.length;
  const marks = new Uint8Array(total);
  const mark = (cells: readonly number[], value: MarkValue): MarkResult => {
    let added = false;
    for (const idx of cells) {
      const prev = marks[idx];
      if (prev !== UNKNOWN) {
        if (prev !== value) return 'contradiction';
        continue;
      }
      marks[idx] = value;
      added = true;
    }
    return added ? 'added' : 'unchanged';
  };

  let changed = true;

  while (changed) {
    changed = false;

    // Pass 1: reduce clues in place, validate bounds, and apply forced single-clue & global deductions.
    let write = 0;
    for (const clue of clues) {
      let nextWrite = 0;
      for (const idx of clue.cells) {
        const m = marks[idx];
        if (m === MINE) {
          clue.mines -= 1;
        } else if (m === UNKNOWN) {
          clue.cells[nextWrite] = idx;
          nextWrite += 1;
        }
      }
      clue.cells.length = nextWrite;

      if (clue.mines < 0 || clue.mines > nextWrite) {
        return [];
      }
      if (nextWrite === 0) {
        continue;
      }
      if (clue.mines === 0 || clue.mines === nextWrite) {
        const res = mark(clue.cells, clue.mines === 0 ? SAFE : MINE);
        if (res === 'contradiction') return [];
        if (res === 'added') changed = true;
        continue;
      }
      clues[write] = clue;
      write += 1;
    }
    clues.length = write;

    if (changed) continue;

    // Pass 2: pairwise overlapping local-clue difference rules (skip global clue; local clues have <= 8 cells).
    for (let i = 0; i < clues.length; i += 1) {
      const a = clues[i];
      if (!a || a.global) continue;
      for (let j = i + 1; j < clues.length; j += 1) {
        const b = clues[j];
        if (!b || b.global) continue;
        if (!b.cells.some((u) => a.cells.includes(u))) continue;

        const onlyB = b.cells.filter((u) => !a.cells.includes(u));
        const onlyA = a.cells.filter((u) => !b.cells.includes(u));

        const diff = b.mines - a.mines;
        if (diff > onlyB.length || -diff > onlyA.length) {
          return [];
        }
        if (onlyA.length === 0 && onlyB.length === 0) continue;
        if (diff !== onlyB.length && -diff !== onlyA.length) continue;

        const [mines, safes] =
          diff === onlyB.length ? [onlyB, onlyA] : [onlyA, onlyB];
        const mineRes = mark(mines, MINE);
        if (mineRes === 'contradiction') return [];
        const safeRes = mark(safes, SAFE);
        if (safeRes === 'contradiction') return [];
        if (mineRes === 'added' || safeRes === 'added') {
          changed = true;
        }
      }
    }
  }

  const result: number[] = [];
  for (let i = 0; i < total; i += 1) {
    if (marks[i] === SAFE) {
      result.push(i);
    }
  }
  return result;
}
