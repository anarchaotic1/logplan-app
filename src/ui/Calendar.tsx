import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { daysBetween, DOW, fmtMin, parseISO, type ISODate } from '../lib/dates';
import { db } from '../lib/db';
import type { Rec } from '../lib/model';
import { adherenceByDay } from '../lib/day';
import { searchRecs, type Hit } from '../lib/search';
import { useDirection, useEvent, useLiveAt, useNow, useReduce } from '../hooks';
import { useApp } from '../store';
import { loadMonth, loadSetup } from '../queries';
import { DRAG_BACK, nth, originOf, useFirstVisit, type Origin } from '../motion';
import { saveDayAsTemplate } from '../data';
import { haptic } from '../lib/native';
import { applyTemplateNow, removeWithUndo, sayUndo, stopRepeatingNow } from './act';
import { Icon, Screen, Seg } from './common';
import { DayView, longDate } from './Day';

const RR = 16, RC = 2 * Math.PI * RR;
const monthName = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
let lastPicked: ISODate | null = null, lastQuery = '';
const KIND: Record<Hit['kind'], string> = { block: 'Block', todo: 'To-do', meal: 'Meal', intention: 'Journal' };

// Where a day was opened from, so it grows from there and goes back there. The scroll position of the month is kept with it.
const from: { origin: Origin | null; top: number } = { origin: null, top: 0 };
const openDay = (g: ISODate, el: Element | null) => { from.origin = originOf(el); from.top = document.getElementById('main')?.scrollTop ?? 0; useApp.getState().setCalDay(g); };

export function Calendar() {
  const calDay = useApp((s) => s.calDay), setCalDay = useApp((s) => s.setCalDay);
  const [view, setView] = useState<'month' | 'setup'>('month'), [chose, setChose] = useState(false);
  const was = useRef({ day: !!calDay, moved: false });
  if (was.current.day !== !!calDay) was.current = { day: !!calDay, moved: true };
  const { moved } = was.current;
  if (calDay) return <Screen key="day" how={moved ? 'grow' : ''} origin={from.origin} top={0}><DayView date={calDay} mode="calendar" onDate={setCalDay} onBack={() => setCalDay(null)} /></Screen>;
  return (
    <Screen key="month" how={moved ? 'back' : ''} origin={from.origin} top={from.top}>
      <div className="page">
        <header className="col" style={{ gap: 3 }}><span className="label">Any day, in full</span><h1>Calendar</h1></header>
        <Seg label="Calendar view" value={view} onChange={(v) => { setChose(true); setView(v); }} options={[{ v: 'month', l: 'Month' }, { v: 'setup', l: 'Setup' }]} />
        <div key={view} className={`col${chose ? ' in-fade' : ''}`} style={{ gap: 14 }}>{view === 'month' ? <Month /> : <Setup />}</div>
      </div>
    </Screen>
  );
}
/** One day of the month. Memoized: picking a day redraws two of the 42. */
const Cell = memo(function Cell({ g, i, out, today, sel, n, done, hasMeal, hasSleep, cds, onPick }: { g: ISODate; i: number; out: boolean; today: boolean; sel: boolean; n: number; done: number; hasMeal: boolean; hasSleep: boolean; cds?: string; onPick: (g: ISODate) => void }) {
  const label = `${longDate(g)}${today ? ', today' : ''}. ${n ? `${done} of ${n} blocks done, ${Math.round((done / n) * 100)} percent` : 'No blocks'}${hasMeal ? ', meals logged' : ''}${hasSleep ? ', sleep logged' : ''}${cds ? `, countdown: ${cds}` : ''}.`;
  return (
    <button type="button" className={`cal-cell${out ? ' out' : ''}${today ? ' today' : ''}${sel ? ' sel' : ''}`} aria-label={label} aria-current={today ? 'date' : undefined} aria-pressed={sel} onClick={() => onPick(g)}>
      <span className="ringbox">
        {today && <i className="breathe" aria-hidden="true" />}
        <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" style={nth(Math.floor(i / 7))}>
          <circle cx="20" cy="20" r={RR} fill="none" stroke="var(--line)" strokeWidth="3" />
          {n > 0 && done >= n && <circle cx="20" cy="20" r={RR} fill="none" stroke="var(--a22)" strokeWidth="7" />}
          {n > 0 && done > 0 && <circle className="cal-ring" cx="20" cy="20" r={RR} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" transform="rotate(-90 20 20)"
            strokeDasharray={RC} strokeDashoffset={RC * (1 - done / n)} />}
        </svg>
        <span className="num">{parseISO(g).getDate()}</span>
      </span>
      <span className="cal-marks" aria-hidden="true">{hasMeal && <i className="meal" />}{hasSleep && <i className="sleep" />}</span>
      {cds && <i className="cal-cd" aria-hidden="true" />}
    </button>
  );
});

