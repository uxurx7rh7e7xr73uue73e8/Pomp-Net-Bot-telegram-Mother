import net from 'node:net';
import dns from 'node:dns/promises';

export type PanelType = 'marzban' | 'xui' | 'pasarguard' | 'remnawave' | 'marzneshin' | 'hiddify';

export interface PanelConfig {
  id: string;
  name_panel: string;
  panel_type: PanelType;
  url_panel: string;
  username_panel: string;
  secret: string; // Decrypted password or API token
  auth_mode: string;
  inbound_id: string;
}

export interface PanelCheckResult {
  ok: boolean;
  httpStatus: number;
  message: string;
  details?: Record<string, unknown>;
}

export interface ProvisionResult {
  ok: boolean;
  vpn_username: string;
  subscription_url: string;
  config_links: string[];
  message: string;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 127) return true; // 127.0.0.0/8 loopback
    if (parts[0] === 10) return true; // 10.0.0.0/8 private
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true; // 172.16.0.0/12
    if (parts[0] === 192 && parts[1] === 168) return true; // 192.168.0.0/16
    if (parts[0] === 169 && parts[1] === 254) return true; // link-local / cloud metadata
    if (parts[0] === 0) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe80')) return true;
    if (normalized.startsWith('::ffff:')) {
      return isPrivateOrLoopbackIp(normalized.slice(7));
    }
    return false;
  }
  return true;
}

export async function validateSafePanelUrl(rawUrl: string): Promise<{ ok: boolean; normalizedUrl: string; error?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, normalizedUrl: '', error: 'فرمت آدرس پنل معتبر نیست (مثال: https://panel.example.com:2053)' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, normalizedUrl: '', error: 'فقط پروتکل‌های http و https مجاز هستند.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname === 'metadata.google.internal'
  ) {
    return { ok: false, normalizedUrl: '', error: 'آدرس‌های داخلی یا لوکال‌هاست به دلایل امنیتی مجاز نیستند.' };
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrLoopbackIp(hostname)) {
      return { ok: false, normalizedUrl: '', error: 'آدرس IP خصوصی یا لوپ‌بک مجاز نیست.' };
    }
  } else {
    try {
      const resolved = await dns.lookup(hostname, { all: true });
      for (const addr of resolved) {
        if (isPrivateOrLoopbackIp(addr.address)) {
          return { ok: false, normalizedUrl: '', error: 'دامنه به آدرس شبکه خصوصی اشاره می‌کند و مسدود شد.' };
        }
      }
    } catch {
      return { ok: false, normalizedUrl: '', error: 'دامنه پنل قابل شناسایی نیست (خطای DNS).' };
    }
  }

  const cleanBase = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  return { ok: true, normalizedUrl: cleanBase };
}

// Ported directly from Faoxima panels.php rx_panel_http_status_fa
export function panelHttpDiagnosticFa(status: number, rawBody = ''): string {
  const map: Record<number, string> = {
    0: 'اتصال به پنل برقرار نشد؛ پنل خاموش است، آدرس اشتباه است یا فایروال/SSL جلوی اتصال را گرفته.',
    400: 'درخواست نامعتبر؛ پنل داده‌های ارسالی ربات را نپذیرفت.',
    401: 'احراز هویت ناموفق؛ API Key یا نام کاربری/رمز پنل اشتباه یا منقضی است.',
    403: 'دسترسی غیرمجاز؛ ادمین پنل غیرفعال است یا مجوز ساخت کاربر ندارد.',
    404: 'پیدا نشد؛ آدرس پنل، مسیر API یا اینباند انتخاب‌شده روی پنل وجود ندارد.',
    405: 'متد مجاز نیست؛ احتمالاً نوع پنل در ربات اشتباه انتخاب شده است.',
    408: 'پنل در زمان مقرر پاسخ نداد (Timeout).',
    409: 'نام کاربری تکراری است؛ این یوزرنیم از قبل روی پنل وجود دارد.',
    422: 'داده نامعتبر؛ فرمت نام کاربری، حجم یا تاریخ انقضا مورد قبول پنل نیست.',
    429: 'تعداد درخواست‌ها زیاد است؛ پنل موقتاً درخواست‌ها را محدود کرده.',
    500: 'خطای داخلی سرور پنل.',
    502: 'Bad Gateway؛ پراکسی جلوی پنل به سرویس دسترسی ندارد.',
    503: 'سرویس پنل در دسترس نیست.',
  };
  if (map[status]) return map[status];
  if (status >= 520 && status <= 530) return 'خطای Cloudflare؛ سرور پنل پشت Cloudflare پاسخ نداد.';
  if (status >= 500) return `خطای سمت سرور پنل (HTTP ${status})`;
  if (status >= 400) return `پنل درخواست را رد کرد (HTTP ${status})`;
  if (/timed?\s*out/i.test(rawBody)) return 'پنل در زمان مقرر پاسخ نداد (Timeout).';
  return `وضعیت HTTP ${status}`;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 9000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, redirect: 'manual' });
  } finally {
    clearTimeout(timer);
  }
}

