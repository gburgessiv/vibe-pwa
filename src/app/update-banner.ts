import type { PwaUpdateSnapshot } from '../lib/pwa-updater';

export interface UpdateBannerHandlers {
  onApply: () => void;
  onDismiss: () => void;
}

export interface UpdateBannerHandle {
  update(snapshot: PwaUpdateSnapshot): void;
  unmount(): void;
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

export function mountUpdateBanner(
  parent: HTMLElement,
  handlers: UpdateBannerHandlers,
): UpdateBannerHandle {
  const abortController = new AbortController();
  const opts = { signal: abortController.signal };

  // Keep the live region mounted outside the [hidden] banner so screen readers
  // do not suppress announcements when the banner transitions from display: none.
  const announcer = el('p', 'sr-only');
  announcer.setAttribute('role', 'status');
  announcer.setAttribute('aria-live', 'polite');

  const banner = el('aside', 'update-banner');
  banner.id = 'pwa-update-banner';
  banner.setAttribute('aria-label', 'App update');
  banner.hidden = true;

  const dot = el('span', 'update-banner-dot');
  dot.setAttribute('aria-hidden', 'true');

  const text = el('p', 'update-banner-text');

  const actions = el('div', 'update-banner-actions');

  const applyBtn = el('button', 'update-banner-apply', 'Update');
  applyBtn.type = 'button';
  applyBtn.id = 'pwa-update-apply';

  const dismissBtn = el('button', 'update-banner-dismiss', 'Later');
  dismissBtn.type = 'button';
  dismissBtn.id = 'pwa-update-dismiss';
  dismissBtn.setAttribute('aria-label', 'Later — dismiss update notice');

  applyBtn.addEventListener('click', handlers.onApply, opts);
  dismissBtn.addEventListener('click', handlers.onDismiss, opts);

  actions.append(applyBtn, dismissBtn);
  const inner = el('div', 'update-banner-inner');
  inner.append(dot, text, actions);
  banner.append(inner);
  parent.prepend(announcer, banner);

  let prevPhase: PwaUpdateSnapshot['phase'] = 'idle';

  return {
    update(snapshot: PwaUpdateSnapshot): void {
      const wasUpdating = prevPhase === 'updating';
      prevPhase = snapshot.phase;

      banner.hidden = !snapshot.visible;
      if (!snapshot.visible) {
        text.textContent = '';
        announcer.textContent = '';
        return;
      }

      const updating = snapshot.phase === 'updating';
      applyBtn.disabled = updating;
      dismissBtn.hidden = updating;
      if (updating) {
        applyBtn.setAttribute('aria-busy', 'true');
      } else {
        applyBtn.removeAttribute('aria-busy');
      }

      let statusMessage: string;
      if (updating) {
        statusMessage = 'Updating…';
        applyBtn.textContent = 'Updating…';
      } else if (snapshot.phase === 'error') {
        statusMessage = 'Update stalled — retry or reopen tab';
        applyBtn.textContent = 'Retry';
      } else {
        statusMessage = 'New version ready';
        applyBtn.textContent = 'Update';
      }
      text.textContent = statusMessage;
      announcer.textContent = statusMessage;

      if (
        wasUpdating &&
        snapshot.phase === 'error' &&
        document.activeElement === document.body
      ) {
        applyBtn.focus();
      }
    },

    unmount(): void {
      abortController.abort();
      announcer.remove();
      banner.remove();
    },
  };
}
