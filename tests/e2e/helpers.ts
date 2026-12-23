import { expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';

export const PASSWORD = 'correct-horse-battery';

let counter = 0;
export function uniqueEmail(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now()}-${process.pid}-${counter}@e2e.test`;
}

export interface TestUser {
  context: BrowserContext;
  page: Page;
  token: string;
  id: string;
  name: string;
  email: string;
  /** Calls the API with this user's access token. */
  api<T = unknown>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T>;
}

async function call<T>(request: APIRequestContext, token: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await request.fetch(`/api${path}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { data: body }),
  });
  if (!res.ok()) throw new Error(`${method} ${path} → ${res.status()} ${await res.text()}`);
  return (res.status() === 204 ? undefined : await res.json()) as T;
}

/**
 * A new user in a fresh browser context. Signs up through the API (the signup UI is covered by
 * its own test); the refresh cookie lands in the context, so the app opens logged in.
 */
export async function newUser(browser: Browser, name: string, baseURL?: string): Promise<TestUser> {
  const context = await browser.newContext(baseURL ? { baseURL } : {});
  const email = uniqueEmail(name.toLowerCase());
  const res = await context.request.post('/api/auth/signup', { data: { name, email, password: PASSWORD } });
  expect(res.status(), await res.text()).toBe(201);
  const { accessToken, user } = (await res.json()) as { accessToken: string; user: { id: string } };
  const page = await context.newPage();
  return {
    context,
    page,
    token: accessToken,
    id: user.id,
    name,
    email,
    api: (method, path, body) => call(context.request, accessToken, method, path, body),
  };
}

export interface Fixture {
  groupId: string;
  notebookId: string;
  pageId: string;
  url: string;
}

/** A group with one page, owned by `owner`. */
export async function groupWithPage(owner: TestUser, template = 'blank'): Promise<Fixture> {
  const group = await owner.api<{ id: string }>('POST', '/groups', { name: `Group ${Date.now()}` });
  const notebooks = await owner.api<{ id: string }[]>('GET', `/groups/${group.id}/notebooks`);
  const notebookId = notebooks[0]!.id;
  const page = await owner.api<{ id: string }>('POST', `/notebooks/${notebookId}/pages`, { template });
  return { groupId: group.id, notebookId, pageId: page.id, url: `/g/${group.id}/p/${page.id}` };
}

/** Creates an invite as `owner` and returns its path (/invite/<token>). */
export async function invitePath(owner: TestUser, groupId: string, role: 'editor' | 'viewer'): Promise<string> {
  const invite = await owner.api<{ url: string }>('POST', `/groups/${groupId}/invites`, { role, expiresIn: '7d' });
  return new URL(invite.url).pathname;
}

export async function joinViaApi(user: TestUser, path: string): Promise<void> {
  await user.api('POST', `/invites/${path.split('/').pop()}/accept`, {});
}

/** Opens a page and waits until the editor is live. */
export async function openPage(user: TestUser, url: string, status: 'live' | 'readonly' = 'live'): Promise<void> {
  await user.page.goto(url);
  await expect(user.page.getByTestId('connection-badge')).toHaveAttribute('data-status', status, { timeout: 20_000 });
  await expect(user.page.getByTestId('editor')).toBeVisible();
}

/** The page's own editor (version previews render a second, read-only one inside a dialog). */
export function editor(page: Page) {
  return page.locator('#root').getByTestId('editor');
}

/** Puts the caret at the end of the document and types a new paragraph. */
export async function typeParagraph(page: Page, text: string): Promise<void> {
  const ed = editor(page);
  await ed.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type(text, { delay: 15 });
}

/** Selects the first occurrence of `text` inside the editor. */
export async function selectText(page: Page, text: string): Promise<void> {
  await page.evaluate((needle) => {
    const root = document.querySelector('[data-testid="editor"]');
    if (!root) throw new Error('no editor');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const i = node.textContent?.indexOf(needle) ?? -1;
      if (i >= 0) {
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + needle.length);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
        return;
      }
    }
    throw new Error(`text not found: ${needle}`);
  }, text);
  // ProseMirror picks up DOM selection changes on selectionchange; give it a tick.
  await page.waitForTimeout(150);
}