function Month() {
  const { today } = useNow();
  const reduce = useReduce();
  const target = useApp((s) => s.calMonth);
  const [q, setQState] = useState(lastQuery); // a search survives opening one of its results
  const setQ = (v: string) => { lastQuery = v; setQState(v); };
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
  const grid = data?.grid ?? [], blocks = data?.blocks ?? [];
  const sel = picked && grid.includes(picked) ? picked : grid.includes(today) ? today : null;
  const selBlocks = sel ? blocks.filter((b) => b.date === sel && (b.title.trim() || b.log.trim())).sort((a, b) => a.start - b.start) : [];
  const selA = sel ? byDay.get(sel) : undefined;
  return <>
    <Search q={q} setQ={setQ} />
    {!q.trim() && data && <>
      <div className="row between">
        <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)}><Icon name="left" /></button>
        <h2 key={calMonth} aria-live="polite" className={dir ? 'in-slide' : undefined} style={{ ['--dx' as string]: `${dir * 14}px` }}>{monthName(d0)}</h2>
        <button type="button" className="icon-btn" aria-label="Next month" onClick={() => shift(1)}><Icon name="right" /></button>
      </div>
      <div className="cal" aria-hidden="true">{DOW.map((x) => <span key={x} className="label" style={{ textAlign: 'center', letterSpacing: 0 }}>{x.slice(0, 2)}</span>)}</div>
      <motion.div style={{ touchAction: 'pan-y' }} drag={reduce ? false : 'x'} dragDirectionLock dragConstraints={{ left: 0, right: 0 }} dragElastic={0.25} dragSnapToOrigin dragTransition={DRAG_BACK}
        onDragEnd={(_, i) => { if (i.offset.x < -64 || i.velocity.x < -500) shift(1); else if (i.offset.x > 64 || i.velocity.x > 500) shift(-1); }}>
        <div key={calMonth} className={`cal${dir ? ' in-slide' : ''}${first ? ' first' : ''}`} ref={gridRef} role="group" aria-label={monthName(d0)} onKeyDown={keys} style={{ ['--dx' as string]: `${dir * 24}px` }}>
          {grid.map((g, i) => <Cell key={g} g={g} i={i} out={parseISO(g).getMonth() !== m} today={g === today} sel={sel === g} n={byDay.get(g)?.n ?? 0} done={byDay.get(g)?.done ?? 0} hasMeal={mealDays.has(g)} hasSleep={sleepDays.has(g)} cds={cdBy.get(g)?.join(', ')} onPick={pick} />)}
        </div>
      </motion.div>
      {sel && <section key={sel} className={`card col day-card${chosen ? ' arrive' : ''}`} aria-label={`${longDate(sel)}, summary`}>
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div className="col" style={{ gap: 0 }}><span className="label">{DOW[(parseISO(sel).getDay() + 6) % 7]}{sel === today ? ' · today' : ''}</span><h2 style={{ fontSize: '1.5rem' }}>{parseISO(sel).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</h2></div>
          <svg width="96" height="56" viewBox="0 0 120 70" role="img" aria-label={selA ? `${selA.done} of ${selA.n} blocks done` : 'No blocks'}>
            <g transform="translate(60,35) rotate(-14)">
              <path d="M-48 0 A48 15 0 0 1 48 0" fill="none" stroke="var(--line)" strokeWidth="3" />
              <circle r="17" fill="var(--surface-2)" stroke="var(--line)" />
              <path d="M-48 0 A48 15 0 0 0 48 0" fill="none" stroke="var(--line)" strokeWidth="3" />
              {selA && selA.value > 0 && <path className={chosen ? 'ring-draw' : undefined} d="M-48 0 A48 15 0 0 0 48 0" pathLength={100} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" style={{ strokeDasharray: `${(selA.value * 100).toFixed(1)} 100` }} />}
            </g>
          </svg>
        </div>
        {selBlocks.length === 0 && <p className="muted small">No blocks planned.</p>}
        {selBlocks.slice(0, 4).map((b) => <div key={b.id} className="row between" style={{ gap: 10 }}><span className={`clip${b.done ? ' struck' : ''}`}>{b.done && <span className="sr">Done: </span>}{b.title || b.log}</span><span className="mono muted small">{fmtMin(b.start)}</span></div>)}
        {selBlocks.length > 4 && <p className="muted small">and {selBlocks.length - 4} more</p>}
        <p className="mono muted tiny">{[mealDays.has(sel) ? 'meals logged' : '', sleepDays.has(sel) ? 'sleep logged' : '', ...(cdBy.get(sel) || [])].filter(Boolean).join(' · ') || 'nothing else logged'}</p>
        <button type="button" className="btn block" onClick={(e) => openDay(sel, e.currentTarget.closest('.day-card'))}>Open {sel === today ? 'today' : 'this day'}</button>
      </section>}
      <p className="legend" aria-hidden="true">
        <span><svg width="14" height="14" viewBox="0 0 34 34"><circle cx="17" cy="17" r="13" fill="none" stroke="var(--accent)" strokeWidth="5" strokeDasharray="55 82" transform="rotate(-90 17 17)" /></svg>blocks done</span>
        <span><span className="cal-marks"><i className="meal" /></span>meal</span><span><span className="cal-marks"><i className="sleep" /></span>sleep</span>
        <span><i style={{ width: 7, height: 7, background: 'var(--accent)', transform: 'rotate(45deg)', display: 'inline-block' }} />countdown</span>
      </p>
      {calMonth.slice(0, 7) !== today.slice(0, 7) && <button type="button" className="chip plain" style={{ alignSelf: 'center' }} onClick={() => { useApp.setState({ calMonth: `${today.slice(0, 7)}-01` }); }}>This month</button>}
    </>}
  </>;
}

