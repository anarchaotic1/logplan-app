/** Encrypted, local-first sync. The remote is a dumb file store (Google Drive appDataFolder in production,
 *  an in-memory map in tests). Layout: one small `manifest.json` plus one encrypted file per month of dated
 *  records (`m-2026-11.json`) and one for undated records (`core.json`). A sync only downloads the files
 *  whose stamp changed, merges per record (latest HLC stamp wins, deletes are tombstones), and uploads
 *  only files that gained something. Running it again changes nothing; two devices converge. */
import type { LPDB } from './db';
import type { Journal, Meal, Rec } from './model';
import { photoSize } from './photos';
import { bucketOf, newer, pruneTombstones } from './merge';
import { b64, decryptJSON, encryptJSON, KDF_ITERATIONS, makeKeyCheck, randomBytes, unb64, verifyKey, type Envelope } from './crypto';
import { observe } from './hlc';

export interface RemoteStore {
  list(): Promise<string[]>;
  read(name: string): Promise<string | null>;
  write(name: string, body: string): Promise<void>;
  remove?(name: string): Promise<void>;
}
export interface Manifest {
  v: 1; app: 'logplan';
  kdf: { name: 'PBKDF2-SHA256'; iterations: number; salt: string };
  keyCheck: Envelope;
  buckets: Record<string, { stamp: string; count: number }>;
}
export interface SyncState { buckets: Record<string, { remote: string; local: string }>; lastSync?: string }
export interface SyncResult { pulled: number; pushed: number; filesRead: number; filesWritten: number }
export class WrongKeyError extends Error { constructor() { super('That passphrase does not match the data in your Drive.'); } }

const MANIFEST = 'manifest.json';
const fileOf = (bucket: string) => `${bucket}.json`;
/** Local change detector: changes with any edit, insert, delete or move, in whatever order the records come. */
const localMark = (recs: Rec[]) => {
  let sum = 0;
  for (const r of recs) { let h = 2166136261; const s = `${r.id}|${r.updatedAt}`; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); sum = (sum + (h >>> 0)) % Number.MAX_SAFE_INTEGER; }
  return `${sum}|${recs.length}`;
};
/** Remote change detector: a fresh random revision per upload. (The newest record stamp is not enough: an upload
 *  that adds an older record leaves it unchanged, and another device would miss the change.) */
const newRev = () => b64(randomBytes(9));

export async function readManifest(remote: RemoteStore): Promise<Manifest | null> {
  const raw = await remote.read(MANIFEST);
  if (!raw) return null;
  const m = JSON.parse(raw) as Manifest;
  if (m.app !== 'logplan' || m.v !== 1) throw new Error('The sync folder holds data in an unknown format.');
  return m;
}
/** First device: creates the manifest with a fresh salt. Returns the salt to derive the key with. */
export function newSalt(): string { return b64(randomBytes(16)); }
export const saltBytes = (m: Pick<Manifest, 'kdf'>) => unb64(m.kdf.salt);

