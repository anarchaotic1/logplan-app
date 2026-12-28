import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { DOW, fmtMin, mondayOf, parseISO, type ISODate } from '../lib/dates';
import { db } from '../lib/db';
import type { Block, Rec } from '../lib/model';
import { adherenceByDay, catColor } from '../lib/day';
import { WeekPage } from './Week';
import { searchRecs, type Hit } from '../lib/search';
import { useDirection, useEvent, useLiveAt, useNow, useReduce } from '../hooks';
import { setInnerBack, useApp } from '../store';
import { loadMonth } from '../queries';
import { DRAG_BACK, nth, originOf, useFirstVisit, type Origin } from '../motion';
import { haptic } from '../lib/native';
import { Candle, Icon, Screen } from './common';
import { DayView, longDate } from './Day';
import { EventLine, Invite, useBirthdays, useEvents, useHasBirthdays } from './Events';
import { openEntry } from './Log';
import { useSpace } from '../look';
import { noonOf } from './Sky';

const EMPTY: Block[] = [], NO_DAYS: ISODate[] = [];
const RR = 16, RC = 2 * Math.PI * RR;
const monthName = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
let lastPicked: ISODate | null = null, lastQuery = '';
const KIND: Record<Hit['kind'], string> = { block: 'Block', log: 'Logged', todo: 'To-do', meal: 'Meal', intention: 'Journal' };

// Where a day was opened from, so it grows from there and goes back there. The scroll position of the month is kept with it.
const from: { origin: Origin | null; top: number } = { origin: null, top: 0 };
const openDay = (g: ISODate, el: Element | null) => { from.origin = originOf(el); from.top = document.getElementById('main')?.scrollTop ?? 0; useApp.getState().setCalDay(g); };

export function Calendar() {
  const calDay = useApp((s) => s.calDay), setCalDay = useApp((s) => s.setCalDay);
  const was = useRef({ day: !!calDay, moved: false });
  if (was.current.day !== !!calDay) was.current = { day: !!calDay, moved: true };
  const { moved } = was.current;
  // The look back on a week opens over the month in the same way.
  const [week, setWeek] = useState<ISODate | null>(null), home = useEvent(() => { was.current.moved = true; setWeek(null); });
  useEffect(() => { if (!week) return; setInnerBack(home); return () => setInnerBack(null); }, [week, home]);
  if (week && !calDay) return <Screen key="week" how="grow" origin={from.origin} top={0}><WeekPage monday={week} onBack={home} /></Screen>;
  if (calDay) return <Screen key="day" how={moved ? 'grow' : ''} origin={from.origin} top={0}><DayView date={calDay} mode="calendar" onDate={setCalDay} onBack={() => setCalDay(null)} /></Screen>;
  return (
    <Screen key="month" how={moved ? 'back' : ''} origin={from.origin} top={from.top}>
      <div className="page"><Month onWeek={(m, el) => { from.origin = originOf(el); from.top = document.getElementById('main')?.scrollTop ?? 0; setWeek(m); }} /></div>
    </Screen>
  );
}
/** One day of the month. Memoized: picking a day redraws two of the 42. */
const Cell = memo(function Cell({ g, i, out, today, sel, n, done, hasMeal, hasSleep, cds, bds, onPick }: { g: ISODate; i: number; out: boolean; today: boolean; sel: boolean; n: number; done: number; hasMeal: boolean; hasSleep: boolean; cds?: string; bds?: string; onPick: (g: ISODate) => void }) {
  const label = `${longDate(g)}${today ? ', today' : ''}. ${n ? `${done} of ${n} blocks done, ${Math.round((done / n) * 100)} percent` : 'No blocks'}${hasMeal ? ', meals logged' : ''}${hasSleep ? ', sleep logged' : ''}${bds ? `, birthday: ${bds}` : ''}${cds ? `, countdown: ${cds}` : ''}.`;
  const sp = useSpace();
  return (
    <button type="button" className={`cal-cell${n > 0 && done >= n ? ' whole' : ''}${out ? ' out' : ''}${today ? ' today' : ''}${sel ? ' sel' : ''}`} aria-label={label} aria-current={today ? 'date' : undefined} aria-pressed={sel} onClick={() => onPick(g)}>
      <span className="ringbox">
        {today && <i className="breathe" aria-hidden="true" />}
        <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" style={nth(Math.floor(i / 7))}>
          <circle cx="20" cy="20" r={RR} fill="none" stroke="var(--line)" strokeWidth="3" />
          {n > 0 && done >= n && <circle cx="20" cy="20" r={RR} fill="none" stroke="var(--a22)" strokeWidth="7" />}
          {n > 0 && done > 0 && <circle className="cal-ring" cx="20" cy="20" r={RR} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" transform="rotate(-90 20 20)"
            strokeDasharray={RC} strokeDashoffset={RC * (1 - done / n)} />}
          {sp && n > 0 && <sp.Sat v={done / n} />}
        </svg>
        <span className="num">{parseISO(g).getDate()}</span>
      </span>
      {bds && <Candle className="cal-bd" />}
      {cds && <i className="cal-cd" aria-hidden="true" />}
    </button>
  );
});

