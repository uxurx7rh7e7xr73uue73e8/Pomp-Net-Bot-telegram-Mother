import { useState } from 'react';
import { CheckCircle2, Plus, ShieldCheck, Trash2, XCircle } from 'lucide-react';

export interface ForcedChannelCheckResult {
  chatId: string;
  displayLabel: string;
  ok: boolean;
  status: string;
  message: string;
}

interface ParsedChannelRow {
  raw: string;
  chatId: string;
  inviteUrl: string;
}

function parseRows(value: string): ParsedChannelRow[] {
  const parts = value
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const rows: ParsedChannelRow[] = [];
  for (const part of parts) {
    const [targetRaw, inviteRaw] = part.split('|').map((s) => s.trim());
    if (!targetRaw) continue;
    let chatId = targetRaw;
    if (chatId.startsWith('https://t.me/') || chatId.startsWith('http://t.me/')) {
      const slug = chatId.replace(/^https?:\/\/t\.me\//i, '').replace(/\/.*$/, '');
      if (slug && !slug.startsWith('+')) {
        chatId = `@${slug}`;
      }
    } else if (!chatId.startsWith('@') && !chatId.startsWith('-')) {
      chatId = `@${chatId}`;
    }
    const key = chatId.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const inviteUrl = inviteRaw && /^https?:\/\//i.test(inviteRaw) ? inviteRaw : '';
    rows.push({
      raw: inviteUrl ? `${chatId}|${inviteUrl}` : chatId,
      chatId,
      inviteUrl,
    });
  }
  return rows;
}

export function ForcedChannelsEditor({
  value,
  onChange,
  onVerify,
  label = 'کانال‌های عضویت اجباری (چندکاناله)',
  hint = 'می‌توانید چندین کانال عمومی (@channel) یا خصوصی (-100id + لینک دعوت) اضافه کنید. ربات باید در تمام کانال‌ها ادمین باشد.',
}: {
  value: string;
  onChange: (nextValue: string) => void;
  onVerify?: (channelsRaw: string) => Promise<ForcedChannelCheckResult[]>;
  label?: string;
  hint?: string;
}) {
  const [channelInput, setChannelInput] = useState('');
  const [inviteInput, setInviteInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyResults, setVerifyResults] = useState<ForcedChannelCheckResult[] | null>(null);
  const [verifyErr, setVerifyErr] = useState<string | null>(null);

  const rows = parseRows(value);

  const handleAdd = () => {
    const cleanTarget = channelInput.trim();
    if (!cleanTarget) return;
    const cleanInvite = inviteInput.trim();
    const combinedEntry = cleanInvite ? `${cleanTarget}|${cleanInvite}` : cleanTarget;
    const nextRows = parseRows(value ? `${value}, ${combinedEntry}` : combinedEntry);
    onChange(nextRows.map((r) => r.raw).join(', '));
    setChannelInput('');
    setInviteInput('');
    setVerifyResults(null);
  };

  const handleRemove = (index: number) => {
    const nextRows = rows.filter((_, idx) => idx !== index);
    onChange(nextRows.map((r) => r.raw).join(', '));
    setVerifyResults(null);
  };

  const handleClearAll = () => {
    onChange('');
    setVerifyResults(null);
  };

  const handleVerify = async () => {
    if (!onVerify || rows.length === 0) return;
    setVerifying(true);
    setVerifyErr(null);
    try {
      const res = await onVerify(rows.map((r) => r.raw).join(', '));
      setVerifyResults(res);
    } catch (err) {
      setVerifyErr(err instanceof Error ? err.message : 'خطا در بررسی کانال‌ها');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="pomp-glass-card space-y-3 p-4 rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-white">
            {label} ({rows.length.toLocaleString('fa-IR')} کانال)
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">{hint}</p>
        </div>
        {rows.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            {onVerify && (
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleVerify()}
                className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {verifying ? 'در حال بررسی...' : 'تست دسترسی ربات'}
              </button>
            )}
            <button
              type="button"
              onClick={handleClearAll}
              className="pomp-glass-btn pomp-glass-btn-danger px-2.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap"
            >
              پاک کردن همه
            </button>
          </div>
        )}
      </div>

      {/* Add new channel inputs */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
        <input
          dir="ltr"
          value={channelInput}
          onChange={(e) => setChannelInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder="@channel_username  یا  -1001234567890"
          className="sm:col-span-5 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono text-white focus:border-violet-500 focus:outline-none"
        />
        <input
          dir="ltr"
          value={inviteInput}
          onChange={(e) => setInviteInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder="لینک دعوت خصوصی (اختیاری: https://t.me/+...)"
          className="sm:col-span-5 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono text-white focus:border-violet-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={handleAdd}
          disabled={!channelInput.trim()}
          className="sm:col-span-2 pomp-glass-btn pomp-glass-btn-purple px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن
        </button>
      </div>

      {/* Configured channels list */}
      {rows.length > 0 && (
        <div className="space-y-1.5 pt-1">
          {rows.map((row, idx) => {
            const check = verifyResults?.find(
              (v) => v.chatId.toLowerCase() === row.chatId.toLowerCase()
            );
            return (
              <div
                key={`${row.chatId}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0a0a12] border border-white/10"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                    #{idx + 1}
                  </span>
                  <span className="text-xs font-mono text-sky-300 truncate" dir="ltr">
                    {row.chatId}
                  </span>
                  {row.inviteUrl && (
                    <span className="text-[11px] font-mono text-slate-500 truncate max-w-[180px]" dir="ltr">
                      {row.inviteUrl}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {check && (
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] ${
                        check.ok ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {check.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                      {check.ok ? 'ادمین فعال' : check.message}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemove(idx)}
                    className="pomp-glass-btn pomp-glass-btn-danger p-1.5 rounded-lg"
                    aria-label={`حذف ${row.chatId}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {verifyErr && (
        <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg p-2.5">
          {verifyErr}
        </div>
      )}
    </div>
  );
}
