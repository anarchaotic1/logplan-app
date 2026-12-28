/** The time of what was logged: which stretch of a day is free, what a tap on an hour stands for, and how a range may be changed.
 *  Every minute here is a minute of the logical day (see dayMin), so 00:30 of a day that starts at 04:00 is 1470. */
import { daysBetween, dayMin, type ISODate } from './dates';
import type { Block } from './model';

/** From where, and for how long. */
export interface Span { s: number; l: number }
export type Busy = [from: number, to: number][];
export const STEP = 5;
const HOUR = 60, STICKY = 7;

/** The clock, counted from the start of `date`: past 1440 for a day before today, less than nothing for one that is still to come. */
export const nowOn = (date: ISODate, today: ISODate, min: number, startHour = 0) => daysBetween(date, today) * 1440 + dayMin(min, startHour);

/** What already has a place on a day. A block that was not ticked and is over leaves its time free: something else may have happened then. */
export function busyOf(day: { blocks: Pick<Block, 'id' | 'start' | 'dur' | 'done'>[]; logs: Pick<Block, 'id' | 'start' | 'dur'>[]; events: { start: number; dur: number; allDay?: boolean }[] }, now: number, startHour = 0, skip?: string): Busy {
  const at = (b: { start: number; dur: number }): [number, number] => { const s = dayMin(b.start, startHour); return [s, s + b.dur]; };
  return [...day.blocks.filter((b) => b.done || dayMin(b.start, startHour) + b.dur >= now).map(at), ...day.logs.filter((b) => b.id !== skip).map(at), ...day.events.filter((e) => !e.allDay).map(at)].sort((a, b) => a[0] - b[0]);
}
/** The free time around a moment, or an hour of it where a lot is free. */
export function gapAt(busy: Busy, m: number, from: number, now: number): Span {
  const top = Math.min(now, from + 1440), a = Math.max(from, ...busy.filter((b) => b[1] <= m).map((b) => b[1])), z = Math.min(top, ...busy.filter((b) => b[0] > m).map((b) => b[0]));
  if (z > a && z - a <= 150 && !busy.some((b) => b[0] <= m && b[1] > m)) return { s: a, l: Math.max(STEP, z - a) };
  const s = Math.max(a, from, Math.min(Math.floor(m / 30) * 30, top - 15));
  return { s, l: Math.max(STEP, Math.min(HOUR, (z > s ? z : top) - s)) };
}
/** The time since the last thing ended; null while something is on, or has only just ended. */
export function freeNow(busy: Busy, from: number, now: number): Span | null {
  const ends = busy.filter((b) => b[0] < now).map((b) => Math.min(b[1], now)), a = ends.length ? Math.max(...ends) : Math.max(from, now - HOUR);
  return now - a > 3 * HOUR ? { s: now - HOUR, l: HOUR } : now - a < 10 ? null : { s: a, l: now - a };
}
/** The range a new entry starts with: today the free time that ends now, or the latest free stretch before it; on a day that is over the first gap of the evening. */
export function firstRange(busy: Busy, from: number, now: number): Span {
  if (now > from + 1440) return gapAt(busy, Math.max(480, ...busy.map((b) => b[1]).filter((e) => e < 1260)) + STEP, from, now);
  const f = freeNow(busy, from, now);
  if (f) return f;
  const B = busy.filter((b) => b[0] < now);
  let z = B.length ? B[B.length - 1][0] : now;
  for (let i = B.length - 1; i > 0; i--) {
    const e = Math.max(...B.slice(0, i).map((b) => b[1]));
    if (z - e >= 10) return { s: Math.max(e, z - HOUR), l: Math.min(HOUR, z - e) };
    z = Math.min(z, B[i - 1][0]);
  }
  const s = Math.max(from, now - 30);
  return { s, l: Math.max(STEP, now - s) };
}
/** A dragged moment: steps of five minutes, and the edges of what is already there hold on to it. */
export function snapTo(m: number, busy: Busy, now: number): number {
  let best = Math.round(m / STEP) * STEP, off = STICKY + 0.01;
  for (const e of [...busy.flat(), now]) if (Math.abs(m - e) < off) { best = e; off = Math.abs(m - e); }
  return best;
}
/** The latest moment a range may end: now, and half a day past the end of its own day. */
export const roof = (from: number, now: number) => Math.min(now, from + 2160);
/** The range with another start. The end stays, unless the start has gone past it. */
export function withStart(r: Span, m: number, from: number, now: number): Span {
  const top = roof(from, now), s = Math.max(from, Math.min(m, top - STEP, from + 1440 - STEP)), e = r.s + r.l;
  return { s, l: (s < e ? Math.min(e, top) : Math.min(top, s + 30)) - s };
}
/** The range with another end. A clock time that is not after the start belongs to the next day. */
export function withEnd(r: Span, m: number, from: number, now: number): Span {
  const e = m <= r.s ? m + 1440 : m, top = roof(from, now);
  return { s: r.s, l: Math.max(STEP, Math.min(e, top) - r.s) };
}
/** The whole range somewhere else, as long as it was. */
export function movedTo(r: Span, m: number, from: number, now: number): Span {
  return { s: Math.max(from, Math.min(m, roof(from, now) - r.l, from + 1440 - STEP)), l: r.l };
}
export const words = (t: string) => (t.trim().match(/\S+/g) ?? []).length;
