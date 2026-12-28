import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { LPDB, onDirty } from '../src/lib/db';
import { applyImport, asSource, buildBackup, emptyBackupState, INNER_FILE, joinBackups, KEEP_DAYS, MemoryFiles, missingPhotos, PACK_BYTES, planImport, runBackup, type BackupFile, type BackupState } from '../src/lib/backup';
import { parseRelease } from '../src/lib/release';
import type { Todo } from '../src/lib/model';
import { V2_RECORDS } from './v2-fixture';

const NOW = new Date(2026, 11, 24, 14, 20);
const day = (n: number) => new Date(NOW.getTime() + n * 86400000);
const bytes = (...n: number[]) => new Uint8Array(n).buffer;
const sorted = <T extends { id: string }>(r: T[]) => [...r].sort((a, b) => (a.id < b.id ? -1 : 1));
const hex = async (b?: ArrayBuffer | Blob) => (b ? Buffer.from(b instanceof Blob ? await b.arrayBuffer() : b).toString('hex') : null);
const pictures = async (d: LPDB) => Promise.all(sorted(await d.photos.toArray()).map(async (p) => ({ id: p.id, createdAt: p.createdAt, full: await hex(p.buf || p.blob), thumb: await hex(p.thumb) })));
const settings = { name: 'Hari', startHour: 4, lock: true, remindLead: 15, place: { mode: 'manual', lat: 12.97, lon: 77.59 } };
const objs = (f: MemoryFiles) => [...f.files.values()].map((t) => JSON.parse(t) as BackupFile);
const src = (f: MemoryFiles) => objs(f).map((o) => asSource(o));
const edit = (d: LPDB, id: string, text: string, ms: number) => d.rec.put({ id, type: 'todo', date: '2026-12-24', text, done: false, updatedAt: `${String(ms).padStart(15, '0')}:00000:p` } as Todo);

