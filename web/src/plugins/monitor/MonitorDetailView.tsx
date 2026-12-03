import { useState } from 'react';
import {
  Activity,
  Copy,
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
  RefreshCw,
  Server,
  Thermometer,
} from 'lucide-react';
import { useOrbitHost } from '../../sdk/host';
import { formatBytes, formatSpeed } from '../../sdk/primitives';
import type { WidgetDetailProps } from '../../sdk/types';

function formatDetailedUptime(sec: number): string {
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 时 ${mins} 分`;
  return `${mins} 分钟`;
}

export function MonitorDetailView(_props: WidgetDetailProps) {
  const host = useOrbitHost();
  const { metrics, settings, refreshMetrics, copyText } = host;
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshMetrics();
    } finally {
      setRefreshing(false);
    }
  };

  if (!metrics) {
    return (
      <div
        className="py-12 px-4 rounded-2xl text-center space-y-2"
        style={{ background: 'var(--pill-bg)', color: 'var(--ink-muted)' }}
      >
        <Server className="w-6 h-6 mx-auto opacity-60" />
        <div>正在采集宿主机实时遥测数据...</div>
      </div>
    );
  }

  const hist = metrics.cpu_history?.length ? metrics.cpu_history : [metrics.cpu_percent];
  const chartW = 360;
  const chartH = 74;
  const padY = 6;
  const coords = hist.map((v, idx) => {
    const x = hist.length > 1 ? (idx / (hist.length - 1)) * chartW : chartW;
    const clamped = Math.min(100, Math.max(0, v));
    const y = chartH - padY - (clamped / 100) * (chartH - padY * 2);
    return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
  });
  const polylinePoints = coords.map(([x, y]) => `${x},${y}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `M ${coords[0][0]},${chartH} L ${coords.map(([x, y]) => `${x},${y}`).join(' L ')} L ${coords[coords.length - 1][0]},${chartH} Z`
      : '';
  const activeMount = settings.monitorConfig?.diskMount || metrics.disk_mount || '/';

  return (
    <div className="space-y-4">
      <div
        className="p-3.5 rounded-2xl flex items-center justify-between gap-3 flex-wrap"
        style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
      >
        <div className="min-w-0 flex items-center gap-3">
          <span
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: 'rgba(52, 211, 153, 0.14)', color: 'var(--ok)' }}
          >
            <Activity className="w-4 h-4" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold truncate">{metrics.hostname}</span>
              <span
                className="kbd-chip text-[10px]"
                style={{
                  color: 'var(--ok)',
                  background: 'rgba(16, 185, 129, 0.14)',
                  borderColor: 'rgba(16, 185, 129, 0.32)',
                }}
              >
                在线 · 已运行 {formatDetailedUptime(metrics.uptime_seconds)}
              </span>
            </div>
            <div className="font-mono text-[11px] truncate" style={{ color: 'var(--ink-muted)' }}>
              {[metrics.os_name, metrics.kernel, metrics.arch].filter(Boolean).join(' · ')}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={refreshing}
          onClick={() => void handleRefresh()}
          className="h-7 px-2.5 rounded-lg inline-flex items-center gap-1.5 cursor-pointer orbit-hover shrink-0 disabled:opacity-50"
          style={{ background: 'var(--pill-hover)' }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>刷新遥测</span>
        </button>
      </div>

      {/* CPU + History Trend Chart */}
      <div
        className="p-3.5 rounded-2xl space-y-3"
        style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Cpu className="w-4 h-4 shrink-0" style={{ color: 'var(--brand)' }} />
            <span className="font-semibold text-xs">处理器与负载</span>
            <span className="kbd-chip font-mono text-[10px]">{metrics.cpu_cores || 1} 核</span>
            {metrics.cpu_temp_c != null && (
              <span
                className="kbd-chip font-mono text-[10px] inline-flex items-center gap-1"
                style={{
                  color: metrics.cpu_temp_c >= 75 ? 'var(--warn)' : 'var(--ink-muted)',
                }}
              >
                <Thermometer className="w-3 h-3" />
                {metrics.cpu_temp_c}°C
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 font-mono text-xs shrink-0">
            <span style={{ color: 'var(--ink-muted)' }}>
              负载 {metrics.load1.toFixed(2)} / {metrics.load5.toFixed(2)} / {metrics.load15.toFixed(2)}
            </span>
            <span className="text-base font-bold" style={{ color: 'var(--brand)' }}>
              {metrics.cpu_percent}%
            </span>
          </div>
        </div>

        {metrics.cpu_model && (
          <div className="font-mono text-[11px] truncate" style={{ color: 'var(--ink-muted)' }}>
            {metrics.cpu_model}
          </div>
        )}

        <div
          className="h-20 w-full rounded-xl px-2.5 py-1.5 flex items-center"
          style={{ background: 'var(--code-bg)', border: '1px solid var(--glass-border)' }}
        >
          <svg viewBox={`0 0 ${chartW} ${chartH}`} preserveAspectRatio="none" className="w-full h-full overflow-visible">
            <defs>
              <linearGradient id="orbitMonitorCpuFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.38" />
                <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <line
              x1="0"
              y1={chartH / 2}
              x2={chartW}
              y2={chartH / 2}
              stroke="var(--glass-border)"
              strokeDasharray="3 4"
              strokeWidth="1"
            />
            {areaPath && <path d={areaPath} fill="url(#orbitMonitorCpuFill)" />}
            <polyline
              fill="none"
              stroke="var(--brand)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polylinePoints}
            />
          </svg>
        </div>
      </div>

      {/* Memory / Swap + Network */}
      <div className="grid sm:grid-cols-2 gap-3">
        <div
          className="p-3.5 rounded-2xl space-y-3"
          style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-xs inline-flex items-center gap-1.5">
              <MemoryStick className="w-4 h-4" style={{ color: 'var(--ok)' }} />
              <span>内存与 Swap</span>
            </span>
            <span className="font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              进程 {metrics.processes} · Orbit {metrics.orbit_alloc_mb}M/{metrics.orbit_sys_mb}M
            </span>
          </div>

          <div className="space-y-2.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--ink-muted)' }}>物理内存 ({metrics.ram_percent}%)</span>
                <span className="font-mono font-medium">
                  {formatBytes(metrics.ram_used_bytes)} / {formatBytes(metrics.ram_total_bytes)}
                </span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--track-bg)' }}>
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, metrics.ram_percent)}%`, background: 'var(--ok)' }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--ink-muted)' }}>
                  Swap {metrics.swap_total_bytes > 0 ? `(${metrics.swap_percent}%)` : ''}
                </span>
                <span className="font-mono font-medium">
                  {metrics.swap_total_bytes > 0
                    ? `${formatBytes(metrics.swap_used_bytes)} / ${formatBytes(metrics.swap_total_bytes)}`
                    : '未启用'}
                </span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--track-bg)' }}>
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${metrics.swap_total_bytes > 0 ? Math.min(100, metrics.swap_percent) : 0}%`,
                    background: 'var(--brand)',
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        <div
          className="p-3.5 rounded-2xl space-y-3"
          style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-xs inline-flex items-center gap-1.5">
              <Network className="w-4 h-4" style={{ color: 'var(--brand)' }} />
              <span>网络与节点地址</span>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="p-2.5 rounded-xl" style={{ background: 'var(--code-bg)' }}>
              <div className="text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                实时上行 / 下行
              </div>
              <div className="font-mono font-semibold mt-0.5 text-[11.5px]">
                ↑ {formatSpeed(metrics.net_up_bps)}
              </div>
              <div className="font-mono font-semibold text-[11.5px]" style={{ color: 'var(--ok)' }}>
                ↓ {formatSpeed(metrics.net_down_bps)}
              </div>
            </div>

            <div className="p-2.5 rounded-xl" style={{ background: 'var(--code-bg)' }}>
              <div className="text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                累计发送 / 接收
              </div>
              <div className="font-mono font-semibold mt-0.5 text-[11.5px]">
                ↑ {formatBytes(metrics.net_tx_total_bytes)}
              </div>
              <div className="font-mono font-semibold text-[11.5px]">
                ↓ {formatBytes(metrics.net_rx_total_bytes)}
              </div>
            </div>
          </div>

          {(metrics.lan_ip || metrics.tailscale_ip) && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {metrics.lan_ip && (
                <button
                  type="button"
                  onClick={() => void copyText(metrics.lan_ip, '已复制局域网 IP')}
                  className="px-2 py-1 rounded-lg font-mono text-[11px] inline-flex items-center gap-1.5 orbit-hover cursor-pointer"
                  style={{ background: 'var(--code-bg)', border: '1px solid var(--glass-border)' }}
                  title="点击复制局域网 IP"
                >
                  <span style={{ color: 'var(--ink-muted)' }}>LAN</span>
                  <span>{metrics.lan_ip}</span>
                  <Copy className="w-3 h-3 opacity-60" />
                </button>
              )}
              {metrics.tailscale_ip && (
                <button
                  type="button"
                  onClick={() => void copyText(metrics.tailscale_ip, '已复制 Tailscale IP')}
                  className="px-2 py-1 rounded-lg font-mono text-[11px] inline-flex items-center gap-1.5 orbit-hover cursor-pointer"
                  style={{ background: 'var(--code-bg)', border: '1px solid var(--glass-border)' }}
                  title="点击复制 Tailscale IP"
                >
                  <span style={{ color: 'var(--brand)' }}>TS</span>
                  <span>{metrics.tailscale_ip}</span>
                  <Copy className="w-3 h-3 opacity-60" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Disk Mounts */}
      {metrics.mounts && metrics.mounts.length > 0 && (
        <div
          className="p-3.5 rounded-2xl space-y-2.5"
          style={{ background: 'var(--pill-bg)', border: '1px solid var(--glass-border)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-xs inline-flex items-center gap-1.5">
              <HardDrive className="w-4 h-4" style={{ color: 'var(--warn)' }} />
              <span>磁盘挂载点 ({metrics.mounts.length})</span>
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-2">
            {metrics.mounts.map((m) => {
              const isPrimary = m.mount === activeMount;
              return (
                <div
                  key={m.mount}
                  className="p-2.5 rounded-xl space-y-1.5"
                  style={{
                    background: 'var(--code-bg)',
                    border: `1px solid ${isPrimary ? 'rgba(99, 102, 241, 0.42)' : 'var(--glass-border)'}`,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono font-semibold truncate">{m.mount}</span>
                      {isPrimary && (
                        <span
                          className="kbd-chip text-[9.5px]"
                          style={{
                            color: 'var(--brand)',
                            background: 'rgba(99, 102, 241, 0.16)',
                            borderColor: 'rgba(99, 102, 241, 0.35)',
                          }}
                        >
                          卡片显示
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-semibold shrink-0">{m.percent}%</span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--track-bg)' }}>
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.min(100, m.percent)}%`,
                        background: m.percent >= 88 ? 'var(--danger)' : 'var(--warn)',
                      }}
                    />
                  </div>
                  <div
                    className="flex items-center justify-between gap-2 font-mono text-[10.5px]"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    <span className="truncate">{m.device || 'local'}</span>
                    <span className="shrink-0">
                      {formatBytes(m.used_bytes)} / {formatBytes(m.total_bytes)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
