const SVG_NS = 'http://www.w3.org/2000/svg';

export function el<K extends keyof HTMLElementTagNameMap>(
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

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, string | number>> = {},
  text?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export function createSvgIcon(
  paths: string | readonly string[],
  strokeWidth = 2,
): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': strokeWidth,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  const list = typeof paths === 'string' ? [paths] : paths;
  for (const d of list) {
    svg.append(svgEl('path', { d }));
  }
  return svg;
}

export function isTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return (
    (target instanceof HTMLElement && target.isContentEditable) ||
    target.closest('input, select, textarea') !== null
  );
}

export function isInteractiveControl(target: EventTarget | null): boolean {
  return (
    isTextInput(target) ||
    (target instanceof Element && target.closest('button, a') !== null)
  );
}

export interface StatElements {
  readonly root: HTMLElement;
  readonly valueEl: HTMLElement;
}

export function createStat(
  labelText: string,
  valueId: string,
  initialValue = '0',
): StatElements {
  const root = el('div', 'game-stat');
  const valueEl = el('span', 'game-stat-value', initialValue);
  valueEl.id = valueId;
  root.append(el('span', 'game-stat-label', labelText), valueEl);
  return { root, valueEl };
}

export function createControlsHint(
  mobile: string,
  desktop: string,
  className = 'game-hint-text',
): HTMLParagraphElement {
  const hint = el('p', className);
  hint.append(
    el('span', 'game-controls-mobile', mobile),
    el('span', 'game-controls-desktop', desktop),
  );
  return hint;
}
