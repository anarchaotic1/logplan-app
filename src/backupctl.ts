/** App side of automatic backups: where the files go on the phone, when a backup runs, and what the screens show. */
import { create } from 'zustand';
import { db, kvGet, kvSet, onDirty } from './lib/db';
import { applyImport, emptyBackupState, INNER_FILE, planImport, runBackup, type BackupFile, type BackupFiles, type BackupState } from './lib/backup';
import { isNative } from './lib/native';
import { useApp } from './store';

/** The records copy Android brought back after a reinstall, set aside so new backups cannot replace it before it is restored. */
const RETURNED = 'logplan-returned.json';
export const PHONE_FOLDER = 'Documents/LogPlan';

interface B {
  state: BackupState; busy: boolean;
  /** When Android last collected the private copy for the phone's own backup ('' = not yet, or unknown). */
  android: string;
  /** A backup that came back with a reinstall and has not been restored yet. */
  offer: { exportedAt: string; records: number } | null; offerHidden: boolean;
  set(p: Partial<B>): void;
}
export const useBackup = create<B>((set) => ({ state: emptyBackupState(), busy: false, android: '', offer: null, offerHidden: false, set: (p) => set(p) }));

async function folder(directory: 'DOCUMENTS' | 'DATA', dir: string): Promise<BackupFiles> {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const where = directory === 'DOCUMENTS' ? Directory.Documents : Directory.Data;
  const at = (name: string) => ({ path: `${dir}/${name}`, directory: where });
  const files: BackupFiles = {
    // Written beside the old copy and then swapped in, so an interrupted write never costs the last good file.
    async write(name, text) {
      const part = `${name}.part`;
      await Filesystem.writeFile({ ...at(part), data: text, encoding: Encoding.UTF8, recursive: true });
      try { await Filesystem.rename({ from: at(part).path, to: at(name).path, directory: where, toDirectory: where }); }
      catch { await files.remove(name); await Filesystem.rename({ from: at(part).path, to: at(name).path, directory: where, toDirectory: where }); }
    },
    async read(name) { try { const r = await Filesystem.readFile({ ...at(name), encoding: Encoding.UTF8 }); return typeof r.data === 'string' ? r.data : await r.data.text(); } catch { return null; } },
    async size(name) { try { return (await Filesystem.stat(at(name))).size; } catch { return null; } },
    async remove(name) { try { await Filesystem.deleteFile(at(name)); } catch { /* not there */ } },
  };
  return files;
}
const phoneFiles = () => folder('DOCUMENTS', 'LogPlan');
const innerFiles = () => folder('DATA', 'backup');

let running: Promise<void> | null = null;
/** Backs up now. Calls that arrive while one is running share its result. */
export function backupNow(force = false): Promise<void> {
  if (!isNative) return Promise.resolve();
  if (running) return running;
  running = (async () => {
    const b = useBackup.getState();
    b.set({ busy: true });
    try {
      const prev = await kvGet<BackupState>('backup', emptyBackupState());
      const next = await runBackup(db, await phoneFiles(), await innerFiles(), prev, (await kvGet('node', 'phone')).slice(0, 4), new Date(), force);
      if (next !== prev) await kvSet('backup', next);
      b.set({ state: next });
    } catch (e) { b.set({ state: { ...useBackup.getState().state, error: e instanceof Error ? e.message : 'Backup failed.', errorAt: new Date().toISOString() } }); }
    finally { b.set({ busy: false }); }
  })().finally(() => { running = null; });
  return running;
}
/** True when backups should be working but the newest good one is missing or more than three days old. */
export const backupStale = (s: BackupState, now = Date.now()) => !!s.error && (!s.lastOk || now - Date.parse(s.lastOk) > 3 * 86400000);

async function findReturned() {
  const inner = await innerFiles();
  const parse = (t: string | null) => { try { const f = JSON.parse(t || '') as BackupFile; return Array.isArray(f.recs) && f.recs.length ? f : null; } catch { return null; } };
  let kept = parse(await inner.read(RETURNED));
  if (!(await db.rec.count())) {
    const text = await inner.read(INNER_FILE), latest = parse(text);
    if (latest && (!kept || latest.recs.length >= kept.recs.length)) { await inner.write(RETURNED, text!); kept = latest; }
  }
  useBackup.getState().set({ offer: kept && { exportedAt: kept.exportedAt, records: kept.recs.filter((r) => !r.deleted).length }, offerHidden: await kvGet('restoreHidden', false) });
}
export async function restoreReturned(): Promise<string> {
  const inner = await innerFiles();
  const text = await inner.read(RETURNED);
  if (!text) throw new Error('That backup is no longer on this phone.');
  const done = await applyImport(db, await planImport(db, [JSON.parse(text) as BackupFile]));
  if (done.settings) await useApp.getState().load();
  await inner.remove(RETURNED);
  useBackup.getState().set({ offer: null });
  return `Restored ${done.records} records.`;
}
export async function hideRestoreOffer() { await kvSet('restoreHidden', true); useBackup.getState().set({ offerHidden: true }); }

/** Called once at startup. A backup runs shortly after start, 30 seconds after the last change, and when the app goes to the background. */
export async function initBackup() {
  if (!isNative) return;
  useBackup.getState().set({ state: await kvGet<BackupState>('backup', emptyBackupState()) });
  await findReturned().catch((e) => console.error('restore check', e));
  void folder('DATA', '.').then((f) => f.read('android-backup.txt')).then((t) => useBackup.getState().set({ android: t?.trim() || '' }));
  let t: ReturnType<typeof setTimeout>, changed = false;
  const soon = (ms: number) => { clearTimeout(t); t = setTimeout(() => { changed = false; void backupNow(); }, ms); };
  onDirty(() => { changed = true; soon(30000); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (changed) soon(0); } else soon(5000); });
  soon(5000);
}
