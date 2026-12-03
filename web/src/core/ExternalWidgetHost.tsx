import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, RefreshCw } from 'lucide-react';
import { APIError, api } from '../api/client';
import { useOrbitHost } from '../sdk/host';
import {
  WidgetSurface,
  bindMotionCardElement,
  getPluginIcon,
  type MotionCardHandle,
} from '../sdk/primitives';
import type {
  PluginManifest,
  PluginStateRecord,
  WidgetContrib,
  WidgetDetailSize,
  WidgetDetailTrigger,
} from '../sdk/types';

const INTERACTIVE_DETAIL_SELECTOR =
  'button, a, input, select, textarea, label, summary, details, [role="button"], [role="tab"], [role="switch"], [role="menuitem"], [role="option"], [contenteditable="true"], [data-no-detail]';

const PLUGIN_KV_SYNC_EVENT = 'orbit:plugin-kv-sync';

interface PluginKvSyncDetail {
  pluginId: string;
  key: string;
  value?: unknown;
  deleted?: boolean;
  sourceId: string;
}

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

function normalizeDetailSize(raw?: string): WidgetDetailSize | undefined {
  if (raw === 'sm' || raw === 'md' || raw === 'lg' || raw === 'xl') return raw;
  return undefined;
}

function normalizeDetailTrigger(raw?: string): WidgetDetailTrigger | undefined {
  if (raw === 'click' || raw === 'button' || raw === 'both' || raw === 'manual') return raw;
  return undefined;
}

interface SdkDetailConfigOverride {
  enabled: boolean;
  title?: string;
  subtitle?: string;
  size?: WidgetDetailSize;
  trigger?: WidgetDetailTrigger;
}

interface ExternalWidgetHostProps {
  manifest: PluginManifest;
  record: PluginStateRecord;
  widget?: WidgetContrib;
  widgetKey?: string;
  title?: string;
  compact?: boolean;
  cardless?: boolean;
  viewMode?: 'card' | 'detail' | 'settings';
  subTab?: string;
  detailPayload?: unknown;
  reloadNonce?: number;
  onCloseDetail?: () => void;
}

