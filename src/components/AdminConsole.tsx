import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Copy,
  Cpu,
  Database,
  Download,
  Globe,
  Lock,
  Play,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest, getAuthToken, resolveApiUrl } from '../api';
import { BotConnectionBadge, BotConnectionMonitorSection } from './BotConnectionHealthCard';
import { BotFatherMiniAppSyncCard } from './BotFatherMiniAppSyncCard';
import { AnalyticsAreaChart } from './Charts';
import { ForcedChannelsEditor, type ForcedChannelCheckResult } from './ForcedChannelsEditor';
import type { AiProviderStatus, BotConnectionState, BotHealthSummary, BotRecord, PlatformEventRecord, UserProfile } from '../types';

type AdminTab =
  | 'stats'
  | 'master_bot'
  | 'cloudflare'
  | 'users'
  | 'all_bots'
  | 'active_bots'
  | 'stopped_bots'
  | 'ai'
  | 'events'
  | 'settings'
  | 'resources'
  | 'security'
  | 'backups';

interface AdminOverview {
  stats: {
    total_users: number;
    banned_users: number;
    total_bots: number;
    active_bots: number;
    stopped_bots: number;
    error_bots: number;
    total_customers: number;
    total_orders: number;
    total_revenue_toman: number;
  };
  series_7d: Array<{ date: string; bots_created: number; orders: number }>;
  master_bot: {
    running: boolean;
    username: string;
    hasToken: boolean;
    state?: BotConnectionState;
    latency_ms?: number | null;
    reconnect_attempts?: number;
    lastPollOkAt?: string;
    lastPollError?: string;
    updatesReceived?: number;
  };
  bots_health_summary?: BotHealthSummary;
  server_resources: {
    uptime_seconds: number;
    rss_mb: number;
    heap_used_mb: number;
    total_ram_mb: number;
    free_ram_mb: number;
    cpu_count: number;
    load_avg: number[];
    node_version: string;
    db_size_kb: number;
  };
  security: {
    dedicated_encryption_key: boolean;
    owner_verified?: boolean;
    ai_providers: AiProviderStatus[];
  };
  settings: Record<string, string>;
}

interface BackupRow {
  id: string;
  filename: string;
  size_bytes: number;
  bots_count: number;
  users_count: number;
  created_by: string;
  created_at: string;
}

