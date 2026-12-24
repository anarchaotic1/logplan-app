/** Backups: building the file, writing it on a schedule, and restoring it.
 *
 *  An automatic backup is a set of plain JSON files:
 *   - `logplan-<date>-<device>.json`      every record and the settings; one file per day, the last 14 kept
 *   - `logplan-photos-<month>-<device>.json`  the photos added in that month, rewritten only when they change
 *  They go to a folder that outlives the app (Documents/LogPlan on the phone). A second copy of the records alone goes to a
 *  private folder that Android's own backup collects. Both places hide behind `BackupFiles`, so tests run on a plain map. */
import type { LPDB, Photo } from './db';
import type { Rec } from './model';
import { b64, unb64 } from './crypto';
import { mergeRecords } from './merge';
import { observe } from './hlc';
import { isoDate } from './dates';

export interface BackupFiles {
  write(name: string, text: string): Promise<void>;
  read(name: string): Promise<string | null>;
  /** Size in bytes, or null when the file is not there. */
  size(name: string): Promise<number | null>;
  remove(name: string): Promise<void>;
}
export interface PhotoJSON { id: string; createdAt: number; mime: string; buf: string | null; thumb: string | null }
export interface BackupFile { app: 'logplan'; version: number; exportedAt: string; records: number; recs: Rec[]; photos: PhotoJSON[]; settings?: Record<string, unknown> }
export interface BackupState {
  /** When the records were last written and read back correctly. */
  lastOk?: string; records?: number; photos?: number;
  /** Why the last attempt failed, fully or in part. Cleared by the next complete success. */
  error?: string; errorAt?: string;
  /** Names of the daily files this install wrote, oldest first. */
  files: string[];
  /** Photo files this install wrote: month → what was in it. */
  packs: Record<string, string>;
  /** What the data looked like at the last success; unchanged data is not written again the same day. */
  mark?: string;
}
export const BACKUP_VERSION = 7;
export const KEEP_DAYS = 14;
export const INNER_FILE = 'logplan-latest.json';
export const emptyBackupState = (): BackupState => ({ files: [], packs: {} });

const buf64 = (b: ArrayBuffer) => b64(new Uint8Array(b));
const un64 = (s: string) => { const u = unb64(s); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer; };
const bytesOf = (s: string) => new TextEncoder().encode(s).length;
export const monthOfPhoto = (p: Pick<Photo, 'createdAt'>) => isoDate(new Date(p.createdAt)).slice(0, 7);

/** Settings that travel in a backup. The place stays on the device, and a restored phone starts unlocked. */
export function settingsForBackup(s: Record<string, unknown> | null | undefined): Record<string, unknown> | undefined {
  if (!s) return undefined;
  const { place: _p, lock: _l, ...rest } = s; void _p; void _l;
  return rest;
}
async function photoJSON(p: Photo): Promise<PhotoJSON> {
  const full = p.buf || (p.blob ? await p.blob.arrayBuffer() : null);
  return { id: p.id, createdAt: p.createdAt, mime: p.mime || p.blob?.type || 'image/jpeg', buf: full ? buf64(full) : null, thumb: p.thumb ? buf64(p.thumb) : null };
}
/** Everything in one object. `photos` picks which pictures go in (all of them for a hand-made export). */
export async function buildBackup(db: LPDB, photos: boolean | string[] = true): Promise<BackupFile> {
  const recs = await db.rec.toArray();
  const settings = settingsForBackup((await db.kv.get('settings'))?.value as Record<string, unknown> | undefined);
  const pics: PhotoJSON[] = [];
  const ids = photos === true ? ((await db.photos.toCollection().primaryKeys()) as string[]) : photos || [];
  for (const id of ids) { const p = await db.photos.get(id); if (p) pics.push(await photoJSON(p)); }
  return { app: 'logplan', version: BACKUP_VERSION, exportedAt: new Date().toISOString(), records: recs.length, recs, photos: pics, settings };
}

/** Changes whenever a record, a photo or a setting does. */
async function dataMark(db: LPDB): Promise<{ mark: string; records: number }> {
  let newest = '', records = 0;
  await db.rec.each((r) => { records++; if (r.updatedAt > newest) newest = r.updatedAt; });
  const s = settingsForBackup((await db.kv.get('settings'))?.value as Record<string, unknown> | undefined);
  return { mark: `${newest}|${records}|${await db.photos.count()}|${JSON.stringify(s ?? null)}`, records };
}
const why = (e: unknown) => (e instanceof Error && e.message ? e.message : String(e || 'unknown error')).slice(0, 160);

/** One automatic backup. Never throws: the outcome, good or bad, is in the returned state.
 *  An empty database is never backed up, so a fresh install cannot replace a good copy with nothing. */
