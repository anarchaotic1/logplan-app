import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { addDays, daysBetween, DOW, dow, fmtDur, fmtMin, isoDate, isoWeek, MONTHS, mondayOf, parseISO, weekDays, type ISODate } from '../lib/dates';
import { db, kvGet, kvSet } from '../lib/db';
import type { Block, Habit, HabitLog, Meal, Todo } from '../lib/model';
import { useDebounced, useDirection, useEvent, useLive, useLiveAt, useNow, useReduce } from '../hooks';
import { goToday, setInnerBack, useApp } from '../store';
import { getFocus, saveJournal, shiftBlock, startFocus } from '../data';
import { dayName, ensureDay, loadDay, primeAround, type DayData, type DayMode } from '../queries';
import { DRAG_BACK, ENTER, FADE, originOf, type Origin } from '../motion';
import { useHeld } from '../fx';
import { useSpace } from '../look';
import { blockClock, dayOrder, nowBlock, type DayPart } from '../lib/day';
import { isDone } from '../lib/habits';
import { starAt } from '../fx';
import { haptic, isNative } from '../lib/native';
import { backupStale, hideRestoreOffer, restoreReturned, useBackup } from '../backupctl';
import { carryNow, dismissCarryNow, endFocus, moveUnfinishedNow, sayUndo, tickHabit, toggleBlock, toggleTodo } from './act';
import { DOWNLOAD_URL, useUpdate } from '../update';
import { signInAndSync, useSync } from '../syncctl';
import { AutoText, Check, Icon, PolicyLinks, Screen, SwipeRow, useArrivals, useGlide, type How } from './common';
import { MiniRing } from './Ring';
import { SleepCard } from './SleepArc';
import { SleepRecord } from './SleepRecord';
import { Horizon } from './Horizon';
import { AllDay, EventNow, Soon, useEvents } from './Events';
import { HourCard, HoursPage } from './Hours';
import { eventNow, type CalEvent } from '../lib/phonecal';
import { useWelcoming, Welcome } from './Welcome';

