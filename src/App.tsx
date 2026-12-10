import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Bot,
  Brain,
  CheckCircle2,
  CheckSquare,
  Copy,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  Gamepad2,
  Globe,
  HelpCircle,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  PlusCircle,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  User,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest, getApiBaseUrl, isGitHubPagesHost, setApiBaseUrl, setAuthToken } from './api';
import HERO_IMG from './assets/images/faoxima_hero_core_1795459443315.jpg';
import EMBLEM_IMG from './assets/images/faoxima_brand_emblem_1795459442413.jpg';
import { AdminConsole } from './components/AdminConsole';
import { BlueprintCatalogPicker, type CatalogBlueprintItem } from './components/BlueprintCatalogPicker';
import { BotConnectionBadge, BotConnectionMonitorSection } from './components/BotConnectionHealthCard';
import { BotWorkspace, type BotWorkspaceTabId } from './components/BotWorkspace';
import { AnalyticsAreaChart } from './components/Charts';
import { ForcedChannelsEditor } from './components/ForcedChannelsEditor';
import { TelegramMiniApp } from './components/TelegramMiniApp';
import {
  BOT_MODE_PRESETS,
  type AiProviderStatus,
  type BotModeId,
  type BotRecord,
  type PlatformEventRecord,
  type PublicOverview,
  type UserProfile,
} from './types';

type PageId =
  | 'home'
  | 'auth'
  | 'dashboard'
  | 'builder'
  | 'bots'
  | 'ai'
  | 'reports'
  | 'settings'
  | 'support'
  | 'admin';

interface DashboardStats {
  total_bots: number;
  active_bots: number;
  customers_count: number;
  orders_count: number;
  revenue_toman: number;
  open_tickets: number;
  max_bots_limit: number;
  ai_daily_limit: number;
  ai_used_today: number;
  series_7d: Array<{ date: string; orders: number; revenue: number }>;
}

interface PendingDeepLink {
  page: 'builder' | 'bots';
  botId?: string | null;
  tab?: BotWorkspaceTabId | null;
}

const PREVIEW_SCENES: Record<
  'vpn_shop' | 'proxy_bot' | 'all_in_one' | 'game_center' | 'anon_messenger',
  {
    label: string;
    botHandle: string;
    welcome: string;
    responseMap: Record<string, string>;
  }
> = {
  vpn_shop: {
    label: 'فروشگاه تخصصی VPN',
    botHandle: '@FastNetShopBot',
    welcome:
      '🛡 فروشگاه تخصصی و خودکار اشتراک VPN\n\nفقط ابزارهای واقعی فروش VPN متصل به ۶ پنل (Marzban، 3x-ui، PasarGuard، Remnawave، Marzneshin، Hiddify) بدون هیچ ماژول اضافه:',
    responseMap: {
      site: '🌐 وب‌سایت رسمی فروشگاه VPN شما برای مشاهده تعرفه‌ها و پنل اختصاصی باز شد.',
      buy: '🛍 دسته‌بندی کشورها و پلن‌های VPN با اعمال خودکار کد تخفیف، تعرفه نمایندگی و خرید حجم/مدت دلخواه نمایش داده شد.',
      test: '🔑 اکانت تست رایگان با محدودیت یک بار برای هر شناسه تلگرام صادر و تحویل شد.',
      services: '📡 لیست سرویس‌های فعال شما به همراه استعلام مصرف زنده، تمدید فوری، خرید حجم اضافه، تغییر لینک و QR کد نمایش داده شد.',
      tutorial: '📚 راهنمای کامل اتصال برای اندروید (v2rayNG / Hiddify)، آیفون (Streisand / V2Box) و ویندوز نمایش داده شد.',
      reseller: '🌟 پنل نمایندگی فعال است: ارسال درخواست ارتقا یا خرید و تمدید خودکار با ۲۰٪ تخفیف دائمی همکار.',
      profile: '👤 کیف پول، افزایش موجودی آنلاین (زرین‌پال و NOWPayments) و ارسال تصویر فیش کارت به کارت باز شد.',
      rules: '📜 قوانین و شرایط استفاده از سرویس‌های فروشگاه VPN نمایش داده شد.',
      panels: '🖥 اتصال سریع سرور جدید (URL + نام کاربری + رمز + Inbound) و تست زنده سلامت پنل در سایت و داخل ربات.',
    },
  },
  proxy_bot: {
    label: 'ربات پروکسی MTProto',
    botHandle: '@pompnetmtproxy9bot',
    welcome:
      '⚡ مرکز تخصصی پروکسی MTProto / SOCKS5\n\nفقط تحویل فوری پروکسی‌های ضد فیلتر تلگرام با دکمه اتصال مستقیم و مدیریت لیست پروکسی‌ها بدون ماژول اضافه:',
    responseMap: {
      proxy: '⚡ لیست پروکسی‌های پرسرعت MTProto و SOCKS5 برای اتصال یک‌کلیک در تلگرام نمایش داده شد.',
      proxyhub: '⚡ اتصال مستقیم به کانال و ربات پروکسی‌های ویژه @pompnetmtproxy9bot باز شد.',
      miniapp: '📱 مینی‌اپ لیست پروکسی‌ها با دکمه‌های کپی و اتصال آنی در تلگرام باز شد.',
      support: '☎️ بخش ثبت تیکت و ارتباط مستقیم با پشتیبانی پروکسی باز شد.',
      panels: '👨‍🔧 پنل مدیریت ربات برای افزودن/حذف پروکسی‌های جدید، قفل کانال اسپانسر و پیام همگانی باز شد.',
    },
  },
  all_in_one: {
    label: 'همه‌کاره کامل',
    botHandle: '@YourShopBot',
    welcome:
      '💎 منوی شیشه‌ای سوپربات همه‌کاره\n\nتمام ماژول‌ها به‌صورت رایگان و خودکار در دسترس مشتریان شماست. یکی از دکمه‌های رنگی زیر را تست کنید:',
    responseMap: {
      site: '🌐 لینک مستقیم وب‌سایت اختصاصی ربات شما (https://yourdomain.com) در مرورگر باز می‌شود.',
      buy: '🛍 لیست پلن‌های VPN متصل به Marzban، 3x-ui، PasarGuard و Remnawave با ساخت آنی کانفیگ نمایش داده شد.',
      test: '🔑 سرویس تست رایگان ۱ روزه (۱ گیگابایت) به‌صورت خودکار ساخته و تحویل کاربر شد.',
      games: '🎮 مرکز بازی فعال شد: دوز ۳×۳ (+۳۰۰ سکه)، سنگ‌کاغذقیچی (+۱۵۰ سکه)، تاس و اسلات + تبدیل هر ۱۰۰ سکه به ۱,۰۰۰ تومان!',
      anon: '💌 لینک اختصاصی ناشناس کاربر ساخته شد؛ دریافت پیام‌های ناشناس و پاسخ مستقیم در ربات.',
      proxy: '⚡ پروکسی‌های پرسرعت تلگرام و مبدل QR کد در دسترس کاربر قرار گرفت.',
      builder: '🚀 کاربر با زدن این دکمه مستقیماً وارد صفحه ساخت رایگان ربات در سایت MOHAMMAD POMPNET می‌شود.',
      panels: '🖥 ادمین ربات مستقیماً وارد تب مدیریت و افزودن پنل‌های VPN در وب‌سایت یا پنل داخل ربات می‌شود.',
    },
  },
  game_center: {
    label: 'مرکز بازی و سکه',
    botHandle: '@PlayZoneBot',
    welcome:
      '🎮 باشگاه بازی، رقابت و امتیاز رایگان\n\nفقط بازی‌های دوز آنلاین، سنگ کاغذ قیچی، اسلات و تاس تلگرام، کوییز هوش، جایزه روزانه و جدول امتیاز بازیکنان:',
    responseMap: {
      games: '❌⭕️ بازی دوز ۳×۳ با هوش مصنوعی حریف، کوییز روزانه و جدول Top 10 بازیکنان اجرا شد.',
      profile: '🪙 موجودی سکه‌ها، جایزه روزانه و تبدیل هر ۱۰۰ سکه به اعتبار کیف پول باز شد.',
      support: '☎️ ارسال پیام پشتیبانی و پیگیری جوایز باز شد.',
      panels: '👨‍🔧 کنترل سکه‌های بازیکنان، قفل کانال و ارسال پیام همگانی در سایت و داخل ربات.',
    },
  },
  anon_messenger: {
    label: 'پیام‌رسان ناشناس',
    botHandle: '@SecretInboxBot',
    welcome:
      '💌 صندوق پیام و لینک ناشناس اختصاصی\n\nفقط دریافت پیام‌های کاملاً محرمانه با لینک شخصی (?start=anon_ID) و دکمه پاسخ ناشناس:',
    responseMap: {
      anon: '💌 لینک اختصاصی کاربر تولید شد؛ گیرنده بدون دانستن فرستنده می‌تواند با دکمه «پاسخ ناشناس» جواب بدهد.',
      support: '☎️ ارتباط با پشتیبانی ربات ناشناس باز شد.',
      panels: '🖥 تنظیم کانال‌های عضویت اجباری چندتایی و مدیریت پیام‌های همگانی.',
    },
  },
};

