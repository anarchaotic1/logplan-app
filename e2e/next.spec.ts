import { expect, test, type Locator, type Page } from '@playwright/test';
import { allHours, isPhone, main, shot, tab } from './helpers';
import { awayAndBack, onAndroid } from './phone';
import { FakeDrive } from './drive';
import { axe, targetsAndText } from './rules';
import { NOW } from './seed';

/** What 2.7 and 2.8 add: the phone's calendars among the blocks and its birthdays, the first card, and the app's side of the home screen widgets. */
const DAY = '2026-11-14', T = (hm: string, day = DAY) => +new Date(`${day}T${hm}:00+05:30`);
const CALS = [{ id: '1', name: 'Work', account: 'me@work', color: '#C2413B', shown: true }, { id: '2', name: 'Family', account: 'me@home', color: '#1E8E5A', shown: true }, { id: '3', name: 'Football', account: 'me@home', color: '#888888', shown: false }];
const ev = (id: string, title: string, from: string, to: string, o: object = {}) => ({ id, title, place: '', cal: '1', repeats: false, begin: T(from), end: T(to), allDay: false, startDay: 0, endDay: 0, free: false, ...o });
const EVENTS = [ev('10', 'Design review', '15:00', '16:00', { place: 'Room 2' }), ev('11', 'Stand-up', '09:30', '09:45', { repeats: true }), ev('12', 'Call Mom', '19:00', '19:30', { cal: '2' }), ev('13', 'Derby', '20:00', '22:00', { cal: '3' })];
const BLOCKS = [{ id: 'b1', start: 540, dur: 60, title: 'Deep work', done: true }, { id: 'b2', start: 930, dur: 60, title: 'Study', done: false }, { id: 'b3', start: 1080, dur: 45, title: 'Gym', done: false }];
const HABITS = [{ id: 'h1', name: 'Read', target: { kind: 'daily' } }, { id: 'h2', name: 'Water', target: { kind: 'count', count: 8 } }];
const errorsOf = (page: Page) => { const e: string[] = []; page.on('pageerror', (x) => e.push(x.message)); return e; };

const put = (page: Page, recs: object[], settings?: object) => page.evaluate(async ({ recs, settings }) => {
  const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); });
  await new Promise<void>((res) => { const tx = db.transaction(['rec', 'kv'], 'readwrite'); for (const r of recs) tx.objectStore('rec').put(r); if (settings) tx.objectStore('kv').put({ key: 'settings', value: settings }); tx.oncomplete = () => { db.close(); res(); }; });
}, { recs, settings });
const rec = (page: Page, id: string) => page.evaluate(async (id) => {
  const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); });
  const v: any = await new Promise((res) => { const r = db.transaction('rec').objectStore('rec').get(id); r.onsuccess = () => res(r.result); }); db.close(); return v;
}, id);
const S = '001794645000000:00000:seed';
const records = () => [...BLOCKS.map((b) => ({ type: 'block', updatedAt: S, date: DAY, log: '', cat: '', remindLead: null, ...b })), ...HABITS.map((h, order) => ({ type: 'habit', updatedAt: S, cue: '', restDays: [], createdOn: '2026-11-01', order, ...h }))];
/** The app on a phone with some blocks and habits. */
async function begin(page: Page, phone: object = {}, settings: object = {}) {
  await page.clock.setFixedTime(NOW);
  await onAndroid(page, { calendars: CALS, events: EVENTS, ...phone });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Welcome' })).toBeVisible();
  await put(page, records(), { name: '', haptics: false, ...settings });
  await page.reload();
  await expect(main(page).getByRole('region', { name: 'Your day by the hour', exact: true })).toBeVisible();
}
const copy = async (page: Page) => JSON.parse(await page.evaluate(() => window.phone.copy || '{}'));
const today = async (page: Page) => (await copy(page)).days?.find((d: { d: string }) => d.d === DAY);
const blocksCard = (page: Page) => main(page).getByRole('region', { name: 'Your day by the hour', exact: true });
const gear = (page: Page) => page.locator('.icon-btn[aria-label=Settings]');
const allow = async (page: Page) => {
  await gear(page).click();
  await page.getByRole('button', { name: /^Calendars/ }).click();
  await page.getByRole('button', { name: 'Choose calendars' }).click();
};
const close = async (page: Page) => { for (let i = 0; i < 3 && (await page.getByRole('dialog').count()); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); } await expect(page.getByRole('dialog')).toHaveCount(0); };

