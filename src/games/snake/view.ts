import './snake.css';

import {
  createControlsHint,
  createStat,
  createSvgIcon,
  el,
  isInteractiveControl,
} from '../../lib/dom';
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
  const root = el('div', 'game-root snake-root');

  // HUD
  const hud = el('div', 'game-hud');
  const stats = el('div', 'game-stats');
  const scoreStat = createStat('Score', 'snake-score');
  const bestStat = createStat('Best', 'snake-best', String(highScore));
  stats.append(scoreStat.root, bestStat.root);

  const hudActions = el('div', 'game-hud-actions');

  const autoBtn = el('button', 'icon-btn', 'Auto');
  autoBtn.type = 'button';
  autoBtn.id = 'snake-auto-btn';
  autoBtn.setAttribute('aria-label', 'Auto mode');
  autoBtn.title = 'Toggle Auto mode (disables high score for this run)';

  const pauseBtn = el('button', 'icon-btn', 'Pause');
  pauseBtn.type = 'button';
  pauseBtn.id = 'snake-pause-btn';
  hudActions.append(autoBtn, pauseBtn);
  hud.append(stats, hudActions);

  // Speed selector (1× / 2× / 5× / 10×, shown only while Auto mode is enabled)
  const speedBar = el('div', 'snake-speed-bar');
  speedBar.setAttribute('role', 'group');
  speedBar.setAttribute('aria-label', 'Auto mode speed');
  speedBar.hidden = true;

  const speedLabel = el('span', 'snake-speed-label', 'Speed');
  speedLabel.setAttribute('aria-hidden', 'true');

  const speedOptions = el('div', 'segmented');
  const speedButtons = new Map<SnakeSpeedMultiplier, HTMLButtonElement>();
  for (const speed of SNAKE_SPEED_MULTIPLIERS) {
    const btn = el('button', 'segmented-btn snake-speed-btn', `${speed}×`);
    btn.type = 'button';
    btn.id = `snake-speed-${speed}`;
    btn.dataset['speed'] = String(speed);
    btn.setAttribute('aria-label', `${speed}× speed`);
    btn.setAttribute('aria-pressed', String(speed === speedMultiplier));
    speedButtons.set(speed, btn);
    speedOptions.append(btn);
  }
  speedBar.append(speedLabel, speedOptions);

  // Board
  const boardSlot = el('div', 'game-board-slot');
  const boardFrame = el('div', 'game-board-frame snake-board-frame');

  const canvas = el('canvas', 'snake-canvas');
  canvas.setAttribute('aria-label', 'Snake game board');
  const ctx = canvas.getContext('2d');

  // Overlay
  const overlay = el('div', 'game-overlay snake-overlay');
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');

  const overlayInner = el('div', 'game-overlay-inner');
  const overlayTitle = el('h2', 'game-overlay-title');
  const overlayScore = el('p', 'game-overlay-meta');
  const overlayBadge = el('span', 'pill-badge', 'New Best');

  const actionBtn = el('button', 'primary-btn snake-action-btn');
  actionBtn.type = 'button';
  actionBtn.id = 'snake-action-btn';

  const overlayHint = createControlsHint(
    'Swipe or D-pad • 2× Queue • Auto (override anytime)',
    'Arrows or WASD • Q queue pair • Auto (override anytime) • Space pause',
    'snake-overlay-hint',
  );

  overlayInner.append(
    overlayTitle,
    overlayScore,
    overlayBadge,
    actionBtn,
    overlayHint,
  );
  overlay.append(overlayInner);
  boardFrame.append(canvas, overlay);
  boardSlot.append(boardFrame);

  // D-pad
  const dpad = el('div', 'snake-dpad');
  dpad.setAttribute('aria-label', 'Direction controls');

  let pressedDpad: { btn: HTMLButtonElement; pointerId: number } | null = null;
  const clearDpadPress = (): void => {
    if (pressedDpad !== null) {
      pressedDpad.btn.classList.remove('is-pressed');
      pressedDpad = null;
    }
  };

  const queueBtn = el('button', 'snake-dpad-btn snake-dpad-queue');
  queueBtn.type = 'button';
  queueBtn.id = 'dpad-queue';
  queueBtn.setAttribute('aria-pressed', 'false');

  const queueIdleEl = el('span', 'snake-dpad-queue-idle', '2×');
  queueIdleEl.setAttribute('aria-hidden', 'true');

  const queueSlotsEl = el('span', 'snake-dpad-queue-slots');
  queueSlotsEl.setAttribute('aria-hidden', 'true');
  queueSlotsEl.hidden = true;

  const queueSlotFirstEl = el('span', 'snake-dpad-queue-slot', '·');
  queueSlotsEl.append(
    queueSlotFirstEl,
    el('span', 'snake-dpad-queue-slot', '·'),
  );

  queueBtn.append(
    queueIdleEl,
    queueSlotsEl,
    el('span', 'snake-dpad-queue-label', 'Queue'),
  );
  dpad.append(queueBtn);

  const dpadDirByBtn = new Map<HTMLButtonElement, Direction>();
  for (const dir of ['up', 'left', 'down', 'right'] as const) {
    const btn = el('button', `snake-dpad-btn snake-dpad-${dir}`);
    btn.type = 'button';
    btn.id = `dpad-${dir}`;
    btn.setAttribute('aria-label', `Move ${dir}`);
    btn.append(createSvgIcon(ARROW_PATHS[dir], 2.4));
    dpadDirByBtn.set(btn, dir);
    dpad.append(btn);
  }

  root.append(hud, speedBar, boardSlot, dpad);
  container.replaceChildren(root);

  const syncUi = (): void => {
    scoreStat.valueEl.textContent = String(state.score);
    bestStat.valueEl.textContent = String(highScore);
    bestStat.valueEl.classList.toggle('is-best', newBestThisRun);
    bestStat.root.classList.toggle('is-disabled', autoUsedThisRun);
    bestStat.root.title = autoUsedThisRun
      ? 'High score disabled after using Auto mode'
      : '';

    const isPlaying = state.status === 'playing';
    const isPaused = state.status === 'paused';
    const isReady = state.status === 'ready';
    autoBtn.setAttribute('aria-pressed', String(autoEnabled));
    speedBar.hidden = !autoEnabled;
    pauseBtn.disabled = !isPlaying && !isPaused;
    pauseBtn.textContent = isPaused ? 'Resume' : 'Pause';
    pauseBtn.setAttribute(
      'aria-label',
      isPaused ? 'Resume game' : 'Pause game',
    );

    const isQueueActive = turnQueue.mode !== 'idle';
    const stagedDir = turnQueue.mode === 'staged' ? turnQueue.first : null;
    queueBtn.disabled = !isPlaying && !isReady && !isQueueActive;
    if (queueBtn.disabled && pressedDpad?.btn === queueBtn) {
      clearDpadPress();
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
    for (const [btn, dir] of dpadDirByBtn) {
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
      overlayBadge.className = 'pill-badge';
      overlayBadge.textContent = 'New Best';
    } else if (isEndOverlay && autoUsedThisRun) {
      overlayBadge.hidden = false;
      overlayBadge.className = 'pill-badge is-muted';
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

  const currentTickMs = (): number =>
    computeEffectiveTickMs(state.tickMs, autoEnabled ? speedMultiplier : 1);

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
    accumulatorMs = Math.min(accumulatorMs, currentTickMs());
    context.audio.vibrate(6);
    syncUi();
  };

  const handleSpeedSelect = (nextSpeed: SnakeSpeedMultiplier): void => {
    if (speedMultiplier === nextSpeed) {
      return;
    }
    const prevSpeed = speedMultiplier;
    speedMultiplier = nextSpeed;
    accumulatorMs = Math.min(accumulatorMs, currentTickMs());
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
      if (key === ' ' && isInteractiveControl(e.target)) {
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
      if (state.status !== 'playing' && !isInteractiveControl(e.target)) {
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

  const handlePointerEnd = (e: PointerEvent): void => {
    if (activePointerId === e.pointerId) {
      activePointerId = null;
    }
    if (pressedDpad?.pointerId === e.pointerId) {
      clearDpadPress();
    }
  };

  const autoPause = (): void => {
    if (state.status === 'playing') {
      state = pauseGame(state);
      syncUi();
    }
  };

  const handleWindowBlur = (): void => {
    clearDpadPress();
    autoPause();
  };

  const handleVisibilityChange = (): void => {
    if (document.hidden) {
      autoPause();
    }
  };

  const getDpadButton = (
    target: EventTarget | null,
  ): HTMLButtonElement | null =>
    target instanceof Element
      ? target.closest<HTMLButtonElement>('button.snake-dpad-btn')
      : null;

  const activateDpadButton = (btn: HTMLButtonElement): void => {
    if (btn === queueBtn) {
      handleQueueToggle();
      return;
    }
    const dir = dpadDirByBtn.get(btn);
    if (dir) {
      applyDirectionInput(dir);
    }
  };

  const handleDpadPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || !e.isPrimary) return;
    const btn = getDpadButton(e.target);
    if (!btn || btn.disabled) return;
    e.preventDefault();
    clearDpadPress();
    pressedDpad = { btn, pointerId: e.pointerId };
    btn.classList.add('is-pressed');
    activateDpadButton(btn);
  };

  const handleDpadPointerOut = (e: PointerEvent): void => {
    if (pressedDpad?.pointerId !== e.pointerId) return;
    const { btn } = pressedDpad;
    if (
      e.target instanceof Node &&
      btn.contains(e.target) &&
      !(e.relatedTarget instanceof Node && btn.contains(e.relatedTarget))
    ) {
      clearDpadPress();
    }
  };

  // Support keyboard/screen-reader activation without double-firing on pointerdown.
  const handleDpadClick = (e: MouseEvent): void => {
    if (e.detail !== 0) return;
    const btn = getDpadButton(e.target);
    if (btn && !btn.disabled) {
      activateDpadButton(btn);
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
        const effectiveTickMs = currentTickMs();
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
  dpad.addEventListener('pointerdown', handleDpadPointerDown, listenerOpts);
  dpad.addEventListener('pointerout', handleDpadPointerOut, listenerOpts);
  dpad.addEventListener('click', handleDpadClick, listenerOpts);
  window.addEventListener('keydown', handleKeyDown, listenerOpts);
  window.addEventListener('blur', handleWindowBlur, listenerOpts);
  window.addEventListener('pointerup', handlePointerEnd, listenerOpts);
  window.addEventListener('pointercancel', handlePointerEnd, listenerOpts);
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
    handlePointerEnd,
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
