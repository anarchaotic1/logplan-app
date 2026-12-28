/** The rules behind the day: carry-over, repeats, moving and copying, the focus timer, times around midnight, and Undo for each. */
import { beforeEach, describe, expect, it } from 'vitest';
import { byType, byTypeDate, db, kvGet, onDirty, patch, put, remove, useDbForTests } from '../src/lib/db';
import { addBlock, addStep, addTodo, applyTemplate, carryCandidates, carryOver, comingCopies, copyDay, dismissCarry, dropIfEmpty, ensureRecurring, focusMinutes, getFocus, makeRepeat, moveItem, moveUnfinished, placeTodo, removeRec, ruleFor, saveDayAsTemplate, setBlockDone, shiftBlock, startTimer, toggleStep, stopFocus, stopRepeating, toggleHabit } from '../src/data';
import { addDays, dayMin, momentOf, snap15 } from '../src/lib/dates';
import { blockClock, nextSlot, nowBlock, slotAfter } from '../src/lib/day';
import { notifTarget, planNotifications, reminderTime } from '../src/lib/notif';
import { searchRecs } from '../src/lib/search';
import { isNative, onNotificationTap } from '../src/lib/native';
import { openFromNotification, tickHabit, toggleBlock } from '../src/ui/act';
import { useApp } from '../src/store';
import { ANY_DAY } from '../src/lib/model';
import type { Block, Habit, HabitLog, Recurring, Template, Todo } from '../src/lib/model';

const T = '2026-11-14'; // a Saturday
const day = (n: number) => addDays(T, n);
const ALL = [0, 1, 2, 3, 4, 5, 6];
const get = async <R extends Block | Todo>(id: string) => (await db.rec.get(id)) as R;
const todos = async (d: string) => (await byTypeDate<Todo>('todo', d)).map((t) => t.text).sort();
const blocks = async (d: string) => (await byTypeDate<Block>('block', d)).sort((a, b) => a.start - b.start);
const rule = (o: Partial<Recurring> = {}) => put<Recurring>({ id: 'rcr1', type: 'recurring', kind: 'todo', title: 'Water plants', days: ALL, from: day(-30), ...o });
let n = 0;
beforeEach(() => { useDbForTests(`planner-${n++}`); });

describe('patch', () => {
  it('two quick patches both survive, and a deleted record is left alone', async () => {
    const b = await addBlock(T, 540);
    await Promise.all([patch<Block>(b.id, { title: 'Study' }), patch<Block>(b.id, { start: 600 }), patch<Block>(b.id, { cat: 'Work' })]);
    expect(await get(b.id)).toMatchObject({ title: 'Study', start: 600, cat: 'Work' });
    await remove(b.id);
    const gone = await get(b.id);
    await patch<Block>(b.id, { title: 'late save' });
    expect(await get(b.id)).toEqual(gone);
  });
});

