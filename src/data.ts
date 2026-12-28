/** All writes go through here so screens stay declarative. */
import { addDays, dayMin, dow, isoDate, type ISODate } from './lib/dates';
import { announceChange, byType, byTypeDate, db, kvGet, kvSet, patch, plannedBlocks, put, putAuto, remove } from './lib/db';
import { ANY_DAY, uid, type Block, type Habit, type HabitLog, type Journal, type Meal, type Rec, type Recurring, type Sleep, type Step, type Template, type TemplateBlock, type Todo, type WeekReview } from './lib/model';
import { tapValue } from './lib/habits';

/** Puts everything back as it was before the action that returned it. */
export type Undo = () => Promise<void>;
/** Puts whole records back; an id that did not exist before is removed again. */
const restore = (before: Rec[], added: string[] = []): Undo => async () => {
  await db.transaction('rw', db.rec, async () => { for (const id of added) await remove(id); for (const r of before) await put<Rec>(r); });
};

export const emptyJournal = (date: ISODate): Journal => ({ id: `journal:${date}`, type: 'journal', date, updatedAt: '', intention: '', text: '', win: '', lesson: '', ifThen: '', mood: null, energy: null, tags: [], photos: [] });

export function addBlock(date: ISODate, start: number, dur = 60, extra: Partial<Block> = {}) {
  return put<Block>({ id: uid('b'), type: 'block', date, start, dur, title: '', log: '', cat: '', done: false, remindLead: null, ...extra });
}
/** Something that happened and was not on the plan. Without a title it goes by the first line of its description. */
export function addLog(date: ISODate, start: number, dur: number, o: { title: string; log?: string; cat?: string }) {
  const log = (o.log ?? '').trim();
  return addBlock(date, start, dur, { title: o.title.trim() || nameFrom(log), log, cat: o.cat ?? '', done: true, logged: true });
}
export const nameFrom = (text: string) => text.trim().split('\n')[0].trim().slice(0, 60);
export function addTodo(date: ISODate, text: string, extra: Partial<Todo> = {}) {
  return put<Todo>({ id: uid('t'), type: 'todo', date, text, done: false, time: null, remindAt: null, ...extra });
}
const stepsOf = (t: Todo) => t.steps ?? [];
export const stepsDone = (t: Todo) => stepsOf(t).filter((s) => s.d).length;
/** Changes the steps of a to-do as they are stored, so quick taps all count. */
async function steps(id: string, change: (s: Step[]) => Step[]): Promise<Step[] | undefined> {
  return db.transaction('rw', db.rec, async () => {
    const t = (await db.rec.get(id)) as Todo | undefined;
    if (!t || t.deleted) return undefined;
    const next = change(stepsOf(t));
    await patch<Todo>(id, { steps: next.length ? next : undefined });
    return next;
  });
}
export const addStep = (id: string, text: string) => steps(id, (s) => [...s, { id: uid('s'), t: text, d: false }]);
export const renameStep = (id: string, step: string, text: string) => steps(id, (s) => s.map((x) => (x.id === step ? { ...x, t: text } : x)));
export const removeStep = (id: string, step: string) => steps(id, (s) => s.filter((x) => x.id !== step));
/** Tells whether every step is done now. */
export const toggleStep = async (id: string, step: string) => (await steps(id, (s) => s.map((x) => (x.id === step ? { ...x, d: !x.d } : x))))?.every((x) => x.d);
/** Moves a to-do to a day, or with null to no day at all. Its time stays with it, a reminder does not outlive its day.
 *  One that a repeat made leaves the repeat when it loses its day. */
