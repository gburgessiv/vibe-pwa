import { game2048 } from './2048/index.ts';
import { blockFitGame } from './block-fit/index.ts';
import { brickShuffleGame } from './brick-shuffle/index.ts';
import { minesweeperGame } from './minesweeper/index.ts';
import { snakeGame } from './snake';
import type { GameModule } from './types';

export const GAMES: readonly GameModule[] = [
  snakeGame,
  brickShuffleGame,
  blockFitGame,
  game2048,
  minesweeperGame,
];

export function getGameById(id: string): GameModule | undefined {
  return GAMES.find((game) => game.id === id);
}
