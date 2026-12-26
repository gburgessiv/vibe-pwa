import { describe, expect, it } from 'vitest';
import { createRng } from '../../lib/rng';
import { chooseAutoDirection, stepSnakeAuto } from './auto';
import {
  DEFAULT_SNAKE_CONFIG,
  IDLE_TURN_QUEUE,
  applyDirectionWithQueue,
  createSnakeState,
  isOppositeDirection,
  queueDirection,
  startGame,
  toggleTurnQueue,
  type Point,
  type SnakeState,
} from './engine';

function makeState(overrides: Partial<SnakeState> = {}): SnakeState {
  return {
    cols: 10,
    rows: 10,
    snake: [
      { x: 4, y: 4 },
      { x: 3, y: 4 },
      { x: 2, y: 4 },
    ],
    direction: 'right',
    inputQueue: [],
    food: { x: 7, y: 4 },
    score: 0,
    status: 'playing',
    tickMs: 150,
    ...overrides,
  };
}

describe('chooseAutoDirection & stepSnakeAuto', () => {
  it('steers directly along a safe shortest path toward food and breaks equal-path ties cleanly', () => {
    expect(chooseAutoDirection(makeState({ food: { x: 8, y: 4 } }))).toBe(
      'right',
    );
    expect(chooseAutoDirection(makeState({ food: { x: 4, y: 1 } }))).toBe('up');
    expect(chooseAutoDirection(makeState({ food: { x: 4, y: 8 } }))).toBe(
      'down',
    );

    // Equal-length diagonal food path prefers continuing straight ('right') over turning ('down').
    expect(chooseAutoDirection(makeState({ food: { x: 6, y: 6 } }))).toBe(
      'right',
    );
  });

  it('avoids walls and never picks an illegal reverse into its neck', () => {
    const atTopRight = makeState({
      cols: 6,
      rows: 6,
      snake: [
        { x: 5, y: 0 },
        { x: 4, y: 0 },
        { x: 3, y: 0 },
      ],
      direction: 'right',
      food: { x: 0, y: 0 },
    });
    const dir = chooseAutoDirection(atTopRight);
    expect(dir).toBe('down');
    expect(isOppositeDirection(dir, atTopRight.direction)).toBe(false);
  });

  it('steps onto a vacating tail cell to escape a corner', () => {
    // Only (0, 1) is passable because it is the tail and vacates on a non-eating move.
    const tailEscape = makeState({
      cols: 5,
      rows: 5,
      snake: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
      direction: 'left',
      food: { x: 4, y: 4 },
    });
    expect(chooseAutoDirection(tailEscape)).toBe('down');
    expect(stepSnakeAuto(tailEscape).outcome).toBe('moved');
  });

  it('refuses a greedy food bite that would seal the snake in a dead-end pocket', () => {
    // Going up to eat food at (0,0) traps the head behind body segments (1,0) and (0,1);
    // going down to (0,2) stays in open space with a path to the tail at (2,3).
    const trappedFood = makeState({
      cols: 5,
      rows: 5,
      snake: [
        { x: 0, y: 1 },
        { x: 1, y: 1 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 1 },
        { x: 2, y: 2 },
        { x: 2, y: 3 },
      ],
      direction: 'left',
      food: { x: 0, y: 0 },
    });
    expect(chooseAutoDirection(trappedFood)).toBe('down');
  });

  it('avoids 180-degree tail reversals on 2-segment snakes in food BFS and escape analysis', () => {
    // 2-segment snake at (4,4)->(4,3) moving down, food directly behind tail at (4,2).
    // Without forbidDirectIdx, moving down to (4,5) would illegally reverse onto (4,4)
    // to tie at pathLen=4 and win on the straight tie-breaker.
    const twoSegFood = makeState({
      cols: 6,
      rows: 6,
      snake: [
        { x: 4, y: 4 },
        { x: 4, y: 3 },
      ],
      direction: 'down',
      food: { x: 4, y: 2 },
    });
    expect(['left', 'right']).toContain(chooseAutoDirection(twoSegFood));

    // 2-segment snake at (0,1) moving left with body at (1,1) and no food:
    // left hits wall, right is opposite heading, so up or down stays valid.
    const twoSegOpen = makeState({
      cols: 5,
      rows: 5,
      snake: [
        { x: 0, y: 1 },
        { x: 1, y: 1 },
      ],
      direction: 'left',
      food: null,
    });
    const dir = chooseAutoDirection(twoSegOpen);
    expect(['up', 'down']).toContain(dir);
  });

  it('maximizes reachable area when no move can reach the tail, and prefers longer tail chase when reachable', () => {
    // Split 5x5 board with a body wall sealing the tail at (3,3) so neither side can reach it.
    // Left enters a 10-cell pocket; right eats food at (3,0) inside a 4-cell dead-end pocket.
    const trappedBothSides = makeState({
      cols: 5,
      rows: 5,
      snake: [
        { x: 2, y: 0 },
        { x: 2, y: 1 },
        { x: 2, y: 2 },
        { x: 2, y: 3 },
        { x: 2, y: 4 },
        { x: 3, y: 4 },
        { x: 4, y: 4 },
        { x: 4, y: 3 },
        { x: 4, y: 2 },
        { x: 3, y: 2 },
        { x: 3, y: 3 },
      ],
      direction: 'up',
      food: { x: 3, y: 0 },
    });
    expect(chooseAutoDirection(trappedBothSides)).toBe('left');

    // Unreachable food (food: null) on open 5x5 board where both up and down reach the tail
    // with identical reachableArea: snake prefers the move with greater tailDist (stalling away from tail).
    const tailStall = makeState({
      cols: 5,
      rows: 5,
      snake: [
        { x: 2, y: 2 },
        { x: 1, y: 2 },
        { x: 1, y: 3 },
        { x: 2, y: 3 },
      ],
      direction: 'right',
      food: null,
    });
    // Down steps directly onto the vacating tail (tailDist=1 after move? No, next tail is (1,3), dist=1),
    // whereas up moves to (2,1) (farther from tail (1,3), larger tailDist).
    expect(chooseAutoDirection(tailStall)).toBe('up');
  });

  it('takes the winning move when eating the final empty cell on the board', () => {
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
    const almostWon = makeState({
      cols: 5,
      rows: 5,
      snake,
      direction: 'left',
      food: { x: 0, y: 0 },
      score: 21,
    });

    expect(chooseAutoDirection(almostWon)).toBe('left');
    const step = stepSnakeAuto(almostWon);
    expect(step.outcome).toBe('won');
    expect(step.state.status).toBe('won');
  });

  it('lets a user turn override one tick and immediately resumes Auto on the next tick', () => {
    const initial = makeState({ food: { x: 7, y: 4 } });
    expect(chooseAutoDirection(initial)).toBe('right');

    const overridden = queueDirection(initial, 'up', true);
    expect(overridden.inputQueue).toEqual(['up']);

    const tick1 = stepSnakeAuto(overridden);
    expect(tick1.state.direction).toBe('up');
    expect(tick1.state.snake[0]).toEqual({ x: 4, y: 3 });
    expect(tick1.state.inputQueue).toEqual([]);

    const tick2 = stepSnakeAuto(tick1.state);
    expect(tick2.state.direction).toBe('right');
    expect(tick2.state.snake[0]).toEqual({ x: 5, y: 3 });
    expect(tick2.state.inputQueue).toEqual([]);
  });

  it('allows a user straight-direction override when Auto would otherwise turn', () => {
    const initial = makeState({ food: { x: 4, y: 1 } });
    expect(chooseAutoDirection(initial)).toBe('up');

    const res = applyDirectionWithQueue(
      initial,
      IDLE_TURN_QUEUE,
      'right',
      true,
    );
    expect(res.outcome).toBe('turned');
    expect(res.state.inputQueue).toEqual(['right']);

    const tick1 = stepSnakeAuto(res.state);
    expect(tick1.state.direction).toBe('right');
    expect(tick1.state.snake[0]).toEqual({ x: 5, y: 4 });
    expect(tick1.state.inputQueue).toEqual([]);

    const tick2 = stepSnakeAuto(tick1.state);
    expect(tick2.state.direction).toBe('up');
  });

  it('handles held straight key repeats without double-buffering and supports straight-then-turn override', () => {
    const initial = makeState({ food: { x: 4, y: 1 } });
    expect(chooseAutoDirection(initial)).toBe('up');

    // Two presses of current heading before the tick keep a single-slot override.
    const first = applyDirectionWithQueue(
      initial,
      IDLE_TURN_QUEUE,
      'right',
      true,
    );
    expect(first.outcome).toBe('turned');
    expect(first.state.inputQueue).toEqual(['right']);

    const repeatBeforeTick = applyDirectionWithQueue(
      first.state,
      first.turnQueue,
      'right',
      true,
    );
    expect(repeatBeforeTick.outcome).toBe('ignored');
    expect(repeatBeforeTick.state.inputQueue).toEqual(['right']);

    // Tick consumes the straight override; next repeat queues one more straight tick; releasing resumes Auto.
    const tick1 = stepSnakeAuto(repeatBeforeTick.state);
    expect(tick1.state.direction).toBe('right');
    expect(tick1.state.inputQueue).toEqual([]);

    const repeatAfterTick = applyDirectionWithQueue(
      tick1.state,
      IDLE_TURN_QUEUE,
      'right',
      true,
    );
    expect(repeatAfterTick.outcome).toBe('turned');
    const tick2 = stepSnakeAuto(repeatAfterTick.state);
    expect(tick2.state.direction).toBe('right');

    const resumed = stepSnakeAuto(tick2.state);
    expect(resumed.state.direction).toBe('up');

    // Straight override followed by a perpendicular turn in the same tick runs both, then resumes Auto.
    const straightThenTurn = applyDirectionWithQueue(
      first.state,
      first.turnQueue,
      'down',
      true,
    );
    expect(straightThenTurn.outcome).toBe('turned');
    expect(straightThenTurn.state.inputQueue).toEqual(['right', 'down']);

    const st1 = stepSnakeAuto(straightThenTurn.state);
    expect(st1.state.direction).toBe('right');
    const st2 = stepSnakeAuto(st1.state);
    expect(st2.state.direction).toBe('down');
    const st3 = stepSnakeAuto(st2.state);
    expect(st3.state.direction).toBe('left');
  });

  it('executes a 2x Queue pair override across two ticks before resuming Auto on tick 3', () => {
    const initial = makeState({ food: { x: 8, y: 4 } });
    const armed = toggleTurnQueue(initial, IDLE_TURN_QUEUE);
    const staged = applyDirectionWithQueue(initial, armed, 'up', true);
    const committed = applyDirectionWithQueue(
      staged.state,
      staged.turnQueue,
      'left',
      true,
    );
    expect(committed.state.inputQueue).toEqual(['up', 'left']);

    const tick1 = stepSnakeAuto(committed.state);
    expect(tick1.state.direction).toBe('up');
    expect(tick1.state.inputQueue).toEqual(['left']);

    const tick2 = stepSnakeAuto(tick1.state);
    expect(tick2.state.direction).toBe('left');
    expect(tick2.state.inputQueue).toEqual([]);

    // Auto takes back over on tick 3 (turning toward food at (8,4) rather than continuing left).
    const tick3 = stepSnakeAuto(tick2.state);
    expect(tick3.state.direction).not.toBe('left');
    expect(tick3.state.inputQueue).toEqual([]);
  });

  it('handles idle statuses, null/out-of-bounds food, empty snake, and truly boxed-in boards gracefully', () => {
    const ready = createSnakeState({ cols: 8, rows: 8 }, () => 0);
    expect(stepSnakeAuto(ready).outcome).toBe('idle');

    // Empty snake delegates cleanly without polluting inputQueue.
    const empty = makeState({ snake: [], inputQueue: [] });
    const emptyRes = stepSnakeAuto(empty);
    expect(emptyRes.outcome).toBe('gameover');
    expect(emptyRes.state.inputQueue).toEqual([]);

    // Out-of-bounds food is safely ignored rather than aliasing to an in-bounds cell.
    const oobFood = makeState({ food: { x: 10, y: 0 } });
    expect(['up', 'down', 'right']).toContain(chooseAutoDirection(oobFood));

    // Truly boxed-in snake: (0,1) does NOT vacate because the tail is at (0,2).
    const doomed = makeState({
      cols: 5,
      rows: 5,
      snake: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
        { x: 0, y: 2 },
      ],
      direction: 'left',
      food: { x: 4, y: 4 },
    });
    expect(chooseAutoDirection(doomed)).toBe('left');
    expect(stepSnakeAuto(doomed).outcome).toBe('gameover');
  });

  it('reliably plays and scores strongly across multiple seeded 18x18 runs', () => {
    for (const seed of [1, 7, 42]) {
      const rng = createRng(seed);
      const nextRand = () => rng.next();
      let state = startGame(createSnakeState(DEFAULT_SNAKE_CONFIG, nextRand));

      for (let tick = 0; tick < 600 && state.status === 'playing'; tick += 1) {
        state = stepSnakeAuto(state, DEFAULT_SNAKE_CONFIG, nextRand).state;
      }

      expect(state.score).toBeGreaterThanOrEqual(20);
      expect(['playing', 'won']).toContain(state.status);
    }
  });
});
