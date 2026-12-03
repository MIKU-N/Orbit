import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronRight,
  Compass,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileUp,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  Loader2,
  Moon,
  Palette,
  PanelBottom,
  Pencil,
  Plug,
  Plus,
  RotateCcw,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Store,
  Sun,
  SunMoon,
  Trash2,
  Type as TypeIcon,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import {
  CDN_PRESETS,
  DEFAULT_RESOURCE_CDN,
  isBlockedUnsafeCdn,
  normalizeCdnUrl,
  resolveCdnBase,
} from '../lib/cdn';
import { BUILTIN_FONTS } from '../lib/fonts';
import { runThemeTransition } from '../lib/themeTransition';
import { PRESET_WALLPAPERS } from '../lib/wallpapers';
import { useOrbitHost } from '../sdk/host';
import {
  AppIcon,
  CenteredModal,
  IconPicker,
  OrbitSelect,
  RangeField,
  getPluginIcon,
} from '../sdk/primitives';
import type { ResolvedSettingsTab } from '../sdk/types';
import type {
  CustomFontItem,
  FooterLink,
  ResourceCdnConfig,
  ResourceCdnMode,
  ShareScopes,
  ThemeMode,
  User,
  UserSettings,
} from '../types';
import { AvatarEditorModal } from './AvatarEditorModal';
import { ExternalWidgetHost } from './ExternalWidgetHost';
import { FileManagerPanel } from './FileManagerPanel';
import { PluginCenterPanel } from './PluginCenterPanel';
import { UserAvatar } from './UserAvatar';

interface SettingsNavChild {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
  order?: number;
  pluginTab?: ResolvedSettingsTab;
  pluginSubId?: string;
}

interface SettingsNavGroup {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
  children?: SettingsNavChild[];
  pluginTab?: ResolvedSettingsTab;
}

interface SearchableSettingItem {
  id: string;
  tab: string;
  sectionId: string;
  title: string;
  desc: string;
  keywords: string;
}

const STATIC_SEARCH_ITEMS: SearchableSettingItem[] = [
  { id: 's-site-brand', tab: 'appearance.brand', sectionId: 'sec-site-brand', title: '网站名称与 Logo', desc: '自定义站点名称、浏览器标题、Logo 与 Favicon 图标', keywords: '网站 站点 名称 标题 logo 图标 favicon 品牌 顶部栏 site title brand' },
  { id: 's-theme', tab: 'appearance.theme', sectionId: 'sec-glass', title: '日夜模式、玻璃质感与全局动画', desc: '夜间、白天、跟随系统、模糊、透明度、圆角、全局动画开关', keywords: '夜间 白天 暗色 浅色 主题 玻璃 模糊 透明 圆角 动画 动效 radius blur animation' },
  { id: 's-wallpaper', tab: 'appearance.wallpaper', sectionId: 'sec-wallpaper', title: '背景壁纸', desc: '本地预设、本地壁纸库、Bing 每日与外链', keywords: '壁纸 背景 bing 本地 轮换 外链' },
  { id: 's-font', tab: 'appearance.font', sectionId: 'sec-font', title: '全局字体', desc: '系统原生字体、内置字体与本地/外链导入', keywords: '字体 font 系统 思源黑体 ubuntu mono oppo sans mi sans woff2 ttf' },
  { id: 's-cdn', tab: 'appearance.font', sectionId: 'sec-cdn', title: '资源加载与外部 CDN', desc: '默认纯本地加载，可选 jsDelivr / 国内镜像 / 自定义 CDN', keywords: 'cdn 本地 资源 镜像 jsdelivr fastly zstatic jsdmirror 离线 加速' },
  { id: 's-layout-vis', tab: 'layout.widgets', sectionId: 'sec-layout-vis', title: '组件显示与无卡片模式', desc: '显示开关、无卡片样式与自由排版', keywords: '布局 拖拽 无卡片 透明 时钟 秒数 重置 桌面 组件' },
  { id: 's-footer', tab: 'layout.footer', sectionId: 'sec-footer', title: '页脚设置', desc: '页脚文案与带图标的多列链接', keywords: '页脚 底部 footer 链接 图标 胶囊' },
  { id: 's-search-icon', tab: 'search', sectionId: 'sec-search-bar', title: '搜索栏显示', desc: '仅显示搜索引擎图标', keywords: '搜索引擎 仅图标 搜索栏' },
  { id: 's-search-eng', tab: 'search', sectionId: 'sec-search-eng', title: '搜索引擎与默认引擎', desc: '设置默认搜索引擎、新增/编辑引擎与图标', keywords: '引擎 默认 默认搜索引擎 设为默认 google bing github bilibili 快捷键 图标' },
  { id: 's-bm-view', tab: 'bookmarks', sectionId: 'sec-bm-view', title: '书签样式与分组', desc: '卡片/图标视图与分组管理', keywords: '书签 分组 卡片 图标 视图' },
  { id: 's-bm-list', tab: 'bookmarks', sectionId: 'sec-bm-list', title: '书签列表', desc: '新增、编辑、移动与批量删除', keywords: '书签 列表 编辑 删除 批量' },
  { id: 's-bm-import', tab: 'bookmarks', sectionId: 'sec-bm-import', title: '导入书签', desc: '浏览器 HTML 与 Sun-Panel JSON', keywords: '导入 浏览器 html sun-panel json' },
  { id: 's-plugins-builtin', tab: 'plugins.installed', sectionId: 'sec-plugins-builtin', title: 'Core 核心插件', desc: '导航、搜索、监控、剪贴板、快传（不可卸载）', keywords: 'core 核心 组件 插件 权限 样式 启用 禁用' },
  { id: 's-plugins-ext', tab: 'plugins.installed', sectionId: 'sec-plugins-external', title: 'Community 社区插件', desc: '通过插件市场或 .zip / JSON 安装的社区扩展管理与卸载', keywords: 'community 社区 外部 插件 扩展 zip manifest proxy kv 时钟 天气 一言 卸载' },
  { id: 's-plugins-market', tab: 'plugins.market', sectionId: 'sec-plugins-market', title: '插件市场（GitHub 仓库源）', desc: '在线浏览、SHA-256 校验安装与更新社区插件，支持更新日志与自定义 GitHub 仓库源', keywords: 'market marketplace 插件市场 商店 github 仓库 源 registry 镜像 加速 更新 日志 changelog 安装 智慧房东' },
  { id: 's-mon-live', tab: 'monitor', sectionId: 'sec-mon-live', title: '宿主机实时遥测', desc: 'CPU、负载、内存、速率、节点地址与磁盘挂载点', keywords: '宿主机 遥测 详情 状态 流量 磁盘' },
  { id: 's-mon-hdr', tab: 'monitor', sectionId: 'sec-mon-hdr', title: '节点监控卡片', desc: '标题、挂载点、网速与折线图', keywords: '监控 磁盘 挂载点 网速 ip' },
  { id: 's-mon-met', tab: 'monitor', sectionId: 'sec-mon-met', title: '监控指标', desc: '指标勾选、排序与刷新间隔', keywords: 'cpu 内存 swap 负载 温度 指标' },
  { id: 's-files', tab: 'files', sectionId: 'sec-files', title: '文件管理', desc: '管理快传、壁纸、图标、字体与截图文件', keywords: '文件 管理 上传 预览 重命名 删除 存储 壁纸 图标 字体' },
  { id: 's-avatar', tab: 'account.self', sectionId: 'sec-account-self', title: '头像与密码', desc: '上传裁剪头像与修改密码', keywords: '头像 avatar 密码 安全 个人' },
  { id: 's-token', tab: 'account.self', sectionId: 'sec-account-token', title: 'API Token', desc: '查看、复制与重置接口令牌', keywords: 'token api 令牌' },
  { id: 's-guest', tab: 'account.members', sectionId: 'sec-account-guest', title: '游客模式', desc: '允许未登录游客访问公开组件', keywords: '游客 访客 guest' },
  { id: 's-subuser', tab: 'account.members', sectionId: 'sec-account-users', title: '子账号管理', desc: '创建子账号与数据共享范围', keywords: '子账号 成员 共享 权限' },
  { id: 's-about', tab: 'about', sectionId: 'sec-about', title: '关于 Orbit', desc: '版本信息、项目特性与仓库地址', keywords: '关于 about github 开源 版本 version' },
];

const BASE_EMPTY_SHARES: ShareScopes = {
  bookmarks: false,
  clips: false,
  files: false,
  monitor: false,
  appearance: false,
};

const ROLE_OPTIONS = [
  { value: 'user', label: '子账号' },
  { value: 'admin', label: '管理员' },
];

