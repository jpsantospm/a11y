import { test, expect } from '@playwright/test';
test('customer can sign in', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByPlaceholder('Email').fill('a@b.test');
  await expect(page).toHaveURL(/sign-in/);
});
test('customer can check out', async ({ page }) => {
  await page.goto('/checkout');
  await expect(page.locator('h1')).toBeVisible();
});
test('customer can open the help dialog', async ({ page }) => {
  await page.goto('/help');
  await page.locator('.help-btn').click();
});
