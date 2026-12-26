import { describe, expect, it } from 'vitest';
import { createRng } from '../../lib/rng.ts';
import {
  createInitialState,
  getNeighborIndices,
  revealCell,
  toggleFlag,
} from './engine.ts';
import { findSafeHints } from './hint.ts';
import {
  DIFFICULTIES,
  type Cell,
  type GameStatus,
  type MinesweeperState,
} from './types.ts';

/**
 * Builds a consistent custom MinesweeperState from an ASCII layout:
 * - `*`: unrevealed mine
 * - `M`: flagged mine (unrevealed)
 * - `.`: unrevealed safe cell
 * - `F`: wrongly flagged safe cell (unrevealed)
 * - `r`: revealed safe cell (adjacentMines computed automatically)
 */
function buildBoard(
  rows: readonly string[],
  status: GameStatus = 'playing',
): MinesweeperState {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const chars: string[] = [];
  for (const row of rows) {
    expect(row.length).toBe(width);
    for (const ch of row) {
      chars.push(ch);
    }
  }

  const mineSet = new Set<number>();
  for (const [i, ch] of chars.entries()) {
    if (ch === '*' || ch === 'M') {
      mineSet.add(i);
    }
  }

  let flagCount = 0;
  let revealedCount = 0;
  const cells: Cell[] = chars.map((ch, i) => {
    const isMine = mineSet.has(i);
    const revealed = ch === 'r';
    const flagged = ch === 'M' || ch === 'F';
    if (flagged) flagCount += 1;
    if (revealed) revealedCount += 1;

    let adjacentMines = 0;
    if (!isMine) {
      for (const n of getNeighborIndices(height, width, i)) {
        if (mineSet.has(n)) {
          adjacentMines += 1;
        }
      }
    }
    return { isMine, revealed, flagged, adjacentMines };
  });

  return {
    difficulty: 'easy',
    rows: height,
    cols: width,
    mineCount: mineSet.size,
    status,
    cells,
    flagCount,
    revealedCount,
  };
}

