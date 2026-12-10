// In-memory session token store (never stored in localStorage/sessionStorage)
let inMemoryAuthToken: string | null = null;

const API_BASE_STORAGE_KEY = 'pompnet_api_base';
export const DEFAULT_GITHUB_PAGES_BACKEND = 'https://mohammadpompnetpanel.paroond.ir';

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

// Allow overriding backend API server via ?api=https://your-server.com
if (typeof window !== 'undefined') {
  try {
    const params = new URLSearchParams(window.location.search);
    const apiParam = normalizeBaseUrl(params.get('api'));
    if (apiParam) {
      window.localStorage.setItem(API_BASE_STORAGE_KEY, apiParam);
    }
  } catch {
    // ignore storage restriction
  }
}

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    try {
      const saved = normalizeBaseUrl(window.localStorage.getItem(API_BASE_STORAGE_KEY));
      if (saved) return saved;
    } catch {
      // ignore storage restriction
    }
  }
  const envBase = normalizeBaseUrl(
    (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL
  );
  if (envBase) return envBase;
  if (isGitHubPagesHost()) {
    return DEFAULT_GITHUB_PAGES_BACKEND;
  }
  return '';
}

export function setApiBaseUrl(url: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = normalizeBaseUrl(url);
    if (clean) {
      window.localStorage.setItem(API_BASE_STORAGE_KEY, clean);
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

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };

  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }

  const res = await fetch(resolveApiUrl(path), {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) {
      throw new Error(`خطای سرور (${res.status})`);
    }
    return (await res.text()) as unknown as T;
  }

  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `خطای درخواست (${res.status})`);
  }
  return data;
}