export async function syncOnce(db: LPDB, remote: RemoteStore, key: CryptoKey, salt: string, state: SyncState = { buckets: {} }): Promise<{ result: SyncResult; state: SyncState }> {
  const found = await readManifest(remote);
  if (found && !(await verifyKey(key, found.keyCheck))) throw new WrongKeyError();
  const manifest: Manifest = found ?? { v: 1, app: 'logplan', kdf: { name: 'PBKDF2-SHA256', iterations: KDF_ITERATIONS, salt }, keyCheck: await makeKeyCheck(key), buckets: {} };
  let manifestDirty = !found;

  const local = new Map<string, Rec[]>(), here = new Map<string, Rec>();
  await db.rec.each((r) => { const b = bucketOf(r); (local.get(b) || local.set(b, []).get(b)!).push(r); here.set(r.id, r); });
  const result: SyncResult = { pulled: 0, pushed: 0, filesRead: 0, filesWritten: 0 };
  const next: SyncState = { buckets: { ...state.buckets } };
  const stampOf = (name: string) => manifest.buckets[name]?.stamp || '';

  // Only files that changed on either side since the last sync are read.
  const changed = [...new Set([...local.keys(), ...Object.keys(manifest.buckets), ...Object.keys(state.buckets)])].sort().filter((name) => {
    const seen = state.buckets[name];
    return !(seen && seen.local === localMark(local.get(name) || []) && seen.remote === stampOf(name));
  });
  const theirs = new Map<string, Rec[]>();
  for (const name of changed) {
    const raw = stampOf(name) ? await remote.read(fileOf(name)) : null;
    if (!raw) continue;
    theirs.set(name, (await decryptJSON<{ recs: Rec[] }>(key, JSON.parse(raw) as Envelope, name)).recs);
    result.filesRead++;
  }

  // One winner per record across all files. A record that moved to another month is in one file as it was and in another as it is
  // now; merged file by file, the old version would come back.
  const best = new Map<string, Rec>(here);
  for (const recs of theirs.values()) for (const r of recs) { const cur = best.get(r.id); best.set(r.id, cur ? newer(cur, r) : r); }
  const wanted = new Map<string, Rec[]>();
  for (const r of best.values()) { const b = bucketOf(r); (wanted.get(b) || wanted.set(b, []).get(b)!).push(r); }

  const toLocal = [...best.values()].filter((r) => { const l = here.get(r.id); return !l || r.updatedAt > l.updatedAt; });
  if (toLocal.length) {
    toLocal.forEach((r) => observe(r.updatedAt));
    // Compared again at the moment of writing: whatever was edited here while the files were being read stays.
    await db.transaction('rw', db.rec, async () => {
      const now = await db.rec.bulkGet(toLocal.map((r) => r.id));
      const put = toLocal.filter((r, i) => { const l = now[i]; return !l || r.updatedAt > l.updatedAt; });
      await db.rec.bulkPut(put);
      result.pulled = put.length;
    });
  }
  for (const name of changed) {
    const all = (wanted.get(name) || []).sort((a, b) => (a.id < b.id ? -1 : 1)), keep = pruneTombstones(all);
    if (keep.length < all.length) { const kept = new Set(keep.map((r) => r.id)); await db.rec.bulkDelete(all.filter((r) => !kept.has(r.id)).map((r) => r.id)); } // expired tombstones
    const before = new Map(pruneTombstones(theirs.get(name) || []).map((r) => [r.id, r.updatedAt])), ids = new Set(keep.map((r) => r.id));
    const fresh = keep.filter((r) => before.get(r.id) !== r.updatedAt).length;
    const left = [...before.keys()].some((id) => !ids.has(id)); // moved to another month
    if (fresh || left || (!stampOf(name) && keep.length)) {
      await remote.write(fileOf(name), JSON.stringify(await encryptJSON(key, { recs: keep }, name)));
      manifest.buckets[name] = { stamp: newRev(), count: keep.length };
      manifestDirty = true;
      result.pushed += fresh; result.filesWritten++;
    }
    next.buckets[name] = { remote: stampOf(name), local: localMark(keep) };
  }
  if (manifestDirty) await remote.write(MANIFEST, JSON.stringify(manifest));
  next.lastSync = new Date().toISOString();
  return { result, state: next };
}

export class MemoryStore implements RemoteStore {
  files = new Map<string, string>(); reads = 0; writes = 0;
  async list() { return [...this.files.keys()]; }
  async read(name: string) { this.reads++; return this.files.get(name) ?? null; }
  async write(name: string, body: string) { this.writes++; this.files.set(name, body); }
  async remove(name: string) { this.files.delete(name); }
}

