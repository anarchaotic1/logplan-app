/** Backups: building the files, writing them on a schedule, and restoring them.
 *
 *  An automatic backup is a set of plain JSON files:
 *   - `logplan-<date>-<device>.json`          every record and the settings; one file per day, the last 14 kept
 *   - `logplan-photos-<device>-<number>.json`  the photos, about 6 MB to a file, so one write stays small. A photo deleted in the app
 *                                              stays in its file for 14 more days, like the records do.
 *  They go to a folder that outlives the app (Documents/LogPlan on the phone). A second copy of the records alone goes to a
 *  private folder that Android's own backup collects. Both places hide behind `BackupFiles`, so tests run on a plain map. */
import { announceChange, type LPDB, type Photo } from './db';
import type { Journal, Meal, Rec } from './model';
import { b64, unb64 } from './crypto';
import { mergeRecords } from './merge';
import { observe } from './hlc';
import { isoDate } from './dates';
import { photoSize } from './photos';

export interface BackupFiles {
  write(name: string, text: string): Promise<void>;
  /** The text, or null only when the file is not there. Any other problem throws. */
  read(name: string): Promise<string | null>;
  /** Size in bytes, or null when the file is not there or not ours to see. */
  size(name: string): Promise<number | null>;
  remove(name: string): Promise<void>;
}
export interface PhotoJSON { id: string; createdAt: number; mime: string; buf: string | null; thumb: string | null }
export interface BackupFile { app: 'logplan'; version: number; exportedAt: string; records: number; recs: Rec[]; photos: PhotoJSON[]; settings?: Record<string, unknown> }
interface Pack { ids: string[]; bytes: number; /** When one of its photos was first seen deleted in the app. */ gone?: string }
export interface BackupState {
  /** When the records were last written and read back correctly. */
  lastOk?: string; records?: number; photos?: number;
  /** When records and photos both were. */
  allOk?: string;
  /** Why the last attempt failed, fully or in part. Cleared by the next complete success. */
  error?: string; errorAt?: string;
  /** Set while a run is under way, so a run that Android cut short shows up as a failure. */
  started?: string;
  /** The part of the file names that belongs to this install. */
  device?: string;
  /** Names of the daily files this install wrote, oldest first. */
  files: string[];
  packs: Record<string, Pack>;
  /** What the data looked like at the last success; unchanged data is not written again the same day. */
  mark?: string;
}
export const BACKUP_VERSION = 7;
export const KEEP_DAYS = 14;
export const PACK_BYTES = 6e6;
export const INNER_FILE = 'logplan-latest.json';
export const INTERRUPTED = 'It stopped before it finished.';
export const emptyBackupState = (): BackupState => ({ files: [], packs: {} });

const buf64 = (b: ArrayBuffer) => b64(new Uint8Array(b));
const un64 = (s: string) => { const u = unb64(s); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer; };
const bytesOf = (s: string) => new TextEncoder().encode(s).length;
const why = (e: unknown) => (e instanceof Error && e.message ? e.message : String(e || 'unknown error')).slice(0, 160);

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
async function photosJSON(db: LPDB, ids: string[]): Promise<PhotoJSON[]> {
  const out: PhotoJSON[] = [];
  for (const id of ids) { const p = await db.photos.get(id); if (p) out.push(await photoJSON(p)); }
  return out;
}
/** Records and settings, with all photos (a hand-made export) or none. */
export async function buildBackup(db: LPDB, photos = true, now = new Date()): Promise<BackupFile> {
  const recs = await db.rec.toArray();
  const settings = settingsForBackup((await db.kv.get('settings'))?.value as Record<string, unknown> | undefined);
  return { app: 'logplan', version: BACKUP_VERSION, exportedAt: now.toISOString(), records: recs.length, recs, photos: photos ? await photosJSON(db, (await db.photos.toCollection().primaryKeys()) as string[]) : [], settings };
}

