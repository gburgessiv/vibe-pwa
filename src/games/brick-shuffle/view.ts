import './brick-shuffle.css';

import {
  createControlsHint,
  createStat,
  createSvgIcon,
  el,
  isInteractiveControl,
} from '../../lib/dom.ts';
import type { GameContext, GameHandle } from '../types.ts';
import {
  createInitialState,
  getSlideBounds,
  moveBlock,
  resetState,
  undoMove,
} from './engine.ts';
import { ENCODED_BOARD_RE } from './format.ts';
import { getPuzzle, PUZZLE_PACKS } from './puzzles/index.ts';
import { getHint } from './solver.ts';
import {
  BOARD_SIZE,
  type Block,
  type BrickMove,
  type BrickShuffleState,
  type Difficulty,
  type Orientation,
} from './types.ts';

const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];
const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};
const WIN_EXIT_DELAY_MS = 320;
const KEY_TO_MOVE: Record<string, { axis: Orientation; delta: -1 | 1 }> = {
  ArrowLeft: { axis: 'h', delta: -1 },
  ArrowRight: { axis: 'h', delta: 1 },
  ArrowUp: { axis: 'v', delta: -1 },
  ArrowDown: { axis: 'v', delta: 1 },
  a: { axis: 'h', delta: -1 },
  d: { axis: 'h', delta: 1 },
  w: { axis: 'v', delta: -1 },
  s: { axis: 'v', delta: 1 },
};

interface DragSession {
  pointerId: number;
  blockIndex: number;
  element: HTMLElement;
  isHoriz: boolean;
  cellPx: number;
  startClient: number;
  startCoord: number;
  minCoord: number;
  maxCoord: number;
  currentOffsetPx: number;
}

function createIcon(pathD: string): SVGElement {
  return createSvgIcon(pathD, 2.3);
}

function parseProgress(raw: string | null): Map<string, number> {
  const result = new Map<string, number>();
  if (!raw) return result;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return result;
    }
    for (const [key, value] of Object.entries(parsed)) {
      if (
        ENCODED_BOARD_RE.test(key) &&
        typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value > 0
      ) {
        result.set(key, value);
      }
    }
  } catch {
    // Ignore corrupt persisted progress.
  }
  return result;
}

function parseCursor(raw: string | null): {
  difficulty: Difficulty;
  index: number;
} {
  if (raw) {
    const match = /^(easy|medium|hard):(\d+)$/.exec(raw);
    if (match) {
      const diff = match[1] as Difficulty;
      const idx = Number(match[2]);
      const maxLen = PUZZLE_PACKS[diff].puzzles.length;
      if (Number.isSafeInteger(idx) && idx >= 0 && idx < maxLen) {
        return { difficulty: diff, index: idx };
      }
    }
  }
  return { difficulty: 'easy', index: 0 };
}

