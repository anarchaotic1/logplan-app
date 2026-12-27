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

/** Watches every frame: how many changes of look were started, and whether one ever ran without its styles (the browser's own fade shows then). */
const watch = (page: Page) => page.evaluate(() => {
  const w = window as any, d = document as any, real = d.startViewTransition?.bind(d);
  w.__turn = { started: 0, bare: 0, overlap: 0 }; let open = 0;
  if (real) d.startViewTransition = (f: () => void) => { w.__turn.started++; if (open++) w.__turn.overlap++; const t = real(f); const shut = () => { open--; }; t.finished.then(shut, shut); return t; };
  const look = () => { const a = document.getAnimations().filter((x) => (x.effect as KeyframeEffect)?.pseudoElement?.startsWith('::view-transition')); if (a.some((x) => 'animationName' in x) || (a.length && !/turning hole to-/.test(document.documentElement.className))) w.__turn.bare++; requestAnimationFrame(look); }; look();
});
const watched = (page: Page) => page.evaluate(() => (window as any).__turn);
/** The page, the switch and what is saved all say the same. */
const agree = async (page: Page, want: 'dark' | 'light', where: string) => {
  await calm(page);
  expect(await look(page), where).toBe(want);
  await expect(main(page).getByRole('switch', { name: 'Light mode' }), where).toBeChecked({ checked: want === 'light' });
  await expect.poll(async () => (await settings(page))?.look, { message: where }).toBe(want);
  expect(await page.evaluate(() => localStorage.getItem('look')), where).toBe(want);
  expect(await page.evaluate(() => document.getAnimations().filter((x) => (x.effect as KeyframeEffect)?.pseudoElement?.startsWith('::view-transition')).length), where).toBe(0);
};

