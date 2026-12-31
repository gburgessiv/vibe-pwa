import { createRng, type SeededRng } from '../../lib/rng.ts';
import { encodeBlocks } from './format.ts';
import {
  MAX_PACKED_PIECES,
  buildPieceMeta,
  packKey,
  solvePuzzle,
  visitNeighbors,
} from './solver.ts';
import {
  BOARD_SIZE,
  EXIT_ROW,
  getTargetWinX,
  type Block,
  type BlockerLength,
  type BlockLength,
  type Difficulty,
  type Orientation,
  type PuzzlePack,
} from './types.ts';

export interface DifficultyFilter {
  readonly minPar: number;
  readonly maxPar: number;
  readonly minBlocks: number;
  readonly maxBlocks: number;
  readonly maxTargetX: number;
  /** Target starting column ceiling when seeding initial layouts. */
  readonly maxStartX: number;
  /** Heuristic number of exit-row vertical blockers seeded into initial layouts. */
  readonly seedBlockers: number;
  /** Sample from near the deepest matching states instead of uniformly. */
  readonly preferDeepest: boolean;
  /** Weighted pool of target brick lengths sampled per layout attempt. */
  readonly targetLengths: readonly [BlockLength, ...BlockLength[]];
}

export const DIFFICULTY_FILTERS: Record<Difficulty, DifficultyFilter> = {
  easy: {
    minPar: 5,
    maxPar: 9,
    minBlocks: 6,
    maxBlocks: 10,
    maxTargetX: 3,
    maxStartX: 2,
    seedBlockers: 1,
    preferDeepest: false,
    targetLengths: [2, 2, 2, 3],
  },
  medium: {
    minPar: 10,
    maxPar: 14,
    minBlocks: 8,
    maxBlocks: 12,
    maxTargetX: 2,
    maxStartX: 2,
    seedBlockers: 2,
    preferDeepest: false,
    targetLengths: [1, 2, 2, 3],
  },
  hard: {
    minPar: 15,
    maxPar: 45,
    minBlocks: 10,
    maxBlocks: 14,
    maxTargetX: 2,
    maxStartX: 1,
    seedBlockers: 2,
    preferDeepest: true,
    targetLengths: [1, 2, 2, 3],
  },
};

export interface GeneratePackOptions {
  readonly difficulty: Difficulty;
  readonly seed: number;
  readonly count: number;
  readonly maxAttempts?: number;
  /** Bare canonical board encodings (from `decodePuzzleEntry(entry).encoded`) to skip. */
  readonly exclude?: ReadonlySet<string>;
}

const CELL_COUNT = BOARD_SIZE * BOARD_SIZE;
const MAX_COMPONENT_STATES = 2_000;
const VERIFY_MAX_STATES = 35_000;

function canPlace(
  occupied: Uint8Array,
  x: number,
  y: number,
  length: BlockerLength,
  orientation: Orientation,
): boolean {
  if (orientation === 'h' && y === EXIT_ROW) {
    return false;
  }
  for (let step = 0; step < length; step += 1) {
    const cx = orientation === 'h' ? x + step : x;
    const cy = orientation === 'v' ? y + step : y;
    if (occupied[cy * BOARD_SIZE + cx] !== 0) {
      return false;
    }
  }
  return true;
}

function stampBlock(occupied: Uint8Array, block: Block): void {
  for (let step = 0; step < block.length; step += 1) {
    const cx = block.orientation === 'h' ? block.x + step : block.x;
    const cy = block.orientation === 'v' ? block.y + step : block.y;
    occupied[cy * BOARD_SIZE + cx] = 1;
  }
}

/**
 * Generates a dense initial layout with the target brick near the left edge
 * and vertical blockers crossing EXIT_ROW so corridors form naturally.
 */