describe('focus timer', () => {
  const now = new Date(2026, 10, 14, 14, 20), base = { now, today: T, habits: [], doneToday: {}, blocks: [], todos: [] };
  it('plans one notification when the time is up, and none when that moment has passed', () => {
    const p = planNotifications({ ...base, focus: { blockId: 'b1', startedAt: +now - 5 * 60000, len: 25, title: 'Study' } });
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ title: 'The planned time is up', body: 'Study', at: new Date(2026, 10, 14, 14, 40), extra: { kind: 'focus', id: 'b1' } });
    expect(planNotifications({ ...base, focus: { blockId: 'b1', startedAt: +now - 25 * 60000, len: 25 } })).toHaveLength(0);
    expect(planNotifications({ ...base, focus: null })).toHaveLength(0);
  });
  it('starting and stopping asks for a new notification plan', async () => {
    const b = await addBlock(T, 540);
    let calls = 0; const off = onDirty(() => calls++);
    await startTimer({ blockId: b.id, len: 25 }); expect(calls).toBe(1);
    await stopFocus(false); expect(calls).toBe(2);
    off();
  });
  it('records how long it ran; a focus session that was running during the update at most its length', () => {
    const f = (min: number, len?: number, open?: true) => focusMinutes({ blockId: 'x', startedAt: 0, len, open }, min * 60000);
    expect([f(10, 25), f(25, 25), f(300, 25), f(300), f(0, 25)]).toEqual([10, 25, 25, 300, 1]);
    expect([f(10, 25, true), f(40, 25, true)]).toEqual([10, 40]);
  });
  it('completing the focused block stops its timer, and Undo starts the same one again', async () => {
    const b = await addBlock(T, 540, 60, { title: 'Study' }), other = await addBlock(T, 700);
    await startTimer({ blockId: b.id, len: 25 });
    const f = await getFocus();
    await setBlockDone(other, true);
    expect(await getFocus()).toEqual(f); // another block leaves the timer alone
    const undo = await setBlockDone(b, true);
    expect(await getFocus()).toBeNull();
    expect(await get<Block>(b.id)).toMatchObject({ done: true, actualDur: 1 });
    await undo();
    expect(await getFocus()).toEqual(f);
    expect(await get<Block>(b.id)).toMatchObject({ done: false, actualDur: undefined });
    await (await stopFocus(true))();
    expect(await getFocus()).toEqual(f);
    await (await removeRec(b))(); // deleting the block takes the timer with it, and Undo brings both back
    expect(await getFocus()).toEqual(f);
    expect((await get<Block>(b.id)).deleted).toBeFalsy();
  });
  it('one tap on the check does the same, with Undo on the message', async () => {
    const b = await addBlock(T, 540, 60, { title: 'Study' });
    await startTimer({ blockId: b.id, len: 25 });
    toggleBlock(b);
    await expect.poll(getFocus).toBeNull();
    expect(useApp.getState().toast).toMatchObject({ text: 'Done: Study', action: { label: 'Undo' } });
    useApp.getState().toast!.action!.run();
    await expect.poll(async () => (await getFocus())?.blockId).toBe(b.id);
  });
});

describe('carry-over', () => {
  it('looks back seven days, offers each to-do once, and can be undone', async () => {
    await addTodo(day(-1), 'Yesterday'); await addTodo(day(-7), 'A week ago'); await addTodo(day(-8), 'Too old');
    await addTodo(day(-2), 'Finished', { done: true }); await addTodo(day(-2), '  ');
    const first = await addTodo(day(-3), 'Old one');
    await carryOver(day(-2), [first]); // carried once already: only the newest copy counts
    const c = await carryCandidates(T);
    expect(c.map((t) => [t.text, t.date])).toEqual([['A week ago', day(-7)], ['Old one', day(-2)], ['Yesterday', day(-1)]]);
    const undo = await carryOver(T, c);
    expect(await todos(T)).toEqual(['A week ago', 'Old one', 'Yesterday']);
    expect(await carryCandidates(T)).toEqual([]);
    await undo();
    expect(await todos(T)).toEqual([]);
    expect((await carryCandidates(T)).map((t) => t.text)).toEqual(['A week ago', 'Old one', 'Yesterday']);
    await carryOver(T, await carryCandidates(T)); // and carrying again after Undo works
    expect(await todos(T)).toHaveLength(3);
  });
  it('a finished, deleted or dismissed one does not come back on later days', async () => {
    const a = await addTodo(day(-3), 'Done later'), b = await addTodo(day(-3), 'Deleted later'), c = await addTodo(day(-1), 'Dismissed');
    await carryOver(day(-2), [a, b]);
    await patch<Todo>(`co:${a.id}:${day(-2)}`, { done: true });
    await remove(`co:${b.id}:${day(-2)}`);
    expect((await carryCandidates(T)).map((t) => t.id)).toEqual([c.id]);
    const undo = await dismissCarry(T);
    expect(await carryCandidates(day(1))).toEqual([]);
    await undo();
    expect((await carryCandidates(T)).map((t) => t.id)).toEqual([c.id]);
  });
  it('does not touch a copy that another device already made and finished', async () => {
    const t = await addTodo(day(-1), 'Mail');
    await carryOver(T, [t]);
    await patch<Todo>(`co:${t.id}:${T}`, { done: true });
    await carryOver(T, [t]);
    expect((await get<Todo>(`co:${t.id}:${T}`)).done).toBe(true);
  });
  it('skips a repeating to-do that has its own copy today, whether that was made yet or not', async () => {
    await rule({ days: [2, 3, 5] }); // Wed, Thu, Sat
    await ensureRecurring(day(-3)); await ensureRecurring(day(-2));
    expect(await carryCandidates(T)).toEqual([]);
    await ensureRecurring(T);
    expect(await carryCandidates(T)).toEqual([]);
  });
  it('offers only the newest missed copy on a day the rule leaves out, also when a later day was looked at', async () => {
    await rule({ days: [2, 3] }); // Wed, Thu
    await ensureRecurring(day(-3)); await ensureRecurring(day(-2)); await ensureRecurring(day(4));
    expect((await carryCandidates(T)).map((t) => t.date)).toEqual([day(-2)]);
  });
});

