import {
  DEFAULT_SNAKE_CONFIG,
  DIRECTION_DELTAS,
  isOppositeDirection,
  stepSnake,
  type Direction,
  type Point,
  type SnakeConfig,
  type SnakeState,
  type StepResult,
} from './engine';

const DIRECTIONS: readonly Direction[] = ['up', 'down', 'left', 'right'];

interface CandidateMove {
  readonly dir: Direction;
  readonly nextHead: Point;
  readonly willEat: boolean;
  readonly nextSnake: readonly Point[];
}

interface EscapeAnalysis {
  readonly canReachTail: boolean;
  readonly reachableArea: number;
  readonly tailDist: number;
}

interface FoodCandidate {
  readonly dir: Direction;
  readonly pathLen: number;
  readonly area: number;
  readonly straight: boolean;
}

interface FallbackCandidate {
  readonly dir: Direction;
  readonly escape: EscapeAnalysis;
  readonly foodDist: number;
  readonly straight: boolean;
}

interface SnakeBfsResult {
  readonly headIdx: number;
  readonly tailIdx: number;
  readonly dist: Int32Array;
  readonly parent: Int32Array;
  readonly reachableArea: number;
}

function isInBounds(cols: number, rows: number, pt: Point): boolean {
  return (
    Number.isInteger(pt.x) &&
    Number.isInteger(pt.y) &&
    pt.x >= 0 &&
    pt.x < cols &&
    pt.y >= 0 &&
    pt.y < rows
  );
}

function toIndex(cols: number, x: number, y: number): number {
  return y * cols + x;
}

