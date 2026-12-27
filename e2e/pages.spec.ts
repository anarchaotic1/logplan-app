import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { main, reduced, start } from './helpers';

/** The privacy policy and the terms are pages of their own: Google and anyone else can open them by address, without the app. */
const PAGES = [{ path: '/privacy.html', title: 'Log/Plan privacy policy', other: 'Terms' }, { path: '/terms.html', title: 'Log/Plan terms of use', other: 'Privacy' }];

for (const p of PAGES) test(`${p.path} opens by its address, reads well and leads on`, async ({ page }) => {
  test.skip(reduced(), 'nothing moves here');
  const bad: string[] = [];
  page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
  page.on('request', (r) => { if (new URL(r.url()).hostname !== 'localhost') bad.push(`outside request ${r.url()}`); });
  await page.goto(p.path);
  await expect(page).toHaveTitle(p.title);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(p.title);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling').toBe(true);
  const text = await page.locator('body').innerText();
  expect(text, 'no email address on a public page').not.toMatch(/[\w.]+@[\w.]+/);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join()}`)).toEqual([]);
  await page.screenshot({ path: `test-results/page${p.path.replace('/', '-')}.png`, fullPage: true });
  expect(bad).toEqual([]);
  await page.getByRole('navigation').getByRole('link', { name: p.other }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(PAGES.find((x) => x !== p)!.title);
  await page.getByRole('link', { name: 'Open Log/Plan' }).click();
  await expect(page.getByRole('region', { name: 'Welcome' })).toBeVisible(); // the app, for someone who is new to it
});

test('the website says what it is on its first page, and links both pages there and in Settings', async ({ page, context }) => {
  test.skip(reduced(), 'same markup');
  await start(page);
  const about = main(page).locator('footer.about');
  await expect(about).toContainText('Log/Plan plans your day');
  const opens = async (where: ReturnType<typeof page.locator>, name: string, title: string) => {
    const [tab] = await Promise.all([context.waitForEvent('page'), where.getByRole('link', { name }).click()]);
    await expect(tab).toHaveTitle(title); await tab.close();
  };
  await opens(about, 'Privacy policy', PAGES[0].title);
  await opens(about, 'Terms', PAGES[1].title);
  await main(page).getByRole('button', { name: 'Settings' }).click();
  const privacy = page.getByRole('dialog').getByRole('region', { name: 'Privacy' });
  await opens(privacy, 'Privacy policy', PAGES[0].title);
  await opens(privacy, 'Terms', PAGES[1].title);
});
