import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Check,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  Filter,
  GitBranch,
  Globe,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useOrbitHost } from '../sdk/host';
import { CenteredModal, OrbitSelect, formatBytes, getPluginIcon } from '../sdk/primitives';
import type {
  MarketCatalogItem,
  MarketCatalogResponse,
  MarketChangelogEntry,
  MarketMirrorMode,
  MarketSource,
} from '../sdk/types';

export interface PendingMarketAction {
  type: 'upgrade' | 'changelog';
  item: MarketCatalogItem;
}

function normalizeVersion(v?: string): string {
  return (v || '').trim().replace(/^[vV]/, '');
}

function compareSemver(a?: string, b?: string): number {
  const parse = (raw?: string): [number, number, number] => {
    let s = normalizeVersion(raw);
    const cut = s.search(/[-+]/);
    if (cut >= 0) s = s.slice(0, cut);
    if (!s) return [0, 0, 0];
    const parts = s.split('.');
    return [
      Number.parseInt(parts[0] || '0', 10) || 0,
      Number.parseInt(parts[1] || '0', 10) || 0,
      Number.parseInt(parts[2] || '0', 10) || 0,
    ];
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

function getEffectiveChangelog(item: MarketCatalogItem): MarketChangelogEntry[] {
  const entries = (item.changelog || [])
    .map((entry) => ({
      version: normalizeVersion(entry?.version),
      date: entry?.date?.trim() || undefined,
      changes: Array.isArray(entry?.changes)
        ? entry.changes.map((c) => String(c || '').trim()).filter(Boolean)
        : [],
    }))
    .filter((entry) => entry.version && entry.changes.length > 0);
  if (entries.length > 0) return entries;

  const notes = item.releaseNotes?.trim();
  if (notes) {
    return [
      {
        version: normalizeVersion(item.version) || item.version,
        date: item.updatedAt ? item.updatedAt.slice(0, 10) : undefined,
        changes: [notes],
      },
    ];
  }
  return [];
}

function getUpgradeChangelogEntries(item: MarketCatalogItem): MarketChangelogEntry[] {
  const all = getEffectiveChangelog(item);
  if (all.length === 0) return [];
  if (item.installedVersion) {
    const newer = all.filter((e) => compareSemver(e.version, item.installedVersion) > 0);
    if (newer.length > 0) return newer;
  }
  return all.slice(0, 1);
}

function getLatestReleaseSummary(item: MarketCatalogItem): string | null {
  const notes = item.releaseNotes?.trim();
  if (notes) return notes;
  const entries = getUpgradeChangelogEntries(item);
  const bullets = entries.flatMap((e) => e.changes).filter(Boolean);
  if (bullets.length === 0) return null;
  return bullets.slice(0, 2).join('；');
}

function hasChangelogInfo(item: MarketCatalogItem): boolean {
  return getEffectiveChangelog(item).length > 0;
}

const CATEGORY_LABELS: Record<string, string> = {
  all: '全部',
  life: '生活',
  tools: '工具',
  monitor: '监控',
  media: '媒体',
  productivity: '效率',
  other: '其他',
};

const MIRROR_OPTIONS: { value: MarketMirrorMode; label: string }[] = [
  { value: 'auto', label: '自动加速（推荐）' },
  { value: 'jsdelivr', label: 'jsDelivr 镜像' },
  { value: 'direct', label: '直连 GitHub' },
  { value: 'custom', label: '自定义反代' },
];

interface PluginMarketplaceViewProps {
  catalog: MarketCatalogResponse | null;
  loading: boolean;
  error: string | null;
  updatesOnly?: boolean;
  onUpdatesOnlyChange?: (next: boolean) => void;
  pendingAction?: PendingMarketAction | null;
  onConsumePendingAction?: () => void;
  onRefresh: (force?: boolean) => Promise<void>;
  onInstalled: (pluginId?: string, hasConfig?: boolean) => Promise<void>;
  onOpenInstalledConfig?: (pluginId: string) => void;
}

export function PluginMarketplaceView({
  catalog,
  loading,
  error,
  updatesOnly: updatesOnlyProp,
  onUpdatesOnlyChange,
  pendingAction,
  onConsumePendingAction,
  onRefresh,
  onInstalled,
  onOpenInstalledConfig,
}: PluginMarketplaceViewProps) {
  const host = useOrbitHost();
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('all');
  const [internalUpdatesOnly, setInternalUpdatesOnly] = useState(false);
  const [confirmItem, setConfirmItem] = useState<MarketCatalogItem | null>(null);
  const [cachedConfirmItem, setCachedConfirmItem] = useState<MarketCatalogItem | null>(null);
  const [changelogItem, setChangelogItem] = useState<MarketCatalogItem | null>(null);
  const [cachedChangelogItem, setCachedChangelogItem] = useState<MarketCatalogItem | null>(null);
  const [installingKey, setInstallingKey] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{
    done: number;
    total: number;
    currentName: string;
  } | null>(null);

  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesSaving, setSourcesSaving] = useState(false);
  const [sourcesDraft, setSourcesDraft] = useState<MarketSource[]>([]);
  const [newRepo, setNewRepo] = useState('');
  const [newBranch, setNewBranch] = useState('main');
  const [newName, setNewName] = useState('');
  const [newMirror, setNewMirror] = useState<MarketMirrorMode>('auto');
  const [newCustomMirror, setNewCustomMirror] = useState('');

  const updatesOnly = updatesOnlyProp ?? internalUpdatesOnly;
  const setUpdatesOnly = useCallback(
    (next: boolean) => {
      if (onUpdatesOnlyChange) {
        onUpdatesOnlyChange(next);
      } else {
        setInternalUpdatesOnly(next);
      }
    },
    [onUpdatesOnlyChange],
  );

  useEffect(() => {
    if (confirmItem) setCachedConfirmItem(confirmItem);
  }, [confirmItem]);

  useEffect(() => {
    if (changelogItem) setCachedChangelogItem(changelogItem);
  }, [changelogItem]);

  const plugins = catalog?.plugins || [];
  const sources = catalog?.sources || [];

  const updatablePlugins = useMemo(() => plugins.filter((p) => p.hasUpdate), [plugins]);
  const compatibleUpdatablePlugins = useMemo(
    () => updatablePlugins.filter((p) => p.compatible && !p.isBuiltinShadow),
    [updatablePlugins],
  );
  const updateCount = updatablePlugins.length;

  useEffect(() => {
    if (updatesOnly && catalog && updateCount === 0) {
      setUpdatesOnly(false);
    }
  }, [catalog, setUpdatesOnly, updateCount, updatesOnly]);

  useEffect(() => {
    if (!pendingAction) return;
    const fresh =
      plugins.find(
        (p) => p.sourceId === pendingAction.item.sourceId && p.id === pendingAction.item.id,
      ) || pendingAction.item;
    if (pendingAction.type === 'upgrade') {
      setChangelogItem(null);
      setConfirmItem(fresh);
    } else {
      setConfirmItem(null);
      setChangelogItem(fresh);
    }
    onConsumePendingAction?.();
  }, [onConsumePendingAction, pendingAction, plugins]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(['all']);
    for (const p of plugins) {
      set.add(p.category || 'other');
    }
    return Array.from(set);
  }, [plugins]);

  const filteredPlugins = useMemo(() => {
    const q = query.trim().toLowerCase();
    return plugins.filter((item) => {
      if (updatesOnly && !item.hasUpdate) return false;
      const cat = item.category || 'other';
      if (activeCategory !== 'all' && cat !== activeCategory) return false;
      if (!q) return true;
      const hay = [
        item.name,
        item.id,
        item.description,
        item.author,
        item.sourceName,
        item.releaseNotes || '',
        ...(item.tags || []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [activeCategory, plugins, query, updatesOnly]);

  const handleOpenSources = async () => {
    setSourcesOpen(true);
    setSourcesLoading(true);
    try {
      const res = await api.listMarketSources();
      setSourcesDraft(res.sources || []);
    } catch (e) {
      host.toast((e as Error).message || '加载市场源失败', true);
    } finally {
      setSourcesLoading(false);
    }
  };

  const handleAddSourceToDraft = () => {
    const repo = newRepo.trim();
    if (!repo) {
      host.toast('请输入 GitHub 仓库（如 owner/repo）或 registry.json 地址', true);
      return;
    }
    const next: MarketSource = {
      id: '',
      name: newName.trim() || repo,
      repo,
      branch: newBranch.trim() || 'main',
      registryPath: 'registry.json',
      mirror: newMirror,
      customMirror: newCustomMirror.trim() || undefined,
      enabled: true,
    };
    setSourcesDraft((prev) => [...prev, next]);
    setNewRepo('');
    setNewBranch('main');
    setNewName('');
    setNewMirror('auto');
    setNewCustomMirror('');
  };

  const handleSaveSources = async () => {
    setSourcesSaving(true);
    try {
      const res = await api.saveMarketSources(sourcesDraft);
      setSourcesDraft(res.sources || []);
      setSourcesOpen(false);
      host.toast('插件市场源已保存');
      await onRefresh(true);
    } catch (e) {
      host.toast((e as Error).message || '保存市场源失败', true);
    } finally {
      setSourcesSaving(false);
    }
  };

  const handleConfirmInstall = async (item: MarketCatalogItem) => {
    const key = `${item.sourceId}:${item.id}`;
    setInstallingKey(key);
    try {
      const res = await api.installMarketPlugin(item.sourceId, item.id);
      setConfirmItem(null);
      await onInstalled(res.manifest.id, Boolean(item.hasConfigFields));
      host.toast(
        item.hasUpdate
          ? `已更新「${res.manifest.name}」至 v${normalizeVersion(res.manifest.version)}`
          : `已安装「${res.manifest.name}」v${normalizeVersion(res.manifest.version)}`,
      );
    } catch (e) {
      host.toast((e as Error).message || '安装失败', true);
    } finally {
      setInstallingKey(null);
    }
  };

  const handleBatchUpgrade = async () => {
    if (!host.isAdmin || batchProgress || installingKey) return;
    const targets = compatibleUpdatablePlugins;
    if (targets.length === 0) return;

    let okCount = 0;
    const failedNames: string[] = [];
    for (let i = 0; i < targets.length; i += 1) {
      const item = targets[i];
      const key = `${item.sourceId}:${item.id}`;
      setBatchProgress({ done: i, total: targets.length, currentName: item.name });
      setInstallingKey(key);
      try {
        await api.installMarketPlugin(item.sourceId, item.id);
        okCount += 1;
      } catch {
        failedNames.push(item.name);
      }
    }
    setInstallingKey(null);
    setBatchProgress(null);

    if (okCount > 0) {
      await onInstalled();
    }
    if (failedNames.length === 0) {
      host.toast(`已全部更新 ${okCount} 个插件`);
    } else if (okCount > 0) {
      host.toast(
        `已更新 ${okCount} 个插件，${failedNames.length} 个失败：${failedNames.join('、')}`,
        true,
      );
    } else {
      host.toast(`批量更新失败：${failedNames.join('、')}`, true);
    }
  };

  const activeConfirm = confirmItem || cachedConfirmItem;
  const activeChangelog = changelogItem || cachedChangelogItem;
  const incompatibleUpdateCount = updateCount - compatibleUpdatablePlugins.length;

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[180px]">
          <Search
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--ink-subtle)' }}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索社区插件名称、标签或作者..."
            className="w-full h-8 pl-8 pr-2.5 rounded-lg text-xs focus:outline-none"
            style={{
              background: 'var(--input-bg)',
              border: '1px solid var(--glass-border)',
              color: 'var(--ink)',
            }}
          />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {host.isAdmin && (
            <button
              type="button"
              onClick={() => void handleOpenSources()}
              className="h-8 px-2.5 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs cursor-pointer orbit-hover"
              style={{
                background: 'var(--pill-bg)',
                border: '1px solid var(--glass-border)',
              }}
              title="管理 GitHub 插件市场源"
            >
              <GitBranch className="w-3.5 h-3.5" style={{ color: 'var(--brand)' }} />
              <span>管理源</span>
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void onRefresh(true)}
            className="h-8 px-2.5 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs cursor-pointer orbit-hover disabled:opacity-50"
            style={{
              background: 'var(--pill-bg)',
              border: '1px solid var(--glass-border)',
            }}
            title="从 GitHub 仓库拉取最新索引"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? '同步中...' : '刷新'}</span>
          </button>
        </div>
      </div>

      {host.isAdmin && updateCount > 0 && (
        <div
          className="p-3 rounded-xl flex items-center justify-between gap-3 flex-wrap"
          style={{
            background: 'rgba(99, 102, 241, 0.11)',
            border: '1px solid rgba(99, 102, 241, 0.34)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'rgba(99, 102, 241, 0.18)', color: 'var(--brand)' }}
            >
              <ArrowUpCircle className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="font-semibold text-xs leading-snug">
                有 {updateCount} 个已安装插件可更新
              </div>
              <div className="text-[11px] truncate" style={{ color: 'var(--ink-muted)' }}>
                {batchProgress
                  ? `正在更新 ${batchProgress.currentName} (${batchProgress.done + 1}/${batchProgress.total})...`
                  : incompatibleUpdateCount > 0
                    ? `${compatibleUpdatablePlugins.length} 个兼容当前 Orbit 版本，${incompatibleUpdateCount} 个需先升级 Orbit`
                    : updatablePlugins
                        .slice(0, 3)
                        .map((p) => `${p.name} v${normalizeVersion(p.version)}`)
                        .join(' · ') +
                      (updatablePlugins.length > 3 ? ` 等 ${updatablePlugins.length} 项` : '')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => {
                const next = !updatesOnly;
                if (next) setActiveCategory('all');
                setUpdatesOnly(next);
              }}
              className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center gap-1 text-xs font-medium cursor-pointer transition-colors"
              style={
                updatesOnly
                  ? {
                      background: 'var(--brand-solid)',
                      color: '#fff',
                      border: '1px solid transparent',
                    }
                  : {
                      background: 'var(--pill-bg)',
                      color: 'var(--ink)',
                      border: '1px solid var(--glass-border)',
                    }
              }
            >
              <Filter className="w-3 h-3" />
              <span>仅看可更新</span>
            </button>

            {compatibleUpdatablePlugins.length > 0 && (
              <button
                type="button"
                disabled={Boolean(batchProgress || installingKey)}
                onClick={() => void handleBatchUpgrade()}
                className="h-7 px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-medium text-white cursor-pointer transition-all hover:brightness-110 active:scale-95 disabled:opacity-50"
                style={{ background: 'var(--brand-solid)' }}
                title={`一键更新全部 ${compatibleUpdatablePlugins.length} 个兼容插件`}
              >
                {batchProgress ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowUpCircle className="w-3.5 h-3.5" />
                )}
                <span>
                  {batchProgress
                    ? `更新中 (${batchProgress.done + 1}/${batchProgress.total})`
                    : compatibleUpdatablePlugins.length < updateCount
                      ? `全部更新 (${compatibleUpdatablePlugins.length})`
                      : '全部更新'}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {sources.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
          {sources
            .filter((s) => s.enabled)
            .map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg"
                style={{
                  background: 'var(--pill-bg)',
                  border: `1px solid ${s.ok ? 'var(--glass-border)' : 'rgba(239,68,68,0.35)'}`,
                  color: s.ok ? 'var(--ink-muted)' : 'var(--danger)',
                }}
                title={s.error || `${s.repo}@${s.branch} (${s.channel || 'cache'})`}
              >
                {s.ok ? (
                  <CheckCircle2 className="w-3 h-3 shrink-0" style={{ color: 'var(--ok)' }} />
                ) : (
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                )}
                <span className="font-mono">{s.repo}</span>
                {s.ok && s.channel && (
                  <span className="opacity-70">
                    · {s.cached ? '缓存' : s.channel}
                  </span>
                )}
                {!s.ok && <span className="truncate max-w-[160px]">· {s.error || '不可达'}</span>}
              </span>
            ))}
        </div>
      )}

      {availableCategories.length > 2 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {availableCategories.map((cat) => {
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className="h-6 px-2.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors"
                style={{
                  background: active ? 'var(--brand-solid)' : 'var(--pill-bg)',
                  color: active ? '#fff' : 'var(--ink-muted)',
                  border: `1px solid ${active ? 'transparent' : 'var(--glass-border)'}`,
                }}
              >
                {CATEGORY_LABELS[cat] || cat}
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <div
          className="p-3 rounded-xl text-xs flex items-center justify-between gap-2"
          style={{
            background: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            color: 'var(--danger)',
          }}
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void onRefresh(true)}
            className="px-2 py-1 rounded-md text-[11px] shrink-0 cursor-pointer"
            style={{ background: 'rgba(239, 68, 68, 0.16)' }}
          >
            重试
          </button>
        </div>
      )}

      {loading && !catalog ? (
        <div
          className="py-10 rounded-xl flex flex-col items-center justify-center gap-2 text-xs"
          style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
        >
          <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--brand)' }} />
          <span>正在从 GitHub 仓库拉取插件目录...</span>
        </div>
      ) : filteredPlugins.length === 0 ? (
        <div
          className="py-8 px-4 rounded-xl text-center space-y-2 text-xs"
          style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
        >
          <Store className="w-5 h-5 mx-auto opacity-60" />
          <div>
            {updatesOnly
              ? query
                ? '没有匹配的可更新插件'
                : '当前没有待更新的插件'
              : query
                ? '没有匹配的社区插件'
                : '当前启用的市场源暂无插件'}
          </div>
          {updatesOnly && (
            <button
              type="button"
              onClick={() => {
                setUpdatesOnly(false);
                setActiveCategory('all');
              }}
              className="h-7 px-3 rounded-lg inline-flex items-center justify-center text-xs font-medium cursor-pointer orbit-hover"
              style={{
                background: 'var(--pill-hover)',
                color: 'var(--ink)',
                border: '1px solid var(--glass-border)',
              }}
            >
              查看全部插件
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredPlugins.map((item) => {
            const key = `${item.sourceId}:${item.id}`;
            const isInstalling = installingKey === key;
            const isEsm = item.renderMode === 'esm';
            const proxyHosts = item.proxyHosts || [];
            const perms = item.permissions || [];
            const itemHasChangelog = hasChangelogInfo(item);
            const latestSummary = item.hasUpdate ? getLatestReleaseSummary(item) : null;
            const cleanLatestVer = normalizeVersion(item.version);
            const cleanInstalledVer = normalizeVersion(item.installedVersion);

            return (
              <div
                key={key}
                className="p-3.5 rounded-xl space-y-2.5"
                style={{
                  background: 'var(--pill-bg)',
                  border: `1px solid ${item.hasUpdate ? 'rgba(99,102,241,0.42)' : 'var(--glass-border)'}`,
                }}
              >
                <div className="flex items-start justify-between gap-3 flex-wrap sm:flex-nowrap">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                      style={{ background: 'var(--code-bg)', color: 'var(--brand)' }}
                    >
                      {getPluginIcon(item.icon || 'plug', 'w-4 h-4')}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-xs leading-snug">{item.name}</span>
                        {item.hasUpdate && cleanInstalledVer ? (
                          <span
                            className="kbd-chip font-mono font-medium text-[10px] inline-flex items-center gap-1"
                            style={{
                              color: 'var(--brand)',
                              background: 'rgba(99, 102, 241, 0.16)',
                              borderColor: 'rgba(99, 102, 241, 0.38)',
                            }}
                          >
                            <ArrowUpCircle className="w-2.5 h-2.5 shrink-0" />
                            <span>
                              v{cleanInstalledVer} → v{cleanLatestVer}
                            </span>
                          </span>
                        ) : (
                          <span className="kbd-chip font-mono text-[10px]">v{cleanLatestVer}</span>
                        )}
                        {item.author && (
                          <span className="text-[11px]" style={{ color: 'var(--ink-subtle)' }}>
                            by {item.author}
                          </span>
                        )}
                        {item.hasUpdate && !cleanInstalledVer && (
                          <span
                            className="kbd-chip font-medium text-[10px]"
                            style={{
                              color: 'var(--brand)',
                              background: 'rgba(99, 102, 241, 0.16)',
                              borderColor: 'rgba(99, 102, 241, 0.35)',
                            }}
                          >
                            可更新
                          </span>
                        )}
                        {item.installed && !item.hasUpdate && (
                          <span
                            className="kbd-chip text-[10px]"
                            style={{
                              color: 'var(--ok)',
                              background: 'rgba(16, 185, 129, 0.14)',
                              borderColor: 'rgba(16, 185, 129, 0.32)',
                            }}
                          >
                            已安装
                          </span>
                        )}
                        {!item.compatible && item.minOrbitVersion && (
                          <span
                            className="kbd-chip text-[10px]"
                            style={{
                              color: 'var(--warn)',
                              background: 'rgba(245, 158, 11, 0.14)',
                              borderColor: 'rgba(245, 158, 11, 0.32)',
                            }}
                          >
                            需 Orbit ≥ v{item.minOrbitVersion}
                          </span>
                        )}
                      </div>
                      {item.description && (
                        <div className="text-[11px] leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                          {item.description}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    {item.homepage && (
                      <a
                        href={item.homepage}
                        target="_blank"
                        rel="noreferrer"
                        className="h-7 w-7 rounded-lg inline-flex items-center justify-center orbit-hover"
                        style={{ background: 'var(--pill-hover)', color: 'var(--ink-muted)' }}
                        title="在 GitHub 查看源码与文档"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    {itemHasChangelog && (
                      <button
                        type="button"
                        onClick={() => setChangelogItem(item)}
                        className="h-7 px-2 rounded-lg inline-flex items-center justify-center gap-1 text-xs cursor-pointer orbit-hover"
                        style={{ background: 'var(--pill-hover)', color: 'var(--ink)' }}
                        title="查看版本更新日志"
                      >
                        <History className="w-3 h-3" />
                        <span>更新日志</span>
                      </button>
                    )}
                    {host.isAdmin && item.installed && item.hasConfigFields && onOpenInstalledConfig && (
                      <button
                        type="button"
                        onClick={() => onOpenInstalledConfig(item.id)}
                        className="h-7 px-2 rounded-lg inline-flex items-center justify-center gap-1 text-xs cursor-pointer orbit-hover"
                        style={{ background: 'var(--pill-hover)', color: 'var(--ink)' }}
                      >
                        <Settings2 className="w-3 h-3" />
                        <span>配置</span>
                      </button>
                    )}
                    {host.isAdmin && !item.isBuiltinShadow && (
                      <button
                        type="button"
                        disabled={isInstalling || Boolean(batchProgress)}
                        onClick={() => setConfirmItem(item)}
                        className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center gap-1 text-xs font-medium cursor-pointer transition-all hover:brightness-110 disabled:opacity-50"
                        style={
                          item.hasUpdate || !item.installed
                            ? { background: 'var(--brand-solid)', color: '#fff' }
                            : { background: 'var(--pill-hover)', color: 'var(--ink)' }
                        }
                      >
                        {isInstalling ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : item.hasUpdate ? (
                          <ArrowUpCircle className="w-3.5 h-3.5" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        <span>{item.hasUpdate ? '更新' : item.installed ? '重装' : '安装'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {item.hasUpdate && latestSummary && (
                  <div
                    className="px-2.5 py-2 rounded-lg text-[11px] space-y-1"
                    style={{
                      background: 'rgba(99, 102, 241, 0.08)',
                      border: '1px solid rgba(99, 102, 241, 0.24)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="font-medium inline-flex items-center gap-1"
                        style={{ color: 'var(--brand)' }}
                      >
                        <Sparkles className="w-3 h-3 shrink-0" />
                        <span>v{cleanLatestVer} 更新摘要</span>
                      </span>
                      {itemHasChangelog && (
                        <button
                          type="button"
                          onClick={() => setChangelogItem(item)}
                          className="text-[10.5px] font-medium cursor-pointer hover:underline shrink-0"
                          style={{ color: 'var(--brand)' }}
                        >
                          完整日志
                        </button>
                      )}
                    </div>
                    <div className="leading-relaxed line-clamp-2" style={{ color: 'var(--ink)' }}>
                      {latestSummary}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                  <span
                    className="kbd-chip"
                    style={
                      isEsm
                        ? {
                            color: 'var(--warn)',
                            borderColor: 'rgba(245, 158, 11, 0.3)',
                            background: 'rgba(245, 158, 11, 0.1)',
                          }
                        : undefined
                    }
                  >
                    {isEsm ? 'ESM 同源渲染' : 'iframe 沙箱'}
                  </span>
                  {perms.includes('kv') && (
                    <span className="kbd-chip inline-flex items-center gap-1">
                      <Database className="w-2.5 h-2.5" />
                      KV 存储
                    </span>
                  )}
                  {perms.includes('http:proxy') && (
                    <span className="kbd-chip inline-flex items-center gap-1">
                      <Globe className="w-2.5 h-2.5" />
                      网络代理
                    </span>
                  )}
                  {proxyHosts.map((h) => (
                    <span
                      key={h}
                      className="kbd-chip font-mono"
                      style={
                        h === '*'
                          ? {
                              color: 'var(--warn)',
                              borderColor: 'rgba(245, 158, 11, 0.3)',
                            }
                          : undefined
                      }
                    >
                      {h === '*' ? '动态目标地址' : h}
                    </span>
                  ))}
                  {(item.tags || []).map((tag) => (
                    <span key={tag} className="kbd-chip opacity-80">
                      #{tag}
                    </span>
                  ))}
                  {item.sizeBytes ? (
                    <span className="ml-auto font-mono" style={{ color: 'var(--ink-subtle)' }}>
                      {formatBytes(item.sizeBytes)}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Plugin Changelog Viewer Modal */}
      <CenteredModal
        open={Boolean(changelogItem)}
        onClose={() => setChangelogItem(null)}
        zIndexClass="z-[60]"
        panelClassName="w-full max-w-lg max-h-[84vh] flex flex-col overflow-hidden p-5 gap-4 text-xs"
      >
        {activeChangelog && (() => {
          const entries = getEffectiveChangelog(activeChangelog);
          const latestVer = normalizeVersion(activeChangelog.version);
          const installedVer = normalizeVersion(activeChangelog.installedVersion);
          const canUpgradeInline = Boolean(
            host.isAdmin &&
              activeChangelog.hasUpdate &&
              activeChangelog.compatible &&
              !activeChangelog.isBuiltinShadow,
          );

          return (
            <>
              <div className="flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                    style={{ background: 'var(--code-bg)', color: 'var(--brand)' }}
                  >
                    {getPluginIcon(activeChangelog.icon || 'plug', 'w-4 h-4')}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold truncate">
                      {activeChangelog.name} · 更新日志
                    </h3>
                    <div className="text-[11px] font-mono truncate" style={{ color: 'var(--ink-muted)' }}>
                      {activeChangelog.installed && installedVer
                        ? `当前已安装 v${installedVer} · 最新 v${latestVer}`
                        : `${activeChangelog.id} · 最新 v${latestVer}`}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setChangelogItem(null)}
                  className="p-1.5 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1">
                {entries.length === 0 ? (
                  <div
                    className="py-8 px-4 rounded-xl text-center"
                    style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
                  >
                    暂无版本更新日志
                  </div>
                ) : (
                  entries.map((entry, idx) => {
                    const isLatest =
                      idx === 0 || compareSemver(entry.version, latestVer) === 0;
                    const isCurrent = Boolean(
                      activeChangelog.installed &&
                        installedVer &&
                        compareSemver(entry.version, installedVer) === 0,
                    );
                    const isPendingUpgrade = Boolean(
                      activeChangelog.hasUpdate &&
                        installedVer &&
                        compareSemver(entry.version, installedVer) > 0,
                    );

                    return (
                      <div
                        key={`${entry.version}-${idx}`}
                        className="p-3 rounded-xl space-y-2"
                        style={{
                          background: isPendingUpgrade
                            ? 'rgba(99, 102, 241, 0.08)'
                            : 'var(--pill-bg)',
                          border: `1px solid ${
                            isPendingUpgrade
                              ? 'rgba(99, 102, 241, 0.32)'
                              : 'var(--glass-border)'
                          }`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-semibold text-xs">
                              v{normalizeVersion(entry.version)}
                            </span>
                            {isLatest && (
                              <span
                                className="kbd-chip text-[10px] font-medium"
                                style={{
                                  color: 'var(--brand)',
                                  background: 'rgba(99, 102, 241, 0.16)',
                                  borderColor: 'rgba(99, 102, 241, 0.36)',
                                }}
                              >
                                最新
                              </span>
                            )}
                            {isCurrent && (
                              <span
                                className="kbd-chip text-[10px] font-medium"
                                style={{
                                  color: 'var(--ok)',
                                  background: 'rgba(16, 185, 129, 0.14)',
                                  borderColor: 'rgba(16, 185, 129, 0.32)',
                                }}
                              >
                                当前版本
                              </span>
                            )}
                            {isPendingUpgrade && !isLatest && (
                              <span
                                className="kbd-chip text-[10px]"
                                style={{
                                  color: 'var(--brand)',
                                  borderColor: 'rgba(99, 102, 241, 0.32)',
                                }}
                              >
                                新版本
                              </span>
                            )}
                          </div>
                          {entry.date && (
                            <span
                              className="font-mono text-[11px] shrink-0"
                              style={{ color: 'var(--ink-subtle)' }}
                            >
                              {entry.date}
                            </span>
                          )}
                        </div>

                        <ul className="space-y-1.5">
                          {entry.changes.map((chg, cIdx) => (
                            <li
                              key={cIdx}
                              className="flex items-start gap-2 text-[11.5px] leading-relaxed"
                              style={{ color: 'var(--ink)' }}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full mt-[7px] shrink-0"
                                style={{
                                  background: isPendingUpgrade ? 'var(--brand)' : 'var(--ink-subtle)',
                                }}
                              />
                              <span>{chg}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })
                )}
              </div>

              <div
                className="flex items-center justify-between gap-2 pt-2 border-t shrink-0 flex-wrap"
                style={{ borderColor: 'var(--glass-border)' }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {activeChangelog.homepage && (
                    <a
                      href={activeChangelog.homepage}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] hover:underline"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      <span>查看仓库源码</span>
                    </a>
                  )}
                  {host.isAdmin &&
                    activeChangelog.hasUpdate &&
                    !activeChangelog.compatible &&
                    activeChangelog.minOrbitVersion && (
                      <span
                        className="inline-flex items-center gap-1 text-[11px]"
                        style={{ color: 'var(--warn)' }}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>需 Orbit ≥ v{activeChangelog.minOrbitVersion}</span>
                      </span>
                    )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setChangelogItem(null)}
                    className="h-8 px-3 rounded-lg inline-flex items-center justify-center cursor-pointer"
                    style={{ background: 'var(--pill-hover)' }}
                  >
                    关闭
                  </button>
                  {canUpgradeInline && (
                    <button
                      type="button"
                      disabled={Boolean(batchProgress || installingKey)}
                      onClick={() => {
                        const target = activeChangelog;
                        setChangelogItem(null);
                        setConfirmItem(target);
                      }}
                      className="h-8 px-3.5 rounded-lg text-white font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all hover:brightness-110 disabled:opacity-50"
                      style={{ background: 'var(--brand-solid)' }}
                    >
                      <ArrowUpCircle className="w-3.5 h-3.5" />
                      <span>立即更新到 v{latestVer}</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          );
        })()}
      </CenteredModal>

      {/* Install / Update Permission & Security Review Modal */}
      <CenteredModal
        open={Boolean(host.isAdmin && confirmItem)}
        onClose={() => !installingKey && setConfirmItem(null)}
        zIndexClass="z-[60]"
        panelClassName="w-full max-w-md max-h-[86vh] overflow-y-auto p-5 space-y-4 text-xs"
      >
        {activeConfirm && (() => {
          const key = `${activeConfirm.sourceId}:${activeConfirm.id}`;
          const isBusy = installingKey === key;
          const isEsm = activeConfirm.renderMode === 'esm';
          const perms = activeConfirm.permissions || [];
          const proxyHosts = activeConfirm.proxyHosts || [];
          const cleanLatestVer = normalizeVersion(activeConfirm.version);
          const cleanInstalledVer = normalizeVersion(activeConfirm.installedVersion);
          const upgradeEntries =
            activeConfirm.installed && activeConfirm.hasUpdate
              ? getUpgradeChangelogEntries(activeConfirm)
              : [];

          return (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                    style={{ background: 'var(--code-bg)', color: 'var(--brand)' }}
                  >
                    {getPluginIcon(activeConfirm.icon || 'plug', 'w-4 h-4')}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold truncate">
                      {activeConfirm.hasUpdate ? '确认更新插件' : activeConfirm.installed ? '确认重新安装插件' : '确认安装社区插件'}
                    </h3>
                    <div className="text-[11px] font-mono truncate" style={{ color: 'var(--ink-muted)' }}>
                      {activeConfirm.hasUpdate && cleanInstalledVer
                        ? `${activeConfirm.id} · v${cleanInstalledVer} → v${cleanLatestVer}`
                        : `${activeConfirm.id} · v${cleanLatestVer}`}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmItem(null)}
                  className="p-1.5 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {activeConfirm.installed && activeConfirm.hasUpdate && upgradeEntries.length > 0 && (
                <div
                  className="p-3 rounded-xl space-y-2.5"
                  style={{
                    background: 'rgba(99, 102, 241, 0.09)',
                    border: '1px solid rgba(99, 102, 241, 0.3)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="font-semibold text-xs inline-flex items-center gap-1.5"
                      style={{ color: 'var(--brand)' }}
                    >
                      <History className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        本次更新日志
                        {cleanInstalledVer
                          ? ` (v${cleanInstalledVer} → v${cleanLatestVer})`
                          : ` (v${cleanLatestVer})`}
                      </span>
                    </span>
                  </div>
                  <div className="max-h-44 overflow-y-auto space-y-2.5 pr-1">
                    {upgradeEntries.map((entry, idx) => (
                      <div
                        key={`${entry.version}-${idx}`}
                        className={idx > 0 ? 'pt-2 border-t space-y-1' : 'space-y-1'}
                        style={idx > 0 ? { borderColor: 'var(--glass-border)' } : undefined}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[11px]">
                            v{normalizeVersion(entry.version)}
                          </span>
                          {entry.date && (
                            <span
                              className="font-mono text-[10px]"
                              style={{ color: 'var(--ink-subtle)' }}
                            >
                              {entry.date}
                            </span>
                          )}
                        </div>
                        <ul className="space-y-1">
                          {entry.changes.map((chg, cIdx) => (
                            <li
                              key={cIdx}
                              className="flex items-start gap-1.5 text-[11px] leading-relaxed"
                              style={{ color: 'var(--ink)' }}
                            >
                              <span
                                className="w-1 h-1 rounded-full mt-[7px] shrink-0"
                                style={{ background: 'var(--brand)' }}
                              />
                              <span>{chg}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div
                className="p-3 rounded-xl space-y-2"
                style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: 'var(--ink-muted)' }}>来源仓库</span>
                  <span className="font-mono truncate">{activeConfirm.sourceRepo}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: 'var(--ink-muted)' }}>渲染隔离</span>
                  <span className="inline-flex items-center gap-1 font-medium" style={{ color: isEsm ? 'var(--warn)' : 'var(--ok)' }}>
                    {isEsm ? <ShieldAlert className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    {isEsm ? 'ESM 同源 DOM（需充分信任源码）' : 'iframe 沙箱隔离'}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="shrink-0" style={{ color: 'var(--ink-muted)' }}>申请权限</span>
                  <span className="text-right">
                    {perms.length > 0 ? perms.join(' / ') : '无特殊权限'}
                  </span>
                </div>
                {proxyHosts.length > 0 && (
                  <div className="flex items-start justify-between gap-2">
                    <span className="shrink-0" style={{ color: 'var(--ink-muted)' }}>网络代理目标</span>
                    <div className="flex flex-wrap justify-end gap-1">
                      {proxyHosts.map((h) => (
                        <span key={h} className="kbd-chip font-mono text-[10px]">
                          {h === '*' ? '用户配置地址' : h}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {activeConfirm.sha256 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0" style={{ color: 'var(--ink-muted)' }}>SHA-256 校验</span>
                    <span className="font-mono text-[10px] truncate max-w-[210px]" title={activeConfirm.sha256}>
                      {activeConfirm.sha256.slice(0, 16)}…{activeConfirm.sha256.slice(-8)}
                    </span>
                  </div>
                )}
              </div>

              {!activeConfirm.compatible && activeConfirm.minOrbitVersion && (
                <div
                  className="p-2.5 rounded-lg text-[11px] flex items-start gap-2"
                  style={{
                    background: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.32)',
                    color: 'var(--warn)',
                  }}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    该插件声明最低需要 Orbit v{activeConfirm.minOrbitVersion}（当前为 v{catalog?.orbitVersion}），部分能力可能受限。
                  </span>
                </div>
              )}

              {activeConfirm.installed && (
                <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  升级或重装仅替换插件代码文件，原有配置参数与用户 KV 数据将自动保留。
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmItem(null)}
                  className="h-8 px-3 rounded-lg inline-flex items-center justify-center cursor-pointer"
                  style={{ background: 'var(--pill-hover)' }}
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleConfirmInstall(activeConfirm)}
                  className="h-8 px-3.5 rounded-lg text-white font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--brand-solid)' }}
                >
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{isBusy ? '下载并校验中...' : activeConfirm.hasUpdate ? '确认更新' : '确认安装'}</span>
                </button>
              </div>
            </>
          );
        })()}
      </CenteredModal>

      {/* GitHub Marketplace Sources Manager Modal */}
      <CenteredModal
        open={Boolean(host.isAdmin && sourcesOpen)}
        onClose={() => !sourcesSaving && setSourcesOpen(false)}
        zIndexClass="z-[60]"
        panelClassName="w-full max-w-xl max-h-[86vh] overflow-y-auto p-5 space-y-4 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">插件市场仓库源</h3>
            <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              支持添加任意符合 registry.json 规范的 GitHub 仓库，内置多镜像自动降级加速
            </div>
          </div>
          <button
            type="button"
            disabled={sourcesSaving}
            onClick={() => setSourcesOpen(false)}
            className="p-1.5 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {sourcesLoading ? (
          <div className="py-6 flex items-center justify-center gap-2" style={{ color: 'var(--ink-muted)' }}>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>加载源配置...</span>
          </div>
        ) : (
          <div className="space-y-2.5">
            {sourcesDraft.map((src, idx) => (
              <div
                key={src.id || `${src.repo}-${idx}`}
                className="p-3 rounded-xl space-y-2.5"
                style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={src.enabled}
                      onChange={(e) =>
                        setSourcesDraft((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item)),
                        )
                      }
                      className="accent-indigo-500"
                    />
                    <span className="font-medium truncate">{src.name}</span>
                    {src.builtin && <span className="kbd-chip text-[10px]">官方源</span>}
                  </label>

                  {!src.builtin && (
                    <button
                      type="button"
                      onClick={() => setSourcesDraft((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 rounded-md orbit-hover cursor-pointer"
                      style={{ color: 'var(--danger)' }}
                      title="删除此源"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      GitHub 仓库 / URL
                    </div>
                    <input
                      type="text"
                      value={src.repo}
                      disabled={src.builtin}
                      onChange={(e) =>
                        setSourcesDraft((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, repo: e.target.value } : item)),
                        )
                      }
                      className="w-full h-8 px-2.5 rounded-lg font-mono text-[11px] focus:outline-none disabled:opacity-60"
                      style={{
                        background: 'var(--input-bg)',
                        border: '1px solid var(--glass-border)',
                        color: 'var(--ink)',
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      拉取通道
                    </div>
                    <OrbitSelect
                      size="sm"
                      value={src.mirror || 'auto'}
                      options={MIRROR_OPTIONS}
                      onChange={(v) =>
                        setSourcesDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, mirror: v as MarketMirrorMode } : item,
                          ),
                        )
                      }
                      className="w-full"
                    />
                  </div>
                </div>

                {(src.mirror === 'custom' || src.mirror === 'auto') && (
                  <div className="space-y-1">
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      自定义加速反代前缀（可选，如 https://gh-proxy.com/）
                    </div>
                    <input
                      type="text"
                      value={src.customMirror || ''}
                      placeholder="留空则使用内置多镜像通道"
                      onChange={(e) =>
                        setSourcesDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, customMirror: e.target.value } : item,
                          ),
                        )
                      }
                      className="w-full h-8 px-2.5 rounded-lg font-mono text-[11px] focus:outline-none"
                      style={{
                        background: 'var(--input-bg)',
                        border: '1px solid var(--glass-border)',
                        color: 'var(--ink)',
                      }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div
          className="p-3 rounded-xl space-y-2.5"
          style={{ background: 'var(--code-bg)', border: '1px dashed var(--glass-border)' }}
        >
          <div className="font-medium text-xs flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5" style={{ color: 'var(--brand)' }} />
            <span>添加第三方 GitHub 市场源</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={newRepo}
              onChange={(e) => setNewRepo(e.target.value)}
              placeholder="owner/repo 或 registry.json URL"
              className="h-8 px-2.5 rounded-lg font-mono text-[11px] focus:outline-none"
              style={{
                background: 'var(--input-bg)',
                border: '1px solid var(--glass-border)',
                color: 'var(--ink)',
              }}
            />
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="显示名称（可选）"
              className="h-8 px-2.5 rounded-lg text-[11px] focus:outline-none"
              style={{
                background: 'var(--input-bg)',
                border: '1px solid var(--glass-border)',
                color: 'var(--ink)',
              }}
            />
            <input
              type="text"
              value={newBranch}
              onChange={(e) => setNewBranch(e.target.value)}
              placeholder="分支（默认 main）"
              className="h-8 px-2.5 rounded-lg font-mono text-[11px] focus:outline-none"
              style={{
                background: 'var(--input-bg)',
                border: '1px solid var(--glass-border)',
                color: 'var(--ink)',
              }}
            />
            <OrbitSelect
              size="sm"
              value={newMirror}
              options={MIRROR_OPTIONS}
              onChange={(v) => setNewMirror(v as MarketMirrorMode)}
              className="w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newCustomMirror}
              onChange={(e) => setNewCustomMirror(e.target.value)}
              placeholder="自定义加速前缀（可选，如 https://gh-proxy.com/）"
              className="flex-1 h-8 px-2.5 rounded-lg font-mono text-[11px] focus:outline-none"
              style={{
                background: 'var(--input-bg)',
                border: '1px solid var(--glass-border)',
                color: 'var(--ink)',
              }}
            />
            <button
              type="button"
              onClick={handleAddSourceToDraft}
              className="h-8 px-3 rounded-lg inline-flex items-center justify-center gap-1 font-medium cursor-pointer shrink-0 orbit-hover"
              style={{ background: 'var(--pill-hover)', color: 'var(--ink)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>加入列表</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={sourcesSaving}
            onClick={() => setSourcesOpen(false)}
            className="h-8 px-3 rounded-lg inline-flex items-center justify-center cursor-pointer"
            style={{ background: 'var(--pill-hover)' }}
          >
            取消
          </button>
          <button
            type="button"
            disabled={sourcesSaving}
            onClick={() => void handleSaveSources()}
            className="h-8 px-3.5 rounded-lg text-white font-medium inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
            style={{ background: 'var(--brand-solid)' }}
          >
            {sourcesSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            <span>保存并刷新</span>
          </button>
        </div>
      </CenteredModal>
    </div>
  );
}
