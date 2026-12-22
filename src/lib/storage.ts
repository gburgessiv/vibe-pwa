export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AppStore {
  getHighScore(gameId: string): number;
  setHighScore(gameId: string, score: number): boolean;
  getGameData(gameId: string, key: string): string | null;
  setGameData(gameId: string, key: string, value: string): void;
  isSoundEnabled(): boolean;
  setSoundEnabled(enabled: boolean): void;
}

const HIGH_SCORE_PREFIX = 'vibe-arcade:high-score:';
const GAME_DATA_PREFIX = 'vibe-arcade:data:';
const SOUND_KEY = 'vibe-arcade:sound-enabled';

function resolveDefaultStorage(): KeyValueStorage | undefined {
  try {
    return typeof globalThis.localStorage !== 'undefined'
      ? globalThis.localStorage
      : undefined;
  } catch {
    return undefined;
  }
}

function parseNonNegativeInt(raw: string | null): number {
  if (raw === null || !/^\d+$/.test(raw)) {
    return 0;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : 0;
}

export function createStore(
  storage: KeyValueStorage | undefined = resolveDefaultStorage(),
): AppStore {
  // Keep in-memory overrides so muting, high scores, and game data still work
  // within a session when storage is unavailable, blocked, or over quota.
  const sessionHighScores = new Map<string, number>();
  const sessionGameData = new Map<string, string>();
  let sessionSoundEnabled: boolean | undefined;

  const highScoreKey = (gameId: string): string =>
    `${HIGH_SCORE_PREFIX}${gameId}`;
  const gameDataKey = (gameId: string, key: string): string =>
    `${GAME_DATA_PREFIX}${gameId}:${key}`;

  const safeGet = (key: string): string | null => {
    if (!storage) {
      return null;
    }
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  };

  const safeSet = (key: string, value: string): void => {
    if (!storage) {
      return;
    }
    try {
      storage.setItem(key, value);
    } catch {
      // Ignore storage write errors; session state remains updated.
    }
  };

  const getHighScore = (gameId: string): number => {
    const persisted = parseNonNegativeInt(safeGet(highScoreKey(gameId)));
    const cached = sessionHighScores.get(gameId) ?? 0;
    return Math.max(persisted, cached);
  };

  const setHighScore = (gameId: string, score: number): boolean => {
    if (!Number.isSafeInteger(score) || score <= 0) {
      return false;
    }
    const currentBest = getHighScore(gameId);
    if (score <= currentBest) {
      return false;
    }
    sessionHighScores.set(gameId, score);
    safeSet(highScoreKey(gameId), String(score));
    return true;
  };

  const getGameData = (gameId: string, key: string): string | null => {
    const fullKey = gameDataKey(gameId, key);
    return sessionGameData.get(fullKey) ?? safeGet(fullKey);
  };

  const setGameData = (gameId: string, key: string, value: string): void => {
    const fullKey = gameDataKey(gameId, key);
    sessionGameData.set(fullKey, value);
    safeSet(fullKey, value);
  };

  const isSoundEnabled = (): boolean => {
    if (sessionSoundEnabled !== undefined) {
      return sessionSoundEnabled;
    }
    const raw = safeGet(SOUND_KEY);
    return raw !== '0' && raw !== 'false';
  };

  const setSoundEnabled = (enabled: boolean): void => {
    sessionSoundEnabled = enabled;
    safeSet(SOUND_KEY, enabled ? '1' : '0');
  };

  return {
    getHighScore,
    setHighScore,
    getGameData,
    setGameData,
    isSoundEnabled,
    setSoundEnabled,
  };
}