/** Google Drive appDataFolder: a hidden per-app folder the user cannot browse and other apps cannot read. */
export class DriveStore implements RemoteStore {
  private ids = new Map<string, string>();
  private listed = false;
  /** `expired` is told when Google no longer accepts a token, so the next `token()` can fetch another one. */
  constructor(private token: () => Promise<string>, private expired?: (token: string) => Promise<void>) {}
  private async call(url: string, init: RequestInit = {}, again = true): Promise<Response> {
    const token = await this.token();
    const res = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
    if (res.status === 401) {
      await this.expired?.(token);
      if (again && this.expired) return this.call(url, init, false);
      throw new Error('Google sign-in expired. Sign in again.');
    }
    if (res.status === 403) {
      const why = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message;
      throw new Error(`Google Drive refused${why ? `: ${why}` : '. Check that the Drive API is on and that access was allowed.'}`);
    }
    if (!res.ok && res.status !== 404) throw new Error(`Google Drive error ${res.status}`);
    return res;
  }
  /** The address of the signed-in account, so both devices can be seen to use the same one. */
  async account(): Promise<string> {
    const res = await this.call('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
    return ((await res.json()) as { user?: { emailAddress?: string } }).user?.emailAddress || '';
  }
  async list() {
    this.ids.clear();
    let page = '';
    do {
      const res = await this.call(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files(id,name)${page ? `&pageToken=${page}` : ''}`);
      const j = (await res.json()) as { nextPageToken?: string; files: { id: string; name: string }[] };
      for (const f of j.files) if (!this.ids.has(f.name)) this.ids.set(f.name, f.id);
      page = j.nextPageToken || '';
    } while (page);
    this.listed = true;
    return [...this.ids.keys()];
  }
  async read(name: string) {
    if (!this.listed) await this.list();
    const id = this.ids.get(name);
    if (!id) return null;
    const res = await this.call(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
    return res.status === 404 ? null : res.text();
  }
  async write(name: string, body: string) {
    if (!this.listed) await this.list();
    const id = this.ids.get(name);
    if (id) { await this.call(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }); return; }
    const boundary = `lp${Date.now()}`;
    const meta = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/json' });
    const multi = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
    const res = await this.call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multi });
    this.ids.set(name, ((await res.json()) as { id: string }).id);
  }
  async remove(name: string) {
    if (!this.listed) await this.list();
    const id = this.ids.get(name);
    if (!id) return;
    await this.call(`https://www.googleapis.com/drive/v3/files/${id}`, { method: 'DELETE' });
    this.ids.delete(name);
  }
}

/* ---------- photos ----------
 * Each photo is its own encrypted file (`p-<id>.json`), written once and never changed. Records carry only photo ids,
 * so this runs after the record sync: upload what live records reference and the remote lacks, download what they
 * reference and this device lacks, and remove what the user deleted here. It works in small batches, so a large
 * backlog spreads over several syncs, and a failure here never affects the record sync. */
export const PHOTO_BATCH = 12;
/** Upload stops once this device holds more than this many bytes of photos; they stay on the device. */
export const PHOTO_SYNC_CAP = 500 * 1024 * 1024;
const GRACE_MS = 24 * 3600 * 1000;
const photoFile = (id: string) => `p-${id}.json`;
export interface PhotoSyncResult { up: number; down: number; removed: number; waiting: number; capped: boolean }

export async function referencedPhotos(db: LPDB): Promise<Set<string>> {
  const ids = new Set<string>();
  await db.rec.where('type').anyOf('meal', 'journal').each((r) => { if (!r.deleted) for (const id of (r as Meal | Journal).photos || []) ids.add(id); });
  return ids;
}
export async function syncPhotos(db: LPDB, remote: RemoteStore, key: CryptoKey, batch = PHOTO_BATCH, now = Date.now()): Promise<PhotoSyncResult> {
  const res: PhotoSyncResult = { up: 0, down: 0, removed: 0, waiting: 0, capped: false };
  const want = await referencedPhotos(db);
  const names = new Set(await remote.list());
  const have = new Map<string, { size: number; createdAt: number }>();
  let total = 0;
  await db.photos.each((p) => { const size = photoSize(p); total += size; have.set(p.id, { size, createdAt: p.createdAt }); });

  // 1. Photos the user removed on this device: delete the remote copy and the local bytes.
  const trash = ((await db.kv.get('photoTrash'))?.value as string[] | undefined) || [];
  const stillTrash: string[] = [];
  for (const id of trash) {
    if (want.has(id)) continue; // the removal was undone
    if (names.has(photoFile(id))) { if (!remote.remove) { stillTrash.push(id); continue; } await remote.remove(photoFile(id)); names.delete(photoFile(id)); res.removed++; }
    await db.photos.delete(id); have.delete(id);
  }
  if (trash.length) await db.kv.put({ key: 'photoTrash', value: stillTrash });

  // 2. Upload.
  res.capped = total > PHOTO_SYNC_CAP;
  const toUp = [...want].filter((id) => have.has(id) && !names.has(photoFile(id)));
  for (const id of res.capped ? [] : toUp.slice(0, batch)) {
    const p = (await db.photos.get(id))!;
    const buf = p.buf || (p.blob ? await p.blob.arrayBuffer() : null);
    if (!buf) continue;
    const body = { mime: p.mime || p.blob?.type || 'image/jpeg', createdAt: p.createdAt, buf: b64(new Uint8Array(buf)), thumb: p.thumb ? b64(new Uint8Array(p.thumb)) : null };
    await remote.write(photoFile(id), JSON.stringify(await encryptJSON(key, body, photoFile(id))));
    res.up++;
  }
  // 3. Download.
  const toDown = [...want].filter((id) => !have.has(id) && names.has(photoFile(id)));
  for (const id of toDown.slice(0, batch)) {
    const raw = await remote.read(photoFile(id));
    if (!raw) continue;
    const body = await decryptJSON<{ mime: string; createdAt: number; buf: string; thumb: string | null }>(key, JSON.parse(raw) as Envelope, photoFile(id));
    const bytes = (s: string) => { const u = unb64(s); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer; };
    await db.photos.put({ id, createdAt: body.createdAt, mime: body.mime, buf: bytes(body.buf), thumb: body.thumb ? bytes(body.thumb) : undefined });
    res.down++;
  }
  res.waiting = Math.max(0, (res.capped ? toUp.length : toUp.length - res.up)) + Math.max(0, toDown.length - res.down);
  // 4. Bytes that no live record points to any more (the meal was deleted or edited on another device) are dropped after a day.
  for (const [id, p] of have) if (!want.has(id) && now - p.createdAt > GRACE_MS) await db.photos.delete(id);
  return res;
}
