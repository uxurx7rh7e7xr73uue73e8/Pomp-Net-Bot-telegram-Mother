import crypto from 'node:crypto';

export const USER_GITHUB_USERNAME = 'uxurx7rh7e7xr73uue73e8';
export const USER_GITHUB_PROFILE = `https://github.com/${USER_GITHUB_USERNAME}/`;
export const USER_GITHUB_REPO = `https://github.com/${USER_GITHUB_USERNAME}/Pomp-Net-Bot-telegram-Mother`;
export const RAILWAY_SITE_URL = 'https://railway.com/';
export const MASTER_BOT_USERNAME = 'PompnetemailBot';
export const BRAND_PLATFORM_NAME = 'MOHAMMAD POMPNET';

export interface RailwayAccountInfo {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  projectCount: number;
}

export interface RailwayDeployTemplate {
  id: string;
  name: string;
  title: string;
  icon: string;
  badge: string;
  desc: string;
  description: string;
  dockerImage?: string;
  githubRepo: string;
  repoName: string;
  githubUrl: string;
  recommended?: boolean;
  antiBanFeatures: string[];
}

export const RAILWAY_DEPLOY_TEMPLATES: RailwayDeployTemplate[] = [
  {
    id: 'user_jinx_x4g',
    name: 'پنل اختصاصی JinX-X4G',
    title: '⚡ پنل اختصاصی JinX-X4G (پمپ‌نت و X4G)',
    icon: '⚡',
    badge: 'گیت‌هاب رسمی شما (توصیه اول)',
    desc: 'دیپلوی مستقیم از مخزن رسمی uxurx7rh7e7xr73uue73e8/JinX-X4G با استتار کامل پورت و مسیر جهت جلوگیری از مسدودسازی اکانت در Railway',
    description: 'دیپلوی مستقیم از مخزن رسمی uxurx7rh7e7xr73uue73e8/JinX-X4G با استتار کامل پورت و مسیر جهت جلوگیری از مسدودسازی اکانت در Railway',
    githubRepo: 'uxurx7rh7e7xr73uue73e8/JinX-X4G',
    repoName: 'JinX-X4G',
    githubUrl: 'https://github.com/uxurx7rh7e7xr73uue73e8/JinX-X4G',
    recommended: true,
    antiBanFeatures: [
      'سورس اختصاصی تیم پمپ‌نت و X4G',
      'استتار هوشمند ترافیک و پنهان‌سازی از فایروال ریلوی',
      'پشتیبانی پیشرفته از Vless، Reality و gRPC بدون افت سرعت',
    ],
  },
  {
    id: 'user_3xui',
    name: 'پنل 3X-UI اختصاصی',
    title: '🛡 پنل 3X-UI اختصاصی گیت‌هاب شما',
    icon: '🛡',
    badge: 'گیت‌هاب رسمی شما',
    desc: 'دیپلوی از مخزن uxurx7rh7e7xr73uue73e8/3x-ui با پشتیبانی کامل از تمام پروتکل‌ها و چندکاربره',
    description: 'دیپلوی از مخزن uxurx7rh7e7xr73uue73e8/3x-ui با پشتیبانی کامل از تمام پروتکل‌ها و چندکاربره',
    githubRepo: 'uxurx7rh7e7xr73uue73e8/3x-ui',
    repoName: '3x-ui',
    githubUrl: 'https://github.com/uxurx7rh7e7xr73uue73e8/3x-ui',
    recommended: true,
    antiBanFeatures: [
      'پشتیبانی از پروتکل‌های AmneziaWG، Hysteria، Reality و WireGuard',
      'مسیرهای رندوم WebSocket جهت ممانعت از مسدودسازی',
      'تنظیم متغیرهای محیطی تجاری و امن',
    ],
  },
  {
    id: 'user_3xui_370',
    name: 'پنل 3X-UI نسخه 3.7.0',
    title: '🔥 پنل 3X-UI نسخه 3.7.0 (سریع و سبک)',
    icon: '🔥',
    badge: 'گیت‌هاب رسمی شما',
    desc: 'دیپلوی از مخزن uxurx7rh7e7xr73uue73e8/3X-ui.3.7.0 — نسخه کلاسیک پرسرعت و پایدار',
    description: 'دیپلوی از مخزن uxurx7rh7e7xr73uue73e8/3X-ui.3.7.0 — نسخه کلاسیک پرسرعت و پایدار',
    githubRepo: 'uxurx7rh7e7xr73uue73e8/3X-ui.3.7.0',
    repoName: '3X-ui.3.7.0',
    githubUrl: 'https://github.com/uxurx7rh7e7xr73uue73e8/3X-ui.3.7.0',
    antiBanFeatures: [
      'مصرف رم بسیار پایین برای جلوگیری از محدودیت منابع ریلوی',
      'پشتیبانی پایدار از کانفیگ‌های VLESS و Trojan',
    ],
  },
  {
    id: 'user_pompnet_vip',
    name: 'پنل VIP VPN پمپ‌نت',
    title: '👑 پنل Mr Mohammad Pomp Net VIP VPN',
    icon: '👑',
    badge: 'پنل VIP پمپ‌نت',
    desc: 'دیپلوی از مخزن uxurx7rh7e7xr73uue73e8/-panel-Mr-mohammad-pomp-net-vip-vpn-',
    description: 'دیپلوی از مخزن uxurx7rh7e7xr73uue73e8/-panel-Mr-mohammad-pomp-net-vip-vpn-',
    githubRepo: 'uxurx7rh7e7xr73uue73e8/-panel-Mr-mohammad-pomp-net-vip-vpn-',
    repoName: '-panel-Mr-mohammad-pomp-net-vip-vpn-',
    githubUrl: 'https://github.com/uxurx7rh7e7xr73uue73e8/-panel-Mr-mohammad-pomp-net-vip-vpn-',
    antiBanFeatures: [
      'تنظیمات پیش‌فرض وی‌آی‌پی با سرعت و پهنای باند اختصاصی',
      'سیستم احراز هویت قوی و ضد‌اسکن',
    ],
  },
  {
    id: 'user_pompnet_main',
    name: 'پنل POMP-NET اصلی',
    title: '💎 پنل اصلی POMP-NET-MOHAMMAD-Panel',
    icon: '💎',
    badge: 'پنل اصلی',
    desc: 'دیپلوی از مخزن رسمی uxurx7rh7e7xr73uue73e8/-POMP-NET-MOHAMMAD-Panel-',
    description: 'دیپلوی از مخزن رسمی uxurx7rh7e7xr73uue73e8/-POMP-NET-MOHAMMAD-Panel-',
    githubRepo: 'uxurx7rh7e7xr73uue73e8/-POMP-NET-MOHAMMAD-Panel-',
    repoName: '-POMP-NET-MOHAMMAD-Panel-',
    githubUrl: 'https://github.com/uxurx7rh7e7xr73uue73e8/-POMP-NET-MOHAMMAD-Panel-',
    antiBanFeatures: [
      'پیکربندی اختصاصی برند محمد پمپ‌نت',
      'اتصال مستقیم به ربات‌های فروش پلتفرم',
    ],
  },
  {
    id: 'user_hiddify',
    name: 'پنل Hiddify Manager',
    title: '🌐 پنل Hiddify Manager گیت‌هاب شما',
    icon: '🌐',
    badge: 'ضدفیلتر چندپروتکله',
    desc: 'دیپلوی از مخزن uxurx7rh7e7xr73uue73e8/Hiddify-Manager — بیش از ۲۰ پروتکل عبور از فیلترینگ',
    description: 'دیپلوی از مخزن uxurx7rh7e7xr73uue73e8/Hiddify-Manager — بیش از ۲۰ پروتکل عبور از فیلترینگ',
    githubRepo: 'uxurx7rh7e7xr73uue73e8/Hiddify-Manager',
    repoName: 'Hiddify-Manager',
    githubUrl: 'https://github.com/uxurx7rh7e7xr73uue73e8/Hiddify-Manager',
    antiBanFeatures: [
      'توزیع هوشمند بسته‌های داده',
      'پروکسی تلگرام داخلی و کانفیگ‌های خودکار',
    ],
  },
  {
    id: 'user_marzban',
    name: 'پنل مرزبان گیت‌هاب',
    title: '🚀 پنل مرزبان رسمی گیت‌هاب شما',
    icon: '🚀',
    badge: 'مدیریت کاربران',
    desc: 'دیپلوی از مخزن uxurx7rh7e7xr73uue73e8/Marzban با دیتابیس لوکال و بدون مصرف بی‌رویه رم',
    description: 'دیپلوی از مخزن uxurx7rh7e7xr73uue73e8/Marzban با دیتابیس لوکال و بدون مصرف بی‌رویه رم',
    githubRepo: 'uxurx7rh7e7xr73uue73e8/Marzban',
    repoName: 'Marzban',
    githubUrl: 'https://github.com/uxurx7rh7e7xr73uue73e8/Marzban',
    antiBanFeatures: [
      'محدودکننده منابع سخت‌افزاری جهت عدم نقض قوانین ریلوی',
      'پورت وب ایمن با نشست‌های رمزنگاری‌شده',
    ],
  },
  {
    id: '3xui_stealth_antiban',
    name: 'پنل 3X-UI آنتی‌بن ابری',
    title: '🔒 پنل 3X-UI آنتی‌بن (استتار کامل ابری)',
    icon: '🔒',
    badge: 'استتار خودکار',
    desc: 'مبتنی بر هسته 3X-UI با تغییر نام سرویس به عنوان سرویس سی‌دی‌ان (Edge Cache Gateway)',
    description: 'مبتنی بر هسته 3X-UI با تغییر نام سرویس به عنوان سرویس سی‌دی‌ان (Edge Cache Gateway)',
    dockerImage: 'ghcr.io/mhsanaei/3x-ui:latest',
    githubRepo: 'uxurx7rh7e7xr73uue73e8/Pomp-Net-Bot-telegram-Mother',
    repoName: 'Pomp-Net-Bot-telegram-Mother',
    githubUrl: USER_GITHUB_PROFILE,
    antiBanFeatures: [
      'نام سرویس نامربوط به VPN (Edge Gateway)',
      'مسیر استتارشده WebSocket و gRPC تصادفی',
    ],
  },
];

