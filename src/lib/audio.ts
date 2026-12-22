export interface AudioFeedback {
  playEat(): void;
  playTurn(): void;
  playGameOver(): void;
  playWin(): void;
  vibrate(pattern: number | number[]): void;
}

type AudioContextConstructor = typeof AudioContext;

interface ToneSpec {
  frequency: number;
  endFrequency?: number;
  durationSec: number;
  gain: number;
  type: OscillatorType;
  delaySec?: number;
}

function getAudioContextConstructor(): AudioContextConstructor | undefined {
  const scope = globalThis as typeof globalThis & {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext;
}

export function createAudioFeedback(isEnabled: () => boolean): AudioFeedback {
  let ctx: AudioContext | undefined;

  const ensureContext = (): AudioContext | undefined => {
    if (!isEnabled()) {
      return undefined;
    }
    try {
      if (!ctx || ctx.state === 'closed') {
        const Ctor = getAudioContextConstructor();
        if (!Ctor) {
          return undefined;
        }
        ctx = new Ctor();
      }
      const state: string = ctx.state;
      if (state === 'suspended' || state === 'interrupted') {
        void Promise.resolve(ctx.resume()).catch(() => {
          // Autoplay policies may reject resume outside direct user gestures.
        });
      }
      return ctx;
    } catch {
      return undefined;
    }
  };

  const playTone = (spec: ToneSpec): void => {
    const context = ensureContext();
    if (!context || context.state !== 'running') {
      return;
    }
    try {
      const now = context.currentTime + (spec.delaySec ?? 0);
      const osc = context.createOscillator();
      const gain = context.createGain();

      osc.type = spec.type;
      osc.frequency.setValueAtTime(spec.frequency, now);
      if (spec.endFrequency !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(
          spec.endFrequency,
          now + spec.durationSec,
        );
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(spec.gain, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + spec.durationSec);

      osc.connect(gain);
      gain.connect(context.destination);
      osc.start(now);
      osc.stop(now + spec.durationSec + 0.02);
    } catch {
      // Ignore synthesis errors on restricted mobile audio contexts.
    }
  };

  const vibrate = (pattern: number | number[]): void => {
    if (!isEnabled()) {
      return;
    }
    try {
      (globalThis.navigator as Partial<Navigator> | undefined)?.vibrate?.(
        pattern,
      );
    } catch {
      // Ignore unsupported or blocked vibration calls.
    }
  };

  return {
    playEat() {
      playTone({
        frequency: 420,
        endFrequency: 660,
        durationSec: 0.11,
        gain: 0.09,
        type: 'triangle',
      });
    },
    playTurn() {
      playTone({
        frequency: 240,
        durationSec: 0.035,
        gain: 0.025,
        type: 'sine',
      });
    },
    playGameOver() {
      playTone({
        frequency: 280,
        endFrequency: 190,
        durationSec: 0.14,
        gain: 0.09,
        type: 'triangle',
      });
      playTone({
        frequency: 190,
        endFrequency: 120,
        durationSec: 0.22,
        gain: 0.08,
        type: 'triangle',
        delaySec: 0.12,
      });
    },
    playWin() {
      playTone({
        frequency: 440,
        durationSec: 0.11,
        gain: 0.08,
        type: 'triangle',
      });
      playTone({
        frequency: 554.37,
        durationSec: 0.11,
        gain: 0.08,
        type: 'triangle',
        delaySec: 0.1,
      });
      playTone({
        frequency: 659.25,
        durationSec: 0.24,
        gain: 0.09,
        type: 'triangle',
        delaySec: 0.2,
      });
    },
    vibrate,
  };
}
