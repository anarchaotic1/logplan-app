/** The sleep record: what the logged nights add up to. A night belongs to the day it ended on. */
import { sleepDur } from './day';
import { addDays, dow, type ISODate } from './dates';
import type { Sleep } from './model';

/** `b` and `w` are minutes around the midnight of the night: -45 is 23:15 the evening before. */
export interface Night { date: ISODate; b: number; w: number; dur: number }
export function toNight(s: Pick<Sleep, 'date' | 'bed' | 'wake'>): Night {
  const dur = sleepDur(s), b = s.bed >= 720 ? s.bed - 1440 : s.bed;
  return { date: s.date, b, w: b + dur, dur };
}
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
export interface SleepStats {
  n: number; avg: number; bed: number; wake: number;
  /** How far bedtime and wake time usually are from their average, in minutes. */
  bedOff: number; wakeOff: number;
  hit: number;
  /** Against the same number of days before; null when fewer than three nights were logged there. */
  change: number | null;
  /** Weekend nights against weekday nights; null until there are two of each. */
  weekend: number | null;
  longest: ISODate | null; shortest: ISODate | null;
}
/** What the last `days` days up to `today` say. Null when no night was logged in them. Days without a night are left out, never counted as zero. */
export function sleepStats(all: Night[], today: ISODate, days: number, target: number): SleepStats | null {
  const from = addDays(today, 1 - days), before = addDays(from, -days);
  const N = all.filter((x) => x.date >= from && x.date <= today), P = all.filter((x) => x.date >= before && x.date < from);
  if (!N.length) return null;
  const avg = mean(N.map((x) => x.dur)), bed = mean(N.map((x) => x.b)), wake = mean(N.map((x) => x.w));
  const we = N.filter((x) => dow(x.date) > 4), wd = N.filter((x) => dow(x.date) <= 4);
  const by = [...N].sort((a, b) => a.dur - b.dur), differ = N.length > 2 && by[0].dur !== by[N.length - 1].dur;
  return {
    n: N.length, avg, bed, wake, bedOff: Math.round(mean(N.map((x) => Math.abs(x.b - bed)))), wakeOff: Math.round(mean(N.map((x) => Math.abs(x.w - wake)))),
    hit: N.filter((x) => x.dur >= target).length, change: P.length > 2 ? Math.round(avg - mean(P.map((x) => x.dur))) : null,
    weekend: we.length > 1 && wd.length > 1 ? Math.round(mean(we.map((x) => x.dur)) - mean(wd.map((x) => x.dur))) : null,
    longest: differ ? by[N.length - 1].date : null, shortest: differ ? by[0].date : null,
  };
}
