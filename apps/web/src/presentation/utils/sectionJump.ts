export interface FocusAndHighlightOptions {
  /** Delay before applying the green fade highlight so it peaks as scroll settles. */
  delayMs?: number;
  /** Total time the highlight class/attribute stays attached before cleanup. */
  durationMs?: number;
}

interface HighlightTimers {
  startTimer?: number;
  endTimer?: number;
}

const activeTimers = new WeakMap<HTMLElement, HighlightTimers>();

/**
 * Scrolls the viewport so the target section fits cleanly below the sticky header
 * (showing the entire element when it fits), then flashes a WhatsApp-style green
 * background overlay that smoothly fades to transparent.
 */
export function focusAndHighlightElement(
  el: HTMLElement | null,
  options: FocusAndHighlightOptions = {}
): void {
  if (!el || typeof window === 'undefined') return;

  const { delayMs = 120, durationMs = 2100 } = options;

  const stickyHeader = document.querySelector<HTMLElement>('[data-ps-sticky-header="true"]');
  const stickyBottom = stickyHeader ? Math.max(0, stickyHeader.getBoundingClientRect().bottom) : 0;
  const rect = el.getBoundingClientRect();
  const availableHeight = Math.max(120, window.innerHeight - stickyBottom - 24);

  const offset =
    rect.height <= availableHeight
      ? Math.max(16, (availableHeight - rect.height) / 3)
      : 16;
  const targetScrollY = Math.max(0, window.scrollY + rect.top - stickyBottom - offset);

  const prefersReducedMotion =
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  window.scrollTo({
    top: targetScrollY,
    behavior: prefersReducedMotion ? 'auto' : 'smooth',
  });

  const existing = activeTimers.get(el);
  if (existing?.startTimer !== undefined) window.clearTimeout(existing.startTimer);
  if (existing?.endTimer !== undefined) window.clearTimeout(existing.endTimer);

  el.classList.remove('ps-jump-highlight');
  el.removeAttribute('data-ps-highlighted');
  void el.offsetWidth;

  const nextTimers: HighlightTimers = {};
  nextTimers.startTimer = window.setTimeout(() => {
    el.classList.add('ps-jump-highlight');
    el.setAttribute('data-ps-highlighted', 'true');
    nextTimers.endTimer = window.setTimeout(() => {
      el.classList.remove('ps-jump-highlight');
      el.removeAttribute('data-ps-highlighted');
      activeTimers.delete(el);
    }, durationMs);
  }, delayMs);

  activeTimers.set(el, nextTimers);
}
