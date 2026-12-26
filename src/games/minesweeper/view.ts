import './minesweeper.css';

import { createRng } from '../../lib/rng.ts';
import type { GameContext, GameHandle } from '../types.ts';
import {
  chordCell,
  createClock,
  createInitialState,
  finalizeWinClock,
  parseBestTimes,
  pauseClock,
  readClockSeconds,
  recordBestTime,
  resolveCellAction,
  revealCell,
  startClock,
  toggleFlag,
  type ElapsedClock,
} from './engine.ts';
import {
  DIFFICULTIES,
  type BestTimes,
  type CellGesture,
  type Difficulty,
  type InputMode,
  type MinesweeperState,
} from './types.ts';

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};
const BEST_TIMES_KEY = 'best-times';
const LONG_PRESS_MS = 380;
const LONG_PRESS_MOVE_PX = 10;
const SUPPRESS_WINDOW_MS = 500;
const MIN_CELL_PX = 28;
const MAX_CELL_PX = 44;
const WELL_CHROME_PX = 20;
const CELL_GAP_PX = 2;

const KEY_DELTAS: Record<string, readonly [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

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
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest('input, select, textarea') !== null)
  );
}

interface LongPressSession {
  pointerId: number;
  index: number;
  startX: number;
  startY: number;
  timer: number;
}

interface SuppressedGesture {
  pointerId: number | null;
  index: number;
  until: number;
}

