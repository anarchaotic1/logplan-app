/** App-side sync controller: Google sign-in, key storage, and when to sync. */
import { create } from 'zustand';
import { announceChange, db, kvGet, kvSet, onDirty } from './lib/db';
import { deriveKey, keyFromRecovery, unb64, verifyKey } from './lib/crypto';
import { DriveStore, newSalt, readManifest, syncOnce, syncPhotos, WrongKeyError, type SyncState } from './lib/sync';
import { driveAccess, isNative, secure } from './lib/native';
import { confirmTicks, watchedTicks } from './ticks';
import { forgetSentEvents, onCalChange, syncCalendar } from './calctl';

/** The web client of the Google Cloud project. It is a public name, not a secret: every page that uses it shows it.
 *  It is written here so that every build has sync on; the build setting replaces it, for the tests or another Google project. */
export const WEB_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID || '1085734611467-r00ers86qfiq2clcs4dgav8lngdig999.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const syncConfigured = !!WEB_CLIENT_ID;

/** `needSignIn`: sync is set up here, but Google wants a tap from the user before it gives access again. */
interface S { connected: boolean; busy: boolean; needSignIn: boolean; account: string; error: string; lastSync: string; lastResult: string; photoNote: string; set(p: Partial<S>): void }
export const useSync = create<S>((set) => ({ connected: false, busy: false, needSignIn: false, account: '', error: '', lastSync: '', lastResult: '', photoNote: '', set: (p) => set(p) }));
interface Saved { salt: string; account?: string; state: SyncState }
class SignInNeeded extends Error { constructor() { super('Sign in to Google to go on syncing.'); } }

/* ---------- access to Drive ----------
 * A token lasts about an hour. On Android, Play services gives the next one silently. In the browser Google always opens its small
 * window, which browsers only allow right after a tap; so the page never asks by itself, it shows a button (SyncNotice on Today).
 * The browser keeps its token for that hour, so a reload does not ask again. */
const TOKEN = 'lp-drive-token';
let access: { token: string; until: number } | null = null;
function remember(token: string, seconds: number) {
  access = { token, until: Date.now() + (seconds - 120) * 1000 };
  if (!isNative) try { localStorage.setItem(TOKEN, JSON.stringify(access)); } catch { /* private mode: kept in memory only */ }
}
function forget() { access = null; try { localStorage.removeItem(TOKEN); } catch { /* nothing kept */ } }
function known(): string {
  if (!access && !isNative) try { access = JSON.parse(localStorage.getItem(TOKEN) || 'null'); } catch { access = null; }
  return access && Date.now() < access.until ? access.token : '';
}

let gis: Promise<void> | null = null;
const gisReady = () => !!(window as any).google?.accounts?.oauth2;
function loadGis(): Promise<void> {
  return gis ||= new Promise<void>((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => res();
    s.onerror = () => { gis = null; s.remove(); rej(new Error('Could not reach Google. Check your connection.')); };
    document.head.appendChild(s);
  });
}
async function webToken(account: string): Promise<void> {
  if (!gisReady()) await loadGis(); // loaded ahead when sync is on, so the window opens within the tap itself
  await new Promise<void>((res, rej) => {
    const closed = (e: { type?: string }) => rej(new Error(e?.type === 'popup_failed_to_open' ? 'The browser blocked Google\'s window. Allow pop-ups for this page, then try again.' : 'Google sign-in was closed before it finished.'));
    const client = (window as any).google.accounts.oauth2.initTokenClient({
      client_id: WEB_CLIENT_ID, scope: SCOPE, prompt: account ? '' : 'select_account', ...(account ? { login_hint: account } : {}), error_callback: closed,
      callback: (r: { access_token?: string; expires_in?: number | string; scope?: string; error_description?: string }) => {
        if (!r.access_token) return rej(new Error(r.error_description || 'Google sign-in was cancelled.'));
        if (!(r.scope || '').split(' ').includes(SCOPE)) return rej(new Error('Google did not give access to Drive. Try again and allow it.'));
        remember(r.access_token, Number(r.expires_in) || 3600); res();
      },
    });
    client.requestAccessToken();
  });
}
/** With `ask`, Google may show a window; without it, a token comes silently or not at all. */
async function getToken(ask = false): Promise<string> {
  const have = known();
  if (have) return have;
  const { account } = useSync.getState();
  if (!isNative) {
    if (!ask) throw new SignInNeeded();
    await webToken(account);
  } else {
    try {
      const r = await driveAccess.token({ ask, account });
      remember(r.token, 3000);
      if (r.account !== account) useSync.getState().set({ account: r.account });
    } catch (e) { if ((e as { code?: string }).code === 'SIGN_IN' && !ask) throw new SignInNeeded(); throw e; }
  }
  return access!.token;
}
const drive = () => new DriveStore(() => getToken(), async (token) => { forget(); if (isNative) await driveAccess.forget({ token }).catch(() => {}); });

async function loadKey(): Promise<CryptoKey | null> {
  if (isNative) { const hex = await secure.get('lp-sync-key'); return hex ? keyFromRecovery(hex) : null; }
  return kvGet<CryptoKey | null>('syncKey', null); // non-extractable CryptoKey, stored by structured clone
}
async function storeKey(key: CryptoKey, recovery: string) {
  if (isNative) await secure.set('lp-sync-key', recovery); else await kvSet('syncKey', key);
}

