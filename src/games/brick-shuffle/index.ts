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
      fill: '#1e2422',
      stroke: '#343c39',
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
      stroke: '#C49CF0',
      'stroke-width': '2',
    }),
    // Stone-taupe blocker bricks
    svgEl('rect', {
      x: '88',
      y: '28',
      width: '24',
      height: '72',
      rx: '6',
      fill: '#8e7e7a',
    }),
    svgEl('rect', {
      x: '118',
      y: '28',
      width: '72',
      height: '24',
      rx: '6',
      fill: '#a8968e',
    }),
    svgEl('rect', {
      x: '196',
      y: '28',
      width: '24',
      height: '72',
      rx: '6',
      fill: '#cfc4b6',
    }),
    svgEl('rect', {
      x: '142',
      y: '108',
      width: '78',
      height: '24',
      rx: '6',
      fill: '#bfb0a3',
    }),
    svgEl('rect', {
      x: '88',
      y: '140',
      width: '50',
      height: '24',
      rx: '6',
      fill: '#bfb0a3',
    }),
    // Target lilac brick
    svgEl('rect', {
      x: '118',
      y: '75',
      width: '52',
      height: '24',
      rx: '6',
      fill: '#C49CF0',
    }),
    svgEl('path', {
      d: 'M140 81 L148 87 L140 93',
      fill: 'none',
      stroke: '#181222',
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
  tagline: 'Slide bricks to clear a path out for the lilac block.',
  scoreLabel: 'Solved',
  controlsSummary: {
    mobile: 'Drag bricks to slide',
    desktop: 'Drag or Arrows • Z Undo • R Reset • H Hint',
  },
  accentColor: '#C49CF0',
  createPreview: createBrickShufflePreview,
  mount: mountBrickShuffle,
};
