import type { z } from 'zod';
import { authResponseSchema, type ErrorCode } from '@conote/shared';
import { useAuth } from '../features/auth/authStore';
import { useUi } from './uiStore';

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api';

/** WebSocket base: VITE_WS_URL in production (direct to the server), same origin in dev. */
export function wsBase(): string {
  const configured = import.meta.env.VITE_WS_URL as string | undefined;
  if (configured) return configured.replace(/\/$/, '');
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'NETWORK',
    message: string,
  ) {
    super(message);
  }
  get isNetwork() {
    return this.code === 'NETWORK';
  }
}

interface RequestOptions<S extends z.ZodType | undefined> {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  body?: unknown;
  schema?: S;
  /** Skip the access token (login, signup, public pages). */
  anonymous?: boolean;
}

let refreshing: Promise<boolean> | null = null;

/**
 * Exchanges the httpOnly refresh cookie for a new access token. Calls are de-duplicated in this tab
 * and serialised across tabs with the Web Locks API, so two tabs never rotate the same token at once
 * (which the server would treat as token theft).
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const run = async () => {
      const res = await rawFetch('/auth/refresh', { method: 'POST' });
      if (res.status === 200) {
        const data = authResponseSchema.parse(await res.json());
        useAuth.getState().setSession(data.accessToken, data.user);
        return true;
      }
      useAuth.getState().clear();
      return false;
    };
    try {
      return navigator.locks ? await navigator.locks.request('conote-refresh', run) : await run();
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function rawFetch(path: string, init: RequestInit): Promise<Response> {
  // If the first request takes over 3 s, the free-tier server is probably waking up.
  const slow = setTimeout(() => useUi.getState().setWaking(true), 3000);
  try {
    return await fetch(`${API_BASE}${path}`, { credentials: 'include', ...init });
  } catch {
    throw new ApiError(0, 'NETWORK', 'You appear to be offline');
  } finally {
    clearTimeout(slow);
    useUi.getState().setWaking(false);
  }
}

async function send(path: string, opts: RequestOptions<z.ZodType | undefined>): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const token = useAuth.getState().accessToken;
  if (token && !opts.anonymous) headers.authorization = `Bearer ${token}`;
  return rawFetch(path, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

/** Calls the REST API. Refreshes the access token once on 401 and retries. */
export async function api<S extends z.ZodType | undefined = undefined>(
  path: string,
  opts: RequestOptions<S> = {},
): Promise<S extends z.ZodType ? z.output<S> : unknown> {
  let res = await send(path, opts);
  if (res.status === 401 && !opts.anonymous && !path.startsWith('/auth/')) {
    if (await refreshSession()) res = await send(path, opts);
  }
  const text = await res.text();
  const data: unknown = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = (data as { error?: { code: ErrorCode; message: string } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'INTERNAL', err?.message ?? `Request failed (${res.status})`);
  }
  return (opts.schema ? opts.schema.parse(data) : data) as S extends z.ZodType ? z.output<S> : unknown;
}