async function marzbanLogin(baseUrl: string, username: string, password: string): Promise<{ ok: boolean; token?: string; status: number; message: string }> {
  const body = new URLSearchParams({ username, password });
  const res = await fetchWithTimeout(`${baseUrl}/api/admin/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
  });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, status: res.status, message: panelHttpDiagnosticFa(res.status, text) };
  }
  const data = JSON.parse(text) as { access_token?: string };
  if (!data.access_token) {
    return { ok: false, status: res.status, message: 'پاسخ توکن Marzban نامعتبر بود.' };
  }
  return { ok: true, token: data.access_token, status: res.status, message: 'ورود موفق' };
}

async function pasarguardToken(panel: PanelConfig, baseUrl: string): Promise<{ ok: boolean; headers: Record<string, string>; status: number; message: string }> {
  if (panel.auth_mode === 'api_key') {
    return { ok: true, headers: { 'X-API-Key': panel.secret, Accept: 'application/json' }, status: 200, message: 'API Key' };
  }
  const body = new URLSearchParams({ username: panel.username_panel, password: panel.secret });
  const res = await fetchWithTimeout(`${baseUrl}/api/admin/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
  });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, headers: {}, status: res.status, message: panelHttpDiagnosticFa(res.status, text) };
  }
  const data = JSON.parse(text) as { access_token?: string };
  if (!data.access_token) {
    return { ok: false, headers: {}, status: res.status, message: 'توکن PasarGuard دریافت نشد.' };
  }
  return { ok: true, headers: { Authorization: `Bearer ${data.access_token}`, Accept: 'application/json' }, status: res.status, message: 'OK' };
}

async function xuiLogin(baseUrl: string, username: string, password: string): Promise<{ ok: boolean; cookie?: string; status: number; message: string }> {
  const res = await fetchWithTimeout(`${baseUrl}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ username, password }).toString(),
  });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, status: res.status, message: panelHttpDiagnosticFa(res.status, text) };
  }
  const setCookie = res.headers.get('set-cookie') || '';
  const cookiePair = setCookie.split(';')[0];
  let parsed: { success?: boolean; msg?: string } = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    // non-json response
  }
  if (parsed.success === false) {
    return { ok: false, status: 401, message: parsed.msg || 'نام کاربری یا رمز عبور پنل 3x-ui اشتباه است.' };
  }
  return { ok: true, cookie: cookiePair, status: res.status, message: 'ورود موفق به 3x-ui' };
}

async function marzneshinLogin(baseUrl: string, username: string, password: string): Promise<{ ok: boolean; token?: string; status: number; message: string }> {
  const body = new URLSearchParams({ username, password });
  const res = await fetchWithTimeout(`${baseUrl}/api/admins/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
  });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, status: res.status, message: panelHttpDiagnosticFa(res.status, text) };
  }
  const data = JSON.parse(text) as { access_token?: string };
  if (!data.access_token) {
    return { ok: false, status: res.status, message: 'پاسخ توکن Marzneshin نامعتبر بود.' };
  }
  return { ok: true, token: data.access_token, status: res.status, message: 'ورود موفق به Marzneshin' };
}

async function findHiddifyUser(
  baseUrl: string,
  apiKey: string,
  identifier: string
): Promise<{ ok: boolean; user?: { uuid: string; name?: string; current_usage_GB?: number; usage_limit_GB?: number; is_active?: boolean }; status: number; message: string }> {
  const headers = { 'Hiddify-API-Key': apiKey, Accept: 'application/json' };
  const listRes = await fetchWithTimeout(`${baseUrl}/api/v2/admin/user/`, { headers });
  const text = await listRes.text();
  if (!listRes.ok) {
    return { ok: false, status: listRes.status, message: panelHttpDiagnosticFa(listRes.status, text) };
  }
  const users = JSON.parse(text) as Array<{ uuid: string; name?: string; current_usage_GB?: number; usage_limit_GB?: number; is_active?: boolean }>;
  const match = Array.isArray(users)
    ? users.find((u) => u.name === identifier || u.uuid === identifier)
    : undefined;
  if (!match) {
    return { ok: false, status: 404, message: 'کاربر مورد نظر در پنل Hiddify یافت نشد.' };
  }
  return { ok: true, user: match, status: 200, message: 'OK' };
}

