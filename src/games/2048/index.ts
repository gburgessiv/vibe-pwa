import type { GameModule } from '../types.ts';
import { mount2048 } from './view.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  text?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function create2048Preview(): SVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 320 200', 'aria-hidden': 'true' });
  svg.append(svgEl('rect', { width: 320, height: 200, fill: '#101512' }));

  const frame = svgEl('rect', {
    x: 86,
    y: 26,
    width: 148,
    height: 148,
    rx: 14,
    fill: '#212924',
    stroke: '#35413a',
    'stroke-width': 2,
  });
  svg.append(frame);

  const tiles: readonly (readonly [number, number, string, string, string])[] =
    [
      [0, 0, '#d9d0be', '#212924', '2'],
      [0, 1, '#e89b5a', '#161b18', '8'],
      [0, 2, '#d4b14d', '#161b18', '128'],
      [1, 0, '#e4cfa0', '#212924', '4'],
      [1, 1, '#be472e', '#f9f6f0', '32'],
      [1, 2, '#4aa366', '#0f1611', '1024'],
      [2, 0, '#c24234', '#f9f6f0', '64'],
      [2, 1, '#6ab872', '#0f1611', '512'],
      [2, 2, '#5ec4b8', '#0f1611', '2048'],
    ];

  const size = 40;
  const gap = 6;
  const ox = 94;
  const oy = 34;
  for (const [r, c, fill, ink, label] of tiles) {
    const x = ox + c * (size + gap);
    const y = oy + r * (size + gap);
    svg.append(svgEl('rect', { x, y, width: size, height: size, rx: 6, fill }));
    svg.append(
      svgEl(
        'text',
        {
          x: x + size / 2,
          y: y + size / 2 + 4,
          fill: ink,
          'font-family': 'ui-monospace, Menlo, monospace',
          'font-size': label.length >= 4 ? 12 : label.length === 3 ? 14 : 16,
          'font-weight': 800,
          'text-anchor': 'middle',
        },
        label,
      ),
    );
  }

  return svg;
}

export const game2048: GameModule = {
  id: '2048',
  title: '2048',
  tagline: 'Slide and merge matching tiles to reach 2048.',
  controlsSummary: {
    mobile: 'Swipe to slide and merge tiles',
    desktop: 'Arrows / WASD • Z Undo • R New',
  },
  accentColor: '#E89B5A',
  createPreview: create2048Preview,
  mount: mount2048,
};
