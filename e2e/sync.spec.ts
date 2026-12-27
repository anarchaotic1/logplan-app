import { expect, test, type Page } from '@playwright/test';
import { FakeDrive } from './drive';

/** Two devices and one Google account. Google's sign-in script and Drive are stand-ins here (drive.ts); everything else is the app as built. */
const journal = (p: Page) => p.getByRole('textbox', { name: 'Journal' });
const settings = async (p: Page) => { await p.locator('.icon-btn[aria-label=Settings]').click(); return p.getByRole('dialog', { name: 'Settings' }).getByRole('region', { name: 'Sync' }); };
const close = async (p: Page) => { await p.keyboard.press('Escape'); await expect(p.getByRole('dialog')).toHaveCount(0); };

test('the website shows the phone\'s day after connecting, and changes go both ways', async ({ browser }) => {
  test.skip(test.info().project.name === 'phone-reduced-motion', 'nothing here moves');
  const drive = new FakeDrive(), url = 'http://localhost:4173/', pages: Page[] = [];
  for (let i = 0; i < 2; i++) { const c = await browser.newContext({ serviceWorkers: 'block' }); await drive.attach(c); pages.push(await c.newPage()); await pages[i].goto(url); await pages[i].getByRole('button', { name: 'Not now' }).click(); await expect(journal(pages[i])).toBeVisible(); }
  const [phone, web] = pages;
  await journal(phone).fill('Written on the phone'); await phone.waitForTimeout(900);

  let sync = await settings(phone);
  test.skip(await sync.getByText('Off in this version').isVisible(), 'built without a Google client id');
  await sync.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(sync).toContainText('me@example.com has no Log/Plan data yet');
  await sync.getByLabel('Passphrase', { exact: true }).fill('correct horse battery'); await sync.getByLabel('Repeat passphrase').fill('correct horse battery');
  await sync.getByRole('button', { name: 'Turn on encrypted sync' }).click();
  await expect(sync.getByTestId('recovery')).toHaveText(/^([0-9a-f]{8}-){7}[0-9a-f]{8}$/, { timeout: 20000 });
  await sync.getByRole('button', { name: 'I saved it' }).click();
  await expect(sync).toContainText('1 sent, 0 received'); await close(phone);
  expect([...drive.files.values()].map((f) => f.body).join()).not.toContain('Written');

  // The website is empty and joins the Drive that already holds data.
  const before = JSON.stringify([...drive.files]);
  sync = await settings(web);
  await sync.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(sync).toContainText('already has Log/Plan data');
  await sync.getByLabel('Passphrase', { exact: true }).fill('not the passphrase'); await sync.getByRole('button', { name: 'Unlock and sync' }).click();
  await expect(sync.getByRole('alert')).toContainText('does not match', { timeout: 20000 });
  await sync.getByLabel('Passphrase', { exact: true }).fill('correct horse battery'); await sync.getByRole('button', { name: 'Unlock and sync' }).click();
  await expect(sync).toContainText('0 sent, 1 received', { timeout: 20000 }); await close(web);
  await expect(journal(web)).toHaveValue('Written on the phone');
  expect(JSON.stringify([...drive.files])).toBe(before); // it only received

  // A change on the website goes out by itself and reaches the phone.
  await journal(web).fill('Changed on the website'); await journal(web).blur();
  await expect.poll(() => JSON.stringify([...drive.files]) !== before, { timeout: 15000 }).toBe(true); await web.waitForTimeout(500);
  sync = await settings(phone); await sync.getByRole('button', { name: 'Sync now' }).click(); await expect(sync).toContainText('0 sent, 1 received'); await close(phone);
  await expect(journal(phone)).toHaveValue('Changed on the website');

  // A reload within the hour goes on without asking. Once the token has run out, one tap on Today is enough, and no window opens by itself.
  const asked = drive.windows;
  await web.reload(); await expect(journal(web)).toHaveValue('Changed on the website'); await web.waitForTimeout(2500);
  await expect(web.getByText('Sync is waiting for Google')).toHaveCount(0); expect(drive.windows).toBe(asked);
  await web.evaluate(() => localStorage.removeItem('lp-drive-token')); await web.reload();
  await expect(web.getByText('Sync is waiting for Google')).toBeVisible(); expect(drive.windows).toBe(asked);
  await web.getByRole('button', { name: 'Sync', exact: true }).click();
  await expect(web.getByText('Sync is waiting for Google')).toHaveCount(0); expect(drive.windows).toBe(asked + 1);
  for (const p of pages) await p.context().close();
});
