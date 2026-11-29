import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  FolderInput,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useOrbitHost } from '../../sdk/host';
import {
  AppIcon,
  CenteredModal,
  IconPicker,
  OrbitSelect,
  getBookmarkActiveUrl,
} from '../../sdk/primitives';
import type { Bookmark } from '../../types';
import type { SettingsPanelProps } from '../../sdk/types';

interface BookmarkDraft {
  title: string;
  description: string;
  group_id: number;
  lan_url: string;
  ts_url: string;
  wan_url: string;
  icon: string;
  color: string;
}

function emptyDraft(defaultGroupId: number): BookmarkDraft {
  return {
    title: '',
    description: '',
    group_id: defaultGroupId,
    lan_url: '',
    ts_url: '',
    wan_url: '',
    icon: 'globe',
    color: '#6366f1',
  };
}

function draftFromBookmark(bm: Bookmark): BookmarkDraft {
  return {
    title: bm.title,
    description: bm.description || '',
    group_id: bm.group_id,
    lan_url: bm.lan_url || '',
    ts_url: bm.ts_url || '',
    wan_url: bm.wan_url || '',
    icon: bm.icon || 'globe',
    color: bm.color || '#6366f1',
  };
}

export function BookmarksSettingsPanel({ highlightSection }: SettingsPanelProps) {
  const host = useOrbitHost();
  const {
    settings,
    updateSettings,
    bookmarks,
    bookmarkGroups: groups,
    zone,
    createGroup,
    updateGroup,
    deleteGroup,
    saveBookmark,
    deleteBookmark,
    batchDeleteBookmarks,
    batchMoveBookmarks,
    importBrowserBookmarks,
    importSunPanel,
    toast,
  } = host;

  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<number | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<number | null>(null);

  const [listExpanded, setListExpanded] = useState(true);
  const [filterGroupId, setFilterGroupId] = useState<number | 'all'>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [moveTargetGroupId, setMoveTargetGroupId] = useState<number>(0);

  const [creatingNew, setCreatingNew] = useState(false);
  const [newDraft, setNewDraft] = useState<BookmarkDraft>(() => emptyDraft(0));
  const [savingNew, setSavingNew] = useState(false);

  const [editingBookmarkId, setEditingBookmarkId] = useState<number | null>(null);
  const [cachedModalBookmark, setCachedModalBookmark] = useState<Bookmark | null>(null);
  const [editDraft, setEditDraft] = useState<BookmarkDraft | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const [importTab, setImportTab] = useState<'sunpanel' | 'browser'>('sunpanel');
  const [browserHtml, setBrowserHtml] = useState('');
  const [browserGroupName, setBrowserGroupName] = useState('浏览器书签');
  const [importingBrowser, setImportingBrowser] = useState(false);
  const [sunPanelText, setSunPanelText] = useState('');
  const [importingSunPanel, setImportingSunPanel] = useState(false);

  const ownGroups = useMemo(() => groups.filter((g) => !g.shared), [groups]);
  const groupNameMap = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);
  const groupCountMap = useMemo(() => {
    const counts = new Map<number, number>();
    for (const bm of bookmarks) {
      counts.set(bm.group_id, (counts.get(bm.group_id) || 0) + 1);
    }
    return counts;
  }, [bookmarks]);

  const ownGroupOptions = useMemo(
    () => ownGroups.map((g) => ({ value: String(g.id), label: g.name })),
    [ownGroups],
  );

  const filterGroupOptions = useMemo(
    () => [
      { value: 'all', label: `全部分组 (${bookmarks.length})` },
      ...groups.map((g) => ({
        value: String(g.id),
        label: `${g.name} (${groupCountMap.get(g.id) || 0})`,
      })),
    ],
    [bookmarks.length, groupCountMap, groups],
  );

  useEffect(() => {
    if (
      ownGroups.length > 0 &&
      (!moveTargetGroupId || !ownGroups.some((g) => g.id === moveTargetGroupId))
    ) {
      setMoveTargetGroupId(ownGroups[0].id);
    }
  }, [ownGroups, moveTargetGroupId]);

  useEffect(() => {
    if (filterGroupId !== 'all' && !groups.some((g) => g.id === filterGroupId)) {
      setFilterGroupId('all');
    }
  }, [filterGroupId, groups]);

  useEffect(() => {
    const ownIdSet = new Set(bookmarks.filter((b) => !b.shared).map((b) => b.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<number>();
      for (const id of prev) {
        if (ownIdSet.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
    if (editingBookmarkId !== null && !bookmarks.some((b) => b.id === editingBookmarkId)) {
      setEditingBookmarkId(null);
      setEditDraft(null);
    }
  }, [bookmarks, editingBookmarkId]);

  const filteredBookmarks = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return bookmarks.filter((bm) => {
      if (filterGroupId !== 'all' && bm.group_id !== filterGroupId) return false;
      if (!q) return true;
      const gName = (groupNameMap.get(bm.group_id) || '').toLowerCase();
      return (
        bm.title.toLowerCase().includes(q) ||
        (bm.description || '').toLowerCase().includes(q) ||
        (bm.lan_url || '').toLowerCase().includes(q) ||
        (bm.ts_url || '').toLowerCase().includes(q) ||
        (bm.wan_url || '').toLowerCase().includes(q) ||
        gName.includes(q)
      );
    });
  }, [bookmarks, filterGroupId, searchText, groupNameMap]);

  const filteredOwnBookmarks = useMemo(
    () => filteredBookmarks.filter((b) => !b.shared),
    [filteredBookmarks],
  );

  const allFilteredOwnSelected =
    filteredOwnBookmarks.length > 0 &&
    filteredOwnBookmarks.every((b) => selectedIds.has(b.id));

  const toggleSelectAllFiltered = () => {
    setConfirmBatchDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredOwnSelected) {
        for (const bm of filteredOwnBookmarks) next.delete(bm.id);
      } else {
        for (const bm of filteredOwnBookmarks) next.add(bm.id);
      }
      return next;
    });
  };

  const toggleSelectBookmark = (id: number) => {
    setConfirmBatchDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openBookmarkModal = (bm: Bookmark) => {
    setCreatingNew(false);
    setCachedModalBookmark(bm);
    setEditingBookmarkId(bm.id);
    setEditDraft(bm.shared ? null : draftFromBookmark(bm));
  };

  const closeBookmarkEditModal = () => {
    setEditingBookmarkId(null);
  };

  const handleStartCreate = () => {
    setListExpanded(true);
    setEditingBookmarkId(null);
    const defaultGid =
      filterGroupId !== 'all' && ownGroups.some((g) => g.id === filterGroupId)
        ? filterGroupId
        : ownGroups[0]?.id || 0;
    setNewDraft(emptyDraft(defaultGid));
    setCreatingNew(true);
  };

  const handleCreateGroup = async () => {
    const name = newGroupName.trim();
    if (!name) {
      toast('请输入分组名称', true);
      return;
    }
    try {
      await createGroup(name);
      setNewGroupName('');
    } catch (e) {
      toast((e as Error).message || '新建分组失败', true);
    }
  };

  const handleRenameGroup = async (id: number) => {
    const name = editingGroupName.trim();
    if (!name) {
      toast('分组名称不能为空', true);
      return;
    }
    try {
      await updateGroup(id, name);
      setEditingGroupId(null);
    } catch (e) {
      toast((e as Error).message || '重命名分组失败', true);
    }
  };

  const handleDeleteGroupSafe = async (id: number) => {
    try {
      await deleteGroup(id);
      setConfirmDeleteGroupId(null);
    } catch (e) {
      toast((e as Error).message || '删除分组失败', true);
    }
  };

  const handleCreateBookmark = async () => {
    if (!newDraft.title.trim()) {
      toast('请填写书签名称', true);
      return;
    }
    setSavingNew(true);
    try {
      await saveBookmark({
        group_id: newDraft.group_id || ownGroups[0]?.id || 0,
        title: newDraft.title.trim(),
        description: newDraft.description.trim(),
        lan_url: newDraft.lan_url.trim(),
        ts_url: newDraft.ts_url.trim(),
        wan_url: newDraft.wan_url.trim(),
        icon: newDraft.icon.trim() || 'globe',
        color: newDraft.color || '#6366f1',
      });
      setCreatingNew(false);
    } catch (e) {
      toast((e as Error).message || '添加书签失败', true);
    } finally {
      setSavingNew(false);
    }
  };

  const handleSaveEdit = async (bmId: number) => {
    if (!editDraft || !editDraft.title.trim()) {
      toast('请填写书签名称', true);
      return;
    }
    setSavingEdit(true);
    try {
      await saveBookmark(
        {
          group_id: editDraft.group_id || ownGroups[0]?.id || 0,
          title: editDraft.title.trim(),
          description: editDraft.description.trim(),
          lan_url: editDraft.lan_url.trim(),
          ts_url: editDraft.ts_url.trim(),
          wan_url: editDraft.wan_url.trim(),
          icon: editDraft.icon.trim() || 'globe',
          color: editDraft.color || '#6366f1',
        },
        bmId,
      );
      setEditingBookmarkId(null);
      setEditDraft(null);
    } catch (e) {
      toast((e as Error).message || '更新书签失败', true);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleBatchDelete = async () => {
    if (selectedIds.size === 0) return;
    setBatchBusy(true);
    try {
      await batchDeleteBookmarks(Array.from(selectedIds));
      setSelectedIds(new Set());
      setConfirmBatchDelete(false);
    } catch (e) {
      toast((e as Error).message || '批量删除失败', true);
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchMove = async () => {
    if (selectedIds.size === 0 || !moveTargetGroupId) return;
    setBatchBusy(true);
    try {
      await batchMoveBookmarks(Array.from(selectedIds), moveTargetGroupId);
      setSelectedIds(new Set());
    } catch (e) {
      toast((e as Error).message || '批量移动失败', true);
    } finally {
      setBatchBusy(false);
    }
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

  const inputStyle: React.CSSProperties = {
    background: 'var(--input-bg)',
    border: '1px solid var(--glass-border)',
    color: 'var(--ink)',
  };

  const renderDraftForm = (
    draft: BookmarkDraft,
    setDraft: (next: BookmarkDraft) => void,
    saving: boolean,
    submitLabel: string,
    onSubmit: () => void,
    onCancel: () => void,
  ) => {
    const fetchTargetUrl = draft.lan_url.trim() || draft.ts_url.trim() || draft.wan_url.trim();
    return (
      <div className="space-y-2.5">
        <div className="grid sm:grid-cols-2 gap-2">
          <input
            type="text"
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            placeholder="名称 *"
            className="h-8 px-2.5 rounded-lg focus:outline-none"
            style={inputStyle}
          />
          <OrbitSelect
            size="sm"
            value={String(draft.group_id)}
            options={ownGroupOptions}
            onChange={(v) => setDraft({ ...draft, group_id: Number(v) })}
            className="w-full"
            ariaLabel="所属分组"
          />
        </div>

        <input
          type="text"
          value={draft.description}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          placeholder="备注 (可选)"
          className="w-full h-8 px-2.5 rounded-lg focus:outline-none"
          style={inputStyle}
        />

        <div className="space-y-2">
          <input
            type="text"
            value={draft.lan_url}
            onChange={(e) => setDraft({ ...draft, lan_url: e.target.value })}
            placeholder="内网 URL (LAN)"
            className="w-full h-8 px-2.5 rounded-lg font-mono focus:outline-none"
            style={inputStyle}
          />
          <input
            type="text"
            value={draft.ts_url}
            onChange={(e) => setDraft({ ...draft, ts_url: e.target.value })}
            placeholder="Tailscale URL (可选)"
            className="w-full h-8 px-2.5 rounded-lg font-mono focus:outline-none"
            style={inputStyle}
          />
          <input
            type="text"
            value={draft.wan_url}
            onChange={(e) => setDraft({ ...draft, wan_url: e.target.value })}
            placeholder="外网 URL (WAN)"
            className="w-full h-8 px-2.5 rounded-lg font-mono focus:outline-none"
            style={inputStyle}
          />
        </div>

        <IconPicker
          compact
          icon={draft.icon}
          color={draft.color}
          title={draft.title || 'B'}
          fetchTargetUrl={fetchTargetUrl}
          onChangeIcon={(icon) => setDraft({ ...draft, icon })}
          onChangeColor={(color) => setDraft({ ...draft, color })}
          onToast={toast}
        />

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="h-8 px-3 rounded-lg inline-flex items-center justify-center cursor-pointer"
            style={{ background: 'var(--pill-hover)' }}
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving || !draft.title.trim()}
            onClick={onSubmit}
            className="h-8 px-3.5 rounded-lg font-medium text-white inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
            style={{ background: 'var(--brand-solid)' }}
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{saving ? '保存中...' : submitLabel}</span>
          </button>
        </div>
      </div>
    );
  };

  const editingBookmark =
    editingBookmarkId !== null ? bookmarks.find((b) => b.id === editingBookmarkId) || null : null;
  const activeModalBookmark = editingBookmark || cachedModalBookmark;

  return (
    <>
      <section data-section="sec-bm-view" style={sectionHighlightStyle('sec-bm-view')} className="space-y-3">
        <div className="font-medium text-sm">展示样式</div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => updateSettings({ dockStyle: 'card' })}
            className="p-2.5 rounded-xl text-left cursor-pointer transition-all space-y-2"
            style={{
              background: settings.dockStyle === 'card' ? 'rgba(99, 102, 241, 0.16)' : 'var(--pill-bg)',
              border:
                settings.dockStyle === 'card'
                  ? '1.5px solid var(--brand)'
                  : '1px solid var(--glass-border)',
            }}
          >
            <div className="grid grid-cols-2 gap-1.5">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="p-1.5 rounded-lg flex items-center gap-1.5"
                  style={{ background: 'var(--code-bg)', border: '1px solid var(--glass-border)' }}
                >
                  <span
                    className="w-4 h-4 rounded shrink-0"
                    style={{ background: idx % 2 === 0 ? 'var(--brand-solid)' : 'var(--ok)', opacity: 0.8 }}
                  />
                  <div className="flex-1 space-y-1 min-w-0">
                    <div className="h-1.5 rounded-full w-4/5" style={{ background: 'var(--ink)', opacity: 0.6 }} />
                    <div className="h-1 rounded-full w-3/5" style={{ background: 'var(--ink-muted)', opacity: 0.4 }} />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between px-0.5">
              <span className="font-medium leading-4">卡片视图</span>
              <span className="text-[11px] leading-4" style={{ color: 'var(--ink-muted)' }}>
                图标 + 简介
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => updateSettings({ dockStyle: 'icon' })}
            className="p-2.5 rounded-xl text-left cursor-pointer transition-all space-y-2"
            style={{
              background: settings.dockStyle === 'icon' ? 'rgba(99, 102, 241, 0.16)' : 'var(--pill-bg)',
              border:
                settings.dockStyle === 'icon'
                  ? '1.5px solid var(--brand)'
                  : '1px solid var(--glass-border)',
            }}
          >
            <div className="grid grid-cols-4 gap-1.5 py-0.5">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="flex flex-col items-center gap-1">
                  <span
                    className="w-7 h-7 rounded-lg"
                    style={{ background: idx % 2 === 0 ? 'var(--brand-solid)' : 'var(--ok)', opacity: 0.8 }}
                  />
                  <span className="h-1 w-6 rounded-full" style={{ background: 'var(--ink)', opacity: 0.55 }} />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between px-0.5">
              <span className="font-medium leading-4">图标视图</span>
              <span className="text-[11px] leading-4" style={{ color: 'var(--ink-muted)' }}>
                紧凑网格
              </span>
            </div>
          </button>
        </div>

        <div className="space-y-2 pt-1">
          <div style={{ color: 'var(--ink-muted)' }}>分组管理</div>
          <div className="flex flex-wrap gap-1.5">
            {groups.map((g) => {
              const count = groupCountMap.get(g.id) || 0;
              const isRenaming = editingGroupId === g.id;
              const isConfirmingDelete = confirmDeleteGroupId === g.id;

              if (isRenaming) {
                return (
                  <div
                    key={g.id}
                    className="px-2 py-0.5 rounded-full flex items-center gap-1"
                    style={{ background: 'var(--pill-bg)', border: '1px solid var(--brand)' }}
                  >
                    <input
                      type="text"
                      value={editingGroupName}
                      autoFocus
                      onChange={(e) => setEditingGroupName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleRenameGroup(g.id);
                        else if (e.key === 'Escape') setEditingGroupId(null);
                      }}
                      className="w-24 bg-transparent focus:outline-none text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRenameGroup(g.id)}
                      className="p-0.5 cursor-pointer"
                      style={{ color: 'var(--ok)' }}
                      title="保存"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingGroupId(null)}
                      className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={g.id}
                  className="px-2.5 py-1 rounded-full flex items-center gap-1.5"
                  style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
                >
                  <span>{g.name}</span>
                  <span className="font-mono text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                    {count}
                  </span>
                  {g.shared ? (
                    <span style={{ color: 'var(--brand)' }}>(共享)</span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteGroupId(null);
                          setEditingGroupId(g.id);
                          setEditingGroupName(g.name);
                        }}
                        className="opacity-55 hover:opacity-100 cursor-pointer"
                        title="重命名"
                      >
                        <Pencil className="w-2.5 h-2.5" />
                      </button>
                      {ownGroups.length > 1 &&
                        (isConfirmingDelete ? (
                          <button
                            type="button"
                            onClick={() => void handleDeleteGroupSafe(g.id)}
                            className="px-1.5 py-0.5 rounded-full text-[10px] text-white cursor-pointer"
                            style={{ background: 'var(--danger)' }}
                          >
                            确认删
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (count > 0) setConfirmDeleteGroupId(g.id);
                              else void handleDeleteGroupSafe(g.id);
                            }}
                            className="opacity-60 hover:opacity-100 hover:text-red-400 cursor-pointer"
                            title="删除分组"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        ))}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateGroup();
              }}
              placeholder="新建分组名称..."
              className="flex-1 h-8 px-2.5 rounded-lg focus:outline-none"
              style={inputStyle}
            />
            <button
              type="button"
              onClick={() => void handleCreateGroup()}
              className="px-3 h-8 rounded-lg cursor-pointer orbit-hover"
              style={{ background: 'var(--pill-hover)' }}
            >
              + 新建
            </button>
          </div>
        </div>
      </section>

      <section
        data-section="sec-bm-list"
        style={{ ...sectionHighlightStyle('sec-bm-list'), borderColor: 'var(--glass-border)' }}
        className="space-y-3 pt-4 border-t"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setListExpanded((v) => !v)}
            className="flex items-center gap-2 cursor-pointer text-left"
          >
            <span className="font-medium text-sm">书签列表</span>
            <span className="kbd-chip font-mono">{bookmarks.length}</span>
            {listExpanded ? (
              <ChevronUp className="w-4 h-4 opacity-70" />
            ) : (
              <ChevronDown className="w-4 h-4 opacity-70" />
            )}
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleStartCreate}
              className="px-2.5 h-7 rounded-lg text-white font-medium inline-flex items-center justify-center gap-1 leading-none cursor-pointer"
              style={{ background: 'var(--brand-solid)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新增</span>
            </button>
            <button
              type="button"
              onClick={() => setListExpanded((v) => !v)}
              className="px-2.5 h-7 rounded-lg inline-flex items-center justify-center leading-none cursor-pointer orbit-hover"
              style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
            >
              {listExpanded ? '收起' : '展开'}
            </button>
          </div>
        </div>

        {listExpanded && (
          <div className="space-y-2.5">
            <div className="grid sm:grid-cols-5 gap-2">
              <OrbitSelect
                size="sm"
                value={filterGroupId === 'all' ? 'all' : String(filterGroupId)}
                options={filterGroupOptions}
                onChange={(val) => setFilterGroupId(val === 'all' ? 'all' : Number(val))}
                className="sm:col-span-2 w-full"
                ariaLabel="按分组筛选"
              />

              <div className="sm:col-span-3 relative">
                <Search
                  className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--ink-muted)' }}
                />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="搜索书签..."
                  className="w-full h-8 pl-8 pr-7 rounded-lg focus:outline-none"
                  style={inputStyle}
                />
                {searchText && (
                  <button
                    type="button"
                    onClick={() => setSearchText('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {filteredOwnBookmarks.length > 0 && (
              <div
                className="px-3 py-2 rounded-xl flex items-center justify-between gap-2 flex-wrap"
                style={{ background: 'var(--pill-bg)' }}
              >
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allFilteredOwnSelected}
                    onChange={toggleSelectAllFiltered}
                  />
                  <span>
                    全选 ({filteredOwnBookmarks.length})
                    {selectedIds.size > 0 && (
                      <span className="ml-1.5 font-medium" style={{ color: 'var(--brand)' }}>
                        · 已选 {selectedIds.size}
                      </span>
                    )}
                  </span>
                </label>

                {selectedIds.size > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {ownGroups.length > 1 && (
                      <div className="flex items-center gap-1">
                        <OrbitSelect
                          size="xs"
                          value={String(moveTargetGroupId)}
                          options={ownGroupOptions}
                          onChange={(v) => setMoveTargetGroupId(Number(v))}
                          className="w-28"
                          ariaLabel="目标分组"
                        />
                        <button
                          type="button"
                          disabled={batchBusy}
                          onClick={() => void handleBatchMove()}
                          className="h-7 px-2.5 rounded-lg flex items-center gap-1 cursor-pointer disabled:opacity-50 orbit-hover"
                          style={{ background: 'var(--pill-hover)' }}
                        >
                          <FolderInput className="w-3.5 h-3.5" />
                          <span>移动</span>
                        </button>
                      </div>
                    )}

                    {!confirmBatchDelete ? (
                      <button
                        type="button"
                        disabled={batchBusy}
                        onClick={() => setConfirmBatchDelete(true)}
                        className="h-7 px-2.5 rounded-lg flex items-center gap-1 font-medium cursor-pointer disabled:opacity-50"
                        style={{ background: 'rgba(248, 113, 113, 0.16)', color: 'var(--danger)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>删除 ({selectedIds.size})</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={batchBusy}
                          onClick={() => void handleBatchDelete()}
                          className="h-7 px-2.5 rounded-lg flex items-center gap-1 text-white font-medium cursor-pointer disabled:opacity-50"
                          style={{ background: 'var(--danger)' }}
                        >
                          {batchBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span>确认</span>
                        </button>
                        <button
                          type="button"
                          disabled={batchBusy}
                          onClick={() => setConfirmBatchDelete(false)}
                          className="h-7 px-2 rounded-lg cursor-pointer"
                          style={{ background: 'var(--pill-hover)' }}
                        >
                          取消
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {filteredBookmarks.length === 0 ? (
              <div
                className="p-5 rounded-xl text-center"
                style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
              >
                {bookmarks.length === 0 ? '暂无书签' : '没有匹配的书签'}
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-0.5">
                {filteredBookmarks.map((bm) => {
                  const isEditing = editingBookmarkId === bm.id;
                  const isSelected = selectedIds.has(bm.id);
                  const activeUrl =
                    getBookmarkActiveUrl(bm, zone) || bm.lan_url || bm.ts_url || bm.wan_url;
                  const groupLabel = groupNameMap.get(bm.group_id) || '默认';

                  return (
                    <div
                      key={bm.id}
                      className="rounded-xl transition-colors"
                      style={{
                        background: isEditing ? 'var(--pill-hover)' : 'var(--pill-bg)',
                        border: isSelected
                          ? '1px solid var(--brand)'
                          : '1px solid var(--glass-border)',
                      }}
                    >
                      <div className="px-2.5 py-2 flex items-center gap-2">
                        <input
                          type="checkbox"
                          disabled={Boolean(bm.shared)}
                          checked={isSelected}
                          onChange={() => toggleSelectBookmark(bm.id)}
                        />

                        <button
                          type="button"
                          onClick={() => openBookmarkModal(bm)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <AppIcon
                            icon={bm.icon}
                            title={bm.title}
                            color={bm.color || '#6366f1'}
                            boxClass="w-8 h-8"
                            iconClass="w-3.5 h-3.5"
                            roundedClass="rounded-lg"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium truncate max-w-[180px] leading-snug">
                                {bm.title}
                              </span>
                              <span
                                className="inline-flex items-center justify-center px-1.5 py-[3px] rounded text-[10px] leading-none shrink-0"
                                style={{ background: 'var(--track-bg)', color: 'var(--ink-muted)' }}
                              >
                                {groupLabel}
                              </span>
                              {bm.shared && (
                                <span
                                  className="inline-flex items-center justify-center px-1.5 py-[3px] rounded text-[10px] leading-none shrink-0"
                                  style={{ background: 'rgba(99, 102, 241, 0.16)', color: 'var(--brand)' }}
                                >
                                  共享
                                </span>
                              )}
                              {bm.lan_url && (
                                <span
                                  className="inline-flex items-center px-1 text-[10px] font-mono leading-none"
                                  style={{ color: 'var(--ok)' }}
                                >
                                  LAN
                                </span>
                              )}
                              {bm.ts_url && (
                                <span
                                  className="inline-flex items-center px-1 text-[10px] font-mono leading-none"
                                  style={{ color: 'var(--brand)' }}
                                >
                                  TS
                                </span>
                              )}
                              {bm.wan_url && (
                                <span
                                  className="inline-flex items-center px-1 text-[10px] font-mono leading-none"
                                  style={{ color: 'var(--warn)' }}
                                >
                                  WAN
                                </span>
                              )}
                            </div>
                            <div
                              className="font-mono truncate mt-0.5 leading-snug"
                              style={{ color: 'var(--ink-muted)' }}
                            >
                              {activeUrl ? activeUrl.replace(/^https?:\/\//, '') : '未设置地址'}
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          {activeUrl && (
                            <a
                              href={activeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded-lg orbit-hover opacity-75 hover:opacity-100 inline-flex items-center justify-center"
                              title="打开"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => openBookmarkModal(bm)}
                            className="p-1.5 rounded-lg orbit-hover inline-flex items-center justify-center cursor-pointer"
                            style={{ color: isEditing ? 'var(--brand)' : undefined }}
                            title={bm.shared ? '查看详情' : '编辑'}
                          >
                            {bm.shared ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <Pencil className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {!bm.shared &&
                            (confirmDeleteId === bm.id ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await deleteBookmark(bm.id);
                                    setConfirmDeleteId(null);
                                  } catch (e) {
                                    toast((e as Error).message || '删除书签失败', true);
                                  }
                                }}
                                className="h-7 px-2 rounded-lg text-[11px] leading-none text-white inline-flex items-center justify-center cursor-pointer"
                                style={{ background: 'var(--danger)' }}
                              >
                                确认
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(bm.id)}
                                className="p-1.5 rounded-lg orbit-hover inline-flex items-center justify-center cursor-pointer"
                                style={{ color: 'var(--danger)' }}
                                title="删除"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      <section
        data-section="sec-bm-import"
        style={{ ...sectionHighlightStyle('sec-bm-import'), borderColor: 'var(--glass-border)' }}
        className="space-y-3 pt-4 border-t"
      >
        <div className="flex items-center justify-between flex-wrap gap-2">
          <span className="font-medium text-sm">导入书签</span>
          <div className="flex rounded-lg p-0.5" style={{ background: 'var(--pill-bg)' }}>
            <button
              type="button"
              onClick={() => setImportTab('sunpanel')}
              className="px-2.5 py-1 rounded-md cursor-pointer"
              style={{
                background: importTab === 'sunpanel' ? 'var(--brand-solid)' : 'transparent',
                color: importTab === 'sunpanel' ? '#fff' : 'var(--ink-muted)',
              }}
            >
              Sun-Panel JSON
            </button>
            <button
              type="button"
              onClick={() => setImportTab('browser')}
              className="px-2.5 py-1 rounded-md cursor-pointer"
              style={{
                background: importTab === 'browser' ? 'var(--brand-solid)' : 'transparent',
                color: importTab === 'browser' ? '#fff' : 'var(--ink-muted)',
              }}
            >
              浏览器 HTML
            </button>
          </div>
        </div>

        {importTab === 'sunpanel' ? (
          <div className="space-y-2.5 p-3 rounded-xl" style={{ background: 'var(--pill-bg)' }}>
            <textarea
              rows={4}
              value={sunPanelText}
              onChange={(e) => setSunPanelText(e.target.value)}
              placeholder="粘贴 Sun-Panel 导出的 JSON 内容..."
              className="w-full p-2.5 rounded-lg font-mono focus:outline-none resize-none"
              style={inputStyle}
            />
            <div className="flex items-center justify-between gap-2">
              <label className="cursor-pointer hover:underline" style={{ color: 'var(--brand)' }}>
                选择 .json 文件
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void f.text().then(setSunPanelText);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                disabled={importingSunPanel || !sunPanelText.trim()}
                onClick={async () => {
                  setImportingSunPanel(true);
                  try {
                    const ok = await importSunPanel(sunPanelText);
                    if (ok) setSunPanelText('');
                  } finally {
                    setImportingSunPanel(false);
                  }
                }}
                className="px-4 h-8 rounded-lg text-white font-medium cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--brand-solid)' }}
              >
                {importingSunPanel ? '导入中...' : '开始导入'}
              </button>
            </div>
          </div>
        ) : (
          <div className="p-3 rounded-xl space-y-2.5" style={{ background: 'var(--pill-bg)' }}>
            <div className="grid sm:grid-cols-3 gap-2 items-center">
              <span style={{ color: 'var(--ink-muted)' }}>目标分组</span>
              <input
                type="text"
                value={browserGroupName}
                onChange={(e) => setBrowserGroupName(e.target.value)}
                placeholder="浏览器书签"
                className="sm:col-span-2 h-8 px-2.5 rounded-lg focus:outline-none"
                style={inputStyle}
              />
            </div>
            <textarea
              rows={4}
              value={browserHtml}
              onChange={(e) => setBrowserHtml(e.target.value)}
              placeholder="粘贴浏览器导出的书签 HTML..."
              className="w-full p-2.5 rounded-lg font-mono focus:outline-none resize-none"
              style={inputStyle}
            />
            <div className="flex items-center justify-between gap-2">
              <label className="cursor-pointer hover:underline" style={{ color: 'var(--brand)' }}>
                选择 .html 文件
                <input
                  type="file"
                  accept=".html,.htm,text/html"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void f.text().then(setBrowserHtml);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                disabled={importingBrowser || !browserHtml.trim()}
                onClick={async () => {
                  setImportingBrowser(true);
                  try {
                    const ok = await importBrowserBookmarks(
                      browserHtml,
                      browserGroupName.trim() || '浏览器书签',
                    );
                    if (ok) setBrowserHtml('');
                  } finally {
                    setImportingBrowser(false);
                  }
                }}
                className="px-4 h-8 rounded-lg text-white font-medium cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--brand-solid)' }}
              >
                {importingBrowser ? '导入中...' : '开始导入'}
              </button>
            </div>
          </div>
        )}
      </section>
      <CenteredModal
        open={creatingNew}
        onClose={() => {
          if (!savingNew) setCreatingNew(false);
        }}
        closeOnBackdrop={!savingNew}
        closeOnEscape={!savingNew}
        zIndexClass="z-[60]"
        panelClassName="w-full max-w-md max-h-[90vh] overflow-y-auto p-5 space-y-3.5 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">新增书签</h3>
          <button
            type="button"
            disabled={savingNew}
            onClick={() => setCreatingNew(false)}
            className="p-1 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {renderDraftForm(
          newDraft,
          setNewDraft,
          savingNew,
          '添加书签',
          () => void handleCreateBookmark(),
          () => setCreatingNew(false),
        )}
      </CenteredModal>

      <CenteredModal
        open={Boolean(editingBookmark)}
        onClose={() => {
          if (!savingEdit) closeBookmarkEditModal();
        }}
        closeOnBackdrop={!savingEdit}
        closeOnEscape={!savingEdit}
        zIndexClass="z-[60]"
        panelClassName="w-full max-w-md max-h-[90vh] overflow-y-auto p-5 space-y-3.5 text-xs"
      >
        {activeModalBookmark && (
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-sm font-semibold truncate">
                  {activeModalBookmark.shared ? '共享书签详情' : '编辑书签'}
                </h3>
                {activeModalBookmark.shared && (
                  <span className="kbd-chip" style={{ color: 'var(--brand)' }}>
                    只读
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={savingEdit}
                onClick={closeBookmarkEditModal}
                className="p-1 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeModalBookmark.shared ? (
              <div className="space-y-3">
                <div
                  className="p-3 rounded-xl flex items-center gap-2.5"
                  style={{ background: 'var(--pill-bg)' }}
                >
                  <AppIcon
                    icon={activeModalBookmark.icon}
                    title={activeModalBookmark.title}
                    color={activeModalBookmark.color || '#6366f1'}
                    boxClass="w-9 h-9"
                    iconClass="w-4 h-4"
                    roundedClass="rounded-xl"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">
                      {activeModalBookmark.title}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      分组：{groupNameMap.get(activeModalBookmark.group_id) || '默认'}
                    </div>
                  </div>
                </div>
                <div
                  className="p-3 rounded-xl space-y-1.5 font-mono"
                  style={{ background: 'var(--code-bg)', color: 'var(--ink-muted)' }}
                >
                  {activeModalBookmark.description && (
                    <div>备注：{activeModalBookmark.description}</div>
                  )}
                  {activeModalBookmark.lan_url && (
                    <div className="break-all">LAN: {activeModalBookmark.lan_url}</div>
                  )}
                  {activeModalBookmark.ts_url && (
                    <div className="break-all">TS: {activeModalBookmark.ts_url}</div>
                  )}
                  {activeModalBookmark.wan_url && (
                    <div className="break-all">WAN: {activeModalBookmark.wan_url}</div>
                  )}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={closeBookmarkEditModal}
                    className="h-8 px-3.5 rounded-lg inline-flex items-center justify-center cursor-pointer"
                    style={{ background: 'var(--pill-hover)' }}
                  >
                    关闭
                  </button>
                </div>
              </div>
            ) : (
              editDraft &&
              renderDraftForm(
                editDraft,
                setEditDraft,
                savingEdit,
                '保存修改',
                () => void handleSaveEdit(activeModalBookmark.id),
                closeBookmarkEditModal,
              )
            )}
          </>
        )}
      </CenteredModal>
    </>
  );
}
