import { test } from '@playwright/test';
import { main, start } from './helpers';
for (const [what, clock, reload] of [['Settings', true, true], ['Arrange sections', true, true], ['Settings', false, true], ['Arrange sections', false, true], ['Settings', true, false]] as const) test(`${what} clock=${clock} reload=${reload}`, async ({ page }) => {
  await start(page, clock);
  const m = main(page), tag = `>> ${what} fixedclock=${clock} reload=${reload}`;
  if (reload) { await page.reload(); await page.waitForTimeout(1500); }
  for (const round of [1, 2]) {
    await m.getByRole('button', { name: what, exact: true }).click(); await page.waitForTimeout(900);
    const top = await page.evaluate(() => Math.round(document.querySelector('.sheet')!.getBoundingClientRect().top));
    await page.keyboard.press('Escape');
    const t0 = Date.now(); let gone = -1;
    while (Date.now() - t0 < 7000) { if (!(await page.locator('.sheet').count())) { gone = Date.now() - t0; break; } await page.waitForTimeout(100); }
    console.log(tag, 'round', round, 'opened at', top, gone < 0 ? 'still in the page after 7 s' : `left after ${gone} ms`);
  }
});
