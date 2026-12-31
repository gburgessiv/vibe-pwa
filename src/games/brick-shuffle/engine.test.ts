import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  getSlideBounds,
  isSolved,
  moveBlock,
  resetState,
  undoMove,
} from './engine.ts';
import { encodeBlocks } from './format.ts';
import type { Block, BrickPuzzle } from './types.ts';

function makePuzzle(blocks: Block[], par = 5): BrickPuzzle {
  return {
    par,
    blocks,
    encoded: encodeBlocks(blocks),
  };
}

describe('brick-shuffle engine', () => {
  const layout: Block[] = [
    { x: 1, y: 2, length: 2, orientation: 'h' }, // 0: target
    { x: 3, y: 1, length: 3, orientation: 'v' }, // 1: blocker right of target
    { x: 0, y: 0, length: 2, orientation: 'h' }, // 2: top-left
    { x: 3, y: 0, length: 2, orientation: 'h' }, // 3: blocks 1 from above
    { x: 3, y: 4, length: 2, orientation: 'h' }, // 4: blocks 1 from below
    { x: 0, y: 1, length: 2, orientation: 'v' }, // 5: blocks 0 from left
  ];

  it('computes exact slide bounds against walls and blocking bricks on both axes', () => {
    expect(getSlideBounds(layout, 0)).toEqual({ min: 1, max: 1 });
    expect(getSlideBounds(layout, 1)).toEqual({ min: 1, max: 1 });
    expect(getSlideBounds(layout, 2)).toEqual({ min: 0, max: 1 });
    expect(getSlideBounds(layout, 3)).toEqual({ min: 2, max: 4 });
    expect(getSlideBounds(layout, 4)).toEqual({ min: 0, max: 4 });
    expect(getSlideBounds(layout, 5)).toEqual({ min: 1, max: 4 });
    expect(() => getSlideBounds(layout, -1)).toThrow(RangeError);
    expect(() => getSlideBounds(layout, 99)).toThrow(RangeError);
  });

  it('counts a multi-cell slide as one move, normalizes -0, and rejects invalid moves', () => {
    const start = createInitialState(makePuzzle(layout));
    expect(start.moves).toBe(0);
    expect(start.solved).toBe(false);
    expect(isSolved([])).toBe(false);

    // No-op reset / undo / zero slide
    expect(resetState(start)).toBe(start);
    expect(undoMove(start)).toBe(start);
    expect(moveBlock(start, 2, 0)).toBe(start);
    // Blocked moves
    expect(moveBlock(start, 0, 4)).toBe(start);
    expect(moveBlock(start, 1, 2)).toBe(start);
    // Invalid indices / coords
    for (const badCoord of [1.5, Number.NaN, Number.POSITIVE_INFINITY, -1, 5]) {
      expect(moveBlock(start, 4, badCoord)).toBe(start);
    }
    expect(moveBlock(start, -1, 0)).toBe(start);
    expect(moveBlock(start, 99, 0)).toBe(start);

    // Multi-cell leftward slide with -0 normalizes to +0
    const movedLeft = moveBlock(start, 4, -0);
    expect(movedLeft.moves).toBe(1);
    expect(Object.is(movedLeft.blocks[4]?.x, 0)).toBe(true);
    expect(movedLeft.history).toEqual([{ blockIndex: 4, from: 3 }]);

    // Vertical downward and upward slides
    const vertDown = moveBlock(movedLeft, 1, 3);
    expect(vertDown.blocks[1]?.y).toBe(3);
    const vertUp = moveBlock(vertDown, 1, 2);
    expect(vertUp.blocks[1]?.y).toBe(2);
    expect(vertUp.moves).toBe(3);

    // Back-to-back undo including vertical moves
    const undo1 = undoMove(vertUp);
    expect(undo1.blocks[1]?.y).toBe(3);
    const undo2 = undoMove(undo1);
    expect(undo2.blocks[1]?.y).toBe(1);
    const undo3 = undoMove(undo2);
    expect(undo3.blocks).toEqual(layout);
    expect(undo3.moves).toBe(0);
    expect(undo3.history).toEqual([]);
  });

  it('solves when target reaches x = 4, blocks further moves, and validates initial state', () => {
    const start = createInitialState(makePuzzle(layout, 3));
    const s1 = moveBlock(start, 4, 0);
    const s2 = moveBlock(s1, 1, 3);
    const won = moveBlock(s2, 0, 4);
    expect(won.solved).toBe(true);
    expect(isSolved(won.blocks)).toBe(true);
    expect(won.moves).toBe(3);
    expect(moveBlock(won, 2, 1)).toBe(won);

    const reset = resetState(won);
    expect(reset.moves).toBe(0);
    expect(reset.history).toEqual([]);
    expect(reset.solved).toBe(false);
    expect(reset.blocks).toEqual(layout);

    // Already-solved puzzle and mutation isolation
    const solvedBlocks: Block[] = [{ x: 4, y: 2, length: 2, orientation: 'h' }];
    const puzzle = makePuzzle(solvedBlocks, 0);
    const alreadyWon = createInitialState(puzzle);
    expect(alreadyWon.solved).toBe(true);
    expect(moveBlock(alreadyWon, 0, 0)).toBe(alreadyWon);
    expect(resetState(alreadyWon).solved).toBe(true);

    // Invalid par rejected
    expect(() => createInitialState(makePuzzle(solvedBlocks, -1))).toThrow(
      RangeError,
    );
  });

  it('handles 1x1 (win x=5) and 1x3 (win x=3) target bricks accurately', () => {
    const oneByOne: Block[] = [
      { x: 0, y: 2, length: 1, orientation: 'h' },
      { x: 3, y: 2, length: 2, orientation: 'v' },
    ];
    expect(getSlideBounds(oneByOne, 0)).toEqual({ min: 0, max: 2 });
    const s1 = createInitialState(makePuzzle(oneByOne, 2));
    const clearedBlocker = moveBlock(s1, 1, 0);
    expect(getSlideBounds(clearedBlocker.blocks, 0)).toEqual({
      min: 0,
      max: 5,
    });
    const atFour = moveBlock(clearedBlocker, 0, 4);
    expect(atFour.solved).toBe(false);
    const wonOne = moveBlock(atFour, 0, 5);
    expect(wonOne.solved).toBe(true);
    expect(isSolved(wonOne.blocks)).toBe(true);

    const oneByThree: Block[] = [
      { x: 0, y: 2, length: 3, orientation: 'h' },
      { x: 3, y: 2, length: 2, orientation: 'v' },
    ];
    expect(getSlideBounds(oneByThree, 0)).toEqual({ min: 0, max: 0 });
    const s3 = createInitialState(makePuzzle(oneByThree, 2));
    const cleared3 = moveBlock(s3, 1, 0);
    expect(getSlideBounds(cleared3.blocks, 0)).toEqual({ min: 0, max: 3 });
    const atTwo = moveBlock(cleared3, 0, 2);
    expect(atTwo.solved).toBe(false);
    const wonThree = moveBlock(atTwo, 0, 3);
    expect(wonThree.solved).toBe(true);
    expect(isSolved(wonThree.blocks)).toBe(true);
  });
});
