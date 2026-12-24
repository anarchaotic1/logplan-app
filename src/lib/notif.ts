/** Pure notification planner: turns records into the list of notifications that should be pending.
 *  The native layer cancels what is pending and schedules this list. Only looks ahead a bounded window,
 *  so it never scans history (v1 re-read every stored week on every edit). */
import { addDays, fmtMin, momentOf, type ISODate } from './dates';
import type { Block, Habit, Todo } from './model';
import { isDone, isDue } from './habits';

export interface PlannedNotif { key: string; id: number; title: string; body: string; at: Date; extra: NotifTarget }
/** What a notification is about. It travels in the notification's extra data, so a tap can open the item. */
export interface NotifTarget { kind: 'block' | 'todo' | 'habit' | 'focus' | 'topup'; id?: string; date?: ISODate }
/** Reads the extra data back from a tapped notification; null for one from an older version or anything unexpected. */
export function notifTarget(extra: unknown): NotifTarget | null {
  const e = extra as Partial<NotifTarget> | null | undefined;
  if (!e || typeof e !== 'object' || !['block', 'todo', 'habit', 'focus', 'topup'].includes(e.kind as string)) return null;
  return { kind: e.kind!, ...(typeof e.id === 'string' ? { id: e.id } : {}), ...(typeof e.date === 'string' ? { date: e.date } : {}) };
}
export const HORIZON_DAYS = 30;
export const MAX_PENDING = 400; // Android caps pending alarms per app (about 500 on some devices)

export function nid(s: string): number { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (Math.abs(h) % 2000000000) || 1; }
/** When the reminder of a block or to-do rings, or null when it has none. */
export function reminderTime(r: Block | Todo, startHour = 0): Date | null {
  if (r.type === 'todo') return r.remindAt == null ? null : momentOf(r.date, r.remindAt, startHour);
  if (r.remindLead == null) return null;
  const d = momentOf(r.date, r.start, startHour);
  d.setMinutes(d.getMinutes() - r.remindLead);
  return d;
}

export function planNotifications(input: { now: Date; today: ISODate; habits: Habit[]; doneToday: Record<string, number>; blocks: Block[]; todos: Todo[];
  /** The running focus timer, if any: one notification when its length is over. */
  focus?: { blockId: string; startedAt: number; len?: number; title?: string } | null;
  /** The hour the user's day starts; times before it belong to the night after `date`. */
  startHour?: number }): PlannedNotif[] {
  const { now, today, focus, startHour = 0 } = input;
  const out: PlannedNotif[] = [];
  const add = (key: string, title: string, body: string, when: Date, extra: NotifTarget) => { if (when > now) out.push({ key, id: nid(key), title, body, at: when, extra }); };
  if (focus?.len) add('focus', 'Focus time is up', focus.title || 'Mark the block complete, or keep going.', new Date(focus.startedAt + focus.len * 60000), { kind: 'focus', id: focus.blockId });
  for (const b of input.blocks) {
    if (b.deleted || b.done || b.remindLead == null) continue;
    add(`block:${b.id}`, `${fmtMin(b.start)} · ${b.title || 'Planned block'}`, b.cue || 'Starting soon.', reminderTime(b, startHour)!, { kind: 'block', id: b.id, date: b.date });
  }
  for (const t of input.todos) {
    if (t.deleted || t.done || t.remindAt == null) continue;
    add(`todo:${t.id}`, 'To-do', t.text.slice(0, 120), reminderTime(t, startHour)!, { kind: 'todo', id: t.id, date: t.date });
  }
  for (const h of input.habits) {
    if (h.deleted || h.archived || h.remindTime == null) continue;
    for (let off = 0; off < HORIZON_DAYS; off++) {
      const d = addDays(today, off);
      if (!isDue(h, d)) continue;
      if (off === 0 && isDone(h, input.doneToday[h.id])) continue;
      add(`habit:${h.id}:${d}`, h.name, h.cue ? `${h.cue}` : `Time for ${h.name}.`, momentOf(d, h.remindTime, startHour), { kind: 'habit', id: h.id, date: d });
    }
  }
  out.sort((a, b) => +a.at - +b.at);
  const kept = out.slice(0, MAX_PENDING - 1);
  // Dated reminders run out if the app is never opened; say so once instead of going silent (a v1 defect).
  if (input.habits.some((h) => !h.deleted && !h.archived && h.remindTime != null)) {
    const end = momentOf(addDays(today, HORIZON_DAYS), 9 * 60);
    kept.push({ key: 'topup', id: nid('topup'), title: 'Log/Plan', body: 'Open the app to keep your habit reminders running.', at: end, extra: { kind: 'topup' } });
  }
  return kept;
}
