import { expect, test, type Page } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { allHours, main, pngBuffer, start, tab } from './helpers';

/** Smoothness of the screens and signature animations with the CPU slowed 4x (a rough stand-in for a mid-range phone).
 *  Run with: npm run perf. Results go to docs/perf-4x-throttle.json. For every action:
 *  - medianMs, p95Ms, worstMs, over33ms: time between animation frames;
 *  - firstFrameMs: from the touch (pointer down) to the frame that shows the first change, which is the press feedback on most controls;
 *  - contentMs: from the touch to the frame in which the page's content first changed (new elements, or a state such as aria-checked);
 *  - settledMs: from the touch until nothing moves any more: no finite animation running and no script moving anything. Loops do not count
 *    (twinkling stars), nor do sparks, the flare and wash of a completion, or toasts, which never block anything.
 *  This is desktop Chrome without a GPU, so the numbers say that the animations are cheap to compute, not how a
 *  particular phone will draw them. There is no canvas or shader any more: the background is static CSS. */
const IGNORE = '.sparks, .sweep, .runner, .date-star, .sky-wash, .toast-zone, .sr, .cursor-dot, .cursor-ring, .eclipse-time, .disc, .moon-wrap, .orb-burst, .meteor';
async function measure(page: Page, name: string, action: () => Promise<unknown>, ms = 1200) {
  await page.evaluate((ignore) => {
    const w = window as any; w.__stop?.();
    const r = w.__m = { frames: [] as number[], tap: 0, first: 0, content: 0, settled: 0 };
    let last = performance.now(), run = true, moved = false, changed = false;
    const node = (n: Node | null) => (n instanceof Element ? n : n?.parentElement) ?? null;
    const own = (n: Node | null) => { const e = node(n); return !!e && !e.closest(ignore); };
    const mo = new MutationObserver((ms) => { for (const x of ms) {
      if (!r.tap || !own(x.target)) continue;
      if (x.type === 'childList' && [...x.addedNodes, ...x.removedNodes].every((n) => n instanceof Element && n.matches(ignore))) continue;
      moved = true;
      if (x.type === 'childList' || /^aria-(checked|pressed|current)$/.test(x.attributeName || '')) changed = true;
    } });
    mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
    // The touch itself. With several (a drag, a set-up tap), the last one counts.
    const down = (e: PointerEvent) => { r.tap = e.timeStamp; r.first = r.content = r.settled = 0; moved = changed = false; };
    addEventListener('pointerdown', down, true);
    const busy = () => document.getAnimations().some((a) => {
      const el = (a.effect as KeyframeEffect | null)?.target;
      return a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity && !!el && own(el);
    });
    const tick = (t: number) => {
      r.frames.push(t - last); last = t;
      if (r.tap) {
        const now = performance.now(), running = busy();
        if ((moved || running) && !r.first) r.first = now;
        if (changed && !r.content) r.content = now;
        if (moved || running) r.settled = now;
        moved = changed = false;
      }
      if (run) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    w.__stop = () => { run = false; mo.disconnect(); removeEventListener('pointerdown', down, true); w.__stop = null; };
  }, IGNORE);
  await action();
  await page.waitForTimeout(ms);
  const r: { frames: number[]; tap: number; first: number; content: number; settled: number } = await page.evaluate(() => { const w = window as any; w.__stop(); return w.__m; });
  const frames = r.frames.slice(2), s = [...frames].sort((a, b) => a - b);
  const q = (p: number) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1);
  const since = (t: number) => (r.tap && t ? Math.round(t - r.tap) : null);
  return { name, frames: frames.length, medianMs: q(0.5), p95Ms: q(0.95), worstMs: +s[s.length - 1].toFixed(1), over33ms: frames.filter((f) => f > 33.4).length, avgFps: +(1000 / (frames.reduce((a, b) => a + b, 0) / frames.length)).toFixed(1),
    firstFrameMs: since(r.first), contentMs: since(r.content), settledMs: since(r.settled) };
}
test('signature animations under 4x CPU throttling', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone', 'measured once, at phone size');
  test.setTimeout(240000);
  await start(page, false); // real clock: "today" is the real date, the seeded days are in the past
  const m = main(page);
  // Make a few things for today so the lists and the ring have content.
  for (const [t, title] of [['09:00', 'Deep work'], ['11:00', 'Stand-up'], ['15:00', 'Study'], ['18:00', 'Gym']] as const) {
    await page.getByRole('button', { name: 'Quick capture' }).click();
    const d = page.getByRole('dialog'); await d.getByRole('button', { name: 'Block' }).click(); await d.getByLabel('New block title').fill(title); await d.getByLabel('Start time').fill(t); await d.getByRole('button', { name: 'Add', exact: true }).click(); await d.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(d).toHaveCount(0);
  }
  for (const t of ['Send report', 'Book dentist']) { await page.getByRole('button', { name: 'Quick capture' }).click(); const d = page.getByRole('dialog'); await d.getByRole('button', { name: 'To-do' }).click(); await d.getByLabel('New to-do').fill(t); await d.getByRole('button', { name: 'Add', exact: true }).click(); await d.getByRole('button', { name: 'Done', exact: true }).click(); await expect(d).toHaveCount(0); }
  await tab(page, 'Meals');
  await m.getByLabel('What did you eat?').fill('Dal rice'); await m.getByRole('button', { name: 'Add meal' }).click();
  await m.getByRole('button', { name: /^Dal rice / }).click();
  const mealDlg = page.getByRole('dialog', { name: /^Dal rice, / });
  await mealDlg.getByLabel('Choose photos for Dal rice').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: await pngBuffer(page) });
  await expect(mealDlg.getByRole('button', { name: /Photo 1/ }).locator('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await tab(page, 'Today');
  await m.getByRole('button', { name: 'Log sleep' }).click(); await tab(page, 'Today'); await allHours(page);
  await m.evaluate((el) => el.scrollTo({ top: 0 }));
  await page.waitForTimeout(7500); // let toasts leave

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const out = [];
  // Every section was open before from here on, except where it says "first visit".
  await tab(page, 'Meals'); await page.waitForTimeout(900);
  out.push(await measure(page, 'Tab change to Today (seen before)', () => tab(page, 'Today'), 900));
  out.push(await measure(page, 'One-tap completion: check draws, light over the row and along the strip, sparks', async () => { await m.getByRole('checkbox', { name: 'Complete: Deep work', exact: true }).click(); }, 1200));
  out.push(await measure(page, 'Swipe right to complete (spring, rubber band)', async () => {
    const row = m.getByRole('button', { name: 'To-do: Send report' }); await row.evaluate((el) => el.scrollIntoView({ block: 'center' })); // clear of the bottom bar
    const r = (await row.boundingBox())!;
    await page.mouse.move(r.x + 20, r.y + r.height / 2); await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(r.x + 20 + i * 22, r.y + r.height / 2); await page.waitForTimeout(30); }
    await page.mouse.up();
  }, 1100));
  await expect(m.getByRole('checkbox', { name: 'Completed: Send report' })).toBeVisible();
  await m.evaluate((el) => el.scrollTo({ top: 0 })); await page.waitForTimeout(400);
  out.push(await measure(page, 'Day change: the next day slides in', async () => { await m.getByRole('button', { name: 'Previous day' }).click(); }, 1100));
  await m.getByRole('button', { name: 'Next day' }).click(); await page.waitForTimeout(900);
  out.push(await measure(page, 'Day strip to hour view: grows from the tap', async () => { await m.getByRole('button', { name: /Opens the hour-by-hour/ }).click(); }));
  out.push(await measure(page, 'Hour view back to the day', () => m.getByRole('button', { name: 'Back to the day overview' }).click(), 900));
  out.push(await measure(page, 'Open the block sheet', async () => { await m.getByRole('button', { name: /Edit block Gym/ }).first().click(); }, 1000));
  out.push(await measure(page, 'Close the block sheet', () => page.getByRole('dialog').getByRole('button', { name: 'Close' }).click(), 900));
  out.push(await measure(page, 'The hours fold to one line', () => m.getByRole('button', { name: 'Hours of the day' }).click(), 1000));
  out.push(await measure(page, 'The hours open again', () => m.getByRole('button', { name: 'Hours of the day' }).click(), 1000));
  await tab(page, 'Sleep');
  await m.getByRole('button', { name: 'Unlock sleep' }).click();
  out.push(await measure(page, 'Sleep arc: drag the wake handle', async () => {
    const h = m.getByRole('slider', { name: 'Wake time' }); await h.scrollIntoViewIfNeeded();
    const r = (await h.boundingBox())!; const x = r.x + r.width / 2, y = r.y + r.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 14; i++) { await page.mouse.move(x + i * 3, y + i * 2.2); await page.waitForTimeout(16); }
    await page.mouse.up();
  }, 900));
  await tab(page, 'Today'); await page.waitForTimeout(600);
  out.push(await measure(page, 'Now card: complete, next block slides in', async () => { await m.getByRole('button', { name: /^Complete now: / }).click(); }, 1200));
  out.push(await measure(page, 'The timer takes the place of the card', async () => { await m.getByRole('button', { name: /^Start a timer for / }).click(); }, 1200));
  out.push(await measure(page, 'Eclipse opens', async () => { await m.getByRole('button', { name: 'Show the eclipse' }).click(); }, 1500));
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click(); await page.waitForTimeout(600);
  out.push(await measure(page, 'Tab change to Calendar (first visit: rings appear row by row)', async () => { await tab(page, 'Calendar'); }, 1600));
  out.push(await measure(page, 'Calendar: month change', async () => { await m.getByRole('button', { name: 'Previous month' }).click(); }, 1500));
  out.push(await measure(page, 'Calendar: pick a day, its card rises', async () => { await m.locator('.cal-cell:not(.out)').nth(12).click(); }, 1200));
  out.push(await measure(page, 'Calendar: the card grows into the day', async () => { await m.getByRole('button', { name: /^Open (this day|today)$/ }).click(); }, 1200));
  out.push(await measure(page, 'Calendar: the day goes back into the month', () => m.getByRole('button', { name: 'Back to the month' }).click(), 900));
  out.push(await measure(page, 'Tab change to Meals (seen before)', async () => { await tab(page, 'Meals'); }, 1600));
  out.push(await measure(page, 'Meal opens full screen', async () => { await m.getByRole('button', { name: /^Dal rice / }).click(); }, 1100));
  out.push(await measure(page, 'Meal photo: thumbnail grows to full screen', async () => { await page.getByRole('dialog').getByRole('button', { name: /Photo 1/ }).click(); }, 1100));
  out.push(await measure(page, 'Meal photo: drag down to dismiss', async () => {
    const r = (await page.getByRole('dialog', { name: /^Photo of/ }).getByRole('img').boundingBox())!; const x = r.x + r.width / 2, y = r.y + r.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 12; i++) { await page.mouse.move(x, y + i * 16); await page.waitForTimeout(16); }
    await page.mouse.up();
  }, 1100));
  out.push(await measure(page, 'Meal closes back into its plate', () => page.getByRole('button', { name: 'Close meal' }).click(), 900));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  out.push(await measure(page, 'Tab change to Habits (first visit: orbs appear one by one)', async () => { await tab(page, 'Habits'); }, 1500));
  out.push(await measure(page, 'Habit orb: liquid fills, ring bursts, number rolls', async () => { await m.getByRole('checkbox', { name: 'Complete today: Gym' }).click(); }, 1400));
  out.push(await measure(page, 'Habit history sheet', async () => { await m.getByRole('button', { name: /^Gym history/ }).click(); }, 1300));
  await page.keyboard.press('Escape'); await page.waitForTimeout(600);
  out.push(await measure(page, 'Five quick tab changes', async () => { await page.evaluate(() => { const b = [...document.querySelectorAll<HTMLElement>('.tabs .tab')]; [1, 2, 3, 0, 2].forEach((i, k) => setTimeout(() => { b[i].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b[i].dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); b[i].click(); }, k * 60)); }); }, 1200));
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Meals'); // always the last one that was tapped
  await tab(page, 'Today'); await page.waitForTimeout(1500);
  out.push(await measure(page, 'Idle Today (three stars twinkle)', async () => {}, 2000));

  mkdirSync('docs', { recursive: true });
  writeFileSync('docs/perf-4x-throttle.json', JSON.stringify({ note: 'Desktop Chrome, headless, no GPU, CPU throttled 4x. No canvas or shader: the background is static CSS. Not a measurement of any phone. firstFrameMs, contentMs and settledMs count from the touch; settledMs leaves out loops, toasts and the effects of a completion.', animations: out }, null, 2));
  console.table(out);
  for (const r of out) expect(r.medianMs, `${r.name}: median frame`).toBeLessThan(25);
});
