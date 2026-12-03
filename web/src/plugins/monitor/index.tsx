import { useOrbitHost } from '../../sdk/host';
import type { OrbitPlugin, WidgetProps } from '../../sdk/types';
import { MonitorDetailView } from './MonitorDetailView';
import { MonitorSettingsPanel } from './MonitorSettingsPanel';
import { MonitorWidget } from './MonitorWidget';

function MonitorPluginWidget({ layoutKey, manifest, widget }: WidgetProps) {
  const host = useOrbitHost();
  const cardless = host.isWidgetCardless(layoutKey, Boolean(manifest.style?.defaultCardless));
  return (
    <MonitorWidget
      metrics={host.metrics}
      config={host.settings.monitorConfig}
      cardless={cardless}
      enableTilt={host.settings.enableTilt && host.settings.enableAnimations !== false}
      layoutEditing={host.layoutEditing}
      onOpenDetail={() =>
        host.openWidgetDetail({
          widgetKey: layoutKey,
          pluginId: manifest.id,
          widgetId: widget.id,
          title: host.settings.monitorConfig.title?.trim() || widget.detail?.title || '宿主机实时遥测',
          subtitle: widget.detail?.subtitle,
          size: widget.detail?.size || 'lg',
        })
      }
    />
  );
}

export const monitorPlugin: OrbitPlugin = {
  id: 'orbit.monitor',
  manifest: {
    id: 'orbit.monitor',
    name: '节点监控',
    version: '1.0.0',
    description: '宿主机实时遥测',
    icon: 'cpu',
    tier: 'core',
    source: 'official',
    defaultEnabled: true,
    style: {
      managed: true,
      supportsCardless: true,
    },
    access: {
      minRole: 'user',
      guest: { mode: 'hidden' },
      sharing: {
        shareable: true,
        scopeKey: 'monitor',
        label: '监控',
        defaultShared: false,
        mode: 'readonly',
      },
    },
    contributes: {
      widgets: [
        {
          id: 'main',
          layoutKey: 'monitor',
          label: '监控',
          minW: 300,
          defaultW: 540,
          resizable: true,
          defaultVisible: true,
          detail: {
            enabled: true,
            title: '宿主机实时遥测',
            subtitle: 'CPU 曲线、内存/Swap、网络吞吐与磁盘挂载点详情',
            size: 'lg',
            trigger: 'both',
          },
        },
      ],
      settings: {
        tabId: 'monitor',
        label: '系统监控',
        icon: 'cpu',
        group: 'system',
        order: 10,
        searchKeywords: ['监控', 'cpu', '内存', '磁盘', '挂载点', '网速', 'ip'],
      },
    },
  },
  widgets: {
    main: MonitorPluginWidget,
  },
  widgetDetails: {
    main: MonitorDetailView,
  },
  settingsPanel: MonitorSettingsPanel,
};
