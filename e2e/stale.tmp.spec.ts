import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
test.use({ serviceWorkers: 'allow' });
const T: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
test('what a browser with 2.4.0 does once 2.4.1 is out', async ({ page }) => {
  let root = process.env.OLD_DIST!;
  const s = createServer((q, r) => { const p = new URL(q.url!, 'http://x').pathname.replace('/logplan-app', ''), f = join(root, p === '/' ? 'index.html' : p); if (!existsSync(f)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': T[extname(f)] || 'application/octet-stream', 'cache-control': 'max-age=600' }).end(readFileSync(f)); });
  await new Promise<void>((res) => s.listen(4999, res));
  const ver = () => page.evaluate(() => document.querySelector<HTMLScriptElement>('script[type=module][src]')!.src.split('/').pop()).catch(() => 'loading');
  const ring = async () => { const [x, y] = [900, 700]; await page.mouse.move(x - 5, y); await page.mouse.move(x, y); await page.waitForTimeout(1200); await page.mouse.down(); await page.waitForTimeout(700); const d = await page.locator('.cursor-ring').evaluate((el, p) => { const r = el.getBoundingClientRect(); return Math.round(Math.hypot(r.left + r.width / 2 - p.x, r.top + r.height / 2 - p.y)); }, { x, y }); await page.mouse.up(); await page.keyboard.press('Escape'); return d; };
  const go = async () => { await expect(page.getByRole('textbox', { name: 'Journal' })).toBeVisible(); };
  await page.goto('http://localhost:4999/logplan-app/'); await go(); await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  console.log('RESULT 1 old version:', await ver(), 'ring off by', await ring(), 'px while pressed');
  root = process.env.NEW_DIST!;
  for (let i = 0; i < 4; i++) { await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForTimeout(3000); }
  console.log('RESULT 2 tab left open 12 s, focused 4 times:', await ver(), 'ring off by', await ring());
  await page.reload(); await go(); console.log('RESULT 3 right after one normal reload:', await ver());
  const t = Date.now(); let v = await ver(); const first = v; while (v === first && Date.now() - t < 15000) { await page.waitForTimeout(250); v = await ver(); }
  await go(); console.log('RESULT 4 then, without touching it, after', Date.now() - t, 'ms:', v, 'ring off by', await ring());
  await page.reload(); await go(); await page.waitForTimeout(1500); console.log('RESULT 5 second reload:', await ver(), 'ring off by', await ring());
  s.closeAllConnections(); s.close();
});
