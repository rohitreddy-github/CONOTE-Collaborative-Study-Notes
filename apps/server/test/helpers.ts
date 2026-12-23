import type { AddressInfo } from 'node:net';
import { PrismaClient } from '@prisma/client';
import { loadConfig } from '../src/config';
import { createServer, type ConoteServer, type ServerOptions } from '../src/app';
import type { EmailMessage } from '../src/lib/email';

export const testDb = new PrismaClient();

/** Empties every table between tests. */
export async function resetDb(): Promise<void> {
  await testDb.$executeRawUnsafe(`
    TRUNCATE notifications, comments, comment_threads, flashcards, page_views, attachments,
      page_versions, pages, notebooks, invites, group_members, groups, refresh_tokens,
      password_resets, users RESTART IDENTITY CASCADE`);
}

export interface TestServer {
  server: ConoteServer;
  url: string;
  wsUrl: string;
  emails: EmailMessage[];
  stop(): Promise<void>;
}

/** Starts a full server (REST + WebSockets) on a random port, with fast sync timings. */
export async function startServer(opts: ServerOptions & { instanceId?: string } = {}): Promise<TestServer> {
  const config = loadConfig({ ...process.env, ...(opts.instanceId ? { INSTANCE_ID: opts.instanceId } : {}) });
  const server = await createServer(config, {
    runJobs: false,
    timings: { persistDebounceMs: 300, unloadDelayMs: 500, ...opts.timings },
  });
  const emails: EmailMessage[] = [];
  server.ctx.mailer = { send: async (m) => void emails.push(m) };
  await server.listen(0, '127.0.0.1');
  const { port } = server.app.server.address() as AddressInfo;
  return {
    server,
    url: `http://127.0.0.1:${port}/api`,
    wsUrl: `ws://127.0.0.1:${port}`,
    emails,
    stop: () => server.stop(),
  };
}

/** A tiny API client that keeps the refresh cookie like a browser would. */
export class ApiClient {
  accessToken: string | null = null;
  refreshCookie: string | null = null;
  userId = '';

  /** `base` is public so a test can point the same logged-in client at a restarted server. */
  constructor(public base: string) {}

  async request<T = unknown>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (this.accessToken) headers.authorization = `Bearer ${this.accessToken}`;
    if (this.refreshCookie && path.startsWith('/auth')) headers.cookie = `conote_rt=${this.refreshCookie}`;
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const match = /^conote_rt=([^;]*)/.exec(c);
      if (match) this.refreshCookie = match[1] || null;
    }
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
  }

  get = <T = unknown>(path: string) => this.request<T>('GET', path);
  post = <T = unknown>(path: string, body: unknown = {}) => this.request<T>('POST', path, body);
  patch = <T = unknown>(path: string, body: unknown) => this.request<T>('PATCH', path, body);
  del = <T = unknown>(path: string, body?: unknown) => this.request<T>('DELETE', path, body);

  async signup(name: string, email: string, password = 'correct-horse-battery'): Promise<this> {
    const res = await this.post<{ accessToken: string; user: { id: string } }>('/auth/signup', { name, email, password });
    if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
    this.accessToken = res.body.accessToken;
    this.userId = res.body.user.id;
    return this;
  }

  async syncTicket(pageId: string): Promise<string> {
    const res = await this.post<{ ticket: string }>('/sync-ticket', { pageId });
    if (res.status !== 200) throw new Error(`ticket failed: ${res.status}`);
    return res.body.ticket;
  }
}

let counter = 0;
export const uniqueEmail = (name: string) => `${name}-${Date.now()}-${counter++}@example.com`;

/** owner, editor, viewer and a non-member, plus a group, a notebook and a page. */
export async function fixture(base: string) {
  const owner = await new ApiClient(base).signup('Olivia', uniqueEmail('owner'));
  const editor = await new ApiClient(base).signup('Ed', uniqueEmail('editor'));
  const viewer = await new ApiClient(base).signup('Vera', uniqueEmail('viewer'));
  const stranger = await new ApiClient(base).signup('Sam', uniqueEmail('stranger'));
  const group = (await owner.post<{ id: string }>('/groups', { name: 'Test group' })).body;
  for (const [client, role] of [
    [editor, 'editor'],
    [viewer, 'viewer'],
  ] as const) {
    const invite = await owner.post<{ url: string }>(`/groups/${group.id}/invites`, { role, expiresIn: '7d' });
    const token = invite.body.url.split('/invite/')[1]!;
    const accepted = await client.post(`/invites/${token}/accept`);
    if (accepted.status !== 200) throw new Error(`accept failed ${accepted.status}`);
  }
  const notebooks = (await owner.get<{ id: string }[]>(`/groups/${group.id}/notebooks`)).body;
  const notebookId = notebooks[0]!.id;
  const page = (await owner.post<{ id: string }>(`/notebooks/${notebookId}/pages`, { template: 'blank' })).body;
  return { owner, editor, viewer, stranger, groupId: group.id, notebookId, pageId: page.id };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
