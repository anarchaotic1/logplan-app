/** Logging what was not planned: the fields with the tape, and one entry on a page of its own. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { addDays, dayMin, fmtDur, fmtMin, logicalDay, nowMin, parseHM, type ISODate } from '../lib/dates';
import { db } from '../lib/db';
import type { Block } from '../lib/model';
import { catColor } from '../lib/day';
import { busyOf, firstRange, nowOn, withEnd, withStart, words, type Busy, type Span } from '../lib/logs';
import type { CalEvent } from '../lib/phonecal';
import { addLog, dropIfEmpty, getFocus, nameFrom, stopFocus, type Focus, patch, put, remove } from '../data';
import { loadHours } from '../queries';
import { useDebounced, useLive, useNow, useReduce } from '../hooks';
import { FADE, LEAVE, SCREEN } from '../motion';
import { haptic } from '../lib/native';
import { useApp } from '../store';
import { AutoText, Icon } from './common';
import { longDate } from './Day';
import { useEvents } from './Events';
import { focusSoon } from './Focus';
import { useDraft } from './Sheets';
import { Tape } from './Tape';
import { beginTimer, endFocus, LONG, removeWithUndo, sayUndo } from './act';

const EMPTY: { blocks: Block[]; logs: Block[] } = { blocks: [], logs: [] };
/** Everything the tape shows of one day, and the clock counted from that day. `ready` is false until the day has been read. */
export function useLogDay(date: ISODate, skip?: string): { ready: boolean; blocks: Block[]; logs: Block[]; events: CalEvent[]; busy: Busy; from: number; now: number } {
  const { today, min } = useNow(), startHour = useApp((s) => s.settings.startHour);
  const got = useLive(() => loadHours(date), [date], null, 'log-day'), { blocks: all, logs: logged } = got ?? EMPTY;
  const blocks = useMemo(() => all.filter((b) => b.title.trim() || b.log.trim()), [all]), logs = useMemo(() => logged.filter((b) => b.id !== skip), [logged, skip]);
  const events = useEvents(date, all), now = nowOn(date, today, min, startHour);
  const busy = useMemo(() => busyOf({ blocks, logs, events }, now, startHour), [blocks, logs, events, now, startHour]);
  return { ready: !!got, blocks, logs, events, busy, from: startHour * 60, now };
}

/** A time as large figures. The phone's own clock opens on a tap; the figures stay in the app's own way of writing a time. */
const Clock = ({ value, onChange, label, disabled }: { value: number; onChange: (m: number) => void; label: string; disabled?: boolean }) => {
  const d = useDraft(fmtMin(value), (v) => { onChange(parseHM(v)); }, 700, (v) => /^\d\d:\d\d$/.test(v));
  return <label className="lg-t"><b aria-hidden="true">{fmtMin(value)}</b><input type="time" aria-label={label} disabled={disabled} {...d.input} /></label>;
};
function When({ r, from, now, onRange, locked, onLock, onEarlier }: { r: Span; from: number; now: number; onRange: (r: Span) => void; locked: boolean; onLock: () => void; /** A start that is still to come today was most likely yesterday. */ onEarlier?: (m: number) => boolean }) {
  const end = r.s + r.l, startHour = from / 60;
  return (
    <div className={`lg-when${locked ? ' lkd' : ''}`}>
      <Clock label="Start" value={r.s % 1440} disabled={locked} onChange={(m) => { const at = dayMin(m, startHour); if (at > now && onEarlier?.(at)) return; onRange(withStart(r, at, from, now)); }} />
      <span className="muted">to</span>
      <Clock label="End" value={end % 1440} disabled={locked} onChange={(m) => {
        const at = dayMin(m, startHour), next = withEnd(r, at, from, now);
        if ((at <= r.s ? at + 1440 : at) > now) useApp.getState().say('That is still ahead, so it ends now.');
        onRange(next);
      }} />
      <b className="lg-len">{fmtDur(r.l)}</b>
      <button type="button" className={`icon-btn lg-lock${locked ? ' on' : ''}`} aria-pressed={locked} aria-label="Lock the time" onClick={() => { haptic(); onLock(); }}><Icon name={locked ? 'lock' : 'unlock'} size={20} /></button>
      {end > from + 1440 && <small className="muted">ends the next day</small>}
    </div>
  );
}
const Cats = ({ value, onChange }: { value: string; onChange: (c: string) => void }) => {
  const cats = useApp((s) => s.settings.cats);
  return <div className="lg-cats" role="group" aria-label="Category">{[...new Set([...cats, ...(value ? [value] : [])])].map((c) => (
    <button type="button" key={c} className={`lg-cat${value === c ? ' on' : ''}`} aria-pressed={value === c} style={{ ['--c' as string]: catColor(c, cats) } as CSSProperties} onClick={() => { haptic(); onChange(value === c ? '' : c); }}><i aria-hidden="true" />{c}</button>))}</div>;
};

