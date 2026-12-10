export interface UserProfile {
  id: string;
  telegram_id: string | null;
  username: string;
  full_name: string;
  email: string | null;
  role: 'super_admin' | 'user';
  status: 'active' | 'banned';
  ban_reason?: string | null;
  max_bots_limit: number;
  ai_daily_limit: number;
  ai_used_today: number;
  created_at: string;
  last_active_at?: string;
}

export interface BotMetrics {
  customers_count: number;
  orders_count: number;
  panels_count: number;
  products_count: number;
  revenue_toman: number;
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
  | 'channel_post_studio'
  | 'telegram_self_bot'
  | 'railway_panel_maker'
  | 'ai_superbot'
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
  | 'site_button_only'
  | 'cloudflare_worker_ops'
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

export const BOT_MODE_PRESETS: Array<{
  id: BotModeId;
  title: string;
  desc: string;
  badge: string;
  preset: {
    vpn_enabled: boolean;
    test_account_enabled: boolean;
    games_enabled: boolean;
    anon_chat_enabled: boolean;
    ai_chat_enabled: boolean;
    proxy_enabled: boolean;
    qr_enabled: boolean;
    allow_builder_promo: boolean;
  };
}> = [
  {
    id: 'vpn_shop',
    title: 'فروشگاه تخصصی VPN و کانفیگ',
    desc: 'فقط ۶ پنل VPN واقعی، خرید اشتراک، حجم دلخواه، تمدید و تست رایگان',
    badge: 'تخصصی VPN',
    preset: {
      vpn_enabled: true,
      test_account_enabled: true,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'telegram_self_bot',
    title: '📌 ربات سلف‌ساز رایگان (بدون سکه با برند خودتان)',
    desc: 'هر کاربری داخل ربات شما با شماره + کد + تایید دومرحله‌ای سلف شخصی رایگان می‌سازد: ضدحذف پیام، منشی Business، ساعت بیو و دستورات .ping/.time/.font',
    badge: 'پین‌شده · رایگان',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'railway_panel_maker',
    title: '📌 ربات پنل‌ساز گیت‌هاب ریلوی (ضد‌بن با برند خودتان)',
    desc: 'تمام پروژه‌های گیت‌هاب را با دکمه‌های شیشه‌ای رنگی می‌آورد تا کاربران فقط با انتخاب پروژه و توکن Railway.com پنل فوق امن ضد‌بن بسازند',
    badge: 'پین‌شده · گیت‌هاب',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'ai_superbot',
    title: '📌 ربات هوش مصنوعی پیشرفته رایگان (با برند خودتان)',
    desc: 'چت آزاد نامحدود Gemini، تحلیل و استخراج متن عکس (OCR)، تبدیل ویس به متن، کدنویسی و دیباگ، ترجمه و تولید پرامپت — کاملاً رایگان بدون سکه',
    badge: 'پین‌شده · Gemini',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'proxy_bot',
    title: 'ربات پروکسی MTProto / SOCKS5',
    desc: 'ربات مستقل پروکسی تلگرام + دریافت خودکار پروکسی زنده و مدیریت لینک‌های اختصاصی',
    badge: 'پروکسی فوری',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: true,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'vip_proxy_hub',
    title: 'هاب پروکسی VIP و اسپانسری',
    desc: 'پروکسی‌های اختصاصی MTProto پرسرعت با اشتراک و قفل کانال اسپانسر',
    badge: 'پروکسی VIP',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: true,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'anti_filter_uploader',
    title: 'ضدفیلتر، پروکسی و مبدل QR',
    desc: 'پروکسی MTProto + ساخت سریع QR کد برای کانفیگ‌ها و لینک‌ها',
    badge: 'ضدفیلتر + QR',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: true,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'file_uploader',
    title: 'آپلودر فایل و لینک اختصاصی',
    desc: 'ذخیره فایل/متن، صدور لینک ?start=file و تحویل پس از جوین اجباری',
    badge: 'آپلودر فایل',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'channel_manager',
    title: 'مدیریت کانال و پست شیشه‌ای',
    desc: 'ارسال مستقیم پست HTML همراه با دکمه شیشه‌ای و امضا به کانال هدف',
    badge: 'مدیریت کانال',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'group_guard',
    title: 'ضدلینک و مدیریت هوشمند گروه',
    desc: 'محافظت از گروه، خوشامدگویی، قوانین و کنترل ادمین داخل تلگرام',
    badge: 'مدیریت گروه',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'auto_responder',
    title: 'پاسخگوی خودکار کلمات کلیدی',
    desc: 'تعریف کلمات کلیدی و پاسخ فوری خودکار ربات به پیام کاربران',
    badge: 'پاسخگوی خودکار',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'vip_subscription',
    title: 'مدیریت اشتراک کانال VIP',
    desc: 'فروش عضویت VIP، صدور لینک خودکار و تمدید دوره‌ای',
    badge: 'کانال VIP',
    preset: {
      vpn_enabled: true,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'digital_store',
    title: 'فروشگاه محصولات دیجیتال',
    desc: 'فروش لایسنس، اکانت و فایل + کد تخفیف و نمایندگی فروش',
    badge: 'فروشگاه دیجیتال',
    preset: {
      vpn_enabled: true,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'game_center',
    title: 'مرکز بازی، سرگرمی و سکه',
    desc: 'دوز ۳×۳، سنگ کاغذ قیچی، اسلات، تاس، کوییز و جدول امتیاز',
    badge: 'کلاب بازی',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: true,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'giveaway_club',
    title: 'باشگاه قرعه‌کشی و سکه',
    desc: 'مسابقه روزانه، گردونه امتیاز و زیرمجموعه‌گیری جایزه‌دار',
    badge: 'باشگاه امتیاز',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: true,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'anon_messenger',
    title: 'پیام‌رسان و لینک ناشناس',
    desc: 'دریافت پیام ناشناس با لینک شخصی و پاسخ محرمانه مستقیم',
    badge: 'ناشناس حرفه‌ای',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: true,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'downloader_ai',
    title: 'ابزارهای محتوا و مبدل QR',
    desc: 'ابزارهای کاربردی متن داخل تلگرام + مبدل فوری QR Code',
    badge: 'ابزار متن و QR',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'ai_translator',
    title: 'مترجم و ویراستار سریع متن',
    desc: 'ترجمه و ویرایش فوری متون فارسی، انگلیسی، عربی، ترکی و آلمانی',
    badge: 'مترجم چندزبانه',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'support_ticketing',
    title: 'پشتیبانی، تیکتینگ و پاسخگو',
    desc: 'ثبت تیکت مشتریان، ارسال پاسخ مستقیم از ربات و جوین اجباری',
    badge: 'پشتیبانی',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'form_survey',
    title: 'فرم‌ساز، ثبت سفارش و استخدام',
    desc: 'دریافت فرم و اطلاعات کاربران با ذخیره و ارسال آنی به مدیر ربات',
    badge: 'فرم‌ساز',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'referral_contest',
    title: 'مسابقه رفرال و زیرمجموعه‌گیری',
    desc: 'لینک دعوت اختصاصی، شمارش خودکار دعوت‌ها و جدول برترین‌ها',
    badge: 'مسابقه رفرال',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'crypto_rates',
    title: 'ربات نرخ لحظه‌ای ارز و کریپتو',
    desc: 'نمایش زنده قیمت بیت‌کوین، اتریوم، تتر، تون‌کوین و ترون در تلگرام',
    badge: 'کریپتو زنده',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'music_audio',
    title: 'ربات آرشیو موزیک و پادکست',
    desc: 'آپلود و انتشار آهنگ، پادکست و ویس با جستجو و تحویل فوری صوتی',
    badge: 'موزیک و صوت',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'movie_series',
    title: 'ربات فیلم، سریال و آرشیو ویدیو',
    desc: 'آپلود ویدیو، کلیپ و سریال با لینک اختصاصی و تحویل مستقیم در تلگرام',
    badge: 'فیلم و ویدیو',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'link_shortener',
    title: 'ربات کوتاه‌کننده لینک و آمار کلیک',
    desc: 'ساخت لینک کوتاه تلگرامی با شمارش زنده کلیک و مدیریت لینک‌ها',
    badge: 'لینک کوتاه',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'reminder_todo',
    title: 'ربات یادآور و چک‌لیست کارها',
    desc: 'ثبت کارهای روزانه، تیک زدن انجام‌شده‌ها و مدیریت لیست شخصی',
    badge: 'یادآور کارها',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'note_vault',
    title: 'ربات دفترچه یادداشت و گاوصندوق متن',
    desc: 'ذخیره یادداشت‌ها و متن‌های شخصی کاربران با دسترسی سریع و حذف',
    badge: 'دفترچه یادداشت',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'poll_voting',
    title: 'ربات نظرسنجی و رای‌گیری شیشه‌ای',
    desc: 'ساخت نظرسنجی چندگزینه‌ای توسط ادمین و مشاهده نتایج زنده درصدی',
    badge: 'نظرسنجی',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'quiz_academy',
    title: 'ربات آزمون آنلاین و آموزشگاه',
    desc: 'برگزاری آزمون چندسوالی با نمره‌دهی خودکار و ثبت امتیاز شرکت‌کنندگان',
    badge: 'آزمون آنلاین',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: true,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'ai_writer',
    title: 'ربات نویسنده و کپشن‌ساز کانال',
    desc: 'تولید کپشن اینستاگرام، پست تلگرام، مقاله، بیو و هشتگ حرفه‌ای',
    badge: 'تولید محتوا',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'ai_coder',
    title: 'ربات ابزار برنامه‌نویسی و کد',
    desc: 'قالب آماده و بررسی کدهای Python، TypeScript، SQL، PHP و اسکریپت',
    badge: 'ابزار کدنویسی',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'ai_summarizer',
    title: 'ربات خلاصه‌ساز متن و مقاله',
    desc: 'تبدیل متن‌های طولانی به خلاصه بولت‌پوینت فارسی و انگلیسی',
    badge: 'خلاصه‌ساز متن',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'fitness_coach',
    title: 'ربات تناسب اندام، BMI و رژیم',
    desc: 'محاسبه دقیق BMI، کالری مورد نیاز روزانه و برنامه تمرینی استاندارد',
    badge: 'ورزش و BMI',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'restaurant_menu',
    title: 'ربات منوی دیجیتال رستوران و کافه',
    desc: 'ثبت غذا و نوشیدنی با قیمت، نمایش منو به مشتری و ارسال فوری سفارش',
    badge: 'منوی رستوران',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'booking_clinic',
    title: 'ربات نوبت‌دهی کلینیک و سالن',
    desc: 'ثبت درخواست نوبت و زمان مراجعه توسط مشتری و تایید مستقیم مدیر',
    badge: 'نوبت‌دهی آنلاین',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'realestate_hub',
    title: 'ربات املاک و ثبت آگهی خرید و اجاره',
    desc: 'ثبت و نمایش فایل‌های ملکی، قیمت، متراژ و ارتباط با مشاور املاک',
    badge: 'بانک املاک',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'exchange_gold',
    title: 'ربات صرافی، تبدیل ارز و کریپتو',
    desc: 'استعلام زنده قیمت بیت‌کوین، اتریوم، تتر و محاسبه سریع تبدیل مبلغ',
    badge: 'صرافی و تبدیل',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'weather_forecast',
    title: 'ربات هواشناسی زنده شهرهای جهان',
    desc: 'دریافت دمای لحظه‌ای، رطوبت، باد و وضعیت آب‌وهوای هر شهر در دنیا',
    badge: 'هواشناسی زنده',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'prayer_calendar',
    title: 'ربات اوقات شرعی و تقویم روزانه',
    desc: 'استعلام زنده اذان صبح، ظهر، مغرب و تاریخ دقیق شمسی برای شهرهای ایران و جهان',
    badge: 'اوقات شرعی',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'horoscope_fal',
    title: 'ربات فال حافظ و طالع‌بینی روزانه',
    desc: 'گرفتن فال حافظ با غزل و تعبیر کامل + پیام انگیزشی روزانه',
    badge: 'فال حافظ',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'sticker_tool',
    title: 'ربات ابزار متن، QR و استیکرساز',
    desc: 'ساخت تصویر QR Code باکیفیت و ابزارهای تبدیل متن و برچسب تلگرامی',
    badge: 'ابزار QR و متن',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'news_rss',
    title: 'ربات خبرنامه و اطلاع‌رسانی فوری',
    desc: 'انتشار خبرها و اطلاعیه‌های فوری توسط مدیر و مطالعه آنی توسط اعضا',
    badge: 'خبرنامه فوری',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'channel_post_studio',
    title: 'مرکز فرماندهی، نشر شیشه‌ای و دکمه رنگی کانال',
    desc: 'ساخت پست عکس/ویدیو/متن کانال با دکمه‌های شیشه‌ای رنگی، واکنش زنده و ارسال مستقیم به کانال',
    badge: 'پست‌ساز حرفه‌ای',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'ai_image_prompt',
    title: 'ربات استودیو طراحی و ایده‌پردازی پوستر',
    desc: 'قالب آماده طراحی کاور، بنر، پوستر و راهنمای کارگردانی هنری',
    badge: 'طراحی و پوستر',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'invoice_receipt',
    title: 'ربات فاکتورساز و حسابداری فروش',
    desc: 'صدور فوری فاکتور رسمی، محاسبه تخفیف و مالیات و ثبت رسید مشتری',
    badge: 'فاکتور و حسابداری',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'crm_leads',
    title: 'ربات مدیریت مشتری (CRM) و پیگیری سفارش',
    desc: 'ثبت درخواست مشتریان، دسته‌بندی وضعیت پیگیری و ارسال به کارشناسان',
    badge: 'CRM فروش',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'url_downloader_pro',
    title: 'ربات تجزیه لینک و دریافت مدیا',
    desc: 'بررسی لینک یوتیوب/اینستا/وب، استخراج اطلاعات و تولید QR و لینک تمیز',
    badge: 'لینک و مدیا',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'ocr_text_extractor',
    title: 'ربات تحلیلگر متن و دسته‌بندی اسناد',
    desc: 'استخراج نکات، تبدیل متن به ساختار منظم و پردازش فوری اسناد متنی',
    badge: 'استخراج متن',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'voice_transcriber',
    title: 'ربات مدیریت پادکست و متن صوتی',
    desc: 'دریافت فایل صوتی یا متن گفتار و تولید خلاصه و متن تمیز و مرتب',
    badge: 'صوت و متن',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'password_2fa_gen',
    title: 'ربات امنیت، رمزساز و کد ۲FA (TOTP)',
    desc: 'ساخت رمزهای فوق‌امن، کد ۶ رقمی ۲FA از سکرت و محاسبه هش SHA-256',
    badge: 'امنیت و ۲FA',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'unit_converter_calc',
    title: 'ربات ماشین‌حساب مهندسی و تبدیل واحد',
    desc: 'محاسبه دقیق فرمول ریاضی، اقساط وام و تبدیل واحدهای طول، وزن و دما',
    badge: 'محاسبه و تبدیل',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'habit_streak_tracker',
    title: 'ربات ردیاب عادت‌ها و استریک روزانه',
    desc: 'ثبت عادت‌های مثبت، شمارش روزهای متوالی و انگیزه‌بخشی روزانه',
    badge: 'عادت و تمرکز',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'flashcard_leitner',
    title: 'ربات جعبه لایتنر و فلش‌کارت زبان',
    desc: 'ذخیره لغات با معنی، مرور هوشمند و ثبت تسلط بر کارت‌های یادگیری',
    badge: 'جعبه لایتنر',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'secret_whisper_bot',
    title: 'ربات نجوای مخفی و پیام قفل‌شده',
    desc: 'ساخت لینک پیام محرمانه یک‌بارمصرف یا اختصاصی برای خواندن فقط توسط مخاطب',
    badge: 'نجوای مخفی',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: true,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'escrow_mediator',
    title: 'ربات واسطه‌گری و معامله امن (Escrow)',
    desc: 'ساخت اتاق معامله با کد پیگیری بین خریدار و فروشنده و داوری ادمین',
    badge: 'واسطه معامله امن',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'event_rsvp_ticket',
    title: 'ربات بلیط رویداد و QR کارت ورود',
    desc: 'ثبت‌نام رویداد، صدور کد یکتا و QR Code اختصاصی پذیرش در ورودی',
    badge: 'بلیط و QR ورود',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'edu_course_channel',
    title: 'مرکز کانال آموزشی و دکمه شیشه‌ای رنگی',
    desc: 'ساخت درس و مطالب آموزشی با عنوان، متن، توضیحات، دیپ‌لینک درس و دکمه‌های رنگی ورود فوری به کانال',
    badge: 'آموزش و کانال',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'site_button_only',
    title: 'ربات درگاه وب‌سایت (فقط دکمه ورود به سایت)',
    desc: 'نمایش فقط دکمه شیشه‌ای رنگی ورود مستقیم به سایت (https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother/ یا سایت اختصاصی شما)',
    badge: 'فقط دکمه سایت',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'cloudflare_worker_ops',
    title: 'ربات مدیریت Cloudflare Workers و دامنه',
    desc: 'دریافت اسکریپت Edge Reverse Proxy، وضعیت اتصال دامنه اختصاصی و لینک عمومی سایت در تلگرام',
    badge: 'کلودفلر ورکر',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'blueprint_specialist',
    title: 'ربات تخصصی از کاتالوگ ۱۰۰۰ ربات حرفه‌ای',
    desc: 'موتور ایزوله متصل به کاتالوگ ۱,۰۰۰ ربات تخصصی با ابزارهای اختصاصی و دکمه رنگی کانال/سایت',
    badge: '۱۰۰۰ ربات تخصصی',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'vip_channel_gatekeeper',
    title: 'نگهبان و تایید عضویت کانال VIP',
    desc: 'بررسی عضویت چندکاناله، درخواست‌های عضویت، اعطای دسترسی اختصاصی و مدیریت اعضای ویژه',
    badge: 'نگهبان VIP',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'rss_auto_publisher',
    title: 'انتشار خودکار اخبار و فید کانال',
    desc: 'ثبت سرفصل‌های خبری، ارسال زمان‌بندی‌شده یا فوری به کانال با قالب منظم',
    badge: 'انتشار خودکار',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'channel_forward_router',
    title: 'هدایتگر و روتر پیام بین کانال‌ها',
    desc: 'تغییر امضا، حذف لینک‌های مزاحم و بازنشر خودکار پیام‌ها بین کانال‌های مبدا و مقصد',
    badge: 'روتر کانال',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'group_welcome_captcha',
    title: 'خوشامدگویی و کپچای ضدربات گروه',
    desc: 'محافظت از گروه با کپچای ریاضی برای اعضای جدید و پاکسازی اسپم و لینک‌ها',
    badge: 'کپچای گروه',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'scheduled_giveaway_host',
    title: 'برگزارکننده چالش و قرعه‌کشی زنده',
    desc: 'ثبت‌نام کاربران با شرط جوین، شمارش شرکت‌کنندگان و انتخاب تصادفی شفاف برنده',
    badge: 'قرعه‌کشی زنده',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: true,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'uptime_site_monitor',
    title: 'مانیتورینگ آپتایم سایت و سرویس',
    desc: 'بررسی زنده وضعیت HTTP، پینگ سرور، ریسپانس‌تایم و هشدار فوری در تلگرام',
    badge: 'مانیتورینگ سایت',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'ecommerce_cart_bot',
    title: 'ربات سبد خرید و فروشگاه کامل',
    desc: 'افزودن کالا به سبد خرید، محاسبه مجموع، ثبت آدرس و ارسال فاکتور نهایی به ادمین',
    badge: 'سبد خرید فروشگاهی',
    preset: {
      vpn_enabled: true,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'tournament_bracket_bot',
    title: 'مدیریت تورنمنت، لیگ و جدول مسابقات',
    desc: 'ثبت‌نام بازیکنان/تیم‌ها، قرعه‌کشی حریفان، ثبت نتایج و جدول رده‌بندی زنده',
    badge: 'تورنمنت و لیگ',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: true,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'anonymous_confession_wall',
    title: 'دیوار اعترافات و پیام ناشناس کانال',
    desc: 'دریافت پیام‌های ناشناس کاربران، تایید توسط مدیر و انتشار با دکمه شیشه‌ای در کانال',
    badge: 'دیوار اعترافات',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: true,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'crypto_airdrop_wallet',
    title: 'ربات ایردراپ و ثبت کیف‌پول کاربران',
    desc: 'ثبت آدرس والت TON/TRX/ETH، ماموریت جوین، امتیاز ایردراپ و رفرال‌گیری',
    badge: 'ایردراپ و والت',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'podcast_episode_hub',
    title: 'پادکست‌ساز و آرشیو اپیزودهای صوتی',
    desc: 'انتشار اپیزودها با عنوان، توضیحات شونوت، پخش مستقیم صوتی و اشتراک لینک اپیزود',
    badge: 'آرشیو پادکست',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'pdf_ebook_library',
    title: 'کتابخانه دیجیتال PDF و جزوات',
    desc: 'دسته‌بندی کتاب‌ها و جزوه‌های PDF، جستجوی عنوان و تحویل فوری فایل با شرط جوین',
    badge: 'کتابخانه PDF',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'study_pomodoro_focus',
    title: 'مربی تمرکز، پومودورو و ساعت مطالعه',
    desc: 'شروع جلسات ۲۵ دقیقه‌ای تمرکز، ثبت گزارش مطالعه روزانه و رتبه تلاش کاربران',
    badge: 'پومودورو و مطالعه',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'regex_json_devtool',
    title: 'جعبه ابزار برنامه‌نویس (JSON / Regex / Base64)',
    desc: 'فرمت‌دهی JSON، تست الگوهای Regex، کدگذاری Base64 و UUID برای توسعه‌دهندگان',
    badge: 'ابزار برنامه‌نویس',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: true,
      proxy_enabled: false,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
  {
    id: 'daily_expense_ledger',
    title: 'حسابدار شخصی دخل و خرج روزانه',
    desc: 'ثبت سریع هزینه‌ها و درآمدها با دسته‌بندی، محاسبه تراز مالی و گزارش ماهانه',
    badge: 'حسابدار شخصی',
    preset: {
      vpn_enabled: false,
      test_account_enabled: false,
      games_enabled: false,
      anon_chat_enabled: false,
      ai_chat_enabled: false,
      proxy_enabled: false,
      qr_enabled: false,
      allow_builder_promo: false,
    },
  },
  {
    id: 'all_in_one',
    title: 'ربات همه‌کاره کامل (سوپربات)',
    desc: 'VPN + پروکسی + بازی + پیام ناشناس + QR یکجا',
    badge: 'همه‌کاره',
    preset: {
      vpn_enabled: true,
      test_account_enabled: true,
      games_enabled: true,
      anon_chat_enabled: true,
      ai_chat_enabled: true,
      proxy_enabled: true,
      qr_enabled: true,
      allow_builder_promo: false,
    },
  },
];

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

export interface BotRecord {
  id: string;
  owner_user_id: string;
  telegram_bot_id: string;
  bot_username: string;
  bot_name: string;
  shop_name: string;
  description: string;
  language: 'fa' | 'en';
  status: 'active' | 'stopped' | 'error';
  runner_mode: string;
  is_live_polling: boolean;
  connection_health?: BotConnectionHealth;
  last_error: string | null;
  last_heartbeat_at: string | null;
  admin_telegram_ids: string[];
  settings: {
    bot_mode?: BotModeId;
    welcome_message?: string;
    support_username?: string;
    forced_channel?: string;
    card_number?: string;
    card_owner?: string;
    zarinpal_merchant?: string;
    nowpayments_api_key?: string;
    referral_bonus_toman?: number;
    vpn_enabled?: boolean;
    test_account_enabled?: boolean;
    games_enabled?: boolean;
    anon_chat_enabled?: boolean;
    ai_chat_enabled?: boolean;
    proxy_enabled?: boolean;
    qr_enabled?: boolean;
    allow_builder_promo?: boolean;
    proxies?: Array<{ id: string; label: string; url: string }>;
    maintenance_mode?: boolean;
    website_url?: string;
    extra_gb_price_toman?: number;
    tutorial_text?: string;
    rules_text?: string;
    blueprint_id?: string;
    site_button_only?: boolean;
  };
  has_token: boolean;
  metrics: BotMetrics;
  created_at: string;
  updated_at: string;
  owner_username?: string;
  owner_full_name?: string;
  owner_telegram_id?: string | null;
}

export interface VpnPanelRecord {
  id: string;
  bot_id: string;
  code_panel: string;
  name_panel: string;
  panel_type: 'marzban' | 'xui' | 'pasarguard' | 'remnawave' | 'marzneshin' | 'hiddify';
  url_panel: string;
  username_panel: string;
  auth_mode: string;
  inbound_id: string;
  status: string;
  last_check_status: string;
  last_check_message: string;
  last_checked_at: string | null;
  created_at: string;
}

export interface BotProductRecord {
  id: string;
  bot_id: string;
  code_product: string;
  name_product: string;
  category: string;
  panel_id: string | null;
  name_panel?: string | null;
  price_toman: number;
  volume_gb: number;
  duration_days: number;
  is_test_account: number;
  status: string;
  note: string;
  created_at: string;
}

export interface BotCustomerRecord {
  id: string;
  bot_id: string;
  telegram_id: string;
  username: string;
  first_name: string;
  balance_toman: number;
  points?: number;
  last_daily_at?: string;
  is_agent: number;
  agent_discount_pct: number;
  test_used_count: number;
  status: 'active' | 'banned';
  created_at: string;
  last_seen_at: string;
}

export interface BotOrderRecord {
  id: string;
  bot_id: string;
  customer_id: string;
  customer_telegram_id?: string;
  customer_username?: string;
  name_product?: string;
  vpn_username: string;
  subscription_url: string;
  price_toman: number;
  volume_gb: number;
  duration_days: number;
  status: string;
  expires_at: string;
  created_at: string;
}

export interface BotPaymentRecord {
  id: string;
  bot_id: string;
  customer_id: string;
  customer_telegram_id?: string;
  customer_username?: string;
  amount_toman: number;
  method: string;
  status: 'pending' | 'approved' | 'rejected';
  receipt_note: string;
  created_at: string;
}

export interface BotDiscountRecord {
  id: string;
  bot_id: string;
  code: string;
  discount_percent: number;
  max_uses: number;
  used_count: number;
  status: string;
}

export interface BotTicketRecord {
  id: string;
  bot_id: string;
  customer_telegram_id?: string;
  customer_username?: string;
  department: string;
  subject: string;
  status: 'open' | 'answered' | 'closed';
  messages_json: string;
  created_at: string;
  updated_at: string;
}

export interface PlatformEventRecord {
  id: string;
  event_type: string;
  severity: 'info' | 'warning' | 'error' | 'security';
  user_id: string | null;
  bot_id: string | null;
  title: string;
  message: string;
  notified_master_admin: number;
  created_at: string;
}

export interface AiProviderStatus {
  id: 'gemini' | 'openai' | 'deepseek';
  name: string;
  configured: boolean;
  models: Array<{ id: string; label: string }>;
}

export interface PublicOverview {
  total_bots: number;
  active_bots: number;
  total_users: number;
  total_orders: number;
  master_bot_username: string;
  master_bot_running: boolean;
  registration_enabled: boolean;
  public_bot_creation_enabled: boolean;
  maintenance_mode: boolean;
  super_admin_claimed: boolean;
}
