/**
 * Canonical Orbit card spotlight & 3D micro-tilt engine shared by core widgets,
 * official plugins, ExternalWidgetHost (iframe bridge), and ESM plugins (ctx.motion).
 */

export interface MotionCardHandle {
  updatePointerLocal: (localX: number, localY: number) => void;
  updatePointerFromClient: (clientX: number, clientY: number) => void;
  clearPointer: () => void;
  getElement: () => HTMLDivElement | null;
}

export function isGlobalAnimationsOff(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.documentElement.dataset.orbitAnimations === 'off'
  );
}

export function clearCardPointer(card: HTMLElement): void {
  if (card.style.transform) card.style.transform = '';
  if (card.dataset.spotHover) delete card.dataset.spotHover;
}

export function applyCardPointerLocal(
  card: HTMLElement,
  localX: number,
  localY: number,
  spotlightActive: boolean,
): void {
  if (isGlobalAnimationsOff() || !spotlightActive) {
    clearCardPointer(card);
    return;
  }

  const w = card.offsetWidth || card.clientWidth || 1;
  const h = card.offsetHeight || card.clientHeight || 1;
  const x = Math.max(0, Math.min(w, localX));
  const y = Math.max(0, Math.min(h, localY));
  const normX = w > 0 ? x / w : 0.5;
  const normY = h > 0 ? y / h : 0.5;
  const spotRadius = Math.round(Math.max(64, Math.min(136, Math.sqrt(w * h) * 0.68)));

  card.style.setProperty('--mx', `${x.toFixed(1)}px`);
  card.style.setProperty('--my', `${y.toFixed(1)}px`);
  card.style.setProperty('--spot-r', `${spotRadius}px`);
  card.dataset.spotHover = 'true';

  // Avoid 3D perspective warping on iframe host cards because Chromium rasterizes
  // 3D-transformed iframes as bitmap textures, blurring inner text on hover.
  const isIframeHost = card.dataset.iframeHost === 'true' || Boolean(card.querySelector('iframe'));
  if (isIframeHost) {
    card.style.transform = 'translateY(-2px)';
    return;
  }

  const rx = (normY - 0.5) * -5;
  const ry = (normX - 0.5) * 5;
  card.style.transform = `perspective(700px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-2px)`;
}

export function applyCardPointerClient(
  card: HTMLElement,
  clientX: number,
  clientY: number,
  spotlightActive: boolean,
): void {
  if (isGlobalAnimationsOff() || !spotlightActive) {
    clearCardPointer(card);
    return;
  }

  const rect = card.getBoundingClientRect();
  const w = card.offsetWidth || rect.width || 1;
  const h = card.offsetHeight || rect.height || 1;
  const normX = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0.5;
  const normY = rect.height > 0 ? Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)) : 0.5;
  applyCardPointerLocal(card, normX * w, normY * h, true);
}

export interface BindMotionCardOptions {
  /** Dynamic predicate returning whether spotlight/3D tilt is currently enabled. */
  isEnabled?: () => boolean;
  disabled?: boolean;
}

/**
 * Imperatively binds Orbit's canonical spotlight & 3D micro-tilt behavior to any DOM
 * element (used by ESM plugins via `ctx.motion.bindCard(el)`).
 */
export function bindMotionCardElement(
  el: HTMLElement,
  opts?: BindMotionCardOptions,
): () => void {
  el.classList.add('motion-card');

  const syncState = () => {
    const disabled = Boolean(opts?.disabled);
    const active = !disabled && (opts?.isEnabled ? opts.isEnabled() : true) && !isGlobalAnimationsOff();
    el.dataset.spotlight = active ? 'on' : 'off';
    el.dataset.tilt = active ? 'on' : 'off';
    if (disabled) el.dataset.disabled = 'true';
    else delete el.dataset.disabled;
    if (!active) clearCardPointer(el);
    return active;
  };

  syncState();

  const onEnterOrMove = (ev: MouseEvent) => {
    const active = syncState();
    applyCardPointerClient(el, ev.clientX, ev.clientY, active);
  };

  const onLeave = () => {
    if (el.matches(':hover')) return;
    clearCardPointer(el);
  };

  el.addEventListener('mouseenter', onEnterOrMove);
  el.addEventListener('mousemove', onEnterOrMove);
  el.addEventListener('mouseleave', onLeave);

  return () => {
    el.removeEventListener('mouseenter', onEnterOrMove);
    el.removeEventListener('mousemove', onEnterOrMove);
    el.removeEventListener('mouseleave', onLeave);
    clearCardPointer(el);
  };
}
