/** The day by the hour, with everything on it: what was planned, what was logged, the events of the calendar and a running timer.
 *  Today shows the hours around now in one card; the hour view shows the whole day. src/lib/hours.ts gives every card its place. */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import { addDays, dayMin, fmtDur, fmtMin, type ISODate } from '../lib/dates';
import type { Block, Template, Todo } from '../lib/model';
import { byType, plannedBlocks } from '../lib/db';
import { catColor, nextSlot } from '../lib/day';
import { layoutHours, type Cell, type HourItem } from '../lib/hours';
import { busyOf, freeNow, gapAt, movedTo, nowOn, snapTo, withEnd, withStart, type Span } from '../lib/logs';
import { clashOf, type CalEvent } from '../lib/phonecal';
import { addBlock, patch } from '../data';
import { useEvent, useLive, useNow } from '../hooks';
import { useSpace } from '../look';
import { haptic } from '../lib/native';
import { useApp } from '../store';
import { Check, Fold, Icon, useArrivals } from './common';
import { dateLabel, longDate } from './Day';
import { Clash, openEvent } from './Events';
import { Clocking } from './Focus';
import { openEntry, openLog } from './Log';
import { Strip } from './Strip';
import { applyTemplateNow, copyDayNow, sayUndo, toggleBlock } from './act';

type Item = HourItem & { b?: Block; e?: CalEvent };
/** Runs beside the plan: a timer that is not on a block. */
export interface Running { s: number; title: string; at: number }

/* ---------- measuring ---------- */
let pen: CanvasRenderingContext2D | null = null;
const seen = new Map<string, number>();
const measure = (k: number) => (text: string, bold: boolean) => {
  const font = `${bold ? '600 ' : ''}${(bold ? 16 : 14) * k}px Inter, system-ui, sans-serif`, key = font + text;
  let w = seen.get(key);
  if (w === undefined) { pen ??= document.createElement('canvas').getContext('2d'); if (seen.size > 2000) seen.clear(); if (pen) { pen.font = font; w = pen.measureText(text).width; } else w = text.length * 8 * k; seen.set(key, w); }
  return w;
};
/** The width of the hours and the size of the text, before the first frame and whenever either changes. */
function useSize() {
  const ref = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 0, k: 1, fonts: 0 });
  useLayoutEffect(() => {
    const el = ref.current!, look = () => setSize((c) => { const w = el.clientWidth, k = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16; return w && (c.w !== w || c.k !== k) ? { ...c, w, k } : c; });
    look();
    const ro = new ResizeObserver(look); ro.observe(el);
    let off = false;
    if (document.fonts?.status !== 'loaded') void document.fonts?.ready.then(() => { if (!off) { seen.clear(); setSize((c) => ({ ...c, fonts: c.fonts + 1 })); } });
    return () => { off = true; ro.disconnect(); };
  }, []);
  return [ref, size] as const;
}

