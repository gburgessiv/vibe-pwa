export type Direction = 'up' | 'down' | 'left' | 'right';
export type GameStatus = 'ready' | 'playing' | 'paused' | 'gameover' | 'won';
export type TickOutcome = 'idle' | 'moved' | 'ate' | 'gameover' | 'won';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface SnakeConfig {
  readonly cols: number;
  readonly rows: number;
  readonly initialTickMs: number;
  readonly minTickMs: number;
  readonly speedStepMs: number;
}

export interface SnakeState {
  readonly cols: number;
  readonly rows: number;
  readonly snake: readonly Point[];
  readonly direction: Direction;
  readonly inputQueue: readonly Direction[];
  readonly food: Point | null;
  readonly score: number;
  readonly status: GameStatus;
  readonly tickMs: number;
}

export interface StepResult {
  readonly state: SnakeState;
  readonly outcome: TickOutcome;
}

export type TurnQueueState =
  | { readonly mode: 'idle' }
  | { readonly mode: 'armed' }
  | { readonly mode: 'staged'; readonly first: Direction };

export const IDLE_TURN_QUEUE = {
  mode: 'idle',
} as const satisfies TurnQueueState;

export type DirectionInputOutcome = 'ignored' | 'staged' | 'turned' | 'noop';

export interface DirectionInputResult {
  readonly state: SnakeState;
  readonly turnQueue: TurnQueueState;
  readonly outcome: DirectionInputOutcome;
}

export const SNAKE_SPEED_MULTIPLIERS = [1, 2, 5, 10] as const;
export type SnakeSpeedMultiplier = (typeof SNAKE_SPEED_MULTIPLIERS)[number];

export const DEFAULT_SNAKE_CONFIG: SnakeConfig = {
  cols: 18,
  rows: 18,
  initialTickMs: 150,
  minTickMs: 75,
  speedStepMs: 3,
};

// Single turns stop at 2; queueDirectionPair may append one pair when length < 2 (max 3).
const MAX_INPUT_QUEUE = 2;

export const DIRECTION_DELTAS: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE_DIRECTION: Record<Direction, Direction> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

export function isOppositeDirection(a: Direction, b: Direction): boolean {
  return OPPOSITE_DIRECTION[a] === b;
}

export function computeTickMs(
  score: number,
  config: SnakeConfig = DEFAULT_SNAKE_CONFIG,
): number {
  const safeScore = Number.isFinite(score) ? Math.max(0, score) : 0;
  return Math.max(
    config.minTickMs,
    config.initialTickMs - safeScore * config.speedStepMs,
  );
}

export function computeEffectiveTickMs(
  tickMs: number,
  speedMultiplier: SnakeSpeedMultiplier = 1,
): number {
  return Number.isFinite(tickMs) ? Math.max(1, tickMs / speedMultiplier) : 1;
}

export function spawnFood(
  cols: number,
  rows: number,
  snake: readonly Point[],
  rng: () => number = Math.random,
): Point | null {
  const occupied = new Set<number>();
  for (const segment of snake) {
    if (
      segment.x >= 0 &&
      segment.x < cols &&
      segment.y >= 0 &&
      segment.y < rows
    ) {
      occupied.add(segment.y * cols + segment.x);
    }
  }

  const empty: Point[] = [];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (!occupied.has(y * cols + x)) {
        empty.push({ x, y });
      }
    }
  }

  if (empty.length === 0) {
    return null;
  }

  const raw = rng();
  const safe = Number.isFinite(raw) ? raw : 0;
  const index = Math.min(
    empty.length - 1,
    Math.max(0, Math.floor(safe * empty.length)),
  );
  return empty[index] ?? null;
}

