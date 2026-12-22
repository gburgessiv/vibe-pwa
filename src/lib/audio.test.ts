import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudioFeedback } from './audio';

interface FakeContextRecord {
  state: string;
  resumeCalls: number;
  oscillatorCount: number;
}

function installFakeAudio(options?: {
  initialState?: string;
  useWebkit?: boolean;
  resumeReturn?: () => unknown;
  throwOnCreateOscillator?: boolean;
  throwOnConstruct?: boolean;
}): FakeContextRecord[] {
  const created: FakeContextRecord[] = [];

  class FakeAudioContext {
    state = options?.initialState ?? 'running';
    currentTime = 1;
    destination = {};
    private record: FakeContextRecord;

    constructor() {
      if (options?.throwOnConstruct) {
        throw new Error('blocked');
      }
      this.record = {
        state: this.state,
        resumeCalls: 0,
        oscillatorCount: 0,
      };
      created.push(this.record);
    }

    resume(): unknown {
      this.record.resumeCalls += 1;
      if (options?.resumeReturn) {
        return options.resumeReturn();
      }
      return Promise.resolve();
    }

    createOscillator() {
      if (options?.throwOnCreateOscillator) {
        throw new Error('osc failed');
      }
      this.record.oscillatorCount += 1;
      return {
        type: 'sine',
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }

    createGain() {
      return {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
    }
  }

  const scope = globalThis as {
    AudioContext?: unknown;
    webkitAudioContext?: unknown;
  };
  if (options?.useWebkit) {
    scope.AudioContext = undefined;
    scope.webkitAudioContext = FakeAudioContext;
  } else {
    scope.AudioContext = FakeAudioContext;
    scope.webkitAudioContext = undefined;
  }

  return created;
}

const originalAudioContext = (globalThis as { AudioContext?: unknown })
  .AudioContext;
const originalWebkit = (globalThis as { webkitAudioContext?: unknown })
  .webkitAudioContext;
const originalNavigator = Object.getOwnPropertyDescriptor(
  globalThis,
  'navigator',
);

afterEach(() => {
  (globalThis as { AudioContext?: unknown }).AudioContext =
    originalAudioContext;
  (globalThis as { webkitAudioContext?: unknown }).webkitAudioContext =
    originalWebkit;
  if (originalNavigator) {
    Object.defineProperty(globalThis, 'navigator', originalNavigator);
  }
});

describe('createAudioFeedback', () => {
  it('safely no-ops when AudioContext and navigator.vibrate are absent', () => {
    (globalThis as { AudioContext?: unknown }).AudioContext = undefined;
    (globalThis as { webkitAudioContext?: unknown }).webkitAudioContext =
      undefined;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {},
    });

    const audio = createAudioFeedback(() => true);
    expect(() => {
      audio.playEat();
      audio.playTurn();
      audio.playGameOver();
      audio.playWin();
      audio.vibrate(20);
    }).not.toThrow();

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: undefined,
    });
    expect(() => {
      audio.vibrate(20);
    }).not.toThrow();
  });

  it('respects dynamic isEnabled gating and skips lazy initialization when muted', () => {
    const contexts = installFakeAudio();
    const vibrate = vi.fn();
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { vibrate },
    });

    let enabled = false;
    const audio = createAudioFeedback(() => enabled);
    audio.playEat();
    audio.vibrate(15);
    expect(contexts).toHaveLength(0);
    expect(vibrate).not.toHaveBeenCalled();

    enabled = true;
    audio.playEat();
    audio.playTurn();
    audio.vibrate([10, 20]);
    expect(contexts).toHaveLength(1);
    expect(contexts[0]?.oscillatorCount).toBe(2);
    expect(vibrate).toHaveBeenCalledWith([10, 20]);

    enabled = false;
    audio.playGameOver();
    audio.vibrate(50);
    expect(contexts[0]?.oscillatorCount).toBe(2);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('falls back to webkitAudioContext and schedules multi-tone cues', () => {
    const contexts = installFakeAudio({ useWebkit: true });
    const audio = createAudioFeedback(() => true);
    audio.playGameOver();
    audio.playWin();
    expect(contexts).toHaveLength(1);
    expect(contexts[0]?.oscillatorCount).toBe(5);
  });

  it('resumes suspended/interrupted contexts without queueing tones or rejecting', () => {
    const suspended = installFakeAudio({
      initialState: 'suspended',
      resumeReturn: () => Promise.reject(new Error('autoplay blocked')),
    });
    const audioA = createAudioFeedback(() => true);
    expect(() => {
      audioA.playEat();
    }).not.toThrow();
    expect(suspended[0]?.resumeCalls).toBe(1);
    expect(suspended[0]?.oscillatorCount).toBe(0);

    const interrupted = installFakeAudio({
      initialState: 'interrupted',
      resumeReturn: () => undefined,
    });
    const audioB = createAudioFeedback(() => true);
    expect(() => {
      audioB.playEat();
    }).not.toThrow();
    expect(interrupted[0]?.resumeCalls).toBe(1);
    expect(interrupted[0]?.oscillatorCount).toBe(0);
  });

  it('recreates closed AudioContext and swallows runtime errors', () => {
    const closed = installFakeAudio({ initialState: 'closed' });
    const audio = createAudioFeedback(() => true);
    audio.playEat();
    audio.playEat();
    expect(closed).toHaveLength(2);

    installFakeAudio({ throwOnConstruct: true });
    expect(() => {
      createAudioFeedback(() => true).playEat();
    }).not.toThrow();

    installFakeAudio({ throwOnCreateOscillator: true });
    expect(() => {
      createAudioFeedback(() => true).playEat();
    }).not.toThrow();

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        vibrate: () => {
          throw new Error('blocked');
        },
      },
    });
    expect(() => {
      createAudioFeedback(() => true).vibrate(10);
    }).not.toThrow();
  });
});
