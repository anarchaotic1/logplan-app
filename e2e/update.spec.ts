import { expect, test, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import type { AddressInfo } from 'node:net';

/** A version of the site can be swapped for the next one at the same address, with the cache time GitHub Pages uses. */
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
let root = 'dist', server: Server, url = '';
test.use({ serviceWorkers: 'allow' });
test.beforeEach(async () => {
  root = 'dist';
  server = createServer((q, r) => { const p = new URL(q.url!, 'http://x').pathname, f = join(root, p === '/' ? 'index.html' : p); if (!existsSync(f)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream', 'cache-control': 'max-age=600' }).end(readFileSync(f)); });
  await new Promise<void>((res) => server.listen(0, res)); url = `http://localhost:${(server.address() as AddressInfo).port}/`;
});
test.afterEach(() => { server.closeAllConnections(); server.close(); });

/** The same build as the next version would look: another main file, so another page and another offline copy. */
function nextVersion(): string {
  const dir = mkdtempSync(join(tmpdir(), 'next-')); cpSync('dist', dir, { recursive: true });
  const main = /assets\/(index-[^"]+)\.js/.exec(readFileSync(join(dir, 'index.html'), 'utf8'))![1], js = readdirSync(join(dir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => join('assets', f));
  for (const f of ['index.html', 'sw.js', ...js]) { let s = readFileSync(join(dir, f), 'utf8').replaceAll(`${main}.js`, `${main}-next.js`); if (f === 'sw.js') s = s.replace(/(url:"index\.html",revision:")[^"]+|(revision:")[^"]+(",url:"index\.html")/, (_m, a, b, c) => (a ? `${a}next` : `${b}next${c}`)); writeFileSync(join(dir, f), s); }
  renameSync(join(dir, `assets/${main}.js`), join(dir, `assets/${main}-next.js`));
  return dir;
}
const running = (p: Page) => p.evaluate(() => document.querySelector<HTMLScriptElement>('script[type=module][src]')!.src.split('/').pop()!);
const ready = async (p: Page) => { await p.goto(url); await expect(p.getByRole('textbox', { name: 'Journal' })).toBeVisible(); await p.evaluate(() => navigator.serviceWorker.ready.then(() => 0)); await p.reload(); await expect(p.getByRole('textbox', { name: 'Journal' })).toBeVisible(); await p.waitForFunction(() => !!navigator.serviceWorker.controller); };
const later = (p: Page) => p.evaluate(() => { const now = Date.now; Date.now = () => now() + 3600000; window.dispatchEvent(new Event('focus')); });

test('a window that stays open moves to the new version by itself, but not while something is being typed', async ({ page }) => {
  test.skip(test.info().project.name !== 'laptop', 'checked once');
  await ready(page);
  const old = await running(page);
  root = nextVersion();
  const journal = page.getByRole('textbox', { name: 'Journal' });
  await journal.pressSequentially('Half a sent');
  await later(page);
  await page.waitForFunction(async (o) => !(await caches.match(new URL(`assets/${o}`, location.href), { ignoreSearch: true })), old, { timeout: 15000 }); // the new version is in place
  await page.waitForTimeout(4000);
  expect(await running(page)).toBe(old); await journal.pressSequentially('ence');
  await expect(journal).toHaveValue('Half a sentence');
  await journal.blur();
  await expect.poll(() => running(page).catch(() => old), { timeout: 15000 }).toContain('-next');
  await expect(journal).toHaveValue('Half a sentence');
});