/** What was typed but not logged yet. It outlives the sheet, so closing it by accident loses nothing. */
let kept: { title: string; log: string; cat: string } | null = null;
/** Opens the sheet on a day, with a range or with the free time it finds. */
export const openLog = (date: ISODate, range?: Span) => useApp.getState().open('log', { date, range });
export const openEntry = (id: string, o: { fresh?: boolean } = {}) => useApp.setState({ logOpen: { id, ...o } });

/** The fields of a new entry. `head` stands above them and `side` beside the button; `timer` offers to start a timer instead. `onSaved` runs once it is stored. */
export function LogForm({ date, range, name = '', cat: ofCat = '', head, side, timer, onSaved, onUndo }: { date: ISODate; range?: Span; name?: string; cat?: string; head?: ReactNode; side?: ReactNode; timer?: boolean; onSaved?: () => Promise<unknown>; onUndo?: () => Promise<unknown> }) {
  const [day, setDay] = useState(date), { ready, blocks, logs, events, busy, from, now } = useLogDay(day);
  const { today } = useNow(), close = useApp((s) => s.close), say = useApp((s) => s.say), cats = useApp((s) => s.settings.cats);
  const [r, setR] = useState<Span | null>(range ?? null), [locked, setLocked] = useState(false);
  const [title, setTitle] = useState(name || kept?.title || ''), [log, setLog] = useState(kept?.log ?? ''), [cat, setCat] = useState(ofCat || kept?.cat || '');
  const ref = useRef<HTMLInputElement>(null), done = useRef(false), running = useLive(async () => !!(await getFocus()), [], true, 'timing');
  useLayoutEffect(() => { if (ready && !r) setR(firstRange(busy, from, now)); }, [ready, r, busy, from, now]);
  useEffect(() => { if (range) setR(range); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [range?.s, range?.l]);
  useEffect(() => { if (!done.current) kept = title.trim() || log.trim() ? { title, log, cat } : null; }, [title, log, cat]);
  useEffect(() => { const t = setTimeout(() => { if (useApp.getState().sheet) ref.current?.focus({ preventScroll: true }); }, 280); return () => clearTimeout(t); }, []);
  if (!r) return null;
  const store = async () => { done.current = true; kept = null; const b = await addLog(day, r.s % 1440, r.l, { title, log, cat }); await onSaved?.(); return b; };
  const save = async () => {
    if (done.current) return;
    if (!title.trim() && !log.trim()) { say('Give it a name or a description.'); ref.current?.focus(); return; }
    close();
    const b = await store();
    haptic('success');
    sayUndo(`Logged: ${b.title}`, async () => { await remove(b.id); await onUndo?.(); });
  };
  const time = async () => { if (done.current) return; done.current = true; kept = log.trim() ? { title: '', log, cat: '' } : null; close(); await beginTimer({ title: title.trim(), cat }); };
  const full = async () => { if (done.current) return; const b = await store(); close(); openEntry(b.id, { fresh: true }); };
  // A start later than now belongs to the evening before, with the end where it was.
  const earlier = (m: number) => { const l = r.s + r.l + 1440 - m; if (day !== today || l > 720) return false; setDay(addDays(day, -1)); setR({ s: m, l }); return true; };
  const before = ready && day === today ? [...blocks.filter((b) => b.done), ...logs].find((b) => dayMin(b.start, from / 60) + b.dur === r.s) : undefined;
  return <form className="col lg" onSubmit={(e) => { e.preventDefault(); void save(); }}>
    {head}
    <p className="small muted lg-since">{day !== today ? `For ${longDate(day)}` : before ? `Since ${before.title || before.log}` : 'What did you do that wasn\'t planned?'}</p>
    <input ref={ref} className="lg-name" aria-label="What did you do?" placeholder="What did you do?" maxLength={120} autoComplete="off" enterKeyHint="done" value={title} onChange={(e) => setTitle(e.target.value)} />
    <Tape r={r} onChange={setR} blocks={blocks} logs={logs} events={events} busy={busy} from={from} now={now} color={catColor(cat, cats)} locked={locked} key={day} />
    <When r={r} from={from} now={now} onRange={setR} locked={locked} onLock={() => setLocked(!locked)} onEarlier={earlier} />
    <Cats value={cat} onChange={setCat} />
    <div className="lg-more"><AutoText className="" label="Description" rows={2} placeholder="Description, as long as you like" value={log} onChange={setLog} />
      <button type="button" className="icon-btn bare" aria-label="Write on a full page" onClick={() => void full()}><Icon name="grow" size={20} /></button></div>
    <div className="row">{side}{timer && !running && <button type="button" className="btn" onClick={() => void time()}><Icon name="play" size={16} />Start timer</button>}<button type="submit" className="btn primary grow">Log it</button></div>
  </form>;
}
export const LogSheet = ({ date, range }: { date: ISODate; range?: Span }) => <LogForm date={date} range={range} />;

/** Where a timer stands on its day. */
export const timerSpan = (f: Focus, startHour: number, now = Date.now()): { date: ISODate } & Span => { const d = new Date(f.startedAt); return { date: logicalDay(d, startHour), s: dayMin(nowMin(d), startHour), l: Math.max(1, Math.round((now - f.startedAt) / 60000)) }; };
/** The timer has stopped, or was forgotten: what was it, and until when? */
export function StopSheet() {
  const startHour = useApp((s) => s.settings.startHour), close = useApp((s) => s.close);
  const got = useLive(async () => {
    const f = await getFocus(); if (!f) return null;
    const t = timerSpan(f, startHour), { blocks } = await loadHours(t.date);
    return { f, t, own: blocks.find((b) => b.id === f.blockId), later: blocks.filter((b) => b.id !== f.blockId && b.title.trim()) };
  }, [], undefined), first = useRef(got); if (got && !first.current) first.current = got; // the timer is gone once this is logged; the sheet leaves with what it had
  const [end, setEnd] = useState<number | null>(null), d = first.current, undo = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => { if (got === null && !first.current) close(); }, [got, close]);
  const range = useMemo(() => (d ? { s: d.t.s, l: end ?? d.t.l } : undefined), [d, end]);
  if (!d || !range) return null;
  const { f, t, own, later } = d, at = (b: Block) => dayMin(b.start, startHour) - t.s;
  // The moments it could have ended at: the planned end, and the starts of what came next.
  const ends = t.l < LONG ? [] : [...(own ? [{ l: own.dur, n: `${fmtMin(t.s + own.dur)}, as long as planned` }] : []), ...later.filter((b) => at(b) >= 5 && at(b) < t.l).slice(0, 2).map((b) => ({ l: at(b), n: `${fmtMin(b.start)}, when ${b.title} began` })), { l: t.l, n: `${fmtMin(t.s + t.l)}, now` }].filter((x, i, a) => x.l <= t.l && a.findIndex((y) => y.l === x.l) === i);
  const head = ends.length > 0 && <div className="field"><span>When did you stop?</span><div className="chips" role="group" aria-label="When did you stop?">{ends.map((x) => <button type="button" key={x.l} className={`chip${range.l === x.l ? ' on' : ''}`} aria-pressed={range.l === x.l} onClick={() => { haptic(); setEnd(x.l); }}>{x.n}</button>)}</div></div>;
  const side = <button type="button" className="btn" onClick={close}>Keep going</button>;
  if (own) return <>
    <p className="muted">{own.title || own.log}, since {fmtMin(t.s)}</p>{head}
    <div className="row">{side}<button type="button" className="btn primary grow" onClick={() => { close(); endFocus(true, own.title || own.log || 'Block', range.l); }}>Mark done</button></div>
  </>;
  return <LogForm date={t.date} range={range} name={f.title} cat={f.cat} head={head} side={side} onSaved={async () => { undo.current = await stopFocus(false); }} onUndo={async () => undo.current?.()} />;
}