function manhattan(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function buildBlocked(
  cols: number,
  rows: number,
  snake: readonly Point[],
): Uint8Array {
  const blocked = new Uint8Array(cols * rows);
  const limit = snake.length > 1 ? snake.length - 1 : snake.length;
  for (let i = 0; i < limit; i += 1) {
    const seg = snake[i];
    if (seg && isInBounds(cols, rows, seg)) {
      blocked[toIndex(cols, seg.x, seg.y)] = 1;
    }
  }
  return blocked;
}

/**
 * Runs a grid BFS from `snake[0]` treating `snake[0..len-2]` as blocked and
 * the vacating tail as passable (forbidding a 180-degree reverse on 2-segment snakes).
 * When `stopAtIdx >= 0`, stops immediately once `stopAtIdx` is reached.
 */
function runSnakeBfs(
  cols: number,
  rows: number,
  snake: readonly Point[],
  stopAtIdx = -1,
): SnakeBfsResult | null {
  const headPt = snake[0];
  const tailPt = snake.at(-1);
  if (
    !headPt ||
    !tailPt ||
    !isInBounds(cols, rows, headPt) ||
    !isInBounds(cols, rows, tailPt)
  ) {
    return null;
  }

  const headIdx = toIndex(cols, headPt.x, headPt.y);
  const tailIdx = toIndex(cols, tailPt.x, tailPt.y);
  const total = cols * rows;
  const blocked = buildBlocked(cols, rows, snake);
  const forbidDirectIdx = snake.length === 2 ? tailIdx : -1;

  const dist = new Int32Array(total).fill(-1);
  const parent = new Int32Array(total).fill(-1);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  dist[headIdx] = 0;
  queue[qTail] = headIdx;
  qTail += 1;

  let reachableArea = 0;

  while (qHead < qTail && headIdx !== stopAtIdx) {
    const curr = queue[qHead] ?? -1;
    qHead += 1;
    if (curr < 0) continue;

    const currDist = dist[curr] ?? 0;
    const cx = curr % cols;
    const cy = Math.floor(curr / cols);

    for (const dir of DIRECTIONS) {
      const delta = DIRECTION_DELTAS[dir];
      const nx = cx + delta.x;
      const ny = cy + delta.y;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;

      const next = toIndex(cols, nx, ny);
      if (curr === headIdx && next === forbidDirectIdx) continue;
      if (dist[next] !== -1 || blocked[next] === 1) continue;

      dist[next] = currDist + 1;
      parent[next] = curr;
      reachableArea += 1;
      if (next === stopAtIdx) {
        return { headIdx, tailIdx, dist, parent, reachableArea };
      }
      queue[qTail] = next;
      qTail += 1;
    }
  }

  return { headIdx, tailIdx, dist, parent, reachableArea };
}

function findShortestPath(
  cols: number,
  rows: number,
  snake: readonly Point[],
  targetIdx: number,
): number[] | null {
  const bfs = runSnakeBfs(cols, rows, snake, targetIdx);
  if (!bfs || (bfs.dist[targetIdx] ?? -1) < 0) {
    return null;
  }
  const path: number[] = [];
  let node = targetIdx;
  while (node !== bfs.headIdx && node >= 0) {
    path.push(node);
    node = bfs.parent[node] ?? -1;
  }
  path.reverse();
  return path;
}

/**
 * Simulates walking `snake` along `path` (ending on the food cell) and growing
 * by 1 segment when the food is eaten on the final step.
 */
function simulatePathToFood(
  cols: number,
  snake: readonly Point[],
  path: readonly number[],
): Point[] {
  const newLength = snake.length + 1;
  const nextSnake: Point[] = [];
  const fromPath = Math.min(path.length, newLength);
  for (let i = 0; i < fromPath; i += 1) {
    const idx = path[path.length - 1 - i];
    if (idx !== undefined) {
      nextSnake.push({ x: idx % cols, y: Math.floor(idx / cols) });
    }
  }
  const fromBody = newLength - nextSnake.length;
  for (let i = 0; i < fromBody; i += 1) {
    const seg = snake[i];
    if (seg) {
      nextSnake.push(seg);
    }
  }
  return nextSnake;
}

function analyzeEscape(
  cols: number,
  rows: number,
  snake: readonly Point[],
): EscapeAnalysis {
  const bfs = runSnakeBfs(cols, rows, snake);
  if (!bfs) {
    return { canReachTail: false, reachableArea: 0, tailDist: -1 };
  }
  const tailDist = bfs.dist[bfs.tailIdx] ?? -1;
  return {
    canReachTail: snake.length === 1 ? bfs.reachableArea > 0 : tailDist > 0,
    reachableArea: bfs.reachableArea,
    tailDist,
  };
}

function isBetterFoodMove(a: FoodCandidate, b: FoodCandidate): boolean {
  if (a.pathLen !== b.pathLen) return a.pathLen < b.pathLen;
  if (a.area !== b.area) return a.area > b.area;
  return a.straight && !b.straight;
}

function isBetterFallback(a: FallbackCandidate, b: FallbackCandidate): boolean {
  if (a.escape.canReachTail !== b.escape.canReachTail) {
    return a.escape.canReachTail;
  }
  if (a.escape.reachableArea !== b.escape.reachableArea) {
    return a.escape.reachableArea > b.escape.reachableArea;
  }
  if (a.escape.canReachTail && a.escape.tailDist !== b.escape.tailDist) {
    return a.escape.tailDist > b.escape.tailDist;
  }
  if (a.foodDist !== b.foodDist) return a.foodDist < b.foodDist;
  return a.straight && !b.straight;
}

/**
 * Picks a safe, food-seeking autopilot direction for the current Snake state.
 *
 * Strategy:
 * 1. Enumerate all legal non-colliding moves.
 * 2. If any move immediately clears the board, take it.
 * 3. Prefer the shortest path to food whose post-eat virtual snake still has a
 *    valid escape path to its own tail (preventing dead-end self-trapping).
 * 4. Otherwise stall/uncoil by preferring tail-reachable moves with maximum
 *    reachable space and longest path to the tail.
 */
export function chooseAutoDirection(state: SnakeState): Direction {
  const head = state.snake[0];
  if (!head || !isInBounds(state.cols, state.rows, head)) {
    return state.direction;
  }

  const { cols, rows, snake } = state;
  const food =
    state.food !== null && isInBounds(cols, rows, state.food)
      ? state.food
      : null;
  const totalCells = cols * rows;
  const safeMoves: CandidateMove[] = [];

  for (const dir of DIRECTIONS) {
    if (snake.length > 1 && isOppositeDirection(dir, state.direction)) {
      continue;
    }
    const delta = DIRECTION_DELTAS[dir];
    const nx = head.x + delta.x;
    const ny = head.y + delta.y;
    if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) {
      continue;
    }

    const willEat = food !== null && nx === food.x && ny === food.y;
    const collides = snake.some(
      (seg, i) =>
        (willEat || i < snake.length - 1) && seg.x === nx && seg.y === ny,
    );
    if (collides) {
      continue;
    }

    const nextHead: Point = { x: nx, y: ny };
    const body = willEat ? snake : snake.slice(0, -1);
    safeMoves.push({
      dir,
      nextHead,
      willEat,
      nextSnake: [nextHead, ...body],
    });
  }

  const firstSafe = safeMoves[0];
  if (!firstSafe) {
    return state.direction;
  }
  if (safeMoves.length === 1) {
    return firstSafe.dir;
  }

  // Immediate board clear.
  for (const move of safeMoves) {
    if (move.willEat && move.nextSnake.length >= totalCells) {
      return move.dir;
    }
  }

  // Shortest tail-safe path to food.
  if (food !== null) {
    const foodIdx = toIndex(cols, food.x, food.y);
    let bestFoodMove: FoodCandidate | null = null;

    for (const move of safeMoves) {
      let pathLen: number;
      let virtualSnake: readonly Point[];

      if (move.willEat) {
        pathLen = 1;
        virtualSnake = move.nextSnake;
      } else {
        const subPath = findShortestPath(cols, rows, move.nextSnake, foodIdx);
        if (subPath === null) {
          continue;
        }
        pathLen = 1 + subPath.length;
        virtualSnake = simulatePathToFood(cols, move.nextSnake, subPath);
      }

      const wins = virtualSnake.length >= totalCells;
      const escape = wins
        ? { canReachTail: true, reachableArea: totalCells, tailDist: 0 }
        : analyzeEscape(cols, rows, virtualSnake);
      if (!escape.canReachTail) {
        continue;
      }

      const candidate: FoodCandidate = {
        dir: move.dir,
        pathLen,
        area: escape.reachableArea,
        straight: move.dir === state.direction,
      };
      if (bestFoodMove === null || isBetterFoodMove(candidate, bestFoodMove)) {
        bestFoodMove = candidate;
      }
    }

    if (bestFoodMove !== null) {
      return bestFoodMove.dir;
    }
  }

  // Fallback: prefer tail-reachable moves with maximum open space and longest tail chase.
  let bestFallback: FallbackCandidate | null = null;

  for (const move of safeMoves) {
    const candidate: FallbackCandidate = {
      dir: move.dir,
      escape: analyzeEscape(cols, rows, move.nextSnake),
      foodDist: food ? manhattan(move.nextHead, food) : 0,
      straight: move.dir === state.direction,
    };

    if (bestFallback === null || isBetterFallback(candidate, bestFallback)) {
      bestFallback = candidate;
    }
  }

  return bestFallback?.dir ?? firstSafe.dir;
}

/**
 * Advances Snake by one tick in Auto mode:
 * - If the user queued an override input (`inputQueue.length > 0`), executes
 *   that input verbatim for this tick.
 * - Otherwise computes the autopilot direction and steps in that direction
 *   without polluting `inputQueue`, so Auto seamlessly takes back over on any
 *   un-overridden tick.
 */
export function stepSnakeAuto(
  state: SnakeState,
  config: SnakeConfig = DEFAULT_SNAKE_CONFIG,
  rng: () => number = Math.random,
): StepResult {
  if (
    state.status !== 'playing' ||
    state.inputQueue.length > 0 ||
    state.snake.length === 0
  ) {
    return stepSnake(state, config, rng);
  }
  const autoDir = chooseAutoDirection(state);
  return stepSnake({ ...state, inputQueue: [autoDir] }, config, rng);
}
