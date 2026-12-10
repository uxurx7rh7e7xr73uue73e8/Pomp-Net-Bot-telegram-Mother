import crypto from 'node:crypto';
import { Api, TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { NewMessage, type NewMessageEvent, Raw } from 'telegram/events/index.js';
import { db, getSetting, setSetting } from './db.ts';
import { decryptSecret, encryptSecret } from './crypto.ts';
import { runRealAiCompletion, type AiProviderId } from './aiService.ts';

export interface SelfApiCredentials {
  apiId: number;
  apiHash: string;
  source: 'bot' | 'platform' | 'env';
}

export interface SelfSessionMeta {
  apiId: number;
  apiHashEncrypted: string;
  userId: string;
  firstName: string;
  lastName: string;
  username: string;
  phone: string;
  connectedAt: string;
}

interface PendingSelfLogin {
  botId: string;
  apiId: number;
  apiHash: string;
  phoneNumber: string;
  phoneCodeHash: string;
  isCodeViaApp: boolean;
  client: TelegramClient;
  stage: 'code' | '2fa';
  expiresAt: number;
}

interface CachedIncomingMsg {
  msgId: number;
  chatId: string;
  senderName: string;
  senderUsername: string;
  text: string;
  hasMedia: boolean;
  ts: number;
}

interface ActiveSelfRunner {
  botId: string;
  client: TelegramClient;
  meta: SelfSessionMeta;
  msgCache: Map<number, CachedIncomingMsg>;
  afkCooldown: Map<string, number>;
  clockTimer: NodeJS.Timeout | null;
  startedAt: number;
  stopped: boolean;
}

const PENDING_SELF_LOGINS = new Map<string, PendingSelfLogin>();
const ACTIVE_SELF_RUNNERS = new Map<string, ActiveSelfRunner>();

let notifyBotCallback: ((botId: string, htmlText: string) => Promise<void>) | null = null;

export function registerSelfBotNotifier(fn: (botId: string, htmlText: string) => Promise<void>): void {
  notifyBotCallback = fn;
}

function getBotSettingsObj(botId: string): Record<string, unknown> {
  const row = db.prepare(`SELECT settings_json FROM bots WHERE id = ?`).get(botId) as { settings_json: string } | undefined;
  if (!row) return {};
  try {
    return JSON.parse(row.settings_json || '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}

function updateBotSettingsPatch(botId: string, patch: Record<string, unknown>): Record<string, unknown> {
  const cur = getBotSettingsObj(botId);
  const next = { ...cur, ...patch };
  db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
    JSON.stringify(next),
    new Date().toISOString(),
    botId
  );
  return next;
}

export function resolveSelfApiCredentials(botId?: string): SelfApiCredentials | null {
  if (botId) {
    const s = getBotSettingsObj(botId);
    const botApiId = Number.parseInt(String(s.self_api_id || ''), 10);
    let botApiHash = String(s.self_api_hash || '').trim();
    if (!botApiHash && typeof s.self_api_hash_encrypted === 'string' && s.self_api_hash_encrypted) {
      try {
        botApiHash = decryptSecret(s.self_api_hash_encrypted);
      } catch {
        botApiHash = '';
      }
    }
    if (Number.isFinite(botApiId) && botApiId > 0 && /^[a-f0-9]{16,64}$/i.test(botApiHash)) {
      return { apiId: botApiId, apiHash: botApiHash, source: 'bot' };
    }
  }

  const platApiId = Number.parseInt(getSetting('telegram_api_id', '').trim(), 10);
  const platHashEnc = getSetting('telegram_api_hash_encrypted', '').trim();
  let platApiHash = getSetting('telegram_api_hash', '').trim();
  if (!platApiHash && platHashEnc) {
    try {
      platApiHash = decryptSecret(platHashEnc);
    } catch {
      platApiHash = '';
    }
  }
  if (Number.isFinite(platApiId) && platApiId > 0 && /^[a-f0-9]{16,64}$/i.test(platApiHash)) {
    return { apiId: platApiId, apiHash: platApiHash, source: 'platform' };
  }

  const envApiId = Number.parseInt((process.env.TELEGRAM_API_ID || '').trim(), 10);
  const envApiHash = (process.env.TELEGRAM_API_HASH || '').trim();
  if (Number.isFinite(envApiId) && envApiId > 0 && /^[a-f0-9]{16,64}$/i.test(envApiHash)) {
    return { apiId: envApiId, apiHash: envApiHash, source: 'env' };
  }
  return null;
}

export function parseApiIdAndHash(raw: string): { apiId: number; apiHash: string } | null {
  const cleaned = String(raw || '').trim();
  const idMatch = cleaned.match(/\b(\d{5,12})\b/);
  const hashMatch = cleaned.match(/\b([a-f0-9]{24,64})\b/i);
  if (!idMatch || !hashMatch) return null;
  const apiId = Number.parseInt(idMatch[1], 10);
  const apiHash = hashMatch[1].toLowerCase();
  if (!Number.isFinite(apiId) || apiId <= 0) return null;
  return { apiId, apiHash };
}

export function saveBotSelfApiCredentials(botId: string, apiId: number, apiHash: string): void {
  updateBotSettingsPatch(botId, {
    self_api_id: apiId,
    self_api_hash_encrypted: encryptSecret(apiHash),
  });
}

export function saveGlobalSelfApiCredentials(apiId: number, apiHash: string): void {
  setSetting('telegram_api_id', String(apiId));
  setSetting('telegram_api_hash_encrypted', encryptSecret(apiHash));
}

export function normalizePhoneNumber(raw: string): string | null {
  const digitsOnly = String(raw || '')
    .trim()
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[^\d+]/g, '');
  if (!digitsOnly) return null;
  if (digitsOnly.startsWith('+')) {
    return /^\+\d{7,15}$/.test(digitsOnly) ? digitsOnly : null;
  }
  if (digitsOnly.startsWith('00')) {
    const num = `+${digitsOnly.slice(2)}`;
    return /^\+\d{7,15}$/.test(num) ? num : null;
  }
  if (/^09\d{9}$/.test(digitsOnly)) {
    return `+98${digitsOnly.slice(1)}`;
  }
  if (/^98\d{10}$/.test(digitsOnly)) {
    return `+${digitsOnly}`;
  }
  if (/^\d{8,15}$/.test(digitsOnly)) {
    return `+${digitsOnly}`;
  }
  return null;
}

export function maskPhone(phone: string): string {
  if (!phone || phone.length < 7) return phone;
  return `${phone.slice(0, 5)}••••${phone.slice(-3)}`;
}

function getTehranClockStr(bold = true): string {
  const now = new Date();
  const timePlain = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  if (!bold) return timePlain;
  const mapDigits = (s: string) => s.replace(/\d/g, (d) => ['𝟎', '𝟏', '𝟐', '𝟑', '𝟒', '𝟓', '𝟔', '𝟕', '𝟖', '𝟗'][Number(d)] || d);
  return mapDigits(timePlain);
}

function styleUnicodeText(input: string, style: 'bold' | 'mono' | 'double' | 'script'): string {
  const digitsMap: Record<string, string> = {
    bold: '𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕𝟖𝟗',
    mono: '𝟶𝟷𝟸𝟹𝟺𝟻𝟼𝟽𝟾𝟿',
    double: '𝟘𝟙𝟚𝟛𝟜𝟝𝟞𝟟𝟠𝟡',
    script: '0123456789',
  };
  const upperOffset: Record<string, number> = { bold: 0x1d400, mono: 0x1d670, double: 0x1d538, script: 0x1d4d0 };
  const lowerOffset: Record<string, number> = { bold: 0x1d41a, mono: 0x1d68a, double: 0x1d552, script: 0x1d4ea };
  const dSet = digitsMap[style] || digitsMap.bold;
  return Array.from(input)
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 48 && code <= 57) return Array.from(dSet)[code - 48] || ch;
      if (code >= 65 && code <= 90) return String.fromCodePoint(upperOffset[style] + (code - 65));
      if (code >= 97 && code <= 122) return String.fromCodePoint(lowerOffset[style] + (code - 97));
      return ch;
    })
    .join('');
}

