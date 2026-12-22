import { describe, expect, it } from 'vitest';
import { createRng } from '../../lib/rng.ts';
import {
  canMove,
  continueAfterWin,
  createInitialState,
  deserializeState,
  move,
  serializeState,
  undo,
} from './engine.ts';
import {
  CELL_COUNT,
  GRID_SIZE,
  MAX_UNDO,
  WIN_VALUE,
  type Game2048State,
  type Tile,
} from './types.ts';

function stateFromValues(
  values: readonly number[],
  overrides: Partial<Game2048State> = {},
): Game2048State {
  if (values.length !== CELL_COUNT) {
    throw new Error(`Expected ${CELL_COUNT} values`);
  }
  let nextId = 1;
  const board: (Tile | null)[] = values.map((value, i) => {
    if (value === 0) return null;
    const tile: Tile = {
      id: nextId,
      value,
      row: Math.floor(i / GRID_SIZE),
      col: i % GRID_SIZE,
    };
    nextId += 1;
    return tile;
  });
  return {
    board,
    score: 0,
    won: values.some((v) => v >= WIN_VALUE),
    wonAcknowledged: false,
    nextId,
    gameOver: !canMove(board),
    history: [],
    ...overrides,
  };
}

function countTiles(state: Game2048State): number {
  return state.board.filter((tile) => tile !== null).length;
}

function assertBoardCoords(state: Game2048State): void {
  for (let i = 0; i < CELL_COUNT; i += 1) {
    const tile = state.board[i];
    if (!tile) continue;
    expect(tile.row).toBe(Math.floor(i / GRID_SIZE));
    expect(tile.col).toBe(i % GRID_SIZE);
  }
}