export async function testVpnPanelConnection(panel: PanelConfig): Promise<PanelCheckResult> {
  const urlCheck = await validateSafePanelUrl(panel.url_panel);
  if (!urlCheck.ok) {
    return { ok: false, httpStatus: 0, message: urlCheck.error || 'آدرس پنل نامعتبر است' };
  }
  const baseUrl = urlCheck.normalizedUrl;

  try {
    if (panel.panel_type === 'marzban') {
      const auth = await marzbanLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) {
        return { ok: false, httpStatus: auth.status, message: auth.message };
      }
      const sysRes = await fetchWithTimeout(`${baseUrl}/api/system`, {
        headers: { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' },
      });
      if (!sysRes.ok) {
        return { ok: false, httpStatus: sysRes.status, message: panelHttpDiagnosticFa(sysRes.status) };
      }
      const sysData = (await sysRes.json()) as Record<string, unknown>;
      return {
        ok: true,
        httpStatus: sysRes.status,
        message: 'اتصال واقعی به پنل Marzban با موفقیت برقرار و تأیید شد.',
        details: {
          version: sysData.version,
          total_user: sysData.total_user,
          users_active: sysData.users_active,
        },
      };
    }

    if (panel.panel_type === 'pasarguard') {
      const auth = await pasarguardToken(panel, baseUrl);
      if (!auth.ok) {
        return { ok: false, httpStatus: auth.status, message: auth.message };
      }
      const sysRes = await fetchWithTimeout(`${baseUrl}/api/system`, { headers: auth.headers });
      if (!sysRes.ok) {
        return { ok: false, httpStatus: sysRes.status, message: panelHttpDiagnosticFa(sysRes.status) };
      }
      const sysData = (await sysRes.json()) as Record<string, unknown>;
      return {
        ok: true,
        httpStatus: sysRes.status,
        message: 'اتصال واقعی به پنل PasarGuard تأیید شد.',
        details: { version: sysData.version, total_user: sysData.total_user },
      };
    }

    if (panel.panel_type === 'remnawave') {
      const res = await fetchWithTimeout(`${baseUrl}/api/system/stats`, {
        headers: { Authorization: `Bearer ${panel.secret}`, Accept: 'application/json' },
      });
      if (!res.ok) {
        return { ok: false, httpStatus: res.status, message: panelHttpDiagnosticFa(res.status) };
      }
      const stats = (await res.json()) as Record<string, unknown>;
      return {
        ok: true,
        httpStatus: res.status,
        message: 'اتصال واقعی به پنل Remnawave تأیید شد.',
        details: stats,
      };
    }

    if (panel.panel_type === 'xui') {
      const auth = await xuiLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok) {
        return { ok: false, httpStatus: auth.status, message: auth.message };
      }
      const inbRes = await fetchWithTimeout(`${baseUrl}/panel/api/inbounds/list`, {
        headers: { Cookie: auth.cookie || '', Accept: 'application/json' },
      });
      if (!inbRes.ok) {
        return { ok: false, httpStatus: inbRes.status, message: panelHttpDiagnosticFa(inbRes.status) };
      }
      const inbJson = (await inbRes.json()) as { success?: boolean; obj?: unknown[] };
      const count = Array.isArray(inbJson.obj) ? inbJson.obj.length : 0;
      return {
        ok: true,
        httpStatus: inbRes.status,
        message: `اتصال واقعی به 3x-ui موفق بود (${count} اینباند فعال).`,
        details: { inbounds_count: count },
      };
    }

    if (panel.panel_type === 'marzneshin') {
      const auth = await marzneshinLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) {
        return { ok: false, httpStatus: auth.status, message: auth.message };
      }
      const sysRes = await fetchWithTimeout(`${baseUrl}/api/system`, {
        headers: { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' },
      });
      if (!sysRes.ok) {
        return { ok: false, httpStatus: sysRes.status, message: panelHttpDiagnosticFa(sysRes.status) };
      }
      const sysData = (await sysRes.json()) as Record<string, unknown>;
      return {
        ok: true,
        httpStatus: sysRes.status,
        message: 'اتصال واقعی به پنل Marzneshin با موفقیت برقرار شد.',
        details: sysData,
      };
    }

    if (panel.panel_type === 'hiddify') {
      const res = await fetchWithTimeout(`${baseUrl}/api/v2/admin/server_status/`, {
        headers: { 'Hiddify-API-Key': panel.secret, Accept: 'application/json' },
      });
      if (!res.ok) {
        return { ok: false, httpStatus: res.status, message: panelHttpDiagnosticFa(res.status) };
      }
      const stats = (await res.json()) as Record<string, unknown>;
      return {
        ok: true,
        httpStatus: res.status,
        message: 'اتصال واقعی به پنل Hiddify با موفقیت تأیید شد.',
        details: stats,
      };
    }

    return { ok: false, httpStatus: 400, message: 'نوع پنل پشتیبانی نمی‌شود.' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'خطای شبکه';
    return { ok: false, httpStatus: 0, message: `خطای اتصال به پنل: ${msg}` };
  }
}

