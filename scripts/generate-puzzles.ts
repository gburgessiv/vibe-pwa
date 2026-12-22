import {
  existsSync,
  mkdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { generatePuzzlePack } from '../src/games/brick-shuffle/generator.ts';
import type { Difficulty } from '../src/games/brick-shuffle/types.ts';

export type ParsedGeneratorCli =
  | { readonly help: true }
  | {
      readonly help: false;
      readonly difficulty: Difficulty;
      readonly seed: number;
      readonly count: number;
      readonly out?: string;
    };

const USAGE = `Usage: node scripts/generate-puzzles.ts --difficulty=<easy|medium|hard> [options]

Options:
  --difficulty   Required difficulty tier: easy, medium, or hard
  --seed         Initial uint32 seed (default: 1)
  --count        Number of unique puzzles to generate (default: 100)
  --out          Output JSON filepath (prints JSON to stdout if omitted)
  --help         Show this help text
`;

function isDifficulty(value: string): value is Difficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

function parseIntFlag(
  raw: string,
  name: string,
  min: number,
  max: number,
): number {
  if (!/^\d+$/.test(raw)) {
    throw new Error(`Invalid --${name}: expected integer, got "${raw}"`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(
      `Invalid --${name}: must be within [${min}, ${max}], got "${raw}"`,
    );
  }
  return value;
}

export function parseGeneratorArgs(
  argv: readonly string[],
): ParsedGeneratorCli {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    options: {
      difficulty: { type: 'string' },
      seed: { type: 'string' },
      count: { type: 'string' },
      out: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });

  if (values.help) {
    return { help: true };
  }

  if (!values.difficulty || !isDifficulty(values.difficulty)) {
    throw new Error(
      'Missing or invalid --difficulty (expected easy, medium, or hard)',
    );
  }

  const seed =
    values.seed !== undefined
      ? parseIntFlag(values.seed, 'seed', 0, 0xffff_ffff)
      : 1;
  const count =
    values.count !== undefined
      ? parseIntFlag(values.count, 'count', 1, Number.MAX_SAFE_INTEGER)
      : 100;

  if (values.out !== undefined && values.out.trim().length === 0) {
    throw new Error('Invalid --out: filepath must not be empty');
  }

  return {
    help: false,
    difficulty: values.difficulty,
    seed,
    count,
    ...(values.out !== undefined ? { out: values.out } : {}),
  };
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  const currentFile = fileURLToPath(import.meta.url);
  try {
    return realpathSync(entry) === realpathSync(currentFile);
  } catch {
    return resolve(entry) === currentFile;
  }
}

function main(): void {
  const parsed = parseGeneratorArgs(process.argv.slice(2));
  if (parsed.help) {
    process.stdout.write(USAGE);
    return;
  }

  const targetPath = parsed.out !== undefined ? resolve(parsed.out) : undefined;
  if (
    targetPath &&
    existsSync(targetPath) &&
    statSync(targetPath).isDirectory()
  ) {
    throw new Error(`Invalid --out: "${parsed.out}" is a directory`);
  }

  const startedAt = Date.now();
  const pack = generatePuzzlePack({
    difficulty: parsed.difficulty,
    seed: parsed.seed,
    count: parsed.count,
  });
  const json = `${JSON.stringify(pack, null, 2)}\n`;

  if (targetPath) {
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, json, 'utf8');
    const elapsedMs = Date.now() - startedAt;
    process.stderr.write(
      `Wrote ${pack.puzzles.length} ${pack.difficulty} puzzles to ${parsed.out} (seed=${pack.seed}, nextSeed=${pack.nextSeed}, ${elapsedMs}ms)\n`,
    );
  } else {
    process.stdout.write(json);
  }
}

if (isDirectExecution()) {
  try {
    main();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
}
