const activeWaveTimers = new WeakMap<HTMLElement, number>();

const INTERACTIVE_BTN_SELECTOR =
  '.orbit-shell button:not(:disabled):not(.motion-card):not([data-btn-fx="off"]), .orbit-shell .orbit-btn-fx';

function isAnimationsOff(): boolean {
  if (typeof document === 'undefined') return true;
  if (document.documentElement.dataset.orbitAnimations === 'off') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/**
 * Installs a lightweight global pointerdown listener that drives the CSS-only
 * `::before` radial light wave on all buttons inside `.orbit-shell` without
 * mutating React-managed DOM children.
 */
export function installGlobalButtonMotion(): () => void {
  if (typeof document === 'undefined') return () => {};

  const onPointerDown = (ev: PointerEvent) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (isAnimationsOff()) return;

    const target = ev.target as HTMLElement | null;
    const btn = target?.closest<HTMLElement>(INTERACTIVE_BTN_SELECTOR);
    if (!btn) return;

    const rect = btn.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const hasCoords = ev.clientX > 0 || ev.clientY > 0;
    const x = hasCoords ? ev.clientX - rect.left : rect.width / 2;
    const y = hasCoords ? ev.clientY - rect.top : rect.height / 2;
    const maxR = Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y));
    const waveSize = Math.max(36, Math.ceil(maxR * 2.15));

    const prevTimer = activeWaveTimers.get(btn);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
    }

    btn.classList.remove('orbit-btn-wave-active');
    btn.style.setProperty('--btn-x', `${Math.round(x)}px`);
    btn.style.setProperty('--btn-y', `${Math.round(y)}px`);
    btn.style.setProperty('--btn-wave-size', `${waveSize}px`);
    // Restart animation cleanly when clicked rapidly
    void btn.offsetWidth;
    btn.classList.add('orbit-btn-wave-active');

    const timer = window.setTimeout(() => {
      btn.classList.remove('orbit-btn-wave-active');
      activeWaveTimers.delete(btn);
    }, 560);
    activeWaveTimers.set(btn, timer);
  };

  document.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
  };
}