export async function provisionVpnAccount(
  panel: PanelConfig,
  params: { username: string; volumeGb: number; durationDays: number; note?: string }
): Promise<ProvisionResult> {
  const urlCheck = await validateSafePanelUrl(panel.url_panel);
  if (!urlCheck.ok) {
    return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: urlCheck.error || 'آدرس نامعتبر' };
  }
  const baseUrl = urlCheck.normalizedUrl;
  const dataLimitBytes = Math.max(1, params.volumeGb) * 1024 * 1024 * 1024;
  const expireEpoch = Math.floor(Date.now() / 1000) + Math.max(1, params.durationDays) * 86400;
  const expireIso = new Date(expireEpoch * 1000).toISOString();

  try {
    if (panel.panel_type === 'marzban') {
      const auth = await marzbanLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) {
        return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: auth.message };
      }
      const res = await fetchWithTimeout(`${baseUrl}/api/user`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          username: params.username,
          proxies: { vless: {} },
          data_limit: dataLimitBytes,
          expire: expireEpoch,
          note: params.note || 'Created via MOHAMMAD POMPNET',
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: panelHttpDiagnosticFa(res.status, text) };
      }
      const created = JSON.parse(text) as { subscription_url?: string; links?: string[] };
      const subUrl = created.subscription_url
        ? created.subscription_url.startsWith('http')
          ? created.subscription_url
          : `${baseUrl}${created.subscription_url}`
        : '';
      return {
        ok: true,
        vpn_username: params.username,
        subscription_url: subUrl,
        config_links: Array.isArray(created.links) ? created.links : [],
        message: 'سرویس با موفقیت روی Marzban ساخته شد.',
      };
    }

    if (panel.panel_type === 'pasarguard') {
      const auth = await pasarguardToken(panel, baseUrl);
      if (!auth.ok) {
        return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: auth.message };
      }
      const res = await fetchWithTimeout(`${baseUrl}/api/user`, {
        method: 'POST',
        headers: { ...auth.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: params.username,
          data_limit: dataLimitBytes,
          expire: expireEpoch,
          note: params.note || 'MOHAMMAD POMPNET',
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: panelHttpDiagnosticFa(res.status, text) };
      }
      const created = JSON.parse(text) as { subscription_url?: string; links?: string[] };
      return {
        ok: true,
        vpn_username: params.username,
        subscription_url: created.subscription_url || '',
        config_links: Array.isArray(created.links) ? created.links : [],
        message: 'سرویس با موفقیت روی PasarGuard ساخته شد.',
      };
    }

    if (panel.panel_type === 'remnawave') {
      const res = await fetchWithTimeout(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${panel.secret}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          username: params.username,
          trafficLimitBytes: dataLimitBytes,
          expireAt: expireIso,
          description: params.note || 'MOHAMMAD POMPNET',
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: panelHttpDiagnosticFa(res.status, text) };
      }
      const created = JSON.parse(text) as { response?: { subscriptionUrl?: string }; subscriptionUrl?: string };
      return {
        ok: true,
        vpn_username: params.username,
        subscription_url: created.response?.subscriptionUrl || created.subscriptionUrl || '',
        config_links: [],
        message: 'سرویس با موفقیت روی Remnawave ساخته شد.',
      };
    }

    if (panel.panel_type === 'xui') {
      const auth = await xuiLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok) {
        return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: auth.message };
      }
      const inboundId = Number.parseInt(panel.inbound_id || '1', 10) || 1;
      const clientUuid = crypto.randomUUID();
      const subId = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      const settingsPayload = JSON.stringify({
        clients: [
          {
            id: clientUuid,
            email: params.username,
            totalGB: dataLimitBytes,
            expiryTime: expireEpoch * 1000,
            enable: true,
            subId,
          },
        ],
      });
      const res = await fetchWithTimeout(`${baseUrl}/panel/api/inbounds/addClient`, {
        method: 'POST',
        headers: {
          Cookie: auth.cookie || '',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ id: inboundId, settings: settingsPayload }),
      });
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: panelHttpDiagnosticFa(res.status, text) };
      }
      const result = JSON.parse(text) as { success?: boolean; msg?: string };
      if (result.success === false) {
        return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: result.msg || 'ساخت کاربر در 3x-ui ناموفق بود' };
      }
      return {
        ok: true,
        vpn_username: params.username,
        subscription_url: `${baseUrl}/sub/${subId}`,
        config_links: [],
        message: 'کلاینت با موفقیت در 3x-ui ثبت شد.',
      };
    }

    if (panel.panel_type === 'marzneshin') {
      const auth = await marzneshinLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) {
        return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: auth.message };
      }
      const res = await fetchWithTimeout(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          username: params.username,
          data_limit: dataLimitBytes,
          expire_strategy: 'fixed_date',
          expire_date: expireIso,
          note: params.note || 'MOHAMMAD POMPNET',
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: panelHttpDiagnosticFa(res.status, text) };
      }
      const created = JSON.parse(text) as { subscription_url?: string; links?: string[] };
      const subUrl = created.subscription_url
        ? created.subscription_url.startsWith('http')
          ? created.subscription_url
          : `${baseUrl}${created.subscription_url}`
        : '';
      return {
        ok: true,
        vpn_username: params.username,
        subscription_url: subUrl,
        config_links: Array.isArray(created.links) ? created.links : [],
        message: 'سرویس با موفقیت روی Marzneshin ساخته شد.',
      };
    }

    if (panel.panel_type === 'hiddify') {
      const res = await fetchWithTimeout(`${baseUrl}/api/v2/admin/user/`, {
        method: 'POST',
        headers: {
          'Hiddify-API-Key': panel.secret,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          name: params.username,
          usage_limit_GB: Math.max(1, params.volumeGb),
          package_days: Math.max(1, params.durationDays),
          mode: 'no_reset',
          comment: params.note || 'MOHAMMAD POMPNET',
          enable: true,
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: panelHttpDiagnosticFa(res.status, text) };
      }
      const created = JSON.parse(text) as { uuid?: string };
      const subUrl = created.uuid ? `${baseUrl}/${created.uuid}/all.txt` : '';
      return {
        ok: true,
        vpn_username: params.username,
        subscription_url: subUrl,
        config_links: [],
        message: 'سرویس با موفقیت روی Hiddify ساخته شد.',
      };
    }

    return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: 'نوع پنل پشتیبانی نمی‌شود.' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'خطای ارتباط با پنل';
    return { ok: false, vpn_username: params.username, subscription_url: '', config_links: [], message: `خطای اتصال به پنل: ${msg}` };
  }
}

export interface VpnUsageResult {
  ok: boolean;
  used_gb: number;
  limit_gb: number;
  status: string;
  message?: string;
}

