import { expect, test, type Page } from '@playwright/test';
import { allHours, isPhone, main, noDialog, pngBuffer, project, reduced, settle, shot, start, tab } from './helpers';
import { arcPoint, arcPos } from '../src/lib/sky';

/** The hidden way to the night sky: seven quick taps on the date. */
async function openSky(page: Page) {
  const date = main(page).getByText(/^[A-Z][a-z]+ · Week \d+$/), sky = page.getByRole('dialog', { name: 'Night sky' });
  for (let i = 0; i < 6; i++) await date.click();
  await expect(sky).toHaveCount(0);
  await date.click();
  await expect(sky).toBeVisible();
  return sky;
}

test('v1 data migrates, and every screen of v2.2 works', async ({ page }) => {
  test.setTimeout(150000);
  const errors = await start(page);
  const m = main(page);

  // ---- Today ----
  await expect(m.getByRole('button', { name: /5\/9 blocks done/ })).toBeVisible();
  // The background is a still sky drawn in CSS: no canvas anywhere.
  await expect(page.locator('.sky-bg i')).toHaveCount(9);
  await expect(page.locator('canvas')).toHaveCount(0);
  // The day strip has one segment per block, and says in words what it shows. Nothing on the page mentions the night sky.
  await expect(m.locator('.strip')).toHaveAccessibleName('5/9 blocks done. Next at 15:00. Opens the hour-by-hour timeline.');
  await expect(m.locator('.segs i')).toHaveCount(9);
  await expect(m.locator('.segs i.done')).toHaveCount(5);
  await expect(page.locator('.sky')).toHaveCount(0);
  await expect(m).toContainText('November · Week 46');
  await expect(page.locator('html')).toHaveClass(reduced() ? /rm/ : /^(?!.*rm)/);
  await settle(page, 1600);
  await shot(page, '01-today');

  // One-tap completion: exactly one tap on the visible check, and nothing opens.
  await allHours(page);
  const blocks = m.getByRole('region', { name: 'Your day by the hour' });
  const study = blocks.getByRole('checkbox', { name: 'Complete: Study: recall practice' }).first();
  await expect(study).toHaveAttribute('aria-checked', 'false');
  const box = (await study.boundingBox())!;
  expect(Math.round(Math.min(box.width, box.height))).toBeGreaterThanOrEqual(48);
  await study.click();
  await expect(blocks.getByRole('checkbox', { name: 'Completed: Study: recall practice' }).first()).toHaveAttribute('aria-checked', 'true');
  await noDialog(page);
  await expect(m.getByRole('button', { name: /6\/9 blocks done/ })).toBeVisible();
  await expect(page.locator('.toast-zone')).toContainText('Done: Study: recall practice');
  await shot(page, '02-completed-with-undo');
  // Undo restores it.
  await page.locator('.toast-zone').getByRole('button', { name: 'Undo' }).click();
  await expect(m.getByRole('button', { name: /5\/9 blocks done/ })).toBeVisible();

  // The Now card: the block that comes next, completed with one tap; the strip follows.
  const now = m.locator('.now');
  await expect(now).toHaveAccessibleName(/^(Now|Next|Overdue): /);
  const nowName = ((await now.getAttribute('aria-label')) || '').replace(/^\w+: /, '');
  await now.getByRole('button', { name: `Complete now: ${nowName}` }).click();
  await expect(m.getByRole('button', { name: /^6\/9 blocks done/ })).toBeVisible();
  await noDialog(page);
  await page.locator('.toast-zone').getByRole('button', { name: 'Undo' }).click();
  await expect(m.getByRole('button', { name: /^5\/9 blocks done/ })).toBeVisible();
  // Running late: a quarter of an hour later with one tap, and back with Undo.
  await now.getByRole('button', { name: `+15m: start 15 minutes later, ${nowName}` }).click();
  await expect(now).toContainText('15:15');
  await page.locator('.toast-zone').getByRole('button', { name: 'Undo' }).click();
  await expect(now).toContainText('15:00');
  // The timer takes the place of the card. Its ring opens the eclipse; Escape hides that, and focus goes back to the ring.
  await now.getByRole('button', { name: /^Start a timer for / }).click();
  const timer = m.getByRole('region', { name: /^Timer: / }), ecl = page.getByRole('dialog', { name: /^Timer for / });
  await expect(ecl).toHaveCount(0);
  await expect(timer).toContainText('On your plan · since 14:20');
  await timer.getByRole('button', { name: 'Show the eclipse' }).click();
  await expect(ecl.getByRole('timer')).toHaveText(/^(59|60):\d\d$/);
  await expect(ecl.getByRole('img', { name: /The moon has covered 0 percent of the sun/ })).toBeVisible();
  await settle(page);
  await shot(page, '02b-eclipse-focus');
  await page.keyboard.press('Escape');
  await expect(ecl).toHaveCount(0);
  await expect(timer.getByRole('button', { name: 'Show the eclipse' })).toBeFocused();
  await timer.getByRole('button', { name: 'Discard' }).click();
  await expect(timer).toHaveCount(0);
  await expect(m.getByRole('button', { name: /^5\/9 blocks done/ })).toBeVisible();
  // A small surprise: seven taps on the date open the night sky, and seven on its moon say hello.
  const sky = await openSky(page);
  await expect(sky.getByRole('img', { name: /^5 of 9 blocks done, \d of \d stars lit in / })).toBeVisible();
  await expect(sky).toContainText(/Sunset 17:5\d/);
  const moon = sky.getByRole('button', { name: /^Moon: waxing, \d+ percent lit$/ });
  await settle(page, 1600);
  await shot(page, '19-night-sky');
  for (let i = 0; i < 7; i++) await moon.click();
  await expect(sky.locator('.led')).toHaveText('HELLO');
  await page.keyboard.press('Tab');
  await expect(sky.getByRole('button', { name: 'Close the night sky' })).toBeFocused();
  await page.keyboard.press('Escape');
  await noDialog(page);

  // To-dos: one tap as well.
  const todos = m.getByRole('region', { name: 'To-dos' });
  await todos.getByRole('checkbox', { name: 'Complete: Book dentist' }).click();
  await expect(todos.getByRole('checkbox', { name: 'Completed: Book dentist' })).toBeVisible();
  await noDialog(page);

  // Swipe right to complete (touch gesture; the check is the alternative). Not offered with reduced motion.
  if (isPhone() && !reduced()) {
    const row = todos.getByRole('button', { name: 'To-do: Renew library card' });
    const r = (await row.boundingBox())!;
    await page.mouse.move(r.x + 20, r.y + r.height / 2); await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(r.x + 20 + i * 22, r.y + r.height / 2); await page.waitForTimeout(30); }
    await page.mouse.up();
    await expect(todos.getByRole('checkbox', { name: 'Completed: Renew library card' })).toBeVisible();
    await noDialog(page);
  }
  // Keyboard on the laptop: X (or Space) on the focused row completes it; Enter opens it for editing.
  if (!isPhone()) {
    await blocks.getByRole('button', { name: /Edit block Gym/ }).focus();
    await page.keyboard.press('x');
    await expect(blocks.getByRole('checkbox', { name: 'Completed: Gym' })).toBeVisible();
    await page.keyboard.press(' ');
    await expect(blocks.getByRole('checkbox', { name: 'Complete: Gym' })).toBeVisible();
    await noDialog(page);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Block' })).toBeVisible();
    await page.keyboard.press('Escape');
    await noDialog(page);
  }

  // The journal line saves as you type and survives leaving the day.
  await m.getByRole('textbox', { name: 'Journal' }).fill('Ship the review calmly');
  await page.waitForTimeout(800);
  // Past days: one step with the arrow (or a swipe on the date).
  await m.getByRole('button', { name: 'Previous day' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Friday 13 November');
  await expect(m.getByRole('textbox', { name: 'Journal' })).toHaveValue('');
  await settle(page);
  await shot(page, '03-yesterday');
  await tab(page, 'Today');
  await expect(m.getByRole('textbox', { name: 'Journal' })).toHaveValue('Ship the review calmly');

  // Sleep: log, then adjust with the typed field and with the keyboard slider.
  // Today only asks for it; the arc is on the Sleep tab, which opens by itself.
  await m.getByRole('button', { name: 'Log sleep' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sleep');
  await expect(page.getByRole('button', { name: 'Quick capture' })).toBeHidden();
  const sleep = m.getByRole('region', { name: 'Sleep', exact: true });
  await expect(sleep).toContainText('8h');
  await sleep.getByLabel('Bedtime').last().fill('23:30');
  await expect(sleep).toContainText('7h 30m');
  await sleep.getByRole('slider', { name: 'Wake time' }).focus();
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  await expect(sleep).toContainText('7h 20m');
  await expect(sleep.getByLabel('Woke up')).toHaveValue('06:50');
  await expect(page.locator('.sr[role=status]')).toContainText('Sleep saved: 7h 20m');
  await sleep.scrollIntoViewIfNeeded(); await settle(page);
  await shot(page, '04-sleep-unlocked');
  // Done locks the night: no handles, no fields, no Clear, and dragging or typing on it changes nothing.
  await sleep.getByRole('button', { name: 'Done, lock sleep' }).click();
  await expect(sleep.getByRole('slider')).toHaveCount(0);
  await expect(sleep.locator('input')).toHaveCount(0);
  await expect(sleep.getByRole('button', { name: 'Clear' })).toHaveCount(0);
  const knob = (await sleep.locator('.knob').last().boundingBox())!;
  await page.mouse.move(knob.x + 8, knob.y + 8); await page.mouse.down(); await page.mouse.move(knob.x - 60, knob.y - 40, { steps: 6 }); await page.mouse.up();
  await expect(sleep).toContainText('7h 20m');
  await settle(page);
  await shot(page, '04b-sleep-locked');
  // One tap unlocks it; leaving the tab locks it again, and Today has nothing left to ask.
  await sleep.getByRole('button', { name: 'Unlock sleep' }).click();
  await expect(sleep.getByRole('slider', { name: 'Wake time' })).toBeVisible();
  await tab(page, 'Today');
  await expect(m.getByRole('button', { name: 'Log sleep' })).toHaveCount(0);
  await expect(m).not.toContainText(/slept/i);
  await tab(page, 'Sleep');
  await expect(sleep.getByRole('button', { name: 'Unlock sleep' })).toBeVisible();
  await expect(sleep.getByRole('slider')).toHaveCount(0);
  await tab(page, 'Today');
  // Meals and habits have their own tabs; Today does not repeat them.
  await expect(m.getByRole('region', { name: 'Habits' })).toHaveCount(0);
  await expect(m.getByRole('button', { name: /^Meals/ })).toHaveCount(0);
  if (!isPhone()) await expect(page.getByRole('complementary', { name: 'Today at a glance' })).not.toContainText('Habits');

  // Hour view: every block has its own check there too.
  await m.evaluate((el) => el.scrollTo({ top: 0 }));
  await m.getByRole('button', { name: /blocks done\. .*Opens/ }).click();
  await expect(page.getByRole('heading', { name: 'Hour view' })).toBeVisible();
  await settle(page);
  await shot(page, '05-hour-view');
  await m.getByRole('checkbox', { name: 'Complete: Read' }).click();
  await expect(m.getByRole('checkbox', { name: 'Completed: Read' })).toBeVisible();
  await noDialog(page);
  await m.getByRole('button', { name: 'Back to the day overview' }).click();

  // Block sheet for editing.
  await allHours(page);
  await blocks.getByRole('button', { name: /Edit block Gym/ }).click();
  await expect(page.getByRole('dialog', { name: 'Block' })).toBeVisible();
  await settle(page);
  await shot(page, '06-block-sheet');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  // ---- Calendar ----
  await tab(page, 'Calendar');
  await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible();
  const cell = m.getByRole('button', { name: /^Friday 13 November\./ });
  await expect(cell).toHaveAccessibleName(/\d of 9 blocks done/);
  await expect(m.getByRole('button', { name: /^Saturday 14 November, today\..*meals logged, sleep logged/ })).toBeVisible();
  await expect(m.getByRole('button', { name: /^Thursday 19 November\..*countdown: IELTS exam/ })).toBeVisible();
  await expect(m.locator('.cal-marks')).toHaveCount(0); // no dots or dashes under the dates
  await settle(page, 1300);
  await shot(page, '07-calendar');
  // Tapping a day raises its card; the day opens in full from there and is editable, with the same one-tap checks.
  await cell.click();
  await expect(cell).toHaveAttribute('aria-pressed', 'true');
  const card = m.getByRole('region', { name: 'Friday 13 November, summary' });
  await expect(card.getByRole('img', { name: /\d of 9 blocks done/ })).toBeVisible();
  if (!isPhone()) { await page.keyboard.press('ArrowRight'); await expect(m.getByRole('button', { name: /^Saturday 14 November, today\./ })).toBeFocused(); await page.keyboard.press('ArrowUp'); await expect(m.getByRole('button', { name: /^Saturday 7 November\./ })).toBeFocused(); }
  await settle(page);
  await shot(page, '07b-calendar-day-card');
  await card.getByRole('button', { name: 'Open this day' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Friday 13 November');
  await settle(page);
  await shot(page, '08-calendar-day');
  // A day opened from the Calendar still has its habits and meals, so older days can be corrected.
  await expect(m.getByRole('checkbox', { name: /^Gym ?, (not )?done/ })).toBeVisible();
  await expect(m.getByRole('button', { name: /^Meals/ })).toBeVisible();
  const past = m.getByRole('region', { name: 'To-dos' });
  await past.getByRole('checkbox', { name: 'Complete: Email professor' }).click();
  await expect(past.getByRole('checkbox', { name: 'Completed: Email professor' })).toBeVisible();
  await m.getByRole('button', { name: 'Back to the month' }).click();
  await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible();
  // Search across all days, then jump to the day.
  await expect(m.getByRole('searchbox')).toHaveCount(0); // a small icon until it is needed
  await expect(m).not.toContainText('Any day, in full');
  await m.getByRole('button', { name: 'Search all days' }).click();
  await expect(m.getByRole('searchbox', { name: 'Search all days' })).toBeFocused();
  await m.getByRole('searchbox').fill('dal rice');
  await expect(m.getByRole('region', { name: 'Search results' })).toContainText('Meal');
  await m.getByRole('searchbox').fill('rtl review');
  await expect(m.getByRole('status')).toContainText('60+ results');
  await settle(page);
  await shot(page, '09-search');
  await m.getByRole('region', { name: 'Search results' }).getByRole('button').nth(6).click();
  // A result opens its day and the item itself; going back returns to the search.
  await expect(page.getByRole('dialog', { name: 'Block' })).toBeVisible();
  await page.keyboard.press('Escape');
  await noDialog(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/ (November|October)$/);
  await m.getByRole('button', { name: 'Back to the month' }).click();
  await expect(m.getByRole('searchbox')).toHaveValue('rtl review');
  await m.getByRole('button', { name: 'Close search' }).click();
  await expect(m.getByRole('searchbox')).toHaveCount(0);
  await expect(m.getByRole('button', { name: 'Search all days' })).toBeFocused();
  // Month navigation.
  await m.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('heading', { name: 'October 2026' })).toBeVisible();
  await m.getByRole('button', { name: 'This month' }).click();
  // What was Setup in the Calendar is Planning in Settings since 2.5.3: four rows, each a page of its own with a way back.
  await expect(m.getByRole('button', { name: 'Setup' })).toHaveCount(0);
  await tab(page, 'Today');
  await m.getByRole('button', { name: 'Settings' }).click();
  const setup = page.getByRole('dialog'), plan = setup.getByRole('region', { name: 'Planning' });
  await expect(plan.getByRole('button', { name: /^Countdowns/ })).toContainText('2 coming up');
  await settle(page);
  await shot(page, '10-planning');
  await plan.getByRole('button', { name: /^Countdowns/ }).click();
  await expect(page.getByRole('dialog', { name: 'Countdowns' })).toBeVisible();
  await setup.getByRole('button', { name: /Edit countdown IELTS exam/ }).click();
  await expect(setup.getByLabel('Label')).toHaveValue('IELTS exam');
  await setup.getByRole('button', { name: 'Back to Countdowns' }).click();
  await setup.getByRole('button', { name: 'Add countdown' }).click();
  await setup.getByLabel('Label').fill('Trip'); await setup.getByLabel('Date').fill('2026-12-20');
  await setup.getByRole('button', { name: 'Save' }).click(); // saving goes back to the list
  await expect(setup.getByRole('button', { name: /Edit countdown Trip/ })).toContainText('36 days');
  await setup.getByRole('button', { name: /Edit countdown Trip/ }).click();
  await setup.getByRole('button', { name: 'Delete countdown' }).click();
  await expect(setup.getByRole('button', { name: /Edit countdown Trip/ })).toHaveCount(0);
  await setup.getByRole('button', { name: 'Back to Settings' }).click();
  await plan.getByRole('button', { name: /^Day templates/ }).click();
  await setup.getByRole('textbox', { name: /Name for a template/ }).fill('Standard day');
  await setup.getByRole('button', { name: 'Save' }).click();
  await expect(setup.getByText(/^Standard day/).first()).toBeVisible();
  await setup.getByRole('button', { name: 'Back to Settings' }).click();
  await expect(plan.getByRole('button', { name: /^Day templates/ })).toContainText('1 template');
  await plan.getByRole('button', { name: /^Repeating/ }).click();
  await expect(page.getByRole('dialog', { name: 'Repeating blocks and to-dos' })).toBeVisible();
  await setup.getByRole('button', { name: 'Back to Settings' }).click();
  await plan.getByRole('button', { name: /^Day and categories/ }).click();
  await setup.getByRole('textbox', { name: 'New category' }).fill('Errands');
  await setup.getByRole('button', { name: 'Add' }).click();
  await expect(setup.getByRole('button', { name: 'Remove category Errands' })).toBeVisible();
  await settle(page);
  await shot(page, '10b-day-and-categories');
  await page.keyboard.press('Escape'); // closes the whole sheet, not one level
  await noDialog(page);

  // ---- Meals, with a photo ----
  await tab(page, 'Meals');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Meals');
  await expect(m).not.toContainText(/kcal|macros/i); // no numbers to count on this tab
  await m.getByRole('button', { name: /^Add (breakfast|lunch|dinner|snack|meal)$/ }).click();
  await m.getByLabel('What did you eat?').fill('Paneer wrap');
  await expect(m).not.toContainText(/on the plate|protein|carbs|groups/i); // kept for a later update
  await m.getByRole('button', { name: 'Add meal' }).click();
  const row = m.getByRole('button', { name: /^Paneer wrap / });
  // The meal opens full screen: name, time, type and photos, and since 2.5.3 no plate groups, macros or calories.
  await row.click();
  const meal = page.getByRole('dialog', { name: /^Paneer wrap, / });
  await expect(meal).not.toContainText(/macros|grams|kcal|calories|on the plate|protein|carbs/i);
  await meal.getByLabel('Choose photos for Paneer wrap').setInputFiles({ name: 'lunch.png', mimeType: 'image/png', buffer: await pngBuffer(page) });
  const thumb = meal.getByRole('button', { name: /Photo 1 of Paneer wrap/ });
  await expect(thumb.locator('img')).toBeVisible();
  await expect(meal.getByRole('img', { name: 'Photo of Paneer wrap' })).toBeVisible();
  // Stored downscaled (1600x1200 in, at most 1280 on the long side) with a thumbnail.
  const stored = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); });
    const all: any[] = await new Promise((res) => { const r = db.transaction('photos').objectStore('photos').getAll(); r.onsuccess = () => res(r.result); });
    const bmp = await createImageBitmap(new Blob([all[0].buf], { type: 'image/jpeg' })), t = await createImageBitmap(new Blob([all[0].thumb], { type: 'image/jpeg' }));
    return { n: all.length, w: bmp.width, h: bmp.height, tw: t.width, bytes: all[0].buf.byteLength };
  });
  expect(stored).toMatchObject({ n: 1, w: 1280, h: 960, tw: 320 });
  expect(stored.bytes).toBeLessThan(400000);
  // Name, time and type can be corrected afterwards.
  await meal.getByLabel('Meal', { exact: true }).fill('Paneer wrap, large');
  await meal.getByLabel('Meal', { exact: true }).blur();
  await expect(page.getByRole('dialog', { name: /^Paneer wrap, large, / })).toBeVisible();
  await page.getByLabel('Meal', { exact: true }).fill('Paneer wrap');
  await page.getByLabel('Meal', { exact: true }).blur();
  await expect(meal.getByRole('img', { name: 'Photo of Paneer wrap' })).toBeVisible();
  await settle(page);
  await shot(page, '11b-meal-open');
  await thumb.click();
  const viewer = page.getByRole('dialog', { name: 'Photo of Paneer wrap' });
  await expect(viewer.getByRole('img')).toBeVisible();
  await settle(page);
  await shot(page, '12-photo-full-screen');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(meal).toBeVisible(); // Escape closed only the photo
  // Delete with undo.
  await thumb.click();
  await viewer.getByRole('button', { name: 'Delete photo' }).click();
  await expect(meal.getByRole('button', { name: /Photo 1/ })).toHaveCount(0);
  await page.locator('.toast-zone').getByRole('button', { name: 'Undo' }).click();
  await expect(meal.getByRole('button', { name: /Photo 1/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await noDialog(page);
  await expect(row).toBeFocused();
  await expect(row).toHaveAccessibleName(/1 photo\. Opens the meal/);
  // The header is the day as the sun's path, with a dot per meal. Nothing on it flips.
  await expect(m.getByRole('button', { name: /flip/i })).toHaveCount(0);
  await expect(m.getByRole('img', { name: /^Meals along the day: .*Paneer wrap at \d\d:\d\d/ })).toBeVisible();
  await expect(m.getByRole('region', { name: 'Meals along the day' })).toContainText(/Sunset 17:5\d/);
  await settle(page, 1300);
  await shot(page, '11-meals');
  // The sun stands at the current time (14:20), over the arc's own point for it.
  await expect(m.locator('.day-arc svg > g').first()).toHaveAttribute('transform', `translate(${arcPoint(arcPos(860)).x.toFixed(1)} ${arcPoint(arcPos(860)).y.toFixed(1)})`);
  // Nothing turns around a meal any more, and with reduced motion the stars do not twinkle.
  await expect(m.locator('.orbit')).toHaveCount(0);
  const still = await m.evaluate(() => ({ star: parseFloat(getComputedStyle(document.querySelector('.sky-bg i.tw')!).animationDuration) }));
  if (reduced()) expect(still.star).toBeLessThan(0.001);
  // Meals of another day.
  await m.getByRole('button', { name: 'Previous day' }).click();
  await expect(m.getByText('No meals logged for this day.')).toBeVisible();
  await m.getByRole('button', { name: 'Back to today' }).click();
  await expect(m.getByRole('button', { name: /^Dal rice / })).toBeVisible();

  // ---- Habits ----
  await tab(page, 'Habits');
  const orb = m.getByRole('group', { name: 'Habits today' });
  await orb.getByRole('checkbox', { name: 'Complete today: Gym' }).click();
  await expect(orb.getByRole('checkbox', { name: 'Completed today: Gym' })).toBeVisible();
  await settle(page, 1200);
  await shot(page, '13-habits');
  // Backfill a day of this week from the row.
  const gym = m.getByRole('region', { name: 'Gym' });
  const mon = gym.getByRole('checkbox', { name: 'MON' });
  const was = await mon.getAttribute('aria-checked');
  await mon.click();
  await expect(mon).toHaveAttribute('aria-checked', was === 'true' ? 'false' : 'true');
  await mon.click();
  // The name opens the last 12 weeks.
  await gym.getByRole('button', { name: /^Gym history/ }).click();
  const info = page.getByRole('dialog', { name: 'Habit history' });
  await expect(info.getByRole('img', { name: /Done on \d+ of the last 84 days/ })).toBeVisible();
  await expect(info).toContainText('Best streak');
  await expect(info).toContainText('12-week rate');
  await settle(page);
  await shot(page, '13b-habit-history');
  await page.keyboard.press('Escape');
  await noDialog(page);
  await expect(gym.getByRole('button', { name: /^Gym history/ })).toBeFocused();
  await orb.getByRole('checkbox', { name: 'Completed today: Gym' }).click();
  await expect(orb.getByRole('checkbox', { name: 'Complete today: Gym' })).toBeVisible();

  // ---- Quick capture ----
  await tab(page, 'Today');
  await page.getByRole('button', { name: 'Quick capture' }).click();
  const cap = page.getByRole('dialog', { name: 'Quick capture' });
  await expect(cap.getByLabel('What did you do?')).toBeVisible(); // a day that has begun starts with what was done
  await cap.getByRole('button', { name: 'To-do' }).click();
  await cap.getByLabel('New to-do').fill('Captured in two taps');
  await settle(page);
  await shot(page, '14-quick-capture');
  await cap.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(m.getByRole('button', { name: 'To-do: Captured in two taps' })).toBeVisible();
  // The sheet stays open for the next one, says what was added, and "Done" closes it.
  await expect(cap).toContainText('Added to today: Captured in two taps');
  await expect(cap.getByLabel('New to-do')).toHaveValue('');
  await expect(cap.getByLabel('New to-do')).toBeFocused();
  // Text that was not added survives closing the sheet.
  await cap.getByLabel('New to-do').fill('Half a thought');
  await cap.getByRole('button', { name: 'Done', exact: true }).click();
  await noDialog(page);
  await page.getByRole('button', { name: 'Quick capture' }).click();
  await expect(cap.getByLabel('New to-do')).toHaveValue('Half a thought');
  await cap.getByLabel('New to-do').fill('');
  await cap.getByRole('button', { name: 'Done', exact: true }).click();
  await noDialog(page);
  await page.getByRole('button', { name: 'Quick capture' }).click();
  await cap.getByRole('button', { name: 'Meal' }).click();
  await cap.getByRole('button', { name: 'Dal rice' }).click();
  await expect(page.locator('.toast-zone')).toContainText('Meal added to today');

  // ---- Settings ----
  await m.getByRole('button', { name: 'Settings' }).click();
  const set = page.getByRole('dialog', { name: 'Settings' });
  await expect(set.getByTestId('migration')).toContainText('Moved from v1');
  await expect(set.getByTestId('storage')).toContainText('1 photo');
  await expect(set).not.toContainText('Evidence');
  await settle(page);
  await shot(page, '15-settings');
  // The in-app motion setting overrides the system.
  await set.getByRole('button', { name: 'Reduced' }).click();
  await expect(page.locator('html')).toHaveClass(/rm/);
  await set.getByRole('button', { name: 'Full', exact: true }).click();
  await expect(page.locator('html')).not.toHaveClass(/rm/);
  // The place can be set. The switch for the sky is gone since 2.5, calories and macro targets since 2.5.3, the focus length since 2.9.
  await expect(set).not.toContainText(/night sky|calories|macro|protein|focus/i);
  await set.getByRole('button', { name: 'Manual' }).click();
  await set.getByLabel('Latitude').fill('52.52'); await set.getByLabel('Longitude').fill('13.4');
  await page.keyboard.press('Escape'); await noDialog(page);
  await expect(await openSky(page)).toContainText(/Sunset 20:[34]\d/); // Berlin in November (16:15 there), shown in the device's time zone
  await page.keyboard.press('Escape'); await noDialog(page);
  await m.getByRole('button', { name: 'Settings' }).click();
  await set.getByRole('button', { name: 'Bengaluru' }).click();
  await expect(set).toContainText('Log/Plan 2.9.0');
  await set.getByRole('button', { name: 'Follow phone' }).click();
  await set.getByRole('switch', { name: 'Large text' }).check();
  await expect(page.locator('html')).toHaveClass(/lg/);
  await set.getByRole('switch', { name: 'Large text' }).uncheck();
  await expect(set.getByRole('switch', { name: /Haptics/ })).toBeChecked();
  await page.keyboard.press('Escape');
  await noDialog(page);

  // A perfect day: every segment is filled, and a star on the card opens the sky with the whole constellation lit.
  for (let i = 0; i < 9 && !(await m.locator('.now.perfect').count()); i++) { await m.getByRole('button', { name: /^Complete now: / }).click(); await page.waitForTimeout(350); }
  await expect(m.getByRole('region', { name: 'Perfect day' })).toContainText('All blocks done');
  await expect(m.getByRole('button', { name: /^9\/9 blocks done\. All done/ })).toBeVisible();
  await expect(m.locator('.segs i.done')).toHaveCount(9);
  await settle(page, 2600);
  await shot(page, '16-perfect-day');
  await m.getByRole('button', { name: 'Look up' }).click();
  const full = page.getByRole('dialog', { name: 'Night sky' });
  await expect(full.getByRole('img', { name: /^9 of 9 blocks done, (\d) of \1 stars lit in / })).toBeVisible();
  await settle(page, 2000);
  await shot(page, '19b-night-sky-full');
  await full.getByRole('button', { name: 'Close the night sky' }).click();
  await noDialog(page);
  await expect(m.getByRole('button', { name: 'Look up' })).toBeFocused();

  // Removed screens are gone; their tabs are not offered.
  const nav = page.getByRole('navigation', { name: 'Sections' });
  await expect(nav.getByRole('button')).toHaveCount(project() === 'laptop' ? 6 : 5);
  for (const gone of ['Journal', 'Insights', 'Plan']) await expect(nav.getByRole('button', { name: gone })).toHaveCount(0);
  await expect(page.getByText('Why this works')).toHaveCount(0);

  // The v1 database is still there, untouched; the token was not copied.
  const v1 = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-db'); r.onsuccess = () => res(r.result); });
    const keys: string[] = await new Promise((res) => { const r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = () => res(r.result as string[]); });
    const v2: IDBDatabase = await new Promise((res) => { const r = indexedDB.open('logplan-v2'); r.onsuccess = () => res(r.result); });
    const backup: any = await new Promise((res) => { const r = v2.transaction('kv').objectStore('kv').get('v1-backup'); r.onsuccess = () => res(r.result); });
    return { keys: keys.length, tokenInBackup: JSON.stringify(backup).includes('ghp_') };
  });
  expect(v1.keys).toBe(17);
  expect(v1.tokenInBackup).toBe(false);
  expect(errors).toEqual([]);
});

