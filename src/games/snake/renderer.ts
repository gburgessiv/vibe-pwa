import type { Direction, Point, SnakeState } from './engine';

const BOARD_BG = '#101512';
const BOARD_CHECKER = 'rgba(243, 239, 230, 0.022)';
const FOOD_COLOR = '#c49cf0';
const FOOD_HALO = 'rgba(196, 156, 240, 0.18)';
const FOOD_HIGHLIGHT = 'rgba(248, 242, 255, 0.55)';
const EYE_SCLERA = '#f3efe6';
const EYE_PUPIL = '#131715';

// RGB tuples for smooth sage-emerald head-to-tail interpolation.
const HEAD_RGB = [114, 214, 153] as const;
const TAIL_RGB = [60, 148, 105] as const;

const DIRECTION_VECTORS: Record<Direction, readonly [number, number]> = {
  right: [1, 0],
  left: [-1, 0],
  down: [0, 1],
  up: [0, -1],
};

function lerp(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function segmentColor(index: number, total: number): string {
  const t = total <= 1 ? 0 : index / (total - 1);
  return `rgb(${lerp(HEAD_RGB[0], TAIL_RGB[0], t)}, ${lerp(HEAD_RGB[1], TAIL_RGB[1], t)}, ${lerp(HEAD_RGB[2], TAIL_RGB[2], t)})`;
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.max(0, r));
  ctx.fill();
}

function drawEyes(
  ctx: CanvasRenderingContext2D,
  head: Point,
  direction: Direction,
  cellSize: number,
): void {
  const cx = (head.x + 0.5) * cellSize;
  const cy = (head.y + 0.5) * cellSize;
  const forward = cellSize * 0.16;
  const side = cellSize * 0.17;
  const scleraR = Math.max(1.8, cellSize * 0.12);
  const pupilR = Math.max(1, cellSize * 0.062);
  const pupilShift = scleraR * 0.28;

  const [fx, fy] = DIRECTION_VECTORS[direction];
  const px = -fy;
  const py = fx;

  for (const sign of [-1, 1] as const) {
    const ex = cx + fx * forward + px * side * sign;
    const ey = cy + fy * forward + py * side * sign;

    ctx.fillStyle = EYE_SCLERA;
    ctx.beginPath();
    ctx.arc(ex, ey, scleraR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = EYE_PUPIL;
    ctx.beginPath();
    ctx.arc(ex + fx * pupilShift, ey + fy * pupilShift, pupilR, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function resizeCanvas(
  canvas: HTMLCanvasElement,
  container: HTMLElement,
): number {
  // Use clientWidth/clientHeight (inner content box) so borders don't clip the canvas.
  const cssSize = Math.floor(
    Math.min(container.clientWidth, container.clientHeight),
  );
  if (cssSize <= 0) {
    return 0;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const backingSize = Math.max(1, Math.round(cssSize * dpr));

  if (canvas.width !== backingSize || canvas.height !== backingSize) {
    canvas.width = backingSize;
    canvas.height = backingSize;
  }
  canvas.style.width = `${cssSize}px`;
  canvas.style.height = `${cssSize}px`;

  return cssSize;
}

export function renderSnakeBoard(
  ctx: CanvasRenderingContext2D,
  state: SnakeState,
  cssSize: number,
  nowMs: number,
): void {
  if (cssSize <= 0) {
    return;
  }

  const dpr = ctx.canvas.width / cssSize;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.fillStyle = BOARD_BG;
  ctx.fillRect(0, 0, cssSize, cssSize);

  const cellSize = Math.min(cssSize / state.cols, cssSize / state.rows);

  // Subtle checkerboard for spatial alignment
  ctx.fillStyle = BOARD_CHECKER;
  for (let y = 0; y < state.rows; y += 1) {
    for (let x = 0; x < state.cols; x += 1) {
      if ((x + y) % 2 === 1) {
        ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
      }
    }
  }

  // Pulsing lilac food berry with a soft halo
  if (state.food) {
    const pulse = 1 + Math.sin(nowMs / 350) * 0.06;
    const fcx = (state.food.x + 0.5) * cellSize;
    const fcy = (state.food.y + 0.5) * cellSize;
    const radius = cellSize * 0.36 * pulse;

    ctx.fillStyle = FOOD_HALO;
    ctx.beginPath();
    ctx.arc(fcx, fcy, radius * 1.28, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = FOOD_COLOR;
    ctx.beginPath();
    ctx.arc(fcx, fcy, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = FOOD_HIGHLIGHT;
    ctx.beginPath();
    ctx.arc(
      fcx - radius * 0.3,
      fcy - radius * 0.3,
      Math.max(1.2, radius * 0.24),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Snake body drawn tail-to-head with joint bridges so turns stay seamless.
  const pad = Math.max(0.8, cellSize * 0.08);
  const segSize = cellSize - pad * 2;
  const segRadius = segSize * 0.36;
  const total = state.snake.length;

  for (let i = total - 1; i >= 0; i -= 1) {
    const seg = state.snake[i];
    if (!seg) continue;

    ctx.fillStyle = segmentColor(i, total);

    const prev = state.snake[i + 1];
    if (prev && Math.abs(prev.x - seg.x) + Math.abs(prev.y - seg.y) === 1) {
      const minX = Math.min(seg.x, prev.x) * cellSize + pad;
      const minY = Math.min(seg.y, prev.y) * cellSize + pad;
      const bridgeW = Math.abs(seg.x - prev.x) * cellSize + segSize;
      const bridgeH = Math.abs(seg.y - prev.y) * cellSize + segSize;
      fillRoundedRect(ctx, minX, minY, bridgeW, bridgeH, segRadius);
    }

    fillRoundedRect(
      ctx,
      seg.x * cellSize + pad,
      seg.y * cellSize + pad,
      segSize,
      segSize,
      i === 0 ? segSize * 0.44 : segRadius,
    );
  }

  const head = state.snake[0];
  if (head) {
    drawEyes(ctx, head, state.direction, cellSize);
  }

  if (state.status === 'gameover') {
    ctx.fillStyle = 'rgba(16, 21, 18, 0.32)';
    ctx.fillRect(0, 0, cssSize, cssSize);
  } else if (state.status === 'won') {
    ctx.fillStyle = 'rgba(114, 214, 153, 0.14)';
    ctx.fillRect(0, 0, cssSize, cssSize);
  }

  ctx.restore();
}
