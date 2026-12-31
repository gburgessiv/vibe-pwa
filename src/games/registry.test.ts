import { describe, expect, it } from 'vitest';
import { formatRoute, parseHash } from '../app/router';
import { GAMES, getGameById } from './registry';

describe('game registry', () => {
  it('registers unique, well-formed game modules', () => {
    expect(GAMES.length).toBeGreaterThan(0);
    const ids = GAMES.map((game) => game.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const game of GAMES) {
      expect(game.id.trim().length).toBeGreaterThan(0);
      expect(game.title.trim().length).toBeGreaterThan(0);
      expect(game.tagline.trim().length).toBeGreaterThan(0);
      if (game.scoreLabel !== undefined) {
        expect(game.scoreLabel.trim().length).toBeGreaterThan(0);
      }
      expect(game.accentColor.trim().length).toBeGreaterThan(0);
      expect(game.controlsSummary.mobile.trim().length).toBeGreaterThan(0);
      expect(game.controlsSummary.desktop.trim().length).toBeGreaterThan(0);
      expect(typeof game.createPreview).toBe('function');
      expect(typeof game.mount).toBe('function');
    }
  });

  it('finds every registered game and returns undefined for unknown or prototype keys', () => {
    for (const game of GAMES) {
      expect(getGameById(game.id)).toBe(game);
    }
    for (const missing of ['', 'unknown', 'SNAKE', 'toString', 'constructor']) {
      expect(getGameById(missing)).toBeUndefined();
    }
  });

  it('round-trips every registered game id through hash routing', () => {
    for (const game of GAMES) {
      const route = parseHash(formatRoute({ kind: 'game', gameId: game.id }));
      expect(route).toEqual({ kind: 'game', gameId: game.id });
    }
  });
});
