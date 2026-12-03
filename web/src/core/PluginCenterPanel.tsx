import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Check,
  Download,
  Eye,
  EyeOff,
  Loader2,
  PackagePlus,
  Plug,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Store,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useOrbitHost } from '../sdk/host';
import { CenteredModal, OrbitSelect, getPluginIcon } from '../sdk/primitives';
import { PluginMarketplaceView, type PendingMarketAction } from './PluginMarketplaceView';
import type {
  MarketCatalogItem,
  PluginManifest,
  PluginStateRecord,
  PluginStyleOverride,
  PluginVisibilityOverride,
} from '../sdk/types';

const SAMPLE_PING_MANIFEST: PluginManifest = {
  id: 'community.homelab-ping',
  name: '星轨探测 · 样式示例',
  version: '2.2.0',
  description: '官方示例扩展：引用 Orbit 插件 SDK（/api/sdk/orbit-plugin.{css,js}），集成内网代理探测、KV 持久化、点击展开大卡片详情与昼夜/圆角/字体/追光动效全联动。',
  icon: 'activity',
  tier: 'community',
  source: 'external',
  defaultEnabled: true,
  access: {
    minRole: 'user',
    allowPublic: true,
    guest: { mode: 'hidden' },
    permissions: ['kv', 'http:proxy'],
  },
  style: {
    managed: true,
    supportsCardless: true,
    defaultCardless: false,
    hideHeader: false,
  },
  contributes: {
    widgets: [
      {
        id: 'main',
        label: '探测与样式',
        minW: 280,
        defaultW: 440,
        resizable: true,
        defaultVisible: true,
        detail: {
          enabled: true,
          title: '星轨探测 · 详情大卡片',
          subtitle: '实时延迟曲线、探测记录、响应预览与 KV 实时同步',
          size: 'lg',
          trigger: 'both',
        },
      },
    ],
  },
  external: {
    entry: 'widget.html',
    renderMode: 'iframe',
    configFields: [
      {
        key: 'target_url',
        label: '探测地址',
        type: 'url',
        placeholder: 'http://127.0.0.1:8090/api/public/config',
        defaultValue: 'http://127.0.0.1:8090/api/public/config',
      },
    ],
    httpProxy: {
      probe: {
        method: 'GET',
        url: '{{target_url}}',
        timeoutMs: 3500,
      },
    },
  },
};

