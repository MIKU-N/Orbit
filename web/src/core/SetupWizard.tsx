import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Moon,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Store,
  Sun,
  WifiOff,
} from 'lucide-react';
import { api } from '../api/client';
import { PRESET_WALLPAPERS } from '../lib/wallpapers';
import { getPluginIcon } from '../sdk/primitives';
import type { MarketCatalogItem, MarketCatalogResponse } from '../types';

const DEFAULT_RECOMMENDED_IDS = [
  'community.clock',
  'community.hitokoto',
  'community.weather',
] as const;

type WizardStep = 'account' | 'plugins';

type PluginInstallState =
  | { status: 'idle' }
  | { status: 'queued' }
  | { status: 'installing' }
  | { status: 'installed' }
  | { status: 'failed'; error: string };

export interface SetupWizardProps {
  initialStep: WizardStep;
  siteName?: string;
  siteLogo?: string;
  theme?: 'dark' | 'light';
  onToggleTheme?: (ev?: React.MouseEvent<HTMLElement>) => void;
  onCompleted: () => Promise<void>;
  onToast: (msg: string, warn?: boolean) => void;
}

export function SetupWizard({
  initialStep,
  siteName,
  siteLogo,
  theme = 'dark',
  onToggleTheme,
  onCompleted,
  onToast,
}: SetupWizardProps) {
  const [step, setStep] = useState<WizardStep>(initialStep);
  const [logoError, setLogoError] = useState(false);

  // Step 1 state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [accountSubmitting, setAccountSubmitting] = useState(false);

  // Step 2 state
  const [catalog, setCatalog] = useState<MarketCatalogResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [installStates, setInstallStates] = useState<Record<string, PluginInstallState>>({});
  const [installing, setInstalling] = useState(false);
  const [completing, setCompleting] = useState(false);

  const hasInitSelectionRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setLogoError(false);
  }, [siteLogo]);

  const effectiveTitle = siteName?.trim() || 'Orbit · 星轨';
  const effectiveLogo =
    !logoError && siteLogo?.trim() ? siteLogo.trim() : '/apple-touch-icon.png';

  const fetchCatalog = useCallback(async (force = false) => {
    const seq = ++fetchSeqRef.current;
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const res = await api.getMarketCatalog(force);
      if (!mountedRef.current || seq !== fetchSeqRef.current) return;
      setCatalog(res);

      const recList =
        res.recommendedIds && res.recommendedIds.length > 0
          ? res.recommendedIds
          : [...DEFAULT_RECOMMENDED_IDS];
      const recSet = new Set(recList.map((id) => id.toLowerCase()));

      const validPlugins = (res.plugins || []).filter((item) => !item.isBuiltinShadow);

      setInstallStates((prev) => {
        const next = { ...prev };
        for (const item of validPlugins) {
          if (item.installed) {
            next[item.id] = { status: 'installed' };
          }
        }
        return next;
      });

      if (!hasInitSelectionRef.current && validPlugins.length > 0) {
        hasInitSelectionRef.current = true;
        const initialSelected = new Set<string>();
        for (const item of validPlugins) {
          if (recSet.has(item.id.toLowerCase())) {
            initialSelected.add(item.id);
          }
        }
        setSelectedIds(initialSelected);
      }
    } catch (err) {
      if (!mountedRef.current || seq !== fetchSeqRef.current) return;
      setCatalogError((err as Error).message || '无法拉取社区插件目录');
    } finally {
      if (mountedRef.current && seq === fetchSeqRef.current) {
        setCatalogLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (step === 'plugins') {
      void fetchCatalog(false);
    }
  }, [step, fetchCatalog]);

  const recommendedIdList = useMemo(() => {
    const fromApi = catalog?.recommendedIds?.filter(Boolean);
    if (fromApi && fromApi.length > 0) {
      return fromApi.map((id) => id.toLowerCase());
    }
    return [...DEFAULT_RECOMMENDED_IDS];
  }, [catalog?.recommendedIds]);

  const recommendedRank = useMemo(() => {
    const map = new Map<string, number>();
    recommendedIdList.forEach((id, idx) => map.set(id, idx));
    return map;
  }, [recommendedIdList]);

  const { recommendedPlugins, otherPlugins, orderedPlugins } = useMemo(() => {
    const raw = (catalog?.plugins || []).filter((item) => !item.isBuiltinShadow);
    const deduped: MarketCatalogItem[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      const key = item.id.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
    }

    const rec: MarketCatalogItem[] = [];
    const other: MarketCatalogItem[] = [];
    for (const item of deduped) {
      if (recommendedRank.has(item.id.toLowerCase())) {
        rec.push(item);
      } else {
        other.push(item);
      }
    }

    rec.sort(
      (a, b) =>
        (recommendedRank.get(a.id.toLowerCase()) ?? 999) -
        (recommendedRank.get(b.id.toLowerCase()) ?? 999),
    );
    other.sort((a, b) => a.id.localeCompare(b.id));

    return {
      recommendedPlugins: rec,
      otherPlugins: other,
      orderedPlugins: [...rec, ...other],
    };
  }, [catalog?.plugins, recommendedRank]);

  const failedSourceError = useMemo(() => {
    const enabledSources = (catalog?.sources || []).filter((s) => s.enabled);
    if (enabledSources.length === 0) return null;
    const allFailed = enabledSources.every((s) => !s.ok);
    if (!allFailed) return null;
    return enabledSources.find((s) => s.error)?.error || '插件市场源暂不可达';
  }, [catalog?.sources]);

  const isPluginInstalled = useCallback(
    (item: MarketCatalogItem) =>
      item.installed || installStates[item.id]?.status === 'installed',
    [installStates],
  );

  const selectedPendingItems = useMemo(
    () => orderedPlugins.filter((item) => selectedIds.has(item.id) && !isPluginInstalled(item)),
    [orderedPlugins, selectedIds, isPluginInstalled],
  );

  const failedItems = useMemo(
    () => orderedPlugins.filter((item) => installStates[item.id]?.status === 'failed'),
    [orderedPlugins, installStates],
  );

  const selectableItems = useMemo(
    () => orderedPlugins.filter((item) => !isPluginInstalled(item)),
    [orderedPlugins, isPluginInstalled],
  );

  const allSelectableChecked =
    selectableItems.length > 0 && selectableItems.every((item) => selectedIds.has(item.id));

  const passwordMismatch = confirmPassword.length > 0 && confirmPassword !== password;

  const handleAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUser = username.trim();
    if (trimmedUser.length < 2) {
      onToast('用户名至少 2 位', true);
      return;
    }
    if (password.length < 6) {
      onToast('密码至少 6 位', true);
      return;
    }
    if (password !== confirmPassword) {
      onToast('两次输入的密码不一致', true);
      return;
    }
    setAccountSubmitting(true);
    try {
      await api.setup(trimmedUser, password);
      onToast('管理员账号创建成功');
      setStep('plugins');
    } catch (err) {
      onToast((err as Error).message || '创建管理员账号失败', true);
    } finally {
      if (mountedRef.current) {
        setAccountSubmitting(false);
      }
    }
  };

  const completeAndEnterWorkspace = useCallback(
    async (successMsg?: string) => {
      setCompleting(true);
      try {
        await api.completeOnboarding();
        if (successMsg) {
          onToast(successMsg);
        }
        await onCompleted();
      } catch (err) {
        onToast((err as Error).message || '完成初始化失败，请重试', true);
      } finally {
        if (mountedRef.current) {
          setCompleting(false);
        }
      }
    },
    [onCompleted, onToast],
  );

  const togglePluginSelection = (item: MarketCatalogItem) => {
    if (installing || completing || isPluginInstalled(item)) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.add(item.id);
      }
      return next;
    });
    if (installStates[item.id]?.status === 'failed') {
      setInstallStates((prev) => ({ ...prev, [item.id]: { status: 'idle' } }));
    }
  };

  const handleToggleSelectAll = () => {
    if (installing || completing || selectableItems.length === 0) return;
    if (allSelectableChecked) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const item of selectableItems) {
          next.delete(item.id);
        }
        return next;
      });
      setInstallStates((prev) => {
        const next = { ...prev };
        for (const item of selectableItems) {
          if (next[item.id]?.status === 'failed') {
            next[item.id] = { status: 'idle' };
          }
        }
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const item of selectableItems) {
          next.add(item.id);
        }
        return next;
      });
    }
  };

  const runInstallTargets = async (targets: MarketCatalogItem[]) => {
    const queue = targets.filter((item) => !isPluginInstalled(item));
    if (queue.length === 0) {
      await completeAndEnterWorkspace('初始化完成，欢迎使用 Orbit');
      return;
    }

    setInstalling(true);
    setInstallStates((prev) => {
      const next = { ...prev };
      for (const item of queue) {
        next[item.id] = { status: 'queued' };
      }
      return next;
    });

    let succeeded = 0;
    let failed = 0;

    for (const item of queue) {
      if (!mountedRef.current) return;
      setInstallStates((prev) => ({ ...prev, [item.id]: { status: 'installing' } }));
      try {
        await api.installMarketPlugin(item.sourceId, item.id);
        if (!mountedRef.current) return;
        succeeded += 1;
        setInstallStates((prev) => ({ ...prev, [item.id]: { status: 'installed' } }));
        setCatalog((prev) =>
          prev
            ? {
                ...prev,
                plugins: prev.plugins.map((p) =>
                  p.id === item.id ? { ...p, installed: true, hasUpdate: false } : p,
                ),
              }
            : prev,
        );
      } catch (err) {
        if (!mountedRef.current) return;
        failed += 1;
        const msg = (err as Error).message || '安装失败';
        setInstallStates((prev) => ({ ...prev, [item.id]: { status: 'failed', error: msg } }));
      }
    }

    if (!mountedRef.current) return;
    setInstalling(false);

    if (failed === 0) {
      await completeAndEnterWorkspace(`已安装 ${succeeded} 个社区插件，欢迎使用 Orbit`);
    } else {
      const prefix = succeeded > 0 ? `${succeeded} 个成功，` : '';
      onToast(`${prefix}${failed} 个插件安装失败，可重试或忽略进入工作台`, true);
    }
  };

  const handlePrimaryPluginAction = () => {
    if (installing || completing) return;
    if (failedItems.length > 0) {
      const retryQueue = selectedPendingItems.length > 0 ? selectedPendingItems : failedItems;
      void runInstallTargets(retryQueue);
      return;
    }
    if (selectedPendingItems.length === 0) {
      void completeAndEnterWorkspace('初始化完成，欢迎使用 Orbit');
      return;
    }
    void runInstallTargets(selectedPendingItems);
  };

  const renderStatusBadge = (item: MarketCatalogItem) => {
    const st = installStates[item.id];
    const installed = item.installed || st?.status === 'installed';

    if (st?.status === 'installing') {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0"
          style={{
            background: 'rgba(99, 102, 241, 0.18)',
            border: '1px solid rgba(99, 102, 241, 0.36)',
            color: 'var(--brand)',
          }}
        >
          <Loader2 className="w-2.5 h-2.5 animate-spin" />
          <span>安装中...</span>
        </span>
      );
    }

    if (st?.status === 'queued') {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0"
          style={{
            background: 'var(--pill-hover)',
            border: '1px solid var(--glass-border)',
            color: 'var(--ink-muted)',
          }}
        >
          <Clock className="w-2.5 h-2.5" />
          <span>等待中</span>
        </span>
      );
    }

    if (installed) {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0"
          style={{
            background: 'rgba(16, 185, 129, 0.14)',
            border: '1px solid rgba(16, 185, 129, 0.32)',
            color: 'var(--ok)',
          }}
        >
          <CheckCircle2 className="w-2.5 h-2.5" />
          <span>已安装</span>
        </span>
      );
    }

    if (st?.status === 'failed') {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0"
          style={{
            background: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(239, 68, 68, 0.34)',
            color: 'var(--danger)',
          }}
        >
          <AlertCircle className="w-2.5 h-2.5" />
          <span>失败</span>
        </span>
      );
    }

    return null;
  };

  const renderPluginRow = (item: MarketCatalogItem, isRecommended: boolean) => {
    const installed = isPluginInstalled(item);
    const checked = installed || selectedIds.has(item.id);
    const st = installStates[item.id];
    const isFailed = st?.status === 'failed';
    const isInstallingItem = st?.status === 'installing';
    const interactive = !installing && !completing && !installed;

    return (
      <div
        key={`${item.sourceId}:${item.id}`}
        onClick={() => interactive && togglePluginSelection(item)}
        className={`p-3 rounded-xl transition-colors ${
          interactive ? 'cursor-pointer orbit-hover' : ''
        }`}
        style={{
          background: isFailed
            ? 'rgba(239, 68, 68, 0.08)'
            : isInstallingItem
              ? 'rgba(99, 102, 241, 0.1)'
              : checked && !installed
                ? 'rgba(99, 102, 241, 0.08)'
                : 'var(--pill-bg)',
          border: `1px solid ${
            isFailed
              ? 'rgba(239, 68, 68, 0.38)'
              : isInstallingItem || (checked && !installed)
                ? 'rgba(99, 102, 241, 0.38)'
                : 'var(--glass-border)'
          }`,
        }}
      >
        <div className="flex items-start gap-2.5">
          <div className="pt-1 shrink-0" onClick={(e) => e.stopPropagation()}>
            <input
              type="checkbox"
              checked={checked}
              disabled={!interactive}
              onChange={() => togglePluginSelection(item)}
              aria-label={`选择插件 ${item.name}`}
            />
          </div>

          <span
            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
            style={{ background: 'var(--code-bg)', color: 'var(--brand)' }}
          >
            {getPluginIcon(item.icon || 'plug', 'w-4 h-4')}
          </span>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                <span className="font-semibold text-xs leading-snug truncate">{item.name}</span>
                {item.version && (
                  <span className="kbd-chip font-mono text-[10px]">v{item.version}</span>
                )}
                {isRecommended && (
                  <span
                    className="inline-flex items-center gap-0.5 px-1.5 py-[2px] rounded-md text-[10px] font-medium leading-none shrink-0"
                    style={{
                      background: 'rgba(99, 102, 241, 0.16)',
                      border: '1px solid rgba(99, 102, 241, 0.35)',
                      color: 'var(--brand)',
                    }}
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                    <span>推荐</span>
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
              {renderStatusBadge(item)}
            </div>

            {item.description && (
              <p
                className="text-[11px] leading-relaxed line-clamp-2"
                style={{ color: 'var(--ink-muted)' }}
              >
                {item.description}
              </p>
            )}

            {st?.status === 'failed' && st.error && (
              <div
                className="text-[11px] leading-snug break-all pt-0.5"
                style={{ color: 'var(--danger)' }}
              >
                失败原因：{st.error}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const hasCatalogUnavailable =
    !catalogLoading && (Boolean(catalogError) || (orderedPlugins.length === 0 && Boolean(failedSourceError)));

  const installedCount = orderedPlugins.filter((item) => isPluginInstalled(item)).length;

  return (
    <div
      className="orbit-shell relative min-h-screen w-full flex items-center justify-center p-4"
      data-glass={theme}
    >
      <div
        className="wallpaper-layer"
        style={{ backgroundImage: `url("/api/wallpaper/bing/image?idx=0"), ${PRESET_WALLPAPERS[0].bg}` }}
      />
      <div className="wallpaper-dim" />

      <div
        className={`relative z-10 w-full glass-strong rounded-3xl p-6 space-y-4 pop-in transition-[max-width] duration-300 ease-out ${
          step === 'plugins' ? 'max-w-lg' : 'max-w-sm'
        }`}
      >
        {onToggleTheme && (
          <button
            type="button"
            onClick={(e) => onToggleTheme(e)}
            className="theme-toggle-btn absolute top-4 right-4 p-1.5 rounded-lg opacity-80 hover:opacity-100 orbit-hover cursor-pointer transition-transform active:scale-95"
            title={theme === 'dark' ? '切换白天模式' : '切换夜间模式'}
            aria-label={theme === 'dark' ? '切换白天模式' : '切换夜间模式'}
          >
            <span className="theme-icon-wrap" data-theme={theme} aria-hidden="true">
              <span className="theme-icon-sun">
                <Sun className="w-4 h-4 text-amber-300" />
              </span>
              <span className="theme-icon-moon">
                <Moon className="w-4 h-4 text-indigo-600" />
              </span>
            </span>
          </button>
        )}

        <div className="text-center space-y-1.5">
          <img
            src={effectiveLogo}
            alt={effectiveTitle}
            onError={() => setLogoError(true)}
            className="w-12 h-12 mx-auto rounded-2xl object-cover shadow-lg select-none"
          />
          <h1 className="text-base font-semibold tracking-tight">{effectiveTitle}</h1>
          <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
            {step === 'account' ? '首次启动引导 · 创建管理员账号' : '首次启动引导 · 选择推荐社区插件'}
          </p>
        </div>

        {/* 2-Step Header Indicator */}
        <div className="flex items-center justify-center gap-2 text-[11px]">
          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium transition-colors"
            style={
              step === 'account'
                ? {
                    background: 'rgba(99, 102, 241, 0.18)',
                    border: '1px solid rgba(99, 102, 241, 0.42)',
                    color: 'var(--brand)',
                  }
                : {
                    background: 'rgba(16, 185, 129, 0.14)',
                    border: '1px solid rgba(16, 185, 129, 0.34)',
                    color: 'var(--ok)',
                  }
            }
          >
            {step === 'plugins' && <Check className="w-3 h-3 shrink-0" />}
            <span>1. 创建账号</span>
          </div>

          <span
            className="w-5 h-px shrink-0"
            style={{
              background: step === 'plugins' ? 'var(--brand)' : 'var(--glass-border)',
            }}
          />

          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium transition-colors"
            style={
              step === 'plugins'
                ? {
                    background: 'rgba(99, 102, 241, 0.18)',
                    border: '1px solid rgba(99, 102, 241, 0.42)',
                    color: 'var(--brand)',
                  }
                : {
                    background: 'var(--pill-bg)',
                    border: '1px solid var(--glass-border)',
                    color: 'var(--ink-muted)',
                  }
            }
          >
            <span>2. 推荐插件</span>
          </div>
        </div>

        {step === 'account' ? (
          <form onSubmit={handleAccountSubmit} className="space-y-2.5 text-xs pt-1">
            <input
              type="text"
              autoFocus
              autoComplete="username"
              placeholder="管理员用户名 (至少 2 位)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={accountSubmitting}
              className="w-full h-10 px-3.5 rounded-xl focus:outline-none disabled:opacity-60"
              style={{
                background: 'var(--input-bg)',
                border: '1px solid var(--glass-border)',
                color: 'var(--ink)',
              }}
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="登录密码 (至少 6 位)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={accountSubmitting}
              className="w-full h-10 px-3.5 rounded-xl focus:outline-none disabled:opacity-60"
              style={{
                background: 'var(--input-bg)',
                border: '1px solid var(--glass-border)',
                color: 'var(--ink)',
              }}
            />
            <div className="space-y-1">
              <input
                type="password"
                autoComplete="new-password"
                placeholder="确认密码"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={accountSubmitting}
                className="w-full h-10 px-3.5 rounded-xl focus:outline-none disabled:opacity-60"
                style={{
                  background: 'var(--input-bg)',
                  border: `1px solid ${passwordMismatch ? 'rgba(239, 68, 68, 0.55)' : 'var(--glass-border)'}`,
                  color: 'var(--ink)',
                }}
              />
              {passwordMismatch && (
                <div className="text-[11px] px-1" style={{ color: 'var(--danger)' }}>
                  两次输入的密码不一致
                </div>
              )}
            </div>
            <button
              type="submit"
              disabled={accountSubmitting}
              className="w-full h-10 rounded-xl font-medium text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              style={{ background: 'var(--brand-solid)' }}
            >
              {accountSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>正在创建...</span>
                </>
              ) : (
                <>
                  <span>下一步：选择推荐插件</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </form>
        ) : (
          <div className="space-y-3 text-xs">
            {/* Toolbar */}
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {installing
                  ? '正在安装所选社区插件，请稍候...'
                  : orderedPlugins.length > 0
                    ? `已选 ${selectedPendingItems.length} 项待安装${
                        installedCount > 0 ? ` · ${installedCount} 项已安装` : ''
                      }`
                    : '从官方社区插件市场一键装配桌面组件'}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {selectableItems.length > 0 && (
                  <button
                    type="button"
                    disabled={installing || completing}
                    onClick={handleToggleSelectAll}
                    className="h-7 px-2 rounded-lg text-[11px] cursor-pointer orbit-hover disabled:opacity-50"
                    style={{
                      background: 'var(--pill-bg)',
                      border: '1px solid var(--glass-border)',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    {allSelectableChecked ? '取消全选' : '全选'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={catalogLoading || installing || completing}
                  onClick={() => void fetchCatalog(true)}
                  className="h-7 px-2 rounded-lg inline-flex items-center gap-1 text-[11px] cursor-pointer orbit-hover disabled:opacity-50"
                  style={{
                    background: 'var(--pill-bg)',
                    border: '1px solid var(--glass-border)',
                    color: 'var(--ink-muted)',
                  }}
                  title="重新拉取社区插件目录"
                >
                  <RefreshCw className={`w-3 h-3 ${catalogLoading ? 'animate-spin' : ''}`} />
                  <span>刷新</span>
                </button>
              </div>
            </div>

            {/* Content Area */}
            {catalogLoading && orderedPlugins.length === 0 ? (
              <div
                className="py-10 px-4 rounded-2xl flex flex-col items-center justify-center gap-2.5 text-center"
                style={{
                  background: 'var(--pill-bg)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--ink-muted)',
                }}
              >
                <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--brand)' }} />
                <div className="space-y-0.5">
                  <div>正在拉取推荐社区插件目录...</div>
                  <div className="text-[11px] opacity-75">如处于离线环境，可直接点击下方跳过</div>
                </div>
              </div>
            ) : hasCatalogUnavailable ? (
              <div
                className="p-4 rounded-2xl text-center space-y-2.5"
                style={{
                  background: 'rgba(245, 158, 11, 0.1)',
                  border: '1px solid rgba(251, 191, 36, 0.32)',
                }}
              >
                <WifiOff className="w-5 h-5 mx-auto" style={{ color: 'var(--warn)' }} />
                <div className="space-y-1">
                  <div className="font-medium text-xs">暂时无法连接社区插件市场</div>
                  <p className="text-[11px] leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                    {catalogError || failedSourceError}
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    您可以点击重试，或直接跳过，稍后在「设置 → 组件中心」随时安装。
                  </p>
                </div>
                <button
                  type="button"
                  disabled={catalogLoading || completing}
                  onClick={() => void fetchCatalog(true)}
                  className="h-8 px-3 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{
                    background: 'var(--pill-hover)',
                    border: '1px solid var(--glass-border)',
                  }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${catalogLoading ? 'animate-spin' : ''}`} />
                  <span>重新拉取</span>
                </button>
              </div>
            ) : orderedPlugins.length === 0 ? (
              <div
                className="py-8 px-4 rounded-2xl text-center space-y-2"
                style={{
                  background: 'var(--pill-bg)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--ink-muted)',
                }}
              >
                <Store className="w-5 h-5 mx-auto opacity-70" />
                <div>当前插件市场暂无可安装插件</div>
              </div>
            ) : (
              <div className="max-h-[44vh] overflow-y-auto pr-1 space-y-2">
                {recommendedPlugins.map((item) => renderPluginRow(item, true))}

                {otherPlugins.length > 0 && (
                  <>
                    {recommendedPlugins.length > 0 && (
                      <div className="flex items-center gap-2 pt-1.5 pb-0.5">
                        <span
                          className="h-px flex-1"
                          style={{ background: 'var(--glass-border)' }}
                        />
                        <span
                          className="text-[10px] font-medium shrink-0"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          更多社区插件（可选）
                        </span>
                        <span
                          className="h-px flex-1"
                          style={{ background: 'var(--glass-border)' }}
                        />
                      </div>
                    )}
                    {otherPlugins.map((item) => renderPluginRow(item, false))}
                  </>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div className="pt-1 space-y-2">
              {hasCatalogUnavailable ? (
                <button
                  type="button"
                  disabled={completing}
                  onClick={() => void completeAndEnterWorkspace('已跳过插件安装，欢迎使用 Orbit')}
                  className="w-full h-10 rounded-xl font-medium text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  style={{ background: 'var(--brand-solid)' }}
                >
                  {completing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>正在进入工作台...</span>
                    </>
                  ) : (
                    <span>跳过，直接进入工作台</span>
                  )}
                </button>
              ) : failedItems.length > 0 && !installing ? (
                <>
                  <button
                    type="button"
                    disabled={completing}
                    onClick={handlePrimaryPluginAction}
                    className="w-full h-10 rounded-xl font-medium text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                    style={{ background: 'var(--brand-solid)' }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>
                      {selectedPendingItems.length > failedItems.length
                        ? `重试并安装所选 (${selectedPendingItems.length})`
                        : `重试失败项 (${failedItems.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={completing}
                    onClick={() =>
                      void completeAndEnterWorkspace('已进入工作台，失败项可稍后在组件中心重试')
                    }
                    className="w-full h-9 rounded-xl font-medium inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                    style={{
                      background: 'var(--pill-bg)',
                      border: '1px solid var(--glass-border)',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    {completing ? '正在进入工作台...' : '忽略失败，直接进入工作台'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={installing || completing || (catalogLoading && orderedPlugins.length === 0)}
                    onClick={handlePrimaryPluginAction}
                    className="w-full h-10 rounded-xl font-medium text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                    style={{ background: 'var(--brand-solid)' }}
                  >
                    {installing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>正在安装插件...</span>
                      </>
                    ) : completing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>正在进入工作台...</span>
                      </>
                    ) : selectedPendingItems.length > 0 ? (
                      <span>安装所选并进入工作台 ({selectedPendingItems.length})</span>
                    ) : (
                      <span>跳过并进入工作台</span>
                    )}
                  </button>

                  {!installing && (
                    <button
                      type="button"
                      disabled={completing}
                      onClick={() =>
                        void completeAndEnterWorkspace('已跳过，可随时在组件中心安装社区插件')
                      }
                      className="w-full py-1.5 text-center cursor-pointer disabled:opacity-50"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      跳过，稍后在组件中心安装
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