export function resolveSnakeConfig(
  overrides: Partial<SnakeConfig> = {},
): SnakeConfig {
  const config: SnakeConfig = {
    cols: overrides.cols ?? DEFAULT_SNAKE_CONFIG.cols,
    rows: overrides.rows ?? DEFAULT_SNAKE_CONFIG.rows,
    initialTickMs:
      overrides.initialTickMs ?? DEFAULT_SNAKE_CONFIG.initialTickMs,
    minTickMs: overrides.minTickMs ?? DEFAULT_SNAKE_CONFIG.minTickMs,
    speedStepMs: overrides.speedStepMs ?? DEFAULT_SNAKE_CONFIG.speedStepMs,
  };
  if (
    !Number.isInteger(config.cols) ||
    !Number.isInteger(config.rows) ||
    config.cols < 5 ||
    config.rows < 5
  ) {
    throw new RangeError('Snake board dimensions must be integers >= 5');
  }
  if (
    !Number.isFinite(config.initialTickMs) ||
    !Number.isFinite(config.minTickMs) ||
    !Number.isFinite(config.speedStepMs) ||
    config.initialTickMs <= 0 ||
    config.minTickMs <= 0 ||
    config.minTickMs > config.initialTickMs ||
    config.speedStepMs < 0
  ) {
    throw new RangeError('Snake timing configuration values are out of range');
  }
  return config;
}

export function createSnakeState(
  overrides: Partial<SnakeConfig> = {},
  rng: () => number = Math.random,
): SnakeState {
  const config = resolveSnakeConfig(overrides);
  // Leaves slightly more runway ahead than behind on even-width boards.
  const headX = Math.floor((config.cols + 1) / 2);
  const centerY = Math.floor(config.rows / 2);

  const snake: readonly Point[] = [
    { x: headX, y: centerY },
    { x: headX - 1, y: centerY },
    { x: headX - 2, y: centerY },
  ];

  const food = spawnFood(config.cols, config.rows, snake, rng);
  return {
    cols: config.cols,
    rows: config.rows,
    snake,
    direction: 'right',
    inputQueue: [],
    food,
    score: 0,
    status: 'ready',
    tickMs: computeTickMs(0, config),
  };
}

export function startGame(state: SnakeState): SnakeState {
  if (state.status !== 'ready') {
    return state;
  }
  return { ...state, status: 'playing' };
}

export function queueDirection(
  state: SnakeState,
  next: Direction,
  allowSameAsCurrent = false,
): SnakeState {
  if (state.status === 'ready') {
    if (isOppositeDirection(next, state.direction)) {
      return state;
    }
    return {
      ...state,
      direction: next,
      inputQueue: next === state.direction && !allowSameAsCurrent ? [] : [next],
      status: 'playing',
    };
  }

  if (state.status !== 'playing') {
    return state;
  }

  if (state.inputQueue.length >= MAX_INPUT_QUEUE) {
    return state;
  }

  const reference =
    state.inputQueue[state.inputQueue.length - 1] ?? state.direction;
  if (isOppositeDirection(next, reference)) {
    return state;
  }
  if (
    next === reference &&
    !(allowSameAsCurrent && state.inputQueue.length === 0)
  ) {
    return state;
  }

  return {
    ...state,
    inputQueue: [...state.inputQueue, next],
  };
}

export function queueDirectionPair(
  state: SnakeState,
  first: Direction,
  second: Direction,
  allowSameAsCurrent = false,
): SnakeState {
  if (isOppositeDirection(first, second)) {
    return state;
  }
  if (first === second) {
    return queueDirection(state, first, allowSameAsCurrent);
  }

  if (state.status === 'ready') {
    if (isOppositeDirection(first, state.direction)) {
      return state;
    }
    return {
      ...state,
      direction: first,
      inputQueue: [first, second],
      status: 'playing',
    };
  }

  if (
    state.status !== 'playing' ||
    state.inputQueue.length >= MAX_INPUT_QUEUE
  ) {
    return state;
  }

  const reference =
    state.inputQueue[state.inputQueue.length - 1] ?? state.direction;
  if (isOppositeDirection(first, reference)) {
    return state;
  }

  return {
    ...state,
    inputQueue: [...state.inputQueue, first, second],
  };
}