let n = 0, db: LPDB, phone: MemoryFiles, inner: MemoryFiles;
const fresh = () => new LPDB(`backup${n++}`);
const run = (d: LPDB, st: BackupState, now: Date, force = false, save?: (s: BackupState) => Promise<void>) => runBackup(d, st, { phone, inner, device: 'ab12', now, force, save });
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
    const st = await run(db, emptyBackupState(), NOW);
    expect(st).toMatchObject({ lastOk: NOW.toISOString(), records: V2_RECORDS.filter((r) => !r.deleted).length, photos: 3 });
    expect(st.error).toBeUndefined();
    expect([...phone.files.keys()].sort()).toEqual(['logplan-2026-12-24-ab12.json', 'logplan-photos-ab12-001.json']);

    const next = fresh(); // a new install: nothing in it
    const plan = await planImport(next, src(phone));
    expect(plan.records).toBe(V2_RECORDS.length);
    const done = await applyImport(next, plan);
    expect(done).toEqual({ records: V2_RECORDS.length, photos: 3, settings: true });
    expect(sorted(await next.rec.toArray())).toEqual(sorted(await db.rec.toArray()));
    expect(await pictures(next)).toEqual(await pictures(db));
    // Settings return, except the place (it never leaves the device) and the lock (a new phone must not start locked).
    const s = (await next.kv.get('settings'))!.value;
    expect(s).toEqual({ name: 'Hari', startHour: 4, remindLead: 15 });
    // Restoring twice changes nothing.
    expect(await applyImport(next, await planImport(next, src(phone)))).toEqual({ records: 0, photos: 0, settings: false });
  });
  it('the copy for Android\'s own backup holds every record and no photos', async () => {
    await run(db, emptyBackupState(), NOW);
    expect([...inner.files.keys()]).toEqual([INNER_FILE]);
    const f = objs(inner)[0];
    expect(sorted(f.recs)).toEqual(sorted(V2_RECORDS));
    expect(f.photos).toEqual([]);
  });
  it('secrets and sync keys never enter a backup', async () => {
    await db.kv.bulkPut([{ key: 'syncKey', value: 'KEY-MATERIAL' }, { key: 'sync', value: { salt: 'SALT' } }]);
    await run(db, emptyBackupState(), NOW);
    const all = [...phone.files.values(), ...inner.files.values(), JSON.stringify(await buildBackup(db, true, NOW))].join();
    for (const s of ['KEY-MATERIAL', 'SALT', '12.97']) expect(all).not.toContain(s);
  });
  it('unchanged data is not written twice in a day; a change, a new day or a missing file is', async () => {
    let st = await run(db, emptyBackupState(), NOW);
    phone.writes = [];
    expect(await run(db, st, NOW)).toBe(st);
    expect(phone.writes).toEqual([]);
    await edit(db, 'new', 'x', Date.now());
    st = await run(db, st, NOW);
    expect(phone.writes).toEqual(['logplan-2026-12-24-ab12.json']); // photos did not change
    st = await run(db, st, day(1));
    expect(phone.writes).toContain('logplan-2026-12-25-ab12.json');
    phone.files.clear(); phone.writes = []; // the folder was deleted by hand
    st = await run(db, st, day(1));
    expect(phone.writes).toHaveLength(2);
    expect(st.error).toBeUndefined();
  });
  it('keeps the last 14 days it wrote and never touches other files', async () => {
    let st = emptyBackupState();
    phone.files.set('logplan-2026-01-01-zz99.json', 'from an earlier install');
    for (let i = 0; i < 20; i++) st = await run(db, st, day(i));
    const mine = [...phone.files.keys()].filter((f) => /^logplan-\d.*ab12/.test(f)).sort();
    expect(mine).toHaveLength(KEEP_DAYS);
    expect(mine.at(-1)).toContain('2027-01-12');
    expect(phone.files.get('logplan-2026-01-01-zz99.json')).toBe('from an earlier install');
  });
  it('an empty database never replaces a good backup', async () => {
    const st = await run(db, emptyBackupState(), NOW);
    const before = [...phone.files, ...inner.files];
    expect(await run(fresh(), st, day(1), true)).toBe(st);
    expect([...phone.files, ...inner.files]).toEqual(before);
  });
  it('says so when it fails, keeps the date of the last good one, and recovers', async () => {
    let st = await run(db, emptyBackupState(), NOW);
    const write = phone.write;
    phone.write = async () => { throw new Error('No space left on device'); };
    st = await run(db, st, day(1));
    expect(st).toMatchObject({ lastOk: NOW.toISOString(), error: 'No space left on device', errorAt: day(1).toISOString() });
    phone.write = write;
    st = await run(db, st, day(1));
    expect(st).toMatchObject({ lastOk: day(1).toISOString() });
    expect(st.error).toBeUndefined();
  });
  it('a file that did not reach the disk whole counts as a failure', async () => {
    phone.write = async (name, text) => { phone.files.set(name, text.slice(0, 40)); };
    const st = await run(db, emptyBackupState(), NOW);
    expect(st.lastOk).toBeUndefined();
    expect(st.error).toMatch(/did not read back/);
  });
  it('a photo problem does not stop the records, and is retried', async () => {
    const write = phone.write.bind(phone);
    phone.write = async (name, text) => { if (name.includes('photos')) throw new Error('busy'); return write(name, text); };
    let st = await run(db, emptyBackupState(), NOW);
    expect(st.lastOk).toBe(NOW.toISOString());
    expect(st.error).toMatch(/3 photos were not backed up: busy/);
    phone.write = write;
    st = await run(db, st, NOW);
    expect(st.error).toBeUndefined();
    expect(phone.files.has('logplan-photos-ab12-001.json')).toBe(true);
  });
  it('a photo deleted in the app stays in the backup for 14 more days, then leaves it', async () => {
    const inPacks = () => objs(phone).flatMap((o) => o.photos.map((p) => p.id)).sort();
    let st = await run(db, emptyBackupState(), NOW);
    await db.photos.delete('p1');
    st = await run(db, st, day(1)); st = await run(db, st, day(10));
    expect(inPacks()).toEqual(['p1', 'p2', 'pj']);
    st = await run(db, st, day(16));
    expect(inPacks()).toEqual(['p2', 'pj']);
    await db.photos.clear(); // everything gone at once: a fault as likely as a wish
    st = await run(db, st, day(17));
    expect(inPacks()).toEqual(['p2', 'pj']);
    st = await run(db, st, day(40));
    expect(inPacks()).toEqual([]);
    expect(st.error).toBeUndefined();
  });
  it('many photos are split over files of limited size, and only the last one is written again', async () => {
    const big = (i: number) => ({ id: `big${String(i).padStart(2, '0')}`, createdAt: i, mime: 'image/jpeg', buf: new Uint8Array(1e6).fill(i).buffer });
    await db.photos.clear(); await db.photos.bulkPut(Array.from({ length: 14 }, (_, i) => big(i)));
    let st = await run(db, emptyBackupState(), NOW);
    const packs = [...phone.files].filter(([k]) => k.includes('photos'));
    expect(packs).toHaveLength(3);
    for (const [, text] of packs) expect(text.length).toBeLessThan(PACK_BYTES * 1.4);
    phone.writes = [];
    await db.photos.put(big(14));
    st = await run(db, st, NOW);
    expect(phone.writes.filter((w) => w.includes('photos'))).toEqual(['logplan-photos-ab12-003.json']);
    expect(st.photos).toBe(15);
    const next = fresh();
    expect(await applyImport(next, await planImport(next, src(phone)))).toMatchObject({ photos: 15 });
    expect(await pictures(next)).toEqual(await pictures(db));
  });
  it('a photo file that was cut short on disk is noticed and written again', async () => {
    let st = await run(db, emptyBackupState(), NOW);
    phone.files.set('logplan-photos-ab12-001.json', '');
    st = await run(db, st, NOW, true);
    expect(st.error).toBeUndefined();
    expect(JSON.parse(phone.files.get('logplan-photos-ab12-001.json')!).photos).toHaveLength(3);
  });
  it('leaves a trace when the app is stopped half-way, and keeps the finished steps', async () => {
    const saved: BackupState[] = [];
    await run(db, emptyBackupState(), NOW, false, async (s) => { saved.push(structuredClone(s)); });
    expect(saved[0]).toMatchObject({ started: NOW.toISOString(), files: [] }); // before anything is written
    expect(saved[1]).toMatchObject({ started: NOW.toISOString(), lastOk: NOW.toISOString(), files: ['logplan-2026-12-24-ab12.json'] });
    expect(saved.at(-1)!.packs['logplan-photos-ab12-001.json'].ids).toHaveLength(3);
    const st = await run(db, saved[1], NOW); // the next start picks up from there
    expect(st.started).toBeUndefined();
    expect(st).toMatchObject({ allOk: NOW.toISOString(), photos: 3 });
  });
  it('writes under a new name when an earlier install owns the old one', async () => {
    const write = phone.write.bind(phone), theirs = new Set(['logplan-2026-12-24-ab12.json', 'logplan-photos-ab12-001.json']);
    phone.files.set('logplan-2026-12-24-ab12.json', 'theirs');
    phone.write = async (name, text) => { if (theirs.has(name)) throw new Error('EACCES'); return write(name, text); };
    const st = await run(db, emptyBackupState(), NOW);
    expect(st.error).toBeUndefined();
    expect(phone.files.get('logplan-2026-12-24-ab12.json')).toBe('theirs');
    expect(phone.files.size).toBe(3);
    expect((await run(db, st, day(1))).error).toBeUndefined();
  });
  it('without access to Documents the private copy is still written, and it says what to do', async () => {
    const st = await runBackup(db, emptyBackupState(), { phone: null, inner, device: 'ab12', now: NOW });
    expect(inner.files.has(INNER_FILE)).toBe(true);
    expect(st.lastOk).toBeUndefined();
    expect(st.error).toMatch(/Back up now/);
  });
  it('notices an edit even when some record carries a stamp from the future', async () => {
    await edit(db, 'future', 'x', NOW.getTime() * 2);
    const st = await run(db, emptyBackupState(), NOW);
    await edit(db, 'a', 'later edit', 5000);
    phone.writes = [];
    await run(db, st, NOW);
    expect(phone.writes).toHaveLength(1);
  });
  it('never removes the file it has just written, even with the clock set back', async () => {
    let st = emptyBackupState();
    for (let i = 0; i < 16; i++) st = await run(db, st, day(i));
    st = await run(db, st, day(-5));
    expect(phone.files.has('logplan-2026-12-19-ab12.json')).toBe(true);
    expect(st.files).toContain('logplan-2026-12-19-ab12.json');
  });
});