export function mountMinesweeper(
  container: HTMLElement,
  context: GameContext,
): GameHandle {
  const abortController = new AbortController();
  const opts = { signal: abortController.signal };

  const rng = createRng(randomSeed());
  let bestTimes: BestTimes = parseBestTimes(context.getData(BEST_TIMES_KEY));
  let wins = context.getHighScore();

  let difficulty: Difficulty = 'easy';
  let mode: InputMode = 'dig';
  let state: MinesweeperState = createInitialState(difficulty);
  let focusedIndex = 0;
  let clock: ElapsedClock = createClock();
  let isNewBestTime = false;
  let timerId: number | null = null;
  let longPress: LongPressSession | null = null;
  let suppressedGesture: SuppressedGesture | null = null;
  let cellEls: HTMLButtonElement[] = [];

  // DOM skeleton
  const root = el('div', 'ms-root');

  const statusAnnouncer = el('p', 'sr-only');
  statusAnnouncer.setAttribute('role', 'status');
  statusAnnouncer.setAttribute('aria-live', 'polite');

  const tabs = el('div', 'ms-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Difficulty');
  const tabButtons = new Map<Difficulty, HTMLButtonElement>();
  for (const diff of DIFFICULTIES) {
    const btn = el('button', 'ms-tab', DIFFICULTY_LABELS[diff]);
    btn.type = 'button';
    btn.id = `ms-tab-${diff}`;
    btn.setAttribute('role', 'tab');
    btn.addEventListener(
      'click',
      () => {
        if (difficulty !== diff) {
          startGame(diff);
        }
      },
      opts,
    );
    tabButtons.set(diff, btn);
    tabs.append(btn);
  }

  const hud = el('div', 'ms-hud');
  const stats = el('div', 'ms-stats');

  const minesBox = el('div', 'ms-stat');
  const minesValue = el('span', 'ms-stat-value', String(state.mineCount));
  minesValue.id = 'ms-mines';
  minesBox.append(el('span', 'ms-stat-label', 'Mines'), minesValue);

  const timeBox = el('div', 'ms-stat');
  const timeValue = el('span', 'ms-stat-value', '0s');
  timeValue.id = 'ms-time';
  timeBox.append(el('span', 'ms-stat-label', 'Time'), timeValue);

  const bestBox = el('div', 'ms-stat');
  const bestValue = el('span', 'ms-stat-value', '--');
  bestValue.id = 'ms-best';
  bestBox.append(el('span', 'ms-stat-label', 'Best'), bestValue);

  stats.append(minesBox, timeBox, bestBox);

  const newBtn = el('button', 'icon-btn', 'New');
  newBtn.type = 'button';
  newBtn.id = 'ms-new-btn';
  hud.append(stats, newBtn);

  const banner = el('div', 'ms-banner');
  banner.hidden = true;
  const bannerCopy = el('div', 'ms-banner-copy');
  const bannerText = el('span', 'ms-banner-text');
  const bannerBadge = el('span', 'ms-banner-badge', 'New Best');
  bannerBadge.hidden = true;
  bannerCopy.append(bannerText, bannerBadge);
  const playAgainBtn = el('button', 'ms-primary-btn', 'Play Again');
  playAgainBtn.type = 'button';
  playAgainBtn.id = 'ms-play-again-btn';
  banner.append(bannerCopy, playAgainBtn);

  const boardSlot = el('div', 'ms-board-slot');
  const boardWell = el('div', 'ms-board-well');
  const gridEl = el('div', 'ms-grid');
  gridEl.setAttribute('role', 'grid');
  gridEl.setAttribute('aria-label', 'Minesweeper board');
  boardWell.append(gridEl);
  boardSlot.append(boardWell);

  const modeBar = el('div', 'ms-mode-bar');
  modeBar.setAttribute('role', 'group');
  modeBar.setAttribute('aria-label', 'Input mode');
  const digBtn = el('button', 'ms-mode-btn', 'Dig');
  digBtn.type = 'button';
  digBtn.id = 'ms-mode-dig';
  digBtn.setAttribute('aria-keyshortcuts', 'd');
  const flagBtn = el('button', 'ms-mode-btn', 'Flag');
  flagBtn.type = 'button';
  flagBtn.id = 'ms-mode-flag';
  flagBtn.dataset['mode'] = 'flag';
  flagBtn.setAttribute('aria-keyshortcuts', 'f');
  modeBar.append(digBtn, flagBtn);

  const hintText = el('p', 'ms-hint-text');
  hintText.append(
    el(
      'span',
      'game-controls-mobile',
      'Tap: active mode • Hold: opposite • Tap number to chord',
    ),
    el(
      'span',
      'game-controls-desktop',
      'D / F switch Dig & Flag • Right-click opposite • Click number to chord • R new',
    ),
  );

  root.append(statusAnnouncer, tabs, hud, banner, boardSlot, modeBar, hintText);
  container.replaceChildren(root);

  const stopTimer = (): void => {
    clock = pauseClock(clock, Date.now());
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  };

  const syncTimer = (): void => {
    if (state.status === 'playing' && !document.hidden) {
      clock = startClock(clock, Date.now());
      if (timerId === null) {
        timerId = window.setInterval(() => {
          const nextSec = readClockSeconds(clock, Date.now());
          if (nextSec !== clock.elapsedSec) {
            clock = { ...clock, elapsedSec: nextSec };
            timeValue.textContent = `${nextSec}s`;
          }
        }, 250);
      }
    } else {
      stopTimer();
    }
  };

  const cancelLongPress = (): void => {
    if (!longPress) return;
    window.clearTimeout(longPress.timer);
    longPress = null;
  };

  const isSuppressed = (index: number): boolean =>
    suppressedGesture !== null &&
    suppressedGesture.index === index &&
    (suppressedGesture.pointerId !== null ||
      Date.now() <= suppressedGesture.until);

  const setFocusedIndex = (nextIdx: number, moveFocus = false): void => {
    if (nextIdx === focusedIndex) {
      if (moveFocus) {
        cellEls[focusedIndex]?.focus();
      }
      return;
    }
    const prevEl = cellEls[focusedIndex];
    if (prevEl) prevEl.tabIndex = -1;
    focusedIndex = nextIdx;
    const nextEl = cellEls[focusedIndex];
    if (nextEl) {
      nextEl.tabIndex = 0;
      if (moveFocus) {
        nextEl.focus();
      }
    }
  };

  const updateCellSize = (): void => {
    const availW = Math.max(0, boardSlot.clientWidth - WELL_CHROME_PX);
    const availH = Math.max(0, boardSlot.clientHeight - WELL_CHROME_PX);
    if (availW === 0 || availH === 0) return;
    const fitW = (availW - (state.cols - 1) * CELL_GAP_PX) / state.cols;
    const fitH = (availH - (state.rows - 1) * CELL_GAP_PX) / state.rows;
    const size = Math.max(
      MIN_CELL_PX,
      Math.min(MAX_CELL_PX, Math.floor(Math.min(fitW, fitH))),
    );
    gridEl.style.setProperty('--ms-cell-size', `${size}px`);
  };

  const buildGrid = (): void => {
    gridEl.style.gridTemplateColumns = `repeat(${state.cols}, var(--ms-cell-size, 32px))`;
    gridEl.setAttribute(
      'aria-label',
      `Minesweeper ${state.rows} by ${state.cols} board`,
    );

    const fragment = document.createDocumentFragment();
    cellEls = [];
    for (let i = 0; i < state.cells.length; i += 1) {
      const btn = el('button', 'ms-cell');
      btn.type = 'button';
      btn.dataset['index'] = String(i);
      btn.tabIndex = i === focusedIndex ? 0 : -1;
      cellEls.push(btn);
      fragment.append(btn);
    }
    gridEl.replaceChildren(fragment);
    updateCellSize();
  };

  const renderCells = (): void => {
    const finished = state.status === 'won' || state.status === 'lost';
    gridEl.classList.toggle('is-finished', finished);

    for (let i = 0; i < state.cells.length; i += 1) {
      const cell = state.cells[i];
      const btn = cellEls[i];
      if (!cell || !btn) continue;

      const row = Math.floor(i / state.cols) + 1;
      const col = (i % state.cols) + 1;
      btn.tabIndex = i === focusedIndex ? 0 : -1;
      btn.className = 'ms-cell';
      delete btn.dataset['count'];

      if (cell.revealed) {
        btn.classList.add('is-revealed');
        if (cell.isMine) {
          btn.classList.add('is-exploded');
          btn.textContent = '×';
          btn.setAttribute('aria-label', `Row ${row}, column ${col}, mine hit`);
        } else if (cell.adjacentMines > 0) {
          btn.dataset['count'] = String(cell.adjacentMines);
          btn.textContent = String(cell.adjacentMines);
          btn.setAttribute(
            'aria-label',
            `Row ${row}, column ${col}, ${cell.adjacentMines} adjacent`,
          );
        } else {
          btn.textContent = '';
          btn.setAttribute('aria-label', `Row ${row}, column ${col}, empty`);
        }
      } else if (state.status === 'lost' && cell.isMine && !cell.flagged) {
        btn.classList.add('is-mine');
        btn.textContent = '•';
        btn.setAttribute('aria-label', `Row ${row}, column ${col}, mine`);
      } else if (state.status === 'lost' && cell.flagged && !cell.isMine) {
        btn.classList.add('is-wrong-flag');
        btn.textContent = '⚑';
        btn.setAttribute('aria-label', `Row ${row}, column ${col}, wrong flag`);
      } else if (cell.flagged) {
        btn.classList.add('is-flagged');
        btn.textContent = '⚑';
        btn.setAttribute('aria-label', `Row ${row}, column ${col}, flagged`);
      } else {
        btn.textContent = '';
        btn.setAttribute('aria-label', `Row ${row}, column ${col}, hidden`);
      }

      if (finished) {
        btn.setAttribute('aria-disabled', 'true');
      } else {
        btn.removeAttribute('aria-disabled');
      }
    }
  };

  const renderHud = (): void => {
    for (const [diff, btn] of tabButtons.entries()) {
      btn.setAttribute('aria-selected', String(diff === difficulty));
    }

    minesValue.textContent = String(state.mineCount - state.flagCount);
    timeValue.textContent = `${clock.elapsedSec}s`;
    const best = bestTimes[difficulty];
    bestValue.textContent = best !== undefined ? `${best}s` : '--';

    digBtn.setAttribute('aria-pressed', String(mode === 'dig'));
    flagBtn.setAttribute('aria-pressed', String(mode === 'flag'));

    if (state.status === 'won') {
      banner.hidden = false;
      banner.className = 'ms-banner is-won';
      bannerText.textContent = `Cleared in ${clock.elapsedSec}s!`;
      bannerBadge.hidden = !isNewBestTime;
    } else if (state.status === 'lost') {
      banner.hidden = false;
      banner.className = 'ms-banner is-lost';
      bannerText.textContent = 'Hit a mine!';
      bannerBadge.hidden = true;
    } else {
      banner.hidden = true;
    }
  };

  const renderAll = (): void => {
    renderHud();
    renderCells();
  };

  const handleTransition = (prevStatus: MinesweeperState['status']): void => {
    if (prevStatus === state.status) return;
    if (state.status === 'won') {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
      clock = finalizeWinClock(clock, Date.now());
      const winTime = clock.elapsedSec;
      const bestResult = recordBestTime(bestTimes, difficulty, winTime);
      bestTimes = bestResult.times;
      isNewBestTime = bestResult.isNewBest;
      if (bestResult.isNewBest) {
        context.setData(BEST_TIMES_KEY, JSON.stringify(bestTimes));
      }
      wins += 1;
      context.reportScore(wins);
      statusAnnouncer.textContent = `Cleared ${difficulty} in ${winTime} seconds!`;
      context.audio.playWin();
      context.audio.vibrate([18, 35, 22]);
    } else if (state.status === 'lost') {
      stopTimer();
      statusAnnouncer.textContent = 'Boom! Hit a mine.';
      context.audio.playGameOver();
      context.audio.vibrate([28, 30, 28]);
    } else {
      syncTimer();
    }
  };

  const applyMove = (next: MinesweeperState, vibrateMs: number): void => {
    if (next === state) return;
    const prevStatus = state.status;
    const prevRevealed = state.revealedCount;
    state = next;
    handleTransition(prevStatus);
    if (state.status === 'playing' && state.revealedCount > prevRevealed) {
      context.audio.playTurn();
      context.audio.vibrate(vibrateMs);
    }
    renderAll();
  };

  const performHiddenAction = (
    index: number,
    gesture: CellGesture,
    digVibrateMs: number,
  ): void => {
    if (resolveCellAction(mode, gesture) === 'flag') {
      const next = toggleFlag(state, index);
      if (next === state) return;
      state = next;
      context.audio.playTurn();
      context.audio.vibrate(10);
      renderAll();
    } else {
      applyMove(revealCell(state, index, rng), digVibrateMs);
    }
  };

  const setMode = (nextMode: InputMode): void => {
    if (mode === nextMode) return;
    if (longPress) {
      suppressedGesture = {
        pointerId: longPress.pointerId,
        index: longPress.index,
        until: Number.POSITIVE_INFINITY,
      };
    }
    cancelLongPress();
    mode = nextMode;
    renderHud();
  };

  const startGame = (
    nextDiff: Difficulty = difficulty,
    focusFirstCell = false,
  ): void => {
    stopTimer();
    cancelLongPress();
    suppressedGesture = null;
    difficulty = nextDiff;
    state = createInitialState(difficulty);
    focusedIndex = 0;
    clock = createClock();
    isNewBestTime = false;
    statusAnnouncer.textContent = '';
    buildGrid();
    renderAll();
    boardWell.scrollTo(0, 0);
    if (focusFirstCell) {
      cellEls[0]?.focus();
    }
  };

  const cellIndexFromEvent = (target: EventTarget | null): number | null => {
    const cell =
      target instanceof Element
        ? target.closest<HTMLButtonElement>('.ms-cell')
        : null;
    if (!cell) return null;
    const idx = Number(cell.dataset['index']);
    return Number.isInteger(idx) && idx >= 0 ? idx : null;
  };

  // Delegated board interactions
  gridEl.addEventListener(
    'click',
    (e: MouseEvent) => {
      const idx = cellIndexFromEvent(e.target);
      if (idx === null) return;
      if (isSuppressed(idx)) {
        return;
      }
      setFocusedIndex(idx);
      const cell = state.cells[idx];
      if (!cell) return;
      if (cell.revealed && cell.adjacentMines > 0) {
        applyMove(chordCell(state, idx), 6);
      } else {
        performHiddenAction(idx, 'tap', 4);
      }
    },
    opts,
  );

  gridEl.addEventListener(
    'contextmenu',
    (e: MouseEvent) => {
      const idx = cellIndexFromEvent(e.target);
      if (idx === null) return;
      e.preventDefault();
      cancelLongPress();
      // Android Chrome fires contextmenu shortly after our 380ms touch long-press.
      if (isSuppressed(idx)) {
        return;
      }
      setFocusedIndex(idx);
      performHiddenAction(idx, 'hold', 4);
    },
    opts,
  );

  gridEl.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      if (!e.isPrimary) {
        cancelLongPress();
        return;
      }
      if (state.status !== 'ready' && state.status !== 'playing') return;
      const idx = cellIndexFromEvent(e.target);
      if (idx === null) return;
      if (suppressedGesture?.index === idx) {
        suppressedGesture = null;
      }
      const cell = state.cells[idx];
      if (!cell || cell.revealed) return;

      cancelLongPress();
      const pointerId = e.pointerId;
      const timer = window.setTimeout(() => {
        longPress = null;
        suppressedGesture = {
          pointerId,
          index: idx,
          until: Number.POSITIVE_INFINITY,
        };
        setFocusedIndex(idx);
        performHiddenAction(idx, 'hold', 10);
      }, LONG_PRESS_MS);
      longPress = {
        pointerId,
        index: idx,
        startX: e.clientX,
        startY: e.clientY,
        timer,
      };
    },
    opts,
  );

  window.addEventListener(
    'pointermove',
    (e: PointerEvent) => {
      if (!longPress || longPress.pointerId !== e.pointerId) return;
      if (
        Math.hypot(e.clientX - longPress.startX, e.clientY - longPress.startY) >
        LONG_PRESS_MOVE_PX
      ) {
        cancelLongPress();
      }
    },
    opts,
  );
  const endPointer = (e: PointerEvent): void => {
    if (longPress && longPress.pointerId === e.pointerId) {
      cancelLongPress();
    }
    if (suppressedGesture && suppressedGesture.pointerId === e.pointerId) {
      suppressedGesture = {
        pointerId: null,
        index: suppressedGesture.index,
        until: Date.now() + SUPPRESS_WINDOW_MS,
      };
    }
  };
  const cancelTouchState = (): void => {
    cancelLongPress();
    suppressedGesture = null;
  };
  window.addEventListener('pointerup', endPointer, opts);
  window.addEventListener('pointercancel', endPointer, opts);
  window.addEventListener('blur', cancelTouchState, opts);
  boardWell.addEventListener('scroll', cancelLongPress, {
    passive: true,
    signal: abortController.signal,
  });

  document.addEventListener('visibilitychange', syncTimer, opts);

  digBtn.addEventListener(
    'click',
    () => {
      setMode('dig');
    },
    opts,
  );
  flagBtn.addEventListener(
    'click',
    () => {
      setMode('flag');
    },
    opts,
  );
  newBtn.addEventListener(
    'click',
    () => {
      startGame();
      if (document.activeElement === newBtn) newBtn.blur();
    },
    opts,
  );
  playAgainBtn.addEventListener(
    'click',
    () => {
      startGame(difficulty, true);
    },
    opts,
  );

  // Desktop keyboard shortcuts (R/D/F outside text inputs/modifiers; Arrows scoped to grid or body)
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTextInput(e.target)) return;

      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === 'r' && !e.repeat) {
        e.preventDefault();
        startGame(difficulty, gridEl.contains(e.target as Node | null));
        return;
      }

      if (key === 'd' && !e.repeat) {
        e.preventDefault();
        setMode('dig');
        return;
      }

      if (key === 'f' && !e.repeat) {
        e.preventDefault();
        setMode('flag');
        return;
      }

      const inGridOrBody =
        e.target === document.body ||
        (e.target instanceof Node && gridEl.contains(e.target));
      if (!inGridOrBody) return;

      const delta = KEY_DELTAS[key];
      if (delta) {
        e.preventDefault();
        const r = Math.floor(focusedIndex / state.cols);
        const c = focusedIndex % state.cols;
        const nr = Math.max(0, Math.min(state.rows - 1, r + delta[0]));
        const nc = Math.max(0, Math.min(state.cols - 1, c + delta[1]));
        setFocusedIndex(nr * state.cols + nc, true);
      }
    },
    opts,
  );

  const resizeObserver = new ResizeObserver(updateCellSize);
  resizeObserver.observe(boardSlot);

  buildGrid();
  renderAll();

  return {
    unmount(): void {
      stopTimer();
      cancelLongPress();
      resizeObserver.disconnect();
      abortController.abort();
    },
  };
}