export function dateLabel(date: string) {
  const d = parseISO(date);
  return `${DOW[dow(date)]} ${d.getDate()} ${MONTHS[d.getMonth()]} · Week ${isoWeek(date).week}`;
}
export const longDate = (date: string) => parseISO(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
export function weekProgress(h: Habit, logs: HabitLog[], day: string) {
  const days = weekDays(mondayOf(day));
  const done = days.filter((d) => isDone(h, logs.find((l) => l.habitId === h.id && l.date === d)?.value)).length;
  const need = h.target.kind === 'weekly' ? h.target.perWeek || 1 : 7 - h.restDays.length;
  return { done, need };
}
/** Horizontal swipe that steps one day back or forward. The arrow buttons next to it do the same without a gesture. */
function SwipeDay({ children, onStep, style }: { children: ReactNode; onStep: (n: number) => void; style?: React.CSSProperties }) {
  const reduce = useReduce();
  return (
    <motion.div style={{ touchAction: 'pan-y', ...style }} drag={reduce ? false : 'x'} dragDirectionLock dragConstraints={{ left: 0, right: 0 }} dragElastic={0.3} dragSnapToOrigin dragTransition={DRAG_BACK}
      onDragEnd={(_, i) => { if (i.offset.x < -64 || i.velocity.x < -500) onStep(1); else if (i.offset.x > 64 || i.velocity.x > 500) onStep(-1); }}>
      {children}
    </motion.div>
  );
}

/** One day, in full and editable. The Today tab shows it for the selected date; the Calendar opens any day in it.
 *  Everything on it is one read, and it always shows one day: when the date changes the old day stays until the new one is here. */
export function DayView({ date, onDate, mode, onBack }: { date: ISODate; onDate: (d: ISODate) => void; mode: DayMode; onBack?: () => void }) {
  const { today, min } = useNow();
  const isToday = date === today;
  const day = useLiveAt(dayName(mode, isToday), date, loadDay(date, isToday, mode), date >= today ? () => ensureDay(date) : undefined);
  useEffect(() => { if (day.fresh) primeAround(day.at, today, mode); }, [day.at, day.fresh, today, mode]);
  // The hour view grows out of what was tapped; going back returns to the same place on the page.
  const [view, setView] = useState<{ on: 'home' | 'timeline' | 'sleep'; how: How }>({ on: 'home', how: '' });
  const from = useRef<{ origin: Origin | null; top: number }>({ origin: null, top: 0 });
  const into = (on: 'timeline' | 'sleep') => (el?: Element | null) => { from.current = { origin: originOf(el), top: document.getElementById('main')?.scrollTop ?? 0 }; setView({ on, how: 'grow' }); };
  const hours = useEvent(into('timeline')), record = useEvent(into('sleep'));
  const home = useEvent(() => setView({ on: 'home', how: 'back' }));
  useEffect(() => { if (view.on === 'home') return; setInnerBack(home); return () => setInnerBack(null); }, [view.on, home]);
  // Steps count from the day that was asked for, so quick taps add up even while a day is still being read.
  const step = useEvent((n: number) => { haptic(); onDate(addDays(date, n)); });
  const events = useEvents(day.at, day.value?.blocks ?? NONE);
  if (view.on === 'timeline' && day.value) return <Screen key="timeline" how={view.how} origin={from.current.origin}><HoursPage blocks={day.value.blocks} logs={day.value.logs} events={events} date={day.at} fresh={day.fresh} onBack={home} /></Screen>;
  if (view.on === 'sleep') return <Screen key="sleep" how={view.how} origin={from.current.origin} top={0}><SleepRecord today={today} onBack={home} /></Screen>;
  return <Screen key="home" how={view.how} origin={from.current.origin} top={from.current.top}><Home date={day.at} data={day.value} events={events} fresh={day.fresh} today={today} min={min} mode={mode} step={step} onDate={onDate} onBack={onBack} onHours={hours} onRecord={record} enter={!view.how} /></Screen>;
}

function Home({ date, data, events, fresh, today, min, mode, step, onDate, onBack, onHours, onRecord, enter }: { date: ISODate; data: DayData | undefined; events: CalEvent[]; fresh: boolean; today: ISODate; min: number; mode: DayMode; step: (n: number) => void; onDate: (d: ISODate) => void; onBack?: () => void; onHours: (el?: Element | null) => void; onRecord: (el?: Element | null) => void; enter: boolean }) {
  const startHour = useApp((s) => s.settings.startHour), list = useMemo(() => (data?.blocks ?? []).filter((b) => b.title.trim() || b.log.trim()), [data?.blocks]);
  const isToday = date === today;
  // Seven quick taps on the date open the night sky.
  const taps = useRef({ n: 0, at: 0 });
  const tapDate = (e: React.MouseEvent) => {
    const t = taps.current, at = Date.now();
    t.n = at - t.at > 2000 ? 1 : t.n + 1; t.at = at;
    if (t.n === 7) { t.n = 0; haptic('success'); useApp.setState({ skyOpen: { date, x: e.clientX, y: e.clientY } }); } else if (t.n > 1) starAt(e.clientX, e.clientY);
  };
  // On the very first day a card asks what is on, and everything else waits until it is answered.
  const welcoming = useWelcoming(date, data?.blocks ?? NONE, (data?.todos.length ?? 0) + (data?.logs.length ?? 0) + (data?.journal ? 1 : 0) + (data?.sleep ? 1 : 0)), hello = mode === 'today' && welcoming !== 'no';
  const far = !hello && Math.abs(daysBetween(mondayOf(today), mondayOf(date))) > 0; // today is a tap away on the row of days while it is on it
  return <>
    {mode === 'today' && <Horizon bare={hello} date={date} today={today} min={min} blocks={list} startHour={startHour} enter={enter} step={step} onDate={onDate} onTapDate={tapDate} wrapDate={(c) => <SwipeDay onStep={step}>{c}</SwipeDay>} />}
    <div className="page">
      {mode === 'calendar' && <header className="col" style={{ gap: 6 }}>
        <div className="row between" style={{ gap: 4 }}>
          {onBack && <button type="button" className="icon-btn" aria-label="Back to the month" onClick={onBack}><Icon name="left" /></button>}
          <button type="button" className="icon-btn bare" aria-label="Previous day" onClick={() => step(-1)}><Icon name="left" size={18} /></button>
          <SwipeDay onStep={step} style={{ flex: 1, minWidth: 0, textAlign: 'center' }}><span className="label" style={{ display: 'block', padding: '14px 0', userSelect: 'none', WebkitUserSelect: 'none' }} onClick={tapDate}>{dateLabel(date)}</span></SwipeDay>
          <button type="button" className="icon-btn bare" aria-label="Next day" onClick={() => step(1)}><Icon name="right" size={18} /></button>
        </div>
        <h1>{isToday ? 'Today' : longDate(date)}</h1>
      </header>}
      {far && mode === 'today' && <button type="button" className="chip on plain" style={{ alignSelf: 'flex-start' }} onClick={() => goToday(today)}>Back to today</button>}
      {hello && data && welcoming === 'yes' && <Welcome date={date} blocks={data.blocks} events={events} />}
      {hello && data && list.length > 0 && <HourCard date={date} today={today} list={list} logs={data.logs} events={events} todos={data.todos} fresh={fresh} min={min} startHour={startHour} onHours={onHours} />}
      {data && !hello && <DayBody date={date} data={data} events={events} fresh={fresh} today={today} min={min} mode={mode} onHours={onHours} onRecord={onRecord} />}
    </div>
  </>;
}

function DayBody({ date, data, events, fresh, today, min, mode, onHours, onRecord }: { date: ISODate; data: DayData; events: CalEvent[]; fresh: boolean; today: ISODate; min: number; mode: DayMode; onHours: (el?: Element | null) => void; onRecord: (el?: Element | null) => void }) {
  const name = useApp((s) => s.settings.name).trim(), sp = useSpace();
  const focusLen = useApp((s) => s.settings.focusLen), startHour = useApp((s) => s.settings.startHour);
  const isToday = date === today;
  const { blocks, logs, todos, carry, countdowns } = data;
  const focus = useLive(getFocus, [], null, 'focus');
  const list = useMemo(() => blocks.filter((b) => b.title.trim() || b.log.trim()), [blocks]);
  // A block that was just completed on the card stays there until its finish has played.
  const leaving = useHeld((s) => s.now);
  const current = isToday ? list.find((b) => b.id === leaving) ?? nowBlock(list, min, startHour) : undefined;
  const allDay = useMemo(() => events.filter((e) => e.allDay), [events]);
  // An event that is on, or that comes before the next block, takes the place of the Now card; never of a block that is on, late, or just being finished.
  const evNow = isToday && !leaving ? eventNow(events, current && !blockClock(current, min, startHour).late ? current : current && { start: min, dur: 0 }, min, startHour) : undefined;
  const urgent = countdowns.map((c) => ({ c, n: daysBetween(date, c.target) })).filter((x) => x.n >= 0 && x.n <= 7).sort((a, b) => a.n - b.n);
  const focusBlock = focus ? blocks.find((b) => b.id === focus.blockId) : undefined;
  const saved = useApp((s) => s.settings.dayOrder), order = useMemo(() => dayOrder(saved), [saved]);
  // A new day slides in from the side it lies on, in layers: each part starts a little later and further out than the one above it.
  // The first one just appears with its page.
  const dir = useDirection(date);
  const slide = (i: number) => (dir ? { className: 'in-slide', style: { ['--dx' as string]: `${dir * (14 + i * 9)}px`, ['--i' as string]: i } } : { className: undefined, style: undefined });
  const open = min >= 1080 && isToday ? list.filter((b) => !b.done).length + todos.filter((t) => !t.done).length : 0;
  // The next block comes in from the side only when it takes the place of one that was here.
  const firstNow = useRef(current?.id);
  if (!isToday) firstNow.current = undefined; else firstNow.current ??= current?.id;
  // What moves with its part: what is left for tomorrow stays under the to-dos.
  const slid = (part: DayPart | 'rest', children: ReactNode) => { const s = slide(part === 'rest' ? order.length : order.indexOf(part)); return <div key={`${part}${date}`} className={`col ${s.className ?? ''}`} style={{ gap: 14, ...s.style }}>{children}</div>; };
  const parts: Record<DayPart, ReactNode> = {
    now: <>
      {evNow ? <EventNow key={evNow.uid} e={evNow} min={min} startHour={startHour} /> : isToday && list.length > 0 && (current
        ? <NowCard key={current.id} b={current} events={events} min={min} startHour={startHour} still={firstNow.current === current.id} focusing={focus?.blockId === current.id} onFocus={() => { haptic('medium'); useApp.setState({ focusHidden: false }); void startFocus(current.id, focusLen); }} />
        : <section className={`now perfect${firstNow.current ? ' arrive' : ''}`} aria-label="Perfect day">
            <span className="label accent">All blocks done</span><h2>Perfect day{name && `, ${name}`}</h2>{sp && <p className="muted small">{todos.every((t) => t.done) ? 'Every star is lit: your ship is in the sky.' : 'Finish your to-dos too and the constellation is whole.'}</p>}
            <button type="button" className="star-btn" aria-label="Look up" onClick={(e) => { haptic(); const o = originOf(e.currentTarget); useApp.setState({ skyOpen: { date, x: o?.x ?? 0, y: o?.y ?? 0 } }); }}><Icon name="star" size={22} /></button>
          </section>)}
    </>,
    // The countdowns of the coming week, then the birthdays and other all-day events. A day without any has no gap for them.
    days: urgent.length + allDay.length > 0 && slid('days', <>
      {urgent.length > 0 && <ul className="chips" aria-label="Countdowns" style={{ listStyle: 'none', margin: 0, padding: 0 }}>{urgent.map(({ c, n }) => <li key={c.id} className="tag" style={{ padding: '6px 10px' }}>{c.label} · {n === 0 ? 'today' : `${n}d`}</li>)}</ul>}
      {allDay.length > 0 && <AllDay events={allDay} />}
    </>),
    journal: slid('journal', <JournalCard date={date} stored={data.journal} />),
    blocks: slid('blocks', <HourCard date={date} today={today} list={list} logs={logs} events={events} todos={todos} fresh={fresh} min={min} startHour={startHour} onHours={onHours} />),
    todos: slid('todos', <>
      <TodoList date={date} todos={todos} fresh={fresh} />
      {open > 0 && <button type="button" className="btn quiet" style={{ alignSelf: 'center' }} onClick={() => void moveUnfinishedNow(date, addDays(date, 1), 'tomorrow', true)}>Move {open === 1 ? 'the unfinished one' : `all ${open} unfinished`} to tomorrow</button>}
    </>),
    sleep: date <= today && slid('sleep', <SleepCard date={date} today={today} isToday={isToday} rec={data.sleep} onRecord={onRecord} />),
  };
  return <>
      {mode === 'today' && <BackupNotice />}
      {mode === 'today' && <UpdateNotice />}
      {mode === 'today' && <SyncNotice />}
      {carry.length > 0 && (
        <div className="notice" role="status">
          <span>{carry.length} unfinished from the last week</span>
          <span className="row" style={{ gap: 4 }}>
            <button type="button" className="btn primary" onClick={() => void carryNow(today, carry)}>Carry over</button>
            <button type="button" className="btn quiet" onClick={() => void dismissCarryNow(today)}>Dismiss</button>
          </span>
        </div>
      )}
      {focusBlock && focus && <FocusBar title={focusBlock.title} startedAt={focus.startedAt} />}

      {order.map((p) => <Fragment key={p}>{parts[p]}</Fragment>)}

      {mode === 'calendar' && slid('rest', <>
        <DayHabits date={date} habits={data.habits} logs={data.weekLogs} />
        <DayMeals date={date} meals={data.meals} />
      </>)}
      {mode === 'today' && <button type="button" className="btn quiet muted" style={{ alignSelf: 'center' }} onClick={() => useApp.getState().open('arrange')}><Icon name="arrange" size={18} />Arrange sections</button>}
      {mode === 'today' && !isNative && <footer className="about">
        <p className="small muted">Log/Plan plans your day and keeps track of it: blocks, to-dos, meals, habits, sleep and a journal. Your entries stay in this browser unless you turn on sync with your own Google Drive.</p>
        <PolicyLinks />
      </footer>}
  </>;
}

const TodoList = memo(function TodoList({ date, todos, fresh }: { date: ISODate; todos: Todo[]; fresh: boolean }) {
  const held = useHeld((s) => s.rows), low = (t: Todo) => Number(t.done && !held.has(t.id)); // a finished one sinks once its finish has played
  const rest = [...todos].sort((a, b) => low(a) - low(b) || Number(!!b.main) - Number(!!a.main) || (a.time ?? 1e9) - (b.time ?? 1e9));
  const isNew = useArrivals(rest.map((t) => t.id), date, fresh);
  const ref = useGlide(rest.map((t) => t.id).join(), date);
  return (
    <section className="card tight" aria-label="To-dos">
      <div className="head" style={{ paddingLeft: 12 }}><h2 className="label">To-dos{todos.length ? ` · ${todos.filter((t) => t.done).length}/${todos.length}` : ''}</h2></div>
      <div className="sep" ref={ref}>
        {rest.map((t) => <TodoRow key={t.id} t={t} arrive={isNew(t.id)} />)}
        <button type="button" data-k="add" className="row muted" style={{ width: '100%', minHeight: 52, paddingLeft: 12 }} onClick={() => useApp.getState().open('capture', { mode: 'todo', date })}>
          <span className="accent" style={{ display: 'inline-flex' }}><Icon name="plus" size={18} /></span>Add to-do
        </button>
      </div>
    </section>
  );
});
const TodoRow = memo(function TodoRow({ t, arrive }: { t: Todo; arrive: boolean }) {
  return (
    <SwipeRow k={t.id} arrive={arrive} onCommit={(el) => toggleTodo(t, el)}>
      <Check on={t.done} label={`${t.done ? 'Completed' : 'Complete'}: ${t.text}`} onToggle={(el) => toggleTodo(t, el)} />
      <button type="button" className="do-title" onClick={() => useApp.getState().open('todo', { id: t.id })}>
        <span><span className="sr">Edit to-do </span><span className={`tx${t.done ? ' struck' : ''}`}>{t.text}</span></span>
        {(t.when || t.carriedFrom) && <span className="muted small">{[t.when, t.carriedFrom ? 'carried over' : ''].filter(Boolean).join(' · ')}</span>}
      </button>
      {t.time != null && <span className="mono muted small">{fmtMin(t.time)}</span>}
      {t.remindAt != null && <span className="accent" role="img" aria-label={`Reminder at ${fmtMin(t.remindAt)}`} style={{ display: 'inline-flex' }}><Icon name="bell" size={16} /></span>}
    </SwipeRow>
  );
});

/** Habits and meals of one day. Only a day opened from the Calendar shows them: Today leaves them to their own tabs, and this is
 *  the one place where habits from before this week can still be corrected. */
const DayHabits = memo(function DayHabits({ date, habits, logs }: { date: ISODate; habits: Habit[]; logs: HabitLog[] }) {
  if (!habits.length) return null;
  return (
    <section aria-label="Habits" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 8 }}>
      {habits.map((h) => {
        const { done, need } = weekProgress(h, logs, date);
        const cur = logs.find((l) => l.habitId === h.id && l.date === date)?.value;
        const on = isDone(h, cur);
        return (
          <button type="button" key={h.id} className="card row" style={{ padding: '8px 12px', gap: 10, minHeight: 56, borderColor: on ? 'var(--a50)' : undefined, background: on ? 'var(--a08)' : undefined }} role="checkbox" aria-checked={on} onClick={(e) => tickHabit(h, date, cur, e.currentTarget.querySelector('svg'))}>
            <MiniRing value={done / need} />
            <span className="col grow" style={{ gap: 0 }}>
              <span className="clip small" style={{ fontWeight: 500 }}>{h.name}<span className="sr">, {on ? 'done' : 'not done'} for this day,</span></span>
              <span className="mono muted tiny"><span aria-hidden="true">{on ? '✓ ' : ''}</span>{done}/{need}<span className="sr"> this week</span></span>
            </span>
          </button>
        );
      })}
    </section>
  );
});
const DayMeals = memo(function DayMeals({ date, meals }: { date: ISODate; meals: Meal[] }) {
  const setTab = useApp((s) => s.setTab), setDate = useApp((s) => s.setDate);
  return (
    <button type="button" className="card row" style={{ width: '100%', minHeight: 56 }} onClick={() => { setDate(date); setTab('meals'); }}>
      <span className="accent" style={{ display: 'inline-flex' }}><Icon name="meals" size={22} /></span>
      <span className="col grow" style={{ gap: 0 }}><span>Meals{meals.length ? ` · ${meals.length}` : ''}</span><span className="muted small clip">{meals.length ? meals.map((m) => m.name).join(', ') : 'Nothing logged for this day.'}</span></span>
      <Icon name="right" size={18} />
    </button>
  );
});