export function mountBrickShuffle(
  container: HTMLElement,
  context: GameContext,
): GameHandle {
  const abortController = new AbortController();
  const opts = { signal: abortController.signal };

  const progress = parseProgress(context.getData('progress'));
  let { difficulty, index } = parseCursor(context.getData('cursor'));
  let currentEncoded = '';
  let state: BrickShuffleState;
  let selectedIndex = 0;
  let activeHint: BrickMove | null = null;
  let drag: DragSession | null = null;
  let winTimer: number | null = null;
  let showOverlay = false;

  let brickElements: HTMLElement[] = [];

  // Root DOM
  const root = el('div', 'game-root bs-root');

  // Difficulty tabs
  const tabs = el('div', 'segmented');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Difficulty');
  const tabButtons = new Map<Difficulty, HTMLButtonElement>();
  for (const diff of DIFFICULTIES) {
    const btn = el('button', 'segmented-btn', DIFFICULTY_LABELS[diff]);
    btn.type = 'button';
    btn.id = `bs-tab-${diff}`;
    btn.setAttribute('role', 'tab');
    btn.addEventListener(
      'click',
      () => {
        if (difficulty !== diff) {
          loadPuzzle(diff, 0);
        }
      },
      opts,
    );
    tabButtons.set(diff, btn);
    tabs.append(btn);
  }

  // Controls & stats row
  const controlsRow = el('div', 'game-hud');
  const stepper = el('div', 'bs-stepper');
  const prevBtn = el('button', 'icon-btn bs-step-btn');
  prevBtn.type = 'button';
  prevBtn.id = 'bs-prev-btn';
  prevBtn.setAttribute('aria-label', 'Previous puzzle');
  prevBtn.append(createIcon('M15 18l-6-6 6-6'));

  const levelPill = el('button', 'icon-btn bs-level-pill');
  levelPill.type = 'button';
  levelPill.id = 'bs-level-pill';
  levelPill.setAttribute('aria-haspopup', 'dialog');
  levelPill.setAttribute('aria-controls', 'bs-level-picker');

  const nextBtn = el('button', 'icon-btn bs-step-btn');
  nextBtn.type = 'button';
  nextBtn.id = 'bs-next-btn';
  nextBtn.setAttribute('aria-label', 'Next puzzle');
  nextBtn.append(createIcon('M9 18l6-6-6-6'));
  stepper.append(prevBtn, levelPill, nextBtn);

  const stats = el('div', 'game-stats');
  const movesStat = createStat('Moves', 'bs-moves');
  const parStat = createStat('Par', 'bs-par');
  const movesValue = movesStat.valueEl;
  const parValue = parStat.valueEl;
  stats.append(movesStat.root, parStat.root);
  controlsRow.append(stepper, stats);

  // Board
  const boardSlot = el('div', 'game-board-slot');
  const boardFrame = el('div', 'game-board-frame bs-board-frame');

  const exitNotch = el('div', 'bs-exit-notch');
  exitNotch.setAttribute('aria-hidden', 'true');
  exitNotch.append(createIcon('M9 18l6-6-6-6'));

  const gridWell = el('div', 'bs-grid-well');
  const gridBg = el('div', 'bs-grid-bg');
  for (let i = 0; i < BOARD_SIZE * BOARD_SIZE; i += 1) {
    gridBg.append(el('div', 'bs-cell'));
  }

  const hintMarker = el('div', 'bs-hint-marker');
  hintMarker.hidden = true;
  gridWell.append(gridBg, hintMarker);

  // Win overlay (safe-centered inner wrapper)
  const overlay = el('div', 'game-overlay');
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  overlay.hidden = true;

  const overlayInner = el('div', 'game-overlay-inner');
  const overlayTitle = el('h2', 'game-overlay-title', 'Cleared!');
  const overlayMeta = el('p', 'game-overlay-meta');
  const overlayBadge = el('span', 'pill-badge is-accent', 'Optimal');
  const overlayActions = el('div', 'game-overlay-actions');

  const replayBtn = el('button', 'icon-btn', 'Replay');
  replayBtn.type = 'button';
  replayBtn.id = 'bs-replay-btn';
  const nextPuzzleBtn = el('button', 'primary-btn', 'Next Puzzle');
  nextPuzzleBtn.type = 'button';
  nextPuzzleBtn.id = 'bs-next-puzzle-btn';
  overlayActions.append(replayBtn, nextPuzzleBtn);
  overlayInner.append(overlayTitle, overlayMeta, overlayBadge, overlayActions);
  overlay.append(overlayInner);

  boardFrame.append(gridWell, exitNotch, overlay);
  boardSlot.append(boardFrame);

  // Bottom action bar
  const actions = el('div', 'bs-actions');
  const undoBtn = el('button', 'icon-btn', 'Undo');
  undoBtn.type = 'button';
  undoBtn.id = 'bs-undo-btn';
  const resetBtn = el('button', 'icon-btn', 'Reset');
  resetBtn.type = 'button';
  resetBtn.id = 'bs-reset-btn';
  const hintBtn = el('button', 'icon-btn', 'Hint');
  hintBtn.type = 'button';
  hintBtn.id = 'bs-hint-btn';
  actions.append(undoBtn, resetBtn, hintBtn);

  const hintText = createControlsHint(
    'Drag bricks to clear the lilac block',
    'Drag or select + Arrows • Z Undo • R Reset • H Hint',
  );

  // Level picker dialog (native top-layer modal provides focus trap & document inertness)
  const pickerDialog = el('dialog', 'bs-picker-dialog');
  pickerDialog.id = 'bs-level-picker';
  pickerDialog.setAttribute('aria-labelledby', 'bs-picker-title');

  const pickerHeader = el('div', 'bs-picker-header');
  const pickerTitleWrap = el('div', 'bs-picker-title-wrap');
  const pickerTitle = el('h2', 'bs-picker-title', 'Easy Puzzles');
  pickerTitle.id = 'bs-picker-title';
  const pickerSubtitle = el('p', 'bs-picker-subtitle');
  pickerTitleWrap.append(pickerTitle, pickerSubtitle);

  const pickerCloseBtn = el('button', 'icon-btn bs-picker-close');
  pickerCloseBtn.type = 'button';
  pickerCloseBtn.id = 'bs-picker-close';
  pickerCloseBtn.setAttribute('aria-label', 'Close level picker');
  pickerCloseBtn.append(createIcon('M18 6L6 18M6 6l12 12'));
  pickerHeader.append(pickerTitleWrap, pickerCloseBtn);

  const pickerGrid = el('div', 'bs-picker-grid');
  pickerDialog.append(pickerHeader, pickerGrid);

  root.append(tabs, controlsRow, boardSlot, actions, hintText, pickerDialog);
  container.replaceChildren(root);

  const countSolvedInPacks = (): number => {
    let total = 0;
    for (const diff of DIFFICULTIES) {
      const len = PUZZLE_PACKS[diff].puzzles.length;
      for (let i = 0; i < len; i += 1) {
        if (progress.has(getPuzzle(diff, i).encoded)) {
          total += 1;
        }
      }
    }
    return total;
  };

  const clearWinTimer = (): void => {
    if (winTimer !== null) {
      window.clearTimeout(winTimer);
      winTimer = null;
    }
  };

  const cancelActiveDrag = (): void => {
    if (!drag) return;
    const session = drag;
    drag = null;
    session.element.classList.remove('is-dragging');
    try {
      if (gridWell.hasPointerCapture(session.pointerId)) {
        gridWell.releasePointerCapture(session.pointerId);
      }
    } catch {
      // Ignore synthetic events without active capture support.
    }
  };

  const saveCursor = (): void => {
    context.setData('cursor', `${difficulty}:${index}`);
  };

  const recordWin = (): void => {
    const prev = progress.get(currentEncoded);
    if (prev === undefined || state.moves < prev) {
      progress.set(currentEncoded, state.moves);
      context.setData('progress', JSON.stringify(Object.fromEntries(progress)));
    }
    context.reportScore(countSolvedInPacks());
  };

  const applyBrickTransform = (
    brickEl: HTMLElement,
    block: Block,
    extraPx = 0,
    extraCells = 0,
  ): void => {
    const isHoriz = block.orientation === 'h';
    const spanX = isHoriz ? block.length : 1;
    const spanY = isHoriz ? 1 : block.length;
    const x = block.x + (isHoriz ? extraCells : 0);
    const y = block.y + (isHoriz ? 0 : extraCells);
    const pctX = (x / spanX) * 100;
    const pctY = (y / spanY) * 100;
    const tx =
      extraPx !== 0 && isHoriz ? `calc(${pctX}% + ${extraPx}px)` : `${pctX}%`;
    const ty =
      extraPx !== 0 && !isHoriz ? `calc(${pctY}% + ${extraPx}px)` : `${pctY}%`;
    brickEl.style.transform = `translate3d(${tx}, ${ty}, 0)`;
  };

  const renderHint = (): void => {
    if (!activeHint) {
      hintMarker.hidden = true;
      return;
    }
    const block = state.blocks[activeHint.blockIndex];
    if (!block) {
      hintMarker.hidden = true;
      return;
    }
    const unitPct = 100 / BOARD_SIZE;
    const targetX = block.orientation === 'h' ? activeHint.to : block.x;
    const targetY = block.orientation === 'v' ? activeHint.to : block.y;
    hintMarker.style.left = `${targetX * unitPct}%`;
    hintMarker.style.top = `${targetY * unitPct}%`;
    hintMarker.style.width = `${(block.orientation === 'h' ? block.length : 1) * unitPct}%`;
    hintMarker.style.height = `${(block.orientation === 'v' ? block.length : 1) * unitPct}%`;
    hintMarker.hidden = false;
  };

  const syncBricks = (exiting = false): void => {
    for (const [i, block] of state.blocks.entries()) {
      const brickEl = brickElements[i];
      if (!brickEl) continue;
      brickEl.classList.toggle(
        'is-selected',
        i === selectedIndex && !state.solved,
      );
      brickEl.classList.toggle('is-hinted', activeHint?.blockIndex === i);
      const isTargetExiting = exiting && i === 0;
      brickEl.classList.toggle('is-exiting', isTargetExiting);
      if (isTargetExiting) {
        applyBrickTransform(brickEl, block, 0, 1.15);
      } else if (drag?.blockIndex !== i) {
        applyBrickTransform(brickEl, block);
      }
    }
    renderHint();
  };

  const renderPicker = (): void => {
    const pack = PUZZLE_PACKS[difficulty];
    pickerTitle.textContent = `${DIFFICULTY_LABELS[difficulty]} Puzzles`;

    const fragment = document.createDocumentFragment();
    let solvedCount = 0;
    let activeTile: HTMLButtonElement | null = null;

    for (let i = 0; i < pack.puzzles.length; i += 1) {
      const puzzle = getPuzzle(difficulty, i);
      const best = progress.get(puzzle.encoded);
      const isSolved = best !== undefined;
      const isOptimal = best !== undefined && best <= puzzle.par;
      if (isSolved) {
        solvedCount += 1;
      }

      const tile = el('button', 'bs-picker-item', String(i + 1));
      tile.type = 'button';
      tile.dataset['index'] = String(i);
      if (isSolved) tile.classList.add('is-solved');
      if (isOptimal) tile.classList.add('is-optimal');
      if (i === index) {
        tile.classList.add('is-current');
        tile.setAttribute('aria-current', 'true');
        activeTile = tile;
      }
      tile.setAttribute(
        'aria-label',
        isOptimal
          ? `Puzzle ${i + 1}, solved optimally`
          : isSolved
            ? `Puzzle ${i + 1}, solved`
            : `Puzzle ${i + 1}`,
      );
      fragment.append(tile);
    }

    pickerSubtitle.textContent = `${solvedCount} / ${pack.puzzles.length} solved`;
    pickerGrid.replaceChildren(fragment);

    if (activeTile) {
      activeTile.scrollIntoView({ block: 'center' });
      activeTile.focus({ preventScroll: true });
    } else {
      pickerCloseBtn.focus({ preventScroll: true });
    }
  };

  const openPicker = (): void => {
    if (pickerDialog.open) return;
    if (drag) {
      cancelActiveDrag();
      syncBricks();
    }
    if (winTimer !== null) {
      clearWinTimer();
      showOverlay = true;
    }
    pickerDialog.showModal();
    syncUi();
    renderPicker();
  };

  const closePicker = (): void => {
    if (pickerDialog.open) {
      pickerDialog.close();
    }
  };

  const syncUi = (): void => {
    const pack = PUZZLE_PACKS[difficulty];
    const isPickerOpen = pickerDialog.open;
    for (const [diff, btn] of tabButtons.entries()) {
      btn.setAttribute('aria-selected', String(diff === difficulty));
    }

    levelPill.textContent = `${index + 1} / ${pack.puzzles.length}`;
    levelPill.setAttribute(
      'aria-label',
      `Choose puzzle, ${index + 1} of ${pack.puzzles.length}`,
    );
    levelPill.setAttribute('aria-expanded', String(isPickerOpen));
    prevBtn.disabled = index <= 0;
    nextBtn.disabled = index >= pack.puzzles.length - 1;

    movesValue.textContent = String(state.moves);
    parValue.textContent = String(state.par);
    const bestMoves = progress.get(currentEncoded);
    movesValue.classList.toggle(
      'is-optimal',
      bestMoves !== undefined && bestMoves <= state.par,
    );

    undoBtn.disabled = state.history.length === 0 || state.solved;
    hintBtn.disabled = state.solved;

    overlay.hidden = !showOverlay || isPickerOpen;
    gridWell.inert = showOverlay || isPickerOpen;
    if (overlay.hidden) return;
    const isOptimal = state.moves <= state.par;
    overlayMeta.textContent = `Moves ${state.moves} • Par ${state.par}`;
    overlayBadge.hidden = !isOptimal;
    nextPuzzleBtn.textContent =
      index < pack.puzzles.length - 1 ? 'Next Puzzle' : 'Done';
  };

  const commitMove = (blockIndex: number, targetCoord: number): void => {
    const nextState = moveBlock(state, blockIndex, targetCoord);
    if (nextState === state) {
      syncBricks();
      return;
    }
    state = nextState;
    activeHint = null;
    selectedIndex = blockIndex;

    if (state.solved) {
      recordWin();
      context.audio.playWin();
      context.audio.vibrate([18, 35, 22]);
      syncBricks(true);
      syncUi();
      clearWinTimer();
      winTimer = window.setTimeout(() => {
        winTimer = null;
        showOverlay = true;
        syncUi();
      }, WIN_EXIT_DELAY_MS);
    } else {
      context.audio.playTurn();
      context.audio.vibrate(6);
      syncBricks();
      syncUi();
    }
  };

  const buildBrickElements = (): void => {
    for (const brickEl of brickElements) {
      brickEl.remove();
    }
    brickElements = [];

    const unitPct = 100 / BOARD_SIZE;
    for (const [i, block] of state.blocks.entries()) {
      const brickEl = el('div', 'bs-brick');
      brickEl.setAttribute('role', 'button');
      brickEl.tabIndex = 0;
      brickEl.dataset['index'] = String(i);
      brickEl.dataset['kind'] =
        i === 0 ? 'target' : `${block.orientation}${block.length}`;
      brickEl.dataset['orientation'] = block.orientation;
      brickEl.style.width = `${(block.orientation === 'h' ? block.length : 1) * unitPct}%`;
      brickEl.style.height = `${(block.orientation === 'v' ? block.length : 1) * unitPct}%`;
      brickEl.setAttribute(
        'aria-label',
        i === 0
          ? 'Target lilac brick'
          : `${block.orientation === 'h' ? 'Horizontal' : 'Vertical'} brick`,
      );

      const face = el('div', 'bs-brick-face');
      if (i === 0) {
        const glyph = createIcon('M9 18l6-6-6-6');
        glyph.classList.add('bs-brick-glyph');
        face.append(glyph);
      } else {
        face.append(el('div', 'bs-brick-grain'));
      }
      brickEl.append(face);

      brickElements.push(brickEl);
      gridWell.append(brickEl);
    }
  };

  const getBrickFromTarget = (
    target: EventTarget | null,
  ): { index: number; element: HTMLElement } | null => {
    const element =
      target instanceof Element
        ? target.closest<HTMLElement>('.bs-brick')
        : null;
    if (!element) return null;
    const brickIndex = Number(element.dataset['index']);
    return Number.isInteger(brickIndex) && brickIndex >= 0
      ? { index: brickIndex, element }
      : null;
  };

  const finishDrag = (e: PointerEvent, commit: boolean): void => {
    if (!drag || drag.pointerId !== e.pointerId) return;
    const session = drag;
    cancelActiveDrag();
    if (!commit) {
      syncBricks();
      return;
    }
    const deltaCells =
      session.cellPx > 0
        ? Math.round(session.currentOffsetPx / session.cellPx)
        : 0;
    const targetCoord = Math.max(
      session.minCoord,
      Math.min(session.maxCoord, session.startCoord + deltaCells),
    );
    if (targetCoord !== session.startCoord) {
      commitMove(session.blockIndex, targetCoord);
    } else {
      syncBricks();
    }
  };

  // Delegated brick pointer & focus listeners (registered once on gridWell)
  gridWell.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      if (e.button !== 0 || !e.isPrimary || state.solved) return;
      const hit = getBrickFromTarget(e.target);
      if (!hit) return;
      const activeBlock = state.blocks[hit.index];
      if (!activeBlock) return;
      e.preventDefault();
      cancelActiveDrag();
      selectedIndex = hit.index;
      const bounds = getSlideBounds(state.blocks, hit.index);
      const isHoriz = activeBlock.orientation === 'h';
      drag = {
        pointerId: e.pointerId,
        blockIndex: hit.index,
        element: hit.element,
        isHoriz,
        cellPx: gridWell.getBoundingClientRect().width / BOARD_SIZE,
        startClient: isHoriz ? e.clientX : e.clientY,
        startCoord: isHoriz ? activeBlock.x : activeBlock.y,
        minCoord: bounds.min,
        maxCoord: bounds.max,
        currentOffsetPx: 0,
      };
      hit.element.classList.add('is-dragging');
      try {
        gridWell.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic events without active capture support.
      }
      hit.element.focus({ preventScroll: true });
      syncBricks();
    },
    opts,
  );

  gridWell.addEventListener(
    'pointermove',
    (e: PointerEvent) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const deltaPx = (drag.isHoriz ? e.clientX : e.clientY) - drag.startClient;
      const minPx = (drag.minCoord - drag.startCoord) * drag.cellPx;
      const maxPx = (drag.maxCoord - drag.startCoord) * drag.cellPx;
      const clamped = Math.max(minPx, Math.min(maxPx, deltaPx));
      drag.currentOffsetPx = clamped;
      const activeBlock = state.blocks[drag.blockIndex];
      if (activeBlock) {
        applyBrickTransform(drag.element, activeBlock, clamped);
      }
    },
    opts,
  );

  gridWell.addEventListener(
    'pointerup',
    (e: PointerEvent) => {
      finishDrag(e, true);
    },
    opts,
  );
  gridWell.addEventListener(
    'pointercancel',
    (e: PointerEvent) => {
      finishDrag(e, false);
    },
    opts,
  );
  gridWell.addEventListener(
    'lostpointercapture',
    (e: PointerEvent) => {
      finishDrag(e, false);
    },
    opts,
  );
  gridWell.addEventListener(
    'focusin',
    (e: FocusEvent) => {
      if (state.solved || drag) return;
      const hit = getBrickFromTarget(e.target);
      if (!hit) return;
      selectedIndex = hit.index;
      syncBricks();
    },
    opts,
  );

  const loadPuzzle = (nextDiff: Difficulty, nextIdx: number): void => {
    clearWinTimer();
    cancelActiveDrag();
    closePicker();
    difficulty = nextDiff;
    const pack = PUZZLE_PACKS[difficulty];
    index = Math.max(0, Math.min(pack.puzzles.length - 1, nextIdx));
    const puzzle = getPuzzle(difficulty, index);
    currentEncoded = puzzle.encoded;
    state = createInitialState(puzzle);
    selectedIndex = 0;
    activeHint = null;
    showOverlay = false;
    saveCursor();
    buildBrickElements();
    syncBricks();
    syncUi();
  };

  const stepPuzzle = (delta: -1 | 1): void => {
    const len = PUZZLE_PACKS[difficulty].puzzles.length;
    const next = index + delta;
    if (next >= 0 && next < len) {
      loadPuzzle(difficulty, next);
    }
  };

  const doUndo = (): void => {
    if (state.solved || state.history.length === 0) return;
    cancelActiveDrag();
    state = undoMove(state);
    activeHint = null;
    syncBricks();
    syncUi();
  };

  const doReset = (): void => {
    clearWinTimer();
    cancelActiveDrag();
    state = resetState(state);
    activeHint = null;
    showOverlay = false;
    syncBricks();
    syncUi();
  };

  const doHint = (): void => {
    if (state.solved) return;
    cancelActiveDrag();
    activeHint = getHint(state.blocks);
    if (activeHint) {
      selectedIndex = activeHint.blockIndex;
    }
    syncBricks();
  };

  // Wire controls
  levelPill.addEventListener('click', openPicker, opts);
  pickerCloseBtn.addEventListener('click', closePicker, opts);
  pickerGrid.addEventListener(
    'click',
    (e: MouseEvent) => {
      const tile =
        e.target instanceof Element
          ? e.target.closest<HTMLButtonElement>('.bs-picker-item')
          : null;
      if (!tile) return;
      const idx = Number(tile.dataset['index']);
      if (!Number.isInteger(idx) || idx < 0) return;
      if (idx === index) {
        closePicker();
        return;
      }
      loadPuzzle(difficulty, idx);
    },
    opts,
  );

  let pointerDownOnBackdrop = false;
  const isOutsideDialog = (e: PointerEvent | MouseEvent): boolean => {
    if (e.target !== pickerDialog) return false;
    const rect = pickerDialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };
  pickerDialog.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      pointerDownOnBackdrop = isOutsideDialog(e);
    },
    opts,
  );
  pickerDialog.addEventListener(
    'click',
    (e: MouseEvent) => {
      const shouldClose = pointerDownOnBackdrop && isOutsideDialog(e);
      pointerDownOnBackdrop = false;
      if (shouldClose) {
        closePicker();
      }
    },
    opts,
  );
  pickerDialog.addEventListener(
    'close',
    () => {
      if (pickerDialog.open) return;
      syncUi();
      levelPill.focus({ preventScroll: true });
    },
    opts,
  );
  prevBtn.addEventListener(
    'click',
    () => {
      stepPuzzle(-1);
    },
    opts,
  );
  nextBtn.addEventListener(
    'click',
    () => {
      stepPuzzle(1);
    },
    opts,
  );
  undoBtn.addEventListener('click', doUndo, opts);
  resetBtn.addEventListener('click', doReset, opts);
  hintBtn.addEventListener('click', doHint, opts);
  replayBtn.addEventListener('click', doReset, opts);
  nextPuzzleBtn.addEventListener(
    'click',
    () => {
      const len = PUZZLE_PACKS[difficulty].puzzles.length;
      if (index < len - 1) {
        stepPuzzle(1);
      } else {
        showOverlay = false;
        syncUi();
      }
    },
    opts,
  );

  // Desktop keyboard controls
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (pickerDialog.open) return;
      if (isInteractiveControl(e.target)) return;

      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const moveSpec = KEY_TO_MOVE[key];
      if (moveSpec) {
        const activeBlock = state.blocks[selectedIndex];
        if (
          activeBlock &&
          !state.solved &&
          activeBlock.orientation === moveSpec.axis
        ) {
          e.preventDefault();
          cancelActiveDrag();
          const cur =
            activeBlock.orientation === 'h' ? activeBlock.x : activeBlock.y;
          commitMove(selectedIndex, cur + moveSpec.delta);
        }
        return;
      }

      if (e.repeat) return;
      if (key === 'z') {
        e.preventDefault();
        doUndo();
      } else if (key === 'r') {
        e.preventDefault();
        doReset();
      } else if (key === 'h') {
        e.preventDefault();
        doHint();
      } else if (key === '[') {
        e.preventDefault();
        stepPuzzle(-1);
      } else if (key === ']') {
        e.preventDefault();
        stepPuzzle(1);
      }
    },
    opts,
  );

  // Initialize board
  loadPuzzle(difficulty, index);

  return {
    unmount(): void {
      clearWinTimer();
      abortController.abort();
      if (pickerDialog.open) {
        pickerDialog.close();
      }
    },
  };
}