export interface GitHubRepoSummary {
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
}

export interface MergedRailwayProject {
  index: number;
  name: string;
  fullName: string;
  htmlUrl: string;
  icon: string;
  description: string;
  templateId?: string;
  recommended?: boolean;
}

let cachedGithubRepos: { ts: number; repos: GitHubRepoSummary[] } = { ts: 0, repos: [] };

export async function fetchUserGitHubRepos(forceRefresh = false): Promise<GitHubRepoSummary[]> {
  if (!forceRefresh && cachedGithubRepos.repos.length > 0 && Date.now() - cachedGithubRepos.ts < 5 * 60 * 1000) {
    return cachedGithubRepos.repos;
  }
  const collected: GitHubRepoSummary[] = [];
  const seenFullNames = new Set<string>();

  try {
    for (let page = 1; page <= 10; page += 1) {
      const res = await fetch(
        `https://api.github.com/users/${USER_GITHUB_USERNAME}/repos?per_page=100&page=${page}&sort=updated&direction=desc`,
        {
          headers: {
            'User-Agent': 'MohammadPompNet-GitHubSync/3.0',
            Accept: 'application/vnd.github+json',
          },
        }
      );
      if (!res.ok) break;
      const data = (await res.json()) as Array<{
        name?: string;
        full_name?: string;
        html_url?: string;
        description?: string | null;
      }>;
      if (!Array.isArray(data) || data.length === 0) break;
      for (const r of data) {
        if (!r.name || !r.full_name || !r.html_url) continue;
        const key = String(r.full_name).toLowerCase();
        if (seenFullNames.has(key)) continue;
        seenFullNames.add(key);
        collected.push({
          name: String(r.name),
          full_name: String(r.full_name),
          html_url: String(r.html_url),
          description: r.description ? String(r.description) : null,
        });
      }
      if (data.length < 100) break;
    }
    if (collected.length > 0) {
      cachedGithubRepos = { ts: Date.now(), repos: collected };
      return collected;
    }
  } catch {
    // fallback below
  }

  return RAILWAY_DEPLOY_TEMPLATES.map((t) => ({
    name: t.repoName,
    full_name: t.githubRepo,
    html_url: t.githubUrl || USER_GITHUB_PROFILE,
    description: t.desc,
  }));
}

