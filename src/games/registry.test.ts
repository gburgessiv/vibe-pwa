import { describe, expect, it } from 'vitest';
import { GAMES, getGameById } from './registry';
import { snakeGame } from './snake';

describe('game registry', () => {
  it('registers unique, well-formed game modules', () => {
    expect(GAMES.length).toBeGreaterThan(0);
    const ids = GAMES.map((game) => game.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const game of GAMES) {
      expect(game.id.trim().length).toBeGreaterThan(0);
      expect(game.title.trim().length).toBeGreaterThan(0);
      expect(game.tagline.trim().length).toBeGreaterThan(0);
      expect(game.accentColor.trim().length).toBeGreaterThan(0);
      expect(game.controlsSummary.mobile.trim().length).toBeGreaterThan(0);
      expect(game.controlsSummary.desktop.trim().length).toBeGreaterThan(0);
      expect(typeof game.createPreview).toBe('function');
      expect(typeof game.mount).toBe('function');
    }
  });

  it('finds registered games and returns undefined for unknown or prototype keys', () => {
    expect(getGameById('snake')).toBe(snakeGame);
    for (const missing of [
      '',
      'unknown',
      'SNAKE',
      'toString',
      'constructor',
    ]) {
      expect(getGameById(missing)).toBeUndefined();
    }
  });
});