/** Changes whenever a record, a photo or a setting does. Order-independent, so it only needs one pass. */
async function dataMark(db: LPDB): Promise<{ mark: string; records: number }> {
  let sum = 0, records = 0;
  await db.rec.each((r) => { records++; let h = 2166136261; const s = r.id + r.updatedAt; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); sum = (sum + (h >>> 0)) % Number.MAX_SAFE_INTEGER; });
  const s = settingsForBackup((await db.kv.get('settings'))?.value as Record<string, unknown> | undefined);
  return { mark: `${sum}|${records}|${await db.photos.count()}|${JSON.stringify(s ?? null)}`, records };
}

export interface RunOptions {
  /** Shared storage, or null when Android has not given access to it. */
  phone: BackupFiles | null;
  /** The private copy for Android's own backup, or null when it must not be touched. */
  inner: BackupFiles | null;
  device: string; now?: Date; force?: boolean;
  /** Called after every finished step, so a run that is cut short keeps what it did. */
  save?: (s: BackupState) => Promise<void>;
}
/** One automatic backup. Never throws: the outcome, good or bad, is in the returned state.
 *  An empty database is never backed up, so a fresh install cannot replace a good copy with nothing. */
export async function runBackup(db: LPDB, prev: BackupState, { phone, inner, device, now = new Date(), force = false, save = async () => {} }: RunOptions): Promise<BackupState> {
  const at = now.toISOString();
  const st: BackupState = { ...prev, files: [...prev.files], packs: { ...prev.packs }, device: prev.device || device };
  const problems: string[] = [];
  const end = async (error?: string): Promise<BackupState> => {
    delete st.started;
    if (error) { st.error = error; st.errorAt = at; delete st.mark; } else { delete st.error; delete st.errorAt; st.allOk = at; }
    return st;
  };
  try {
    const { mark, records } = await dataMark(db);
    if (!records) return prev;
    const daily = () => `logplan-${isoDate(now)}-${st.device}.json`;
    if (!force && !prev.error && !prev.started && prev.mark === mark && prev.files.includes(daily()) && phone && (await phone.size(daily())) != null) return prev;
    await save({ ...st, started: at });

    // 1. Records and settings. The copy for Android's own backup first: it is in the app's folder, so it works even when shared storage does not.
    const file = await buildBackup(db, false, now);
    const text = JSON.stringify(file);
    if (inner) try { await inner.write(INNER_FILE, text); } catch (e) { problems.push(`The copy for Android's backup was not written: ${why(e)}.`); }
    if (!phone) return end('Log/Plan is not allowed to write to Documents yet. Tap "Back up now" and allow it.');
    const put = async () => { await phone.write(daily(), text); if ((await phone.read(daily())) !== text) throw new Error('The file did not read back the way it was written.'); };
    try { await put(); } catch (first) {
      // A file of that name may belong to an earlier install, which Android does not let this one replace. Try once under a new name.
      const old = { device: st.device, files: st.files, packs: st.packs };
      Object.assign(st, { device: `${device}${Math.floor(now.getTime() / 1000).toString(36).slice(-4)}`, files: [], packs: {} });
      try { await put(); } catch { Object.assign(st, old); throw first; }
    }
    const name = daily();
    st.files = [...st.files.filter((f) => f !== name), name].sort();
    st.lastOk = at; st.records = file.recs.filter((r) => !r.deleted).length;
    while (st.files.length > KEEP_DAYS) { const old = st.files.find((f) => f !== name)!; st.files = st.files.filter((f) => f !== old); await phone.remove(old).catch(() => {}); }
    await save({ ...st, started: at });

    // 2. Photos. Files are only added to until they are full; what is already in them is left alone.
    const sizes = new Map<string, number>();
    await db.photos.each((p) => { sizes.set(p.id, photoSize(p)); });
    const packed = new Set(Object.values(st.packs).flatMap((p) => p.ids));
    const todo = [...sizes.keys()].filter((id) => !packed.has(id)).sort();
    const weight = (ids: string[]) => ids.reduce((n, id) => n + (sizes.get(id) || 0), 0);
    const writePack = async (packName: string, ids: string[]) => {
      try {
        const body = JSON.stringify({ app: 'logplan', version: BACKUP_VERSION, exportedAt: at, records: 0, recs: [], photos: await photosJSON(db, ids) } satisfies BackupFile);
        await phone.write(packName, body);
        const bytes = bytesOf(body);
        if ((await phone.size(packName)) !== bytes) throw new Error('the file is incomplete');
        st.packs[packName] = { ids, bytes };
        await save({ ...st, started: at });
        return true;
      } catch (e) { problems.push(`${ids.length} photo${ids.length === 1 ? ' was' : 's were'} not backed up: ${why(e)}.`); return false; }
    };
    let open: string | undefined;
    for (const [packName, pack] of Object.entries(st.packs)) {
      const here = pack.ids.filter((id) => sizes.has(id)), whole = (await phone.size(packName)) === pack.bytes;
      if (here.length === pack.ids.length) { if (pack.gone) st.packs[packName] = { ids: pack.ids, bytes: pack.bytes }; }
      else if (!pack.gone) st.packs[packName] = { ...pack, gone: at };
      const expired = !!pack.gone && here.length < pack.ids.length && now.getTime() - Date.parse(pack.gone) > KEEP_DAYS * 86400000;
      if (!here.length && (expired || !whole)) { await phone.remove(packName).catch(() => {}); delete st.packs[packName]; continue; }
      if (expired || !whole) { if (!(await writePack(packName, here))) continue; }
      if (!st.packs[packName].gone && weight(here) < PACK_BYTES * 0.8) open = packName;
    }
    while (todo.length) {
      const base: string[] = open ? st.packs[open].ids : [];
      const add = [todo.shift()!];
      while (todo.length && weight([...base, ...add, todo[0]]) <= PACK_BYTES) add.push(todo.shift()!);
      let packName = open;
      for (let i = 1; !packName; i++) { const n = `logplan-photos-${st.device}-${String(i).padStart(3, '0')}.json`; if (!st.packs[n]) packName = n; }
      open = undefined;
      if (!(await writePack(packName, [...base, ...add]))) break; // the rest would most likely fail the same way; next run tries again
    }
    const safe = new Set(Object.values(st.packs).flatMap((p) => p.ids));
    st.photos = [...sizes.keys()].filter((id) => safe.has(id)).length;
    st.mark = mark;
    return end(problems.length ? problems.join(' ') : undefined);
  } catch (e) { return end(why(e)); }
}
/** Combines two record copies: the later edit of each record wins, so nothing either copy holds is lost. */
export function joinBackups(a: BackupFile, b: BackupFile): BackupFile {
  const [old, neu] = a.exportedAt <= b.exportedAt ? [a, b] : [b, a];
  const recs = mergeRecords(old.recs, neu.recs).merged;
  return { ...neu, recs, records: recs.length, settings: neu.settings || old.settings };
}

