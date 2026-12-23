import { expect, test } from '@playwright/test';
import { editor, groupWithPage, invitePath, joinViaApi, newUser, openPage, selectText, typeParagraph } from './helpers';

test('a comment with an @mention gives the other user a notification badge', async ({ browser }) => {
  const alice = await newUser(browser, 'Alice');
  const bob = await newUser(browser, 'Bobby');
  const f = await groupWithPage(alice);
  await joinViaApi(bob, await invitePath(alice, f.groupId, 'editor'));
  // Joining sends an "added to group" notification; clear it so the badge starts empty.
  await bob.api('POST', '/notifications/read-all', {});
  await bob.page.goto('/');
  await expect(bob.page.getByTestId('notification-bell')).toBeVisible();
  await expect(bob.page.getByTestId('unread-count')).toHaveCount(0);

  await openPage(alice, f.url);
  await typeParagraph(alice.page, 'The Krebs cycle produces ATP');
  await selectText(alice.page, 'Krebs cycle');
  await alice.page.getByTestId('bubble-menu').getByRole('button', { name: 'Comment' }).click();
  const input = alice.page.getByTestId('comment-input');
  await input.pressSequentially('Can you check this @Bob', { delay: 20 });
  await expect(alice.page.getByRole('listbox', { name: 'Mention a member' })).toContainText('Bobby');
  await input.press('Enter');
  await input.pressSequentially(' please');
  await alice.page.getByRole('button', { name: 'Send' }).click();
  await expect(alice.page.getByTestId('thread')).toContainText('@Bobby');
  await expect(alice.page.locator('.comment-anchor')).toContainText('Krebs cycle');

  // Bob's badge updates live over /user-events.
  await expect(bob.page.getByTestId('unread-count')).toHaveText('1', { timeout: 5000 });
  await bob.page.getByTestId('notification-bell').click();
  // The bell's menu lists it (a live toast shows the same text).
  await expect(bob.page.getByRole('button', { name: /Alice mentioned you/ })).toBeVisible();
  await alice.context.close();
  await bob.context.close();
});

test('version history: save, change, restore brings the old text back', async ({ browser }) => {
  const user = await newUser(browser, 'Historian');
  const f = await groupWithPage(user);
  await openPage(user, f.url);
  await typeParagraph(user.page, 'Original sentence');

  user.page.on('dialog', (d) => void d.accept('Before edits'));
  await user.page.getByTestId('open-history').click();
  await user.page.getByTestId('save-version').click();
  await expect(user.page.getByTestId('version-list')).toContainText('Before edits');

  await editor(user.page).click();
  await user.page.keyboard.press('Control+a');
  await user.page.keyboard.type('Completely rewritten');
  await expect(editor(user.page)).not.toContainText('Original sentence');

  await user.page.getByTestId('version-list').getByText('Before edits').click();
  await expect(user.page.getByRole('dialog')).toContainText('Original sentence');
  await user.page.getByTestId('restore-version').click();
  await expect(editor(user.page)).toContainText('Original sentence', { timeout: 10_000 });
  await expect(editor(user.page)).not.toContainText('Completely rewritten');
  // Nothing was deleted: a "restore" version was added.
  await expect(user.page.getByTestId('version-list')).toContainText('restore');
  await user.context.close();
});

test('flashcard: create from a selection, then review it', async ({ browser }) => {
  const user = await newUser(browser, 'Student');
  const f = await groupWithPage(user);
  await openPage(user, f.url);
  await typeParagraph(user.page, 'Osmosis is the movement of water');
  await selectText(user.page, 'Osmosis');
  await user.page.getByTestId('bubble-menu').getByRole('button', { name: 'Make flashcard' }).click();
  await expect(user.page.getByLabel('Front')).toHaveValue('Osmosis');
  await user.page.getByTestId('flashcard-back').fill('Water moving across a semi-permeable membrane');
  await user.page.getByRole('button', { name: 'Save card' }).click();
  await expect(user.page.getByText('Flashcard saved')).toBeVisible();

  await user.page.goto(`/g/${f.groupId}/n/${f.notebookId}/review`);
  await expect(user.page.getByTestId('flashcard')).toContainText('Osmosis');
  await user.page.getByTestId('show-answer').click();
  await expect(user.page.getByTestId('flashcard')).toContainText('semi-permeable');
  await user.page.getByTestId('grade-good').click();
  await expect(user.page.getByTestId('review-done')).toContainText('1 card reviewed');
  // Box 1 → 2 after "good": next due in 2 days.
  await expect(user.page.getByText('in 2d')).toBeVisible();
  await user.context.close();
});