test('the phone\'s calendars stand among the blocks, and only what is switched on', async ({ page }) => {
  const errors = errorsOf(page);
  await begin(page);
  await expect(blocksCard(page)).not.toContainText('Design review');
  await allow(page);
  const sheet = page.getByRole('dialog', { name: /Calendars/ });
  await expect(sheet.getByRole('switch', { name: /Work/ })).toBeChecked();
  await expect(sheet.getByRole('switch', { name: /Football/ })).not.toBeChecked(); // switched off in the phone's own calendar app
  await page.waitForTimeout(500); await shot(page, 'next-calendars');
  await close(page);
  const card = blocksCard(page);
  await allHours(page);
  await expect(card).not.toContainText('Derby');
  const order = await card.locator('[data-k]').evaluateAll((l) => l.map((x) => x.getAttribute('data-k')));
  expect(order).toEqual(['b1', 'ev:11@' + T('09:30'), 'ev:10', 'b2', 'b3', 'ev:12', 'b2:clash']);
  await shot(page, 'next-today-events');
  // The next start shows them in the first frame, before the phone has answered again.
  await page.reload();
  await expect(card).toContainText('Design review');
  // Switching a calendar off takes its events away.
  await gear(page).click(); await page.getByRole('button', { name: /^Calendars/ }).click();
  await sheet.getByRole('switch', { name: /Family/ }).click(); await close(page);
  await expect(card).not.toContainText('Call Mom');
  expect(errors).toEqual([]);
});

test('a block that runs into an event says so and moves out of its way; Undo puts it back', async ({ page }) => {
  await begin(page, { access: 'granted' });
  await allow(page); await close(page);
  const card = blocksCard(page);
  await expect(card).toContainText('Study overlaps Design review');
  await card.getByRole('button', { name: /Move to 16:00/ }).click();
  await expect(card).not.toContainText('overlaps');
  expect((await rec(page, 'b2')).start).toBe(960);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(card).toContainText('Study overlaps Design review');
});

test('an event can be hidden, brought back, and made into a block', async ({ page }) => {
  await begin(page, { access: 'granted' });
  await allow(page); await close(page);
  await allHours(page);
  const card = blocksCard(page), sheet = page.getByRole('dialog');
  await card.getByRole('button', { name: /Call Mom/ }).click();
  await expect(sheet).toContainText('19:00 to 19:30'); await page.waitForTimeout(400); await shot(page, 'next-event');
  await sheet.getByRole('button', { name: 'Hide it from Log/Plan' }).click();
  await expect(card).not.toContainText('Call Mom');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(card).toContainText('Call Mom');
  await card.getByRole('button', { name: /Stand-up/ }).click();
  await sheet.getByRole('button', { name: 'Hide every one' }).click();
  await expect(card).not.toContainText('Stand-up');
  await card.getByRole('button', { name: /Design review/ }).first().click();
  await sheet.getByRole('button', { name: /Make it a block/ }).click();
  await expect(card.getByRole('checkbox', { name: 'Complete: Design review' })).toBeVisible();
  await expect(card.locator('[data-k="ev:10"]')).toHaveCount(0);
  await card.getByRole('button', { name: /Call Mom/ }).click();
  await sheet.getByRole('button', { name: 'Open in your calendar app' }).click();
  await expect.poll(() => page.evaluate(() => window.phone.opened)).toEqual(['12']);
  await gear(page).click(); await page.getByRole('button', { name: /^Calendars/ }).click();
  await sheet.getByRole('button', { name: 'Show them again' }).click(); await close(page);
  await expect(card).toContainText('Stand-up');
});

