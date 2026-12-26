import { expect, test } from '@playwright/test';

for (const path of ['/', '/matches/demo', '/login', '/admin']) {
  test(`no horizontal overflow on ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle').catch(() => {});
    const [client, scroll] = await page.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
    expect(scroll).toBeLessThanOrEqual(client);
  });
}

test('scoreboard is readable on mobile', async ({ page }) => {
  await page.goto('/matches/demo');
  await expect(page.getByRole('region', { name: 'Scoreboard' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Commentary' })).toBeVisible();
  // the page opens at the top, with the score on screen
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByRole('region', { name: 'Scoreboard' })).toBeInViewport();
});
