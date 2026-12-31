import { validateBlocks } from './format.ts';
import {
  BOARD_SIZE,
  getTargetWinX,
  type Block,
  type BrickPuzzle,
  type BrickShuffleState,
} from './types.ts';

export interface SlideBounds {
  readonly min: number;
  readonly max: number;
}

function blockCoord(block: Block): number {
  return block.orientation === 'h' ? block.x : block.y;
}

function withBlockCoord(
  blocks: readonly Block[],
  blockIndex: number,
  coord: number,
): Block[] {
  const normalized = coord === 0 ? 0 : coord;
  return blocks.map((block, index) => {
    if (index !== blockIndex) {
      return block;
    }
    return block.orientation === 'h'
      ? { ...block, x: normalized }
      : { ...block, y: normalized };
  });
}

export function isSolved(blocks: readonly Block[]): boolean {
  const target = blocks[0];
  return target !== undefined && target.x === getTargetWinX(target.length);
}

export function createInitialState(puzzle: BrickPuzzle): BrickShuffleState {
  validateBlocks(puzzle.blocks);
  if (!Number.isSafeInteger(puzzle.par) || puzzle.par < 0) {
    throw new RangeError(
      `Puzzle par must be a non-negative safe integer, got ${puzzle.par}`,
    );
  }
  const initialBlocks = puzzle.blocks.map((block) => ({ ...block }));
  return {
    initialBlocks,
    blocks: initialBlocks,
    par: puzzle.par,
    moves: 0,
    history: [],
    solved: isSolved(initialBlocks),
  };
}

export function getSlideBounds(
  blocks: readonly Block[],
  blockIndex: number,
): SlideBounds {
  const active = blocks[blockIndex];
  if (!active) {
    throw new RangeError(`Block index out of range: ${blockIndex}`);
  }

  const occupied = new Uint8Array(BOARD_SIZE * BOARD_SIZE);
  for (const [i, block] of blocks.entries()) {
    if (i === blockIndex) continue;
    for (let step = 0; step < block.length; step += 1) {
      const cx = block.orientation === 'h' ? block.x + step : block.x;
      const cy = block.orientation === 'v' ? block.y + step : block.y;
      occupied[cy * BOARD_SIZE + cx] = 1;
    }
  }

  const isHoriz = active.orientation === 'h';
  const start = blockCoord(active);
  const fixed = isHoriz ? active.y : active.x;
  const maxPos = BOARD_SIZE - active.length;
  const isFree = (coord: number): boolean => {
    const idx = isHoriz
      ? fixed * BOARD_SIZE + coord
      : coord * BOARD_SIZE + fixed;
    return occupied[idx] === 0;
  };

  let min = start;
  while (min > 0 && isFree(min - 1)) {
    min -= 1;
  }

  let max = start;
  while (max < maxPos && isFree(max + active.length)) {
    max += 1;
  }

  return { min, max };
}

export function moveBlock(
  state: BrickShuffleState,
  blockIndex: number,
  targetCoord: number,
): BrickShuffleState {
  if (state.solved || !Number.isInteger(targetCoord)) {
    return state;
  }
  const active = state.blocks[blockIndex];
  if (!active) {
    return state;
  }

  const from = blockCoord(active);
  if (targetCoord === from) {
    return state;
  }

  const bounds = getSlideBounds(state.blocks, blockIndex);
  if (targetCoord < bounds.min || targetCoord > bounds.max) {
    return state;
  }

  const nextBlocks = withBlockCoord(state.blocks, blockIndex, targetCoord);
  return {
    ...state,
    blocks: nextBlocks,
    moves: state.moves + 1,
    history: [...state.history, { blockIndex, from }],
    solved: isSolved(nextBlocks),
  };
}

export function undoMove(state: BrickShuffleState): BrickShuffleState {
  if (state.history.length === 0) {
    return state;
  }
  const last = state.history[state.history.length - 1];
  if (!last || !state.blocks[last.blockIndex]) {
    return state;
  }

  const nextBlocks = withBlockCoord(state.blocks, last.blockIndex, last.from);
  return {
    ...state,
    blocks: nextBlocks,
    moves: Math.max(0, state.moves - 1),
    history: state.history.slice(0, -1),
    solved: isSolved(nextBlocks),
  };
}

export function resetState(state: BrickShuffleState): BrickShuffleState {
  if (state.moves === 0 && state.history.length === 0) {
    return state;
  }
  return {
    ...state,
    blocks: state.initialBlocks,
    moves: 0,
    history: [],
    solved: isSolved(state.initialBlocks),
  };
}