describe('restoring over existing data', () => {
  it('keeps whatever is newer on the device and leaves its settings alone', async () => {
    await edit(db, 'a', 'old text', 1000); await edit(db, 'b', 'only in the backup', 1000);
    const file = await buildBackup(db);
    const other = fresh();
    await edit(other, 'a', 'newer text', 2000); await edit(other, 'c', 'only here', 2000);
    await other.kv.put({ key: 'settings', value: { name: 'Someone' } });
    await applyImport(other, await planImport(other, [asSource(file)]));
    const text = async (id: string) => ((await other.rec.get(id)) as Todo).text;
    expect([await text('a'), await text('b'), await text('c')]).toEqual(['newer text', 'only in the backup', 'only here']);
    expect((await other.kv.get('settings'))!.value).toEqual({ name: 'Someone' });
  });
  it('several daily files at once give the newest version of each record', async () => {
    await edit(db, 'a', 'first', 1000); const one = await buildBackup(db, false);
    await edit(db, 'a', 'second', 2000); const two = await buildBackup(db, false);
    const next = fresh();
    await applyImport(next, await planImport(next, [asSource(two), asSource(one)]));
    expect(((await next.rec.get('a')) as Todo).text).toBe('second');
  });
  it('refuses damaged files before writing anything', async () => {
    const next = fresh();
    await expect(planImport(next, [asSource({ app: 'other' })])).rejects.toThrow(/not a Log\/Plan/);
    await expect(planImport(next, [asSource({ app: 'logplan', version: 7, exportedAt: '', records: 1, recs: [{ id: 'x' }], photos: [] })])).rejects.toThrow(/damaged/);
    expect(await next.rec.count()).toBe(0);
  });
  it('still reads the files that 2.2 exported (no settings in them)', async () => {
    const { settings: _s, ...old } = await buildBackup(db); void _s;
    const next = fresh();
    expect(await applyImport(next, await planImport(next, [asSource({ ...old, version: 6 })]))).toMatchObject({ records: V2_RECORDS.length, photos: 3, settings: false });
  });
});

