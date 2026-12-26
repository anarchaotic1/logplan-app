import { test } from '@playwright/test';
import { main, start } from './helpers';
for (const mode of ['plain', 'reload', 'drag', 'dragwait', 'hold']) test(mode, async ({ page }) => {
  const errors = await start(page);
  const m = main(page), sheet = page.locator('.sheet');
  if (mode === 'reload') { await page.reload(); await page.waitForTimeout(1500); }
  await m.getByRole('button', { name: 'Arrange sections' }).click(); await page.waitForTimeout(900);
  const state = (w: string) => page.evaluate((w) => { const s = document.querySelector('.sheet') as HTMLElement | null, a = document.activeElement as HTMLElement; return `${w} | sheet ${s ? `inert=${s.inert} style="${s.getAttribute('style')}"` : 'none'} | active ${a?.tagName}.${a?.className} | rows ${[...document.querySelectorAll('.arrange-row')].map((r) => (r as HTMLElement).dataset.k + (r.hasAttribute('data-held') ? '*' : '')).join()} | dialogs ${[...document.querySelectorAll('[role=dialog]')].map((d) => d.getAttribute('aria-label')).join()}`; }, w);
  if (mode.startsWith('drag') || mode === 'hold') {
    const from = (await sheet.locator('[data-grip=sleep]').boundingBox())!, to = (await sheet.locator('[data-grip=sky]').boundingBox())!;
    console.log(mode, JSON.stringify({ from, to }));
    await page.mouse.move(from.x + 24, from.y + 24); await page.mouse.down();
    for (let i = 1; i <= 20; i++) { await page.mouse.move(from.x + 24, from.y + 24 + ((to.y - 12 - from.y) * i) / 20); await page.waitForTimeout(40); }
    console.log(mode, await state('held'));
    await page.mouse.up();
  }
  if (mode === 'dragwait') await page.waitForTimeout(1500);
  console.log(mode, await state('before'));
  await page.evaluate(() => document.addEventListener('keydown', (e) => console.log('key', e.key, (e.target as HTMLElement).className), true));
  page.on('console', (c) => console.log(mode, 'page:', c.text()));
  await page.keyboard.press('Escape');
  for (const t of [50, 500, 1500]) { await page.waitForTimeout(t); console.log(mode, await state(`after ${t}`)); }
  console.log(mode, 'errors', JSON.stringify(errors));
});