function formatTelegramErrorFa(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || 'خطای نامشخص');
  if (msg.includes('PHONE_NUMBER_INVALID')) return 'شماره موبایل واردشده معتبر نیست.';
  if (msg.includes('PHONE_NUMBER_BANNED')) return 'این شماره توسط تلگرام مسدود شده است.';
  if (msg.includes('PHONE_CODE_INVALID')) return 'کد تایید واردشده اشتباه است! لطفاً کد جدید را با دقت وارد کنید.';
  if (msg.includes('PHONE_CODE_EXPIRED')) return 'کد تایید منقضی شده است. لطفاً دوباره شماره را بفرستید.';
  if (msg.includes('PASSWORD_HASH_INVALID')) return 'رمز تایید دو مرحله‌ای (2FA) اشتباه است.';
  if (msg.includes('API_ID_INVALID')) return 'مقدار API_ID یا API_HASH نامعتبر است.';
  if (msg.includes('FLOOD_WAIT')) {
    const secs = msg.match(/(\d+)/)?.[1] || '60';
    return `محدودیت موقت تلگرام (FloodWait): لطفاً ${secs} ثانیه صبر کنید.`;
  }
  return msg;
}

export function getSelfSessionStatus(botId: string): {
  connected: boolean;
  liveRunning: boolean;
  meta: SelfSessionMeta | null;
  hasPendingLogin: boolean;
  pendingStage?: 'code' | '2fa';
  pendingPhone?: string;
} {
  const runner = ACTIVE_SELF_RUNNERS.get(botId);
  const pending = PENDING_SELF_LOGINS.get(botId);
  const row = db
    .prepare(`SELECT meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'self_user_session' ORDER BY created_at DESC LIMIT 1`)
    .get(botId) as { meta_json: string } | undefined;
  let meta: SelfSessionMeta | null = null;
  if (row) {
    try {
      meta = JSON.parse(row.meta_json || '{}') as SelfSessionMeta;
    } catch {
      meta = null;
    }
  }
  return {
    connected: Boolean(meta?.phone),
    liveRunning: Boolean(runner && !runner.stopped && runner.client.connected),
    meta,
    hasPendingLogin: Boolean(pending && pending.expiresAt > Date.now()),
    pendingStage: pending?.stage,
    pendingPhone: pending?.phoneNumber,
  };
}