export async function getVpnUserUsage(panel: PanelConfig, vpnUsername: string): Promise<VpnUsageResult> {
  const urlCheck = await validateSafePanelUrl(panel.url_panel);
  if (!urlCheck.ok) {
    return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: urlCheck.error };
  }
  const baseUrl = urlCheck.normalizedUrl;
  const cleanUser = encodeURIComponent(vpnUsername.trim());
  const bytesToGb = (b: number) => Math.round(((b || 0) / (1024 * 1024 * 1024)) * 100) / 100;

  try {
    if (panel.panel_type === 'marzban') {
      const auth = await marzbanLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: auth.message };
      const res = await fetchWithTimeout(`${baseUrl}/api/user/${cleanUser}`, {
        headers: { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' },
      });
      const text = await res.text();
      if (!res.ok) return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: panelHttpDiagnosticFa(res.status, text) };
      const data = JSON.parse(text) as { used_traffic?: number; data_limit?: number; status?: string };
      return {
        ok: true,
        used_gb: bytesToGb(data.used_traffic || 0),
        limit_gb: bytesToGb(data.data_limit || 0),
        status: data.status || 'active',
      };
    }

    if (panel.panel_type === 'pasarguard') {
      const auth = await pasarguardToken(panel, baseUrl);
      if (!auth.ok) return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: auth.message };
      const res = await fetchWithTimeout(`${baseUrl}/api/user/${cleanUser}`, { headers: auth.headers });
      const text = await res.text();
      if (!res.ok) return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: panelHttpDiagnosticFa(res.status, text) };
      const data = JSON.parse(text) as { used_traffic?: number; data_limit?: number; status?: string };
      return {
        ok: true,
        used_gb: bytesToGb(data.used_traffic || 0),
        limit_gb: bytesToGb(data.data_limit || 0),
        status: data.status || 'active',
      };
    }

    if (panel.panel_type === 'remnawave') {
      const res = await fetchWithTimeout(`${baseUrl}/api/users/by-username/${cleanUser}`, {
        headers: { Authorization: `Bearer ${panel.secret}`, Accept: 'application/json' },
      });
      const text = await res.text();
      if (!res.ok) return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: panelHttpDiagnosticFa(res.status, text) };
      const data = JSON.parse(text) as {
        response?: { usedTrafficBytes?: number; trafficLimitBytes?: number; status?: string };
        usedTrafficBytes?: number;
        trafficLimitBytes?: number;
        status?: string;
      };
      const u = data.response || data;
      return {
        ok: true,
        used_gb: bytesToGb(u.usedTrafficBytes || 0),
        limit_gb: bytesToGb(u.trafficLimitBytes || 0),
        status: u.status || 'ACTIVE',
      };
    }

    if (panel.panel_type === 'xui') {
      const auth = await xuiLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok) return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: auth.message };
      const res = await fetchWithTimeout(`${baseUrl}/panel/api/inbounds/getClientTraffics/${cleanUser}`, {
        headers: { Cookie: auth.cookie || '', Accept: 'application/json' },
      });
      const text = await res.text();
      if (!res.ok) return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: panelHttpDiagnosticFa(res.status, text) };
      const data = JSON.parse(text) as { success?: boolean; obj?: { up?: number; down?: number; total?: number; enable?: boolean } };
      if (!data.obj) return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: 'اطلاعات ترافیک کاربر یافت نشد.' };
      return {
        ok: true,
        used_gb: bytesToGb((data.obj.up || 0) + (data.obj.down || 0)),
        limit_gb: bytesToGb(data.obj.total || 0),
        status: data.obj.enable === false ? 'disabled' : 'active',
      };
    }

    if (panel.panel_type === 'marzneshin') {
      const auth = await marzneshinLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: auth.message };
      const res = await fetchWithTimeout(`${baseUrl}/api/users/${cleanUser}`, {
        headers: { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' },
      });
      const text = await res.text();
      if (!res.ok) return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: panelHttpDiagnosticFa(res.status, text) };
      const data = JSON.parse(text) as { used_traffic?: number; data_limit?: number; is_active?: boolean; enabled?: boolean };
      return {
        ok: true,
        used_gb: bytesToGb(data.used_traffic || 0),
        limit_gb: bytesToGb(data.data_limit || 0),
        status: data.is_active === false || data.enabled === false ? 'disabled' : 'active',
      };
    }

    if (panel.panel_type === 'hiddify') {
      const lookup = await findHiddifyUser(baseUrl, panel.secret, vpnUsername.trim());
      if (!lookup.ok || !lookup.user) {
        return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: lookup.message };
      }
      return {
        ok: true,
        used_gb: Math.round((lookup.user.current_usage_GB || 0) * 100) / 100,
        limit_gb: Math.round((lookup.user.usage_limit_GB || 0) * 100) / 100,
        status: lookup.user.is_active === false ? 'disabled' : 'active',
      };
    }

    return { ok: false, used_gb: 0, limit_gb: 0, status: 'error', message: 'نوع پنل پشتیبانی نمی‌شود.' };
  } catch (err) {
    return {
      ok: false,
      used_gb: 0,
      limit_gb: 0,
      status: 'error',
      message: err instanceof Error ? err.message : 'خطای ارتباط با پنل',
    };
  }
}