describe('repeating items', () => {
  it('copies keep the reminder, the cue and the "when"; old rules without them still work', async () => {
    const b = await addBlock(T, 545, 50, { title: 'Study', cat: 'Study', cue: 'desk', remindLead: 5 });
    const t = await addTodo(T, 'Tablets', { time: 480, remindAt: 485, when: 'After breakfast' });
    const rb = await makeRepeat(b, ALL), rt = await makeRepeat(t, ALL);
    await put<Recurring>({ id: 'rcold', type: 'recurring', kind: 'block', title: 'Old', days: ALL, from: T });
    await ensureRecurring(day(1)); await ensureRecurring(day(1));
    expect(await get(`rc:${rb.id}:${day(1)}`)).toMatchObject({ start: 545, dur: 50, cue: 'desk', remindLead: 5, cat: 'Study', done: false });
    expect(await get(`rc:${rt.id}:${day(1)}`)).toMatchObject({ time: 480, remindAt: 485, when: 'After breakfast' });
    expect(await get(`rc:rcold:${day(1)}`)).toMatchObject({ start: 540, dur: 60, remindLead: null });
    expect(await blocks(day(1))).toHaveLength(2);
  });
  it('an item knows that it already repeats, so no second rule is made', async () => {
    const t = await addTodo(T, 'Tablets');
    expect(await ruleFor(t)).toBeUndefined();
    const r = await makeRepeat(t, ALL);
    expect((await ruleFor(t))!.id).toBe(r.id);
    expect((await makeRepeat(t, [1])).id).toBe(r.id);
    await ensureRecurring(day(1));
    expect((await ruleFor(await get<Todo>(`rc:${r.id}:${day(1)}`)))!.id).toBe(r.id);
    // A rule from before the link was stored is recognised by what it was made from.
    const b = await addBlock(T, 540, 60, { title: 'Gym' });
    await put<Recurring>({ id: 'rcold', type: 'recurring', kind: 'block', title: 'Gym', start: 540, days: ALL, from: day(1) });
    expect((await ruleFor(b))!.id).toBe('rcold');
    expect(await byType('recurring')).toHaveLength(2);
  });
  it('a carried to-do, and a copy of a stopped repeat, can repeat once and only once', async () => {
    const old = await addTodo(day(-1), 'Tablets');
    await carryOver(T, [old]);
    const co = await get<Todo>(`co:${old.id}:${T}`);
    const r = await makeRepeat(co, ALL);
    expect((await ruleFor(co))!.id).toBe(r.id);
    expect((await makeRepeat(co, ALL)).id).toBe(r.id);
    await ensureRecurring(day(1));
    expect(await todos(day(1))).toEqual(['Tablets']);
    expect(await carryCandidates(day(1))).toEqual([]); // the rule already made that day's copy
    await stopRepeating(r, day(1));
    const copy = await get<Todo>(`rc:${r.id}:${day(1)}`);
    expect(await ruleFor(copy)).toBeUndefined();
    const again = await makeRepeat(copy, ALL);
    expect(again.id).not.toBe(r.id);
    expect((await makeRepeat(copy, ALL)).id).toBe(again.id);
    await ensureRecurring(day(2));
    expect(await todos(day(2))).toEqual(['Tablets']);
    expect(await carryCandidates(day(2))).toEqual([]);
  });
  it('reminders know the copies of days that were not opened, without storing them', async () => {
    const r = await rule({ remindAt: 480, from: day(1) });
    await ensureRecurring(day(2));
    await remove(`rc:${r.id}:${day(3)}`); await ensureRecurring(day(3)); await remove(`rc:${r.id}:${day(3)}`); // deleted by the user: stays silent
    expect((await comingCopies(T, day(4))).map((x) => [x.id, (x as Todo).remindAt])).toEqual([[`rc:${r.id}:${day(1)}`, 480], [`rc:${r.id}:${day(4)}`, 480]]);
    expect(await todos(day(1))).toEqual([]);
  });
  it('a day without blocks is not saved as a template', async () => {
    expect(await saveDayAsTemplate('Nothing', T)).toBe(0);
    expect(await byType('template')).toHaveLength(0);
  });
  it('stopping clears untouched future copies only, and Undo brings everything back', async () => {
    const r = await rule();
    for (const d of [0, 1, 2, 3, 4]) await ensureRecurring(day(d));
    await patch<Todo>(`rc:${r.id}:${day(2)}`, { done: true });
    await patch<Todo>(`rc:${r.id}:${day(3)}`, { text: 'Water plants and herbs' });
    const { removed, undo } = await stopRepeating(r, T);
    expect(removed).toBe(2);
    expect([await todos(T), await todos(day(1)), await todos(day(2)), await todos(day(3)), await todos(day(4))]).toEqual([['Water plants'], [], ['Water plants'], ['Water plants and herbs'], []]);
    await undo();
    expect(await todos(day(4))).toEqual(['Water plants']);
    expect(await byType('recurring')).toHaveLength(1);
  });
});