test('the switch can be pressed again at any moment of the change, and the last press counts', async ({ page }) => {
  test.setTimeout(240000);
  const errors = await start(page), m = main(page), sw = m.getByRole('switch', { name: 'Light mode' });
  await watch(page);
  const box = async (name: 'switch' | 'disc') => { const b = (await (name === 'switch' ? sw : m.locator('.hz-disc')).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
  let now: 'dark' | 'light' = 'dark';
  const turnTo = () => { now = now === 'dark' ? 'light' : 'dark'; };
  // A finger or a mouse, at many moments, from dark and from light.
  for (const gaps of [[0], [30], [120], [120], [450], [450], [900], [1300], [1300], [60, 60], [400, 300], [300, 200, 400], [80, 80, 80, 80], [700, 60, 60, 500, 40]]) {
    const [x, y] = await box('switch'), from = now;
    await page.mouse.click(x, y); turnTo();
    for (const g of gaps) { await page.waitForTimeout(g); await page.mouse.click(x, y); turnTo(); }
    await agree(page, now, `mouse from ${from}, ${gaps}`);
  }
  // The keyboard reaches the switch itself, which is how two changes came to run at once.
  await sw.focus();
  for (const gaps of [[0], [200], [200], [800], [100, 100], [350, 350, 350], [20, 20, 20, 20, 20]]) {
    const from = now;
    await page.keyboard.press('Space'); turnTo();
    for (const g of gaps) { await page.waitForTimeout(g); await page.keyboard.press('Space'); turnTo(); }
    await agree(page, now, `keyboard from ${from}, ${gaps}`);
  }
  // The sun and the moon take it back too, while they are changing into each other.
  for (const gap of [150, 600]) { const [x, y] = await box('disc'); await page.mouse.click(x, y); await page.waitForTimeout(gap); await page.mouse.click(x, y); await agree(page, now, `disc, ${gap}`); }
  // Settings, over the page: the buttons there, not what lies under the sheet.
  await page.getByRole('button', { name: 'Settings' }).first().click(); await settle(page);
  const seg = page.getByRole('group', { name: 'Look' }); await seg.scrollIntoViewIfNeeded(); await settle(page, 400);
  const at = async (name: string) => { const b = (await seg.getByRole('button', { name }).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
  const light = await at('Light'), dark = await at('Dark');
  for (const [a, b, gap] of [[light, dark, 300], [light, dark, 900], [dark, light, 40]] as const) {
    await page.mouse.click(...a); await page.waitForTimeout(gap); await page.mouse.click(...b); now = b === light ? 'light' : 'dark';
    await calm(page); expect(await look(page)).toBe(now); await expect(seg.getByRole('button', { name: now === 'light' ? 'Light' : 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  }
  await page.keyboard.press('Escape'); await noDialog(page); await agree(page, now, 'settings');
  // The window changes size halfway, which ends a change in the browser at once.
  if (project() === 'laptop') { const [x, y] = await box('switch'); await page.mouse.click(x, y); await page.waitForTimeout(400); await page.mouse.click(x, y); await page.setViewportSize({ width: 1100, height: 760 }); await agree(page, now, 'new size'); }
  const t = await watched(page);
  expect(t).toMatchObject({ bare: 0, overlap: 0 });
  if (!reduced()) expect(t.started).toBeGreaterThan(20); else expect(t.started).toBe(0);
  // And a change that nobody interrupts still works.
  await sw.click(); turnTo(); await agree(page, now, 'one press');
  expect(errors).toEqual([]);
});

test('presses around the flight to space and home', async ({ page }) => {
  test.setTimeout(150000);
  const errors = await start(page, false), m = main(page), sw = m.getByRole('switch', { name: 'Light mode' }); // the real clock: after a reload the fixed one holds animations back
  const space = page.getByRole('switch', { name: /^Space/ });
  await page.evaluate(async () => { const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); }); const s = db.transaction('kv', 'readwrite').objectStore('kv'); await new Promise<void>((res) => { const g = s.get('settings'); g.onsuccess = () => { const v = g.result ?? { key: 'settings', value: {} }; const p = s.put({ ...v, value: { ...v.value, spaceFound: true } }); p.onsuccess = () => res(); }; }); db.close(); });
  await page.reload(); await expect(sw).toBeVisible(); await settle(page); await watch(page);
  // To space while Sunrise is still running: Sunrise gets to its end first.
  await page.getByRole('button', { name: 'Settings' }).first().click(); await settle(page);
  await space.scrollIntoViewIfNeeded(); await settle(page, 400);
  const seg = page.getByRole('group', { name: 'Look' });
  await seg.getByRole('button', { name: 'Light' }).click(); await page.waitForTimeout(250);
  await space.focus(); await page.keyboard.press('Space');
  await expect.poll(() => look(page), { timeout: 12000 }).toBe('space'); await calm(page);
  if (reduced()) await page.keyboard.press('Escape');
  await noDialog(page);
  expect(await settings(page)).toMatchObject({ look: 'light', space: true });
  // Home, cut short by a tap, and the switch pressed at once and once more, while the picture of the flight still fades.
  await m.getByRole('button', { name: 'Fly home', exact: true }).click();
  if (!reduced()) { await expect(page.locator('.sp-film')).toHaveCount(1); await page.waitForTimeout(1200); await page.mouse.click(60, 400); }
  await expect.poll(() => look(page)).toBe('light');
  const b = (await sw.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.click(x, y); await agree(page, 'dark', 'after the flight');
  await page.mouse.click(x, y); await page.waitForTimeout(300); await page.mouse.click(x, y); await agree(page, 'dark', 'after the flight, twice');
  // Double presses on the way out and on the way home.
  await m.getByRole('button', { name: 'Settings' }).first().click(); await settle(page); await space.scrollIntoViewIfNeeded(); await settle(page, 400);
  await space.focus(); await page.keyboard.press('Space'); if (!reduced()) await expect.poll(() => look(page), { timeout: 12000 }).toBe('space'); await calm(page);
  if (reduced()) await page.keyboard.press('Escape');
  await noDialog(page);
  await m.getByRole('button', { name: 'Fly home', exact: true })[reduced() ? 'click' : 'dblclick'](); // without the flight the switch is there at once, and a second press would be for it
  await expect.poll(() => look(page), { timeout: 12000 }).toBe('dark');
  await calm(page); await expect(page.locator('canvas')).toHaveCount(0);
  expect((await settings(page)).space).toBe(false);
  expect(await watched(page)).toMatchObject({ bare: 0, overlap: 0 });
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
