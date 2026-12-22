import './2048.css';

import { createRng } from '../../lib/rng.ts';
import type { GameContext, GameHandle } from '../types.ts';
import {
  continueAfterWin,
  createInitialState,
  deserializeState,
  move,
  serializeState,
  undo,
} from './engine.ts';
import {
  CELL_COUNT,
  GRID_SIZE,
  type Direction,
  type Game2048State,
  type Tile,
} from './types.ts';

const SWIPE_THRESHOLD_PX = 24;
const STATE_KEY = 'state';
const KEY_TO_DIR: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
};

interface SwipeSession {
  pointerId: number;
  startX: number;
  startY: number;
  committed: boolean;
}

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

function randomSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x1_0000_0000)) >>> 0;
}

function isTextInput(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('input, select, textarea') !== null
  );
}

function tileFontSize(cellPx: number, value: number): number {
  const digits = String(value).length;
  const factor =
    digits <= 2 ? 0.48 : digits === 3 ? 0.4 : digits === 4 ? 0.33 : 0.27;
  return Math.max(12, Math.floor(cellPx * factor));
}

export function mount2048(
  container: HTMLElement,
  context: GameContext,
): GameHandle {
  const abortController = new AbortController();
  const opts = { signal: abortController.signal };

  const rng = createRng(randomSeed());
  let state: Game2048State =
    deserializeState(context.getData(STATE_KEY)) ?? createInitialState(rng);
  let highScore = context.reportScore(state.score).highScore;
  let swipe: SwipeSession | null = null;
  const tileEls = new Map<number, HTMLElement>();

  // DOM skeleton
  const root = el('div', 'g2048-root');

  const statusAnnouncer = el('p', 'sr-only');
  statusAnnouncer.setAttribute('role', 'status');
  statusAnnouncer.setAttribute('aria-live', 'polite');

  const hud = el('div', 'g2048-hud');
  const stats = el('div', 'g2048-stats');
  const scoreBox = el('div', 'g2048-stat');
  const scoreValue = el('span', 'g2048-stat-value', String(state.score));
  scoreValue.id = 'g2048-score';
  scoreBox.append(el('span', 'g2048-stat-label', 'Score'), scoreValue);

  const bestBox = el('div', 'g2048-stat');
  const bestValue = el('span', 'g2048-stat-value', String(highScore));
  bestValue.id = 'g2048-best';
  bestBox.append(el('span', 'g2048-stat-label', 'Best'), bestValue);
  stats.append(scoreBox, bestBox);

  const actions = el('div', 'g2048-actions');
  const undoBtn = el('button', 'icon-btn', 'Undo');
  undoBtn.type = 'button';
  undoBtn.id = 'g2048-undo-btn';
  const newBtn = el('button', 'icon-btn', 'New');
  newBtn.type = 'button';
  newBtn.id = 'g2048-new-btn';
  actions.append(undoBtn, newBtn);
  hud.append(stats, actions);

  const boardSlot = el('div', 'g2048-board-slot');
  const boardFrame = el('div', 'g2048-board-frame');
  const gridBg = el('div', 'g2048-grid-bg');
  for (let i = 0; i < CELL_COUNT; i += 1) {
    gridBg.append(el('div', 'g2048-cell'));
  }
  const tileLayer = el('div', 'g2048-tile-layer');
  tileLayer.setAttribute('aria-label', '2048 board');

  const overlay = el('div', 'g2048-overlay');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-labelledby', 'g2048-overlay-title');
  overlay.hidden = true;
  const overlayInner = el('div', 'g2048-overlay-inner');
  const overlayTitle = el('h2', 'g2048-overlay-title');
  overlayTitle.id = 'g2048-overlay-title';
  const overlayMeta = el('p', 'g2048-overlay-meta');
  const overlayActions = el('div', 'g2048-overlay-actions');
  const overlaySecondaryBtn = el('button', 'icon-btn');
  overlaySecondaryBtn.type = 'button';
  overlaySecondaryBtn.id = 'g2048-overlay-secondary-btn';
  const overlayPrimaryBtn = el('button', 'g2048-primary-btn');
  overlayPrimaryBtn.type = 'button';
  overlayPrimaryBtn.id = 'g2048-overlay-primary-btn';
  overlayActions.append(overlaySecondaryBtn, overlayPrimaryBtn);
  overlayInner.append(overlayTitle, overlayMeta, overlayActions);
  overlay.append(overlayInner);

  boardFrame.append(gridBg, tileLayer, overlay);
  boardSlot.append(boardFrame);

  const hintText = el('p', 'g2048-hint-text');
  hintText.append(
    el(
      'span',
      'game-controls-mobile',
      'Swipe the board to merge matching tiles',
    ),
    el(
      'span',
      'game-controls-desktop',
      'Arrows / WASD slide • Z Undo • R New Game',
    ),
  );

  root.append(statusAnnouncer, hud, boardSlot, hintText);
  container.replaceChildren(root);

  const persist = (): void => {
    context.setData(STATE_KEY, serializeState(state));
  };

  const getLayerMetrics = () => {
    const parsedGap = parseFloat(window.getComputedStyle(gridBg).gap);
    const gap = Number.isFinite(parsedGap) ? parsedGap : 8;
    const width = tileLayer.clientWidth;
    const cellPx = Math.max(0, (width - (GRID_SIZE - 1) * gap) / GRID_SIZE);
    return { cellPx, step: cellPx + gap };
  };

  const applyTileLayout = (
    node: HTMLElement,
    tile: Tile,
    cellPx: number,
    step: number,
  ): void => {
    node.style.width = `${cellPx}px`;
    node.style.height = `${cellPx}px`;
    node.style.fontSize = `${tileFontSize(cellPx, tile.value)}px`;
    node.style.transform = `translate3d(${tile.col * step}px, ${tile.row * step}px, 0)`;
  };

  const renderTiles = (): void => {
    const { cellPx, step } = getLayerMetrics();
    const activeIds = new Set<number>();

    for (const tile of state.board) {
      if (!tile) continue;
      activeIds.add(tile.id);
      let node = tileEls.get(tile.id);
      if (!node) {
        node = el('div', 'g2048-tile', String(tile.value));
        if (tile.value > 2048) {
          node.dataset['tier'] = 'super';
        } else {
          node.dataset['value'] = String(tile.value);
        }
        tileEls.set(tile.id, node);
        tileLayer.append(node);
      }
      node.classList.toggle('is-new', tile.isNew === true);
      node.classList.toggle('is-merged', tile.merged === true);
      applyTileLayout(node, tile, cellPx, step);
    }

    for (const [id, node] of tileEls.entries()) {
      if (!activeIds.has(id)) {
        node.remove();
        tileEls.delete(id);
      }
    }
  };

  const isWinOverlay = (): boolean => state.won && !state.wonAcknowledged;

  const renderHud = (): void => {
    scoreValue.textContent = String(state.score);
    bestValue.textContent = String(highScore);
    undoBtn.disabled = state.history.length === 0;

    const showWin = isWinOverlay();
    const showOver = state.gameOver && !showWin;
    overlay.hidden = !showWin && !showOver;
    if (showWin) {
      overlayTitle.textContent = '2048!';
      overlayMeta.textContent = `Score ${state.score}`;
      overlayPrimaryBtn.textContent = 'Keep Going';
      overlaySecondaryBtn.textContent = 'New Game';
      overlaySecondaryBtn.hidden = false;
    } else if (showOver) {
      overlayTitle.textContent = 'Game Over';
      overlayMeta.textContent = `Score ${state.score}`;
      overlayPrimaryBtn.textContent = 'Try Again';
      overlaySecondaryBtn.textContent = 'Undo';
      overlaySecondaryBtn.hidden = state.history.length === 0;
    }
  };

  const renderAll = (): void => {
    renderHud();
    renderTiles();
  };

  const doMove = (direction: Direction): void => {
    const next = move(state, direction, rng);
    if (next === state) {
      return;
    }
    const gainedScore = next.score > state.score;
    state = next;
    highScore = context.reportScore(state.score).highScore;
    persist();

    if (isWinOverlay()) {
      statusAnnouncer.textContent = `You reached 2048! Score ${state.score}.`;
      context.audio.playWin();
      context.audio.vibrate([18, 35, 22]);
    } else if (state.gameOver) {
      statusAnnouncer.textContent = `Game over. Final score ${state.score}.`;
      context.audio.playGameOver();
      context.audio.vibrate([24, 30, 24]);
    } else if (gainedScore) {
      context.audio.playEat();
      context.audio.vibrate(8);
    } else {
      context.audio.playTurn();
      context.audio.vibrate(4);
    }

    renderAll();
    if (isWinOverlay() || state.gameOver) {
      overlayPrimaryBtn.focus({ preventScroll: true });
    }
  };

  const doUndo = (): void => {
    swipe = null;
    const next = undo(state);
    if (next === state) {
      return;
    }
    state = next;
    persist();
    statusAnnouncer.textContent = '';
    context.audio.playTurn();
    renderAll();
    if (document.activeElement === undoBtn && !undoBtn.disabled) {
      undoBtn.blur();
    }
  };

  const doRestart = (): void => {
    swipe = null;
    tileEls.clear();
    tileLayer.replaceChildren();
    state = createInitialState(rng);
    persist();
    statusAnnouncer.textContent = '';
    if (document.activeElement === newBtn) {
      newBtn.blur();
    }
    renderAll();
  };

  // Overlay buttons
  overlayPrimaryBtn.addEventListener(
    'click',
    () => {
      if (isWinOverlay()) {
        state = continueAfterWin(state);
        persist();
        renderAll();
        if (state.gameOver) {
          overlayPrimaryBtn.focus({ preventScroll: true });
        }
      } else {
        doRestart();
      }
    },
    opts,
  );
  overlaySecondaryBtn.addEventListener(
    'click',
    () => {
      if (isWinOverlay()) {
        doRestart();
      } else {
        doUndo();
      }
    },
    opts,
  );

  undoBtn.addEventListener('click', doUndo, opts);
  newBtn.addEventListener('click', doRestart, opts);

  // Pointer swipe on board
  boardFrame.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      if (e.button !== 0 || !e.isPrimary) return;
      if (state.gameOver || isWinOverlay()) return;
      swipe = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        committed: false,
      };
    },
    opts,
  );

  window.addEventListener(
    'pointermove',
    (e: PointerEvent) => {
      if (!swipe || swipe.pointerId !== e.pointerId || swipe.committed) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        swipe = null;
        return;
      }
      const dx = e.clientX - swipe.startX;
      const dy = e.clientY - swipe.startY;
      if (Math.hypot(dx, dy) < SWIPE_THRESHOLD_PX) return;

      swipe.committed = true;
      if (Math.abs(dx) >= Math.abs(dy)) {
        doMove(dx > 0 ? 'right' : 'left');
      } else {
        doMove(dy > 0 ? 'down' : 'up');
      }
    },
    opts,
  );

  const endSwipe = (e: PointerEvent): void => {
    if (swipe && swipe.pointerId === e.pointerId) {
      swipe = null;
    }
  };
  window.addEventListener('pointerup', endSwipe, opts);
  window.addEventListener('pointercancel', endSwipe, opts);
  window.addEventListener(
    'blur',
    () => {
      swipe = null;
    },
    opts,
  );

  // Desktop keyboard controls (allow shortcuts even when game buttons hold focus)
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTextInput(e.target)) return;

      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const direction = KEY_TO_DIR[key];
      if (direction) {
        e.preventDefault();
        doMove(direction);
        return;
      }
      if (e.repeat) return;
      if (key === 'z') {
        e.preventDefault();
        doUndo();
      } else if (key === 'r') {
        e.preventDefault();
        doRestart();
      }
    },
    opts,
  );

  const resizeObserver = new ResizeObserver(() => {
    renderTiles();
  });
  resizeObserver.observe(boardFrame);

  persist();
  renderAll();

  return {
    unmount(): void {
      resizeObserver.disconnect();
      abortController.abort();
    },
  };
}