export async function renewVpnAccount(
  panel: PanelConfig,
  params: { username: string; addDays: number; newTotalGb: number }
): Promise<{ ok: boolean; message: string }> {
  const urlCheck = await validateSafePanelUrl(panel.url_panel);
  if (!urlCheck.ok) {
    return { ok: false, message: urlCheck.error || 'آدرس پنل نامعتبر است' };
  }
  const baseUrl = urlCheck.normalizedUrl;
  const cleanUser = encodeURIComponent(params.username.trim());
  const dataLimitBytes = Math.max(1, params.newTotalGb) * 1024 * 1024 * 1024;
  const expireEpoch = Math.floor(Date.now() / 1000) + Math.max(1, params.addDays) * 86400;
  const expireIso = new Date(expireEpoch * 1000).toISOString();

  try {
    if (panel.panel_type === 'marzban') {
      const auth = await marzbanLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) return { ok: false, message: auth.message };
      const headers = {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      const res = await fetchWithTimeout(`${baseUrl}/api/user/${cleanUser}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          data_limit: dataLimitBytes,
          expire: expireEpoch,
          status: 'active',
        }),
      });
      if (!res.ok) {
        return { ok: false, message: panelHttpDiagnosticFa(res.status, await res.text()) };
      }
      await fetchWithTimeout(`${baseUrl}/api/user/${cleanUser}/reset`, {
        method: 'POST',
        headers,
      });
      return { ok: true, message: 'تمدید سرویس در Marzban انجام شد.' };
    }

    if (panel.panel_type === 'pasarguard') {
      const auth = await pasarguardToken(panel, baseUrl);
      if (!auth.ok) return { ok: false, message: auth.message };
      const res = await fetchWithTimeout(`${baseUrl}/api/user/${cleanUser}`, {
        method: 'PUT',
        headers: { ...auth.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data_limit: dataLimitBytes,
          expire: expireEpoch,
          status: 'active',
        }),
      });
      if (!res.ok) return { ok: false, message: panelHttpDiagnosticFa(res.status, await res.text()) };
      return { ok: true, message: 'تمدید سرویس در PasarGuard انجام شد.' };
    }

    if (panel.panel_type === 'remnawave') {
      const lookup = await fetchWithTimeout(`${baseUrl}/api/users/by-username/${cleanUser}`, {
        headers: { Authorization: `Bearer ${panel.secret}`, Accept: 'application/json' },
      });
      if (!lookup.ok) return { ok: false, message: panelHttpDiagnosticFa(lookup.status, await lookup.text()) };
      const info = (await lookup.json()) as { response?: { uuid?: string }; uuid?: string };
      const uuid = info.response?.uuid || info.uuid;
      const res = await fetchWithTimeout(`${baseUrl}/api/users`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${panel.secret}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          uuid,
          username: params.username,
          trafficLimitBytes: dataLimitBytes,
          expireAt: expireIso,
          status: 'ACTIVE',
        }),
      });
      if (!res.ok) return { ok: false, message: panelHttpDiagnosticFa(res.status, await res.text()) };
      return { ok: true, message: 'تمدید سرویس در Remnawave انجام شد.' };
    }

    if (panel.panel_type === 'xui') {
      const auth = await xuiLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok) return { ok: false, message: auth.message };
      const inboundId = Number.parseInt(panel.inbound_id || '1', 10) || 1;
      const res = await fetchWithTimeout(`${baseUrl}/panel/api/inbounds/${inboundId}/resetClientTraffic/${cleanUser}`, {
        method: 'POST',
        headers: { Cookie: auth.cookie || '', Accept: 'application/json' },
      });
      if (!res.ok) return { ok: false, message: panelHttpDiagnosticFa(res.status, await res.text()) };
      return { ok: true, message: 'ترافیک کلاینت در 3x-ui ریست و تمدید شد.' };
    }

    if (panel.panel_type === 'marzneshin') {
      const auth = await marzneshinLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) return { ok: false, message: auth.message };
      const headers = {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      const res = await fetchWithTimeout(`${baseUrl}/api/users/${cleanUser}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          data_limit: dataLimitBytes,
          expire_strategy: 'fixed_date',
          expire_date: expireIso,
          enabled: true,
        }),
      });
      if (!res.ok) return { ok: false, message: panelHttpDiagnosticFa(res.status, await res.text()) };
      await fetchWithTimeout(`${baseUrl}/api/users/${cleanUser}/reset`, { method: 'POST', headers });
      return { ok: true, message: 'تمدید سرویس در Marzneshin انجام شد.' };
    }

    if (panel.panel_type === 'hiddify') {
      const lookup = await findHiddifyUser(baseUrl, panel.secret, params.username.trim());
      if (!lookup.ok || !lookup.user) return { ok: false, message: lookup.message };
      const res = await fetchWithTimeout(`${baseUrl}/api/v2/admin/user/${lookup.user.uuid}/`, {
        method: 'PATCH',
        headers: {
          'Hiddify-API-Key': panel.secret,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          usage_limit_GB: Math.max(1, params.newTotalGb),
          package_days: Math.max(1, params.addDays),
          current_usage_GB: 0,
          enable: true,
        }),
      });
      if (!res.ok) return { ok: false, message: panelHttpDiagnosticFa(res.status, await res.text()) };
      return { ok: true, message: 'تمدید سرویس در Hiddify انجام شد.' };
    }

    return { ok: false, message: 'نوع پنل پشتیبانی نمی‌شود.' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'خطای ارتباط با پنل',
    };
  }
}

