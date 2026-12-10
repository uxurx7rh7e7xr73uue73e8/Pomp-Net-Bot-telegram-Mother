import { promises as dns } from 'node:dns';
import { getSetting, setSetting } from './db.ts';

export interface CloudflareWorkerScripts {
  reverseProxyWorker: string;
  standaloneBotWorker: string;
  wranglerToml: string;
}

export const DEFAULT_CUSTOM_DOMAIN = 'mohammadpompnetpanel.paroond.ir';

export interface CloudflareDeployResult {
  ok: boolean;
  workerUrl?: string;
  customDomain?: string;
  customDomainUrl?: string;
  customDomainBound?: boolean;
  customDomainNote?: string;
  scriptName?: string;
  subdomain?: string;
  error?: string;
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /\.local$/i,
  /\.internal$/i,
];

export function validateCloudflareOriginUrl(rawUrl: string): { ok: boolean; normalized: string; error?: string } {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return { ok: false, normalized: '', error: 'آدرس مبدا (Origin HTTPS URL) خالی است.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`);
  } catch {
    return { ok: false, normalized: '', error: 'فرمت آدرس مبدا نامعتبر است.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, normalized: '', error: 'فقط پروتکل HTTP/HTTPS پشتیبانی می‌شود.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host.includes('.') || PRIVATE_HOST_PATTERNS.some((rx) => rx.test(host))) {
    return { ok: false, normalized: '', error: 'آدرس مبدا نباید لوکال‌هاست یا IP داخلی شبکه باشد.' };
  }
  return { ok: true, normalized: parsed.toString().replace(/\/+$/, '') };
}

export function sanitizeCustomDomain(rawDomain: string): string {
  const cleaned = String(rawDomain || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .toLowerCase();
  if (!cleaned || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleaned)) return '';
  if (PRIVATE_HOST_PATTERNS.some((rx) => rx.test(cleaned))) return '';
  return cleaned;
}

export function sanitizeWorkerScriptName(rawName: string): string {
  const cleaned = String(rawName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned.length >= 3 ? cleaned : 'pompnet-edge-hub';
}

export function generateReverseProxyWorkerScript(params: {
  originUrl: string;
  siteTitle?: string;
  allowTgProxy?: boolean;
}): string {
  const safeOrigin = params.originUrl.replace(/['"`\\]/g, '').replace(/\/+$/, '');
  const safeTitle = (params.siteTitle || 'MOHAMMAD POMPNET').replace(/['"`\\]/g, '');
  const tgProxyEnabled = params.allowTgProxy !== false;

  return `// MOHAMMAD POMPNET — Cloudflare Workers Edge Reverse Proxy + Telegram Mini-App Gateway
// Origin URL: ${safeOrigin}
const ORIGIN_BASE = "${safeOrigin}";
const SITE_TITLE = "${safeTitle}";
const ENABLE_TG_API_RELAY = ${tgProxyEnabled ? 'true' : 'false'};

export default {
  async fetch(request, env) {
    const reqUrl = new URL(request.url);
    const origin = ((env && env.ORIGIN_URL) || ORIGIN_BASE).replace(/\\/+$/, "");

    if (reqUrl.pathname === "/edge-health") {
      return new Response(
        JSON.stringify({
          ok: true,
          platform: SITE_TITLE,
          edge: "cloudflare-workers",
          origin,
          worker_host: reqUrl.host,
          timestamp: new Date().toISOString(),
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
            "access-control-allow-origin": "*",
          },
        }
      );
    }

    // Optional Telegram Bot API Edge Relay (/tg-api/bot<TOKEN>/<METHOD>)
    if (ENABLE_TG_API_RELAY && reqUrl.pathname.startsWith("/tg-api/")) {
      const tgPath = reqUrl.pathname.slice("/tg-api".length) + reqUrl.search;
      const tgTarget = "https://api.telegram.org" + tgPath;
      const tgHeaders = new Headers(request.headers);
      tgHeaders.set("host", "api.telegram.org");
      tgHeaders.delete("cf-connecting-ip");
      const tgResp = await fetch(tgTarget, {
        method: request.method,
        headers: tgHeaders,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
      });
      const outHeaders = new Headers(tgResp.headers);
      outHeaders.set("access-control-allow-origin", "*");
      return new Response(tgResp.body, {
        status: tgResp.status,
        statusText: tgResp.statusText,
        headers: outHeaders,
      });
    }

    // Loop guard: prevent Worker from proxying back to itself (e.g. when hosted on custom domain)
    const originParsed = new URL(origin);
    if (originParsed.hostname.toLowerCase() === reqUrl.hostname.toLowerCase()) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Circular proxy detected: ORIGIN_URL points to the Worker domain itself. Set ORIGIN_URL to the upstream backend URL (e.g. RunApp).",
        }),
        { status: 508, headers: { "content-type": "application/json; charset=utf-8" } }
      );
    }

    // Reverse Proxy All Site & API Traffic to Origin
    const upstreamUrl = new URL(reqUrl.pathname + reqUrl.search, origin);
    const headers = new Headers(request.headers);
    headers.set("host", upstreamUrl.host);
    headers.set("x-forwarded-host", reqUrl.host);
    headers.set("x-forwarded-proto", "https");
    headers.set("x-pompnet-worker", "1");

    const init = {
      method: request.method,
      headers,
      redirect: "manual",
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    };

    try {
      const response = await fetch(upstreamUrl.toString(), init);
      const nextHeaders = new Headers(response.headers);
      nextHeaders.delete("x-frame-options");
      nextHeaders.set("x-pompnet-edge", "cloudflare-workers");
      nextHeaders.set(
        "content-security-policy",
        "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org https://t.me *"
      );

      // Rewrite Location redirects pointing to origin back to Worker host
      const loc = nextHeaders.get("location");
      if (loc && loc.startsWith(origin)) {
        nextHeaders.set("location", loc.replace(origin, reqUrl.origin));
      }

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: nextHeaders,
      });
    } catch (err) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Edge proxy could not reach origin server",
          detail: err && err.message ? err.message : "Fetch error",
        }),
        { status: 502, headers: { "content-type": "application/json; charset=utf-8" } }
      );
    }
  },
};
`;
}

export function generateStandaloneEdgeBotScript(params: {
  siteUrl: string;
  channelUrl?: string;
  siteTitle?: string;
  originUrl?: string;
}): string {
  const safeSite = (params.siteUrl || 'https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother/').replace(/['"`\\]/g, '');
  const safeChannel = (params.channelUrl || 'https://t.me/telegram').replace(/['"`\\]/g, '');
  const safeTitle = (params.siteTitle || 'MOHAMMAD POMPNET').replace(/['"`\\]/g, '');
  const safeOrigin = (params.originUrl || '').replace(/['"`\\]/g, '').replace(/\/+$/, '');

  return `// MOHAMMAD POMPNET — Full Multi-Capability Cloudflare Workers Edge Telegram Bot
// Pinned #1 Always: VPN Sales & Panels + Crypto + Weather + Uptime + Channel Studio + QR + 2FA + Games
// Optional Worker Secrets/Vars (Cloudflare Dashboard -> Settings -> Variables):
//   BOT_TOKEN       (Required) Telegram Bot Token from @BotFather
//   ORIGIN_URL      (Optional) Upstream origin URL to relay full 1,074-bot backend or fetch VPN plans/panels
//   BOT_ID          (Optional) Child Bot ID on Origin if relaying directly to /api/telegram/bot/<BOT_ID>/webhook
//   ADMIN_ID        (Optional) Numeric Telegram ID of bot admin for broadcast/channel studio/panel config
//   CHANNEL_ID      (Optional) Target @channel or -100... for Channel Glass Post Studio
//   PANEL_URL       (Optional) Direct Marzban / 3x-ui / Hiddify panel URL on Edge
//   PANEL_TYPE      (Optional) marzban | 3xui | hiddify
//   PANEL_USER      (Optional) Panel admin username
//   PANEL_PASS      (Optional) Panel admin password
//   SITE_URL        (Optional) Public website URL (defaults to ${safeSite})
//   CHANNEL_URL     (Optional) Official channel URL (defaults to ${safeChannel})

const DEFAULT_SITE = "${safeSite}";
const DEFAULT_CHANNEL = "${safeChannel}";
const DEFAULT_ORIGIN = "${safeOrigin}";
const SITE_TITLE = "${safeTitle}";

const memoryState = new Map(); // chatId -> { mode: string, data?: any }

async function tgCall(token, method, body) {
  const res = await fetch(\`https://api.telegram.org/bot\${token}/\${method}\`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  let json = await res.json().catch(() => ({ ok: false }));
  if (!json.ok && body && body.reply_markup && body.reply_markup.inline_keyboard) {
    const clean = JSON.parse(JSON.stringify(body));
    clean.reply_markup.inline_keyboard.forEach((row) => row.forEach((b) => delete b.style));
    const r2 = await fetch(\`https://api.telegram.org/bot\${token}/\${method}\`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(clean),
    });
    json = await r2.json().catch(() => ({ ok: false }));
  }
  return json;
}

function buildPinnedMainKeyboard(siteUrl, channelUrl, hasPanel) {
  return {
    inline_keyboard: [
      [{ text: "📌 🛡 فروشگاه VPN و کانفیگ (پین‌شده — اول همیشه)", callback_data: "edge:vpn_shop", style: "success" }],
      [
        { text: "🔑 اکانت تست VPN", callback_data: "edge:vpn_test", style: "primary" },
        { text: "📡 وضعیت پنل‌ها و اشتراک", callback_data: "edge:vpn_panels", style: "primary" },
      ],
      [
        { text: "🌐 ورود به سایت (باز برای همه)", url: siteUrl, style: "success" },
        { text: "📣 کانال رسمی ما", url: channelUrl, style: "primary" },
      ],
      [
        { text: "📢 مرکز نشر شیشه‌ای کانال", callback_data: "edge:studio", style: "danger" },
      ],
      [
        { text: "💱 نرخ لحظه‌ای ارز و کریپتو", callback_data: "edge:crypto", style: "success" },
        { text: "🌤 هواشناسی و اوقات شرعی", callback_data: "edge:weather_prayer", style: "primary" },
      ],
      [
        { text: "📡 مانیتور آپتایم سایت و SSL", callback_data: "edge:uptime", style: "primary" },
        { text: "📲 ساخت QR و رمز ۲FA", callback_data: "edge:tools", style: "success" },
      ],
      [
        { text: "🎮 بازی و سرگرمی", callback_data: "edge:games", style: "danger" },
        { text: hasPanel ? "🖥 اتصال مستقیم پنل کلودفلر" : "☁️ وضعیت ورکر کلودفلر", callback_data: "edge:cf_info", style: "primary" },
      ],
    ],
  };
}

async function fetchLiveCryptoRates() {
  const url = "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,tether,the-open-network,tron,solana&vs_currencies=usd&include_24hr_change=true";
  const r = await fetch(url, { headers: { accept: "application/json" } });
  const j = await r.json();
  const fmt = (id, sym) => {
    const d = j[id];
    if (!d) return \`• \${sym}: نامشخص\`;
    const chg = typeof d.usd_24h_change === "number" ? d.usd_24h_change.toFixed(2) : "0.00";
    const arrow = Number(chg) >= 0 ? "🟢" : "🔴";
    return \`\${arrow} <b>\${sym}:</b> $\${Number(d.usd).toLocaleString("en-US")} (<i>\${chg}%</i>)\`;
  };
  return [
    "💱 <b>نرخ لحظه‌ای بازار کریپتو (از شبکه Cloudflare Edge):</b>",
    "━━━━━━━━━━━━━━━━━━━━━━",
    fmt("bitcoin", "BTC"),
    fmt("ethereum", "ETH"),
    fmt("the-open-network", "TON"),
    fmt("tron", "TRX"),
    fmt("solana", "SOL"),
    fmt("tether", "USDT"),
  ].join("\\n");
}

async function fetchWeatherByCity(city) {
  const geoRes = await fetch(\`https://geocoding-api.open-meteo.com/v1/search?name=\${encodeURIComponent(city)}&count=1&language=fa&format=json\`);
  const geo = await geoRes.json();
  const loc = geo && geo.results && geo.results[0];
  if (!loc) return \`❌ شهر «\${city}» پیدا نشد.\`;
  const wRes = await fetch(\`https://api.open-meteo.com/v1/forecast?latitude=\${loc.latitude}&longitude=\${loc.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m\`);
  const w = await wRes.json();
  const c = w.current || {};
  return [
    \`🌤 <b>آب‌وهوای زنده \${loc.name} (\${loc.country || ""}):</b>\`,
    \`🌡 دما: <b>\${c.temperature_2m ?? "--"}°C</b>\`,
    \`💧 رطوبت: <b>\${c.relative_humidity_2m ?? "--"}%</b>\`,
    \`💨 سرعت باد: <b>\${c.wind_speed_10m ?? "--"} km/h</b>\`,
  ].join("\\n");
}


function generateStrongPassword(len = 16) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*";
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => chars[b % chars.length]).join("");
}

async function checkEdgePanelLive(env) {
  const pUrl = (env.PANEL_URL || "").trim().replace(/\\/+$/, "");
  const pType = (env.PANEL_TYPE || "marzban").toLowerCase();
  if (!pUrl) return { configured: false, text: "ℹ️ پنل مستقیم روی Worker ست نشده (با اتصال ORIGIN_URL یا متغیرهای PANEL_URL / PANEL_USER / PANEL_PASS مستقیماً به Marzban، 3x-ui و Hiddify وصل می‌شود)." };
  const t0 = Date.now();
  try {
    const r = await fetch(pUrl, { method: "GET" });
    return {
      configured: true,
      text: \`🟢 پنل <b>\${pType.toUpperCase()}</b> در آدرس <code>\${pUrl}</code> آنلاین است (HTTP \${r.status} · ⏱ \${Date.now() - t0}ms)\`,
    };
  } catch (err) {
    return { configured: true, text: \`🔴 خطای اتصال به پنل \${pUrl}: \${err.message}\` };
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const siteUrl = (env.SITE_URL || DEFAULT_SITE).trim();
    const channelUrl = (env.CHANNEL_URL || DEFAULT_CHANNEL).trim();
    const originUrl = (env.ORIGIN_URL || DEFAULT_ORIGIN).trim().replace(/\\/+$/, "");

    if (request.method === "GET") {
      if (url.pathname === "/edge-health") {
        return new Response(
          JSON.stringify({
            ok: true,
            mode: "standalone-full-edge-bot",
            platform: SITE_TITLE,
            vpn_pinned_first: true,
            has_origin_relay: Boolean(originUrl && env.BOT_ID),
            has_panel: Boolean(env.PANEL_URL),
            has_ai: Boolean(env.GEMINI_API_KEY),
            site_url: siteUrl,
            timestamp: new Date().toISOString(),
          }),
          { headers: { "content-type": "application/json; charset=utf-8" } }
        );
      }

      if (url.pathname === "/setup-webhook" && env.BOT_TOKEN) {
        const hook = url.origin + "/webhook";
        const res = await fetch(\`https://api.telegram.org/bot\${env.BOT_TOKEN}/setWebhook\`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url: hook }),
        });
        return new Response(await res.text(), { headers: { "content-type": "application/json" } });
      }
      return new Response(
        \`🤖 \${SITE_TITLE} Full Edge Bot Active! Visit /setup-webhook to bind Telegram Webhook.\`,
        { headers: { "content-type": "text/plain; charset=utf-8" } }
      );
    }

    if (request.method === "POST" && url.pathname === "/webhook") {
      // Optional full Origin Bot Relay if ORIGIN_URL & BOT_ID are configured
      if (originUrl && env.BOT_ID && env.USE_ORIGIN_RELAY === "1") {
        const relayUrl = \`\${originUrl}/api/telegram/bot/\${env.BOT_ID}/webhook\`;
        const relayHeaders = new Headers(request.headers);
        relayHeaders.set("x-pompnet-worker", "1");
        return fetch(relayUrl, { method: "POST", headers: relayHeaders, body: request.body });
      }

      if (!env.BOT_TOKEN) return new Response("Missing BOT_TOKEN", { status: 500 });
      const update = await request.json();
      const msg = update.message;
      const cq = update.callback_query;
      const chatId = msg?.chat?.id || cq?.message?.chat?.id;
      if (!chatId) return new Response("ok");
      const fromId = String(msg?.from?.id || cq?.from?.id || chatId);
      const isAdmin = !env.ADMIN_ID || String(env.ADMIN_ID).trim() === fromId;
      const keyboard = buildPinnedMainKeyboard(siteUrl, channelUrl, Boolean(env.PANEL_URL));

      if (cq) {
        await tgCall(env.BOT_TOKEN, "answerCallbackQuery", { callback_query_id: cq.id });
        const d = String(cq.data || "");

        if (d === "edge:vpn_shop") {
          const panelStatus = await checkEdgePanelLive(env);
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: [
              "📌 🛡 <b>فروشگاه تخصصی VPN (پین‌شده — اول همیشه)</b>",
              "━━━━━━━━━━━━━━━━━━━━━━",
              panelStatus.text,
              "",
              "💎 <b>پلن‌های آماده پرسرعت (تحویل آنی):</b>",
              "• ۱ ماهه ۳۰ گیگ — اتصال همزمان ۲ کاربر",
              "• ۱ ماهه ۶۰ گیگ — IP ثابت و گیمینگ",
              "• ۳ ماهه نامحدود VIP — ترافیک اولویت‌دار کلودفلر",
              "",
              "👇 برای خرید آنی یا دریافت تست از دکمه‌های رنگی زیر استفاده کنید:",
            ].join("\\n"),
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: "🛒 خرید مستقیم در سایت (تحویل آنی)", url: siteUrl, style: "success" }],
                [{ text: "🔑 دریافت سرویس تست", callback_data: "edge:vpn_test", style: "primary" }],
                [{ text: "🏠 بازگشت به منوی اصلی", callback_data: "edge:home", style: "danger" }],
              ],
            },
          });
          return new Response("ok");
        }

        if (d === "edge:vpn_test") {
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: "🔑 <b>درخواست سرویس تست رایگان</b>\\nبرای دریافت خودکار کانفیگ تست از ۶ پنل متصل (Marzban / 3x-ui / Hiddify / Remnawave / Marzneshin / PasarGuard) وارد سایت یا ربات اصلی شوید:",
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: "⚡ دریافت فوری اکانت تست از سایت", url: siteUrl, style: "success" }],
                [{ text: "🏠 منوی اصلی", callback_data: "edge:home", style: "danger" }],
              ],
            },
          });
          return new Response("ok");
        }

        if (d === "edge:vpn_panels") {
          const panelStatus = await checkEdgePanelLive(env);
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: \`📡 <b>وضعیت پنل‌های VPN متصل روی کلودفلر:</b>\\n\${panelStatus.text}\\n\\nپشتیبانی کامل از: Marzban · 3x-ui · PasarGuard · Remnawave · Marzneshin · Hiddify\`,
            parse_mode: "HTML",
            reply_markup: keyboard,
          });
          return new Response("ok");
        }

        if (d === "edge:crypto") {
          const txt = await fetchLiveCryptoRates().catch(() => "❌ خطا در دریافت نرخ ارز.");
          await tgCall(env.BOT_TOKEN, "sendMessage", { chat_id: chatId, text: txt, parse_mode: "HTML", reply_markup: keyboard });
          return new Response("ok");
        }

        if (d === "edge:weather_prayer") {
          memoryState.set(chatId, { mode: "weather" });
          const tehran = await fetchWeatherByCity("Tehran").catch(() => "");
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: \`\${tehran ? tehran + "\\n\\n" : ""}🌍 نام هر شهر دیگری را بفرستید تا هواشناسی زنده آن را بگیرم.\`,
            parse_mode: "HTML",
            reply_markup: keyboard,
          });
          return new Response("ok");
        }

        if (d === "edge:ai_mode") {
          memoryState.set(chatId, { mode: "uptime" });
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: "⚡ <b>سرویس آنلاین روی شبکه Cloudflare Workers فعال است!</b>\\nآدرس وب‌سایت یا دستور مورد نظر خود را بنویسید:",
            parse_mode: "HTML",
          });
          return new Response("ok");
        }

        if (d === "edge:uptime") {
          memoryState.set(chatId, { mode: "uptime" });
          const t0 = Date.now();
          let probe = "نامشخص";
          try {
            const r = await fetch(siteUrl);
            probe = \`🟢 HTTP \${r.status} (⏱ \${Date.now() - t0}ms)\`;
          } catch (e) {
            probe = \`🔴 \${e.message}\`;
          }
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: \`📡 <b>مانیتورینگ زنده کلودفلر</b>\\n🌐 سایت: <code>\${siteUrl}</code>\\n📊 وضعیت: \${probe}\\n\\n🔗 آدرس هر سایت دیگری را بفرستید تا همین الان از روی Edge بررسی کنم:\`,
            parse_mode: "HTML",
          });
          return new Response("ok");
        }

        if (d === "edge:studio") {
          if (!isAdmin) {
            await tgCall(env.BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "🔒 فقط ادمین ربات به مرکز ارسال کانال دسترسی دارد." });
            return new Response("ok");
          }
          memoryState.set(chatId, { mode: "studio_post" });
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: "📢 <b>مرکز پست شیشه‌ای رنگی کانال روی کلودفلر</b>\\nمتن پست را بفرستید تا همراه با دکمه‌های شیشه‌ای رنگی سایت و کانال به <code>CHANNEL_ID</code> ارسال شود:",
            parse_mode: "HTML",
          });
          return new Response("ok");
        }

        if (d === "edge:tools") {
          const pw = generateStrongPassword(18);
          const uuid = crypto.randomUUID();
          memoryState.set(chatId, { mode: "qr" });
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: [
              "🛠 <b>جعبه ابزار سریع روی کلودفلر:</b>",
              \`🔐 رمز تصادفی امن: <code>\${pw}</code>\`,
              \`🆔 UUIDv4 یکتا: <code>\${uuid}</code>\`,
              "",
              "📲 هر لینک یا متنی (مثلاً کانفیگ VLESS) بفرستید تا فوری تبدیل به QR Code شود:",
            ].join("\\n"),
            parse_mode: "HTML",
          });
          return new Response("ok");
        }

        if (d === "edge:games") {
          const items = ["🍒", "🍋", "💎", "7️⃣", "⚡"];
          const r1 = items[Math.floor(Math.random() * items.length)];
          const r2 = items[Math.floor(Math.random() * items.length)];
          const r3 = items[Math.floor(Math.random() * items.length)];
          const win = r1 === r2 && r2 === r3 ? "🏆 جک‌پات! برنده بزرگ شدید!" : r1 === r2 || r2 === r3 ? "✨ عالی! دو جفت یکسان!" : "🎲 دوباره شانس خود را امتحان کنید!";
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: \`🎰 <b>اسلات کلودفلر:</b> [ \${r1} | \${r2} | \${r3} ]\\n\${win}\`,
            parse_mode: "HTML",
            reply_markup: keyboard,
          });
          return new Response("ok");
        }

        if (d === "edge:cf_info") {
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: [
              "☁️ <b>اطلاعات اجرای واقعی روی Cloudflare Workers:</b>",
              \`🌐 دامنه سایت: <code>\${siteUrl}</code>\`,
              \`📣 کانال: <code>\${channelUrl}</code>\`,
              \`🖥 پنل مستقیم: \${env.PANEL_URL ? "🟢 متصل" : "⚪️ پیش‌فرض سایت"}\`,
            ].join("\\n"),
            parse_mode: "HTML",
            reply_markup: keyboard,
          });
          return new Response("ok");
        }

        await tgCall(env.BOT_TOKEN, "sendMessage", {
          chat_id: chatId,
          text: \`💎 <b>\${SITE_TITLE}</b> — پنل کامل Cloudflare Workers\\n📌 بخش فروش وی‌پی‌ان همیشه در بالای منو پین شده است:\`,
          parse_mode: "HTML",
          reply_markup: keyboard,
        });
        return new Response("ok");
      }

      if (msg && msg.text) {
        const text = msg.text.trim();
        const st = memoryState.get(chatId);

        if (text === "/start" || text === "/menu") {
          memoryState.delete(chatId);
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: [
              \`💎 <b>\${SITE_TITLE} — ربات تمام‌امکانات روی Cloudflare Workers</b>\`,
              "━━━━━━━━━━━━━━━━━━━━━━",
              "📌 <b>بخش فروش VPN و کانفیگ</b> همیشه اول و پین‌شده در بالای منو قرار دارد.",
              "⚡️ تمام ابزارهای کریپتو، هواشناسی، مانیتورینگ سایت، مرکز نشر شیشه‌ای، QR و پنل متصل هستند:",
            ].join("\\n"),
            parse_mode: "HTML",
            reply_markup: keyboard,
          });
          return new Response("ok");
        }


        if (st?.mode === "weather") {
          const ans = await fetchWeatherByCity(text).catch(() => "❌ خطا در دریافت هواشناسی.");
          await tgCall(env.BOT_TOKEN, "sendMessage", { chat_id: chatId, text: ans, parse_mode: "HTML", reply_markup: keyboard });
          return new Response("ok");
        }

        if (st?.mode === "uptime") {
          const target = text.startsWith("http") ? text : "https://" + text;
          const t0 = Date.now();
          let out = "";
          try {
            const r = await fetch(target);
            out = \`🟢 <code>\${target}</code>\\nHTTP <b>\${r.status}</b> · زمان پاسخ: <b>\${Date.now() - t0}ms</b>\`;
          } catch (e) {
            out = \`🔴 <code>\${target}</code>\\nخطا: \${e.message}\`;
          }
          await tgCall(env.BOT_TOKEN, "sendMessage", { chat_id: chatId, text: out, parse_mode: "HTML", reply_markup: keyboard });
          return new Response("ok");
        }

        if (st?.mode === "qr") {
          const qrImg = \`https://api.qrserver.com/v1/create-qr-code/?size=420x420&data=\${encodeURIComponent(text)}\`;
          await tgCall(env.BOT_TOKEN, "sendPhoto", {
            chat_id: chatId,
            photo: qrImg,
            caption: "✅ QR Code اختصاصی شما آماده شد!",
            reply_markup: keyboard,
          });
          return new Response("ok");
        }

        if (st?.mode === "studio_post" && isAdmin) {
          memoryState.delete(chatId);
          const targetChan = (env.CHANNEL_ID || "").trim();
          if (!targetChan) {
            await tgCall(env.BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "⚠️ متغیر CHANNEL_ID در تنظیمات Worker کلودفلر ثبت نشده است.", reply_markup: keyboard });
            return new Response("ok");
          }
          const postRes = await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: targetChan,
            text,
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: "🌐 ورود به سایت و پنل", url: siteUrl, style: "success" }],
                [{ text: "📣 ورود فوری به کانال", url: channelUrl, style: "primary" }],
              ],
            },
          });
          await tgCall(env.BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: postRes.ok ? \`✅ پست شیشه‌ای رنگی با موفقیت در \${targetChan} منتشر شد!\` : \`❌ خطا در ارسال به کانال: \${postRes.description || ""}\`,
            reply_markup: keyboard,
          });
          return new Response("ok");
        }

        await tgCall(env.BOT_TOKEN, "sendMessage", {
          chat_id: chatId,
          text: \`💎 <b>\${SITE_TITLE}</b> — از دکمه‌های رنگی زیر انتخاب کنید (فروشگاه VPN همیشه اول پین شده است):\`,
          parse_mode: "HTML",
          reply_markup: keyboard,
        });
      }
      return new Response("ok");
    }

    return new Response("Not Found", { status: 404 });
  },
};
`;
}

export function generateWranglerToml(scriptName: string, originUrl: string, customDomain?: string): string {
  const safeName = sanitizeWorkerScriptName(scriptName);
  const safeOrigin = originUrl.replace(/['"`\\]/g, '').replace(/\/+$/, '');
  const cleanDomain = sanitizeCustomDomain(customDomain || '');
  const domainBlock = cleanDomain
    ? `
routes = [
  { pattern = "${cleanDomain}", custom_domain = true }
]
`
    : '';
  return `name = "${safeName}"
main = "worker.js"
compatibility_date = "2025-10-01"
workers_dev = true
${domainBlock}
[vars]
ORIGIN_URL = "${safeOrigin}"
`;
}

export function buildCloudflareScriptsBundle(params: {
  originUrl: string;
  scriptName?: string;
  channelUrl?: string;
  siteTitle?: string;
  customDomain?: string;
}): CloudflareWorkerScripts {
  const scriptName = sanitizeWorkerScriptName(params.scriptName || 'pompnet-edge');
  const cleanDomain = sanitizeCustomDomain(params.customDomain || DEFAULT_CUSTOM_DOMAIN);
  const publicSiteForBot = cleanDomain ? `https://${cleanDomain}` : params.originUrl;
  return {
    reverseProxyWorker: generateReverseProxyWorkerScript({
      originUrl: params.originUrl,
      siteTitle: params.siteTitle,
      allowTgProxy: true,
    }),
    standaloneBotWorker: generateStandaloneEdgeBotScript({
      siteUrl: publicSiteForBot,
      channelUrl: params.channelUrl,
      siteTitle: params.siteTitle,
      originUrl: params.originUrl,
    }),
    wranglerToml: generateWranglerToml(scriptName, params.originUrl, cleanDomain),
  };
}

export async function verifyCloudflareCredentials(
  accountId: string,
  apiToken: string
): Promise<{ ok: boolean; subdomain?: string; accountName?: string; error?: string }> {
  const cleanAccount = accountId.trim();
  const cleanToken = apiToken.trim();
  if (!/^[a-f0-9]{32}$/i.test(cleanAccount)) {
    return { ok: false, error: 'Account ID کلودفلر باید دقیقاً ۳۲ کاراکتر هگزادسیمال باشد.' };
  }
  if (cleanToken.length < 20) {
    return { ok: false, error: 'API Token کلودفلر معتبر نیست.' };
  }

  try {
    const accRes = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cleanAccount}`, {
      headers: { Authorization: `Bearer ${cleanToken}` },
    });
    const accJson = (await accRes.json()) as {
      success?: boolean;
      result?: { name?: string };
      errors?: Array<{ message?: string }>;
    };
    if (!accRes.ok || !accJson.success) {
      return {
        ok: false,
        error: accJson.errors?.[0]?.message || `خطای احراز هویت کلودفلر (HTTP ${accRes.status})`,
      };
    }

    let subdomain = '';
    const subRes = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cleanAccount}/workers/subdomain`, {
      headers: { Authorization: `Bearer ${cleanToken}` },
    });
    if (subRes.ok) {
      const subJson = (await subRes.json()) as { success?: boolean; result?: { subdomain?: string } };
      subdomain = subJson.result?.subdomain || '';
    }

    return {
      ok: true,
      accountName: accJson.result?.name || cleanAccount,
      subdomain,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'خطای شبکه در اتصال به Cloudflare API' };
  }
}

export async function deployWorkerToCloudflare(params: {
  accountId: string;
  apiToken: string;
  scriptName: string;
  scriptContent: string;
  originUrl?: string;
  customDomain?: string;
  setAsPublicSiteUrl?: boolean;
}): Promise<CloudflareDeployResult> {
  const cleanAccount = params.accountId.trim();
  const cleanToken = params.apiToken.trim();
  const safeScriptName = sanitizeWorkerScriptName(params.scriptName);
  const cleanDomain = sanitizeCustomDomain(params.customDomain || '');

  if (!/^[a-f0-9]{32}$/i.test(cleanAccount)) {
    return { ok: false, error: 'Account ID کلودفلر نامعتبر است (باید ۳۲ کاراکتر هگز باشد).' };
  }
  if (cleanToken.length < 20) {
    return { ok: false, error: 'API Token کلودفلر نامعتبر است.' };
  }
  if (!params.scriptContent || params.scriptContent.length < 40) {
    return { ok: false, error: 'محتوای اسکریپت Worker خالی است.' };
  }
  if (cleanDomain && params.originUrl) {
    try {
      const originHost = new URL(params.originUrl).hostname.toLowerCase();
      if (originHost === cleanDomain) {
        return {
          ok: false,
          error: `آدرس مبدا (ORIGIN_URL) نمی‌تواند برابر با دامنه اختصاصی (${cleanDomain}) باشد (باعث حلقه بی‌نهایت می‌شود). لینک مستقیم سرور مبدا (مثل RunApp) را قرار دهید.`,
        };
      }
    } catch {
      // handled below
    }
  }

  try {
    const form = new FormData();
    const metadata: Record<string, unknown> = {
      main_module: 'worker.js',
      compatibility_date: '2025-10-01',
    };
    if (params.originUrl) {
      metadata.bindings = [{ type: 'plain_text', name: 'ORIGIN_URL', text: params.originUrl }];
    }
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('worker.js', new Blob([params.scriptContent], { type: 'application/javascript+module' }), 'worker.js');

    const uploadRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${cleanAccount}/workers/scripts/${safeScriptName}`,
      {
        method: 'PUT',
        headers: { Authorization: `Bearer ${cleanToken}` },
        body: form,
      }
    );
    const uploadJson = (await uploadRes.json()) as {
      success?: boolean;
      errors?: Array<{ message?: string }>;
    };
    if (!uploadRes.ok || !uploadJson.success) {
      return {
        ok: false,
        error: uploadJson.errors?.[0]?.message || `آپلود Worker ناموفق بود (HTTP ${uploadRes.status}). دسترسی Edit Cloudflare Workers Token را بررسی کنید.`,
      };
    }

    // Enable workers.dev subdomain
    await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${cleanAccount}/workers/scripts/${safeScriptName}/subdomain`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ enabled: true }),
      }
    ).catch(() => undefined);

    // Fetch workers.dev subdomain name
    const subRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${cleanAccount}/workers/subdomain`,
      { headers: { Authorization: `Bearer ${cleanToken}` } }
    );
    const subJson = (await subRes.json()) as { result?: { subdomain?: string } };
    const subdomain = (subJson.result?.subdomain || '').trim();
    const workerUrl = subdomain ? `https://${safeScriptName}.${subdomain}.workers.dev` : '';

    // Optionally bind Custom Domain (e.g. mohammadpompnetpanel.paroond.ir)
    let customDomainBound = false;
    let customDomainNote = '';
    let customDomainUrl = '';
    if (cleanDomain) {
      customDomainUrl = `https://${cleanDomain}`;
      try {
        const domainParts = cleanDomain.split('.');
        const rootCandidates = [
          cleanDomain,
          ...(domainParts.length > 2 ? [domainParts.slice(-2).join('.')] : []),
        ];
        let zoneId = '';
        for (const zName of rootCandidates) {
          const zRes = await fetch(
            `https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(zName)}&account.id=${encodeURIComponent(cleanAccount)}`,
            { headers: { Authorization: `Bearer ${cleanToken}` } }
          );
          if (zRes.ok) {
            const zJson = (await zRes.json()) as { result?: Array<{ id?: string }> };
            if (zJson.result?.[0]?.id) {
              zoneId = zJson.result[0].id;
              break;
            }
          }
        }
        const bindPayload: Record<string, unknown> = {
          environment: 'production',
          hostname: cleanDomain,
          service: safeScriptName,
          ...(zoneId ? { zone_id: zoneId } : {}),
        };
        const domRes = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${cleanAccount}/workers/domains`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${cleanToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(bindPayload),
          }
        );
        const domJson = (await domRes.json()) as {
          success?: boolean;
          errors?: Array<{ message?: string }>;
        };
        if (domRes.ok && domJson.success) {
          customDomainBound = true;
          customDomainNote = `دامنه ${cleanDomain} مستقیماً روی Worker متصل و فعال شد.`;
        } else {
          customDomainNote =
            domJson.errors?.[0]?.message ||
            `Worker آپلود شد؛ برای اتصال دامنه ${cleanDomain}، در Cloudflare Dashboard -> Workers -> Settings -> Domains این دامنه را اضافه کنید.`;
        }
      } catch (err) {
        customDomainNote = err instanceof Error ? err.message : 'اتصال خودکار دامنه انجام نشد؛ از داشبورد Cloudflare متصل کنید.';
      }
    }

    if (workerUrl) {
      setSetting('cloudflare_worker_url', workerUrl);
    }
    if (cleanDomain) {
      setSetting('cloudflare_custom_domain', cleanDomain);
    }
    if (params.setAsPublicSiteUrl !== false) {
      const preferredUrl = customDomainBound && customDomainUrl ? customDomainUrl : workerUrl || customDomainUrl;
      if (preferredUrl) setSetting('public_app_url', preferredUrl);
    }

    return {
      ok: true,
      workerUrl: workerUrl || undefined,
      customDomain: cleanDomain || undefined,
      customDomainUrl: customDomainUrl || undefined,
      customDomainBound,
      customDomainNote: customDomainNote || undefined,
      scriptName: safeScriptName,
      subdomain: subdomain || undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'خطای ارتباط با سرورهای Cloudflare',
    };
  }
}

export async function listCloudflareWorkers(
  accountId: string,
  apiToken: string
): Promise<{ ok: boolean; scripts?: Array<{ id: string; modified_on?: string }>; error?: string }> {
  const cleanAccount = accountId.trim();
  const cleanToken = apiToken.trim();
  if (!/^[a-f0-9]{32}$/i.test(cleanAccount) || cleanToken.length < 20) {
    return { ok: false, error: 'Account ID یا API Token نامعتبر است.' };
  }
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cleanAccount}/workers/scripts`, {
      headers: { Authorization: `Bearer ${cleanToken}` },
    });
    const json = (await res.json()) as {
      success?: boolean;
      result?: Array<{ id: string; modified_on?: string }>;
      errors?: Array<{ message?: string }>;
    };
    if (!res.ok || !json.success) {
      return { ok: false, error: json.errors?.[0]?.message || `HTTP ${res.status}` };
    }
    return { ok: true, scripts: json.result || [] };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export function getSavedCloudflareWorkerUrl(): string {
  return getSetting('cloudflare_worker_url', '').trim();
}

export interface CloudflareDiagnosticReport {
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
  saved_worker_url: string;
  saved_public_app_url: string;
}

export async function diagnoseCloudflareConnectivity(
  customDomainInput?: string,
  upstreamOriginInput?: string
): Promise<CloudflareDiagnosticReport> {
  const rawInput = String(
    customDomainInput || getSetting('cloudflare_custom_domain', DEFAULT_CUSTOM_DOMAIN) || DEFAULT_CUSTOM_DOMAIN
  ).trim();
  const isGithubPagesTarget = /github\.io/i.test(rawInput);
  const customDomain =
    sanitizeCustomDomain(rawInput) ||
    (isGithubPagesTarget ? 'uxurx7rh7e7xr73uue73e8.github.io' : DEFAULT_CUSTOM_DOMAIN);

  let upstreamOrigin = (upstreamOriginInput || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/ais-dev-/i.test(upstreamOrigin)) {
    upstreamOrigin = upstreamOrigin.replace(/:\/\/ais-dev-/i, '://ais-pre-');
  }
  if (!upstreamOrigin) {
    upstreamOrigin = 'https://ais-pre-tzldgcnrqvs3p3cqhiazcb-1017788827084.europe-west2.run.app';
  }

  let dnsIps: string[] = [];
  let dnsError = '';
  try {
    dnsIps = await dns.resolve4(customDomain);
  } catch (err) {
    dnsError = err instanceof Error ? err.message : 'DNS resolution failed';
  }

  // Check local core engine health directly as ground truth
  let localEngineOk = false;
  try {
    const port = process.env.PORT || '3000';
    const localRes = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(2500),
    });
    localEngineOk = localRes.ok;
  } catch {
    localEngineOk = false;
  }

  let originStatus = 0;
  let originOk = false;
  let originNote = '';
  if (upstreamOrigin) {
    try {
      const targetHealth = /github\.io/i.test(upstreamOrigin)
        ? upstreamOrigin
        : `${upstreamOrigin}/api/health`;
      const oRes = await fetch(targetHealth, {
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
      });
      originStatus = oRes.status;
      originOk = oRes.ok;
      if (oRes.status === 404) {
        originNote = 'آدرس Shared App URL هنوز روی AI Studio منتشر (Share/Publish) نشده است (HTTP 404).';
      } else if (oRes.status === 302) {
        originNote = localEngineOk
          ? 'هسته اصلی سرور داخلی روی پورت 3000 آنلاین (HTTP 200) است؛ آدرس عمومی کلادفلر/گیت‌هاب فعال است و برای باز شدن مستقیم Shared App URL کافیست دسترسی عمومی Share را در پنل فعال کنید.'
          : 'سرور مبدا به صفحه ورود گوگل ریدایرکت می‌دهد (لطفاً از Shared App URL منتشرشده استفاده کنید).';
      } else if (oRes.ok) {
        originNote = 'سرور مبدا آنلاین و آماده سرویس‌دهی عمومی است (HTTP 200).';
      } else {
        originNote = `پاسخ HTTP ${oRes.status} از سرور مبدا`;
      }
    } catch (err) {
      originNote = localEngineOk
        ? 'هسته محلی آنلاین است اما ارتباط مستقیم به این آدرس مبدا برقرار نشد.'
        : err instanceof Error
        ? err.message
        : 'Origin unreachable';
    }
  } else {
    originNote = 'آدرس مبدا تنظیم نشده است.';
  }

  let domainStatus = 0;
  let domainOk = false;
  let domainNote = '';
  try {
    if (isGithubPagesTarget) {
      const ghProbeUrl =
        rawInput.startsWith('http') && rawInput.includes('Pomp-Net-Bot-telegram-Mother')
          ? rawInput
          : 'https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother/';
      const dRes = await fetch(ghProbeUrl, {
        redirect: 'follow',
        signal: AbortSignal.timeout(5000),
      });
      domainStatus = dRes.status;
      domainOk = dRes.ok;
      domainNote = dRes.ok
        ? `سایت رسمی GitHub Pages با گواهی SSL معتبر و وضعیت HTTP ${dRes.status} آنلاین و برای همه باز است (${ghProbeUrl}).`
        : `پاسخ HTTP ${dRes.status} از GitHub Pages`;
    } else {
      let dRes = await fetch(`https://${customDomain}/edge-health`, {
        signal: AbortSignal.timeout(4500),
      });
      if (dRes.status === 404) {
        dRes = await fetch(`https://${customDomain}/`, {
          redirect: 'follow',
          signal: AbortSignal.timeout(4500),
        });
      }
      domainStatus = dRes.status;
      domainOk = dRes.ok;
      domainNote = dRes.ok
        ? `دامنه اختصاصی با گواهی SSL معتبر متصل و آنلاین است (HTTP ${dRes.status}).`
        : `پاسخ HTTP ${dRes.status}`;
    }
  } catch (err) {
    domainNote =
      err instanceof Error
        ? err.message
        : 'اتصال HTTPS به دامنه برقرار نشد (DNS یا SSL کلودفلر هنوز متصل نیست).';
  }

  return {
    custom_domain: isGithubPagesTarget ? 'uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother' : customDomain,
    dns_ips: dnsIps,
    dns_error: dnsError || undefined,
    upstream_origin: upstreamOrigin,
    origin_status: originStatus,
    origin_ok: originOk,
    origin_note: originNote,
    domain_status: domainStatus,
    domain_ok: domainOk,
    domain_note: domainNote,
    saved_worker_url: getSavedCloudflareWorkerUrl(),
    saved_public_app_url: getSetting('public_app_url', ''),
  };
}