export async function placeTodo(id: string, to: ISODate | null): Promise<{ id: string; undo: Undo }> {
  const cur = (await db.rec.get(id)) as Todo | undefined;
  if (!cur || cur.deleted || (to === null ? cur.undated : cur.date === to)) return { id, undo: async () => {} };
  if (to !== null && !cur.undated) return moveItem(id, to);
  if (to !== null) { await patch<Todo>(id, { date: to, undated: undefined }); return { id, undo: () => patch<Todo>(id, { date: cur.date, undated: true }) }; }
  if (!ruleIdOf(id)) { await patch<Todo>(id, { date: ANY_DAY, undated: true, remindAt: null }); return { id, undo: () => patch<Todo>(id, { date: cur.date, undated: undefined, remindAt: cur.remindAt ?? null }) }; }
  const own = uid('t');
  await db.transaction('rw', db.rec, async () => { await put<Todo>({ ...cur, id: own, date: ANY_DAY, undated: true, remindAt: null }); await remove(id); });
  return { id: own, undo: restore([cur], [own]) };
}
export async function setMain(date: ISODate, text: string) {
  const cur = (await byTypeDate<Todo>('todo', date)).find((t) => t.main);
  if (cur) return patch<Todo>(cur.id, { text });
  return addTodo(date, text, { main: true });
}
export async function saveJournal(date: ISODate, changes: Partial<Journal>) {
  const cur = ((await db.rec.get(`journal:${date}`)) as Journal | undefined);
  const base = cur && !cur.deleted ? cur : emptyJournal(date);
  const { id: _i, type: _t, date: _d, updatedAt: _u, deleted: _x, ...rest } = changes as Journal;
  void _i; void _t; void _d; void _u; void _x;
  await put<Journal>({ ...base, ...rest, deleted: undefined });
}
export async function setHabitLog(habit: Habit, date: ISODate, value: number) {
  await put<HabitLog>({ id: `hl:${habit.id}:${date}`, type: 'habitLog', date, habitId: habit.id, value });
}
/** One tap on a habit for a day. Reads the stored value itself, so quick taps on a count all count. */
export async function toggleHabit(habit: Habit, date: ISODate): Promise<{ before: number; after: number; undo: Undo }> {
  return db.transaction('rw', db.rec, async () => {
    const cur = (await db.rec.get(`hl:${habit.id}:${date}`)) as HabitLog | undefined;
    const before = cur && !cur.deleted ? cur.value : 0, after = tapValue(habit, before);
    await setHabitLog(habit, date, after);
    return { before, after, undo: () => setHabitLog(habit, date, before) };
  });
}
export function addHabit(h: Partial<Habit> & { name: string }, today: ISODate, order: number) {
  return put<Habit>({ id: uid('h'), type: 'habit', cue: '', target: { kind: 'daily' }, restDays: [], remindTime: null, createdOn: today, order, ...h });
}
export async function saveReview(monday: ISODate, c: Partial<WeekReview>) {
  await db.transaction('rw', db.rec, async () => {
    const id = `wr:${monday}`, cur = (await db.rec.get(id)) as WeekReview | undefined;
    await put<WeekReview>({ ...(cur && !cur.deleted ? cur : { id, type: 'weekReview', date: monday, good: '', drop: '', obstacle: '', plan: '' }), ...c, deleted: undefined } as WeekReview);
  });
}
export async function saveSleep(date: ISODate, bed: number, wake: number) {
  await put<Sleep>({ id: `sleep:${date}`, type: 'sleep', date, bed, wake });
}
export const tagFor = (m: number) => (m < 660 ? 'Breakfast' : m < 960 ? 'Lunch' : m < 1260 ? 'Dinner' : 'Snack');
export function addMeal(date: ISODate, time: number, name: string, tag = tagFor(time), extra: Partial<Meal> = {}) {
  return put<Meal>({ id: uid('m'), type: 'meal', date, time, name, tag, ...extra });
}
/** Photo removal is two-step so it can be undone: the id leaves the meal now, the bytes go at the next sync or app start. */
export async function detachPhoto(meal: Meal, photoId: string) {
  await patch<Meal>(meal.id, { photos: (meal.photos || []).filter((p) => p !== photoId) });
  await kvSet('photoTrash', [...new Set([...(await kvGet<string[]>('photoTrash', [])), photoId])]);
}
export async function attachPhoto(mealId: string, photoId: string) {
  const m = (await db.rec.get(mealId)) as Meal | undefined;
  if (!m || m.deleted) return;
  await patch<Meal>(mealId, { photos: [...new Set([...(m.photos || []), photoId])] });
  await kvSet('photoTrash', (await kvGet<string[]>('photoTrash', [])).filter((p) => p !== photoId));
}
/** A carried copy is `co:<original id>:<day>`, and so on for a copy of a copy; an instance of a repeating item is `rc:<rule id>:<day>`. */
export const CARRY_DAYS = 7;
const RC = /(?:^|:)rc:([^:]+):\d{4}-\d\d-\d\d/;
const ruleIdOf = (id: string) => RC.exec(id)?.[1];
const rootOf = (id: string): string => (id.startsWith('co:') ? rootOf(id.slice(3, -11)) : id);
/** The live rule an item repeats by: the one that made it, or the one made from it. A copy whose own rule was stopped can start a new one. */
const ruleOf = (id: string, live: Recurring[]) => { const named = ruleIdOf(id), root = rootOf(id); return live.find((r) => r.id === named) ?? live.find((r) => !!r.src && rootOf(r.src) === root); };
const falls = (r: Recurring, date: ISODate) => !r.deleted && r.days.includes(dow(date)) && date >= r.from;

