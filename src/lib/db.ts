import Dexie, { type Table } from 'dexie';
import type { Block, Rec, RecType } from './model';
import { tick } from './hlc';

export interface KV { key: string; value: unknown }
/** A stored picture. v2.1 writes `buf` (JPEG bytes, at most 1280 px on the long side) and `thumb`; v2.0 journal photos have `blob`. */
export interface Photo { id: string; createdAt: number; blob?: Blob; buf?: ArrayBuffer; thumb?: ArrayBuffer; mime?: string }

export class LPDB extends Dexie {
  rec!: Table<Rec, string>;
  kv!: Table<KV, string>;
  photos!: Table<Photo, string>;
  constructor(name = 'logplan-v2') {
    super(name);
    this.version(1).stores({
      rec: 'id, type, [type+date], updatedAt',
      kv: 'key',
      photos: 'id',
    });
  }
}
export let db = new LPDB();
export function useDbForTests(name: string) { db = new LPDB(name); return db; }

export async function put<T extends Rec>(r: Omit<T, 'updatedAt'> & { updatedAt?: string }): Promise<T> {
  const full = { ...r, updatedAt: tick() } as T;
  await db.rec.put(full);
  await markDirty();
  return full;
}
/** The stamp of records the app makes by itself. It is older than any edit, so a copy that one device makes automatically
 *  never replaces what was done to the same item on another device that has not synced yet. */
export const AUTO_STAMP = '000000000000000:00000:auto';
export async function putAuto<T extends Rec>(r: T): Promise<void> {
  await db.rec.put({ ...r, updatedAt: AUTO_STAMP });
  await markDirty();
}
/** Changes some fields of a record. Read and write are one transaction, so two quick patches never lose one.
 *  A deleted record stays as it is: a late save must not write into its tombstone. */
export async function patch<T extends Rec>(id: string, changes: Partial<T>): Promise<void> {
  const wrote = await db.transaction('rw', db.rec, async () => {
    const cur = await db.rec.get(id);
    if (!cur || cur.deleted) return false;
    await db.rec.put({ ...cur, ...changes, updatedAt: tick() } as Rec);
    return true;
  });
  if (wrote) await markDirty();
}
/** Deletes leave a tombstone so the delete can sync to other devices. */
export async function remove(id: string): Promise<void> {
  const cur = await db.rec.get(id);
  if (!cur) return;
  await db.rec.put({ id: cur.id, type: cur.type, date: cur.date, updatedAt: tick(), deleted: true } as Rec);
  await markDirty();
}
export async function byType<T extends Rec>(type: RecType): Promise<T[]> {
  return (await db.rec.where('type').equals(type).toArray()).filter((r) => !r.deleted) as T[];
}
export async function byTypeDate<T extends Rec>(type: RecType, from: string, to = from): Promise<T[]> {
  return (await db.rec.where('[type+date]').between([type, from], [type, to], true, true).toArray()).filter((r) => !r.deleted) as T[];
}
/** The blocks of the plan between two days. What was only logged is stored beside them and is not one of them. */
export const plannedBlocks = async (from: string, to = from): Promise<Block[]> => (await byTypeDate<Block>('block', from, to)).filter((b) => !b.logged);
export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const r = await db.kv.get(key);
  return r ? (r.value as T) : fallback;
}
export async function kvSet(key: string, value: unknown) { await db.kv.put({ key, value }); }

let dirtyListeners: (() => void)[] = [];
export function onDirty(fn: () => void) { dirtyListeners.push(fn); return () => { dirtyListeners = dirtyListeners.filter((f) => f !== fn); }; }
async function markDirty() { dirtyListeners.forEach((f) => f()); }
/** For writes that do not go through put/patch/remove, like a restore. */
export const announceChange = () => dirtyListeners.forEach((f) => f());
