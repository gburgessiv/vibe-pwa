import { describe, expect, it } from 'vitest';
import { createInitialState, moveBlock } from './engine.ts';
import { encodeBlocks } from './format.ts';
import { getHint, packKey, solvePuzzle } from './solver.ts';
import type { Block } from './types.ts';

function replaySolution(
  blocks: readonly Block[],
  solution: readonly { blockIndex: number; to: number }[],
) {
  let state = createInitialState({
    par: solution.length || 1,
    blocks,
    encoded: encodeBlocks(blocks),
  });
  for (const move of solution) {
    const next = moveBlock(state, move.blockIndex, move.to);
    expect(next).not.toBe(state);
    state = next;
  }
  return state;
}

describe('brick-shuffle solver', () => {
  it('returns 0 moves for an already solved board', () => {
    const solved: Block[] = [{ x: 4, y: 2, length: 2, orientation: 'h' }];
    expect(solvePuzzle(solved)).toEqual({
      solvable: true,
      minMoves: 0,
      solution: [],
    });
    expect(solvePuzzle(solved, { maxStates: 1 })).toEqual({
      solvable: true,
      minMoves: 0,
      solution: [],
    });
    expect(getHint(solved)).toBeNull();
  });

  it('solves 1-move, upward-vertical, and multi-move puzzles optimally', () => {
    const oneMove: Block[] = [{ x: 0, y: 2, length: 2, orientation: 'h' }];
    // Even with maxStates: 1, finishing the scan of the initial state finds the direct 1-move win!
    const res1 = solvePuzzle(oneMove, { maxStates: 1 });
    expect(res1.solvable).toBe(true);
    if (!res1.solvable) return;
    expect(res1.minMoves).toBe(1);
    expect(getHint(oneMove)).toEqual(res1.solution[0]);
    expect(replaySolution(oneMove, res1.solution).solved).toBe(true);

    // Requires vertical blocker to slide UP to clear exit row.
    const slideUp: Block[] = [
      { x: 1, y: 2, length: 2, orientation: 'h' },
      { x: 3, y: 2, length: 2, orientation: 'v' }, // bottom blocked by row 4 horiz
      { x: 2, y: 4, length: 2, orientation: 'h' },
    ];
    const resUp = solvePuzzle(slideUp);
    expect(resUp.solvable).toBe(true);
    if (!resUp.solvable) return;
    expect(resUp.minMoves).toBe(2);
    expect(replaySolution(slideUp, resUp.solution).solved).toBe(true);

    // Classic small dependency chain: 2 left -> 1 down -> 0 exits.
    const chain: Block[] = [
      { x: 1, y: 2, length: 2, orientation: 'h' },
      { x: 3, y: 1, length: 3, orientation: 'v' },
      { x: 3, y: 4, length: 2, orientation: 'h' },
      { x: 0, y: 0, length: 3, orientation: 'h' },
    ];
    const resChain = solvePuzzle(chain);
    expect(resChain.solvable).toBe(true);
    if (!resChain.solvable) return;
    expect(resChain.minMoves).toBe(3);
    const finalState = replaySolution(chain, resChain.solution);
    expect(finalState.solved).toBe(true);
    expect(finalState.moves).toBe(resChain.minMoves);
    expect(getHint(chain)).toEqual(resChain.solution[0]);
  });

  it('detects unsolvable boards, respects maxStates, and validates inputs', () => {
    const trapped: Block[] = [
      { x: 0, y: 2, length: 2, orientation: 'h' },
      { x: 3, y: 2, length: 2, orientation: 'h' },
    ];
    expect(solvePuzzle(trapped)).toEqual({
      solvable: false,
      exhausted: false,
    });
    expect(getHint(trapped)).toBeNull();

    const chain: Block[] = [
      { x: 1, y: 2, length: 2, orientation: 'h' },
      { x: 3, y: 1, length: 3, orientation: 'v' },
      { x: 3, y: 4, length: 2, orientation: 'h' },
    ];
    expect(solvePuzzle(chain, { maxStates: 1 })).toEqual({
      solvable: false,
      exhausted: true,
    });
    for (const badMax of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => solvePuzzle(chain, { maxStates: badMax })).toThrow(
        RangeError,
      );
    }
    expect(() => solvePuzzle([])).toThrow();
  });

  it('handles 18-piece string-key fallback and immobilized boards', () => {
    // Fill all 36 cells with 18 length-2 horizontal bricks (target at row 2, x=0).
    const full18: Block[] = [];
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 6; x += 2) {
        if (y === 2 && x === 0) {
          full18.unshift({ x, y, length: 2, orientation: 'h' });
        } else {
          full18.push({ x, y, length: 2, orientation: 'h' });
        }
      }
    }
    expect(full18).toHaveLength(18);
    expect(solvePuzzle(full18, { maxStates: 1 })).toEqual({
      solvable: false,
      exhausted: false,
    });
    expect(packKey(new Uint8Array([1, 2, 3]), false)).toBe('123');
    expect(packKey(new Uint8Array([1, 2, 3]), true)).toBe(83);
  });

  it('solves 1x1 and 1x3 target puzzles optimally', () => {
    const target1Solved: Block[] = [
      { x: 5, y: 2, length: 1, orientation: 'h' },
    ];
    expect(solvePuzzle(target1Solved)).toEqual({
      solvable: true,
      minMoves: 0,
      solution: [],
    });

    const target1Puzzle: Block[] = [
      { x: 0, y: 2, length: 1, orientation: 'h' },
      { x: 2, y: 1, length: 3, orientation: 'v' },
      { x: 2, y: 4, length: 2, orientation: 'h' },
    ];
    const res1 = solvePuzzle(target1Puzzle);
    expect(res1.solvable).toBe(true);
    if (!res1.solvable) return;
    expect(res1.minMoves).toBe(3);
    expect(res1.solution[res1.solution.length - 1]).toEqual({
      blockIndex: 0,
      to: 5,
    });
    expect(replaySolution(target1Puzzle, res1.solution).solved).toBe(true);

    const target3Solved: Block[] = [
      { x: 3, y: 2, length: 3, orientation: 'h' },
    ];
    expect(solvePuzzle(target3Solved)).toEqual({
      solvable: true,
      minMoves: 0,
      solution: [],
    });

    const target3Puzzle: Block[] = [
      { x: 0, y: 2, length: 3, orientation: 'h' },
      { x: 3, y: 1, length: 3, orientation: 'v' },
      { x: 3, y: 4, length: 2, orientation: 'h' },
    ];
    const res3 = solvePuzzle(target3Puzzle);
    expect(res3.solvable).toBe(true);
    if (!res3.solvable) return;
    expect(res3.minMoves).toBe(3);
    expect(res3.solution[res3.solution.length - 1]).toEqual({
      blockIndex: 0,
      to: 3,
    });
    expect(replaySolution(target3Puzzle, res3.solution).solved).toBe(true);
  });
});
