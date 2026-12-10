import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Layers,
  Play,
  PlusCircle,
  Power,
  RefreshCw,
  Server,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Wallet,
  Wifi,
} from 'lucide-react';
import { apiRequest, getApiBaseUrl, isGitHubPagesHost, setApiBaseUrl, setAuthToken } from '../api';
import { BOT_MODE_PRESETS, type BotModeId, type BotRecord, type UserProfile } from '../types';
import { BlueprintCatalogPicker, type CatalogBlueprintItem } from './BlueprintCatalogPicker';
import { BotConnectionBadge } from './BotConnectionHealthCard';

interface TelegramWebAppInstance {
  initData?: string;
  initDataUnsafe?: {
    user?: {
      id: number;
      first_name?: string;
      username?: string;
    };
  };
  ready?: () => void;
  expand?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
}

function getTgWebApp(): TelegramWebAppInstance | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { Telegram?: { WebApp?: TelegramWebAppInstance } };
  return w.Telegram?.WebApp || null;
}

interface MasterMiniAppResponse {
  master_bot_username: string;
  master_bot_running: boolean;
  proxy_bot_username?: string;
  registration_enabled: boolean;
  public_bot_creation_enabled?: boolean;
  authenticated: boolean;
  user: UserProfile | null;
  bots: BotRecord[];
  platform_stats?: {
    total_bots: number;
    active_bots: number;
    total_users: number;
    total_orders: number;
  };
}

interface ChildMiniAppProduct {
  id: string;
  name_product: string;
  category: string;
  price_toman: number;
  volume_gb: number;
  duration_days: number;
  is_test_account: number;
}

interface ChildMiniAppOrder {
  id: string;
  vpn_username: string;
  subscription_url: string;
  volume_gb: number;
  duration_days: number;
  price_toman?: number;
  status: string;
  expires_at: string;
  panel_name?: string | null;
}

interface ChildMiniAppResponse {
  bot: {
    id: string;
    bot_username: string;
    bot_name: string;
    shop_name: string;
    description: string;
    language: string;
    status: string;
    website_url: string;
    forced_channel?: string;
    support_username: string;
    extra_gb_price_toman: number;
    tutorial_text: string;
    rules_text?: string;
    card_number: string;
    card_owner: string;
    has_zarinpal: boolean;
    has_nowpayments: boolean;
    bot_mode: string;
    vpn_enabled: boolean;
    test_account_enabled: boolean;
    games_enabled: boolean;
    anon_chat_enabled: boolean;
    proxy_enabled: boolean;
    qr_enabled?: boolean;
    allow_builder_promo?: boolean;
    proxies: Array<{ id: string; label: string; url: string }>;
  };
  stats?: {
    customers_count: number;
    orders_count: number;
    panels_count: number;
    is_live_polling: boolean;
  };
  is_admin?: boolean;
  proxy_bot_username?: string;
  public_bot_creation_enabled?: boolean;
  products: ChildMiniAppProduct[];
  customer: {
    verified: boolean;
    telegram_id?: string;
    first_name: string;
    balance_toman: number;
    points: number;
    is_agent: number;
    agent_discount_pct: number;
    orders: ChildMiniAppOrder[];
  } | null;
}

interface MiniPanelRecord {
  id: string;
  name_panel: string;
  panel_type: 'marzban' | 'xui' | 'pasarguard' | 'remnawave' | 'marzneshin' | 'hiddify';
  url_panel: string;
  username_panel: string;
  auth_mode: string;
  inbound_id: string;
  status: string;
  last_check_status?: string | null;
  last_check_message?: string | null;
}

interface TelegramMiniAppProps {
  initialMode: string;
  onExitToSite: (botId?: string) => void;
}

