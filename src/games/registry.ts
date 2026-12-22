import { blockFitGame } from './block-fit/index.ts';
import { brickShuffleGame } from './brick-shuffle/index.ts';
import { snakeGame } from './snake';
import type { GameModule } from './types';

export const GAMES: readonly GameModule[] = [
  snakeGame,
  brickShuffleGame,
  blockFitGame,
];

export function getGameById(id: string): GameModule | undefined {
  return GAMES.find((game) => game.id === id);
}
