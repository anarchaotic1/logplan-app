import { createServer } from 'node:http'; import { existsSync, readFileSync } from 'node:fs'; import { extname, join } from 'node:path';
import { chromium } from '@playwright/test';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
let root = ''; const s = createServer((q, r) => { const p = new URL(q.url, 'http://x').pathname, f = join(root, p === '/' ? 'index.html' : p); if (!existsSync(f)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': T[extname(f)] || 'application/octet-stream' }).end(readFileSync(f)); }).listen(4998);
const run = async (name, dir, channel, headless, scale, gpu) => {
  root = dir; const args = ['--no-sandbox', `--force-device-scale-factor=${scale}`, ...(gpu ? ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--enable-zero-copy'] : [])];
  let b; try { b = await chromium.launch({ channel, headless, args }); } catch (e) { console.log('RESULT', name, channel, 'no browser', String(e).slice(0, 80)); return; }
  try {
    const ctx = await b.newContext({ viewport: null, serviceWorkers: 'block' }), page = await ctx.newPage(), eye = await ctx.newPage(); await page.bringToFront();
    await page.goto('http://localhost:4998/'); await page.getByRole('textbox', { name: 'Journal' }).waitFor(); await page.waitForTimeout(800);
    const W = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
    await page.addStyleTag({ content: '#root > :not(.cursor-ring):not(.cursor-dot){opacity:0!important} html,body,#root{background:#000!important} body::before,body::after,#root::before,#root::after{display:none!important}' });
    const tab = await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: /^Calendar/ }).boundingBox();
    for (const [what, x, y] of [['empty', W[0] - 90, W[1] - 90], ['middle', Math.round(W[0] / 2), Math.round(W[1] / 2)], ['moving', Math.round(W[0] / 2), Math.round(W[1] / 2)], ['quick', Math.round(W[0] / 2), Math.round(W[1] / 2)]]) {
      await page.mouse.move(x - 30, y - 20); await page.mouse.move(x, y, { steps: 4 }); await page.waitForTimeout(900);
      const cdp = await ctx.newCDPSession(page), shots = []; cdp.on('Page.screencastFrame', (f) => { shots.push(f.data); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
      await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 }); await page.waitForTimeout(150);
      if (what === 'moving') { for (let i = 0; i < 24; i++) { if (i === 6) await page.mouse.down(); if (i === 16) await page.mouse.up(); await page.mouse.move(x + (i % 2 ? 6 : -6), y + (i % 3) * 3); await page.waitForTimeout(12); } await page.mouse.move(x, y); }
      else if (what === 'quick') { for (let i = 0; i < 4; i++) { await page.mouse.down(); await page.waitForTimeout(40 + i * 25); await page.mouse.up(); await page.waitForTimeout(60); } }
      else { await page.mouse.down(); await page.waitForTimeout(350); await page.mouse.up(); } await page.waitForTimeout(350); await cdp.send('Page.stopScreencast'); await cdp.detach();
      let worst = 0, n = 0, bad = null, box = null;
      for (const b64 of shots) { const f = await eye.evaluate(async ({ b64, w }) => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data, k = i.width / w, r = [1e9, 1e9, -1, -1]; for (let j = 0; j < d.length; j += 4) if (d[j] + d[j + 1] + d[j + 2] > 60) { const px = (j / 4) % c.width / k, py = Math.floor(j / 4 / c.width) / k; r[0] = Math.min(r[0], px); r[2] = Math.max(r[2], px); r[1] = Math.min(r[1], py); r[3] = Math.max(r[3], py); } return r; }, { b64, w: W[0] }); if (f[2] < 0) continue; n++; if (!bad && Math.max(x - f[0], f[2] - x, y - f[1], f[3] - y) > 36) { bad = b64; box = f; } worst = Math.max(worst, x - f[0], f[2] - x, y - f[1], f[3] - y); }
      console.log('RESULT', name, channel, b.version(), headless ? 'headless' : 'headed', gpu ? 'gpu' : '-', `dpr ${W[2]}`, what, `frames ${n}`, `reach ${worst.toFixed(1)}`, worst > 36 ? '<<< JUMPS' : '');
      if (bad && name === 'new') { console.log('RESULT box', JSON.stringify(box), 'pointer', x, y, 'window', W, 'dialogs', await page.evaluate(() => [...document.querySelectorAll('[role=dialog]')].map((e) => e.getAttribute('aria-label')).join()), 'selection', await page.evaluate(() => getSelection()?.toString().slice(0, 80)), 'body', await page.evaluate(() => [...document.body.children, ...document.querySelector('#root').children].map((e) => e.tagName + '.' + e.className + ':' + getComputedStyle(e).opacity).join(' ')));
        for (const l of await eye.evaluate(async (b64) => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data, C = 110, R = 40, out = []; for (let r = 0; r < R; r++) { let s = ''; for (let q = 0; q < C; q++) { let m = 0; for (let yy = Math.floor(r * c.height / R); yy < (r + 1) * c.height / R; yy++) for (let xx = Math.floor(q * c.width / C); xx < (q + 1) * c.width / C; xx++) { const k = (yy * c.width + xx) * 4; m = Math.max(m, d[k] + d[k + 1] + d[k + 2]); } s += m > 400 ? '#' : m > 60 ? '+' : '.'; } if (/[#+]/.test(s)) out.push(String(r).padStart(2) + ' ' + s); } return out; }, bad)) console.log('RESULT pic', l); }
    }
  } catch (e) { console.log('RESULT', name, channel, 'error', String(e).split('\n')[0].slice(0, 160)); }
  await b.close();
};
for (const [name, dir] of [['new', 'dist']]) for (const ch of ['chrome']) for (const [hl, sc, gpu] of [[false, 1.25, false], [false, 1.5, false]]) await run(name, dir, ch, hl, sc, gpu);
s.close(); process.exit(0);
