// Drives the real app on an Android emulator: update in place, automatic backup, Android's own backup, uninstall, reinstall, restore.
import { _android } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const PKG = 'com.hari.logplan', OUT = '/tmp/shots'; mkdirSync(OUT, { recursive: true });
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 28, timeout: 90000 }).toString();
const sh = (c) => { try { return adb('shell', c); } catch (e) { return `ERR ${e.stdout || ''}${e.stderr || ''}`; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => writeFileSync(`${OUT}/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));
const failed = []; const soft = async (name, fn) => { try { await fn(); } catch (e) { failed.push(name); log('FAILED:', name, String(e.message).slice(0, 700)); } };
const T0 = Date.now(); const log = (...a) => console.log('•', `${Math.round((Date.now() - T0) / 1000)}s`, ...a);
setTimeout(() => { console.log('STUCK after the last line above'); try { shot('99-stuck'); } catch { /* no picture */ } process.exit(1); }, 9 * 60000);
let device;
const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what} took over ${ms / 1000} s`)), ms))]);
async function open() {
  for (let i = 0; ; i++) try { return await within(openOnce(), 60000, 'opening the app'); } catch (e) { if (i === 2) throw e; log('again:', e.message.split('\n')[0]); device = null; sh(`am force-stop ${PKG}`); await sleep(2000); }
}
async function openOnce() {
  if (device) await device.close().catch(() => {});
  sh(`am start -n ${PKG}/.MainActivity`); await sleep(5000);
  [device] = await _android.devices(); device.setDefaultTimeout(30000);
  const page = await (await device.webView({ pkg: PKG })).page();
  page.setDefaultTimeout(20000);
  await page.waitForSelector('h1'); return page;
}
const dump = (page) => page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); });
  const all = (s) => new Promise((res) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => res(r.result); });
  const hex = (b) => b && Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
  const sha = async (b) => b && hex(await crypto.subtle.digest('SHA-256', b));
  const recs = await all('rec'), photos = [];
  for (const p of await all('photos')) photos.push({ id: p.id, createdAt: p.createdAt, buf: await sha(p.buf), thumb: await sha(p.thumb) });
  db.close(); const by = (a, b) => (a.id < b.id ? -1 : 1);
  return JSON.stringify({ recs: recs.sort(by), photos: photos.sort(by) }); // as text, so that a field set to undefined and a missing one are the same
}).then(JSON.parse);
const seed = (page) => page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); });
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const stamp = (i) => `${String(Date.now() - 1e7 + i).padStart(15, '0')}:00000:seed`;
  const tx = db.transaction(['rec', 'photos', 'kv'], 'readwrite'), R = tx.objectStore('rec'); let n = 0;
  const names = [[420, 45, 'Morning run', 'Health'], [540, 90, 'Deep work: RTL review', 'Work'], [660, 30, 'Stand-up and mail', 'Work'], [780, 45, 'Lunch walk', 'Health'], [900, 120, 'Study: recall practice for the entrance test', 'Study'], [1110, 60, 'Gym', 'Health'], [1290, 45, 'Read', 'Rest']];
  for (let i = 0; i < 400; i++) { const date = iso(new Date(Date.now() - i * 86400000)); names.forEach(([start, dur, title, cat], k) => R.put({ id: `b${i}-${k}`, type: 'block', date, start, dur, title, log: '', cat, done: (i + k) % 3 > 0, remindLead: null, updatedAt: stamp(n++) })); 
    R.put({ id: `sleep:${date}`, type: 'sleep', date, bed: 1380 + (i % 4) * 10, wake: 410 + (i % 5) * 7, updatedAt: stamp(n++) });
    R.put({ id: `journal:${date}`, type: 'journal', date, intention: `Day ${i} ✨ नमस्ते`, text: i % 9 ? '' : 'an old page', win: '', lesson: '', ifThen: '', tags: [], photos: [], updatedAt: stamp(n++) }); }
  const c = document.createElement('canvas'); c.width = 1280; c.height = 960; const g = c.getContext('2d');
  for (let i = 0; i < 12; i++) { const im = g.createImageData(1280, 960); for (let j = 0; j < im.data.length; j += 4) { im.data[j] = (j >> 3) * (i + 1); im.data[j + 1] = j >> 9; im.data[j + 2] = Math.random() * 60; im.data[j + 3] = 255; } g.putImageData(im, 0, 0);
    window.__p ||= []; window.__p.push(await0(c)); }
  function await0(cv) { const b = atob(cv.toDataURL('image/jpeg', 0.8).split(',')[1]); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; }
  window.__p.forEach((buf, i) => { tx.objectStore('photos').put({ id: `p${i}`, createdAt: Date.now() - i * 5 * 86400000, mime: 'image/jpeg', buf, thumb: buf.slice(0, 2000) });
    R.put({ id: `m${i}`, type: 'meal', date: iso(new Date(Date.now() - i * 5 * 86400000)), time: 780, name: 'Dal rice', tag: 'Lunch', photos: [`p${i}`], updatedAt: stamp(n++) }); });
  tx.objectStore('kv').put({ key: 'settings', value: { name: 'Test', remindLead: 15 } });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); db.close();
  return { records: n, photoBytes: window.__p.reduce((a, b) => a + b.byteLength, 0) };
});
const settingsText = async (page) => { await page.locator('#main').getByRole('button', { name: 'Settings' }).click(); await sleep(1200); return page.getByTestId('backup').innerText(); };
const waitBackup = async (page) => { for (let i = 0; i < 60; i++) { const t = await page.getByTestId('backup').innerText(); if (/Last backup today/.test(t)) return t; await sleep(1000); } throw new Error('no backup: ' + (await page.getByRole('dialog').innerText()).slice(0, 600)); };