export function TelegramMiniApp({ initialMode, onExitToSite }: TelegramMiniAppProps) {
  const [mode, setMode] = useState<string>(initialMode);
  const [initData, setInitData] = useState<string>(() => getTgWebApp()?.initData || '');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [apiBaseInput, setApiBaseInput] = useState<string>(() => getApiBaseUrl());

  // Master Mini App state
  const [masterData, setMasterData] = useState<MasterMiniAppResponse | null>(null);
  const [masterTab, setMasterTab] = useState<'build' | 'bots'>('build');
  const [authLogin, setAuthLogin] = useState({ identifier: '', password: '' });
  const [tokenInput, setTokenInput] = useState('');
  const [showTokenInput, setShowTokenInput] = useState(false);
  const [validatedBot, setValidatedBot] = useState<{
    telegram_bot_id: string;
    bot_username: string;
    bot_name: string;
  } | null>(null);
  const [createForm, setCreateForm] = useState({
    bot_mode: 'vpn_shop' as BotModeId,
    blueprint_id: '',
    blueprint_title: '',
    site_button_only: false,
    shop_name: '',
    website_url: 'https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother/',
    forced_channel: '',
    admin_telegram_id: '',
    welcome_message: '',
  });
  const [busy, setBusy] = useState(false);

  // Child Mini App state
  const [childData, setChildData] = useState<ChildMiniAppResponse | null>(null);
  const [childTab, setChildTab] = useState<'hub' | 'shop' | 'orders' | 'proxies' | 'guide' | 'panels'>('shop');
  const [buyingProductId, setBuyingProductId] = useState<string | null>(null);
  const [justBoughtUrl, setJustBoughtUrl] = useState<string | null>(null);
  const [usageMap, setUsageMap] = useState<
    Record<string, { ok: boolean; used_gb: number; limit_gb: number; status: string; message?: string }>
  >({});
  const [busyOrderActionId, setBusyOrderActionId] = useState<string | null>(null);
  const [chargeAmount, setChargeAmount] = useState<number>(100000);
  const [chargingGw, setChargingGw] = useState<'zarinpal' | 'nowpayments' | null>(null);
  const [miniPanels, setMiniPanels] = useState<MiniPanelRecord[]>([]);
  const [panelBusy, setPanelBusy] = useState(false);
  const [testingPanelId, setTestingPanelId] = useState<string | null>(null);
  const [panelForm, setPanelForm] = useState({
    name_panel: '',
    panel_type: 'marzban' as MiniPanelRecord['panel_type'],
    url_panel: '',
    username_panel: '',
    secret: '',
    inbound_id: '',
  });
  const [miniProductForm, setMiniProductForm] = useState({
    name_product: '',
    category: 'عمومی',
    price_toman: 99000,
    volume_gb: 50,
    duration_days: 30,
    is_test_account: false,
  });
  const [miniSettingsForm, setMiniSettingsForm] = useState({
    website_url: 'https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother/',
    forced_channel: '',
    support_username: '',
    card_number: '',
    card_owner: '',
  });

  useEffect(() => {
    const syncTg = () => {
      const tg = getTgWebApp();
      if (!tg) return;
      try {
        tg.ready?.();
        tg.expand?.();
        tg.setHeaderColor?.('#07080f');
        tg.setBackgroundColor?.('#07080f');
      } catch {
        // ignore WebApp styling fallback
      }
      if (tg.initData) {
        setInitData((prev) => prev || tg.initData || '');
      }
    };
    syncTg();
    const timer = window.setTimeout(syncTg, 250);
    return () => window.clearTimeout(timer);
  }, []);

  const miniFetch = useCallback(
    async <T,>(url: string, options: RequestInit = {}): Promise<T> => {
      const headers = new Headers(options.headers || {});
      const rawInit = initData || getTgWebApp()?.initData || '';
      if (rawInit) {
        headers.set('X-Telegram-Init-Data', rawInit);
      }
      return apiRequest<T>(url, { ...options, headers });
    },
    [initData]
  );

  const loadCurrentMode = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      if (mode === 'master') {
        const res = await miniFetch<MasterMiniAppResponse>('/api/public/miniapp/master');
        setMasterData(res);
      } else {
        const params = new URLSearchParams(window.location.search);
        const tgQuery = params.get('tg') || String(getTgWebApp()?.initDataUnsafe?.user?.id || '');
        const tabQuery = params.get('tab');
        const qs = tgQuery ? `?tg=${encodeURIComponent(tgQuery)}` : '';
        const res = await miniFetch<ChildMiniAppResponse>(`/api/public/miniapp/${encodeURIComponent(mode)}${qs}`);
        setChildData(res);
        setMiniSettingsForm({
          website_url:
            res.bot.website_url || 'https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother/',
          forced_channel: res.bot.forced_channel || '',
          support_username: res.bot.support_username || '',
          card_number: res.bot.card_number || '',
          card_owner: res.bot.card_owner || '',
        });
        if (res.is_admin && tabQuery === 'panels') {
          setChildTab('panels');
        } else if (tabQuery === 'hub') {
          setChildTab('hub');
        } else if (!res.bot.vpn_enabled && res.bot.proxy_enabled) {
          setChildTab('proxies');
        } else if (!res.bot.vpn_enabled && !res.bot.proxy_enabled) {
          setChildTab('hub');
        } else {
          setChildTab('shop');
        }
        if (res.is_admin) {
          try {
            const pRes = await miniFetch<{ panels: MiniPanelRecord[] }>(
              `/api/public/miniapp/${encodeURIComponent(mode)}/panels`
            );
            setMiniPanels(pRes.panels);
          } catch {
            // ignore optional pre-fetch failure
          }
        }
      }
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در دریافت اطلاعات مینی‌اپ' });
    } finally {
      setLoading(false);
    }
  }, [miniFetch, mode]);

  useEffect(() => {
    void loadCurrentMode();
  }, [loadCurrentMode]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleWebLoginInMiniApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(authLogin),
      });
      setAuthToken(res.token);
      await loadCurrentMode();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ورود' });
    } finally {
      setBusy(false);
    }
  };

  const handleValidateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await miniFetch<{
        bot: { telegram_bot_id: string; bot_username: string; bot_name: string };
      }>('/api/public/miniapp/master/validate-token', {
        method: 'POST',
        body: JSON.stringify({ token: tokenInput }),
      });
      setValidatedBot(res.bot);
      setCreateForm((prev) => ({ ...prev, shop_name: prev.shop_name || res.bot.bot_name }));
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'توکن معتبر نیست' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBotInMiniApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await miniFetch<{ bot: BotRecord; session_token?: string }>(
        '/api/public/miniapp/master/create-bot',
        {
          method: 'POST',
          body: JSON.stringify({
            token: tokenInput,
            shop_name: createForm.shop_name,
            bot_mode: createForm.blueprint_id ? 'blueprint_specialist' : createForm.bot_mode,
            blueprint_id: createForm.blueprint_id || undefined,
            site_button_only: createForm.site_button_only || createForm.bot_mode === 'site_button_only',
            website_url: createForm.website_url,
            forced_channel: createForm.forced_channel,
            admin_telegram_id: createForm.admin_telegram_id,
            welcome_message: createForm.welcome_message,
            language: 'fa',
          }),
        }
      );
      if (res.session_token) {
        setAuthToken(res.session_token);
      }
      setTokenInput('');
      setShowTokenInput(false);
      setValidatedBot(null);
      setCreateForm({
        bot_mode: 'vpn_shop',
        blueprint_id: '',
        blueprint_title: '',
        site_button_only: false,
        shop_name: '',
        website_url: 'https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother/',
        forced_channel: '',
        admin_telegram_id: '',
        welcome_message: '',
      });
      setNotice({
        type: 'ok',
        text: `ربات @${res.bot.bot_username} به‌صورت رایگان با قالب اختصاصی ساخته و فعال شد!`,
      });
      setMasterTab('bots');
      await loadCurrentMode();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ساخت ربات' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBotInMiniApp = async (botId: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await miniFetch<{ permanent_active_mode?: boolean }>(
        `/api/public/miniapp/master/bots/${encodeURIComponent(botId)}/toggle`,
        { method: 'POST' }
      );
      setNotice({
        type: 'ok',
        text: res.permanent_active_mode
          ? 'ربات ۲۴/۷ قفل است و اتصال آن به‌صورت زنده رفرش و تثبیت شد.'
          : 'وضعیت ربات با موفقیت به‌روزرسانی شد.',
      });
      await loadCurrentMode();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در تغییر وضعیت ربات' });
    } finally {
      setBusy(false);
    }
  };

  const handleBuyProductInChildMiniApp = async (product: ChildMiniAppProduct) => {
    if (!childData) return;
    setBuyingProductId(product.id);
    setNotice(null);
    setJustBoughtUrl(null);
    try {
      const rawInit = initData || getTgWebApp()?.initData || '';
      const res = await miniFetch<{
        ok: boolean;
        order: { vpn_username: string; subscription_url: string; volume_gb: number; duration_days: number };
      }>(`/api/public/miniapp/${encodeURIComponent(childData.bot.id)}/buy`, {
        method: 'POST',
        body: JSON.stringify({ product_id: product.id, initData: rawInit }),
      });
      setJustBoughtUrl(res.order.subscription_url);
      setNotice({
        type: 'ok',
        text: `سرویس ${res.order.vpn_username} (${res.order.volume_gb}GB / ${res.order.duration_days} روز) با موفقیت صادر شد!`,
      });
      setChildTab('orders');
      await loadCurrentMode();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در خرید سرویس' });
    } finally {
      setBuyingProductId(null);
    }
  };

  const handleCheckMiniOrderUsage = async (orderId: string) => {
    if (!childData) return;
    setBusyOrderActionId(orderId);
    setNotice(null);
    try {
      const rawInit = initData || getTgWebApp()?.initData || '';
      const res = await miniFetch<{
        usage: { ok: boolean; used_gb: number; limit_gb: number; status: string; message?: string };
      }>(`/api/public/miniapp/${encodeURIComponent(childData.bot.id)}/orders/${encodeURIComponent(orderId)}/usage`, {
        method: 'POST',
        body: JSON.stringify({ initData: rawInit }),
      });
      setUsageMap((prev) => ({ ...prev, [orderId]: res.usage }));
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در استعلام مصرف زنده' });
    } finally {
      setBusyOrderActionId(null);
    }
  };

  const handleRenewMiniOrder = async (orderId: string) => {
    if (!childData) return;
    setBusyOrderActionId(orderId);
    setNotice(null);
    try {
      const rawInit = initData || getTgWebApp()?.initData || '';
      const res = await miniFetch<{ ok: boolean; message?: string }>(
        `/api/public/miniapp/${encodeURIComponent(childData.bot.id)}/orders/${encodeURIComponent(orderId)}/renew`,
        {
          method: 'POST',
          body: JSON.stringify({ initData: rawInit }),
        }
      );
      setNotice({ type: 'ok', text: res.message || 'اشتراک با موفقیت تمدید شد.' });
      await loadCurrentMode();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در تمدید اشتراک' });
    } finally {
      setBusyOrderActionId(null);
    }
  };

  const handleMiniOnlineCharge = async (gateway: 'zarinpal' | 'nowpayments') => {
    if (!childData) return;
    setChargingGw(gateway);
    setNotice(null);
    try {
      const rawInit = initData || getTgWebApp()?.initData || '';
      const res = await miniFetch<{ payment_url: string }>(
        `/api/public/miniapp/${encodeURIComponent(childData.bot.id)}/charge`,
        {
          method: 'POST',
          body: JSON.stringify({ amount_toman: chargeAmount, gateway, initData: rawInit }),
        }
      );
      openExternalUrl(res.payment_url);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ساخت لینک پرداخت' });
    } finally {
      setChargingGw(null);
    }
  };

  const loadMiniPanels = async (botId: string) => {
    try {
      const res = await miniFetch<{ panels: MiniPanelRecord[] }>(`/api/public/miniapp/${encodeURIComponent(botId)}/panels`);
      setMiniPanels(res.panels);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در دریافت لیست پنل‌ها' });
    }
  };

  const handleAddMiniPanel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!childData) return;
    setPanelBusy(true);
    setNotice(null);
    try {
      const res = await miniFetch<{ panel: MiniPanelRecord; test_result?: { ok: boolean; message: string } }>(
        `/api/public/miniapp/${encodeURIComponent(childData.bot.id)}/panels`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...panelForm,
            auth_mode: panelForm.panel_type === 'hiddify' ? 'api_key' : 'password',
          }),
        }
      );
      setPanelForm({
        name_panel: '',
        panel_type: panelForm.panel_type,
        url_panel: '',
        username_panel: '',
        secret: '',
        inbound_id: '',
      });
      setNotice({
        type: res.test_result?.ok === false ? 'err' : 'ok',
        text: res.test_result?.ok
          ? `پنل «${res.panel.name_panel}» با موفقیت ثبت و متصل شد!`
          : `پنل ثبت شد اما تست اتصال: ${res.test_result?.message || 'نیاز به بررسی اطلاعات'}`,
      });
      await loadMiniPanels(childData.bot.id);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در افزودن پنل' });
    } finally {
      setPanelBusy(false);
    }
  };

  const handleTestMiniPanel = async (panelId: string) => {
    if (!childData) return;
    setTestingPanelId(panelId);
    setNotice(null);
    try {
      const res = await miniFetch<{ result: { ok: boolean; message: string } }>(
        `/api/public/miniapp/${encodeURIComponent(childData.bot.id)}/panels/${encodeURIComponent(panelId)}/test`,
        { method: 'POST' }
      );
      setNotice({
        type: res.result.ok ? 'ok' : 'err',
        text: res.result.message,
      });
      await loadMiniPanels(childData.bot.id);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در تست پنل' });
    } finally {
      setTestingPanelId(null);
    }
  };

  const handleDeleteMiniPanel = async (panelId: string) => {
    if (!childData) return;
    setTestingPanelId(panelId);
    setNotice(null);
    try {
      await miniFetch(`/api/public/miniapp/${encodeURIComponent(childData.bot.id)}/panels/${encodeURIComponent(panelId)}`, {
        method: 'DELETE',
      });
      setNotice({ type: 'ok', text: 'پنل با موفقیت حذف شد.' });
      await loadMiniPanels(childData.bot.id);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در حذف پنل' });
    } finally {
      setTestingPanelId(null);
    }
  };

  const handleAddMiniProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!childData) return;
    setPanelBusy(true);
    setNotice(null);
    try {
      await miniFetch(`/api/public/miniapp/${encodeURIComponent(childData.bot.id)}/products`, {
        method: 'POST',
        body: JSON.stringify(miniProductForm),
      });
      setMiniProductForm({
        name_product: '',
        category: 'عمومی',
        price_toman: 99000,
        volume_gb: 50,
        duration_days: 30,
        is_test_account: false,
      });
      setNotice({ type: 'ok', text: 'پلن جدید در مینی‌اپ و ربات ثبت شد!' });
      await loadCurrentMode();
      setChildTab('panels');
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در افزودن پلن' });
    } finally {
      setPanelBusy(false);
    }
  };

  const handleDeleteMiniProduct = async (productId: string) => {
    if (!childData) return;
    setPanelBusy(true);
    setNotice(null);
    try {
      await miniFetch(`/api/public/miniapp/${encodeURIComponent(childData.bot.id)}/products/${encodeURIComponent(productId)}`, {
        method: 'DELETE',
      });
      setNotice({ type: 'ok', text: 'پلن حذف شد.' });
      await loadCurrentMode();
      setChildTab('panels');
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در حذف پلن' });
    } finally {
      setPanelBusy(false);
    }
  };

  const handleSaveMiniSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!childData) return;
    setPanelBusy(true);
    setNotice(null);
    try {
      await miniFetch(`/api/public/miniapp/${encodeURIComponent(childData.bot.id)}/settings`, {
        method: 'PATCH',
        body: JSON.stringify(miniSettingsForm),
      });
      setNotice({ type: 'ok', text: 'تنظیمات ربات و آدرس سایت ذخیره شد.' });
      await loadCurrentMode();
      setChildTab('panels');
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات' });
    } finally {
      setPanelBusy(false);
    }
  };

  const handleSyncMiniMenu = async () => {
    if (!childData) return;
    setPanelBusy(true);
    setNotice(null);
    try {
      const res = await miniFetch<{ ok: boolean; error?: string }>(
        `/api/public/miniapp/${encodeURIComponent(childData.bot.id)}/miniapp-sync`,
        { method: 'POST' }
      );
      setNotice({
        type: res.ok ? 'ok' : 'err',
        text: res.ok
          ? 'دکمه منوی مینی‌اپ در تلگرام روی آدرس گیت‌هاب همگام‌سازی شد!'
          : res.error || 'خطا در همگام‌سازی دکمه تلگرام',
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در همگام‌سازی دکمه تلگرام' });
    } finally {
      setPanelBusy(false);
    }
  };

  const openExternalUrl = (url: string) => {
    const tg = getTgWebApp();
    if (url.startsWith('https://t.me/') && tg?.openTelegramLink) {
      tg.openTelegramLink(url);
      return;
    }
    if (tg?.openLink) {
      tg.openLink(url);
      return;
    }
    window.location.href = url;
  };

  return (
    <div className="min-h-screen bg-[#05060d] bg-[radial-gradient(ellipse_90%_55%_at_50%_-10%,rgba(168,85,247,0.28),transparent_65%),radial-gradient(circle_at_15%_40%,rgba(6,182,212,0.16),transparent_45%),radial-gradient(circle_at_85%_80%,rgba(236,72,153,0.16),transparent_45%)] text-slate-100 pb-20">
      {/* Apple iOS Liquid Glass Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-white/20 bg-gradient-to-l from-fuchsia-950/55 via-slate-950/75 to-cyan-950/55 backdrop-blur-2xl shadow-[0_8px_32px_-8px_rgba(0,0,0,0.65),inset_0_-1px_0_rgba(255,255,255,0.15)]">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-fuchsia-500/45 via-violet-500/40 to-cyan-500/45 border border-white/30 shadow-[0_6px_18px_-4px_rgba(168,85,247,0.55),inset_0_1.5px_0_rgba(255,255,255,0.45)] flex items-center justify-center shrink-0">
              <Sparkles className="w-4.5 h-4.5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                {mode === 'master' ? 'مینی‌اپ ربات‌ساز رایگان' : childData?.bot.shop_name || 'فروشگاه تلگرامی'}
              </div>
              <div className="text-[11px] font-mono text-sky-300/90 truncate" dir="ltr">
                {mode === 'master'
                  ? masterData?.master_bot_username
                    ? `@${masterData.master_bot_username}`
                    : 'MOHAMMAD POMPNET'
                  : childData?.bot.bot_username
                  ? `@${childData.bot.bot_username}`
                  : '...'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onExitToSite(mode === 'master' ? undefined : mode)}
            className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>پنل وب</span>
          </button>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-4 space-y-4">
        {notice && (
          <div
            className={`p-3.5 rounded-2xl border backdrop-blur-md text-xs leading-relaxed ${
              notice.type === 'ok'
                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        {loading && (
          <div className="py-16 text-center text-sm text-slate-400">در حال بارگذاری مینی‌اپ...</div>
        )}

        {!loading && !masterData && !childData && (
          <div className="pomp-glass-card pomp-glass-card-cyan rounded-3xl p-5 space-y-3">
            <div className="text-sm font-bold text-white">اتصال زنده مینی‌اپ به سرور بک‌اند</div>
            <p className="text-xs text-slate-300 leading-relaxed">
              اگر مینی‌اپ از گیت‌هاب باز شده است، برای دریافت اطلاعات زنده ربات‌ها آدرس سرور بک‌اند فعال خود را بررسی یا دوباره تلاش کنید:
            </p>
            {isGitHubPagesHost() && (
              <div className="flex gap-2">
                <input
                  dir="ltr"
                  value={apiBaseInput}
                  onChange={(e) => setApiBaseInput(e.target.value)}
                  placeholder="https://ais-pre-tzldgcnrqvs3p3cqhiazcb-1017788827084.europe-west2.run.app"
                  className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-cyan-500/30 text-xs font-mono text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    setApiBaseUrl(apiBaseInput);
                    void loadCurrentMode();
                  }}
                  className="pomp-glass-btn pomp-glass-btn-cyan px-3.5 py-2 rounded-xl text-xs font-semibold"
                >
                  اتصال
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => void loadCurrentMode()}
              className="pomp-glass-btn pomp-glass-btn-success w-full py-2.5 rounded-xl text-xs font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تلاش مجدد برای بارگذاری مینی‌اپ</span>
            </button>
          </div>
        )}

        {/* ========================= MASTER MINI APP ========================= */}
        {!loading && mode === 'master' && masterData && (
          <div className="space-y-4">
            {/* Hero Status Card + Direct Proxy Bot Shortcut */}
            <div className="pomp-glass-card rounded-3xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-white">ربات‌ساز سریع بدون نیاز به لاگین یا جیمیل</div>
                  <div className="text-xs text-slate-300">
                    قالب دلخواه را با دکمه‌های شیشه‌ای رنگی انتخاب کنید، توکن @BotFather را بفرستید و فوری ربات بسازید.
                  </div>
                </div>
                <BotConnectionBadge
                  health={{
                    state: masterData.master_bot_running ? 'online' : 'disconnected',
                    is_polling: masterData.master_bot_running,
                    latency_ms: null,
                    reconnect_attempts: 0,
                    last_attempt_at: null,
                    last_poll_ok_at: null,
                    last_error: null,
                    updates_received: 0,
                  }}
                  isLivePolling={masterData.master_bot_running}
                  compact
                />
              </div>

              <button
                type="button"
                onClick={() =>
                  openExternalUrl(`https://t.me/${masterData.proxy_bot_username || 'pompnetmtproxy9bot'}`)
                }
                className="pomp-glass-btn pomp-glass-btn-success w-full py-2.5 px-3 rounded-2xl text-xs font-semibold justify-between"
              >
                <span>⚡ ورود به ربات پروکسی @pompnetmtproxy9bot</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>

              {masterData.platform_stats && (
                <div className="grid grid-cols-4 gap-2 text-center text-[11px] pt-2 border-t border-white/10">
                  <div className="p-2 rounded-xl bg-black/40 border border-white/10">
                    <div className="text-slate-400">ربات‌های فعال</div>
                    <div className="font-mono font-bold text-emerald-300 mt-0.5">{masterData.platform_stats.active_bots}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-black/40 border border-white/10">
                    <div className="text-slate-400">کل ربات‌ها</div>
                    <div className="font-mono font-bold text-sky-300 mt-0.5">{masterData.platform_stats.total_bots}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-black/40 border border-white/10">
                    <div className="text-slate-400">کاربران</div>
                    <div className="font-mono font-bold text-violet-300 mt-0.5">{masterData.platform_stats.total_users}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-black/40 border border-white/10">
                    <div className="text-slate-400">سفارش‌ها</div>
                    <div className="font-mono font-bold text-amber-300 mt-0.5">{masterData.platform_stats.total_orders}</div>
                  </div>
                </div>
              )}

              {masterData.authenticated && masterData.user && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs text-slate-300">
                  <span>
                    کاربر: <strong className="text-white">{masterData.user.full_name}</strong>
                  </span>
                  <span className="font-mono text-sky-300">ربات‌های شما: {masterData.bots.length}</span>
                </div>
              )}
            </div>

            {/* 🌟 Pinned Free Branded Bot Templates inside MiniApp */}
            <div className="pomp-glass-card rounded-3xl p-4 space-y-2.5 border border-violet-500/30 bg-gradient-to-br from-violet-950/30 to-black/60">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-violet-300 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>📌 ربات‌های پین‌شده رایگان (با برند خودتان بسازید)</span>
                </span>
                <a
                  href="https://github.com/uxurx7rh7e7xr73uue73e8/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-slate-300 hover:text-white flex items-center gap-1"
                >
                  <span>گیت‌هاب شما</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMasterTab('build');
                    setCreateForm((p) => ({ ...p, bot_mode: 'telegram_self_bot', blueprint_id: '', blueprint_title: '', site_button_only: false }));
                  }}
                  className={`pomp-glass-btn pomp-glass-btn-purple py-2.5 px-2.5 rounded-xl text-[11px] font-bold justify-center cursor-pointer ${
                    createForm.bot_mode === 'telegram_self_bot' ? 'ring-2 ring-white/75' : ''
                  }`}
                >
                  <span>📱 ساخت ربات سلف رایگان</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMasterTab('build');
                    setCreateForm((p) => ({ ...p, bot_mode: 'railway_panel_maker', blueprint_id: '', blueprint_title: '', site_button_only: false }));
                  }}
                  className={`pomp-glass-btn pomp-glass-btn-success py-2.5 px-2.5 rounded-xl text-[11px] font-bold justify-center cursor-pointer ${
                    createForm.bot_mode === 'railway_panel_maker' ? 'ring-2 ring-white/75' : ''
                  }`}
                >
                  <span>🚀 ساخت پنل‌ساز گیت‌هاب</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMasterTab('build');
                    setCreateForm((p) => ({ ...p, bot_mode: 'ai_superbot', blueprint_id: '', blueprint_title: '', site_button_only: false }));
                  }}
                  className={`pomp-glass-btn pomp-glass-btn-danger py-2.5 px-2.5 rounded-xl text-[11px] font-bold justify-center cursor-pointer ${
                    createForm.bot_mode === 'ai_superbot' ? 'ring-2 ring-white/75' : ''
                  }`}
                >
                  <span>🤖 ساخت هوش مصنوعی رایگان</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMasterTab('build');
                    setCreateForm((p) => ({ ...p, bot_mode: 'vpn_shop', blueprint_id: '', blueprint_title: '', site_button_only: false }));
                  }}
                  className={`pomp-glass-btn pomp-glass-btn-cyan py-2.5 px-2.5 rounded-xl text-[11px] font-bold justify-center cursor-pointer ${
                    createForm.bot_mode === 'vpn_shop' ? 'ring-2 ring-white/75' : ''
                  }`}
                >
                  <span>🛡 ساخت فروشگاه VPN</span>
                </button>
              </div>
            </div>

            {/* Glass Tab Switcher (Always accessible without login/Gmail) */}
            <div className="pomp-glass-card grid grid-cols-2 gap-2 p-1.5 rounded-2xl">
              <button
                type="button"
                onClick={() => setMasterTab('build')}
                className={`pomp-glass-btn pomp-glass-btn-purple py-2.5 rounded-xl text-xs font-semibold ${
                  masterTab === 'build' ? 'ring-2 ring-purple-300/70' : 'opacity-80 hover:opacity-100'
                }`}
              >
                <PlusCircle className="w-4 h-4" />
                <span>ساخت ربات جدید</span>
              </button>
              <button
                type="button"
                onClick={() => setMasterTab('bots')}
                className={`pomp-glass-btn pomp-glass-btn-success py-2.5 rounded-xl text-xs font-semibold ${
                  masterTab === 'bots' ? 'ring-2 ring-emerald-300/70' : 'opacity-80 hover:opacity-100'
                }`}
              >
                <Bot className="w-4 h-4" />
                <span>ربات‌های من ({masterData.bots.length})</span>
              </button>
            </div>

            {masterTab === 'build' && (
              <div className="pomp-glass-card rounded-3xl p-4 space-y-4">
                {masterData.public_bot_creation_enabled === false && masterData.user?.role !== 'super_admin' ? (
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/35 text-xs text-amber-200 leading-relaxed">
                    🔒 ساخت ربات جدید با توکن موقتاً توسط مدیر کل سیستم محدود شده است. لطفاً بعداً مجدداً بررسی کنید یا با پشتیبانی در تماس باشید.
                  </div>
                ) : (
                  <>
                    <div className="space-y-3">
                      <div className="text-xs font-semibold text-slate-200">
                        ۱. انتخاب سریع از ۷۴ ربات تخصصی اصلی + کاتالوگ ۱,۰۰۰ ربات دنیا:
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[340px] overflow-y-auto pr-1">
                        {BOT_MODE_PRESETS.map((tpl, idx) => {
                          const active = createForm.bot_mode === tpl.id && !createForm.blueprint_id;
                          const colorVariants = [
                            { card: 'pomp-glass-card-purple', btn: 'pomp-glass-btn-purple' },
                            { card: 'pomp-glass-card-cyan', btn: 'pomp-glass-btn-cyan' },
                            { card: 'pomp-glass-card-emerald', btn: 'pomp-glass-btn-success' },
                            { card: 'pomp-glass-card-gold', btn: 'pomp-glass-btn-gold' },
                            { card: 'pomp-glass-card-orange', btn: 'pomp-glass-btn-orange' },
                            { card: 'pomp-glass-card-violet', btn: 'pomp-glass-btn-violet' },
                            { card: 'pomp-glass-card-danger', btn: 'pomp-glass-btn-danger' },
                          ];
                          const tone = colorVariants[idx % colorVariants.length];
                          return (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() =>
                                setCreateForm((p) => ({
                                  ...p,
                                  bot_mode: tpl.id,
                                  blueprint_id: '',
                                  blueprint_title: '',
                                  site_button_only: tpl.id === 'site_button_only' ? true : p.site_button_only,
                                }))
                              }
                              className={`pomp-glass-btn ${tone.btn} flex-col items-start justify-start text-right p-3 rounded-2xl w-full ${
                                active ? 'ring-2 ring-white/70 scale-[1.01]' : 'opacity-90 hover:opacity-100'
                              }`}
                            >
                              <div className="text-xs font-bold flex items-center justify-between w-full gap-1">
                                <span>{tpl.title}</span>
                                <span className="text-[10px] font-mono opacity-75">#{idx + 1}</span>
                              </div>
                              <div className="text-[11px] opacity-85 mt-0.5 font-normal text-right leading-relaxed">{tpl.desc}</div>
                            </button>
                          );
                        })}
                      </div>

                      <BlueprintCatalogPicker
                        compact
                        selectedBlueprintId={createForm.blueprint_id}
                        selectedBlueprintTitle={createForm.blueprint_title}
                        onSelectBlueprint={(item: CatalogBlueprintItem) =>
                          setCreateForm((p) => ({
                            ...p,
                            bot_mode: 'blueprint_specialist',
                            blueprint_id: item.id,
                            blueprint_title: item.title,
                            shop_name: p.shop_name || item.title,
                          }))
                        }
                        onClearBlueprint={() =>
                          setCreateForm((p) => ({
                            ...p,
                            blueprint_id: '',
                            blueprint_title: '',
                          }))
                        }
                      />

                      <label className="flex items-center gap-2 text-xs text-sky-200 cursor-pointer p-3 rounded-2xl bg-sky-500/10 border border-sky-400/30">
                        <input
                          type="checkbox"
                          checked={createForm.site_button_only || createForm.bot_mode === 'site_button_only'}
                          onChange={(e) => setCreateForm((p) => ({ ...p, site_button_only: e.target.checked }))}
                        />
                        <span>فقط دکمه ورود به سایت (باز برای همه کاربران روی کلودفلر / دامنه اختصاصی)</span>
                      </label>
                    </div>

                    <button
                      type="button"
                      onClick={() => openExternalUrl('https://t.me/BotFather')}
                      className="pomp-glass-btn pomp-glass-btn-gold w-full py-2.5 px-3 rounded-2xl text-xs font-semibold justify-between"
                    >
                      <span>🤖 باز کردن @BotFather در تلگرام برای دریافت توکن (/newbot)</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>

                    {!validatedBot ? (
                      <form onSubmit={(e) => void handleValidateToken(e)} className="space-y-3 pt-2 border-t border-white/10">
                        <div className="flex items-center gap-2 text-sm font-bold text-white">
                          <KeyRound className="w-4 h-4 text-sky-400" />
                          <span>۲. یا وارد کردن دستی توکن @BotFather</span>
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          بدون نیاز به ورود یا ایمیل، توکن ربات دریافتی از @BotFather را وارد کنید تا فوری روی سرور متصل شود.
                        </p>
                        <div className="relative">
                          <input
                            required
                            type={showTokenInput ? 'text' : 'password'}
                            autoComplete="off"
                            spellCheck={false}
                            dir="ltr"
                            value={tokenInput}
                            onChange={(e) => setTokenInput(e.target.value)}
                            placeholder="123456789:AAF..."
                            className="w-full px-3.5 py-3 pl-10 rounded-2xl bg-black/50 border border-white/15 text-xs font-mono text-white focus:border-sky-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowTokenInput((v) => !v)}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                          >
                            {showTokenInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        <button
                          disabled={busy}
                          type="submit"
                          className="pomp-glass-btn pomp-glass-btn-purple w-full py-3 rounded-2xl text-sm font-semibold"
                        >
                          {busy ? 'در حال بررسی توکن...' : 'بررسی زنده توکن و ادامه'}
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={(e) => void handleCreateBotInMiniApp(e)} className="space-y-3.5 pt-2 border-t border-white/10">
                        <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="text-xs font-bold text-emerald-200 flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4" />
                              <span>ربات تایید شد: @{validatedBot.bot_username}</span>
                            </div>
                            <div className="text-[11px] text-slate-300">{validatedBot.bot_name}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setValidatedBot(null)}
                            className="pomp-glass-btn pomp-glass-btn-orange px-2.5 py-1 rounded-xl text-[11px]"
                          >
                            تغییر توکن
                          </button>
                        </div>

                        <div className="space-y-2.5">
                          <input
                            required
                            value={createForm.shop_name}
                            onChange={(e) => setCreateForm((p) => ({ ...p, shop_name: e.target.value }))}
                            placeholder="نام فروشگاه / ربات"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-sm text-white"
                          />
                          <input
                            dir="ltr"
                            type="url"
                            value={createForm.website_url}
                            onChange={(e) => setCreateForm((p) => ({ ...p, website_url: e.target.value }))}
                            placeholder="آدرس سایت اختصاصی ربات (اختیاری: https://...)"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                          />
                          <input
                            dir="ltr"
                            value={createForm.forced_channel}
                            onChange={(e) => setCreateForm((p) => ({ ...p, forced_channel: e.target.value }))}
                            placeholder="کانال عضویت اجباری (اختیاری: @channel)"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                          />
                          <input
                            dir="ltr"
                            value={createForm.admin_telegram_id}
                            onChange={(e) => setCreateForm((p) => ({ ...p, admin_telegram_id: e.target.value }))}
                            placeholder="آیدی عددی مدیر (اختیاری)"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                          />
                        </div>

                        <button
                          disabled={busy}
                          type="submit"
                          className="pomp-glass-btn pomp-glass-btn-success w-full py-3 rounded-2xl text-sm font-bold"
                        >
                          {busy ? 'در حال راه‌اندازی...' : '🚀 ساخت رایگان و روشن کردن ربات'}
                        </button>
                      </form>
                    )}
                  </>
                )}
              </div>
            )}

            {masterTab === 'bots' && (
              <div className="space-y-3">
                {masterData.bots.length === 0 ? (
                  <div className="pomp-glass-card rounded-3xl p-8 text-center text-xs text-slate-400">
                    هنوز رباتی در این نشست نساخته‌اید. از تب «ساخت ربات جدید» ربات خود را بسازید.
                  </div>
                ) : (
                  masterData.bots.map((b) => (
                    <div
                      key={b.id}
                      className="pomp-glass-card pomp-glass-card-purple rounded-3xl p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-white">{b.shop_name}</div>
                          <div className="text-xs font-mono text-sky-300" dir="ltr">
                            @{b.bot_username}
                          </div>
                        </div>
                        <BotConnectionBadge
                          health={b.connection_health}
                          fallbackStatus={b.status}
                          isLivePolling={b.is_live_polling}
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                        <div className="p-2 rounded-xl bg-black/40 border border-white/10">
                          <div className="text-slate-400">کاربران</div>
                          <div className="font-mono font-bold text-white mt-0.5">{b.metrics.customers_count}</div>
                        </div>
                        <div className="p-2 rounded-xl bg-black/40 border border-white/10">
                          <div className="text-slate-400">سفارش‌ها</div>
                          <div className="font-mono font-bold text-white mt-0.5">{b.metrics.orders_count}</div>
                        </div>
                        <div className="p-2 rounded-xl bg-black/40 border border-white/10">
                          <div className="text-slate-400">پنل‌ها</div>
                          <div className="font-mono font-bold text-white mt-0.5">{b.metrics.panels_count}</div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleBotInMiniApp(b.id)}
                          className="pomp-glass-btn pomp-glass-btn-success py-2 px-3 rounded-xl text-xs font-semibold"
                        >
                          {b.status === 'active' ? <RefreshCw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          <span>{b.status === 'active' ? 'رفرش ۲۴/۷' : 'روشن'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setMode(b.id)}
                          className="pomp-glass-btn pomp-glass-btn-cyan py-2 px-3 rounded-xl text-xs font-semibold"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          <span>فروشگاه</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openExternalUrl(`https://t.me/${b.bot_username}`)}
                          className="pomp-glass-btn pomp-glass-btn-violet py-2 px-3 rounded-xl text-xs font-semibold"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>تلگرام</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onExitToSite(b.id)}
                          className="pomp-glass-btn pomp-glass-btn-gold py-2 px-3 rounded-xl text-xs font-semibold"
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>پنل وب</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {!masterData.authenticated && (
              <details className="pomp-glass-card rounded-3xl p-4 text-xs">
                <summary className="cursor-pointer font-semibold text-slate-300">
                  ورود / ساخت حساب کاربری جدید
                </summary>
                <div className="pt-4 space-y-3">
                  <form onSubmit={(e) => void handleWebLoginInMiniApp(e)} className="space-y-2.5">
                    <input
                      required
                      dir="ltr"
                      value={authLogin.identifier}
                      onChange={(e) => setAuthLogin({ ...authLogin, identifier: e.target.value })}
                      placeholder="نام کاربری یا آیدی عددی تلگرام"
                      className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    />
                    <input
                      required
                      type="password"
                      dir="ltr"
                      value={authLogin.password}
                      onChange={(e) => setAuthLogin({ ...authLogin, password: e.target.value })}
                      placeholder="رمز عبور"
                      className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    />
                    <button
                      disabled={busy}
                      type="submit"
                      className="pomp-glass-btn pomp-glass-btn-purple w-full py-2 rounded-xl text-xs font-semibold"
                    >
                      ورود به حساب قبلی
                    </button>
                  </form>
                </div>
              </details>
            )}
          </div>
        )}

        {/* ========================= CHILD BOT MINI APP ========================= */}
        {!loading && mode !== 'master' && childData && (
          <div className="space-y-4">
            {/* Customer / Shop Glass Banner */}
            <div className="pomp-glass-card pomp-glass-card-purple rounded-3xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-base font-bold text-white">{childData.bot.shop_name}</h1>
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-fuchsia-500/20 border border-fuchsia-400/35 text-fuchsia-200">
                      {BOT_MODE_PRESETS.find((m) => m.id === childData.bot.bot_mode)?.title || 'ربات هوشمند شیشه‌ای'}
                    </span>
                  </div>
                  {childData.bot.description && (
                    <p className="text-xs text-slate-300 leading-relaxed">{childData.bot.description}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => openExternalUrl(`https://t.me/${childData.bot.bot_username}`)}
                  className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>تلگرام</span>
                </button>
              </div>

              {childData.customer ? (
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-center">
                  <div className="p-2 rounded-2xl bg-black/35 border border-emerald-400/20">
                    <div className="text-[11px] text-slate-400 flex items-center justify-center gap-1">
                      <Wallet className="w-3 h-3 text-emerald-400" />
                      <span>کیف پول</span>
                    </div>
                    <div className="text-xs font-bold font-mono text-emerald-300 mt-0.5">
                      {childData.customer.balance_toman.toLocaleString('fa-IR')} ت
                    </div>
                  </div>
                  <div className="p-2 rounded-2xl bg-black/35 border border-amber-400/20">
                    <div className="text-[11px] text-slate-400">
                      {childData.bot.games_enabled ? 'سکه بازی' : 'تخفیف نمایندگی'}
                    </div>
                    <div className="text-xs font-bold font-mono text-amber-300 mt-0.5">
                      {childData.bot.games_enabled
                        ? childData.customer.points.toLocaleString('fa-IR')
                        : `${childData.customer.agent_discount_pct || 0}%`}
                    </div>
                  </div>
                  <div className="p-2 rounded-2xl bg-black/35 border border-cyan-400/20">
                    <div className="text-[11px] text-slate-400">سرویس‌ها</div>
                    <div className="text-xs font-bold font-mono text-sky-300 mt-0.5">
                      {childData.customer.orders.length}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-slate-300 pt-2 border-t border-white/10">
                  برای نمایش موجودی کیف پول و خرید آنی با یک لمس، مینی‌اپ را از داخل ربات @{childData.bot.bot_username} باز کنید.
                </div>
              )}
            </div>

            {justBoughtUrl && (
              <div className="pomp-glass-card pomp-glass-card-emerald rounded-2xl p-4 space-y-2">
                <div className="text-xs font-bold text-emerald-200">لینک اشتراک شما آماده است:</div>
                <div className="p-2.5 rounded-xl bg-black/50 border border-white/10 text-[11px] font-mono text-sky-200 break-all" dir="ltr">
                  {justBoughtUrl}
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy('just_bought', justBoughtUrl)}
                  className="pomp-glass-btn pomp-glass-btn-success w-full py-2 rounded-xl text-xs font-semibold"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedKey === 'just_bought' ? 'کپی شد!' : 'کپی لینک اشتراک'}</span>
                </button>
              </div>
            )}

            {/* Rainbow Glass Tabs (Every tab has a unique neon glass identity) */}
            <div className="pomp-glass-card flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl">
              <button
                type="button"
                onClick={() => setChildTab('hub')}
                className={`pomp-glass-btn pomp-glass-btn-orange flex-1 min-w-[92px] py-2 rounded-xl text-[11px] font-semibold ${
                  childTab === 'hub' ? 'ring-2 ring-amber-300/70' : 'opacity-80 hover:opacity-100'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>مرکز پمپ‌نت</span>
              </button>
              {childData.bot.vpn_enabled && (
                <>
                  <button
                    type="button"
                    onClick={() => setChildTab('shop')}
                    className={`pomp-glass-btn pomp-glass-btn-purple flex-1 min-w-[70px] py-2 rounded-xl text-[11px] font-semibold ${
                      childTab === 'shop' ? 'ring-2 ring-purple-300/70' : 'opacity-80 hover:opacity-100'
                    }`}
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>پلن‌ها</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChildTab('orders')}
                    className={`pomp-glass-btn pomp-glass-btn-cyan flex-1 min-w-[70px] py-2 rounded-xl text-[11px] font-semibold ${
                      childTab === 'orders' ? 'ring-2 ring-cyan-300/70' : 'opacity-80 hover:opacity-100'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>سرویس‌ها</span>
                  </button>
                </>
              )}
              {childData.bot.proxy_enabled && (
                <button
                  type="button"
                  onClick={() => setChildTab('proxies')}
                  className={`pomp-glass-btn pomp-glass-btn-success flex-1 min-w-[70px] py-2 rounded-xl text-[11px] font-semibold ${
                    childTab === 'proxies' ? 'ring-2 ring-emerald-300/70' : 'opacity-80 hover:opacity-100'
                  }`}
                >
                  <Wifi className="w-3.5 h-3.5" />
                  <span>پروکسی</span>
                </button>
              )}
              {childData.is_admin && childData.bot.vpn_enabled && (
                <button
                  type="button"
                  onClick={() => {
                    setChildTab('panels');
                    void loadMiniPanels(childData.bot.id);
                  }}
                  className={`pomp-glass-btn pomp-glass-btn-violet flex-1 min-w-[85px] py-2 rounded-xl text-[11px] font-semibold ${
                    childTab === 'panels' ? 'ring-2 ring-violet-300/70' : 'opacity-80 hover:opacity-100'
                  }`}
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>پنل‌ها (ادمین)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setChildTab('guide')}
                className={`pomp-glass-btn pomp-glass-btn-gold flex-1 min-w-[70px] py-2 rounded-xl text-[11px] font-semibold ${
                  childTab === 'guide' ? 'ring-2 ring-amber-300/70' : 'opacity-80 hover:opacity-100'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>راهنما</span>
              </button>
            </div>

            {childTab === 'hub' && (
              <div className="space-y-4">
                {/* Official POMP NET MOHAMMAD Social & Contact Center — 1-2-2-2-1 Rainbow Glass Layout */}
                <div className="pomp-glass-card pomp-glass-card-purple rounded-3xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="text-sm font-bold text-white">👑 POMP NET MOHAMMAD</div>
                      <div className="text-[11px] text-purple-200/85">
                        OFFICIAL SOCIAL & CONTACT CENTER — شبکه‌های رسمی و راه‌های ارتباطی
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-xl text-[10px] font-semibold bg-amber-500/20 border border-amber-400/40 text-amber-200 shrink-0">
                      تاییدشده
                    </span>
                  </div>

                  <div className="space-y-2">
                    {/* Row 1: Wide Gold */}
                    <button
                      type="button"
                      onClick={() => openExternalUrl('https://t.me/pompnet')}
                      className="pomp-glass-btn pomp-glass-btn-gold w-full py-2.5 px-3 rounded-2xl text-xs font-bold justify-between"
                    >
                      <span>📢 کانال رسمی تلگرام (@pompnet)</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>

                    {/* Row 2: 2 Columns (Cyan + Purple) */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => openExternalUrl('https://t.me/PompNett')}
                        className="pomp-glass-btn pomp-glass-btn-cyan py-2.5 px-2.5 rounded-2xl text-[11px] font-semibold justify-between"
                      >
                        <span className="truncate">👥 گروه رسمی تلگرام</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openExternalUrl('https://t.me/NovaTunneli')}
                        className="pomp-glass-btn pomp-glass-btn-purple py-2.5 px-2.5 rounded-2xl text-[11px] font-semibold justify-between"
                      >
                        <span className="truncate">👤 @NovaTunneli</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </div>

                    {/* Row 3: 2 Columns (Emerald + Violet) */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => openExternalUrl('https://chat.whatsapp.com/Fj15hGxZPjc4mvMdE3Fkbn')}
                        className="pomp-glass-btn pomp-glass-btn-success py-2.5 px-2.5 rounded-2xl text-[11px] font-semibold justify-between"
                      >
                        <span className="truncate">💬 گروه واتساپ</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openExternalUrl('https://t.me/Myporoxy18')}
                        className="pomp-glass-btn pomp-glass-btn-violet py-2.5 px-2.5 rounded-2xl text-[11px] font-semibold justify-between"
                      >
                        <span className="truncate">🚀 کانال پروکسی</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </div>

                    {/* Row 4: 2 Columns (Orange + Rose Danger) */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => openExternalUrl('https://www.instagram.com/mohammad_panel_pomp_net')}
                        className="pomp-glass-btn pomp-glass-btn-orange py-2.5 px-2.5 rounded-2xl text-[11px] font-semibold justify-between"
                      >
                        <span className="truncate">📸 اینستاگرام</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openExternalUrl('https://youtube.com/@pompnetmohammad_m')}
                        className="pomp-glass-btn pomp-glass-btn-danger py-2.5 px-2.5 rounded-2xl text-[11px] font-semibold justify-between"
                      >
                        <span className="truncate">▶️ یوتیوب</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </div>

                    {/* Row 5: Wide Cyan */}
                    <button
                      type="button"
                      onClick={() => openExternalUrl('https://github.com/uxurx7rh7e7xr73uue73e8/Pomp-Net-Bot-telegram-Mother')}
                      className="pomp-glass-btn pomp-glass-btn-cyan w-full py-2.5 px-3 rounded-2xl text-xs font-bold justify-between"
                    >
                      <span>💻 گیت‌هاب پروژه‌ها (GitHub)</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="pt-2 border-t border-white/10 text-center text-[11px] text-slate-300">
                    <div className="font-mono text-[10px] text-amber-300/90 tracking-wider">
                      POWER • INNOVATION • TECHNOLOGY
                    </div>
                    <div className="mt-0.5 text-slate-200">«قدرت ساخت، آزادی انتخاب، کنترل در دستان تو»</div>
                  </div>
                </div>

                {/* Real Bot Quick-Launch & Active Capabilities */}
                <div className="pomp-glass-card pomp-glass-card-cyan rounded-3xl p-4 space-y-3">
                  <div className="text-xs font-bold text-cyan-200">⚡ امکانات فعال و دسترسی سریع ربات</div>
                  <div className="flex flex-wrap gap-1.5 text-[10px]">
                    {childData.bot.vpn_enabled && (
                      <span className="px-2 py-1 rounded-lg bg-purple-500/20 border border-purple-400/35 text-purple-200">
                        فروشگاه VPN
                      </span>
                    )}
                    {childData.bot.proxy_enabled && (
                      <span className="px-2 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/35 text-emerald-200">
                        پروکسی MTProto
                      </span>
                    )}
                    {childData.bot.test_account_enabled && (
                      <span className="px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-400/35 text-amber-200">
                        اکانت تست
                      </span>
                    )}
                    {childData.bot.games_enabled && (
                      <span className="px-2 py-1 rounded-lg bg-orange-500/20 border border-orange-400/35 text-orange-200">
                        بازی و سکه
                      </span>
                    )}
                    {childData.bot.anon_chat_enabled && (
                      <span className="px-2 py-1 rounded-lg bg-rose-500/20 border border-rose-400/35 text-rose-200">
                        چت ناشناس
                      </span>
                    )}
                    {childData.bot.qr_enabled && (
                      <span className="px-2 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/35 text-cyan-200">
                        ساخت QR
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openExternalUrl(`https://t.me/${childData.bot.bot_username}`)}
                      className="pomp-glass-btn pomp-glass-btn-purple py-2.5 px-3 rounded-2xl text-xs font-semibold justify-between"
                    >
                      <span>🤖 باز کردن ربات @{childData.bot.bot_username}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        openExternalUrl(
                          childData.bot.website_url ||
                            'https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother/'
                        )
                      }
                      className="pomp-glass-btn pomp-glass-btn-cyan py-2.5 px-3 rounded-2xl text-xs font-semibold justify-between"
                    >
                      <span>🌐 ورود به سایت و پنل وب</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>

                    {childData.customer?.telegram_id && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(
                            'ref_link',
                            `https://t.me/${childData.bot.bot_username}?start=ref_${childData.customer?.telegram_id}`
                          )
                        }
                        className="pomp-glass-btn pomp-glass-btn-emerald py-2.5 px-3 rounded-2xl text-xs font-semibold justify-between"
                      >
                        <span>
                          {copiedKey === 'ref_link' ? '✅ لینک دعوت کپی شد!' : '👥 کپی لینک دعوت اختصاصی من'}
                        </span>
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {childData.bot.support_username && (
                      <button
                        type="button"
                        onClick={() =>
                          openExternalUrl(`https://t.me/${childData.bot.support_username.replace(/^@/, '')}`)
                        }
                        className="pomp-glass-btn pomp-glass-btn-violet py-2.5 px-3 rounded-2xl text-xs font-semibold justify-between"
                      >
                        <span>🎧 پشتیبانی ({childData.bot.support_username})</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {childData.bot.vpn_enabled && (
                      <button
                        type="button"
                        onClick={() => setChildTab('shop')}
                        className="pomp-glass-btn pomp-glass-btn-success py-2.5 px-3 rounded-2xl text-xs font-semibold justify-between"
                      >
                        <span>🛒 مشاهده و خرید پلن‌ها</span>
                        <ShoppingBag className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {childData.bot.proxy_enabled && (
                      <button
                        type="button"
                        onClick={() => setChildTab('proxies')}
                        className="pomp-glass-btn pomp-glass-btn-gold py-2.5 px-3 rounded-2xl text-xs font-semibold justify-between"
                      >
                        <span>📡 لیست پروکسی‌های فعال</span>
                        <Wifi className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setChildTab('guide')}
                      className="pomp-glass-btn pomp-glass-btn-orange py-2.5 px-3 rounded-2xl text-xs font-semibold justify-between"
                    >
                      <span>📚 راهنمای اتصال و قوانین</span>
                      <Globe className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {childTab === 'shop' && (
              <div className="space-y-3">
                {(childData.bot.has_zarinpal || childData.bot.has_nowpayments) && (
                  <div className="pomp-glass-card pomp-glass-card-emerald rounded-2xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-emerald-200">💳 شارژ آنلاین کیف پول</span>
                      <input
                        type="number"
                        min={10000}
                        step={10000}
                        dir="ltr"
                        value={chargeAmount}
                        onChange={(e) => setChargeAmount(Math.max(10000, Number(e.target.value) || 10000))}
                        className="w-28 px-2.5 py-1 rounded-lg bg-black/50 border border-white/15 text-xs font-mono text-white text-center"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {childData.bot.has_zarinpal && (
                        <button
                          type="button"
                          disabled={chargingGw !== null}
                          onClick={() => void handleMiniOnlineCharge('zarinpal')}
                          className="pomp-glass-btn pomp-glass-btn-success flex-1 py-2 px-3 rounded-xl text-xs font-semibold"
                        >
                          {chargingGw === 'zarinpal' ? 'در حال اتصال...' : '💠 پرداخت زرین‌پال'}
                        </button>
                      )}
                      {childData.bot.has_nowpayments && (
                        <button
                          type="button"
                          disabled={chargingGw !== null}
                          onClick={() => void handleMiniOnlineCharge('nowpayments')}
                          className="pomp-glass-btn pomp-glass-btn-cyan flex-1 py-2 px-3 rounded-xl text-xs font-semibold"
                        >
                          {chargingGw === 'nowpayments' ? 'در حال اتصال...' : '🪙 پرداخت NOWPayments'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {childData.products.length === 0 ? (
                  <div className="pomp-glass-card rounded-3xl p-6 text-center text-xs text-slate-400">
                    هنوز پلن فروشی در این ربات ثبت نشده است.
                  </div>
                ) : (
                  childData.products.map((prod) => (
                    <div
                      key={prod.id}
                      className="pomp-glass-card rounded-2xl p-4 flex items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="text-sm font-bold text-white">{prod.name_product}</div>
                        <div className="text-[11px] text-slate-300">
                          {prod.category ? `دسته: ${prod.category} · ` : ''}
                          حجم: <strong className="font-mono">{prod.volume_gb} GB</strong> · مدت:{' '}
                          <strong className="font-mono">{prod.duration_days}</strong> روز
                        </div>
                        <div className="text-xs font-bold font-mono text-emerald-300">
                          {prod.is_test_account
                            ? 'رایگان (سرویس تست)'
                            : `${prod.price_toman.toLocaleString('fa-IR')} تومان`}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={buyingProductId === prod.id}
                        onClick={() => void handleBuyProductInChildMiniApp(prod)}
                        className="pomp-glass-btn pomp-glass-btn-success px-4 py-2.5 rounded-xl text-xs font-semibold shrink-0"
                      >
                        {buyingProductId === prod.id
                          ? 'در حال صدور...'
                          : prod.is_test_account
                          ? 'دریافت تست'
                          : 'خرید آنی'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {childTab === 'orders' && (
              <div className="space-y-2.5">
                {!childData.customer || childData.customer.orders.length === 0 ? (
                  <div className="pomp-glass-card rounded-3xl p-6 text-center text-xs text-slate-400">
                    سرویس فعالی برای نمایش وجود ندارد.
                  </div>
                ) : (
                  childData.customer.orders.map((ord) => {
                    const liveUsage = usageMap[ord.id];
                    return (
                      <div
                        key={ord.id}
                        className="pomp-glass-card rounded-2xl p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold font-mono text-white" dir="ltr">
                            {ord.vpn_username}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-medium border ${
                              ord.status === 'active'
                                ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200'
                                : 'bg-rose-500/20 border-rose-400/35 text-rose-200'
                            }`}
                          >
                            {ord.status === 'active' ? 'فعال' : 'منقضی'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {ord.panel_name ? `سرور: ${ord.panel_name} · ` : ''}
                          حجم کل: {ord.volume_gb} GB · انقضا:{' '}
                          <span dir="ltr" className="font-mono">
                            {ord.expires_at.slice(0, 10)}
                          </span>
                        </div>
                        {liveUsage && (
                          <div className="p-2 rounded-xl bg-black/40 border border-white/10 text-[11px] text-sky-200">
                            {liveUsage.ok
                              ? `📊 مصرف زنده: ${liveUsage.used_gb} از ${liveUsage.limit_gb} GB (${liveUsage.status})`
                              : liveUsage.message || 'عدم دریافت وضعیت'}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {ord.subscription_url && (
                            <button
                              type="button"
                              onClick={() => void handleCopy(ord.id, ord.subscription_url)}
                              className="pomp-glass-btn pomp-glass-btn-cyan flex-1 py-2 px-3 rounded-xl text-xs font-semibold"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>{copiedKey === ord.id ? 'کپی شد!' : 'کپی لینک'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyOrderActionId === ord.id}
                            onClick={() => void handleCheckMiniOrderUsage(ord.id)}
                            className="pomp-glass-btn pomp-glass-btn-violet py-2 px-3 rounded-xl text-xs font-semibold"
                          >
                            مصرف زنده
                          </button>
                          <button
                            type="button"
                            disabled={busyOrderActionId === ord.id}
                            onClick={() => void handleRenewMiniOrder(ord.id)}
                            className="pomp-glass-btn pomp-glass-btn-success py-2 px-3 rounded-xl text-xs font-semibold"
                          >
                            تمدید آنی
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {childTab === 'proxies' && childData.bot.proxy_enabled && (
              <div className="space-y-2.5">
                {childData.bot.proxies.length === 0 ? (
                  <div className="pomp-glass-card rounded-3xl p-6 text-center text-xs text-slate-400">
                    هنوز پروکسی اختصاصی توسط مدیر این ربات ثبت نشده است.
                  </div>
                ) : (
                  childData.bot.proxies.map((px) => (
                    <div
                      key={px.id}
                      className="pomp-glass-card rounded-2xl p-4 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{px.label}</div>
                        <div className="text-[10px] font-mono text-slate-400 truncate" dir="ltr">
                          {px.url}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopy(px.id, px.url)}
                          className="pomp-glass-btn pomp-glass-btn-cyan p-2 rounded-xl"
                          title="کپی"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openExternalUrl(px.url)}
                          className="pomp-glass-btn pomp-glass-btn-success px-3 py-2 rounded-xl text-xs font-semibold"
                        >
                          اتصال
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {childTab === 'guide' && (
              <div className="pomp-glass-card rounded-3xl p-4 space-y-3 text-xs text-slate-300 leading-relaxed">
                {childData.bot.tutorial_text ? (
                  <p className="whitespace-pre-wrap">{childData.bot.tutorial_text}</p>
                ) : (
                  <div className="space-y-1.5">
                    <div className="font-bold text-white">راهنمای سریع اتصال:</div>
                    <p>اندروید: v2rayNG یا Hiddify</p>
                    <p>آیفون (iOS): Streisand یا V2Box</p>
                    <p>ویندوز و مک: v2rayN یا Hiddify Next</p>
                  </div>
                )}

                {childData.bot.rules_text && (
                  <div className="p-3 rounded-2xl bg-black/40 border border-white/10 space-y-1">
                    <div className="font-bold text-amber-300">📜 قوانین سرویس:</div>
                    <p className="whitespace-pre-wrap text-slate-300">{childData.bot.rules_text}</p>
                  </div>
                )}

                {childData.bot.card_number && (
                  <div className="p-3 rounded-2xl bg-black/40 border border-white/10 space-y-1">
                    <div className="text-slate-400">کارت جهت شارژ دستی در ربات:</div>
                    <div className="font-mono font-bold text-white" dir="ltr">
                      {childData.bot.card_number}
                    </div>
                    {childData.bot.card_owner && <div>به نام: {childData.bot.card_owner}</div>}
                  </div>
                )}

                {childData.bot.website_url && (
                  <button
                    type="button"
                    onClick={() => openExternalUrl(childData.bot.website_url)}
                    className="pomp-glass-btn pomp-glass-btn-cyan w-full py-2.5 rounded-xl font-semibold"
                  >
                    <Globe className="w-4 h-4" />
                    <span>ورود به سایت اختصاصی ما</span>
                  </button>
                )}

                {childData.bot.support_username && (
                  <button
                    type="button"
                    onClick={() =>
                      openExternalUrl(`https://t.me/${childData.bot.support_username.replace(/^@/, '')}`)
                    }
                    className="pomp-glass-btn pomp-glass-btn-violet w-full py-2.5 rounded-xl font-semibold"
                  >
                    پشتیبانی تلگرام ({childData.bot.support_username})
                  </button>
                )}
              </div>
            )}

            {childTab === 'panels' && childData.is_admin && (
              <div className="space-y-4">
                <form
                  onSubmit={(e) => void handleAddMiniPanel(e)}
                  className="pomp-glass-card pomp-glass-card-purple rounded-3xl p-4 space-y-3"
                >
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Server className="w-4 h-4 text-fuchsia-400" />
                    <span>افزودن مستقیم پنل VPN</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      required
                      value={panelForm.name_panel}
                      onChange={(e) => setPanelForm((p) => ({ ...p, name_panel: e.target.value }))}
                      placeholder="نام پنل (مثلاً آلمان ۱)"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    />
                    <select
                      value={panelForm.panel_type}
                      onChange={(e) =>
                        setPanelForm((p) => ({ ...p, panel_type: e.target.value as MiniPanelRecord['panel_type'] }))
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    >
                      <option value="marzban">Marzban</option>
                      <option value="xui">3x-ui / X-UI</option>
                      <option value="pasarguard">PasarGuard</option>
                      <option value="remnawave">Remnawave</option>
                      <option value="marzneshin">Marzneshin</option>
                      <option value="hiddify">Hiddify</option>
                    </select>
                  </div>
                  <input
                    required
                    type="url"
                    dir="ltr"
                    value={panelForm.url_panel}
                    onChange={(e) => setPanelForm((p) => ({ ...p, url_panel: e.target.value }))}
                    placeholder="https://panel.domain.com:2053"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      dir="ltr"
                      value={panelForm.username_panel}
                      onChange={(e) => setPanelForm((p) => ({ ...p, username_panel: e.target.value }))}
                      placeholder={panelForm.panel_type === 'hiddify' ? 'ادمین UUID (اختیاری)' : 'نام کاربری ادمین پنل'}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                    />
                    <input
                      required
                      type="password"
                      autoComplete="off"
                      dir="ltr"
                      value={panelForm.secret}
                      onChange={(e) => setPanelForm((p) => ({ ...p, secret: e.target.value }))}
                      placeholder={panelForm.panel_type === 'hiddify' ? 'API Key' : 'رمز عبور ادمین'}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                    />
                  </div>
                  {panelForm.panel_type === 'xui' && (
                    <input
                      dir="ltr"
                      value={panelForm.inbound_id}
                      onChange={(e) => setPanelForm((p) => ({ ...p, inbound_id: e.target.value }))}
                      placeholder="Inbound ID (برای 3x-ui مثلاً 1)"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                    />
                  )}
                  <button
                    disabled={panelBusy}
                    type="submit"
                    className="pomp-glass-btn pomp-glass-btn-purple w-full py-2.5 rounded-xl text-xs font-semibold"
                  >
                    {panelBusy ? 'در حال ثبت و تست اتصال...' : 'ثبت و تست زنده پنل'}
                  </button>
                </form>

                <div className="space-y-2">
                  {miniPanels.length === 0 ? (
                    <div className="pomp-glass-card rounded-2xl p-4 text-center text-xs text-slate-400">
                      هنوز پنلی برای این ربات ثبت نشده است.
                    </div>
                  ) : (
                    miniPanels.map((p) => (
                      <div
                        key={p.id}
                        className="pomp-glass-card rounded-2xl p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">{p.name_panel}</div>
                            <div className="text-[10px] font-mono text-slate-400 truncate" dir="ltr">
                              {p.panel_type} · {p.url_panel}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] border shrink-0 ${
                              p.last_check_status === 'connected'
                                ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200'
                                : 'bg-amber-500/20 border-amber-400/35 text-amber-200'
                            }`}
                          >
                            {p.last_check_status === 'connected' ? 'متصل' : p.last_check_status === 'error' ? 'خطا' : 'ثبت‌شده'}
                          </span>
                        </div>
                        {p.last_check_message && (
                          <div className="text-[10px] text-slate-300">{p.last_check_message}</div>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={testingPanelId === p.id}
                            onClick={() => void handleTestMiniPanel(p.id)}
                            className="pomp-glass-btn pomp-glass-btn-cyan flex-1 py-1.5 rounded-xl text-[11px] font-semibold"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>{testingPanelId === p.id ? '...' : 'تست اتصال'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={testingPanelId === p.id}
                            onClick={() => void handleDeleteMiniPanel(p.id)}
                            className="pomp-glass-btn pomp-glass-btn-danger py-1.5 px-3 rounded-xl text-[11px] font-semibold"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>حذف</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Add / Manage VPN Products directly in Mini App */}
                <form
                  onSubmit={(e) => void handleAddMiniProduct(e)}
                  className="pomp-glass-card pomp-glass-card-emerald rounded-3xl p-4 space-y-3"
                >
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <ShoppingBag className="w-4 h-4 text-emerald-400" />
                    <span>افزودن پلن فروش مستقیم در مینی‌اپ</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      required
                      value={miniProductForm.name_product}
                      onChange={(e) => setMiniProductForm((p) => ({ ...p, name_product: e.target.value }))}
                      placeholder="نام پلن (مثلاً ۵۰ گیگ یک‌ماهه)"
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    />
                    <input
                      value={miniProductForm.category}
                      onChange={(e) => setMiniProductForm((p) => ({ ...p, category: e.target.value }))}
                      placeholder="دسته‌بندی"
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      min={0}
                      dir="ltr"
                      value={miniProductForm.price_toman}
                      onChange={(e) => setMiniProductForm((p) => ({ ...p, price_toman: Number(e.target.value) || 0 }))}
                      placeholder="قیمت (تومان)"
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                    />
                    <input
                      type="number"
                      min={1}
                      dir="ltr"
                      value={miniProductForm.volume_gb}
                      onChange={(e) => setMiniProductForm((p) => ({ ...p, volume_gb: Number(e.target.value) || 1 }))}
                      placeholder="حجم (GB)"
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                    />
                    <input
                      type="number"
                      min={1}
                      dir="ltr"
                      value={miniProductForm.duration_days}
                      onChange={(e) => setMiniProductForm((p) => ({ ...p, duration_days: Number(e.target.value) || 1 }))}
                      placeholder="مدت (روز)"
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={miniProductForm.is_test_account}
                      onChange={(e) => setMiniProductForm((p) => ({ ...p, is_test_account: e.target.checked }))}
                    />
                    <span>اکانت تست رایگان</span>
                  </label>
                  <button
                    disabled={panelBusy}
                    type="submit"
                    className="pomp-glass-btn pomp-glass-btn-success w-full py-2.5 rounded-xl text-xs font-semibold"
                  >
                    ➕ ثبت پلن جدید
                  </button>
                  {childData.products.length > 0 && (
                    <div className="pt-2 border-t border-white/10 space-y-1.5">
                      {childData.products.map((pr) => (
                        <div key={pr.id} className="flex items-center justify-between gap-2 text-xs bg-black/35 px-3 py-2 rounded-xl">
                          <span className="truncate text-slate-200">{pr.name_product}</span>
                          <button
                            type="button"
                            disabled={panelBusy}
                            onClick={() => void handleDeleteMiniProduct(pr.id)}
                            className="text-rose-400 hover:text-rose-300 text-[11px]"
                          >
                            حذف
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </form>

                {/* Real Bot Settings & Telegram Menu Sync inside Mini App */}
                <form
                  onSubmit={(e) => void handleSaveMiniSettings(e)}
                  className="pomp-glass-card pomp-glass-card-cyan rounded-3xl p-4 space-y-2.5"
                >
                  <div className="text-sm font-bold text-white">⚙️ تنظیمات سریع ربات و دکمه سایت</div>
                  <input
                    dir="ltr"
                    type="url"
                    value={miniSettingsForm.website_url}
                    onChange={(e) => setMiniSettingsForm((p) => ({ ...p, website_url: e.target.value }))}
                    placeholder="https://uxurx7rh7e7xr73uue73e8.github.io/Pomp-Net-Bot-telegram-Mother/"
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      dir="ltr"
                      value={miniSettingsForm.forced_channel}
                      onChange={(e) => setMiniSettingsForm((p) => ({ ...p, forced_channel: e.target.value }))}
                      placeholder="کانال عضویت اجباری (@channel)"
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                    />
                    <input
                      dir="ltr"
                      value={miniSettingsForm.support_username}
                      onChange={(e) => setMiniSettingsForm((p) => ({ ...p, support_username: e.target.value }))}
                      placeholder="آیدی پشتیبانی (@support)"
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      dir="ltr"
                      value={miniSettingsForm.card_number}
                      onChange={(e) => setMiniSettingsForm((p) => ({ ...p, card_number: e.target.value }))}
                      placeholder="شماره کارت"
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                    />
                    <input
                      value={miniSettingsForm.card_owner}
                      onChange={(e) => setMiniSettingsForm((p) => ({ ...p, card_owner: e.target.value }))}
                      placeholder="نام صاحب کارت"
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      disabled={panelBusy}
                      type="submit"
                      className="pomp-glass-btn pomp-glass-btn-cyan flex-1 py-2 rounded-xl text-xs font-semibold"
                    >
                      ذخیره تنظیمات
                    </button>
                    <button
                      type="button"
                      disabled={panelBusy}
                      onClick={() => void handleSyncMiniMenu()}
                      className="pomp-glass-btn pomp-glass-btn-purple flex-1 py-2 rounded-xl text-xs font-semibold"
                    >
                      همگام‌سازی دکمه مینی‌اپ در تلگرام
                    </button>
                  </div>
                </form>
              </div>
            )}

            {childData.bot.allow_builder_promo && childData.public_bot_creation_enabled !== false && (
              <button
                type="button"
                onClick={() => setMode('master')}
                className="pomp-glass-btn pomp-glass-btn-purple w-full py-3 rounded-2xl text-xs font-semibold"
              >
                <span>ساخت ربات رایگان مثل همین ربات</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
