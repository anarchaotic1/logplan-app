/** The day as a tape that slides under the range of one entry: what was logged above, what was planned below. The range is set with its two
 *  ends, by moving the whole piece, or with a tap on another time. Locked, the tape only scrolls. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import { dayMin, fmtMin } from '../lib/dates';
import { catColor } from '../lib/day';
import { movedTo, snapTo, withEnd, withStart, type Busy, type Span } from '../lib/logs';
import type { Block } from '../lib/model';
import type { CalEvent } from '../lib/phonecal';
import { haptic } from '../lib/native';
import { reducedNow, useApp } from '../store';
import { Icon } from './common';

const HOUR = 72, px = (m: number) => (m / 60) * HOUR;
interface Bit { id: string; s: number; l: number; title: string; color?: string; done?: boolean; n: number; of: number }
/** Things that meet share the height of their row. */
function rows(list: Omit<Bit, 'n' | 'of'>[]): Bit[] {
  const out: Bit[] = [];
  let group: Bit[] = [], end = -Infinity;
  const flush = () => { const of = Math.max(0, ...group.map((g) => g.n)) + 1; group.forEach((g) => { g.of = of; }); group = []; };
  for (const x of [...list].sort((a, b) => a.s - b.s)) {
    if (x.s >= end) flush();
    const used = group.filter((g) => g.s + g.l > x.s).map((g) => g.n);
    let n = 0; while (used.includes(n)) n++;
    const y: Bit = { ...x, n, of: 1 };
    group.push(y); out.push(y); end = Math.max(end, x.s + x.l);
  }
  flush();
  return out;
}

