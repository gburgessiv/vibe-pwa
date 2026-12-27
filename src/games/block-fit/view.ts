import './block-fit.css';

import {
  createControlsHint,
  createStat,
  el,
  isInteractiveControl,
  isTextInput,
} from '../../lib/dom.ts';
import { createRng, randomSeed } from '../../lib/rng.ts';
import type { GameContext, GameHandle } from '../types.ts';
import {
  canPlace,
  cellIndex,
  computeDragPlacement,
  createInitialState,
  getClearPreview,
  placePiece,
} from './engine.ts';
import {
  BOARD_SIZE,
  TRAY_SIZE,
  type BlockFitState,
  type BlockShape,
} from './types.ts';

const TAP_THRESHOLD_PX = 6;
const CLEAR_ANIM_MS = 230;
const KEY_DELTAS: Record<string, readonly [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  w: [-1, 0],
  s: [1, 0],
  a: [0, -1],
  d: [0, 1],
};

interface DragSession {
  pointerId: number;
  slotIndex: number;
  shape: BlockShape;
  isTouch: boolean;
  startX: number;
  startY: number;
  moved: boolean;
  target: { readonly row: number; readonly col: number } | null;
}

function buildShapeGrid(shape: BlockShape, cellPx?: number): HTMLElement {
  const grid = el('div', 'bf-mini-grid');
  grid.style.setProperty('--cols', String(shape.width));
  grid.style.setProperty('--rows', String(shape.height));
  if (cellPx !== undefined) {
    grid.style.setProperty('--bf-mini-cell', `${cellPx}px`);
  }
  for (const { row, col } of shape.cells) {
    const cell = el('div', 'bf-mini-cell');
    cell.style.gridArea = `${row + 1} / ${col + 1}`;
    cell.dataset['color'] = String(shape.color);
    grid.append(cell);
  }
  return grid;
}