describe('moving to another day', () => {
  it('a repeating to-do takes the place of the next day\'s copy, whether that was made yet or not', async () => {
    const r = await rule();
    await ensureRecurring(T);
    const id = `rc:${r.id}:${T}`;
    await patch<Todo>(id, { when: 'balcony first' });
    for (const made of [false, true]) {
      if (made) await ensureRecurring(day(1));
      const m = await moveItem(id, day(1));
      await ensureRecurring(T); await ensureRecurring(day(1));
      expect(await todos(T)).toEqual([]);
      expect(await todos(day(1))).toEqual(['Water plants']);
      expect((await get<Todo>(m.id)).when).toBe('balcony first');
      await m.undo();
      expect((await get<Todo>(id)).when).toBe('balcony first');
      expect((await get<Todo>(m.id)).when).toBeUndefined();
      expect([await todos(T), await todos(day(1))]).toEqual([['Water plants'], ['Water plants']]);
    }
  });
  it('a finished copy on the other day is kept, and a day the rule leaves out gets the item itself', async () => {
    const r = await rule({ days: [5, 6] }); // Sat, Sun
    await ensureRecurring(T); await ensureRecurring(day(1));
    await patch<Todo>(`rc:${r.id}:${day(1)}`, { done: true });
    await (await moveItem(`rc:${r.id}:${T}`, day(1))).undo();
    await moveItem(`rc:${r.id}:${T}`, day(1));
    expect((await byTypeDate<Todo>('todo', day(1))).map((t) => t.done)).toEqual([true]);
    const mon = await moveItem(`rc:${r.id}:${day(1)}`, day(2));
    expect(mon.id).toBe(`rc:${r.id}:${day(1)}`);
    expect(await todos(day(2))).toEqual(['Water plants']);
  });
  it('notes are never lost: next to a finished copy the moved item stays, and so it does when that copy lives elsewhere', async () => {
    const r = await rule();
    await ensureRecurring(T); await ensureRecurring(day(1)); await ensureRecurring(day(3));
    await patch<Todo>(`rc:${r.id}:${T}`, { text: 'Water plants, roses twice' });
    await patch<Todo>(`rc:${r.id}:${day(1)}`, { done: true });
    const m = await moveItem(`rc:${r.id}:${T}`, day(1));
    expect(await todos(day(1))).toEqual(['Water plants', 'Water plants, roses twice']);
    await m.undo();
    expect([await todos(T), await todos(day(1))]).toEqual([['Water plants, roses twice'], ['Water plants']]);
    await patch<Todo>(`rc:${r.id}:${day(3)}`, { date: day(5) });
    await moveItem(`rc:${r.id}:${T}`, day(3));
    expect(await todos(day(3))).toEqual(['Water plants, roses twice']);
  });
  it('Undo of a move keeps what was written since', async () => {
    const r = await rule();
    await ensureRecurring(T);
    const m = await moveItem(`rc:${r.id}:${T}`, day(1));
    await patch<Todo>(m.id, { when: 'after lunch' });
    await m.undo();
    expect((await get<Todo>(`rc:${r.id}:${T}`))).toMatchObject({ date: T, when: 'after lunch' });
    expect((await get<Todo>(m.id)).when).toBeUndefined();
  });
  it('the item a repeat was made from is not doubled either, and a focus timer follows', async () => {
    const b = await addBlock(T, 540, 60, { title: 'Study' });
    await makeRepeat(b, ALL);
    await startTimer({ blockId: b.id, len: 25 });
    const m = await moveItem(b.id, day(1));
    await ensureRecurring(day(1));
    expect(await blocks(day(1))).toHaveLength(1);
    expect((await getFocus())!.blockId).toBe(m.id);
    await m.undo();
    expect((await getFocus())!.blockId).toBe(b.id);
    expect((await blocks(T)).map((x) => x.id)).toEqual([b.id]);
  });
  it('moveUnfinished takes to-dos, and blocks only when asked, and can be undone', async () => {
    await addTodo(T, 'Open'); await addTodo(T, 'Done', { done: true });
    await addBlock(T, 600, 30, { title: 'Late one' }); await addBlock(T, 540, 30, { title: 'Did it', done: true }); await addBlock(T, 700);
    const a = await moveUnfinished(T, day(1));
    expect(a.count).toBe(1);
    expect([await todos(T), await todos(day(1)), (await blocks(day(1))).length]).toEqual([['Done'], ['Open'], 0]);
    await a.undo();
    const b = await moveUnfinished(T, day(1), { blocks: true });
    expect(b.count).toBe(2);
    expect((await blocks(day(1))).map((x) => [x.title, x.start])).toEqual([['Late one', 600]]);
    await b.undo();
    expect([await todos(T), (await blocks(T)).length, await todos(day(1))]).toEqual([['Done', 'Open'], 3, []]);
  });
});