describe('findSafeHints', () => {
  it('returns empty for non-playing statuses and fully revealed boards', () => {
    expect(findSafeHints(createInitialState('easy'))).toEqual([]);
    expect(findSafeHints(buildBoard(['r*', 'rr'], 'won'))).toEqual([]);
    expect(findSafeHints(buildBoard(['r*', 'rr'], 'lost'))).toEqual([]);
    expect(findSafeHints(buildBoard(['rr', 'rr'], 'playing'))).toEqual([]);
  });

  it('deduces forced mines and trivially safe cells via single-clue propagation', () => {
    // 2x3 board with no 0-clues:
    // Row 0: r(1), r(1), .
    // Row 1: *,    r(1), .
    // (0,0) has only (1,0)=3 hidden -> forced mine; (0,1)/(1,1) then force [2, 5] safe.
    const state = buildBoard(['rr.', '*r.']);
    expect(findSafeHints(state)).toEqual([2, 5]);
  });

  it('highlights unrevealed cells adjacent to revealed 0s (e.g. wrong flag skipped by flood-reveal)', () => {
    // Realistic gameplay flow: flag cell 1 before first click at cell 0, then reveal cell 0.
    const rng = createRng(42);
    let state = createInitialState('easy');
    state = toggleFlag(state, 1);
    state = revealCell(state, 0, rng);
    expect(state.cells[0]?.revealed).toBe(true);
    expect(state.cells[0]?.adjacentMines).toBe(0);
    expect(state.cells[1]?.revealed).toBe(false);
    expect(state.cells[1]?.flagged).toBe(true);

    // Cell 1 is adjacent to revealed 0 at index 0 -> must be highlighted safe!
    expect(findSafeHints(state)).toContain(1);
  });

  it('solves the classic 1-1 wall subset pattern', () => {
    // 2x4 board with no 0-clues:
    // Row 0: r(1), r(1), r(1), *
    // Row 1: *,    .,    .,    .
    // (0,0) sees {4,5} = 1; (0,1) sees {4,5,6} = 1 -> subset forces index 6 safe.
    const state = buildBoard(['rrr*', '*...']);
    expect(findSafeHints(state)).toEqual([6]);
  });

  it('solves the classic 1-2-1 and 1-2-2-1 edge patterns', () => {
    // 1-2-1: Row 0 = r(1), r(2), r(1); Row 1 = *, ., * -> forces index 4 safe.
    expect(findSafeHints(buildBoard(['rrr', '*.*']))).toEqual([4]);

    // 1-2-2-1: Row 0 = r(1), r(2), r(2), r(1); Row 1 = ., *, *, . -> forces [4, 7] safe.
    expect(findSafeHints(buildBoard(['rrrr', '.**.']))).toEqual([4, 7]);
  });

  it('solves non-subset overlapping 1-2 differences in both orientations', () => {
    // diff === onlyB.length:
    // (0,1) count 1 unknowns {0,4,5,6}; (0,2) count 3 unknowns {3,5,6,7} -> {3,7} mines, {0,4} safe.
    expect(findSafeHints(buildBoard(['.rr*', '.*.*']))).toEqual([0, 4]);

    // Symmetric (-diff === onlyA.length):
    // (0,1) count 3 unknowns {0,4,5,6}; (0,2) count 1 unknowns {3,5,6,7} -> {0,4} mines, {3,7} safe.
    expect(findSafeHints(buildBoard(['*rr.', '*.*.']))).toEqual([3, 7]);
  });

  it('uses global mine count to deduce disconnected safe cells once all mines are known', () => {
    // 2x4 board with 1 mine at (1,0)=4 and no 0-clues:
    // Row 0: r(1), r(1), ., .
    // Row 1: *,    r(1), ., .
    // Pass 1 deduces mine 4 and safes [2, 6]; cells [3, 7] have zero revealed neighbors
    // and can only be deduced by Pass 3 (remainingTotalMines === 0).
    const state = buildBoard(['rr..', '*r..']);
    expect(findSafeHints(state)).toEqual([2, 3, 6, 7]);
  });

  it('chains Pass 2 -> Pass 1 -> Pass 3 across multiple iterations', () => {
    // 2x6 board with 2 mines at indices 6 and 8:
    // Pass 1 finds nothing; Pass 2 (1-2-1 on cols 0..2) marks mines 6 & 8;
    // Pass 1 then marks 7, 4, 10 safe; Pass 3 marks disconnected [5, 11] safe.
    const state = buildBoard(['rrrr..', '*.*r..']);
    expect(findSafeHints(state)).toEqual([4, 5, 7, 10, 11]);
  });

  it('never trusts wrong user flags and still highlights wrongly flagged safe cells', () => {
    // (1,0) is an unflagged mine ('*'); (0,2) is a wrongly flagged safe cell ('F').
    // Solver ignores flags, deduces mine 3, and highlights both safe hidden cells [2, 5].
    const state = buildBoard(['rrF', '*r.']);
    expect(findSafeHints(state)).toEqual([2, 5]);

    // Wrong flag on a 50/50 board must never trick the solver into highlighting the mine.
    expect(findSafeHints(buildBoard(['rF', '*r']))).toEqual([]);
  });

  it('never peeks at cell.isMine on ambiguous 50/50 boards', () => {
    expect(findSafeHints(buildBoard(['r*', '.r']))).toEqual([]);
    expect(findSafeHints(buildBoard(['r.', '*r']))).toEqual([]);
  });

  it('aborts cleanly and returns empty on contradictory or malformed states', () => {
    // 1. Revealed clue adjacentMines > hiddenNeighbors (during initial scan).
    const base = buildBoard(['rr', '.r']);
    const tooHigh: MinesweeperState = {
      ...base,
      cells: base.cells.map((c, i) =>
        i === 0 ? { ...c, adjacentMines: 3 } : c,
      ),
    };
    expect(findSafeHints(tooHigh)).toEqual([]);

    // 2. Revealed clue with remainingMines < 0 after forced mines in Pass 1.
    const overForcedBase = buildBoard(['rrr', '*r*']);
    const overForced: MinesweeperState = {
      ...overForcedBase,
      cells: overForcedBase.cells.map((c, i) =>
        i === 1 ? { ...c, adjacentMines: 1 } : c,
      ),
    };
    expect(findSafeHints(overForced)).toEqual([]);

    // 3. Pass 2 contradiction: identical unknown sets with different counts alongside a solvable clue.
    // Row 0: r(1) r(2) .   -> (0,0) and (1,0) share identical unknowns {3,4} with counts 1 vs 2!
    const pass2Base = buildBoard(['rr..', '..r.', 'r*..']);
    const pass2Broken: MinesweeperState = {
      ...pass2Base,
      cells: pass2Base.cells.map((c, i) =>
        i === 0
          ? { ...c, adjacentMines: 1 }
          : i === 1
            ? { ...c, adjacentMines: 3 }
            : c,
      ),
    };
    expect(findSafeHints(pass2Broken)).toEqual([]);

    // 4. Pass 3 contradiction: remainingTotalMines < 0 (mineCount too low) and > remainingUnknowns.
    const solvable = buildBoard(['rr.', '*r.']);
    expect(findSafeHints({ ...solvable, mineCount: 0 })).toEqual([]);
    expect(findSafeHints({ ...solvable, mineCount: 5 })).toEqual([]);

    // 5. Pass 3 marks remaining unknowns as mines when remainingTotalMines === remainingUnknowns,
    //    which detects no safe cells (and triggers abort if inconsistent).
    const allMinesLeft = buildBoard(['r.', '..']);
    expect(findSafeHints({ ...allMinesLeft, mineCount: 3 })).toEqual([]);

    // 6. Malformed dimensions.
    expect(findSafeHints({ ...solvable, cols: 0 })).toEqual([]);
  });

  it('only ever suggests genuinely safe unrevealed cells across seeded random games', () => {
    let totalHintsFound = 0;

    for (const diff of DIFFICULTIES) {
      for (let seed = 1; seed <= 10; seed += 1) {
        const rng = createRng(seed * 97 + diff.length);
        let state = createInitialState(diff);
        const startIdx = Math.floor(state.cells.length / 2);
        state = revealCell(state, startIdx, rng);

        // Toggle a deliberate wrong flag on a random unrevealed cell if still playing.
        const firstHidden = state.cells.findIndex((c) => !c.revealed);
        if (firstHidden >= 0) {
          state = toggleFlag(state, firstHidden);
        }

        // Play up to 5 hint-guided steps per game to exercise mid-game frontiers.
        for (let step = 0; step < 5 && state.status === 'playing'; step += 1) {
          const hints = findSafeHints(state);
          expect(hints).toEqual([...new Set(hints)].sort((a, b) => a - b));

          for (const idx of hints) {
            const cell = state.cells[idx];
            expect(cell).toBeDefined();
            expect(cell?.revealed).toBe(false);
            expect(cell?.isMine).toBe(false);
          }

          const pick = hints[0];
          if (pick === undefined) break;
          totalHintsFound += hints.length;

          if (state.cells[pick]?.flagged) {
            state = toggleFlag(state, pick);
          }
          state = revealCell(state, pick, rng);
        }
      }
    }

    expect(totalHintsFound).toBeGreaterThan(0);
  });
});