/** One search box over everything logged by day: blocks, to-dos, meals and the journal line. */
function Search({ q, setQ }: { q: string; setQ: (v: string) => void }) {
  const [hits, setHits] = useState<Hit[] | null>(null);
  useEffect(() => {
    if (!q.trim()) { setHits(null); return; }
    let off = false;
    const t = setTimeout(async () => { const recs = (await db.rec.where('type').anyOf('block', 'todo', 'meal', 'journal').toArray()) as Rec[]; if (!off) setHits(searchRecs(recs, q)); }, 180);
    return () => { off = true; clearTimeout(t); };
  }, [q]);
  return <>
    <div role="search" style={{ position: 'relative' }}>
      <span className="muted" style={{ position: 'absolute', left: 14, top: 14, display: 'flex', pointerEvents: 'none' }}><Icon name="search" /></span>
      <input className="input" type="search" enterKeyHint="search" aria-label="Search all days" placeholder="Search blocks, to-dos, meals, journal" value={q} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 44, paddingRight: q ? 52 : 12, borderRadius: 24 }} />
      {q && <button type="button" className="icon-btn bare" aria-label="Clear search" style={{ position: 'absolute', right: 0, top: 0 }} onClick={() => setQ('')}><Icon name="close" size={18} /></button>}
    </div>
    {q.trim() && <section aria-label="Search results" className="col" style={{ gap: 8 }}>
      <p className="small muted" role="status">{hits == null ? 'Searching…' : hits.length ? `${hits.length}${hits.length === 60 ? '+' : ''} result${hits.length === 1 ? '' : 's'}, newest day first` : 'Nothing found.'}</p>
      {hits && hits.length > 0 && <div className="card tight sep" style={{ paddingLeft: 12 }}>{hits.map((h) => (
        <button type="button" key={`${h.kind}${h.id}`} className="row" style={{ width: '100%', minHeight: 56, padding: '6px 0' }} onClick={(e) => { openDay(h.date, e.currentTarget); if (h.kind === 'block' || h.kind === 'todo') useApp.getState().open(h.kind, { id: h.id }); }}>
          <span className="col grow" style={{ gap: 1 }}><span className={h.done ? 'struck' : ''} style={{ overflowWrap: 'anywhere' }}>{h.text}</span>
            <span className="muted small">{KIND[h.kind]}{h.done ? ' · done' : ''} · {longDate(h.date)} {parseISO(h.date).getFullYear()}{h.time != null ? ` · ${fmtMin(h.time)}` : ''}</span></span>
          <Icon name="right" size={18} />
        </button>))}</div>}
    </section>}
  </>;
}

