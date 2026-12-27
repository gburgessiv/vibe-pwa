import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SNAKE_CONFIG,
  IDLE_TURN_QUEUE,
  SNAKE_SPEED_MULTIPLIERS,
  applyDirectionWithQueue,
  computeEffectiveTickMs,
  computeTickMs,
  createSnakeState,
  isOppositeDirection,
  pauseGame,
  queueDirection,
  queueDirectionPair,
  spawnFood,
  startGame,
  stepSnake,
  togglePause,
  toggleTurnQueue,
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
    expect(startedViaUp.inputQueue).toEqual(['up']);

    const ignoredDown = queueDirection(startedViaUp, 'down');
    expect(ignoredDown).toBe(startedViaUp);

    // Turning left immediately after starting upward must move up first (no neck collision).
    const queuedLeft = queueDirection(startedViaUp, 'left');
    const tick1 = stepSnake(queuedLeft);
    expect(tick1.outcome).toBe('moved');
    expect(tick1.state.direction).toBe('up');
    const tick2 = stepSnake(tick1.state);
    expect(tick2.outcome).toBe('moved');
    expect(tick2.state.direction).toBe('left');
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

  it('stages a turn pair without turning or expiring over time and executes across ticks', () => {
    const start = makePlayingState({
      snake: [
        { x: 4, y: 6 },
        { x: 4, y: 7 },
      ],
      direction: 'up',
    });

    const armed = toggleTurnQueue(start, IDLE_TURN_QUEUE);
    expect(armed).toEqual({ mode: 'armed' });

    const staged = applyDirectionWithQueue(start, armed, 'left');
    expect(staged.outcome).toBe('staged');
    expect(staged.state).toBe(start);
    expect(staged.turnQueue).toEqual({ mode: 'staged', first: 'left' });

    // Queue does not expire across elapsed game ticks.
    const afterTick1 = stepSnake(staged.state).state;
    const afterTick2 = stepSnake(afterTick1).state;
    expect(afterTick2.direction).toBe('up');
    expect(afterTick2.snake[0]).toEqual({ x: 4, y: 4 });

    const committed = applyDirectionWithQueue(
      afterTick2,
      staged.turnQueue,
      'down',
    );
    expect(committed.outcome).toBe('turned');
    expect(committed.turnQueue).toEqual(IDLE_TURN_QUEUE);
    expect(committed.state.inputQueue).toEqual(['left', 'down']);

    const turn1 = stepSnake(committed.state).state;
    expect(turn1.direction).toBe('left');
    expect(turn1.snake[0]).toEqual({ x: 3, y: 4 });
    expect(turn1.inputQueue).toEqual(['down']);

    const turn2 = stepSnake(turn1).state;
    expect(turn2.direction).toBe('down');
    expect(turn2.snake[0]).toEqual({ x: 3, y: 5 });
    expect(turn2.inputQueue).toEqual([]);
  });

  it('handles lane shifts, delayed turns, repeated valid turns, and same-heading no-ops', () => {
    const facingUp = makePlayingState({ direction: 'up' });
    const laneShift = queueDirectionPair(facingUp, 'left', 'up');
    expect(laneShift.inputQueue).toEqual(['left', 'up']);

    const facingRight = makePlayingState({ direction: 'right' });
    const delayedTurn = queueDirectionPair(facingRight, 'right', 'down');
    expect(delayedTurn.inputQueue).toEqual(['right', 'down']);
    const d1 = stepSnake(delayedTurn).state;
    expect(d1.direction).toBe('right');
    expect(d1.snake[0]).toEqual({ x: 5, y: 4 });
    const d2 = stepSnake(d1).state;
    expect(d2.direction).toBe('down');
    expect(d2.snake[0]).toEqual({ x: 5, y: 5 });

    const repeatValid = applyDirectionWithQueue(
      facingUp,
      { mode: 'staged', first: 'left' },
      'left',
    );
    expect(repeatValid.outcome).toBe('turned');
    expect(repeatValid.turnQueue).toEqual(IDLE_TURN_QUEUE);
    expect(repeatValid.state.inputQueue).toEqual(['left']);
    const afterRepeat = stepSnake(repeatValid.state).state;
    expect(afterRepeat.direction).toBe('left');
    expect(afterRepeat.inputQueue).toEqual([]);

    const repeatCurrent = applyDirectionWithQueue(
      facingRight,
      { mode: 'staged', first: 'right' },
      'right',
    );
    expect(repeatCurrent.outcome).toBe('noop');
    expect(repeatCurrent.state).toBe(facingRight);
    expect(repeatCurrent.turnQueue).toEqual(IDLE_TURN_QUEUE);
  });

  it('rejects incompatible pairs and clears queue without modifying state', () => {
    const playing = makePlayingState({ direction: 'right' });
    const oppositePairs: Array<[Direction, Direction]> = [
      ['down', 'up'],
      ['up', 'down'],
      ['left', 'right'],
      ['right', 'left'],
    ];

    for (const [first, second] of oppositePairs) {
      const result = applyDirectionWithQueue(
        playing,
        { mode: 'staged', first },
        second,
      );
      expect(result.outcome).toBe('noop');
      expect(result.state).toBe(playing);
      expect(result.turnQueue).toEqual(IDLE_TURN_QUEUE);
    }

    // First direction opposite to current heading does not execute second alone.
    const reversedFirst = applyDirectionWithQueue(
      playing,
      { mode: 'staged', first: 'left' },
      'down',
    );
    expect(reversedFirst.outcome).toBe('noop');
    expect(reversedFirst.state).toBe(playing);
    expect(reversedFirst.turnQueue).toEqual(IDLE_TURN_QUEUE);
  });

  it('cancels armed and staged queues via toggleTurnQueue', () => {
    const playing = makePlayingState({ direction: 'right' });
    const armed = toggleTurnQueue(playing, IDLE_TURN_QUEUE);
    expect(armed).toEqual({ mode: 'armed' });
    expect(toggleTurnQueue(playing, armed)).toEqual(IDLE_TURN_QUEUE);

    const staged = applyDirectionWithQueue(playing, armed, 'up').turnQueue;
    expect(staged).toEqual({ mode: 'staged', first: 'up' });

    const cancelled = toggleTurnQueue(playing, staged);
    expect(cancelled).toEqual(IDLE_TURN_QUEUE);

    // Subsequent direction behaves as a normal immediate turn.
    const normal = applyDirectionWithQueue(playing, cancelled, 'down');
    expect(normal.outcome).toBe('turned');
    expect(normal.state.inputQueue).toEqual(['down']);
  });

  it('handles ready-state starts with queued pairs and incompatible pairs', () => {
    const ready = createSnakeState({ cols: 10, rows: 10 }, () => 0);

    // Arming and staging in ready mode does not start the game prematurely.
    const armedReady = toggleTurnQueue(ready, IDLE_TURN_QUEUE);
    expect(armedReady).toEqual({ mode: 'armed' });
    const stagedReady = applyDirectionWithQueue(ready, armedReady, 'up');
    expect(stagedReady.outcome).toBe('staged');
    expect(stagedReady.state).toBe(ready);
    expect(stagedReady.turnQueue).toEqual({ mode: 'staged', first: 'up' });

    // Idle mode in ready state delegates to queueDirection.
    const idleReadyValid = applyDirectionWithQueue(
      ready,
      IDLE_TURN_QUEUE,
      'up',
    );
    expect(idleReadyValid.outcome).toBe('turned');
    expect(idleReadyValid.state.status).toBe('playing');
    expect(idleReadyValid.state.inputQueue).toEqual(['up']);
    const idleReadyBad = applyDirectionWithQueue(
      ready,
      IDLE_TURN_QUEUE,
      'left',
    );
    expect(idleReadyBad.outcome).toBe('ignored');
    expect(idleReadyBad.state).toBe(ready);

    const upLeft = applyDirectionWithQueue(
      ready,
      stagedReady.turnQueue,
      'left',
    );
    expect(upLeft.outcome).toBe('turned');
    expect(upLeft.turnQueue).toEqual(IDLE_TURN_QUEUE);
    expect(upLeft.state.status).toBe('playing');
    expect(upLeft.state.direction).toBe('up');
    expect(upLeft.state.inputQueue).toEqual(['up', 'left']);

    const t1 = stepSnake(upLeft.state).state;
    expect(t1.direction).toBe('up');
    expect(t1.snake[0]).toEqual({ x: 5, y: 4 });
    const t2 = stepSnake(t1).state;
    expect(t2.direction).toBe('left');
    expect(t2.snake[0]).toEqual({ x: 4, y: 4 });

    const rightDown = queueDirectionPair(ready, 'right', 'down');
    expect(rightDown.status).toBe('playing');
    expect(rightDown.inputQueue).toEqual(['right', 'down']);
    const r1 = stepSnake(rightDown).state;
    expect(r1.direction).toBe('right');
    const r2 = stepSnake(r1).state;
    expect(r2.direction).toBe('down');

    const rightRight = queueDirectionPair(ready, 'right', 'right');
    expect(rightRight.status).toBe('playing');
    expect(rightRight.direction).toBe('right');
    expect(rightRight.inputQueue).toEqual([]);

    const upUp = queueDirectionPair(ready, 'up', 'up');
    expect(upUp.status).toBe('playing');
    expect(upUp.direction).toBe('up');
    expect(upUp.inputQueue).toEqual(['up']);
    // Regression: queuing 'left' immediately after ('up', 'up') moves up before turning left.
    const upUpLeft = queueDirection(upUp, 'left');
    const u1 = stepSnake(upUpLeft);
    expect(u1.outcome).toBe('moved');
    expect(u1.state.direction).toBe('up');
    const u2 = stepSnake(u1.state);
    expect(u2.outcome).toBe('moved');
    expect(u2.state.direction).toBe('left');

    const badFirst = applyDirectionWithQueue(
      ready,
      { mode: 'staged', first: 'left' },
      'down',
    );
    expect(badFirst.outcome).toBe('noop');
    expect(badFirst.state).toBe(ready);
    expect(badFirst.turnQueue).toEqual(IDLE_TURN_QUEUE);

    const badPair = applyDirectionWithQueue(
      ready,
      { mode: 'staged', first: 'up' },
      'down',
    );
    expect(badPair.outcome).toBe('noop');
    expect(badPair.state).toBe(ready);
    expect(badPair.turnQueue).toEqual(IDLE_TURN_QUEUE);
  });

  it('guards pause, terminal states, idle passthrough, and inputQueue backlog', () => {
    const playing = makePlayingState({ direction: 'right' });

    // Idle mode delegates to queueDirection.
    const idleTurn = applyDirectionWithQueue(playing, IDLE_TURN_QUEUE, 'up');
    expect(idleTurn.outcome).toBe('turned');
    expect(idleTurn.state.inputQueue).toEqual(['up']);
    const idleNoop = applyDirectionWithQueue(playing, IDLE_TURN_QUEUE, 'left');
    expect(idleNoop.outcome).toBe('ignored');
    expect(idleNoop.state).toBe(playing);

    // Pause preserves armed and staged queues on ignored inputs; toggle cancels but cannot arm.
    const armedQueue = { mode: 'armed' } as const;
    const stagedQueue = { mode: 'staged', first: 'left' } as const;
    const paused = pauseGame(playing);
    expect(queueDirectionPair(paused, 'up', 'left')).toBe(paused);
    expect(toggleTurnQueue(paused, IDLE_TURN_QUEUE)).toEqual(IDLE_TURN_QUEUE);
    expect(toggleTurnQueue(paused, armedQueue)).toEqual(IDLE_TURN_QUEUE);
    expect(toggleTurnQueue(paused, stagedQueue)).toEqual(IDLE_TURN_QUEUE);
    const ignoredArmed = applyDirectionWithQueue(paused, armedQueue, 'down');
    expect(ignoredArmed.outcome).toBe('ignored');
    expect(ignoredArmed.turnQueue).toEqual(armedQueue);
    const ignoredPaused = applyDirectionWithQueue(paused, stagedQueue, 'down');
    expect(ignoredPaused.outcome).toBe('ignored');
    expect(ignoredPaused.state).toBe(paused);
    expect(ignoredPaused.turnQueue).toEqual(stagedQueue);

    // Resuming lets the buffered pair complete against the active heading.
    const resumed = togglePause(
      makePlayingState({ direction: 'up', status: 'paused' }),
    );
    const afterResume = applyDirectionWithQueue(resumed, stagedQueue, 'down');
    expect(afterResume.outcome).toBe('turned');
    expect(afterResume.state.inputQueue).toEqual(['left', 'down']);

    // Terminal states cannot arm, apply queued directions, and reset stale active queues.
    for (const status of ['gameover', 'won'] as const) {
      const terminal = makePlayingState({
        status,
        food: status === 'won' ? null : { x: 0, y: 0 },
      });
      expect(toggleTurnQueue(terminal, IDLE_TURN_QUEUE)).toEqual(
        IDLE_TURN_QUEUE,
      );
      expect(toggleTurnQueue(terminal, armedQueue)).toEqual(IDLE_TURN_QUEUE);
      expect(toggleTurnQueue(terminal, stagedQueue)).toEqual(IDLE_TURN_QUEUE);
      const terminalArmed = applyDirectionWithQueue(
        terminal,
        armedQueue,
        'down',
      );
      expect(terminalArmed.outcome).toBe('ignored');
      expect(terminalArmed.turnQueue).toEqual(IDLE_TURN_QUEUE);
      const terminalStaged = applyDirectionWithQueue(
        terminal,
        stagedQueue,
        'down',
      );
      expect(terminalStaged.outcome).toBe('ignored');
      expect(terminalStaged.turnQueue).toEqual(IDLE_TURN_QUEUE);
      expect(queueDirectionPair(terminal, 'up', 'left')).toBe(terminal);
    }

    // Existing 1-turn backlog validates against inputQueue[0], not state.direction.
    const oneQueued = makePlayingState({
      direction: 'right',
      inputQueue: ['up'],
    });
    expect(queueDirectionPair(oneQueued, 'down', 'left')).toBe(oneQueued);
    expect(queueDirectionPair(oneQueued, 'up', 'up')).toBe(oneQueued);
    expect(queueDirectionPair(oneQueued, 'right', 'right').inputQueue).toEqual([
      'up',
      'right',
    ]);

    const appended = queueDirectionPair(oneQueued, 'left', 'down');
    expect(appended.inputQueue).toEqual(['up', 'left', 'down']);
    const s1 = stepSnake(appended).state;
    expect(s1.direction).toBe('up');
    const s2 = stepSnake(s1).state;
    expect(s2.direction).toBe('left');
    const s3 = stepSnake(s2).state;
    expect(s3.direction).toBe('down');
    expect(s3.inputQueue).toEqual([]);

    // Backlog of >= 2 rejects new pairs and clears the Queue toggle.
    const fullBacklog = makePlayingState({
      direction: 'right',
      inputQueue: ['up', 'left'],
    });
    const rejected = applyDirectionWithQueue(
      fullBacklog,
      { mode: 'staged', first: 'down' },
      'right',
    );
    expect(rejected.outcome).toBe('noop');
    expect(rejected.state).toBe(fullBacklog);
    expect(rejected.turnQueue).toEqual(IDLE_TURN_QUEUE);
  });

  it('supports allowSameAsCurrent straight override only when inputQueue is empty', () => {
    const playing = makePlayingState({ direction: 'right', inputQueue: [] });

    // Default (manual mode) ignores same direction.
    expect(queueDirection(playing, 'right')).toBe(playing);

    // Auto mode straight override queues ['right'] once when inputQueue is empty.
    const straight = queueDirection(playing, 'right', true);
    expect(straight.inputQueue).toEqual(['right']);

    // Repeating same direction while already queued does not double-fill slot 2.
    expect(queueDirection(straight, 'right', true)).toBe(straight);
    const turned = queueDirection(playing, 'up', true);
    expect(queueDirection(turned, 'up', true)).toBe(turned);

    // Opposite direction is still rejected.
    expect(queueDirection(playing, 'left', true)).toBe(playing);

    // Staged pair with identical straight directions honors allowSameAsCurrent.
    const stagedStraight = applyDirectionWithQueue(
      playing,
      { mode: 'staged', first: 'right' },
      'right',
      true,
    );
    expect(stagedStraight.outcome).toBe('turned');
    expect(stagedStraight.state.inputQueue).toEqual(['right']);
    expect(
      queueDirectionPair(playing, 'right', 'right', true).inputQueue,
    ).toEqual(['right']);

    // Ready state with allowSameAsCurrent queues straight direction for the first tick.
    const ready = createSnakeState({ cols: 10, rows: 10 }, () => 0);
    const started = queueDirection(ready, 'right', true);
    expect(started.status).toBe('playing');
    expect(started.inputQueue).toEqual(['right']);
  });

  it('scales tick interval cleanly across 1x/2x/5x/10x speed multipliers with a safe floor', () => {
    expect(SNAKE_SPEED_MULTIPLIERS).toEqual([1, 2, 5, 10]);

    expect(computeEffectiveTickMs(150)).toBe(150);
    expect(computeEffectiveTickMs(150, 1)).toBe(150);
    expect(computeEffectiveTickMs(150, 2)).toBe(75);
    expect(computeEffectiveTickMs(150, 5)).toBe(30);
    expect(computeEffectiveTickMs(150, 10)).toBe(15);
    expect(computeEffectiveTickMs(75, 10)).toBe(7.5);

    // Non-positive, tiny, or non-finite tickMs clamp safely to at least 1ms.
    expect(computeEffectiveTickMs(5, 10)).toBe(1);
    expect(computeEffectiveTickMs(0, 10)).toBe(1);
    expect(computeEffectiveTickMs(-50, 2)).toBe(1);
    expect(computeEffectiveTickMs(Number.NaN, 5)).toBe(1);
    expect(computeEffectiveTickMs(Number.POSITIVE_INFINITY, 10)).toBe(1);
  });
});
