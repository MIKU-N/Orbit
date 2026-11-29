import { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Loader2, Pin, Send, Share2, Trash2 } from 'lucide-react';
import { api } from '../../api/client';
import { useOrbitHost } from '../../sdk/host';
import { OrbitSelect, SharedBadge, formatFullDateTime } from '../../sdk/primitives';
import type { HostAPI, OrbitPlugin } from '../../sdk/types';

function ClipboardDrawer() {
  const host = useOrbitHost();
  const [clipText, setClipText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [targetPeerId, setTargetPeerId] = useState('');
  const clipImgInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (targetPeerId && !host.peers.some((p) => p.peer_id === targetPeerId)) {
      setTargetPeerId('');
    }
  }, [host.peers, targetPeerId]);

  const submitClip = async () => {
    const val = clipText.trim();
    if (!val) {
      host.toast('请输入要发送的内容', true);
      return;
    }
    setSending(true);
    try {
      const res = await api.createClip(val, undefined, targetPeerId || undefined);
      if (res.clip?.id) host.markLocalClipCreated(res.clip.id);
      await host.refreshClips();
      host.toast(targetPeerId ? '已推送至目标设备' : '已同步');
      setClipText('');
    } catch (e) {
      host.toast((e as Error).message || '发送剪贴板失败', true);
    } finally {
      setSending(false);
    }
  };

  const handleUploadClipImage = async (file: File) => {
    setUploadingImg(true);
    try {
      const res = await api.uploadClipImage(file, targetPeerId || undefined);
      if (res.clip?.id) host.markLocalClipCreated(res.clip.id);
      await host.refreshClips();
      host.toast(targetPeerId ? '图片已推送至目标设备' : '图片已同步');
    } catch (e) {
      host.toast((e as Error).message || '上传图片失败', true);
    } finally {
      setUploadingImg(false);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          await handleUploadClipImage(file);
        }
        return;
      }
    }
  };

  const peerOptions = [
    { value: '', label: '全部其他设备' },
    ...host.peers.map((p) => ({
      value: p.peer_id,
      label: `${p.device_name} (${p.zone.toUpperCase()})`,
    })),
  ];

  const ownPinned =
    host.clipsMeta?.pinned_count ?? host.clips.filter((c) => !c.shared && c.pinned).length;
  const ownRolling =
    host.clipsMeta?.rolling_count ?? host.clips.filter((c) => !c.shared && !c.pinned).length;
  const maxClips = host.clipsMeta?.max_clips ?? 200;
  const rollingLimit =
    host.clipsMeta?.rolling_limit ?? (maxClips > 0 ? Math.max(0, maxClips - ownPinned) : 0);
  const ownTotal = ownPinned + ownRolling;

  return (
    <div className="flex-1 flex flex-col min-h-0 px-3 py-2.5 gap-2 overflow-y-auto text-xs">
      <div
        className="p-2.5 rounded-xl space-y-2 shrink-0"
        style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
      >
        <textarea
          rows={2}
          value={clipText}
          onChange={(e) => setClipText(e.target.value)}
          onPaste={handlePaste}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              void submitClip();
            }
          }}
          placeholder="输入文本或 Ctrl+V 粘贴图片..."
          className="w-full bg-transparent text-xs focus:outline-none resize-none"
          style={{ color: 'var(--ink)' }}
        />

        {host.peers.length > 0 && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--glass-border)' }}>
            <span className="shrink-0 leading-4" style={{ color: 'var(--ink-muted)' }}>
              通知目标
            </span>
            <OrbitSelect
              size="xs"
              value={targetPeerId}
              options={peerOptions}
              onChange={setTargetPeerId}
              className="w-44"
              ariaLabel="选择通知目标设备"
            />
          </div>
        )}

        <div
          className="flex items-center justify-between pt-2 border-t"
          style={{ borderColor: 'var(--glass-border)' }}
        >
          <div className="flex items-center gap-2">
            <input
              ref={clipImgInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadClipImage(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={uploadingImg}
              onClick={() => clipImgInputRef.current?.click()}
              className="h-7 px-2 rounded-lg inline-flex items-center justify-center gap-1 leading-none cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--pill-hover)' }}
            >
              {uploadingImg ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5" />
              )}
              <span>图片</span>
            </button>
            <span
              className="inline-flex items-center gap-1 text-[11px] leading-none"
              style={{ color: host.wsConnected ? 'var(--ok)' : 'var(--ink-muted)' }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: host.wsConnected ? 'var(--ok)' : 'var(--ink-subtle)' }}
              />
              <span>{host.wsConnected ? '已连接' : '重连中'}</span>
            </span>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={() => void submitClip()}
            className="h-7 px-2.5 rounded-lg font-medium text-white inline-flex items-center justify-center gap-1 leading-none cursor-pointer disabled:opacity-50"
            style={{ background: 'var(--brand-solid)' }}
          >
            {sending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
            <span>发送</span>
          </button>
        </div>
      </div>

      <div
        className="flex items-center justify-between gap-2 px-1 text-[11px] font-mono shrink-0"
        style={{ color: 'var(--ink-muted)' }}
        title={
          maxClips > 0
            ? `默认上限 ${maxClips} 条：置顶条目默认置顶且不会被上限清理，剩余滚动上限 = ${maxClips} - ${ownPinned} = ${rollingLimit} 条`
            : '当前未限制剪贴板总条数，置顶条目默认置顶'
        }
      >
        <span>{maxClips > 0 ? `共 ${ownTotal} / ${maxClips} 条` : `共 ${ownTotal} 条 · 不限`}</span>
        <span>
          {maxClips > 0
            ? `置顶 ${ownPinned} · 滚动 ${ownRolling}/${rollingLimit}`
            : `置顶 ${ownPinned} · 滚动 ${ownRolling}`}
        </span>
      </div>

      <div className="space-y-1.5">
        {host.clips.map((c) => (
          <div
            key={c.id}
            className="p-2.5 rounded-xl space-y-1.5"
            style={{
              background: 'var(--pill-bg)',
              border: c.pinned
                ? '1px solid rgba(129, 140, 248, 0.36)'
                : '1px solid transparent',
            }}
          >
            <div
              className="flex items-center justify-between gap-2"
              style={{ color: 'var(--ink-muted)' }}
            >
              <span className="min-w-0 flex items-center gap-1.5 text-[11px]">
                {c.pinned && (
                  <span
                    className="inline-flex items-center justify-center px-1.5 py-[3px] rounded-md text-[10px] leading-none font-medium shrink-0"
                    style={{
                      background: 'rgba(99, 102, 241, 0.14)',
                      border: '1px solid rgba(99, 102, 241, 0.28)',
                      color: 'var(--brand)',
                    }}
                  >
                    置顶
                  </span>
                )}
                <span className="truncate">{c.device || 'WEB'}</span>
                <span className="shrink-0">·</span>
                <span className="font-mono shrink-0 whitespace-nowrap">
                  {formatFullDateTime(c.created_at)}
                </span>
                {c.shared && <SharedBadge label="共享" />}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void host.copyText(c.content, '已复制')}
                  className="px-2 py-0.5 rounded-md cursor-pointer"
                  style={{ background: 'var(--pill-hover)', color: 'var(--ink)' }}
                >
                  复制
                </button>
                {!c.shared && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        host.openShareModal({
                          kind: 'clip',
                          id: c.id,
                          label: c.content.slice(0, 32),
                        })
                      }
                      className="p-1 rounded-md cursor-pointer"
                      style={{ background: 'var(--pill-hover)' }}
                      title="取件码"
                    >
                      <Share2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.toggleClipPin(c.id, !c.pinned);
                          await host.refreshClips();
                        } catch (e) {
                          host.toast((e as Error).message || '置顶操作失败', true);
                        }
                      }}
                      className="p-1 rounded-md cursor-pointer"
                      style={{
                        background: c.pinned ? 'rgba(99, 102, 241, 0.16)' : 'var(--pill-hover)',
                        color: c.pinned ? 'var(--brand)' : 'var(--ink-muted)',
                      }}
                      title={c.pinned ? '取消置顶' : '置顶（不参与上限清理）'}
                    >
                      <Pin className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.deleteClip(c.id);
                          await host.refreshClips();
                          host.toast('已删除');
                        } catch (e) {
                          host.toast((e as Error).message || '删除失败', true);
                        }
                      }}
                      className="p-1 cursor-pointer hover:text-red-400"
                      title="删除"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {c.kind === 'image' && c.image_path ? (
              <div className="space-y-1">
                <img
                  src={c.image_path}
                  alt={c.content}
                  className="max-h-36 rounded-lg object-contain"
                  style={{ background: 'var(--code-bg)' }}
                />
                <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {c.content}
                </div>
              </div>
            ) : c.kind === 'code' ? (
              <pre
                className="font-mono p-2 rounded-lg overflow-x-auto text-[11px]"
                style={{ background: 'var(--code-bg)' }}
              >
                {c.content}
              </pre>
            ) : (
              <div className="break-words whitespace-pre-wrap leading-relaxed">{c.content}</div>
            )}
          </div>
        ))}
        {host.clips.length === 0 && (
          <div className="py-6 text-center" style={{ color: 'var(--ink-muted)' }}>
            暂无记录
          </div>
        )}
      </div>
    </div>
  );
}