function buildDenseBoard(
  rng: SeededRng,
  targetCount: number,
  filter: DifficultyFilter,
  targetLength: BlockLength,
): [Block, ...Block[]] {
  const maxStartX = Math.min(
    filter.maxStartX,
    Math.max(0, BOARD_SIZE - targetLength - filter.seedBlockers),
  );
  const tx = rng.nextInt(maxStartX + 1);
  const target: Block = {
    x: tx,
    y: EXIT_ROW,
    length: targetLength,
    orientation: 'h',
  };
  const blocks: [Block, ...Block[]] = [target];
  const occupied = new Uint8Array(CELL_COUNT);
  stampBlock(occupied, target);

  for (let b = 0; b < filter.seedBlockers; b += 1) {
    for (let tries = 0; tries < 20; tries += 1) {
      const length: BlockerLength = rng.next() < 0.55 ? 2 : 3;
      const x = rng.nextRange(tx + targetLength, BOARD_SIZE - 1);
      const minY = Math.max(0, EXIT_ROW - length + 1);
      const maxY = Math.min(BOARD_SIZE - length, EXIT_ROW);
      const y = rng.nextRange(minY, maxY);
      if (canPlace(occupied, x, y, length, 'v')) {
        const block: Block = { x, y, length, orientation: 'v' };
        stampBlock(occupied, block);
        blocks.push(block);
        break;
      }
    }
  }

  for (let tries = 0; tries < 180 && blocks.length < targetCount; tries += 1) {
    const orientation: Orientation = rng.next() < 0.5 ? 'h' : 'v';
    const length: BlockerLength = rng.next() < 0.75 ? 2 : 3;
    const maxX = orientation === 'h' ? BOARD_SIZE - length : BOARD_SIZE - 1;
    const maxY = orientation === 'v' ? BOARD_SIZE - length : BOARD_SIZE - 1;
    const x = rng.nextInt(maxX + 1);
    const y = rng.nextInt(maxY + 1);

    if (!canPlace(occupied, x, y, length, orientation)) {
      continue;
    }
    const block: Block = { x, y, length, orientation };
    stampBlock(occupied, block);
    blocks.push(block);
  }

  return blocks;
}

function hasExitRowVerticalBlocker(blocks: readonly Block[]): boolean {
  for (let i = 1; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (
      b &&
      b.orientation === 'v' &&
      b.y <= EXIT_ROW &&
      b.y + b.length > EXIT_ROW
    ) {
      return true;
    }
  }
  return false;
}

interface CandidateMatch {
  readonly blocks: Block[];
  readonly distance: number;
  readonly exact: boolean;
}

function findCandidateFromLayout(
  blocks: readonly [Block, ...Block[]],
  filter: DifficultyFilter,
  rng: SeededRng,
): CandidateMatch | null {
  const targetWinX = getTargetWinX(blocks[0].length);
  const meta = buildPieceMeta(blocks);
  const useNumericKey = meta.length <= MAX_PACKED_PIECES;
  const initial = new Uint8Array(meta.length);
  for (const [i, block] of blocks.entries()) {
    initial[i] = block.orientation === 'h' ? block.x : block.y;
  }

  const occupied = new Uint8Array(CELL_COUNT);

  // Pass 1: Bounded BFS from the dense layout to gather the connected component
  // and all solved states within it.
  const compVisited = new Set<number | string>([
    packKey(initial, useNumericKey),
  ]);
  const component: Uint8Array[] = [initial];
  const solvedSeeds: Uint8Array[] = [];
  if ((initial[0] ?? 0) === targetWinX) {
    solvedSeeds.push(initial);
  }

  let cursor = 0;
  while (cursor < component.length && component.length < MAX_COMPONENT_STATES) {
    const current = component[cursor];
    if (!current) break;
    cursor += 1;

    visitNeighbors(meta, current, occupied, useNumericKey, (key) => {
      if (compVisited.has(key)) return true;
      if (component.length >= MAX_COMPONENT_STATES) return false;
      compVisited.add(key);
      const copy = current.slice();
      component.push(copy);
      if ((copy[0] ?? 0) === targetWinX) {
        solvedSeeds.push(copy);
      }
      return true;
    });
  }

  if (solvedSeeds.length === 0) {
    return null;
  }

  const fullComponent = component.length < MAX_COMPONENT_STATES;

  // Pass 2: Multi-source reverse BFS from ALL unique solved states inside compVisited.
  const distVisited = new Set<number | string>();
  const queue: Array<{ state: Uint8Array; dist: number }> = [];
  for (const seedState of solvedSeeds) {
    distVisited.add(packKey(seedState, useNumericKey));
    queue.push({ state: seedState, dist: 0 });
  }

  const maxTargetX = Math.min(filter.maxTargetX, targetWinX - 1);
  const matching: Array<{ state: Uint8Array; dist: number }> = [];
  cursor = 0;
  while (cursor < queue.length) {
    const entry = queue[cursor];
    cursor += 1;
    if (!entry) break;

    if (
      entry.dist >= filter.minPar &&
      entry.dist <= filter.maxPar &&
      (entry.state[0] ?? 0) <= maxTargetX
    ) {
      matching.push(entry);
    }

    if (entry.dist >= filter.maxPar) {
      continue;
    }

    visitNeighbors(meta, entry.state, occupied, useNumericKey, (key) => {
      if (!compVisited.has(key) || distVisited.has(key)) return true;
      distVisited.add(key);
      queue.push({ state: entry.state.slice(), dist: entry.dist + 1 });
      return true;
    });
  }

  if (matching.length === 0) {
    return null;
  }

  // BFS emits states in non-decreasing dist order, so the last match has maxDist.
  const maxDist = matching[matching.length - 1]?.dist ?? 0;
  const pool = filter.preferDeepest
    ? matching.filter((m) => m.dist >= Math.max(filter.minPar, maxDist - 2))
    : matching;
  const picked = pool[rng.nextInt(pool.length)];
  if (!picked) {
    return null;
  }

  return {
    blocks: blocks.map((block, i) => {
      const coord = picked.state[i] ?? 0;
      return block.orientation === 'h'
        ? { ...block, x: coord }
        : { ...block, y: coord };
    }),
    distance: picked.dist,
    exact: fullComponent,
  };
}

