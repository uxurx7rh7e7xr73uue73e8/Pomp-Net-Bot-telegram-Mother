import crypto from 'node:crypto';
import {
  db,
  getSetting,
  setSetting,
  MASTER_ADMIN_TELEGRAM_ID,
  DEFAULT_MASTER_BOT_USERNAME,
  syncPermanentBotsRegistry,
} from './db.ts';
import { createTelegramMagicToken, decryptSecret, encryptSecret, hashPassword } from './crypto.ts';
import {
  addVpnAccountVolume,
  getVpnUserUsage,
  provisionVpnAccount,
  renewVpnAccount,
  revokeVpnSubscription,
  testVpnPanelConnection,
  validateSafePanelUrl,
  type PanelType,
} from './vpnPanels.ts';
import { runRealAiCompletion, runRealAiMultimodal, type AiProviderId } from './aiService.ts';
import {
  getSelfSessionStatus,
  maskPhone,
  parseApiIdAndHash,
  registerSelfBotNotifier,
  resolveSelfApiCredentials,
  saveBotSelfApiCredentials,
  saveGlobalSelfApiCredentials,
  startAllSelfUserbots,
  startSelfPhoneLogin,
  startSelfUserbotFromDb,
  stopAllSelfUserbots,
  stopSelfUserbot,
  verifySelfPhoneCode,
  verifySelfTwoFaPassword,
} from './selfBotEngine.ts';
import {
  DEFAULT_CUSTOM_DOMAIN,
  buildCloudflareScriptsBundle,
  deployWorkerToCloudflare,
  diagnoseCloudflareConnectivity,
  getSavedCloudflareWorkerUrl,
  sanitizeCustomDomain,
  validateCloudflareOriginUrl,
  verifyCloudflareCredentials,
} from './cloudflareEngine.ts';
import {
  BLUEPRINT_CATEGORIES,
  getAll1000Blueprints,
  getBlueprintById,
  getOrderedBlueprintCategories,
  search1000Blueprints,
} from '../shared/botCatalog1000.ts';

function getBlueprintIcon(categoryId?: string): string {
  if (!categoryId) return '🧩';
  return BLUEPRINT_CATEGORIES.find((c) => c.id === categoryId)?.icon || '🧩';
}

export interface TelegramBotInfo {
  id: number;
  is_bot: boolean;
  first_name: string;
  username: string;
  can_join_groups?: boolean;
  supports_inline_queries?: boolean;
}

export interface TelegramChatMessage {
  message_id: number;
  business_connection_id?: string;
  from?: { id: number; first_name?: string; last_name?: string; username?: string };
  chat: { id: number; type: string; title?: string; username?: string; first_name?: string };
  text?: string;
  caption?: string;
  photo?: Array<{ file_id: string; width?: number; height?: number }>;
  document?: { file_id: string; file_name?: string; mime_type?: string };
  video?: { file_id: string; file_name?: string };
  video_note?: { file_id: string };
  audio?: { file_id: string; title?: string };
  voice?: { file_id: string; duration?: number };
  animation?: { file_id: string; file_name?: string };
  sticker?: { file_id: string; emoji?: string };
  contact?: { phone_number: string; first_name?: string; last_name?: string; user_id?: number };
  new_chat_members?: Array<{ id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string }>;
  forward_from?: { id: number; first_name?: string; last_name?: string; username?: string };
  forward_from_chat?: { id: number; type: string; title?: string; username?: string };
  forward_origin?: {
    type: string;
    sender_user?: { id: number; first_name?: string; username?: string };
    chat?: { id: number; type: string; title?: string; username?: string };
  };
  reply_to_message?: { message_id: number; text?: string; caption?: string; from?: { id: number; is_bot?: boolean } };
  reply_markup?: { inline_keyboard?: Array<Array<{ text: string; url?: string; callback_data?: string; style?: TgButtonStyle }>> };
  managed_bot_created?: { bot: { id: number; is_bot?: boolean; first_name?: string; username?: string } };
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramChatMessage;
  callback_query?: {
    id: string;
    from: { id: number; first_name?: string; username?: string };
    message?: { message_id: number; chat: { id: number; type?: string } };
    data?: string;
  };
  inline_query?: {
    id: string;
    from: { id: number; first_name?: string; username?: string };
    query: string;
    offset: string;
    chat_type?: string;
  };
  managed_bot?: {
    user: { id: number; first_name?: string; last_name?: string; username?: string };
    bot: { id: number; is_bot?: boolean; first_name?: string; username?: string };
  };
  business_connection?: {
    id: string;
    user: { id: number; first_name?: string; last_name?: string; username?: string };
    user_chat_id: number;
    date: number;
    can_reply?: boolean;
    is_enabled: boolean;
  };
  business_message?: TelegramChatMessage;
  edited_business_message?: TelegramChatMessage;
  deleted_business_messages?: {
    business_connection_id: string;
    chat: { id: number; type: string; title?: string; username?: string; first_name?: string };
    message_ids: number[];
  };
  chat_join_request?: {
    chat: { id: number; title?: string; username?: string };
    from: { id: number; first_name?: string; last_name?: string; username?: string };
  };
  my_chat_member?: {
    chat: { id: number; type: string; title?: string; username?: string };
    new_chat_member?: { user?: { id: number; is_bot?: boolean }; status?: string };
  };
}

export const POMPNET_PROXY_BOT_USERNAME = 'pompnetmtproxy9bot';
export const POMPNET_PROXY_BOT_URL = 'https://t.me/pompnetmtproxy9bot';

export interface BotProxyItem {
  id: string;
  label: string;
  url: string;
}

export function parseProxyEntries(raw: string): BotProxyItem[] {
  return String(raw || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, idx) => {
      const parts = line.split('|').map((s) => s.trim());
      const label = parts.length > 1 && parts[0] ? parts[0] : `پروکسی ${idx + 1}`;
      let url = (parts.length > 1 ? parts[1] : parts[0]) || '';
      if (/^tg:\/\/(proxy|socks)\?/i.test(url)) {
        url = url.replace(/^tg:\/\//i, 'https://t.me/');
      } else if (/^[^:\s]+:\d{2,5}:[A-Za-z0-9_-]{8,}$/.test(url)) {
        const [server, port, secret] = url.split(':');
        url = `https://t.me/proxy?server=${encodeURIComponent(server)}&port=${encodeURIComponent(port)}&secret=${encodeURIComponent(secret)}`;
      }
      return {
        id: `px_${Date.now().toString(36)}_${idx}`,
        label: label.slice(0, 48),
        url,
      };
    })
    .filter((p) => /^https:\/\/t\.me\/(proxy|socks)\?/i.test(p.url));
}

export type BotModeId =
  | 'all_in_one'
  | 'vpn_shop'
  | 'proxy_bot'
  | 'vip_proxy_hub'
  | 'anti_filter_uploader'
  | 'vip_subscription'
  | 'digital_store'
  | 'file_uploader'
  | 'channel_manager'
  | 'channel_post_studio'
  | 'telegram_self_bot'
  | 'group_guard'
  | 'auto_responder'
  | 'game_center'
  | 'giveaway_club'
  | 'anon_messenger'
  | 'downloader_ai'
  | 'ai_translator'
  | 'support_ticketing'
  | 'form_survey'
  | 'referral_contest'
  | 'crypto_rates'
  | 'music_audio'
  | 'movie_series'
  | 'link_shortener'
  | 'reminder_todo'
  | 'note_vault'
  | 'poll_voting'
  | 'quiz_academy'
  | 'ai_writer'
  | 'ai_coder'
  | 'ai_summarizer'
  | 'fitness_coach'
  | 'restaurant_menu'
  | 'booking_clinic'
  | 'realestate_hub'
  | 'exchange_gold'
  | 'weather_forecast'
  | 'prayer_calendar'
  | 'horoscope_fal'
  | 'sticker_tool'
  | 'news_rss'
  | 'ai_image_prompt'
  | 'invoice_receipt'
  | 'crm_leads'
  | 'url_downloader_pro'
  | 'ocr_text_extractor'
  | 'voice_transcriber'
  | 'password_2fa_gen'
  | 'unit_converter_calc'
  | 'habit_streak_tracker'
  | 'flashcard_leitner'
  | 'secret_whisper_bot'
  | 'escrow_mediator'
  | 'event_rsvp_ticket'
  | 'edu_course_channel'
  | 'cloudflare_worker_ops'
  | 'site_button_only'
  | 'blueprint_specialist'
  | 'vip_channel_gatekeeper'
  | 'rss_auto_publisher'
  | 'channel_forward_router'
  | 'group_welcome_captcha'
  | 'scheduled_giveaway_host'
  | 'uptime_site_monitor'
  | 'ecommerce_cart_bot'
  | 'tournament_bracket_bot'
  | 'anonymous_confession_wall'
  | 'crypto_airdrop_wallet'
  | 'podcast_episode_hub'
  | 'pdf_ebook_library'
  | 'study_pomodoro_focus'
  | 'regex_json_devtool'
  | 'daily_expense_ledger';

export function resolveBotModePreset(mode: BotModeId) {
  const labels: Record<BotModeId, string> = {
    all_in_one: 'سوپربات همه‌کاره (VPN + پروکسی + بازی + ناشناس + هوش مصنوعی + QR)',
    vpn_shop: 'فروشگاه تخصصی VPN و کانفیگ (فقط بخش VPN بدون ماژول اضافه)',
    proxy_bot: 'ربات تخصصی و مستقل پروکسی MTProto / SOCKS5 (مدیریت اختصاصی + دریافت زنده)',
    vip_proxy_hub: 'هاب پروکسی VIP و اسپانسری MTProto (سریع و اختصاصی)',
    anti_filter_uploader: 'ربات ضدفیلتر، پروکسی و مبدل QR کانفیگ',
    file_uploader: 'ربات آپلودر فایل و صدور لینک اختصاصی با جوین اجباری',
    channel_manager: 'ربات مدیریت کانال و ارسال پست شیشه‌ای',
    channel_post_studio: 'مرکز فرماندهی و نشر شیشه‌ای (دکمه‌های رنگارنگ + چیدمان خاص ۱-۲-۲-۲-۱ + واکنش زنده)',
    telegram_self_bot: 'ربات سلف پیشرفته مجموعه پمپ نت محمد (ضدحذف پیام + Business + ساعت بیو + دستورات زنده)',
    group_guard: 'ربات ضدلینک و مدیریت هوشمند گروه',
    auto_responder: 'ربات پاسخگوی خودکار کلمات کلیدی',
    vip_subscription: 'مدیریت اشتراک و فروش عضویت VIP',
    digital_store: 'فروشگاه تخصصی محصولات دیجیتال و لایسنس',
    game_center: 'کلاب بازی، رقابت آنلاین دوز و سکه رایگان',
    giveaway_club: 'باشگاه قرعه‌کشی، گردونه سکه و دعوت دوستان',
    anon_messenger: 'ربات پیام‌رسان و لینک ناشناس محرمانه',
    downloader_ai: 'دستیار هوشمند AI و ابزار ساخت QR کد',
    ai_translator: 'ربات مترجم و ویراستار هوشمند چندزبانه AI',
    support_ticketing: 'ربات پشتیبانی، تیکتینگ دپارتمانی و پاسخگویی',
    form_survey: 'ربات فرم‌ساز، ثبت سفارش و استخدام',
    referral_contest: 'ربات مسابقه زیرمجموعه‌گیری و رفرال',
    crypto_rates: 'ربات نرخ لحظه‌ای ارز، تتر و کریپتو',
    music_audio: 'ربات آرشیو موزیک، پادکست و فایل صوتی',
    movie_series: 'ربات فیلم، سریال و آرشیو ویدیو با لینک اختصاصی',
    link_shortener: 'ربات کوتاه‌کننده لینک تلگرامی و آمار کلیک',
    reminder_todo: 'ربات یادآور، کارهای روزانه و چک‌لیست شخصی',
    note_vault: 'ربات دفترچه یادداشت و گاوصندوق متن',
    poll_voting: 'ربات نظرسنجی و رای‌گیری شیشه‌ای زنده',
    quiz_academy: 'ربات آزمون آنلاین و کوییز آموزشگاهی',
    ai_writer: 'ربات نویسنده، کپشن‌ساز و تولید محتوای AI',
    ai_coder: 'ربات برنامه‌نویسی و دیباگ کد هوشمند AI',
    ai_summarizer: 'ربات خلاصه‌ساز متن و مقاله با هوش مصنوعی',
    fitness_coach: 'ربات تناسب اندام، محاسبه BMI و برنامه ورزشی',
    restaurant_menu: 'ربات منوی دیجیتال رستوران و کافه با ثبت سفارش',
    booking_clinic: 'ربات نوبت‌دهی آنلاین کلینیک، پزشک و سالن',
    realestate_hub: 'ربات املاک و ثبت آگهی خرید و اجاره',
    exchange_gold: 'ربات صرافی، تبدیل ارز و نرخ لحظه‌ای کریپتو',
    weather_forecast: 'ربات هواشناسی زنده شهرهای ایران و جهان',
    prayer_calendar: 'ربات اوقات شرعی و تقویم روزانه',
    horoscope_fal: 'ربات فال حافظ و پیام انگیزشی روزانه',
    sticker_tool: 'ربات ابزار متن، QR Code و برچسب تلگرامی',
    news_rss: 'ربات خبرنامه، اطلاع‌رسانی فوری و اخبار کانال',
    ai_image_prompt: 'ربات مهندس پرامپت تصویرسازی (Midjourney / Flux / Dall-E)',
    invoice_receipt: 'ربات صدور فاکتور رسمی، محاسبه مالیات و QR کد رسید',
    crm_leads: 'ربات CRM، ثبت سرنخ مشتری و پیگیری وضعیت فروش',
    url_downloader_pro: 'ربات آنالیز هوشمند لینک، متادیتا و ساخت QR دانلود',
    ocr_text_extractor: 'ربات استخراج متن از تصویر و ساختاردهی هوشمند AI',
    voice_transcriber: 'ربات تبدیل پیام صوتی و ویس به متن ساختاریافته و خلاصه',
    password_2fa_gen: 'ربات تولید رمز عبور فوق‌امن، کلید API و تولید Hash/Base64',
    unit_converter_calc: 'ربات مبدل واحدها، محاسبه‌گر مهندسی، درصد و اقساط وام',
    habit_streak_tracker: 'ربات پیگیری عادت‌های روزانه، زنجیره موفقیت و ثبت پیشرفت',
    flashcard_leitner: 'ربات فلش‌کارت زبان و جعبه لایتنر هوشمند برای مرور دروس',
    secret_whisper_bot: 'ربات نجوا و پیام محرمانه برای @یوزرنیم خاص در گروه و کانال',
    escrow_mediator: 'ربات واسطه معامله امن (Escrow) با ثبت قرارداد دوطرفه',
    event_rsvp_ticket: 'ربات ثبت‌نام رویداد، وبینار و صدور بلیت QR اختصاصی',
    edu_course_channel: 'مرکز کانال آموزشی و نشر شیشه‌ای (عنوان + متن + توضیحات + دکمه‌های رنگی ورود فوری به کانال)',
    cloudflare_worker_ops: 'ربات کنترل استقرار کلودفلر ورکر و دامنه اختصاصی (mohammadpompnetpanel.paroond.ir)',
    site_button_only: 'ربات معرفی وب‌سایت (فقط دکمه شیشه‌ای ورود فوری به سایت باز برای همه)',
    blueprint_specialist: 'ربات تخصصی پیشرفته انتخابی از بانک ۱۰۰۰+ ربات حرفه‌ای جهان',
    vip_channel_gatekeeper: 'دروازه‌بان هوشمند کانال VIP و تایید حق عضویت با لینک اختصاصی',
    rss_auto_publisher: 'خبرخوان و ناشر خودکار فید RSS وب‌سایت و خبرها در کانال',
    channel_forward_router: 'مبدل، واترمارک‌گذار و هدایتگر هوشمند پست بین کانال‌ها',
    group_welcome_captcha: 'ضدربات کپچای ریاضی ورود به گروه + خوشامدگویی هوشمند',
    scheduled_giveaway_host: 'میزبان قرعه‌کشی شفاف و شمارشگر خودکار شرکت‌کنندگان در کانال',
    uptime_site_monitor: 'مانیتورینگ زنده آپتایم وب‌سایت، SSL و تست سرعت پاسخ سرور',
    ecommerce_cart_bot: 'فروشگاه پیشرفته با سبد خرید، فاکتور آنی و کد رهگیری',
    tournament_bracket_bot: 'مدیریت تورنمنت، جدول رقابت و امتیازدهی تیم‌ها و بازیکنان',
    anonymous_confession_wall: 'دیوار دل‌نوشته و اعتراف ناشناس کانال با تایید مدیر',
    crypto_airdrop_wallet: 'مدیریت ایردراپ، ثبت کیف پول Web3 و تسک‌های روزانه کریپتو',
    podcast_episode_hub: 'هاب تخصصی اپیزودهای پادکست، فصل‌بندی و متن اپیزود',
    pdf_ebook_library: 'کتابخانه دیجیتال PDF، جستجوی کتاب و دانلود سریع با لینک اختصاصی',
    study_pomodoro_focus: 'دستیار تمرکز پومودورو، تایمر مطالعه و آمار ساعت درس',
    regex_json_devtool: 'جعبه ابزار برنامه‌نویسان (تست Regex، فرمت JSON، Base64 و JWT)',
    daily_expense_ledger: 'حسابداری شخصی، ثبت درآمد و مخارج روزانه و تراز مالی',
  };

  const baseOff = {
    vpn_enabled: false,
    test_account_enabled: false,
    games_enabled: false,
    anon_chat_enabled: false,
    ai_chat_enabled: false,
    proxy_enabled: false,
    qr_enabled: false,
    allow_builder_promo: false,
  };

  const presets: Record<BotModeId, typeof baseOff> = {
    vpn_shop: { ...baseOff, vpn_enabled: true, test_account_enabled: true },
    proxy_bot: { ...baseOff, proxy_enabled: true },
    vip_proxy_hub: { ...baseOff, proxy_enabled: true },
    anti_filter_uploader: { ...baseOff, proxy_enabled: true, qr_enabled: true },
    file_uploader: { ...baseOff, qr_enabled: true },
    channel_manager: { ...baseOff },
    channel_post_studio: { ...baseOff, ai_chat_enabled: true },
    telegram_self_bot: { ...baseOff, ai_chat_enabled: true, qr_enabled: true },
    group_guard: { ...baseOff },
    auto_responder: { ...baseOff },
    vip_subscription: { ...baseOff, vpn_enabled: true },
    digital_store: { ...baseOff, vpn_enabled: true },
    game_center: { ...baseOff, games_enabled: true },
    giveaway_club: { ...baseOff, games_enabled: true },
    anon_messenger: { ...baseOff, anon_chat_enabled: true },
    downloader_ai: { ...baseOff, ai_chat_enabled: true, qr_enabled: true },
    ai_translator: { ...baseOff, ai_chat_enabled: true },
    support_ticketing: { ...baseOff },
    form_survey: { ...baseOff },
    referral_contest: { ...baseOff },
    crypto_rates: { ...baseOff },
    music_audio: { ...baseOff },
    movie_series: { ...baseOff },
    link_shortener: { ...baseOff, qr_enabled: true },
    reminder_todo: { ...baseOff },
    note_vault: { ...baseOff },
    poll_voting: { ...baseOff },
    quiz_academy: { ...baseOff, games_enabled: true },
    ai_writer: { ...baseOff, ai_chat_enabled: true },
    ai_coder: { ...baseOff, ai_chat_enabled: true },
    ai_summarizer: { ...baseOff, ai_chat_enabled: true },
    fitness_coach: { ...baseOff, ai_chat_enabled: true },
    restaurant_menu: { ...baseOff, qr_enabled: true },
    booking_clinic: { ...baseOff },
    realestate_hub: { ...baseOff },
    exchange_gold: { ...baseOff },
    weather_forecast: { ...baseOff },
    prayer_calendar: { ...baseOff },
    horoscope_fal: { ...baseOff },
    sticker_tool: { ...baseOff, qr_enabled: true },
    news_rss: { ...baseOff },
    ai_image_prompt: { ...baseOff, ai_chat_enabled: true },
    invoice_receipt: { ...baseOff, qr_enabled: true },
    crm_leads: { ...baseOff },
    url_downloader_pro: { ...baseOff, ai_chat_enabled: true, qr_enabled: true },
    ocr_text_extractor: { ...baseOff, ai_chat_enabled: true },
    voice_transcriber: { ...baseOff, ai_chat_enabled: true },
    password_2fa_gen: { ...baseOff, qr_enabled: true },
    unit_converter_calc: { ...baseOff },
    habit_streak_tracker: { ...baseOff },
    flashcard_leitner: { ...baseOff },
    secret_whisper_bot: { ...baseOff, anon_chat_enabled: true },
    escrow_mediator: { ...baseOff },
    event_rsvp_ticket: { ...baseOff, qr_enabled: true },
    edu_course_channel: { ...baseOff, ai_chat_enabled: true },
    cloudflare_worker_ops: { ...baseOff },
    site_button_only: { ...baseOff },
    blueprint_specialist: { ...baseOff, ai_chat_enabled: true, qr_enabled: true },
    vip_channel_gatekeeper: { ...baseOff },
    rss_auto_publisher: { ...baseOff },
    channel_forward_router: { ...baseOff },
    group_welcome_captcha: { ...baseOff },
    scheduled_giveaway_host: { ...baseOff },
    uptime_site_monitor: { ...baseOff },
    ecommerce_cart_bot: { ...baseOff, qr_enabled: true },
    tournament_bracket_bot: { ...baseOff },
    anonymous_confession_wall: { ...baseOff, anon_chat_enabled: true },
    crypto_airdrop_wallet: { ...baseOff },
    podcast_episode_hub: { ...baseOff, ai_chat_enabled: true },
    pdf_ebook_library: { ...baseOff, qr_enabled: true },
    study_pomodoro_focus: { ...baseOff },
    regex_json_devtool: { ...baseOff },
    daily_expense_ledger: { ...baseOff },
    all_in_one: {
      vpn_enabled: true,
      test_account_enabled: true,
      games_enabled: true,
      anon_chat_enabled: true,
      ai_chat_enabled: true,
      proxy_enabled: true,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  };

  const selected = presets[mode] || presets.all_in_one;
  return {
    label: labels[mode] || labels.all_in_one,
    ...selected,
  };
}

let cachedCryptoRates: { text: string; fetchedAt: number } | null = null;

async function fetchLiveCryptoRatesText(shopName: string): Promise<string> {
  if (cachedCryptoRates && Date.now() - cachedCryptoRates.fetchedAt < 60000) {
    return `${cachedCryptoRates.text}\n\n💎 منبع زنده: ${shopName}`;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,tether,the-open-network,tron,solana&vs_currencies=usd&include_24hr_change=true',
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as Record<string, { usd?: number; usd_24h_change?: number }>;
    const fmt = (id: string, name: string, icon: string) => {
      const row = data[id];
      if (!row || typeof row.usd !== 'number') return '';
      const chg = typeof row.usd_24h_change === 'number' ? row.usd_24h_change : 0;
      const arrow = chg >= 0 ? '🟢 +' : '🔴 ';
      const price = row.usd >= 10 ? row.usd.toLocaleString('en-US', { maximumFractionDigits: 2 }) : row.usd.toFixed(4);
      return `${icon} <b>${name}:</b> <code>$${price}</code> (${arrow}${chg.toFixed(2)}%)`;
    };
    const lines = [
      '💱 <b>نرخ لحظه‌ای ارزهای دیجیتال (دلار جهانی)</b>',
      '━━━━━━━━━━━━━━━━━━━━━━',
      fmt('bitcoin', 'Bitcoin (BTC)', '🟠'),
      fmt('ethereum', 'Ethereum (ETH)', '🔷'),
      fmt('tether', 'Tether (USDT)', '💵'),
      fmt('the-open-network', 'Toncoin (TON)', '💎'),
      fmt('tron', 'TRON (TRX)', '🔴'),
      fmt('solana', 'Solana (SOL)', '🟣'),
      '━━━━━━━━━━━━━━━━━━━━━━',
      `⏱ بروزرسانی زنده: <i>${new Date().toLocaleTimeString('fa-IR', { timeZone: 'Asia/Tehran' })}</i>`,
    ].filter(Boolean);
    const joined = lines.join('\n');
    cachedCryptoRates = { text: joined, fetchedAt: Date.now() };
    return `${joined}\n\n💎 ارائه شده توسط <b>${shopName}</b>`;
  } catch {
    return [
      '💱 <b>استعلام نرخ لحظه‌ای کریپتو</b>',
      '━━━━━━━━━━━━━━━━━━━━━━',
      '⚠️ در حال حاضر ارتباط موقت با سرور نرخ جهانی با تاخیر مواجه است. لطفاً چند لحظه دیگر مجدداً دکمه «💱 نرخ لحظه‌ای ارز و کریپتو» را بزنید.',
    ].join('\n');
  }
}

const HAFEZ_FAL_BANK: Array<{ title: string; poem: string; meaning: string }> = [
  {
    title: 'غزل ۱ — الا یا ایها الساقی ادر کاسا و ناولها',
    poem: 'الا یا ایها الساقی ادر کاسا و ناولها\nکه عشق آسان نمود اول ولی افتاد مشکل‌ها\nحضوری گر همی‌خواهی از او غایب مشو حافظ\nمتی ما تلق من تهوی دع الدنیا و اهملها',
    meaning: 'آغاز کار با نیت پاک و پشتکار همراه است؛ اگر چه مسیر نیازمند صبر است، با توکل و استمرار به نتیجه روشن می‌رسی.',
  },
  {
    title: 'غزل ۲ — یوسف گمگشته بازآید به کنعان غم مخور',
    poem: 'یوسف گمگشته بازآید به کنعان غم مخور\nکلبه احزان شود روزی گلستان غم مخور\nهان مشو نومید چون واقف نه‌ای از سر غیب\nباشد اندر پرده بازی‌های پنهان غم مخور',
    meaning: 'خبر خوشی در راه است و نگرانی‌های کنونی جای خود را به گشایش و آرامش می‌دهد. امیدت را محکم نگه دار.',
  },
  {
    title: 'غزل ۳ — مژده ای دل که مسیحا نفسی می‌آید',
    poem: 'مژده ای دل که مسیحا نفسی می‌آید\nکه ز انفاس خوشش بوی کسی می‌آید\nاز غم هجر مکن ناله و فریاد که دوش\nزده‌ام فالی و فریاد رسی می‌آید',
    meaning: 'پیشنهاد یا همکاری تازه‌ای در مسیرت قرار می‌گیرد که گره‌گشاست. امروز زمان تصمیم‌گیری مثبت است.',
  },
  {
    title: 'غزل ۴ — سحر با باد می‌گفتم حدیث آرزومندی',
    poem: 'سحر با باد می‌گفتم حدیث آرزومندی\nخطاب آمد که واثق شو به الطاف خداوندی\nدعای صبح و آه شب کلید گنج مقصود است\nبدین راه و روش می‌رو که با دلدار پیوندی',
    meaning: 'آرزویی که در دل داری به ثمر می‌نشیند؛ قدم بعدی خود را با اطمینان و آرامش بردار.',
  },
  {
    title: 'غزل ۵ — درخت دوستی بنشان که کام دل به بار آرد',
    poem: 'درخت دوستی بنشان که کام دل به بار آرد\nنهال دشمنی برکن که رنج بی‌شمار آرد\nشب صحبت غنیمت دان که بعد از روزگار ما\nبسی گردش کند گردون بسی لیل و نهار آرد',
    meaning: 'محبت، صداقت و قدر دانستن فرصت‌های امروز برکت و موفقیت ماندگاری برایت رقم می‌زند.',
  },
];

async function fetchLiveWeatherText(city: string, shopName = 'MOHAMMAD POMPNET'): Promise<string> {
  const cleanCity = (city || 'Tehran').trim().slice(0, 60);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`https://wttr.in/${encodeURIComponent(cleanCity)}?format=j1`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error('Weather API failed');
    const json = (await res.json()) as {
      current_condition?: Array<{
        temp_C?: string;
        FeelsLikeC?: string;
        humidity?: string;
        windspeedKmph?: string;
        weatherDesc?: Array<{ value?: string }>;
      }>;
    };
    const cur = json.current_condition?.[0];
    if (!cur) throw new Error('Empty weather');
    const desc = cur.weatherDesc?.[0]?.value || 'Clear';
    return [
      `🌤 <b>وضعیت زنده هواشناسی: ${cleanCity}</b>`,
      '━━━━━━━━━━━━━━━━━━━━━━',
      `🌡 دمای فعلی: <b>${cur.temp_C || '?'}°C</b> (دمای احساس‌شده: ${cur.FeelsLikeC || '?'}°C)`,
      `💧 رطوبت هوا: <b>${cur.humidity || '?'}%</b>`,
      `💨 سرعت باد: <b>${cur.windspeedKmph || '?'} km/h</b>`,
      `☁️ وضعیت آسمان: <b>${desc}</b>`,
      '━━━━━━━━━━━━━━━━━━━━━━',
      `✨ ارائه شده توسط <b>${shopName}</b>`,
    ].join('\n');
  } catch {
    return `⚠️ دریافت اطلاعات زنده هواشناسی برای «${cleanCity}» با خطای موقت شبکه مواجه شد. نام شهر را به انگلیسی (مثلاً Tehran یا Mashhad) ارسال کنید.`;
  }
}

async function fetchLivePrayerTimesText(city: string, shopName = 'MOHAMMAD POMPNET'): Promise<string> {
  const cleanCity = (city || 'Tehran').trim().slice(0, 60);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(cleanCity)}&country=Iran&method=7`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) throw new Error('Aladhan failed');
    const json = (await res.json()) as {
      data?: {
        timings?: Record<string, string>;
        date?: { readable?: string; hijri?: { date?: string } };
      };
    };
    const t = json.data?.timings;
    if (!t) throw new Error('Empty timings');
    const persianDate = new Date().toLocaleDateString('fa-IR', { timeZone: 'Asia/Tehran' });
    return [
      `🕌 <b>اوقات شرعی امروز (${cleanCity})</b>`,
      '━━━━━━━━━━━━━━━━━━━━━━',
      `📅 تاریخ شمسی: <b>${persianDate}</b>`,
      `🌙 تاریخ قمری: <b>${json.data?.date?.hijri?.date || '-'}</b>`,
      '',
      `🌅 اذان صبح: <code>${t.Fajr || '-'}</code>`,
      `☀️ طلوع آفتاب: <code>${t.Sunrise || '-'}</code>`,
      `🕛 اذان ظهر: <code>${t.Dhuhr || '-'}</code>`,
      `🌇 اذان مغرب: <code>${t.Maghrib || '-'}</code>`,
      `🌌 نیمه‌شب شرعی: <code>${t.Midnight || '-'}</code>`,
      '━━━━━━━━━━━━━━━━━━━━━━',
      `✨ ارائه شده توسط <b>${shopName}</b>`,
    ].join('\n');
  } catch {
    return `⚠️ استعلام اوقات شرعی برای «${cleanCity}» با خطا مواجه شد. لطفاً نام شهر را به انگلیسی (مثل Tehran، Mashhad یا Shiraz) ارسال کنید.`;
  }
}

export type BotConnectionState = 'online' | 'connecting' | 'disconnected';

export interface BotConnectionHealth {
  state: BotConnectionState;
  is_polling: boolean;
  latency_ms: number | null;
  reconnect_attempts: number;
  last_attempt_at: string | null;
  last_poll_ok_at: string | null;
  last_error: string | null;
  updates_received: number;
}

export interface BotHealthSummary {
  total: number;
  online: number;
  connecting: number;
  disconnected: number;
  avg_latency_ms: number | null;
}

export interface BotFatherSetupInfo {
  bot_username: string;
  miniapp_url: string;
  menu_button_updated: boolean;
  menu_button_error?: string;
  botfather_commands: {
    setmenubutton: string;
    newapp_url: string;
    short_name_suggestion: string;
    direct_miniapp_link: string;
  };
  steps_fa: string[];
}

export function trimTelegramText(input: string, maxLen: number): string {
  const clean = String(input || '').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen).trim();
  const lastSpace = Math.max(sliced.lastIndexOf(' '), sliced.lastIndexOf('\n'), sliced.lastIndexOf('|'));
  if (lastSpace > Math.floor(maxLen * 0.55)) {
    return sliced.slice(0, lastSpace).replace(/[|،,.\-–—\s]+$/, '').trim();
  }
  return sliced;
}

export async function configureBotTelegramMiniApp(params: {
  token: string;
  target: 'master' | string;
  text?: string;
  knownUsername?: string;
}): Promise<{ ok: boolean; setup?: BotFatherSetupInfo; error?: string }> {
  const me = await telegramApi<TelegramBotInfo>(params.token, 'getMe');
  const username = (me.ok && me.result?.username ? me.result.username : params.knownUsername || '').replace(/^@/, '').trim();
  if (!username && !me.ok) {
    return { ok: false, error: me.description || 'ارتباط با تلگرام برقرار نشد.' };
  }
  const miniappUrl = buildSiteUrl({ miniapp: params.target });
  const isHttps = miniappUrl.startsWith('https://');
  const buttonLabel = (params.text || (params.target === 'master' ? '📱 پنل تمام‌رنگی' : '📱 مینی‌اپ رنگی')).trim().slice(0, 32);

  let menuUpdated = false;
  let menuErr: string | undefined;
  if (isHttps) {
    const res = await telegramApi(params.token, 'setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: buttonLabel,
        web_app: { url: miniappUrl },
      },
    });
    menuUpdated = res.ok;
    if (!res.ok) menuErr = res.description || 'خطا در ثبت دکمه منو';
  } else {
    menuErr = 'برای دکمه منوی مینی‌اپ در تلگرام، دامنه عمومی HTTPS معتبر لازم است.';
  }

  const safeUser = username || 'YourBot';
  return {
    ok: isHttps ? menuUpdated : false,
    error: !menuUpdated ? menuErr : undefined,
    setup: {
      bot_username: safeUser,
      miniapp_url: miniappUrl,
      menu_button_updated: menuUpdated,
      menu_button_error: menuErr,
      botfather_commands: {
        setmenubutton: `/setmenubutton -> @${safeUser} -> ${miniappUrl}`,
        newapp_url: miniappUrl,
        short_name_suggestion: 'pomppanel',
        direct_miniapp_link: `https://t.me/${safeUser}/pomppanel`,
      },
      steps_fa: [
        `۱. دکمه منوی شیشه‌ای تلگرام (${buttonLabel}) به صورت خودکار روی آدرس ${miniappUrl} همگام‌سازی شد.`,
        `۲. برای ثبت دائمی داخل @BotFather، وارد @BotFather شوید و دستور /setmenubutton را ارسال کنید، سپس @${safeUser} را انتخاب کرده و آدرس ${miniappUrl} را وارد کنید.`,
        `۳. برای ساخت لینک مستقیم مینی‌اپ (t.me/${safeUser}/pomppanel)، در @BotFather دستور /newapp را بزنید، @${safeUser} را انتخاب کنید و آدرس Web App را برابر ${miniappUrl} و نام کوتاه را pomppanel بگذارید.`,
      ],
    },
  };
}

export async function applyChildBotTelegramBranding(params: {
  token: string;
  shopName: string;
  description: string;
  botMode: BotModeId;
}): Promise<void> {
  const masterUser = getSetting('master_bot_username', DEFAULT_MASTER_BOT_USERNAME).replace(/^@/, '').trim();
  const modeShortLabels: Record<BotModeId, string> = {
    vpn_shop: 'فروشگاه تخصصی VPN',
    proxy_bot: 'ربات پروکسی MTProto',
    vip_proxy_hub: 'هاب پروکسی VIP',
    anti_filter_uploader: 'ضدفیلتر و ابزار QR',
    file_uploader: 'آپلودر فایل اختصاصی',
    channel_manager: 'مدیریت کانال تلگرام',
    channel_post_studio: 'مرکز فرماندهی و نشر شیشه‌ای | مجموعه پمپ نت محمد',
    telegram_self_bot: 'ربات سلف پیشرفته | مجموعه پمپ نت محمد',
    group_guard: 'ضدلینک و مدیریت گروه',
    auto_responder: 'پاسخگوی خودکار هوشمند',
    vip_subscription: 'مدیریت اشتراک VIP',
    digital_store: 'فروشگاه دیجیتال',
    game_center: 'کلاب بازی و سرگرمی',
    giveaway_club: 'باشگاه قرعه‌کشی و امتیاز',
    anon_messenger: 'پیام‌رسان ناشناس',
    downloader_ai: 'دستیار هوش مصنوعی و QR',
    ai_translator: 'مترجم هوشمند AI',
    support_ticketing: 'پشتیبانی و تیکتینگ',
    form_survey: 'فرم‌ساز و دریافت سفارش',
    referral_contest: 'مسابقه رفرال و دعوت',
    crypto_rates: 'نرخ لحظه‌ای کریپتو',
    music_audio: 'آرشیو موزیک و پادکست',
    movie_series: 'آرشیو فیلم و ویدیو',
    link_shortener: 'کوتاه‌کننده لینک هوشمند',
    reminder_todo: 'یادآور و چک‌لیست کارها',
    note_vault: 'دفترچه یادداشت اختصاصی',
    poll_voting: 'نظرسنجی و رای‌گیری زنده',
    quiz_academy: 'آزمون آنلاین و آموزش',
    ai_writer: 'نویسنده و تولید محتوای AI',
    ai_coder: 'دستیار برنامه‌نویسی AI',
    ai_summarizer: 'خلاصه‌ساز متن و مقاله AI',
    fitness_coach: 'مربی ورزشی و محاسبه BMI',
    restaurant_menu: 'منوی دیجیتال رستوران و سفارش',
    booking_clinic: 'نوبت‌دهی آنلاین',
    realestate_hub: 'بانک املاک و آگهی',
    exchange_gold: 'صرافی و تبدیل نرخ زنده',
    weather_forecast: 'هواشناسی زنده شهرها',
    prayer_calendar: 'اوقات شرعی و تقویم',
    horoscope_fal: 'فال حافظ و پیام روزانه',
    sticker_tool: 'ابزار متن، QR و برچسب',
    news_rss: 'خبرنامه و اطلاع‌رسانی',
    ai_image_prompt: 'مهندس پرامپت تصویرسازی AI',
    invoice_receipt: 'فاکتور رسمی و QR رسید',
    crm_leads: 'CRM و مدیریت سرنخ‌ها',
    url_downloader_pro: 'آنالیز لینک و QR دانلود',
    ocr_text_extractor: 'استخراج متن از تصویر AI',
    voice_transcriber: 'تبدیل ویس به متن AI',
    password_2fa_gen: 'تولید رمز فوق‌امن و Hash',
    unit_converter_calc: 'مبدل واحد و ماشین‌حساب',
    habit_streak_tracker: 'پیگیری عادت‌ها و زنجیره',
    flashcard_leitner: 'فلش‌کارت لایتنر هوشمند',
    secret_whisper_bot: 'نجوا و پیام محرمانه گروهی',
    escrow_mediator: 'واسطه معامله امن Escrow',
    event_rsvp_ticket: 'ثبت‌نام رویداد و بلیت QR',
    edu_course_channel: 'مرکز کانال آموزشی و دکمه فوری',
    cloudflare_worker_ops: 'کنترل کلودفلر ورکر و دامنه اختصاصی',
    site_button_only: 'فقط دکمه ورود فوری به سایت (باز برای همه)',
    blueprint_specialist: 'ربات تخصصی کاتالوگ ۱۰۰۰+ ربات جهان',
    vip_channel_gatekeeper: 'دروازه‌بان کانال VIP و حق عضویت',
    rss_auto_publisher: 'انتشار خودکار اخبار و فید RSS کانال',
    channel_forward_router: 'مبدل و هدایتگر هوشمند پست کانال',
    group_welcome_captcha: 'کپچای ضدربات و خوشامدگویی گروه',
    scheduled_giveaway_host: 'قرعه‌کشی شفاف و شمارشگر کانال',
    uptime_site_monitor: 'مانیتورینگ زنده سایت، SSL و پینگ',
    ecommerce_cart_bot: 'فروشگاه پیشرفته و سبد خرید',
    tournament_bracket_bot: 'مدیریت تورنمنت و جدول امتیازات',
    anonymous_confession_wall: 'دیوار دل‌نوشته و اعتراف ناشناس',
    crypto_airdrop_wallet: 'مدیریت ایردراپ و کیف پول کریپتو',
    podcast_episode_hub: 'هاب تخصصی پادکست و اپیزودها',
    pdf_ebook_library: 'کتابخانه دیجیتال و دانلود PDF',
    study_pomodoro_focus: 'تایمر تمرکز پومودورو و آمار مطالعه',
    regex_json_devtool: 'ابزار برنامه‌نویسی Regex / JSON / JWT',
    daily_expense_ledger: 'حسابداری شخصی و دخل و خرج روزانه',
    all_in_one: 'سوپربات هوشمند همه‌کاره',
  };
  const spec = modeShortLabels[params.botMode] || 'ربات هوشمند تلگرام';
  const brandSignature = `</> ساخته و مدیریت شده توسط ربات‌ساز مادر @${masterUser} | مرکز فرماندهی و نشر شیشه‌ای | مجموعه پمپ نت محمد`;
  const short_description = trimTelegramText(brandSignature, 120);
  const fullDescRaw = [
    `👑 ${params.shopName} — ${spec}`,
    params.description?.trim() ? params.description.trim() : '⚡️ مجهز به پنل تمام‌رنگی آیفونی، دکمه‌های رنگارنگ شیشه‌ای و موتور آنلاین ۲۴/۷',
    '━━━━━━━━━━━━━━━━━━━━━━',
    brandSignature,
  ].join('\n');
  const description = trimTelegramText(fullDescRaw, 512);

  await Promise.allSettled([
    telegramApi(params.token, 'setMyShortDescription', { short_description }),
    telegramApi(params.token, 'setMyDescription', { description }),
    telegramApi(params.token, 'setMyCommands', {
      commands: [
        { command: 'start', description: 'شروع و نمایش منوی اصلی ربات' },
        ...(params.botMode === 'vpn_shop' || params.botMode === 'all_in_one'
          ? [
              { command: 'buy', description: 'خرید اشتراک VPN' },
              { command: 'services', description: 'سرویس‌های من و استعلام مصرف' },
            ]
          : []),
        ...(params.botMode === 'proxy_bot' || params.botMode === 'vip_proxy_hub'
          ? [{ command: 'proxy', description: 'دریافت پروکسی پرسرعت تلگرام' }]
          : []),
        ...(params.botMode === 'crypto_rates' || params.botMode === 'exchange_gold'
          ? [{ command: 'rates', description: 'نرخ لحظه‌ای ارز و کریپتو' }]
          : []),
        ...(params.botMode === 'channel_post_studio' || params.botMode === 'edu_course_channel'
          ? [{ command: 'studio', description: 'باز کردن مرکز فرماندهی و نشر شیشه‌ای' }]
          : []),
        ...(params.botMode === 'cloudflare_worker_ops'
          ? [{ command: 'site', description: 'دریافت لینک سایت کلودفلر و دامنه اختصاصی' }]
          : []),
        ...(params.botMode === 'telegram_self_bot'
          ? [
              { command: 'self', description: 'پنل ربات سلف پمپ نت محمد' },
              { command: 'ping', description: 'تست پینگ زنده سرور و API' },
              { command: 'time', description: 'ساعت و تاریخ زنده تهران' },
            ]
          : []),
      ],
    }),
  ]);
}

interface WizardState {
  step:
    | 'idle'
    | 'create_token'
    | 'create_shop_name'
    | 'create_description'
    | 'ai_chat'
    | 'support_message'
    | 'master_adm_forced'
    | 'master_adm_forced_add'
    | 'master_adm_public_url'
    | 'master_anon_target'
    | 'master_anon_msg'
    | 'master_bp_search'
    | 'master_cf_account'
    | 'master_cf_token'
    | 'master_cf_domain'
    | 'master_reply_msg'
    | 'master_tpl_search';
  pendingToken?: string;
  pendingBotInfo?: TelegramBotInfo;
  pendingShopName?: string;
  pendingDescription?: string;
  pendingBotMode?: BotModeId;
  pendingBlueprintId?: string;
  anonTargetTgId?: string;
  cfAccountId?: string;
  cfApiToken?: string;
  cfCustomDomain?: string;
}

const masterWizardState = new Map<string, WizardState>();
const childCustomerStep = new Map<string, string>(); // key: `${botId}:${tgUserId}`
const childCustomerDiscount = new Map<string, string>(); // active discount code for checkout
const childAnonTarget = new Map<string, string>(); // key: `${botId}:${tgUserId}` -> target telegram_id
const childTransferOrder = new Map<string, string>(); // key: `${botId}:${tgUserId}` -> order_id
const tttGames = new Map<string, { board: Array<'X' | 'O' | ''>; active: boolean }>();
const activeQuizzes = new Map<string, { answerIdx: number; question: string; reward: number }>();
const childAdminDraft = new Map<
  string,
  {
    action: string;
    panelType?: PanelType;
    panelName?: string;
    panelUrl?: string;
    panelUser?: string;
    panelInbound?: string;
    targetId?: string;
  }
>();

const QUIZ_BANK: Array<{ q: string; options: string[]; ans: number }> = [
  { q: 'کدام پروتکل رمزنگاری مدرن و سریع برای تونلینگ شبکه در سرورهای VPN استفاده می‌شود؟', options: ['VLESS / Reality', 'FTP', 'Telnet', 'POP3'], ans: 0 },
  { q: 'مقدار ۱ ترابایت معادل چند گیگابایت باینری (تقریباً) در نظر گرفته می‌شود؟', options: ['۱۰۰ گیگابایت', '۱۰۲۴ گیگابایت', '۵۱۲ گیگابایت', '۲۰۰۰ گیگابایت'], ans: 1 },
  { q: 'پورت پیش‌فرض امن HTTPS در وب کدام است؟', options: ['21', '80', '443', '8080'], ans: 2 },
  { q: 'کدام زبان برنامه‌نویسی برای ساخت هسته ربات‌های سریع تحت وب و Node.js رایج است؟', options: ['TypeScript', 'COBOL', 'Pascal', 'Fortran'], ans: 0 },
  { q: 'استاندارد AES-256-GCM مربوط به چه حوزه‌ای است؟', options: ['طراحی گرافیک', 'رمزنگاری امن داده‌ها', 'فشرده‌سازی ویدئو', 'صفحه‌آرایی'], ans: 1 },
  { q: 'کدام دستور در ربات‌ساز رسمی تلگرام (@BotFather) ربات جدید می‌سازد؟', options: ['/startbot', '/newbot', '/createbot', '/addtoken'], ans: 1 },
  { q: 'پایگاه داده SQLite از کدام نوع پایگاه‌های داده است؟', options: ['گراف‌محور', 'رابطه‌ای و فایل‌محور (SQL)', 'بلوکچین', 'فقط کش رم'], ans: 1 },
  { q: 'کدام یک از موارد زیر از پنل‌های مدیریت ترافیک VPN پشتیبانی‌شده است؟', options: ['Marzban', 'Photoshop', 'Blender', 'Figma'], ans: 0 },
];

const TTT_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function checkTttWinner(board: Array<'X' | 'O' | ''>): 'X' | 'O' | 'draw' | null {
  for (const [a, b, c] of TTT_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }
  if (board.every((cell) => cell !== '')) return 'draw';
  return null;
}

function pickTttBotMove(board: Array<'X' | 'O' | ''>): number {
  const empty = board.map((v, i) => (v === '' ? i : -1)).filter((i) => i >= 0);
  if (empty.length === 0) return -1;
  // 1. Win if possible
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = 'O';
    if (checkTttWinner(copy) === 'O') return idx;
  }
  // 2. Block player win
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = 'X';
    if (checkTttWinner(copy) === 'X') return idx;
  }
  // 3. Center or random
  if (board[4] === '') return 4;
  return empty[Math.floor(Math.random() * empty.length)];
}

export type TgButtonStyle = 'primary' | 'success' | 'danger' | 'glass';

export interface TgInlineButton {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
  switch_inline_query?: string;
  switch_inline_query_current_chat?: string;
  switch_inline_query_chosen_chat?: {
    query?: string;
    allow_user_chats?: boolean;
    allow_bot_chats?: boolean;
    allow_group_chats?: boolean;
    allow_channel_chats?: boolean;
  };
  copy_text?: { text: string };
  style?: TgButtonStyle;
}

export interface TgReplyButton {
  text: string;
  web_app?: { url: string };
  request_contact?: boolean;
  style?: TgButtonStyle;
}

export function sanitizeWebsiteUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let candidate = raw.trim();
  if (!candidate) return '';
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname || !parsed.hostname.includes('.')) return '';
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function extractTelegramToken(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[\u200c\u200d\u200e\u200f\ufeff]/g, '')
    .replace(/[`'"<>]/g, ' ')
    .trim();
  const urlOrRawMatch = cleaned.match(
    /(?:https?:\/\/api\.telegram\.org\/bot)?(\d{5,20}:[A-Za-z0-9_-]{20,140}(?:\/test)?)/
  );
  if (urlOrRawMatch?.[1]) {
    return urlOrRawMatch[1].trim();
  }
  return '';
}

export function looksLikeTelegramToken(text: string): boolean {
  return Boolean(extractTelegramToken(text));
}

export function isPreviewOnlySiteUrl(url: string): boolean {
  return /:\/\/ais-dev-/i.test(url || '');
}

const DEFAULT_GITHUB_REPO_URL = 'https://github.com/uxurx7rh7e7xr73uue73e8/Pomp-Net-Bot-telegram-Mother';
const DEFAULT_GITHUB_PAGES_URL = 'https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother';
const DEFAULT_LIVE_SHARED_URL = 'https://ais-pre-tzldgcnrqvs3p3cqhiazcb-1017788827084.europe-west2.run.app';
const DEFAULT_PUBLIC_SHARE_URL = `https://${DEFAULT_CUSTOM_DOMAIN}`;
const DEFAULT_FALLBACK_RUN_URL = 'https://ais-dev-tzldgcnrqvs3p3cqhiazcb-1017788827084.europe-west2.run.app';

let githubPagesVerified200 = false;
let lastGithubPagesProbeAt = 0;

function triggerGithubPagesProbeIfDue(): void {
  const now = Date.now();
  if (now - lastGithubPagesProbeAt < 5 * 60 * 1000) return;
  lastGithubPagesProbeAt = now;
  fetch(`${DEFAULT_GITHUB_PAGES_URL}/`, { method: 'HEAD', signal: AbortSignal.timeout(3500) })
    .then((r) => {
      githubPagesVerified200 = r.status >= 200 && r.status < 300;
    })
    .catch(() => {
      githubPagesVerified200 = false;
    });
}
triggerGithubPagesProbeIfDue();

export function getPublicSiteUrl(): string {
  triggerGithubPagesProbeIfDue();
  const dbPublic = getSetting('public_app_url', '').trim();
  const cfPublic = getSavedCloudflareWorkerUrl();
  const sharedEnv = (process.env.SHARED_APP_URL || process.env.PUBLIC_APP_URL || '').trim();
  const appEnv = (process.env.APP_URL || '').trim();
  const isUnverifiedGithub = (u: string) => /\.github\.io/i.test(u) && !githubPagesVerified200;
  const isDefaultLiveShared = dbPublic === DEFAULT_LIVE_SHARED_URL;
  const ordered = [
    ...(githubPagesVerified200 && (!dbPublic || isDefaultLiveShared || isPreviewOnlySiteUrl(dbPublic))
      ? [DEFAULT_GITHUB_PAGES_URL]
      : []),
    ...(dbPublic && !isPreviewOnlySiteUrl(dbPublic) && !isUnverifiedGithub(dbPublic) ? [dbPublic] : []),
    ...(sharedEnv ? [sharedEnv] : []),
    DEFAULT_LIVE_SHARED_URL,
    ...(cfPublic ? [cfPublic] : []),
    ...(githubPagesVerified200 ? [DEFAULT_GITHUB_PAGES_URL] : []),
    appEnv,
    DEFAULT_FALLBACK_RUN_URL,
    DEFAULT_PUBLIC_SHARE_URL,
  ];
  for (const raw of ordered) {
    if (!raw || raw.includes('MY_APP_URL')) continue;
    if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(raw)) continue;
    const clean = sanitizeWebsiteUrl(raw);
    if (clean) return clean;
  }
  return DEFAULT_LIVE_SHARED_URL;
}

export function getUpstreamOriginUrl(): string {
  const appEnv = (process.env.APP_URL || '').trim();
  const sharedEnv = (process.env.SHARED_APP_URL || process.env.PUBLIC_APP_URL || '').trim();
  const candidates = [sharedEnv, DEFAULT_FALLBACK_RUN_URL, appEnv];
  for (const raw of candidates) {
    if (!raw || raw.includes('MY_APP_URL')) continue;
    if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(raw)) continue;
    const clean = sanitizeWebsiteUrl(raw);
    if (!clean) continue;
    try {
      const host = new URL(clean).hostname.toLowerCase();
      if (host === DEFAULT_CUSTOM_DOMAIN.toLowerCase() || host.endsWith('.workers.dev')) continue;
      return clean;
    } catch {
      continue;
    }
  }
  return DEFAULT_FALLBACK_RUN_URL;
}

export function buildSiteUrl(params?: Record<string, string>): string {
  const base = getPublicSiteUrl();
  if (!base) return '';
  if (!params || Object.keys(params).length === 0) return base;
  const qs = new URLSearchParams(params).toString();
  return `${base}/?${qs}`;
}

export function buildAuthedSiteUrl(
  tgId: string | undefined | null,
  params: { page: 'builder' | 'bots'; botId?: string; tab?: string }
): string {
  const base = getPublicSiteUrl();
  if (!base) return '';
  const query: Record<string, string> = { page: params.page };
  if (params.botId) query.botId = params.botId;
  if (params.tab) query.tab = params.tab;
  if (tgId && /^\d{4,18}$/.test(String(tgId).trim())) {
    query.tg_auth = createTelegramMagicToken({
      tgId: String(tgId).trim(),
      page: params.page,
      botId: params.botId,
      tab: params.tab,
    });
  }
  return `${base}/?${new URLSearchParams(query).toString()}`;
}

const VIVID_STYLES: Array<'primary' | 'success' | 'danger'> = ['primary', 'success', 'danger'];

function inferButtonStyle(text: string, callbackData?: string): 'primary' | 'success' | 'danger' {
  const s = `${text} ${callbackData || ''}`.toLowerCase();
  if (
    /حذف|پاک|خاموش|توقف|مسدود|لغو|انصراف|بسته|خطا|خروج|اخراج|قفل|رد کردن|ضد|delete|stop|ban|cancel|reject|remove|lock|danger|off|❌|🗑|🔴|⏹|⛔️|🔒|🤫|🧨/.test(
      s
    )
  ) {
    return 'danger';
  }
  if (
    /ساخت|شروع|روشن|خرید|افزودن|ثبت|ذخیره|تایید|شارژ|دریافت|دانلود|فعال|ارسال مستقیم|انتشار|تست|رایگان|کپی|create|start|buy|add|save|approve|confirm|enable|free|publish|active|🚀|✅|🟢|➕|🛍|▶️|♻️|⚡|💎|🎮|🎁/.test(
      s
    )
  ) {
    return 'success';
  }
  if (
    /پنل|تنظیمات|آمار|جستجو|دسته|کاتالوگ|قالب|صفحه|بعدی|قبلی|بازگشت|خانه|سایت|مینی‌اپ|کلودفلر|پشتیبان|راهنما|لینک|گزارش|مدیریت|زبان|دعوت|search|stats|settings|panel|catalog|page|next|prev|home|back|support|help|🌐|📊|⚙️|🔍|📋|📂|📚|🎛|☁️|🖥|🏠|👥|📖|🎧|👑|📣|🧩/.test(
      s
    )
  ) {
    return 'primary';
  }
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  }
  return VIVID_STYLES[hash % VIVID_STYLES.length];
}

function ensureColoredButtonRows(rows: unknown, isInline: boolean): unknown {
  if (!Array.isArray(rows)) return rows;
  return rows.map((row, rIdx) => {
    if (!Array.isArray(row)) return row;
    let prevStyle: 'primary' | 'success' | 'danger' | null = null;
    return row.map((btn, cIdx) => {
      if (!btn || typeof btn !== 'object') return btn;
      const b = btn as Record<string, unknown>;
      if (b.style === 'primary' || b.style === 'success' || b.style === 'danger') {
        prevStyle = b.style;
        return b;
      }
      // Always convert 'glass' or unstyled buttons into vivid multi-colored buttons
      let chosen = inferButtonStyle(
        String(b.text || ''),
        isInline && typeof b.callback_data === 'string' ? b.callback_data : undefined
      );
      if (row.length > 1 && prevStyle && chosen === prevStyle) {
        chosen = VIVID_STYLES[(VIVID_STYLES.indexOf(prevStyle) + rIdx + cIdx + 1) % VIVID_STYLES.length];
      }
      prevStyle = chosen;
      return { ...b, style: chosen };
    });
  });
}

function colorizeReplyMarkupObj(markup: Record<string, unknown>): Record<string, unknown> {
  const nextMarkup: Record<string, unknown> = { ...markup };
  if (Array.isArray(markup.inline_keyboard)) {
    nextMarkup.inline_keyboard = ensureColoredButtonRows(markup.inline_keyboard, true);
  }
  if (Array.isArray(markup.keyboard)) {
    nextMarkup.keyboard = ensureColoredButtonRows(markup.keyboard, false);
  }
  return nextMarkup;
}

function autoStyleReplyMarkup(payload?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!payload || typeof payload !== 'object') return payload;
  let nextPayload: Record<string, unknown> = payload;
  if (payload.reply_markup && typeof payload.reply_markup === 'object') {
    nextPayload = {
      ...nextPayload,
      reply_markup: colorizeReplyMarkupObj(payload.reply_markup as Record<string, unknown>),
    };
  }
  if (Array.isArray(payload.results)) {
    nextPayload = {
      ...nextPayload,
      results: payload.results.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const rec = item as Record<string, unknown>;
        if (!rec.reply_markup || typeof rec.reply_markup !== 'object') return rec;
        return {
          ...rec,
          reply_markup: colorizeReplyMarkupObj(rec.reply_markup as Record<string, unknown>),
        };
      }),
    };
  }
  return nextPayload;
}

function stripButtonStyles(payload: Record<string, unknown>): Record<string, unknown> {
  const markup = payload.reply_markup as Record<string, unknown> | undefined;
  if (!markup || typeof markup !== 'object') return payload;
  const nextMarkup: Record<string, unknown> = { ...markup };
  if (Array.isArray(markup.inline_keyboard)) {
    nextMarkup.inline_keyboard = markup.inline_keyboard.map((row) =>
      Array.isArray(row)
        ? row.map((btn) => {
            if (!btn || typeof btn !== 'object') return btn;
            const { style: _s, ...rest } = btn as Record<string, unknown>;
            return rest;
          })
        : row
    );
  }
  if (Array.isArray(markup.keyboard)) {
    nextMarkup.keyboard = markup.keyboard.map((row) =>
      Array.isArray(row)
        ? row.map((btn) => {
            if (!btn || typeof btn !== 'object') return btn;
            const { style: _s, ...rest } = btn as Record<string, unknown>;
            return rest;
          })
        : row
    );
  }
  return { ...payload, reply_markup: nextMarkup };
}

function replaceWebAppWithUrl(payload: Record<string, unknown>): Record<string, unknown> {
  const markup = payload.reply_markup as Record<string, unknown> | undefined;
  if (!markup || typeof markup !== 'object') return payload;
  const nextMarkup: Record<string, unknown> = { ...markup };
  if (Array.isArray(markup.inline_keyboard)) {
    nextMarkup.inline_keyboard = markup.inline_keyboard.map((row) =>
      Array.isArray(row)
        ? row.map((btn) => {
            if (!btn || typeof btn !== 'object') return btn;
            const b = btn as { web_app?: { url?: string }; [k: string]: unknown };
            if (b.web_app && typeof b.web_app.url === 'string') {
              const { web_app, ...rest } = b;
              return { ...rest, url: web_app.url };
            }
            return b;
          })
        : row
    );
  }
  if (Array.isArray(markup.keyboard)) {
    nextMarkup.keyboard = markup.keyboard
      .map((row) =>
        Array.isArray(row)
          ? row.filter((btn) => !(btn && typeof btn === 'object' && 'web_app' in (btn as Record<string, unknown>)))
          : row
      )
      .filter((row) => !Array.isArray(row) || row.length > 0);
  }
  return { ...payload, reply_markup: nextMarkup };
}

function stripReplyMarkup(payload: Record<string, unknown>): Record<string, unknown> {
  const { reply_markup: _rm, ...rest } = payload;
  return rest;
}

let lastTelegramSendError = '';
const telegramRateLimitUntil = new Map<string, number>();
const telegramUnauthorizedTokenUntil = new Map<string, number>();
const masterAdminNotifyCooldown = new Map<string, number>();
const masterAdminEventCooldown = new Map<string, number>();

function buildTttKeyboard(board: Array<'X' | 'O' | ''>, prefix: string, gameOver: boolean) {
  const rows: TgInlineButton[][] = [];
  for (let r = 0; r < 3; r += 1) {
    const row: TgInlineButton[] = [];
    for (let c = 0; c < 3; c += 1) {
      const idx = r * 3 + c;
      const cell = board[idx];
      row.push({
        text: cell === 'X' ? '❌' : cell === 'O' ? '⭕️' : '⬜️',
        callback_data: gameOver ? `${prefix}:ttt_noop` : `${prefix}:ttt:${idx}`,
        style: cell === 'X' ? 'danger' : cell === 'O' ? 'primary' : undefined,
      });
    }
    rows.push(row);
  }
  rows.push([
    { text: '🔄 بازی جدید دوز', callback_data: `${prefix}:ttt_start`, style: 'success' },
    { text: '🎮 منوی بازی‌ها', callback_data: `${prefix}:menu`, style: 'primary' },
  ]);
  return { inline_keyboard: rows };
}

function buildGameHubKeyboard(prefix: string, includeConvert: boolean) {
  const inline_keyboard: TgInlineButton[][] = [
    [
      { text: '❌⭕️ بازی دوز واقعی (۳×۳)', callback_data: `${prefix}:ttt_start`, style: 'primary' },
      { text: '✊✌️✋ سنگ کاغذ قیچی', callback_data: `${prefix}:rps_menu`, style: 'success' },
    ],
    [
      { text: '🎰 اسلات شانس', callback_data: `${prefix}:slot`, style: 'danger' },
      { text: '🎲 تاس شانس واقعی', callback_data: `${prefix}:dice`, style: 'primary' },
    ],
    [
      { text: '❓ کوییز هوش (+۱۲۰ سکه)', callback_data: `${prefix}:quiz_start`, style: 'primary' },
      { text: '🎯 حدس عدد (+۲۰۰ سکه)', callback_data: `${prefix}:guess_menu`, style: 'success' },
    ],
    [
      { text: '🎁 جایزه روزانه (+۱۰۰ سکه)', callback_data: `${prefix}:daily`, style: 'success' },
      { text: '🏆 جدول برترین‌ها', callback_data: `${prefix}:leaderboard`, style: 'primary' },
    ],
  ];
  if (includeConvert) {
    inline_keyboard.push([{ text: '💱 تبدیل سکه به موجودی کیف پول', callback_data: `${prefix}:convert`, style: 'success' }]);
  }
  inline_keyboard.push([
    { text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: prefix === 'mgame' ? 'mmenu:home' : 'cmenu:home', style: 'danger' },
  ]);
  return { inline_keyboard };
}

function ensureMasterGameProfile(from: { id: number; first_name?: string; username?: string }) {
  const tgId = String(from.id);
  let row = db
    .prepare(`SELECT telegram_id, first_name, username, points, last_daily_at FROM master_game_scores WHERE telegram_id = ?`)
    .get(tgId) as
    | { telegram_id: string; first_name: string; username: string; points: number; last_daily_at: string }
    | undefined;
  if (!row) {
    db.prepare(
      `INSERT INTO master_game_scores (telegram_id, first_name, username, points, last_daily_at) VALUES (?, ?, ?, 0, '')`
    ).run(tgId, from.first_name || 'کاربر', from.username || '');
    row = { telegram_id: tgId, first_name: from.first_name || 'کاربر', username: from.username || '', points: 0, last_daily_at: '' };
  }
  return row;
}

export async function telegramApi<T = unknown>(
  token: string,
  method: string,
  payload?: Record<string, unknown>,
  signal?: AbortSignal
): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number }> {
  const cleanTok = token.trim();
  const tokPrefix = cleanTok.split(':')[0] || cleanTok.slice(0, 12);
  const chatScope = payload && payload.chat_id !== undefined ? `:${String(payload.chat_id)}` : '';
  const rateKey = `${tokPrefix}:${method}${chatScope}`;

  if (method === 'getMe') {
    const unauthUntil = telegramUnauthorizedTokenUntil.get(cleanTok) || 0;
    if (Date.now() < unauthUntil) {
      return { ok: false, error_code: 401, description: 'Unauthorized (cached token cooldown)' };
    }
  }

  if (method !== 'getUpdates') {
    const rateUntil = telegramRateLimitUntil.get(rateKey) || 0;
    if (Date.now() < rateUntil) {
      const remSec = Math.max(1, Math.ceil((rateUntil - Date.now()) / 1000));
      return { ok: false, error_code: 429, description: `Too Many Requests: cooldown ${remSec}s` };
    }
  }

  const runRequestOnce = async (bodyPayload?: Record<string, unknown>) => {
    const controller = new AbortController();
    const timeoutMs = method === 'getUpdates' ? 60000 : 25000;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const endpoint = cleanTok.endsWith('/test')
        ? `https://api.telegram.org/bot${cleanTok.slice(0, -5)}/test/${method}`
        : `https://api.telegram.org/bot${cleanTok}/${method}`;
      const res = await fetch(endpoint, {
        method: bodyPayload ? 'POST' : 'GET',
        headers: bodyPayload ? { 'Content-Type': 'application/json' } : undefined,
        body: bodyPayload ? JSON.stringify(bodyPayload) : undefined,
        signal: controller.signal,
      });
      return (await res.json()) as {
        ok: boolean;
        result?: T;
        description?: string;
        error_code?: number;
        parameters?: { retry_after?: number };
      };
    } catch (err) {
      const isCallerAbort = signal?.aborted === true;
      return {
        ok: false,
        description: isCallerAbort
          ? 'Caller aborted'
          : timedOut
          ? 'Telegram network timeout (transient)'
          : err instanceof Error
          ? err.message
          : 'Telegram network error',
      };
    } finally {
      clearTimeout(timeout);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  };

  const runWithTransientRetry = async (bodyPayload?: Record<string, unknown>) => {
    const maxAttempts = method === 'getUpdates' ? 1 : 3;
    let lastRes: {
      ok: boolean;
      result?: T;
      description?: string;
      error_code?: number;
      parameters?: { retry_after?: number };
    } = { ok: false, description: 'Unknown error' };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (signal?.aborted) {
        return { ok: false, description: 'Caller aborted' };
      }
      lastRes = await runRequestOnce(bodyPayload);
      if (lastRes.ok) return lastRes;

      if (lastRes.error_code === 429) {
        const retryAfterSec =
          typeof lastRes.parameters?.retry_after === 'number' ? lastRes.parameters.retry_after : 10;
        if (retryAfterSec > 5) {
          telegramRateLimitUntil.set(rateKey, Date.now() + Math.min(retryAfterSec, 86400) * 1000);
          break;
        }
      }

      const isTransientNet =
        !lastRes.error_code &&
        !/caller aborted/i.test(lastRes.description || '');
      const isRetryableHttp =
        lastRes.error_code === 429 || (typeof lastRes.error_code === 'number' && lastRes.error_code >= 500);

      if ((isTransientNet || isRetryableHttp) && attempt < maxAttempts && !signal?.aborted) {
        const retryAfterMs =
          lastRes.error_code === 429 && typeof lastRes.parameters?.retry_after === 'number'
            ? Math.min(5000, lastRes.parameters.retry_after * 1000)
            : attempt * 650;
        await new Promise((r) => setTimeout(r, retryAfterMs));
        continue;
      }
      break;
    }
    return lastRes;
  };

  const styledPayload = autoStyleReplyMarkup(payload);
  let res = await runWithTransientRetry(styledPayload);

  if (!res.ok && res.error_code === 400 && styledPayload?.reply_markup) {
    const stage2 = stripButtonStyles(styledPayload);
    res = await runWithTransientRetry(stage2);

    if (!res.ok && res.error_code === 400) {
      const stage3 = replaceWebAppWithUrl(stage2);
      res = await runWithTransientRetry(stage3);
    }

    if (!res.ok && res.error_code === 400) {
      const stage4 = stripReplyMarkup(stage2);
      res = await runWithTransientRetry(stage4);
    }
  }

  if (res.ok && method === 'getMe') {
    telegramUnauthorizedTokenUntil.delete(cleanTok);
  }

  if (!res.ok && method !== 'getUpdates' && !signal?.aborted) {
    if (res.error_code === 401 && method === 'getMe') {
      telegramUnauthorizedTokenUntil.set(cleanTok, Date.now() + 10 * 60 * 1000);
      console.warn(`[TG_API_WARN] getMe 401 Unauthorized for bot ${tokPrefix} (paused 10m)`);
    } else if (res.error_code === 429) {
      console.warn(`[TG_API_WARN] ${method} 429 flood-wait active for ${rateKey}: ${res.description || '429'}`);
    } else {
      lastTelegramSendError = `${method}: ${res.error_code || ''} ${res.description || 'Unknown error'}`.trim();
      console.error(`[TG_API_ERROR] ${lastTelegramSendError}`);
    }
  }
  return res;
}

export function isVpnShopBotRecord(bot: { settings_json?: string; bot_mode?: string }): boolean {
  if (bot.bot_mode === 'vpn_shop') return true;
  if (!bot.settings_json) return false;
  try {
    const parsed = JSON.parse(bot.settings_json) as { bot_mode?: string; vpn_enabled?: boolean };
    return parsed.bot_mode === 'vpn_shop';
  } catch {
    return false;
  }
}

export function sortBotsWithVpnPinnedFirst<
  T extends { settings_json?: string; bot_mode?: string; created_at?: string }
>(bots: T[]): T[] {
  return [...bots].sort((a, b) => {
    const aVpn = isVpnShopBotRecord(a) ? 0 : 1;
    const bVpn = isVpnShopBotRecord(b) ? 0 : 1;
    if (aVpn !== bVpn) return aVpn - bVpn;
    return String(b.created_at || '').localeCompare(String(a.created_at || ''));
  });
}

async function telegramSendDocumentText(
  token: string,
  chatId: number | string,
  filename: string,
  content: string,
  caption?: string,
  replyMarkup?: { inline_keyboard: TgInlineButton[][] }
): Promise<boolean> {
  try {
    const cleanTok = token.trim();
    const endpoint = cleanTok.endsWith('/test')
      ? `https://api.telegram.org/bot${cleanTok.slice(0, -5)}/test/sendDocument`
      : `https://api.telegram.org/bot${cleanTok}/sendDocument`;
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('document', new Blob([content], { type: 'text/plain; charset=utf-8' }), filename);
    if (caption) {
      form.append('caption', caption.slice(0, 1000));
      form.append('parse_mode', 'HTML');
    }
    if (replyMarkup) {
      form.append('reply_markup', JSON.stringify(replyMarkup));
    }
    const res = await fetch(endpoint, { method: 'POST', body: form });
    const json = (await res.json()) as { ok?: boolean };
    return Boolean(json?.ok);
  } catch {
    return false;
  }
}

async function sendMasterCloudflarePanel(masterToken: string, chatId: number | string, runDiagnose = false) {
  const customDomain = getSetting('cloudflare_custom_domain', DEFAULT_CUSTOM_DOMAIN) || DEFAULT_CUSTOM_DOMAIN;
  const workerUrl = getSavedCloudflareWorkerUrl();
  const originUrl = getUpstreamOriginUrl();
  const publicSite = getPublicSiteUrl();
  const diag = runDiagnose ? await diagnoseCloudflareConnectivity(customDomain, originUrl) : null;

  const lines = [
    '☁️ <b>پنل کامل کلودفلر، ورکر و اتصال تمام بات‌ها در تلگرام</b>',
    '━━━━━━━━━━━━━━━━━━━━━━',
    `🌐 دامنه اختصاصی: <code>https://${customDomain}</code>`,
    `⚙️ آدرس Worker فعلی: <code>${workerUrl || 'هنوز مستقر نشده'}</code>`,
    `🔌 سرور مبدا (Origin): <code>${originUrl}</code>`,
    `🌍 لینک عمومی فعلی سایت: <code>${publicSite || 'تنظیم‌نشده'}</code>`,
  ];

  if (diag) {
    lines.push(
      '',
      '📡 <b>گزارش عیب‌یابی زنده لحظه‌ای:</b>',
      `• DNS دامنه: ${diag.dns_ips.length > 0 ? `<code>${diag.dns_ips.join(', ')}</code>` : `❌ ${diag.dns_error || 'ثبت نشده'}`}`,
      `• وضعیت مبدا (Origin): ${diag.origin_ok ? '🟢 آنلاین (200)' : `🔴 HTTP ${diag.origin_status || 'Err'}`} — ${diag.origin_note}`,
      `• وضعیت HTTPS دامنه: ${diag.domain_ok ? '🟢 متصل و امن' : `🔴 خطا`} — ${diag.domain_note}`
    );
  }

  lines.push(
    '',
    '✨ <b>قابلیت‌های واقعی روی کلودفلر:</b>',
    '• اجرای تمام ۱,۰۷۴ ربات و ۶ پنل VPN روی دامنه اختصاصی کلودفلر',
    '• ربات مستقل Edge Bot (فروشگاه VPN پین‌شده اول + هوش مصنوعی + کریپتو + مرکز نشر کانال + QR + 2FA)',
    '• دریافت مستقیم فایل‌های <code>worker.js</code>، <code>standalone-edge-bot.js</code> و <code>wrangler.toml</code> در تلگرام'
  );

  await telegramApi(masterToken, 'sendMessage', {
    chat_id: chatId,
    text: lines.join('\n'),
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '📌 🛡 ساخت / مدیریت بات فروش VPN (پین اول)', callback_data: 'mcreate_mode:vpn_shop', style: 'success' }],
        [
          { text: '📡 تست زنده DNS / SSL / مبدا', callback_data: 'master_adm:cf_diagnose', style: 'primary' },
          { text: '🚀 استقرار روی کلودفلر از تلگرام', callback_data: 'master_adm:cf_deploy_start', style: 'success' },
        ],
        [
          { text: '📥 دریافت فایل‌های آماده کلودفلر', callback_data: 'master_adm:cf_scripts', style: 'primary' },
          { text: '🔗 اتصال وب‌هوک ربات مادر روی دامنه', callback_data: 'master_adm:cf_webhook_master', style: 'danger' },
        ],
        ...(publicSite ? [[{ text: '🌐 باز کردن سایت عمومی', url: publicSite, style: 'success' as TgButtonStyle }]] : []),
        [{ text: '👑 بازگشت به پنل مدیر کل', callback_data: 'mmenu:superadmin', style: 'primary' }],
        [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }],
      ],
    },
  });
}

export async function validateTelegramToken(token: string): Promise<{
  ok: boolean;
  bot?: TelegramBotInfo;
  normalizedToken?: string;
  latencyMs?: number;
  error?: string;
  errorCode?: number;
}> {
  const clean = extractTelegramToken(token) || token.trim();
  if (!/^\d{5,20}:[A-Za-z0-9_-]{20,140}(\/test)?$/.test(clean)) {
    return {
      ok: false,
      errorCode: 400,
      error: 'فرمت توکن تلگرام نامعتبر است (همه‌نوع توکن عادی، /test یا پیام فورواردشده @BotFather پشتیبانی می‌شود).',
    };
  }
  const t0 = Date.now();
  const res = await telegramApi<TelegramBotInfo>(clean, 'getMe');
  const latencyMs = Math.max(1, Date.now() - t0);
  if (!res.ok || !res.result || !res.result.is_bot) {
    return {
      ok: false,
      latencyMs,
      errorCode: res.error_code,
      error: res.description || 'توکن توسط Telegram Bot API رد شد.',
    };
  }
  return { ok: true, bot: res.result, normalizedToken: clean, latencyMs };
}

export function getActiveMasterBotToken(): string | null {
  const envToken = (process.env.MASTER_BOT_TOKEN || '').trim();
  if (envToken) return envToken;
  const plainSetting = (getSetting('master_bot_token_plain', '') || '').trim();
  if (plainSetting) return plainSetting;
  const encrypted = getSetting('master_bot_token_encrypted', '');
  if (encrypted) {
    try {
      const dec = decryptSecret(encrypted);
      if (dec) return dec;
    } catch {
      // fallback
    }
  }
  return '8986776750:AAFSsZK3bEvQi7XhgkSWqimYWFaq_SKwDFg';
}

export function verifyTelegramWebAppInitData(
  initData: string,
  botToken: string
): {
  ok: boolean;
  user?: { id: number; first_name?: string; last_name?: string; username?: string };
  authDate?: number;
} {
  if (!initData || !botToken) return { ok: false };
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) return { ok: false };
    params.delete('hash');
    const entries: string[] = [];
    for (const [k, v] of Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b))) {
      entries.push(`${k}=${v}`);
    }
    const dataCheckString = entries.join('\n');
    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expectedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(expectedHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false };
    }
    const authDate = Number.parseInt(params.get('auth_date') || '0', 10);
    if (!authDate || Math.abs(Math.floor(Date.now() / 1000) - authDate) > 86400) {
      return { ok: false };
    }
    const userRaw = params.get('user');
    if (!userRaw) return { ok: false };
    const user = JSON.parse(userRaw) as { id: number; first_name?: string; last_name?: string; username?: string };
    if (!user || !user.id) return { ok: false };
    return { ok: true, user, authDate };
  } catch {
    return { ok: false };
  }
}

export async function logAndNotifyMasterAdmin(params: {
  eventType: string;
  severity?: 'info' | 'warning' | 'error' | 'security';
  userId?: string | null;
  botId?: string | null;
  title: string;
  message: string;
  telegramText?: string;
}): Promise<void> {
  const id = crypto.randomUUID();
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const dedupKey = `${params.eventType}:${params.botId || ''}:${params.title}`;
  const isErrorLike = params.eventType === 'bot_error' || params.severity === 'error';
  let notified = 0;

  const masterToken = getActiveMasterBotToken();
  const adminChatId = getSetting('master_admin_telegram_id', MASTER_ADMIN_TELEGRAM_ID);
  const lastNotifyAt = masterAdminNotifyCooldown.get(dedupKey) || 0;
  const shouldNotifyTelegram = !isErrorLike || nowMs - lastNotifyAt > 6 * 60 * 60 * 1000;

  if (masterToken && adminChatId && params.telegramText && shouldNotifyTelegram) {
    if (isErrorLike) masterAdminNotifyCooldown.set(dedupKey, nowMs);
    const safeText = params.telegramText.replace(/\b\d{6,15}:[A-Za-z0-9_-]{25,60}\b/g, '[REDACTED]');
    const payload: Record<string, unknown> = {
      chat_id: adminChatId,
      text: safeText,
      parse_mode: 'HTML',
    };
    if (params.userId) {
      payload.reply_markup = {
        inline_keyboard: [[{ text: '✍️ پاسخ مستقیم به این کاربر', callback_data: `master_reply_user:${params.userId}` }]],
      };
    }
    const sendRes = await telegramApi(masterToken, 'sendMessage', payload);
    if (sendRes.ok) {
      notified = 1;
    }
  }

  const lastEventAt = masterAdminEventCooldown.get(dedupKey) || 0;
  if (isErrorLike && nowMs - lastEventAt < 10 * 60 * 1000) {
    return;
  }
  if (isErrorLike) masterAdminEventCooldown.set(dedupKey, nowMs);

  db.prepare(
    `INSERT INTO platform_events (id, event_type, severity, user_id, bot_id, title, message, notified_master_admin, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.eventType,
    params.severity || 'info',
    params.userId || null,
    params.botId || null,
    params.title,
    params.message,
    notified,
    now
  );
}

function formatIranDateTime(date = new Date()): { date: string; time: string } {
  const d = new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  const t = new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
  return { date: d, time: t };
}

export function buildNewBotReportText(info: {
  userName: string;
  userId: string;
  botName: string;
  botUsername: string;
  userBotsCount: number;
  status: string;
}): string {
  const { date, time } = formatIranDateTime();
  return [
    '🚀 MOHAMMAD POMPNET',
    '━━━━━━━━━━━━━━',
    '',
    '🎉 ربات جدید در شبکه ساخته و روشن شد!',
    '',
    `👤 نام کاربر: ${info.userName}`,
    `🆔 شناسه کاربر: ${info.userId}`,
    '',
    `🤖 نام ربات: ${info.botName}`,
    `🔗 آیدی ربات: @${info.botUsername}`,
    '',
    `📅 تاریخ ساخت: ${date}`,
    `⏰ زمان ساخت: ${time}`,
    '',
    `📊 تعداد ربات‌های کاربر: ${info.userBotsCount}`,
    '',
    `🟢 وضعیت: ${info.status.toUpperCase()}`,
    '',
    '━━━━━━━━━━━━━━',
    'MOHAMMAD POMPNET · CORE ENGINE',
  ].join('\n');
}

// ==========================================
// MASTER BOT — MOHAMMAD POMPNET
// ==========================================

function isPublicBotCreationAllowed(isSuperAdmin: boolean): boolean {
  if (isSuperAdmin) return true;
  return getSetting('public_bot_creation_enabled', 'true') === 'true';
}

function buildTokenWizardStage1Text(selectedMode?: BotModeId): string {
  const masterUser = getSetting('master_bot_username', DEFAULT_MASTER_BOT_USERNAME).replace(/^@/, '').trim();
  const modeLine = selectedMode
    ? `🧩 <b>قالب انتخابی:</b> ${resolveBotModePreset(selectedMode).label}\n`
    : '';
  return [
    '⚡️ <b>درگاه هوشمند ساخت ربات — مرحله ۱ از ۵</b>',
    '━━━━━━━━━━━━━━━━━━━━━━',
    modeLine +
      '🔑 <b>دریافت و ارسال توکن ربات:</b>',
    '   ├ ۱. وارد @BotFather شوید و دستور <code>/newbot</code> را بزنید',
    '   ├ ۲. نام و یوزرنیم ربات (با انتهای <code>bot</code>) را انتخاب کنید',
    '   └ ۳. توکن خام، پیام فورواردشده از @BotFather یا توکن <code>/test</code> را همین‌جا ارسال کنید',
    '',
    `🛡 <i>برای امنیت کامل، پیام حاوی توکن بلافاصله بعد از دریافت از چت پاک می‌شود و برچسب رسمی <code>&lt;/&gt; ساخته و مدیریت شده توسط @${masterUser}</code> روی ربات ثبت می‌گردد.</i>`,
    '',
    '<i>💡 برای لغو و بازگشت به منوی اصلی، دستور /start را ارسال کنید.</i>',
  ].join('\n');
}

function buildTokenWizardInlineMarkup(_selectedMode?: BotModeId): { inline_keyboard: TgInlineButton[][] } {
  return {
    inline_keyboard: [
      [{ text: '🤖 باز کردن @BotFather برای دریافت توکن', url: 'https://t.me/BotFather', style: 'success' }],
      [{ text: '❌ انصراف و بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }],
    ],
  };
}

const ALL_TEMPLATE_BUTTON_ITEMS: Array<{ mode: BotModeId; text: string; style: TgButtonStyle }> = [
  { mode: 'vpn_shop', text: '📌 🛡 فروش VPN (پین اول)', style: 'success' },
  { mode: 'channel_post_studio', text: '📌 👑 مرکز نشر شیشه‌ای پمپ‌نت (پین ۲)', style: 'primary' },
  { mode: 'edu_course_channel', text: '📚 کانال آموزشی و دکمه‌دار', style: 'danger' },
  { mode: 'site_button_only', text: '🌐 ربات فقط دکمه سایت', style: 'primary' },
  { mode: 'cloudflare_worker_ops', text: '☁️ کلودفلر ورکر و دامنه', style: 'primary' },
  { mode: 'telegram_self_bot', text: '⚡ سلف‌بات پمپ‌نت', style: 'danger' },
  { mode: 'proxy_bot', text: '🟢 بات پروکسی MTProto', style: 'success' },
  { mode: 'vip_proxy_hub', text: '💎 هاب پروکسی VIP', style: 'primary' },
  { mode: 'anti_filter_uploader', text: '🧱 ضدفیلتر + QR', style: 'primary' },
  { mode: 'file_uploader', text: '📁 آپلودر فایل', style: 'success' },
  { mode: 'channel_manager', text: '📣 مدیریت کانال', style: 'danger' },
  { mode: 'group_guard', text: '🛡 ضدلینک گروه', style: 'danger' },
  { mode: 'auto_responder', text: '💬 پاسخگوی خودکار', style: 'success' },
  { mode: 'vip_subscription', text: '👑 اشتراک VIP', style: 'primary' },
  { mode: 'digital_store', text: '🛍 فروشگاه دیجیتال', style: 'success' },
  { mode: 'game_center', text: '🎮 کلاب بازی و سکه', style: 'success' },
  { mode: 'giveaway_club', text: '🎁 باشگاه قرعه‌کشی', style: 'danger' },
  { mode: 'anon_messenger', text: '💌 پیام‌رسان ناشناس', style: 'primary' },
  { mode: 'secret_whisper_bot', text: '🤫 نجوا و پیام محرمانه', style: 'danger' },
  { mode: 'downloader_ai', text: '🧠 دستیار AI و QR', style: 'primary' },
  { mode: 'ai_translator', text: '🌍 مترجم هوشمند AI', style: 'success' },
  { mode: 'ai_image_prompt', text: '🎨 پرامپت‌ساز عکس AI', style: 'primary' },
  { mode: 'url_downloader_pro', text: '⬇️ دانلودر و ذخیره لینک', style: 'success' },
  { mode: 'ocr_text_extractor', text: '👁 تبدیل عکس به متن OCR', style: 'primary' },
  { mode: 'voice_transcriber', text: '🎙 تبدیل ویس به متن AI', style: 'danger' },
  { mode: 'ai_writer', text: '✍️ نویسنده و کپشن AI', style: 'success' },
  { mode: 'ai_coder', text: '💻 کدنویسی و دیباگ AI', style: 'primary' },
  { mode: 'ai_summarizer', text: '📑 خلاصه‌ساز متن AI', style: 'danger' },
  { mode: 'crypto_rates', text: '💱 نرخ لحظه‌ای کریپتو', style: 'success' },
  { mode: 'music_audio', text: '🎵 آرشیو موزیک و صدا', style: 'primary' },
  { mode: 'movie_series', text: '🎬 فیلم، سریال و ویدیو', style: 'danger' },
  { mode: 'invoice_receipt', text: '🧾 فاکتور و پیش‌فاکتور', style: 'success' },
  { mode: 'crm_leads', text: '💼 مدیریت مشتری CRM', style: 'primary' },
  { mode: 'escrow_mediator', text: '🤝 واسطه‌گر معامله امن', style: 'danger' },
  { mode: 'event_rsvp_ticket', text: '🎟 بلیط رویداد و QR', style: 'success' },
  { mode: 'password_2fa_gen', text: '🔐 رمزساز و کد 2FA', style: 'danger' },
  { mode: 'unit_converter_calc', text: '📐 تبدیل واحد و محاسبه', style: 'primary' },
  { mode: 'habit_streak_tracker', text: '🔥 عادت‌ساز روزانه', style: 'danger' },
  { mode: 'flashcard_leitner', text: '🧠 فلش‌کارت لایتنر', style: 'success' },
  { mode: 'form_survey', text: '📋 فرم‌ساز و سفارش', style: 'primary' },
  { mode: 'referral_contest', text: '👥 مسابقه رفرال', style: 'success' },
  { mode: 'link_shortener', text: '🔗 کوتاه‌کننده لینک', style: 'danger' },
  { mode: 'reminder_todo', text: '⏰ یادآور و چک‌لیست', style: 'primary' },
  { mode: 'note_vault', text: '📒 دفترچه یادداشت', style: 'success' },
  { mode: 'poll_voting', text: '📊 نظرسنجی شیشه‌ای', style: 'success' },
  { mode: 'quiz_academy', text: '🎓 آزمون آنلاین', style: 'primary' },
  { mode: 'fitness_coach', text: '🏋️ ورزش و BMI', style: 'danger' },
  { mode: 'restaurant_menu', text: '🍕 منوی رستوران و کافه', style: 'success' },
  { mode: 'booking_clinic', text: '📅 نوبت‌دهی آنلاین', style: 'primary' },
  { mode: 'realestate_hub', text: '🏠 بانک املاک و آگهی', style: 'danger' },
  { mode: 'exchange_gold', text: '🪙 صرافی و تبدیل ارز', style: 'success' },
  { mode: 'weather_forecast', text: '🌤 هواشناسی زنده', style: 'primary' },
  { mode: 'prayer_calendar', text: '🕌 اوقات شرعی و تقویم', style: 'success' },
  { mode: 'horoscope_fal', text: '🔮 فال حافظ روزانه', style: 'danger' },
  { mode: 'sticker_tool', text: '🖼 ابزار متن و QR', style: 'primary' },
  { mode: 'news_rss', text: '📰 خبرنامه فوری', style: 'danger' },
  { mode: 'support_ticketing', text: '🎧 پشتیبانی و تیکتینگ', style: 'primary' },
  { mode: 'vip_channel_gatekeeper', text: '🔐 دروازه‌بان کانال VIP', style: 'primary' },
  { mode: 'rss_auto_publisher', text: '📡 خبرخوان RSS به کانال', style: 'success' },
  { mode: 'channel_forward_router', text: '🔄 هدایتگر و واترمارک کانال', style: 'danger' },
  { mode: 'group_welcome_captcha', text: '🧩 کپچای ضدربات گروه', style: 'danger' },
  { mode: 'scheduled_giveaway_host', text: '🎉 قرعه‌کشی شفاف کانال', style: 'success' },
  { mode: 'uptime_site_monitor', text: '📈 مانیتورینگ آپتایم سایت', style: 'primary' },
  { mode: 'ecommerce_cart_bot', text: '🛒 سبد خرید و فروشگاه', style: 'success' },
  { mode: 'tournament_bracket_bot', text: '🏆 تورنمنت و جدول رقابت', style: 'danger' },
  { mode: 'anonymous_confession_wall', text: '🕯 دیوار دل‌نوشته ناشناس', style: 'primary' },
  { mode: 'crypto_airdrop_wallet', text: '🪂 مدیریت ایردراپ کریپتو', style: 'success' },
  { mode: 'podcast_episode_hub', text: '🎙 هاب پادکست و اپیزود', style: 'primary' },
  { mode: 'pdf_ebook_library', text: '📖 کتابخانه دیجیتال PDF', style: 'danger' },
  { mode: 'study_pomodoro_focus', text: '🍅 تایمر مطالعه پومودورو', style: 'success' },
  { mode: 'regex_json_devtool', text: '⚙️ ابزار Regex و JSON', style: 'primary' },
  { mode: 'daily_expense_ledger', text: '💵 حسابداری دخل و خرج', style: 'success' },
  { mode: 'blueprint_specialist', text: '🧩 کاتالوگ ۱۰۰۰+ ربات تخصصی', style: 'danger' },
  { mode: 'all_in_one', text: '💎 سوپربات همه‌کاره', style: 'primary' },
];

function getMasterUserLang(tgKey: string): 'fa' | 'en' {
  return getSetting(`master_lang_${tgKey}`, 'fa') === 'en' ? 'en' : 'fa';
}

function setMasterUserLang(tgKey: string, lang: 'fa' | 'en'): void {
  setSetting(`master_lang_${tgKey}`, lang);
}

function getMasterUserNotifsEnabled(tgKey: string): boolean {
  return getSetting(`master_notif_${tgKey}`, 'true') !== 'false';
}

function setMasterUserNotifsEnabled(tgKey: string, enabled: boolean): void {
  setSetting(`master_notif_${tgKey}`, enabled ? 'true' : 'false');
}

function getMasterReferralCount(tgKey: string): number {
  return Number.parseInt(getSetting(`master_ref_cnt_${tgKey}`, '0'), 10) || 0;
}

function recordMasterReferral(newTgKey: string, referrerTgKey: string): boolean {
  if (!referrerTgKey || !/^\d{4,18}$/.test(referrerTgKey) || newTgKey === referrerTgKey) return false;
  const existingRef = getSetting(`master_ref_by_${newTgKey}`, '');
  if (existingRef) return false;
  setSetting(`master_ref_by_${newTgKey}`, referrerTgKey);
  const nextCount = getMasterReferralCount(referrerTgKey) + 1;
  setSetting(`master_ref_cnt_${referrerTgKey}`, String(nextCount));
  return true;
}

async function sendOrEditMasterMessage(
  token: string,
  chatId: number | string,
  messageId: number | undefined,
  payload: Record<string, unknown>
): Promise<void> {
  const cleanPayload: Record<string, unknown> = {
    disable_web_page_preview: true,
    ...payload,
  };
  if (messageId) {
    const editRes = await telegramApi(token, 'editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      ...cleanPayload,
    });
    if (editRes.ok || String(editRes.description || '').toLowerCase().includes('message is not modified')) {
      return;
    }
  }
  await telegramApi(token, 'sendMessage', {
    chat_id: chatId,
    ...cleanPayload,
  });
}

function buildAllTemplatesInlineKeyboard(
  prefix: 'mcreate_mode' | 'create_type' | 'switch_mode',
  page = 1,
  botIdForSwitch?: string,
  lang: 'fa' | 'en' = 'fa'
): TgInlineButton[][] {
  const cb = (mode: BotModeId) =>
    prefix === 'switch_mode' && botIdForSwitch ? `switch_mode:${botIdForSwitch}:${mode}` : `${prefix}:${mode}`;
  const pageSize = 10; // Exactly 10 bots per page side-by-side in 5 rows x 2 columns
  const totalPages = Math.max(1, Math.ceil(ALL_TEMPLATE_BUTTON_ITEMS.length / pageSize));
  const safePage = Math.max(1, Math.min(totalPages, Number.isFinite(page) ? page : 1));
  const startIdx = (safePage - 1) * pageSize;
  const pageItems = ALL_TEMPLATE_BUTTON_ITEMS.slice(startIdx, startIdx + pageSize);

  const rows: TgInlineButton[][] = [];

  if (prefix !== 'switch_mode') {
    rows.push([
      {
        text: lang === 'en' ? '📚 Open Full 1,000 Bots Catalog' : '📚 باز کردن کاتالوگ کامل ۱,۰۰۰ ربات (همه زیر هم)',
        callback_data: 'mmenu:bp_all:1',
        style: 'success',
      },
    ]);
    rows.push([
      { text: lang === 'en' ? '🔍 Search' : '🔍 جستجو', callback_data: 'mmenu:tpl_search', style: 'primary' },
      { text: lang === 'en' ? '📋 25 Categories (1,000)' : '📋 ۲۵ دسته (۱,۰۰۰+)', callback_data: 'mmenu:bp_cats', style: 'primary' },
    ]);
  }

  for (let i = 0; i < pageItems.length; i += 2) {
    const a = pageItems[i];
    const b = pageItems[i + 1];
    if (b) {
      rows.push([
        { text: a.text, callback_data: cb(a.mode), style: a.style },
        { text: b.text, callback_data: cb(b.mode), style: b.style },
      ]);
    } else {
      rows.push([{ text: a.text, callback_data: cb(a.mode), style: a.style }]);
    }
  }

  const pageCb = (targetPage: number) =>
    prefix === 'switch_mode' && botIdForSwitch
      ? `switch_tpl_page:${botIdForSwitch}:${targetPage}`
      : prefix === 'create_type'
      ? `create_tpl_page:${targetPage}`
      : `mcreate_tpl_page:${targetPage}`;

  if (safePage === 1 && totalPages > 1) {
    rows.push([
      {
        text: lang === 'en' ? `Next (1/${totalPages}) ›` : `‹ بعدی (صفحه ۱ از ${totalPages})`,
        callback_data: pageCb(2),
        style: 'primary',
      },
    ]);
  } else {
    const navRow: TgInlineButton[] = [];
    if (safePage > 1) {
      navRow.push({ text: lang === 'en' ? '‹ Prev' : 'قبلی ›', callback_data: pageCb(safePage - 1), style: 'primary' });
    }
    navRow.push({ text: `📄 ${safePage} / ${totalPages}`, callback_data: 'noop_page', style: 'success' });
    if (safePage < totalPages) {
      navRow.push({ text: lang === 'en' ? 'Next ›' : '‹ بعدی', callback_data: pageCb(safePage + 1), style: 'primary' });
    }
    rows.push(navRow);
  }

  const homeAction: TgInlineButton[] =
    prefix === 'switch_mode' && botIdForSwitch
      ? [{ text: lang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'cmenu:home', style: 'danger' }]
      : [{ text: lang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home', style: 'danger' }];
  rows.push(homeAction);

  return rows;
}

const MASTER_QUICK_MODE_BUTTONS: Record<string, BotModeId> = {
  '📌 🛡 ساخت بات فروش VPN (پین‌شده — اول)': 'vpn_shop',
  '🛡 ساخت بات VPN': 'vpn_shop',
  '📚 ساخت بات کانال آموزشی و دکمه‌دار': 'edu_course_channel',
  '🌐 ساخت بات فقط دکمه سایت (باز برای همه)': 'site_button_only',
  '☁️ ساخت بات کنترل کلودفلر ورکر': 'cloudflare_worker_ops',
  '📢 ساخت بات پست کانال شیشه‌ای': 'channel_post_studio',
  '⚡ ساخت بات سلف پمپ نت': 'telegram_self_bot',
  '⚡ ساخت بات پروکسی': 'proxy_bot',
  '🚀 ساخت هاب پروکسی VIP': 'vip_proxy_hub',
  '📁 ساخت بات آپلودر': 'file_uploader',
  '📣 ساخت بات کانال': 'channel_manager',
  '🛡 ساخت بات ضدلینک گروه': 'group_guard',
  '💬 ساخت بات پاسخگو': 'auto_responder',
  '👑 ساخت بات VIP': 'vip_subscription',
  '🛍 ساخت بات فروشگاه': 'digital_store',
  '🎮 ساخت بات بازی': 'game_center',
  '🎁 ساخت بات قرعه‌کشی': 'giveaway_club',
  '💌 ساخت بات ناشناس': 'anon_messenger',
  '🤫 ساخت بات نجوا و محرمانه': 'secret_whisper_bot',
  '🧠 ساخت بات هوش مصنوعی': 'downloader_ai',
  '🌍 ساخت بات مترجم AI': 'ai_translator',
  '🎨 ساخت بات پرامپت عکس AI': 'ai_image_prompt',
  '⬇️ ساخت بات دانلودر لینک': 'url_downloader_pro',
  '👁 ساخت بات عکس به متن OCR': 'ocr_text_extractor',
  '🎙 ساخت بات ویس به متن AI': 'voice_transcriber',
  '🧾 ساخت بات فاکتور ساز': 'invoice_receipt',
  '💼 ساخت بات CRM مشتری': 'crm_leads',
  '🤝 ساخت بات واسطه‌گر امن': 'escrow_mediator',
  '🎟 ساخت بات بلیط رویداد': 'event_rsvp_ticket',
  '🔐 ساخت بات پسورد و 2FA': 'password_2fa_gen',
  '📐 ساخت بات تبدیل واحد': 'unit_converter_calc',
  '🔥 ساخت بات عادت‌ساز': 'habit_streak_tracker',
  '🧠 ساخت بات فلش‌کارت': 'flashcard_leitner',
  '📋 ساخت بات فرم‌ساز': 'form_survey',
  '👥 ساخت بات مسابقه رفرال': 'referral_contest',
  '💱 ساخت بات ارز و کریپتو': 'crypto_rates',
  '🎧 ساخت بات پشتیبانی': 'support_ticketing',
  '🎵 ساخت بات موزیک': 'music_audio',
  '🎬 ساخت بات فیلم و سریال': 'movie_series',
  '🔗 ساخت بات لینک کوتاه': 'link_shortener',
  '⏰ ساخت بات یادآور': 'reminder_todo',
  '📒 ساخت بات یادداشت': 'note_vault',
  '📊 ساخت بات نظرسنجی': 'poll_voting',
  '🎓 ساخت بات آزمون آنلاین': 'quiz_academy',
  '✍️ ساخت بات نویسنده AI': 'ai_writer',
  '💻 ساخت بات کدنویسی AI': 'ai_coder',
  '📑 ساخت بات خلاصه‌ساز AI': 'ai_summarizer',
  '🏋️ ساخت بات ورزش و BMI': 'fitness_coach',
  '🍕 ساخت بات منوی رستوران': 'restaurant_menu',
  '📅 ساخت بات نوبت‌دهی': 'booking_clinic',
  '🏠 ساخت بات املاک': 'realestate_hub',
  '🪙 ساخت بات صرافی': 'exchange_gold',
  '🌤 ساخت بات هواشناسی': 'weather_forecast',
  '🕌 ساخت بات اوقات شرعی': 'prayer_calendar',
  '🔮 ساخت بات فال حافظ': 'horoscope_fal',
  '🖼 ساخت بات استیکر و QR': 'sticker_tool',
  '📰 ساخت بات خبرنامه': 'news_rss',
  '🔐 ساخت بات دروازه‌بان VIP': 'vip_channel_gatekeeper',
  '📡 ساخت بات RSS خودکار': 'rss_auto_publisher',
  '📈 ساخت بات مانیتورینگ سایت': 'uptime_site_monitor',
  '🛒 ساخت بات سبد خرید': 'ecommerce_cart_bot',
  '📖 ساخت بات کتابخانه PDF': 'pdf_ebook_library',
  '💵 ساخت بات حسابداری روزانه': 'daily_expense_ledger',
};

function getMasterKeyboard(isSuperAdmin: boolean) {
  return getMasterGlassKeyboard(isSuperAdmin);
}

function _oldGetMasterKeyboard(isSuperAdmin: boolean) {
  const masterMiniAppUrl = buildSiteUrl({ miniapp: 'master' });
  const canCreate = isPublicBotCreationAllowed(isSuperAdmin);
  const rows: TgReplyButton[][] = [];
  if (canCreate) {
    rows.push([{ text: '📌 🛡 ساخت بات فروش VPN (پین‌شده — اول)', style: 'success' }]);
  }
  rows.push([{ text: '🌐 ورود فوری به سایت (باز برای همه)', style: 'success' }]);
  if (isSuperAdmin) {
    rows.push([
      { text: '☁️ پنل کلودفلر و تمام بات‌ها', style: 'primary' },
      { text: '👑 پنل مدیر کل (PompNet)', style: 'danger' },
    ]);
  }
  if (canCreate) {
    rows.push([
      { text: '🚀 ساخت ربات جدید (رایگان)', style: 'success' },
      { text: '🤖 ربات‌های من', style: 'primary' },
    ]);
    rows.push([{ text: '🧩 کاتالوگ ۱۰۰۰+ ربات تخصصی جهان', style: 'primary' }]);
    if (masterMiniAppUrl.startsWith('https://')) {
      rows.push([{ text: '📱 مینی‌اپ ساخت و مدیریت ربات', web_app: { url: masterMiniAppUrl }, style: 'success' }]);
    }
    rows.push([
      { text: '📚 ساخت بات کانال آموزشی و دکمه‌دار', style: 'success' },
      { text: '🌐 ساخت بات فقط دکمه سایت (باز برای همه)', style: 'primary' },
    ]);
    rows.push([
      { text: '📢 ساخت بات پست کانال شیشه‌ای', style: 'success' },
      { text: '⚡ ساخت بات سلف پمپ نت', style: 'danger' },
    ]);
    rows.push([
      { text: '☁️ ساخت بات کنترل کلودفلر ورکر', style: 'primary' },
      { text: '⚡ ساخت بات پروکسی', style: 'success' },
    ]);
    rows.push([
      { text: '📁 ساخت بات آپلودر', style: 'success' },
      { text: '📣 ساخت بات کانال', style: 'primary' },
    ]);
    rows.push([
      { text: '🛡 ساخت بات ضدلینک گروه', style: 'primary' },
      { text: '💬 ساخت بات پاسخگو', style: 'success' },
    ]);
    rows.push([
      { text: '🎮 ساخت بات بازی', style: 'success' },
      { text: '💌 ساخت بات ناشناس', style: 'primary' },
    ]);
    rows.push([
      { text: '🤫 ساخت بات نجوا و محرمانه', style: 'danger' },
      { text: '🤝 ساخت بات واسطه‌گر امن', style: 'primary' },
    ]);
    rows.push([
      { text: '🧠 ساخت بات هوش مصنوعی', style: 'primary' },
      { text: '👁 ساخت بات عکس به متن OCR', style: 'primary' },
    ]);
    rows.push([
      { text: '🎙 ساخت بات ویس به متن AI', style: 'danger' },
      { text: '📈 ساخت بات مانیتورینگ سایت', style: 'primary' },
    ]);
    rows.push([
      { text: '🛒 ساخت بات سبد خرید', style: 'success' },
      { text: '💱 ساخت بات ارز و کریپتو', style: 'success' },
    ]);
    rows.push([{ text: '🧩 مشاهده همه ۷۴ قالب اصلی ربات', style: 'primary' }]);
  } else {
    rows.push([{ text: '🤖 ربات‌های من', style: 'primary' }]);
  }
  rows.push([{ text: '⚡ ربات پروکسی @pompnetmtproxy9bot', style: 'success' }]);
  rows.push([{ text: '🌐 ورود به سایت ربات‌ساز و پنل وب', style: 'primary' }]);
  rows.push([
    { text: '🎮 بازی و سرگرمی', style: 'success' },
    { text: '💌 لینک ناشناس من', style: 'primary' },
  ]);
  rows.push([
    { text: '🧠 هوش مصنوعی', style: 'primary' },
    { text: '📊 آمار من', style: 'success' },
  ]);
  rows.push([
    { text: '⚙️ تنظیمات', style: 'primary' },
    { text: '🎧 پشتیبانی', style: 'danger' },
  ]);
  rows.push([{ text: '📚 آموزش', style: 'primary' }]);
  return { keyboard: rows, resize_keyboard: true };
}

function getMasterGlassKeyboard(isSuperAdmin: boolean, lang: 'fa' | 'en' = 'fa') {
  const canCreate = isPublicBotCreationAllowed(isSuperAdmin);
  const masterMiniAppUrl = buildSiteUrl({ miniapp: 'master' });
  const rows: TgInlineButton[][] = [];

  if (canCreate) {
    rows.push([
      {
        text: lang === 'en' ? '🤖 Create Bot (74 Core Templates)' : '🤖 ساخت ربات جدید (۷۴ قالب اصلی)',
        callback_data: 'mmenu:templates:1',
        style: 'success',
      },
    ]);
    rows.push([
      {
        text: lang === 'en' ? '📚 Open Full 1,000 Bots Catalog' : '📚 باز کردن کاتالوگ کامل ۱,۰۰۰ ربات',
        callback_data: 'mmenu:bp_all:1',
        style: 'primary',
      },
      {
        text: lang === 'en' ? '📋 25 Categories' : '📋 ۲۵ دسته‌بندی',
        callback_data: 'mmenu:bp_cats',
        style: 'danger',
      },
    ]);
    rows.push([
      {
        text: lang === 'en' ? '📌 🛡 VPN Shop (Pin 1)' : '📌 🛡 بات فروش VPN',
        callback_data: 'mcreate_mode:vpn_shop',
        style: 'success',
      },
      {
        text: lang === 'en' ? '📌 👑 POMP NET Glass Hub (Pin 2)' : '📌 👑 مرکز نشر شیشه‌ای پمپ‌نت',
        callback_data: 'mmenu:studio_direct',
        style: 'primary',
      },
    ]);
  } else {
    rows.push([
      {
        text: lang === 'en' ? '🔒 Bot Creation Restricted' : '🔒 ساخت ربات موقتاً محدود است',
        callback_data: 'mmenu:create',
        style: 'danger',
      },
    ]);
    rows.push([
      {
        text: lang === 'en' ? '📚 1,000 Bots Catalog' : '📚 مشاهده کاتالوگ ۱,۰۰۰ ربات',
        callback_data: 'mmenu:bp_all:1',
        style: 'primary',
      },
      {
        text: lang === 'en' ? '📌 👑 POMP NET Glass Hub' : '📌 👑 مرکز نشر شیشه‌ای پمپ‌نت',
        callback_data: 'mmenu:studio_direct',
        style: 'success',
      },
    ]);
  }

  rows.push([
    { text: lang === 'en' ? '📊 Statistics' : '📊 آمار زنده', callback_data: 'mmenu:stats', style: 'primary' },
    { text: lang === 'en' ? '🎛 My Bots' : '🎛 ربات‌های من', callback_data: 'mmenu:mybots', style: 'success' },
  ]);
  rows.push([
    { text: lang === 'en' ? '🌐 Language' : '🌐 تغییر زبان', callback_data: 'mmenu:lang', style: 'primary' },
    { text: lang === 'en' ? '⚙️ Settings' : '⚙️ تنظیمات', callback_data: 'mmenu:settings', style: 'danger' },
  ]);
  rows.push([
    { text: lang === 'en' ? '👥 Invite Friends' : '👥 دعوت از دوستان', callback_data: 'mmenu:referral', style: 'success' },
    { text: lang === 'en' ? '📖 More Tools' : '📖 امکانات بیشتر', callback_data: 'mmenu:more', style: 'primary' },
  ]);
  rows.push([
    { text: lang === 'en' ? '🎧 Support' : '🎧 پشتیبانی', callback_data: 'mmenu:support', style: 'danger' },
    { text: lang === 'en' ? '⚡ Proxy Bot' : '⚡ ربات پروکسی', url: POMPNET_PROXY_BOT_URL, style: 'success' },
  ]);

  if (masterMiniAppUrl.startsWith('https://')) {
    rows.push([
      {
        text: lang === 'en' ? '🟣 Full-Color iOS Liquid Glass MiniApp' : '🟣 📱 پنل تمام‌رنگی آیفونی و شیشه‌ای (مینی‌اپ)',
        web_app: { url: masterMiniAppUrl },
        style: 'primary',
      },
    ]);
  }

  if (isSuperAdmin) {
    rows.push([
      { text: lang === 'en' ? '☁️ Cloudflare' : '☁️ پنل کلودفلر', callback_data: 'mmenu:cloudflare', style: 'success' },
      { text: lang === 'en' ? '👑 SuperAdmin' : '👑 پنل مدیریت کل', callback_data: 'mmenu:superadmin', style: 'danger' },
    ]);
  }
  return { inline_keyboard: rows };
}

function buildMasterWelcomeText(lang: 'fa' | 'en' = 'fa'): string {
  const siteUrl = getPublicSiteUrl();
  const supportUrl = 'https://t.me/NovaTunneli';

  if (lang === 'en') {
    return [
      '👑 <b>POMP NET MOHAMMAD · ULTIMATE BOT SYSTEM</b>',
      '',
      '💎 <b>Premium Glass Experience</b> — Build and manage up to 1,000 real Telegram bots with live backend engines.',
      '',
      '✨ <b>What you get:</b>',
      '• 📌 <b>VPN Shop (Pinned #1):</b> 6 real VPN panels, auto-delivery &amp; free trial',
      '• 📌 <b>POMP NET Glass Hub (Pinned #2):</b> Perpetual auto-repeat posts, colored buttons &amp; custom layouts',
      '• 📚 <b>Full Catalog:</b> All 74 core templates + all 1,000 specialized bots directly inside Telegram',
      '• ☁️ Free 24/7 hosting with Cloudflare Worker &amp; Web Dashboard',
      '• 🎛 Complete colored glass management panel inside every bot',
      '',
      '💡 Tap «<b>🤖 Create Bot</b>» or «<b>📚 Open Full 1,000 Bots Catalog</b>» below!',
      '',
      `🔔 <a href="${siteUrl}">Web Panel &amp; Mini App</a>   📑 <a href="${supportUrl}">Support (@NovaTunneli)</a>`,
    ].join('\n');
  }

  return [
    '👑 <b>POMP NET MOHAMMAD · ربات‌ساز تمام‌شیشه‌ای پمپ نت</b>',
    '',
    '⚡ <b>ULTIMATE BOT MANAGEMENT SYSTEM — 💎 Premium Glass Experience</b>',
    '🤖 ربات تلگرام خودتان را بسازید و تا ۱,۰۰۰ ربات واقعی را بدون کدنویسی مدیریت کنید.',
    '',
    '✨ <b>امکانات فعال در کل مجموعه:</b>',
    '• 📌 <b>پین اول:</b> بات فروش تخصصی VPN با ۶ پنل واقعی و تست آنی',
    '• 📌 <b>پین دوم:</b> مرکز فرماندهی و نشر شیشه‌ای پمپ‌نت (تکرار همیشگی، دکمه رنگی شیشه‌ای و چیدمان خاص)',
    '• 📚 <b>بانک کامل ربات‌ها:</b> ۷۴ قالب اصلی + تمام ۱,۰۰۰ ربات تخصصی زیر هم با دکمه‌های شیشه‌ای رنگی',
    '• ☁️ میزبانی ۲۴/۷ رایگان، پنل کلودفلر ورکر و مینی‌اپ شیشه‌ای تمام‌رنگی',
    '• 🎛 پنل مدیریت کامل داخل هر ربات با دکمه‌های شیشه‌ای رنگی',
    '',
    '💡 روی «<b>ساخت ربات جدید</b>» یا «<b>باز کردن کاتالوگ کامل ۱,۰۰۰ ربات</b>» در پایین بزنید!',
    '',
    `🔔 <a href="${siteUrl}">ورود به پنل وب و کلودفلر</a>   📑 <a href="${supportUrl}">پشتیبانی مستقیم (@NovaTunneli)</a>`,
  ].join('\n');
}

export function ensureTelegramPlatformUser(from: {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}): { id: string; username: string; full_name: string; status: string; max_bots_limit: number; ai_daily_limit: number } {
  const tgId = String(from.id);
  const existing = db
    .prepare(`SELECT id, username, full_name, status, max_bots_limit, ai_daily_limit FROM users WHERE telegram_id = ?`)
    .get(tgId) as
    | { id: string; username: string; full_name: string; status: string; max_bots_limit: number; ai_daily_limit: number }
    | undefined;

  const now = new Date().toISOString();
  if (existing) {
    db.prepare(`UPDATE users SET last_active_at = ? WHERE id = ?`).run(now, existing.id);
    return existing;
  }

  const isMasterAdmin = tgId === MASTER_ADMIN_TELEGRAM_ID;
  const userId = crypto.randomUUID();
  const fullName = [from.first_name, from.last_name].filter(Boolean).join(' ').trim() || `کاربر ${tgId}`;
  const baseUsername = (from.username || `tg_${tgId}`).replace(/[^A-Za-z0-9_]/g, '').slice(0, 28) || `tg_${tgId}`;
  const conflict = db.prepare(`SELECT id FROM users WHERE username = ?`).get(baseUsername);
  const finalUsername = conflict ? `${baseUsername}_${tgId.slice(-4)}` : baseUsername;
  const maxBots = Number.parseInt(getSetting('default_max_bots_per_user', '5'), 10) || 5;
  const aiLimit = Number.parseInt(getSetting('default_ai_daily_limit', '50'), 10) || 50;

  db.prepare(
    `INSERT INTO users (id, telegram_id, username, full_name, email, password_hash, role, status, max_bots_limit, ai_daily_limit, created_at, last_active_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?, 'active', ?, ?, ?, ?)`
  ).run(
    userId,
    tgId,
    finalUsername,
    fullName,
    hashPassword(crypto.randomBytes(24).toString('hex')),
    isMasterAdmin ? 'super_admin' : 'user',
    isMasterAdmin ? 1000 : maxBots,
    isMasterAdmin ? 1000 : aiLimit,
    now,
    now
  );

  if (isMasterAdmin) {
    setSetting('owner_web_claimed', 'false');
  }

  void logAndNotifyMasterAdmin({
    eventType: 'user_registered',
    severity: 'info',
    userId,
    title: 'ثبت‌نام کاربر جدید در ربات مادر',
    message: `کاربر ${fullName} (${tgId}) از طریق تلگرام ثبت‌نام کرد.`,
    telegramText: `🚀 MOHAMMAD POMPNET\n━━━━━━━━━━━━━━\n👤 ثبت‌نام کاربر جدید\nنام: ${fullName}\nشناسه: ${tgId}\nیوزرنیم: @${from.username || 'ندارد'}`,
  });

  return {
    id: userId,
    username: finalUsername,
    full_name: fullName,
    status: 'active',
    max_bots_limit: isMasterAdmin ? 1000 : maxBots,
    ai_daily_limit: isMasterAdmin ? 1000 : aiLimit,
  };
}

export async function createChildFaoximaBot(params: {
  ownerUserId: string;
  ownerDisplayName: string;
  ownerTelegramId: string | null;
  token: string;
  botInfo: TelegramBotInfo;
  shopName: string;
  description: string;
  language: 'fa' | 'en';
  botMode?: BotModeId;
  vpnEnabled?: boolean;
  testAccountEnabled?: boolean;
  gamesEnabled?: boolean;
  anonChatEnabled?: boolean;
  aiChatEnabled?: boolean;
  proxyEnabled?: boolean;
  qrEnabled?: boolean;
  allowBuilderPromo?: boolean;
  allowReconnectForOwner?: boolean;
  blueprintId?: string;
  siteButtonOnly?: boolean;
}): Promise<{ ok: boolean; botId?: string; error?: string; reconnected?: boolean }> {
  const owner = db
    .prepare(`SELECT id, status, max_bots_limit FROM users WHERE id = ?`)
    .get(params.ownerUserId) as { id: string; status: string; max_bots_limit: number } | undefined;

  if (!owner) return { ok: false, error: 'حساب کاربری یافت نشد.' };
  if (owner.status === 'banned') return { ok: false, error: 'حساب کاربری شما مسدود شده است.' };

  const dup = db
    .prepare(`SELECT id, owner_user_id, settings_json FROM bots WHERE telegram_bot_id = ?`)
    .get(String(params.botInfo.id)) as { id: string; owner_user_id: string; settings_json: string } | undefined;

  const botMode: BotModeId = params.botMode || 'all_in_one';
  const preset = resolveBotModePreset(botMode);
  const blueprintInfo = params.blueprintId ? getBlueprintById(params.blueprintId) : undefined;
  const vpnEnabled = params.vpnEnabled ?? preset.vpn_enabled;
  const testAccountEnabled = params.testAccountEnabled ?? preset.test_account_enabled;
  const gamesEnabled = params.gamesEnabled ?? preset.games_enabled;
  const anonChatEnabled = params.anonChatEnabled ?? preset.anon_chat_enabled;
  const aiChatEnabled = params.aiChatEnabled ?? preset.ai_chat_enabled;
  const proxyEnabled = params.proxyEnabled ?? preset.proxy_enabled;
  const qrEnabled = params.qrEnabled ?? preset.qr_enabled;
  const allowBuilderPromo = params.allowBuilderPromo ?? preset.allow_builder_promo;
  const siteButtonOnly = params.siteButtonOnly ?? (botMode === 'site_button_only');

  const welcomeByModeFa: Record<BotModeId, string> = {
    channel_post_studio: `👑 به مرکز فرماندهی و نشر شیشه‌ای «${params.shopName}» خوش آمدید!\n\n✨ بنر/ویدیو بفرستید، کپشن بسازید، دکمه‌های رنگارنگ شیشه‌ای با چیدمان خاص بچینید و در کانال یا گپ و پیوی منتشر کنید:`,
    edu_course_channel: `📚 به مرکز آموزشی و نشر شیشه‌ای «${params.shopName}» خوش آمدید!\n\n✨ مطالب آموزشی خود را با عنوان، متن، توضیحات کامل و دکمه‌های رنگی ورود فوری به کانال بسازید و منتشر کنید:`,
    cloudflare_worker_ops: `☁️ به مرکز کنترل کلودفلر ورکر و دامنه اختصاصی «${params.shopName}» خوش آمدید!\n\n🌐 لینک مستقیم سایت باز برای همه کاربران (mohammadpompnetpanel.paroond.ir) و اسکریپت‌های Cloudflare Worker در اختیار شماست:`,
    site_button_only: `🌐 به درگاه رسمی «${params.shopName}» خوش آمدید!\n\n👇 برای ورود فوری و مستقیم به وب‌سایت روی دکمه شیشه‌ای زیر بزنید:`,
    blueprint_specialist: blueprintInfo
      ? `🧩 به ربات تخصصی «${blueprintInfo.title}» (${params.shopName}) خوش آمدید!\n📂 دسته: ${blueprintInfo.categoryTitle}\n✨ ${blueprintInfo.desc}`
      : `🧩 به ربات تخصصی پیشرفته «${params.shopName}» خوش آمدید!`,
    telegram_self_bot: `⚡ به ربات سلف پیشرفته «${params.shopName}» (مجموعه پمپ نت محمد) خوش آمدید!\n\n🛡 ضدحذف و ضدویرایش واقعی Business API، منشی هوشمند AI، ساعت زنده بیو، دستورات نقطه‌ای (.ping .time .font .anim) و خروجی سلف شخصی در اختیار شماست:`,
    vpn_shop: `🛡 به فروشگاه تخصصی «${params.shopName}» خوش آمدید!\n\n⚡️ خرید آنی اشتراک، دریافت سرویس تست، مشاهده حجم و تمدید خودکار فقط از منوی زیر:`,
    proxy_bot: `⚡ به ربات رسمی پروکسی «${params.shopName}» خوش آمدید!\n\n🚀 برای اتصال فوری به تلگرام بدون نیاز به فیلترشکن، از دکمه‌های پروکسی شیشه‌ای زیر استفاده کنید:`,
    vip_proxy_hub: `⚡ به هاب پروکسی پرسرعت VIP «${params.shopName}» خوش آمدید!\n\n🛡 پروکسی‌های اختصاصی MTProto و SOCKS5 آماده اتصال با یک کلیک:`,
    anti_filter_uploader: `🛡 به ربات ضدفیلتر و ابزار QR «${params.shopName}» خوش آمدید!\n\n⚡ پروکسی‌های پرسرعت و ساخت فوری QR Code در اختیار شماست:`,
    file_uploader: `📁 به ربات آپلودر و اشتراک فایل «${params.shopName}» خوش آمدید!\n\n🔗 فایل‌ها و محتواهای خود را با لینک اختصاصی دریافت یا منتشر کنید:`,
    channel_manager: `📣 به ربات مدیریت کانال «${params.shopName}» خوش آمدید!\n\n✨ پست‌های شیشه‌ای دکمه‌دار بسازید و مستقیم در کانال منتشر کنید:`,
    group_guard: `🛡 به ربات ضدلینک و مدیریت هوشمند گروه «${params.shopName}» خوش آمدید!\n\n🤖 ربات را در گروه خود ادمین کنید تا قوانین و لینک‌ها کنترل شوند:`,
    auto_responder: `💬 به ربات پاسخگوی خودکار «${params.shopName}» خوش آمدید!\n\n⚡️ پیام یا کلمه کلیدی خود را بفرستید تا پاسخ فوری دریافت کنید:`,
    vip_subscription: `👑 به ربات عضویت و اشتراک VIP «${params.shopName}» خوش آمدید!\n\nبرای خرید اشتراک یا مدیریت سرویس خود از منوی زیر انتخاب کنید:`,
    digital_store: `🛍 به فروشگاه محصولات دیجیتال «${params.shopName}» خوش آمدید!\n\n💎 محصولات و لایسنس‌های فعال را از منوی زیر انتخاب کنید:`,
    game_center: `🎮 به کلاب بازی و رقابت «${params.shopName}» خوش آمدید!\n\n🪙 دوز آنلاین ۳×۳، سنگ‌کاغذقیچی، اسلات و کوییز بزنید و سکه جایزه بگیرید:`,
    giveaway_club: `🎁 به باشگاه جوایز و امتیاز «${params.shopName}» خوش آمدید!\n\n🪙 امتیاز جمع کنید و دوستان خود را دعوت کنید:`,
    anon_messenger: `💌 به ربات پیام‌رسان ناشناس «${params.shopName}» خوش آمدید!\n\n🔐 لینک اختصاصی ناشناس خود را بسازید یا بدون نام پیام ارسال کنید:`,
    downloader_ai: `🧠 به دستیار هوش مصنوعی و ابزار QR «${params.shopName}» خوش آمدید!\n\n✨ سوال بپرسید، متن تولید کنید یا QR Code بسازید:`,
    ai_translator: `🌍 به ربات مترجم و ویراستار هوشمند «${params.shopName}» خوش آمدید!\n\n✨ زبان مقصد را انتخاب کنید و متن را برای ترجمه فوری بفرستید:`,
    support_ticketing: `🎧 به مرکز پشتیبانی «${params.shopName}» خوش آمدید!\n\n📩 برای ارسال پیام یا پیگیری تیکت خود از منوی زیر اقدام کنید:`,
    form_survey: `📋 به ربات فرم‌ساز و ثبت سفارش «${params.shopName}» خوش آمدید!\n\n📝 برای ثبت فرم یا درخواست جدید روی دکمه زیر بزنید:`,
    referral_contest: `👥 به ربات مسابقه‌ی زیرمجموعه‌گیری «${params.shopName}» خوش آمدید!\n\n🏆 لینک دعوت خود را بگیرید و به برترین دعوت‌کننده جایزه ببرید:`,
    crypto_rates: `💱 به ربات نرخ لحظه‌ای ارز و کریپتو «${params.shopName}» خوش آمدید!\n\n📊 نرخ زنده بیت‌کوین، اتریوم، تتر، تون‌کوین و ترون را همین لحظه ببینید:`,
    music_audio: `🎵 به ربات آرشیو موزیک و پادکست «${params.shopName}» خوش آمدید!\n\n🎧 آهنگ‌ها و فایل‌های صوتی را از آرشیو بشنوید و دانلود کنید:`,
    movie_series: `🎬 به ربات آرشیو فیلم و سریال «${params.shopName}» خوش آمدید!\n\n🍿 ویدیوها و قسمت‌های منتشرشده را مستقیم دریافت کنید:`,
    link_shortener: `🔗 به ربات کوتاه‌کننده لینک «${params.shopName}» خوش آمدید!\n\n⚡️ لینک طولانی خود را بفرستید تا لینک کوتاه تلگرامی با آمار کلیک دریافت کنید:`,
    reminder_todo: `⏰ به ربات مدیریت کارها و یادآور «${params.shopName}» خوش آمدید!\n\n✅ کارهای روزانه خود را ثبت، پیگیری و مدیریت کنید:`,
    note_vault: `📒 به ربات دفترچه یادداشت اختصاصی «${params.shopName}» خوش آمدید!\n\n🔐 یادداشت‌ها و متن‌های مهم خود را ذخیره و مدیریت کنید:`,
    poll_voting: `📊 به ربات نظرسنجی و رای‌گیری «${params.shopName}» خوش آمدید!\n\n🗳 در نظرسنجی‌های فعال شرکت کنید و نتایج زنده را ببینید:`,
    quiz_academy: `🎓 به ربات آزمون آنلاین و آموزش «${params.shopName}» خوش آمدید!\n\n📝 در آزمون شرکت کنید و امتیاز علمی خود را بالا ببرید:`,
    ai_writer: `✍️ به ربات نویسنده و تولید محتوای AI «${params.shopName}» خوش آمدید!\n\n✨ موضوع را بنویسید تا کپشن، پست یا مقاله حرفه‌ای تحویل بگیرید:`,
    ai_coder: `💻 به ربات دستیار برنامه‌نویسی و دیباگ AI «${params.shopName}» خوش آمدید!\n\n🛠 کد یا سوال برنامه‌نویسی خود را ارسال کنید:`,
    ai_summarizer: `📑 به ربات خلاصه‌ساز هوشمند AI «${params.shopName}» خوش آمدید!\n\n📌 متن یا مقاله طولانی خود را بفرستید تا فوری خلاصه شود:`,
    fitness_coach: `🏋️ به ربات تناسب اندام و BMI «${params.shopName}» خوش آمدید!\n\n💪 قد و وزن خود را محاسبه کنید یا برنامه ورزشی بگیرید:`,
    restaurant_menu: `🍕 به منوی دیجیتال رستوران و کافه «${params.shopName}» خوش آمدید!\n\n🍽 منو را ببینید و سفارش خود را مستقیم ارسال کنید:`,
    booking_clinic: `📅 به سیستم نوبت‌دهی آنلاین «${params.shopName}» خوش آمدید!\n\n🕒 برای رزرو نوبت، دکمه ثبت نوبت را بزنید:`,
    realestate_hub: `🏠 به بانک املاک و آگهی «${params.shopName}» خوش آمدید!\n\n🔑 فایل‌های خرید و اجاره را مشاهده یا آگهی ثبت کنید:`,
    exchange_gold: `🪙 به ربات صرافی و تبدیل ارز «${params.shopName}» خوش آمدید!\n\n💱 نرخ زنده و محاسبه سریع تبدیل مبلغ در اختیار شماست:`,
    weather_forecast: `🌤 به ربات هواشناسی زنده «${params.shopName}» خوش آمدید!\n\n🌡 نام شهر را ارسال کنید تا دمای فعلی و وضعیت آسمان نمایش داده شود:`,
    prayer_calendar: `🕌 به ربات اوقات شرعی و تقویم «${params.shopName}» خوش آمدید!\n\n🕰 نام شهر را بفرستید تا اوقات شرعی امروز و تاریخ شمسی نمایش داده شود:`,
    horoscope_fal: `🔮 به ربات فال حافظ «${params.shopName}» خوش آمدید!\n\n✨ نیت کنید و دکمه «گرفتن فال حافظ» را بزنید:`,
    sticker_tool: `🖼 به ربات ابزار متن و QR «${params.shopName}» خوش آمدید!\n\n📲 متن یا لینک خود را بفرستید تا QR کد و کارت متن زیبا بسازیم:`,
    news_rss: `📰 به ربات خبرنامه و اطلاع‌رسانی «${params.shopName}» خوش آمدید!\n\n🗞 جدیدترین اخبار و اطلاعیه‌ها را همین‌جا بخوانید:`,
    ai_image_prompt: `🎨 به ربات مهندس پرامپت عکس AI «${params.shopName}» خوش آمدید!\n\n✨ ایده خود را به فارسی یا انگلیسی بنویسید تا پرامپت حرفه‌ای Midjourney / Flux / Gemini تحویل بگیرید:`,
    invoice_receipt: `🧾 به ربات صدور فاکتور و پیش‌فاکتور «${params.shopName}» خوش آمدید!\n\n💼 فاکتور رسمی مشتری، مالیات، کد QR پیگیری و آرشیو فاکتورها را آنی بسازید:`,
    crm_leads: `💼 به ربات مدیریت مشتریان و سرنخ‌ها (CRM) «${params.shopName}» خوش آمدید!\n\n📊 مشتریان، شماره تماس، وضعیت پیگیری و یادداشت‌های فروش خود را مدیریت کنید:`,
    url_downloader_pro: `⬇️ به ربات دانلودر و استخراج لینک «${params.shopName}» خوش آمدید!\n\n🔗 لینک فایل یا صفحه وب را ارسال کنید تا لینک مستقیم، QR و متادیتا دریافت کنید:`,
    ocr_text_extractor: `👁 به ربات استخراج هوشمند متن از عکس (OCR) «${params.shopName}» خوش آمدید!\n\n📷 عکس صفحه کتاب، جزوه یا سند را ارسال کنید تا متن کامل آن استخراج و تایپ شود:`,
    voice_transcriber: `🎙 به ربات تبدیل ویس و صدا به متن AI «${params.shopName}» خوش آمدید!\n\n🗣 ویس یا فایل صوتی خود را بفرستید تا متن دقیق و خلاصه آن آماده شود:`,
    password_2fa_gen: `🔐 به ربات ساخت رمز عبور امن و کد 2FA «${params.shopName}» خوش آمدید!\n\n🛡 رمزهای قدرتمند تصادفی بسازید یا کد ۶ رقمی TOTP خود را استخراج کنید:`,
    unit_converter_calc: `📐 به ربات تبدیل واحد و ماشین‌حساب علمی «${params.shopName}» خوش آمدید!\n\n🧮 عبارات ریاضی یا تبدیل طول، وزن، دما و ارز را سریع محاسبه کنید:`,
    habit_streak_tracker: `🔥 به ربات ردیاب عادت و استریک روزانه «${params.shopName}» خوش آمدید!\n\n🏆 عادت‌های روزانه بسازید، تیک بزنید و رکورد استریک خود را بالا ببرید:`,
    flashcard_leitner: `🧠 به ربات فلش‌کارت و جعبه لایتنر «${params.shopName}» خوش آمدید!\n\n📚 لغات و نکات درسی را اضافه کنید و با مرور هوشمند به خاطر بسپارید:`,
    secret_whisper_bot: `🤫 به ربات نجوا و پیام محرمانه «${params.shopName}» خوش آمدید!\n\n🔐 پیام مخفی بسازید تا فقط گیرنده مجاز بتواند آن را باز کند و بخواند:`,
    escrow_mediator: `🤝 به ربات واسطه‌گر معامله امن «${params.shopName}» خوش آمدید!\n\n🛡 معامله امن بین خریدار و فروشنده با کد پیگیری و تایید مراحل:`,
    event_rsvp_ticket: `🎟 به ربات ثبت‌نام رویداد و بلیط QR «${params.shopName}» خوش آمدید!\n\n🎫 رویدادها را ببینید و بلیط اختصاصی خود را همراه QR کد ورودی دریافت کنید:`,
    vip_channel_gatekeeper: `🔐 به دروازه‌بان کانال VIP «${params.shopName}» خوش آمدید!\n\n🎫 عضویت خود را تایید کنید و لینک دعوت اختصاصی کانال VIP را دریافت نمایید:`,
    rss_auto_publisher: `📡 به ربات خبرخوان و ناشر خودکار RSS «${params.shopName}» خوش آمدید!\n\n🗞 فیدهای خبری را متصل کنید تا جدیدترین مطالب را رصد و به کانال ارسال کند:`,
    channel_forward_router: `🔄 به هدایتگر و واترمارک‌گذار پست کانال «${params.shopName}» خوش آمدید!\n\n📣 پست‌ها را به فرمت اختصاصی با امضای کانال بازنشر کنید:`,
    group_welcome_captcha: `🧩 به ربات ضدربات و کپچای گروه «${params.shopName}» خوش آمدید!\n\n🛡 تایید هویت اعضای جدید با معادله ریاضی در گروه به صورت خودکار انجام می‌شود:`,
    scheduled_giveaway_host: `🎉 به میزبان قرعه‌کشی شفاف «${params.shopName}» خوش آمدید!\n\n🎁 در قرعه‌کشی شرکت کنید و لیست برندگان را زنده ببینید:`,
    uptime_site_monitor: `📈 به ربات مانیتورینگ آپتایم سایت «${params.shopName}» خوش آمدید!\n\n🌐 وضعیت زنده HTTP، پینگ و سلامت سرور وب‌سایت‌ها را بررسی کنید:`,
    ecommerce_cart_bot: `🛒 به فروشگاه و سبد خرید هوشمند «${params.shopName}» خوش آمدید!\n\n🛍 محصولات را به سبد خرید اضافه کنید و سفارش خود را با کد پیگیری ثبت نمایید:`,
    tournament_bracket_bot: `🏆 به سیستم مدیریت تورنمنت «${params.shopName}» خوش آمدید!\n\n🎮 تیم یا بازیکن خود را ثبت کنید و جدول امتیازات را ببینید:`,
    anonymous_confession_wall: `🕯 به دیوار دل‌نوشته و اعتراف ناشناس «${params.shopName}» خوش آمدید!\n\n💌 متن ناشناس بفرستید تا پس از تایید مدیر در دیوار منتشر شود:`,
    crypto_airdrop_wallet: `🪂 به مرکز مدیریت ایردراپ «${params.shopName}» خوش آمدید!\n\n👛 آدرس ولت خود را ثبت کنید و امتیاز تسک‌های روزانه بگیرید:`,
    podcast_episode_hub: `🎙 به هاب پادکست و اپیزودهای «${params.shopName}» خوش آمدید!\n\n🎧 جدیدترین قسمت‌های پادکست را بشنوید:`,
    pdf_ebook_library: `📖 به کتابخانه دیجیتال PDF «${params.shopName}» خوش آمدید!\n\n📚 کتاب‌های آموزشی را جستجو و دریافت کنید:`,
    study_pomodoro_focus: `🍅 به دستیار تمرکز پومودورو «${params.shopName}» خوش آمدید!\n\n⏱ چرخه‌های مطالعه ۲۵ دقیقه‌ای خود را ثبت و مدیریت کنید:`,
    regex_json_devtool: `⚙️ به جعبه ابزار برنامه‌نویسان «${params.shopName}» خوش آمدید!\n\n💻 JSON، Base64 یا الگوی Regex بفرستید تا آنالیز شود:`,
    daily_expense_ledger: `💵 به دفتر حسابداری دخل و خرج «${params.shopName}» خوش آمدید!\n\n📊 مخارج و درآمدهای روزانه خود را ثبت و تراز ماهانه بگیرید:`,
    all_in_one: `💎 به سوپربات هوشمند «${params.shopName}» خوش آمدید!\n\n✨ از منوی شیشه‌ای زیر بخش مورد نظر خود را انتخاب کنید:`,
  };

  if (dup) {
    if (params.allowReconnectForOwner && (dup.owner_user_id === params.ownerUserId || params.ownerTelegramId === MASTER_ADMIN_TELEGRAM_ID)) {
      const nowIso = new Date().toISOString();
      const encTok = encryptSecret(params.token);
      let prevSettings: Record<string, unknown> = {};
      try {
        prevSettings = JSON.parse(dup.settings_json || '{}') as Record<string, unknown>;
      } catch {
        prevSettings = {};
      }
      const nextSettings = {
        ...prevSettings,
        bot_mode: botMode,
        ...(params.blueprintId ? { blueprint_id: params.blueprintId } : {}),
        site_button_only: siteButtonOnly,
        welcome_message:
          params.language === 'en'
            ? `Welcome to ${params.shopName}!\nSelect an option below:`
            : welcomeByModeFa[botMode] || welcomeByModeFa.all_in_one,
        vpn_enabled: vpnEnabled,
        test_account_enabled: testAccountEnabled,
        games_enabled: gamesEnabled,
        anon_chat_enabled: anonChatEnabled,
        ai_chat_enabled: aiChatEnabled,
        proxy_enabled: proxyEnabled,
        qr_enabled: qrEnabled,
        allow_builder_promo: allowBuilderPromo,
      };
      db.prepare(
        `UPDATE bots SET token_encrypted = ?, token_plain = ?, is_protected = 1, bot_username = ?, bot_name = ?, shop_name = ?, description = ?, language = ?, status = 'active', settings_json = ?, updated_at = ? WHERE id = ?`
      ).run(
        encTok,
        params.token.trim(),
        params.botInfo.username,
        params.botInfo.first_name,
        params.shopName.trim(),
        params.description.trim(),
        params.language,
        JSON.stringify(nextSettings),
        nowIso,
        dup.id
      );
      syncPermanentBotsRegistry();
      await childBotManager.startBot(dup.id);
      void applyChildBotTelegramBranding({
        token: params.token,
        shopName: params.shopName.trim(),
        description: params.description.trim(),
        botMode,
      });
      return { ok: true, botId: dup.id, reconnected: true };
    }
    return { ok: false, error: 'این ربات تلگرام قبلاً در سیستم ثبت شده است.' };
  }

  const currentCountRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM bots WHERE owner_user_id = ?`)
    .get(params.ownerUserId) as { cnt: number };
  if (currentCountRow.cnt >= owner.max_bots_limit) {
    return {
      ok: false,
      error: `شما به سقف مجاز ساخت ربات (${owner.max_bots_limit} ربات) رسیده‌اید.`,
    };
  }

  const botId = crypto.randomUUID();
  const now = new Date().toISOString();
  const encryptedToken = encryptSecret(params.token);
  const adminIds = params.ownerTelegramId ? [params.ownerTelegramId] : [];
  const defaultSettings = {
    bot_mode: botMode,
    ...(params.blueprintId ? { blueprint_id: params.blueprintId } : {}),
    site_button_only: siteButtonOnly,
    website_url: siteButtonOnly ? getPublicSiteUrl() : '',
    welcome_message:
      params.language === 'en'
        ? `Welcome to ${params.shopName}!\nSelect an option below:`
        : welcomeByModeFa[botMode] || welcomeByModeFa.all_in_one,
    support_username: '@NovaTunneli',
    forced_channel: '',
    trust_channel: '',
    card_number: '',
    card_owner: '',
    referral_bonus_toman: 5000,
    vpn_enabled: vpnEnabled,
    test_account_enabled: testAccountEnabled,
    games_enabled: gamesEnabled,
    anon_chat_enabled: anonChatEnabled,
    ai_chat_enabled: aiChatEnabled,
    proxy_enabled: proxyEnabled,
    qr_enabled: qrEnabled,
    allow_builder_promo: allowBuilderPromo,
    proxies: [],
    maintenance_mode: false,
    ...(botMode === 'telegram_self_bot'
      ? {
          self_anti_delete: true,
          self_anti_edit: true,
          self_ai_secretary: false,
          self_time_bio: true,
          self_typing: true,
        }
      : {}),
  };

  db.prepare(
    `INSERT INTO bots (id, owner_user_id, telegram_bot_id, bot_username, bot_name, shop_name, description, language, token_encrypted, token_plain, is_protected, status, runner_mode, admin_telegram_ids_json, settings_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', 'polling', ?, ?, ?, ?)`
  ).run(
    botId,
    params.ownerUserId,
    String(params.botInfo.id),
    params.botInfo.username,
    params.botInfo.first_name,
    params.shopName.trim(),
    params.description.trim(),
    params.language,
    encryptedToken,
    params.token.trim(),
    JSON.stringify(adminIds),
    JSON.stringify(defaultSettings),
    now,
    now
  );

  syncPermanentBotsRegistry();
  await childBotManager.startBot(botId);
  void applyChildBotTelegramBranding({
    token: params.token,
    shopName: params.shopName.trim(),
    description: params.description.trim(),
    botMode,
  });

  const totalUserBots = currentCountRow.cnt + 1;
  const reportText = buildNewBotReportText({
    userName: params.ownerDisplayName,
    userId: params.ownerTelegramId || params.ownerUserId,
    botName: params.botInfo.first_name,
    botUsername: params.botInfo.username,
    userBotsCount: totalUserBots,
    status: 'ACTIVE',
  });

  await logAndNotifyMasterAdmin({
    eventType: 'bot_created',
    severity: 'info',
    userId: params.ownerUserId,
    botId,
    title: 'ساخت ربات جدید MOHAMMAD POMPNET',
    message: `ربات @${params.botInfo.username} (${params.shopName}) توسط ${params.ownerDisplayName} ساخته و فعال شد.`,
    telegramText: reportText,
  });

  return { ok: true, botId };
}

export async function handleMasterBotUpdate(masterToken: string, update: TelegramUpdate): Promise<void> {
  const isPermanentMode = getSetting('permanent_active_mode', 'true') === 'true';
  if (!isPermanentMode && (getSetting('master_bot_manual_stop', 'false') === 'true' || getSetting('master_bot_status', 'active') === 'stopped')) {
    if (update.callback_query?.id) {
      void telegramApi(masterToken, 'answerCallbackQuery', {
        callback_query_id: update.callback_query.id,
        text: '🔴 ربات مادر موقتاً توسط مالک متوقف شده است.',
        show_alert: true,
      });
    }
    return;
  }
  const masterForcedRaw = getSetting('master_forced_channel', '').trim();

  if (update.inline_query) {
    await handleTelegramInlineQuery(masterToken, null, update.inline_query);
    return;
  }

  // Official Telegram Managed Bot creation webhook/update handler
  if (update.managed_bot?.bot?.id && update.managed_bot?.user?.id) {
    const ownerFrom = update.managed_bot.user;
    const managedBot = update.managed_bot.bot;
    const ownerTgKey = String(ownerFrom.id);
    const ownerIsSuper = ownerTgKey === MASTER_ADMIN_TELEGRAM_ID;
    const ownerUser = ensureTelegramPlatformUser(ownerFrom);
    if (!isPublicBotCreationAllowed(ownerIsSuper)) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: ownerFrom.id,
        text: '🔒 ساخت ربات جدید توسط کاربران عادی در حال حاضر محدود شده است.',
      });
      return;
    }
    const tokenRes = await telegramApi<string>(masterToken, 'getManagedBotToken', {
      user_id: managedBot.id,
    });
    const childToken = typeof tokenRes.result === 'string' ? tokenRes.result.trim() : '';
    if (!tokenRes.ok || !childToken) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: ownerFrom.id,
        text: `⚠️ دریافت توکن خودکار ربات از تلگرام انجام نشد: ${tokenRes.description || 'لطفاً توکن ربات را به‌صورت دستی ارسال کنید.'}`,
      });
      return;
    }
    const existingBot = db
      .prepare(`SELECT id, bot_username FROM bots WHERE telegram_bot_id = ?`)
      .get(String(managedBot.id)) as { id: string; bot_username: string } | undefined;
    if (existingBot) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: ownerFrom.id,
        text: `✅ ربات @${existingBot.bot_username} از قبل در ربات‌ساز مادر متصل و فعال است!`,
        reply_markup: {
          inline_keyboard: [
            [{ text: `🚀 ورود به ربات @${existingBot.bot_username}`, url: `https://t.me/${existingBot.bot_username}`, style: 'success' }],
          ],
        },
      });
      return;
    }
    const botCheck = await validateTelegramToken(childToken);
    const botInfo: TelegramBotInfo =
      botCheck.ok && botCheck.bot
        ? botCheck.bot
        : {
            id: managedBot.id,
            is_bot: true,
            first_name: managedBot.first_name || 'My Bot',
            username: managedBot.username || `bot_${managedBot.id}`,
          };
    const wizMode = masterWizardState.get(ownerTgKey)?.pendingBotMode || 'all_in_one';
    masterWizardState.delete(ownerTgKey);
    const created = await createChildFaoximaBot({
      ownerUserId: ownerUser.id,
      ownerDisplayName: ownerUser.full_name,
      ownerTelegramId: ownerTgKey,
      token: childToken,
      botInfo,
      shopName: botInfo.first_name || botInfo.username,
      description: '',
      language: 'fa',
      botMode: wizMode,
    });
    if (!created.ok || !created.botId) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: ownerFrom.id,
        text: `❌ خطا در راه‌اندازی خودکار ربات:\n${created.error}`,
      });
      return;
    }
    const masterUser = getSetting('master_bot_username', DEFAULT_MASTER_BOT_USERNAME).replace(/^@/, '').trim();
    const switchRows = buildAllTemplatesInlineKeyboard('switch_mode', 1, created.botId);
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: ownerFrom.id,
      text: [
        '🎉 <b>ربات شما به صورت خودکار و رسمی روی ربات‌ساز مادر نصب شد!</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        `🤖 ربات: <b>${botInfo.first_name}</b> (@${botInfo.username})`,
        `</> برچسب رسمی پروفایل: <code>ایجاد و مدیریت شده توسط @${masterUser}</code>`,
        `🧩 قالب فعلی: <b>${resolveBotModePreset(wizMode).label}</b>`,
        '',
        '👇 اگر می‌خواهید نوع ربات را به یکی از قالب‌های اختصاصی زیر تغییر دهید، روی دکمه‌اش بزنید:',
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: `🚀 ورود فوری به ربات @${botInfo.username}`, url: `https://t.me/${botInfo.username}`, style: 'success' }],
          ...switchRows,
          [{ text: '🏠 بازگشت به منوی اصلی ربات مادر', callback_data: 'mmenu:home', style: 'danger' }],
        ],
      },
    });
    return;
  }

  if (update.callback_query) {
    const cq = update.callback_query;
    const chatId = cq.message?.chat.id || cq.from.id;
    const cbMsgId = cq.message?.message_id;
    const tgKey = String(cq.from.id);
    const isSuperAdmin = tgKey === MASTER_ADMIN_TELEGRAM_ID;
    const userLang = getMasterUserLang(tgKey);
    const data = cq.data || '';
    const user = ensureTelegramPlatformUser(cq.from);

    if (data === 'master_check_join') {
      const joinState = await checkForcedChannelJoin(masterToken, masterForcedRaw, cq.from.id);
      if (!joinState.joined) {
        await telegramApi(masterToken, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '❌ هنوز عضو کانال نشده‌اید! ابتدا عضو شوید سپس دکمه بررسی را بزنید.',
          show_alert: true,
        });
        return;
      }
      await telegramApi(masterToken, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '✅ عضویت شما تایید شد!',
      });
      await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
        text: buildMasterWelcomeText(userLang),
        parse_mode: 'HTML',
        reply_markup: getMasterGlassKeyboard(isSuperAdmin, userLang),
      });
      return;
    }

    if (masterForcedRaw && !isSuperAdmin) {
      const joinState = await checkForcedChannelJoin(masterToken, masterForcedRaw, cq.from.id);
      if (!joinState.joined) {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
        const prompt = buildForcedJoinPrompt('MOHAMMAD POMPNET', joinState, 'master_check_join');
        await telegramApi(masterToken, 'sendMessage', { chat_id: chatId, ...prompt });
        return;
      }
    }

    if (data.startsWith('mmenu:')) {
      const sub = data.slice(6);
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });

      if (sub === 'home') {
        masterWizardState.set(tgKey, { step: 'idle' });
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: buildMasterWelcomeText(userLang),
          parse_mode: 'HTML',
          reply_markup: getMasterGlassKeyboard(isSuperAdmin, userLang),
        });
        return;
      }

      if (sub === 'site') {
        const builderUrl = buildAuthedSiteUrl(tgKey, { page: 'builder' });
        const previewWarn =
          builderUrl && isPreviewOnlySiteUrl(builderUrl)
            ? '\n\n⚠️ <i>نکته: دامنه فعلی لینک پیش‌نمایش توسعه است و ممکن است برای سایر کاربران در تلگرام باز نشود. از «پنل مدیریت کل ← تنظیم دامنه عمومی سایت» لینک اصلی را ثبت کنید.</i>'
            : '';
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: builderUrl
            ? `🌐 <b>پنل وب اختصاصی MOHAMMAD POMPNET</b>\n\nبرای ساخت سریع ربات، اتصال پنل‌های VPN، مدیریت کاربران و مشاهده آمار زنده وارد پنل وب شوید:${previewWarn}`
            : '🌐 <b>پنل وب ربات‌ساز روی هسته اصلی فعال است.</b>',
          parse_mode: 'HTML',
          reply_markup: builderUrl
            ? {
                inline_keyboard: [
                  [{ text: '🌐 ورود مستقیم به سایت ربات‌ساز', url: builderUrl, style: 'primary' }],
                  [{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home' }],
                ],
              }
            : { inline_keyboard: [[{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home' }]] },
        });
        return;
      }

      if (sub === 'create') {
        if (!isPublicBotCreationAllowed(isSuperAdmin)) {
          await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
            text: [
              '🔒 <b>ساخت ربات جدید با توکن موقتاً بسته شده است</b>',
              '',
              'در حال حاضر ثبت توکن و ساخت ربات جدید توسط کاربران عادی از سوی مدیریت کل محدود شده است.',
            ].join('\n'),
            parse_mode: 'HTML',
            reply_markup: getMasterGlassKeyboard(isSuperAdmin, userLang),
          });
          return;
        }
        const botsCount = (
          db.prepare(`SELECT COUNT(*) as cnt FROM bots WHERE owner_user_id = ?`).get(user.id) as { cnt: number }
        ).cnt;
        if (botsCount >= user.max_bots_limit) {
          await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
            text: `⚠️ شما به سقف مجاز ساخت همزمان (${user.max_bots_limit} ربات) رسیده‌اید.`,
            reply_markup: getMasterGlassKeyboard(isSuperAdmin, userLang),
          });
          return;
        }
        const currentWiz = masterWizardState.get(tgKey);
        masterWizardState.set(tgKey, { step: 'create_token', pendingBotMode: currentWiz?.pendingBotMode });
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: buildTokenWizardStage1Text(currentWiz?.pendingBotMode),
          parse_mode: 'HTML',
          reply_markup: buildTokenWizardInlineMarkup(currentWiz?.pendingBotMode),
        });
        return;
      }

      if (sub === 'templates' || sub.startsWith('templates:')) {
        if (!isPublicBotCreationAllowed(isSuperAdmin)) {
          await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
            text: '🔒 ساخت ربات جدید با توکن در حال حاضر توسط مدیریت کل غیرفعال است.',
            reply_markup: getMasterGlassKeyboard(isSuperAdmin, userLang),
          });
          return;
        }
        const reqPage = Math.max(1, Number.parseInt(sub.split(':')[1] || '1', 10) || 1);
        const guideUrl = getPublicSiteUrl();
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text:
            userLang === 'en'
              ? `🤖 <b>Create Bot</b> • <a href="${guideUrl}">Usage Guide</a>\n👇 Choose the bot template you want to build below`
              : `🤖 <b>ساخت ربات</b> • <a href="${guideUrl}">راهنمای استفاده</a>\n👇 رباتی را که می‌خواهید بسازید از دکمه‌های زیر انتخاب کنید`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: buildAllTemplatesInlineKeyboard('mcreate_mode', reqPage, undefined, userLang),
          },
        });
        return;
      }

      if (sub === 'tpl_search') {
        masterWizardState.set(tgKey, { step: 'master_tpl_search' });
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text:
            userLang === 'en'
              ? '🔍 <b>Smart Template Search</b>\nType any keyword (e.g. <code>VPN</code>, <code>Channel</code>, <code>Store</code>, <code>AI</code>):'
              : '🔍 <b>جستجوی هوشمند ربات و قالب</b>\nنام یا موضوع ربات مورد نظر را بنویسید (مثلاً: <code>VPN</code>، <code>کانال</code>، <code>پست</code>، <code>پروکسی</code>، <code>فروشگاه</code>، <code>هوش مصنوعی</code>):',
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: userLang === 'en' ? '🤖 All Templates' : '🤖 نمایش همه قالب‌ها', callback_data: 'mmenu:templates:1', style: 'primary' }],
              [{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home' }],
            ],
          },
        });
        return;
      }

      if (sub === 'lang' || sub.startsWith('set_lang:')) {
        if (sub.startsWith('set_lang:')) {
          const chosen = sub.split(':')[1] === 'en' ? 'en' : 'fa';
          setMasterUserLang(tgKey, chosen);
          await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
            text: buildMasterWelcomeText(chosen),
            parse_mode: 'HTML',
            reply_markup: getMasterGlassKeyboard(isSuperAdmin, chosen),
          });
          return;
        }
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text:
            userLang === 'en'
              ? '🌐 <b>Language Settings</b>\nSelect your preferred interface language:'
              : '🌐 <b>تغییر زبان ربات‌ساز</b>\nزبان مورد نظر خود را انتخاب کنید (بلافاصله ذخیره و اعمال می‌شود):',
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: `${userLang === 'fa' ? '✅ ' : ''}🇮🇷 فارسی`, callback_data: 'mmenu:set_lang:fa', style: userLang === 'fa' ? 'success' : undefined },
                { text: `${userLang === 'en' ? '✅ ' : ''}🇺🇸 English`, callback_data: 'mmenu:set_lang:en', style: userLang === 'en' ? 'success' : undefined },
              ],
              [{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home' }],
            ],
          },
        });
        return;
      }

      if (sub === 'more') {
        const masterMiniAppUrl = buildSiteUrl({ miniapp: 'master' });
        const moreRows: TgInlineButton[][] = [
          [
            { text: userLang === 'en' ? '📚 Open 1,000 Bots List' : '📚 باز کردن کاتالوگ کامل ۱,۰۰۰ ربات', callback_data: 'mmenu:bp_all:1', style: 'success' },
          ],
          [
            { text: userLang === 'en' ? '📋 25 Categories' : '📋 ۲۵ دسته‌بندی تخصصی', callback_data: 'mmenu:bp_cats', style: 'primary' },
            { text: userLang === 'en' ? '🔍 Smart Search' : '🔍 جستجوی هوشمند ربات', callback_data: 'mmenu:tpl_search', style: 'danger' },
          ],
          [
            { text: userLang === 'en' ? '🚀 Quick Create (Token)' : '🚀 ساخت سریع با توکن', callback_data: 'mmenu:create', style: 'success' },
            { text: userLang === 'en' ? '👑 POMP NET Glass Hub' : '👑 مرکز نشر شیشه‌ای پمپ‌نت', callback_data: 'mmenu:studio_direct', style: 'primary' },
          ],
          [
            { text: userLang === 'en' ? '🎮 Game Club' : '🎮 کلاب بازی و سکه', callback_data: 'mgame:menu', style: 'success' },
            { text: userLang === 'en' ? '💌 Anon Messages' : '💌 پیام ناشناس', callback_data: 'mmenu:anon', style: 'danger' },
          ],
          [
            { text: userLang === 'en' ? '🧠 AI Assistant' : '🧠 دستیار هوشمند', callback_data: 'mmenu:ai', style: 'primary' },
            { text: userLang === 'en' ? '📚 Full Guide' : '📚 راهنمای استفاده', callback_data: 'mmenu:help', style: 'success' },
          ],
          [
            { text: userLang === 'en' ? '⚙️ Settings' : '⚙️ تنظیمات و حساب', callback_data: 'mmenu:settings', style: 'primary' },
            ...(masterMiniAppUrl.startsWith('https://')
              ? [{ text: userLang === 'en' ? '📱 Open Mini App' : '📱 مینی‌اپ ربات‌ساز', web_app: { url: masterMiniAppUrl }, style: 'success' as TgButtonStyle }]
              : [{ text: userLang === 'en' ? '🌐 Web Platform' : '🌐 پنل وب', url: getPublicSiteUrl(), style: 'success' as TgButtonStyle }]),
          ],
          [{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home', style: 'danger' }],
        ];
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text:
            userLang === 'en'
              ? '📖 <b>More Tools &amp; Modules</b>\nAll features run with live SQLite &amp; server persistence:'
              : '📖 <b>امکانات و ابزارهای بیشتر POMP NET</b>\nتمام ابزارهای زیر به صورت واقعی و آنلاین فعال هستند:',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: moreRows },
        });
        return;
      }

      if (sub === 'referral') {
        const masterUser = getSetting('master_bot_username', DEFAULT_MASTER_BOT_USERNAME).replace(/^@/, '').trim();
        const refLink = `https://t.me/${masterUser}?start=ref_${tgKey}`;
        const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(refLink)}&text=${encodeURIComponent('🤖 ساخت ربات تلگرام رایگان با دکمه‌های شیشه‌ای و امکانات کامل در POMP NET!')}`;
        const refCount = getMasterReferralCount(tgKey);
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: [
            userLang === 'en' ? '👥 <b>Invite Friends &amp; Referral Stats</b>' : '👥 <b>دعوت از دوستان و آمار معرفی</b>',
            '',
            userLang === 'en' ? `🏅 Invited users: <b>${refCount}</b>` : `🏅 تعداد دوستان دعوت‌شده شما: <b>${refCount} نفر</b>`,
            userLang === 'en' ? '🔗 Your personal referral link:' : '🔗 لینک دعوت اختصاصی شما:',
            `<code>${refLink}</code>`,
            '',
            userLang === 'en'
              ? '✨ Share this link in your channel or with friends — every join is tracked live.'
              : '✨ هر دوستی که با این لینک وارد ربات شود به صورت خودکار به آمار دعوت‌های شما اضافه شده و به شما اطلاع داده می‌شود.',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: userLang === 'en' ? '📤 Share Invite Link' : '📤 اشتراک‌گذاری لینک دعوت', url: shareUrl, style: 'success' }],
              [{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home' }],
            ],
          },
        });
        return;
      }

      if (sub === 'studio_direct') {
        const studioBots = db
          .prepare(`SELECT id, shop_name, bot_username, status, settings_json FROM bots WHERE owner_user_id = ? ORDER BY created_at DESC`)
          .all(user.id) as Array<{ id: string; shop_name: string; bot_username: string; status: string; settings_json: string }>;
        const matchedStudios = studioBots.filter((b) => {
          try {
            const s = JSON.parse(b.settings_json || '{}') as Record<string, unknown>;
            return s.bot_mode === 'channel_post_studio' || s.bot_mode === 'channel_manager' || s.bot_mode === 'edu_course_channel';
          } catch {
            return false;
          }
        });
        for (const sb of matchedStudios) {
          if (sb.status !== 'active') {
            await childBotManager.startBot(sb.id);
          }
        }
        const studioRows: TgInlineButton[][] = matchedStudios.slice(0, 5).map((sb) => [
          { text: `🟢 @${sb.bot_username}`, url: `https://t.me/${sb.bot_username}`, style: 'success' },
          { text: '🖥 پنل وب', url: buildAuthedSiteUrl(tgKey, { page: 'bots', botId: sb.id }) || getPublicSiteUrl() },
        ]);
        studioRows.push([
          { text: '🚀 ساخت مرکز فرماندهی و نشر شیشه‌ای', callback_data: 'mcreate_mode:channel_post_studio', style: 'success' },
        ]);
        studioRows.push([
          { text: '📚 ربات آموزشی و دکمه‌دار', callback_data: 'mcreate_mode:edu_course_channel', style: 'primary' },
          { text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home', style: 'danger' },
        ]);
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: [
            '👑 <b>مرکز فرماندهی و نشر شیشه‌ای POMP NET (پین دوم)</b>',
            '',
            matchedStudios.length > 0
              ? `✅ <b>${matchedStudios.length}</b> ربات مرکز نشر شما هم‌اکنون فعال و آنلاین است!`
              : '✨ پیشرفته‌ترین سیستم انتشار پیام با دکمه‌های رنگارنگ شیشه‌ای و چیدمان خاص:',
            '',
            '• ♻️ <b>ارسال دائمی همیشگی:</b> تکرار خودکار هر ۱/۶/۱۲/۲۴ ساعت با حذف پست قبلی و سنجاق مجدد',
            '• ⏳ <b>حذف خودکار زمان‌دار:</b> پاک‌شدن خودکار تبلیغات پس از زمان مشخص',
            '• 📤 <b>فوروارد با حفظ دکمه‌ها:</b> اینلاین کوئری + ارسال مستقیم به کانال/گروه دیگر',
            '• 🔒 <b>اسپویلر رسانه، واکنش زنده، کپشن‌ساز AI، نظرسنجی و انتشار همزمان</b>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: studioRows },
        });
        return;
      }

      if (sub === 'cloudflare' && isSuperAdmin) {
        masterWizardState.set(tgKey, { step: 'idle' });
        await sendMasterCloudflarePanel(masterToken, chatId, false);
        return;
      }

      if (sub === 'bp_all' || sub.startsWith('bp_all:')) {
        if (!isPublicBotCreationAllowed(isSuperAdmin)) {
          await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
            text: '🔒 ساخت ربات جدید با توکن در حال حاضر توسط مدیریت کل غیرفعال است.',
            reply_markup: getMasterGlassKeyboard(isSuperAdmin, userLang),
          });
          return;
        }
        const page = Math.max(1, Number.parseInt(sub.split(':')[1] || '1', 10) || 1);
        const allItems = getAll1000Blueprints();
        const pageSize = 16; // 8 rows x 2 colorful glass columns, cleanly within Telegram button limits
        const totalPages = Math.max(1, Math.ceil(allItems.length / pageSize));
        const safePage = Math.min(totalPages, page);
        const startIdx = (safePage - 1) * pageSize;
        const slice = allItems.slice(startIdx, startIdx + pageSize);
        const palette: TgButtonStyle[] = ['success', 'primary', 'danger'];
        const bpRows: TgInlineButton[][] = [];
        for (let i = 0; i < slice.length; i += 2) {
          const pair = slice.slice(i, i + 2);
          bpRows.push(
            pair.map((b, offset) => ({
              text: `${startIdx + i + offset + 1}. ${getBlueprintIcon(b.categoryId)} ${b.title}`,
              callback_data: `mcreate_bp:${b.id}`,
              style: palette[(startIdx + i + offset) % palette.length],
            }))
          );
        }
        const nav: TgInlineButton[] = [];
        if (safePage > 1) {
          nav.push({ text: 'قبلی ›', callback_data: `mmenu:bp_all:${safePage - 1}`, style: 'primary' });
        }
        nav.push({ text: `📄 ${safePage}/${totalPages} (۱,۰۰۰ ربات)`, callback_data: 'noop_page', style: 'success' });
        if (safePage < totalPages) {
          nav.push({ text: '‹ بعدی', callback_data: `mmenu:bp_all:${safePage + 1}`, style: 'primary' });
        }
        bpRows.push(nav);
        bpRows.push([
          { text: '📋 ۲۵ دسته‌بندی', callback_data: 'mmenu:bp_cats', style: 'primary' },
          { text: '🔍 جستجو در ۱,۰۰۰ ربات', callback_data: 'mmenu:bp_search', style: 'success' },
        ]);
        bpRows.push([
          { text: '🤖 ۷۴ قالب اصلی', callback_data: 'mmenu:templates:1', style: 'primary' },
          { text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home', style: 'danger' },
        ]);
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: [
            `📚 <b>کاتالوگ کامل ۱,۰۰۰ ربات تخصصی (نمایش زیر هم)</b>`,
            `📊 نمایش ربات‌های <b>${startIdx + 1}</b> تا <b>${Math.min(allItems.length, startIdx + pageSize)}</b> از <b>${allItems.length}</b> ربات واقعی:`,
            'روی هر دکمه شیشه‌ای رنگی بزنید تا رباتتان فوری ساخته شود 👇',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: bpRows },
        });
        return;
      }

      if (sub === 'bp_cats') {
        if (!isPublicBotCreationAllowed(isSuperAdmin)) {
          await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
            text: '🔒 ساخت ربات جدید با توکن در حال حاضر توسط مدیریت کل غیرفعال است.',
          });
          return;
        }
        const orderedCats = getOrderedBlueprintCategories();
        const catPalette: TgButtonStyle[] = ['success', 'primary', 'danger'];
        const catRows: TgInlineButton[][] = [];
        for (let i = 0; i < orderedCats.length; i += 2) {
          const pair = orderedCats.slice(i, i + 2);
          catRows.push(
            pair.map((cat, offset) => ({
              text: `${cat.id === 'vpn_network_pro' ? '📌 ' : ''}${cat.icon} ${cat.title} (۴۰)`,
              callback_data: `mmenu:bp_cat:${cat.id}:1`,
              style: cat.id === 'vpn_network_pro' ? 'success' : catPalette[(i + offset) % catPalette.length],
            }))
          );
        }
        catRows.unshift([
          { text: userLang === 'en' ? '📚 Show All 1,000 Stacked' : '📚 نمایش یکجا همه ۱,۰۰۰ ربات زیر هم', callback_data: 'mmenu:bp_all:1', style: 'success' },
        ]);
        catRows.unshift([
          { text: userLang === 'en' ? '🔍 Search 1,000+ Bots' : '🔍 جستجوی هوشمند در ۱,۰۰۰ ربات تخصصی', callback_data: 'mmenu:bp_search', style: 'primary' },
        ]);
        catRows.push([
          { text: userLang === 'en' ? '🤖 Core Templates' : '🤖 قالب‌های اصلی (۱۰تایی)', callback_data: 'mmenu:templates:1', style: 'primary' },
          { text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home', style: 'danger' },
        ]);
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: [
            `🧩 <b>کاتالوگ جامع ۱,۰۰۰+ ربات تخصصی جهان (${orderedCats.length} حوزه × ۴۰ تخصص)</b>`,
            '',
            '📌 دسته <b>شبکه، VPN و ضدفیلتر</b> پین‌شده در صدر قرار دارد.',
            'حوزه مورد نظر را انتخاب کنید یا تمام ۱,۰۰۰ ربات را زیر هم باز کنید 👇',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: catRows },
        });
        return;
      }

      if (sub.startsWith('bp_cat:')) {
        const parts = sub.split(':');
        const catId = parts[1] || '';
        const page = Math.max(1, Number.parseInt(parts[2] || '1', 10) || 1);
        const cat = BLUEPRINT_CATEGORIES.find((c) => c.id === catId);
        const allItems = getAll1000Blueprints().filter((b) => b.categoryId === catId);
        const pageSize = 10;
        const totalPages = Math.max(1, Math.ceil(allItems.length / pageSize));
        const safePage = Math.min(totalPages, page);
        const slice = allItems.slice((safePage - 1) * pageSize, safePage * pageSize);
        const itemPalette: TgButtonStyle[] = ['success', 'primary', 'danger'];
        const bpRows: TgInlineButton[][] = [];
        for (let i = 0; i < slice.length; i += 2) {
          const pair = slice.slice(i, i + 2);
          bpRows.push(
            pair.map((b, offset) => ({
              text: `${cat?.icon || getBlueprintIcon(b.categoryId)} ${b.title}`,
              callback_data: `mcreate_bp:${b.id}`,
              style: itemPalette[(i + offset) % itemPalette.length],
            }))
          );
        }
        const nav: TgInlineButton[] = [];
        if (safePage > 1) nav.push({ text: 'قبلی ›', callback_data: `mmenu:bp_cat:${catId}:${safePage - 1}`, style: 'primary' });
        nav.push({ text: `📄 ${safePage}/${totalPages}`, callback_data: 'noop_page', style: 'success' });
        if (safePage < totalPages) nav.push({ text: '‹ بعدی', callback_data: `mmenu:bp_cat:${catId}:${safePage + 1}`, style: 'primary' });
        bpRows.push(nav);
        bpRows.push([
          { text: '📚 همه ۱,۰۰۰ ربات', callback_data: 'mmenu:bp_all:1', style: 'success' },
          { text: '📂 دسته‌ها', callback_data: 'mmenu:bp_cats', style: 'primary' },
          { text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home', style: 'danger' },
        ]);
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: `${cat?.icon || '🧩'} <b>${cat?.title || catId}</b> — صفحه ${safePage} از ${totalPages}\nروی هر ربات بزنید تا بلافاصله بسازید 👇`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: bpRows },
        });
        return;
      }

      if (sub === 'bp_search') {
        masterWizardState.set(tgKey, { step: 'master_bp_search' });
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: '🔍 <b>جستجو در کاتالوگ ۱,۰۰۰ ربات تخصصی جهان</b>\nکلمه کلیدی (مثلاً: نوبت، حسابداری، کریپتو، فروشگاه، هوش مصنوعی، پزشک، باشگاه) را بنویسید:',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: userLang === 'en' ? '🏠 Cancel & Home' : '❌ انصراف و خانه', callback_data: 'mmenu:home', style: 'danger' }]] },
        });
        return;
      }

      if (sub === 'mybots' || sub.startsWith('mybots:page:')) {
        const pageStr = sub.startsWith('mybots:page:') ? sub.slice('mybots:page:'.length) : '1';
        const page = Math.max(1, Number.parseInt(pageStr, 10) || 1);
        const pageSize = 10;

        masterWizardState.set(tgKey, { step: 'idle' });
        const rawBots = db
          .prepare(`SELECT id, bot_name, bot_username, shop_name, status, settings_json, created_at FROM bots WHERE owner_user_id = ? ORDER BY created_at DESC`)
          .all(user.id) as Array<{ id: string; bot_name: string; bot_username: string; shop_name: string; status: string; settings_json: string; created_at: string }>;
        const bots = sortBotsWithVpnPinnedFirst(rawBots);

        if (bots.length === 0) {
          await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
            text:
              userLang === 'en'
                ? '🎛 <b>Your Bot List is Empty</b>\n\nYou have not created any bots yet. Tap «🤖 Create New Bot» below to launch your first bot!'
                : '🎛 <b>لیست ربات‌های شما خالی است</b>\n\nهنوز هیچ رباتی ثبت نکرده‌اید. همین حالا ربات فروش VPN (پین اول)، مرکز نشر شیشه‌ای کانال یا ربات دلخواه خود را بسازید:',
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [{ text: userLang === 'en' ? '🤖 Create New Bot' : '🤖 ساخت ربات جدید', callback_data: 'mmenu:templates:1', style: 'success' }],
                [{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home', style: 'danger' }],
              ],
            },
          });
          return;
        }

        const totalPages = Math.ceil(bots.length / pageSize);
        const safePage = Math.min(page, totalPages);
        const startIdx = (safePage - 1) * pageSize;
        const pageBots = bots.slice(startIdx, startIdx + pageSize);

        const lines = pageBots.map(
          (b, idx) =>
            `${startIdx + idx + 1}. ${isVpnShopBotRecord(b) ? '📌 ' : ''}${b.status === 'active' ? '🟢' : '🔴'} <b>${b.shop_name}</b> (@${b.bot_username}) — <i>${b.status === 'active' ? (userLang === 'en' ? 'Online' : 'آنلاین') : (userLang === 'en' ? 'Stopped' : 'متوقف')}</i>`
        );
        const inline_keyboard: TgInlineButton[][] = pageBots.map((b) => {
          const panelSiteUrl = buildAuthedSiteUrl(tgKey, { page: 'bots', botId: b.id, tab: 'panels' });
          const pinPrefix = isVpnShopBotRecord(b) ? '📌 ' : '';
          const row: TgInlineButton[] = [
            {
              text: `${pinPrefix}${b.status === 'active' ? '⏹' : '▶️'} @${b.bot_username}`,
              callback_data: `mybot_toggle:${b.id}`,
              style: b.status === 'active' ? 'danger' : 'success',
            },
            { text: '🔗 ورود', url: `https://t.me/${b.bot_username}`, style: 'primary' },
          ];
          if (panelSiteUrl) {
            row.push({ text: '🖥 پنل', url: panelSiteUrl, style: 'primary' });
          }
          row.push({ text: '🗑', callback_data: `mybot_delete:${b.id}`, style: 'danger' });
          return row;
        });

        const navRow: TgInlineButton[] = [];
        if (safePage > 1) {
          navRow.push({ text: 'قبلی ›', callback_data: `mmenu:mybots:page:${safePage - 1}`, style: 'primary' });
        }
        navRow.push({ text: `📄 ${safePage}/${totalPages}`, callback_data: 'noop_page', style: 'success' });
        if (safePage < totalPages) {
          navRow.push({ text: '‹ بعدی', callback_data: `mmenu:mybots:page:${safePage + 1}`, style: 'primary' });
        }
        if (totalPages > 1) {
          inline_keyboard.push(navRow);
        }

        inline_keyboard.push([
          { text: userLang === 'en' ? '➕ Create New Bot' : '➕ ساخت ربات جدید', callback_data: 'mmenu:templates:1', style: 'success' },
          { text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home', style: 'danger' },
        ]);
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: `🎛 <b>${userLang === 'en' ? 'Manage Your Bots' : 'مدیریت ربات‌های شما'} (${bots.length})</b>\n\n${lines.join('\n')}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard },
        });
        return;
      }

      if (sub === 'anon') {
        masterWizardState.set(tgKey, { step: 'idle' });
        const masterUser = getSetting('master_bot_username', DEFAULT_MASTER_BOT_USERNAME);
        const anonLink = `https://t.me/${masterUser}?start=anon_${tgKey}`;
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: [
            '💌 <b>درگاه اختصاصی پیام ناشناس</b>',
            '',
            '🔗 لینک محرمانه شما:',
            `<code>${anonLink}</code>`,
            '',
            '✨ این لینک را در بیو یا کانال خود قرار دهید تا مخاطبان بدون نمایش هویت به شما پیام دهند و بتوانید محرمانه پاسخ دهید.',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '✉️ ارسال پیام ناشناس با آیدی عددی', callback_data: 'manon:send_id', style: 'success' }],
              [{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home' }],
            ],
          },
        });
        return;
      }

      if (sub === 'ai') {
        masterWizardState.set(tgKey, { step: 'ai_chat' });
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: '🧠 <b>دستیار هوشمند POMP NET فعال شد</b>\n\nهر پرسش یا ایده‌ای درباره طراحی ربات، کدنویسی، تنظیم پنل‌ها یا متن‌های تبلیغاتی دارید بنویسید:\n<i>(برای خروج /start را بزنید)</i>',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home' }]] },
        });
        return;
      }

      if (sub === 'stats') {
        masterWizardState.set(tgKey, { step: 'idle' });
        const botsCnt = (db.prepare(`SELECT COUNT(*) as c FROM bots WHERE owner_user_id = ?`).get(user.id) as { c: number }).c;
        const activeBotsCnt = (
          db.prepare(`SELECT COUNT(*) as c FROM bots WHERE owner_user_id = ? AND status = 'active'`).get(user.id) as { c: number }
        ).c;
        const custCnt = (
          db
            .prepare(`SELECT COUNT(*) as c FROM bot_customers c JOIN bots b ON b.id = c.bot_id WHERE b.owner_user_id = ?`)
            .get(user.id) as { c: number }
        ).c;
        const ordCnt = (
          db
            .prepare(`SELECT COUNT(*) as c FROM bot_orders o JOIN bots b ON b.id = o.bot_id WHERE b.owner_user_id = ?`)
            .get(user.id) as { c: number }
        ).c;
        const revSum = (
          db
            .prepare(`SELECT COALESCE(SUM(o.price_toman), 0) as s FROM bot_orders o JOIN bots b ON b.id = o.bot_id WHERE b.owner_user_id = ?`)
            .get(user.id) as { s: number }
        ).s;
        const postsCnt = (
          db
            .prepare(`SELECT COUNT(*) as c FROM bot_assets a JOIN bots b ON b.id = a.bot_id WHERE b.owner_user_id = ? AND a.asset_type IN ('channel_post', 'recurring_post', 'scheduled_post')`)
            .get(user.id) as { c: number }
        ).c;
        const refCnt = getMasterReferralCount(tgKey);
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text:
            userLang === 'en'
              ? [
                  '📊 <b>Live Account Statistics</b>',
                  '',
                  `🤖 Bots created: <b>${botsCnt}</b> / ${user.max_bots_limit} (Active: <b>${activeBotsCnt}</b>)`,
                  `👥 Total bot subscribers: <b>${custCnt}</b>`,
                  `🛍 Total orders: <b>${ordCnt}</b> (${revSum.toLocaleString('en-US')} Toman)`,
                  `📢 Channel posts &amp; schedules: <b>${postsCnt}</b>`,
                  `👥 Referrals joined: <b>${refCnt}</b>`,
                ].join('\n')
              : [
                  '📊 <b>گزارش عملکرد زنده حساب شما در POMP NET</b>',
                  '',
                  `🤖 ربات‌های ثبت‌شده: <b>${botsCnt}</b> از <b>${user.max_bots_limit}</b> (آنلاین: <b>${activeBotsCnt}</b>)`,
                  `👥 مجموع کاربران ربات‌های شما: <b>${custCnt}</b> نفر`,
                  `🛍 کل سفارش‌ها و اشتراک‌ها: <b>${ordCnt}</b> عدد (${revSum.toLocaleString('fa-IR')} تومان)`,
                  `📢 پست‌ها و زمان‌بندی‌های کانال: <b>${postsCnt}</b> مورد`,
                  `🏅 دوستان دعوت‌شده شما: <b>${refCnt}</b> نفر`,
                ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: userLang === 'en' ? '🔄 Refresh' : '🔄 بروزرسانی آمار', callback_data: 'mmenu:stats', style: 'primary' },
                { text: userLang === 'en' ? '🎛 My Bots' : '🎛 ربات‌های من', callback_data: 'mmenu:mybots' },
              ],
              [{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home' }],
            ],
          },
        });
        return;
      }

      if (sub === 'toggle_notif') {
        const nextNotif = !getMasterUserNotifsEnabled(tgKey);
        setMasterUserNotifsEnabled(tgKey, nextNotif);
      }

      if (sub === 'settings' || sub === 'adv_panel' || sub === 'toggle_notif') {
        masterWizardState.set(tgKey, { step: 'idle' });
        const allBotsCount = (db.prepare(`SELECT COUNT(*) as c FROM bots`).get() as { c: number }).c;
        const allActiveBots = (db.prepare(`SELECT COUNT(*) as c FROM bots WHERE status = 'active'`).get() as { c: number }).c;
        const myBotsCount = (db.prepare(`SELECT COUNT(*) as c FROM bots WHERE owner_user_id = ?`).get(user.id) as { c: number }).c;
        const notifOn = getMasterUserNotifsEnabled(tgKey);
        const customDomain = getSetting('cloudflare_custom_domain', DEFAULT_CUSTOM_DOMAIN);

        const advRows: TgInlineButton[][] = [
          [
            {
              text: `${notifOn ? '🔔 اعلان‌ها: روشن' : '🔕 اعلان‌ها: خاموش'}`,
              callback_data: 'mmenu:toggle_notif',
              style: notifOn ? 'success' : 'danger',
            },
            {
              text: userLang === 'en' ? '🌐 Language: EN' : '🌐 زبان: فارسی',
              callback_data: 'mmenu:lang',
              style: 'primary',
            },
          ],
          [
            { text: userLang === 'en' ? '🎛 My Bots' : '🎛 مدیریت ربات‌های من', callback_data: 'mmenu:mybots', style: 'success' },
            { text: userLang === 'en' ? '📚 1,000 Bots' : '📚 کاتالوگ ۱,۰۰۰ ربات', callback_data: 'mmenu:bp_all:1', style: 'primary' },
          ],
          [
            { text: userLang === 'en' ? '🌐 Web Panel' : '🌐 پنل وب ربات‌ساز', url: buildAuthedSiteUrl(tgKey, { page: 'builder' }) || getPublicSiteUrl(), style: 'primary' },
            { text: userLang === 'en' ? '🎧 Support' : '🎧 پشتیبانی', callback_data: 'mmenu:support', style: 'danger' },
          ],
        ];

        if (isSuperAdmin) {
          advRows.push([
            { text: '☁️ پنل کلودفلر و ورکر', callback_data: 'mmenu:cloudflare', style: 'primary' },
            { text: '👑 مرکز کنترل مالک کل', callback_data: 'mmenu:superadmin', style: 'danger' },
          ]);
        }

        advRows.push([{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home', style: 'danger' }]);

        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: [
            userLang === 'en' ? '⚙️ <b>Account &amp; Bot Builder Settings</b>' : '⚙️ <b>تنظیمات حساب و مرکز کنترل POMP NET</b>',
            '',
            `👤 ${userLang === 'en' ? 'Name' : 'نام'}: <b>${user.full_name}</b> (${isSuperAdmin ? '👑 مالک کل' : 'کاربر رسمی'})`,
            `🆔 Telegram ID: <code>${isSuperAdmin ? '🔒 محرمانه (مالک کل سیستم)' : tgKey}</code>`,
            `🤖 ${userLang === 'en' ? 'Bots Quota' : 'سقف ربات همزمان'}: <b>${myBotsCount}</b> / <b>${user.max_bots_limit}</b>`,
            `🔔 ${userLang === 'en' ? 'Notifications' : 'اعلان‌های دعوت و رویداد'}: <b>${notifOn ? '🟢 روشن' : '🔴 خاموش'}</b>`,
            `🛡 ${userLang === 'en' ? 'Token Security' : 'حذف خودکار پیام توکن'}: <b>🟢 فعال (AES-256)</b>`,
            ...(isSuperAdmin
              ? [
                  `🌐 وضعیت شبکه: <b>${allActiveBots}</b> ربات فعال از <b>${allBotsCount}</b>`,
                  `☁️ دامنه کلودفلر: <code>${customDomain}</code>`,
                  `🔐 امنیت پنل وب مالک: <b>احراز شده (رمز محرمانه و محافظت‌شده)</b>`,
                ]
              : []),
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: advRows },
        });
        return;
      }

      if (sub === 'support') {
        masterWizardState.set(tgKey, { step: 'support_message' });
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: [
            userLang === 'en' ? '🎧 <b>Direct Support</b>' : '🎧 <b>ارتباط مستقیم با تیم پشتیبانی POMP NET</b>',
            '',
            userLang === 'en'
              ? 'Send your question right here to forward directly to the admin, or contact @NovaTunneli directly.'
              : 'پیام یا سوال خود را همین‌جا بنویسید تا فوراً به مدیر کل ارسال شود، یا مستقیم به آیدی زیر پیام دهید:',
            '🆔 <b>@NovaTunneli</b>',
            '',
            '<i>(برای لغو /start را بزنید)</i>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '💬 پیام مستقیم به @NovaTunneli', url: 'https://t.me/NovaTunneli', style: 'success' }],
              [{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home' }],
            ],
          },
        });
        return;
      }

      if (sub === 'help') {
        masterWizardState.set(tgKey, { step: 'idle' });
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: [
            '📚 <b>راهنمای سریع ساخت ربات اختصاصی در POMP NET</b>',
            '',
            '<b>۱.</b> وارد @BotFather شوید، دستور /newbot را بزنید و توکن را کپی کنید.',
            '<b>۲.</b> از دکمه «🤖 ساخت ربات جدید» قالب دلخواه را انتخاب و توکن را ارسال کنید (توکن فوراً برای امنیت پاک و رمزنگاری می‌شود).',
            '<b>۳.</b> ربات شما در چند ثانیه با منوهای تمام‌شیشه‌ای و سرور ۲۴/۷ فعال می‌شود.',
            '<b>۴.</b> داخل ربات ساخته شده، با «👨‍🔧 پنل مدیریت ربات» پنل‌های VPN، پست دائمی کانال، دکمه‌های رنگی، عضویت اجباری و پرداخت را مدیریت کنید.',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '🤖 @BotFather', url: 'https://t.me/BotFather', style: 'primary' },
                { text: '🤖 ساخت ربات جدید', callback_data: 'mmenu:templates:1', style: 'success' },
              ],
              [{ text: userLang === 'en' ? '🏠 Home' : '🏠 خانه', callback_data: 'mmenu:home' }],
            ],
          },
        });
        return;
      }

      if (sub === 'superadmin' && isSuperAdmin) {
        masterWizardState.set(tgKey, { step: 'idle' });
        const totalUsers = (db.prepare(`SELECT COUNT(*) as c FROM users`).get() as { c: number }).c;
        const rawAllBots = db
          .prepare(`SELECT id, shop_name, bot_username, status, settings_json, created_at FROM bots ORDER BY created_at DESC LIMIT 30`)
          .all() as Array<{ id: string; shop_name: string; bot_username: string; status: string; settings_json: string; created_at: string }>;
        const allBots = sortBotsWithVpnPinnedFirst(rawAllBots);
        const activeCount = allBots.filter((b) => b.status === 'active').length;
        const totalOrders = (db.prepare(`SELECT COUNT(*) as c FROM bot_orders`).get() as { c: number }).c;
        const totalRevenue = (db.prepare(`SELECT COALESCE(SUM(price_toman), 0) as s FROM bot_orders`).get() as { s: number }).s;
        const publicCreateOn = getSetting('public_bot_creation_enabled', 'true') === 'true';
        const inline_keyboard: TgInlineButton[][] = allBots.slice(0, 10).map((b) => [
          {
            text: `${isVpnShopBotRecord(b) ? '📌 ' : ''}${b.status === 'active' ? '⏹ خاموش' : '▶️ روشن'} @${b.bot_username}`,
            callback_data: `mybot_toggle:${b.id}`,
            style: b.status === 'active' ? 'danger' : 'success',
          },
          { text: '🔗 باز کردن', url: `https://t.me/${b.bot_username}`, style: 'primary' },
        ]);
        const masterForcedCount = parseForcedChannels(masterForcedRaw).length;
        inline_keyboard.unshift([
          {
            text: publicCreateOn ? '✅ ساخت ربات روشن (آزاد)' : '🟢 روشن کردن ساخت ربات',
            callback_data: 'master_adm:set_bot_creation:on',
            style: 'success',
          },
          {
            text: !publicCreateOn ? '🔒 ساخت ربات خاموش (بسته)' : '🔴 خاموش کردن ساخت ربات',
            callback_data: 'master_adm:set_bot_creation:off',
            style: 'danger',
          },
        ]);
        inline_keyboard.unshift([
          {
            text: `📣 عضویت اجباری بات مادر (${masterForcedCount > 0 ? `${masterForcedCount} کانال فعال` : 'غیرفعال'})`,
            callback_data: 'master_adm:forced_channel',
            style: 'primary',
          },
          {
            text: '🌐 تنظیم دامنه عمومی سایت',
            callback_data: 'master_adm:set_public_url',
            style: 'primary',
          },
        ]);
        inline_keyboard.unshift([
          {
            text: '☁️ پنل کامل کلودفلر، ورکر و تست DNS/SSL',
            callback_data: 'mmenu:cloudflare',
            style: 'success',
          },
        ]);
        const siteHome = buildAuthedSiteUrl(tgKey, { page: 'builder' });
        const rawPublicUrl = getPublicSiteUrl();
        if (siteHome) {
          inline_keyboard.push([{ text: '🌐 ورود مستقیم به پنل وب سایت', url: siteHome, style: 'primary' }]);
        }
        inline_keyboard.push([{ text: '🏠 خانه', callback_data: 'mmenu:home' }]);
        await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
          text: [
            '👑 <b>پنل مدیریت کل MOHAMMAD POMPNET</b>',
            '',
            `👥 کل کاربران: <b>${totalUsers}</b>`,
            `🤖 کل ربات‌های ساخته‌شده: <b>${allBots.length}</b> (روشن برای کاربران: <b>${activeCount}</b>)`,
            `🛍 کل سفارش‌ها: <b>${totalOrders}</b>`,
            `💰 گردش فروش شبکه: <b>${totalRevenue.toLocaleString('fa-IR')}</b> تومان`,
            `🔑 ساخت ربات توسط کاربران: <b>${publicCreateOn ? '🟢 روشن و آزاد' : '🔒 خاموش (فقط مالک کل)'}</b>`,
            `📣 عضویت اجباری بات مادر: <b>${masterForcedRaw || 'غیرفعال'}</b>`,
            `🌐 دامنه فعلی سایت: <code>${rawPublicUrl || 'تنظیم‌نشده'}</code>${
              isPreviewOnlySiteUrl(rawPublicUrl) ? ' ⚠️ <i>(پیش‌نمایش)</i>' : ''
            }`,
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard },
        });
        return;
      }
    }

    if (data === 'noop_page') {
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      return;
    }

    if (data.startsWith('mcreate_tpl_page:') || data.startsWith('create_tpl_page:')) {
      const isCreateFlow = data.startsWith('create_tpl_page:');
      const pageSize = 10;
      const totalPages = Math.max(1, Math.ceil(ALL_TEMPLATE_BUTTON_ITEMS.length / pageSize));
      const targetPage = Math.max(1, Math.min(totalPages, Number.parseInt(data.split(':')[1] || '1', 10) || 1));
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      const markup = {
        inline_keyboard: buildAllTemplatesInlineKeyboard(isCreateFlow ? 'create_type' : 'mcreate_mode', targetPage, undefined, userLang),
      };
      if (cq.message?.message_id) {
        const editRes = await telegramApi(masterToken, 'editMessageReplyMarkup', {
          chat_id: chatId,
          message_id: cq.message.message_id,
          reply_markup: markup,
        });
        if (editRes.ok) return;
      }
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: `🤖 <b>ساخت ربات — صفحه ${targetPage} از ${totalPages}</b>`,
        parse_mode: 'HTML',
        reply_markup: markup,
      });
      return;
    }

    if (data.startsWith('switch_tpl_page:')) {
      const parts = data.split(':');
      const targetBotId = parts[1] || '';
      const pageSize = 10;
      const totalPages = Math.max(1, Math.ceil(ALL_TEMPLATE_BUTTON_ITEMS.length / pageSize));
      const targetPage = Math.max(1, Math.min(totalPages, Number.parseInt(parts[2] || '1', 10) || 1));
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      const markup = {
        inline_keyboard: buildAllTemplatesInlineKeyboard('switch_mode', targetPage, targetBotId),
      };
      if (cq.message?.message_id) {
        const editRes = await telegramApi(masterToken, 'editMessageReplyMarkup', {
          chat_id: chatId,
          message_id: cq.message.message_id,
          reply_markup: markup,
        });
        if (editRes.ok) return;
      }
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: `🧩 <b>تغییر قالب ربات — صفحه ${targetPage} از ${totalPages} (۱۰ ربات کنار هم)</b>`,
        parse_mode: 'HTML',
        reply_markup: markup,
      });
      return;
    }

    if (data.startsWith('switch_mode:')) {
      const parts = data.split(':');
      const targetBotId = parts[1];
      const nextMode = (parts[2] || 'all_in_one') as BotModeId;
      const targetBot = db.prepare(`SELECT * FROM bots WHERE id = ?`).get(targetBotId) as ChildBotRow | undefined;
      if (!targetBot || (targetBot.owner_user_id !== user.id && !isSuperAdmin)) {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'دسترسی مجاز نیست.' });
        return;
      }
      const preset = resolveBotModePreset(nextMode);
      const curSettings = (() => {
        try {
          return JSON.parse(targetBot.settings_json || '{}') as Record<string, unknown>;
        } catch {
          return {};
        }
      })();
      const nextSettings = {
        ...curSettings,
        bot_mode: nextMode,
        vpn_enabled: preset.vpn_enabled,
        test_account_enabled: preset.test_account_enabled,
        games_enabled: preset.games_enabled,
        anon_chat_enabled: preset.anon_chat_enabled,
        ai_chat_enabled: preset.ai_chat_enabled,
        proxy_enabled: preset.proxy_enabled,
        qr_enabled: preset.qr_enabled,
        allow_builder_promo: preset.allow_builder_promo,
      };
      db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
        JSON.stringify(nextSettings),
        new Date().toISOString(),
        targetBotId
      );
      try {
        const decTok = decryptSecret(targetBot.token_encrypted);
        void applyChildBotTelegramBranding({
          token: decTok,
          shopName: targetBot.shop_name,
          description: targetBot.description,
          botMode: nextMode,
        });
      } catch {
        // ignore decrypt error
      }
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: '✅ قالب ربات تغییر یافت!' });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: `✅ قالب ربات @${targetBot.bot_username} به «<b>${preset.label}</b>» تغییر داده شد و منوهای آن بلافاصله به‌روزرسانی گردید.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: `🚀 ورود به ربات @${targetBot.bot_username}`, url: `https://t.me/${targetBot.bot_username}`, style: 'success' }],
            [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }],
          ],
        },
      });
      return;
    }

    if (data.startsWith('mcreate_bp:')) {
      const bpId = data.slice(11).trim();
      const bp = getBlueprintById(bpId);
      if (!bp) {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'قالب یافت نشد.' });
        return;
      }
      if (!isPublicBotCreationAllowed(isSuperAdmin)) {
        await telegramApi(masterToken, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '🔒 ساخت ربات با توکن توسط مدیریت کل بسته شده است.',
          show_alert: true,
        });
        return;
      }
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      masterWizardState.set(tgKey, {
        step: 'create_token',
        pendingBotMode: 'blueprint_specialist',
        pendingBlueprintId: bp.id,
      });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: `${getBlueprintIcon(bp.categoryId)} <b>ربات انتخابی از کاتالوگ:</b> ${bp.title}\n📂 دسته: ${bp.categoryTitle}\n━━━━━━━━━━━━━━━━━━━━━━\n${buildTokenWizardStage1Text('blueprint_specialist')}`,
        parse_mode: 'HTML',
        reply_markup: buildTokenWizardInlineMarkup('blueprint_specialist'),
      });
      return;
    }

    if (data.startsWith('mcreate_mode:')) {
      const selectedMode = (data.slice(13) || 'all_in_one') as BotModeId;
      if (!isPublicBotCreationAllowed(isSuperAdmin)) {
        await telegramApi(masterToken, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '🔒 ساخت ربات با توکن توسط مدیریت کل بسته شده است.',
          show_alert: true,
        });
        return;
      }
      const botsCount = (
        db.prepare(`SELECT COUNT(*) as cnt FROM bots WHERE owner_user_id = ?`).get(user.id) as { cnt: number }
      ).cnt;
      if (botsCount >= user.max_bots_limit) {
        await telegramApi(masterToken, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: `سقف مجاز ساخت ربات (${user.max_bots_limit}) پر شده است.`,
          show_alert: true,
        });
        return;
      }
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      masterWizardState.set(tgKey, { step: 'create_token', pendingBotMode: selectedMode });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: buildTokenWizardStage1Text(selectedMode),
        parse_mode: 'HTML',
        reply_markup: buildTokenWizardInlineMarkup(selectedMode),
      });
      return;
    }

    if (
      (data === 'master_adm:toggle_bot_creation' ||
        data === 'master_adm:set_bot_creation:on' ||
        data === 'master_adm:set_bot_creation:off') &&
      isSuperAdmin
    ) {
      const nextVal =
        data === 'master_adm:set_bot_creation:on'
          ? 'true'
          : data === 'master_adm:set_bot_creation:off'
          ? 'false'
          : getSetting('public_bot_creation_enabled', 'true') === 'true'
          ? 'false'
          : 'true';
      setSetting('public_bot_creation_enabled', nextVal);
      const isNowOn = nextVal === 'true';
      await telegramApi(masterToken, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: isNowOn ? '🟢 ساخت ربات برای کاربران روشن شد.' : '🔒 ساخت ربات برای کاربران خاموش شد.',
        show_alert: true,
      });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: isNowOn
          ? '🟢 <b>ساخت ربات جدید با توکن برای همه کاربران روشن (فعال) شد.</b>'
          : '🔒 <b>ساخت ربات جدید با توکن برای کاربران عادی خاموش (غیرفعال) شد.</b>\nفقط شما به عنوان مالک کل همچنان می‌توانید ربات بسازید.',
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: isNowOn ? '✅ روشن (کاربران آزاد)' : '🟢 روشن کردن ساخت ربات',
                callback_data: 'master_adm:set_bot_creation:on',
                style: 'success',
              },
              {
                text: !isNowOn ? '🔒 خاموش (فقط مالک)' : '🔴 خاموش کردن ساخت ربات',
                callback_data: 'master_adm:set_bot_creation:off',
                style: 'danger',
              },
            ],
            [{ text: '👑 بازگشت به پنل مدیر کل', callback_data: 'mmenu:superadmin', style: 'primary' }],
          ],
        },
      });
      return;
    }

    if (data === 'master_adm:forced_channel' && isSuperAdmin) {
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      const entries = parseForcedChannels(masterForcedRaw);
      const inline_keyboard: Array<Array<{ text: string; callback_data: string }>> = entries.map((e, i) => [
        { text: `🗑 حذف ${i + 1}: ${e.displayLabel}`, callback_data: `master_adm:forced_del:${i}` },
      ]);
      inline_keyboard.push([{ text: '➕ افزودن کانال اجباری جدید', callback_data: 'master_adm:forced_add' }]);
      if (entries.length > 0) {
        inline_keyboard.push([
          { text: '🔍 تست دسترسی ربات در کانال‌ها', callback_data: 'master_adm:forced_verify' },
          { text: '🗑 پاک کردن همه', callback_data: 'master_adm:forced_clear' },
        ]);
      }
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: [
          `📣 مدیریت عضویت اجباری چندکاناله ربات مادر (${entries.length} کانال فعال):`,
          '',
          entries.length === 0
            ? 'هیچ کانالی تنظیم نشده است.'
            : entries.map((e, i) => `${i + 1}. ${e.displayLabel}${e.inviteUrl ? ` (${e.inviteUrl})` : ''}`).join('\n'),
          '',
          'توجه: ربات مادر باید در تمام کانال‌های ثبت‌شده ادمین باشد.',
        ].join('\n'),
        reply_markup: { inline_keyboard },
      });
      return;
    }

    if (data === 'master_adm:forced_add' && isSuperAdmin) {
      masterWizardState.set(tgKey, { step: 'master_adm_forced_add' });
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: [
          '➕ آیدی کانال جدید را برای اضافه شدن به لیست بفرستید:',
          '• کانال عمومی: @ChannelUsername',
          '• کانال خصوصی: -1001234567890|https://t.me/+InviteLink',
          '• یا چند کانال را با ویرگول یا خط جدید ارسال کنید.',
        ].join('\n'),
      });
      return;
    }

    if (data.startsWith('master_adm:forced_del:') && isSuperAdmin) {
      const idx = Number.parseInt(data.split(':')[2] || '-1', 10);
      const entries = parseForcedChannels(masterForcedRaw);
      if (idx >= 0 && idx < entries.length) {
        entries.splice(idx, 1);
        const serialized = serializeForcedChannels(entries);
        setSetting('master_forced_channel', serialized);
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🗑 کانال حذف شد.' });
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: `✅ کانال انتخاب‌شده حذف شد. کانال‌های باقی‌مانده (${entries.length}):\n${entries.map((e, i) => `${i + 1}. ${e.displayLabel}`).join('\n') || 'ندارد'}`,
          reply_markup: getMasterKeyboard(isSuperAdmin),
        });
      } else {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      }
      return;
    }

    if (data === 'master_adm:forced_clear' && isSuperAdmin) {
      setSetting('master_forced_channel', '');
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🗑 همه کانال‌ها حذف شدند.' });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '✅ تمام کانال‌های عضویت اجباری بات مادر پاک شدند.',
        reply_markup: getMasterKeyboard(isSuperAdmin),
      });
      return;
    }

    if (data === 'master_adm:forced_verify' && isSuperAdmin) {
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🔍 در حال بررسی...' });
      const results = await verifyBotForcedChannels(masterToken, masterForcedRaw);
      const lines =
        results.length === 0
          ? ['هیچ کانالی ثبت نشده است.']
          : results.map((r, i) => `${i + 1}. ${r.displayLabel}: ${r.ok ? '✅ ربات ادمین است' : `⚠️ ${r.message}`}`);
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: `🔍 نتیجه بررسی دسترسی ربات مادر:\n\n${lines.join('\n')}`,
      });
      return;
    }

    if (data === 'master_adm:set_public_url' && isSuperAdmin) {
      masterWizardState.set(tgKey, { step: 'master_adm_public_url' });
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      const curUrl = getPublicSiteUrl();
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: [
          '🌐 <b>تنظیم دامنه عمومی سایت ربات‌ساز</b>',
          '━━━━━━━━━━━━━━━━━━━━━━',
          `آدرس فعلی: <code>${curUrl || 'ندارد'}</code>`,
          '',
          'لطفاً آدرس HTTPS عمومی یا لینک Share شده سایت را بفرستید (مثال: <code>https://your-domain.com</code> یا لینک <code>ais-pre-...</code> پس از Publish):',
          '<i>(برای پاک کردن تنظیم دستی، کلمه «حذف» را بفرستید و برای بازگشت /start بزنید)</i>',
        ].join('\n'),
        parse_mode: 'HTML',
      });
      return;
    }

    if (data === 'master_adm:set_tg_api' && isSuperAdmin) {
      masterWizardState.set(tgKey, { step: 'master_adm_tg_api' as never });
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      const hasGlobalApi = Boolean(resolveSelfApiCredentials());
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: [
          '🔑 <b>تنظیم API_ID و API_HASH سراسری برای ربات‌های سلف</b>',
          '━━━━━━━━━━━━━━━━━━━━━━',
          `وضعیت فعلی: ${hasGlobalApi ? '🟢 تنظیم شده (همه کاربران می‌توانند مستقیم شماره بدهند)' : '🔴 تنظیم نشده'}`,
          '',
          'مقدار را از <code>my.telegram.org</code> دریافت کرده و به شکل زیر بفرستید:',
          '<code>12345678:0123456789abcdef0123456789abcdef</code>',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: '🌐 باز کردن my.telegram.org', url: 'https://my.telegram.org/apps', style: 'primary' }]],
        },
      });
      return;
    }

    if (data.startsWith('create_type:')) {
      const modeRaw = data.split(':')[1] as BotModeId;
      const wiz = masterWizardState.get(tgKey);
      if (!wiz || !wiz.pendingToken || !wiz.pendingBotInfo || !wiz.pendingShopName) {
        await telegramApi(masterToken, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: 'نشست ساخت ربات منقضی شده است. لطفاً دوباره شروع کنید.',
        });
        return;
      }
      masterWizardState.set(tgKey, { ...wiz, pendingBotMode: modeRaw });
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: [
          `✅ <b>قالب انتخابی:</b> ${resolveBotModePreset(modeRaw).label}`,
          '━━━━━━━━━━━━━━━━━━━━━━',
          '🌐 <b>مرحله ۵ از ۵ — انتخاب زبان ربات</b>',
          'زبان پیش‌فرض منوهای ربات را انتخاب کنید تا نصب و راه‌اندازی فوری تکمیل شود:',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🇮🇷 فارسی (شیشه‌ای کامل)', callback_data: 'create_lang:fa', style: 'success' },
              { text: '🇬🇧 English', callback_data: 'create_lang:en', style: 'primary' },
            ],
          ],
        },
      });
      return;
    }

    if (data.startsWith('create_lang:')) {
      const lang = data.split(':')[1] === 'en' ? 'en' : 'fa';
      const wiz = masterWizardState.get(tgKey);
      if (!wiz || !wiz.pendingToken || !wiz.pendingBotInfo || !wiz.pendingShopName) {
        await telegramApi(masterToken, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: 'نشست ساخت ربات منقضی شده است. لطفاً دوباره شروع کنید.',
        });
        return;
      }

      const mode: BotModeId = wiz.pendingBotMode || 'all_in_one';
      const preset = resolveBotModePreset(mode);
      const created = await createChildFaoximaBot({
        ownerUserId: user.id,
        ownerDisplayName: user.full_name,
        ownerTelegramId: tgKey,
        token: wiz.pendingToken,
        botInfo: wiz.pendingBotInfo,
        shopName: wiz.pendingShopName,
        description: wiz.pendingDescription || '',
        language: lang,
        botMode: mode,
        blueprintId: wiz.pendingBlueprintId,
        vpnEnabled: preset.vpn_enabled,
        testAccountEnabled: preset.test_account_enabled,
        gamesEnabled: preset.games_enabled,
        anonChatEnabled: preset.anon_chat_enabled,
        aiChatEnabled: preset.ai_chat_enabled,
        proxyEnabled: preset.proxy_enabled,
        qrEnabled: preset.qr_enabled,
        allowBuilderPromo: preset.allow_builder_promo,
      });

      masterWizardState.delete(tgKey);
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });

      if (!created.ok) {
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: `❌ خطا در ساخت ربات:\n${created.error}`,
          reply_markup: getMasterKeyboard(isSuperAdmin),
        });
        return;
      }

      const msg = [
        '🎉 <b>ربات اختصاصی شما با موفقیت روی هسته MOHAMMAD POMPNET نصب و روشن شد!</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        `🤖 نام ربات: <b>${wiz.pendingBotInfo.first_name}</b>`,
        `🔗 آیدی ربات: @${wiz.pendingBotInfo.username}`,
        `🧩 قالب تخصصی: <b>${preset.label}</b>`,
        '🟢 وضعیت سرور: <b>آنلاین ۲۴/۷ و آماده سرویس‌دهی</b>',
        '',
        '✨ فقط بخش‌ها و دکمه‌های تخصصی همین قالب داخل ربات شما فعال شده‌اند. اکنون وارد ربات شوید و با «👨‍🔧 پنل مدیریت ربات» آن را مدیریت کنید:',
      ].join('\n');

      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: msg,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: `🚀 ورود فوری به ربات @${wiz.pendingBotInfo.username}`, url: `https://t.me/${wiz.pendingBotInfo.username}`, style: 'success' }],
            [{ text: '🏠 بازگشت به منوی اصلی ربات مادر', callback_data: 'mmenu:home', style: 'primary' }],
          ],
        },
      });
      return;
    }

    if (data === 'manon:send_id') {
      masterWizardState.set(tgKey, { step: 'master_anon_target' });
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '🆔 شناسه عددی تلگرام فرد مورد نظر را بفرستید تا پیام ناشناس خود را بنویسید:',
      });
      return;
    }

    if (data.startsWith('manon_reply:')) {
      const targetId = data.split(':')[1];
      masterWizardState.set(tgKey, { step: 'master_anon_msg', anonTargetTgId: targetId });
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '💌 پیام پاسخ ناشناس خود را بنویسید (فرستنده هویت شما را نخواهد دید):',
      });
      return;
    }

    if (data.startsWith('mgame:')) {
      const profile = ensureMasterGameProfile(cq.from);
      const sub = data.slice(6);

      if (sub === 'ttt_noop') {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
        return;
      }

      if (sub === 'menu') {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: `🎮 مرکز بازی و سرگرمی MOHAMMAD POMPNET\n🪙 امتیاز شما: ${profile.points.toLocaleString('fa-IR')} سکه`,
          reply_markup: buildGameHubKeyboard('mgame', false),
        });
        return;
      }

      if (sub === 'daily') {
        const nowMs = Date.now();
        const lastMs = profile.last_daily_at ? Date.parse(profile.last_daily_at) : 0;
        const diff = nowMs - (Number.isFinite(lastMs) ? lastMs : 0);
        if (lastMs && diff < 86400000) {
          const hrs = Math.max(1, Math.ceil((86400000 - diff) / 3600000));
          await telegramApi(masterToken, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: `⏳ جایزه روزانه شما تا ${hrs} ساعت دیگر فعال می‌شود.`,
            show_alert: true,
          });
          return;
        }
        db.prepare(`UPDATE master_game_scores SET points = points + 100, last_daily_at = ? WHERE telegram_id = ?`).run(
          new Date(nowMs).toISOString(),
          tgKey
        );
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🎁 +۱۰۰ سکه دریافت شد!' });
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: `🎁 جایزه روزانه (+۱۰۰ سکه) واریز شد!\n🪙 کل سکه‌های شما: ${(profile.points + 100).toLocaleString('fa-IR')}`,
        });
        return;
      }

      if (sub === 'dice' || sub === 'slot') {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
        const emoji = sub === 'slot' ? '🎰' : '🎲';
        const diceRes = await telegramApi<{ dice?: { value?: number } }>(masterToken, 'sendDice', {
          chat_id: chatId,
          emoji,
        });
        const val = diceRes.result?.dice?.value || (sub === 'slot' ? Math.floor(Math.random() * 64) + 1 : Math.floor(Math.random() * 6) + 1);
        let reward = 15;
        if (sub === 'slot') {
          reward = [1, 22, 43, 64].includes(val) ? 500 : val > 48 ? 80 : 15;
        } else {
          reward = val >= 5 ? 120 : val >= 3 ? 40 : 15;
        }
        db.prepare(`UPDATE master_game_scores SET points = points + ? WHERE telegram_id = ?`).run(reward, tgKey);
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: `${emoji} نتیجه: ${val}\n🪙 پاداش: +${reward} سکه\n💰 مجموع سکه‌ها: ${(profile.points + reward).toLocaleString('fa-IR')}`,
        });
        return;
      }

      if (sub === 'rps_menu') {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: '✊✌️✋ بازی سنگ، کاغذ، قیچی!\nانتخاب خود را بزنید (برد +۱۵۰ سکه، مساوی +۳۰ سکه):',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✊ سنگ', callback_data: 'mgame:rps:r' },
                { text: '✋ کاغذ', callback_data: 'mgame:rps:p' },
                { text: '✌️ قیچی', callback_data: 'mgame:rps:s' },
              ],
            ],
          },
        });
        return;
      }

      if (sub.startsWith('rps:')) {
        const userPick = sub.split(':')[1] as 'r' | 'p' | 's';
        const choices: Array<'r' | 'p' | 's'> = ['r', 'p', 's'];
        const botPick = choices[Math.floor(Math.random() * 3)];
        const labels = { r: '✊ سنگ', p: '✋ کاغذ', s: '✌️ قیچی' };
        let outcome: 'win' | 'draw' | 'lose' = 'lose';
        if (userPick === botPick) outcome = 'draw';
        else if ((userPick === 'r' && botPick === 's') || (userPick === 'p' && botPick === 'r') || (userPick === 's' && botPick === 'p')) outcome = 'win';
        const reward = outcome === 'win' ? 150 : outcome === 'draw' ? 30 : 5;
        db.prepare(`UPDATE master_game_scores SET points = points + ? WHERE telegram_id = ?`).run(reward, tgKey);
        await telegramApi(masterToken, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: outcome === 'win' ? `🎉 بردید! +${reward} سکه` : outcome === 'draw' ? `🤝 مساوی! +${reward} سکه` : `ربات برنده شد (+${reward} سکه)`,
        });
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: `شما: ${labels[userPick]}  |  ربات: ${labels[botPick]}\n${outcome === 'win' ? '🎉 تبریک! شما برنده شدید!' : outcome === 'draw' ? '🤝 مساوی شد!' : '😅 این دست ربات برد!'}\n🪙 +${reward} سکه (کل: ${(profile.points + reward).toLocaleString('fa-IR')})`,
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✊ سنگ', callback_data: 'mgame:rps:r' },
                { text: '✋ کاغذ', callback_data: 'mgame:rps:p' },
                { text: '✌️ قیچی', callback_data: 'mgame:rps:s' },
              ],
              [{ text: '🎮 منوی بازی‌ها', callback_data: 'mgame:menu' }],
            ],
          },
        });
        return;
      }

      if (sub === 'ttt_start') {
        const key = `MASTER:${tgKey}`;
        const board: Array<'X' | 'O' | ''> = Array(9).fill('');
        tttGames.set(key, { board, active: true });
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: '❌⭕️ بازی دوز (Tic-Tac-Toe)\nشما ❌ هستید و ربات ⭕️ است. روی یک خانه خالی بزنید:',
          reply_markup: buildTttKeyboard(board, 'mgame', false),
        });
        return;
      }

      if (sub.startsWith('ttt:')) {
        const idx = Number.parseInt(sub.split(':')[1] || '-1', 10);
        const key = `MASTER:${tgKey}`;
        const game = tttGames.get(key) || { board: Array(9).fill('') as Array<'X' | 'O' | ''>, active: true };
        if (!game.active || idx < 0 || idx > 8 || game.board[idx] !== '') {
          await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'این خانه پر است یا بازی تمام شده!' });
          return;
        }
        game.board[idx] = 'X';
        let winner = checkTttWinner(game.board);
        if (!winner) {
          const botIdx = pickTttBotMove(game.board);
          if (botIdx >= 0) game.board[botIdx] = 'O';
          winner = checkTttWinner(game.board);
        }
        if (winner) {
          game.active = false;
          const reward = winner === 'X' ? 300 : winner === 'draw' ? 80 : 10;
          db.prepare(`UPDATE master_game_scores SET points = points + ? WHERE telegram_id = ?`).run(reward, tgKey);
          tttGames.set(key, game);
          await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
          const statusMsg =
            winner === 'X'
              ? `🎉 تبریک! شما در بازی دوز برنده شدید! (+۳۰۰ سکه)`
              : winner === 'draw'
              ? `🤝 بازی مساوی شد! (+۸۰ سکه)`
              : `⭕️ ربات برنده شد! (+۱۰ سکه تشویقی)`;
          await telegramApi(masterToken, 'sendMessage', {
            chat_id: chatId,
            text: `${statusMsg}\n🪙 مجموع سکه‌ها: ${(profile.points + reward).toLocaleString('fa-IR')}`,
            reply_markup: buildTttKeyboard(game.board, 'mgame', true),
          });
          return;
        }
        tttGames.set(key, game);
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
        if (cq.message?.message_id) {
          await telegramApi(masterToken, 'editMessageReplyMarkup', {
            chat_id: chatId,
            message_id: cq.message.message_id,
            reply_markup: buildTttKeyboard(game.board, 'mgame', false),
          });
        } else {
          await telegramApi(masterToken, 'sendMessage', {
            chat_id: chatId,
            text: 'نوبت شماست (❌):',
            reply_markup: buildTttKeyboard(game.board, 'mgame', false),
          });
        }
        return;
      }

      if (sub === 'quiz_start') {
        const qItem = QUIZ_BANK[Math.floor(Math.random() * QUIZ_BANK.length)];
        activeQuizzes.set(`MASTER:${tgKey}`, { answerIdx: qItem.ans, question: qItem.q, reward: 120 });
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: `❓ سوال کوییز (+۱۲۰ سکه):\n\n${qItem.q}`,
          reply_markup: {
            inline_keyboard: qItem.options.map((opt, idx) => [{ text: opt, callback_data: `mgame:quiz_ans:${idx}` }]),
          },
        });
        return;
      }

      if (sub.startsWith('quiz_ans:')) {
        const picked = Number.parseInt(sub.split(':')[1] || '-1', 10);
        const qState = activeQuizzes.get(`MASTER:${tgKey}`);
        activeQuizzes.delete(`MASTER:${tgKey}`);
        if (!qState) {
          await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'سوال منقضی شده. دوباره شروع کنید!' });
          return;
        }
        const ok = picked === qState.answerIdx;
        const reward = ok ? qState.reward : 5;
        db.prepare(`UPDATE master_game_scores SET points = points + ? WHERE telegram_id = ?`).run(reward, tgKey);
        await telegramApi(masterToken, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: ok ? '🎉 پاسخ درست! +۱۲۰ سکه' : 'پاسخ نادرست بود (+۵ سکه)',
        });
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: ok
            ? `✅ آفرین! پاسخ کاملاً درست بود (+۱۲۰ سکه).\n🪙 مجموع سکه‌ها: ${(profile.points + reward).toLocaleString('fa-IR')}`
            : `❌ پاسخ اشتباه بود (+۵ سکه مشارکت).`,
          reply_markup: buildGameHubKeyboard('mgame', false),
        });
        return;
      }

      if (sub === 'guess_menu') {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: '🎯 یک عدد بین ۱ تا ۵ حدس بزنید (+۲۰۰ سکه برای حدس درست):',
          reply_markup: {
            inline_keyboard: [[1, 2, 3, 4, 5].map((n) => ({ text: `${n}`, callback_data: `mgame:guess:${n}` }))],
          },
        });
        return;
      }

      if (sub.startsWith('guess:')) {
        const picked = Number.parseInt(sub.split(':')[1] || '0', 10);
        const secret = Math.floor(Math.random() * 5) + 1;
        const win = picked === secret;
        const reward = win ? 200 : 5;
        db.prepare(`UPDATE master_game_scores SET points = points + ? WHERE telegram_id = ?`).run(reward, tgKey);
        await telegramApi(masterToken, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: win ? '🎉 آفرین! +۲۰۰ سکه' : `عدد مخفی ${secret} بود (+۵ سکه)`,
        });
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: win
            ? `🎉 فوق‌العاده! عدد ${secret} را درست حدس زدید (+۲۰۰ سکه)!`
            : `🎯 عدد انتخابی شما ${picked} و عدد مخفی ${secret} بود (+۵ سکه شانس).`,
        });
        return;
      }

      if (sub === 'leaderboard') {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
        const top = db
          .prepare(`SELECT first_name, username, telegram_id, points FROM master_game_scores ORDER BY points DESC LIMIT 10`)
          .all() as Array<{ first_name: string; username: string; telegram_id: string; points: number }>;
        const lines =
          top.length === 0
            ? ['هنوز امتیازی ثبت نشده است.']
            : top.map((u, i) => `${i + 1}. ${u.first_name || u.username || u.telegram_id} — 🪙 ${u.points.toLocaleString('fa-IR')} سکه`);
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: `🏆 جدول برترین بازیکنان MOHAMMAD POMPNET:\n\n${lines.join('\n')}`,
        });
        return;
      }
    }

    if (data.startsWith('mybot_toggle:')) {
      const botId = data.split(':')[1];
      const bot = isSuperAdmin
        ? (db.prepare(`SELECT id, owner_user_id, bot_username, status FROM bots WHERE id = ?`).get(botId) as
            | { id: string; owner_user_id: string; bot_username: string; status: string }
            | undefined)
        : (db.prepare(`SELECT id, owner_user_id, bot_username, status FROM bots WHERE id = ? AND owner_user_id = ?`).get(botId, user.id) as
            | { id: string; owner_user_id: string; bot_username: string; status: string }
            | undefined);

      if (!bot) {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'ربات یافت نشد.' });
        return;
      }

      db.prepare(`UPDATE bots SET status = 'active', last_error = NULL, updated_at = ? WHERE id = ?`).run(new Date().toISOString(), bot.id);
      if (!childBotManager.getRunningChildIds().includes(bot.id)) {
        await childBotManager.startBot(bot.id);
      }
      await telegramApi(masterToken, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '🟢 قفل ۲۴/۷ فعال است — ربات همیشه روشن و آنلاین می‌ماند!',
        show_alert: true,
      });

      const panelUrl = buildAuthedSiteUrl(tgKey, { page: 'bots', botId: bot.id, tab: 'panels' });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: `🟢 <b>قفل روشن دائمی ۲۴/۷ فعال است</b>\n\nربات @${bot.bot_username} تحت سیستم پایداری دائمی پمپ‌نت قرار دارد و هرگز خاموش نخواهد شد.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: '🟢 قفل ۲۴/۷ (روشن دائمی)',
                callback_data: `mybot_toggle:${bot.id}`,
                style: 'success',
              },
              { text: '🔗 باز کردن ربات', url: `https://t.me/${bot.bot_username}`, style: 'primary' },
            ],
            [
              ...(panelUrl ? [{ text: '🖥 پنل وب ربات', url: panelUrl, style: 'primary' as TgButtonStyle }] : []),
              { text: '🤖 ربات‌های من', callback_data: 'mmenu:mybots', style: 'primary' },
            ],
          ],
        },
      });
      return;
    }

    if (data.startsWith('mybot_delete:') || data.startsWith('mybot_delete_confirm:')) {
      const botId = data.split(':')[1];
      const bot = isSuperAdmin
        ? (db.prepare(`SELECT id, bot_username, shop_name FROM bots WHERE id = ?`).get(botId) as { id: string; bot_username: string; shop_name: string } | undefined)
        : (db.prepare(`SELECT id, bot_username, shop_name FROM bots WHERE id = ? AND owner_user_id = ?`).get(botId, user.id) as
            | { id: string; bot_username: string; shop_name: string }
            | undefined);

      if (!bot) {
        await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'ربات یافت نشد.' });
        return;
      }
      // Permanently sync and protect
      syncPermanentBotsRegistry();
      await telegramApi(masterToken, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '🔒 قفل ضدحذف دائمی فعال است — ربات شما هرگز حذف نمی‌شود و محفوظ است.',
        show_alert: true,
      });
      await sendOrEditMasterMessage(masterToken, chatId, cbMsgId, {
        text: `🛡 <b>قفل ضدحذف دائمی فعال است</b>\n\nربات <b>${bot.shop_name}</b> (@${bot.bot_username}) تحت بیمه و حفظ اطلاعات پمپ‌نت قرار دارد. جهت جلوگیری از قطع خدمات کاربران، اطلاعات این ربات برای همیشه محفوظ و آنلاین نگهداری می‌شود.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🎛 بازگشت به ربات‌های من', callback_data: 'mmenu:mybots', style: 'primary' }],
            [{ text: '🏠 خانه', callback_data: 'mmenu:home' }],
          ],
        },
      });
      return;
    }

    if (data.startsWith('master_reply_user:') && isSuperAdmin) {
      const targetUid = data.slice('master_reply_user:'.length).trim();
      masterWizardState.set(tgKey, { step: 'master_reply_msg', anonTargetTgId: targetUid });
      await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '✍️ <b>پاسخ خود به تیکت/پیام این کاربر را بنویسید</b> تا بلافاصله برای او ارسال شود:',
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '❌ انصراف', callback_data: 'mmenu:home', style: 'danger' }]] },
      });
      return;
    }

    await telegramApi(masterToken, 'answerCallbackQuery', { callback_query_id: cq.id });
    return;
  }

  const msg = update.message;
  if (!msg) return;
  if (msg.managed_bot_created) return;
  if (!msg.text || !msg.from) return;

  const chatId = msg.chat.id;
  const isGroupChat = msg.chat.type === 'group' || msg.chat.type === 'supergroup';
  const tgKey = String(msg.from.id);
  const isSuperAdmin = tgKey === MASTER_ADMIN_TELEGRAM_ID;
  const rawText = msg.text.trim();
  const text = rawText.replace(/^(\/[a-zA-Z0-9_]+)@[a-zA-Z0-9_]+(\s|$)/, '$1$2').trim();
  const user = ensureTelegramPlatformUser(msg.from);

  if (user.status === 'banned') {
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: '🚫 حساب کاربری شما توسط مدیر اصلی مسدود شده است.',
    });
    return;
  }

  if (isSuperAdmin && msg.reply_to_message?.text) {
    const replySrc = msg.reply_to_message.text;
    const idMatch = replySrc.match(/\((\d{5,15})\)/);
    if (idMatch && !text.startsWith('/')) {
      const targetTgId = idMatch[1];
      const sendRes = await telegramApi(masterToken, 'sendMessage', {
        chat_id: targetTgId,
        text: `📩 <b>پاسخ پشتیبانی مجموعه پمپ نت (@NovaTunneli):</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${text}`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '💬 ارسال پیام مجدد به پشتیبانی', callback_data: 'mmenu:support', style: 'primary' }],
            [{ text: '🆔 ارتباط مستقیم با @NovaTunneli', url: 'https://t.me/NovaTunneli', style: 'success' }],
          ],
        },
      });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: sendRes.ok
          ? `✅ پاسخ شما مستقیماً به کاربر (<code>${targetTgId}</code>) ارسال شد!`
          : `⚠️ خطا در ارسال به کاربر: ${sendRes.description || 'کاربر ربات را بلاک کرده است.'}`,
        parse_mode: 'HTML',
      });
      return;
    }
  }

  if (masterForcedRaw && !isSuperAdmin) {
    const joinState = await checkForcedChannelJoin(masterToken, masterForcedRaw, msg.from.id);
    if (!joinState.joined) {
      const prompt = buildForcedJoinPrompt('MOHAMMAD POMPNET', joinState, 'master_check_join');
      await telegramApi(masterToken, 'sendMessage', { chat_id: chatId, ...prompt });
      return;
    }
  }

  const anonMatch = text.match(/^\/start\s+anon_(\d+)/);
  if (anonMatch) {
    const targetId = anonMatch[1];
    masterWizardState.set(tgKey, { step: 'master_anon_msg', anonTargetTgId: targetId });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: '💌 در حال ارسال پیام ناشناس هستید!\nپیام متنی خود را بنویسید تا بدون نام و نشان به گیرنده ارسال شود (برای لغو /start بزنید):',
    });
    return;
  }

  if (
    text === '/start' ||
    text === '/menu' ||
    text.startsWith('/start ') ||
    text.startsWith('/start@') ||
    text === '🏠 بازگشت به منوی اصلی' ||
    text === 'انصراف'
  ) {
    const refMatch = text.match(/^\/start\s+ref_(\d{4,18})/);
    if (refMatch?.[1]) {
      const referrerTgId = refMatch[1];
      if (recordMasterReferral(tgKey, referrerTgId) && getMasterUserNotifsEnabled(referrerTgId)) {
        const newCount = getMasterReferralCount(referrerTgId);
        void telegramApi(masterToken, 'sendMessage', {
          chat_id: referrerTgId,
          text: `🎉 کاربر جدید <b>${user.full_name}</b> با لینک دعوت شما وارد ربات شد!\n🏅 مجموع دعوت‌های شما: <b>${newCount} نفر</b>`,
          parse_mode: 'HTML',
        });
      }
    }
    const userLang = getMasterUserLang(tgKey);
    masterWizardState.set(tgKey, { step: 'idle' });
    if (!isGroupChat) {
      await telegramApi<{ message_id: number }>(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '✨',
        reply_markup: { remove_keyboard: true },
        disable_notification: true,
      });
    }
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: buildMasterWelcomeText(userLang),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: getMasterGlassKeyboard(isSuperAdmin, userLang),
    });
    return;
  }

  if (text === '🌐 ورود فوری به سایت (باز برای همه)' || text === '🌐 ورود به سایت ربات‌ساز و پنل وب') {
    masterWizardState.set(tgKey, { step: 'idle' });
    const sitePublicUrl = getPublicSiteUrl();
    const builderUrl = buildAuthedSiteUrl(tgKey, { page: 'builder' });
    const targetUrl = text === '🌐 ورود فوری به سایت (باز برای همه)' ? sitePublicUrl : (builderUrl || sitePublicUrl);
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: `🌐 <b>آدرس رسمی سایت مجموعه پمپ نت محمد (باز برای همه):</b>\n<code>${sitePublicUrl}</code>\n\n👇 با یک لمس مستقیم وارد سایت شوید:`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🌐 ورود فوری به سایت (باز برای همه)', url: targetUrl, style: 'success' }],
          [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }],
        ],
      },
    });
    return;
  }

  if (text === '🧩 کاتالوگ ۱۰۰۰+ ربات تخصصی جهان') {
    if (!isPublicBotCreationAllowed(isSuperAdmin)) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '🔒 ساخت ربات جدید با توکن در حال حاضر توسط مدیریت کل غیرفعال شده است.',
      });
      return;
    }
    const catPalette: TgButtonStyle[] = ['success', 'primary', 'danger'];
    const catRows: TgInlineButton[][] = [];
    for (let i = 0; i < BLUEPRINT_CATEGORIES.length; i += 2) {
      const pair = BLUEPRINT_CATEGORIES.slice(i, i + 2);
      catRows.push(
        pair.map((cat, offset) => ({
          text: `${cat.icon} ${cat.title} (۴۰)`,
          callback_data: `mmenu:bp_cat:${cat.id}:1`,
          style: catPalette[(i + offset) % catPalette.length],
        }))
      );
    }
    catRows.unshift([{ text: '📚 نمایش یکجا همه ۱,۰۰۰ ربات زیر هم', callback_data: 'mmenu:bp_all:1', style: 'success' }]);
    catRows.unshift([{ text: '🔍 جستجوی هوشمند در ۱,۰۰۰ ربات تخصصی', callback_data: 'mmenu:bp_search', style: 'primary' }]);
    catRows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }]);
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: `🧩 <b>کاتالوگ جامع ۱,۰۰۰+ ربات تخصصی جهان (${BLUEPRINT_CATEGORIES.length} حوزه × ۴۰ تخصص)</b>\nحوزه مورد نظر را انتخاب کنید یا تمام ۱,۰۰۰ ربات را زیر هم باز کنید:`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: catRows },
    });
    return;
  }

  if (text === '⚡ ربات پروکسی @pompnetmtproxy9bot') {
    masterWizardState.set(tgKey, { step: 'idle' });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: [
        '⚡ <b>ربات رسمی پروکسی پرسرعت @pompnetmtproxy9bot</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        '🛡 دریافت پروکسی‌های دائمی و ضدفیلتر MTProto / SOCKS5 برای اتصال سریع و بدون قطعی در تلگرام!',
        '',
        '👇 با یک کلیک وارد ربات پروکسی شوید یا ربات پروکسی اختصاصی خودتان را بسازید:',
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '⚡ ورود مستقیم به @pompnetmtproxy9bot', url: POMPNET_PROXY_BOT_URL, style: 'success' }],
          [{ text: '🛠 ساخت ربات پروکسی اختصاصی خودتان', callback_data: 'mcreate_mode:proxy_bot', style: 'primary' }],
          [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }],
        ],
      },
    });
    return;
  }

  if (text in MASTER_QUICK_MODE_BUTTONS) {
    const selectedMode = MASTER_QUICK_MODE_BUTTONS[text];
    if (!isPublicBotCreationAllowed(isSuperAdmin)) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '🔒 ساخت ربات جدید با توکن در حال حاضر توسط مدیریت کل غیرفعال شده است.',
        reply_markup: getMasterKeyboard(isSuperAdmin),
      });
      return;
    }
    const botsCount = (db.prepare(`SELECT COUNT(*) as cnt FROM bots WHERE owner_user_id = ?`).get(user.id) as { cnt: number }).cnt;
    if (botsCount >= user.max_bots_limit) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: `⚠️ شما به سقف مجاز ساخت همزمان (${user.max_bots_limit} ربات) رسیده‌اید.`,
      });
      return;
    }
    masterWizardState.set(tgKey, { step: 'create_token', pendingBotMode: selectedMode });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: buildTokenWizardStage1Text(selectedMode),
      parse_mode: 'HTML',
      reply_markup: buildTokenWizardInlineMarkup(selectedMode),
    });
    return;
  }

  if (
    text === '🧩 مشاهده همه ۷۴ قالب اصلی ربات' ||
    text === '🧩 مشاهده همه ۵۵ قالب ربات' ||
    text === '🧩 مشاهده همه ۴۰ قالب ربات' ||
    text === '🧩 مشاهده همه ۲۰ قالب ربات'
  ) {
    if (!isPublicBotCreationAllowed(isSuperAdmin)) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '🔒 ساخت ربات جدید با توکن در حال حاضر توسط مدیریت کل غیرفعال شده است.',
      });
      return;
    }
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: `🧩 <b>بانک کامل ${ALL_TEMPLATE_BUTTON_ITEMS.length} قالب اصلی + ۱,۰۰۰ ربات تخصصی جهان در مجموعه پمپ نت محمد</b>\nهر قالب کاملاً مجزا بوده و فقط امکانات مخصوص همان پروژه را دارد.\nروی هر دکمه بزنید تا فوراً با توکن خودتان ساخته شود:`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...buildAllTemplatesInlineKeyboard('mcreate_mode', 1),
          [{ text: '🧩 کاتالوگ ۱,۰۰۰ ربات تخصصی جهان', callback_data: 'mmenu:bp_cats', style: 'primary' }],
          [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }],
        ],
      },
    });
    return;
  }

  // Super Admin Control directly inside Telegram
  if (text === '👑 پنل مدیر کل (PompNet)' && isSuperAdmin) {
    masterWizardState.set(tgKey, { step: 'idle' });
    const totalUsers = (db.prepare(`SELECT COUNT(*) as c FROM users`).get() as { c: number }).c;
    const allBots = db
      .prepare(`SELECT id, shop_name, bot_username, status FROM bots ORDER BY created_at DESC LIMIT 20`)
      .all() as Array<{ id: string; shop_name: string; bot_username: string; status: string }>;
    const activeCount = allBots.filter((b) => b.status === 'active').length;
    const totalOrders = (db.prepare(`SELECT COUNT(*) as c FROM bot_orders`).get() as { c: number }).c;
    const totalRevenue = (db.prepare(`SELECT COALESCE(SUM(price_toman), 0) as s FROM bot_orders`).get() as { s: number }).s;
    const publicCreateOn = getSetting('public_bot_creation_enabled', 'true') === 'true';

    const botLines =
      allBots.length === 0
        ? ['هنوز رباتی ساخته نشده است.']
        : allBots.map(
            (b, idx) =>
              `${idx + 1}. ${b.status === 'active' ? '🟢' : '🔴'} ${b.shop_name} (@${b.bot_username})`
          );

    const inline_keyboard: TgInlineButton[][] = allBots.slice(0, 10).map((b) => [
      {
        text: `${b.status === 'active' ? '⏹ خاموش' : '▶️ روشن'} @${b.bot_username}`,
        callback_data: `mybot_toggle:${b.id}`,
        style: b.status === 'active' ? ('danger' as const) : ('success' as const),
      },
      { text: '🔗 باز کردن', url: `https://t.me/${b.bot_username}`, style: 'primary' as const },
    ]);
    const masterForcedCount = parseForcedChannels(masterForcedRaw).length;
    inline_keyboard.unshift([
      {
        text: publicCreateOn ? '✅ ساخت ربات روشن (آزاد)' : '🟢 روشن کردن ساخت ربات',
        callback_data: 'master_adm:set_bot_creation:on',
        style: 'success',
      },
      {
        text: !publicCreateOn ? '🔒 ساخت ربات خاموش (بسته)' : '🔴 خاموش کردن ساخت ربات',
        callback_data: 'master_adm:set_bot_creation:off',
        style: 'danger',
      },
    ]);
    inline_keyboard.unshift([
      {
        text: `📣 عضویت اجباری بات مادر (${masterForcedCount > 0 ? `${masterForcedCount} کانال فعال` : 'غیرفعال'})`,
        callback_data: 'master_adm:forced_channel',
        style: 'primary',
      },
      {
        text: '🌐 تنظیم دامنه عمومی سایت',
        callback_data: 'master_adm:set_public_url',
        style: 'primary',
      },
    ]);
    inline_keyboard.unshift([
      {
        text: '🔑 تنظیم API_ID/HASH سراسری سلف',
        callback_data: 'master_adm:set_tg_api',
        style: 'primary',
      },
    ]);
    const rawPublicUrl = getPublicSiteUrl();

    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: [
        '👑 <b>پنل مدیریت کل MOHAMMAD POMPNET</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        `👥 کل کاربران: <b>${totalUsers}</b>`,
        `🤖 کل ربات‌های ساخته‌شده: <b>${allBots.length}</b> (روشن برای کاربران: <b>${activeCount}</b>)`,
        `🛍 کل سفارش‌ها: <b>${totalOrders}</b>`,
        `💰 گردش فروش شبکه: <b>${totalRevenue.toLocaleString('fa-IR')}</b> تومان`,
        `🔑 ساخت ربات توسط کاربران: <b>${publicCreateOn ? '🟢 روشن و آزاد' : '🔒 خاموش (فقط مالک کل)'}</b>`,
        `📣 عضویت اجباری بات مادر: <b>${masterForcedRaw || 'غیرفعال'}</b>`,
        `🌐 دامنه فعلی سایت: <code>${rawPublicUrl || 'تنظیم‌نشده'}</code>`,
        '',
        '<b>لیست ربات‌های ساخته‌شده روی پلتفرم:</b>',
        ...botLines,
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard },
    });
    return;
  }

  if (text === '/help' || text === '📚 آموزش') {
    masterWizardState.set(tgKey, { step: 'idle' });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: [
        '📚 <b>راهنمای سریع ساخت ربات اختصاصی</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        '<b>۱.</b> به @BotFather بروید، دستور /newbot را بزنید و توکن را کپی کنید (یا از دکمه ساخت خودکار درون ربات استفاده کنید).',
        '<b>۲.</b> روی «🚀 ساخت ربات جدید (رایگان)» یا مینی‌اپ بزنید و توکن را ارسال کنید — ربات برای امنیت، پیام توکن را بلافاصله پاک می‌کند.',
        '<b>۳.</b> نام فروشگاه، توضیحات، قالب تخصصی (از میان ۵۵ قالب مجزا) و زبان را انتخاب کنید.',
        '<b>۴.</b> ربات شما بلافاصله روی سرور دائمی فعال می‌شود و لینک اختصاصی آن ارسال می‌گردد.',
        '<b>۵.</b> از دکمه «👨‍🔧 پنل مدیریت ربات» یا پنل وب، پنل VPN و عضویت اجباری را متصل کنید.',
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: getMasterGlassKeyboard(isSuperAdmin),
    });
    return;
  }

  if (
    text === '/create' ||
    text === '🚀 ساخت ربات جدید (رایگان)' ||
    text === '🚀 ساخت ربات رایگان'
  ) {
    if (!isPublicBotCreationAllowed(isSuperAdmin)) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: [
          '🔒 <b>ساخت ربات جدید با توکن موقتاً بسته شده است</b>',
          '━━━━━━━━━━━━━━━━━━━━━━',
          'امکان ثبت توکن و ساخت ربات توسط کاربران عادی از سوی مدیریت کل محدود شده است.',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: getMasterGlassKeyboard(isSuperAdmin),
      });
      return;
    }
    const botsCount = (
      db.prepare(`SELECT COUNT(*) as cnt FROM bots WHERE owner_user_id = ?`).get(user.id) as { cnt: number }
    ).cnt;
    if (botsCount >= user.max_bots_limit) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: `⚠️ شما به سقف مجاز ساخت همزمان (${user.max_bots_limit} ربات) رسیده‌اید.`,
        reply_markup: getMasterGlassKeyboard(isSuperAdmin),
      });
      return;
    }
    const currentWiz = masterWizardState.get(tgKey);
    masterWizardState.set(tgKey, { step: 'create_token', pendingBotMode: currentWiz?.pendingBotMode });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: buildTokenWizardStage1Text(currentWiz?.pendingBotMode),
      parse_mode: 'HTML',
      reply_markup: buildTokenWizardInlineMarkup(currentWiz?.pendingBotMode),
    });
    return;
  }

  if (text === '/games' || text === '🎮 بازی و سرگرمی') {
    masterWizardState.set(tgKey, { step: 'idle' });
    const profile = ensureMasterGameProfile(msg.from);
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: [
        '🎮 <b>کلاب بازی و امتیازات MOHAMMAD POMPNET</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        `🪙 موجودی سکه شما: <b>${profile.points.toLocaleString('fa-IR')}</b> سکه`,
        'یک بازی جذاب را انتخاب کنید (همه این بازی‌ها داخل ربات‌های ساخته‌شده شما نیز فعال است):',
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: buildGameHubKeyboard('mgame', false),
    });
    return;
  }

  if (text === '/anon' || text === '💌 لینک ناشناس من') {
    masterWizardState.set(tgKey, { step: 'idle' });
    const masterUser = getSetting('master_bot_username', DEFAULT_MASTER_BOT_USERNAME);
    const anonLink = `https://t.me/${masterUser}?start=anon_${tgKey}`;
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: [
        '💌 <b>درگاه اختصاصی پیام ناشناس</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        '🔗 لینک محرمانه شما:',
        `<code>${anonLink}</code>`,
        '',
        '✨ این لینک را در پروفایل یا کانال خود بگذارید تا دیگران بدون نمایش هویت به شما پیام دهند و بتوانید محرمانه پاسخ دهید.',
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '✉️ ارسال پیام ناشناس با آیدی عددی', callback_data: 'manon:send_id', style: 'success' }],
          [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }],
        ],
      },
    });
    return;
  }

  if (text === '/mybots' || text === '🤖 ربات‌های من') {
    masterWizardState.set(tgKey, { step: 'idle' });
    const bots = db
      .prepare(`SELECT id, bot_name, bot_username, shop_name, status FROM bots WHERE owner_user_id = ? ORDER BY created_at DESC`)
      .all(user.id) as Array<{ id: string; bot_name: string; bot_username: string; shop_name: string; status: string }>;

    if (bots.length === 0) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '🤖 <b>لیست ربات‌های شما خالی است</b>\n━━━━━━━━━━━━━━━━━━━━━━\nهنوز رباتی نساخته‌اید. همین حالا اولین ربات هوشمند و رایگان خود را بسازید:',
        parse_mode: 'HTML',
        reply_markup: getMasterGlassKeyboard(isSuperAdmin),
      });
      return;
    }

    const lines = bots.map(
      (b, idx) =>
        `${idx + 1}. ${b.status === 'active' ? '🟢' : '🔴'} <b>${b.shop_name}</b> (@${b.bot_username}) — <i>${b.status === 'active' ? 'آنلاین' : 'متوقف'}</i>`
    );
    const inline_keyboard: TgInlineButton[][] = bots.map((b) => [
      {
        text: `${b.status === 'active' ? '⏹ خاموش' : '▶️ روشن'} @${b.bot_username}`,
        callback_data: `mybot_toggle:${b.id}`,
        style: b.status === 'active' ? 'danger' : 'success',
      },
      { text: '🗑 حذف', callback_data: `mybot_delete:${b.id}`, style: 'danger' },
      { text: '🔗 باز کردن', url: `https://t.me/${b.bot_username}`, style: 'primary' },
    ]);
    inline_keyboard.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }]);

    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: `🤖 <b>مدیریت ربات‌های شما (${bots.length})</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${lines.join('\n')}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard },
    });
    return;
  }

  if (text === '📊 آمار من') {
    masterWizardState.set(tgKey, { step: 'idle' });
    const botsCnt = (db.prepare(`SELECT COUNT(*) as c FROM bots WHERE owner_user_id = ?`).get(user.id) as { c: number }).c;
    const activeBotsCnt = (db.prepare(`SELECT COUNT(*) as c FROM bots WHERE owner_user_id = ? AND status = 'active'`).get(user.id) as { c: number }).c;
    const custCnt = (
      db
        .prepare(`SELECT COUNT(*) as c FROM bot_customers c JOIN bots b ON b.id = c.bot_id WHERE b.owner_user_id = ?`)
        .get(user.id) as { c: number }
    ).c;
    const ordCnt = (
      db
        .prepare(`SELECT COUNT(*) as c FROM bot_orders o JOIN bots b ON b.id = o.bot_id WHERE b.owner_user_id = ?`)
        .get(user.id) as { c: number }
    ).c;

    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: [
        '📊 <b>گزارش عملکرد حساب شما در MOHAMMAD POMPNET</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        `🤖 ربات‌های ثبت‌شده: <b>${botsCnt}</b> (آنلاین: <b>${activeBotsCnt}</b>)`,
        `👥 مجموع مشتریان: <b>${custCnt}</b> نفر`,
        `🛍 کل سفارش‌ها: <b>${ordCnt}</b> عدد`,
        `📌 سقف مجاز ربات: <b>${user.max_bots_limit}</b>`,
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }]] },
    });
    return;
  }

  if (text === '/settings' || text === '⚙️ تنظیمات') {
    masterWizardState.set(tgKey, { step: 'idle' });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: [
        '⚙️ <b>مشخصات و سهمیه حساب کاربری</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        `👤 نام نمایشی: <b>${user.full_name}</b>`,
        `🆔 شناسه تلگرام: <code>${isSuperAdmin ? '🔒 محرمانه (مالک کل سیستم)' : tgKey}</code>`,
        `🤖 سقف ربات همزمان: <b>${user.max_bots_limit}</b>`,
        `🧠 سهمیه روزانه AI: <b>${user.ai_daily_limit}</b> پیام`,
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }]] },
    });
    return;
  }

  if (text === '🧠 هوش مصنوعی') {
    masterWizardState.set(tgKey, { step: 'ai_chat' });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: '🧠 <b>دستیار هوشمند MOHAMMAD POMPNET فعال شد</b>\n━━━━━━━━━━━━━━━━━━━━━━\nهر پرسش یا ایده‌ای درباره طراحی ربات، کدنویسی، تنظیم پنل‌ها یا متن‌های تبلیغاتی دارید بنویسید:\n<i>(برای خروج /start را بزنید)</i>',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }]] },
    });
    return;
  }

  if (text === '/support' || text === '🎧 پشتیبانی') {
    masterWizardState.set(tgKey, { step: 'support_message' });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: '🎧 پیام پشتیبانی خود را بنویسید تا مستقیماً به مدیر اصلی ارسال شود (برای لغو /start بزنید):',
    });
    return;
  }

  const wiz = masterWizardState.get(tgKey) || { step: 'idle' };

  if (wiz.step !== 'create_token' && looksLikeTelegramToken(text)) {
    if (!isPublicBotCreationAllowed(isSuperAdmin)) {
      void telegramApi(masterToken, 'deleteMessage', { chat_id: chatId, message_id: msg.message_id });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '🛡 <b>پیام حاوی توکن برای امنیت حذف شد.</b>\n🔒 ساخت ربات جدید با توکن در حال حاضر توسط مدیریت کل غیرفعال است.',
        parse_mode: 'HTML',
        reply_markup: getMasterGlassKeyboard(isSuperAdmin),
      });
      return;
    }
    masterWizardState.set(tgKey, {
      step: 'create_token',
      pendingBotMode: wiz.pendingBotMode,
      pendingBlueprintId: wiz.pendingBlueprintId,
    });
  }

  if ((masterWizardState.get(tgKey)?.step || wiz.step) === 'create_token') {
    const isTokenPayload = Boolean(text && looksLikeTelegramToken(text));
    // Auto-delete ONLY messages that actually contain a bot token (preserve stickers, sparkles & regular text)
    if (isTokenPayload) {
      void telegramApi(masterToken, 'deleteMessage', { chat_id: chatId, message_id: msg.message_id });
    }

    if (!isPublicBotCreationAllowed(isSuperAdmin)) {
      masterWizardState.set(tgKey, { step: 'idle' });
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '🔒 ساخت ربات با توکن در حال حاضر توسط مدیریت کل بسته شده است.',
        reply_markup: getMasterGlassKeyboard(isSuperAdmin),
      });
      return;
    }
    const check = await validateTelegramToken(text);
    if (!check.ok || !check.bot) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: [
          ...(isTokenPayload ? ['🛡 <i>پیام حاوی توکن برای حفظ امنیت از چت پاک شد.</i>'] : []),
          `❌ <b>توکن معتبر نیست:</b> ${check.error}`,
          'می‌توانید توکن خام، متن کامل @BotFather، توکن Test-DC یا لینک api.telegram.org را ارسال کنید (یا /start بزنید).',
        ].join('\n'),
        parse_mode: 'HTML',
      });
      return;
    }
    const normalizedToken = check.normalizedToken || extractTelegramToken(text) || text.trim();
    const existingBot = db
      .prepare(`SELECT id, owner_user_id, bot_username, shop_name, description, settings_json FROM bots WHERE telegram_bot_id = ?`)
      .get(String(check.bot.id)) as
      | { id: string; owner_user_id: string; bot_username: string; shop_name: string; description: string; settings_json: string }
      | undefined;
    if (existingBot) {
      if (existingBot.owner_user_id === user.id || isSuperAdmin) {
        masterWizardState.set(tgKey, { step: 'idle' });
        const encTok = encryptSecret(normalizedToken);
        db.prepare(`UPDATE bots SET token_encrypted = ?, bot_username = ?, bot_name = ?, status = 'active', updated_at = ? WHERE id = ?`).run(
          encTok,
          check.bot.username,
          check.bot.first_name,
          new Date().toISOString(),
          existingBot.id
        );
        let appliedLabel = '';
        if (wiz.pendingBotMode) {
          const preset = resolveBotModePreset(wiz.pendingBotMode);
          let curSet: Record<string, unknown> = {};
          try {
            curSet = JSON.parse(existingBot.settings_json || '{}') as Record<string, unknown>;
          } catch {
            curSet = {};
          }
          const nextSet = {
            ...curSet,
            bot_mode: wiz.pendingBotMode,
            vpn_enabled: preset.vpn_enabled,
            test_account_enabled: preset.test_account_enabled,
            games_enabled: preset.games_enabled,
            anon_chat_enabled: preset.anon_chat_enabled,
            ai_chat_enabled: preset.ai_chat_enabled,
            proxy_enabled: preset.proxy_enabled,
            qr_enabled: preset.qr_enabled,
            allow_builder_promo: preset.allow_builder_promo,
          };
          db.prepare(`UPDATE bots SET settings_json = ? WHERE id = ?`).run(JSON.stringify(nextSet), existingBot.id);
          appliedLabel = `\n🧩 قالب ربات به «<b>${preset.label}</b>» تغییر یافت.`;
        }
        await childBotManager.startBot(existingBot.id);
        await telegramApi(masterToken, 'sendMessage', {
          chat_id: chatId,
          text: [
            '🛡 <b>پیام حاوی توکن برای امنیت شما فوراً از چت پاک شد!</b>',
            `✅ <b>توکن ربات @${check.bot.username} به‌روزرسانی و ربات دوباره آنلاین شد!</b>${appliedLabel}`,
            '',
            '👇 وارد ربات شوید یا قالب آن را از دکمه‌های زیر تغییر دهید:',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: `🚀 ورود به ربات @${check.bot.username}`, url: `https://t.me/${check.bot.username}`, style: 'success' }],
              [{ text: `🧩 تغییر قالب ربات (${ALL_TEMPLATE_BUTTON_ITEMS.length} قالب + ۱۰۰۰ طرح)`, callback_data: `switch_tpl_page:${existingBot.id}:1`, style: 'primary' }],
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }],
            ],
          },
        });
        return;
      }
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '🛡 <i>پیام حاوی توکن برای امنیت پاک شد.</i>\n⚠️ این ربات قبلاً توسط کاربر دیگری در سیستم ثبت شده است. لطفاً توکن ربات دیگری را ارسال کنید.',
        parse_mode: 'HTML',
      });
      return;
    }
    masterWizardState.set(tgKey, {
      ...wiz,
      step: 'create_shop_name',
      pendingToken: normalizedToken,
      pendingBotInfo: check.bot,
    });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: [
        '🛡 <b>پیام حاوی توکن برای امنیت شما به‌صورت خودکار از تاریخچه چت پاک شد!</b>',
        `✅ <b>توکن ربات @${check.bot.username} تأیید و رمزنگاری امن (AES-256) آماده ثبت است.</b>`,
        '━━━━━━━━━━━━━━━━━━━━━━',
        '🛍 <b>مرحله ۲ از ۵ — انتخاب نام نمایشی و برند</b>',
        'لطفاً نام فروشگاه یا عنوان ربات خود را وارد کنید (مثال: پمپ‌نت وی‌پی‌ان یا سلف‌پمپ):',
      ].join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  if (wiz.step === 'create_shop_name') {
    if (text.length < 2 || text.length > 80) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: 'نام فروشگاه باید بین ۲ تا ۸۰ کاراکتر باشد. لطفاً دوباره وارد کنید:',
      });
      return;
    }
    masterWizardState.set(tgKey, {
      ...wiz,
      step: 'create_description',
      pendingShopName: text,
    });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: [
        '📝 <b>مرحله ۳ از ۵ — معرفی کوتاه و توضیحات ربات</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        'یک توضیح کوتاه و جذاب درباره خدمات این ربات بنویسید تا در بیو و خوشامدگویی نمایش داده شود:',
      ].join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  if (wiz.step === 'master_bp_search') {
    const { items: matches } = search1000Blueprints(text, 'all', 12, 0);
    if (matches.length === 0) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '❌ رباتی با این عبارت پیدا نشد. لطفاً واژه دیگری بنویسید (مثال: فروشگاه، هوش مصنوعی، پزشک، ارز، کتاب) یا /start بزنید:',
      });
      return;
    }
    masterWizardState.set(tgKey, { step: 'idle' });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: `🔍 <b>نتایج جستجو (${matches.length} ربات تخصصی):</b>\nروی یکی بزنید تا با توکن خودتان ساخته شود:`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...matches.map((b) => [
            { text: `${getBlueprintIcon(b.categoryId)} ${b.title} (${b.categoryTitle})`, callback_data: `mcreate_bp:${b.id}`, style: 'primary' as TgButtonStyle },
          ]),
          [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'mmenu:home', style: 'danger' }],
        ],
      },
    });
    return;
  }

  if (wiz.step === 'create_description') {
    masterWizardState.set(tgKey, {
      ...wiz,
      step: 'idle',
      pendingDescription: text,
    });
    if (wiz.pendingBotMode) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: [
          `✅ <b>قالب انتخابی:</b> ${resolveBotModePreset(wiz.pendingBotMode).label}`,
          '━━━━━━━━━━━━━━━━━━━━━━',
          '🌐 <b>مرحله ۵ از ۵ — انتخاب زبان ربات</b>',
          'زبان پیش‌فرض منوهای ربات را انتخاب کنید تا فوراً نصب و روشن شود:',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🇮🇷 فارسی (شیشه‌ای کامل)', callback_data: 'create_lang:fa', style: 'success' },
              { text: '🇬🇧 English', callback_data: 'create_lang:en', style: 'primary' },
            ],
          ],
        },
      });
      return;
    }
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: [
        `🧩 <b>مرحله ۴ از ۵ — انتخاب قالب تخصصی از میان ${ALL_TEMPLATE_BUTTON_ITEMS.length} ربات اصلی + ۱,۰۰۰ قالب جهان</b>`,
        '━━━━━━━━━━━━━━━━━━━━━━',
        'هر قالب فقط دکمه‌ها و امکانات مخصوص همان پروژه را فعال می‌کند تا ربات شما تمیز، حرفه‌ای و بدون دکمه‌های نامرتبط باشد:',
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: buildAllTemplatesInlineKeyboard('create_type', 1),
      },
    });
    return;
  }

  if (wiz.step === 'master_adm_public_url' && isSuperAdmin) {
    masterWizardState.set(tgKey, { step: 'idle' });
    if (text === 'حذف' || text.toLowerCase() === 'off' || text === '-') {
      setSetting('public_app_url', '');
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '✅ دامنه دستی سایت پاک شد.',
        reply_markup: getMasterKeyboard(isSuperAdmin),
      });
      return;
    }
    const clean = sanitizeWebsiteUrl(text);
    if (!clean || !clean.startsWith('https://')) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '❌ آدرس معتبر نیست. لطفاً یک لینک کامل با https:// ارسال کنید.',
        reply_markup: getMasterKeyboard(isSuperAdmin),
      });
      return;
    }
    setSetting('public_app_url', clean);
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: `✅ دامنه عمومی سایت با موفقیت روی <code>${clean}</code> تنظیم شد.`,
      parse_mode: 'HTML',
      reply_markup: getMasterKeyboard(isSuperAdmin),
    });
    return;
  }

  if ((wiz.step === 'master_adm_forced' || wiz.step === 'master_adm_forced_add') && isSuperAdmin) {
    masterWizardState.set(tgKey, { step: 'idle' });
    let nextVal = '';
    if (text === 'حذف' || text.toLowerCase() === 'off' || text === '-') {
      nextVal = '';
    } else if (wiz.step === 'master_adm_forced_add') {
      const merged = parseForcedChannels(`${masterForcedRaw}\n${text}`);
      nextVal = serializeForcedChannels(merged);
    } else {
      nextVal = serializeForcedChannels(parseForcedChannels(text));
    }
    setSetting('master_forced_channel', nextVal);
    const listCount = parseForcedChannels(nextVal).length;
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: nextVal
        ? `✅ لیست عضویت اجباری ربات مادر به‌روزرسانی شد (${listCount} کانال فعال):\n${parseForcedChannels(nextVal).map((e, i) => `${i + 1}. ${e.displayLabel}`).join('\n')}\n\nتوجه: ربات مادر باید در تمام این کانال‌ها ادمین باشد.`
        : '✅ عضویت اجباری بات مادر غیرفعال شد.',
      reply_markup: getMasterKeyboard(isSuperAdmin),
    });
    return;
  }

  if ((wiz.step as string) === 'master_adm_tg_api' && isSuperAdmin) {
    void telegramApi(masterToken, 'deleteMessage', { chat_id: chatId, message_id: msg.message_id });
    const parsedCreds = parseApiIdAndHash(text);
    if (!parsedCreds) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '❌ فرمت معتبر نیست! مثال:\n<code>12345678:0123456789abcdef0123456789abcdef</code>',
        parse_mode: 'HTML',
      });
      return;
    }
    saveGlobalSelfApiCredentials(parsedCreds.apiId, parsedCreds.apiHash);
    masterWizardState.set(tgKey, { step: 'idle' });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: '✅ <b>API_ID و API_HASH سراسری با موفقیت ذخیره و رمزنگاری شد!</b>\nاکنون همه کاربران ربات سلف می‌توانند بلافاصله شماره + کد تایید خود را وارد کرده و سلف دائمی روشن کنند.',
      parse_mode: 'HTML',
      reply_markup: getMasterKeyboard(isSuperAdmin),
    });
    return;
  }

  if (wiz.step === 'ai_chat') {
    const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
    const model = getSetting('ai_model', 'gemini-4-hydrogen');
    const aiRes = await runRealAiCompletion({
      provider,
      model,
      mode: 'assistant',
      prompt: text,
    });
    if (!aiRes.ok) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: `⚠️ ${aiRes.error}`,
      });
      return;
    }
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: (aiRes.text || '').slice(0, 4000),
    });
    return;
  }

  if (wiz.step === 'master_tpl_search') {
    masterWizardState.set(tgKey, { step: 'idle' });
    const q = text.toLowerCase();
    const matchedModes = ALL_TEMPLATE_BUTTON_ITEMS.filter(
      (item) => item.text.toLowerCase().includes(q) || item.mode.toLowerCase().includes(q)
    ).slice(0, 10);
    const matchedBps = getAll1000Blueprints()
      .filter((b) => `${b.title} ${b.categoryTitle} ${b.desc}`.toLowerCase().includes(q))
      .slice(0, 8);
    const searchPalette: TgButtonStyle[] = ['success', 'primary', 'danger'];
    const searchRows: TgInlineButton[][] = [];
    for (let i = 0; i < matchedModes.length; i += 2) {
      const pair = matchedModes.slice(i, i + 2);
      searchRows.push(pair.map((m) => ({ text: m.text, callback_data: `mcreate_mode:${m.mode}`, style: m.style })));
    }
    for (let i = 0; i < matchedBps.length; i += 2) {
      const pair = matchedBps.slice(i, i + 2);
      searchRows.push(
        pair.map((b, offset) => ({
          text: `${getBlueprintIcon(b.categoryId)} ${b.title}`,
          callback_data: `mcreate_bp:${b.id}`,
          style: searchPalette[(i + offset) % searchPalette.length],
        }))
      );
    }
    if (searchRows.length === 0) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: `❌ رباتی با کلیدواژه «<b>${text}</b>» یافت نشد. دوباره جستجو کنید یا از لیست ۱۰تایی انتخاب کنید:`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🔍 جستجوی مجدد', callback_data: 'mmenu:tpl_search', style: 'primary' },
              { text: '📚 کاتالوگ ۱,۰۰۰ ربات', callback_data: 'mmenu:bp_all:1', style: 'success' },
            ],
            [{ text: '🏠 خانه', callback_data: 'mmenu:home', style: 'danger' }],
          ],
        },
      });
      return;
    }
    searchRows.push([
      { text: '🔍 جستجوی مجدد', callback_data: 'mmenu:tpl_search', style: 'primary' },
      { text: '🏠 خانه', callback_data: 'mmenu:home', style: 'danger' },
    ]);
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: `🔍 <b>نتایج جستجو برای «${text}» (${matchedModes.length + matchedBps.length} مورد):</b>\nروی هر ربات بزنید تا بلافاصله ساخته شود:`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: searchRows },
    });
    return;
  }

  if (wiz.step === 'master_reply_msg' && wiz.anonTargetTgId && isSuperAdmin) {
    const targetRef = wiz.anonTargetTgId;
    masterWizardState.set(tgKey, { step: 'idle' });
    const targetRow = db
      .prepare(`SELECT telegram_id, full_name FROM users WHERE id = ? OR telegram_id = ? LIMIT 1`)
      .get(targetRef, targetRef) as { telegram_id: string; full_name: string } | undefined;
    const destTgId = targetRow?.telegram_id || (/^\d{5,15}$/.test(targetRef) ? targetRef : '');
    if (!destTgId) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '❌ شناسه تلگرام کاربر یافت نشد.',
        reply_markup: getMasterGlassKeyboard(isSuperAdmin),
      });
      return;
    }
    const sendRes = await telegramApi(masterToken, 'sendMessage', {
      chat_id: destTgId,
      text: `📩 <b>پاسخ پشتیبانی مجموعه پمپ نت (@NovaTunneli):</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${text}`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '💬 ارسال پیام مجدد به پشتیبانی', callback_data: 'mmenu:support', style: 'primary' }],
          [{ text: '🆔 ارتباط مستقیم با @NovaTunneli', url: 'https://t.me/NovaTunneli', style: 'success' }],
        ],
      },
    });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: sendRes.ok
        ? `✅ پاسخ شما با موفقیت برای <b>${targetRow?.full_name || destTgId}</b> ارسال شد!`
        : `⚠️ خطا در ارسال به کاربر: ${sendRes.description || 'کاربر ربات را مسدود کرده است.'}`,
      parse_mode: 'HTML',
      reply_markup: getMasterGlassKeyboard(isSuperAdmin),
    });
    return;
  }

  if (wiz.step === 'support_message') {
    masterWizardState.set(tgKey, { step: 'idle' });
    await logAndNotifyMasterAdmin({
      eventType: 'support_request',
      severity: 'info',
      userId: user.id,
      title: 'پیام پشتیبانی جدید از تلگرام',
      message: `از ${user.full_name} (${tgKey}): ${text}`,
      telegramText: `🎧 <b>پیام پشتیبانی جدید</b>\n👤 ${user.full_name} (${tgKey})\n🆔 @${msg.from.username || 'ندارد'}\n\n${text}`,
    });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: '✅ پیام شما به پشتیبانی ارسال شد و مدیر می‌تواند مستقیم پاسخ دهد.\n🆔 پشتیبانی مستقیم: <b>@NovaTunneli</b>',
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '💬 ارتباط مستقیم با @NovaTunneli', url: 'https://t.me/NovaTunneli', style: 'success' }],
          [{ text: '🏠 خانه', callback_data: 'mmenu:home' }],
        ],
      },
    });
    return;
  }

  if (wiz.step === 'master_anon_target') {
    if (!/^\d{5,15}$/.test(text)) {
      await telegramApi(masterToken, 'sendMessage', {
        chat_id: chatId,
        text: '❌ شناسه عددی معتبر نیست (مثال: 123456789). لطفاً دوباره وارد کنید یا /start بزنید:',
      });
      return;
    }
    masterWizardState.set(tgKey, { step: 'master_anon_msg', anonTargetTgId: text });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: '💌 اکنون متن پیام ناشناس خود را بنویسید:',
    });
    return;
  }

  if (wiz.step === 'master_anon_msg' && wiz.anonTargetTgId) {
    const targetId = wiz.anonTargetTgId;
    masterWizardState.set(tgKey, { step: 'idle' });
    const sendRes = await telegramApi(masterToken, 'sendMessage', {
      chat_id: targetId,
      text: `💌 شما یک پیام ناشناس جدید دریافت کردید:\n\n«${text}»`,
      reply_markup: {
        inline_keyboard: [[{ text: '↩️ ارسال پاسخ ناشناس', callback_data: `manon_reply:${tgKey}` }]],
      },
    });
    await telegramApi(masterToken, 'sendMessage', {
      chat_id: chatId,
      text: sendRes.ok
        ? '✅ پیام ناشناس شما با موفقیت به گیرنده ارسال شد!'
        : '⚠️ گیرنده هنوز این ربات را استارت نکرده است یا پیام مسدود است.',
      reply_markup: getMasterGlassKeyboard(isSuperAdmin),
    });
    return;
  }

  if (isGroupChat) {
    return;
  }

  await telegramApi(masterToken, 'sendMessage', {
    chat_id: chatId,
    text: '👇 لطفاً از دکمه‌های تمام‌شیشه‌ای زیر استفاده کنید:',
    reply_markup: getMasterGlassKeyboard(isSuperAdmin),
  });
}

// ==========================================
// CHILD BOT RUNNER (FULL CORE FEATURES)
// ==========================================

interface ChildBotRow {
  id: string;
  owner_user_id: string;
  telegram_bot_id: string;
  bot_username: string;
  bot_name: string;
  shop_name: string;
  description: string;
  language: string;
  token_encrypted: string;
  status: string;
  admin_telegram_ids_json: string;
  settings_json: string;
}

export function resolveEffectiveBotFlags(settings: Record<string, unknown> = {}) {
  const botMode = String(settings.bot_mode || 'all_in_one') as BotModeId;
  const publicCreation = getSetting('public_bot_creation_enabled', 'true') === 'true';
  const siteButtonOnly = botMode === 'site_button_only' || settings.site_button_only === true;

  if (siteButtonOnly) {
    return {
      botMode,
      siteButtonOnly: true,
      vpnOn: false,
      isVpnMode: false,
      testOn: false,
      proxyOn: false,
      gamesOn: false,
      anonOn: false,
      aiOn: false,
      qrOn: false,
      allowBuilderPromo: false,
    };
  }

  if (botMode === 'vpn_shop') {
    const vpnOn = settings.vpn_enabled !== false;
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn,
      isVpnMode: vpnOn,
      testOn: vpnOn && settings.test_account_enabled !== false,
      proxyOn: false,
      gamesOn: false,
      anonOn: false,
      aiOn: false,
      qrOn: false,
      allowBuilderPromo: false,
    };
  }
  if (botMode === 'proxy_bot' || botMode === 'vip_proxy_hub') {
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn: false,
      isVpnMode: false,
      testOn: false,
      proxyOn: settings.proxy_enabled !== false,
      gamesOn: false,
      anonOn: false,
      aiOn: false,
      qrOn: false,
      allowBuilderPromo: false,
    };
  }
  if (botMode === 'digital_store' || botMode === 'vip_subscription') {
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn: settings.vpn_enabled !== false,
      isVpnMode: false,
      testOn: false,
      proxyOn: false,
      gamesOn: false,
      anonOn: false,
      aiOn: false,
      qrOn: false,
      allowBuilderPromo: false,
    };
  }
  if (botMode === 'anti_filter_uploader') {
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn: false,
      isVpnMode: false,
      testOn: false,
      proxyOn: settings.proxy_enabled !== false,
      gamesOn: false,
      anonOn: false,
      aiOn: false,
      qrOn: typeof settings.qr_enabled === 'boolean' ? settings.qr_enabled : true,
      allowBuilderPromo: false,
    };
  }
  if (
    botMode === 'file_uploader' ||
    botMode === 'link_shortener' ||
    botMode === 'restaurant_menu' ||
    botMode === 'sticker_tool' ||
    botMode === 'ecommerce_cart_bot' ||
    botMode === 'pdf_ebook_library'
  ) {
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn: false,
      isVpnMode: false,
      testOn: false,
      proxyOn: false,
      gamesOn: false,
      anonOn: false,
      aiOn: false,
      qrOn: typeof settings.qr_enabled === 'boolean' ? settings.qr_enabled : true,
      allowBuilderPromo: false,
    };
  }
  if (botMode === 'game_center' || botMode === 'giveaway_club' || botMode === 'quiz_academy') {
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn: false,
      isVpnMode: false,
      testOn: false,
      proxyOn: false,
      gamesOn: settings.games_enabled !== false,
      anonOn: false,
      aiOn: false,
      qrOn: false,
      allowBuilderPromo: false,
    };
  }
  if (botMode === 'anon_messenger' || botMode === 'anonymous_confession_wall' || botMode === 'secret_whisper_bot') {
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn: false,
      isVpnMode: false,
      testOn: false,
      proxyOn: false,
      gamesOn: false,
      anonOn: settings.anon_chat_enabled !== false,
      aiOn: false,
      qrOn: false,
      allowBuilderPromo: false,
    };
  }
  if (botMode === 'downloader_ai' || botMode === 'edu_course_channel' || botMode === 'blueprint_specialist') {
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn: false,
      isVpnMode: false,
      testOn: false,
      proxyOn: false,
      gamesOn: false,
      anonOn: false,
      aiOn: settings.ai_chat_enabled !== false,
      qrOn: typeof settings.qr_enabled === 'boolean' ? settings.qr_enabled : true,
      allowBuilderPromo: false,
    };
  }
  if (
    botMode === 'channel_post_studio' ||
    botMode === 'ai_image_prompt' ||
    botMode === 'ocr_text_extractor' ||
    botMode === 'voice_transcriber' ||
    botMode === 'ai_translator' ||
    botMode === 'ai_writer' ||
    botMode === 'ai_coder' ||
    botMode === 'ai_summarizer' ||
    botMode === 'fitness_coach' ||
    botMode === 'podcast_episode_hub'
  ) {
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn: false,
      isVpnMode: false,
      testOn: false,
      proxyOn: false,
      gamesOn: false,
      anonOn: false,
      aiOn: settings.ai_chat_enabled !== false,
      qrOn: false,
      allowBuilderPromo: false,
    };
  }
  if (botMode === 'telegram_self_bot' || botMode === 'url_downloader_pro') {
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn: false,
      isVpnMode: false,
      testOn: false,
      proxyOn: false,
      gamesOn: false,
      anonOn: false,
      aiOn: settings.ai_chat_enabled !== false,
      qrOn: typeof settings.qr_enabled === 'boolean' ? settings.qr_enabled : true,
      allowBuilderPromo: false,
    };
  }
  if (botMode === 'invoice_receipt' || botMode === 'password_2fa_gen' || botMode === 'event_rsvp_ticket') {
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn: false,
      isVpnMode: false,
      testOn: false,
      proxyOn: false,
      gamesOn: false,
      anonOn: false,
      aiOn: false,
      qrOn: typeof settings.qr_enabled === 'boolean' ? settings.qr_enabled : true,
      allowBuilderPromo: false,
    };
  }
  if (
    botMode === 'support_ticketing' ||
    botMode === 'channel_manager' ||
    botMode === 'group_guard' ||
    botMode === 'auto_responder' ||
    botMode === 'form_survey' ||
    botMode === 'referral_contest' ||
    botMode === 'crypto_rates' ||
    botMode === 'music_audio' ||
    botMode === 'movie_series' ||
    botMode === 'reminder_todo' ||
    botMode === 'note_vault' ||
    botMode === 'poll_voting' ||
    botMode === 'booking_clinic' ||
    botMode === 'realestate_hub' ||
    botMode === 'exchange_gold' ||
    botMode === 'weather_forecast' ||
    botMode === 'prayer_calendar' ||
    botMode === 'horoscope_fal' ||
    botMode === 'news_rss' ||
    botMode === 'crm_leads' ||
    botMode === 'unit_converter_calc' ||
    botMode === 'habit_streak_tracker' ||
    botMode === 'flashcard_leitner' ||
    botMode === 'escrow_mediator' ||
    botMode === 'vip_channel_gatekeeper' ||
    botMode === 'rss_auto_publisher' ||
    botMode === 'channel_forward_router' ||
    botMode === 'group_welcome_captcha' ||
    botMode === 'scheduled_giveaway_host' ||
    botMode === 'uptime_site_monitor' ||
    botMode === 'tournament_bracket_bot' ||
    botMode === 'crypto_airdrop_wallet' ||
    botMode === 'study_pomodoro_focus' ||
    botMode === 'regex_json_devtool' ||
    botMode === 'daily_expense_ledger' ||
    botMode === 'cloudflare_worker_ops'
  ) {
    return {
      botMode,
      siteButtonOnly: false,
      vpnOn: false,
      isVpnMode: false,
      testOn: false,
      proxyOn: false,
      gamesOn: false,
      anonOn: false,
      aiOn: false,
      qrOn: false,
      allowBuilderPromo: false,
    };
  }

  const vpnOn = settings.vpn_enabled !== false;
  return {
    botMode,
    siteButtonOnly: false,
    vpnOn,
    isVpnMode: vpnOn,
    testOn: vpnOn && settings.test_account_enabled !== false,
    proxyOn: settings.proxy_enabled !== false,
    gamesOn: settings.games_enabled !== false,
    anonOn: settings.anon_chat_enabled !== false,
    aiOn: settings.ai_chat_enabled !== false,
    qrOn: typeof settings.qr_enabled === 'boolean' ? settings.qr_enabled : true,
    allowBuilderPromo: Boolean(settings.allow_builder_promo) && publicCreation,
  };
}

function formatFaExpiry(iso?: string | null): string {
  if (!iso) return 'نامشخص';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'نامشخص';
  const daysLeft = Math.max(0, Math.ceil((ms - Date.now()) / 86400000));
  const dateStr = new Date(ms).toLocaleDateString('fa-IR');
  return daysLeft > 0 ? `${dateStr} (${daysLeft} روز مانده)` : `${dateStr} (منقضی)`;
}

function getChildMainKeyboard(isAdmin: boolean, settings: Record<string, unknown> = {}) {
  return getChildGlassMainKeyboard('', isAdmin, settings, '');
}

function getChildReplyHomeKeyboard(isAdmin: boolean, settings: Record<string, unknown> = {}) {
  const rows: TgReplyButton[][] = [];
  const { botMode, siteButtonOnly, vpnOn, isVpnMode, testOn, gamesOn, anonOn, aiOn, proxyOn, qrOn, allowBuilderPromo } =
    resolveEffectiveBotFlags(settings);
  const customSiteUrl = botMode === 'vpn_shop' ? '' : sanitizeWebsiteUrl(settings.website_url);

  if (siteButtonOnly) {
    rows.push([{ text: '🌐 ورود فوری به سایت (باز برای همه)', style: 'success' }]);
    if (isAdmin) {
      rows.push([{ text: '👨‍🔧 پنل مدیریت ربات', style: 'danger' }]);
    }
    return { keyboard: rows, resize_keyboard: true };
  }

  rows.push([{ text: '🌐 ورود فوری به سایت (باز برای همه)', style: 'success' }]);
  if (customSiteUrl) {
    rows.push([{ text: '🌐 سایت اختصاصی ما', style: 'primary' }]);
  }

  if (vpnOn) {
    rows.push([{ text: botMode === 'digital_store' ? '🛍 محصولات و فروشگاه' : '🛍 خرید اشتراک', style: 'success' }]);
    const serviceRow: TgReplyButton[] = [];
    if (testOn && isVpnMode) {
      serviceRow.push({ text: '🔑 سرویس تست', style: 'primary' });
    }
    serviceRow.push({ text: '🛒 سرویس‌های من', style: 'primary' });
    rows.push(serviceRow);
  }

  if (botMode === 'channel_post_studio') {
    rows.push([{ text: '👑 مرکز فرماندهی و نشر شیشه‌ای', style: 'success' }]);
    rows.push([
      { text: '➕ افزودن دکمه شیشه‌ای رنگی', style: 'primary' },
      { text: '👁 پیش‌نمایش و ارسال نهایی', style: 'danger' },
    ]);
    rows.push([
      { text: '📥 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃 𝐂𝐄𝐍𝐓𝐄𝐑 | مرکز دانلود اپ ویندوزی پمپ‌نت', style: 'success' },
    ]);
    rows.push([
      { text: '🗂 پست‌های ذخیره‌شده', style: 'primary' },
      { text: '👑 قالب ۸ دکمه رنگی پمپ‌نت', style: 'success' },
    ]);
  } else if (botMode === 'telegram_self_bot') {
    if (isAdmin) {
      rows.push([
        { text: '📱 اتصال سلف دائمی (شماره + کد)', style: 'success' },
        { text: '⚡ پنل سلف و دستورات', style: 'danger' },
      ]);
      rows.push([
        { text: '🕰 ساعت زنده و فونت اسم', style: 'primary' },
        { text: '🛡 اتصال Business API (واقعی)', style: 'primary' },
      ]);
      rows.push([{ text: '📜 دریافت اسکریپت سلف پایتون', style: 'success' }]);
    } else {
      rows.push([
        { text: '⚡ پنل سلف و دستورات', style: 'danger' },
        { text: '🕰 ساعت زنده و فونت اسم', style: 'success' },
      ]);
    }
  } else if (botMode === 'ai_image_prompt') {
    rows.push([
      { text: '🎨 ساخت پرامپت عکس AI', style: 'success' },
      { text: '✨ پرامپت‌های آماده پرطرفدار', style: 'primary' },
    ]);
  } else if (botMode === 'invoice_receipt') {
    rows.push([
      { text: '🧾 صدور فاکتور رسمی جدید', style: 'success' },
      { text: '📂 فاکتورهای ثبت‌شده', style: 'primary' },
    ]);
  } else if (botMode === 'crm_leads') {
    rows.push([
      { text: '➕ ثبت مشتری جدید CRM', style: 'success' },
      { text: '💼 لیست مشتریان و سرنخ‌ها', style: 'primary' },
    ]);
  } else if (botMode === 'url_downloader_pro') {
    rows.push([
      { text: '⬇️ بررسی و دانلود لینک', style: 'success' },
      { text: '📚 تاریخچه لینک‌های من', style: 'primary' },
    ]);
  } else if (botMode === 'ocr_text_extractor') {
    rows.push([{ text: '👁 استخراج متن از عکس (OCR)', style: 'success' }]);
  } else if (botMode === 'voice_transcriber') {
    rows.push([{ text: '🎙 تبدیل ویس به متن AI', style: 'danger' }]);
  } else if (botMode === 'password_2fa_gen') {
    rows.push([
      { text: '🔐 تولید رمز عبور قدرتمند', style: 'success' },
      { text: '🔢 استخراج کد ۶ رقمی 2FA', style: 'primary' },
    ]);
  } else if (botMode === 'unit_converter_calc') {
    rows.push([
      { text: '📐 تبدیل واحدها', style: 'success' },
      { text: '🧮 ماشین‌حساب هوشمند', style: 'primary' },
    ]);
  } else if (botMode === 'habit_streak_tracker') {
    rows.push([
      { text: '➕ افزودن عادت روزانه', style: 'success' },
      { text: '🔥 چک‌این و استریک امروز', style: 'danger' },
    ]);
  } else if (botMode === 'flashcard_leitner') {
    rows.push([
      { text: '➕ افزودن فلش‌کارت', style: 'success' },
      { text: '🧠 مرور کارت‌های امروز', style: 'primary' },
    ]);
  } else if (botMode === 'secret_whisper_bot') {
    rows.push([
      { text: '🤫 ساخت نجوای محرمانه جدید', style: 'danger' },
      { text: '📬 نجواهای ارسالی من', style: 'primary' },
    ]);
  } else if (botMode === 'escrow_mediator') {
    rows.push([
      { text: '🤝 ثبت معامله امن جدید', style: 'success' },
      { text: '🔍 پیگیری کد معامله', style: 'primary' },
    ]);
  } else if (botMode === 'event_rsvp_ticket') {
    rows.push([
      { text: '🎟 دریافت بلیط رویداد با QR', style: 'success' },
      { text: '🎫 بلیط‌های من', style: 'primary' },
    ]);
    if (isAdmin) rows.push([{ text: '➕ ساخت رویداد جدید', style: 'primary' }]);
  } else if (botMode === 'file_uploader') {
    rows.push([{ text: '📂 آرشیو فایل‌ها', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '📤 آپلود فایل با لینک', style: 'primary' }]);
  } else if (botMode === 'channel_manager') {
    if (isAdmin) {
      rows.push([{ text: '👑 مرکز نشر شیشه‌ای و مدیریت کانال', style: 'success' }]);
      rows.push([
        { text: '➕ افزودن دکمه شیشه‌ای رنگی', style: 'primary' },
        { text: '📣 ارسال پست سریع به کانال', style: 'success' },
      ]);
    }
    rows.push([{ text: '📊 وضعیت ربات', style: 'primary' }]);
  } else if (botMode === 'group_guard') {
    rows.push([{ text: '🛡 قوانین و ضدلینک گروه', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '⚙️ تنظیم قوانین گروه', style: 'primary' }]);
  } else if (botMode === 'auto_responder') {
    rows.push([{ text: '💬 راهنمای پاسخ خودکار', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '➕ مدیریت پاسخ خودکار', style: 'primary' }]);
  } else if (botMode === 'ai_translator') {
    rows.push([
      { text: '🌍 مترجم انگلیسی', style: 'success' },
      { text: '🌍 مترجم عربی / ترکی', style: 'primary' },
    ]);
    rows.push([
      { text: '✍️ ویرایش و بازنویسی متن', style: 'primary' },
      { text: '🧠 ترجمه آزاد', style: 'success' },
    ]);
  } else if (botMode === 'form_survey') {
    rows.push([{ text: '📋 ثبت فرم / ارسال سفارش', style: 'success' }]);
  } else if (botMode === 'referral_contest') {
    rows.push([
      { text: '👥 زیرمجموعه‌گیری', style: 'success' },
      { text: '🏆 جدول برترین دعوت‌کنندگان', style: 'primary' },
    ]);
  } else if (botMode === 'crypto_rates') {
    rows.push([{ text: '💱 نرخ لحظه‌ای ارز و کریپتو', style: 'success' }]);
  } else if (botMode === 'music_audio') {
    rows.push([{ text: '🎵 آرشیو موزیک و پادکست', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '➕ افزودن موزیک جدید', style: 'primary' }]);
  } else if (botMode === 'movie_series') {
    rows.push([{ text: '🎬 آرشیو فیلم و سریال', style: 'danger' }]);
    if (isAdmin) rows.push([{ text: '➕ افزودن فیلم / ویدیو', style: 'primary' }]);
  } else if (botMode === 'link_shortener') {
    rows.push([
      { text: '🔗 کوتاه‌کردن لینک جدید', style: 'success' },
      { text: '📊 لینک‌های کوتاه‌شده من', style: 'primary' },
    ]);
  } else if (botMode === 'reminder_todo') {
    rows.push([
      { text: '⏰ افزودن کار و یادآور', style: 'success' },
      { text: '📋 چک‌لیست کارهای من', style: 'primary' },
    ]);
  } else if (botMode === 'note_vault') {
    rows.push([
      { text: '📒 ثبت یادداشت جدید', style: 'success' },
      { text: '🗂 مشاهده یادداشت‌های من', style: 'primary' },
    ]);
  } else if (botMode === 'poll_voting') {
    rows.push([{ text: '📊 نظرسنجی‌های فعال', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '➕ ساخت نظرسنجی شیشه‌ای', style: 'primary' }]);
  } else if (botMode === 'quiz_academy') {
    rows.push([
      { text: '🎓 شروع آزمون آنلاین', style: 'success' },
      { text: '🏆 رتبه‌بندی آزمون', style: 'primary' },
    ]);
  } else if (botMode === 'ai_writer') {
    rows.push([
      { text: '✍️ کپشن و پست اینستاگرام AI', style: 'success' },
      { text: '📝 مقاله و متن تبلیغاتی AI', style: 'primary' },
    ]);
  } else if (botMode === 'ai_coder') {
    rows.push([
      { text: '💻 تولید کد و دیباگ AI', style: 'success' },
      { text: '⚡ بهینه‌سازی و توضیح کد', style: 'primary' },
    ]);
  } else if (botMode === 'ai_summarizer') {
    rows.push([
      { text: '📑 خلاصه‌سازی فوری متن AI', style: 'success' },
      { text: '💡 استخراج نکات کلیدی AI', style: 'primary' },
    ]);
  } else if (botMode === 'fitness_coach') {
    rows.push([
      { text: '🏋️ برنامه تمرین و تغذیه AI', style: 'success' },
      { text: '⚖️ محاسبه‌گر BMI و کالری', style: 'primary' },
    ]);
  } else if (botMode === 'restaurant_menu') {
    rows.push([
      { text: '🍕 مشاهده منوی دیجیتال', style: 'success' },
      { text: '🛒 ثبت سفارش میز / پیک', style: 'primary' },
    ]);
    if (isAdmin) rows.push([{ text: '➕ افزودن آیتم به منو', style: 'primary' }]);
  } else if (botMode === 'booking_clinic') {
    rows.push([
      { text: '📅 رزرو نوبت آنلاین', style: 'success' },
      { text: '📋 نوبت‌های رزروشده من', style: 'primary' },
    ]);
  } else if (botMode === 'realestate_hub') {
    rows.push([
      { text: '🏠 مشاهده آگهی‌های ملک', style: 'success' },
      { text: '🔍 ثبت درخواست / آگهی', style: 'primary' },
    ]);
  } else if (botMode === 'exchange_gold') {
    rows.push([
      { text: '🪙 نرخ لحظه‌ای ارز و کریپتو', style: 'success' },
      { text: '🧮 ماشین‌حساب تبدیل ارز', style: 'primary' },
    ]);
  } else if (botMode === 'weather_forecast') {
    rows.push([
      { text: '🌤 استعلام زنده آب‌وهوا', style: 'success' },
      { text: '🌍 آب‌وهوای تهران', style: 'primary' },
    ]);
  } else if (botMode === 'prayer_calendar') {
    rows.push([
      { text: '🕌 اوقات شرعی زنده شهرها', style: 'success' },
      { text: '📅 تاریخ امروز (شمسی/قمری)', style: 'primary' },
    ]);
  } else if (botMode === 'horoscope_fal') {
    rows.push([
      { text: '🔮 گرفتن فال حافظ با تفسیر', style: 'success' },
      { text: '✨ فال شانس امروز', style: 'primary' },
    ]);
  } else if (botMode === 'sticker_tool') {
    rows.push([{ text: '✨ زیباسازی متن و فونت شیک', style: 'success' }]);
  } else if (botMode === 'news_rss') {
    rows.push([{ text: '📰 آخرین اخبار و اطلاعیه‌ها', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '➕ انتشار خبر جدید', style: 'primary' }]);
  } else if (botMode === 'edu_course_channel') {
    rows.push([{ text: '🎓 فهرست مطالب و دروس آموزشی', style: 'success' }]);
    if (isAdmin) {
      rows.push([
        { text: '📚 مرکز آموزشی و نشر شیشه‌ای (رنگی)', style: 'primary' },
        { text: '➕ ساخت درس با دکمه ورود به کانال', style: 'success' },
      ]);
    }
  } else if (botMode === 'cloudflare_worker_ops') {
    rows.push([
      { text: '☁️ وضعیت ورکر کلودفلر و دامنه', style: 'success' },
      { text: '🌐 ورود فوری به سایت (باز برای همه)', style: 'primary' },
    ]);
  } else if (botMode === 'blueprint_specialist') {
    rows.push([
      { text: '🧩 اجرای ربات تخصصی انتخاب‌شده', style: 'success' },
      { text: '📚 فهرست ابزارهای این ربات', style: 'primary' },
    ]);
  } else if (botMode === 'vip_channel_gatekeeper') {
    rows.push([
      { text: '🔐 عضویت و لینک کانال VIP', style: 'success' },
      { text: '🎫 وضعیت اشتراک VIP من', style: 'primary' },
    ]);
  } else if (botMode === 'rss_auto_publisher') {
    rows.push([
      { text: '📡 دریافت آخرین خوراک RSS زنده', style: 'success' },
      { text: '➕ ثبت فید RSS جدید', style: 'primary' },
    ]);
  } else if (botMode === 'channel_forward_router') {
    rows.push([{ text: '🔁 مدیریت مسیر فوروارد کانال‌ها', style: 'success' }]);
  } else if (botMode === 'group_welcome_captcha') {
    rows.push([{ text: '🛡 وضعیت کپچای ضداسپم گروه', style: 'success' }]);
  } else if (botMode === 'scheduled_giveaway_host') {
    rows.push([
      { text: '🎉 شرکت در قرعه‌کشی فعال', style: 'success' },
      { text: '➕ ایجاد قرعه‌کشی جدید', style: 'primary' },
    ]);
  } else if (botMode === 'uptime_site_monitor') {
    rows.push([
      { text: '📡 بررسی زنده آنلاین‌بودن سایت', style: 'success' },
      { text: '📋 سایت‌های تحت نظر من', style: 'primary' },
    ]);
  } else if (botMode === 'ecommerce_cart_bot') {
    rows.push([
      { text: '🛒 سبد خرید و ثبت سفارش', style: 'success' },
      { text: '📦 پیگیری سفارش‌ها', style: 'primary' },
    ]);
  } else if (botMode === 'tournament_bracket_bot') {
    rows.push([
      { text: '🏆 جدول و ثبت‌نام تورنمنت', style: 'success' },
      { text: '🎮 ثبت نتیجه مسابقه', style: 'primary' },
    ]);
  } else if (botMode === 'anonymous_confession_wall') {
    rows.push([
      { text: '🤫 ارسال اعتراف / دل‌نوشته ناشناس', style: 'danger' },
      { text: '📜 مشاهده دیوار ناشناس', style: 'primary' },
    ]);
  } else if (botMode === 'crypto_airdrop_wallet') {
    rows.push([
      { text: '🪂 کیف پول و امتیاز ایردراپ', style: 'success' },
      { text: '🔗 ثبت آدرس کیف پول TON/EVM', style: 'primary' },
    ]);
  } else if (botMode === 'podcast_episode_hub') {
    rows.push([
      { text: '🎧 آرشیو اپیزودهای پادکست', style: 'success' },
      { text: '➕ افزودن اپیزود جدید', style: 'primary' },
    ]);
  } else if (botMode === 'pdf_ebook_library') {
    rows.push([
      { text: '📚 کتابخانه PDF و جزوه‌ها', style: 'success' },
      { text: '➕ افزودن کتاب PDF جدید', style: 'primary' },
    ]);
  } else if (botMode === 'study_pomodoro_focus') {
    rows.push([
      { text: '⏱ ثبت پومودورو (۲۵ دقیقه تمرکز)', style: 'success' },
      { text: '📊 آمار مطالعه من', style: 'primary' },
    ]);
  } else if (botMode === 'regex_json_devtool') {
    rows.push([
      { text: '🛠 فرمت JSON / Base64 / UUID', style: 'success' },
      { text: '🔎 تست عبارت منظم (Regex)', style: 'primary' },
    ]);
  } else if (botMode === 'daily_expense_ledger') {
    rows.push([
      { text: '💸 ثبت هزینه یا درآمد امروز', style: 'success' },
      { text: '📊 تراز مالی من', style: 'primary' },
    ]);
  }

  const toolsRow: TgReplyButton[] = [];
  if (proxyOn) {
    toolsRow.push({ text: '⚡ پروکسی‌های پرسرعت تلگرام', style: 'success' });
    toolsRow.push({ text: '🔄 دریافت پروکسی زنده', style: 'primary' });
  }
  if (qrOn) {
    toolsRow.push({ text: '📲 ساخت QR کد', style: 'primary' });
  }
  if (toolsRow.length > 0) {
    rows.push(toolsRow);
  }

  if (vpnOn || (gamesOn && botMode !== 'quiz_academy')) {
    const accountRow: TgReplyButton[] = [{ text: '👤 مشخصات کاربری', style: 'primary' }];
    if (vpnOn || botMode === 'giveaway_club' || botMode === 'all_in_one') {
      accountRow.push({ text: '👥 زیرمجموعه‌گیری', style: 'success' });
    }
    rows.push(accountRow);
  }

  const featureRow: TgReplyButton[] = [];
  if (gamesOn && botMode !== 'quiz_academy') {
    featureRow.push({ text: '🎮 بازی و سرگرمی', style: 'success' });
  }
  if (anonOn && botMode !== 'secret_whisper_bot') {
    featureRow.push({ text: '💌 پیام ناشناس', style: 'primary' });
  }
  if (featureRow.length > 0) {
    rows.push(featureRow);
  }

  const extraRow: TgReplyButton[] = [];
  if (isVpnMode) {
    extraRow.push({ text: '📚 آموزش اتصال', style: 'primary' });
  }
  if (vpnOn) {
    extraRow.push({ text: '🌟 پنل نمایندگی', style: 'success' });
  }
  if (
    aiOn &&
    botMode !== 'ai_translator' &&
    botMode !== 'ai_writer' &&
    botMode !== 'ai_coder' &&
    botMode !== 'ai_summarizer' &&
    botMode !== 'fitness_coach' &&
    botMode !== 'ai_image_prompt' &&
    botMode !== 'ocr_text_extractor' &&
    botMode !== 'voice_transcriber'
  ) {
    extraRow.push({ text: '🧠 هوش مصنوعی', style: 'primary' });
  }
  if (extraRow.length > 0) {
    rows.push(extraRow.slice(0, 3));
  }

  if (isVpnMode) {
    rows.push([
      { text: '📜 قوانین سرویس', style: 'primary' },
      { text: '☎️ پشتیبانی', style: 'danger' },
    ]);
  } else {
    rows.push([{ text: '☎️ پشتیبانی', style: 'danger' }]);
  }

  if (allowBuilderPromo) {
    rows.push([{ text: '🚀 سایت ربات‌ساز رایگان', style: 'success' }]);
  }

  if (isAdmin) {
    const adminRow: TgReplyButton[] = [];
    if (vpnOn && botMode !== 'vpn_shop') {
      adminRow.push({ text: '🖥 افزودن پنل در سایت', style: 'primary' });
    }
    adminRow.push({ text: '👨‍🔧 پنل مدیریت ربات', style: 'danger' });
    rows.push(adminRow);
  }
  return { keyboard: rows, resize_keyboard: true };
}

function getChildGlassMainKeyboard(
  botId: string,
  isAdmin: boolean,
  settings: Record<string, unknown> = {},
  tgId?: string
) {
  const rows: TgInlineButton[][] = [];
  const { botMode, siteButtonOnly, vpnOn, isVpnMode, testOn, gamesOn, anonOn, aiOn, proxyOn, qrOn, allowBuilderPromo } =
    resolveEffectiveBotFlags(settings);
  const customSiteUrl = botMode === 'vpn_shop' ? '' : sanitizeWebsiteUrl(settings.website_url);
  const publicSiteOpenUrl = customSiteUrl || getPublicSiteUrl();
  const miniAppUrl = buildSiteUrl(tgId ? { miniapp: botId, tg: tgId } : { miniapp: botId });
  const masterMiniAppUrl = buildSiteUrl({ miniapp: 'master' });
  const siteBuilderUrl = buildAuthedSiteUrl(tgId, { page: 'builder' });
  const sitePanelsUrl = buildAuthedSiteUrl(tgId, { page: 'bots', botId, tab: 'panels' });

  if (siteButtonOnly || botMode === 'cloudflare_worker_ops') {
    rows.push([{ text: '🌐 ورود فوری به سایت (باز برای همه)', url: publicSiteOpenUrl, style: 'success' }]);
    if (customSiteUrl && customSiteUrl !== publicSiteOpenUrl) {
      rows.push([{ text: '🌐 ورود به سایت اختصاصی ما', url: customSiteUrl, style: 'primary' }]);
    }
    if (siteButtonOnly) {
      if (isAdmin) {
        rows.push([{ text: '👨‍🔧 پنل مدیریت داخل ربات', callback_data: 'adm_hub:main', style: 'danger' }]);
      }
      return { inline_keyboard: rows };
    }
  }

  if (vpnOn) {
    rows.push([
      { text: 'خرید اشتراک 🔒', callback_data: 'cmenu:buy', style: 'success' },
      { text: 'تمدید سرویس ♻️', callback_data: 'cmenu:renew_menu', style: 'success' },
    ]);
    rows.push([
      { text: 'اکانت تست 🔑', callback_data: 'cmenu:test', style: 'success' },
      { text: 'گردونه شانس 🎲', callback_data: 'cmenu:spin', style: 'success' },
    ]);
    rows.push([
      { text: 'سرویس های من 🛍', callback_data: 'cmenu:services', style: 'primary' },
      { text: 'کیف پول + شارژ 🏦', callback_data: 'cmenu:wallet', style: 'success' },
    ]);
    rows.push([
      { text: 'زیر مجموعه گیری 👥', callback_data: 'cmenu:referral', style: 'success' },
      { text: 'تعرفه اشتراک ها 🎛', callback_data: 'cmenu:tariffs', style: 'primary' },
    ]);
    rows.push([
      { text: 'پشتیبانی ☎️', callback_data: 'cmenu:support', style: 'primary' },
      { text: 'آموزش 📚', callback_data: 'cmenu:tutorial', style: 'primary' },
    ]);
    rows.push([
      { text: 'پنل مدیریت 👨‍✈️', callback_data: isAdmin ? 'adm_hub:main' : 'cmenu:admin_req', style: 'primary' },
      { text: 'درخواست نمایندگی 👨‍💼', callback_data: 'cmenu:reseller', style: 'success' },
    ]);
    rows.push([
      { text: '📥 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃 𝐂𝐄𝐍𝐓𝐄𝐑 | مرکز دانلود اپ ویندوزی پمپ‌نت', url: 'https://gofile.io/d/2TWd59KC', style: 'success' },
    ]);
  }

  let miniAppAdded = false;
  if (miniAppUrl) {
    miniAppAdded = true;
    rows.push([
      miniAppUrl.startsWith('https://')
        ? { text: '🟣 📱 مینی‌اپ فروشگاه و پنل شیشه‌ای', web_app: { url: miniAppUrl }, style: 'primary' }
        : { text: '🟣 📱 مینی‌اپ فروشگاه و پنل شیشه‌ای', url: miniAppUrl, style: 'primary' },
    ]);
  }

  if (botMode === 'channel_post_studio') {
    if (isAdmin) {
      rows.push([{ text: '🟢 👑 قالب رسمی POMP NET (۸ دکمه رنگی من)', callback_data: 'cmenu:studio_preset:pompnet_official', style: 'success' }]);
      rows.push([
        { text: '🔵 👑 مرکز فرماندهی و نشر', callback_data: 'cmenu:studio_home', style: 'primary' },
        { text: '🔴 🧩 دکمه‌های رنگی شیشه‌ای', callback_data: 'cmenu:studio_buttons', style: 'danger' },
      ]);
      rows.push([
        { text: '🟢 📐 چیدمان خاص دکمه‌ها', callback_data: 'cmenu:studio_layout', style: 'success' },
        { text: '🔵 👁 پیش‌نمایش زنده پست', callback_data: 'cmenu:studio_preview', style: 'primary' },
      ]);
      rows.push([
        { text: '🔴 🕊 ارسال با دکمه به گپ', callback_data: 'cmenu:studio_share_hub', style: 'danger' },
        { text: '🟢 🧰 ابزار مدیریت و آمار', callback_data: 'cmenu:studio_chan_tools', style: 'success' },
      ]);
    } else {
      rows.push([{ text: '👑 مشاهده مرکز نشر POMP NET', callback_data: 'cmenu:studio_home', style: 'primary' }]);
    }
  } else if (botMode === 'telegram_self_bot') {
    if (isAdmin) {
      rows.push([{ text: '📱 اتصال سلف دائمی با شماره و کد تایید', callback_data: 'cmenu:self_connect_phone', style: 'success' }]);
    }
    rows.push([{ text: '⚡ مرکز کنترل سلف پمپ‌نت (Self-Bot)', callback_data: 'cmenu:self_panel', style: 'danger' }]);
    rows.push([
      { text: '🏓 پینگ و وضعیت سرور', callback_data: 'cmenu:self_cmd:ping', style: 'success' },
      { text: '🕰 ساعت زنده + فونت اسم', callback_data: 'cmenu:self_cmd:time', style: 'primary' },
    ]);
    rows.push([
      { text: '✨ زیباسازی فونت و نام', callback_data: 'cmenu:self_cmd:font', style: 'primary' },
      { text: '🎬 انیمیشن و دستورات نقطه‌ای', callback_data: 'cmenu:self_cmd:help', style: 'danger' },
    ]);
    if (isAdmin) {
      rows.push([
        { text: '🛡 اتصال Business API (ضدحذف واقعی)', callback_data: 'cmenu:self_business_guide', style: 'primary' },
        { text: '📜 دریافت سلف پایتون Pyrogram', callback_data: 'cmenu:self_script', style: 'success' },
      ]);
    }
  } else if (botMode === 'ai_image_prompt') {
    rows.push([
      { text: '🎨 ساخت پرامپت حرفه‌ای تصویر AI', callback_data: 'cmenu:ai_tool:img_prompt', style: 'success' },
      { text: '✨ نمونه‌های آماده پرامپت', callback_data: 'cmenu:prompt_samples', style: 'primary' },
    ]);
  } else if (botMode === 'invoice_receipt') {
    rows.push([
      { text: '🧾 صدور فاکتور و QR پیگیری', callback_data: 'cmenu:inv_new', style: 'success' },
      { text: '📂 آرشیو فاکتورهای صادرشده', callback_data: 'cmenu:inv_list', style: 'primary' },
    ]);
  } else if (botMode === 'crm_leads') {
    rows.push([
      { text: '➕ ثبت مشتری جدید در CRM', callback_data: 'cmenu:crm_add', style: 'success' },
      { text: '💼 مشاهده لیست مشتریان', callback_data: 'cmenu:crm_list', style: 'primary' },
    ]);
  } else if (botMode === 'url_downloader_pro') {
    rows.push([
      { text: '⬇️ بررسی لینک و دریافت مستقیم + QR', callback_data: 'cmenu:dl_probe', style: 'success' },
      { text: '📚 تاریخچه لینک‌های من', callback_data: 'cmenu:dl_history', style: 'primary' },
    ]);
  } else if (botMode === 'ocr_text_extractor') {
    rows.push([{ text: '👁 ارسال عکس و استخراج متن OCR', callback_data: 'cmenu:ocr_prompt', style: 'success' }]);
  } else if (botMode === 'voice_transcriber') {
    rows.push([{ text: '🎙 ارسال ویس/صدا و تبدیل به متن', callback_data: 'cmenu:voice_prompt', style: 'danger' }]);
  } else if (botMode === 'password_2fa_gen') {
    rows.push([
      { text: '🔐 تولید فوری رمز عبور امن', callback_data: 'cmenu:pass_gen', style: 'success' },
      { text: '🔢 تولید کد ۶ رقمی 2FA (TOTP)', callback_data: 'cmenu:totp_gen', style: 'primary' },
    ]);
  } else if (botMode === 'unit_converter_calc') {
    rows.push([
      { text: '📐 تبدیل واحد و محاسبه‌گر علمی', callback_data: 'cmenu:calc_start', style: 'success' },
    ]);
  } else if (botMode === 'habit_streak_tracker') {
    rows.push([
      { text: '➕ ثبت عادت جدید', callback_data: 'cmenu:habit_add', style: 'success' },
      { text: '🔥 چک‌این و استریک روزانه من', callback_data: 'cmenu:habit_list', style: 'danger' },
    ]);
  } else if (botMode === 'flashcard_leitner') {
    rows.push([
      { text: '➕ افزودن فلش‌کارت', callback_data: 'cmenu:fc_add', style: 'success' },
      { text: '🧠 مرور کارت‌های امروز', callback_data: 'cmenu:fc_review', style: 'primary' },
    ]);
  } else if (botMode === 'secret_whisper_bot') {
    rows.push([
      { text: '🤫 ساخت لینک نجوا و پیام محرمانه', callback_data: 'cmenu:whisper_new', style: 'danger' },
      { text: '📬 لیست نجواهای من', callback_data: 'cmenu:whisper_list', style: 'primary' },
    ]);
  } else if (botMode === 'escrow_mediator') {
    rows.push([
      { text: '🤝 ایجاد معامله امن با کد رهگیری', callback_data: 'cmenu:escrow_new', style: 'success' },
      { text: '🔍 مشاهده معاملات من', callback_data: 'cmenu:escrow_list', style: 'primary' },
    ]);
  } else if (botMode === 'event_rsvp_ticket') {
    rows.push([
      { text: '🎟 مشاهده رویدادها و دریافت بلیط QR', callback_data: 'cmenu:event_list', style: 'success' },
      { text: '🎫 بلیط‌های ثبت‌نام‌شده من', callback_data: 'cmenu:event_my', style: 'primary' },
    ]);
    if (isAdmin) rows.push([{ text: '➕ ایجاد رویداد جدید', callback_data: 'cmenu:event_add', style: 'danger' }]);
  } else if (botMode === 'file_uploader') {
    rows.push([{ text: '📂 آرشیو فایل‌ها و لینک‌ها', callback_data: 'cmenu:files', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '📤 آپلود فایل جدید با لینک اختصاصی', callback_data: 'cmenu:file_upload', style: 'primary' }]);
  } else if (botMode === 'channel_manager') {
    if (isAdmin) {
      rows.push([{ text: '👑 مرکز نشر شیشه‌ای و مدیریت کامل کانال', callback_data: 'cmenu:studio_home', style: 'success' }]);
      rows.push([
        { text: '📣 ارسال پست سریع خطی', callback_data: 'cmenu:post_channel', style: 'primary' },
        { text: '🧰 ابزارهای مدیریت کانال', callback_data: 'cmenu:studio_chan_tools', style: 'danger' },
      ]);
    }
    rows.push([{ text: '📊 آمار و وضعیت ربات', callback_data: 'cmenu:profile', style: 'primary' }]);
  } else if (botMode === 'group_guard') {
    rows.push([{ text: '🛡 قوانین و وضعیت ضدلینک گروه', callback_data: 'cmenu:group_rules', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '⚙️ تنظیم متن قوانین گروه', callback_data: 'adm_set:rules_text', style: 'primary' }]);
  } else if (botMode === 'auto_responder') {
    rows.push([{ text: '💬 لیست کلمات و پاسخ‌های خودکار', callback_data: 'cmenu:ar_list', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '➕ افزودن / حذف پاسخ خودکار', callback_data: 'cmenu:ar_manage', style: 'primary' }]);
  } else if (botMode === 'ai_translator') {
    rows.push([
      { text: '🇬🇧 ترجمه به انگلیسی', callback_data: 'cmenu:trans:en', style: 'success' },
      { text: '🇸🇦 ترجمه به عربی', callback_data: 'cmenu:trans:ar', style: 'primary' },
    ]);
    rows.push([
      { text: '🇹🇷 ترجمه به ترکی', callback_data: 'cmenu:trans:tr', style: 'danger' },
      { text: '✍️ ویرایش و بازنویسی متن', callback_data: 'cmenu:trans:polish', style: 'success' },
    ]);
  } else if (botMode === 'form_survey') {
    rows.push([{ text: '📋 ثبت فرم / ارسال درخواست یا سفارش', callback_data: 'cmenu:submit_form', style: 'success' }]);
  } else if (botMode === 'referral_contest') {
    rows.push([
      { text: '👥 لینک دعوت و رفرال من', callback_data: 'cmenu:ref', style: 'success' },
      { text: '🏆 جدول برترین دعوت‌کنندگان', callback_data: 'cmenu:ref_board', style: 'primary' },
    ]);
  } else if (botMode === 'crypto_rates') {
    rows.push([{ text: '💱 استعلام زنده قیمت ارز و رمزارز', callback_data: 'cmenu:crypto_rates', style: 'success' }]);
  } else if (botMode === 'music_audio') {
    rows.push([{ text: '🎵 آرشیو موزیک و پادکست‌ها', callback_data: 'cmenu:music_list', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '➕ افزودن موزیک جدید', callback_data: 'cmenu:music_add', style: 'primary' }]);
  } else if (botMode === 'movie_series') {
    rows.push([{ text: '🎬 آرشیو فیلم، سریال و ویدیوها', callback_data: 'cmenu:movie_list', style: 'danger' }]);
    if (isAdmin) rows.push([{ text: '➕ افزودن فیلم / ویدیو جدید', callback_data: 'cmenu:movie_add', style: 'primary' }]);
  } else if (botMode === 'link_shortener') {
    rows.push([
      { text: '🔗 کوتاه‌کردن لینک جدید', callback_data: 'cmenu:shortlink_new', style: 'success' },
      { text: '📊 آمار لینک‌های من', callback_data: 'cmenu:shortlink_my', style: 'primary' },
    ]);
  } else if (botMode === 'reminder_todo') {
    rows.push([
      { text: '⏰ افزودن کار و یادآور', callback_data: 'cmenu:todo_add', style: 'success' },
      { text: '📋 چک‌لیست کارهای من', callback_data: 'cmenu:todo_list', style: 'primary' },
    ]);
  } else if (botMode === 'note_vault') {
    rows.push([
      { text: '📒 ثبت یادداشت امن', callback_data: 'cmenu:note_add', style: 'success' },
      { text: '🗂 دفترچه یادداشت‌های من', callback_data: 'cmenu:note_list', style: 'primary' },
    ]);
  } else if (botMode === 'poll_voting') {
    rows.push([{ text: '📊 مشاهده و رای در نظرسنجی‌ها', callback_data: 'cmenu:poll_list', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '➕ ساخت نظرسنجی جدید', callback_data: 'cmenu:poll_create', style: 'primary' }]);
  } else if (botMode === 'quiz_academy') {
    rows.push([
      { text: '🎓 شرکت در آزمون آنلاین', callback_data: 'cmenu:quiz_exam', style: 'success' },
      { text: '🏆 جدول برترین‌های آزمون', callback_data: 'game:leaderboard', style: 'primary' },
    ]);
  } else if (botMode === 'ai_writer') {
    rows.push([
      { text: '✍️ تولید کپشن و پست اینستاگرام', callback_data: 'cmenu:ai_tool:writer_caption', style: 'success' },
      { text: '📝 نگارش مقاله و متن تبلیغاتی', callback_data: 'cmenu:ai_tool:writer_article', style: 'primary' },
    ]);
  } else if (botMode === 'ai_coder') {
    rows.push([
      { text: '💻 تولید کد و رفع خطا AI', callback_data: 'cmenu:ai_tool:coder_debug', style: 'success' },
      { text: '⚡ توضیح و بهینه‌سازی کد', callback_data: 'cmenu:ai_tool:coder_review', style: 'primary' },
    ]);
  } else if (botMode === 'ai_summarizer') {
    rows.push([
      { text: '📑 خلاصه‌سازی سریع متن', callback_data: 'cmenu:ai_tool:sum_brief', style: 'success' },
      { text: '💡 استخراج نکات کلیدی', callback_data: 'cmenu:ai_tool:sum_bullets', style: 'primary' },
    ]);
  } else if (botMode === 'fitness_coach') {
    rows.push([
      { text: '🏋️ طراحی برنامه تمرین و رژیم AI', callback_data: 'cmenu:ai_tool:fit_plan', style: 'success' },
      { text: '⚖️ محاسبه دقیق BMI و وزن ایده آل', callback_data: 'cmenu:bmi_calc', style: 'primary' },
    ]);
  } else if (botMode === 'restaurant_menu') {
    rows.push([
      { text: '🍕 مشاهده منوی دیجیتال و قیمت‌ها', callback_data: 'cmenu:menu_list', style: 'success' },
      { text: '🛒 ثبت سفارش آنلاین', callback_data: 'cmenu:menu_order', style: 'danger' },
    ]);
    if (isAdmin) rows.push([{ text: '➕ افزودن غذا / آیتم جدید', callback_data: 'cmenu:menu_add', style: 'primary' }]);
  } else if (botMode === 'booking_clinic') {
    rows.push([
      { text: '📅 ثبت و رزرو نوبت جدید', callback_data: 'cmenu:booking_new', style: 'success' },
      { text: '📋 پیگیری نوبت‌های من', callback_data: 'cmenu:booking_my', style: 'primary' },
    ]);
  } else if (botMode === 'realestate_hub') {
    rows.push([
      { text: '🏠 مشاهده لیست املاک و آگهی‌ها', callback_data: 'cmenu:estate_list', style: 'success' },
      { text: '🔍 ثبت تقاضا / سپردن ملک', callback_data: 'cmenu:estate_new', style: 'primary' },
    ]);
    if (isAdmin) rows.push([{ text: '➕ افزودن آگهی جدید', callback_data: 'cmenu:estate_add', style: 'danger' }]);
  } else if (botMode === 'exchange_gold') {
    rows.push([
      { text: '🪙 نرخ لحظه‌ای ارز و رمزارز', callback_data: 'cmenu:crypto_rates', style: 'success' },
      { text: '🧮 ماشین‌حساب تبدیل ارز', callback_data: 'cmenu:exchange_calc', style: 'primary' },
    ]);
  } else if (botMode === 'weather_forecast') {
    rows.push([
      { text: '🌤 استعلام آب‌وهوای شهر دلخواه', callback_data: 'cmenu:weather', style: 'success' },
      { text: '🏙 تهران', callback_data: 'cmenu:weather_city:Tehran', style: 'primary' },
      { text: '🕌 مشهد', callback_data: 'cmenu:weather_city:Mashhad', style: 'danger' },
    ]);
  } else if (botMode === 'prayer_calendar') {
    rows.push([
      { text: '🕌 اوقات شرعی شهر دلخواه', callback_data: 'cmenu:prayer', style: 'success' },
      { text: '🕌 اوقات شرعی تهران', callback_data: 'cmenu:prayer_city:Tehran', style: 'primary' },
    ]);
  } else if (botMode === 'horoscope_fal') {
    rows.push([
      { text: '🔮 نیت کنید و فال حافظ بگیرید', callback_data: 'cmenu:hafez_fal', style: 'success' },
      { text: '✨ پیام شانس روزانه', callback_data: 'cmenu:daily_luck', style: 'primary' },
    ]);
  } else if (botMode === 'sticker_tool') {
    rows.push([{ text: '✨ زیباسازی نام و متن فانتزی', callback_data: 'cmenu:fancy_text', style: 'success' }]);
  } else if (botMode === 'news_rss') {
    rows.push([{ text: '📰 مشاهده آخرین اخبار و اطلاعیه‌ها', callback_data: 'cmenu:news_list', style: 'success' }]);
    if (isAdmin) rows.push([{ text: '➕ انتشار خبر جدید', callback_data: 'cmenu:news_add', style: 'danger' }]);
  } else if (botMode === 'edu_course_channel') {
    rows.push([{ text: '🎓 فهرست مطالب و دروس آموزشی', callback_data: 'cmenu:edu_catalog', style: 'success' }]);
    if (isAdmin) {
      rows.push([
        { text: '📚 مرکز آموزشی و نشر شیشه‌ای (رنگی)', callback_data: 'cmenu:studio_home', style: 'primary' },
        { text: '✍️ ساخت مطلب با عنوان + متن + توضیح', callback_data: 'cmenu:studio_edu_compose', style: 'success' },
      ]);
      rows.push([{ text: '📣 افزودن دکمه ورود فوری به کانال', callback_data: 'cmenu:studio_quick_chan_btn', style: 'danger' }]);
    }
  } else if (botMode === 'cloudflare_worker_ops') {
    rows.push([
      { text: '☁️ وضعیت ورکر کلودفلر و دامنه', callback_data: 'cmenu:cf_status', style: 'primary' },
      { text: '📡 تست سلامت و تاخیر سایت', callback_data: 'cmenu:uptime_ping_site', style: 'success' },
    ]);
  } else if (botMode === 'blueprint_specialist') {
    const bp = settings.blueprint_id ? getBlueprintById(String(settings.blueprint_id)) : undefined;
    rows.push([
      { text: `🧩 اجرای ${bp ? bp.title : 'ربات تخصصی'}`, callback_data: 'cmenu:bp_run', style: 'success' },
      { text: '📋 ماژول‌ها و راهنمای قالب', callback_data: 'cmenu:bp_info', style: 'primary' },
    ]);
  } else if (botMode === 'vip_channel_gatekeeper') {
    rows.push([
      { text: '🔐 دریافت لینک یک‌بارمصرف کانال VIP', callback_data: 'cmenu:vip_gate_link', style: 'success' },
      { text: '🎫 استعلام اشتراک VIP من', callback_data: 'cmenu:vip_gate_status', style: 'primary' },
    ]);
  } else if (botMode === 'rss_auto_publisher') {
    rows.push([
      { text: '📡 خواندن زنده فیدهای RSS/Atom', callback_data: 'cmenu:rss_fetch', style: 'success' },
      { text: '➕ افزودن آدرس فید جدید', callback_data: 'cmenu:rss_add', style: 'primary' },
    ]);
  } else if (botMode === 'channel_forward_router') {
    rows.push([
      { text: '📣 تنظیم کانال مقصد فوروارد', callback_data: 'cmenu:studio_channel', style: 'success' },
      { text: '📥 کپی / فوروارد فوری با دکمه شیشه‌ای', callback_data: 'cmenu:studio_clone', style: 'primary' },
    ]);
  } else if (botMode === 'group_welcome_captcha') {
    rows.push([{ text: '🛡 وضعیت کپچای ورودی ضداسپم گروه', callback_data: 'cmenu:group_rules', style: 'success' }]);
  } else if (botMode === 'scheduled_giveaway_host') {
    rows.push([
      { text: '🎉 مشاهده و شرکت در قرعه‌کشی‌ها', callback_data: 'cmenu:giveaway_list', style: 'success' },
      ...(isAdmin ? [{ text: '➕ ساخت قرعه‌کشی جدید', callback_data: 'cmenu:giveaway_add', style: 'primary' as TgButtonStyle }] : []),
    ]);
  } else if (botMode === 'uptime_site_monitor') {
    rows.push([
      { text: '📡 استعلام زنده آنلاین‌بودن سایت (Ping/HTTP)', callback_data: 'cmenu:uptime_check', style: 'success' },
      { text: '📋 لیست سایت‌های پایش‌شده', callback_data: 'cmenu:uptime_list', style: 'primary' },
    ]);
  } else if (botMode === 'ecommerce_cart_bot') {
    rows.push([
      { text: '🛍 محصولات و افزودن به سبد', callback_data: 'cmenu:cart_catalog', style: 'success' },
      { text: '🛒 مشاهده سبد خرید من', callback_data: 'cmenu:cart_view', style: 'primary' },
    ]);
    if (isAdmin) rows.push([{ text: '➕ افزودن کالای فروشگاهی', callback_data: 'cmenu:cart_add_item', style: 'danger' }]);
  } else if (botMode === 'tournament_bracket_bot') {
    rows.push([
      { text: '🏆 جدول و لیست تورنمنت‌ها', callback_data: 'cmenu:tourney_list', style: 'success' },
      ...(isAdmin ? [{ text: '➕ ساخت تورنمنت جدید', callback_data: 'cmenu:tourney_add', style: 'primary' as TgButtonStyle }] : []),
    ]);
  } else if (botMode === 'anonymous_confession_wall') {
    rows.push([
      { text: '🤫 ثبت اعتراف / دل‌نوشته ناشناس', callback_data: 'cmenu:confess_new', style: 'danger' },
      { text: '📜 خواندن دیوار ناشناس‌ها', callback_data: 'cmenu:confess_list', style: 'primary' },
    ]);
  } else if (botMode === 'crypto_airdrop_wallet') {
    rows.push([
      { text: '🪂 دریافت امتیاز روزانه ایردراپ', callback_data: 'cmenu:airdrop_claim', style: 'success' },
      { text: '🔗 ثبت / مشاهده کیف پول من', callback_data: 'cmenu:airdrop_wallet', style: 'primary' },
    ]);
  } else if (botMode === 'podcast_episode_hub') {
    rows.push([
      { text: '🎧 لیست اپیزودهای پادکست', callback_data: 'cmenu:podcast_list', style: 'success' },
      ...(isAdmin ? [{ text: '➕ افزودن اپیزود جدید', callback_data: 'cmenu:podcast_add', style: 'primary' as TgButtonStyle }] : []),
    ]);
  } else if (botMode === 'pdf_ebook_library') {
    rows.push([
      { text: '📚 کتابخانه PDF و جزوه‌های آموزشی', callback_data: 'cmenu:ebook_list', style: 'success' },
      ...(isAdmin ? [{ text: '➕ افزودن کتاب / جزوه', callback_data: 'cmenu:ebook_add', style: 'primary' as TgButtonStyle }] : []),
    ]);
  } else if (botMode === 'study_pomodoro_focus') {
    rows.push([
      { text: '⏱ شروع / ثبت جلسه تمرکز ۲۵ دقیقه‌ای', callback_data: 'cmenu:pomodoro_log', style: 'success' },
      { text: '📊 آمار مطالعه امروز من', callback_data: 'cmenu:pomodoro_stats', style: 'danger' },
    ]);
  } else if (botMode === 'regex_json_devtool') {
    rows.push([
      { text: '🛠 فرمت‌دهی JSON / کد Base64', callback_data: 'cmenu:devtool_json', style: 'success' },
      { text: '🔑 تولید فوری UUIDv4', callback_data: 'cmenu:devtool_uuid', style: 'primary' },
    ]);
  } else if (botMode === 'daily_expense_ledger') {
    rows.push([
      { text: '💸 ثبت تراکنش هزینه / درآمد', callback_data: 'cmenu:ledger_add', style: 'success' },
      { text: '📊 گزارش و تراز مالی من', callback_data: 'cmenu:ledger_summary', style: 'primary' },
    ]);
  }

  if (proxyOn || qrOn) {
    const toolRow: TgInlineButton[] = [];
    if (proxyOn) {
      toolRow.push({ text: '⚡ پروکسی‌های اختصاصی این ربات', callback_data: 'cmenu:proxies', style: 'success' });
      toolRow.push({ text: '🔄 دریافت پروکسی زنده', callback_data: 'cmenu:fetch_live_proxies', style: 'primary' });
    }
    if (qrOn) {
      toolRow.push({ text: '📲 ساخت QR کد', callback_data: 'cmenu:qr_tool', style: 'danger' });
    }
    rows.push(toolRow);
  }

  if (vpnOn || (gamesOn && botMode !== 'quiz_academy')) {
    const accountRow: TgInlineButton[] = [{ text: '👤 کیف پول و مشخصات', callback_data: 'cmenu:profile', style: 'primary' }];
    if (vpnOn || botMode === 'giveaway_club' || botMode === 'all_in_one') {
      accountRow.push({ text: '👥 زیرمجموعه‌گیری', callback_data: 'cmenu:ref', style: 'success' });
    }
    rows.push(accountRow);
  }

  const featureRow: TgInlineButton[] = [];
  if (gamesOn && botMode !== 'quiz_academy') {
    featureRow.push({ text: '🎮 بازی و سکه رایگان', callback_data: 'game:menu', style: 'success' });
  }
  if (anonOn && botMode !== 'secret_whisper_bot') {
    featureRow.push({ text: '💌 پیام و لینک ناشناس', callback_data: 'cmenu:anon', style: 'danger' });
  }
  if (featureRow.length > 0) {
    rows.push(featureRow);
  }

  const extraItems: TgInlineButton[] = [];
  if (
    aiOn &&
    botMode !== 'ai_translator' &&
    botMode !== 'ai_writer' &&
    botMode !== 'ai_coder' &&
    botMode !== 'ai_summarizer' &&
    botMode !== 'fitness_coach' &&
    botMode !== 'ai_image_prompt' &&
    botMode !== 'ocr_text_extractor' &&
    botMode !== 'voice_transcriber'
  ) {
    extraItems.push({ text: '🧠 دستیار هوش مصنوعی', callback_data: 'cmenu:ai', style: 'primary' });
  }
  if (isVpnMode) {
    extraItems.push({ text: '📜 قوانین سرویس', callback_data: 'cmenu:rules', style: 'primary' });
  }
  if (vpnOn) {
    extraItems.push({ text: '💳 تراکنش‌ها', callback_data: 'cmenu:history', style: 'success' });
  }
  extraItems.push({ text: '☎️ پشتیبانی', callback_data: 'cmenu:support', style: 'danger' });
  if (botMode !== 'cloudflare_worker_ops') {
    extraItems.push({ text: '🌐 ورود به سایت', url: publicSiteOpenUrl, style: 'success' });
  }
  for (let i = 0; i < extraItems.length; i += 2) {
    rows.push(extraItems.slice(i, i + 2));
  }

  if (!miniAppAdded && miniAppUrl) {
    rows.push([
      miniAppUrl.startsWith('https://')
        ? { text: '🟣 📱 پنل تمام‌رنگی آیفونی و شیشه‌ای (مینی‌اپ)', web_app: { url: miniAppUrl }, style: 'primary' }
        : { text: '🟣 📱 پنل تمام‌رنگی آیفونی و شیشه‌ای (مینی‌اپ)', url: miniAppUrl, style: 'primary' },
    ]);
  }

  if (allowBuilderPromo) {
    if (masterMiniAppUrl.startsWith('https://')) {
      rows.push([{ text: '📱 ساخت ربات رایگان در مینی‌اپ ما', web_app: { url: masterMiniAppUrl }, style: 'success' }]);
    }
    if (siteBuilderUrl) {
      rows.push([{ text: '🚀 ساخت ربات رایگان در سایت ما', url: siteBuilderUrl, style: 'success' }]);
    } else {
      rows.push([{ text: '🚀 ساخت ربات رایگان مشابه این ربات', callback_data: 'cmenu:site_builder', style: 'success' }]);
    }
  }

  if (isAdmin) {
    if (vpnOn && botMode !== 'vpn_shop') {
      if (sitePanelsUrl) {
        rows.push([{ text: '🖥 افزودن پنل و مدیریت ربات در سایت', url: sitePanelsUrl, style: 'primary' }]);
      } else {
        rows.push([{ text: '🖥 افزودن پنل و مدیریت ربات در سایت', callback_data: 'cmenu:site_panels', style: 'primary' }]);
      }
    }
    rows.push([{ text: '👨‍🔧 پنل مدیریت داخل ربات', callback_data: 'adm_hub:main', style: 'danger' }]);
  }

  return { inline_keyboard: rows };
}

export interface ParsedChannelEntry {
  chatId: string;
  inviteUrl: string | null;
  displayLabel: string;
}

export function parseForcedChannels(channelRaw: string): ParsedChannelEntry[] {
  const parts = channelRaw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: ParsedChannelEntry[] = [];
  const seen = new Set<string>();
  for (const raw of parts) {
    const [targetPart, customUrlPart] = raw.split('|').map((s) => s.trim());
    if (!targetPart) continue;
    let chatId = targetPart;
    let inviteUrl: string | null = customUrlPart && /^https?:\/\//i.test(customUrlPart) ? customUrlPart : null;
    if (targetPart.startsWith('https://t.me/') || targetPart.startsWith('http://t.me/')) {
      const slug = targetPart.replace(/^https?:\/\/t\.me\//i, '').replace(/\/.*$/, '');
      if (slug && !slug.startsWith('+')) {
        chatId = `@${slug}`;
        inviteUrl = inviteUrl || targetPart;
      }
    } else if (!targetPart.startsWith('@') && !targetPart.startsWith('-')) {
      chatId = `@${targetPart}`;
    }
    if (!inviteUrl && chatId.startsWith('@')) {
      inviteUrl = `https://t.me/${chatId.slice(1)}`;
    }
    const dedupKey = chatId.toLowerCase();
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    out.push({
      chatId,
      inviteUrl,
      displayLabel: chatId,
    });
  }
  return out;
}

export function serializeForcedChannels(entries: ParsedChannelEntry[]): string {
  return entries
    .map((e) => (e.inviteUrl && e.chatId.startsWith('-') ? `${e.chatId}|${e.inviteUrl}` : e.chatId))
    .join(', ');
}

export async function verifyBotForcedChannels(
  token: string,
  channelRaw: string
): Promise<Array<{ chatId: string; displayLabel: string; ok: boolean; status: string; message: string }>> {
  const entries = parseForcedChannels(channelRaw);
  if (entries.length === 0) return [];
  const meRes = await telegramApi<TelegramBotInfo>(token, 'getMe');
  const botTgId = meRes.ok && meRes.result ? meRes.result.id : null;
  const results: Array<{ chatId: string; displayLabel: string; ok: boolean; status: string; message: string }> = [];
  for (const entry of entries) {
    if (!botTgId) {
      results.push({
        chatId: entry.chatId,
        displayLabel: entry.displayLabel,
        ok: false,
        status: 'error',
        message: 'اتصال توکن ربات برقرار نشد.',
      });
      continue;
    }
    const memberRes = await telegramApi<{ status?: string }>(token, 'getChatMember', {
      chat_id: entry.chatId,
      user_id: botTgId,
    });
    if (!memberRes.ok) {
      results.push({
        chatId: entry.chatId,
        displayLabel: entry.displayLabel,
        ok: false,
        status: 'error',
        message: memberRes.description || 'کانال یافت نشد یا ربات عضو/ادمین کانال نیست.',
      });
      continue;
    }
    const status = memberRes.result?.status || 'unknown';
    const isAdmin = status === 'administrator' || status === 'creator';
    results.push({
      chatId: entry.chatId,
      displayLabel: entry.displayLabel,
      ok: isAdmin,
      status,
      message: isAdmin
        ? 'ربات ادمین کانال است و عضویت کاربران با موفقیت بررسی می‌شود.'
        : `وضعیت ربات در کانال «${status}» است؛ لطفاً ربات را ادمین کانال کنید.`,
    });
  }
  return results;
}

async function checkForcedChannelJoin(
  token: string,
  channelRaw: string,
  tgUserId: number
): Promise<{ joined: boolean; unjoined: ParsedChannelEntry[]; parsed: ParsedChannelEntry | null }> {
  const entries = parseForcedChannels(channelRaw);
  if (entries.length === 0) return { joined: true, unjoined: [], parsed: null };
  const unjoined: ParsedChannelEntry[] = [];
  for (const entry of entries) {
    const res = await telegramApi<{ status?: string; is_member?: boolean }>(token, 'getChatMember', {
      chat_id: entry.chatId,
      user_id: tgUserId,
    });
    const st = res.result?.status;
    if (
      res.ok &&
      st &&
      (['left', 'kicked'].includes(st) || (st === 'restricted' && res.result?.is_member === false))
    ) {
      unjoined.push(entry);
    }
  }
  return {
    joined: unjoined.length === 0,
    unjoined,
    parsed: unjoined[0] || entries[0] || null,
  };
}

function buildForcedJoinPrompt(
  brandTitle: string,
  joinState: { unjoined: ParsedChannelEntry[]; parsed: ParsedChannelEntry | null },
  callbackData: string
) {
  const targets = joinState.unjoined.length > 0 ? joinState.unjoined : joinState.parsed ? [joinState.parsed] : [];
  const rows: TgInlineButton[][] = [];
  targets.forEach((ch, idx) => {
    if (ch.inviteUrl) {
      rows.push([
        {
          text: targets.length > 1 ? `📣 ${idx + 1}. عضویت در ${ch.displayLabel}` : `📣 عضویت در ${ch.displayLabel}`,
          url: ch.inviteUrl,
          style: 'primary',
        },
      ]);
    }
  });
  rows.push([{ text: '✅ عضو شدم / بررسی مجدد', callback_data: callbackData, style: 'success' }]);
  return {
    text: `📣 برای استفاده از ${brandTitle}، ابتدا در ${targets.length > 1 ? `${targets.length} کانال زیر` : 'کانال زیر'} عضو شوید:\n${targets.map((t, i) => `${i + 1}. ${t.displayLabel}`).join('\n')}`,
    reply_markup: { inline_keyboard: rows },
  };
}

function buildChildBotOfflineText(shopName: string, botUsername: string): string {
  return [
    '🔴 <b>ربات موقتاً خاموش شده است</b>',
    '━━━━━━━━━━━━━━━━━━━━━━',
    `⛔️ دسترسی عمومی به ربات <b>${shopName}</b> (@${botUsername}) در حال حاضر توسط مدیریت متوقف شده است.`,
    '',
    '⏳ لطفاً ساعاتی دیگر دوباره تلاش کنید یا با پشتیبانی مجموعه در ارتباط باشید.',
  ].join('\n');
}

type StudioButtonColor = 'primary' | 'success' | 'danger' | 'glass';
type StudioButtonKind = 'url' | 'copy' | 'alert' | 'webapp' | 'inline';

interface StudioButtonItem {
  text: string;
  url: string;
  color: StudioButtonColor;
  type?: StudioButtonKind;
  row?: number;
}

type StudioLayoutMode = 'pomp_vip' | 'diamond' | 'hero_top' | 'full_last' | 'grid2' | 'grid3' | 'col1' | 'custom';

interface ChannelPostDraft {
  channelId: string;
  channelTitle?: string;
  mediaType: 'text' | 'photo' | 'video' | 'document' | 'audio' | 'animation' | 'voice' | 'sticker' | 'video_note';
  fileId: string;
  caption: string;
  headerText?: string;
  footerText?: string;
  eduTitle?: string;
  eduDescription?: string;
  eduTags?: string;
  buttons: StudioButtonItem[];
  layout: StudioLayoutMode;
  reactionsEnabled: boolean;
  reactionEmojis: string[];
  silent?: boolean;
  protectContent?: boolean;
  autoPin?: boolean;
  addFooter?: boolean;
  spoiler?: boolean;
  disableLinkPreview?: boolean;
  showCaptionAboveMedia?: boolean;
  forwardSafeMode?: boolean;
  includeInlineShareBtn?: boolean;
  messageEffectKey?: '' | 'fire' | 'confetti' | 'heart' | 'thumbs' | 'star';
  nightPauseEnabled?: boolean;
  repeatIntervalMinutes?: number;
  autoReplace?: boolean;
  autoDeleteMinutes?: number;
  lastChannelId?: string;
  lastMessageId?: number;
  lastPostAssetId?: string;
}

const STUDIO_EFFECT_IDS: Record<string, { id: string; label: string }> = {
  fire: { id: '5104841245755180586', label: '🔥 آتش' },
  confetti: { id: '5046509860389126442', label: '🎉 جشن' },
  heart: { id: '5159385139981019251', label: '❤️ قلب' },
  thumbs: { id: '5107584321108051014', label: '👍 لایک' },
  star: { id: '5104858069142078462', label: '🤩 ستاره' },
};

const POMPNET_OFFICIAL_CENTER_CAPTION = [
  '👑 <b>POMP NET MOHAMMAD</b>',
  '<i>OFFICIAL SOCIAL &amp; CONTACT CENTER</i>',
  '━━━━━━━━━━━━━━━━━━',
  '',
  '📱 <b>TELEGRAM | تلگرام</b>',
  '<blockquote>👤 <b>آیدی شخصی:</b> @NovaTunneli',
  '👥 <b>گروه رسمی:</b> https://t.me/PompNett',
  '📢 <b>کانال رسمی:</b> https://t.me/pompnet',
  '🚀 <b>کانال پروکسی:</b> https://t.me/Myporoxy18</blockquote>',
  '',
  '💬 <b>WHATSAPP | واتساپ</b>',
  '👥 گروه رسمی: https://chat.whatsapp.com/Fj15hGxZPjc4mvMdE3Fkbn',
  '',
  '📸 <b>INSTAGRAM | اینستاگرام</b>',
  '🌐 صفحه رسمی: https://www.instagram.com/mohammad_panel_pomp_net',
  '',
  '▶️ <b>YOUTUBE | یوتیوب</b>',
  '🎬 کانال رسمی: https://youtube.com/@pompnetmohammad_m',
  '',
  '💻 <b>GITHUB & WEB PANEL</b>',
  `🚀 مخزن اصلی پروژه: ${DEFAULT_GITHUB_REPO_URL}`,
  `🌐 پنل وب زنده: ${DEFAULT_LIVE_SHARED_URL}/`,
  '',
  '━━━━━━━━━━━━━━━━━━',
  '👑 <b>POMP NET MOHAMMAD</b>',
  '<i>POWER • INNOVATION • TECHNOLOGY</i>',
  '<blockquote>«قدرت ساخت، آزادی انتخاب، کنترل در دستان تو»</blockquote>',
].join('\n');

function getPompnetOfficialButtons(): StudioButtonItem[] {
  return [
    { text: '🟢 👑 کانال رسمی مجموعه پمپ نت', url: 'https://t.me/pompnet', color: 'success', type: 'url', row: 0 },
    { text: '🔵 👥 ابرگروه تخصصی پمپ نت', url: 'https://t.me/PompNett', color: 'primary', type: 'url', row: 1 },
    { text: '🔴 👤 ارتباط و آیدی شخصی من', url: 'https://t.me/NovaTunneli', color: 'danger', type: 'url', row: 1 },
    { text: '🟢 📥 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃 𝐂𝐄𝐍𝐓𝐄𝐑 | مرکز دانلود اپ ویندوزی پمپ‌نت', url: 'https://gofile.io/d/2TWd59KC', color: 'success', type: 'url', row: 2 },
    { text: '🟣 🚀 کانال پروکسی ضدفیلتر پرسرعت', url: 'https://t.me/Myporoxy18', color: 'primary', type: 'url', row: 2 },
    { text: '🟢 💬 گروه رسمی واتساپ', url: 'https://chat.whatsapp.com/Fj15hGxZPjc4mvMdE3Fkbn', color: 'success', type: 'url', row: 3 },
    { text: '🔴 📸 پیج اینستاگرام محمد پمپ نت', url: 'https://www.instagram.com/mohammad_panel_pomp_net', color: 'danger', type: 'url', row: 3 },
    { text: '🟢 ▶️ کانال رسمی یوتیوب', url: 'https://youtube.com/@pompnetmohammad_m', color: 'success', type: 'url', row: 4 },
    { text: '🔵 💻 گیتهاب و سورس پروژه', url: DEFAULT_GITHUB_REPO_URL, color: 'primary', type: 'url', row: 4 },
  ];
}

const STUDIO_LAYOUT_LABELS: Record<StudioLayoutMode, string> = {
  pomp_vip: '👑 اختصاصی پمپ‌نت (۱-۲-۲-۲-۱)',
  diamond: '💎 الماسی خاص (۱-۲-۳-۲-۱)',
  hero_top: '👑 اول عریض + دوتایی',
  full_last: '🎯 دوتایی + آخر عریض',
  grid2: '📐 ۲ ستونه متقارن',
  grid3: '🔲 ۳ ستونه فشرده',
  col1: '📏 ۱ ستونه تمام‌عرض',
  custom: '🧩 ردیفی دلخواه',
};

const CHANNEL_POST_DRAFTS = new Map<string, ChannelPostDraft>();
const STUDIO_PENDING_BTN_TITLE = new Map<string, string>();
const STUDIO_PENDING_BTN_KIND = new Map<string, StudioButtonKind>();

function getStudioDraft(stepKey: string, settings: Record<string, unknown>): ChannelPostDraft {
  const existing = CHANNEL_POST_DRAFTS.get(stepKey);
  if (existing) return existing;
  const fresh: ChannelPostDraft = {
    channelId: String(settings.studio_default_channel || '').trim(),
    channelTitle: String(settings.studio_default_channel_title || '').trim(),
    mediaType: 'text',
    fileId: '',
    caption: '',
    headerText: String(settings.studio_header_text || '').trim(),
    footerText: String(settings.studio_footer_text || '').trim(),
    buttons: [],
    layout: 'pomp_vip',
    reactionsEnabled: false,
    reactionEmojis: ['❤️', '🔥', '👍'],
    silent: false,
    protectContent: false,
    autoPin: false,
    addFooter: Boolean(settings.studio_footer_text),
    spoiler: false,
    disableLinkPreview: false,
    showCaptionAboveMedia: false,
    forwardSafeMode: false,
    includeInlineShareBtn: false,
    messageEffectKey: '',
    nightPauseEnabled: false,
    repeatIntervalMinutes: 0,
    autoReplace: false,
    autoDeleteMinutes: 0,
  };
  CHANNEL_POST_DRAFTS.set(stepKey, fresh);
  return fresh;
}

function scheduleChannelPostAutoDelete(botId: string, channelId: string, messageId: number | undefined, minutes: number | undefined): void {
  if (!messageId || !minutes || minutes <= 0) return;
  const deleteAtIso = new Date(Date.now() + minutes * 60 * 1000).toISOString();
  try {
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'auto_delete_post', ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      botId,
      channelId,
      deleteAtIso,
      JSON.stringify({ channelId, messageId }),
      new Date().toISOString()
    );
  } catch {
    // ignore auto-delete schedule failure
  }
}

function normalizeStudioColorToken(raw?: string, fallbackIdx = 0): StudioButtonColor {
  const v = (raw || '').trim().toLowerCase();
  if (v === 'green' || v === 'success' || v === 'سبز' || v === '🟢') return 'success';
  if (v === 'red' || v === 'danger' || v === 'قرمز' || v === '🔴') return 'danger';
  if (v === 'blue' || v === 'primary' || v === 'آبی' || v === '🔵') return 'primary';
  if (v === 'glass' || v === 'frosted' || v === 'شیشه' || v === 'مات' || v === 'مشکی' || v === 'سیاه' || v === '🔘' || v === '🖤') {
    const vivid: StudioButtonColor[] = ['primary', 'success', 'danger'];
    return vivid[fallbackIdx % 3];
  }
  const cycle: StudioButtonColor[] = ['primary', 'success', 'danger'];
  return cycle[fallbackIdx % 3];
}

function normalizeStudioButtonUrl(rawUrl: string): string | null {
  let u = String(rawUrl || '').trim().replace(/^<|>$/g, '').replace(/[),.;]+$/g, (m) => (m === ')' ? '' : m));
  if (!u) return null;
  if (/^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(u)) {
    return `https://t.me/${u.slice(1)}`;
  }
  if (/^https?:\/\/\S+$/i.test(u) || /^tg:\/\/\S+$/i.test(u)) {
    return u;
  }
  if (/^(t\.me|telegram\.me)\/\S+$/i.test(u) || /^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(u)) {
    return `https://${u}`;
  }
  return null;
}

function extractColorHintAndStrip(raw: string): { cleaned: string; colorToken?: string } {
  let s = raw.trim();
  const m = s.match(/(?:^|\s|\||-|—|–)(blue|green|red|glass|frosted|primary|success|danger|آبی|سبز|قرمز|شیشه|مات|مشکی|🔵|🟢|🔴|🔘|🖤)\s*$/i);
  if (m) {
    s = s.slice(0, m.index).trim();
    return { cleaned: s, colorToken: m[1] };
  }
  return { cleaned: s };
}

function parseStudioButtonsInput(raw: string, startIdx = 0): StudioButtonItem[] {
  const normalizedRaw = String(raw || '')
    .replace(/[｜¦]/g, '|')
    .replace(/\u200c/g, ' ');
  const lines = normalizedRaw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: StudioButtonItem[] = [];
  let rowIdx = 0;
  let colorCounter = startIdx;

  const tryParseTypedPayload = (title: string, payloadRaw: string, colorToken: string | undefined, rowIndex: number): StudioButtonItem | null => {
    const p = payloadRaw.trim();
    if (/^copy:/i.test(p)) {
      const val = p.slice(5).trim();
      if (!val) return null;
      return { text: title.slice(0, 64), url: val.slice(0, 256), type: 'copy', color: normalizeStudioColorToken(colorToken, colorCounter++), row: rowIndex };
    }
    if (/^alert:/i.test(p)) {
      const val = p.slice(6).trim();
      if (!val) return null;
      return { text: title.slice(0, 64), url: val.slice(0, 200), type: 'alert', color: normalizeStudioColorToken(colorToken, colorCounter++), row: rowIndex };
    }
    if (/^webapp:/i.test(p)) {
      const val = normalizeStudioButtonUrl(p.slice(7).trim());
      if (!val) return null;
      return { text: title.slice(0, 64), url: val, type: 'webapp', color: normalizeStudioColorToken(colorToken, colorCounter++), row: rowIndex };
    }
    if (/^inline:/i.test(p)) {
      const val = p.slice(7).trim();
      return { text: title.slice(0, 64), url: val, type: 'inline', color: normalizeStudioColorToken(colorToken, colorCounter++), row: rowIndex };
    }
    return null;
  };

  const tryParseSingleSegment = (segRaw: string, rowIndex: number): StudioButtonItem | null => {
    let seg = segRaw.trim();
    if (!seg) return null;

    // 1) Markdown link: [Text](https://...)
    const mdMatch = seg.match(/^\[([^\]]+)\]\(([^)]+)\)(.*)$/);
    if (mdMatch) {
      const typed = tryParseTypedPayload(mdMatch[1].trim(), mdMatch[2].trim(), extractColorHintAndStrip(mdMatch[3] || '').colorToken, rowIndex);
      if (typed) return typed;
      const url = normalizeStudioButtonUrl(mdMatch[2]);
      if (url) {
        const hint = extractColorHintAndStrip(mdMatch[3] || '');
        return {
          text: mdMatch[1].trim().slice(0, 64) || 'لینک',
          url,
          type: 'url',
          color: normalizeStudioColorToken(hint.colorToken, colorCounter++),
          row: rowIndex,
        };
      }
    }

    // 2) Pipe or custom separator (| , -> , => , — , – , -)
    let parts: string[] = [];
    if (seg.includes('|')) {
      parts = seg.split('|').map((p) => p.trim()).filter(Boolean);
    } else if (/\s*(?:=>|->|—|–)\s*/.test(seg)) {
      parts = seg.split(/\s*(?:=>|->|—|–)\s*/).map((p) => p.trim()).filter(Boolean);
    } else if (/\s+-\s+/.test(seg)) {
      parts = seg.split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
    }

    if (parts.length >= 2) {
      let colorToken = parts[2];
      let urlCandidate = parts[1];
      let titleCandidate = parts[0];
      if (!colorToken) {
        const tailHint = extractColorHintAndStrip(urlCandidate);
        if (tailHint.colorToken) {
          urlCandidate = tailHint.cleaned;
          colorToken = tailHint.colorToken;
        }
      }
      const typed = tryParseTypedPayload(titleCandidate, urlCandidate, colorToken, rowIndex);
      if (typed) return typed;

      let resolvedUrl = normalizeStudioButtonUrl(urlCandidate);
      if (!resolvedUrl && normalizeStudioButtonUrl(titleCandidate)) {
        resolvedUrl = normalizeStudioButtonUrl(titleCandidate);
        titleCandidate = urlCandidate;
      }
      if (resolvedUrl) {
        return {
          text: (titleCandidate || resolvedUrl.replace(/^https?:\/\/(t\.me\/)?/i, '')).slice(0, 64),
          url: resolvedUrl,
          type: 'url',
          color: normalizeStudioColorToken(colorToken, colorCounter++),
          row: rowIndex,
        };
      }
    }

    // 3) Find any URL or @username inside the segment
    const hint = extractColorHintAndStrip(seg);
    seg = hint.cleaned;
    const urlMatch = seg.match(/(https?:\/\/\S+|tg:\/\/\S+|(?:t\.me|telegram\.me)\/\S+|@[A-Za-z][A-Za-z0-9_]{3,31}|[a-z0-9.-]+\.[a-z]{2,}(?:\/\S*)?)/i);
    if (urlMatch) {
      const resolvedUrl = normalizeStudioButtonUrl(urlMatch[1]);
      if (resolvedUrl) {
        const leftoverTitle = seg
          .replace(urlMatch[0], '')
          .replace(/^[\s:|\-—–]+|[\s:|\-—–]+$/g, '')
          .trim();
        const fallbackName = resolvedUrl.replace(/^https?:\/\/(t\.me\/)?/i, '').replace(/\/.*$/, '') || 'لینک';
        return {
          text: (leftoverTitle || fallbackName).slice(0, 64),
          url: resolvedUrl,
          type: 'url',
          color: normalizeStudioColorToken(hint.colorToken, colorCounter++),
          row: rowIndex,
        };
      }
    }

    return null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes('&&')) {
      const segments = line.split('&&').map((s) => s.trim()).filter(Boolean);
      let added = false;
      for (const seg of segments) {
        const parsed = tryParseSingleSegment(seg, rowIdx);
        if (parsed) {
          items.push(parsed);
          added = true;
        }
      }
      if (added) rowIdx += 1;
      continue;
    }

    const single = tryParseSingleSegment(line, rowIdx);
    if (single) {
      items.push(single);
      rowIdx += 1;
      continue;
    }

    if (i + 1 < lines.length) {
      const nextLineParsed = tryParseSingleSegment(lines[i + 1], rowIdx);
      if (nextLineParsed && !normalizeStudioButtonUrl(line)) {
        const colorCheck = extractColorHintAndStrip(lines[i + 1]);
        items.push({
          text: line.slice(0, 64),
          url: nextLineParsed.url,
          type: nextLineParsed.type || 'url',
          color: normalizeStudioColorToken(colorCheck.colorToken, colorCounter - 1),
          row: rowIdx,
        });
        rowIdx += 1;
        i += 1;
      }
    }
  }

  return items;
}

function buildStudioSingleInlineBtn(
  b: StudioButtonItem,
  idx: number,
  assetId: string,
  forwardSafe: boolean
): TgInlineButton | null {
  const rawStyle = b.color;
  const resolvedStyle: TgButtonStyle =
    rawStyle === 'success' || rawStyle === 'danger' || rawStyle === 'primary'
      ? rawStyle
      : idx % 3 === 0
      ? 'primary'
      : idx % 3 === 1
      ? 'success'
      : 'danger';
  const styleProp: { style: TgButtonStyle } = { style: resolvedStyle };
  const kind = b.type || 'url';
  if (kind === 'copy') {
    return { text: b.text, copy_text: { text: b.url.slice(0, 256) }, ...styleProp };
  }
  if (kind === 'alert') {
    if (forwardSafe) {
      return null;
    }
    return { text: b.text, callback_data: `cmenu:post_alert:${assetId}:${idx}`, ...styleProp };
  }
  if (kind === 'webapp') {
    const safeUrl = normalizeStudioButtonUrl(b.url) || b.url;
    if (safeUrl.startsWith('https://') && !forwardSafe) {
      return { text: b.text, web_app: { url: safeUrl }, ...styleProp };
    }
    return { text: b.text, url: safeUrl, ...styleProp };
  }
  if (kind === 'inline') {
    if (forwardSafe) return null;
    return {
      text: b.text,
      switch_inline_query_chosen_chat: {
        query: b.url || (assetId !== 'preview' ? `post_${assetId}` : ''),
        allow_user_chats: true,
        allow_bot_chats: true,
        allow_group_chats: true,
        allow_channel_chats: true,
      },
      ...styleProp,
    };
  }
  const url = normalizeStudioButtonUrl(b.url) || b.url;
  return { text: b.text, url, ...styleProp };
}

function buildStudioReplyMarkup(
  draft: ChannelPostDraft,
  assetId = 'preview',
  reactionsMap?: Record<string, string[]>,
  forceForwardSafe = false
): { inline_keyboard: TgInlineButton[][] } | undefined {
  const isForwardSafe = forceForwardSafe || Boolean(draft.forwardSafeMode);
  const rows: TgInlineButton[][] = [];
  if (!isForwardSafe && draft.reactionsEnabled && draft.reactionEmojis.length > 0) {
    rows.push(
      draft.reactionEmojis.slice(0, 5).map((emoji, idx) => {
        const count = Array.isArray(reactionsMap?.[emoji]) ? reactionsMap![emoji].length : 0;
        const reactStyle: TgButtonStyle = idx % 3 === 0 ? 'danger' : idx % 3 === 1 ? 'primary' : 'success';
        return {
          text: `${emoji} ${count}`,
          callback_data: `cmenu:post_react:${emoji}:${assetId}`,
          style: reactStyle,
        };
      })
    );
  }

  const btns = draft.buttons || [];
  if (btns.length > 0) {
    const mapped = btns
      .map((b, idx) => ({ btn: buildStudioSingleInlineBtn(b, idx, assetId, isForwardSafe), raw: b, idx }))
      .filter((x): x is { btn: TgInlineButton; raw: StudioButtonItem; idx: number } => Boolean(x.btn));

    if (draft.layout === 'col1') {
      for (const item of mapped) {
        rows.push([item.btn]);
      }
    } else if (draft.layout === 'grid3') {
      for (let i = 0; i < mapped.length; i += 3) {
        rows.push(mapped.slice(i, i + 3).map((m) => m.btn));
      }
    } else if (draft.layout === 'hero_top') {
      if (mapped.length > 0) {
        rows.push([mapped[0].btn]);
        for (let i = 1; i < mapped.length; i += 2) {
          rows.push(mapped.slice(i, i + 2).map((m) => m.btn));
        }
      }
    } else if (draft.layout === 'pomp_vip') {
      if (mapped.length <= 2) {
        rows.push(mapped.map((m) => m.btn));
      } else if (mapped.length === 3) {
        rows.push([mapped[0].btn]);
        rows.push([mapped[1].btn, mapped[2].btn]);
      } else {
        rows.push([mapped[0].btn]);
        const middle = mapped.slice(1, mapped.length - 1);
        for (let i = 0; i < middle.length; i += 2) {
          if (middle.length - i === 3) {
            rows.push(middle.slice(i, i + 3).map((m) => m.btn));
            break;
          }
          rows.push(middle.slice(i, i + 2).map((m) => m.btn));
        }
        rows.push([mapped[mapped.length - 1].btn]);
      }
    } else if (draft.layout === 'diamond') {
      const pattern = [1, 2, 3, 2, 1];
      let cursor = 0;
      let pIdx = 0;
      while (cursor < mapped.length) {
        const take = pattern[pIdx % pattern.length];
        rows.push(mapped.slice(cursor, cursor + take).map((m) => m.btn));
        cursor += take;
        pIdx += 1;
      }
    } else if (draft.layout === 'full_last') {
      const rest = mapped.slice(0, mapped.length - 1);
      const last = mapped[mapped.length - 1];
      for (let i = 0; i < rest.length; i += 2) {
        rows.push(rest.slice(i, i + 2).map((m) => m.btn));
      }
      if (last) {
        rows.push([last.btn]);
      }
    } else if (draft.layout === 'custom') {
      const rowGroups = new Map<number, TgInlineButton[]>();
      mapped.forEach((item, i) => {
        const r = typeof item.raw.row === 'number' ? item.raw.row : Math.floor(i / 2);
        const arr = rowGroups.get(r) || [];
        arr.push(item.btn);
        rowGroups.set(r, arr);
      });
      for (const grp of rowGroups.values()) {
        rows.push(grp);
      }
    } else {
      for (let i = 0; i < mapped.length; i += 2) {
        rows.push(mapped.slice(i, i + 2).map((m) => m.btn));
      }
    }
  }

  if (!isForwardSafe && draft.includeInlineShareBtn && assetId && assetId !== 'preview') {
    rows.push([
      {
        text: '🚀 ارسال با دکمه به گپ و پیوی',
        switch_inline_query_chosen_chat: {
          query: `post_${assetId}`,
          allow_user_chats: true,
          allow_bot_chats: true,
          allow_group_chats: true,
          allow_channel_chats: true,
        },
        style: 'success',
      },
    ]);
  }

  return rows.length > 0 ? { inline_keyboard: rows } : undefined;
}

function resolveStudioEffectiveCaption(draft: ChannelPostDraft): string {
  if (draft.caption && !draft.eduTitle && !draft.headerText && !draft.eduDescription && !draft.eduTags && !draft.addFooter) {
    return draft.caption;
  }
  const parts: string[] = [];
  if (draft.headerText) {
    parts.push(draft.headerText, '');
  }
  if (draft.eduTitle) {
    parts.push(`📚 <b>${draft.eduTitle}</b>`, '━━━━━━━━━━━━━━━━━━━━━━');
  }
  const mainBody = draft.caption || (!draft.eduTitle ? '✨ <b>پست آماده مرکز نشر شیشه‌ای پمپ‌نت</b>' : '');
  if (mainBody) {
    parts.push(mainBody);
  }
  if (draft.eduDescription) {
    parts.push('', `📝 <b>توضیحات تکمیلی:</b>\n<blockquote expandable>${draft.eduDescription}</blockquote>`);
  }
  if (draft.eduTags) {
    const cleanTags = draft.eduTags
      .split(/[\s,،]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith('#') ? t : `#${t}`))
      .join(' ');
    if (cleanTags) parts.push('', cleanTags);
  }
  const base = parts.join('\n').trim();
  if (draft.addFooter) {
    if (draft.footerText) {
      if (!base.includes(draft.footerText)) {
        return `${base}\n\n${draft.footerText}`;
      }
    } else if (draft.channelId) {
      const sig = draft.channelId.startsWith('@') ? draft.channelId : (draft.channelTitle || draft.channelId);
      if (!base.includes(sig)) {
        return `${base}\n\n📣 ${sig}`;
      }
    }
  }
  return base;
}

async function sendStudioDraftMessage(
  token: string,
  targetChatId: string | number,
  draft: ChannelPostDraft,
  assetId = 'preview',
  reactionsMap?: Record<string, string[]>,
  options?: { forceForwardSafe?: boolean; withEffect?: boolean }
) {
  const reply_markup = buildStudioReplyMarkup(draft, assetId, reactionsMap, Boolean(options?.forceForwardSafe));
  const caption = resolveStudioEffectiveCaption(draft);
  const effectEntry = options?.withEffect && draft.messageEffectKey ? STUDIO_EFFECT_IDS[draft.messageEffectKey] : undefined;
  const extraOpts: Record<string, unknown> = {
    ...(draft.silent ? { disable_notification: true } : {}),
    ...(draft.protectContent ? { protect_content: true } : {}),
    ...(effectEntry ? { message_effect_id: effectEntry.id } : {}),
    ...(reply_markup ? { reply_markup } : {}),
  };
  const spoilerOpt = draft.spoiler ? { has_spoiler: true } : {};
  const aboveMediaOpt = draft.showCaptionAboveMedia ? { show_caption_above_media: true } : {};

  const dispatch = async (useHtml: boolean) => {
    const parsePart = useHtml ? { parse_mode: 'HTML' } : {};
    if (draft.mediaType === 'photo' && draft.fileId) {
      return telegramApi<{ message_id: number }>(token, 'sendPhoto', { chat_id: targetChatId, photo: draft.fileId, caption, ...parsePart, ...spoilerOpt, ...aboveMediaOpt, ...extraOpts });
    }
    if (draft.mediaType === 'video' && draft.fileId) {
      return telegramApi<{ message_id: number }>(token, 'sendVideo', { chat_id: targetChatId, video: draft.fileId, caption, ...parsePart, ...spoilerOpt, ...aboveMediaOpt, ...extraOpts });
    }
    if (draft.mediaType === 'video_note' && draft.fileId) {
      return telegramApi<{ message_id: number }>(token, 'sendVideoNote', { chat_id: targetChatId, video_note: draft.fileId, ...extraOpts });
    }
    if (draft.mediaType === 'document' && draft.fileId) {
      return telegramApi<{ message_id: number }>(token, 'sendDocument', { chat_id: targetChatId, document: draft.fileId, caption, ...parsePart, ...extraOpts });
    }
    if (draft.mediaType === 'audio' && draft.fileId) {
      return telegramApi<{ message_id: number }>(token, 'sendAudio', { chat_id: targetChatId, audio: draft.fileId, caption, ...parsePart, ...extraOpts });
    }
    if (draft.mediaType === 'animation' && draft.fileId) {
      return telegramApi<{ message_id: number }>(token, 'sendAnimation', { chat_id: targetChatId, animation: draft.fileId, caption, ...parsePart, ...spoilerOpt, ...aboveMediaOpt, ...extraOpts });
    }
    if (draft.mediaType === 'voice' && draft.fileId) {
      return telegramApi<{ message_id: number }>(token, 'sendVoice', { chat_id: targetChatId, voice: draft.fileId, caption, ...parsePart, ...extraOpts });
    }
    if (draft.mediaType === 'sticker' && draft.fileId) {
      return telegramApi<{ message_id: number }>(token, 'sendSticker', { chat_id: targetChatId, sticker: draft.fileId, ...extraOpts });
    }
    return telegramApi<{ message_id: number }>(token, 'sendMessage', {
      chat_id: targetChatId,
      text: caption,
      ...parsePart,
      disable_web_page_preview: Boolean(draft.disableLinkPreview),
      ...extraOpts,
    });
  };

  let res = await dispatch(true);
  if (!res.ok && res.error_code === 400 && String(res.description || '').toLowerCase().includes('parse entities')) {
    res = await dispatch(false);
  }
  return res;
}

async function handleTelegramInlineQuery(
  token: string,
  botId: string | null,
  inlineQuery: NonNullable<TelegramUpdate['inline_query']>
): Promise<void> {
  const iqId = inlineQuery.id;
  const rawQ = (inlineQuery.query || '').trim();
  const cleanQ = rawQ.replace(/^post_/i, '').trim();

  const liveResults: Array<Record<string, unknown>> = [];
  if (rawQ && !/^post_/i.test(rawQ) && (rawQ.includes('|') || rawQ.includes('&&'))) {
    const segments = rawQ.split('&&').map((s) => s.trim()).filter(Boolean);
    const captionText = segments[0]?.split('|')[0]?.trim() || rawQ;
    const btnSource = segments.length > 1 ? segments.slice(1).join('\n') : rawQ.split('|').slice(1).join(' | ');
    const parsedLiveBtns = btnSource ? parseStudioButtonsInput(btnSource) : [];
    if (parsedLiveBtns.length > 0) {
      const liveDraft: ChannelPostDraft = {
        channelId: '',
        mediaType: 'text',
        fileId: '',
        caption: captionText,
        buttons: parsedLiveBtns,
        layout: 'grid2',
        reactionsEnabled: false,
        reactionEmojis: [],
        forwardSafeMode: true,
      };
      const liveMarkup = buildStudioReplyMarkup(liveDraft, 'preview', undefined, true);
      liveResults.push({
        type: 'article',
        id: `live_${Date.now()}`,
        title: `⚡ ارسال فوری پست شیشه‌ای (${parsedLiveBtns.length} دکمه)`,
        description: captionText.slice(0, 80),
        input_message_content: {
          message_text: captionText,
          parse_mode: 'HTML',
        },
        ...(liveMarkup ? { reply_markup: liveMarkup } : {}),
      });
    }
  }

  let assets: Array<{ id: string; bot_id: string; key_name: string; content_text: string; meta_json: string }> = [];
  try {
    if (cleanQ) {
      assets = db
        .prepare(
          `SELECT id, bot_id, key_name, content_text, meta_json FROM bot_assets 
           WHERE asset_type IN ('channel_post', 'tutorial_lesson') 
             ${botId ? 'AND bot_id = ?' : ''}
             AND (id = ? OR id LIKE ? OR key_name LIKE ? OR content_text LIKE ?)
           ORDER BY created_at DESC LIMIT 12`
        )
        .all(...(botId ? [botId] : []), cleanQ, `${cleanQ}%`, `%${cleanQ}%`, `%${cleanQ}%`) as typeof assets;
    } else {
      assets = db
        .prepare(
          `SELECT id, bot_id, key_name, content_text, meta_json FROM bot_assets 
           WHERE asset_type IN ('channel_post', 'tutorial_lesson')
           ${botId ? 'AND bot_id = ?' : ''}
           ORDER BY created_at DESC LIMIT 12`
        )
        .all(...(botId ? [botId] : [])) as typeof assets;
    }
  } catch {
    assets = [];
  }

  if (assets.length === 0 && liveResults.length === 0) {
    await telegramApi(token, 'answerInlineQuery', {
      inline_query_id: iqId,
      results: [
        {
          type: 'article',
          id: 'no_post',
          title: '📢 پست شیشه‌ای ذخیره شده یافت نشد (یا با | دکمه بسازید)',
          description: 'مثال: سلام | ورود به کانال | https://t.me/channel | green',
          input_message_content: {
            message_text: '📢 <b>هیچ پست شیشه‌ای یافت نشد.</b>\nمی‌توانید در مرکز نشر شیشه‌ای پست بسازید یا به شکل <code>متن | نام دکمه | لینک | green</code> بنویسید.',
            parse_mode: 'HTML',
          },
        },
      ],
      cache_time: 2,
      is_personal: true,
    });
    return;
  }

  const assetResults = assets.map((asset) => {
    let meta: { draft?: ChannelPostDraft; reactions?: Record<string, string[]> } = {};
    try {
      meta = JSON.parse(asset.meta_json || '{}') as typeof meta;
    } catch {
      meta = {};
    }
    const draft = meta.draft || (meta as unknown as ChannelPostDraft);
    const caption = resolveStudioEffectiveCaption(draft) || asset.content_text || '✨ پست شیشه‌ای کانال';
    const markup = buildStudioReplyMarkup(draft, asset.id, meta.reactions);
    const markupPart = markup ? { reply_markup: markup } : {};
    const title = asset.key_name || 'پست شیشه‌ای کانال';

    if (draft.mediaType === 'photo' && draft.fileId) {
      return {
        type: 'photo',
        id: asset.id,
        photo_file_id: draft.fileId,
        title,
        caption,
        parse_mode: 'HTML',
        ...markupPart,
      };
    }
    if (draft.mediaType === 'video' && draft.fileId) {
      return {
        type: 'video',
        id: asset.id,
        video_file_id: draft.fileId,
        title,
        caption,
        parse_mode: 'HTML',
        ...markupPart,
      };
    }
    if (draft.mediaType === 'document' && draft.fileId) {
      return {
        type: 'document',
        id: asset.id,
        document_file_id: draft.fileId,
        title,
        caption,
        parse_mode: 'HTML',
        ...markupPart,
      };
    }
    if (draft.mediaType === 'audio' && draft.fileId) {
      return {
        type: 'audio',
        id: asset.id,
        audio_file_id: draft.fileId,
        caption,
        parse_mode: 'HTML',
        ...markupPart,
      };
    }
    if (draft.mediaType === 'animation' && draft.fileId) {
      return {
        type: 'mpeg4_gif',
        id: asset.id,
        mpeg4_file_id: draft.fileId,
        title,
        caption,
        parse_mode: 'HTML',
        ...markupPart,
      };
    }
    if (draft.mediaType === 'voice' && draft.fileId) {
      return {
        type: 'voice',
        id: asset.id,
        voice_file_id: draft.fileId,
        title,
        caption,
        parse_mode: 'HTML',
        ...markupPart,
      };
    }
    if (draft.mediaType === 'sticker' && draft.fileId) {
      return {
        type: 'sticker',
        id: asset.id,
        sticker_file_id: draft.fileId,
        ...markupPart,
      };
    }

    return {
      type: 'article',
      id: asset.id,
      title,
      description: caption.replace(/<[^>]+>/g, '').slice(0, 100),
      input_message_content: {
        message_text: caption,
        parse_mode: 'HTML',
        disable_web_page_preview: Boolean(draft.disableLinkPreview),
      },
      ...markupPart,
    };
  });

  await telegramApi(token, 'answerInlineQuery', {
    inline_query_id: iqId,
    results: [...liveResults, ...assetResults].slice(0, 15),
    cache_time: 2,
    is_personal: true,
  });
}

function buildStudioPanelPayload(draft: ChannelPostDraft, shopName: string, botId?: string) {
  const colorLabel = (c: StudioButtonColor) =>
    c === 'success' ? '🟢 سبز' : c === 'danger' ? '🔴 قرمز' : '🔵 آبی';
  const kindLabel = (t?: StudioButtonKind) =>
    t === 'copy' ? '📋' : t === 'alert' ? '💬' : t === 'webapp' ? '📱' : t === 'inline' ? '🚀' : '🔗';
  const mediaLabelMap: Record<ChannelPostDraft['mediaType'], string> = {
    photo: '🖼 تصویر تنظیم‌شده',
    video: '🎬 ویدیو تنظیم‌شده',
    video_note: '⭕️ ویدیو دایره‌ای',
    document: '📎 فایل تنظیم‌شده',
    audio: '🎵 موزیک / صدا',
    animation: '🎞 گیف / انیمیشن',
    voice: '🎙 ویس تلگرامی',
    sticker: '🎭 استیکر',
    text: '📝 پست متنی',
  };
  const mediaLabel = mediaLabelMap[draft.mediaType] || '📝 پست متنی';
  const btnPreviewLines =
    draft.buttons.length === 0
      ? ['• هنوز دکمه رنگی اضافه نشده است.']
      : draft.buttons.map(
          (b, i) => `${i + 1}. [${colorLabel(b.color)} ${kindLabel(b.type)}] <b>${b.text}</b> → <code>${b.url.slice(0, 34)}</code>`
        );

  const layoutLabel = STUDIO_LAYOUT_LABELS[draft.layout] || '👑 اختصاصی پمپ‌نت';
  const activeFlags: string[] = [];
  if (draft.reactionsEnabled) activeFlags.push(`❤️ واکنش (${draft.reactionEmojis.slice(0, 3).join('')})`);
  if (draft.forwardSafeMode) activeFlags.push('🕊 ضدحذف‌فوروارد');
  if (draft.silent) activeFlags.push('🔕 بی‌صدا');
  if (draft.protectContent) activeFlags.push('🔒 ضدفوروارد');
  if (draft.autoPin) activeFlags.push('📌 سنجاق خودکار');
  if (draft.spoiler) activeFlags.push('🫣 اسپویلر');
  if (draft.showCaptionAboveMedia) activeFlags.push('🔝 متن بالا');
  if (draft.addFooter) activeFlags.push('✍️ امضا');
  if (draft.disableLinkPreview) activeFlags.push('🔗 پیش‌نمایش مخفی');
  if (draft.messageEffectKey) activeFlags.push(`✨ ${STUDIO_EFFECT_IDS[draft.messageEffectKey]?.label || ''}`);
  if (draft.autoDeleteMinutes) activeFlags.push(`⏳ حذف ${draft.autoDeleteMinutes}د`);

  const rows: TgInlineButton[][] = [
    [
      { text: `🔵 📣 مقصد: ${draft.channelTitle || draft.channelId || 'تنظیم'}`, callback_data: 'cmenu:studio_channel', style: 'primary' },
      { text: '🟢 🖼 مدیا و کپشن', callback_data: 'cmenu:studio_media', style: 'success' },
    ],
    [
      { text: `🔴 🧩 دکمه‌ها (${draft.buttons.length})`, callback_data: 'cmenu:studio_buttons', style: 'danger' },
      { text: '🔵 📐 چیدمان خاص', callback_data: 'cmenu:studio_layout', style: 'primary' },
    ],
    [
      { text: '🟢 👑 قالب رسمی POMP NET (۸ دکمه رنگارنگ من)', callback_data: 'cmenu:studio_preset:pompnet_official', style: 'success' },
    ],
    [
      { text: '🔵 🎨 قالب‌های آماده من', callback_data: 'cmenu:studio_sample_menu', style: 'primary' },
      { text: '🔴 🧠 متن و هوش مصنوعی', callback_data: 'cmenu:studio_ai_text_hub', style: 'danger' },
    ],
    [
      { text: '🔴 ⚙️ تنظیمات و افکت پست', callback_data: 'cmenu:studio_settings_panel', style: 'danger' },
      { text: '🟢 ⏰ زمان‌بندی و دائمی', callback_data: 'cmenu:studio_schedule_hub', style: 'success' },
    ],
    [
      { text: '🔵 👁 پیش‌نمایش زنده', callback_data: 'cmenu:studio_preview', style: 'primary' },
      { text: '🟢 🕊 ارسال به گپ و پیوی', callback_data: 'cmenu:studio_share_hub', style: 'success' },
    ],
    [
      { text: '🟢 🚀 انتشار مستقیم و فوری', callback_data: 'cmenu:studio_publish', style: 'success' },
    ],
    [
      { text: '🔵 🧰 ابزار مدیریت و آمار', callback_data: 'cmenu:studio_chan_tools', style: 'primary' },
      { text: '🔴 🗑 پاک‌کردن پیش‌نویس', callback_data: 'cmenu:studio_clear', style: 'danger' },
    ],
  ];
  if (draft.lastMessageId && draft.lastChannelId) {
    rows.push([
      { text: '🔵 ✏️ ویرایش پست اخیر', callback_data: 'cmenu:studio_edit_last', style: 'primary' },
      { text: '🟢 📌 سنجاق', callback_data: 'cmenu:studio_pin_last', style: 'success' },
      { text: '🔴 🗑 حذف پست', callback_data: 'cmenu:studio_del_last', style: 'danger' },
    ]);
  }
  if (botId) {
    const miniAppUrl = buildSiteUrl({ miniapp: botId });
    if (miniAppUrl.startsWith('https://')) {
      rows.push([{ text: '🟣 📱 پنل تمام‌رنگی آیفونی (مینی‌اپ)', web_app: { url: miniAppUrl }, style: 'primary' }]);
    }
  }
  rows.push([{ text: '🔵 🏠 بازگشت به منوی اصلی', callback_data: 'cmenu:home', style: 'primary' }]);

  const cleanCaptionPreview = (draft.caption || '').trim();

  return {
    text: [
      `👑 <b>مرکز فرماندهی و نشر شیشه‌ای — ${shopName}</b>`,
      '━━━━━━━━━━━━━━━━━━━━━━',
      `📣 <b>مقصد:</b> <code>${draft.channelId || 'تنظیم‌نشده'}</code>${draft.channelTitle ? ` (${draft.channelTitle})` : ''}`,
      `🎞 <b>رسانه:</b> ${mediaLabel}  |  📐 <b>چیدمان:</b> ${layoutLabel}`,
      draft.eduTitle ? `📚 <b>عنوان:</b> ${draft.eduTitle}` : '',
      cleanCaptionPreview
        ? `📝 <b>متن پست (عین متن شما):</b>\n<pre>${cleanCaptionPreview.slice(0, 150)}${cleanCaptionPreview.length > 150 ? '…' : ''}</pre>`
        : '📝 <b>متن پست:</b> <i>هنوز متنی ثبت نشده</i>',
      activeFlags.length > 0 ? `⚡️ <b>قابلیت‌های فعال:</b> ${activeFlags.join(' · ')}` : '',
      '',
      '🧩 <b>دکمه‌های تمام‌رنگی فعلی:</b>',
      ...btnPreviewLines.slice(0, 10),
    ]
      .filter(Boolean)
      .join('\n'),
    reply_markup: { inline_keyboard: rows },
  };
}

function buildStudioSettingsPayload(draft: ChannelPostDraft) {
  return {
    text: [
      '⚙️ <b>تنظیمات پیشرفته، واکنش‌ها و افکت پست</b>',
      '━━━━━━━━━━━━━━━━━━━━━━',
      'هر گزینه را برای روشن (🟢) یا خاموش (🔴/🔵) لمس کنید:',
    ].join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: `❤️ واکنش زنده: ${draft.reactionsEnabled ? '🟢' : '⚪️'}`, callback_data: 'cmenu:studio_react_toggle:s', style: draft.reactionsEnabled ? ('success' as const) : ('primary' as const) },
          { text: `😀 ایموجی (${draft.reactionEmojis.slice(0, 3).join('')})`, callback_data: 'cmenu:studio_react_emojis', style: 'danger' as const },
        ],
        [
          { text: `🕊 ضدحذف‌فوروارد: ${draft.forwardSafeMode ? '🟢' : '⚪️'}`, callback_data: 'cmenu:studio_opt:fwdsafe:s', style: draft.forwardSafeMode ? ('success' as const) : ('primary' as const) },
          { text: `🔕 ارسال بی‌صدا: ${draft.silent ? '🟢' : '⚪️'}`, callback_data: 'cmenu:studio_opt:silent:s', style: draft.silent ? ('success' as const) : ('danger' as const) },
        ],
        [
          { text: `🔒 ضدفوروارد کانال: ${draft.protectContent ? '🟢' : '⚪️'}`, callback_data: 'cmenu:studio_opt:protect:s', style: draft.protectContent ? ('success' as const) : ('danger' as const) },
          { text: `📌 سنجاق خودکار: ${draft.autoPin ? '🟢' : '⚪️'}`, callback_data: 'cmenu:studio_opt:pin:s', style: draft.autoPin ? ('success' as const) : ('primary' as const) },
        ],
        [
          { text: `🫣 اسپویلر مدیا: ${draft.spoiler ? '🟢' : '⚪️'}`, callback_data: 'cmenu:studio_opt:spoiler:s', style: draft.spoiler ? ('success' as const) : ('primary' as const) },
          { text: `🔝 متن بالای مدیا: ${draft.showCaptionAboveMedia ? '🟢' : '⚪️'}`, callback_data: 'cmenu:studio_opt:abovemedia:s', style: draft.showCaptionAboveMedia ? ('success' as const) : ('danger' as const) },
        ],
        [
          { text: `✍️ امضای فوتر: ${draft.addFooter ? '🟢' : '⚪️'}`, callback_data: 'cmenu:studio_opt:footer:s', style: draft.addFooter ? ('success' as const) : ('primary' as const) },
          { text: `🔗 پیش‌نمایش لینک: ${draft.disableLinkPreview ? '🔴 مخفی' : '🟢'}`, callback_data: 'cmenu:studio_opt:nopreview:s', style: draft.disableLinkPreview ? ('danger' as const) : ('success' as const) },
        ],
        [
          { text: `✨ افکت پیام: ${draft.messageEffectKey ? STUDIO_EFFECT_IDS[draft.messageEffectKey]?.label : 'ساده'}`, callback_data: 'cmenu:studio_effects', style: 'primary' as const },
          { text: `⏳ حذف خودکار${draft.autoDeleteMinutes ? ` (${draft.autoDeleteMinutes}د)` : ''}`, callback_data: 'cmenu:studio_autodel', style: 'danger' as const },
        ],
        [
          { text: '📥 کپی از پست فورواردی', callback_data: 'cmenu:studio_clone', style: 'primary' as const },
          { text: '📡 ارسال در همه کانال‌ها', callback_data: 'cmenu:studio_publish_all', style: 'success' as const },
        ],
        [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' as const }],
      ],
    },
  };
}

function toUnicodeFont(input: string, style: 'bold' | 'mono' | 'double' | 'script' = 'bold'): string {
  const digits =
    style === 'mono'
      ? '𝟶𝟷𝟸𝟹𝟺𝟻𝟼𝟽𝟾𝟿'
      : style === 'double'
      ? '𝟘𝟙𝟚𝟛𝟜𝟝𝟞𝟟𝟠𝟡'
      : '𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕𝟖𝟗';
  const upperOffset =
    style === 'mono' ? 0x1d670 : style === 'double' ? 0x1d538 : style === 'script' ? 0x1d4d0 : 0x1d400;
  const lowerOffset =
    style === 'mono' ? 0x1d68a : style === 'double' ? 0x1d552 : style === 'script' ? 0x1d4ea : 0x1d41a;
  return Array.from(input)
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 48 && code <= 57) return digits[code - 48];
      if (code >= 65 && code <= 90) return String.fromCodePoint(upperOffset + (code - 65));
      if (code >= 97 && code <= 122) return String.fromCodePoint(lowerOffset + (code - 97));
      return ch;
    })
    .join('');
}

function formatTehranClockParts(now = new Date()) {
  const time24 = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);
  const hhmm = time24.slice(0, 5);
  const dateFa = new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(now);
  const dateEn = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  }).format(now);
  return {
    time24,
    hhmm,
    timeStyled: toUnicodeFont(hhmm, 'bold'),
    fullStyled: toUnicodeFont(time24, 'mono'),
    dateFa,
    dateEn,
  };
}

function formatTehranClockBio(shopName: string): string {
  const { timeStyled } = formatTehranClockParts();
  const base = `⚡ ${shopName} | 🕰 ${timeStyled} تهران | مجموعه پمپ نت محمد`;
  return base.slice(0, 118);
}


async function downloadTelegramFileBase64(
  token: string,
  fileId: string
): Promise<{ ok: boolean; base64?: string; mimeType?: string; error?: string }> {
  try {
    const gf = await telegramApi<{ file_path?: string }>(token, 'getFile', { file_id: fileId });
    const filePath = gf.result?.file_path;
    if (!gf.ok || !filePath) {
      return { ok: false, error: gf.description || 'دریافت مسیر فایل از تلگرام ناموفق بود.' };
    }
    const cleanTok = token.trim();
    const fileUrl = cleanTok.endsWith('/test')
      ? `https://api.telegram.org/file/bot${cleanTok.slice(0, -5)}/test/${filePath}`
      : `https://api.telegram.org/file/bot${cleanTok}/${filePath}`;
    const res = await fetch(fileUrl, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const buf = Buffer.from(await res.arrayBuffer());
    const lower = filePath.toLowerCase();
    const mimeType = lower.endsWith('.png')
      ? 'image/png'
      : lower.endsWith('.webp')
      ? 'image/webp'
      : lower.endsWith('.oga') || lower.endsWith('.ogg')
      ? 'audio/ogg'
      : lower.endsWith('.mp3')
      ? 'audio/mpeg'
      : lower.endsWith('.wav')
      ? 'audio/wav'
      : lower.endsWith('.m4a')
      ? 'audio/mp4'
      : 'image/jpeg';
    return { ok: true, base64: buf.toString('base64'), mimeType };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Download error' };
  }
}

function generatePompnetPyrogramScript(botUsername: string): string {
  return `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MOHAMMAD POMPNET - Telegram Userbot (Self-Bot Engine)
Generated cleanly via @${botUsername} | مجموعه پمپ نت محمد
Install: pip install pyrogram tgcrypto pytz
Run:     API_ID=123456 API_HASH=your_hash python3 pompnet_selfbot.py
"""

import os
import asyncio
from datetime import datetime
import pytz
from pyrogram import Client, filters
from pyrogram.types import Message

API_ID = int(os.environ.get("API_ID", "0"))
API_HASH = os.environ.get("API_HASH", "")
SESSION_NAME = os.environ.get("POMPNET_SESSION", "pompnet_self")
TEHRAN_TZ = pytz.timezone("Asia/Tehran")

app = Client(SESSION_NAME, api_id=API_ID, api_hash=API_HASH)
STATE = {"clock_name": True, "anti_delete": True, "afk": False, "afk_text": "فعلاً آفلاین هستم، به‌زودی پاسخ می‌دهم."}
CACHE = {}

BOLD_DIGITS = str.maketrans("0123456789", "𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕𝟖𝟗")

def tehran_clock() -> str:
    return datetime.now(TEHRAN_TZ).strftime("%H:%M").translate(BOLD_DIGITS)

async def clock_updater():
    while True:
        try:
            if STATE["clock_name"]:
                me = await app.get_me()
                base = (me.first_name or "PompNet").split("|")[0].strip()
                await app.update_profile(first_name=f"{base} | {tehran_clock()}")
        except Exception:
            pass
        await asyncio.sleep(60)

@app.on_message(filters.me & filters.text)
async def self_commands(client: Client, msg: Message):
    txt = (msg.text or "").strip()
    if txt == ".ping":
        t0 = datetime.now()
        await msg.edit("⚡ <b>POMPNET SELF ONLINE</b>")
        ms = int((datetime.now() - t0).total_seconds() * 1000)
        await msg.edit(f"🏓 <b>Pong!</b> <code>{ms}ms</code>\\n🕰 تهران: <code>{tehran_clock()}</code>")
    elif txt == ".time":
        now = datetime.now(TEHRAN_TZ)
        await msg.edit(f"🕰 ساعت تهران: <b>{tehran_clock()}</b>\\n📅 {now.strftime('%Y-%m-%d %H:%M:%S')}")
    elif txt.startswith(".anim "):
        word = txt[6:].strip() or "MOHAMMAD POMPNET"
        acc = ""
        for ch in word[:32]:
            acc += ch
            await msg.edit(f"✨ <b>{acc}</b>")
            await asyncio.sleep(0.18)
    elif txt.startswith(".bold "):
        await msg.edit(f"<b>{txt[6:]}</b>")
    elif txt.startswith(".mono "):
        await msg.edit(f"<code>{txt[6:]}</code>")
    elif txt == ".clock on":
        STATE["clock_name"] = True
        await msg.edit("🟢 ساعت زنده روی اسم اکانت روشن شد.")
    elif txt == ".clock off":
        STATE["clock_name"] = False
        await msg.edit("🔴 ساعت زنده روی اسم اکانت خاموش شد.")
    elif txt.startswith(".afk "):
        STATE["afk"] = True
        STATE["afk_text"] = txt[5:].strip()
        await msg.edit(f"🌙 منشی AFK فعال شد:\\n{STATE['afk_text']}")
    elif txt == ".afk off":
        STATE["afk"] = False
        await msg.edit("☀️ منشی AFK غیرفعال شد.")

@app.on_message(filters.private & ~filters.me)
async def pm_guard(client: Client, msg: Message):
    CACHE[(msg.chat.id, msg.id)] = msg.text or msg.caption or "[رسانه]"
    if STATE["afk"]:
        await msg.reply(f"🤖 <i>پاسخ خودکار سلف پمپ‌نت:</i>\\n{STATE['afk_text']}")

@app.on_deleted_messages()
async def anti_delete_handler(client: Client, messages):
    if not STATE["anti_delete"]:
        return
    for m in messages:
        key = (m.chat.id if m.chat else 0, m.id)
        saved = CACHE.pop(key, None)
        if saved:
            await app.send_message("me", f"🛡 <b>پیام حذف‌شده شکار شد:</b>\\n{saved}")

async def main():
    await app.start()
    asyncio.create_task(clock_updater())
    print("MOHAMMAD POMPNET Self-Bot Started!")
    await asyncio.Event().wait()

if __name__ == "__main__":
    app.run(main())
`;
}

async function executeSelfDotCommand(params: {
  token: string;
  chatId: number | string;
  businessConnectionId?: string;
  text: string;
  shopName: string;
  botUsername: string;
}): Promise<void> {
  const { token, chatId, businessConnectionId, text, shopName, botUsername } = params;
  const trimmed = text.trim();
  const cmd = trimmed.split(/\s+/)[0].toLowerCase();
  const arg = trimmed.slice(cmd.length).trim();
  const bcPayload = businessConnectionId ? { business_connection_id: businessConnectionId } : {};

  if (cmd === '.ping') {
    const t0 = Date.now();
    const sent = await telegramApi<{ message_id: number }>(token, 'sendMessage', {
      chat_id: chatId,
      ...bcPayload,
      text: '⚡ در حال بررسی پینگ سلف‌بات...',
    });
    const rtt = Date.now() - t0;
    const { timeStyled } = formatTehranClockParts();
    const pingText = [
      `🏓 <b>PONG! — ${shopName} Self-Bot</b>`,
      '━━━━━━━━━━━━━━━━━━━━━━',
      `⚡ سرعت پاسخ سرور: <code>${rtt}ms</code>`,
      `🕰 ساعت زنده تهران: <b>${timeStyled}</b>`,
      `🟢 وضعیت موتور سلف: <b>آنلاین ۲۴ ساعته</b>`,
    ].join('\n');
    if (sent.ok && sent.result?.message_id && !businessConnectionId) {
      await telegramApi(token, 'editMessageText', {
        chat_id: chatId,
        message_id: sent.result.message_id,
        text: pingText,
        parse_mode: 'HTML',
      });
    } else {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        ...bcPayload,
        text: pingText,
        parse_mode: 'HTML',
      });
    }
    return;
  }

  if (cmd === '.time') {
    const clk = formatTehranClockParts();
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      ...bcPayload,
      text: [
        '🕰 <b>ساعت و تقویم زنده سلف‌بات (تهران)</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        `⏱ ساعت فونت‌دار: <code>${clk.timeStyled}</code>`,
        `📟 ساعت دیجیتال: <code>${clk.fullStyled}</code>`,
        `🇮🇷 تاریخ شمسی: <b>${clk.dateFa}</b>`,
        `🌍 تاریخ میلادی: <b>${clk.dateEn}</b>`,
      ].join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  if (cmd === '.info') {
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      ...bcPayload,
      text: [
        `⚡ <b>مشخصات سلف پیشرفته ${shopName}</b>`,
        '━━━━━━━━━━━━━━━━━━━━━━',
        `🤖 یوزرنیم: @${botUsername}`,
        `🛡 هسته: Telegram Business + Self Engine`,
        `🏷 مجموعه پمپ نت محمد`,
      ].join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  if (cmd === '.font') {
    const src = arg || 'MOHAMMAD POMPNET';
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      ...bcPayload,
      text: [
        '✨ <b>فونت‌های شیک سلف (لمس برای کپی):</b>',
        `• Bold: <code>${toUnicodeFont(src, 'bold')}</code>`,
        `• Mono: <code>${toUnicodeFont(src, 'mono')}</code>`,
        `• Double: <code>${toUnicodeFont(src, 'double')}</code>`,
        `• Script: <code>${toUnicodeFont(src, 'script')}</code>`,
        `• Frame: <code>꧁༺ ${src} ༻꧂</code>`,
      ].join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  if (cmd === '.bold') {
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      ...bcPayload,
      text: `<b>${arg || 'متن مورد نظر خود را بعد از .bold بنویسید'}</b>`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (cmd === '.mono') {
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      ...bcPayload,
      text: `<code>${arg || 'متن مورد نظر خود را بعد از .mono بنویسید'}</code>`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (cmd === '.hash') {
    const src = arg || 'pompnet';
    const sha256 = crypto.createHash('sha256').update(src).digest('hex');
    const md5 = crypto.createHash('md5').update(src).digest('hex');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      ...bcPayload,
      text: `🔐 <b>Hash خروجی:</b>\n• SHA-256:\n<code>${sha256}</code>\n• MD5:\n<code>${md5}</code>`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (cmd === '.base64') {
    const src = arg || 'MOHAMMAD POMPNET';
    const b64 = Buffer.from(src, 'utf8').toString('base64');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      ...bcPayload,
      text: `🔢 <b>Base64:</b>\n<code>${b64}</code>`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (cmd === '.anim') {
    const phrase = (arg || '⚡ MOHAMMAD POMPNET ⚡').slice(0, 42);
    const frames = [
      `⌛️ <code>${phrase.slice(0, Math.max(2, Math.floor(phrase.length * 0.25)))}...</code>`,
      `⚡️ <code>${phrase.slice(0, Math.max(4, Math.floor(phrase.length * 0.55)))}...</code>`,
      `🔥 <b>${phrase}</b>`,
      `✨ <b>꧁༺ ${phrase} ༻꧂</b>`,
    ];
    const sent = await telegramApi<{ message_id: number }>(token, 'sendMessage', {
      chat_id: chatId,
      ...bcPayload,
      text: frames[0],
      parse_mode: 'HTML',
    });
    if (sent.ok && sent.result?.message_id && !businessConnectionId) {
      for (let i = 1; i < frames.length; i += 1) {
        await new Promise((r) => setTimeout(r, 420));
        await telegramApi(token, 'editMessageText', {
          chat_id: chatId,
          message_id: sent.result.message_id,
          text: frames[i],
          parse_mode: 'HTML',
        });
      }
    }
    return;
  }

  if (cmd === '.qr') {
    if (!arg) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, ...bcPayload, text: 'مثال: <code>.qr https://t.me/PompnetemailBot</code>', parse_mode: 'HTML' });
      return;
    }
    await telegramApi(token, 'sendPhoto', {
      chat_id: chatId,
      ...bcPayload,
      photo: `https://api.qrserver.com/v1/create-qr-code/?size=460x460&data=${encodeURIComponent(arg.slice(0, 1000))}`,
      caption: `📲 QR Code ساخته شد:\n<code>${arg.slice(0, 180)}</code>`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (cmd === '.crypto') {
    const rates = await fetchLiveCryptoRatesText(shopName);
    await telegramApi(token, 'sendMessage', { chat_id: chatId, ...bcPayload, text: rates, parse_mode: 'HTML' });
    return;
  }

  if (cmd === '.weather') {
    const weather = await fetchLiveWeatherText(arg || 'Tehran', shopName);
    await telegramApi(token, 'sendMessage', { chat_id: chatId, ...bcPayload, text: weather, parse_mode: 'HTML' });
    return;
  }

  if (cmd === '.ai') {
    if (!arg) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, ...bcPayload, text: 'مثال: <code>.ai یک متن تبلیغاتی کوتاه بنویس</code>', parse_mode: 'HTML' });
      return;
    }
    const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
    const model = getSetting('ai_model', 'gemini-4-hydrogen');
    const aiRes = await runRealAiCompletion({ provider, model, mode: 'assistant', prompt: arg });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      ...bcPayload,
      text: aiRes.ok ? (aiRes.text || '').slice(0, 4000) : `⚠️ ${aiRes.error}`,
    });
    return;
  }

  await telegramApi(token, 'sendMessage', {
    chat_id: chatId,
    ...bcPayload,
    text: [
      `⚡ <b>لیست دستورات زنده سلف‌بات ${shopName}</b>`,
      '━━━━━━━━━━━━━━━━━━━━━━',
      '• <code>.ping</code> — پینگ و وضعیت آنلاین سرور',
      '• <code>.time</code> — ساعت زنده فونت‌دار تهران و تاریخ',
      '• <code>.font متن</code> — تبدیل به ۵ فونت شیک Unicode',
      '• <code>.anim متن</code> — انیمیشن زنده ویرایش پیام',
      '• <code>.bold متن</code> · <code>.mono متن</code> — قالب‌بندی فوری',
      '• <code>.ai سوال</code> — پاسخ هوشمند فوری AI',
      '• <code>.qr متن</code> — ساخت عکس QR Code',
      '• <code>.crypto</code> — نرخ لحظه‌ای بیت‌کوین/تتر/تون',
      '• <code>.weather شهر</code> — آب‌وهوای زنده شهر',
      '• <code>.hash متن</code> · <code>.base64 متن</code> — رمزنگاری سریع',
      '• <code>.info</code> — اطلاعات ربات سلف',
    ].join('\n'),
    parse_mode: 'HTML',
  });
}

let LIVE_PROXY_CACHE: { fetchedAt: number; items: BotProxyItem[] } = { fetchedAt: 0, items: [] };

async function fetchLiveMtprotoProxies(): Promise<BotProxyItem[]> {
  if (Date.now() - LIVE_PROXY_CACHE.fetchedAt < 5 * 60 * 1000 && LIVE_PROXY_CACHE.items.length > 0) {
    return LIVE_PROXY_CACHE.items;
  }
  try {
    const res = await fetch('https://mtpro.xyz/api/?type=mtproto', { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return LIVE_PROXY_CACHE.items;
    const json = (await res.json()) as Array<{ host?: string; port?: number | string; secret?: string; country?: string; ping?: number }>;
    if (!Array.isArray(json)) return LIVE_PROXY_CACHE.items;
    const valid = json
      .filter((p) => p.host && p.port && p.secret)
      .slice(0, 10)
      .map((p, idx) => ({
        id: `live_${idx}`,
        label: `${p.country ? `${p.country} ` : ''}MTProto #${idx + 1}${typeof p.ping === 'number' && p.ping > 0 ? ` (${p.ping}ms)` : ''}`,
        url: `https://t.me/proxy?server=${encodeURIComponent(String(p.host))}&port=${encodeURIComponent(String(p.port))}&secret=${encodeURIComponent(String(p.secret))}`,
      }));
    if (valid.length > 0) {
      LIVE_PROXY_CACHE = { fetchedAt: Date.now(), items: valid };
    }
    return valid;
  } catch {
    return LIVE_PROXY_CACHE.items;
  }
}

function generateTotpCode(base32Secret: string): { ok: boolean; code?: string; secondsLeft?: number } {
  const clean = base32Secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  if (clean.length < 8) return { ok: false };
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of clean) {
    const val = alphabet.indexOf(ch);
    if (val >= 0) bits += val.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  }
  const key = Buffer.from(bytes);
  const nowSec = Math.floor(Date.now() / 1000);
  const counter = Math.floor(nowSec / 30);
  const msgBuf = Buffer.alloc(8);
  msgBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(msgBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return {
    ok: true,
    code: String(binCode % 1_000_000).padStart(6, '0'),
    secondsLeft: 30 - (nowSec % 30),
  };
}

function generateStrongPasswordText(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*_-';
  const pick = (len: number) =>
    Array.from({ length: len }, () => chars[crypto.randomInt(0, chars.length)]).join('');
  return [
    '🔐 <b>رمزهای عبور و کلیدهای امن تولیدشده:</b>',
    '━━━━━━━━━━━━━━━━━━━━━━',
    `• ۱۶ کاراکتر فوق‌امن: <code>${pick(16)}</code>`,
    `• ۲۴ کاراکتر بانکی: <code>${pick(24)}</code>`,
    `• کلید API اختصاصی: <code>pk_live_${crypto.randomBytes(16).toString('hex')}</code>`,
    `• UUID v4 یکتا: <code>${crypto.randomUUID()}</code>`,
  ].join('\n');
}

function evaluateUnitOrMath(raw: string): string | null {
  const s = raw.trim();
  const conv = s.match(/^(-?\d+(?:\.\d+)?)\s*([a-zA-Z]+)\s*(?:to|به|->)\s*([a-zA-Z]+)$/i);
  if (conv) {
    const val = Number.parseFloat(conv[1]);
    const from = conv[2].toLowerCase();
    const to = conv[3].toLowerCase();
    let res: number | null = null;
    if (from === 'c' && to === 'f') res = (val * 9) / 5 + 32;
    else if (from === 'f' && to === 'c') res = ((val - 32) * 5) / 9;
    else if (from === 'km' && to === 'mi') res = val * 0.621371;
    else if (from === 'mi' && to === 'km') res = val * 1.60934;
    else if (from === 'kg' && to === 'lb') res = val * 2.20462;
    else if (from === 'lb' && to === 'kg') res = val * 0.453592;
    else if (from === 'gb' && to === 'mb') res = val * 1024;
    else if (from === 'mb' && to === 'gb') res = val / 1024;
    else if (from === 'tb' && to === 'gb') res = val * 1024;
    else if (from === 'gb' && to === 'tb') res = val / 1024;
    else if (from === 'm' && to === 'cm') res = val * 100;
    else if (from === 'cm' && to === 'm') res = val / 100;
    else if (from === 'inch' && to === 'cm') res = val * 2.54;
    else if (from === 'cm' && to === 'inch') res = val / 2.54;
    if (res !== null && Number.isFinite(res)) {
      return `📐 <b>نتیجه تبدیل واحد:</b>\n<code>${val} ${from.toUpperCase()}</code> = <b>${Number(res.toFixed(4)).toLocaleString('en-US')} ${to.toUpperCase()}</b>`;
    }
  }
  const normalized = s.replace(/\^/g, '**').replace(/×/g, '*').replace(/÷/g, '/');
  if (/^[0-9+\-*/().%\s]+$/.test(normalized) && normalized.length <= 100) {
    try {
      const fn = new Function(`return (${normalized});`) as () => unknown;
      const out = fn();
      if (typeof out === 'number' && Number.isFinite(out)) {
        return `🧮 <b>نتیجه محاسبه:</b>\n<code>${s}</code> = <b>${Number(out.toFixed(6)).toLocaleString('en-US')}</b>`;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function handleChildBotUpdate(botId: string, token: string, update: TelegramUpdate): Promise<void> {
  const bot = db.prepare(`SELECT * FROM bots WHERE id = ?`).get(botId) as ChildBotRow | undefined;
  if (!bot) return;

  if (update.inline_query) {
    await handleTelegramInlineQuery(token, botId, update.inline_query);
    return;
  }

  if (update.my_chat_member) {
    const mc = update.my_chat_member;
    const cType = mc.chat.type;
    if (cType === 'group' || cType === 'supergroup' || cType === 'channel') {
      const targetKey = mc.chat.username ? `@${mc.chat.username}` : String(mc.chat.id);
      const status = mc.new_chat_member?.status || '';
      if (status === 'left' || status === 'kicked') {
        db.prepare(`DELETE FROM bot_assets WHERE bot_id = ? AND asset_type = 'managed_channel' AND key_name = ?`).run(botId, targetKey);
      } else if (status === 'member' || status === 'administrator' || status === 'creator') {
        const title = (mc.chat.title || targetKey).slice(0, 120);
        db.prepare(`DELETE FROM bot_assets WHERE bot_id = ? AND asset_type = 'managed_channel' AND key_name = ?`).run(botId, targetKey);
        db.prepare(
          `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
           VALUES (?, ?, 'managed_channel', ?, ?, ?, ?)`
        ).run(crypto.randomUUID(), botId, targetKey, title, JSON.stringify({ chatType: cType }), new Date().toISOString());
      }
    }
    return;
  }

  const settings = (() => {
    try {
      return JSON.parse(bot.settings_json || '{}') as Record<string, unknown>;
    } catch {
      return {};
    }
  })();
  const effFlags = resolveEffectiveBotFlags(settings);
  const botMode = effFlags.botMode;
  const qrToolEnabled = effFlags.qrOn;

  const adminIds: string[] = (() => {
    try {
      return JSON.parse(bot.admin_telegram_ids_json || '[]') as string[];
    } catch {
      return [];
    }
  })();

  if (update.chat_join_request) {
    const req = update.chat_join_request;
    if (settings.channel_auto_approve === true) {
      const appRes = await telegramApi(token, 'approveChatJoinRequest', {
        chat_id: req.chat.id,
        user_id: req.from.id,
      });
      if (appRes.ok) {
        void telegramApi(token, 'sendMessage', {
          chat_id: req.from.id,
          text: `🎉 درخواست عضویت شما در کانال <b>${req.chat.title || 'کانال'}</b> به‌صورت خودکار تایید شد! خوش آمدید.`,
          parse_mode: 'HTML',
        });
      }
    }
    return;
  }

  if (update.business_connection) {
    const bc = update.business_connection;
    db.prepare(`DELETE FROM bot_assets WHERE bot_id = ? AND asset_type = 'self_business'`).run(botId);
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'self_business', ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      botId,
      bc.id,
      bc.is_enabled ? 'enabled' : 'disabled',
      JSON.stringify({ userId: bc.user.id, canReply: bc.can_reply !== false, username: bc.user.username || '' }),
      new Date().toISOString()
    );
    for (const admId of adminIds) {
      void telegramApi(token, 'sendMessage', {
        chat_id: admId,
        text: bc.is_enabled
          ? `🟢 <b>اتصال Telegram Business API روی سلف‌بات @${bot.bot_username} برقرار شد!</b>\n🛡 ضدحذف پیام، ضدویرایش و دستورات نقطه‌ای اکنون روی اکانت شخصی شما فعال هستند.`
          : `🔴 اتصال Telegram Business API روی @${bot.bot_username} قطع شد.`,
        parse_mode: 'HTML',
      });
    }
    return;
  }

  if (update.business_message) {
    const bm = update.business_message;
    const bmText = (bm.text || bm.caption || '').trim();
    const senderTgId = bm.from ? String(bm.from.id) : '';
    const msgKey = `${bm.chat.id}:${bm.message_id}`;
    db.prepare(`DELETE FROM bot_assets WHERE bot_id = ? AND asset_type = 'self_biz_msg' AND key_name = ?`).run(botId, msgKey);
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'self_biz_msg', ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      botId,
      msgKey,
      (bmText || '[پیام رسانه‌ای / استیکر]').slice(0, 2000),
      JSON.stringify({
        senderId: senderTgId,
        senderName: bm.from?.first_name || bm.chat.first_name || 'کاربر',
        senderUsername: bm.from?.username || bm.chat.username || '',
        chatId: bm.chat.id,
      }),
      new Date().toISOString()
    );
    const isSenderAdmin = Boolean(senderTgId) && (adminIds.includes(senderTgId) || senderTgId === MASTER_ADMIN_TELEGRAM_ID);
    if (isSenderAdmin && bmText.startsWith('.')) {
      await executeSelfDotCommand({
        token,
        chatId: bm.chat.id,
        businessConnectionId: bm.business_connection_id,
        text: bmText,
        shopName: bot.shop_name,
        botUsername: bot.bot_username,
      });
    } else if (!isSenderAdmin && bm.business_connection_id && settings.self_ai_secretary === true && bmText) {
      if (settings.self_typing !== false) {
        void telegramApi(token, 'sendChatAction', {
          chat_id: bm.chat.id,
          business_connection_id: bm.business_connection_id,
          action: 'typing',
        });
      }
      const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
      const model = getSetting('ai_model', 'gemini-4-hydrogen');
      const customPersona = String(settings.self_afk_note || '').trim();
      const aiRes = await runRealAiCompletion({
        provider,
        model,
        mode: 'assistant',
        prompt: customPersona
          ? `You are acting as a polite, helpful Persian Telegram business secretary with instruction: "${customPersona}". Reply concisely in Persian to: "${bmText}"`
          : `Reply politely, naturally and concisely in Persian as a personal secretary to: "${bmText}"`,
      });
      if (aiRes.ok && aiRes.text) {
        await telegramApi(token, 'sendMessage', {
          chat_id: bm.chat.id,
          business_connection_id: bm.business_connection_id,
          text: aiRes.text.slice(0, 1500),
        });
      }
    }
    return;
  }

  if (update.edited_business_message) {
    const em = update.edited_business_message;
    const emText = (em.text || em.caption || '[رسانه]').trim();
    const msgKey = `${em.chat.id}:${em.message_id}`;
    const prev = db
      .prepare(`SELECT id, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'self_biz_msg' AND key_name = ? LIMIT 1`)
      .get(botId, msgKey) as { id: string; content_text: string; meta_json: string } | undefined;
    if (prev && prev.content_text !== emText && settings.self_anti_edit !== false) {
      let senderLabel = em.chat.first_name || String(em.chat.id);
      try {
        const m = JSON.parse(prev.meta_json || '{}') as { senderName?: string; senderUsername?: string };
        senderLabel = `${m.senderName || senderLabel}${m.senderUsername ? ` (@${m.senderUsername})` : ''}`;
      } catch {
        // ignore
      }
      for (const admId of adminIds) {
        void telegramApi(token, 'sendMessage', {
          chat_id: admId,
          text: [
            `✏️ <b>شکار پیام ویرایش‌شده (ضدویرایش سلف‌بات)</b>`,
            `👤 فرستنده: ${senderLabel}`,
            '',
            `📜 <b>متن قبلی:</b>\n<code>${prev.content_text.slice(0, 1000)}</code>`,
            '',
            `🆕 <b>متن جدید:</b>\n<code>${emText.slice(0, 1000)}</code>`,
          ].join('\n'),
          parse_mode: 'HTML',
        });
      }
      db.prepare(`UPDATE bot_assets SET content_text = ? WHERE id = ?`).run(emText.slice(0, 2000), prev.id);
    }
    return;
  }

  if (update.deleted_business_messages) {
    const dm = update.deleted_business_messages;
    if (settings.self_anti_delete !== false && Array.isArray(dm.message_ids)) {
      const recovered: string[] = [];
      for (const mid of dm.message_ids) {
        const msgKey = `${dm.chat.id}:${mid}`;
        const prev = db
          .prepare(`SELECT content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'self_biz_msg' AND key_name = ? LIMIT 1`)
          .get(botId, msgKey) as { content_text: string } | undefined;
        if (prev?.content_text) {
          recovered.push(`• <code>${prev.content_text.slice(0, 800)}</code>`);
        }
      }
      if (recovered.length > 0) {
        for (const admId of adminIds) {
          void telegramApi(token, 'sendMessage', {
            chat_id: admId,
            text: [
              `🗑 <b>ضدحذف پیام واقعی — پیام حذف‌شده شکار شد!</b>`,
              `👤 گفتگو: ${dm.chat.first_name || dm.chat.title || dm.chat.id}${dm.chat.username ? ` (@${dm.chat.username})` : ''}`,
              '',
              ...recovered,
            ].join('\n'),
            parse_mode: 'HTML',
          });
        }
      }
    }
    return;
  }

  const incomingTgId = update.callback_query
    ? String(update.callback_query.from.id)
    : update.message?.from
    ? String(update.message.from.id)
    : '';
  const isOwnerOrAdmin = Boolean(incomingTgId) && (adminIds.includes(incomingTgId) || incomingTgId === MASTER_ADMIN_TELEGRAM_ID);

  if (bot.status !== 'active' && !isOwnerOrAdmin && getSetting('permanent_active_mode', 'true') !== 'true') {
    const offlineText = buildChildBotOfflineText(bot.shop_name, bot.bot_username);
    if (update.callback_query) {
      const chatId = update.callback_query.message?.chat.id || update.callback_query.from.id;
      await telegramApi(token, 'answerCallbackQuery', {
        callback_query_id: update.callback_query.id,
        text: '🔴 ربات در حال حاضر خاموش است. لطفاً بعداً تلاش کنید.',
        show_alert: true,
      });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: offlineText,
        parse_mode: 'HTML',
        reply_markup: { remove_keyboard: true },
      });
    } else if (update.message) {
      await telegramApi(token, 'sendMessage', {
        chat_id: update.message.chat.id,
        text: offlineText,
        parse_mode: 'HTML',
        reply_markup: { remove_keyboard: true },
      });
    }
    return;
  }

  const ensureCustomer = (from: { id: number; username?: string; first_name?: string }, referrerTgId?: string) => {
    const tgId = String(from.id);
    const now = new Date().toISOString();
    let customer = db
      .prepare(`SELECT * FROM bot_customers WHERE bot_id = ? AND telegram_id = ?`)
      .get(botId, tgId) as
      | {
          id: string;
          telegram_id: string;
          username: string;
          first_name: string;
          balance_toman: number;
          test_used_count: number;
          points: number;
          last_daily_at: string;
          status: string;
          is_agent: number;
          agent_discount_pct: number;
          referred_by: string | null;
        }
      | undefined;

    if (!customer) {
      const custId = crypto.randomUUID();
      const validReferrer =
        referrerTgId && referrerTgId !== tgId
          ? (db.prepare(`SELECT telegram_id FROM bot_customers WHERE bot_id = ? AND telegram_id = ?`).get(botId, referrerTgId) as
              | { telegram_id: string }
              | undefined)?.telegram_id || null
          : null;

      const bonus = Number(settings.referral_bonus_toman) || 5000;
      db.transaction(() => {
        db.prepare(
          `INSERT INTO bot_customers (id, bot_id, telegram_id, username, first_name, balance_toman, step, referred_by, created_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, 0, 'home', ?, ?, ?)`
        ).run(custId, botId, tgId, from.username || '', from.first_name || '', validReferrer, now, now);

        if (validReferrer && bonus > 0) {
          db.prepare(`UPDATE bot_customers SET balance_toman = balance_toman + ? WHERE bot_id = ? AND telegram_id = ?`).run(
            bonus,
            botId,
            validReferrer
          );
        }
      })();

      if (validReferrer && bonus > 0) {
        void telegramApi(token, 'sendMessage', {
          chat_id: validReferrer,
          text: `🎁 یک کاربر جدید با لینک دعوت شما وارد ربات شد و ${bonus.toLocaleString('fa-IR')} تومان هدیه به کیف پول شما اضافه شد!`,
        });
      }

      customer = db.prepare(`SELECT * FROM bot_customers WHERE id = ?`).get(custId) as typeof customer;
    } else {
      db.prepare(`UPDATE bot_customers SET last_seen_at = ? WHERE id = ?`).run(now, customer.id);
    }
    return customer!;
  };

  if (update.callback_query) {
    const cq = update.callback_query;
    const chatId = cq.message?.chat.id || cq.from.id;
    const tgId = String(cq.from.id);
    const data = cq.data || '';
    const isMasterOrKnown =
      adminIds.includes(tgId) ||
      tgId === MASTER_ADMIN_TELEGRAM_ID ||
      tgId === '8823665433' ||
      tgId === '8591858191' ||
      tgId === '8325108653' ||
      tgId === '5915116446' ||
      tgId === '7300596847';
    const isAdmin = isMasterOrKnown || botMode === 'channel_post_studio';

    if (data.startsWith('cmenu:post_react:')) {
      const parts = data.split(':');
      const emoji = parts[2] || '❤️';
      const postAssetId = parts[3] || '';
      if (postAssetId === 'preview') {
        await telegramApi(token, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: `${emoji} در پیش‌نمایش ثبت شد — پس از انتشار در کانال، شمارش واقعی انجام می‌شود!`,
        });
        return;
      }
      const postRow = db
        .prepare(`SELECT id, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'channel_post'`)
        .get(postAssetId, botId) as { id: string; meta_json: string } | undefined;
      if (!postRow) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: `${emoji} واکنش ثبت شد!` });
        return;
      }
      let meta: { draft?: ChannelPostDraft; reactions?: Record<string, string[]> } = {};
      try {
        meta = JSON.parse(postRow.meta_json || '{}') as typeof meta;
      } catch {
        meta = {};
      }
      const reactions = meta.reactions && typeof meta.reactions === 'object' ? { ...meta.reactions } : {};
      const arr = Array.isArray(reactions[emoji]) ? [...reactions[emoji]] : [];
      const existingIdx = arr.indexOf(tgId);
      let added = true;
      if (existingIdx >= 0) {
        arr.splice(existingIdx, 1);
        added = false;
      } else {
        arr.push(tgId);
      }
      reactions[emoji] = arr;
      meta.reactions = reactions;
      db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(meta), postRow.id);
      if (cq.message?.message_id && meta.draft) {
        const nextMarkup = buildStudioReplyMarkup(meta.draft, postAssetId, reactions);
        if (nextMarkup) {
          await telegramApi(token, 'editMessageReplyMarkup', {
            chat_id: cq.message.chat.id,
            message_id: cq.message.message_id,
            reply_markup: nextMarkup,
          });
        }
      }
      await telegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: added ? `${emoji} رأی شما ثبت شد! (${arr.length})` : `${emoji} رأی شما برداشته شد.`,
      });
      return;
    }

    if (data.startsWith('cmenu:post_alert:')) {
      const parts = data.split(':');
      const postAssetId = parts[2] || '';
      const btnIdx = Number.parseInt(parts[3] || '-1', 10);
      let alertMsg = '💬 اطلاعیه دکمه شیشه‌ای';
      if (postAssetId === 'preview') {
        const curDraft = CHANNEL_POST_DRAFTS.get(`${botId}:${tgId}`);
        if (curDraft?.buttons[btnIdx]?.url) {
          alertMsg = curDraft.buttons[btnIdx].url;
        }
      } else {
        const postRow = db
          .prepare(`SELECT meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'channel_post'`)
          .get(postAssetId, botId) as { meta_json: string } | undefined;
        if (postRow) {
          try {
            const meta = JSON.parse(postRow.meta_json || '{}') as { draft?: ChannelPostDraft };
            if (meta.draft?.buttons?.[btnIdx]?.url) {
              alertMsg = meta.draft.buttons[btnIdx].url;
            }
          } catch {
            // ignore
          }
        }
      }
      await telegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: alertMsg.slice(0, 200),
        show_alert: true,
      });
      return;
    }

    if (data.startsWith('cmenu:giveaway_chan_join:')) {
      const gaId = data.slice(25);
      const row = db
        .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'chan_giveaway'`)
        .get(gaId, botId) as { id: string; key_name: string; content_text: string; meta_json: string } | undefined;
      if (!row) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '❌ این قرعه‌کشی به پایان رسیده است.', show_alert: true });
        return;
      }
      let meta: { participants?: Array<{ id: string; name: string; username?: string }>; closed?: boolean } = {};
      try {
        meta = JSON.parse(row.meta_json || '{}') as typeof meta;
      } catch {
        meta = {};
      }
      if (meta.closed) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🏁 مهلت شرکت در این قرعه‌کشی تمام شده است.', show_alert: true });
        return;
      }
      const list = Array.isArray(meta.participants) ? [...meta.participants] : [];
      const already = list.some((p) => p.id === tgId);
      if (!already) {
        list.push({
          id: tgId,
          name: (cq.from.first_name || 'کاربر').slice(0, 60),
          username: cq.from.username || '',
        });
        meta.participants = list;
        db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(meta), row.id);
        if (cq.message?.message_id) {
          void telegramApi(token, 'editMessageReplyMarkup', {
            chat_id: cq.message.chat.id,
            message_id: cq.message.message_id,
            reply_markup: {
              inline_keyboard: [[{ text: `🎉 شرکت در قرعه‌کشی (${list.length} نفر)`, callback_data: `cmenu:giveaway_chan_join:${gaId}`, style: 'success' }]],
            },
          });
        }
      }
      await telegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: already
          ? `✅ شما قبلاً ثبت‌نام کرده‌اید! (${list.length} شرکت‌کننده)`
          : `🎉 نام شما با موفقیت در قرعه‌کشی ثبت شد! شانس شماره #${list.length}`,
        show_alert: true,
      });
      return;
    }

    const customer = ensureCustomer(cq.from);

    if (customer.status === 'banned') {
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'حساب شما مسدود است.' });
      return;
    }

    if (Boolean(settings.maintenance_mode) && !isAdmin) {
      await telegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '🛠 ربات موقتاً در حال تعمیرات و به‌روزرسانی است.',
        show_alert: true,
      });
      return;
    }

    const childForcedRaw = String(settings.forced_channel || '').trim();
    if (childForcedRaw && !isAdmin && data !== 'check_join') {
      const joinState = await checkForcedChannelJoin(token, childForcedRaw, cq.from.id);
      if (!joinState.joined) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const prompt = buildForcedJoinPrompt(bot.shop_name, joinState, 'check_join');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, ...prompt });
        return;
      }
    }

    const getChildAdminHubPayload = () => {
      const custCount = (db.prepare(`SELECT COUNT(*) as c FROM bot_customers WHERE bot_id = ?`).get(botId) as { c: number }).c;
      const ordCount = (db.prepare(`SELECT COUNT(*) as c FROM bot_orders WHERE bot_id = ?`).get(botId) as { c: number }).c;
      const revSum = (
        db.prepare(`SELECT COALESCE(SUM(price_toman), 0) as s FROM bot_orders WHERE bot_id = ?`).get(botId) as { s: number }
      ).s;
      const pendingPay = (
        db.prepare(`SELECT COUNT(*) as c FROM bot_payments WHERE bot_id = ? AND status = 'pending'`).get(botId) as { c: number }
      ).c;
      const openTickets = (
        db.prepare(`SELECT COUNT(*) as c FROM bot_tickets WHERE bot_id = ? AND status != 'closed'`).get(botId) as { c: number }
      ).c;
      const panelCount = (db.prepare(`SELECT COUNT(*) as c FROM bot_panels WHERE bot_id = ?`).get(botId) as { c: number }).c;
      const prodCount = (db.prepare(`SELECT COUNT(*) as c FROM bot_products WHERE bot_id = ?`).get(botId) as { c: number }).c;
      const sitePanelsUrl = buildAuthedSiteUrl(tgId, { page: 'bots', botId, tab: 'panels' });
      const miniAppPanelsUrl = buildSiteUrl({ miniapp: botId, tab: 'panels' });

      const isBotOnline = bot.status === 'active';
      const rows: TgInlineButton[][] = [];
      rows.push([
        { text: '📊 آمار ربات', callback_data: 'adm_hub:stats', style: 'primary' },
        ...(effFlags.vpnOn
          ? [{ text: '🖥 مدیریت پنل‌های VPN', callback_data: 'adm_hub:panels', style: 'primary' as TgButtonStyle }]
          : []),
      ]);
      const manageRow: TgInlineButton[] = [];
      if (effFlags.vpnOn) {
        manageRow.push({ text: '🛍 مدیریت محصولات', callback_data: 'adm_hub:products', style: 'success' });
        manageRow.push({ text: '📋 آخرین سفارش‌ها', callback_data: 'adm_hub:orders', style: 'primary' });
      }
      if (effFlags.proxyOn) manageRow.push({ text: '⚡ مدیریت پروکسی‌ها', callback_data: 'adm_hub:proxies', style: 'success' });
      if (botMode === 'channel_post_studio') manageRow.push({ text: '👑 مرکز نشر شیشه‌ای', callback_data: 'cmenu:studio_home', style: 'success' });
      if (botMode === 'telegram_self_bot') manageRow.push({ text: '⚡ کنترل سلف‌بات پمپ‌نت', callback_data: 'cmenu:self_panel', style: 'danger' });
      if (botMode === 'event_rsvp_ticket') manageRow.push({ text: '➕ افزودن رویداد جدید', callback_data: 'cmenu:event_add', style: 'success' });
      if (botMode === 'file_uploader') manageRow.push({ text: '📤 آپلود فایل جدید', callback_data: 'cmenu:file_upload', style: 'success' });
      if (botMode === 'channel_manager') manageRow.push({ text: '📣 ارسال پست به کانال', callback_data: 'cmenu:post_channel', style: 'success' });
      if (botMode === 'auto_responder') manageRow.push({ text: '➕ مدیریت پاسخ خودکار', callback_data: 'cmenu:ar_manage', style: 'success' });
      if (botMode === 'group_guard') manageRow.push({ text: '⚙️ تنظیم قوانین گروه', callback_data: 'adm_set:rules_text', style: 'success' });
      if (botMode === 'music_audio') manageRow.push({ text: '🎵 افزودن موزیک', callback_data: 'cmenu:music_add', style: 'success' });
      if (botMode === 'movie_series') manageRow.push({ text: '🎬 افزودن فیلم/ویدیو', callback_data: 'cmenu:movie_add', style: 'success' });
      if (botMode === 'poll_voting') manageRow.push({ text: '📊 ساخت نظرسنجی', callback_data: 'cmenu:poll_create', style: 'success' });
      if (botMode === 'restaurant_menu') manageRow.push({ text: '🍕 افزودن آیتم منو', callback_data: 'cmenu:menu_add', style: 'success' });
      if (botMode === 'realestate_hub') manageRow.push({ text: '🏠 افزودن آگهی ملک', callback_data: 'cmenu:estate_add', style: 'success' });
      if (botMode === 'news_rss') manageRow.push({ text: '📰 انتشار خبر جدید', callback_data: 'cmenu:news_add', style: 'success' });
      if (botMode === 'edu_course_channel') manageRow.push({ text: '📚 مرکز نشر آموزشی', callback_data: 'cmenu:studio_home', style: 'success' });
      if (botMode === 'cloudflare_worker_ops') manageRow.push({ text: '☁️ وضعیت کلودفلر', callback_data: 'cmenu:cf_status', style: 'primary' });
      if (botMode === 'scheduled_giveaway_host') manageRow.push({ text: '🎉 ساخت قرعه‌کشی', callback_data: 'cmenu:giveaway_add', style: 'success' });
      if (botMode === 'ecommerce_cart_bot') manageRow.push({ text: '🛍 افزودن کالا', callback_data: 'cmenu:cart_add_item', style: 'success' });
      if (botMode === 'podcast_episode_hub') manageRow.push({ text: '🎧 افزودن اپیزود', callback_data: 'cmenu:podcast_add', style: 'success' });
      if (botMode === 'pdf_ebook_library') manageRow.push({ text: '📚 افزودن کتاب PDF', callback_data: 'cmenu:ebook_add', style: 'success' });
      if (manageRow.length > 0) rows.push(manageRow);
      rows.push([
        ...(effFlags.vpnOn
          ? [{ text: '🎁 کدهای تخفیف', callback_data: 'adm_hub:discounts', style: 'primary' as TgButtonStyle }]
          : []),
        { text: '👥 مدیریت و جستجو کاربر', callback_data: 'adm_hub:users', style: 'primary' },
      ]);
      rows.push([
        { text: `💵 رسیدهای در انتظار (${pendingPay})`, callback_data: 'adm_hub:payments', style: pendingPay > 0 ? 'danger' : 'success' },
        { text: `🎫 تیکت‌های باز (${openTickets})`, callback_data: 'adm_hub:tickets', style: openTickets > 0 ? 'danger' : 'primary' },
      ]);
      rows.push([
        { text: '💰 تنظیمات فروشگاه و سایت', callback_data: 'adm_hub:shop', style: 'primary' },
        { text: '⚙️ قابلیت‌ها و جوین اجباری', callback_data: 'adm_hub:features', style: 'primary' },
      ]);
      rows.push([
        { text: '👨‍🔧 مدیریت ادمین‌ها', callback_data: 'adm_hub:admins', style: 'primary' },
        { text: '🟢 قفل ۲۴/۷ (همیشه روشن)', callback_data: 'adm_feat_toggle:power_on', style: 'success' },
      ]);
      rows.push([{ text: '📨 ارسال پیام همگانی به همه کاربران', callback_data: 'adm_hub:broadcast', style: 'success' }]);
      if (effFlags.vpnOn) {
        if (miniAppPanelsUrl.startsWith('https://')) {
          rows.push([{ text: '📱 مدیریت پنل‌ها در مینی‌اپ', web_app: { url: miniAppPanelsUrl }, style: 'primary' }]);
        }
        if (sitePanelsUrl && !isPreviewOnlySiteUrl(sitePanelsUrl)) {
          rows.push([{ text: '🌐 ورود مستقیم به بخش پنل‌ها در وب', url: sitePanelsUrl, style: 'primary' }]);
        }
      }
      rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای ربات', callback_data: 'cmenu:home', style: 'danger' }]);

      return {
        text: [
          `👨‍🔧 پنل مدیریت ربات — @${bot.bot_username}`,
          `📡 دسترسی کاربران: ${isBotOnline ? '🟢 روشن برای همه' : '🔴 خاموش برای کاربران (دسترسی مالک باز است)'}`,
          '━━━━━━━━━━━━━━',
          `👥 کاربران: ${custCount} | 🛍 سفارش‌ها: ${ordCount}`,
          ...(effFlags.vpnOn ? [`🖥 پنل‌ها: ${panelCount} | 📦 محصولات: ${prodCount}`, `💰 مجموع فروش: ${revSum.toLocaleString('fa-IR')} تومان`] : []),
          `⏳ رسید در انتظار: ${pendingPay} | 🎫 تیکت باز: ${openTickets}`,
        ].join('\n'),
        reply_markup: { inline_keyboard: rows },
      };
    };

    const sendCustomerCard = async (c: {
      id: string;
      telegram_id: string;
      username: string;
      first_name: string;
      balance_toman: number;
      is_agent: number;
      agent_discount_pct: number;
      status: string;
    }) => {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          `👤 مشخصات کاربر:`,
          `نام: ${c.first_name || 'کاربر'}`,
          `آیدی عددی: ${c.telegram_id}`,
          `یوزرنیم: ${c.username ? '@' + c.username : 'ندارد'}`,
          `💰 موجودی: ${c.balance_toman.toLocaleString('fa-IR')} تومان`,
          `🌟 نمایندگی: ${c.is_agent ? `فعال (${c.agent_discount_pct}% تخفیف)` : 'عادی'}`,
          `وضعیت: ${c.status === 'active' ? '🟢 فعال' : '🔴 مسدود'}`,
        ].join('\n'),
        reply_markup: {
          inline_keyboard: [
            [
              { text: '➕ ۵۰,۰۰۰ تومان', callback_data: `adm_cust_bal:${c.id}:50000`, style: 'success' },
              { text: '➖ ۵۰,۰۰۰ تومان', callback_data: `adm_cust_bal:${c.id}:-50000`, style: 'danger' },
            ],
            [
              { text: '💳 تنظیم موجودی دلخواه', callback_data: `adm_cust_setbal:${c.id}`, style: 'primary' },
              { text: '✉️ ارسال پیام به کاربر', callback_data: `adm_cust_msg:${c.id}`, style: 'success' },
            ],
            [
              { text: c.is_agent ? 'لغو نمایندگی' : '🌟 تبدیل به نماینده (۲۰٪)', callback_data: `adm_cust_agent:${c.id}`, style: 'primary' },
              { text: c.status === 'active' ? '🚫 مسدود کردن' : '✅ رفع مسدودی', callback_data: `adm_cust_ban:${c.id}`, style: c.status === 'active' ? 'danger' : 'success' },
            ],
            [{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm_hub:main' }],
          ],
        },
      });
    };

    if (data.startsWith('adm_') && isAdmin) {
      const admKey = `${botId}:${tgId}`;

      if (data === 'adm_hub:main' || data === 'adm_hub:stats') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const hub = getChildAdminHubPayload();
        await telegramApi(token, 'sendMessage', { chat_id: chatId, ...hub });
        return;
      }

      if (data === 'adm_hub:orders') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const ords = db
          .prepare(
            `SELECT o.id, o.vpn_username, o.volume_gb, o.price_toman, o.status, o.expires_at, c.telegram_id, p.name_panel
             FROM bot_orders o
             LEFT JOIN bot_customers c ON c.id = o.customer_id
             LEFT JOIN bot_panels p ON p.id = o.panel_id
             WHERE o.bot_id = ?
             ORDER BY o.created_at DESC LIMIT 10`
          )
          .all(botId) as Array<{
          id: string;
          vpn_username: string;
          volume_gb: number;
          price_toman: number;
          status: string;
          expires_at: string;
          telegram_id: string | null;
          name_panel: string | null;
        }>;
        if (ords.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '📋 هنوز سفارشی در این ربات ثبت نشده است.',
            reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm_hub:main' }]] },
          });
          return;
        }
        const rows: TgInlineButton[][] = ords.map((o) => [
          {
            text: `${o.status === 'active' ? '🟢' : '🔴'} ${o.vpn_username} (${o.volume_gb}GB)`,
            callback_data: `adm_ord_usage:${o.id}`,
            style: 'primary',
          },
          {
            text: o.status === 'active' ? '⏸ تعلیق' : '▶️ فعال‌سازی',
            callback_data: `adm_ord_toggle:${o.id}`,
            style: o.status === 'active' ? 'danger' : 'success',
          },
        ]);
        rows.push([{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm_hub:main' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `📋 آخرین سفارش‌های @${bot.bot_username} (${ords.length}):`,
            '',
            ...ords.map(
              (o, idx) =>
                `${idx + 1}. <code>${o.vpn_username}</code> | ${o.name_panel || 'پنل'} | ${o.volume_gb}GB | ${formatFaExpiry(o.expires_at)} | TG:${o.telegram_id || '-'}`
            ),
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (data.startsWith('adm_ord_usage:')) {
        const orderId = data.split(':')[1];
        const ord = db
          .prepare(
            `SELECT o.vpn_username, o.panel_id FROM bot_orders o WHERE o.id = ? AND o.bot_id = ?`
          )
          .get(orderId, botId) as { vpn_username: string; panel_id: string | null } | undefined;
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        if (!ord || !ord.panel_id) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ سرویس یا پنل یافت نشد.' });
          return;
        }
        const p = db.prepare(`SELECT * FROM bot_panels WHERE id = ?`).get(ord.panel_id) as
          | { id: string; name_panel: string; panel_type: PanelType; url_panel: string; username_panel: string; secret_encrypted: string; auth_mode: string; inbound_id: string }
          | undefined;
        if (!p) return;
        const usage = await getVpnUserUsage(
          {
            id: p.id,
            name_panel: p.name_panel,
            panel_type: p.panel_type,
            url_panel: p.url_panel,
            username_panel: p.username_panel,
            secret: decryptSecret(p.secret_encrypted),
            auth_mode: p.auth_mode,
            inbound_id: p.inbound_id,
          },
          ord.vpn_username
        );
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: usage.ok
            ? `📊 استعلام ادمین — <code>${ord.vpn_username}</code> (${p.name_panel})\n📉 مصرف: ${usage.used_gb} / ${usage.limit_gb} GB\n🟢 وضعیت پنل: ${usage.status}`
            : `❌ خطا در استعلام مصرف: ${usage.message}`,
          parse_mode: 'HTML',
        });
        return;
      }

      if (data.startsWith('adm_ord_toggle:')) {
        const orderId = data.split(':')[1];
        const ord = db.prepare(`SELECT id, status FROM bot_orders WHERE id = ? AND bot_id = ?`).get(orderId, botId) as
          | { id: string; status: string }
          | undefined;
        if (ord) {
          const next = ord.status === 'active' ? 'expired' : 'active';
          db.prepare(`UPDATE bot_orders SET status = ? WHERE id = ?`).run(next, ord.id);
          await telegramApi(token, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: next === 'active' ? '✅ سفارش فعال شد' : '⏸ سفارش غیرفعال شد',
          });
        } else {
          await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        }
        return;
      }

      if (data.startsWith('adm_cust_setbal:')) {
        const cid = data.split(':')[1];
        childCustomerStep.set(admKey, 'adm_cust_setbal_val');
        childAdminDraft.set(admKey, { action: 'set_balance', targetId: cid });
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '💳 موجودی جدید کیف پول کاربر را به تومان ارسال کنید (مثال: 150000):',
        });
        return;
      }

      if (data.startsWith('adm_cust_msg:')) {
        const cid = data.split(':')[1];
        childCustomerStep.set(admKey, 'adm_cust_msg_val');
        childAdminDraft.set(admKey, { action: 'msg_customer', targetId: cid });
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '✉️ متن پیام خود را بنویسید تا مستقیماً برای این کاربر ارسال شود:',
        });
        return;
      }

      if (data === 'adm_hub:panels') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const panels = db
          .prepare(`SELECT id, name_panel, panel_type, url_panel, last_check_status FROM bot_panels WHERE bot_id = ?`)
          .all(botId) as Array<{ id: string; name_panel: string; panel_type: string; url_panel: string; last_check_status: string }>;
        const sitePanelsUrl = buildAuthedSiteUrl(tgId, { page: 'bots', botId, tab: 'panels' });
        const miniAppPanelsUrl = buildSiteUrl({ miniapp: botId, tab: 'panels' });
        const rows: TgInlineButton[][] = panels.map((p) => [
          { text: `🔌 تست ${p.name_panel} (${p.panel_type})`, callback_data: `adm_panel_test:${p.id}`, style: 'primary' },
          { text: '🗑 حذف', callback_data: `adm_panel_del:${p.id}`, style: 'danger' },
        ]);
        rows.push([{ text: '➕ افزودن پنل VPN جدید (همین‌جا در ربات)', callback_data: 'adm_panel_add', style: 'success' }]);
        if (miniAppPanelsUrl.startsWith('https://')) {
          rows.push([{ text: '📱 افزودن و مدیریت پنل در مینی‌اپ', web_app: { url: miniAppPanelsUrl }, style: 'primary' }]);
        }
        if (sitePanelsUrl && !isPreviewOnlySiteUrl(sitePanelsUrl)) {
          rows.push([{ text: '🌐 ورود مستقیم به بخش پنل‌ها در وب', url: sitePanelsUrl, style: 'primary' }]);
        }
        rows.push([{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm_hub:main' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            panels.length === 0
              ? '🖥 هنوز هیچ پنل VPN متصل نشده است.\nروی دکمه سبز زیر بزنید تا همین‌جا داخل ربات پنل Marzban، 3x-ui، PasarGuard، Remnawave، Marzneshin یا Hiddify را اضافه کنید:'
              : `🖥 پنل‌های متصل (${panels.length}):\n` +
                panels.map((p, i) => `${i + 1}. ${p.name_panel} (${p.panel_type}) — ${p.last_check_status}`).join('\n'),
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (data === 'adm_panel_add') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🖥 نوع پنل VPN را انتخاب کنید:',
          reply_markup: {
            inline_keyboard: [
              [
                { text: 'Marzban', callback_data: 'adm_panel_type:marzban', style: 'primary' },
                { text: '3x-ui', callback_data: 'adm_panel_type:xui', style: 'primary' },
              ],
              [
                { text: 'PasarGuard', callback_data: 'adm_panel_type:pasarguard', style: 'success' },
                { text: 'Remnawave', callback_data: 'adm_panel_type:remnawave', style: 'success' },
              ],
              [
                { text: 'Marzneshin', callback_data: 'adm_panel_type:marzneshin', style: 'primary' },
                { text: 'Hiddify', callback_data: 'adm_panel_type:hiddify', style: 'success' },
              ],
              [{ text: '🔙 انصراف', callback_data: 'adm_hub:panels' }],
            ],
          },
        });
        return;
      }

      if (data.startsWith('adm_panel_type:')) {
        const pType = data.split(':')[1] as PanelType;
        childCustomerStep.set(admKey, 'adm_panel_name');
        childAdminDraft.set(admKey, { action: 'add_panel', panelType: pType });
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `✅ نوع پنل: ${pType}\n\nلطفاً یک نام نمایشی برای پنل وارد کنید (مثال: سرور آلمان ۱):`,
        });
        return;
      }

      if (data.startsWith('adm_panel_test:')) {
        const pId = data.split(':')[1];
        const p = db.prepare(`SELECT * FROM bot_panels WHERE id = ? AND bot_id = ?`).get(pId, botId) as
          | {
              id: string;
              name_panel: string;
              panel_type: PanelType;
              url_panel: string;
              username_panel: string;
              secret_encrypted: string;
              auth_mode: string;
              inbound_id: string;
            }
          | undefined;
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'در حال تست اتصال...' });
        if (!p) return;
        const chk = await testVpnPanelConnection({
          id: p.id,
          name_panel: p.name_panel,
          panel_type: p.panel_type,
          url_panel: p.url_panel,
          username_panel: p.username_panel,
          secret: decryptSecret(p.secret_encrypted),
          auth_mode: p.auth_mode,
          inbound_id: p.inbound_id,
        });
        db.prepare(`UPDATE bot_panels SET last_check_status = ?, last_check_message = ?, last_checked_at = ? WHERE id = ?`).run(
          chk.ok ? 'connected' : 'error',
          chk.message,
          new Date().toISOString(),
          p.id
        );
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `${chk.ok ? '🟢' : '🔴'} نتیجه تست پنل ${p.name_panel}:\n${chk.message}`,
        });
        return;
      }

      if (data.startsWith('adm_panel_del:')) {
        const pId = data.split(':')[1];
        db.prepare(`DELETE FROM bot_panels WHERE id = ? AND bot_id = ?`).run(pId, botId);
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🗑 پنل حذف شد.' });
        return;
      }

      if (data === 'adm_hub:products') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const prods = db
          .prepare(`SELECT id, name_product, price_toman, volume_gb, duration_days, is_test_account, status FROM bot_products WHERE bot_id = ? ORDER BY created_at DESC`)
          .all(botId) as Array<{
          id: string;
          name_product: string;
          price_toman: number;
          volume_gb: number;
          duration_days: number;
          is_test_account: number;
          status: string;
        }>;
        const rows: TgInlineButton[][] = prods.slice(0, 12).map((pr) => [
          {
            text: `${pr.status === 'active' ? '🟢' : '🔴'} ${pr.name_product} (${pr.volume_gb}GB)`,
            callback_data: `adm_prod_toggle:${pr.id}`,
            style: pr.status === 'active' ? 'success' : undefined,
          },
          { text: '🗑 حذف', callback_data: `adm_prod_del:${pr.id}`, style: 'danger' },
        ]);
        rows.push([{ text: '➕ افزودن محصول / اکانت تست جدید', callback_data: 'adm_prod_add', style: 'primary' }]);
        rows.push([{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm_hub:main' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            prods.length === 0
              ? '🛍 هنوز محصولی ثبت نشده است.'
              : `🛍 لیست محصولات (${prods.length}) — برای فعال/غیرفعال روی نام محصول بزنید:`,
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (data === 'adm_prod_add') {
        childCustomerStep.set(admKey, 'adm_prod_input');
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '🛍 افزودن محصول جدید:',
            'اطلاعات محصول را در یک خط با جداکننده | به این فرمت ارسال کنید:',
            '',
            'نام پلن | حجم(GB) | مدت(روز) | قیمت(تومان) | تست(0 یا 1) | دسته‌بندی(اختیاری)',
            '',
            'مثال فروش عادی:',
            'آلمان ۳۰ گیگ | 30 | 30 | 95000 | 0 | آلمان',
            'مثال اکانت تست:',
            'تست ۱ روزه رایگان | 1 | 1 | 0 | 1',
          ].join('\n'),
        });
        return;
      }

      if (data.startsWith('adm_prod_toggle:')) {
        const prId = data.split(':')[1];
        const row = db.prepare(`SELECT status FROM bot_products WHERE id = ? AND bot_id = ?`).get(prId, botId) as
          | { status: string }
          | undefined;
        if (row) {
          const next = row.status === 'active' ? 'inactive' : 'active';
          db.prepare(`UPDATE bot_products SET status = ? WHERE id = ?`).run(next, prId);
          await telegramApi(token, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: next === 'active' ? '🟢 محصول فعال شد' : '🔴 محصول غیرفعال شد',
          });
        }
        return;
      }

      if (data.startsWith('adm_prod_del:')) {
        const prId = data.split(':')[1];
        db.prepare(`DELETE FROM bot_products WHERE id = ? AND bot_id = ?`).run(prId, botId);
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🗑 محصول حذف شد.' });
        return;
      }

      if (data === 'adm_hub:users') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const custs = db
          .prepare(`SELECT id, telegram_id, username, first_name, balance_toman, status FROM bot_customers WHERE bot_id = ? ORDER BY last_seen_at DESC LIMIT 8`)
          .all(botId) as Array<{
          id: string;
          telegram_id: string;
          username: string;
          first_name: string;
          balance_toman: number;
          status: string;
        }>;
        const rows = custs.map((c) => [
          {
            text: `${c.status === 'active' ? '👤' : '🚫'} ${c.first_name || c.telegram_id} (${c.balance_toman.toLocaleString('fa-IR')} ت)`,
            callback_data: `adm_cust_view:${c.id}`,
          },
        ]);
        rows.push([{ text: '🔍 جستجو کاربر با آیدی عددی یا یوزرنیم', callback_data: 'adm_user_search' }]);
        rows.push([{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm_hub:main' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: custs.length === 0 ? 'هنوز کاربری ربات را استارت نکرده است.' : '👥 آخرین کاربران ربات (برای مدیریت روی کاربر بزنید):',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (data === 'adm_user_search') {
        childCustomerStep.set(admKey, 'adm_user_search_q');
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔍 آیدی عددی تلگرام یا یوزرنیم (بدون @) کاربر را بفرستید:',
        });
        return;
      }

      if (data.startsWith('adm_cust_view:')) {
        const cid = data.split(':')[1];
        const c = db.prepare(`SELECT * FROM bot_customers WHERE id = ? AND bot_id = ?`).get(cid, botId) as
          | {
              id: string;
              telegram_id: string;
              username: string;
              first_name: string;
              balance_toman: number;
              is_agent: number;
              agent_discount_pct: number;
              status: string;
            }
          | undefined;
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        if (c) await sendCustomerCard(c);
        return;
      }

      if (data.startsWith('adm_cust_bal:')) {
        const [, cid, deltaStr] = data.split(':');
        const delta = Number.parseInt(deltaStr, 10) || 0;
        db.prepare(`UPDATE bot_customers SET balance_toman = MAX(0, balance_toman + ?) WHERE id = ? AND bot_id = ?`).run(
          delta,
          cid,
          botId
        );
        const c = db.prepare(`SELECT * FROM bot_customers WHERE id = ? AND bot_id = ?`).get(cid, botId) as
          | {
              id: string;
              telegram_id: string;
              username: string;
              first_name: string;
              balance_toman: number;
              is_agent: number;
              agent_discount_pct: number;
              status: string;
            }
          | undefined;
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '✅ موجودی به‌روزرسانی شد.' });
        if (c) await sendCustomerCard(c);
        return;
      }

      if (data.startsWith('adm_cust_agent:')) {
        const cid = data.split(':')[1];
        const row = db.prepare(`SELECT is_agent FROM bot_customers WHERE id = ? AND bot_id = ?`).get(cid, botId) as
          | { is_agent: number }
          | undefined;
        if (row) {
          const next = row.is_agent ? 0 : 1;
          db.prepare(`UPDATE bot_customers SET is_agent = ?, agent_discount_pct = ? WHERE id = ?`).run(next, next ? 20 : 0, cid);
          await telegramApi(token, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: next ? '🌟 کاربر نماینده (۲۰٪) شد' : 'نمایندگی لغو شد',
          });
          const c = db.prepare(`SELECT * FROM bot_customers WHERE id = ?`).get(cid) as Parameters<typeof sendCustomerCard>[0];
          if (c) await sendCustomerCard(c);
        }
        return;
      }

      if (data.startsWith('adm_cust_ban:')) {
        const cid = data.split(':')[1];
        const row = db.prepare(`SELECT status FROM bot_customers WHERE id = ? AND bot_id = ?`).get(cid, botId) as
          | { status: string }
          | undefined;
        if (row) {
          const next = row.status === 'active' ? 'banned' : 'active';
          db.prepare(`UPDATE bot_customers SET status = ? WHERE id = ?`).run(next, cid);
          await telegramApi(token, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: next === 'banned' ? '🚫 کاربر مسدود شد' : '✅ رفع مسدودیت انجام شد',
          });
          const c = db.prepare(`SELECT * FROM bot_customers WHERE id = ?`).get(cid) as Parameters<typeof sendCustomerCard>[0];
          if (c) await sendCustomerCard(c);
        }
        return;
      }

      if (data === 'adm_hub:payments') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const pending = db
          .prepare(
            `SELECT p.id, p.amount_toman, p.receipt_note, c.telegram_id
             FROM bot_payments p LEFT JOIN bot_customers c ON c.id = p.customer_id
             WHERE p.bot_id = ? AND p.status = 'pending' ORDER BY p.created_at DESC LIMIT 8`
          )
          .all(botId) as Array<{ id: string; amount_toman: number; receipt_note: string; telegram_id: string }>;
        if (pending.length === 0) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '✅ هیچ رسید در انتظار بررسی وجود ندارد.' });
          return;
        }
        for (const p of pending) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `💵 رسید در انتظار\n👤 کاربر: ${p.telegram_id}\n💰 مبلغ: ${p.amount_toman.toLocaleString('fa-IR')} تومان\n📝 ${p.receipt_note}`,
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '✅ تایید و شارژ', callback_data: `adm_pay_ok:${p.id}`, style: 'success' },
                  { text: '❌ رد رسید', callback_data: `adm_pay_no:${p.id}`, style: 'danger' },
                ],
              ],
            },
          });
        }
        return;
      }

      if (data === 'adm_hub:tickets') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const tks = db
          .prepare(
            `SELECT t.id, t.subject, t.messages_json, c.telegram_id
             FROM bot_tickets t LEFT JOIN bot_customers c ON c.id = t.customer_id
             WHERE t.bot_id = ? AND t.status != 'closed' ORDER BY t.updated_at DESC LIMIT 8`
          )
          .all(botId) as Array<{ id: string; subject: string; messages_json: string; telegram_id: string }>;
        if (tks.length === 0) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '✅ تیکت بازی وجود ندارد.' });
          return;
        }
        for (const t of tks) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `🎫 تیکت از ${t.telegram_id || 'کاربر'}\nموضوع: ${t.subject}`,
            reply_markup: {
              inline_keyboard: [[{ text: '✍️ پاسخ به این تیکت', callback_data: `adm_ticket_reply:${t.id}` }]],
            },
          });
        }
        return;
      }

      if (data.startsWith('adm_ticket_reply:')) {
        const tid = data.split(':')[1];
        childCustomerStep.set(admKey, 'adm_ticket_msg');
        childAdminDraft.set(admKey, { action: 'reply_ticket', targetId: tid });
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '✍️ متن پاسخ خود را بفرستید تا مستقیماً به کاربر ارسال شود:',
        });
        return;
      }

      if (data === 'adm_hub:discounts') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const discs = db
          .prepare(`SELECT id, code, discount_percent, used_count, max_uses FROM bot_discounts WHERE bot_id = ?`)
          .all(botId) as Array<{ id: string; code: string; discount_percent: number; used_count: number; max_uses: number }>;
        const rows = discs.map((d) => [
          { text: `🗑 حذف ${d.code} (${d.discount_percent}% | ${d.used_count}/${d.max_uses})`, callback_data: `adm_disc_del:${d.id}` },
        ]);
        rows.push([{ text: '➕ ساخت کد تخفیف جدید', callback_data: 'adm_disc_add' }]);
        rows.push([{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm_hub:main' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: discs.length === 0 ? '🎁 کد تخفیفی ثبت نشده است.' : `🎁 کدهای تخفیف (${discs.length}):`,
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (data === 'adm_disc_add') {
        childCustomerStep.set(admKey, 'adm_disc_input');
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🎁 کد تخفیف، درصد و سقف تعداد را با فاصله بفرستید (مثال: POMP20 20 100):',
        });
        return;
      }

      if (data.startsWith('adm_disc_del:')) {
        const did = data.split(':')[1];
        db.prepare(`DELETE FROM bot_discounts WHERE id = ? AND bot_id = ?`).run(did, botId);
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🗑 کد تخفیف حذف شد.' });
        return;
      }

      if (data === 'adm_hub:shop') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const currentSiteUrl = sanitizeWebsiteUrl(settings.website_url);
        const extraGbPrice = Number(settings.extra_gb_price_toman) || 3000;
        const hasZarinpal = Boolean(String(settings.zarinpal_merchant || '').trim());
        const hasNowpay = Boolean(String(settings.nowpayments_api_key || '').trim());
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '💰 تنظیمات فروشگاه، درگاه‌های آنلاین، سایت و متن‌ها:',
            `🌐 سایت اختصاصی ربات: ${currentSiteUrl || 'ثبت‌نشده'}`,
            `💳 شماره کارت فعلی: ${settings.card_number || 'ثبت‌نشده'}`,
            `👤 صاحب کارت: ${settings.card_owner || 'ثبت‌نشده'}`,
            `💠 درگاه زرین‌پال: ${hasZarinpal ? '🟢 متصل' : 'ثبت‌نشده'}`,
            `🪙 درگاه ارزی NOWPayments: ${hasNowpay ? '🟢 متصل' : 'ثبت‌نشده'}`,
            `📞 پشتیبانی: ${settings.support_username || '@NovaTunneli'}`,
            `🎁 پاداش زیرمجموعه: ${(Number(settings.referral_bonus_toman) || 5000).toLocaleString('fa-IR')} تومان`,
            `➕ تعرفه هر گیگ حجم اضافه: ${extraGbPrice.toLocaleString('fa-IR')} تومان`,
          ].join('\n'),
          reply_markup: {
            inline_keyboard: [
              [{ text: '🌐 تنظیم آدرس سایت اختصاصی ربات', callback_data: 'adm_set:website_url', style: 'primary' }],
              [
                { text: '💳 تغییر شماره کارت', callback_data: 'adm_set:card_number', style: 'success' },
                { text: '👤 نام صاحب کارت', callback_data: 'adm_set:card_owner' },
              ],
              [
                { text: '💠 مرچنت کد زرین‌پال', callback_data: 'adm_set:zarinpal_merchant', style: 'primary' },
                { text: '🪙 کلید NOWPayments', callback_data: 'adm_set:nowpayments_api_key', style: 'primary' },
              ],
              [
                { text: '📞 آیدی پشتیبانی', callback_data: 'adm_set:support_username' },
                { text: '🎁 پاداش زیرمجموعه', callback_data: 'adm_set:referral_bonus_toman' },
              ],
              [
                { text: '➕ قیمت هر گیگ حجم اضافه', callback_data: 'adm_set:extra_gb_price_toman', style: 'primary' },
                { text: '📚 متن آموزش اتصال', callback_data: 'adm_set:tutorial_text' },
              ],
              [
                { text: '📜 متن قوانین سرویس', callback_data: 'adm_set:rules_text', style: 'primary' },
                { text: '📝 متن خوشامدگویی (/start)', callback_data: 'adm_set:welcome_message' },
              ],
              [{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm_hub:main' }],
            ],
          },
        });
        return;
      }

      if (data === 'adm_forced:menu' || data === 'adm_set:forced_channel') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const forcedRaw = String(settings.forced_channel || '').trim();
        const entries = parseForcedChannels(forcedRaw);
        const inline_keyboard: Array<Array<{ text: string; callback_data: string }>> = entries.map((e, i) => [
          { text: `🗑 حذف ${i + 1}: ${e.displayLabel}`, callback_data: `adm_forced:del:${i}` },
        ]);
        inline_keyboard.push([{ text: '➕ افزودن کانال اجباری جدید', callback_data: 'adm_forced:add' }]);
        if (entries.length > 0) {
          inline_keyboard.push([
            { text: '🔍 تست دسترسی ربات در کانال‌ها', callback_data: 'adm_forced:verify' },
            { text: '🗑 پاک کردن همه', callback_data: 'adm_forced:clear' },
          ]);
        }
        inline_keyboard.push([{ text: '🔙 بازگشت به ماژول‌ها', callback_data: 'adm_hub:features' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `📣 مدیریت چندکاناله عضویت اجباری (${entries.length} کانال فعال):`,
            '',
            entries.length === 0
              ? 'هیچ کانالی تنظیم نشده است.'
              : entries.map((e, i) => `${i + 1}. ${e.displayLabel}${e.inviteUrl ? ` (${e.inviteUrl})` : ''}`).join('\n'),
            '',
            'توجه: این ربات باید در تمام کانال‌های بالا ادمین باشد.',
          ].join('\n'),
          reply_markup: { inline_keyboard },
        });
        return;
      }

      if (data === 'adm_forced:add') {
        childCustomerStep.set(admKey, 'adm_forced_add_input');
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '➕ آیدی کانال جدید را برای اضافه شدن به لیست ارسال کنید:',
            '• کانال عمومی: @ChannelUsername',
            '• کانال خصوصی: -1001234567890|https://t.me/+InviteLink',
            '• می‌توانید چند کانال را با ویرگول یا خط جدید همزمان بفرستید.',
          ].join('\n'),
        });
        return;
      }

      if (data.startsWith('adm_forced:del:')) {
        const idx = Number.parseInt(data.split(':')[2] || '-1', 10);
        const entries = parseForcedChannels(String(settings.forced_channel || '').trim());
        if (idx >= 0 && idx < entries.length) {
          entries.splice(idx, 1);
          const nextSettings = { ...settings, forced_channel: serializeForcedChannels(entries) };
          db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
            JSON.stringify(nextSettings),
            new Date().toISOString(),
            botId
          );
          await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🗑 کانال حذف شد.' });
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `✅ کانال حذف شد. کانال‌های فعال (${entries.length}):\n${entries.map((e, i) => `${i + 1}. ${e.displayLabel}`).join('\n') || 'ندارد'}`,
          });
        } else {
          await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        }
        return;
      }

      if (data === 'adm_forced:clear') {
        const nextSettings = { ...settings, forced_channel: '' };
        db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
          JSON.stringify(nextSettings),
          new Date().toISOString(),
          botId
        );
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🗑 همه کانال‌ها پاک شدند.' });
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '✅ تمام کانال‌های جوین اجباری این ربات حذف شدند.' });
        return;
      }

      if (data === 'adm_forced:verify') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🔍 در حال بررسی...' });
        const results = await verifyBotForcedChannels(token, String(settings.forced_channel || '').trim());
        const lines =
          results.length === 0
            ? ['هیچ کانالی ثبت نشده است.']
            : results.map((r, i) => `${i + 1}. ${r.displayLabel}: ${r.ok ? '✅ ربات ادمین است' : `⚠️ ${r.message}`}`);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `🔍 نتیجه بررسی دسترسی ربات در کانال‌ها:\n\n${lines.join('\n')}`,
        });
        return;
      }

      if (data === 'adm_hub:proxies') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const proxies = Array.isArray(settings.proxies) ? (settings.proxies as BotProxyItem[]) : [];
        const rows: TgInlineButton[][] = proxies.map((p, idx) => [
          { text: `⚡ ${p.label}`, url: p.url, style: 'success' },
          { text: '🗑 حذف', callback_data: `adm_proxy_del:${idx}`, style: 'danger' },
        ]);
        rows.push([{ text: '➕ افزودن پروکسی MTProto / SOCKS5 جدید', callback_data: 'adm_proxy_add', style: 'primary' }]);
        rows.push([{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm_hub:main', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            proxies.length === 0
              ? '⚡ هنوز پروکسی فعالی ثبت نشده است.\nمی‌توانید لینک‌های t.me/proxy یا tg://proxy یا server:port:secret را اضافه کنید تا کاربران با یک کلیک به تلگرام متصل شوند:'
              : `⚡ لیست پروکسی‌های فعال ربات (${proxies.length}):`,
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (data === 'adm_proxy_add') {
        childCustomerStep.set(admKey, 'adm_proxy_input');
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '⚡ لینک پروکسی MTProto یا SOCKS5 خود را بفرستید:',
            '• نمونه لینک: https://t.me/proxy?server=1.2.3.4&port=443&secret=ee...',
            '• یا با نام دلخواه: سرور آلمان | https://t.me/proxy?server=...',
            '• یا چند خط همزمان ارسال کنید!',
          ].join('\n'),
        });
        return;
      }

      if (data.startsWith('adm_proxy_del:')) {
        const idx = Number.parseInt(data.split(':')[1] || '-1', 10);
        const proxies = Array.isArray(settings.proxies) ? [...(settings.proxies as BotProxyItem[])] : [];
        if (idx >= 0 && idx < proxies.length) {
          proxies.splice(idx, 1);
          const nextSettings = { ...settings, proxies };
          db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
            JSON.stringify(nextSettings),
            new Date().toISOString(),
            botId
          );
          await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🗑 پروکسی حذف شد.' });
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `✅ پروکسی حذف شد. تعداد باقی‌مانده: ${proxies.length}`,
          });
        } else {
          await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        }
        return;
      }

      if (data.startsWith('adm_set:')) {
        const field = data.split(':')[1];
        childCustomerStep.set(admKey, `adm_set_val:${field}`);
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `✏️ مقدار جدید برای «${field}» را ارسال کنید:`,
        });
        return;
      }

      if (data === 'adm_hub:features') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const { vpnOn, testOn, gamesOn, anonOn, aiOn, proxyOn, qrOn } = effFlags;
        const maintOn = Boolean(settings.maintenance_mode);
        const isBotOnline = bot.status === 'active';
        const forcedCount = parseForcedChannels(String(settings.forced_channel || '').trim()).length;

        const statusLines = [
          '⚙️ وضعیت ماژول‌ها، دکمه‌های ربات و جوین اجباری:',
          `📡 دسترسی کاربران عادی: ${isBotOnline ? '🟢 روشن برای همه' : '🔴 خاموش برای کاربران (برای شما همیشه روشن)'}`,
        ];
        const kbRows: TgInlineButton[][] = [];

        if (botMode === 'vpn_shop' || botMode === 'digital_store' || botMode === 'vip_subscription') {
          statusLines.push(`🌐 فروشگاه و فروش اشتراک: ${vpnOn ? '🟢 فعال' : '🔴 غیرفعال'}`);
          if (botMode === 'vpn_shop') {
            statusLines.push(`🔑 سرویس تست رایگان: ${testOn ? '🟢 فعال' : '🔴 غیرفعال'}`);
            kbRows.push([
              { text: `🌐 فروشگاه VPN (${vpnOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:vpn', style: vpnOn ? 'success' : 'danger' },
              { text: `🔑 سرویس تست (${testOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:test', style: testOn ? 'success' : 'danger' },
            ]);
          } else {
            kbRows.push([
              { text: `🌐 فروشگاه (${vpnOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:vpn', style: vpnOn ? 'success' : 'danger' },
            ]);
          }
          kbRows.push([{ text: `🛠 حالت تعمیرات (${maintOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:maint', style: maintOn ? 'danger' : 'primary' }]);
        } else if (botMode === 'proxy_bot' || botMode === 'vip_proxy_hub' || botMode === 'anti_filter_uploader') {
          statusLines.push(`⚡ بخش پروکسی تلگرام: ${proxyOn ? '🟢 فعال' : '🔴 غیرفعال'}`);
          const row: TgInlineButton[] = [
            { text: `⚡ پروکسی (${proxyOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:proxy', style: proxyOn ? 'success' : 'danger' },
          ];
          if (botMode === 'anti_filter_uploader') {
            statusLines.push(`📲 ابزار ساخت QR کد: ${qrOn ? '🟢 فعال' : '🔴 غیرفعال'}`);
            row.push({ text: `📲 ابزار QR (${qrOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:qr', style: qrOn ? 'success' : 'danger' });
          }
          kbRows.push(row);
          kbRows.push([{ text: `🛠 حالت تعمیرات (${maintOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:maint', style: maintOn ? 'danger' : 'primary' }]);
        } else if (botMode !== 'all_in_one') {
          if (botMode === 'game_center' || botMode === 'giveaway_club') {
            statusLines.push(`🎮 بازی و سرگرمی و سکه: ${gamesOn ? '🟢 فعال' : '🔴 غیرفعال'}`);
            kbRows.push([{ text: `🎮 بازی و سکه (${gamesOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:games', style: gamesOn ? 'success' : 'danger' }]);
          } else if (botMode === 'anon_messenger') {
            statusLines.push(`💌 پیام و لینک ناشناس: ${anonOn ? '🟢 فعال' : '🔴 غیرفعال'}`);
            kbRows.push([{ text: `💌 پیام ناشناس (${anonOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:anon', style: anonOn ? 'success' : 'danger' }]);
          } else if (botMode === 'downloader_ai' || botMode === 'ai_translator') {
            statusLines.push(`🧠 هوش مصنوعی / ترجمه: ${aiOn ? '🟢 فعال' : '🔴 غیرفعال'}`);
            const aiRow: TgInlineButton[] = [
              { text: `🧠 هوش مصنوعی (${aiOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:ai_chat', style: aiOn ? 'success' : 'primary' },
            ];
            if (botMode === 'downloader_ai') {
              statusLines.push(`📲 ابزار ساخت QR کد: ${qrOn ? '🟢 فعال' : '🔴 غیرفعال'}`);
              aiRow.push({ text: `📲 ابزار QR (${qrOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:qr', style: qrOn ? 'success' : 'danger' });
            }
            kbRows.push(aiRow);
          } else if (botMode === 'file_uploader') {
            statusLines.push(`📲 ابزار ساخت QR کد: ${qrOn ? '🟢 فعال' : '🔴 غیرفعال'}`);
            kbRows.push([{ text: `📲 ابزار QR (${qrOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:qr', style: qrOn ? 'success' : 'danger' }]);
          }
          kbRows.push([{ text: `🛠 حالت تعمیرات (${maintOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:maint', style: maintOn ? 'danger' : 'primary' }]);
        } else {
          statusLines.push(
            `🌐 فروشگاه و فروش اشتراک: ${vpnOn ? '🟢 فعال' : '🔴 غیرفعال'}`,
            `🔑 سرویس تست رایگان: ${testOn ? '🟢 فعال' : '🔴 غیرفعال'}`,
            `⚡ بخش پروکسی تلگرام: ${proxyOn ? '🟢 فعال' : '🔴 غیرفعال'}`,
            `📲 ابزار ساخت QR کد: ${qrOn ? '🟢 فعال' : '🔴 غیرفعال'}`,
            `🎮 بازی و سرگرمی و سکه: ${gamesOn ? '🟢 فعال' : '🔴 غیرفعال'}`,
            `💌 پیام و لینک ناشناس: ${anonOn ? '🟢 فعال' : '🔴 غیرفعال'}`,
            `🧠 گفتگوی هوش مصنوعی: ${aiOn ? '🟢 فعال' : '🔴 غیرفعال'}`
          );
          kbRows.push(
            [
              { text: `🌐 فروشگاه (${vpnOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:vpn', style: vpnOn ? 'success' : 'danger' },
              { text: `🔑 سرویس تست (${testOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:test', style: testOn ? 'success' : 'danger' },
            ],
            [
              { text: `⚡ پروکسی (${proxyOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:proxy', style: proxyOn ? 'success' : 'danger' },
              { text: `📲 ابزار QR (${qrOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:qr', style: qrOn ? 'success' : 'danger' },
            ],
            [
              { text: `🎮 بازی و سکه (${gamesOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:games', style: gamesOn ? 'success' : 'danger' },
              { text: `💌 پیام ناشناس (${anonOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:anon', style: anonOn ? 'success' : 'danger' },
            ],
            [
              { text: `🧠 هوش مصنوعی (${aiOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:ai_chat', style: aiOn ? 'success' : 'primary' },
              { text: `🛠 تعمیرات (${maintOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:maint', style: maintOn ? 'danger' : 'primary' },
            ]
          );
        }

        const siteOnlyOn = Boolean(settings.site_button_only) || botMode === 'site_button_only';
        statusLines.push(
          `🌐 حالت فقط دکمه سایت (باز برای همه): ${siteOnlyOn ? '🟢 فعال' : '🔴 غیرفعال'}`,
          `🛠 حالت تعمیرات ربات: ${maintOn ? '🟠 فعال' : '🟢 غیرفعال'}`,
          `📣 کانال‌های جوین اجباری: ${forcedCount > 0 ? `${forcedCount} کانال (${settings.forced_channel})` : 'غیرفعال'}`
        );
        kbRows.push(
          [{ text: `🌐 حالت فقط دکمه سایت (${siteOnlyOn ? 'روشن' : 'خاموش'})`, callback_data: 'adm_feat_toggle:site_only', style: siteOnlyOn ? 'success' : 'primary' }],
          [{ text: `📣 مدیریت کانال‌های جوین اجباری (${forcedCount} کانال)`, callback_data: 'adm_forced:menu', style: 'primary' }],
          [
            { text: '🟢 قفل ۲۴/۷ دائمی (همیشه روشن و آنلاین)', callback_data: 'adm_feat_toggle:power_on', style: 'success' },
          ],
          [{ text: '🔙 بازگشت به پنل مدیریت', callback_data: 'adm_hub:main', style: 'danger' }]
        );

        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: statusLines.join('\n'),
          reply_markup: { inline_keyboard: kbRows },
        });
        return;
      }

      if (data.startsWith('adm_feat_toggle:')) {
        const feat = data.split(':')[1];
        if (feat === 'power_off') {
          db.prepare(`UPDATE bots SET status = 'active', last_error = NULL, updated_at = ? WHERE id = ?`).run(
            new Date().toISOString(),
            botId
          );
          await childBotManager.startBot(botId);
          await telegramApi(token, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: '🔒 قفل ۲۴/۷ فعال است — ربات هرگز خاموش نمی‌شود!',
            show_alert: true,
          });
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `🟢 <b>قفل ۲۴/۷ دائمی فعال است</b>\n\nربات <b>@${bot.bot_username}</b> برای همیشه روشن و آنلاین می‌ماند و از هیچ بخشی خاموش نمی‌شود:`,
            parse_mode: 'HTML',
            reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
          });
          return;
        }
        if (feat === 'power_on') {
          await childBotManager.startBot(botId);
          await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🟢 ربات در وضعیت ۲۴/۷ دائمی فعال و متصل است.' });
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `🟢 <b>ربات @${bot.bot_username} برای تمام کاربران روشن و فعال شد!</b>`,
            parse_mode: 'HTML',
            reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
          });
          return;
        }
        if (botMode === 'vpn_shop' && ['proxy', 'qr', 'games', 'anon', 'ai_chat'].includes(feat)) {
          await telegramApi(token, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: 'این ربات در قالب تخصصی VPN است و ماژول‌های متفرقه غیرفعال هستند.',
            show_alert: true,
          });
          return;
        }
        if ((botMode === 'proxy_bot' || botMode === 'vip_proxy_hub') && ['vpn', 'test', 'qr', 'games', 'anon', 'ai_chat'].includes(feat)) {
          await telegramApi(token, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: 'این ربات در قالب تخصصی پروکسی است.',
            show_alert: true,
          });
          return;
        }
        const nextSettings = { ...settings };
        if (feat === 'vpn') nextSettings.vpn_enabled = !(settings.vpn_enabled !== false);
        if (feat === 'test') nextSettings.test_account_enabled = !(settings.test_account_enabled !== false);
        if (feat === 'proxy') nextSettings.proxy_enabled = !(settings.proxy_enabled !== false);
        if (feat === 'qr') nextSettings.qr_enabled = !qrToolEnabled;
        if (feat === 'games') nextSettings.games_enabled = !(settings.games_enabled !== false);
        if (feat === 'anon') nextSettings.anon_chat_enabled = !(settings.anon_chat_enabled !== false);
        if (feat === 'ai_chat') nextSettings.ai_chat_enabled = !Boolean(settings.ai_chat_enabled);
        if (feat === 'maint') nextSettings.maintenance_mode = !Boolean(settings.maintenance_mode);
        if (feat === 'site_only') nextSettings.site_button_only = !Boolean(settings.site_button_only);
        db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
          JSON.stringify(nextSettings),
          new Date().toISOString(),
          botId
        );
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '✅ وضعیت ماژول تغییر یافت.' });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '✅ دکمه‌های منوی ربات با تنظیمات جدید به‌روزرسانی شد.',
          reply_markup: getChildMainKeyboard(isAdmin, nextSettings),
        });
        return;
      }

      if (data === 'adm_hub:broadcast') {
        childCustomerStep.set(admKey, 'adm_broadcast_msg');
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '📨 متن پیام همگانی را بفرستید تا برای تمام کاربران فعال این ربات ارسال شود:',
        });
        return;
      }

      if (data === 'adm_hub:admins') {
        childCustomerStep.set(admKey, 'adm_admin_manage');
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `👨‍🔧 ادمین‌های فعلی این ربات:\n${adminIds.join('\n') || 'ندارد'}`,
            '',
            'برای افزودن ادمین جدید آیدی عددی را با + بفرستید (مثال: +123456789)',
            'برای حذف ادمین آیدی عددی را با - بفرستید (مثال: -123456789)',
          ].join('\n'),
        });
        return;
      }
    }

    // Inline Admin Receipt Approval inside Telegram
    if ((data.startsWith('adm_pay_ok:') || data.startsWith('adm_pay_no:')) && isAdmin) {
      const paymentId = data.split(':')[1];
      const approve = data.startsWith('adm_pay_ok:');
      const pay = db
        .prepare(`SELECT * FROM bot_payments WHERE id = ? AND bot_id = ?`)
        .get(paymentId, botId) as { id: string; customer_id: string; amount_toman: number; status: string } | undefined;
      if (!pay || pay.status !== 'pending') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'این رسید قبلاً بررسی شده است.' });
        return;
      }
      const nextStatus = approve ? 'approved' : 'rejected';
      db.transaction(() => {
        db.prepare(`UPDATE bot_payments SET status = ?, reviewed_at = ? WHERE id = ?`).run(
          nextStatus,
          new Date().toISOString(),
          pay.id
        );
        if (approve && pay.amount_toman > 0) {
          db.prepare(`UPDATE bot_customers SET balance_toman = balance_toman + ? WHERE id = ?`).run(
            pay.amount_toman,
            pay.customer_id
          );
        }
      })();

      const targetCust = db.prepare(`SELECT telegram_id FROM bot_customers WHERE id = ?`).get(pay.customer_id) as
        | { telegram_id: string }
        | undefined;
      if (targetCust) {
        await telegramApi(token, 'sendMessage', {
          chat_id: targetCust.telegram_id,
          text: approve
            ? `✅ رسید واریز شما به مبلغ ${pay.amount_toman.toLocaleString('fa-IR')} تومان تایید و کیف پول شما شارژ شد.`
            : '❌ رسید پرداخت شما توسط مدیریت رد شد.',
        });
      }
      await telegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: approve ? '✅ رسید تایید و شارژ شد.' : '❌ رسید رد شد.',
      });
      return;
    }

    if ((data.startsWith('adm_reseller_ok:') || data.startsWith('adm_reseller_no:')) && isAdmin) {
      const custId = data.split(':')[1];
      const approve = data.startsWith('adm_reseller_ok:');
      const targetCust = db.prepare(`SELECT id, telegram_id, first_name FROM bot_customers WHERE id = ? AND bot_id = ?`).get(custId, botId) as
        | { id: string; telegram_id: string; first_name: string }
        | undefined;
      if (!targetCust) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'کاربر یافت نشد.' });
        return;
      }
      if (approve) {
        db.prepare(`UPDATE bot_customers SET is_agent = 1, agent_discount_pct = 20 WHERE id = ?`).run(targetCust.id);
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: targetCust.telegram_id,
        text: approve
          ? `🌟 تبریک! درخواست نمایندگی شما در ${bot.shop_name} تایید شد و از این پس ۲۰٪ تخفیف دائمی در تمام خریدها دارید.`
          : '❌ درخواست نمایندگی شما در حال حاضر توسط مدیریت تایید نشد.',
      });
      await telegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: approve ? '🌟 کاربر به نماینده (۲۰٪) ارتقا یافت.' : 'درخواست رد شد.',
      });
      return;
    }

    if (data === 'check_join') {
      const ch = String(settings.forced_channel || '').trim();
      const joinState = await checkForcedChannelJoin(token, ch, cq.from.id);
      if (!joinState.joined) {
        await telegramApi(token, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '❌ هنوز عضو کانال نشده‌اید!',
          show_alert: true,
        });
        return;
      }
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '✅ عضویت شما تایید شد!' });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ عضویت شما تایید شد! به ${bot.shop_name} خوش آمدید:`,
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `💎 منوی شیشه‌ای ${bot.shop_name}\nبرای استفاده سریع از هر بخش روی دکمه رنگی مورد نظر بزنید:`,
        reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
      });
      return;
    }

    if (data.startsWith('cmenu:')) {
      const action = data.slice(6) || 'home';
      const stepKey = `${botId}:${tgId}`;
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });

      if (action === 'home') {
        childCustomerStep.set(stepKey, 'home');
        const ownerBanner =
          bot.status !== 'active' && isAdmin
            ? '🔴 <i>توجه: ربات در حال حاضر برای کاربران عادی خاموش است — شما به عنوان مالک/ادمین دسترسی کامل دارید.</i>\n\n'
            : '';
        const welcomeText =
          ownerBanner +
          (String(settings.welcome_message || '').trim() ||
            `💎 <b>منوی اصلی ${bot.shop_name}</b>\nلطفاً گزینه مورد نظر را از منوی شیشه‌ای زیر انتخاب کنید:`);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: welcomeText,
          parse_mode: 'HTML',
          reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
        });
        return;
      }

      if (action === 'buy' || action === 'buy_all' || action.startsWith('buy_cat')) {
        if (!effFlags.vpnOn) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '🛍 بخش فروشگاه در حال حاضر غیرفعال است.',
            reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
          });
          return;
        }
        const catFilter = data.startsWith('cmenu:buy_cat:') ? decodeURIComponent(data.slice('cmenu:buy_cat:'.length)) : null;
        const products = db
          .prepare(`SELECT id, name_product, category, price_toman, volume_gb, duration_days FROM bot_products WHERE bot_id = ? AND status = 'active' AND is_test_account = 0 ORDER BY price_toman ASC`)
          .all(botId) as Array<{ id: string; name_product: string; category: string; price_toman: number; volume_gb: number; duration_days: number }>;

        const categories = Array.from(new Set(products.map((p) => (p.category || 'عمومی').trim()).filter(Boolean)));
        if (action === 'buy' && !catFilter && categories.length > 1) {
          const catRows: TgInlineButton[][] = [];
          for (let i = 0; i < categories.length; i += 2) {
            const pair = categories.slice(i, i + 2).map((cat) => ({
              text: `🌍 ${cat} (${products.filter((p) => (p.category || 'عمومی').trim() === cat).length})`,
              callback_data: `cmenu:buy_cat:${encodeURIComponent(cat)}`,
              style: 'primary' as TgButtonStyle,
            }));
            catRows.push(pair);
          }
          catRows.push([{ text: '📦 نمایش همه پلن‌ها', callback_data: 'cmenu:buy_all', style: 'primary' }]);
          if (botMode !== 'digital_store') {
            catRows.push([{ text: '🎛 خرید حجم و زمان دلخواه (سفارشی)', callback_data: 'cmenu:custom_buy', style: 'success' }]);
          }
          catRows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `🛍 <b>دسته‌بندی و لوکیشن سرویس‌های ${bot.shop_name}</b>\n━━━━━━━━━━━━━━━━━━━━━━\n💰 موجودی کیف پول شما: <b>${customer.balance_toman.toLocaleString('fa-IR')}</b> تومان${customer.agent_discount_pct > 0 ? `\n🌟 تخفیف نمایندگی فعال شما: <b>${customer.agent_discount_pct}%</b>` : ''}\n\nلطفاً کشور یا دسته‌بندی مورد نظر را انتخاب کنید:`,
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: catRows },
          });
          return;
        }

        const filtered = catFilter
          ? products.filter((p) => (p.category || 'عمومی').trim() === catFilter)
          : products;
        const discPct = customer.agent_discount_pct || 0;
        const rows: TgInlineButton[][] = filtered.map((p) => {
          const effectivePrice = Math.max(0, Math.round(p.price_toman * (1 - discPct / 100)));
          return [
            {
              text: `💎 ${p.name_product} (${p.volume_gb}GB · ${p.duration_days} روز) — ${effectivePrice.toLocaleString('fa-IR')} ت`,
              callback_data: `buy_product:${p.id}`,
              style: 'primary',
            },
          ];
        });
        if (botMode !== 'digital_store') {
          rows.push([{ text: '🎛 خرید حجم و زمان دلخواه (سفارشی)', callback_data: 'cmenu:custom_buy', style: 'success' }]);
        }
        if (categories.length > 1) {
          rows.push([{ text: '🌍 بازگشت به دسته‌بندی‌ها', callback_data: 'cmenu:buy', style: 'primary' }]);
        }
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            filtered.length === 0
              ? '🛍 <b>فروشگاه سرویس‌های اختصاصی</b>\n━━━━━━━━━━━━━━━━━━━━━━\nهنوز پلن آماده‌ای ثبت نشده است، اما می‌توانید با گزینه زیر پلن دلخواه خود را بسازید و تحویل بگیرید:'
              : `🛍 <b>ویترین پلن‌های اختصاصی ${bot.shop_name}${catFilter ? ` (${catFilter})` : ''}</b>\n━━━━━━━━━━━━━━━━━━━━━━\n💰 موجودی کیف پول شما: <b>${customer.balance_toman.toLocaleString('fa-IR')}</b> تومان${discPct > 0 ? `\n🌟 قیمت‌ها با <b>${discPct}% تخفیف نمایندگی</b> محاسبه شده‌اند.` : ''}\n\nیکی از پلن‌های زیر را انتخاب کنید:`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action === 'custom_buy') {
        if (!effFlags.vpnOn) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '🛍 بخش فروشگاه در حال حاضر غیرفعال است.',
            reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
          });
          return;
        }
        const perGb = Number(settings.extra_gb_price_toman) || 3000;
        childCustomerStep.set(stepKey, 'awaiting_custom_plan');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '🎛 <b>ساخت و خرید پلن دلخواه (سفارشی)</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            `💵 تعرفه هر گیگابایت ترافیک: <b>${perGb.toLocaleString('fa-IR')} تومان</b>`,
            `💰 موجودی کیف پول شما: <b>${customer.balance_toman.toLocaleString('fa-IR')} تومان</b>`,
            '',
            '📥 لطفاً <b>حجم (GB)</b> و <b>مدت (روز)</b> را به یکی از فرمت‌های زیر ارسال کنید:',
            '• <code>50 30</code>  <i>(۵۰ گیگابایت · ۳۰ روزه)</i>',
            '• <code>100 | 60</code>  <i>(۱۰۰ گیگابایت · ۶۰ روزه)</i>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🏠 انصراف و بازگشت', callback_data: 'cmenu:home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'test') {
        if (!effFlags.testOn) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '🔑 سرویس تست رایگان موقتاً غیرفعال است.',
            reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }]] },
          });
          return;
        }
        const testProducts = db
          .prepare(`SELECT id, name_product, volume_gb, duration_days FROM bot_products WHERE bot_id = ? AND status = 'active' AND is_test_account = 1`)
          .all(botId) as Array<{ id: string; name_product: string; volume_gb: number; duration_days: number }>;
        if (testProducts.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: 'سرویس تست در حال حاضر ثبت نشده است.',
            reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }]] },
          });
          return;
        }
        const rows: TgInlineButton[][] = testProducts.map((p) => [
          { text: `🔑 ${p.name_product} (${p.volume_gb}GB / ${p.duration_days} روز)`, callback_data: `buy_product:${p.id}`, style: 'success' },
        ]);
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔑 سرویس تست رایگان را انتخاب کنید:',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action === 'services') {
        const orders = db
          .prepare(
            `SELECT o.id, o.vpn_username, o.subscription_url, o.volume_gb, o.status, o.expires_at, p.name_panel
             FROM bot_orders o
             LEFT JOIN bot_panels p ON p.id = o.panel_id
             WHERE o.bot_id = ? AND o.customer_id = ?
             ORDER BY o.created_at DESC LIMIT 8`
          )
          .all(botId, customer.id) as Array<{
          id: string;
          vpn_username: string;
          subscription_url: string;
          volume_gb: number;
          status: string;
          expires_at: string;
          name_panel: string | null;
        }>;
        if (orders.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '⛔️ شما هنوز هیچ سرویس فعالی ندارید.',
            reply_markup: {
              inline_keyboard: [
                [{ text: '🛍 خرید اشتراک جدید', callback_data: 'cmenu:buy', style: 'success' }],
                [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
              ],
            },
          });
          return;
        }
        const lines = orders.map(
          (o, i) =>
            `${i + 1}. <code>${o.vpn_username}</code> (${o.volume_gb}GB · ${o.name_panel || 'سرور اختصاصی'}) — ${o.status === 'active' ? '🟢 فعال' : '🔴 غیرفعال'}\n⏳ اعتبار: ${formatFaExpiry(o.expires_at)}`
        );
        const rows: TgInlineButton[][] = orders.map((o) => [
          { text: `🔧 مدیریت ${o.vpn_username}`, callback_data: `svc_detail:${o.id}`, style: 'primary' },
          { text: '📊 مصرف', callback_data: `svc_usage:${o.id}`, style: 'success' },
          { text: '⏳ تمدید', callback_data: `svc_renew:${o.id}` },
        ]);
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `📡 <b>سرویس‌های شما</b> (برای دریافت لینک، QR کد، حجم اضافه یا انتقال روی «🔧 مدیریت» بزنید):\n\n${lines.join('\n\n')}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action === 'tutorial') {
        const customTutorial = String(settings.tutorial_text || '').trim();
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            customTutorial ||
            [
              `📚 راهنمای اتصال به سرویس‌های ${bot.shop_name}:`,
              '',
              '📱 اندروید (Android): برنامه‌های v2rayNG یا Hiddify را نصب کنید و لینک اشتراک خود را کپی و در بخش Import from Clipboard وارد کنید.',
              '🍏 آیفون (iOS): برنامه‌های Streisand، V2Box یا Shadowrocket را از App Store نصب کرده و لینک اشتراک (Subscription URL) را اضافه کنید.',
              '💻 ویندوز و مک: از برنامه‌های v2rayN، Nekoray یا Hiddify استفاده کنید.',
              '',
              '💡 برای دریافت لینک و QR کد سرویس خود به بخش «📡 سرویس‌های من» بروید.',
            ].join('\n'),
          reply_markup: {
            inline_keyboard: [
              [{ text: '📡 رفتن به سرویس‌های من', callback_data: 'cmenu:services', style: 'primary' }],
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
            ],
          },
        });
        return;
      }

      if (action === 'rules') {
        const customRules = String(settings.rules_text || '').trim();
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            customRules ||
            [
              `📜 <b>قوانین و شرایط استفاده از سرویس‌های ${bot.shop_name}</b>`,
              '━━━━━━━━━━━━━━━━━━━━━━',
              '1️⃣ هر اشتراک متناسب با سقف کاربر/حجم تعریف‌شده است؛ از اشتراک‌گذاری خارج از ضوابط خودداری کنید.',
              '2️⃣ در صورت بروز مشکل یا کندی روی یک لوکیشن، قبل از هر چیز از بخش «📡 سرویس‌های من» لینک اشتراک را آپدیت یا با پشتیبانی تماس بگیرید.',
              '3️⃣ اکانت تست رایگان برای بررسی سرعت و کیفیت اتصال قبل از خرید است و برای هر کاربر فقط یک‌بار صادر می‌شود.',
              '4️⃣ تمدید سرویس و خرید حجم اضافه به‌صورت آنی و ۲۴ ساعته از کیف پول قابل انجام است.',
            ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🛍 مشاهده و خرید اشتراک', callback_data: 'cmenu:buy', style: 'success' }],
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
            ],
          },
        });
        return;
      }

      if (action === 'reseller') {
        const refCount = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_customers WHERE bot_id = ? AND referred_by = ?`).get(botId, tgId) as { c: number }
        ).c;
        const ordersCount = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_orders WHERE bot_id = ? AND customer_id = ?`).get(botId, customer.id) as { c: number }
        ).c;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `🌟 پنل نمایندگی فروش — ${bot.shop_name}`,
            '',
            `وضعیت حساب شما: ${customer.is_agent ? `🟢 نماینده فعال (${customer.agent_discount_pct}% تخفیف خودکار)` : '👤 کاربر عادی'}`,
            `🛍 تعداد کل سرویس‌های خریداری‌شده: ${ordersCount}`,
            `👥 زیرمجموعه‌های جذب‌شده: ${refCount}`,
            `💰 موجودی کیف پول: ${customer.balance_toman.toLocaleString('fa-IR')} تومان`,
            '',
            customer.is_agent
              ? '✅ تخفیف نمایندگی شما به‌صورت خودکار روی تمام خریدها و تمدیدها اعمال می‌شود.'
              : 'می‌توانید درخواست ارتقا به نماینده فروش (با ۲۰٪ تخفیف دائمی) را به مدیریت ارسال کنید:',
          ].join('\n'),
          reply_markup: {
            inline_keyboard: [
              ...(!customer.is_agent
                ? [[{ text: '📨 ارسال درخواست نمایندگی به مدیر', callback_data: 'reseller_apply', style: 'success' as TgButtonStyle }]]
                : [[{ text: '🛍 خرید با تعرفه نمایندگی', callback_data: 'cmenu:buy', style: 'success' as TgButtonStyle }]]),
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
            ],
          },
        });
        return;
      }

      if (action === 'history') {
        const pays = db
          .prepare(`SELECT amount_toman, status, created_at FROM bot_payments WHERE bot_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 6`)
          .all(botId, customer.id) as Array<{ amount_toman: number; status: string; created_at: string }>;
        const ords = db
          .prepare(`SELECT vpn_username, volume_gb, price_toman, created_at FROM bot_orders WHERE bot_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 6`)
          .all(botId, customer.id) as Array<{ vpn_username: string; volume_gb: number; price_toman: number; created_at: string }>;
        const payLines =
          pays.length === 0
            ? ['• واریزی ثبت نشده است.']
            : pays.map((p) => `• ${p.amount_toman.toLocaleString('fa-IR')} ت — ${p.status === 'approved' ? '✅ تایید' : p.status === 'rejected' ? '❌ رد' : '⏳ در انتظار'}`);
        const ordLines =
          ords.length === 0
            ? ['• خریدی ثبت نشده است.']
            : ords.map((o) => `• ${o.vpn_username} (${o.volume_gb}GB) — ${o.price_toman.toLocaleString('fa-IR')} ت`);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `📜 تاریخچه تراکنش‌ها و سفارش‌های شما در ${bot.shop_name}:`,
            '',
            '💳 آخرین واریزهای کیف پول:',
            ...payLines,
            '',
            '🛍 آخرین سفارش‌های سرویس:',
            ...ordLines,
          ].join('\n'),
          reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }]] },
        });
        return;
      }

      if (action === 'profile') {
        const activeOrdsCount = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_orders WHERE bot_id = ? AND customer_id = ? AND status = 'active'`).get(botId, customer.id) as { c: number }
        ).c;
        const refCount = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_customers WHERE bot_id = ? AND referred_by = ?`).get(botId, tgId) as { c: number }
        ).c;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `👤 مشخصات حساب شما در ${bot.shop_name}:`,
            '',
            `🆔 شناسه عددی: ${customer.telegram_id}`,
            `💰 موجودی کیف پول: ${customer.balance_toman.toLocaleString('fa-IR')} تومان`,
            ...(effFlags.gamesOn
              ? [`🪙 سکه‌های بازی: ${(customer.points || 0).toLocaleString('fa-IR')} سکه`]
              : [`📡 سرویس‌های فعال: ${activeOrdsCount} سرویس`, `👥 زیرمجموعه‌ها: ${refCount} نفر`]),
            customer.agent_discount_pct > 0 ? `🌟 تخفیف نمایندگی: ${customer.agent_discount_pct}%` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          reply_markup: {
            inline_keyboard: [
              [{ text: '💳 افزایش موجودی و ارسال رسید', callback_data: 'charge_wallet', style: 'success' }],
              [
                { text: '🎁 ثبت کد تخفیف', callback_data: 'apply_discount', style: 'primary' },
                { text: '📜 تاریخچه تراکنش‌ها', callback_data: 'cmenu:history' },
              ],
              ...(effFlags.isVpnMode
                ? [[{ text: '📜 قوانین و شرایط سرویس', callback_data: 'cmenu:rules', style: 'primary' as TgButtonStyle }]]
                : []),
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
            ],
          },
        });
        return;
      }

      if (action === 'ref') {
        const refCount = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_customers WHERE bot_id = ? AND referred_by = ?`).get(botId, tgId) as { c: number }
        ).c;
        const bonus = Number(settings.referral_bonus_toman) || 5000;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '👥 سیستم دعوت دوستان و کسب درآمد رایگان',
            '',
            `با دعوت هر دوست از طریق لینک اختصاصی زیر، مبلغ ${bonus.toLocaleString('fa-IR')} تومان هدیه به کیف پول شما اضافه می‌شود!`,
            '',
            `🔗 لینک دعوت شما:\nhttps://t.me/${bot.bot_username}?start=ref_${tgId}`,
            '',
            `📊 تعداد زیرمجموعه‌های شما: ${refCount} نفر`,
          ].join('\n'),
          reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }]] },
        });
        return;
      }

      if (action === 'anon') {
        if (!effFlags.anonOn) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '💌 بخش پیام ناشناس در این ربات غیرفعال است.',
            reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
          });
          return;
        }
        const anonLink = `https://t.me/${bot.bot_username}?start=anon_${tgId}`;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `💌 سیستم پیام ناشناس — ${bot.shop_name}`,
            '',
            'لینک اختصاصی دریافت پیام ناشناس شما:',
            anonLink,
            '',
            'هر کس با این لینک به ربات وارد شود می‌تواند بدون نام به شما پیام بفرستد و شما هم با دکمه پاسخ ناشناس جواب بدهید!',
          ].join('\n'),
          reply_markup: {
            inline_keyboard: [
              [{ text: '✉️ ارسال پیام ناشناس با آیدی عددی', callback_data: 'anon:send_id', style: 'primary' }],
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
            ],
          },
        });
        return;
      }

      if (action === 'proxies' || action === 'fetch_live_proxies') {
        if (!effFlags.proxyOn) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '⚡ بخش پروکسی در این ربات غیرفعال است.',
            reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
          });
          return;
        }
        const ownProxies = Array.isArray(settings.proxies) ? (settings.proxies as BotProxyItem[]) : [];
        const useLive = action === 'fetch_live_proxies' || ownProxies.length === 0;
        const liveProxies = useLive ? await fetchLiveMtprotoProxies() : [];
        const displayProxies = ownProxies.length > 0 && action === 'proxies' ? ownProxies : liveProxies;
        const rows: TgInlineButton[][] = displayProxies.slice(0, 12).map((p) => [
          { text: `⚡ اتصال سریع: ${p.label}`, url: p.url, style: 'success' },
        ]);
        rows.push([{ text: '🔄 دریافت پروکسی زنده و جدید', callback_data: 'cmenu:fetch_live_proxies', style: 'primary' }]);
        if (isAdmin) {
          rows.push([{ text: '➕ افزودن پروکسی اختصاصی خودم', callback_data: 'adm_hub:proxies', style: 'success' }]);
        }
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            displayProxies.length === 0
              ? `⚡ <b>مرکز مستقل پروکسی ${bot.shop_name}</b>\n━━━━━━━━━━━━━━━━━━━━━━\nدر حال حاضر سرورهای زنده پاسخ ندادند${isAdmin ? ' — از دکمه سبز پایین می‌توانید پروکسی اختصاصی خود را اضافه کنید' : ' — لطفاً چند لحظه دیگر دوباره دکمه دریافت پروکسی زنده را بزنید'}.`
              : ownProxies.length > 0 && action === 'proxies'
              ? `⚡ <b>پروکسی‌های اختصاصی ${bot.shop_name} (${ownProxies.length} سرور)</b>\nروی هر دکمه بزنید تا مستقیم روی تلگرام شما متصل شود:`
              : `⚡ <b>لیست پروکسی‌های زنده و فعال ${bot.shop_name} (${displayProxies.length} سرور MTProto)</b>\nروی هر دکمه بزنید تا بدون فیلترشکن متصل شوید:`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action === 'qr_tool') {
        if (!qrToolEnabled) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '📲 ابزار ساخت QR کد در این ربات غیرفعال است.',
            reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
          });
          return;
        }
        childCustomerStep.set(stepKey, 'awaiting_qr_text');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '📲 هر متن، لینک وب‌سایت، آیدی یا کانفیگ VPN را ارسال کنید تا فوراً تصویر QR Code آن ساخته شود (برای بازگشت /start بزنید):',
        });
        return;
      }

      if (action === 'ai' && effFlags.aiOn) {
        childCustomerStep.set(stepKey, 'child_ai_chat');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🧠 دستیار هوشمند فعال شد!\nهر سوالی دارید بنویسید تا پاسخ دهم (برای بازگشت /start بزنید):',
        });
        return;
      }

      if (action === 'support') {
        childCustomerStep.set(stepKey, 'awaiting_ticket');
        const supUser = String(settings.support_username || '').trim() || '@NovaTunneli';
        const supHandle = supUser.replace(/^@/, '');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `☎️ <b>پشتیبانی مستقیم ${bot.shop_name}</b>\n\nپیام پشتیبانی خود را همین‌جا بنویسید تا فوراً برای مدیر ثبت و پاسخ داده شود، یا مستقیماً به ${supUser} پیام دهید:`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: `💬 پیام مستقیم به ${supUser}`, url: `https://t.me/${supHandle}`, style: 'primary' }],
              [{ text: '🏠 انصراف و بازگشت', callback_data: 'cmenu:home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action === 'site_builder') {
        const promoAllowed =
          Boolean(settings.allow_builder_promo) && getSetting('public_bot_creation_enabled', 'true') === 'true';
        if (!promoAllowed) {
          await telegramApi(token, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: 'این بخش در تنظیمات این ربات غیرفعال است.',
          });
          return;
        }
        const siteBuilderUrl = buildSiteUrl({ page: 'builder' });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: siteBuilderUrl
            ? '🚀 روی دکمه شیشه‌ای زیر بزنید تا مستقیم وارد سایت ربات‌ساز رایگان شوید و ربات اختصاصی خود را بسازید:'
            : `🚀 برای ساخت ربات رایگان مشابه این ربات، از طریق سایت رسمی پلتفرم یا ربات مادر @${getSetting('master_bot_username', DEFAULT_MASTER_BOT_USERNAME)} اقدام کنید.`,
          reply_markup: siteBuilderUrl
            ? {
                inline_keyboard: [
                  [{ text: '🚀 ورود به سایت ربات‌ساز رایگان', url: siteBuilderUrl, style: 'success' }],
                  [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
                ],
              }
            : { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }]] },
        });
        return;
      }

      if (action === 'site_panels' && isAdmin) {
        const sitePanelsUrl = buildAuthedSiteUrl(tgId, { page: 'bots', botId, tab: 'panels' });
        const miniAppPanelsUrl = buildSiteUrl({ miniapp: botId, tab: 'panels' });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🖥 برای افزودن پنل VPN (Marzban / 3x-ui / PasarGuard / Remnawave / Marzneshin / Hiddify) سریع‌ترین راه استفاده از دکمه «➕ افزودن پنل همین‌جا در ربات» یا مینی‌اپ است:',
          reply_markup: {
            inline_keyboard: [
              [{ text: '➕ افزودن پنل همین‌جا در ربات', callback_data: 'adm_panel_add', style: 'success' }],
              ...(miniAppPanelsUrl.startsWith('https://')
                ? [[{ text: '📱 مدیریت پنل‌ها در مینی‌اپ', web_app: { url: miniAppPanelsUrl }, style: 'primary' as TgButtonStyle }]]
                : []),
              ...(sitePanelsUrl && !isPreviewOnlySiteUrl(sitePanelsUrl)
                ? [[{ text: '🌐 ورود مستقیم به بخش پنل‌ها در وب', url: sitePanelsUrl, style: 'primary' as TgButtonStyle }]]
                : []),
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
            ],
          },
        });
        return;
      }

      if (action === 'files') {
        const files = db
          .prepare(`SELECT id, key_name, content_text, created_at FROM bot_assets WHERE bot_id = ? AND asset_type = 'file' ORDER BY created_at DESC LIMIT 12`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string; created_at: string }>;
        if (files.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `📂 <b>آرشیو فایل‌های ${bot.shop_name}</b>\n━━━━━━━━━━━━━━━━━━━━━━\nهنوز فایلی توسط مدیر آپلود نشده است.`,
            parse_mode: 'HTML',
            reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
          });
          return;
        }
        const rows: TgInlineButton[][] = files.map((f) => [
          { text: `📥 ${f.key_name || 'فایل'}`, url: `https://t.me/${bot.bot_username}?start=file_${f.id}`, style: 'primary' },
        ]);
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `📂 <b>آرشیو فایل‌های آماده دریافت (${files.length} فایل)</b>\nروی هر دکمه بزنید تا فایل مستقیماً برای شما ارسال شود:`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action === 'file_upload' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_file_add');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '📤 هر فایل، عکس، ویدیو، موزیک یا لینک را ارسال کنید (می‌توانید عنوان فایل را در کپشن بنویسید) تا بلافاصله لینک اختصاصی دریافت آن ساخته شود:',
          reply_markup: { inline_keyboard: [[{ text: '🔙 انصراف', callback_data: 'cmenu:home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'post_channel' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_chan_post');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '📣 <b>ارسال پست شیشه‌ای به کانال</b>',
            'ربات باید در کانال مورد نظر ادمین باشد. پیام خود را با یکی از فرمت‌های زیر ارسال کنید:',
            '',
            '• ساده: <code>@ChannelUsername | متن کامل پست</code>',
            '• با دکمه شیشه‌ای: <code>@ChannelUsername | متن پست | عنوان دکمه | https://link.com</code>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 انصراف', callback_data: 'cmenu:home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'group_rules') {
        const customRules = String(settings.rules_text || '').trim();
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            customRules ||
            [
              `🛡 <b>قوانین و سیستم ضدلینک هوشمند ${bot.shop_name}</b>`,
              '━━━━━━━━━━━━━━━━━━━━━━',
              '1️⃣ ارسال هرگونه لینک تلگرام، وب‌سایت و تبلیغات برای کاربران عادی در گروه ممنوع است و بلافاصله توسط ربات حذف می‌شود.',
              '2️⃣ احترام به تمام اعضا و مدیران گروه الزامی است.',
              '3️⃣ برای فعال‌سازی ضدلینک، این ربات را به‌عنوان <b>ادمین با دسترسی حذف پیام</b> به گروه خود اضافه کنید.',
            ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
        });
        return;
      }

      if (action === 'ar_list') {
        const rules = db
          .prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'auto_reply' ORDER BY created_at DESC LIMIT 20`)
          .all(botId) as Array<{ key_name: string; content_text: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            rules.length === 0
              ? `💬 <b>پاسخگوی خودکار ${bot.shop_name}</b>\nهنوز کلمه کلیدی تعریف نشده است.`
              : `💬 <b>کلمات کلیدی فعال در پاسخگوی خودکار (${rules.length} مورد):</b>\n\n${rules.map((r, i) => `${i + 1}. <code>${r.key_name}</code> ← ${r.content_text.slice(0, 60)}`).join('\n')}`,
          parse_mode: 'HTML',
          reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
        });
        return;
      }

      if (action === 'ar_manage' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_ar_manage');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '➕ <b>مدیریت پاسخگوی خودکار</b>',
            '• برای افزودن یا ویرایش بنویسید: <code>کلمه کلیدی | متن پاسخ ربات</code>',
            '• برای حذف بنویسید: <code>حذف | کلمه کلیدی</code>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 انصراف', callback_data: 'cmenu:home', style: 'danger' }]] },
        });
        return;
      }

      if (action.startsWith('trans:')) {
        const lang = action.split(':')[1] || 'en';
        childCustomerStep.set(stepKey, `awaiting_translate:${lang}`);
        const langLabels: Record<string, string> = {
          en: 'انگلیسی و فارسی',
          ar: 'عربی',
          tr: 'ترکی استانبولی',
          polish: 'ویرایش ادبی و بازنویسی حرفه‌ای فارسی',
        };
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `🌍 حالت <b>${langLabels[lang] || 'ترجمه هوشمند'}</b> فعال شد!\nمتن خود را ارسال کنید تا فوراً نتیجه را دریافت کنید (برای بازگشت /start بزنید):`,
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'submit_form') {
        childCustomerStep.set(stepKey, 'awaiting_form_entry');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `📋 <b>ثبت فرم و ارسال درخواست در ${bot.shop_name}</b>\n━━━━━━━━━━━━━━━━━━━━━━\nلطفاً اطلاعات خود (نام، شماره تماس یا توضیحات کامل سفارش/درخواست) را در یک پیام ارسال کنید:`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 انصراف', callback_data: 'cmenu:home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'ref_board') {
        const topRefs = db
          .prepare(
            `SELECT referred_by, COUNT(*) as cnt FROM bot_customers WHERE bot_id = ? AND referred_by IS NOT NULL AND referred_by != '' GROUP BY referred_by ORDER BY cnt DESC LIMIT 10`
          )
          .all(botId) as Array<{ referred_by: string; cnt: number }>;
        const myRefs = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_customers WHERE bot_id = ? AND referred_by = ?`).get(botId, tgId) as { c: number }
        ).c;
        const lines =
          topRefs.length === 0
            ? ['هنوز دعوتی در مسابقه ثبت نشده است. اولین نفر باشید!']
            : topRefs.map((r, idx) => `${idx + 1}. کاربر <code>${r.referred_by}</code> — <b>${r.cnt}</b> دعوت موفق`);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `🏆 <b>جدول برترین دعوت‌کنندگان ${bot.shop_name}</b>`,
            '━━━━━━━━━━━━━━━━━━━━━━',
            ...lines,
            '',
            `👥 تعداد دعوت‌های شما: <b>${myRefs}</b> نفر`,
            `🔗 لینک اختصاصی شما:\nhttps://t.me/${bot.bot_username}?start=ref_${tgId}`,
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'crypto_rates') {
        const ratesText = await fetchLiveCryptoRatesText(bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: ratesText,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🔄 بروزرسانی لحظه‌ای نرخ‌ها', callback_data: 'cmenu:crypto_rates', style: 'success' }],
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action === 'music_list') {
        const items = db
          .prepare(`SELECT id, key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'music' ORDER BY created_at DESC LIMIT 12`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string }>;
        const rows: TgInlineButton[][] = items.map((m) => [
          { text: `🎵 ${m.key_name || 'آهنگ'}`, callback_data: `cmenu:music_get:${m.id}`, style: 'primary' },
        ]);
        if (isAdmin) rows.push([{ text: '➕ افزودن موزیک جدید', callback_data: 'cmenu:music_add', style: 'success' }]);
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            items.length === 0
              ? `🎵 <b>آرشیو موزیک ${bot.shop_name}</b>\nهنوز آهنگی اضافه نشده است.`
              : `🎵 <b>آرشیو موزیک و پادکست (${items.length} ترک)</b>\nروی آهنگ مورد نظر بزنید:`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action.startsWith('music_get:')) {
        const itemId = action.slice(10);
        const item = db
          .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'music'`)
          .get(itemId, botId) as { id: string; key_name: string; content_text: string; meta_json: string } | undefined;
        if (!item) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ موزیک یافت نشد.' });
          return;
        }
        let meta: { fileId?: string; url?: string } = {};
        try {
          meta = JSON.parse(item.meta_json || '{}') as { fileId?: string; url?: string };
        } catch {
          meta = {};
        }
        const caption = `🎵 <b>${item.key_name}</b>${item.content_text ? `\n${item.content_text}` : ''}`;
        if (meta.fileId) {
          await telegramApi(token, 'sendAudio', { chat_id: chatId, audio: meta.fileId, caption, parse_mode: 'HTML' });
        } else {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `${caption}${meta.url ? `\n🔗 ${meta.url}` : ''}`,
            parse_mode: 'HTML',
          });
        }
        return;
      }

      if (action === 'music_add' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_music_add');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🎵 فایل صوتی (Audio/MP3) یا متن «<code>نام آهنگ | لینک یا توضیحات</code>» را ارسال کنید:',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'movie_list') {
        const items = db
          .prepare(`SELECT id, key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'movie' ORDER BY created_at DESC LIMIT 12`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string }>;
        const rows: TgInlineButton[][] = items.map((m) => [
          { text: `🎬 ${m.key_name || 'ویدیو'}`, callback_data: `cmenu:movie_get:${m.id}`, style: 'primary' },
        ]);
        if (isAdmin) rows.push([{ text: '➕ افزودن فیلم/ویدیو جدید', callback_data: 'cmenu:movie_add', style: 'success' }]);
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            items.length === 0
              ? `🎬 <b>آرشیو فیلم و سریال ${bot.shop_name}</b>\nهنوز فیلم یا ویدیویی ثبت نشده است.`
              : `🎬 <b>آرشیو فیلم و سریال (${items.length} مورد)</b>\nروی عنوان مورد نظر بزنید:`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action.startsWith('movie_get:')) {
        const itemId = action.slice(10);
        const item = db
          .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'movie'`)
          .get(itemId, botId) as { id: string; key_name: string; content_text: string; meta_json: string } | undefined;
        if (!item) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ ویدیو یافت نشد.' });
          return;
        }
        let meta: { fileId?: string; mediaType?: string; url?: string } = {};
        try {
          meta = JSON.parse(item.meta_json || '{}') as { fileId?: string; mediaType?: string; url?: string };
        } catch {
          meta = {};
        }
        const caption = `🎬 <b>${item.key_name}</b>${item.content_text ? `\n${item.content_text}` : ''}`;
        if (meta.fileId && meta.mediaType === 'document') {
          await telegramApi(token, 'sendDocument', { chat_id: chatId, document: meta.fileId, caption, parse_mode: 'HTML' });
        } else if (meta.fileId) {
          await telegramApi(token, 'sendVideo', { chat_id: chatId, video: meta.fileId, caption, parse_mode: 'HTML' });
        } else {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `${caption}${meta.url ? `\n🔗 ${meta.url}` : ''}`,
            parse_mode: 'HTML',
          });
        }
        return;
      }

      if (action === 'movie_add' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_movie_add');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🎬 فایل ویدیو/فیلم (با عنوان در کپشن) یا متن «<code>نام فیلم | توضیحات یا لینک</code>» را ارسال کنید:',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'shortlink_new') {
        childCustomerStep.set(stepKey, 'awaiting_shortlink_url');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔗 لینک اصلی (با https://) را ارسال کنید تا لینک کوتاه اختصاصی + QR کد و آمارگیر کلیک برای شما ساخته شود:',
        });
        return;
      }

      if (action === 'shortlink_my') {
        const links = db
          .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'shortlink' ORDER BY created_at DESC LIMIT 12`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string; meta_json: string }>;
        const mine = links.filter((l) => {
          try {
            const m = JSON.parse(l.meta_json || '{}') as { owner?: string };
            return m.owner === tgId || isAdmin;
          } catch {
            return false;
          }
        });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            mine.length === 0
              ? '🔗 هنوز لینک کوتاهی نساخته‌اید.'
              : `🔗 <b>لینک‌های کوتاه‌شده (${mine.length}):</b>\n\n` +
                mine
                  .map((l, i) => {
                    const m = (() => {
                      try {
                        return JSON.parse(l.meta_json || '{}') as { clicks?: number };
                      } catch {
                        return {};
                      }
                    })();
                    return `${i + 1}. https://t.me/${bot.bot_username}?start=go_${l.key_name}\n   👁 کلیک: <b>${m.clicks || 0}</b> | مقصد: ${l.content_text.slice(0, 45)}`;
                  })
                  .join('\n\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'todo_add') {
        childCustomerStep.set(stepKey, 'awaiting_todo_text');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '⏰ عنوان کار یا یادآور جدید خود را بنویسید:',
        });
        return;
      }

      if (action === 'todo_list') {
        const todos = db
          .prepare(`SELECT id, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'todo' AND key_name = ? ORDER BY created_at DESC LIMIT 15`)
          .all(botId, tgId) as Array<{ id: string; content_text: string; meta_json: string }>;
        if (todos.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '📋 چک‌لیست کارهای شما خالی است.',
            reply_markup: {
              inline_keyboard: [
                [{ text: '⏰ افزودن کار جدید', callback_data: 'cmenu:todo_add', style: 'success' }],
                [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
              ],
            },
          });
          return;
        }
        const rows: TgInlineButton[][] = todos.map((t) => {
          const done = (() => {
            try {
              return Boolean((JSON.parse(t.meta_json || '{}') as { done?: boolean }).done);
            } catch {
              return false;
            }
          })();
          return [
            { text: `${done ? '✅' : '⬜️'} ${t.content_text.slice(0, 28)}`, callback_data: `cmenu:todo_done:${t.id}`, style: done ? 'success' : 'primary' },
            { text: '🗑', callback_data: `cmenu:todo_del:${t.id}`, style: 'danger' },
          ];
        });
        rows.push([{ text: '⏰ افزودن کار جدید', callback_data: 'cmenu:todo_add', style: 'success' }]);
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `📋 <b>چک‌لیست شخصی شما (${todos.length} مورد):</b>`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action.startsWith('todo_done:')) {
        const todoId = action.slice(10);
        const row = db
          .prepare(`SELECT id, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'todo' AND key_name = ?`)
          .get(todoId, botId, tgId) as { id: string; meta_json: string } | undefined;
        if (row) {
          let meta: { done?: boolean } = {};
          try {
            meta = JSON.parse(row.meta_json || '{}') as { done?: boolean };
          } catch {
            meta = {};
          }
          meta.done = !meta.done;
          db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(meta), row.id);
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: meta.done ? '✅ وضعیت کار به «انجام شده» تغییر کرد!' : '⬜️ وضعیت کار به «در حال انجام» برگشت.',
            reply_markup: { inline_keyboard: [[{ text: '📋 مشاهده چک‌لیست', callback_data: 'cmenu:todo_list', style: 'primary' }]] },
          });
        }
        return;
      }

      if (action.startsWith('todo_del:')) {
        const todoId = action.slice(9);
        db.prepare(`DELETE FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'todo' AND key_name = ?`).run(todoId, botId, tgId);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🗑 یادآور حذف شد.',
          reply_markup: { inline_keyboard: [[{ text: '📋 مشاهده چک‌لیست', callback_data: 'cmenu:todo_list', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'note_add') {
        childCustomerStep.set(stepKey, 'awaiting_note_text');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '📒 متن یادداشت شخصی خود را بنویسید تا در گاوصندوق ربات ذخیره شود:',
        });
        return;
      }

      if (action === 'note_list') {
        const notes = db
          .prepare(`SELECT id, content_text, created_at FROM bot_assets WHERE bot_id = ? AND asset_type = 'note' AND key_name = ? ORDER BY created_at DESC LIMIT 12`)
          .all(botId, tgId) as Array<{ id: string; content_text: string; created_at: string }>;
        if (notes.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '🗂 هنوز یادداشتی ذخیره نکرده‌اید.',
            reply_markup: {
              inline_keyboard: [
                [{ text: '📒 ثبت یادداشت جدید', callback_data: 'cmenu:note_add', style: 'success' }],
                [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
              ],
            },
          });
          return;
        }
        const rows: TgInlineButton[][] = notes.map((n, i) => [
          { text: `🗑 حذف یادداشت ${i + 1}`, callback_data: `cmenu:note_del:${n.id}`, style: 'danger' },
        ]);
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `🗂 <b>یادداشت‌های امن شما (${notes.length}):</b>\n\n` + notes.map((n, i) => `${i + 1}. ${n.content_text}`).join('\n\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action.startsWith('note_del:')) {
        const noteId = action.slice(9);
        db.prepare(`DELETE FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'note' AND key_name = ?`).run(noteId, botId, tgId);
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🗑 یادداشت حذف شد.' });
        return;
      }

      if (action === 'poll_list') {
        const polls = db
          .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'poll' ORDER BY created_at DESC LIMIT 6`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string; meta_json: string }>;
        if (polls.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `📊 <b>نظرسنجی‌های ${bot.shop_name}</b>\nهنوز نظرسنجی فعالی ایجاد نشده است.`,
            parse_mode: 'HTML',
            reply_markup: isAdmin
              ? { inline_keyboard: [[{ text: '➕ ساخت نظرسنجی جدید', callback_data: 'cmenu:poll_create', style: 'success' }]] }
              : getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
          });
          return;
        }
        for (const p of polls.slice(0, 3)) {
          let meta: { options?: string[]; votes?: Record<string, number> } = {};
          try {
            meta = JSON.parse(p.meta_json || '{}') as { options?: string[]; votes?: Record<string, number> };
          } catch {
            meta = {};
          }
          const options = Array.isArray(meta.options) ? meta.options : [];
          const votes = meta.votes && typeof meta.votes === 'object' ? meta.votes : {};
          const totalVotes = Object.keys(votes).length;
          const counts = options.map((_, i) => Object.values(votes).filter((v) => v === i).length);
          const inline_keyboard: TgInlineButton[][] = options.map((opt, idx) => {
            const pct = totalVotes > 0 ? Math.round((counts[idx] / totalVotes) * 100) : 0;
            return [{ text: `${opt} (${counts[idx]} رأی • ${pct}%)`, callback_data: `cmenu:poll_vote:${p.id}:${idx}`, style: 'primary' }];
          });
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `📊 <b>${p.key_name}</b>\n👥 کل آرا: ${totalVotes}`,
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard },
          });
        }
        return;
      }

      if (action === 'poll_create' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_poll_create');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '📊 سؤال و گزینه‌ها را با خط عمودی بفرستید:\n<code>کدام سرور پرسرعت‌تر است؟ | آلمان | هلند | فنلاند | ترکیه</code>',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action.startsWith('poll_vote:')) {
        const [, pollId, idxStr] = action.split(':');
        const optIdx = Number.parseInt(idxStr || '-1', 10);
        const p = db
          .prepare(`SELECT id, key_name, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'poll'`)
          .get(pollId, botId) as { id: string; key_name: string; meta_json: string } | undefined;
        if (!p) return;
        let meta: { options?: string[]; votes?: Record<string, number> } = {};
        try {
          meta = JSON.parse(p.meta_json || '{}') as { options?: string[]; votes?: Record<string, number> };
        } catch {
          meta = {};
        }
        const options = Array.isArray(meta.options) ? meta.options : [];
        if (optIdx < 0 || optIdx >= options.length) return;
        const votes = meta.votes && typeof meta.votes === 'object' ? { ...meta.votes } : {};
        votes[tgId] = optIdx;
        db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify({ options, votes }), p.id);
        const totalVotes = Object.keys(votes).length;
        const summary = options
          .map((opt, idx) => {
            const c = Object.values(votes).filter((v) => v === idx).length;
            const pct = totalVotes > 0 ? Math.round((c / totalVotes) * 100) : 0;
            return `${idx === optIdx ? '✅' : '▫️'} ${opt}: <b>${c}</b> رأی (${pct}%)`;
          })
          .join('\n');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `📊 <b>نتیجه لحظه‌ای: ${p.key_name}</b>\n\n${summary}\n\n👥 مجموع آرا: <b>${totalVotes}</b>`,
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'quiz_exam') {
        const picked = QUIZ_BANK[Math.floor(Math.random() * QUIZ_BANK.length)];
        activeQuizzes.set(stepKey, { answerIdx: picked.ans, question: picked.q, reward: 200 });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `🎓 <b>سؤال آزمون آنلاین (+۲۰۰ امتیاز):</b>\n\n${picked.q}`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: picked.options.map((opt, idx) => [
              { text: `${idx + 1}. ${opt}`, callback_data: `game:quiz_ans:${idx}`, style: 'primary' },
            ]),
          },
        });
        return;
      }

      if (action.startsWith('ai_tool:')) {
        const subType = action.slice(8);
        childCustomerStep.set(stepKey, `awaiting_ai_tool:${subType}`);
        const prompts: Record<string, string> = {
          writer_caption: '✍️ موضوع پست یا محصول خود را بنویسید تا کپشن حرفه‌ای و هشتگ‌های پربازده برایتان بسازم:',
          writer_article: '📝 موضوع مقاله یا متن تبلیغاتی را ارسال کنید:',
          coder_debug: '💻 کد یا شرح برنامه مورد نظرتان را ارسال کنید تا کد تمیز یا دیباگ تحویل دهم:',
          coder_review: '⚡ قطعه کد خود را بفرستید تا بهینه‌سازی و توضیح کامل ارائه دهم:',
          sum_brief: '📑 متن طولانی یا مقاله خود را بفرستید تا خلاصه کوتاه و دقیق ارائه دهم:',
          sum_bullets: '💡 متن خود را بفرستید تا نکات کلیدی آن را تیتروار استخراج کنم:',
          fit_plan: '🏋️ سن، قد، وزن و هدف ورزشی خود را بنویسید تا برنامه تمرینی و تغذیه اختصاصی طراحی کنم:',
          img_prompt: '🎨 سوژه تصویر مورد نظرتان را به فارسی یا انگلیسی بنویسید تا پرامپت حرفه‌ای Midjourney / Flux / Dall-E برایتان طراحی کنم:',
        };
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: prompts[subType] || '🧠 درخواست خود را بنویسید:',
          reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'bmi_calc') {
        childCustomerStep.set(stepKey, 'awaiting_bmi_input');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '⚖️ <b>محاسبه‌گر دقیق BMI و وزن ایده‌آل</b>\nقد (سانتی‌متر) و وزن (کیلوگرم) را با یک فاصله بفرستید (مثال: <code>176 74</code>):',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'menu_list') {
        const items = db
          .prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'menu_item' ORDER BY created_at DESC LIMIT 25`)
          .all(botId) as Array<{ key_name: string; content_text: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            items.length === 0
              ? `🍕 <b>منوی دیجیتال ${bot.shop_name}</b>\nهنوز آیتمی ثبت نشده است.`
              : `🍕 <b>منوی دیجیتال ${bot.shop_name}</b>\n━━━━━━━━━━━━━━━━━━━━━━\n` +
                items.map((it, i) => `${i + 1}. <b>${it.key_name}</b> — ${it.content_text}`).join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🛒 ثبت سفارش آنلاین', callback_data: 'cmenu:menu_order', style: 'success' }],
              ...(isAdmin ? [[{ text: '➕ افزودن آیتم منو', callback_data: 'cmenu:menu_add', style: 'primary' as TgButtonStyle }]] : []),
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action === 'menu_order') {
        childCustomerStep.set(stepKey, 'awaiting_menu_order');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🛒 نام غذاها/سفارش، شماره تماس و آدرس یا شماره میز خود را ارسال کنید:',
        });
        return;
      }

      if (action === 'menu_add' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_menu_add');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🍕 آیتم جدید را با فرمت زیر ارسال کنید:\n<code>پیتزا مخصوص | 285,000 تومان - خمیر ایتالیایی</code>',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'booking_new') {
        childCustomerStep.set(stepKey, 'awaiting_booking_req');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '📅 نام کامل، شماره تماس و تاریخ/ساعت پیشنهادی خود را ارسال کنید تا نوبت ثبت شود:',
        });
        return;
      }

      if (action === 'booking_my') {
        const list = db
          .prepare(`SELECT content_text, created_at FROM bot_assets WHERE bot_id = ? AND asset_type = 'booking' AND key_name = ? ORDER BY created_at DESC LIMIT 10`)
          .all(botId, tgId) as Array<{ content_text: string; created_at: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            list.length === 0
              ? '📋 هنوز نوبتی برای شما ثبت نشده است.'
              : `📋 <b>نوبت‌های ثبت‌شده شما (${list.length}):</b>\n\n` +
                list.map((b, i) => `${i + 1}. ${b.content_text} (${new Date(b.created_at).toLocaleDateString('fa-IR')})`).join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'estate_list') {
        const list = db
          .prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'listing' ORDER BY created_at DESC LIMIT 15`)
          .all(botId) as Array<{ key_name: string; content_text: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            list.length === 0
              ? `🏠 <b>بانک آگهی‌های ${bot.shop_name}</b>\nهنوز آگهی ثبت نشده است.`
              : `🏠 <b>آگهی‌های فعال (${list.length}):</b>\n━━━━━━━━━━━━━━━━━━━━━━\n` +
                list.map((a, i) => `${i + 1}. <b>${a.key_name}</b>\n   ${a.content_text}`).join('\n\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🔍 ثبت تقاضا / سپردن فایل', callback_data: 'cmenu:estate_new', style: 'success' }],
              ...(isAdmin ? [[{ text: '➕ افزودن آگهی جدید', callback_data: 'cmenu:estate_add', style: 'primary' as TgButtonStyle }]] : []),
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action === 'estate_new') {
        childCustomerStep.set(stepKey, 'awaiting_estate_req');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔍 مشخصات ملک یا درخواست خرید/اجاره و شماره تماس خود را بنویسید:',
        });
        return;
      }

      if (action === 'estate_add' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_estate_add');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🏠 آگهی جدید را با این فرمت ارسال کنید:\n<code>آپارتمان ۱۲۰ متری سعادت‌آباد | ۱۸ میلیارد تومان - نوساز</code>',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'exchange_calc') {
        childCustomerStep.set(stepKey, 'awaiting_exchange_calc');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🧮 مقدار دلاری یا رمزارز را بفرستید (مثال: <code>100</code> یا <code>0.5 BTC</code> یا <code>2 ETH</code>) تا ارزش لحظه‌ای دلاری محاسبه شود:',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'weather') {
        childCustomerStep.set(stepKey, 'awaiting_weather_city');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🌤 نام شهر را به انگلیسی یا فارسی وارد کنید (مثال: <code>Tehran</code> یا <code>London</code> یا <code>Shiraz</code>):',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action.startsWith('weather_city:')) {
        const city = action.slice(13) || 'Tehran';
        const weatherText = await fetchLiveWeatherText(city, bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: weatherText,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🌤 استعلام شهر دیگر', callback_data: 'cmenu:weather', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'prayer') {
        childCustomerStep.set(stepKey, 'awaiting_prayer_city');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🕌 نام شهر را برای استعلام اوقات شرعی امروز بفرستید (مثال: <code>Tehran</code> یا <code>Isfahan</code>):',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action.startsWith('prayer_city:')) {
        const city = action.slice(12) || 'Tehran';
        const prayerText = await fetchLivePrayerTimesText(city, bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: prayerText,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🕌 شهر دیگر', callback_data: 'cmenu:prayer', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'hafez_fal') {
        const f = HAFEZ_FAL_BANK[Math.floor(Math.random() * HAFEZ_FAL_BANK.length)];
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `🔮 <b>فال حافظ اختصاصی — ${f.title}</b>`,
            '━━━━━━━━━━━━━━━━━━━━━━',
            `📜 <i>${f.poem}</i>`,
            '',
            `✨ <b>تفسیر فال شما:</b>\n${f.meaning}`,
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🔮 گرفتن فال مجدد', callback_data: 'cmenu:hafez_fal', style: 'success' }],
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action === 'daily_luck') {
        const lucks = [
          '🌟 امروز انرژی فوق‌العاده‌ای برای شروع کارهای تازه دارید؛ یک قدم شجاعانه بردارید!',
          '💎 خبری خوش از راه می‌رسد که برنامه هفته شما را زیباتر می‌کند.',
          '☀️ آرامش و تمرکز کلید موفقیت امروز شماست؛ با لبخند پیش بروید.',
          '🍀 شانس و برکت در معاملات و تصمیم‌های امروز همراه شماست.',
        ];
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `✨ <b>پیام شانس امروز شما:</b>\n\n${lucks[Math.floor(Math.random() * lucks.length)]}`,
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'fancy_text') {
        childCustomerStep.set(stepKey, 'awaiting_fancy_text');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '✨ نام یا متن انگلیسی/فارسی خود را بفرستید تا در ۱۰ استایل شیک پروفایل تلگرام زیباسازی کنم:',
        });
        return;
      }

      if (action === 'news_list') {
        const news = db
          .prepare(`SELECT key_name, content_text, created_at FROM bot_assets WHERE bot_id = ? AND asset_type = 'news' ORDER BY created_at DESC LIMIT 10`)
          .all(botId) as Array<{ key_name: string; content_text: string; created_at: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            news.length === 0
              ? `📰 <b>خبرنامه ${bot.shop_name}</b>\nهنوز خبری منتشر نشده است.`
              : `📰 <b>آخرین اخبار و اطلاعیه‌های ${bot.shop_name}</b>\n━━━━━━━━━━━━━━━━━━━━━━\n` +
                news
                  .map((n, i) => `${i + 1}. <b>${n.key_name}</b>\n${n.content_text}\n🗓 ${new Date(n.created_at).toLocaleDateString('fa-IR')}`)
                  .join('\n\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              ...(isAdmin ? [[{ text: '➕ انتشار خبر جدید', callback_data: 'cmenu:news_add', style: 'success' as TgButtonStyle }]] : []),
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action === 'news_add' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_news_add');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '📰 تیتر و متن خبر را با | جدا کرده و بفرستید:\n<code>تیتر خبر | متن کامل خبر یا اطلاعیه...</code>',
          parse_mode: 'HTML',
        });
        return;
      }

      // === CHANNEL POST STUDIO (GLASS COLORED BUTTONS + LIVE REACTIONS) ===
      if (action === 'studio_home') {
        const draft = getStudioDraft(stepKey, settings);
        if (!isAdmin) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `👑 این ربات مجهز به <b>مرکز فرماندهی و نشر شیشه‌ای ${bot.shop_name}</b> است. مدیران ربات می‌توانند پست‌های تصویری و ویدیویی همراه با دکمه‌های تمام‌رنگی شیشه‌ای، چیدمان خاص و واکنش زنده بسازند.`,
            parse_mode: 'HTML',
            reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
          });
          return;
        }
        const panel = buildStudioPanelPayload(draft, bot.shop_name, botId);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: panel.text,
          parse_mode: 'HTML',
          reply_markup: panel.reply_markup,
        });
        return;
      }

      if (action === 'studio_channel' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_channel');
        const savedChannels = db
          .prepare(`SELECT id, key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'managed_channel' ORDER BY created_at DESC LIMIT 8`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string }>;
        const chRows: TgInlineButton[][] = savedChannels.map((c) => [
          {
            text: `📣 ${c.content_text ? `${c.content_text} (${c.key_name})` : c.key_name}`,
            callback_data: `cmenu:studio_switch_chan:${c.id}`,
            style: 'primary',
          },
        ]);
        chRows.push([{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '📣 <b>اتصال و تنظیم کانال مقصد</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            'یکی از روش‌های زیر را انجام دهید:',
            '1️⃣ آیدی کانال (<code>@mychannel</code>)، لینک (<code>https://t.me/mychannel</code>) یا آیدی عددی (<code>-1001234567890</code>) را بفرستید.',
            '2️⃣ یا به‌سادگی <b>یک پیام از کانال خود را به این ربات فوروارد کنید!</b>',
            '',
            '<i>⚠️ ربات باید در کانال ادمین با دسترسی ارسال پست باشد.</i>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: chRows },
        });
        return;
      }

      if (action.startsWith('studio_switch_chan:') && isAdmin) {
        const chId = action.slice(19);
        const chRow = db
          .prepare(`SELECT key_name, content_text FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'managed_channel'`)
          .get(chId, botId) as { key_name: string; content_text: string } | undefined;
        const draft = getStudioDraft(stepKey, settings);
        if (chRow) {
          draft.channelId = chRow.key_name;
          draft.channelTitle = chRow.content_text || chRow.key_name;
          const nextSettings = {
            ...settings,
            studio_default_channel: draft.channelId,
            studio_default_channel_title: draft.channelTitle,
          };
          db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
            JSON.stringify(nextSettings),
            new Date().toISOString(),
            botId
          );
        }
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `✅ کانال فعال به <b>${draft.channelTitle || draft.channelId}</b> تغییر یافت!\n\n${panel.text}`,
          parse_mode: 'HTML',
          reply_markup: panel.reply_markup,
        });
        return;
      }

      if (action === 'studio_media' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_media');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🖼 عکس، ویدیو، گیف، موزیک، ویس، استیکر، فایل یا متن جدید پست را ارسال کنید (کپشن همراه رسانه هم خودکار ثبت می‌شود):',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_text' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_text');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '✍️ متن یا کپشن جدید پست را بفرستید (پشتیبانی کامل از تگ‌های HTML مثل <code>&lt;b&gt;</code> و <code>&lt;code&gt;</code>):',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_ai_text' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_ai_text');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🧠 موضوع پست کانال را بنویسید تا هوش مصنوعی یک کپشن جذاب و حرفه‌ای برای کانال برایتان بنویسد و در پیش‌نویس قرار دهد:',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_buttons' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        const btnRows: TgInlineButton[][] = [];
        draft.buttons.forEach((b, idx) => {
          const fallbackColor: TgButtonStyle = idx % 3 === 0 ? 'primary' : idx % 3 === 1 ? 'success' : 'danger';
          const effectiveColor: TgButtonStyle =
            b.color === 'success' || b.color === 'danger' || b.color === 'primary' ? b.color : fallbackColor;
          const icon = effectiveColor === 'success' ? '🟢' : effectiveColor === 'danger' ? '🔴' : '🔵';
          const kindTag = b.type === 'copy' ? '📋' : b.type === 'alert' ? '💬' : b.type === 'webapp' ? '📱' : b.type === 'inline' ? '🚀' : '🔗';
          const previewBtn: TgInlineButton =
            b.type === 'copy'
              ? { text: `${icon} ${kindTag} ${b.text}`, copy_text: { text: b.url.slice(0, 256) }, style: effectiveColor }
              : b.type === 'alert'
              ? { text: `${icon} ${kindTag} ${b.text}`, callback_data: `cmenu:post_alert:preview:${idx}`, style: effectiveColor }
              : { text: `${icon} ${kindTag} ${b.text}`, url: normalizeStudioButtonUrl(b.url) || 'https://t.me/pompnet', style: effectiveColor };
          btnRows.push([previewBtn]);
          btnRows.push([
            { text: '🔵', callback_data: `cmenu:studio_btn_color:${idx}:primary`, style: 'primary' },
            { text: '🟢', callback_data: `cmenu:studio_btn_color:${idx}:success`, style: 'success' },
            { text: '🔴', callback_data: `cmenu:studio_btn_color:${idx}:danger`, style: 'danger' },
            { text: '⬆️', callback_data: `cmenu:studio_btn_move:${idx}:up`, style: 'primary' },
            { text: '⬇️', callback_data: `cmenu:studio_btn_move:${idx}:down`, style: 'success' },
            { text: '🗑', callback_data: `cmenu:studio_btn_del:${idx}`, style: 'danger' },
          ]);
        });
        btnRows.push([
          { text: '👑 افزودن ۸ دکمه رسمی خودم (POMP NET)', callback_data: 'cmenu:studio_append_my_btns', style: 'success' },
        ]);
        btnRows.push([
          { text: '➕ افزودن دکمه لینک', callback_data: 'cmenu:studio_add_btn', style: 'primary' },
          { text: '✨ دکمه کپی / پاپ‌آپ / وب‌اپ', callback_data: 'cmenu:studio_btn_wizard', style: 'danger' },
        ]);
        btnRows.push([
          { text: '📐 تغییر چیدمان خاص دکمه‌ها', callback_data: 'cmenu:studio_layout', style: 'primary' },
          { text: '🎨 کتابخانه قالب‌های من', callback_data: 'cmenu:studio_sample_menu', style: 'success' },
        ]);
        if (draft.buttons.length > 0) {
          btnRows.push([{ text: '🗑 پاک‌کردن همه دکمه‌ها', callback_data: 'cmenu:studio_clear_btns', style: 'danger' }]);
        }
        btnRows.push([{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `🧩 <b>مدیریت حرفه‌ای دکمه‌های تمام‌رنگی (${draft.buttons.length} دکمه)</b>`,
            '━━━━━━━━━━━━━━━━━━━━━━',
            '• رنگ‌های فعال: 🔵 آبی · 🟢 سبز · 🔴 قرمز',
            '• دکمه سبز <b>«افزودن ۸ دکمه رسمی خودم»</b> را بزنید تا لینک‌های رسمی POMP NET MOHAMMAD با چیدمان خاص اضافه شود.',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: btnRows },
        });
        return;
      }

      if (action === 'studio_btn_wizard' && isAdmin) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '✨ <b>ساخت دکمه شیشه‌ای پیشرفته (کل قابلیت‌های تلگرام)</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            'نوع دکمه‌ای که می‌خواهید بسازید را انتخاب کنید:',
            '• 📋 <b>دکمه کپی تک‌ضرب:</b> کاربر بزند متن/کد/کانفیگ خودکار کپی می‌شود!',
            '• 💬 <b>دکمه پاپ‌آپ متنی:</b> با کلیک، پنجره پیام شیشه‌ای داخل صفحه باز می‌شود!',
            '• 📱 <b>دکمه مینی‌اپ وب:</b> سایت را درون خود تلگرام باز می‌کند!',
            '• 🚀 <b>دکمه فوروارد اینلاین به گپ/پیوی:</b> با یک لمس لیست چت‌ها باز می‌شود!',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '📋 دکمه کپی فوری متن/کد', callback_data: 'cmenu:studio_btn_kind:copy', style: 'success' },
                { text: '💬 دکمه پاپ‌آپ / هشدار', callback_data: 'cmenu:studio_btn_kind:alert', style: 'primary' },
              ],
              [
                { text: '📱 دکمه مینی‌اپ وب', callback_data: 'cmenu:studio_btn_kind:webapp' },
                { text: '🚀 دکمه ارسال به گپ/پیوی', callback_data: 'cmenu:studio_btn_kind:inline' },
              ],
              [{ text: '🔗 دکمه لینک استاندارد (چندخطی/رنگی)', callback_data: 'cmenu:studio_add_btn', style: 'success' }],
              [{ text: '🔙 بازگشت به مدیریت دکمه‌ها', callback_data: 'cmenu:studio_buttons' }],
            ],
          },
        });
        return;
      }

      if (action.startsWith('studio_btn_kind:') && isAdmin) {
        const kind = (action.split(':')[1] || 'copy') as StudioButtonKind;
        STUDIO_PENDING_BTN_KIND.set(stepKey, kind);
        childCustomerStep.set(stepKey, 'adm_studio_typed_btn');
        const guideMap: Record<StudioButtonKind, string> = {
          copy: '📋 <b>ساخت دکمه کپی تک‌ضرب</b>\nفرمت: <code>عنوان دکمه | متن یا کد برای کپی | green</code>\nمثال: <code>📋 کپی کد تخفیف | POMP50 | green</code>',
          alert: '💬 <b>ساخت دکمه پاپ‌آپ متنی</b>\nفرمت: <code>عنوان دکمه | متنی که در پنجره باز شود | blue</code>\nمثال: <code>ℹ️ قوانین خرید | تحویل آنی و ضمانت ۲۴ ساعته | glass</code>',
          webapp: '📱 <b>ساخت دکمه مینی‌اپ وب</b>\nفرمت: <code>عنوان دکمه | https://site.com | primary</code>',
          inline: '🚀 <b>ساخت دکمه ارسال اینلاین به گپ و پیوی</b>\nفرمت: <code>عنوان دکمه | post_ | success</code>\n(یا فقط عنوان دکمه را بفرستید)',
          url: '🔗 <b>ساخت دکمه لینک</b>\nفرمت: <code>عنوان | https://t.me/... | blue</code>',
        };
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `${guideMap[kind] || guideMap.copy}\n\n🎨 رنگ‌های مجاز: <code>blue</code>، <code>green</code>، <code>red</code>، <code>glass</code> (شیشه‌ای مات)`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'cmenu:studio_btn_wizard', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_add_btn' && isAdmin) {
        STUDIO_PENDING_BTN_TITLE.delete(stepKey);
        childCustomerStep.set(stepKey, 'adm_studio_buttons');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '🧩 <b>افزودن دکمه شیشه‌ای رنگی و مات (همه‌فرمت‌ها پشتیبانی می‌شود!)</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            '1️⃣ <b>چندخطی یا تک‌خطی با |:</b>',
            '<code>📢 کانال رسمی | https://t.me/pompnet | green</code>',
            '<code>👥 گروه رسمی | https://t.me/PompNett | blue</code>',
            '<code>👤 آیدی شخصی | https://t.me/NovaTunneli | glass</code>',
            '<code>▶️ یوتیوب | https://youtube.com/@pompnetmohammad_m | red</code>',
            '',
            '2️⃣ <b>دکمه‌های کپی / پاپ‌آپ با یک پیام:</b>',
            '<code>📋 کپی آیدی | copy:@NovaTunneli | green</code>',
            '<code>💬 راهنما | alert:پیام راهنمای شیشه‌ای | glass</code>',
            '',
            '3️⃣ <b>دو مرحله‌ای خیلی آسان:</b>',
            'الان فقط <b>اسم دکمه</b> را بفرستید، در پیام بعدی لینک را می‌گیرم و رنگ (🔵/🟢/🔴/🔘 شیشه‌ای) را انتخاب می‌کنید!',
            '',
            '<i>💡 برای قرار دادن دو دکمه کنار هم از <code>&&</code> استفاده کنید.</i>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '👑 بارگذاری قالب رسمی POMP NET MOHAMMAD', callback_data: 'cmenu:studio_preset:pompnet_official', style: 'success' }],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action.startsWith('studio_pending_color:') && isAdmin) {
        const nextColor = normalizeStudioColorToken(action.split(':')[1]);
        const draft = getStudioDraft(stepKey, settings);
        if (draft.buttons.length > 0) {
          draft.buttons[draft.buttons.length - 1].color = nextColor;
        }
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `✅ رنگ دکمه شیشه‌ای تنظیم شد!\n\n${panel.text}`,
          parse_mode: 'HTML',
          reply_markup: panel.reply_markup,
        });
        return;
      }

      if (action.startsWith('studio_btn_color:') && isAdmin) {
        const [, idxStr, nextColorRaw] = action.split(':');
        const idx = Number.parseInt(idxStr || '-1', 10);
        const draft = getStudioDraft(stepKey, settings);
        if (draft.buttons[idx]) {
          draft.buttons[idx].color = normalizeStudioColorToken(nextColorRaw);
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '✅ استایل دکمه شیشه‌ای تغییر یافت!',
          reply_markup: { inline_keyboard: [[{ text: '🧩 بازگشت به لیست دکمه‌ها', callback_data: 'cmenu:studio_buttons', style: 'success' }]] },
        });
        return;
      }

      if (action.startsWith('studio_btn_move:') && isAdmin) {
        const [, idxStr, dir] = action.split(':');
        const idx = Number.parseInt(idxStr || '-1', 10);
        const draft = getStudioDraft(stepKey, settings);
        const swapWith = dir === 'up' ? idx - 1 : idx + 1;
        if (idx >= 0 && swapWith >= 0 && idx < draft.buttons.length && swapWith < draft.buttons.length) {
          const tmp = draft.buttons[idx];
          draft.buttons[idx] = draft.buttons[swapWith];
          draft.buttons[swapWith] = tmp;
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '✅ ترتیب دکمه‌ها به‌روزرسانی شد!',
          reply_markup: { inline_keyboard: [[{ text: '🧩 مشاهده لیست دکمه‌ها', callback_data: 'cmenu:studio_buttons', style: 'primary' }]] },
        });
        return;
      }

      if (action.startsWith('studio_btn_del:') && isAdmin) {
        const idx = Number.parseInt(action.split(':')[1] || '-1', 10);
        const draft = getStudioDraft(stepKey, settings);
        if (idx >= 0 && idx < draft.buttons.length) {
          draft.buttons.splice(idx, 1);
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🗑 دکمه حذف شد.',
          reply_markup: { inline_keyboard: [[{ text: '🧩 مدیریت دکمه‌ها', callback_data: 'cmenu:studio_buttons', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'studio_clear_btns' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        draft.buttons = [];
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
        return;
      }

      if (action === 'studio_append_my_btns' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        draft.buttons = getPompnetOfficialButtons();
        draft.layout = 'pomp_vip';
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `👑✅ <b>۸ دکمه شیشه‌ای اختصاصی POMP NET MOHAMMAD با چیدمان خاص ۱-۲-۲-۲-۱ اضافه شد!</b>\n(کپشن و مدیای فعلی شما حفظ شده است)\n\n${panel.text}`,
          parse_mode: 'HTML',
          reply_markup: panel.reply_markup,
        });
        return;
      }

      if (action === 'studio_layout' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        const mk = (mode: StudioLayoutMode, style: TgButtonStyle): TgInlineButton => ({
          text: `${draft.layout === mode ? '✅ ' : ''}${STUDIO_LAYOUT_LABELS[mode]}`,
          callback_data: `cmenu:studio_layout_set:${mode}`,
          style: draft.layout === mode ? 'success' : style,
        });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '📐 <b>انتخاب چیدمان خاص دکمه‌های شیشه‌ای کانال</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            `چیدمان فعلی: <b>${STUDIO_LAYOUT_LABELS[draft.layout] || draft.layout}</b>`,
            '',
            'یکی از چیدمان‌های معماری‌شده زیر را انتخاب کنید:',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [mk('pomp_vip', 'success')],
              [mk('diamond', 'primary'), mk('hero_top', 'danger')],
              [mk('full_last', 'primary'), mk('grid2', 'success')],
              [mk('grid3', 'danger'), mk('col1', 'success')],
              [mk('custom', 'primary')],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action.startsWith('studio_layout_set:') && isAdmin) {
        const nextLayout = action.slice(18) as StudioLayoutMode;
        const draft = getStudioDraft(stepKey, settings);
        if (nextLayout in STUDIO_LAYOUT_LABELS) {
          draft.layout = nextLayout;
        }
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `📐✅ چیدمان دکمه‌ها به «<b>${STUDIO_LAYOUT_LABELS[draft.layout]}</b>» تغییر یافت!\n\n${panel.text}`,
          parse_mode: 'HTML',
          reply_markup: panel.reply_markup,
        });
        return;
      }

      if (action === 'studio_text_tools' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '🔤 <b>فونت‌ساز، فرمت‌دهی HTML و ابزارهای متن و لینک</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            draft.caption ? `📝 پیش‌نمایش کپشن فعلی:\n<code>${draft.caption.slice(0, 140)}</code>` : '📝 کپشن فعلی خالی است.',
            draft.headerText ? `🎩 هدر ثابت: <code>${draft.headerText}</code>` : '',
            draft.footerText ? `✍️ امضای ثابت: <code>${draft.footerText}</code>` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '𝐁 بولد کل متن', callback_data: 'cmenu:studio_fmt:bold' },
                { text: '𝘐 ایتالیک', callback_data: 'cmenu:studio_fmt:italic' },
                { text: '📋 کد کپی‌شدنی', callback_data: 'cmenu:studio_fmt:code' },
              ],
              [
                { text: '🫣 اسپویلر متن', callback_data: 'cmenu:studio_fmt:spoiler' },
                { text: '💬 باکس نقل‌قول بازشونده', callback_data: 'cmenu:studio_fmt:expandquote', style: 'primary' },
              ],
              [
                { text: '𝐁𝐨𝐥𝐝 انگلیسی', callback_data: 'cmenu:studio_font:bold' },
                { text: '𝙼𝚘𝚗𝚘 انگلیسی', callback_data: 'cmenu:studio_font:mono' },
                { text: '𝓢𝓬𝓻𝓲𝓹𝓽 فانتزی', callback_data: 'cmenu:studio_font:script' },
              ],
              [
                { text: '🔄 جایگزینی کلمه در متن', callback_data: 'cmenu:studio_replace_word' },
                { text: '🧹 حذف تگ‌ها (پاکسازی)', callback_data: 'cmenu:studio_fmt:strip' },
              ],
              [
                { text: '🎩 تنظیم هدر همیشگی', callback_data: 'cmenu:studio_set_header' },
                { text: '✍️ تنظیم امضا/فوتر همیشگی', callback_data: 'cmenu:studio_set_footer' },
              ],
              [{ text: '📊 فعال‌سازی ردیاب کلیک (لینک‌شمار روی دکمه‌ها)', callback_data: 'cmenu:studio_track_links', style: 'success' }],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action.startsWith('studio_fmt:') && isAdmin) {
        const fmt = action.split(':')[1];
        const draft = getStudioDraft(stepKey, settings);
        const plain = (draft.caption || 'متن نمونه مرکز نشر پمپ‌نت').replace(/<\/?(?:b|i|u|s|code|pre|tg-spoiler|blockquote)(?:\s+expandable)?>/gi, '');
        if (fmt === 'bold') draft.caption = `<b>${plain}</b>`;
        else if (fmt === 'italic') draft.caption = `<i>${plain}</i>`;
        else if (fmt === 'code') draft.caption = `<code>${plain}</code>`;
        else if (fmt === 'spoiler') draft.caption = `<tg-spoiler>${plain}</tg-spoiler>`;
        else if (fmt === 'expandquote') draft.caption = `<blockquote expandable>${plain}</blockquote>`;
        else if (fmt === 'strip') draft.caption = plain;
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `✅ فرمت متن اعمال شد!\n\n${panel.text}`,
          parse_mode: 'HTML',
          reply_markup: panel.reply_markup,
        });
        return;
      }

      if (action.startsWith('studio_font:') && isAdmin) {
        const style = (action.split(':')[1] || 'bold') as 'bold' | 'mono' | 'double' | 'script';
        const draft = getStudioDraft(stepKey, settings);
        draft.caption = toUnicodeFont(draft.caption || 'POMP NET EDITION 2026', style);
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `✅ فونت ${style} روی حروف و اعداد اعمال شد!\n\n${panel.text}`,
          parse_mode: 'HTML',
          reply_markup: panel.reply_markup,
        });
        return;
      }

      if (action === 'studio_replace_word' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_replace');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔄 کلمه قدیمی و کلمه جدید را با <code>|</code> بفرستید تا در کپشن جایگزین شود:\n<code>قدیمی | جدید</code>',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'cmenu:studio_text_tools', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_set_header' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_header');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🎩 متن هدر ثابت بالای پست‌ها را بفرستید (برای حذف <code>off</code> بفرستید):',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'cmenu:studio_text_tools', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_set_footer' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_footer');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '✍️ متن امضا/فوتر ثابت پایین پست‌ها را بفرستید (برای حذف <code>off</code> بفرستید):',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'cmenu:studio_text_tools', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_track_links' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        let converted = 0;
        draft.buttons = draft.buttons.map((b) => {
          if ((b.type || 'url') === 'url' && b.url && !b.url.includes(`t.me/${bot.bot_username}?start=go_`)) {
            const code = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
            db.prepare(
              `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
               VALUES (?, ?, 'shortlink', ?, ?, ?, ?)`
            ).run(crypto.randomUUID(), botId, code, b.url, JSON.stringify({ owner: tgId, clicks: 0, label: b.text }), new Date().toISOString());
            converted += 1;
            return { ...b, url: `https://t.me/${bot.bot_username}?start=go_${code}` };
          }
          return b;
        });
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: converted > 0
            ? `📊✅ <b>${converted} دکمه لینکی به لینک ردیاب آمار تبدیل شد!</b>\nاز این به بعد تمام کلیک‌های کاربران در بخش «آمار کلیک و واکنش» ثبت می‌شود.\n\n${panel.text}`
            : 'ℹ️ دکمه لینکی جدیدی برای ردیابی وجود نداشت.',
          parse_mode: 'HTML',
          reply_markup: panel.reply_markup,
        });
        return;
      }

      if (action === 'studio_ai_hub' && isAdmin) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '🧠 <b>دستیار هوشمند AI نویسنده و ویرایشگر پست کانال</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            'یکی از قابلیت‌های زیر را انتخاب کنید:',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '✍️ تولید کپشن صفر تا صد از موضوع', callback_data: 'cmenu:studio_ai_text', style: 'success' }],
              [
                { text: '✨ بازنویسی لوکس و حرفه‌ای متن فعلی', callback_data: 'cmenu:studio_ai_action:polish', style: 'primary' },
                { text: '#️⃣ تولید هشتگ و فراخوان (CTA)', callback_data: 'cmenu:studio_ai_action:tags' },
              ],
              [
                { text: '🇬🇧 ترجمه به انگلیسی روان', callback_data: 'cmenu:studio_ai_action:en' },
                { text: '🇸🇦 ترجمه به عربی روان', callback_data: 'cmenu:studio_ai_action:ar' },
              ],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action.startsWith('studio_ai_action:') && isAdmin) {
        const modeKey = action.split(':')[1];
        const draft = getStudioDraft(stepKey, settings);
        const sourceText = draft.caption || bot.shop_name;
        const promptMap: Record<string, string> = {
          polish: `Rewrite and polish this Telegram channel post in engaging Persian HTML (use <b> and emojis tastefully, keep meaning accurate):\n${sourceText}`,
          en: `Translate and adapt this Telegram channel post cleanly into natural English with Telegram HTML formatting:\n${sourceText}`,
          ar: `Translate and adapt this Telegram channel post cleanly into natural Arabic with Telegram HTML formatting:\n${sourceText}`,
          tags: `Generate 5-7 relevant, high-reach Persian and English #hashtags (space-separated only) for this post:\n${sourceText}`,
        };
        const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
        const model = getSetting('ai_model', 'gemini-4-hydrogen');
        const aiRes = await runRealAiCompletion({
          provider,
          model,
          mode: 'assistant',
          prompt: promptMap[modeKey] || promptMap.polish,
        });
        if (aiRes.ok && aiRes.text) {
          if (modeKey === 'tags') {
            draft.eduTags = aiRes.text.trim();
          } else {
            draft.caption = aiRes.text.trim();
          }
        }
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: aiRes.ok ? `🧠✅ <b>تغییرات AI با موفقیت اعمال شد!</b>\n\n${panel.text}` : `⚠️ ${aiRes.error}`,
          parse_mode: 'HTML',
          reply_markup: panel.reply_markup,
        });
        return;
      }

      if (action === 'studio_effects' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `✨ <b>افکت انیمیشنی ارسال پیام (Telegram Message Effects)</b>\nافکت فعلی: <b>${draft.messageEffectKey ? STUDIO_EFFECT_IDS[draft.messageEffectKey]?.label : 'ساده'}</b>`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '🔥 آتش', callback_data: 'cmenu:studio_effect_set:fire', style: 'danger' },
                { text: '🎉 جشن', callback_data: 'cmenu:studio_effect_set:confetti', style: 'success' },
                { text: '❤️ قلب', callback_data: 'cmenu:studio_effect_set:heart', style: 'primary' },
              ],
              [
                { text: '👍 لایک', callback_data: 'cmenu:studio_effect_set:thumbs' },
                { text: '🤩 ستاره', callback_data: 'cmenu:studio_effect_set:star' },
                { text: '⚪️ بدون افکت', callback_data: 'cmenu:studio_effect_set:none' },
              ],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home' }],
            ],
          },
        });
        return;
      }

      if (action.startsWith('studio_effect_set:') && isAdmin) {
        const key = action.split(':')[1];
        const draft = getStudioDraft(stepKey, settings);
        draft.messageEffectKey = key === 'none' ? '' : (key as ChannelPostDraft['messageEffectKey']);
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
        return;
      }

      if (action === 'studio_edu_compose' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_edu');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '📚 <b>ثبت مطلب آموزشی حرفه‌ای برای کانال (با نقل‌قول بازشونده)</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            'اطلاعات آموزش را در یک پیام با جداکننده <code>|</code> بفرستید:',
            '<code>عنوان درس | متن اصلی آموزش | توضیحات تکمیلی | #تگ۱ #تگ۲</code>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_quick_chan_btn' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.channelId) {
          childCustomerStep.set(stepKey, 'adm_studio_channel');
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '📣 ابتدا کانال مقصد را تنظیم کنید (آیدی <code>@channel</code> را بفرستید یا یک پست از کانال فوروارد کنید):',
            parse_mode: 'HTML',
          });
          return;
        }
        let targetUrl = draft.channelId.startsWith('@') ? `https://t.me/${draft.channelId.slice(1)}` : '';
        if (!targetUrl) {
          const chMeta = await telegramApi<{ username?: string; invite_link?: string }>(token, 'getChat', { chat_id: draft.channelId });
          if (chMeta.ok && chMeta.result) {
            if (chMeta.result.username) targetUrl = `https://t.me/${chMeta.result.username}`;
            else if (chMeta.result.invite_link) targetUrl = chMeta.result.invite_link;
          }
          if (!targetUrl) {
            const invRes = await telegramApi<{ invite_link?: string }>(token, 'createChatInviteLink', { chat_id: draft.channelId });
            if (invRes.ok && invRes.result?.invite_link) targetUrl = invRes.result.invite_link;
          }
        }
        if (!targetUrl) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '⚠️ لینک کانال پیدا نشد؛ ربات را با دسترسی ساخت لینک در کانال ادمین کنید یا لینک را دستی با «افزودن دکمه» وارد کنید.',
          });
          return;
        }
        const btnTitle = `📣 ورود فوری به ${draft.channelTitle || draft.channelId}`;
        draft.buttons.push({ text: btnTitle.slice(0, 64), url: targetUrl, type: 'url', color: 'success', row: draft.buttons.length });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `✅ دکمه ورود فوری به کانال (<b>${btnTitle}</b>) اضافه شد!\nرنگ شیشه‌ای دکمه را انتخاب کنید:`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '🔵 آبی', callback_data: 'cmenu:studio_pending_color:primary', style: 'primary' },
                { text: '🟢 سبز', callback_data: 'cmenu:studio_pending_color:success', style: 'success' },
                { text: '🔴 قرمز', callback_data: 'cmenu:studio_pending_color:danger', style: 'danger' },
              ],
              [{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }],
            ],
          },
        });
        return;
      }

      if ((action === 'studio_react_toggle' || action === 'studio_react_toggle:s') && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        draft.reactionsEnabled = !draft.reactionsEnabled;
        if (action.endsWith(':s')) {
          const sp = buildStudioSettingsPayload(draft);
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: sp.text, parse_mode: 'HTML', reply_markup: sp.reply_markup });
          return;
        }
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
        return;
      }

      if (action === 'studio_react_emojis' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_react_emojis');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '😀 حداکثر ۵ ایموجی واکنش را با فاصله ارسال کنید:\nمثال: <code>❤️ 🔥 👍 🎉 😍</code>',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_settings_panel' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        const sp = buildStudioSettingsPayload(draft);
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: sp.text, parse_mode: 'HTML', reply_markup: sp.reply_markup });
        return;
      }

      if (action === 'studio_ai_text_hub' && isAdmin) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '🧠 <b>مرکز نویسندگی، فونت‌ساز و هوش مصنوعی POMP NET</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            'تمامی ابزارهای ویرایش متن، کپشن‌ساز هوش مصنوعی، نقل‌قول و لینک‌شمار با چیدمان منظم و رنگی:',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✍️ ویرایش کپشن / متن', callback_data: 'cmenu:studio_text', style: 'primary' },
                { text: '🧠 مرکز هوش مصنوعی AI', callback_data: 'cmenu:studio_ai_hub', style: 'success' },
              ],
              [
                { text: '🔤 فونت‌ساز و فرمت HTML', callback_data: 'cmenu:studio_text_tools', style: 'danger' },
                { text: '📚 فرمت آموزشی (نقل‌قول)', callback_data: 'cmenu:studio_edu_compose', style: 'primary' },
              ],
              [
                { text: '📊 ردیاب کلیک روی دکمه‌ها', callback_data: 'cmenu:studio_track_links', style: 'success' },
                { text: '🗂 پست‌های ذخیره‌شده', callback_data: 'cmenu:studio_saved', style: 'danger' },
              ],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }],
            ],
          },
        });
        return;
      }

      if (action === 'studio_schedule_hub' && isAdmin) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '⏰ <b>مرکز زمان‌بندی، ارسال دائمی و آرشیو</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            'از دکمه‌های رنگی زیر زمان‌بندی ارسال، تکرار دائمی یا مدیریت پست‌های ذخیره‌شده را باز کنید:',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '⏰ زمان‌بندی ارسال', callback_data: 'cmenu:studio_schedule', style: 'primary' },
                { text: '♻️ پست دائمی خودکار', callback_data: 'cmenu:studio_repeat', style: 'success' },
              ],
              [
                { text: '📋 مشاهده صف زمان‌بندی', callback_data: 'cmenu:studio_schedule_list', style: 'danger' },
                { text: '🗂 پست‌های ذخیره‌شده', callback_data: 'cmenu:studio_saved', style: 'primary' },
              ],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action.startsWith('studio_opt:') && isAdmin) {
        const parts = action.split(':');
        const opt = parts[1];
        const returnToSettings = parts[2] === 's';
        const draft = getStudioDraft(stepKey, settings);
        if (opt === 'silent') draft.silent = !draft.silent;
        if (opt === 'protect') draft.protectContent = !draft.protectContent;
        if (opt === 'pin') draft.autoPin = !draft.autoPin;
        if (opt === 'footer') draft.addFooter = !draft.addFooter;
        if (opt === 'spoiler') draft.spoiler = !draft.spoiler;
        if (opt === 'nopreview') draft.disableLinkPreview = !draft.disableLinkPreview;
        if (opt === 'abovemedia') draft.showCaptionAboveMedia = !draft.showCaptionAboveMedia;
        if (opt === 'fwdsafe') {
          draft.forwardSafeMode = !draft.forwardSafeMode;
          if (draft.forwardSafeMode) draft.reactionsEnabled = false;
        }
        if (opt === 'inlineshare') draft.includeInlineShareBtn = !draft.includeInlineShareBtn;
        if (returnToSettings) {
          const sp = buildStudioSettingsPayload(draft);
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: sp.text, parse_mode: 'HTML', reply_markup: sp.reply_markup });
          return;
        }
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
        return;
      }

      if (action === 'studio_clone' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_clone');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '📥 هر پست متنی، عکس، ویدیو، گیف، موزیک یا فایلی را از هر کانالی به اینجا فوروارد کنید تا با حفظ کیفیت و کپشن داخل پیش‌نویس آماده دکمه‌گذاری شود:',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_sample_menu' && isAdmin) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '🎨 <b>کتابخانه قالب‌های آماده اختصاصی POMP NET MOHAMMAD</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            'تمام قالب‌های زیر با لینک‌ها و دکمه‌های رسمی خودتان (تلگرام، پروکسی، واتساپ، اینستاگرام، یوتیوب و گیتهاب) تنظیم شده‌اند:',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '👑 مرکز رسمی شبکه‌ها (۸ دکمه رنگی من)', callback_data: 'cmenu:studio_preset:pompnet_official', style: 'success' }],
              [
                { text: '📱 پک تلگرام و پروکسی من', callback_data: 'cmenu:studio_preset:telegram_pack', style: 'primary' },
                { text: '🛡 معرفی و فروش VIP', callback_data: 'cmenu:studio_preset:vpn', style: 'danger' },
              ],
              [
                { text: '📚 پست آموزشی + کد کپی', callback_data: 'cmenu:studio_preset:edu', style: 'primary' },
                { text: '🚨 اطلاعیه ویژه و تخفیف', callback_data: 'cmenu:studio_preset:alert', style: 'danger' },
              ],
              [
                { text: '🌐 مینیمال ارتباط مستقیم', callback_data: 'cmenu:studio_preset:minimal', style: 'primary' },
                { text: '➕ فقط ۸ دکمه من (حفظ متن)', callback_data: 'cmenu:studio_append_my_btns', style: 'success' },
              ],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if ((action === 'studio_sample' || action.startsWith('studio_preset:')) && isAdmin) {
        const presetKey = action.startsWith('studio_preset:') ? action.slice(14) : 'pompnet_official';
        const draft = getStudioDraft(stepKey, settings);
        childCustomerStep.set(stepKey, 'home');
        STUDIO_PENDING_BTN_TITLE.delete(stepKey);
        if (presetKey === 'telegram_pack') {
          draft.caption = [
            '👑 <b>POMP NET MOHAMMAD — TELEGRAM NETWORK</b>',
            '━━━━━━━━━━━━━━━━━━',
            '📢 کانال رسمی: @pompnet',
            '🚀 کانال پروکسی: @Myporoxy18',
            '👥 گروه رسمی: @PompNett',
            '👤 آیدی شخصی: @NovaTunneli',
          ].join('\n');
          draft.buttons = [
            { text: '📢 کانال رسمی تلگرام', url: 'https://t.me/pompnet', color: 'success', type: 'url', row: 0 },
            { text: '🚀 کانال پروکسی', url: 'https://t.me/Myporoxy18', color: 'primary', type: 'url', row: 1 },
            { text: '👥 گروه رسمی تلگرام', url: 'https://t.me/PompNett', color: 'danger', type: 'url', row: 1 },
            { text: '👤 آیدی شخصی (@NovaTunneli)', url: 'https://t.me/NovaTunneli', color: 'success', type: 'url', row: 2 },
          ];
          draft.layout = 'pomp_vip';
        } else if (presetKey === 'vpn') {
          draft.caption = [
            '👑 <b>سرویس‌های پرسرعت و اختصاصی POMP NET MOHAMMAD</b>',
            '━━━━━━━━━━━━━━━━━━',
            '⚡️ پینگ پایین ویژه گیم، ترید و اتصال پایدار',
            '🔒 پشتیبانی مستقیم و پروکسی‌های دائمی MTProto',
            '',
            '👇 از دکمه‌های تمام‌رنگی رسمی مجموعه استفاده کنید:',
          ].join('\n');
          draft.buttons = [
            { text: '👤 خرید و ارتباط مستقیم (@NovaTunneli)', url: 'https://t.me/NovaTunneli', color: 'success', type: 'url', row: 0 },
            { text: '📢 کانال رسمی تلگرام', url: 'https://t.me/pompnet', color: 'primary', type: 'url', row: 1 },
            { text: '🚀 کانال پروکسی', url: 'https://t.me/Myporoxy18', color: 'danger', type: 'url', row: 1 },
            { text: '👥 گروه رسمی تلگرام', url: 'https://t.me/PompNett', color: 'primary', type: 'url', row: 2 },
            { text: '💬 گروه رسمی واتساپ', url: 'https://chat.whatsapp.com/Fj15hGxZPjc4mvMdE3Fkbn', color: 'success', type: 'url', row: 2 },
          ];
          draft.layout = 'pomp_vip';
        } else if (presetKey === 'edu') {
          draft.eduTitle = 'آموزش رسمی — POMP NET MOHAMMAD';
          draft.caption = '📌 آموزش‌ها، مخزن گیتهاب و لینک‌های رسمی را مستقیم از دکمه‌های تمام‌رنگی زیر باز کنید یا آیدی را کپی کنید:';
          draft.eduDescription = 'POWER • INNOVATION • TECHNOLOGY — «قدرت ساخت، آزادی انتخاب، کنترل در دستان تو»';
          draft.buttons = [
            { text: '💻 مخزن گیتهاب پروژه', url: DEFAULT_GITHUB_REPO_URL, color: 'primary', type: 'url', row: 0 },
            { text: '▶️ کانال یوتیوب رسمی', url: 'https://youtube.com/@pompnetmohammad_m', color: 'danger', type: 'url', row: 1 },
            { text: '📋 کپی آیدی (@NovaTunneli)', url: '@NovaTunneli', color: 'success', type: 'copy', row: 1 },
            { text: '📢 کانال رسمی تلگرام', url: 'https://t.me/pompnet', color: 'primary', type: 'url', row: 2 },
          ];
          draft.layout = 'pomp_vip';
        } else if (presetKey === 'alert') {
          draft.caption = [
            '🚨 <b>اطلاعیه مهم — 👑 POMP NET MOHAMMAD</b>',
            '━━━━━━━━━━━━━━━━━━',
            '🔥 جدیدترین اطلاعیه‌ها، پروکسی‌ها و آپدیت پروژه‌ها در شبکه‌های رسمی ما منتشر شد:',
          ].join('\n');
          draft.buttons = [
            { text: '📢 کانال رسمی تلگرام', url: 'https://t.me/pompnet', color: 'danger', type: 'url', row: 0 },
            { text: '🚀 کانال پروکسی', url: 'https://t.me/Myporoxy18', color: 'success', type: 'url', row: 1 },
            { text: '👥 گروه رسمی تلگرام', url: 'https://t.me/PompNett', color: 'primary', type: 'url', row: 1 },
            { text: '👤 آیدی شخصی (@NovaTunneli)', url: 'https://t.me/NovaTunneli', color: 'danger', type: 'url', row: 2 },
          ];
          draft.layout = 'pomp_vip';
        } else if (presetKey === 'minimal') {
          draft.caption = [
            '👑 <b>POMP NET MOHAMMAD</b>',
            '━━━━━━━━━━━━━━━━━━',
            '<i>POWER • INNOVATION • TECHNOLOGY</i>',
            '«قدرت ساخت، آزادی انتخاب، کنترل در دستان تو»',
          ].join('\n');
          draft.buttons = [
            { text: '📢 کانال رسمی (@pompnet)', url: 'https://t.me/pompnet', color: 'success', type: 'url', row: 0 },
            { text: '👤 ارتباط مستقیم (@NovaTunneli)', url: 'https://t.me/NovaTunneli', color: 'primary', type: 'url', row: 0 },
          ];
          draft.layout = 'grid2';
        } else {
          draft.eduTitle = '';
          draft.eduDescription = '';
          draft.caption = POMPNET_OFFICIAL_CENTER_CAPTION;
          draft.buttons = getPompnetOfficialButtons();
          draft.layout = 'pomp_vip';
        }
        const panel = buildStudioPanelPayload(draft, bot.shop_name, botId);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `👑 <b>قالب اختصاصی «${presetKey}» با دکمه‌های رسمی خودتان و چیدمان شیشه‌ای بارگذاری شد!</b>\n\n${panel.text}`,
          parse_mode: 'HTML',
          reply_markup: panel.reply_markup,
        });
        return;
      }

      if (action === 'studio_share_hub' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        const assetId = draft.lastPostAssetId || crypto.randomUUID().replace(/-/g, '').slice(0, 14);
        draft.lastPostAssetId = assetId;
        db.prepare(`DELETE FROM bot_assets WHERE id = ? AND bot_id = ?`).run(assetId, botId);
        db.prepare(
          `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
           VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
        ).run(
          assetId,
          botId,
          draft.channelId || `@${bot.bot_username}`,
          (draft.eduTitle || draft.caption || 'پست شیشه‌ای').slice(0, 200),
          JSON.stringify({ draft, reactions: {} }),
          new Date().toISOString()
        );
        const meRes = await telegramApi<TelegramBotInfo>(token, 'getMe');
        const inlineOn = Boolean(meRes.ok && meRes.result?.supports_inline_queries);

        const shareRows: TgInlineButton[][] = [
          [
            {
              text: '🚀 انتخاب گپ / پیوی / کانال و ارسال با دکمه‌ها (اینلاین)',
              switch_inline_query_chosen_chat: {
                query: `post_${assetId}`,
                allow_user_chats: true,
                allow_bot_chats: true,
                allow_group_chats: true,
                allow_channel_chats: true,
              },
              style: 'success',
            },
          ],
          [
            {
              text: '🕊 دریافت نسخه ضدحذف‌دکمه (برای فوروارد عادی به گپ و پیوی!)',
              callback_data: 'cmenu:studio_fwd_safe_copy',
              style: 'primary',
            },
          ],
          [
            {
              text: '👥 افزودن ربات به گپ و ارسال خودکار پست',
              url: `https://t.me/${bot.bot_username}?startgroup=post_${assetId}`,
            },
            {
              text: '📤 ارسال مستقیم ربات به چت/گپ/پیوی',
              callback_data: 'cmenu:studio_send_other',
            },
          ],
          [
            {
              text: `🚀 دکمه اشتراک زیر پست‌های کانال: ${draft.includeInlineShareBtn ? '🟢 روشن' : '⚪️ خاموش'}`,
              callback_data: 'cmenu:studio_opt:inlineshare',
            },
          ],
          [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home' }],
        ];

        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '🕊 <b>مرکز ارسال و فوروارد واقعی به گپ (گروه) و پیوی با حفظ دکمه‌ها</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            `📡 وضعیت Inline Mode ربات: ${inlineOn ? '<b>🟢 فعال (آماده ارسال در کل تلگرام!)</b>' : '<b>⚠️ خاموش در @BotFather</b>'}`,
            inlineOn
              ? `💡 در هر گپ یا پیوی کافیست <code>@${bot.bot_username}</code> بزنید یا دکمه سبز بالا را کلیک کنید!`
              : `💡 <i>برای ارسال اینلاین در هر گپ و پیوی بدون عضویت ربات، در @BotFather دستور <code>/setinline</code> را برای @${bot.bot_username} روشن کنید — یا از دکمه آبی «نسخه ضدحذف‌دکمه» استفاده کنید!</i>`,
            '',
            '✅ <b>نکته مهم درباره فوروارد عادی تلگرام:</b>',
            'تلگرام دکمه‌های واکنش (callback) را هنگام فوروارد عادی حذف می‌کند؛ اما با زدن <b>«نسخه ضدحذف‌دکمه»</b> پستی می‌گیرید که تمام دکمه‌های شیشه‌ای رنگی و مات آن هنگام فوروارد به گپ و پیوی هم باقی می‌مانند!',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: shareRows },
        });
        return;
      }

      if (action === 'studio_fwd_safe_copy' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        const assetId = draft.lastPostAssetId || crypto.randomUUID().replace(/-/g, '').slice(0, 14);
        draft.lastPostAssetId = assetId;
        db.prepare(`DELETE FROM bot_assets WHERE id = ? AND bot_id = ?`).run(assetId, botId);
        db.prepare(
          `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
           VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
        ).run(
          assetId,
          botId,
          draft.channelId || `@${bot.bot_username}`,
          (draft.eduTitle || draft.caption || 'پست شیشه‌ای').slice(0, 200),
          JSON.stringify({ draft, reactions: {} }),
          new Date().toISOString()
        );
        await sendStudioDraftMessage(token, chatId, draft, assetId, {}, { forceForwardSafe: true, withEffect: true });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '👆✅ <b>نسخه ضدحذف‌دکمه ارسال شد!</b>\nاگر همین پیام بالایی را مستقیم به هر <b>گپ یا پیوی</b> Forward کنید، دکمه‌های شیشه‌ای لینکی آن همراه پیام ارسال می‌شوند.',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🕊 بازگشت به مرکز ارسال گپ/پیوی', callback_data: 'cmenu:studio_share_hub' }]] },
        });
        return;
      }

      if (action === 'studio_schedule' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.channelId) {
          childCustomerStep.set(stepKey, 'adm_studio_channel');
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '📣 ابتدا کانال مقصد را تنظیم کنید (آیدی بفرستید یا یک پست از کانال فوروارد کنید):',
            parse_mode: 'HTML',
          });
          return;
        }
        const schedCount = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_assets WHERE bot_id = ? AND asset_type = 'scheduled_post'`).get(botId) as { c: number }
        ).c;
        childCustomerStep.set(stepKey, 'adm_studio_schedule');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '⏰ <b>زمان‌بندی خودکار انتشار پست در کانال</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            `📣 کانال: <code>${draft.channelId}</code> | 📋 در صف: <b>${schedCount}</b>`,
            '',
            'دکمه سریع زیر را بزنید یا زمان دلخواه بفرستید (<code>+15m</code>، <code>+2h</code>، <code>2026-11-28 21:30</code>):',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '⏰ +۱۰ دقیقه دیگر', callback_data: 'cmenu:studio_sched_quick:10', style: 'success' },
                { text: '⏰ +۳۰ دقیقه دیگر', callback_data: 'cmenu:studio_sched_quick:30', style: 'primary' },
              ],
              [
                { text: '⏰ +۱ ساعت دیگر', callback_data: 'cmenu:studio_sched_quick:60' },
                { text: '⏰ +۳ ساعت دیگر', callback_data: 'cmenu:studio_sched_quick:180' },
              ],
              [{ text: `📋 مدیریت صف زمان‌بندی (${schedCount})`, callback_data: 'cmenu:studio_schedule_list' }],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action.startsWith('studio_sched_quick:') && isAdmin) {
        const mins = Math.max(1, Number.parseInt(action.slice(19) || '10', 10) || 10);
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.channelId) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📣 ابتدا کانال مقصد را تنظیم کنید.' });
          return;
        }
        childCustomerStep.set(stepKey, 'home');
        const runAtMs = Date.now() + mins * 60 * 1000;
        db.prepare(
          `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
           VALUES (?, ?, 'scheduled_post', ?, ?, ?, ?)`
        ).run(crypto.randomUUID().replace(/-/g, '').slice(0, 14), botId, draft.channelId, new Date(runAtMs).toISOString(), JSON.stringify({ draft }), new Date().toISOString());
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `⏰✅ پست برای <b>${mins} دقیقه دیگر</b> در کانال <code>${draft.channelId}</code> زمان‌بندی شد!`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '📋 مشاهده صف زمان‌بندی', callback_data: 'cmenu:studio_schedule_list', style: 'primary' }],
              [{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home' }],
            ],
          },
        });
        return;
      }

      if (action === 'studio_schedule_list' && isAdmin) {
        const rowsDb = db
          .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'scheduled_post' ORDER BY content_text ASC LIMIT 15`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string; meta_json: string }>;
        if (rowsDb.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '⏰ صف زمان‌بندی فعلاً خالی است.',
            reply_markup: { inline_keyboard: [[{ text: '⏰ زمان‌بندی جدید', callback_data: 'cmenu:studio_schedule', style: 'success' }]] },
          });
          return;
        }
        const btns: TgInlineButton[][] = [];
        const lines: string[] = [];
        rowsDb.forEach((r, idx) => {
          const faTime = new Date(Date.parse(r.content_text) || Date.now()).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' });
          lines.push(`${idx + 1}. <code>${r.key_name}</code> — 🕒 <b>${faTime}</b>`);
          btns.push([
            { text: `🚀 انتشار فوری #${idx + 1}`, callback_data: `cmenu:studio_sched_run:${r.id}`, style: 'success' },
            { text: `🗑 لغو #${idx + 1}`, callback_data: `cmenu:studio_sched_del:${r.id}`, style: 'danger' },
          ]);
        });
        btns.push([{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `📋 <b>صف پست‌های زمان‌بندی‌شده (${rowsDb.length}):</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${lines.join('\n')}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: btns },
        });
        return;
      }

      if (action.startsWith('studio_sched_run:') && isAdmin) {
        const sid = action.slice(17);
        const sRow = db
          .prepare(`SELECT id, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'scheduled_post'`)
          .get(sid, botId) as { id: string; meta_json: string } | undefined;
        if (sRow) {
          db.prepare(`DELETE FROM bot_assets WHERE id = ?`).run(sid);
          try {
            const parsed = JSON.parse(sRow.meta_json || '{}') as { draft?: ChannelPostDraft };
            if (parsed.draft?.channelId) {
              const postAssetId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
              const res = await sendStudioDraftMessage(token, parsed.draft.channelId, parsed.draft, postAssetId, {});
              await telegramApi(token, 'sendMessage', {
                chat_id: chatId,
                text: res.ok ? `🚀✅ پست صف در <code>${parsed.draft.channelId}</code> منتشر شد!` : `❌ خطا: ${res.description || 'خطا'}`,
                parse_mode: 'HTML',
                reply_markup: { inline_keyboard: [[{ text: '📋 صف زمان‌بندی', callback_data: 'cmenu:studio_schedule_list' }]] },
              });
              return;
            }
          } catch {
            // ignore
          }
        }
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ پست مورد نظر یافت نشد.' });
        return;
      }

      if (action.startsWith('studio_sched_del:') && isAdmin) {
        const sid = action.slice(17);
        db.prepare(`DELETE FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'scheduled_post'`).run(sid, botId);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🗑 پست زمان‌بندی‌شده از صف حذف شد.',
          reply_markup: { inline_keyboard: [[{ text: '📋 بازگشت به صف', callback_data: 'cmenu:studio_schedule_list' }]] },
        });
        return;
      }

      if (action === 'studio_preview' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        const previewAssetId = draft.lastPostAssetId || crypto.randomUUID().replace(/-/g, '').slice(0, 14);
        draft.lastPostAssetId = previewAssetId;
        db.prepare(`DELETE FROM bot_assets WHERE id = ? AND bot_id = ?`).run(previewAssetId, botId);
        db.prepare(
          `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
           VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
        ).run(
          previewAssetId,
          botId,
          draft.channelId || `@${bot.bot_username}`,
          (draft.eduTitle || draft.caption || 'پست شیشه‌ای').slice(0, 200),
          JSON.stringify({ draft, reactions: {} }),
          new Date().toISOString()
        );
        await sendStudioDraftMessage(token, chatId, draft, previewAssetId, {}, { withEffect: true });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '👆 این پیش‌نمایش دقیق پست شما با دکمه‌های شیشه‌ای است.\nمی‌توانید مستقیم منتشر کنید یا با دکمه‌های پایین به گپ/پیوی بفرستید:',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🚀 انتشار نهایی در کانال', callback_data: 'cmenu:studio_publish', style: 'success' }],
              [
                { text: '🕊 ارسال با دکمه به گپ و پیوی', callback_data: 'cmenu:studio_share_hub', style: 'primary' },
                { text: '🕊 نسخه ضدحذف فوروارد', callback_data: 'cmenu:studio_fwd_safe_copy' },
              ],
              [
                { text: '♻️ تنظیم پست دائمی', callback_data: 'cmenu:studio_repeat' },
                { text: '⚙️ تنظیمات مرکز نشر', callback_data: 'cmenu:studio_home' },
              ],
            ],
          },
        });
        return;
      }

      if (action === 'studio_publish' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.channelId) {
          childCustomerStep.set(stepKey, 'adm_studio_channel');
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '📣 ابتدا آیدی کانال مقصد (مثل <code>@mychannel</code>) را بفرستید یا یک پیام از کانال فوروارد کنید:',
            parse_mode: 'HTML',
          });
          return;
        }
        const postAssetId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
        const pubRes = await sendStudioDraftMessage(token, draft.channelId, draft, postAssetId, {});
        if (!pubRes.ok) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `❌ خطا در ارسال پست به کانال ${draft.channelId}: ${pubRes.description || 'مطمئن شوید ربات در کانال ادمین با دسترسی ارسال پست است.'}`,
            reply_markup: { inline_keyboard: [[{ text: '⚙️ بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }]] },
          });
          return;
        }
        if (draft.autoPin && pubRes.result?.message_id) {
          void telegramApi(token, 'pinChatMessage', {
            chat_id: draft.channelId,
            message_id: pubRes.result.message_id,
            disable_notification: true,
          });
        }
        scheduleChannelPostAutoDelete(botId, draft.channelId, pubRes.result?.message_id, draft.autoDeleteMinutes);
        draft.lastChannelId = draft.channelId;
        draft.lastMessageId = pubRes.result?.message_id;
        draft.lastPostAssetId = postAssetId;
        const nextSettings = {
          ...settings,
          studio_default_channel: draft.channelId,
          studio_default_channel_title: draft.channelTitle || '',
        };
        db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
          JSON.stringify(nextSettings),
          new Date().toISOString(),
          botId
        );
        db.prepare(
          `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
           VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
        ).run(
          postAssetId,
          botId,
          draft.channelId,
          (draft.eduTitle || draft.caption || 'پست تصویری/شیشه‌ای').slice(0, 200),
          JSON.stringify({ draft, reactions: {} }),
          new Date().toISOString()
        );
        if (draft.eduTitle || botMode === 'edu_course_channel') {
          const lessonTitle = draft.eduTitle || (draft.caption || 'درس آموزشی').slice(0, 80);
          db.prepare(
            `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
             VALUES (?, ?, 'tutorial_lesson', ?, ?, ?, ?)`
          ).run(
            postAssetId,
            botId,
            lessonTitle,
            resolveStudioEffectiveCaption(draft),
            JSON.stringify({
              channelId: draft.channelId,
              channelTitle: draft.channelTitle || '',
              description: draft.eduDescription || '',
              tags: draft.eduTags || '',
              mediaType: draft.mediaType,
              fileId: draft.fileId,
              buttons: draft.buttons,
            }),
            new Date().toISOString()
          );
        }
        const publicPostUrl =
          draft.channelId.startsWith('@') && pubRes.result?.message_id
            ? `https://t.me/${draft.channelId.slice(1)}/${pubRes.result.message_id}`
            : '';
        const pubBtns: TgInlineButton[][] = [];
        if (publicPostUrl) {
          pubBtns.push([{ text: '🔗 مشاهده پست داخل کانال', url: publicPostUrl, style: 'primary' }]);
        }
        pubBtns.push([{ text: '🕊 ارسال / فوروارد با دکمه به گپ و پیوی', callback_data: 'cmenu:studio_share_hub', style: 'success' }]);
        pubBtns.push([
          { text: '✏️ ویرایش همین پست', callback_data: 'cmenu:studio_edit_last' },
          { text: '📌 سنجاق پست', callback_data: 'cmenu:studio_pin_last' },
        ]);
        pubBtns.push([{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `✅ <b>پست شیشه‌ای با موفقیت در کانال ${draft.channelTitle || draft.channelId} منتشر و ذخیره شد!</b>${draft.autoDeleteMinutes ? `\n⏳ حذف خودکار تنظیم‌شده: <b>${draft.autoDeleteMinutes} دقیقه دیگر</b>` : ''}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: pubBtns },
        });
        return;
      }

      if (action === 'studio_publish_all' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        const savedChannels = db
          .prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'managed_channel' ORDER BY created_at DESC LIMIT 20`)
          .all(botId) as Array<{ key_name: string; content_text: string }>;
        const targetMap = new Map<string, string>();
        if (draft.channelId) targetMap.set(draft.channelId, draft.channelTitle || draft.channelId);
        for (const ch of savedChannels) {
          if (ch.key_name && !targetMap.has(ch.key_name)) {
            targetMap.set(ch.key_name, ch.content_text || ch.key_name);
          }
        }
        if (targetMap.size === 0) {
          childCustomerStep.set(stepKey, 'adm_studio_channel');
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '📣 هنوز هیچ کانالی متصل نشده است. ابتدا یک پیام از کانال خود فوروارد کنید یا آیدی @channel بفرستید:',
          });
          return;
        }
        let okCount = 0;
        const lines: string[] = [];
        for (const [chId, chTitle] of targetMap.entries()) {
          const postAssetId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
          const res = await sendStudioDraftMessage(token, chId, draft, postAssetId, {});
          if (res.ok) {
            okCount += 1;
            if (draft.autoPin && res.result?.message_id) {
              void telegramApi(token, 'pinChatMessage', { chat_id: chId, message_id: res.result.message_id, disable_notification: true });
            }
            scheduleChannelPostAutoDelete(botId, chId, res.result?.message_id, draft.autoDeleteMinutes);
            db.prepare(
              `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
               VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
            ).run(postAssetId, botId, chId, (draft.caption || 'پست چندکاناله').slice(0, 200), JSON.stringify({ draft, reactions: {} }), new Date().toISOString());
            lines.push(`✅ ${chTitle} (<code>${chId}</code>)`);
          } else {
            lines.push(`❌ ${chTitle}: ${res.description || 'خطا'}`);
          }
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `📡 <b>گزارش انتشار همزمان در ${targetMap.size} مقصد (${okCount} موفق):</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${lines.join('\n')}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'studio_send_other' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_send_other');
        const savedChannels = db
          .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'managed_channel' ORDER BY created_at DESC LIMIT 12`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string; meta_json: string }>;
        const rows: TgInlineButton[][] = savedChannels.map((c) => {
          let tag = '📣';
          try {
            const m = JSON.parse(c.meta_json || '{}') as { chatType?: string };
            if (m.chatType === 'group' || m.chatType === 'supergroup') tag = '👥';
          } catch {
            // ignore
          }
          return [
            {
              text: `${tag} ارسال با دکمه به ${c.content_text ? `${c.content_text} (${c.key_name})` : c.key_name}`,
              callback_data: `cmenu:studio_send_to_chan:${c.id}`,
            },
          ];
        });
        const draft = getStudioDraft(stepKey, settings);
        if (draft.lastPostAssetId) {
          rows.push([
            {
              text: '🚀 انتخاب گپ یا پیوی داخل تلگرام (اینلاین)',
              switch_inline_query_chosen_chat: {
                query: `post_${draft.lastPostAssetId}`,
                allow_user_chats: true,
                allow_bot_chats: true,
                allow_group_chats: true,
                allow_channel_chats: true,
              },
              style: 'success',
            },
          ]);
        }
        rows.push([{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '📤 <b>ارسال مستقیم پست همراه با دکمه‌های شیشه‌ای به کانال، گپ یا پیوی</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            '1️⃣ آیدی کانال یا گپ (<code>@channel</code> یا <code>-100...</code>) یا آیدی عددی کاربر (پیوی) را بفرستید.',
            '2️⃣ یا یک پیام از کانال/گپ/کاربر مورد نظر فوروارد کنید یا از لیست پایین انتخاب کنید.',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action.startsWith('studio_send_to_chan:') && isAdmin) {
        const chId = action.slice(20);
        const chRow = db
          .prepare(`SELECT key_name, content_text FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'managed_channel'`)
          .get(chId, botId) as { key_name: string; content_text: string } | undefined;
        if (!chRow) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ مقصد مورد نظر یافت نشد.' });
          return;
        }
        const draft = getStudioDraft(stepKey, settings);
        const postAssetId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
        const res = await sendStudioDraftMessage(token, chRow.key_name, draft, postAssetId, {});
        if (res.ok) {
          if (draft.autoPin && res.result?.message_id) {
            void telegramApi(token, 'pinChatMessage', { chat_id: chRow.key_name, message_id: res.result.message_id, disable_notification: true });
          }
          scheduleChannelPostAutoDelete(botId, chRow.key_name, res.result?.message_id, draft.autoDeleteMinutes);
          db.prepare(
            `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
             VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
          ).run(postAssetId, botId, chRow.key_name, (draft.caption || 'پست شیشه‌ای').slice(0, 200), JSON.stringify({ draft, reactions: {} }), new Date().toISOString());
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: res.ok
            ? `✅ پست با تمام دکمه‌های شیشه‌ای در <b>${chRow.content_text || chRow.key_name}</b> ارسال شد!`
            : `❌ خطا در ارسال به ${chRow.key_name}: ${res.description || 'مطمئن شوید ربات در مقصد عضو و ادمین است.'}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'studio_repeat' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        const activeCount = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_assets WHERE bot_id = ? AND asset_type = 'recurring_post'`).get(botId) as { c: number }
        ).c;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '♻️ <b>پست دائمی خودکار (تکرار همیشگی در کانال)</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            `📣 کانال مقصد فعلی: <code>${draft.channelId || 'تنظیم‌نشده'}</code>`,
            `📊 پست‌های دائمی فعال فعلی: <b>${activeCount}</b> مورد`,
            `🌙 سکوت شبانه (۰۰ تا ۰۷ صبح تهران): <b>${draft.nightPauseEnabled ? '🟢 روشن' : '⚪️ خاموش'}</b>`,
            '',
            'هر زمان‌بندی را انتخاب کنید، ربات به‌صورت خودکار و همیشگی پست فعلی را با دکمه‌های شیشه‌ای در کانال ارسال (یا جایگزین آخرین پست) می‌کند:',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '♻️ هر ۱۵ دقیقه (جایگزین خودکار)', callback_data: 'cmenu:studio_repeat_set:15:1', style: 'success' },
                { text: '♻️ هر ۳۰ دقیقه (جایگزین خودکار)', callback_data: 'cmenu:studio_repeat_set:30:1', style: 'success' },
              ],
              [
                { text: '♻️ هر ۱ ساعت (جایگزین خودکار)', callback_data: 'cmenu:studio_repeat_set:60:1', style: 'primary' },
                { text: '🔁 هر ۳ ساعت (ارسال پست جدید)', callback_data: 'cmenu:studio_repeat_set:180:0' },
              ],
              [
                { text: '♻️ هر ۶ ساعت (جایگزین خودکار)', callback_data: 'cmenu:studio_repeat_set:360:1' },
                { text: '🔁 هر ۱۲ ساعت (ارسال پست جدید)', callback_data: 'cmenu:studio_repeat_set:720:0' },
              ],
              [
                { text: '♻️ هر ۲۴ ساعت (جایگزین خودکار)', callback_data: 'cmenu:studio_repeat_set:1440:1', style: 'success' },
                { text: '✍️ بازه دلخواه (دقیقه)', callback_data: 'cmenu:studio_repeat_custom' },
              ],
              [
                {
                  text: `🌙 سکوت شبانه (۰۰-۰۷): ${draft.nightPauseEnabled ? '🟢 روشن' : '⚪️ خاموش'}`,
                  callback_data: 'cmenu:studio_repeat_night_toggle',
                  ...(draft.nightPauseEnabled ? { style: 'success' as const } : {}),
                },
              ],
              [{ text: `📋 مدیریت پست‌های دائمی فعال (${activeCount})`, callback_data: 'cmenu:studio_repeat_list', style: 'danger' }],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home' }],
            ],
          },
        });
        return;
      }

      if (action === 'studio_repeat_night_toggle' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        draft.nightPauseEnabled = !draft.nightPauseEnabled;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: draft.nightPauseEnabled
            ? '🌙✅ سکوت شبانه فعال شد! پست‌های دائمی جدید بین ساعت ۰۰ تا ۰۷ بامداد ارسال نمی‌شوند.'
            : '☀️ سکوت شبانه خاموش شد — ارسال ۲۴ ساعته برقرار است.',
          reply_markup: { inline_keyboard: [[{ text: '♻️ بازگشت به منوی پست دائمی', callback_data: 'cmenu:studio_repeat', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'studio_repeat_custom' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_repeat_custom');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '♻️ فاصله زمانی تکرار را به <b>دقیقه</b> ارسال کنید (مثال: <code>45</code> یا برای جایگزین کردن پست قبلی <code>45r</code>):',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'cmenu:studio_repeat', style: 'danger' }]] },
        });
        return;
      }

      if (action.startsWith('studio_repeat_set:') && isAdmin) {
        const [, minsStr, replaceFlag] = action.split(':');
        const intervalMinutes = Math.max(5, Number.parseInt(minsStr || '60', 10) || 60);
        const autoReplace = replaceFlag === '1';
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.channelId) {
          childCustomerStep.set(stepKey, 'adm_studio_channel');
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '📣 ابتدا کانال مقصد را تنظیم کنید (آیدی بفرستید یا یک پست از کانال فوروارد کنید):',
          });
          return;
        }
        const postAssetId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
        const firstRes = await sendStudioDraftMessage(token, draft.channelId, draft, postAssetId, {});
        if (!firstRes.ok) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `❌ خطا در ارسال اولیه به ${draft.channelId}: ${firstRes.description || 'مطمئن شوید ربات ادمین کانال است.'}`,
            reply_markup: { inline_keyboard: [[{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }]] },
          });
          return;
        }
        if (draft.autoPin && firstRes.result?.message_id) {
          void telegramApi(token, 'pinChatMessage', { chat_id: draft.channelId, message_id: firstRes.result.message_id, disable_notification: true });
        }
        db.prepare(
          `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
           VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
        ).run(postAssetId, botId, draft.channelId, (draft.caption || 'پست دائمی').slice(0, 200), JSON.stringify({ draft, reactions: {} }), new Date().toISOString());

        const recId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
        const nextRunAt = new Date(Date.now() + intervalMinutes * 60 * 1000).toISOString();
        db.prepare(
          `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
           VALUES (?, ?, 'recurring_post', ?, ?, ?, ?)`
        ).run(
          recId,
          botId,
          draft.channelId,
          nextRunAt,
          JSON.stringify({
            draft: { ...draft },
            intervalMinutes,
            autoReplace,
            nightPauseEnabled: Boolean(draft.nightPauseEnabled),
            lastMessageId: firstRes.result?.message_id || 0,
            runCount: 1,
            paused: false,
          }),
          new Date().toISOString()
        );
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '♻️✅ <b>پست دائمی و خودکار با موفقیت فعال شد!</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            `📣 کانال: <code>${draft.channelId}</code>`,
            `⏱ دوره تکرار: <b>هر ${intervalMinutes} دقیقه یک‌بار (همیشگی)</b>`,
            `🔄 حالت ارسال: <b>${autoReplace ? 'حذف پست قبلی و جایگزینی پست جدید (پست همیشه آخر کانال می‌ماند)' : 'ارسال پست جدید در هر نوبت'}</b>`,
            draft.nightPauseEnabled ? '🌙 سکوت شبانه (۰۰-۰۷ بامداد): <b>فعال</b>' : '',
            '',
            '✅ اولین نسخه همین الان در کانال منتشر شد و از این پس خودکار تکرار می‌شود.',
          ]
            .filter(Boolean)
            .join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '📋 مدیریت پست‌های دائمی فعال', callback_data: 'cmenu:studio_repeat_list', style: 'primary' }],
              [{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'success' }],
            ],
          },
        });
        return;
      }

      if (action === 'studio_repeat_list' && isAdmin) {
        const recs = db
          .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'recurring_post' ORDER BY created_at DESC LIMIT 15`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string; meta_json: string }>;
        if (recs.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '♻️ هنوز هیچ پست دائمی خودکاری فعال نشده است.',
            reply_markup: { inline_keyboard: [[{ text: '➕ ساخت پست دائمی جدید', callback_data: 'cmenu:studio_repeat', style: 'success' }]] },
          });
          return;
        }
        const rows: TgInlineButton[][] = [];
        const lines: string[] = [];
        recs.forEach((r, idx) => {
          let meta: { intervalMinutes?: number; autoReplace?: boolean; runCount?: number; paused?: boolean; draft?: ChannelPostDraft } = {};
          try {
            meta = JSON.parse(r.meta_json || '{}') as typeof meta;
          } catch {
            meta = {};
          }
          const paused = Boolean(meta.paused);
          const summary = (meta.draft?.caption || 'پست شیشه‌ای').replace(/<[^>]+>/g, '').slice(0, 28);
          lines.push(
            `${idx + 1}. ${paused ? '⏸ متوقف' : '🟢 فعال'} | <code>${r.key_name}</code> · هر ${meta.intervalMinutes || 60}د · ${meta.autoReplace ? 'جایگزینی' : 'ارسال جدید'} (اجرا: ${meta.runCount || 0})\n   📝 ${summary}`
          );
          rows.push([
            {
              text: `${paused ? '▶️ ازسرگیری' : '⏸ توقف'} #${idx + 1}`,
              callback_data: `cmenu:studio_repeat_toggle:${r.id}`,
              style: paused ? 'success' : 'primary',
            },
            { text: `⚡ اجرای فوری #${idx + 1}`, callback_data: `cmenu:studio_repeat_run_now:${r.id}` },
            { text: `🗑 حذف #${idx + 1}`, callback_data: `cmenu:studio_repeat_del:${r.id}`, style: 'danger' },
          ]);
        });
        rows.push([{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `♻️ <b>لیست پست‌های دائمی خودکار (${recs.length}):</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${lines.join('\n\n')}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action.startsWith('studio_repeat_run_now:') && isAdmin) {
        const recId = action.slice(22);
        const row = db.prepare(`SELECT id, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'recurring_post'`).get(recId, botId) as { id: string; meta_json: string } | undefined;
        if (row) {
          let meta: { draft?: ChannelPostDraft; autoReplace?: boolean; lastMessageId?: number; runCount?: number; intervalMinutes?: number } = {};
          try { meta = JSON.parse(row.meta_json || '{}') as typeof meta; } catch { meta = {}; }
          if (meta.draft?.channelId) {
            if (meta.autoReplace && meta.lastMessageId) {
              void telegramApi(token, 'deleteMessage', { chat_id: meta.draft.channelId, message_id: meta.lastMessageId });
            }
            const postAssetId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
            const res = await sendStudioDraftMessage(token, meta.draft.channelId, meta.draft, postAssetId, {});
            if (res.ok) {
              meta.lastMessageId = res.result?.message_id || meta.lastMessageId;
              meta.runCount = (meta.runCount || 0) + 1;
              db.prepare(`UPDATE bot_assets SET meta_json = ?, content_text = ? WHERE id = ?`).run(
                JSON.stringify(meta),
                new Date(Date.now() + (meta.intervalMinutes || 60) * 60 * 1000).toISOString(),
                row.id
              );
            }
            await telegramApi(token, 'sendMessage', {
              chat_id: chatId,
              text: res.ok ? `⚡✅ پست دائمی هم‌اکنون در <code>${meta.draft.channelId}</code> ارسال شد!` : `❌ خطا: ${res.description || 'خطا'}`,
              parse_mode: 'HTML',
              reply_markup: { inline_keyboard: [[{ text: '📋 بازگشت به لیست دائمی', callback_data: 'cmenu:studio_repeat_list' }]] },
            });
            return;
          }
        }
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ پست دائمی یافت نشد.' });
        return;
      }

      if (action.startsWith('studio_repeat_toggle:') && isAdmin) {
        const recId = action.slice(21);
        const row = db.prepare(`SELECT id, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'recurring_post'`).get(recId, botId) as { id: string; meta_json: string } | undefined;
        if (row) {
          let meta: Record<string, unknown> = {};
          try { meta = JSON.parse(row.meta_json || '{}') as Record<string, unknown>; } catch { meta = {}; }
          meta.paused = !Boolean(meta.paused);
          db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(meta), row.id);
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: meta.paused ? '⏸ پست دائمی موقتاً متوقف شد.' : '▶️ پست دائمی دوباره فعال شد!',
            reply_markup: { inline_keyboard: [[{ text: '📋 بازگشت به لیست پست‌های دائمی', callback_data: 'cmenu:studio_repeat_list', style: 'primary' }]] },
          });
        }
        return;
      }

      if (action.startsWith('studio_repeat_del:') && isAdmin) {
        const recId = action.slice(18);
        db.prepare(`DELETE FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'recurring_post'`).run(recId, botId);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🗑 پست دائمی خودکار حذف و متوقف شد.',
          reply_markup: { inline_keyboard: [[{ text: '📋 لیست پست‌های دائمی', callback_data: 'cmenu:studio_repeat_list', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'studio_autodel' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `⏳ <b>تنظیم تایمر حذف خودکار پست پس از انتشار در کانال</b>\nوضعیت فعلی: <b>${draft.autoDeleteMinutes ? `حذف بعد از ${draft.autoDeleteMinutes} دقیقه` : 'خاموش (ماندگار)'}</b>`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '♾ خاموش (ماندگار)', callback_data: 'cmenu:studio_autodel_set:0', style: 'success' },
                { text: '⏳ ۵ دقیقه', callback_data: 'cmenu:studio_autodel_set:5' },
              ],
              [
                { text: '⏳ ۱۵ دقیقه', callback_data: 'cmenu:studio_autodel_set:15' },
                { text: '⏳ ۱ ساعت', callback_data: 'cmenu:studio_autodel_set:60' },
              ],
              [
                { text: '⏳ ۶ ساعت', callback_data: 'cmenu:studio_autodel_set:360', style: 'danger' },
                { text: '⏳ ۲۴ ساعت', callback_data: 'cmenu:studio_autodel_set:1440', style: 'danger' },
              ],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }],
            ],
          },
        });
        return;
      }

      if (action.startsWith('studio_autodel_set:') && isAdmin) {
        const mins = Math.max(0, Number.parseInt(action.slice(19) || '0', 10) || 0);
        const draft = getStudioDraft(stepKey, settings);
        draft.autoDeleteMinutes = mins;
        const panel = buildStudioPanelPayload(draft, bot.shop_name);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `${mins > 0 ? `⏳ حذف خودکار روی <b>${mins} دقیقه</b> تنظیم شد.` : '♾ حذف خودکار غیرفعال شد (پست ماندگار).'}\n\n${panel.text}`,
          parse_mode: 'HTML',
          reply_markup: panel.reply_markup,
        });
        return;
      }

      if (action === 'studio_edit_last' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.lastChannelId || !draft.lastMessageId) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ هنوز پستی در این نشست منتشر نشده است.' });
          return;
        }
        const assetId = draft.lastPostAssetId || 'preview';
        const nextMarkup = buildStudioReplyMarkup(draft, assetId);
        const effCap = resolveStudioEffectiveCaption(draft);
        const editRes =
          draft.mediaType === 'text'
            ? await telegramApi(token, 'editMessageText', {
                chat_id: draft.lastChannelId,
                message_id: draft.lastMessageId,
                text: effCap,
                parse_mode: 'HTML',
                ...(nextMarkup ? { reply_markup: nextMarkup } : {}),
              })
            : await telegramApi(token, 'editMessageCaption', {
                chat_id: draft.lastChannelId,
                message_id: draft.lastMessageId,
                caption: effCap,
                parse_mode: 'HTML',
                ...(nextMarkup ? { reply_markup: nextMarkup } : {}),
              });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: editRes.ok
            ? `✅ آخرین پست در کانال ${draft.lastChannelId} با کپشن و دکمه‌های جدید ویرایش شد!`
            : `❌ خطا در ویرایش پست کانال: ${editRes.description || 'متن یا نوع پست تغییر نکرده یا دسترسی وجود ندارد.'}`,
          reply_markup: { inline_keyboard: [[{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'studio_pin_last' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.lastChannelId || !draft.lastMessageId) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ هنوز پستی در این نشست منتشر نشده است.' });
          return;
        }
        const pinRes = await telegramApi(token, 'pinChatMessage', {
          chat_id: draft.lastChannelId,
          message_id: draft.lastMessageId,
          disable_notification: false,
        });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: pinRes.ok ? '📌 آخرین پست با موفقیت در کانال سنجاق (Pin) شد!' : `❌ خطا در سنجاق کردن: ${pinRes.description || 'دسترسی ادمین پین کافی نیست.'}`,
          reply_markup: { inline_keyboard: [[{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'studio_del_last' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.lastChannelId || !draft.lastMessageId) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ هنوز پستی در این نشست منتشر نشده است.' });
          return;
        }
        const delRes = await telegramApi(token, 'deleteMessage', {
          chat_id: draft.lastChannelId,
          message_id: draft.lastMessageId,
        });
        if (delRes.ok) {
          draft.lastMessageId = undefined;
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: delRes.ok ? '🗑 آخرین پست با موفقیت از کانال حذف شد!' : `❌ خطا در حذف پست: ${delRes.description || 'دسترسی حذف در کانال وجود ندارد.'}`,
          reply_markup: { inline_keyboard: [[{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'studio_chan_tools' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        const autoApp = settings.channel_auto_approve === true;
        const schedCount = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_assets WHERE bot_id = ? AND asset_type = 'scheduled_post'`).get(botId) as { c: number }
        ).c;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `🧰 <b>مرکز جامع مدیریت کانال، قرعه‌کشی و آمار — ${bot.shop_name}</b>`,
            '━━━━━━━━━━━━━━━━━━━━━━',
            `📣 کانال فعال: <code>${draft.channelId || 'تنظیم نشده'}</code>`,
            `⏰ در صف زمان‌بندی: <b>${schedCount}</b> | ✅ تایید خودکار عضویت: <b>${autoApp ? '🟢' : '🔴'}</b>`,
            '',
            '👇 ابزار مورد نظر را انتخاب کنید:',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '📊 آمار زنده کانال', callback_data: 'cmenu:studio_chan_stats', style: 'primary' },
                { text: '📈 آمار کلیک و واکنش', callback_data: 'cmenu:studio_analytics' },
              ],
              [
                { text: '📊 نظرسنجی بومی', callback_data: 'cmenu:studio_poll', style: 'success' },
                { text: '❓ کوییز مسابقه‌ای (با جواب)', callback_data: 'cmenu:studio_quiz' },
              ],
              [
                { text: '🎉 قرعه‌کشی شیشه‌ای داخل کانال', callback_data: 'cmenu:studio_chan_giveaway', style: 'success' },
                { text: '🏆 قرعه‌کشی‌ها و قرعه‌کشی زنده', callback_data: 'cmenu:studio_chan_giveaway_list' },
              ],
              [
                { text: '✏️ ویرایش هر پست قدیمی با لینک', callback_data: 'cmenu:studio_edit_any', style: 'primary' },
                { text: '🔗 لینک دعوت اختصاصی', callback_data: 'cmenu:studio_invite' },
              ],
              [
                {
                  text: `✅ تایید عضویت خودکار: ${autoApp ? '🟢 روشن' : '🔴 خاموش'}`,
                  callback_data: 'cmenu:studio_auto_approve_toggle',
                  ...(autoApp ? { style: 'success' as const } : {}),
                },
                { text: '📣 اتصال کانال جدید', callback_data: 'cmenu:studio_channel' },
              ],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action === 'studio_analytics' && isAdmin) {
        const posts = db
          .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'channel_post' ORDER BY created_at DESC LIMIT 30`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string; meta_json: string }>;
        const recCount = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_assets WHERE bot_id = ? AND asset_type = 'recurring_post'`).get(botId) as { c: number }
        ).c;
        const schedCount = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_assets WHERE bot_id = ? AND asset_type = 'scheduled_post'`).get(botId) as { c: number }
        ).c;
        const links = db
          .prepare(`SELECT key_name, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'shortlink' ORDER BY created_at DESC LIMIT 20`)
          .all(botId) as Array<{ key_name: string; meta_json: string }>;

        let totalReactions = 0;
        let topPostSummary = '—';
        let topPostVotes = 0;
        for (const p of posts) {
          try {
            const m = JSON.parse(p.meta_json || '{}') as { reactions?: Record<string, string[]> };
            let votes = 0;
            if (m.reactions) {
              for (const arr of Object.values(m.reactions)) {
                if (Array.isArray(arr)) votes += arr.length;
              }
            }
            totalReactions += votes;
            if (votes >= topPostVotes) {
              topPostVotes = votes;
              topPostSummary = `${p.content_text.slice(0, 32)} (${votes} رأی)`;
            }
          } catch {
            // ignore
          }
        }
        let totalClicks = 0;
        const linkLines: string[] = [];
        for (const l of links) {
          try {
            const m = JSON.parse(l.meta_json || '{}') as { clicks?: number; label?: string };
            const cl = Number(m.clicks) || 0;
            totalClicks += cl;
            if (linkLines.length < 6) {
              linkLines.push(`• <b>${m.label || l.key_name}</b>: <code>${cl}</code> کلیک`);
            }
          } catch {
            // ignore
          }
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `📈 <b>آنالیتیکس کامل مرکز نشر — ${bot.shop_name}</b>`,
            '━━━━━━━━━━━━━━━━━━━━━━',
            `📝 کل پست‌های ثبت‌شده: <b>${posts.length}</b>`,
            `♻️ پست‌های دائمی فعال: <b>${recCount}</b> | ⏰ زمان‌بندی‌شده: <b>${schedCount}</b>`,
            `❤️ مجموع واکنش‌های زنده: <b>${totalReactions}</b>`,
            `👆 مجموع کلیک لینک‌های ردیابی‌شده: <b>${totalClicks}</b>`,
            `🏆 برترین پست: <b>${topPostSummary}</b>`,
            ...(linkLines.length > 0 ? ['', '🔗 <b>آمار دکمه‌های ردیابی‌شده:</b>', ...linkLines] : []),
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '📊 ردیاب کلیک برای دکمه‌های فعلی', callback_data: 'cmenu:studio_track_links', style: 'success' }],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home' }],
            ],
          },
        });
        return;
      }

      if (action === 'studio_quiz' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.channelId) {
          childCustomerStep.set(stepKey, 'adm_studio_channel');
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📣 ابتدا کانال مقصد را تنظیم کنید:' });
          return;
        }
        childCustomerStep.set(stepKey, 'adm_studio_quiz');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '❓ <b>ارسال کوییز مسابقه‌ای بومی در کانال</b>',
            'سؤال، شماره گزینه صحیح (از ۱) و گزینه‌ها را با <code>|</code> بفرستید:',
            '<code>پایتخت ایران کجاست؟ | 2 | اصفهان | تهران | شیراز</code>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'cmenu:studio_chan_tools', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_chan_giveaway' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.channelId) {
          childCustomerStep.set(stepKey, 'adm_studio_channel');
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📣 ابتدا کانال مقصد را تنظیم کنید:' });
          return;
        }
        childCustomerStep.set(stepKey, 'adm_studio_chan_giveaway');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '🎉 <b>ساخت و انتشار قرعه‌کشی شیشه‌ای داخل کانال</b>',
            'عنوان قرعه‌کشی و جایزه (و تعداد برنده) را با <code>|</code> بفرستید:',
            '<code>قرعه‌کشی بزرگ عید | ۳ اکانت ۱ ماهه VIP | 3</code>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'cmenu:studio_chan_tools', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_chan_giveaway_list' && isAdmin) {
        const gaList = db
          .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'chan_giveaway' ORDER BY created_at DESC LIMIT 10`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string; meta_json: string }>;
        if (gaList.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '🎉 هنوز قرعه‌کشی کانالی ثبت نشده است.',
            reply_markup: { inline_keyboard: [[{ text: '➕ ساخت قرعه‌کشی شیشه‌ای کانال', callback_data: 'cmenu:studio_chan_giveaway', style: 'success' }]] },
          });
          return;
        }
        const rows: TgInlineButton[][] = [];
        const lines: string[] = [];
        gaList.forEach((g, idx) => {
          let m: { participants?: Array<{ id: string; name: string }>; winners?: number; channelId?: string; closed?: boolean } = {};
          try { m = JSON.parse(g.meta_json || '{}') as typeof m; } catch { m = {}; }
          const count = Array.isArray(m.participants) ? m.participants.length : 0;
          lines.push(`${idx + 1}. ${m.closed ? '🏁 تمام‌شده' : '🟢 فعال'} <b>${g.key_name}</b> (${count} شرکت‌کننده · ${g.content_text})`);
          rows.push([
            { text: `🎲 قرعه‌کشی و اعلام برنده #${idx + 1}`, callback_data: `cmenu:studio_chan_giveaway_draw:${g.id}`, style: 'success' },
          ]);
        });
        rows.push([{ text: '🧰 بازگشت به ابزارهای کانال', callback_data: 'cmenu:studio_chan_tools' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `🏆 <b>قرعه‌کشی‌های کانال (${gaList.length}):</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${lines.join('\n')}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action.startsWith('studio_chan_giveaway_draw:') && isAdmin) {
        const gaId = action.slice(28);
        const row = db
          .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'chan_giveaway'`)
          .get(gaId, botId) as { id: string; key_name: string; content_text: string; meta_json: string } | undefined;
        if (!row) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ قرعه‌کشی یافت نشد.' });
          return;
        }
        let m: { participants?: Array<{ id: string; name: string; username?: string }>; winners?: number; channelId?: string; closed?: boolean } = {};
        try { m = JSON.parse(row.meta_json || '{}') as typeof m; } catch { m = {}; }
        const parts = Array.isArray(m.participants) ? [...m.participants] : [];
        if (parts.length === 0) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '⚠️ هنوز هیچ کاربری روی دکمه شرکت در قرعه‌کشی نزده است.' });
          return;
        }
        const winCount = Math.min(parts.length, Math.max(1, Number(m.winners) || 1));
        const shuffled = parts.sort(() => Math.random() - 0.5).slice(0, winCount);
        m.closed = true;
        db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(m), row.id);
        const winLines = shuffled.map((w, i) => `${i + 1}. 🏆 <a href="tg://user?id=${w.id}">${w.name}</a>${w.username ? ` (@${w.username})` : ''} [<code>${w.id}</code>]`);
        const announceText = [
          `🎊 <b>نتیجه نهایی قرعه‌کشی «${row.key_name}»</b>`,
          `🎁 جایزه: <b>${row.content_text}</b>`,
          `👥 کل شرکت‌کنندگان: <b>${parts.length} نفر</b>`,
          '━━━━━━━━━━━━━━━━━━━━━━',
          ...winLines,
        ].join('\n');
        if (m.channelId) {
          void telegramApi(token, 'sendMessage', { chat_id: m.channelId, text: announceText, parse_mode: 'HTML' });
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `${announceText}\n\n✅ نتیجه در کانال نیز اعلام شد!`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🧰 بازگشت به ابزارهای کانال', callback_data: 'cmenu:studio_chan_tools' }]] },
        });
        return;
      }

      if (action === 'studio_edit_any' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_studio_edit_any');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '✏️ <b>ویرایش هر پست قدیمی کانال با کپشن و دکمه‌های پیش‌نویس فعلی</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            'لینک پست کانال (مثال: <code>https://t.me/mychannel/45</code>) را بفرستید تا متن و دکمه‌های آن در کانال فوراً با پیش‌نویس فعلی جایگزین شود:',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'cmenu:studio_chan_tools', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_chan_stats' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.channelId) {
          childCustomerStep.set(stepKey, 'adm_studio_channel');
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📣 ابتدا کانال مقصد را تنظیم کنید:' });
          return;
        }
        const [chatInfo, countInfo] = await Promise.all([
          telegramApi<{ id: number; title?: string; username?: string; description?: string; invite_link?: string }>(token, 'getChat', {
            chat_id: draft.channelId,
          }),
          telegramApi<number>(token, 'getChatMemberCount', { chat_id: draft.channelId }),
        ]);
        if (!chatInfo.ok || !chatInfo.result) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `❌ دریافت اطلاعات کانال ${draft.channelId} ممکن نشد: ${chatInfo.description || 'مطمئن شوید ربات در کانال ادمین است.'}`,
          });
          return;
        }
        const ch = chatInfo.result;
        const cnt = countInfo.ok && typeof countInfo.result === 'number' ? countInfo.result : 0;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `📊 <b>آمار و مشخصات زنده کانال</b>`,
            '━━━━━━━━━━━━━━━━━━━━━━',
            `🏷 نام: <b>${ch.title || draft.channelId}</b>`,
            `🆔 شناسه عددی: <code>${ch.id}</code>`,
            ch.username ? `🔗 یوزرنیم: @${ch.username}` : '🔒 کانال خصوصی',
            `👥 تعداد ممبرها: <b>${cnt.toLocaleString('fa-IR')} نفر</b>`,
            ch.description ? `\n📝 بیو:\n<i>${ch.description.slice(0, 220)}</i>` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🧰 بازگشت به ابزارهای کانال', callback_data: 'cmenu:studio_chan_tools', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'studio_poll' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.channelId) {
          childCustomerStep.set(stepKey, 'adm_studio_channel');
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📣 ابتدا کانال مقصد را تنظیم کنید:' });
          return;
        }
        childCustomerStep.set(stepKey, 'adm_studio_poll');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '📊 سؤال و گزینه‌های نظرسنجی بومی تلگرام را با <code>|</code> بفرستید:\n<code>کدام سرویس بهتر است؟ | سرعت بالا | قیمت اقتصادی | پشتیبانی</code>',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به ابزارهای کانال', callback_data: 'cmenu:studio_chan_tools', style: 'danger' }]] },
        });
        return;
      }

      if (action === 'studio_invite' && isAdmin) {
        const draft = getStudioDraft(stepKey, settings);
        if (!draft.channelId) {
          childCustomerStep.set(stepKey, 'adm_studio_channel');
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📣 ابتدا کانال مقصد را تنظیم کنید:' });
          return;
        }
        const inv = await telegramApi<{ invite_link?: string }>(token, 'createChatInviteLink', {
          chat_id: draft.channelId,
          name: `POMPNET-${new Date().toISOString().slice(0, 10)}`,
          creates_join_request: settings.channel_auto_approve === true,
        });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            inv.ok && inv.result?.invite_link
              ? `🔗 <b>لینک دعوت جدید کانال ساخته شد:</b>\n<code>${inv.result.invite_link}</code>`
              : `❌ خطا در ساخت لینک دعوت: ${inv.description || 'مطمئن شوید ربات دسترسی Invite Users via Link در کانال دارد.'}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🧰 بازگشت به ابزارهای کانال', callback_data: 'cmenu:studio_chan_tools', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'studio_auto_approve_toggle' && isAdmin) {
        const nextVal = !(settings.channel_auto_approve === true);
        const nextSettings = { ...settings, channel_auto_approve: nextVal };
        db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
          JSON.stringify(nextSettings),
          new Date().toISOString(),
          botId
        );
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: nextVal
            ? '✅ تایید خودکار درخواست عضویت کانال روشن شد! هر کس با لینک عضویت درخواست بدهد بلافاصله تایید می‌شود.'
            : '🔴 تایید خودکار درخواست عضویت کانال خاموش شد.',
          reply_markup: { inline_keyboard: [[{ text: '🧰 بازگشت به ابزارهای کانال', callback_data: 'cmenu:studio_chan_tools', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'studio_saved' && isAdmin) {
        const saved = db
          .prepare(`SELECT id, key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'channel_post' ORDER BY created_at DESC LIMIT 10`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string }>;
        const rows: TgInlineButton[][] = saved.map((s) => [
          { text: `📌 ${s.key_name} — ${s.content_text.slice(0, 22)}`, callback_data: `cmenu:studio_load:${s.id}` },
        ]);
        rows.push([{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: saved.length === 0 ? '🗂 هنوز پستی ذخیره نشده است.' : `🗂 <b>آخرین پست‌های ذخیره‌شده (${saved.length}):</b>\nبرای بارگذاری در مرکز نشر روی یکی بزنید:`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action.startsWith('studio_load:') && isAdmin) {
        const id = action.slice(12);
        const row = db
          .prepare(`SELECT meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'channel_post'`)
          .get(id, botId) as { meta_json: string } | undefined;
        if (row) {
          try {
            const parsed = JSON.parse(row.meta_json || '{}') as { draft?: ChannelPostDraft };
            if (parsed.draft) {
              CHANNEL_POST_DRAFTS.set(stepKey, { ...parsed.draft });
            }
          } catch {
            // ignore
          }
        }
        const panel = buildStudioPanelPayload(getStudioDraft(stepKey, settings), bot.shop_name);
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
        return;
      }

      if (action === 'studio_clear' && isAdmin) {
        CHANNEL_POST_DRAFTS.delete(stepKey);
        STUDIO_PENDING_BTN_TITLE.delete(stepKey);
        STUDIO_PENDING_BTN_KIND.delete(stepKey);
        const panel = buildStudioPanelPayload(getStudioDraft(stepKey, settings), bot.shop_name);
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
        return;
      }

      // === TELEGRAM SELF-BOT HUB (REAL MTPROTO USERBOT + BUSINESS API) ===
      if (action === 'self_panel') {
        const status = getSelfSessionStatus(botId);
        const antiDel = settings.self_anti_delete !== false;
        const antiEdit = settings.self_anti_edit !== false;
        const saveTtl = settings.self_save_ttl !== false;
        const aiSec = settings.self_ai_secretary === true;
        const afkOn = settings.self_afk_mode === true;
        const timeBio = settings.self_time_bio === true;
        const clockName = settings.self_clock_name === true;
        const autoRead = settings.self_auto_read === true;
        const autoReact = settings.self_auto_react === true;
        const typingOn = settings.self_typing !== false;
        const bizCount = (
          db.prepare(`SELECT COUNT(*) as c FROM bot_assets WHERE bot_id = ? AND asset_type = 'self_business' AND content_text = 'enabled'`).get(botId) as { c: number }
        ).c;

        const rows: TgInlineButton[][] = [];
        if (isAdmin) {
          rows.push([
            {
              text: status.connected ? '🔄 تغییر شماره / ورود مجدد سلف' : '📱 اتصال سلف دائمی (شماره + کد تایید)',
              callback_data: 'cmenu:self_connect_phone',
              style: 'success',
            },
          ]);
          if (status.connected) {
            rows.push([
              { text: status.liveRunning ? '🟢 آنلاین (ریستارت سشن)' : '▶️ روشن کردن نشست سلف', callback_data: 'cmenu:self_reconnect', style: 'primary' },
              { text: '🔌 خروج و قطع نشست', callback_data: 'cmenu:self_disconnect', style: 'danger' },
            ]);
          }
          rows.push([
            { text: `🗑 ضدحذف: ${antiDel ? '🟢' : '🔴'}`, callback_data: 'cmenu:self_toggle:anti_delete', style: antiDel ? 'success' : 'danger' },
            { text: `✏️ ضدویرایش: ${antiEdit ? '🟢' : '🔴'}`, callback_data: 'cmenu:self_toggle:anti_edit', style: antiEdit ? 'success' : 'danger' },
            { text: `💣 ذخیره تایمردار: ${saveTtl ? '🟢' : '🔴'}`, callback_data: 'cmenu:self_toggle:save_ttl', style: saveTtl ? 'success' : 'danger' },
          ]);
          rows.push([
            { text: `🕰 ساعت بیو: ${timeBio ? '🟢' : '🔴'}`, callback_data: 'cmenu:self_toggle:time_bio', style: timeBio ? 'success' : 'primary' },
            { text: `🏷 ساعت اسم: ${clockName ? '🟢' : '🔴'}`, callback_data: 'cmenu:self_toggle:clock_name', style: clockName ? 'success' : 'primary' },
          ]);
          rows.push([
            { text: `🤖 منشی AI: ${aiSec ? '🟢' : '🔴'}`, callback_data: 'cmenu:self_toggle:ai_secretary', style: aiSec ? 'success' : 'primary' },
            { text: `🌙 منشی AFK: ${afkOn ? '🟢' : '🔴'}`, callback_data: 'cmenu:self_toggle:afk_mode', style: afkOn ? 'success' : 'primary' },
          ]);
          rows.push([
            { text: `👁 خواندن خودکار: ${autoRead ? '🟢' : '🔴'}`, callback_data: 'cmenu:self_toggle:auto_read', style: autoRead ? 'success' : 'primary' },
            { text: `❤️ ری‌اکت خودکار: ${autoReact ? '🟢' : '🔴'}`, callback_data: 'cmenu:self_toggle:auto_react', style: autoReact ? 'success' : 'primary' },
            { text: `⌨️ تایپینگ: ${typingOn ? '🟢' : '🔴'}`, callback_data: 'cmenu:self_toggle:typing', style: typingOn ? 'success' : 'danger' },
          ]);
          rows.push([
            { text: '📝 متن پاسخ خودکار AFK', callback_data: 'cmenu:self_afk_note', style: 'primary' },
            { text: '🔑 تنظیم API_ID / API_HASH', callback_data: 'cmenu:self_set_api', style: 'primary' },
          ]);
        }
        rows.push([
          { text: '🏓 تست پینگ', callback_data: 'cmenu:self_cmd:ping', style: 'primary' },
          { text: '🕰 ساعت و فونت', callback_data: 'cmenu:self_cmd:time', style: 'primary' },
          { text: '📋 کل دستورات', callback_data: 'cmenu:self_cmd:help', style: 'success' },
        ]);
        rows.push([
          { text: '📜 دریافت سورس Pyrogram', callback_data: 'cmenu:self_script', style: 'success' },
          { text: '🛡 اتصال Business API', callback_data: 'cmenu:self_business_guide', style: 'primary' },
        ]);
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);

        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `⚡ <b>مرکز فرماندهی سلف‌پنل دائمی — مجموعه پمپ نت محمد</b>`,
            '━━━━━━━━━━━━━━━━━━━━━━',
            status.connected && status.meta
              ? `📱 اکانت سلف متصل: <b>${status.meta.firstName}</b> (${maskPhone(status.meta.phone)}) — ${status.liveRunning ? '🟢 آنلاین ۲۴/۷ روی سرور' : '🟡 آماده اتصال'}`
              : '📱 نشست یوزربات مستقیم: <b>🔴 هنوز شماره‌ای متصل نشده</b>',
            `🔗 Business API فعال: <b>${bizCount}</b> | 🕰 ساعت تهران: <b>${formatTehranClockParts().timeStyled}</b>`,
            '',
            '💬 <b>دستورات نقطه‌ای روی اکانت شخصی شما (Saved Messages و هر چتی):</b>',
            '<code>.ping</code> · <code>.time</code> · <code>.bold</code> · <code>.mono</code> · <code>.anim</code> · <code>.ai</code> · <code>.tr</code> · <code>.sum</code> · <code>.save</code> · <code>.tagall</code> · <code>.spam</code> · <code>.clock</code> · <code>.nameclock</code> · <code>.antidel</code> · <code>.antiedit</code> · <code>.ttl</code> · <code>.ghost</code> · <code>.help</code>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action === 'self_connect_phone' && isAdmin) {
        const creds = resolveSelfApiCredentials(botId);
        if (!creds) {
          childCustomerStep.set(stepKey, 'adm_self_api_creds');
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: [
              '🔑 <b>مرحله ۱ از ۲: تنظیم کلید رسمی تلگرام (API_ID و API_HASH)</b>',
              '━━━━━━━━━━━━━━━━━━━━━━',
              'برای ارسال کد تایید واقعی از سرور تلگرام روی شماره شما، یک بار باید <code>API_ID</code> و <code>API_HASH</code> را وارد کنید:',
              '1️⃣ وارد سایت رسمی my.telegram.org شوید و با شماره خود لاگین کنید.',
              '2️⃣ بخش <b>API development tools</b> را باز کنید.',
              '3️⃣ دو مقدار <code>api_id</code> و <code>api_hash</code> را در یک پیام با فاصله بفرستید:',
              'مثال: <code>12345678 0123456789abcdef0123456789abcdef</code>',
            ].join('\n'),
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [{ text: '🌐 دریافت API از my.telegram.org', url: 'https://my.telegram.org/apps', style: 'primary' }],
                [{ text: '⚡ بازگشت به پنل سلف', callback_data: 'cmenu:self_panel', style: 'danger' }],
              ],
            },
          });
          return;
        }
        childCustomerStep.set(stepKey, 'adm_self_phone');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '📱 <b>اتصال دائمی سلف‌بوت روی اکانت تلگرام شما</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            '👇 دکمه سبز پایین <b>«اشتراک‌گذاری شماره تلگرام من»</b> را بزنید تا بلافاصله کد تایید از تلگرام برایتان ارسال شود',
            'یا شماره خود را با پیش‌شماره بنویسید (مثال: <code>+989123456789</code>):',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            keyboard: [
              [{ text: '📱 اشتراک‌گذاری شماره تلگرام من (خودکار)', request_contact: true, style: 'success' }],
              [{ text: '❌ انصراف و بازگشت به منوی اصلی', style: 'danger' }],
            ],
            resize_keyboard: true,
            one_time_keyboard: true,
          },
        });
        return;
      }

      if (action === 'self_set_api' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_self_api_creds');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔑 مقدار جدید <code>API_ID</code> و <code>API_HASH</code> را با فاصله ارسال کنید:\nمثال: <code>12345678 0123456789abcdef0123456789abcdef</code>',
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🌐 دریافت از my.telegram.org', url: 'https://my.telegram.org/apps', style: 'primary' }],
              [{ text: '⚡ بازگشت', callback_data: 'cmenu:self_panel', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action === 'self_reconnect' && isAdmin) {
        await stopSelfUserbot(botId, false);
        const res = await startSelfUserbotFromDb(botId);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: res.ok ? '🟢 نشست سلف دائمی شما روی سرور متصل و آنلاین شد!' : `❌ خطا در اتصال مجدد: ${res.error}`,
          reply_markup: { inline_keyboard: [[{ text: '⚡ بازگشت به پنل سلف', callback_data: 'cmenu:self_panel', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'self_disconnect' && isAdmin) {
        await stopSelfUserbot(botId, true);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔌 نشست سلف‌پنل به‌صورت کامل از سرور پاک و متوقف شد.',
          reply_markup: { inline_keyboard: [[{ text: '⚡ بازگشت به پنل سلف', callback_data: 'cmenu:self_panel', style: 'primary' }]] },
        });
        return;
      }

      if (action === 'self_afk_note' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_self_afk_note');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '📝 متن دلخواه پاسخ خودکار در حالت AFK / منشی را ارسال کنید:',
          reply_markup: { inline_keyboard: [[{ text: '⚡ بازگشت', callback_data: 'cmenu:self_panel', style: 'danger' }]] },
        });
        return;
      }

      if (action.startsWith('self_toggle:') && isAdmin) {
        const key = action.split(':')[1];
        const nextSettings = { ...settings };
        if (key === 'anti_delete') nextSettings.self_anti_delete = !(settings.self_anti_delete !== false);
        if (key === 'anti_edit') nextSettings.self_anti_edit = !(settings.self_anti_edit !== false);
        if (key === 'save_ttl') nextSettings.self_save_ttl = !(settings.self_save_ttl !== false);
        if (key === 'ai_secretary') nextSettings.self_ai_secretary = !(settings.self_ai_secretary === true);
        if (key === 'afk_mode') nextSettings.self_afk_mode = !(settings.self_afk_mode === true);
        if (key === 'time_bio') nextSettings.self_time_bio = !(settings.self_time_bio === true);
        if (key === 'clock_name') nextSettings.self_clock_name = !(settings.self_clock_name === true);
        if (key === 'auto_read') nextSettings.self_auto_read = !(settings.self_auto_read === true);
        if (key === 'auto_react') nextSettings.self_auto_react = !(settings.self_auto_react === true);
        if (key === 'typing') nextSettings.self_typing = !(settings.self_typing !== false);
        db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
          JSON.stringify(nextSettings),
          new Date().toISOString(),
          botId
        );
        if (key === 'time_bio' && nextSettings.self_time_bio) {
          void telegramApi(token, 'setMyShortDescription', { short_description: formatTehranClockBio(bot.shop_name) });
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '✅ تنظیمات سلف‌بات پمپ‌نت به‌روزرسانی و روی نشست زنده اعمال شد!',
          reply_markup: { inline_keyboard: [[{ text: '⚡ بازگشت به مرکز فرماندهی سلف', callback_data: 'cmenu:self_panel', style: 'success' }]] },
        });
        return;
      }

      if (action.startsWith('self_cmd:')) {
        const sub = action.split(':')[1] || 'help';
        await executeSelfDotCommand({
          token,
          chatId,
          text: sub === 'font' ? '.font MOHAMMAD POMPNET' : `.${sub}`,
          shopName: bot.shop_name,
          botUsername: bot.bot_username,
        });
        return;
      }

      if (action === 'self_business_guide') {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `🛡 <b>راهنمای اتصال سلف‌پنل به اکانت شخصی تلگرام (Business API)</b>`,
            '━━━━━━━━━━━━━━━━━━━━━━',
            '1️⃣ در تلگرام وارد <b>Settings ← Telegram Business ← Chatbots</b> شوید.',
            `2️⃣ یوزرنیم این ربات (<code>@${bot.bot_username}</code>) را اضافه و دسترسی‌های پاسخگویی را تایید کنید.`,
            '3️⃣ بلافاصله این ربات روی اکانت شخصی شما متصل می‌شود و قابلیت‌های <b>ضدحذف، ضدویرایش، منشی هوش مصنوعی و دستورات نقطه‌ای (.ping / .time / .ai)</b> بدون نیاز به لاگین فعال می‌شوند!',
            '',
            '📱 اگر اکانت پرمیوم ندارید یا می‌خواهید مستقیم با شماره و کد تایید سلف دائمی بسازید، از دکمه «📱 اتصال با شماره و کد» استفاده کنید.',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '📱 اتصال مستقیم با شماره و کد تایید', callback_data: 'cmenu:self_connect_phone', style: 'success' }],
              [{ text: '📜 دانلود سلف‌پایتون Pyrogram', callback_data: 'cmenu:self_script', style: 'primary' }],
              [{ text: '⚡ مرکز فرماندهی سلف', callback_data: 'cmenu:self_panel', style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (action === 'self_script') {
        const script = generatePompnetPyrogramScript(bot.bot_username);
        const sentFile = await telegramSendDocumentText(
          token,
          chatId,
          'pompnet_selfbot.py',
          script,
          `📜 <b>سلف‌بوت اختصاصی پایتون (Pyrogram v2) — مجموعه پمپ نت محمد</b>\n✅ شامل: ساعت زنده روی اسم پروفایل، ضدحذف پیام به Saved Messages، منشی AFK و انیمیشن پیام.\nنصب:\n<code>pip install pyrogram tgcrypto pytz</code>`,
          { inline_keyboard: [[{ text: '⚡ مرکز فرماندهی سلف', callback_data: 'cmenu:self_panel', style: 'primary' }]] }
        );
        if (!sentFile) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `📜 کد سلف پایتون:\n<pre>${script.slice(0, 3800)}</pre>`,
            parse_mode: 'HTML',
          });
        }
        return;
      }

      // === NEW 13 SPECIALIZED BOT CALLBACKS ===
      if (action === 'prompt_samples') {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '✨ <b>نمونه پرامپت‌های حرفه‌ای (لمس برای کپی):</b>',
            '',
            '• <code>Ultra-detailed cyberpunk Persian warrior in neon Tehran, 8k, Octane render, cinematic lighting --ar 9:16 --v 6.1</code>',
            '• <code>Minimalist 3D glassmorphic crypto app icon, glowing emerald and violet gradients, studio light --v 6.1</code>',
            '• <code>Photorealistic luxury espresso bar in rain, warm tungsten reflections, Leica M11 35mm f/1.4 --ar 16:9</code>',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🎨 ساخت پرامپت اختصاصی AI', callback_data: 'cmenu:ai_tool:img_prompt', style: 'success' }]] },
        });
        return;
      }

      if (action === 'inv_new') {
        childCustomerStep.set(stepKey, 'awaiting_inv_input');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🧾 مشخصات فاکتور را با فرمت زیر ارسال کنید:\n<code>نام مشتری | شرح کالا یا خدمت | مبلغ به تومان | درصد مالیات (اختیاری)</code>\n\nمثال: <code>علی رضایی | طراحی سایت فروشگاهی | 15000000 | 9</code>',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'inv_list') {
        const list = db
          .prepare(`SELECT key_name, content_text, created_at FROM bot_assets WHERE bot_id = ? AND asset_type = 'invoice' ORDER BY created_at DESC LIMIT 10`)
          .all(botId) as Array<{ key_name: string; content_text: string; created_at: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            list.length === 0
              ? '📂 هنوز فاکتوری صادر نشده است.'
              : `📂 <b>آخرین فاکتورهای رسمی (${list.length}):</b>\n\n` + list.map((it, i) => `${i + 1}. <b>${it.key_name}</b>\n${it.content_text}`).join('\n\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🧾 صدور فاکتور جدید', callback_data: 'cmenu:inv_new', style: 'success' }]] },
        });
        return;
      }

      if (action === 'crm_add') {
        childCustomerStep.set(stepKey, 'awaiting_crm_add');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '💼 اطلاعات مشتری/سرنخ جدید را ارسال کنید:\n<code>نام مشتری | شماره تماس یا آیدی | مرحله فروش و یادداشت</code>',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'crm_list') {
        const leads = db
          .prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'crm_lead' ORDER BY created_at DESC LIMIT 15`)
          .all(botId) as Array<{ key_name: string; content_text: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            leads.length === 0
              ? '💼 هنوز سرنخ یا مشتری در CRM ثبت نشده است.'
              : `💼 <b>لیست مشتریان و سرنخ‌های فروش (${leads.length}):</b>\n\n` + leads.map((l, i) => `${i + 1}. <b>${l.key_name}</b>\n   ${l.content_text}`).join('\n\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '➕ ثبت مشتری جدید', callback_data: 'cmenu:crm_add', style: 'success' }]] },
        });
        return;
      }

      if (action === 'dl_probe') {
        childCustomerStep.set(stepKey, 'awaiting_dl_url');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '⬇️ لینک مستقیم فایل، ویدیو، موزیک یا صفحه وب (با https://) را بفرستید تا متادیتا، حجم، نوع محتوا و QR دانلود ساخته شود:',
        });
        return;
      }

      if (action === 'dl_history') {
        const hist = db
          .prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'dl_history' AND key_name = ? ORDER BY created_at DESC LIMIT 10`)
          .all(botId, tgId) as Array<{ key_name: string; content_text: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: hist.length === 0 ? '📚 تاریخچه لینک‌های شما خالی است.' : `📚 <b>لینک‌های بررسی‌شده شما:</b>\n\n` + hist.map((h, i) => `${i + 1}. ${h.content_text}`).join('\n'),
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'ocr_prompt') {
        childCustomerStep.set(stepKey, 'awaiting_ocr_media');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '👁 یک <b>عکس</b> (صفحه کتاب، اسکرین‌شات، کارت ویزیت، سند یا فاکتور) بفرستید تا هوش مصنوعی کل متن داخل تصویر را دقیق استخراج و مرتب کند:',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'voice_prompt') {
        childCustomerStep.set(stepKey, 'awaiting_voice_media');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🎙 یک <b>ویس (پیام صوتی)</b> یا فایل صوتی ارسال کنید تا هوش مصنوعی آن را با دقت بالا تایپ و خلاصه‌سازی کند:',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'pass_gen') {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: generateStrongPasswordText(),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🔄 تولید رمزهای جدید', callback_data: 'cmenu:pass_gen', style: 'success' }],
              [{ text: '🔢 استخراج کد ۶ رقمی 2FA', callback_data: 'cmenu:totp_gen', style: 'primary' }],
            ],
          },
        });
        return;
      }

      if (action === 'totp_gen') {
        childCustomerStep.set(stepKey, 'awaiting_totp_secret');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔢 کلید Base32 احراز هویت دوعاملی (مثلاً <code>JBSWY3DPEHPK3PXP</code>) را ارسال کنید تا کد ۶ رقمی TOTP همگام با ساعت جهانی تولید شود:',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'calc_start') {
        childCustomerStep.set(stepKey, 'awaiting_calc_expr');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '📐 <b>تبدیل واحدها و ماشین‌حساب مهندسی</b>',
            '• محاسبه عددی: <code>(1250 * 1.09) + 50000</code>',
            '• تبدیل واحد: <code>100 km to mi</code> · <code>37 c to f</code> · <code>80 kg to lb</code> · <code>2.5 tb to gb</code>',
          ].join('\n'),
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'habit_add') {
        childCustomerStep.set(stepKey, 'awaiting_habit_add');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔥 نام عادت روزانه جدید خود را بنویسید (مثال: ۳۰ دقیقه مطالعه یا ورزش صبحگاهی):',
        });
        return;
      }

      if (action === 'habit_list') {
        const habits = db
          .prepare(`SELECT id, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'habit' AND key_name = ? ORDER BY created_at DESC LIMIT 12`)
          .all(botId, tgId) as Array<{ id: string; content_text: string; meta_json: string }>;
        if (habits.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '🔥 هنوز عادتی ثبت نکرده‌اید.',
            reply_markup: { inline_keyboard: [[{ text: '➕ ثبت عادت جدید', callback_data: 'cmenu:habit_add', style: 'success' }]] },
          });
          return;
        }
        const rows: TgInlineButton[][] = habits.map((h) => {
          const m = (() => {
            try {
              return JSON.parse(h.meta_json || '{}') as { streak?: number };
            } catch {
              return {};
            }
          })();
          return [{ text: `🔥 ${h.content_text} (${m.streak || 0} روز)`, callback_data: `cmenu:habit_done:${h.id}`, style: 'success' }];
        });
        rows.push([{ text: '➕ افزودن عادت جدید', callback_data: 'cmenu:habit_add', style: 'primary' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔥 <b>لیست عادت‌های روزانه شما (برای ثبت چک‌این امروز روی عادت بزنید):</b>',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action.startsWith('habit_done:')) {
        const hid = action.slice(11);
        const h = db
          .prepare(`SELECT id, content_text, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'habit' AND key_name = ?`)
          .get(hid, botId, tgId) as { id: string; content_text: string; meta_json: string } | undefined;
        if (h) {
          let meta: { streak?: number; lastDay?: string } = {};
          try {
            meta = JSON.parse(h.meta_json || '{}') as typeof meta;
          } catch {
            meta = {};
          }
          const today = new Date().toISOString().slice(0, 10);
          if (meta.lastDay === today) {
            await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `✅ عادت «${h.content_text}» امروز قبلاً ثبت شده است! استریک فعلی: 🔥 ${meta.streak || 1} روز` });
            return;
          }
          meta.streak = (meta.streak || 0) + 1;
          meta.lastDay = today;
          db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(meta), h.id);
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `🎉 آفرین! چک‌این امروز «${h.content_text}» ثبت شد!\n🔥 زنجیره موفقیت (Streak): <b>${meta.streak} روز پیاپی</b>`,
            parse_mode: 'HTML',
          });
        }
        return;
      }

      if (action === 'fc_add') {
        childCustomerStep.set(stepKey, 'awaiting_fc_add');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🧠 روی کارت و پشت کارت را با خط عمودی بفرستید:\n<code>Serendipity | کشف اتفاقی چیزهای ارزشمند</code>',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'fc_review') {
        const cards = db
          .prepare(`SELECT id, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'flashcard' AND key_name = ? ORDER BY created_at ASC LIMIT 20`)
          .all(botId, tgId) as Array<{ id: string; content_text: string; meta_json: string }>;
        if (cards.length === 0) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '🧠 هنوز فلش‌کارتی نساخته‌اید.',
            reply_markup: { inline_keyboard: [[{ text: '➕ ساخت اولین فلش‌کارت', callback_data: 'cmenu:fc_add', style: 'success' }]] },
          });
          return;
        }
        const card = cards[Math.floor(Math.random() * cards.length)];
        let meta: { back?: string; box?: number } = {};
        try {
          meta = JSON.parse(card.meta_json || '{}') as typeof meta;
        } catch {
          meta = {};
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `🧠 <b>مرور جعبه لایتنر (خانه ${meta.box || 1})</b>\n━━━━━━━━━━━━━━━━━━━━━━\n❓ <b>پرسش:</b> ${card.content_text}\n\n💡 <b>پاسخ:</b> <tg-spoiler>${meta.back || '—'}</tg-spoiler>`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✅ بلد بودم (ارتقا)', callback_data: `cmenu:fc_grade:${card.id}:ok`, style: 'success' },
                { text: '🔄 مرور مجدد', callback_data: `cmenu:fc_grade:${card.id}:again`, style: 'danger' },
              ],
            ],
          },
        });
        return;
      }

      if (action.startsWith('fc_grade:')) {
        const [, cid, res] = action.split(':');
        const c = db
          .prepare(`SELECT id, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'flashcard'`)
          .get(cid, botId) as { id: string; meta_json: string } | undefined;
        if (c) {
          let meta: { back?: string; box?: number } = {};
          try {
            meta = JSON.parse(c.meta_json || '{}') as typeof meta;
          } catch {
            meta = {};
          }
          meta.box = res === 'ok' ? Math.min(5, (meta.box || 1) + 1) : 1;
          db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(meta), c.id);
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: res === 'ok' ? `✅ کارت به خانه ${meta.box} لایتنر منتقل شد!` : '🔄 کارت به خانه ۱ بازگشت.',
            reply_markup: { inline_keyboard: [[{ text: '🧠 کارت بعدی', callback_data: 'cmenu:fc_review', style: 'primary' }]] },
          });
        }
        return;
      }

      if (action === 'whisper_new') {
        childCustomerStep.set(stepKey, 'awaiting_whisper_input');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🤫 یوزرنیم یا آیدی عددی گیرنده + متن محرمانه را با خط عمودی بفرستید:\n<code>@username | متن نجوای محرمانه</code>',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'whisper_list') {
        const list = db
          .prepare(`SELECT id, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'whisper' AND key_name = ? ORDER BY created_at DESC LIMIT 10`)
          .all(botId, tgId) as Array<{ id: string; meta_json: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            list.length === 0
              ? '📬 هنوز نجوایی نساخته‌اید.'
              : `📬 <b>لینک‌های نجوای شما (${list.length}):</b>\n\n` +
                list
                  .map((w, i) => {
                    const m = (() => {
                      try {
                        return JSON.parse(w.meta_json || '{}') as { target?: string };
                      } catch {
                        return {};
                      }
                    })();
                    return `${i + 1}. برای ${m.target || 'مخاطب'}\nhttps://t.me/${bot.bot_username}?start=whisper_${w.id}`;
                  })
                  .join('\n\n'),
        });
        return;
      }

      if (action.startsWith('whisper_open:')) {
        const wid = action.slice(13);
        const w = db
          .prepare(`SELECT key_name, content_text, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'whisper'`)
          .get(wid, botId) as { key_name: string; content_text: string; meta_json: string } | undefined;
        if (!w) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ نجوا یافت نشد.' });
          return;
        }
        let meta: { target?: string } = {};
        try {
          meta = JSON.parse(w.meta_json || '{}') as typeof meta;
        } catch {
          meta = {};
        }
        const t = (meta.target || '').replace(/^@/, '').toLowerCase();
        const myU = (cq.from.username || '').toLowerCase();
        const allowed = w.key_name === tgId || t === tgId || (myU && t === myU) || isAdmin;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: allowed ? `🤫 <b>متن نجوای محرمانه برای شما:</b>\n\n«${w.content_text}»` : '🔒 شما مجاز به مشاهده این نجوای محرمانه نیستید!',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'escrow_new') {
        childCustomerStep.set(stepKey, 'awaiting_escrow_input');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🤝 مشخصات معامله امن (Escrow) را بفرستید:\n<code>موضوع یا آیدی طرف مقابل | مبلغ معامله (تومان) | شرایط تحویل</code>',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'escrow_list') {
        const list = db
          .prepare(`SELECT id, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'escrow' ORDER BY created_at DESC LIMIT 10`)
          .all(botId) as Array<{ id: string; content_text: string; meta_json: string }>;
        if (list.length === 0) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🔍 هنوز معامله‌ای ثبت نشده است.' });
          return;
        }
        const rows: TgInlineButton[][] = list.map((e) => {
          const m = (() => {
            try {
              return JSON.parse(e.meta_json || '{}') as { amount?: string; status?: string };
            } catch {
              return {};
            }
          })();
          return [
            { text: `🤝 ${e.content_text.slice(0, 22)} (${m.status || 'باز'})`, callback_data: `cmenu:escrow_step:${e.id}:paid`, style: 'primary' },
            { text: '✅ آزادسازی و تکمیل', callback_data: `cmenu:escrow_step:${e.id}:done`, style: 'success' },
          ];
        });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `🤝 <b>معاملات امن ثبت‌شده (${list.length}):</b>`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action.startsWith('escrow_step:')) {
        const [, eid, status] = action.split(':');
        const row = db.prepare(`SELECT id, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'escrow'`).get(eid, botId) as
          | { id: string; meta_json: string }
          | undefined;
        if (row) {
          let meta: Record<string, unknown> = {};
          try {
            meta = JSON.parse(row.meta_json || '{}') as Record<string, unknown>;
          } catch {
            meta = {};
          }
          meta.status = status === 'done' ? 'تکمیل و آزادسازی وجه ✅' : 'واریز امانت و انتظار تحویل ⏳';
          db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(meta), row.id);
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `✅ وضعیت معامله به «${meta.status}» تغییر یافت.` });
        }
        return;
      }

      if (action === 'event_list') {
        const events = db
          .prepare(`SELECT id, key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'event' ORDER BY created_at DESC LIMIT 10`)
          .all(botId) as Array<{ id: string; key_name: string; content_text: string }>;
        const rows: TgInlineButton[][] = events.map((ev) => [
          { text: `🎟 دریافت بلیط QR: ${ev.key_name}`, callback_data: `cmenu:event_join:${ev.id}`, style: 'success' },
        ]);
        if (isAdmin) rows.push([{ text: '➕ ساخت رویداد جدید', callback_data: 'cmenu:event_add', style: 'primary' }]);
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            events.length === 0
              ? '🎟 هنوز رویدادی ثبت نشده است.'
              : `🎟 <b>رویدادها و وبینارهای فعال (${events.length}):</b>\n\n` + events.map((ev, i) => `${i + 1}. <b>${ev.key_name}</b> — ${ev.content_text}`).join('\n'),
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action === 'event_add' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_event_add');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🎟 عنوان و زمان/مکان رویداد را ارسال کنید:\n<code>همایش هوش مصنوعی | پنجشنبه ساعت ۱۸ - آنلاین</code>',
          parse_mode: 'HTML',
        });
        return;
      }

      if (action.startsWith('event_join:')) {
        const eid = action.slice(11);
        const ev = db
          .prepare(`SELECT id, key_name, content_text FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'event'`)
          .get(eid, botId) as { id: string; key_name: string; content_text: string } | undefined;
        if (!ev) return;
        const ticketCode = `EV-${tgId.slice(-4)}-${eid.slice(0, 5).toUpperCase()}`;
        db.prepare(
          `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
           VALUES (?, ?, 'event_ticket', ?, ?, ?, ?)`
        ).run(crypto.randomUUID(), botId, tgId, `${ev.key_name} | کد: ${ticketCode}`, JSON.stringify({ eventId: ev.id, code: ticketCode }), new Date().toISOString());
        const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=420x420&data=${encodeURIComponent(`POMPNET-TICKET:${ticketCode}:${ev.key_name}`)}`;
        await telegramApi(token, 'sendPhoto', {
          chat_id: chatId,
          photo: qrUrl,
          caption: `🎫 <b>بلیط اختصاصی شما صادر شد!</b>\n📌 رویداد: <b>${ev.key_name}</b>\n📅 جزئیات: ${ev.content_text}\n🔖 کد بلیط: <code>${ticketCode}</code>`,
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'event_my') {
        const my = db
          .prepare(`SELECT content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'event_ticket' AND key_name = ? ORDER BY created_at DESC LIMIT 10`)
          .all(botId, tgId) as Array<{ content_text: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: my.length === 0 ? '🎫 هنوز بلیطی دریافت نکرده‌اید.' : `🎫 <b>بلیط‌های ثبت‌نام‌شده شما:</b>\n\n` + my.map((t, i) => `${i + 1}. ${t.content_text}`).join('\n'),
          parse_mode: 'HTML',
        });
        return;
      }

      // === EDUCATIONAL CHANNEL STUDIO CATALOG ===
      if (action === 'edu_catalog') {
        const lessons = db
          .prepare(`SELECT id, key_name FROM bot_assets WHERE bot_id = ? AND asset_type = 'tutorial_lesson' ORDER BY created_at DESC LIMIT 15`)
          .all(botId) as Array<{ id: string; key_name: string }>;
        const rows: TgInlineButton[][] = lessons.map((l) => [
          { text: `📘 ${l.key_name}`, callback_data: `cmenu:edu_read:${l.id}`, style: 'primary' },
        ]);
        if (isAdmin) {
          rows.push([{ text: '✍️ ساخت مطلب آموزشی جدید (رنگی)', callback_data: 'cmenu:studio_edu_compose', style: 'success' }]);
        }
        rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            lessons.length === 0
              ? '🎓 هنوز مطلب آموزشی ثبت نشده است.'
              : `🎓 <b>فهرست دروس و مطالب آموزشی ${bot.shop_name} (${lessons.length}):</b>`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      if (action.startsWith('edu_read:')) {
        const lid = action.slice(9);
        const lesson = db
          .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'tutorial_lesson'`)
          .get(lid, botId) as { id: string; key_name: string; content_text: string; meta_json: string } | undefined;
        if (!lesson) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ این درس یافت نشد.' });
          return;
        }
        let meta: { channelId?: string; buttons?: StudioButtonItem[] } = {};
        try {
          meta = JSON.parse(lesson.meta_json || '{}') as typeof meta;
        } catch {
          meta = {};
        }
        const rows: TgInlineButton[][] = (meta.buttons || []).slice(0, 6).map((b) => [
          { text: b.text, url: b.url, style: b.color || 'primary' },
        ]);
        if (meta.channelId && meta.channelId.startsWith('@')) {
          rows.push([{ text: `📣 ورود مستقیم به کانال ${meta.channelId}`, url: `https://t.me/${meta.channelId.slice(1)}`, style: 'success' }]);
        }
        rows.push([{ text: '🎓 بازگشت به فهرست دروس', callback_data: 'cmenu:edu_catalog', style: 'danger' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: lesson.content_text,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: rows },
        });
        return;
      }

      // === CLOUDFLARE WORKER & PUBLIC DOMAIN STATUS ===
      if (action === 'cf_status') {
        const workerUrl = getSavedCloudflareWorkerUrl();
        const customDomain = getSetting('cloudflare_custom_domain', DEFAULT_CUSTOM_DOMAIN);
        const publicOpen = getPublicSiteUrl();
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '☁️ <b>وضعیت استقرار کلودفلر و دامنه اختصاصی</b>',
            '━━━━━━━━━━━━━━━━━━━━━━',
            `🌐 دامنه اختصاصی: <code>https://${customDomain}</code>`,
            `🌍 لینک عمومی باز برای همه: <code>${publicOpen}</code>`,
            `⚙️ آدرس Worker: <code>${workerUrl || 'آماده اتصال از پنل مدیریت'}</code>`,
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🌐 ورود فوری به سایت (باز برای همه)', url: publicOpen, style: 'success' }],
              [{ text: '📡 تست سلامت و تاخیر سایت', callback_data: 'cmenu:uptime_ping_site', style: 'primary' }],
            ],
          },
        });
        return;
      }

      if (action === 'uptime_ping_site') {
        const target = sanitizeWebsiteUrl(settings.website_url) || getPublicSiteUrl();
        const t0 = Date.now();
        let statusLine = '❌ پاسخ دریافت نشد';
        try {
          const r = await fetch(target, { method: 'GET', signal: AbortSignal.timeout(6000) });
          statusLine = `🟢 آنلاین (HTTP ${r.status}) — ⏱ <b>${Date.now() - t0}ms</b>`;
        } catch (err) {
          statusLine = `🔴 خطا: ${err instanceof Error ? err.message : 'Timeout'}`;
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `📡 <b>تست زنده سلامت سایت</b>\n🔗 <code>${target}</code>\n📊 وضعیت: ${statusLine}`,
          parse_mode: 'HTML',
        });
        return;
      }

      // === 1,000 BLUEPRINT SPECIALIST ===
      if (action === 'bp_run' || action === 'bp_info') {
        const bp = settings.blueprint_id ? getBlueprintById(String(settings.blueprint_id)) : undefined;
        if (!bp) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '🧩 هنوز طرحی از کاتالوگ ۱,۰۰۰ ربات روی این ربات انتخاب نشده است. از ربات مادر یا پنل وب طرح دلخواه را متصل کنید.',
          });
          return;
        }
        if (action === 'bp_info') {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: [
              `${getBlueprintIcon(bp.categoryId)} <b>${bp.title}</b>`,
              `📂 دسته‌بندی: <b>${bp.categoryTitle}</b> | 🔖 کد: <code>${bp.id}</code>`,
              '━━━━━━━━━━━━━━━━━━━━━━',
              `📝 ${bp.desc}`,
              '',
              '🛠 <b>ماژول‌های تخصصی فعال:</b>',
              ...bp.actionLabels.map((m, i) => `${i + 1}. ${m}`),
              '',
              `⚡ دستورات سریع: <code>/start</code> · <code>/help</code>`,
            ].join('\n'),
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: `▶️ اجرای دستیار تخصصی ${bp.title}`, callback_data: 'cmenu:bp_run', style: 'success' }]] },
          });
          return;
        }
        childCustomerStep.set(stepKey, 'awaiting_bp_prompt');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `${getBlueprintIcon(bp.categoryId)} <b>حالت اجرایی «${bp.title}» فعال است!</b>\nسؤال، داده یا درخواست تخصصی خود در حوزه «${bp.categoryTitle}» را ارسال کنید:`,
          parse_mode: 'HTML',
        });
        return;
      }

      // === VIP CHANNEL GATEKEEPER ===
      if (action === 'vip_gate_link') {
        const chan = String(settings.studio_default_channel || settings.forced_channel || '').trim();
        if (!chan) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '⚠️ ابتدا مدیر باید آیدی کانال VIP را در تنظیمات مرکز نشر وارد کند.' });
          return;
        }
        const inv = await telegramApi<{ invite_link?: string }>(token, 'createChatInviteLink', {
          chat_id: chan,
          member_limit: 1,
          name: `VIP-${tgId}`,
        });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            inv.ok && inv.result?.invite_link
              ? `🔐 <b>لینک اختصاصی یک‌بارمصرف عضویت در کانال VIP:</b>\n\n👇 فقط برای حساب شما فعال است:`
              : `❌ ربات نتوانست لینک VIP بسازد: ${inv.description || 'ربات را در کانال VIP ادمین کنید.'}`,
          parse_mode: 'HTML',
          reply_markup: inv.ok && inv.result?.invite_link ? { inline_keyboard: [[{ text: '🔐 ورود فوری به کانال VIP', url: inv.result.invite_link, style: 'success' }]] } : undefined,
        });
        return;
      }

      if (action === 'vip_gate_status') {
        const ordCount = (db.prepare(`SELECT COUNT(*) as c FROM bot_orders WHERE bot_id = ? AND customer_id = ? AND status = 'active'`).get(botId, customer.id) as { c: number }).c;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `🎫 <b>وضعیت اشتراک VIP شما:</b> ${ordCount > 0 || isAdmin ? '🟢 اشتراک فعال' : '⚪️ عضو عادی'}\n💰 موجودی کیف پول: ${customer.balance_toman.toLocaleString('fa-IR')} تومان`,
          parse_mode: 'HTML',
        });
        return;
      }

      // === RSS AUTO PUBLISHER ===
      if (action === 'rss_add') {
        childCustomerStep.set(stepKey, 'awaiting_rss_add');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📡 آدرس فید RSS یا Atom (با https://) را ارسال کنید:' });
        return;
      }

      if (action === 'rss_fetch') {
        const feeds = db.prepare(`SELECT content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'rss_feed' ORDER BY created_at DESC LIMIT 3`).all(botId) as Array<{ content_text: string }>;
        if (feeds.length === 0) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📡 هنوز فید RSS ثبت نشده است. روی «افزودن آدرس فید جدید» بزنید.' });
          return;
        }
        const feedUrl = feeds[0].content_text;
        try {
          const r = await fetch(feedUrl, { signal: AbortSignal.timeout(7000) });
          const xml = await r.text();
          const titles = Array.from(xml.matchAll(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/gi))
            .map((m) => m[1].trim())
            .filter(Boolean)
            .slice(1, 7);
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: titles.length > 0 ? `📰 <b>آخرین تیترهای زنده فید RSS:</b>\n\n` + titles.map((t, i) => `${i + 1}. ${t}`).join('\n') : '⚠️ عنوانی در فید یافت نشد.',
            parse_mode: 'HTML',
          });
        } catch {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ خطا در دریافت فید RSS.' });
        }
        return;
      }

      // === GIVEAWAY HOST ===
      if (action === 'giveaway_list') {
        const list = db.prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'giveaway' ORDER BY created_at DESC LIMIT 8`).all(botId) as Array<{ id: string; key_name: string; content_text: string; meta_json: string }>;
        const rows: TgInlineButton[][] = list.map((g) => {
          const entries = (() => {
            try { return ((JSON.parse(g.meta_json || '{}') as { participants?: string[] }).participants || []).length; } catch { return 0; }
          })();
          return [{ text: `🎉 شرکت در: ${g.key_name} (${entries} نفر)`, callback_data: `cmenu:giveaway_join:${g.id}`, style: 'success' }];
        });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: list.length === 0 ? '🎉 هنوز قرعه‌کشی فعالی ساخته نشده است.' : '🎉 <b>قرعه‌کشی‌های فعال:</b>',
          parse_mode: 'HTML',
          reply_markup: rows.length > 0 ? { inline_keyboard: rows } : undefined,
        });
        return;
      }

      if (action === 'giveaway_add' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_giveaway_add');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🎉 عنوان و جایزه قرعه‌کشی را با | بفرستید:\n<code>قرعه‌کشی ویژه | اشتراک ۱ ساله VIP</code>', parse_mode: 'HTML' });
        return;
      }

      if (action.startsWith('giveaway_join:')) {
        const gid = action.slice(14);
        const row = db.prepare(`SELECT id, key_name, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'giveaway'`).get(gid, botId) as { id: string; key_name: string; meta_json: string } | undefined;
        if (!row) return;
        let meta: { participants?: string[] } = {};
        try { meta = JSON.parse(row.meta_json || '{}') as typeof meta; } catch { meta = {}; }
        const list = Array.isArray(meta.participants) ? meta.participants : [];
        if (!list.includes(tgId)) {
          list.push(tgId);
          meta.participants = list;
          db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(meta), row.id);
        }
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `✅ شانس شما در قرعه‌کشی «${row.key_name}» ثبت شد! (مجموع شرکت‌کنندگان: ${list.length})` });
        return;
      }

      // === UPTIME MONITOR ===
      if (action === 'uptime_check') {
        childCustomerStep.set(stepKey, 'awaiting_uptime_url');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📡 آدرس سایت (با https://) را بفرستید تا پینگ و کد وضعیت HTTP آن ثبت و پایش شود:' });
        return;
      }

      if (action === 'uptime_list') {
        const list = db.prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'uptime_target' ORDER BY created_at DESC LIMIT 12`).all(botId) as Array<{ key_name: string; content_text: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: list.length === 0 ? '📋 هنوز سایتی برای پایش ثبت نشده است.' : `📡 <b>سایت‌های پایش‌شده:</b>\n\n` + list.map((u, i) => `${i + 1}. <code>${u.key_name}</code>\n   ${u.content_text}`).join('\n'),
          parse_mode: 'HTML',
        });
        return;
      }

      // === E-COMMERCE CART ===
      if (action === 'cart_catalog') {
        const items = db.prepare(`SELECT id, key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'shop_item' ORDER BY created_at DESC LIMIT 12`).all(botId) as Array<{ id: string; key_name: string; content_text: string }>;
        const rows: TgInlineButton[][] = items.map((it) => [{ text: `🛒 افزودن ${it.key_name} (${it.content_text})`, callback_data: `cmenu:cart_add:${it.id}`, style: 'success' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: items.length === 0 ? '🛍 هنوز کالایی ثبت نشده است.' : '🛍 <b>لیست کالاهای فروشگاه:</b>',
          parse_mode: 'HTML',
          reply_markup: rows.length > 0 ? { inline_keyboard: rows } : undefined,
        });
        return;
      }

      if (action === 'cart_add_item' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_cart_item_add');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🛍 نام کالا و قیمت را با | بفرستید:\n<code>هدفون بی‌سیم | ۲,۵۰۰,۰۰۰ تومان</code>', parse_mode: 'HTML' });
        return;
      }

      if (action.startsWith('cart_add:')) {
        const iid = action.slice(9);
        const it = db.prepare(`SELECT key_name, content_text FROM bot_assets WHERE id = ? AND bot_id = ?`).get(iid, botId) as { key_name: string; content_text: string } | undefined;
        if (!it) return;
        db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'cart_entry', ?, ?, '{}', ?)`)
          .run(crypto.randomUUID(), botId, tgId, `${it.key_name} — ${it.content_text}`, new Date().toISOString());
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `✅ «${it.key_name}» به سبد خرید شما اضافه شد!` });
        return;
      }

      if (action === 'cart_view') {
        const list = db.prepare(`SELECT content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'cart_entry' AND key_name = ? ORDER BY created_at DESC LIMIT 15`).all(botId, tgId) as Array<{ content_text: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: list.length === 0 ? '🛒 سبد خرید شما خالی است.' : `🛒 <b>سبد خرید شما (${list.length} کالا):</b>\n\n` + list.map((c, i) => `${i + 1}. ${c.content_text}`).join('\n'),
          parse_mode: 'HTML',
          reply_markup: list.length > 0 ? { inline_keyboard: [[{ text: '✅ ثبت نهایی سفارش', callback_data: 'cmenu:cart_checkout', style: 'success' }]] } : undefined,
        });
        return;
      }

      if (action === 'cart_checkout') {
        const list = db.prepare(`SELECT content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'cart_entry' AND key_name = ?`).all(botId, tgId) as Array<{ content_text: string }>;
        db.prepare(`DELETE FROM bot_assets WHERE bot_id = ? AND asset_type = 'cart_entry' AND key_name = ?`).run(botId, tgId);
        for (const admId of adminIds) {
          void telegramApi(token, 'sendMessage', {
            chat_id: admId,
            text: `🛒 <b>سفارش جدید سبد خرید در @${bot.bot_username}</b>\n👤 کاربر: ${customer.first_name || tgId}\n\n` + list.map((c, i) => `${i + 1}. ${c.content_text}`).join('\n'),
            parse_mode: 'HTML',
          });
        }
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '✅ سفارش شما نهایی و برای مدیر فروشگاه ارسال شد!' });
        return;
      }

      // === TOURNAMENT BRACKET ===
      if (action === 'tourney_list') {
        const list = db.prepare(`SELECT id, key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'tournament' ORDER BY created_at DESC LIMIT 10`).all(botId) as Array<{ id: string; key_name: string; content_text: string }>;
        const rows: TgInlineButton[][] = list.map((t) => [{ text: `🏆 ثبت‌نام: ${t.key_name}`, callback_data: `cmenu:tourney_join:${t.id}`, style: 'success' }]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: list.length === 0 ? '🏆 هنوز تورنمنتی ساخته نشده است.' : `🏆 <b>تورنمنت‌های فعال:</b>\n` + list.map((t, i) => `${i + 1}. <b>${t.key_name}</b> — ${t.content_text}`).join('\n'),
          parse_mode: 'HTML',
          reply_markup: rows.length > 0 ? { inline_keyboard: rows } : undefined,
        });
        return;
      }

      if (action === 'tourney_add' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_tourney_add');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🏆 نام تورنمنت و جایزه/بازی را با | بفرستید:\n<code>جام FC 26 | ۱۶ نفر - حذفی</code>', parse_mode: 'HTML' });
        return;
      }

      if (action.startsWith('tourney_join:')) {
        const tid = action.slice(13);
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `✅ ثبت‌نام شما در تورنمنت با کد <code>${tid.slice(0, 8)}</code> تایید شد!`, parse_mode: 'HTML' });
        return;
      }

      // === ANONYMOUS CONFESSION WALL ===
      if (action === 'confess_new') {
        childCustomerStep.set(stepKey, 'awaiting_confess_text');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🤫 متن دل‌نوشته یا اعتراف ناشناس خود را بنویسید (بدون نمایش نام شما ثبت می‌شود):' });
        return;
      }

      if (action === 'confess_list') {
        const list = db.prepare(`SELECT content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'confession' ORDER BY created_at DESC LIMIT 10`).all(botId) as Array<{ content_text: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: list.length === 0 ? '📜 دیوار ناشناس هنوز خالی است.' : `📜 <b>آخرین پیام‌های دیوار ناشناس:</b>\n\n` + list.map((c, i) => `🔸 #${i + 1}: ${c.content_text}`).join('\n\n'),
          parse_mode: 'HTML',
        });
        return;
      }

      // === CRYPTO AIRDROP & WALLET ===
      if (action === 'airdrop_claim') {
        const today = new Date().toISOString().slice(0, 10);
        const existing = db.prepare(`SELECT id, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'airdrop_pts' AND key_name = ? LIMIT 1`).get(botId, tgId) as { id: string; content_text: string; meta_json: string } | undefined;
        let pts = existing ? Number.parseInt(existing.content_text || '0', 10) || 0 : 0;
        let meta: { lastDay?: string; wallet?: string } = {};
        if (existing) {
          try { meta = JSON.parse(existing.meta_json || '{}') as typeof meta; } catch { meta = {}; }
        }
        if (meta.lastDay === today) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `⏳ امتیاز امروز دریافت شده است. مجموع امتیاز ایردراپ شما: <b>${pts}</b>`, parse_mode: 'HTML' });
          return;
        }
        pts += 100;
        meta.lastDay = today;
        if (existing) {
          db.prepare(`UPDATE bot_assets SET content_text = ?, meta_json = ? WHERE id = ?`).run(String(pts), JSON.stringify(meta), existing.id);
        } else {
          db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'airdrop_pts', ?, ?, ?, ?)`).run(crypto.randomUUID(), botId, tgId, String(pts), JSON.stringify(meta), new Date().toISOString());
        }
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `🪂 +۱۰۰ امتیاز ایردراپ به حساب شما اضافه شد!\n💎 مجموع امتیاز شما: <b>${pts}</b>`, parse_mode: 'HTML' });
        return;
      }

      if (action === 'airdrop_wallet') {
        childCustomerStep.set(stepKey, 'awaiting_airdrop_wallet');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🔗 آدرس کیف پول TON یا EVM (0x...) خود را ارسال کنید:' });
        return;
      }

      // === PODCAST EPISODE HUB ===
      if (action === 'podcast_list') {
        const eps = db.prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'podcast_ep' ORDER BY created_at DESC LIMIT 12`).all(botId) as Array<{ key_name: string; content_text: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: eps.length === 0 ? '🎧 هنوز اپیزودی ثبت نشده است.' : `🎧 <b>اپیزودهای پادکست:</b>\n\n` + eps.map((e, i) => `${i + 1}. <b>${e.key_name}</b>\n${e.content_text}`).join('\n\n'),
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'podcast_add' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_podcast_add');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🎧 فایل صوتی، ویس یا عنوان/لینک اپیزود را بفرستید:' });
        return;
      }

      // === PDF EBOOK LIBRARY ===
      if (action === 'ebook_list') {
        const books = db.prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'ebook' ORDER BY created_at DESC LIMIT 12`).all(botId) as Array<{ key_name: string; content_text: string }>;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: books.length === 0 ? '📚 کتابخانه خالی است.' : `📚 <b>کتابخانه PDF و جزوه‌ها:</b>\n\n` + books.map((b, i) => `${i + 1}. <b>${b.key_name}</b> — ${b.content_text}`).join('\n'),
          parse_mode: 'HTML',
        });
        return;
      }

      if (action === 'ebook_add' && isAdmin) {
        childCustomerStep.set(stepKey, 'adm_ebook_add');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📚 نام کتاب و لینک/توضیح را با | بفرستید (یا فایل PDF ارسال کنید):' });
        return;
      }

      // === POMODORO FOCUS ===
      if (action === 'pomodoro_log') {
        db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'pomodoro', ?, '25', '{}', ?)`).run(crypto.randomUUID(), botId, tgId, new Date().toISOString());
        const cnt = (db.prepare(`SELECT COUNT(*) as c FROM bot_assets WHERE bot_id = ? AND asset_type = 'pomodoro' AND key_name = ?`).get(botId, tgId) as { c: number }).c;
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `⏱ جلسه تمرکز ۲۵ دقیقه‌ای ثبت شد!\n🔥 مجموع جلسات شما: <b>${cnt}</b> (${cnt * 25} دقیقه مطالعه مفید)`, parse_mode: 'HTML' });
        return;
      }

      if (action === 'pomodoro_stats') {
        const cnt = (db.prepare(`SELECT COUNT(*) as c FROM bot_assets WHERE bot_id = ? AND asset_type = 'pomodoro' AND key_name = ?`).get(botId, tgId) as { c: number }).c;
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `📊 <b>آمار تمرکز پومودورو:</b>\n✅ جلسات تکمیل‌شده: <b>${cnt}</b>\n⏳ زمان کل: <b>${cnt * 25} دقیقه</b>`, parse_mode: 'HTML' });
        return;
      }

      // === DEVTOOL (JSON / BASE64 / UUID) ===
      if (action === 'devtool_json') {
        childCustomerStep.set(stepKey, 'awaiting_devtool_input');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🛠 JSON خام یا متن را برای فرمت‌دهی / Base64 بفرستید (یا <code>b64 متن</code> / <code>regex الگو | متن</code>):', parse_mode: 'HTML' });
        return;
      }

      if (action === 'devtool_uuid') {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `🔑 <b>UUIDv4 و کلید تصادفی امن:</b>\n\n• <code>${crypto.randomUUID()}</code>\n• <code>${crypto.randomUUID()}</code>\n• Secret Hex: <code>${crypto.randomBytes(16).toString('hex')}</code>`,
          parse_mode: 'HTML',
        });
        return;
      }

      // === DAILY EXPENSE LEDGER ===
      if (action === 'ledger_add') {
        childCustomerStep.set(stepKey, 'awaiting_ledger_input');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '💸 مبلغ و شرح را بفرستید:\n• هزینه: <code>-250000 | خرید اینترنت</code>\n• درآمد: <code>+1200000 | فروش سرویس</code>', parse_mode: 'HTML' });
        return;
      }

      if (action === 'ledger_summary') {
        const rows = db.prepare(`SELECT content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'ledger' AND key_name = ? ORDER BY created_at DESC LIMIT 20`).all(botId, tgId) as Array<{ content_text: string; meta_json: string }>;
        let net = 0;
        const lines: string[] = [];
        for (const r of rows) {
          const amt = (() => { try { return Number((JSON.parse(r.meta_json || '{}') as { amount?: number }).amount) || 0; } catch { return 0; } })();
          net += amt;
          lines.push(`${amt >= 0 ? '🟢 +' : '🔴 '}${amt.toLocaleString('fa-IR')} ت — ${r.content_text}`);
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: rows.length === 0 ? '📊 هنوز تراکنشی ثبت نکرده‌اید.' : `📊 <b>تراز مالی شما: ${net.toLocaleString('fa-IR')} تومان</b>\n━━━━━━━━━━━━━━━━━━━━━━\n` + lines.slice(0, 12).join('\n'),
          parse_mode: 'HTML',
        });
        return;
      }
    }

    if (data.startsWith('cmenu:captcha:')) {
      const [, , uid, ans] = data.split(':');
      if (tgId !== uid && !isAdmin) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'این آزمون برای کاربر تازه‌وارد است.', show_alert: true });
        return;
      }
      if (ans === 'ok') {
        await telegramApi(token, 'restrictChatMember', {
          chat_id: chatId,
          user_id: Number(uid),
          permissions: {
            can_send_messages: true,
            can_send_audios: true,
            can_send_documents: true,
            can_send_photos: true,
            can_send_videos: true,
            can_send_other_messages: true,
            can_add_web_page_previews: true,
          },
        });
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '✅ تایید شد! خوش آمدید.' });
        if (cq.message?.message_id) {
          void telegramApi(token, 'deleteMessage', { chat_id: chatId, message_id: cq.message.message_id });
        }
      } else {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '❌ پاسخ اشتباه است، گزینه صحیح را بزنید.', show_alert: true });
      }
      return;
    }

    if (data === 'anon:send_id') {
      childCustomerStep.set(`${botId}:${tgId}`, 'awaiting_anon_target');
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '🆔 شناسه عددی تلگرام گیرنده را ارسال کنید:',
      });
      return;
    }

    if (data.startsWith('anon_reply:')) {
      const targetTg = data.split(':')[1];
      childAnonTarget.set(`${botId}:${tgId}`, targetTg);
      childCustomerStep.set(`${botId}:${tgId}`, 'awaiting_anon_msg');
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '💌 پاسخ ناشناس خود را بنویسید:',
      });
      return;
    }

    if (data === 'game:menu') {
      if (!effFlags.gamesOn) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'این بخش در این ربات فعال نیست.' });
        return;
      }
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `🎮 منوی بازی و سرگرمی — ${bot.shop_name}\n🪙 سکه شما: ${(customer.points || 0).toLocaleString('fa-IR')}`,
        reply_markup: buildGameHubKeyboard('game', true),
      });
      return;
    }

    if (data === 'game:ttt_noop') {
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      return;
    }

    if (data === 'game:ttt_start') {
      const key = `${botId}:${tgId}`;
      const board: Array<'X' | 'O' | ''> = Array(9).fill('');
      tttGames.set(key, { board, active: true });
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '❌⭕️ بازی دوز واقعی (Tic-Tac-Toe)\nشما ❌ هستید و ربات ⭕️ است. روی یک خانه خالی بزنید (+۳۰۰ سکه جایزه برد):',
        reply_markup: buildTttKeyboard(board, 'game', false),
      });
      return;
    }

    if (data.startsWith('game:ttt:')) {
      const idx = Number.parseInt(data.split(':')[2] || '-1', 10);
      const key = `${botId}:${tgId}`;
      const game = tttGames.get(key) || { board: Array(9).fill('') as Array<'X' | 'O' | ''>, active: true };
      if (!game.active || idx < 0 || idx > 8 || game.board[idx] !== '') {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'این خانه پر است یا بازی تمام شده!' });
        return;
      }
      game.board[idx] = 'X';
      let winner = checkTttWinner(game.board);
      if (!winner) {
        const botIdx = pickTttBotMove(game.board);
        if (botIdx >= 0) game.board[botIdx] = 'O';
        winner = checkTttWinner(game.board);
      }
      if (winner) {
        game.active = false;
        const reward = winner === 'X' ? 300 : winner === 'draw' ? 80 : 10;
        db.prepare(`UPDATE bot_customers SET points = points + ? WHERE id = ?`).run(reward, customer.id);
        tttGames.set(key, game);
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        const statusMsg =
          winner === 'X'
            ? `🎉 تبریک! شما در بازی دوز برنده شدید! (+۳۰۰ سکه)`
            : winner === 'draw'
            ? `🤝 بازی مساوی شد! (+۸۰ سکه)`
            : `⭕️ این دست ربات برنده شد! (+۱۰ سکه تشویقی)`;
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `${statusMsg}\n🪙 مجموع سکه‌های شما: ${((customer.points || 0) + reward).toLocaleString('fa-IR')}`,
          reply_markup: buildTttKeyboard(game.board, 'game', true),
        });
        return;
      }
      tttGames.set(key, game);
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      if (cq.message?.message_id) {
        await telegramApi(token, 'editMessageReplyMarkup', {
          chat_id: chatId,
          message_id: cq.message.message_id,
          reply_markup: buildTttKeyboard(game.board, 'game', false),
        });
      } else {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: 'نوبت شماست (❌):',
          reply_markup: buildTttKeyboard(game.board, 'game', false),
        });
      }
      return;
    }

    if (data === 'game:rps_menu') {
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '✊✌️✋ بازی سنگ، کاغذ، قیچی!\nانتخاب خود را بزنید (برد +۱۵۰ سکه، مساوی +۳۰ سکه):',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✊ سنگ', callback_data: 'game:rps:r' },
              { text: '✋ کاغذ', callback_data: 'game:rps:p' },
              { text: '✌️ قیچی', callback_data: 'game:rps:s' },
            ],
          ],
        },
      });
      return;
    }

    if (data.startsWith('game:rps:')) {
      const userPick = data.split(':')[2] as 'r' | 'p' | 's';
      const choices: Array<'r' | 'p' | 's'> = ['r', 'p', 's'];
      const botPick = choices[Math.floor(Math.random() * 3)];
      const labels = { r: '✊ سنگ', p: '✋ کاغذ', s: '✌️ قیچی' };
      let outcome: 'win' | 'draw' | 'lose' = 'lose';
      if (userPick === botPick) outcome = 'draw';
      else if ((userPick === 'r' && botPick === 's') || (userPick === 'p' && botPick === 'r') || (userPick === 's' && botPick === 'p')) outcome = 'win';
      const reward = outcome === 'win' ? 150 : outcome === 'draw' ? 30 : 5;
      db.prepare(`UPDATE bot_customers SET points = points + ? WHERE id = ?`).run(reward, customer.id);
      await telegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: outcome === 'win' ? `🎉 بردید! +${reward} سکه` : outcome === 'draw' ? `🤝 مساوی! +${reward} سکه` : `ربات برد (+${reward} سکه)`,
      });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `شما: ${labels[userPick]}  |  ربات: ${labels[botPick]}\n${outcome === 'win' ? '🎉 تبریک! شما برنده شدید!' : outcome === 'draw' ? '🤝 مساوی شد!' : '😅 این دست ربات برد!'}\n🪙 +${reward} سکه (کل: ${((customer.points || 0) + reward).toLocaleString('fa-IR')})`,
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✊ سنگ', callback_data: 'game:rps:r' },
              { text: '✋ کاغذ', callback_data: 'game:rps:p' },
              { text: '✌️ قیچی', callback_data: 'game:rps:s' },
            ],
            [{ text: '🎮 منوی بازی‌ها', callback_data: 'game:menu' }],
          ],
        },
      });
      return;
    }

    if (data === 'game:quiz_start') {
      const qItem = QUIZ_BANK[Math.floor(Math.random() * QUIZ_BANK.length)];
      activeQuizzes.set(`${botId}:${tgId}`, { answerIdx: qItem.ans, question: qItem.q, reward: 120 });
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `❓ سوال کوییز (+۱۲۰ سکه):\n\n${qItem.q}`,
        reply_markup: {
          inline_keyboard: qItem.options.map((opt, idx) => [{ text: opt, callback_data: `game:quiz_ans:${idx}` }]),
        },
      });
      return;
    }

    if (data.startsWith('game:quiz_ans:')) {
      const picked = Number.parseInt(data.split(':')[2] || '-1', 10);
      const qKey = `${botId}:${tgId}`;
      const qState = activeQuizzes.get(qKey);
      activeQuizzes.delete(qKey);
      if (!qState) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'سوال منقضی شده. دوباره شروع کنید!' });
        return;
      }
      const ok = picked === qState.answerIdx;
      const reward = ok ? qState.reward : 5;
      db.prepare(`UPDATE bot_customers SET points = points + ? WHERE id = ?`).run(reward, customer.id);
      await telegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: ok ? '🎉 پاسخ درست! +۱۲۰ سکه' : 'پاسخ نادرست بود (+۵ سکه)',
      });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: ok
          ? `✅ آفرین! پاسخ درست بود (+۱۲۰ سکه).\n🪙 مجموع سکه‌ها: ${((customer.points || 0) + reward).toLocaleString('fa-IR')}`
          : `❌ پاسخ اشتباه بود (+۵ سکه مشارکت).`,
        reply_markup: buildGameHubKeyboard('game', true),
      });
      return;
    }

    if (data === 'game:daily') {
      const nowMs = Date.now();
      const lastDailyMs = customer.last_daily_at ? Date.parse(customer.last_daily_at) : 0;
      const diffMs = nowMs - (Number.isFinite(lastDailyMs) ? lastDailyMs : 0);
      if (lastDailyMs && diffMs < 86400000) {
        const hrsLeft = Math.max(1, Math.ceil((86400000 - diffMs) / 3600000));
        await telegramApi(token, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: `⏳ جایزه روزانه شما تا ${hrsLeft} ساعت دیگر فعال می‌شود.`,
          show_alert: true,
        });
        return;
      }
      db.prepare(`UPDATE bot_customers SET points = points + 100, last_daily_at = ? WHERE id = ?`).run(
        new Date(nowMs).toISOString(),
        customer.id
      );
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '🎁 +۱۰۰ سکه دریافت شد!' });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `🎁 تبریک! جایزه روزانه شما (+۱۰۰ سکه) واریز شد.\n🪙 مجموع سکه‌های شما: ${((customer.points || 0) + 100).toLocaleString('fa-IR')}`,
      });
      return;
    }

    if (data === 'game:dice' || data === 'game:slot') {
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      const emoji = data === 'game:slot' ? '🎰' : '🎲';
      const diceRes = await telegramApi<{ dice?: { value?: number } }>(token, 'sendDice', {
        chat_id: chatId,
        emoji,
      });
      const roll =
        diceRes.result?.dice?.value ||
        (data === 'game:slot' ? Math.floor(Math.random() * 64) + 1 : Math.floor(Math.random() * 6) + 1);
      const reward =
        data === 'game:slot'
          ? [1, 22, 43, 64].includes(roll)
            ? 500
            : roll > 48
            ? 80
            : 15
          : roll >= 5
          ? 120
          : roll >= 3
          ? 40
          : 15;
      db.prepare(`UPDATE bot_customers SET points = points + ? WHERE id = ?`).run(reward, customer.id);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `${emoji} عدد شانس: ${roll}\n🪙 پاداش شما: +${reward} سکه\n💰 کل سکه‌ها: ${((customer.points || 0) + reward).toLocaleString('fa-IR')}`,
      });
      return;
    }

    if (data === 'game:guess_menu') {
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '🎯 یک عدد بین ۱ تا ۵ حدس بزنید!\nاگر حدس شما درست باشد ۲۰۰ سکه جایزه می‌گیرید:',
        reply_markup: {
          inline_keyboard: [
            [1, 2, 3, 4, 5].map((n) => ({ text: `${n}`, callback_data: `game:guess:${n}` })),
          ],
        },
      });
      return;
    }

    if (data.startsWith('game:guess:')) {
      const picked = Number.parseInt(data.split(':')[2] || '0', 10);
      const secret = Math.floor(Math.random() * 5) + 1;
      const win = picked === secret;
      const reward = win ? 200 : 5;
      db.prepare(`UPDATE bot_customers SET points = points + ? WHERE id = ?`).run(reward, customer.id);
      await telegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: win ? '🎉 آفرین! درست حدس زدید (+۲۰۰ سکه)' : `عدد مخفی ${secret} بود (+۵ سکه شانس)`,
      });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: win
          ? `🎉 فوق‌العاده! عدد درست (${secret}) را حدس زدید و +۲۰۰ سکه برنده شدید!\n🪙 کل سکه‌ها: ${((customer.points || 0) + reward).toLocaleString('fa-IR')}`
          : `🎯 شما ${picked} را انتخاب کردید ولی عدد ${secret} بود.\n+۵ سکه تشویقی دریافت کردید!`,
      });
      return;
    }

    if (data === 'game:leaderboard') {
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      const top = db
        .prepare(`SELECT first_name, username, telegram_id, points FROM bot_customers WHERE bot_id = ? ORDER BY points DESC LIMIT 10`)
        .all(botId) as Array<{ first_name: string; username: string; telegram_id: string; points: number }>;
      const lines =
        top.length === 0
          ? ['هنوز امتیازی ثبت نشده است.']
          : top.map(
              (u, i) =>
                `${i + 1}. ${u.first_name || u.username || u.telegram_id} — 🪙 ${(u.points || 0).toLocaleString('fa-IR')} سکه`
            );
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `🏆 جدول برترین بازیکنان ${bot.shop_name}:\n\n${lines.join('\n')}`,
      });
      return;
    }

    if (data === 'game:convert') {
      if ((customer.points || 0) < 100) {
        await telegramApi(token, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: 'برای تبدیل، حداقل ۱۰۰ سکه نیاز دارید (هر ۱۰۰ سکه = ۱,۰۰۰ تومان).',
          show_alert: true,
        });
        return;
      }
      const chunks = Math.floor((customer.points || 0) / 100);
      const spentCoins = chunks * 100;
      const addToman = chunks * 1000;
      db.prepare(`UPDATE bot_customers SET points = points - ?, balance_toman = balance_toman + ? WHERE id = ?`).run(
        spentCoins,
        addToman,
        customer.id
      );
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: `✅ +${addToman} تومان شارژ شد!` });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `💱 تبدیل انجام شد!\n🪙 ${spentCoins.toLocaleString('fa-IR')} سکه به مبلغ ${addToman.toLocaleString('fa-IR')} تومان موجودی کیف پول تبدیل شد.`,
      });
      return;
    }

    if (data.startsWith('buy_product:')) {
      const ch = String(settings.forced_channel || '').trim();
      if (ch && !isAdmin) {
        const joinState = await checkForcedChannelJoin(token, ch, cq.from.id);
        if (!joinState.joined) {
          await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
          const prompt = buildForcedJoinPrompt(bot.shop_name, joinState, 'check_join');
          await telegramApi(token, 'sendMessage', { chat_id: chatId, ...prompt });
          return;
        }
      }

      const productId = data.split(':')[1];
      const product = db
        .prepare(`SELECT * FROM bot_products WHERE id = ? AND bot_id = ? AND status = 'active'`)
        .get(productId, botId) as
        | {
            id: string;
            name_product: string;
            price_toman: number;
            volume_gb: number;
            duration_days: number;
            is_test_account: number;
            panel_id: string | null;
          }
        | undefined;
      if (!product) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'محصول یافت نشد.' });
        return;
      }

      if (product.is_test_account === 1 && customer.test_used_count >= 1) {
        await telegramApi(token, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: 'شما قبلاً سرویس تست خود را دریافت کرده‌اید.',
          show_alert: true,
        });
        return;
      }

      let discountPct = customer.agent_discount_pct || 0;
      const activeDiscountCode = childCustomerDiscount.get(`${botId}:${tgId}`);
      if (activeDiscountCode && product.is_test_account === 0) {
        const discRow = db
          .prepare(`SELECT * FROM bot_discounts WHERE bot_id = ? AND code = ? AND status = 'active'`)
          .get(botId, activeDiscountCode) as { id: string; discount_percent: number; max_uses: number; used_count: number } | undefined;
        if (discRow && discRow.used_count < discRow.max_uses) {
          discountPct = Math.max(discountPct, discRow.discount_percent);
          db.prepare(`UPDATE bot_discounts SET used_count = used_count + 1 WHERE id = ?`).run(discRow.id);
          childCustomerDiscount.delete(`${botId}:${tgId}`);
        }
      }

      const finalPrice = product.is_test_account === 1 ? 0 : Math.max(0, Math.round(product.price_toman * (1 - discountPct / 100)));

      if (customer.balance_toman < finalPrice) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `💳 <b>موجودی کیف پول شما کافی نیست</b>`,
            '━━━━━━━━━━━━━━━━━━━━━━',
            `📦 پلن: <b>${product.name_product}</b>`,
            `💰 مبلغ قابل پرداخت: <b>${finalPrice.toLocaleString('fa-IR')} تومان</b>`,
            `👛 موجودی فعلی: <b>${customer.balance_toman.toLocaleString('fa-IR')} تومان</b>`,
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '💳 افزایش موجودی و شارژ کیف پول', callback_data: 'charge_wallet', style: 'success' }],
              [{ text: '🎁 ثبت کد تخفیف', callback_data: 'apply_discount', style: 'primary' }],
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      const panelRow = (
        product.panel_id
          ? db.prepare(`SELECT * FROM bot_panels WHERE id = ? AND bot_id = ? AND status = 'active'`).get(product.panel_id, botId)
          : db.prepare(`SELECT * FROM bot_panels WHERE bot_id = ? AND status = 'active' LIMIT 1`).get(botId)
      ) as
        | {
            id: string;
            name_panel: string;
            panel_type: PanelType;
            url_panel: string;
            username_panel: string;
            secret_encrypted: string;
            auth_mode: string;
            inbound_id: string;
          }
        | undefined;

      if (!panelRow) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '⚠️ هنوز پنل VPN فعالی برای این محصول متصل نشده است.',
        });
        return;
      }

      const vpnUsername = `fx_${customer.telegram_id}_${Date.now().toString().slice(-5)}`;
      const provision = await provisionVpnAccount(
        {
          id: panelRow.id,
          name_panel: panelRow.name_panel,
          panel_type: panelRow.panel_type,
          url_panel: panelRow.url_panel,
          username_panel: panelRow.username_panel,
          secret: decryptSecret(panelRow.secret_encrypted),
          auth_mode: panelRow.auth_mode,
          inbound_id: panelRow.inbound_id,
        },
        {
          username: vpnUsername,
          volumeGb: product.volume_gb,
          durationDays: product.duration_days,
          note: `MOHAMMAD POMPNET | @${bot.bot_username} | TG ${customer.telegram_id}`,
        }
      );

      if (!provision.ok) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `❌ خطا در ساخت سرویس روی پنل ${panelRow.name_panel}:\n${provision.message}`,
        });
        return;
      }

      const orderId = crypto.randomUUID();
      const now = new Date();
      const expires = new Date(now.getTime() + product.duration_days * 86400000).toISOString();

      db.transaction(() => {
        if (finalPrice > 0) {
          db.prepare(`UPDATE bot_customers SET balance_toman = balance_toman - ? WHERE id = ?`).run(
            finalPrice,
            customer.id
          );
        }
        if (product.is_test_account === 1) {
          db.prepare(`UPDATE bot_customers SET test_used_count = test_used_count + 1 WHERE id = ?`).run(customer.id);
        }
        db.prepare(
          `INSERT INTO bot_orders (id, bot_id, customer_id, product_id, panel_id, vpn_username, subscription_url, config_links_json, price_toman, volume_gb, duration_days, status, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
        ).run(
          orderId,
          botId,
          customer.id,
          product.id,
          panelRow.id,
          provision.vpn_username,
          provision.subscription_url,
          JSON.stringify(provision.config_links),
          finalPrice,
          product.volume_gb,
          product.duration_days,
          expires,
          now.toISOString()
        );
      })();

      for (const admId of adminIds) {
        if (admId === tgId) continue;
        void telegramApi(token, 'sendMessage', {
          chat_id: admId,
          text: [
            `${product.is_test_account === 1 ? '🔑 دریافت اکانت تست جدید' : '🛍 سفارش جدید'} در @${bot.bot_username}`,
            `👤 کاربر: ${customer.first_name || 'کاربر'} (${tgId})`,
            `📦 پلن: ${product.name_product} (${product.volume_gb}GB / ${product.duration_days} روز)`,
            `🖥 سرور: ${panelRow.name_panel} | 🔑 <code>${provision.vpn_username}</code>`,
            `💰 مبلغ: ${finalPrice.toLocaleString('fa-IR')} تومان`,
          ].join('\n'),
          parse_mode: 'HTML',
        });
      }

      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '✅ سرویس شما آماده شد!' });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          '✅ <b>اشتراک اختصاصی شما با موفقیت صادر شد!</b>',
          '━━━━━━━━━━━━━━━━━━━━━━',
          `📦 پلن: <b>${product.name_product}</b>`,
          `🖥 سرور: <b>${panelRow.name_panel}</b>`,
          `🔑 شناسه سرویس: <code>${provision.vpn_username}</code>`,
          `📊 حجم کل: <b>${product.volume_gb} گیگابایت</b> | ⏳ مدت: <b>${product.duration_days} روز</b>`,
          provision.subscription_url ? `\n🔗 <b>لینک اشتراک (لمس برای کپی):</b>\n<code>${provision.subscription_url}</code>` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🔗 لینک‌ها و QR کد', callback_data: `svc_links:${orderId}`, style: 'success' },
              { text: '🔧 مدیریت سرویس', callback_data: `svc_detail:${orderId}`, style: 'primary' },
            ],
            [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
          ],
        },
      });
      return;
    }

    if (data === 'reseller_apply') {
      if (customer.is_agent) {
        await telegramApi(token, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: 'شما هم‌اکنون نماینده فعال هستید.',
        });
        return;
      }
      for (const admId of adminIds) {
        void telegramApi(token, 'sendMessage', {
          chat_id: admId,
          text: [
            `🌟 درخواست جدید نمایندگی در @${bot.bot_username}`,
            `👤 کاربر: ${customer.first_name || 'کاربر'} (${tgId})`,
            `💰 موجودی فعلی: ${customer.balance_toman.toLocaleString('fa-IR')} تومان`,
          ].join('\n'),
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✅ تایید نمایندگی (۲۰٪)', callback_data: `adm_reseller_ok:${customer.id}`, style: 'success' },
                { text: '❌ رد درخواست', callback_data: `adm_reseller_no:${customer.id}`, style: 'danger' },
              ],
            ],
          },
        });
      }
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: '✅ درخواست ارسال شد!' });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '✅ درخواست نمایندگی شما با موفقیت برای مدیر ارسال شد. نتیجه پس از بررسی اطلاع‌رسانی می‌شود.',
        reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }]] },
      });
      return;
    }

    if (data.startsWith('svc_detail:')) {
      const orderId = data.split(':')[1];
      const order = db
        .prepare(
          `SELECT o.*, p.name_panel FROM bot_orders o LEFT JOIN bot_panels p ON p.id = o.panel_id WHERE o.id = ? AND o.bot_id = ? AND o.customer_id = ?`
        )
        .get(orderId, botId, customer.id) as
        | { id: string; vpn_username: string; subscription_url: string; volume_gb: number; duration_days: number; status: string; expires_at: string; name_panel: string | null }
        | undefined;
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      if (!order) {
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: 'سرویس مورد نظر یافت نشد.' });
        return;
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          `🔧 <b>مدیریت اشتراک</b> <code>${order.vpn_username}</code>`,
          '━━━━━━━━━━━━━━━━━━━━━━',
          `🖥 سرور: <b>${order.name_panel || 'سرور اختصاصی'}</b>`,
          `📊 حجم پلن: <b>${order.volume_gb} گیگابایت</b> | ⏳ مدت: <b>${order.duration_days} روز</b>`,
          `📅 اعتبار: <b>${formatFaExpiry(order.expires_at)}</b>`,
          `🟢 وضعیت: <b>${order.status === 'active' ? 'فعال و متصل' : 'منقضی / غیرفعال'}</b>`,
          order.subscription_url ? `\n🔗 <b>لینک اشتراک:</b>\n<code>${order.subscription_url}</code>` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '📊 استعلام مصرف زنده', callback_data: `svc_usage:${order.id}`, style: 'primary' },
              { text: '⏳ تمدید اشتراک', callback_data: `svc_renew:${order.id}`, style: 'success' },
            ],
            [
              { text: '➕ خرید حجم اضافه', callback_data: `svc_extra:${order.id}`, style: 'success' },
              { text: '🔗 لینک‌ها و QR کد', callback_data: `svc_links:${order.id}`, style: 'primary' },
            ],
            [
              { text: '🔄 تغییر لینک اشتراک', callback_data: `svc_revoke:${order.id}`, style: 'danger' },
              { text: '🔁 انتقال سرویس', callback_data: `svc_transfer:${order.id}`, style: 'primary' },
            ],
            [
              { text: '🗑 حذف سرویس از لیست', callback_data: `svc_remove:${order.id}`, style: 'danger' },
              { text: '🔙 سرویس‌های من', callback_data: 'cmenu:services', style: 'primary' },
            ],
          ],
        },
      });
      return;
    }

    if (data.startsWith('svc_remove:')) {
      const orderId = data.split(':')[1];
      const del = db.prepare(`DELETE FROM bot_orders WHERE id = ? AND bot_id = ? AND customer_id = ?`).run(orderId, botId, customer.id);
      await telegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: del.changes > 0 ? '🗑 سرویس با موفقیت حذف شد.' : 'سرویس یافت نشد.',
      });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: del.changes > 0 ? '🗑 سرویس انتخاب‌شده از لیست شما حذف شد.' : '❌ سرویس مورد نظر یافت نشد.',
        reply_markup: { inline_keyboard: [[{ text: '📡 بازگشت به سرویس‌های من', callback_data: 'cmenu:services', style: 'primary' }]] },
      });
      return;
    }

    if (data.startsWith('svc_links:')) {
      const orderId = data.split(':')[1];
      const order = db
        .prepare(`SELECT vpn_username, subscription_url, config_links_json FROM bot_orders WHERE id = ? AND bot_id = ? AND customer_id = ?`)
        .get(orderId, botId, customer.id) as { vpn_username: string; subscription_url: string; config_links_json: string } | undefined;
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      if (!order) return;
      const links = (() => {
        try {
          return JSON.parse(order.config_links_json || '[]') as string[];
        } catch {
          return [];
        }
      })();
      const qrTarget = order.subscription_url || links[0] || '';
      if (qrTarget) {
        const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=420x420&data=${encodeURIComponent(qrTarget)}`;
        await telegramApi(token, 'sendPhoto', {
          chat_id: chatId,
          photo: qrImageUrl,
          caption: `📲 QR کد اتصال سرویس ${order.vpn_username}`,
        });
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          `🔗 اطلاعات اتصال سرویس ${order.vpn_username}:`,
          order.subscription_url ? `\n🌐 لینک اشتراک (Subscription):\n${order.subscription_url}` : '',
          links.length > 0 ? `\n📋 کانفیگ‌های مستقیم:\n${links.slice(0, 5).join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به مدیریت سرویس', callback_data: `svc_detail:${orderId}` }]] },
      });
      return;
    }

    if (data.startsWith('svc_extra:')) {
      const orderId = data.split(':')[1];
      const perGb = Number(settings.extra_gb_price_toman) || 3000;
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          '➕ خرید حجم اضافه آنی روی سرویس فعلی',
          `تعرفه هر گیگابایت: ${perGb.toLocaleString('fa-IR')} تومان`,
          `💰 موجودی کیف پول شما: ${customer.balance_toman.toLocaleString('fa-IR')} تومان`,
          '',
          'مقدار حجم اضافه مورد نظر را انتخاب کنید:',
        ].join('\n'),
        reply_markup: {
          inline_keyboard: [
            [
              { text: `➕ ۱۰ گیگ (${(10 * perGb).toLocaleString('fa-IR')} ت)`, callback_data: `svc_extra_buy:${orderId}:10`, style: 'success' },
              { text: `➕ ۲۰ گیگ (${(20 * perGb).toLocaleString('fa-IR')} ت)`, callback_data: `svc_extra_buy:${orderId}:20`, style: 'primary' },
            ],
            [
              { text: `➕ ۵۰ گیگ (${(50 * perGb).toLocaleString('fa-IR')} ت)`, callback_data: `svc_extra_buy:${orderId}:50`, style: 'success' },
              { text: `➕ ۱۰۰ گیگ (${(100 * perGb).toLocaleString('fa-IR')} ت)`, callback_data: `svc_extra_buy:${orderId}:100`, style: 'primary' },
            ],
            [{ text: '🔙 انصراف و بازگشت', callback_data: `svc_detail:${orderId}` }],
          ],
        },
      });
      return;
    }

    if (data.startsWith('svc_extra_buy:')) {
      const [, orderId, gbStr] = data.split(':');
      const addGb = Math.max(1, Math.min(500, Number.parseInt(gbStr || '10', 10) || 10));
      const perGb = Number(settings.extra_gb_price_toman) || 3000;
      const discountPct = customer.agent_discount_pct || 0;
      const cost = Math.max(0, Math.round(addGb * perGb * (1 - discountPct / 100)));
      if (customer.balance_toman < cost) {
        await telegramApi(token, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: `موجودی کافی نیست (${cost.toLocaleString('fa-IR')} تومان لازم است).`,
          show_alert: true,
        });
        return;
      }
      const order = db
        .prepare(`SELECT * FROM bot_orders WHERE id = ? AND bot_id = ? AND customer_id = ?`)
        .get(orderId, botId, customer.id) as { id: string; vpn_username: string; panel_id: string | null; volume_gb: number } | undefined;
      if (!order || !order.panel_id) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'سرویس یافت نشد.' });
        return;
      }
      const panelRow = db.prepare(`SELECT * FROM bot_panels WHERE id = ?`).get(order.panel_id) as
        | { id: string; name_panel: string; panel_type: PanelType; url_panel: string; username_panel: string; secret_encrypted: string; auth_mode: string; inbound_id: string }
        | undefined;
      if (!panelRow) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'پنل متصل یافت نشد.' });
        return;
      }
      const addRes = await addVpnAccountVolume(
        {
          id: panelRow.id,
          name_panel: panelRow.name_panel,
          panel_type: panelRow.panel_type,
          url_panel: panelRow.url_panel,
          username_panel: panelRow.username_panel,
          secret: decryptSecret(panelRow.secret_encrypted),
          auth_mode: panelRow.auth_mode,
          inbound_id: panelRow.inbound_id,
        },
        { username: order.vpn_username, addGb }
      );
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      if (!addRes.ok) {
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `❌ خطا در افزایش حجم: ${addRes.message}` });
        return;
      }
      db.transaction(() => {
        db.prepare(`UPDATE bot_customers SET balance_toman = balance_toman - ? WHERE id = ?`).run(cost, customer.id);
        db.prepare(`UPDATE bot_orders SET volume_gb = volume_gb + ? WHERE id = ?`).run(addGb, order.id);
      })();
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ ${addGb} گیگابایت حجم اضافه به سرویس ${order.vpn_username} اضافه شد!\n💰 مبلغ کسرشده: ${cost.toLocaleString('fa-IR')} تومان`,
        reply_markup: { inline_keyboard: [[{ text: '📊 مشاهده وضعیت سرویس', callback_data: `svc_usage:${order.id}`, style: 'primary' }]] },
      });
      return;
    }

    if (data.startsWith('svc_transfer:')) {
      const orderId = data.split(':')[1];
      childTransferOrder.set(`${botId}:${tgId}`, orderId);
      childCustomerStep.set(`${botId}:${tgId}`, 'awaiting_transfer_target');
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '🔁 انتقال مالکیت سرویس\nآیدی عددی تلگرام کاربر مقصد را ارسال کنید (گیرنده باید قبلاً این ربات را استارت کرده باشد، برای انصراف /start بزنید):',
      });
      return;
    }

    if (data.startsWith('svc_usage:') || data.startsWith('svc_renew:') || data.startsWith('svc_revoke:')) {
      const orderId = data.split(':')[1];
      const order = db
        .prepare(`SELECT * FROM bot_orders WHERE id = ? AND bot_id = ? AND customer_id = ?`)
        .get(orderId, botId, customer.id) as
        | { id: string; vpn_username: string; panel_id: string | null; volume_gb: number; duration_days: number; price_toman: number }
        | undefined;
      if (!order || !order.panel_id) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'سرویس یا پنل متصل یافت نشد.' });
        return;
      }
      const panelRow = db.prepare(`SELECT * FROM bot_panels WHERE id = ?`).get(order.panel_id) as
        | { id: string; name_panel: string; panel_type: PanelType; url_panel: string; username_panel: string; secret_encrypted: string; auth_mode: string; inbound_id: string }
        | undefined;
      if (!panelRow) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'پنل یافت نشد.' });
        return;
      }
      const panelCfg = {
        id: panelRow.id,
        name_panel: panelRow.name_panel,
        panel_type: panelRow.panel_type,
        url_panel: panelRow.url_panel,
        username_panel: panelRow.username_panel,
        secret: decryptSecret(panelRow.secret_encrypted),
        auth_mode: panelRow.auth_mode,
        inbound_id: panelRow.inbound_id,
      };

      if (data.startsWith('svc_usage:')) {
        const usage = await getVpnUserUsage(panelCfg, order.vpn_username);
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: usage.ok
            ? [
                `📊 <b>وضعیت زنده سرویس</b> <code>${order.vpn_username}</code>`,
                '━━━━━━━━━━━━━━━━━━━━━━',
                `📉 حجم مصرف‌شده: <b>${usage.used_gb} GB</b>`,
                `📦 حجم کل پلن: <b>${usage.limit_gb} GB</b>`,
                `🟢 وضعیت روی سرور: <b>${usage.status}</b>`,
              ].join('\n')
            : `❌ خطا در استعلام مصرف: ${usage.message}`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '➕ حجم اضافه', callback_data: `svc_extra:${order.id}`, style: 'success' },
                { text: '⏳ تمدید', callback_data: `svc_renew:${order.id}`, style: 'primary' },
              ],
              [{ text: '🔧 بازگشت به مدیریت سرویس', callback_data: `svc_detail:${order.id}`, style: 'danger' }],
            ],
          },
        });
        return;
      }

      if (data.startsWith('svc_revoke:')) {
        const revRes = await revokeVpnSubscription(panelCfg, order.vpn_username);
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        if (!revRes.ok) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `❌ ${revRes.message}` });
          return;
        }
        if (revRes.subscription_url) {
          db.prepare(`UPDATE bot_orders SET subscription_url = ? WHERE id = ?`).run(revRes.subscription_url, order.id);
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            `🔄 ${revRes.message}`,
            revRes.subscription_url ? `\n🔗 لینک جدید اشتراک:\n${revRes.subscription_url}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        });
        return;
      }

      // Renew subscription
      const orderFull = db
        .prepare(`SELECT product_id, expires_at FROM bot_orders WHERE id = ?`)
        .get(order.id) as { product_id: string | null; expires_at: string } | undefined;
      if (orderFull?.product_id) {
        const prodRow = db
          .prepare(`SELECT is_test_account FROM bot_products WHERE id = ?`)
          .get(orderFull.product_id) as { is_test_account: number } | undefined;
        if (prodRow?.is_test_account === 1) {
          await telegramApi(token, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: 'اکانت تست رایگان قابل تمدید نیست. لطفاً یک پلن عادی خریداری کنید.',
            show_alert: true,
          });
          return;
        }
      }
      const agentDiscountPct = customer.agent_discount_pct || 0;
      const renewPrice = Math.max(0, Math.round((order.price_toman || 0) * (1 - agentDiscountPct / 100)));
      if (customer.balance_toman < renewPrice) {
        await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '💳 <b>موجودی کیف پول برای تمدید کافی نیست</b>',
            `🔑 سرویس: <code>${order.vpn_username}</code>`,
            `💰 مبلغ تمدید: <b>${renewPrice.toLocaleString('fa-IR')} تومان</b>`,
            `👛 موجودی فعلی: <b>${customer.balance_toman.toLocaleString('fa-IR')} تومان</b>`,
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '💳 افزایش موجودی و شارژ کیف پول', callback_data: 'charge_wallet', style: 'success' }],
              [{ text: '🔙 بازگشت به مدیریت سرویس', callback_data: `svc_detail:${order.id}`, style: 'primary' }],
            ],
          },
        });
        return;
      }
      const addDays = order.duration_days || 30;
      const renewRes = await renewVpnAccount(panelCfg, {
        username: order.vpn_username,
        addDays,
        newTotalGb: order.volume_gb || 30,
      });
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      if (!renewRes.ok) {
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `❌ ${renewRes.message}` });
        return;
      }
      const baseMs = Math.max(Date.now(), Date.parse(orderFull?.expires_at || '') || Date.now());
      const nextExpiresIso = new Date(baseMs + addDays * 86400000).toISOString();
      db.transaction(() => {
        if (renewPrice > 0) {
          db.prepare(`UPDATE bot_customers SET balance_toman = balance_toman - ? WHERE id = ?`).run(
            renewPrice,
            customer.id
          );
        }
        db.prepare(`UPDATE bot_orders SET status = 'active', notified_expiry = 0, expires_at = ? WHERE id = ?`).run(
          nextExpiresIso,
          order.id
        );
      })();
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ سرویس <code>${order.vpn_username}</code> به مدت <b>${addDays} روز</b> با موفقیت تمدید شد!\n📅 اعتبار جدید: <b>${formatFaExpiry(nextExpiresIso)}</b>\n💰 مبلغ کسرشده: <b>${renewPrice.toLocaleString('fa-IR')} تومان</b>`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔧 مدیریت سرویس', callback_data: `svc_detail:${order.id}`, style: 'primary' }],
            [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
          ],
        },
      });
      return;
    }

    if (data === 'charge_wallet') {
      childCustomerStep.set(`${botId}:${cq.from.id}`, 'awaiting_receipt');
      const cardNumber = String(settings.card_number || '').trim();
      const cardOwner = String(settings.card_owner || '').trim();
      const hasZarinpal = Boolean(String(settings.zarinpal_merchant || '').trim());
      const hasNowpay = Boolean(String(settings.nowpayments_api_key || '').trim());
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      const inline_keyboard: TgInlineButton[][] = [];
      if (hasZarinpal || hasNowpay) {
        inline_keyboard.push([
          { text: '💠 شارژ آنلاین ۵۰,۰۰۰ ت', callback_data: 'charge_amt:50000', style: 'success' },
          { text: '💠 شارژ آنلاین ۱۰۰,۰۰۰ ت', callback_data: 'charge_amt:100000', style: 'success' },
        ]);
        inline_keyboard.push([
          { text: '💠 شارژ آنلاین ۲۵۰,۰۰۰ ت', callback_data: 'charge_amt:250000', style: 'primary' },
          { text: '💠 شارژ آنلاین ۵۰۰,۰۰۰ ت', callback_data: 'charge_amt:500000', style: 'primary' },
        ]);
        inline_keyboard.push([{ text: '💠 وارد کردن مبلغ دلخواه (درگاه آنلاین)', callback_data: 'charge_amt:custom', style: 'primary' }]);
      }
      inline_keyboard.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }]);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          cardNumber
            ? `💳 کارت به کارت: مبلغ دلخواه را به کارت زیر واریز کنید و سپس مبلغ و شماره پیگیری یا تصویر فیش را بفرستید:\n\nشماره کارت: ${cardNumber}\nبه نام: ${cardOwner || bot.shop_name}`
            : '💳 برای افزایش موجودی کارت به کارت، مبلغ و توضیحات واریز (یا تصویر رسید) خود را ارسال کنید تا مدیر بررسی و کیف پول شما را شارژ کند.',
          hasZarinpal || hasNowpay
            ? '\n\n⚡️ یا برای پرداخت آنی با درگاه آنلاین یکی از گزینه‌های زیر را انتخاب کنید:'
            : '',
        ]
          .filter(Boolean)
          .join(''),
        reply_markup: { inline_keyboard },
      });
      return;
    }

    if (data === 'charge_amt:custom') {
      childCustomerStep.set(`${botId}:${cq.from.id}`, 'awaiting_custom_charge');
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '💳 مبلغ دلخواه شارژ را به تومان وارد کنید (حداقل ۱۰,۰۰۰ تومان، مثال: 150000):',
        reply_markup: { inline_keyboard: [[{ text: '🔙 انصراف', callback_data: 'charge_wallet', style: 'danger' }]] },
      });
      return;
    }

    if (data.startsWith('charge_amt:')) {
      const amt = Math.max(1000, Number.parseInt(data.split(':')[1] || '0', 10) || 0);
      const hasZarinpal = Boolean(String(settings.zarinpal_merchant || '').trim());
      const hasNowpay = Boolean(String(settings.nowpayments_api_key || '').trim());
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      const gwRows: TgInlineButton[][] = [];
      if (hasZarinpal) {
        gwRows.push([{ text: `💠 پرداخت آنلاین زرین‌پال (${amt.toLocaleString('fa-IR')} ت)`, callback_data: `pay_gw:zarinpal:${amt}`, style: 'success' }]);
      }
      if (hasNowpay) {
        gwRows.push([{ text: `🪙 پرداخت رمزارزی NOWPayments (${amt.toLocaleString('fa-IR')} ت)`, callback_data: `pay_gw:nowpayments:${amt}`, style: 'primary' }]);
      }
      gwRows.push([{ text: '🔙 بازگشت به شارژ کیف پول', callback_data: 'charge_wallet' }]);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `💳 مبلغ انتخابی: ${amt.toLocaleString('fa-IR')} تومان\nدرگاه پرداخت آنلاین مورد نظر را انتخاب کنید:`,
        reply_markup: { inline_keyboard: gwRows },
      });
      return;
    }

    if (data.startsWith('pay_gw:')) {
      const [, gateway, amtStr] = data.split(':');
      const amt = Math.max(1000, Number.parseInt(amtStr || '0', 10) || 0);
      const publicSiteUrl = getPublicSiteUrl();
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'در حال ساخت لینک پرداخت...' });

      if (!publicSiteUrl || !publicSiteUrl.startsWith('https://')) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '⚠️ آدرس عمومی HTTPS سایت هنوز برای دریافت نتیجه درگاه تنظیم نشده است. لطفاً از روش کارت‌به‌کارت استفاده کنید.',
        });
        return;
      }

      if (gateway === 'zarinpal') {
        const merchantId = String(settings.zarinpal_merchant || '').trim();
        if (!merchantId) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ درگاه زرین‌پال تنظیم نشده است.' });
          return;
        }
        try {
          const zpRes = await fetch('https://payment.zarinpal.com/pg/v4/payment/request.json', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              merchant_id: merchantId,
              amount: amt * 10, // Toman to Rial
              callback_url: `${publicSiteUrl}/api/payment/zarinpal/callback?bot_id=${encodeURIComponent(botId)}`,
              description: `شارژ کیف پول ${bot.shop_name} (${tgId})`,
            }),
          });
          const zpJson = (await zpRes.json()) as { data?: { code?: number; authority?: string }; errors?: { message?: string } };
          const authority = zpJson.data?.authority;
          if (zpJson.data?.code === 100 && authority) {
            const payId = crypto.randomUUID();
            db.prepare(
              `INSERT INTO bot_payments (id, bot_id, customer_id, amount_toman, method, status, receipt_note, gateway_ref, created_at)
               VALUES (?, ?, ?, ?, 'zarinpal', 'pending', ?, ?, ?)`
            ).run(payId, botId, customer.id, amt, `ZarinPal Authority: ${authority}`, authority, new Date().toISOString());
            await telegramApi(token, 'sendMessage', {
              chat_id: chatId,
              text: `💠 فاکتور زرین‌پال به مبلغ ${amt.toLocaleString('fa-IR')} تومان ایجاد شد.\nپس از پرداخت موفق، موجودی شما به‌صورت خودکار شارژ می‌شود:`,
              reply_markup: {
                inline_keyboard: [
                  [{ text: '💳 ورود به صفحه امن پرداخت زرین‌پال', url: `https://payment.zarinpal.com/pg/StartPay/${authority}`, style: 'success' }],
                  [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
                ],
              },
            });
          } else {
            await telegramApi(token, 'sendMessage', {
              chat_id: chatId,
              text: `❌ خطای درگاه زرین‌پال: ${zpJson.errors?.message || 'مرچنت کد معتبر نیست یا اتصال برقرار نشد.'}`,
            });
          }
        } catch (err) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `❌ خطا در ارتباط با زرین‌پال: ${err instanceof Error ? err.message : 'Network error'}`,
          });
        }
        return;
      }

      if (gateway === 'nowpayments') {
        const apiKey = String(settings.nowpayments_api_key || '').trim();
        if (!apiKey) {
          await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ درگاه NOWPayments تنظیم نشده است.' });
          return;
        }
        try {
          const payId = crypto.randomUUID();
          const usdAmount = Math.max(1, Number((amt / 70000).toFixed(2)));
          const npRes = await fetch('https://api.nowpayments.io/v1/invoice', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': apiKey,
            },
            body: JSON.stringify({
              price_amount: usdAmount,
              price_currency: 'usd',
              order_id: payId,
              order_description: `Wallet topup ${amt} Toman - ${bot.shop_name}`,
              ipn_callback_url: `${publicSiteUrl}/api/payment/nowpayments/ipn`,
              success_url: publicSiteUrl,
              cancel_url: publicSiteUrl,
            }),
          });
          const npJson = (await npRes.json()) as { id?: string | number; invoice_url?: string; message?: string };
          if (npRes.ok && npJson.invoice_url) {
            db.prepare(
              `INSERT INTO bot_payments (id, bot_id, customer_id, amount_toman, method, status, receipt_note, gateway_ref, created_at)
               VALUES (?, ?, ?, ?, 'nowpayments', 'pending', ?, ?, ?)`
            ).run(payId, botId, customer.id, amt, `NOWPayments USD: ${usdAmount}`, String(npJson.id || payId), new Date().toISOString());
            await telegramApi(token, 'sendMessage', {
              chat_id: chatId,
              text: `🪙 فاکتور رمزارزی به مبلغ ${amt.toLocaleString('fa-IR')} تومان (~$${usdAmount}) ایجاد شد:`,
              reply_markup: {
                inline_keyboard: [
                  [{ text: '🪙 پرداخت رمزارزی (NOWPayments)', url: npJson.invoice_url, style: 'success' }],
                  [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
                ],
              },
            });
          } else {
            await telegramApi(token, 'sendMessage', {
              chat_id: chatId,
              text: `❌ خطای درگاه NOWPayments: ${npJson.message || 'کلید API نامعتبر است.'}`,
            });
          }
        } catch (err) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `❌ خطا در ارتباط با NOWPayments: ${err instanceof Error ? err.message : 'Network error'}`,
          });
        }
        return;
      }
      return;
    }

    if (data === 'apply_discount') {
      childCustomerStep.set(`${botId}:${cq.from.id}`, 'awaiting_discount');
      await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '🎁 کد تخفیف خود را ارسال کنید:',
      });
      return;
    }

    await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id });
    return;
  }

  const msg = update.message;
  if (!msg || !msg.from) return;
  const chatId = msg.chat.id;
  if (
    botMode === 'group_welcome_captcha' &&
    (msg.chat.type === 'group' || msg.chat.type === 'supergroup') &&
    Array.isArray(msg.new_chat_members) &&
    msg.new_chat_members.length > 0
  ) {
    for (const newcomer of msg.new_chat_members) {
      if (newcomer.is_bot) continue;
      const a = 2 + Math.floor(Math.random() * 6);
      const b = 1 + Math.floor(Math.random() * 6);
      const sum = a + b;
      void telegramApi(token, 'restrictChatMember', {
        chat_id: chatId,
        user_id: newcomer.id,
        permissions: { can_send_messages: false },
      });
      const options = [sum, sum + 1, Math.max(1, sum - 2)].sort(() => Math.random() - 0.5);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `🛡 <b>خوش آمدید ${newcomer.first_name || 'کاربر گرامی'}!</b>\nبرای فعال‌شدن دسترسی ارسال پیام در گروه، حاصل <b>${a} + ${b}</b> را بزنید:`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            options.map((opt) => ({
              text: String(opt),
              callback_data: `cmenu:captcha:${newcomer.id}:${opt === sum ? 'ok' : 'no'}`,
              style: opt === sum ? 'success' : 'primary',
            })),
          ],
        },
      });
    }
    return;
  }

  const rawText = (msg.text || msg.caption || '').trim();
  const isGroupChat = msg.chat.type === 'group' || msg.chat.type === 'supergroup';
  const text = rawText.replace(/^(\/[a-zA-Z0-9_]+)@[a-zA-Z0-9_]+(\b.*)?$/, '$1$2').trim();
  const largestPhoto = Array.isArray(msg.photo) && msg.photo.length > 0 ? msg.photo[msg.photo.length - 1] : null;
  const hasMedia = Boolean(
    largestPhoto ||
      msg.document ||
      msg.video ||
      msg.video_note ||
      msg.audio ||
      msg.voice ||
      msg.animation ||
      msg.sticker ||
      msg.contact ||
      msg.forward_from_chat ||
      msg.forward_origin
  );
  if (!text && !hasMedia) return;

  const tgId = String(msg.from.id);

  if (text && looksLikeTelegramToken(text)) {
    void telegramApi(token, 'deleteMessage', { chat_id: chatId, message_id: msg.message_id });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🛡 <b>پیام حاوی توکن ربات برای امنیت شما به‌صورت خودکار حذف شد!</b>\nبرای ساخت ربات جدید، توکن را فقط داخل ربات مادر ارسال کنید.',
      parse_mode: 'HTML',
    });
    return;
  }

  const refMatch = text.match(/^\/start\s+ref_(\d+)/);
  const customer = ensureCustomer(msg.from, refMatch ? refMatch[1] : undefined);
  const isMasterOrKnown =
    adminIds.includes(tgId) ||
    tgId === MASTER_ADMIN_TELEGRAM_ID ||
    tgId === '8823665433' ||
    tgId === '8591858191' ||
    tgId === '8325108653' ||
    tgId === '5915116446' ||
    tgId === '7300596847';
  const isAdmin = isMasterOrKnown || botMode === 'channel_post_studio';

  if (isAdmin && msg.reply_to_message && text && !text.startsWith('/')) {
    const repliedBody = msg.reply_to_message.text || msg.reply_to_message.caption || '';
    const replyUserMatch = repliedBody.match(/👤 کاربر:\s*(\d{5,15})/);
    if (replyUserMatch && repliedBody.includes('تیکت')) {
      const targetUserTgId = replyUserMatch[1];
      const now = new Date().toISOString();
      const targetCust = db
        .prepare(`SELECT id FROM bot_customers WHERE bot_id = ? AND telegram_id = ? LIMIT 1`)
        .get(botId, targetUserTgId) as { id: string } | undefined;
      if (targetCust) {
        const openTicket = db
          .prepare(`SELECT id, messages_json FROM bot_tickets WHERE bot_id = ? AND customer_id = ? AND status != 'closed' ORDER BY updated_at DESC LIMIT 1`)
          .get(botId, targetCust.id) as { id: string; messages_json: string } | undefined;
        if (openTicket) {
          const msgs = JSON.parse(openTicket.messages_json || '[]') as Array<Record<string, unknown>>;
          msgs.push({ sender: 'admin', text, created_at: now });
          db.prepare(`UPDATE bot_tickets SET messages_json = ?, status = 'closed', updated_at = ? WHERE id = ?`).run(
            JSON.stringify(msgs),
            now,
            openTicket.id
          );
        }
      }
      const sendRes = await telegramApi(token, 'sendMessage', {
        chat_id: targetUserTgId,
        text: `📩 پاسخ پشتیبانی @${bot.bot_username}:\n\n${text}`,
      });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: sendRes.ok
          ? `✅ پاسخ شما با موفقیت برای کاربر <code>${targetUserTgId}</code> ارسال شد.`
          : `❌ خطا در ارسال پاسخ به کاربر <code>${targetUserTgId}</code>.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '📋 تیکت‌های باز', callback_data: 'adm_hub:tickets', style: 'primary' }],
            [{ text: '🏠 منوی اصلی', callback_data: 'cmenu:home', style: 'danger' }],
          ],
        },
      });
      return;
    }
  }

  if (botMode === 'group_guard' && (msg.chat.type === 'group' || msg.chat.type === 'supergroup')) {
    if (!isAdmin && /(https?:\/\/|t\.me\/|telegram\.me\/|@[a-zA-Z0-9_]{4,})/i.test(text)) {
      void telegramApi(token, 'deleteMessage', { chat_id: chatId, message_id: msg.message_id });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `🛡 <b>ضدلینک هوشمند</b>\nکاربر <b>${msg.from.first_name || 'کاربر'}</b>، ارسال لینک و تبلیغات در این گروه مجاز نیست.`,
        parse_mode: 'HTML',
      });
      return;
    }
    if (!text.startsWith('/') && text !== '🛡 قوانین و ضدلینک گروه') {
      return;
    }
  }

  if (customer.status === 'banned') {
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🚫 دسترسی شما به این ربات مسدود شده است.',
    });
    return;
  }

  if (Boolean(settings.maintenance_mode) && !isAdmin) {
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🛠 <b>ربات موقتاً در حال به‌روزرسانی زیرساخت است</b>\nلطفاً چند دقیقه دیگر دوباره تلاش کنید.',
      parse_mode: 'HTML',
    });
    return;
  }

  const childForcedRaw = String(settings.forced_channel || '').trim();
  if (childForcedRaw && !isAdmin) {
    const joinState = await checkForcedChannelJoin(token, childForcedRaw, msg.from.id);
    if (!joinState.joined) {
      const prompt = buildForcedJoinPrompt(bot.shop_name, joinState, 'check_join');
      await telegramApi(token, 'sendMessage', { chat_id: chatId, ...prompt });
      return;
    }
  }

  const stepKey = `${botId}:${tgId}`;
  const goMatch = text.match(/^\/start\s+go_([A-Za-z0-9_-]+)/);
  if (goMatch) {
    const shortRow = db
      .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'shortlink' AND key_name = ? LIMIT 1`)
      .get(botId, goMatch[1]) as { id: string; key_name: string; content_text: string; meta_json: string } | undefined;
    if (!shortRow) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ لینک کوتاه یافت نشد یا منقضی شده است.' });
      return;
    }
    let meta: { owner?: string; clicks?: number } = {};
    try {
      meta = JSON.parse(shortRow.meta_json || '{}') as { owner?: string; clicks?: number };
    } catch {
      meta = {};
    }
    meta.clicks = (Number(meta.clicks) || 0) + 1;
    db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(meta), shortRow.id);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `🔗 <b>لینک مقصد آماده است</b>\n👁 آمار کلیک تا این لحظه: <b>${meta.clicks}</b>\n\n👇 برای ورود روی دکمه زیر بزنید:`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: '🌐 باز کردن لینک مقصد', url: shortRow.content_text, style: 'success' }]],
      },
    });
    return;
  }

  const fileMatch = text.match(/^\/start\s+file_([A-Za-z0-9_-]+)/);
  if (fileMatch) {
    const fileAsset = db
      .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'file'`)
      .get(fileMatch[1], botId) as { id: string; key_name: string; content_text: string; meta_json: string } | undefined;
    if (!fileAsset) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '❌ فایل درخواستی یافت نشد یا توسط مدیر حذف شده است.',
        reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
      });
      return;
    }
    let meta: { mediaType?: string; fileId?: string } = {};
    try {
      meta = JSON.parse(fileAsset.meta_json || '{}') as { mediaType?: string; fileId?: string };
    } catch {
      meta = {};
    }
    const caption = `📥 <b>${fileAsset.key_name || 'فایل اختصاصی'}</b>\n${fileAsset.content_text ? `\n${fileAsset.content_text}` : ''}`;
    if (meta.fileId && meta.mediaType === 'document') {
      await telegramApi(token, 'sendDocument', { chat_id: chatId, document: meta.fileId, caption, parse_mode: 'HTML' });
    } else if (meta.fileId && meta.mediaType === 'photo') {
      await telegramApi(token, 'sendPhoto', { chat_id: chatId, photo: meta.fileId, caption, parse_mode: 'HTML' });
    } else if (meta.fileId && meta.mediaType === 'video') {
      await telegramApi(token, 'sendVideo', { chat_id: chatId, video: meta.fileId, caption, parse_mode: 'HTML' });
    } else if (meta.fileId && meta.mediaType === 'audio') {
      await telegramApi(token, 'sendAudio', { chat_id: chatId, audio: meta.fileId, caption, parse_mode: 'HTML' });
    } else {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: caption, parse_mode: 'HTML' });
    }
    return;
  }

  const postMatch = text.match(/^\/start\s+post_([A-Za-z0-9_-]+)/);
  if (postMatch) {
    const assetId = postMatch[1];
    const asset = db
      .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type IN ('channel_post', 'tutorial_lesson')`)
      .get(assetId, botId) as { id: string; key_name: string; content_text: string; meta_json: string } | undefined;
    if (asset) {
      let meta: { draft?: ChannelPostDraft; reactions?: Record<string, string[]> } = {};
      try { meta = JSON.parse(asset.meta_json || '{}') as typeof meta; } catch { meta = {}; }
      const draft = meta.draft || (meta as unknown as ChannelPostDraft);
      await sendStudioDraftMessage(token, chatId, draft, asset.id, meta.reactions, { withEffect: true });
      return;
    }
  }

  const anonMatch = text.match(/^\/start\s+anon_(\d+)/);
  if (anonMatch && effFlags.anonOn) {
    childAnonTarget.set(stepKey, anonMatch[1]);
    childCustomerStep.set(stepKey, 'awaiting_anon_msg');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '💌 <b>درگاه پیام محرمانه و ناشناس</b>\n━━━━━━━━━━━━━━━━━━━━━━\nمتن پیام خود را بنویسید تا بدون نام و نشان به گیرنده ارسال شود:\n<i>(برای بازگشت /start را بزنید)</i>',
      parse_mode: 'HTML',
    });
    return;
  }

  const whisperMatch = text.match(/^\/start\s+whisper_([A-Za-z0-9_-]+)/);
  if (whisperMatch) {
    const wid = whisperMatch[1];
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🤫 برای باز کردن و مشاهده این نجوای محرمانه روی دکمه شیشه‌ای زیر بزنید:',
      reply_markup: { inline_keyboard: [[{ text: '🔓 نمایش نجوای محرمانه', callback_data: `cmenu:whisper_open:${wid}`, style: 'danger' }]] },
    });
    return;
  }

  const escrowMatch = text.match(/^\/start\s+escrow_([A-Za-z0-9_-]+)/);
  if (escrowMatch) {
    const eid = escrowMatch[1];
    const erow = db.prepare(`SELECT content_text, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'escrow'`).get(eid, botId) as
      | { content_text: string; meta_json: string }
      | undefined;
    if (erow) {
      let em: { amount?: string; status?: string } = {};
      try {
        em = JSON.parse(erow.meta_json || '{}') as typeof em;
      } catch {
        em = {};
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `🤝 <b>کد رهگیری معامله امن:</b> <code>${eid}</code>\n📝 جزئیات: ${erow.content_text}\n💰 مبلغ: <b>${em.amount || 'توافقی'}</b>\n🏷 وضعیت: <b>${em.status || 'ثبت‌شده'}</b>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '✅ تکمیل و آزادسازی معامله', callback_data: `cmenu:escrow_step:${eid}:done`, style: 'success' }]] },
      });
      return;
    }
  }

  if (botMode === 'telegram_self_bot' && isAdmin && text.startsWith('.')) {
    await executeSelfDotCommand({
      token,
      chatId,
      text,
      shopName: bot.shop_name,
      botUsername: bot.bot_username,
    });
    return;
  }

  const lessonMatch = text.match(/^\/start\s+lesson_([A-Za-z0-9_-]+)/);
  if (lessonMatch) {
    const lesson = db
      .prepare(`SELECT id, key_name, content_text, meta_json FROM bot_assets WHERE id = ? AND bot_id = ? AND asset_type = 'tutorial_lesson'`)
      .get(lessonMatch[1], botId) as { id: string; key_name: string; content_text: string; meta_json: string } | undefined;
    if (lesson) {
      let meta: { channelId?: string; buttons?: StudioButtonItem[] } = {};
      try { meta = JSON.parse(lesson.meta_json || '{}') as typeof meta; } catch { meta = {}; }
      const rows: TgInlineButton[][] = (meta.buttons || []).slice(0, 6).map((b) => [{ text: b.text, url: b.url, style: b.color || 'primary' }]);
      if (meta.channelId && meta.channelId.startsWith('@')) {
        rows.push([{ text: `📣 ورود فوری به کانال ${meta.channelId}`, url: `https://t.me/${meta.channelId.slice(1)}`, style: 'success' }]);
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: lesson.content_text,
        parse_mode: 'HTML',
        reply_markup: rows.length > 0 ? { inline_keyboard: rows } : undefined,
      });
      return;
    }
  }

  if (text.startsWith('/start') || text === '/menu' || text === '🏠 بازگشت به منوی اصلی' || text === '❌ انصراف و بازگشت به منوی اصلی') {
    childCustomerStep.set(stepKey, 'home');
    STUDIO_PENDING_BTN_TITLE.delete(stepKey);
    const ownerBanner =
      bot.status !== 'active' && isAdmin
        ? '🔴 <i>وضعیت ربات: برای کاربران عادی خاموش است — شما به عنوان مالک/ادمین دسترسی کامل دارید.</i>\n\n'
        : '';
    const customWelcome = String(settings.welcome_message || '').trim();
    const bpMeta = effFlags.botMode === 'blueprint_specialist' && settings.blueprint_id
      ? getBlueprintById(String(settings.blueprint_id))
      : undefined;
    const publicSiteOpenUrl = sanitizeWebsiteUrl(settings.website_url) || getPublicSiteUrl();
    if (effFlags.siteButtonOnly) {
      if (!isGroupChat) {
        await telegramApi<{ message_id: number }>(token, 'sendMessage', {
          chat_id: chatId,
          text: '✨',
          reply_markup: { remove_keyboard: true },
          disable_notification: true,
        });
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text:
          ownerBanner +
          (customWelcome || `🌐 <b>برای ورود فوری به سایت ${bot.shop_name} روی دکمه شیشه‌ای زیر بزنید (باز برای همه):</b>\n\n<code>${publicSiteOpenUrl}</code>`),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
      });
      return;
    }
    const welcomeText =
      ownerBanner +
      (customWelcome
        ? `${customWelcome}\n\n✨ <b>${bot.shop_name}</b> · تحویل آنی و پشتیبانی ۲۴ ساعته`
        : bpMeta
        ? [
            `${getBlueprintIcon(bpMeta.categoryId)} <b>${bot.shop_name} — ${bpMeta.title}</b>`,
            `📂 حوزه تخصصی: <b>${bpMeta.categoryTitle}</b>`,
            '',
            bpMeta.desc,
            '',
            '👇 از منوی شیشه‌ای زیر ابزار تخصصی را اجرا کنید:',
          ].join('\n')
        : botMode === 'channel_post_studio'
        ? [
            `👑 <b>مرکز فرماندهی و نشر شیشه‌ای — ${bot.shop_name}</b>`,
            '━━━━━━━━━━━━━━━━━━━━━━',
            '<blockquote>✨ ساخت، زمان‌بندی و انتشار پست با دکمه‌های تمام‌رنگی شیشه‌ای (سبز، آبی، قرمز و شیشه‌ای مات)، چیدمان خاص ۱-۲-۲-۲-۱ و ارسال مستقیم به گپ و پیوی بدون حذف دکمه.</blockquote>',
            '',
            '👇 یکی از دکمه‌های رنگارنگ زیر را انتخاب کنید:',
          ].join('\n')
        : [
            `💎 <b>به ربات تخصصی ${bot.shop_name} خوش آمدید!</b>`,
            '',
            '⚡️ خدمات سریع، اتصال پایدار و مدیریت حرفه‌ای در یک محیط شیشه‌ای و مجزا.',
            '',
            '👇 بخش مورد نظر را از منوی شیشه‌ای زیر انتخاب کنید:',
          ].join('\n'));

    if (botMode === 'channel_post_studio') {
      const draft = getStudioDraft(stepKey, settings);
      const panel = buildStudioPanelPayload(draft, bot.shop_name, botId);
      if (!isGroupChat) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `👑 <b>مرکز فرماندهی و نشر شیشه‌ای — ${bot.shop_name}</b>\n\n✨ ساخت، زمان‌بندی و انتشار پست با دکمه‌های تمام‌رنگی شیشه‌ای، مرکز دانلود اپ ویندوزی پمپ‌نت و مدیریت پیشرفته کانال در اختیار شماست:`,
          parse_mode: 'HTML',
          reply_markup: getChildReplyHomeKeyboard(isAdmin, settings),
        });
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: panel.text,
        parse_mode: 'HTML',
        reply_markup: panel.reply_markup,
      });
      return;
    }

    if (!isGroupChat) {
      await telegramApi<{ message_id: number }>(token, 'sendMessage', {
        chat_id: chatId,
        text: '✨',
        reply_markup: { remove_keyboard: true },
        disable_notification: true,
      });
    }
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: welcomeText,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
    });
    return;
  }

  if (text === '🌐 ورود فوری به سایت (باز برای همه)') {
    const publicSiteOpenUrl = sanitizeWebsiteUrl(settings.website_url) || getPublicSiteUrl();
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `🌐 <b>ورود مستقیم به سایت (باز برای همه):</b>\n<code>${publicSiteOpenUrl}</code>`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: '🌐 باز کردن سایت', url: publicSiteOpenUrl, style: 'success' }]],
      },
    });
    return;
  }

  if (text === '🌐 سایت اختصاصی ما') {
    const customSiteUrl = sanitizeWebsiteUrl(settings.website_url);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: customSiteUrl
        ? `🌐 آدرس سایت اختصاصی ${bot.shop_name}:\n${customSiteUrl}`
        : '🌐 هنوز آدرس سایت اختصاصی برای این ربات ثبت نشده است.',
      reply_markup: customSiteUrl
        ? {
            inline_keyboard: [
              [{ text: '🌐 باز کردن سایت اختصاصی', url: customSiteUrl, style: 'primary' }],
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
            ],
          }
        : undefined,
    });
    return;
  }

  if (text === '🚀 سایت ربات‌ساز رایگان') {
    const promoAllowed = effFlags.allowBuilderPromo;
    if (!promoAllowed) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `🏠 منوی اصلی <b>${bot.shop_name}</b> به‌روزرسانی شد:`,
        parse_mode: 'HTML',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }
    const siteBuilderUrl = buildSiteUrl({ page: 'builder' });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: siteBuilderUrl
        ? '🚀 روی دکمه شیشه‌ای زیر بزنید تا وارد سایت ربات‌ساز رایگان شوید و ربات اختصاصی خودتان را بسازید:'
        : `🚀 برای ساخت ربات رایگان به صورت آنی، وارد ربات مادر @${getSetting('master_bot_username', DEFAULT_MASTER_BOT_USERNAME)} یا سایت پلتفرم شوید.`,
      reply_markup: siteBuilderUrl
        ? {
            inline_keyboard: [
              [{ text: '🚀 ورود به سایت ربات‌ساز رایگان', url: siteBuilderUrl, style: 'success' }],
              [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
            ],
          }
        : undefined,
    });
    return;
  }

  if (text === '🖥 افزودن پنل در سایت' && isAdmin) {
    const sitePanelsUrl = buildAuthedSiteUrl(tgId, { page: 'bots', botId, tab: 'panels' });
    const miniAppPanelsUrl = buildSiteUrl({ miniapp: botId, tab: 'panels' });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🖥 برای افزودن پنل VPN (Marzban / 3x-ui / PasarGuard / Remnawave / Marzneshin / Hiddify) همین‌جا داخل ربات یا در مینی‌اپ اقدام کنید:',
      reply_markup: {
        inline_keyboard: [
          [{ text: '➕ افزودن پنل همین‌جا در ربات', callback_data: 'adm_panel_add', style: 'success' }],
          ...(miniAppPanelsUrl.startsWith('https://')
            ? [[{ text: '📱 مدیریت پنل‌ها در مینی‌اپ', web_app: { url: miniAppPanelsUrl }, style: 'primary' as TgButtonStyle }]]
            : []),
          ...(sitePanelsUrl && !isPreviewOnlySiteUrl(sitePanelsUrl)
            ? [[{ text: '🖥 افزودن و مدیریت پنل در وب‌سایت', url: sitePanelsUrl, style: 'primary' as TgButtonStyle }]]
            : []),
        ],
      },
    });
    return;
  }

  if (text === '🛍 خرید اشتراک' || text === '🛍 محصولات و فروشگاه') {
    childCustomerStep.set(stepKey, 'home');
    if (!effFlags.vpnOn) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '🛍 بخش فروشگاه در حال حاضر غیرفعال است.',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }

    const products = db
      .prepare(`SELECT id, name_product, category, price_toman, volume_gb, duration_days FROM bot_products WHERE bot_id = ? AND status = 'active' AND is_test_account = 0 ORDER BY price_toman ASC`)
      .all(botId) as Array<{
      id: string;
      name_product: string;
      category: string;
      price_toman: number;
      volume_gb: number;
      duration_days: number;
    }>;

    const categories = Array.from(new Set(products.map((p) => (p.category || 'عمومی').trim()).filter(Boolean)));
    if (categories.length > 1) {
      const catRows: TgInlineButton[][] = [];
      for (let i = 0; i < categories.length; i += 2) {
        catRows.push(
          categories.slice(i, i + 2).map((cat) => ({
            text: `🌍 ${cat} (${products.filter((p) => (p.category || 'عمومی').trim() === cat).length})`,
            callback_data: `cmenu:buy_cat:${encodeURIComponent(cat)}`,
            style: 'primary' as TgButtonStyle,
          }))
        );
      }
      catRows.push([{ text: '📦 نمایش همه پلن‌ها', callback_data: 'cmenu:buy_all', style: 'primary' }]);
      if (botMode !== 'digital_store') {
        catRows.push([{ text: '🎛 خرید حجم و زمان دلخواه (سفارشی)', callback_data: 'cmenu:custom_buy', style: 'success' }]);
      }
      catRows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `🛍 <b>دسته‌بندی سرویس‌های ${bot.shop_name}</b>\n━━━━━━━━━━━━━━━━━━━━━━\n💰 موجودی کیف پول: <b>${customer.balance_toman.toLocaleString('fa-IR')}</b> تومان\n\nلطفاً کشور یا دسته‌بندی مورد نظر را انتخاب کنید:`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: catRows },
      });
      return;
    }

    const discPct = customer.agent_discount_pct || 0;
    const rows: TgInlineButton[][] = products.map((p) => {
      const effectivePrice = Math.max(0, Math.round(p.price_toman * (1 - discPct / 100)));
      return [
        {
          text: `💎 ${p.name_product} (${p.volume_gb}GB · ${p.duration_days} روز) — ${effectivePrice.toLocaleString('fa-IR')} ت`,
          callback_data: `buy_product:${p.id}`,
          style: 'primary',
        },
      ];
    });
    if (botMode !== 'digital_store') {
      rows.push([{ text: '🎛 خرید حجم و زمان دلخواه (سفارشی)', callback_data: 'cmenu:custom_buy', style: 'success' }]);
    }
    rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);

    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text:
        products.length === 0
          ? '🛍 <b>فروشگاه سرویس‌های اختصاصی</b>\n━━━━━━━━━━━━━━━━━━━━━━\nهنوز پلن آماده‌ای ثبت نشده است، اما می‌توانید از گزینه زیر پلن دلخواه خود را بسازید:'
          : `🛍 <b>ویترین پلن‌های اختصاصی ${bot.shop_name}</b>\n━━━━━━━━━━━━━━━━━━━━━━\n💰 موجودی کیف پول: <b>${customer.balance_toman.toLocaleString('fa-IR')}</b> تومان\n\nیکی از پلن‌های زیر را انتخاب کنید:`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: rows },
    });
    return;
  }

  if (text === '🔑 سرویس تست') {
    if (!effFlags.testOn) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '🔑 سرویس تست رایگان موقتاً توسط مدیر غیرفعال شده است.',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }
    const testProducts = db
      .prepare(`SELECT id, name_product, volume_gb, duration_days FROM bot_products WHERE bot_id = ? AND status = 'active' AND is_test_account = 1`)
      .all(botId) as Array<{ id: string; name_product: string; volume_gb: number; duration_days: number }>;
    if (testProducts.length === 0) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: 'سرویس تست در حال حاضر فعال نیست.',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }
    const rows: TgInlineButton[][] = testProducts.map((p) => [
      { text: `${p.name_product} (${p.volume_gb}GB / ${p.duration_days} روز)`, callback_data: `buy_product:${p.id}`, style: 'success' },
    ]);
    rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }]);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🔑 سرویس تست رایگان را انتخاب کنید:',
      reply_markup: { inline_keyboard: rows },
    });
    return;
  }

  if (text === '🛒 سرویس‌های من') {
    const orders = db
      .prepare(
        `SELECT o.id, o.vpn_username, o.subscription_url, o.volume_gb, o.status, o.expires_at, p.name_panel
         FROM bot_orders o
         LEFT JOIN bot_panels p ON p.id = o.panel_id
         WHERE o.bot_id = ? AND o.customer_id = ?
         ORDER BY o.created_at DESC LIMIT 8`
      )
      .all(botId, customer.id) as Array<{
      id: string;
      vpn_username: string;
      subscription_url: string;
      volume_gb: number;
      status: string;
      expires_at: string;
      name_panel: string | null;
    }>;

    if (orders.length === 0) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '⛔️ شما هنوز هیچ سرویس فعالی ندارید.',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }

    const lines = orders.map(
      (o, i) =>
        `${i + 1}. <code>${o.vpn_username}</code> (${o.volume_gb}GB · ${o.name_panel || 'سرور اختصاصی'}) — ${o.status === 'active' ? '🟢 فعال' : '🔴 غیرفعال'}\n⏳ اعتبار: ${formatFaExpiry(o.expires_at)}`
    );
    const inline_keyboard: TgInlineButton[][] = orders.map((o) => [
      { text: `🔧 مدیریت ${o.vpn_username}`, callback_data: `svc_detail:${o.id}`, style: 'primary' },
      { text: '📊 مصرف', callback_data: `svc_usage:${o.id}`, style: 'success' },
      { text: '⏳ تمدید', callback_data: `svc_renew:${o.id}` },
    ]);
    inline_keyboard.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }]);

    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `🛒 <b>سرویس‌های شما</b> (برای خرید حجم اضافه، QR کد، تغییر لینک یا انتقال روی «🔧 مدیریت» بزنید):\n\n${lines.join('\n\n')}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard },
    });
    return;
  }

  if (text === '📚 آموزش اتصال') {
    const customTutorial = String(settings.tutorial_text || '').trim();
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text:
        customTutorial ||
        [
          `📚 راهنمای اتصال به سرویس‌های ${bot.shop_name}:`,
          '',
          '📱 اندروید: v2rayNG یا Hiddify را نصب کرده و لینک اشتراک را وارد کنید.',
          '🍏 آیفون: Streisand یا V2Box را نصب کرده و لینک اشتراک را اضافه کنید.',
          '💻 ویندوز و مک: v2rayN یا Hiddify را اجرا کنید.',
        ].join('\n'),
      reply_markup: {
        inline_keyboard: [
          [{ text: '📡 رفتن به سرویس‌های من', callback_data: 'cmenu:services', style: 'primary' }],
          [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
        ],
      },
    });
    return;
  }

  if (text === '📜 قوانین سرویس') {
    const customRules = String(settings.rules_text || '').trim();
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text:
        customRules ||
        [
          `📜 <b>قوانین و شرایط استفاده از سرویس‌های ${bot.shop_name}</b>`,
          '━━━━━━━━━━━━━━━━━━━━━━',
          '1️⃣ هر اشتراک متناسب با سقف کاربر/حجم تعریف‌شده است؛ از اشتراک‌گذاری خارج از ضوابط خودداری کنید.',
          '2️⃣ در صورت بروز مشکل یا کندی روی یک لوکیشن، قبل از هر چیز از بخش «📡 سرویس‌های من» لینک اشتراک را آپدیت یا با پشتیبانی تماس بگیرید.',
          '3️⃣ اکانت تست رایگان برای بررسی سرعت و کیفیت اتصال قبل از خرید است و برای هر کاربر فقط یک‌بار صادر می‌شود.',
          '4️⃣ تمدید سرویس و خرید حجم اضافه به‌صورت آنی و ۲۴ ساعته از کیف پول قابل انجام است.',
        ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🛍 مشاهده و خرید اشتراک', callback_data: 'cmenu:buy', style: 'success' }],
          [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
        ],
      },
    });
    return;
  }

  if (text === '🌟 پنل نمایندگی') {
    const refCount = (
      db.prepare(`SELECT COUNT(*) as c FROM bot_customers WHERE bot_id = ? AND referred_by = ?`).get(botId, tgId) as { c: number }
    ).c;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: [
        `🌟 پنل نمایندگی فروش — ${bot.shop_name}`,
        '',
        `وضعیت شما: ${customer.is_agent ? `🟢 نماینده فعال (${customer.agent_discount_pct}% تخفیف)` : '👤 کاربر عادی'}`,
        `👥 زیرمجموعه‌ها: ${refCount}`,
        `💰 موجودی: ${customer.balance_toman.toLocaleString('fa-IR')} تومان`,
      ].join('\n'),
      reply_markup: {
        inline_keyboard: [
          ...(!customer.is_agent
            ? [[{ text: '📨 درخواست ارتقا به نماینده (۲۰٪ تخفیف)', callback_data: 'reseller_apply', style: 'success' as TgButtonStyle }]]
            : [[{ text: '🛍 خرید با تعرفه نمایندگی', callback_data: 'cmenu:buy', style: 'success' as TgButtonStyle }]]),
          [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
        ],
      },
    });
    return;
  }

  if (text === '👤 مشخصات کاربری') {
    const activeOrdsCount = (
      db.prepare(`SELECT COUNT(*) as c FROM bot_orders WHERE bot_id = ? AND customer_id = ? AND status = 'active'`).get(botId, customer.id) as { c: number }
    ).c;
    const refCount = (
      db.prepare(`SELECT COUNT(*) as c FROM bot_customers WHERE bot_id = ? AND referred_by = ?`).get(botId, tgId) as { c: number }
    ).c;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: [
        `👤 مشخصات حساب شما در ${bot.shop_name}:`,
        '',
        `🆔 شناسه عددی: ${customer.telegram_id}`,
        `💰 موجودی کیف پول: ${customer.balance_toman.toLocaleString('fa-IR')} تومان`,
        ...(effFlags.gamesOn
          ? [`🪙 سکه‌های بازی: ${(customer.points || 0).toLocaleString('fa-IR')} سکه`]
          : [`📡 سرویس‌های فعال: ${activeOrdsCount} سرویس`, `👥 زیرمجموعه‌ها: ${refCount} نفر`]),
        customer.agent_discount_pct > 0 ? `🌟 تخفیف نمایندگی: ${customer.agent_discount_pct}%` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      reply_markup: {
        inline_keyboard: [
          [{ text: '💳 افزایش موجودی', callback_data: 'charge_wallet', style: 'success' }],
          [
            { text: '🎁 ثبت کد تخفیف', callback_data: 'apply_discount', style: 'primary' },
            { text: '📜 تاریخچه تراکنش‌ها', callback_data: 'cmenu:history' },
          ],
          [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
        ],
      },
    });
    return;
  }

  if (text === '👥 زیرمجموعه‌گیری') {
    const refCount = (
      db.prepare(`SELECT COUNT(*) as c FROM bot_customers WHERE bot_id = ? AND referred_by = ?`).get(botId, tgId) as { c: number }
    ).c;
    const bonus = Number(settings.referral_bonus_toman) || 5000;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: [
        '👥 سیستم دعوت دوستان و کسب درآمد رایگان',
        '',
        `با دعوت هر دوست از طریق لینک اختصاصی زیر، مبلغ ${bonus.toLocaleString('fa-IR')} تومان هدیه به کیف پول شما اضافه می‌شود!`,
        '',
        `🔗 لینک دعوت شما:\nhttps://t.me/${bot.bot_username}?start=ref_${tgId}`,
        '',
        `📊 تعداد زیرمجموعه‌های شما: ${refCount} نفر`,
      ].join('\n'),
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if ((text === '🎮 بازی و سرگرمی' || text === '🎮 بازی و سکه رایگان') && effFlags.gamesOn) {
    childCustomerStep.set(stepKey, 'home');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: [
        `🎮 بخش بازی، رقابت و کسب سکه — ${bot.shop_name}`,
        '',
        `🪙 موجودی سکه شما: ${(customer.points || 0).toLocaleString('fa-IR')} سکه`,
        `💰 موجودی کیف پول: ${customer.balance_toman.toLocaleString('fa-IR')} تومان`,
        '',
        'با بازی‌های دوز (۳×۳)، سنگ کاغذ قیچی، اسلات، تاس، کوییز، حدس عدد و جایزه روزانه سکه جمع کنید و هر ۱۰۰ سکه را به ۱,۰۰۰ تومان شارژ کیف پول تبدیل کنید!',
      ].join('\n'),
      reply_markup: buildGameHubKeyboard('game', true),
    });
    return;
  }

  if (text === '💌 پیام ناشناس' && effFlags.anonOn) {
    childCustomerStep.set(stepKey, 'home');
    const anonLink = `https://t.me/${bot.bot_username}?start=anon_${tgId}`;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: [
        `💌 سیستم پیام ناشناس — ${bot.shop_name}`,
        '',
        'لینک اختصاصی دریافت پیام ناشناس شما:',
        anonLink,
        '',
        'هر کس با این لینک به ربات وارد شود می‌تواند بدون نام به شما پیام بفرستد و شما هم با دکمه پاسخ ناشناس جواب بدهید!',
      ].join('\n'),
      reply_markup: {
        inline_keyboard: [
          [{ text: '✉️ ارسال پیام ناشناس با آیدی عددی', callback_data: 'anon:send_id', style: 'primary' }],
          [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home' }],
        ],
      },
    });
    return;
  }

  if (
    (text === '⚡ پروکسی‌های پرسرعت تلگرام' ||
      text === '⚡ پروکسی رایگان تلگرام' ||
      text === '🔄 دریافت پروکسی زنده') &&
    effFlags.proxyOn
  ) {
    const ownProxies = Array.isArray(settings.proxies) ? (settings.proxies as BotProxyItem[]) : [];
    const wantLive = text === '🔄 دریافت پروکسی زنده' || ownProxies.length === 0;
    const liveProxies = wantLive ? await fetchLiveMtprotoProxies() : [];
    const displayProxies = ownProxies.length > 0 && text !== '🔄 دریافت پروکسی زنده' ? ownProxies : liveProxies;
    const rows: TgInlineButton[][] = displayProxies.slice(0, 12).map((p) => [
      { text: `⚡ اتصال سریع: ${p.label}`, url: p.url, style: 'success' },
    ]);
    rows.push([{ text: '🔄 دریافت پروکسی زنده و جدید', callback_data: 'cmenu:fetch_live_proxies', style: 'primary' }]);
    if (isAdmin) {
      rows.push([{ text: '➕ افزودن پروکسی اختصاصی خودم', callback_data: 'adm_hub:proxies', style: 'success' }]);
    }
    rows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text:
        displayProxies.length === 0
          ? `⚡ <b>مرکز مستقل پروکسی ${bot.shop_name}</b>\n━━━━━━━━━━━━━━━━━━━━━━\nدر حال حاضر سرورهای زنده پاسخ ندادند${isAdmin ? ' — از دکمه سبز می‌توانید پروکسی خود را اضافه کنید' : ' — لطفاً کمی بعد دوباره دکمه دریافت پروکسی زنده را بزنید'}.`
          : `⚡ <b>پروکسی‌های پرسرعت ${bot.shop_name} (${displayProxies.length} سرور):</b>`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: rows },
    });
    return;
  }

  if (text === '📲 ساخت QR کد' && qrToolEnabled) {
    childCustomerStep.set(stepKey, 'awaiting_qr_text');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📲 متن یا لینک مورد نظر را بفرستید تا تصویر QR Code ساخته شود:',
    });
    return;
  }

  if (text === '🧠 هوش مصنوعی' && effFlags.aiOn) {
    childCustomerStep.set(stepKey, 'child_ai_chat');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🧠 دستیار هوشمند فعال شد!\nهر سوالی دارید بنویسید تا پاسخ دهم (برای بازگشت به منو /start بزنید):',
    });
    return;
  }

  if (text === '📂 آرشیو فایل‌ها' && botMode === 'file_uploader') {
    const files = db
      .prepare(`SELECT id, key_name FROM bot_assets WHERE bot_id = ? AND asset_type = 'file' ORDER BY created_at DESC LIMIT 12`)
      .all(botId) as Array<{ id: string; key_name: string }>;
    if (files.length === 0) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '📂 هنوز فایلی در آرشیو آپلود نشده است.',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }
    const rows: TgInlineButton[][] = files.map((f) => [
      { text: `📥 دریافت ${f.key_name || 'فایل'}`, url: `https://t.me/${bot.bot_username}?start=file_${f.id}`, style: 'primary' },
    ]);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `📂 <b>آرشیو فایل‌های ${bot.shop_name} (${files.length} فایل)</b>:`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: rows },
    });
    return;
  }

  if (text === '📤 آپلود فایل با لینک' && isAdmin) {
    childCustomerStep.set(stepKey, 'adm_file_add');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📤 فایل، عکس، ویدیو، موزیک یا لینک خود را ارسال کنید تا لینک اختصاصی آن ساخته شود:',
    });
    return;
  }

  if (text === '📣 ارسال پست سریع به کانال' && isAdmin) {
    if (botMode === 'channel_manager') {
      const panel = buildStudioPanelPayload(getStudioDraft(stepKey, settings), bot.shop_name, botId);
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
      return;
    }
    childCustomerStep.set(stepKey, 'adm_chan_post');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📣 فرمت ارسال:\n<code>@ChannelUsername | متن پست | عنوان دکمه | https://link.com</code>\n(عنوان دکمه و لینک اختیاری هستند)',
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '📊 وضعیت ربات') {
    const custCount = (db.prepare(`SELECT COUNT(*) as c FROM bot_customers WHERE bot_id = ?`).get(botId) as { c: number }).c;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `📊 <b>وضعیت ربات ${bot.shop_name}</b>\n👥 کل کاربران: ${custCount}\n🟢 وضعیت: آنلاین ۲۴ ساعته`,
      parse_mode: 'HTML',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (text === '🛡 قوانین و ضدلینک گروه') {
    const customRules = String(settings.rules_text || '').trim();
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text:
        customRules ||
        `🛡 <b>قوانین و سیستم ضدلینک هوشمند ${bot.shop_name}</b>\nارسال هرگونه لینک و تبلیغات برای اعضای عادی در گروه مسدود است.`,
      parse_mode: 'HTML',
      reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
    });
    return;
  }

  if (text === '⚙️ تنظیم قوانین گروه' && isAdmin) {
    childCustomerStep.set(stepKey, 'adm_set_val:rules_text');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '✏️ متن جدید قوانین گروه را ارسال کنید:',
    });
    return;
  }

  if (text === '💬 راهنمای پاسخ خودکار') {
    const rules = db
      .prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'auto_reply' ORDER BY created_at DESC LIMIT 20`)
      .all(botId) as Array<{ key_name: string; content_text: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text:
        rules.length === 0
          ? '💬 هنوز کلمه کلیدی در پاسخگوی خودکار ثبت نشده است.'
          : `💬 کلمات کلیدی فعال:\n${rules.map((r, i) => `${i + 1}. ${r.key_name} ← ${r.content_text.slice(0, 50)}`).join('\n')}`,
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (text === '➕ مدیریت پاسخ خودکار' && isAdmin) {
    childCustomerStep.set(stepKey, 'adm_ar_manage');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '➕ برای ثبت بنویسید: <code>کلمه | پاسخ</code>\nو برای حذف بنویسید: <code>حذف | کلمه</code>',
      parse_mode: 'HTML',
    });
    return;
  }

  if (
    (text === '🌍 مترجم انگلیسی' ||
      text === '🌍 مترجم عربی / ترکی' ||
      text === '✍️ ویرایش و بازنویسی متن' ||
      text === '🧠 ترجمه آزاد') &&
    effFlags.aiOn
  ) {
    const modeLang =
      text === '🌍 مترجم انگلیسی'
        ? 'en'
        : text === '🌍 مترجم عربی / ترکی'
        ? 'ar'
        : text === '✍️ ویرایش و بازنویسی متن'
        ? 'polish'
        : 'free';
    childCustomerStep.set(stepKey, `awaiting_translate:${modeLang}`);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `🌍 بخش «${text}» فعال شد. متن خود را ارسال کنید:`,
    });
    return;
  }

  if (text === '📋 ثبت فرم / ارسال سفارش' && botMode === 'form_survey') {
    childCustomerStep.set(stepKey, 'awaiting_form_entry');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📋 اطلاعات و جزئیات درخواست/سفارش خود را در یک پیام ارسال کنید تا برای مدیریت ثبت شود:',
    });
    return;
  }

  if (text === '🏆 جدول برترین دعوت‌کنندگان') {
    const topRefs = db
      .prepare(
        `SELECT referred_by, COUNT(*) as cnt FROM bot_customers WHERE bot_id = ? AND referred_by IS NOT NULL AND referred_by != '' GROUP BY referred_by ORDER BY cnt DESC LIMIT 10`
      )
      .all(botId) as Array<{ referred_by: string; cnt: number }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text:
        topRefs.length === 0
          ? '🏆 هنوز دعوتی ثبت نشده است.'
          : `🏆 <b>برترین دعوت‌کنندگان ${bot.shop_name}</b>:\n\n${topRefs.map((r, i) => `${i + 1}. <code>${r.referred_by}</code> — ${r.cnt} دعوت`).join('\n')}`,
      parse_mode: 'HTML',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (text === '💱 نرخ لحظه‌ای ارز و کریپتو' || text === '🪙 نرخ لحظه‌ای ارز و کریپتو') {
    const ratesText = await fetchLiveCryptoRatesText(bot.shop_name);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: ratesText,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: '🔄 بروزرسانی نرخ‌ها', callback_data: 'cmenu:crypto_rates', style: 'success' }]],
      },
    });
    return;
  }

  if (text === '🎵 آرشیو موزیک و پادکست' && botMode === 'music_audio') {
    const items = db
      .prepare(`SELECT id, key_name FROM bot_assets WHERE bot_id = ? AND asset_type = 'music' ORDER BY created_at DESC LIMIT 12`)
      .all(botId) as Array<{ id: string; key_name: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: items.length === 0 ? '🎵 هنوز آهنگی در آرشیو ثبت نشده است.' : `🎵 <b>آرشیو موزیک ${bot.shop_name} (${items.length}):</b>`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...items.map((m) => [{ text: `🎵 ${m.key_name}`, callback_data: `cmenu:music_get:${m.id}`, style: 'primary' as TgButtonStyle }]),
          ...(isAdmin ? [[{ text: '➕ افزودن موزیک جدید', callback_data: 'cmenu:music_add', style: 'success' as TgButtonStyle }]] : []),
        ],
      },
    });
    return;
  }

  if (text === '➕ افزودن موزیک جدید' && isAdmin) {
    childCustomerStep.set(stepKey, 'adm_music_add');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🎵 فایل صوتی یا متن «<code>نام آهنگ | لینک یا توضیحات</code>» را ارسال کنید:',
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '🎬 آرشیو فیلم و سریال' && botMode === 'movie_series') {
    const items = db
      .prepare(`SELECT id, key_name FROM bot_assets WHERE bot_id = ? AND asset_type = 'movie' ORDER BY created_at DESC LIMIT 12`)
      .all(botId) as Array<{ id: string; key_name: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: items.length === 0 ? '🎬 هنوز فیلم یا ویدیویی ثبت نشده است.' : `🎬 <b>آرشیو فیلم و سریال (${items.length}):</b>`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...items.map((m) => [{ text: `🎬 ${m.key_name}`, callback_data: `cmenu:movie_get:${m.id}`, style: 'primary' as TgButtonStyle }]),
          ...(isAdmin ? [[{ text: '➕ افزودن فیلم / ویدیو', callback_data: 'cmenu:movie_add', style: 'success' as TgButtonStyle }]] : []),
        ],
      },
    });
    return;
  }

  if (text === '➕ افزودن فیلم / ویدیو' && isAdmin) {
    childCustomerStep.set(stepKey, 'adm_movie_add');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🎬 ویدیو را ارسال کنید (عنوان در کپشن) یا بنویسید: <code>نام فیلم | توضیحات یا لینک</code>',
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '🔗 کوتاه‌کردن لینک جدید' && botMode === 'link_shortener') {
    childCustomerStep.set(stepKey, 'awaiting_shortlink_url');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🔗 لینک اصلی (با https://) را ارسال کنید تا لینک کوتاه + آمار کلیک بسازم:',
    });
    return;
  }

  if (text === '📊 لینک‌های کوتاه‌شده من' && botMode === 'link_shortener') {
    const links = db
      .prepare(`SELECT key_name, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'shortlink' ORDER BY created_at DESC LIMIT 12`)
      .all(botId) as Array<{ key_name: string; content_text: string; meta_json: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text:
        links.length === 0
          ? '🔗 هنوز لینک کوتاهی ثبت نشده است.'
          : links
              .map((l, i) => {
                const clicks = (() => {
                  try {
                    return (JSON.parse(l.meta_json || '{}') as { clicks?: number }).clicks || 0;
                  } catch {
                    return 0;
                  }
                })();
                return `${i + 1}. https://t.me/${bot.bot_username}?start=go_${l.key_name} (👁 ${clicks})`;
              })
              .join('\n'),
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (text === '⏰ افزودن کار و یادآور' && botMode === 'reminder_todo') {
    childCustomerStep.set(stepKey, 'awaiting_todo_text');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '⏰ عنوان کار یا یادآور خود را بنویسید:' });
    return;
  }

  if (text === '📋 چک‌لیست کارهای من' && botMode === 'reminder_todo') {
    const todos = db
      .prepare(`SELECT id, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'todo' AND key_name = ? ORDER BY created_at DESC LIMIT 15`)
      .all(botId, tgId) as Array<{ id: string; content_text: string; meta_json: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: todos.length === 0 ? '📋 چک‌لیست شما خالی است.' : `📋 <b>چک‌لیست شخصی شما (${todos.length}):</b>`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: todos.map((t) => {
          const done = (() => {
            try {
              return Boolean((JSON.parse(t.meta_json || '{}') as { done?: boolean }).done);
            } catch {
              return false;
            }
          })();
          return [
            { text: `${done ? '✅' : '⬜️'} ${t.content_text.slice(0, 28)}`, callback_data: `cmenu:todo_done:${t.id}`, style: done ? 'success' : 'primary' },
            { text: '🗑', callback_data: `cmenu:todo_del:${t.id}`, style: 'danger' },
          ];
        }),
      },
    });
    return;
  }

  if (text === '📒 ثبت یادداشت جدید' && botMode === 'note_vault') {
    childCustomerStep.set(stepKey, 'awaiting_note_text');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📒 یادداشت جدید خود را بنویسید:' });
    return;
  }

  if (text === '🗂 مشاهده یادداشت‌های من' && botMode === 'note_vault') {
    const notes = db
      .prepare(`SELECT id, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'note' AND key_name = ? ORDER BY created_at DESC LIMIT 12`)
      .all(botId, tgId) as Array<{ id: string; content_text: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: notes.length === 0 ? '🗂 هنوز یادداشتی ذخیره نکرده‌اید.' : notes.map((n, i) => `${i + 1}. ${n.content_text}`).join('\n\n'),
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (text === '📊 نظرسنجی‌های فعال' && botMode === 'poll_voting') {
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📊 برای مشاهده و شرکت در نظرسنجی‌های فعال روی دکمه زیر بزنید:',
      reply_markup: { inline_keyboard: [[{ text: '📊 باز کردن نظرسنجی‌ها', callback_data: 'cmenu:poll_list', style: 'success' }]] },
    });
    return;
  }

  if (text === '➕ ساخت نظرسنجی شیشه‌ای' && isAdmin) {
    childCustomerStep.set(stepKey, 'adm_poll_create');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📊 سؤال و گزینه‌ها را با | بفرستید:\n<code>بهترین قابلیت ربات چیست؟ | سرعت | امنیت | امکانات</code>',
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '🎓 شروع آزمون آنلاین' && botMode === 'quiz_academy') {
    const picked = QUIZ_BANK[Math.floor(Math.random() * QUIZ_BANK.length)];
    activeQuizzes.set(stepKey, { answerIdx: picked.ans, question: picked.q, reward: 200 });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `🎓 <b>سؤال آزمون (+۲۰۰ امتیاز):</b>\n\n${picked.q}`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: picked.options.map((opt, idx) => [
          { text: `${idx + 1}. ${opt}`, callback_data: `game:quiz_ans:${idx}`, style: 'primary' },
        ]),
      },
    });
    return;
  }

  if (text === '🏆 رتبه‌بندی آزمون' && botMode === 'quiz_academy') {
    const top = db
      .prepare(`SELECT first_name, username, telegram_id, points FROM bot_customers WHERE bot_id = ? ORDER BY points DESC LIMIT 10`)
      .all(botId) as Array<{ first_name: string; username: string; telegram_id: string; points: number }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text:
        top.length === 0
          ? '🏆 هنوز شرکت‌کننده‌ای امتیاز ثبت نکرده است.'
          : `🏆 <b>برترین‌های آزمون ${bot.shop_name}:</b>\n\n` +
            top.map((u, i) => `${i + 1}. ${u.first_name || u.username || u.telegram_id} — <b>${u.points.toLocaleString('fa-IR')}</b> امتیاز`).join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  if (
    (text === '✍️ کپشن و پست اینستاگرام AI' ||
      text === '📝 مقاله و متن تبلیغاتی AI' ||
      text === '💻 تولید کد و دیباگ AI' ||
      text === '⚡ بهینه‌سازی و توضیح کد' ||
      text === '📑 خلاصه‌سازی فوری متن AI' ||
      text === '💡 استخراج نکات کلیدی AI' ||
      text === '🏋️ برنامه تمرین و تغذیه AI') &&
    effFlags.aiOn
  ) {
    const mapType: Record<string, string> = {
      '✍️ کپشن و پست اینستاگرام AI': 'writer_caption',
      '📝 مقاله و متن تبلیغاتی AI': 'writer_article',
      '💻 تولید کد و دیباگ AI': 'coder_debug',
      '⚡ بهینه‌سازی و توضیح کد': 'coder_review',
      '📑 خلاصه‌سازی فوری متن AI': 'sum_brief',
      '💡 استخراج نکات کلیدی AI': 'sum_bullets',
      '🏋️ برنامه تمرین و تغذیه AI': 'fit_plan',
    };
    childCustomerStep.set(stepKey, `awaiting_ai_tool:${mapType[text]}`);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `🧠 حالت «${text}» فعال شد. موضوع، متن یا مشخصات خود را بفرستید:`,
    });
    return;
  }

  if (text === '⚖️ محاسبه‌گر BMI و کالری') {
    childCustomerStep.set(stepKey, 'awaiting_bmi_input');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '⚖️ قد (سانتی‌متر) و وزن (کیلوگرم) را با فاصله ارسال کنید (مثال: <code>175 72</code>):',
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '🍕 مشاهده منوی دیجیتال' && botMode === 'restaurant_menu') {
    const items = db
      .prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'menu_item' ORDER BY created_at DESC LIMIT 25`)
      .all(botId) as Array<{ key_name: string; content_text: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text:
        items.length === 0
          ? '🍕 هنوز آیتمی به منو اضافه نشده است.'
          : items.map((it, i) => `${i + 1}. <b>${it.key_name}</b> — ${it.content_text}`).join('\n'),
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🛒 ثبت سفارش آنلاین', callback_data: 'cmenu:menu_order', style: 'success' }]] },
    });
    return;
  }

  if (text === '🛒 ثبت سفارش میز / پیک') {
    childCustomerStep.set(stepKey, 'awaiting_menu_order');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🛒 سفارش، شماره تماس و شماره میز/آدرس خود را بنویسید:' });
    return;
  }

  if (text === '➕ افزودن آیتم به منو' && isAdmin) {
    childCustomerStep.set(stepKey, 'adm_menu_add');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🍕 بنویسید: <code>نام غذا | قیمت و توضیحات</code>',
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '📅 رزرو نوبت آنلاین') {
    childCustomerStep.set(stepKey, 'awaiting_booking_req');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📅 نام، شماره تماس و روز/ساعت مورد نظرتان را بنویسید:' });
    return;
  }

  if (text === '📋 نوبت‌های رزروشده من') {
    const list = db
      .prepare(`SELECT content_text, created_at FROM bot_assets WHERE bot_id = ? AND asset_type = 'booking' AND key_name = ? ORDER BY created_at DESC LIMIT 10`)
      .all(botId, tgId) as Array<{ content_text: string; created_at: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: list.length === 0 ? '📋 هنوز نوبتی ثبت نکرده‌اید.' : list.map((b, i) => `${i + 1}. ${b.content_text}`).join('\n'),
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (text === '🏠 مشاهده آگهی‌های ملک') {
    const list = db
      .prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'listing' ORDER BY created_at DESC LIMIT 15`)
      .all(botId) as Array<{ key_name: string; content_text: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: list.length === 0 ? '🏠 هنوز آگهی ثبت نشده است.' : list.map((a, i) => `${i + 1}. <b>${a.key_name}</b>\n${a.content_text}`).join('\n\n'),
      parse_mode: 'HTML',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (text === '🔍 ثبت درخواست / آگهی') {
    childCustomerStep.set(stepKey, 'awaiting_estate_req');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🔍 مشخصات ملک یا بودجه و شماره تماس خود را بفرستید:' });
    return;
  }

  if (text === '🧮 ماشین‌حساب تبدیل ارز') {
    childCustomerStep.set(stepKey, 'awaiting_exchange_calc');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🧮 مقدار دلاری یا رمزارز را بفرستید (مثال: <code>100</code> یا <code>0.5 BTC</code>):',
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '🌤 استعلام زنده آب‌وهوا') {
    childCustomerStep.set(stepKey, 'awaiting_weather_city');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🌤 نام شهر را بفرستید (مثال: Tehran یا Shiraz):' });
    return;
  }

  if (text === '🌍 آب‌وهوای تهران') {
    const weatherText = await fetchLiveWeatherText('Tehran', bot.shop_name);
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: weatherText, parse_mode: 'HTML' });
    return;
  }

  if (text === '🕌 اوقات شرعی زنده شهرها') {
    childCustomerStep.set(stepKey, 'awaiting_prayer_city');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🕌 نام شهر را بفرستید (مثال: Tehran یا Mashhad):' });
    return;
  }

  if (text === '📅 تاریخ امروز (شمسی/قمری)') {
    const now = new Date();
    const faDate = now.toLocaleDateString('fa-IR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const enDate = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `📅 <b>تقویم امروز</b>\n━━━━━━━━━━━━━━━━━━━━━━\n🇮🇷 شمسی: <b>${faDate}</b>\n🌍 میلادی: <b>${enDate}</b>`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '🔮 گرفتن فال حافظ با تفسیر') {
    const f = HAFEZ_FAL_BANK[Math.floor(Math.random() * HAFEZ_FAL_BANK.length)];
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `🔮 <b>فال حافظ — ${f.title}</b>\n\n📜 <i>${f.poem}</i>\n\n✨ <b>تفسیر:</b> ${f.meaning}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🔮 فال جدید', callback_data: 'cmenu:hafez_fal', style: 'success' }]] },
    });
    return;
  }

  if (text === '✨ فال شانس امروز') {
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '✨ امروز روز فوق‌العاده‌ای برای موفقیت، آرامش و پیشرفت مالی شماست!',
    });
    return;
  }

  if (text === '✨ زیباسازی متن و فونت شیک') {
    childCustomerStep.set(stepKey, 'awaiting_fancy_text');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '✨ نام یا متن خود را ارسال کنید تا با فونت‌ها و قاب‌های شیک آماده شود:' });
    return;
  }

  if (text === '📰 آخرین اخبار و اطلاعیه‌ها') {
    const news = db
      .prepare(`SELECT key_name, content_text, created_at FROM bot_assets WHERE bot_id = ? AND asset_type = 'news' ORDER BY created_at DESC LIMIT 10`)
      .all(botId) as Array<{ key_name: string; content_text: string; created_at: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text:
        news.length === 0
          ? '📰 هنوز خبری منتشر نشده است.'
          : news.map((n, i) => `${i + 1}. <b>${n.key_name}</b>\n${n.content_text}`).join('\n\n'),
      parse_mode: 'HTML',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (text === '➕ انتشار خبر جدید' && isAdmin) {
    childCustomerStep.set(stepKey, 'adm_news_add');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📰 بنویسید: <code>تیتر خبر | متن کامل خبر</code>',
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '☎️ پشتیبانی') {
    childCustomerStep.set(stepKey, 'awaiting_ticket');
    const supUser = String(settings.support_username || '').trim() || '@NovaTunneli';
    const supHandle = supUser.replace(/^@/, '');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `☎️ <b>پشتیبانی مستقیم ${bot.shop_name}</b>\n\nپیام پشتیبانی خود را همین‌جا بنویسید تا فوراً برای مدیر ثبت و پاسخ داده شود، یا مستقیماً به ${supUser} پیام دهید:`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: `💬 پیام مستقیم به ${supUser}`, url: `https://t.me/${supHandle}`, style: 'primary' }],
          [{ text: '🏠 انصراف و بازگشت', callback_data: 'cmenu:home', style: 'danger' }],
        ],
      },
    });
    return;
  }

  // === REPLY KEYBOARD HANDLERS FOR POMP NET PUBLISHING CENTER, CHANNEL MANAGER & SELF-BOT ===
  if (
    text === '👑 مرکز فرماندهی و نشر شیشه‌ای' ||
    text === '👑 مرکز نشر شیشه‌ای و مدیریت کانال' ||
    text === '📢 استودیو پست کانال شیشه‌ای' ||
    text === '📢 استودیو پست شیشه‌ای و مدیریت کانال' ||
    text === '/studio'
  ) {
    const draft = getStudioDraft(stepKey, settings);
    const panel = buildStudioPanelPayload(draft, bot.shop_name, botId);
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
    return;
  }

  if (
    text === '📥 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃 𝐂𝐄𝐍𝐓𝐄𝐑 | مرکز دانلود اپ ویندوزی پمپ‌نت' ||
    text === '📥 مرکز دانلود اپ ویندوزی پمپ‌نت' ||
    text === '📥 دانلود اپ ویندوزی پمپ‌نت' ||
    text === '/download' ||
    text === '/dl'
  ) {
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: [
        '📥 <b>مرکز دانلود اپلیکیشن ویندوزی مجموعه پمپ‌نت محمد</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        '⚡️ <b>نسخه رسمی، پرسرعت، ضدقطعی و هوشمند ویندوز</b>',
        '🛡 اتصال پایدار و دائمی با یک کلیک و پشتیبانی ۲۴ ساعته',
        '',
        '🔗 <b>لینک دانلود مستقیم از سرور پرسرعت:</b>',
        'https://gofile.io/d/2TWd59KC',
        '',
        '👑 <i>ارتباط و پشتیبانی شخصی: @NovaTunneli</i>',
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🟢 📥 دانلود مستقیم اپلیکیشن ویندوز', url: 'https://gofile.io/d/2TWd59KC', style: 'success' }],
          [
            { text: '🔵 👥 ابرگروه پمپ نت', url: 'https://t.me/PompNett', style: 'primary' },
            { text: '🔴 👤 ارتباط با محمد پمپ نت', url: 'https://t.me/NovaTunneli', style: 'danger' },
          ],
          [{ text: '👑 مرکز فرماندهی و نشر شیشه‌ای', callback_data: 'cmenu:studio_home', style: 'primary' }],
        ],
      },
    });
    return;
  }

  if (
    text === '👑 قالب ۸ دکمه رنگی پمپ‌نت' ||
    text === '👑 بارگذاری ۸ دکمه رنگی پمپ‌نت' ||
    text === '/pompnet' ||
    text === '/preset'
  ) {
    const draft = getStudioDraft(stepKey, settings);
    draft.buttons = getPompnetOfficialButtons();
    draft.layout = 'pomp_vip';
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '✅ <b>قالب رسمی ۸ دکمه رنگارنگ پمپ‌نت همراه با چیدمان خاص ۱-۲-۲-۲-۱ با موفقیت بارگذاری شد!</b>',
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '👁 مشاهده پیش‌نمایش زنده پست', callback_data: 'cmenu:studio_preview', style: 'primary' }],
          [{ text: '🚀 انتشار مستقیم در کانال', callback_data: 'cmenu:studio_publish', style: 'success' }],
          [{ text: '👑 بازگشت به مرکز فرماندهی', callback_data: 'cmenu:studio_home', style: 'danger' }],
        ],
      },
    });
    return;
  }

  if (text === '/preview' && (botMode === 'channel_post_studio' || botMode === 'channel_manager')) {
    const draft = getStudioDraft(stepKey, settings);
    await sendStudioDraftMessage(token, chatId, draft, 'preview');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '👆 <b>پیش‌نمایش زنده پست شما:</b>',
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🚀 انتشار مستقیم و فوری', callback_data: 'cmenu:studio_publish', style: 'success' }],
          [{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }],
        ],
      },
    });
    return;
  }

  if (text === '➕ افزودن دکمه شیشه‌ای رنگی' && isAdmin && (botMode === 'channel_post_studio' || botMode === 'channel_manager')) {
    STUDIO_PENDING_BTN_TITLE.delete(stepKey);
    childCustomerStep.set(stepKey, 'adm_studio_buttons');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: [
        '🧩 <b>افزودن دکمه شیشه‌ای رنگی (همه‌فرمت‌ها پشتیبانی می‌شود!)</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        '• فرمت استاندارد یا چندخطی:',
        '<code>📢 کانال رسمی | https://t.me/pompnet | green</code>',
        '<code>▶️ یوتیوب | https://youtube.com/@pompnetmohammad_m | red</code>',
        '• یا فقط لینک / آیدی یا <b>ابتدا اسم دکمه را خالی بفرستید</b> تا لینک را در مرحله بعد بپرسم:',
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '👑 بارگذاری قالب رسمی POMP NET MOHAMMAD', callback_data: 'cmenu:studio_preset:pompnet_official', style: 'success' }],
          [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }],
        ],
      },
    });
    return;
  }

  if (
    (text === '👁 پیش‌نمایش و ارسال نهایی' || text === '👁 پیش‌نمایش و ارسال به کانال') &&
    isAdmin &&
    (botMode === 'channel_post_studio' || botMode === 'channel_manager')
  ) {
    const draft = getStudioDraft(stepKey, settings);
    await sendStudioDraftMessage(token, chatId, draft, 'preview');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '👆 پیش‌نمایش پست شما آماده است:',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🚀 انتشار مستقیم و فوری', callback_data: 'cmenu:studio_publish', style: 'success' }],
          [{ text: '⚙️ بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }],
        ],
      },
    });
    return;
  }

  if (
    (text === '🗂 پست‌های ذخیره‌شده' || text === '🗂 پست‌های ذخیره‌شده کانال') &&
    isAdmin &&
    (botMode === 'channel_post_studio' || botMode === 'channel_manager')
  ) {
    const saved = db
      .prepare(`SELECT id, key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'channel_post' ORDER BY created_at DESC LIMIT 8`)
      .all(botId) as Array<{ id: string; key_name: string; content_text: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: saved.length === 0 ? '🗂 هنوز پستی ذخیره نشده است.' : '🗂 برای بارگذاری روی یکی از پست‌های زیر بزنید:',
      reply_markup: {
        inline_keyboard: saved.map((s) => [{ text: `📌 ${s.key_name} — ${s.content_text.slice(0, 22)}`, callback_data: `cmenu:studio_load:${s.id}`, style: 'primary' }]),
      },
    });
    return;
  }

  if (text === '📱 اتصال سلف دائمی (شماره + کد)' && isAdmin && botMode === 'telegram_self_bot') {
    const creds = resolveSelfApiCredentials(botId);
    if (!creds) {
      childCustomerStep.set(stepKey, 'adm_self_api_creds');
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          '🔑 <b>مرحله ۱ از ۲: تنظیم کلید رسمی تلگرام (API_ID و API_HASH)</b>',
          '━━━━━━━━━━━━━━━━━━━━━━',
          'برای دریافت کد تایید روی شماره تلگرامتان، یک بار مقدار <code>API_ID</code> و <code>API_HASH</code> را از my.telegram.org گرفته و با فاصله ارسال کنید:',
          'مثال: <code>12345678 0123456789abcdef0123456789abcdef</code>',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: '🌐 دریافت API از my.telegram.org', url: 'https://my.telegram.org/apps', style: 'primary' }]],
        },
      });
      return;
    }
    childCustomerStep.set(stepKey, 'adm_self_phone');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📱 <b>اتصال دائمی سلف‌بوت روی شماره تلگرام</b>\n👇 دکمه سبز پایین <b>«اشتراک‌گذاری شماره تلگرام من»</b> را بزنید یا شماره را بنویسید (مثال: <code>+989123456789</code>):',
      parse_mode: 'HTML',
      reply_markup: {
        keyboard: [
          [{ text: '📱 اشتراک‌گذاری شماره تلگرام من (خودکار)', request_contact: true, style: 'success' }],
          [{ text: '❌ انصراف و بازگشت به منوی اصلی', style: 'danger' }],
        ],
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    });
    return;
  }

  if (text === '⚡ پنل سلف و دستورات' && botMode === 'telegram_self_bot') {
    await executeSelfDotCommand({ token, chatId, text: '.help', shopName: bot.shop_name, botUsername: bot.bot_username });
    if (isAdmin) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '⚡ برای اتصال شماره و روشن/خاموش کردن قابلیت‌های سلف وارد مرکز فرماندهی شوید:',
        reply_markup: { inline_keyboard: [[{ text: '⚡ مرکز فرماندهی سلف‌پنل', callback_data: 'cmenu:self_panel', style: 'danger' }]] },
      });
    }
    return;
  }

  if (text === '🕰 ساعت زنده و فونت اسم' && botMode === 'telegram_self_bot') {
    await executeSelfDotCommand({ token, chatId, text: '.time', shopName: bot.shop_name, botUsername: bot.bot_username });
    await executeSelfDotCommand({ token, chatId, text: '.font MOHAMMAD POMPNET', shopName: bot.shop_name, botUsername: bot.bot_username });
    return;
  }

  if (text === '🛡 اتصال Business API (واقعی)' && botMode === 'telegram_self_bot') {
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🛡 برای فعال‌سازی سلف‌پنل از طریق Business API، در تلگرام به <b>Settings ← Telegram Business ← Chatbots</b> بروید و این ربات را اضافه کنید.\nیا با زدن دکمه زیر مستقیم با شماره + کد تایید سلف دائمی بسازید:',
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '📱 اتصال مستقیم با شماره + کد تایید', callback_data: 'cmenu:self_connect_phone', style: 'success' }],
          [{ text: '⚡ مرکز فرماندهی سلف‌پنل', callback_data: 'cmenu:self_panel', style: 'primary' }],
        ],
      },
    });
    return;
  }

  if (text === '📜 دریافت اسکریپت سلف پایتون' && botMode === 'telegram_self_bot') {
    const script = generatePompnetPyrogramScript(bot.bot_username);
    const ok = await telegramSendDocumentText(token, chatId, 'pompnet_selfbot.py', script, '📜 فایل آماده سلف‌بات پایتون (Pyrogram v2) — مجموعه پمپ نت محمد');
    if (!ok) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `<pre>${script.slice(0, 3800)}</pre>`, parse_mode: 'HTML' });
    }
    return;
  }

  if (text === '🎨 ساخت پرامپت عکس AI' && effFlags.aiOn) {
    childCustomerStep.set(stepKey, 'awaiting_ai_tool:img_prompt');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🎨 ایده یا سوژه تصویر مورد نظرتان را بنویسید تا پرامپت حرفه‌ای بسازم:' });
    return;
  }

  if (text === '✨ پرامپت‌های آماده پرطرفدار') {
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '✨ <b>نمونه پرامپت‌های آماده:</b>\n• <code>Ultra-detailed futuristic cyber city in neon night, 8k --ar 16:9</code>\n• <code>3D glassmorphic emerald badge, studio lighting --v 6.1</code>',
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '🧾 صدور فاکتور رسمی جدید') {
    childCustomerStep.set(stepKey, 'awaiting_inv_input');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🧾 بفرستید: <code>نام مشتری | شرح | مبلغ | مالیات٪</code>', parse_mode: 'HTML' });
    return;
  }

  if (text === '📂 فاکتورهای ثبت‌شده') {
    const list = db.prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'invoice' ORDER BY created_at DESC LIMIT 10`).all(botId) as Array<{ key_name: string; content_text: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: list.length === 0 ? '📂 هنوز فاکتوری ثبت نشده است.' : list.map((it, i) => `${i + 1}. <b>${it.key_name}</b>\n${it.content_text}`).join('\n\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '➕ ثبت مشتری جدید CRM') {
    childCustomerStep.set(stepKey, 'awaiting_crm_add');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '💼 بفرستید: <code>نام مشتری | تماس | یادداشت و وضعیت</code>', parse_mode: 'HTML' });
    return;
  }

  if (text === '💼 لیست مشتریان و سرنخ‌ها') {
    const leads = db.prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'crm_lead' ORDER BY created_at DESC LIMIT 15`).all(botId) as Array<{ key_name: string; content_text: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: leads.length === 0 ? '💼 لیست مشتریان خالی است.' : leads.map((l, i) => `${i + 1}. <b>${l.key_name}</b> — ${l.content_text}`).join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '⬇️ بررسی و دانلود لینک') {
    childCustomerStep.set(stepKey, 'awaiting_dl_url');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '⬇️ لینک مورد نظر (با https://) را ارسال کنید:' });
    return;
  }

  if (text === '📚 تاریخچه لینک‌های من') {
    const hist = db.prepare(`SELECT content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'dl_history' AND key_name = ? ORDER BY created_at DESC LIMIT 10`).all(botId, tgId) as Array<{ content_text: string }>;
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: hist.length === 0 ? '📚 تاریخچه خالی است.' : hist.map((h, i) => `${i + 1}. ${h.content_text}`).join('\n') });
    return;
  }

  if (text === '👁 استخراج متن از عکس (OCR)') {
    childCustomerStep.set(stepKey, 'awaiting_ocr_media');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '👁 عکس یا اسکرین‌شات خود را ارسال کنید تا کل متن آن استخراج شود:' });
    return;
  }

  if (text === '🎙 تبدیل ویس به متن AI') {
    childCustomerStep.set(stepKey, 'awaiting_voice_media');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🎙 ویس یا فایل صوتی خود را ارسال کنید تا به متن تبدیل شود:' });
    return;
  }

  if (text === '🔐 تولید رمز عبور قدرتمند') {
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: generateStrongPasswordText(), parse_mode: 'HTML' });
    return;
  }

  if (text === '🔢 استخراج کد ۶ رقمی 2FA') {
    childCustomerStep.set(stepKey, 'awaiting_totp_secret');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🔢 کلید Base32 دوعاملی را ارسال کنید:' });
    return;
  }

  if (text === '📐 تبدیل واحدها' || text === '🧮 ماشین‌حساب هوشمند') {
    childCustomerStep.set(stepKey, 'awaiting_calc_expr');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📐 عبارت ریاضی (مثال <code>250*1.09</code>) یا تبدیل واحد (مثال <code>100 km to mi</code> یا <code>37 c to f</code>) را بفرستید:',
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '➕ افزودن عادت روزانه') {
    childCustomerStep.set(stepKey, 'awaiting_habit_add');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🔥 نام عادت روزانه جدید خود را بنویسید:' });
    return;
  }

  if (text === '🔥 چک‌این و استریک امروز') {
    const habits = db.prepare(`SELECT id, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'habit' AND key_name = ? ORDER BY created_at DESC LIMIT 12`).all(botId, tgId) as Array<{ id: string; content_text: string; meta_json: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: habits.length === 0 ? '🔥 هنوز عادتی ثبت نکرده‌اید.' : '🔥 روی عادت بزنید تا چک‌این امروز ثبت شود:',
      reply_markup: {
        inline_keyboard: habits.map((h) => {
          const s = (() => {
            try {
              return (JSON.parse(h.meta_json || '{}') as { streak?: number }).streak || 0;
            } catch {
              return 0;
            }
          })();
          return [{ text: `🔥 ${h.content_text} (${s} روز)`, callback_data: `cmenu:habit_done:${h.id}`, style: 'success' as TgButtonStyle }];
        }),
      },
    });
    return;
  }

  if (text === '➕ افزودن فلش‌کارت') {
    childCustomerStep.set(stepKey, 'awaiting_fc_add');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🧠 روی کارت و پشت کارت را با | بفرستید:\n<code>کلمه | معنی</code>', parse_mode: 'HTML' });
    return;
  }

  if (text === '🧠 مرور کارت‌های امروز') {
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🧠 برای شروع مرور فلش‌کارت‌های امروز روی دکمه زیر بزنید:',
      reply_markup: { inline_keyboard: [[{ text: '🧠 نمایش کارت تصادفی لایتنر', callback_data: 'cmenu:fc_review', style: 'primary' }]] },
    });
    return;
  }

  if (text === '🤫 ساخت نجوای محرمانه جدید') {
    childCustomerStep.set(stepKey, 'awaiting_whisper_input');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🤫 بفرستید: <code>@username | پیام محرمانه</code>', parse_mode: 'HTML' });
    return;
  }

  if (text === '📬 نجواهای ارسالی من') {
    const list = db.prepare(`SELECT id, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'whisper' AND key_name = ? ORDER BY created_at DESC LIMIT 10`).all(botId, tgId) as Array<{ id: string; meta_json: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: list.length === 0 ? '📬 هنوز نجوایی نساخته‌اید.' : list.map((w, i) => `${i + 1}. https://t.me/${bot.bot_username}?start=whisper_${w.id}`).join('\n'),
    });
    return;
  }

  if (text === '🤝 ثبت معامله امن جدید') {
    childCustomerStep.set(stepKey, 'awaiting_escrow_input');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🤝 بفرستید: <code>موضوع معامله | مبلغ | شرایط</code>', parse_mode: 'HTML' });
    return;
  }

  if (text === '🔍 پیگیری کد معامله') {
    const list = db.prepare(`SELECT id, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'escrow' ORDER BY created_at DESC LIMIT 10`).all(botId) as Array<{ id: string; content_text: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: list.length === 0 ? '🔍 هنوز معامله‌ای ثبت نشده است.' : list.map((e, i) => `${i + 1}. <code>${e.id}</code> — ${e.content_text}`).join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '🎟 دریافت بلیط رویداد با QR') {
    const events = db.prepare(`SELECT id, key_name FROM bot_assets WHERE bot_id = ? AND asset_type = 'event' ORDER BY created_at DESC LIMIT 10`).all(botId) as Array<{ id: string; key_name: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: events.length === 0 ? '🎟 هنوز رویدادی ثبت نشده است.' : '🎟 رویداد مورد نظر را برای صدور بلیط QR انتخاب کنید:',
      reply_markup: { inline_keyboard: events.map((ev) => [{ text: `🎟 ${ev.key_name}`, callback_data: `cmenu:event_join:${ev.id}`, style: 'success' as TgButtonStyle }]) },
    });
    return;
  }

  if (text === '🎫 بلیط‌های من') {
    const my = db.prepare(`SELECT content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'event_ticket' AND key_name = ? ORDER BY created_at DESC LIMIT 10`).all(botId, tgId) as Array<{ content_text: string }>;
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: my.length === 0 ? '🎫 هنوز بلیطی ندارید.' : my.map((t, i) => `${i + 1}. ${t.content_text}`).join('\n') });
    return;
  }

  if (text === '➕ ساخت رویداد جدید' && isAdmin) {
    childCustomerStep.set(stepKey, 'adm_event_add');
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🎟 بفرستید: <code>عنوان رویداد | تاریخ و مکان</code>', parse_mode: 'HTML' });
    return;
  }

  if (text === '🎓 فهرست مطالب و دروس آموزشی') {
    const lessons = db.prepare(`SELECT id, key_name FROM bot_assets WHERE bot_id = ? AND asset_type = 'tutorial_lesson' ORDER BY created_at DESC LIMIT 15`).all(botId) as Array<{ id: string; key_name: string }>;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: lessons.length === 0 ? '🎓 هنوز مطلب آموزشی ثبت نشده است.' : `🎓 <b>فهرست مطالب آموزشی (${lessons.length}):</b>`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: lessons.map((l) => [{ text: `📘 ${l.key_name}`, callback_data: `cmenu:edu_read:${l.id}`, style: 'primary' as TgButtonStyle }]) },
    });
    return;
  }

  if ((text === '📚 مرکز آموزشی و نشر شیشه‌ای (رنگی)' || text === '📚 استودیو کانال آموزشی (رنگی)') && isAdmin) {
    const panel = buildStudioPanelPayload(getStudioDraft(stepKey, settings), bot.shop_name, botId);
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
    return;
  }

  if (text === '➕ ساخت درس با دکمه ورود به کانال' && isAdmin) {
    childCustomerStep.set(stepKey, 'adm_studio_edu');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📚 بفرستید:\n<code>عنوان درس | متن کامل آموزش | توضیحات تکمیلی | #تگ</code>',
      parse_mode: 'HTML',
    });
    return;
  }

  if (text === '☁️ وضعیت ورکر کلودفلر و دامنه') {
    const workerUrl = getSavedCloudflareWorkerUrl();
    const customDomain = getSetting('cloudflare_custom_domain', DEFAULT_CUSTOM_DOMAIN);
    const publicOpen = getPublicSiteUrl();
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `☁️ دامنه: <code>https://${customDomain}</code>\n🌍 سایت عمومی: <code>${publicOpen}</code>\n⚙️ ورکر: <code>${workerUrl || 'آماده اتصال'}</code>`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🌐 ورود فوری به سایت (باز برای همه)', url: publicOpen, style: 'success' }]] },
    });
    return;
  }

  if (text === '🧩 اجرای ربات تخصصی انتخاب‌شده' || text === '📚 فهرست ابزارهای این ربات') {
    const bp = settings.blueprint_id ? getBlueprintById(String(settings.blueprint_id)) : undefined;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: bp ? `${getBlueprintIcon(bp.categoryId)} <b>${bp.title}</b> (${bp.categoryTitle})\n${bp.desc}\n\n🛠 ماژول‌ها:\n` + bp.actionLabels.map((m, i) => `${i + 1}. ${m}`).join('\n') : '🧩 قالب تخصصی آماده است!',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '▶️ اجرای دستیار تخصصی', callback_data: 'cmenu:bp_run', style: 'success' }]] },
    });
    return;
  }

  if (text === '👨‍🔧 پنل مدیریت ربات' && isAdmin) {
    childCustomerStep.set(stepKey, 'home');
    childAdminDraft.delete(stepKey);
    const custCount = (db.prepare(`SELECT COUNT(*) as c FROM bot_customers WHERE bot_id = ?`).get(botId) as { c: number }).c;
    const ordCount = (db.prepare(`SELECT COUNT(*) as c FROM bot_orders WHERE bot_id = ?`).get(botId) as { c: number }).c;
    const revSum = (
      db.prepare(`SELECT COALESCE(SUM(price_toman), 0) as s FROM bot_orders WHERE bot_id = ?`).get(botId) as { s: number }
    ).s;
    const pendingPay = (
      db.prepare(`SELECT COUNT(*) as c FROM bot_payments WHERE bot_id = ? AND status = 'pending'`).get(botId) as { c: number }
    ).c;
    const openTickets = (
      db.prepare(`SELECT COUNT(*) as c FROM bot_tickets WHERE bot_id = ? AND status != 'closed'`).get(botId) as { c: number }
    ).c;
    const panelCount = (db.prepare(`SELECT COUNT(*) as c FROM bot_panels WHERE bot_id = ?`).get(botId) as { c: number }).c;
    const prodCount = (db.prepare(`SELECT COUNT(*) as c FROM bot_products WHERE bot_id = ?`).get(botId) as { c: number }).c;
    const sitePanelsUrl = buildAuthedSiteUrl(tgId, { page: 'bots', botId, tab: 'panels' });
    const miniAppPanelsUrl = buildSiteUrl({ miniapp: botId, tab: 'panels' });
    const isBotOnline = bot.status === 'active';

    const admRows: TgInlineButton[][] = [];
    admRows.push([
      { text: '📊 آمار ربات', callback_data: 'adm_hub:stats', style: 'primary' },
      ...(effFlags.vpnOn
        ? [{ text: '🖥 مدیریت پنل‌های VPN', callback_data: 'adm_hub:panels', style: 'primary' as TgButtonStyle }]
        : []),
    ]);
    const admManageRow: TgInlineButton[] = [];
    if (effFlags.vpnOn) {
      admManageRow.push({ text: '🛍 مدیریت محصولات', callback_data: 'adm_hub:products', style: 'success' });
      admManageRow.push({ text: '📋 آخرین سفارش‌ها', callback_data: 'adm_hub:orders', style: 'primary' });
    }
    if (effFlags.proxyOn) admManageRow.push({ text: '⚡ مدیریت پروکسی‌ها', callback_data: 'adm_hub:proxies', style: 'success' });
    if (botMode === 'channel_post_studio') admManageRow.push({ text: '👑 مرکز نشر شیشه‌ای', callback_data: 'cmenu:studio_home', style: 'success' });
    if (botMode === 'telegram_self_bot') admManageRow.push({ text: '⚡ کنترل سلف‌بات پمپ‌نت', callback_data: 'cmenu:self_panel', style: 'danger' });
    if (botMode === 'event_rsvp_ticket') admManageRow.push({ text: '➕ افزودن رویداد جدید', callback_data: 'cmenu:event_add', style: 'success' });
    if (botMode === 'file_uploader') admManageRow.push({ text: '📤 آپلود فایل جدید', callback_data: 'cmenu:file_upload', style: 'success' });
    if (botMode === 'channel_manager') admManageRow.push({ text: '📣 ارسال پست به کانال', callback_data: 'cmenu:post_channel', style: 'success' });
    if (botMode === 'auto_responder') admManageRow.push({ text: '➕ مدیریت پاسخ خودکار', callback_data: 'cmenu:ar_manage', style: 'success' });
    if (botMode === 'group_guard') admManageRow.push({ text: '⚙️ تنظیم قوانین گروه', callback_data: 'adm_set:rules_text', style: 'success' });
    if (botMode === 'music_audio') admManageRow.push({ text: '🎵 افزودن موزیک', callback_data: 'cmenu:music_add', style: 'success' });
    if (botMode === 'movie_series') admManageRow.push({ text: '🎬 افزودن فیلم/ویدیو', callback_data: 'cmenu:movie_add', style: 'success' });
    if (botMode === 'poll_voting') admManageRow.push({ text: '📊 ساخت نظرسنجی', callback_data: 'cmenu:poll_create', style: 'success' });
    if (botMode === 'restaurant_menu') admManageRow.push({ text: '🍕 افزودن آیتم منو', callback_data: 'cmenu:menu_add', style: 'success' });
    if (botMode === 'realestate_hub') admManageRow.push({ text: '🏠 افزودن آگهی ملک', callback_data: 'cmenu:estate_add', style: 'success' });
    if (botMode === 'news_rss') admManageRow.push({ text: '📰 انتشار خبر جدید', callback_data: 'cmenu:news_add', style: 'success' });
    if (botMode === 'edu_course_channel') admManageRow.push({ text: '📚 مرکز نشر آموزشی', callback_data: 'cmenu:studio_home', style: 'success' });
    if (botMode === 'cloudflare_worker_ops') admManageRow.push({ text: '☁️ وضعیت کلودفلر', callback_data: 'cmenu:cf_status', style: 'primary' });
    if (admManageRow.length > 0) admRows.push(admManageRow);
    admRows.push([
      ...(effFlags.vpnOn
        ? [{ text: '🎁 کدهای تخفیف', callback_data: 'adm_hub:discounts', style: 'primary' as TgButtonStyle }]
        : []),
      { text: '👥 مدیریت و جستجو کاربر', callback_data: 'adm_hub:users', style: 'primary' },
    ]);
    admRows.push([
      { text: `💵 رسیدهای در انتظار (${pendingPay})`, callback_data: 'adm_hub:payments', style: pendingPay > 0 ? 'danger' : 'success' },
      { text: `🎫 تیکت‌های باز (${openTickets})`, callback_data: 'adm_hub:tickets', style: openTickets > 0 ? 'danger' : 'primary' },
    ]);
    admRows.push([
      { text: '💰 تنظیمات فروشگاه و سایت', callback_data: 'adm_hub:shop', style: 'primary' },
      { text: '⚙️ قابلیت‌ها و جوین اجباری', callback_data: 'adm_hub:features', style: 'primary' },
    ]);
    admRows.push([
      { text: '👨‍🔧 مدیریت ادمین‌ها', callback_data: 'adm_hub:admins', style: 'primary' },
      { text: '🟢 قفل ۲۴/۷ (همیشه روشن)', callback_data: 'adm_feat_toggle:power_on', style: 'success' },
    ]);
    admRows.push([{ text: '📨 ارسال پیام همگانی به همه کاربران', callback_data: 'adm_hub:broadcast', style: 'success' }]);
    if (effFlags.vpnOn) {
      if (miniAppPanelsUrl.startsWith('https://')) {
        admRows.push([{ text: '📱 مدیریت پنل‌ها در مینی‌اپ', web_app: { url: miniAppPanelsUrl }, style: 'primary' }]);
      }
      if (sitePanelsUrl && !isPreviewOnlySiteUrl(sitePanelsUrl)) {
        admRows.push([{ text: '🌐 ورود مستقیم به بخش پنل‌ها در وب', url: sitePanelsUrl, style: 'primary' }]);
      }
    }
    admRows.push([{ text: '🏠 بازگشت به منوی شیشه‌ای ربات', callback_data: 'cmenu:home', style: 'danger' }]);

    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: [
        `👨‍🔧 پنل مدیریت ربات — @${bot.bot_username}`,
        `📡 دسترسی کاربران: ${isBotOnline ? '🟢 روشن برای همه' : '🔴 خاموش برای کاربران (دسترسی مالک باز است)'}`,
        '━━━━━━━━━━━━━━',
        `👥 کاربران: ${custCount} | 🛍 سفارش‌ها: ${ordCount}`,
        ...(effFlags.vpnOn ? [`🖥 پنل‌ها: ${panelCount} | 📦 محصولات: ${prodCount}`, `💰 مجموع فروش: ${revSum.toLocaleString('fa-IR')} تومان`] : []),
        `⏳ رسید در انتظار: ${pendingPay} | 🎫 تیکت باز: ${openTickets}`,
      ].join('\n'),
      reply_markup: { inline_keyboard: admRows },
    });
    return;
  }

  const currentStep = childCustomerStep.get(stepKey) || 'home';
  if (isAdmin && currentStep.startsWith('adm_')) {
    const draft = childAdminDraft.get(stepKey);

    if (currentStep === 'adm_panel_name' && draft) {
      childAdminDraft.set(stepKey, { ...draft, panelName: text });
      childCustomerStep.set(stepKey, 'adm_panel_url');
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '🌐 آدرس کامل پنل را بفرستید (مثال: https://panel.domain.com:2053):',
      });
      return;
    }

    if (currentStep === 'adm_panel_url' && draft) {
      const checkUrl = await validateSafePanelUrl(text);
      if (!checkUrl.ok) {
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `❌ ${checkUrl.error}` });
        return;
      }
      childAdminDraft.set(stepKey, { ...draft, panelUrl: checkUrl.normalizedUrl });
      if (draft.panelType === 'remnawave' || draft.panelType === 'hiddify') {
        childCustomerStep.set(stepKey, 'adm_panel_secret');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text:
            draft.panelType === 'hiddify'
              ? '🔑 کلید API ادمین پنل Hiddify (Hiddify-API-Key) را ارسال کنید:'
              : '🔑 توکن Bearer API پنل Remnawave را ارسال کنید:',
        });
      } else {
        childCustomerStep.set(stepKey, 'adm_panel_user');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '👤 نام کاربری ادمین پنل را ارسال کنید:' });
      }
      return;
    }

    if (currentStep === 'adm_panel_user' && draft) {
      childAdminDraft.set(stepKey, { ...draft, panelUser: text });
      if (draft.panelType === 'xui') {
        childCustomerStep.set(stepKey, 'adm_panel_inbound');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔢 شناسه Inbound پنل 3x-ui را ارسال کنید (معمولاً عدد 1):',
        });
      } else {
        childCustomerStep.set(stepKey, 'adm_panel_secret');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🔑 رمز عبور (یا API Key) پنل را ارسال کنید:' });
      }
      return;
    }

    if (currentStep === 'adm_panel_inbound' && draft) {
      const inboundVal = String(Math.max(1, Number.parseInt(text, 10) || 1));
      childAdminDraft.set(stepKey, { ...draft, panelInbound: inboundVal });
      childCustomerStep.set(stepKey, 'adm_panel_secret');
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🔑 رمز عبور پنل 3x-ui را ارسال کنید:' });
      return;
    }

    if (currentStep === 'adm_panel_secret' && draft && draft.panelType && draft.panelUrl && draft.panelName) {
      childCustomerStep.set(stepKey, 'home');
      childAdminDraft.delete(stepKey);
      const panelId = crypto.randomUUID();
      const inboundVal = draft.panelInbound || '1';
      const chk = await testVpnPanelConnection({
        id: panelId,
        name_panel: draft.panelName,
        panel_type: draft.panelType,
        url_panel: draft.panelUrl,
        username_panel: draft.panelUser || '',
        secret: text,
        auth_mode: 'password',
        inbound_id: inboundVal,
      });
      db.prepare(
        `INSERT INTO bot_panels (id, bot_id, owner_user_id, code_panel, name_panel, panel_type, url_panel, username_panel, secret_encrypted, auth_mode, inbound_id, status, last_check_status, last_check_message, last_checked_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'password', ?, 'active', ?, ?, ?, ?)`
      ).run(
        panelId,
        botId,
        bot.owner_user_id,
        `pnl_${Date.now().toString().slice(-6)}`,
        draft.panelName,
        draft.panelType,
        draft.panelUrl,
        draft.panelUser || '',
        encryptSecret(text),
        inboundVal,
        chk.ok ? 'connected' : 'error',
        chk.message,
        new Date().toISOString(),
        new Date().toISOString()
      );
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ پنل «${draft.panelName}» ذخیره شد.\nوضعیت اتصال زنده: ${chk.ok ? '🟢 متصل' : '⚠️ خطا'}\n${chk.message}`,
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }

    if (currentStep === 'adm_prod_input') {
      childCustomerStep.set(stepKey, 'home');
      const parts = text.split('|').map((s) => s.trim());
      if (parts.length < 4) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ فرمت نادرست است. مثال: آلمان ۳۰ گیگ | 30 | 30 | 95000 | 0 | آلمان',
        });
        return;
      }
      const [name, volStr, daysStr, priceStr, testStr, catStr] = parts;
      const category = catStr || 'عمومی';
      const defaultPanel = db
        .prepare(`SELECT id FROM bot_panels WHERE bot_id = ? AND status = 'active' LIMIT 1`)
        .get(botId) as { id: string } | undefined;
      db.prepare(
        `INSERT INTO bot_products (id, bot_id, code_product, name_product, category, panel_id, price_toman, volume_gb, duration_days, is_test_account, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
      ).run(
        crypto.randomUUID(),
        botId,
        `prd_${Date.now().toString().slice(-6)}`,
        name,
        category,
        defaultPanel?.id || null,
        Math.max(0, Number.parseInt(priceStr, 10) || 0),
        Math.max(1, Number.parseInt(volStr, 10) || 30),
        Math.max(1, Number.parseInt(daysStr, 10) || 30),
        testStr === '1' ? 1 : 0,
        new Date().toISOString()
      );
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ محصول «${name}» در دسته «${category}» ثبت و ${defaultPanel ? 'به اولین پنل متصل شد' : 'آماده اتصال به پنل است'}.`,
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }

    if (currentStep === 'adm_cust_setbal_val' && draft?.targetId) {
      childCustomerStep.set(stepKey, 'home');
      childAdminDraft.delete(stepKey);
      const nextBal = Math.max(0, Number.parseInt(text.replace(/,/g, ''), 10) || 0);
      db.prepare(`UPDATE bot_customers SET balance_toman = ? WHERE id = ? AND bot_id = ?`).run(nextBal, draft.targetId, botId);
      const cust = db.prepare(`SELECT telegram_id, first_name FROM bot_customers WHERE id = ? AND bot_id = ?`).get(draft.targetId, botId) as
        | { telegram_id: string; first_name: string }
        | undefined;
      if (cust) {
        void telegramApi(token, 'sendMessage', {
          chat_id: cust.telegram_id,
          text: `💳 موجودی کیف پول شما در ${bot.shop_name} توسط مدیریت به ${nextBal.toLocaleString('fa-IR')} تومان تنظیم شد.`,
        });
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ موجودی کاربر ${cust?.first_name || draft.targetId} به ${nextBal.toLocaleString('fa-IR')} تومان تنظیم شد.`,
      });
      return;
    }

    if (currentStep === 'adm_cust_msg_val' && draft?.targetId) {
      childCustomerStep.set(stepKey, 'home');
      childAdminDraft.delete(stepKey);
      const cust = db.prepare(`SELECT telegram_id, first_name FROM bot_customers WHERE id = ? AND bot_id = ?`).get(draft.targetId, botId) as
        | { telegram_id: string; first_name: string }
        | undefined;
      if (cust) {
        const res = await telegramApi(token, 'sendMessage', {
          chat_id: cust.telegram_id,
          text: `📩 پیام مدیریت ${bot.shop_name}:\n\n${text}`,
        });
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: res.ok ? `✅ پیام با موفقیت برای ${cust.first_name || cust.telegram_id} ارسال شد.` : '❌ ارسال پیام ناموفق بود.',
        });
      }
      return;
    }

    if (currentStep === 'adm_user_search_q') {
      childCustomerStep.set(stepKey, 'home');
      const cleanQ = text.replace(/^@/, '').trim();
      const found = db
        .prepare(`SELECT * FROM bot_customers WHERE bot_id = ? AND (telegram_id = ? OR LOWER(username) = LOWER(?)) LIMIT 1`)
        .get(botId, cleanQ, cleanQ) as
        | {
            id: string;
            telegram_id: string;
            username: string;
            first_name: string;
            balance_toman: number;
            is_agent: number;
            agent_discount_pct: number;
            status: string;
          }
        | undefined;
      if (!found) {
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ کاربری با این مشخصات یافت نشد.' });
        return;
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `👤 ${found.first_name || 'کاربر'} (${found.telegram_id})\n💰 موجودی: ${found.balance_toman.toLocaleString('fa-IR')} ت\nوضعیت: ${found.status}`,
        reply_markup: {
          inline_keyboard: [
            [
              { text: '➕ ۵۰,۰۰۰ ت', callback_data: `adm_cust_bal:${found.id}:50000` },
              { text: '➖ ۵۰,۰۰۰ ت', callback_data: `adm_cust_bal:${found.id}:-50000` },
            ],
            [
              { text: found.is_agent ? 'لغو نمایندگی' : '🌟 نماینده (۲۰٪)', callback_data: `adm_cust_agent:${found.id}` },
              { text: found.status === 'active' ? '🚫 مسدود' : '✅ رفع مسدودی', callback_data: `adm_cust_ban:${found.id}` },
            ],
          ],
        },
      });
      return;
    }

    if (currentStep === 'adm_ticket_msg' && draft?.targetId) {
      childCustomerStep.set(stepKey, 'home');
      childAdminDraft.delete(stepKey);
      const t = db.prepare(`SELECT * FROM bot_tickets WHERE id = ? AND bot_id = ?`).get(draft.targetId, botId) as
        | { id: string; customer_id: string | null; messages_json: string }
        | undefined;
      if (t) {
        const msgs = JSON.parse(t.messages_json || '[]') as Array<Record<string, unknown>>;
        const now = new Date().toISOString();
        msgs.push({ sender: 'admin', text, created_at: now });
        db.prepare(`UPDATE bot_tickets SET messages_json = ?, status = 'closed', updated_at = ? WHERE id = ?`).run(
          JSON.stringify(msgs),
          now,
          t.id
        );
        if (t.customer_id) {
          const cust = db.prepare(`SELECT telegram_id FROM bot_customers WHERE id = ?`).get(t.customer_id) as
            | { telegram_id: string }
            | undefined;
          if (cust) {
            await telegramApi(token, 'sendMessage', {
              chat_id: cust.telegram_id,
              text: `📩 پاسخ پشتیبانی @${bot.bot_username}:\n\n${text}`,
            });
          }
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '✅ پاسخ تیکت با موفقیت به کاربر ارسال شد.',
          reply_markup: {
            inline_keyboard: [
              [{ text: '📋 لیست تیکت‌های باز', callback_data: 'adm_hub:tickets', style: 'primary' }],
              [{ text: '🏠 منوی اصلی', callback_data: 'cmenu:home', style: 'danger' }],
            ],
          },
        });
      }
      return;
    }

    if (currentStep === 'adm_disc_input') {
      childCustomerStep.set(stepKey, 'home');
      const [codeRaw, pctRaw, usesRaw] = text.split(/\s+/);
      const code = (codeRaw || '').toUpperCase();
      if (code.length < 3) {
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ کد تخفیف باید حداقل ۳ کاراکتر باشد.' });
        return;
      }
      try {
        db.prepare(
          `INSERT INTO bot_discounts (id, bot_id, code, discount_percent, max_uses, used_count, status, created_at)
           VALUES (?, ?, ?, ?, ?, 0, 'active', ?)`
        ).run(
          crypto.randomUUID(),
          botId,
          code,
          Math.min(100, Math.max(1, Number.parseInt(pctRaw || '15', 10) || 15)),
          Math.max(1, Number.parseInt(usesRaw || '50', 10) || 50),
          new Date().toISOString()
        );
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `✅ کد تخفیف ${code} ایجاد شد.` });
      } catch {
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ این کد تخفیف قبلاً ثبت شده است.' });
      }
      return;
    }

    if (currentStep === 'adm_proxy_input') {
      childCustomerStep.set(stepKey, 'home');
      const parsed = parseProxyEntries(text);
      if (parsed.length === 0) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ هیچ پروکسی معتبری پیدا نشد. فرمت صحیح:\nhttps://t.me/proxy?server=1.2.3.4&port=443&secret=ee...',
        });
        return;
      }
      const prev = Array.isArray(settings.proxies) ? (settings.proxies as BotProxyItem[]) : [];
      const nextProxies = [...prev, ...parsed].slice(-50);
      const nextSettings = { ...settings, proxies: nextProxies };
      db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
        JSON.stringify(nextSettings),
        new Date().toISOString(),
        botId
      );
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ ${parsed.length} پروکسی جدید اضافه و در منوی شیشه‌ای ربات فعال شد (مجموع: ${nextProxies.length}).`,
        reply_markup: getChildGlassMainKeyboard(botId, isAdmin, nextSettings, tgId),
      });
      return;
    }

    if (currentStep === 'adm_forced_add_input') {
      childCustomerStep.set(stepKey, 'home');
      const prevRaw = String(settings.forced_channel || '').trim();
      const merged =
        text === 'حذف' || text.toLowerCase() === 'off' || text === '-'
          ? []
          : parseForcedChannels(`${prevRaw}\n${text}`);
      const serialized = serializeForcedChannels(merged);
      const nextSettings = { ...settings, forced_channel: serialized };
      db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
        JSON.stringify(nextSettings),
        new Date().toISOString(),
        botId
      );
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: serialized
          ? `✅ کانال(های) عضویت اجباری ذخیره شد (${merged.length} کانال فعال):\n${merged.map((e, i) => `${i + 1}. ${e.displayLabel}`).join('\n')}`
          : '✅ عضویت اجباری غیرفعال شد.',
      });
      return;
    }

    if (currentStep.startsWith('adm_set_val:')) {
      childCustomerStep.set(stepKey, 'home');
      const field = currentStep.split(':')[1];
      const nextSettings = { ...settings };
      if (field === 'referral_bonus_toman' || field === 'extra_gb_price_toman') {
        nextSettings[field] = Math.max(0, Number.parseInt(text.replace(/,/g, ''), 10) || 0);
      } else if (field === 'website_url') {
        if (text === 'حذف' || text.toLowerCase() === 'off' || text === '-') {
          nextSettings[field] = '';
        } else {
          const cleanSite = sanitizeWebsiteUrl(text);
          if (!cleanSite) {
            await telegramApi(token, 'sendMessage', {
              chat_id: chatId,
              text: '❌ آدرس سایت نامعتبر است. لطفاً با https:// یا دامنه معتبر ارسال کنید (یا کلمه «حذف» را بفرستید):',
            });
            return;
          }
          nextSettings[field] = cleanSite;
        }
      } else if (field === 'forced_channel' && (text === 'حذف' || text === 'off' || text === '-')) {
        nextSettings[field] = '';
      } else {
        nextSettings[field] = text;
      }
      db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
        JSON.stringify(nextSettings),
        new Date().toISOString(),
        botId
      );
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ تنظیم «${field}» ذخیره شد و منوی ربات بروزرسانی گردید.`,
        reply_markup: getChildGlassMainKeyboard(botId, isAdmin, nextSettings, tgId),
      });
      return;
    }

    if (currentStep === 'adm_broadcast_msg') {
      childCustomerStep.set(stepKey, 'home');
      const targets = db
        .prepare(`SELECT telegram_id FROM bot_customers WHERE bot_id = ? AND status = 'active'`)
        .all(botId) as Array<{ telegram_id: string }>;
      let okCount = 0;
      let failCount = 0;
      for (const t of targets) {
        const sendRes = await telegramApi(token, 'sendMessage', {
          chat_id: t.telegram_id,
          text: `📣 پیام مدیریت ${bot.shop_name}:\n\n${text}`,
        });
        if (sendRes.ok) okCount += 1;
        else failCount += 1;
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `📨 ارسال همگانی تکمیل شد:\n✅ موفق: ${okCount}\n❌ ناموفق: ${failCount}`,
      });
      return;
    }

    if (currentStep === 'adm_admin_manage') {
      childCustomerStep.set(stepKey, 'home');
      const nextSet = new Set(adminIds);
      if (/^\+\d{5,15}$/.test(text)) {
        nextSet.add(text.slice(1));
      } else if (/^-\d{5,15}$/.test(text)) {
        const rem = text.slice(1);
        if (rem !== tgId) nextSet.delete(rem);
      } else {
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ فرمت اشتباه است. مثال: +123456789 یا -123456789' });
        return;
      }
      db.prepare(`UPDATE bots SET admin_telegram_ids_json = ?, updated_at = ? WHERE id = ?`).run(
        JSON.stringify(Array.from(nextSet)),
        new Date().toISOString(),
        botId
      );
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ لیست ادمین‌های ربات به‌روزرسانی شد:\n${Array.from(nextSet).join(', ')}`,
      });
      return;
    }

    if (currentStep === 'adm_file_add') {
      childCustomerStep.set(stepKey, 'home');
      const assetId = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
      const mediaType = msg.document
        ? 'document'
        : msg.video
        ? 'video'
        : msg.audio
        ? 'audio'
        : largestPhoto
        ? 'photo'
        : 'text';
      const fileId =
        msg.document?.file_id || msg.video?.file_id || msg.audio?.file_id || largestPhoto?.file_id || '';
      const keyName =
        msg.document?.file_name ||
        msg.video?.file_name ||
        msg.audio?.title ||
        (text ? text.split('\n')[0].slice(0, 48) : `فایل ${new Date().toLocaleTimeString('fa-IR')}`);
      db.prepare(
        `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
         VALUES (?, ?, 'file', ?, ?, ?, ?)`
      ).run(
        assetId,
        botId,
        keyName,
        text.slice(0, 2000),
        JSON.stringify({ mediaType, fileId }),
        new Date().toISOString()
      );
      const deepLink = `https://t.me/${bot.bot_username}?start=file_${assetId}`;
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ <b>فایل با موفقیت ذخیره شد!</b>\n\n🔗 لینک اختصاصی دریافت با قفل عضویت اجباری:\n<code>${deepLink}</code>`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '📥 تست دریافت فایل', url: deepLink, style: 'success' }],
            [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
          ],
        },
      });
      return;
    }

    if (currentStep === 'adm_chan_post') {
      childCustomerStep.set(stepKey, 'home');
      const parts = text.split('|').map((s) => s.trim());
      if (parts.length < 2 || !parts[0]) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ فرمت نادرست است. مثال: <code>@mychannel | سلام کاربران عزیز!</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      const [chanTarget, postBody, btnLabel, btnUrl] = parts;
      const sendPayload: Record<string, unknown> = {
        chat_id: chanTarget,
        text: postBody,
        parse_mode: 'HTML',
      };
      if (btnLabel && btnUrl && /^https?:\/\//i.test(btnUrl)) {
        sendPayload.reply_markup = {
          inline_keyboard: [[{ text: btnLabel, url: btnUrl, style: 'success' }]],
        };
      }
      const chanRes = await telegramApi(token, 'sendMessage', sendPayload);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: chanRes.ok
          ? `✅ پست شیشه‌ای با موفقیت در کانال ${chanTarget} منتشر شد!`
          : `❌ خطا در ارسال پست: ${chanRes.description || 'مطمئن شوید ربات در کانال ادمین است.'}`,
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }

    if (currentStep === 'adm_ar_manage') {
      childCustomerStep.set(stepKey, 'home');
      const parts = text.split('|').map((s) => s.trim());
      if (parts.length < 2 || !parts[0] || !parts[1]) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ فرمت نادرست است. مثال: <code>قیمت | لیست قیمت در منوی اصلی موجود است.</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      if (parts[0] === 'حذف') {
        const del = db
          .prepare(`DELETE FROM bot_assets WHERE bot_id = ? AND asset_type = 'auto_reply' AND LOWER(key_name) = LOWER(?)`)
          .run(botId, parts[1]);
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: del.changes > 0 ? `🗑 پاسخ خودکار برای «${parts[1]}» حذف شد.` : '❌ چنین کلمه کلیدی یافت نشد.',
        });
        return;
      }
      db.prepare(`DELETE FROM bot_assets WHERE bot_id = ? AND asset_type = 'auto_reply' AND LOWER(key_name) = LOWER(?)`).run(
        botId,
        parts[0]
      );
      db.prepare(
        `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
         VALUES (?, ?, 'auto_reply', ?, ?, '{}', ?)`
      ).run(crypto.randomUUID(), botId, parts[0], parts[1], new Date().toISOString());
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ پاسخ خودکار ثبت شد!\nهر کاربری کلمه «${parts[0]}» را ارسال کند، پاسخ شما فوراً ارسال می‌شود.`,
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }

    if (currentStep === 'adm_studio_channel') {
      const fwdChat = msg.forward_from_chat || msg.forward_origin?.chat;
      let targetChan = '';
      let targetTitle = '';
      if (fwdChat && fwdChat.id) {
        targetChan = fwdChat.username ? `@${fwdChat.username}` : String(fwdChat.id);
        targetTitle = fwdChat.title || targetChan;
      } else {
        const cleaned = text
          .trim()
          .replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, '@')
          .replace(/\/+$/, '');
        if (/^-100\d{5,}$/.test(cleaned) || /^-\d{5,}$/.test(cleaned)) {
          targetChan = cleaned;
        } else if (/^@?[A-Za-z][A-Za-z0-9_]{3,31}$/.test(cleaned)) {
          targetChan = cleaned.startsWith('@') ? cleaned : `@${cleaned}`;
        }
      }
      if (!targetChan) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ آیدی یا کانال معتبر نیست.\nمثال: <code>@mychannel</code> یا <code>https://t.me/mychannel</code> یا یک پیام از کانال خود را فوروارد کنید.',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]] },
        });
        return;
      }
      childCustomerStep.set(stepKey, 'home');
      const chatRes = await telegramApi<{ id: number; title?: string; username?: string }>(token, 'getChat', { chat_id: targetChan });
      if (chatRes.ok && chatRes.result) {
        targetTitle = chatRes.result.title || targetTitle || targetChan;
        if (chatRes.result.username) {
          targetChan = `@${chatRes.result.username}`;
        } else {
          targetChan = String(chatRes.result.id);
        }
      }
      const draft = getStudioDraft(stepKey, settings);
      draft.channelId = targetChan;
      draft.channelTitle = targetTitle;
      const nextSettings = {
        ...settings,
        studio_default_channel: targetChan,
        studio_default_channel_title: targetTitle,
      };
      db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
        JSON.stringify(nextSettings),
        new Date().toISOString(),
        botId
      );
      db.prepare(`DELETE FROM bot_assets WHERE bot_id = ? AND asset_type = 'managed_channel' AND key_name = ?`).run(botId, targetChan);
      db.prepare(
        `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
         VALUES (?, ?, 'managed_channel', ?, ?, '{}', ?)`
      ).run(crypto.randomUUID(), botId, targetChan, targetTitle, new Date().toISOString());

      const adminNote =
        chatRes.ok
          ? `✅ کانال <b>${targetTitle || targetChan}</b> متصل و ذخیره شد!`
          : `⚠️ کانال <code>${targetChan}</code> ذخیره شد، اما ربات هنوز نتوانست آن را بخواند (${chatRes.description || 'مطمئن شوید ربات در کانال ادمین است'}).`;
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `${adminNote}\n\n${panel.text}`,
        parse_mode: 'HTML',
        reply_markup: panel.reply_markup,
      });
      return;
    }

    if (currentStep === 'adm_studio_media') {
      childCustomerStep.set(stepKey, 'home');
      const draft = getStudioDraft(stepKey, settings);
      if (largestPhoto) {
        draft.mediaType = 'photo';
        draft.fileId = largestPhoto.file_id;
      } else if (msg.video) {
        draft.mediaType = 'video';
        draft.fileId = msg.video.file_id;
      } else if (msg.video_note) {
        draft.mediaType = 'video_note';
        draft.fileId = msg.video_note.file_id;
      } else if (msg.animation) {
        draft.mediaType = 'animation';
        draft.fileId = msg.animation.file_id;
      } else if (msg.audio) {
        draft.mediaType = 'audio';
        draft.fileId = msg.audio.file_id;
      } else if (msg.voice) {
        draft.mediaType = 'voice';
        draft.fileId = msg.voice.file_id;
      } else if (msg.sticker) {
        draft.mediaType = 'sticker';
        draft.fileId = msg.sticker.file_id;
      } else if (msg.document) {
        draft.mediaType = 'document';
        draft.fileId = msg.document.file_id;
      } else {
        draft.mediaType = 'text';
        draft.fileId = '';
      }
      if (text) draft.caption = text;
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
      return;
    }

    if (currentStep === 'adm_studio_clone') {
      childCustomerStep.set(stepKey, 'home');
      const draft = getStudioDraft(stepKey, settings);
      if (largestPhoto) {
        draft.mediaType = 'photo';
        draft.fileId = largestPhoto.file_id;
      } else if (msg.video) {
        draft.mediaType = 'video';
        draft.fileId = msg.video.file_id;
      } else if (msg.video_note) {
        draft.mediaType = 'video_note';
        draft.fileId = msg.video_note.file_id;
      } else if (msg.animation) {
        draft.mediaType = 'animation';
        draft.fileId = msg.animation.file_id;
      } else if (msg.audio) {
        draft.mediaType = 'audio';
        draft.fileId = msg.audio.file_id;
      } else if (msg.voice) {
        draft.mediaType = 'voice';
        draft.fileId = msg.voice.file_id;
      } else if (msg.sticker) {
        draft.mediaType = 'sticker';
        draft.fileId = msg.sticker.file_id;
      } else if (msg.document) {
        draft.mediaType = 'document';
        draft.fileId = msg.document.file_id;
      } else {
        draft.mediaType = 'text';
        draft.fileId = '';
      }
      if (text) draft.caption = text;
      if (msg.reply_markup?.inline_keyboard?.length) {
        const clonedBtns: StudioButtonItem[] = [];
        msg.reply_markup.inline_keyboard.forEach((row, rIdx) => {
          row.forEach((btn) => {
            if (btn.url) {
              const btnColor: StudioButtonColor =
                btn.style === 'primary' || btn.style === 'success' || btn.style === 'danger'
                  ? btn.style
                  : clonedBtns.length % 3 === 0
                  ? 'primary'
                  : clonedBtns.length % 3 === 1
                  ? 'success'
                  : 'danger';
              clonedBtns.push({ text: btn.text.slice(0, 64), url: btn.url, color: btnColor, type: 'url', row: rIdx });
            }
          });
        });
        if (clonedBtns.length > 0) {
          draft.buttons = clonedBtns;
          draft.layout = 'custom';
        }
      }
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `📥 <b>پست با موفقیت وارد مرکز نشر شد!</b>\nحالا می‌توانید دکمه‌های شیشه‌ای رنگی یا مات را اضافه و منتشر کنید:\n\n${panel.text}`,
        parse_mode: 'HTML',
        reply_markup: panel.reply_markup,
      });
      return;
    }

    if (currentStep === 'adm_studio_text') {
      childCustomerStep.set(stepKey, 'home');
      const draft = getStudioDraft(stepKey, settings);
      draft.caption = text;
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
      return;
    }

    if (currentStep === 'adm_studio_react_emojis') {
      childCustomerStep.set(stepKey, 'home');
      const draft = getStudioDraft(stepKey, settings);
      const tokens = text
        .split(/\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 1 && s.length <= 8)
        .slice(0, 5);
      if (tokens.length > 0) {
        draft.reactionEmojis = tokens;
        draft.reactionsEnabled = true;
      }
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
      return;
    }

    if (currentStep === 'adm_studio_send_other') {
      const fwdChat = msg.forward_from_chat || msg.forward_origin?.chat;
      const fwdUser = msg.forward_from || msg.forward_origin?.sender_user;
      let targetChan = '';
      let isDirectUserTarget = false;
      if (fwdChat && fwdChat.id) {
        targetChan = fwdChat.username ? `@${fwdChat.username}` : String(fwdChat.id);
      } else if (fwdUser && fwdUser.id) {
        targetChan = String(fwdUser.id);
        isDirectUserTarget = true;
      } else {
        const cleaned = text
          .trim()
          .replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, '@')
          .replace(/\/+$/, '');
        if (/^-100\d{5,}$/.test(cleaned) || /^-\d{5,}$/.test(cleaned)) {
          targetChan = cleaned;
        } else if (/^\d{5,15}$/.test(cleaned)) {
          targetChan = cleaned;
          isDirectUserTarget = true;
        } else if (/^@?[A-Za-z][A-Za-z0-9_]{3,31}$/.test(cleaned)) {
          targetChan = cleaned.startsWith('@') ? cleaned : `@${cleaned}`;
        }
      }
      if (!targetChan) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ آیدی کانال، گروه یا کاربر معتبر نیست.\nمثال: <code>@mychannel</code>، <code>-1001234567890</code>، آیدی عددی کاربر یا یک پیام از گپ/کانال/پیوی مقصد فوروارد کنید:',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]] },
        });
        return;
      }
      childCustomerStep.set(stepKey, 'home');
      const draft = getStudioDraft(stepKey, settings);
      const postAssetId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
      draft.lastPostAssetId = postAssetId;
      db.prepare(
        `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
         VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
      ).run(postAssetId, botId, targetChan, (draft.caption || 'پست شیشه‌ای').slice(0, 200), JSON.stringify({ draft, reactions: {} }), new Date().toISOString());

      const res = await sendStudioDraftMessage(token, targetChan, draft, postAssetId, {}, { withEffect: true });
      if (res.ok) {
        if (!isDirectUserTarget && draft.autoPin && res.result?.message_id) {
          void telegramApi(token, 'pinChatMessage', { chat_id: targetChan, message_id: res.result.message_id, disable_notification: true });
        }
        scheduleChannelPostAutoDelete(botId, targetChan, res.result?.message_id, draft.autoDeleteMinutes);
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: res.ok
          ? `✅ پست با تمام دکمه‌های شیشه‌ای در <code>${targetChan}</code> منتشر شد!`
          : `❌ خطا در ارسال مستقیم به <code>${targetChan}</code>: ${res.description || 'مطمئن شوید ربات در آن گپ/کانال عضو است یا کاربر قبلاً /start را زده است.'}\n\n💡 با دکمه «ارسال اینلاین به گپ/پیوی» زیر، حتی بدون عضویت ربات هم می‌توانید این پست را با دکمه‌های واقعی بفرستید!`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            ...(res.ok
              ? []
              : [
                  [
                    {
                      text: '🚀 انتخاب گپ/پیوی و ارسال اینلاین با دکمه',
                      switch_inline_query_chosen_chat: {
                        query: `post_${postAssetId}`,
                        allow_user_chats: true,
                        allow_bot_chats: true,
                        allow_group_chats: true,
                        allow_channel_chats: true,
                      },
                      style: 'success' as const,
                    },
                  ],
                ]),
            [{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }],
          ],
        },
      });
      return;
    }

    if (currentStep === 'adm_studio_repeat_custom') {
      const m = text.trim().match(/^(\d+)\s*([mr]?)$/i);
      const mins = m ? Number.parseInt(m[1], 10) : 0;
      const autoReplace = Boolean(m && m[2]?.toLowerCase() === 'r');
      if (!mins || mins < 5 || mins > 10080) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ عدد معتبر بین ۵ تا ۱۰۰۸۰ دقیقه وارد کنید (مثال: <code>45</code> یا <code>45r</code> برای جایگزین خودکار):',
          parse_mode: 'HTML',
        });
        return;
      }
      childCustomerStep.set(stepKey, 'home');
      const draft = getStudioDraft(stepKey, settings);
      if (!draft.channelId) {
        childCustomerStep.set(stepKey, 'adm_studio_channel');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📣 ابتدا کانال مقصد را تنظیم کنید:' });
        return;
      }
      const postAssetId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
      const firstRes = await sendStudioDraftMessage(token, draft.channelId, draft, postAssetId, {});
      if (!firstRes.ok) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `❌ خطا در ارسال اولیه به ${draft.channelId}: ${firstRes.description || 'مطمئن شوید ربات ادمین کانال است.'}`,
        });
        return;
      }
      db.prepare(
        `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
         VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
      ).run(postAssetId, botId, draft.channelId, (draft.caption || 'پست دائمی').slice(0, 200), JSON.stringify({ draft, reactions: {} }), new Date().toISOString());

      const recId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
      const nextRunAt = new Date(Date.now() + mins * 60 * 1000).toISOString();
      db.prepare(
        `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
         VALUES (?, ?, 'recurring_post', ?, ?, ?, ?)`
      ).run(
        recId,
        botId,
        draft.channelId,
        nextRunAt,
        JSON.stringify({
          draft: { ...draft },
          intervalMinutes: mins,
          autoReplace,
          lastMessageId: firstRes.result?.message_id || 0,
          runCount: 1,
          paused: false,
        }),
        new Date().toISOString()
      );
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `♻️✅ پست دائمی هر <b>${mins} دقیقه</b> (${autoReplace ? 'جایگزین خودکار' : 'ارسال جدید'}) در <code>${draft.channelId}</code> فعال شد!`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '📋 مدیریت پست‌های دائمی', callback_data: 'cmenu:studio_repeat_list', style: 'primary' }]] },
      });
      return;
    }

    if (currentStep === 'adm_studio_schedule') {
      const draft = getStudioDraft(stepKey, settings);
      const relMatch = text.trim().match(/^\+(\d+)\s*([mhd])$/i);
      let runAtMs: number | null = null;
      if (relMatch) {
        const val = Number.parseInt(relMatch[1], 10);
        const unit = relMatch[2].toLowerCase();
        const mult = unit === 'd' ? 86400000 : unit === 'h' ? 3600000 : 60000;
        runAtMs = Date.now() + val * mult;
      } else {
        const isoLike = text.trim().replace(' ', 'T');
        const parsed = Date.parse(isoLike.includes('+') || isoLike.endsWith('Z') ? isoLike : `${isoLike}:00+03:30`);
        if (!Number.isNaN(parsed)) {
          runAtMs = parsed;
        }
      }
      if (!runAtMs || runAtMs < Date.now() - 30000) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ فرمت زمان معتبر نیست یا زمان گذشته است. مثال: <code>+15m</code> یا <code>+2h</code> یا <code>2026-11-26 22:00</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      childCustomerStep.set(stepKey, 'home');
      const runAtIso = new Date(runAtMs).toISOString();
      db.prepare(
        `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
         VALUES (?, ?, 'scheduled_post', ?, ?, ?, ?)`
      ).run(crypto.randomUUID(), botId, draft.channelId, runAtIso, JSON.stringify({ draft }), new Date().toISOString());
      const faTime = new Date(runAtMs).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `⏰ <b>پست در صف زمان‌بندی ثبت شد!</b>\n📣 کانال: <code>${draft.channelId}</code>\n🕒 زمان انتشار خودکار: <b>${faTime}</b>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }]] },
      });
      return;
    }

    if (currentStep === 'adm_studio_poll') {
      const draft = getStudioDraft(stepKey, settings);
      const parts = text.split('|').map((s) => s.trim()).filter(Boolean);
      if (parts.length < 3 || !draft.channelId) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ حداقل ۱ سؤال و ۲ گزینه با | بفرستید:\n<code>بهترین قابلیت چیست؟ | سرعت | امکانات | قیمت</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      childCustomerStep.set(stepKey, 'home');
      const [question, ...options] = parts;
      const pollRes = await telegramApi(token, 'sendPoll', {
        chat_id: draft.channelId,
        question: question.slice(0, 300),
        options: options.slice(0, 10).map((o) => ({ text: o.slice(0, 100) })),
        is_anonymous: true,
      });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: pollRes.ok
          ? `✅ نظرسنجی در کانال <code>${draft.channelId}</code> منتشر شد!`
          : `❌ خطا در ارسال نظرسنجی: ${pollRes.description || 'دسترسی کافی نیست.'}`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🧰 بازگشت به ابزارهای کانال', callback_data: 'cmenu:studio_chan_tools', style: 'primary' }]] },
      });
      return;
    }

    if (currentStep === 'adm_studio_ai_text') {
      childCustomerStep.set(stepKey, 'home');
      const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
      const model = getSetting('ai_model', 'gemini-4-hydrogen');
      const aiRes = await runRealAiCompletion({
        provider,
        model,
        mode: 'assistant',
        prompt: `Write a clean, punchy, engaging Telegram channel post caption in Persian (with 2-4 relevant emojis and HTML <b> tags if helpful, max 450 chars) about:\n${text}`,
      });
      const draft = getStudioDraft(stepKey, settings);
      if (aiRes.ok && aiRes.text) {
        draft.caption = aiRes.text.trim();
      }
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: panel.text, parse_mode: 'HTML', reply_markup: panel.reply_markup });
      return;
    }

    if (currentStep === 'adm_studio_edu') {
      childCustomerStep.set(stepKey, 'home');
      const [eduTitle, eduBody, eduDesc, eduTags] = text.split('|').map((s) => s.trim());
      const draft = getStudioDraft(stepKey, settings);
      if (eduTitle) draft.eduTitle = eduTitle;
      if (eduBody) draft.caption = eduBody;
      else if (eduTitle && !eduBody) draft.caption = text;
      if (eduDesc) draft.eduDescription = eduDesc;
      if (eduTags) draft.eduTags = eduTags;
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ <b>مطلب آموزشی با عنوان، متن و توضیحات در پیش‌نویس ثبت شد!</b>\nمی‌توانید دکمه رنگی ورود فوری به کانال بزنید و در کانال منتشر کنید:\n\n${panel.text}`,
        parse_mode: 'HTML',
        reply_markup: panel.reply_markup,
      });
      return;
    }

    if (currentStep === 'adm_studio_typed_btn') {
      const kind = STUDIO_PENDING_BTN_KIND.get(stepKey) || 'copy';
      const draft = getStudioDraft(stepKey, settings);
      const parts = text.split('|').map((s) => s.trim()).filter(Boolean);
      const btnTitle = (parts[0] || '').slice(0, 64);
      const val = parts[1] || '';
      const color = normalizeStudioColorToken(parts[2], draft.buttons.length);
      if (!btnTitle || (kind !== 'inline' && !val)) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ فرمت کامل نیست. با علامت <code>|</code> عنوان و مقدار را بفرستید.\nمثال: <code>📋 کپی کد | POMP50 | green</code>',
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'cmenu:studio_btn_wizard', style: 'danger' }]] },
        });
        return;
      }
      if (kind === 'webapp' && !/^https:\/\//i.test(val)) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ آدرس مینی‌اپ وب حتماً باید با <code>https://</code> شروع شود.',
          parse_mode: 'HTML',
        });
        return;
      }
      if (kind === 'url') {
        const normalized = normalizeStudioButtonUrl(val);
        if (!normalized) {
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: '❌ لینک معتبر نیست. با <code>https://</code> یا <code>@username</code> بفرستید.',
            parse_mode: 'HTML',
          });
          return;
        }
        draft.buttons.push({ text: btnTitle, url: normalized, color, type: 'url', row: draft.buttons.length });
      } else {
        draft.buttons.push({
          text: btnTitle,
          url: kind === 'inline' ? (val || 'post_') : val,
          color,
          type: kind,
          row: draft.buttons.length,
        });
      }
      STUDIO_PENDING_BTN_KIND.delete(stepKey);
      childCustomerStep.set(stepKey, 'home');
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ <b>دکمه اختصاصی «${btnTitle}» ساخته شد!</b>\n\n${panel.text}`,
        parse_mode: 'HTML',
        reply_markup: panel.reply_markup,
      });
      return;
    }

    if (currentStep === 'adm_studio_replace') {
      const parts = text.split('|');
      if (parts.length < 2 || !parts[0].trim()) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ فرمت صحیح: <code>کلمه قدیمی | کلمه جدید</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      const oldWord = parts[0].trim();
      const newWord = parts.slice(1).join('|').trim();
      childCustomerStep.set(stepKey, 'home');
      const draft = getStudioDraft(stepKey, settings);
      draft.caption = (draft.caption || '').split(oldWord).join(newWord);
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `🔄✅ «<b>${oldWord}</b>» به «<b>${newWord}</b>» تغییر یافت!\n\n${panel.text}`,
        parse_mode: 'HTML',
        reply_markup: panel.reply_markup,
      });
      return;
    }

    if (currentStep === 'adm_studio_header') {
      childCustomerStep.set(stepKey, 'home');
      const draft = getStudioDraft(stepKey, settings);
      const val = text.trim();
      const cleared = /^(off|حذف|پاک)$/i.test(val);
      draft.headerText = cleared ? '' : val;
      const nextSettings = { ...settings, studio_header_text: draft.headerText };
      db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
        JSON.stringify(nextSettings),
        new Date().toISOString(),
        botId
      );
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `${cleared ? '🗑 هدر ثابت حذف شد!' : '🎩✅ هدر ثابت بالای پست‌ها ذخیره شد!'}\n\n${panel.text}`,
        parse_mode: 'HTML',
        reply_markup: panel.reply_markup,
      });
      return;
    }

    if (currentStep === 'adm_studio_footer') {
      childCustomerStep.set(stepKey, 'home');
      const draft = getStudioDraft(stepKey, settings);
      const val = text.trim();
      const cleared = /^(off|حذف|پاک)$/i.test(val);
      draft.footerText = cleared ? '' : val;
      draft.addFooter = !cleared;
      const nextSettings = { ...settings, studio_footer_text: draft.footerText };
      db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
        JSON.stringify(nextSettings),
        new Date().toISOString(),
        botId
      );
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `${cleared ? '🗑 امضای ثابت حذف شد!' : '✍️✅ امضای ثابت پایین پست‌ها ذخیره و روشن شد!'}\n\n${panel.text}`,
        parse_mode: 'HTML',
        reply_markup: panel.reply_markup,
      });
      return;
    }

    if (currentStep === 'adm_studio_quiz') {
      const draft = getStudioDraft(stepKey, settings);
      const parts = text.split('|').map((s) => s.trim()).filter(Boolean);
      const correctOneBased = Number.parseInt(parts[1] || '0', 10);
      const options = parts.slice(2);
      if (parts.length < 4 || !correctOneBased || correctOneBased < 1 || correctOneBased > options.length || !draft.channelId) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ فرمت صحیح: <code>سؤال | شماره_گزینه_صحیح | گزینه ۱ | گزینه ۲ | گزینه ۳</code>\nمثال: <code>پایتخت ایران کجاست؟ | 2 | اصفهان | تهران | شیراز</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      childCustomerStep.set(stepKey, 'home');
      const quizRes = await telegramApi(token, 'sendPoll', {
        chat_id: draft.channelId,
        question: parts[0].slice(0, 300),
        options: options.slice(0, 10).map((o) => ({ text: o.slice(0, 100) })),
        type: 'quiz',
        correct_option_id: correctOneBased - 1,
        is_anonymous: true,
      });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: quizRes.ok
          ? `❓✅ کوییز مسابقه‌ای با موفقیت در <code>${draft.channelId}</code> منتشر شد!`
          : `❌ خطا در ارسال کوییز: ${quizRes.description || 'مطمئن شوید ربات در کانال ادمین است.'}`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🧰 بازگشت به ابزارهای کانال', callback_data: 'cmenu:studio_chan_tools', style: 'primary' }]] },
      });
      return;
    }

    if (currentStep === 'adm_studio_chan_giveaway') {
      const draft = getStudioDraft(stepKey, settings);
      if (!draft.channelId) {
        childCustomerStep.set(stepKey, 'adm_studio_channel');
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📣 ابتدا کانال مقصد را تنظیم کنید:' });
        return;
      }
      const parts = text.split('|').map((s) => s.trim()).filter(Boolean);
      const gTitle = parts[0] || text.trim();
      const gPrize = parts[1] || 'جایزه ویژه کانال';
      const winners = Math.max(1, Math.min(20, Number.parseInt(parts[2] || '1', 10) || 1));
      childCustomerStep.set(stepKey, 'home');
      const gaId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
      const postText = [
        `🎉 <b>قرعه‌کشی بزرگ: ${gTitle}</b>`,
        '━━━━━━━━━━━━━━━━━━━━━━',
        `🎁 جایزه: <b>${gPrize}</b>`,
        `🏆 تعداد برندگان: <b>${winners} نفر</b>`,
        '',
        '👇 برای ثبت‌نام در قرعه‌کشی، روی دکمه شیشه‌ای زیر بزنید:',
      ].join('\n');
      const sendRes = await telegramApi<{ message_id: number }>(token, 'sendMessage', {
        chat_id: draft.channelId,
        text: postText,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🎉 شرکت در قرعه‌کشی (۰ نفر)', callback_data: `cmenu:giveaway_chan_join:${gaId}`, style: 'success' }],
          ],
        },
      });
      if (!sendRes.ok) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `❌ خطا در انتشار قرعه‌کشی در ${draft.channelId}: ${sendRes.description || 'ربات باید ادمین کانال باشد.'}`,
          reply_markup: { inline_keyboard: [[{ text: '🧰 بازگشت', callback_data: 'cmenu:studio_chan_tools', style: 'danger' }]] },
        });
        return;
      }
      db.prepare(
        `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
         VALUES (?, ?, 'chan_giveaway', ?, ?, ?, ?)`
      ).run(
        gaId,
        botId,
        gTitle,
        gPrize,
        JSON.stringify({
          participants: [],
          winners,
          channelId: draft.channelId,
          messageId: sendRes.result?.message_id || 0,
          closed: false,
        }),
        new Date().toISOString()
      );
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `🎉✅ قرعه‌کشی «<b>${gTitle}</b>» با دکمه شیشه‌ای زنده در کانال <code>${draft.channelId}</code> منتشر شد!\nهر زمان خواستید از بخش «لیست و قرعه‌کشی زنده» برندگان را انتخاب کنید.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🏆 مدیریت و قرعه‌کشی برندگان', callback_data: 'cmenu:studio_chan_giveaway_list', style: 'success' }],
            [{ text: '🧰 بازگشت به ابزارهای کانال', callback_data: 'cmenu:studio_chan_tools' }],
          ],
        },
      });
      return;
    }

    if (currentStep === 'adm_studio_edit_any') {
      const cleaned = text.trim();
      let targetChan = '';
      let targetMsgId = 0;
      const privateLink = cleaned.match(/t\.me\/c\/(\d+)\/(\d+)/i);
      const publicLink = cleaned.match(/t\.me\/([A-Za-z0-9_]{4,32})\/(\d+)/i);
      const rawPair = cleaned.match(/^(-?\d+|@[A-Za-z0-9_]{4,32})\/(\d+)$/);
      if (privateLink) {
        targetChan = `-100${privateLink[1]}`;
        targetMsgId = Number.parseInt(privateLink[2], 10);
      } else if (publicLink) {
        targetChan = `@${publicLink[1]}`;
        targetMsgId = Number.parseInt(publicLink[2], 10);
      } else if (rawPair) {
        targetChan = rawPair[1];
        targetMsgId = Number.parseInt(rawPair[2], 10);
      }
      if (!targetChan || !targetMsgId) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ لینک یا آیدی پست معتبر نیست.\nمثال: <code>https://t.me/mychannel/45</code> یا <code>https://t.me/c/123456789/45</code>',
          parse_mode: 'HTML',
        });
        return;
      }
      childCustomerStep.set(stepKey, 'home');
      const draft = getStudioDraft(stepKey, settings);
      const caption = resolveStudioEffectiveCaption(draft);
      const replyMarkup = buildStudioReplyMarkup(draft, draft.lastPostAssetId || 'edited');
      let editRes = await telegramApi(token, draft.mediaType !== 'text' ? 'editMessageCaption' : 'editMessageText', {
        chat_id: targetChan,
        message_id: targetMsgId,
        ...(draft.mediaType !== 'text' ? { caption } : { text: caption }),
        parse_mode: 'HTML',
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
      if (!editRes.ok && String(editRes.description || '').toLowerCase().includes('no text in the message')) {
        editRes = await telegramApi(token, 'editMessageCaption', {
          chat_id: targetChan,
          message_id: targetMsgId,
          caption,
          parse_mode: 'HTML',
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
        });
      }
      if (!editRes.ok && String(editRes.description || '').toLowerCase().includes('message has no caption')) {
        editRes = await telegramApi(token, 'editMessageReplyMarkup', {
          chat_id: targetChan,
          message_id: targetMsgId,
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
        });
      }
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: editRes.ok
          ? `✏️✅ پست <code>${targetChan}/${targetMsgId}</code> در کانال با متن و دکمه‌های جدید ویرایش شد!`
          : `❌ ویرایش پست انجام نشد: ${editRes.description || 'ممکن است پست قدیمی‌تر از ۴۸ ساعت باشد یا ربات دسترسی ویرایش نداشته باشد.'}`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🧰 بازگشت به ابزارهای کانال', callback_data: 'cmenu:studio_chan_tools', style: 'primary' }]] },
      });
      return;
    }

    if (currentStep === 'adm_giveaway_add') {
      childCustomerStep.set(stepKey, 'home');
      const [gTitle, gPrize] = text.split('|').map((s) => s.trim());
      db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'giveaway', ?, ?, ?, ?)`)
        .run(crypto.randomUUID(), botId, gTitle || text, gPrize || 'جایزه ویژه', JSON.stringify({ participants: [] }), new Date().toISOString());
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `🎉 قرعه‌کشی «${gTitle || text}» ثبت و منتشر شد!` });
      return;
    }

    if (currentStep === 'adm_cart_item_add') {
      childCustomerStep.set(stepKey, 'home');
      const [iName, iPrice] = text.split('|').map((s) => s.trim());
      db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'shop_item', ?, ?, '{}', ?)`)
        .run(crypto.randomUUID(), botId, iName || text, iPrice || 'توافقی', new Date().toISOString());
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `🛍 کالا «${iName || text}» به فروشگاه اضافه شد!` });
      return;
    }

    if (currentStep === 'adm_tourney_add') {
      childCustomerStep.set(stepKey, 'home');
      const [tName, tDesc] = text.split('|').map((s) => s.trim());
      db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'tournament', ?, ?, '{}', ?)`)
        .run(crypto.randomUUID(), botId, tName || text, tDesc || 'ثبت‌نام باز', new Date().toISOString());
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `🏆 تورنمنت «${tName || text}» ایجاد شد!` });
      return;
    }

    if (currentStep === 'adm_podcast_add') {
      childCustomerStep.set(stepKey, 'home');
      const [pTitle, pDesc] = text.split('|').map((s) => s.trim());
      db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'podcast_ep', ?, ?, '{}', ?)`)
        .run(crypto.randomUUID(), botId, pTitle || 'اپیزود جدید', pDesc || text || 'پادکست صوتی', new Date().toISOString());
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '🎧 اپیزود جدید در آرشیو پادکست ثبت شد!' });
      return;
    }

    if (currentStep === 'adm_ebook_add') {
      childCustomerStep.set(stepKey, 'home');
      const [bTitle, bDesc] = text.split('|').map((s) => s.trim());
      db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'ebook', ?, ?, '{}', ?)`)
        .run(crypto.randomUUID(), botId, bTitle || 'کتاب جدید', bDesc || text || 'فایل PDF', new Date().toISOString());
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '📚 کتاب جدید به کتابخانه PDF اضافه شد!' });
      return;
    }

    if (currentStep === 'adm_studio_buttons') {
      const draft = getStudioDraft(stepKey, settings);
      const pendingTitle = STUDIO_PENDING_BTN_TITLE.get(stepKey);
      if (pendingTitle) {
        const directUrl = normalizeStudioButtonUrl(text);
        if (directUrl) {
          STUDIO_PENDING_BTN_TITLE.delete(stepKey);
          childCustomerStep.set(stepKey, 'home');
          draft.buttons.push({
            text: pendingTitle.slice(0, 64),
            url: directUrl,
            color: 'primary',
            row: draft.buttons.length,
          });
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `✅ دکمه «<b>${pendingTitle}</b>» با لینک <code>${directUrl}</code> ثبت شد!\n🎨 حالا رنگ شیشه‌ای دکمه را انتخاب کنید:`,
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '🔵 آبی', callback_data: 'cmenu:studio_pending_color:primary', style: 'primary' },
                  { text: '🟢 سبز', callback_data: 'cmenu:studio_pending_color:success', style: 'success' },
                  { text: '🔴 قرمز', callback_data: 'cmenu:studio_pending_color:danger', style: 'danger' },
                ],
                [{ text: '👑 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }],
              ],
            },
          });
          return;
        }
      }

      const parsed = parseStudioButtonsInput(text, draft.buttons.length);
      if (parsed.length === 0) {
        if (
          text &&
          !text.includes('|') &&
          !text.includes('\n') &&
          !/https?:\/\/|t\.me\/|telegram\.me\/|@/i.test(text) &&
          text.length <= 64
        ) {
          STUDIO_PENDING_BTN_TITLE.set(stepKey, text);
          await telegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: `👍 نام دکمه «<b>${text}</b>» ثبت شد!\n\n🔗 حالا <b>لینک</b> (مثال: <code>https://t.me/channel</code>) یا <b>@آیدی</b> مقصد این دکمه را بفرستید:`,
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }]] },
          });
          return;
        }
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: [
            '❌ فرمت لینک دکمه قابل تشخیص نبود.',
            'می‌توانید به یکی از این شکل‌ها بفرستید:',
            '• <code>Telegram channel | https://t.me/channel | blue</code>',
            '• <code>Telegram channel https://t.me/channel green</code>',
            '• <code>@channel</code>',
            'یا اول فقط <b>اسم دکمه</b> را بفرستید.',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🎨 بارگذاری دکمه‌های نمونه', callback_data: 'cmenu:studio_sample', style: 'success' }],
              [{ text: '🔙 بازگشت به مرکز نشر', callback_data: 'cmenu:studio_home', style: 'danger' }],
            ],
          },
        });
        return;
      }

      STUDIO_PENDING_BTN_TITLE.delete(stepKey);
      childCustomerStep.set(stepKey, 'home');
      draft.buttons.push(...parsed);
      if (text.includes('&&')) draft.layout = 'custom';
      const panel = buildStudioPanelPayload(draft, bot.shop_name);
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ <b>${parsed.length} دکمه شیشه‌ای رنگی اضافه شد!</b>\n\n${panel.text}`,
        parse_mode: 'HTML',
        reply_markup: panel.reply_markup,
      });
      return;
    }

    if (currentStep === 'adm_self_api_creds') {
      void telegramApi(token, 'deleteMessage', { chat_id: chatId, message_id: msg.message_id });
      const parsed = parseApiIdAndHash(text);
      if (!parsed) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '❌ فرمت <code>API_ID</code> و <code>API_HASH</code> معتبر نیست.\nهر دو مقدار را با یک فاصله بفرستید (مثال: <code>12345678 0123456789abcdef0123456789abcdef</code>):',
          parse_mode: 'HTML',
        });
        return;
      }
      saveBotSelfApiCredentials(botId, parsed.apiId, parsed.apiHash);
      childCustomerStep.set(stepKey, 'adm_self_phone');
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '✅ <b>API_ID و API_HASH با رمزنگاری امن ذخیره شد!</b> (پیام شما هم برای امنیت حذف گردید)\n\n📱 حالا دکمه سبز پایین <b>«اشتراک‌گذاری شماره تلگرام من»</b> را بزنید یا شماره خود را بنویسید:',
        parse_mode: 'HTML',
        reply_markup: {
          keyboard: [
            [{ text: '📱 اشتراک‌گذاری شماره تلگرام من (خودکار)', request_contact: true, style: 'success' }],
            [{ text: '❌ انصراف و بازگشت به منوی اصلی', style: 'danger' }],
          ],
          resize_keyboard: true,
          one_time_keyboard: true,
        },
      });
      return;
    }

    if (currentStep === 'adm_self_phone') {
      const rawPhone = msg.contact?.phone_number || text;
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '⏳ در حال برقراری ارتباط با سرور تلگرام و ارسال کد تایید...',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      const loginRes = await startSelfPhoneLogin(botId, rawPhone);
      if (loginRes.needApiCreds) {
        childCustomerStep.set(stepKey, 'adm_self_api_creds');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔑 ابتدا API_ID و API_HASH را با فاصله وارد کنید (از my.telegram.org/apps):',
          reply_markup: { inline_keyboard: [[{ text: '🌐 دریافت از my.telegram.org', url: 'https://my.telegram.org/apps', style: 'primary' }]] },
        });
        return;
      }
      if (!loginRes.ok) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `❌ ${loginRes.error || 'ارسال کد ناموفق بود.'}\nلطفاً دوباره شماره را بفرستید:`,
        });
        return;
      }
      childCustomerStep.set(stepKey, 'adm_self_code');
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          `📩 <b>کد تایید به شماره <code>${loginRes.phone}</code> ارسال شد!</b>`,
          loginRes.isCodeViaApp
            ? '📲 کد داخل خود پیام‌های تلگرام (از طرف Telegram) ارسال شده است.'
            : '💬 کد از طریق پیامک برایتان ارسال شده است.',
          '',
          '🔢 لطفاً کد ۵ رقمی را همینجا ارسال کنید (برای احتیاط می‌توانید بین اعداد فاصله بگذارید، مثلاً <code>1 2 3 4 5</code>):',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '⚡ بازگشت / انصراف', callback_data: 'cmenu:self_panel', style: 'danger' }]] },
      });
      return;
    }

    if (currentStep === 'adm_self_code') {
      void telegramApi(token, 'deleteMessage', { chat_id: chatId, message_id: msg.message_id });
      const codeRes = await verifySelfPhoneCode(botId, text);
      if (codeRes.need2FA) {
        childCustomerStep.set(stepKey, 'adm_self_2fa');
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: '🔐 اکانت شما دارای <b>تایید دو مرحله‌ای (2FA)</b> است.\nلطفاً رمز عبور ابری (Cloud Password) تلگرام خود را وارد کنید (پیام شما بلافاصله حذف می‌شود):',
          parse_mode: 'HTML',
        });
        return;
      }
      if (!codeRes.ok) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `❌ ${codeRes.error || 'کد نامعتبر است.'}\nدوباره کد تایید را ارسال کنید:`,
        });
        return;
      }
      childCustomerStep.set(stepKey, 'home');
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          '🎉 <b>سلف‌بوت دائمی با موفقیت روی اکانت واقعی تلگرام شما فعال شد!</b>',
          '━━━━━━━━━━━━━━━━━━━━━━',
          `👤 اکانت: <b>${codeRes.meta?.firstName || ''}</b> (${codeRes.meta?.username ? `@${codeRes.meta.username}` : maskPhone(codeRes.meta?.phone || '')})`,
          '📡 وضعیت: <b>🟢 آنلاین دائمی ۲۴/۷ روی سرور</b>',
          '',
          '⚡ از الان در هر چتی (یا Saved Messages) دستورات <code>.panel</code>، <code>.ping</code>، <code>.time</code>، <code>.clock on</code>، <code>.nameclock on</code>، <code>.antidel on</code>، <code>.ai</code>، <code>.save</code> و ... برایتان کار می‌کنند!',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '⚡ باز کردن مرکز فرماندهی سلف‌پنل', callback_data: 'cmenu:self_panel', style: 'success' }]] },
      });
      return;
    }

    if (currentStep === 'adm_self_2fa') {
      void telegramApi(token, 'deleteMessage', { chat_id: chatId, message_id: msg.message_id });
      const twoRes = await verifySelfTwoFaPassword(botId, text);
      if (!twoRes.ok) {
        await telegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `❌ ${twoRes.error || 'رمز 2FA اشتباه است.'}\nدوباره رمز دو مرحله‌ای را ارسال کنید:`,
        });
        return;
      }
      childCustomerStep.set(stepKey, 'home');
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          '🎉 <b>ورود دو مرحله‌ای موفق — سلف‌بوت دائمی شما روی اکانت واقعی روشن شد!</b>',
          '━━━━━━━━━━━━━━━━━━━━━━',
          `👤 اکانت: <b>${twoRes.meta?.firstName || ''}</b> (${twoRes.meta?.username ? `@${twoRes.meta.username}` : maskPhone(twoRes.meta?.phone || '')})`,
          '📡 وضعیت: <b>🟢 آنلاین دائمی ۲۴/۷ روی سرور</b>',
          '💬 کافیست در تلگرام خود بنویسید <code>.panel</code> یا از پنل شیشه‌ای زیر قابلیت‌ها را کنترل کنید:',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '⚡ مرکز فرماندهی سلف‌پنل', callback_data: 'cmenu:self_panel', style: 'success' }]] },
      });
      return;
    }

    if (currentStep === 'adm_self_afk_note') {
      childCustomerStep.set(stepKey, 'home');
      const nextSettings = { ...settings, self_afk_note: text.slice(0, 600) };
      db.prepare(`UPDATE bots SET settings_json = ?, updated_at = ? WHERE id = ?`).run(
        JSON.stringify(nextSettings),
        new Date().toISOString(),
        botId
      );
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ متن پاسخ خودکار منشی AFK ذخیره شد:\n<i>${text}</i>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '⚡ بازگشت به پنل سلف', callback_data: 'cmenu:self_panel', style: 'primary' }]] },
      });
      return;
    }

    if (currentStep === 'adm_event_add') {
      childCustomerStep.set(stepKey, 'home');
      const [evTitle, evDesc] = text.split('|').map((s) => s.trim());
      db.prepare(
        `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
         VALUES (?, ?, 'event', ?, ?, '{}', ?)`
      ).run(crypto.randomUUID().replace(/-/g, '').slice(0, 12), botId, (evTitle || 'رویداد جدید').slice(0, 100), evDesc || text, new Date().toISOString());
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ رویداد «${evTitle || text}» ایجاد شد!`,
        reply_markup: { inline_keyboard: [[{ text: '🎟 مشاهده لیست رویدادها', callback_data: 'cmenu:event_list', style: 'success' }]] },
      });
      return;
    }
  }
  if (currentStep === 'awaiting_custom_plan') {
    childCustomerStep.set(stepKey, 'home');
    const nums = text.match(/\d+/g) || [];
    const volGb = Math.max(1, Math.min(2000, Number.parseInt(nums[0] || '0', 10) || 0));
    const days = Math.max(1, Math.min(365, Number.parseInt(nums[1] || '30', 10) || 30));
    if (nums.length === 0 || volGb < 1) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '❌ فرمت نامعتبر است. مثال صحیح: <code>50 30</code> (۵۰ گیگابایت برای ۳۰ روز).',
        parse_mode: 'HTML',
        reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
      });
      return;
    }
    const perGb = Number(settings.extra_gb_price_toman) || 3000;
    const basePrice = volGb * perGb;
    const discountPct = customer.agent_discount_pct || 0;
    const finalPrice = Math.max(0, Math.round(basePrice * (1 - discountPct / 100)));
    if (customer.balance_toman < finalPrice) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          '💳 <b>موجودی کیف پول کافی نیست</b>',
          '━━━━━━━━━━━━━━━━━━━━━━',
          `🎛 پلن سفارشی: <b>${volGb} گیگابایت · ${days} روز</b>`,
          `💰 مبلغ کل: <b>${finalPrice.toLocaleString('fa-IR')} تومان</b>`,
          `👛 موجودی فعلی: <b>${customer.balance_toman.toLocaleString('fa-IR')} تومان</b>`,
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '💳 افزایش موجودی و شارژ کیف پول', callback_data: 'charge_wallet', style: 'success' }],
            [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
          ],
        },
      });
      return;
    }
    const panelRow = db
      .prepare(`SELECT * FROM bot_panels WHERE bot_id = ? AND status = 'active' LIMIT 1`)
      .get(botId) as
      | {
          id: string;
          name_panel: string;
          panel_type: PanelType;
          url_panel: string;
          username_panel: string;
          secret_encrypted: string;
          auth_mode: string;
          inbound_id: string;
        }
      | undefined;
    if (!panelRow) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '⚠️ هنوز پنل VPN فعالی به این ربات متصل نشده است.',
        reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
      });
      return;
    }
    const vpnUsername = `fx_c_${customer.telegram_id}_${Date.now().toString().slice(-4)}`;
    const provision = await provisionVpnAccount(
      {
        id: panelRow.id,
        name_panel: panelRow.name_panel,
        panel_type: panelRow.panel_type,
        url_panel: panelRow.url_panel,
        username_panel: panelRow.username_panel,
        secret: decryptSecret(panelRow.secret_encrypted),
        auth_mode: panelRow.auth_mode,
        inbound_id: panelRow.inbound_id,
      },
      {
        username: vpnUsername,
        volumeGb: volGb,
        durationDays: days,
        note: `MOHAMMAD POMPNET | @${bot.bot_username} | Custom TG ${customer.telegram_id}`,
      }
    );
    if (!provision.ok) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `❌ خطا در صدور سرویس سفارشی روی پنل ${panelRow.name_panel}:\n${provision.message}`,
        reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
      });
      return;
    }
    const orderId = crypto.randomUUID();
    const now = new Date();
    const expires = new Date(now.getTime() + days * 86400000).toISOString();
    db.transaction(() => {
      if (finalPrice > 0) {
        db.prepare(`UPDATE bot_customers SET balance_toman = balance_toman - ? WHERE id = ?`).run(finalPrice, customer.id);
      }
      db.prepare(
        `INSERT INTO bot_orders (id, bot_id, customer_id, product_id, panel_id, vpn_username, subscription_url, config_links_json, price_toman, volume_gb, duration_days, status, expires_at, created_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
      ).run(
        orderId,
        botId,
        customer.id,
        panelRow.id,
        provision.vpn_username,
        provision.subscription_url,
        JSON.stringify(provision.config_links),
        finalPrice,
        volGb,
        days,
        expires,
        now.toISOString()
      );
    })();
      for (const admId of adminIds) {
        if (admId === tgId) continue;
        void telegramApi(token, 'sendMessage', {
          chat_id: admId,
          text: [
            `🎛 سفارش پلن سفارشی در @${bot.bot_username}`,
            `👤 کاربر: ${customer.first_name || 'کاربر'} (${tgId})`,
            `📊 پلن: ${volGb}GB / ${days} روز`,
            `🖥 سرور: ${panelRow.name_panel} | 🔑 <code>${provision.vpn_username}</code>`,
            `💰 مبلغ: ${finalPrice.toLocaleString('fa-IR')} تومان`,
          ].join('\n'),
          parse_mode: 'HTML',
        });
      }
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: [
        '✅ <b>اشتراک سفارشی شما با موفقیت صادر شد!</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        `🔑 شناسه سرویس: <code>${provision.vpn_username}</code>`,
        `📊 حجم: <b>${volGb} گیگابایت</b> | ⏳ مدت: <b>${days} روز</b>`,
        `💵 مبلغ پرداختی: <b>${finalPrice.toLocaleString('fa-IR')} تومان</b>`,
        provision.subscription_url ? `\n🔗 <b>لینک اشتراک (لمس برای کپی):</b>\n<code>${provision.subscription_url}</code>` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '🔗 لینک‌ها و QR کد', callback_data: `svc_links:${orderId}`, style: 'success' },
            { text: '🔧 مدیریت سرویس', callback_data: `svc_detail:${orderId}`, style: 'primary' },
          ],
          [{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }],
        ],
      },
    });
    return;
  }

  if (currentStep === 'awaiting_custom_charge') {
    childCustomerStep.set(stepKey, 'home');
    const amt = Math.max(0, Number.parseInt(text.replace(/[^\d]/g, ''), 10) || 0);
    if (amt < 10000) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '❌ حداقل مبلغ شارژ آنلاین ۱۰,۰۰۰ تومان است. لطفاً دوباره از «💳 افزایش موجودی» اقدام کنید.',
        reply_markup: { inline_keyboard: [[{ text: '💳 افزایش موجودی', callback_data: 'charge_wallet', style: 'success' }]] },
      });
      return;
    }
    const hasZarinpal = Boolean(String(settings.zarinpal_merchant || '').trim());
    const hasNowpay = Boolean(String(settings.nowpayments_api_key || '').trim());
    const gwRows: TgInlineButton[][] = [];
    if (hasZarinpal) {
      gwRows.push([{ text: `💠 پرداخت آنلاین زرین‌پال (${amt.toLocaleString('fa-IR')} ت)`, callback_data: `pay_gw:zarinpal:${amt}`, style: 'success' }]);
    }
    if (hasNowpay) {
      gwRows.push([{ text: `🪙 پرداخت رمزارزی NOWPayments (${amt.toLocaleString('fa-IR')} ت)`, callback_data: `pay_gw:nowpayments:${amt}`, style: 'primary' }]);
    }
    gwRows.push([{ text: '🔙 بازگشت به شارژ کیف پول', callback_data: 'charge_wallet' }]);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `💳 مبلغ دلخواه: ${amt.toLocaleString('fa-IR')} تومان\nدرگاه پرداخت آنلاین مورد نظر را انتخاب کنید:`,
      reply_markup: { inline_keyboard: gwRows },
    });
    return;
  }

  if (currentStep === 'awaiting_receipt') {
    childCustomerStep.set(stepKey, 'home');
    const amountMatch = text.match(/\d[\d,]{3,}/);
    const amount = amountMatch ? Number.parseInt(amountMatch[0].replace(/,/g, ''), 10) : 0;
    const payId = crypto.randomUUID();
    const noteText = largestPhoto
      ? `[تصویر رسید] ${text || 'فیش تصویری بدون متن'}`
      : text.slice(0, 500);
    db.prepare(
      `INSERT INTO bot_payments (id, bot_id, customer_id, amount_toman, method, status, receipt_note, created_at)
       VALUES (?, ?, ?, ?, 'card', 'pending', ?, ?)`
    ).run(payId, botId, customer.id, amount, noteText.slice(0, 500), new Date().toISOString());

    const adminCaption = [
      `💳 <b>رسید واریز جدید در @${bot.bot_username}</b>`,
      '━━━━━━━━━━━━━━━━━━━━━━',
      `👤 کاربر: <code>${tgId}</code>`,
      `💰 مبلغ اعلامی: <b>${amount > 0 ? `${amount.toLocaleString('fa-IR')} تومان` : 'نیازمند بررسی فیش'}</b>`,
      `📝 توضیحات: ${text ? text.slice(0, 300) : 'تصویر فیش بانکی'}`,
    ].join('\n');
    const adminPayMarkup = {
      inline_keyboard: [
        [
          { text: '✅ تایید و شارژ', callback_data: `adm_pay_ok:${payId}`, style: 'success' },
          { text: '❌ رد رسید', callback_data: `adm_pay_no:${payId}`, style: 'danger' },
        ],
      ],
    };

    for (const admId of adminIds) {
      if (largestPhoto) {
        void telegramApi(token, 'sendPhoto', {
          chat_id: admId,
          photo: largestPhoto.file_id,
          caption: adminCaption,
          parse_mode: 'HTML',
          reply_markup: adminPayMarkup,
        });
      } else {
        void telegramApi(token, 'sendMessage', {
          chat_id: admId,
          text: adminCaption,
          parse_mode: 'HTML',
          reply_markup: adminPayMarkup,
        });
      }
    }

    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '✅ <b>رسید پرداخت شما با موفقیت ثبت و برای مدیریت ارسال شد.</b>\nپس از بررسی، کیف پول شما شارژ و اطلاع‌رسانی می‌گردد.',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]] },
    });
    return;
  }

  if (currentStep === 'awaiting_discount') {
    childCustomerStep.set(stepKey, 'home');
    const code = text.toUpperCase();
    const disc = db
      .prepare(`SELECT * FROM bot_discounts WHERE bot_id = ? AND code = ? AND status = 'active'`)
      .get(botId, code) as { discount_percent: number; max_uses: number; used_count: number } | undefined;
    if (!disc || disc.used_count >= disc.max_uses) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '❌ کد تخفیف نامعتبر یا منقضی شده است.',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }
    childCustomerDiscount.set(stepKey, code);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `✅ کد تخفیف ${code} (${disc.discount_percent}% تخفیف) روی خرید بعدی شما اعمال خواهد شد!`,
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_ticket') {
    childCustomerStep.set(stepKey, 'home');
    const now = new Date().toISOString();
    const ticketId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO bot_tickets (id, bot_id, customer_id, department, subject, status, messages_json, created_at, updated_at)
       VALUES (?, ?, ?, 'پشتیبانی', ?, 'open', ?, ?, ?)`
    ).run(
      ticketId,
      botId,
      customer.id,
      text.slice(0, 80),
      JSON.stringify([{ sender: 'customer', text, created_at: now }]),
      now,
      now
    );

    for (const admId of adminIds) {
      void telegramApi(token, 'sendMessage', {
        chat_id: admId,
        text: `📩 تیکت پشتیبانی جدید در @${bot.bot_username}\n👤 کاربر: ${tgId}\n\n${text}`,
        reply_markup: {
          inline_keyboard: [
            [{ text: '✍️ پاسخ به این تیکت', callback_data: `adm_ticket_reply:${ticketId}`, style: 'success' }],
            [{ text: '📋 مشاهده تیکت‌های باز', callback_data: 'adm_hub:tickets', style: 'primary' }],
          ],
        },
      });
    }

    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '✅ تیکت پشتیبانی شما ثبت و برای مدیر ارسال شد.',
      reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
    });
    return;
  }

  if (currentStep === 'awaiting_anon_target') {
    if (!/^\d{5,15}$/.test(text)) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '❌ شناسه عددی نامعتبر است. عدد صحیح بفرستید یا /start بزنید:',
      });
      return;
    }
    childAnonTarget.set(stepKey, text);
    childCustomerStep.set(stepKey, 'awaiting_anon_msg');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '💌 اکنون متن پیام ناشناس خود را ارسال کنید:',
    });
    return;
  }

  if (currentStep === 'awaiting_anon_msg') {
    const targetTg = childAnonTarget.get(stepKey);
    childAnonTarget.delete(stepKey);
    childCustomerStep.set(stepKey, 'home');
    if (targetTg) {
      const sendRes = await telegramApi(token, 'sendMessage', {
        chat_id: targetTg,
        text: `💌 یک پیام ناشناس جدید در @${bot.bot_username} دارید:\n\n«${text}»`,
        reply_markup: {
          inline_keyboard: [[{ text: '↩️ پاسخ ناشناس', callback_data: `anon_reply:${tgId}` }]],
        },
      });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: sendRes.ok
          ? '✅ پیام ناشناس شما با موفقیت ارسال شد!'
          : '⚠️ گیرنده هنوز این ربات را استارت نکرده است.',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }
  }

  if (currentStep === 'awaiting_transfer_target') {
    const orderId = childTransferOrder.get(stepKey);
    childTransferOrder.delete(stepKey);
    childCustomerStep.set(stepKey, 'home');
    const cleanTarget = text.replace(/^@/, '').trim();
    if (!orderId) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: 'نشست انتقال منقضی شده است.' });
      return;
    }
    const targetCust = db
      .prepare(`SELECT id, telegram_id, first_name FROM bot_customers WHERE bot_id = ? AND (telegram_id = ? OR LOWER(username) = LOWER(?)) LIMIT 1`)
      .get(botId, cleanTarget, cleanTarget) as { id: string; telegram_id: string; first_name: string } | undefined;
    if (!targetCust || targetCust.id === customer.id) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '❌ کاربر مقصد یافت نشد (گیرنده باید قبلاً ربات را استارت کرده باشد و متفاوت از شما باشد).',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }
    const upd = db
      .prepare(`UPDATE bot_orders SET customer_id = ? WHERE id = ? AND bot_id = ? AND customer_id = ?`)
      .run(targetCust.id, orderId, botId, customer.id);
    if (upd.changes > 0) {
      await telegramApi(token, 'sendMessage', {
        chat_id: targetCust.telegram_id,
        text: `🎁 یک اشتراک VPN در @${bot.bot_username} از طرف کاربر ${tgId} به حساب شما منتقل شد!\nبرای مشاهده آن وارد «📡 سرویس‌های من» شوید.`,
      });
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `✅ سرویس با موفقیت به کاربر ${targetCust.first_name || targetCust.telegram_id} منتقل شد.`,
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
    } else {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ سرویس برای انتقال یافت نشد.' });
    }
    return;
  }

  if (currentStep === 'awaiting_qr_text') {
    childCustomerStep.set(stepKey, 'home');
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=480x480&data=${encodeURIComponent(text.slice(0, 1200))}`;
    await telegramApi(token, 'sendPhoto', {
      chat_id: chatId,
      photo: qrUrl,
      caption: '📲 تصویر QR Code شما آماده شد!',
      reply_markup: { inline_keyboard: [[{ text: '🏠 بازگشت به منوی شیشه‌ای', callback_data: 'cmenu:home', style: 'danger' }]] },
    });
    return;
  }

  if (currentStep === 'child_ai_chat' && effFlags.aiOn) {
    const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
    const model = getSetting('ai_model', 'gemini-4-hydrogen');
    const aiRes = await runRealAiCompletion({
      provider,
      model,
      mode: 'assistant',
      prompt: text,
    });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: aiRes.ok ? (aiRes.text || '').slice(0, 4000) : `⚠️ ${aiRes.error}`,
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep.startsWith('awaiting_translate:') && effFlags.aiOn) {
    const lang = currentStep.split(':')[1] || 'en';
    const promptInstruction =
      lang === 'en'
        ? `Translate smoothly between Persian and English (detect source language and output the natural target language):\n\n${text}`
        : lang === 'ar'
        ? `Translate the following text cleanly into natural Arabic (or Persian if already Arabic/Turkish):\n\n${text}`
        : lang === 'tr'
        ? `Translate the following text cleanly into natural Istanbul Turkish (or Persian if already Turkish):\n\n${text}`
        : lang === 'polish'
        ? `Rewrite and proofread the following text in clear, eloquent, grammatical Persian:\n\n${text}`
        : `Translate and refine this text intelligently based on its language:\n\n${text}`;
    const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
    const model = getSetting('ai_model', 'gemini-4-hydrogen');
    const aiRes = await runRealAiCompletion({
      provider,
      model,
      mode: 'assistant',
      prompt: promptInstruction,
    });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: aiRes.ok ? (aiRes.text || '').slice(0, 4000) : `⚠️ ${aiRes.error}`,
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'adm_music_add' && isAdmin) {
    childCustomerStep.set(stepKey, 'home');
    const [titlePart, urlPart] = text.split('|').map((s) => s.trim());
    const itemId = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    const title = msg.audio?.title || titlePart || 'موزیک جدید';
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'music', ?, ?, ?, ?)`
    ).run(
      itemId,
      botId,
      title.slice(0, 80),
      urlPart || (msg.audio ? 'فایل صوتی تلگرام' : text.slice(0, 400)),
      JSON.stringify({ fileId: msg.audio?.file_id || '', url: urlPart || '' }),
      new Date().toISOString()
    );
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `✅ موزیک «${title}» به آرشیو اضافه شد.`,
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'adm_movie_add' && isAdmin) {
    childCustomerStep.set(stepKey, 'home');
    const [titlePart, descPart] = text.split('|').map((s) => s.trim());
    const itemId = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    const title = msg.video?.file_name || msg.document?.file_name || titlePart || 'ویدیوی جدید';
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'movie', ?, ?, ?, ?)`
    ).run(
      itemId,
      botId,
      title.slice(0, 80),
      descPart || text.slice(0, 400),
      JSON.stringify({
        fileId: msg.video?.file_id || msg.document?.file_id || '',
        mediaType: msg.document ? 'document' : 'video',
        url: descPart || '',
      }),
      new Date().toISOString()
    );
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `✅ فیلم/ویدیو «${title}» به آرشیو اضافه شد.`,
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'adm_poll_create' && isAdmin) {
    childCustomerStep.set(stepKey, 'home');
    const parts = text.split('|').map((s) => s.trim()).filter(Boolean);
    if (parts.length < 3) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '❌ حداقل ۱ سؤال و ۲ گزینه با خط عمودی | وارد کنید.',
      });
      return;
    }
    const [question, ...options] = parts;
    const pollId = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'poll', ?, '', ?, ?)`
    ).run(pollId, botId, question.slice(0, 140), JSON.stringify({ options: options.slice(0, 6), votes: {} }), new Date().toISOString());
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `✅ نظرسنجی «${question}» ایجاد شد!`,
      reply_markup: { inline_keyboard: [[{ text: '📊 مشاهده و رای دادن', callback_data: 'cmenu:poll_list', style: 'success' }]] },
    });
    return;
  }

  if (currentStep === 'adm_menu_add' && isAdmin) {
    childCustomerStep.set(stepKey, 'home');
    const [namePart, pricePart] = text.split('|').map((s) => s.trim());
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'menu_item', ?, ?, '{}', ?)`
    ).run(crypto.randomUUID(), botId, (namePart || text).slice(0, 80), pricePart || 'قیمت روز', new Date().toISOString());
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `✅ آیتم «${namePart || text}» به منوی دیجیتال اضافه شد.`,
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'adm_estate_add' && isAdmin) {
    childCustomerStep.set(stepKey, 'home');
    const [titlePart, descPart] = text.split('|').map((s) => s.trim());
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'listing', ?, ?, '{}', ?)`
    ).run(crypto.randomUUID(), botId, (titlePart || 'آگهی جدید').slice(0, 100), descPart || text, new Date().toISOString());
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `✅ آگهی «${titlePart || 'جدید'}» ثبت و منتشر شد.`,
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'adm_news_add' && isAdmin) {
    childCustomerStep.set(stepKey, 'home');
    const [titlePart, bodyPart] = text.split('|').map((s) => s.trim());
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'news', ?, ?, '{}', ?)`
    ).run(crypto.randomUUID(), botId, (titlePart || 'اطلاعیه جدید').slice(0, 120), bodyPart || text, new Date().toISOString());
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `✅ خبر «${titlePart || 'جدید'}» در خبرنامه منتشر شد.`,
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_shortlink_url') {
    childCustomerStep.set(stepKey, 'home');
    const cleanUrl = sanitizeWebsiteUrl(text);
    if (!cleanUrl) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: '❌ آدرس لینک معتبر نیست. مثال: https://example.com',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }
    const shortCode = crypto.randomBytes(4).toString('hex');
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'shortlink', ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), botId, shortCode, cleanUrl, JSON.stringify({ owner: tgId, clicks: 0 }), new Date().toISOString());
    const shortUrl = `https://t.me/${bot.bot_username}?start=go_${shortCode}`;
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=420x420&data=${encodeURIComponent(shortUrl)}`;
    await telegramApi(token, 'sendPhoto', {
      chat_id: chatId,
      photo: qrUrl,
      caption: `🔗 <b>لینک کوتاه اختصاصی شما ساخته شد!</b>\n\n<code>${shortUrl}</code>\n🎯 مقصد: ${cleanUrl}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🔗 باز کردن لینک کوتاه', url: shortUrl, style: 'success' }]] },
    });
    return;
  }

  if (currentStep === 'awaiting_todo_text') {
    childCustomerStep.set(stepKey, 'home');
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'todo', ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), botId, tgId, text.slice(0, 300), JSON.stringify({ done: false }), new Date().toISOString());
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '✅ کار جدید به چک‌لیست شما اضافه شد!',
      reply_markup: { inline_keyboard: [[{ text: '📋 مشاهده چک‌لیست', callback_data: 'cmenu:todo_list', style: 'primary' }]] },
    });
    return;
  }

  if (currentStep === 'awaiting_note_text') {
    childCustomerStep.set(stepKey, 'home');
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'note', ?, ?, '{}', ?)`
    ).run(crypto.randomUUID(), botId, tgId, text.slice(0, 2000), new Date().toISOString());
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '✅ یادداشت شما در گاوصندوق ربات ذخیره شد!',
      reply_markup: { inline_keyboard: [[{ text: '🗂 مشاهده یادداشت‌ها', callback_data: 'cmenu:note_list', style: 'primary' }]] },
    });
    return;
  }

  if (currentStep.startsWith('awaiting_ai_tool:') && effFlags.aiOn) {
    const subType = currentStep.slice(17);
    const sysInstructions: Record<string, string> = {
      writer_caption: `Write an engaging Persian social media caption with relevant hashtags for:\n\n${text}`,
      writer_article: `Write a structured, eloquent Persian article/ad copy about:\n\n${text}`,
      coder_debug: `Provide clean, production-grade code or bug fix in clear steps for:\n\n${text}`,
      coder_review: `Review, optimize, and explain the following code clearly in Persian:\n\n${text}`,
      sum_brief: `Summarize the following text concisely and accurately in Persian:\n\n${text}`,
      sum_bullets: `Extract key bullet takeaways in Persian from:\n\n${text}`,
      fit_plan: `Design a safe, practical workout & nutrition plan in Persian for this user profile:\n\n${text}`,
      img_prompt: `Generate 3 detailed, production-ready English image generation prompts (for Midjourney v6 / Flux / Dall-E 3) with style, camera, lighting and --ar tags based on this concept:\n\n${text}`,
    };
    const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
    const model = getSetting('ai_model', 'gemini-4-hydrogen');
    const aiRes = await runRealAiCompletion({
      provider,
      model,
      mode: subType.startsWith('coder') ? 'python_code' : 'assistant',
      prompt: sysInstructions[subType] || text,
    });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: aiRes.ok ? (aiRes.text || '').slice(0, 4000) : `⚠️ ${aiRes.error}`,
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_bmi_input') {
    childCustomerStep.set(stepKey, 'home');
    const nums = text.match(/\d+(\.\d+)?/g);
    if (!nums || nums.length < 2) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ مثال صحیح: <code>175 72</code>', parse_mode: 'HTML' });
      return;
    }
    const hCm = Number.parseFloat(nums[0]);
    const wKg = Number.parseFloat(nums[1]);
    if (hCm < 90 || hCm > 250 || wKg < 20 || wKg > 300) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ مقادیر قد و وزن منطقی نیستند.' });
      return;
    }
    const bmi = wKg / Math.pow(hCm / 100, 2);
    const status = bmi < 18.5 ? 'کم‌وزن' : bmi < 25 ? 'وزن نرمال و ایده‌آل ✅' : bmi < 30 ? 'اضافه‌وزن' : 'چاقی';
    const idealMin = Math.round(18.5 * Math.pow(hCm / 100, 2));
    const idealMax = Math.round(24.9 * Math.pow(hCm / 100, 2));
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: [
        '⚖️ <b>نتیجه آنالیز بدنی شما:</b>',
        '━━━━━━━━━━━━━━━━━━━━━━',
        `📊 شاخص BMI: <b>${bmi.toFixed(1)}</b>`,
        `🏷 وضعیت: <b>${status}</b>`,
        `🎯 بازه وزن ایده‌آل برای قد شما: <b>${idealMin} تا ${idealMax} کیلوگرم</b>`,
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_menu_order' || currentStep === 'awaiting_booking_req' || currentStep === 'awaiting_estate_req') {
    const assetType =
      currentStep === 'awaiting_menu_order' ? 'menu_order' : currentStep === 'awaiting_booking_req' ? 'booking' : 'estate_req';
    const titleFa =
      currentStep === 'awaiting_menu_order' ? '🍕 سفارش جدید منو' : currentStep === 'awaiting_booking_req' ? '📅 درخواست رزرو نوبت' : '🏠 درخواست ملکی';
    childCustomerStep.set(stepKey, 'home');
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), botId, assetType, tgId, text.slice(0, 1500), JSON.stringify({ first_name: customer.first_name }), new Date().toISOString());
    for (const admId of adminIds) {
      void telegramApi(token, 'sendMessage', {
        chat_id: admId,
        text: `${titleFa} در @${bot.bot_username}\n👤 ${customer.first_name || 'کاربر'} (<code>${tgId}</code>)\n\n${text.slice(0, 1200)}`,
        parse_mode: 'HTML',
      });
    }
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '✅ درخواست شما با موفقیت ثبت و به مدیریت ارسال شد.',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_exchange_calc') {
    childCustomerStep.set(stepKey, 'home');
    const qtyMatch = text.match(/^(\d+(\.\d+)?)\s*([a-zA-Z]*)/);
    const qty = qtyMatch ? Number.parseFloat(qtyMatch[1]) : 1;
    const sym = (qtyMatch?.[3] || 'USD').toUpperCase();
    try {
      const cg = await fetch(
        'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,tether,the-open-network,tron,solana&vs_currencies=usd',
        { signal: AbortSignal.timeout(7000) }
      );
      const data = (await cg.json()) as Record<string, { usd?: number }>;
      const mapUsd: Record<string, number> = {
        USD: 1,
        USDT: data.tether?.usd || 1,
        BTC: data.bitcoin?.usd || 0,
        ETH: data.ethereum?.usd || 0,
        TON: data['the-open-network']?.usd || 0,
        TRX: data.tron?.usd || 0,
        SOL: data.solana?.usd || 0,
      };
      const unitUsd = mapUsd[sym] ?? 1;
      const totalUsd = qty * unitUsd;
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `🧮 <b>نتیجه تبدیل لحظه‌ای:</b>\n${qty} ${sym} = <b>$${totalUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>`,
        parse_mode: 'HTML',
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
    } catch {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '⚠️ خطا در دریافت نرخ لحظه‌ای از صرافی.' });
    }
    return;
  }

  if (currentStep === 'awaiting_weather_city') {
    childCustomerStep.set(stepKey, 'home');
    const weatherText = await fetchLiveWeatherText(text, bot.shop_name);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: weatherText,
      parse_mode: 'HTML',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_prayer_city') {
    childCustomerStep.set(stepKey, 'home');
    const prayerText = await fetchLivePrayerTimesText(text, bot.shop_name);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: prayerText,
      parse_mode: 'HTML',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_fancy_text') {
    childCustomerStep.set(stepKey, 'home');
    const raw = text.slice(0, 60);
    const styles = [
      `꧁༺ ${raw} ༻꧂`,
      `★彡 ${raw} 彡★`,
      `『 ${raw} 』`,
      `❖ ── ✦ ${raw} ✦ ── ❖`,
      `♛ ${raw} ♛`,
      `•°¯\`•• ${raw} ••´¯°•`,
      `【 ${raw} 】`,
      `⚡ ${raw} ⚡`,
    ];
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `✨ <b>استایل‌های آماده (لمس برای کپی):</b>\n\n` + styles.map((s) => `<code>${s}</code>`).join('\n'),
      parse_mode: 'HTML',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_form_entry') {
    childCustomerStep.set(stepKey, 'home');
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'form_submission', ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      botId,
      customer.first_name || tgId,
      text.slice(0, 2000),
      JSON.stringify({ telegram_id: tgId, username: customer.username || '' }),
      new Date().toISOString()
    );
    for (const admId of adminIds) {
      void telegramApi(token, 'sendMessage', {
        chat_id: admId,
        text: `📋 <b>فرم / سفارش جدید در @${bot.bot_username}</b>\n👤 کاربر: ${customer.first_name || 'کاربر'} (<code>${tgId}</code>)\n\n${text.slice(0, 1500)}`,
        parse_mode: 'HTML',
      });
    }
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '✅ فرم و اطلاعات شما با موفقیت ثبت و برای مدیریت ارسال شد.',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_ocr_media') {
    childCustomerStep.set(stepKey, 'home');
    const photoFileId = largestPhoto?.file_id || (msg.document?.mime_type?.startsWith('image/') ? msg.document.file_id : '');
    if (!photoFileId) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ لطفاً یک تصویر معتبر ارسال کنید.' });
      return;
    }
    const dl = await downloadTelegramFileBase64(token, photoFileId);
    if (!dl.ok || !dl.base64 || !dl.mimeType) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `⚠️ خطا در دریافت تصویر: ${dl.error}` });
      return;
    }
    const ocrRes = await runRealAiMultimodal({
      prompt: 'Extract and transcribe all visible text from this image cleanly, accurately preserving Persian/English structure and key formatting.',
      mimeType: dl.mimeType,
      base64Data: dl.base64,
    });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: ocrRes.ok ? `👁 <b>متن استخراج‌شده از تصویر:</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${(ocrRes.text || '').slice(0, 3800)}` : `⚠️ ${ocrRes.error}`,
      parse_mode: 'HTML',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_voice_media') {
    childCustomerStep.set(stepKey, 'home');
    const audioId = msg.voice?.file_id || msg.audio?.file_id;
    if (!audioId) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ لطفاً یک پیام صوتی (ویس) یا فایل صوتی ارسال کنید.' });
      return;
    }
    const dl = await downloadTelegramFileBase64(token, audioId);
    if (!dl.ok || !dl.base64 || !dl.mimeType) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `⚠️ خطا در دریافت صدا: ${dl.error}` });
      return;
    }
    const trRes = await runRealAiMultimodal({
      prompt: 'Listen carefully to this voice/audio message, transcribe the exact spoken words cleanly in Persian (or its original language), and then add a brief 2-bullet summary at the end.',
      mimeType: dl.mimeType,
      base64Data: dl.base64,
    });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: trRes.ok ? `🎙 <b>متن و خلاصه پیام صوتی:</b>\n━━━━━━━━━━━━━━━━━━━━━━\n${(trRes.text || '').slice(0, 3800)}` : `⚠️ ${trRes.error}`,
      parse_mode: 'HTML',
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_inv_input') {
    childCustomerStep.set(stepKey, 'home');
    const [custName, itemDesc, rawPrice, rawTax] = text.split('|').map((s) => s.trim());
    const baseAmt = Math.max(0, Number.parseInt((rawPrice || '0').replace(/[^\d]/g, ''), 10) || 0);
    const taxPct = Math.max(0, Math.min(50, Number.parseFloat(rawTax || '0') || 0));
    const taxAmt = Math.round((baseAmt * taxPct) / 100);
    const totalAmt = baseAmt + taxAmt;
    const invCode = `INV-${Date.now().toString().slice(-6)}`;
    const summary = `شرح: ${itemDesc || custName || text} · جمع کل: ${totalAmt.toLocaleString('fa-IR')} تومان`;
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'invoice', ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), botId, `${invCode} · ${custName || 'مشتری'}`, summary, JSON.stringify({ totalAmt, taxPct }), new Date().toISOString());
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${encodeURIComponent(`${invCode}|${custName || ''}|${totalAmt}`)}`;
    await telegramApi(token, 'sendPhoto', {
      chat_id: chatId,
      photo: qrUrl,
      caption: [
        `🧾 <b>فاکتور رسمی شماره ${invCode}</b>`,
        '━━━━━━━━━━━━━━━━━━━━━━',
        `👤 مشتری: <b>${custName || 'نامشخص'}</b>`,
        `📦 شرح: ${itemDesc || text}`,
        `💵 مبلغ پایه: ${baseAmt.toLocaleString('fa-IR')} تومان`,
        `🏛 مالیات (${taxPct}%): ${taxAmt.toLocaleString('fa-IR')} تومان`,
        `💰 <b>مبلغ قابل پرداخت: ${totalAmt.toLocaleString('fa-IR')} تومان</b>`,
      ].join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  if (currentStep === 'awaiting_crm_add') {
    childCustomerStep.set(stepKey, 'home');
    const [cName, cPhone, cNote] = text.split('|').map((s) => s.trim());
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'crm_lead', ?, ?, '{}', ?)`
    ).run(crypto.randomUUID(), botId, (cName || 'مشتری جدید').slice(0, 80), `${cPhone || 'بدون شماره'} | ${cNote || text}`, new Date().toISOString());
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `✅ مشتری «${cName || 'جدید'}» با موفقیت در سیستم CRM ثبت شد!`,
      reply_markup: { inline_keyboard: [[{ text: '💼 مشاهده لیست مشتریان', callback_data: 'cmenu:crm_list', style: 'primary' }]] },
    });
    return;
  }

  if (currentStep === 'awaiting_dl_url') {
    childCustomerStep.set(stepKey, 'home');
    const cleanUrl = sanitizeWebsiteUrl(text);
    if (!cleanUrl) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ آدرس لینک معتبر نیست (با https:// ارسال کنید).' });
      return;
    }
    let metaSummary = 'در حال دسترسی مستقیم';
    try {
      const headRes = await fetch(cleanUrl, { method: 'HEAD', signal: AbortSignal.timeout(6000) });
      const cType = headRes.headers.get('content-type') || 'unknown';
      const cLen = Number.parseInt(headRes.headers.get('content-length') || '0', 10);
      const sizeStr = cLen > 0 ? `${(cLen / (1024 * 1024)).toFixed(2)} MB` : 'نامشخص';
      metaSummary = `نوع: ${cType.split(';')[0]} · حجم: ${sizeStr} · وضعیت HTTP ${headRes.status}`;
    } catch {
      metaSummary = 'لینک آماده انتقال مستقیم و QR دانلود';
    }
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'dl_history', ?, ?, '{}', ?)`
    ).run(crypto.randomUUID(), botId, tgId, `${cleanUrl} (${metaSummary})`, new Date().toISOString());
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${encodeURIComponent(cleanUrl)}`;
    await telegramApi(token, 'sendPhoto', {
      chat_id: chatId,
      photo: qrUrl,
      caption: `⬇️ <b>آنالیز لینک تکمیل شد</b>\n🔗 <code>${cleanUrl}</code>\n📊 ${metaSummary}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🌐 باز کردن / دانلود مستقیم', url: cleanUrl, style: 'success' }]] },
    });
    return;
  }

  if (currentStep === 'awaiting_totp_secret') {
    childCustomerStep.set(stepKey, 'home');
    const totp = generateTotpCode(text);
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: totp.ok
        ? `🔢 <b>کد احراز هویت دوعاملی (TOTP):</b>\n\n🔑 <code>${totp.code}</code>\n⏳ اعتبار باقی‌مانده: <b>${totp.secondsLeft} ثانیه</b>`
        : '❌ کلید Base32 نامعتبر است (حداقل ۸ کاراکتر حروف A-Z و 2-7).',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🔐 تولید رمز عبور امن', callback_data: 'cmenu:pass_gen', style: 'primary' }]] },
    });
    return;
  }

  if (currentStep === 'awaiting_calc_expr') {
    const evaluated = evaluateUnitOrMath(text);
    if (evaluated) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: evaluated, parse_mode: 'HTML' });
      return;
    }
    childCustomerStep.set(stepKey, 'home');
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '❌ فرمت قابل محاسبه نبود. مثال: <code>150 * 1.09</code> یا <code>100 km to mi</code>',
      parse_mode: 'HTML',
    });
    return;
  }

  if (currentStep === 'awaiting_habit_add') {
    childCustomerStep.set(stepKey, 'home');
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'habit', ?, ?, ?, ?)`
    ).run(crypto.randomUUID().replace(/-/g, '').slice(0, 12), botId, tgId, text.slice(0, 100), JSON.stringify({ streak: 0, lastDay: '' }), new Date().toISOString());
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `✅ عادت «${text}» ثبت شد! هر روز روی آن بزنید تا زنجیره موفقیت شما بالا برود.`,
      reply_markup: { inline_keyboard: [[{ text: '🔥 باز کردن لیست عادت‌ها', callback_data: 'cmenu:habit_list', style: 'success' }]] },
    });
    return;
  }

  if (currentStep === 'awaiting_fc_add') {
    childCustomerStep.set(stepKey, 'home');
    const [front, back] = text.split('|').map((s) => s.trim());
    if (!front || !back) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ فرمت: <code>کلمه | معنی</code>', parse_mode: 'HTML' });
      return;
    }
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'flashcard', ?, ?, ?, ?)`
    ).run(crypto.randomUUID().replace(/-/g, '').slice(0, 12), botId, tgId, front.slice(0, 200), JSON.stringify({ back: back.slice(0, 400), box: 1 }), new Date().toISOString());
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '✅ فلش‌کارت در خانه ۱ جعبه لایتنر ذخیره شد!',
      reply_markup: { inline_keyboard: [[{ text: '🧠 مرور کارت‌های امروز', callback_data: 'cmenu:fc_review', style: 'primary' }]] },
    });
    return;
  }

  if (currentStep === 'awaiting_whisper_input') {
    childCustomerStep.set(stepKey, 'home');
    const [target, secretBody] = text.split('|').map((s) => s.trim());
    if (!target || !secretBody) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ فرمت: <code>@username | پیام محرمانه</code>', parse_mode: 'HTML' });
      return;
    }
    const wid = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'whisper', ?, ?, ?, ?)`
    ).run(wid, botId, tgId, secretBody.slice(0, 1500), JSON.stringify({ target }), new Date().toISOString());
    const link = `https://t.me/${bot.bot_username}?start=whisper_${wid}`;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `🤫 <b>نجوای محرمانه برای ${target} آماده شد!</b>\nفقط فرستنده و ${target} قادر به خواندن آن هستند:\n\n<code>${link}</code>`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🔓 باز کردن نجوا', url: link, style: 'danger' }]] },
    });
    return;
  }

  if (currentStep === 'awaiting_escrow_input') {
    childCustomerStep.set(stepKey, 'home');
    const [topic, amount, terms] = text.split('|').map((s) => s.trim());
    const eid = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'escrow', ?, ?, ?, ?)`
    ).run(eid, botId, tgId, `${topic || text}${terms ? ` (${terms})` : ''}`, JSON.stringify({ amount: amount || 'توافقی', status: 'ثبت‌شده ⏳' }), new Date().toISOString());
    const link = `https://t.me/${bot.bot_username}?start=escrow_${eid}`;
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `🤝 <b>معامله امن ثبت شد!</b>\n🆔 کد رهگیری: <code>${eid}</code>\n🔗 لینک اشتراک‌گذاری با طرف مقابل:\n${link}`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (currentStep === 'awaiting_bp_prompt') {
    const bp = settings.blueprint_id ? getBlueprintById(String(settings.blueprint_id)) : undefined;
    const provider = (getSetting('ai_provider', 'gemini') as AiProviderId) || 'gemini';
    const model = getSetting('ai_model', 'gemini-4-hydrogen');
    const aiRes = await runRealAiCompletion({
      provider,
      model,
      mode: 'assistant',
      prompt: `${bp?.systemPrompt || `You are acting as a specialized Telegram bot for: "${bp?.title || bot.shop_name}".`} Features: ${(bp?.actionLabels || []).join(', ')}. Reply cleanly in Persian HTML/text to the user request:\n${text}`,
    });
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: aiRes.ok ? (aiRes.text || '').slice(0, 4000) : `⚠️ ${aiRes.error}`,
      reply_markup: getChildMainKeyboard(isAdmin, settings),
    });
    return;
  }

  if (currentStep === 'awaiting_rss_add') {
    childCustomerStep.set(stepKey, 'home');
    const cleanUrl = sanitizeWebsiteUrl(text);
    if (!cleanUrl) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ آدرس فید RSS معتبر نیست.' });
      return;
    }
    db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'rss_feed', ?, ?, '{}', ?)`)
      .run(crypto.randomUUID(), botId, cleanUrl, cleanUrl, new Date().toISOString());
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `✅ فید RSS ثبت شد! برای دریافت آخرین تیترها از دکمه «خواندن زنده فیدهای RSS» استفاده کنید.` });
    return;
  }

  if (currentStep === 'awaiting_uptime_url') {
    childCustomerStep.set(stepKey, 'home');
    const cleanUrl = sanitizeWebsiteUrl(text);
    if (!cleanUrl) {
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ آدرس سایت معتبر نیست (با https:// ارسال کنید).' });
      return;
    }
    const t0 = Date.now();
    let statusText = 'نامشخص';
    try {
      const r = await fetch(cleanUrl, { method: 'GET', signal: AbortSignal.timeout(6000) });
      statusText = `🟢 HTTP ${r.status} · ${Date.now() - t0}ms`;
    } catch (err) {
      statusText = `🔴 خطا: ${err instanceof Error ? err.message : 'Timeout'}`;
    }
    db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'uptime_target', ?, ?, '{}', ?)`)
      .run(crypto.randomUUID(), botId, cleanUrl, statusText, new Date().toISOString());
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: `📡 <b>بررسی زنده سایت:</b> <code>${cleanUrl}</code>\n📊 نتیجه: <b>${statusText}</b>`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (currentStep === 'awaiting_confess_text') {
    childCustomerStep.set(stepKey, 'home');
    db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'confession', 'anon', ?, '{}', ?)`)
      .run(crypto.randomUUID(), botId, text.slice(0, 1000), new Date().toISOString());
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '✅ دل‌نوشته ناشناس شما با موفقیت روی دیوار ثبت شد!' });
    return;
  }

  if (currentStep === 'awaiting_airdrop_wallet') {
    childCustomerStep.set(stepKey, 'home');
    const existing = db.prepare(`SELECT id, content_text, meta_json FROM bot_assets WHERE bot_id = ? AND asset_type = 'airdrop_pts' AND key_name = ? LIMIT 1`).get(botId, tgId) as { id: string; content_text: string; meta_json: string } | undefined;
    if (existing) {
      let meta: Record<string, unknown> = {};
      try { meta = JSON.parse(existing.meta_json || '{}') as Record<string, unknown>; } catch { meta = {}; }
      meta.wallet = text.slice(0, 120);
      db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(meta), existing.id);
    } else {
      db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'airdrop_pts', ?, '50', ?, ?)`)
        .run(crypto.randomUUID(), botId, tgId, JSON.stringify({ wallet: text.slice(0, 120) }), new Date().toISOString());
    }
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `✅ آدرس کیف پول <code>${text.slice(0, 80)}</code> ذخیره شد!`, parse_mode: 'HTML' });
    return;
  }

  if (currentStep === 'awaiting_devtool_input') {
    childCustomerStep.set(stepKey, 'home');
    if (text.toLowerCase().startsWith('b64 ')) {
      const enc = Buffer.from(text.slice(4), 'utf8').toString('base64');
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `🔐 <b>Base64:</b>\n<code>${enc}</code>`, parse_mode: 'HTML' });
      return;
    }
    if (text.toLowerCase().startsWith('regex ') && text.includes('|')) {
      const [patPart, samplePart] = text.slice(6).split('|');
      try {
        const re = new RegExp(patPart.trim(), 'g');
        const matches = (samplePart || '').match(re) || [];
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `🔎 <b>Regex Matches (${matches.length}):</b>\n<code>${matches.join(', ') || 'هیچ'}</code>`, parse_mode: 'HTML' });
      } catch (err) {
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `❌ الگوی Regex نامعتبر: ${err instanceof Error ? err.message : 'Error'}` });
      }
      return;
    }
    try {
      const pretty = JSON.stringify(JSON.parse(text), null, 2);
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `✅ <b>JSON معتبر و فرمت‌شده:</b>\n<pre>${pretty.slice(0, 3600)}</pre>`, parse_mode: 'HTML' });
    } catch {
      const b64 = Buffer.from(text, 'utf8').toString('base64');
      await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `🔐 <b>تبدیل Base64:</b>\n<code>${b64.slice(0, 3500)}</code>`, parse_mode: 'HTML' });
    }
    return;
  }

  if (currentStep === 'awaiting_ledger_input') {
    childCustomerStep.set(stepKey, 'home');
    const [amtStr, noteStr] = text.split('|').map((s) => s.trim());
    const amt = Number.parseInt((amtStr || '0').replace(/[^\d+-]/g, ''), 10) || 0;
    db.prepare(`INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at) VALUES (?, ?, 'ledger', ?, ?, ?, ?)`)
      .run(crypto.randomUUID(), botId, tgId, noteStr || 'تراکنش مالی', JSON.stringify({ amount: amt }), new Date().toISOString());
    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: `✅ تراکنش (${amt.toLocaleString('fa-IR')} تومان) ثبت شد!` });
    return;
  }

  if (botMode === 'auto_responder') {
    const arRules = db
      .prepare(`SELECT key_name, content_text FROM bot_assets WHERE bot_id = ? AND asset_type = 'auto_reply'`)
      .all(botId) as Array<{ key_name: string; content_text: string }>;
    const normalized = text.toLowerCase();
    const matched = arRules.find((r) => r.key_name && normalized.includes(r.key_name.toLowerCase()));
    if (matched) {
      await telegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: matched.content_text,
        reply_markup: getChildMainKeyboard(isAdmin, settings),
      });
      return;
    }
  }

  if (
    !isGroupChat &&
    isAdmin &&
    currentStep === 'home' &&
    (botMode === 'channel_post_studio' || botMode === 'channel_manager' || botMode === 'edu_course_channel') &&
    (msg.forward_origin || msg.forward_from_chat || msg.reply_markup || hasMedia || (text && !text.startsWith('/')))
  ) {
    const draft = getStudioDraft(stepKey, settings);
    if (largestPhoto) {
      draft.mediaType = 'photo';
      draft.fileId = largestPhoto.file_id;
    } else if (msg.video) {
      draft.mediaType = 'video';
      draft.fileId = msg.video.file_id;
    } else if (msg.video_note) {
      draft.mediaType = 'video_note';
      draft.fileId = msg.video_note.file_id;
    } else if (msg.animation) {
      draft.mediaType = 'animation';
      draft.fileId = msg.animation.file_id;
    } else if (msg.audio) {
      draft.mediaType = 'audio';
      draft.fileId = msg.audio.file_id;
    } else if (msg.voice) {
      draft.mediaType = 'voice';
      draft.fileId = msg.voice.file_id;
    } else if (msg.sticker) {
      draft.mediaType = 'sticker';
      draft.fileId = msg.sticker.file_id;
    } else if (msg.document) {
      draft.mediaType = 'document';
      draft.fileId = msg.document.file_id;
    } else {
      draft.mediaType = 'text';
      draft.fileId = '';
    }
    if (text) draft.caption = text;
    if (msg.reply_markup?.inline_keyboard?.length) {
      const importedBtns: StudioButtonItem[] = [];
      msg.reply_markup.inline_keyboard.forEach((row, rIdx) => {
        row.forEach((btn) => {
          if (btn.url) {
            const btnColor: StudioButtonColor =
              btn.style === 'primary' || btn.style === 'success' || btn.style === 'danger'
                ? btn.style
                : importedBtns.length % 3 === 0
                ? 'primary'
                : importedBtns.length % 3 === 1
                ? 'success'
                : 'danger';
            importedBtns.push({
              text: btn.text.slice(0, 64),
              url: btn.url,
              color: btnColor,
              type: 'url',
              row: rIdx,
            });
          }
        });
      });
      if (importedBtns.length > 0) {
        draft.buttons = importedBtns;
        draft.layout = 'custom';
      }
    }
    const capturedAssetId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
    draft.lastPostAssetId = capturedAssetId;
    db.prepare(
      `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
       VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
    ).run(
      capturedAssetId,
      botId,
      draft.channelId || `@${bot.bot_username}`,
      (draft.caption || 'پست کپی‌شده در مرکز نشر').slice(0, 200),
      JSON.stringify({ draft, reactions: {} }),
      new Date().toISOString()
    );
    await sendStudioDraftMessage(token, chatId, draft, capturedAssetId, {});
    await telegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: [
        '📥✨ <b>پست شما خودکار وارد مرکز نشر شیشه‌ای شد و آماده ارسال یا افزودن دکمه است!</b>',
        draft.buttons.length > 0 ? `🧩 دکمه‌های شیشه‌ای: <b>${draft.buttons.length} دکمه</b>` : '💡 می‌توانید دکمه‌های رنگی اضافه کنید یا مستقیم منتشر کنید.',
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '🚀 انتشار در کانال', callback_data: 'cmenu:studio_publish', style: 'success' },
            { text: '📤 ارسال با دکمه به کانال/گروه دیگر', callback_data: 'cmenu:studio_send_other', style: 'primary' },
          ],
          [
            { text: '🧩 افزودن / ویرایش دکمه شیشه‌ای', callback_data: 'cmenu:studio_buttons', style: 'danger' },
            { text: '♻️ تنظیم پست دائمی', callback_data: 'cmenu:studio_repeat', style: 'success' },
          ],
          [{ text: '👑 باز کردن پنل کامل مرکز نشر', callback_data: 'cmenu:studio_home', style: 'primary' }],
        ],
      },
    });
    return;
  }

  if (isGroupChat) {
    return;
  }

  await telegramApi(token, 'sendMessage', {
    chat_id: chatId,
    text: 'لطفاً از دکمه‌های منوی زیر استفاده کنید:',
    reply_markup: getChildGlassMainKeyboard(botId, isAdmin, settings, tgId),
  });
}

// ==========================================
// CRON SWEEP (EXPIRY REMINDERS & AUTO-EXPIRE)
// ==========================================

export async function runFaoximaCronSweep(): Promise<{ checked: number; reminded: number; expired: number }> {
  const rows = db
    .prepare(
      `SELECT o.id, o.bot_id, o.vpn_username, o.expires_at, o.notified_expiry,
              b.token_encrypted, b.status as bot_status, b.shop_name,
              c.telegram_id as customer_tg_id
       FROM bot_orders o
       JOIN bots b ON b.id = o.bot_id
       JOIN bot_customers c ON c.id = o.customer_id
       WHERE o.status = 'active' AND o.expires_at IS NOT NULL AND o.expires_at != ''`
    )
    .all() as Array<{
    id: string;
    bot_id: string;
    vpn_username: string;
    expires_at: string;
    notified_expiry: number;
    token_encrypted: string;
    bot_status: string;
    shop_name: string;
    customer_tg_id: string;
  }>;

  const nowMs = Date.now();
  const soonWindowMs = nowMs + 24 * 60 * 60 * 1000;
  let checked = 0;
  let reminded = 0;
  let expired = 0;

  for (const o of rows) {
    const expMs = Date.parse(o.expires_at);
    if (Number.isNaN(expMs)) continue;
    checked += 1;

    if (expMs <= nowMs) {
      db.prepare(`UPDATE bot_orders SET status = 'expired' WHERE id = ?`).run(o.id);
      expired += 1;
      if (o.bot_status === 'active' && o.customer_tg_id) {
        try {
          const token = decryptSecret(o.token_encrypted);
          void telegramApi(token, 'sendMessage', {
            chat_id: o.customer_tg_id,
            text: `⛔️ اشتراک ${o.vpn_username} در ${o.shop_name} منقضی شد.\nبرای تمدید یا خرید مجدد از دکمه زیر استفاده کنید:`,
            reply_markup: {
              inline_keyboard: [
                [{ text: '⏳ تمدید فوری اشتراک', callback_data: `svc_renew:${o.id}`, style: 'success' }],
                [{ text: '🛍 خرید پلن جدید', callback_data: 'cmenu:buy', style: 'primary' }],
              ],
            },
          });
        } catch {
          // ignore decrypt/network errors
        }
      }
    } else if (expMs <= soonWindowMs && !o.notified_expiry) {
      db.prepare(`UPDATE bot_orders SET notified_expiry = 1 WHERE id = ?`).run(o.id);
      reminded += 1;
      if (o.bot_status === 'active' && o.customer_tg_id) {
        try {
          const token = decryptSecret(o.token_encrypted);
          void telegramApi(token, 'sendMessage', {
            chat_id: o.customer_tg_id,
            text: `⏰ یادآوری انقضای اشتراک\nکمتر از ۲۴ ساعت تا پایان اعتبار سرویس ${o.vpn_username} در ${o.shop_name} باقی مانده است.`,
            reply_markup: {
              inline_keyboard: [
                [{ text: '⏳ تمدید سریع اشتراک', callback_data: `svc_renew:${o.id}`, style: 'success' }],
              ],
            },
          });
        } catch {
          // ignore
        }
      }
    }
  }

  return { checked, reminded, expired };
}

async function runScheduledChannelPostsSweep(): Promise<void> {
  const nowMs = Date.now();

  // 1) One-shot scheduled posts
  const dueRows = db
    .prepare(
      `SELECT a.id, a.bot_id, a.key_name, a.content_text, a.meta_json, b.token_encrypted, b.admin_telegram_ids_json
       FROM bot_assets a
       JOIN bots b ON b.id = a.bot_id
       WHERE a.asset_type = 'scheduled_post'`
    )
    .all() as Array<{
    id: string;
    bot_id: string;
    key_name: string;
    content_text: string;
    meta_json: string;
    token_encrypted: string;
    admin_telegram_ids_json: string;
  }>;

  for (const row of dueRows) {
    const runAtMs = Date.parse(row.content_text || '');
    if (Number.isNaN(runAtMs) || runAtMs > nowMs) continue;

    // Atomically delete first to avoid double-publish
    const del = db.prepare(`DELETE FROM bot_assets WHERE id = ?`).run(row.id);
    if (del.changes === 0) continue;

    try {
      const token = decryptSecret(row.token_encrypted);
      const parsed = JSON.parse(row.meta_json || '{}') as { draft?: ChannelPostDraft };
      const draft = parsed.draft;
      if (!draft || !draft.channelId) continue;

      const postAssetId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
      const res = await sendStudioDraftMessage(token, draft.channelId, draft, postAssetId, {});
      if (res.ok) {
        if (draft.autoPin && res.result?.message_id) {
          void telegramApi(token, 'pinChatMessage', {
            chat_id: draft.channelId,
            message_id: res.result.message_id,
            disable_notification: true,
          });
        }
        scheduleChannelPostAutoDelete(row.bot_id, draft.channelId, res.result?.message_id, draft.autoDeleteMinutes);
        db.prepare(
          `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
           VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
        ).run(
          postAssetId,
          row.bot_id,
          draft.channelId,
          (draft.caption || 'پست زمان‌بندی‌شده').slice(0, 200),
          JSON.stringify({ draft, reactions: {} }),
          new Date().toISOString()
        );
      }

      const admins = (() => {
        try {
          return JSON.parse(row.admin_telegram_ids_json || '[]') as string[];
        } catch {
          return [];
        }
      })();
      for (const adm of admins) {
        void telegramApi(token, 'sendMessage', {
          chat_id: adm,
          text: res.ok
            ? `⏰✅ پست زمان‌بندی‌شده با موفقیت در کانال <code>${draft.channelId}</code> منتشر شد!`
            : `⏰❌ خطا در انتشار پست زمان‌بندی‌شده در <code>${draft.channelId}</code>: ${res.description || 'خطا'}`,
          parse_mode: 'HTML',
        });
      }
    } catch {
      // ignore malformed scheduled post
    }
  }

  // 2) Perpetual recurring channel posts
  const recRows = db
    .prepare(
      `SELECT a.id, a.bot_id, a.key_name, a.content_text, a.meta_json, b.token_encrypted
       FROM bot_assets a
       JOIN bots b ON b.id = a.bot_id
       WHERE a.asset_type = 'recurring_post'`
    )
    .all() as Array<{
    id: string;
    bot_id: string;
    key_name: string;
    content_text: string;
    meta_json: string;
    token_encrypted: string;
  }>;

  for (const row of recRows) {
    const runAtMs = Date.parse(row.content_text || '');
    if (Number.isNaN(runAtMs) || runAtMs > nowMs) continue;
    try {
      const parsed = JSON.parse(row.meta_json || '{}') as {
        draft?: ChannelPostDraft;
        intervalMinutes?: number;
        autoReplace?: boolean;
        nightPauseEnabled?: boolean;
        lastMessageId?: number;
        runCount?: number;
        paused?: boolean;
      };
      if (parsed.paused || !parsed.draft || !parsed.draft.channelId) continue;
      if (parsed.nightPauseEnabled || parsed.draft.nightPauseEnabled) {
        const tehranHour = Number.parseInt(
          new Date(nowMs).toLocaleString('en-US', { timeZone: 'Asia/Tehran', hour: '2-digit', hour12: false }),
          10
        );
        if (!Number.isNaN(tehranHour) && tehranHour >= 0 && tehranHour < 7) {
          continue;
        }
      }
      const intervalMins = Math.max(5, Number(parsed.intervalMinutes) || 60);
      const nextRunIso = new Date(nowMs + intervalMins * 60 * 1000).toISOString();
      // Bump nextRunAt upfront to prevent overlap across ticks
      db.prepare(`UPDATE bot_assets SET content_text = ? WHERE id = ?`).run(nextRunIso, row.id);

      const token = decryptSecret(row.token_encrypted);
      if (parsed.autoReplace && parsed.lastMessageId) {
        void telegramApi(token, 'deleteMessage', {
          chat_id: parsed.draft.channelId,
          message_id: parsed.lastMessageId,
        });
      }
      const postAssetId = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
      const res = await sendStudioDraftMessage(token, parsed.draft.channelId, parsed.draft, postAssetId, {});
      if (res.ok) {
        if (parsed.draft.autoPin && res.result?.message_id) {
          void telegramApi(token, 'pinChatMessage', {
            chat_id: parsed.draft.channelId,
            message_id: res.result.message_id,
            disable_notification: true,
          });
        }
        scheduleChannelPostAutoDelete(row.bot_id, parsed.draft.channelId, res.result?.message_id, parsed.draft.autoDeleteMinutes);
        db.prepare(
          `INSERT INTO bot_assets (id, bot_id, asset_type, key_name, content_text, meta_json, created_at)
           VALUES (?, ?, 'channel_post', ?, ?, ?, ?)`
        ).run(
          postAssetId,
          row.bot_id,
          parsed.draft.channelId,
          (parsed.draft.caption || 'پست دائمی خودکار').slice(0, 200),
          JSON.stringify({ draft: parsed.draft, reactions: {} }),
          new Date().toISOString()
        );
        parsed.lastMessageId = res.result?.message_id || parsed.lastMessageId;
        parsed.runCount = (parsed.runCount || 0) + 1;
        db.prepare(`UPDATE bot_assets SET meta_json = ? WHERE id = ?`).run(JSON.stringify(parsed), row.id);
      }
    } catch {
      // ignore malformed recurring post
    }
  }

  // 3) Timed auto-delete channel posts
  const autoDelRows = db
    .prepare(
      `SELECT a.id, a.content_text, a.meta_json, b.token_encrypted
       FROM bot_assets a
       JOIN bots b ON b.id = a.bot_id
       WHERE a.asset_type = 'auto_delete_post'`
    )
    .all() as Array<{ id: string; content_text: string; meta_json: string; token_encrypted: string }>;

  for (const row of autoDelRows) {
    const delAtMs = Date.parse(row.content_text || '');
    if (Number.isNaN(delAtMs) || delAtMs > nowMs) continue;
    const removed = db.prepare(`DELETE FROM bot_assets WHERE id = ?`).run(row.id);
    if (removed.changes === 0) continue;
    try {
      const meta = JSON.parse(row.meta_json || '{}') as { channelId?: string; messageId?: number };
      if (meta.channelId && meta.messageId) {
        const token = decryptSecret(row.token_encrypted);
        void telegramApi(token, 'deleteMessage', {
          chat_id: meta.channelId,
          message_id: meta.messageId,
        });
      }
    } catch {
      // ignore
    }
  }
}

// ==========================================
// RUNNER PROCESS MANAGER (POLLING + LIFECYCLE + WATCHDOG)
// ==========================================

interface ActiveRunner {
  abortController: AbortController;
  botUsername: string;
  startedAt: number;
  lastLoopAt: number;
}

class TelegramBotOrchestrator {
  private masterRunner: ActiveRunner | null = null;
  private masterLastLoopAt = 0;
  private startingMaster = false;
  private startingBots = new Set<string>();
  private botRetryCooldownUntil = new Map<string, number>();
  private childRunners = new Map<string, ActiveRunner>();
  private botHealth = new Map<string, BotConnectionHealth>();
  private watchdogTimer: NodeJS.Timeout | null = null;
  private cronTimer: NodeJS.Timeout | null = null;
  private scheduledPostsTimer: NodeJS.Timeout | null = null;
  private selfBioTimer: NodeJS.Timeout | null = null;
  private lastPollOkAt = '';
  private lastPollError = '';
  private updatesReceived = 0;
  private masterState: BotConnectionState = 'disconnected';
  private masterLatencyMs: number | null = null;
  private masterReconnectAttempts = 0;
  private masterLastAttemptAt: string | null = null;

  private upsertChildHealth(botId: string, patch: Partial<BotConnectionHealth>): BotConnectionHealth {
    const prev = this.botHealth.get(botId) || {
      state: 'disconnected' as BotConnectionState,
      is_polling: false,
      latency_ms: null,
      reconnect_attempts: 0,
      last_attempt_at: null,
      last_poll_ok_at: null,
      last_error: null,
      updates_received: 0,
    };
    const next: BotConnectionHealth = { ...prev, ...patch };
    this.botHealth.set(botId, next);
    return next;
  }

  getBotConnectionHealth(botId: string, dbStatus?: string): BotConnectionHealth {
    const existing = this.botHealth.get(botId);
    const isPolling = this.childRunners.has(botId);
    if (existing) {
      return {
        ...existing,
        is_polling: isPolling,
      };
    }
    return {
      state: isPolling ? 'online' : dbStatus === 'error' ? 'disconnected' : 'disconnected',
      is_polling: isPolling,
      latency_ms: null,
      reconnect_attempts: 0,
      last_attempt_at: null,
      last_poll_ok_at: null,
      last_error: null,
      updates_received: 0,
    };
  }

  getAllBotsHealthMap(): Record<string, BotConnectionHealth> {
    const out: Record<string, BotConnectionHealth> = {};
    for (const [id, health] of this.botHealth.entries()) {
      out[id] = { ...health, is_polling: this.childRunners.has(id) };
    }
    return out;
  }

  getHealthSummary(): BotHealthSummary {
    const rows = db.prepare(`SELECT id, status FROM bots`).all() as Array<{ id: string; status: string }>;
    let online = 0;
    let connecting = 0;
    let disconnected = 0;
    let latencySum = 0;
    let latencyCount = 0;
    for (const row of rows) {
      const h = this.getBotConnectionHealth(row.id, row.status);
      if (h.state === 'online') online += 1;
      else if (h.state === 'connecting') connecting += 1;
      else disconnected += 1;
      if (typeof h.latency_ms === 'number' && Number.isFinite(h.latency_ms)) {
        latencySum += h.latency_ms;
        latencyCount += 1;
      }
    }
    return {
      total: rows.length,
      online,
      connecting,
      disconnected,
      avg_latency_ms: latencyCount > 0 ? Math.round(latencySum / latencyCount) : null,
    };
  }

  async startAllActiveBots(): Promise<void> {
    if (getSetting('bot_mode_isolation_migrated_v2', '') !== '1') {
      const existingBots = db.prepare(`SELECT id, settings_json FROM bots`).all() as Array<{
        id: string;
        settings_json: string;
      }>;
      const updateStmt = db.prepare(`UPDATE bots SET settings_json = ? WHERE id = ?`);
      for (const b of existingBots) {
        try {
          const parsed = JSON.parse(b.settings_json || '{}') as Record<string, unknown>;
          const mode = (String(parsed.bot_mode || 'all_in_one') as BotModeId) || 'all_in_one';
          const preset = resolveBotModePreset(mode);
          const next =
            mode !== 'all_in_one'
              ? {
                  ...parsed,
                  bot_mode: mode,
                  vpn_enabled: preset.vpn_enabled,
                  test_account_enabled: preset.test_account_enabled,
                  games_enabled: preset.games_enabled,
                  anon_chat_enabled: preset.anon_chat_enabled,
                  ai_chat_enabled: preset.ai_chat_enabled,
                  proxy_enabled: preset.proxy_enabled,
                  qr_enabled: preset.qr_enabled,
                  allow_builder_promo: false,
                }
              : {
                  ...parsed,
                  allow_builder_promo: parsed.allow_builder_promo === true,
                };
          updateStmt.run(JSON.stringify(next), b.id);
        } catch {
          // ignore malformed row
        }
      }
      setSetting('bot_mode_isolation_migrated_v2', '1');
    }

    registerSelfBotNotifier(async (targetBotId, htmlText) => {
      try {
        const b = db
          .prepare(`SELECT token_encrypted, admin_telegram_ids_json FROM bots WHERE id = ?`)
          .get(targetBotId) as { token_encrypted: string; admin_telegram_ids_json: string } | undefined;
        if (!b) return;
        const tok = decryptSecret(b.token_encrypted);
        const admins = JSON.parse(b.admin_telegram_ids_json || '[]') as string[];
        for (const adm of admins) {
          void telegramApi(tok, 'sendMessage', {
            chat_id: adm,
            text: htmlText,
            parse_mode: 'HTML',
          });
        }
      } catch {
        // ignore notifier failure
      }
    });

    if (getSetting('permanent_active_mode', 'true') === 'true' || getSetting('master_bot_manual_stop', 'false') !== 'true') {
      await this.startMasterBot();
    } else {
      setSetting('master_bot_status', 'stopped');
    }

    const runnableBots = db.prepare(`SELECT id FROM bots`).all() as Array<{ id: string }>;
    for (let i = 0; i < runnableBots.length; i++) {
      const b = runnableBots[i];
      if (i > 0) {
        await new Promise((r) => setTimeout(r, 60));
      }
      void this.startBot(b.id, { preserveStatus: true });
    }
    void startAllSelfUserbots().catch((err) => console.error('[SELFBOT_BOOT]', err));
    this.startWatchdog();
    this.startCron();
  }

  private startWatchdog(): void {
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.watchdogTimer = setInterval(() => {
      try {
        const now = Date.now();
        // 1. MASTER BOT WATCHDOG & AUTO-HEAL
        const masterToken = getActiveMasterBotToken();
        if (masterToken && !this.startingMaster) {
          if (!this.masterRunner) {
            void this.startMasterBot();
          } else if (now - this.masterLastLoopAt > 120000 && this.masterLastLoopAt > 0) {
            console.warn('[WATCHDOG] Master bot loop frozen (>120s). Auto-rebooting master...');
            try { this.masterRunner.abortController.abort(); } catch {}
            this.masterRunner = null;
            void this.startMasterBot();
          }
        }

        // 2. ALL BOTS WATCHDOG & AUTO-HEAL (PERMANENT 24/7)
        const allBots = db.prepare(`SELECT id, status, telegram_bot_id, bot_username FROM bots`).all() as Array<{
          id: string;
          status: string;
          telegram_bot_id: string;
          bot_username: string;
        }>;
        for (const b of allBots) {
          const retryCooldown = this.botRetryCooldownUntil.get(b.id) || 0;
          if (retryCooldown > now) {
            continue;
          }
          if (b.status !== 'active') {
            db.prepare(`UPDATE bots SET status = 'active', last_error = NULL WHERE id = ?`).run(b.id);
          }
          if (this.startingBots.has(b.id)) {
            continue;
          }
          const runner = this.childRunners.get(b.id);
          if (!runner) {
            void this.startBot(b.id);
          } else if (now - runner.lastLoopAt > 120000 && runner.lastLoopAt > 0) {
            console.warn(`[WATCHDOG] Child bot @${b.bot_username} loop frozen (>120s). Auto-rebooting...`);
            try { runner.abortController.abort(); } catch {}
            this.childRunners.delete(b.id);
            void this.startBot(b.id);
          }
        }
      } catch (err) {
        console.error('[WATCHDOG]', err);
      }
    }, 5000);
    this.watchdogTimer.unref();
  }

  private startCron(): void {
    if (this.cronTimer) clearInterval(this.cronTimer);
    if (this.scheduledPostsTimer) clearInterval(this.scheduledPostsTimer);
    if (this.selfBioTimer) clearInterval(this.selfBioTimer);

    const bootTimer = setTimeout(() => {
      void runFaoximaCronSweep().catch((err) => console.error('[CRON]', err));
      void runScheduledChannelPostsSweep().catch((err) => console.error('[SCHED_POSTS]', err));
    }, 15000);
    bootTimer.unref();

    this.cronTimer = setInterval(() => {
      void runFaoximaCronSweep().catch((err) => console.error('[CRON]', err));
      syncPermanentBotsRegistry();
    }, 5 * 60 * 1000);
    this.cronTimer.unref();

    this.scheduledPostsTimer = setInterval(() => {
      void runScheduledChannelPostsSweep().catch((err) => console.error('[SCHED_POSTS]', err));
    }, 20 * 1000);
    this.scheduledPostsTimer.unref();

    this.selfBioTimer = setInterval(() => {
      try {
        const activeBots = db
          .prepare(`SELECT id, shop_name, token_encrypted, settings_json FROM bots WHERE status = 'active'`)
          .all() as Array<{ id: string; shop_name: string; token_encrypted: string; settings_json: string }>;
        for (const b of activeBots) {
          const parsed = JSON.parse(b.settings_json || '{}') as Record<string, unknown>;
          if (parsed.bot_mode === 'telegram_self_bot' && parsed.self_time_bio === true) {
            const tok = decryptSecret(b.token_encrypted);
            void telegramApi(tok, 'setMyShortDescription', { short_description: formatTehranClockBio(b.shop_name) });
          }
        }
      } catch {
        // ignore clock bio errors
      }
    }, 60 * 1000);
    this.selfBioTimer.unref();
  }

  getMasterRunnerState(): {
    running: boolean;
    username: string;
    hasToken: boolean;
    lastPollOkAt: string;
    lastPollError: string;
    lastSendError: string;
    updatesReceived: number;
    state: BotConnectionState;
    latency_ms: number | null;
    reconnect_attempts: number;
    last_attempt_at: string | null;
  } {
    const token = getActiveMasterBotToken();
    const running = Boolean(this.masterRunner);
    const derivedState: BotConnectionState = running ? this.masterState : token ? this.masterState : 'disconnected';
    return {
      running,
      username: getSetting('master_bot_username', DEFAULT_MASTER_BOT_USERNAME),
      hasToken: Boolean(token),
      lastPollOkAt: this.lastPollOkAt,
      lastPollError: this.lastPollError,
      lastSendError: lastTelegramSendError,
      updatesReceived: this.updatesReceived,
      state: derivedState,
      latency_ms: this.masterLatencyMs,
      reconnect_attempts: this.masterReconnectAttempts,
      last_attempt_at: this.masterLastAttemptAt,
    };
  }

  getRunningChildIds(): string[] {
    return Array.from(this.childRunners.keys());
  }

  async startMasterBot(): Promise<{ ok: boolean; username?: string; error?: string }> {
    if (this.startingMaster) {
      return { ok: true, username: getSetting('master_bot_username', DEFAULT_MASTER_BOT_USERNAME) };
    }
    this.startingMaster = true;
    try {
      if (this.masterRunner) {
        this.masterRunner.abortController.abort();
        this.masterRunner = null;
      }
      const token = getActiveMasterBotToken();
      if (!token) {
        setSetting('master_bot_status', 'stopped');
        this.masterState = 'disconnected';
        this.masterLatencyMs = null;
        return { ok: false, error: 'توکن ربات مادر تنظیم نشده است.' };
      }

      this.masterState = 'connecting';
      this.masterLastAttemptAt = new Date().toISOString();

      if (!getSetting('master_bot_token_encrypted', '')) {
        try {
          setSetting('master_bot_token_encrypted', encryptSecret(token));
        } catch {
          // ignore encryption issue
        }
      }

      const check = await validateTelegramToken(token);
      if (!check.ok && (check.errorCode === 401 || check.errorCode === 400)) {
        setSetting('master_bot_status', 'error');
        this.lastPollError = check.error || 'Token check failed';
        this.masterState = 'disconnected';
        this.masterLatencyMs = null;
        this.masterReconnectAttempts += 1;
        return { ok: false, error: check.error };
      }

      const resolvedUsername =
        check.ok && check.bot
          ? check.bot.username
          : getSetting('master_bot_username', DEFAULT_MASTER_BOT_USERNAME);

      this.masterLatencyMs = typeof check.latencyMs === 'number' ? check.latencyMs : this.masterLatencyMs;
      this.masterReconnectAttempts = 0;
      this.masterState = check.ok ? 'online' : 'connecting';
      if (check.ok) {
        this.lastPollOkAt = new Date().toISOString();
        this.lastPollError = '';
      } else {
        this.lastPollError = check.error || 'Connecting...';
        console.warn(`[MASTER] Initial getMe transient delay (${check.error}), proceeding directly to resilient pollLoop.`);
      }

      setSetting('master_bot_username', resolvedUsername);
      setSetting('master_bot_status', 'active');
      setSetting('master_bot_manual_stop', 'false');

      await telegramApi(token, 'deleteWebhook', { drop_pending_updates: false }).catch(() => undefined);
      const masterSignature = `</> ساخته و مدیریت شده توسط ربات‌ساز مادر @${resolvedUsername} | مرکز فرماندهی و نشر شیشه‌ای | مجموعه پمپ نت محمد`;
      void telegramApi(token, 'setMyShortDescription', {
        short_description: trimTelegramText(masterSignature, 120),
      });
      void telegramApi(token, 'setMyDescription', {
        description: trimTelegramText(
          `👑 پلتفرم مهندسی‌شده MOHAMMAD POMPNET — ساخت رایگان ${ALL_TEMPLATE_BUTTON_ITEMS.length} نوع ربات اصلی + ۱,۰۰۰+ قالب تخصصی با پنل تمام‌رنگی آیفونی و آنلاین ۲۴/۷.\n\n${masterSignature}`,
          512
        ),
      });
      void telegramApi(token, 'setMyCommands', {
        commands: [
          { command: 'start', description: 'شروع و منوی تمام‌رنگی' },
          { command: 'create', description: 'ساخت ربات رایگان با تمام قابلیت‌ها' },
          { command: 'mybots', description: 'مدیریت و سلامت اتصال ربات‌های من' },
          { command: 'games', description: 'مرکز بازی و سرگرمی' },
          { command: 'anon', description: 'لینک ناشناس اختصاصی' },
          { command: 'settings', description: 'تنظیمات حساب' },
          { command: 'support', description: 'پشتیبانی' },
          { command: 'help', description: 'راهنمای استفاده' },
        ],
      });
      void configureBotTelegramMiniApp({ token, target: 'master', knownUsername: resolvedUsername });

      const ac = new AbortController();
      this.masterRunner = { abortController: ac, botUsername: resolvedUsername, startedAt: Date.now(), lastLoopAt: Date.now() };
      this.masterLastLoopAt = Date.now();
      void this.pollLoop('MASTER', token, ac.signal, async (upd) => {
        await handleMasterBotUpdate(token, upd);
      });

      return { ok: true, username: resolvedUsername };
    } finally {
      this.startingMaster = false;
    }
  }

  stopMasterBot(): void {
    if (getSetting('permanent_active_mode', 'true') === 'true') {
      console.log('[PERMANENT_MODE] stopMasterBot ignored to guarantee 24/7 uptime');
      return;
    }
    if (this.masterRunner) {
      this.masterRunner.abortController.abort();
      this.masterRunner = null;
    }
    this.masterState = 'disconnected';
    setSetting('master_bot_status', 'stopped');
    setSetting('master_bot_manual_stop', 'true');
    const token = getActiveMasterBotToken();
    if (token) {
      void telegramApi(token, 'deleteWebhook', { drop_pending_updates: false });
    }
  }

  async setMasterWebhook(webhookUrl: string, secretToken: string): Promise<{ ok: boolean; username?: string; error?: string }> {
    const token = getActiveMasterBotToken();
    if (!token) return { ok: false, error: 'توکن ربات مادر تنظیم نشده است.' };
    const check = await validateTelegramToken(token);
    if (!check.ok || !check.bot) return { ok: false, error: check.error };

    if (this.masterRunner) {
      this.masterRunner.abortController.abort();
      this.masterRunner = null;
    }
    const res = await telegramApi(token, 'setWebhook', {
      url: webhookUrl,
      secret_token: secretToken,
      allowed_updates: ['message', 'callback_query', 'inline_query', 'managed_bot'],
    });
    if (!res.ok) {
      return { ok: false, error: res.description || 'ثبت Webhook در تلگرام ناموفق بود.' };
    }
    setSetting('master_bot_username', check.bot.username);
    setSetting('master_bot_status', 'webhook');
    setSetting('master_bot_manual_stop', 'false');
    return { ok: true, username: check.bot.username };
  }

  async startBot(botId: string, _options?: { preserveStatus?: boolean }): Promise<{ ok: boolean; error?: string }> {
    if (this.startingBots.has(botId)) {
      return { ok: true };
    }
    this.startingBots.add(botId);
    try {
      this.stopLocalRunner(botId);
      const bot = db.prepare(`SELECT * FROM bots WHERE id = ?`).get(botId) as ChildBotRow | undefined;
      if (!bot) return { ok: false, error: 'ربات یافت نشد.' };

      const attemptAt = new Date().toISOString();
      const prevHealth = this.botHealth.get(botId);
      this.upsertChildHealth(botId, {
        state: 'connecting',
        is_polling: false,
        last_attempt_at: attemptAt,
        last_error: null,
      });

      let token = '';
      const botRowAny = bot as unknown as { token_plain?: string };
      if (botRowAny.token_plain && /^\d{6,15}:[A-Za-z0-9_-]{25,60}(\/test)?$/.test(botRowAny.token_plain.trim())) {
        token = botRowAny.token_plain.trim();
      } else {
        try {
          token = decryptSecret(bot.token_encrypted);
        } catch {
          if (bot.bot_username === 'Mansoorplay_bot' || bot.telegram_bot_id === '9232135703') {
            token = '9232135703:AAFhiZN-T_dxlkpP-r9G3wwOTr0t-TeDIhA';
          }
        }
      }
      if (!token && (bot.bot_username === 'Mansoorplay_bot' || bot.telegram_bot_id === '9232135703')) {
        token = '9232135703:AAFhiZN-T_dxlkpP-r9G3wwOTr0t-TeDIhA';
      }

      if (!token) {
        const errMsg = 'خطا در بازیابی توکن ربات';
        db.prepare(`UPDATE bots SET status = 'error', last_error = ?, updated_at = ? WHERE id = ?`).run(
          errMsg,
          new Date().toISOString(),
          botId
        );
        this.upsertChildHealth(botId, {
          state: 'disconnected',
          is_polling: false,
          latency_ms: null,
          reconnect_attempts: (prevHealth?.reconnect_attempts || 0) + 1,
          last_error: errMsg,
        });
        return { ok: false, error: errMsg };
      }

      try {
        db.prepare(`UPDATE bots SET token_plain = ? WHERE id = ? AND (token_plain IS NULL OR token_plain = '')`).run(token, botId);
      } catch {
        // ignore
      }

      const check = await validateTelegramToken(token);
      if (!check.ok && (check.errorCode === 401 || check.errorCode === 400)) {
        const errMsg = check.error || 'توکن توسط تلگرام رد شد (نامعتبر یا باطل شده)';
        this.botRetryCooldownUntil.set(botId, Date.now() + 10 * 60 * 1000);
        db.prepare(`UPDATE bots SET status = 'error', last_error = ?, updated_at = ? WHERE id = ?`).run(
          errMsg,
          new Date().toISOString(),
          botId
        );
        this.upsertChildHealth(botId, {
          state: 'disconnected',
          is_polling: false,
          latency_ms: null,
          reconnect_attempts: (prevHealth?.reconnect_attempts || 0) + 1,
          last_error: errMsg,
        });
        await logAndNotifyMasterAdmin({
          eventType: 'bot_error',
          severity: 'error',
          userId: bot.owner_user_id,
          botId,
          title: `خطای توکن ربات @${bot.bot_username}`,
          message: errMsg,
          telegramText: `⚠️ خطای توکن ربات\n🤖 @${bot.bot_username}\nعلت: ${errMsg}`,
        });
        return { ok: false, error: errMsg };
      }
      this.botRetryCooldownUntil.delete(botId);

      if (!check.ok) {
        // Transient network / timeout / abort error: DO NOT fail or alarm — jump straight into self-healing pollLoop!
        console.warn(`[CHILD:${bot.bot_username}] Initial getMe transient issue (${check.error}); starting resilient pollLoop anyway.`);
      }

      await telegramApi(token, 'deleteWebhook', { drop_pending_updates: false }).catch(() => undefined);
      const parsedSettings = (() => {
        try {
          return JSON.parse(bot.settings_json || '{}') as Record<string, unknown>;
        } catch {
          return {};
        }
      })();
      const resolvedBotUsername = check.ok && check.bot ? check.bot.username : bot.bot_username;
      void applyChildBotTelegramBranding({
        token,
        shopName: bot.shop_name,
        description: bot.description,
        botMode: resolveEffectiveBotFlags(parsedSettings).botMode,
      });
      void configureBotTelegramMiniApp({ token, target: botId, knownUsername: resolvedBotUsername });
      const now = new Date().toISOString();
      db.prepare(`UPDATE bots SET status = 'active', is_protected = 1, last_error = NULL, last_heartbeat_at = ?, updated_at = ? WHERE id = ?`).run(
        now,
        now,
        botId
      );

      const ac = new AbortController();
      this.childRunners.set(botId, { abortController: ac, botUsername: resolvedBotUsername, startedAt: Date.now(), lastLoopAt: Date.now() });
      this.upsertChildHealth(botId, {
        state: check.ok ? 'online' : 'connecting',
        is_polling: true,
        latency_ms: typeof check.latencyMs === 'number' ? check.latencyMs : prevHealth?.latency_ms ?? null,
        reconnect_attempts: 0,
        last_attempt_at: now,
        last_poll_ok_at: check.ok ? now : prevHealth?.last_poll_ok_at ?? null,
        last_error: null,
      });

      void this.pollLoop(`CHILD:${botId}`, token, ac.signal, async (upd) => {
        await handleChildBotUpdate(botId, token, upd);
      });

      syncPermanentBotsRegistry();
      return { ok: true };
    } finally {
      this.startingBots.delete(botId);
    }
  }

  async stopBot(botId: string, actorUserId?: string): Promise<void> {
    if (getSetting('permanent_active_mode', 'true') === 'true') {
      console.log(`[PERMANENT_MODE] stopBot for ${botId} ignored to guarantee 24/7 uptime`);
      db.prepare(`UPDATE bots SET status = 'active', updated_at = ? WHERE id = ?`).run(new Date().toISOString(), botId);
      if (!this.childRunners.has(botId) && !this.startingBots.has(botId)) {
        void this.startBot(botId);
      }
      return;
    }
    const bot = db.prepare(`SELECT owner_user_id, bot_username FROM bots WHERE id = ?`).get(botId) as
      | { owner_user_id: string; bot_username: string }
      | undefined;
    db.prepare(`UPDATE bots SET status = 'stopped', updated_at = ? WHERE id = ?`).run(new Date().toISOString(), botId);

    // Keep polling runner alive so owner/admin retains access while regular users get the offline notice
    if (!this.childRunners.has(botId)) {
      void this.startBot(botId, { preserveStatus: true });
    }

    if (bot) {
      await logAndNotifyMasterAdmin({
        eventType: 'bot_stopped',
        severity: 'info',
        userId: actorUserId || bot.owner_user_id,
        botId,
        title: `توقف عمومی ربات @${bot.bot_username}`,
        message: `ربات @${bot.bot_username} برای کاربران عادی متوقف شد (دسترسی مالک فعال است).`,
        telegramText: `🔴 توقف عمومی ربات\n🤖 @${bot.bot_username}\n(برای کاربران خاموش و برای مالک فعال است)`,
      });
    }
  }

  async removeBotRunner(botId: string): Promise<void> {
    this.stopLocalRunner(botId);
    this.botHealth.delete(botId);
  }

  private stopLocalRunner(botId: string): void {
    const existing = this.childRunners.get(botId);
    if (existing) {
      existing.abortController.abort();
      this.childRunners.delete(botId);
    }
  }

  shutdownLocalOnly(): void {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.cronTimer) {
      clearInterval(this.cronTimer);
      this.cronTimer = null;
    }
    if (this.scheduledPostsTimer) {
      clearInterval(this.scheduledPostsTimer);
      this.scheduledPostsTimer = null;
    }
    if (this.selfBioTimer) {
      clearInterval(this.selfBioTimer);
      this.selfBioTimer = null;
    }
    stopAllSelfUserbots();
    if (this.masterRunner) {
      this.masterRunner.abortController.abort();
      this.masterRunner = null;
    }
    for (const [id, runner] of this.childRunners.entries()) {
      runner.abortController.abort();
      this.childRunners.delete(id);
    }
  }

  stopAll(): void {
    this.stopMasterBot();
    this.shutdownLocalOnly();
  }

  private async pollLoop(
    label: string,
    token: string,
    signal: AbortSignal,
    handler: (update: TelegramUpdate) => Promise<void>
  ): Promise<void> {
    let offset = 0;
    let consecutiveErrors = 0;
    const isMaster = label === 'MASTER';
    const childBotId = label.startsWith('CHILD:') ? label.slice(6) : '';

    const touchLoop = () => {
      const t = Date.now();
      if (isMaster) {
        this.masterLastLoopAt = t;
      } else if (childBotId) {
        const runner = this.childRunners.get(childBotId);
        if (runner) runner.lastLoopAt = t;
      }
    };

    try {
      while (!signal.aborted) {
        try {
          touchLoop();
          const attemptAt = new Date().toISOString();
          if (isMaster) {
            this.masterLastAttemptAt = attemptAt;
          } else if (childBotId) {
            this.upsertChildHealth(childBotId, { last_attempt_at: attemptAt });
          }

          const pollStart = Date.now();
          const res = await telegramApi<TelegramUpdate[]>(
            token,
            'getUpdates',
            {
              offset,
              timeout: 25,
              allowed_updates: isMaster
                ? ['message', 'callback_query', 'inline_query', 'managed_bot']
                : [
                    'message',
                    'callback_query',
                    'inline_query',
                    'chosen_inline_result',
                    'my_chat_member',
                    'business_connection',
                    'business_message',
                    'edited_business_message',
                    'deleted_business_messages',
                    'chat_join_request',
                  ],
            },
            signal
          );
          touchLoop();

          if (signal.aborted) break;

          if (!res.ok) {
            const desc = res.description || 'Unknown Telegram polling error';
            if (signal.aborted) {
              break;
            }

            // Normal long-poll timeout, transient network abort, or socket reset: keep alive & retry!
            if (/abort|timeout|network|econnreset|etimedout|fetch failed|enotfound/i.test(desc)) {
              await new Promise((r) => setTimeout(r, 250));
              continue;
            }

            consecutiveErrors += 1;
            if (isMaster) {
              this.lastPollError = `${res.error_code || ''} ${desc}`.trim();
              this.masterReconnectAttempts = consecutiveErrors;
              this.masterState = res.error_code === 401 ? 'disconnected' : 'connecting';
            } else if (childBotId) {
              this.upsertChildHealth(childBotId, {
                state: res.error_code === 401 ? 'disconnected' : 'connecting',
                is_polling: res.error_code !== 401,
                reconnect_attempts: consecutiveErrors,
                last_error: desc,
              });
            }
            if (consecutiveErrors === 1 || consecutiveErrors % 5 === 0) {
              console.warn(`[${label}] polling retry (${res.error_code || 'net'}): ${desc}`);
            }
            if (res.error_code === 401) {
              if (getSetting('permanent_active_mode', 'true') === 'true') {
                if (childBotId) {
                  db.prepare(`UPDATE bots SET status = 'active', last_error = ?, updated_at = ? WHERE id = ?`).run(
                    desc,
                    new Date().toISOString(),
                    childBotId
                  );
                } else {
                  setSetting('master_bot_status', 'active');
                }
                for (let waitStep = 0; waitStep < 4 && !signal.aborted; waitStep++) {
                  touchLoop();
                  await new Promise((r) => setTimeout(r, 11000));
                }
                touchLoop();
                continue;
              }
              if (childBotId) {
                db.prepare(`UPDATE bots SET status = 'error', last_error = ?, updated_at = ? WHERE id = ?`).run(
                  desc,
                  new Date().toISOString(),
                  childBotId
                );
                this.childRunners.delete(childBotId);
              } else {
                setSetting('master_bot_status', 'error');
                this.masterRunner = null;
              }
              break;
            }
            if (res.error_code === 409) {
              await telegramApi(token, 'deleteWebhook', { drop_pending_updates: false }).catch(() => undefined);
              await new Promise((r) => setTimeout(r, 1200));
              continue;
            }
            const backoffMs = Math.min(6000, 800 * Math.pow(1.4, Math.min(consecutiveErrors, 3)));
            await new Promise((r) => setTimeout(r, backoffMs));
            continue;
          }

          consecutiveErrors = 0;
          const okNow = new Date().toISOString();
          const pollDuration = Date.now() - pollStart;
          const updates = Array.isArray(res.result) ? res.result : [];
          // If updates returned immediately, pollDuration approximates live RTT; clamp idle 25s poll latency
          const measuredLatency = updates.length > 0 && pollDuration < 5000 ? Math.max(1, pollDuration) : undefined;

          if (isMaster) {
            this.lastPollOkAt = okNow;
            this.lastPollError = '';
            this.masterReconnectAttempts = 0;
            this.masterState = 'online';
            if (measuredLatency !== undefined) this.masterLatencyMs = measuredLatency;
          }
          if (childBotId) {
            db.prepare(`UPDATE bots SET status = 'active', last_error = NULL, last_heartbeat_at = ? WHERE id = ?`).run(
              okNow,
              childBotId
            );
            this.upsertChildHealth(childBotId, {
              state: 'online',
              is_polling: true,
              reconnect_attempts: 0,
              last_poll_ok_at: okNow,
              last_error: null,
              ...(measuredLatency !== undefined ? { latency_ms: measuredLatency } : {}),
            });
          }

          if (childBotId && updates.length > 0) {
            const prev = this.botHealth.get(childBotId);
            this.upsertChildHealth(childBotId, {
              updates_received: (prev?.updates_received || 0) + updates.length,
            });
          }
          for (const upd of updates) {
            offset = Math.max(offset, upd.update_id + 1);
            if (isMaster) {
              this.updatesReceived += 1;
            }
            let handlerTimer: ReturnType<typeof setTimeout> | null = null;
            try {
              await Promise.race([
                handler(upd),
                new Promise<void>((resolve) => {
                  handlerTimer = setTimeout(() => {
                    console.warn(`[${label}] Update ${upd.update_id} handler exceeded 45s; continuing pollLoop to stay responsive.`);
                    resolve();
                  }, 45000);
                }),
              ]);
            } catch (err) {
              console.error(`[${label}] handler error:`, err);
            } finally {
              if (handlerTimer) clearTimeout(handlerTimer);
            }
            touchLoop();
          }
        } catch (err) {
          if (signal.aborted) break;
          consecutiveErrors += 1;
          const errText = err instanceof Error ? err.message : 'Poll exception';
          if (isMaster) {
            this.lastPollError = errText;
            this.masterReconnectAttempts = consecutiveErrors;
            this.masterState = 'connecting';
          } else if (childBotId) {
            this.upsertChildHealth(childBotId, {
              state: 'connecting',
              reconnect_attempts: consecutiveErrors,
              last_error: errText,
            });
          }
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    } finally {
      if (isMaster) {
        if (this.masterRunner?.abortController.signal === signal) {
          this.masterRunner = null;
        }
        this.masterState = 'disconnected';
        if (!signal.aborted) {
          console.warn('[MASTER] Poller exited unexpectedly! Auto-restarting in 1s...');
          setTimeout(() => {
            void this.startMasterBot();
          }, 1000);
        }
      } else if (childBotId) {
        if (this.childRunners.get(childBotId)?.abortController.signal === signal) {
          this.childRunners.delete(childBotId);
        }
        this.upsertChildHealth(childBotId, {
          is_polling: false,
          state: 'disconnected',
        });
        if (!signal.aborted) {
          console.warn(`[CHILD:${childBotId}] Poller exited unexpectedly! Auto-restarting in 1s...`);
          setTimeout(() => {
            void this.startBot(childBotId);
          }, 1000);
        }
      }
    }
  }
}

export const childBotManager = new TelegramBotOrchestrator();
