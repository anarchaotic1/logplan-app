import { expect, test, type Page } from '@playwright/test';
import { allHours, main, pngBuffer, project, reduced, settle, start, tab } from './helpers';
import { axe, targetsAndText } from './rules';

/** Accessibility checks on every screen: axe (WCAG 2.2 A and AA rules; serious and critical findings fail),
 *  48 px touch targets, 12 px minimum text, visible focus, focus trapping, reflow at 200% text and at 400% zoom,
 *  and text contrast against the brightest pixel the background can produce. The rules themselves are in rules.ts. */

/** Problems are collected across all screens and reported together. */
let found: string[] = [];
/** A page that opens grows to its full size. On a busy runner that can outlast the pause, and its buttons measured smaller than they are: wait until it is full size. */
const grown = (page: Page) => page.waitForFunction(() => [...document.querySelectorAll<HTMLElement>('[role=dialog]')].every((e) => !e.offsetWidth || Math.abs(e.getBoundingClientRect().width / e.offsetWidth - 1) < 0.003), null, { polling: 100, timeout: 10000 });
const check = async (page: Page, where: string) => {
  await settle(page, 700); await grown(page);
  let seen = await axe(page, where);
  // A notice caught halfway through its fade-out has no contrast to measure: look again. A real fault is still there the second time.
  for (let i = 0; i < 3 && seen.some((v) => /\.toast|\.t-tx/.test(v)); i++) { await settle(page, 600); seen = await axe(page, where); }
  found.push(...seen, ...(await targetsAndText(page, where)));
};