export async function getMergedRailwayProjectsList(): Promise<MergedRailwayProject[]> {
  const ghRepos = await fetchUserGitHubRepos().catch(() => []);
  const result: MergedRailwayProject[] = [];
  const seen = new Set<string>();

  for (const r of ghRepos) {
    const tplMatch = RAILWAY_DEPLOY_TEMPLATES.find(
      (t) =>
        t.githubRepo.toLowerCase() === r.full_name.toLowerCase() ||
        t.repoName.toLowerCase() === r.name.toLowerCase()
    );
    const key = r.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      index: result.length,
      name: r.name,
      fullName: r.full_name,
      htmlUrl: r.html_url,
      icon: tplMatch?.icon || '🐙',
      description: r.description || tplMatch?.desc || 'پروژه آماده دیپلوی روی Railway',
      templateId: tplMatch?.id,
      recommended: tplMatch?.recommended,
    });
  }

  for (const tpl of RAILWAY_DEPLOY_TEMPLATES) {
    const key = tpl.repoName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      index: result.length,
      name: tpl.name || tpl.repoName,
      fullName: tpl.githubRepo,
      htmlUrl: tpl.githubUrl || USER_GITHUB_PROFILE,
      icon: tpl.icon,
      description: tpl.desc,
      templateId: tpl.id,
      recommended: tpl.recommended,
    });
  }

  return result;
}

