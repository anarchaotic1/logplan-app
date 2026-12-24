import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { LPDB } from '../src/lib/db';
import { applyImport, buildBackup, emptyBackupState, INNER_FILE, KEEP_DAYS, MemoryFiles, planImport, runBackup, type BackupFile } from '../src/lib/backup';
import { parseRelease } from '../src/lib/release';
import type { Rec, Todo } from '../src/lib/model';
import { V2_RECORDS } from './v2-fixture';

const NOW = new Date(2026, 11, 24, 14, 20);
const day = (n: number) => new Date(NOW.getTime() + n * 86400000);
const bytes = (...n: number[]) => new Uint8Array(n).buffer;
const sorted = <T extends { id: string }>(r: T[]) => [...r].sort((a, b) => (a.id < b.id ? -1 : 1));
const hex = async (b?: ArrayBuffer | Blob) => (b ? Buffer.from(b instanceof Blob ? await b.arrayBuffer() : b).toString('hex') : null);
const pictures = async (d: LPDB) => Promise.all(sorted(await d.photos.toArray()).map(async (p) => ({ id: p.id, createdAt: p.createdAt, full: await hex(p.buf || p.blob), thumb: await hex(p.thumb) })));
const settings = { name: 'Hari', startHour: 4, lock: true, remindLead: 15, place: { mode: 'manual', lat: 12.97, lon: 77.59 } };
const objs = (f: MemoryFiles) => [...f.files.values()].map((t) => JSON.parse(t) as BackupFile);
const edit = (d: LPDB, id: string, text: string, ms: number) => d.rec.put({ id, type: 'todo', date: '2026-12-24', text, done: false, updatedAt: `${String(ms).padStart(15, '0')}:00000:p` } as Todo);

let n = 0, db: LPDB, phone: MemoryFiles, inner: MemoryFiles;
const fresh = () => new LPDB(`backup${n++}`);
beforeEach(async () => {
  (globalThis as any).indexedDB = new IDBFactory();
  db = fresh(); phone = new MemoryFiles(); inner = new MemoryFiles();
  await db.rec.bulkPut(V2_RECORDS);
  await db.kv.put({ key: 'settings', value: settings });
  await db.photos.bulkPut([
    { id: 'p1', createdAt: day(0).getTime(), mime: 'image/jpeg', buf: bytes(1, 2, 3, 255, 0), thumb: bytes(9) },
    { id: 'p2', createdAt: day(-30).getTime(), mime: 'image/jpeg', buf: bytes(...Array.from({ length: 5000 }, (_, i) => i % 256)), thumb: bytes(8, 7) },
    { id: 'pj', createdAt: 1, blob: new Blob([new Uint8Array([4, 5, 6])], { type: 'image/png' }) }, // a v2.0 journal photo
  ]);
});