export const clipboardPlugin: OrbitPlugin = {
  id: 'orbit.clipboard',
  manifest: {
    id: 'orbit.clipboard',
    name: '跨端剪贴板',
    version: '1.0.0',
    description: '多设备文本与图片同步',
    icon: 'clipboard',
    tier: 'core',
    source: 'official',
    defaultEnabled: true,
    access: {
      minRole: 'user',
      guest: {
        mode: 'login-prompt',
        prompt: '剪贴板需要登录后使用',
      },
      sharing: {
        shareable: true,
        scopeKey: 'clips',
        label: '剪贴板',
        defaultShared: false,
        mode: 'sync',
      },
    },
    style: {
      managed: true,
      supportsCardless: false,
    },
    contributes: {
      drawers: [
        {
          id: 'clipboard',
          title: '剪贴板',
          icon: 'clipboard',
          shortcut: 'c',
          topBar: true,
          mobileDock: true,
          order: 10,
        },
      ],
      searchProvider: {
        enabled: true,
        priority: 20,
      },
    },
  },
  drawers: {
    clipboard: ClipboardDrawer,
  },
  searchProvider: (query: string, host: HostAPI) => {
    const q = query.toLowerCase();
    return host.clips
      .filter((c) => c.content.toLowerCase().includes(q))
      .slice(0, 2)
      .map((c) => ({
        id: `clip-${c.id}`,
        source: 'orbit.clipboard',
        sourceLabel: '剪贴板',
        title: c.content,
        subtitle: '点击复制',
        action: () => void host.copyText(c.content, '已复制'),
      }));
  },
};
