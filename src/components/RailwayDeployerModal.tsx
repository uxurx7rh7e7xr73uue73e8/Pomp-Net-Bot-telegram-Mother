import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Github,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  RefreshCw,
  Rocket,
  Shield,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import type { BotRecord } from '../types';

interface RailwayDeployerModalProps {
  isOpen: boolean;
  onClose: () => void;
  userBots?: BotRecord[];
  onPanelAttached?: () => void;
}

interface GitHubRepoItem {
  id: number | string;
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  updated_at?: string;
}

interface CuratedTemplateItem {
  id: string;
  title: string;
  icon: string;
  repoName: string;
  githubUrl: string;
  badge: string;
  description: string;
}

interface DeployResultData {
  project_id: string;
  project_name: string;
  service_id: string;
  service_name: string;
  panel_url: string;
  admin_username: string;
  admin_password: string;
  stealth_path: string;
  github_repo?: string;
  railway_dashboard_url?: string;
  anti_ban_notice?: string;
}

const FALLBACK_TEMPLATES: CuratedTemplateItem[] = [
  {
    id: '3xui_stealth_antiban',
    title: 'پنل فوق امن 3X-UI ضد‌بن (استتار کامل)',
    icon: '🚀',
    repoName: 'Pomp-Net-Bot-telegram-Mother',
    githubUrl: 'https://github.com/uxurx7rh7e7xr73uue73e8/Pomp-Net-Bot-telegram-Mother',
    badge: 'پیشنهادی و ضد‌بن',
    description: 'استتار سرویس به عنوان Edge Gateway Cache روی پورت ۲۰۵۳ و مسیر رمزنگاری‌شده تصادفی برای جلوگیری از بن اکانت Railway.',
  },
  {
    id: '3xui_github_repo',
    title: 'پنل 3X-UI مستقیم از گیت‌هاب شما',
    icon: '🐙',
    repoName: '3x-ui-railway-antiban',
    githubUrl: 'https://github.com/uxurx7rh7e7xr73uue73e8/',
    badge: 'گیت‌هاب مستقیم',
    description: 'استقرار مستقیم مخزن گیت‌هاب شما با متغیرهای ایمن روی زیرساخت Railway.com.',
  },
  {
    id: 'marzban_stealth',
    title: 'پنل مرزبان سبک و ضد‌بن (Stealth)',
    icon: '🛡',
    repoName: 'marzban-railway-stealth',
    githubUrl: 'https://github.com/uxurx7rh7e7xr73uue73e8/',
    badge: 'مدیریت کاربران',
    description: 'نسخه سبک با مصرف بهینه رم و CPU همراه با پنل وب استتارشده.',
  },
];

const GLASS_TONES = [
  'pomp-glass-btn-success',
  'pomp-glass-btn-purple',
  'pomp-glass-btn-cyan',
  'pomp-glass-btn-danger',
  'pomp-glass-btn-gold',
  'pomp-glass-btn-violet',
  'pomp-glass-btn-orange',
];

