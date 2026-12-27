/** The first card on an empty Today: what it offers, and where each thing lands. Plain values, so the rules can be tested. */
import { freeFrom, type CalEvent } from './phonecal';

export interface Pick { id: string; name: string; dur: number; cat: string; /** Its usual hour, in minutes. */ at: number }
/** The day the first card assumes, until the person's own blocks say more: up at seven, in bed at eleven. */
export const WAKE = 420, BED = 1380;
const ALL: Pick[] = [
  { id: 'work', name: 'Work', dur: 120, cat: 'Work', at: 540 }, { id: 'study', name: 'Study', dur: 60, cat: 'Study', at: 960 }, { id: 'exercise', name: 'Exercise', dur: 45, cat: 'Health', at: 1080 },
  { id: 'lunch', name: 'Lunch', dur: 45, cat: 'Life', at: 780 }, { id: 'walk', name: 'Walk', dur: 30, cat: 'Health', at: 1020 }, { id: 'dinner', name: 'Dinner', dur: 45, cat: 'Life', at: 1200 },
  { id: 'family', name: 'Family', dur: 30, cat: 'Life', at: 1260 }, { id: 'reading', name: 'Reading', dur: 30, cat: 'Rest', at: BED - 60 }];
/** Less than three hours before bed there is little left to plan, so the card plans tomorrow. */
export const plansTomorrow = (min: number, startHour = 0) => min >= BED - 180 || min < startHour * 60;
/** The first minute the card uses: a little after now, or after getting up. */
export const firstFree = (min: number | null) => (min == null ? WAKE + 30 : Math.max(WAKE, Math.ceil((min + 20) / 15) * 15));
/** Seven things to tap (the eighth tile is "Other"). Once lunch is over, a walk stands in its place. */
export const offers = (from: number): Pick[] => ALL.filter((p) => p.id !== (from <= 870 ? 'walk' : 'lunch'));
/** Where a thing goes: at its usual hour if that is free, else in the next gap, else in the first gap of the day. Null when nothing is free any more. */
export function placeFor(p: { at: number; dur: number }, from: number, busy: { start: number; dur: number }[], events: CalEvent[]): number | null {
  const all = [...busy, ...events.filter((e) => !e.allDay && !e.free)];
  return freeFrom(Math.max(p.at, from), p.dur, all, 0, BED) ?? freeFrom(from, p.dur, all, 0, BED);
}
