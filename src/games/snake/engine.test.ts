import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SNAKE_CONFIG,
  computeTickMs,
  createSnakeState,
  isOppositeDirection,
  pauseGame,
  queueDirection,
  spawnFood,
  startGame,
  stepSnake,
  togglePause,
  type Direction,
  type Point,
  type SnakeState,
} from './engine';

function makePlayingState(overrides: Partial<SnakeState> = {}): SnakeState {
  return {
    cols: 8,
    rows: 8,
    snake: [
      { x: 4, y: 4 },
      { x: 3, y: 4 },
      { x: 2, y: 4 },
    ],
    direction: 'right',
    inputQueue: [],
    food: { x: 0, y: 0 },
    score: 0,
    status: 'playing',
    tickMs: DEFAULT_SNAKE_CONFIG.initialTickMs,
    ...overrides,
  };
}

describe('snake engine', () => {
  it('initializes a balanced 3-segment horizontal snake with valid food in ready status', () => {
    const state = createSnakeState(undefined, () => 0);
    expect(state.cols).toBe(18);
    expect(state.rows).toBe(18);
    expect(state.status).toBe('ready');
    expect(state.direction).toBe('right');
    expect(state.score).toBe(0);
    expect(state.tickMs).toBe(DEFAULT_SNAKE_CONFIG.initialTickMs);
    expect(state.snake).toEqual([
      { x: 9, y: 9 },
      { x: 8, y: 9 },
      { x: 7, y: 9 },
    ]);
    expect(state.food).not.toBeNull();
    expect(state.snake).not.toContainEqual(state.food);

    const minBoard = createSnakeState(
      { cols: 5, rows: 5, initialTickMs: 200, minTickMs: 100 },
      () => 0,
    );
    expect(minBoard.tickMs).toBe(200);
    expect(minBoard.snake).toEqual([
      { x: 3, y: 2 },
      { x: 2, y: 2 },
      { x: 1, y: 2 },
    ]);

    const evenSix = createSnakeState({ cols: 6, rows: 6 }, () => 0);
    expect(evenSix.snake).toEqual([
      { x: 3, y: 3 },
      { x: 2, y: 3 },
      { x: 1, y: 3 },
    ]);
  });

  it('rejects invalid board dimensions and timing configuration', () => {
    expect(() => createSnakeState({ cols: 4 })).toThrow(RangeError);
    expect(() => createSnakeState({ rows: 3 })).toThrow(RangeError);
    expect(() => createSnakeState({ cols: 6.5 })).toThrow(RangeError);
    expect(() => createSnakeState({ rows: 5.5 })).toThrow(RangeError);
    expect(() => createSnakeState({ rows: Number.NaN })).toThrow(RangeError);

    expect(() => createSnakeState({ initialTickMs: 0 })).toThrow(RangeError);
    expect(() => createSnakeState({ minTickMs: -10 })).toThrow(RangeError);
    expect(() =>
      createSnakeState({ initialTickMs: 100, minTickMs: 150 }),
    ).toThrow(RangeError);
    expect(() => createSnakeState({ speedStepMs: -2 })).toThrow(RangeError);
    expect(() => createSnakeState({ initialTickMs: Number.NaN })).toThrow(
      RangeError,
    );
  });

  it('handles opposite direction detection and tick speed clamping', () => {
    expect(isOppositeDirection('up', 'down')).toBe(true);
    expect(isOppositeDirection('left', 'right')).toBe(true);
    expect(isOppositeDirection('up', 'right')).toBe(false);

    expect(computeTickMs(0)).toBe(150);
    expect(computeTickMs(10)).toBe(120);
    expect(computeTickMs(100)).toBe(75);
    expect(computeTickMs(-5)).toBe(150);
    expect(computeTickMs(Number.NaN)).toBe(150);
  });

  it('spawns food on unoccupied cells and handles RNG boundary values including NaN', () => {
    const occupied: Point[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 99, y: 99 }, // Out-of-bounds segment ignored safely.
    ];
    expect(spawnFood(2, 2, occupied, () => 0)).toEqual({ x: 0, y: 1 });
    expect(spawnFood(2, 2, occupied, () => 0.999999)).toEqual({ x: 1, y: 1 });
    expect(spawnFood(2, 2, occupied, () => 1)).toEqual({ x: 1, y: 1 });
    expect(spawnFood(2, 2, occupied, () => -0.5)).toEqual({ x: 0, y: 1 });
    expect(spawnFood(2, 2, occupied, () => Number.NaN)).toEqual({ x: 0, y: 1 });

    const fullBoard: Point[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 },
    ];
    expect(spawnFood(2, 2, fullBoard, () => 0.5)).toBeNull();
  });

  it('moves full snake body cleanly in all four directions', () => {
    const start = makePlayingState();

    const right = stepSnake(start);
    expect(right.outcome).toBe('moved');
    expect(right.state.snake).toEqual([
      { x: 5, y: 4 },
      { x: 4, y: 4 },
      { x: 3, y: 4 },
    ]);

    const up = stepSnake(queueDirection(start, 'up'));
    expect(up.state.snake).toEqual([
      { x: 4, y: 3 },
      { x: 4, y: 4 },
      { x: 3, y: 4 },
    ]);

    const down = stepSnake(queueDirection(start, 'down'));
    expect(down.state.snake).toEqual([
      { x: 4, y: 5 },
      { x: 4, y: 4 },
      { x: 3, y: 4 },
    ]);

    const leftStart = makePlayingState({
      snake: [
        { x: 4, y: 4 },
        { x: 5, y: 4 },
        { x: 6, y: 4 },
      ],
      direction: 'left',
    });
    const left = stepSnake(leftStart);
    expect(left.state.snake).toEqual([
      { x: 3, y: 4 },
      { x: 4, y: 4 },
      { x: 5, y: 4 },
    ]);
  });

  it('handles ready starts, 180-degree rejection, and same-direction no-ops', () => {
    const ready = createSnakeState({ cols: 10, rows: 10 }, () => 0);
    expect(queueDirection(ready, 'left')).toBe(ready);

    const startedSame = queueDirection(ready, 'right');
    expect(startedSame.status).toBe('playing');
    expect(startedSame.direction).toBe('right');
    expect(queueDirection(startedSame, 'right')).toBe(startedSame);

    const startedViaUp = queueDirection(ready, 'up');
    expect(startedViaUp.status).toBe('playing');
    expect(startedViaUp.direction).toBe('up');

    const ignoredDown = queueDirection(startedViaUp, 'down');
    expect(ignoredDown.inputQueue).toEqual([]);
  });

  it('buffers up to 2 valid turns and consumes queued turns across ticks and collisions', () => {
    const state = makePlayingState({ direction: 'right' });
    const q1 = queueDirection(state, 'down');
    const qDup = queueDirection(q1, 'down');
    const qOpp = queueDirection(q1, 'up');
    expect(qDup.inputQueue).toEqual(['down']);
    expect(qOpp.inputQueue).toEqual(['down']);

    const q2 = queueDirection(q1, 'left');
    expect(q2.inputQueue).toEqual(['down', 'left']);

    const q3 = queueDirection(q2, 'up');
    expect(q3.inputQueue).toEqual(['down', 'left']);

    const tick1 = stepSnake(q2);
    expect(tick1.state.direction).toBe('down');
    expect(tick1.state.snake[0]).toEqual({ x: 4, y: 5 });
    expect(tick1.state.inputQueue).toEqual(['left']);

    const tick2 = stepSnake(tick1.state);
    expect(tick2.state.direction).toBe('left');
    expect(tick2.state.snake[0]).toEqual({ x: 3, y: 5 });
    expect(tick2.state.inputQueue).toEqual([]);

    // Queued turn into edge wall persists popped direction and remaining queue on gameover.
    const edgeCrash = stepSnake(
      makePlayingState({
        snake: [
          { x: 3, y: 0 },
          { x: 2, y: 0 },
        ],
        direction: 'right',
        inputQueue: ['up', 'left'],
      }),
    );
    expect(edgeCrash.outcome).toBe('gameover');
    expect(edgeCrash.state.direction).toBe('up');
    expect(edgeCrash.state.inputQueue).toEqual(['left']);

    // Queued turn away from wall saves the snake.
    const edgeSave = stepSnake(
      makePlayingState({
        snake: [
          { x: 7, y: 3 },
          { x: 6, y: 3 },
        ],
        direction: 'right',
        inputQueue: ['down'],
      }),
    );
    expect(edgeSave.outcome).toBe('moved');
    expect(edgeSave.state.snake[0]).toEqual({ x: 7, y: 4 });
  });

  it('detects wall collisions on all four edges and empty snake guard', () => {
    const cases: Array<{ head: Point; neck: Point; direction: Direction }> = [
      { head: { x: 0, y: 3 }, neck: { x: 1, y: 3 }, direction: 'left' },
      { head: { x: 7, y: 3 }, neck: { x: 6, y: 3 }, direction: 'right' },
      { head: { x: 3, y: 0 }, neck: { x: 3, y: 1 }, direction: 'up' },
      { head: { x: 3, y: 7 }, neck: { x: 3, y: 6 }, direction: 'down' },
    ];

    for (const c of cases) {
      const result = stepSnake(
        makePlayingState({ snake: [c.head, c.neck], direction: c.direction }),
      );
      expect(result.outcome).toBe('gameover');
      expect(result.state.status).toBe('gameover');
    }

    const empty = stepSnake(makePlayingState({ snake: [] }));
    expect(empty.outcome).toBe('gameover');
    expect(empty.state.status).toBe('gameover');
  });

  it('detects self-collision and applies the tail-vacation rule accurately', () => {
    const selfHit = makePlayingState({
      snake: [
        { x: 4, y: 4 },
        { x: 4, y: 3 },
        { x: 3, y: 3 },
        { x: 3, y: 4 },
        { x: 3, y: 5 },
      ],
      direction: 'left',
    });
    expect(stepSnake(selfHit).outcome).toBe('gameover');

    const loopNoFood = makePlayingState({
      snake: [
        { x: 4, y: 4 },
        { x: 4, y: 3 },
        { x: 3, y: 3 },
        { x: 3, y: 4 },
      ],
      direction: 'left',
      food: { x: 0, y: 0 },
    });
    const moved = stepSnake(loopNoFood);
    expect(moved.outcome).toBe('moved');
    expect(moved.state.status).toBe('playing');
    expect(moved.state.snake).toEqual([
      { x: 3, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 3 },
      { x: 3, y: 3 },
    ]);

    const loopWithFood = makePlayingState({
      ...loopNoFood,
      food: { x: 3, y: 4 },
    });
    const crashed = stepSnake(loopWithFood);
    expect(crashed.outcome).toBe('gameover');
    expect(crashed.state.status).toBe('gameover');
  });

  it('grows snake, increments score, speeds up tickMs, and handles playing with null food', () => {
    const config = {
      cols: 6,
      rows: 6,
      initialTickMs: 150,
      minTickMs: 148,
      speedStepMs: 3,
    };
    const state = makePlayingState({
      cols: 6,
      rows: 6,
      food: { x: 5, y: 4 },
      score: 0,
      tickMs: 150,
    });
    const result = stepSnake(state, config, () => 0);
    expect(result.outcome).toBe('ate');
    expect(result.state.score).toBe(1);
    expect(result.state.snake).toEqual([
      { x: 5, y: 4 },
      { x: 4, y: 4 },
      { x: 3, y: 4 },
      { x: 2, y: 4 },
    ]);
    expect(result.state.tickMs).toBe(148);
    expect(result.state.food).not.toBeNull();
    expect(result.state.snake).not.toContainEqual(result.state.food);

    const noFood = stepSnake(makePlayingState({ food: null }));
    expect(noFood.outcome).toBe('moved');
    expect(noFood.state.food).toBeNull();
  });

  it('wins when eating the last empty cell on the board', () => {
    const snake: Point[] = [
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 1 },
      { x: 3, y: 1 },
      { x: 2, y: 1 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: 0, y: 2 },
      { x: 1, y: 2 },
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 4, y: 2 },
      { x: 4, y: 3 },
      { x: 3, y: 3 },
      { x: 2, y: 3 },
      { x: 1, y: 3 },
      { x: 0, y: 3 },
      { x: 0, y: 4 },
      { x: 1, y: 4 },
      { x: 2, y: 4 },
      { x: 3, y: 4 },
      { x: 4, y: 4 },
    ];
    const state = makePlayingState({
      cols: 5,
      rows: 5,
      snake,
      direction: 'left',
      food: { x: 0, y: 0 },
      score: 21,
    });

    const result = stepSnake(state);
    expect(result.outcome).toBe('won');
    expect(result.state.status).toBe('won');
    expect(result.state.food).toBeNull();
    expect(result.state.score).toBe(22);
    expect(result.state.snake).toHaveLength(25);
  });

  it('handles start, pauseGame, togglePause, and terminal state guards', () => {
    const ready = createSnakeState({ cols: 10, rows: 10 }, () => 0);
    expect(stepSnake(ready).outcome).toBe('idle');
    expect(pauseGame(ready).status).toBe('ready');
    expect(togglePause(ready).status).toBe('ready');

    const playing = startGame(ready);
    expect(playing.status).toBe('playing');
    expect(startGame(playing)).toBe(playing);

    const paused = pauseGame(playing);
    expect(paused.status).toBe('paused');
    expect(pauseGame(paused)).toBe(paused);
    expect(stepSnake(paused).outcome).toBe('idle');
    expect(queueDirection(paused, 'up')).toBe(paused);

    expect(togglePause(paused).status).toBe('playing');
    expect(togglePause(playing).status).toBe('paused');

    const over = makePlayingState({ status: 'gameover' });
    expect(stepSnake(over).outcome).toBe('idle');
    expect(pauseGame(over)).toBe(over);
    expect(togglePause(over)).toBe(over);
    expect(queueDirection(over, 'up')).toBe(over);

    const won = makePlayingState({ status: 'won', food: null });
    expect(stepSnake(won).outcome).toBe('idle');
    expect(pauseGame(won)).toBe(won);
    expect(togglePause(won)).toBe(won);
    expect(queueDirection(won, 'up')).toBe(won);
  });
});