/* ---------- the hours ---------- */
interface GridProps {
  date: ISODate; blocks: Block[]; logs: Block[]; events: CalEvent[]; timer?: Running; fresh: boolean;
  /** The clock counted from this day. */ now: number; today: boolean; startHour: number;
  from: number; to: number; /** Pixels for a quiet hour. */ hour: number;
  /** An empty place that asks what happened since the last thing. */ ghost?: Span | null;
  /** Logged entries can be moved and stretched. */ edit?: boolean;
  onHour: (m: number) => void;
}
export function HourGrid({ date, blocks, logs, events, timer, fresh, now, today, startHour, from, to, hour, ghost, edit = false, onHour }: GridProps) {
  const cats = useApp((s) => s.settings.cats), sp = useSpace(), [ref, size] = useSize();
  const items = useMemo<Item[]>(() => {
    const at = (b: { start: number }) => dayMin(b.start, startHour);
    return [
      ...blocks.map((b) => ({ id: b.id, k: 'block' as const, s: at(b), l: b.dur, title: b.title || b.log || 'Untitled', when: `${fmtMin(b.start)} · ${fmtDur(b.dur)}`, b })),
      ...logs.map((b) => ({ id: b.id, k: 'log' as const, s: at(b), l: b.dur, title: b.title || 'Logged', when: `${fmtMin(b.start)} to ${fmtMin(b.start + b.dur)}`, b })),
      ...events.filter((e) => !e.allDay).map((e) => ({ id: `ev:${e.uid}`, k: 'event' as const, s: at(e), l: e.dur, title: e.title, when: `${fmtMin(e.start)} · ${fmtDur(e.dur)}${e.was != null ? ` · was ${fmtMin(e.was)}` : ''}`, e })),
      ...(timer ? [{ id: 'timer', k: 'timer' as const, s: timer.s, l: Math.max(1, now - timer.s), title: timer.title || 'Timer', when: '0:00:00' }] : []),
      ...(ghost ? [{ id: 'ghost', k: 'ghost' as const, s: ghost.s, l: ghost.l, title: 'What did you do?', when: '' }] : []),
    ];
  }, [blocks, logs, events, timer, ghost, startHour, now]);
  const { cells, map, height } = useMemo(() => layoutHours(items, { w: size.w || 340, from, to, hour, scale: size.k, edit, measure: measure(size.k) }), [items, size, from, to, hour, edit]);
  const isNew = useArrivals(logs.map((b) => b.id), date, fresh);

  /* Moving a logged entry: the hours stay as they are until the finger lets go, then the day is laid out again. */
  const [sel, setSel] = useState<string | null>(null), [held, setHeld] = useState<{ id: string; r: Span } | null>(null);
  const grab = useRef<{ id: string; k: 'a' | 'b' | 'm'; p: number; y: number; last: number; top: number; r: Span; main: HTMLElement } | null>(null), live = useRef<{ id: string; r: Span } | null>(null), still = useRef(false);
  useEffect(() => { if (!edit) { setSel(null); setHeld(null); return; } // the entry nearest the middle of the screen has its ends out at once
    const m = document.getElementById('main')!.getBoundingClientRect(), mid = m.top + m.height / 2, list = [...ref.current!.querySelectorAll<HTMLElement>('[data-log]')].map((e) => ({ id: e.dataset.log!, d: Math.abs((e.getBoundingClientRect().top + e.getBoundingClientRect().bottom) / 2 - mid) })).sort((a, b) => a.d - b.d);
    setSel(list[0]?.id ?? null);
  }, [edit, ref]);
  const spanOf = (b: Block): Span => ({ s: dayMin(b.start, startHour), l: b.dur });
  const shape = (k: 'a' | 'b' | 'm', m: number, r: Span) => (k === 'a' ? withStart(r, Math.min(m, r.s + r.l - 5), startHour * 60, now) : k === 'b' ? withEnd(r, Math.max(m, r.s + 5), startHour * 60, now) : movedTo(r, m, startHour * 60, now));
  // Quick presses of a key build on each other, also before the first one has been written.
  const keyed = useRef<{ id: string; r: Span } | null>(null);
  useEffect(() => { const k = keyed.current, b = k && logs.find((x) => x.id === k.id); if (k && (!b || (b.dur === k.r.l && dayMin(b.start, startHour) === k.r.s))) keyed.current = null; }, [logs, startHour]);
  const store = (id: string, r: Span) => {
    const b = logs.find((x) => x.id === id);
    if (!b || (r.s === dayMin(b.start, startHour) && r.l === b.dur)) { setHeld(null); return; }
    haptic('success'); keyed.current = { id, r };
    void patch<Block>(id, { start: r.s % 1440, dur: r.l });
    sayUndo(`${b.title || 'Entry'}: ${fmtMin(r.s)} to ${fmtMin(r.s + r.l)}`, async () => patch<Block>(id, { start: b.start, dur: b.dur }));
    setTimeout(() => setHeld((h) => (h?.id === id && !grab.current ? null : h)), 600);
  };
  // What was stored is what is shown: the finger's copy is no longer needed.
  useEffect(() => { if (!held || grab.current) return; const b = logs.find((x) => x.id === held.id); if (!b || (dayMin(b.start, startHour) === held.r.s && b.dur === held.r.l)) setHeld(null); }, [logs, held, startHour]);
  const move = () => {
    const g = grab.current; if (!g) return;
    const base = g.k === 'b' ? g.r.s + g.r.l : g.r.s, busy = busyOf({ blocks, logs, events }, now, startHour, g.id);
    const m = map.min(map.y(Math.max(from, Math.min(to, base))) + g.last - g.y + g.main.scrollTop - g.top), r = shape(g.k, snapTo(m, busy, now), g.r), c = live.current;
    if (c?.id === g.id && c.r.s === r.s && c.r.l === r.l) return;
    if (c) haptic();
    live.current = { id: g.id, r }; setHeld(live.current);
  };
  const slide = () => {
    const g = grab.current; if (!g) return;
    const b = g.main.getBoundingClientRect(), v = g.last < b.top + 120 ? (g.last - b.top - 120) / 7 : g.last > b.bottom - 100 ? (g.last - b.bottom + 100) / 7 : 0;
    if (v && g.last !== g.y) { g.main.scrollTop += Math.max(-9, Math.min(9, v)); move(); }
    requestAnimationFrame(slide);
  };
  const hush = () => { still.current = true; setTimeout(() => { still.current = false; }, 90); };
  const grip = (b: Block, k: 'a' | 'b' | 'm') => ({
    onPointerDown: (e: RPointerEvent<HTMLElement>) => {
      if (e.button || grab.current) return;
      e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); haptic(); setSel(b.id);
      const main = document.getElementById('main')!;
      live.current = null; grab.current = { id: b.id, k, p: e.pointerId, y: e.clientY, last: e.clientY, top: main.scrollTop, r: spanOf(b), main };
      requestAnimationFrame(slide);
    },
    onPointerMove: (e: RPointerEvent) => { const g = grab.current; if (g?.p === e.pointerId) { g.last = e.clientY; move(); } },
    onPointerUp: (e: RPointerEvent) => drop(e), onPointerCancel: (e: RPointerEvent) => drop(e),
    onKeyDown: (e: KeyboardEvent) => {
      const d = { ArrowUp: -5, ArrowLeft: -5, ArrowDown: 5, ArrowRight: 5 }[e.key]; if (!d) return;
      e.preventDefault(); e.stopPropagation();
      const r = keyed.current?.id === b.id ? keyed.current.r : spanOf(b); setSel(b.id); store(b.id, shape(k, (k === 'b' ? r.s + r.l : r.s) + d, r));
    },
  });
  const drop = (e: RPointerEvent) => { const g = grab.current; if (g?.p !== e.pointerId) return; grab.current = null; hush(); if (live.current) store(g.id, live.current.r); live.current = null; };

  /* Press and hold a block that was planned: the tape opens on its time, to log what was done instead. */
  const press = useRef<{ t: ReturnType<typeof setTimeout>; y: number; x: number } | null>(null);
  const lift = () => { if (press.current) clearTimeout(press.current.t); press.current = null; };
  useEffect(() => lift, []);
  const hold = (e: RPointerEvent) => {
    lift();
    const el = e.target as Element, id = el.closest<HTMLElement>('[data-own]')?.dataset.own, b = id && blocks.find((x) => x.id === id);
    if (e.button || !b || el.closest('.check')) return;
    const s = dayMin(b.start, startHour); if (s >= now - 4) return;
    press.current = { x: e.clientX, y: e.clientY, t: setTimeout(() => { press.current = null; still.current = true; setTimeout(() => { still.current = false; }, 700); haptic('medium'); openLog(date, { s, l: Math.max(5, Math.min(b.dur, now - s)) }); }, 420) };
  };
  const keys = (b: Block) => (e: KeyboardEvent) => { const t = e.target as HTMLElement; if (e.key === 'x' || e.key === 'X' || (e.key === ' ' && t.classList.contains('do-title'))) { e.preventDefault(); toggleBlock(b, e.currentTarget.querySelector('.check')); } };

  const place = (c: Cell<Item>): CSSProperties => {
    const h = held?.id === c.id ? { top: map.y(Math.max(from, held.r.s)) + 1, h: Math.max(20, map.y(Math.min(to, held.r.s + held.r.l)) - map.y(Math.max(from, held.r.s)) - 3) } : c;
    return { transform: `translateY(${h.top.toFixed(1)}px)`, height: +h.h.toFixed(1), left: c.x };
  };
  const cls = (c: Cell<Item>) => `${c.one ? ' one' : ''}${c.lane ? ' in' : ''}`, head = (c: Cell<Item>): CSSProperties => ({ height: +(held?.id === c.id ? Math.max(20, map.y(Math.min(to, held.r.s + held.r.l)) - map.y(Math.max(from, held.r.s)) - 3) : c.room).toFixed(1) });
  const spare = (c: Cell<Item>) => (c.one ? 0 : Math.floor((c.room - c.need) / (19 * size.k)));
  const more = (c: Cell<Item>, text: string) => { const n = spare(c); return n > 0 && text ? <span className="tl-x" style={{ WebkitLineClamp: n }}>{text}</span> : null; };
  const on = (c: Cell<Item>) => today && c.at <= now && c.end > now;
  const cell = (c: Cell<Item>) => {
    if (c.k === 'ghost') return <button type="button" key="ghost" className="tl-ghost" style={place(c)} onClick={() => openLog(date, ghost!)}><Icon name="pen" size={17} /><span className="clip">What did you do?</span></button>;
    if (c.k === 'timer') return <div key="timer" className={`tl-log live${cls(c)}`} style={place(c)}><div className="tl-hd" style={head(c)}><span className="tl-nm"><b className="tl-tt"><span className="sr">Timer running: </span>{c.title}</b><span className="tl-w">{timer && <Clocking at={timer.at} />}</span></span></div></div>;
    if (c.k === 'event') return <button type="button" key={c.id} data-k={c.id} className={`tl-block tl-ev${cls(c)}`} style={place(c)} onClick={() => openEvent(c.e!)}><span className="tl-hd" style={head(c)}><span className="ev-ic" aria-hidden="true"><Icon name="calendar" size={18} /></span><span className="tl-nm"><span className="tl-tt" style={{ WebkitLineClamp: c.lines }}><span className="sr">Calendar event </span>{c.title}</span><span className="tl-w">{c.when}</span></span></span></button>;
    const b = c.b!;
    if (c.k === 'log') return (
      <button type="button" key={b.id} data-k={b.id} data-log={b.id} className={`tl-log${cls(c)}${edit ? ' ed' : ''}${sel === b.id ? ' sel' : ''}${held?.id === b.id ? ' held' : ''}${isNew(b.id) ? ' new' : ''}`} style={{ ...place(c), ['--c' as string]: catColor(b.cat, cats) ?? 'var(--muted)' }}
        onClick={() => { haptic(); if (edit) setSel(b.id); else openEntry(b.id); }}>
        <span className="tl-hd" style={head(c)}><span className="tl-nm"><span className="tl-tt" style={{ WebkitLineClamp: c.lines }}><span className="sr">{edit ? 'Select ' : 'Logged: '}</span>{c.title}</span><span className="tl-w">{held?.id === b.id ? `${fmtMin(held.r.s)} to ${fmtMin(held.r.s + held.r.l)}` : c.when}</span>{more(c, b.log.replace(/\n+/g, ' '))}</span></span>
      </button>);
    return (
      <div key={b.id} data-k={b.id} data-own={b.id} className={`tl-block${b.done ? ' done' : ''}${on(c) && !b.done ? ' on' : ''}${cls(c)}`} style={{ ...place(c), borderLeftColor: catColor(b.cat, cats) }} onKeyDown={keys(b)}>
        <div className="tl-hd" style={head(c)}>
          <Check on={b.done} label={`${b.done ? 'Completed' : 'Complete'}: ${b.title || b.log || 'block'}`} onToggle={(el) => toggleBlock(b, el)} />
          <button type="button" className="do-title tl-nm" onClick={() => useApp.getState().open('block', { id: b.id })}>
            <span className="tl-tt" style={{ WebkitLineClamp: c.lines }}><span className="sr">Edit block </span><span className={`tx${b.done ? ' struck' : ''}`}>{c.title}</span></span>
            <span className="tl-w">{c.when}{b.cat && <span className="sr">, {b.cat}</span>}</span>
            {more(c, [b.cat, b.cue, b.title ? b.log.replace(/\n+/g, ' ') : ''].filter(Boolean).join(' · '))}
          </button>
        </div>
      </div>);
  };
  const grips = (c: Cell<Item>) => {
    const b = c.b!, r = held?.id === b.id ? held.r : null, top = r ? map.y(Math.max(from, r.s)) + 1 : c.top, h = r ? Math.max(20, map.y(Math.min(to, r.s + r.l)) - map.y(Math.max(from, r.s)) - 3) : c.h, col = { ['--c' as string]: catColor(b.cat, cats) ?? 'var(--muted)' }, name = b.title || 'entry';
    const val = (m: number) => ({ 'aria-valuemin': from, 'aria-valuemax': to, 'aria-valuenow': Math.round(m), 'aria-valuetext': fmtMin(m) }), s = r ?? spanOf(b);
    return [
      <span key={`m${b.id}`} role="slider" tabIndex={0} className="ek m" style={{ ...col, left: c.x, top: top + Math.min(h, r ? h : c.room, c.need) / 2 - 24 }} aria-label={`Move ${name}`} {...val(s.s)} {...grip(b, 'm')}><Icon name="dots" size={20} /></span>,
      ...(sel === b.id ? (['a', 'b'] as const).map((k) => <span key={`${k}${b.id}`} role="slider" tabIndex={0} className={`kn ek ${k}${h >= 64 ? ' far' : ''}`} style={{ ...col, top: (k === 'a' ? top : top + h) - 24 }} aria-label={`${k === 'a' ? 'Start' : 'End'} of ${name}`} {...val(k === 'a' ? s.s : s.s + s.l)} {...grip(b, k)} />) : []),
    ];
  };
  const hours: number[] = []; for (let h = from; h < to; h += 60) hours.push(h);
  // An hour can be tapped where nothing stands on it, as long as that is enough for a finger.
  const free = (a: number, b: number) => { let at = a, most = 0; for (const c of [...cells].sort((x, y) => x.top - y.top)) { if (c.top >= b) break; most = Math.max(most, c.top - at); at = Math.max(at, c.top + c.h); } return Math.max(most, b - at) >= 24; };
  return (
    <div className="tl" ref={ref} style={{ height }} onPointerDown={hold} onPointerMove={(e) => { const p = press.current; if (p && Math.abs(e.clientY - p.y) + Math.abs(e.clientX - p.x) > 10) lift(); }} onPointerUp={lift} onPointerCancel={lift}
      onContextMenu={(e) => { if ((e.nativeEvent as globalThis.PointerEvent).pointerType !== 'mouse') e.preventDefault(); }} onClickCapture={(e) => { if (still.current) { still.current = false; e.stopPropagation(); e.preventDefault(); } }}>
      {size.w > 0 && <>
        {hours.map((h) => { const y = map.y(h); return (
          <div className="tl-hour" key={h} style={{ height: map.y(Math.min(to, h + 60)) - y }}>
            <span aria-hidden="true">{fmtMin(h).slice(0, 2)}</span>
            {free(y, map.y(Math.min(to, h + 60))) && <button type="button" aria-label={`${h < now ? 'Log something' : 'Add a block'} at ${fmtMin(h)}`} onClick={(e) => { haptic(); onHour(e.detail ? Math.max(h, Math.min(h + 59, map.min(e.clientY - ref.current!.getBoundingClientRect().top))) : h + 1); }} />}
          </div>); })}
        {cells.map(cell)}
        {edit && cells.filter((c) => c.k === 'log').map(grips)}
        {today && now >= from && now < to && <div className={`tl-now${cells.some((c) => c.k !== 'ghost' && c.at <= now && c.end > now) ? ' in' : ''}`} style={{ top: map.y(now) }} aria-hidden="true">{sp && <sp.Ship size={30} turn={90} flame={14} />}</div>}
      </>}
    </div>
  );
}