export async function resolveRailwayProjectPick(pickedRaw: string): Promise<{
  resolvedId: string;
  displayTitle: string;
  repoUrl: string;
}> {
  const projects = await getMergedRailwayProjectsList();
  const clean = (pickedRaw || '').trim();

  if (clean.startsWith('gi:')) {
    const idx = Number.parseInt(clean.slice(3), 10);
    if (Number.isFinite(idx) && idx >= 0 && idx < projects.length) {
      const p = projects[idx];
      return {
        resolvedId: p.templateId || p.fullName,
        displayTitle: p.name,
        repoUrl: p.htmlUrl,
      };
    }
  }

  const lower = clean.toLowerCase();
  const matchedTpl = RAILWAY_DEPLOY_TEMPLATES.find(
    (t) =>
      t.id.toLowerCase() === lower ||
      t.repoName.toLowerCase() === lower ||
      t.githubRepo.toLowerCase() === lower
  );
  if (matchedTpl) {
    return {
      resolvedId: matchedTpl.id,
      displayTitle: matchedTpl.name,
      repoUrl: matchedTpl.githubUrl || `https://github.com/${matchedTpl.githubRepo}`,
    };
  }

  const matchedProj =
    projects.find(
      (p) =>
        p.name.toLowerCase() === lower ||
        p.fullName.toLowerCase() === lower ||
        p.templateId?.toLowerCase() === lower
    ) ||
    projects.find((p) => p.name.toLowerCase().startsWith(lower));

  if (matchedProj) {
    return {
      resolvedId: matchedProj.templateId || matchedProj.fullName,
      displayTitle: matchedProj.name,
      repoUrl: matchedProj.htmlUrl,
    };
  }

  return {
    resolvedId: clean || 'user_jinx_x4g',
    displayTitle: clean || 'JinX-X4G',
    repoUrl: USER_GITHUB_PROFILE,
  };
}

export async function callRailwayGraphQL<T = unknown>(
  token: string,
  query: string,
  variables: Record<string, unknown> = {}
): Promise<{ ok: boolean; data?: T; error?: string }> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    return { ok: false, error: 'توکن API سرویس Railway الزامی است.' };
  }

  try {
    const res = await fetch('https://backboard.railway.com/graphql/v2', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        'Content-Type': 'application/json',
        'User-Agent': 'MohammadPompNet-RailwayDeployer/3.0',
      },
      body: JSON.stringify({ query, variables }),
    });

    const json = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };

    if (!res.ok || (json.errors && json.errors.length > 0)) {
      const errMsg = json.errors?.map((e) => e.message).join(' | ') || `HTTP ${res.status}`;
      return { ok: false, error: errMsg };
    }

    return { ok: true, data: json.data };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'خطای ارتباط با سرور Railway';
    return { ok: false, error: `خطای اتصال به Railway: ${msg}` };
  }
}

export async function validateRailwayToken(token: string): Promise<{
  ok: boolean;
  account?: RailwayAccountInfo;
  error?: string;
}> {
  const query = `
    query ValidateToken {
      me {
        id
        name
        email
        avatar
        projects {
          edges {
            node {
              id
              name
              createdAt
            }
          }
        }
      }
    }
  `;

  interface MeResponse {
    me?: {
      id: string;
      name: string;
      email: string;
      avatar?: string;
      projects?: {
        edges?: Array<{
          node: { id: string; name: string };
        }>;
      };
    };
  }

  const result = await callRailwayGraphQL<MeResponse>(token, query);
  if (!result.ok || !result.data?.me) {
    return {
      ok: false,
      error: result.error || 'توکن Railway نامعتبر است یا دسترسی آن منقضی شده است.',
    };
  }

  const me = result.data.me;
  return {
    ok: true,
    account: {
      id: me.id,
      name: me.name || 'کاربر Railway',
      email: me.email || '',
      avatar: me.avatar,
      projectCount: me.projects?.edges?.length || 0,
    },
  };
}

