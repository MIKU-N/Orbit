import { useEffect, useRef, useState } from 'react';
import { Download, FolderOpen, Share2, Trash2, Upload } from 'lucide-react';
import { api } from '../../api/client';
import { useOrbitHost } from '../../sdk/host';
import {
  OrbitSelect,
  SharedBadge,
  formatBytes,
  formatFullDateTime,
  formatLimitMB,
  formatSpeed,
} from '../../sdk/primitives';
import type { HostAPI, OrbitPlugin } from '../../sdk/types';
import type { StagedFile } from '../../types';

export { ShareModal } from './ShareModal';

function TransferDrawer() {
  const host = useOrbitHost();
  const [selectedPeerId, setSelectedPeerId] = useState('');
  const [notifyPeerId, setNotifyPeerId] = useState('');
  const p2pFileInputRef = useRef<HTMLInputElement>(null);
  const stagingFileInputRef = useRef<HTMLInputElement>(null);

  const { filesData, peers, wsConnected, p2pProgress, uploadError, uploadProgress, detectedZone, limits } = host;

  useEffect(() => {
    if (notifyPeerId && !peers.some((p) => p.peer_id === notifyPeerId)) {
      setNotifyPeerId('');
    }
  }, [notifyPeerId, peers]);

  const effectiveZone = filesData?.detected_zone || detectedZone || 'lan';
  const effectiveLimitMB =
    filesData?.zone_limit_mb ??
    (effectiveZone === 'lan'
      ? limits.lan_mb
      : effectiveZone === 'tailscale'
        ? limits.ts_mb
        : limits.wan_mb);
  const zoneName = {
    lan: '局域网',
    tailscale: 'Tailscale',
    wan: '外网',
  }[effectiveZone];
  const uploadHintText =
    effectiveLimitMB > 0
      ? `${zoneName} · 单文件上限 ${formatLimitMB(effectiveLimitMB)}`
      : `${zoneName} · 单文件大小不限`;

  const peerOptions = [
    { value: '', label: '全部其他设备' },
    ...peers.map((p) => ({
      value: p.peer_id,
      label: `${p.device_name} (${p.zone.toUpperCase()})`,
    })),
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 px-3 overflow-y-auto text-xs">
      <input
        ref={p2pFileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && selectedPeerId) {
            void host.sendFileP2P(selectedPeerId, f).catch((err) =>
              host.toast((err as Error).message || 'P2P 直传失败', true),
            );
          }
          e.target.value = '';
        }}
      />
      <input
        ref={stagingFileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void host.uploadFiles(e.target.files, {
              targetPeerId: notifyPeerId || undefined,
            });
          }
          e.target.value = '';
        }}
      />

      <div className="py-2 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium leading-4">局域网 P2P</span>
          <span
            className="font-mono text-[11px] leading-4"
            style={{ color: wsConnected ? 'var(--ok)' : 'var(--ink-muted)' }}
          >
            {peers.length > 0 ? `${peers.length} 台在线` : '暂无在线设备'}
          </span>
        </div>

        {peers.length > 0 && (
          <div className="space-y-1.5">
            {peers.map((p) => (
              <div
                key={p.peer_id}
                className="p-2 rounded-xl flex items-center justify-between gap-2"
                style={{ background: 'var(--pill-bg)' }}
              >
                <div className="min-w-0">
                  <div className="font-medium truncate">{p.device_name}</div>
                  <div className="font-mono text-[11px] flex items-center gap-1.5" style={{ color: 'var(--ink-muted)' }}>
                    <span>{p.zone.toUpperCase()}</span>
                    {p.same_lan && <span style={{ color: 'var(--ok)' }}>· 直连</span>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPeerId(p.peer_id);
                    p2pFileInputRef.current?.click();
                  }}
                  className="h-7 px-2.5 rounded-lg font-medium text-white inline-flex items-center justify-center leading-none shrink-0 cursor-pointer"
                  style={{ background: 'var(--brand-solid)' }}
                >
                  直传
                </button>
              </div>
            ))}
          </div>
        )}

        {p2pProgress && (
          <div className="p-2.5 rounded-xl space-y-1.5" style={{ background: 'var(--pill-bg)' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">
                {p2pProgress.direction === 'send' ? '发送：' : '接收：'}
                {p2pProgress.fileName}
              </span>
              <span className="font-mono shrink-0" style={{ color: 'var(--ok)' }}>
                {p2pProgress.speedBps > 0 ? `${formatSpeed(p2pProgress.speedBps)} · ` : ''}
                {p2pProgress.percent}%
              </span>
            </div>
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--track-bg)' }}>
              <div
                className="h-full transition-all"
                style={{ width: `${p2pProgress.percent}%`, background: 'var(--brand-solid)' }}
              />
            </div>
            {p2pProgress.totalBytes > 0 && (
              <div className="font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {formatBytes(p2pProgress.transferredBytes)} / {formatBytes(p2pProgress.totalBytes)}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="pt-2 pb-3 border-t flex flex-col gap-2" style={{ borderColor: 'var(--glass-border)' }}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-medium leading-4 shrink-0">暂存箱</span>
            {filesData && (
              <span
                className="font-mono text-[11px] leading-4 truncate"
                style={{ color: 'var(--ink-muted)' }}
                title={
                  filesData.storage_limit > 0
                    ? '暂存箱总存储容量配额（ORBIT_MAX_STORAGE_MB，设为 0 不限）'
                    : '暂存箱总存储容量不限'
                }
              >
                {filesData.storage_limit > 0
                  ? `总空间 ${formatBytes(filesData.storage_used)} / ${formatBytes(filesData.storage_limit)}`
                  : `已用 ${formatBytes(filesData.storage_used)} · 总空间不限`}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => host.openSettings('files')}
            className="h-6 px-2 rounded-lg inline-flex items-center justify-center gap-1 leading-none shrink-0 cursor-pointer"
            style={{ background: 'var(--pill-hover)', color: 'var(--brand)' }}
          >
            <FolderOpen className="w-3 h-3 shrink-0" />
            <span>文件管理</span>
          </button>
        </div>

        {peers.length > 0 && (
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0" style={{ color: 'var(--ink-muted)' }}>
              通知目标
            </span>
            <OrbitSelect
              size="xs"
              value={notifyPeerId}
              options={peerOptions}
              onChange={setNotifyPeerId}
              className="w-44"
              ariaLabel="选择通知目标设备"
            />
          </div>
        )}

        <div
          onClick={() => stagingFileInputRef.current?.click()}
          className="p-3 rounded-xl border border-dashed text-center flex flex-col items-center gap-1 cursor-pointer hover:border-[var(--glass-border-hover)]"
          style={{ borderColor: 'var(--glass-border)', background: 'var(--pill-bg)' }}
        >
          <Upload className="w-4 h-4 opacity-75" />
          <div className="font-medium leading-snug">点击或拖入上传</div>
          <div className="font-mono text-[11px] leading-snug" style={{ color: 'var(--ink-muted)' }}>
            {uploadHintText}
          </div>
        </div>

        {uploadError && (
          <div
            className="p-2.5 rounded-xl flex items-center justify-between gap-2"
            style={{
              background: 'rgba(245, 158, 11, 0.16)',
              border: '1px solid rgba(251, 191, 36, 0.45)',
            }}
          >
            <span>{uploadError}</span>
            <button
              type="button"
              onClick={host.clearUploadError}
              className="px-2 py-0.5 rounded-md inline-flex items-center justify-center shrink-0 cursor-pointer"
              style={{ background: 'var(--pill-bg)' }}
            >
              关闭
            </button>
          </div>
        )}

        {uploadProgress !== null && (
          <div className="p-2.5 rounded-xl space-y-1.5" style={{ background: 'var(--pill-bg)' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">上传：{uploadProgress.fileName}</span>
              <span className="font-mono shrink-0" style={{ color: 'var(--ok)' }}>
                {uploadProgress.speedBps > 0 ? `${formatSpeed(uploadProgress.speedBps)} · ` : ''}
                {uploadProgress.percent}%
              </span>
            </div>
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--track-bg)' }}>
              <div
                className="h-full transition-all"
                style={{ width: `${uploadProgress.percent}%`, background: 'var(--brand-solid)' }}
              />
            </div>
            {uploadProgress.total > 0 && (
              <div className="font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {formatBytes(uploadProgress.loaded)} / {formatBytes(uploadProgress.total)}
              </div>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          {(filesData?.files || []).map((f: StagedFile) => (
            <div
              key={f.id}
              className="p-2 rounded-xl flex items-center justify-between gap-2"
              style={{ background: 'var(--pill-bg)' }}
            >
              <div className="min-w-0">
                <div className="font-medium truncate flex items-center gap-1.5">
                  <span className="truncate">{f.orig_name}</span>
                  {f.shared && <SharedBadge label="共享" />}
                </div>
                <div
                  className="font-mono text-[11px] flex flex-wrap items-center gap-x-1.5 gap-y-0.5"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  <span>{formatBytes(f.size_bytes)}</span>
                  <span>·</span>
                  <span>{f.zone.toUpperCase()}</span>
                  {f.created_at && (
                    <>
                      <span>·</span>
                      <span className="whitespace-nowrap">{formatFullDateTime(f.created_at)}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <a
                  href={`/api/files/${f.id}/download`}
                  className="orbit-btn-fx p-1.5 rounded-lg cursor-pointer inline-flex items-center justify-center"
                  style={{ background: 'var(--pill-hover)' }}
                  title="下载"
                >
                  <Download className="w-3.5 h-3.5" />
                </a>
                {!f.shared && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        host.openShareModal({ kind: 'file', id: f.id, label: f.orig_name })
                      }
                      className="p-1.5 rounded-lg cursor-pointer"
                      style={{ background: 'var(--pill-hover)' }}
                      title="取件码"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.deleteFile(f.id);
                          await host.refreshFiles();
                          host.toast('已删除文件');
                        } catch (e) {
                          host.toast((e as Error).message || '删除文件失败', true);
                        }
                      }}
                      className="p-1 cursor-pointer hover:text-red-400"
                      title="删除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
          {(filesData?.files || []).length === 0 && (
            <div className="py-5 text-center" style={{ color: 'var(--ink-muted)' }}>
              暂无暂存文件
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export const transferPlugin: OrbitPlugin = {
  id: 'orbit.transfer',
  manifest: {
    id: 'orbit.transfer',
    name: '极速快传',
    version: '1.0.0',
    description: 'P2P 直传、文件暂存与取件码',
    icon: 'upload-cloud',
    tier: 'core',
    source: 'official',
    defaultEnabled: true,
    access: {
      minRole: 'user',
      guest: {
        mode: 'login-prompt',
        prompt: '文件快传需要登录后使用',
      },
      sharing: {
        shareable: true,
        scopeKey: 'files',
        label: '文件',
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
          id: 'files',
          title: '快传',
          icon: 'upload-cloud',
          shortcut: 'f',
          topBar: true,
          mobileDock: true,
          order: 20,
        },
      ],
      searchProvider: {
        enabled: true,
        priority: 30,
      },
      dropHandler: {
        accept: 'files',
        priority: 10,
      },
    },
  },
  drawers: {
    files: TransferDrawer,
  },
  searchProvider: (query: string, host: HostAPI) => {
    const q = query.toLowerCase();
    return (host.filesData?.files || [])
      .filter((f) => f.orig_name.toLowerCase().includes(q))
      .slice(0, 2)
      .map((f) => ({
        id: `file-${f.id}`,
        source: 'orbit.transfer',
        sourceLabel: '文件',
        title: f.orig_name,
        subtitle: formatBytes(f.size_bytes),
        action: () =>
          host.openShareModal({ kind: 'file', id: f.id, label: f.orig_name }),
      }));
  },
  onGlobalFileDrop: async (files, host) => {
    await host.uploadFiles(files);
  },
};
