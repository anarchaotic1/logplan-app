import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { main, project, settle, start, tab } from './helpers';

/** What is in front while things move. End states cannot show this: in 2.3 the Calendar's day card was drawn over the tab bar for the
 *  length of the switch and jumped behind it at the end. Here the animations run at a tenth of their speed, frames are taken on the way,
 *  and the tab bar and the + button, painted in one flat colour, must be whole in every one.
 *  LAYERS_DIR=folder keeps the frames; LAYERS_LOOK=1 leaves the colours alone, for looking at them. */
test.use({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 3 });
const DIR = process.env.LAYERS_DIR, LOOK = !!process.env.LAYERS_LOOK;

test('the tab bar and the + button stay in front in every frame of a switch', async ({ page, context }) => {
  test.skip(project() !== 'phone', 'the phone layout, with motion');
  test.setTimeout(300000);
  await start(page);
  const m = main(page), cdp = await context.newCDPSession(page), eye = await context.newPage();
  await page.bringToFront();
  await cdp.send('Animation.enable');
  await page.addStyleTag({ content: `.toast-zone{display:none!important}${LOOK ? '' : '.nav,.fab{background:#f0f!important;box-shadow:none!important;border-color:#f0f!important}.nav *,.fab *{opacity:0!important}'}` });
  const seen: string[] = [];
  let step = 0;
  /** Share of a box in a picture that is not the flat colour, in percent. */
  const other = (png: Buffer, boxes: number[][]) => eye.evaluate(async ({ b64, boxes }) => {
    const im = new Image(); im.src = `data:image/png;base64,${b64}`; await im.decode();
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const g = c.getContext('2d')!; g.drawImage(im, 0, 0);
    return boxes.map(([x, y, w, h]) => { const d = g.getImageData(x, y, w, h).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 215 || d[i + 1] > 40 || d[i + 2] < 215) n++; return +((n * 400) / d.length).toFixed(1); });
  }, { b64: png.toString('base64'), boxes });
  const during = async (name: string, act: () => Promise<unknown>, covered = false) => {
    const k = String(++step).padStart(2, '0');
    if (!covered) await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.1 });
    await act();
    const until = Date.now() + (covered ? 900 : 4500), bad: string[] = [];
    let n = 0;
    while (Date.now() < until) {
      const png = await page.screenshot(LOOK || covered ? { scale: 'css', type: 'jpeg', quality: 70 } : {});
      const keep = () => { if (DIR) { mkdirSync(DIR, { recursive: true }); writeFileSync(`${DIR}/${k}-${name.replace(/\W+/g, '-')}-${String(n).padStart(2, '0')}.${LOOK || covered ? 'jpg' : 'png'}`, png); } };
      n++;
      if (LOOK || covered) { keep(); continue; }
      const boxes = await page.evaluate(() => [['.nav', 22], ['.fab', 10]].map(([q, inset]) => { const r = document.querySelector(q as string)!.getBoundingClientRect(), i = inset as number; return [r.left + i, r.top + i, r.width - 2 * i, r.height - 2 * i].map((v) => Math.round(v * 3)); }));
      const [bar, plus] = await other(png, boxes);
      if (bar > 1 || plus > 1) { if (!bad.length) keep(); bad.push(`frame ${n}: ${bar}% of the tab bar and ${plus}% of the + button covered`); }
    }
    expect(n, 'frames taken').toBeGreaterThan(5);
    seen.push(`${name}: ${bad.length} of ${n} frames${bad.length ? ` (${bad[0]})` : ''}`);
    if (!covered) await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
    await settle(page, 700);
    return bad.length;
  };
  let wrong = 0;
  // These lie over the tab bar on purpose. They run at full speed and before anything is slowed: the motion library starts an exit by the
  // real clock, which a slowed page clock falls behind. They have to be gone afterwards.
  await tab(page, 'Meals'); await settle(page, 700);
  await during('meal open', () => m.getByRole('button', { name: /^Dal rice / }).click(), true);
  await during('meal close', () => page.keyboard.press('Escape'), true);
  await expect(page.locator('.meal-view')).toHaveCount(0);
  await tab(page, 'Today'); await settle(page, 700);
  await during('settings open', () => m.getByRole('button', { name: 'Settings' }).click(), true);
  await during('settings close', () => page.keyboard.press('Escape'), true);
  await expect(page.locator('.sheet')).toHaveCount(0);
  // The Calendar opens on today, whose card lies partly behind the tab bar.
  for (const t of ['Calendar', 'Today', 'Calendar', 'Meals', 'Calendar', 'Habits', 'Calendar']) wrong += await during(`to ${t}`, () => tab(page, t));
  await expect(m.locator('.day-card')).toBeVisible();
  wrong += await during('pick another day', () => m.locator('.cal-cell:not(.out)').nth(9).click({ force: true }));
  wrong += await during('open the day', () => m.getByRole('button', { name: 'Open this day' }).click());
  wrong += await during('back to the month', () => m.getByRole('button', { name: 'Back to the month' }).click());
  wrong += await during('next month', () => m.getByRole('button', { name: 'Next month' }).click());
  await tab(page, 'Today'); await settle(page, 700);
  wrong += await during('previous day', () => m.getByRole('button', { name: 'Previous day' }).click());
  wrong += await during('hour view', () => m.getByRole('button', { name: 'Hour view' }).click());
  wrong += await during('back from the hour view', () => m.getByRole('button', { name: /^Back/ }).first().click());
  console.log(seen.join('\n'));
  expect(wrong, seen.join('\n')).toBe(0);
});
