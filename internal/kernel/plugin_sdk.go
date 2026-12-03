package kernel

import "net/http"

// Canonical Orbit Plugin SDK assets served directly by the Orbit kernel at:
//   - GET /api/sdk/orbit-plugin.css
//   - GET /api/sdk/orbit-plugin.js
//
// Plugins (iframe & ESM) should reference these official endpoints directly
// rather than hand-rolling theme variables, hover styles, or spotlight/3D-tilt logic.

const orbitPluginSDKCSS = `/* Orbit Official Plugin SDK Stylesheet (/api/sdk/orbit-plugin.css) */
*, *::before, *::after {
  box-sizing: border-box;
}

:root {
  color-scheme: dark light;
  --orbit-font: system-ui, -apple-system, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  --radius-card: 10px;
  --radius-lg: 7px;
  --radius-sm: 5px;
  --ink: #f8fafc;
  --ink-muted: rgba(241, 245, 249, 0.68);
  --ink-subtle: rgba(241, 245, 249, 0.44);
  --hero-ink: #ffffff;
  --hero-ink-muted: rgba(255, 255, 255, 0.84);
  --hero-shadow: 0 2px 14px rgba(0, 0, 0, 0.42);
  --pill-bg: rgba(255, 255, 255, 0.085);
  --pill-hover: rgba(255, 255, 255, 0.16);
  --hover-bg: rgba(255, 255, 255, 0.1);
  --input-bg: rgba(255, 255, 255, 0.085);
  --code-bg: rgba(0, 0, 0, 0.28);
  --track-bg: rgba(255, 255, 255, 0.14);
  --glass-border: rgba(255, 255, 255, 0.16);
  --glass-border-hover: rgba(255, 255, 255, 0.34);
  --glass-highlight: rgba(255, 255, 255, 0.14);
  --brand: #818cf8;
  --brand-solid: #6366f1;
  --ok: #34d399;
  --warn: #fbbf24;
  --danger: #f87171;
}

:root[data-theme="dark"],
:root[data-glass="dark"] {
  color-scheme: dark;
}

:root[data-theme="light"],
:root[data-glass="light"] {
  color-scheme: light;
  --ink: #0f172a;
  --ink-muted: rgba(15, 23, 42, 0.65);
  --ink-subtle: rgba(15, 23, 42, 0.45);
  --pill-bg: rgba(15, 23, 42, 0.055);
  --pill-hover: rgba(15, 23, 42, 0.11);
  --hover-bg: rgba(15, 23, 42, 0.075);
  --input-bg: rgba(255, 255, 255, 0.56);
  --code-bg: rgba(15, 23, 42, 0.065);
  --track-bg: rgba(15, 23, 42, 0.12);
  --glass-border: rgba(15, 23, 42, 0.11);
  --glass-border-hover: rgba(15, 23, 42, 0.24);
  --glass-highlight: rgba(255, 255, 255, 0.72);
  --brand: #4f46e5;
  --brand-solid: #4f46e5;
  --ok: #059669;
  --warn: #d97706;
  --danger: #dc2626;
}

html, body {
  margin: 0;
  padding: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--orbit-font);
  font-size: 12px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
  overflow: hidden;
  transition: color 240ms ease;
}

button, input, select, textarea, code, pre, kbd {
  font-family: var(--orbit-font);
}

:root[data-cardless="true"] body {
  color: var(--hero-ink);
  text-shadow: var(--hero-shadow);
}

/* View-aware visibility helpers for single-entry plugins supporting detail big card */
:root[data-view="detail"] .orbit-card-only {
  display: none !important;
}

:root:not([data-view="detail"]) .orbit-detail-only {
  display: none !important;
}

:root[data-view="card"][data-detail-click="true"] body {
  cursor: pointer;
}

:root[data-view="card"][data-detail-click="true"] input,
:root[data-view="card"][data-detail-click="true"] textarea {
  cursor: text;
}

:root[data-view="card"][data-detail-click="true"] [data-no-detail] {
  cursor: default;
}

.orbit-mono, .mono {
  font-variant-numeric: tabular-nums;
}

.orbit-muted, .muted {
  color: var(--ink-muted);
}

.orbit-subtle, .subtle {
  color: var(--ink-subtle);
}

:root[data-cardless="true"] .orbit-muted,
:root[data-cardless="true"] .orbit-subtle,
:root[data-cardless="true"] .muted,
:root[data-cardless="true"] .subtle {
  color: var(--hero-ink-muted);
}

/* Unified pale-white full-bar hover highlight (consistent with Orbit host) */
.orbit-hover {
  position: relative;
  overflow: hidden;
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
              border-color 180ms ease,
              color 180ms ease;
}

.orbit-hover:hover {
  background-color: var(--hover-bg);
}

/* Official sub-card surface & crisp behind-text spotlight motion (driven by OrbitPluginSDK) */
.orbit-motion-card {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  background: var(--pill-bg);
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-lg);
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1),
              border-color 180ms ease,
              box-shadow 200ms cubic-bezier(0.22, 1, 0.36, 1),
              background-color 200ms ease;
}

.orbit-motion-card > * {
  position: relative;
  z-index: 1;
}

.orbit-motion-card::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 0;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0;
  transition: opacity 180ms ease;
  background: radial-gradient(
    var(--spot-r, 110px) circle at var(--mx, 50%) var(--my, 50%),
    rgba(255, 255, 255, 0.14) 0%,
    rgba(255, 255, 255, 0.04) 42%,
    transparent 72%
  );
}

:root[data-theme="light"] .orbit-motion-card::before,
:root[data-glass="light"] .orbit-motion-card::before {
  background: radial-gradient(
    var(--spot-r, 110px) circle at var(--mx, 50%) var(--my, 50%),
    rgba(255, 255, 255, 0.36) 0%,
    rgba(255, 255, 255, 0.12) 42%,
    transparent 72%
  );
}

.orbit-motion-card[data-spotlight="off"]::before,
.orbit-motion-card[data-disabled="true"]::before,
:root[data-orbit-spotlight="off"] .orbit-motion-card::before,
:root[data-orbit-animations="off"] .orbit-motion-card::before {
  display: none !important;
}

.orbit-motion-card:not([data-disabled="true"]):hover {
  border-color: var(--glass-border-hover);
}

.orbit-motion-card[data-tilt="off"]:not([data-disabled="true"]):hover,
:root[data-orbit-spotlight="off"] .orbit-motion-card:not([data-disabled="true"]):hover {
  transform: translateY(-1px);
}

.orbit-motion-card[data-spotlight="on"][data-spot-hover="true"]::before {
  opacity: 1;
}

.orbit-motion-card:not([data-disabled="true"]):active {
  transform: scale(0.975) !important;
  transition-duration: 90ms;
}

:root[data-orbit-animations="off"] *,
:root[data-orbit-animations="off"] *::before,
:root[data-orbit-animations="off"] *::after {
  animation-duration: 0.01ms !important;
  animation-iteration-count: 1 !important;
  transition-duration: 0.01ms !important;
}

:root[data-orbit-animations="off"] .orbit-motion-card:hover,
:root[data-orbit-animations="off"] .orbit-motion-card:active {
  transform: none !important;
}
`

