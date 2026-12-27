import { test, type Page } from '@playwright/test';
import { main, project, start, tab } from './helpers';
const dir = () => `shots/${project()}`;
/** A drawn plate of rice and dal, so an open meal looks like one. */
async function food(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d')!;
    const disc = (x: number, y: number, r: number, f: string) => { g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    g.fillStyle = '#3b2a20'; g.fillRect(0, 0, 1200, 900); for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#443126' : '#38271d'; g.fillRect(0, i * 100, 1200, 98); }
    disc(600, 460, 390, 'rgba(0,0,0,.35)'); disc(600, 445, 380, '#ece7dc'); disc(600, 445, 310, '#f7f4ec');
    disc(500, 430, 170, '#fffdf6'); for (let i = 0; i < 700; i++) { const a = i * 2.4, r = Math.sqrt(i / 700) * 165; g.save(); g.translate(500 + r * Math.cos(a), 430 + r * Math.sin(a)); g.rotate(a * 3); g.fillStyle = i % 3 ? '#fffefa' : '#ebe4d3'; g.fillRect(-9, -2.5, 18, 5); g.restore(); }
    disc(735, 400, 128, '#b9772a'); disc(735, 400, 112, '#e3a73a'); for (let i = 0; i < 26; i++) disc(735 + Math.cos(i * 2.4) * (i * 3.8), 400 + Math.sin(i * 2.4) * (i * 3.8), 7, i % 4 ? '#f0c060' : '#4d8a3a');
    for (let i = 0; i < 16; i++) disc(660 + (i % 6) * 32, 590 + Math.floor(i / 6) * 34, 21, i % 2 ? '#4f9a45' : '#d8553c');
    return c.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}
test('pictures', async ({ page }) => {
  test.setTimeout(180000);
  const pic = (n: string) => page.screenshot({ path: `${dir()}/${n}.png` });
  await page.addInitScript((o) => {
    const D = Date;
    class S extends D { constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(D.now() + o); } static now() { return D.now() + o; } }
    (window as any).Date = S;
  }, +new Date('2026-11-14T14:20:00+05:30') - Date.now());
  await start(page, false);
  const m = main(page);
  await m.getByRole('button', { name: 'Dismiss' }).click();
  await page.waitForTimeout(8000); await pic('01-today');
  await tab(page, 'Meals'); await page.waitForTimeout(250); await pic('02-meals-sun-on-its-way');
  await page.waitForTimeout(1500);
  await m.getByRole('button', { name: /^Oats and egg / }).click(); await page.waitForTimeout(900); await pic('03-meal-no-photo');
  await page.getByRole('button', { name: 'Close meal' }).click(); await page.waitForTimeout(700);
  await m.getByRole('button', { name: /^Dal rice / }).click();
  const meal = page.getByRole('dialog', { name: /^Dal rice, / });
  await meal.getByLabel('Choose photos for Dal rice').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: await food(page) });
  for (const g of ['Protein', 'Carbs']) await meal.getByRole('button', { name: new RegExp(`${g}$`) }).click();
  await meal.getByRole('button', { name: /Photo 1/ }).locator('img').waitFor(); await page.waitForTimeout(6500); await pic('04-meal-open');
  await page.getByRole('button', { name: 'Close meal' }).click(); await page.waitForTimeout(900); await page.evaluate(() => (document.activeElement as HTMLElement)?.blur()); await page.waitForTimeout(300); await pic('05-meals');
  const nav = page.getByRole('navigation', { name: 'Sections' });
  await nav.screenshot({ path: `${dir()}/06-tabs-bowl.png` });
  await nav.getByRole('button', { name: /^Meals/ }).locator('svg').evaluate((s) => { s.innerHTML = '<path d="M4.5 16a7.5 7.5 0 0115 0zM3 19.5h18M12 8.5V6.8"/><circle cx="12" cy="5.4" r="1.4"/>'; });
  await nav.screenshot({ path: `${dir()}/07-tabs-dish.png` });
  await page.reload(); await page.waitForTimeout(1500); await tab(page, 'Meals'); await page.waitForTimeout(800);
  await m.getByRole('button', { name: 'Previous day' }).click(); await page.waitForTimeout(900); await pic('08-empty-day');
  await m.getByRole('button', { name: 'Back to today' }).click();
  await tab(page, 'Calendar'); await page.waitForTimeout(1800); await pic('10-calendar');
  await m.getByRole('button', { name: 'Search all days' }).click(); await page.waitForTimeout(500); await pic('11-calendar-search');
  await m.getByRole('button', { name: 'Close search' }).click();
  await tab(page, 'Today'); await m.getByRole('button', { name: 'Settings' }).click(); await page.waitForTimeout(1200);
  const d = page.getByRole('dialog'); await page.evaluate(() => (document.activeElement as HTMLElement)?.blur()); await pic('12-settings');
  for (const [k, n] of [['Countdowns', '13-countdowns'], ['Day templates', '14-templates'], ['Repeating', '15-repeating'], ['Day and categories', '16-day']]) {
    await d.getByRole('button', { name: new RegExp(`^${k}`) }).click(); await page.waitForTimeout(700); await pic(n);
    await d.getByRole('button', { name: 'Back to Settings' }).click(); await page.waitForTimeout(400);
  }
});
