import type React from 'react';
import { useOrbitHost } from './host';
import type {
  OrbitPlugin,
  PluginManifest,
  SettingsPanelProps,
  WidgetDetailProps,
  WidgetDetailSize,
  WidgetProps,
} from './types';

export interface LightWidgetContext {
  theme: 'dark' | 'light';
  cardless: boolean;
  managed: boolean;
  enableTilt: boolean;
  layoutEditing: boolean;
  readOnly: boolean;
  openDetail: (opts?: { title?: string; subtitle?: string; size?: WidgetDetailSize; payload?: unknown }) => void;
  closeDetail: () => void;
  openSettings: (tabId?: string) => void;
  toast: (msg: string, warn?: boolean) => void;
  copyText: (text: string, label?: string) => Promise<boolean>;
}

export interface LightWidgetProps extends WidgetProps {
  ctx: LightWidgetContext;
}

export interface LightWidgetDetailProps extends WidgetDetailProps {
  ctx: LightWidgetContext;
}

interface DefineLightPluginOptions {
  manifest: Omit<PluginManifest, 'tier' | 'source'> & {
    source?: 'official' | 'external';
  };
  render: React.ComponentType<LightWidgetProps>;
  renderDetail?: React.ComponentType<LightWidgetDetailProps>;
  settingsPanel?: React.ComponentType<SettingsPanelProps>;
}

/**
 * Defines a standardized Orbit Lightweight Component (轻量组件) bound to global style
 * management, Day/Night theme adaptation, cardless mode, and optional detail big card.
 */
export function defineLightPlugin(opts: DefineLightPluginOptions): OrbitPlugin {
  const source = opts.manifest.source || 'official';
  const fullManifest: PluginManifest = {
    ...opts.manifest,
    tier: 'community',
    source,
    style: {
      managed: true,
      supportsCardless: true,
      ...(opts.manifest.style || {}),
    },
  };

  const RenderComp = opts.render;
  const RenderDetailComp = opts.renderDetail;

  function useLightContext(props: WidgetProps): LightWidgetContext {
    const host = useOrbitHost();
    const styleSpec = props.manifest.style;
    const managed = styleSpec?.managed !== false;
    const defaultCardless = Boolean(styleSpec?.defaultCardless);
    const userPref = host.settings.cardlessItems?.[props.layoutKey];
    const cardless = userPref !== undefined ? Boolean(userPref) : defaultCardless;

    return {
      theme: host.resolvedTheme,
      cardless,
      managed,
      enableTilt: host.settings.enableTilt && host.settings.enableAnimations !== false,
      layoutEditing: host.layoutEditing && !host.isGuest,
      readOnly: host.isGuest,
      openDetail: (detailOpts) => {
        if (host.layoutEditing) return;
        host.openWidgetDetail({
          widgetKey: props.layoutKey,
          pluginId: props.manifest.id,
          widgetId: props.widget.id,
          title: detailOpts?.title,
          subtitle: detailOpts?.subtitle,
          size: detailOpts?.size,
          payload: detailOpts?.payload,
        });
      },
      closeDetail: host.closeWidgetDetail,
      openSettings: host.openSettings,
      toast: host.toast,
      copyText: host.copyText,
    };
  }

  function BoundLightWidget(props: WidgetProps) {
    const ctx = useLightContext(props);
    return <RenderComp {...props} ctx={ctx} />;
  }

  function BoundLightDetail(props: WidgetDetailProps) {
    const ctx = useLightContext(props);
    return RenderDetailComp ? <RenderDetailComp {...props} ctx={ctx} /> : null;
  }

  const primaryWidgetId = fullManifest.contributes.widgets?.[0]?.id || 'main';

  return {
    id: fullManifest.id,
    manifest: fullManifest,
    widgets: {
      [primaryWidgetId]: BoundLightWidget,
    },
    widgetDetails: RenderDetailComp
      ? {
          [primaryWidgetId]: BoundLightDetail,
        }
      : undefined,
    settingsPanel: opts.settingsPanel,
  };
}
