import type { GameModule } from '../types.ts';
import { mountBlockFit } from './view.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function createBlockFitPreview(): SVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 320 200', 'aria-hidden': 'true' });
  svg.append(svgEl('rect', { width: 320, height: 200, fill: '#101512' }));

  const cell = 24;
  const step = cell + 4;
  const ox = 92;
  const oy = 32;

  for (let r = 0; r < 5; r += 1) {
    for (let c = 0; c < 5; c += 1) {
      svg.append(
        svgEl('rect', {
          x: ox + c * step,
          y: oy + r * step,
          width: cell,
          height: cell,
          rx: 4,
          fill: 'rgba(243,239,230,0.06)',
        }),
      );
    }
  }

  const filled: readonly (readonly [number, number, string])[] = [
    [0, 0, '#5ec476'],
    [0, 1, '#5ec476'],
    [0, 2, '#5ec476'],
    [1, 0, '#e8b852'],
    [2, 0, '#e8b852'],
    [2, 1, '#e8b852'],
    [1, 3, '#5ea5e8'],
    [1, 4, '#5ea5e8'],
    [2, 3, '#5ea5e8'],
    [2, 4, '#5ea5e8'],
    [3, 1, '#e86f52'],
    [3, 2, '#e86f52'],
    [3, 3, '#e86f52'],
    [4, 2, '#c49cf0'],
    [4, 3, '#c49cf0'],
    [4, 4, '#c49cf0'],
  ];
  for (const [r, c, fill] of filled) {
    svg.append(
      svgEl('rect', {
        x: ox + c * step,
        y: oy + r * step,
        width: cell,
        height: cell,
        rx: 4,
        fill,
      }),
    );
  }

  return svg;
}

export const blockFitGame: GameModule = {
  id: 'block-fit',
  title: 'Block Fit',
  tagline: 'Place polyominoes on a 10×10 grid and clear full lines.',
  controlsSummary: {
    mobile: 'Drag or tap pieces to place',
    desktop: 'Drag or 1–3 • Arrows • Enter place',
  },
  accentColor: '#5EA5E8',
  createPreview: createBlockFitPreview,
  mount: mountBlockFit,
};
