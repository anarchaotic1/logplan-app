import { expect, test, type Page } from '@playwright/test';
import { isPhone, main, reduced, shot } from './helpers';
import { awayAndBack, onAndroid } from './phone';
import { axe, targetsAndText } from './rules';
import { NOW } from './seed';

/** The sounds of reminders: choosing, hearing, one for each kind, and a part of a song. The phone's side is played by e2e/phone.ts. */
const S = '001794645000000:00000:seed', DAY = '2026-11-15';
const RECS = [{ id: 'b0', type: 'block', updatedAt: S, date: '2026-11-14', start: 540, dur: 60, title: 'Mail', log: '', cat: '', done: true, remindLead: null }, { id: 'b1', type: 'block', updatedAt: S, date: DAY, start: 540, dur: 60, title: 'Deep work', log: '', cat: '', done: false, remindLead: 10 }, { id: 't1', type: 'todo', updatedAt: S, date: DAY, text: 'Call the bank', done: false, remindAt: 600, order: 0 }, { id: 'h1', type: 'habit', updatedAt: S, name: 'Read', cue: '', target: { kind: 'daily' }, restDays: [], createdOn: '2026-11-01', order: 0, remindTime: 1200 }];
async function begin(page: Page, settings: object = {}, phone: object = {}) {
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(NOW); await onAndroid(page, { notif: 'granted', ...phone }); await page.goto('/');
  await expect(page.getByRole('region', { name: 'Welcome' })).toBeVisible();
  await page.evaluate(async ({ recs, settings }) => {
    const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); });
    await new Promise<void>((res) => { const tx = db.transaction(['rec', 'kv'], 'readwrite'); for (const r of recs) tx.objectStore('rec').put(r); tx.objectStore('kv').put({ key: 'settings', value: { name: '', haptics: false, ...settings } }); tx.oncomplete = () => { db.close(); res(); }; });
  }, { recs: RECS, settings });
  await page.reload(); await expect(main(page).getByRole('region', { name: 'Your day by the hour', exact: true })).toBeVisible();
  return errors;
}
const dialog = (page: Page) => page.getByRole('dialog');
const openSounds = async (page: Page) => { await page.locator('.icon-btn[aria-label=Settings]').click(); await dialog(page).getByRole('button', { name: /^Reminder sound/ }).click(); await expect(dialog(page).getByRole('heading', { name: 'Reminder sound' })).toBeVisible(); };
const row = (page: Page, name: string) => dialog(page).getByRole('button', { name: new RegExp(`^${name}`) });
const rings = (page: Page) => page.evaluate(() => Object.fromEntries([['block', /Deep work/], ['todo', /^To-do$/], ['habit', /^Read$/]].map(([k, re]) => [k, [...new Set(window.phone.pending.filter((p) => (re as RegExp).test(p.title)).map((p) => p.channelId ?? 'default'))].join()])));
/** Eight seconds of tone at two loudnesses, as a file. */
const song = () => { const rate = 16000, n = rate * 24, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 12000 * (0.3 + 0.7 * Math.abs(Math.sin(i / rate)))), 44 + i * 2); return { name: 'My song.wav', mimeType: 'audio/wav', buffer: b }; };

