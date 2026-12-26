import { expect, test, type Page } from '@playwright/test';

/** How far the centre of an element is from a point. */
const off = (page: Page, sel: string, x: number, y: number) => page.locator(sel).evaluate((el, p) => { const r = el.getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - p.x, r.top + r.height / 2 - p.y); }, { x, y });

test('the ring stays around the pointer while the mouse is pressed', async ({ page }) => {
  test.skip(test.info().project.name !== 'laptop', 'only drawn for a mouse');
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Journal' })).toBeVisible(); // the app is up and follows the mouse
  expect(await off(page, '.cursor-ring', 0, 0)).toBeGreaterThan(100); // out of sight until the mouse has moved
  for (const [x, y] of [[1270, 790], [640, 6], [30, 780]]) { // corners and edges, where a press opens nothing
    await page.mouse.move(x, y);
    const near = (sel: string) => expect.poll(() => off(page, sel, x, y), { timeout: 5000 }).toBeLessThan(1.5);
    await near('.cursor-ring'); await near('.cursor-dot');
    await page.mouse.down();
    await expect(page.locator('.cursor-ring')).toHaveClass(/down/);
    await expect.poll(() => page.locator('.cursor-ring').evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(47); // fully grown
    await near('.cursor-ring');
    await page.mouse.up();
    await expect(page.locator('.cursor-ring')).not.toHaveClass(/down/);
  }
  // A press that the browser takes over (a drag, a scroll) ends without a pointerup.
  await page.mouse.down(); await expect(page.locator('.cursor-ring')).toHaveClass(/down/);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel')));
  await expect(page.locator('.cursor-ring')).not.toHaveClass(/down/); await page.mouse.up();
});