const orbitPluginSDKJS = `/* Orbit Official Plugin SDK Runtime (/api/sdk/orbit-plugin.js) */
(function (global) {
  'use strict';
  if (global.OrbitPluginSDK) return;

  var origin = (global.location && global.location.origin && global.location.origin !== 'null')
    ? global.location.origin
    : '*';
  var reqSeq = 0;
  var pending = new Map();
  var themeListeners = new Set();
  var kvChangeListeners = new Set();
  var boundCards = new Set();

  function detectInitialView() {
    var fromAttr = document.documentElement.dataset.view;
    if (fromAttr === 'detail' || fromAttr === 'settings' || fromAttr === 'card') return fromAttr;
    try {
      var q = new URLSearchParams(global.location ? global.location.search : '').get('view');
      if (q === 'detail' || q === 'settings') return q;
    } catch (_) {}
    return 'card';
  }

  var initialView = detectInitialView();
  document.documentElement.dataset.view = initialView;

  var state = {
    theme: document.documentElement.dataset.theme || 'dark',
    cardless: document.documentElement.dataset.cardless === 'true',
    animations: document.documentElement.dataset.orbitAnimations !== 'off',
    spotlight: document.documentElement.dataset.orbitSpotlight !== 'off',
    view: initialView,
    subTab: '',
    detailEnabled: false,
    detailTrigger: 'both',
    detailPayload: null,
    layoutEditing: false,
    zone: 'lan',
    isGuest: false,
    cdnBase: '',
    config: {},
    configVersion: 0,
    vars: {}
  };

  function syncDetailClickAttr() {
    var clickable = state.view === 'card' &&
      !state.layoutEditing &&
      Boolean(state.detailEnabled) &&
      (state.detailTrigger === 'click' || state.detailTrigger === 'both');
    document.documentElement.dataset.detailClick = clickable ? 'true' : 'false';
  }
  syncDetailClickAttr();

  function postToHost(payload) {
    if (global.parent && global.parent !== global) {
      global.parent.postMessage(payload, origin);
    }
  }

  function callHost(type, payload) {
    var reqId = String(++reqSeq);
    return new Promise(function (resolve, reject) {
      pending.set(reqId, { resolve: resolve, reject: reject });
      postToHost(Object.assign({ type: type, reqId: reqId }, payload || {}));
    });
  }

  function clearCard(el) {
    if (el.style.transform) el.style.transform = '';
    if (el.dataset.spotHover) delete el.dataset.spotHover;
  }

  function syncCardFlags(el) {
    var disabled = el.dataset.disabled === 'true';
    var active = !disabled && state.animations && state.spotlight;
    el.dataset.spotlight = active ? 'on' : 'off';
    el.dataset.tilt = active ? 'on' : 'off';
    if (!active) clearCard(el);
    return active;
  }

  function syncAllBoundCards() {
    boundCards.forEach(function (el) {
      if (!el.isConnected) {
        boundCards.delete(el);
        return;
      }
      syncCardFlags(el);
    });
  }

  function applyPointer(el, clientX, clientY) {
    if (!syncCardFlags(el)) return;
    var rect = el.getBoundingClientRect();
    var w = el.offsetWidth || rect.width || 1;
    var h = el.offsetHeight || rect.height || 1;
    var normX = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0.5;
    var normY = rect.height > 0 ? Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)) : 0.5;
    var spotR = Math.round(Math.max(64, Math.min(136, Math.sqrt(w * h) * 0.68)));
    el.style.setProperty('--mx', (normX * w).toFixed(1) + 'px');
    el.style.setProperty('--my', (normY * h).toFixed(1) + 'px');
    el.style.setProperty('--spot-r', spotR + 'px');
    el.dataset.spotHover = 'true';
    el.style.transform = 'translateY(-1px)';
  }

  function bindCard(el) {
    if (!el || el.__orbitCardUnbind) return el && el.__orbitCardUnbind ? el.__orbitCardUnbind : function () {};
    el.classList.add('orbit-motion-card');
    boundCards.add(el);
    syncCardFlags(el);

    var onMove = function (ev) { applyPointer(el, ev.clientX, ev.clientY); };
    var onLeave = function () { clearCard(el); };
    el.addEventListener('mouseenter', onMove);
    el.addEventListener('mousemove', onMove);
    el.addEventListener('mouseleave', onLeave);

    var unbind = function () {
      el.removeEventListener('mouseenter', onMove);
      el.removeEventListener('mousemove', onMove);
      el.removeEventListener('mouseleave', onLeave);
      boundCards.delete(el);
      clearCard(el);
      delete el.__orbitCardUnbind;
    };
    el.__orbitCardUnbind = unbind;
    return unbind;
  }

  function scanCards(root) {
    var scope = root || document;
    var nodes = scope.querySelectorAll ? scope.querySelectorAll('.orbit-motion-card') : [];
    for (var i = 0; i < nodes.length; i++) {
      bindCard(nodes[i]);
    }
  }

  // Forward iframe pointer coordinates to Orbit host so outer WidgetSurface spotlight/3D-tilt
  // stays seamless across iframe boundaries (deduplicated when same-origin host bridge is active).
  var rafId = 0;
  var pendingMove = null;
  document.addEventListener('mousemove', function (ev) {
    if (global.__orbitHostPointerBound || state.view !== 'card') return;
    pendingMove = { x: ev.clientX, y: ev.clientY };
    if (!rafId) {
      rafId = requestAnimationFrame(function () {
        rafId = 0;
        if (!pendingMove) return;
        postToHost({ type: 'orbit:pointer', action: 'move', x: pendingMove.x, y: pendingMove.y });
        pendingMove = null;
      });
    }
  }, { passive: true });

  document.documentElement.addEventListener('mouseleave', function () {
    if (global.__orbitHostPointerBound || state.view !== 'card') return;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    pendingMove = null;
    postToHost({ type: 'orbit:pointer', action: 'leave' });
  }, { passive: true });

  var INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, label, summary, details, [role="button"], [role="tab"], [role="switch"], [role="menuitem"], [role="option"], [contenteditable="true"], [data-no-detail]';

  function openDetail(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    postToHost({
      type: 'orbit:detail:open',
      title: typeof o.title === 'string' ? o.title : undefined,
      subtitle: typeof o.subtitle === 'string' ? o.subtitle : undefined,
      size: typeof o.size === 'string' ? o.size : undefined,
      payload: o.payload !== undefined ? o.payload : undefined
    });
  }

  function closeDetail() {
    postToHost({ type: 'orbit:detail:close' });
  }

  function configureDetail(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    if (typeof o.enabled === 'boolean') state.detailEnabled = o.enabled;
    if (typeof o.trigger === 'string') state.detailTrigger = o.trigger;
    syncDetailClickAttr();
    postToHost({
      type: 'orbit:detail:config',
      enabled: Boolean(o.enabled),
      title: typeof o.title === 'string' ? o.title : undefined,
      subtitle: typeof o.subtitle === 'string' ? o.subtitle : undefined,
      size: typeof o.size === 'string' ? o.size : undefined,
      trigger: typeof o.trigger === 'string' ? o.trigger : undefined
    });
  }

  document.addEventListener('click', function (ev) {
    if (global.__orbitHostDetailClickBound) return;
    if (state.view !== 'card' || state.layoutEditing || !state.detailEnabled) return;
    if (state.detailTrigger !== 'click' && state.detailTrigger !== 'both') return;
    if (ev.defaultPrevented || ev.button !== 0) return;
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    var sel = global.getSelection ? global.getSelection() : null;
    if (sel && String(sel.toString() || '').trim().length > 0) return;
    var target = ev.target;
    if (target && target.closest && target.closest(INTERACTIVE_SELECTOR)) return;
    openDetail();
  });

  global.addEventListener('message', function (ev) {
    if (origin !== '*' && ev.origin !== origin) return;
    var d = ev.data || {};
    if (d.type === 'orbit:kv:changed') {
      kvChangeListeners.forEach(function (cb) {
        try { cb({ key: d.key, value: d.value, deleted: Boolean(d.deleted) }); } catch (_) {}
      });
      return;
    }
    if (d.type === 'orbit:theme') {
      if (d.theme) {
        state.theme = d.theme;
        document.documentElement.dataset.theme = d.theme;
        document.documentElement.dataset.glass = d.theme;
        document.documentElement.style.colorScheme = d.theme;
      }
      if (typeof d.cardless === 'boolean') {
        state.cardless = d.cardless;
        document.documentElement.dataset.cardless = d.cardless ? 'true' : 'false';
      }
      if (typeof d.animations === 'boolean') {
        state.animations = d.animations;
        document.documentElement.dataset.orbitAnimations = d.animations ? 'on' : 'off';
      }
      if (typeof d.spotlight === 'boolean') {
        state.spotlight = d.spotlight;
        document.documentElement.dataset.orbitSpotlight = d.spotlight ? 'on' : 'off';
      }
      if (d.view === 'card' || d.view === 'detail' || d.view === 'settings') {
        state.view = d.view;
        document.documentElement.dataset.view = d.view;
      }
      if (typeof d.subTab === 'string') state.subTab = d.subTab;
      if (typeof d.detailEnabled === 'boolean') state.detailEnabled = d.detailEnabled;
      if (typeof d.detailTrigger === 'string') state.detailTrigger = d.detailTrigger;
      if (d.detailPayload !== undefined) state.detailPayload = d.detailPayload;
      if (typeof d.layoutEditing === 'boolean') state.layoutEditing = d.layoutEditing;
      syncDetailClickAttr();
      if (d.zone) state.zone = d.zone;
      if (typeof d.isGuest === 'boolean') state.isGuest = d.isGuest;
      if (typeof d.cdnBase === 'string') state.cdnBase = d.cdnBase;
      if (d.config && typeof d.config === 'object') state.config = d.config;
      if (typeof d.configVersion === 'number') state.configVersion = d.configVersion;
      if (d.vars) {
        state.vars = d.vars;
        var keys = Object.keys(d.vars);
        for (var i = 0; i < keys.length; i++) {
          document.documentElement.style.setProperty(keys[i], d.vars[keys[i]]);
        }
      }
      syncAllBoundCards();
      themeListeners.forEach(function (cb) {
        try { cb(Object.assign({}, state)); } catch (_) {}
      });
      return;
    }
    if (d.reqId && pending.has(d.reqId)) {
      var p = pending.get(d.reqId);
      pending.delete(d.reqId);
      if (d.ok) p.resolve(d.data);
      else {
        var err = new Error(d.error || 'failed');
        if (typeof d.status === 'number') err.status = d.status;
        if (d.data !== undefined) err.data = d.data;
        p.reject(err);
      }
    }
  });

  function reportHeight(rootEl) {
    var target = rootEl || document.getElementById('root') || document.body;
    if (!target) return;
    var rectH = target.getBoundingClientRect().height || 0;
    var scrollH = target.scrollHeight || 0;
    var h = Math.ceil(Math.max(rectH, scrollH)) + 6;
    if (h >= 24) {
      postToHost({ type: 'orbit:resize', height: h });
    }
  }

  function observeHeight(rootEl) {
    var target = rootEl || document.getElementById('root') || document.body;
    if (!target) return function () {};
    var ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(function () { reportHeight(target); });
      ro.observe(target);
    }
    requestAnimationFrame(function () { reportHeight(target); });
    return function () { if (ro) ro.disconnect(); };
  }

  function initAutoScan() {
    scanCards(document);
    if (typeof MutationObserver !== 'undefined' && document.body) {
      var mo = new MutationObserver(function () { scanCards(document); });
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAutoScan, { once: true });
  } else {
    initAutoScan();
  }

  global.OrbitPluginSDK = {
    version: '1.1.0',
    getState: function () { return Object.assign({}, state); },
    getView: function () { return state.view; },
    isDetail: function () { return state.view === 'detail'; },
    getDetailPayload: function () { return state.detailPayload; },
    ready: function () { postToHost({ type: 'orbit:ready' }); },
    onTheme: function (cb) {
      if (typeof cb !== 'function') return function () {};
      themeListeners.add(cb);
      return function () { themeListeners.delete(cb); };
    },
    onKvChange: function (cb) {
      if (typeof cb !== 'function') return function () {};
      kvChangeListeners.add(cb);
      return function () { kvChangeListeners.delete(cb); };
    },
    openDetail: openDetail,
    closeDetail: closeDetail,
    configureDetail: configureDetail,
    toast: function (msg, warn) {
      postToHost({ type: 'orbit:toast', msg: String(msg || ''), warn: Boolean(warn) });
    },
    proxy: function (route, opts) {
      return callHost('orbit:proxy', Object.assign({ route: route }, opts || {}));
    },
    kv: {
      get: function (key) { return callHost('orbit:kv:get', { key: key }); },
      set: function (key, value) { return callHost('orbit:kv:set', { key: key, value: value }); },
      delete: function (key) { return callHost('orbit:kv:delete', { key: key }); }
    },
    reportHeight: reportHeight,
    observeHeight: observeHeight,
    bindCard: bindCard,
    scanCards: scanCards
  };
})(window);
`

func (k *Kernel) handlePluginSDKCSS(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/css; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=300")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write([]byte(orbitPluginSDKCSS))
}

func (k *Kernel) handlePluginSDKJS(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=300")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write([]byte(orbitPluginSDKJS))
}
