/** Tells the installed Android app when a newer build is out. The only request is an anonymous read of the public release list on
 *  GitHub, at most twice a day and when asked for in Settings; nothing about the user or the data is in it. Offline, it stays quiet. */
import { create } from 'zustand';
import { kvGet, kvSet } from './lib/db';
import { isNative } from './lib/native';
import { parseRelease, type Release } from './lib/release';

const REPO = 'anarchaotic1/logplan-app';
/** Always the newest APK. */
export const DOWNLOAD_URL = `https://github.com/${REPO}/releases/latest/download/logplan.apk`;
interface U { build: number; newer: Release | null; status: '' | 'checking' | 'current' | 'failed'; set(p: Partial<U>): void }
export const useUpdate = create<U>((set) => ({ build: 0, newer: null, status: '', set: (p) => set(p) }));

export async function checkUpdate(asked = false) {
  if (!isNative) return;
  const u = useUpdate.getState();
  try {
    const { App } = await import('@capacitor/app');
    const build = +(await App.getInfo()).build || 0;
    const known = await kvGet<Release | null>('update', null);
    u.set({ build, newer: known && known.build > build ? known : null });
    if (!asked && Date.now() - (await kvGet('updateCheckedAt', 0)) < 12 * 3600000) return;
    u.set({ status: 'checking' });
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) });
    const rel = res.ok ? parseRelease(await res.json()) : null;
    if (!rel) { u.set({ status: 'failed' }); return; }
    await kvSet('updateCheckedAt', Date.now()); await kvSet('update', rel);
    u.set({ newer: rel.build > build ? rel : null, status: 'current' });
  } catch { u.set({ status: 'failed' }); }
}
