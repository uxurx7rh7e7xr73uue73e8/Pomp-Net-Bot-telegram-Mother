import { GoogleGenAI } from '@google/genai';

export type AiProviderId = 'gemini' | 'openai' | 'deepseek';

export interface AiProviderStatus {
  id: AiProviderId;
  name: string;
  configured: boolean;
  models: Array<{ id: string; label: string }>;
}

export type AiMode =
  | 'assistant'
  | 'bot_architect'
  | 'python_code'
  | 'telegram_commands'
  | 'welcome_copy'
  | 'debug_fix'
  | 'growth_ideas';

export function getAiProvidersStatus(): AiProviderStatus[] {
  return [
    {
      id: 'gemini',
      name: 'Google Gemini',
      configured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      models: [
        { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (سریع و پیش‌فرض)' },
        { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (سبک)' },
      ],
    },
    {
      id: 'openai',
      name: 'OpenAI',
      configured: Boolean((process.env.OPENAI_API_KEY || '').trim()),
      models: [
        { id: 'gpt-4o-mini', label: 'GPT-4o Mini' },
        { id: 'gpt-4o', label: 'GPT-4o' },
      ],
    },
    {
      id: 'deepseek',
      name: 'DeepSeek',
      configured: Boolean((process.env.DEEPSEEK_API_KEY || '').trim()),
      models: [
        { id: 'deepseek-chat', label: 'DeepSeek Chat' },
        { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner' },
      ],
    },
  ];
}

function buildSystemInstruction(mode: AiMode, botContext?: { botName?: string; shopName?: string; language?: string }): string {
  const ctxText = botContext?.botName
    ? `اطلاعات ربات انتخاب‌شده کاربر: نام ربات="${botContext.botName}"، نام فروشگاه="${botContext.shopName || ''}"، زبان="${botContext.language || 'fa'}".`
    : '';

  const base = `تو هسته هوش مصنوعی پلتفرم MOHAMMAD POMPNET هستی — سیستم حرفه‌ای و رایگان ساخت و مدیریت ربات‌های فروش VPN (پشتیبانی از پنل‌های Marzban، 3x-ui، PasarGuard و Remnawave)، بازی و سرگرمی و پیام ناشناس. به زبان شفاف، دقیق و کاربردی (فارسی یا انگلیسی مطابق زبان کاربر) پاسخ بده. ${ctxText}`;

  switch (mode) {
    case 'bot_architect':
      return `${base}\nوظیفه: بر اساس توضیحات کاربر، یک پیکربندی کامل ربات فروش VPN در MOHAMMAD POMPNET طراحی کن شامل: پیام خوشامدگویی جذاب، ۳ تا ۵ پلن اشتراک پیشنهادی (نام، حجم GB، مدت روز، قیمت تومان)، ساختار منو و پیشنهاد کانال عضویت اجباری و قوانین. در پایان یک بلوک JSON ساختاریافته با کلیدهای welcome_message, description, products ([{name_product, volume_gb, duration_days, price_toman}]) ارائه بده تا کاربر با یک کلیک روی رباتش اعمال کند.`;
    case 'python_code':
      return `${base}\nوظیفه: کد پایتون تمیز، استاندارد و اجرایی (با aiogram 3 یا python-telegram-bot v21+) همراه با مدیریت خطا، متغیر محیطی برای توکن و ساختار امن بنویس. هرگز توکن واقعی یا کلید سخت‌کدشده در کد قرار نده.`;
    case 'telegram_commands':
      return `${base}\nوظیفه: دستورات اسلش (/start, /buy, /wallet, /services, /support, ...) و چیدمان ReplyKeyboard / InlineKeyboard استاندارد ربات‌های فروش VPN پلتفرم MOHAMMAD POMPNET را به همراه متن پاسخ هر دکمه طراحی کن.`;
    case 'welcome_copy':
      return `${base}\nوظیفه: ۳ نسخه متن خوشامدگویی حرفه‌ای و متقاعدکننده برای فروشگاه VPN در تلگرام بنویس (رسمی، مدرن، و صمیمی) همراه با متن دکمه‌های پیشنهادی.`;
    case 'debug_fix':
      return `${base}\nوظیفه: کد یا خطای ارسالی کاربر (مربوط به ربات تلگرام یا API پنل‌های Marzban / 3x-ui / PasarGuard / Remnawave) را تحلیل ریشه‌ای کن، علت دقیق را توضیح بده و نسخه اصلاح‌شده را ارائه کن.`;
    case 'growth_ideas':
      return `${base}\nوظیفه: راهکارهای عملی برای افزایش فروش، سیستم نمایندگی، اکانت تست کنترل‌شده، عضویت اجباری کانال، کد تخفیف و پشتیبانی سریع در ربات فروش VPN پیشنهاد بده.`;
    default:
      return `${base}\nبه مدیر ربات در تمام امور راه‌اندازی، اتصال پنل VPN، مدیریت اشتراک‌ها و شخصی‌سازی ربات کمک کن.`;
  }
}

export async function runRealAiCompletion(params: {
  provider: AiProviderId;
  model: string;
  mode: AiMode;
  prompt: string;
  botContext?: { botName?: string; shopName?: string; language?: string };
}): Promise<{ ok: boolean; text?: string; error?: string; provider: string; model: string }> {
  const systemInstruction = buildSystemInstruction(params.mode, params.botContext);

  if (params.provider === 'gemini') {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      return {
        ok: false,
        provider: 'gemini',
        model: params.model,
        error: 'سرویس هوش مصنوعی غیرفعال است: متغیر محیطی GEMINI_API_KEY در Secrets تنظیم نشده است.',
      };
    }

    const allowedModels = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
    const selectedModel = allowedModels.has(params.model) ? params.model : 'gemini-4-hydrogen';

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      const response = await ai.models.generateContent({
        model: selectedModel,
        contents: params.prompt,
        config: {
          systemInstruction,
        },
      });
      const text = (response.text || '').trim();
      if (!text) {
        return {
          ok: false,
          provider: 'gemini',
          model: selectedModel,
          error: 'پاسخی از مدل هوش مصنوعی دریافت نشد.',
        };
      }
      return { ok: true, text, provider: 'gemini', model: selectedModel };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطای ارتباط با Gemini API';
      return { ok: false, provider: 'gemini', model: selectedModel, error: `خطای Gemini API: ${msg}` };
    }
  }

  if (params.provider === 'openai') {
    const apiKey = (process.env.OPENAI_API_KEY || '').trim();
    if (!apiKey) {
      return {
        ok: false,
        provider: 'openai',
        model: params.model,
        error: 'سرویس OpenAI غیرفعال است: متغیر محیطی OPENAI_API_KEY در Secrets تنظیم نشده است.',
      };
    }
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: params.model || 'gpt-4o-mini',
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: params.prompt },
          ],
        }),
      });
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } };
      if (!res.ok) {
        return { ok: false, provider: 'openai', model: params.model, error: data.error?.message || `HTTP ${res.status}` };
      }
      const text = data.choices?.[0]?.message?.content?.trim() || '';
      return { ok: true, text, provider: 'openai', model: params.model };
    } catch (err) {
      return { ok: false, provider: 'openai', model: params.model, error: err instanceof Error ? err.message : 'OpenAI error' };
    }
  }

  if (params.provider === 'deepseek') {
    const apiKey = (process.env.DEEPSEEK_API_KEY || '').trim();
    if (!apiKey) {
      return {
        ok: false,
        provider: 'deepseek',
        model: params.model,
        error: 'سرویس DeepSeek غیرفعال است: متغیر محیطی DEEPSEEK_API_KEY در Secrets تنظیم نشده است.',
      };
    }
    try {
      const res = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: params.model || 'deepseek-chat',
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: params.prompt },
          ],
        }),
      });
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } };
      if (!res.ok) {
        return { ok: false, provider: 'deepseek', model: params.model, error: data.error?.message || `HTTP ${res.status}` };
      }
      const text = data.choices?.[0]?.message?.content?.trim() || '';
      return { ok: true, text, provider: 'deepseek', model: params.model };
    } catch (err) {
      return { ok: false, provider: 'deepseek', model: params.model, error: err instanceof Error ? err.message : 'DeepSeek error' };
    }
  }

  return { ok: false, provider: params.provider, model: params.model, error: 'ارائه‌دهنده هوش مصنوعی پشتیبانی نمی‌شود.' };
}

export async function runRealAiMultimodal(params: {
  prompt: string;
  mimeType: string;
  base64Data: string;
  model?: string;
}): Promise<{ ok: boolean; text?: string; error?: string }> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      ok: false,
      error: 'سرویس هوش مصنوعی چندرسانه‌ای غیرفعال است: کلید GEMINI_API_KEY در سرور تنظیم نشده است.',
    };
  }
  const selectedModel = params.model || 'gemini-4-hydrogen';
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    const response = await ai.models.generateContent({
      model: selectedModel,
      contents: [
        { text: params.prompt },
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.base64Data,
          },
        },
      ],
    });
    const text = (response.text || '').trim();
    if (!text) {
      return { ok: false, error: 'خروجی قابل استخرجی از فایل دریافت نشد.' };
    }
    return { ok: true, text };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Multimodal AI error' };
  }
}

