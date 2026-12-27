import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { db, LPDB, patch, useDbForTests } from '../src/lib/db';
import { applyTicks, confirmTicks, landTick, watchedTicks, type Tick } from '../src/ticks';
import { addDays } from '../src/lib/dates';
import { nowBlock } from '../src/lib/day';
import { forgivingStreak, tapValue, type LogMap } from '../src/lib/habits';
import { skyColors } from '../src/lib/horizon';
import { widgetCopy, COPY_AHEAD, COPY_BACK, COPY_HABIT_DAYS, type WidgetCopy } from '../src/lib/widget';
import { deriveKey } from '../src/lib/crypto';
import { MemoryStore, newSalt, saltBytes, syncOnce, type SyncState } from '../src/lib/sync';
import { parseHlc } from '../src/lib/hlc';
import type { Block, Habit, HabitLog, Rec, Recurring } from '../src/lib/model';
import CASES from './widget-cases.json';

const DAY = '2026-12-27', NOW = Date.now();
const stamp = (ms: number, node = 'pp') => `${String(ms).padStart(15, '0')}:00000:${node}`;
const block = (o: Partial<Block> = {}): Block => ({ id: 'b1', type: 'block', updatedAt: stamp(NOW - 9e6), date: DAY, start: 600, dur: 60, title: 'Read', log: '', cat: 'Rest', done: false, ...o }) as Block;
const habit = (o: Partial<Habit> = {}): Habit => ({ id: 'h1', type: 'habit', updatedAt: stamp(NOW - 9e6), name: 'Gym', cue: '', target: { kind: 'daily' }, restDays: [], createdOn: '2026-12-01', order: 0, ...o }) as Habit;
let k = 0;
const tap = (o: Partial<Tick> = {}): Tick => ({ n: `t${k++}`, at: NOW - 60000, kind: 'block', id: 'b1', date: DAY, was: 0, to: 1, title: 'Read', start: 600, dur: 60, cat: 'Rest', ...o });
const get = async <T extends Rec>(id: string) => (await db.rec.get(id)) as T | undefined;
let n = 0;
beforeEach(() => { (globalThis as any).indexedDB = new IDBFactory(); useDbForTests(`widget${n++}`); });

