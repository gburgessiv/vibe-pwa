import './snake.css';

import type { GameContext, GameHandle } from '../types';
import { stepSnakeAuto } from './auto';
import {
  DEFAULT_SNAKE_CONFIG,
  IDLE_TURN_QUEUE,
  SNAKE_SPEED_MULTIPLIERS,
  applyDirectionWithQueue,
  computeEffectiveTickMs,
  createSnakeState,
  pauseGame,
  startGame,
  stepSnake,
  togglePause,
  toggleTurnQueue,
  type Direction,
  type SnakeSpeedMultiplier,
  type SnakeState,
  type TurnQueueState,
} from './engine';
import { renderSnakeBoard, resizeCanvas } from './renderer';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SWIPE_THRESHOLD_PX = 22;
const MAX_FRAME_DT_MS = 140;

const KEY_TO_DIRECTION: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
};

const ARROW_PATHS: Record<Direction, string> = {
  up: 'M18 15l-6-6-6 6',
  down: 'M6 9l6 6 6-6',
  left: 'M15 18l-6-6 6-6',
  right: 'M9 18l6-6-6-6',
};

const DIRECTION_SYMBOLS: Record<Direction, string> = {
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
};

const OVERLAY_COPY = {
  ready: { title: 'Ready?', action: 'Start' },
  paused: { title: 'Paused', action: 'Resume' },
  won: { title: 'Board Cleared!', action: 'Play Again' },
  gameover: { title: 'Game Over', action: 'Play Again' },
} as const;

function createArrowSvg(direction: Direction): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ARROW_PATHS[direction]);
  svg.append(path);
  return svg;
}

function makeStat(
  labelText: string,
  valueId: string,
): {
  root: HTMLElement;
  valueEl: HTMLElement;
} {
  const root = document.createElement('div');
  root.className = 'snake-stat';
  const label = document.createElement('span');
  label.className = 'snake-stat-label';
  label.textContent = labelText;
  const valueEl = document.createElement('span');
  valueEl.className = 'snake-stat-value';
  valueEl.id = valueId;
  valueEl.textContent = '0';
  root.append(label, valueEl);
  return { root, valueEl };
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('button, a, input, select, textarea') !== null
  );
}

