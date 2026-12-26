import './styles/tokens.css';
import './styles/main.css';

import { createBackIcon, createSoundToggleButton, renderHub } from './app/hub';
import { formatRoute, parseHash, type Route } from './app/router';
import { mountUpdateBanner } from './app/update-banner';
import { GAMES, getGameById } from './games/registry';
import type { GameHandle } from './games/types';
import { createAudioFeedback } from './lib/audio';
import { registerPwa } from './lib/pwa';
import { createStore } from './lib/storage';

function requireRoot(): HTMLElement {
  const el = document.getElementById('app');
  if (!el) {
    throw new Error('Root #app element not found');
  }
  return el;
}

const root = requireRoot();

const store = createStore();
const audio = createAudioFeedback(() => store.isSoundEnabled());
let activeHandle: GameHandle | undefined;
let currentRouteKind: Route['kind'] = 'hub';

const updateBanner = mountUpdateBanner(document.body, {
  onApply: () => {
    void pwa.applyUpdate();
  },
  onDismiss: () => {
    pwa.dismiss(currentRouteKind);
  },
});

const pwa = registerPwa((snapshot) => {
  updateBanner.update(snapshot);
});

function navigate(route: Route): void {
  const target = formatRoute(route);
  if (window.location.hash !== target) {
    window.location.hash = target;
  } else {
    renderCurrentRoute();
  }
}

function showHub(): void {
  currentRouteKind = 'hub';
  renderHub(root, {
    games: GAMES,
    store,
    onSelectGame: (id) => {
      navigate({ kind: 'game', gameId: id });
    },
  });
  pwa.notifyHubVisited();
}

function renderGameShell(gameId: string): void {
  const game = getGameById(gameId);
  if (!game) {
    const hubHash = formatRoute({ kind: 'hub' });
    if (window.location.hash !== hubHash) {
      window.history.replaceState(window.history.state, '', hubHash);
    }
    showHub();
    return;
  }
  currentRouteKind = 'game';

  const shell = document.createElement('div');
  shell.className = 'game-shell';

  const topbar = document.createElement('header');
  topbar.className = 'game-topbar';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.id = 'back-to-hub';
  backBtn.className = 'icon-btn';
  backBtn.setAttribute('aria-label', 'Back to games');
  const backLabel = document.createElement('span');
  backLabel.textContent = 'Games';
  backBtn.append(createBackIcon(), backLabel);
  backBtn.addEventListener('click', () => {
    navigate({ kind: 'hub' });
  });

  const title = document.createElement('h1');
  title.className = 'game-topbar-title';
  title.textContent = game.title;

  topbar.append(backBtn, title, createSoundToggleButton(store));

  const stage = document.createElement('main');
  stage.className = 'game-stage';

  shell.append(topbar, stage);
  root.replaceChildren(shell);

  activeHandle = game.mount(stage, {
    getHighScore: () => store.getHighScore(game.id),
    reportScore: (score) => {
      const isNewBest = store.setHighScore(game.id, score);
      return {
        highScore: store.getHighScore(game.id),
        isNewBest,
      };
    },
    getData: (key) => store.getGameData(game.id, key),
    setData: (key, value) => {
      store.setGameData(game.id, key, value);
    },
    audio,
    exitToHub: () => {
      navigate({ kind: 'hub' });
    },
  });
}

function renderCurrentRoute(): void {
  const handle = activeHandle;
  activeHandle = undefined;
  handle?.unmount();

  const route = parseHash(window.location.hash);
  if (route.kind === 'hub') {
    showHub();
    return;
  }
  renderGameShell(route.gameId);
}

window.addEventListener('hashchange', renderCurrentRoute);
renderCurrentRoute();
