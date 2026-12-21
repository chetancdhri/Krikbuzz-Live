import { expect, test } from '@playwright/test';

const uniqueEmail = () => `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@fans.krikbuzz.live`;

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop only');

  test('home shows the demo match as LIVE', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Mumbai Mavericks vs Chennai Cyclones/ })).toBeVisible();
    await expect(page.getByText('LIVE', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Enter Live Centre' })).toBeVisible();
  });

  test('live centre receives new deliveries without reload', async ({ page }) => {
    await page.goto('/matches/demo');
    const counter = page.getByText(/\d+ deliveries/).first();
    await expect(counter).toBeVisible();
    const read = async () => Number((await counter.innerText()).match(/(\d+)/)?.[1] ?? 0);
    const before = await read();
    // simulator bowls at least one ball every 3s (or the demo restarts, which resets the count)
    await expect.poll(read, { timeout: 20_000 }).not.toBe(before);
  });

  test('all match tabs render', async ({ page }) => {
    await page.goto('/matches/demo');
    for (const tab of ['Scorecard', 'Stats', 'Predictions', 'Leaderboard', 'Fan Zone', 'Commentary']) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('tabpanel')).toBeVisible();
    }
  });

  test('fan signs up, asks a grounded question and chats; abusive chat is rejected', async ({ page }) => {
    await page.goto('/signup?next=/matches/demo');
    await page.getByPlaceholder('Cricket Fan').fill('E2E Runner');
    await page.getByPlaceholder('fan@example.com').fill(uniqueEmail());
    await page.locator('input[type=password]').fill('FanPassword123');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/matches/demo');

    await page.getByPlaceholder(/Ask about scores/).fill('How many wickets have fallen?');
    await page.getByPlaceholder(/Ask about scores/).press('Enter');
    await expect(page.getByText(/VERIFIED/i).first()).toBeVisible();

    await page.getByPlaceholder(/Ask about scores/).fill('What is the weather tomorrow?');
    await page.getByPlaceholder(/Ask about scores/).press('Enter');
    await expect(page.getByText(/not available/i).first()).toBeVisible();

    await page.getByRole('tab', { name: 'Fan Zone' }).click();
    const text = `Great shot! ${Date.now()}`;
    await page.getByLabel('Chat message').fill(text);
    await page.getByLabel('Chat message').press('Enter');
    await expect(page.getByText(text)).toBeVisible();

    await page.getByLabel('Chat message').fill('you are an idiot');
    await page.getByLabel('Chat message').press('Enter');
    await expect(page.getByText(/rejected by moderation/i)).toBeVisible();
  });

  test('fan cannot open the admin dashboard', async ({ page }) => {
    await page.goto('/signup?next=/admin');
    await page.getByPlaceholder('Cricket Fan').fill('Not An Admin');
    await page.getByPlaceholder('fan@example.com').fill(uniqueEmail());
    await page.locator('input[type=password]').fill('FanPassword123');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/admin');
    await expect(page.getByText('Admins only')).toBeVisible();
  });
});
