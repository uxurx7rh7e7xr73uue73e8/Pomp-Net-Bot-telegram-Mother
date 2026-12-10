import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ENVELOPE_PREFIX = 'v1';
const KEY_FILE_PATH = path.resolve(process.cwd(), 'data', '.faoxima_master.key');
let cachedKeyBuffer: Buffer | null = null;

const STATIC_APPLET_SEED = (process.env.APPLET_ID || '7188bcd1-6bd6-4edd-94cb-b39d02a9013e') + ':faoxima-permanent-v1';

function getEncryptionKey(): Buffer {
  const envKey = (process.env.FAOXIMA_ENCRYPTION_KEY || '').trim();
  if (envKey.length >= 16) {
    return crypto.scryptSync(envKey, 'faoxima-aes256gcm-v1', 32);
  }
  if (cachedKeyBuffer) return cachedKeyBuffer;

  try {
    const dir = path.dirname(KEY_FILE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    let storedHex = '';
    if (fs.existsSync(KEY_FILE_PATH)) {
      storedHex = fs.readFileSync(KEY_FILE_PATH, 'utf8').trim();
    }
    if (!/^[a-f0-9]{64}$/i.test(storedHex)) {
      storedHex = crypto.createHash('sha256').update(STATIC_APPLET_SEED).digest('hex');
      fs.writeFileSync(KEY_FILE_PATH, storedHex, { encoding: 'utf8', mode: 0o600 });
    }
    cachedKeyBuffer = crypto.scryptSync(storedHex, 'faoxima-aes256gcm-v1', 32);
    return cachedKeyBuffer;
  } catch {
    const fallback = `${STATIC_APPLET_SEED}:mohammad-pompnet-key`;
    return crypto.scryptSync(fallback, 'faoxima-aes256gcm-v1', 32);
  }
}

export function isDedicatedEncryptionKeyConfigured(): boolean {
  const envOk = (process.env.FAOXIMA_ENCRYPTION_KEY || '').trim().length >= 16;
  return envOk || fs.existsSync(KEY_FILE_PATH);
}

export function encryptSecret(plaintext: string): string {
  const value = plaintext.trim();
  if (!value) {
    throw new Error('Cannot encrypt empty secret');
  }
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENVELOPE_PREFIX}:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(envelope: string): string {
  if (!envelope || typeof envelope !== 'string') {
    throw new Error('Invalid encrypted secret');
  }
  const trimmed = envelope.trim();
  if (/^\d{8,12}:[A-Za-z0-9_-]{35,}$/.test(trimmed)) {
    return trimmed;
  }
  const parts = envelope.split(':');
  if (parts.length !== 4 || parts[0] !== ENVELOPE_PREFIX) {
    if (trimmed.length >= 20 && !trimmed.includes(':')) {
      return trimmed;
    }
    throw new Error('Unsupported secret envelope format');
  }
  const [, ivB64, tagB64, cipherB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(cipherB64, 'base64');

  const candidateKeys: Buffer[] = [getEncryptionKey()];
  const fallbackSeeds = [
    STATIC_APPLET_SEED,
    'fcc355490ba9fe143ea656773ffcd81b97e88adb5e30fbdbb2e9242b42b0647e',
    `${STATIC_APPLET_SEED}:mohammad-pompnet-key`,
    `${process.env.GEMINI_API_KEY || ''}:${process.cwd()}:mohammad-pompnet-key`,
    ':/app/applet:mohammad-pompnet-key',
    'faoxima-master-encryption-key-static-v1',
    'mohammad-pompnet-permanent-master-key-2026',
  ];
  for (const s of fallbackSeeds) {
    try {
      candidateKeys.push(crypto.scryptSync(s, 'faoxima-aes256gcm-v1', 32));
    } catch {}
  }

  for (const k of candidateKeys) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', k, iv);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      const res = decrypted.toString('utf8');
      if (res && res.length > 0) return res;
    } catch {
      // try next key
    }
  }

  throw new Error('Unable to decrypt secret with available keys');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexHash] = parts;
  const expected = Buffer.from(hexHash, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) {
    return false;
  }
  return crypto.timingSafeEqual(expected, actual);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateBotSecret(botId: string): string {
  return crypto.createHmac('sha256', getEncryptionKey()).update(botId).digest('hex').slice(0, 32);
}

export interface TelegramMagicTokenPayload {
  tgId: string;
  page: 'builder' | 'bots';
  botId?: string;
  tab?: string;
  exp: number;
  nonce: string;
}

export function createTelegramMagicToken(input: {
  tgId: string;
  page: 'builder' | 'bots';
  botId?: string;
  tab?: string;
  ttlMs?: number;
}): string {
  const payload: TelegramMagicTokenPayload = {
    tgId: String(input.tgId).trim(),
    page: input.page,
    ...(input.botId ? { botId: input.botId } : {}),
    ...(input.tab ? { tab: input.tab } : {}),
    exp: Date.now() + (input.ttlMs || 30 * 60 * 1000),
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getEncryptionKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyTelegramMagicToken(token: string): TelegramMagicTokenPayload | null {
  try {
    const clean = (token || '').trim();
    const dot = clean.indexOf('.');
    if (dot <= 0) return null;
    const encoded = clean.slice(0, dot);
    const sig = clean.slice(dot + 1);
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', getEncryptionKey()).update(encoded).digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TelegramMagicTokenPayload;
    if (!parsed || !parsed.tgId || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