test('events are in the hour view and in Calendar, follow the phone, and leave when Android takes the permission back', async ({ page }) => {
  await begin(page, { access: 'granted' });
  await allow(page); await close(page);
  const card = blocksCard(page);
  await expect(card).toContainText('Design review');
  await page.evaluate((T) => { const e = window.phone.events[0] as { begin: number; end: number }; e.begin = T + 3600000; e.end = T + 7200000; window.say('PhoneCalendar', 'changed'); }, T('16:00'));
  await expect(card).toContainText('was 15:00');
  await card.getByRole('button', { name: 'Hour view' }).click();
  await expect(page.locator('.tl-ev')).toHaveCount(3); await page.waitForTimeout(500); await shot(page, 'next-hours');
  await page.getByRole('button', { name: /Back/ }).first().click();
  await tab(page, 'Calendar');
  await expect(main(page)).toContainText('Call Mom');
  await tab(page, 'Today');
  await page.evaluate(() => { window.phone.access = 'denied'; });
  await awayAndBack(page);
  await expect(card).not.toContainText('Call Mom');
  await gear(page).click();
  await expect(page.getByRole('button', { name: /^Calendars/ })).toContainText('Android has closed them');
});

const jd = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86400000) + 2440588;
const bd = (id: string, title: string, day: string, o: object = {}) => ({ id, title, place: '', cal: '2', repeats: true, yearly: true, begin: Date.parse(`${day}T00:00:00Z`), end: Date.parse(`${day}T00:00:00Z`) + 86400000, allDay: true, startDay: jd(day), endDay: jd(day), free: true, ...o });
const BIRTHDAYS = [bd('40', "Mom's Birthday 🎂", DAY), bd('41', 'Asha birthday', '2026-11-21'), bd('42', 'Ravi’s Birthday', '2026-11-21'), bd('43', 'Order birthday cake', '2026-11-20'), bd('44', 'Leela’s birthday', '2026-12-24')];
const COUNTDOWNS = [{ id: 'c1', type: 'countdown', updatedAt: S, label: 'Exam', target: '2026-11-21' }];
const cell = (page: Page, day: string) => main(page).getByRole('button', { name: new RegExp(`^${day}[,.]`) });