/** Unfinished to-dos of the last seven days, each once, unless the user already handled the prompt today.
 *  Left out: anything finished, deleted or already copied later on, anything dismissed before, and a repeating to-do that has its own copy today. */
export async function carryCandidates(today: ISODate): Promise<Todo[]> {
  if ((await kvGet<string>('carryHandled', '')) === today) return [];
  return unfinishedBefore(today);
}
async function unfinishedBefore(today: ISODate): Promise<Todo[]> {
  const from = addDays(today, -CARRY_DAYS);
  const skip = new Set(await kvGet<string[]>('carrySkip', []));
  const live = await byType<Recurring>('recurring');
  const rules = new Map(live.map((r) => [r.id, r]));
  // Tombstones are read as well: a copy the user deleted must not bring its original back. A copy taken back with Undo does not count.
  const all = ((await db.rec.where('[type+date]').between(['todo', from], ['todo', '\uffff']).toArray()) as Todo[]).filter((t) => !t.undone);
  const groups = new Map<string, { rule?: string; items: Todo[] }>();
  for (const t of all) {
    const root = rootOf(t.id), rule = ruleOf(t.id, live)?.id ?? ruleIdOf(t.id), key = rule ?? root;
    if (rule && t.date > today && t.id === `rc:${rule}:${t.date}`) continue; // a copy made in advance says nothing about the past
    const g = groups.get(key) || { rule, items: [] };
    g.items.push(t); groups.set(key, g);
  }
  const out: Todo[] = [];
  for (const { rule, items } of groups.values()) {
    const last = items.reduce((a, b) => (b.date > a.date || (b.date === a.date && b.id.length > a.id.length) ? b : a));
    if (last.deleted || last.done || last.undated || last.date >= today || !last.text.trim() || skip.has(last.id)) continue;
    const r = rule ? rules.get(rule) : undefined;
    if (rule ? r && falls(r, today) : items.some((t) => t.done)) continue;
    if (live.some((q) => q.kind === 'todo' && falls(q, today) && q.title.trim() === last.text.trim())) continue; // today has the same one from a repeat
    out.push(last);
  }
  return out.sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1));
}
/** Copies the to-dos to today (the originals stay on their day as a record) and closes the prompt for today. */
export async function carryOver(today: ISODate, todos: Todo[]): Promise<Undo> {
  const handled = await kvGet<string>('carryHandled', ''), made: Todo[] = [];
  await db.transaction('rw', db.rec, async () => {
    for (const t of todos) {
      const id = `co:${t.id}:${today}`, cur = await db.rec.get(id);
      if (cur && !cur.deleted) continue; // another device was first; keep what happened to it since
      made.push(await put<Todo>({ ...t, id, date: today, done: false, carriedFrom: t.date, remindAt: null }));
    }
  });
  await kvSet('carryHandled', today);
  return async () => {
    for (const t of made) await put<Todo>({ id: t.id, type: 'todo', date: t.date, deleted: true, undone: true } as Todo);
    await kvSet('carryHandled', handled);
  };
}
/** Closes the prompt for good: the to-dos in it are not offered again on the following days. */
export async function dismissCarry(today: ISODate): Promise<Undo> {
  const handled = await kvGet<string>('carryHandled', ''), skip = await kvGet<string[]>('carrySkip', []);
  const now = await unfinishedBefore(today);
  await kvSet('carrySkip', [...new Set([...skip, ...now.map((t) => t.id)])].slice(-300));
  await kvSet('carryHandled', today);
  return async () => { await kvSet('carrySkip', skip); await kvSet('carryHandled', handled); };
}

