// In-memory session token store (never stored in localStorage/sessionStorage)
let inMemoryAuthToken: string | null = null;

const API_BASE_STORAGE_KEY = 'pompnet_api_base';
export const DEFAULT_GITHUB_PAGES_BACKEND = 'https://ais-pre-tzldgcnrqvs3p3cqhiazcb-1017788827084.europe-west2.run.app';
export const FALLBACK_GITHUB_PAGES_BACKEND = 'https://ais-pre-tzldgcnrqvs3p3cqhiazcb-1017788827084.europe-west2.run.app';
let sessionWorkingBackendOverride: string | null = null;
let explicitQueryApiUrl: string = '';

function normalizeBaseUrl(raw: string | null | undefined): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function isGitHubPagesHost(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.toLowerCase().endsWith('.github.io');
}

function hasExplicitSavedApiBase(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(normalizeBaseUrl(window.localStorage.getItem(API_BASE_STORAGE_KEY)));
  } catch {
    return false;
  }
}

// Allow overriding backend API server via ?api=https://your-server.com
if (typeof window !== 'undefined') {
  try {
    const params = new URLSearchParams(window.location.search);
    const apiParam = normalizeBaseUrl(params.get('api'));
    if (apiParam) {
      explicitQueryApiUrl = apiParam;
      window.localStorage.setItem(API_BASE_STORAGE_KEY, apiParam);
    } else if (!isGitHubPagesHost()) {
      // Never let a stale GitHub Pages API override hijack same-origin Preview/Cloud Run requests
      const existing = normalizeBaseUrl(window.localStorage.getItem(API_BASE_STORAGE_KEY));
      if (existing) {
        window.localStorage.removeItem(API_BASE_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage restriction
  }
}

export function getApiBaseUrl(): string {
  // When hosted directly by Express/Vite (AI Studio Preview, Cloud Run, localhost, Cloudflare Worker),
  // always use same-origin relative /api/* routes unless ?api= was explicitly passed in the current URL.
  if (!isGitHubPagesHost()) {
    return explicitQueryApiUrl || '';
  }
  if (typeof window !== 'undefined') {
    try {
      const saved = normalizeBaseUrl(window.localStorage.getItem(API_BASE_STORAGE_KEY));
      if (saved) return saved;
    } catch {
      // ignore storage restriction
    }
  }
  if (sessionWorkingBackendOverride) {
    return sessionWorkingBackendOverride;
  }
  const envBase = normalizeBaseUrl(
    (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL
  );
  if (envBase && !/mohammadpompnetpanel\.paroond\.ir/i.test(envBase)) return envBase;
  return DEFAULT_GITHUB_PAGES_BACKEND;
}

export function setApiBaseUrl(url: string | null): void {
  sessionWorkingBackendOverride = null;
  explicitQueryApiUrl = '';
  if (typeof window === 'undefined') return;
  try {
    const clean = normalizeBaseUrl(url);
    if (clean) {
      window.localStorage.setItem(API_BASE_STORAGE_KEY, clean);
      if (!isGitHubPagesHost()) {
        explicitQueryApiUrl = clean;
      }
    } else {
      window.localStorage.removeItem(API_BASE_STORAGE_KEY);
    }
  } catch {
    // ignore storage restriction
  }
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBaseUrl();
  if (!base) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

function isNetworkFetchError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return err.name === 'TypeError' || msg.includes('failed to fetch') || msg.includes('load failed') || msg.includes('network');
}

async function fetchParsedJson<T>(url: string, options: RequestInit, headers: Record<string, string>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers,
    });
  } catch (err) {
    if (isNetworkFetchError(err)) {
      // Single quick retry for transient proxy/network hiccups
      await new Promise((r) => setTimeout(r, 300));
      res = await fetch(url, {
        ...options,
        headers,
      });
    } else {
      throw err;
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) {
      throw new Error(`خطای سرور (${res.status})`);
    }
    if (url.includes('/api/')) {
      throw new Error('پاسخ JSON از سرور بک‌اند دریافت نشد. اتصال دامنه یا سرور بک‌اند را بررسی کنید.');
    }
    return (await res.text()) as unknown as T;
  }

  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `خطای درخواست (${res.status})`);
  }
  return data;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };

  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }

  const primaryUrl = resolveApiUrl(path);
  try {
    return await fetchParsedJson<T>(primaryUrl, options, headers);
  } catch (primaryErr) {
    // If an explicit ?api= failed on a non-GitHub-Pages host, fall back to same-origin /api/*
    if (!isGitHubPagesHost() && explicitQueryApiUrl && !/^https?:\/\//i.test(path) && isNetworkFetchError(primaryErr)) {
      try {
        explicitQueryApiUrl = '';
        return await fetchParsedJson<T>(path, options, headers);
      } catch {
        // Keep trying/handling below
      }
    }

    if (
      isGitHubPagesHost() &&
      !hasExplicitSavedApiBase() &&
      !sessionWorkingBackendOverride &&
      !/^https?:\/\//i.test(path) &&
      FALLBACK_GITHUB_PAGES_BACKEND &&
      !primaryUrl.startsWith(FALLBACK_GITHUB_PAGES_BACKEND)
    ) {
      const fallbackUrl = `${FALLBACK_GITHUB_PAGES_BACKEND}${path.startsWith('/') ? path : `/${path}`}`;
      try {
        const res = await fetchParsedJson<T>(fallbackUrl, options, headers);
        sessionWorkingBackendOverride = FALLBACK_GITHUB_PAGES_BACKEND;
        return res;
      } catch {
        // Keep original error if fallback also fails
      }
    }

    if (isNetworkFetchError(primaryErr)) {
      if (isGitHubPagesHost()) {
        throw new Error(
          'ارتباط مستقیم GitHub Pages با سرور بک‌اند برقرار نشد (سرور انتخاب‌شده در دسترس نیست یا مسدود است). لطفاً در کادر زیر آدرس سرور فعال را ثبت کنید یا مستقیماً از لینک سرور ابری اصلی استفاده کنید.'
        );
      }
      throw new Error('ارتباط موقت با سرور برقرار نشد. لطفاً دوباره تلاش کنید.');
    }
    throw primaryErr;
  }
}