function Month({ onWeek }: { onWeek: (monday: ISODate, el: Element) => void }) {
  const sp = useSpace(), cats = useApp((s) => s.settings.cats);
  const { today } = useNow();
  const reduce = useReduce();
  const target = useApp((s) => s.calMonth);
  const [q, setQState] = useState(lastQuery); // a search survives opening one of its results
  const setQ = (v: string) => { lastQuery = v; setQState(v); };
  // The search box shows while it is in use. Its icon in the header opens it, and so does "/" on a laptop.
  const find = useApp((s) => s.calFind), findRef = useRef<HTMLButtonElement>(null), searching = find || !!q;
  const closeSearch = () => { setQ(''); useApp.setState({ calFind: false }); requestAnimationFrame(() => findRef.current?.focus({ preventScroll: true })); };
  useEffect(() => () => { useApp.setState({ calFind: false }); }, []);
  const onClose = useEvent(closeSearch);
  useEffect(() => { if (!searching) return; setInnerBack(onClose); return () => setInnerBack(null); }, [searching, onClose]); // Android's Back closes the search first
  const [picked, setPickedState] = useState<ISODate | null>(lastPicked); // survives the round trip into a day
  const setPicked = (g: ISODate) => { lastPicked = g; setPickedState(g); };
  const gridRef = useRef<HTMLDivElement>(null);
  // The month on screen: the previous one stays until the next one has been read, then it slides.
  const month = useLiveAt('month', target, loadMonth(target)), calMonth = month.at, data = month.value;
  const dir = useDirection(calMonth), first = useFirstVisit('calendar', !!data);
  const d0 = parseISO(calMonth), m = d0.getMonth();
  const byDay = useMemo(() => adherenceByDay(data?.blocks ?? []), [data?.blocks]);
  const mealDays = useMemo(() => new Set(data?.meals.map((x) => x.date)), [data?.meals]);
  const sleepDays = useMemo(() => new Set(data?.sleeps.map((x) => x.date)), [data?.sleeps]);
  const cdBy = useMemo(() => { const mp = new Map<string, string[]>(); for (const c of data?.countdowns ?? []) mp.set(c.target, [...(mp.get(c.target) || []), c.label]); return mp; }, [data?.countdowns]);

  // Counted from the month that was asked for, so quick taps add up.
  const shift = (n: number) => { haptic(); const c = parseISO(useApp.getState().calMonth), t = new Date(c.getFullYear(), c.getMonth() + n, 1); useApp.setState({ calMonth: `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-01` }); };
  const [chosen, setChosen] = useState(false); // the day card rises when a day is tapped, not when the page opens
  const pick = useEvent((g: ISODate) => { haptic(); if (chosen && picked === g) { openDay(g, document.querySelector('.day-card')); return; } setChosen(true); setPicked(g); requestAnimationFrame(() => document.querySelector('.day-card')?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })); });
  // Arrow keys move between days, like a grid.
  const keys = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step || !gridRef.current) return;
    const cells = [...gridRef.current.querySelectorAll<HTMLElement>('.cal-cell')], i = cells.indexOf(document.activeElement as HTMLElement);
    if (i < 0 || !cells[i + step]) return;
    e.preventDefault(); e.stopPropagation(); cells[i + step].focus();
  };
  const grid = data?.grid ?? NO_DAYS, blocks = data?.blocks ?? EMPTY;
  const sel = picked && grid.includes(picked) ? picked : grid.includes(today) ? today : null;
  const selBlocks = sel ? [...blocks, ...(data?.logs ?? EMPTY)].filter((b) => b.date === sel && (b.title.trim() || b.log.trim())) : [];
  const selA = sel ? byDay.get(sel) : undefined, selAll = useMemo(() => blocks.filter((b) => b.date === sel), [blocks, sel]), events = useEvents(sel ?? today, selAll);
  const bdBy = useBirthdays(grid), candles = useHasBirthdays(), countTo = sel && sel > today && !cdBy.has(sel) ? sel : null;
  // With events there is room for two more lines.
  const lines: { at: number; b?: Block; e?: (typeof events)[number] }[] = [...events.map((e) => ({ at: e.allDay ? -1 : e.start - 0.5, e })), ...selBlocks.map((b) => ({ at: b.start, b }))].sort((a, b) => a.at - b.at), most = events.length ? 6 : 4;
  return <>
    <header className="row between">
      <h1>Calendar</h1>
      {!searching && <button ref={findRef} type="button" className="icon-btn" aria-label="Search all days" onClick={() => { haptic(); useApp.setState({ calFind: true }); }}><Icon name="search" /></button>}
    </header>
    {searching && <Search q={q} setQ={setQ} onClose={closeSearch} />}
    {!q.trim() && data && <>
      <Invite />
      <div className="row between">
        <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)}><Icon name="left" /></button>
        <h2 key={calMonth} aria-live="polite" className={dir ? 'in-slide' : undefined} style={{ ['--dx' as string]: `${dir * 14}px` }}>{monthName(d0)}</h2>
        <button type="button" className="icon-btn" aria-label="Next month" onClick={() => shift(1)}><Icon name="right" /></button>
      </div>
      <div className="cal" aria-hidden="true">{DOW.map((x) => <span key={x} className="label" style={{ textAlign: 'center' }}>{x.slice(0, 2)}</span>)}</div>
      <motion.div style={{ touchAction: 'pan-y' }} drag={reduce ? false : 'x'} dragDirectionLock dragConstraints={{ left: 0, right: 0 }} dragElastic={0.25} dragSnapToOrigin dragTransition={DRAG_BACK}
        onDragEnd={(_, i) => { if (i.offset.x < -64 || i.velocity.x < -500) shift(1); else if (i.offset.x > 64 || i.velocity.x > 500) shift(-1); }}>
        <div key={calMonth} className={`cal${dir ? ' in-slide' : ''}${first ? ' first' : ''}`} ref={gridRef} role="group" aria-label={monthName(d0)} onKeyDown={keys} style={{ ['--dx' as string]: `${dir * 24}px` }}>
          {grid.map((g, i) => <Cell key={g} g={g} i={i} out={parseISO(g).getMonth() !== m} today={g === today} sel={sel === g} n={byDay.get(g)?.n ?? 0} done={byDay.get(g)?.done ?? 0} hasMeal={mealDays.has(g)} hasSleep={sleepDays.has(g)} cds={cdBy.get(g)?.join(', ')} bds={bdBy.get(g)} onPick={pick} />)}
        </div>
      </motion.div>
      {sel && <section key={sel} className={`card col day-card${chosen ? ' arrive' : ''}`} aria-label={`${longDate(sel)}, summary`}>
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div className="col" style={{ gap: 0 }}><span className="label">{DOW[(parseISO(sel).getDay() + 6) % 7]}{sel === today ? ' · today' : ''}</span><h2 style={{ fontSize: '1.5rem' }}>{parseISO(sel).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</h2></div>
          {sp ? <sp.MoonPhase at={noonOf(sel)} /> : <svg width="96" height="56" viewBox="0 0 120 70" role="img" aria-label={selA ? `${selA.done} of ${selA.n} blocks done` : 'No blocks'}>
            <g transform="translate(60,35) rotate(-14)">
              <path d="M-48 0 A48 15 0 0 1 48 0" fill="none" stroke="var(--line)" strokeWidth="3" />
              <circle r="17" fill="var(--surface-2)" stroke="var(--line)" />
              <path d="M-48 0 A48 15 0 0 0 48 0" fill="none" stroke="var(--line)" strokeWidth="3" />
              {selA && selA.value > 0 && <path className={chosen ? 'ring-draw' : undefined} d="M-48 0 A48 15 0 0 0 48 0" pathLength={100} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" style={{ strokeDasharray: `${(selA.value * 100).toFixed(1)} 100` }} />}
            </g>
          </svg>}
        </div>
        {lines.length === 0 && <p className="muted small">No blocks planned.</p>}
        {lines.slice(0, most).map(({ b, e }) => e ? <EventLine key={`ev:${e.uid}`} e={e} /> : b && (b.logged ? <div key={b.id} className="row between" style={{ gap: 10 }}><span className="row lg-line"><i aria-hidden="true" style={{ background: catColor(b.cat, cats) ?? 'var(--muted)' }} /><span className="clip"><span className="sr">Logged: </span>{b.title}</span></span><span className="mono muted small">{fmtMin(b.start)}</span></div>
          : <div key={b.id} className="row between" style={{ gap: 10 }}><span className={`clip${b.done ? ' struck' : ''}`}>{b.done && <span className="sr">Done: </span>}{b.title || b.log}</span><span className="mono muted small">{fmtMin(b.start)}</span></div>))}
        {lines.length > most && <p className="muted small">and {lines.length - most} more</p>}
        <p className="mono muted tiny">{[mealDays.has(sel) ? 'meals logged' : '', sleepDays.has(sel) ? 'sleep logged' : '', ...(cdBy.get(sel) || [])].filter(Boolean).join(' · ') || 'nothing else logged'}</p>
        <button type="button" className="btn block" onClick={(e) => openDay(sel, e.currentTarget.closest('.day-card'))}>Open {sel === today ? 'today' : 'this day'}</button>
        {countTo && <button type="button" className="btn quiet" style={{ alignSelf: 'center' }} onClick={() => { haptic(); useApp.getState().open('countdown', { target: countTo }); }}><i className="dia" aria-hidden="true" />Count down to this day</button>}
      </section>}
      {sel && mondayOf(sel) <= today && <button type="button" className="card row wk-inv" onClick={(e) => { haptic(); onWeek(mondayOf(sel), e.currentTarget); }}><Icon name="week" size={22} /><span className="grow">{mondayOf(sel) === mondayOf(today) ? 'Look back on this week' : 'Look back on that week'}</span><Icon name="right" size={18} /></button>}
      <p className="legend" aria-hidden="true">
        <span><svg width="14" height="14" viewBox="0 0 34 34"><circle cx="17" cy="17" r="13" fill="none" stroke="var(--accent)" strokeWidth="5" strokeDasharray="55 82" transform="rotate(-90 17 17)" /></svg>blocks done</span>
        <span><i className="dia" />countdown</span>
        {candles && <span><Candle size={13} />birthday</span>}
      </p>
      {calMonth.slice(0, 7) !== today.slice(0, 7) && <button type="button" className="chip plain" style={{ alignSelf: 'center' }} onClick={() => { useApp.setState({ calMonth: `${today.slice(0, 7)}-01` }); }}>This month</button>}
    </>}
  </>;
}