describe('shifting, copying, templates', () => {
  it('+15 minutes moves one block, or the unfinished ones after it too, never past 23:59', async () => {
    const a = await addBlock(T, 607, 30, { title: 'a' });
    await addBlock(T, 540, 30, { title: 'before' }); await addBlock(T, 700, 30, { title: 'done', done: true }); await addBlock(T, 800, 30, { title: 'c' }); await addBlock(T, 1430, 30, { title: 'd' });
    expect((await shiftBlock(a.id, 15)).moved).toBe(1);
    const r = await shiftBlock(a.id, 15, { rest: true });
    expect((await blocks(T)).map((b) => [b.title, b.start])).toEqual([['before', 540], ['a', 637], ['done', 700], ['c', 815], ['d', 1439]]);
    expect(r.moved).toBe(3);
    await r.undo();
    expect((await blocks(T)).map((b) => b.start)).toEqual([540, 622, 700, 800, 1430]);
  });
  it('with the day starting at 04:00, blocks after midnight count as later and stay in their day', async () => {
    const a = await addBlock(T, 1380, 30, { title: 'late' }); await addBlock(T, 235, 5, { title: 'night' }); await addBlock(T, 540, 5, { title: 'morning' });
    await shiftBlock(a.id, 15, { rest: true, startHour: 4 });
    expect((await blocks(T)).map((b) => [b.title, b.start])).toEqual([['night', 239], ['morning', 540], ['late', 1395]]);
  });
  it('copyDay copies the plan as not done, once, and can be undone', async () => {
    await addBlock(T, 540, 45, { title: 'Study', cat: 'Study', cue: 'desk', remindLead: 5, done: true, log: 'ok', actualDur: 40 }); await addBlock(T, 600, 30, { title: 'Walk' }); await addBlock(T, 700);
    const to = day(3);
    await addBlock(to, 600, 60, { title: 'Walk' });
    const r = await copyDay(T, to);
    expect(r.added).toBe(1);
    expect((await blocks(to))[0]).toMatchObject({ title: 'Study', start: 540, dur: 45, cat: 'Study', cue: 'desk', remindLead: 5, done: false, log: '' });
    expect((await copyDay(T, to)).added).toBe(0);
    await r.undo();
    expect((await blocks(to)).map((b) => b.title)).toEqual(['Walk']);
    expect((await copyDay(T, T)).added).toBe(0);
  });
  it('a template keeps reminders and does not double when applied twice; old templates still apply', async () => {
    await addBlock(T, 540, 45, { title: 'Study', remindLead: 5 }); await addBlock(T, 600, 45, { title: 'Walk' });
    await saveDayAsTemplate('Day', T);
    const [t] = await byType<Template>('template');
    const r = await applyTemplate(t, day(1));
    expect([r.added, (await applyTemplate(t, day(1))).added]).toEqual([2, 0]);
    expect((await blocks(day(1))).map((b) => b.remindLead)).toEqual([5, null]);
    await r.undo();
    expect(await blocks(day(1))).toEqual([]);
    expect((await applyTemplate({ ...t, blocks: [{ start: 1, dur: 5, title: 'Old', cat: '' }] }, day(1))).added).toBe(1);
  });
  it('an empty block is dropped, one with a title or a log is not', async () => {
    const a = await addBlock(T, 1), b = await addBlock(T, 2, 5, { log: 'x' });
    expect((await dropIfEmpty(a.id))!.id).toBe(a.id);
    expect(await dropIfEmpty(b.id)).toBeNull();
    expect((await blocks(T)).map((x) => x.id)).toEqual([b.id]);
  });
});

