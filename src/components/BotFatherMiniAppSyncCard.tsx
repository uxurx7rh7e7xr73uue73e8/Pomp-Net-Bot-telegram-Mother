import React, { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Layers,
  RefreshCw,
  Rocket,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { resolveApiUrl } from '../api';
import type { BotFatherSetupInfo } from '../types';

export const BotFatherMiniAppSyncCard: React.FC<{
  mode: 'child' | 'master';
  botId?: string;
  botUsername?: string;
  authToken?: string;
  onToast?: (msg: string) => void;
}> = ({ mode, botId, botUsername, authToken, onToast }) => {
  const [buttonText, setButtonText] = useState(mode === 'master' ? '📱 پنل تمام‌رنگی' : '📱 مینی‌اپ رنگی');
  const [syncing, setSyncing] = useState(false);
  const [setup, setSetup] = useState<BotFatherSetupInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const pathBase =
    typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') : '';
  const fallbackMiniAppUrl = `${originUrl}${pathBase}/?miniapp=${mode === 'master' ? 'master' : botId || 'master'}`;
  const activeUrl = setup?.miniapp_url || fallbackMiniAppUrl;
  const cleanUsername = (setup?.bot_username || botUsername || (mode === 'master' ? 'PompnetemailBot' : 'YourBot')).replace(/^@/, '');
  const directLink = setup?.botfather_commands.direct_miniapp_link || `https://t.me/${cleanUsername}/pomppanel`;

  const copyText = (key: string, val: string) => {
    void navigator.clipboard.writeText(val);
    setCopiedKey(key);
    onToast?.('در کلیپ‌بورد کپی شد');
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleSync = async () => {
    setSyncing(true);
    setErrorMsg(null);
    try {
      const endpoint = mode === 'master' ? '/api/admin/master-bot/miniapp-sync' : `/api/bots/${botId}/miniapp-sync`;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch(resolveApiUrl(endpoint), {
        method: 'POST',
        headers,
        body: JSON.stringify({ button_text: buttonText.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        setup?: BotFatherSetupInfo;
        error?: string;
      };
      if (data.setup) setSetup(data.setup);
      if (!res.ok || data.ok === false) {
        const msg = data.error || data.setup?.menu_button_error || 'خطا در همگام‌سازی مینی‌اپ';
        setErrorMsg(msg);
      } else {
        onToast?.('دکمه منوی مینی‌اپ تمام‌رنگی در تلگرام با موفقیت فعال شد!');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطای ارتباط با سرور');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="pomp-glass-card pomp-glass-card-purple rounded-3xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-fuchsia-300/45 bg-gradient-to-br from-fuchsia-500/35 via-purple-500/30 to-cyan-500/30 shadow-[0_8px_24px_-6px_rgba(192,38,211,0.55),inset_0_1px_0_rgba(255,255,255,0.4)]">
            <Smartphone className="h-5 w-5 text-fuchsia-200" />
          </div>
          <div>
            <h4 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-1.5">
              <span>اتصال واقعی مینی‌اپ شیشه‌ای تمام‌رنگی به @BotFather</span>
              <Sparkles className="h-4 w-4 text-amber-300" />
            </h4>
            <p className="text-[11px] text-slate-200/80">
              فعال‌سازی مستقیم دکمه Web App داخل ربات @{cleanUsername} و دریافت دستورات دقیق @BotFather
            </p>
          </div>
        </div>
        {setup && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-[11px] font-bold ${
              setup.menu_button_updated
                ? 'border-emerald-300/50 bg-emerald-500/20 text-emerald-100'
                : 'border-amber-300/50 bg-amber-500/20 text-amber-100'
            }`}
          >
            {setup.menu_button_updated ? 'منوی تلگرام همگام شد' : 'نیازمند دامنه HTTPS عمومی'}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-2.5">
        <input
          type="text"
          value={buttonText}
          onChange={(e) => setButtonText(e.target.value)}
          maxLength={32}
          placeholder="عنوان دکمه منوی مینی‌اپ (مثلاً: 📱 پنل تمام‌رنگی)"
          className="rounded-2xl border border-white/20 bg-slate-950/60 px-3.5 py-2.5 text-xs text-white placeholder-slate-400 outline-none focus:border-fuchsia-400/70"
        />
        <button
          type="button"
          onClick={handleSync}
          disabled={syncing}
          className="pomp-glass-btn pomp-glass-btn-purple rounded-2xl px-4 py-2.5 text-xs font-extrabold"
        >
          {syncing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
          {syncing ? 'در حال اتصال به تلگرام...' : 'فعال‌سازی و همگام‌سازی خودکار مینی‌اپ'}
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-2xl border border-amber-400/40 bg-amber-500/15 px-3.5 py-2.5 text-[11px] text-amber-100">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div className="rounded-2xl border border-white/15 bg-slate-950/55 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-bold text-cyan-200">
            <span className="flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5" />
              آدرس اختصاصی مینی‌اپ (Web App URL)
            </span>
            <button
              type="button"
              onClick={() => copyText('url', activeUrl)}
              className="pomp-glass-btn pomp-glass-btn-cyan rounded-xl px-2 py-1 text-[10px]"
            >
              {copiedKey === 'url' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              کپی
            </button>
          </div>
          <code className="block truncate rounded-xl bg-black/50 px-2.5 py-1.5 text-[11px] text-cyan-100 font-mono" dir="ltr">
            {activeUrl}
          </code>
        </div>

        <div className="rounded-2xl border border-white/15 bg-slate-950/55 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-bold text-emerald-200">
            <span>لینک مستقیم مینی‌اپ بعد از ثبت /newapp</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => copyText('direct', directLink)}
                className="pomp-glass-btn pomp-glass-btn-success rounded-xl px-2 py-1 text-[10px]"
              >
                {copiedKey === 'direct' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                کپی
              </button>
              <a
                href={activeUrl}
                target="_blank"
                rel="noreferrer"
                className="pomp-glass-btn pomp-glass-btn-gold rounded-xl px-2 py-1 text-[10px]"
              >
                <ExternalLink className="h-3 w-3" />
                پیش‌نمایش
              </a>
            </div>
          </div>
          <code className="block truncate rounded-xl bg-black/50 px-2.5 py-1.5 text-[11px] text-emerald-100 font-mono" dir="ltr">
            {directLink}
          </code>
        </div>
      </div>

      <div className="rounded-2xl border border-white/15 bg-slate-950/50 p-3.5 space-y-2 text-[11px] text-slate-200 leading-relaxed">
        <div className="font-extrabold text-white">مراحل ثبت دائمی داخل @BotFather (در صورت نیاز به تغییر نام یا لینک مستقیم):</div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/40 px-3 py-2 border border-white/10">
          <span>
            ۱. در <b>@BotFather</b> دستور <code className="text-cyan-300 font-mono">/setmenubutton</code> را بزنید ← ربات{' '}
            <code className="text-fuchsia-300 font-mono">@{cleanUsername}</code> را انتخاب کنید و آدرس بالا را بفرستید.
          </span>
          <button
            type="button"
            onClick={() => copyText('cmd1', '/setmenubutton')}
            className="pomp-glass-btn pomp-glass-btn-cyan rounded-lg px-2 py-1 text-[10px]"
          >
            {copiedKey === 'cmd1' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            /setmenubutton
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/40 px-3 py-2 border border-white/10">
          <span>
            ۲. برای لینک مستقیم <code className="text-emerald-300 font-mono" dir="ltr">t.me/{cleanUsername}/pomppanel</code>، دستور{' '}
            <code className="text-cyan-300 font-mono">/newapp</code> را در <b>@BotFather</b> بفرستید و نام کوتاه را{' '}
            <code className="text-amber-300 font-mono">pomppanel</code> بگذارید.
          </span>
          <button
            type="button"
            onClick={() => copyText('cmd2', '/newapp')}
            className="pomp-glass-btn pomp-glass-btn-success rounded-lg px-2 py-1 text-[10px]"
          >
            {copiedKey === 'cmd2' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            /newapp
          </button>
        </div>
      </div>
    </div>
  );
};