export function AdminConsole() {
  const [tab, setTab] = useState<AdminTab>('stats');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<Array<UserProfile & { bots_count: number }>>([]);
  const [bots, setBots] = useState<BotRecord[]>([]);
  const [events, setEvents] = useState<PlatformEventRecord[]>([]);
  const [backups, setBackups] = useState<BackupRow[]>([]);
  const [masterTokenInput, setMasterTokenInput] = useState('');
  const [masterForcedChannel, setMasterForcedChannel] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [botSearch, setBotSearch] = useState('');
  const [botPage, setBotPage] = useState(1);
  const [selectedBotIds, setSelectedBotIds] = useState<string[]>([]);
  const [confirmDeleteBotId, setConfirmDeleteBotId] = useState<string | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  // Cloudflare Workers + Custom Domain state
  const [cfAccountId, setCfAccountId] = useState('');
  const [cfApiToken, setCfApiToken] = useState('');
  const [cfScriptName, setCfScriptName] = useState('pompnet-edge');
  const [cfCustomDomain, setCfCustomDomain] = useState('mohammadpompnetpanel.paroond.ir');
  const [cfOriginUrl, setCfOriginUrl] = useState('');
  const [cfSetAsPublicUrl, setCfSetAsPublicUrl] = useState(true);
  const [cfScriptsData, setCfScriptsData] = useState<{
    default_custom_domain: string;
    custom_domain: string;
    saved_worker_url: string;
    saved_public_app_url: string;
    upstream_origin: string;
    script_name: string;
    scripts: { reverseProxyWorker: string; standaloneBotWorker: string; wranglerToml: string };
  } | null>(null);
  const [cfCopied, setCfCopied] = useState<string | null>(null);
  const [cfDeployOutput, setCfDeployOutput] = useState<{
    worker_url: string | null;
    custom_domain: string;
    custom_domain_url: string;
    custom_domain_bound: boolean;
    custom_domain_note: string;
    public_app_url: string;
  } | null>(null);
  const [cfDiag, setCfDiag] = useState<{
    custom_domain: string;
    dns_ips: string[];
    dns_error?: string;
    upstream_origin: string;
    origin_status: number;
    origin_ok: boolean;
    origin_note: string;
    domain_status: number;
    domain_ok: boolean;
    domain_note: string;
  } | null>(null);

  const loadCloudflareDiagnose = useCallback(async (domain?: string) => {
    try {
      const qs = domain ? `?custom_domain=${encodeURIComponent(domain)}` : '';
      const d = await apiRequest<{
        custom_domain: string;
        dns_ips: string[];
        dns_error?: string;
        upstream_origin: string;
        origin_status: number;
        origin_ok: boolean;
        origin_note: string;
        domain_status: number;
        domain_ok: boolean;
        domain_note: string;
      }>(`/api/admin/cloudflare/diagnose${qs}`);
      setCfDiag(d);
    } catch {
      // ignore
    }
  }, []);

  const loadCloudflareBundle = useCallback(async (opts?: { scriptName?: string; customDomain?: string; originUrl?: string }) => {
    try {
      const qs = new URLSearchParams();
      if (opts?.scriptName) qs.set('script_name', opts.scriptName);
      if (opts?.customDomain) qs.set('custom_domain', opts.customDomain);
      if (opts?.originUrl) qs.set('origin_url', opts.originUrl);
      const res = await apiRequest<{
        default_custom_domain: string;
        custom_domain: string;
        saved_worker_url: string;
        saved_public_app_url: string;
        upstream_origin: string;
        script_name: string;
        scripts: { reverseProxyWorker: string; standaloneBotWorker: string; wranglerToml: string };
      }>(`/api/admin/cloudflare/scripts?${qs.toString()}`);
      setCfScriptsData(res);
      setCfCustomDomain((prev) => prev || res.custom_domain || res.default_custom_domain);
      setCfOriginUrl((prev) => prev || res.upstream_origin || '');
    } catch {
      // ignore if unavailable
    }
  }, []);

  const loadAdminData = useCallback(async () => {
    try {
      const [ov, us, bt, ev, bk] = await Promise.all([
        apiRequest<AdminOverview>('/api/admin/overview'),
        apiRequest<{ users: Array<UserProfile & { bots_count: number }> }>('/api/admin/users'),
        apiRequest<{ bots: BotRecord[] }>('/api/admin/bots'),
        apiRequest<{ events: PlatformEventRecord[] }>('/api/admin/events'),
        apiRequest<{ backups: BackupRow[] }>('/api/admin/backups'),
      ]);
      setOverview(ov);
      setMasterForcedChannel(ov.settings.master_forced_channel || '');
      if (ov.settings.cloudflare_custom_domain) {
        setCfCustomDomain(ov.settings.cloudflare_custom_domain);
      }
      setUsers(us.users);
      setBots(bt.bots);
      setEvents(ev.events);
      setBackups(bk.backups);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در بارگذاری پنل مدیر' });
    }
  }, []);

  useEffect(() => {
    void loadAdminData();
    void loadCloudflareBundle();
    void loadCloudflareDiagnose();
  }, [loadAdminData, loadCloudflareBundle, loadCloudflareDiagnose]);

  const handleMasterBotAction = async (action: 'configure_and_start' | 'start' | 'stop' | 'set_webhook') => {
    setBusy(true);
    setNotice(null);
    try {
      await apiRequest('/api/admin/master-bot', {
        method: 'POST',
        body: JSON.stringify({
          action,
          token: masterTokenInput,
          webhook_base_url: action === 'set_webhook' ? window.location.origin : undefined,
        }),
      });
      setMasterTokenInput('');
      await loadAdminData();
      setNotice({
        type: 'ok',
        text:
          action === 'stop'
            ? 'ربات مادر متوقف شد.'
            : action === 'set_webhook'
            ? 'Webhook ربات مادر روی دامنه فعلی با موفقیت تنظیم شد.'
            : 'ربات مادر با موفقیت متصل و در حالت Polling فعال شد.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطای ربات مادر' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMasterForcedChannel = async (nextChannel: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ master_forced_channel: nextChannel.trim() }),
      });
      await loadAdminData();
      setNotice({
        type: 'ok',
        text: nextChannel.trim()
          ? `عضویت اجباری بات مادر روی «${nextChannel.trim()}» فعال شد.`
          : 'عضویت اجباری بات مادر غیرفعال شد.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ذخیره عضویت اجباری' });
    } finally {
      setBusy(false);
    }
  };

  const handleBotAction = async (botId: string, action: 'start' | 'stop' | 'restart' | 'delete') => {
    setBusy(true);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/bots/${botId}/action`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      setConfirmDeleteBotId(null);
      setSelectedBotIds((prev) => prev.filter((id) => id !== botId));
      await loadAdminData();
      setNotice({
        type: 'ok',
        text:
          action === 'delete'
            ? 'ربات با موفقیت حذف شد.'
            : action === 'start'
            ? 'ربات روشن شد.'
            : action === 'stop'
            ? 'ربات متوقف شد.'
            : 'ربات ری‌استارت شد.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا' });
    } finally {
      setBusy(false);
    }
  };

  const handleBulkBotAction = async (action: 'start' | 'stop' | 'restart' | 'delete') => {
    if (selectedBotIds.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; succeeded: number; failed: number; total: number }>(
        '/api/admin/bots/bulk',
        {
          method: 'POST',
          body: JSON.stringify({ bot_ids: selectedBotIds, action }),
        }
      );
      setConfirmBulkDelete(false);
      setSelectedBotIds([]);
      await loadAdminData();
      setNotice({
        type: res.failed > 0 ? 'err' : 'ok',
        text: `عملیات گروهی (${action}) انجام شد: ${res.succeeded.toLocaleString('fa-IR')} موفق از ${res.total.toLocaleString('fa-IR')}${res.failed ? ` (${res.failed} ناموفق)` : ''}.`,
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در عملیات گروهی' });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadBackup = async (backup: BackupRow) => {
    const token = getAuthToken();
    const res = await fetch(resolveApiUrl(`/api/admin/backups/${backup.id}/download`), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = backup.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof Activity; activeCls: string }> = [
    { id: 'stats', label: 'داشبورد مالک', icon: Activity, activeCls: 'pomp-glass-btn-purple' },
    { id: 'master_bot', label: 'ربات مادر (MOHAMMAD POMPNET)', icon: Bot, activeCls: 'pomp-glass-btn-gold' },
    { id: 'cloudflare', label: 'استقرار کلودفلر و دامنه', icon: Cloud, activeCls: 'pomp-glass-btn-cyan' },
    { id: 'users', label: 'مدیریت کاربران', icon: Users, activeCls: 'pomp-glass-btn-violet' },
    { id: 'all_bots', label: 'تمام ربات‌ها', icon: Bot, activeCls: 'pomp-glass-btn-purple' },
    { id: 'active_bots', label: 'ربات‌های فعال', icon: Play, activeCls: 'pomp-glass-btn-success' },
    { id: 'stopped_bots', label: 'ربات‌های متوقف', icon: Square, activeCls: 'pomp-glass-btn-orange' },
    { id: 'ai', label: 'تنظیمات هوش مصنوعی', icon: Cpu, activeCls: 'pomp-glass-btn-violet' },
    { id: 'events', label: 'گزارش رویدادها', icon: Activity, activeCls: 'pomp-glass-btn-cyan' },
    { id: 'settings', label: 'تنظیمات سیستم', icon: Settings, activeCls: 'pomp-glass-btn-gold' },
    { id: 'resources', label: 'منابع سرور', icon: Cpu, activeCls: 'pomp-glass-btn-success' },
    { id: 'security', label: 'امنیت', icon: Shield, activeCls: 'pomp-glass-btn-danger' },
    { id: 'backups', label: 'پشتیبان‌گیری', icon: Database, activeCls: 'pomp-glass-btn-purple' },
  ];

  const baseBots =
    tab === 'active_bots'
      ? bots.filter((b) => b.status === 'active')
      : tab === 'stopped_bots'
      ? bots.filter((b) => b.status !== 'active')
      : bots;

  const q = botSearch.trim().toLowerCase();
  const filteredBots = q
    ? baseBots.filter(
        (b) =>
          b.shop_name.toLowerCase().includes(q) ||
          b.bot_username.toLowerCase().includes(q) ||
          (b.owner_full_name || '').toLowerCase().includes(q) ||
          (b.owner_username || '').toLowerCase().includes(q)
      )
    : baseBots;

  const BOTS_PER_PAGE = 20;
  const totalBotPages = Math.max(1, Math.ceil(filteredBots.length / BOTS_PER_PAGE));
  const safeBotPage = Math.min(botPage, totalBotPages);
  const pagedBots = filteredBots.slice((safeBotPage - 1) * BOTS_PER_PAGE, safeBotPage * BOTS_PER_PAGE);

  useEffect(() => {
    setBotPage(1);
    setConfirmDeleteBotId(null);
    setConfirmBulkDelete(false);
  }, [tab, botSearch]);

  return (
    <div className="space-y-6">
      <div className="pomp-glass-card pomp-glass-card-purple rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs text-cyan-300 font-mono mb-1" dir="ltr">👑 POMP NET MOHAMMAD · OWNER CONSOLE</div>
          <h2 className="text-xl font-bold text-white">پنل اختصاصی مالک و مدیریت ربات مادر</h2>
        </div>
        <button
          onClick={() => void loadAdminData()}
          className="pomp-glass-btn pomp-glass-btn-cyan px-4 py-2 rounded-xl text-xs font-semibold"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          به‌روزرسانی آنی
        </button>
      </div>

      {notice && (
        <div
          className={`p-4 rounded-xl border backdrop-blur-md text-sm ${
            notice.type === 'ok'
              ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
              : 'bg-rose-500/12 border-rose-500/35 text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-white/10">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`pomp-glass-btn px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                tab === item.id ? item.activeCls : 'text-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {overview && tab === 'stats' && (
        <div className="space-y-6">
          {!overview.master_bot.hasToken ? (
            <div className="pomp-glass-card pomp-glass-card-cyan rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-bold text-white">فعال‌سازی فوری ربات مادر MOHAMMAD POMPNET</div>
                <p className="text-xs text-slate-300">
                  توکن ربات مادر دریافتی از @BotFather را وارد کنید تا بلافاصله در تلگرام فعال شود و کاربران با زدن /start ربات‌های رایگان خود را بسازند.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 min-w-[300px]">
                <input
                  type="password"
                  dir="ltr"
                  value={masterTokenInput}
                  onChange={(e) => setMasterTokenInput(e.target.value)}
                  placeholder="توکن ربات مادر از @BotFather"
                  className="flex-1 px-3.5 py-2 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                />
                <button
                  disabled={busy || !masterTokenInput.trim()}
                  onClick={() => void handleMasterBotAction('configure_and_start')}
                  className="pomp-glass-btn pomp-glass-btn-success px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  نصب و فعال‌سازی آنی
                </button>
              </div>
            </div>
          ) : (
            <div className="pomp-glass-card pomp-glass-card-purple rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-bold text-white flex items-center gap-2">
                  <span>کنترل آنی ربات مادر (@{overview.master_bot.username})</span>
                  <span className="text-xs font-medium text-emerald-400">
                    — 🟢 قفل ۲۴/۷ دائمی (روشن و متصل)
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  عضویت اجباری بات مادر:{' '}
                  <span className="font-mono text-sky-300" dir="ltr">
                    {overview.settings.master_forced_channel || 'غیرفعال'}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleMasterBotAction('start')}
                  className="pomp-glass-btn pomp-glass-btn-success px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                  title="ربات مادر در حالت ۲۴/۷ دائمی فعال است"
                >
                  <Play className="w-3.5 h-3.5" />
                  بررسی اتصال ۲۴/۷
                </button>
                <button
                  disabled={busy}
                  onClick={() => void handleMasterBotAction('set_webhook')}
                  className="pomp-glass-btn pomp-glass-btn-cyan px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  تنظیم Webhook روی دامنه فعلی
                </button>
                <button
                  onClick={() => setTab('master_bot')}
                  className="pomp-glass-btn pomp-glass-btn-violet px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  تنظیم عضویت اجباری
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'کل کاربران', value: overview.stats.total_users, cls: 'pomp-glass-card-purple' },
              { label: 'ربات‌های فعال / کل', value: `${overview.stats.active_bots} / ${overview.stats.total_bots}`, cls: 'pomp-glass-card-emerald' },
              { label: 'کل مشتریان ربات‌ها', value: overview.stats.total_customers, cls: 'pomp-glass-card-cyan' },
              { label: 'کل فروش شبکه (تومان)', value: overview.stats.total_revenue_toman.toLocaleString('fa-IR'), cls: 'pomp-glass-card-gold' },
            ].map((k) => (
              <div key={k.label} className={`pomp-glass-card ${k.cls} rounded-2xl p-5`}>
                <div className="text-xs text-slate-300 mb-1.5">{k.label}</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-white">{k.value}</div>
              </div>
            ))}
          </div>

          <BotConnectionMonitorSection
            bots={bots}
            masterBot={overview.master_bot}
            summary={overview.bots_health_summary}
            onRefresh={() => void loadAdminData()}
            title="مانیتورینگ زنده سلامت اتصال ناوگان ربات‌ها"
          />

          <div className="pomp-glass-card rounded-2xl p-6">
            <h3 className="text-base font-semibold text-white mb-4">روند ۷ روز اخیر ساخت ربات و سفارش‌ها</h3>
            <AnalyticsAreaChart
              data={overview.series_7d.map((p) => ({ label: p.date, primary: p.bots_created, secondary: p.orders }))}
              primaryLabel="ربات‌های ساخته‌شده"
              secondaryLabel="سفارش‌های ثبت‌شده"
            />
          </div>
        </div>
      )}

      {overview && tab === 'master_bot' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="pomp-glass-card pomp-glass-card-purple rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">وضعیت ربات مادر تلگرام</h3>
            <div className="text-sm text-slate-300 space-y-2">
              <div>نام کاربری: <span className="font-mono text-sky-400" dir="ltr">@{overview.master_bot.username}</span></div>
              <div>
                وضعیت فعلی:{' '}
                <span className={overview.master_bot.running ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'}>
                  {overview.master_bot.running ? 'در حال اجرا و پاسخگویی (Polling)' : 'کاملاً متوقف (خاموش)'}
                </span>
              </div>
              <div>
                توکن ذخیره‌شده:{' '}
                <span className="text-slate-200">{overview.master_bot.hasToken ? 'موجود و رمزنگاری‌شده (AES-256-GCM)' : 'تنظیم نشده'}</span>
              </div>
              <div>
                ساخت ربات با توکن توسط کاربران:{' '}
                <span
                  className={
                    overview.settings.public_bot_creation_enabled !== 'false'
                      ? 'text-emerald-400 font-medium'
                      : 'text-amber-400 font-medium'
                  }
                >
                  {overview.settings.public_bot_creation_enabled !== 'false'
                    ? 'فعال برای همه کاربران'
                    : 'غیرفعال (فقط مالک کل مجاز است)'}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              {overview.master_bot.hasToken && !overview.master_bot.running && (
                <button
                  disabled={busy}
                  onClick={() => void handleMasterBotAction('start')}
                  className="pomp-glass-btn pomp-glass-btn-success px-4 py-2 rounded-xl text-sm font-semibold"
                >
                  روشن کردن ربات مادر (Polling)
                </button>
              )}
              {overview.master_bot.hasToken && (
                <button
                  disabled={busy}
                  onClick={() => void handleMasterBotAction('set_webhook')}
                  className="pomp-glass-btn pomp-glass-btn-cyan px-4 py-2 rounded-xl text-sm font-semibold"
                >
                  ثبت Webhook روی این دامنه
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleMasterBotAction('start')}
                className="pomp-glass-btn pomp-glass-btn-success px-4 py-2 rounded-xl text-sm font-semibold"
                title="ربات مادر در حالت ۲۴/۷ دائمی فعال است"
              >
                🟢 قفل ۲۴/۷ دائمی (ربات مادر همیشه آنلاین است)
              </button>
              <button
                disabled={busy}
                onClick={async () => {
                  const nextVal = overview.settings.public_bot_creation_enabled !== 'false' ? 'false' : 'true';
                  await apiRequest('/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({ public_bot_creation_enabled: nextVal }),
                  });
                  await loadAdminData();
                  setNotice({
                    type: 'ok',
                    text:
                      nextVal === 'true'
                        ? 'ساخت ربات جدید با توکن برای همه کاربران فعال شد.'
                        : 'ساخت ربات جدید با توکن برای کاربران غیرفعال شد (فقط شما به‌عنوان مالک کل دسترسی دارید).',
                  });
                }}
                className={`pomp-glass-btn px-4 py-2 rounded-xl text-sm font-semibold ${
                  overview.settings.public_bot_creation_enabled !== 'false'
                    ? 'pomp-glass-btn-orange'
                    : 'pomp-glass-btn-success'
                }`}
              >
                {overview.settings.public_bot_creation_enabled !== 'false'
                  ? 'بستن ساخت ربات برای کاربران'
                  : 'باز کردن ساخت ربات برای کاربران'}
              </button>
              <a
                href="https://t.me/pompnetmtproxy9bot"
                target="_blank"
                rel="noreferrer"
                className="pomp-glass-btn pomp-glass-btn-violet px-4 py-2 rounded-xl text-sm font-semibold"
              >
                @pompnetmtproxy9bot
              </a>
            </div>
          </div>

          <div className="pomp-glass-card rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">ثبت یا جایگزینی امن توکن ربات مادر</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              توکن جدید دریافتی از @BotFather را وارد کنید. پس از اعتبارسنجی واقعی با Telegram Bot API، توکن با رمزنگاری AES-256-GCM ذخیره می‌شود و هرگز در رابط کاربری نمایش داده نخواهد شد.
            </p>
            <input
              type="password"
              dir="ltr"
              value={masterTokenInput}
              onChange={(e) => setMasterTokenInput(e.target.value)}
              placeholder="123456789:AA..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
            />
            <button
              disabled={busy || !masterTokenInput.trim()}
              onClick={() => void handleMasterBotAction('configure_and_start')}
              className="pomp-glass-btn pomp-glass-btn-purple px-5 py-2.5 rounded-xl text-sm font-semibold"
            >
              اعتبارسنجی، ذخیره امن و اجرای ربات مادر
            </button>
          </div>

          <div className="lg:col-span-2">
            <BotFatherMiniAppSyncCard
              mode="master"
              botUsername={overview.master_bot.username}
              authToken={getAuthToken() || undefined}
              onToast={(msg) => setNotice({ type: 'ok', text: msg })}
            />
          </div>

          <div className="lg:col-span-2 pomp-glass-card pomp-glass-card-cyan rounded-2xl p-6 space-y-4">
            <ForcedChannelsEditor
              value={masterForcedChannel}
              onChange={(next) => setMasterForcedChannel(next)}
              onVerify={
                overview.master_bot.hasToken
                  ? async (channelsRaw) => {
                      const res = await apiRequest<{ results: ForcedChannelCheckResult[] }>(
                        '/api/admin/master-bot/verify-forced-channels',
                        {
                          method: 'POST',
                          body: JSON.stringify({ channels: channelsRaw }),
                        }
                      );
                      return res.results;
                    }
                  : undefined
              }
              label={`عضویت اجباری چندکاناله ربات مادر (${overview.master_bot.hasToken ? `@${overview.master_bot.username}` : 'MOHAMMAD POMPNET'})`}
              hint="می‌توانید چند کانال عمومی یا خصوصی را به لیست اضافه کنید تا هر کاربر هنگام زدن /start یا ساخت ربات در ربات مادر ملزم به عضویت در همه آن‌ها شود."
            />
            <div className="flex flex-wrap items-center gap-3">
              <button
                disabled={busy}
                onClick={() => void handleSaveMasterForcedChannel(masterForcedChannel)}
                className="pomp-glass-btn pomp-glass-btn-success px-5 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap"
              >
                ذخیره لیست عضویت اجباری بات مادر
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="pomp-glass-card rounded-2xl p-5 overflow-x-auto">
          <h3 className="text-base font-semibold text-white mb-4">مدیریت کاربران ({users.length})</h3>
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400 border-b border-white/10">
              <tr>
                <th className="py-2 text-right">کاربر</th>
                <th className="py-2 text-right">شناسه تلگرام</th>
                <th className="py-2 text-right">تعداد ربات / سقف</th>
                <th className="py-2 text-right">وضعیت</th>
                <th className="py-2 text-left">مدیریت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3">
                    <div className="text-white font-medium">{u.full_name}</div>
                    <div className="text-xs font-mono text-slate-400">@{u.username}</div>
                  </td>
                  <td className="py-3 font-mono text-slate-300">
                    {u.role === 'super_admin' ? 'محرمانه (مالک)' : u.telegram_id || '—'}
                  </td>
                  <td className="py-3 font-mono tabular-nums text-slate-300">
                    {u.bots_count} / {u.max_bots_limit}
                  </td>
                  <td className="py-3">
                    <span className={u.status === 'active' ? 'text-emerald-400' : 'text-rose-400'}>
                      {u.status === 'active' ? 'فعال' : 'مسدود'}
                    </span>
                  </td>
                  <td className="py-3 text-left space-x-2 space-x-reverse whitespace-nowrap">
                    {u.role !== 'super_admin' && (
                      <>
                        <button
                          onClick={async () => {
                            await apiRequest(`/api/admin/users/${u.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ max_bots_limit: u.max_bots_limit + 5 }),
                            });
                            await loadAdminData();
                          }}
                          className="pomp-glass-btn pomp-glass-btn-cyan px-2.5 py-1 rounded-xl text-xs font-medium"
                        >
                          +۵ سقف ربات
                        </button>
                        <button
                          onClick={async () => {
                            await apiRequest(`/api/admin/users/${u.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: u.status === 'active' ? 'banned' : 'active' }),
                            });
                            await loadAdminData();
                          }}
                          className={`pomp-glass-btn px-2.5 py-1 rounded-xl text-xs font-medium ${
                            u.status === 'active' ? 'pomp-glass-btn-danger' : 'pomp-glass-btn-success'
                          }`}
                        >
                          {u.status === 'active' ? 'مسدود کردن' : 'رفع مسدودیت'}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(tab === 'all_bots' || tab === 'active_bots' || tab === 'stopped_bots') && (
        <div className="pomp-glass-card rounded-2xl p-5 space-y-4 overflow-x-auto">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-white">
                ربات‌های پلتفرم ({filteredBots.length.toLocaleString('fa-IR')} از {bots.length.toLocaleString('fa-IR')})
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">پشتیبانی از مدیریت و عملیات گروهی تا ۱,۰۰۰ ربات واقعی تلگرام</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  value={botSearch}
                  onChange={(e) => setBotSearch(e.target.value)}
                  placeholder="جستجوی نام، @یوزرنیم یا مالک..."
                  className="pr-9 pl-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white focus:border-purple-400 focus:outline-none min-w-[220px]"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const pageIds = pagedBots.map((b) => b.id);
                  const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedBotIds.includes(id));
                  if (allSelected) {
                    setSelectedBotIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                  } else {
                    setSelectedBotIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                  }
                }}
                className="pomp-glass-btn pomp-glass-btn-violet px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
              >
                {pagedBots.length > 0 && pagedBots.every((b) => selectedBotIds.includes(b.id))
                  ? 'لغو انتخاب صفحه'
                  : 'انتخاب این صفحه'}
              </button>
              <button
                type="button"
                onClick={() => void loadAdminData()}
                className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                بروزرسانی
              </button>
            </div>
          </div>

          {selectedBotIds.length > 0 && (
            <div className="pomp-glass-card pomp-glass-card-purple rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-semibold text-purple-100">
                {selectedBotIds.length.toLocaleString('fa-IR')} ربات انتخاب شده است
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBulkBotAction('start')}
                  className="pomp-glass-btn pomp-glass-btn-success px-3 py-1.5 rounded-xl text-xs font-semibold"
                >
                  <Play className="w-3.5 h-3.5" />
                  روشن کردن انتخاب‌شده‌ها
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBulkBotAction('restart')}
                  className="pomp-glass-btn pomp-glass-btn-violet px-3 py-1.5 rounded-xl text-xs font-semibold"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  ری‌استارت گروهی
                </button>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                  <Shield className="w-3.5 h-3.5" />
                  قفل ۲۴/۷ و ضدحذف دائمی فعال
                </span>
              </div>
            </div>
          )}

          {pagedBots.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">رباتی در این دسته یا جستجو یافت نشد.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-400 border-b border-white/10">
                <tr>
                  <th className="py-2 text-right w-8">انتخاب</th>
                  <th className="py-2 text-right">فروشگاه / ربات</th>
                  <th className="py-2 text-right">مالک</th>
                  <th className="py-2 text-right">مشتری / سفارش</th>
                  <th className="py-2 text-right">وضعیت</th>
                  <th className="py-2 text-left">کنترل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {pagedBots.map((b) => {
                  const checked = selectedBotIds.includes(b.id);
                  return (
                    <tr key={b.id} className={checked ? 'bg-purple-500/[0.06]' : ''}>
                      <td className="py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedBotIds((prev) => Array.from(new Set([...prev, b.id])));
                            } else {
                              setSelectedBotIds((prev) => prev.filter((id) => id !== b.id));
                            }
                          }}
                          className="rounded border-white/25 bg-black/40 cursor-pointer"
                          aria-label={`انتخاب ${b.shop_name}`}
                        />
                      </td>
                      <td className="py-3">
                        <div className="text-white font-medium">{b.shop_name}</div>
                        <div className="text-xs font-mono text-cyan-300" dir="ltr">@{b.bot_username}</div>
                      </td>
                      <td className="py-3 text-slate-300 text-xs">
                        {b.owner_full_name} (@{b.owner_username || 'user'})
                      </td>
                      <td className="py-3 font-mono tabular-nums text-slate-300">
                        {b.metrics.customers_count} / {b.metrics.orders_count}
                      </td>
                      <td className="py-3">
                        <div className="flex flex-col items-start gap-1">
                          <BotConnectionBadge
                            health={b.connection_health}
                            fallbackStatus={b.status}
                            isLivePolling={b.is_live_polling}
                          />
                          <span className="text-[10px] text-emerald-400">
                            وضعیت سرویس: 🟢 قفل ۲۴/۷ دائمی
                          </span>
                        </div>
                      </td>
                      <td className="py-3 text-left whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            disabled={busy}
                            onClick={() => void handleBotAction(b.id, 'start')}
                            className="pomp-glass-btn pomp-glass-btn-success px-2.5 py-1 rounded-xl text-xs font-medium"
                            title="ربات در حالت ۲۴/۷ دائمی فعال است"
                          >
                            🟢 روشن دائمی
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => void handleBotAction(b.id, 'restart')}
                            className="pomp-glass-btn pomp-glass-btn-violet px-2.5 py-1 rounded-xl text-xs font-medium"
                          >
                            ری‌استارت
                          </button>
                          <span
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-medium bg-cyan-500/15 border border-cyan-500/30 text-cyan-300"
                            title="ضدحذف دائمی فعال است"
                          >
                            <Lock className="w-3 h-3" />
                            محافظت‌شده
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {totalBotPages > 1 && (
            <div className="flex items-center justify-between pt-3 border-t border-white/10">
              <div className="text-xs text-slate-400 font-mono">
                صفحه {safeBotPage.toLocaleString('fa-IR')} از {totalBotPages.toLocaleString('fa-IR')}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeBotPage <= 1}
                  onClick={() => setBotPage((p) => Math.max(1, p - 1))}
                  className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-xs font-semibold"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                  صفحه قبل
                </button>
                <button
                  type="button"
                  disabled={safeBotPage >= totalBotPages}
                  onClick={() => setBotPage((p) => Math.min(totalBotPages, p + 1))}
                  className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-xs font-semibold"
                >
                  صفحه بعد
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {overview && tab === 'ai' && (
        <div className="pomp-glass-card rounded-2xl p-6 space-y-5 max-w-3xl">
          <h3 className="text-base font-semibold text-white">تنظیمات ارائه‌دهندگان هوش مصنوعی</h3>
          <p className="text-xs text-slate-400">
            کلیدهای API صرفاً از طریق Secrets / Environment Variables سرور خوانده می‌شوند و در پنل نمایش داده نمی‌شوند.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {overview.security.ai_providers.map((p) => (
              <div key={p.id} className="p-4 rounded-xl bg-black/30 border border-white/10">
                <div className="font-medium text-white text-sm">{p.name}</div>
                <div className={`text-xs mt-1 ${p.configured ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {p.configured ? 'متصل و آماده' : 'غیرفعال (بدون کلید در Secrets)'}
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1">ارائه‌دهنده پیش‌فرض</label>
              <select
                value={overview.settings.ai_provider || 'gemini'}
                onChange={async (e) => {
                  await apiRequest('/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({ ai_provider: e.target.value }),
                  });
                  await loadAdminData();
                }}
                className="w-full px-3 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI</option>
                <option value="deepseek">DeepSeek</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">مدل پیش‌فرض</label>
              <select
                value={overview.settings.ai_model || 'gemini-4-hydrogen'}
                onChange={async (e) => {
                  await apiRequest('/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({ ai_model: e.target.value }),
                  });
                  await loadAdminData();
                }}
                className="w-full px-3 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
              >
                <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
                <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite</option>
                <option value="gpt-4o-mini">gpt-4o-mini</option>
                <option value="deepseek-chat">deepseek-chat</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {tab === 'events' && (
        <div className="pomp-glass-card rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-white">گزارش رویدادها و لاگ سیستم ({events.length})</h3>
          <div className="divide-y divide-white/5 max-h-[500px] overflow-y-auto">
            {events.map((ev) => (
              <div key={ev.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                <div>
                  <span className={ev.severity === 'error' || ev.severity === 'security' ? 'text-rose-400 font-medium' : 'text-white font-medium'}>
                    {ev.title}
                  </span>
                  <div className="text-xs text-slate-400 mt-0.5">{ev.message}</div>
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                  {ev.notified_master_admin === 1 ? 'ارسال‌شده به تلگرام · ' : ''}
                  {new Date(ev.created_at).toLocaleString('fa-IR')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {overview && tab === 'settings' && (
        <div className="pomp-glass-card rounded-2xl p-6 space-y-4 max-w-2xl">
          <h3 className="text-base font-semibold text-white">تنظیمات سراسری پلتفرم</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex items-center justify-between p-3 rounded-xl bg-black/30 border border-white/10 text-sm cursor-pointer">
              <span>ثبت‌نام رایگان کاربران جدید</span>
              <input
                type="checkbox"
                checked={overview.settings.registration_enabled === 'true'}
                onChange={async (e) => {
                  await apiRequest('/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({ registration_enabled: e.target.checked }),
                  });
                  await loadAdminData();
                }}
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl bg-black/30 border border-white/10 text-sm cursor-pointer">
              <span>حالت تعمیر و نگهداری</span>
              <input
                type="checkbox"
                checked={overview.settings.maintenance_mode === 'true'}
                onChange={async (e) => {
                  await apiRequest('/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({ maintenance_mode: e.target.checked }),
                  });
                  await loadAdminData();
                }}
              />
            </label>
            <label className="md:col-span-2 flex items-center justify-between p-3 rounded-xl bg-black/30 border border-white/10 text-sm cursor-pointer">
              <span>اجازه ساخت ربات جدید با توکن توسط کاربران عادی (سایت، ربات مادر و مینی‌اپ)</span>
              <input
                type="checkbox"
                checked={overview.settings.public_bot_creation_enabled !== 'false'}
                onChange={async (e) => {
                  await apiRequest('/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({ public_bot_creation_enabled: e.target.checked }),
                  });
                  await loadAdminData();
                }}
              />
            </label>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">سقف پیش‌فرض ربات</label>
              <input
                type="number"
                defaultValue={overview.settings.default_max_bots_per_user || '5'}
                onBlur={async (e) => {
                  await apiRequest('/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({ default_max_bots_per_user: e.target.value }),
                  });
                }}
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">سقف روزانه AI</label>
              <input
                type="number"
                defaultValue={overview.settings.default_ai_daily_limit || '50'}
                onBlur={async (e) => {
                  await apiRequest('/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({ default_ai_daily_limit: e.target.value }),
                  });
                }}
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">محدودیت درخواست (RPM)</label>
              <input
                type="number"
                defaultValue={overview.settings.rate_limit_rpm || '90'}
                onBlur={async (e) => {
                  await apiRequest('/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({ rate_limit_rpm: e.target.value }),
                  });
                }}
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
            </div>
          </div>
          <div className="pt-2 border-t border-white/10 space-y-2">
            <label className="block text-xs text-slate-400">کانال عضویت اجباری بات مادر (@{overview.master_bot.username})</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                dir="ltr"
                value={masterForcedChannel}
                onChange={(e) => setMasterForcedChannel(e.target.value)}
                placeholder="@your_channel  or  -1001234567890|https://t.me/+..."
                className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
              <button
                disabled={busy}
                onClick={() => void handleSaveMasterForcedChannel(masterForcedChannel)}
                className="pomp-glass-btn pomp-glass-btn-success px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
              >
                ذخیره کانال بات مادر
              </button>
            </div>
          </div>
        </div>
      )}

      {overview && tab === 'resources' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'حافظه مصرفی Node (RSS)', value: `${overview.server_resources.rss_mb} MB`, cls: 'pomp-glass-card-purple' },
            { label: 'رم آزاد سرور', value: `${overview.server_resources.free_ram_mb} / ${overview.server_resources.total_ram_mb} MB`, cls: 'pomp-glass-card-cyan' },
            { label: 'زمان کارکرد (Uptime)', value: `${overview.server_resources.uptime_seconds}s`, cls: 'pomp-glass-card-emerald' },
            { label: 'حجم دیتابیس SQLite', value: `${overview.server_resources.db_size_kb} KB`, cls: 'pomp-glass-card-gold' },
          ].map((m) => (
            <div key={m.label} className={`pomp-glass-card ${m.cls} rounded-2xl p-5`}>
              <div className="text-xs text-slate-300 mb-1.5">{m.label}</div>
              <div className="text-xl font-bold font-mono tabular-nums text-white" dir="ltr">{m.value}</div>
            </div>
          ))}
        </div>
      )}

      {overview && tab === 'security' && (
        <div className="pomp-glass-card pomp-glass-card-danger rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <Lock className="w-4 h-4 text-violet-400" />
            وضعیت امنیت و محافظت از داده‌ها
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="p-4 rounded-xl bg-black/30 border border-white/10">
              <div className="text-slate-400 text-xs mb-1">رمزنگاری توکن‌ها (AES-256-GCM)</div>
              <div className="text-emerald-400 font-medium">فعال برای تمام توکن‌های ربات و پنل‌ها</div>
            </div>
            <div className="p-4 rounded-xl bg-black/30 border border-white/10">
              <div className="text-slate-400 text-xs mb-1">کلید رمزنگاری سرور (AES-256)</div>
              <div className="text-emerald-400 font-medium">
                {overview.security.dedicated_encryption_key
                  ? 'فعال از متغیر محیطی اختصاصی سرور'
                  : 'فعال و خودکار با کلید رمزنگاری پایدار سرور'}
              </div>
            </div>
          </div>
          <div className="pt-2">
            <h4 className="text-sm font-medium text-white mb-2">رویدادهای امنیتی اخیر</h4>
            {events.filter((e) => e.severity === 'security').length === 0 ? (
              <p className="text-xs text-slate-400">رویداد امنیتی مشکوکی ثبت نشده است.</p>
            ) : (
              <div className="space-y-2">
                {events
                  .filter((e) => e.severity === 'security')
                  .map((e) => (
                    <div key={e.id} className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-200">
                      {e.title} — {e.message}
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'cloudflare' && (
        <div className="space-y-6">
          {cfDiag && (
            <div className="pomp-glass-card pomp-glass-card-gold rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-white">عیب‌یابی زنده DNS دامنه، SSL و سرور مبدا</div>
                <button
                  type="button"
                  onClick={() => void loadCloudflareDiagnose(cfCustomDomain)}
                  className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  بررسی مجدد DNS و SSL
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className={`p-3 rounded-xl border ${cfDiag.domain_ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200' : 'bg-rose-500/10 border-rose-500/30 text-rose-200'}`}>
                  <div className="font-semibold mb-1">وضعیت فعلی دامنه ({cfDiag.custom_domain})</div>
                  <div className="font-mono text-[11px] mb-1" dir="ltr">
                    DNS IPs: {cfDiag.dns_ips.length ? cfDiag.dns_ips.join(', ') : cfDiag.dns_error || '—'}
                  </div>
                  <div>{cfDiag.domain_note}</div>
                </div>
                <div className={`p-3 rounded-xl border ${cfDiag.origin_ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200' : 'bg-amber-500/10 border-amber-500/30 text-amber-200'}`}>
                  <div className="font-semibold mb-1">وضعیت سرور مبدا (Shared App URL)</div>
                  <div className="font-mono text-[11px] mb-1 break-all" dir="ltr">
                    {cfDiag.upstream_origin} (HTTP {cfDiag.origin_status || '—'})
                  </div>
                  <div>{cfDiag.origin_note}</div>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="pomp-glass-card pomp-glass-card-cyan rounded-2xl p-4 space-y-1">
              <div className="text-xs text-slate-400">دامنه اختصاصی پیش‌فرض</div>
              <div className="text-sm font-mono font-bold text-sky-300" dir="ltr">
                {cfScriptsData?.custom_domain || cfCustomDomain || 'mohammadpompnetpanel.paroond.ir'}
              </div>
            </div>
            <div className="pomp-glass-card pomp-glass-card-emerald rounded-2xl p-4 space-y-2">
              <div className="text-xs text-slate-400">لینک رسمی سایت در دکمه‌های ربات</div>
              <div className="text-xs font-mono text-emerald-300 break-all" dir="ltr">
                {cfScriptsData?.saved_public_app_url || overview?.settings.public_app_url || 'https://ais-pre-tzldgcnrqvs3p3cqhiazcb-1017788827084.europe-west2.run.app'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const liveUrl = 'https://ais-pre-tzldgcnrqvs3p3cqhiazcb-1017788827084.europe-west2.run.app';
                      await apiRequest('/api/admin/settings', {
                        method: 'PATCH',
                        body: JSON.stringify({ public_app_url: liveUrl }),
                      });
                      await loadAdminData();
                      setNotice({ type: 'ok', text: `آدرس پنل وب روی لینک زنده اصلی (${liveUrl}) تنظیم شد.` });
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="pomp-glass-btn pomp-glass-btn-success px-3 py-1.5 rounded-xl text-[11px] font-semibold"
                >
                  قفل روی لینک زنده سایت (200)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const ghUrl = 'https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother';
                      await apiRequest('/api/admin/settings', {
                        method: 'PATCH',
                        body: JSON.stringify({ public_app_url: ghUrl }),
                      });
                      await loadAdminData();
                      setNotice({ type: 'ok', text: `آدرس پنل وب روی گیت‌هاب (${ghUrl}) تنظیم شد.` });
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-[11px] font-semibold"
                >
                  تنظیم روی GitHub Pages
                </button>
              </div>
            </div>
            <div className="pomp-glass-card rounded-2xl p-4 space-y-1">
              <div className="text-xs text-slate-400">آدرس سرور مبدا (ORIGIN_URL)</div>
              <div className="text-xs font-mono text-slate-200 break-all" dir="ltr">
                {cfOriginUrl || cfScriptsData?.upstream_origin || '—'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="pomp-glass-card rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Cloud className="w-5 h-5 text-sky-400" />
                <h3 className="text-base font-semibold text-white">انتشار خودکار روی Cloudflare Workers + اتصال دامنه</h3>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                مشخصات حساب کلودفلر خود را وارد کنید (API Token در دیتابیس ذخیره نمی‌شود). با زدن دکمه انتشار، اسکریپت Edge Reverse Proxy همراه با مسیر رله تلگرام <span className="font-mono text-sky-300">/tg-api</span> روی کلودفلر منتشر و به دامنه اختصاصی متصل می‌شود.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Cloudflare Account ID (۳۲ کاراکتر)</label>
                  <input
                    dir="ltr"
                    value={cfAccountId}
                    onChange={(e) => setCfAccountId(e.target.value)}
                    placeholder="32-char hex account id"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Cloudflare API Token (Edit Workers)</label>
                  <input
                    type="password"
                    dir="ltr"
                    value={cfApiToken}
                    onChange={(e) => setCfApiToken(e.target.value)}
                    placeholder="API Token (در سرور ذخیره نمی‌شود)"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">نام اسکریپت Worker</label>
                  <input
                    dir="ltr"
                    value={cfScriptName}
                    onChange={(e) => setCfScriptName(e.target.value)}
                    placeholder="pompnet-edge"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">دامنه اختصاصی (Custom Domain)</label>
                  <input
                    dir="ltr"
                    value={cfCustomDomain}
                    onChange={(e) => setCfCustomDomain(e.target.value)}
                    placeholder="mohammadpompnetpanel.paroond.ir"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">آدرس سرور مبدا (ORIGIN_URL — لینک اصلی RunApp، نه خود دامنه کلودفلر)</label>
                <input
                  dir="ltr"
                  value={cfOriginUrl}
                  onChange={(e) => setCfOriginUrl(e.target.value)}
                  placeholder="https://ais-dev-....run.app"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfSetAsPublicUrl}
                  onChange={(e) => setCfSetAsPublicUrl(e.target.checked)}
                />
                تنظیم خودکار دامنه / Worker به‌عنوان آدرس رسمی سایت در دکمه‌های «فقط دکمه سایت» و ربات مادر
              </label>

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setNotice(null);
                    try {
                      const res = await apiRequest<{ ok: boolean; account_name: string; subdomain: string }>(
                        '/api/admin/cloudflare/verify',
                        {
                          method: 'POST',
                          body: JSON.stringify({ account_id: cfAccountId, api_token: cfApiToken }),
                        }
                      );
                      setNotice({
                        type: 'ok',
                        text: `اتصال کلودفلر تایید شد: ${res.account_name}${res.subdomain ? ` (${res.subdomain}.workers.dev)` : ''}`,
                      });
                    } catch (err) {
                      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در تایید کلودفلر' });
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="pomp-glass-btn pomp-glass-btn-gold px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  بررسی اعتبار کلودفلر
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setNotice(null);
                    try {
                      const res = await apiRequest<{
                        ok: boolean;
                        worker_url: string | null;
                        custom_domain: string;
                        custom_domain_url: string;
                        custom_domain_bound: boolean;
                        custom_domain_note: string;
                        public_app_url: string;
                      }>('/api/admin/cloudflare/deploy', {
                        method: 'POST',
                        body: JSON.stringify({
                          account_id: cfAccountId,
                          api_token: cfApiToken,
                          script_name: cfScriptName,
                          custom_domain: cfCustomDomain,
                          origin_url: cfOriginUrl,
                          set_as_public_site_url: cfSetAsPublicUrl,
                        }),
                      });
                      setCfDeployOutput(res);
                      await loadAdminData();
                      await loadCloudflareBundle({
                        scriptName: cfScriptName,
                        customDomain: cfCustomDomain,
                        originUrl: cfOriginUrl,
                      });
                      setNotice({
                        type: 'ok',
                        text: `Worker با موفقیت منتشر شد${res.custom_domain_bound ? ` و دامنه ${res.custom_domain} متصل شد.` : '.'}`,
                      });
                    } catch (err) {
                      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در استقرار کلودفلر' });
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="pomp-glass-btn pomp-glass-btn-cyan px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  انتشار روی Cloudflare Workers و اتصال دامنه
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void loadCloudflareBundle({
                      scriptName: cfScriptName,
                      customDomain: cfCustomDomain,
                      originUrl: cfOriginUrl,
                    })
                  }
                  className="pomp-glass-btn pomp-glass-btn-violet px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  تولید مجدد اسکریپت‌ها
                </button>
              </div>

              {cfDeployOutput && (
                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 space-y-1">
                  {cfDeployOutput.worker_url && (
                    <div dir="ltr" className="font-mono">Worker URL: {cfDeployOutput.worker_url}</div>
                  )}
                  <div dir="ltr" className="font-mono">Custom Domain: {cfDeployOutput.custom_domain_url}</div>
                  {cfDeployOutput.custom_domain_note && <div className="text-slate-200">{cfDeployOutput.custom_domain_note}</div>}
                </div>
              )}
            </div>

            <div className="pomp-glass-card rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Globe className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-semibold text-white">تنظیم مستقیم لینک عمومی و اسکریپت‌های Wrangler</h3>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                اگر Worker را دستی با Wrangler منتشر می‌کنید، فایل‌های زیر به‌صورت خودکار با دامنه اختصاصی <span className="font-mono text-sky-300" dir="ltr">{cfCustomDomain}</span> آماده کپی هستند.
              </p>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  dir="ltr"
                  value={cfCustomDomain ? `https://${cfCustomDomain.replace(/^https?:\/\//i, '')}` : ''}
                  onChange={(e) => setCfCustomDomain(e.target.value.replace(/^https?:\/\//i, ''))}
                  className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const cleanDom = cfCustomDomain.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
                      await apiRequest('/api/admin/settings', {
                        method: 'PATCH',
                        body: JSON.stringify({
                          cloudflare_custom_domain: cleanDom,
                          public_app_url: `https://${cleanDom}`,
                        }),
                      });
                      await loadAdminData();
                      setNotice({ type: 'ok', text: `لینک رسمی سایت روی https://${cleanDom} تنظیم شد.` });
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="pomp-glass-btn pomp-glass-btn-success px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  تنظیم این دامنه به‌عنوان سایت رسمی
                </button>
              </div>

              {cfScriptsData && (
                <div className="space-y-3">
                  {[
                    { key: 'worker', label: '1) worker.js (Reverse Proxy + /tg-api)', code: cfScriptsData.scripts.reverseProxyWorker },
                    { key: 'wrangler', label: '2) wrangler.toml (با custom_domain = true)', code: cfScriptsData.scripts.wranglerToml },
                    { key: 'edgebot', label: '3) standalone-edge-bot.js (ربات سریع روی ورکر)', code: cfScriptsData.scripts.standaloneBotWorker },
                  ].map((blk) => (
                    <div key={blk.key} className="rounded-xl bg-black/50 border border-white/10 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-200">{blk.label}</span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(blk.code);
                            setCfCopied(blk.key);
                            setTimeout(() => setCfCopied(null), 1600);
                          }}
                          className="pomp-glass-btn pomp-glass-btn-cyan px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap"
                        >
                          {cfCopied === blk.key ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                          {cfCopied === blk.key ? 'کپی شد' : 'کپی کد'}
                        </button>
                      </div>
                      <pre
                        dir="ltr"
                        className="text-[11px] font-mono text-slate-300 max-h-32 overflow-auto bg-black/40 p-2 rounded-lg"
                      >
                        {blk.code}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'backups' && (
        <div className="pomp-glass-card rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-white">پشتیبان‌گیری و خروجی دیتابیس</h3>
            <button
              onClick={async () => {
                setBusy(true);
                await apiRequest('/api/admin/backups', { method: 'POST' });
                await loadAdminData();
                setBusy(false);
              }}
              disabled={busy}
              className="pomp-glass-btn pomp-glass-btn-purple px-4 py-2 rounded-xl text-xs font-semibold"
            >
              ساخت نسخه پشتیبان جدید
            </button>
          </div>
          {backups.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 text-center">هنوز نسخه پشتیبانی ساخته نشده است.</p>
          ) : (
            <div className="divide-y divide-white/10">
              {backups.map((bk) => (
                <div key={bk.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-mono text-sm text-white">{bk.filename}</div>
                    <div className="text-xs text-slate-400">
                      {bk.bots_count} ربات · {bk.users_count} کاربر · {Math.round(bk.size_bytes / 1024)} KB
                    </div>
                  </div>
                  <button
                    onClick={() => void handleDownloadBackup(bk)}
                    className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    دانلود JSON
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
