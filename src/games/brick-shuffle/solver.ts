import { validateBlocks } from './format.ts';
import {
  BOARD_SIZE,
  getTargetWinX,
  type Block,
  type BrickMove,
} from './types.ts';

export type SolveResult =
  | {
      readonly solvable: true;
      readonly minMoves: number;
      readonly solution: readonly BrickMove[];
    }
  | {
      readonly solvable: false;
      readonly exhausted: boolean;
    };

export interface SolveOptions {
  readonly maxStates?: number;
}

const DEFAULT_MAX_STATES = 200_000;
const CELL_COUNT = BOARD_SIZE * BOARD_SIZE;

// Up to 17 pieces fit in a safe JS integer (17 * 3 bits = 51 bits <= 53).
export const MAX_PACKED_PIECES = 17;

export interface PieceMeta {
  readonly isHoriz: boolean;
  readonly length: number;
  readonly fixed: number;
  readonly maxPos: number;
}

function cellIndex(piece: PieceMeta, coord: number): number {
  return piece.isHoriz
    ? piece.fixed * BOARD_SIZE + coord
    : coord * BOARD_SIZE + piece.fixed;
}

export function buildPieceMeta(blocks: readonly Block[]): PieceMeta[] {
  return blocks.map((b) => ({
    isHoriz: b.orientation === 'h',
    length: b.length,
    fixed: b.orientation === 'h' ? b.y : b.x,
    maxPos: BOARD_SIZE - b.length,
  }));
}

export function packKey(
  positions: Uint8Array,
  useNumericKey: boolean,
): number | string {
  if (useNumericKey) {
    let key = 0;
    for (const pos of positions) {
      key = key * 8 + pos;
    }
    return key;
  }
  return positions.join('');
}

function fillOccupancy(
  meta: readonly PieceMeta[],
  positions: Uint8Array,
  occupied: Uint8Array,
): void {
  occupied.fill(0);
  for (let i = 0; i < meta.length; i += 1) {
    const piece = meta[i];
    const pos = positions[i];
    if (!piece || pos === undefined) continue;
    for (let step = 0; step < piece.length; step += 1) {
      occupied[cellIndex(piece, pos + step)] = 1;
    }
  }
}

/**
 * Visits reachable neighbor state keys in place without allocating Uint8Arrays
 * for already-visited states. `current` temporarily holds the candidate
 * neighbor state during `onCandidate` (so callers may snapshot it via
 * `current.slice()`) and is restored afterward. Returns `true` if
 * `onCandidate` stopped early.
 */
export function visitNeighbors(
  meta: readonly PieceMeta[],
  current: Uint8Array,
  occupied: Uint8Array,
  useNumericKey: boolean,
  onCandidate: (
    key: number | string,
    pieceIndex: number,
    nextPos: number,
  ) => boolean,
): boolean {
  fillOccupancy(meta, current, occupied);
  for (let i = 0; i < meta.length; i += 1) {
    const piece = meta[i];
    const pos = current[i];
    if (!piece || pos === undefined) continue;

    // Slide backward
    for (let next = pos - 1; next >= 0; next -= 1) {
      if (occupied[cellIndex(piece, next)] !== 0) break;
      current[i] = next;
      const keepGoing = onCandidate(packKey(current, useNumericKey), i, next);
      current[i] = pos;
      if (!keepGoing) return true;
    }

    // Slide forward
    for (let next = pos + 1; next <= piece.maxPos; next += 1) {
      if (occupied[cellIndex(piece, next + piece.length - 1)] !== 0) break;
      current[i] = next;
      const keepGoing = onCandidate(packKey(current, useNumericKey), i, next);
      current[i] = pos;
      if (!keepGoing) return true;
    }
  }
  return false;
}

export function solvePuzzle(
  blocks: readonly Block[],
  options: SolveOptions = {},
): SolveResult {
  validateBlocks(blocks);
  const maxStates = options.maxStates ?? DEFAULT_MAX_STATES;
  if (!Number.isSafeInteger(maxStates) || maxStates <= 0) {
    throw new RangeError('maxStates must be a positive safe integer');
  }

  const meta = buildPieceMeta(blocks);
  const targetWinX = getTargetWinX(blocks[0].length);
  const count = meta.length;
  const useNumericKey = count <= MAX_PACKED_PIECES;

  const initial = new Uint8Array(count);
  for (const [i, b] of blocks.entries()) {
    initial[i] = b.orientation === 'h' ? b.x : b.y;
  }

  if ((initial[0] ?? 0) === targetWinX) {
    return { solvable: true, minMoves: 0, solution: [] };
  }

  const visited = new Set<number | string>();
  visited.add(packKey(initial, useNumericKey));

  const queue: Uint8Array[] = [initial];
  const parents: number[] = [-1];
  const moveBlockIdx: number[] = [-1];
  const moveTo: number[] = [-1];
  const occupied = new Uint8Array(CELL_COUNT);

  const reconstructSolution = (fromCursor: number): BrickMove[] => {
    const solution: BrickMove[] = [{ blockIndex: 0, to: targetWinX }];
    let trace = fromCursor;
    while (trace > 0) {
      solution.push({
        blockIndex: moveBlockIdx[trace] ?? 0,
        to: moveTo[trace] ?? 0,
      });
      trace = parents[trace] ?? -1;
    }
    solution.reverse();
    return solution;
  };

  const scan = { hitLimit: false };
  let cursor = 0;
  while (cursor < queue.length) {
    const current = queue[cursor];
    if (!current) break;

    const won = visitNeighbors(
      meta,
      current,
      occupied,
      useNumericKey,
      (key, pieceIndex, nextPos) => {
        if (pieceIndex === 0 && nextPos === targetWinX) {
          return false;
        }
        if (scan.hitLimit || visited.has(key)) {
          return true;
        }
        if (queue.length >= maxStates) {
          scan.hitLimit = true;
          return true;
        }
        visited.add(key);
        queue.push(current.slice());
        parents.push(cursor);
        moveBlockIdx.push(pieceIndex);
        moveTo.push(nextPos);
        return true;
      },
    );

    if (won) {
      const solution = reconstructSolution(cursor);
      return { solvable: true, minMoves: solution.length, solution };
    }

    if (scan.hitLimit) {
      return { solvable: false, exhausted: true };
    }

    cursor += 1;
  }

  return { solvable: false, exhausted: false };
}

export function getHint(blocks: readonly Block[]): BrickMove | null {
  const result = solvePuzzle(blocks);
  return result.solvable ? (result.solution[0] ?? null) : null;
}