test('every screen passes axe, target-size, text-size and structure checks', async ({ page }) => {
  test.skip(reduced(), 'same markup as the phone project');
  test.setTimeout(180000);
  found = [];
  await start(page);
  const m = main(page);
  await check(page, 'Today');
  await m.getByRole('button', { name: /^Start a timer for / }).click();
  await check(page, 'Today with the timer');
  await m.getByRole('button', { name: 'Show the eclipse' }).click();
  await expect(page.getByRole('dialog', { name: /^Timer for / })).toBeVisible();
  await check(page, 'Eclipse');
  await page.keyboard.press('Escape');
  await tab(page, 'Meals'); await check(page, 'The bar of the timer');
  await tab(page, 'Today'); await m.getByRole('button', { name: 'Discard' }).click();
  await m.getByRole('button', { name: 'Hours of the day' }).click(); await check(page, 'Today, the hours folded');
  await m.getByRole('button', { name: 'Hours of the day' }).click(); await allHours(page);
  const todos = m.getByRole('region', { name: 'To-dos' });
  await todos.getByRole('button', { name: /^To-do: Book dentist/ }).click();
  await todos.getByLabel(/^Add a step/).fill('Find the number'); await page.keyboard.press('Enter');
  await todos.locator('.td-h').click();
  await check(page, 'Today, a to-do with steps and Any day');
  await m.getByRole('button', { name: 'Log sleep' }).click();
  await expect(m.getByRole('slider', { name: 'Bedtime' })).toBeVisible();
  await check(page, 'Sleep, last night being changed');
  await tab(page, 'Today');
  await m.getByRole('button', { name: 'Arrange sections' }).click();
  await check(page, 'Arrange sections');
  await page.keyboard.press('Escape');
  await m.evaluate((el) => el.scrollTo({ top: 0 }));
  for (let i = 0; i < 7; i++) await m.getByText(/· Week \d+$/).first().click();
  await expect(page.getByRole('dialog', { name: 'Night sky' })).toBeVisible();
  await check(page, 'Night sky');
  await page.keyboard.press('Escape');
  await m.getByRole('button', { name: /blocks done\. .*Opens/ }).click();
  await check(page, 'Hour view');
  await m.getByRole('button', { name: /Edit block Gym/ }).click();
  await check(page, 'Block sheet');
  await page.keyboard.press('Escape');
  await m.getByRole('button', { name: 'Back to the day overview' }).click();
  await m.getByRole('button', { name: /^To-do: Book dentist/ }).click();
  await m.getByRole('button', { name: 'Edit to-do Book dentist' }).click();
  await check(page, 'To-do sheet');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quick capture' }).click();
  await check(page, 'Quick capture');
  await page.getByRole('dialog').getByRole('button', { name: 'To-do' }).click(); await check(page, 'Quick capture, to-do');
  await page.getByRole('dialog').getByRole('button', { name: 'Habit' }).click();
  await check(page, 'Quick capture, habits');
  await page.keyboard.press('Escape');

  await tab(page, 'Calendar');
  await check(page, 'Calendar month');
  await m.getByRole('button', { name: 'Search all days' }).click();
  await check(page, 'Search, open');
  await m.getByRole('searchbox').fill('gym');
  await expect(m.getByRole('region', { name: 'Search results' })).toBeVisible();
  await check(page, 'Search results');
  await m.getByRole('button', { name: 'Close search' }).click();
  await m.getByRole('button', { name: /^Friday 13 November\./ }).click();
  await check(page, 'Calendar month with a day card');
  await m.getByRole('button', { name: 'Open this day' }).click();
  await check(page, 'Calendar day');
  await m.getByRole('button', { name: 'Back to the month' }).click();
  await m.getByRole('button', { name: 'Look back on this week' }).click(); await check(page, 'Look back on the week');
  await m.getByRole('button', { name: 'Back', exact: true }).click();
  await tab(page, 'Today');
  await m.getByRole('button', { name: 'Settings' }).click();
  const set = page.getByRole('dialog');
  for (const [row, title] of [['Countdowns', 'Countdowns'], ['Day templates', 'Day templates'], ['Repeating', 'Repeating blocks and to-dos'], ['Day and categories', 'Day and categories']]) {
    await set.getByRole('button', { name: new RegExp(`^${row}`) }).click();
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role=dialog]')), `${title}: the focus stays in the sheet`).toBe(true);
    if (row === 'Day templates') { await set.getByRole('textbox', { name: /Name for a template/ }).fill('Standard day'); await set.getByRole('button', { name: 'Save' }).click(); }
    await check(page, `Settings, ${title}`);
    if (row === 'Countdowns') { await set.getByRole('button', { name: 'Add countdown' }).click(); await check(page, 'Countdown sheet'); await set.getByRole('button', { name: 'Back to Countdowns' }).click(); }
    await set.getByRole('button', { name: 'Back to Settings' }).click();
  }
  await page.keyboard.press('Escape');

  await tab(page, 'Meals');
  await check(page, 'Meals');
  await m.getByRole('button', { name: /^Add (breakfast|lunch|dinner|snack|meal)$/ }).click();
  await check(page, 'Meals, add form');
  await m.getByRole('button', { name: /^Dal rice / }).click();
  const meal = page.getByRole('dialog', { name: /^Dal rice, / });
  await meal.getByLabel('Choose photos for Dal rice').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: await pngBuffer(page, 800, 600) });
  await expect(meal.getByRole('button', { name: /Photo 1/ }).locator('img')).toBeVisible();
  await check(page, 'Meal, full screen');
  await meal.getByRole('button', { name: 'Close', exact: true }).scrollIntoViewIfNeeded();
  await check(page, 'Meal, full screen, lower part');
  await meal.getByRole('button', { name: /Photo 1/ }).click();
  await check(page, 'Photo viewer');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await tab(page, 'Habits');
  await check(page, 'Habits');
  await m.getByRole('button', { name: /^Gym history/ }).click();
  await check(page, 'Habit history');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Add habit' }).click();
  await check(page, 'Habit sheet');
  await page.keyboard.press('Escape');

  await tab(page, 'Today');
  await m.getByRole('button', { name: 'Settings' }).click();
  await check(page, 'Settings');
  await page.getByRole('dialog').getByRole('button', { name: 'Manual' }).click();
  await page.getByRole('dialog').getByLabel('Latitude').scrollIntoViewIfNeeded();
  await check(page, 'Settings, sunset');
  await page.getByRole('dialog').getByRole('button', { name: 'Export encrypted' }).scrollIntoViewIfNeeded();
  await check(page, 'Settings, data section');
  expect(found).toEqual([]);
});

