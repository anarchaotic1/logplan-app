import { test } from '@playwright/test';
import { main, project, start, tab } from './helpers';
const dir = () => `shots/${project()}`;
test('pictures', async ({ page }) => {
  test.setTimeout(240000);
  const laptop = project() === 'laptop', size = laptop ? { width: 1280, height: 800 } : { width: 390, height: 844 };
  const pic = (n: string) => page.screenshot({ path: `${dir()}/${n}.png` });
  const tall = async (n: string, h = laptop ? 1500 : 1900) => { await page.setViewportSize({ width: size.width, height: h }); await page.waitForTimeout(500); await pic(n); await page.setViewportSize(size); await page.waitForTimeout(300); };
  const at = async (t: string) => { await page.evaluate((v) => sessionStorage.setItem('off', String(v)), +new Date(`2026-11-14T${t}:00+05:30`) - Date.now()); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(500); };
  // Only the date is shifted, by a script of our own: with Playwright's clock, things that leave the screen after a reload stay in the page.
  await page.addInitScript((o) => {
    const D = Date, off = () => { try { return +(sessionStorage.getItem('off') ?? o); } catch { return o; } };
    class S extends D { constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(D.now() + off()); } static now() { return D.now() + off(); } }
    (window as any).Date = S;
  }, +new Date('2026-11-14T14:20:00+05:30') - Date.now());
  await start(page, false);
  await main(page).getByRole('button', { name: 'Dismiss' }).click();
  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); });
    const of = (t: string) => /run|gym|walk/i.test(t) ? 'Health' : /study/i.test(t) ? 'Study' : /work|standup/i.test(t) ? 'Work' : /read/i.test(t) ? 'Rest' : 'Life';
    await new Promise<void>((res) => { const tx = db.transaction(['rec', 'kv'], 'readwrite'), s = tx.objectStore('rec'); const g = s.getAll();
      g.onsuccess = () => { for (const r of g.result) if (r.type === 'block' && r.title) s.put({ ...r, cat: /standup/i.test(r.title) ? 'Admin' : of(r.title) }); };
      const k = tx.objectStore('kv'), c = k.get('settings'); c.onsuccess = () => { const v = c.result?.value ?? {}; k.put({ key: 'settings', value: { ...v, cats: ['Work', 'Study', 'Health', 'Life', 'Rest', 'Admin'] } }); };
      tx.oncomplete = () => { db.close(); res(); }; });
  });
  await page.reload();
  const m = main(page), top = () => m.evaluate((el) => el.scrollTo({ top: 0 }));
  await m.locator('.strip').waitFor(); await page.waitForTimeout(1500);
  await pic('01-next');
  await at('15:10'); await pic('02-now'); await tall('03-now-tall');
  await m.locator('.strip').screenshot({ path: `${dir()}/04-strip.png` });
  await m.getByRole('button', { name: 'Previous day' }).click(); await page.waitForTimeout(1200); await pic('07-past-day');
  await m.getByRole('button', { name: 'Next day' }).click(); await page.waitForTimeout(400); await m.getByRole('button', { name: 'Next day' }).click(); await page.waitForTimeout(1200); await pic('08-coming-day');
  await m.getByRole('button', { name: 'Back to today' }).click(); await page.waitForTimeout(800);
  await m.locator('.strip').click(); await page.waitForTimeout(1200); await pic('09-hours');
  await m.getByRole('button', { name: 'Back to the day overview' }).click(); await page.waitForTimeout(700);
  // The sky before the day is done.
  for (let i = 0; i < 7; i++) await m.getByText(/· week \d+$/).first().click();
  await page.waitForTimeout(2200); await pic('10-sky');
  await page.getByRole('button', { name: 'Close the night sky' }).click(); await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 3000 });
  await tab(page, 'Calendar'); await page.waitForTimeout(1500); await pic('11-calendar');
  await m.getByRole('button', { name: /^Friday 13 November/ }).click(); await page.waitForTimeout(700); await pic('12-calendar-card');
  await m.getByRole('button', { name: /Open this day/ }).click(); await page.waitForTimeout(1200); await tall('13-calendar-day');
  await tab(page, 'Habits'); await page.waitForTimeout(1500); await pic('14-habits');
  await tab(page, 'Meals'); await page.waitForTimeout(1500); await pic('15-meals');
  await m.getByRole('button', { name: 'Flip to horizon view' }).click(); await page.waitForTimeout(1200); await pic('16-meals-horizon');
  await tab(page, 'Today'); await page.waitForTimeout(700); await top();
  for (let i = 0; i < 9 && !(await m.locator('.now.perfect').count()); i++) { await m.getByRole('button', { name: /^Complete now: / }).click(); await page.waitForTimeout(400); }
  await page.waitForTimeout(8500); await top(); await pic('17-perfect');
  await m.getByRole('button', { name: 'Look up' }).click(); await page.waitForTimeout(2500); await pic('18-sky-full');
  await page.getByRole('button', { name: 'Close the night sky' }).click(); await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 3000 });
  // Arranging, with a row held.
  await m.getByRole('button', { name: 'Arrange sections' }).click(); await page.waitForTimeout(900); await pic('19-arrange');
  const sheet = page.getByRole('dialog'), g = (await sheet.locator('[data-grip=journal]').boundingBox())!;
  await page.mouse.move(g.x + 24, g.y + 24); await page.mouse.down();
  for (let i = 1; i <= 15; i++) { await page.mouse.move(g.x + 24, g.y + 24 + i * 7); await page.waitForTimeout(20); }
  await page.waitForTimeout(400); await pic('20-arrange-held'); 
  for (let i = 16; i <= 28; i++) { await page.mouse.move(g.x + 24, g.y + 24 + i * 7); await page.waitForTimeout(20); }
  await page.mouse.up(); await page.waitForTimeout(700); await pic('21-arranged-list');
  await page.keyboard.press('Escape'); await page.waitForTimeout(800); await tall('22-journal-moved');
  await m.getByRole('button', { name: 'Settings' }).click(); await page.waitForTimeout(900);
  await sheet.getByText('Sunset is worked out for').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await pic('23-settings');
  await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 3000 });
  // Undo two blocks so there is something left to finish, then look at the movements in slow motion.
  await at('15:10'); await top();
  const bl = m.getByRole('region', { name: 'Blocks' });
  for (const n of ['Read', 'Gym', 'Study: recall practice']) { await bl.getByRole('checkbox', { name: `Completed: ${n}` }).last().click(); await page.waitForTimeout(400); }
  await top(); await page.waitForTimeout(800); await pic('24-after-undo');
  // The light on its way: slow every animation down, then look at three moments.
  const cdp = await page.context().newCDPSession(page); await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.15 });
  await m.getByRole('button', { name: /^Complete now: / }).click();
  for (const k of [1, 2, 3, 4]) { await page.waitForTimeout(500); await pic(`05-light-${k}`); }
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 }); await page.waitForTimeout(1500);
  // Changing the day, on its way.
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.1 });
  await m.getByRole('button', { name: 'Previous day' }).click(); await page.waitForTimeout(500); await pic('06-turn');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 }); await page.waitForTimeout(1200);
});
