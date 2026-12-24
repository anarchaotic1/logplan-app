import { memo, useState } from 'react';
import { addDays, DOW, mondayOf, weekDays } from '../lib/dates';
import type { Habit } from '../lib/model';
import { bestStreak, forgivingStreak, isDone, isDue, MILESTONES, rate, type LogMap } from '../lib/habits';
import { useEvent, useLiveAt, useNow } from '../hooks';
import { loadHabitInfo, loadHabits } from '../queries';
import { nth, useFirstVisit } from '../motion';
import { useApp } from '../store';
import { setHabitLog } from '../data';
import { haptic } from '../lib/native';
import { tickHabit } from './act';
import { Count, Icon } from './common';
import { dateLabel } from './Day';
import { eggSeen } from './Sky';

const unitOf = (h: Habit) => (h.target.kind === 'weekly' ? 'week' : 'day');
const NONE: LogMap = {};

export function Habits() {
  const { today } = useNow();
  const [pulse, setPulse] = useState<Record<string, number>>({});
  const data = useLiveAt('habits', today, loadHabits(today)).value;
  const habits = data?.habits ?? [], first = useFirstVisit('habits', !!data);
  const { open, say, announce } = useApp.getState();
  const doneToday = habits.filter((h) => isDone(h, data?.logs[h.id]?.[today])).length;
  /** Tick today from the orb. A streak that reaches 7, 21, 50 or 100 gets one small flourish, once. */
  const tick = useEvent((h: Habit, el: Element | null) => {
    const L = data?.logs[h.id] ?? NONE, cur = L[today], was = isDone(h, cur);
    if (h.target.kind === 'count') {
      const full = h.target.count || 1, next = was ? 0 : (cur || 0) + 1;
      haptic(next >= full ? 'success' : 'light');
      void setHabitLog(h, today, next);
      announce(`${h.name}: ${next} of ${full}`);
      if (next < full) return;
    } else tickHabit(h, today, cur, el);
    if (was) return;
    setPulse((p) => ({ ...p, [h.id]: (p[h.id] || 0) + 1 }));
    const n = forgivingStreak(h, { ...L, [today]: h.target.kind === 'count' ? h.target.count || 1 : 1 }, today);
    if (MILESTONES.includes(n)) void eggSeen(`streak:${h.id}:${n}`).then((seen) => { if (!seen) { haptic('medium'); say(`${n} ${unitOf(h)}s of ${h.name}.`); } });
  });
  return (
    <div className="page">
      <header className="row between">
        <div className="col" style={{ gap: 3 }}><span className="label">{dateLabel(today)}</span><h1>Habits</h1></div>
        <div className="row" style={{ gap: 10 }}>
          {habits.length > 0 && <span className="mono muted small" role="status"><span className="accent">{doneToday}</span> / {habits.length} today</span>}
          <button type="button" className="icon-btn on" aria-label="Add habit" onClick={() => open('habit')}><Icon name="plus" /></button>
        </div>
      </header>
      {data && habits.length === 0 && <div className="card col" style={{ alignItems: 'center', textAlign: 'center', padding: 28 }}>
        <p>No habits yet.</p><p className="small muted">Start with one, tied to something you already do every day.</p>
        <button type="button" className="btn primary" onClick={() => open('habit')}>Add your first habit</button>
      </div>}
      {habits.length > 0 && <div className={`orbs${first ? ' first' : ''}`} role="group" aria-label="Habits today">
        {habits.map((h, i) => <Orb key={h.id} h={h} i={i} L={data!.logs[h.id] ?? NONE} today={today} pulse={pulse[h.id] ?? 0} onTick={tick} />)}
      </div>}
      {habits.length > 0 && <h2 className="label" style={{ fontWeight: 400 }}>This week</h2>}
      {habits.map((h) => <WeekCard key={h.id} h={h} L={data!.logs[h.id] ?? NONE} today={today} onTick={tick} />)}
      {habits.length > 0 && <p className="small muted" style={{ textAlign: 'center' }}>Missed a day? It happens. One miss does not end a streak.</p>}
    </div>
  );
}