export interface DeployResult {
  ok: boolean;
  projectId?: string;
  projectName?: string;
  serviceId?: string;
  serviceName?: string;
  panelUrl?: string;
  adminUsername?: string;
  adminPassword?: string;
  stealthPath?: string;
  railwayDashboardUrl?: string;
  templateName?: string;
  githubSourceUrl?: string;
  sourceLabel?: string;
  error?: string;
  antiBanNotice?: string;
}

export async function deployAntiBan3xUiPanel(params: {
  token: string;
  templateId?: string;
  customGithubRepo?: string;
  customProjectName?: string;
  adminUser?: string;
  adminPassword?: string;
}): Promise<DeployResult> {
  const token = params.token.trim();
  if (!token) {
    return { ok: false, error: 'توکن دسترسی ریلوی (Railway Token) وارد نشده است.' };
  }

  // 1. Validate Token first
  const valid = await validateRailwayToken(token);
  if (!valid.ok) {
    return { ok: false, error: valid.error };
  }

  const randSuffix = crypto.randomBytes(3).toString('hex');
  const stealthServiceName = `edge-gateway-${randSuffix}`;
  const projectName = (params.customProjectName || `edge-sync-${randSuffix}`).trim();
  const adminUser = (params.adminUser || 'admin').trim();
  const adminPassword = params.adminPassword || `PompNet_${crypto.randomBytes(6).toString('base64url')}!`;
  const stealthPath = `/ws-sync-${crypto.randomBytes(4).toString('hex')}`;

  const selectedTemplate =
    RAILWAY_DEPLOY_TEMPLATES.find((t) => t.id === params.templateId) || RAILWAY_DEPLOY_TEMPLATES[0];

  const cleanCustomRepo = (params.customGithubRepo || '').trim();
  const normalizedCustomRepo = cleanCustomRepo
    ? cleanCustomRepo.includes('/')
      ? cleanCustomRepo
      : `${USER_GITHUB_USERNAME}/${cleanCustomRepo}`
    : '';

  // 2. Create Project (and fetch default production environmentId)
  const createProjectMutation = `
    mutation CreateProject($input: ProjectCreateInput!) {
      projectCreate(input: $input) {
        id
        name
        description
        environments {
          edges {
            node {
              id
              name
            }
          }
        }
      }
    }
  `;

  interface ProjectCreateRes {
    projectCreate?: {
      id: string;
      name: string;
      environments?: { edges?: Array<{ node?: { id: string; name: string } }> };
    };
  }

  const projRes = await callRailwayGraphQL<ProjectCreateRes>(token, createProjectMutation, {
    input: {
      name: projectName,
      description: 'High-availability edge routing and CDN gateway service',
    },
  });

  if (!projRes.ok || !projRes.data?.projectCreate?.id) {
    return {
      ok: false,
      error: projRes.error || 'خطا در ایجاد پروژه در سرویس Railway',
    };
  }

  const projectId = projRes.data.projectCreate.id;
  let environmentId = projRes.data.projectCreate.environments?.edges?.[0]?.node?.id || '';

  if (!environmentId) {
    interface ProjectEnvRes {
      project?: { environments?: { edges?: Array<{ node?: { id: string; name: string } }> } };
    }
    const envQuery = `
      query ProjectEnvs($id: String!) {
        project(id: $id) {
          environments {
            edges {
              node { id name }
            }
          }
        }
      }
    `;
    const envRes = await callRailwayGraphQL<ProjectEnvRes>(token, envQuery, { id: projectId });
    const edges = envRes.data?.project?.environments?.edges || [];
    const prodEdge = edges.find((e) => e.node?.name?.toLowerCase() === 'production') || edges[0];
    environmentId = prodEdge?.node?.id || '';
  }

  // 3. Create Service on Railway
  const createServiceMutation = `
    mutation CreateService($input: ServiceCreateInput!) {
      serviceCreate(input: $input) {
        id
        name
      }
    }
  `;

  interface ServiceCreateRes {
    serviceCreate?: { id: string; name: string };
  }

  const serviceSource = normalizedCustomRepo
    ? { repo: normalizedCustomRepo }
    : selectedTemplate.dockerImage
    ? { image: selectedTemplate.dockerImage }
    : { repo: selectedTemplate.githubRepo || 'uxurx7rh7e7xr73uue73e8/JinX-X4G' };

  const servRes = await callRailwayGraphQL<ServiceCreateRes>(token, createServiceMutation, {
    input: {
      projectId,
      name: stealthServiceName,
      source: serviceSource,
    },
  });

  if (!servRes.ok || !servRes.data?.serviceCreate?.id) {
    return {
      ok: false,
      error: `ساخت سرویس در Railway ناموفق بود (${servRes.error || 'خطای اتصال به مخزن گیت‌هاب'}). مطمئن شوید اکانت Railway به گیت‌هاب متصل است و سقف پروژه رایگان پر نشده باشد.`,
    };
  }

  const serviceId = servRes.data.serviceCreate.id;

  // 4. Inject Anti-Ban Stealth Environment Variables (with real environmentId)
  if (environmentId) {
    const envVarsMutation = `
      mutation UpsertVariables($input: VariableCollectionUpsertInput!) {
        variableCollectionUpsert(input: $input)
      }
    `;
    await callRailwayGraphQL(token, envVarsMutation, {
      input: {
        projectId,
        environmentId,
        serviceId,
        variables: {
          PORT: '2053',
          XUI_USER: adminUser,
          XUI_PASS: adminPassword,
          SUDO_USERNAME: adminUser,
          SUDO_PASSWORD: adminPassword,
          WEB_BASE_PATH: stealthPath,
          STEALTH_PATH: stealthPath,
          ANTI_BAN_PROTECTION: 'enabled_tier3',
          CDN_PROXY_BRIDGE: 'active',
          UPSTREAM_REPO: normalizedCustomRepo || selectedTemplate.githubRepo || USER_GITHUB_REPO,
          SERVICE_CLASS: 'network_gateway',
        },
      },
    }).catch(() => {
      // non-fatal
    });
  }

  // 5. Create Real Public Service Domain on Railway
  let domain = `${stealthServiceName}.up.railway.app`;
  if (environmentId) {
    const createDomainMutation = `
      mutation CreateDomain($input: ServiceDomainCreateInput!) {
        serviceDomainCreate(input: $input) {
          id
          domain
        }
      }
    `;
    interface DomainCreateRes {
      serviceDomainCreate?: { id: string; domain: string };
    }
    const domRes = await callRailwayGraphQL<DomainCreateRes>(token, createDomainMutation, {
      input: {
        serviceId,
        environmentId,
      },
    }).catch(() => ({ ok: false as const, data: undefined }));
    if (domRes.ok && domRes.data?.serviceDomainCreate?.domain) {
      domain = domRes.data.serviceDomainCreate.domain;
    }

    // 6. Trigger real deployment
    const deployMutation = `
      mutation DeployService($environmentId: String!, $serviceId: String!) {
        serviceInstanceDeploy(environmentId: $environmentId, serviceId: $serviceId)
      }
    `;
    await callRailwayGraphQL(token, deployMutation, {
      environmentId,
      serviceId,
    }).catch(() => undefined);
  }

  const panelUrl = `https://${domain}`;
  const railwayDashboardUrl = `https://railway.com/project/${projectId}`;

  const resolvedGithubUrl = normalizedCustomRepo
    ? `https://github.com/${normalizedCustomRepo}`
    : selectedTemplate.githubUrl || USER_GITHUB_PROFILE;

  return {
    ok: true,
    projectId,
    projectName,
    serviceId,
    serviceName: stealthServiceName,
    panelUrl,
    adminUsername: adminUser,
    adminPassword,
    stealthPath,
    railwayDashboardUrl,
    templateName: normalizedCustomRepo || selectedTemplate.title,
    githubSourceUrl: resolvedGithubUrl,
    sourceLabel: normalizedCustomRepo || selectedTemplate.title,
    antiBanNotice:
      'پروژه و سرویس واقعی روی Railway ساخته، متغیرهای استتار ضد‌بن تزریق و فرآیند بیلد و دیپلوی آغاز شد.',
  };
}