describe('ticks from the home screen', () => {
  it('a block is done, from the moment of the tap, and nothing else of it changes', async () => {
    await db.rec.put(block({ log: 'chapter 3' }));
    const t = tap();
    expect(await applyTicks([t])).toBe(1);
    const b = (await get<Block>('b1'))!;
    expect({ ...b, updatedAt: '' }).toEqual({ ...block({ log: 'chapter 3' }), done: true, updatedAt: '' });
    expect(Math.abs(parseHlc(b.updatedAt).ms - t.at)).toBeLessThan(5);
  });
  it('counts once, however often it arrives', async () => {
    await db.rec.bulkPut([block(), habit({ target: { kind: 'count', count: 8 } })]);
    const all = [tap(), tap({ kind: 'habit', id: 'h1', was: 0, to: 1 }), tap({ kind: 'habit', id: 'h1', was: 1, to: 2 })];
    await applyTicks(all.slice(0, 2)); await applyTicks(all); await applyTicks(all);
    expect((await get<HabitLog>(`hl:h1:${DAY}`))!.value).toBe(2);
    await patch<Block>('b1', { done: false }); // taken back in the app
    expect(await applyTicks(all)).toBe(0);
    expect((await get<Block>('b1'))!.done).toBe(false);
  });
  it('a stop in the middle leaves either all or nothing, so the next start puts it right', async () => {
    await db.rec.bulkPut([block(), block({ id: 'b2' })]);
    const all = [tap(), tap({ id: 'b2' })], put = db.kv.put.bind(db.kv);
    db.kv.put = (() => { throw new Error('the phone stopped'); }) as never;
    await expect(applyTicks(all)).rejects.toThrow();
    db.kv.put = put;
    expect((await get<Block>('b1'))!.done).toBe(false);
    expect(await applyTicks(all)).toBe(2);
  });
  it('tap and tap again leaves it as it was', async () => {
    await db.rec.put(block());
    await applyTicks([tap(), tap({ was: 1, to: 0 })]);
    expect((await get<Block>('b1'))!.done).toBe(false);
  });
  it('a block that was changed meanwhile keeps the change', async () => {
    await db.rec.put(block({ title: 'Read two chapters', start: 660, updatedAt: stamp(NOW - 1000) }));
    await applyTicks([tap()]);
    const b = (await get<Block>('b1'))!;
    expect(b).toMatchObject({ title: 'Read two chapters', start: 660, done: true });
    expect(b.updatedAt > stamp(NOW - 1000)).toBe(true);
  });
  it('what was deleted stays deleted', async () => {
    await db.rec.bulkPut([{ ...block(), deleted: true } as Rec, { ...habit(), deleted: true } as Rec]);
    expect(await applyTicks([tap(), tap({ kind: 'habit', id: 'h1' })])).toBe(0);
    expect((await get<Block>('b1'))!).toMatchObject({ deleted: true, done: false });
  });
  it('a repeating block whose day was never opened is written down as done, once', async () => {
    await db.rec.put({ id: 'r1', type: 'recurring', updatedAt: stamp(NOW - 9e6), kind: 'block', title: 'Run', days: [0, 1, 2, 3, 4, 5, 6], start: 420, dur: 30, cat: 'Health', from: '2026-12-01' } as unknown as Recurring);
    const id = `rc:r1:${DAY}`;
    await applyTicks([tap({ id, title: 'Run', start: 420, dur: 30, cat: 'Health' })]);
    const all = (await db.rec.toArray()).filter((r) => r.type === 'block');
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id, title: 'Run', start: 420, done: true });
    // and one whose repeat has ended since
    await applyTicks([tap({ id: 'rc:gone:2026-12-26', date: '2026-12-26', title: 'Swim', start: 480, dur: 30, cat: 'Health' })]);
    expect(await get<Block>('rc:gone:2026-12-26')).toMatchObject({ title: 'Swim', start: 480, done: true });
  });
  it('a count adds what was tapped to what is there now, never past the target', () => {
    expect(landTick(5, 2, 3, 8)).toBe(6); expect(landTick(8, 7, 8, 8)).toBe(8); expect(landTick(5, 8, 0, 8)).toBe(0); expect(landTick(1, 0, 1, 1)).toBe(1); expect(landTick(0, 1, 0, 1)).toBe(0);
  });
  it('a habit log that was taken back in the app gets its tick', async () => {
    await db.rec.bulkPut([habit(), { id: `hl:h1:${DAY}`, type: 'habitLog', habitId: 'h1', date: DAY, value: 0, updatedAt: stamp(NOW - 5e6), deleted: true } as Rec]);
    await applyTicks([tap({ kind: 'habit', id: 'h1' })]);
    const l = (await get<HabitLog>(`hl:h1:${DAY}`))!;
    expect(l.value).toBe(1); expect(l.deleted).toBeFalsy();
  });
});

describe('ticks and sync', () => {
  const setup = async () => {
    const drive = new MemoryStore(), web = new LPDB(`web${n}`), salt = newSalt(), { key } = await deriveKey('pass', saltBytes({ kdf: { name: 'PBKDF2-SHA256', iterations: 1000, salt } }), 1000);
    let ps: SyncState = { buckets: {} }, ws: SyncState = { buckets: {} };
    const phone = async () => { const w = await watchedTicks(); ps = (await syncOnce(db, drive, key, salt, ps)).state; await confirmTicks(w); };
    const site = async () => { ws = (await syncOnce(web, drive, key, salt, ws)).state; };
    return { web, phone, site };
  };
  it('a title changed on the website after the tap does not lose the tick', async () => {
    const { web, phone, site } = await setup();
    await db.rec.put(block()); await phone(); await site();
    const t = tap({ at: NOW - 60000 });
    await web.rec.put(block({ title: 'Read a novel', updatedAt: stamp(NOW - 30000, 'ww') })); await site();
    await applyTicks([t], true); await phone();
    expect(await get<Block>('b1')).toMatchObject({ title: 'Read a novel', done: true });
    expect(await watchedTicks()).toEqual([]);
    await phone(); await site();
    expect(await web.rec.get('b1')).toMatchObject({ title: 'Read a novel', done: true });
    // Taken back on the website later: that is newer than the tick and stands.
    await web.rec.put(block({ title: 'Read a novel', updatedAt: stamp(Date.now() + 1000, 'ww') })); await site(); await phone();
    expect((await get<Block>('b1'))!.done).toBe(false);
  });
  it('a tick that both sides made is one tick, and deleted on the website stays deleted', async () => {
    const { web, phone, site } = await setup();
    await db.rec.bulkPut([block(), block({ id: 'b2' })]); await phone(); await site();
    await web.rec.bulkPut([block({ done: true, updatedAt: stamp(NOW - 30000, 'ww') }), { ...block({ id: 'b2', updatedAt: stamp(NOW - 30000, 'ww') }), deleted: true } as Rec]); await site();
    await applyTicks([tap(), tap({ id: 'b2' })], true); await phone(); await phone();
    expect((await get<Block>('b1'))!.done).toBe(true);
    expect((await get<Block>('b2'))!.deleted).toBe(true);
  });
});