/** Today's orb. The liquid is a full-height layer that is moved up, so filling it never changes the layout. */
const Orb = memo(function Orb({ h, i, L, today, pulse, onTick }: { h: Habit; i: number; L: LogMap; today: string; pulse: number; onTick: (h: Habit, el: Element | null) => void }) {
  const cur = L[today], done = isDone(h, cur), streak = forgivingStreak(h, L, today);
  const fill = h.target.kind === 'count' ? Math.min(1, (cur || 0) / (h.target.count || 1)) : done ? 1 : 0;
  const label = h.target.kind === 'count' ? `${h.name}: ${cur || 0} of ${h.target.count} ${h.target.unit || ''} today. ${done ? 'Tap to clear.' : 'Tap to add one.'}` : `${done ? 'Completed' : 'Complete'} today: ${h.name}`;
  return (
    <div className="orb-box" style={nth(i)}>
      <button type="button" className={`orb${done ? ' on' : ''}`} role={h.target.kind === 'count' ? undefined : 'checkbox'} aria-checked={h.target.kind === 'count' ? undefined : done} aria-label={label} onClick={(e) => onTick(h, e.currentTarget)}>
        {pulse ? <span key={pulse} className="orb-burst" aria-hidden="true" /> : null}
        <span className="orb-clip" aria-hidden="true"><span className="orb-liq" style={{ transform: `translateY(${((1 - fill) * 100).toFixed(1)}%)`, opacity: fill > 0 ? 1 : 0 }}>
          <svg viewBox="0 0 144 10" preserveAspectRatio="none"><path d="M0 5 Q18 -1 36 5 T72 5 T108 5 T144 5 V10 H0 Z" fill="var(--accent)" /></svg>
        </span></span>
        <span className="orb-num" aria-hidden="true"><Count value={streak} /></span>
      </button>
      <span className="mono muted tiny clip" style={{ maxWidth: '100%' }} aria-hidden="true">{h.name}</span>
    </div>);
});
/** One habit's week, with a check for every day so far. */
const WeekCard = memo(function WeekCard({ h, L, today, onTick }: { h: Habit; L: LogMap; today: string; onTick: (h: Habit, el: Element | null) => void }) {
  const week = weekDays(mondayOf(today));
  const weekDone = week.filter((d) => isDone(h, L[d])).length, need = h.target.kind === 'weekly' ? h.target.perWeek || 1 : Math.max(1, 7 - h.restDays.length);
  return (
    <section className="card col habit-card" aria-label={h.name}>
      <button type="button" className="row between" style={{ minHeight: 48, width: '100%', padding: '0 10px' }} onClick={() => useApp.getState().open('habitInfo', { id: h.id })}>
        <span className="col" style={{ gap: 0 }}>
          <span style={{ fontFamily: 'var(--f-head)', fontSize: '1.0625rem', fontWeight: 500, overflowWrap: 'anywhere' }}>{h.name}<span className="sr"> history.</span></span>
          <span className="mono muted tiny">{Math.min(100, Math.round((weekDone / need) * 100))}% this week · {weekDone} of {need}</span>
        </span>
        <Icon name="right" size={18} />
      </button>
      <div className="dots" role="group" aria-label={`${h.name} this week`}>
        {week.map((d, i) => { const on = isDone(h, L[d]), rest = h.target.kind !== 'weekly' && !isDue(h, d) && d >= h.createdOn; return (
          <button type="button" key={d} disabled={d > today} role="checkbox" aria-checked={on} aria-label={`${DOW[i]}${rest ? ', rest day' : ''}`} className={`${on ? 'on' : ''}${rest ? ' rest' : ''}${d === today ? ' today' : ''}`}
            onClick={(e) => (d === today && h.target.kind !== 'count' ? onTick(h, e.currentTarget.querySelector('i')) : tickHabit(h, d, L[d], e.currentTarget.querySelector('i')))}>{DOW[i][0]}<i /></button>); })}
      </div>
    </section>
  );
});

