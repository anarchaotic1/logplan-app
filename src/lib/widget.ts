/** The small copy of the coming days that the home screen widgets draw from. The widgets cannot read the app's database, so the app writes this after every change. */
import { addDays, type ISODate } from './dates';
import type { Block, Habit } from './model';
import type { LogMap } from './habits';

/** Yesterday (for a trip to the west) and two weeks ahead. After that the widgets ask to open the app. */
export const COPY_BACK = 1, COPY_AHEAD = 13;
/** As far back as the Habits tab counts. */
export const COPY_HABIT_DAYS = 420;
export interface CopyBlock { i: string; t: string; s: number; l: number; d: 0 | 1; c?: string }
export interface CopyDay { d: ISODate; /** Sunrise and sunset, in minutes. */ sun: [number, number]; b: CopyBlock[] }
export interface CopyHabit { i: string; n: string; k: 'daily' | 'weekly' | 'count'; /** The daily count, or the times a week. */ c: number; rest: number[]; since: ISODate; /** The date of the first value in `v`; one value a day after it. */ from: ISODate; v: number[] }
export interface WidgetCopy { v: 1; startHour: number; look: string; space: boolean; /** The app lock is on: nothing of the person's is in here. */ locked: boolean; days: CopyDay[]; habits: CopyHabit[] }

export function widgetCopy(o: { today: ISODate; startHour: number; look: string; space: boolean; locked: boolean; blocks: Block[]; habits: Habit[]; logs: Record<string, LogMap>; sun: (d: ISODate) => [number, number] }): WidgetCopy {
  const days: CopyDay[] = [], by = new Map<ISODate, Block[]>();
  for (const b of o.blocks) if (b.title.trim() || b.log.trim()) by.set(b.date, [...(by.get(b.date) ?? []), b]);
  for (let n = -COPY_BACK; n <= COPY_AHEAD; n++) {
    const d = addDays(o.today, n);
    days.push({ d, sun: o.sun(d), b: o.locked ? [] : (by.get(d) ?? []).sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1)).map((b) => ({ i: b.id, t: (b.title.trim() || b.log.trim()).slice(0, 80), s: b.start, l: b.dur, d: b.done ? 1 : 0, ...(b.cat ? { c: b.cat } : {}) })) });
  }
  const habits = o.locked ? [] : o.habits.slice(0, 3).map((h): CopyHabit => {
    const L = o.logs[h.id] ?? {}, far = addDays(o.today, -COPY_HABIT_DAYS), from = h.createdOn > far ? h.createdOn : far, v: number[] = [];
    for (let d = from; d <= o.today; d = addDays(d, 1)) v.push(L[d] ?? 0);
    return { i: h.id, n: h.name.slice(0, 40), k: h.target.kind, c: h.target.kind === 'count' ? h.target.count || 1 : h.target.kind === 'weekly' ? h.target.perWeek || 1 : 1, rest: h.restDays, since: h.createdOn, from, v };
  });
  return { v: 1, startHour: o.startHour, look: o.look, space: o.space, locked: o.locked, days, habits };
}