test('an empty day starts from the day before, Today always means today, and the day turns at midnight', async ({ page }) => {
  await start(page);
  const m = main(page);
  await m.getByRole('button', { name: 'Next day' }).click();
  await m.getByRole('button', { name: 'Next day' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Monday 16 November');
  const from = m.getByRole('group', { name: 'Start this day from' });
  await expect(from.getByRole('button', { name: 'Copy the day before' })).toBeVisible();
  await settle(page);
  await shot(page, '17-empty-day');
  await from.getByRole('button', { name: 'Copy the day before' }).click();
  await allHours(page);
  await expect(m.getByRole('checkbox', { name: 'Complete: Morning run' })).toBeVisible();
  await page.locator('.toast-zone').getByRole('button', { name: 'Undo' }).click();
  await expect(m.getByRole('checkbox', { name: 'Complete: Morning run' })).toHaveCount(0);
  // From any other day, one tap on Today is today.
  await tab(page, 'Today');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Today, ');
  // The app stays open past midnight.
  await page.clock.setFixedTime(new Date('2026-11-15T07:30:00+05:30'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today, Sunday 15 November');
  await expect(m.getByRole('button', { name: 'Back to today' })).toHaveCount(0);
  // Evening: what is left moves to tomorrow together.
  await page.clock.setFixedTime(new Date('2026-11-15T21:30:00+05:30'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await m.getByRole('button', { name: /^Move all \d+ unfinished to tomorrow$/ }).click();
  await expect(page.locator('.toast-zone')).toContainText('moved to tomorrow');
});

test('the sections of a day can be moved, and every day keeps the order', async ({ page }) => {
  const errors = await start(page);
  const m = main(page), sheet = page.getByRole('dialog', { name: 'Arrange sections' });
  // The sections that are on the page, from top to bottom, by where they are drawn.
  const drawn = (names = ['Hours', 'Journal', 'To-dos', 'Sleep']) => m.evaluate((el, ns) => ns.map((n) => [n, el.querySelector(`section[aria-label="${n === 'Hours' ? 'Your day by the hour' : n}"]`)?.getBoundingClientRect().top ?? NaN] as const).sort((a, b) => a[1] - b[1]).map((x) => x[0]).join(' '), names);
  const listed = () => sheet.getByRole('listitem').allInnerTexts();
  const open = async () => { await m.getByRole('button', { name: 'Arrange sections' }).click(); await expect(sheet).toBeVisible(); await settle(page); };
  const shut = async () => { await page.keyboard.press('Escape'); await noDialog(page); };
  expect(await drawn()).toBe('Hours Journal To-dos Sleep');
  await m.getByRole('textbox', { name: 'Journal' }).fill('Stays with its card');
  await open();
  expect(await listed()).toEqual(['Now and next', 'Your day by the hour', 'Countdowns and birthdays', 'Journal', 'To-dos', 'Sleep']);
  await expect(sheet.getByRole('button', { name: 'Move Now and next up' })).toBeDisabled();
  // With the arrows, and the focus follows the section that moved.
  await sheet.getByRole('button', { name: 'Move Journal down' }).click();
  await expect(sheet.getByRole('button', { name: 'Move Journal down' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(listed).toEqual(['Now and next', 'Your day by the hour', 'Countdowns and birthdays', 'To-dos', 'Sleep', 'Journal']);
  await settle(page);
  await shot(page, '18-arrange');
  await shut();
  expect(await drawn()).toBe('Hours To-dos Sleep Journal');
  await expect(m.getByRole('textbox', { name: 'Journal' })).toHaveValue('Stays with its card');
  await shot(page, '18b-today-arranged');
  // The same on a past day, on a coming day (which has no sleep yet), and after a restart.
  await m.getByRole('button', { name: 'Previous day' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Friday 13 November');
  expect(await drawn()).toBe('Hours To-dos Sleep Journal');
  await m.getByRole('button', { name: 'Next day' }).click(); await m.getByRole('button', { name: 'Next day' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sunday 15 November');
  expect(await drawn(['Journal', 'Hours', 'To-dos'])).toBe('Hours To-dos Journal');
  await tab(page, 'Today');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Today, ');
  // Back to how it was, in one tap.
  await open();
  await sheet.getByRole('button', { name: 'Back to the usual order' }).click();
  await expect.poll(listed).toEqual(['Now and next', 'Your day by the hour', 'Countdowns and birthdays', 'Journal', 'To-dos', 'Sleep']);
  // Dragging the handle: Sleep goes to the top, with reduced motion too.
  await settle(page);
  const from = (await sheet.locator('[data-grip=sleep]').boundingBox())!, to = (await sheet.locator('[data-grip=now]').boundingBox())!;
  await page.mouse.move(from.x + 24, from.y + 24); await page.mouse.down();
  for (let i = 1; i <= 20; i++) { await page.mouse.move(from.x + 24, from.y + 24 + ((to.y - 12 - from.y) * i) / 20); await page.waitForTimeout(20); }
  await expect.poll(async () => (await listed())[0]).toBe('Sleep');
  await page.mouse.up();
  await expect(sheet.locator('[data-held]')).toHaveCount(0);
  await shut();
  expect(await drawn()).toBe('Sleep Hours Journal To-dos');
  // It is still so after a restart. (No sheet is closed after this: with the test's fixed clock, a closed one stays in the page.)
  await page.reload();
  await expect(m.getByRole('region', { name: 'Journal' })).toBeVisible();
  await expect.poll(() => drawn()).toBe('Sleep Hours Journal To-dos');
  expect(errors).toEqual([]);
});

test('the countdowns of a day are a section of their own, and leave no gap on a day without any', async ({ page }) => {
  const errors = await start(page);
  const m = main(page), sheet = page.getByRole('dialog', { name: 'Arrange sections' }), chips = m.getByRole('list', { name: 'Countdowns' });
  // Top and bottom of the countdowns and of the cards, read in one go, so that a page that still moves can not mix them up.
  const at = () => m.evaluate((el) => Object.fromEntries(([['Countdowns', 'ul'], ['Journal', 'section'], ['Hours', 'section'], ['To-dos', 'section'], ['Sleep', 'section']] as const).map(([n, t]) => { const r = el.querySelector(`${t}[aria-label="${n === 'Hours' ? 'Your day by the hour' : n}"]`)?.getBoundingClientRect(); return [n, [r?.top ?? NaN, r?.bottom ?? NaN]]; })) as Record<string, [number, number]>);
  await expect(chips).toContainText('IELTS exam · 5d');
  let y = await at(); expect(y.Countdowns[1]).toBeLessThan(y.Journal[0]); // where they always were
  await m.getByRole('button', { name: 'Arrange sections' }).click(); await settle(page);
  const down = sheet.getByRole('button', { name: 'Move Countdowns and birthdays down' });
  for (let i = 0; i < 2; i++) { await down.click(); await settle(page); }
  await expect.poll(() => sheet.getByRole('listitem').allInnerTexts()).toEqual(['Now and next', 'Your day by the hour', 'Journal', 'To-dos', 'Countdowns and birthdays', 'Sleep']);
  await page.keyboard.press('Escape'); await noDialog(page);
  y = await at(); expect(y.Countdowns[0]).toBeGreaterThan(y['To-dos'][1]); expect(y.Countdowns[1]).toBeLessThan(y.Sleep[0]);
  await chips.scrollIntoViewIfNeeded(); await shot(page, '18c-countdowns-moved');
  // Three days earlier there is nothing to count down to: the cards on both sides stand as far apart as any other two.
  for (let i = 0; i < 3; i++) await m.getByRole('button', { name: 'Previous day' }).click();
  await expect(chips).toHaveCount(0);
  await settle(page);
  y = await at(); expect(y.Sleep[0] - y['To-dos'][1]).toBeCloseTo(y.Journal[0] - y.Hours[1], 0);
  expect(errors).toEqual([]);
});

test('the block that is on now is marked, on the strip, the card, the list and the hours', async ({ page }) => {
  const errors = await start(page);
  const m = main(page);
  await expect(m.locator('.live')).toHaveCount(0);
  await page.clock.setFixedTime(new Date('2026-11-14T15:10:00+05:30'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(m.locator('.now')).toHaveAccessibleName(/^Now: /);
  await expect(m.locator('.now.live')).toHaveCount(1);
  await expect(m.locator('.segs i.live')).toHaveCount(1);
  await expect(m.locator('.tl-block.on')).toHaveCount(1);
  await expect(m.locator('.strip')).toHaveAccessibleName(/^5\/9 blocks done\. Now, until \d\d:\d\d\. /);
  await settle(page);
  await shot(page, '20-now');
  // Two fonts: nothing asks for a third one, and no text is set in capitals.
  const type = await page.evaluate(() => { const fonts = new Set<string>(), caps: string[] = []; for (const el of document.querySelectorAll('#main *')) { const c = getComputedStyle(el); fonts.add(c.fontFamily.split(',')[0].replace(/"/g, '')); if (c.textTransform === 'uppercase') caps.push(el.className.toString()); } return { fonts: [...fonts].sort(), caps }; });
  expect(type).toEqual({ fonts: ['Inter', 'Space Grotesk'], caps: [] });
  // Finishing it hands the mark on; the lights over the row and the strip take no taps and leave nothing behind.
  await m.getByRole('button', { name: /^Complete now: / }).click();
  await expect(m.locator('.segs i.done')).toHaveCount(6);
  await expect(m.locator('.segs i.live')).toHaveCount(0);
  await expect(m.locator('.runner, .fx-comet, .fx-glint, .fx-liq, .fx-btn, [data-line], [data-hold]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
