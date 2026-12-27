/** What was ticked on the home screen widgets, brought into the records. The widgets keep each tick in a list of their own until it has
 *  arrived here (WidgetStore.java). Every tick has a name, and the names that were dealt with are written in the same transaction as the
 *  change itself, so that a crash at any point neither loses a tick nor counts it twice. */
import { announceChange, db, kvGet } from './lib/db';
import { parseHlc, tick, tickAt } from './lib/hlc';
import { ensureRecurring, focusMinutes, type Focus } from './data';
import type { Block, Habit, HabitLog, Rec } from './lib/model';

export interface Tick { /** Its name. */ n: string; /** When, in ms. */ at: number; kind: 'block' | 'habit'; id: string; date: string; /** The value before and after the tap: 0 or 1, or a count. */ was: number; to: number;
  /** The block as the widget knew it, in case it was never stored: a repeating one whose day has not been opened. */ title?: string; start?: number; dur?: number; cat?: string }
/** A change that was stamped with the time of its tap, until the next sync has shown whether it held. */
interface Watch { rec: string; stamp: string; was: number; to: number; full: number }
export interface TickBook { done: string[]; watch: Watch[] }
const BOOK = 'widgetTicks', EMPTY: TickBook = { done: [], watch: [] };

/** The value after a tap, when the record may have changed meanwhile. On and off are absolute; a count goes up by what was tapped, on top of what is there now. */
export function landTick(cur: number, was: number, to: number, full: number): number {
  if (to === was) return cur;
  return full <= 1 || to === 0 ? to : Math.min(full, cur + (to - was));
}
const valueOf = (r: Rec) => (r.type === 'block' ? Number((r as Block).done) : (r as HabitLog).value);
const withValue = (r: Rec, v: number): Rec => (r.type === 'block' ? { ...(r as Block), done: v > 0, ...(v ? {} : { actualDur: undefined }) } : { ...(r as HabitLog), value: v });

/** Applies ticks in the order they were made. Safe to call again with the same ones. `watch` is for a device that syncs. */
export async function applyTicks(ticks: Tick[], watch = false, now = Date.now()): Promise<number> {
  for (const d of new Set(ticks.filter((t) => t.kind === 'block' && t.id.startsWith('rc:')).map((t) => t.date))) await ensureRecurring(d);
  const changed = await db.transaction('rw', db.rec, db.kv, async () => {
    const book: TickBook = ((await db.kv.get(BOOK))?.value as TickBook) ?? EMPTY, done = new Set(book.done), watching = new Map(book.watch.map((w) => [w.rec, w]));
    let n = 0;
    for (const t of ticks) {
      if (done.has(t.n)) continue;
      done.add(t.n);
      let cur: Rec | undefined, full = 1;
      if (t.kind === 'habit') {
        const h = (await db.rec.get(t.id)) as Habit | undefined;
        if (!h || h.deleted) continue;
        if (h.target.kind === 'count') full = h.target.count || 1;
        const id = `hl:${t.id}:${t.date}`, l = (await db.rec.get(id)) as HabitLog | undefined;
        cur = l && !l.deleted ? l : { id, type: 'habitLog', date: t.date, habitId: t.id, value: 0, updatedAt: l?.updatedAt ?? '' };
      } else {
        cur = await db.rec.get(t.id);
        if (cur?.deleted) continue; // deleted since: it stays deleted
        // Its repeat was ended before the day was ever opened. The person did it, so it is written down.
        cur ??= { id: t.id, type: 'block', date: t.date, start: t.start ?? 540, dur: t.dur ?? 60, title: t.title ?? '', log: '', cat: t.cat ?? '', done: false, remindLead: null, updatedAt: '' };
      }
      const v = landTick(valueOf(cur), t.was, t.to, full);
      if (v === valueOf(cur)) continue;
      // The change counts from the moment of the tap, not from when the app was opened: something newer from another device is not overwritten.
      const at = Math.min(t.at, now), stamp = cur.updatedAt && parseHlc(cur.updatedAt).ms >= at ? tick(now) : tickAt(at);
      let next = withValue(cur, v);
      if (t.kind === 'block' && v) {
        const f = (await db.kv.get('focus'))?.value as Focus | null | undefined;
        if (f?.blockId === cur.id) { next = { ...next, actualDur: focusMinutes(f, at) } as Rec; await db.kv.put({ key: 'focus', value: null }); }
      }
      await db.rec.put({ ...next, updatedAt: stamp } as Rec);
      n++;
      if (watch) watching.set(cur.id, { rec: cur.id, stamp, was: watching.get(cur.id)?.was ?? t.was, to: t.to, full });
    }
    await db.kv.put({ key: BOOK, value: { done: [...done].slice(-Math.max(500, ticks.length)), watch: [...watching.values()] } satisfies TickBook });
    return n;
  });
  if (changed) announceChange();
  return changed;
}
export const watchedTicks = async () => (await kvGet<TickBook>(BOOK, EMPTY)).watch;
/** After a sync. Records are merged whole, so a title that was changed on the website after the tap brings its old "not done" along. The tick is put
 *  back on top of such a record, once. What the person did in this app since is left alone. */
export async function confirmTicks(before: Watch[]) {
  if (!before.length) return;
  const n = await db.transaction('rw', db.rec, db.kv, async () => {
    const book: TickBook = ((await db.kv.get(BOOK))?.value as TickBook) ?? EMPTY;
    let again = 0;
    for (const w of before) {
      const cur = await db.rec.get(w.rec);
      if (!cur || cur.deleted || cur.updatedAt === w.stamp || parseHlc(cur.updatedAt).node === parseHlc(w.stamp).node) continue;
      const v = landTick(valueOf(cur), w.was, w.to, w.full);
      if (v !== valueOf(cur)) { await db.rec.put({ ...withValue(cur, v), updatedAt: tick() } as Rec); again++; }
    }
    await db.kv.put({ key: BOOK, value: { ...book, watch: book.watch.filter((x) => !before.some((w) => w.rec === x.rec && w.stamp === x.stamp)) } satisfies TickBook });
    return again;
  });
  if (n) announceChange();
}