export async function startSelfPhoneLogin(
  botId: string,
  rawPhone: string
): Promise<{ ok: boolean; phone?: string; isCodeViaApp?: boolean; needApiCreds?: boolean; error?: string }> {
  const creds = resolveSelfApiCredentials(botId);
  if (!creds) {
    return {
      ok: false,
      needApiCreds: true,
      error: 'ابتدا API_ID و API_HASH را تنظیم کنید.',
    };
  }
  const phoneNumber = normalizePhoneNumber(rawPhone);
  if (!phoneNumber) {
    return {
      ok: false,
      error: 'فرمت شماره معتبر نیست. مثال: <code>+989123456789</code> یا دکمه اشتراک‌گذاری شماره را بزنید.',
    };
  }

  const prevPending = PENDING_SELF_LOGINS.get(botId);
  if (prevPending) {
    try {
      await prevPending.client.disconnect();
    } catch {
      // ignore
    }
    PENDING_SELF_LOGINS.delete(botId);
  }

  const client = new TelegramClient(new StringSession(''), creds.apiId, creds.apiHash, {
    connectionRetries: 4,
    deviceModel: 'POMPNET SelfBot Server',
    systemVersion: 'Linux Cloud',
    appVersion: '2.5.0',
  });
  client.setLogLevel('none' as never);

  try {
    await client.connect();
    const sent = await client.sendCode({ apiId: creds.apiId, apiHash: creds.apiHash }, phoneNumber);
    PENDING_SELF_LOGINS.set(botId, {
      botId,
      apiId: creds.apiId,
      apiHash: creds.apiHash,
      phoneNumber,
      phoneCodeHash: sent.phoneCodeHash,
      isCodeViaApp: sent.isCodeViaApp,
      client,
      stage: 'code',
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return { ok: true, phone: phoneNumber, isCodeViaApp: sent.isCodeViaApp };
  } catch (err) {
    try {
      await client.disconnect();
    } catch {
      // ignore
    }
    return { ok: false, error: formatTelegramErrorFa(err) };
  }
}

export async function verifySelfPhoneCode(
  botId: string,
  rawCode: string
): Promise<{ ok: boolean; need2FA?: boolean; meta?: SelfSessionMeta; error?: string }> {
  const pending = PENDING_SELF_LOGINS.get(botId);
  if (!pending || pending.expiresAt < Date.now()) {
    PENDING_SELF_LOGINS.delete(botId);
    return { ok: false, error: 'نشست ورود منقضی شده است. لطفاً دوباره شماره خود را بفرستید.' };
  }

  const phoneCode = String(rawCode || '')
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[^\d]/g, '');

  if (phoneCode.length < 4 || phoneCode.length > 8) {
    return { ok: false, error: 'کد تایید باید بین ۴ تا ۸ رقم باشد (مثال: <code>1 2 3 4 5</code>).' };
  }

  try {
    await pending.client.invoke(
      new Api.auth.SignIn({
        phoneNumber: pending.phoneNumber,
        phoneCodeHash: pending.phoneCodeHash,
        phoneCode,
      })
    );
    const meta = await finalizeSelfUserSession(botId, pending);
    PENDING_SELF_LOGINS.delete(botId);
    return { ok: true, meta };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err || '');
    const errCode = (err as { errorMessage?: string })?.errorMessage || errMsg;
    if (errCode.includes('SESSION_PASSWORD_NEEDED')) {
      pending.stage = '2fa';
      pending.expiresAt = Date.now() + 10 * 60 * 1000;
      return { ok: false, need2FA: true };
    }
    return { ok: false, error: formatTelegramErrorFa(err) };
  }
}

export async function verifySelfTwoFaPassword(
  botId: string,
  password: string
): Promise<{ ok: boolean; meta?: SelfSessionMeta; error?: string }> {
  const pending = PENDING_SELF_LOGINS.get(botId);
  if (!pending || pending.expiresAt < Date.now()) {
    PENDING_SELF_LOGINS.delete(botId);
    return { ok: false, error: 'نشست ورود منقضی شده است. لطفاً دوباره شماره خود را بفرستید.' };
  }
  try {
    await pending.client.signInWithPassword(
      { apiId: pending.apiId, apiHash: pending.apiHash },
      {
        password: async () => password,
        onError: async (err) => {
          throw err;
        },
      }
    );
    const meta = await finalizeSelfUserSession(botId, pending);
    PENDING_SELF_LOGINS.delete(botId);
    return { ok: true, meta };
  } catch (err) {
    return { ok: false, error: formatTelegramErrorFa(err) };
  }
}

