import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ExternalLink,
  Gamepad2,
  Layers,
  MessageSquare,
  Package,
  Play,
  Plus,
  RefreshCw,
  Send,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Square,
  Tag,
  Trash2,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../api';
import { BlueprintCatalogPicker, type CatalogBlueprintItem } from './BlueprintCatalogPicker';
import { BotConnectionBadge } from './BotConnectionHealthCard';
import { BotFatherMiniAppSyncCard } from './BotFatherMiniAppSyncCard';
import { ForcedChannelsEditor, type ForcedChannelCheckResult } from './ForcedChannelsEditor';
import {
  BOT_MODE_PRESETS,
  type BotCustomerRecord,
  type BotDiscountRecord,
  type BotModeId,
  type BotOrderRecord,
  type BotPaymentRecord,
  type BotProductRecord,
  type BotRecord,
  type BotTicketRecord,
  type VpnPanelRecord,
} from '../types';

export type BotWorkspaceTabId =
  | 'overview'
  | 'panels'
  | 'products'
  | 'customers'
  | 'games'
  | 'orders'
  | 'payments'
  | 'discounts'
  | 'tickets'
  | 'broadcast'
  | 'settings';

type TabId = BotWorkspaceTabId;

export function BotWorkspace({
  bot,
  initialTab,
  onBotUpdated,
  onBotDeleted,
  onBack,
}: {
  bot: BotRecord;
  initialTab?: BotWorkspaceTabId;
  onBotUpdated: (b: BotRecord) => void;
  onBotDeleted: (botId: string) => void;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<TabId>(initialTab || 'overview');
  const [busy, setBusy] = useState(false);
  const [confirmDeleteBot, setConfirmDeleteBot] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  const [panels, setPanels] = useState<VpnPanelRecord[]>([]);
  const [products, setProducts] = useState<BotProductRecord[]>([]);
  const [customers, setCustomers] = useState<BotCustomerRecord[]>([]);
  const [orders, setOrders] = useState<BotOrderRecord[]>([]);
  const [payments, setPayments] = useState<BotPaymentRecord[]>([]);
  const [discounts, setDiscounts] = useState<BotDiscountRecord[]>([]);
  const [tickets, setTickets] = useState<BotTicketRecord[]>([]);

  // Panel form
  const [panelForm, setPanelForm] = useState({
    name_panel: '',
    panel_type: 'marzban' as 'marzban' | 'xui' | 'pasarguard' | 'remnawave' | 'marzneshin' | 'hiddify',
    url_panel: '',
    username_panel: '',
    secret: '',
    auth_mode: 'password',
    inbound_id: '1',
  });

  // Product form
  const [productForm, setProductForm] = useState({
    name_product: '',
    category: 'عمومی',
    panel_id: '',
    price_toman: 95000,
    volume_gb: 30,
    duration_days: 30,
    is_test_account: false,
  });

  // Manual Order form
  const [manualOrderForm, setManualOrderForm] = useState({
    customer_telegram_id: '',
    product_id: '',
    vpn_username: '',
  });

  // Discount form
  const [discountForm, setDiscountForm] = useState({
    code: '',
    discount_percent: 15,
    max_uses: 50,
  });

  // Settings form
  const formatProxiesText = (list?: Array<{ id: string; label: string; url: string }>) =>
    Array.isArray(list) ? list.map((p) => (p.label ? `${p.label} | ${p.url}` : p.url)).join('\n') : '';

  const resolveQrDefault = (b: BotRecord) => {
    if (typeof b.settings.qr_enabled === 'boolean') return b.settings.qr_enabled;
    const m = b.settings.bot_mode || 'all_in_one';
    return (
      m === 'all_in_one' ||
      m === 'anti_filter_uploader' ||
      m === 'downloader_ai' ||
      m === 'file_uploader' ||
      m === 'link_shortener' ||
      m === 'restaurant_menu' ||
      m === 'sticker_tool' ||
      m === 'telegram_self_bot' ||
      m === 'invoice_receipt' ||
      m === 'url_downloader_pro' ||
      m === 'password_2fa_gen' ||
      m === 'event_rsvp_ticket'
    );
  };

  const activeBotMode = (bot.settings.bot_mode || 'all_in_one') as BotModeId;
  const hasStoreDomain =
    activeBotMode === 'vpn_shop' ||
    activeBotMode === 'vip_subscription' ||
    activeBotMode === 'digital_store' ||
    activeBotMode === 'ecommerce_cart_bot' ||
    activeBotMode === 'all_in_one';
  const hasVpnDomain = activeBotMode === 'vpn_shop' || activeBotMode === 'all_in_one';
  const hasProxyDomain =
    activeBotMode === 'proxy_bot' ||
    activeBotMode === 'vip_proxy_hub' ||
    activeBotMode === 'anti_filter_uploader' ||
    activeBotMode === 'all_in_one';
  const hasGamesDomain =
    activeBotMode === 'game_center' ||
    activeBotMode === 'giveaway_club' ||
    activeBotMode === 'quiz_academy' ||
    activeBotMode === 'scheduled_giveaway_host' ||
    activeBotMode === 'tournament_bracket_bot' ||
    activeBotMode === 'all_in_one';
  const hasAnonDomain =
    activeBotMode === 'anon_messenger' ||
    activeBotMode === 'secret_whisper_bot' ||
    activeBotMode === 'anonymous_confession_wall' ||
    activeBotMode === 'all_in_one';
  const hasAiDomain =
    activeBotMode === 'downloader_ai' ||
    activeBotMode === 'ai_translator' ||
    activeBotMode === 'ai_writer' ||
    activeBotMode === 'ai_coder' ||
    activeBotMode === 'ai_summarizer' ||
    activeBotMode === 'fitness_coach' ||
    activeBotMode === 'channel_post_studio' ||
    activeBotMode === 'edu_course_channel' ||
    activeBotMode === 'cloudflare_worker_ops' ||
    activeBotMode === 'blueprint_specialist' ||
    activeBotMode === 'rss_auto_publisher' ||
    activeBotMode === 'regex_json_devtool' ||
    activeBotMode === 'telegram_self_bot' ||
    activeBotMode === 'ai_image_prompt' ||
    activeBotMode === 'url_downloader_pro' ||
    activeBotMode === 'ocr_text_extractor' ||
    activeBotMode === 'voice_transcriber' ||
    activeBotMode === 'all_in_one';
  const hasQrDomain =
    activeBotMode === 'anti_filter_uploader' ||
    activeBotMode === 'file_uploader' ||
    activeBotMode === 'downloader_ai' ||
    activeBotMode === 'link_shortener' ||
    activeBotMode === 'restaurant_menu' ||
    activeBotMode === 'sticker_tool' ||
    activeBotMode === 'telegram_self_bot' ||
    activeBotMode === 'cloudflare_worker_ops' ||
    activeBotMode === 'ecommerce_cart_bot' ||
    activeBotMode === 'crypto_airdrop_wallet' ||
    activeBotMode === 'regex_json_devtool' ||
    activeBotMode === 'invoice_receipt' ||
    activeBotMode === 'url_downloader_pro' ||
    activeBotMode === 'password_2fa_gen' ||
    activeBotMode === 'event_rsvp_ticket' ||
    activeBotMode === 'all_in_one';

  const [settingsForm, setSettingsForm] = useState({
    bot_mode: (bot.settings.bot_mode || 'all_in_one') as BotModeId,
    blueprint_id: bot.settings.blueprint_id || '',
    site_button_only: Boolean(bot.settings.site_button_only || bot.settings.bot_mode === 'site_button_only'),
    shop_name: bot.shop_name,
    description: bot.description,
    language: bot.language,
    welcome_message: bot.settings.welcome_message || '',
    support_username: bot.settings.support_username || '',
    forced_channel: bot.settings.forced_channel || '',
    card_number: bot.settings.card_number || '',
    card_owner: bot.settings.card_owner || '',
    zarinpal_merchant: bot.settings.zarinpal_merchant || '',
    nowpayments_api_key: bot.settings.nowpayments_api_key || '',
    referral_bonus_toman: Number(bot.settings.referral_bonus_toman) || 5000,
    vpn_enabled: bot.settings.vpn_enabled !== false,
    test_account_enabled: bot.settings.test_account_enabled !== false,
    games_enabled: bot.settings.games_enabled !== false,
    anon_chat_enabled: bot.settings.anon_chat_enabled !== false,
    ai_chat_enabled: bot.settings.ai_chat_enabled !== false,
    proxy_enabled: bot.settings.proxy_enabled !== false,
    qr_enabled: resolveQrDefault(bot),
    allow_builder_promo: Boolean(bot.settings.allow_builder_promo),
    proxies_text: formatProxiesText(bot.settings.proxies),
    maintenance_mode: Boolean(bot.settings.maintenance_mode),
    website_url: bot.settings.website_url || '',
    extra_gb_price_toman: Number(bot.settings.extra_gb_price_toman) || 3000,
    tutorial_text: bot.settings.tutorial_text || '',
    rules_text: bot.settings.rules_text || '',
    admin_ids_text: bot.admin_telegram_ids.join(', '),
  });

  // Ticket reply & broadcast & usage lookup
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastResult, setBroadcastResult] = useState<{ sent: number; failed: number; total: number } | null>(null);
  const [orderUsageMap, setOrderUsageMap] = useState<
    Record<string, { ok: boolean; used_gb: number; limit_gb: number; status: string; message?: string }>
  >({});

  useEffect(() => {
    setSettingsForm({
      bot_mode: (bot.settings.bot_mode || 'all_in_one') as BotModeId,
      blueprint_id: bot.settings.blueprint_id || '',
      site_button_only: Boolean(bot.settings.site_button_only || bot.settings.bot_mode === 'site_button_only'),
      shop_name: bot.shop_name,
      description: bot.description,
      language: bot.language,
      welcome_message: bot.settings.welcome_message || '',
      support_username: bot.settings.support_username || '',
      forced_channel: bot.settings.forced_channel || '',
      card_number: bot.settings.card_number || '',
      card_owner: bot.settings.card_owner || '',
      zarinpal_merchant: bot.settings.zarinpal_merchant || '',
      nowpayments_api_key: bot.settings.nowpayments_api_key || '',
      referral_bonus_toman: Number(bot.settings.referral_bonus_toman) || 5000,
      vpn_enabled: bot.settings.vpn_enabled !== false,
      test_account_enabled: bot.settings.test_account_enabled !== false,
      games_enabled: bot.settings.games_enabled !== false,
      anon_chat_enabled: bot.settings.anon_chat_enabled !== false,
      ai_chat_enabled: bot.settings.ai_chat_enabled !== false,
      proxy_enabled: bot.settings.proxy_enabled !== false,
      qr_enabled: resolveQrDefault(bot),
      allow_builder_promo: Boolean(bot.settings.allow_builder_promo),
      proxies_text: formatProxiesText(bot.settings.proxies),
      maintenance_mode: Boolean(bot.settings.maintenance_mode),
      website_url: bot.settings.website_url || '',
      extra_gb_price_toman: Number(bot.settings.extra_gb_price_toman) || 3000,
      tutorial_text: bot.settings.tutorial_text || '',
      rules_text: bot.settings.rules_text || '',
      admin_ids_text: bot.admin_telegram_ids.join(', '),
    });
  }, [bot]);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [pRes, prRes, cRes, oRes, pyRes, dRes, tRes] = await Promise.all([
        apiRequest<{ panels: VpnPanelRecord[] }>(`/api/bots/${bot.id}/panels`),
        apiRequest<{ products: BotProductRecord[] }>(`/api/bots/${bot.id}/products`),
        apiRequest<{ customers: BotCustomerRecord[] }>(`/api/bots/${bot.id}/customers`),
        apiRequest<{ orders: BotOrderRecord[] }>(`/api/bots/${bot.id}/orders`),
        apiRequest<{ payments: BotPaymentRecord[] }>(`/api/bots/${bot.id}/payments`),
        apiRequest<{ discounts: BotDiscountRecord[] }>(`/api/bots/${bot.id}/discounts`),
        apiRequest<{ tickets: BotTicketRecord[] }>(`/api/bots/${bot.id}/tickets`),
      ]);
      setPanels(pRes.panels);
      setProducts(prRes.products);
      setCustomers(cRes.customers);
      setOrders(oRes.orders);
      setPayments(pyRes.payments);
      setDiscounts(dRes.discounts);
      setTickets(tRes.tickets);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در دریافت اطلاعات ربات' });
    }
  }, [bot.id]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const toggleBotState = async (action: 'start' | 'stop') => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ bot: BotRecord }>(`/api/bots/${bot.id}/${action}`, { method: 'POST' });
      onBotUpdated(res.bot);
      setNotice({ type: 'ok', text: action === 'start' ? 'ربات با موفقیت در تلگرام روشن شد.' : 'ربات متوقف شد.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در تغییر وضعیت ربات' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBot = async () => {
    setBusy(true);
    try {
      await apiRequest(`/api/bots/${bot.id}`, { method: 'DELETE' });
      onBotDeleted(bot.id);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در حذف ربات' });
      setBusy(false);
    }
  };

  const handleAddPanel = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await apiRequest(`/api/bots/${bot.id}/panels`, {
        method: 'POST',
        body: JSON.stringify(panelForm),
      });
      setPanelForm({
        name_panel: '',
        panel_type: 'marzban',
        url_panel: '',
        username_panel: '',
        secret: '',
        auth_mode: 'password',
        inbound_id: '1',
      });
      await loadWorkspaceData();
      setNotice({ type: 'ok', text: 'پنل VPN ثبت شد. برای بررسی اتصال واقعی روی دکمه «تست اتصال» کلیک کنید.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ثبت پنل' });
    } finally {
      setBusy(false);
    }
  };

  const handleTestPanel = async (panelId: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ result: { ok: boolean; message: string } }>(
        `/api/bots/${bot.id}/panels/${panelId}/test`,
        { method: 'POST' }
      );
      await loadWorkspaceData();
      setNotice({ type: res.result.ok ? 'ok' : 'err', text: res.result.message });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطای تست اتصال' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await apiRequest(`/api/bots/${bot.id}/products`, {
        method: 'POST',
        body: JSON.stringify({
          ...productForm,
          panel_id: productForm.panel_id || null,
        }),
      });
      setProductForm({
        name_product: '',
        category: 'عمومی',
        panel_id: '',
        price_toman: 95000,
        volume_gb: 30,
        duration_days: 30,
        is_test_account: false,
      });
      await loadWorkspaceData();
      setNotice({ type: 'ok', text: 'محصول جدید با موفقیت اضافه شد.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ثبت محصول' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/bots/${bot.id}/orders/manual`, {
        method: 'POST',
        body: JSON.stringify(manualOrderForm),
      });
      setManualOrderForm({ customer_telegram_id: '', product_id: '', vpn_username: '' });
      await loadWorkspaceData();
      setNotice({ type: 'ok', text: res.message || 'سفارش روی پنل ساخته شد.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ساخت سرویس' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const adminIds = settingsForm.admin_ids_text
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedProxies = settingsForm.proxies_text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, idx) => {
          const parts = line.split('|').map((s) => s.trim());
          const label = parts.length > 1 ? parts[0] : `پروکسی ${idx + 1}`;
          let url = parts.length > 1 ? parts[1] : parts[0];
          if (/^tg:\/\/(proxy|socks)\?/i.test(url)) {
            url = url.replace(/^tg:\/\//i, 'https://t.me/');
          } else if (/^[^:\s]+:\d{2,5}:[A-Za-z0-9_-]{8,}$/.test(url)) {
            const [server, port, secret] = url.split(':');
            url = `https://t.me/proxy?server=${encodeURIComponent(server)}&port=${encodeURIComponent(port)}&secret=${encodeURIComponent(secret)}`;
          }
          return { id: `px_${idx}_${url.length}`, label, url };
        })
        .filter((p) => /^https:\/\/t\.me\/(proxy|socks)\?/i.test(p.url));

      const res = await apiRequest<{ bot: BotRecord }>(`/api/bots/${bot.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          shop_name: settingsForm.shop_name,
          description: settingsForm.description,
          language: settingsForm.language,
          admin_telegram_ids: adminIds,
          settings: {
            bot_mode: settingsForm.bot_mode,
            blueprint_id: settingsForm.blueprint_id.trim() || undefined,
            site_button_only: settingsForm.site_button_only || settingsForm.bot_mode === 'site_button_only',
            welcome_message: settingsForm.welcome_message,
            support_username: settingsForm.support_username,
            forced_channel: settingsForm.forced_channel,
            card_number: settingsForm.card_number,
            card_owner: settingsForm.card_owner,
            zarinpal_merchant: settingsForm.zarinpal_merchant.trim(),
            nowpayments_api_key: settingsForm.nowpayments_api_key.trim(),
            referral_bonus_toman: settingsForm.referral_bonus_toman,
            vpn_enabled: settingsForm.vpn_enabled,
            test_account_enabled: settingsForm.test_account_enabled,
            games_enabled: settingsForm.games_enabled,
            anon_chat_enabled: settingsForm.anon_chat_enabled,
            ai_chat_enabled: settingsForm.ai_chat_enabled,
            proxy_enabled: settingsForm.proxy_enabled,
            qr_enabled: settingsForm.qr_enabled,
            allow_builder_promo: settingsForm.allow_builder_promo,
            proxies: parsedProxies,
            maintenance_mode: settingsForm.maintenance_mode,
            website_url: settingsForm.website_url.trim(),
            extra_gb_price_toman: Number(settingsForm.extra_gb_price_toman) || 3000,
            tutorial_text: settingsForm.tutorial_text.trim(),
            rules_text: settingsForm.rules_text.trim(),
          },
        }),
      });
      onBotUpdated(res.bot);
      setNotice({ type: 'ok', text: 'تنظیمات ربات با موفقیت ذخیره شد.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات' });
    } finally {
      setBusy(false);
    }
  };

  const handleQuickToggleModule = async (
    key:
      | 'vpn_enabled'
      | 'test_account_enabled'
      | 'games_enabled'
      | 'anon_chat_enabled'
      | 'ai_chat_enabled'
      | 'proxy_enabled'
      | 'qr_enabled'
      | 'allow_builder_promo'
      | 'site_button_only'
      | 'maintenance_mode',
    nextVal: boolean
  ) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ bot: BotRecord }>(`/api/bots/${bot.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ settings: { [key]: nextVal } }),
      });
      onBotUpdated(res.bot);
      setNotice({ type: 'ok', text: 'وضعیت ماژول با موفقیت در ربات تلگرام اعمال شد.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در تغییر وضعیت ماژول' });
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustPoints = async (customerId: string, delta: number) => {
    setBusy(true);
    try {
      await apiRequest(`/api/bots/${bot.id}/customers/${customerId}`, {
        method: 'PATCH',
        body: JSON.stringify({ points_delta: delta }),
      });
      await loadWorkspaceData();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در تغییر سکه' });
    } finally {
      setBusy(false);
    }
  };

  const handleCheckOrderUsage = async (orderId: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{
        usage: { ok: boolean; used_gb: number; limit_gb: number; status: string; message?: string };
      }>(`/api/bots/${bot.id}/orders/${orderId}/usage`);
      setOrderUsageMap((prev) => ({ ...prev, [orderId]: res.usage }));
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در استعلام مصرف از پنل' });
    } finally {
      setBusy(false);
    }
  };

  const handleRenewOrder = async (orderId: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(`/api/bots/${bot.id}/orders/${orderId}/renew`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await loadWorkspaceData();
      setNotice({ type: 'ok', text: res.message || 'سرویس تمدید شد.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در تمدید سرویس' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddOrderVolume = async (orderId: string, addGb = 10) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(`/api/bots/${bot.id}/orders/${orderId}/add-volume`, {
        method: 'POST',
        body: JSON.stringify({ add_gb: addGb }),
      });
      await loadWorkspaceData();
      setNotice({ type: 'ok', text: res.message || `+${addGb} گیگابایت حجم اضافه شد.` });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در افزایش حجم' });
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeOrderSub = async (orderId: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(`/api/bots/${bot.id}/orders/${orderId}/revoke-sub`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await loadWorkspaceData();
      setNotice({ type: 'ok', text: res.message || 'لینک اشتراک تغییر یافت.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در تغییر لینک اشتراک' });
    } finally {
      setBusy(false);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    setBroadcastResult(null);
    try {
      const res = await apiRequest<{ ok: boolean; sent: number; failed: number; total: number }>(
        `/api/bots/${bot.id}/broadcast`,
        {
          method: 'POST',
          body: JSON.stringify({ message: broadcastMessage }),
        }
      );
      setBroadcastResult({ sent: res.sent, failed: res.failed, total: res.total });
      setBroadcastMessage('');
      setNotice({
        type: 'ok',
        text: `ارسال همگانی انجام شد: ${res.sent.toLocaleString('fa-IR')} پیام موفق از ${res.total.toLocaleString('fa-IR')} مشتری.`,
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ارسال پیام همگانی' });
    } finally {
      setBusy(false);
    }
  };

  const tabs: Array<{ id: TabId; label: string; icon: typeof Layers }> = [
    { id: 'overview', label: 'نمای کلی', icon: Layers },
    ...(hasVpnDomain || activeBotMode === 'vip_subscription'
      ? [{ id: 'panels' as const, label: 'پنل‌های VPN', icon: Server }]
      : []),
    ...(hasStoreDomain
      ? [
          { id: 'products' as const, label: 'محصولات', icon: Package },
          { id: 'orders' as const, label: 'سفارش‌ها و کانفیگ', icon: ShoppingBag },
          { id: 'payments' as const, label: 'رسیدها و کیف‌پول', icon: Wallet },
          { id: 'discounts' as const, label: 'کد تخفیف', icon: Tag },
        ]
      : []),
    { id: 'customers', label: 'مشتریان و نمایندگان', icon: Users },
    ...(hasGamesDomain ? [{ id: 'games' as const, label: 'بازی‌ها و امتیازات', icon: Gamepad2 }] : []),
    { id: 'tickets', label: 'تیکت‌ها', icon: MessageSquare },
    { id: 'broadcast', label: 'ارسال همگانی', icon: Send },
    { id: 'settings', label: 'ماژول‌ها و تنظیمات', icon: Settings },
  ];

  useEffect(() => {
    if (!tabs.some((t) => t.id === tab)) {
      setTab('overview');
    }
  }, [activeBotMode, tab]);

  return (
    <div className="space-y-6">
      {/* Top Bot Header */}
      <div className="pomp-glass-card pomp-glass-card-purple rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
            <button onClick={onBack} className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-xs font-medium">
              بازگشت به لیست ربات‌ها
            </button>
            <span aria-hidden="true">/</span>
            <span className="font-mono text-cyan-300" dir="ltr">@{bot.bot_username}</span>
            <span aria-hidden="true">·</span>
            <span>شناسه تلگرام: <span className="font-mono tabular-nums">{bot.telegram_bot_id}</span></span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-bold text-white">{bot.shop_name}</h2>
            <BotConnectionBadge
              health={bot.connection_health}
              fallbackStatus={bot.status}
              isLivePolling={bot.is_live_polling}
            />
          </div>
          <p className="text-sm text-slate-400">
            وضعیت اجرا:{' '}
            <span className="text-emerald-400 font-medium">
              🟢 روشن دائمی ۲۴/۷ (قفل ضدخاموشی فعال)
            </span>
            {bot.connection_health?.last_error && (
              <span className="mr-2 text-xs text-rose-300">· وضعیت شبکه: {bot.connection_health.last_error}</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {bot.settings.website_url && (
            <a
              href={bot.settings.website_url}
              target="_blank"
              rel="noreferrer"
              className="pomp-glass-btn pomp-glass-btn-cyan px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-4 h-4" />
              سایت اختصاصی ربات
            </a>
          )}
          <a
            href={`https://t.me/${bot.bot_username}`}
            target="_blank"
            rel="noreferrer"
            className="pomp-glass-btn pomp-glass-btn-violet px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-4 h-4" />
            باز کردن در تلگرام
          </a>

          <button
            type="button"
            disabled={busy}
            title="حالت ۲۴/۷ دائمی فعال است: این ربات هرگز خاموش نمی‌شود"
            onClick={() => void toggleBotState('start')}
            className="pomp-glass-btn pomp-glass-btn-success px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            قفل ۲۴/۷ (روشن دائمی)
          </button>

          <button
            type="button"
            title="ربات تحت بیمه و حفظ اطلاعات دائمی پمپ‌نت قرار دارد و هرگز حذف نمی‌شود"
            onClick={() =>
              setNotice({
                type: 'ok',
                text: '🛡 قفل ضدحذف دائمی فعال است: اطلاعات این ربات برای همیشه محفوظ و در تلگرام آنلاین می‌ماند.',
              })
            }
            className="pomp-glass-btn pomp-glass-btn-cyan px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Shield className="w-4 h-4 text-cyan-400" />
            ضدحذف دائمی
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`p-4 rounded-xl border backdrop-blur-md text-sm flex items-center gap-3 ${
            notice.type === 'ok'
              ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
              : 'bg-rose-500/12 border-rose-500/35 text-rose-200'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <XCircle className="w-5 h-5 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Workspace Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-white/10">
        {tabs.map((t, idx) => {
          const Icon = t.icon;
          const active = tab === t.id;
          const activeColor = ['pomp-glass-btn-purple', 'pomp-glass-btn-cyan', 'pomp-glass-btn-success', 'pomp-glass-btn-gold', 'pomp-glass-btn-violet', 'pomp-glass-btn-orange'][idx % 6];
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`pomp-glass-btn px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                active ? activeColor : 'text-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {[
              { label: 'مشتریان ربات', value: customers.length.toLocaleString('fa-IR'), cls: 'pomp-glass-card-purple' },
              { label: 'سفارش‌ها و سرویس‌ها', value: orders.length.toLocaleString('fa-IR'), cls: 'pomp-glass-card-cyan' },
              { label: 'پنل‌های متصل', value: panels.length.toLocaleString('fa-IR'), cls: 'pomp-glass-card-gold' },
              {
                label: 'مجموع فروش (تومان)',
                value: orders.reduce((s, o) => s + (o.price_toman || 0), 0).toLocaleString('fa-IR'),
                cls: 'pomp-glass-card-emerald',
              },
            ].map((stat) => (
              <div key={stat.label} className={`pomp-glass-card ${stat.cls} rounded-2xl p-5`}>
                <div className="text-xs text-slate-300 mb-2">{stat.label}</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-white">{stat.value}</div>
              </div>
            ))}
          </div>

          <BotFatherMiniAppSyncCard
            mode="child"
            botId={bot.id}
            botUsername={bot.bot_username}
            authToken={getAuthToken() || undefined}
            onToast={(msg) => setNotice({ type: 'ok', text: msg })}
          />

          <div className="pomp-glass-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-white">کنترل سریع ماژول‌ها و دکمه‌های داخل ربات</h3>
                <p className="text-xs text-slate-400 mt-1">
                  هر ماژولی را روشن یا خاموش کنید، دکمه مربوط به آن فوراً در منوی ربات تلگرام اضافه یا حذف می‌شود.
                </p>
              </div>
              <span className="text-xs font-mono text-sky-400">
                {bot.settings.forced_channel ? `جوین اجباری: ${bot.settings.forced_channel}` : 'جوین اجباری: غیرفعال'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                ...(hasStoreDomain
                  ? [
                      {
                        key: 'vpn_enabled' as const,
                        label: 'فروشگاه و خرید اشتراک',
                        active: bot.settings.vpn_enabled !== false,
                      },
                    ]
                  : []),
                ...(hasVpnDomain
                  ? [
                      {
                        key: 'test_account_enabled' as const,
                        label: 'سرویس تست رایگان',
                        active: bot.settings.test_account_enabled !== false,
                      },
                    ]
                  : []),
                ...(hasProxyDomain
                  ? [
                      {
                        key: 'proxy_enabled' as const,
                        label: 'پروکسی MTProto / SOCKS5',
                        active: bot.settings.proxy_enabled !== false,
                      },
                    ]
                  : []),
                ...(hasQrDomain
                  ? [
                      {
                        key: 'qr_enabled' as const,
                        label: 'ابزار ساخت QR کد',
                        active: resolveQrDefault(bot),
                      },
                    ]
                  : []),
                ...(hasGamesDomain
                  ? [
                      {
                        key: 'games_enabled' as const,
                        label: 'مرکز بازی و سرگرمی و سکه',
                        active: bot.settings.games_enabled !== false,
                      },
                    ]
                  : []),
                ...(hasAnonDomain
                  ? [
                      {
                        key: 'anon_chat_enabled' as const,
                        label: 'پیام و لینک ناشناس اختصاصی',
                        active: bot.settings.anon_chat_enabled !== false,
                      },
                    ]
                  : []),
                ...(hasAiDomain
                  ? [
                      {
                        key: 'ai_chat_enabled' as const,
                        label: 'گفتگوی هوش مصنوعی',
                        active: Boolean(bot.settings.ai_chat_enabled),
                      },
                    ]
                  : []),
                ...(activeBotMode === 'all_in_one'
                  ? [
                      {
                        key: 'allow_builder_promo' as const,
                        label: 'دکمه تبلیغ ساخت ربات رایگان برای مشتریان',
                        active: Boolean(bot.settings.allow_builder_promo),
                      },
                    ]
                  : []),
                {
                  key: 'site_button_only' as const,
                  label: 'حالت «فقط دکمه ورود به سایت» (مخفی کردن سایر منوها)',
                  active: Boolean(bot.settings.site_button_only || bot.settings.bot_mode === 'site_button_only'),
                },
                {
                  key: 'maintenance_mode' as const,
                  label: 'حالت تعمیرات ربات',
                  active: Boolean(bot.settings.maintenance_mode),
                },
              ].map((mod) => (
                <div
                  key={mod.key}
                  className="p-3.5 rounded-xl bg-black/40 border border-white/10 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-medium text-white">{mod.label}</div>
                    <div className={`text-xs mt-0.5 ${mod.active ? 'text-emerald-400' : 'text-slate-500'}`}>
                      {mod.active ? 'فعال در منوی ربات' : 'غیرفعال'}
                    </div>
                  </div>
                  <button
                    disabled={busy}
                    onClick={() => void handleQuickToggleModule(mod.key, !mod.active)}
                    className={`pomp-glass-btn px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                      mod.active ? 'pomp-glass-btn-success' : 'pomp-glass-btn-orange'
                    }`}
                  >
                    {mod.active ? 'روشن' : 'خاموش'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: VPN PANELS */}
      {tab === 'panels' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={(e) => void handleAddPanel(e)} className="pomp-glass-card rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-semibold text-white">اتصال پنل VPN واقعی</h3>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">نام نمایشی پنل</label>
              <input
                required
                value={panelForm.name_panel}
                onChange={(e) => setPanelForm({ ...panelForm, name_panel: e.target.value })}
                placeholder="مثال: سرور آلمان ۱"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">نوع پنل</label>
              <select
                value={panelForm.panel_type}
                onChange={(e) => setPanelForm({ ...panelForm, panel_type: e.target.value as typeof panelForm.panel_type })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white focus:border-violet-500 focus:outline-none"
              >
                <option value="marzban">Marzban</option>
                <option value="xui">3x-ui (X-UI)</option>
                <option value="pasarguard">PasarGuard</option>
                <option value="remnawave">Remnawave</option>
                <option value="marzneshin">Marzneshin</option>
                <option value="hiddify">Hiddify Manager</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">آدرس URL پنل</label>
              <input
                required
                dir="ltr"
                value={panelForm.url_panel}
                onChange={(e) => setPanelForm({ ...panelForm, url_panel: e.target.value })}
                placeholder="https://panel.yourdomain.com:2053"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
            {panelForm.panel_type !== 'remnawave' && panelForm.panel_type !== 'hiddify' && (
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">نام کاربری ادمین پنل</label>
                <input
                  dir="ltr"
                  value={panelForm.username_panel}
                  onChange={(e) => setPanelForm({ ...panelForm, username_panel: e.target.value })}
                  placeholder="admin"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white focus:border-violet-500 focus:outline-none"
                />
              </div>
            )}
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                {panelForm.panel_type === 'remnawave' || panelForm.panel_type === 'hiddify'
                  ? 'Bearer / Admin API Key'
                  : 'رمز عبور / API Key'}
              </label>
              <input
                required
                type="password"
                dir="ltr"
                value={panelForm.secret}
                onChange={(e) => setPanelForm({ ...panelForm, secret: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
            {panelForm.panel_type === 'xui' && (
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">شناسه Inbound پیش‌فرض</label>
                <input
                  dir="ltr"
                  value={panelForm.inbound_id}
                  onChange={(e) => setPanelForm({ ...panelForm, inbound_id: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
                />
              </div>
            )}
            <button
              disabled={busy}
              type="submit"
              className="pomp-glass-btn pomp-glass-btn-success w-full py-2.5 px-4 rounded-xl text-sm font-semibold"
            >
              ذخیره پنل (رمزنگاری AES-256)
            </button>
          </form>

          <div className="lg:col-span-2 pomp-glass-card rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-semibold text-white">پنل‌های ثبت‌شده ({panels.length})</h3>
            {panels.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">هنوز پنل VPN متصل نشده است.</p>
            ) : (
              <div className="divide-y divide-white/10">
                {panels.map((p) => (
                  <div key={p.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="font-medium text-white">
                        {p.name_panel} <span className="text-xs text-sky-400 font-mono">({p.panel_type})</span>
                      </div>
                      <div className="text-xs font-mono text-slate-400" dir="ltr">{p.url_panel}</div>
                      {p.last_check_message && (
                        <div className={`text-xs ${p.last_check_status === 'connected' ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {p.last_check_message}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        disabled={busy}
                        onClick={() => void handleTestPanel(p.id)}
                        className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-xs font-semibold"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        تست اتصال واقعی
                      </button>
                      <button
                        onClick={async () => {
                          await apiRequest(`/api/bots/${bot.id}/panels/${p.id}`, { method: 'DELETE' });
                          await loadWorkspaceData();
                        }}
                        className="pomp-glass-btn pomp-glass-btn-danger p-2 rounded-xl"
                        aria-label="حذف پنل"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: PRODUCTS */}
      {tab === 'products' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={(e) => void handleAddProduct(e)} className="pomp-glass-card rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-semibold text-white">افزودن محصول / پلن</h3>
            <div>
              <label className="block text-xs text-slate-400 mb-1">نام پلن</label>
              <input
                required
                value={productForm.name_product}
                onChange={(e) => setProductForm({ ...productForm, name_product: e.target.value })}
                placeholder="مثال: اشتراک ۳۰ گیگ یک‌ماهه"
                className="w-full px-3.5 py-2 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">پنل ارائه‌دهنده</label>
              <select
                value={productForm.panel_id}
                onChange={(e) => setProductForm({ ...productForm, panel_id: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
              >
                <option value="">بدون اتصال پنل</option>
                {panels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name_panel} ({p.panel_type})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">حجم (GB)</label>
                <input
                  type="number"
                  min={1}
                  value={productForm.volume_gb}
                  onChange={(e) => setProductForm({ ...productForm, volume_gb: Number(e.target.value) })}
                  className="w-full px-2.5 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">مدت (روز)</label>
                <input
                  type="number"
                  min={1}
                  value={productForm.duration_days}
                  onChange={(e) => setProductForm({ ...productForm, duration_days: Number(e.target.value) })}
                  className="w-full px-2.5 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">قیمت (تومان)</label>
                <input
                  type="number"
                  min={0}
                  value={productForm.price_toman}
                  onChange={(e) => setProductForm({ ...productForm, price_toman: Number(e.target.value) })}
                  className="w-full px-2.5 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={productForm.is_test_account}
                onChange={(e) => setProductForm({ ...productForm, is_test_account: e.target.checked })}
                className="rounded border-white/20 bg-black/40"
              />
              ثبت به‌عنوان سرویس تست رایگان
            </label>
            <button type="submit" disabled={busy} className="pomp-glass-btn pomp-glass-btn-success w-full py-2.5 rounded-xl text-sm font-semibold">
              <Plus className="w-4 h-4" />
              افزودن محصول
            </button>
          </form>

          <div className="lg:col-span-2 pomp-glass-card rounded-2xl p-5 overflow-x-auto">
            <h3 className="text-base font-semibold text-white mb-4">لیست محصولات ({products.length})</h3>
            {products.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">هنوز محصولی اضافه نشده است.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-xs text-slate-400 border-b border-white/10">
                  <tr>
                    <th className="py-2 text-right">نام پلن</th>
                    <th className="py-2 text-right">پنل</th>
                    <th className="py-2 text-right">حجم / مدت</th>
                    <th className="py-2 text-right">قیمت</th>
                    <th className="py-2 text-left">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {products.map((pr) => (
                    <tr key={pr.id}>
                      <td className="py-3 text-white font-medium">
                        {pr.name_product}
                        {pr.is_test_account === 1 && <span className="text-xs text-sky-400 mr-2">(تست)</span>}
                      </td>
                      <td className="py-3 text-slate-400">{pr.name_panel || 'متصل‌نشده'}</td>
                      <td className="py-3 font-mono tabular-nums text-slate-300">
                        {pr.volume_gb}GB / {pr.duration_days}d
                      </td>
                      <td className="py-3 font-mono tabular-nums text-emerald-400">
                        {pr.price_toman.toLocaleString('fa-IR')} تومان
                      </td>
                      <td className="py-3 text-left">
                        <button
                          onClick={async () => {
                            await apiRequest(`/api/bots/${bot.id}/products/${pr.id}`, { method: 'DELETE' });
                            await loadWorkspaceData();
                          }}
                          className="pomp-glass-btn pomp-glass-btn-danger p-1.5 rounded-xl"
                          aria-label="حذف محصول"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB: CUSTOMERS & RESELLERS */}
      {tab === 'customers' && (
        <div className="pomp-glass-card rounded-2xl p-5 overflow-x-auto">
          <h3 className="text-base font-semibold text-white mb-4">مشتریان و نمایندگان ربات ({customers.length})</h3>
          {customers.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">هنوز کاربری ربات شما را استارت نکرده است.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-400 border-b border-white/10">
                <tr>
                  <th className="py-2 text-right">نام / آیدی تلگرام</th>
                  <th className="py-2 text-right">کیف پول</th>
                  {hasGamesDomain && <th className="py-2 text-right">سکه‌های بازی</th>}
                  <th className="py-2 text-right">نمایندگی</th>
                  <th className="py-2 text-right">وضعیت</th>
                  <th className="py-2 text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3">
                      <div className="text-white">{c.first_name || 'کاربر'}</div>
                      <div className="text-xs font-mono text-slate-400">
                        {c.telegram_id} {c.username ? `· @${c.username}` : ''}
                      </div>
                    </td>
                    <td className="py-3 font-mono tabular-nums text-emerald-400">
                      {c.balance_toman.toLocaleString('fa-IR')} تومان
                    </td>
                    {hasGamesDomain && (
                      <td className="py-3 font-mono tabular-nums text-amber-300">
                        {(c.points || 0).toLocaleString('fa-IR')} سکه
                      </td>
                    )}
                    <td className="py-3 text-slate-300">
                      {c.is_agent ? `نماینده (${c.agent_discount_pct}% تخفیف)` : 'کاربر عادی'}
                    </td>
                    <td className="py-3">
                      <span className={c.status === 'active' ? 'text-emerald-400' : 'text-rose-400'}>
                        {c.status === 'active' ? 'فعال' : 'مسدود'}
                      </span>
                    </td>
                    <td className="py-3 text-left space-x-2 space-x-reverse whitespace-nowrap">
                      <button
                        onClick={async () => {
                          await apiRequest(`/api/bots/${bot.id}/customers/${c.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ balance_delta_toman: 50000 }),
                          });
                          await loadWorkspaceData();
                        }}
                        className="pomp-glass-btn pomp-glass-btn-success px-2.5 py-1 rounded-xl text-xs font-medium"
                      >
                        +۵۰,۰۰۰ تومان
                      </button>
                      <button
                        onClick={async () => {
                          await apiRequest(`/api/bots/${bot.id}/customers/${c.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ is_agent: !c.is_agent, agent_discount_pct: !c.is_agent ? 20 : 0 }),
                          });
                          await loadWorkspaceData();
                        }}
                        className="pomp-glass-btn pomp-glass-btn-violet px-2.5 py-1 rounded-xl text-xs font-medium"
                      >
                        {c.is_agent ? 'لغو نمایندگی' : 'نماینده (۲۰٪)'}
                      </button>
                      <button
                        onClick={async () => {
                          await apiRequest(`/api/bots/${bot.id}/customers/${c.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: c.status === 'active' ? 'banned' : 'active' }),
                          });
                          await loadWorkspaceData();
                        }}
                        className={`pomp-glass-btn px-2.5 py-1 rounded-xl text-xs font-medium ${
                          c.status === 'active' ? 'pomp-glass-btn-danger' : 'pomp-glass-btn-success'
                        }`}
                      >
                        {c.status === 'active' ? 'مسدود' : 'رفع مسدودی'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB: GAMES & LEADERBOARD */}
      {tab === 'games' && (
        <div className="space-y-6">
          <div className="pomp-glass-card pomp-glass-card-gold rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2">
              <h3 className="text-base font-semibold text-white">مرکز بازی‌ها، رقابت و امتیاز کاربران ربات</h3>
              <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">
                بازی‌های فعال داخل ربات: دوز ۳×۳ آنلاین با ربات (+۳۰۰ سکه)، سنگ کاغذ قیچی (+۱۵۰ سکه)، اسلات شانس تلگرام، تاس شانس واقعی، کوییز هوش (+۱۲۰ سکه)، حدس عدد (+۲۰۰ سکه)، جایزه روزانه (+۱۰۰ سکه) و تبدیل هر ۱۰۰ سکه به ۱,۰۰۰ تومان کیف پول.
              </p>
            </div>
            <button
              disabled={busy}
              onClick={() => void handleQuickToggleModule('games_enabled', !(bot.settings.games_enabled !== false))}
              className={`pomp-glass-btn px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                bot.settings.games_enabled !== false ? 'pomp-glass-btn-success' : 'pomp-glass-btn-orange'
              }`}
            >
              {bot.settings.games_enabled !== false ? 'بخش بازی داخل ربات روشن است (خاموش کردن)' : 'بخش بازی خاموش است (روشن کردن)'}
            </button>
          </div>

          <div className="pomp-glass-card rounded-2xl p-5 overflow-x-auto">
            <h3 className="text-base font-semibold text-white mb-4">جدول رده‌بندی امتیاز بازیکنان ({customers.length})</h3>
            {customers.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">هنوز بازیکنی در ربات ثبت نشده است.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-xs text-slate-400 border-b border-white/10">
                  <tr>
                    <th className="py-2 text-right">رتبه</th>
                    <th className="py-2 text-right">بازیکن / آیدی تلگرام</th>
                    <th className="py-2 text-right">سکه و امتیاز</th>
                    <th className="py-2 text-right">موجودی کیف پول</th>
                    <th className="py-2 text-left">تنظیم امتیاز</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {[...customers]
                    .sort((a, b) => (b.points || 0) - (a.points || 0))
                    .map((c, idx) => (
                      <tr key={c.id}>
                        <td className="py-3 font-mono tabular-nums text-slate-300">{idx + 1}</td>
                        <td className="py-3">
                          <div className="text-white font-medium">{c.first_name || 'بازیکن'}</div>
                          <div className="text-xs font-mono text-slate-400">
                            {c.telegram_id} {c.username ? `· @${c.username}` : ''}
                          </div>
                        </td>
                        <td className="py-3 font-mono tabular-nums text-amber-300 font-semibold">
                          {(c.points || 0).toLocaleString('fa-IR')} سکه
                        </td>
                        <td className="py-3 font-mono tabular-nums text-emerald-400">
                          {c.balance_toman.toLocaleString('fa-IR')} تومان
                        </td>
                        <td className="py-3 text-left space-x-2 space-x-reverse whitespace-nowrap">
                          <button
                            disabled={busy}
                            onClick={() => void handleAdjustPoints(c.id, 100)}
                            className="pomp-glass-btn pomp-glass-btn-success px-2.5 py-1 rounded-xl text-xs font-medium"
                          >
                            +۱۰۰ سکه
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => void handleAdjustPoints(c.id, -100)}
                            className="pomp-glass-btn pomp-glass-btn-danger px-2.5 py-1 rounded-xl text-xs font-medium"
                          >
                            -۱۰۰ سکه
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB: ORDERS & MANUAL PROVISION */}
      {tab === 'orders' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={(e) => void handleCreateManualOrder(e)} className="pomp-glass-card rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-semibold text-white">ساخت دستی سرویس روی پنل</h3>
            <div>
              <label className="block text-xs text-slate-400 mb-1">شناسه تلگرام مشتری</label>
              <input
                required
                dir="ltr"
                value={manualOrderForm.customer_telegram_id}
                onChange={(e) => setManualOrderForm({ ...manualOrderForm, customer_telegram_id: e.target.value })}
                placeholder="123456789"
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">محصول</label>
              <select
                required
                value={manualOrderForm.product_id}
                onChange={(e) => setManualOrderForm({ ...manualOrderForm, product_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
              >
                <option value="">انتخاب محصول...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name_product}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">نام کاربری VPN (اختیاری)</label>
              <input
                dir="ltr"
                value={manualOrderForm.vpn_username}
                onChange={(e) => setManualOrderForm({ ...manualOrderForm, vpn_username: e.target.value })}
                placeholder="auto"
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
            </div>
            <button type="submit" disabled={busy} className="pomp-glass-btn pomp-glass-btn-purple w-full py-2.5 rounded-xl text-sm font-semibold">
              ساخت کانفیگ واقعی در پنل
            </button>
          </form>

          <div className="lg:col-span-2 pomp-glass-card rounded-2xl p-5 overflow-x-auto">
            <h3 className="text-base font-semibold text-white mb-4">سفارش‌ها ({orders.length})</h3>
            {orders.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">سفارشی ثبت نشده است.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-xs text-slate-400 border-b border-white/10">
                  <tr>
                    <th className="py-2 text-right">نام کاربری VPN</th>
                    <th className="py-2 text-right">مشتری</th>
                    <th className="py-2 text-right">حجم / مبلغ</th>
                    <th className="py-2 text-right">لینک اشتراک و مصرف</th>
                    <th className="py-2 text-left">عملیات پنل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {orders.map((o) => {
                    const usage = orderUsageMap[o.id];
                    return (
                      <tr key={o.id}>
                        <td className="py-3 font-mono text-white">{o.vpn_username}</td>
                        <td className="py-3 font-mono text-xs text-slate-400">{o.customer_telegram_id}</td>
                        <td className="py-3 font-mono tabular-nums text-slate-300">
                          {o.volume_gb}GB · {o.price_toman.toLocaleString('fa-IR')} ت
                        </td>
                        <td className="py-3 text-xs max-w-[220px]">
                          <div className="font-mono text-sky-400 truncate" dir="ltr">
                            {o.subscription_url || '—'}
                          </div>
                          {usage && (
                            <div className="text-emerald-400 font-mono tabular-nums mt-0.5">
                              {usage.used_gb}GB / {usage.limit_gb}GB ({usage.status})
                            </div>
                          )}
                        </td>
                        <td className="py-3 text-left space-x-1.5 space-x-reverse whitespace-nowrap">
                          <button
                            disabled={busy}
                            onClick={() => void handleCheckOrderUsage(o.id)}
                            className="pomp-glass-btn pomp-glass-btn-cyan px-2.5 py-1 rounded-xl text-xs font-medium"
                          >
                            <Activity className="w-3.5 h-3.5" />
                            مصرف
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => void handleAddOrderVolume(o.id, 10)}
                            className="pomp-glass-btn pomp-glass-btn-violet px-2.5 py-1 rounded-xl text-xs font-medium"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            ۱۰GB+
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => void handleRenewOrder(o.id)}
                            className="pomp-glass-btn pomp-glass-btn-success px-2.5 py-1 rounded-xl text-xs font-medium"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            تمدید
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => void handleRevokeOrderSub(o.id)}
                            className="pomp-glass-btn pomp-glass-btn-gold px-2.5 py-1 rounded-xl text-xs font-medium"
                          >
                            تغییر لینک
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB: PAYMENTS */}
      {tab === 'payments' && (
        <div className="pomp-glass-card rounded-2xl p-5">
          <h3 className="text-base font-semibold text-white mb-4">رسیدهای واریز و شارژ کیف‌پول ({payments.length})</h3>
          {payments.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">رسیدی ثبت نشده است.</p>
          ) : (
            <div className="divide-y divide-white/10">
              {payments.map((p) => (
                <div key={p.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm text-white font-medium">
                      مبلغ: <span className="font-mono tabular-nums text-emerald-400">{p.amount_toman.toLocaleString('fa-IR')} تومان</span>
                      <span className="text-xs text-slate-400 mr-3">کاربر: {p.customer_telegram_id}</span>
                    </div>
                    <div className="text-xs text-slate-400 mt-1">{p.receipt_note}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {p.status === 'pending' ? (
                      <>
                        <button
                          onClick={async () => {
                            await apiRequest(`/api/bots/${bot.id}/payments/${p.id}/review`, {
                              method: 'POST',
                              body: JSON.stringify({ action: 'approve' }),
                            });
                            await loadWorkspaceData();
                          }}
                          className="pomp-glass-btn pomp-glass-btn-success px-3 py-1.5 rounded-xl text-xs font-semibold"
                        >
                          تایید و شارژ
                        </button>
                        <button
                          onClick={async () => {
                            await apiRequest(`/api/bots/${bot.id}/payments/${p.id}/review`, {
                              method: 'POST',
                              body: JSON.stringify({ action: 'reject' }),
                            });
                            await loadWorkspaceData();
                          }}
                          className="pomp-glass-btn pomp-glass-btn-danger px-3 py-1.5 rounded-xl text-xs font-semibold"
                        >
                          رد رسید
                        </button>
                      </>
                    ) : (
                      <span className={p.status === 'approved' ? 'text-xs text-emerald-400' : 'text-xs text-rose-400'}>
                        {p.status === 'approved' ? 'تایید شده' : 'رد شده'}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: DISCOUNTS */}
      {tab === 'discounts' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest(`/api/bots/${bot.id}/discounts`, {
                method: 'POST',
                body: JSON.stringify(discountForm),
              });
              setDiscountForm({ code: '', discount_percent: 15, max_uses: 50 });
              await loadWorkspaceData();
            }}
            className="pomp-glass-card rounded-2xl p-5 space-y-4"
          >
            <h3 className="text-base font-semibold text-white">ساخت کد تخفیف</h3>
            <input
              required
              dir="ltr"
              value={discountForm.code}
              onChange={(e) => setDiscountForm({ ...discountForm, code: e.target.value.toUpperCase() })}
              placeholder="POMPNET20"
              className="w-full px-3.5 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={1}
                max={100}
                value={discountForm.discount_percent}
                onChange={(e) => setDiscountForm({ ...discountForm, discount_percent: Number(e.target.value) })}
                placeholder="درصد"
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
              <input
                type="number"
                min={1}
                value={discountForm.max_uses}
                onChange={(e) => setDiscountForm({ ...discountForm, max_uses: Number(e.target.value) })}
                placeholder="تعداد مجاز"
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
            </div>
            <button type="submit" className="pomp-glass-btn pomp-glass-btn-gold w-full py-2.5 rounded-xl text-sm font-semibold">
              ایجاد کد تخفیف
            </button>
          </form>

          <div className="lg:col-span-2 pomp-glass-card rounded-2xl p-5">
            <h3 className="text-base font-semibold text-white mb-4">کدهای تخفیف فعال</h3>
            {discounts.length === 0 ? (
              <p className="text-sm text-slate-400">کد تخفیفی تعریف نشده است.</p>
            ) : (
              <div className="divide-y divide-white/10">
                {discounts.map((d) => (
                  <div key={d.id} className="py-3 flex items-center justify-between">
                    <div className="font-mono text-sm text-white">
                      {d.code} <span className="text-sky-400 mr-2">{d.discount_percent}%</span>
                      <span className="text-xs text-slate-400 mr-2">
                        ({d.used_count}/{d.max_uses})
                      </span>
                    </div>
                    <button
                      onClick={async () => {
                        await apiRequest(`/api/bots/${bot.id}/discounts/${d.id}`, { method: 'DELETE' });
                        await loadWorkspaceData();
                      }}
                      className="pomp-glass-btn pomp-glass-btn-danger p-1.5 rounded-xl"
                      aria-label="حذف کد تخفیف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: TICKETS */}
      {tab === 'tickets' && (
        <div className="pomp-glass-card rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-semibold text-white">تیکت‌های مشتریان ({tickets.length})</h3>
          {tickets.length === 0 ? (
            <p className="text-sm text-slate-400">تیکتی ثبت نشده است.</p>
          ) : (
            <div className="space-y-4">
              {tickets.map((t) => {
                const msgs = JSON.parse(t.messages_json || '[]') as Array<{ sender: string; text: string }>;
                return (
                  <div key={t.id} className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>مشتری: {t.customer_telegram_id || 'نامشخص'} · موضوع: {t.subject}</span>
                      <span className={t.status === 'closed' ? 'text-slate-500' : 'text-amber-400'}>{t.status}</span>
                    </div>
                    <div className="space-y-1.5 text-sm">
                      {msgs.map((m, i) => (
                        <div key={i} className={m.sender === 'admin' ? 'text-sky-300' : 'text-slate-200'}>
                          <span className="text-xs text-slate-500 ml-1">{m.sender === 'admin' ? 'مدیر:' : 'کاربر:'}</span>
                          {m.text}
                        </div>
                      ))}
                    </div>
                    {t.status !== 'closed' && (
                      <div className="flex flex-wrap gap-2">
                        <input
                          value={replyText[t.id] || ''}
                          onChange={(e) => setReplyText({ ...replyText, [t.id]: e.target.value })}
                          placeholder="پاسخ خود را بنویسید (به تلگرام مشتری ارسال می‌شود)..."
                          className="flex-1 min-w-[220px] px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
                        />
                        <button
                          disabled={busy || !(replyText[t.id] || '').trim()}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await apiRequest(`/api/bots/${bot.id}/tickets/${t.id}/reply`, {
                                method: 'POST',
                                body: JSON.stringify({ message: replyText[t.id], close: false }),
                              });
                              setReplyText((prev) => ({ ...prev, [t.id]: '' }));
                              await loadWorkspaceData();
                              setNotice({ type: 'ok', text: 'پاسخ پشتیبانی ارسال شد.' });
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="pomp-glass-btn pomp-glass-btn-cyan px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
                        >
                          ارسال پاسخ
                        </button>
                        <button
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await apiRequest(`/api/bots/${bot.id}/tickets/${t.id}/reply`, {
                                method: 'POST',
                                body: JSON.stringify({ message: replyText[t.id], close: true }),
                              });
                              setReplyText((prev) => ({ ...prev, [t.id]: '' }));
                              await loadWorkspaceData();
                              setNotice({ type: 'ok', text: 'پاسخ ارسال و تیکت بسته شد.' });
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="pomp-glass-btn pomp-glass-btn-purple px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
                        >
                          ارسال و بستن
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB: BROADCAST */}
      {tab === 'broadcast' && (
        <form onSubmit={(e) => void handleSendBroadcast(e)} className="pomp-glass-card rounded-2xl p-6 space-y-4 max-w-3xl">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-white">ارسال پیام همگانی به مشتریان ربات</h3>
            <p className="text-xs text-slate-400">
              این پیام به تمام مشتریان فعال ربات (@{bot.bot_username}) که در حال حاضر{' '}
              <span className="font-mono tabular-nums text-white">{customers.filter((c) => c.status === 'active').length}</span>{' '}
              نفر هستند مستقیماً در تلگرام ارسال می‌شود.
            </p>
          </div>
          <textarea
            required
            rows={5}
            value={broadcastMessage}
            onChange={(e) => setBroadcastMessage(e.target.value)}
            placeholder="متن اطلاعیه، کد تخفیف جدید یا پیام عمومی خود را بنویسید..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white focus:border-violet-500 focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="submit"
              disabled={busy || !broadcastMessage.trim()}
              className="pomp-glass-btn pomp-glass-btn-purple px-6 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              ارسال همگانی در تلگرام
            </button>
            {broadcastResult && (
              <div className="text-xs text-emerald-400 font-mono tabular-nums">
                موفق: {broadcastResult.sent} · ناموفق: {broadcastResult.failed} · کل: {broadcastResult.total}
              </div>
            )}
          </div>
        </form>
      )}

      {/* TAB: SETTINGS */}
      {tab === 'settings' && (
        <form onSubmit={(e) => void handleSaveSettings(e)} className="pomp-glass-card rounded-2xl p-6 space-y-4 max-w-3xl">
          <h3 className="text-base font-semibold text-white">تنظیمات، قالب و ماژول‌های اختصاصی ربات</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">نام ربات / فروشگاه</label>
              <input
                value={settingsForm.shop_name}
                onChange={(e) => setSettingsForm({ ...settingsForm, shop_name: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">نوع / قالب ربات</label>
              <select
                value={settingsForm.bot_mode}
                onChange={(e) => {
                  const nextMode = e.target.value as BotModeId;
                  const found = BOT_MODE_PRESETS.find((p) => p.id === nextMode);
                  setSettingsForm((prev) => ({
                    ...prev,
                    bot_mode: nextMode,
                    site_button_only: nextMode === 'site_button_only' ? true : prev.site_button_only,
                    ...(found ? found.preset : {}),
                  }));
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
              >
                {BOT_MODE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">زبان</label>
              <select
                value={settingsForm.language}
                onChange={(e) => setSettingsForm({ ...settingsForm, language: e.target.value as 'fa' | 'en' })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
              >
                <option value="fa">فارسی</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>
          <BlueprintCatalogPicker
            compact
            selectedBlueprintId={settingsForm.blueprint_id}
            onSelectBlueprint={(item: CatalogBlueprintItem) => {
              const bpPreset = BOT_MODE_PRESETS.find((p) => p.id === 'blueprint_specialist')?.preset;
              setSettingsForm((prev) => ({
                ...prev,
                bot_mode: 'blueprint_specialist',
                blueprint_id: item.id,
                ...(bpPreset || {}),
              }));
            }}
            onClearBlueprint={() =>
              setSettingsForm((prev) => ({
                ...prev,
                blueprint_id: '',
              }))
            }
          />
          <label className="flex items-center gap-2.5 text-sm text-sky-200 cursor-pointer p-3 rounded-xl bg-sky-500/10 border border-sky-500/25">
            <input
              type="checkbox"
              checked={settingsForm.site_button_only || settingsForm.bot_mode === 'site_button_only'}
              onChange={(e) => setSettingsForm({ ...settingsForm, site_button_only: e.target.checked })}
              className="rounded border-white/20 bg-black/40"
            />
            فقط دکمه ورود به سایت (نمایش فقط دکمه شیشه‌ای رنگی ورود فوری به سایت در ربات تلگرام)
          </label>
          <div>
            <label className="block text-xs text-slate-400 mb-1">پیام خوشامدگویی (/start)</label>
            <textarea
              rows={4}
              value={settingsForm.welcome_message}
              onChange={(e) => setSettingsForm({ ...settingsForm, welcome_message: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
            />
          </div>
          <div className="p-4 rounded-xl bg-sky-500/5 border border-sky-500/25 space-y-2">
            <label className="block text-xs font-semibold text-sky-300">آدرس سایت اختصاصی ربات (اختیاری)</label>
            <input
              dir="ltr"
              type="url"
              value={settingsForm.website_url}
              onChange={(e) => setSettingsForm({ ...settingsForm, website_url: e.target.value })}
              placeholder="https://yourdomain.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-sm font-mono text-white focus:border-sky-500 focus:outline-none"
            />
            <p className="text-[11px] text-slate-400 leading-relaxed">
              با وارد کردن آدرس سایت، یک دکمه شیشه‌ای رنگی «🌐 ورود به سایت اختصاصی ما» به منوی اصلی ربات اضافه می‌شود و کاربران را مستقیماً به این وب‌سایت هدایت می‌کند.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">شماره کارت (جهت شارژ کیف پول)</label>
              <input
                dir="ltr"
                value={settingsForm.card_number}
                onChange={(e) => setSettingsForm({ ...settingsForm, card_number: e.target.value })}
                placeholder="6037-9975-...."
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">نام صاحب کارت</label>
              <input
                value={settingsForm.card_owner}
                onChange={(e) => setSettingsForm({ ...settingsForm, card_owner: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">مرچنت کد زرین‌پال (اختیاری - درگاه آنلاین)</label>
              <input
                dir="ltr"
                value={settingsForm.zarinpal_merchant}
                onChange={(e) => setSettingsForm({ ...settingsForm, zarinpal_merchant: e.target.value })}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">کلید API درگاه رمزارزی NOWPayments (اختیاری)</label>
              <input
                dir="ltr"
                type="password"
                value={settingsForm.nowpayments_api_key}
                onChange={(e) => setSettingsForm({ ...settingsForm, nowpayments_api_key: e.target.value })}
                placeholder="NOWPayments API Key"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">آیدی پشتیبانی در تلگرام</label>
              <input
                dir="ltr"
                value={settingsForm.support_username}
                onChange={(e) => setSettingsForm({ ...settingsForm, support_username: e.target.value })}
                placeholder="@support"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">شناسه‌های عددی ادمین ربات (جدا شده با کاما)</label>
              <input
                dir="ltr"
                value={settingsForm.admin_ids_text}
                onChange={(e) => setSettingsForm({ ...settingsForm, admin_ids_text: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
            </div>
          </div>
          <div>
            <ForcedChannelsEditor
              value={settingsForm.forced_channel}
              onChange={(next) => setSettingsForm({ ...settingsForm, forced_channel: next })}
              onVerify={async (channelsRaw) => {
                const res = await apiRequest<{ results: ForcedChannelCheckResult[] }>(
                  `/api/bots/${bot.id}/verify-forced-channels`,
                  {
                    method: 'POST',
                    body: JSON.stringify({ channels: channelsRaw }),
                  }
                );
                return res.results;
              }}
              label="کانال‌های عضویت اجباری اختصاصی این ربات (چندکاناله)"
              hint="می‌توانید چند کانال عمومی یا خصوصی برای ربات خود اضافه کنید تا کاربران تا عضو همه کانال‌ها نشوند دسترسی به ربات نداشته باشند (ربات شما باید ادمین کانال‌ها باشد)."
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">هدیه زیرمجموعه‌گیری (تومان)</label>
              <input
                type="number"
                min={0}
                value={settingsForm.referral_bonus_toman}
                onChange={(e) => setSettingsForm({ ...settingsForm, referral_bonus_toman: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">قیمت هر گیگ حجم اضافه (تومان)</label>
              <input
                type="number"
                min={0}
                value={settingsForm.extra_gb_price_toman}
                onChange={(e) => setSettingsForm({ ...settingsForm, extra_gb_price_toman: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm font-mono text-white"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">متن اختصاصی آموزش اتصال (اختیاری — در صورت خالی بودن راهنمای کامل خودکار نمایش داده می‌شود)</label>
            <textarea
              rows={3}
              value={settingsForm.tutorial_text}
              onChange={(e) => setSettingsForm({ ...settingsForm, tutorial_text: e.target.value })}
              placeholder="مثال: برای اندروید نرم‌افزار v2rayNG و برای آیفون Streisand را نصب کنید..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">متن قوانین سرویس / گروه (اختیاری)</label>
            <textarea
              rows={3}
              value={settingsForm.rules_text}
              onChange={(e) => setSettingsForm({ ...settingsForm, rules_text: e.target.value })}
              placeholder="قوانین استفاده از ربات، سقف کاربر، یا قوانین ضدلینک گروه..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white"
            />
          </div>
          {hasProxyDomain && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                لیست پروکسی‌های MTProto / SOCKS5 (هر خط یک پروکسی، فرمت دلخواه: نام | https://t.me/proxy?... یا server:port:secret)
              </label>
              <textarea
                dir="ltr"
                rows={3}
                value={settingsForm.proxies_text}
                onChange={(e) => setSettingsForm({ ...settingsForm, proxies_text: e.target.value })}
                placeholder="آلمان ۱ | https://t.me/proxy?server=1.2.3.4&port=443&secret=dd..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white"
              />
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-white/10">
            {hasStoreDomain && (
              <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.vpn_enabled}
                  onChange={(e) => setSettingsForm({ ...settingsForm, vpn_enabled: e.target.checked })}
                  className="rounded border-white/20 bg-black/40"
                />
                فروشگاه، خرید اشتراک و سرویس‌های من فعال باشد
              </label>
            )}
            {hasVpnDomain && (
              <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.test_account_enabled}
                  onChange={(e) => setSettingsForm({ ...settingsForm, test_account_enabled: e.target.checked })}
                  className="rounded border-white/20 bg-black/40"
                />
                سرویس تست رایگان برای مشتریان فعال باشد
              </label>
            )}
            {hasProxyDomain && (
              <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.proxy_enabled}
                  onChange={(e) => setSettingsForm({ ...settingsForm, proxy_enabled: e.target.checked })}
                  className="rounded border-white/20 bg-black/40"
                />
                بخش پروکسی رایگان MTProto و SOCKS5 فعال باشد
              </label>
            )}
            {hasGamesDomain && (
              <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.games_enabled}
                  onChange={(e) => setSettingsForm({ ...settingsForm, games_enabled: e.target.checked })}
                  className="rounded border-white/20 bg-black/40"
                />
                بخش بازی (دوز، سنگ کاغذ قیچی، اسلات، کوییز) فعال باشد
              </label>
            )}
            {hasAnonDomain && (
              <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.anon_chat_enabled}
                  onChange={(e) => setSettingsForm({ ...settingsForm, anon_chat_enabled: e.target.checked })}
                  className="rounded border-white/20 bg-black/40"
                />
                سیستم پیام و لینک ناشناس اختصاصی فعال باشد
              </label>
            )}
            {hasAiDomain && (
              <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.ai_chat_enabled}
                  onChange={(e) => setSettingsForm({ ...settingsForm, ai_chat_enabled: e.target.checked })}
                  className="rounded border-white/20 bg-black/40"
                />
                گفتگوی دستیار هوش مصنوعی داخل ربات فعال باشد
              </label>
            )}
            {hasQrDomain && (
              <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.qr_enabled}
                  onChange={(e) => setSettingsForm({ ...settingsForm, qr_enabled: e.target.checked })}
                  className="rounded border-white/20 bg-black/40"
                />
                ابزار ساخت QR کد داخل ربات فعال باشد
              </label>
            )}
            {activeBotMode === 'all_in_one' && (
              <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.allow_builder_promo}
                  onChange={(e) => setSettingsForm({ ...settingsForm, allow_builder_promo: e.target.checked })}
                  className="rounded border-white/20 bg-black/40"
                />
                نمایش دکمه تبلیغ ساخت ربات رایگان برای مشتریان
              </label>
            )}
            <label className="flex items-center gap-2.5 text-sm text-amber-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settingsForm.maintenance_mode}
                onChange={(e) => setSettingsForm({ ...settingsForm, maintenance_mode: e.target.checked })}
                className="rounded border-white/20 bg-black/40"
              />
              حالت تعمیرات ربات (بسته شدن موقت برای مشتریان عادی)
            </label>
          </div>
          <button type="submit" disabled={busy} className="pomp-glass-btn pomp-glass-btn-success px-6 py-2.5 rounded-xl text-sm font-semibold">
            ذخیره تنظیمات ربات
          </button>
        </form>
      )}
    </div>
  );
}
