import { expect, test, type Page } from '@playwright/test';
import { isPhone, main, project, reduced, settle, shot, start, tab } from './helpers';
import { axe, targetsAndText } from './rules';

/** What 2.9 adds: logging what was not planned, the timer, the look back on a week, to-dos without a day and with steps, Sleep on a tab of
 *  its own, and an hourly card that folds. The clock stands at Saturday 14 November 2026, 14:20. */
const all = (page: Page) => page.evaluate(async () => {
  const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); });
  const v: any[] = await new Promise((res) => { const r = db.transaction('rec').objectStore('rec').getAll(); r.onsuccess = () => res(r.result); }); db.close(); return v.filter((x) => !x.deleted);
});
const logs = async (page: Page) => (await all(page)).filter((r) => r.logged);
const todo = async (page: Page, text: string) => (await all(page)).find((r) => r.type === 'todo' && r.text === text);
const clock = async (page: Page, hm: string) => { await page.clock.setFixedTime(new Date(`2026-11-14T${hm}:00+05:30`)); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); };
const undo = (page: Page) => page.locator('.toast-zone').getByRole('button', { name: 'Undo' }).last().click(); // the newest, while the one before it still leaves
/** No sheet is open. After a reload the fixed clock of the tests keeps a closed one in the page, out of sight and out of reach. */
const noDialog = (page: Page) => expect(page.locator('[role=dialog]:not([inert])')).toHaveCount(0);
const hours = (page: Page) => main(page).getByRole('region', { name: 'Your day by the hour' });