export function SettingsModal() {
  const host = useOrbitHost();
  const {
    settingsOpen: open,
    settingsInitialTab,
    user,
    canViewMonitor,
    settings,
    bingItems,
    resolvedSettingsTabs,
    resolvedWidgets,
    sharingScopes,
    setActiveSettingsTab,
    closeSettings: onClose,
    updateSettings: onUpdateSettings,
    isWidgetCardless,
    toggleWidgetCardless,
    startLayoutEdit: onStartLayoutEdit,
    resetLayout: onResetLayout,
    onNextBing,
    onNextLocalWallpaper,
    onUploadWallpaper,
    onDeleteLocalWallpaper,
    copyText,
    rotateToken: onRotateToken,
    uploadAvatar,
    deleteAvatar,
    toast: onToast,
  } = host;

  const [tab, setTab] = useState<string>('appearance.theme');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    appearance: true,
  });
  const [settingQuery, setSettingQuery] = useState('');
  const [highlightSection, setHighlightSection] = useState<string | null>(null);
  const contentScrollRef = useRef<HTMLDivElement>(null);

  const [customWpUrl, setCustomWpUrl] = useState(settings.wallpaperCustom || '');
  const [customCdnUrl, setCustomCdnUrl] = useState(settings.resourceCdn?.customUrl || '');
  const [siteLogoUrlDraft, setSiteLogoUrlDraft] = useState(settings.siteConfig?.logo || '');
  const [uploadingSiteLogo, setUploadingSiteLogo] = useState(false);
  const [siteLogoPreviewErr, setSiteLogoPreviewErr] = useState(false);
  const siteLogoInputRef = useRef<HTMLInputElement>(null);
  const [uploadingFont, setUploadingFont] = useState(false);
  const [extFontName, setExtFontName] = useState('');
  const [extFontUrl, setExtFontUrl] = useState('');

  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [editingLinkIdx, setEditingLinkIdx] = useState<number | null>(null);
  const [linkDraft, setLinkDraft] = useState<FooterLink>({ label: '', url: '', icon: '' });

  const [showToken, setShowToken] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newPass2, setNewPass2] = useState('');
  const [changingPass, setChangingPass] = useState(false);
  const [usersList, setUsersList] = useState<User[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [createUsername, setCreateUsername] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createRole, setCreateRole] = useState<'user' | 'admin'>('user');
  const [createShares, setCreateShares] = useState<ShareScopes>(BASE_EMPTY_SHARES);
  const [creatingUser, setCreatingUser] = useState(false);
  const [avatarDraftFile, setAvatarDraftFile] = useState<File | null>(null);
  const [avatarEditorOpen, setAvatarEditorOpen] = useState(false);
  const [removingAvatar, setRemovingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const visiblePluginTabs = useMemo(
    () => resolvedSettingsTabs.filter((st) => !(st.tabId === 'monitor' && !canViewMonitor)),
    [canViewMonitor, resolvedSettingsTabs],
  );

  const pluginUpdateBadge = host.isAdmin && host.marketUpdateCount > 0 ? host.marketUpdateCount : 0;

  const NAV_GROUPS = useMemo<SettingsNavGroup[]>(() => {
    const isAdminUser = user?.role === 'admin';
    const appearanceChildren: SettingsNavChild[] = [
      ...(isAdminUser
        ? [{ id: 'appearance.brand', label: '站点品牌', icon: <Globe className="w-3.5 h-3.5" />, order: 10 }]
        : []),
      { id: 'appearance.theme', label: '主题质感', icon: <SunMoon className="w-3.5 h-3.5" />, order: 20 },
      { id: 'appearance.wallpaper', label: '背景壁纸', icon: <ImageIcon className="w-3.5 h-3.5" />, order: 30 },
      { id: 'appearance.font', label: '字体与资源', icon: <TypeIcon className="w-3.5 h-3.5" />, order: 40 },
    ];

    const workspaceChildren: SettingsNavChild[] = [
      { id: 'layout.widgets', label: '桌面组件', icon: <SlidersHorizontal className="w-3.5 h-3.5" />, order: 10 },
      { id: 'layout.footer', label: '页脚设置', icon: <PanelBottom className="w-3.5 h-3.5" />, order: 20 },
    ];

    const pluginsChildren: SettingsNavChild[] = [
      { id: 'plugins.installed', label: '已安装组件', icon: <Plug className="w-3.5 h-3.5" />, order: 10 },
      {
        id: 'plugins.market',
        label: '插件市场',
        icon: <Store className="w-3.5 h-3.5" />,
        badge: pluginUpdateBadge,
        order: 20,
      },
    ];

    const systemChildren: SettingsNavChild[] = [
      { id: 'files', label: '文件管理', icon: <FolderOpen className="w-3.5 h-3.5" />, order: 20 },
      { id: 'account.self', label: '个人与令牌', icon: <UserCog className="w-3.5 h-3.5" />, order: 30 },
      ...(isAdminUser
        ? [{ id: 'account.members', label: '访客与成员', icon: <Users className="w-3.5 h-3.5" />, order: 40 }]
        : []),
    ];

    const builtinBuckets: Record<string, SettingsNavChild[]> = {
      appearance: appearanceChildren,
      workspace: workspaceChildren,
      plugins: pluginsChildren,
      system: systemChildren,
    };

    const customGroupsMap = new Map<string, SettingsNavGroup>();
    const pluginOwnedGroups: SettingsNavGroup[] = [];

    for (const st of visiblePluginTabs) {
      if (st.children && st.children.length > 0) {
        pluginOwnedGroups.push({
          id: st.tabId,
          label: st.label,
          icon: getPluginIcon(st.icon, 'w-4 h-4'),
          pluginTab: st,
          children: st.children.map((sub, idx) => ({
            id: `${st.tabId}:${sub.id}`,
            label: sub.label,
            icon: getPluginIcon(sub.icon || st.icon, 'w-3.5 h-3.5'),
            order: idx * 10,
            pluginTab: st,
            pluginSubId: sub.id,
          })),
        });
        continue;
      }

      const childItem: SettingsNavChild = {
        id: st.tabId,
        label: st.label,
        icon: getPluginIcon(st.icon, 'w-3.5 h-3.5'),
        order: st.order ?? 100,
        pluginTab: st,
      };

      const targetGroup = st.group?.trim() || 'plugins';
      if (builtinBuckets[targetGroup]) {
        builtinBuckets[targetGroup].push(childItem);
      } else {
        let custom = customGroupsMap.get(targetGroup);
        if (!custom) {
          custom = {
            id: targetGroup,
            label: st.groupLabel || st.label,
            icon: getPluginIcon(st.groupIcon || st.icon, 'w-4 h-4'),
            children: [],
          };
          customGroupsMap.set(targetGroup, custom);
        }
        custom.children!.push(childItem);
      }
    }

    const sortChildren = (list: SettingsNavChild[]) =>
      list
        .map((item, idx) => ({ item, idx }))
        .sort((a, b) => {
          const diff = (a.item.order ?? 100) - (b.item.order ?? 100);
          return diff !== 0 ? diff : a.idx - b.idx;
        })
        .map((x) => x.item);

    const groups: SettingsNavGroup[] = [
      {
        id: 'appearance',
        label: '外观定制',
        icon: <Palette className="w-4 h-4" />,
        children: sortChildren(appearanceChildren),
      },
      {
        id: 'workspace',
        label: '工作台',
        icon: <LayoutGrid className="w-4 h-4" />,
        children: sortChildren(workspaceChildren),
      },
      {
        id: 'plugins',
        label: '插件扩展',
        icon: <Plug className="w-4 h-4" />,
        badge: pluginUpdateBadge,
        children: sortChildren(pluginsChildren),
      },
      ...pluginOwnedGroups,
      ...Array.from(customGroupsMap.values()).map((g) => ({
        ...g,
        children: g.children ? sortChildren(g.children) : undefined,
      })),
      {
        id: 'system',
        label: '系统管理',
        icon: <Shield className="w-4 h-4" />,
        children: sortChildren(systemChildren),
      },
      {
        id: 'about',
        label: '关于',
        icon: <Info className="w-4 h-4" />,
      },
    ];

    return groups;
  }, [pluginUpdateBadge, user?.role, visiblePluginTabs]);

  const navLookup = useMemo(() => {
    const byLeafId = new Map<
      string,
      {
        group: SettingsNavGroup;
        child?: SettingsNavChild;
        breadcrumb: string;
      }
    >();
    let firstLeaf = 'appearance.theme';
    let foundFirst = false;

    for (const group of NAV_GROUPS) {
      if (group.children && group.children.length > 0) {
        for (const child of group.children) {
          if (!foundFirst) {
            firstLeaf = child.id;
            foundFirst = true;
          }
          byLeafId.set(child.id, {
            group,
            child,
            breadcrumb: `${group.label} / ${child.label}`,
          });
        }
      } else {
        if (!foundFirst) {
          firstLeaf = group.id;
          foundFirst = true;
        }
        byLeafId.set(group.id, {
          group,
          breadcrumb: group.label,
        });
      }
    }
    return { byLeafId, firstLeaf };
  }, [NAV_GROUPS]);

  const resolveTabId = useCallback(
    (raw?: string | null): string => {
      const candidate = (raw || '').trim();
      if (candidate && navLookup.byLeafId.has(candidate)) return candidate;
      if (candidate === 'appearance') {
        return user?.role === 'admin' && navLookup.byLeafId.has('appearance.brand')
          ? 'appearance.brand'
          : 'appearance.theme';
      }
      if (candidate === 'layout') return 'layout.widgets';
      if (candidate === 'plugins') return 'plugins.installed';
      if (candidate === 'account') return 'account.self';
      const grp = NAV_GROUPS.find((g) => g.id === candidate);
      if (grp?.children?.length) return grp.children[0].id;
      return navLookup.firstLeaf;
    },
    [NAV_GROUPS, navLookup.byLeafId, navLookup.firstLeaf, user?.role],
  );

  const selectTab = useCallback(
    (nextRaw: string, opts?: { preserveScroll?: boolean }) => {
      const resolved = resolveTabId(nextRaw);
      setTab(resolved);
      setActiveSettingsTab(resolved);
      const entry = navLookup.byLeafId.get(resolved);
      if (entry?.child) {
        setExpandedGroups((prev) => (prev[entry.group.id] ? prev : { ...prev, [entry.group.id]: true }));
      }
      if (!opts?.preserveScroll) {
        contentScrollRef.current?.scrollTo({ top: 0 });
      }
    },
    [navLookup.byLeafId, resolveTabId, setActiveSettingsTab],
  );

  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      const initial = resolveTabId(settingsInitialTab || 'appearance');
      setTab(initial);
      setActiveSettingsTab(initial);
      const entry = navLookup.byLeafId.get(initial);
      if (entry?.child) {
        setExpandedGroups({ [entry.group.id]: true });
      }
      setSettingQuery('');
      setConfirmRotate(false);
      setCustomWpUrl(settings.wallpaperCustom || '');
      setCustomCdnUrl(settings.resourceCdn?.customUrl || '');
      setSiteLogoUrlDraft(settings.siteConfig?.logo || '');
      setSiteLogoPreviewErr(false);
      setLinkModalOpen(false);
      setEditingLinkIdx(null);
    }
  }, [
    navLookup.byLeafId,
    open,
    resolveTabId,
    setActiveSettingsTab,
    settings.resourceCdn?.customUrl,
    settings.siteConfig?.logo,
    settings.wallpaperCustom,
    settingsInitialTab,
  ]);

  useEffect(() => {
    if (!open) return;
    if (!navLookup.byLeafId.has(tab)) {
      const fallback = resolveTabId('appearance');
      setTab(fallback);
      setActiveSettingsTab(fallback);
    }
  }, [navLookup.byLeafId, open, resolveTabId, setActiveSettingsTab, tab]);

  useEffect(() => {
    if (!open || tab !== 'account.members' || user?.role !== 'admin') return;
    setLoadingUsers(true);
    void api
      .listUsers()
      .then((res) => setUsersList(res.users))
      .catch((e) => onToast((e as Error).message || '加载账号列表失败', true))
      .finally(() => setLoadingUsers(false));
  }, [open, tab, user?.role, onToast]);

  const activeSearchItems = useMemo(() => {
    const filtered = STATIC_SEARCH_ITEMS.filter(
      (item) =>
        navLookup.byLeafId.has(item.tab) &&
        !(item.id === 's-site-brand' && user?.role !== 'admin') &&
        !((item.id === 's-guest' || item.id === 's-subuser') && user?.role !== 'admin'),
    );
    const staticTabs = new Set(STATIC_SEARCH_ITEMS.map((i) => i.tab));
    for (const st of visiblePluginTabs) {
      if (st.children && st.children.length > 0) {
        for (const sub of st.children) {
          const leafId = `${st.tabId}:${sub.id}`;
          if (!staticTabs.has(leafId) && navLookup.byLeafId.has(leafId)) {
            filtered.push({
              id: `ext-sub-${leafId}`,
              tab: leafId,
              sectionId: sub.sectionId || '',
              title: `${st.label} · ${sub.label}`,
              desc: st.manifest.description || st.pluginId,
              keywords: [st.label, sub.label, st.pluginId, ...st.searchKeywords, ...(sub.searchKeywords || [])].join(' '),
            });
          }
        }
      } else if (!staticTabs.has(st.tabId) && navLookup.byLeafId.has(st.tabId)) {
        filtered.push({
          id: `ext-tab-${st.tabId}`,
          tab: st.tabId,
          sectionId: '',
          title: st.label,
          desc: st.manifest.description || st.pluginId,
          keywords: [st.label, st.pluginId, ...st.searchKeywords].join(' '),
        });
      }
    }
    return filtered;
  }, [navLookup.byLeafId, user?.role, visiblePluginTabs]);

  const searchHits = useMemo(() => {
    const q = settingQuery.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    return activeSearchItems
      .filter((item) => {
        const hay = `${item.title} ${item.desc} ${item.keywords}`.toLowerCase();
        return tokens.every((tok) => hay.includes(tok));
      })
      .slice(0, 8);
  }, [activeSearchItems, settingQuery]);

  if (!user) return null;

  const fc = settings.footer;
  const sc = settings.siteConfig || { name: '', logo: '', showInTopBar: false };
  const fontCfg = settings.fontConfig || { activeId: 'system', customFonts: [] };
  const resourceCdn: ResourceCdnConfig = settings.resourceCdn || DEFAULT_RESOURCE_CDN;
  const activeCdnBase = resolveCdnBase(resourceCdn);
  const localWps = settings.localWallpapers || [];
  const activeThemeMode: ThemeMode = settings.themeMode || settings.glassTheme || 'dark';

  const inputStyle: React.CSSProperties = {
    background: 'var(--input-bg)',
    border: '1px solid var(--glass-border)',
    color: 'var(--ink)',
  };

  const jumpToSearchResult = (item: SearchableSettingItem) => {
    selectTab(item.tab, { preserveScroll: Boolean(item.sectionId) });
    setSettingQuery('');
    if (!item.sectionId) return;
    window.setTimeout(() => {
      const container = contentScrollRef.current;
      const target = container?.querySelector<HTMLElement>(`[data-section="${item.sectionId}"]`);
      if (target) {
        target.scrollIntoView({
          behavior: settings.enableAnimations === false ? 'auto' : 'smooth',
          block: 'start',
        });
        setHighlightSection(item.sectionId);
        window.setTimeout(() => setHighlightSection(null), 1600);
      }
    }, 60);
  };

  const sectionHighlightStyle = (sectionId: string): React.CSSProperties =>
    highlightSection === sectionId
      ? {
          boxShadow: '0 0 0 2px var(--brand)',
          borderRadius: 'var(--radius-lg)',
          padding: '8px',
          transition: 'all 220ms ease',
        }
      : { transition: 'all 220ms ease' };

  const setThemeMode = (mode: ThemeMode, ev?: React.MouseEvent<HTMLElement>) => {
    const patch: Partial<UserSettings> = { themeMode: mode };
    if (mode === 'dark' || mode === 'light') {
      patch.glassTheme = mode;
    }
    const nextResolved: 'dark' | 'light' =
      mode === 'auto'
        ? window.matchMedia?.('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
        : mode;
    if (nextResolved !== host.resolvedTheme) {
      runThemeTransition(() => onUpdateSettings(patch), ev, nextResolved);
    } else {
      onUpdateSettings(patch);
    }
  };

  const updateFooter = (patch: Partial<UserSettings['footer']>) => {
    onUpdateSettings({ footer: { ...fc, ...patch } });
  };

  const updateSiteConfig = (patch: Partial<NonNullable<UserSettings['siteConfig']>>) => {
    onUpdateSettings({ siteConfig: { ...sc, ...patch } });
  };

  const handleUploadSiteLogo = async (file: File) => {
    setUploadingSiteLogo(true);
    try {
      const res = await api.uploadIcon(file);
      setSiteLogoUrlDraft(res.url);
      setSiteLogoPreviewErr(false);
      updateSiteConfig({ logo: res.url });
      onToast('已上传并应用站点 Logo');
    } catch (e) {
      onToast((e as Error).message || '上传站点 Logo 失败', true);
    } finally {
      setUploadingSiteLogo(false);
    }
  };

  const handleApplySiteLogoUrl = () => {
    const raw = siteLogoUrlDraft.trim();
    if (!raw) {
      setSiteLogoPreviewErr(false);
      updateSiteConfig({ logo: '' });
      onToast('已恢复默认站点 Logo');
      return;
    }
    if (
      !raw.startsWith('http://') &&
      !raw.startsWith('https://') &&
      !(raw.startsWith('/') && !raw.startsWith('//'))
    ) {
      onToast('请输入有效的 http(s):// 或站内 / 开头图片地址', true);
      return;
    }
    setSiteLogoPreviewErr(false);
    updateSiteConfig({ logo: raw });
    onToast('已更新站点 Logo');
  };

  const openAddFooterLinkModal = () => {
    setEditingLinkIdx(null);
    setLinkDraft({ label: '', url: '', icon: '' });
    setLinkModalOpen(true);
  };

  const openEditFooterLinkModal = (idx: number, lk: FooterLink) => {
    setEditingLinkIdx(idx);
    setLinkDraft({
      label: lk.label,
      url: lk.url,
      icon: lk.icon || '',
    });
    setLinkModalOpen(true);
  };

  const handleSaveFooterLinkModal = () => {
    const label = linkDraft.label.trim();
    const url = linkDraft.url.trim();
    if (!label) {
      onToast('请填写链接名称', true);
      return;
    }
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
      onToast('请填写有效的 http/https 链接地址', true);
      return;
    }
    const item: FooterLink = { label, url, icon: linkDraft.icon?.trim() || undefined };
    if (editingLinkIdx !== null) {
      const next = fc.links.map((lk, i) => (i === editingLinkIdx ? item : lk));
      updateFooter({ links: next });
      onToast('已更新页脚链接');
    } else {
      updateFooter({ links: [...fc.links, item] });
      onToast('已添加页脚链接');
    }
    setLinkModalOpen(false);
    setEditingLinkIdx(null);
  };

  const handleApplyCustomWallpaper = () => {
    const url = customWpUrl.trim();
    if (!url) {
      onToast('请输入壁纸图片 URL', true);
      return;
    }
    if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('/')) {
      onToast('请输入有效的图片地址', true);
      return;
    }
    onUpdateSettings({
      wallpaperMode: 'custom',
      wallpaperCustom: url,
      bingAuto: false,
      localWallpaperRotate: false,
    });
    onToast('已应用外链壁纸');
  };

  const handleUploadFont = async (file: File) => {
    setUploadingFont(true);
    try {
      const res = await api.uploadFont(file);
      const id = `cf_${Date.now()}`;
      const family = `OrbitFont_${Date.now()}`;
      const item: CustomFontItem = {
        id,
        name: res.name || file.name,
        url: res.url,
        family,
        kind: 'file',
        format: res.format,
      };
      onUpdateSettings({
        fontConfig: {
          activeId: id,
          customFonts: [...fontCfg.customFonts, item],
        },
      });
      onToast(`已应用字体：${item.name}`);
    } catch (e) {
      onToast((e as Error).message || '字体上传失败', true);
    } finally {
      setUploadingFont(false);
    }
  };

  const handleAddExternalFont = () => {
    const url = extFontUrl.trim();
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
      onToast('请输入有效的 http/https 字体链接', true);
      return;
    }
    if (isBlockedUnsafeCdn(url)) {
      onToast('安全拦截：BootCDN 与 Staticfile CDN 存在投毒风险，请更换其他安全源', true);
      return;
    }
    const lower = url.toLowerCase();
    const isFile =
      lower.endsWith('.woff2') ||
      lower.endsWith('.woff') ||
      lower.endsWith('.ttf') ||
      lower.endsWith('.otf');
    const kind: 'css' | 'file' = isFile ? 'file' : 'css';
    const format = lower.endsWith('.woff2')
      ? 'woff2'
      : lower.endsWith('.woff')
        ? 'woff'
        : lower.endsWith('.ttf')
          ? 'truetype'
          : lower.endsWith('.otf')
            ? 'opentype'
            : undefined;

    let guessedName = extFontName.trim();
    if (!guessedName) {
      const m = url.match(/family=([^:&]+)/);
      guessedName = m ? decodeURIComponent(m[1]).replace(/\+/g, ' ') : '外链字体';
    }
    const id = `ef_${Date.now()}`;
    const item: CustomFontItem = {
      id,
      name: guessedName,
      url,
      family: kind === 'css' ? guessedName : `OrbitExt_${Date.now()}`,
      kind,
      format,
    };
    onUpdateSettings({
      fontConfig: {
        activeId: id,
        customFonts: [...fontCfg.customFonts, item],
      },
    });
    setExtFontName('');
    setExtFontUrl('');
    onToast(`已应用外链字体：${item.name}`);
  };

  const handleDeleteCustomFont = async (font: CustomFontItem) => {
    try {
      if (font.url.startsWith('/api/fonts/custom/')) {
        const fileName = font.url.split('/').pop() || '';
        if (fileName) await api.deleteFont(fileName);
      }
      const remaining = fontCfg.customFonts.filter((f) => f.id !== font.id);
      onUpdateSettings({
        fontConfig: {
          activeId: fontCfg.activeId === font.id ? 'system' : fontCfg.activeId,
          customFonts: remaining,
        },
      });
      onToast(`已删除字体 ${font.name}`);
    } catch (e) {
      onToast((e as Error).message || '删除字体失败', true);
    }
  };

  const handleChangePassword = async () => {
    if (!oldPass || newPass.length < 6) {
      onToast('请输入当前密码，且新密码不少于 6 位', true);
      return;
    }
    if (newPass !== newPass2) {
      onToast('两次输入的新密码不一致', true);
      return;
    }
    setChangingPass(true);
    try {
      await api.changePassword(oldPass, newPass);
      setOldPass('');
      setNewPass('');
      setNewPass2('');
      onToast('密码已更新');
    } catch (e) {
      onToast((e as Error).message || '修改密码失败', true);
    } finally {
      setChangingPass(false);
    }
  };

  const handleCreateUser = async () => {
    if (createUsername.trim().length < 2 || createPassword.length < 6) {
      onToast('用户名至少 2 位，密码至少 6 位', true);
      return;
    }
    setCreatingUser(true);
    try {
      const res = await api.createUser(
        createUsername.trim(),
        createPassword,
        createRole,
        createRole === 'admin' ? undefined : createShares,
      );
      setUsersList((prev) => [...prev, res.user]);
      setCreateUsername('');
      setCreatePassword('');
      setCreateShares(BASE_EMPTY_SHARES);
      onToast(`已创建账号 ${res.user.username}`);
    } catch (e) {
      onToast((e as Error).message || '创建账号失败', true);
    } finally {
      setCreatingUser(false);
    }
  };

  const handleToggleUserShare = async (target: User, key: string) => {
    const prev = target.share_scopes || BASE_EMPTY_SHARES;
    const next: ShareScopes = { ...BASE_EMPTY_SHARES, ...prev, [key]: !prev[key] };
    setUsersList((list) =>
      list.map((u) => (u.id === target.id ? { ...u, share_scopes: next } : u)),
    );
    try {
      await api.updateUserShares(target.id, next);
      onToast(`已更新 ${target.username} 共享范围`);
    } catch (e) {
      setUsersList((list) =>
        list.map((u) => (u.id === target.id ? { ...u, share_scopes: prev } : u)),
      );
      onToast((e as Error).message || '更新权限失败', true);
    }
  };

  const handleDeleteUser = async (target: User) => {
    try {
      await api.deleteUser(target.id);
      setUsersList((prev) => prev.filter((u) => u.id !== target.id));
      onToast(`已删除账号 ${target.username}`);
    } catch (e) {
      onToast((e as Error).message || '删除账号失败', true);
    }
  };

  const handleSelectCdnMode = (mode: ResourceCdnMode) => {
    if (mode === 'custom') {
      const candidate = customCdnUrl.trim();
      if (candidate && isBlockedUnsafeCdn(candidate)) {
        onToast('安全拦截：禁止引用 BootCDN 或 Staticfile CDN（已被恶意接管并投毒）', true);
        return;
      }
      onUpdateSettings({
        resourceCdn: {
          mode: 'custom',
          customUrl: normalizeCdnUrl(candidate),
        },
      });
      return;
    }
    onUpdateSettings({
      resourceCdn: {
        ...resourceCdn,
        mode,
      },
    });
    const preset = CDN_PRESETS.find((p) => p.id === mode);
    onToast(mode === 'local' ? '已切换为纯本地加载模式' : `已切换外部资源 CDN：${preset?.name || mode}`);
  };

  const handleApplyCustomCdn = () => {
    const raw = customCdnUrl.trim();
    if (!raw) {
      onToast('请输入 CDN 基址（例如 https://cdn.jsdelivr.net/npm）', true);
      return;
    }
    if (isBlockedUnsafeCdn(raw)) {
      onToast('安全拦截：BootCDN 与 Staticfile CDN 存在投毒风险，禁止使用', true);
      return;
    }
    const normalized = normalizeCdnUrl(raw);
    if (!normalized) {
      onToast('请输入有效的 http:// 或 https:// CDN 地址', true);
      return;
    }
    setCustomCdnUrl(normalized);
    onUpdateSettings({
      resourceCdn: {
        mode: 'custom',
        customUrl: normalized,
      },
    });
    onToast('已应用自定义 CDN 地址');
  };

  const toggleItem = (key: string, currentVisible: boolean) => {
    onUpdateSettings({
      visibleItems: { ...settings.visibleItems, [key]: !currentVisible },
    });
  };

  const activeNavEntry = navLookup.byLeafId.get(tab);
  const activeGroup = activeNavEntry?.group || NAV_GROUPS[0];
  const activePluginTab = activeNavEntry?.child?.pluginTab || activeNavEntry?.group.pluginTab;
  const activePluginSubTab = activeNavEntry?.child?.pluginSubId;
  const PluginPanelComp = activePluginTab?.Component;

  const handleGroupClick = (group: SettingsNavGroup) => {
    if (!group.children || group.children.length === 0) {
      selectTab(group.id);
      return;
    }
    const isExpanded = Boolean(expandedGroups[group.id]);
    const hasActiveChild = group.children.some((c) => c.id === tab);
    if (!isExpanded) {
      setExpandedGroups((prev) => ({ ...prev, [group.id]: true }));
      if (!hasActiveChild) {
        selectTab(group.children[0].id);
      }
    } else {
      setExpandedGroups((prev) => ({ ...prev, [group.id]: false }));
    }
  };

  return (
    <>
      <CenteredModal
        open={open}
        onClose={onClose}
        zIndexClass="z-50"
        panelClassName="w-full max-w-4xl h-[86vh] max-h-[720px] flex flex-col overflow-hidden text-xs"
      >
        <div
          className="relative z-20 px-4 py-3 border-b flex items-center gap-3 shrink-0"
          style={{ borderColor: 'var(--glass-border)' }}
        >
          <div className="shrink-0 hidden sm:flex items-center gap-2 sm:w-36">
            <span className="text-sm font-semibold leading-none">设置中心</span>
            <span className="kbd-chip font-mono text-[10px]">v{host.appVersion}</span>
          </div>
          <div className="flex-1 flex justify-center min-w-0">
            <div className="relative w-full max-w-[320px] sm:max-w-[360px]">
              <Search
                className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--ink-muted)' }}
              />
              <input
                type="text"
                value={settingQuery}
                onChange={(e) => setSettingQuery(e.target.value)}
                placeholder="搜索设置..."
                className="w-full h-8 pl-8 pr-7 rounded-xl focus:outline-none"
                style={inputStyle}
              />
              {settingQuery && (
                <button
                  type="button"
                  onClick={() => setSettingQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {settingQuery.trim() && (
                <div className="absolute left-0 right-0 top-10 glass-strong rounded-2xl p-1.5 z-50 pop-in max-h-64 overflow-y-auto space-y-0.5">
                  {searchHits.length === 0 ? (
                    <div className="px-3 py-2.5 text-center" style={{ color: 'var(--ink-muted)' }}>
                      无匹配设置
                    </div>
                  ) : (
                    searchHits.map((hit) => {
                      const navInfo = navLookup.byLeafId.get(hit.tab);
                      return (
                        <button
                          key={hit.id}
                          type="button"
                          onClick={() => jumpToSearchResult(hit)}
                          className="w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 orbit-hover cursor-pointer text-left"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{hit.title}</div>
                            <div className="truncate" style={{ color: 'var(--ink-muted)' }}>
                              {hit.desc}
                            </div>
                          </div>
                          <span className="kbd-chip shrink-0">{navInfo?.breadcrumb}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="sm:w-36 flex justify-end shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 flex flex-col md:flex-row min-h-0">
          {/* Mobile 2-tier horizontal menu */}
          <div
            className="md:hidden shrink-0 border-b"
            style={{ borderColor: 'var(--glass-border)' }}
          >
            <div className="px-2.5 py-2 flex items-center gap-1 overflow-x-auto">
              {NAV_GROUPS.map((group) => {
                const isGroupActive = activeGroup?.id === group.id;
                const badge = group.badge || 0;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => {
                      if (group.children && group.children.length > 0) {
                        if (!isGroupActive) selectTab(group.children[0].id);
                      } else {
                        selectTab(group.id);
                      }
                    }}
                    className={`px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                      isGroupActive ? '' : 'hover:!text-[var(--ink)]'
                    }`}
                    style={{
                      background: isGroupActive ? 'var(--brand-solid)' : 'transparent',
                      color: isGroupActive ? '#fff' : 'var(--ink-muted)',
                    }}
                  >
                    {group.icon}
                    <span className="font-medium">{group.label}</span>
                    {badge > 0 && (
                      <span
                        className="inline-flex items-center justify-center h-4 min-w-[16px] px-1 rounded-full text-[10px] font-semibold font-mono leading-none shrink-0"
                        style={
                          isGroupActive
                            ? { background: 'rgba(255,255,255,0.24)', color: '#fff' }
                            : { background: 'var(--brand-solid)', color: '#fff' }
                        }
                      >
                        {badge > 99 ? '99+' : badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {activeGroup?.children && activeGroup.children.length > 0 && (
              <div
                className="px-2.5 py-1.5 flex items-center gap-1 overflow-x-auto border-t"
                style={{ borderColor: 'var(--glass-border)', background: 'var(--code-bg)' }}
              >
                {activeGroup.children.map((child) => {
                  const active = tab === child.id;
                  const badge = child.badge || 0;
                  return (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => selectTab(child.id)}
                      className={`px-2.5 py-1 rounded-lg flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors text-[11.5px] ${
                        active ? '' : 'hover:!text-[var(--ink)]'
                      }`}
                      style={{
                        background: active ? 'var(--pill-hover)' : 'transparent',
                        color: active ? 'var(--ink)' : 'var(--ink-muted)',
                        border: active ? '1px solid var(--glass-border)' : '1px solid transparent',
                      }}
                    >
                      {child.icon}
                      <span className={active ? 'font-semibold' : 'font-medium'}>{child.label}</span>
                      {badge > 0 && (
                        <span
                          className="inline-flex items-center justify-center h-3.5 min-w-[14px] px-1 rounded-full text-[9.5px] font-semibold font-mono leading-none text-white shrink-0"
                          style={{ background: 'var(--brand-solid)' }}
                        >
                          {badge > 99 ? '99+' : badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Desktop collapsible 2-level tree sidebar */}
          <aside
            className="hidden md:flex md:flex-col md:w-52 shrink-0 border-r p-2.5 gap-1 overflow-y-auto"
            style={{ borderColor: 'var(--glass-border)' }}
          >
            {NAV_GROUPS.map((group) => {
              const hasChildren = Boolean(group.children && group.children.length > 0);
              const isLeafActive = !hasChildren && tab === group.id;
              const hasActiveChild = hasChildren && group.children!.some((c) => c.id === tab);
              const isExpanded = hasChildren && Boolean(expandedGroups[group.id]);
              const badge = group.badge || 0;

              return (
                <div key={group.id} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => handleGroupClick(group)}
                    aria-expanded={hasChildren ? isExpanded : undefined}
                    title={badge > 0 ? `有 ${badge} 个插件可更新` : undefined}
                    className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2 cursor-pointer transition-colors ${
                      isLeafActive || hasActiveChild ? '' : 'hover:!text-[var(--ink)]'
                    }`}
                    style={{
                      background: isLeafActive
                        ? 'var(--brand-solid)'
                        : hasActiveChild && !isExpanded
                          ? 'rgba(99, 102, 241, 0.14)'
                          : 'transparent',
                      color: isLeafActive
                        ? '#fff'
                        : hasActiveChild
                          ? 'var(--ink)'
                          : 'var(--ink-muted)',
                    }}
                  >
                    <span
                      className="shrink-0 inline-flex items-center"
                      style={
                        !isLeafActive && hasActiveChild ? { color: 'var(--brand)' } : undefined
                      }
                    >
                      {group.icon}
                    </span>
                    <span className="font-medium truncate flex-1 text-left">{group.label}</span>
                    {badge > 0 && (!hasChildren || !isExpanded) && (
                      <span
                        className="inline-flex items-center justify-center h-4 min-w-[16px] px-1.5 rounded-full text-[10px] font-semibold font-mono leading-none shrink-0"
                        style={
                          isLeafActive
                            ? { background: 'rgba(255,255,255,0.24)', color: '#fff' }
                            : { background: 'var(--brand-solid)', color: '#fff' }
                        }
                      >
                        {badge > 99 ? '99+' : badge}
                      </span>
                    )}
                    {hasChildren && (
                      <ChevronRight
                        className={`w-3.5 h-3.5 shrink-0 opacity-65 transition-transform duration-200 ${
                          isExpanded ? 'rotate-90' : ''
                        }`}
                      />
                    )}
                  </button>

                  {hasChildren && (
                    <div
                      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                        isExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div
                          className="ml-4 pl-2 py-0.5 space-y-0.5 border-l"
                          style={{ borderColor: 'var(--glass-border)' }}
                        >
                          {group.children!.map((child) => {
                            const active = tab === child.id;
                            const childBadge = child.badge || 0;
                            return (
                              <button
                                key={child.id}
                                type="button"
                                onClick={() => selectTab(child.id)}
                                className={`w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2 cursor-pointer transition-colors text-[11.5px] ${
                                  active ? '' : 'hover:!text-[var(--ink)]'
                                }`}
                                style={{
                                  background: active ? 'var(--brand-solid)' : 'transparent',
                                  color: active ? '#fff' : 'var(--ink-muted)',
                                }}
                              >
                                <span className="shrink-0 inline-flex items-center opacity-85">
                                  {child.icon}
                                </span>
                                <span className="font-medium truncate flex-1 text-left">
                                  {child.label}
                                </span>
                                {childBadge > 0 && (
                                  <span
                                    className="inline-flex items-center justify-center h-4 min-w-[16px] px-1.5 rounded-full text-[10px] font-semibold font-mono leading-none shrink-0"
                                    style={
                                      active
                                        ? { background: 'rgba(255,255,255,0.24)', color: '#fff' }
                                        : { background: 'var(--brand-solid)', color: '#fff' }
                                    }
                                  >
                                    {childBadge > 99 ? '99+' : childBadge}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </aside>

          <div ref={contentScrollRef} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {activeNavEntry?.child && (
              <div
                className="flex items-center gap-1.5 text-[11px] leading-none pb-1"
                style={{ color: 'var(--ink-subtle)' }}
              >
                <span>{activeNavEntry.group.label}</span>
                <ChevronRight className="w-3 h-3 opacity-60 shrink-0" />
                <span className="font-medium" style={{ color: 'var(--ink-muted)' }}>
                  {activeNavEntry.child.label}
                </span>
              </div>
            )}

            {tab === 'appearance.brand' && user.role === 'admin' && (
              <section
                data-section="sec-site-brand"
                style={sectionHighlightStyle('sec-site-brand')}
                className="space-y-3"
              >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-medium text-sm inline-flex items-center gap-1.5">
                        <Globe className="w-4 h-4 shrink-0" style={{ color: 'var(--brand)' }} />
                        <span>网站名称与 Logo</span>
                      </span>
                      {(sc.name || sc.logo || sc.showInTopBar) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSiteLogoUrlDraft('');
                            setSiteLogoPreviewErr(false);
                            onUpdateSettings({
                              siteConfig: { name: '', logo: '', showInTopBar: false },
                            });
                            onToast('已恢复默认网站名称与 Logo');
                          }}
                          className="px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer orbit-hover"
                          style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>恢复默认</span>
                        </button>
                      )}
                    </div>

                    <div
                      className="p-3 rounded-xl space-y-3"
                      style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
                    >
                      <div className="flex items-center gap-3 flex-wrap sm:flex-nowrap">
                        <input
                          ref={siteLogoInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif,image/x-icon,image/svg+xml,.ico,.svg"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUploadSiteLogo(f);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          disabled={uploadingSiteLogo}
                          onClick={() => siteLogoInputRef.current?.click()}
                          className="relative group w-14 h-14 rounded-2xl overflow-hidden shrink-0 flex items-center justify-center cursor-pointer shadow-md"
                          style={{ background: 'var(--code-bg)', border: '1px solid var(--glass-border)' }}
                          title="点击上传自定义网站 Logo"
                        >
                          <img
                            src={
                              !siteLogoPreviewErr && host.effectiveSiteLogo
                                ? host.effectiveSiteLogo
                                : '/apple-touch-icon.png'
                            }
                            alt={host.effectiveSiteName}
                            onError={() => setSiteLogoPreviewErr(true)}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                            {uploadingSiteLogo ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Camera className="w-4 h-4" />
                            )}
                          </span>
                        </button>

                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="space-y-1">
                            <span className="block" style={{ color: 'var(--ink-muted)' }}>
                              网站名称（浏览器标签标题 / 登录页 / 加载页）
                            </span>
                            <input
                              type="text"
                              maxLength={64}
                              value={sc.name}
                              onChange={(e) => updateSiteConfig({ name: e.target.value })}
                              placeholder="Orbit · 星轨"
                              className="w-full h-8 px-2.5 rounded-lg focus:outline-none"
                              style={inputStyle}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                        <input
                          type="text"
                          value={siteLogoUrlDraft}
                          onChange={(e) => setSiteLogoUrlDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleApplySiteLogoUrl();
                          }}
                          placeholder="自定义 Logo 图片地址（支持本地上传或 https://...）"
                          className="flex-1 min-w-[180px] h-8 px-2.5 rounded-lg font-mono focus:outline-none"
                          style={inputStyle}
                        />
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={handleApplySiteLogoUrl}
                            className="h-8 px-3 rounded-lg font-medium cursor-pointer orbit-hover"
                            style={{ background: 'var(--pill-hover)' }}
                          >
                            应用
                          </button>
                          <button
                            type="button"
                            disabled={uploadingSiteLogo}
                            onClick={() => siteLogoInputRef.current?.click()}
                            className="h-8 px-3 rounded-lg text-white font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            style={{ background: 'var(--brand-solid)' }}
                          >
                            {uploadingSiteLogo ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ImageIcon className="w-3.5 h-3.5" />
                            )}
                            <span>上传 Logo</span>
                          </button>
                        </div>
                      </div>

                      <label
                        className="px-3 py-2 rounded-xl flex items-center justify-between gap-2 cursor-pointer"
                        style={{ background: 'var(--code-bg)' }}
                      >
                        <div>
                          <div className="font-medium">顶部栏显示站点 Logo 与名称</div>
                          <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                            开启后在桌面左上角以毛玻璃胶囊展示自定义网站标识
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={Boolean(sc.showInTopBar)}
                          onChange={(e) => updateSiteConfig({ showInTopBar: e.target.checked })}
                          className="w-4 h-4 accent-indigo-500 shrink-0"
                        />
                      </label>
                    </div>

                    <div className="text-[11px] leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                      支持 PNG / JPG / WebP / GIF / ICO / SVG（≤ 2 MB），保存后实时同步至浏览器标签标题、Favicon、启动加载页与登录界面。
                    </div>
                  </section>
            )}

            {tab === 'appearance.theme' && (
                <section data-section="sec-glass" style={sectionHighlightStyle('sec-glass')} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-sm">日夜主题与玻璃质感</span>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSettings({
                          glassBlur: 0,
                          glassBlurMode: 'pct',
                          glassAlpha: 40,
                          bgDim: 0,
                          glassRadius: 10,
                        });
                        onToast('已恢复默认外观参数');
                      }}
                      className="px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer orbit-hover"
                      style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
                      title="恢复为默认：模糊 0% · 透明 40% · 暗化 0% · 圆角 10px"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>恢复默认</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    {(
                      [
                        {
                          id: 'dark' as const,
                          label: '夜间模式',
                          icon: <Moon className="w-3.5 h-3.5" />,
                          bg: 'linear-gradient(135deg, #0f172a, #1e293b)',
                          cardBg: 'rgba(15, 23, 42, 0.72)',
                          cardBorder: 'rgba(255,255,255,0.16)',
                          bar: '#e2e8f0',
                        },
                        {
                          id: 'light' as const,
                          label: '白天模式',
                          icon: <Sun className="w-3.5 h-3.5" />,
                          bg: 'linear-gradient(135deg, #bae6fd, #e0e7ff)',
                          cardBg: 'rgba(255, 255, 255, 0.82)',
                          cardBorder: 'rgba(15,23,42,0.14)',
                          bar: '#0f172a',
                        },
                        {
                          id: 'auto' as const,
                          label: '跟随系统',
                          icon: <SunMoon className="w-3.5 h-3.5" />,
                          bg: 'linear-gradient(90deg, #0f172a 50%, #dbeafe 50%)',
                          cardBg: 'linear-gradient(90deg, rgba(15,23,42,0.75) 50%, rgba(255,255,255,0.85) 50%)',
                          cardBorder: 'rgba(148,163,184,0.35)',
                          bar: '#6366f1',
                        },
                      ] as const
                    ).map((m) => {
                      const active = activeThemeMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={(e) => setThemeMode(m.id, e)}
                          className="p-2 rounded-xl text-left cursor-pointer transition-all space-y-2"
                          style={{
                            background: active ? 'rgba(99, 102, 241, 0.16)' : 'var(--pill-bg)',
                            border: active
                              ? '1.5px solid var(--brand)'
                              : '1px solid var(--glass-border)',
                          }}
                        >
                          <div
                            className="h-12 rounded-lg p-2 flex items-center justify-center"
                            style={{ background: m.bg }}
                          >
                            <div
                              className="w-full h-full rounded-md px-2 flex flex-col justify-center gap-1"
                              style={{ background: m.cardBg, border: `1px solid ${m.cardBorder}` }}
                            >
                              <div className="h-1.5 w-2/3 rounded-full" style={{ background: m.bar, opacity: 0.78 }} />
                              <div className="h-1 w-1/2 rounded-full" style={{ background: m.bar, opacity: 0.42 }} />
                            </div>
                          </div>
                          <div className="flex items-center justify-between px-0.5">
                            <span className="font-medium inline-flex items-center gap-1">
                              {m.icon}
                              <span>{m.label}</span>
                            </span>
                            {active && <Check className="w-3.5 h-3.5" style={{ color: 'var(--brand)' }} />}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <RangeField
                      label="模糊强度"
                      value={settings.glassBlur}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(glassBlur) =>
                        onUpdateSettings({ glassBlur, glassBlurMode: 'pct' })
                      }
                    />
                    <RangeField
                      label="透明度"
                      value={settings.glassAlpha}
                      min={14}
                      max={82}
                      unit="%"
                      onChange={(glassAlpha) => onUpdateSettings({ glassAlpha })}
                    />
                    <RangeField
                      label="背景暗化"
                      value={settings.bgDim}
                      min={0}
                      max={68}
                      unit="%"
                      onChange={(bgDim) => onUpdateSettings({ bgDim })}
                    />
                    <RangeField
                      label="圆角"
                      value={settings.glassRadius ?? 10}
                      min={0}
                      max={32}
                      unit="px"
                      onChange={(glassRadius) => onUpdateSettings({ glassRadius })}
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2">
                    <label
                      className="px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer"
                      style={{ background: 'var(--pill-bg)' }}
                    >
                      <div>
                        <div className="font-medium">全局动画效果</div>
                        <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                          关闭后禁用过渡、弹窗与日夜切换动效
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.enableAnimations !== false}
                        onChange={(e) => onUpdateSettings({ enableAnimations: e.target.checked })}
                        className="w-4 h-4 accent-indigo-500 shrink-0"
                      />
                    </label>

                    <label
                      className={`px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 ${
                        settings.enableAnimations === false
                          ? 'opacity-50 cursor-not-allowed'
                          : 'cursor-pointer'
                      }`}
                      style={{ background: 'var(--pill-bg)' }}
                    >
                      <div>
                        <div className="font-medium">3D 追光动效</div>
                        <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                          卡片悬停 3D 微倾与圆形追光（关闭后保留基础悬停动画）
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        disabled={settings.enableAnimations === false}
                        checked={settings.enableTilt && settings.enableAnimations !== false}
                        onChange={(e) => onUpdateSettings({ enableTilt: e.target.checked })}
                        className="w-4 h-4 accent-indigo-500 shrink-0"
                      />
                    </label>
                  </div>
                </section>
            )}

            {tab === 'appearance.font' && (
              <>
                <section
                  data-section="sec-font"
                  style={sectionHighlightStyle('sec-font')}
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-medium text-sm inline-flex items-center gap-1.5">
                      <TypeIcon className="w-4 h-4 shrink-0" style={{ color: 'var(--brand)' }} />
                      <span className="leading-none">全局字体</span>
                      <span className="kbd-chip text-[10px]">
                        {activeCdnBase ? 'CDN 加速加载' : '本地缓存加载'}
                      </span>
                    </span>
                    <label
                      className="orbit-btn-fx h-7 px-3 rounded-lg cursor-pointer text-white inline-flex items-center justify-center gap-1.5 leading-none"
                      style={{ background: 'var(--brand-solid)' }}
                    >
                      {uploadingFont ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileUp className="w-3.5 h-3.5" />
                      )}
                      <span>导入本地字体</span>
                      <input
                        type="file"
                        accept=".woff2,.woff,.ttf,.otf"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadFont(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {BUILTIN_FONTS.map((bf) => {
                      const active = fontCfg.activeId === bf.id;
                      return (
                        <button
                          key={bf.id}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              fontConfig: { ...fontCfg, activeId: bf.id },
                            })
                          }
                          className="p-2.5 rounded-xl text-left cursor-pointer transition-all"
                          style={{
                            background: active ? 'var(--brand-solid)' : 'var(--pill-bg)',
                            color: active ? '#fff' : 'var(--ink)',
                            border: '1px solid var(--glass-border)',
                          }}
                        >
                          <div className="font-medium flex items-center justify-between gap-1">
                            <span className="truncate">{bf.name}</span>
                            {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </div>
                          <div className="opacity-75 mt-0.5">{bf.desc}</div>
                        </button>
                      );
                    })}
                  </div>

                  {fontCfg.customFonts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {fontCfg.customFonts.map((cf) => {
                        const active = fontCfg.activeId === cf.id;
                        return (
                          <div
                            key={cf.id}
                            className="px-2.5 py-1 rounded-full flex items-center gap-1.5"
                            style={{
                              background: active ? 'var(--brand-solid)' : 'var(--pill-bg)',
                              color: active ? '#fff' : 'var(--ink)',
                              border: '1px solid var(--glass-border)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSettings({
                                  fontConfig: { ...fontCfg, activeId: cf.id },
                                })
                              }
                              className="cursor-pointer font-medium"
                            >
                              {cf.name}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteCustomFont(cf)}
                              className="opacity-75 hover:opacity-100 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="grid sm:grid-cols-6 gap-2">
                    <input
                      type="text"
                      value={extFontName}
                      onChange={(e) => setExtFontName(e.target.value)}
                      placeholder="名称 (如 LXGW)"
                      className="sm:col-span-2 h-8 px-2.5 rounded-lg focus:outline-none"
                      style={inputStyle}
                    />
                    <input
                      type="text"
                      value={extFontUrl}
                      onChange={(e) => setExtFontUrl(e.target.value)}
                      placeholder="外链 CSS 或字体 URL..."
                      className="sm:col-span-3 h-8 px-2.5 rounded-lg font-mono focus:outline-none"
                      style={inputStyle}
                    />
                    <button
                      type="button"
                      onClick={handleAddExternalFont}
                      className="h-8 px-3 rounded-lg cursor-pointer orbit-hover"
                      style={{ background: 'var(--pill-hover)' }}
                    >
                      添加
                    </button>
                  </div>
                </section>

                <section
                  data-section="sec-cdn"
                  style={{ ...sectionHighlightStyle('sec-cdn'), borderColor: 'var(--glass-border)' }}
                  className="space-y-3 pt-4 border-t"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-medium text-sm">资源加载与外部 CDN</span>
                    <span className="kbd-chip font-mono text-[10px]">
                      {activeCdnBase ? activeCdnBase.replace(/^https?:\/\//, '') : '纯本地 · 零外链'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {CDN_PRESETS.map((preset) => {
                      const active = resourceCdn.mode === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectCdnMode(preset.id)}
                          className="p-2.5 rounded-xl text-left cursor-pointer transition-all space-y-1"
                          style={{
                            background: active ? 'rgba(99, 102, 241, 0.16)' : 'var(--pill-bg)',
                            border: active
                              ? '1.5px solid var(--brand)'
                              : '1px solid var(--glass-border)',
                          }}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-medium truncate">{preset.name}</span>
                            {active && <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--brand)' }} />}
                          </div>
                          <div className="text-[10px] font-mono" style={{ color: 'var(--brand)' }}>
                            {preset.region}
                          </div>
                          <div className="text-[11px] leading-snug" style={{ color: 'var(--ink-muted)' }}>
                            {preset.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {resourceCdn.mode === 'custom' && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customCdnUrl}
                        onChange={(e) => setCustomCdnUrl(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleApplyCustomCdn();
                        }}
                        placeholder="https://cdn.jsdelivr.net/npm 或自定义安全 npm 镜像基址"
                        className="flex-1 h-8 px-3 rounded-xl font-mono focus:outline-none"
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        onClick={handleApplyCustomCdn}
                        className="h-8 px-3.5 rounded-xl text-white font-medium cursor-pointer shrink-0"
                        style={{ background: 'var(--brand-solid)' }}
                      >
                        应用
                      </button>
                    </div>
                  )}

                  <div className="text-[11px] leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                    默认全部核心脚本、图标、预设壁纸均本地加载，切换内置字体时由 Orbit 服务端本地代理缓存，浏览器无需直连外部 CDN。若需让浏览器直接从外部 CDN 加载字体或供扩展引用，可选用 jsDelivr、Zstatic、JSDMirror 或自建安全源（已内置安全拦截，禁止引用高危投毒源 BootCDN / Staticfile）。
                  </div>
                </section>
              </>
            )}

            {tab === 'appearance.wallpaper' && (
                <section
                  data-section="sec-wallpaper"
                  style={sectionHighlightStyle('sec-wallpaper')}
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="font-medium text-sm leading-none">背景壁纸</span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <label
                        className="h-7 inline-flex items-center gap-1.5 cursor-pointer px-2.5 rounded-lg leading-none"
                        style={{ background: 'var(--pill-bg)' }}
                      >
                        <input
                          type="checkbox"
                          checked={settings.bingAuto}
                          onChange={(e) =>
                            onUpdateSettings({
                              bingAuto: e.target.checked,
                              localWallpaperRotate: e.target.checked
                                ? false
                                : settings.localWallpaperRotate,
                              wallpaperMode: e.target.checked ? 'bing' : 'preset',
                            })
                          }
                          className="accent-indigo-500"
                        />
                        <span>Bing 每日</span>
                      </label>
                      <button
                        type="button"
                        onClick={onNextBing}
                        className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center leading-none cursor-pointer orbit-hover"
                        style={{ background: 'var(--pill-hover)' }}
                      >
                        {bingItems.length > 0 ? '换一张' : '切预设'}
                      </button>
                      <label
                        className="orbit-btn-fx h-7 px-2.5 rounded-lg inline-flex items-center justify-center leading-none cursor-pointer text-white"
                        style={{ background: 'var(--brand-solid)' }}
                      >
                        上传壁纸
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            files.forEach((f) => onUploadWallpaper(f));
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    {PRESET_WALLPAPERS.map((wp, idx) => (
                      <button
                        key={wp.name}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            wallpaperMode: 'preset',
                            bingAuto: false,
                            localWallpaperRotate: false,
                            wallpaperPreset: idx,
                          })
                        }
                        className={`h-11 rounded-xl cursor-pointer transition-all ${
                          settings.wallpaperMode === 'preset' && settings.wallpaperPreset === idx
                            ? 'ring-2 ring-indigo-400 scale-[1.02]'
                            : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ background: wp.thumb }}
                        title={wp.name}
                      />
                    ))}
                  </div>

                  <div className="p-3 rounded-xl space-y-2.5" style={{ background: 'var(--pill-bg)' }}>
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="font-medium">本地壁纸 ({localWps.length})</span>
                      <div className="flex items-center gap-2 flex-wrap">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer leading-none">
                          <input
                            type="checkbox"
                            checked={settings.localWallpaperRotate}
                            disabled={localWps.length < 2}
                            onChange={(e) =>
                              onUpdateSettings({
                                localWallpaperRotate: e.target.checked,
                                bingAuto: e.target.checked ? false : settings.bingAuto,
                                wallpaperMode: e.target.checked ? 'local' : settings.wallpaperMode,
                              })
                            }
                            className="accent-indigo-500"
                          />
                          <span>定时轮换</span>
                        </label>
                        {([5, 15, 30, 60] as const).map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => onUpdateSettings({ localWallpaperIntervalMin: mins })}
                            className="h-6 px-2 rounded-md inline-flex items-center justify-center leading-none cursor-pointer"
                            style={{
                              background:
                                settings.localWallpaperIntervalMin === mins
                                  ? 'var(--brand-solid)'
                                  : 'var(--pill-hover)',
                              color:
                                settings.localWallpaperIntervalMin === mins
                                  ? '#fff'
                                  : 'var(--ink-muted)',
                            }}
                          >
                            {mins}m
                          </button>
                        ))}
                        {localWps.length > 0 && (
                          <button
                            type="button"
                            onClick={onNextLocalWallpaper}
                            className="h-6 px-2.5 rounded-md inline-flex items-center justify-center leading-none cursor-pointer orbit-hover"
                            style={{ background: 'var(--pill-hover)' }}
                          >
                            下一张
                          </button>
                        )}
                      </div>
                    </div>

                    {localWps.length === 0 ? (
                      <div className="text-center py-2" style={{ color: 'var(--ink-muted)' }}>
                        上传 ≥ 2 张本地壁纸可开启轮换
                      </div>
                    ) : (
                      <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                        {localWps.map((lw) => {
                          const active =
                            (settings.wallpaperMode === 'local' ||
                              settings.wallpaperMode === 'custom') &&
                            settings.wallpaperCustom === lw.url;
                          return (
                            <div key={lw.id} className="relative group">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateSettings({
                                    wallpaperMode: 'local',
                                    wallpaperCustom: lw.url,
                                    bingAuto: false,
                                  })
                                }
                                title={lw.name}
                                className={`w-full h-12 rounded-lg bg-cover bg-center cursor-pointer ${
                                  active ? 'ring-2 ring-indigo-400' : 'opacity-80 hover:opacity-100'
                                }`}
                                style={{ backgroundImage: `url("${lw.url}")` }}
                              />
                              <button
                                type="button"
                                onClick={() => onDeleteLocalWallpaper(lw.url)}
                                className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer"
                                title="删除"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customWpUrl}
                      onChange={(e) => setCustomWpUrl(e.target.value)}
                      placeholder="外链壁纸图片 URL..."
                      className="flex-1 h-8 px-3 rounded-xl font-mono focus:outline-none"
                      style={inputStyle}
                    />
                    <button
                      type="button"
                      onClick={handleApplyCustomWallpaper}
                      className="h-8 px-3 rounded-xl font-medium cursor-pointer orbit-hover"
                      style={{ background: 'var(--pill-hover)' }}
                    >
                      应用
                    </button>
                  </div>
                </section>
            )}

            {activePluginTab &&
              (PluginPanelComp ? (
                <PluginPanelComp
                  manifest={activePluginTab.manifest}
                  record={activePluginTab.record}
                  activeSubTab={activePluginSubTab}
                  onSelectSubTab={(subId) => selectTab(`${activePluginTab.tabId}:${subId}`)}
                  searchQuery={settingQuery}
                  highlightSection={highlightSection}
                />
              ) : activePluginTab.manifest.external?.settingsEntry ? (
                <ExternalWidgetHost
                  manifest={activePluginTab.manifest}
                  record={activePluginTab.record}
                  viewMode="settings"
                  subTab={activePluginSubTab || ''}
                  compact
                />
              ) : (
                <div
                  className="p-4 rounded-2xl space-y-2"
                  style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
                >
                  <div className="font-semibold text-sm">{activePluginTab.label}</div>
                  {activePluginTab.manifest.description && (
                    <div style={{ color: 'var(--ink-muted)' }}>
                      {activePluginTab.manifest.description}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => selectTab('plugins.installed')}
                    className="h-7 px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-white font-medium cursor-pointer"
                    style={{ background: 'var(--brand-solid)' }}
                  >
                    <Plug className="w-3.5 h-3.5" />
                    <span>前往已安装组件配置</span>
                  </button>
                </div>
              ))}

            {tab === 'files' && <FileManagerPanel highlightSection={highlightSection} />}

            {tab === 'layout.widgets' && (
                <section data-section="sec-layout-vis" style={sectionHighlightStyle('sec-layout-vis')} className="space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="font-medium text-sm">桌面组件与卡片样式</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onStartLayoutEdit();
                        }}
                        className="hidden md:flex px-3 py-1 rounded-lg items-center gap-1.5 text-white cursor-pointer"
                        style={{ background: 'var(--brand-solid)' }}
                      >
                        <Compass className="w-3.5 h-3.5" />
                        <span>自由布局</span>
                      </button>
                      <button
                        type="button"
                        onClick={onResetLayout}
                        className="px-3 py-1 rounded-lg flex items-center gap-1 cursor-pointer orbit-hover"
                        style={{ background: 'var(--pill-bg)' }}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>重置</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {resolvedWidgets.map((rw) => {
                      const blockedMonitor = rw.pluginId === 'orbit.monitor' && !canViewMonitor;
                      const on = rw.visible && !blockedMonitor;
                      const supportsCardless = rw.manifest.style?.supportsCardless !== false;
                      const defaultCardless = Boolean(
                        rw.record.style?.cardless ?? rw.manifest.style?.defaultCardless,
                      );
                      const plain = isWidgetCardless(rw.key, defaultCardless);
                      const label = rw.widget.label || rw.manifest.name;

                      return (
                        <div
                          key={rw.key}
                          className="p-2.5 rounded-xl flex items-center justify-between gap-2"
                          style={{
                            background: 'var(--pill-bg)',
                            border: '1px solid var(--glass-border)',
                            opacity: blockedMonitor ? 0.45 : 1,
                          }}
                        >
                          <button
                            type="button"
                            disabled={blockedMonitor}
                            onClick={() => toggleItem(rw.key, rw.visible)}
                            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <span
                              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                              style={{
                                background: on ? 'var(--brand-solid)' : 'var(--track-bg)',
                                color: on ? '#fff' : 'var(--ink-muted)',
                              }}
                            >
                              {on ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                            </span>
                            <div className="min-w-0">
                              <div className="font-medium truncate">{label}</div>
                              <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                                {on ? (plain ? '无卡片' : '卡片') : '已隐藏'}
                              </div>
                            </div>
                          </button>

                          {supportsCardless && !blockedMonitor && (
                            <div
                              className="flex rounded-lg p-0.5 shrink-0"
                              style={{ background: 'var(--code-bg)' }}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (plain) toggleWidgetCardless(rw.key, defaultCardless);
                                }}
                                className="px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer transition-colors"
                                style={{
                                  background: !plain ? 'var(--brand-solid)' : 'transparent',
                                  color: !plain ? '#fff' : 'var(--ink-muted)',
                                }}
                                title="卡片模式"
                              >
                                <span
                                  className="w-2.5 h-2 rounded-[2px] border"
                                  style={{
                                    borderColor: 'currentColor',
                                    background: 'currentColor',
                                    opacity: 0.35,
                                  }}
                                />
                                <span>卡片</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!plain) toggleWidgetCardless(rw.key, defaultCardless);
                                }}
                                className="px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer transition-colors"
                                style={{
                                  background: plain ? 'var(--brand-solid)' : 'transparent',
                                  color: plain ? '#fff' : 'var(--ink-muted)',
                                }}
                                title="无卡片模式（仅显示主要样式）"
                              >
                                <span
                                  className="w-2.5 h-2 rounded-[2px] border border-dashed"
                                  style={{ borderColor: 'currentColor' }}
                                />
                                <span>无卡片</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
            )}

            {tab === 'layout.footer' && (
                <section
                  data-section="sec-footer"
                  style={sectionHighlightStyle('sec-footer')}
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm">页脚</span>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fc.enabled}
                        onChange={(e) => updateFooter({ enabled: e.target.checked })}
                        className="w-4 h-4 accent-indigo-500"
                      />
                      <span>显示</span>
                    </label>
                  </div>

                  <input
                    type="text"
                    value={fc.text}
                    onChange={(e) => updateFooter({ text: e.target.value })}
                    placeholder="页脚文字 / 备案号..."
                    className="w-full h-8 px-2.5 rounded-lg focus:outline-none"
                    style={inputStyle}
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <label
                      className="px-3 py-2 rounded-xl flex items-center justify-between cursor-pointer"
                      style={{ background: 'var(--pill-bg)' }}
                    >
                      <span>毛玻璃背景</span>
                      <input
                        type="checkbox"
                        checked={fc.glassBg}
                        onChange={(e) => updateFooter({ glassBg: e.target.checked })}
                        className="accent-indigo-500"
                      />
                    </label>
                    <label
                      className="px-3 py-2 rounded-xl flex items-center justify-between cursor-pointer"
                      style={{ background: 'var(--pill-bg)' }}
                    >
                      <span>Powered by Orbit</span>
                      <input
                        type="checkbox"
                        checked={fc.showPoweredBy}
                        onChange={(e) => updateFooter({ showPoweredBy: e.target.checked })}
                        className="accent-indigo-500"
                      />
                    </label>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: 'var(--ink-muted)' }}>自定义链接</span>
                      <button
                        type="button"
                        onClick={openAddFooterLinkModal}
                        className="h-7 px-2.5 rounded-lg text-white font-medium inline-flex items-center justify-center gap-1 leading-none cursor-pointer shrink-0"
                        style={{ background: 'var(--brand-solid)' }}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>添加链接</span>
                      </button>
                    </div>
                    {fc.links.length === 0 ? (
                      <div
                        className="px-3 py-3 rounded-xl text-center"
                        style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
                      >
                        暂无页脚自定义链接
                      </div>
                    ) : (
                      fc.links.map((lk: FooterLink, idx: number) => (
                        <div
                          key={`${lk.label}-${idx}`}
                          className="px-3 py-2 rounded-xl"
                          style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex items-center gap-2">
                              {lk.icon ? (
                                <AppIcon
                                  icon={lk.icon}
                                  title={lk.label}
                                  color="#6366f1"
                                  boxClass="w-5 h-5"
                                  iconClass="w-3 h-3"
                                  roundedClass="rounded"
                                />
                              ) : (
                                <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-60" />
                              )}
                              <span className="font-medium shrink-0 leading-snug">{lk.label}</span>
                              <span
                                className="font-mono truncate leading-snug"
                                style={{ color: 'var(--ink-muted)' }}
                              >
                                {lk.url}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => openEditFooterLinkModal(idx, lk)}
                                className="p-1.5 rounded-lg orbit-hover inline-flex items-center justify-center cursor-pointer"
                                title="编辑"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (editingLinkIdx === idx) {
                                    setLinkModalOpen(false);
                                    setEditingLinkIdx(null);
                                  }
                                  updateFooter({ links: fc.links.filter((_, i) => i !== idx) });
                                }}
                                className="p-1.5 rounded-lg orbit-hover inline-flex items-center justify-center cursor-pointer"
                                style={{ color: 'var(--danger)' }}
                                title="删除"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>
            )}

            {(tab === 'plugins.installed' || tab === 'plugins.market') && (
              <PluginCenterPanel
                view={tab === 'plugins.market' ? 'market' : 'installed'}
                onViewChange={(next) =>
                  selectTab(next === 'market' ? 'plugins.market' : 'plugins.installed')
                }
                highlightSection={highlightSection}
              />
            )}

            {tab === 'account.self' && (
              <>
                <section data-section="sec-account-self" style={sectionHighlightStyle('sec-account-self')} className="space-y-3">
                  <div
                    className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-xl"
                    style={{ background: 'var(--pill-bg)' }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => avatarInputRef.current?.click()}
                        className="relative group rounded-full w-12 h-12 p-0 border-0 overflow-hidden block cursor-pointer shrink-0"
                        title="更换头像"
                      >
                        <UserAvatar user={user} sizeClass="w-full h-full" textClass="text-base" />
                        <span className="absolute inset-0 rounded-full bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                          <Camera className="w-4 h-4" />
                        </span>
                      </button>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{user.username}</div>
                        <div style={{ color: 'var(--ink-muted)' }}>
                          {user.role === 'admin' ? '管理员' : '子账号'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            setAvatarDraftFile(f);
                            setAvatarEditorOpen(true);
                          }
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => avatarInputRef.current?.click()}
                        className="px-3 h-8 rounded-lg flex items-center gap-1.5 font-medium text-white cursor-pointer"
                        style={{ background: 'var(--brand-solid)' }}
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>{user.avatar ? '更换头像' : '上传头像'}</span>
                      </button>
                      {user.avatar && (
                        <button
                          type="button"
                          disabled={removingAvatar}
                          onClick={async () => {
                            setRemovingAvatar(true);
                            try {
                              await deleteAvatar();
                              setUsersList((prev) =>
                                prev.map((item) =>
                                  item.id === user.id ? { ...item, avatar: '' } : item,
                                ),
                              );
                            } catch (e) {
                              onToast((e as Error).message || '重置头像失败', true);
                            } finally {
                              setRemovingAvatar(false);
                            }
                          }}
                          className="px-2.5 h-8 rounded-lg cursor-pointer disabled:opacity-50 orbit-hover"
                          style={{ background: 'var(--pill-hover)', color: 'var(--ink-muted)' }}
                        >
                          恢复默认
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2 p-3 rounded-xl" style={{ background: 'var(--pill-bg)' }}>
                    <div className="font-medium">修改密码</div>
                    <div className="grid sm:grid-cols-3 gap-2">
                      <input
                        type="password"
                        placeholder="当前密码"
                        value={oldPass}
                        onChange={(e) => setOldPass(e.target.value)}
                        className="h-8 px-2.5 rounded-lg focus:outline-none"
                        style={inputStyle}
                      />
                      <input
                        type="password"
                        placeholder="新密码 (≥6位)"
                        value={newPass}
                        onChange={(e) => setNewPass(e.target.value)}
                        className="h-8 px-2.5 rounded-lg focus:outline-none"
                        style={inputStyle}
                      />
                      <input
                        type="password"
                        placeholder="确认新密码"
                        value={newPass2}
                        onChange={(e) => setNewPass2(e.target.value)}
                        className="h-8 px-2.5 rounded-lg focus:outline-none"
                        style={inputStyle}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={changingPass}
                      onClick={() => void handleChangePassword()}
                      className="px-4 h-8 rounded-lg font-medium text-white cursor-pointer disabled:opacity-50"
                      style={{ background: 'var(--brand-solid)' }}
                    >
                      {changingPass ? '保存中...' : '保存密码'}
                    </button>
                  </div>
                </section>

                <section
                  data-section="sec-account-token"
                  style={{ ...sectionHighlightStyle('sec-account-token'), borderColor: 'var(--glass-border)' }}
                  className="space-y-2 pt-4 border-t"
                >
                  <div className="font-medium text-sm">API Token</div>
                  <div className="flex items-center gap-2 p-2.5 rounded-xl" style={{ background: 'var(--pill-bg)' }}>
                    <code className="flex-1 font-mono truncate">
                      {user.api_token
                        ? showToken
                          ? user.api_token
                          : `${user.api_token.slice(0, 8)}••••••••••••••••••••`
                        : '未生成'}
                    </code>
                    <button
                      type="button"
                      onClick={() => setShowToken((v) => !v)}
                      className="p-1.5 rounded-lg orbit-hover cursor-pointer"
                    >
                      {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!user.api_token) {
                          onToast('暂未生成 API Token', true);
                          return;
                        }
                        void copyText(user.api_token, '已复制 API Token');
                      }}
                      className="px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer orbit-hover"
                      style={{ background: 'var(--pill-hover)' }}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>复制</span>
                    </button>
                    {!confirmRotate ? (
                      <button
                        type="button"
                        onClick={() => setConfirmRotate(true)}
                        className="px-2.5 py-1 rounded-lg cursor-pointer"
                        style={{ color: 'var(--warn)', background: 'rgba(251, 191, 36, 0.12)' }}
                      >
                        重置
                      </button>
                    ) : (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await onRotateToken();
                              setConfirmRotate(false);
                            } catch (e) {
                              onToast((e as Error).message || '重置 Token 失败', true);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg text-white cursor-pointer"
                          style={{ background: 'var(--danger)' }}
                        >
                          确认
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRotate(false)}
                          className="px-2 py-1 rounded-lg cursor-pointer"
                          style={{ background: 'var(--pill-hover)' }}
                        >
                          取消
                        </button>
                      </div>
                    )}
                  </div>
                </section>
              </>
            )}

            {tab === 'account.members' && user.role === 'admin' && (
              <>
                <section
                  data-section="sec-account-guest"
                  style={sectionHighlightStyle('sec-account-guest')}
                  className="space-y-2"
                >
                      <label
                        className="p-3 rounded-xl flex items-center justify-between gap-3 cursor-pointer"
                        style={{ background: 'var(--pill-bg)' }}
                      >
                        <div>
                          <div className="font-medium text-sm">允许游客访问</div>
                          <div style={{ color: 'var(--ink-muted)' }}>
                            未登录访客可查看公开组件
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={settings.allowGuest}
                          onChange={(e) => onUpdateSettings({ allowGuest: e.target.checked })}
                          className="w-4 h-4 accent-indigo-500 shrink-0"
                        />
                      </label>
                    </section>

                    <section
                      data-section="sec-account-users"
                      style={{ ...sectionHighlightStyle('sec-account-users'), borderColor: 'var(--glass-border)' }}
                      className="space-y-3 pt-4 border-t"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-sm flex items-center gap-1.5">
                          <UserPlus className="w-4 h-4" />
                          <span>子账号管理</span>
                        </span>
                        {loadingUsers && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      </div>

                      <div className="space-y-2">
                        {usersList.map((u) => {
                          const sc = u.share_scopes || BASE_EMPTY_SHARES;
                          return (
                            <div
                              key={u.id}
                              className="p-3 rounded-xl space-y-2"
                              style={{ background: 'var(--pill-bg)' }}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <UserAvatar user={u} sizeClass="w-6 h-6" textClass="text-[11px]" />
                                  <span className="font-medium truncate">{u.username}</span>
                                  <span className="kbd-chip shrink-0">
                                    {u.role === 'admin' ? '管理员' : '子账号'}
                                  </span>
                                </div>
                                {u.id !== user.id ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteUser(u)}
                                    className="px-2 py-1 rounded-lg orbit-hover cursor-pointer flex items-center gap-1"
                                    style={{ color: 'var(--danger)' }}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>删除</span>
                                  </button>
                                ) : (
                                  <span style={{ color: 'var(--ink-muted)' }}>当前</span>
                                )}
                              </div>

                              {u.role !== 'admin' && (
                                <div
                                  className="flex items-center gap-1.5 flex-wrap pt-2 border-t"
                                  style={{ borderColor: 'var(--glass-border)' }}
                                >
                                  <span style={{ color: 'var(--ink-muted)' }}>共享：</span>
                                  {sharingScopes.map(({ scopeKey, label }) => {
                                    const shortLabel =
                                      label.length > 8
                                        ? label.replace(/^共享(管理员|全局)?/, '').slice(0, 8)
                                        : label;
                                    const on = Boolean(sc[scopeKey]);
                                    return (
                                      <button
                                        key={scopeKey}
                                        type="button"
                                        title={label}
                                        onClick={() => void handleToggleUserShare(u, scopeKey)}
                                        className="px-2 py-0.5 rounded-md cursor-pointer transition-colors"
                                        style={{
                                          background: on ? 'var(--brand-solid)' : 'var(--track-bg)',
                                          color: on ? '#fff' : 'var(--ink-muted)',
                                        }}
                                      >
                                        {on ? `✓ ${shortLabel}` : shortLabel}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="p-3 rounded-xl space-y-2.5" style={{ background: 'var(--pill-bg)' }}>
                        <div className="font-medium">新建账号</div>
                        <div className="grid sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            placeholder="用户名 (≥2位)"
                            value={createUsername}
                            onChange={(e) => setCreateUsername(e.target.value)}
                            className="h-8 px-2.5 rounded-lg focus:outline-none"
                            style={inputStyle}
                          />
                          <input
                            type="password"
                            placeholder="密码 (≥6位)"
                            value={createPassword}
                            onChange={(e) => setCreatePassword(e.target.value)}
                            className="h-8 px-2.5 rounded-lg focus:outline-none"
                            style={inputStyle}
                          />
                          <OrbitSelect
                            size="sm"
                            value={createRole}
                            options={ROLE_OPTIONS}
                            onChange={(v) => setCreateRole(v as 'user' | 'admin')}
                            className="w-full"
                            ariaLabel="账号角色"
                          />
                        </div>

                        {createRole !== 'admin' && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span style={{ color: 'var(--ink-muted)' }}>共享：</span>
                            {sharingScopes.map(({ scopeKey, label }) => {
                              const shortLabel =
                                label.length > 8
                                  ? label.replace(/^共享(管理员|全局)?/, '').slice(0, 8)
                                  : label;
                              const on = Boolean(createShares[scopeKey]);
                              return (
                                <button
                                  key={scopeKey}
                                  type="button"
                                  title={label}
                                  onClick={() =>
                                    setCreateShares((prev) => ({
                                      ...prev,
                                      [scopeKey]: !prev[scopeKey],
                                    }))
                                  }
                                  className="px-2 py-0.5 rounded-md cursor-pointer transition-colors"
                                  style={{
                                    background: on ? 'var(--brand-solid)' : 'var(--track-bg)',
                                    color: on ? '#fff' : 'var(--ink-muted)',
                                  }}
                                >
                                  {on ? `✓ ${shortLabel}` : shortLabel}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <button
                          type="button"
                          disabled={creatingUser}
                          onClick={() => void handleCreateUser()}
                          className="px-4 h-8 rounded-lg font-medium text-white cursor-pointer disabled:opacity-50"
                          style={{ background: 'var(--brand-solid)' }}
                        >
                          {creatingUser ? '创建中...' : '创建'}
                        </button>
                      </div>
                    </section>
              </>
            )}

            {tab === 'about' && (
              <section
                data-section="sec-about"
                style={sectionHighlightStyle('sec-about')}
                className="space-y-4"
              >
                <div
                  className="p-4 rounded-2xl flex flex-col sm:flex-row items-center gap-4"
                  style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
                >
                  <img
                    src="/apple-touch-icon.png"
                    alt="Orbit"
                    className="w-16 h-16 rounded-2xl shrink-0 shadow-md"
                  />
                  <div className="min-w-0 flex-1 text-center sm:text-left space-y-1.5">
                    <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                      <h3 className="text-base font-semibold leading-none">Orbit · 星轨</h3>
                      <span className="kbd-chip font-mono" style={{ color: 'var(--brand)' }}>
                        v{host.appVersion}
                      </span>
                      <span className="kbd-chip font-mono">Apache-2.0</span>
                      <span className="kbd-chip font-mono">Go + SQLite · React</span>
                    </div>
                    <p className="leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                      轻量化自托管个人桌面与跨端协作工作台，单一二进制运行，低内存占用。
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="font-medium text-sm flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4" style={{ color: 'var(--brand)' }} />
                    <span>核心特性</span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {[
                      { title: '核心 + 轻量组件', desc: '五大核心模块与可插拔轻量扩展，统一权限与全局样式管理。' },
                      { title: '三网自适应导航', desc: 'LAN / Tailscale / WAN 智能路由切换，支持书签导入。' },
                      { title: '定向剪贴板与快传', desc: '跨端定向推送、WebRTC P2P 直传、阅后即焚与文件管理。' },
                      { title: '自由桌面与日夜模式', desc: '自由拖拽排版、无卡片样式、全局日夜切换与多账号隔离。' },
                    ].map((feat) => (
                      <div
                        key={feat.title}
                        className="p-3 rounded-xl space-y-1"
                        style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
                      >
                        <div className="font-medium">{feat.title}</div>
                        <div className="leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                          {feat.desc}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div
                  className="space-y-2.5 pt-4 border-t"
                  style={{ borderColor: 'var(--glass-border)' }}
                >
                  <div className="font-medium text-sm">项目链接</div>
                  <div className="space-y-1.5">
                    <div
                      className="p-3 rounded-xl flex items-center justify-between gap-2 flex-wrap"
                      style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
                    >
                      <div className="min-w-0">
                        <div className="font-medium">GitHub 仓库</div>
                        <a
                          href="https://github.com/MIKU-N/Orbit"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono hover:underline break-all"
                          style={{ color: 'var(--brand)' }}
                        >
                          https://github.com/MIKU-N/Orbit
                        </a>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void copyText('https://github.com/MIKU-N/Orbit', '已复制项目地址')}
                          className="px-2.5 h-7 rounded-lg flex items-center gap-1 cursor-pointer orbit-hover"
                          style={{ background: 'var(--pill-hover)' }}
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>复制</span>
                        </button>
                        <a
                          href="https://github.com/MIKU-N/Orbit"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 h-7 rounded-lg text-white font-medium flex items-center gap-1"
                          style={{ background: 'var(--brand-solid)' }}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>访问</span>
                        </a>
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-3 gap-2">
                      {[
                        { label: 'Issues', url: 'https://github.com/MIKU-N/Orbit/issues', sub: '反馈与建议' },
                        { label: 'GHCR', url: 'https://github.com/MIKU-N/Orbit/pkgs/container/orbit', sub: 'Docker 镜像' },
                        { label: 'License', url: 'https://github.com/MIKU-N/Orbit/blob/main/LICENSE', sub: 'Apache-2.0' },
                      ].map((link) => (
                        <a
                          key={link.url}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-2.5 rounded-xl flex items-center justify-between gap-2 orbit-hover transition-colors"
                          style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{link.label}</div>
                            <div className="truncate" style={{ color: 'var(--ink-muted)' }}>
                              {link.sub}
                            </div>
                          </div>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        </a>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      </CenteredModal>

      <CenteredModal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        zIndexClass="z-[60]"
        panelClassName="w-full max-w-md p-5 space-y-3.5 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            {editingLinkIdx !== null ? '编辑页脚链接' : '添加页脚链接'}
          </h3>
          <button
            type="button"
            onClick={() => setLinkModalOpen(false)}
            className="p-1 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          <input
            type="text"
            autoFocus
            value={linkDraft.label}
            onChange={(e) => setLinkDraft((p) => ({ ...p, label: e.target.value }))}
            placeholder="链接名称"
            className="w-full h-8 px-2.5 rounded-lg focus:outline-none"
            style={inputStyle}
          />
          <input
            type="text"
            value={linkDraft.url}
            onChange={(e) => setLinkDraft((p) => ({ ...p, url: e.target.value }))}
            placeholder="https://..."
            className="w-full h-8 px-2.5 rounded-lg font-mono focus:outline-none"
            style={inputStyle}
          />
          <IconPicker
            compact
            icon={linkDraft.icon || ''}
            color="#6366f1"
            title={linkDraft.label || 'L'}
            fetchTargetUrl={linkDraft.url}
            onChangeIcon={(icon) => setLinkDraft((p) => ({ ...p, icon }))}
            onToast={onToast}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setLinkModalOpen(false)}
            className="h-8 px-3 rounded-lg inline-flex items-center justify-center cursor-pointer"
            style={{ background: 'var(--pill-hover)' }}
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSaveFooterLinkModal}
            className="h-8 px-4 rounded-lg text-white font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
            style={{ background: 'var(--brand-solid)' }}
          >
            <Check className="w-3.5 h-3.5" />
            <span>{editingLinkIdx !== null ? '保存' : '添加'}</span>
          </button>
        </div>
      </CenteredModal>

      <AvatarEditorModal
        open={avatarEditorOpen}
        initialFile={avatarDraftFile}
        onClose={() => {
          setAvatarEditorOpen(false);
          setAvatarDraftFile(null);
        }}
        onSave={async (file) => {
          await uploadAvatar(file);
          if (user.role === 'admin') {
            void api
              .listUsers()
              .then((res) => setUsersList(res.users))
              .catch(() => {});
          }
        }}
        onToast={onToast}
      />
    </>
  );
}
