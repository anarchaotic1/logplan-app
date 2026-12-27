import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { main, noDialog, project, reduced, settle, shot, start, tab } from './helpers';

const look = (page: Page) => page.evaluate(() => document.documentElement.dataset.look);
const settings = (page: Page) => page.evaluate(async () => {
  const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); });
  const v: any = await new Promise((res) => { const r = db.transaction('kv').objectStore('kv').get('settings'); r.onsuccess = () => res(r.result); }); db.close(); return v?.value;
});
/** Nothing of a change of look stays on the page. */
const calm = (page: Page) => expect.poll(() => page.evaluate(() => document.querySelectorAll('.vt-sun,.vt-rim,.vt-stars,.sp-film,.sp-hold').length + (document.documentElement.className.match(/turning|hole|to-(light|dark)/g) ?? []).length), { timeout: 12000 }).toBe(0);
/** Something caught halfway through a fade has no contrast to measure: look again. A real fault is still there the third time. */
const axe = async (page: Page, where: string) => {
  let bad: string[] = [];
  for (let i = 0; i < 3; i++) {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${where}: ${v.id} ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`).join(' | ')}`);
    if (!bad.length) return;
    await page.waitForTimeout(700);
  }
  expect(bad).toEqual([]);
};
/** Every section and what opens from it, in the look that is on. */
async function walk(page: Page, name: string) {
  const m = main(page);
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 12000 }); // a message on its way out is half see-through
  await settle(page, 1700); await axe(page, `${name}, Today`); await shot(page, `30-${name}-today`);
  await m.getByRole('button', { name: /blocks done\. .*Opens/ }).click(); await settle(page); await axe(page, `${name}, hours`); await shot(page, `31-${name}-hours`);
  await m.getByRole('button', { name: 'Back to the day overview' }).click();
  await tab(page, 'Calendar'); await settle(page, 1300); await axe(page, `${name}, Calendar`); await shot(page, `32-${name}-calendar`);
  await tab(page, 'Meals'); await settle(page, 1600); await axe(page, `${name}, Meals`); await shot(page, `33-${name}-meals`);
  await m.getByRole('button', { name: /^Dal rice / }).click(); await settle(page); await axe(page, `${name}, meal`); await shot(page, `34-${name}-meal`);
  await page.keyboard.press('Escape'); await noDialog(page);
  await tab(page, 'Habits'); await settle(page, 1300); await axe(page, `${name}, Habits`); await shot(page, `35-${name}-habits`);
  await tab(page, 'Today'); await page.getByRole('button', { name: 'Settings' }).first().click(); await settle(page); await axe(page, `${name}, Settings`); await shot(page, `36-${name}-settings`);
  await page.keyboard.press('Escape'); await noDialog(page);
}