/** One entry in full: as much text as there is, saved while it is typed. */
export function LogView() {
  const open = useApp((s) => s.logOpen);
  return <AnimatePresence>{open && <LogBody key={open.id} {...open} />}</AnimatePresence>;
}
const shut = () => useApp.setState({ logOpen: null });
function LogBody({ id, fresh }: { id: string; fresh?: boolean }) {
  const got = useLive(async () => { const b = (await db.rec.get(id)) as Block | undefined; return b && !b.deleted ? b : null; }, [id], undefined as Block | null | undefined, 'log');
  const kept = useRef(got); if (got) kept.current = got; // a deleted one is still drawn while it leaves
  const b = got ?? kept.current, reduce = useReduce(), present = useIsPresent(), ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (got === null) shut(); }, [got]);
  useEffect(() => {
    if (!present) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { shut(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      const f = [...ref.current.querySelectorAll<HTMLElement>('button,input:not([disabled]),textarea,[tabindex="0"]')].filter((el) => el.offsetParent !== null), first = f[0], last = f[f.length - 1], cur = document.activeElement;
      if (e.shiftKey && (cur === first || !ref.current.contains(cur))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (cur === last || !ref.current.contains(cur))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); focusSoon(() => document.querySelector<HTMLElement>(`[data-log="${id}"]`)); };
  }, [present, id]);
  if (!b) return null;
  return (
    <motion.div ref={ref} className="log-view" inert={!present} role="dialog" aria-modal="true" aria-label={`Logged: ${b.title || 'new entry'}`}
      initial={reduce ? { opacity: 0 } : { opacity: 0, transform: 'scale(0.94)' }} animate={reduce ? { opacity: 1 } : { opacity: 1, transform: 'scale(1)' }}
      exit={{ opacity: 0, ...(reduce ? {} : { transform: 'scale(0.96)' }), transition: { ...LEAVE, opacity: FADE } }} transition={{ ...SCREEN, opacity: FADE }}>
      <LogPage b={b} fresh={fresh} />
    </motion.div>
  );
}
function LogPage({ b, fresh }: { b: Block; fresh?: boolean }) {
  const { today } = useNow(), cats = useApp((s) => s.settings.cats), startHour = useApp((s) => s.settings.startHour);
  const { blocks, logs, events, busy, from, now } = useLogDay(b.date, b.id);
  const [locked, setLocked] = useState(!fresh), was = useRef(b), text = useRef<HTMLDivElement>(null);
  const set = (c: Partial<Block>) => void patch<Block>(b.id, c);
  const title = useDraft(b.title, (v) => set({ title: v.trim() })), log = useDraft(b.log, (v) => set({ log: v }));
  // The range follows the finger here and is stored a moment after it has come to rest.
  const stored = { s: dayMin(b.start, startHour), l: b.dur }, [r, setR] = useState<Span>(stored), dirty = useRef<Span | null>(null);
  const write = () => { const d = dirty.current; dirty.current = null; if (d) set({ start: d.s % 1440, dur: d.l }); }, later = useDebounced(write, 400);
  const change = (n: Span) => { dirty.current = n; setR(n); later(); };
  useEffect(() => { if (!dirty.current) setR(stored); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [stored.s, stored.l]);
  useEffect(() => { if (fresh) text.current?.querySelector('textarea')?.focus({ preventScroll: true }); }, [fresh]);
  const last = useRef(write); last.current = write;
  // What was left without a name and a text goes when the page closes; a new entry says that it is there.
  useEffect(() => () => {
    last.current();
    const o = was.current;
    void (async () => {
      const gone = await dropIfEmpty(o.id);
      if (gone) { if (o.title.trim() || o.log.trim()) sayUndo('Empty entry removed.', async () => { await put<Block>(o); }); return; }
      const x = (await db.rec.get(o.id)) as Block | undefined;
      if (!x || x.deleted) return;
      const name = x.title.trim() || nameFrom(x.log);
      if (!x.title.trim()) await patch<Block>(x.id, { title: name });
      if (fresh) { haptic('success'); sayUndo(`Logged: ${name}`, () => remove(x.id)); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const n = words(log.value);
  return <>
    <header className="row between lp-head">
      <button type="button" className="icon-btn" aria-label="Close this entry" onClick={shut}><Icon name="left" /></button>
      <span className="small muted">{fresh ? 'Saved as you type' : b.date === today ? 'Logged today' : longDate(b.date)}</span>
      <button type="button" className="icon-btn" aria-label="Delete this entry" onClick={() => { shut(); void removeWithUndo(b, 'Entry'); }}><Icon name="trash" /></button>
    </header>
    <div className="lp-body" ref={text}>
      <h2 className="sr">{b.title || 'New entry'}</h2>
      <input className="lp-title" aria-label="What did you do?" placeholder="What did you do?" maxLength={120} autoComplete="off" {...title.input} />
      <Tape r={r} onChange={change} blocks={blocks} logs={logs} events={events} busy={busy} from={from} now={now} color={catColor(b.cat, cats)} locked={locked} />
      <When r={r} from={from} now={now} onRange={change} locked={locked} onLock={() => setLocked(!locked)} />
      <Cats value={b.cat} onChange={(cat) => set({ cat })} />
      <AutoText className="lp-text" label="Description" rows={6} placeholder="Write as much as you like. It saves as you type." value={log.value} onChange={log.onChange} onBlur={log.onBlur} />
    </div>
    <footer className="row between lp-foot"><span className="small muted">{n ? `${n} word${n === 1 ? '' : 's'}` : 'No limit'}</span><button type="button" className="btn primary" onClick={shut}>Done</button></footer>
  </>;
}
