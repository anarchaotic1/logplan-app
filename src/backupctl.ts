/** App side of automatic backups: where the files go on the phone, when a backup runs, and what the screens show. */
import { create } from 'zustand';
import { db, kvGet, kvSet, onDirty } from './lib/db';
import { applyImport, asSource, emptyBackupState, INNER_FILE, INTERRUPTED, joinBackups, missingPhotos, planImport, runBackup, type BackupFile, type BackupFiles, type BackupState } from './lib/backup';
import { isNative, onPause } from './lib/native';
import { useApp } from './store';

/** The records copy Android brought back after a reinstall, set aside so new backups cannot replace it before it is restored. */
const RETURNED = 'logplan-returned.json';
export const PHONE_FOLDER = 'Documents/LogPlan';

interface B {
  state: BackupState; busy: boolean; restoring: boolean;
  /** The app has finished looking for a copy that came back with a reinstall. */
  looked: boolean;
  /** When Android last asked for the private copy for the phone's own backup ('' = not yet, or unknown). */
  android: string;
  /** A backup that came back with a reinstall and has not been restored yet. */
  offer: { exportedAt: string; records: number } | null; offerHidden: boolean;
  set(p: Partial<B>): void;
}
export const useBackup = create<B>((set) => ({ state: emptyBackupState(), busy: false, restoring: false, looked: false, android: '', offer: null, offerHidden: false, set: (p) => set(p) }));

const NOT_THERE = 'OS-PLUG-FILE-0008';
async function folder(where: 'documents' | 'private', dir: string): Promise<BackupFiles> {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const directory = where === 'documents' ? Directory.Documents : Directory.Data;
  const at = (name: string) => ({ path: `${dir}/${name}`, directory });
  const text = async (name: string) => {
    try { const r = await Filesystem.readFile({ ...at(name), encoding: Encoding.UTF8 }); return typeof r.data === 'string' ? r.data : await r.data.text(); }
    catch (e) { if ((e as { code?: string }).code === NOT_THERE) return null; throw e; }
  };
  return {
    // Written beside the old copy and then swapped in. The swap itself removes the old copy a moment before the new one takes its
    // name; if Android stops the app right there, `read` finds the finished `.part` file.
    async write(name, body) {
      const part = `${name}.part`;
      await Filesystem.writeFile({ ...at(part), data: body, encoding: Encoding.UTF8, recursive: true });
      try { await Filesystem.rename({ from: at(part).path, to: at(name).path, directory, toDirectory: directory }); }
      catch (e) { await Filesystem.deleteFile(at(part)).catch(() => {}); throw e; }
    },
    async read(name) {
      const t = await text(name);
      if (t != null) return t;
      const part = await text(`${name}.part`);
      try { if (part) { JSON.parse(part); return part; } } catch { /* half-written: not a backup */ }
      return null;
    },
    async size(name) { try { return (await Filesystem.stat(at(name))).size; } catch { return null; } },
    async remove(name) { try { await Filesystem.deleteFile(at(name)); } catch { /* not there */ } },
  };
}
const innerFiles = () => folder('private', 'backup');
/** Android 11 and newer always say yes. Older versions ask the user, and only when they pressed "Back up now". */
async function phoneFiles(ask: boolean): Promise<BackupFiles | null> {
  const { Filesystem } = await import('@capacitor/filesystem');
  let p = (await Filesystem.checkPermissions()).publicStorage;
  if (p !== 'granted' && ask) p = (await Filesystem.requestPermissions()).publicStorage;
  return p === 'granted' ? folder('documents', 'LogPlan') : null;
}

let running: Promise<void> | null = null;
/** Set when the copy that came back with a reinstall could not be set aside: until that works, the private copy is left alone. */
let innerHeld = '';
/** Backs up now. Calls that arrive while one is running share its result. */
export function backupNow(asked = false): Promise<void> {
  if (!isNative) return Promise.resolve();
  if (running) return running;
  running = (async () => {
    const b = useBackup.getState();
    b.set({ busy: true });
    try {
      if (innerHeld) await findReturned();
      const prev = await kvGet<BackupState>('backup', emptyBackupState());
      let next = await runBackup(db, prev, { phone: await phoneFiles(asked), inner: innerHeld ? null : await innerFiles(), device: await kvGet('node', 'phone'), force: asked, save: (s) => kvSet('backup', s) });
      if (innerHeld) next = { ...next, error: [innerHeld, next.error].filter(Boolean).join(' '), errorAt: new Date().toISOString() };
      if (next !== prev) await kvSet('backup', next);
      b.set({ state: next });
    } catch (e) { b.set({ state: { ...useBackup.getState().state, error: e instanceof Error ? e.message : 'Backup failed.', errorAt: new Date().toISOString() } }); }
    finally { b.set({ busy: false }); }
  })().finally(() => { running = null; });
  return running;
}
/** True when backups have been failing, in full or for the photos, for more than three days or from the start. */
export const backupStale = (s: BackupState, now = Date.now()) => !!s.error && (!s.allOk || now - Date.parse(s.allOk) > 3 * 86400000);