describe('restore details', () => {
  it('an edit made while the question is open is kept', async () => {
    await edit(db, 'a', 'from the backup', 2000); const file = await buildBackup(db, false);
    const other = fresh(); await edit(other, 'a', 'older', 1000);
    const plan = await planImport(other, [asSource(file)]);
    await edit(other, 'a', 'typed meanwhile', 3000);
    await applyImport(other, plan);
    expect(((await other.rec.get('a')) as Todo).text).toBe('typed meanwhile');
  });
  it('tells the app that the data changed, so reminders are planned again', async () => {
    let told = 0; const off = onDirty(() => { told++; });
    const next = fresh(); await applyImport(next, await planImport(next, [asSource(await buildBackup(db))])); off();
    expect(told).toBe(1);
  });
  it('two returned copies are joined, not chosen between', async () => {
    await edit(db, 'a', 'old', 1000); const one = await buildBackup(db, false, day(0));
    const other = fresh(); await edit(other, 'a', 'new', 2000); await edit(other, 'z', 'only in the second', 2000); const two = await buildBackup(other, false, day(1));
    for (const j of [joinBackups(one, two), joinBackups(two, one)]) {
      expect(j.exportedAt).toBe(day(1).toISOString());
      expect(j.recs.map((r) => r.id)).toEqual(expect.arrayContaining([...V2_RECORDS.map((r) => r.id), 'a', 'z']));
      expect((j.recs.find((r) => r.id === 'a') as Todo).text).toBe('new');
      expect(j.settings).toMatchObject({ name: 'Hari' });
    }
  });
  it('knows when restored meals still miss their photos', async () => {
    const next = fresh(); await applyImport(next, await planImport(next, [asSource(await buildBackup(db, false))]));
    expect(await missingPhotos(next)).toBeGreaterThan(0);
  });
});

describe('update check', () => {
  it('reads the version and build from a release tag, and nothing from anything else', () => {
    expect(parseRelease({ tag_name: 'v2.3.0-200031' })).toEqual({ version: '2.3.0', build: 200031 });
    for (const bad of [null, {}, { tag_name: 'v2.3.0' }, { tag_name: 'v2.3.0-1' }, { tag_name: 'latest' }, { message: 'Not Found' }]) expect(parseRelease(bad)).toBeNull();
  });
});