/** Step 1: choose the account, sign in, and report whether its Drive already holds Log/Plan data. */
export async function connectGoogle(): Promise<'new' | 'existing'> {
  const st = useSync.getState();
  forget(); st.set({ account: '' });
  await getToken(true);
  const d = drive();
  if (!isNative) st.set({ account: await d.account().catch(() => '') });
  return (await readManifest(d)) ? 'existing' : 'new';
}
/** Step 2: derive the key from the passphrase (or accept a recovery key), verify it, store it, and run the first sync. Returns the recovery key for a new setup. */
export async function unlockSync(secret: string, isRecoveryKey = false): Promise<string> {
  const d = drive();
  const manifest = await readManifest(d);
  const salt = manifest ? manifest.kdf.salt : newSalt();
  let key: CryptoKey, recovery: string;
  if (isRecoveryKey) { key = await keyFromRecovery(secret); recovery = secret.replace(/[^0-9a-f]/gi, ''); }
  else { const r = await deriveKey(secret, unb64(salt), manifest?.kdf.iterations); key = r.key; recovery = r.recoveryKey; }
  if (manifest && !(await verifyKey(key, manifest.keyCheck))) throw new WrongKeyError();
  await storeKey(key, recovery);
  await kvSet('sync', { salt, account: useSync.getState().account, state: { buckets: {} } } satisfies Saved);
  await forgetSentEvents();
  useSync.getState().set({ connected: true, needSignIn: false, error: '' });
  await syncNow();
  return recovery;
}
export async function disconnectSync() {
  useSync.getState().set({ connected: false });
  await running;
  if (isNative) await secure.remove('lp-sync-key'); else await kvSet('syncKey', null);
  await kvSet('sync', null);
  await forgetSentEvents();
  forget();
  useSync.getState().set({ needSignIn: false, account: '', lastSync: '', lastResult: '', photoNote: '', error: '' });
}
/** The "Sync now" buttons. Asks Google first when that is needed: the browser allows its window only as part of the tap. */
export async function signInAndSync(): Promise<void> {
  const st = useSync.getState();
  try { await getToken(true); } catch (e) { st.set({ error: e instanceof Error ? e.message : 'Google sign-in failed.' }); return; }
  st.set({ needSignIn: false, error: '' });
  await syncNow();
}

let running: Promise<void> | null = null;
let dirty = false, quiet = false; // changes here that are not in Drive yet; and whether a change being announced came from Drive
let timer: ReturnType<typeof setTimeout>;
const soon = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => { if (navigator.onLine && useSync.getState().connected) void syncNow(); }, ms); };

export function syncNow(): Promise<void> {
  if (running) return running;
  running = (async () => {
    const st = useSync.getState();
    const saved = await kvGet<Saved | null>('sync', null);
    const key = await loadKey();
    if (!saved || !key) return;
    st.set({ busy: true, error: '' });
    let more = false;
    dirty = false;
    try {
      const ticked = await watchedTicks();
      const { result, state } = await syncOnce(db, drive(), key, saved.salt, saved.state);
      await kvSet('sync', { ...saved, state } satisfies Saved);
      await confirmTicks(ticked); // a widget tick that an edit from another device came over
      if (result.pulled) { quiet = true; announceChange(); quiet = false; } // reminders are planned again, and the backup sees it
      st.set({ needSignIn: false, lastSync: state.lastSync || '', lastResult: result.pulled || result.pushed ? `${result.pushed} sent, ${result.pulled} received` : 'Up to date' });
      // The phone's calendar, for the website, if its owner wants that. Like the photos it never blocks the records.
      try { await syncCalendar(drive(), key); } catch (e) { if (e instanceof SignInNeeded) throw e; console.warn('calendar sync', e); }
      // Photos go after the records and never block them.
      try {
        const p = await syncPhotos(db, drive(), key);
        more = p.waiting > 0 && p.up + p.down > 0;
        st.set({ photoNote: p.capped ? 'Photo storage is over the sync limit; new photos stay on this device.' : p.waiting ? `${p.waiting} photos still to transfer; they continue by themselves.` : '' });
      } catch (e) { if (e instanceof SignInNeeded) throw e; st.set({ photoNote: `Photos did not sync this time (${e instanceof Error ? e.message : 'unknown error'}). Your other data did.` }); }
      if (dirty || more) soon(3000);
    } catch (e) {
      dirty = true;
      if (e instanceof SignInNeeded) st.set({ needSignIn: true }); else if (navigator.onLine) st.set({ error: e instanceof Error ? e.message : 'Sync failed.' });
    } finally { st.set({ busy: false }); }
  })().finally(() => { running = null; });
  return running;
}
/** Called once at startup: restores state and syncs in the background: after changes, on leaving with unsent ones, on return,
 *  when back online, and every few minutes while the app is on screen, so edits from the other device show up. */
export async function initSync() {
  if (!syncConfigured) return;
  const saved = await kvGet<Saved | null>('sync', null);
  if (saved && (await loadKey())) {
    useSync.getState().set({ connected: true, account: saved.account || '', lastSync: saved.state.lastSync || '' });
    if (!isNative) void loadGis().catch(() => {});
  }
  onDirty(() => { if (quiet) return; dirty = true; soon(5000); });
  onCalChange(() => { dirty = true; soon(5000); });
  window.addEventListener('online', () => soon(2000));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) soon(1000);
    else if (dirty && useSync.getState().connected) { clearTimeout(timer); void syncNow(); }
  });
  setInterval(() => { if (!document.hidden) soon(0); }, 180000);
  soon(1500);
}