// 1. The version on the phone today, with data.
log(adb('install', '/tmp/old.apk').trim());
let page; for (let i = 0; ; i++) try { page = await open(); log('seeded 2.2.0:', await within(seed(page), 60000, 'seeding')); break; } catch (e) { if (i === 3) throw e; log('again:', e.message.split('\n')[0]); sh(`pm clear ${PKG}`); await sleep(5000); }
await page.reload(); await page.waitForSelector('h1'); const before = await dump(page); await sleep(1500); shot('01-today-2.2.0');
// 2. Update in place.
log(adb('install', '-r', '/tmp/new.apk').trim());
page = await open(); assert.deepEqual(await dump(page), before); log('update in place kept', before.recs.length, 'records and', before.photos.length, 'photos');
await sleep(1500); shot('02-today-2.3.0');
await settingsText(page); const t0 = Date.now(); const said = await waitBackup(page); log('app says:', said.replace(/\n/g, ' | '), `(${Date.now() - t0} ms after opening Settings)`);
await sleep(500); shot('03-settings-backup');
log('files:\n' + sh('ls -la /sdcard/Documents/LogPlan')); assert.match(sh('ls /sdcard/Documents/LogPlan'), /logplan-\d{4}-\d\d-\d\d-\w+\.json/); assert.doesNotMatch(sh('ls /sdcard/Documents/LogPlan'), /\.part/);
// 3. A second run over the same file (rename on top of an existing one), then a change saved when the app goes to the background.
await page.getByRole('button', { name: 'Back up now' }).click(); await sleep(3000); await waitBackup(page); assert.equal(await page.getByRole('dialog').getByRole('alert').count(), 0);
await page.keyboard.press('Escape'); await sleep(600);
await page.getByRole('textbox', { name: 'Journal' }).fill('Written just before leaving the app'); await sleep(1200);
sh('input keyevent KEYCODE_HOME'); const homeAt = Date.now(); let saved = false;
while (!saved && Date.now() - homeAt < 40000) { await sleep(1000); const name = sh('ls /sdcard/Documents/LogPlan').split(/\s+/).find((f) => /^logplan-\d.*json$/.test(f)); if (!name) continue; try { adb('pull', `/sdcard/Documents/LogPlan/${name}`, '/tmp/bg.json'); saved = readFileSync('/tmp/bg.json', 'utf8').includes('Written just before leaving the app'); } catch { /* being replaced */ } }
assert.ok(saved, 'the last change was not backed up within 40 s of pressing Home'); log(`the last change was in the backup file ${Math.round((Date.now() - homeAt) / 1000)} s after pressing Home`);
page = await open(); const full = await dump(page);
// 4. Update row: a newer build is announced and Download leaves the app.
await soft('update row and download', async () => {
await page.evaluate(async () => { const db = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); }); const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ key: 'update', value: { version: '9.9.9', build: 999999999 } }); tx.objectStore('kv').put({ key: 'updateCheckedAt', value: Date.now() }); await new Promise((r) => { tx.oncomplete = r; }); db.close(); });
await page.reload(); await page.waitForSelector('h1'); await sleep(1500); await settingsText(page);
const dl = page.getByRole('dialog').getByRole('link', { name: 'Download' }); await dl.scrollIntoViewIfNeeded(); await sleep(400); shot('04-settings-update'); await Promise.race([dl.click().catch(() => {}), sleep(6000)]); await sleep(3000); shot('05-after-download-tap');
log('after Download, in front:', sh("dumpsys activity activities | grep -E 'topResumedActivity|ResumedActivity' | head -2").trim());
});
page = await open(); if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape');
await page.evaluate(async () => { const db = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); }); const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete('update'); tx.objectStore('kv').delete('updateCheckedAt'); await new Promise((r) => { tx.oncomplete = r; }); db.close(); });
// 5. Android's own backup, with the test transport.
sh('bmgr enable true'); log(sh('bmgr transport com.android.localtransport/.LocalTransport').trim()); sh("settings put secure backup_local_transport_parameters 'is_encrypted=true'");
sh('input keyevent KEYCODE_HOME'); await sleep(2000); log(sh(`bmgr backupnow ${PKG}`).trim()); log('note left by Android backup:', sh(`run-as ${PKG} cat files/android-backup.txt`).trim());
await soft('note on Android backup', async () => {
page = await open(); await settingsText(page); await sleep(800); await page.getByText(/asked for them/).scrollIntoViewIfNeeded(); log(await page.getByText(/asked for them/).innerText()); shot('06-settings-android-backup');
});
// 6. Lose the app.
log('uninstall:', adb('uninstall', PKG).trim()); const left = sh('ls /sdcard/Documents/LogPlan'); log('still on the phone:', left.trim().replace(/\s+/g, ' ')); assert.match(left, /logplan-/);
for (const f of left.trim().split(/\s+/)) adb('pull', `/sdcard/Documents/LogPlan/${f}`, `/tmp/${f}`);
log(adb('install', '/tmp/new.apk').trim()); await sleep(3000); log('came back with the reinstall:', sh(`run-as ${PKG} ls -la files/backup`).trim());
page = await open(); await sleep(1500); shot('07-after-reinstall');
await soft('Android restore after a reinstall', async () => {
const offer = page.locator('.notice', { hasText: 'Your backup is here' }); const t7 = Date.now(); await offer.waitFor({ timeout: 30000 }); log(`restore offered ${Date.now() - t7} ms after looking`); shot('07b-offer');
await offer.getByRole('button', { name: 'Restore' }).click(); await page.locator('.toast-zone', { hasText: '12 photos are in Documents/LogPlan' }).waitFor({ timeout: 30000 }); shot('08-restored');
const back = await dump(page); assert.deepEqual(back.recs, full.recs); log('Android restore: all', back.recs.length, 'records identical; photos:', back.photos.length);
});
// 7. The files bring the photos too, and a new install can write next to the old one's files.
await settingsText(page); const files = left.trim().split(/\s+/).map((f) => `/tmp/${f}`);
await page.locator('input[type=file][multiple]').setInputFiles(files.map((f) => ({ name: f.split('/').pop(), mimeType: 'application/json', buffer: readFileSync(f) })));
await page.getByRole('alertdialog').getByRole('button', { name: 'Import' }).click(); await sleep(4000); shot('09-files-restored');
assert.deepEqual(await dump(page), full); log('files restore: records and', full.photos.length, 'photos identical');
await page.getByRole('button', { name: 'Back up now' }).click(); await sleep(5000); await waitBackup(page); assert.equal(await page.getByRole('dialog').getByRole('alert').count(), 0, await page.getByRole('dialog').innerText()); log('second install backs up beside the first:\n' + sh('ls -la /sdcard/Documents/LogPlan')); shot('10-second-install');
// 8. The picker opens on the real phone screen.
await page.keyboard.press('Escape'); await sleep(500); shot('11-today-end'); await soft('nothing left to offer', async () => { assert.equal(await page.locator('.notice').count(), 0); });
log(failed.length ? `FAILED CHECKS: ${failed.join(', ')}` : 'ALL ANDROID CHECKS PASSED'); await device.close(); process.exit(failed.length ? 1 : 0);