export function mountSnakeGame(
  container: HTMLElement,
  context: GameContext,
): GameHandle {
  const config = DEFAULT_SNAKE_CONFIG;
  const abortController = new AbortController();
  const listenerOpts = { signal: abortController.signal };

  let state: SnakeState = createSnakeState(config);
  let turnQueue: TurnQueueState = IDLE_TURN_QUEUE;
  let highScore = context.getHighScore();
  let newBestThisRun = false;
  let autoEnabled = false;
  let autoUsedThisRun = false;
  let speedMultiplier: SnakeSpeedMultiplier = 1;
  let accumulatorMs = 0;
  let lastFrameMs = performance.now();
  let rafId = 0;
  let cssSize = 0;
  let activePointerId: number | null = null;
  let swipeOriginX = 0;
  let swipeOriginY = 0;

  // Root layout
  const root = document.createElement('div');
  root.className = 'snake-root';

  // HUD
  const hud = document.createElement('div');
  hud.className = 'snake-hud';
  const stats = document.createElement('div');
  stats.className = 'snake-stats';
  const scoreStat = makeStat('Score', 'snake-score');
  const bestStat = makeStat('Best', 'snake-best');
  bestStat.valueEl.textContent = String(highScore);
  stats.append(scoreStat.root, bestStat.root);

  const hudActions = document.createElement('div');
  hudActions.className = 'snake-hud-actions';

  const autoBtn = document.createElement('button');
  autoBtn.type = 'button';
  autoBtn.id = 'snake-auto-btn';
  autoBtn.className = 'icon-btn';
  autoBtn.textContent = 'Auto';
  autoBtn.setAttribute('aria-label', 'Auto mode');
  autoBtn.title = 'Toggle Auto mode (disables high score for this run)';

  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.id = 'snake-pause-btn';
  pauseBtn.className = 'icon-btn';
  pauseBtn.textContent = 'Pause';
  hudActions.append(autoBtn, pauseBtn);
  hud.append(stats, hudActions);

  // Speed selector (1× / 2× / 5× / 10×)
  const speedBar = document.createElement('div');
  speedBar.className = 'snake-speed-bar';
  speedBar.setAttribute('role', 'group');
  speedBar.setAttribute('aria-label', 'Game speed');

  const speedLabel = document.createElement('span');
  speedLabel.className = 'snake-speed-label';
  speedLabel.setAttribute('aria-hidden', 'true');
  speedLabel.textContent = 'Speed';

  const speedOptions = document.createElement('div');
  speedOptions.className = 'snake-speed-options';
  const speedButtons = new Map<SnakeSpeedMultiplier, HTMLButtonElement>();
  for (const speed of SNAKE_SPEED_MULTIPLIERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = `snake-speed-${speed}`;
    btn.className = 'snake-speed-btn';
    btn.dataset['speed'] = String(speed);
    btn.textContent = `${speed}×`;
    btn.setAttribute('aria-label', `${speed}× speed`);
    btn.setAttribute('aria-pressed', String(speed === speedMultiplier));
    speedButtons.set(speed, btn);
    speedOptions.append(btn);
  }
  speedBar.append(speedLabel, speedOptions);

  // Board
  const boardSlot = document.createElement('div');
  boardSlot.className = 'snake-board-slot';
  const boardFrame = document.createElement('div');
  boardFrame.className = 'snake-board-frame';

  const canvas = document.createElement('canvas');
  canvas.className = 'snake-canvas';
  canvas.setAttribute('aria-label', 'Snake game board');
  const ctx = canvas.getContext('2d');

  // Overlay
  const overlay = document.createElement('div');
  overlay.className = 'snake-overlay';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');

  const overlayTitle = document.createElement('h2');
  overlayTitle.className = 'snake-overlay-title';
  const overlayScore = document.createElement('p');
  overlayScore.className = 'snake-overlay-score';
  const overlayBadge = document.createElement('span');
  overlayBadge.className = 'snake-overlay-badge';
  overlayBadge.textContent = 'New Best';

  const actionBtn = document.createElement('button');
  actionBtn.type = 'button';
  actionBtn.id = 'snake-action-btn';
  actionBtn.className = 'snake-action-btn';

  const overlayHint = document.createElement('p');
  overlayHint.className = 'snake-overlay-hint';
  const mobileHint = document.createElement('span');
  mobileHint.className = 'game-controls-mobile';
  mobileHint.textContent =
    'Swipe or D-pad • 2× Queue • Auto (override anytime)';
  const desktopHint = document.createElement('span');
  desktopHint.className = 'game-controls-desktop';
  desktopHint.textContent =
    'Arrows or WASD • Q queue pair • Auto (override anytime) • Space pause';
  overlayHint.append(mobileHint, desktopHint);

  overlay.append(
    overlayTitle,
    overlayScore,
    overlayBadge,
    actionBtn,
    overlayHint,
  );
  boardFrame.append(canvas, overlay);
  boardSlot.append(boardFrame);

  // D-pad
  const dpad = document.createElement('div');
  dpad.className = 'snake-dpad';
  dpad.setAttribute('aria-label', 'Direction controls');

  const wireDpadButtonPress = (
    btn: HTMLButtonElement,
    onActivate: () => void,
  ): (() => void) => {
    let pressedPointerId: number | null = null;
    const clearPress = (): void => {
      if (pressedPointerId !== null || btn.classList.contains('is-pressed')) {
        pressedPointerId = null;
        btn.classList.remove('is-pressed');
      }
    };

    btn.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (btn.disabled || e.button !== 0 || !e.isPrimary) return;
        e.preventDefault();
        pressedPointerId = e.pointerId;
        btn.classList.add('is-pressed');
        onActivate();
      },
      listenerOpts,
    );

    const release = (e: PointerEvent): void => {
      if (pressedPointerId === e.pointerId) {
        clearPress();
      }
    };
    btn.addEventListener('pointerup', release, listenerOpts);
    btn.addEventListener('pointercancel', release, listenerOpts);
    btn.addEventListener('pointerleave', release, listenerOpts);
    window.addEventListener('pointerup', release, listenerOpts);
    window.addEventListener('pointercancel', release, listenerOpts);
    window.addEventListener('blur', clearPress, listenerOpts);

    // Support keyboard/screen-reader activation without double-firing on pointerdown.
    btn.addEventListener(
      'click',
      (e: MouseEvent) => {
        if (e.detail === 0 && !btn.disabled) {
          onActivate();
        }
      },
      listenerOpts,
    );
    return clearPress;
  };

  const queueBtn = document.createElement('button');
  queueBtn.type = 'button';
  queueBtn.id = 'dpad-queue';
  queueBtn.className = 'snake-dpad-btn snake-dpad-queue';
  queueBtn.setAttribute('aria-pressed', 'false');

  const queueIdleEl = document.createElement('span');
  queueIdleEl.className = 'snake-dpad-queue-idle';
  queueIdleEl.setAttribute('aria-hidden', 'true');
  queueIdleEl.textContent = '2×';

  const queueSlotsEl = document.createElement('span');
  queueSlotsEl.className = 'snake-dpad-queue-slots';
  queueSlotsEl.setAttribute('aria-hidden', 'true');
  queueSlotsEl.hidden = true;

  const queueSlotFirstEl = document.createElement('span');
  queueSlotFirstEl.className = 'snake-dpad-queue-slot';
  queueSlotFirstEl.textContent = '·';

  const queueSlotSecondEl = document.createElement('span');
  queueSlotSecondEl.className = 'snake-dpad-queue-slot';
  queueSlotSecondEl.textContent = '·';

  queueSlotsEl.append(queueSlotFirstEl, queueSlotSecondEl);

  const queueLabelEl = document.createElement('span');
  queueLabelEl.className = 'snake-dpad-queue-label';
  queueLabelEl.textContent = 'Queue';

  queueBtn.append(queueIdleEl, queueSlotsEl, queueLabelEl);
  const clearQueuePress = wireDpadButtonPress(queueBtn, () => {
    handleQueueToggle();
  });
  dpad.append(queueBtn);

  const dpadButtons = new Map<Direction, HTMLButtonElement>();
  for (const dir of ['up', 'left', 'down', 'right'] as const) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = `dpad-${dir}`;
    btn.className = `snake-dpad-btn snake-dpad-${dir}`;
    btn.setAttribute('aria-label', `Move ${dir}`);
    btn.append(createArrowSvg(dir));
    wireDpadButtonPress(btn, () => {
      applyDirectionInput(dir);
    });
    dpadButtons.set(dir, btn);
    dpad.append(btn);
  }

  root.append(hud, speedBar, boardSlot, dpad);
  container.replaceChildren(root);

  const syncUi = (): void => {
    scoreStat.valueEl.textContent = String(state.score);
    bestStat.valueEl.textContent = String(highScore);
    bestStat.valueEl.classList.toggle('is-best', newBestThisRun);
    bestStat.root.classList.toggle('is-best-disabled', autoUsedThisRun);
    bestStat.root.title = autoUsedThisRun
      ? 'High score disabled after using Auto mode'
      : '';

    const isPlaying = state.status === 'playing';
    const isPaused = state.status === 'paused';
    const isReady = state.status === 'ready';
    autoBtn.setAttribute('aria-pressed', String(autoEnabled));
    pauseBtn.disabled = !isPlaying && !isPaused;
    pauseBtn.textContent = isPaused ? 'Resume' : 'Pause';
    pauseBtn.setAttribute(
      'aria-label',
      isPaused ? 'Resume game' : 'Pause game',
    );

    const isQueueActive = turnQueue.mode !== 'idle';
    const stagedDir = turnQueue.mode === 'staged' ? turnQueue.first : null;
    queueBtn.disabled = !isPlaying && !isReady && !isQueueActive;
    if (queueBtn.disabled) {
      clearQueuePress();
    }
    queueBtn.setAttribute('aria-pressed', String(isQueueActive));
    queueBtn.classList.toggle('is-armed', isQueueActive);
    queueIdleEl.hidden = isQueueActive;
    queueSlotsEl.hidden = !isQueueActive;
    queueSlotFirstEl.textContent = stagedDir
      ? DIRECTION_SYMBOLS[stagedDir]
      : '·';
    queueSlotFirstEl.classList.toggle('is-filled', stagedDir !== null);
    queueBtn.setAttribute(
      'aria-label',
      stagedDir
        ? `Cancel turn queue (${stagedDir} staged, ${isPaused ? 'paused' : 'waiting for second direction'})`
        : isQueueActive
          ? `Cancel turn queue (${isPaused ? 'paused' : 'waiting for first direction'})`
          : 'Queue 2-step turn',
    );
    for (const [dir, btn] of dpadButtons) {
      btn.classList.toggle('is-staged', stagedDir === dir);
    }

    if (state.status === 'playing') {
      overlay.hidden = true;
      return;
    }

    const copy = OVERLAY_COPY[state.status];
    overlay.hidden = false;
    overlayTitle.textContent = copy.title;
    actionBtn.textContent = copy.action;
    overlayScore.textContent =
      state.status === 'ready' ? '' : `Score ${state.score}`;
    const isEndOverlay = state.status === 'won' || state.status === 'gameover';
    if (isEndOverlay && newBestThisRun) {
      overlayBadge.hidden = false;
      overlayBadge.className = 'snake-overlay-badge';
      overlayBadge.textContent = 'New Best';
    } else if (isEndOverlay && autoUsedThisRun) {
      overlayBadge.hidden = false;
      overlayBadge.className = 'snake-overlay-badge is-muted';
      overlayBadge.textContent = 'Auto used';
    } else {
      overlayBadge.hidden = true;
    }
    overlayHint.hidden = state.status !== 'ready';
  };

  const applyScoreReport = (): void => {
    if (autoUsedThisRun) {
      return;
    }
    const report = context.reportScore(state.score);
    highScore = report.highScore;
    if (report.isNewBest) {
      newBestThisRun = true;
    }
  };

  const resetGame = (autoStart: boolean): void => {
    state = createSnakeState(config);
    if (autoStart) {
      state = startGame(state);
    }
    turnQueue = IDLE_TURN_QUEUE;
    highScore = context.getHighScore();
    newBestThisRun = false;
    autoUsedThisRun = autoStart && autoEnabled;
    activePointerId = null;
    accumulatorMs = 0;
    lastFrameMs = performance.now();
    syncUi();
  };

  const handleAutoToggle = (): void => {
    autoEnabled = !autoEnabled;
    if (autoEnabled && state.status !== 'gameover' && state.status !== 'won') {
      autoUsedThisRun = true;
      newBestThisRun = false;
      if (state.status === 'ready') {
        state = startGame(state);
        accumulatorMs = 0;
        lastFrameMs = performance.now();
      }
    }
    context.audio.vibrate(6);
    syncUi();
  };

  const handleSpeedSelect = (nextSpeed: SnakeSpeedMultiplier): void => {
    if (speedMultiplier === nextSpeed) {
      return;
    }
    const prevSpeed = speedMultiplier;
    speedMultiplier = nextSpeed;
    accumulatorMs = Math.min(
      accumulatorMs,
      computeEffectiveTickMs(state.tickMs, speedMultiplier),
    );
    speedButtons.get(prevSpeed)?.setAttribute('aria-pressed', 'false');
    speedButtons.get(nextSpeed)?.setAttribute('aria-pressed', 'true');
    context.audio.vibrate(6);
  };

  const handleQueueToggle = (): void => {
    const nextQueue = toggleTurnQueue(state, turnQueue);
    if (nextQueue === turnQueue) {
      return;
    }
    turnQueue = nextQueue;
    context.audio.vibrate(6);
    syncUi();
  };

  const applyDirectionInput = (dir: Direction, suppressAudio = false): void => {
    const prevStatus = state.status;
    const prevTurnQueue = turnQueue;
    const result = applyDirectionWithQueue(state, turnQueue, dir, autoEnabled);
    state = result.state;
    turnQueue = result.turnQueue;

    if (result.outcome === 'ignored') {
      return;
    }

    if (result.outcome === 'staged') {
      context.audio.vibrate(6);
    } else if (result.outcome === 'turned') {
      if (!suppressAudio) {
        context.audio.playTurn();
        context.audio.vibrate(8);
      }
      if (prevStatus !== state.status) {
        lastFrameMs = performance.now();
      }
    }

    if (prevStatus !== state.status || prevTurnQueue !== turnQueue) {
      syncUi();
    }
  };

  const handlePauseToggle = (): void => {
    const next = togglePause(state);
    if (next !== state) {
      state = next;
      accumulatorMs = 0;
      lastFrameMs = performance.now();
      syncUi();
    }
  };

  const handlePrimaryAction = (): void => {
    if (state.status === 'ready') {
      state = startGame(state);
      accumulatorMs = 0;
      lastFrameMs = performance.now();
      syncUi();
    } else if (state.status === 'paused') {
      handlePauseToggle();
    } else if (state.status === 'gameover' || state.status === 'won') {
      resetGame(true);
    }
  };

  const handleKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }

    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const dir = KEY_TO_DIRECTION[key];
    if (dir) {
      e.preventDefault();
      if (
        state.status === 'gameover' ||
        state.status === 'won' ||
        (e.repeat && turnQueue.mode !== 'idle')
      ) {
        return;
      }
      applyDirectionInput(dir, e.repeat);
      return;
    }

    if (e.repeat) {
      if (key === 'Enter' && (e.target === queueBtn || e.target === autoBtn)) {
        e.preventDefault();
      }
      return;
    }

    if (key === 'q') {
      e.preventDefault();
      handleQueueToggle();
      return;
    }

    if (key === ' ' || key === 'p') {
      if (key === ' ' && isInteractiveTarget(e.target)) {
        return;
      }
      e.preventDefault();
      if (state.status === 'playing' || state.status === 'paused') {
        handlePauseToggle();
      } else {
        handlePrimaryAction();
      }
      return;
    }

    if (key === 'Enter') {
      if (state.status !== 'playing' && !isInteractiveTarget(e.target)) {
        e.preventDefault();
        handlePrimaryAction();
      }
      return;
    }

    if (key === 'r') {
      e.preventDefault();
      resetGame(true);
      return;
    }

    if (key === 'Escape' && state.status === 'playing') {
      e.preventDefault();
      state = pauseGame(state);
      syncUi();
    }
  };

  const handleBoardPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || !e.isPrimary) return;
    if (e.target instanceof Element && e.target.closest('button')) return;
    activePointerId = e.pointerId;
    swipeOriginX = e.clientX;
    swipeOriginY = e.clientY;
    try {
      boardFrame.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture.
    }
  };

  const handleBoardPointerMove = (e: PointerEvent): void => {
    if (activePointerId !== e.pointerId) return;
    const dx = e.clientX - swipeOriginX;
    const dy = e.clientY - swipeOriginY;
    if (
      Math.abs(dx) < SWIPE_THRESHOLD_PX &&
      Math.abs(dy) < SWIPE_THRESHOLD_PX
    ) {
      return;
    }
    const dir: Direction =
      Math.abs(dx) > Math.abs(dy)
        ? dx > 0
          ? 'right'
          : 'left'
        : dy > 0
          ? 'down'
          : 'up';
    // Reset anchor so a continuous drag smoothly turns corners.
    swipeOriginX = e.clientX;
    swipeOriginY = e.clientY;
    applyDirectionInput(dir);
  };

  const handleBoardPointerEnd = (e: PointerEvent): void => {
    if (activePointerId === e.pointerId) {
      activePointerId = null;
    }
  };

  const autoPause = (): void => {
    if (state.status === 'playing') {
      state = pauseGame(state);
      syncUi();
    }
  };

  const handleVisibilityChange = (): void => {
    if (document.hidden) {
      autoPause();
    }
  };

  const measureBoard = (): void => {
    cssSize = resizeCanvas(canvas, boardFrame);
    if (ctx && cssSize > 0) {
      renderSnakeBoard(ctx, state, cssSize, performance.now());
    }
  };

  const tick = (nowMs: number): void => {
    const dt = Math.min(MAX_FRAME_DT_MS, Math.max(0, nowMs - lastFrameMs));
    lastFrameMs = nowMs;

    if (state.status === 'playing') {
      accumulatorMs += dt;
      let frameOutcome: 'ate' | 'won' | 'gameover' | null = null;
      while (state.status === 'playing') {
        const effectiveTickMs = computeEffectiveTickMs(
          state.tickMs,
          speedMultiplier,
        );
        if (accumulatorMs < effectiveTickMs) {
          break;
        }
        accumulatorMs -= effectiveTickMs;
        const result = autoEnabled
          ? stepSnakeAuto(state, config)
          : stepSnake(state, config);
        state = result.state;

        if (result.outcome !== 'idle' && result.outcome !== 'moved') {
          frameOutcome = result.outcome;
          if (result.outcome !== 'ate') {
            turnQueue = IDLE_TURN_QUEUE;
          }
        }
      }

      if (frameOutcome !== null) {
        applyScoreReport();
        if (frameOutcome === 'won') {
          context.audio.playWin();
          context.audio.vibrate([20, 40, 20, 40, 40]);
        } else if (frameOutcome === 'gameover') {
          context.audio.playGameOver();
          context.audio.vibrate([45, 35, 65]);
        } else {
          context.audio.playEat();
          context.audio.vibrate(14);
        }
        syncUi();
      }
    }

    if (ctx && cssSize > 0) {
      renderSnakeBoard(ctx, state, cssSize, nowMs);
    }
    rafId = window.requestAnimationFrame(tick);
  };

  // Blur pointer-clicked HUD controls so Space/Enter keep controlling Pause and Play Again.
  const wireClickBlur = (
    btn: HTMLButtonElement,
    onActivate: () => void,
  ): void => {
    btn.addEventListener(
      'click',
      (e: MouseEvent) => {
        onActivate();
        if (e.detail > 0 && document.activeElement === btn) {
          btn.blur();
        }
      },
      listenerOpts,
    );
  };

  // Wire listeners with AbortController for clean teardown.
  actionBtn.addEventListener('click', handlePrimaryAction, listenerOpts);
  wireClickBlur(autoBtn, handleAutoToggle);
  for (const [speed, btn] of speedButtons) {
    wireClickBlur(btn, () => {
      handleSpeedSelect(speed);
    });
  }
  pauseBtn.addEventListener('click', handlePauseToggle, listenerOpts);
  window.addEventListener('keydown', handleKeyDown, listenerOpts);
  window.addEventListener('blur', autoPause, listenerOpts);
  window.addEventListener('pointerup', handleBoardPointerEnd, listenerOpts);
  window.addEventListener('pointercancel', handleBoardPointerEnd, listenerOpts);
  document.addEventListener(
    'visibilitychange',
    handleVisibilityChange,
    listenerOpts,
  );
  boardFrame.addEventListener(
    'pointerdown',
    handleBoardPointerDown,
    listenerOpts,
  );
  boardFrame.addEventListener(
    'pointermove',
    handleBoardPointerMove,
    listenerOpts,
  );
  boardFrame.addEventListener(
    'lostpointercapture',
    handleBoardPointerEnd,
    listenerOpts,
  );

  const resizeObserver = new ResizeObserver(measureBoard);
  resizeObserver.observe(boardSlot);

  syncUi();
  measureBoard();
  rafId = window.requestAnimationFrame(tick);

  return {
    unmount(): void {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      abortController.abort();
    },
  };
}