describe('times around midnight', () => {
  it('rounding never gives 24:00', () => { expect([snap15(1439), snap15(1433), snap15(1425), snap15(7), snap15(8)]).toEqual([1425, 1425, 1425, 0, 15]); });
  it('before the day-start hour, a minute belongs to the end of the logical day', () => {
    expect([dayMin(30, 4), dayMin(240, 4), dayMin(30), dayMin(1400, 4)]).toEqual([1470, 240, 30, 1400]);
    expect(momentOf(T, 30, 4)).toEqual(new Date(2026, 10, 15, 0, 30));
    expect(momentOf(T, 30)).toEqual(new Date(2026, 10, 14, 0, 30));
  });
  it('the Now card at 00:40 shows the block after midnight, not tomorrow morning\'s hour of today', () => {
    const b = (start: number, dur = 60, done = false) => ({ start, dur, done });
    const day = [b(30), b(540), b(1410)]; // 00:30, 09:00, 23:30
    expect(nowBlock(day, 40, 4)).toBe(day[0]);
    expect(nowBlock(day.slice(1), 10, 4)).toBe(day[2]); // 23:30 for an hour is still running at 00:10
    expect(nowBlock(day.slice(1, 2), 40, 4)).toBe(day[1]); // everything is over: the open one from the morning
    expect(blockClock(day[1], 40, 4)).toMatchObject({ late: true, running: false });
    expect(blockClock(day[2], 10, 4)).toEqual({ running: true, late: false, left: 20, until: 0, frac: 40 / 60 });
    expect(blockClock(day[0], 1420, 4)).toMatchObject({ late: false, until: 50 });
    expect(blockClock(day[1], 500)).toMatchObject({ running: false, until: 40 });
  });
  it('reminders before the day-start hour ring in the night that follows', () => {
    const now = new Date(2026, 10, 14, 23, 50), b = { id: 'b', type: 'block', updatedAt: '', date: T, start: 30, dur: 30, title: 'Pack', log: '', cat: '', done: false, remindLead: 10 } as Block;
    const t = { id: 't', type: 'todo', updatedAt: '', date: T, text: 'Lights', done: false, remindAt: 60 } as Todo;
    const input = { now, today: T, habits: [], doneToday: {}, blocks: [b], todos: [t] };
    expect(planNotifications({ ...input, startHour: 4 }).map((p) => [p.at, p.extra])).toEqual([
      [new Date(2026, 10, 15, 0, 20), { kind: 'block', id: 'b', date: T }], [new Date(2026, 10, 15, 1, 0), { kind: 'todo', id: 't', date: T }]]);
    expect(planNotifications(input)).toEqual([]);
    expect(reminderTime({ ...b, remindLead: null })).toBeNull();
  });
  it('the next free start: after the last block, else the next full hour, else 09:00', () => {
    const b = (start: number, dur = 60) => ({ start, dur });
    expect(nextSlot([], null)).toBe(540);
    expect(nextSlot([b(545, 50), b(700, 25)], null)).toBe(725);
    expect(nextSlot([], 860)).toBe(900);
    expect(nextSlot([b(900)], 860)).toBe(960);
    expect(nextSlot([b(540)], 860)).toBe(900); // the last block is long over
    expect(nextSlot([b(1410)], null)).toBe(1425);
    expect(nextSlot([b(1410)], null, 4)).toBe(30);
    expect(nextSlot([], 30, 4)).toBe(60);
    expect([slotAfter(600, 45), slotAfter(1400, 60), slotAfter(1400, 60, 4)]).toEqual([645, 1425, 20]);
  });
});

