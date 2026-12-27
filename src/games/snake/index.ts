import type { GameModule } from '../types';
import { mountSnakeGame } from './view';

const SVG_NS = 'http://www.w3.org/2000/svg';
const BODY_PATH_ATTRS = {
  d: 'M72 138 H180 Q208 138 208 110 V88 Q208 62 182 62 H128 Q108 62 108 82 V96',
  fill: 'none',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
} as const;

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, value);
  }
  return node;
}

function createSnakePreview(): SVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 320 200',
    'aria-hidden': 'true',
  });

  svg.append(
    svgEl('rect', { width: '320', height: '200', fill: '#101512' }),
    svgEl('path', {
      ...BODY_PATH_ATTRS,
      stroke: '#3C9469',
      'stroke-width': '28',
    }),
    svgEl('path', {
      ...BODY_PATH_ATTRS,
      stroke: '#5BBF86',
      'stroke-width': '20',
    }),
    svgEl('circle', { cx: '108', cy: '96', r: '14', fill: '#72D699' }),
    svgEl('circle', { cx: '102', cy: '94', r: '3', fill: '#F3EFE6' }),
    svgEl('circle', { cx: '114', cy: '94', r: '3', fill: '#F3EFE6' }),
    svgEl('circle', { cx: '102', cy: '94.5', r: '1.5', fill: '#131715' }),
    svgEl('circle', { cx: '114', cy: '94.5', r: '1.5', fill: '#131715' }),
    svgEl('circle', {
      cx: '248',
      cy: '72',
      r: '18',
      fill: '#C49CF0',
      'fill-opacity': '0.18',
    }),
    svgEl('circle', { cx: '248', cy: '72', r: '14', fill: '#C49CF0' }),
    svgEl('circle', {
      cx: '243',
      cy: '67',
      r: '3.5',
      fill: '#F8F2FF',
      'fill-opacity': '0.55',
    }),
  );

  return svg;
}

export const snakeGame: GameModule = {
  id: 'snake',
  title: 'Snake',
  tagline: 'Classic grid arcade. Grow long without crossing your tail.',
  controlsSummary: {
    mobile: 'Swipe or D-pad • 2× Queue • Auto & speed',
    desktop: 'Arrows / WASD • Q queue • Space pause • Auto & speed',
  },
  accentColor: '#5EC476',
  createPreview: createSnakePreview,
  mount: mountSnakeGame,
};