export async function runBackup(db: LPDB, phone: BackupFiles, inner: BackupFiles | null, prev: BackupState, device: string, now = new Date(), force = false): Promise<BackupState> {
  const st: BackupState = { ...prev, files: [...prev.files], packs: { ...prev.packs } };
  const problems: string[] = [];
  const fail = (msg: string): BackupState => ({ ...st, error: msg, errorAt: now.toISOString() });
  try {
    const { mark, records } = await dataMark(db);
    if (!records) return prev;
    const name = `logplan-${isoDate(now)}-${device}.json`;
    if (!force && !prev.error && prev.mark === mark && prev.files.includes(name) && (await phone.size(name)) != null) return prev;

    // 1. Records and settings. The copy for Android's own backup first: it is in the app's folder, so it works even when shared storage does not.
    const file = await buildBackup(db, []);
    const text = JSON.stringify(file);
    if (inner) try { await inner.write(INNER_FILE, text); } catch (e) { problems.push(`The copy for Android's backup was not written: ${why(e)}`); }
    await phone.write(name, text);
    if ((await phone.read(name)) !== text) throw new Error('The file did not read back the way it was written.');
    st.files = [...st.files.filter((f) => f !== name), name].sort();
    st.lastOk = now.toISOString(); st.records = file.recs.filter((r) => !r.deleted).length; st.mark = mark;
    while (st.files.length > KEEP_DAYS) { const old = st.files.shift()!; await phone.remove(old).catch(() => {}); }

    // 2. Photos, one file per month, only the months that changed or whose file has gone missing.
    const months = new Map<string, string[]>();
    await db.photos.each((p) => { const m = monthOfPhoto(p); (months.get(m) || months.set(m, []).get(m)!).push(p.id); });
    const packName = (m: string) => `logplan-photos-${m}-${device}.json`;
    let saved = 0;
    for (const [m, ids] of [...months].sort()) {
      const sig = ids.sort().join(',');
      try {
        if (st.packs[m] !== sig || (await phone.size(packName(m))) == null) {
          const pics: PhotoJSON[] = [];
          for (const id of ids) { const p = await db.photos.get(id); if (p) pics.push(await photoJSON(p)); }
          const body = JSON.stringify({ app: 'logplan', version: BACKUP_VERSION, exportedAt: now.toISOString(), records: 0, recs: [], photos: pics } satisfies BackupFile);
          await phone.write(packName(m), body);
          if ((await phone.size(packName(m))) !== bytesOf(body)) throw new Error('the file is incomplete');
          st.packs[m] = sig;
        }
        saved += ids.length;
      } catch (e) { delete st.packs[m]; problems.push(`Photos from ${m} were not backed up: ${why(e)}`); }
    }
    for (const m of Object.keys(st.packs)) if (!months.has(m)) { await phone.remove(packName(m)).catch(() => {}); delete st.packs[m]; }
    st.photos = saved;
  } catch (e) { return fail(why(e)); }
  if (problems.length) return { ...st, mark: undefined, error: problems.join(' '), errorAt: now.toISOString() };
  delete st.error; delete st.errorAt;
  return st;
}

/* ---------- restore ---------- */
export interface ImportPlan { exportedAt: string; records: number; fresh: Rec[]; photos: PhotoJSON[]; settings?: Record<string, unknown> }

/** Works out what one or more backup files would add. Nothing is written yet.
 *  Records merge one by one and the later edit wins, so nothing newer on this device is replaced. */
export async function planImport(db: LPDB, files: BackupFile[]): Promise<ImportPlan> {
  let recs: Rec[] = [], settings: ImportPlan['settings'], exportedAt = '', newest = '';
  const photos = new Map<string, PhotoJSON>();
  for (const f of files) {
    if (f?.app !== 'logplan' || !Array.isArray(f.recs)) throw new Error('That is not a Log/Plan backup file.');
    if (f.recs.some((r) => !r || typeof r.id !== 'string' || typeof r.type !== 'string' || typeof r.updatedAt !== 'string')) throw new Error('This backup file is damaged. Nothing was changed.');
    recs = recs.length ? mergeRecords(recs, f.recs).merged : f.recs;
    for (const p of Array.isArray(f.photos) ? f.photos : []) if (p?.id && p.buf) photos.set(p.id, p);
    const at = String(f.exportedAt || '');
    if (f.recs.length && at >= exportedAt) exportedAt = at;
    if (f.settings && at >= newest) { newest = at; settings = f.settings; }
    if (!exportedAt) exportedAt = at;
  }
  const have = new Set((await db.photos.toCollection().primaryKeys()) as string[]);
  return { exportedAt, records: recs.length, fresh: mergeRecords(await db.rec.toArray(), recs).toLocal, photos: [...photos.values()].filter((p) => !have.has(p.id)), settings };
}
/** Writes a plan in one transaction: all of it or none of it. Settings are taken only when this device has none of its own. */
export async function applyImport(db: LPDB, plan: ImportPlan): Promise<{ records: number; photos: number; settings: boolean }> {
  const pics: Photo[] = plan.photos.map((p) => ({ id: p.id, createdAt: p.createdAt, mime: p.mime, buf: un64(p.buf!), thumb: p.thumb ? un64(p.thumb) : undefined }));
  let took = false;
  await db.transaction('rw', db.rec, db.photos, db.kv, async () => {
    await db.rec.bulkPut(plan.fresh);
    await db.photos.bulkPut(pics);
    if (plan.settings && !(await db.kv.get('settings'))) { await db.kv.put({ key: 'settings', value: plan.settings }); took = true; }
  });
  for (const r of plan.fresh) observe(r.updatedAt); // later edits here must sort after what was restored
  return { records: plan.fresh.length, photos: pics.length, settings: took };
}

export class MemoryFiles implements BackupFiles {
  files = new Map<string, string>(); writes: string[] = [];
  async write(name: string, text: string) { this.writes.push(name); this.files.set(name, text); }
  async read(name: string) { return this.files.get(name) ?? null; }
  async size(name: string) { const t = this.files.get(name); return t == null ? null : bytesOf(t); }
  async remove(name: string) { this.files.delete(name); }
}
