import { expect, test } from '@playwright/test';
import { PASSWORD, editor, groupWithPage, invitePath, joinViaApi, newUser, openPage, typeParagraph, uniqueEmail } from './helpers';

test('sign up, create a group, create a page from a template, type on the paper', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Name').fill('Dana');
  await page.getByLabel('Email').fill(uniqueEmail('dana'));
  await page.getByLabel('Password (at least 8 characters)').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign up' }).click();

  await page.getByRole('navigation', { name: 'Groups' }).getByRole('button', { name: 'New group' }).click();
  await page.getByLabel('Name').fill('Physics 101');
  await page.getByRole('button', { name: 'Create group' }).click();
  await expect(page).toHaveURL(/\/g\/[0-9a-f-]+$/);

  await page.getByTestId('new-page').click();
  await page.getByTestId('template-lecture').click();
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]+$/);
  await expect(page.getByTestId('connection-badge')).toHaveAttribute('data-status', 'live', { timeout: 20_000 });
  await expect(editor(page)).toContainText('Key points');

  await typeParagraph(page, 'Newton’s second law: F = ma');
  const paper = page.locator('.paper');
  await expect(paper).toContainText('Newton’s second law: F = ma');
  // The text sits on the paper inside the frame.
  await expect(page.getByTestId('paper-frame').locator('.paper [data-testid="editor"]')).toBeVisible();
});

test('a viewer sees "Read only" and cannot type', async ({ browser }) => {
  const owner = await newUser(browser, 'Owner');
  const viewer = await newUser(browser, 'Viewer');
  const f = await groupWithPage(owner);
  await joinViaApi(viewer, await invitePath(owner, f.groupId, 'viewer'));

  await openPage(owner, f.url);
  await typeParagraph(owner.page, 'Owner wrote this');
  await openPage(viewer, f.url, 'readonly');
  await expect(viewer.page.getByTestId('connection-badge')).toHaveText('Read only');
  await expect(editor(viewer.page)).toContainText('Owner wrote this');
  await expect(editor(viewer.page)).toHaveAttribute('contenteditable', 'false');

  await editor(viewer.page).click();
  await viewer.page.keyboard.type('viewer typing');
  await viewer.page.waitForTimeout(1000);
  await expect(editor(viewer.page)).not.toContainText('viewer typing');
  await expect(editor(owner.page)).not.toContainText('viewer typing');
  await owner.context.close();
  await viewer.context.close();
});

test('search finds a word typed in a page', async ({ browser }) => {
  const user = await newUser(browser, 'Searcher');
  const f = await groupWithPage(user);
  const word = `zymurgy${Date.now().toString(36)}`;
  await openPage(user, f.url);
  await typeParagraph(user.page, `Notes about ${word} and fermentation`);

  // The server persists ~2 s after the last edit; search reads the persisted text.
  await expect(async () => {
    await user.page.goto(`/search?q=${word}`);
    await expect(user.page.getByTestId('search-results')).toContainText(word, { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await user.page.getByTestId('search-results').getByRole('link').first().click();
  await expect(user.page).toHaveURL(new RegExp(f.pageId));
  await user.context.close();
});

test('paper look matches the baseline', async ({ browser }) => {
  const user = await newUser(browser, 'Visual');
  const f = await groupWithPage(user, 'lecture');
  // Tall enough that the whole frame, footer included, is on screen.
  await user.page.setViewportSize({ width: 1280, height: 1500 });
  await openPage(user, f.url);
  await user.page.getByTestId('subject-input').fill('Thermodynamics');
  await user.page.getByTestId('subject-input').press('Enter');
  await user.page.evaluate(() => document.fonts.ready);
  await user.page.mouse.move(0, 0);
  // Today's date changes daily, so it is masked; everything else must match.
  await expect(user.page.getByTestId('paper-frame')).toHaveScreenshot('paper-lecture.png', {
    mask: [user.page.locator('.paper-boxes tr:nth-child(2) td')],
    animations: 'disabled',
    caret: 'hide',
  });
  await user.context.close();
});