test('something that was not planned is logged on the tape, shows among the hours and never counts as a block', async ({ page }) => {
  const errors = await start(page), m = main(page), sheet = page.getByRole('dialog');
  await hours(page).getByRole('button', { name: 'Log', exact: true }).click();
  await expect(sheet).toHaveAccessibleName('Log');
  // It opens on the time since the last thing: the lunch walk ended at 14:00.
  await expect(sheet.getByLabel('Start', { exact: true }).last()).toHaveValue('14:00'); await expect(sheet.getByLabel('End', { exact: true }).last()).toHaveValue('14:20');
  await settle(page, 1400);
  // The start is pulled to the left on the tape, by a quarter of an hour and more.
  const knob = sheet.getByRole('slider', { name: 'Start' }), k = (await knob.boundingBox())!;
  await page.mouse.move(k.x + k.width / 2, k.y + k.height / 2); await page.mouse.down(); await page.mouse.move(k.x + k.width / 2 - 40, k.y + k.height / 2, { steps: 8 }); await page.mouse.up();
  await expect(sheet.getByLabel('Start', { exact: true }).last()).toHaveValue(/^13:[23]\d$/);
  await sheet.getByLabel('Start', { exact: true }).last().fill('13:40'); await expect(sheet).toContainText('40m');
  // Locked, nothing on the tape moves the time any more; the tape itself still scrolls.
  await sheet.getByRole('button', { name: 'Lock the time' }).click();
  await expect(sheet.getByRole('slider')).toHaveCount(0); await expect(sheet.getByLabel('Start', { exact: true })).toBeDisabled();
  const tape = sheet.getByRole('group', { name: 'The day around it' }); await tape.evaluate((e) => { e.scrollLeft -= 200; });
  const t = (await tape.boundingBox())!; await tape.click({ position: { x: t.width / 2, y: 40 } }); await expect(sheet).toContainText('40m');
  await sheet.getByRole('button', { name: 'Lock the time' }).click();
  await sheet.getByLabel('What did you do?').fill('Fixed the kitchen tap'); await sheet.getByRole('button', { name: 'Life', exact: true }).click();
  const story = 'The washer had split.\n'.repeat(80); await sheet.getByLabel('Description').fill(story);
  await settle(page, 400); await shot(page, 'log-1-sheet');
  await sheet.getByRole('button', { name: 'Log it' }).click(); await noDialog(page);
  await expect(hours(page).getByRole('button', { name: /^Logged: Fixed the kitchen tap/ })).toBeVisible();
  expect(await logs(page)).toMatchObject([{ type: 'block', title: 'Fixed the kitchen tap', start: 820, dur: 40, cat: 'Life', done: true, logged: true, log: story.trim() }]);
  // The count of the plan stays as it was.
  await expect(m.locator('.strip')).toHaveAccessibleName('5/9 blocks done. 1 logged. Next at 15:00. Opens the hour-by-hour timeline.');
  await undo(page); await expect(hours(page).getByRole('button', { name: /Fixed the kitchen tap/ })).toHaveCount(0); expect(await logs(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('the hour view: a free hour opens the log, cards never cover each other, and the lock keeps entries where they are', async ({ page }) => {
  const errors = await start(page), m = main(page), sheet = page.getByRole('dialog');
  await hours(page).getByRole('button', { name: 'Hour view' }).click();
  await expect(page.getByRole('heading', { name: 'Hour view' })).toBeVisible(); await settle(page);
  // An hour that is over logs, one still to come plans.
  await m.getByRole('button', { name: 'Log something at 12:00' }).click();
  await expect(sheet.getByLabel('Start', { exact: true }).last()).toHaveValue('12:00'); await expect(sheet.getByLabel('End', { exact: true }).last()).toHaveValue('13:00');
  await sheet.getByLabel('What did you do?').fill('Helped a neighbour'); await sheet.getByRole('button', { name: 'Log it' }).click(); await noDialog(page);
  // One that lies over a planned block, and a second one beside it.
  for (const [from, to, name] of [['09:10', '10:20', 'Unexpected call'], ['09:30', '09:45', 'Coffee spill']]) {
    await m.getByRole('button', { name: 'Log', exact: true }).click();
    await sheet.getByLabel('Start', { exact: true }).last().fill(from); await sheet.getByLabel('End', { exact: true }).last().fill(to); await sheet.getByLabel('End', { exact: true }).last().blur();
    await sheet.getByLabel('What did you do?').fill(name); await sheet.getByRole('button', { name: 'Log it' }).click(); await noDialog(page);
  }
  await expect(m.locator('.tl-log')).toHaveCount(3); await settle(page, 700);
  // No name lies under another card.
  const hidden = await m.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tl .tl-tt')].filter((e) => { e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.left + 6, r.top + r.height / 2); return at?.closest('[data-k]') !== e.closest('[data-k]'); }).map((e) => e.textContent));
  expect(hidden).toEqual([]);
  await shot(page, 'log-2-hours');
  // Locked, a tap opens the entry on a page of its own.
  const entry = m.getByRole('button', { name: /^Logged: Helped a neighbour/ }); await entry.scrollIntoViewIfNeeded(); await entry.click();
  const page1 = page.getByRole('dialog', { name: 'Logged: Helped a neighbour' });
  await page1.getByLabel(/Description|What happened/).fill('Carried three boxes up.\n\nThen tea.'); await settle(page, 700); await shot(page, 'log-3-entry');
  await page1.getByRole('button', { name: 'Close this entry' }).click(); await noDialog(page);
  expect((await logs(page)).find((r) => r.title === 'Helped a neighbour').log).toBe('Carried three boxes up.\n\nThen tea.');
  // Unlocked, its end can be pulled; the arrow keys do the same.
  const lock = m.getByRole('button', { name: 'Lock what you logged' });
  await expect(lock).toHaveAttribute('aria-pressed', 'true'); await lock.click(); await expect(lock).toHaveAttribute('aria-pressed', 'false');
  await m.getByRole('button', { name: /^Select Helped a neighbour/ }).click();
  const end = m.getByRole('slider', { name: 'End of Helped a neighbour' }); await end.focus(); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await logs(page)).find((r) => r.title === 'Helped a neighbour').dur).toBe(50);
  await settle(page, 500); await shot(page, 'log-4-unlocked');
  await lock.click(); await expect(m.getByRole('slider')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the timer: on a block, on anything else, and one that was forgotten', async ({ page }) => {
  const errors = await start(page), m = main(page), card = m.getByRole('region', { name: /^Timer/ }), sheet = page.getByRole('dialog');
  await m.getByRole('button', { name: /^Start a timer for Study/ }).click(); await expect(card).toContainText('On your plan');
  await clock(page, '15:05'); await card.getByRole('button', { name: 'Stop, done' }).click(); await expect(card).toHaveCount(0);
  const done = (await all(page)).find((r) => r.type === 'block' && r.date === '2026-11-14' && r.actualDur); expect(done).toMatchObject({ done: true, actualDur: 45, start: 900 });
  await undo(page); await expect(card).toContainText('On your plan'); await card.getByRole('button', { name: 'Discard' }).click(); await expect(card).toHaveCount(0);
  // Without a block: named while it runs, shown as a bar on the other tabs, and logged when it stops.
  await page.getByRole('button', { name: 'Quick capture' }).click(); await sheet.getByRole('button', { name: 'Start timer' }).click(); await noDialog(page);
  await card.getByLabel('What are you doing?').fill('Sorted the cupboard'); await page.waitForTimeout(600);
  await clock(page, '15:35'); await tab(page, 'Calendar');
  const bar = page.getByRole('group', { name: 'Timer' }); await expect(bar).toContainText('Sorted the cupboard'); await settle(page, 500); await shot(page, 'log-5-bar');
  await page.reload(); await tab(page, 'Meals'); await expect(bar).toContainText('Sorted the cupboard'); // it goes on through a restart
  await bar.getByRole('button', { name: 'Stop the timer' }).click();
  await expect(sheet.getByLabel('Start', { exact: true }).last()).toHaveValue('15:05'); await expect(sheet.getByLabel('End', { exact: true }).last()).toHaveValue('15:35');
  await expect(sheet.getByLabel('What did you do?')).toHaveValue('Sorted the cupboard'); await sheet.getByRole('button', { name: 'Log it' }).click(); await noDialog(page); await expect(bar).toHaveCount(0);
  expect(await logs(page)).toMatchObject([{ title: 'Sorted the cupboard', start: 905, dur: 30 }]);
  // Forgotten: it asks when it really ended and offers the blocks that began meanwhile.
  await tab(page, 'Today'); await page.getByRole('button', { name: 'Quick capture' }).click(); await sheet.getByLabel('What did you do?').fill('Reading'); await sheet.getByRole('button', { name: 'Start timer' }).click(); await noDialog(page);
  await expect(card).toContainText('since 15:35'); await clock(page, '19:10'); await expect(card).toContainText('Still on it?'); await card.getByRole('button', { name: 'Stop', exact: true }).click();
  await sheet.getByRole('button', { name: /^18:00, when Gym began/ }).click(); await expect(sheet.getByLabel('End', { exact: true }).last()).toHaveValue('18:00'); await settle(page, 500); await shot(page, 'log-6-stop');
  await sheet.getByRole('button', { name: 'Log it' }).click(); await noDialog(page);
  expect((await logs(page)).find((r) => r.title === 'Reading')).toMatchObject({ start: 935, dur: 145 });
  expect(errors).toEqual([]);
});

test('to-dos have steps and can wait without a day', async ({ page }) => {
  const errors = await start(page), m = main(page), card = m.getByRole('region', { name: 'To-dos' }), any = card.getByRole('group', { name: 'To-dos for any day' });
  await card.getByRole('button', { name: /^To-do: Book dentist/ }).click();
  const add = card.getByLabel('Add a step to Book dentist');
  for (const s of ['Find the number', 'Pick a day']) { await add.fill(s); await add.press('Enter'); await expect(card.getByRole('checkbox', { name: s })).toBeVisible(); }
  await card.getByRole('checkbox', { name: 'Find the number' }).click(); await expect(card).toContainText('1 of 2 steps'); await settle(page, 500); await card.scrollIntoViewIfNeeded(); await shot(page, 'todo-1-steps');
  // The last step finishes the to-do; it stays, crossed out.
  await card.getByRole('checkbox', { name: 'Pick a day' }).click(); await expect(card.getByRole('checkbox', { name: 'Completed: Book dentist' })).toBeVisible();
  expect(await todo(page, 'Book dentist')).toMatchObject({ done: true, steps: [{ t: 'Find the number', d: true }, { t: 'Pick a day', d: true }] });
  await settle(page, 2400); await expect(card.getByRole('checkbox', { name: 'Completed: Book dentist' })).toBeVisible();
  await card.getByRole('checkbox', { name: 'Pick a day' }).click(); await expect(card.getByRole('checkbox', { name: 'Complete: Book dentist' })).toBeVisible();
  // To any day and back.
  await card.getByRole('button', { name: 'Any day', exact: true }).click(); await expect(card.getByRole('checkbox', { name: /Book dentist/ })).toHaveCount(0);
  const drawer = card.locator('.td-h'); await expect(drawer).toContainText('1'); await drawer.click(); await expect(any.getByRole('checkbox', { name: 'Complete: Book dentist' })).toBeVisible();
  expect(await todo(page, 'Book dentist')).toMatchObject({ date: '9999-12-31', undated: true });
  await any.getByRole('button', { name: 'Add to-do for any day' }).click();
  const cap = page.getByRole('dialog', { name: 'Quick capture' }); await expect(cap.getByRole('button', { name: 'Any day' })).toHaveAttribute('aria-pressed', 'true'); await expect(cap.getByLabel('Time')).toHaveCount(0);
  await cap.getByLabel('New to-do').fill('Learn to solder'); await cap.getByRole('button', { name: 'Add', exact: true }).click(); await expect(cap).toContainText('Kept for any day: Learn to solder'); await cap.getByRole('button', { name: 'Done', exact: true }).click(); await noDialog(page);
  await settle(page, 500); await shot(page, 'todo-2-any-day');
  await any.getByRole('button', { name: 'Do it today: Book dentist' }).click(); await expect(any.getByRole('checkbox', { name: /Book dentist/ })).toHaveCount(0); expect(await todo(page, 'Book dentist')).toMatchObject({ date: '2026-11-14' }); expect((await todo(page, 'Book dentist')).undated).toBeFalsy();
  // One without a day that is finished belongs to the day it was done, and Undo takes that back too.
  await any.getByRole('checkbox', { name: 'Complete: Learn to solder' }).click(); await expect.poll(async () => (await todo(page, 'Learn to solder')).date).toBe('2026-11-14');
  await undo(page); await expect.poll(async () => (await todo(page, 'Learn to solder')).undated).toBe(true); await expect(any.getByRole('checkbox', { name: 'Complete: Learn to solder' })).toBeVisible();
  // Tomorrow has no such drawer, and search finds what has no day.
  await m.getByRole('button', { name: 'Next day' }).click(); await expect(card).not.toContainText('Any day');
  await tab(page, 'Calendar'); await m.getByRole('button', { name: 'Search all days' }).click(); await m.getByRole('searchbox').fill('solder'); const hit = m.getByRole('region', { name: 'Search results' }).getByRole('button', { name: /Learn to solder/ }); await expect(hit).toContainText('Any day'); await hit.click();
  await expect(page.getByRole('dialog', { name: 'To-do' })).toContainText('It has no day yet'); await page.getByRole('dialog').getByRole('button', { name: 'Move to today' }).click(); await noDialog(page); await expect.poll(async () => (await todo(page, 'Learn to solder')).date).toBe('2026-11-14');
  expect(errors).toEqual([]);
});

test('the look back on a week, from Calendar and from the card that is there from Sunday evening on', async ({ page }) => {
  const errors = await start(page), m = main(page);
  await expect(m.getByRole('button', { name: /Your week is ready/ })).toHaveCount(0);
  await tab(page, 'Calendar'); await m.getByRole('button', { name: 'Look back on this week' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('9 to 15 November'); await settle(page, 700); await shot(page, 'week-1');
  await m.getByRole('button', { name: /^Wed, / }).click(); await expect(m).toContainText('on Wednesday'); await m.getByRole('button', { name: 'Back to the whole week' }).click();
  await m.getByLabel('Keep').fill('Mornings'); await m.getByRole('button', { name: 'The week before' }).click(); await expect(page.getByRole('heading', { level: 1 })).toHaveText('2 to 8 November');
  await expect(m.getByLabel('Keep')).toHaveValue('Morning deep-work blocks'); // written in version 1
  await m.getByRole('button', { name: 'The week after' }).click(); await expect(m.getByLabel('Keep')).toHaveValue('Mornings'); await expect(m.getByRole('button', { name: 'The week after' })).toBeDisabled();
  await m.getByRole('button', { name: 'Back', exact: true }).click(); await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar');
  await page.clock.setFixedTime(new Date('2026-11-15T18:05:00+05:30')); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await tab(page, 'Today');
  const ready = m.getByRole('button', { name: /Your week is ready/ }); await expect(ready).toBeVisible(); await settle(page, 500); await shot(page, 'week-2-card'); await ready.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('9 to 15 November'); await m.getByRole('button', { name: 'Back', exact: true }).click(); await expect(ready).toHaveCount(0); // opened once, it is gone
  expect(errors).toEqual([]);
});

test('the hourly card folds to its top line, stays as it was left, and nothing around it jumps', async ({ page }) => {
  const errors = await start(page), m = main(page), fold = m.getByRole('button', { name: 'Hours of the day' }), strip = m.locator('.strip');
  await expect(fold).toHaveAttribute('aria-expanded', 'true'); const full = (await hours(page).boundingBox())!, s0 = (await strip.boundingBox())!, f0 = (await fold.boundingBox())!;
  // The journal under it only ever moves up while the card folds, and the line on top stays where it is.
  await page.evaluate(() => { const w = window as any, y = () => document.querySelector('section[aria-label=Journal]')!.getBoundingClientRect().top; w.__ys = [y()]; const f = () => { w.__ys.push(y()); if (w.__ys.length < 400) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await fold.click(); await expect(fold).toHaveAttribute('aria-expanded', 'false'); await expect(m.locator('.tl')).toHaveCount(0); await settle(page, 600);
  const ys: number[] = await page.evaluate(() => (window as any).__ys); let up = 0; for (let i = 1; i < ys.length; i++) up = Math.max(up, ys[i] - ys[i - 1]); expect(up).toBeLessThan(1.5);
  expect((await strip.boundingBox())!.y).toBeCloseTo(s0.y, 0); expect((await fold.boundingBox())!.y).toBeCloseTo(f0.y, 0); expect((await hours(page).boundingBox())!.height).toBeLessThan(Math.min(150, full.height / 2));
  await shot(page, 'fold-shut'); await page.reload(); await expect(fold).toHaveAttribute('aria-expanded', 'false'); await expect(m.locator('.tl')).toHaveCount(0);
  await strip.click(); await expect(page.getByRole('heading', { name: 'Hour view' })).toBeVisible(); await m.getByRole('button', { name: 'Back to the day overview' }).click();
  await fold.click(); await expect(m.locator('.tl')).toBeVisible(); await settle(page, 600); expect((await hours(page).boundingBox())!.height).toBeCloseTo(full.height, -1);
  expect(errors).toEqual([]);
});

test('Sleep has a tab of its own; a day keeps one line of it', async ({ page }) => {
  const errors = await start(page), m = main(page);
  await m.getByRole('button', { name: 'Previous day' }).click(); await expect(m.getByRole('region', { name: 'Sleep' })).toContainText("This night isn't logged"); await m.getByRole('button', { name: 'Log sleep' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sleep'); const card = m.getByRole('region', { name: 'Sleep', exact: true }); await expect(card).toContainText('Fri 13 Nov'); await card.getByLabel('Woke up').last().fill('06:30'); await expect(card).toContainText('7h 30m');
  await tab(page, 'Sleep'); await tab(page, 'Today'); await m.getByRole('button', { name: 'Previous day' }).click(); await m.getByRole('button', { name: /^Slept 7h 30m/ }).click(); await expect(card).toContainText('Fri 13 Nov'); await expect(card.getByRole('slider')).toHaveCount(0);
  // From the tab itself: last night is asked for, and any night of the list can be changed.
  await tab(page, 'Today'); await tab(page, 'Sleep'); await expect(card).toContainText("Last night isn't logged yet"); await settle(page, 500); await shot(page, 'sleep-1');
  await m.getByRole('region', { name: 'Your nights' }).getByRole('button', { name: /^Fri 13 Nov/ }).click(); await m.getByRole('button', { name: 'Change this night' }).click(); await expect(card.getByRole('slider', { name: 'Bedtime' })).toBeVisible();
  await page.waitForTimeout(700); expect(await m.evaluate((e) => e.scrollTop)).toBeLessThan(4);
  expect(errors).toEqual([]);
});

for (const look of ['light', 'space']) test(`everything new is readable and easy to hit, ${look}`, async ({ page }) => {
  test.skip(reduced() || (!isPhone() && project() !== 'laptop'), 'same screens');
  await start(page); const m = main(page), bad: string[] = [], check = async (where: string) => { await settle(page, 800); bad.push(...(await axe(page, where)), ...(await targetsAndText(page, where))); await shot(page, `new-${look}-${where.replace(/ /g, '-')}`); };
  await page.evaluate(async (look) => { const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); }); await new Promise<void>((res) => { const tx = db.transaction('kv', 'readwrite'), s = tx.objectStore('kv'), g = s.get('settings'); g.onsuccess = () => s.put({ key: 'settings', value: { ...(g.result?.value ?? {}), look: look === 'light' ? 'light' : 'dark', space: look === 'space', spaceFound: look === 'space' } }); tx.oncomplete = () => { db.close(); res(); }; }); }, look);
  // The fixed clock of the tests also keeps the shade of a closed sheet and a notice on its way after a reload: with a running clock both go.
  await page.reload(); await page.addStyleTag({ content: '.scrim[inert]{display:none}.toast{transform:none!important}' }); await expect(hours(page)).toBeVisible();
  await hours(page).getByRole('button', { name: 'Log', exact: true }).click(); await page.getByLabel('What did you do?').fill('Fixed the tap'); await check('log'); expect(await page.locator('.sheet-body').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0); await page.getByRole('button', { name: 'Log it' }).click(); await noDialog(page);
  await check('today'); await hours(page).getByRole('button', { name: 'Hour view' }).click(); await m.getByRole('button', { name: 'Lock what you logged' }).click(); await m.getByRole('button', { name: /^Select Fixed the tap/ }).click(); await check('hours unlocked'); await m.getByRole('button', { name: 'Back to the day overview' }).click();
  await m.getByRole('button', { name: /^Start a timer for / }).click(); await check('timer'); await m.getByRole('button', { name: 'Discard' }).click();
  // Folded: axe misreads the colour under a card that is scrolled off the screen. The hours were checked above.
  await hours(page).getByRole('button', { name: 'Hours of the day' }).click();
  const card = m.getByRole('region', { name: 'To-dos' }); await card.getByRole('button', { name: /^To-do: Book dentist/ }).click(); await card.getByLabel(/^Add a step/).fill('Find the number'); await page.keyboard.press('Enter'); await card.locator('.td-h').click(); await card.scrollIntoViewIfNeeded(); await check('to-dos');
  await tab(page, 'Sleep'); await m.getByRole('button', { name: 'Log sleep' }).click(); await check('sleep');
  await tab(page, 'Calendar'); await m.getByRole('button', { name: 'Look back on this week' }).click(); await check('week');
  expect(bad).toEqual([]);
});
