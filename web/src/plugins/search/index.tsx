import { useEffect, useState } from 'react';
import { useOrbitHost } from '../../sdk/host';
import type { OrbitPlugin } from '../../sdk/types';
import { SearchSettingsPanel } from './SearchSettingsPanel';
import { SearchWidget } from './SearchWidget';

function SearchPluginWidget({ layoutKey, manifest }: { layoutKey: string; manifest: OrbitPlugin['manifest'] }) {
  const host = useOrbitHost();
  const cardless = host.isWidgetCardless(layoutKey, Boolean(manifest.style?.defaultCardless));
  const engines = host.settings.engines;
  const fallbackId = engines[0]?.id || 'google';
  const rawDefaultId = host.settings.defaultEngineId || host.settings.activeEngineId || fallbackId;
  const defaultEngineId = engines.some((e) => e.id === rawDefaultId) ? rawDefaultId : fallbackId;

  const [sessionEngineId, setSessionEngineId] = useState<string>(defaultEngineId);

  useEffect(() => {
    setSessionEngineId(defaultEngineId);
  }, [defaultEngineId]);

  useEffect(() => {
    if (!engines.some((e) => e.id === sessionEngineId)) {
      setSessionEngineId(defaultEngineId);
    }
  }, [engines, sessionEngineId, defaultEngineId]);

  return (
    <SearchWidget
      engines={engines}
      activeEngineId={sessionEngineId}
      defaultEngineId={defaultEngineId}
      iconOnly={host.settings.searchIconOnly}
      cardless={cardless}
      guestMode={host.isGuest}
      onSelectEngine={setSessionEngineId}
      onOpenEngineManager={() => host.openSettings('search')}
      searchAcrossPlugins={host.searchAcrossPlugins}
      onElevatingChange={host.setSearchElevated}
      onToast={host.toast}
      inputRef={host.searchInputRef}
    />
  );
}

export const searchPlugin: OrbitPlugin = {
  id: 'orbit.search',
  manifest: {
    id: 'orbit.search',
    name: '统一搜索',
    version: '1.0.0',
    description: '多引擎切换与站内聚合检索',
    icon: 'search',
    tier: 'core',
    source: 'official',
    defaultEnabled: true,
    access: {
      minRole: 'public',
      guest: { mode: 'readonly' },
      allowPublic: true,
    },
    style: {
      managed: true,
      supportsCardless: true,
    },
    contributes: {
      widgets: [
        {
          id: 'main',
          layoutKey: 'search',
          label: '搜索',
          minW: 280,
          defaultW: 580,
          resizable: true,
          defaultVisible: true,
        },
      ],
      settings: {
        tabId: 'search',
        label: '搜索设置',
        icon: 'search',
        group: 'workspace',
        order: 30,
        searchKeywords: ['引擎', '默认', '默认搜索引擎', 'google', 'bing', '图标', '仅图标', '搜索栏'],
      },
    },
  },
  widgets: {
    main: SearchPluginWidget,
  },
  settingsPanel: SearchSettingsPanel,
};
