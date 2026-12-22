import { snakeGame } from './snake';
import type { GameModule } from './types';

export const GAMES: readonly GameModule[] = [snakeGame];

export function getGameById(id: string): GameModule | undefined {
  return GAMES.find((game) => game.id === id);
}