describe('2048 engine', () => {
  it('spawns two initial tiles deterministically with valid metadata', () => {
    const a = createInitialState(createRng(123));
    const b = createInitialState(createRng(123));
    expect(countTiles(a)).toBe(2);
    expect(a.nextId).toBe(3);
    expect(a.history).toEqual([]);
    expect(a.wonAcknowledged).toBe(false);
    const tiles = a.board.filter((t): t is Tile => t !== null);
    expect(new Set(tiles.map((t) => t.id))).toEqual(new Set([1, 2]));
    expect(tiles.every((t) => t.isNew === true)).toBe(true);
    expect(tiles.every((t) => t.value === 2 || t.value === 4)).toBe(true);
    assertBoardCoords(a);
    expect(a.board.map((t) => t?.value ?? 0)).toEqual(
      b.board.map((t) => t?.value ?? 0),
    );
    expect(a.score).toBe(0);
    expect(a.gameOver).toBe(false);
    expect(a.won).toBe(false);
  });

  it('enforces single-merge-per-turn, fresh unique merged IDs, and non-zero score accumulation', () => {
    const rng = createRng(1);
    const nonNewRow = (state: Game2048State, row: number): number[] => {
      const out: number[] = [];
      for (let c = 0; c < GRID_SIZE; c += 1) {
        const tile = state.board[row * GRID_SIZE + c];
        out.push(tile && !tile.isNew ? tile.value : 0);
      }
      return out;
    };
    const nonNewCol = (state: Game2048State, col: number): number[] => {
      const out: number[] = [];
      for (let r = 0; r < GRID_SIZE; r += 1) {
        const tile = state.board[r * GRID_SIZE + col];
        out.push(tile && !tile.isNew ? tile.value : 0);
      }
      return out;
    };

    // Pure slide without merge preserves tile id and score
    const slideOnly = stateFromValues([
      0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const originalId = slideOnly.board[3]?.id;
    const slid = move(slideOnly, 'left', rng);
    expect(slid.board[0]?.id).toBe(originalId);
    expect(slid.board[0]?.value).toBe(2);
    expect(slid.board[0]?.merged).toBeUndefined();
    expect(slid.board[0]?.isNew).toBeUndefined();
    expect(slid.score).toBe(0);
    expect(countTiles(slid)).toBe(2);
    expect(slid.board.filter((t) => t?.isNew === true)).toHaveLength(1);
    assertBoardCoords(slid);

    // [2,2,2,2] left -> [4,4,0,0] with freshly minted unique merged IDs
    const s1 = stateFromValues([
      2, 2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const preIds = new Set(
      s1.board.filter((t): t is Tile => t !== null).map((t) => t.id),
    );
    const snapshotValues = s1.board.map((t) => t?.value ?? 0);
    const left1 = move(s1, 'left', rng);
    expect(s1.board.map((t) => t?.value ?? 0)).toEqual(snapshotValues);
    expect(s1.history).toHaveLength(0);
    expect(nonNewRow(left1, 0)).toEqual([4, 4, 0, 0]);
    expect(left1.board[0]?.merged).toBe(true);
    expect(left1.board[1]?.merged).toBe(true);
    const mergedIds = [left1.board[0]?.id ?? -1, left1.board[1]?.id ?? -1];
    for (const id of mergedIds) {
      expect(id).toBeGreaterThanOrEqual(s1.nextId);
      expect(preIds.has(id)).toBe(false);
    }
    const postIds = left1.board
      .filter((t): t is Tile => t !== null)
      .map((t) => t.id);
    expect(new Set(postIds).size).toBe(postIds.length);
    expect(left1.nextId).toBe(s1.nextId + 3);
    expect(left1.score).toBe(8);
    expect(countTiles(left1)).toBe(3);

    // Score accumulation from non-zero state.score with simultaneous merges on two rows
    const multiRow = stateFromValues(
      [8, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 16, 16, 0, 0],
      { score: 100 },
    );
    const multiMerged = move(multiRow, 'left', rng);
    expect(nonNewRow(multiMerged, 0)).toEqual([16, 0, 0, 0]);
    expect(nonNewRow(multiMerged, 3)).toEqual([32, 0, 0, 0]);
    expect(multiMerged.score).toBe(148);

    // [4,2,2,0] left -> [4,4,0,0]
    const s2 = stateFromValues([
      4, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const left2 = move(s2, 'left', rng);
    expect(nonNewRow(left2, 0)).toEqual([4, 4, 0, 0]);
    expect(left2.score).toBe(4);

    // [2,2,4,0] right -> [0,0,4,4]
    const s3 = stateFromValues([
      2, 2, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const right = move(s3, 'right', rng);
    expect(nonNewRow(right, 0)).toEqual([0, 0, 4, 4]);
    expect(right.score).toBe(4);

    // [2,0,2,2] right -> [0,0,2,4]
    const s4 = stateFromValues([
      2, 0, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const right2 = move(s4, 'right', rng);
    expect(nonNewRow(right2, 0)).toEqual([0, 0, 2, 4]);
    expect(right2.score).toBe(4);

    // Vertical double-merge & gap-merge on column 3
    const vert = stateFromValues([
      8, 16, 32, 2, 16, 32, 64, 2, 32, 64, 128, 2, 64, 128, 256, 2,
    ]);
    const up = move(vert, 'up', rng);
    expect(nonNewCol(up, 3)).toEqual([4, 4, 0, 0]);
    expect(up.score).toBe(8);
    expect(countTiles(up)).toBe(15);

    const vertGap = stateFromValues([
      8, 16, 32, 2, 16, 32, 64, 0, 32, 64, 128, 2, 64, 128, 256, 2,
    ]);
    const down = move(vertGap, 'down', rng);
    expect(nonNewCol(down, 3)).toEqual([0, 0, 2, 4]);
    expect(down.score).toBe(4);
  });

  it('returns the exact same state and leaves RNG untouched on no-op moves', () => {
    const rng = createRng(9);
    const before = stateFromValues([
      2, 4, 8, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const seed = rng.getSeed();
    expect(move(before, 'left', rng)).toBe(before);
    expect(move(before, 'right', rng)).toBe(before);
    expect(move(before, 'up', rng)).toBe(before);
    expect(rng.getSeed()).toBe(seed);
    expect(before.history).toHaveLength(0);
  });

  it('detects horizontal-only and vertical-only matches on full boards, locks on gameOver, and recovers via undo', () => {
    const locked = stateFromValues([
      2, 4, 8, 16, 32, 64, 128, 256, 2, 4, 8, 16, 32, 64, 128, 256,
    ]);
    expect(canMove(locked.board)).toBe(false);
    expect(locked.gameOver).toBe(true);
    expect(move(locked, 'left', createRng(1))).toBe(locked);

    // Full board whose only match is horizontal at bottom-right (3,2)-(3,3)
    const horizOnly = stateFromValues([
      2, 4, 8, 16, 32, 64, 128, 256, 2, 4, 8, 16, 32, 64, 256, 256,
    ]);
    expect(canMove(horizOnly.board)).toBe(true);

    // Full board whose only match is vertical at bottom-right (2,3)-(3,3)
    const vertOnly = stateFromValues([
      2, 4, 8, 16, 32, 64, 128, 256, 2, 4, 8, 512, 32, 64, 128, 512,
    ]);
    expect(canMove(vertOnly.board)).toBe(true);

    // Move transitioning into gameOver and recovering via undo
    let lockRng = createRng(1);
    for (let seed = 1; seed < 50; seed += 1) {
      const probe = createRng(seed);
      probe.nextInt(1);
      if ((probe.nextInt(10) === 0 ? 4 : 2) === 2) {
        lockRng = createRng(seed);
        break;
      }
    }
    const oneMoveFromLock = stateFromValues([
      2, 4, 8, 16, 32, 64, 128, 16, 2, 4, 8, 64, 32, 16, 128, 256,
    ]);
    const becameLocked = move(oneMoveFromLock, 'up', lockRng);
    expect(becameLocked.score).toBe(32);
    expect(becameLocked.gameOver).toBe(true);
    expect(move(becameLocked, 'down', lockRng)).toBe(becameLocked);

    const recovered = undo(becameLocked);
    expect(recovered.gameOver).toBe(false);
    expect(recovered.score).toBe(0);
    expect(recovered.nextId).toBe(becameLocked.nextId);
    expect(move(recovered, 'up', lockRng).score).toBe(32);
  });

  it('handles reaching 2048, simultaneous won && gameOver, continueAfterWin, undo, and 4096', () => {
    const rng = createRng(5);
    const init = createInitialState(createRng(1));
    expect(continueAfterWin(init)).toBe(init);

    const nearWin = stateFromValues([
      1024, 1024, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const won = move(nearWin, 'left', rng);
    expect(won.won).toBe(true);
    expect(won.wonAcknowledged).toBe(false);
    expect(won.score).toBe(2048);
    expect(move(won, 'right', rng)).toBe(won);

    // Undoing unacknowledged win reverts won to false so re-merge blocks again
    const undoneBeforeAck = undo(won);
    expect(undoneBeforeAck.won).toBe(false);
    expect(undoneBeforeAck.wonAcknowledged).toBe(false);
    expect(
      undoneBeforeAck.board.every((t) => !t || (!t.isNew && !t.merged)),
    ).toBe(true);
    const reWon = move(undoneBeforeAck, 'left', rng);
    expect(reWon.won).toBe(true);
    expect(reWon.wonAcknowledged).toBe(false);
    expect(move(reWon, 'right', rng)).toBe(reWon);

    const continued = continueAfterWin(won);
    expect(continued.wonAcknowledged).toBe(true);
    expect(continueAfterWin(continued)).toBe(continued);

    // Undoing past win after acknowledging keeps wonAcknowledged true
    const undoneAfterAck = undo(continued);
    expect(undoneAfterAck.won).toBe(false);
    expect(undoneAfterAck.wonAcknowledged).toBe(true);
    const maxIdAfterUndo = move(undoneAfterAck, 'left', rng);
    const spawnedId = maxIdAfterUndo.board.find((t) => t?.isNew)?.id ?? 0;
    expect(spawnedId).toBeGreaterThanOrEqual(continued.nextId);

    // Simultaneous won && gameOver: 1024+1024 -> 2048 with spawn locking the board
    let spawnTwoRng = createRng(1);
    for (let seed = 1; seed < 50; seed += 1) {
      const probe = createRng(seed);
      probe.nextInt(1);
      if ((probe.nextInt(10) === 0 ? 4 : 2) === 2) {
        spawnTwoRng = createRng(seed);
        break;
      }
    }
    const winAndLock = stateFromValues([
      4, 8, 16, 1024, 32, 64, 128, 1024, 2, 4, 8, 16, 32, 64, 128, 256,
    ]);
    const wonLocked = move(winAndLock, 'up', spawnTwoRng);
    expect(wonLocked.won).toBe(true);
    expect(wonLocked.wonAcknowledged).toBe(false);
    expect(wonLocked.gameOver).toBe(true);
    const ackLocked = continueAfterWin(wonLocked);
    expect(ackLocked.wonAcknowledged).toBe(true);
    expect(ackLocked.gameOver).toBe(true);
    const undoLocked = undo(ackLocked);
    expect(undoLocked.gameOver).toBe(false);
    expect(undoLocked.won).toBe(false);
    expect(undoLocked.wonAcknowledged).toBe(true);

    const near4096 = stateFromValues(
      [2048, 2048, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      { won: true, wonAcknowledged: true },
    );
    const got4096 = move(near4096, 'left', rng);
    expect(got4096.board[0]?.value).toBe(4096);
  });

  it('caps undo history at MAX_UNDO with exact FIFO eviction', () => {
    const rng = createRng(42);
    let cur = createInitialState(rng);
    const expectedSnapshots: { board: number[]; score: number }[] = [];
    const dirs = ['left', 'down', 'right', 'up'] as const;
    const targetMoves = MAX_UNDO + 2;

    let attempts = 0;
    while (expectedSnapshots.length < targetMoves && attempts < 120) {
      const dir = dirs[attempts % 4] ?? 'left';
      const next = move(cur, dir, rng);
      attempts += 1;
      if (next !== cur) {
        expectedSnapshots.push({
          board: cur.board.map((t) => t?.value ?? 0),
          score: cur.score,
        });
        cur = next;
      }
    }
    expect(expectedSnapshots).toHaveLength(targetMoves);
    expect(cur.history).toHaveLength(MAX_UNDO);

    const retained = expectedSnapshots.slice(-MAX_UNDO);
    for (let i = retained.length - 1; i >= 0; i -= 1) {
      cur = undo(cur);
      expect(cur.board.map((t) => t?.value ?? 0)).toEqual(retained[i]?.board);
      expect(cur.score).toBe(retained[i]?.score);
    }
    expect(cur.history).toHaveLength(0);
    expect(undo(cur)).toBe(cur);
  });

  it('round-trips valid states (boundaries, won/unack, locked) and rejects corrupt payloads', () => {
    const original = stateFromValues(
      [2048, 4, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      { score: 12340, wonAcknowledged: true },
    );
    const restored = deserializeState(serializeState(original));
    expect(restored).not.toBeNull();
    expect(restored?.score).toBe(12340);
    expect(restored?.won).toBe(true);
    expect(restored?.wonAcknowledged).toBe(true);
    expect(restored?.history).toEqual([]);
    expect(restored?.board.map((t) => t?.value ?? 0)).toEqual(
      original.board.map((t) => t?.value ?? 0),
    );
    if (restored) {
      assertBoardCoords(restored);
    }

    // Non-winning restore sets won: false; unacknowledged 2048 keeps won: true, wonAcknowledged: false
    const nonWin = deserializeState(
      serializeState(
        stateFromValues([2, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      ),
    );
    expect(nonWin?.won).toBe(false);
    const unackWin = deserializeState(
      serializeState(
        stateFromValues([2048, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], {
          wonAcknowledged: false,
        }),
      ),
    );
    expect(unackWin?.won).toBe(true);
    expect(unackWin?.wonAcknowledged).toBe(false);

    // Exact upper boundaries accepted
    const maxValid = deserializeState(
      JSON.stringify({
        version: 1,
        cells: [2 ** 17, 2, ...new Array<number>(14).fill(0)],
        score: 1_000_000_000,
        wonAcknowledged: true,
      }),
    );
    expect(maxValid?.score).toBe(1_000_000_000);
    expect(maxValid?.board[0]?.value).toBe(2 ** 17);

    const locked = stateFromValues(
      [2, 4, 8, 16, 32, 64, 128, 256, 2, 4, 8, 16, 32, 64, 128, 256],
      { score: 500 },
    );
    const lockedRestored = deserializeState(serializeState(locked));
    expect(lockedRestored?.gameOver).toBe(true);
    expect(lockedRestored?.nextId).toBe(17);

    const baseCells = [2, 4, ...new Array<number>(14).fill(0)];
    const invalidPayloads: readonly (string | null)[] = [
      null,
      '',
      'not json',
      'null',
      '123',
      '"abc"',
      '[]',
      JSON.stringify({
        version: 2,
        cells: baseCells,
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        cells: baseCells,
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: new Array<number>(16).fill(0),
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: [2, ...new Array<number>(15).fill(0)],
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: baseCells.slice(0, 15),
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: [...baseCells, 0],
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: [1, 2, ...new Array<number>(14).fill(0)],
        score: 0,
        wonAcknowledged: false,
      }),
      // Non-power-of-two integers inside [2, 2^17]
      JSON.stringify({
        version: 1,
        cells: [3, 2, ...new Array<number>(14).fill(0)],
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: [6, 2, ...new Array<number>(14).fill(0)],
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: [2049, 2, ...new Array<number>(14).fill(0)],
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: [-2, 2, ...new Array<number>(14).fill(0)],
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: [2.5, 2, ...new Array<number>(14).fill(0)],
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: ['2', 2, ...new Array<number>(14).fill(0)],
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: [2 ** 18, 2, ...new Array<number>(14).fill(0)],
        score: 0,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: baseCells,
        score: -5,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: baseCells,
        score: 1.5,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: baseCells,
        score: 1_000_000_001,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: baseCells,
        score: Number.MAX_SAFE_INTEGER,
        wonAcknowledged: false,
      }),
      JSON.stringify({
        version: 1,
        cells: baseCells,
        score: 0,
        wonAcknowledged: 'no',
      }),
    ];
    for (const payload of invalidPayloads) {
      expect(deserializeState(payload)).toBeNull();
    }
  });
});