type Part = 'a' | 'b' | 'm';
export function Tape({ r, onChange, onEnd, blocks, logs, events, busy, from, now, color, locked }: { r: Span; onChange: (r: Span) => void; /** The finger has let go, or a key was pressed. */ onEnd?: () => void;
  blocks: Block[]; logs: Block[]; events: CalEvent[]; busy: Busy; /** Where the day starts, in minutes. */ from: number; now: number; color?: string; locked: boolean }) {
  const cats = useApp((s) => s.settings.cats), startHour = from / 60, end = r.s + r.l;
  const box = useRef<HTMLDivElement>(null), at = (m: number) => px(m - from), hours = end > from + 1560 ? 37 : 26;
  const live = useRef(r); live.current = r;
  const planned = useMemo(() => rows([...blocks.map((b) => ({ id: b.id, s: dayMin(b.start, startHour), l: b.dur, title: b.title || b.log, color: catColor(b.cat, cats), done: b.done })),
    ...events.filter((e) => !e.allDay).map((e) => ({ id: e.uid, s: dayMin(e.start, startHour), l: e.dur, title: e.title, color: 'var(--blue)' }))]), [blocks, events, cats, startHour]);
  const done = useMemo(() => rows(logs.map((b) => ({ id: b.id, s: dayMin(b.start, startHour), l: b.dur, title: b.title, color: catColor(b.cat, cats) }))), [logs, cats, startHour]);

  // Out of sight on the tape: one tap brings the range back.
  const [away, setAway] = useState<-1 | 0 | 1>(0);
  const look = () => { const t = box.current; if (t) setAway(at(live.current.s + live.current.l) < t.scrollLeft + 16 ? -1 : at(live.current.s) > t.scrollLeft + t.clientWidth - 16 ? 1 : 0); };
  const middle = () => at(live.current.s + live.current.l / 2) - box.current!.clientWidth / 2;
  useLayoutEffect(() => { box.current!.scrollLeft = middle(); look(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [from]);
  useEffect(look, [r.s, r.l]); // eslint-disable-line react-hooks/exhaustive-deps

  const grab = useRef<{ k: Part; id: number; x: number; last: number; sc: number; r: Span } | null>(null), pan = useRef<{ id: number; x: number; sc: number } | null>(null), still = useRef(false);
  const set = (next: Span) => { const c = live.current; if (next.s === c.s && next.l === c.l) return; haptic(); live.current = next; onChange(next); };
  const to = (k: Part, m: number, start: Span) => (k === 'a' ? withStart(start, Math.min(m, start.s + start.l - 5), from, now) : k === 'b' ? withEnd(start, Math.max(m, start.s + 5), from, now) : movedTo(start, m, from, now));
  const move = () => {
    const g = grab.current, t = box.current; if (!g || !t) return;
    const base = g.k === 'b' ? g.r.s + g.r.l : g.r.s;
    set(to(g.k, snapTo(base + ((g.last - g.x + t.scrollLeft - g.sc) / HOUR) * 60, busy, now), g.r));
  };
  // Near an edge the day slides along.
  const slide = () => {
    const g = grab.current, t = box.current; if (!g || !t) return;
    const b = t.getBoundingClientRect(), v = g.last < b.left + 34 ? (g.last - b.left - 34) / 7 : g.last > b.right - 34 ? (g.last - b.right + 34) / 7 : 0;
    if (v && g.last !== g.x) { t.scrollLeft += v; move(); }
    requestAnimationFrame(slide);
  };
  const down = (k: Part) => (e: RPointerEvent<HTMLElement>) => {
    if (locked || e.button || grab.current) return;
    e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); haptic();
    grab.current = { k, id: e.pointerId, x: e.clientX, last: e.clientX, sc: box.current!.scrollLeft, r: live.current };
    requestAnimationFrame(slide);
  };
  const drag = { onPointerMove: (e: RPointerEvent) => { const g = grab.current; if (g?.id === e.pointerId) { e.stopPropagation(); g.last = e.clientX; move(); } }, onPointerUp: (e: RPointerEvent) => stop(e), onPointerCancel: (e: RPointerEvent) => stop(e) };
  const stop = (e: RPointerEvent) => { if (grab.current?.id !== e.pointerId) return; grab.current = null; hush(); onEnd?.(); };
  const hush = () => { still.current = true; setTimeout(() => { still.current = false; }, 80); };
  const keys = (k: Part) => (e: KeyboardEvent) => {
    const d = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const c = live.current; set(to(k, (k === 'b' ? c.s + c.l : c.s) + d, c)); onEnd?.();
  };
  const knob = (k: 'a' | 'b', m: number, name: string) => <span role="slider" tabIndex={0} className={`kn ${k}`} aria-label={name} aria-valuemin={from} aria-valuemax={Math.max(from, now)} aria-valuenow={m} aria-valuetext={fmtMin(m)} onPointerDown={down(k)} {...drag} onKeyDown={keys(k)} />;
  const bit = (x: Bit, top: number, cls: string) => { const h = 30 / x.of, w = Math.max(4, px(x.l) - 2); return <i key={x.id} className={`tape-b ${cls}${x.done ? ' d' : ''}`} style={{ left: at(x.s), width: w, top: top + x.n * h, height: h - (x.of > 1 ? 2 : 0), ['--c' as string]: x.color ?? 'var(--muted)' }}>{w > 30 && x.of < 2 && <em>{x.title}</em>}</i>; };
  return (
    <div className="tape-w" style={{ ['--c' as string]: color ?? 'var(--accent)' }}>
      <div ref={box} className={`tape${locked ? ' lkd' : ''}`} role="group" aria-label="The day around it" tabIndex={-1} onScroll={look}
        onPointerDown={(e) => { if (e.pointerType === 'mouse' && !e.button) { pan.current = { id: e.pointerId, x: e.clientX, sc: box.current!.scrollLeft }; } }}
        onPointerMove={(e) => { const p = pan.current; if (!p || p.id !== e.pointerId || !(e.buttons & 1)) return; const d = e.clientX - p.x; if (Math.abs(d) > 4) hush(); if (still.current) box.current!.scrollLeft = p.sc - d; }}
        onPointerUp={() => { pan.current = null; }} onPointerLeave={() => { pan.current = null; }}
        onClick={(e) => {
          if (locked || still.current || (e.target as Element).closest('.tape-r')) return;
          const b = box.current!, m = from + ((e.clientX - b.getBoundingClientRect().left + b.scrollLeft) / HOUR) * 60;
          set(movedTo(live.current, snapTo(Math.floor(m / 15) * 15, busy, now), from, now)); onEnd?.();
        }}>
        <div className="tape-in" style={{ width: px(hours * 60) }}>
          <div aria-hidden="true">
            {Array.from({ length: hours }, (_, h) => <span key={h} className="tape-h" style={{ left: px(h * 60) }}>{fmtMin(from + h * 60).slice(0, 2)}</span>)}
            {done.map((x) => bit(x, 74, 'l'))}{planned.map((x) => bit(x, 110, 'p'))}
            {now < from + hours * 60 && <i className="tape-n" style={{ left: at(now) }} />}
          </div>
          <div className="tape-r" style={{ left: at(r.s), width: Math.max(2, px(r.l)) }} onPointerDown={down('m')} {...drag}>
            {locked ? <span className="tape-lk"><Icon name="lock" size={16} /></span> : <>{knob('a', r.s, 'Start')}{knob('b', end, 'End')}</>}
          </div>
        </div>
      </div>
      {away !== 0 && <button type="button" className={`tape-bk${away > 0 ? ' r' : ''}`} aria-label={`Back to ${fmtMin(r.s)}`} onClick={() => box.current!.scrollTo({ left: middle(), behavior: reducedNow() ? 'auto' : 'smooth' })}>{away > 0 ? `${fmtMin(r.s)} ›` : `‹ ${fmtMin(r.s)}`}</button>}
    </div>
  );
}