test('keyboard: visible focus, sheets trap focus and give it back, Escape closes', async ({ page }) => {
  test.skip(project() !== 'laptop', 'keyboard use is checked at laptop size');
  await start(page);
  // Start from the top of the page (a click sets where Tab continues from; start() clicked inside the main pane).
  await page.locator('nav.side > div').first().click();
  await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => { const el = document.activeElement!; const cs = getComputedStyle(el); return { tag: el.tagName, style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), color: cs.outlineColor }; });
  expect(ring.style).toBe('solid');
  expect(ring.width).toBeGreaterThanOrEqual(2);
  expect(ring.color).toBe('rgb(255, 255, 255)');
  // Focus order follows the page: sidebar first, then the main content.
  const order: string[] = [];
  for (let i = 0; i < 9; i++) { order.push(await page.evaluate(() => (document.activeElement?.closest('nav, main, aside') as HTMLElement | null)?.tagName || '?')); await page.keyboard.press('Tab'); }
  expect(order.join(' ')).toMatch(/^(NAV )+(MAIN ?)+$/);
  // N opens quick capture; Tab never leaves the dialog; Escape closes and focus returns.
  const fab = page.getByRole('button', { name: 'Quick capture' });
  await fab.focus();
  await page.keyboard.press('Enter');
  const dlg = page.getByRole('dialog', { name: 'Quick capture' });
  await expect(dlg).toBeVisible();
  for (let i = 0; i < 14; i++) { await page.keyboard.press(i % 3 === 2 ? 'Shift+Tab' : 'Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true); }
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(fab).toBeFocused();
  // Shortcuts.
  await page.keyboard.press('2');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar');
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox')).toBeFocused();
  await page.waitForTimeout(150); // the box is given the focus once more with the next frame
  await page.getByRole('searchbox').blur();
  await page.keyboard.press('t');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Today, ');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Friday 13 November');
});