describe('habits, search, reminder taps', () => {
  const habit = (o: Partial<Habit>): Habit => ({ id: 'h', type: 'habit', updatedAt: '', name: 'Water', cue: '', target: { kind: 'count', count: 3 }, restDays: [], createdOn: day(-9), order: 0, ...o });
  const value = async () => ((await db.rec.get(`hl:h:${T}`)) as unknown as HabitLog)?.value;
  it('a count goes up one per tap, also when taps are quick, and starts over at the target', async () => {
    const h = habit({});
    const r = await Promise.all([toggleHabit(h, T), toggleHabit(h, T), toggleHabit(h, T)]);
    expect(r.map((x) => x.after)).toEqual([1, 2, 3]);
    const full = await toggleHabit(h, T);
    expect([full.before, full.after, await value()]).toEqual([3, 0, 0]);
    await full.undo();
    expect(await value()).toBe(3);
  });
  it('every tick offers Undo', async () => {
    const said = () => useApp.getState().toast?.text;
    tickHabit(habit({}), T, undefined); await expect.poll(said).toBe('Water: 1 of 3');
    const yes = habit({ id: 'h2', name: 'Gym', target: { kind: 'daily' } });
    tickHabit(yes, T, undefined); await expect.poll(said).toBe('Done: Gym');
    tickHabit(yes, T, 1); await expect.poll(said).toBe('Not done: Gym');
    useApp.getState().toast!.action!.run();
    await expect.poll(async () => ((await db.rec.get(`hl:h2:${T}`)) as unknown as HabitLog).value).toBe(1);
  });
  it('search finds a cue and a "when", and shows them when they are what matched', async () => {
    await addBlock(T, 540, 60, { title: 'Read', cue: 'on the balcony' }); await addTodo(T, 'Call bank', { when: 'After lunch' });
    const recs = await db.rec.toArray();
    expect(searchRecs(recs, 'balcony').map((h) => h.text)).toEqual(['Read · on the balcony']);
    expect(searchRecs(recs, 'bank lunch').map((h) => h.text)).toEqual(['Call bank · After lunch']);
    expect(searchRecs(recs, 'read').map((h) => h.text)).toEqual(['Read']);
  });
  it('a tapped reminder opens the item on the day it is on now', async () => {
    (globalThis as { document?: unknown }).document ??= {};
    expect(notifTarget({ kind: 'todo', id: 't', date: T, more: 1 })).toEqual({ kind: 'todo', id: 't', date: T });
    expect([notifTarget(undefined), notifTarget('x'), notifTarget({ kind: 'other' })]).toEqual([null, null, null]);
    expect(isNative).toBe(false); onNotificationTap(() => {})(); // no-op in the browser
    const t = await addTodo(T, 'Call'); await patch<Todo>(t.id, { date: day(2) });
    await openFromNotification({ kind: 'todo', id: t.id, date: T });
    expect(useApp.getState()).toMatchObject({ tab: 'today', date: day(2), sheet: { kind: 'todo', props: { id: t.id } } });
    await openFromNotification({ kind: 'habit', id: 'h' });
    expect(useApp.getState()).toMatchObject({ tab: 'habits', sheet: null });
    await remove(t.id);
    await openFromNotification({ kind: 'todo', id: t.id, date: T });
    expect(useApp.getState()).toMatchObject({ tab: 'today', date: T, sheet: null });
    expect(await kvGet('carryHandled', '')).toBe('');
  });
});