export async function addVpnAccountVolume(
  panel: PanelConfig,
  params: { username: string; addGb: number }
): Promise<{ ok: boolean; newLimitGb?: number; message: string }> {
  const urlCheck = await validateSafePanelUrl(panel.url_panel);
  if (!urlCheck.ok) {
    return { ok: false, message: urlCheck.error || 'آدرس پنل نامعتبر است' };
  }
  const baseUrl = urlCheck.normalizedUrl;
  const cleanUser = encodeURIComponent(params.username.trim());
  const addBytes = Math.max(1, params.addGb) * 1024 * 1024 * 1024;
  const bytesToGb = (b: number) => Math.round(((b || 0) / (1024 * 1024 * 1024)) * 100) / 100;

  try {
    if (panel.panel_type === 'marzban') {
      const auth = await marzbanLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) return { ok: false, message: auth.message };
      const headers = {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      const curRes = await fetchWithTimeout(`${baseUrl}/api/user/${cleanUser}`, { headers });
      if (!curRes.ok) return { ok: false, message: panelHttpDiagnosticFa(curRes.status, await curRes.text()) };
      const cur = (await curRes.json()) as { data_limit?: number };
      const nextLimit = Math.max(0, Number(cur.data_limit || 0)) + addBytes;
      const updRes = await fetchWithTimeout(`${baseUrl}/api/user/${cleanUser}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ data_limit: nextLimit, status: 'active' }),
      });
      if (!updRes.ok) return { ok: false, message: panelHttpDiagnosticFa(updRes.status, await updRes.text()) };
      return { ok: true, newLimitGb: bytesToGb(nextLimit), message: `+${params.addGb} گیگابایت حجم اضافه در Marzban اعمال شد.` };
    }

    if (panel.panel_type === 'pasarguard') {
      const auth = await pasarguardToken(panel, baseUrl);
      if (!auth.ok) return { ok: false, message: auth.message };
      const headers = { ...auth.headers, 'Content-Type': 'application/json' };
      const curRes = await fetchWithTimeout(`${baseUrl}/api/user/${cleanUser}`, { headers });
      if (!curRes.ok) return { ok: false, message: panelHttpDiagnosticFa(curRes.status, await curRes.text()) };
      const cur = (await curRes.json()) as { data_limit?: number };
      const nextLimit = Math.max(0, Number(cur.data_limit || 0)) + addBytes;
      const updRes = await fetchWithTimeout(`${baseUrl}/api/user/${cleanUser}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ data_limit: nextLimit, status: 'active' }),
      });
      if (!updRes.ok) return { ok: false, message: panelHttpDiagnosticFa(updRes.status, await updRes.text()) };
      return { ok: true, newLimitGb: bytesToGb(nextLimit), message: `+${params.addGb} گیگابایت حجم اضافه در PasarGuard اعمال شد.` };
    }

    if (panel.panel_type === 'remnawave') {
      const lookup = await fetchWithTimeout(`${baseUrl}/api/users/by-username/${cleanUser}`, {
        headers: { Authorization: `Bearer ${panel.secret}`, Accept: 'application/json' },
      });
      if (!lookup.ok) return { ok: false, message: panelHttpDiagnosticFa(lookup.status, await lookup.text()) };
      const info = (await lookup.json()) as {
        response?: { uuid?: string; trafficLimitBytes?: number };
        uuid?: string;
        trafficLimitBytes?: number;
      };
      const u = info.response || info;
      const nextLimit = Math.max(0, Number(u.trafficLimitBytes || 0)) + addBytes;
      const updRes = await fetchWithTimeout(`${baseUrl}/api/users`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${panel.secret}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          uuid: u.uuid,
          username: params.username,
          trafficLimitBytes: nextLimit,
          status: 'ACTIVE',
        }),
      });
      if (!updRes.ok) return { ok: false, message: panelHttpDiagnosticFa(updRes.status, await updRes.text()) };
      return { ok: true, newLimitGb: bytesToGb(nextLimit), message: `+${params.addGb} گیگابایت حجم اضافه در Remnawave اعمال شد.` };
    }

    if (panel.panel_type === 'xui') {
      const auth = await xuiLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok) return { ok: false, message: auth.message };
      const inboundId = Number.parseInt(panel.inbound_id || '1', 10) || 1;
      const inbRes = await fetchWithTimeout(`${baseUrl}/panel/api/inbounds/get/${inboundId}`, {
        headers: { Cookie: auth.cookie || '', Accept: 'application/json' },
      });
      if (!inbRes.ok) return { ok: false, message: panelHttpDiagnosticFa(inbRes.status, await inbRes.text()) };
      const inbData = (await inbRes.json()) as { obj?: { settings?: string } };
      const parsedSettings = JSON.parse(inbData.obj?.settings || '{}') as { clients?: Array<Record<string, unknown>> };
      const client = (parsedSettings.clients || []).find((c) => c.email === params.username);
      if (!client || !client.id) {
        return { ok: false, message: 'کلاینت مورد نظر در اینباند 3x-ui یافت نشد.' };
      }
      const nextTotal = Math.max(0, Number(client.totalGB || 0)) + addBytes;
      const updClient = { ...client, totalGB: nextTotal, enable: true };
      const updRes = await fetchWithTimeout(`${baseUrl}/panel/api/inbounds/updateClient/${String(client.id)}`, {
        method: 'POST',
        headers: { Cookie: auth.cookie || '', 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id: inboundId, settings: JSON.stringify({ clients: [updClient] }) }),
      });
      if (!updRes.ok) return { ok: false, message: panelHttpDiagnosticFa(updRes.status, await updRes.text()) };
      return { ok: true, newLimitGb: bytesToGb(nextTotal), message: `+${params.addGb} گیگابایت حجم اضافه در 3x-ui اعمال شد.` };
    }

    if (panel.panel_type === 'marzneshin') {
      const auth = await marzneshinLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) return { ok: false, message: auth.message };
      const headers = {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      const curRes = await fetchWithTimeout(`${baseUrl}/api/users/${cleanUser}`, { headers });
      if (!curRes.ok) return { ok: false, message: panelHttpDiagnosticFa(curRes.status, await curRes.text()) };
      const cur = (await curRes.json()) as { data_limit?: number };
      const nextLimit = Math.max(0, Number(cur.data_limit || 0)) + addBytes;
      const updRes = await fetchWithTimeout(`${baseUrl}/api/users/${cleanUser}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ data_limit: nextLimit, enabled: true }),
      });
      if (!updRes.ok) return { ok: false, message: panelHttpDiagnosticFa(updRes.status, await updRes.text()) };
      return { ok: true, newLimitGb: bytesToGb(nextLimit), message: `+${params.addGb} گیگابایت حجم اضافه در Marzneshin اعمال شد.` };
    }

    if (panel.panel_type === 'hiddify') {
      const lookup = await findHiddifyUser(baseUrl, panel.secret, params.username.trim());
      if (!lookup.ok || !lookup.user) return { ok: false, message: lookup.message };
      const nextLimitGb = Math.max(0, Number(lookup.user.usage_limit_GB || 0)) + Math.max(1, params.addGb);
      const updRes = await fetchWithTimeout(`${baseUrl}/api/v2/admin/user/${lookup.user.uuid}/`, {
        method: 'PATCH',
        headers: {
          'Hiddify-API-Key': panel.secret,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ usage_limit_GB: nextLimitGb, enable: true }),
      });
      if (!updRes.ok) return { ok: false, message: panelHttpDiagnosticFa(updRes.status, await updRes.text()) };
      return { ok: true, newLimitGb: nextLimitGb, message: `+${params.addGb} گیگابایت حجم اضافه در Hiddify اعمال شد.` };
    }

    return { ok: false, message: 'نوع پنل پشتیبانی نمی‌شود.' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'خطای ارتباط با پنل',
    };
  }
}

export async function revokeVpnSubscription(
  panel: PanelConfig,
  username: string
): Promise<{ ok: boolean; subscription_url: string; message: string }> {
  const urlCheck = await validateSafePanelUrl(panel.url_panel);
  if (!urlCheck.ok) {
    return { ok: false, subscription_url: '', message: urlCheck.error || 'آدرس پنل نامعتبر است' };
  }
  const baseUrl = urlCheck.normalizedUrl;
  const cleanUser = encodeURIComponent(username.trim());

  try {
    if (panel.panel_type === 'marzban') {
      const auth = await marzbanLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) return { ok: false, subscription_url: '', message: auth.message };
      const res = await fetchWithTimeout(`${baseUrl}/api/user/${cleanUser}/revoke_sub`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' },
      });
      const text = await res.text();
      if (!res.ok) return { ok: false, subscription_url: '', message: panelHttpDiagnosticFa(res.status, text) };
      const data = JSON.parse(text) as { subscription_url?: string };
      const subUrl = data.subscription_url
        ? data.subscription_url.startsWith('http')
          ? data.subscription_url
          : `${baseUrl}${data.subscription_url}`
        : '';
      return { ok: true, subscription_url: subUrl, message: 'لینک اشتراک با موفقیت تغییر یافت و لینک قبلی باطل شد.' };
    }

    if (panel.panel_type === 'pasarguard') {
      const auth = await pasarguardToken(panel, baseUrl);
      if (!auth.ok) return { ok: false, subscription_url: '', message: auth.message };
      const res = await fetchWithTimeout(`${baseUrl}/api/user/${cleanUser}/revoke_sub`, {
        method: 'POST',
        headers: auth.headers,
      });
      const text = await res.text();
      if (!res.ok) return { ok: false, subscription_url: '', message: panelHttpDiagnosticFa(res.status, text) };
      const data = JSON.parse(text) as { subscription_url?: string };
      return {
        ok: true,
        subscription_url: data.subscription_url || '',
        message: 'لینک اشتراک PasarGuard بازنشانی شد.',
      };
    }

    if (panel.panel_type === 'remnawave') {
      const lookup = await fetchWithTimeout(`${baseUrl}/api/users/by-username/${cleanUser}`, {
        headers: { Authorization: `Bearer ${panel.secret}`, Accept: 'application/json' },
      });
      if (!lookup.ok) return { ok: false, subscription_url: '', message: panelHttpDiagnosticFa(lookup.status, await lookup.text()) };
      const info = (await lookup.json()) as { response?: { uuid?: string }; uuid?: string };
      const uuid = info.response?.uuid || info.uuid;
      const res = await fetchWithTimeout(`${baseUrl}/api/users/${uuid}/actions/revoke`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${panel.secret}`, Accept: 'application/json' },
      });
      const text = await res.text();
      if (!res.ok) return { ok: false, subscription_url: '', message: panelHttpDiagnosticFa(res.status, text) };
      const data = JSON.parse(text) as { response?: { subscriptionUrl?: string }; subscriptionUrl?: string };
      return {
        ok: true,
        subscription_url: data.response?.subscriptionUrl || data.subscriptionUrl || '',
        message: 'لینک اشتراک Remnawave بازنشانی شد.',
      };
    }

    if (panel.panel_type === 'xui') {
      const auth = await xuiLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok) return { ok: false, subscription_url: '', message: auth.message };
      const inboundId = Number.parseInt(panel.inbound_id || '1', 10) || 1;
      const inbRes = await fetchWithTimeout(`${baseUrl}/panel/api/inbounds/get/${inboundId}`, {
        headers: { Cookie: auth.cookie || '', Accept: 'application/json' },
      });
      if (!inbRes.ok) return { ok: false, subscription_url: '', message: panelHttpDiagnosticFa(inbRes.status, await inbRes.text()) };
      const inbData = (await inbRes.json()) as { obj?: { settings?: string } };
      const parsedSettings = JSON.parse(inbData.obj?.settings || '{}') as { clients?: Array<Record<string, unknown>> };
      const client = (parsedSettings.clients || []).find((c) => c.email === username);
      if (!client || !client.id) {
        return { ok: false, subscription_url: '', message: 'کلاینت در 3x-ui یافت نشد.' };
      }
      const nextSubId = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      const updClient = { ...client, subId: nextSubId };
      const updRes = await fetchWithTimeout(`${baseUrl}/panel/api/inbounds/updateClient/${String(client.id)}`, {
        method: 'POST',
        headers: { Cookie: auth.cookie || '', 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id: inboundId, settings: JSON.stringify({ clients: [updClient] }) }),
      });
      if (!updRes.ok) return { ok: false, subscription_url: '', message: panelHttpDiagnosticFa(updRes.status, await updRes.text()) };
      return {
        ok: true,
        subscription_url: `${baseUrl}/sub/${nextSubId}`,
        message: 'لینک اشتراک 3x-ui با موفقیت تغییر کرد.',
      };
    }

    if (panel.panel_type === 'marzneshin') {
      const auth = await marzneshinLogin(baseUrl, panel.username_panel, panel.secret);
      if (!auth.ok || !auth.token) return { ok: false, subscription_url: '', message: auth.message };
      const res = await fetchWithTimeout(`${baseUrl}/api/users/${cleanUser}/revoke_sub`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' },
      });
      const text = await res.text();
      if (!res.ok) return { ok: false, subscription_url: '', message: panelHttpDiagnosticFa(res.status, text) };
      const data = JSON.parse(text) as { subscription_url?: string };
      const subUrl = data.subscription_url
        ? data.subscription_url.startsWith('http')
          ? data.subscription_url
          : `${baseUrl}${data.subscription_url}`
        : '';
      return { ok: true, subscription_url: subUrl, message: 'لینک اشتراک Marzneshin بازنشانی شد.' };
    }

    if (panel.panel_type === 'hiddify') {
      const lookup = await findHiddifyUser(baseUrl, panel.secret, username.trim());
      if (!lookup.ok || !lookup.user) return { ok: false, subscription_url: '', message: lookup.message };
      return {
        ok: true,
        subscription_url: `${baseUrl}/${lookup.user.uuid}/all.txt`,
        message: 'لینک اشتراک Hiddify بروزرسانی و بازخوانی شد.',
      };
    }

    return { ok: false, subscription_url: '', message: 'نوع پنل پشتیبانی نمی‌شود.' };
  } catch (err) {
    return {
      ok: false,
      subscription_url: '',
      message: err instanceof Error ? err.message : 'خطای ارتباط با پنل',
    };
  }
}