/** One search box over everything logged by day: blocks, to-dos, meals and the journal line. */
function Search({ q, setQ, onClose }: { q: string; setQ: (v: string) => void; onClose: () => void }) {
  const [hits, setHits] = useState<Hit[] | null>(null);
  useEffect(() => {
    if (!q.trim()) { setHits(null); return; }
    let off = false;
    const t = setTimeout(async () => { const recs = (await db.rec.where('type').anyOf('block', 'todo', 'meal', 'journal').toArray()) as Rec[]; if (!off) setHits(searchRecs(recs, q)); }, 180);
    return () => { off = true; clearTimeout(t); };
  }, [q]);
  return <>
    <div role="search" className="in-fade" style={{ position: 'relative' }}>
      <span className="muted" style={{ position: 'absolute', left: 14, top: 14, display: 'flex', pointerEvents: 'none' }}><Icon name="search" /></span>
      <input className="input" type="search" enterKeyHint="search" aria-label="Search all days" placeholder="Blocks, to-dos, meals, journal" value={q} autoFocus={!q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} style={{ paddingLeft: 44, paddingRight: 52, borderRadius: 24 }} />
      <button type="button" className="icon-btn bare" aria-label="Close search" style={{ position: 'absolute', right: 0, top: 0 }} onClick={onClose}><Icon name="close" size={18} /></button>
    </div>
    {q.trim() && <section aria-label="Search results" className="col" style={{ gap: 8 }}>
      <p className="small muted" role="status">{hits == null ? 'Searching…' : hits.length ? `${hits.length}${hits.length === 60 ? '+' : ''} result${hits.length === 1 ? '' : 's'}, newest day first` : 'Nothing found.'}</p>
      {hits && hits.length > 0 && <div className="card tight sep" style={{ paddingLeft: 12 }}>{hits.map((h) => (
        <button type="button" key={`${h.kind}${h.id}`} className="row" style={{ width: '100%', minHeight: 56, padding: '6px 0' }} onClick={(e) => { if (!h.undated) openDay(h.date, e.currentTarget); if (h.kind === 'log') openEntry(h.id); else if (h.kind === 'block' || h.kind === 'todo') useApp.getState().open(h.kind, { id: h.id }); }}>
          <span className="col grow" style={{ gap: 1 }}><span className={h.done && h.kind !== 'log' ? 'struck' : ''} style={{ overflowWrap: 'anywhere' }}>{h.text}</span>
            <span className="muted small">{KIND[h.kind]}{h.done && h.kind !== 'log' ? ' · done' : ''} · {h.undated ? 'Any day' : `${longDate(h.date)} ${parseISO(h.date).getFullYear()}`}{h.time != null ? ` · ${fmtMin(h.time)}` : ''}</span></span>
          <Icon name="right" size={18} />
        </button>))}</div>}
    </section>}
  </>;
}