const WEEKS = 12;
/** A habit's last 12 weeks, its best streak and how often it was done. Opened from the habit's name. */
export function HabitInfo({ id }: { id: string }) {
  const { today } = useNow();
  const open = useApp((s) => s.open);
  const data = useLiveAt(`habit:${id}`, today, loadHabitInfo(id, today)).value, h = data?.h;
  if (!h) return null;
  const L = data!.log;
  const start = mondayOf(addDays(today, -7 * (WEEKS - 1)));
  const days = Array.from({ length: WEEKS * 7 }, (_, i) => addDays(start, i));
  const doneCount = days.filter((d) => d <= today && isDone(h, L[d])).length;
  const streak = forgivingStreak(h, L, today), best = Math.max(bestStreak(h, L, today), streak), r = rate(h, L, today, WEEKS);
  const cur = L[today];
  return <>
    <div className="col" style={{ gap: 2 }}><span className="label">Last 12 weeks</span><h3 style={{ fontSize: '1.5rem' }}>{h.name}</h3>
      <span className="small muted">{h.cue || (h.target.kind === 'weekly' ? `${h.target.perWeek} times a week` : h.target.kind === 'count' ? `${h.target.count} ${h.target.unit || ''} a day` : 'Every day')}</span></div>
    {streak === 42 && <p className="notice" role="status"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h14v13H5zM5 17v3M9 17v3M13 17v3M17 17v3M19 17v3M5 8h14" /></svg><span className="grow">42 in a row. Don't panic.</span></p>}
    <div className="heat12" role="img" aria-label={`Done on ${doneCount} of the last ${WEEKS * 7} days. Columns are weeks, rows are Monday to Sunday.`}>
      {days.map((d) => <i key={d} className={`${d > today ? 'future' : isDone(h, L[d]) ? 'on' : !isDue(h, d) ? 'rest' : ''}${d === today ? ' now' : ''}`} />)}
    </div>
    <div className="row" style={{ gap: 12 }}>
      <div className="card col grow" style={{ gap: 2 }}><span className="label">Best streak</span><span className="big-num accent" style={{ fontSize: '1.75rem' }}>{best}<span className="mono muted tiny" style={{ marginLeft: 6, fontWeight: 400 }}>{unitOf(h)}s</span></span></div>
      <div className="card col grow" style={{ gap: 2 }}><span className="label">12-week rate</span><span className="big-num accent" style={{ fontSize: '1.75rem' }}>{r == null ? '–' : `${Math.round(r * 100)}%`}</span></div>
    </div>
    {h.target.kind === 'count' && <div className="row between"><span>Today</span><span className="row" style={{ gap: 4 }}>
      <button type="button" className="icon-btn" aria-label={`One less ${h.target.unit || h.name}`} onClick={() => void setHabitLog(h, today, Math.max(0, (cur || 0) - 1))}>−</button>
      <span className="mono small" style={{ minWidth: 48, textAlign: 'center' }} role="status">{cur || 0}/{h.target.count}</span>
      <button type="button" className="icon-btn on" aria-label={`One more ${h.target.unit || h.name}`} onClick={() => { haptic(); void setHabitLog(h, today, (cur || 0) + 1); }}>+</button>
    </span></div>}
    {h.restDays.length > 0 && <p className="small muted">Rest days: {[...h.restDays].sort().map((d) => DOW[d]).join(', ')}. They never count as a miss.</p>}
    <p className="small muted">Current streak: {streak} {unitOf(h)}{streak === 1 ? '' : 's'}. One missed day does not end it. To change a day before this week, open it from the Calendar.</p>
    <button type="button" className="btn" onClick={() => open('habit', { id: h.id })}>Edit habit</button>
  </>;
}