export function ExternalWidgetHost({
  manifest,
  record,
  widget,
  widgetKey,
  title,
  compact = false,
  cardless = false,
  viewMode = 'card',
  subTab = '',
  detailPayload = null,
  reloadNonce = 0,
  onCloseDetail,
}: ExternalWidgetHostProps) {
  const host = useOrbitHost();
  const instanceIdRef = useRef(`ewh_${Math.random().toString(36).slice(2, 10)}`);
  const [reloadKey, setReloadKey] = useState(0);
  const [frameHeight, setFrameHeight] = useState(
    viewMode === 'detail' ? 380 : viewMode === 'settings' ? 320 : compact ? 320 : 96,
  );
  const [esmError, setEsmError] = useState<string | null>(null);
  const [sdkDetailConfig, setSdkDetailConfig] = useState<SdkDetailConfigOverride | null>(null);

  const surfaceRef = useRef<MotionCardHandle>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const iframeBindingsCleanupRef = useRef<(() => void) | null>(null);
  const pointerInIframeRef = useRef(false);
  const esmMountRef = useRef<HTMLDivElement>(null);
  const esmThemeListenersRef = useRef<
    Set<
      (payload: {
        theme: 'dark' | 'light';
        cardless: boolean;
        animations: boolean;
        spotlight: boolean;
        view: 'card' | 'detail' | 'settings';
        subTab: string;
        detailEnabled: boolean;
        detailTrigger: WidgetDetailTrigger;
        detailPayload: unknown;
        layoutEditing: boolean;
        vars: Record<string, string>;
      }) => void
    >
  >(new Set());
  const esmKvListenersRef = useRef<
    Set<(payload: { key: string; value?: unknown; deleted: boolean }) => void>
  >(new Set());
  const esmMotionCleanupsRef = useRef<Set<() => void>>(new Set());

  const ext = manifest.external;
  const manifestDetail = widget?.detail;

  // Detail modal is strictly opt-in: enabled only when declared in manifest or configured via SDK
  const detailEnabled = Boolean(
    sdkDetailConfig !== null ? sdkDetailConfig.enabled : manifestDetail?.enabled,
  );
  const detailTrigger: WidgetDetailTrigger =
    sdkDetailConfig?.trigger || normalizeDetailTrigger(manifestDetail?.trigger) || 'both';
  const detailSize: WidgetDetailSize =
    sdkDetailConfig?.size || normalizeDetailSize(manifestDetail?.size) || 'lg';
  const detailTitle = sdkDetailConfig?.title || manifestDetail?.title;
  const detailSubtitle = sdkDetailConfig?.subtitle || manifestDetail?.subtitle;

  const isCardView = viewMode === 'card';
  const canClickOpenDetail =
    isCardView &&
    detailEnabled &&
    !host.layoutEditing &&
    (detailTrigger === 'click' || detailTrigger === 'both');
  const showDetailButton =
    isCardView &&
    detailEnabled &&
    !host.layoutEditing &&
    (detailTrigger === 'button' || detailTrigger === 'both');

  const resolvedEntry = useMemo(() => {
    if (viewMode === 'detail' && manifestDetail?.entry) {
      return manifestDetail.entry;
    }
    if (viewMode === 'settings' && ext?.settingsEntry) {
      return ext.settingsEntry;
    }
    return ext?.entry || 'widget.html';
  }, [ext?.entry, ext?.settingsEntry, manifestDetail?.entry, viewMode]);

  const renderMode = useMemo<'iframe' | 'esm'>(() => {
    if (viewMode === 'detail' && manifestDetail?.renderMode) {
      return manifestDetail.renderMode;
    }
    if (viewMode === 'detail' && manifestDetail?.entry) {
      return manifestDetail.entry.endsWith('.mjs') || manifestDetail.entry.endsWith('.js')
        ? 'esm'
        : 'iframe';
    }
    if (viewMode === 'settings' && ext?.settingsEntry) {
      return ext.settingsEntry.endsWith('.mjs') || ext.settingsEntry.endsWith('.js')
        ? 'esm'
        : 'iframe';
    }
    return (
      ext?.renderMode ||
      (resolvedEntry.endsWith('.mjs') || resolvedEntry.endsWith('.js') ? 'esm' : 'iframe')
    );
  }, [ext?.renderMode, ext?.settingsEntry, manifestDetail?.entry, manifestDetail?.renderMode, resolvedEntry, viewMode]);

  const assetUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set('v', `${manifest.version}_${reloadKey}_${reloadNonce}`);
    params.set('view', viewMode);
    if (subTab) params.set('sub', subTab);
    return `/api/p/${encodeURIComponent(manifest.id)}/assets/${resolvedEntry}?${params.toString()}`;
  }, [manifest.id, manifest.version, reloadKey, reloadNonce, resolvedEntry, subTab, viewMode]);

  const effectiveCardless = isCardView ? cardless : false;
  const styleManaged = (record.style?.managed ?? manifest.style?.managed) !== false;
  const hideHeader =
    !isCardView ||
    Boolean(record.style?.hideHeader ?? manifest.style?.hideHeader) ||
    effectiveCardless;
  const theme = host.resolvedTheme;
  const animationsEnabled = host.settings.enableAnimations !== false;
  const spotlightEnabled =
    isCardView && host.settings.enableTilt && animationsEnabled && !host.layoutEditing;

  const spotlightEnabledRef = useRef(spotlightEnabled);
  spotlightEnabledRef.current = spotlightEnabled;

  const handleOpenDetail = useCallback(
    (opts?: { title?: string; subtitle?: string; size?: WidgetDetailSize; payload?: unknown }) => {
      if (host.layoutEditing) return;
      host.openWidgetDetail({
        widgetKey: widgetKey || `${manifest.id}:${widget?.id || 'main'}`,
        pluginId: manifest.id,
        widgetId: widget?.id || 'main',
        title: opts?.title || detailTitle || title || manifest.name,
        subtitle: opts?.subtitle || detailSubtitle,
        size: normalizeDetailSize(opts?.size) || detailSize,
        payload: opts?.payload,
      });
    },
    [
      detailSize,
      detailSubtitle,
      detailTitle,
      host,
      manifest.id,
      manifest.name,
      title,
      widget?.id,
      widgetKey,
    ],
  );

  const handleOpenDetailRef = useRef(handleOpenDetail);
  handleOpenDetailRef.current = handleOpenDetail;

  const canClickOpenDetailRef = useRef(canClickOpenDetail);
  canClickOpenDetailRef.current = canClickOpenDetail;

  const broadcastKvChange = useCallback(
    (key: string, value: unknown, deleted: boolean) => {
      window.dispatchEvent(
        new CustomEvent<PluginKvSyncDetail>(PLUGIN_KV_SYNC_EVENT, {
          detail: {
            pluginId: manifest.id,
            key,
            value,
            deleted,
            sourceId: instanceIdRef.current,
          },
        }),
      );
    },
    [manifest.id],
  );

  useEffect(() => {
    const onKvSync = (ev: Event) => {
      const detail = (ev as CustomEvent<PluginKvSyncDetail>).detail;
      if (!detail || detail.pluginId !== manifest.id || detail.sourceId === instanceIdRef.current) {
        return;
      }
      if (renderMode === 'iframe') {
        iframeRef.current?.contentWindow?.postMessage(
          {
            type: 'orbit:kv:changed',
            key: detail.key,
            value: detail.value,
            deleted: Boolean(detail.deleted),
          },
          window.location.origin,
        );
      }
      if (esmKvListenersRef.current.size > 0) {
        esmKvListenersRef.current.forEach((cb) => {
          try {
            cb({ key: detail.key, value: detail.value, deleted: Boolean(detail.deleted) });
          } catch {
            // isolate external listener error
          }
        });
      }
    };
    window.addEventListener(PLUGIN_KV_SYNC_EVENT, onKvSync);
    return () => window.removeEventListener(PLUGIN_KV_SYNC_EVENT, onKvSync);
  }, [manifest.id, renderMode]);

  const forwardIframePointer = useCallback((clientX: number, clientY: number) => {
    const iframe = iframeRef.current;
    const surface = surfaceRef.current;
    const card = surface?.getElement();
    if (!iframe || !surface || !card) return;

    const fRect = iframe.getBoundingClientRect();
    const cw = iframe.clientWidth || fRect.width || 1;
    const ch = iframe.clientHeight || fRect.height || 1;
    surface.updatePointerFromClient(
      fRect.left + (clientX / cw) * fRect.width,
      fRect.top + (clientY / ch) * fRect.height,
    );
  }, []);

  const clearIframePointerIfOutside = useCallback(() => {
    pointerInIframeRef.current = false;
    const card = surfaceRef.current?.getElement();
    if (!card || !card.matches(':hover')) {
      surfaceRef.current?.clearPointer();
    }
  }, []);

  // Automatically bind passive pointer & detail-click listeners onto same-origin card iframes
  const bindSameOriginIframeInteractions = useCallback(() => {
    iframeBindingsCleanupRef.current?.();
    iframeBindingsCleanupRef.current = null;

    if (compact || !isCardView) return;
    const iframe = iframeRef.current;
    if (!iframe) return;

    try {
      const doc = iframe.contentDocument;
      const win = iframe.contentWindow as
        | (Window & {
            __orbitHostPointerBound?: boolean;
            __orbitHostDetailClickBound?: boolean;
          })
        | null;
      if (!doc || !win) return;

      win.__orbitHostPointerBound = true;
      win.__orbitHostDetailClickBound = true;

      const onFrameMove = (ev: MouseEvent) => {
        pointerInIframeRef.current = true;
        forwardIframePointer(ev.clientX, ev.clientY);
      };
      const onFrameLeave = () => {
        clearIframePointerIfOutside();
      };
      const onFrameClick = (ev: MouseEvent) => {
        if (!canClickOpenDetailRef.current) return;
        if (ev.defaultPrevented || ev.button !== 0) return;
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
        const sel = win.getSelection?.();
        if (sel && sel.toString().trim().length > 0) return;
        const target = ev.target as HTMLElement | null;
        if (target?.closest?.(INTERACTIVE_DETAIL_SELECTOR)) return;
        handleOpenDetailRef.current();
      };

      doc.addEventListener('mousemove', onFrameMove, { passive: true });
      doc.documentElement?.addEventListener('mouseleave', onFrameLeave, { passive: true });
      doc.addEventListener('click', onFrameClick);

      iframeBindingsCleanupRef.current = () => {
        try {
          doc.removeEventListener('mousemove', onFrameMove);
          doc.documentElement?.removeEventListener('mouseleave', onFrameLeave);
          doc.removeEventListener('click', onFrameClick);
          delete win.__orbitHostPointerBound;
          delete win.__orbitHostDetailClickBound;
        } catch {
          // ignore unloaded document
        }
      };
    } catch {
      // Cross-origin iframe: rely on OrbitPluginSDK postMessage bridge
    }
  }, [clearIframePointerIfOutside, compact, forwardIframePointer, isCardView]);

  useEffect(() => {
    return () => {
      iframeBindingsCleanupRef.current?.();
      iframeBindingsCleanupRef.current = null;
    };
  }, []);

  // Guard against fast cursor exits out of an iframe directly onto the host page
  useEffect(() => {
    if (compact || !isCardView || renderMode !== 'iframe') return;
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
  }, [compact, isCardView, renderMode]);

  const configVersionRef = useRef(0);
  const lastConfigSigRef = useRef<string>('');
  const configVersion = useMemo(() => {
    const sig = JSON.stringify(record.config || {});
    if (lastConfigSigRef.current && lastConfigSigRef.current !== sig) {
      configVersionRef.current += 1;
    }
    lastConfigSigRef.current = sig;
    return configVersionRef.current;
  }, [record.config]);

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
      try {
        const doc = iframe.contentDocument;
        if (doc?.documentElement) {
          doc.documentElement.style.colorScheme = theme;
          doc.documentElement.style.backgroundColor = 'transparent';
          doc.documentElement.dataset.theme = theme;
          doc.documentElement.dataset.glass = theme;
          doc.documentElement.dataset.cardless = effectiveCardless ? 'true' : 'false';
          doc.documentElement.dataset.view = viewMode;
          doc.documentElement.dataset.detailClick = canClickOpenDetail ? 'true' : 'false';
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
          cardless: effectiveCardless,
          view: viewMode,
          subTab,
          detailEnabled,
          detailTrigger,
          detailPayload,
          layoutEditing: host.layoutEditing,
          vars,
          animations: animationsEnabled,
          spotlight: spotlightEnabled,
          cdnBase: host.cdnBase,
          zone: host.zone,
          isGuest: host.isGuest,
          config: safeConfig,
          configVersion,
        },
        window.location.origin,
      );
    }

    if (esmThemeListenersRef.current.size > 0) {
      const payload = {
        theme,
        cardless: effectiveCardless,
        animations: animationsEnabled,
        spotlight: spotlightEnabled,
        view: viewMode,
        subTab,
        detailEnabled,
        detailTrigger,
        detailPayload,
        layoutEditing: host.layoutEditing,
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
    canClickOpenDetail,
    configVersion,
    detailEnabled,
    detailPayload,
    detailTrigger,
    effectiveCardless,
    host.cdnBase,
    host.isGuest,
    host.layoutEditing,
    host.zone,
    safeConfig,
    spotlightEnabled,
    styleManaged,
    subTab,
    theme,
    viewMode,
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
        title?: string;
        subtitle?: string;
        size?: string;
        trigger?: string;
        enabled?: boolean;
        payload?: unknown;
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
            bindSameOriginIframeInteractions();
            break;
          }
          case 'orbit:pointer': {
            if (!isCardView) break;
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
              const minH = isCardView ? 40 : 180;
              const maxH = isCardView ? 620 : 2400;
              setFrameHeight(Math.max(minH, Math.min(maxH, Math.round(payload.height))));
            }
            break;
          }
          case 'orbit:toast': {
            if (payload.msg) host.toast(payload.msg, payload.warn);
            break;
          }
          case 'orbit:detail:open': {
            handleOpenDetailRef.current({
              title: typeof payload.title === 'string' ? payload.title : undefined,
              subtitle: typeof payload.subtitle === 'string' ? payload.subtitle : undefined,
              size: normalizeDetailSize(payload.size),
              payload: payload.payload,
            });
            break;
          }
          case 'orbit:detail:close': {
            if (onCloseDetail) onCloseDetail();
            else host.closeWidgetDetail();
            break;
          }
          case 'orbit:detail:config': {
            setSdkDetailConfig({
              enabled: Boolean(payload.enabled),
              title: typeof payload.title === 'string' ? payload.title : undefined,
              subtitle: typeof payload.subtitle === 'string' ? payload.subtitle : undefined,
              size: normalizeDetailSize(payload.size),
              trigger: normalizeDetailTrigger(payload.trigger),
            });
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
            broadcastKvChange(payload.key, payload.value, false);
            reply(true, { ok: true });
            break;
          }
          case 'orbit:kv:delete': {
            if (!payload.key) {
              reply(false, undefined, 'key required');
              return;
            }
            await api.deletePluginKV(manifest.id, payload.key);
            broadcastKvChange(payload.key, undefined, true);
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
    bindSameOriginIframeInteractions,
    broadcastKvChange,
    clearIframePointerIfOutside,
    forwardIframePointer,
    host,
    isCardView,
    manifest.id,
    onCloseDetail,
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
    esmKvListenersRef.current.clear();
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
          cardless: effectiveCardless,
          animations: animationsEnabled,
          spotlight: spotlightEnabled,
          view: viewMode,
          isDetail: viewMode === 'detail',
          subTab,
          detailEnabled,
          detailTrigger,
          detailPayload,
          layoutEditing: host.layoutEditing,
          vars: styleManaged ? readShellCssVars() : {},
          openDetail: (opts?: {
            title?: string;
            subtitle?: string;
            size?: WidgetDetailSize;
            payload?: unknown;
          }) => handleOpenDetailRef.current(opts),
          closeDetail: () => {
            if (onCloseDetail) onCloseDetail();
            else host.closeWidgetDetail();
          },
          configureDetail: (opts: {
            enabled: boolean;
            title?: string;
            subtitle?: string;
            size?: WidgetDetailSize;
            trigger?: WidgetDetailTrigger;
          }) => {
            setSdkDetailConfig({
              enabled: Boolean(opts?.enabled),
              title: opts?.title,
              subtitle: opts?.subtitle,
              size: normalizeDetailSize(opts?.size),
              trigger: normalizeDetailTrigger(opts?.trigger),
            });
          },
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
              view: 'card' | 'detail' | 'settings';
              subTab: string;
              detailEnabled: boolean;
              detailTrigger: WidgetDetailTrigger;
              detailPayload: unknown;
              layoutEditing: boolean;
              vars: Record<string, string>;
            }) => void,
          ) => {
            esmThemeListenersRef.current.add(cb);
            return () => esmThemeListenersRef.current.delete(cb);
          },
          onKvChange: (
            cb: (p: { key: string; value?: unknown; deleted: boolean }) => void,
          ) => {
            esmKvListenersRef.current.add(cb);
            return () => esmKvListenersRef.current.delete(cb);
          },
          zone: host.zone,
          isGuest: host.isGuest,
          cdnBase: host.cdnBase,
          config: safeConfig,
          toast: host.toast,
          proxy: (
            route: string,
            init?: RequestInit & { query?: Record<string, string> },
          ) => api.callPluginProxy(manifest.id, route, init),
          kv: {
            get: (key?: string) => api.getPluginKV(manifest.id, key),
            set: async (key: string, value: unknown) => {
              const res = await api.setPluginKV(manifest.id, key, value);
              broadcastKvChange(key, value, false);
              return res;
            },
            delete: async (key: string) => {
              const res = await api.deletePluginKV(manifest.id, key);
              broadcastKvChange(key, undefined, true);
              return res;
            },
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
      esmKvListenersRef.current.clear();
      esmMotionCleanupsRef.current.forEach((fn) => fn());
      esmMotionCleanupsRef.current.clear();
      if (typeof cleanup === 'function') cleanup();
      else if (modRef?.unmount) modRef.unmount(container);
      container.innerHTML = '';
    };
    // Theme/motion updates are dispatched reactively via onThemeChange without remounting
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetUrl, host.isGuest, host.zone, manifest.id, record.config, renderMode, viewMode]);

  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!canClickOpenDetail) return;
    if (e.defaultPrevented || e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const sel = window.getSelection?.();
    if (sel && sel.toString().trim().length > 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.(INTERACTIVE_DETAIL_SELECTOR)) return;
    handleOpenDetail();
  };

  const cardInner = (
    <div
      data-theme={theme}
      data-cardless={effectiveCardless ? 'true' : 'false'}
      data-view={viewMode}
      onClick={handleContainerClick}
      className={`group/extwidget relative ${
        compact
          ? 'space-y-2'
          : effectiveCardless
            ? 'p-1 h-full flex flex-col'
            : hideHeader
              ? 'p-3.5 h-full flex flex-col'
              : 'p-4 space-y-2.5 h-full flex flex-col'
      }${canClickOpenDetail ? ' cursor-pointer' : ''}`}
    >
      {!hideHeader && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center shrink-0" style={{ color: 'var(--brand)' }}>
              {getPluginIcon(manifest.icon || 'plug', 'w-4 h-4')}
            </span>
            <span className="font-semibold truncate leading-snug">{title || manifest.name}</span>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            {showDetailButton && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenDetail();
                }}
                className="relative z-[3] p-1 rounded-lg orbit-hover inline-flex items-center justify-center cursor-pointer shrink-0"
                style={{ color: 'var(--ink-muted)' }}
                title="展开大卡片查看详情"
                aria-label="展开大卡片查看详情"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setReloadKey((k) => k + 1);
              }}
              className="relative z-[3] p-1 rounded-lg orbit-hover inline-flex items-center justify-center cursor-pointer shrink-0"
              style={{ color: 'var(--ink-muted)' }}
              title="刷新"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {hideHeader && showDetailButton && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleOpenDetail();
          }}
          className="absolute top-2 right-2 z-[5] w-6 h-6 rounded-lg inline-flex items-center justify-center cursor-pointer opacity-0 group-hover/extwidget:opacity-100 focus:opacity-100 transition-opacity orbit-hover"
          style={{
            background: effectiveCardless ? 'rgba(15, 23, 42, 0.45)' : 'var(--pill-bg)',
            border: '1px solid var(--glass-border)',
            color: effectiveCardless ? '#ffffff' : 'var(--ink-muted)',
          }}
          title="展开大卡片查看详情"
          aria-label="展开大卡片查看详情"
        >
          <Maximize2 className="w-3 h-3" />
        </button>
      )}

      {!ext ? (
        <div className="text-xs py-6 text-center" style={{ color: 'var(--ink-muted)' }}>
          {manifest.description || manifest.name}
        </div>
      ) : renderMode === 'esm' ? (
        <div className={isCardView ? 'min-h-[80px]' : 'min-h-[160px]'}>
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
        <div className={isCardView ? 'flex-1 min-h-0 overflow-y-auto overflow-x-hidden' : 'w-full'}>
          <iframe
            ref={iframeRef}
            src={assetUrl}
            title={title || manifest.name}
            onLoad={() => {
              pushTheme();
              bindSameOriginIframeInteractions();
            }}
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
            className="w-full border-0 rounded-xl bg-transparent block"
            style={{ height: `${frameHeight}px`, colorScheme: theme }}
          />
        </div>
      )}
    </div>
  );

  if (compact || !isCardView) return cardInner;

  return (
    <WidgetSurface
      ref={surfaceRef}
      cardless={effectiveCardless}
      managed={styleManaged}
      enableTilt={host.settings.enableTilt && animationsEnabled}
      layoutEditing={host.layoutEditing}
      data-iframe-host={renderMode === 'iframe' ? 'true' : undefined}
    >
      {cardInner}
    </WidgetSurface>
  );
}