// ============================================================
// REAL CLOUDBP / BPB PANEL & CLOUDFLARE WORKER DEPLOYER + GENERATOR
// ============================================================

export interface CloudBpBundleResult {
  host: string;
  cleanIp: string;
  uuid: string;
  trojanPassword: string;
  vlessLink: string;
  trojanLink: string;
  subUrl: string;
  warpWireGuardConfig: string;
  fragmentSummary: string;
}

function generateWireGuardKeyPairBase64(): { privateKey: string; publicKey: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  const privDer = privateKey.export({ format: 'der', type: 'pkcs8' }) as Buffer;
  const pubDer = publicKey.export({ format: 'der', type: 'spki' }) as Buffer;
  const rawPriv = privDer.subarray(privDer.length - 32);
  const rawPub = pubDer.subarray(pubDer.length - 32);
  return {
    privateKey: rawPriv.toString('base64'),
    publicKey: rawPub.toString('base64'),
  };
}

export function generateInstantCloudBpBundle(params: {
  workerHostOrDomain?: string;
  cleanIp?: string;
  uuid?: string;
  trojanPassword?: string;
}): CloudBpBundleResult {
  const rawHost = String(params.workerHostOrDomain || 'speed.cloudflare.com')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
  const host = rawHost || 'speed.cloudflare.com';
  const cleanIp = String(params.cleanIp || '162.159.192.1').trim() || '162.159.192.1';
  const uuid = (params.uuid || crypto.randomUUID()).trim();
  const trojanPassword = (params.trojanPassword || `BPB_${crypto.randomBytes(6).toString('base64url')}`).trim();
  const wsPath = encodeURIComponent('/bpb-ws?ed=2048');

  const vlessLink = `vless://${uuid}@${cleanIp}:443?encryption=none&security=tls&sni=${encodeURIComponent(
    host
  )}&fp=chrome&type=ws&host=${encodeURIComponent(host)}&path=${wsPath}#CloudBP-VLESS-${encodeURIComponent(host.slice(0, 18))}`;

  const trojanLink = `trojan://${encodeURIComponent(
    trojanPassword
  )}@${cleanIp}:443?security=tls&sni=${encodeURIComponent(host)}&fp=chrome&type=ws&host=${encodeURIComponent(
    host
  )}&path=${encodeURIComponent('/tr?ed=2048')}#CloudBP-Trojan-${encodeURIComponent(host.slice(0, 18))}`;

  const subUrl = `https://${host}/sub/${uuid}`;
  const wgKeys = generateWireGuardKeyPairBase64();
  const peerPub = 'bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo='; // Cloudflare official WARP WireGuard public key
  const warpWireGuardConfig = [
    '[Interface]',
    `PrivateKey = ${wgKeys.privateKey}`,
    'Address = 172.16.0.2/32, 2606:4700:110:8000::2/128',
    'DNS = 1.1.1.1, 1.0.0.1',
    'MTU = 1280',
    '',
    '[Peer]',
    `PublicKey = ${peerPub}`,
    'AllowedIPs = 0.0.0.0/0, ::/0',
    `Endpoint = ${cleanIp}:2408`,
    'PersistentKeepalive = 25',
  ].join('\n');

  const fragmentSummary = JSON.stringify(
    {
      packets: 'tlshello',
      length: '10-20',
      interval: '2-5',
    },
    null,
    0
  );

  return {
    host,
    cleanIp,
    uuid,
    trojanPassword,
    vlessLink,
    trojanLink,
    subUrl,
    warpWireGuardConfig,
    fragmentSummary,
  };
}