async function finalizeSelfUserSession(botId: string, pending: PendingSelfLogin): Promise<SelfSessionMeta> {
  const me = (await pending.client.getMe()) as Api.User;
  const savedSession = (pending.client.session as unknown as StringSession).save();
  const sessionStr = typeof savedSession === 'string' ? savedSession : '';
  const meta: SelfSessionMeta = {
    apiId: pending.apiId,
    apiHashEncrypted: encryptSecret(pending.apiHash),
    userId: String(me.id),
    firstName: me.firstName || 'کاربر',
    lastName: me.lastName || '',
    username: me.username || '',
    phone: pending.phoneNumber,
    connectedAt: new Date().toISOString(),
  };

  db.prepare(`DELETE FROM bot_assets WHERE bot_id = ? AND asset_type = 'self_user_session'`).run(botId);
  db.prepare(
    `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
     VALUES (?, ?, 'self_user_session', ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), botId, pending.phoneNumber, encryptSecret(sessionStr), JSON.stringify(meta), meta.connectedAt);

  await stopSelfUserbot(botId, false);
  await attachSelfClientRunner(botId, pending.client, meta);
  return meta;
}

export async function stopSelfUserbot(botId: string, purgeSessionFromDb = false): Promise<void> {
  const existing = ACTIVE_SELF_RUNNERS.get(botId);
  if (existing) {
    existing.stopped = true;
    if (existing.clockTimer) {
      clearInterval(existing.clockTimer);
      existing.clockTimer = null;
    }
    try {
      await existing.client.disconnect();
    } catch {
      // ignore
    }
    ACTIVE_SELF_RUNNERS.delete(botId);
  }
  if (purgeSessionFromDb) {
    db.prepare(`DELETE FROM bot_assets WHERE bot_id = ? AND asset_type = 'self_user_session'`).run(botId);
  }
}

export function stopAllSelfUserbots(): void {
  for (const [botId, runner] of ACTIVE_SELF_RUNNERS.entries()) {
    runner.stopped = true;
    if (runner.clockTimer) clearInterval(runner.clockTimer);
    void runner.client.disconnect().catch(() => undefined);
    ACTIVE_SELF_RUNNERS.delete(botId);
  }
}

export async function startSelfUserbotFromDb(botId: string): Promise<{ ok: boolean; error?: string }> {
  if (ACTIVE_SELF_RUNNERS.has(botId)) {
    return { ok: true };
  }
  const row = db
    .prepare(`SELECT content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'self_user_session' ORDER BY created_at DESC LIMIT 1`)
    .get(botId) as { content_text: string; meta_json: string } | undefined;
  if (!row) return { ok: false, error: 'نشست متصل‌شده‌ای برای سلف پیدا نشد.' };

  let meta: SelfSessionMeta;
  let sessionStr = '';
  let apiHash = '';
  try {
    meta = JSON.parse(row.meta_json || '{}') as SelfSessionMeta;
    sessionStr = decryptSecret(row.content_text);
    apiHash = meta.apiHashEncrypted ? decryptSecret(meta.apiHashEncrypted) : resolveSelfApiCredentials(botId)?.apiHash || '';
  } catch {
    return { ok: false, error: 'خطا در رمزگشایی نشست ذخیره شده سلف.' };
  }

  if (!sessionStr || !meta.apiId || !apiHash) {
    return { ok: false, error: 'اطلاعات API یا Session ناقص است.' };
  }

  const client = new TelegramClient(new StringSession(sessionStr), meta.apiId, apiHash, {
    connectionRetries: 5,
    deviceModel: 'POMPNET SelfBot Server',
    systemVersion: 'Linux Cloud',
    appVersion: '2.5.0',
  });
  client.setLogLevel('none' as never);

  try {
    await client.connect();
    const authorized = await client.isUserAuthorized();
    if (!authorized) {
      await client.disconnect().catch(() => undefined);
      return { ok: false, error: 'نشست سلف منقضی یا از تلگرام خارج شده است. دوباره با شماره متصل شوید.' };
    }
    await attachSelfClientRunner(botId, client, meta);
    return { ok: true };
  } catch (err) {
    await client.disconnect().catch(() => undefined);
    return { ok: false, error: formatTelegramErrorFa(err) };
  }
}

export async function startAllSelfUserbots(): Promise<void> {
  const rows = db
    .prepare(
      `SELECT DISTINCT a.bot_id FROM bot_assets a
       JOIN bots b ON b.id = a.bot_id
       WHERE a.asset_type = 'self_user_session' AND b.status = 'active'`
    )
    .all() as Array<{ bot_id: string }>;
  for (const r of rows) {
    void startSelfUserbotFromDb(r.bot_id).catch((err) => {
      console.error(`[SELF_USERBOT:${r.bot_id}] boot error:`, err);
    });
  }
}

async function attachSelfClientRunner(botId: string, client: TelegramClient, meta: SelfSessionMeta): Promise<void> {
  const runner: ActiveSelfRunner = {
    botId,
    client,
    meta,
    msgCache: new Map<number, CachedIncomingMsg>(),
    afkCooldown: new Map<string, number>(),
    clockTimer: null,
    startedAt: Date.now(),
    stopped: false,
  };
  ACTIVE_SELF_RUNNERS.set(botId, runner);

  const cacheMsg = (entry: CachedIncomingMsg) => {
    runner.msgCache.set(entry.msgId, entry);
    if (runner.msgCache.size > 1500) {
      const oldest = runner.msgCache.keys().next().value;
      if (typeof oldest === 'number') runner.msgCache.delete(oldest);
    }
  };

  // Live Clock Bio & Last Name every 60s
  const runClockTick = async () => {
    if (runner.stopped || !client.connected) return;
    const s = getBotSettingsObj(botId);
    const bioOn = s.self_time_bio === true;
    const nameClockOn = s.self_clock_name === true;
    if (!bioOn && !nameClockOn) return;
    const clock = getTehranClockStr(true);
    try {
      const patch: { about?: string; lastName?: string } = {};
      if (bioOn) {
        patch.about = `🕰 ${clock} · Powered by POMPNET SelfBot`;
      }
      if (nameClockOn) {
        patch.lastName = `| ${clock}`;
      }
      await client.invoke(new Api.account.UpdateProfile(patch));
    } catch {
      // ignore flood/profile limits
    }
  };
  void runClockTick();
  runner.clockTimer = setInterval(() => {
    void runClockTick();
  }, 60 * 1000);
  runner.clockTimer.unref();

  // Handle incoming & outgoing NewMessage events
  client.addEventHandler(async (event: NewMessageEvent) => {
    if (runner.stopped) return;
    const msg = event.message;
    if (!msg) return;
    const s = getBotSettingsObj(botId);
    const text = (msg.message || '').trim();
    const chatIdStr = String(msg.chatId || '');

    // Outgoing dot-commands from the user's own real Telegram account!
    if (msg.out) {
      if (text.startsWith('.')) {
        await handleRealSelfDotCommand(runner, event);
      }
      return;
    }

    // Cache incoming message for Anti-Delete / Anti-Edit
    let senderName = 'کاربر';
    let senderUsername = '';
    try {
      const sender = (await msg.getSender()) as Api.User | Api.Chat | Api.Channel | undefined;
      if (sender && 'firstName' in sender) {
        senderName = [sender.firstName, sender.lastName].filter(Boolean).join(' ') || 'کاربر';
        senderUsername = sender.username || '';
      } else if (sender && 'title' in sender) {
        senderName = sender.title || 'گروه/کانال';
        senderUsername = (sender as Api.Channel).username || '';
      }
    } catch {
      // ignore
    }

    cacheMsg({
      msgId: msg.id,
      chatId: chatIdStr,
      senderName,
      senderUsername,
      text,
      hasMedia: Boolean(msg.media),
      ts: Date.now(),
    });

    // Save self-destruct / timed media automatically to Saved Messages ("me")
    const ttlSeconds = (msg.media as unknown as { ttlSeconds?: number })?.ttlSeconds;
    if (s.self_save_ttl !== false && msg.media && typeof ttlSeconds === 'number' && ttlSeconds > 0) {
      try {
        const buffer = await client.downloadMedia(msg, {});
        if (Buffer.isBuffer(buffer) && buffer.length > 0) {
          await client.sendFile('me', {
            file: buffer,
            caption: `🔥 **مدیای زمان‌دار (${ttlSeconds}s) ذخیره شد!**\n👤 از: ${senderName}${senderUsername ? ` (@${senderUsername})` : ''}`,
          });
          if (notifyBotCallback) {
            void notifyBotCallback(botId, `🔥 <b>مدیای زمان‌دار از ${senderName} در Saved Messages ذخیره شد!</b>`);
          }
        }
      } catch {
        // ignore download error
      }
    }

    // Auto-Read (Ghost / Read Receipts)
    if (s.self_auto_read === true && event.isPrivate && msg.chatId) {
      void client.markAsRead(msg.chatId).catch(() => undefined);
    }

    // Auto-React in Private chats
    if (s.self_auto_react === true && event.isPrivate && msg.chatId) {
      const reactEmoji = String(s.self_react_emoji || '❤️');
      void client
        .invoke(
          new Api.messages.SendReaction({
            peer: msg.chatId,
            msgId: msg.id,
            reaction: [new Api.ReactionEmoji({ emoticon: reactEmoji })],
          })
        )
        .catch(() => undefined);
    }

    // AI / AFK Secretary in Private chats
    if (event.isPrivate && (s.self_ai_secretary === true || s.self_afk_mode === true) && text) {
      try {
        const senderObj = (await msg.getSender()) as Api.User | undefined;
        if (senderObj?.bot || senderObj?.self) return;
      } catch {
        // ignore
      }
      const lastReplied = runner.afkCooldown.get(chatIdStr) || 0;
      if (Date.now() - lastReplied < 20000) return;
      runner.afkCooldown.set(chatIdStr, Date.now());

      if (s.self_typing !== false && msg.chatId) {
        void client
          .invoke(new Api.messages.SetTyping({ peer: msg.chatId, action: new Api.SendMessageTypingAction() }))
          .catch(() => undefined);
      }

      if (s.self_ai_secretary === true) {
        const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
        const model = getSetting('ai_model', 'gemini-4-hydrogen');
        const customPersona = String(s.self_afk_note || '').trim();
        const aiRes = await runRealAiCompletion({
          provider,
          model,
          mode: 'assistant',
          prompt: customPersona
            ? `You are acting as a polite personal Telegram secretary for ${meta.firstName} with note: "${customPersona}". Reply naturally & briefly in Persian to: "${text}"`
            : `Reply briefly, politely and naturally in Persian as ${meta.firstName}'s smart assistant to: "${text}"`,
        });
        if (aiRes.ok && aiRes.text) {
          await msg.reply({ message: aiRes.text.slice(0, 1500) });
        }
      } else if (s.self_afk_mode === true) {
        const afkText =
          String(s.self_afk_note || '').trim() ||
          `⏳ در حال حاضر آنلاین نیستم (${meta.firstName}). پیام شما ثبت شد و به‌زودی پاسخ می‌دهم.`;
        await msg.reply({ message: afkText });
      }
    }
  }, new NewMessage({}));

  // Anti-Delete & Anti-Edit via Raw MTProto Updates
  client.addEventHandler(async (update: Api.TypeUpdate) => {
    if (runner.stopped) return;
    const s = getBotSettingsObj(botId);

    if (
      s.self_anti_delete !== false &&
      (update instanceof Api.UpdateDeleteMessages || update instanceof Api.UpdateDeleteChannelMessages)
    ) {
      const deletedIds = update.messages || [];
      const recovered: CachedIncomingMsg[] = [];
      for (const id of deletedIds) {
        const cached = runner.msgCache.get(id);
        if (cached && cached.text) {
          recovered.push(cached);
        }
      }
      if (recovered.length > 0) {
        const lines = recovered.map(
          (r) =>
            `🗑 **شکار پیام حذف‌شده**\n👤 فرستنده: ${r.senderName}${r.senderUsername ? ` (@${r.senderUsername})` : ''}\n💬 متن: \`${r.text.slice(0, 900)}\``
        );
        void client.sendMessage('me', { message: lines.join('\n\n') }).catch(() => undefined);
        if (notifyBotCallback) {
          const htmlLines = recovered.map(
            (r) =>
              `🗑 <b>ضدحذف واقعی سلف‌بات</b>\n👤 ${r.senderName}${r.senderUsername ? ` (@${r.senderUsername})` : ''}\n📜 <code>${r.text.slice(0, 900)}</code>`
          );
          void notifyBotCallback(botId, htmlLines.join('\n\n'));
        }
      }
    }

    if (
      s.self_anti_edit !== false &&
      (update instanceof Api.UpdateEditMessage || update instanceof Api.UpdateEditChannelMessage)
    ) {
      const edited = update.message;
      if (edited instanceof Api.Message && !edited.out) {
        const newText = (edited.message || '').trim();
        const prev = runner.msgCache.get(edited.id);
        if (prev && newText && prev.text !== newText) {
          const savedMsg = `✏️ **شکار پیام ویرایش‌شده**\n👤 ${prev.senderName}${prev.senderUsername ? ` (@${prev.senderUsername})` : ''}\n\n📜 **قبلی:**\n${prev.text.slice(0, 900)}\n\n🆕 **جدید:**\n${newText.slice(0, 900)}`;
          void client.sendMessage('me', { message: savedMsg }).catch(() => undefined);
          if (notifyBotCallback) {
            void notifyBotCallback(
              botId,
              `✏️ <b>ضدویرایش سلف‌بات (${prev.senderName})</b>\n📜 قبلی: <code>${prev.text.slice(0, 500)}</code>\n🆕 جدید: <code>${newText.slice(0, 500)}</code>`
            );
          }
          prev.text = newText;
        }
      }
    }
  }, new Raw({}));
}

