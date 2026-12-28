/** Small pure helpers about one day's records. */
import type { Block, Sleep } from './model';
import { dayMin, type ISODate } from './dates';

const planned = (b: Block) => b.title.trim().length > 0;
/** Share of planned blocks that are done; null when nothing is planned. */
export function adherence(blocks: Block[]): { value: number; n: number; done: number } | null {
  const p = blocks.filter(planned);
  const done = p.filter((b) => b.done).length;
  return p.length ? { value: done / p.length, n: p.length, done } : null;
}
export function adherenceByDay(blocks: Block[]): Map<ISODate, { value: number; n: number; done: number }> {
  const g = new Map<ISODate, Block[]>();
  for (const b of blocks.filter(planned)) g.set(b.date, [...(g.get(b.date) || []), b]);
  return new Map([...g].map(([d, bs]) => [d, adherence(bs)!]));
}

/** Sleep is drawn on an arc that runs from 18:00 to 12:00 the next day (18 hours). */
export const SLEEP_FROM = 18 * 60, SLEEP_SPAN = 18 * 60;
/** Minute of day (0..1439) to a position 0..1 on the sleep arc; times outside the window clamp to its nearer end. */
export function sleepPos(min: number): number {
  const rel = (min - SLEEP_FROM + 1440) % 1440;
  if (rel <= SLEEP_SPAN) return rel / SLEEP_SPAN;
  return rel - SLEEP_SPAN < 1440 - rel ? 1 : 0;
}
/** Position 0..1 on the sleep arc back to a minute of day, snapped to `step` minutes. */
export function sleepMin(pos: number, step = 5): number {
  const rel = Math.round((Math.max(0, Math.min(1, pos)) * SLEEP_SPAN) / step) * step;
  return (SLEEP_FROM + rel) % 1440;
}
export const sleepDur = (s: Pick<Sleep, 'bed' | 'wake'>) => (s.wake - s.bed + 1440) % 1440;

/** Meals (v2.2). Plate groups are four yes/no marks per meal; macros are optional grams. Since 2.5.3 no screen shows the groups, macros
 *  or calories: what was logged stays stored, backed up and synced. A later version brings the groups back (GROUPS, GROUP_COLORS, mealGroups),
 *  and an optional Pro Mode the macros (MACROS, MACRO_PRESETS, macroTotals). */
export const GROUPS = ['Protein', 'Veg', 'Carbs', 'Fruit or dairy'] as const;
export const GROUP_COLORS = ['var(--accent)', 'var(--green)', 'var(--blue)', 'var(--violet)'] as const;
export const mealGroups = (m: { groups?: boolean[] }): boolean[] => [0, 1, 2, 3].map((i) => !!m.groups?.[i]);
export const MACROS = ['protein', 'carbs', 'fat'] as const;
export type MacroKey = (typeof MACROS)[number];
/** Quick sizes for entering a macro without counting: small, medium, large, in grams. */
export const MACRO_PRESETS: Record<MacroKey, [number, number, number]> = { protein: [10, 20, 35], carbs: [25, 50, 80], fat: [5, 12, 20] };
export function macroTotals(meals: { macros?: { protein: number; carbs: number; fat: number } }[]) {
  const t = { protein: 0, carbs: 0, fat: 0, logged: 0 };
  for (const m of meals) if (m.macros) { t.protein += m.macros.protein || 0; t.carbs += m.macros.carbs || 0; t.fat += m.macros.fat || 0; t.logged++; }
  return t;
}
/** The block the Now card shows: the one running or coming up next, else the first unfinished one of the day. */
export function nowBlock<T extends { start: number; dur: number; done: boolean }>(list: T[], min: number | null, startHour = 0): T | undefined {
  const at = (b: T) => dayMin(b.start, startHour);
  const open = list.filter((b) => !b.done).sort((a, b) => at(a) - at(b));
  return (min != null ? open.find((b) => at(b) + b.dur > dayMin(min, startHour)) : undefined) ?? open[0];
}
/** Where the clock stands against one block: running, late (its time has passed) or still to come, minutes left or until it starts, and the share gone. */
export function blockClock(b: { start: number; dur: number }, min: number, startHour = 0) {
  const now = dayMin(min, startHour), start = dayMin(b.start, startHour), end = start + b.dur;
  const running = start <= now && now < end, late = now >= end;
  return { running, late, left: Math.max(0, end - now), until: Math.max(0, start - now), frac: running ? (now - start) / b.dur : late ? 1 : 0 };
}
/** Latest start the app suggests on its own: a quarter of an hour before the logical day ends. */
const lastSlot = (startHour: number) => 1440 + startHour * 60 - 15;
/** Where a new block starts: when the day's last block ends, else the next full hour today, else 09:00.
 *  `min` is the clock for today and null for any other day; today never suggests a time that has already passed. */
export function nextSlot(blocks: { start: number; dur: number }[], min: number | null, startHour = 0): number {
  const end = blocks.length ? Math.max(...blocks.map((b) => dayMin(b.start, startHour) + b.dur)) : null;
  const now = min == null ? null : dayMin(min, startHour);
  const at = end != null && (now == null || end > now) ? end : now != null ? Math.ceil((now + 1) / 60) * 60 : 540;
  return Math.min(lastSlot(startHour), at) % 1440;
}
/** The start after a block that was just added. */
export const slotAfter = (start: number, dur: number, startHour = 0) => Math.min(lastSlot(startHour), dayMin(start, startHour) + dur) % 1440;

/** Each category has its own colour, always beside its name. The built-in ones are fixed; the user's own take the next free ones in the order of their list. */
const CAT_COLORS: Record<string, string> = { Work: 'accent', Study: 'blue', Health: 'green', Life: 'violet', Rest: 'muted' };
export const CAT_MORE = ['pink', 'lime', 'violet', 'blue', 'green', 'accent'] as const;
export function catColor(cat: string | undefined, cats: string[]): string | undefined {
  if (!cat) return undefined;
  const own = cats.filter((c) => !CAT_COLORS[c]), i = own.indexOf(cat);
  return `var(--${CAT_COLORS[cat] ?? (i < 0 ? 'muted' : CAT_MORE[i % CAT_MORE.length])})`;
}

/** The parts of a day, in the order they come in until the user moves one. The order is a setting, so every day has the same one. */
export const DAY_PARTS = ['now', 'blocks', 'days', 'journal', 'todos', 'sleep'] as const;
/** Up to 2.8 the strip was a part of its own above the blocks. An order that nobody changed becomes the new one; in any other the hours stand where the blocks were. */
const OLD_ORDER = 'strip,now,journal,blocks,todos,sleep';
export type DayPart = (typeof DAY_PARTS)[number];
/** A stored order made safe to use: unknown and repeated names go, and a part it does not know yet comes after the ones before it by default. */
export function dayOrder(saved: unknown): DayPart[] {
  const out = [...new Set(Array.isArray(saved) && saved.join() !== OLD_ORDER ? saved : [])].filter((p): p is DayPart => DAY_PARTS.includes(p as DayPart));
  DAY_PARTS.forEach((p, i) => { if (!out.includes(p)) out.splice(i ? out.indexOf(DAY_PARTS[i - 1]) + 1 : 0, 0, p); });
  return out;
}
/** The order with one part moved up (-1) or down (1). At the end of the list nothing changes. */
export function movePart(order: DayPart[], part: DayPart, by: -1 | 1): DayPart[] {
  const i = order.indexOf(part), j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const out = [...order];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
