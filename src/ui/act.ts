/** One-tap actions shared by every screen: a haptic, an effect from the tapped check, a spoken result and Undo. */
import { db, patch, plannedBlocks } from '../lib/db';
import type { Block, Habit, Rec, Recurring, Template, Todo } from '../lib/model';
import type { NotifTarget } from '../lib/notif';
import type { ISODate } from '../lib/dates';
import { haptic } from '../lib/native';
import { finish, finishCard, finishHabit, unfinish, unfinishHabit } from '../fx';
import { useLook } from '../look';
import { goToday, useApp } from '../store';
import type { WidgetTarget } from '../widgetctl';
import { applyTemplate, carryOver, copyDay, dismissCarry, ensureRecurring, moveUnfinished, removeRec, setBlockDone, stopFocus, stopRepeating, toggleHabit, type Undo } from '../data';
import { tapValue } from '../lib/habits';

/** Shows a short message with Undo. The undo may still be on its way: the message does not wait for the write. */
export const sayUndo = (text: string, undo: Undo | Promise<Undo>) => useApp.getState().say(text, { label: 'Undo', run: () => void Promise.resolve(undo).then((u) => u()) });
const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** Finishing the block a focus timer runs on stops the timer too; Undo starts it again where it was. */
export function toggleBlock(b: Block, el?: Element | null) {
  const done = !b.done, name = b.title || b.log || 'Block', card = el?.closest('.now');
  const undo = setBlockDone(b, done);
  if (!done) unfinish(b.id, el); else if (card) finishCard(b.id, card); else finish(b.id, el);
  sayUndo(done ? `Done: ${name}` : `Not done: ${name}`, () => undo.then((u) => { unfinish(b.id); return u(); }));
}
export function toggleTodo(t: Todo, el?: Element | null) {
  const done = !t.done;
  void patch<Todo>(t.id, { done });
  if (done) finish(t.id, el); else unfinish(t.id, el);
  sayUndo(done ? `Done: ${t.text}` : `Not done: ${t.text}`, () => { unfinish(t.id); return patch<Todo>(t.id, { done: t.done }); });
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
/** Ends the focus timer from anywhere, with Undo. */
export function endFocus(done: boolean, title: string) {
  haptic(done ? 'success' : 'light');
  sayUndo(done ? `Done: ${title}` : 'Focus ended.', stopFocus(done));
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
/** Opens what a tapped reminder was about: its day and its sheet, the Habits tab, or the focus timer. */
export async function openFromNotification(t: NotifTarget) {
  const s = useApp.getState();
  if (t.kind === 'topup') return;
  useApp.setState({ viewer: null, mealOpen: null, logOpen: null, sheet: null });
  if (t.kind === 'habit') { useApp.setState({ focusHidden: true }); s.setTab('habits'); return; }
  if (t.id && t.date && !(await db.rec.get(t.id))) await ensureRecurring(t.date); // a repeating item's day may not have been opened yet
  const r = t.id ? ((await db.rec.get(t.id)) as Block | Todo | undefined) : undefined;
  s.setTab('today');
  if (!r || r.deleted) { if (t.date) s.setDate(t.date); s.say('That item is no longer there.'); return; }
  s.setDate(r.date);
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
