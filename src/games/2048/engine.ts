import type { SeededRng } from '../../lib/rng.ts';
import {
  CELL_COUNT,
  GRID_SIZE,
  MAX_UNDO,
  WIN_VALUE,
  type Direction,
  type Game2048Snapshot,
  type Game2048State,
  type Tile,
} from './types.ts';

// Theoretical max tile on a 4x4 grid is 2^17 (131,072); leave wide headroom while preventing overflow.
const MAX_TILE_VALUE = 2 ** 17;
const MAX_PERSISTED_SCORE = 1_000_000_000;

function emptyBoard(): (Tile | null)[] {
  return new Array<Tile | null>(CELL_COUNT).fill(null);
}

function hasWon(board: readonly (Tile | null)[]): boolean {
  return board.some((tile) => tile !== null && tile.value >= WIN_VALUE);
}

function spawnTile(
  board: (Tile | null)[],
  nextId: number,
  rng: SeededRng,
): { board: (Tile | null)[]; nextId: number } {
  const empty: number[] = [];
  for (let i = 0; i < CELL_COUNT; i += 1) {
    if (board[i] === null) {
      empty.push(i);
    }
  }
  if (empty.length === 0) {
    return { board, nextId };
  }
  const chosen = empty[rng.nextInt(empty.length)];
  if (chosen === undefined) {
    return { board, nextId };
  }
  const value = rng.nextInt(10) === 0 ? 4 : 2;
  board[chosen] = { id: nextId, value, isNew: true };
  return { board, nextId: nextId + 1 };
}

export function canMove(board: readonly (Tile | null)[]): boolean {
  for (let i = 0; i < CELL_COUNT; i += 1) {
    const tile = board[i];
    if (!tile) return true;
    if (i % GRID_SIZE < GRID_SIZE - 1 && board[i + 1]?.value === tile.value) {
      return true;
    }
    if (
      i + GRID_SIZE < CELL_COUNT &&
      board[i + GRID_SIZE]?.value === tile.value
    ) {
      return true;
    }
  }
  return false;
}

export function createInitialState(rng: SeededRng): Game2048State {
  let step = spawnTile(emptyBoard(), 1, rng);
  step = spawnTile(step.board, step.nextId, rng);
  return {
    board: step.board,
    score: 0,
    won: false,
    wonAcknowledged: false,
    nextId: step.nextId,
    gameOver: false,
    history: [],
  };
}

function lineSpec(
  line: number,
  direction: Direction,
): readonly [start: number, step: number] {
  if (direction === 'left') return [line * GRID_SIZE, 1];
  if (direction === 'right') return [line * GRID_SIZE + GRID_SIZE - 1, -1];
  if (direction === 'up') return [line, GRID_SIZE];
  return [(GRID_SIZE - 1) * GRID_SIZE + line, -GRID_SIZE];
}

export function move(
  state: Game2048State,
  direction: Direction,
  rng: SeededRng,
): Game2048State {
  if (state.gameOver || (state.won && !state.wonAcknowledged)) {
    return state;
  }

  const nextBoard = emptyBoard();
  let nextId = state.nextId;
  let scoreGain = 0;

  for (let line = 0; line < GRID_SIZE; line += 1) {
    const [start, step] = lineSpec(line, direction);
    const items: Tile[] = [];
    for (let i = 0; i < GRID_SIZE; i += 1) {
      const tile = state.board[start + i * step];
      if (tile) {
        items.push(tile);
      }
    }

    let writeIdx = 0;
    let readIdx = 0;
    while (readIdx < items.length) {
      const first = items[readIdx];
      const second = items[readIdx + 1];
      if (!first) break;
      const dest = start + writeIdx * step;

      if (second && second.value === first.value) {
        const mergedValue = first.value * 2;
        scoreGain += mergedValue;
        nextBoard[dest] = { id: nextId, value: mergedValue, merged: true };
        nextId += 1;
        readIdx += 2;
      } else {
        nextBoard[dest] = { id: first.id, value: first.value };
        readIdx += 1;
      }
      writeIdx += 1;
    }
  }

  if (!nextBoard.some((tile, i) => tile?.id !== state.board[i]?.id)) {
    return state;
  }

  const snapshot: Game2048Snapshot = {
    board: state.board.map((tile) =>
      tile ? { id: tile.id, value: tile.value } : null,
    ),
    score: state.score,
  };
  const history = [...state.history, snapshot].slice(-MAX_UNDO);

  const spawned = spawnTile(nextBoard, nextId, rng);
  return {
    board: spawned.board,
    score: Number.isSafeInteger(state.score + scoreGain)
      ? state.score + scoreGain
      : state.score,
    won: hasWon(spawned.board),
    wonAcknowledged: state.wonAcknowledged,
    nextId: spawned.nextId,
    gameOver: !canMove(spawned.board),
    history,
  };
}

export function undo(state: Game2048State): Game2048State {
  const previous = state.history[state.history.length - 1];
  if (!previous) {
    return state;
  }
  return {
    board: previous.board,
    score: previous.score,
    won: hasWon(previous.board),
    wonAcknowledged: state.wonAcknowledged,
    nextId: state.nextId,
    gameOver: !canMove(previous.board),
    history: state.history.slice(0, -1),
  };
}

export function continueAfterWin(state: Game2048State): Game2048State {
  if (!state.won || state.wonAcknowledged) {
    return state;
  }
  return {
    ...state,
    wonAcknowledged: true,
  };
}

function isValidTileValue(value: number): boolean {
  if (!Number.isSafeInteger(value) || value < 2 || value > MAX_TILE_VALUE) {
    return false;
  }
  let cur = value;
  while (cur % 2 === 0) {
    cur /= 2;
  }
  return cur === 1;
}

export function serializeState(state: Game2048State): string {
  return JSON.stringify({
    version: 1,
    cells: state.board.map((tile) => (tile ? tile.value : 0)),
    score: state.score,
    wonAcknowledged: state.wonAcknowledged,
  });
}

export function deserializeState(raw: string | null): Game2048State | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    if (
      obj['version'] !== 1 ||
      typeof obj['score'] !== 'number' ||
      !Number.isSafeInteger(obj['score']) ||
      obj['score'] < 0 ||
      obj['score'] > MAX_PERSISTED_SCORE ||
      typeof obj['wonAcknowledged'] !== 'boolean' ||
      !Array.isArray(obj['cells']) ||
      obj['cells'].length !== CELL_COUNT
    ) {
      return null;
    }

    const board = emptyBoard();
    let nextId = 1;
    let tileCount = 0;
    for (let i = 0; i < CELL_COUNT; i += 1) {
      const value: unknown = obj['cells'][i];
      if (value === 0) {
        continue;
      }
      if (typeof value !== 'number' || !isValidTileValue(value)) {
        return null;
      }
      board[i] = { id: nextId, value };
      nextId += 1;
      tileCount += 1;
    }

    if (tileCount < 2) {
      return null;
    }

    return {
      board,
      score: obj['score'],
      won: hasWon(board),
      wonAcknowledged: obj['wonAcknowledged'],
      nextId,
      gameOver: !canMove(board),
      history: [],
    };
  } catch {
    return null;
  }
}