/** The day's journal line, saved as you type. Stored in the `intention` field of the day's journal record, as before it was renamed. */
const JournalCard = memo(function JournalCard({ date, stored }: { date: ISODate; stored: string }) {
  const [v, setV] = useState(stored);
  const dirty = useRef(false), text = useRef(v);
  text.current = v;
  useEffect(() => { if (!dirty.current) setV(stored); }, [stored]);
  const save = useDebounced((t: string) => { void saveJournal(date, { intention: t }); }, 500);
  // Leaving the day or the tab in the middle of a sentence keeps it.
  useEffect(() => () => { if (dirty.current) void saveJournal(date, { intention: text.current.trim() }); }, [date]);
  return (
    <section className="card col" aria-label="Journal" style={{ gap: 4 }}>
      <h2 className="label accent">Journal</h2>
      <AutoText className="bare-input" label="Journal" placeholder="What matters most today?" value={v} onChange={(t) => { dirty.current = true; setV(t); save(t); }}
        onBlur={() => { if (dirty.current) { void saveJournal(date, { intention: v.trim() }); dirty.current = false; } }} />
    </section>
  );
});
/** The block that is running or comes next: what to do now, a ring for the time left, Complete and Focus. Swiping it right completes it too. */
function NowCard({ b, events, min, startHour, focusing, onFocus, still }: { b: Block; events: CalEvent[]; min: number; startHour: number; focusing: boolean; onFocus: () => void; still: boolean }) {
  const reduce = useReduce();
  const { running, late, left, until, frac } = blockClock(b, min, startHour);
  const name = b.title || b.log || 'Block';
  const ringText = running ? fmtDur(left) : late ? 'due' : fmtDur(until);
  const state = running ? 'Now' : late ? 'Overdue' : 'Next';
  const done = (el: Element | null) => { if (!b.done) toggleBlock(b, el); }; // once: the card is still here while it leaves
  // Late: it starts now. Still to come: a quarter of an hour later. Later blocks can follow from the block's own sheet.
  const shift = async () => {
    const by = late ? ((min - b.start) % 1440 + 1440) % 1440 : 15, { moved, undo } = await shiftBlock(b.id, by, { startHour });
    if (!moved) { useApp.getState().say('No room left in this day.'); return; }
    haptic(); sayUndo(late ? `${name} starts now.` : `${name} starts at ${fmtMin((b.start + by) % 1440)}.`, undo);
  };
  return (
    <motion.section className={`now${running ? ' live' : ''}`} aria-label={`${state}: ${name}`} initial={still ? false : reduce ? { opacity: 0 } : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ ...ENTER, opacity: FADE }}
      drag={reduce ? false : 'x'} dragDirectionLock dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0.03, right: 0.5 }} dragSnapToOrigin dragTransition={DRAG_BACK}
      onDragEnd={(e, i) => { if (i.offset.x > 96 || (i.velocity.x > 520 && i.offset.x > 24)) done((e.target as Element | null)?.closest?.('.now')?.querySelector('.btn.primary') ?? null); }}>
      <div className="now-top">
        <div className="col grow" style={{ gap: 4 }}>
          <span className="label accent">{state}</span>
          <h2><button type="button" className="now-title" onClick={() => useApp.getState().open('block', { id: b.id })}><span className="sr">Edit </span>{name}</button></h2>
          <span className="mono muted small">{fmtMin(b.start)} · {fmtDur(b.dur)}{b.cat ? ` · ${b.cat}` : ''}</span>
        </div>
        <span className="now-ring" role="img" aria-label={running ? `${fmtDur(left)} left` : late ? 'Planned time has passed' : `Starts in ${fmtDur(until)}`}>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="42" fill="none" stroke="var(--line)" strokeWidth="7" />
            <circle cx="50" cy="50" r="42" fill="none" stroke={running ? 'var(--warm)' : 'var(--accent)'} strokeWidth="7" strokeLinecap="round" pathLength={100} transform="rotate(-90 50 50)" style={{ strokeDasharray: `${(frac * 100).toFixed(1)} 100`, opacity: frac > 0 ? 1 : 0, transition: 'stroke-dasharray var(--draw)' }} />
          </svg>
          <span aria-hidden="true">{!running && !late && <small>in</small>}{ringText}</span>
        </span>
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn primary grow" style={{ minWidth: 'min(7.5rem, 100%)' }} aria-label={`Complete now: ${name}`} onClick={(e) => done(e.currentTarget)}><Icon name="check" size={18} />Complete</button>
        <button type="button" className="btn" data-focus-btn aria-label={focusing ? `Show the focus timer for ${name}` : `Start a focus timer for ${name}`} onClick={focusing ? () => useApp.setState({ focusHidden: false }) : onFocus}>Focus</button>
        {!running && <button type="button" className="btn" aria-label={late ? `Start now: ${name}` : `+15m: start 15 minutes later, ${name}`} onClick={() => void shift()}>{late ? 'Now' : '+15m'}</button>}
      </div>
      {events.length > 0 && <Soon events={events} min={min} startHour={startHour} />}
    </motion.section>
  );
}
/** Shown only when a backup needs attention: one came back with a reinstall, this phone is empty, or backups have been failing. */
function BackupNotice() {
  const open = useApp((s) => s.open);
  const { state, offer, offerHidden, restoring, looked } = useBackup();
  const empty = useLive(async () => (await db.rec.count()) === 0, [], false, 'empty');
  if (!isNative) return null;
  if ((offer || (empty && looked)) && !offerHidden) return (
    <div className="notice" role="status">
      <span className="grow">{offer ? `Your backup is here: ${offer.records} records from ${longDate(isoDate(new Date(offer.exportedAt)))}.` : 'New phone, or reinstalled? You can restore a backup.'}</span>
      <span className="row" style={{ gap: 4 }}>
        <button type="button" className="btn primary" disabled={restoring} onClick={() => { if (offer) void restoreReturned(); else open('settings'); }}>{restoring ? 'Restoring…' : 'Restore'}</button>
        <button type="button" className="btn quiet" disabled={restoring} onClick={() => void hideRestoreOffer()}>Dismiss</button>
      </span>
    </div>
  );
  if (backupStale(state)) return (
    <div className="notice" role="alert">
      <span className="grow">{state.allOk ? `No complete backup since ${longDate(isoDate(new Date(state.allOk)))}.` : 'Backups are not working yet.'}</span>
      <button type="button" className="btn primary" onClick={() => open('settings')}>See why</button>
    </div>
  );
  return null;
}
/** Sync is on, but Google wants a tap first. In a browser that is about once an hour. */
function SyncNotice() {
  const { connected, needSignIn, busy, error } = useSync();
  if (!connected || !needSignIn) return null;
  return (
    <div className="notice" role="status">
      <span className="grow">{error || 'Sync is waiting for Google.'}</span>
      <button type="button" className="btn primary" disabled={busy} onClick={() => void signInAndSync()}>Sync</button>
    </div>
  );
}
/** A newer app version, until it is dismissed or installed. */
function UpdateNotice() {
  const newer = useUpdate((s) => s.newer);
  const hidden = useLive(() => kvGet('updateHidden', 0), [], 0, 'update-hidden');
  if (!newer || hidden >= newer.build) return null;
  return (
    <div className="notice" role="status">
      <span className="grow">Version {newer.version} is ready.</span>
      <span className="row" style={{ gap: 4 }}>
        <a className="btn primary" href={DOWNLOAD_URL} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>Download</a>
        <button type="button" className="btn quiet" onClick={() => void kvSet('updateHidden', newer.build)}>Later</button>
      </span>
    </div>
  );
}
function FocusBar({ title, startedAt }: { title: string; startedAt: number }) {
  const [, force] = useState(0);
  useEffect(() => { const t = setInterval(() => force((n) => n + 1), 15000); return () => clearInterval(t); }, []);
  const m = Math.max(0, Math.round((Date.now() - startedAt) / 60000));
  return (
    <div className="notice" role="status">
      <span className="grow">Focus · {title || 'block'} · <span className="mono">{fmtDur(m)}</span></span>
      <span className="row" style={{ gap: 4 }}>
        <button type="button" className="btn" onClick={() => useApp.setState({ focusHidden: false })}>Show</button>
        <button type="button" className="btn primary" onClick={() => endFocus(true, title || 'Block')}>Done</button>
        <button type="button" className="icon-btn bare" aria-label="Cancel focus timer" onClick={() => endFocus(false, title || 'Block')}><Icon name="close" size={18} /></button>
      </span>
    </div>
  );
}

const NONE: Block[] = [];