describe('automatic backup', () => {
  it('back up, lose everything, restore: every record and every photo comes back identical', async () => {
    const st = await runBackup(db, phone, inner, emptyBackupState(), 'ab12', NOW);
    expect(st).toMatchObject({ lastOk: NOW.toISOString(), records: V2_RECORDS.filter((r) => !r.deleted).length, photos: 3 });
    expect(st.error).toBeUndefined();
    expect([...phone.files.keys()].sort()).toEqual(['logplan-2026-12-24-ab12.json', 'logplan-photos-1970-01-ab12.json', 'logplan-photos-2026-11-ab12.json', 'logplan-photos-2026-12-ab12.json']);

    const next = fresh(); // a new install: nothing in it
    const plan = await planImport(next, objs(phone));
    expect(plan.records).toBe(V2_RECORDS.length);
    const done = await applyImport(next, plan);
    expect(done).toEqual({ records: V2_RECORDS.length, photos: 3, settings: true });
    expect(sorted(await next.rec.toArray())).toEqual(sorted(await db.rec.toArray()));
    expect(await pictures(next)).toEqual(await pictures(db));
    // Settings return, except the place (it never leaves the device) and the lock (a new phone must not start locked).
    const s = (await next.kv.get('settings'))!.value;
    expect(s).toEqual({ name: 'Hari', startHour: 4, remindLead: 15 });
    // Restoring twice changes nothing.
    expect(await applyImport(next, await planImport(next, objs(phone)))).toEqual({ records: 0, photos: 0, settings: false });
  });
  it('the copy for Android\'s own backup holds every record and no photos', async () => {
    await runBackup(db, phone, inner, emptyBackupState(), 'ab12', NOW);
    expect([...inner.files.keys()]).toEqual([INNER_FILE]);
    const f = objs(inner)[0];
    expect(sorted(f.recs)).toEqual(sorted(V2_RECORDS));
    expect(f.photos).toEqual([]);
  });
  it('secrets and sync keys never enter a backup', async () => {
    await db.kv.bulkPut([{ key: 'syncKey', value: 'KEY-MATERIAL' }, { key: 'sync', value: { salt: 'SALT' } }]);
    await runBackup(db, phone, inner, emptyBackupState(), 'ab12', NOW);
    const all = [...phone.files.values(), ...inner.files.values(), JSON.stringify(await buildBackup(db))].join();
    for (const s of ['KEY-MATERIAL', 'SALT', '12.97']) expect(all).not.toContain(s);
  });
  it('unchanged data is not written twice in a day; a change, a new day or a missing file is', async () => {
    let st = await runBackup(db, phone, inner, emptyBackupState(), 'ab12', NOW);
    phone.writes = [];
    expect(await runBackup(db, phone, inner, st, 'ab12', NOW)).toBe(st);
    expect(phone.writes).toEqual([]);
    await edit(db, 'new', 'x', Date.now());
    st = await runBackup(db, phone, inner, st, 'ab12', NOW);
    expect(phone.writes).toEqual(['logplan-2026-12-24-ab12.json']); // photos did not change
    st = await runBackup(db, phone, inner, st, 'ab12', day(1));
    expect(phone.writes).toContain('logplan-2026-12-25-ab12.json');
    phone.files.clear(); phone.writes = []; // the folder was deleted by hand
    st = await runBackup(db, phone, inner, st, 'ab12', day(1));
    expect(phone.writes).toHaveLength(4);
    expect(st.error).toBeUndefined();
  });
  it('keeps the last 14 days it wrote and never touches other files', async () => {
    let st = emptyBackupState();
    phone.files.set('logplan-2026-01-01-zz99.json', 'from an earlier install');
    for (let i = 0; i < 20; i++) st = await runBackup(db, phone, inner, st, 'ab12', day(i));
    const mine = [...phone.files.keys()].filter((f) => /^logplan-\d.*ab12/.test(f)).sort();
    expect(mine).toHaveLength(KEEP_DAYS);
    expect(mine.at(-1)).toContain('2027-01-12');
    expect(phone.files.get('logplan-2026-01-01-zz99.json')).toBe('from an earlier install');
  });
  it('an empty database never replaces a good backup', async () => {
    const st = await runBackup(db, phone, inner, emptyBackupState(), 'ab12', NOW);
    const before = [...phone.files, ...inner.files];
    expect(await runBackup(fresh(), phone, inner, st, 'ab12', day(1), true)).toBe(st);
    expect([...phone.files, ...inner.files]).toEqual(before);
  });
  it('says so when it fails, keeps the date of the last good one, and recovers', async () => {
    let st = await runBackup(db, phone, inner, emptyBackupState(), 'ab12', NOW);
    const write = phone.write;
    phone.write = async () => { throw new Error('No space left on device'); };
    st = await runBackup(db, phone, inner, st, 'ab12', day(1));
    expect(st).toMatchObject({ lastOk: NOW.toISOString(), error: 'No space left on device', errorAt: day(1).toISOString() });
    phone.write = write;
    st = await runBackup(db, phone, inner, st, 'ab12', day(1));
    expect(st).toMatchObject({ lastOk: day(1).toISOString() });
    expect(st.error).toBeUndefined();
  });
  it('a file that did not reach the disk whole counts as a failure', async () => {
    phone.write = async (name, text) => { phone.files.set(name, text.slice(0, 40)); };
    const st = await runBackup(db, phone, inner, emptyBackupState(), 'ab12', NOW);
    expect(st.lastOk).toBeUndefined();
    expect(st.error).toMatch(/did not read back/);
  });
  it('a photo problem does not stop the records, and is retried', async () => {
    const write = phone.write.bind(phone);
    phone.write = async (name, text) => { if (name.includes('photos-2026-12')) throw new Error('busy'); return write(name, text); };
    let st = await runBackup(db, phone, inner, emptyBackupState(), 'ab12', NOW);
    expect(st.lastOk).toBe(NOW.toISOString());
    expect(st.error).toMatch(/Photos from 2026-12 were not backed up: busy/);
    phone.write = write;
    st = await runBackup(db, phone, inner, st, 'ab12', NOW);
    expect(st.error).toBeUndefined();
    expect(phone.files.has('logplan-photos-2026-12-ab12.json')).toBe(true);
  });
});

describe('restoring over existing data', () => {
  it('keeps whatever is newer on the device and leaves its settings alone', async () => {
    await edit(db, 'a', 'old text', 1000); await edit(db, 'b', 'only in the backup', 1000);
    const file = await buildBackup(db);
    const other = fresh();
    await edit(other, 'a', 'newer text', 2000); await edit(other, 'c', 'only here', 2000);
    await other.kv.put({ key: 'settings', value: { name: 'Someone' } });
    await applyImport(other, await planImport(other, [file]));
    const text = async (id: string) => ((await other.rec.get(id)) as Todo).text;
    expect([await text('a'), await text('b'), await text('c')]).toEqual(['newer text', 'only in the backup', 'only here']);
    expect((await other.kv.get('settings'))!.value).toEqual({ name: 'Someone' });
  });
  it('several daily files at once give the newest version of each record', async () => {
    await edit(db, 'a', 'first', 1000); const one = await buildBackup(db, []);
    await edit(db, 'a', 'second', 2000); const two = await buildBackup(db, []);
    const next = fresh();
    await applyImport(next, await planImport(next, [two, one]));
    expect(((await next.rec.get('a')) as Todo).text).toBe('second');
  });
  it('refuses damaged files before writing anything', async () => {
    const next = fresh();
    await expect(planImport(next, [{ app: 'other' } as unknown as BackupFile])).rejects.toThrow(/not a Log\/Plan/);
    await expect(planImport(next, [{ app: 'logplan', version: 7, exportedAt: '', records: 1, recs: [{ id: 'x' } as Rec], photos: [] }])).rejects.toThrow(/damaged/);
    expect(await next.rec.count()).toBe(0);
  });
  it('still reads the files that 2.2 exported (no settings in them)', async () => {
    const { settings: _s, ...old } = await buildBackup(db); void _s;
    const next = fresh();
    expect(await applyImport(next, await planImport(next, [{ ...old, version: 6 }]))).toMatchObject({ records: V2_RECORDS.length, photos: 3, settings: false });
  });
});

describe('update check', () => {
  it('reads the version and build from a release tag, and nothing from anything else', () => {
    expect(parseRelease({ tag_name: 'v2.3.0-200031' })).toEqual({ version: '2.3.0', build: 200031 });
    for (const bad of [null, {}, { tag_name: 'v2.3.0' }, { tag_name: 'v2.3.0-1' }, { tag_name: 'latest' }, { message: 'Not Found' }]) expect(parseRelease(bad)).toBeNull();
  });
});
