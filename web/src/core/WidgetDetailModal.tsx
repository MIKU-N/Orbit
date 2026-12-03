import { useEffect, useState } from 'react';
import { RefreshCw, Settings, X } from 'lucide-react';
import { useOrbitHost } from '../sdk/host';
import { CenteredModal, getPluginIcon } from '../sdk/primitives';
import type { ActiveWidgetDetail, ResolvedWidget, WidgetDetailSize } from '../sdk/types';
import { ExternalWidgetHost } from './ExternalWidgetHost';

const SIZE_CLASS_MAP: Record<WidgetDetailSize, string> = {
  sm: 'max-w-lg',
  md: 'max-w-2xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
};

export function WidgetDetailModal() {
  const host = useOrbitHost();
  const { activeWidgetDetail, closeWidgetDetail, resolvedWidgets } = host;

  const [cachedState, setCachedState] = useState<{
    detail: ActiveWidgetDetail;
    widget: ResolvedWidget;
  } | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const matchedWidget = activeWidgetDetail
    ? resolvedWidgets.find(
        (w) =>
          w.key === activeWidgetDetail.widgetKey ||
          (w.pluginId === activeWidgetDetail.pluginId && w.widget.id === activeWidgetDetail.widgetId),
      ) || null
    : null;

  useEffect(() => {
    if (activeWidgetDetail && matchedWidget) {
      setCachedState({ detail: activeWidgetDetail, widget: matchedWidget });
      setReloadNonce(0);
    }
  }, [activeWidgetDetail, matchedWidget]);

  const open = Boolean(activeWidgetDetail && matchedWidget);
  const activeDetail = open && activeWidgetDetail ? activeWidgetDetail : cachedState?.detail || null;
  const activeWidget = open && matchedWidget ? matchedWidget : cachedState?.widget || null;

  if (!activeDetail || !activeWidget) return null;

  const { manifest, widget, record, DetailComponent } = activeWidget;
  const detailSpec = widget.detail;
  const size: WidgetDetailSize = activeDetail.size || detailSpec?.size || 'lg';
  const sizeClass = SIZE_CLASS_MAP[size] || SIZE_CLASS_MAP.lg;
  const headerTitle = activeDetail.title || detailSpec?.title || widget.label || manifest.name;
  const headerSubtitle = activeDetail.subtitle || detailSpec?.subtitle || '';
  const isExternal = !DetailComponent && Boolean(manifest.external);
  const settingsTabId = manifest.contributes.settings?.tabId;
  const canOpenSettings = Boolean(host.authenticated && settingsTabId);

  return (
    <CenteredModal
      open={open}
      onClose={closeWidgetDetail}
      zIndexClass="z-50"
      panelClassName={`w-full ${sizeClass} max-h-[88vh] flex flex-col overflow-hidden text-xs`}
    >
      <div
        className="px-4 sm:px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
        style={{ borderColor: 'var(--glass-border)' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: 'var(--code-bg)', color: 'var(--brand)' }}
          >
            {getPluginIcon(manifest.icon || 'plug', 'w-4 h-4')}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-sm font-semibold truncate leading-snug">{headerTitle}</h3>
              {manifest.version && manifest.tier !== 'core' && (
                <span className="kbd-chip font-mono text-[10px] shrink-0">
                  v{manifest.version.replace(/^[vV]/, '')}
                </span>
              )}
            </div>
            {headerSubtitle && (
              <div className="text-[11px] truncate leading-snug" style={{ color: 'var(--ink-muted)' }}>
                {headerSubtitle}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isExternal && (
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="h-7 px-2 rounded-lg inline-flex items-center justify-center gap-1 orbit-hover cursor-pointer"
              style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
              title="重新加载详情视图"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">刷新</span>
            </button>
          )}
          {canOpenSettings && settingsTabId && (
            <button
              type="button"
              onClick={() => {
                closeWidgetDetail();
                host.openSettings(settingsTabId);
              }}
              className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center gap-1 orbit-hover cursor-pointer"
              style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
              title="打开组件设置"
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">设置</span>
            </button>
          )}
          <button
            type="button"
            onClick={closeWidgetDetail}
            className="p-1.5 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer"
            title="关闭"
            aria-label="关闭详情弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">
        {DetailComponent ? (
          <DetailComponent
            widget={widget}
            manifest={manifest}
            record={record}
            layoutKey={activeWidget.key}
            payload={activeDetail.payload}
            onClose={closeWidgetDetail}
          />
        ) : isExternal ? (
          <ExternalWidgetHost
            manifest={manifest}
            record={record}
            widget={widget}
            widgetKey={activeWidget.key}
            title={headerTitle}
            compact
            viewMode="detail"
            detailPayload={activeDetail.payload}
            reloadNonce={reloadNonce}
            onCloseDetail={closeWidgetDetail}
          />
        ) : (
          <div
            className="py-10 px-4 rounded-2xl text-center"
            style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
          >
            该组件暂未提供详情视图内容
          </div>
        )}
      </div>
    </CenteredModal>
  );
}