export function mountBlockFit(
  container: HTMLElement,
  context: GameContext,
): GameHandle {
  const abortController = new AbortController();
  const opts = { signal: abortController.signal };

  const rng = createRng(randomSeed());
  let state: BlockFitState = createInitialState(rng);
  let highScore = context.getHighScore();
  let isNewBest = false;
  let selectedSlot: number | null = null;
  let cursorRow = 4;
  let cursorCol = 4;
  let keyboardActive = false;
  let drag: DragSession | null = null;
  let clearTimer: number | null = null;
  const renderedShapes: (BlockShape | null)[] = [];

  // DOM skeleton
  const root = el('div', 'game-root bf-root');

  const hud = el('div', 'game-hud');
  const stats = el('div', 'game-stats');
  const scoreStat = createStat('Score', 'bf-score');
  const bestStat = createStat('Best', 'bf-best', String(highScore));
  const scoreValue = scoreStat.valueEl;
  const bestValue = bestStat.valueEl;
  stats.append(scoreStat.root, bestStat.root);

  const newBtn = el('button', 'icon-btn', 'New');
  newBtn.type = 'button';
  newBtn.id = 'bf-new-btn';
  hud.append(stats, newBtn);

  const boardSlot = el('div', 'game-board-slot');
  const boardFrame = el('div', 'game-board-frame bf-board-frame');
  const gridEl = el('div', 'bf-grid');
  gridEl.setAttribute('role', 'grid');
  gridEl.setAttribute('aria-label', 'Block Fit 10 by 10 board');

  const cellEls: HTMLElement[] = [];
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      const cell = el('div', 'bf-cell');
      cell.dataset['row'] = String(r);
      cell.dataset['col'] = String(c);
      cellEls.push(cell);
      gridEl.append(cell);
    }
  }

  const overlay = el('div', 'game-overlay');
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  overlay.hidden = true;
  const overlayInner = el('div', 'game-overlay-inner');
  const overlayTitle = el('h2', 'game-overlay-title', 'No More Moves');
  const overlayMeta = el('p', 'game-overlay-meta', 'Score 0');
  const overlayBadge = el('span', 'pill-badge', 'New Best');
  overlayBadge.hidden = true;
  const playAgainBtn = el('button', 'primary-btn', 'Play Again');
  playAgainBtn.type = 'button';
  playAgainBtn.id = 'bf-play-again-btn';
  overlayInner.append(overlayTitle, overlayMeta, overlayBadge, playAgainBtn);
  overlay.append(overlayInner);

  boardFrame.append(gridEl, overlay);
  boardSlot.append(boardFrame);

  const trayEl = el('div', 'bf-tray');
  trayEl.setAttribute('aria-label', 'Available pieces');
  const slotEls: HTMLButtonElement[] = [];
  for (let i = 0; i < TRAY_SIZE; i += 1) {
    const slot = el('button', 'bf-slot');
    slot.type = 'button';
    slot.dataset['slot'] = String(i);
    slot.setAttribute('aria-label', `Piece ${i + 1}`);
    slotEls.push(slot);
    trayEl.append(slot);
  }

  const ghostEl = el('div', 'bf-drag-ghost');
  ghostEl.hidden = true;

  const hintText = createControlsHint(
    'Drag pieces onto the grid or tap to place',
    'Drag or 1–3 pick • Arrows move • Enter place • R restart',
  );

  root.append(hud, boardSlot, trayEl, hintText, ghostEl);
  container.replaceChildren(root);

  const clearAnimTimer = (): void => {
    if (clearTimer !== null) {
      window.clearTimeout(clearTimer);
      clearTimer = null;
    }
  };

  const firstAvailableSlot = (): number | null => {
    const i = state.tray.findIndex(Boolean);
    return i >= 0 ? i : null;
  };

  const getSelectedShape = (): BlockShape | null =>
    selectedSlot !== null ? (state.tray[selectedSlot] ?? null) : null;

  const clampCursorToShape = (shape: BlockShape | null): void => {
    const maxRow = shape ? BOARD_SIZE - shape.height : BOARD_SIZE - 1;
    const maxCol = shape ? BOARD_SIZE - shape.width : BOARD_SIZE - 1;
    cursorRow = Math.max(0, Math.min(maxRow, cursorRow));
    cursorCol = Math.max(0, Math.min(maxCol, cursorCol));
  };

  const renderBoard = (): void => {
    const selectedShape = getSelectedShape();
    const preview = drag?.moved
      ? drag.target
        ? { shape: drag.shape, row: drag.target.row, col: drag.target.col }
        : null
      : keyboardActive && selectedShape
        ? { shape: selectedShape, row: cursorRow, col: cursorCol }
        : null;

    const previewCells = new Set<number>();
    const clearedPreview = preview
      ? getClearPreview(state.board, preview.shape, preview.row, preview.col)
      : null;
    if (preview && clearedPreview) {
      for (const offset of preview.shape.cells) {
        previewCells.add(
          cellIndex(preview.row + offset.row, preview.col + offset.col),
        );
      }
    }

    const clearing = clearTimer !== null ? state.lastCleared : null;

    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        const idx = cellIndex(r, c);
        const cell = cellEls[idx];
        if (!cell) continue;
        const boardVal = state.board[idx] ?? 0;

        if (boardVal > 0) {
          cell.dataset['color'] = String(boardVal);
          cell.classList.remove('is-preview-valid');
        } else if (preview && previewCells.has(idx)) {
          cell.dataset['color'] = String(preview.shape.color);
          cell.classList.add('is-preview-valid');
        } else {
          delete cell.dataset['color'];
          cell.classList.remove('is-preview-valid');
        }

        cell.classList.toggle(
          'is-preview-clear',
          clearedPreview !== null &&
            (clearedPreview.rows.includes(r) ||
              clearedPreview.cols.includes(c)),
        );
        cell.classList.toggle(
          'is-cursor',
          keyboardActive &&
            !state.gameOver &&
            r === cursorRow &&
            c === cursorCol,
        );
        cell.classList.toggle(
          'is-clearing',
          clearing !== null &&
            (clearing.rows.includes(r) || clearing.cols.includes(c)),
        );
      }
    }
  };

  const renderTray = (): void => {
    for (let i = 0; i < TRAY_SIZE; i += 1) {
      const slotEl = slotEls[i];
      if (!slotEl) continue;
      const shape = state.tray[i] ?? null;
      slotEl.classList.toggle(
        'is-selected',
        selectedSlot === i && !drag?.moved,
      );
      slotEl.classList.toggle(
        'is-dragging',
        drag?.moved === true && drag.slotIndex === i,
      );
      slotEl.disabled = !shape || state.gameOver;
      if (renderedShapes[i] !== shape) {
        renderedShapes[i] = shape;
        if (!shape) {
          slotEl.replaceChildren();
          slotEl.setAttribute('aria-label', `Piece ${i + 1}, empty`);
        } else {
          slotEl.replaceChildren(buildShapeGrid(shape));
          slotEl.setAttribute(
            'aria-label',
            `Piece ${i + 1}, ${shape.width} by ${shape.height}`,
          );
        }
      }
    }
  };

  const renderHud = (): void => {
    scoreValue.textContent = String(state.score);
    bestValue.textContent = String(highScore);
    overlay.hidden = !state.gameOver;
    if (state.gameOver) {
      overlayMeta.textContent = `Score ${state.score}`;
      overlayBadge.hidden = !isNewBest;
    }
  };

  const renderAll = (): void => {
    renderHud();
    renderTray();
    renderBoard();
  };

  const getSlotFromTarget = (
    target: EventTarget | null,
  ): {
    slotEl: HTMLButtonElement;
    slotIndex: number;
    shape: BlockShape;
  } | null => {
    const slotEl =
      target instanceof Element
        ? target.closest<HTMLButtonElement>('.bf-slot')
        : null;
    if (!slotEl || slotEl.disabled) return null;
    const slotIndex = Number(slotEl.dataset['slot']);
    const shape = Number.isInteger(slotIndex)
      ? (state.tray[slotIndex] ?? null)
      : null;
    return shape ? { slotEl, slotIndex, shape } : null;
  };

  const selectSlot = (slotIndex: number, fromKeyboard: boolean): void => {
    const shape = state.tray[slotIndex] ?? null;
    if (!shape) return;
    selectedSlot = slotIndex;
    clampCursorToShape(shape);
    keyboardActive = fromKeyboard;
    renderTray();
    renderBoard();
  };

  const clearDragSession = (): DragSession | null => {
    if (!drag) return null;
    const session = drag;
    drag = null;
    const slotEl = slotEls[session.slotIndex];
    try {
      if (slotEl?.hasPointerCapture(session.pointerId)) {
        slotEl.releasePointerCapture(session.pointerId);
      }
    } catch {
      // Ignore synthetic events without active capture support.
    }
    ghostEl.hidden = true;
    ghostEl.replaceChildren();
    return session;
  };

  const commitPlace = (
    slotIndex: number,
    row: number,
    col: number,
  ): boolean => {
    const next = placePiece(state, slotIndex, row, col, rng);
    if (next === state) {
      return false;
    }
    const wasGameOver = state.gameOver;
    state = next;
    const report = context.reportScore(state.score);
    highScore = report.highScore;
    if (report.isNewBest) {
      isNewBest = true;
    }

    if (state.tray[slotIndex] === null) {
      selectedSlot = firstAvailableSlot();
    }
    clampCursorToShape(getSelectedShape());

    const totalCleared =
      state.lastCleared.rows.length + state.lastCleared.cols.length;
    clearAnimTimer();
    if (totalCleared > 0) {
      clearTimer = window.setTimeout(() => {
        clearTimer = null;
        renderBoard();
      }, CLEAR_ANIM_MS);
    }

    if (state.gameOver) {
      context.audio.playGameOver();
      context.audio.vibrate([24, 30, 24]);
    } else if (totalCleared > 0) {
      context.audio.playEat();
      context.audio.vibrate(12);
    } else {
      context.audio.playTurn();
      context.audio.vibrate(6);
    }
    renderAll();
    if (!wasGameOver && state.gameOver) {
      playAgainBtn.focus({ preventScroll: true });
    }
    return true;
  };

  const restart = (): void => {
    clearAnimTimer();
    clearDragSession();
    state = createInitialState(rng);
    isNewBest = false;
    selectedSlot = null;
    cursorRow = 4;
    cursorCol = 4;
    keyboardActive = false;
    if (document.activeElement === newBtn) {
      newBtn.blur();
    }
    renderAll();
  };

  // Delegated tray pointer drag + tap-to-select
  trayEl.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      if (e.button !== 0 || !e.isPrimary || state.gameOver) return;
      const hit = getSlotFromTarget(e.target);
      if (!hit) return;

      e.preventDefault();
      clearDragSession();

      drag = {
        pointerId: e.pointerId,
        slotIndex: hit.slotIndex,
        shape: hit.shape,
        isTouch: e.pointerType === 'touch',
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        target: null,
      };

      try {
        hit.slotEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic events without active capture support.
      }
      selectSlot(hit.slotIndex, false);
    },
    opts,
  );

  // Keyboard/programmatic activation on tray slot buttons
  trayEl.addEventListener(
    'click',
    (e: MouseEvent) => {
      if (state.gameOver || drag) return;
      const hit = getSlotFromTarget(e.target);
      if (!hit) return;
      selectSlot(hit.slotIndex, e.detail === 0);
    },
    opts,
  );

  const finishDrag = (e: PointerEvent, commit: boolean): void => {
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (commit && e.pointerType === 'mouse' && e.button !== 0) return;
    const session = clearDragSession();
    if (!session) return;

    if (
      commit &&
      session.moved &&
      session.target !== null &&
      state.tray[session.slotIndex] === session.shape &&
      commitPlace(session.slotIndex, session.target.row, session.target.col)
    ) {
      return;
    }
    renderTray();
    renderBoard();
  };

  window.addEventListener(
    'pointermove',
    (e: PointerEvent) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      if (!drag.isTouch && e.buttons === 0) {
        finishDrag(e, false);
        return;
      }
      const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (!drag.moved && dist <= TAP_THRESHOLD_PX) {
        return;
      }
      const justStarted = !drag.moved;
      drag.moved = true;

      const placement = computeDragPlacement(
        gridEl.getBoundingClientRect(),
        drag.shape,
        e.clientX,
        e.clientY,
        drag.isTouch,
        state.board,
      );
      if (justStarted) {
        ghostEl.replaceChildren(
          buildShapeGrid(drag.shape, placement.ghostCellPx),
        );
        ghostEl.hidden = false;
        renderTray();
      }
      ghostEl.style.transform = `translate3d(${placement.ghostLeft}px, ${placement.ghostTop}px, 0)`;
      drag.target = placement.target;
      renderBoard();
    },
    opts,
  );
  window.addEventListener(
    'pointerup',
    (e: PointerEvent) => {
      finishDrag(e, true);
    },
    opts,
  );
  window.addEventListener(
    'pointercancel',
    (e: PointerEvent) => {
      finishDrag(e, false);
    },
    opts,
  );
  window.addEventListener(
    'blur',
    () => {
      if (clearDragSession()) {
        renderTray();
        renderBoard();
      }
    },
    opts,
  );

  // Tap board to place selected slot
  gridEl.addEventListener(
    'click',
    (e: MouseEvent) => {
      if (state.gameOver || drag || selectedSlot === null) return;
      const cell =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>('.bf-cell')
          : null;
      if (!cell) return;
      const row = Number(cell.dataset['row']);
      const col = Number(cell.dataset['col']);
      const shape = getSelectedShape();
      if (!shape || !Number.isInteger(row) || !Number.isInteger(col)) return;
      const wasKeyboard = keyboardActive;
      keyboardActive = false;
      if (canPlace(state.board, shape, row, col)) {
        commitPlace(selectedSlot, row, col);
      } else if (wasKeyboard) {
        renderBoard();
      }
    },
    opts,
  );

  newBtn.addEventListener('click', restart, opts);
  playAgainBtn.addEventListener('click', restart, opts);

  // Desktop keyboard controls
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTextInput(e.target)) return;

      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === 'r' && !e.repeat) {
        e.preventDefault();
        restart();
        return;
      }

      const focusedSlotEl =
        e.target instanceof Element
          ? e.target.closest<HTMLButtonElement>('.bf-slot')
          : null;
      const focusedSlotIndex = focusedSlotEl
        ? Number(focusedSlotEl.dataset['slot'])
        : null;
      const inSlot = focusedSlotEl !== null;

      if (isInteractiveControl(e.target) && !inSlot) {
        return;
      }
      if (state.gameOver) return;

      if (key === '1' || key === '2' || key === '3') {
        const slotIndex = Number(key) - 1;
        if (state.tray[slotIndex]) {
          e.preventDefault();
          clearDragSession();
          if (inSlot && focusedSlotIndex !== slotIndex) {
            slotEls[slotIndex]?.focus({ preventScroll: true });
          }
          selectSlot(slotIndex, true);
        }
        return;
      }

      const delta = KEY_DELTAS[key];
      if (delta) {
        e.preventDefault();
        clearDragSession();
        keyboardActive = true;
        if (selectedSlot === null) {
          selectedSlot = firstAvailableSlot();
        }
        cursorRow += delta[0];
        cursorCol += delta[1];
        clampCursorToShape(getSelectedShape());
        renderTray();
        renderBoard();
        return;
      }

      if ((key === 'Enter' || key === ' ') && selectedSlot !== null) {
        // When focused on a different slot button, let native click select it instead of placing.
        if (inSlot && (!keyboardActive || focusedSlotIndex !== selectedSlot)) {
          return;
        }
        e.preventDefault();
        if (clearDragSession()) {
          renderTray();
        }
        if (!keyboardActive) {
          keyboardActive = true;
          clampCursorToShape(getSelectedShape());
          renderBoard();
          return;
        }
        commitPlace(selectedSlot, cursorRow, cursorCol);
      }
    },
    opts,
  );

  renderAll();

  return {
    unmount(): void {
      clearAnimTimer();
      clearDragSession();
      abortController.abort();
    },
  };
}