/** The untouched copy of a repeating item on one day. */
function instanceOf(r: Recurring, date: ISODate): Block | Todo {
  const id = `rc:${r.id}:${date}`;
  return r.kind === 'block'
    ? { id, type: 'block', updatedAt: '', date, start: r.start ?? 540, dur: r.dur ?? 60, title: r.title, log: '', cat: r.cat || '', done: false, remindLead: r.remindLead ?? null, cue: r.cue }
    : { id, type: 'todo', updatedAt: '', date, text: r.title, done: false, time: r.start ?? null, remindAt: r.remindAt ?? null, ...(r.when ? { when: r.when } : {}) };
}
/** Not finished and not edited since the rule made it. */
function untouched(x: Block | Todo, r: Recurring): boolean {
  if (x.done || x.id !== `rc:${r.id}:${x.date}`) return false;
  const want = instanceOf(r, x.date) as unknown as Record<string, unknown>, have = x as unknown as Record<string, unknown>;
  const keys = r.kind === 'block' ? ['start', 'dur', 'title', 'log', 'cat', 'cue', 'remindLead'] : ['text', 'time', 'remindAt', 'when'];
  return keys.every((k) => (have[k] ?? '') === (want[k] ?? '')) && !(x as Todo).main;
}
/** Creates today's and future instances of recurring items. Ids are derived from rule and date, so two devices
 *  (or two runs) never create duplicates, and an instance the user deleted stays deleted (its tombstone exists). */
export async function ensureRecurring(date: ISODate) {
  const rules = (await byType<Recurring>('recurring')).filter((r) => falls(r, date));
  if (!rules.length) return;
  await db.transaction('rw', db.rec, async () => {
    for (const r of rules) if (!(await db.rec.get(`rc:${r.id}:${date}`))) await putAuto(instanceOf(r, date));
  });
}
/** Copies that repeating items will have between two days but that are not stored yet, because their day was not opened. Nothing is written. */
export async function comingCopies(from: ISODate, to: ISODate): Promise<(Block | Todo)[]> {
  const out: (Block | Todo)[] = [];
  for (const r of await byType<Recurring>('recurring')) for (let d = r.from > from ? r.from : from; d <= to; d = addDays(d, 1)) if (falls(r, d)) out.push(instanceOf(r, d));
  const stored = await db.rec.bulkGet(out.map((x) => x.id));
  return out.filter((_, i) => !stored[i]);
}
/** The rule an item repeats by: it is one of the rule's copies, or the item the rule was made from. */
export async function ruleFor(item: Block | Todo): Promise<Recurring | undefined> {
  const rules = (await byType<Recurring>('recurring')).filter((r) => r.kind === item.type), known = ruleOf(item.id, rules);
  if (known || ruleIdOf(item.id)) return known;
  // Rules made before `src` was stored are recognised by what they were made from.
  return rules.find((r) => !r.src && r.from === addDays(item.date, 1) && r.title === (item.type === 'block' ? item.title : item.text) && (r.start ?? null) === ((item.type === 'block' ? item.start : item.time) ?? null));
}
/** Makes an item repeat from the next day, with its reminder and its cue or "when". Returns the rule it already has, if any. */
export async function makeRepeat(item: Block | Todo, days: number[]): Promise<Recurring> {
  const has = await ruleFor(item);
  if (has) return has;
  const base = { id: uid('rc'), type: 'recurring' as const, days, from: addDays(item.date, 1), src: rootOf(item.id) };
  return put<Recurring>(item.type === 'block'
    ? { ...base, kind: 'block', title: item.title, start: item.start, dur: item.dur, cat: item.cat, cue: item.cue, remindLead: item.remindLead ?? null }
    : { ...base, kind: 'todo', title: item.text, start: item.time ?? undefined, remindAt: item.remindAt ?? null, when: item.when });
}
/** Ends a repeat and clears the copies that were already made for days after today, except finished or edited ones. */
export async function stopRepeating(rule: Recurring, today: ISODate): Promise<{ removed: number; undo: Undo }> {
  return db.transaction('rw', db.rec, async () => {
    const copies = (await byTypeDate<Block | Todo>(rule.kind, addDays(today, 1), '\uffff')).filter((x) => untouched(x, rule));
    for (const x of copies) await remove(x.id);
    await remove(rule.id);
    return { removed: copies.length, undo: restore([rule, ...copies]) };
  });
}

/** Moves a block or to-do to another day. A repeating one takes the place of that day's own copy, so it never shows up twice;
 *  if that copy is already finished or edited, it stays, and the moved one comes beside it when it holds anything of its own.
 *  Returns the id the item now has. */