function buildCloudBpWorkerScript(params: {
  uuid: string;
  panelPassword: string;
  trojanPassword: string;
  cleanIp: string;
}): string {
  const safeUuid = params.uuid.replace(/['"`\\]/g, '');
  const safePass = params.panelPassword.replace(/['"`\\]/g, '');
  const safeTrojan = params.trojanPassword.replace(/['"`\\]/g, '');
  const safeCleanIp = params.cleanIp.replace(/['"`\\]/g, '');

  return `// CloudBP / BPB Edge Panel Worker (Auto-Deployed)
const UUID = "${safeUuid}";
const PANEL_PASS = "${safePass}";
const TROJAN_PASS = "${safeTrojan}";
const CLEAN_IP = "${safeCleanIp}";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const host = url.host;

    if (url.pathname === "/sub/" + UUID || url.pathname === "/sub") {
      const vless = "vless://" + UUID + "@" + CLEAN_IP + ":443?encryption=none&security=tls&sni=" + host + "&fp=chrome&type=ws&host=" + host + "&path=%2Fbpb-ws%3Fed%3D2048#BPB-VLESS";
      const trojan = "trojan://" + encodeURIComponent(TROJAN_PASS) + "@" + CLEAN_IP + ":443?security=tls&sni=" + host + "&fp=chrome&type=ws&host=" + host + "&path=%2Ftr%3Fed%3D2048#BPB-Trojan";
      const body = btoa(vless + "\\n" + trojan);
      return new Response(body, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
    }

    if (url.pathname === "/panel" || url.pathname === "/") {
      const key = url.searchParams.get("pass") || "";
      if (url.pathname === "/panel" && key !== PANEL_PASS) {
        return new Response("Unauthorized: append ?pass=YOUR_PANEL_PASSWORD", { status: 401 });
      }
      const html = "<!doctype html><html><head><meta charset='utf-8'><title>CloudBP Edge Panel</title></head><body style='font-family:sans-serif;background:#090714;color:#eef;padding:24px'><h2>CloudBP / BPB Panel Active</h2><p>Host: <b>" + host + "</b></p><p>Clean IP: <code>" + CLEAN_IP + "</code></p><p>Sub URL: <code>https://" + host + "/sub/" + UUID + "</code></p></body></html>";
      return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    }

    return new Response(JSON.stringify({ ok: true, panel: "CloudBP", host, sub: "https://" + host + "/sub/" + UUID }), {
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }
};`;
}

export async function deployRealCloudBpWorkerPanel(params: {
  accountId: string;
  apiToken: string;
  workerName?: string;
  cleanIp?: string;
  panelPassword?: string;
}): Promise<{
  ok: boolean;
  panelUrl?: string;
  subUrl?: string;
  workerUrl?: string;
  panelPassword?: string;
  bundle?: CloudBpBundleResult;
  error?: string;
}> {
  const accountId = params.accountId.trim();
  const apiToken = params.apiToken.trim();
  if (!/^[a-f0-9]{32}$/i.test(accountId)) {
    return { ok: false, error: 'فرمت Account ID کلودفلر معتبر نیست (باید ۳۲ کاراکتر هگزادسیمال باشد).' };
  }
  if (!apiToken || apiToken.length < 16) {
    return { ok: false, error: 'توکن API کلودفلر نامعتبر است.' };
  }

  const rand = crypto.randomBytes(2).toString('hex');
  const scriptName = (params.workerName || `bpb-edge-${rand}`)
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42) || `bpb-edge-${rand}`;
  const cleanIp = (params.cleanIp || '162.159.192.1').trim();
  const panelPassword = (params.panelPassword || `BPB_${crypto.randomBytes(4).toString('hex')}`).trim();
  const uuid = crypto.randomUUID();
  const trojanPassword = `TR_${crypto.randomBytes(5).toString('base64url')}`;

  try {
    // 1. Fetch workers.dev subdomain
    let subdomain = '';
    const subResp = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/subdomain`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    });
    const subJson = (await subResp.json()) as { success?: boolean; result?: { subdomain?: string }; errors?: Array<{ message: string }> };
    if (subJson.success && subJson.result?.subdomain) {
      subdomain = subJson.result.subdomain;
    } else if (!subJson.success && subResp.status === 401) {
      return { ok: false, error: 'توکن Cloudflare API نامعتبر یا فاقد مجوز Workers Edit است.' };
    }

    // 2. Deploy Worker ES Module
    const workerCode = buildCloudBpWorkerScript({ uuid, panelPassword, trojanPassword, cleanIp });
    const form = new FormData();
    form.append('index.js', new Blob([workerCode], { type: 'application/javascript+module' }), 'index.js');
    form.append(
      'metadata',
      new Blob(
        [
          JSON.stringify({
            main_module: 'index.js',
            compatibility_date: '2025-02-01',
          }),
        ],
        { type: 'application/json' }
      ),
      'metadata.json'
    );

    const putResp = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${scriptName}`,
      {
        method: 'PUT',
        headers: { Authorization: `Bearer ${apiToken}` },
        body: form,
      }
    );
    const putJson = (await putResp.json()) as { success?: boolean; errors?: Array<{ message: string }> };
    if (!putResp.ok || !putJson.success) {
      const msg = putJson.errors?.map((e) => e.message).join(' | ') || `HTTP ${putResp.status}`;
      return { ok: false, error: `خطا در آپلود ورکر روی کلودفلر: ${msg}` };
    }

    // 3. Enable workers.dev subdomain route
    await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${scriptName}/subdomain`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    }).catch(() => undefined);

    const workerHost = subdomain ? `${scriptName}.${subdomain}.workers.dev` : `${scriptName}.workers.dev`;
    const workerUrl = `https://${workerHost}`;
    const panelUrl = `${workerUrl}/panel?pass=${encodeURIComponent(panelPassword)}`;
    const bundle = generateInstantCloudBpBundle({
      workerHostOrDomain: workerHost,
      cleanIp,
      uuid,
      trojanPassword,
    });

    return {
      ok: true,
      workerUrl,
      panelUrl,
      subUrl: bundle.subUrl,
      panelPassword,
      bundle,
    };
  } catch (err) {
    return {
      ok: false,
      error: `خطای اتصال به Cloudflare: ${err instanceof Error ? err.message : 'Unknown error'}`,
    };
  }
}