/** Things that shape future days: countdowns, day templates, repeating items, the day-start hour and categories. */
function Setup() {
  const { today } = useNow();
  const open = useApp((s) => s.open), say = useApp((s) => s.say), date = useApp((s) => s.date);
  const s = useApp((x) => x.settings), set = useApp((x) => x.setSetting);
  const data = useLiveAt('setup', '', loadSetup).value;
  const [tname, setTname] = useState(''), [cat, setCat] = useState('');
  const label = date === today ? 'today' : longDate(date);
  if (!data) return null;
  const { templates, rules, countdowns } = data;
  return <>
    <section className="col" style={{ gap: 8 }} aria-label="Countdowns"><div className="head"><h2 className="label" style={{ fontWeight: 400 }}>Countdowns</h2><button type="button" className="chip plain" onClick={() => open('countdown')}><Icon name="plus" size={16} />Add</button></div>
      {countdowns.length === 0 && <p className="empty">Exams, deadlines, trips. They show on the calendar and on the days before.</p>}
      {countdowns.length > 0 && <div className="card tight sep" style={{ paddingLeft: 12 }}>{countdowns.map((c) => { const n = daysBetween(today, c.target); return (
        <button type="button" key={c.id} className="row between" style={{ width: '100%', minHeight: 52 }} onClick={() => open('countdown', { id: c.id })}>
          <span style={{ overflowWrap: 'anywhere' }}><span className="sr">Edit countdown </span>{c.label}</span><span className={`mono small ${n >= 0 && n <= 7 ? 'accent' : 'muted'}`} style={{ whiteSpace: 'nowrap' }}>{n > 0 ? `${n} days` : n === 0 ? 'today' : `${-n}d ago`}</span></button>); })}</div>}
    </section>
    <section className="col" style={{ gap: 8 }} aria-label="Day templates"><h2 className="label" style={{ fontWeight: 400 }}>Day templates</h2>
      <form className="row" onSubmit={async (e) => { e.preventDefault(); const name = tname.trim(); if (!name) return; const n = await saveDayAsTemplate(name, date); if (n) { setTname(''); say(`Saved "${name}" with ${n} blocks.`); } else say(`${label === 'today' ? 'Today' : label} has no blocks to save.`); }}>
        <input className="input grow" aria-label={`Name for a template made from the blocks of ${label}`} placeholder={`Save ${label} as…`} value={tname} onChange={(e) => setTname(e.target.value)} />
        <button type="submit" className="btn" disabled={!tname.trim()}>Save</button>
      </form>
      {templates.length > 0 && <div className="card tight sep" style={{ paddingLeft: 12 }}>{templates.map((t) => (
        <div key={t.id} className="row" style={{ minHeight: 56, gap: 6 }}>
          <span className="col grow" style={{ gap: 0 }}><span>{t.name}</span><span className="small muted clip">{t.blocks.length} blocks · {t.blocks.slice(0, 3).map((b) => `${fmtMin(b.start)} ${b.title}`).join(', ')}</span></span>
          <button type="button" className="chip plain" aria-label={`Apply template ${t.name} to ${label}`} onClick={() => void applyTemplateNow(t, date, label)}>Apply</button>
          <button type="button" className="icon-btn bare" aria-label={`Delete template ${t.name}`} onClick={() => void removeWithUndo(t, 'Template')}><Icon name="trash" size={18} /></button>
        </div>))}</div>}
    </section>
    <section className="col" style={{ gap: 8 }} aria-label="Repeating"><h2 className="label" style={{ fontWeight: 400 }}>Repeating blocks and to-dos</h2>
      {rules.length === 0 && <p className="empty">Open a block or a to-do and choose "Repeat" to make it recur.</p>}
      {rules.length > 0 && <div className="card tight sep" style={{ paddingLeft: 12 }}>{rules.map((r) => (
        <div key={r.id} className="row" style={{ minHeight: 56 }}>
          <span className="col grow" style={{ gap: 0 }}><span>{r.title || 'Untitled'}</span><span className="small muted">{r.kind === 'todo' ? 'To-do' : 'Block'} · {r.start != null ? `${fmtMin(r.start)} · ` : ''}{[...r.days].sort().map((d) => DOW[d]).join(' ')}</span></span>
          <button type="button" className="icon-btn bare" aria-label={`Stop repeating ${r.title}`} onClick={() => void stopRepeatingNow(r, today)}><Icon name="trash" size={18} /></button>
        </div>))}</div>}
    </section>
    <section className="col" style={{ gap: 8 }} aria-label="Day and categories"><h2 className="label" style={{ fontWeight: 400 }}>Day and categories</h2>
      <label className="field"><span>Day starts at</span><select className="input" value={s.startHour} onChange={(e) => set('startHour', +e.target.value)}>{[0, 1, 2, 3, 4, 5, 6].map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select></label>
      <p className="small muted">Before this hour, the app still treats the previous date as today. The timeline always shows 00 to 24.</p>
      <ul className="chips" aria-label="Block categories" style={{ listStyle: 'none', margin: 0, padding: 0 }}>{s.cats.map((c) => (
        <li key={c}><button type="button" className="chip plain" aria-label={`Remove category ${c}`} onClick={() => { const all = s.cats; set('cats', all.filter((x) => x !== c)); sayUndo(`Category ${c} removed.`, async () => set('cats', all)); }}>{c}<Icon name="close" size={14} /></button></li>))}</ul>
      <form className="row" onSubmit={(e) => { e.preventDefault(); const c = cat.trim(); if (c && !s.cats.includes(c)) set('cats', [...s.cats, c]); setCat(''); }}>
        <input className="input grow" aria-label="New category" placeholder="New category" value={cat} maxLength={20} onChange={(e) => setCat(e.target.value)} />
        <button type="submit" className="btn" disabled={!cat.trim()}>Add</button>
      </form>
      <p className="small muted">Removing a category does not change blocks that already use it.</p>
    </section>
  </>;
}