export async function moveItem(id: string, to: ISODate): Promise<{ id: string; undo: Undo }> {
  const done = await db.transaction('rw', db.rec, async () => {
    const cur = (await db.rec.get(id)) as Block | Todo | undefined;
    if (!cur || cur.deleted || cur.date === to) return { id, undo: async () => {} };
    const rules = await byType<Recurring>('recurring');
    const rid = ruleOf(id, rules)?.id ?? ruleIdOf(id);
    const rule = rules.find((r) => r.id === rid);
    const slot = rid ? `rc:${rid}:${to}` : '';
    if (rid && slot !== id) {
      const there = (await db.rec.get(slot)) as Block | Todo | undefined;
      const live = !!there && !there.deleted, keep = live && !(rule && untouched(there, rule));
      // Where that copy lives on another day by now, or both hold something, the item simply changes its date.
      const free = live ? there.date === to && (!keep || (!!rule && untouched(cur, rule))) : !there && !!rule && falls(rule, to);
      if (free) {
        if (keep) { await remove(id); return { id: slot, undo: restore([cur]) }; }
        await put({ ...cur, id: slot, date: to });
        await remove(id);
        const back = live ? there : instanceOf(rule!, to);
        // What was changed since the move goes back with it.
        return { id: slot, undo: () => db.transaction('rw', db.rec, async () => { const now = (await db.rec.get(slot)) as Block | Todo | undefined; await restore([now && !now.deleted ? { ...now, id, date: cur.date } : cur, back])(); }) };
      }
    }
    await patch<Block | Todo>(id, { date: to });
    return { id, undo: () => patch<Block | Todo>(id, { date: cur.date }) };
  });
  if (done.id === id) return done;
  // A running timer follows the block to its new id.
  const follow = async (a: string, b: string) => { const f = await getFocus(); if (f?.blockId === a) await kvSet('focus', { ...f, blockId: b }); };
  await follow(id, done.id);
  return { id: done.id, undo: async () => { await done.undo(); await follow(done.id, id); } };
}
/** Moves what is not done to another day: to-dos, and blocks too when asked (at the same times). */
export async function moveUnfinished(date: ISODate, to: ISODate, what: { todos?: boolean; blocks?: boolean } = {}): Promise<{ count: number; undo: Undo }> {
  const { todos = true, blocks = false } = what;
  const items: (Block | Todo)[] = date === to ? [] : [
    ...(todos ? (await byTypeDate<Todo>('todo', date)).filter((t) => !t.done && t.text.trim()) : []),
    ...(blocks ? (await plannedBlocks(date)).filter((b) => !b.done && (b.title.trim() || b.log.trim())) : [])];
  const undos: Undo[] = [];
  for (const x of items) undos.push((await moveItem(x.id, to)).undo);
  return { count: items.length, undo: async () => { for (const u of undos.reverse()) await u(); } };
}
/** Starts a block later (or earlier) by some minutes, and with `rest` also the unfinished blocks after it. Nothing goes past 23:59
 *  (or, for a block after midnight, past the hour the next day starts). */
export async function shiftBlock(id: string, by: number, opts: { rest?: boolean; startHour?: number } = {}): Promise<{ moved: number; undo: Undo }> {
  const h = opts.startHour ?? 0, at = (b: Block) => dayMin(b.start, h);
  return db.transaction('rw', db.rec, async () => {
    const cur = (await db.rec.get(id)) as Block | undefined;
    if (!cur || cur.deleted) return { moved: 0, undo: async () => {} };
    const later = opts.rest ? (await plannedBlocks(cur.date)).filter((b) => b.id !== id && !b.done && at(b) > at(cur)) : [];
    const old: [string, number][] = [];
    for (const b of [cur, ...later]) {
      const night = at(b) >= 1440, start = Math.max(night ? 0 : h * 60, Math.min(night ? h * 60 - 1 : 1439, b.start + by));
      if (start === b.start) continue;
      old.push([b.id, b.start]);
      await patch<Block>(b.id, { start });
    }
    return { moved: old.length, undo: async () => { for (const [bid, start] of old) await patch<Block>(bid, { start }); } };
  });
}

