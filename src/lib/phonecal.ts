/** Events from the phone's own calendars, as plain values: which day they belong to, which are shown, and how they meet the blocks.
 *  They are never records of the app: they are read again each time, and nothing here can write to a calendar. */
import { addDays, dayMin, isoDate, logicalDay, nowMin, type ISODate } from './dates';
import type { Block } from './model';
import { birthdayKey, calendarKind, isBirthday } from './birthdays';

export interface PhoneCal { id: string; name: string; account: string; color: string; /** Switched on in the phone's own calendar app. */ shown?: boolean; /** The address the calendar belongs to: it tells a calendar of birthdays or of public holidays from the others. */ owner?: string }
/** One occurrence, as PhoneCalendarPlugin.java hands it over. Times are moments (ms); the days of an all-day event are Julian day numbers. */
export interface RawEvent { id: string; /** The event a changed occurrence came from, and when it was planned at first. */ from?: string; planned?: number; repeats: boolean; cal: string; title: string; place: string;
  begin: number; end: number; allDay: boolean; startDay: number; endDay: number; /** Marked as "free" in the calendar, so it never clashes. */ free: boolean; /** Comes back every year. */ yearly?: boolean }
export interface CalEvent { /** This occurrence, and the event it belongs to. Both stay the same when the event is moved. */ uid: string; series: string; repeats: boolean; cal: string; calName: string;
  title: string; place: string; date: ISODate; start: number; dur: number; allDay: boolean; free: boolean; /** Someone's birthday: marked with a candle. */ bday?: true;
  /** Where the calendar app finds it. Only on the phone itself. */ open?: { id: string; begin: number; end: number };
  /** Where it stood when it was first seen today, if it has been moved since. */ was?: number }
export interface CalPrefs { on: boolean; /** Mark birthdays with a candle, also while all-day events are off. */ bdays: boolean; /** What the person said about one event, by series: it is a birthday, or it is not. */ marks: Record<string, boolean>; /** Calendars that are switched off. */ off: string[]; allDay: boolean; /** Send what is shown to the website with the encrypted sync. */ web: boolean; /** Hidden occurrences and whole events, by uid or series. */ hidden: string[];
  /** The line in Calendar that offers this, until it is used or closed. */ invite: boolean }
export const CAL_PREFS: CalPrefs = { on: false, bdays: true, marks: {}, off: [], allDay: true, web: false, hidden: [], invite: true };
export type EventDays = Record<ISODate, CalEvent[]>;

const DAY = 86400000;
/** The date of a Julian day number, the way Android counts them. */
export const julianDate = (j: number): ISODate => new Date((j - 2440588) * DAY).toISOString().slice(0, 10);
const byTime = (a: CalEvent, b: CalEvent) => Number(b.allDay) - Number(a.allDay) || a.start - b.start || (a.title < b.title ? -1 : a.title > b.title ? 1 : a.uid < b.uid ? -1 : 1);