describe('to-dos without a day, and steps', () => {
  it('goes to any day without its reminder, comes back, and Undo restores both', async () => {
    const t = await addTodo(T, 'Learn to solder', { time: 600, remindAt: 590 });
    const away = await placeTodo(t.id, null);
    expect(await get<Todo>(t.id)).toMatchObject({ date: ANY_DAY, undated: true, remindAt: null, time: 600 });
    expect(await todos(T)).toEqual([]);
    await away.undo(); expect(await get<Todo>(t.id)).toMatchObject({ date: T, remindAt: 590 }); expect((await get<Todo>(t.id)).undated).toBeFalsy();
    await placeTodo(t.id, null); const back = await placeTodo(t.id, day(2));
    expect(await todos(day(2))).toEqual(['Learn to solder']); expect((await get<Todo>(t.id)).undated).toBeFalsy();
    await back.undo(); expect(await get<Todo>(t.id)).toMatchObject({ date: ANY_DAY, undated: true });
  });
  it('is never offered as unfinished, not even when a copy of it was carried over before', async () => {
    const old = await addTodo(day(-2), 'Call the bank'); expect((await carryCandidates(T)).map((x) => x.text)).toEqual(['Call the bank']);
    await placeTodo(old.id, null); expect(await carryCandidates(T)).toEqual([]);
    const two = await addTodo(day(-1), 'Mend the bag'); await carryOver(day(0), [two]); await placeTodo(`co:${two.id}:${T}`, null);
    expect((await carryCandidates(T)).map((x) => x.text)).toEqual([]);
  });
  it('one that a repeat made leaves the repeat, which does not bring it back', async () => {
    const r = await rule(); await ensureRecurring(T); const id = `rc:${r.id}:${T}`, m = await placeTodo(id, null);
    await ensureRecurring(T); expect(await todos(T)).toEqual([]); expect(await get<Todo>(m.id)).toMatchObject({ date: ANY_DAY, undated: true, text: 'Water plants' });
    await m.undo(); expect(await todos(T)).toEqual(['Water plants']); expect((await get<Todo>(m.id)).deleted).toBe(true);
  });
  it('quick taps on steps all count, and the answer says when the last one is done', async () => {
    const t = await addTodo(T, 'Trip'); await addStep(t.id, 'Dates'); await addStep(t.id, 'Train');
    const [a, b] = (await get<Todo>(t.id)).steps!;
    expect(await Promise.all([toggleStep(t.id, a.id), toggleStep(t.id, b.id)])).toEqual([false, true]);
    expect((await get<Todo>(t.id)).steps!.map((s) => s.d)).toEqual([true, true]);
    const m = await placeTodo(t.id, null); expect((await get<Todo>(m.id)).steps).toHaveLength(2);
  });
});