const SAMPLE_PING_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="color-scheme" content="dark light" />
<link rel="stylesheet" href="/api/sdk/orbit-plugin.css" />
<script src="/api/sdk/orbit-plugin.js"></script>
<style>
  .wrap { display: flex; flex-direction: column; gap: 10px; padding-bottom: 2px; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .row-wrap { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }

  /* Surface containers synced with global radius & glass tokens */
  .panel {
    background: var(--pill-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-lg);
    padding: 10px 11px;
    transition: background-color 260ms ease, border-color 220ms ease, border-radius 220ms ease;
  }
  :root[data-cardless="true"] .panel {
    background: rgba(15, 23, 42, 0.24);
    border-color: rgba(255, 255, 255, 0.2);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
  }
  .panel:hover { border-color: var(--glass-border-hover); }

  /* Segmented Tabs */
  .tabs {
    display: inline-flex;
    padding: 2px;
    gap: 2px;
    border-radius: var(--radius-sm);
    background: var(--pill-bg);
    border: 1px solid var(--glass-border);
  }
  .tab {
    border: 0;
    background: transparent;
    color: var(--ink-muted);
    padding: 4px 10px;
    border-radius: max(4px, calc(var(--radius-sm) - 2px));
    font-size: 11px;
    line-height: 1.2;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color 180ms ease, color 180ms ease, transform 120ms ease;
  }
  .tab:hover { background: var(--hover-bg); color: var(--ink); }
  .tab.active {
    background: var(--brand-solid);
    color: #ffffff;
    box-shadow: 0 2px 8px rgba(99, 102, 241, 0.32);
  }

  /* Badges & Chips */
  .badge {
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    padding: 3px 8px;
    border-radius: 999px;
    font-size: 10.5px;
    line-height: 1.15;
    font-weight: 500;
    color: var(--ink);
    background: var(--pill-bg);
    border: 1px solid var(--glass-border);
    transition: background-color 220ms ease, border-color 220ms ease, color 220ms ease;
  }
  .badge.brand { background: color-mix(in srgb, var(--brand-solid) 18%, transparent); border-color: color-mix(in srgb, var(--brand) 42%, transparent); color: var(--brand); }
  .badge.ok { background: color-mix(in srgb, var(--ok) 16%, transparent); border-color: color-mix(in srgb, var(--ok) 40%, transparent); color: var(--ok); }
  .badge.warn { background: color-mix(in srgb, var(--warn) 16%, transparent); border-color: color-mix(in srgb, var(--warn) 40%, transparent); color: var(--warn); }
  .badge.danger { background: color-mix(in srgb, var(--danger) 16%, transparent); border-color: color-mix(in srgb, var(--danger) 40%, transparent); color: var(--danger); }

  .dot { width: 7px; height: 7px; border-radius: 999px; background: var(--ink-subtle); flex-shrink: 0; position: relative; }
  .dot.ok { background: var(--ok); box-shadow: 0 0 8px color-mix(in srgb, var(--ok) 70%, transparent); }
  .dot.ok::after {
    content: ''; position: absolute; inset: -3px; border-radius: 999px;
    border: 1.5px solid var(--ok); opacity: 0;
    animation: ping 2s cubic-bezier(0,0,0.2,1) infinite;
  }
  .dot.busy { background: var(--brand); animation: pulse 1s ease-in-out infinite; }
  .dot.err { background: var(--danger); }
  @keyframes ping { 0% { transform: scale(0.8); opacity: 0.7; } 80%, 100% { transform: scale(2.1); opacity: 0; } }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
  @keyframes spin { to { transform: rotate(360deg); } }

  /* KPI Grid */
  .kpi-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
  .kpi {
    background: var(--code-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-sm);
    padding: 7px 8px;
    display: flex; flex-direction: column; gap: 2px;
    transition: border-color 180ms ease, background-color 260ms ease;
  }
  .kpi-val { font-size: 14px; font-weight: 700; letter-spacing: -0.02em; }
  .kpi-lbl { font-size: 10px; }

  /* Progress track */
  .track {
    height: 6px; width: 100%; border-radius: 999px; overflow: hidden;
    background: var(--track-bg);
  }
  .bar {
    height: 100%; border-radius: 999px;
    background: linear-gradient(90deg, var(--brand-solid), var(--ok));
    transition: width 360ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  /* Sparkline */
  .spark-box {
    height: 44px; width: 100%;
    border-radius: var(--radius-sm);
    background: var(--code-bg);
    border: 1px solid var(--glass-border);
    padding: 4px 6px;
    display: flex; align-items: center;
  }
  .spark-svg { width: 100%; height: 100%; display: block; overflow: visible; }

  /* Buttons */
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    border-radius: var(--radius-sm);
    padding: 6px 11px;
    font-size: 11.5px;
    line-height: 1.2;
    font-weight: 500;
    cursor: pointer;
    border: 1px solid transparent;
    transition: background-color 160ms ease, border-color 160ms ease, transform 100ms ease, opacity 160ms ease;
  }
  .btn:active { transform: scale(0.96); }
  .btn-primary {
    background: var(--brand-solid); color: #ffffff;
    box-shadow: 0 3px 12px color-mix(in srgb, var(--brand-solid) 36%, transparent);
  }
  .btn-primary:hover { filter: brightness(1.08); }
  .btn-secondary {
    background: var(--pill-hover);
    color: var(--ink);
    border-color: var(--glass-border);
  }
  .btn-secondary:hover { background: var(--hover-bg); border-color: var(--glass-border-hover); }
  .btn-ghost {
    background: transparent; color: var(--ink-muted);
    border-color: var(--glass-border);
  }
  .btn-ghost:hover { background: var(--hover-bg); color: var(--ink); }
  .btn-danger {
    background: color-mix(in srgb, var(--danger) 16%, transparent);
    color: var(--danger);
    border-color: color-mix(in srgb, var(--danger) 38%, transparent);
  }
  .btn-sm { padding: 4px 8px; font-size: 11px; }

  /* Inputs & Chips */
  input[type="text"] {
    flex: 1; min-width: 0;
    height: 30px;
    background: var(--input-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-sm);
    padding: 0 9px;
    color: var(--ink);
    font-size: 11.5px;
    outline: none;
    transition: border-color 150ms ease, box-shadow 150ms ease, background-color 220ms ease;
  }
  input[type="text"]::placeholder { color: var(--ink-subtle); }
  input[type="text"]:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--brand-solid) 25%, transparent);
  }

  .chip {
    display: inline-flex; align-items: center; justify-content: center;
    border: 1px solid var(--glass-border);
    background: var(--pill-bg);
    color: var(--ink-muted);
    border-radius: 999px;
    padding: 3px 8px;
    font-size: 10.5px;
    line-height: 1.15;
    cursor: pointer;
    transition: all 160ms ease;
  }
  .chip:hover { background: var(--hover-bg); border-color: var(--glass-border-hover); color: var(--ink); }
  .chip.active {
    background: color-mix(in srgb, var(--brand-solid) 24%, transparent);
    border-color: var(--brand);
    color: var(--brand);
    font-weight: 600;
  }

  /* Orbit-style Switch */
  .switch {
    position: relative; width: 30px; height: 17px; border-radius: 999px; border: 0;
    background: var(--track-bg);
    cursor: pointer; padding: 0; transition: background-color 200ms ease;
    flex-shrink: 0;
  }
  .switch::after {
    content: ''; position: absolute; top: 2px; left: 2px;
    width: 13px; height: 13px; border-radius: 999px; background: #fff;
    box-shadow: 0 1px 4px rgba(0,0,0,0.32);
    transition: transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  .switch[aria-checked="true"] { background: var(--brand-solid); }
  .switch[aria-checked="true"]::after { transform: translateX(13px); }

  /* Style Showcase helpers */
  .swatch-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
  .swatch {
    display: flex; flex-direction: column; align-items: center; gap: 4px;
    padding: 6px 4px; border-radius: var(--radius-sm);
    background: var(--code-bg);
    border: 1px solid var(--glass-border);
  }
  .swatch-dot { width: 20px; height: 20px; border-radius: 999px; box-shadow: inset 0 1px 2px rgba(255,255,255,0.35), 0 2px 6px rgba(0,0,0,0.25); }
  .radius-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
  .radius-box {
    padding: 7px 6px; text-align: center;
    background: var(--pill-bg);
    border: 1px solid var(--glass-border);
  }
  .kbd {
    display: inline-flex; align-items: center; justify-content: center;
    padding: 2px 6px; font-size: 10.5px; line-height: 1.15;
    border-radius: max(4px, calc(var(--radius-sm) * 0.75));
    background: var(--code-bg);
    border: 1px solid var(--glass-border);
    color: var(--ink-muted);
  }
  .code-line {
    padding: 6px 8px; border-radius: var(--radius-sm);
    background: var(--code-bg);
    border: 1px solid var(--glass-border);
    font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  input[type="range"] {
    width: 100%; accent-color: var(--brand-solid); cursor: pointer; height: 5px;
  }
  .hidden { display: none !important; }
  .spin { animation: spin 0.9s linear infinite; }
</style>
</head>
<body>
  <div class="wrap" id="root">
    <!-- Header bar: live host bindings + mode switcher -->
    <div class="row" style="flex-wrap:wrap">
      <div class="row-wrap">
        <span class="badge brand" id="envTheme">夜间</span>
        <span class="badge" id="envZone">LAN</span>
        <span class="badge" id="envSurface">卡片</span>
      </div>
      <div class="tabs" role="tablist">
        <button class="tab active" id="tabProbe" type="button" role="tab">服务探测</button>
        <button class="tab" id="tabStyle" type="button" role="tab">样式画廊</button>
      </div>
    </div>

    <!-- View 1: Functional Homelab Probe + Sparkline + KV -->
    <div id="viewProbe" class="wrap">
      <div class="panel" style="display:flex;flex-direction:column;gap:9px">
        <div class="row">
          <div class="row-wrap" style="min-width:0">
            <span class="dot" id="statusDot"></span>
            <div style="min-width:0">
              <div style="font-weight:600" id="statusTitle">待探测</div>
              <div class="muted mono" style="font-size:10.5px" id="statusSub">通过 httpProxy 直连内网目标</div>
            </div>
          </div>
          <div class="row-wrap" style="flex-shrink:0">
            <button class="btn btn-primary btn-sm" id="btnProbe" type="button">
              <svg id="probeSpinner" class="hidden spin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M21 12a9 9 0 1 1-6.2-8.56"/></svg>
              <span>探测</span>
            </button>
          </div>
        </div>

        <div class="kpi-grid">
          <div class="kpi">
            <span class="kpi-lbl muted">延迟</span>
            <span class="kpi-val mono" id="kpiMs" style="color:var(--brand)">--</span>
          </div>
          <div class="kpi">
            <span class="kpi-lbl muted">载荷</span>
            <span class="kpi-val mono" id="kpiSize">--</span>
          </div>
          <div class="kpi">
            <span class="kpi-lbl muted">在线率</span>
            <span class="kpi-val mono" id="kpiRate" style="color:var(--ok)">--</span>
          </div>
        </div>

        <div class="spark-box" title="最近 12 次探测延迟曲线">
          <svg class="spark-svg" id="sparkSvg" viewBox="0 0 240 34" preserveAspectRatio="none">
            <defs>
              <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="var(--brand, #818cf8)" stop-opacity="0.42"/>
                <stop offset="100%" stop-color="var(--brand, #818cf8)" stop-opacity="0"/>
              </linearGradient>
            </defs>
            <path id="sparkArea" d="" fill="url(#sparkFill)"/>
            <polyline id="sparkLine" points="" fill="none" stroke="var(--brand, #818cf8)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>

        <div class="row">
          <div class="row-wrap" style="gap:6px">
            <button class="switch" id="autoSwitch" type="button" role="switch" aria-checked="false" aria-label="自动轮询"></button>
            <span class="muted" style="font-size:11px">每 8s 自动轮询</span>
          </div>
          <span class="kbd mono" id="lastAt">未记录</span>
        </div>
      </div>

      <!-- Detail-only expanded diagnostics panel (visible in big card modal) -->
      <div class="panel orbit-detail-only" style="display:flex;flex-direction:column;gap:8px">
        <div class="row">
          <span style="font-weight:600;font-size:11.5px">大卡片详情 · 响应载荷与探测记录</span>
          <span class="badge brand" id="detailModeBadge">大卡片视图</span>
        </div>
        <div id="probeLogs" style="display:flex;flex-direction:column;gap:4px"></div>
        <pre id="rawPreview" class="mono muted" style="margin:0;padding:8px 10px;border-radius:var(--radius-sm);background:var(--code-bg);border:1px solid var(--glass-border);font-size:10.5px;max-height:180px;overflow:auto;white-space:pre-wrap;word-break:break-all;">点击「探测」查看完整接口响应...</pre>
      </div>

      <!-- KV note + status tag chips -->
      <div class="panel" style="display:flex;flex-direction:column;gap:8px">
        <div class="row">
          <span style="font-weight:600;font-size:11.5px">节点备注与标签 (KV)</span>
          <span class="subtle" style="font-size:10.5px">卡片与大卡片实时同步</span>
        </div>
        <div class="row-wrap" id="tagBar">
          <button type="button" class="chip" data-tag="核心节点">核心节点</button>
          <button type="button" class="chip" data-tag="NAS">NAS</button>
          <button type="button" class="chip" data-tag="反代入口">反代入口</button>
          <button type="button" class="chip" data-tag="需关注">需关注</button>
        </div>
        <div class="row">
          <input id="note" type="text" placeholder="记录节点说明或运维备注..." />
          <button class="btn btn-secondary btn-sm" id="btnSave" type="button">保存</button>
        </div>
      </div>
    </div>

    <!-- View 2: Comprehensive Orbit Style Gallery -->
    <div id="viewStyle" class="wrap hidden">
      <div class="panel" style="display:flex;flex-direction:column;gap:8px">
        <div class="row">
          <span style="font-weight:600;font-size:11.5px">语义色板 (Orbit Plugin SDK)</span>
          <span class="muted mono" style="font-size:10.5px" id="fontName">全局字体同步</span>
        </div>
        <div class="swatch-grid">
          <div class="swatch"><span class="swatch-dot" style="background:var(--brand)"></span><span class="muted" style="font-size:10px">Brand</span></div>
          <div class="swatch"><span class="swatch-dot" style="background:var(--brand-solid)"></span><span class="muted" style="font-size:10px">Solid</span></div>
          <div class="swatch"><span class="swatch-dot" style="background:var(--ok)"></span><span class="muted" style="font-size:10px">OK</span></div>
          <div class="swatch"><span class="swatch-dot" style="background:var(--warn)"></span><span class="muted" style="font-size:10px">Warn</span></div>
          <div class="swatch"><span class="swatch-dot" style="background:var(--danger)"></span><span class="muted" style="font-size:10px">Danger</span></div>
        </div>
      </div>

      <div class="panel" style="display:flex;flex-direction:column;gap:8px">
        <div class="row">
          <span style="font-weight:600;font-size:11.5px">动态圆角与动效联动</span>
          <span class="badge brand" id="envMotion">追光已开</span>
        </div>
        <div class="radius-grid">
          <div class="radius-box" style="border-radius:var(--radius-card)">
            <div style="font-weight:600">Card</div>
            <div class="muted mono" style="font-size:10px" id="radCard">10px</div>
          </div>
          <div class="radius-box" style="border-radius:var(--radius-lg)">
            <div style="font-weight:600">Large</div>
            <div class="muted mono" style="font-size:10px" id="radLg">7px</div>
          </div>
          <div class="radius-box" style="border-radius:var(--radius-sm)">
            <div style="font-weight:600">Small</div>
            <div class="muted mono" style="font-size:10px" id="radSm">5px</div>
          </div>
        </div>
      </div>

      <div class="panel" style="display:flex;flex-direction:column;gap:8px">
        <span style="font-weight:600;font-size:11.5px">按钮 · 徽章 · 进度条 · 通知联动</span>
        <div class="row-wrap">
          <button type="button" class="btn btn-primary btn-sm" id="demoToastOk">常规 Toast</button>
          <button type="button" class="btn btn-secondary btn-sm" id="demoToastWarn">警告 Toast</button>
          <button type="button" class="btn btn-ghost btn-sm" id="demoGhost">幽灵按钮</button>
          <button type="button" class="btn btn-danger btn-sm" id="demoDanger">危险态</button>
        </div>
        <div class="row-wrap">
          <span class="badge ok">在线</span>
          <span class="badge warn">限速</span>
          <span class="badge danger">告警</span>
          <span class="badge brand">SDK 统一</span>
          <span class="kbd mono">Ctrl + K</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:4px">
          <div class="row" style="font-size:10.5px">
            <span class="muted">进度条与滑块演示</span>
            <span class="mono" id="demoPct">72%</span>
          </div>
          <div class="track"><div class="bar" id="demoBar" style="width:72%"></div></div>
          <input type="range" id="demoRange" min="0" max="100" value="72" />
        </div>
        <div class="code-line mono muted">/api/sdk/orbit-plugin.css · /api/sdk/orbit-plugin.js</div>
      </div>
    </div>
  </div>

  <script>
    const sdk = window.OrbitPluginSDK;
    const rootEl = document.getElementById('root');
    const envTheme = document.getElementById('envTheme');
    const envZone = document.getElementById('envZone');
    const envSurface = document.getElementById('envSurface');
    const envMotion = document.getElementById('envMotion');
    const statusDot = document.getElementById('statusDot');
    const statusTitle = document.getElementById('statusTitle');
    const statusSub = document.getElementById('statusSub');
    const kpiMs = document.getElementById('kpiMs');
    const kpiSize = document.getElementById('kpiSize');
    const kpiRate = document.getElementById('kpiRate');
    const lastAt = document.getElementById('lastAt');
    const probeSpinner = document.getElementById('probeSpinner');
    const sparkLine = document.getElementById('sparkLine');
    const sparkArea = document.getElementById('sparkArea');
    const noteEl = document.getElementById('note');
    const autoSwitch = document.getElementById('autoSwitch');

    const tabProbe = document.getElementById('tabProbe');
    const tabStyle = document.getElementById('tabStyle');
    const viewProbe = document.getElementById('viewProbe');
    const viewStyle = document.getElementById('viewStyle');

    const samples = [];
    const probeHistory = [];
    const probeLogsEl = document.getElementById('probeLogs');
    const rawPreviewEl = document.getElementById('rawPreview');
    let okCount = 0;
    let totalCount = 0;
    let autoTimer = null;
    let selectedTags = [];

    function renderProbeLogs() {
      if (!probeLogsEl) return;
      if (probeHistory.length === 0) {
        probeLogsEl.innerHTML = '<div class="muted" style="font-size:11px">暂无探测记录</div>';
        return;
      }
      probeLogsEl.innerHTML = probeHistory.slice(-6).reverse().map((item) => (
        '<div class="row" style="padding:5px 8px;border-radius:var(--radius-sm);background:var(--code-bg);font-size:10.5px">' +
          '<span class="mono">' + item.at + '</span>' +
          '<span style="color:' + (item.ok ? 'var(--ok)' : 'var(--danger)') + '">' + (item.ok ? 'HTTP 200' : '失败') + '</span>' +
          '<span class="mono muted">' + item.ms + ' ms · ' + item.size + '</span>' +
        '</div>'
      )).join('');
    }

    function updateStyleReadout() {
      const cs = getComputedStyle(document.documentElement);
      document.getElementById('radCard').textContent = cs.getPropertyValue('--radius-card').trim() || '10px';
      document.getElementById('radLg').textContent = cs.getPropertyValue('--radius-lg').trim() || '7px';
      document.getElementById('radSm').textContent = cs.getPropertyValue('--radius-sm').trim() || '5px';
      const fontRaw = cs.getPropertyValue('--orbit-font').trim();
      if (fontRaw) {
        document.getElementById('fontName').textContent = fontRaw.split(',')[0].replace(/['"]/g, '');
      }
    }

    function renderSparkline() {
      const data = samples.length > 0 ? samples : [18, 22, 16, 19, 14, 17];
      const max = Math.max(30, ...data);
      const w = 240, h = 30, pad = 2;
      const step = data.length > 1 ? w / (data.length - 1) : w;
      const pts = data.map((v, i) => {
        const x = data.length > 1 ? i * step : w / 2;
        const y = h - pad - ((v / max) * (h - pad * 2));
        return [x.toFixed(1), y.toFixed(1)];
      });
      sparkLine.setAttribute('points', pts.map((p) => p.join(',')).join(' '));
      if (pts.length > 1) {
        sparkArea.setAttribute('d', 'M ' + pts[0][0] + ',' + h + ' L ' + pts.map((p) => p.join(',')).join(' L ') + ' L ' + pts[pts.length - 1][0] + ',' + h + ' Z');
      } else {
        sparkArea.setAttribute('d', '');
      }
    }

    function renderTags() {
      document.querySelectorAll('#tagBar .chip').forEach((btn) => {
        btn.classList.toggle('active', selectedTags.includes(btn.dataset.tag));
      });
    }

    function fmtSize(n) {
      return n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B';
    }

    async function runProbe(silent) {
      statusDot.className = 'dot busy';
      statusTitle.textContent = '探测中...';
      probeSpinner.classList.remove('hidden');
      totalCount++;
      try {
        const t0 = performance.now();
        const res = await sdk.proxy('probe');
        const ms = Math.max(1, Math.round(performance.now() - t0));
        const bytes = JSON.stringify(res || '').length;
        okCount++;
        samples.push(ms);
        if (samples.length > 12) samples.shift();

        statusDot.className = 'dot ok';
        statusTitle.textContent = '服务在线';
        statusSub.textContent = 'httpProxy 直连正常 · HTTP 200';
        kpiMs.textContent = ms + ' ms';
        kpiMs.style.color = ms > 300 ? 'var(--warn)' : 'var(--brand)';
        kpiSize.textContent = fmtSize(bytes);
        const rate = Math.round((okCount / totalCount) * 100);
        kpiRate.textContent = rate + '%';
        kpiRate.style.color = rate >= 90 ? 'var(--ok)' : 'var(--warn)';
        const now = new Date();
        const atText = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0') + ':' + String(now.getSeconds()).padStart(2, '0');
        lastAt.textContent = atText;
        probeHistory.push({ at: atText, ok: true, ms: ms, size: fmtSize(bytes) });
        renderProbeLogs();
        if (rawPreviewEl) {
          try { rawPreviewEl.textContent = JSON.stringify(res, null, 2).slice(0, 1600); } catch (_) {}
        }
        renderSparkline();
      } catch (e) {
        statusDot.className = 'dot err';
        statusTitle.textContent = '探测异常';
        statusSub.textContent = e.message || '目标不可达';
        const rate = Math.round((okCount / totalCount) * 100);
        kpiRate.textContent = rate + '%';
        kpiRate.style.color = 'var(--danger)';
        const now = new Date();
        const atText = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0') + ':' + String(now.getSeconds()).padStart(2, '0');
        probeHistory.push({ at: atText, ok: false, ms: 0, size: '0 B' });
        renderProbeLogs();
        if (!silent) sdk.toast('探测失败：' + (e.message || '未知错误'), true);
      } finally {
        probeSpinner.classList.add('hidden');
        sdk.reportHeight(rootEl);
      }
    }

    function setActiveTab(name) {
      const isStyle = name === 'style';
      tabProbe.classList.toggle('active', !isStyle);
      tabStyle.classList.toggle('active', isStyle);
      viewProbe.classList.toggle('hidden', isStyle);
      viewStyle.classList.toggle('hidden', !isStyle);
      if (isStyle) updateStyleReadout();
      requestAnimationFrame(() => sdk.reportHeight(rootEl));
    }

    tabProbe.onclick = () => setActiveTab('probe');
    tabStyle.onclick = () => setActiveTab('style');
    document.getElementById('btnProbe').onclick = () => runProbe(false);

    autoSwitch.onclick = () => {
      const next = autoSwitch.getAttribute('aria-checked') !== 'true';
      autoSwitch.setAttribute('aria-checked', String(next));
      if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
      if (next) {
        runProbe(true);
        autoTimer = setInterval(() => runProbe(true), 8000);
      }
    };

    document.querySelectorAll('#tagBar .chip').forEach((btn) => {
      btn.onclick = () => {
        const tag = btn.dataset.tag;
        selectedTags = selectedTags.includes(tag)
          ? selectedTags.filter((t) => t !== tag)
          : [...selectedTags, tag];
        renderTags();
      };
    });

    document.getElementById('btnSave').onclick = async () => {
      try {
        await sdk.kv.set('note', noteEl.value);
        await sdk.kv.set('tags', selectedTags);
        sdk.toast('备注与标签已保存');
      } catch (e) {
        sdk.toast(e.message || '保存失败', true);
      }
    };

    document.getElementById('demoToastOk').onclick = () => sdk.toast('来自示例组件的常规通知');
    document.getElementById('demoToastWarn').onclick = () => sdk.toast('来自示例组件的警告通知', true);
    document.getElementById('demoGhost').onclick = () => setActiveTab('probe');
    document.getElementById('demoDanger').onclick = () => sdk.toast('危险操作样式演示（未执行任何删除）', true);

    const demoRange = document.getElementById('demoRange');
    const demoBar = document.getElementById('demoBar');
    const demoPct = document.getElementById('demoPct');
    demoRange.oninput = () => {
      demoBar.style.width = demoRange.value + '%';
      demoPct.textContent = demoRange.value + '%';
    };

    sdk.onTheme((st) => {
      envTheme.textContent = st.theme === 'light' ? '白天' : '夜间';
      envSurface.textContent = st.view === 'detail' ? '大卡片' : st.cardless ? '无卡片' : '卡片';
      envZone.textContent = st.zone === 'lan' ? 'LAN' : st.zone === 'tailscale' ? 'TS' : 'WAN';
      envMotion.textContent = !st.animations ? '动画关闭' : st.spotlight ? '3D 追光开' : '仅基础动效';
      updateStyleReadout();
      requestAnimationFrame(() => sdk.reportHeight(rootEl));
    });

    sdk.onKvChange((chg) => {
      if (chg.key === 'note' && typeof chg.value === 'string') noteEl.value = chg.value;
      if (chg.key === 'tags' && Array.isArray(chg.value)) {
        selectedTags = chg.value.filter((x) => typeof x === 'string');
        renderTags();
      }
    });

    sdk.observeHeight(rootEl);

    Promise.all([
      sdk.kv.get('note').catch(() => null),
      sdk.kv.get('tags').catch(() => null),
    ]).then(([noteRes, tagsRes]) => {
      if (noteRes && noteRes.found && typeof noteRes.value === 'string') noteEl.value = noteRes.value;
      if (tagsRes && tagsRes.found && Array.isArray(tagsRes.value)) {
        selectedTags = tagsRes.value.filter((x) => typeof x === 'string');
        renderTags();
      }
    });

    renderSparkline();
    sdk.ready();
    requestAnimationFrame(() => {
      sdk.reportHeight(rootEl);
      runProbe(true);
    });
  </script>
</body>
</html>`;

const SAMPLE_ESM_MANIFEST: PluginManifest = {
  id: 'community.style-card-esm',
  name: '原生 ESM 样式卡示例',
  version: '1.0.0',
  description: '零 iframe 原生 ESM 微件示例：直接挂载到宿主 DOM，自动继承毛玻璃、昼夜主题与无卡片样式。',
  icon: 'palette',
  tier: 'community',
  source: 'external',
  defaultEnabled: true,
  access: {
    minRole: 'user',
    allowPublic: true,
    guest: { mode: 'readonly' },
    permissions: ['kv'],
  },
  style: {
    managed: true,
    supportsCardless: true,
    defaultCardless: false,
    hideHeader: false,
  },
  contributes: {
    widgets: [
      {
        id: 'main',
        label: 'ESM 样式示例',
        minW: 260,
        defaultW: 360,
        resizable: true,
        defaultVisible: true,
        detail: {
          enabled: true,
          title: '原生 ESM 大卡片详情',
          subtitle: '零 iframe 挂载 · 支持卡片与大卡片 KV 实时双向同步',
          size: 'md',
          trigger: 'both',
        },
      },
    ],
  },
  external: {
    entry: 'widget.mjs',
    renderMode: 'esm',
  },
};

const SAMPLE_ESM_SOURCE = `export function mount(el, ctx) {
  let count = 0;
  const render = (state) => {
    const isLight = state.theme === 'light';
    const cardless = Boolean(state.cardless);
    const isDetail = state.view === 'detail';
    const motionLabel = !state.animations ? '动效关' : state.spotlight ? '追光开' : '基础动效';
    el.innerHTML = \`
      <div style="display:flex;flex-direction:column;gap:10px;font-size:12px;color:\${cardless ? 'var(--hero-ink)' : 'var(--ink)'};">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <span style="font-weight:600;line-height:1.2;">\${isDetail ? '原生 ESM 大卡片详情' : '原生 ESM 渲染'}</span>
          <span class="kbd-chip">\${isLight ? '白天' : '夜间'} · \${isDetail ? '大卡片' : cardless ? '无卡片' : '卡片'} · \${motionLabel}</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
          <div style="padding:8px;border-radius:var(--radius-sm);background:var(--pill-bg);border:1px solid var(--glass-border);text-align:center;">
            <div style="font-size:15px;font-weight:700;color:var(--brand);" class="font-mono">\${count}</div>
            <div style="font-size:10px;color:\${cardless ? 'var(--hero-ink-muted)' : 'var(--ink-muted)'};">KV 计数</div>
          </div>
          <div style="padding:8px;border-radius:var(--radius-sm);background:var(--pill-bg);border:1px solid var(--glass-border);text-align:center;">
            <div style="font-size:15px;font-weight:700;color:var(--ok);" class="font-mono">\${String(ctx.zone || 'lan').toUpperCase()}</div>
            <div style="font-size:10px;color:\${cardless ? 'var(--hero-ink-muted)' : 'var(--ink-muted)'};">当前网络</div>
          </div>
          <div style="padding:8px;border-radius:var(--radius-sm);background:var(--pill-bg);border:1px solid var(--glass-border);text-align:center;">
            <div style="font-size:15px;font-weight:700;color:var(--warn);" class="font-mono">ESM</div>
            <div style="font-size:10px;color:\${cardless ? 'var(--hero-ink-muted)' : 'var(--ink-muted)'};">\${isDetail ? '已展开详情' : '点击可放大'}</div>
          </div>
        </div>
        \${isDetail ? \`
          <div style="padding:10px 12px;border-radius:var(--radius-lg);background:var(--code-bg);border:1px solid var(--glass-border);line-height:1.6;color:var(--ink-muted);">
            当前运行在 <strong style="color:var(--ink);">大卡片详情视图 (ctx.isDetail === true)</strong>。在此处修改 KV 计数后，关闭弹窗即可看到桌面卡片已实时同步。
          </div>
        \` : ''}
        <div style="display:flex;align-items:center;gap:6px;">
          <button data-act="inc" style="flex:1;padding:6px 10px;border-radius:var(--radius-sm);background:var(--brand-solid);color:#fff;font-weight:500;line-height:1.2;cursor:pointer;">+1 并持久化</button>
          <button data-act="reset" style="padding:6px 10px;border-radius:var(--radius-sm);background:var(--pill-hover);color:var(--ink);border:1px solid var(--glass-border);line-height:1.2;cursor:pointer;">归零</button>
        </div>
      </div>
    \`;
    el.querySelector('[data-act="inc"]')?.addEventListener('click', async () => {
      count += 1;
      render(current);
      try { await ctx.kv.set('count', count); ctx.toast('ESM 计数已保存：' + count); } catch {}
    });
    el.querySelector('[data-act="reset"]')?.addEventListener('click', async () => {
      count = 0;
      render(current);
      try { await ctx.kv.set('count', 0); } catch {}
    });
  };

  let current = {
    theme: ctx.theme,
    cardless: ctx.cardless,
    view: ctx.view || 'card',
    animations: ctx.animations !== false,
    spotlight: Boolean(ctx.spotlight),
  };
  render(current);
  ctx.kv.get('count').then((r) => {
    if (r && r.found && typeof r.value === 'number') { count = r.value; render(current); }
  }).catch(() => {});
  const offTheme = ctx.onThemeChange((next) => { current = next; render(current); });
  const offKv = ctx.onKvChange?.((chg) => {
    if (chg.key === 'count' && typeof chg.value === 'number') { count = chg.value; render(current); }
  });
  return () => { offTheme?.(); offKv?.(); };
}`;

interface PolicyDraft {
  minRole: 'public' | 'user' | 'admin';
  guestMode: 'hidden' | 'readonly' | 'full' | 'login-prompt';
  managed: boolean;
  cardless: boolean;
  hideHeader: boolean;
}

function isCorePlugin(rec: PluginStateRecord): boolean {
  return rec.manifest.tier === 'core' || rec.manifest.tier === 'builtin';
}

function isOfficialPlugin(rec: PluginStateRecord): boolean {
  return rec.manifest.source === 'official' && !rec.manifest.external;
}

function isExternalPlugin(rec: PluginStateRecord): boolean {
  return !isCorePlugin(rec) && !isOfficialPlugin(rec);
}

function effectiveMinRole(rec: PluginStateRecord): 'public' | 'user' | 'admin' {
  return rec.visibility?.minRole || rec.manifest.access.minRole;
}

function effectiveGuestMode(
  rec: PluginStateRecord,
): 'hidden' | 'readonly' | 'full' | 'login-prompt' {
  return rec.visibility?.guestMode || rec.manifest.access.guest.mode;
}

function roleLabel(role: 'public' | 'user' | 'admin'): string {
  if (role === 'public') return '所有人';
  if (role === 'admin') return '仅管理员';
  return '仅登录';
}

function cleanVer(v?: string): string {
  return (v || '').trim().replace(/^[vV]/, '');
}

export interface PluginCenterPanelProps {
  view?: 'installed' | 'market';
  onViewChange?: (next: 'installed' | 'market') => void;
  highlightSection?: string | null;
}

export function PluginCenterPanel({
  view,
  onViewChange,
  highlightSection,
}: PluginCenterPanelProps) {
  const host = useOrbitHost();
  const zipInputRef = useRef<HTMLInputElement>(null);
  const marketAutoFetchedRef = useRef(false);
  const [internalTab, setInternalTab] = useState<'installed' | 'market'>(
    highlightSection === 'sec-plugins-market' ? 'market' : 'installed',
  );
  const activeTab = view ?? internalTab;
  const setActiveTab = useCallback(
    (next: 'installed' | 'market') => {
      if (onViewChange) {
        onViewChange(next);
      } else {
        setInternalTab(next);
      }
    },
    [onViewChange],
  );
  const [marketUpdatesOnly, setMarketUpdatesOnly] = useState(false);
  const [pendingMarketAction, setPendingMarketAction] = useState<PendingMarketAction | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [installingZip, setInstallingZip] = useState(false);
  const [installingSample, setInstallingSample] = useState(false);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customManifestJson, setCustomManifestJson] = useState('');
  const [customHtml, setCustomHtml] = useState('');

  const [editingCfgId, setEditingCfgId] = useState<string | null>(null);
  const [cachedCfgRec, setCachedCfgRec] = useState<PluginStateRecord | null>(null);
  const [cfgDraft, setCfgDraft] = useState<Record<string, unknown>>({});
  const [revealedSecretKeys, setRevealedSecretKeys] = useState<Record<string, boolean>>({});

  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [cachedPolicyRec, setCachedPolicyRec] = useState<PluginStateRecord | null>(null);
  const [policyDraft, setPolicyDraft] = useState<PolicyDraft | null>(null);

  const corePlugins = host.plugins.filter((p) => isCorePlugin(p));
  const communityPlugins = host.plugins.filter(
    (p) => !isCorePlugin(p) && p.installed !== false,
  );
  const uninstalledOfficialPlugins = host.plugins.filter(
    (p) => !isCorePlugin(p) && isOfficialPlugin(p) && p.installed === false,
  );

  const editingPolicyRec = editingPolicyId
    ? host.plugins.find((p) => p.manifest.id === editingPolicyId) || null
    : null;
  const editingCfgRec = editingCfgId
    ? host.plugins.find((p) => p.manifest.id === editingCfgId) || null
    : null;

  useEffect(() => {
    if (editingPolicyRec) setCachedPolicyRec(editingPolicyRec);
  }, [editingPolicyRec]);

  useEffect(() => {
    if (editingCfgRec) setCachedCfgRec(editingCfgRec);
  }, [editingCfgRec]);

  useEffect(() => {
    if (highlightSection === 'sec-plugins-market') {
      setActiveTab('market');
    } else if (
      highlightSection === 'sec-plugins-builtin' ||
      highlightSection === 'sec-plugins-external'
    ) {
      setActiveTab('installed');
    }
  }, [highlightSection, setActiveTab]);

  const {
    marketCatalog,
    marketCatalogLoading,
    marketCatalogError,
    marketUpdateCount,
    refreshMarketCatalog,
  } = host;

  const handleRefreshMarket = useCallback(
    async (force = false) => {
      await refreshMarketCatalog(force);
    },
    [refreshMarketCatalog],
  );

  useEffect(() => {
    if (
      activeTab === 'market' &&
      !marketCatalog &&
      !marketCatalogLoading &&
      !marketAutoFetchedRef.current
    ) {
      marketAutoFetchedRef.current = true;
      void refreshMarketCatalog(false);
    }
  }, [activeTab, marketCatalog, marketCatalogLoading, refreshMarketCatalog]);

  const marketItemById = useMemo(() => {
    const map = new Map<string, MarketCatalogItem>();
    for (const item of marketCatalog?.plugins || []) {
      const existing = map.get(item.id);
      if (!existing || (!existing.hasUpdate && item.hasUpdate)) {
        map.set(item.id, item);
      }
    }
    return map;
  }, [marketCatalog]);

  const updatableMarketItems = useMemo(
    () => (marketCatalog?.plugins || []).filter((p) => p.hasUpdate),
    [marketCatalog],
  );

  const openMarketUpdates = useCallback(() => {
    setMarketUpdatesOnly(true);
    setActiveTab('market');
  }, [setActiveTab]);

  const openMarketForItem = useCallback(
    (item: MarketCatalogItem, type: 'upgrade' | 'changelog') => {
      setMarketUpdatesOnly(false);
      setPendingMarketAction({ type, item });
      setActiveTab('market');
    },
    [setActiveTab],
  );

  const consumePendingMarketAction = useCallback(() => {
    setPendingMarketAction(null);
  }, []);

  const syncMarketIfLoaded = useCallback(async () => {
    if (host.isAdmin && marketCatalog) {
      await refreshMarketCatalog(false);
    }
  }, [host.isAdmin, marketCatalog, refreshMarketCatalog]);

  const handleToggle = async (rec: PluginStateRecord) => {
    if (!host.isAdmin) {
      host.toast('仅管理员可启停组件', true);
      return;
    }
    setBusyId(rec.manifest.id);
    try {
      await host.togglePlugin(rec.manifest.id, !rec.enabled);
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenPolicy = (rec: PluginStateRecord) => {
    setEditingCfgId(null);
    setEditingPolicyId(rec.manifest.id);
    setCachedPolicyRec(rec);
    setPolicyDraft({
      minRole: effectiveMinRole(rec),
      guestMode: effectiveGuestMode(rec),
      managed: rec.style?.managed ?? rec.manifest.style?.managed ?? true,
      cardless: rec.style?.cardless ?? rec.manifest.style?.defaultCardless ?? false,
      hideHeader: rec.style?.hideHeader ?? rec.manifest.style?.hideHeader ?? false,
    });
  };

  const closePolicyModal = () => {
    setEditingPolicyId(null);
  };

  const handleSavePolicy = async (rec: PluginStateRecord) => {
    if (!policyDraft) return;
    setBusyId(rec.manifest.id);
    try {
      const visibility: PluginVisibilityOverride = {
        minRole: policyDraft.minRole,
        guestMode: policyDraft.minRole === 'public' ? policyDraft.guestMode : 'hidden',
      };
      const style: PluginStyleOverride = {
        managed: policyDraft.managed,
        cardless: policyDraft.cardless,
        hideHeader: policyDraft.hideHeader,
      };
      await host.updatePluginPolicy(rec.manifest.id, { visibility, style });
      setEditingPolicyId(null);
    } finally {
      setBusyId(null);
    }
  };

  const parseBoolField = (v: unknown): boolean => {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      const low = v.trim().toLowerCase();
      return low === 'true' || low === '1';
    }
    return Boolean(v);
  };

  const handleOpenConfig = (rec: PluginStateRecord) => {
    setEditingPolicyId(null);
    const base: Record<string, unknown> = { ...(rec.config || {}) };
    for (const f of rec.manifest.external?.configFields || []) {
      if (base[f.key] === undefined && f.defaultValue !== undefined) {
        base[f.key] = f.type === 'boolean' ? parseBoolField(f.defaultValue) : f.defaultValue;
      } else if (f.type === 'boolean' && base[f.key] !== undefined) {
        base[f.key] = parseBoolField(base[f.key]);
      }
    }
    setCfgDraft(base);
    setRevealedSecretKeys({});
    setCachedCfgRec(rec);
    setEditingCfgId(rec.manifest.id);
  };

  const closeCfgModal = () => {
    setEditingCfgId(null);
    setRevealedSecretKeys({});
  };

  const handleSaveConfig = async (id: string) => {
    setBusyId(id);
    try {
      await host.savePluginConfig(id, cfgDraft);
      setEditingCfgId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleInstallZip = async (file: File) => {
    setInstallingZip(true);
    try {
      const res = await api.installExternalPluginZip(file);
      await host.refreshPlugins();
      void syncMarketIfLoaded();
      host.toast(`已安装：${res.manifest.name}`);
    } catch (e) {
      host.toast((e as Error).message || '安装失败', true);
    } finally {
      setInstallingZip(false);
    }
  };

  const handleInstallSample = async () => {
    setInstallingSample(true);
    try {
      await api.installExternalPlugin(SAMPLE_PING_MANIFEST, {
        'widget.html': SAMPLE_PING_HTML,
      });
      await api.updatePlugin(SAMPLE_PING_MANIFEST.id, {
        enabled: true,
        config: {
          target_url: `${window.location.origin}/api/public/config`,
        },
      });
      await host.refreshPlugins();
      void syncMarketIfLoaded();
      host.toast(`已安装示例组件「${SAMPLE_PING_MANIFEST.name}」`);
    } catch (e) {
      host.toast((e as Error).message || '安装示例失败', true);
    } finally {
      setInstallingSample(false);
    }
  };

  const handleInstallCustom = async () => {
    if (!customManifestJson.trim()) {
      host.toast('请填写 manifest.json', true);
      return;
    }
    if (!customHtml.trim()) {
      host.toast('请填写入口文件源码', true);
      return;
    }
    try {
      const parsed = JSON.parse(customManifestJson) as PluginManifest;
      await api.installExternalPlugin(parsed, {
        [parsed.external?.entry || 'widget.html']: customHtml,
      });
      await host.refreshPlugins();
      void syncMarketIfLoaded();
      setShowCustomForm(false);
      setCustomManifestJson('');
      setCustomHtml('');
      host.toast(`已安装：${parsed.name || parsed.id}`);
    } catch (e) {
      host.toast((e as Error).message || 'JSON 格式或参数错误', true);
    }
  };

  const handleUninstall = async (rec: PluginStateRecord) => {
    setBusyId(rec.manifest.id);
    try {
      await api.uninstallPlugin(rec.manifest.id);
      await host.refreshPlugins();
      void syncMarketIfLoaded();
      host.toast(`已卸载：${rec.manifest.name}`);
    } catch (e) {
      host.toast((e as Error).message || '卸载失败', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleInstallOfficial = async (rec: PluginStateRecord) => {
    setBusyId(rec.manifest.id);
    try {
      await api.installOfficialPlugin(rec.manifest.id);
      await host.refreshPlugins();
      host.toast(`已重新安装：${rec.manifest.name}`);
    } catch (e) {
      host.toast((e as Error).message || '安装失败', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleReloadDir = async () => {
    setReloading(true);
    try {
      await api.reloadExternalPlugins();
      await host.refreshPlugins();
      void syncMarketIfLoaded();
      host.toast('已重载外部组件目录');
    } catch (e) {
      host.toast((e as Error).message || '重载失败', true);
    } finally {
      setReloading(false);
    }
  };

  const renderCard = (rec: PluginStateRecord) => {
    const m = rec.manifest;
    const isBusy = busyId === m.id;
    const isCore = isCorePlugin(rec);
    const isOfficialBadge = !isCore && isOfficialPlugin(rec);
    const canUninstall = !isCore;
    const fields = m.external?.configFields || [];
    const effRole = effectiveMinRole(rec);
    const marketItem = !isCore ? marketItemById.get(m.id) : undefined;
    const hasMarketUpdate = Boolean(host.isAdmin && marketItem?.hasUpdate);
    const hasMarketChangelog = Boolean(
      marketItem &&
        ((marketItem.changelog && marketItem.changelog.length > 0) ||
          marketItem.releaseNotes?.trim()),
    );
    const latestMarketVer = marketItem ? cleanVer(marketItem.version) : '';

    return (
      <div
        key={m.id}
        className="p-3 rounded-xl"
        style={{
          background: 'var(--pill-bg)',
          border: `1px solid ${hasMarketUpdate ? 'rgba(99, 102, 241, 0.38)' : 'var(--glass-border)'}`,
        }}
      >
        <div className="flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--code-bg)', color: 'var(--brand)' }}
            >
              {getPluginIcon(m.icon || 'plug', 'w-4 h-4')}
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-medium text-xs leading-snug">{m.name}</span>
                {!isCore && m.version && (
                  <span className="kbd-chip font-mono text-[10px]">v{cleanVer(m.version)}</span>
                )}
                {hasMarketUpdate && marketItem && (
                  <button
                    type="button"
                    onClick={() =>
                      openMarketForItem(marketItem, hasMarketChangelog ? 'changelog' : 'upgrade')
                    }
                    className="kbd-chip font-mono font-medium inline-flex items-center gap-1 cursor-pointer transition-all hover:brightness-110"
                    style={{
                      color: 'var(--brand)',
                      borderColor: 'rgba(99, 102, 241, 0.42)',
                      background: 'rgba(99, 102, 241, 0.16)',
                    }}
                    title={
                      hasMarketChangelog
                        ? `查看 v${latestMarketVer} 更新日志`
                        : `前往更新至 v${latestMarketVer}`
                    }
                  >
                    <ArrowUpCircle className="w-2.5 h-2.5 shrink-0" />
                    <span>可更新 v{latestMarketVer}</span>
                  </button>
                )}
                {isOfficialBadge && (
                  <span
                    className="kbd-chip font-medium"
                    style={{
                      color: 'var(--brand)',
                      borderColor: 'rgba(99, 102, 241, 0.35)',
                      background: 'rgba(99, 102, 241, 0.14)',
                    }}
                  >
                    Official
                  </span>
                )}
                {!rec.enabled && (
                  <span
                    className="kbd-chip"
                    style={{
                      color: 'var(--danger)',
                      borderColor: 'rgba(239, 68, 68, 0.35)',
                      background: 'rgba(239, 68, 68, 0.12)',
                    }}
                  >
                    已禁用
                  </span>
                )}
                <span className="kbd-chip">{roleLabel(effRole)}</span>
                {(rec.style?.managed ?? m.style?.managed ?? true) && (
                  <span className="kbd-chip">全局样式</span>
                )}
              </div>
              {m.description && (
                <div className="text-[11px] truncate leading-snug" style={{ color: 'var(--ink-muted)' }}>
                  {m.description}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            {hasMarketUpdate && marketItem && (
              <button
                type="button"
                onClick={() => openMarketForItem(marketItem, 'upgrade')}
                className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center gap-1 leading-none font-medium text-white cursor-pointer transition-all hover:brightness-110 active:scale-95"
                style={{ background: 'var(--brand-solid)' }}
                title={`升级至 v${latestMarketVer}`}
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                <span>更新</span>
              </button>
            )}
            {host.isAdmin && (
              <button
                type="button"
                onClick={() => handleOpenPolicy(rec)}
                className="h-7 px-2 rounded-lg inline-flex items-center justify-center gap-1 leading-none cursor-pointer orbit-hover"
                style={{
                  background: editingPolicyId === m.id ? 'var(--brand-solid)' : 'var(--pill-hover)',
                  color: editingPolicyId === m.id ? '#fff' : 'var(--ink)',
                }}
                title="显示权限与样式管理"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>权限/样式</span>
              </button>
            )}
            {host.isAdmin && fields.length > 0 && (
              <button
                type="button"
                onClick={() => handleOpenConfig(rec)}
                className="h-7 px-2 rounded-lg inline-flex items-center justify-center leading-none cursor-pointer orbit-hover"
                style={{
                  background: editingCfgId === m.id ? 'var(--brand-solid)' : 'var(--pill-hover)',
                  color: editingCfgId === m.id ? '#fff' : 'var(--ink)',
                }}
              >
                配置
              </button>
            )}
            {host.isAdmin && canUninstall && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleUninstall(rec)}
                className="h-7 w-7 rounded-lg inline-flex items-center justify-center orbit-hover cursor-pointer"
                style={{ color: 'var(--danger)' }}
                title="卸载插件"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              disabled={!host.isAdmin || isBusy}
              onClick={() => void handleToggle(rec)}
              className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center leading-none font-medium text-white cursor-pointer transition-all hover:brightness-110 active:scale-95 disabled:opacity-50"
              style={{
                background: rec.enabled ? '#ef4444' : '#3b82f6',
              }}
              title={
                host.isAdmin
                  ? rec.enabled
                    ? '点击禁用此组件'
                    : '点击启用此组件'
                  : '仅管理员可操作'
              }
            >
              {isBusy ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : rec.enabled ? (
                '禁用'
              ) : (
                '启用'
              )}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const activePolicyRec = editingPolicyRec || cachedPolicyRec;
  const activeCfgRec = editingCfgRec || cachedCfgRec;

  return (
    <div className="space-y-4">
      {view ? (
        <div
          className="flex items-center justify-between gap-2 pb-3 border-b flex-wrap"
          style={{ borderColor: 'var(--glass-border)' }}
        >
          <div className="flex items-center gap-2">
            {activeTab === 'market' ? (
              <Store className="w-4 h-4 shrink-0" style={{ color: 'var(--brand)' }} />
            ) : (
              <Plug className="w-4 h-4 shrink-0" style={{ color: 'var(--brand)' }} />
            )}
            <span className="font-semibold text-sm leading-none">
              {activeTab === 'market' ? '插件市场' : '已安装组件'}
            </span>
            {activeTab === 'installed' && (
              <span className="kbd-chip font-mono text-[10px]">
                {corePlugins.length + communityPlugins.length}
              </span>
            )}
          </div>
          <span className="text-[11px]" style={{ color: 'var(--ink-subtle)' }}>
            {activeTab === 'market' ? 'GitHub 仓库源 · SHA-256 校验安装' : '支持 .zip 热安装与权限隔离'}
          </span>
        </div>
      ) : (
        <div
          className="flex items-center justify-between gap-2 pb-3 border-b flex-wrap"
          style={{ borderColor: 'var(--glass-border)' }}
        >
          <div
            className="inline-flex items-center p-0.5 rounded-xl gap-0.5"
            style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
          >
            <button
              type="button"
              onClick={() => setActiveTab('installed')}
              className="h-7 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors"
              style={
                activeTab === 'installed'
                  ? { background: 'var(--brand-solid)', color: '#fff' }
                  : { color: 'var(--ink-muted)' }
              }
            >
              <Plug className="w-3.5 h-3.5" />
              <span>已安装 ({corePlugins.length + communityPlugins.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('market')}
              className="h-7 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors"
              style={
                activeTab === 'market'
                  ? { background: 'var(--brand-solid)', color: '#fff' }
                  : { color: 'var(--ink-muted)' }
              }
            >
              <Store className="w-3.5 h-3.5" />
              <span>插件市场</span>
              {marketUpdateCount > 0 && (
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none"
                  style={{
                    background: activeTab === 'market' ? 'rgba(255,255,255,0.22)' : 'rgba(99,102,241,0.2)',
                    color: activeTab === 'market' ? '#fff' : 'var(--brand)',
                  }}
                >
                  {marketUpdateCount}
                </span>
              )}
            </button>
          </div>

          <span className="text-[11px]" style={{ color: 'var(--ink-subtle)' }}>
            {activeTab === 'market' ? 'GitHub 仓库源 · SHA-256 校验安装' : '支持 .zip 热安装与权限隔离'}
          </span>
        </div>
      )}

      {activeTab === 'market' ? (
        <section
          data-section="sec-plugins-market"
          style={
            highlightSection === 'sec-plugins-market'
              ? { outline: '1.5px solid var(--brand)', outlineOffset: 6, borderRadius: 12 }
              : undefined
          }
        >
          <PluginMarketplaceView
            catalog={marketCatalog}
            loading={marketCatalogLoading}
            error={marketCatalogError}
            updatesOnly={marketUpdatesOnly}
            onUpdatesOnlyChange={setMarketUpdatesOnly}
            pendingAction={pendingMarketAction}
            onConsumePendingAction={consumePendingMarketAction}
            onRefresh={handleRefreshMarket}
            onInstalled={async () => {
              await host.refreshPlugins();
              await refreshMarketCatalog(false);
            }}
            onOpenInstalledConfig={(pluginId) => {
              const found = host.plugins.find((p) => p.manifest.id === pluginId);
              if (found) {
                handleOpenConfig(found);
              }
            }}
          />
        </section>
      ) : (
      <>
      {host.isAdmin && marketUpdateCount > 0 && (
        <div
          className="px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 flex-wrap"
          style={{
            background: 'rgba(99, 102, 241, 0.11)',
            border: '1px solid rgba(99, 102, 241, 0.34)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
              style={{ background: 'rgba(99, 102, 241, 0.18)', color: 'var(--brand)' }}
            >
              <ArrowUpCircle className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="font-semibold text-xs leading-snug">
                发现 {marketUpdateCount} 个社区插件有新版本可用
              </div>
              {updatableMarketItems.length > 0 && (
                <div className="text-[11px] truncate" style={{ color: 'var(--ink-muted)' }}>
                  {updatableMarketItems
                    .slice(0, 3)
                    .map((p) => `${p.name} v${cleanVer(p.version)}`)
                    .join(' · ')}
                  {updatableMarketItems.length > 3 ? ` 等 ${updatableMarketItems.length} 项` : ''}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={openMarketUpdates}
            className="h-7 px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-medium text-white shrink-0 cursor-pointer transition-all hover:brightness-110 active:scale-95"
            style={{ background: 'var(--brand-solid)' }}
          >
            <ArrowUpCircle className="w-3.5 h-3.5" />
            <span>查看更新</span>
          </button>
        </div>
      )}
      <section
        data-section="sec-plugins-builtin"
        className="space-y-3"
        style={
          highlightSection === 'sec-plugins-builtin'
            ? { outline: '1.5px solid var(--brand)', outlineOffset: 6, borderRadius: 12 }
            : undefined
        }
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-medium text-sm">
            <Shield className="w-4 h-4 shrink-0" style={{ color: 'var(--brand)' }} />
            <span className="leading-none">Core 核心插件 ({corePlugins.length})</span>
            <span className="kbd-chip text-[10px]">不可卸载</span>
          </div>
          {!host.isAdmin && (
            <span className="text-[11px] leading-none" style={{ color: 'var(--ink-muted)' }}>
              仅管理员可调整
            </span>
          )}
        </div>
        <div className="space-y-2">{corePlugins.map(renderCard)}</div>
      </section>

      <section
        data-section="sec-plugins-external"
        className="space-y-3 pt-4 border-t"
        style={{
          borderColor: 'var(--glass-border)',
          ...(highlightSection === 'sec-plugins-external'
            ? { outline: '1.5px solid var(--brand)', outlineOffset: 6, borderRadius: 12 }
            : {}),
        }}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 font-medium text-sm">
            <Plug className="w-4 h-4 shrink-0" style={{ color: 'var(--ok)' }} />
            <span className="leading-none">Community 社区插件 ({communityPlugins.length})</span>
          </div>
          {host.isAdmin && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <input
                ref={zipInputRef}
                type="file"
                accept=".zip"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleInstallZip(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={installingSample}
                onClick={() => void handleInstallSample()}
                className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center gap-1 leading-none cursor-pointer orbit-hover"
                style={{ background: 'var(--pill-hover)' }}
              >
                <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--brand)' }} />
                <span>{installingSample ? '安装中...' : '示例组件'}</span>
              </button>
              <button
                type="button"
                disabled={installingZip}
                onClick={() => zipInputRef.current?.click()}
                className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center gap-1 leading-none text-white cursor-pointer"
                style={{ background: 'var(--brand-solid)' }}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{installingZip ? '解析中...' : '上传 .zip'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCustomForm(true)}
                className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center gap-1 leading-none cursor-pointer orbit-hover"
                style={{ background: 'var(--pill-bg)' }}
              >
                <PackagePlus className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                disabled={reloading}
                onClick={() => void handleReloadDir()}
                className="h-7 w-7 rounded-lg inline-flex items-center justify-center cursor-pointer orbit-hover"
                style={{ background: 'var(--pill-bg)' }}
                title="重载目录"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reloading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          )}
        </div>

        {communityPlugins.length > 0 ? (
          <div className="space-y-2">{communityPlugins.map(renderCard)}</div>
        ) : (
          <div
            className="p-4 rounded-xl text-center text-xs space-y-2.5"
            style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
          >
            <div>暂无已安装的社区插件，可前往插件市场一键安装时钟、天气、一言、施王智慧房东等扩展</div>
            <button
              type="button"
              onClick={() => setActiveTab('market')}
              className="h-7 px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-white font-medium cursor-pointer"
              style={{ background: 'var(--brand-solid)' }}
            >
              <Store className="w-3.5 h-3.5" />
              <span>前往插件市场浏览</span>
            </button>
          </div>
        )}

        {host.isAdmin && uninstalledOfficialPlugins.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className="text-[11px] px-0.5" style={{ color: 'var(--ink-muted)' }}>
              可重新安装的 Official 插件 ({uninstalledOfficialPlugins.length})
            </div>
            <div className="space-y-1.5">
              {uninstalledOfficialPlugins.map((rec) => {
                const m = rec.manifest;
                const isBusy = busyId === m.id;
                return (
                  <div
                    key={m.id}
                    className="px-3 py-2 rounded-xl flex items-center justify-between gap-3"
                    style={{
                      background: 'var(--pill-bg)',
                      border: '1px dashed var(--glass-border)',
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 opacity-75"
                        style={{ background: 'var(--code-bg)', color: 'var(--brand)' }}
                      >
                        {getPluginIcon(m.icon || 'plug', 'w-3.5 h-3.5')}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-xs truncate">{m.name}</span>
                          <span
                            className="kbd-chip text-[10px] font-medium"
                            style={{
                              color: 'var(--brand)',
                              borderColor: 'rgba(99, 102, 241, 0.35)',
                              background: 'rgba(99, 102, 241, 0.14)',
                            }}
                          >
                            Official
                          </span>
                        </div>
                        {m.description && (
                          <div
                            className="text-[11px] truncate"
                            style={{ color: 'var(--ink-muted)' }}
                          >
                            {m.description}
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleInstallOfficial(rec)}
                      className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center gap-1 text-white font-medium shrink-0 cursor-pointer disabled:opacity-50"
                      style={{ background: 'var(--brand-solid)' }}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                      <span>安装</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
      </>
      )}

      <CenteredModal
        open={Boolean(host.isAdmin && editingPolicyRec && policyDraft)}
        onClose={closePolicyModal}
        zIndexClass="z-[60]"
        panelClassName="w-full max-w-md p-5 space-y-4 text-xs"
      >
        {activePolicyRec && policyDraft && (() => {
          const m = activePolicyRec.manifest;
          const external = isExternalPlugin(activePolicyRec);
          const hasWidgets = Boolean(m.contributes.widgets?.length);
          const supportsCardless = m.style?.supportsCardless !== false && hasWidgets;
          const canBePublic = Boolean(m.access.allowPublic || m.access.minRole === 'public');
          const isBusy = busyId === m.id;

          const roleOptions = [
            ...(canBePublic ? [{ value: 'public', label: '所有人（含游客）' }] : []),
            { value: 'user', label: '仅登录账号' },
            { value: 'admin', label: '仅管理员' },
          ];

          const guestOptions = [
            ...(canBePublic ? [{ value: 'full', label: '游客可用' }] : []),
            ...(canBePublic ? [{ value: 'readonly', label: '游客只读' }] : []),
            { value: 'login-prompt', label: '提示登录' },
            { value: 'hidden', label: '对游客隐藏' },
          ];

          return (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                    style={{ background: 'var(--code-bg)', color: 'var(--brand)' }}
                  >
                    {getPluginIcon(m.icon || 'plug', 'w-4 h-4')}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold truncate">{m.name}</h3>
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      权限与样式设置
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closePolicyModal}
                  className="p-1.5 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div style={{ color: 'var(--ink-muted)' }}>显示权限</div>
                  <OrbitSelect
                    size="sm"
                    value={policyDraft.minRole}
                    options={roleOptions}
                    onChange={(v) =>
                      setPolicyDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              minRole: v as PolicyDraft['minRole'],
                              guestMode:
                                v === 'public'
                                  ? prev.guestMode === 'hidden'
                                    ? 'readonly'
                                    : prev.guestMode
                                  : 'hidden',
                            }
                          : prev,
                      )
                    }
                    className="w-full"
                  />
                </div>

                {policyDraft.minRole === 'public' && (
                  <div className="space-y-1">
                    <div style={{ color: 'var(--ink-muted)' }}>游客权限</div>
                    <OrbitSelect
                      size="sm"
                      value={policyDraft.guestMode}
                      options={guestOptions}
                      onChange={(v) =>
                        setPolicyDraft((prev) =>
                          prev ? { ...prev, guestMode: v as PolicyDraft['guestMode'] } : prev,
                        )
                      }
                      className="w-full"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label
                  className="px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer"
                  style={{ background: 'var(--pill-bg)' }}
                >
                  <span>接受全局样式管理</span>
                  <input
                    type="checkbox"
                    checked={policyDraft.managed}
                    onChange={(e) =>
                      setPolicyDraft((prev) =>
                        prev ? { ...prev, managed: e.target.checked } : prev,
                      )
                    }
                    className="accent-indigo-500"
                  />
                </label>

                {supportsCardless && (
                  <label
                    className="px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer"
                    style={{ background: 'var(--pill-bg)' }}
                  >
                    <span>默认无卡片样式</span>
                    <input
                      type="checkbox"
                      checked={policyDraft.cardless}
                      onChange={(e) =>
                        setPolicyDraft((prev) =>
                          prev ? { ...prev, cardless: e.target.checked } : prev,
                        )
                      }
                      className="accent-indigo-500"
                    />
                  </label>
                )}

                {external && (
                  <label
                    className="px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer"
                    style={{ background: 'var(--pill-bg)' }}
                  >
                    <span>隐藏标题栏</span>
                    <input
                      type="checkbox"
                      checked={policyDraft.hideHeader}
                      onChange={(e) =>
                        setPolicyDraft((prev) =>
                          prev ? { ...prev, hideHeader: e.target.checked } : prev,
                        )
                      }
                      className="accent-indigo-500"
                    />
                  </label>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closePolicyModal}
                  className="h-8 px-3 rounded-lg inline-flex items-center justify-center cursor-pointer"
                  style={{ background: 'var(--pill-hover)' }}
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSavePolicy(activePolicyRec)}
                  className="h-8 px-3.5 rounded-lg text-white font-medium inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--brand-solid)' }}
                >
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>保存</span>
                </button>
              </div>
            </>
          );
        })()}
      </CenteredModal>

      <CenteredModal
        open={Boolean(host.isAdmin && editingCfgRec && (editingCfgRec.manifest.external?.configFields?.length || 0) > 0)}
        onClose={closeCfgModal}
        zIndexClass="z-[60]"
        panelClassName="w-full max-w-md max-h-[84vh] overflow-y-auto p-5 space-y-4 text-xs"
      >
        {activeCfgRec && (() => {
          const m = activeCfgRec.manifest;
          const fields = m.external?.configFields || [];
          const isBusy = busyId === m.id;
          return (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                    style={{ background: 'var(--code-bg)', color: 'var(--brand)' }}
                  >
                    {getPluginIcon(m.icon || 'plug', 'w-4 h-4')}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold truncate">{m.name}</h3>
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      组件参数配置
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeCfgModal}
                  className="p-1.5 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5">
                {fields.map((f) => (
                  <div key={f.key} className="space-y-1">
                    {f.type === 'boolean' ? (
                      <label
                        className="px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer"
                        style={{ background: 'var(--pill-bg)' }}
                      >
                        <span>{f.label}</span>
                        <input
                          type="checkbox"
                          checked={parseBoolField(cfgDraft[f.key])}
                          onChange={(e) =>
                            setCfgDraft((prev) => ({ ...prev, [f.key]: e.target.checked }))
                          }
                          className="accent-indigo-500"
                        />
                      </label>
                    ) : (
                      <>
                        <label className="block" style={{ color: 'var(--ink-muted)' }}>
                          {f.label}
                        </label>
                        {f.secret || f.type === 'password' ? (
                          <div className="relative flex items-center">
                            <input
                              type={revealedSecretKeys[f.key] ? 'text' : 'password'}
                              autoComplete="new-password"
                              spellCheck={false}
                              value={String(cfgDraft[f.key] ?? '')}
                              placeholder={f.placeholder || ''}
                              onChange={(e) =>
                                setCfgDraft((prev) => ({ ...prev, [f.key]: e.target.value }))
                              }
                              className="w-full h-8 pl-2.5 pr-8 rounded-lg font-mono focus:outline-none"
                              style={{
                                background: 'var(--input-bg)',
                                border: '1px solid var(--glass-border)',
                                color: 'var(--ink)',
                              }}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedSecretKeys((prev) => ({
                                  ...prev,
                                  [f.key]: !prev[f.key],
                                }))
                              }
                              className="absolute right-1.5 p-1 rounded-md opacity-70 hover:opacity-100 orbit-hover cursor-pointer"
                              style={{ color: 'var(--ink-muted)' }}
                              title={revealedSecretKeys[f.key] ? '隐藏' : '显示明文以便核对'}
                              aria-label={revealedSecretKeys[f.key] ? '隐藏' : '显示'}
                            >
                              {revealedSecretKeys[f.key] ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <input
                            type="text"
                            autoComplete="off"
                            spellCheck={false}
                            value={String(cfgDraft[f.key] ?? '')}
                            placeholder={f.placeholder || ''}
                            onChange={(e) =>
                              setCfgDraft((prev) => ({ ...prev, [f.key]: e.target.value }))
                            }
                            className="w-full h-8 px-2.5 rounded-lg font-mono focus:outline-none"
                            style={{
                              background: 'var(--input-bg)',
                              border: '1px solid var(--glass-border)',
                              color: 'var(--ink)',
                            }}
                          />
                        )}
                      </>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeCfgModal}
                  className="h-8 px-3 rounded-lg inline-flex items-center justify-center cursor-pointer"
                  style={{ background: 'var(--pill-hover)' }}
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSaveConfig(m.id)}
                  className="h-8 px-3.5 rounded-lg text-white font-medium inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--brand-solid)' }}
                >
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>保存配置</span>
                </button>
              </div>
            </>
          );
        })()}
      </CenteredModal>

      <CenteredModal
        open={Boolean(host.isAdmin && showCustomForm)}
        onClose={() => setShowCustomForm(false)}
        zIndexClass="z-[60]"
        panelClassName="w-full max-w-xl max-h-[88vh] overflow-y-auto p-5 space-y-3.5 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">自定义外部扩展源码</h3>
          <button
            type="button"
            onClick={() => setShowCustomForm(false)}
            className="p-1.5 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            快速填入官方示例模板
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCustomManifestJson(JSON.stringify(SAMPLE_PING_MANIFEST, null, 2));
                setCustomHtml(SAMPLE_PING_HTML);
              }}
              className="h-7 px-2.5 rounded-md text-[11px] inline-flex items-center justify-center orbit-hover cursor-pointer"
              style={{ background: 'var(--code-bg)', color: 'var(--brand)' }}
            >
              填入 Iframe 示例
            </button>
            <button
              type="button"
              onClick={() => {
                setCustomManifestJson(JSON.stringify(SAMPLE_ESM_MANIFEST, null, 2));
                setCustomHtml(SAMPLE_ESM_SOURCE);
              }}
              className="h-7 px-2.5 rounded-md text-[11px] inline-flex items-center justify-center orbit-hover cursor-pointer"
              style={{ background: 'var(--code-bg)', color: 'var(--ok)' }}
            >
              填入 ESM 示例
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <div style={{ color: 'var(--ink-muted)' }}>manifest.json</div>
          <textarea
            rows={6}
            value={customManifestJson}
            onChange={(e) => setCustomManifestJson(e.target.value)}
            placeholder="manifest.json 内容"
            className="w-full p-2.5 rounded-lg font-mono text-[11px] focus:outline-none"
            style={{
              background: 'var(--input-bg)',
              border: '1px solid var(--glass-border)',
              color: 'var(--ink)',
            }}
          />
        </div>

        <div className="space-y-1">
          <div style={{ color: 'var(--ink-muted)' }}>入口源码 (widget.html / widget.mjs)</div>
          <textarea
            rows={6}
            value={customHtml}
            onChange={(e) => setCustomHtml(e.target.value)}
            placeholder="入口文件源码 (widget.html / widget.mjs)"
            className="w-full p-2.5 rounded-lg font-mono text-[11px] focus:outline-none"
            style={{
              background: 'var(--input-bg)',
              border: '1px solid var(--glass-border)',
              color: 'var(--ink)',
            }}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setShowCustomForm(false)}
            className="h-8 px-3 rounded-lg inline-flex items-center justify-center cursor-pointer"
            style={{ background: 'var(--pill-hover)' }}
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void handleInstallCustom()}
            className="h-8 px-4 rounded-lg text-white font-medium inline-flex items-center justify-center cursor-pointer"
            style={{ background: 'var(--brand-solid)' }}
          >
            安装
          </button>
        </div>
      </CenteredModal>
    </div>
  );
}
