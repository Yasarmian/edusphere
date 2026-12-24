'use client';
/**
 * Browser API client. Requests go to the same origin (/api/v1, proxied by Next to the API) so the
 * HTTP-only auth cookies work. State-changing requests carry the CSRF double-submit header.
 * A 401 triggers one silent refresh; if that fails the user is sent to the login page.
 */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
  /** field → message map for form errors */
  get fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    if (Array.isArray(this.details)) for (const d of this.details) if (d && typeof d === 'object' && 'path' in d) out[String((d as { path: string }).path)] = String((d as { message: string }).message);
    return out;
  }
}

export interface Paged<T> { data: T[]; meta: { page: number; pageSize: number; total: number; totalPages: number } }

function csrfToken() {
  const m = document.cookie.match(/(?:^|;\s*)es_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  refreshing ??= fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include', headers: { 'x-csrf-token': csrfToken() } })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

const AUTH_PATHS = ['/auth/login', '/auth/refresh', '/auth/forgot-password', '/auth/reset-password', '/auth/verify-email'];

export async function raw(method: string, path: string, body?: unknown, retry = true): Promise<Response> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['x-csrf-token'] = csrfToken();
  if (body !== undefined && !isForm) headers['content-type'] = 'application/json';
  const res = await fetch(`/api/v1${path}`, { method, credentials: 'include', headers, body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body) });
  if (res.status === 401 && retry && !AUTH_PATHS.some((p) => path.startsWith(p))) {
    if (await refresh()) return raw(method, path, body, false);
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    }
  }
  return res;
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok || json.success === false) {
    const e = json.error ?? {};
    throw new ApiError(res.status, e.code ?? 'HTTP_ERROR', e.message ?? `Request failed (${res.status})`, e.details);
  }
  return json as T;
}

export const api = {
  async get<T>(path: string, params?: Record<string, unknown>): Promise<T> {
    return (await parse<{ data: T }>(await raw('GET', withQuery(path, params)))).data;
  },
  async paged<T>(path: string, params?: Record<string, unknown>): Promise<Paged<T>> {
    return parse<Paged<T>>(await raw('GET', withQuery(path, params)));
  },
  async post<T = unknown>(path: string, body?: unknown): Promise<T> {
    return (await parse<{ data: T }>(await raw('POST', path, body ?? {}))).data;
  },
  async put<T = unknown>(path: string, body?: unknown): Promise<T> {
    return (await parse<{ data: T }>(await raw('PUT', path, body ?? {}))).data;
  },
  async patch<T = unknown>(path: string, body?: unknown): Promise<T> {
    return (await parse<{ data: T }>(await raw('PATCH', path, body ?? {}))).data;
  },
  async del<T = unknown>(path: string): Promise<T> {
    return (await parse<{ data: T }>(await raw('DELETE', path))).data;
  },
  /** Downloads a binary (PDF, CSV, XLSX) through the authenticated session and opens or saves it. */
  async download(path: string, params?: Record<string, unknown>, opts: { open?: boolean; filename?: string } = {}) {
    const res = await raw('GET', withQuery(path, params));
    if (!res.ok) await parse(res);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const cd = res.headers.get('content-disposition') ?? '';
    const name = opts.filename ?? decodeURIComponent(cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/)?.[1] ?? 'download');
    if (opts.open ?? blob.type === 'application/pdf') window.open(url, '_blank', 'noopener');
    else Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};

export function withQuery(path: string, params?: Record<string, unknown>) {
  if (!params) return path;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `${path}${path.includes('?') ? '&' : '?'}${s}` : path;
}

export function errorMessage(e: unknown) {
  if (e instanceof ApiError) {
    const extra = Array.isArray(e.details) && e.details.every((d) => typeof d === 'string') ? ` ${(e.details as string[]).join(' ')}` : '';
    return e.message + extra;
  }
  return e instanceof Error ? e.message : 'Something went wrong';
}