export default function App() {
  const [miniAppMode, setMiniAppMode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const m = new URLSearchParams(window.location.search).get('miniapp');
    return m && m.trim() ? m.trim() : null;
  });
  const [page, setPage] = useState<PageId>('home');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [overview, setOverview] = useState<PublicOverview | null>(null);
  const [bots, setBots] = useState<BotRecord[]>([]);
  const [botsGridPage, setBotsGridPage] = useState(1);
  const [botSearchQuery, setBotSearchQuery] = useState('');
  const [botStatusFilter, setBotStatusFilter] = useState<'all' | 'active' | 'stopped'>('all');
  const [selectedBotIds, setSelectedBotIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [confirmDeleteSingleBotId, setConfirmDeleteSingleBotId] = useState<string | null>(null);
  const [refreshingBots, setRefreshingBots] = useState(false);
  const [selectedBotId, setSelectedBotId] = useState<string | null>(null);
  const [workspaceInitialTab, setWorkspaceInitialTab] = useState<BotWorkspaceTabId>('overview');
  const [pendingDeepLink, setPendingDeepLink] = useState<PendingDeepLink | null>(null);
  const [dashStats, setDashStats] = useState<DashboardStats | null>(null);
  const [myEvents, setMyEvents] = useState<PlatformEventRecord[]>([]);

  // Interactive landing preview states
  const [previewMode, setPreviewMode] = useState<keyof typeof PREVIEW_SCENES>('vpn_shop');
  const [previewActionKey, setPreviewActionKey] = useState<string>('buy');
  const [showFullLandingCatalog, setShowFullLandingCatalog] = useState(false);

  // Image fallback flags
  const [heroImgOk, setHeroImgOk] = useState(true);
  const [emblemImgOk, setEmblemImgOk] = useState(true);

  // Auth form states
  const [authGateway, setAuthGateway] = useState<'user' | 'owner'>('user');
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [apiBaseInput, setApiBaseInput] = useState(() => getApiBaseUrl());
  const [apiBaseSavedMsg, setApiBaseSavedMsg] = useState<string | null>(null);
  const [loginForm, setLoginForm] = useState({ identifier: '', password: '' });
  const [ownerPassword, setOwnerPassword] = useState('');
  const [registerForm, setRegisterForm] = useState({
    username: '',
    full_name: '',
    telegram_id: '',
    email: '',
    password: '',
  });
  const [claimForm, setClaimForm] = useState({
    telegram_id: '',
    username: 'mohammad_pompnet',
    full_name: 'محمد پمپ نت (مالک کل)',
    password: '',
  });

  // Bot Builder states
  const [builderStep, setBuilderStep] = useState<1 | 2 | 3>(1);
  const [builderToken, setBuilderToken] = useState('');
  const [showBuilderToken, setShowBuilderToken] = useState(false);
  const tgAuthAttemptedRef = useRef(false);
  const [validatedBotInfo, setValidatedBotInfo] = useState<{
    telegram_bot_id: string;
    bot_username: string;
    bot_name: string;
  } | null>(null);
  const defaultAllPreset = BOT_MODE_PRESETS.find((p) => p.id === 'vpn_shop')!.preset;
  const [builderForm, setBuilderForm] = useState({
    bot_mode: 'vpn_shop' as BotModeId,
    blueprint_id: '',
    blueprint_title: '',
    site_button_only: false,
    shop_name: '',
    description: '',
    language: 'fa' as 'fa' | 'en',
    admin_telegram_id: '',
    forced_channel: '',
    website_url: '',
    vpn_enabled: defaultAllPreset.vpn_enabled,
    test_account_enabled: defaultAllPreset.test_account_enabled,
    games_enabled: defaultAllPreset.games_enabled,
    anon_chat_enabled: defaultAllPreset.anon_chat_enabled,
    ai_chat_enabled: defaultAllPreset.ai_chat_enabled,
    proxy_enabled: defaultAllPreset.proxy_enabled,
    qr_enabled: defaultAllPreset.qr_enabled,
    allow_builder_promo: defaultAllPreset.allow_builder_promo,
    welcome_message: '',
  });
  const [createdBot, setCreatedBot] = useState<BotRecord | null>(null);
  const [builderBusy, setBuilderBusy] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);
  const [togglingBotId, setTogglingBotId] = useState<string | null>(null);

  // AI Center states
  const [aiProviders, setAiProviders] = useState<AiProviderStatus[]>([]);
  const [aiProvider, setAiProvider] = useState<'gemini' | 'openai' | 'deepseek'>('gemini');
  const [aiModel, setAiModel] = useState('gemini-4-hydrogen');
  const [aiMode, setAiMode] = useState<
    'assistant' | 'bot_architect' | 'python_code' | 'telegram_commands' | 'welcome_copy' | 'debug_fix' | 'growth_ideas'
  >('assistant');
  const [aiTargetBotId, setAiTargetBotId] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiResult, setAiResult] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiHistory, setAiHistory] = useState<Array<{ id: string; mode: string; prompt: string; response: string; created_at: string }>>([]);

  // Settings & Support states
  const [profileForm, setProfileForm] = useState({ full_name: '', email: '', telegram_id: '', new_password: '' });
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });
  const [supportMsg, setSupportMsg] = useState<string | null>(null);

  // Parse deep-links & signed Telegram magic-auth tokens (?tg_auth=...&page=bots&botId=...&tab=panels)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const p = params.get('page');
    const bId = params.get('botId');
    const tabParam = params.get('tab') as BotWorkspaceTabId | null;
    const tgAuth = params.get('tg_auth');

    if (tgAuth && !tgAuthAttemptedRef.current) {
      tgAuthAttemptedRef.current = true;
      setAuthBusy(true);
      void apiRequest<{
        token: string;
        user: UserProfile;
        redirect: { page: 'builder' | 'bots'; botId: string | null; tab: BotWorkspaceTabId };
      }>('/api/auth/telegram-magic', {
        method: 'POST',
        body: JSON.stringify({ token: tgAuth }),
      })
        .then((res) => {
          setAuthToken(res.token);
          setUser(res.user);
          setPendingDeepLink(null);
          window.history.replaceState({}, '', window.location.pathname);
          if (res.redirect.page === 'builder') {
            setBuilderStep(1);
            setPage('builder');
          } else {
            if (res.redirect.botId) setSelectedBotId(res.redirect.botId);
            setWorkspaceInitialTab(res.redirect.tab || 'panels');
            setPage('bots');
          }
        })
        .catch((err) => {
          if (p === 'builder' || p === 'bots') {
            setPendingDeepLink({ page: p, botId: bId, tab: tabParam || 'overview' });
          }
          setAuthError(err instanceof Error ? err.message : 'ورود خودکار تلگرام ناموفق بود.');
          setAuthGateway('user');
          setAuthTab('login');
          setPage('auth');
        })
        .finally(() => {
          setAuthBusy(false);
        });
      return;
    }

    if (p === 'builder' || p === 'bots') {
      setPendingDeepLink({ page: p, botId: bId, tab: tabParam || 'overview' });
      setAuthGateway('user');
      setAuthTab('login');
      setPage('auth');
    }
  }, []);

  const loadPublicOverview = useCallback(async () => {
    try {
      const ov = await apiRequest<PublicOverview>('/api/public/overview');
      setOverview(ov);
    } catch {
      setOverview((prev) =>
        prev || {
          total_bots: 2,
          active_bots: 2,
          total_users: 1,
          total_orders: 0,
          master_bot_username: 'PompnetemailBot',
          master_bot_running: true,
          registration_enabled: true,
          public_bot_creation_enabled: true,
          maintenance_mode: false,
          super_admin_claimed: true,
        }
      );
    }
  }, []);

  const loadAuthedData = useCallback(async () => {
    try {
      const [bRes, dRes, eRes, aiRes, histRes] = await Promise.all([
        apiRequest<{ bots: BotRecord[] }>('/api/bots'),
        apiRequest<DashboardStats>('/api/dashboard/stats'),
        apiRequest<{ events: PlatformEventRecord[] }>('/api/events/my'),
        apiRequest<{ providers: AiProviderStatus[]; default_provider: 'gemini' | 'openai' | 'deepseek'; default_model: string }>('/api/ai/status'),
        apiRequest<{ history: typeof aiHistory }>('/api/ai/history'),
      ]);
      setBots(bRes.bots);
      setDashStats(dRes);
      setMyEvents(eRes.events);
      setAiProviders(aiRes.providers);
      setAiProvider(aiRes.default_provider);
      setAiModel(aiRes.default_model);
      setAiHistory(histRes.history);
    } catch {
      // ignore if logged out
    }
  }, []);

  useEffect(() => {
    void loadPublicOverview();
  }, [loadPublicOverview]);

  useEffect(() => {
    if (user) {
      setProfileForm({
        full_name: user.full_name,
        email: user.email || '',
        telegram_id: user.telegram_id || '',
        new_password: '',
      });
      setBuilderForm((prev) => ({
        ...prev,
        admin_telegram_id: prev.admin_telegram_id || (user.role === 'super_admin' ? '' : user.telegram_id || ''),
      }));
      void loadAuthedData();
    }
  }, [user, loadAuthedData]);

  const navigate = (target: PageId) => {
    setPage(target);
    setMobileNavOpen(false);
    if (target !== 'bots') {
      setSelectedBotId(null);
      setWorkspaceInitialTab('overview');
    }
  };

  const applyPostAuthRedirect = (loggedInUser: UserProfile) => {
    if (pendingDeepLink) {
      const target = pendingDeepLink;
      setPendingDeepLink(null);
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
      if (target.page === 'builder') {
        setBuilderStep(1);
        navigate('builder');
        return;
      }
      if (target.page === 'bots') {
        if (target.botId) setSelectedBotId(target.botId);
        if (target.tab) setWorkspaceInitialTab(target.tab);
        navigate('bots');
        return;
      }
    }
    navigate(loggedInUser.role === 'super_admin' ? 'admin' : 'dashboard');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(loginForm),
      });
      setAuthToken(res.token);
      setUser(res.user);
      applyPostAuthRedirect(res.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'خطا در ورود');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleOwnerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/owner-login', {
        method: 'POST',
        body: JSON.stringify({ password: ownerPassword }),
      });
      if (res.user.role !== 'super_admin') {
        setAuthToken(null);
        setAuthError('مجوز مالک کل برای این حساب تأیید نشد.');
        return;
      }
      setAuthToken(res.token);
      setUser(res.user);
      setOwnerPassword('');
      navigate('admin');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'خطا در ورود مالک کل');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(registerForm),
      });
      setAuthToken(res.token);
      setUser(res.user);
      void loadPublicOverview();
      applyPostAuthRedirect(res.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'خطا در ثبت‌نام');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/claim-super-admin', {
        method: 'POST',
        body: JSON.stringify(claimForm),
      });
      setAuthToken(res.token);
      setUser(res.user);
      void loadPublicOverview();
      navigate('admin');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'خطا در ثبت مالک اصلی');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setBots([]);
    navigate('home');
  };

  const handleValidateBotToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setBuilderBusy(true);
    setBuilderError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        bot: { telegram_bot_id: string; bot_username: string; bot_name: string };
      }>('/api/bots/validate-token', {
        method: 'POST',
        body: JSON.stringify({ token: builderToken }),
      });
      setValidatedBotInfo(res.bot);
      setBuilderForm((prev) => ({
        ...prev,
        shop_name: prev.shop_name || res.bot.bot_name,
      }));
      setBuilderStep(2);
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : 'اعتبارسنجی توکن ناموفق بود');
    } finally {
      setBuilderBusy(false);
    }
  };

  const handleCreateBot = async (e: React.FormEvent) => {
    e.preventDefault();
    setBuilderBusy(true);
    setBuilderError(null);
    try {
      const res = await apiRequest<{ bot: BotRecord }>('/api/bots', {
        method: 'POST',
        body: JSON.stringify({
          token: builderToken,
          ...builderForm,
        }),
      });
      setBuilderToken(''); // Clear sensitive token from memory immediately
      setShowBuilderToken(false);
      setCreatedBot(res.bot);
      setBuilderStep(3);
      await loadAuthedData();
      await loadPublicOverview();
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : 'خطا در ساخت ربات');
    } finally {
      setBuilderBusy(false);
    }
  };

  const handleToggleBotPower = async (targetBot: BotRecord) => {
    setTogglingBotId(targetBot.id);
    setBulkFeedback(null);
    try {
      const res = await apiRequest<{ bot: BotRecord; locked?: boolean; message?: string }>(`/api/bots/${targetBot.id}/start`, {
        method: 'POST',
      });
      setBots((prev) => prev.map((b) => (b.id === res.bot.id ? res.bot : b)));
      await loadAuthedData();
      setBulkFeedback({
        type: 'ok',
        text: `🔒 ربات @${targetBot.bot_username} در حالت ۲۴/۷ دائمی فعال است و همیشه روشن باقی می‌ماند.`,
      });
    } catch (err) {
      setBulkFeedback({ type: 'err', text: err instanceof Error ? err.message : 'خطا در بررسی وضعیت ربات' });
    } finally {
      setTogglingBotId(null);
    }
  };

  const handleRefreshBots = async () => {
    setRefreshingBots(true);
    try {
      await loadAuthedData();
      await loadPublicOverview();
    } finally {
      setRefreshingBots(false);
    }
  };

  const handleRestartSingleBot = async (targetBot: BotRecord) => {
    setTogglingBotId(targetBot.id);
    setBulkFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; succeeded: number; failed: number; errors: string[] }>('/api/bots/bulk', {
        method: 'POST',
        body: JSON.stringify({ bot_ids: [targetBot.id], action: 'restart' }),
      });
      await loadAuthedData();
      if (res.failed > 0) {
        setBulkFeedback({ type: 'err', text: res.errors[0] || `خطا در ری‌استارت @${targetBot.bot_username}` });
      } else {
        setBulkFeedback({ type: 'ok', text: `ربات @${targetBot.bot_username} با موفقیت ری‌استارت و متصل شد.` });
      }
    } catch (err) {
      setBulkFeedback({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ری‌استارت ربات' });
    } finally {
      setTogglingBotId(null);
    }
  };

  const handleDeleteSingleBot = async (botId: string) => {
    setTogglingBotId(botId);
    setBulkFeedback(null);
    try {
      await apiRequest('/api/bots/bulk', {
        method: 'POST',
        body: JSON.stringify({ bot_ids: [botId], action: 'delete' }),
      });
      setConfirmDeleteSingleBotId(null);
      setSelectedBotIds((prev) => prev.filter((id) => id !== botId));
      await loadAuthedData();
      await loadPublicOverview();
      setBulkFeedback({ type: 'ok', text: 'ربات با موفقیت از پنل و هسته سرور حذف شد.' });
    } catch (err) {
      setBulkFeedback({ type: 'err', text: err instanceof Error ? err.message : 'خطا در حذف ربات' });
    } finally {
      setTogglingBotId(null);
    }
  };

  const handleBulkAction = async (action: 'start' | 'stop' | 'restart' | 'delete') => {
    if (selectedBotIds.length === 0) return;
    setBulkBusy(true);
    setBulkFeedback(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        total: number;
        succeeded: number;
        failed: number;
        errors: string[];
      }>('/api/bots/bulk', {
        method: 'POST',
        body: JSON.stringify({ bot_ids: selectedBotIds, action }),
      });
      setConfirmBulkDelete(false);
      setSelectedBotIds([]);
      await loadAuthedData();
      await loadPublicOverview();
      const actionLabel =
        action === 'start' ? 'شروع' : action === 'stop' ? 'توقف' : action === 'restart' ? 'ری‌استارت' : 'حذف';
      if (res.failed > 0 && res.succeeded === 0) {
        setBulkFeedback({ type: 'err', text: res.errors[0] || `عملیات گروهی ${actionLabel} ناموفق بود.` });
      } else {
        setBulkFeedback({
          type: 'ok',
          text: `عملیات گروهی «${actionLabel}» انجام شد: ${res.succeeded} موفق${res.failed > 0 ? `، ${res.failed} ناموفق` : ''}.`,
        });
      }
    } catch (err) {
      setBulkFeedback({ type: 'err', text: err instanceof Error ? err.message : 'خطا در عملیات گروهی' });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleRunAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiBusy(true);
    setAiError(null);
    try {
      const res = await apiRequest<{ text: string; ai_used_today: number }>('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: aiPrompt,
          mode: aiMode,
          provider: aiProvider,
          model: aiModel,
          bot_id: aiTargetBotId || undefined,
        }),
      });
      setAiResult(res.text);
      await loadAuthedData();
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'خطای هوش مصنوعی');
    } finally {
      setAiBusy(false);
    }
  };

  const handleApplyAiBlueprint = async () => {
    if (!aiResult || !aiTargetBotId) return;
    const jsonMatch = aiResult.match(/\{[\s\S]*\}/);
    let parsed: { welcome_message?: string; description?: string; products?: Array<{ name_product: string; volume_gb: number; duration_days: number; price_toman: number }> } = {};
    if (jsonMatch) {
      try {
        parsed = JSON.parse(jsonMatch[0]);
      } catch {
        parsed = { welcome_message: aiResult.slice(0, 800) };
      }
    } else {
      parsed = { welcome_message: aiResult.slice(0, 800) };
    }
    try {
      await apiRequest('/api/ai/apply-to-bot', {
        method: 'POST',
        body: JSON.stringify({ bot_id: aiTargetBotId, ...parsed }),
      });
      setAiError(null);
      await loadAuthedData();
      setSelectedBotId(aiTargetBotId);
      navigate('bots');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'خطا در اعمال روی ربات');
    }
  };

  const isSuperAdmin = user?.role === 'super_admin';
  const activeBotWorkspace = selectedBotId ? bots.find((b) => b.id === selectedBotId) || null : null;
  const activePreviewScene = PREVIEW_SCENES[previewMode];

  if (miniAppMode) {
    return (
      <TelegramMiniApp
        initialMode={miniAppMode}
        onExitToSite={(botId) => {
          setMiniAppMode(null);
          const url = new URL(window.location.href);
          url.searchParams.delete('miniapp');
          url.searchParams.delete('tg');
          window.history.replaceState({}, '', `${url.pathname}${url.search}`);
          if (botId) {
            if (!user) {
              setPendingDeepLink({ page: 'bots', botId, tab: 'panels' });
              setAuthGateway('user');
              setAuthTab('login');
              setPage('auth');
            } else {
              setSelectedBotId(botId);
              setWorkspaceInitialTab('panels');
              setPage('bots');
            }
          }
        }}
      />
    );
  }

  // =========================================================
  // UNAUTHENTICATED LANDING / AUTH VIEW
  // =========================================================
  if (!user && (page === 'home' || page === 'auth' || page === 'support')) {
    return (
      <div className="min-h-screen bg-[#040409] text-slate-100 flex flex-col">
        {/* Strict 3-Zone Top Bar */}
        <header className="sticky top-0 z-40 border-b border-violet-500/20 bg-[#05050b]/85 backdrop-blur-xl">
          <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
            <button
              onClick={() => navigate('home')}
              className="flex items-center gap-3 text-base sm:text-lg font-extrabold tracking-wide text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              {emblemImgOk && (
                <img
                  src={EMBLEM_IMG}
                  alt="POMP NET MOHAMMAD"
                  referrerPolicy="no-referrer"
                  onError={() => setEmblemImgOk(false)}
                  className="w-8 h-8 rounded-lg object-cover border border-violet-400/35"
                />
              )}
              <span dir="ltr">👑 POMP NET MOHAMMAD</span>
            </button>

            <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
              <button onClick={() => navigate('home')} className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer">
                صفحه اصلی
              </button>
              <a href="#preview" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
                کاتالوگ و پیش‌نمایش
              </a>
              <a href="#capabilities" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
                قابلیت‌ها
              </a>
              <button onClick={() => navigate('support')} className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer">
                آموزش و اتصال
              </button>
            </nav>

            <div className="shrink-0">
              <button
                onClick={() => {
                  setAuthGateway('user');
                  setAuthError(null);
                  navigate('auth');
                }}
                className="pomp-glass-btn pomp-glass-btn-purple px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
              >
                ورود / ساخت رایگان ربات
              </button>
            </div>
          </div>
        </header>

        {page === 'home' && (
          <main className="flex-1">
            {/* Hero Section */}
            <section className="relative overflow-hidden border-b border-violet-500/15">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(168,85,247,0.18),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(6,182,212,0.12),transparent_50%)]"
              />

              <div className="relative max-w-7xl mx-auto px-6 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
                <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-violet-300">
                    <span>⚡ ULTIMATE BOT MANAGEMENT SYSTEM</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-cyan-300">💎 Premium Glass Experience</span>
                  </div>
                  <h1 className="text-3xl sm:text-5xl font-extrabold text-white leading-[1.2] [text-wrap:balance]">
                    ساخت و مدیریت واقعی تا ۱,۰۰۰ ربات هوشمند تلگرام
                  </h1>
                  <p className="text-base text-slate-300 leading-relaxed max-w-xl">
                    تنها با ثبت توکن <span className="font-mono text-cyan-300">@BotFather</span>، ربات اختصاصی شما با دکمه‌های تمام‌شیشه‌ای رنگی، فروش خودکار VPN (پنل‌های <span className="text-white font-medium">Marzban، 3x-ui، PasarGuard، Remnawave، Marzneshin و Hiddify</span>)، مرکز نشر دائمی کانال، ۷۴ قالب اصلی و کاتالوگ ۱,۰۰۰ ربات تخصصی روی سرور زنده فعال می‌شود.
                  </p>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      onClick={() => {
                        setAuthGateway('user');
                        setAuthTab('register');
                        setAuthError(null);
                        navigate('auth');
                      }}
                      className="pomp-glass-btn pomp-glass-btn-purple px-6 py-3 rounded-xl text-sm font-bold whitespace-nowrap"
                    >
                      شروع رایگان و ساخت ربات
                    </button>
                    <button
                      onClick={() => {
                        setAuthGateway('user');
                        setAuthTab('login');
                        setAuthError(null);
                        navigate('auth');
                      }}
                      className="pomp-glass-btn pomp-glass-btn-cyan px-5 py-3 rounded-xl text-sm font-semibold whitespace-nowrap"
                    >
                      ورود به پنل مدیریت
                    </button>
                    {overview?.master_bot_username && (
                      <a
                        href={`https://t.me/${overview.master_bot_username}`}
                        target="_blank"
                        rel="noreferrer"
                        className="pomp-glass-btn pomp-glass-btn-success px-4 py-3 rounded-xl text-xs font-bold whitespace-nowrap"
                      >
                        <span>شروع ربات مادر در تلگرام</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      onClick={() => setMiniAppMode('master')}
                      className="pomp-glass-btn pomp-glass-btn-violet px-4 py-3 rounded-xl text-xs font-bold whitespace-nowrap"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>باز کردن مینی‌اپ ربات‌ساز</span>
                    </button>
                    <a
                      href="https://t.me/pompnetmtproxy9bot"
                      target="_blank"
                      rel="noreferrer"
                      className="pomp-glass-btn pomp-glass-btn-orange px-4 py-3 rounded-xl text-xs font-bold whitespace-nowrap"
                    >
                      <span>ربات پروکسی @pompnetmtproxy9bot</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                    <button
                      onClick={() => {
                        setAuthGateway('owner');
                        setAuthError(null);
                        navigate('auth');
                      }}
                      className="pomp-glass-btn pomp-glass-btn-gold px-4 py-3 rounded-xl text-xs font-bold whitespace-nowrap"
                    >
                      <Crown className="w-4 h-4" />
                      <span>ورود اختصاصی مالک</span>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <div className="h-full min-h-[340px] rounded-2xl overflow-hidden border border-white/10 bg-[#0b0d15] relative">
                    {heroImgOk ? (
                      <img
                        src={HERO_IMG}
                        alt="هسته مرکزی MOHAMMAD POMPNET"
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImgOk(false)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-10 bg-gradient-to-br from-violet-950/50 via-[#0d0d16] to-sky-950/40">
                        <Bot className="w-16 h-16 text-violet-400 mb-3" />
                        <span className="text-sm text-slate-300">هسته مرکزی چندکاربره MOHAMMAD POMPNET</span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#06070c] via-[#06070c]/45 to-transparent pointer-events-none" />
                    <div className="absolute bottom-5 right-5 left-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="bg-[#06070c]/88 backdrop-blur-md border border-white/10 rounded-xl p-3.5">
                        <div className="text-[11px] text-slate-400">امنیت و رمزنگاری دیتابیس</div>
                        <div className="text-xs font-semibold text-white mt-0.5 font-mono" dir="ltr">AES-256-GCM · SCRYPT AUTH</div>
                      </div>
                      <div className="bg-[#06070c]/88 backdrop-blur-md border border-white/10 rounded-xl p-3.5">
                        <div className="text-[11px] text-slate-400">زیرساخت ربات‌های تلگرام</div>
                        <div className="text-xs font-semibold text-emerald-400 mt-0.5">دائمی و فعال · رایگان نامحدود</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Full-Width Live Metrics Strip */}
            <section className="max-w-7xl mx-auto px-6 py-10">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: 'کل ربات‌های ساخته‌شده', value: (overview?.total_bots ?? 0).toLocaleString('fa-IR') },
                  { label: 'ربات‌های فعال روی سرور', value: (overview?.active_bots ?? 0).toLocaleString('fa-IR') },
                  { label: 'کاربران ثبت‌نام‌شده', value: (overview?.total_users ?? 0).toLocaleString('fa-IR') },
                  { label: 'سفارش‌ها و اشتراک‌ها', value: (overview?.total_orders ?? 0).toLocaleString('fa-IR') },
                ].map((m) => (
                  <div key={m.label} className="bg-[#0b0d15] border border-white/[0.08] rounded-2xl p-5">
                    <div className="text-xs text-slate-400 mb-1.5">{m.label}</div>
                    <div className="text-2xl font-bold font-mono tabular-nums text-white">{m.value}</div>
                  </div>
                ))}
              </div>
            </section>

            {/* Interactive Glassmorphism Telegram Bot Showcase */}
            <section id="preview" className="max-w-7xl mx-auto px-6 py-12 border-t border-white/[0.08] space-y-8">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="space-y-2 max-w-2xl">
                  <h2 className="text-2xl font-bold text-white">پیش‌نمایش زنده منوهای شیشه‌ای و قالب‌های ربات</h2>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    هر یک از ۵۵ قالب تخصصی دارای دکمه‌های شیشه‌ای رنگی مجزا، پنل مدیریت داخل ربات و وب و جداسازی کامل قابلیت‌ها مطابق موضوع خود است. یکی از قالب‌ها را انتخاب کرده و دکمه‌ها را امتحان کنید:
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 p-1.5 pomp-glass-card rounded-2xl">
                  {(Object.keys(PREVIEW_SCENES) as Array<keyof typeof PREVIEW_SCENES>).map((modeKey, idx) => {
                    const colorBtn = ['pomp-glass-btn-success', 'pomp-glass-btn-cyan', 'pomp-glass-btn-purple', 'pomp-glass-btn-gold', 'pomp-glass-btn-orange'][idx % 5];
                    return (
                      <button
                        key={modeKey}
                        onClick={() => {
                          setPreviewMode(modeKey);
                          const firstKey = Object.keys(PREVIEW_SCENES[modeKey].responseMap)[0] || 'panels';
                          setPreviewActionKey(firstKey);
                        }}
                        className={`pomp-glass-btn px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                          previewMode === modeKey ? colorBtn : ''
                        }`}
                      >
                        {PREVIEW_SCENES[modeKey].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {/* Left: Real Architecture Highlights */}
                <div className="lg:col-span-5 bg-[#0b0d15] border border-white/[0.08] rounded-2xl p-6 flex flex-col justify-between space-y-6">
                  <div className="space-y-5">
                    <div className="space-y-1">
                      <div className="text-xs font-mono text-sky-400" dir="ltr">LIVE BOT ENGINE · {activePreviewScene.botHandle}</div>
                      <h3 className="text-lg font-bold text-white">امکانات واقعی در هر ربات</h3>
                    </div>

                    <div className="space-y-4 divide-y divide-white/[0.06]">
                      <div className="pt-1 space-y-1">
                        <div className="text-sm font-semibold text-white">دکمه شیشه‌ای سایت اختصاصی ربات</div>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          با وارد کردن آدرس وب‌سایت خود در تنظیمات ربات، دکمه شیشه‌ای آبی در صدر منوی ربات قرار می‌گیرد و کاربر مستقیماً وارد سایت شما می‌شود.
                        </p>
                      </div>
                      <div className="pt-4 space-y-1">
                        <div className="text-sm font-semibold text-white">افزودن پنل VPN در سایت و داخل تلگرام</div>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          ادمین‌ها هم با یک دکمه وارد بخش افزودن سرور در سایت می‌شوند و هم مستقیماً در تلگرام پنل‌های Marzban، 3x-ui، PasarGuard و Remnawave را متصل می‌کنند.
                        </p>
                      </div>
                      <div className="pt-4 space-y-1">
                        <div className="text-sm font-semibold text-white">لینک سایت ربات‌ساز برای تمام کاربران</div>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          تمام کاربران داخل ربات‌ها دکمه «ساخت ربات رایگان در سایت» دارند تا رایگان ربات خود را بسازند.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-black/40 border border-white/[0.08] text-xs text-slate-300 leading-relaxed">
                    {activePreviewScene.responseMap[previewActionKey] || activePreviewScene.responseMap.buy}
                  </div>
                </div>

                {/* Right: Simulated Telegram Glassmorphism UI */}
                <div className="lg:col-span-7 bg-[#0b0d15] border border-white/[0.08] rounded-2xl p-6 flex flex-col justify-between space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
                    <div>
                      <div className="text-sm font-bold text-white">{activePreviewScene.label}</div>
                      <div className="text-xs font-mono text-sky-400" dir="ltr">{activePreviewScene.botHandle}</div>
                    </div>
                    <span className="text-xs text-emerald-400">متصل به هسته تلگرام</span>
                  </div>

                  <div className="bg-[#0f1320] border border-white/[0.08] rounded-2xl p-4 text-sm text-slate-200 leading-relaxed whitespace-pre-line">
                    {activePreviewScene.welcome}
                  </div>

                  {/* Interactive Colored Glassmorphism Inline Buttons Grid (Strictly Separated by Mode) */}
                  <div className="space-y-2">
                    {previewMode === 'vpn_shop' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('site')}
                          className="w-full py-2.5 px-4 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          🌐 ورود به سایت اختصاصی ما
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('buy')}
                          className="w-full py-2.5 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          🛍 خرید اشتراک VPN (دسته‌بندی و حجم دلخواه)
                        </button>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('test')}
                            className="py-2.5 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            🔑 سرویس تست رایگان
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('services')}
                            className="py-2.5 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            📡 سرویس‌های من
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('tutorial')}
                            className="py-2.5 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            📚 آموزش اتصال
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('reseller')}
                            className="py-2.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            🌟 پنل نمایندگی
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('profile')}
                            className="py-2.5 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            👤 کیف پول و شارژ
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('rules')}
                            className="py-2.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            📜 قوانین سرویس
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('panels')}
                          className="w-full py-2.5 px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          🖥 افزودن پنل و مدیریت ربات در سایت / تلگرام
                        </button>
                      </>
                    )}

                    {previewMode === 'proxy_bot' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('miniapp')}
                          className="w-full py-2.5 px-4 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          📱 مینی‌اپ لیست پروکسی‌ها
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('proxy')}
                          className="w-full py-2.5 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          ⚡ پروکسی رایگان تلگرام (MTProto / SOCKS5)
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('proxyhub')}
                          className="w-full py-2.5 px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                        >
                          ⚡ پروکسی‌های ویژه @pompnetmtproxy9bot
                        </button>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('support')}
                            className="py-2.5 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            ☎️ پشتیبانی
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('panels')}
                            className="py-2.5 px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                          >
                            👨‍🔧 مدیریت پروکسی‌ها
                          </button>
                        </div>
                      </>
                    )}

                    {previewMode === 'game_center' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('games')}
                          className="w-full py-2.5 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          🎮 بازی‌ها و جایزه سکه رایگان
                        </button>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('profile')}
                            className="py-2.5 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            👤 کیف پول و سکه
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('support')}
                            className="py-2.5 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            ☎️ پشتیبانی
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('panels')}
                          className="w-full py-2.5 px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          👨‍🔧 پنل مدیریت ربات بازی
                        </button>
                      </>
                    )}

                    {previewMode === 'anon_messenger' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('anon')}
                          className="w-full py-2.5 px-4 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          💌 دریافت لینک و ارسال پیام ناشناس
                        </button>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('support')}
                            className="py-2.5 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            ☎️ پشتیبانی
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('panels')}
                            className="py-2.5 px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                          >
                            👨‍🔧 مدیریت ربات
                          </button>
                        </div>
                      </>
                    )}

                    {previewMode === 'all_in_one' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('site')}
                          className="w-full py-2.5 px-4 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          🌐 ورود به سایت اختصاصی ما
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('buy')}
                          className="w-full py-2.5 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          🛍 خرید اشتراک VPN
                        </button>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('test')}
                            className="py-2.5 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            🔑 سرویس تست رایگان
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('proxy')}
                            className="py-2.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            ⚡ پروکسی و QR کد
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('games')}
                            className="py-2.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            🎮 بازی و سکه رایگان
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewActionKey('anon')}
                            className="py-2.5 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-100 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer"
                          >
                            💌 پیام و لینک ناشناس
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('builder')}
                          className="w-full py-2.5 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          🚀 ساخت ربات رایگان در سایت ما
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewActionKey('panels')}
                          className="w-full py-2.5 px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-100 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer"
                        >
                          🖥 افزودن پنل و مدیریت ربات در سایت / تلگرام
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Open Full 1,000 Bots & 74 Templates Showcase Drawer on Website */}
              <div className="pomp-glass-card rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <Layers className="w-4 h-4 text-violet-300" />
                      کاتالوگ کامل ۱,۰۰۰ ربات تخصصی + ۷۴ قالب اصلی (در سایت و داخل تلگرام)
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      روی دکمه زیر بزنید تا تمام ۱,۰۰۰ ربات تخصصی زیر هم با دکمه‌های شیشه‌ای رنگی باز شوند و هر رباتی را خواستید بسازید.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFullLandingCatalog((v) => !v)}
                    className={`pomp-glass-btn ${showFullLandingCatalog ? 'pomp-glass-btn-success' : 'pomp-glass-btn-purple'} px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0`}
                  >
                    <Layers className="w-4 h-4" />
                    <span>
                      {showFullLandingCatalog
                        ? 'بستن نمای کاتالوگ ۱,۰۰۰ ربات'
                        : 'باز کردن کاتالوگ ۱,۰۰۰ ربات (نمایش همه زیر هم)'}
                    </span>
                  </button>
                </div>

                {showFullLandingCatalog && (
                  <BlueprintCatalogPicker
                    defaultExpandedAll
                    onSelectBlueprint={(item) => {
                      setBuilderForm((prev) => ({
                        ...prev,
                        bot_mode: 'blueprint_specialist',
                        blueprint_id: item.id,
                        blueprint_title: item.title,
                        description: item.desc,
                      }));
                      setAuthGateway('user');
                      setAuthTab('register');
                      setAuthError(null);
                      navigate('auth');
                    }}
                  />
                )}
              </div>
            </section>

            {/* All-in-One Capabilities Grid */}
            <section id="capabilities" className="max-w-7xl mx-auto px-6 py-12 border-t border-white/[0.08] space-y-8">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div className="space-y-2">
                  <h2 className="text-2xl font-bold text-white">تمام قابلیت‌ها به‌صورت رایگان و واقعی در یک هسته</h2>
                  <p className="text-sm text-slate-400">هر ربات ساخته‌شده در MOHAMMAD POMPNET بدون محدودیت زمانی به تمامی ماژول‌های فروش، سرگرمی، عضویت اجباری و مدیریت وب دسترسی دارد.</p>
                </div>
                <span className="text-xs font-mono text-sky-400 shrink-0" dir="ltr">FREE FOREVER · REAL ENGINE</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                {[
                  {
                    icon: Radio,
                    title: '۴ پنل واقعی فروش VPN',
                    desc: 'اتصال زنده به Marzban، 3x-ui، PasarGuard و Remnawave با ساخت آنی کانفیگ، سرویس تست رایگان، تمدید و بررسی مصرف.',
                  },
                  {
                    icon: Gamepad2,
                    title: 'بازی‌های واقعی، سکه و ناشناس',
                    desc: 'دوز ۳×۳، سنگ‌کاغذقیچی، اسلات و تاس تلگرام، کوییز هوش، جایزه روزانه، جدول برترین‌ها و سیستم لینک و پیام ناشناس.',
                  },
                  {
                    icon: Lock,
                    title: 'عضویت اجباری چندکاناله واقعی',
                    desc: 'قفل واقعی عضویت همزمان در چندین کانال عمومی و خصوصی با بررسی لحظه‌ای getChatMember و تست دسترسی ربات.',
                  },
                  {
                    icon: Globe,
                    title: 'سایت اختصاصی و کنترل آنی',
                    desc: 'ثبت آدرس سایت اختصاصی ربات با دکمه شیشه‌ای مستقیم، انتخاب قالب، تایید رسید، کد تخفیف و کنترل روشن/خاموش.',
                  },
                ].map((cap) => {
                  const Icon = cap.icon;
                  return (
                    <div key={cap.title} className="bg-[#0b0d15] border border-white/[0.08] hover:border-violet-500/40 transition-colors rounded-2xl p-6 space-y-3">
                      <div className="w-10 h-10 rounded-xl bg-violet-500/15 border border-violet-500/25 flex items-center justify-center text-violet-300">
                        <Icon className="w-5 h-5" />
                      </div>
                      <h3 className="text-base font-semibold text-white">{cap.title}</h3>
                      <p className="text-sm text-slate-400 leading-relaxed">{cap.desc}</p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Launch Blueprint Section */}
            <section id="blueprint" className="max-w-7xl mx-auto px-6 py-12 border-t border-white/[0.08] space-y-8">
              <div className="space-y-2">
                <h2 className="text-2xl font-bold text-white">مسیر راه‌اندازی در کمتر از ۶۰ ثانیه</h2>
                <p className="text-sm text-slate-400">از ثبت‌نام رایگان تا فعال‌سازی همزمان فروش، سرگرمی، پیام ناشناس و مدیریت کامل در وب و تلگرام.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {[
                  {
                    step: '۰۱',
                    title: 'اعتبارسنجی واقعی توکن تلگرام',
                    desc: 'توکن دریافتی از @BotFather مستقیماً از طریق API تلگرام بررسی، با AES-256-GCM رمزنگاری و روی سرور راه‌اندازی می‌شود.',
                  },
                  {
                    step: '۰۲',
                    title: 'انتخاب قالب، سایت و کانال‌های اجباری',
                    desc: 'قالب ربات، آدرس سایت اختصاصی ربات، پنل VPN و لیست کانال‌های جوین اجباری را یکجا تنظیم کنید.',
                  },
                  {
                    step: '۰۳',
                    title: 'مدیریت زنده کاربران و کنترل آنی',
                    desc: 'مشتریان، سفارش‌ها و امتیازها را ببینید، پیام همگانی بفرستید، رسیدها را تایید کنید و هر زمان ربات را روشن یا خاموش نمایید.',
                  },
                ].map((item) => (
                  <div key={item.title} className="bg-[#0b0d15] border border-white/[0.08] rounded-2xl p-6 space-y-3">
                    <div className="text-xs font-mono font-bold text-sky-400">{item.step}</div>
                    <h3 className="text-base font-semibold text-white">{item.title}</h3>
                    <p className="text-sm text-slate-400 leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>
            </section>
          </main>
        )}

        {page === 'auth' && (
          <main className="flex-1 flex items-center justify-center px-6 py-12">
            <div className="w-full max-w-md space-y-4">
              {pendingDeepLink && (
                <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/25 text-xs text-sky-200 leading-relaxed">
                  پس از ورود یا ثبت‌نام، به‌صورت خودکار به بخش{' '}
                  <strong>{pendingDeepLink.page === 'builder' ? 'ساخت ربات جدید' : 'مدیریت سرورها و پنل‌های ربات'}</strong>{' '}
                  هدایت می‌شوید.
                </div>
              )}

              {/* Separated Portal Gateway Selector */}
              <div className="grid grid-cols-2 gap-2.5 p-2 pomp-glass-card rounded-2xl">
                <button
                  onClick={() => {
                    setAuthGateway('user');
                    setAuthError(null);
                  }}
                  className={`pomp-glass-btn py-2.5 px-3 rounded-xl text-xs font-semibold ${
                    authGateway === 'user' ? 'pomp-glass-btn-purple' : ''
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>بخش کاربران (رایگان)</span>
                </button>
                <button
                  onClick={() => {
                    setAuthGateway('owner');
                    setAuthError(null);
                  }}
                  className={`pomp-glass-btn py-2.5 px-3 rounded-xl text-xs font-semibold ${
                    authGateway === 'owner' ? 'pomp-glass-btn-gold' : 'pomp-glass-btn-cyan'
                  }`}
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>ورود اختصاصی مالک</span>
                </button>
              </div>

              {authGateway === 'user' ? (
                <div className="pomp-glass-card rounded-2xl p-6 space-y-6">
                  <div className="flex items-center gap-2 p-1.5 bg-black/50 rounded-xl border border-white/10">
                    <button
                      onClick={() => {
                        setAuthTab('login');
                        setAuthError(null);
                      }}
                      className={`pomp-glass-btn flex-1 py-2 text-xs font-semibold rounded-xl ${
                        authTab === 'login' ? 'pomp-glass-btn-purple' : ''
                      }`}
                    >
                      ورود کاربر
                    </button>
                    <button
                      onClick={() => {
                        setAuthTab('register');
                        setAuthError(null);
                      }}
                      className={`pomp-glass-btn flex-1 py-2 text-xs font-semibold rounded-xl ${
                        authTab === 'register' ? 'pomp-glass-btn-success' : ''
                      }`}
                    >
                      ثبت‌نام رایگان
                    </button>
                  </div>

                  {authError && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                      {authError}
                    </div>
                  )}

                  {authTab === 'login' && (
                    <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
                      <div>
                        <div className="text-[11px] font-mono text-violet-300 mb-1" dir="ltr">POMP NET MOHAMMAD · USER PORTAL</div>
                        <h2 className="text-lg font-bold text-white">ورود دائمی به حساب کاربری</h2>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">نام کاربری یا شناسه عددی تلگرام</label>
                        <input
                          required
                          dir="ltr"
                          value={loginForm.identifier}
                          onChange={(e) => setLoginForm({ ...loginForm, identifier: e.target.value })}
                          placeholder="username or telegram id"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm font-mono text-white focus:border-violet-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">رمز عبور</label>
                        <input
                          required
                          type="password"
                          dir="ltr"
                          value={loginForm.password}
                          onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm text-white focus:border-violet-400 focus:outline-none"
                        />
                      </div>
                      <button
                        disabled={authBusy}
                        type="submit"
                        className="pomp-glass-btn pomp-glass-btn-purple w-full py-2.5 rounded-xl text-sm font-bold"
                      >
                        {authBusy ? 'در حال بررسی...' : 'ورود به پنل کاربری'}
                      </button>
                    </form>
                  )}

                  {authTab === 'register' && (
                    <form onSubmit={(e) => void handleRegister(e)} className="space-y-4">
                      <div>
                        <div className="text-[11px] font-mono text-emerald-300 mb-1" dir="ltr">POMP NET MOHAMMAD · FREE ACCOUNT</div>
                        <h2 className="text-lg font-bold text-white">ثبت‌نام رایگان با رمز عبور دائمی</h2>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">نام کامل</label>
                        <input
                          required
                          value={registerForm.full_name}
                          onChange={(e) => setRegisterForm({ ...registerForm, full_name: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm text-white"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-slate-400 mb-1">نام کاربری (انگلیسی)</label>
                          <input
                            required
                            dir="ltr"
                            value={registerForm.username}
                            onChange={(e) => setRegisterForm({ ...registerForm, username: e.target.value })}
                            placeholder="ali_vpn"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm font-mono text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-400 mb-1">آیدی عددی تلگرام (اختیاری)</label>
                          <input
                            dir="ltr"
                            value={registerForm.telegram_id}
                            onChange={(e) => setRegisterForm({ ...registerForm, telegram_id: e.target.value })}
                            placeholder="123456789"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm font-mono text-white"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">رمز عبور دائمی (حداقل ۶ کاراکتر)</label>
                        <input
                          required
                          type="password"
                          dir="ltr"
                          value={registerForm.password}
                          onChange={(e) => setRegisterForm({ ...registerForm, password: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm text-white"
                        />
                      </div>
                      <button
                        disabled={authBusy}
                        type="submit"
                        className="pomp-glass-btn pomp-glass-btn-success w-full py-2.5 rounded-xl text-sm font-bold"
                      >
                        {authBusy ? 'در حال ثبت‌نام...' : 'ثبت‌نام رایگان و ورود به پنل کاربران'}
                      </button>
                    </form>
                  )}
                </div>
              ) : (
                <div className="pomp-glass-card pomp-glass-card-gold rounded-2xl p-6 space-y-5">
                  <div>
                    <div className="text-[11px] font-mono text-amber-300 mb-1" dir="ltr">POMP NET MOHAMMAD · OWNER CONSOLE</div>
                    <h2 className="text-lg font-bold text-white">
                      {overview && !overview.super_admin_claimed
                        ? 'راه‌اندازی اولیه حساب مالک کل'
                        : 'ورود اختصاصی مالک کل سیستم'}
                    </h2>
                  </div>

                  {authError && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                      {authError}
                    </div>
                  )}

                  {overview && !overview.super_admin_claimed ? (
                    <form onSubmit={(e) => void handleClaimAdmin(e)} className="space-y-4">
                      <p className="text-xs text-slate-400 leading-relaxed">
                        این درگاه فقط برای احراز مالک کل سیستم و ثبت رمز عبور دائمی مدیریت کل در دسترس است.
                      </p>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">شناسه عددی تلگرام مالک</label>
                        <input
                          required
                          type="password"
                          dir="ltr"
                          value={claimForm.telegram_id}
                          onChange={(e) => setClaimForm({ ...claimForm, telegram_id: e.target.value })}
                          placeholder="شناسه عددی محرمانه مالک"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-black/60 border border-amber-500/25 text-sm font-mono text-amber-200"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">نام کاربری مالک</label>
                        <input
                          required
                          dir="ltr"
                          value={claimForm.username}
                          onChange={(e) => setClaimForm({ ...claimForm, username: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-amber-500/25 text-sm font-mono text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">رمز عبور قدرتمند مالک (حداقل ۸ کاراکتر)</label>
                        <input
                          required
                          type="password"
                          dir="ltr"
                          value={claimForm.password}
                          onChange={(e) => setClaimForm({ ...claimForm, password: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-amber-500/25 text-sm text-white"
                        />
                      </div>
                      <button
                        disabled={authBusy}
                        type="submit"
                        className="pomp-glass-btn pomp-glass-btn-gold w-full py-2.5 rounded-xl text-sm font-bold"
                      >
                        {authBusy ? 'در حال ثبت...' : 'تایید مالکیت و ورود به پنل مالک کل'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={(e) => void handleOwnerLogin(e)} className="space-y-4">
                      <p className="text-xs text-slate-400 leading-relaxed">
                        این بخش منحصراً برای مالک اصلی پلتفرم <strong className="text-white">POMP NET MOHAMMAD</strong> جهت کنترل ربات مادر، کاربران و سرورها طراحی شده است.
                      </p>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">رمز عبور مالک کل</label>
                        <input
                          required
                          type="password"
                          dir="ltr"
                          value={ownerPassword}
                          onChange={(e) => setOwnerPassword(e.target.value)}
                          placeholder="رمز عبور محرمانه مالک"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-amber-500/25 text-sm font-mono text-white focus:border-amber-400 focus:outline-none"
                        />
                      </div>
                      <button
                        disabled={authBusy}
                        type="submit"
                        className="pomp-glass-btn pomp-glass-btn-gold w-full py-2.5 rounded-xl text-sm font-bold"
                      >
                        {authBusy ? 'در حال ورود...' : 'ورود به پنل اختصاصی مالک'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {isGitHubPagesHost() && (
                <div className="pomp-glass-card pomp-glass-card-cyan rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-cyan-200">اتصال پنل GitHub Pages به سرور بک‌اند</span>
                    <span className="text-[10px] font-mono text-slate-400" dir="ltr">?api=https://...</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      dir="ltr"
                      value={apiBaseInput}
                      onChange={(e) => setApiBaseInput(e.target.value)}
                      placeholder="https://mohammadpompnetpanel.paroond.ir"
                      className="flex-1 px-3 py-2 rounded-xl bg-black/55 border border-cyan-500/25 text-xs font-mono text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setApiBaseUrl(apiBaseInput);
                        setApiBaseSavedMsg('آدرس سرور بک‌اند ذخیره شد.');
                        void loadPublicOverview();
                      }}
                      className="pomp-glass-btn pomp-glass-btn-cyan px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                    >
                      اتصال
                    </button>
                  </div>
                  {apiBaseSavedMsg && (
                    <div className="text-[11px] text-emerald-300">{apiBaseSavedMsg}</div>
                  )}
                </div>
              )}
            </div>
          </main>
        )}

        {page === 'support' && (
          <main className="flex-1 max-w-5xl mx-auto px-6 py-12 space-y-8">
            <h1 className="text-2xl font-bold text-white">آموزش راه‌اندازی ربات و اتصال پنل در MOHAMMAD POMPNET</h1>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-[#0b0d15] border border-white/[0.08] rounded-2xl p-6 space-y-3">
                <h2 className="text-base font-semibold text-white">۱. دریافت توکن از BotFather و ساخت ربات</h2>
                <ol className="text-sm text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
                  <li>در تلگرام وارد @BotFather شوید و دستور <code className="text-sky-400">/newbot</code> را ارسال کنید.</li>
                  <li>توکن دریافتی را کپی کرده و در بخش «ساخت ربات جدید» همین وب‌سایت وارد نمایید.</li>
                  <li>سیستم به‌صورت واقعی توکن را با تلگرام چک کرده و ربات اختصاصی شما را با دکمه‌های شیشه‌ای رنگی روشن می‌کند.</li>
                </ol>
              </div>
              <div className="bg-[#0b0d15] border border-white/[0.08] rounded-2xl p-6 space-y-3">
                <h2 className="text-base font-semibold text-white">۲. امکانات کامل داخل هر ربات</h2>
                <ul className="text-sm text-slate-300 space-y-2 leading-relaxed">
                  <li>فروش خودکار کانفیگ با اتصال به Marzban، 3x-ui، PasarGuard و Remnawave</li>
                  <li>مرکز بازی‌ها (دوز ۳×۳، سنگ کاغذ قیچی، اسلات، تاس، کوییز، جایزه روزانه و تبدیل سکه)</li>
                  <li>دکمه شیشه‌ای سایت اختصاصی، سیستم پیام ناشناس و قفل عضویت اجباری چندکاناله واقعی</li>
                </ul>
              </div>
            </div>
          </main>
        )}

        <footer className="border-t border-white/[0.08] py-6 text-center text-xs text-slate-500">
          MOHAMMAD POMPNET — پلتفرم رایگان ساخت، سرگرمی و مدیریت ربات‌های هوشمند تلگرام
        </footer>
      </div>
    );
  }

  // =========================================================
  // AUTHENTICATED SAAS WORKSPACE LAYOUT
  // =========================================================
  const userSidebarItems: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'داشبورد کاربری', icon: LayoutDashboard },
    { id: 'builder', label: 'ساخت ربات جدید', icon: PlusCircle },
    { id: 'bots', label: 'مدیریت ربات‌های من', icon: Bot },
    { id: 'ai', label: 'مرکز هوش مصنوعی', icon: Brain },
    { id: 'reports', label: 'گزارش‌ها', icon: BarChart3 },
    { id: 'settings', label: 'تنظیمات حساب', icon: Settings },
    { id: 'support', label: 'پشتیبانی و آموزش', icon: HelpCircle },
  ];
  const allSidebarItems = isSuperAdmin
    ? [{ id: 'admin' as PageId, label: 'پنل اختصاصی مالک', icon: ShieldCheck }, ...userSidebarItems]
    : userSidebarItems;

  return (
    <div className="min-h-screen bg-[#040409] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-l border-violet-500/20 bg-[#070710]/90 backdrop-blur-xl">
        <div className="px-5 py-5 border-b border-violet-500/15 flex items-center gap-3">
          {emblemImgOk && (
            <img
              src={EMBLEM_IMG}
              alt="POMP NET MOHAMMAD"
              referrerPolicy="no-referrer"
              onError={() => setEmblemImgOk(false)}
              className="w-8 h-8 rounded-lg object-cover border border-violet-400/35"
            />
          )}
          <div>
            <div className="font-extrabold text-xs text-white tracking-wide" dir="ltr">👑 POMP NET MOHAMMAD</div>
            <div className="text-[10px] text-violet-300 mt-0.5">
              {isSuperAdmin ? '⚡ ULTIMATE OWNER CONSOLE' : '💎 پرتال شیشه‌ای کاربران'}
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-4 overflow-y-auto">
          {isSuperAdmin && (
            <div className="space-y-1.5">
              <div className="px-3 text-[11px] font-mono text-amber-300">بخش اختصاصی مالک کل</div>
              <button
                onClick={() => navigate('admin')}
                className={`pomp-glass-btn w-full justify-start px-3.5 py-2.5 rounded-xl text-sm font-semibold ${
                  page === 'admin' ? 'pomp-glass-btn-gold' : 'pomp-glass-btn-cyan'
                }`}
              >
                <Crown className="w-4 h-4 shrink-0" />
                <span className="truncate">پنل اختصاصی مالک</span>
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            {isSuperAdmin && <div className="px-3 text-[11px] font-mono text-slate-400">فضای کاربری و ربات‌ها</div>}
            {userSidebarItems.map((item, idx) => {
              const Icon = item.icon;
              const active = page === item.id;
              const activeVariant = [
                'pomp-glass-btn-purple',
                'pomp-glass-btn-success',
                'pomp-glass-btn-cyan',
                'pomp-glass-btn-violet',
                'pomp-glass-btn-gold',
                'pomp-glass-btn-orange',
                'pomp-glass-btn-purple',
              ][idx % 7];
              return (
                <button
                  key={item.id}
                  onClick={() => navigate(item.id)}
                  className={`pomp-glass-btn w-full justify-start px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                    active ? activeVariant : 'text-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="p-4 border-t border-violet-500/15 space-y-3">
          <div className="text-xs">
            <div className="text-white font-medium truncate">{user?.full_name}</div>
            <div className="text-slate-400 font-mono truncate" dir="ltr">
              {isSuperAdmin ? 'OWNER · VERIFIED' : `@${user?.username}`}
            </div>
          </div>
          <button
            onClick={() => void handleLogout()}
            className="pomp-glass-btn pomp-glass-btn-danger w-full px-3 py-2 rounded-xl text-xs font-semibold"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>خروج از حساب</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#070710] border-l border-violet-500/25 p-4 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-white" dir="ltr">👑 POMP NET MOHAMMAD</span>
                <button onClick={() => setMobileNavOpen(false)} className="pomp-glass-btn pomp-glass-btn-danger p-1.5 rounded-lg">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="space-y-1.5">
                {allSidebarItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => navigate(item.id)}
                      className={`pomp-glass-btn w-full justify-start px-3 py-2.5 rounded-xl text-sm ${
                        page === item.id ? 'pomp-glass-btn-purple' : 'text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <button
              onClick={() => void handleLogout()}
              className="pomp-glass-btn pomp-glass-btn-danger w-full py-2 rounded-xl text-xs font-semibold"
            >
              خروج
            </button>
          </div>
          <div className="flex-1 bg-black/75" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-violet-500/20 bg-[#070710]/85 backdrop-blur-xl px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden pomp-glass-btn pomp-glass-btn-purple p-2 rounded-xl"
              aria-label="منو"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-slate-400">
              <span dir="ltr" className="font-bold text-violet-200">👑 POMP NET MOHAMMAD</span>
              <span className="mx-2" aria-hidden="true">/</span>
              <span className="text-white font-medium">
                {allSidebarItems.find((i) => i.id === page)?.label}
              </span>
            </div>
          </div>

          <button
            onClick={() => {
              setBuilderStep(1);
              setCreatedBot(null);
              navigate('builder');
            }}
            className="pomp-glass-btn pomp-glass-btn-success px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>ساخت ربات جدید</span>
          </button>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
          {/* PAGE: DASHBOARD */}
          {page === 'dashboard' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'ربات‌های فعال / کل', value: `${dashStats?.active_bots ?? 0} / ${dashStats?.total_bots ?? 0}` },
                  { label: 'مشتریان ربات‌های شما', value: (dashStats?.customers_count ?? 0).toLocaleString('fa-IR') },
                  { label: 'سفارش‌های ثبت‌شده', value: (dashStats?.orders_count ?? 0).toLocaleString('fa-IR') },
                  { label: 'درآمد کل (تومان)', value: (dashStats?.revenue_toman ?? 0).toLocaleString('fa-IR') },
                ].map((k) => (
                  <div key={k.label} className="pomp-glass-card rounded-2xl p-5">
                    <div className="text-xs text-slate-300 mb-1.5">{k.label}</div>
                    <div className="text-2xl font-bold font-mono tabular-nums text-white">{k.value}</div>
                  </div>
                ))}
              </div>

              <BotConnectionMonitorSection
                bots={bots}
                onSelectBot={(b) => {
                  setSelectedBotId(b.id);
                  setWorkspaceInitialTab('overview');
                  navigate('bots');
                }}
                onRefresh={() => void handleRefreshBots()}
              />

              <div className="pomp-glass-card rounded-2xl p-6">
                <h2 className="text-base font-semibold text-white mb-4">عملکرد ۷ روز اخیر سفارش‌های شما</h2>
                <AnalyticsAreaChart
                  data={(dashStats?.series_7d || []).map((s) => ({
                    label: s.date,
                    primary: s.orders,
                  }))}
                  primaryLabel="تعداد سفارش روزانه"
                  valueUnit="سفارش"
                />
              </div>

              <div className="pomp-glass-card rounded-2xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <h2 className="text-base font-semibold text-white">ربات‌های اخیر شما (۱۰ ربات در صفحه)</h2>
                  <div className="flex items-center gap-4 text-xs text-slate-400 font-mono tabular-nums">
                    <span>سقف ربات: {bots.length} / {dashStats?.max_bots_limit ?? 5}</span>
                    <button onClick={() => navigate('bots')} className="pomp-glass-btn pomp-glass-btn-primary px-3 py-1.5 rounded-xl text-xs font-sans">
                      مشاهده همه
                    </button>
                  </div>
                </div>
                {bots.length === 0 ? (
                  <div className="text-center py-8 space-y-3">
                    <p className="text-sm text-slate-400">هنوز رباتی در حساب خود نساخته‌اید.</p>
                    <button
                      onClick={() => navigate('builder')}
                      className="pomp-glass-btn pomp-glass-btn-success px-4 py-2 rounded-xl text-xs font-medium"
                    >
                      ساخت اولین ربات رایگان
                    </button>
                  </div>
                ) : (() => {
                  const totalBotPages = Math.max(1, Math.ceil(bots.length / 10));
                  const safeBotPage = Math.min(botsGridPage, totalBotPages);
                  const visibleDashBots = bots.slice((safeBotPage - 1) * 10, safeBotPage * 10);
                  const dashCardPalette = [
                    'pomp-glass-card-purple',
                    'pomp-glass-card-emerald',
                    'pomp-glass-card-cyan',
                    'pomp-glass-card-gold',
                    'pomp-glass-card-orange',
                    'pomp-glass-card-violet',
                  ];
                  return (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                        {visibleDashBots.map((b, idx) => (
                          <div
                            key={b.id}
                            className={`pomp-glass-card ${dashCardPalette[idx % dashCardPalette.length]} text-right p-4 rounded-xl space-y-3 flex flex-col justify-between`}
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-white text-sm truncate">{b.shop_name}</span>
                                <BotConnectionBadge
                                  health={b.connection_health}
                                  fallbackStatus={b.status}
                                  isLivePolling={b.is_live_polling}
                                  compact
                                />
                              </div>
                              <div className="text-xs font-mono text-cyan-300 truncate" dir="ltr">@{b.bot_username}</div>
                              <div className="text-[11px] text-slate-300/80 font-mono tabular-nums">
                                {b.metrics.customers_count} کاربر · {b.metrics.panels_count} پنل · {b.metrics.orders_count} سفارش
                              </div>
                            </div>
                            <div className="flex flex-col gap-1.5 pt-1">
                              <button
                                onClick={() => {
                                  setSelectedBotId(b.id);
                                  setWorkspaceInitialTab('overview');
                                  navigate('bots');
                                }}
                                className="pomp-glass-btn pomp-glass-btn-purple w-full py-1.5 px-2.5 rounded-xl text-xs font-semibold"
                              >
                                مدیریت ربات
                              </button>
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={() => {
                                    setSelectedBotId(b.id);
                                    setWorkspaceInitialTab('panels');
                                    navigate('bots');
                                  }}
                                  className="pomp-glass-btn pomp-glass-btn-cyan flex-1 px-2 py-1.5 rounded-xl text-[11px] font-semibold whitespace-nowrap"
                                >
                                  پنل‌ها
                                </button>
                                <button
                                  type="button"
                                  disabled={togglingBotId === b.id}
                                  onClick={() => void handleToggleBotPower(b)}
                                  className="pomp-glass-btn pomp-glass-btn-success px-2 py-1.5 rounded-xl text-[11px] font-semibold whitespace-nowrap"
                                  title="این ربات در وضعیت ۲۴/۷ دائمی فعال است و هرگز خاموش نمی‌شود"
                                >
                                  🟢 قفل ۲۴/۷
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                      {totalBotPages > 1 && (
                        <div className="flex items-center justify-center gap-2 pt-2">
                          <button
                            type="button"
                            disabled={safeBotPage <= 1}
                            onClick={() => setBotsGridPage((p) => Math.max(1, p - 1))}
                            className="pomp-glass-btn pomp-glass-btn-orange px-3.5 py-1.5 rounded-xl text-xs font-semibold"
                          >
                            قبلی
                          </button>
                          <span className="text-xs font-mono text-slate-300 px-3">
                            صفحه {safeBotPage} از {totalBotPages}
                          </span>
                          <button
                            type="button"
                            disabled={safeBotPage >= totalBotPages}
                            onClick={() => setBotsGridPage((p) => Math.min(totalBotPages, p + 1))}
                            className="pomp-glass-btn pomp-glass-btn-cyan px-3.5 py-1.5 rounded-xl text-xs font-semibold"
                          >
                            بعدی
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* PAGE: BOT BUILDER WIZARD */}
          {page === 'builder' && (
            <div className="max-w-3xl mx-auto pomp-glass-card rounded-2xl p-6 space-y-6">
              <div>
                <div className="text-xs text-cyan-300 mb-1">مرحله {builderStep} از ۳ · ساخت رایگان در پلتفرم POMP NET MOHAMMAD</div>
                <h2 className="text-xl font-bold text-white">ساخت ربات تلگرام با توکن واقعی</h2>
              </div>

              {builderError && (
                <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-200 flex items-center gap-2">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>{builderError}</span>
                </div>
              )}

              {builderStep === 1 && (
                overview?.public_bot_creation_enabled === false && user?.role !== 'super_admin' ? (
                  <div className="p-5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-200 leading-relaxed">
                    🔒 ساخت ربات جدید با توکن موقتاً توسط مدیر کل سیستم غیرفعال شده است. ربات‌های فعلی شما طبق روال عادی فعال هستند.
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleValidateBotToken(e)} className="space-y-4">
                    <p className="text-sm text-slate-300 leading-relaxed">
                      توکن ربات دریافتی از <span className="font-mono text-cyan-300">@BotFather</span> را وارد کنید. سیستم همین الان با API رسمی تلگرام اعتبارسنجی انجام می‌دهد و توکن را پس از رمزنگاری AES-256-GCM ذخیره می‌کند.
                    </p>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1.5">Bot Token</label>
                      <div className="relative">
                        <input
                          required
                          type={showBuilderToken ? 'text' : 'password'}
                          autoComplete="off"
                          spellCheck={false}
                          dir="ltr"
                          value={builderToken}
                          onChange={(e) => setBuilderToken(e.target.value)}
                          placeholder="1234567890:AAF..."
                          className="w-full px-4 py-3 pl-11 rounded-xl bg-black/55 border border-violet-500/30 text-sm font-mono text-white focus:border-violet-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowBuilderToken((v) => !v)}
                          title={showBuilderToken ? 'مخفی کردن توکن' : 'نمایش توکن'}
                          className="pomp-glass-btn pomp-glass-btn-cyan absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg"
                        >
                          {showBuilderToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    <button
                      disabled={builderBusy}
                      type="submit"
                      className="pomp-glass-btn pomp-glass-btn-purple w-full py-3 rounded-xl text-sm font-bold"
                    >
                      {builderBusy ? 'در حال اعتبارسنجی با تلگرام...' : 'اعتبارسنجی واقعی توکن و ادامه'}
                    </button>
                    <a
                      href="https://t.me/BotFather"
                      target="_blank"
                      rel="noreferrer"
                      className="pomp-glass-btn pomp-glass-btn-success w-full py-2.5 px-4 rounded-xl text-xs font-bold"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>دریافت توکن از @BotFather در تلگرام (ارسال دستور /newbot)</span>
                    </a>
                  </form>
                )
              )}

              {builderStep === 2 && validatedBotInfo && (
                <form onSubmit={(e) => void handleCreateBot(e)} className="space-y-4">
                  <div className="pomp-glass-card pomp-glass-card-emerald p-4 rounded-xl text-sm space-y-1">
                    <div className="text-emerald-300 font-medium">توکن توسط Telegram Bot API تایید شد</div>
                    <div className="text-xs text-slate-300 font-mono">
                      {validatedBotInfo.bot_name} · @{validatedBotInfo.bot_username} · ID: {validatedBotInfo.telegram_bot_id}
                    </div>
                  </div>

                  {/* 74-Template Isolated Selector + 1,000-Bot Catalog */}
                  <div className="space-y-3">
                    <label className="block text-xs text-slate-300 font-medium">
                      انتخاب از ۷۴ قالب تخصصی اصلی یا ۱,۰۰۰ ربات آماده کاتالوگ (جداسازی کامل قابلیت‌ها)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
                      {BOT_MODE_PRESETS.map((tpl, idx) => {
                        const active = builderForm.bot_mode === tpl.id && !builderForm.blueprint_id;
                        const tplCardColor = [
                          'pomp-glass-card-purple',
                          'pomp-glass-card-emerald',
                          'pomp-glass-card-cyan',
                          'pomp-glass-card-gold',
                          'pomp-glass-card-orange',
                          'pomp-glass-card-violet',
                        ][idx % 6];
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() =>
                              setBuilderForm((prev) => ({
                                ...prev,
                                bot_mode: tpl.id,
                                blueprint_id: '',
                                blueprint_title: '',
                                site_button_only: tpl.id === 'site_button_only' ? true : prev.site_button_only,
                                ...tpl.preset,
                              }))
                            }
                            className={`pomp-glass-card text-right p-3 rounded-xl cursor-pointer transition-all ${
                              active
                                ? 'border-emerald-400 bg-emerald-500/20 ring-1 ring-emerald-400/50 text-white'
                                : `${tplCardColor} text-slate-100 hover:-translate-y-0.5`
                            }`}
                          >
                            <div className="text-xs font-bold">{tpl.title}</div>
                            <div className="text-[11px] text-slate-300/85 mt-1 leading-snug">{tpl.desc}</div>
                          </button>
                        );
                      })}
                    </div>

                    <BlueprintCatalogPicker
                      selectedBlueprintId={builderForm.blueprint_id}
                      selectedBlueprintTitle={builderForm.blueprint_title}
                      onSelectBlueprint={(item: CatalogBlueprintItem) => {
                        const bpPreset = BOT_MODE_PRESETS.find((p) => p.id === 'blueprint_specialist')?.preset;
                        setBuilderForm((prev) => ({
                          ...prev,
                          bot_mode: 'blueprint_specialist',
                          blueprint_id: item.id,
                          blueprint_title: item.title,
                          description: prev.description || item.desc,
                          ...(bpPreset || {}),
                        }));
                      }}
                      onClearBlueprint={() =>
                        setBuilderForm((prev) => ({
                          ...prev,
                          blueprint_id: '',
                          blueprint_title: '',
                        }))
                      }
                    />

                    <label className="flex items-center gap-2.5 text-xs text-sky-200 cursor-pointer p-3 rounded-xl bg-sky-500/10 border border-sky-500/25">
                      <input
                        type="checkbox"
                        checked={builderForm.site_button_only || builderForm.bot_mode === 'site_button_only'}
                        onChange={(e) =>
                          setBuilderForm((prev) => ({
                            ...prev,
                            site_button_only: e.target.checked,
                          }))
                        }
                      />
                      <span>
                        حالت «فقط دکمه سایت» — ربات پس از /start فقط دکمه شیشه‌ای رنگی ورود فوری به سایت (باز برای همه) را نمایش دهد
                      </span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">نام فروشگاه / ربات</label>
                      <input
                        required
                        value={builderForm.shop_name}
                        onChange={(e) => setBuilderForm({ ...builderForm, shop_name: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">زبان ربات</label>
                      <select
                        value={builderForm.language}
                        onChange={(e) => setBuilderForm({ ...builderForm, language: e.target.value as 'fa' | 'en' })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white"
                      >
                        <option value="fa">فارسی</option>
                        <option value="en">English</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">توضیحات ربات</label>
                    <input
                      value={builderForm.description}
                      onChange={(e) => setBuilderForm({ ...builderForm, description: e.target.value })}
                      placeholder="ربات همه‌کاره، فروش اشتراک پرسرعت و سرگرمی"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">شناسه عددی تلگرام مدیر ربات (برای دسترسی پنل داخل ربات)</label>
                      <input
                        dir="ltr"
                        value={builderForm.admin_telegram_id}
                        onChange={(e) => setBuilderForm({ ...builderForm, admin_telegram_id: e.target.value })}
                        placeholder="123456789"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm font-mono text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">آدرس سایت اختصاصی ربات (اختیاری)</label>
                      <input
                        dir="ltr"
                        type="url"
                        value={builderForm.website_url}
                        onChange={(e) => setBuilderForm({ ...builderForm, website_url: e.target.value })}
                        placeholder="https://yourdomain.com"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm font-mono text-white"
                      />
                    </div>
                  </div>

                  <ForcedChannelsEditor
                    value={builderForm.forced_channel}
                    onChange={(next) => setBuilderForm({ ...builderForm, forced_channel: next })}
                    label="کانال‌های جوین اجباری اختصاصی این ربات (چندکاناله، اختیاری)"
                    hint="می‌توانید چند کانال عمومی یا خصوصی به لیست اضافه کنید. بعد از ساخت ربات نیز می‌توانید در پنل مدیریت تغییر دهید یا تست دسترسی بزنید."
                  />

                  {builderForm.bot_mode === 'vpn_shop' && (
                    <div className="space-y-3 pt-1">
                      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 leading-relaxed">
                        قالب تخصصی فروش VPN انتخاب شده است: تمام بخش‌های غیرمرتبط (پروکسی، بازی، پیام ناشناس، هوش مصنوعی، QR و تبلیغ ربات‌ساز) به‌صورت خودکار مخفی هستند تا ربات فقط امکانات فروش VPN داشته باشد.
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                          <input
                            type="checkbox"
                            checked={builderForm.vpn_enabled}
                            onChange={(e) => setBuilderForm({ ...builderForm, vpn_enabled: e.target.checked })}
                          />
                          فروشگاه VPN، کانفیگ و خرید اشتراک
                        </label>
                        <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                          <input
                            type="checkbox"
                            checked={builderForm.test_account_enabled}
                            onChange={(e) => setBuilderForm({ ...builderForm, test_account_enabled: e.target.checked })}
                          />
                          سرویس تست رایگان VPN
                        </label>
                      </div>
                    </div>
                  )}

                  {(builderForm.bot_mode === 'proxy_bot' || builderForm.bot_mode === 'vip_proxy_hub') && (
                    <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-xs text-sky-200 leading-relaxed">
                      قالب تخصصی پروکسی مستقل انتخاب شده است: ربات شما به‌صورت کاملاً مجزا با دریافت خودکار پروکسی‌های زنده MTProto و مدیریت لینک‌های اختصاصی اجرا می‌شود و هیچ بخش فروش VPN یا تبلیغ ربات دیگر داخل آن قرار نمی‌گیرد.
                    </div>
                  )}

                  {builderForm.bot_mode !== 'vpn_shop' &&
                    builderForm.bot_mode !== 'proxy_bot' &&
                    builderForm.bot_mode !== 'vip_proxy_hub' &&
                    builderForm.bot_mode !== 'all_in_one' && (
                      <div className="space-y-3 pt-1">
                        <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-500/25 text-xs text-violet-200 leading-relaxed">
                          قالب تخصصی «{BOT_MODE_PRESETS.find((t) => t.id === builderForm.bot_mode)?.title || builderForm.bot_mode}» انتخاب شده است: ربات شما به‌صورت کاملاً ایزوله و فقط با دکمه‌ها و ابزارهای اختصاصی همین قالب در تلگرام، مینی‌اپ و پنل مدیریت وب اجرا می‌شود.
                        </div>
                        {(builderForm.bot_mode === 'downloader_ai' || builderForm.bot_mode === 'file_uploader') && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                              <input
                                type="checkbox"
                                checked={builderForm.ai_chat_enabled}
                                onChange={(e) => setBuilderForm({ ...builderForm, ai_chat_enabled: e.target.checked })}
                              />
                              دستیار هوش مصنوعی داخل ربات
                            </label>
                            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                              <input
                                type="checkbox"
                                checked={builderForm.qr_enabled}
                                onChange={(e) => setBuilderForm({ ...builderForm, qr_enabled: e.target.checked })}
                              />
                              ابزار ساخت QR کد
                            </label>
                          </div>
                        )}
                      </div>
                    )}

                  {builderForm.bot_mode === 'all_in_one' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                        <input
                          type="checkbox"
                          checked={builderForm.vpn_enabled}
                          onChange={(e) => setBuilderForm({ ...builderForm, vpn_enabled: e.target.checked })}
                        />
                        فروشگاه VPN، کانفیگ و خرید اشتراک
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                        <input
                          type="checkbox"
                          checked={builderForm.test_account_enabled}
                          onChange={(e) => setBuilderForm({ ...builderForm, test_account_enabled: e.target.checked })}
                        />
                        سرویس تست رایگان VPN
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                        <input
                          type="checkbox"
                          checked={builderForm.proxy_enabled}
                          onChange={(e) => setBuilderForm({ ...builderForm, proxy_enabled: e.target.checked })}
                        />
                        پروکسی رایگان MTProto / SOCKS5
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                        <input
                          type="checkbox"
                          checked={builderForm.qr_enabled}
                          onChange={(e) => setBuilderForm({ ...builderForm, qr_enabled: e.target.checked })}
                        />
                        ابزار ساخت QR کد
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                        <input
                          type="checkbox"
                          checked={builderForm.games_enabled}
                          onChange={(e) => setBuilderForm({ ...builderForm, games_enabled: e.target.checked })}
                        />
                        بازی‌ها (دوز، سنگ کاغذ قیچی، اسلات، کوییز)
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                        <input
                          type="checkbox"
                          checked={builderForm.anon_chat_enabled}
                          onChange={(e) => setBuilderForm({ ...builderForm, anon_chat_enabled: e.target.checked })}
                        />
                        سیستم پیام و لینک ناشناس اختصاصی
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                        <input
                          type="checkbox"
                          checked={builderForm.ai_chat_enabled}
                          onChange={(e) => setBuilderForm({ ...builderForm, ai_chat_enabled: e.target.checked })}
                        />
                        گفتگوی هوش مصنوعی داخل ربات
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-black/40 border border-white/10">
                        <input
                          type="checkbox"
                          checked={builderForm.allow_builder_promo}
                          onChange={(e) => setBuilderForm({ ...builderForm, allow_builder_promo: e.target.checked })}
                        />
                        نمایش دکمه تبلیغ ساخت ربات رایگان برای مشتریان
                      </label>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">پیام خوشامدگویی (اختیاری)</label>
                    <textarea
                      rows={3}
                      value={builderForm.welcome_message}
                      onChange={(e) => setBuilderForm({ ...builderForm, welcome_message: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white"
                    />
                  </div>

                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setBuilderStep(1)}
                      className="pomp-glass-btn pomp-glass-btn-orange px-4 py-2.5 rounded-xl text-sm font-semibold"
                    >
                      مرحله قبل
                    </button>
                    <button
                      disabled={builderBusy}
                      type="submit"
                      className="pomp-glass-btn pomp-glass-btn-success flex-1 py-2.5 rounded-xl text-sm font-bold"
                    >
                      {builderBusy ? 'در حال ساخت و راه‌اندازی...' : 'ساخت و اجرای واقعی ربات'}
                    </button>
                  </div>
                </form>
              )}

              {builderStep === 3 && createdBot && (
                <div className="space-y-5">
                  <div className="pomp-glass-card pomp-glass-card-emerald p-5 rounded-2xl space-y-2.5">
                    <div className="flex items-center gap-2 text-emerald-300 font-bold text-base">
                      <CheckCircle2 className="w-5 h-5" />
                      ربات شما با موفقیت در POMP NET MOHAMMAD ساخته و روشن شد.
                    </div>
                    <div className="text-sm text-slate-200 space-y-1">
                      <div>نام ربات / فروشگاه: {createdBot.shop_name}</div>
                      <div>آیدی ربات: <span className="font-mono text-cyan-300" dir="ltr">@{createdBot.bot_username}</span></div>
                      <div>وضعیت: <span className="text-emerald-300">روشن و فعال</span></div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <a
                      href={`https://t.me/${createdBot.bot_username}`}
                      target="_blank"
                      rel="noreferrer"
                      className="pomp-glass-btn pomp-glass-btn-cyan px-5 py-2.5 rounded-xl text-sm font-semibold"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>ورود به ربات در تلگرام</span>
                    </a>
                    <button
                      onClick={() => setMiniAppMode(createdBot.id)}
                      className="pomp-glass-btn pomp-glass-btn-success px-5 py-2.5 rounded-xl text-sm font-semibold"
                    >
                      باز کردن مینی‌اپ فروشگاه این ربات
                    </button>
                    <button
                      onClick={() => {
                        setSelectedBotId(createdBot.id);
                        navigate('bots');
                      }}
                      className="pomp-glass-btn pomp-glass-btn-purple px-5 py-2.5 rounded-xl text-sm font-semibold"
                    >
                      مدیریت پنل VPN و محصولات ربات
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PAGE: MY BOTS / WORKSPACE */}
          {page === 'bots' && (
            activeBotWorkspace ? (
              <BotWorkspace
                bot={activeBotWorkspace}
                initialTab={workspaceInitialTab}
                onBotUpdated={(updated) => {
                  setBots((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
                }}
                onBotDeleted={(deletedId) => {
                  setBots((prev) => prev.filter((b) => b.id !== deletedId));
                  setSelectedBotId(null);
                  setWorkspaceInitialTab('overview');
                }}
                onBack={() => {
                  setSelectedBotId(null);
                  setWorkspaceInitialTab('overview');
                }}
              />
            ) : (
              <div className="space-y-5">
                <div className="pomp-glass-card rounded-2xl p-5 space-y-4">
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <Crown className="w-5 h-5 text-amber-400" />
                        <span>مدیریت ربات‌های من (ظرفیت تا ۱,۰۰۰ ربات واقعی) — {bots.length} ربات ثبت‌شده</span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-1">
                        جستجوی آنی، فیلتر وضعیت، کنترل فردی و عملیات گروهی (شروع، توقف، ری‌استارت، حذف) با دکمه‌های تمام‌شیشه‌ای
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={refreshingBots}
                        onClick={() => void handleRefreshBots()}
                        className="pomp-glass-btn pomp-glass-btn-cyan px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshingBots ? 'animate-spin' : ''}`} />
                        <span>بروزرسانی</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBuilderStep(1);
                          navigate('builder');
                        }}
                        className="pomp-glass-btn pomp-glass-btn-success px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        <span>افزودن ربات جدید</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                    <div className="relative flex-1 max-w-md">
                      <Search className="w-4 h-4 text-cyan-300 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        placeholder="جستجوی ربات (نام، یوزرنیم یا شناسه)..."
                        value={botSearchQuery}
                        onChange={(e) => {
                          setBotSearchQuery(e.target.value);
                          setBotsGridPage(1);
                        }}
                        className="w-full pr-9 pl-3.5 py-2 rounded-xl bg-black/60 border border-violet-500/25 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {([
                        { id: 'all', label: `همه (${bots.length})`, cls: 'pomp-glass-btn-purple' },
                        { id: 'active', label: `فعال (${bots.filter((b) => b.status === 'active').length})`, cls: 'pomp-glass-btn-success' },
                        { id: 'stopped', label: `متوقف (${bots.filter((b) => b.status !== 'active').length})`, cls: 'pomp-glass-btn-orange' },
                      ] as const).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            setBotStatusFilter(f.id);
                            setBotsGridPage(1);
                          }}
                          className={`pomp-glass-btn px-3 py-1.5 rounded-xl text-xs font-semibold ${
                            botStatusFilter === f.id ? f.cls : ''
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {bulkFeedback && (
                    <div
                      className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                        bulkFeedback.type === 'ok'
                          ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                          : 'bg-rose-500/15 border-rose-500/35 text-rose-200'
                      }`}
                    >
                      <span>{bulkFeedback.text}</span>
                      <button type="button" onClick={() => setBulkFeedback(null)} className="text-white/70 hover:text-white">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <BotConnectionMonitorSection
                  bots={bots}
                  onSelectBot={(b) => {
                    setWorkspaceInitialTab('overview');
                    setSelectedBotId(b.id);
                  }}
                  onRefresh={() => void handleRefreshBots()}
                  title="وضعیت زنده اتصال ربات‌های شما"
                />

                {bots.length === 0 ? (
                  <div className="pomp-glass-card rounded-2xl p-12 text-center space-y-3">
                    <Bot className="w-12 h-12 text-violet-400 mx-auto" />
                    <p className="text-sm text-slate-300">شما هنوز هیچ رباتی نساخته‌اید.</p>
                    <button
                      onClick={() => navigate('builder')}
                      className="pomp-glass-btn pomp-glass-btn-success px-5 py-2.5 rounded-xl text-sm font-bold"
                    >
                      شروع ساخت رایگان ربات
                    </button>
                  </div>
                ) : (() => {
                  const filteredBots = bots.filter((b) => {
                    if (botStatusFilter === 'active' && b.status !== 'active') return false;
                    if (botStatusFilter === 'stopped' && b.status === 'active') return false;
                    const q = botSearchQuery.toLowerCase().trim();
                    if (!q) return true;
                    return (
                      b.shop_name.toLowerCase().includes(q) ||
                      b.bot_username.toLowerCase().includes(q) ||
                      b.id.toLowerCase().includes(q)
                    );
                  });
                  const pageSize = 10;
                  const totalBotPages = Math.max(1, Math.ceil(filteredBots.length / pageSize));
                  const safeBotPage = Math.min(botsGridPage, totalBotPages);
                  const visibleBots = filteredBots.slice((safeBotPage - 1) * pageSize, safeBotPage * pageSize);
                  const visibleIds = visibleBots.map((b) => b.id);
                  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedBotIds.includes(id));

                  const cardThemes = [
                    'pomp-glass-card-purple',
                    'pomp-glass-card-emerald',
                    'pomp-glass-card-cyan',
                    'pomp-glass-card-gold',
                    'pomp-glass-card-orange',
                    'pomp-glass-card-violet',
                  ];

                  return (
                    <div className="space-y-4">
                      {/* Bulk Actions Toolbar */}
                      <div className="pomp-glass-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (allVisibleSelected) {
                                setSelectedBotIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
                              } else {
                                setSelectedBotIds((prev) => [...new Set([...prev, ...visibleIds])]);
                              }
                            }}
                            className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-xs font-semibold"
                          >
                            {allVisibleSelected ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                            <span>{allVisibleSelected ? 'لغو انتخاب صفحه' : 'انتخاب همه صفحه'}</span>
                          </button>
                          {selectedBotIds.length > 0 && (
                            <>
                              <span className="text-xs font-mono text-violet-200 px-2">
                                {selectedBotIds.length} انتخاب‌شده
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedBotIds([]);
                                  setConfirmBulkDelete(false);
                                }}
                                className="pomp-glass-btn pomp-glass-btn-orange px-2.5 py-1.5 rounded-xl text-xs font-semibold"
                              >
                                پاک کردن انتخاب
                              </button>
                            </>
                          )}
                        </div>

                        {selectedBotIds.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={bulkBusy}
                              onClick={() => void handleBulkAction('start')}
                              className="pomp-glass-btn pomp-glass-btn-success px-3 py-1.5 rounded-xl text-xs font-semibold"
                            >
                              شروع انتخاب‌شده
                            </button>
                            <button
                              type="button"
                              disabled={bulkBusy}
                              onClick={() => void handleBulkAction('restart')}
                              className="pomp-glass-btn pomp-glass-btn-violet px-3 py-1.5 rounded-xl text-xs font-semibold"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>ری‌استارت</span>
                            </button>
                            <span
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300"
                              title="حالت ۲۴/۷ دائمی و ضدحذف فعال است"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>قفل ۲۴/۷ و ضدحذف فعال</span>
                            </span>
                          </div>
                        )}
                      </div>

                      {filteredBots.length === 0 ? (
                        <div className="pomp-glass-card rounded-2xl p-8 text-center text-sm text-slate-400">
                          رباتی با فیلتر فعلی پیدا نشد.
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
                          {visibleBots.map((b, idx) => {
                            const isSelected = selectedBotIds.includes(b.id);
                            const isDeletingSingle = confirmDeleteSingleBotId === b.id;
                            return (
                              <div
                                key={b.id}
                                className={`pomp-glass-card ${cardThemes[idx % cardThemes.length]} ${
                                  isSelected ? 'ring-2 ring-violet-400' : ''
                                } rounded-2xl p-3.5 flex flex-col justify-between gap-3`}
                              >
                                <div className="space-y-1.5 min-w-0">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSelectedBotIds((prev) =>
                                          prev.includes(b.id) ? prev.filter((id) => id !== b.id) : [...prev, b.id]
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-300 hover:text-white cursor-pointer"
                                      aria-label={`انتخاب ${b.shop_name}`}
                                    >
                                      {isSelected ? (
                                        <CheckSquare className="w-4 h-4 text-violet-300" />
                                      ) : (
                                        <Square className="w-4 h-4 text-slate-400" />
                                      )}
                                      <span>#{((safeBotPage - 1) * pageSize) + idx + 1}</span>
                                    </button>
                                    <BotConnectionBadge
                                      health={b.connection_health}
                                      fallbackStatus={b.status}
                                      isLivePolling={b.is_live_polling}
                                    />
                                  </div>

                                  <div className="text-sm font-bold text-white truncate">{b.shop_name}</div>
                                  <div className="text-xs font-mono text-cyan-300 truncate" dir="ltr">@{b.bot_username}</div>
                                  <div className="text-[11px] text-slate-300/80 font-mono tabular-nums truncate">
                                    {b.metrics.customers_count} کاربر · {b.metrics.panels_count} پنل · {b.metrics.orders_count} سفارش
                                  </div>
                                </div>

                                <div className="space-y-1.5 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setWorkspaceInitialTab('overview');
                                      setSelectedBotId(b.id);
                                    }}
                                    className="pomp-glass-btn pomp-glass-btn-purple w-full py-1.5 px-2.5 rounded-xl text-[11px] font-bold"
                                  >
                                    مدیریت و ویرایش
                                  </button>
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setWorkspaceInitialTab('panels');
                                        setSelectedBotId(b.id);
                                      }}
                                      className="pomp-glass-btn pomp-glass-btn-cyan py-1.5 px-2 rounded-xl text-[11px] font-semibold"
                                    >
                                      پنل‌ها
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setWorkspaceInitialTab('orders');
                                        setSelectedBotId(b.id);
                                      }}
                                      className="pomp-glass-btn pomp-glass-btn-gold py-1.5 px-2 rounded-xl text-[11px] font-semibold"
                                    >
                                      آمار
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-3 gap-1">
                                    <button
                                      type="button"
                                      disabled={togglingBotId === b.id}
                                      onClick={() => void handleToggleBotPower(b)}
                                      className="pomp-glass-btn pomp-glass-btn-success py-1.5 px-1.5 rounded-xl text-[10px] font-bold"
                                      title="این ربات در وضعیت ۲۴/۷ دائمی فعال است و هرگز خاموش نمی‌شود"
                                    >
                                      🟢 قفل ۲۴/۷
                                    </button>
                                    <button
                                      type="button"
                                      disabled={togglingBotId === b.id}
                                      onClick={() => void handleRestartSingleBot(b)}
                                      className="pomp-glass-btn pomp-glass-btn-violet py-1.5 px-1.5 rounded-xl text-[10px] font-bold"
                                      title="ری‌استارت اتصال ربات"
                                    >
                                      ری‌استارت
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setBulkFeedback({
                                          type: 'ok',
                                          text: `🛡 ربات @${b.bot_username} دارای قفل ضدحذف دائمی و روشنایی ۲۴/۷ است.`,
                                        })
                                      }
                                      className="pomp-glass-btn pomp-glass-btn-cyan py-1.5 px-1.5 rounded-xl text-[10px] font-bold"
                                      title="ضدحذف دائمی فعال است"
                                    >
                                      ضدحذف
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {totalBotPages > 1 && (
                        <div className="flex items-center justify-center gap-3 pt-2">
                          <button
                            type="button"
                            disabled={safeBotPage <= 1}
                            onClick={() => setBotsGridPage((p) => Math.max(1, p - 1))}
                            className="pomp-glass-btn pomp-glass-btn-orange px-4 py-2 rounded-xl text-xs font-semibold"
                          >
                            صفحه قبلی
                          </button>
                          <span className="text-xs font-mono text-slate-300 px-3 tabular-nums">
                            صفحه {safeBotPage} از {totalBotPages} (کل: {filteredBots.length} ربات)
                          </span>
                          <button
                            type="button"
                            disabled={safeBotPage >= totalBotPages}
                            onClick={() => setBotsGridPage((p) => Math.min(totalBotPages, p + 1))}
                            className="pomp-glass-btn pomp-glass-btn-cyan px-4 py-2 rounded-xl text-xs font-semibold"
                          >
                            صفحه بعدی
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )
          )}

          {/* PAGE: AI CENTER */}
          {page === 'ai' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form onSubmit={(e) => void handleRunAi(e)} className="pomp-glass-card rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-violet-400" />
                    مرکز هوش مصنوعی MOHAMMAD POMPNET
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-slate-400">
                    {dashStats?.ai_used_today ?? 0}/{dashStats?.ai_daily_limit ?? 50}
                  </span>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">ارائه‌دهنده هوش مصنوعی</label>
                  <select
                    value={aiProvider}
                    onChange={(e) => {
                      const next = e.target.value as typeof aiProvider;
                      setAiProvider(next);
                      const prov = aiProviders.find((p) => p.id === next);
                      if (prov?.models[0]) setAiModel(prov.models[0].id);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-sm text-white"
                  >
                    {aiProviders.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.configured ? 'آماده' : 'غیرفعال — بدون کلید'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">مدل</label>
                  <select
                    value={aiModel}
                    onChange={(e) => setAiModel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-sm text-white"
                  >
                    {(aiProviders.find((p) => p.id === aiProvider)?.models || []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">قابلیت هوش مصنوعی</label>
                  <select
                    value={aiMode}
                    onChange={(e) => setAiMode(e.target.value as typeof aiMode)}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-sm text-white"
                  >
                    <option value="assistant">پاسخگویی هوشمند و دستیار مدیر</option>
                    <option value="bot_architect">ساخت پیکربندی ربات با توضیحات متنی</option>
                    <option value="python_code">تولید کد پایتون ربات تلگرام</option>
                    <option value="telegram_commands">طراحی دستورات و منوهای تلگرام</option>
                    <option value="welcome_copy">طراحی پیام خوشامدگویی حرفه‌ای</option>
                    <option value="debug_fix">تشخیص خطا و اصلاح کد</option>
                    <option value="growth_ideas">پیشنهاد امکانات و افزایش فروش</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">ربات مرتبط (اختیاری)</label>
                  <select
                    value={aiTargetBotId}
                    onChange={(e) => setAiTargetBotId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-sm text-white"
                  >
                    <option value="">بدون انتخاب ربات</option>
                    {bots.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.shop_name} (@{b.bot_username})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">توضیحات یا سوال شما</label>
                  <textarea
                    required
                    rows={4}
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="مثال: یک ربات فروش اشتراک آلمان و هلند با ۳ پلن اقتصادی و پیام خوشامدگویی شیک طراحی کن"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm text-white"
                  />
                </div>

                <button
                  disabled={aiBusy}
                  type="submit"
                  className="pomp-glass-btn pomp-glass-btn-purple w-full py-2.5 rounded-xl text-sm font-bold"
                >
                  {aiBusy ? 'در حال پردازش واقعی...' : 'ارسال به هوش مصنوعی'}
                </button>
              </form>

              <div className="lg:col-span-2 pomp-glass-card rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-white">خروجی هوش مصنوعی</h3>
                  <div className="flex items-center gap-2">
                    {aiResult && (
                      <button
                        onClick={() => void navigator.clipboard.writeText(aiResult)}
                        className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-xs font-semibold"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>کپی</span>
                      </button>
                    )}
                    {aiResult && aiTargetBotId && aiMode === 'bot_architect' && (
                      <button
                        onClick={() => void handleApplyAiBlueprint()}
                        className="pomp-glass-btn pomp-glass-btn-success px-3 py-1.5 rounded-xl text-xs font-semibold"
                      >
                        اعمال خودکار روی ربات
                      </button>
                    )}
                  </div>
                </div>

                {aiError && (
                  <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-200">
                    {aiError}
                  </div>
                )}

                {aiResult ? (
                  <pre className="whitespace-pre-wrap text-sm text-slate-200 bg-black/40 border border-white/10 rounded-xl p-4 leading-relaxed overflow-x-auto">
                    {aiResult}
                  </pre>
                ) : (
                  <div className="py-12 text-center text-sm text-slate-500">
                    درخواست خود را در فرم سمت راست بنویسید تا پاسخ واقعی دریافت کنید.
                  </div>
                )}

                {aiHistory.length > 0 && (
                  <div className="pt-4 border-t border-white/10 space-y-2">
                    <h4 className="text-xs font-medium text-slate-400">تاریخچه اخیر</h4>
                    {aiHistory.slice(0, 4).map((h) => (
                      <button
                        key={h.id}
                        onClick={() => setAiResult(h.response)}
                        className="pomp-glass-card w-full text-right p-3 rounded-xl text-xs text-slate-300 truncate cursor-pointer"
                      >
                        {h.prompt}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PAGE: REPORTS */}
          {page === 'reports' && (
            <div className="space-y-6">
              <div className="pomp-glass-card rounded-2xl p-6">
                <h2 className="text-base font-semibold text-white mb-4">گزارش فروش و سفارش‌ها (۷ روز اخیر)</h2>
                <AnalyticsAreaChart
                  data={(dashStats?.series_7d || []).map((s) => ({
                    label: s.date,
                    primary: s.revenue,
                    secondary: s.orders,
                  }))}
                  primaryLabel="درآمد روزانه (تومان)"
                  secondaryLabel="تعداد سفارش"
                  valueUnit="تومان"
                />
              </div>
              <div className="pomp-glass-card rounded-2xl p-6">
                <h3 className="text-base font-semibold text-white mb-4">رویدادهای ربات‌های شما ({myEvents.length})</h3>
                {myEvents.length === 0 ? (
                  <p className="text-sm text-slate-400">هنوز رویدادی ثبت نشده است.</p>
                ) : (
                  <div className="divide-y divide-white/5">
                    {myEvents.map((ev) => (
                      <div key={ev.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                        <div>
                          <div className="text-white font-medium">{ev.title}</div>
                          <div className="text-xs text-slate-400">{ev.message}</div>
                        </div>
                        <div className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                          {new Date(ev.created_at).toLocaleString('fa-IR')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PAGE: SETTINGS */}
          {page === 'settings' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setProfileMsg(null);
                const res = await apiRequest<{ user: UserProfile }>('/api/auth/me', {
                  method: 'PATCH',
                  body: JSON.stringify(profileForm),
                });
                setUser(res.user);
                setProfileForm((p) => ({ ...p, new_password: '' }));
                setProfileMsg('تنظیمات حساب با موفقیت ذخیره شد.');
              }}
              className="max-w-2xl pomp-glass-card rounded-2xl p-6 space-y-4"
            >
              <h2 className="text-lg font-bold text-white">تنظیمات حساب کاربری</h2>
              {profileMsg && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
                  {profileMsg}
                </div>
              )}
              <div>
                <label className="block text-xs text-slate-400 mb-1">نام کامل</label>
                <input
                  value={profileForm.full_name}
                  onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">شناسه عددی تلگرام</label>
                  {user?.role === 'super_admin' ? (
                    <div className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-amber-500/30 text-sm font-mono text-amber-300 flex items-center justify-between">
                      <span>🔒 محرمانه (مالک کل سیستم)</span>
                      <span className="text-[10px] text-slate-400">حفاظت امنیتی</span>
                    </div>
                  ) : (
                    <input
                      dir="ltr"
                      value={profileForm.telegram_id}
                      onChange={(e) => setProfileForm({ ...profileForm, telegram_id: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm font-mono text-white"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">ایمیل</label>
                  <input
                    dir="ltr"
                    value={profileForm.email}
                    onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm font-mono text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">تغییر رمز عبور (اختیاری)</label>
                <input
                  type="password"
                  dir="ltr"
                  value={profileForm.new_password}
                  onChange={(e) => setProfileForm({ ...profileForm, new_password: e.target.value })}
                  placeholder="در صورت عدم تغییر خالی بگذارید"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm text-white"
                />
              </div>
              <button type="submit" className="pomp-glass-btn pomp-glass-btn-success px-5 py-2.5 rounded-xl text-sm font-bold">
                ذخیره تغییرات
              </button>
            </form>
          )}

          {/* PAGE: SUPPORT & DOCS */}
          {page === 'support' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('/api/support', {
                    method: 'POST',
                    body: JSON.stringify(supportForm),
                  });
                  setSupportForm({ subject: '', message: '' });
                  setSupportMsg('پیام شما با موفقیت برای مالک و مدیر اصلی پلتفرم ارسال شد.');
                }}
                className="pomp-glass-card rounded-2xl p-6 space-y-4"
              >
                <h2 className="text-lg font-bold text-white">ارسال تیکت پشتیبانی به مدیر اصلی</h2>
                {supportMsg && (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
                    {supportMsg}
                  </div>
                )}
                <input
                  required
                  value={supportForm.subject}
                  onChange={(e) => setSupportForm({ ...supportForm, subject: e.target.value })}
                  placeholder="موضوع درخواست"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm text-white"
                />
                <textarea
                  required
                  rows={4}
                  value={supportForm.message}
                  onChange={(e) => setSupportForm({ ...supportForm, message: e.target.value })}
                  placeholder="توضیحات خود را بنویسید..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/55 border border-violet-500/25 text-sm text-white"
                />
                <button type="submit" className="pomp-glass-btn pomp-glass-btn-purple px-5 py-2.5 rounded-xl text-sm font-bold">
                  ارسال پیام پشتیبانی
                </button>
              </form>

              <div className="pomp-glass-card rounded-2xl p-6 space-y-4">
                <h2 className="text-lg font-bold text-white">راهنمای اتصال پنل‌های VPN</h2>
                <ul className="text-sm text-slate-300 space-y-3 leading-relaxed">
                  <li><strong className="text-white">Marzban / PasarGuard:</strong> آدرس دامنه پنل (مثلاً <code className="text-sky-400" dir="ltr">https://sub.domain.com:8000</code>) و نام کاربری و رمز ادمین را وارد کنید.</li>
                  <li><strong className="text-white">3x-ui:</strong> آدرس کامل پنل همراه با پورت و مسیر ساب‌پث (در صورت وجود) و شماره Inbound را وارد کنید.</li>
                  <li><strong className="text-white">Remnawave:</strong> آدرس پنل و Bearer API Token را ثبت کنید و دکمه «تست اتصال واقعی» را بزنید.</li>
                </ul>
              </div>
            </div>
          )}

          {/* PAGE: SUPER ADMIN CONSOLE */}
          {page === 'admin' && isSuperAdmin && <AdminConsole />}
        </main>
      </div>
    </div>
  );
}