async function handleRealSelfDotCommand(runner: ActiveSelfRunner, event: NewMessageEvent): Promise<void> {
  const { client, botId, meta, startedAt } = runner;
  const msg = event.message;
  const raw = (msg.message || '').trim();
  const [cmdRaw, ...rest] = raw.split(/\s+/);
  const cmd = (cmdRaw || '').toLowerCase();
  const arg = rest.join(' ').trim();

  const editSelf = async (text: string) => {
    try {
      await msg.edit({ text });
    } catch {
      if (msg.chatId) await client.sendMessage(msg.chatId, { message: text });
    }
  };

  if (cmd === '.ping') {
    const t0 = Date.now();
    await editSelf('🏓 Testing latency...');
    const dt = Date.now() - t0;
    const upMin = Math.floor((Date.now() - startedAt) / 60000);
    await editSelf(
      `⚡ **POMPNET Self-Bot Online**\n🏓 Ping: \`${dt} ms\`\n⏱ Uptime: \`${upMin} min\`\n👤 Account: ${meta.firstName}`
    );
    return;
  }

  if (cmd === '.time') {
    const tBold = getTehranClockStr(true);
    const tPlain = getTehranClockStr(false);
    const dateFa = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(new Date());
    await editSelf(`🕰 **${tBold}** (${tPlain})\n📅 ${dateFa}`);
    return;
  }

  if (cmd === '.bold' || cmd === '.font') {
    if (!arg) return;
    await editSelf(styleUnicodeText(arg, 'bold'));
    return;
  }
  if (cmd === '.mono') {
    if (!arg) return;
    await editSelf(styleUnicodeText(arg, 'mono'));
    return;
  }
  if (cmd === '.double') {
    if (!arg) return;
    await editSelf(styleUnicodeText(arg, 'double'));
    return;
  }
  if (cmd === '.script') {
    if (!arg) return;
    await editSelf(styleUnicodeText(arg, 'script'));
    return;
  }

  if (cmd === '.anim') {
    const mode = (arg || 'love').toLowerCase();
    const framesMap: Record<string, string[]> = {
      love: ['❤️', '❤️🧡', '❤️🧡💛', '❤️🧡💛💚', '❤️🧡💛💚💙', '💎 **POMPNET ❤️**'],
      load: ['⏳ 15% ▓▓░░░░░░░░', '⏳ 40% ▓▓▓▓░░░░░░', '⏳ 68% ▓▓▓▓▓▓▓░░░', '⏳ 92% ▓▓▓▓▓▓▓▓▓░', '✅ 100% **تکمیل شد!**'],
      hack: ['💻 Connecting...', '🔓 Bypassing firewall...', '📡 Injecting payload...', '🛡 Root access granted!', '⚡ **POMPNET READY**'],
      rocket: ['🚀 .', '🚀 . .', '🚀 . . . ✨', '🚀 . . . ✨ 🌍', '🛸 **To the Moon!**'],
    };
    const frames = framesMap[mode] || framesMap.love;
    for (const f of frames) {
      await editSelf(f);
      await new Promise((r) => setTimeout(r, 420));
    }
    return;
  }

  if (cmd === '.ai') {
    if (!arg) {
      await editSelf('❌ مثال: `.ai یک متن کوتاه انگیزشی بنویس`');
      return;
    }
    await editSelf('🧠 در حال پردازش هوشمند...');
    const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
    const model = getSetting('ai_model', 'gemini-4-hydrogen');
    const aiRes = await runRealAiCompletion({ provider, model, mode: 'assistant', prompt: arg });
    await editSelf(aiRes.ok && aiRes.text ? aiRes.text.slice(0, 3500) : `❌ ${aiRes.error || 'خطای AI'}`);
    return;
  }

  if (cmd === '.tr') {
    let targetLang = 'fa';
    let sourceText = arg;
    const firstWord = (rest[0] || '').toLowerCase();
    if (/^(fa|en|ar|tr|de|fr|es|ru)$/i.test(firstWord) && rest.length > 1) {
      targetLang = firstWord;
      sourceText = rest.slice(1).join(' ');
    }
    if (!sourceText && msg.isReply) {
      const replied = await msg.getReplyMessage();
      sourceText = (replied?.message || '').trim();
    }
    if (!sourceText) {
      await editSelf('❌ مثال: `.tr en سلام خوبی` یا روی یک پیام ریپلای کنید `.tr fa`');
      return;
    }
    await editSelf('🌍 در حال ترجمه...');
    const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
    const model = getSetting('ai_model', 'gemini-4-hydrogen');
    const aiRes = await runRealAiCompletion({
      provider,
      model,
      mode: 'assistant',
      prompt: `Translate accurately and naturally to language code "${targetLang}" without extra commentary:\n${sourceText}`,
    });
    await editSelf(aiRes.ok && aiRes.text ? aiRes.text.slice(0, 3500) : '❌ خطا در ترجمه');
    return;
  }

  if (cmd === '.sum') {
    if (!msg.isReply) {
      await editSelf('❌ روی پیام طولانی ریپلای کنید و `.sum` بزنید.');
      return;
    }
    const replied = await msg.getReplyMessage();
    const src = (replied?.message || '').trim();
    if (!src) {
      await editSelf('❌ پیام ریپلای‌شده متن ندارد.');
      return;
    }
    await editSelf('📑 در حال خلاصه‌سازی...');
    const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
    const model = getSetting('ai_model', 'gemini-4-hydrogen');
    const aiRes = await runRealAiCompletion({
      provider,
      model,
      mode: 'assistant',
      prompt: `Summarize the following text concisely in Persian bullet points:\n${src}`,
    });
    await editSelf(aiRes.ok && aiRes.text ? `📑 **خلاصه هوشمند:**\n\n${aiRes.text.slice(0, 3200)}` : '❌ خطا در خلاصه‌سازی');
    return;
  }

  if (cmd === '.save') {
    if (!msg.isReply) {
      await editSelf('❌ روی هر پیام یا رسانه‌ای ریپلای کنید و `.save` بفرستید.');
      return;
    }
    const replied = await msg.getReplyMessage();
    if (!replied) return;
    try {
      if (replied.media) {
        const buf = await client.downloadMedia(replied, {});
        if (Buffer.isBuffer(buf) && buf.length > 0) {
          await client.sendFile('me', { file: buf, caption: replied.message || '💾 Saved by POMPNET SelfBot' });
        }
      } else if (replied.message) {
        await client.sendMessage('me', { message: `💾 **پیام ذخیره‌شده:**\n\n${replied.message}` });
      }
      await msg.delete({ revoke: true }).catch(() => undefined);
    } catch {
      await editSelf('❌ خطا در ذخیره در Saved Messages.');
    }
    return;
  }

  if (cmd === '.id' || cmd === '.info') {
    let targetId = String(msg.chatId || '');
    let title = '';
    if (msg.isReply) {
      const rep = await msg.getReplyMessage();
      const sender = (await rep?.getSender()) as Api.User | undefined;
      if (sender) {
        targetId = String(sender.id);
        title = `${sender.firstName || ''} ${sender.lastName || ''}`.trim() + (sender.username ? ` (@${sender.username})` : '');
      }
    }
    await editSelf(`🆔 **ID:** \`${targetId}\`${title ? `\n👤 **Info:** ${title}` : ''}`);
    return;
  }

  if (cmd === '.del') {
    const count = Math.min(25, Math.max(1, Number.parseInt(rest[0] || '1', 10) || 1));
    if (!msg.chatId) return;
    try {
      const msgs = await client.getMessages(msg.chatId, { limit: count + 15 });
      const ownIds = msgs.filter((m) => m.out).slice(0, count + 1).map((m) => m.id);
      if (ownIds.length > 0) {
        await client.deleteMessages(msg.chatId, ownIds, { revoke: true });
      }
    } catch {
      await msg.delete({ revoke: true }).catch(() => undefined);
    }
    return;
  }

  if (cmd === '.spam') {
    const count = Math.min(10, Math.max(1, Number.parseInt(rest[0] || '3', 10) || 3));
    const body = rest.slice(1).join(' ').trim();
    if (!body || !msg.chatId) return;
    await msg.delete({ revoke: true }).catch(() => undefined);
    for (let i = 0; i < count; i++) {
      await client.sendMessage(msg.chatId, { message: body });
      await new Promise((r) => setTimeout(r, 380));
    }
    return;
  }

  if (cmd === '.tagall' && msg.chatId) {
    try {
      const participants = await client.getParticipants(msg.chatId, { limit: 25 });
      const tags = participants
        .filter((p) => !p.bot)
        .map((p) => (p.username ? `@${p.username}` : `[${p.firstName || 'User'}](tg://user?id=${p.id})`))
        .slice(0, 25);
      await editSelf(`${arg ? `📣 **${arg}**\n\n` : ''}${tags.join(' ')}`);
    } catch {
      await editSelf('❌ این دستور فقط در گروه قابل اجراست.');
    }
    return;
  }

  if (cmd === '.clock' || cmd === '.nameclock' || cmd === '.afk' || cmd === '.antidel' || cmd === '.antiedit' || cmd === '.ttl' || cmd === '.autoreact' || cmd === '.ghost' || cmd === '.typing') {
    const val = (rest[0] || '').toLowerCase();
    const enable = val === 'on' || val === 'روشن' || val === '1';
    const disable = val === 'off' || val === 'خاموش' || val === '0';
    const note = rest.slice(1).join(' ').trim();
    if (!enable && !disable && cmd !== '.afk') {
      await editSelf(`⚙️ مثال: \`${cmd} on\` یا \`${cmd} off\``);
      return;
    }
    const patch: Record<string, unknown> = {};
    if (cmd === '.clock') patch.self_time_bio = enable;
    if (cmd === '.nameclock') patch.self_clock_name = enable;
    if (cmd === '.antidel') patch.self_anti_delete = enable;
    if (cmd === '.antiedit') patch.self_anti_edit = enable;
    if (cmd === '.ttl') patch.self_save_ttl = enable;
    if (cmd === '.autoreact') patch.self_auto_react = enable;
    if (cmd === '.ghost') patch.self_auto_read = enable;
    if (cmd === '.typing') patch.self_typing = enable;
    if (cmd === '.afk') {
      patch.self_afk_mode = disable ? false : true;
      if (note) patch.self_afk_note = note;
    }
    updateBotSettingsPatch(botId, patch);
    await editSelf(`✅ تنظیم \`${cmd}\` ${disable ? '🔴 خاموش' : '🟢 روشن'} شد!`);
    return;
  }

  if (cmd === '.hash') {
    if (!arg) return;
    const sha256 = crypto.createHash('sha256').update(arg).digest('hex');
    await editSelf(`🔐 SHA-256:\n\`${sha256}\``);
    return;
  }

  if (cmd === '.b64') {
    if (!arg) return;
    await editSelf(`🧬 Base64:\n\`${Buffer.from(arg, 'utf8').toString('base64')}\``);
    return;
  }

  if (cmd === '.calc') {
    if (!arg) return;
    const sanitized = arg.replace(/[^0-9+\-*/().%\s]/g, '');
    try {
      const val = Function(`"use strict"; return (${sanitized});`)();
      await editSelf(`🧮 \`${sanitized}\` = **${val}**`);
    } catch {
      await editSelf('❌ عبارت ریاضی نامعتبر است.');
    }
    return;
  }

  if (cmd === '.panel' || cmd === '.help') {
    await editSelf(
      [
        '⚡ **راهنمای دستورات زنده سلف‌بات POMPNET**',
        '━━━━━━━━━━━━━━━━━━━━━━',
        '• `.ping` — تست سرعت و وضعیت سلف',
        '• `.time` — ساعت و تاریخ زنده تهران',
        '• `.bold / .mono / .double / .script متن` — فونت زیبا',
        '• `.anim love|load|hack|rocket` — انیمیشن زنده متن',
        '• `.ai سوال` — پاسخ هوش مصنوعی Gemini در چت',
        '• `.tr en|fa متن` — ترجمه فوری متن یا پیام ریپلای‌شده',
        '• `.sum` (ریپلای) — خلاصه‌سازی پیام با AI',
        '• `.save` (ریپلای) — ذخیره پیام یا مدیای قفل‌شده در Saved Messages',
        '• `.id` — دریافت آیدی عددی چت یا شخص ریپلای‌شده',
        '• `.del 5` — حذف خودکار ۵ پیام اخیر شما',
        '• `.spam 5 متن` — ارسال سریع متن تا ۱۰ عدد',
        '• `.tagall عنوان` — منشن اعضای گروه',
        '• `.clock on/off` — ساعت زنده روی بیو پروفایل',
        '• `.nameclock on/off` — ساعت زنده کنار اسم پروفایل',
        '• `.afk on/off دلیل` — منشی AFK خودکار',
        '• `.antidel on/off` · `.antiedit on/off` · `.ttl on/off`',
        '• `.autoreact on/off` · `.ghost on/off` · `.calc 25*4`',
      ].join('\n')
    );
  }
}
