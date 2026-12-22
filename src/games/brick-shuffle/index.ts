import type { GameModule } from '../types.ts';
import { mountBrickShuffle } from './view.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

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

function createBrickShufflePreview(): SVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 320 200',
    'aria-hidden': 'true',
  });

  svg.append(
    svgEl('rect', { width: '320', height: '200', fill: '#101512' }),
    // Tray outline
    svgEl('rect', {
      x: '78',
      y: '18',
      width: '164',
      height: '164',
      rx: '14',
      fill: '#1b221e',
      stroke: '#35413a',
      'stroke-width': '3',
    }),
    // Exit notch on row 3
    svgEl('rect', {
      x: '234',
      y: '74',
      width: '14',
      height: '26',
      rx: '3',
      fill: '#101512',
      stroke: '#E86F52',
      'stroke-width': '2',
    }),
    // Wood bricks
    svgEl('rect', {
      x: '88',
      y: '28',
      width: '24',
      height: '72',
      rx: '6',
      fill: '#9d7652',
    }),
    svgEl('rect', {
      x: '118',
      y: '28',
      width: '72',
      height: '24',
      rx: '6',
      fill: '#b88b5a',
    }),
    svgEl('rect', {
      x: '196',
      y: '28',
      width: '24',
      height: '72',
      rx: '6',
      fill: '#d7b788',
    }),
    svgEl('rect', {
      x: '142',
      y: '108',
      width: '78',
      height: '24',
      rx: '6',
      fill: '#c9a476',
    }),
    svgEl('rect', {
      x: '88',
      y: '140',
      width: '50',
      height: '24',
      rx: '6',
      fill: '#c9a476',
    }),
    // Target coral brick
    svgEl('rect', {
      x: '118',
      y: '75',
      width: '52',
      height: '24',
      rx: '6',
      fill: '#E86F52',
    }),
    svgEl('path', {
      d: 'M140 81 L148 87 L140 93',
      fill: 'none',
      stroke: '#F3EFE6',
      'stroke-width': '2.5',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
  );

  return svg;
}

export const brickShuffleGame: GameModule = {
  id: 'brick-shuffle',
  title: 'Brick Shuffle',
  tagline: 'Slide wooden bricks to clear a path out for the coral block.',
  scoreLabel: 'Solved',
  controlsSummary: {
    mobile: 'Drag bricks to slide',
    desktop: 'Drag or Arrows • Z Undo • R Reset • H Hint',
  },
  accentColor: '#E86F52',
  createPreview: createBrickShufflePreview,
  mount: mountBrickShuffle,
};
