export type Route =
  { readonly kind: 'hub' } | { readonly kind: 'game'; readonly gameId: string };

const PLAY_PREFIX = '#/play/';

export function parseHash(hash: string): Route {
  if (!hash.startsWith(PLAY_PREFIX)) {
    return { kind: 'hub' };
  }

  const rawSegment = hash.slice(PLAY_PREFIX.length).replace(/\/+$/, '');
  if (!rawSegment || rawSegment.includes('/')) {
    return { kind: 'hub' };
  }

  try {
    const decoded = decodeURIComponent(rawSegment).trim();
    if (!decoded) {
      return { kind: 'hub' };
    }
    return { kind: 'game', gameId: decoded };
  } catch {
    return { kind: 'hub' };
  }
}

export function formatRoute(route: Route): string {
  if (route.kind === 'hub') {
    return '#/';
  }
  return `${PLAY_PREFIX}${encodeURIComponent(route.gameId)}`;
}
