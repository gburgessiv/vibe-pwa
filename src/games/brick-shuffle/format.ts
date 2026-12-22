import {
  BOARD_SIZE,
  EXIT_ROW,
  TARGET_LENGTH,
  type Block,
  type BlockLength,
  type BrickPuzzle,
  type Orientation,
} from './types.ts';

const KIND_CODES: Record<`${Orientation}${BlockLength}`, string> = {
  h2: 'h',
  h3: 'H',
  v2: 'v',
  v3: 'V',
};

const CODE_TO_KIND: ReadonlyMap<
  string,
  { orientation: Orientation; length: BlockLength }
> = new Map([
  ['h', { orientation: 'h', length: 2 }],
  ['H', { orientation: 'h', length: 3 }],
  ['v', { orientation: 'v', length: 2 }],
  ['V', { orientation: 'v', length: 3 }],
]);

const CELL_COUNT = BOARD_SIZE * BOARD_SIZE;

function cellIndex(x: number, y: number): number {
  return y * BOARD_SIZE + x;
}

function encodeBlock(block: Block): string {
  return (
    KIND_CODES[`${block.orientation}${block.length}`] +
    cellIndex(block.x, block.y).toString(36)
  );
}

function canonicalizeValidatedBlocks(
  blocks: readonly [Block, ...Block[]],
): [Block, ...Block[]] {
  const [target, ...rest] = blocks;
  rest.sort((a, b) => cellIndex(a.x, a.y) - cellIndex(b.x, b.y));
  return [target, ...rest];
}

function encodeValidatedBlocks(blocks: readonly [Block, ...Block[]]): string {
  let out = '';
  for (const block of blocks) {
    out += encodeBlock(block);
  }
  return out;
}

export function validateBlocks(
  blocks: readonly Block[],
): asserts blocks is readonly [Block, ...Block[]] {
  if (blocks.length === 0) {
    throw new Error('Puzzle must contain at least the target block');
  }

  const target = blocks[0];
  if (
    !target ||
    target.orientation !== 'h' ||
    target.length !== TARGET_LENGTH ||
    target.y !== EXIT_ROW
  ) {
    throw new Error(
      `Block 0 must be a horizontal length-${TARGET_LENGTH} brick on row ${EXIT_ROW}`,
    );
  }

  const occupied = new Uint8Array(CELL_COUNT);
  for (const [i, block] of blocks.entries()) {
    const orientation: string = block.orientation;
    const length: number = block.length;
    if (
      (orientation !== 'h' && orientation !== 'v') ||
      (length !== 2 && length !== 3)
    ) {
      throw new Error(`Block ${i} has invalid orientation or length`);
    }
    if (!Number.isInteger(block.x) || !Number.isInteger(block.y)) {
      throw new Error(`Block ${i} coordinates must be integers`);
    }
    const maxX =
      block.orientation === 'h' ? BOARD_SIZE - block.length : BOARD_SIZE - 1;
    const maxY =
      block.orientation === 'v' ? BOARD_SIZE - block.length : BOARD_SIZE - 1;
    if (block.x < 0 || block.x > maxX || block.y < 0 || block.y > maxY) {
      throw new Error(`Block ${i} is out of board bounds`);
    }

    for (let step = 0; step < block.length; step += 1) {
      const cx = block.orientation === 'h' ? block.x + step : block.x;
      const cy = block.orientation === 'v' ? block.y + step : block.y;
      const idx = cellIndex(cx, cy);
      if (occupied[idx] !== 0) {
        throw new Error(`Block ${i} overlaps another block at (${cx}, ${cy})`);
      }
      occupied[idx] = 1;
    }
  }
}

export function encodeBlocks(blocks: readonly Block[]): string {
  validateBlocks(blocks);
  return encodeValidatedBlocks(canonicalizeValidatedBlocks(blocks));
}

export function decodeBlocks(encoded: string): Block[] {
  if (encoded.length === 0 || encoded.length % 2 !== 0) {
    throw new Error(`Invalid encoded board length: ${encoded.length}`);
  }

  const blocks: Block[] = [];
  for (let i = 0; i < encoded.length; i += 2) {
    const kindChar = encoded[i];
    const posChar = encoded[i + 1];
    const kind = CODE_TO_KIND.get(kindChar ?? '');
    if (!kind) {
      throw new Error(
        `Invalid block kind code at offset ${i}: ${kindChar ?? ''}`,
      );
    }
    if (posChar === undefined || !/^[0-9a-z]$/.test(posChar)) {
      throw new Error(`Invalid cell code at offset ${i + 1}: ${posChar ?? ''}`);
    }
    const idx = Number.parseInt(posChar, 36);
    blocks.push({
      x: idx % BOARD_SIZE,
      y: Math.floor(idx / BOARD_SIZE),
      length: kind.length,
      orientation: kind.orientation,
    });
  }

  validateBlocks(blocks);
  return blocks;
}

export function encodePuzzleEntry(
  par: number,
  blocks: readonly Block[],
): string {
  if (!Number.isSafeInteger(par) || par <= 0) {
    throw new RangeError(`Puzzle par must be a positive integer, got ${par}`);
  }
  return `${par}:${encodeBlocks(blocks)}`;
}

export function decodePuzzleEntry(entry: string): BrickPuzzle {
  const match = /^([1-9]\d*):([hHvV0-9a-z]+)$/.exec(entry);
  if (!match) {
    throw new Error(`Invalid puzzle entry format: ${entry}`);
  }
  const parStr = match[1];
  const boardStr = match[2];
  if (!parStr || !boardStr) {
    throw new Error(`Invalid puzzle entry format: ${entry}`);
  }
  const par = Number(parStr);
  if (!Number.isSafeInteger(par)) {
    throw new Error(`Invalid puzzle par: ${parStr}`);
  }
  const decoded = decodeBlocks(boardStr);
  validateBlocks(decoded);
  const blocks = canonicalizeValidatedBlocks(decoded);
  return {
    par,
    blocks,
    encoded: encodeValidatedBlocks(blocks),
  };
}
