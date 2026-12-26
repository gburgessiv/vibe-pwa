import { getNeighborIndices } from './engine.ts';
import type { MinesweeperState } from './types.ts';

interface Clue {
  readonly neighbors: readonly number[];
  readonly totalMines: number;
}

interface ReducedClue {
  readonly unknowns: ReadonlySet<number>;
  readonly remainingMines: number;
}

type MarkResult = 'added' | 'unchanged' | 'contradiction';

/**
 * Deduces all unrevealed cells that are guaranteed safe using visible revealed
 * numbers alone (never inspecting `cell.isMine` or trusting `cell.flagged`).
 *
 * Uses fixed-point propagation over:
 * 1. Single-clue forced-mine / forced-safe rules (including revealed 0s with
 *    hidden neighbors, such as wrong flags skipped by flood-reveal)
 * 2. Pairwise overlapping-clue subtraction (covers 1-1, 1-2, 1-2-1, 1-2-2-1,
 *    and general subset/overlap differences)
 * 3. Global remaining mine-count exhaustion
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

  const clues: Clue[] = [];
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
      clues.push({
        neighbors: hiddenNeighbors,
        totalMines: cell.adjacentMines,
      });
    }
  }

  if (unrevealed.length === 0) {
    return [];
  }

  const knownMines = new Set<number>();
  const knownSafe = new Set<number>();

  const markAll = (
    indices: Iterable<number>,
    target: Set<number>,
    opposite: ReadonlySet<number>,
  ): MarkResult => {
    let added = false;
    for (const idx of indices) {
      if (opposite.has(idx)) {
        return 'contradiction';
      }
      if (!target.has(idx)) {
        target.add(idx);
        added = true;
      }
    }
    return added ? 'added' : 'unchanged';
  };

  const reduceClues = (): ReducedClue[] | null => {
    const active: ReducedClue[] = [];
    for (const clue of clues) {
      let minesFound = 0;
      const unknowns = new Set<number>();
      for (const n of clue.neighbors) {
        if (knownMines.has(n)) {
          minesFound += 1;
        } else if (!knownSafe.has(n)) {
          unknowns.add(n);
        }
      }
      const remainingMines = clue.totalMines - minesFound;
      if (remainingMines < 0 || remainingMines > unknowns.size) {
        return null;
      }
      if (unknowns.size > 0) {
        active.push({ unknowns, remainingMines });
      }
    }
    return active;
  };

  let changed = true;
  while (changed) {
    changed = false;

    // Pass 1: single-clue forced safes and forced mines to fixed point.
    let active = reduceClues();
    if (active === null) {
      return [];
    }
    for (;;) {
      let singleChanged = false;
      for (const clue of active) {
        if (clue.remainingMines === 0) {
          const res = markAll(clue.unknowns, knownSafe, knownMines);
          if (res === 'contradiction') return [];
          if (res === 'added') {
            singleChanged = true;
            changed = true;
          }
        } else if (clue.remainingMines === clue.unknowns.size) {
          const res = markAll(clue.unknowns, knownMines, knownSafe);
          if (res === 'contradiction') return [];
          if (res === 'added') {
            singleChanged = true;
            changed = true;
          }
        }
      }
      if (!singleChanged) break;
      const next = reduceClues();
      if (next === null) {
        return [];
      }
      active = next;
    }

    // Pass 2: pairwise overlapping-clue difference rules (reusing `active`).
    const cluesByCell = new Map<number, number[]>();
    for (const [ci, clue] of active.entries()) {
      for (const u of clue.unknowns) {
        const list = cluesByCell.get(u);
        if (list) {
          list.push(ci);
        } else {
          cluesByCell.set(u, [ci]);
        }
      }
    }

    const seenPairs = new Set<number>();
    const clueCount = active.length;
    for (const list of cluesByCell.values()) {
      for (let i = 0; i < list.length; i += 1) {
        const aIdx = list[i];
        if (aIdx === undefined) continue;
        for (let j = i + 1; j < list.length; j += 1) {
          const bIdx = list[j];
          if (bIdx === undefined) continue;
          const pairKey = aIdx * clueCount + bIdx;
          if (seenPairs.has(pairKey)) continue;
          seenPairs.add(pairKey);

          const a = active[aIdx];
          const b = active[bIdx];
          if (!a || !b) continue;

          const onlyA: number[] = [];
          for (const u of a.unknowns) {
            if (!b.unknowns.has(u)) {
              onlyA.push(u);
            }
          }
          const onlyB: number[] = [];
          for (const u of b.unknowns) {
            if (!a.unknowns.has(u)) {
              onlyB.push(u);
            }
          }

          const diff = b.remainingMines - a.remainingMines;
          if (diff > onlyB.length || -diff > onlyA.length) {
            return [];
          }
          if (onlyA.length === 0 && onlyB.length === 0) continue;

          if (diff === onlyB.length) {
            const mineRes = markAll(onlyB, knownMines, knownSafe);
            if (mineRes === 'contradiction') return [];
            const safeRes = markAll(onlyA, knownSafe, knownMines);
            if (safeRes === 'contradiction') return [];
            if (mineRes === 'added' || safeRes === 'added') changed = true;
          } else if (-diff === onlyA.length) {
            const mineRes = markAll(onlyA, knownMines, knownSafe);
            if (mineRes === 'contradiction') return [];
            const safeRes = markAll(onlyB, knownSafe, knownMines);
            if (safeRes === 'contradiction') return [];
            if (mineRes === 'added' || safeRes === 'added') changed = true;
          }
        }
      }
    }

    if (changed) continue;

    // Pass 3: global remaining mine count.
    const remainingTotalMines = state.mineCount - knownMines.size;
    if (remainingTotalMines < 0) {
      return [];
    }
    const remainingUnknowns: number[] = [];
    for (const u of unrevealed) {
      if (!knownMines.has(u) && !knownSafe.has(u)) {
        remainingUnknowns.push(u);
      }
    }
    if (remainingTotalMines > remainingUnknowns.length) {
      return [];
    }
    if (remainingTotalMines === 0) {
      const res = markAll(remainingUnknowns, knownSafe, knownMines);
      if (res === 'contradiction') return [];
      if (res === 'added') changed = true;
    } else if (remainingTotalMines === remainingUnknowns.length) {
      const res = markAll(remainingUnknowns, knownMines, knownSafe);
      if (res === 'contradiction') return [];
      if (res === 'added') changed = true;
    }
  }

  return [...knownSafe].sort((a, b) => a - b);
}