test('birthdays from the phone\'s calendars have a candle, beside the diamond of a countdown and without the other all-day events', async ({ page }) => {
  await begin(page, { access: 'granted', events: [...EVENTS, ...BIRTHDAYS, bd('45', 'Trip', '2026-11-17', { yearly: false })] });
  await put(page, COUNTDOWNS); await page.reload();
  await tab(page, 'Calendar'); await expect(main(page).locator('.candle')).toHaveCount(0); // nothing before the calendars are on, and no word of it in the legend
  await tab(page, 'Today'); await allow(page);
  await page.getByRole('switch', { name: /^All-day events/ }).click(); await close(page);
  const bdays = main(page).getByRole('list', { name: 'All day' }), counts = main(page).getByRole('list', { name: 'Countdowns' });
  await expect(bdays).toContainText("Birthday: Mom's Birthday");
  // Countdowns and birthdays are one section of the day, so they move together.
  await main(page).getByRole('button', { name: 'Arrange sections' }).click();
  await page.getByRole('button', { name: 'Move Countdowns and birthdays up' }).click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Move Countdowns and birthdays up' }).click(); await page.waitForTimeout(400);
  await expect(page.getByRole('dialog', { name: 'Arrange sections' }).getByRole('listitem').first()).toContainText('Countdowns and birthdays');
  await close(page);
  const y = async (l: Locator) => (await l.boundingBox())!.y;
  expect(await y(counts)).toBeLessThan(await y(bdays)); expect(await y(bdays)).toBeLessThan(await y(blocksCard(page)));
  await shot(page, 'next-birthdays-first');
  await tab(page, 'Calendar');
  const candles = main(page).locator('.cal-cell .candle'), both = cell(page, 'Saturday 21 November');
  await expect(candles).toHaveCount(2); // Mom, and the 21st with two; the cake and the trip have none
  await expect(both).toHaveAccessibleName(/birthday: Asha birthday, Ravi’s Birthday, countdown: Exam\.$/);
  await expect(main(page).locator('.legend')).toContainText('birthday');
  // Both marks lie inside the day and clear of each other and of the date.
  const box = async (s: string) => (await both.locator(s).boundingBox())!, [c, d, n] = [await box('.candle'), await box('.cal-cd'), (await both.boundingBox())!];
  expect(c.x).toBeGreaterThanOrEqual(n.x); expect(c.y).toBeGreaterThanOrEqual(n.y); expect(c.x + c.width).toBeLessThan(d.x); expect(c.x + c.width).toBeLessThan(n.x + n.width / 2 - 10);
  await both.click();
  const card = main(page).getByRole('region', { name: /^Saturday 21 November/ });
  await expect(card).toContainText('Birthday: Asha birthday'); await expect(card).toContainText('Birthday: Ravi’s Birthday'); await expect(card.locator('.candle')).toHaveCount(2);
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(cell(page, 'Thursday 24 December')).toHaveAccessibleName(/birthday: Leela’s birthday/);
  await page.getByRole('button', { name: 'Previous month' }).click(); await expect(candles).toHaveCount(2);

  // One that is not a birthday loses its candle by hand, and Undo gives it back. Hiding takes it away as well.
  await tab(page, 'Today');
  const mom = main(page).getByRole('button', { name: /Mom's Birthday/ });
  await mom.click(); await page.getByRole('button', { name: 'Not a birthday' }).click();
  await expect(mom).toHaveCount(0); // with all-day events off
  await page.getByRole('button', { name: 'Undo' }).click(); await expect(mom).toHaveCount(1);
  await mom.click(); await page.getByRole('button', { name: 'Hide every one' }).click(); await expect(mom).toHaveCount(0);
  await tab(page, 'Calendar'); await expect(candles).toHaveCount(1);
  // The switch for birthdays.
  await tab(page, 'Today'); await gear(page).click(); await page.getByRole('button', { name: /^Calendars/ }).click();
  await page.getByRole('switch', { name: /^Birthdays/ }).click(); await close(page);
  await tab(page, 'Calendar'); await expect(main(page).locator('.candle')).toHaveCount(0); await expect(main(page).locator('.cal-cd')).toHaveCount(1);
});

test('a countdown can be set from a day in Calendar', async ({ page }) => {
  await begin(page);
  await tab(page, 'Calendar');
  const add = page.getByRole('button', { name: 'Count down to this day' });
  await expect(add).toHaveCount(0); // not for today, and not for a day that has passed
  await cell(page, 'Tuesday 10 November').click(); await expect(add).toHaveCount(0);
  await cell(page, 'Friday 27 November').click(); await add.click();
  const sheet = page.getByRole('dialog', { name: 'Countdown' });
  await expect(sheet.getByLabel('Date')).toHaveValue('2026-11-27');
  await sheet.getByLabel('Label').fill('Trip'); await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(cell(page, 'Friday 27 November')).toHaveAccessibleName(/countdown: Trip/); await expect(add).toHaveCount(0);
});

/** Every light that a tick starts, half a second in: where it is, measured from the middle of the circle it belongs to, and whether it is filled. */
async function lights(page: Page, tap: string, around: string) {
  return page.evaluate(async ({ tap, around }) => {
    const seen: { off: number; size: number; filled: boolean }[] = [], mid = (e: Element) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width]; };
    document.querySelector<HTMLElement>(tap)!.click();
    const until = performance.now() + 1500;
    while (performance.now() < until) {
      const to = [...document.querySelectorAll(around)].map(mid);
      for (const e of document.querySelectorAll('.fx-bloom i')) { const [x, y, size] = mid(e); seen.push({ off: Math.min(...to.map(([a, b]) => Math.hypot(a - x, b - y))), size, filled: getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)' }); }
      await new Promise(requestAnimationFrame);
    }
    return seen;
  }, { tap, around });
}
for (const look of ['dark', 'light', 'space']) test(`the light of a ticked habit widens round its own circle and nowhere else, ${look}`, async ({ page }) => {
  await begin(page, {}, { look: look === 'light' ? 'light' : 'dark', space: look === 'space', spaceFound: look === 'space' });
  await tab(page, 'Habits'); await page.waitForTimeout(700);
  const dot = (h: string, d: string) => `.dots [data-h=${h}][data-d="${d}"]`, orb = '.orb[data-h=h1]', count = '.orb[data-h=h2]';
  for (let i = 0; i < 7; i++) await page.locator(count).click(); // the eighth glass finishes it
  for (const [tap, around] of [[orb, `${orb},${dot('h1', DAY)}>i`], [count, `${count},${dot('h2', DAY)}>i`], [dot('h1', '2026-11-11'), `${dot('h1', '2026-11-11')}>i`]]) {
    const seen = await lights(page, tap, around);
    if (test.info().project.name === 'phone-reduced-motion') { expect(seen).toEqual([]); continue; }
    expect(seen.length, tap).toBeGreaterThan(3);
    expect(Math.max(...seen.map((x) => x.off)), tap).toBeLessThan(3);
    expect(seen.some((x) => x.filled), tap).toBe(false);
  }
});

test('a no to Android\'s question is an answer: nothing is asked again and the way back is shown', async ({ page }) => {
  await begin(page, { answer: 'denied' });
  await allow(page);
  await expect(page.getByRole('dialog')).toContainText('You can allow them in the app\'s settings');
  await page.getByRole('button', { name: "Open Android's settings" }).click();
  await expect.poll(() => page.evaluate(() => [window.phone.asked, window.phone.opened])).toEqual([1, ['settings']]);
  await close(page); await awayAndBack(page); await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.phone.asked)).toBe(1);
  await tab(page, 'Calendar');
  await expect(main(page).getByRole('button', { name: "Show your phone's calendars here" })).toBeVisible();
  await main(page).getByRole('button', { name: 'Not now' }).click();
  await expect(main(page).getByRole('button', { name: "Show your phone's calendars here" })).toHaveCount(0);
});