/** What an empty hour is for: something that happened, or something to plan. */
function useHourTap(date: ISODate, day: { blocks: Block[]; logs: Block[]; events: CalEvent[] }, now: number, startHour: number) {
  return useEvent((m: number) => {
    if (m < now) { openLog(date, gapAt(busyOf(day, now, startHour), m, startHour * 60, now)); return; }
    void addBlock(date, (Math.floor(m / 30) * 30) % 1440).then((b) => useApp.getState().open('block', { id: b.id, fresh: true }));
  });
}

/* ---------- on Today ---------- */
const WINDOW = 300;
let wide = false; // the whole day stays open while the app does
/** The one card of the day's plan: how much is done, the hours around now, and what lies before and after them in a line each. */
export const HourCard = memo(function HourCard({ date, today, list, logs, events, todos, timer, fresh, min, startHour, onHours }: { date: ISODate; today: ISODate; /** The blocks that say something. */ list: Block[]; logs: Block[]; events: CalEvent[]; todos: Todo[]; timer?: Running; fresh: boolean; min: number; startHour: number; onHours: (el?: Element | null) => void }) {
  const folded = useApp((s) => s.settings.hoursFolded), setSetting = useApp((s) => s.setSetting);
  const isToday = date === today, now = nowOn(date, today, min, startHour), day0 = startHour * 60, day1 = day0 + 1440;
  const [whole, setWholeState] = useState(wide), setWhole = (v: boolean) => { haptic(); wide = v; setWholeState(v); };
  const all = useMemo(() => {
    const at = (s: number) => dayMin(s, startHour);
    return [...list.map((b) => ({ s: at(b.start), e: at(b.start) + b.dur, title: b.title || b.log, kind: b.done ? 'done' : 'open' })), ...logs.map((b) => ({ s: at(b.start), e: at(b.start) + b.dur, title: b.title, kind: 'logged' })),
      ...events.filter((e) => !e.allDay).map((e) => ({ s: at(e.start), e: at(e.start) + e.dur, title: e.title, kind: 'event' })), ...(timer ? [{ s: timer.s, e: now, title: timer.title, kind: 'timer' }] : [])].sort((a, b) => a.s - b.s);
  }, [list, logs, events, timer, now, startHour]);
  const down = (m: number) => Math.floor(m / 60) * 60, first = all.length ? Math.max(day0, down(all[0].s)) : null;
  const a = Math.max(day0, Math.min(day1 - WINDOW, isToday ? down(now - 60) : first ?? 540)), z = a + WINDOW;
  const before = all.filter((x) => x.e <= a), after = all.filter((x) => x.s >= z), more = before.length + after.length > 0;
  const from = whole && more ? Math.min(a, first ?? a) : a, to = whole && more ? Math.min(day1, Math.max(z, Math.ceil(Math.max(...all.map((x) => x.e)) / 60) * 60)) : z;
  const n = (kind: string, name: string) => { const c = before.filter((x) => x.kind === kind).length; return c ? `${c} ${name}` : ''; };
  const ago = [n('done', 'done'), n('open', 'not done'), n('logged', 'logged'), before.some((x) => x.kind === 'event') ? `${before.filter((x) => x.kind === 'event').length} event${before.filter((x) => x.kind === 'event').length === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
  const tap = useHourTap(date, { blocks: list, logs, events }, now, startHour);
  const add = async () => { const b = await addBlock(date, nextSlot(list, isToday ? min : null, startHour)); useApp.getState().open('block', { id: b.id, fresh: true }); };
  const clashing = isToday || date > today ? list.filter((b) => !b.done && dayMin(b.start, startHour) + b.dur > now) : [];
  const over = clashing.flatMap((b) => { const e = clashOf(b, events, startHour); return e ? [{ b, e }] : []; });
  return (
    <section className="card blocks" aria-label="Your day by the hour">
      <div className="hc-top"><Strip date={date} todos={todos} blocks={list} logged={logs.length} fresh={fresh} today={today} min={min} startHour={startHour} onOpen={onHours} />
        <button type="button" className={`icon-btn bare hc-fold${folded ? ' shut' : ''}`} aria-expanded={!folded} aria-label="Hours of the day" onClick={() => { haptic(); setSetting('hoursFolded', !folded); }}><Icon name="up" size={20} /></button></div>
      {folded && over.length > 0 && <button type="button" className="hc-over" onClick={() => { haptic(); setSetting('hoursFolded', false); }}><span className="clip"><b>{over[0].b.title || over[0].b.log}</b> overlaps {over[0].e.title}{over.length > 1 && `, and ${over.length - 1} more`}</span></button>}
      <Fold open={!folded}>
      {!whole && before.length > 0 && <button type="button" className="tl-more hc-more" onClick={() => setWhole(true)}><Icon name="up" size={16} /><span className="clip">Earlier: {ago}</span></button>}
      <HourGrid date={date} blocks={list} logs={logs} events={events} timer={timer} fresh={fresh} now={now} today={isToday} startHour={startHour} from={from} to={to} hour={56} onHour={tap} />
      {!whole && after.length > 0 && <button type="button" className="tl-more hc-more" onClick={() => setWhole(true)}><Icon name="down" size={16} /><span className="clip">Later: {after.slice(0, 2).map((x) => `${x.title} ${fmtMin(x.s)}`).join(', ')}{after.length > 2 && ` and ${after.length - 2} more`}</span></button>}
      {whole && more && <button type="button" className="tl-more" onClick={() => setWhole(false)}><Icon name="up" size={16} /><span className="clip">{isToday ? 'Only the hours around now' : 'Fewer hours'}</span></button>}
      {clashing.map((b) => <Clash key={b.id} b={b} blocks={list} events={events} now={isToday ? min : null} startHour={startHour} />)}
      {fresh && list.length === 0 && <EmptyDay date={date} isToday={isToday} />}
      <div className="hc-foot">
        <button type="button" onClick={() => void add()}><span className="accent"><Icon name="plus" size={18} /></span>Add block</button>
        {date <= today && <button type="button" onClick={() => { haptic(); openLog(date); }}><span className="accent"><Icon name="pen" size={17} /></span>Log</button>}
        <button type="button" onClick={(e) => onHours(e.currentTarget)}><span className="accent"><Icon name="grow" size={17} /></span>Hour view</button>
      </div>
      </Fold>
    </section>
  );
});
/** A day without blocks can start from the day before or from a saved template. */
function EmptyDay({ date, isToday }: { date: ISODate; isToday: boolean }) {
  const prev = addDays(date, -1), where = isToday ? 'today' : longDate(date);
  const o = useLive(async () => ({ prev: (await plannedBlocks(prev)).filter((b) => b.title.trim()).length, templates: await byType<Template>('template') }), [date], null, 'empty-day');
  if (!o || (!o.prev && !o.templates.length)) return null;
  return (
    <div className="chips hc-start" role="group" aria-label="Start this day from">
      {o.prev > 0 && <button type="button" className="chip plain" onClick={() => void copyDayNow(prev, date, where)}>{isToday ? 'Copy yesterday' : 'Copy the day before'}</button>}
      {o.templates.slice(0, 4).map((t) => <button type="button" key={t.id} className="chip plain" onClick={() => void applyTemplateNow(t, date, where)}>{t.name}</button>)}
    </div>
  );
}

/* ---------- the hour view ---------- */
/** The whole day. Tap a time that is over to log it, or one that is still to come to plan it. The lock keeps what was logged in its place. */
export function HoursPage({ date, blocks, logs, events, timer, fresh, onBack }: { date: ISODate; blocks: Block[]; logs: Block[]; events: CalEvent[]; timer?: Running; fresh: boolean; onBack: () => void }) {
  const { today, min } = useNow(), startHour = useApp((s) => s.settings.startHour), say = useApp((s) => s.say), isToday = date === today, now = nowOn(date, today, min, startHour), from = startHour * 60;
  const [edit, setEdit] = useState(false), page = useRef<HTMLDivElement>(null);
  const tap = useHourTap(date, { blocks, logs, events }, now, startHour);
  const ghost = useMemo(() => (isToday && !timer ? freeNow(busyOf({ blocks, logs, events }, now, startHour), from, now) : null), [isToday, timer, blocks, logs, events, now, startHour, from]);
  const place = useCallback((node: HTMLDivElement | null) => { page.current = node; }, []);
  useLayoutEffect(() => {
    // To the time of day, or to the first thing on another day. The hours are measured by the time the page is on screen.
    const go = () => {
      const m = document.getElementById('main'), tl = page.current?.querySelector<HTMLElement>('.tl'); if (!m || !tl) return;
      const line = tl.querySelector<HTMLElement>('.tl-now'), all = [...tl.querySelectorAll<HTMLElement>('.tl-block,.tl-log')].map((e) => new DOMMatrixReadOnly(e.style.transform).m42);
      m.scrollTop = tl.offsetTop + (line ? line.offsetTop - m.clientHeight * 0.5 : Math.min(...(all.length ? all : [8 * 72])) - 90);
    };
    go(); const id = requestAnimationFrame(go); return () => cancelAnimationFrame(id);
  }, [date]);
  const lock = () => { haptic(); const v = !edit; setEdit(v); say(!v ? 'Locked. Nothing moves while you scroll.' : logs.length ? 'Tap an entry, then drag its ends or the grip.' : 'Nothing is logged on this day yet.'); };
  return (
    <div className="page hv" ref={place}>
      <header className="row hv-head">
        <button type="button" className="icon-btn" aria-label="Back to the day overview" onClick={onBack}><Icon name="left" /></button>
        <div className="col grow" style={{ gap: 0 }}><span className={`label clip${edit ? ' accent' : ''}`}>{edit ? 'Unlocked' : dateLabel(date)}</span><h1 className="clip" style={{ fontSize: '1.1875rem' }}>Hour view</h1></div>
        {date <= today && <>
          <button type="button" className={`icon-btn${edit ? ' on' : ''}`} aria-pressed={!edit} aria-label="Lock what you logged" onClick={lock}><Icon name={edit ? 'unlock' : 'lock'} size={20} /></button>
          <button type="button" className="btn lg-pen" onClick={() => { haptic(); openLog(date); }}><Icon name="pen" size={18} />Log</button>
        </>}
      </header>
      <HourGrid date={date} blocks={blocks} logs={logs} events={events} timer={timer} fresh={fresh} now={now} today={isToday} startHour={startHour} from={from} to={from + 1440} hour={72} ghost={edit ? null : ghost} edit={edit} onHour={tap} />
    </div>
  );
}