export function toggleTurnQueue(
  state: SnakeState,
  turnQueue: TurnQueueState,
): TurnQueueState {
  if (turnQueue.mode !== 'idle') {
    return IDLE_TURN_QUEUE;
  }
  if (state.status === 'playing' || state.status === 'ready') {
    return { mode: 'armed' };
  }
  return turnQueue;
}

export function applyDirectionWithQueue(
  state: SnakeState,
  turnQueue: TurnQueueState,
  dir: Direction,
  allowSameAsCurrent = false,
): DirectionInputResult {
  if (state.status === 'paused') {
    return { state, turnQueue, outcome: 'ignored' };
  }
  if (state.status !== 'playing' && state.status !== 'ready') {
    return { state, turnQueue: IDLE_TURN_QUEUE, outcome: 'ignored' };
  }

  if (turnQueue.mode === 'idle') {
    const nextState = queueDirection(state, dir, allowSameAsCurrent);
    return {
      state: nextState,
      turnQueue,
      outcome: nextState !== state ? 'turned' : 'ignored',
    };
  }

  if (turnQueue.mode === 'armed') {
    return {
      state,
      turnQueue: { mode: 'staged', first: dir },
      outcome: 'staged',
    };
  }

  const nextState = queueDirectionPair(
    state,
    turnQueue.first,
    dir,
    allowSameAsCurrent,
  );
  return {
    state: nextState,
    turnQueue: IDLE_TURN_QUEUE,
    outcome: nextState !== state ? 'turned' : 'noop',
  };
}

export function pauseGame(state: SnakeState): SnakeState {
  if (state.status !== 'playing') {
    return state;
  }
  return { ...state, status: 'paused' };
}

export function togglePause(state: SnakeState): SnakeState {
  if (state.status === 'playing') {
    return { ...state, status: 'paused' };
  }
  if (state.status === 'paused') {
    return { ...state, status: 'playing' };
  }
  return state;
}

export function stepSnake(
  state: SnakeState,
  config: SnakeConfig = DEFAULT_SNAKE_CONFIG,
  rng: () => number = Math.random,
): StepResult {
  if (state.status !== 'playing') {
    return { state, outcome: 'idle' };
  }

  const head = state.snake[0];
  if (!head) {
    return { state: { ...state, status: 'gameover' }, outcome: 'gameover' };
  }

  const [queued, ...remainingQueue] = state.inputQueue;
  const direction = queued ?? state.direction;
  const delta = DIRECTION_DELTAS[direction];
  const nextHead: Point = {
    x: head.x + delta.x,
    y: head.y + delta.y,
  };

  if (
    nextHead.x < 0 ||
    nextHead.x >= state.cols ||
    nextHead.y < 0 ||
    nextHead.y >= state.rows
  ) {
    return {
      state: {
        ...state,
        direction,
        inputQueue: remainingQueue,
        status: 'gameover',
      },
      outcome: 'gameover',
    };
  }

  const willEat =
    state.food !== null &&
    nextHead.x === state.food.x &&
    nextHead.y === state.food.y;

  // Tail vacates on normal movement, so stepping into the tail cell is safe unless growing.
  const body = willEat ? state.snake : state.snake.slice(0, -1);
  if (
    body.some((segment) => segment.x === nextHead.x && segment.y === nextHead.y)
  ) {
    return {
      state: {
        ...state,
        direction,
        inputQueue: remainingQueue,
        status: 'gameover',
      },
      outcome: 'gameover',
    };
  }

  const baseState = {
    ...state,
    snake: [nextHead, ...body],
    direction,
    inputQueue: remainingQueue,
  };

  if (!willEat) {
    return { state: baseState, outcome: 'moved' };
  }

  const score = state.score + 1;
  const tickMs = computeTickMs(score, config);
  const nextFood = spawnFood(state.cols, state.rows, baseState.snake, rng);

  return {
    state: {
      ...baseState,
      food: nextFood,
      score,
      tickMs,
      status: nextFood === null ? 'won' : state.status,
    },
    outcome: nextFood === null ? 'won' : 'ate',
  };
}