/* ---------- restore ---------- */
/** A chosen file. It is read when needed and let go of again, so many photo files never sit in memory together. */
export interface Source { name: string; load(): Promise<unknown> }
export interface ImportPlan { exportedAt: string; records: number; fresh: number; photos: number; recs: Rec[]; photoFiles: Source[]; settings?: Record<string, unknown> }
export const asSource = (f: unknown, name = 'backup'): Source => ({ name, load: async () => f });

function check(f: unknown, name: string): BackupFile {
  const o = f as BackupFile | null;
  if (o?.app !== 'logplan' || !Array.isArray(o.recs)) throw new Error(`${name} is not a Log/Plan backup file.`);
  if (o.recs.some((r) => !r || typeof r.id !== 'string' || typeof r.type !== 'string' || typeof r.updatedAt !== 'string')) throw new Error(`${name} is damaged. Nothing was changed.`);
  return o;
}
const usable = (f: BackupFile) => (Array.isArray(f.photos) ? f.photos : []).filter((p) => p && typeof p.id === 'string' && p.buf);

/** Reads every chosen file once and works out what they would add. Nothing is written yet. */
export async function planImport(db: LPDB, sources: Source[]): Promise<ImportPlan> {
  let recs: Rec[] = [], settings: ImportPlan['settings'], exportedAt = '', newest = '', any = '';
  const have = new Set((await db.photos.toCollection().primaryKeys()) as string[]), add = new Set<string>(), photoFiles: Source[] = [];
  for (const s of sources) {
    const f = check(await s.load(), s.name), at = String(f.exportedAt || '');
    if (f.recs.length) { recs = recs.length ? mergeRecords(recs, f.recs).merged : f.recs; if (at > exportedAt) exportedAt = at; }
    if (f.settings && at >= newest) { newest = at; settings = f.settings; }
    if (at > any) any = at;
    const fresh = usable(f).filter((p) => !have.has(p.id));
    if (fresh.length) { fresh.forEach((p) => add.add(p.id)); photoFiles.push(s); }
  }
  return { exportedAt: exportedAt || any, records: recs.length, fresh: mergeRecords(await db.rec.toArray(), recs).toLocal.length, photos: add.size, recs, photoFiles, settings };
}
/** Photos go in first, file by file, then all records in one transaction, so a restore that is cut short shows nothing half-done and
 *  can simply be run again. Records are compared at the moment of writing: whatever is newer on this device stays.
 *  Settings are taken only when this device has none of its own. */
