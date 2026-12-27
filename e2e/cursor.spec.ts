import { expect, test, type Browser, type Page } from '@playwright/test';

/** What is painted, not what the layout says: every frame the browser puts on screen from before a press until after the release.
 *  Everything but the pointer is made transparent (it still takes clicks), so whatever is lit up is the ring and the dot. */
interface Frame { left: number; top: number; right: number; bottom: number; lit: number }
export async function pressFrames(browser: Browser, page: Page, x: number, y: number): Promise<Frame[]> {
  const eye = await browser.newPage(); await eye.goto('about:blank');
  await page.addStyleTag({ content: '#root > :not(.cursor-ring):not(.cursor-dot){opacity:0!important} html,body,#root{background:#000!important} body::before,body::after,#root::before,#root::after{display:none!important}' });
  await page.mouse.move(x - 30, y - 20); await page.mouse.move(x, y, { steps: 4 }); await page.waitForTimeout(900); // the ring has caught up
  const cdp = await page.context().newCDPSession(page), shots: string[] = [];
  cdp.on('Page.screencastFrame', (f) => { shots.push(f.data); void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  await page.waitForTimeout(150); await page.mouse.down(); await page.waitForTimeout(350); await page.mouse.up(); await page.waitForTimeout(350);
  await cdp.send('Page.stopScreencast'); await cdp.detach();
  const width = page.viewportSize()?.width ?? await page.evaluate(() => innerWidth), out: Frame[] = [];
  for (const b64 of shots) out.push(await eye.evaluate(async ({ b64, width }) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data, k = img.width / width, r = { left: 1e9, top: 1e9, right: -1, bottom: -1, lit: 0 };
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) { const px = (i / 4) % c.width / k, py = Math.floor(i / 4 / c.width) / k; r.lit++; r.left = Math.min(r.left, px); r.right = Math.max(r.right, px); r.top = Math.min(r.top, py); r.bottom = Math.max(r.bottom, py); }
    return r;
  }, { b64, width }));
  await eye.close();
  return out;
}
/** How far anything lit reaches from the pointer, in the worst frame. The ring's radius is 16, with the halo 24. */
export const reach = (fs: Frame[], x: number, y: number) => Math.max(...fs.map((f) => Math.max(x - f.left, f.right - x, y - f.top, f.bottom - y)));

for (const scale of [1, 1.25, 1.5]) test(`every painted frame of a click keeps the ring around the pointer, screen at ${scale * 100}%`, async ({ browser }) => {
  test.skip(test.info().project.name !== 'laptop', 'only drawn for a mouse');
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: scale, serviceWorkers: 'block' });
  const page = await context.newPage(); await page.goto('http://localhost:4173/');
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.locator('.toast-zone')).toHaveText('', { timeout: 15000 }); // its message has gone
  await expect(page.getByRole('textbox', { name: 'Journal' })).toBeVisible();
  const tab = (await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: /^Calendar/ }).boundingBox())!;
  for (const [x, y] of [[1200, 700], [940, 40], [Math.round(tab.x + tab.width / 2), Math.round(tab.y + tab.height / 2)]]) { // empty places and a button
    const frames = (await pressFrames(browser, page, x, y)).filter((f) => f.lit);
    expect(frames.length, 'frames were captured').toBeGreaterThan(3);
    expect(reach(frames, x, y)).toBeLessThan(28);
    expect(reach(frames, x, y)).toBeGreaterThan(13); // the ring itself was seen
  }
  // The press shows, and a press that the browser takes over (a drag) ends without a pointerup.
  const ring = page.locator('.cursor-ring');
  await page.mouse.move(1200, 700); await page.mouse.down(); await expect(ring).toHaveClass(/down/);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel'))); await expect(ring).not.toHaveClass(/down/); await page.mouse.up();
  await context.close();
});
