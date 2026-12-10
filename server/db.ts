import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { hashPassword } from './crypto.ts';

export const MASTER_ADMIN_TELEGRAM_ID = (process.env.MASTER_ADMIN_ID || '8591858191').trim() || '8591858191';
export const DEFAULT_MASTER_BOT_USERNAME = (process.env.MASTER_BOT_USERNAME || 'mohammad_pompnet_bot').replace(/^@/, '').trim();

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_FILE_PATH = path.join(DATA_DIR, 'faoxima.db');

export const db = new Database(DB_FILE_PATH);
try {
  db.pragma('journal_mode = WAL');
} catch {
  db.pragma('journal_mode = DELETE');
}
db.pragma('foreign_keys = ON');
db.pragma('synchronous = NORMAL');
db.pragma('cache_size = -131072');
db.pragma('temp_store = MEMORY');
db.pragma('mmap_size = 536870912');
db.pragma('busy_timeout = 30000');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      telegram_id TEXT UNIQUE,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      email TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      status TEXT NOT NULL DEFAULT 'active',
      ban_reason TEXT,
      max_bots_limit INTEGER NOT NULL DEFAULT 5,
      ai_daily_limit INTEGER NOT NULL DEFAULT 50,
      ai_used_today INTEGER NOT NULL DEFAULT 0,
      ai_usage_date TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      ip_address TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bots (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      telegram_bot_id TEXT NOT NULL UNIQUE,
      bot_username TEXT NOT NULL,
      bot_name TEXT NOT NULL,
      shop_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL DEFAULT 'fa',
      token_encrypted TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      runner_mode TEXT NOT NULL DEFAULT 'polling',
      last_error TEXT,
      last_heartbeat_at TEXT,
      admin_telegram_ids_json TEXT NOT NULL DEFAULT '[]',
      settings_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bot_panels (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      owner_user_id TEXT NOT NULL,
      code_panel TEXT NOT NULL,
      name_panel TEXT NOT NULL,
      panel_type TEXT NOT NULL,
      url_panel TEXT NOT NULL,
      username_panel TEXT NOT NULL DEFAULT '',
      secret_encrypted TEXT NOT NULL,
      auth_mode TEXT NOT NULL DEFAULT 'password',
      inbound_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      last_check_status TEXT NOT NULL DEFAULT 'unchecked',
      last_check_message TEXT NOT NULL DEFAULT '',
      last_checked_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bot_products (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      code_product TEXT NOT NULL,
      name_product TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'عمومی',
      panel_id TEXT,
      price_toman INTEGER NOT NULL DEFAULT 0,
      volume_gb INTEGER NOT NULL DEFAULT 30,
      duration_days INTEGER NOT NULL DEFAULT 30,
      is_test_account INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE,
      FOREIGN KEY (panel_id) REFERENCES bot_panels(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS bot_customers (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      telegram_id TEXT NOT NULL,
      username TEXT NOT NULL DEFAULT '',
      first_name TEXT NOT NULL DEFAULT '',
      balance_toman INTEGER NOT NULL DEFAULT 0,
      step TEXT NOT NULL DEFAULT 'home',
      is_agent INTEGER NOT NULL DEFAULT 0,
      agent_discount_pct INTEGER NOT NULL DEFAULT 0,
      test_used_count INTEGER NOT NULL DEFAULT 0,
      points INTEGER NOT NULL DEFAULT 0,
      last_daily_at TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      referred_by TEXT,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      UNIQUE (bot_id, telegram_id),
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bot_orders (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      product_id TEXT,
      panel_id TEXT,
      vpn_username TEXT NOT NULL,
      subscription_url TEXT NOT NULL DEFAULT '',
      config_links_json TEXT NOT NULL DEFAULT '[]',
      price_toman INTEGER NOT NULL DEFAULT 0,
      volume_gb INTEGER NOT NULL DEFAULT 0,
      duration_days INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      note TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES bot_customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bot_payments (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      amount_toman INTEGER NOT NULL,
      method TEXT NOT NULL DEFAULT 'card',
      status TEXT NOT NULL DEFAULT 'pending',
      receipt_note TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES bot_customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bot_tickets (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      customer_id TEXT,
      user_id TEXT,
      department TEXT NOT NULL DEFAULT 'پشتیبانی فنی',
      subject TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      messages_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bot_discounts (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      code TEXT NOT NULL,
      discount_percent INTEGER NOT NULL DEFAULT 10,
      max_uses INTEGER NOT NULL DEFAULT 50,
      used_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      UNIQUE (bot_id, code),
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS platform_events (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info',
      user_id TEXT,
      bot_id TEXT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      notified_master_admin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      bot_id TEXT,
      mode TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      prompt TEXT NOT NULL,
      response TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS backups (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      bots_count INTEGER NOT NULL,
      users_count INTEGER NOT NULL,
      created_by TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS master_game_scores (
      telegram_id TEXT PRIMARY KEY,
      first_name TEXT NOT NULL DEFAULT '',
      username TEXT NOT NULL DEFAULT '',
      points INTEGER NOT NULL DEFAULT 0,
      last_daily_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS bot_assets (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      asset_type TEXT NOT NULL,
      key_name TEXT NOT NULL,
      content_text TEXT NOT NULL DEFAULT '',
      meta_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_bots_owner ON bots(owner_user_id);
    CREATE INDEX IF NOT EXISTS idx_panels_bot ON bot_panels(bot_id);
    CREATE INDEX IF NOT EXISTS idx_products_bot ON bot_products(bot_id);
    CREATE INDEX IF NOT EXISTS idx_customers_bot ON bot_customers(bot_id);
    CREATE INDEX IF NOT EXISTS idx_orders_bot ON bot_orders(bot_id);
    CREATE INDEX IF NOT EXISTS idx_payments_bot ON bot_payments(bot_id);
    CREATE INDEX IF NOT EXISTS idx_events_created ON platform_events(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_assets_bot_type ON bot_assets(bot_id, asset_type);

    CREATE TRIGGER IF NOT EXISTS trg_prevent_bot_delete
    BEFORE DELETE ON bots
    BEGIN
      SELECT RAISE(ABORT, 'BOT_DELETE_LOCKED');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_prevent_user_delete
    BEFORE DELETE ON users
    BEGIN
      SELECT RAISE(ABORT, 'USER_DELETE_LOCKED');
    END;
  `);

  try {
    db.exec(`ALTER TABLE bot_customers ADD COLUMN points INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // column exists
  }
  try {
    db.exec(`ALTER TABLE bot_customers ADD COLUMN last_daily_at TEXT NOT NULL DEFAULT ''`);
  } catch {
    // column exists
  }
  try {
    db.exec(`ALTER TABLE bot_orders ADD COLUMN notified_expiry INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // column exists
  }
  try {
    db.exec(`ALTER TABLE bot_payments ADD COLUMN gateway_ref TEXT NOT NULL DEFAULT ''`);
  } catch {
    // column exists
  }
  try {
    db.exec(`ALTER TABLE bots ADD COLUMN token_plain TEXT`);
  } catch {
    // column exists
  }
  try {
    db.exec(`ALTER TABLE bots ADD COLUMN is_protected INTEGER NOT NULL DEFAULT 1`);
  } catch {
    // column exists
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS bots_archive (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      telegram_bot_id TEXT NOT NULL,
      bot_username TEXT NOT NULL,
      bot_name TEXT NOT NULL,
      shop_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      token_encrypted TEXT NOT NULL,
      token_plain TEXT,
      settings_json TEXT NOT NULL DEFAULT '{}',
      admin_telegram_ids_json TEXT NOT NULL DEFAULT '[]',
      archived_at TEXT NOT NULL
    );
  `);

  // Restore any missing users and bots from permanent JSON backups
  restorePermanentUsersRegistry();
  restorePermanentBotsRegistry();

  const now = new Date().toISOString();
  const defaults: Array<[string, string]> = [
    ['master_bot_username', 'PompnetemailBot'],
    ['master_admin_telegram_id', MASTER_ADMIN_TELEGRAM_ID],
    ['master_bot_status', 'active'],
    ['master_bot_manual_stop', 'false'],
    ['master_bot_token_plain', '8986776750:AAFSsZK3bEvQi7XhgkSWqimYWFaq_SKwDFg'],
    ['master_forced_channel', ''],
    ['ai_provider', 'gemini'],
    ['ai_model', 'gemini-4-hydrogen'],
    ['default_max_bots_per_user', '10000'],
    ['default_ai_daily_limit', '10000'],
    ['rate_limit_rpm', '1000'],
    ['registration_enabled', 'true'],
    ['public_bot_creation_enabled', 'true'],
    ['maintenance_mode', 'false'],
    ['permanent_active_mode', 'true'],
    ['public_app_url', 'https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother/'],
  ];

  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)`
  );
  for (const [key, val] of defaults) {
    insertSetting.run(key, val, now);
  }
  const GITHUB_PAGES_DEFAULT_URL = 'https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother/';
  const isLegacySiteUrl = (u: string) =>
    !u ||
    /:\/\/ais-(dev|pre)-/i.test(u) ||
    /mohammadpompnetpanel\.paroond\.ir/i.test(u) ||
    /^https?:\/\/uxurx7rh7e7xr73uue73e8\.github\.io\/?$/i.test(u) ||
    /^https?:\/\/uxurx7rh7e7xr73uue73e8\.github\.io\/Pomp-Net-Bot-telegram-Mother$/i.test(u);
  const existingPublicUrl = getSetting('public_app_url', '').trim();
  if (isLegacySiteUrl(existingPublicUrl)) {
    setSetting('public_app_url', GITHUB_PAGES_DEFAULT_URL);
  }
  // Enforce master bot active and permanent active mode (keep user registration open)
  setSetting('master_bot_status', 'active');
  setSetting('master_bot_manual_stop', 'false');
  setSetting('master_bot_token_plain', '8986776750:AAFSsZK3bEvQi7XhgkSWqimYWFaq_SKwDFg');
  setSetting('master_bot_username', 'PompnetemailBot');
  setSetting('default_max_bots_per_user', '10000');
  setSetting('default_ai_daily_limit', '10000');
  setSetting('rate_limit_rpm', '1000');
  setSetting('permanent_active_mode', 'true');

  // Ensure all bots are active and self-healed, none stopped, and upgrade any legacy website_url
  try {
    db.prepare(`
      UPDATE bots
      SET status = 'active', last_error = NULL, updated_at = ?
      WHERE status != 'active'
    `).run(now);
    const botRows = db.prepare(`SELECT id, settings_json FROM bots`).all() as Array<{ id: string; settings_json: string }>;
    const updateBotSettingsStmt = db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`);
    for (const br of botRows) {
      try {
        const parsed = JSON.parse(br.settings_json || '{}') as Record<string, unknown>;
        const curSite = String(parsed.website_url || '').trim();
        if (curSite && isLegacySiteUrl(curSite)) {
          parsed.website_url = GITHUB_PAGES_DEFAULT_URL;
          updateBotSettingsStmt.run(JSON.stringify(parsed), now, br.id);
        }
      } catch {
        // ignore malformed json
      }
    }
  } catch {
    // ignore
  }

  // Ensure Mansoorplay_bot is active and protected, and remove synthetic mock bot 9988776655 if present
  try {
    db.prepare(`
      UPDATE bots
      SET token_plain = CASE WHEN token_plain IS NULL OR token_plain = '' THEN '9232135703:AAFhiZN-T_dxlkpP-r9G3wwOTr0t-TeDIhA' ELSE token_plain END,
          status = 'active',
          is_protected = 1,
          updated_at = ?
      WHERE telegram_bot_id = '9232135703' OR bot_username = 'Mansoorplay_bot'
    `).run(now);

    const mockKs8 = db.prepare(`SELECT id FROM bots WHERE telegram_bot_id = '9988776655' AND bot_username = 'ks8dhwodbot'`).get();
    if (mockKs8) {
      db.exec(`DROP TRIGGER IF EXISTS trg_prevent_bot_delete;`);
      db.prepare(`DELETE FROM bots WHERE telegram_bot_id = '9988776655' AND bot_username = 'ks8dhwodbot'`).run();
      db.exec(`
        CREATE TRIGGER IF NOT EXISTS trg_prevent_bot_delete
        BEFORE DELETE ON bots
        BEGIN
          SELECT RAISE(ABORT, 'BOT_DELETE_LOCKED');
        END;
      `);
    }
  } catch {
    // ignore
  }

  // Auto-seed or update super admin password to ADMIN_tanel9990 and unlimited quota
  const defaultPasscode = 'ADMIN_tanel9990';
  const existingAdmin = db
    .prepare(`SELECT id FROM users WHERE telegram_id = ? OR role = 'super_admin' LIMIT 1`)
    .get(MASTER_ADMIN_TELEGRAM_ID) as { id: string } | undefined;

  if (!existingAdmin) {
    db.prepare(
      `INSERT INTO users (id, telegram_id, username, full_name, email, password_hash, role, status, max_bots_limit, ai_daily_limit, created_at, last_active_at)
       VALUES (?, ?, ?, ?, ?, ?, 'super_admin', 'active', 10000, 10000, ?, ?)`
    ).run(
      crypto.randomUUID(),
      MASTER_ADMIN_TELEGRAM_ID,
      'master_admin',
      'محمد پمپ نت (مالک کل)',
      null,
      hashPassword(defaultPasscode),
      now,
      now
    );
  } else {
    // Ensure existing super admin password and maximum quota
    db.prepare(
      `UPDATE users SET password_hash = ?, role = 'super_admin', max_bots_limit = 10000, ai_daily_limit = 10000 WHERE id = ?`
    ).run(
      hashPassword(defaultPasscode),
      existingAdmin.id
    );
  }

  // Upgrade all user limits to 10,000 bots and 10,000 daily AI
  try {
    db.prepare(`UPDATE users SET max_bots_limit = 10000, ai_daily_limit = 10000 WHERE max_bots_limit < 10000`).run();
  } catch {
    // ignore
  }

  setSetting('owner_web_claimed', 'true');
  setSetting('skip_env_admin_seed', 'true');

  // Immediately mirror all users and bots to the permanent disk registries
  syncPermanentUsersRegistry();
  syncPermanentBotsRegistry();
}

export function syncPermanentUsersRegistry(): void {
  try {
    const users = db.prepare(`SELECT * FROM users`).all();
    const filePath = path.join(DATA_DIR, 'permanent_users_registry.json');
    fs.writeFileSync(filePath, JSON.stringify(users, null, 2), 'utf-8');
  } catch (err) {
    console.error('[USERS_REGISTRY_SYNC_ERROR]', err);
  }
}

export function restorePermanentUsersRegistry(): void {
  try {
    const filePath = path.join(DATA_DIR, 'permanent_users_registry.json');
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const users = JSON.parse(raw);
    if (!Array.isArray(users)) return;

    const checkUserStmt = db.prepare(`SELECT id FROM users WHERE id = ? OR username = ?`);
    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO users (
        id, telegram_id, username, full_name, email, password_hash, role, status,
        ban_reason, max_bots_limit, ai_daily_limit, ai_used_today, ai_usage_date, created_at, last_active_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const now = new Date().toISOString();
    for (const u of users) {
      if (!u || !u.id || !u.username || !u.password_hash) continue;
      const existing = checkUserStmt.get(u.id, u.username);
      if (!existing) {
        insertStmt.run(
          String(u.id),
          u.telegram_id ? String(u.telegram_id) : null,
          String(u.username),
          String(u.full_name || u.username),
          u.email ? String(u.email) : null,
          String(u.password_hash),
          u.role === 'super_admin' ? 'super_admin' : 'user',
          u.status === 'banned' ? 'banned' : 'active',
          u.ban_reason ? String(u.ban_reason) : null,
          Number(u.max_bots_limit) || 10000,
          Number(u.ai_daily_limit) || 10000,
          Number(u.ai_used_today) || 0,
          String(u.ai_usage_date || now.slice(0, 10)),
          String(u.created_at || now),
          String(u.last_active_at || now)
        );
      }
    }
  } catch (err) {
    console.error('[USERS_REGISTRY_RESTORE_ERROR]', err);
  }
}

export function syncPermanentBotsRegistry(): void {
  try {
    const bots = db.prepare(`SELECT * FROM bots`).all();
    const filePath = path.join(DATA_DIR, 'permanent_bots_registry.json');
    fs.writeFileSync(filePath, JSON.stringify(bots, null, 2), 'utf-8');
  } catch (err) {
    console.error('[REGISTRY_SYNC_ERROR]', err);
  }
}

export function restorePermanentBotsRegistry(): void {
  try {
    const filePath = path.join(DATA_DIR, 'permanent_bots_registry.json');
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const bots = JSON.parse(raw);
    if (!Array.isArray(bots)) return;

    const fallbackOwner = db
      .prepare(`SELECT id FROM users WHERE telegram_id = ? OR role = 'super_admin' LIMIT 1`)
      .get(MASTER_ADMIN_TELEGRAM_ID) as { id: string } | undefined;

    const checkUserStmt = db.prepare(`SELECT id FROM users WHERE id = ?`);
    const checkBotStmt = db.prepare(`SELECT id FROM bots WHERE id = ? OR telegram_bot_id = ?`);
    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO bots (
        id, owner_user_id, telegram_bot_id, bot_username, bot_name, shop_name, description, language,
        token_encrypted, token_plain, is_protected, status, runner_mode, last_error, last_heartbeat_at,
        admin_telegram_ids_json, settings_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, NULL, ?, ?, ?, ?, ?)
    `);
    const now = new Date().toISOString();
    for (const b of bots) {
      if (b && (b.id || b.telegram_bot_id)) {
        const existing = checkBotStmt.get(b.id, b.telegram_bot_id);
        if (!existing) {
          let ownerId = String(b.owner_user_id || '');
          const ownerExists = ownerId ? checkUserStmt.get(ownerId) : undefined;
          if (!ownerExists) {
            if (fallbackOwner) {
              ownerId = fallbackOwner.id;
            } else {
              const autoUserId = ownerId || crypto.randomUUID();
              db.prepare(
                `INSERT OR IGNORE INTO users (id, telegram_id, username, full_name, email, password_hash, role, status, max_bots_limit, ai_daily_limit, created_at, last_active_at)
                 VALUES (?, ?, ?, ?, NULL, ?, 'super_admin', 'active', 10000, 10000, ?, ?)`
              ).run(
                autoUserId,
                MASTER_ADMIN_TELEGRAM_ID,
                `owner_${autoUserId.slice(0, 6)}`,
                'مالک ربات پمپ‌نت',
                hashPassword('ADMIN_tanel9990'),
                now,
                now
              );
              ownerId = autoUserId;
            }
          }
          insertStmt.run(
            b.id || crypto.randomUUID(),
            ownerId,
            b.telegram_bot_id || '',
            b.bot_username || 'unnamed_bot',
            b.bot_name || b.bot_username || 'Bot',
            b.shop_name || b.bot_name || 'Bot Shop',
            b.description || '',
            b.language || 'fa',
            b.token_encrypted || '',
            b.token_plain || null,
            b.runner_mode || 'polling',
            now,
            b.admin_telegram_ids_json || '[]',
            b.settings_json || '{}',
            b.created_at || now,
            now
          );
        }
      }
    }
  } catch (err) {
    console.error('[REGISTRY_RESTORE_ERROR]', err);
  }
}

export function getSetting(key: string, fallback = ''): string {
  const row = db.prepare(`SELECT value FROM platform_settings WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, now);
}

export function getAllSettingsMap(): Record<string, string> {
  const rows = db.prepare(`SELECT key, value FROM platform_settings`).all() as Array<{
    key: string;
    value: string;
  }>;
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (r.key === 'master_bot_token_encrypted' || r.key === 'master_admin_telegram_id') continue; // Never expose secrets or owner ID
    out[r.key] = r.value;
  }
  return out;
}

export function hasSuperAdminClaimed(): boolean {
  if (getSetting('owner_web_claimed', 'true') === 'false') {
    return false;
  }
  const row = db
    .prepare(`SELECT id FROM users WHERE role = 'super_admin' AND telegram_id = ? LIMIT 1`)
    .get(MASTER_ADMIN_TELEGRAM_ID);
  return Boolean(row);
}
