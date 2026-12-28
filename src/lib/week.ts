/** Where the hours of a week went: planned blocks that were done, and what was logged. Unfinished blocks, calendar events and sleep are not in it. */
import { addDays, dayMin, type ISODate } from './dates';
import type { Block } from './model';

export interface WeekEntry { id: string; title: string; day: number; min: number; cat: string; logged: boolean }
export interface WeekSum {
  /** Minutes of each day, from Monday on, and of each category on each day. */
  day: number[]; cats: { cat: string; days: number[]; total: number }[];
  total: number; /** Days with anything on them. */ days: number;
  logs: WeekEntry[]; longest: WeekEntry | null; /** The day with the most hours. */ full: number;
}
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
/** `order` is how the categories follow each other when their hours are equal. */
export function weekSum(all: Block[], monday: ISODate, order: string[]): WeekSum {
  const at = new Map(Array.from({ length: 7 }, (_, i) => [addDays(monday, i), i]));
  const E: WeekEntry[] = all.filter((b) => !b.deleted && b.done && at.has(b.date) && (b.title.trim() || b.log.trim()))
    .map((b) => ({ id: b.id, title: b.title.trim() || b.log.trim().split('\n')[0], day: at.get(b.date)!, min: Math.max(0, b.logged ? b.dur : b.actualDur ?? b.dur), cat: b.cat || '', logged: !!b.logged }));
  const by = new Map<string, number[]>(), day = Array<number>(7).fill(0);
  for (const e of E) { day[e.day] += e.min; const d = by.get(e.cat) ?? Array<number>(7).fill(0); d[e.day] += e.min; by.set(e.cat, d); }
  const rank = (c: string) => { const i = order.indexOf(c); return i < 0 ? (c ? 98 : 99) : i; };
  const cats = [...by].map(([cat, days]) => ({ cat, days, total: sum(days) })).filter((c) => c.total > 0).sort((a, b) => rank(a.cat) - rank(b.cat) || (a.cat < b.cat ? -1 : 1));
  const long = (l: WeekEntry[]) => [...l].sort((a, b) => b.min - a.min || a.day - b.day);
  return { day, cats, total: sum(day), days: day.filter(Boolean).length, logs: long(E.filter((e) => e.logged)), longest: long(E)[0] ?? null, full: day.indexOf(Math.max(...day)) };
}
/** Fewer days than this are too little to compare weeks by. */
export const ENOUGH_DAYS = 4;
/** The week that is ready to look back on: this one from Sunday evening, the one before on Monday. */
export function readyWeek(today: ISODate, monday: ISODate, min: number, startHour = 0): ISODate | null {
  if (today === addDays(monday, 6)) return dayMin(min, startHour) >= 18 * 60 ? monday : null;
  return today === monday ? addDays(monday, -7) : null;
}
