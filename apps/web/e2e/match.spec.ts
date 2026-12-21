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

  test('ball tracker, win predictor, crowd reactions and wagon wheel', async ({ page }) => {
    await page.goto('/matches/demo');
    await expect(page.getByText('Ball tracker')).toBeVisible();
    await expect(page.getByText('Win predictor')).toBeVisible();
    const fire = page.getByRole('button', { name: 'React: On fire' });
    await expect(fire).toBeVisible();
    const before = Number((await fire.innerText()).replace(/\D/g, '') || 0);
    await fire.click();
    await expect.poll(async () => Number((await fire.innerText()).replace(/\D/g, '') || 0), { timeout: 5000 }).toBeGreaterThan(before);
    await page.getByRole('tab', { name: /Stats/ }).click();
    await expect(page.getByText('Wagon wheel')).toBeVisible();
    await expect.poll(() => page.locator('svg[aria-label="Cricket field"]').last().locator('line').count(), { timeout: 10000 }).toBeGreaterThan(5);
  });

  test('key moments, player card, share score card', async ({ page }) => {
    await page.goto('/matches/demo');
    await expect(page.getByText('Key moments')).toBeVisible();
    const board = page.getByRole('region', { name: 'Scoreboard' });
    const batter = board.getByRole('button').nth(1);
    const name = (await batter.innerText()).trim();
    await batter.click();
    const card = page.getByRole('dialog', { name: `${name} player card` });
    await expect(card).toBeVisible();
    await expect(card.getByText('Batting', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();

    await board.getByRole('button', { name: 'Share' }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Download score card' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^krikbuzz-demo-\d+-\d+\.png$/);
    const fs = await import('node:fs/promises');
    const bytes = await fs.readFile((await file.path())!);
    expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]); // PNG signature
    // the card never leaves the scoreboard scrolled sideways
    expect(await board.evaluate((el) => el.scrollLeft)).toBe(0);
  });

  test('fan profile shows badges after signing up', async ({ page }) => {
    await page.goto('/me');
    await expect(page.getByText('Your fan profile')).toBeVisible();
    await page.goto('/signup?next=/me');
    await page.getByPlaceholder('Cricket Fan').fill('Profile E2E');
    await page.getByPlaceholder('fan@example.com').fill(uniqueEmail());
    await page.locator('input[type=password]').fill('SecurePassword123');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/me');
    await expect(page.getByRole('heading', { name: 'Profile E2E' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Badges' })).toBeVisible();
    await expect(page.getByText('No predictions yet')).toBeVisible();
  });

  test('API docs are served', async ({ request }) => {
    const res = await request.get('http://localhost:4000/api/openapi.json');
    expect(res.ok()).toBe(true);
    expect((await res.json()).paths['/api/matches/{id}/balls']).toBeTruthy();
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
