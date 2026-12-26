import type { GameModule } from '../types.ts';
import { mountMinesweeper } from './view.ts';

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

function createMinesweeperPreview(): SVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 320 200', 'aria-hidden': 'true' });
  svg.append(svgEl('rect', { width: 320, height: 200, fill: '#101512' }));

  const size = 28;
  const gap = 3;
  const step = size + gap;
  const ox = 84;
  const oy = 24;

  const board = [
    ['0', '0', '1', 'H', 'H'],
    ['0', '0', '1', 'F', 'H'],
    ['1', '1', '2', '2', 'H'],
    ['H', 'F', '2', '1', '1'],
    ['H', 'H', '1', '0', '0'],
  ];
  const colors: Record<string, string> = {
    '1': '#6cb6ff',
    '2': '#6fd687',
    '3': '#f27c62',
  };

  for (let r = 0; r < board.length; r += 1) {
    const row = board[r];
    if (!row) continue;
    for (let c = 0; c < row.length; c += 1) {
      const val = row[c] ?? 'H';
      const x = ox + c * step;
      const y = oy + r * step;
      const isFlag = val === 'F';
      svg.append(
        svgEl('rect', {
          x,
          y,
          width: size,
          height: size,
          rx: 5,
          fill: isFlag ? '#42464c' : val === 'H' ? '#2d3831' : '#161d19',
        }),
      );
      if (isFlag) {
        svg.append(
          svgEl(
            'text',
            {
              x: x + size / 2,
              y: y + size / 2 + 5,
              fill: '#d7b8fa',
              'font-family': 'ui-monospace, Menlo, monospace',
              'font-size': 16,
              'font-weight': 800,
              'text-anchor': 'middle',
            },
            '⚑',
          ),
        );
      } else if (val !== '0' && val !== 'H') {
        svg.append(
          svgEl(
            'text',
            {
              x: x + size / 2,
              y: y + size / 2 + 5,
              fill: colors[val] ?? '#f3efe6',
              'font-family': 'ui-monospace, Menlo, monospace',
              'font-size': 15,
              'font-weight': 800,
              'text-anchor': 'middle',
            },
            val,
          ),
        );
      }
    }
  }

  return svg;
}

export const minesweeperGame: GameModule = {
  id: 'minesweeper',
  title: 'Minesweeper',
  scoreLabel: 'Wins',
  tagline: 'Sweep the grid with safe first clicks, flags, and chord reveals.',
  controlsSummary: {
    mobile: 'Tap: active mode • Hold: opposite • Tap number chord',
    desktop: 'D / F switch Dig & Flag • Right-click opposite • H hint • R new',
  },
  accentColor: '#6CB6FF',
  createPreview: createMinesweeperPreview,
  mount: mountMinesweeper,
};
