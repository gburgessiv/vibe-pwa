import { describe, expect, it } from 'vitest';
import { createStore, type KeyValueStorage } from './storage';

function createMemoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

function createThrowingStorage(): KeyValueStorage {
  return {
    getItem: () => {
      throw new Error('storage disabled');
    },
    setItem: () => {
      throw new Error('quota exceeded');
    },
  };
}

describe('createStore', () => {
  it('defaults high scores to 0 and sound to enabled', () => {
    const store = createStore(createMemoryStorage());
    expect(store.getHighScore('snake')).toBe(0);
    expect(store.isSoundEnabled()).toBe(true);
  });

  it('persists new high scores and isolates scores per game', () => {
    const raw = createMemoryStorage();
    const store = createStore(raw);
    expect(store.setHighScore('snake', 12)).toBe(true);
    expect(store.getHighScore('snake')).toBe(12);
    expect(store.getHighScore('blocks')).toBe(0);

    expect(store.setHighScore('snake', 25)).toBe(true);
    expect(store.getHighScore('snake')).toBe(25);
    expect(raw.getItem('vibe-arcade:high-score:snake')).toBe('25');
  });

  it('accepts MAX_SAFE_INTEGER and rejects larger integers', () => {
    const raw = createMemoryStorage();
    const store = createStore(raw);
    expect(store.setHighScore('snake', Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(store.getHighScore('snake')).toBe(Number.MAX_SAFE_INTEGER);
    expect(store.setHighScore('snake', Number.MAX_SAFE_INTEGER + 1)).toBe(
      false,
    );
  });

  it('ignores equal, lower, zero, negative, fractional, and non-finite scores', () => {
    const store = createStore(createMemoryStorage());
    expect(store.setHighScore('snake', 10)).toBe(true);

    for (const invalid of [
      10,
      5,
      0,
      -3,
      12.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(store.setHighScore('snake', invalid)).toBe(false);
    }

    expect(store.getHighScore('snake')).toBe(10);
  });

  it('recovers gracefully from corrupt stored high score values and allows overwriting them', () => {
    const raw = createMemoryStorage();
    const badValues = [
      'not-a-number',
      '-42',
      '12.3',
      '99999999999999999999',
      '',
      ' 10 ',
      '1e3',
      '0x10',
    ];
    badValues.forEach((value, index) => {
      raw.setItem(`vibe-arcade:high-score:bad-${index}`, value);
    });

    const store = createStore(raw);
    badValues.forEach((_value, index) => {
      expect(store.getHighScore(`bad-${index}`)).toBe(0);
    });

    expect(store.setHighScore('bad-0', 5)).toBe(true);
    expect(store.getHighScore('bad-0')).toBe(5);
    expect(raw.getItem('vibe-arcade:high-score:bad-0')).toBe('5');
  });

  it('persists sound preference toggles and treats unexpected values as enabled', () => {
    const raw = createMemoryStorage();
    const store = createStore(raw);

    store.setSoundEnabled(false);
    expect(store.isSoundEnabled()).toBe(false);
    expect(raw.getItem('vibe-arcade:sound-enabled')).toBe('0');

    store.setSoundEnabled(true);
    expect(store.isSoundEnabled()).toBe(true);
    expect(raw.getItem('vibe-arcade:sound-enabled')).toBe('1');

    raw.setItem('vibe-arcade:sound-enabled', 'false');
    expect(createStore(raw).isSoundEnabled()).toBe(false);

    for (const rawValue of ['', '1', 'yes']) {
      raw.setItem('vibe-arcade:sound-enabled', rawValue);
      expect(createStore(raw).isSoundEnabled()).toBe(true);
    }
  });

  it('keeps working in memory when storage throws, fails writes, or is unavailable', () => {
    const throwing = createStore(createThrowingStorage());
    expect(throwing.getHighScore('snake')).toBe(0);
    expect(throwing.setHighScore('snake', 7)).toBe(true);
    expect(throwing.getHighScore('snake')).toBe(7);
    expect(throwing.isSoundEnabled()).toBe(true);
    throwing.setSoundEnabled(false);
    expect(throwing.isSoundEnabled()).toBe(false);

    const writeFailing = createStore({
      getItem: (key) => (key.endsWith(':snake') ? '5' : null),
      setItem: () => {
        throw new Error('quota exceeded');
      },
    });
    expect(writeFailing.setHighScore('snake', 4)).toBe(false);
    expect(writeFailing.setHighScore('snake', 8)).toBe(true);
    expect(writeFailing.getHighScore('snake')).toBe(8);

    const missing = createStore(undefined);
    expect(missing.getHighScore('snake')).toBe(0);
    expect(missing.setHighScore('snake', 7)).toBe(true);
    expect(missing.getHighScore('snake')).toBe(7);
    expect(missing.isSoundEnabled()).toBe(true);
    missing.setSoundEnabled(false);
    expect(missing.isSoundEnabled()).toBe(false);
  });

  it('handles throwing globalThis.localStorage getter when using default storage', () => {
    const original = Object.getOwnPropertyDescriptor(
      globalThis,
      'localStorage',
    );
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError');
      },
    });
    try {
      const store = createStore();
      expect(store.getHighScore('snake')).toBe(0);
      expect(store.isSoundEnabled()).toBe(true);
    } finally {
      if (original) {
        Object.defineProperty(globalThis, 'localStorage', original);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });

  it('persists isolated game data, preserves empty strings, and falls back to session memory', () => {
    const raw = createMemoryStorage();
    const store = createStore(raw);

    expect(store.getGameData('brick-shuffle', 'progress')).toBeNull();
    store.setGameData('brick-shuffle', 'progress', '{"a":3}');
    store.setGameData('brick-shuffle', 'progress', '{"a":2}');
    store.setGameData('brick-shuffle', 'cursor', '');
    store.setGameData('snake', 'progress', 'other');

    // Verify reads across a fresh store instance backed by the same storage.
    const reloaded = createStore(raw);
    expect(reloaded.getGameData('brick-shuffle', 'progress')).toBe('{"a":2}');
    expect(reloaded.getGameData('brick-shuffle', 'cursor')).toBe('');
    expect(reloaded.getGameData('snake', 'progress')).toBe('other');
    expect(raw.getItem('vibe-arcade:data:brick-shuffle:progress')).toBe(
      '{"a":2}',
    );

    const writeFailing = createStore({
      getItem: (key) => (key.endsWith(':progress') ? 'v1' : null),
      setItem: () => {
        throw new Error('quota exceeded');
      },
    });
    expect(writeFailing.getGameData('brick-shuffle', 'progress')).toBe('v1');
    writeFailing.setGameData('brick-shuffle', 'progress', 'v2');
    expect(writeFailing.getGameData('brick-shuffle', 'progress')).toBe('v2');

    const throwing = createStore(createThrowingStorage());
    expect(throwing.getGameData('brick-shuffle', 'progress')).toBeNull();
    throwing.setGameData('brick-shuffle', 'progress', '{"b":5}');
    expect(throwing.getGameData('brick-shuffle', 'progress')).toBe('{"b":5}');

    const missing = createStore(undefined);
    expect(missing.getGameData('brick-shuffle', 'progress')).toBeNull();
    missing.setGameData('brick-shuffle', 'progress', '');
    expect(missing.getGameData('brick-shuffle', 'progress')).toBe('');
  });
});
