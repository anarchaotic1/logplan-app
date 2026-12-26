import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
test.use({ serviceWorkers: 'allow' });
const T: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const name = (d: string) => /index-[^"]+\.js/.exec(readFileSync(join(d, 'index.html'), 'utf8'))![0];
const names: Record<string, string> = { [name('old240')]: '2.4.0', [name('old241')]: '2.4.1', [name('dist')]: '2.4.2' };
for (const from of ['old240', 'old241']) test(`browser that has ${from}`, async ({ page }) => {
  let root = from; const s = createServer((q, r) => { const p = new URL(q.url!, 'http://x').pathname.replace('/logplan-app', ''), f = join(root, p === '/' ? 'index.html' : p); if (!existsSync(f)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': T[extname(f)] || 'application/octet-stream', 'cache-control': 'max-age=600' }).end(readFileSync(f)); });
  await new Promise<void>((res) => s.listen(4999, res));
  const ver = () => page.evaluate(() => document.querySelector<HTMLScriptElement>('script[type=module][src]')!.src.split('/').pop()!).then((v) => names[v] || v).catch(() => 'loading');
  const up = () => expect(page.getByRole('textbox', { name: 'Journal' })).toBeVisible();
  await page.goto('http://localhost:4999/logplan-app/'); await up(); await page.evaluate(() => navigator.serviceWorker.ready.then(() => 0)); await page.reload(); await up();
  await page.getByRole('textbox', { name: 'Journal' }).fill('Kept'); await page.waitForTimeout(1000);
  console.log('RESULT start', await ver());
  if (from === 'old240') {
    root = 'old241'; await page.reload(); await up(); await page.waitForTimeout(6000); console.log('RESULT 2.4.1 published, normal reload, 6 s later:', await ver());
    await page.reload(); await up(); await page.waitForTimeout(3000); console.log('RESULT second normal reload:', await ver());
    const cdp = await page.context().newCDPSession(page); await cdp.send('Page.reload', { ignoreCache: true }); await page.waitForTimeout(3000); await up(); console.log('RESULT hard reload:', await ver());
    await page.reload(); await up(); await page.waitForTimeout(3000); console.log('RESULT normal reload after that:', await ver());
  }
  root = 'dist'; await page.reload(); await up(); console.log('RESULT new build published, right after one normal reload:', await ver());
  const t = Date.now(); while ((await ver()) !== '2.4.2' && Date.now() - t < 20000) await page.waitForTimeout(200);
  console.log('RESULT', await ver(), 'after', Date.now() - t, 'ms without touching it');
  await up(); await page.waitForTimeout(3000); console.log('RESULT settled on', await ver(), 'entry:', await page.getByRole('textbox', { name: 'Journal' }).inputValue());
  s.closeAllConnections(); s.close();
});
