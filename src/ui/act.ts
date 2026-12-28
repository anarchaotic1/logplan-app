/** One-tap actions shared by every screen: a haptic, an effect from the tapped check, a spoken result and Undo. */
import { db, patch, plannedBlocks } from '../lib/db';
import type { Block, Habit, Rec, Recurring, Template, Todo } from '../lib/model';
import type { NotifTarget } from '../lib/notif';
import { addDays, logicalDay, parseISO, type ISODate } from '../lib/dates';
import { haptic } from '../lib/native';
import { finish, finishCard, finishHabit, unfinish, unfinishHabit } from '../fx';
import { useLook } from '../look';
import { goToday, useApp } from '../store';
import type { WidgetTarget } from '../widgetctl';
import { applyTemplate, carryOver, copyDay, dismissCarry, ensureRecurring, focusMinutes, getFocus, moveUnfinished, removeRec, setBlockDone, startTimer, stopFocus, stopRepeating, toggleHabit, type Undo, placeTodo } from '../data';
import { tapValue } from '../lib/habits';

/** Shows a short message with Undo. The undo may still be on its way: the message does not wait for the write. */
export const sayUndo = (text: string, undo: Undo | Promise<Undo>) => useApp.getState().say(text, { label: 'Undo', run: () => void Promise.resolve(undo).then((u) => u()) });
const longDay = (d: ISODate) => parseISO(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** Finishing the block a timer runs on stops the timer too; Undo starts it again where it was. */
export function toggleBlock(b: Block, el?: Element | null) {
  const done = !b.done, name = b.title || b.log || 'Block', card = el?.closest('.now');
  const undo = setBlockDone(b, done);
  if (!done) unfinish(b.id, el); else if (card) finishCard(b.id, card); else finish(b.id, el);
  sayUndo(done ? `Done: ${name}` : `Not done: ${name}`, () => undo.then((u) => { unfinish(b.id); return u(); }));
}
export function toggleTodo(t: Todo, el?: Element | null) {
  // One without a day belongs to the day it was finished on.
  const done = !t.done, day = done && t.undated ? { date: logicalDay(new Date(), useApp.getState().settings.startHour), undated: undefined } : {};
  void patch<Todo>(t.id, { done, ...day });
  if (done) finish(t.id, el); else unfinish(t.id, el);
  sayUndo(done ? `Done: ${t.text}` : `Not done: ${t.text}`, () => { unfinish(t.id); return patch<Todo>(t.id, { done: t.done, ...('date' in day ? { date: t.date, undated: true } : {}) }); });
}
/** Gives a to-do another day, or none with null, and says so with Undo. */
export async function moveTodo(t: Todo, to: ISODate | null): Promise<{ id: string; undo: Undo }> {
  const { settings: { startHour } } = useApp.getState(), today = logicalDay(new Date(), startHour), moved = await placeTodo(t.id, to);
  sayUndo(to === null ? 'Kept for any day.' : `Moved to ${to === today ? 'today' : to === addDays(today, 1) ? 'tomorrow' : longDay(to)}.`, moved.undo);
  return moved;
}
/** A tap adds one to a count, or switches any other habit on; on a finished one it clears the day. */
export function tickHabit(h: Habit, date: string, cur: number | undefined, el?: Element | null, today = false) {
  const full = h.target.kind === 'count' ? h.target.count || 1 : 1, reach = tapValue(h, cur) >= full;
  if (reach) finishHabit(h.id, date, today, el, useLook.getState().look === 'space'); else unfinishHabit(h.id, date);
  void toggleHabit(h, date).then(({ after, undo }) => {
    sayUndo(h.target.kind === 'count' && after ? `${h.name}: ${after} of ${full}` : `${after ? 'Done' : 'Not done'}: ${h.name}`, undo);
  });
}
/** Delete with Undo. The record comes back exactly as it was. */
export async function removeWithUndo(r: Rec, what: string) {
  sayUndo(`${what} deleted.`, await removeRec(r));
}
/** Ends the timer from anywhere, with Undo. */
export function endFocus(done: boolean, title: string, minutes?: number) {
  haptic(done ? 'success' : 'light');
  sayUndo(done ? `Done: ${title}` : 'Timer discarded.', stopFocus(done, minutes));
}
/** Starts a timer, on a block or on its own, and shows it on Today. Only one runs at a time. */
export async function beginTimer(o: { blockId?: string; len?: number; title?: string; cat?: string }) {
  if (await getFocus()) { useApp.getState().say('A timer is already running.', { label: 'Show', run: showTimer }); return false; }
  await startTimer(o);
  haptic('medium'); showTimer();
  return true;
}
export function showTimer() {
  const s = useApp.getState();
  useApp.setState({ focusHidden: true, logOpen: null });
  goToday(logicalDay(new Date(), s.settings.startHour));
  requestAnimationFrame(() => document.getElementById('main')?.scrollTo({ top: 0, behavior: 'auto' }));
}
/** From here on a timer was most likely forgotten, so stopping it asks for the time. */
export const LONG = 180;
/** Stop: a block is finished, anything else is written down first. */
export async function stopTimer() {
  const f = await getFocus(); if (!f) return;
  haptic('medium');
  const b = f.blockId ? ((await db.rec.get(f.blockId)) as Block | undefined) : undefined, min = focusMinutes(f);
  if (f.blockId && (!b || b.deleted)) { endFocus(false, ''); return; }
  if (b && min < LONG) { sayUndo(`Done: ${b.title || b.log || 'Block'}`, stopFocus(true)); return; }
  useApp.getState().open('stop');
}
export async function carryNow(today: ISODate, todos: Todo[]) {
  const undo = await carryOver(today, todos);
  haptic('success');
  sayUndo(`${n(todos.length, 'to-do')} carried over to today.`, undo);
}
export async function dismissCarryNow(today: ISODate) {
  sayUndo('Left on their own days.', await dismissCarry(today));
}
/** Moves unfinished to-dos (and blocks, when asked) of a day to another one. `where` is how the other day is called in the message. */
export async function moveUnfinishedNow(date: ISODate, to: ISODate, where: string, blocks = false) {
  const { count, undo } = await moveUnfinished(date, to, { blocks });
  if (!count) { useApp.getState().say('Nothing unfinished to move.'); return; }
  haptic('success');
  sayUndo(`${n(count, 'item')} moved to ${where}.`, undo);
}
const added = (count: number, undo: Undo, where: string) => {
  if (!count) { useApp.getState().say(`Nothing to add: ${where} already has these blocks.`); return; }
  haptic('success');
  sayUndo(`${n(count, 'block')} added to ${where}.`, undo);
};
export async function copyDayNow(from: ISODate, to: ISODate, where: string) {
  if (!(await plannedBlocks(from)).some((b) => b.title.trim())) { useApp.getState().say('That day has no blocks to copy.'); return; }
  const r = await copyDay(from, to);
  added(r.added, r.undo, where);
}
export async function applyTemplateNow(t: Template, date: ISODate, where: string) {
  const r = await applyTemplate(t, date);
  added(r.added, r.undo, where);
}
export async function stopRepeatingNow(rule: Recurring, today: ISODate) {
  const { removed, undo } = await stopRepeating(rule, today);
  sayUndo(removed ? `Stopped repeating. ${n(removed, 'later copy', 'later copies')} removed.` : 'Stopped repeating.', undo);
}
/** Opens what a tapped reminder was about: its day and its sheet, the Habits tab, or the timer. */
export async function openFromNotification(t: NotifTarget) {
  const s = useApp.getState();
  if (t.kind === 'topup') return;
  useApp.setState({ viewer: null, mealOpen: null, logOpen: null, sheet: null });
  if (t.kind === 'focus' && !t.id) { showTimer(); return; }
  if (t.kind === 'habit') { useApp.setState({ focusHidden: true }); s.setTab('habits'); return; }
  if (t.id && t.date && !(await db.rec.get(t.id))) await ensureRecurring(t.date); // a repeating item's day may not have been opened yet
  const r = t.id ? ((await db.rec.get(t.id)) as Block | Todo | undefined) : undefined;
  s.setTab('today');
  if (!r || r.deleted) { if (t.date) s.setDate(t.date); s.say('That item is no longer there.'); return; }
  s.setDate((r as Todo).undated ? logicalDay(new Date(), s.settings.startHour) : r.date);
  if (t.kind === 'focus') useApp.setState({ focusHidden: false });
  else { useApp.setState({ focusHidden: true }); s.open(t.kind, { id: r.id }); }
}
/** Opens what a tapped widget is for: Today, the Habits tab, or a form that is ready to type in. */
export function openFromWidget(t: WidgetTarget, today: ISODate) {
  useApp.setState({ viewer: null, mealOpen: null, logOpen: null, skyOpen: null, focusHidden: true, sheet: null });
  if (t === 'habits') { useApp.getState().setTab('habits'); return; }
  goToday(today);
  if (t !== 'today') useApp.getState().open('capture', { mode: t, date: today, type: true });
}