test('nothing changes for someone who never opens it', async ({ page }) => {
  await begin(page); await expect.poll(() => rings(page)).toEqual({ block: 'default', todo: 'default', habit: 'default' });
  expect(await page.evaluate(() => [Object.keys(window.phone.channels), window.phone.pending.some((p) => 'sound' in p), window.phone.opened])).toEqual([[], false, []]);
  expect(await page.evaluate(() => { const g = window.phone.pending.map((p) => p.group); return [g.length > 3, g.every(Boolean), new Set(g).size === g.length]; })).toEqual([true, true, true]); // and Android's settings do not open by themselves
});
test('a tap chooses a sound and plays it, and every reminder moves to it', async ({ page }) => {
  const errors = await begin(page); await openSounds(page);
  await expect(row(page, "Your phone's own sound")).toHaveAttribute('aria-pressed', 'true'); await expect(dialog(page).getByRole('region', { name: 'Space' })).toHaveCount(0);
  await row(page, 'First light').click(); await expect(row(page, 'First light')).toHaveAttribute('aria-pressed', 'true');
  if (isPhone()) await shot(page, 'sounds-dark');
  await expect.poll(() => rings(page)).toEqual({ block: 'sound-first_light', todo: 'sound-first_light', habit: 'sound-first_light' });
  await row(page, 'Noon').click(); await expect.poll(() => rings(page)).toEqual({ block: 'sound-noon', todo: 'sound-noon', habit: 'sound-noon' });
  expect(await page.evaluate(() => [Object.keys(window.phone.channels), window.phone.heard])).toEqual([['sound-noon'], ['lp_first_light', 'lp_noon']]);
  await row(page, 'No sound').click(); await expect.poll(() => rings(page)).toEqual({ block: 'sound-none', todo: 'sound-none', habit: 'sound-none' });
  await row(page, "Your phone's own sound").click(); await expect.poll(() => rings(page)).toEqual({ block: 'default', todo: 'default', habit: 'default' });
  await expect.poll(() => page.evaluate(() => Object.keys(window.phone.channels))).toEqual([]);
  expect(errors).toEqual([]);
});
test('quick changes end on the last one, and it holds after a restart', async ({ page }) => {
  await begin(page, { spaceFound: true }); await openSounds(page);
  for (const n of ['Dusk', 'Orbit', 'Dewdrop', 'Star dart', 'Totality', 'Liftoff']) await row(page, n).click();
  await expect.poll(() => rings(page)).toEqual({ block: 'sound-liftoff', todo: 'sound-liftoff', habit: 'sound-liftoff' });
  await page.reload(); await openSounds(page); await expect(row(page, 'Liftoff')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => Object.keys(window.phone.channels))).toEqual(['sound-liftoff']);
});
test('each kind can have its own', async ({ page }) => {
  await begin(page, { sound: { all: 'noon', each: false } }); await openSounds(page);
  await dialog(page).getByRole('switch', { name: 'A sound for each kind' }).check(); for (const k of ['Blocks', 'To-dos', 'Habits', 'End of a timer']) await expect(row(page, k)).toContainText('Noon');
  await row(page, 'Habits').click(); await expect(dialog(page).getByRole('heading', { name: 'Habits' })).toBeVisible(); await row(page, 'Dewdrop').click(); await page.getByRole('button', { name: 'Back to Reminder sound' }).click();
  await expect(row(page, 'Habits')).toContainText('Dewdrop'); await expect.poll(() => rings(page)).toEqual({ block: 'sound-noon', todo: 'sound-noon', habit: 'sound-dewdrop' });
  if (isPhone()) await shot(page, 'sounds-each');
  await dialog(page).getByRole('switch', { name: 'A sound for each kind' }).uncheck(); await expect.poll(() => rings(page)).toEqual({ block: 'sound-noon', todo: 'sound-noon', habit: 'sound-noon' });
});
test('a part of a song becomes the sound', async ({ page }) => {
  const errors = await begin(page, { look: 'light' }); await openSounds(page); await row(page, 'Use a part of a song').click();
  const file = dialog(page).locator('input[type=file]');
  await file.setInputFiles({ name: 'notes.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('this is no music') }); await expect(dialog(page).getByText('could not be read as sound')).toBeVisible();
  await file.setInputFiles(song()); await expect(dialog(page).getByText('My song')).toBeVisible();
  const at = dialog(page).getByRole('slider', { name: /Starts at/ }); await at.fill('9.5'); await expect(dialog(page).getByText('0:09.5')).toBeVisible();
  await expect.poll(() => dialog(page).locator('.snd-cut .run').evaluate((e) => Math.round(e.scrollLeft))).toBe(228);
  await page.waitForTimeout(200); await dialog(page).locator('.snd-cut .run').evaluate((e) => { e.scrollLeft = 24 * 12; }); await expect(at).toHaveValue('12');
  await dialog(page).getByRole('button', { name: 'Play this part' }).click(); if (isPhone()) { await page.waitForTimeout(600); await shot(page, 'sounds-cut'); }
  await dialog(page).getByRole('button', { name: '3 sec' }).click(); await dialog(page).getByRole('button', { name: 'Use this part' }).click();
  await expect(row(page, 'My song')).toHaveAttribute('aria-pressed', 'true'); await expect(row(page, 'My song').locator('.run')).toHaveCount(1); await expect.poll(() => rings(page)).toEqual({ block: 'sound-own-1', todo: 'sound-own-1', habit: 'sound-own-1' });
  expect(await page.evaluate(() => Object.values(window.phone.kept))).toEqual([{ name: 'My song', bytes: 44 + 3 * 32000 * 2 }]);
  await expect.poll(() => page.evaluate(() => window.phone.heard.at(-1))).toBe('content://media/external_primary/audio/media/1');
  // The file is taken away outside the app: the phone's own sound, and a word about it.
  await page.evaluate(() => { window.phone.kept = {}; }); await page.reload(); await expect.poll(() => rings(page)).toEqual({ block: 'default', todo: 'default', habit: 'default' });
  await openSounds(page); await expect(dialog(page).getByText('is not on this phone')).toBeVisible(); await expect(row(page, "Your phone's own sound")).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});
test('a try is a real notification, and what the phone says is passed on', async ({ page }) => {
  await begin(page, { sound: { all: 'dusk', each: false } }, { quiet: 'silent', changed: 'other' }); await openSounds(page);
  await expect(dialog(page).getByText('Your phone is on silent')).toBeVisible(); await expect(dialog(page).getByText('another sound')).toBeVisible();
  for (let i = 0; i < 3; i++) { await dialog(page).getByRole('button', { name: 'Try it as a reminder' }).click(); await page.waitForTimeout(150); }
  expect(await page.evaluate(() => window.phone.shown.map((n) => n.channelId))).toEqual(['sound-dusk']);
  await dialog(page).getByRole('button', { name: 'Open phone settings' }).click(); await expect.poll(() => page.evaluate(() => window.phone.opened)).toEqual(['sound-dusk']); // and nothing else was opened
  await page.evaluate(() => { window.phone.quiet = ''; window.phone.changed = ''; }); await awayAndBack(page); await expect(dialog(page).getByText('Your phone is on silent')).toHaveCount(0);
});
test('reads well in every look, with large text too', async ({ page }) => {
  test.skip(reduced(), 'same markup as the phone project');
  const found: string[] = [];
  for (const [name, s] of [['light', { look: 'light' }], ['dark', { look: 'dark', largeText: true }], ['space', { space: true, spaceFound: true }]] as const) {
    await begin2(page, { ...s, sound: { all: 'orbit', each: false } }); await openSounds(page); await page.waitForTimeout(700);
    found.push(...(await axe(page, `sounds ${name}`)), ...(await targetsAndText(page, `sounds ${name}`)));
    await dialog(page).locator('.snd-list').evaluate((e) => e.scrollTo(0, 0)); await row(page, 'First light').click(); await page.waitForTimeout(650); if (isPhone()) await shot(page, `sounds-${name}`);
    await row(page, 'Use a part of a song').click(); await dialog(page).locator('input[type=file]').setInputFiles(song()); await expect(dialog(page).getByText('My song')).toBeVisible(); await page.waitForTimeout(500);
    found.push(...(await axe(page, `cut ${name}`)), ...(await targetsAndText(page, `cut ${name}`))); if (isPhone()) await shot(page, `sounds-cut-${name}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  expect(found).toEqual([]);
});
/** A second start on the same page: the welcome card is only there the first time. */
let ready = false;
async function begin2(page: Page, settings: object) {
  if (!ready) { ready = true; await begin(page, settings); return; }
  await page.evaluate(async (settings) => { const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); }); await new Promise<void>((res) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ key: 'settings', value: { name: '', haptics: false, ...settings } }); tx.oncomplete = () => { db.close(); res(); }; }); }, settings);
  await page.reload(); await expect(main(page).getByRole('region', { name: 'Your day by the hour', exact: true })).toBeVisible();
}
test.beforeEach(() => { ready = false; });