test('layout survives 200% text and 400% zoom without sideways scrolling or clipped controls', async ({ page }) => {
  test.skip(project() !== 'phone', 'checked at phone size');
  test.setTimeout(240000);
  await start(page);
  const m = main(page);
  const overflow = () => page.evaluate(() => {
    const out: string[] = [];
    const mainEl = document.querySelector('main')!;
    if (mainEl.scrollWidth > mainEl.clientWidth + 1) out.push(`main scrolls sideways by ${mainEl.scrollWidth - mainEl.clientWidth}px`);
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page scrolls sideways');
    const scope = document.querySelector('[role=dialog]') || document.body;
    scope.querySelectorAll('button, input, select, textarea, h1, h2, .tab').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || el.matches('.sr') || el.closest('.heat-scroll, .lg-cats, [inert]') || (el as HTMLInputElement).type === 'file') return;
      if (r.right > innerWidth + 1 || r.left < -1) out.push(`off screen: ${(el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 30)} (${Math.round(r.left)}..${Math.round(r.right)})`);
      if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX === 'hidden' && !el.classList.contains('clip') && !el.querySelector('.clip')) out.push(`clipped: ${(el.textContent || '').trim().slice(0, 30)}`);
    });
    return out;
  });
  const visit = async (label: string) => {
    for (const t of ['Today', 'Calendar', 'Meals', 'Habits', 'Sleep']) { await tab(page, t); await settle(page, 500); expect(await overflow(), `${label}: ${t}`).toEqual([]); }
    await tab(page, 'Calendar'); await m.getByRole('button', { name: 'Search all days' }).click(); await settle(page, 400);
    expect(await overflow(), `${label}: Calendar, search open`).toEqual([]);
    await m.getByRole('button', { name: 'Close search' }).click();
    await m.getByRole('button', { name: 'Look back on this week' }).click(); await settle(page, 500);
    expect(await overflow(), `${label}: the week`).toEqual([]);
    await m.getByRole('button', { name: 'Back', exact: true }).click();
    await tab(page, 'Today'); await allHours(page);
    await page.getByRole('button', { name: 'Quick capture' }).click(); await settle(page, 500);
    expect(await overflow(), `${label}: logging`).toEqual([]);
    await page.keyboard.press('Escape'); await settle(page, 400);
    await m.getByRole('button', { name: /Edit block Gym/ }).click(); await settle(page, 500);
    expect(await overflow(), `${label}: block sheet`).toEqual([]);
    await page.keyboard.press('Escape');
    await m.getByRole('button', { name: 'Settings' }).click(); await settle(page, 500);
    await page.getByRole('dialog').getByRole('button', { name: 'Manual' }).click();
    expect(await overflow(), `${label}: settings`).toEqual([]);
    for (const p of ['Countdowns', 'Day templates', 'Repeating', 'Day and categories']) {
      await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${p}`) }).click(); await settle(page, 300);
      expect(await overflow(), `${label}: settings, ${p}`).toEqual([]);
      await page.getByRole('dialog').getByRole('button', { name: 'Back to Settings' }).click();
    }
    await page.getByRole('dialog').getByRole('button', { name: 'Bengaluru' }).click();
    await page.keyboard.press('Escape'); await settle(page, 400);
    // New in 2.2: the eclipse focus screen, the meal opened full screen, the habit history sheet.
    await m.getByRole('button', { name: /^Start a timer for / }).click(); await settle(page, 600);
    expect(await overflow(), `${label}: the timer`).toEqual([]);
    await m.getByRole('button', { name: 'Show the eclipse' }).click(); await settle(page, 600);
    expect(await overflow(), `${label}: eclipse`).toEqual([]);
    await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
    await tab(page, 'Meals'); await settle(page, 500);
    expect(await overflow(), `${label}: Meals`).toEqual([]);
    await m.getByRole('button', { name: /^Dal rice / }).click(); await settle(page, 700);
    expect(await overflow(), `${label}: meal open`).toEqual([]);
    await page.keyboard.press('Escape');
    await tab(page, 'Habits'); await m.getByRole('button', { name: /^Gym history/ }).click(); await settle(page, 600);
    expect(await overflow(), `${label}: habit history`).toEqual([]);
    await page.keyboard.press('Escape'); await settle(page, 400);
    await tab(page, 'Today');
  };
  // System font scaling to 200% (Android applies it to the WebView's text).
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await visit('200% text');
  await page.screenshot({ path: `docs/screenshots/${project()}/20-text-200-percent.png` });
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  // 400% zoom of a 1280 px window is a 320 px wide viewport.
  await page.setViewportSize({ width: 320, height: 640 });
  await visit('320 px wide (400% zoom)');
  await page.screenshot({ path: `docs/screenshots/${project()}/21-zoom-400-percent.png` });
});

test('the background is flat: everything behind the content is the background colour, except nine tiny stars', async ({ page }) => {
  await start(page);
  // Content hidden, so only the background is measured. Cards, sheets and bars are opaque, so the stars can only ever sit behind
  // text that is placed straight on the background, and a star is at most 2 CSS px wide.
  await page.addStyleTag({ content: '.shell, .toast-zone, .sparks, .cursor-dot, .cursor-ring { visibility: hidden !important }' });
  await page.waitForTimeout(500);
  const shotB64 = (await page.screenshot()).toString('base64');
  const r = await page.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let off = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 4) + Math.abs(d[i + 1] - 10) + Math.abs(d[i + 2] - 24) > 6) off++;
    const stars = [...document.querySelectorAll('.sky-bg i')].map((el) => el.getBoundingClientRect().width);
    return { share: off / (d.length / 4), stars, canvases: document.querySelectorAll('canvas').length };
  }, shotB64);
  console.log(`[${project()}] background pixels that are not #040A18: ${(r.share * 100).toFixed(4)}% (the stars)`);
  expect(r.share).toBeLessThan(0.0005);
  expect(r.stars).toHaveLength(9);
  expect(Math.max(...r.stars)).toBeLessThanOrEqual(2);
  expect(r.canvases).toBe(0);
});
