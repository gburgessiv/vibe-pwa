import { describe, expect, it } from 'vitest';
import { formatRoute, parseHash } from './router';

describe('router', () => {
  it('parses hub routes for empty, root, wrong-case, and unknown hashes', () => {
    for (const hash of [
      '',
      '#',
      '#/',
      '#/unknown',
      '#/play/',
      '#/play///',
      '#/play',
      '#/PLAY/snake',
      '#/play/snake/extra',
      '#/play/%E0%A4%A',
    ]) {
      expect(parseHash(hash)).toEqual({ kind: 'hub' });
    }
  });

  it('parses game routes including trailing slashes, trimmed whitespace, and encoded ids', () => {
    expect(parseHash('#/play/snake')).toEqual({
      kind: 'game',
      gameId: 'snake',
    });
    expect(parseHash('#/play/snake/')).toEqual({
      kind: 'game',
      gameId: 'snake',
    });
    expect(parseHash('#/play/snake///')).toEqual({
      kind: 'game',
      gameId: 'snake',
    });
    expect(parseHash('#/play/%20snake%20')).toEqual({
      kind: 'game',
      gameId: 'snake',
    });
    expect(parseHash('#/play/block%20slide')).toEqual({
      kind: 'game',
      gameId: 'block slide',
    });
    expect(parseHash('#/play/a+b')).toEqual({
      kind: 'game',
      gameId: 'a+b',
    });
  });

  it('ignores whitespace-only decoded game ids', () => {
    expect(parseHash('#/play/%20%20')).toEqual({ kind: 'hub' });
  });

  it('formats routes and round-trips special characters cleanly', () => {
    expect(formatRoute({ kind: 'hub' })).toBe('#/');
    expect(formatRoute({ kind: 'game', gameId: 'snake' })).toBe('#/play/snake');

    for (const gameId of ['block slide', 'a/b', 'a+b']) {
      const encoded = formatRoute({ kind: 'game', gameId });
      expect(parseHash(encoded)).toEqual({ kind: 'game', gameId });
    }
    expect(formatRoute({ kind: 'game', gameId: 'a/b' })).toBe('#/play/a%2Fb');
    expect(formatRoute({ kind: 'game', gameId: 'a+b' })).toBe('#/play/a%2Bb');
  });
});
