import { expect, test } from '@playwright/test';
import { editor, groupWithPage, invitePath, newUser, openPage, typeParagraph } from './helpers';

const multi = process.env.E2E_MULTI === '1';
// In multi-instance mode, Nginx pins :8081 to server 1 and :8082 to server 2.
const BASE_A = multi ? 'http://localhost:8081' : undefined;
const BASE_B = multi ? 'http://localhost:8082' : undefined;

test('two browsers: invite, both type, each sees the other’s text and named cursor within 1 s @multi', async ({ browser }) => {
  const alice = await newUser(browser, 'Alice', BASE_A);
  const bob = await newUser(browser, 'Bob', BASE_B);
  if (multi) {
    // Prove the two users really are on different instances.
    const a = await (await alice.context.request.get('/api/health')).json();
    const b = await (await bob.context.request.get('/api/health')).json();
    expect(a.instanceId).not.toBe(b.instanceId);
  }
  const f = await groupWithPage(alice);

  // Bob accepts the invite through the UI.
  await bob.page.goto(await invitePath(alice, f.groupId, 'editor'));
  await bob.page.getByTestId('accept-invite').click();
  await expect(bob.page).toHaveURL(new RegExp(`/g/${f.groupId}$`));

  await openPage(alice, f.url);
  await openPage(bob, f.url);

  await typeParagraph(alice.page, 'Alice: mitochondria');
  await expect(editor(bob.page)).toContainText('Alice: mitochondria', { timeout: 1000 });
  await expect(bob.page.locator('.collaboration-carets__label', { hasText: 'Alice' })).toBeVisible({ timeout: 1000 });

  await typeParagraph(bob.page, 'Bob: ribosomes');
  await expect(editor(alice.page)).toContainText('Bob: ribosomes', { timeout: 1000 });
  await expect(alice.page.locator('.collaboration-carets__label', { hasText: 'Bob' })).toBeVisible({ timeout: 1000 });

  await alice.context.close();
  await bob.context.close();
});

test('offline edits merge when the connection comes back', async ({ browser }) => {
  const alice = await newUser(browser, 'Alice');
  const bob = await newUser(browser, 'Bob');
  const f = await groupWithPage(alice);
  await bob.api('POST', `/invites/${(await invitePath(alice, f.groupId, 'editor')).split('/').pop()}/accept`, {});
  await openPage(alice, f.url);
  await openPage(bob, f.url);

  await alice.context.setOffline(true);
  await expect(alice.page.getByTestId('connection-badge')).toHaveAttribute('data-status', 'offline');
  await expect(alice.page.getByTestId('connection-badge')).toContainText('Offline');
  await typeParagraph(alice.page, 'Written on the train without signal');
  await typeParagraph(bob.page, 'Bob typed this meanwhile');
  await bob.page.waitForTimeout(500);
  await expect(editor(alice.page)).not.toContainText('Bob typed this meanwhile');

  await alice.context.setOffline(false);
  await expect(alice.page.getByTestId('connection-badge')).toHaveAttribute('data-status', 'live', { timeout: 20_000 });
  for (const p of [alice.page, bob.page]) {
    await expect(editor(p)).toContainText('Written on the train without signal', { timeout: 10_000 });
    await expect(editor(p)).toContainText('Bob typed this meanwhile', { timeout: 10_000 });
  }

  // And the merged content survives a reload (it was persisted on the server).
  await bob.page.waitForTimeout(3000);
  await bob.page.reload();
  await expect(editor(bob.page)).toContainText('Written on the train without signal');
  await alice.context.close();
  await bob.context.close();
});