export async function applyImport(db: LPDB, plan: ImportPlan): Promise<{ records: number; photos: number; settings: boolean }> {
  let photos = 0, took = false, fresh: Rec[] = [];
  for (const s of plan.photoFiles) {
    const pics: Photo[] = usable(check(await s.load(), s.name)).map((p) => ({ id: p.id, createdAt: p.createdAt, mime: p.mime, buf: un64(p.buf!), thumb: p.thumb ? un64(p.thumb) : undefined }));
    await db.transaction('rw', db.photos, async () => {
      const have = new Set((await db.photos.toCollection().primaryKeys()) as string[]);
      const add = pics.filter((p) => !have.has(p.id));
      await db.photos.bulkPut(add); photos += add.length;
    });
  }
  await db.transaction('rw', db.rec, db.kv, async () => {
    fresh = mergeRecords(await db.rec.toArray(), plan.recs).toLocal;
    await db.rec.bulkPut(fresh);
    if (plan.settings && !(await db.kv.get('settings'))) { await db.kv.put({ key: 'settings', value: plan.settings }); took = true; }
  });
  for (const r of fresh) observe(r.updatedAt); // later edits here must sort after what was restored
  announceChange(); // reminders are planned again, and the restored data is backed up from here
  return { records: fresh.length, photos, settings: took };
}
/** Photos that meals or journal pages point to but this device does not have. */
export async function missingPhotos(db: LPDB): Promise<number> {
  const have = new Set((await db.photos.toCollection().primaryKeys()) as string[]); let n = 0;
  await db.rec.where('type').anyOf('meal', 'journal').each((r) => { if (!r.deleted) for (const id of (r as Meal | Journal).photos || []) if (!have.has(id)) n++; });
  return n;
}

export class MemoryFiles implements BackupFiles {
  files = new Map<string, string>(); writes: string[] = [];
  async write(name: string, text: string) { this.writes.push(name); this.files.set(name, text); }
  async read(name: string) { return this.files.get(name) ?? null; }
  async size(name: string) { const t = this.files.get(name); return t == null ? null : bytesOf(t); }
  async remove(name: string) { this.files.delete(name); }
}