/** Adds blocks to a day, not done yet, leaving out any that is already there with the same start and title. */
async function addPlanned(date: ISODate, blocks: TemplateBlock[]): Promise<{ added: number; undo: Undo }> {
  if (date >= isoDate(new Date())) await ensureRecurring(date); // so a repeating block counts as already there
  return db.transaction('rw', db.rec, async () => {
    const key = (b: { start: number; title: string }) => `${b.start}|${b.title.trim()}`;
    const have = new Set((await plannedBlocks(date)).map(key)), ids: string[] = [];
    for (const b of blocks) {
      if (have.has(key(b))) continue;
      have.add(key(b));
      ids.push((await addBlock(date, b.start, b.dur, { title: b.title, cat: b.cat, cue: b.cue, remindLead: b.remindLead ?? null })).id);
    }
    return { added: ids.length, undo: restore([], ids) };
  });
}
const planOf = async (date: ISODate) => (await plannedBlocks(date)).filter((b) => b.title.trim()).sort((a, b) => a.start - b.start);
export const applyTemplate = (t: Template, date: ISODate) => addPlanned(date, t.blocks);
/** Copies one day's planned blocks to another day, at the same times and not done. */
export const copyDay = async (from: ISODate, to: ISODate) => addPlanned(to, from === to ? [] : await planOf(from));
export async function saveDayAsTemplate(name: string, date: ISODate) {
  const blocks = await planOf(date);
  if (!blocks.length) return 0;
  await put<Template>({ id: uid('tp'), type: 'template', name, blocks: blocks.map((b) => ({ start: b.start, dur: b.dur, title: b.title, cat: b.cat, cue: b.cue, ...(b.remindLead != null ? { remindLead: b.remindLead } : {}) })) });
  return blocks.length;
}
/** Removes a block that ended up without a title and a log, and returns it; null when it has either (or is already gone). */
export async function dropIfEmpty(id: string): Promise<Block | null> {
  return db.transaction('rw', db.rec, async () => {
    const b = (await db.rec.get(id)) as Block | undefined;
    if (!b || b.deleted || b.title.trim() || b.log.trim()) return null;
    await remove(id);
    return b;
  });
}

/** The running timer. Only its start is kept, so nothing has to run for it to be right. On a block (`blockId`) it is as long as the block was
 *  planned (`len`); without one it has a name and a category of its own and becomes an entry when it stops. Until 2.8 this was the focus timer,
 *  which never counted past its length: a session from then has no `open`. */
export interface Focus { blockId?: string; startedAt: number; len?: number; title?: string; cat?: string; open?: true }
export const getFocus = () => kvGet<Focus | null>('focus', null);
const setFocus = async (f: Focus | null) => { await kvSet('focus', f); announceChange(); }; // announced, so its notifications are planned again or taken away
export const startTimer = (o: Omit<Focus, 'startedAt' | 'open'>) => setFocus({ ...o, startedAt: Date.now(), open: true });
/** A name or a category for the timer that is running. */
export async function renameTimer(o: Pick<Focus, 'title' | 'cat'>) { const f = await getFocus(); if (f && !f.blockId) await setFocus({ ...f, ...o }); }
/** Minutes to record for a timer. A focus session of an earlier version that ran on past its length counts as its length. */
export function focusMinutes(f: Focus, now = Date.now()): number {
  const min = Math.max(1, Math.round((now - f.startedAt) / 60000));
  return f.len && !f.open ? Math.min(min, f.len) : min;
}
/** Starts the same timer again, unless another one was started since. */
const resumeFocus = async (f: Focus) => { if (!(await getFocus())) await setFocus(f); };
/** Ends the timer. `markDone` finishes the block it runs on, with the minutes it took or the ones given. */
export async function stopFocus(markDone: boolean, minutes?: number): Promise<Undo> {
  const f = await getFocus();
  if (!f) return async () => {};
  const b = markDone && f.blockId ? ((await db.rec.get(f.blockId)) as Block | undefined) : undefined;
  if (b && !b.deleted) return setBlockDone(b, true, minutes);
  await setFocus(null);
  return () => resumeFocus(f);
}
/** Finishes or reopens a block. Finishing the block a timer runs on also stops the timer and records how long it took. */
export async function setBlockDone(b: Block, done: boolean, minutes?: number): Promise<Undo> {
  const f = await getFocus(), mine = f?.blockId === b.id ? f : null;
  await patch<Block>(b.id, done ? { done, ...(mine ? { actualDur: minutes ?? focusMinutes(mine) } : {}) } : { done, actualDur: undefined });
  if (done && mine) await setFocus(null);
  return async () => {
    await patch<Block>(b.id, { done: b.done, actualDur: b.actualDur });
    if (done && mine) await resumeFocus(mine);
  };
}
/** Deletes a record, and the timer if it ran on it. The record comes back exactly as it was. */
export async function removeRec(r: Rec): Promise<Undo> {
  const cur = (await db.rec.get(r.id)) ?? r, f = await getFocus();
  await remove(r.id);
  const mine = f?.blockId === r.id ? f : null;
  if (mine) { await kvSet('focus', null); announceChange(); }
  return async () => { await put<Rec>(cur.deleted ? r : cur); if (mine) await resumeFocus(mine); };
}
export { patch, put, remove, uid };