/** Puts every occurrence on its day between two dates. One that lasts a day or longer is shown on each of its days, like an all-day event. */
export function eventDays(raw: RawEvent[], cals: PhoneCal[], from: ISODate, to: ISODate, startHour = 0): EventDays {
  const out: EventDays = {}, names = new Map(cals.map((c) => [c.id, c.name])), kinds = new Map(cals.map((c) => [c.id, calendarKind(c)]));
  const add = (e: CalEvent) => { if (e.date >= from && e.date <= to) (out[e.date] ||= []).push(e); };
  for (const r of raw) {
    const series = r.from || r.id, uid = r.repeats || r.from ? `${series}@${r.planned || r.begin}` : r.id;
    const base = { uid, series, repeats: r.repeats || !!r.from, cal: r.cal, calName: names.get(r.cal) ?? '', title: r.title.trim() || 'No title', place: r.place.trim(), free: r.free, open: { id: r.id, begin: r.begin, end: r.end } };
    const b = new Date(r.begin), dur = Math.max(0, Math.round((r.end - r.begin) / 60000));
    const oneDay = r.allDay ? r.startDay >= r.endDay : dur < 1440, bday = isBirthday(r.title, { kind: kinds.get(r.cal) ?? 'any', yearly: !!r.yearly, allDay: r.allDay, oneDay }) ? { bday: true as const } : {};
    if (!r.allDay && dur < 1440) { add({ ...base, ...bday, date: logicalDay(b, startHour), start: nowMin(b), dur, allDay: false }); continue; }
    const first = r.allDay ? julianDate(r.startDay) : isoDate(b), last = r.allDay ? julianDate(r.endDay) : isoDate(new Date(r.end - 1));
    for (let d = first > from ? first : from; d <= last && d <= to; d = addDays(d, 1)) add({ ...base, ...bday, date: d, start: 0, dur: 1440, allDay: true });
  }
  for (const d in out) out[d].sort(byTime);
  return out;
}
/** What is left of a day's events after the person's choices. An event that was made into a block is that block now, so it does not show beside it. */
export function shownEvents(list: CalEvent[] | undefined, p: CalPrefs, blocks: Pick<Block, 'ev'>[] = []): CalEvent[] {
  if (!p.on || !list?.length) return [];
  const made = new Set(blocks.map((b) => b.ev).filter(Boolean)), hidden = (e: CalEvent) => p.hidden.includes(e.uid) || p.hidden.includes(e.series);
  const all = list.filter((e) => !p.off.includes(e.cal)).map((e) => { const is = birthdayOf(e, p); return is === !!e.bday ? e : { ...e, bday: is ? (true as const) : undefined }; });
  // The same birthday is often in two calendars, the person's own and the one the phone makes from the contacts. It shows once, and hiding it hides both.
  const once = new Set(all.filter((e) => e.bday && hidden(e)).map((e) => birthdayKey(e.title)));
  return all.filter((e) => {
    if (hidden(e) || made.has(e.uid) || (e.allDay && !p.allDay && !e.bday)) return false;
    if (!e.bday || !e.allDay) return true;
    const k = birthdayKey(e.title);
    return !once.has(k) && !!once.add(k);
  });
}
/** Whether an event gets the candle: what the person said about it, else what was read from the calendar. */
export const birthdayOf = (e: CalEvent, p: CalPrefs): boolean => p.bdays && (p.marks[e.series] ?? !!e.bday);
/** Notes where today's events stood when they were first seen, and marks the ones that have moved since. `seen` is changed in place. */
export function markMoved(list: CalEvent[], seen: Record<string, number>): CalEvent[] {
  return list.map((e) => { if (e.allDay) return e; const was = (seen[e.uid] ??= e.start); return was === e.start ? e : { ...e, was }; });
}

type Span = { start: number; dur: number };
const meets = (a: number, al: number, b: number, bl: number) => a < b + bl && b < a + al;
/** The event a block runs into, if any. */
export const clashOf = (b: Span, events: CalEvent[], startHour = 0): CalEvent | undefined =>
  events.find((e) => !e.allDay && !e.free && meets(dayMin(b.start, startHour), b.dur, dayMin(e.start, startHour), e.dur));
/** The first time from `from` on, in quarters of an hour, where `dur` minutes are free of everything in `busy`. All in minutes of the logical day; null when the day is full. */
export function freeFrom(from: number, dur: number, busy: Span[], startHour = 0, until = 1440 + startHour * 60): number | null {
  for (let t = Math.ceil(from / 15) * 15; t + dur <= until; t += 15) if (!busy.some((x) => meets(t, dur, dayMin(x.start, startHour), x.dur))) return t;
  return null;
}
/** Where a block that runs into an event could go instead: the next free time after the event, never one that has passed. */
export function clearSpot(b: Block, e: CalEvent, blocks: Block[], events: CalEvent[], now: number | null, startHour = 0): number | null {
  const busy: Span[] = [...blocks.filter((x) => x.id !== b.id), ...events.filter((x) => !x.allDay && !x.free)];
  const t = freeFrom(Math.max(dayMin(e.start, startHour) + e.dur, now == null ? 0 : dayMin(now, startHour)), b.dur, busy, startHour);
  return t == null ? null : t % 1440;
}
/** The event that matters now: the one that is on, or the next one, if it starts before the block the Now card would show. */
export function eventNow(events: CalEvent[], block: Span | undefined, min: number, startHour = 0): CalEvent | undefined {
  const now = dayMin(min, startHour), at = (x: Span) => dayMin(x.start, startHour);
  if (block && at(block) <= now) return undefined; // a block that is on, or late, comes first
  const e = events.filter((x) => !x.allDay && at(x) + x.dur > now).sort((a, b) => at(a) - at(b))[0];
  return e && (block ? at(e) <= at(block) : at(e) <= now) ? e : undefined;
}
/** The event to mention under the block of the moment: the next one within two hours. */
export const eventSoon = (events: CalEvent[], min: number, startHour = 0): CalEvent | undefined => {
  const now = dayMin(min, startHour);
  return events.filter((x) => !x.allDay && dayMin(x.start, startHour) >= now && dayMin(x.start, startHour) - now <= 120).sort((a, b) => dayMin(a.start, startHour) - dayMin(b.start, startHour))[0];
};
