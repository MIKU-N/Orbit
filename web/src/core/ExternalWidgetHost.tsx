import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { APIError, api } from '../api/client';
import { useOrbitHost } from '../sdk/host';
import {
  WidgetSurface,
  bindMotionCardElement,
  getPluginIcon,
  type MotionCardHandle,
} from '../sdk/primitives';
import type { PluginManifest, PluginStateRecord } from '../sdk/types';

function readShellCssVars(): Record<string, string> {
  const shell =
    document.querySelector('#root .orbit-shell') ||
    document.querySelector('.orbit-shell') ||
    document.documentElement;
  const cs = getComputedStyle(shell);
  const rootCs = getComputedStyle(document.documentElement);
  const keys = [
    '--glass-rgb',
    '--glass-strong-rgb',
    '--glass-alpha',
    '--glass-blur',
    '--glass-border',
    '--glass-border-hover',
    '--glass-highlight',
    '--ink',
    '--ink-muted',
    '--ink-subtle',
    '--hero-ink',
    '--hero-ink-muted',
    '--hero-shadow',
    '--pill-bg',
    '--pill-hover',
    '--hover-bg',
    '--input-bg',
    '--code-bg',
    '--track-bg',
    '--brand',
    '--brand-solid',
    '--ok',
    '--warn',
    '--danger',
    '--radius-card',
    '--radius-lg',
    '--radius-sm',
    '--orbit-font',
  ];
  const vars: Record<string, string> = {};
  for (const k of keys) {
    const val = cs.getPropertyValue(k).trim() || rootCs.getPropertyValue(k).trim();
    if (val) vars[k] = val;
  }
  return vars;
}

interface ExternalWidgetHostProps {
  manifest: PluginManifest;
  record: PluginStateRecord;
  title?: string;
  compact?: boolean;
  cardless?: boolean;
}