async function findReturned() {
  const read = async (name: string) => {
    const t = await inner.read(name);
    try { const f = JSON.parse(t || '') as BackupFile; return Array.isArray(f.recs) && f.recs.length ? f : null; } catch { return null; }
  };
  const inner = await innerFiles();
  try {
    let kept = await read(RETURNED);
    if (!(await db.rec.count())) {
      const latest = await read(INNER_FILE);
      if (latest) { kept = kept ? joinBackups(kept, latest) : latest; await inner.write(RETURNED, JSON.stringify(kept)); }
    }
    innerHeld = '';
    useBackup.getState().set({ offer: kept && { exportedAt: kept.exportedAt, records: kept.recs.filter((r) => !r.deleted).length }, offerHidden: await kvGet('restoreHidden', false) });
  } catch (e) { innerHeld = `A backup that came back with this install could not be set aside, so it is being left untouched: ${e instanceof Error ? e.message : 'unknown error'}.`; }
}
/** Restores the copy that came back with a reinstall. It has no photos, so the message says where those are. */
export async function restoreReturned() {
  const { say, open } = useApp.getState();
  if (useBackup.getState().restoring) return;
  useBackup.getState().set({ restoring: true });
  try {
    const inner = await innerFiles();
    const text = await inner.read(RETURNED);
    if (!text) throw new Error('That backup is no longer on this phone.');
    const done = await applyImport(db, await planImport(db, [asSource(JSON.parse(text))]));
    if (done.settings) await useApp.getState().load();
    await inner.remove(RETURNED);
    useBackup.getState().set({ offer: null });
    const n = await missingPhotos(db);
    if (n) say(`Restored ${done.records} records. ${n} photo${n === 1 ? ' is' : 's are'} in ${PHONE_FOLDER}.`, { label: 'Add them', run: () => open('settings') });
    else say(`Restored ${done.records} records.`);
  } catch (e) { say(e instanceof Error ? e.message : 'Restore failed.'); }
  finally { useBackup.getState().set({ restoring: false }); }
}
/** After restoring from files: a returned copy that would add nothing any more is not offered again. */
export async function settleOffer() {
  if (!useBackup.getState().offer) return;
  try {
    const inner = await innerFiles(), text = await inner.read(RETURNED);
    if (text && (await planImport(db, [asSource(JSON.parse(text))])).fresh) return;
    if (text) await inner.remove(RETURNED);
    useBackup.getState().set({ offer: null });
  } catch { /* the offer stays */ }
}
export async function hideRestoreOffer() { await kvSet('restoreHidden', true); useBackup.getState().set({ offerHidden: true }); }

/** Called once at startup. A backup runs shortly after start, 30 seconds after the last change, and when the app goes to the background. */
export async function initBackup() {
  if (!isNative) return;
  const saved = await kvGet<BackupState>('backup', emptyBackupState());
  if (saved.started) { const { started, ...rest } = saved; const cut = { ...rest, error: INTERRUPTED, errorAt: started }; await kvSet('backup', cut); useBackup.getState().set({ state: cut }); }
  else useBackup.getState().set({ state: saved });
  await findReturned();
  useBackup.getState().set({ looked: true });
  void folder('private', '.').then((f) => f.read('android-backup.txt')).then((t) => useBackup.getState().set({ android: t?.trim() || '' })).catch(() => {});
  let t: ReturnType<typeof setTimeout>, changed = false;
  const soon = (ms: number) => { clearTimeout(t); t = setTimeout(() => { changed = false; void backupNow(); }, ms); };
  // Leaving the app: save at once, not on a timer, because Android slows timers down in the background. A run already under way may have
  // read the records before the last change, so wait for it and run again.
  let leaving = false;
  const leave = async () => {
    if (leaving) return;
    leaving = true;
    try { do { clearTimeout(t); if (running) await running; changed = false; await backupNow(); } while (changed && document.hidden); } finally { leaving = false; }
  };
  onDirty(() => { changed = true; if (document.hidden) void leave(); else soon(30000); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(5000); else if (changed) void leave(); });
  onPause(() => { if (changed) void leave(); });
  soon(5000);
}