test('light: from the switch, the sun, the settings and the sun outside, kept after a restart, and readable everywhere', async ({ page }) => {
  test.setTimeout(150000);
  const errors = await start(page), m = main(page), sw = m.getByRole('switch', { name: 'Light mode' });
  expect(await look(page)).toBe('dark');
  await expect(sw).not.toBeChecked();
  await sw.click();
  await expect.poll(() => look(page)).toBe('light'); await calm(page);
  await expect(sw).toBeChecked();
  await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', '#FFFFFF');
  // The sun is a switch too. Quick taps end on the last one, and nothing is left behind.
  await m.getByRole('button', { name: 'Switch to dark' }).click();
  await expect.poll(() => look(page)).toBe('dark'); await calm(page);
  for (let i = 0; i < 5; i++) { await sw.click(); await page.waitForTimeout(90); }
  await expect.poll(() => look(page)).toBe('light'); await calm(page);
  // Light from sunrise to sunset: 14:20 is day, 21:30 is night. The clock moves on while the app is open.
  await page.getByRole('button', { name: 'Settings' }).first().click();
  const seg = page.getByRole('group', { name: 'Look' });
  await expect(page.getByRole('dialog')).not.toContainText(/space/i);
  await seg.getByRole('button', { name: 'Dark' }).click(); await expect.poll(() => look(page)).toBe('dark'); await calm(page);
  await seg.getByRole('button', { name: 'Sunset' }).click(); await expect.poll(() => look(page)).toBe('light'); await calm(page);
  await page.keyboard.press('Escape'); await noDialog(page);
  await page.clock.setFixedTime(new Date('2026-11-14T21:30:00+05:30'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => look(page)).toBe('dark'); await calm(page);
  await page.clock.setFixedTime(new Date('2026-11-14T14:20:00+05:30'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => look(page)).toBe('light'); await calm(page);
  // As the phone is set.
  await page.getByRole('button', { name: 'Settings' }).first().click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await seg.getByRole('button', { name: 'Phone' }).click(); await expect.poll(() => look(page)).toBe('dark'); await calm(page);
  await page.emulateMedia({ colorScheme: 'light' }); await expect.poll(() => look(page)).toBe('light'); await calm(page);
  await page.keyboard.press('Escape'); await noDialog(page);
  await walk(page, 'light');
  await page.reload(); await expect(m.getByRole('switch', { name: 'Light mode' })).toBeChecked(); expect(await look(page)).toBe('light');
  // What is always night stays dark.
  await m.getByRole('button', { name: /^Start a focus timer for / }).click();
  expect(await page.locator('.eclipse').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(234, 240, 255)');
  expect(errors).toEqual([]);
});

test('space: found by holding the moon, on every screen, and home again', async ({ page }) => {
  test.setTimeout(150000);
  const errors = await start(page), m = main(page);
  const hold = async (name: RegExp | string, ms: number) => { const b = (await m.getByRole('button', { name }).boundingBox())!; await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); };
  await expect(m).not.toContainText(/space/i);
  // Let go early: nothing happens, and the look stays as it is.
  await hold('Switch to light', 1200); await page.waitForTimeout(700);
  expect(await look(page)).toBe('dark'); await calm(page);
  expect((await settings(page))?.spaceFound ?? false).toBe(false);
  await hold('Switch to light', 2600);
  await expect.poll(() => look(page), { timeout: 12000 }).toBe('space'); await calm(page);
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(m.locator('.strip')).toHaveAccessibleName(/^5\/9 blocks done\./);
  await expect(m.locator('.strip')).toContainText('stars lit today');
  await expect(m.locator('.sp-stop')).toHaveCount(9); await expect(m.locator('.sp-stop.on')).toHaveCount(5);
  await page.waitForTimeout(1000); // the finger that launched the ship lets go of it first
  await m.getByRole('button', { name: /^Your ship/ }).click();
  await expect(page.locator('.toast-zone')).toContainText('Next stop at 15:00');
  await walk(page, 'space');
  // Days without blocks, before and after.
  await m.getByRole('button', { name: 'Next day' }).click(); await m.getByRole('button', { name: 'Next day' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Monday 16 November'); await expect(m.locator('.sp-stop')).toHaveCount(0);
  await tab(page, 'Today');
  // Home, then there and back with the switch in Settings, which knows it now.
  await m.getByRole('button', { name: 'Fly home', exact: true }).click();
  await expect.poll(() => look(page), { timeout: 12000 }).toBe('dark'); await calm(page);
  await page.getByRole('button', { name: 'Settings' }).first().click();
  await page.getByRole('switch', { name: /^Space/ }).check();
  await expect.poll(() => look(page), { timeout: 12000 }).toBe('space'); await calm(page);
  if (reduced()) await page.keyboard.press('Escape'); // the flight closes Settings; a plain change leaves it open, as for the other looks
  await noDialog(page);
  expect(await settings(page)).toMatchObject({ look: 'dark', space: true, spaceFound: true });
  // A restart stays in space, without the flight.
  await page.reload();
  await expect(m.getByRole('button', { name: 'Fly home', exact: true })).toBeVisible(); expect(await look(page)).toBe('space');
  await page.waitForTimeout(1200);
  await hold(/^Your ship/, 1900);
  await expect.poll(() => look(page), { timeout: 12000 }).toBe('dark'); await calm(page);
  expect(errors).toEqual([]);
});

test('the row of days: rings from the blocks of the week, one tap to any day, and the sleep record', async ({ page }) => {
  const errors = await start(page), m = main(page), week = m.getByRole('group', { name: 'Week 46' });
  await expect(week.getByRole('button')).toHaveCount(7);
  await expect(week.getByRole('button', { name: 'Saturday 14 Nov, today. 5 of 9 blocks done.' })).toHaveAttribute('aria-current', 'date');
  await week.getByRole('button', { name: /^Monday 9 Nov/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Monday 9 November');
  await m.getByRole('button', { name: 'Previous day' }).click();
  await expect(m.getByRole('group', { name: 'Week 45' })).toBeVisible();
  await m.getByRole('button', { name: 'Back to today' }).click(); // offered once today is off the row
  await expect(m.getByRole('button', { name: 'Back to today' })).toHaveCount(0);
  await m.getByRole('button', { name: 'Log sleep' }).click();
  await m.getByRole('button', { name: 'Your sleep record' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sleep');
  await expect(m.getByRole('img', { name: /^Bedtime to wake time/ })).toBeVisible();
  await expect(m.getByRole('region', { name: 'Average and chart' })).toContainText('8h 00m');
  await settle(page, 1200); await axe(page, 'sleep record'); await shot(page, '37-sleep-record');
  await m.getByRole('button', { name: '15 minutes more' }).click();
  await expect(m.getByRole('region', { name: 'Average and chart' })).toContainText('15m under your target');
  expect((await settings(page)).sleepTarget).toBe(495);
  await m.getByRole('button', { name: '30 nights' }).click();
  await m.getByRole('button', { name: 'Back to the day overview' }).click();
  await expect(m.getByRole('button', { name: 'Your sleep record' })).toBeVisible();
  if (!reduced() && project() === 'phone') { // finishing something leaves nothing behind, also when it is taken back halfway
    const run = m.getByRole('checkbox', { name: /Complete(d)?: Gym/ }).first();
    for (let i = 0; i < 4; i++) { await run.click(); await page.waitForTimeout(240); }
    await expect(run).toHaveAttribute('aria-checked', 'false');
    await expect(m.locator('.fx-comet,.fx-glint,.fx-liq,.fx-orbit,[data-line],[data-hold]')).toHaveCount(0, { timeout: 4000 });
  }
  expect(errors).toEqual([]);
});

test('a finished to-do glides to its place, and nothing jumps, also after the page above it changed', async ({ page }) => {
  test.skip(reduced(), 'nothing glides with reduced motion');
  await start(page); // start() has closed the card above the list, so the list stands higher than when it was drawn
  const tops = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[role=checkbox]')].map((e) => [e.getAttribute('aria-label')!.replace(/^\w+: /, ''), e.getBoundingClientRect().top]).filter(([l]) => /Book dentist|Renew library/.test(String(l)))));
  const todo = main(page).getByRole('checkbox', { name: 'Complete: Book dentist' });
  await todo.scrollIntoViewIfNeeded(); await settle(page, 400);
  const before: any = await tops();
  await page.evaluate(() => { const w = window as any; w.__far = [0, 0]; const y = (n: RegExp) => [...document.querySelectorAll('[role=checkbox]')].find((e) => n.test(e.getAttribute('aria-label')!))?.getBoundingClientRect().top ?? NaN; const a = y(/Book dentist/), b = y(/Renew library/);
    const f = () => { w.__far = [Math.min(w.__far[0], y(/Renew library/) - a), Math.max(w.__far[1], y(/Renew library/) - b)]; requestAnimationFrame(f); }; f(); });
  await todo.click();
  await expect.poll(async () => { const t: any = await tops(); return t['Book dentist'] > t['Renew library card']; }, { timeout: 5000 }).toBe(true);
  await settle(page, 1000);
  const after: any = await tops(), far = await page.evaluate(() => (window as any).__far);
  expect(Math.abs(after['Renew library card'] - before['Book dentist'])).toBeLessThan(2);
  expect(far[0]).toBeGreaterThan(-8); expect(far[1]).toBeLessThan(4); // never above its new place, never below its old one
});
