import { useState } from 'react';
import { Check, Plus, Star, Trash2, X } from 'lucide-react';
import { useOrbitHost } from '../../sdk/host';
import { AppIcon, CenteredModal, IconPicker } from '../../sdk/primitives';
import type { SettingsPanelProps } from '../../sdk/types';
import type { SearchEngine } from '../../types';

interface EngineDraft {
  id: string;
  name: string;
  key: string;
  url: string;
  icon: string;
  color: string;
}

export function SearchSettingsPanel({ highlightSection }: SettingsPanelProps) {
  const host = useOrbitHost();
  const { settings, updateSettings, toast } = host;

  const [editDraft, setEditDraft] = useState<EngineDraft | null>(null);
  const [cachedEditDraft, setCachedEditDraft] = useState<EngineDraft | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newEngName, setNewEngName] = useState('');
  const [newEngKey, setNewEngKey] = useState('');
  const [newEngUrl, setNewEngUrl] = useState('');
  const [newEngIcon, setNewEngIcon] = useState('');
  const [newEngColor, setNewEngColor] = useState('#38bdf8');

  const fallbackEngineId = settings.engines[0]?.id || 'google';
  const rawDefaultId = settings.defaultEngineId || settings.activeEngineId || fallbackEngineId;
  const defaultEngineId = settings.engines.some((e) => e.id === rawDefaultId)
    ? rawDefaultId
    : fallbackEngineId;

  const setDefaultEngine = (id: string) => {
    const target = settings.engines.find((e) => e.id === id);
    if (!target) return;
    updateSettings({ defaultEngineId: id, activeEngineId: id });
    toast(`已将 ${target.name} 设为默认搜索引擎`);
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

  const openEditEngine = (e: SearchEngine) => {
    const draft: EngineDraft = {
      id: e.id,
      name: e.name,
      key: e.key,
      url: e.url,
      icon: e.icon || '',
      color: e.color || '#60a5fa',
    };
    setEditDraft(draft);
    setCachedEditDraft(draft);
  };

  const handleSaveEditEngine = () => {
    if (!editDraft) return;
    const name = editDraft.name.trim();
    if (!name) {
      toast('请填写引擎名称', true);
      return;
    }
    const url = editDraft.url.trim();
    if (editDraft.id !== 'local' && (!url || (!url.startsWith('http://') && !url.startsWith('https://')))) {
      toast('请填写有效的 http/https 搜索地址', true);
      return;
    }
    const prefix = (editDraft.key.trim() || name.slice(0, 2)).toLowerCase();
    const next = settings.engines.map((e) =>
      e.id === editDraft.id
        ? {
            ...e,
            name,
            key: prefix,
            url: editDraft.id === 'local' ? '' : url,
            icon: editDraft.icon.trim(),
            color: editDraft.color || e.color,
          }
        : e,
    );
    updateSettings({ engines: next });
    setEditDraft(null);
    toast(`已保存 ${name}`);
  };

  const resetAddDraft = () => {
    setNewEngName('');
    setNewEngKey('');
    setNewEngUrl('');
    setNewEngIcon('');
    setNewEngColor('#38bdf8');
  };

  const handleAddEngine = () => {
    const name = newEngName.trim();
    const url = newEngUrl.trim();
    if (!name) {
      toast('请填写引擎名称', true);
      return;
    }
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
      toast('请填写有效的 http/https 搜索地址', true);
      return;
    }
    const prefix = (newEngKey.trim() || name.slice(0, 2)).toLowerCase();
    const eng: SearchEngine = {
      id: `eng_${Date.now()}`,
      name,
      key: prefix,
      url,
      color: newEngColor,
      icon: newEngIcon.trim(),
    };
    const next = [...settings.engines];
    next.splice(Math.max(0, next.length - 1), 0, eng);
    updateSettings({ engines: next });
    resetAddDraft();
    setAddModalOpen(false);
    toast(`已添加 ${name}`);
  };

  const inputStyle: React.CSSProperties = {
    background: 'var(--input-bg)',
    border: '1px solid var(--glass-border)',
    color: 'var(--ink)',
  };

  const activeEdit = editDraft || cachedEditDraft;

  return (
    <>
      <section
        data-section="sec-search-bar"
        style={sectionHighlightStyle('sec-search-bar')}
        className="space-y-3"
      >
        <div className="font-medium text-sm leading-none">搜索栏</div>
        <label
          className="px-3 py-2.5 rounded-xl flex items-center justify-between cursor-pointer"
          style={{ background: 'var(--pill-bg)' }}
        >
          <span className="font-medium">仅显示搜索引擎图标</span>
          <input
            type="checkbox"
            checked={settings.searchIconOnly}
            onChange={(e) => updateSettings({ searchIconOnly: e.target.checked })}
            className="w-4 h-4 accent-indigo-500"
          />
        </label>
      </section>

      <section
        data-section="sec-search-eng"
        style={{ ...sectionHighlightStyle('sec-search-eng'), borderColor: 'var(--glass-border)' }}
        className="space-y-2.5 pt-4 border-t"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="font-medium text-sm leading-none">搜索引擎</span>
            <span className="leading-none" style={{ color: 'var(--ink-muted)' }}>
              前缀 + 空格切换
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              resetAddDraft();
              setAddModalOpen(true);
            }}
            className="h-8 px-3 rounded-lg font-medium text-white inline-flex items-center justify-center gap-1 leading-none cursor-pointer shrink-0"
            style={{ background: 'var(--brand-solid)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>添加引擎</span>
          </button>
        </div>

        <div className="space-y-2">
          {settings.engines.map((e) => {
            const isDefault = e.id === defaultEngineId;
            return (
              <div
                key={e.id}
                className="rounded-xl p-2.5"
                style={{
                  background: isDefault ? 'rgba(99, 102, 241, 0.1)' : 'var(--pill-bg)',
                  border: isDefault
                    ? '1px solid var(--brand)'
                    : '1px solid var(--glass-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AppIcon
                      icon={e.icon}
                      title={e.name}
                      color={e.color}
                      engineId={e.id}
                      targetUrl={e.url}
                      boxClass="w-7 h-7"
                      iconClass="w-3.5 h-3.5"
                      roundedClass="rounded-lg"
                    />
                    <div className="min-w-0">
                      <div className="font-medium flex items-center gap-1.5 flex-wrap">
                        <span className="leading-snug">{e.name}</span>
                        <span className="kbd-chip">{e.key}</span>
                        {isDefault && (
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 py-[2px] rounded text-[10px] leading-none font-medium"
                            style={{ background: 'var(--brand-solid)', color: '#fff' }}
                          >
                            <Star className="w-2.5 h-2.5 fill-current" />
                            <span>默认</span>
                          </span>
                        )}
                      </div>
                      <div
                        className={`${e.url ? 'font-mono ' : ''}truncate leading-snug`}
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        {e.url || '站内检索'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isDefault && (
                      <button
                        type="button"
                        onClick={() => setDefaultEngine(e.id)}
                        className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center gap-1 leading-none cursor-pointer orbit-hover"
                        style={{ background: 'var(--pill-hover)', color: 'var(--brand)' }}
                        title="设为默认搜索引擎"
                      >
                        <Star className="w-3 h-3" />
                        <span>设为默认</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditEngine(e)}
                      className="h-7 px-2.5 rounded-lg inline-flex items-center justify-center leading-none cursor-pointer orbit-hover"
                      style={{ background: 'var(--pill-hover)' }}
                    >
                      编辑
                    </button>
                    {(() => {
                      const canDelete = e.id !== 'local' && settings.engines.length > 2;
                      return (
                        <button
                          type="button"
                          disabled={!canDelete}
                          onClick={() => {
                            if (!canDelete) return;
                            const next = settings.engines.filter((x) => x.id !== e.id);
                            const nextDefault =
                              defaultEngineId === e.id ? next[0].id : defaultEngineId;
                            updateSettings({
                              engines: next,
                              defaultEngineId: nextDefault,
                              activeEngineId:
                                settings.activeEngineId === e.id
                                  ? nextDefault
                                  : settings.activeEngineId,
                            });
                          }}
                          className={`h-7 w-7 rounded-lg inline-flex items-center justify-center ${
                            canDelete
                              ? 'cursor-pointer orbit-hover'
                              : 'opacity-40 cursor-not-allowed'
                          }`}
                          style={{ color: canDelete ? 'var(--danger)' : 'var(--ink-subtle)' }}
                          title={
                            e.id === 'local'
                              ? '站内搜索为内置引擎，禁止删除'
                              : canDelete
                                ? '删除'
                                : '至少保留两个搜索引擎'
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <CenteredModal
        open={Boolean(editDraft)}
        onClose={() => setEditDraft(null)}
        zIndexClass="z-[60]"
        panelClassName="w-full max-w-md p-5 space-y-3.5 text-xs"
      >
        {activeEdit && (
          <>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">编辑搜索引擎</h3>
              <button
                type="button"
                onClick={() => setEditDraft(null)}
                className="p-1 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                value={activeEdit.name}
                placeholder="名称"
                onChange={(ev) =>
                  setEditDraft((prev) => {
                    const next = prev ? { ...prev, name: ev.target.value } : prev;
                    if (next) setCachedEditDraft(next);
                    return next;
                  })
                }
                className="col-span-2 h-8 px-2.5 rounded-lg focus:outline-none"
                style={inputStyle}
              />
              <input
                type="text"
                value={activeEdit.key}
                placeholder="前缀"
                onChange={(ev) =>
                  setEditDraft((prev) => {
                    const next = prev ? { ...prev, key: ev.target.value } : prev;
                    if (next) setCachedEditDraft(next);
                    return next;
                  })
                }
                className="h-8 px-2.5 rounded-lg font-mono focus:outline-none"
                style={inputStyle}
              />
            </div>

            {activeEdit.id !== 'local' && (
              <input
                type="text"
                value={activeEdit.url}
                placeholder="搜索 URL（{q} 替换关键词）"
                onChange={(ev) =>
                  setEditDraft((prev) => {
                    const next = prev ? { ...prev, url: ev.target.value } : prev;
                    if (next) setCachedEditDraft(next);
                    return next;
                  })
                }
                className="w-full h-8 px-2.5 rounded-lg font-mono focus:outline-none"
                style={inputStyle}
              />
            )}

            <IconPicker
              compact
              icon={activeEdit.icon}
              color={activeEdit.color}
              title={activeEdit.name || 'S'}
              engineId={activeEdit.id}
              fetchTargetUrl={activeEdit.url}
              onChangeIcon={(icon) =>
                setEditDraft((prev) => {
                  const next = prev ? { ...prev, icon } : prev;
                  if (next) setCachedEditDraft(next);
                  return next;
                })
              }
              onChangeColor={(color) =>
                setEditDraft((prev) => {
                  const next = prev ? { ...prev, color } : prev;
                  if (next) setCachedEditDraft(next);
                  return next;
                })
              }
              onToast={toast}
            />

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditDraft(null)}
                className="h-8 px-3 rounded-lg inline-flex items-center justify-center cursor-pointer"
                style={{ background: 'var(--pill-hover)' }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveEditEngine}
                className="h-8 px-4 rounded-lg font-medium text-white inline-flex items-center justify-center gap-1 cursor-pointer"
                style={{ background: 'var(--brand-solid)' }}
              >
                <Check className="w-3.5 h-3.5" />
                <span>保存</span>
              </button>
            </div>
          </>
        )}
      </CenteredModal>

      <CenteredModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        zIndexClass="z-[60]"
        panelClassName="w-full max-w-md p-5 space-y-3.5 text-xs"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">添加搜索引擎</h3>
          <button
            type="button"
            onClick={() => setAddModalOpen(false)}
            className="p-1 rounded-lg opacity-70 hover:opacity-100 orbit-hover cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            autoFocus
            placeholder="名称 (如 Perplexity)"
            value={newEngName}
            onChange={(e) => setNewEngName(e.target.value)}
            className="col-span-2 h-8 px-2.5 rounded-lg focus:outline-none"
            style={inputStyle}
          />
          <input
            type="text"
            placeholder="前缀 (px)"
            value={newEngKey}
            onChange={(e) => setNewEngKey(e.target.value)}
            className="h-8 px-2.5 rounded-lg font-mono focus:outline-none"
            style={inputStyle}
          />
        </div>

        <input
          type="text"
          placeholder="https://www.perplexity.ai/search?q={q}"
          value={newEngUrl}
          onChange={(e) => setNewEngUrl(e.target.value)}
          className="w-full h-8 px-2.5 rounded-lg font-mono focus:outline-none"
          style={inputStyle}
        />

        <IconPicker
          compact
          icon={newEngIcon}
          color={newEngColor}
          title={newEngName || 'S'}
          fetchTargetUrl={newEngUrl}
          onChangeIcon={setNewEngIcon}
          onChangeColor={setNewEngColor}
          onToast={toast}
        />

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setAddModalOpen(false)}
            className="h-8 px-3 rounded-lg inline-flex items-center justify-center cursor-pointer"
            style={{ background: 'var(--pill-hover)' }}
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleAddEngine}
            className="h-8 px-4 rounded-lg font-medium text-white inline-flex items-center justify-center cursor-pointer"
            style={{ background: 'var(--brand-solid)' }}
          >
            添加
          </button>
        </div>
      </CenteredModal>
    </>
  );
}