export function RailwayDeployerModal({
  isOpen,
  onClose,
  userBots = [],
  onPanelAttached,
}: RailwayDeployerModalProps) {
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [templates, setTemplates] = useState<CuratedTemplateItem[]>(FALLBACK_TEMPLATES);
  const [githubRepos, setGithubRepos] = useState<GitHubRepoItem[]>([]);
  const [repoQuery, setRepoQuery] = useState('');
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState('3xui_stealth_antiban');
  const [selectedGithubRepo, setSelectedGithubRepo] = useState<string>('Pomp-Net-Bot-telegram-Mother');
  const [projectName, setProjectName] = useState('');
  const [adminUser, setAdminUser] = useState('admin');
  const [adminPass, setAdminPass] = useState(() => `PompNet_${Math.random().toString(36).slice(2, 8)}!`);
  const [showPass, setShowPass] = useState(false);

  const [validatingToken, setValidatingToken] = useState(false);
  const [accountInfo, setAccountInfo] = useState<{ id: string; name: string; email: string; projectCount: number } | null>(null);
  const [deploying, setDeploying] = useState(false);
  const [deployStep, setDeployStep] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deployResult, setDeployResult] = useState<DeployResultData | null>(null);

  const [selectedBotId, setSelectedBotId] = useState<string>(userBots[0]?.id || '');
  const [attaching, setAttaching] = useState(false);
  const [attachSuccess, setAttachSuccess] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  type ModalTab = 'railway' | 'cloudbp_deploy' | 'cloudbp_gen';
  const [activeTab, setActiveTab] = useState<ModalTab>('railway');

  // CloudBP Worker Deploy State
  const [cfAccountId, setCfAccountId] = useState('');
  const [cfApiToken, setCfApiToken] = useState('');
  const [showCfToken, setShowCfToken] = useState(false);
  const [cfWorkerName, setCfWorkerName] = useState('');
  const [cfCleanIp, setCfCleanIp] = useState('162.159.192.1');
  const [cfDeploying, setCfDeploying] = useState(false);
  const [cfResult, setCfResult] = useState<{
    panelUrl?: string;
    workerUrl?: string;
    subUrl?: string;
    panelPassword?: string;
    bundle?: {
      host: string;
      cleanIp: string;
      uuid: string;
      vlessLink: string;
      trojanLink: string;
      subUrl: string;
      warpWireGuardConfig: string;
      fragmentSummary: string;
    };
  } | null>(null);

  // Instant CloudBP / WARP Config Generator State
  const [genHost, setGenHost] = useState('speed.cloudflare.com');
  const [genCleanIp, setGenCleanIp] = useState('162.159.192.1');
  const [generating, setGenerating] = useState(false);
  const [genBundle, setGenBundle] = useState<{
    host: string;
    cleanIp: string;
    uuid: string;
    vlessLink: string;
    trojanLink: string;
    subUrl: string;
    warpWireGuardConfig: string;
    fragmentSummary: string;
  } | null>(null);

  const fetchGithubAndTemplates = async () => {
    setLoadingRepos(true);
    try {
      const info = await apiRequest<{
        ok: boolean;
        templates?: CuratedTemplateItem[];
        github_repos?: GitHubRepoItem[];
      }>('/api/railway/info');
      if (info.templates && info.templates.length > 0) {
        setTemplates(info.templates);
      }
      if (info.github_repos && info.github_repos.length > 0) {
        setGithubRepos(info.github_repos);
        setSelectedGithubRepo((prev) => prev || info.github_repos![0].name);
      }
    } catch {
      // Keep fallback curated templates
    } finally {
      setLoadingRepos(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void fetchGithubAndTemplates();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!selectedBotId && userBots.length > 0) {
      setSelectedBotId(userBots[0].id);
    }
  }, [userBots, selectedBotId]);

  if (!isOpen) return null;

  const handleCopy = (text: string, field: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleSelectGithubRepo = (repoName: string) => {
    setSelectedGithubRepo(repoName);
    const matchingTpl = templates.find(
      (t) => t.repoName.toLowerCase() === repoName.toLowerCase()
    );
    if (matchingTpl) {
      setSelectedTemplate(matchingTpl.id);
    } else {
      setSelectedTemplate('3xui_github_repo');
    }
  };

  const handleValidateToken = async () => {
    const clean = token.trim();
    if (!clean) {
      setErrorMsg('لطفاً ابتدا توکن Railway را وارد کنید.');
      return;
    }
    setErrorMsg(null);
    setValidatingToken(true);
    try {
      const res = await apiRequest<{ ok: boolean; account: { id: string; name: string; email: string; projectCount: number } }>(
        '/api/railway/validate-token',
        {
          method: 'POST',
          body: JSON.stringify({ token: clean }),
        }
      );
      if (res.ok && res.account) {
        setAccountInfo(res.account);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'اعتبارسنجی توکن با خطا مواجه شد.');
      setAccountInfo(null);
    } finally {
      setValidatingToken(false);
    }
  };

  const handleStartDeploy = async () => {
    const clean = token.trim();
    if (!clean) {
      setErrorMsg('توکن اکانت Railway الزامی است.');
      return;
    }
    setErrorMsg(null);
    setDeploying(true);
    setDeployStep(1);

    const stepTimer1 = setTimeout(() => setDeployStep(2), 1200);
    const stepTimer2 = setTimeout(() => setDeployStep(3), 2500);
    const stepTimer3 = setTimeout(() => setDeployStep(4), 4000);

    try {
      const res = await apiRequest<{ ok: boolean } & DeployResultData>('/api/railway/deploy', {
        method: 'POST',
        body: JSON.stringify({
          token: clean,
          template_id: selectedTemplate,
          custom_github_repo: selectedGithubRepo || undefined,
          project_name: projectName.trim() || undefined,
          admin_user: adminUser.trim() || 'admin',
          admin_password: adminPass.trim(),
        }),
      });

      if (res.ok && res.panel_url) {
        setDeployStep(5);
        setDeployResult(res);
      } else {
        throw new Error('خطایی در پاسخ سرور ریلوی رخ داد.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطای دیپلوی در Railway');
      setDeployStep(0);
    } finally {
      clearTimeout(stepTimer1);
      clearTimeout(stepTimer2);
      clearTimeout(stepTimer3);
      setDeploying(false);
    }
  };

  const handleAttachToBot = async () => {
    if (!deployResult || !selectedBotId) return;
    setAttaching(true);
    setAttachSuccess(null);
    setErrorMsg(null);

    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/railway/attach-to-bot', {
        method: 'POST',
        body: JSON.stringify({
          bot_id: selectedBotId,
          panel_name: `پنل ریلوی (${selectedGithubRepo || 'ضد‌بن'})`,
          panel_url: deployResult.panel_url,
          admin_username: deployResult.admin_username,
          admin_password: deployResult.admin_password,
        }),
      });
      if (res.ok) {
        setAttachSuccess(res.message || 'پنل با موفقیت به ربات شما متصل گردید!');
        onPanelAttached?.();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در اتصال پنل به ربات');
    } finally {
      setAttaching(false);
    }
  };

  const handleDeployCloudBpWorker = async () => {
    if (!cfAccountId.trim() || !cfApiToken.trim()) {
      setErrorMsg('هر دو مقدار Account ID و API Token کلودفلر الزامی هستند.');
      return;
    }
    setErrorMsg(null);
    setCfDeploying(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        panelUrl?: string;
        workerUrl?: string;
        subUrl?: string;
        panelPassword?: string;
        bundle?: NonNullable<typeof cfResult>['bundle'];
      }>('/api/cloudbp/deploy-worker', {
        method: 'POST',
        body: JSON.stringify({
          account_id: cfAccountId.trim(),
          api_token: cfApiToken.trim(),
          worker_name: cfWorkerName.trim() || undefined,
          clean_ip: cfCleanIp.trim() || undefined,
        }),
      });
      setCfResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در دیپلوی ورکر کلودفلر BPB');
    } finally {
      setCfDeploying(false);
    }
  };

  const handleGenerateCloudBpConfigs = async () => {
    setErrorMsg(null);
    setGenerating(true);
    try {
      const res = await apiRequest<{ ok: boolean; bundle: NonNullable<typeof genBundle> }>(
        '/api/cloudbp/generate-configs',
        {
          method: 'POST',
          body: JSON.stringify({
            host: genHost.trim() || 'speed.cloudflare.com',
            clean_ip: genCleanIp.trim() || '162.159.192.1',
          }),
        }
      );
      setGenBundle(res.bundle);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در تولید بسته کانفیگ CloudBP');
    } finally {
      setGenerating(false);
    }
  };

  const activeRepoObj = githubRepos.find((r) => r.name === selectedGithubRepo);

  const renderBundleOutputs = (bundle: NonNullable<typeof genBundle>, keyPrefix: string) => (
    <div className="space-y-3 text-xs">
      <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">لینک سابسکریپشن (Sub URL):</span>
          <button
            type="button"
            onClick={() => handleCopy(bundle.subUrl, `${keyPrefix}_sub`)}
            className="text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 cursor-pointer"
          >
            {copiedField === `${keyPrefix}_sub` ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>کپی</span>
          </button>
        </div>
        <div className="font-mono text-[11px] text-cyan-200 break-all" dir="ltr">
          {bundle.subUrl}
        </div>
      </div>

      <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-300 font-bold">VLESS + WS + TLS:</span>
          <button
            type="button"
            onClick={() => handleCopy(bundle.vlessLink, `${keyPrefix}_vless`)}
            className="text-emerald-300 hover:text-emerald-200 inline-flex items-center gap-1 cursor-pointer"
          >
            {copiedField === `${keyPrefix}_vless` ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>کپی VLESS</span>
          </button>
        </div>
        <pre className="font-mono text-[11px] text-emerald-200 whitespace-pre-wrap break-all bg-black/40 p-2.5 rounded-xl" dir="ltr">
          {bundle.vlessLink}
        </pre>
      </div>

      <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-300 font-bold">Trojan + WS + TLS:</span>
          <button
            type="button"
            onClick={() => handleCopy(bundle.trojanLink, `${keyPrefix}_trojan`)}
            className="text-violet-300 hover:text-violet-200 inline-flex items-center gap-1 cursor-pointer"
          >
            {copiedField === `${keyPrefix}_trojan` ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>کپی Trojan</span>
          </button>
        </div>
        <pre className="font-mono text-[11px] text-violet-200 whitespace-pre-wrap break-all bg-black/40 p-2.5 rounded-xl" dir="ltr">
          {bundle.trojanLink}
        </pre>
      </div>

      <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-300 font-bold">Cloudflare WARP (WireGuard):</span>
          <button
            type="button"
            onClick={() => handleCopy(bundle.warpWireGuardConfig, `${keyPrefix}_warp`)}
            className="text-amber-300 hover:text-amber-200 inline-flex items-center gap-1 cursor-pointer"
          >
            {copiedField === `${keyPrefix}_warp` ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>کپی WARP</span>
          </button>
        </div>
        <pre className="font-mono text-[11px] text-amber-200 whitespace-pre-wrap break-all bg-black/40 p-2.5 rounded-xl" dir="ltr">
          {bundle.warpWireGuardConfig}
        </pre>
        <div className="text-[11px] text-slate-400 font-mono" dir="ltr">
          Fragment: {bundle.fragmentSummary}
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-md overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-[#090714] border border-violet-500/35 rounded-3xl p-6 sm:p-8 shadow-2xl shadow-purple-950/60 my-auto text-slate-100 max-h-[90vh] overflow-y-auto space-y-6">
        <button
          onClick={onClose}
          className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
          aria-label="بستن"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Header */}
        <div className="space-y-2 pr-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <Github className="w-3.5 h-3.5 text-emerald-400" />
            <span className="font-bold text-emerald-300">دیپلوی مستقیم گیت‌هاب روی Railway</span>
            <span aria-hidden="true">·</span>
            <Shield className="w-3.5 h-3.5 text-amber-400" />
            <span className="font-bold text-amber-300">CloudBP / BPB کلودفلر واقعی</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            ساخت پنل ابری Railway و پنل CloudBP کلودفلر
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            همه {githubRepos.length || ''} مخزن گیت‌هاب شما برای دیپلوی روی Railway آماده است؛ همچنین می‌توانید مستقیماً پنل BPB روی کلودفلر دیپلوی یا کانفیگ VLESS / Trojan / Fragment / WARP تولید کنید.
          </p>
        </div>

        {/* Clean Single-Line Mode Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-white/[0.04] border border-white/10">
          <button
            type="button"
            onClick={() => { setErrorMsg(null); setActiveTab('railway'); }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'railway' ? 'bg-emerald-600 text-white shadow' : 'text-slate-300 hover:text-white'
            }`}
          >
            🚀 دیپلوی Railway ({githubRepos.length || 0} مخزن)
          </button>
          <button
            type="button"
            onClick={() => { setErrorMsg(null); setActiveTab('cloudbp_deploy'); }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'cloudbp_deploy' ? 'bg-cyan-600 text-white shadow' : 'text-slate-300 hover:text-white'
            }`}
          >
            ☁️ دیپلوی BPB کلودفلر
          </button>
          <button
            type="button"
            onClick={() => { setErrorMsg(null); setActiveTab('cloudbp_gen'); }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'cloudbp_gen' ? 'bg-violet-600 text-white shadow' : 'text-slate-300 hover:text-white'
            }`}
          >
            ⚡ کانفیگ BPB / WARP
          </button>
        </div>

        {/* Official Links Bar */}
        <div className="flex flex-wrap items-center gap-3 p-3 rounded-2xl bg-white/[0.03] border border-white/10 text-xs text-slate-300">
          <a
            href="https://github.com/uxurx7rh7e7xr73uue73e8/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 font-bold hover:underline"
          >
            <Github className="w-3.5 h-3.5" />
            <span>github.com/uxurx7rh7e7xr73uue73e8</span>
            <ExternalLink className="w-3 h-3" />
          </a>
          <span className="text-slate-600">·</span>
          <a
            href="https://railway.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-emerald-300 hover:text-emerald-200 font-bold hover:underline"
          >
            <Rocket className="w-3.5 h-3.5" />
            <span>سایت رسمی Railway.com</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1">{errorMsg}</div>
          </div>
        )}

        {activeTab === 'cloudbp_deploy' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-slate-300 font-bold block mb-1">Account ID کلودفلر (۳۲ کاراکتر):</label>
                <input
                  type="text"
                  value={cfAccountId}
                  onChange={(e) => setCfAccountId(e.target.value)}
                  placeholder="مثال: 023e105f4ecef8ad9ca31a8372d0c353"
                  dir="ltr"
                  className="w-full bg-[#120f24] border border-cyan-500/30 rounded-xl px-3 py-2.5 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-slate-300 font-bold block mb-1">API Token کلودفلر (Workers Edit):</label>
                <div className="relative">
                  <input
                    type={showCfToken ? 'text' : 'password'}
                    value={cfApiToken}
                    onChange={(e) => setCfApiToken(e.target.value)}
                    placeholder="Cloudflare API Token"
                    dir="ltr"
                    className="w-full bg-[#120f24] border border-cyan-500/30 rounded-xl px-3 py-2.5 text-xs font-mono text-white pr-3 pl-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCfToken(!showCfToken)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showCfToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="text-slate-300 font-bold block mb-1">نام Worker (اختیاری):</label>
                <input
                  type="text"
                  value={cfWorkerName}
                  onChange={(e) => setCfWorkerName(e.target.value)}
                  placeholder="bpb-edge-panel"
                  dir="ltr"
                  className="w-full bg-[#120f24] border border-cyan-500/30 rounded-xl px-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-slate-300 font-bold block mb-1">آی‌پی تمیز (Clean IP):</label>
                <input
                  type="text"
                  value={cfCleanIp}
                  onChange={(e) => setCfCleanIp(e.target.value)}
                  placeholder="162.159.192.1"
                  dir="ltr"
                  className="w-full bg-[#120f24] border border-cyan-500/30 rounded-xl px-3 py-2 text-xs font-mono text-white"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleDeployCloudBpWorker}
              disabled={cfDeploying || !cfAccountId.trim() || !cfApiToken.trim()}
              className="w-full pomp-glass-btn pomp-glass-btn-cyan py-3.5 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {cfDeploying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
              <span>{cfDeploying ? 'در حال آپلود و فعال‌سازی Worker روی کلودفلر...' : 'دیپلوی واقعی پنل CloudBP / BPB روی کلودفلر'}</span>
            </button>

            {cfResult?.ok && (
              <div className="space-y-4 pt-2">
                <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 text-xs space-y-2">
                  <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>پنل CloudBP با موفقیت روی Cloudflare Workers دیپلوی شد!</span>
                  </div>
                  {cfResult.panelUrl && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-300">پنل مدیریت:</span>
                      <a href={cfResult.panelUrl} target="_blank" rel="noopener noreferrer" className="font-mono text-cyan-300 underline break-all" dir="ltr">
                        {cfResult.panelUrl}
                      </a>
                    </div>
                  )}
                  {cfResult.panelPassword && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-300">رمز پنل:</span>
                      <code className="font-mono text-white font-bold">{cfResult.panelPassword}</code>
                    </div>
                  )}
                </div>
                {cfResult.bundle && renderBundleOutputs(cfResult.bundle, 'cf')}
              </div>
            )}
          </div>
        ) : activeTab === 'cloudbp_gen' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-slate-300 font-bold block mb-1">دامنه Worker یا SNI:</label>
                <input
                  type="text"
                  value={genHost}
                  onChange={(e) => setGenHost(e.target.value)}
                  placeholder="speed.cloudflare.com"
                  dir="ltr"
                  className="w-full bg-[#120f24] border border-violet-500/30 rounded-xl px-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-slate-300 font-bold block mb-1">آی‌پی تمیز کلودفلر (Clean IP):</label>
                <input
                  type="text"
                  value={genCleanIp}
                  onChange={(e) => setGenCleanIp(e.target.value)}
                  placeholder="162.159.192.1"
                  dir="ltr"
                  className="w-full bg-[#120f24] border border-violet-500/30 rounded-xl px-3 py-2 text-xs font-mono text-white"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerateCloudBpConfigs}
              disabled={generating}
              className="w-full pomp-glass-btn pomp-glass-btn-purple py-3.5 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>تولید فوری بسته VLESS + Trojan + Fragment + WARP</span>
            </button>

            {genBundle && renderBundleOutputs(genBundle, 'gen')}
          </div>
        ) : !deployResult ? (
          <div className="space-y-5">
            {/* Step 1: Colorful Glass Buttons for Live GitHub Repositories */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                <label className="font-bold text-slate-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>۱. انتخاب پروژه گیت‌هاب شما از ۱ تا {githubRepos.length || '...'} (دکمه‌های شیشه‌ای رنگی):</span>
                </label>
                <button
                  type="button"
                  onClick={() => void fetchGithubAndTemplates()}
                  disabled={loadingRepos}
                  className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:text-cyan-200 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingRepos ? 'animate-spin' : ''}`} />
                  <span>بروزرسانی از گیت‌هاب</span>
                </button>
              </div>

              {githubRepos.length > 0 && (
                <>
                  <input
                    type="text"
                    value={repoQuery}
                    onChange={(e) => setRepoQuery(e.target.value)}
                    placeholder={`جستجو در بین ${githubRepos.length} مخزن گیت‌هاب (نام پروژه یا توضیحات)...`}
                    className="w-full bg-[#120f24] border border-violet-500/30 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-violet-400"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                    {githubRepos
                      .map((repo, idx) => ({ repo, idx }))
                      .filter(({ repo }) => {
                        const q = repoQuery.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          repo.name.toLowerCase().includes(q) ||
                          (repo.description || '').toLowerCase().includes(q)
                        );
                      })
                      .map(({ repo, idx }) => {
                        const isSelected = selectedGithubRepo === repo.name;
                        const toneClass = GLASS_TONES[idx % GLASS_TONES.length];
                        return (
                          <button
                            key={String(repo.id || repo.name)}
                            type="button"
                            onClick={() => handleSelectGithubRepo(repo.name)}
                            className={`pomp-glass-btn ${toneClass} p-3 rounded-2xl text-right flex-col items-start justify-start gap-1 w-full cursor-pointer transition-all ${
                              isSelected ? 'ring-2 ring-white shadow-lg scale-[1.01]' : 'opacity-85 hover:opacity-100'
                            }`}
                          >
                            <div className="flex items-center justify-between w-full gap-2">
                              <span className="text-xs font-black truncate tabular-nums" dir="ltr">
                                🐙 #{idx + 1}. {repo.name}
                              </span>
                              {isSelected && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 text-white font-bold shrink-0">
                                  انتخاب‌شده ✓
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] opacity-85 line-clamp-2 text-right font-normal leading-relaxed">
                              {repo.description || 'پروژه آماده استقرار ضد‌بن روی سرورهای ابری Railway'}
                            </p>
                          </button>
                        );
                      })}
                  </div>
                </>
              )}

              {activeRepoObj && (
                <div className="p-3 rounded-2xl bg-violet-500/10 border border-violet-400/25 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="text-slate-400">مخزن انتخابی جهت دیپلوی: </span>
                    <span className="font-mono font-bold text-white" dir="ltr">
                      {activeRepoObj.full_name}
                    </span>
                  </div>
                  <a
                    href={activeRepoObj.html_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-cyan-300 hover:underline inline-flex items-center gap-1 shrink-0 text-[11px]"
                  >
                    <span>مشاهده سورس</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>

            {/* Step 2: Curated Anti-Ban Mode Cards */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-cyan-400" />
                <span>۲. حالت استتار ضد‌بن (Anti-Ban Mode):</span>
              </label>

              <div className="grid grid-cols-1 gap-2">
                {templates.map((tpl) => (
                  <label
                    key={tpl.id}
                    className={`flex items-start gap-3 p-3 rounded-2xl border cursor-pointer transition-all ${
                      selectedTemplate === tpl.id
                        ? 'border-violet-400 bg-violet-600/15'
                        : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="template"
                      checked={selectedTemplate === tpl.id}
                      onChange={() => {
                        setSelectedTemplate(tpl.id);
                        if (tpl.repoName) setSelectedGithubRepo(tpl.repoName);
                      }}
                      className="mt-1 accent-violet-500"
                    />
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-black text-white">
                          {tpl.icon} {tpl.title}
                        </span>
                        <span className="text-[10px] text-violet-300 font-bold">
                          · {tpl.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">{tpl.description}</p>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {/* Step 3: Railway API Token */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label className="font-bold text-slate-200 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-violet-400" />
                  <span>۳. توکن API اکانت ریلوی (Railway Token):</span>
                </label>
                <a
                  href="https://railway.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-violet-400 hover:text-violet-300 inline-flex items-center gap-1 font-medium hover:underline"
                >
                  <span>دریافت توکن از railway.com</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="relative">
                <input
                  type={showToken ? 'text' : 'password'}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="مثال: rly_xxxxxxxxxxxxxxxxxxxxxxxxxx"
                  className="w-full bg-[#120f24] border border-violet-500/30 rounded-xl px-4 py-3 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-violet-400"
                />
                <button
                  type="button"
                  onClick={() => setShowToken(!showToken)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-400">
                  مسیر دریافت: سایت <code className="text-violet-300">railway.com</code> بخش{' '}
                  <code className="text-violet-300">Account Settings &gt; Tokens</code>
                </span>
                <button
                  type="button"
                  onClick={handleValidateToken}
                  disabled={validatingToken || !token.trim()}
                  className="px-3 py-1 rounded-lg bg-violet-600/30 hover:bg-violet-600/50 border border-violet-400/40 text-xs font-bold text-violet-200 transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
                >
                  {validatingToken ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'بررسی توکن'}
                </button>
              </div>

              {accountInfo && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-emerald-200 text-xs flex items-center justify-between">
                  <div>
                    <span className="font-bold">{accountInfo.name}</span> ({accountInfo.email || 'بدون ایمیل'})
                  </div>
                  <span className="text-[11px] font-mono tabular-nums">
                    {accountInfo.projectCount} پروژه فعال
                  </span>
                </div>
              )}
            </div>

            {/* Anti-Ban Protection Info */}
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/25 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-amber-300">
                <ShieldAlert className="w-4 h-4" />
                <span>محافظت ضد‌بن خودکار هنگام دیپلوی روی Railway:</span>
              </div>
              <ul className="list-disc list-inside space-y-1 text-slate-300 text-[11px] leading-relaxed">
                <li>
                  <b className="text-white">استتار نام سرویس:</b> سرویس به نام تجاری «Edge Gateway Cache» ایجاد می‌شود تا از اسکن‌های خودکار در امان بماند.
                </li>
                <li>
                  <b className="text-white">مسیر رمزنگاری‌شده و پورت ۲۰۵۳:</b> مسیر وب پنل و هدرها کاملاً تصادفی و رمزنگاری‌شده تنظیم می‌گردد.
                </li>
                <li>
                  <b className="text-white">امنیت توکن شما:</b> توکن Railway هیچ‌گاه در دیتابیس ذخیره نمی‌شود.
                </li>
              </ul>
            </div>

            {/* Optional Custom Name & Admin Password */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-slate-300 font-bold block mb-1">نام پروژه (اختیاری):</label>
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="edge-gateway-service"
                  className="w-full bg-[#120f24] border border-violet-500/30 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-slate-300 font-bold block mb-1">رمز عبور امن ادمین:</label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={adminPass}
                    onChange={(e) => setAdminPass(e.target.value)}
                    className="w-full bg-[#120f24] border border-violet-500/30 rounded-xl px-3 py-2 text-xs font-mono text-white pr-2 pl-8"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Deploy Button */}
            <button
              type="button"
              onClick={handleStartDeploy}
              disabled={deploying || !token.trim()}
              className="w-full pomp-glass-btn pomp-glass-btn-success py-3.5 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 shadow-xl shadow-emerald-950/40 cursor-pointer disabled:opacity-50"
            >
              {deploying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {deployStep === 1 && 'اعتبارسنجی توکن Railway...'}
                    {deployStep === 2 && 'ایجاد پروژه ابری استتارشده...'}
                    {deployStep === 3 && `استقرار مخزن ${selectedGithubRepo}...`}
                    {deployStep === 4 && 'تنظیم دامنه اینترنتی و پورت ۲۰۵۳...'}
                    {deployStep >= 5 && 'نهایی‌سازی پنل...'}
                  </span>
                </>
              ) : (
                <>
                  <Rocket className="w-4 h-4" />
                  <span>دیپلوی مخزن «{selectedGithubRepo || 'انتخابی'}» روی Railway</span>
                </>
              )}
            </button>
          </div>
        ) : (
          /* Deployment Success View */
          <div className="space-y-6">
            <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 space-y-2">
              <div className="flex items-center gap-2 font-black text-emerald-300 text-sm">
                <CheckCircle2 className="w-5 h-5" />
                <span>پنل شما با موفقیت از گیت‌هاب روی سرورهای Railway دیپلوی شد!</span>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed">
                سرویس شما در حالت ضد‌بن (Stealth) مستقر شد و پورت ۲۰۵۳ به همراه پروتکل‌های امن فعال است.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <span className="text-slate-400">آدرس پنل اینترنتی:</span>
                <div className="flex items-center gap-2">
                  <a
                    href={deployResult.panel_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-cyan-300 font-bold hover:underline"
                  >
                    {deployResult.panel_url}
                  </a>
                  <button
                    onClick={() => handleCopy(deployResult.panel_url, 'url')}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    {copiedField === 'url' ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <span className="text-slate-400">نام کاربری ادمین:</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-white font-bold">{deployResult.admin_username}</span>
                  <button
                    onClick={() => handleCopy(deployResult.admin_username, 'user')}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    {copiedField === 'user' ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <span className="text-slate-400">رمز عبور ادمین:</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-white font-bold">{deployResult.admin_password}</span>
                  <button
                    onClick={() => handleCopy(deployResult.admin_password, 'pass')}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    {copiedField === 'pass' ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">مسیر استتار ترافیک:</span>
                <span className="font-mono text-violet-300 font-bold">{deployResult.stealth_path}</span>
              </div>
            </div>

            {userBots.length > 0 && (
              <div className="p-4 rounded-2xl bg-violet-600/15 border border-violet-400/30 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-violet-200">
                  <Link2 className="w-4 h-4 text-violet-400" />
                  <span>اتصال مستقیم این پنل به یکی از ربات‌های شما:</span>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-2">
                  <select
                    value={selectedBotId}
                    onChange={(e) => setSelectedBotId(e.target.value)}
                    className="w-full bg-[#120f24] border border-violet-500/30 rounded-xl px-3 py-2 text-xs text-white"
                  >
                    {userBots.map((b) => (
                      <option key={b.id} value={b.id}>
                        @{b.bot_username} ({b.bot_name})
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={handleAttachToBot}
                    disabled={attaching || !selectedBotId}
                    className="w-full sm:w-auto px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {attaching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'اتصال به ربات'}
                  </button>
                </div>

                {attachSuccess && (
                  <div className="text-xs text-emerald-300 font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{attachSuccess}</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <a
                href={deployResult.panel_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 pomp-glass-btn pomp-glass-btn-cyan py-3 rounded-xl text-xs font-bold text-center flex items-center justify-center gap-1.5"
              >
                <span>ورود به پنل در مرورگر</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              {deployResult.railway_dashboard_url && (
                <a
                  href={deployResult.railway_dashboard_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 pomp-glass-btn pomp-glass-btn-purple py-3 rounded-xl text-xs font-bold text-center flex items-center justify-center gap-1.5"
                >
                  <span>مشاهده در داشبورد Railway</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