describe('the copy the widgets draw from', () => {
  const make = (o: Partial<Parameters<typeof widgetCopy>[0]> = {}) => widgetCopy({ today: DAY, startHour: 0, look: 'dark', space: false, locked: false, blocks: [], habits: [], logs: {}, sun: () => [390, 1085], ...o });
  it('holds yesterday to two weeks ahead, in order, without empty blocks', () => {
    const c = make({ blocks: [block({ id: 'z', start: 700 }), block({ id: 'a' }), block({ id: 'e', title: ' ' }), block({ id: 'l', title: '', log: 'Nap', start: 800 }), block({ id: 'far', date: '2027-02-01' })] });
    expect(c.days).toHaveLength(COPY_BACK + 1 + COPY_AHEAD);
    expect(c.days.find((d) => d.d === DAY)!.b.map((b) => b.i)).toEqual(['a', 'z', 'l']);
    expect(JSON.stringify(c)).not.toContain('far');
  });
  it('has nothing of the person\'s in it while the app is locked', () => {
    const c = make({ locked: true, blocks: [block()], habits: [habit()], logs: { h1: { [DAY]: 1 } } });
    expect(c.locked).toBe(true); expect(c.habits).toEqual([]); expect(c.days.every((d) => !d.b.length)).toBe(true);
    expect(JSON.stringify(c)).not.toMatch(/Read|Gym/);
  });
  it('holds the first three habits, and not more than the app itself counts', () => {
    const c = make({ habits: [0, 1, 2, 3].map((i) => habit({ id: `h${i}`, createdOn: '2020-01-01' })) });
    expect(c.habits).toHaveLength(3); expect(c.habits[0].v).toHaveLength(COPY_HABIT_DAYS + 1);
  });
  it('the app says the same as tests/widget-cases.json, which the widgets are checked against too (CopyTest.java)', () => {
    for (const c of CASES.cases) {
      const copy = c.copy as unknown as WidgetCopy, day = copy.days[0], list = day.b.map((b) => ({ id: b.i, start: b.s, dur: b.l, done: !!b.d }));
      for (const x of c.now) expect(nowBlock(list, x.min, copy.startHour)?.id ?? null).toBe(x.current);
      copy.habits.forEach((h, i) => {
        const H = habit({ id: h.i, createdOn: h.since, restDays: h.rest, target: { kind: h.k, ...(h.k === 'count' ? { count: h.c } : h.k === 'weekly' ? { perWeek: h.c } : {}) } as Habit['target'] });
        const L: LogMap = {}; h.v.forEach((v, j) => { if (v) L[addDays(h.from, j)] = v; });
        const v = tapValue(H, L[c.today]);
        expect({ today: forgivingStreak(H, L, c.today), tomorrow: forgivingStreak(H, L, addDays(c.today, 1)), tap: v, afterTap: forgivingStreak(H, { ...L, [c.today]: v }, c.today) }).toEqual(c.streaks[i]);
      });
    }
    for (const s of CASES.sky) expect(skyColors(s.min, s.look as 'dark' | 'light', { rise: 398, set: 1081 })).toEqual(s.is);
  });
});