test('the event that is on takes the place of the Now card until it is over', async ({ page }) => {
  await begin(page, { access: 'granted', events: [ev('20', 'Workshop', '14:00', '15:00', { place: 'Room 2' })] });
  await allow(page); await close(page);
  await expect(main(page).getByRole('region', { name: 'Now, from your calendar: Workshop' })).toContainText('40m');
  await shot(page, 'next-event-now');
  await page.clock.setFixedTime(new Date(T('15:20'))); await page.reload();
  await expect(main(page).getByRole('region', { name: /from your calendar/ })).toHaveCount(0);
});

test('the first card fills an empty day, clear of each other, and never comes back', async ({ page }) => {
  const errors = errorsOf(page);
  await page.clock.setFixedTime(new Date(T('10:05')));
  await page.goto('/');
  const card = page.getByRole('region', { name: 'Welcome' });
  await expect(card.getByRole('heading')).toHaveText("What's on today?");
  await expect(card.getByRole('button', { name: 'Not now' })).toBeVisible();
  await page.waitForTimeout(600); await shot(page, 'next-welcome');
  for (const name of ['Work', 'Lunch', 'Exercise', 'Reading']) await card.getByRole('button', { name, exact: true }).click();
  await card.getByRole('button', { name: 'Reading', exact: true }).click(); // and off again
  await card.getByRole('button', { name: 'Other', exact: true }).click();
  await card.getByRole('textbox', { name: 'Something else' }).fill('Water plants'); await page.keyboard.press('Enter');
  await expect(blocksCard(page)).toContainText('0/4');
  await page.waitForTimeout(500); await shot(page, 'next-welcome-picked');
  const spans = await page.evaluate(async () => { const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); }); const l: any[] = await new Promise((res) => { const r = db.transaction('rec').objectStore('rec').getAll(); r.onsuccess = () => res(r.result); }); db.close(); return l.filter((b) => !b.deleted).map((b) => [b.start, b.start + b.dur]).sort((a, b) => a[0] - b[0]); });
  expect(spans).toHaveLength(4); expect(spans[0][0]).toBeGreaterThanOrEqual(605);
  for (let i = 1; i < 4; i++) expect(spans[i][0]).toBeGreaterThanOrEqual(spans[i - 1][1]);
  await card.getByRole('button', { name: "That's my day" }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Journal' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Journal' })).toBeVisible(); await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
});
test('late in the evening the first card plans tomorrow; Not now leads to today', async ({ page }) => {
  await page.clock.setFixedTime(new Date(T('21:30')));
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Welcome' }).getByRole('heading')).toHaveText("What's on tomorrow?");
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Today, ');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Journal' })).toBeVisible();
});