function pruneRedundantBlocks(
  blocks: readonly Block[],
  targetPar: number,
  minBlocks: number,
): Block[] {
  let current = blocks.slice();
  for (let i = current.length - 1; i >= 1; i -= 1) {
    if (current.length <= minBlocks) {
      break;
    }
    const reduced = current.filter((_, idx) => idx !== i);
    const check = solvePuzzle(reduced, { maxStates: VERIFY_MAX_STATES });
    if (check.solvable && check.minMoves === targetPar) {
      current = reduced;
    }
  }
  return current;
}

export function generatePuzzlePack(options: GeneratePackOptions): PuzzlePack {
  const { difficulty, seed, count } = options;
  if (!Number.isSafeInteger(count) || count <= 0) {
    throw new RangeError(`count must be a positive safe integer, got ${count}`);
  }
  const filter = DIFFICULTY_FILTERS[difficulty];
  const maxAttempts = options.maxAttempts ?? Math.max(5_000, count * 400);
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts <= 0) {
    throw new RangeError(
      `maxAttempts must be a positive safe integer, got ${maxAttempts}`,
    );
  }

  const startSeed = seed >>> 0;
  const rng = createRng(startSeed);
  const seen = new Set<string>(options.exclude);
  const puzzles: string[] = [];

  for (
    let attempt = 0;
    attempt < maxAttempts && puzzles.length < count;
    attempt += 1
  ) {
    const desiredBlocks = rng.nextRange(filter.minBlocks, filter.maxBlocks);
    const targetLength =
      filter.targetLengths[rng.nextInt(filter.targetLengths.length)] ??
      filter.targetLengths[0];
    const layout = buildDenseBoard(rng, desiredBlocks, filter, targetLength);
    if (
      layout.length < filter.minBlocks ||
      !hasExitRowVerticalBlocker(layout)
    ) {
      continue;
    }

    const match = findCandidateFromLayout(layout, filter, rng);
    if (!match) {
      continue;
    }

    let minMoves = match.distance;
    if (!match.exact) {
      const verified = solvePuzzle(match.blocks, {
        maxStates: VERIFY_MAX_STATES,
      });
      if (
        !verified.solvable ||
        verified.minMoves < filter.minPar ||
        verified.minMoves > filter.maxPar
      ) {
        continue;
      }
      minMoves = verified.minMoves;
    }

    const pruned = pruneRedundantBlocks(
      match.blocks,
      minMoves,
      filter.minBlocks,
    );
    const encoded = encodeBlocks(pruned);
    if (seen.has(encoded)) {
      continue;
    }
    seen.add(encoded);
    puzzles.push(`${minMoves}:${encoded}`);
  }

  if (puzzles.length < count) {
    throw new Error(
      `Generated only ${puzzles.length}/${count} ${difficulty} puzzles within ${maxAttempts} attempts (seed=${startSeed})`,
    );
  }

  return {
    version: 1,
    difficulty,
    seed: startSeed,
    nextSeed: rng.getSeed(),
    puzzles,
  };
}
