import './block-fit.css';

import { createRng } from '../../lib/rng.ts';
import type { GameContext, GameHandle } from '../types.ts';
import {
  canPlace,
  cellIndex,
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

const TOUCH_LIFT_PX = 70;
const TAP_THRESHOLD_PX = 6;
const CLEAR_ANIM_MS = 230;
const GRID_PAD_PX = 2;
const GRID_GAP_PX = 2;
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
  slotEl: HTMLButtonElement;
  shape: BlockShape;
  isTouch: boolean;
  startX: number;
  startY: number;
  moved: boolean;
  ghostWidth: number;
  ghostHeight: number;
  targetRow: number | null;
  targetCol: number | null;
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
  return (Date.now() ^ Math.floor(Math.random() * 0xffff_ffff)) >>> 0;
}

function isInteractiveControl(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('button, a, input, select, textarea') !== null
  );
}

function buildShapeGrid(shape: BlockShape, cellPx: number): HTMLElement {
  const grid = el('div', 'bf-mini-grid');
  grid.style.gridTemplateColumns = `repeat(${shape.width}, ${cellPx}px)`;
  grid.style.gridTemplateRows = `repeat(${shape.height}, ${cellPx}px)`;

  const occupied = new Set(shape.cells.map((c) => `${c.row}:${c.col}`));
  for (let r = 0; r < shape.height; r += 1) {
    for (let c = 0; c < shape.width; c += 1) {
      const cell = el('div', 'bf-mini-cell');
      if (occupied.has(`${r}:${c}`)) {
        cell.dataset['color'] = String(shape.color);
      }
      grid.append(cell);
    }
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
  const clearingIndices = new Set<number>();

  // DOM skeleton
  const root = el('div', 'bf-root');

  const hud = el('div', 'bf-hud');
  const stats = el('div', 'bf-stats');
  const scoreBox = el('div', 'bf-stat');
  const scoreValue = el('span', 'bf-stat-value', '0');
  scoreValue.id = 'bf-score';
  scoreBox.append(el('span', 'bf-stat-label', 'Score'), scoreValue);

  const bestBox = el('div', 'bf-stat');
  const bestValue = el('span', 'bf-stat-value', String(highScore));
  bestValue.id = 'bf-best';
  bestBox.append(el('span', 'bf-stat-label', 'Best'), bestValue);
  stats.append(scoreBox, bestBox);

  const newBtn = el('button', 'icon-btn', 'New');
  newBtn.type = 'button';
  newBtn.id = 'bf-new-btn';
  hud.append(stats, newBtn);

  const boardSlot = el('div', 'bf-board-slot');
  const boardFrame = el('div', 'bf-board-frame');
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

  const overlay = el('div', 'bf-overlay');
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  overlay.hidden = true;
  const overlayTitle = el('h2', 'bf-overlay-title', 'No More Moves');
  const overlayMeta = el('p', 'bf-overlay-meta', 'Score 0');
  const overlayBadge = el('span', 'bf-overlay-badge', 'New Best');
  overlayBadge.hidden = true;
  const playAgainBtn = el('button', 'bf-primary-btn', 'Play Again');
  playAgainBtn.type = 'button';
  playAgainBtn.id = 'bf-play-again-btn';
  overlay.append(overlayTitle, overlayMeta, overlayBadge, playAgainBtn);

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

  const hintText = el('p', 'bf-hint-text');
  hintText.append(
    el(
      'span',
      'game-controls-mobile',
      'Drag pieces onto the grid or tap to place',
    ),
    el(
      'span',
      'game-controls-desktop',
      'Drag or 1–3 pick • Arrows move • Enter place • R restart',
    ),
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

  const clampCursorToShape = (shape: BlockShape | null): void => {
    const maxRow = shape ? BOARD_SIZE - shape.height : BOARD_SIZE - 1;
    const maxCol = shape ? BOARD_SIZE - shape.width : BOARD_SIZE - 1;
    cursorRow = Math.max(0, Math.min(maxRow, cursorRow));
    cursorCol = Math.max(0, Math.min(maxCol, cursorCol));
  };

  const getGridMetrics = () => {
    const rect = gridEl.getBoundingClientRect();
    const usableW = Math.max(
      0,
      rect.width - 2 * GRID_PAD_PX - (BOARD_SIZE - 1) * GRID_GAP_PX,
    );
    const usableH = Math.max(
      0,
      rect.height - 2 * GRID_PAD_PX - (BOARD_SIZE - 1) * GRID_GAP_PX,
    );
    const cellW = usableW / BOARD_SIZE;
    const cellH = usableH / BOARD_SIZE;
    return {
      left: rect.left + GRID_PAD_PX,
      top: rect.top + GRID_PAD_PX,
      cellW,
      cellH,
      stepX: cellW + GRID_GAP_PX,
      stepY: cellH + GRID_GAP_PX,
    };
  };

  const renderBoard = (): void => {
    const previewShape = drag?.moved
      ? drag.shape
      : keyboardActive && selectedSlot !== null
        ? (state.tray[selectedSlot] ?? null)
        : null;
    const previewRow = drag?.moved
      ? drag.targetRow
      : keyboardActive
        ? cursorRow
        : null;
    const previewCol = drag?.moved
      ? drag.targetCol
      : keyboardActive
        ? cursorCol
        : null;

    const previewCells = new Map<number, number>();
    const clearRows = new Set<number>();
    const clearCols = new Set<number>();
    if (previewShape && previewRow !== null && previewCol !== null) {
      const cleared = getClearPreview(
        state.board,
        previewShape,
        previewRow,
        previewCol,
      );
      if (cleared) {
        for (const offset of previewShape.cells) {
          previewCells.set(
            cellIndex(previewRow + offset.row, previewCol + offset.col),
            previewShape.color,
          );
        }
        for (const r of cleared.rows) clearRows.add(r);
        for (const c of cleared.cols) clearCols.add(c);
      }
    }

    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        const idx = cellIndex(r, c);
        const cell = cellEls[idx];
        if (!cell) continue;
        const boardVal = state.board[idx] ?? 0;
        const previewColor = previewCells.get(idx);

        if (boardVal > 0) {
          cell.dataset['color'] = String(boardVal);
          cell.classList.remove('is-preview-valid');
        } else if (previewColor !== undefined) {
          cell.dataset['color'] = String(previewColor);
          cell.classList.add('is-preview-valid');
        } else {
          delete cell.dataset['color'];
          cell.classList.remove('is-preview-valid');
        }

        cell.classList.toggle(
          'is-preview-clear',
          clearRows.has(r) || clearCols.has(c),
        );
        cell.classList.toggle(
          'is-cursor',
          keyboardActive &&
            !state.gameOver &&
            r === cursorRow &&
            c === cursorCol,
        );
        cell.classList.toggle('is-clearing', clearingIndices.has(idx));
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
      if (!shape) {
        slotEl.replaceChildren();
        slotEl.setAttribute('aria-label', `Piece ${i + 1}, empty`);
        continue;
      }
      const maxW = Math.max(20, (slotEl.clientWidth || 90) - 20);
      const maxH = Math.max(20, (slotEl.clientHeight || 76) - 20);
      const fitW = (maxW - (shape.width - 1) * GRID_GAP_PX) / shape.width;
      const fitH = (maxH - (shape.height - 1) * GRID_GAP_PX) / shape.height;
      const miniPx = Math.max(4, Math.floor(Math.min(fitW, fitH, 20)));
      slotEl.replaceChildren(buildShapeGrid(shape, miniPx));
      slotEl.setAttribute(
        'aria-label',
        `Piece ${i + 1}, ${shape.width} by ${shape.height}`,
      );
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

  const clearDragSession = (): DragSession | null => {
    if (!drag) return null;
    const session = drag;
    drag = null;
    session.slotEl.classList.remove('is-dragging');
    try {
      if (session.slotEl.hasPointerCapture(session.pointerId)) {
        session.slotEl.releasePointerCapture(session.pointerId);
      }
    } catch {
      // Ignore synthetic events without active capture support.
    }
    ghostEl.hidden = true;
    ghostEl.replaceChildren();
    return session;
  };

  const commitPlace = (slotIndex: number, row: number, col: number): void => {
    const next = placePiece(state, slotIndex, row, col, rng);
    if (next === state) {
      return;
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
    clampCursorToShape(
      selectedSlot !== null ? (state.tray[selectedSlot] ?? null) : null,
    );

    const totalCleared =
      state.lastCleared.rows.length + state.lastCleared.cols.length;
    clearingIndices.clear();
    if (totalCleared > 0) {
      for (const r of state.lastCleared.rows) {
        for (let c = 0; c < BOARD_SIZE; c += 1) {
          clearingIndices.add(cellIndex(r, c));
        }
      }
      for (const c of state.lastCleared.cols) {
        for (let r = 0; r < BOARD_SIZE; r += 1) {
          clearingIndices.add(cellIndex(r, c));
        }
      }
      clearAnimTimer();
      clearTimer = window.setTimeout(() => {
        clearTimer = null;
        clearingIndices.clear();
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
  };

  const restart = (): void => {
    clearAnimTimer();
    clearingIndices.clear();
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

  const updateDragPosition = (clientX: number, clientY: number): void => {
    if (!drag) return;
    const metrics = getGridMetrics();
    const ghostCellPx = Math.max(4, Math.floor(metrics.cellW));
    const ghostWidth =
      drag.shape.width * ghostCellPx + (drag.shape.width - 1) * GRID_GAP_PX;
    const ghostHeight =
      drag.shape.height * ghostCellPx + (drag.shape.height - 1) * GRID_GAP_PX;
    drag.ghostWidth = ghostWidth;
    drag.ghostHeight = ghostHeight;

    const lift = drag.isTouch ? TOUCH_LIFT_PX : 0;
    const ghostLeft = clientX - ghostWidth / 2;
    const ghostTop = clientY - ghostHeight / 2 - lift;

    if (ghostEl.hidden) {
      ghostEl.replaceChildren(buildShapeGrid(drag.shape, ghostCellPx));
      ghostEl.hidden = false;
      drag.slotEl.classList.add('is-dragging');
      renderTray();
    }
    ghostEl.style.transform = `translate3d(${ghostLeft}px, ${ghostTop}px, 0)`;

    if (metrics.stepX <= 0 || metrics.stepY <= 0) {
      drag.targetRow = null;
      drag.targetCol = null;
      renderBoard();
      return;
    }
    const row = Math.round((ghostTop - metrics.top) / metrics.stepY);
    const col = Math.round((ghostLeft - metrics.left) / metrics.stepX);
    if (canPlace(state.board, drag.shape, row, col)) {
      drag.targetRow = row;
      drag.targetCol = col;
    } else {
      drag.targetRow = null;
      drag.targetCol = null;
    }
    renderBoard();
  };

  // Delegated tray pointer drag + tap-to-select
  trayEl.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      if (e.button !== 0 || !e.isPrimary || state.gameOver) return;
      const slotEl =
        e.target instanceof Element
          ? e.target.closest<HTMLButtonElement>('.bf-slot')
          : null;
      if (!slotEl || slotEl.disabled) return;
      const slotIndex = Number(slotEl.dataset['slot']);
      const shape = Number.isInteger(slotIndex)
        ? (state.tray[slotIndex] ?? null)
        : null;
      if (!shape) return;

      e.preventDefault();
      clearDragSession();
      keyboardActive = false;

      drag = {
        pointerId: e.pointerId,
        slotIndex,
        slotEl,
        shape,
        isTouch: e.pointerType === 'touch',
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        ghostWidth: 0,
        ghostHeight: 0,
        targetRow: null,
        targetCol: null,
      };
      selectedSlot = slotIndex;
      clampCursorToShape(shape);

      try {
        slotEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic events without active capture support.
      }
      renderTray();
      renderBoard();
    },
    opts,
  );

  // Keyboard/programmatic activation on tray slot buttons
  trayEl.addEventListener(
    'click',
    (e: MouseEvent) => {
      if (state.gameOver || drag) return;
      const slotEl =
        e.target instanceof Element
          ? e.target.closest<HTMLButtonElement>('.bf-slot')
          : null;
      if (!slotEl || slotEl.disabled) return;
      const slotIndex = Number(slotEl.dataset['slot']);
      const shape = Number.isInteger(slotIndex)
        ? (state.tray[slotIndex] ?? null)
        : null;
      if (!shape) return;
      selectedSlot = slotIndex;
      clampCursorToShape(shape);
      keyboardActive = e.detail === 0;
      renderTray();
      renderBoard();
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
      session.targetRow !== null &&
      session.targetCol !== null &&
      state.tray[session.slotIndex] === session.shape
    ) {
      commitPlace(session.slotIndex, session.targetRow, session.targetCol);
      return;
    }
    if (commit && !session.moved) {
      selectedSlot = session.slotIndex;
    }
    renderAll();
  };

  const abortDrag = (e: PointerEvent): void => {
    finishDrag(e, false);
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
      drag.moved = true;
      updateDragPosition(e.clientX, e.clientY);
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
  window.addEventListener('pointercancel', abortDrag, opts);
  window.addEventListener(
    'blur',
    () => {
      if (clearDragSession()) {
        renderAll();
      }
    },
    opts,
  );

  // Tap board to place selected slot
  gridEl.addEventListener(
    'click',
    (e: MouseEvent) => {
      if (state.gameOver || selectedSlot === null) return;
      const cell =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>('.bf-cell')
          : null;
      if (!cell) return;
      const row = Number(cell.dataset['row']);
      const col = Number(cell.dataset['col']);
      const shape = state.tray[selectedSlot] ?? null;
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
      if (
        isInteractiveControl(e.target) &&
        !(
          e.target instanceof Element &&
          e.target.closest('.bf-slot') !== null &&
          (e.key.startsWith('Arrow') ||
            e.key === '1' ||
            e.key === '2' ||
            e.key === '3')
        )
      ) {
        return;
      }

      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === 'r' && !e.repeat) {
        e.preventDefault();
        restart();
        return;
      }
      if (state.gameOver) return;

      if (key === '1' || key === '2' || key === '3') {
        const slotIndex = Number(key) - 1;
        const shape = state.tray[slotIndex] ?? null;
        if (shape) {
          e.preventDefault();
          clearDragSession();
          selectedSlot = slotIndex;
          clampCursorToShape(shape);
          keyboardActive = true;
          renderTray();
          renderBoard();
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
        const shape =
          selectedSlot !== null ? (state.tray[selectedSlot] ?? null) : null;
        cursorRow += delta[0];
        cursorCol += delta[1];
        clampCursorToShape(shape);
        renderTray();
        renderBoard();
        return;
      }

      if ((key === 'Enter' || key === ' ') && selectedSlot !== null) {
        e.preventDefault();
        if (clearDragSession()) {
          renderTray();
        }
        if (!keyboardActive) {
          keyboardActive = true;
          clampCursorToShape(state.tray[selectedSlot] ?? null);
          renderBoard();
          return;
        }
        commitPlace(selectedSlot, cursorRow, cursorCol);
      }
    },
    opts,
  );

  const resizeObserver = new ResizeObserver(() => {
    renderTray();
    renderBoard();
  });
  resizeObserver.observe(boardFrame);
  resizeObserver.observe(trayEl);

  renderAll();

  return {
    unmount(): void {
      clearAnimTimer();
      clearDragSession();
      resizeObserver.disconnect();
      abortController.abort();
    },
  };
}
