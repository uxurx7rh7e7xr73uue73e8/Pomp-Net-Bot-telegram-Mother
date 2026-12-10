import React from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  RefreshCw,
  Server,
  Wifi,
  WifiOff,
  AlertTriangle,
  Radio,
} from 'lucide-react';
import type { BotConnectionHealth, BotConnectionState, BotHealthSummary, BotRecord } from '../types';

export function resolveBotConnectionState(
  health?: BotConnectionHealth,
  fallbackStatus?: string,
  isLivePolling?: boolean
): BotConnectionState {
  if (health?.state) return health.state;
  if (isLivePolling) return 'online';
  if (fallbackStatus === 'error') return 'disconnected';
  return 'disconnected';
}

export const BotConnectionBadge: React.FC<{
  health?: BotConnectionHealth;
  fallbackStatus?: string;
  isLivePolling?: boolean;
  compact?: boolean;
}> = ({ health, fallbackStatus, isLivePolling, compact = false }) => {
  const state = resolveBotConnectionState(health, fallbackStatus, isLivePolling);
  const latency = health?.latency_ms;
  const attempts = health?.reconnect_attempts || 0;

  if (state === 'online') {
    return (
      <span
        title={health?.last_poll_ok_at ? `آخرین پالس سالم: ${new Date(health.last_poll_ok_at).toLocaleTimeString('fa-IR')}` : 'متصل و پایدار'}
        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-gradient-to-l from-emerald-500/25 via-teal-500/15 to-cyan-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-100 shadow-[0_4px_16px_-4px_rgba(16,185,129,0.5),inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl"
      >
        <Wifi className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
        <span>آنلاین</span>
        {typeof latency === 'number' && !compact && (
          <span className="tabular-nums rounded-md bg-emerald-950/60 px-1.5 py-0.5 text-[10px] text-emerald-200 border border-emerald-400/30">
            {latency}ms
          </span>
        )}
      </span>
    );
  }

  if (state === 'connecting') {
    return (
      <span
        title={health?.last_error || 'در حال تلاش برای برقراری مجدد اتصال با سرور تلگرام'}
        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/55 bg-gradient-to-l from-amber-500/25 via-orange-500/15 to-yellow-500/20 px-2.5 py-1 text-[11px] font-bold text-amber-100 shadow-[0_4px_16px_-4px_rgba(245,158,11,0.5),inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl"
      >
        <RefreshCw className="h-3.5 w-3.5 text-amber-300 animate-spin shrink-0" />
        <span>در حال تلاش برای اتصال</span>
        {attempts > 0 && !compact && (
          <span className="tabular-nums rounded-md bg-amber-950/60 px-1.5 py-0.5 text-[10px] text-amber-200 border border-amber-400/30">
            #{attempts}
          </span>
        )}
      </span>
    );
  }

  return (
    <span
      title={health?.last_error || 'ارتباط پولینگ با تلگرام برقرار نیست'}
      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/55 bg-gradient-to-l from-rose-500/25 via-pink-500/15 to-red-500/20 px-2.5 py-1 text-[11px] font-bold text-rose-100 shadow-[0_4px_16px_-4px_rgba(244,63,94,0.48),inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl"
    >
      <WifiOff className="h-3.5 w-3.5 text-rose-300 shrink-0" />
      <span>قطع</span>
    </span>
  );
};

export interface MasterHealthSnapshot {
  running: boolean;
  username: string;
  hasToken: boolean;
  state?: BotConnectionState;
  latency_ms?: number | null;
  reconnect_attempts?: number;
  lastPollOkAt?: string;
  lastPollError?: string;
  updatesReceived?: number;
}

export const BotConnectionMonitorSection: React.FC<{
  bots: BotRecord[];
  masterBot?: MasterHealthSnapshot | null;
  summary?: BotHealthSummary | null;
  onSelectBot?: (bot: BotRecord) => void;
  onRefresh?: () => void;
  title?: string;
}> = ({ bots, masterBot, summary, onSelectBot, onRefresh, title = 'وضعیت سلامت اتصال ربات‌ها (مانیتورینگ زنده)' }) => {
  const computed = React.useMemo(() => {
    if (summary && bots.length === 0) return summary;
    let online = 0;
    let connecting = 0;
    let disconnected = 0;
    let latSum = 0;
    let latCount = 0;
    for (const b of bots) {
      const st = resolveBotConnectionState(b.connection_health, b.status, b.is_live_polling);
      if (st === 'online') online += 1;
      else if (st === 'connecting') connecting += 1;
      else disconnected += 1;
      const lat = b.connection_health?.latency_ms;
      if (typeof lat === 'number' && Number.isFinite(lat)) {
        latSum += lat;
        latCount += 1;
      }
    }
    return {
      total: bots.length || summary?.total || 0,
      online: bots.length ? online : summary?.online || 0,
      connecting: bots.length ? connecting : summary?.connecting || 0,
      disconnected: bots.length ? disconnected : summary?.disconnected || 0,
      avg_latency_ms: latCount > 0 ? Math.round(latSum / latCount) : summary?.avg_latency_ms ?? null,
    };
  }, [bots, summary]);

  const masterState: BotConnectionState = masterBot?.state
    ? masterBot.state
    : masterBot?.running
    ? 'online'
    : 'disconnected';

  return (
    <div className="pomp-glass-card rounded-3xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-cyan-300/40 bg-gradient-to-br from-cyan-500/35 via-violet-500/30 to-emerald-500/30 shadow-[0_8px_24px_-6px_rgba(6,182,212,0.55),inset_0_1px_0_rgba(255,255,255,0.4)]">
            <Activity className="h-5 w-5 text-cyan-200" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-white">{title}</h3>
            <p className="text-[11px] text-slate-300">
              پایش لحظه‌ای پالس ارتباطی، پینگ سرور تلگرام و وضعیت اتصال تمام ربات‌ها
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {masterBot && (
            <div className="flex items-center gap-2 rounded-2xl border border-white/20 bg-white/5 px-3 py-1.5 backdrop-blur-xl">
              <Radio className="h-3.5 w-3.5 text-purple-300" />
              <span className="text-[11px] text-slate-200 font-semibold">ربات مادر @{masterBot.username}:</span>
              <BotConnectionBadge
                health={{
                  state: masterState,
                  is_polling: masterBot.running,
                  latency_ms: masterBot.latency_ms ?? null,
                  reconnect_attempts: masterBot.reconnect_attempts ?? 0,
                  last_attempt_at: null,
                  last_poll_ok_at: masterBot.lastPollOkAt || null,
                  last_error: masterBot.lastPollError || null,
                  updates_received: masterBot.updatesReceived || 0,
                }}
                isLivePolling={masterBot.running}
              />
            </div>
          )}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="pomp-glass-btn pomp-glass-btn-cyan rounded-2xl px-3 py-2 text-xs font-bold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              بروزرسانی سلامت
            </button>
          )}
        </div>
      </div>

      {/* Color-coded graphic status overview */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="pomp-glass-card pomp-glass-card-emerald rounded-2xl p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-emerald-200/90">ربات‌های آنلاین</div>
            <div className="text-2xl font-black text-white tabular-nums mt-0.5">{computed.online}</div>
            <div className="text-[10px] text-emerald-200/75 mt-0.5">اتصال پایدار و زنده</div>
          </div>
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-400/20 border border-emerald-300/45 shadow-inner">
            <Wifi className="h-5 w-5 text-emerald-300" />
          </div>
        </div>

        <div className="pomp-glass-card pomp-glass-card-gold rounded-2xl p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-amber-200/90">در حال تلاش برای اتصال</div>
            <div className="text-2xl font-black text-white tabular-nums mt-0.5">{computed.connecting}</div>
            <div className="text-[10px] text-amber-200/75 mt-0.5">بازنشانی خودکار پولینگ</div>
          </div>
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400/20 border border-amber-300/45 shadow-inner">
            <RefreshCw className={`h-5 w-5 text-amber-300 ${computed.connecting > 0 ? 'animate-spin' : ''}`} />
          </div>
        </div>

        <div className="pomp-glass-card pomp-glass-card-danger rounded-2xl p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-rose-200/90">ربات‌های قطع</div>
            <div className="text-2xl font-black text-white tabular-nums mt-0.5">{computed.disconnected}</div>
            <div className="text-[10px] text-rose-200/75 mt-0.5">نیاز به بررسی یا راه‌اندازی</div>
          </div>
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-400/20 border border-rose-300/45 shadow-inner">
            <WifiOff className="h-5 w-5 text-rose-300" />
          </div>
        </div>

        <div className="pomp-glass-card pomp-glass-card-cyan rounded-2xl p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-cyan-200/90">میانگین پینگ تلگرام</div>
            <div className="text-2xl font-black text-white tabular-nums mt-0.5">
              {computed.avg_latency_ms !== null ? `${computed.avg_latency_ms}ms` : '—'}
            </div>
            <div className="text-[10px] text-cyan-200/75 mt-0.5">از مجموع {computed.total} ربات</div>
          </div>
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-400/20 border border-cyan-300/45 shadow-inner">
            <Server className="h-5 w-5 text-cyan-300" />
          </div>
        </div>
      </div>

      {/* Visual per-bot connection tiles */}
      {bots.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {bots.slice(0, 12).map((b) => {
            const st = resolveBotConnectionState(b.connection_health, b.status, b.is_live_polling);
            const cardTint =
              st === 'online'
                ? 'border-emerald-400/35 bg-gradient-to-l from-emerald-500/12 via-slate-900/55 to-cyan-500/10 hover:border-emerald-300/60'
                : st === 'connecting'
                ? 'border-amber-400/40 bg-gradient-to-l from-amber-500/14 via-slate-900/55 to-orange-500/10 hover:border-amber-300/65'
                : 'border-rose-400/40 bg-gradient-to-l from-rose-500/14 via-slate-900/55 to-pink-500/10 hover:border-rose-300/65';
            const lastPingStr = b.connection_health?.last_poll_ok_at
              ? new Date(b.connection_health.last_poll_ok_at).toLocaleTimeString('fa-IR')
              : b.last_heartbeat_at
              ? new Date(b.last_heartbeat_at).toLocaleTimeString('fa-IR')
              : '—';

            return (
              <button
                key={b.id}
                type="button"
                onClick={() => onSelectBot?.(b)}
                className={`text-right rounded-2xl border px-3.5 py-2.5 backdrop-blur-xl transition-all flex items-center justify-between gap-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] ${cardTint}`}
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                      st === 'online'
                        ? 'border-emerald-300/45 bg-emerald-500/20 text-emerald-200'
                        : st === 'connecting'
                        ? 'border-amber-300/45 bg-amber-500/20 text-amber-200'
                        : 'border-rose-300/45 bg-rose-500/20 text-rose-200'
                    }`}
                  >
                    {st === 'online' ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : st === 'connecting' ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <AlertTriangle className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-extrabold text-white">{b.shop_name}</div>
                    <div className="flex items-center gap-2 text-[10px] text-slate-300 font-mono truncate">
                      <span>@{b.bot_username}</span>
                      <span className="inline-flex items-center gap-0.5 text-slate-400">
                        <Clock className="h-2.5 w-2.5" />
                        {lastPingStr}
                      </span>
                    </div>
                  </div>
                </div>
                <BotConnectionBadge health={b.connection_health} fallbackStatus={b.status} isLivePolling={b.is_live_polling} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
