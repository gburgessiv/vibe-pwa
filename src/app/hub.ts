import type { GameModule } from '../games/types';
import type { AppStore } from '../lib/storage';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SPEAKER_BODY_PATH = 'M11 5L6 9H2v6h4l5 4V5z';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function createSvgIcon(paths: readonly string[]): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function toSafeId(gameId: string): string {
  return gameId.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
}

export function createSoundToggleButton(store: AppStore): HTMLButtonElement {
  const button = el('button', 'icon-btn');
  button.type = 'button';
  button.id = 'sound-toggle';
  button.setAttribute('aria-label', 'Sound effects');

  const renderState = (): void => {
    const enabled = store.isSoundEnabled();
    button.setAttribute('aria-pressed', String(enabled));
    const icon = createSvgIcon([
      SPEAKER_BODY_PATH,
      ...(enabled
        ? ['M15.54 8.46a5 5 0 0 1 0 7.07', 'M19.07 4.93a10 10 0 0 1 0 14.14']
        : ['M22 9l-6 6', 'M16 9l6 6']),
    ]);
    const label = el('span', undefined, enabled ? 'Sound' : 'Muted');
    button.replaceChildren(icon, label);
  };

  button.addEventListener('click', () => {
    store.setSoundEnabled(!store.isSoundEnabled());
    renderState();
  });

  renderState();
  return button;
}

export function createBackIcon(): SVGElement {
  return createSvgIcon(['M15 18l-6-6 6-6']);
}

function createGameCard(
  game: GameModule,
  bestScore: number,
  onSelectGame: (gameId: string) => void,
): HTMLElement {
  const card = el('article', 'game-card');

  const preview = el('div', 'game-card-preview');
  preview.append(game.createPreview());

  const body = el('div', 'game-card-body');
  const heading = el('div', 'game-card-heading');
  const gameTitle = el('h2', 'game-card-title', game.title);

  const best = el('span', 'game-best');
  const bestValue = el('span', 'game-best-value', String(bestScore));
  best.append(`${game.scoreLabel ?? 'Best'} `, bestValue);
  heading.append(gameTitle, best);

  const tagline = el('p', 'game-card-tagline', game.tagline);

  const footer = el('div', 'game-card-footer');
  const hint = el('span', 'game-controls-hint');
  hint.append(
    el('span', 'game-controls-mobile', game.controlsSummary.mobile),
    el('span', 'game-controls-desktop', game.controlsSummary.desktop),
  );

  const playBtn = el('button', 'play-btn', 'Play');
  playBtn.type = 'button';
  playBtn.id = `play-game-${toSafeId(game.id)}`;
  playBtn.setAttribute('aria-label', `Play ${game.title}`);
  playBtn.addEventListener('click', () => {
    onSelectGame(game.id);
  });

  footer.append(hint, playBtn);
  body.append(heading, tagline, footer);
  card.append(preview, body);
  return card;
}

export interface HubOptions {
  games: readonly GameModule[];
  store: AppStore;
  onSelectGame: (gameId: string) => void;
}

export function renderHub(container: HTMLElement, options: HubOptions): void {
  const screen = el('main', 'hub-screen');
  const inner = el('div', 'hub-inner');
  const header = el('header', 'hub-header');
  const brand = el('div', 'hub-brand');

  brand.append(
    el('h1', 'hub-title', 'Vibe Arcade'),
    el(
      'p',
      'hub-subtitle',
      'Pick a pocket game. Works offline on phone or desktop.',
    ),
  );
  header.append(brand, createSoundToggleButton(options.store));
  inner.append(header);

  if (options.games.length === 0) {
    const empty = el('section', 'empty-state');
    empty.append(
      el('h2', undefined, 'No games installed yet'),
      el('p', undefined, 'Register a game module to start playing.'),
    );
    inner.append(empty);
  } else {
    const grid = el('section', 'games-grid');
    grid.setAttribute('aria-label', 'Available games');
    for (const game of options.games) {
      grid.append(
        createGameCard(
          game,
          options.store.getHighScore(game.id),
          options.onSelectGame,
        ),
      );
    }
    inner.append(grid);
  }

  screen.append(inner);
  container.replaceChildren(screen);
}
