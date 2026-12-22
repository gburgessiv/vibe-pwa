import type { AudioFeedback } from '../lib/audio';

export interface GameHandle {
  unmount(): void;
}

export interface ScoreReport {
  highScore: number;
  isNewBest: boolean;
}

export interface GameContext {
  getHighScore(): number;
  reportScore(score: number): ScoreReport;
  getData(key: string): string | null;
  setData(key: string, value: string): void;
  audio: AudioFeedback;
  exitToHub(): void;
}

export interface GameModule {
  readonly id: string;
  readonly title: string;
  readonly tagline: string;
  readonly scoreLabel?: string;
  readonly controlsSummary: {
    readonly mobile: string;
    readonly desktop: string;
  };
  readonly accentColor: string;
  createPreview(): SVGElement;
  mount(container: HTMLElement, context: GameContext): GameHandle;
}