test('a tick on a widget is in the day before it is first drawn, once', async ({ page }) => {
  await begin(page);
  await expect.poll(async () => (await today(page))?.b.map((b: { i: string; d: number }) => b.i + b.d)).toEqual(['b11', 'b20', 'b30']);
  expect((await copy(page)).habits.map((h: { n: string }) => h.n)).toEqual(['Read', 'Water']);
  await page.evaluate((at) => { window.phone.ticks = [{ n: 'x1', at, kind: 'block', id: 'b2', date: '2026-11-14', was: 0, to: 1, title: 'Study', start: 930, dur: 60, cat: '' }, { n: 'x2', at, kind: 'habit', id: 'h1', date: '2026-11-14', was: 0, to: 1 }, { n: 'x3', at, kind: 'habit', id: 'h2', date: '2026-11-14', was: 0, to: 1 }, { n: 'x4', at, kind: 'habit', id: 'h2', date: '2026-11-14', was: 1, to: 2 }]; }, +NOW - 60000);
  await page.reload();
  const card = blocksCard(page);
  await expect(card).toBeVisible();
  expect(await card.getByRole('checkbox', { name: 'Completed: Study' }).count()).toBe(1); // already in the first frame
  await expect.poll(() => page.evaluate(() => window.phone.ticks.length)).toBe(0);
  expect((await today(page)).b.map((b: { d: number }) => b.d)).toEqual([1, 1, 0]);
  expect((await rec(page, 'hl:h2:2026-11-14')).value).toBe(2);
  expect((await rec(page, 'hl:h1:2026-11-14')).value).toBe(1);
  // A tick while the app is open, and the same one delivered again.
  const t = { n: 'x5', at: +NOW, kind: 'block', id: 'b3', date: DAY, was: 0, to: 1 };
  for (let i = 0; i < 2; i++) { await page.evaluate((t) => { window.phone.ticks = [t]; window.say('Widgets', 'tick'); }, t); await expect.poll(() => page.evaluate(() => window.phone.ticks.length)).toBe(0); }
  await allHours(page);
  await expect(card.getByRole('checkbox', { name: 'Completed: Gym' })).toBeVisible();
  // Taken back in the app: the widgets hear of it.
  await card.getByRole('checkbox', { name: 'Completed: Gym' }).click();
  await expect.poll(async () => (await today(page)).b[2].d).toBe(0);
});
test('with the app lock on, the widgets get nothing of the day unless it is allowed', async ({ page }) => {
  await begin(page, {}, { lock: true });
  await expect.poll(async () => (await copy(page)).locked).toBe(true);
  expect(await page.evaluate(() => window.phone.copy)).not.toMatch(/Study|Read/);
  await gear(page).click();
  await page.getByRole('switch', { name: /Show my day on widgets/ }).click();
  await expect.poll(async () => (await copy(page)).locked).toBe(false);
  expect(await page.evaluate(() => window.phone.copy)).toContain('Study');
});
for (const target of ['todo', 'block', 'meal']) test(`Quick add opens the ${target} form ready to type`, async ({ page }) => {
  await begin(page);
  await page.evaluate((t) => { window.phone.target = t; }, target); await page.reload();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('input:focus, textarea:focus')).toHaveCount(1);
  // The keyboard is asked for again until it is there, and not after that.
  await expect.poll(() => page.evaluate(() => window.phone.keyboard)).toBeGreaterThan(1);
  await page.evaluate(() => window.say('Keyboard', 'keyboardWillShow')); const asked = await page.evaluate(() => window.phone.keyboard);
  await page.waitForTimeout(1500); expect(await page.evaluate(() => window.phone.keyboard)).toBe(asked); await shot(page, `next-quick-${target}`);
});
test('with the app lock on, a tapped widget opens its form only after the unlock', async ({ page }) => {
  await begin(page, {}, { lock: true });
  await page.evaluate(() => { window.phone.target = 'todo'; window.phone.safe.__closed = '1'; }); await page.reload();
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible(); await page.waitForTimeout(600); // the phone's own question was answered with no
  await expect(page.getByRole('dialog', { name: 'Quick capture' })).toHaveCount(0);
  await page.evaluate(() => { delete window.phone.safe.__closed; });
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('dialog', { name: 'Quick capture' })).toBeVisible();
});
test('the Habits widget opens Habits, and the sheet puts a widget on the home screen', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => { window.phone.target = 'habits'; window.say('Widgets', 'open'); });
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Habits');
  await tab(page, 'Today');
  await gear(page).click();
  await page.getByRole('button', { name: /^Home screen widgets/ }).click();
  await page.getByRole('radio', { name: 'Day dial' }).or(page.getByRole('button', { name: 'Day dial', exact: true })).first().click();
  await page.getByRole('button', { name: 'Add to home screen' }).click();
  await expect.poll(() => page.evaluate(() => window.phone.pinned)).toEqual(['dial']);
  await page.waitForTimeout(400); await shot(page, 'next-widgets');
});
test('in a browser there is no calendar permission, no widget and nothing to ask', async ({ page }) => {
  test.skip(isPhone() && test.info().project.name !== 'phone', 'checked twice');
  await page.clock.setFixedTime(NOW); await page.goto('/');
  await page.getByRole('button', { name: 'Not now' }).click();
  await gear(page).click();
  await expect(page.getByRole('button', { name: /^Home screen widgets/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Calendars/ }).click();
  await expect(page.getByRole('dialog')).toContainText('In the Android app');
});

test('the website shows the phone\'s events only while that is switched on, and Drive never holds them readable', async ({ browser }) => {
  test.skip(test.info().project.name !== 'laptop', 'checked once'); test.setTimeout(120000);
  const drive = new FakeDrive(), open = async () => { const c = await browser.newContext({ serviceWorkers: 'block' }); await drive.attach(c); return c.newPage(); }, phone = await open(), web = await open();
  await begin(phone, { access: 'granted' });
  await allow(phone); await close(phone);
  const sync = async (p: Page) => { await gear(p).click(); return p.getByRole('dialog', { name: 'Settings' }).getByRole('region', { name: 'Sync' }); }, pass = 'correct horse battery';
  let box = await sync(phone);
  await box.getByRole('button', { name: /^Connect/ }).click();
  await box.getByLabel('Passphrase', { exact: true }).fill(pass); await box.getByLabel('Repeat passphrase').fill(pass);
  await box.getByRole('button', { name: 'Turn on encrypted sync' }).click();
  await box.getByRole('button', { name: 'I saved it' }).click({ timeout: 20000 });
  await expect(box).toContainText('sent', { timeout: 20000 });
  const names = () => [...drive.files.values()].map((f) => f.name);
  expect(names()).not.toContain('calendar.json'); // connecting alone sends no event
  await phone.getByRole('button', { name: /^Calendars/ }).click();
  await phone.getByRole('switch', { name: /Show on the website too/ }).click(); await close(phone);
  await expect.poll(names, { timeout: 20000 }).toContain('calendar.json');
  expect([...drive.files.values()].map((f) => f.body).join()).not.toMatch(/Design review|Call Mom/);

  await web.clock.setFixedTime(NOW); await web.goto('/');
  await web.getByRole('button', { name: 'Not now' }).click();
  box = await sync(web);
  await box.getByRole('button', { name: 'Connect Google Drive' }).click();
  await box.getByLabel('Passphrase', { exact: true }).fill(pass); await box.getByRole('button', { name: 'Unlock and sync' }).click();
  await expect(box).toContainText('received', { timeout: 20000 }); await close(web);
  await expect(blocksCard(web)).toContainText('Design review', { timeout: 15000 });
  await expect(blocksCard(web)).not.toContainText('Derby'); // switched off on the phone, so it was never sent
  await web.reload(); await expect(blocksCard(web)).toContainText('Design review');

  await gear(phone).click(); await phone.getByRole('button', { name: /^Calendars/ }).click();
  await phone.getByRole('switch', { name: /Show on the website too/ }).click(); await close(phone);
  await expect.poll(names, { timeout: 20000 }).not.toContain('calendar.json');
  box = await sync(web); await box.getByRole('button', { name: 'Sync now' }).click(); await close(web);
  await expect(blocksCard(web)).not.toContainText('Design review', { timeout: 15000 });
  for (const p of [phone, web]) await p.context().close();
});

for (const look of ['dark', 'light', 'space']) test(`everything new is readable and easy to hit, ${look}`, async ({ page }) => {
  test.skip(test.info().project.name === 'phone-reduced-motion', 'same screens');
  const bad: string[] = [], check = async (where: string) => { await page.waitForTimeout(900); bad.push(...(await axe(page, where)), ...(await targetsAndText(page, where))); };
  const kv = { look: look === 'light' ? 'light' : 'dark', space: look === 'space', spaceFound: look === 'space' };
  await page.clock.setFixedTime(NOW); await onAndroid(page, { calendars: CALS, events: [...EVENTS, ev('30', 'Holiday', '00:00', '23:59', { allDay: true, startDay: 2461359, endDay: 2461359 }), ...BIRTHDAYS], access: 'granted' });
  await page.goto('/'); await expect(page.getByRole('region', { name: 'Welcome' })).toBeVisible();
  await put(page, [], kv); await page.reload(); await page.getByRole('region', { name: 'Welcome' }).getByRole('button', { name: 'Study' }).click(); await check('welcome'); await shot(page, `next-welcome-${look}`);
  await put(page, [...records(), ...COUNTDOWNS], kv); await page.reload(); await allow(page); await check('calendars');
  await close(page); await check('today with events'); await shot(page, `next-events-${look}`);
  await expect(main(page)).toContainText('Holiday');
  await blocksCard(page).getByRole('button', { name: /Design review/ }).first().click(); await check('event'); await close(page);
  await blocksCard(page).getByRole('button', { name: 'Hour view' }).click(); await check('hours'); await page.getByRole('button', { name: /Back/ }).first().click();
  await tab(page, 'Calendar'); await check('calendar with birthdays'); await shot(page, `next-birthdays-${look}`);
  await cell(page, 'Saturday 21 November').click(); await check('a day with a birthday and a countdown');
  await tab(page, 'Today');
  await gear(page).click(); await page.getByRole('button', { name: /^Home screen widgets/ }).click(); await check('widgets');
  expect(bad).toEqual([]);
});
