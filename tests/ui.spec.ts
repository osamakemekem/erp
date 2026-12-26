import { expect, test } from '@playwright/test';
import { loginPage, verifiedFixture } from './auth-fixtures';
import { browserOrigin, marketingOrigin, representativeOrigin } from './verification-origins';

test('all frontend surfaces return browser isolation headers', async ({ request }) => {
  for (const origin of [browserOrigin.company, browserOrigin.platform, marketingOrigin, representativeOrigin]) {
    const response = await request.get(origin + '/');
    expect(response.status(), origin).toBe(200);
    const headers = response.headers();
    expect(headers['x-frame-options'], origin).toBe('DENY');
    expect(headers['x-content-type-options'], origin).toBe('nosniff');
    expect(headers['referrer-policy'], origin).toBe('no-referrer');
    expect(headers['content-security-policy'], origin).toContain("frame-ancestors 'none'");
    expect(headers['content-security-policy'], origin).toContain("base-uri 'self'");
    expect(headers['content-security-policy'], origin).toContain("object-src 'none'");
  }
});

test('workspace persists language, direction and theme across reload', async ({ page, request }) => {
  await loginPage(page, 'company', await verifiedFixture(request, 'company'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'تخطَّ إلى المحتوى' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('searchbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('main')).toBeFocused();
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('heading', { name: 'Company workspace' })).toBeVisible();
});

for (const realm of ['company', 'platform'] as const) {
  test(`${realm} primary form action meets minimum text contrast in both themes`, async ({ page }) => {
    await page.goto(browserOrigin[realm] + '/sign-in');
    await page.getByRole('button', { name: 'تبديل اللغة' }).click();
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') await page.getByRole('button', { name: 'Dark mode' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const button = page.getByRole('button', { name: 'Sign in', exact: true });
      const palette = await button.evaluate((element) => {
        const { color, backgroundImage } = getComputedStyle(element);
        return [color, ...(backgroundImage.match(/rgb\([^)]+\)/g) ?? [])];
      });
      const [foreground, ...stops] = palette.map((color) => {
        const channels = color.match(/\d+/g)?.map((value) => Number(value) / 255) ?? [];
        const [red, green, blue] = channels.map((value) => value <= 0.04045
          ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      });
      expect(stops).toHaveLength(2);
      for (const background of stops) {
        expect((Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
}

test('admin mobile navigation expands, closes with Escape and has no overflow', async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await loginPage(page, 'platform', await verifiedFixture(request, 'platform'));
  await expect(page.getByRole('heading', { name: 'إدارة المنصة' })).toBeVisible();
  const menu = page.getByRole('button', { name: 'القائمة' });
  const navigation = page.getByRole('navigation', { name: 'التنقل الرئيسي' });
  await expect(navigation).toBeHidden();
  await menu.click();
  await expect(navigation).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(navigation).toBeHidden();
  await expect(menu).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('marketing serves all public routes in both languages', async ({ page }) => {
  const base = marketingOrigin;
  const routes = [
    ['/', 'نظام ERP للتجارة والتوزيع', 'ERP for trade and distribution'],
    ['/features', 'الخصائص', 'Features'],
    ['/pricing', 'الأسعار', 'Pricing'],
    ['/contact', 'تواصل معنا', 'Contact'],
    ['/privacy', 'الخصوصية', 'Privacy'],
    ['/terms', 'الشروط', 'Terms'],
  ] as const;

  for (const [lang, dir, headingIndex] of [['ar', 'rtl', 1], ['en', 'ltr', 2]] as const) {
    if (lang === 'en') await page.getByRole('button', { name: 'تبديل اللغة' }).click();
    for (const route of routes) {
      const response = await page.goto(base + route[0]);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(route[headingIndex]);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('html')).toHaveAttribute('dir', dir);
    }
  }
});
