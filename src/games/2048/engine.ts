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

function cellIndex(row: number, col: number): number {
  return row * GRID_SIZE + col;
}

function emptyBoard(): (Tile | null)[] {
  return new Array<Tile | null>(CELL_COUNT).fill(null);
}

function stripTileFlags(tile: Tile): Tile {
  return { id: tile.id, value: tile.value, row: tile.row, col: tile.col };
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
  const row = Math.floor(chosen / GRID_SIZE);
  const col = chosen % GRID_SIZE;
  const value = rng.nextInt(10) === 0 ? 4 : 2;
  board[chosen] = { id: nextId, value, row, col, isNew: true };
  return { board, nextId: nextId + 1 };
}

export function canMove(board: readonly (Tile | null)[]): boolean {
  for (let r = 0; r < GRID_SIZE; r += 1) {
    for (let c = 0; c < GRID_SIZE; c += 1) {
      const tile = board[cellIndex(r, c)];
      if (!tile) {
        return true;
      }
      if (c + 1 < GRID_SIZE) {
        const right = board[cellIndex(r, c + 1)];
        if (right && right.value === tile.value) return true;
      }
      if (r + 1 < GRID_SIZE) {
        const down = board[cellIndex(r + 1, c)];
        if (down && down.value === tile.value) return true;
      }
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

function lineCoords(
  lineIndex: number,
  direction: Direction,
): readonly (readonly [number, number])[] {
  const coords: [number, number][] = [];
  for (let i = 0; i < GRID_SIZE; i += 1) {
    if (direction === 'left') {
      coords.push([lineIndex, i]);
    } else if (direction === 'right') {
      coords.push([lineIndex, GRID_SIZE - 1 - i]);
    } else if (direction === 'up') {
      coords.push([i, lineIndex]);
    } else {
      coords.push([GRID_SIZE - 1 - i, lineIndex]);
    }
  }
  return coords;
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
  let changed = false;
  let reachedWin = state.won;

  for (let line = 0; line < GRID_SIZE; line += 1) {
    const coords = lineCoords(line, direction);
    const items: Tile[] = [];
    for (const [r, c] of coords) {
      const tile = state.board[cellIndex(r, c)];
      if (tile) {
        items.push(tile);
      }
    }

    let writeIdx = 0;
    let readIdx = 0;
    while (readIdx < items.length) {
      const first = items[readIdx];
      const second = items[readIdx + 1];
      const target = coords[writeIdx];
      if (!first || !target) break;
      const [toRow, toCol] = target;

      if (second && second.value === first.value) {
        const mergedValue = first.value * 2;
        scoreGain += mergedValue;
        if (mergedValue >= WIN_VALUE) {
          reachedWin = true;
        }
        nextBoard[cellIndex(toRow, toCol)] = {
          id: nextId,
          value: mergedValue,
          row: toRow,
          col: toCol,
          merged: true,
        };
        nextId += 1;
        changed = true;
        readIdx += 2;
      } else {
        if (first.row !== toRow || first.col !== toCol) {
          changed = true;
        }
        nextBoard[cellIndex(toRow, toCol)] = {
          id: first.id,
          value: first.value,
          row: toRow,
          col: toCol,
        };
        readIdx += 1;
      }
      writeIdx += 1;
    }
  }

  if (!changed) {
    return state;
  }

  const snapshot: Game2048Snapshot = {
    board: state.board.map((tile) => (tile ? stripTileFlags(tile) : null)),
    score: state.score,
    won: state.won,
    wonAcknowledged: state.wonAcknowledged,
  };
  const history = [...state.history, snapshot].slice(-MAX_UNDO);

  const spawned = spawnTile(nextBoard, nextId, rng);
  return {
    board: spawned.board,
    score: Number.isSafeInteger(state.score + scoreGain)
      ? state.score + scoreGain
      : state.score,
    won: reachedWin,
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
    won: previous.won,
    wonAcknowledged: state.wonAcknowledged || previous.wonAcknowledged,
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
    let won = false;
    for (let i = 0; i < CELL_COUNT; i += 1) {
      const value: unknown = obj['cells'][i];
      if (value === 0) {
        continue;
      }
      if (typeof value !== 'number' || !isValidTileValue(value)) {
        return null;
      }
      const row = Math.floor(i / GRID_SIZE);
      const col = i % GRID_SIZE;
      board[i] = { id: nextId, value, row, col };
      nextId += 1;
      tileCount += 1;
      if (value >= WIN_VALUE) {
        won = true;
      }
    }

    if (tileCount < 2) {
      return null;
    }

    return {
      board,
      score: obj['score'],
      won,
      wonAcknowledged: obj['wonAcknowledged'],
      nextId,
      gameOver: !canMove(board),
      history: [],
    };
  } catch {
    return null;
  }
}
