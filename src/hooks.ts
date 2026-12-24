import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { liveQuery } from 'dexie';
import { logicalDay, nowMin } from './lib/dates';
import { useApp } from './store';
import { LastResults, reuse } from './cache';

const last = new LastResults();
const keyOf = (name: string, at: string) => `${name}|${at}`;

/** What a live query has for the screen right now.
 *  `at` is the day (or month) the value belongs to, which can briefly be the one before: the old one stays until the new one has been read.
 *  `value` is undefined only while nothing has ever been read, so "still loading" is never mistaken for "empty".
 *  `fresh` is false while the value is the remembered one from an earlier visit. */
export interface Live<T> { at: string; value: T | undefined; fresh: boolean }

/** Subscribes to the query for `at`. The last result per name and `at` is kept for the life of the page, so a screen that is opened again
 *  has its content on the first frame. `before` runs once ahead of the first read (it may write). */
export function useLiveAt<T>(name: string, at: string, query: () => Promise<T>, before?: () => Promise<unknown>): Live<T> {
  const key = keyOf(name, at);
  const [s, setS] = useState<Live<T> & { key: string }>(() => ({ key, at, value: last.get<T>(key), fresh: false }));
  let cur = s;
  if (s.key !== key) {
    const hit = last.get<T>(key);
    // Seen before: show it in this very render. Never read: keep the old day on screen until the new one is here.
    if (hit !== undefined || s.value === undefined) { cur = { key, at, value: hit, fresh: false }; setS(cur); }
  }
  useEffect(() => {
    let sub: { unsubscribe(): void } | undefined, off = false;
    const go = () => {
      if (off) return;
      sub = liveQuery(query).subscribe({
        next: (v) => { const value = reuse(last.get<T>(key), v); last.set(key, value); setS((c) => (c.key === key && c.fresh && c.value === value ? c : { key, at, value, fresh: true })); },
        error: (e) => console.error(e),
      });
    };
    if (before) before().catch((e) => console.error(e)).then(go); else go();
    return () => { off = true; sub?.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return cur;
}
/** Reads a query into the memory above ahead of time, so the first visit is ready too. Does nothing when it is already there. */
export async function prime<T>(name: string, at: string, query: () => Promise<T>) {
  const key = keyOf(name, at);
  if (last.has(key)) return;
  try { const v = await query(); if (!last.has(key)) last.set(key, v); } catch { /* the screen will read it itself */ }
}
/** Remembers a value that is already in hand, for the screen that is about to open on it. */
export const remember = (name: string, at: string, value: unknown) => last.set(keyOf(name, at), value);
export const idle = (fn: () => void) => { const w = window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }; if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 1500 }); else setTimeout(fn, 300); };

/** Subscribes to a Dexie query and re-renders when the underlying rows change. `initial` stands in until the first result.
 *  With a `name` the last result is remembered per name and deps, and shown at once the next time. */
export function useLive<T>(query: () => Promise<T>, deps: unknown[], initial: T, name?: string): T {
  const key = name ? keyOf(name, deps.join('|')) : null;
  const [v, setV] = useState<{ key: string | null; v: T }>(() => ({ key, v: (key && last.has(key) ? last.get<T>(key) : initial) as T }));
  let cur = v;
  if (key !== v.key) { cur = { key, v: (key && last.has(key) ? last.get<T>(key) : initial) as T }; setV(cur); }
  useEffect(() => {
    const sub = liveQuery(query).subscribe({
      next: (n) => { if (key) last.set(key, reuse(last.get(key), n)); const got = key ? last.get<T>(key) as T : n; setV((c) => { const val = key ? got : reuse(c.v, n); return c.key === key && Object.is(c.v, val) ? c : { key, v: val }; }); },
      error: (e) => console.error(e),
    });
    return () => sub.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return cur.v;
}
/** Current logical day and minute of day; ticks on the minute and when the app returns to the foreground. */
export function useNow() {
  const startHour = useApp((s) => s.settings.startHour);
  const calc = () => { const d = new Date(); return { today: logicalDay(d, startHour), min: nowMin(d) }; };
  const [now, setNow] = useState(calc);
  useEffect(() => {
    const tickNow = () => setNow((c) => { const n = calc(); return n.today === c.today && n.min === c.min ? c : n; });
    tickNow();
    let t: ReturnType<typeof setTimeout>;
    const arm = () => { t = setTimeout(() => { tickNow(); arm(); }, 60000 - (Date.now() % 60000) + 50); };
    arm();
    const vis = () => { if (!document.hidden) tickNow(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', vis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startHour]);
  return now;
}
/** The function of the latest render behind one identity, so memoized rows are not drawn again because a handler changed. */
export function useEvent<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const ref = useRef(fn);
  useLayoutEffect(() => { ref.current = fn; });
  return useCallback((...a: A) => ref.current(...a), []);
}
/** Which way the content moved when `at` last changed while on screen: 1 forward, -1 back, 0 when the screen has just opened. */
export function useDirection(at: string): number {
  const r = useRef({ at, dir: 0 });
  if (r.current.at !== at) r.current = { at, dir: at > r.current.at ? 1 : -1 };
  return r.current.dir;
}
export function useDebounced<T extends (...a: any[]) => void>(fn: T, ms = 400): T {
  const ref = useRef(fn); ref.current = fn;
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  return useRef(((...a: any[]) => { clearTimeout(t.current); t.current = setTimeout(() => ref.current(...a), ms); }) as T).current;
}
export function useMedia(q: string): boolean {
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => { const mq = matchMedia(q); const h = () => setM(mq.matches); mq.addEventListener('change', h); return () => mq.removeEventListener('change', h); }, [q]);
  return m;
}
const still = matchMedia('(prefers-reduced-motion: reduce)'); // one query shared by every row that asks
const onStill = (f: () => void) => { still.addEventListener('change', f); return () => still.removeEventListener('change', f); };
/** Whether movement should be replaced by short fades (in-app setting first, then the system setting). */
export function useReduce(): boolean {
  const m = useApp((s) => s.settings.motion);
  const sys = useSyncExternalStore(onStill, () => still.matches, () => still.matches);
  return m === 'reduce' || (m === 'system' && sys);
}