export function ExternalWidgetHost({
  manifest,
  record,
  title,
  compact = false,
  cardless = false,
}: ExternalWidgetHostProps) {
  const host = useOrbitHost();
  const [reloadKey, setReloadKey] = useState(0);
  const [frameHeight, setFrameHeight] = useState(compact ? 320 : 96);
  const [esmError, setEsmError] = useState<string | null>(null);
  const surfaceRef = useRef<MotionCardHandle>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const iframePointerCleanupRef = useRef<(() => void) | null>(null);
  const pointerInIframeRef = useRef(false);
  const esmMountRef = useRef<HTMLDivElement>(null);
  const esmThemeListenersRef = useRef<
    Set<
      (payload: {
        theme: 'dark' | 'light';
        cardless: boolean;
        animations: boolean;
        spotlight: boolean;
        vars: Record<string, string>;
      }) => void
    >
  >(new Set());
  const esmMotionCleanupsRef = useRef<Set<() => void>>(new Set());

  const ext = manifest.external;
  const entry = ext?.entry || 'widget.html';
  const renderMode =
    ext?.renderMode || (entry.endsWith('.mjs') || entry.endsWith('.js') ? 'esm' : 'iframe');
  const assetUrl = `/api/p/${encodeURIComponent(manifest.id)}/assets/${entry}?v=${encodeURIComponent(manifest.version)}_${reloadKey}`;

  const styleManaged = (record.style?.managed ?? manifest.style?.managed) !== false;
  const hideHeader = Boolean(record.style?.hideHeader ?? manifest.style?.hideHeader) || cardless;
  const theme = host.resolvedTheme;
  const animationsEnabled = host.settings.enableAnimations !== false;
  const spotlightEnabled = host.settings.enableTilt && animationsEnabled && !host.layoutEditing;

  const spotlightEnabledRef = useRef(spotlightEnabled);
  spotlightEnabledRef.current = spotlightEnabled;

  const forwardIframePointer = useCallback((clientX: number, clientY: number) => {
    const iframe = iframeRef.current;
    const surface = surfaceRef.current;
    const card = surface?.getElement();
    if (!iframe || !surface || !card) return;

    // Walk un-transformed CSS layout offsets from iframe up to MotionCard so spotlight & tilt
    // remain pixel-accurate with zero 3D-perspective drift.
    let ox = 0;
    let oy = 0;
    let cur: HTMLElement | null = iframe;
    while (cur && cur !== card) {
      ox += cur.offsetLeft;
      oy += cur.offsetTop;
      cur = cur.offsetParent as HTMLElement | null;
    }

    if (cur === card) {
      surface.updatePointerLocal(ox + clientX, oy + clientY);
    } else {
      const fRect = iframe.getBoundingClientRect();
      const cw = iframe.clientWidth || fRect.width || 1;
      const ch = iframe.clientHeight || fRect.height || 1;
      surface.updatePointerFromClient(
        fRect.left + (clientX / cw) * fRect.width,
        fRect.top + (clientY / ch) * fRect.height,
      );
    }
  }, []);

  const clearIframePointerIfOutside = useCallback(() => {
    pointerInIframeRef.current = false;
    const card = surfaceRef.current?.getElement();
    if (!card || !card.matches(':hover')) {
      surfaceRef.current?.clearPointer();
    }
  }, []);

  // Automatically bind passive pointer listeners onto same-origin iframes so ALL iframe
  // plugins receive seamless host spotlight & 3D micro-tilt without custom plugin code.
  const bindSameOriginIframePointer = useCallback(() => {
    iframePointerCleanupRef.current?.();
    iframePointerCleanupRef.current = null;

    if (compact) return;
    const iframe = iframeRef.current;
    if (!iframe) return;

    try {
      const doc = iframe.contentDocument;
      const win = iframe.contentWindow as (Window & { __orbitHostPointerBound?: boolean }) | null;
      if (!doc || !win) return;

      win.__orbitHostPointerBound = true;

      const onFrameMove = (ev: MouseEvent) => {
        pointerInIframeRef.current = true;
        forwardIframePointer(ev.clientX, ev.clientY);
      };
      const onFrameLeave = () => {
        clearIframePointerIfOutside();
      };

      doc.addEventListener('mousemove', onFrameMove, { passive: true });
      doc.documentElement?.addEventListener('mouseleave', onFrameLeave, { passive: true });

      iframePointerCleanupRef.current = () => {
        try {
          doc.removeEventListener('mousemove', onFrameMove);
          doc.documentElement?.removeEventListener('mouseleave', onFrameLeave);
          delete win.__orbitHostPointerBound;
        } catch {
          // ignore unloaded document
        }
      };
    } catch {
      // Cross-origin iframe: rely on OrbitPluginSDK's `orbit:pointer` postMessage bridge
    }
  }, [clearIframePointerIfOutside, compact, forwardIframePointer]);

  useEffect(() => {
    return () => {
      iframePointerCleanupRef.current?.();
      iframePointerCleanupRef.current = null;
    };
  }, []);

  // Guard against fast cursor exits out of an iframe directly onto the host page
  useEffect(() => {
    if (compact || renderMode !== 'iframe') return;
    const onHostMove = (ev: MouseEvent) => {
      if (!pointerInIframeRef.current) return;
      const card = surfaceRef.current?.getElement();
      if (!card || !(ev.target instanceof Node) || !card.contains(ev.target)) {
        pointerInIframeRef.current = false;
        surfaceRef.current?.clearPointer();
      }
    };
    document.addEventListener('mousemove', onHostMove, { passive: true });
    return () => document.removeEventListener('mousemove', onHostMove);
  }, [compact, renderMode]);

  const safeConfig = useMemo(() => {
    const out: Record<string, unknown> = {};
    const fields = manifest.external?.configFields || [];
    const secretKeys = new Set<string>();
    const boolKeys = new Set<string>();
    const parseBool = (v: unknown) => {
      if (typeof v === 'boolean') return v;
      if (typeof v === 'string') {
        const low = v.trim().toLowerCase();
        return low === 'true' || low === '1';
      }
      return Boolean(v);
    };
    for (const f of fields) {
      if (f.secret || f.type === 'password') {
        secretKeys.add(f.key);
      } else {
        if (f.type === 'boolean') boolKeys.add(f.key);
        if (f.defaultValue !== undefined) {
          out[f.key] = f.type === 'boolean' ? parseBool(f.defaultValue) : f.defaultValue;
        }
      }
    }
    for (const [k, v] of Object.entries(record.config || {})) {
      if (!secretKeys.has(k)) {
        out[k] = boolKeys.has(k) ? parseBool(v) : v;
      }
    }
    return out;
  }, [manifest.external?.configFields, record.config]);

  const pushTheme = useCallback(() => {
    const vars = styleManaged ? readShellCssVars() : {};
    const iframe = iframeRef.current;
    if (iframe) {
      // Directly sync color-scheme, animation/spotlight flags & transparent canvas on same-origin iframe
      try {
        const doc = iframe.contentDocument;
        if (doc?.documentElement) {
          doc.documentElement.style.colorScheme = theme;
          doc.documentElement.style.backgroundColor = 'transparent';
          doc.documentElement.dataset.theme = theme;
          doc.documentElement.dataset.glass = theme;
          doc.documentElement.dataset.cardless = cardless ? 'true' : 'false';
          doc.documentElement.dataset.orbitAnimations = animationsEnabled ? 'on' : 'off';
          doc.documentElement.dataset.orbitSpotlight = spotlightEnabled ? 'on' : 'off';
          if (styleManaged) {
            for (const [k, v] of Object.entries(vars)) {
              doc.documentElement.style.setProperty(k, v);
            }
          }
        }
        if (doc?.body) {
          doc.body.style.backgroundColor = 'transparent';
        }
      } catch {
        // cross-origin iframe fallback: rely on postMessage below
      }

      iframe.contentWindow?.postMessage(
        {
          type: 'orbit:theme',
          theme,
          mode: theme,
          managed: styleManaged,
          cardless,
          vars,
          animations: animationsEnabled,
          spotlight: spotlightEnabled,
          cdnBase: host.cdnBase,
          zone: host.zone,
          isGuest: host.isGuest,
          config: safeConfig,
        },
        window.location.origin,
      );
    }

    // Also notify active ESM plugin listeners without remounting
    if (esmThemeListenersRef.current.size > 0) {
      const payload = {
        theme,
        cardless,
        animations: animationsEnabled,
        spotlight: spotlightEnabled,
        vars,
      };
      esmThemeListenersRef.current.forEach((cb) => {
        try {
          cb(payload);
        } catch {
          // isolate external listener error
        }
      });
    }
  }, [
    animationsEnabled,
    cardless,
    host.cdnBase,
    host.isGuest,
    host.zone,
    safeConfig,
    spotlightEnabled,
    styleManaged,
    theme,
  ]);

  useEffect(() => {
    pushTheme();
  }, [
    pushTheme,
    host.settings.glassAlpha,
    host.settings.glassBlur,
    host.settings.glassRadius,
    host.settings.fontConfig,
    host.settings.enableTilt,
  ]);

  useEffect(() => {
    if (renderMode !== 'iframe') return;
    const onMessage = async (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const payload = ev.data as {
        type?: string;
        reqId?: string;
        route?: string;
        query?: Record<string, string>;
        method?: string;
        body?: unknown;
        key?: string;
        value?: unknown;
        msg?: string;
        warn?: boolean;
        height?: number;
        action?: 'move' | 'leave';
        x?: number;
        y?: number;
      };
      if (!payload || typeof payload.type !== 'string') return;
      const reply = (ok: boolean, data?: unknown, error?: string, status?: number) => {
        iframeRef.current?.contentWindow?.postMessage(
          { type: `${payload.type}:res`, reqId: payload.reqId, ok, data, error, status },
          window.location.origin,
        );
      };

      try {
        switch (payload.type) {
          case 'orbit:ready': {
            pushTheme();
            bindSameOriginIframePointer();
            break;
          }
          case 'orbit:pointer': {
            if (payload.action === 'move' && typeof payload.x === 'number' && typeof payload.y === 'number') {
              pointerInIframeRef.current = true;
              forwardIframePointer(payload.x, payload.y);
            } else if (payload.action === 'leave') {
              clearIframePointerIfOutside();
            }
            break;
          }
          case 'orbit:resize': {
            if (typeof payload.height === 'number' && Number.isFinite(payload.height)) {
              setFrameHeight(Math.max(40, Math.min(620, Math.round(payload.height))));
            }
            break;
          }
          case 'orbit:toast': {
            if (payload.msg) host.toast(payload.msg, payload.warn);
            break;
          }
          case 'orbit:proxy': {
            const data = await api.callPluginProxy(manifest.id, payload.route || '', {
              method: payload.method || 'GET',
              query: payload.query,
              body: payload.body !== undefined ? JSON.stringify(payload.body) : undefined,
            });
            reply(true, data);
            break;
          }
          case 'orbit:kv:get': {
            const res = await api.getPluginKV(manifest.id, payload.key);
            reply(true, res);
            break;
          }
          case 'orbit:kv:set': {
            if (!payload.key) {
              reply(false, undefined, 'key required');
              return;
            }
            await api.setPluginKV(manifest.id, payload.key, payload.value);
            reply(true, { ok: true });
            break;
          }
          case 'orbit:kv:delete': {
            if (!payload.key) {
              reply(false, undefined, 'key required');
              return;
            }
            await api.deletePluginKV(manifest.id, payload.key);
            reply(true, { ok: true });
            break;
          }
        }
      } catch (err) {
        if (err instanceof APIError) {
          reply(false, err.data, err.message || 'plugin bridge error', err.status);
        } else {
          reply(false, undefined, (err as Error).message || 'plugin bridge error');
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [
    bindSameOriginIframePointer,
    clearIframePointerIfOutside,
    forwardIframePointer,
    host,
    manifest.id,
    pushTheme,
    renderMode,
  ]);

  useEffect(() => {
    if (renderMode !== 'esm') return;
    const container = esmMountRef.current;
    if (!container) return;

    let cancelled = false;
    let cleanup: void | (() => void);
    let modRef: { unmount?: (el: HTMLElement) => void } | null = null;
    setEsmError(null);
    container.innerHTML = '';
    esmThemeListenersRef.current.clear();
    esmMotionCleanupsRef.current.forEach((fn) => fn());
    esmMotionCleanupsRef.current.clear();

    void import(/* @vite-ignore */ assetUrl)
      .then((mod) => {
        if (cancelled) return;
        modRef = mod as {
          mount?: (el: HTMLElement, ctx: Record<string, unknown>) => void | (() => void);
          unmount?: (el: HTMLElement) => void;
        };
        const ctx = {
          theme,
          managed: styleManaged,
          cardless,
          animations: animationsEnabled,
          spotlight: spotlightEnabled,
          vars: styleManaged ? readShellCssVars() : {},
          motion: {
            bindCard: (target: HTMLElement, opts?: { disabled?: boolean }) => {
              const unbind = bindMotionCardElement(target, {
                isEnabled: () => spotlightEnabledRef.current,
                disabled: opts?.disabled,
              });
              esmMotionCleanupsRef.current.add(unbind);
              return () => {
                unbind();
                esmMotionCleanupsRef.current.delete(unbind);
              };
            },
          },
          onThemeChange: (
            cb: (p: {
              theme: 'dark' | 'light';
              cardless: boolean;
              animations: boolean;
              spotlight: boolean;
              vars: Record<string, string>;
            }) => void,
          ) => {
            esmThemeListenersRef.current.add(cb);
            return () => esmThemeListenersRef.current.delete(cb);
          },
          zone: host.zone,
          isGuest: host.isGuest,
          cdnBase: host.cdnBase,
          config: record.config,
          toast: host.toast,
          proxy: (
            route: string,
            init?: RequestInit & { query?: Record<string, string> },
          ) => api.callPluginProxy(manifest.id, route, init),
          kv: {
            get: (key?: string) => api.getPluginKV(manifest.id, key),
            set: (key: string, value: unknown) => api.setPluginKV(manifest.id, key, value),
            delete: (key: string) => api.deletePluginKV(manifest.id, key),
          },
        };
        if (
          typeof (
            modRef as {
              mount?: (el: HTMLElement, ctx: Record<string, unknown>) => void | (() => void);
            }
          ).mount === 'function'
        ) {
          cleanup = (
            modRef as {
              mount: (el: HTMLElement, ctx: Record<string, unknown>) => void | (() => void);
            }
          ).mount(container, ctx);
        } else {
          setEsmError('ESM 插件缺少 mount(el, ctx) 导出');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setEsmError((err as Error).message || '加载扩展组件失败');
        }
      });

    return () => {
      cancelled = true;
      esmThemeListenersRef.current.clear();
      esmMotionCleanupsRef.current.forEach((fn) => fn());
      esmMotionCleanupsRef.current.clear();
      if (typeof cleanup === 'function') cleanup();
      else if (modRef?.unmount) modRef.unmount(container);
      container.innerHTML = '';
    };
    // Theme/motion updates are dispatched reactively via onThemeChange without remounting
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetUrl, host.isGuest, host.zone, manifest.id, record.config, renderMode]);

  const cardInner = (
    <div
      data-theme={theme}
      data-cardless={cardless ? 'true' : 'false'}
      className={
        compact
          ? 'space-y-2'
          : cardless
            ? 'p-1 h-full flex flex-col'
            : hideHeader
              ? 'p-3.5 h-full flex flex-col'
              : 'p-4 space-y-2.5 h-full flex flex-col'
      }
    >
      {!hideHeader && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center shrink-0" style={{ color: 'var(--brand)' }}>
              {getPluginIcon(manifest.icon || 'plug', 'w-4 h-4')}
            </span>
            <span className="font-semibold truncate leading-snug">{title || manifest.name}</span>
          </div>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="relative z-[3] p-1 rounded-lg orbit-hover inline-flex items-center justify-center cursor-pointer shrink-0"
            style={{ color: 'var(--ink-muted)' }}
            title="刷新"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!ext ? (
        <div className="text-xs py-6 text-center" style={{ color: 'var(--ink-muted)' }}>
          {manifest.description || manifest.name}
        </div>
      ) : renderMode === 'esm' ? (
        <div className="min-h-[80px]">
          {esmError ? (
            <div
              className="text-xs p-3 rounded-xl"
              style={{ background: 'var(--pill-bg)', color: 'var(--danger)' }}
            >
              {esmError}
            </div>
          ) : (
            <div ref={esmMountRef} className="w-full" />
          )}
        </div>
      ) : (
        <iframe
          ref={iframeRef}
          src={assetUrl}
          title={title || manifest.name}
          onLoad={() => {
            pushTheme();
            bindSameOriginIframePointer();
          }}
          sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
          className="w-full border-0 rounded-xl bg-transparent block"
          style={{ height: `${frameHeight}px`, colorScheme: theme }}
        />
      )}
    </div>
  );

  if (compact) return cardInner;

  return (
    <WidgetSurface
      ref={surfaceRef}
      cardless={cardless}
      managed={styleManaged}
      enableTilt={host.settings.enableTilt && animationsEnabled}
      layoutEditing={host.layoutEditing}
    >
      {cardInner}
    </WidgetSurface>
  );
}
