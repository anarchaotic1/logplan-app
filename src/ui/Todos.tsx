/** The to-dos of a day, with their steps, and under today's the ones that have no day. */
import { memo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { addDays, fmtMin, type ISODate } from '../lib/dates';
import type { Todo } from '../lib/model';
import { addStep, stepsDone, toggleStep } from '../data';
import { useNow } from '../hooks';
import { useHeld } from '../fx';
import { haptic } from '../lib/native';
import { useApp } from '../store';
import { moveTodo, toggleTodo } from './act';
import { Check, Fold, Icon, SwipeRow, useArrivals, useGlide } from './common';

/** Whether "Any day" is open, for as long as the app is. */
let drawer = false;
const NONE: Todo[] = [];

export const TodoList = memo(function TodoList({ date, todos, any, fresh }: { date: ISODate; todos: Todo[]; /** The to-dos without a day; only today has them. */ any?: Todo[]; fresh: boolean }) {
  const held = useHeld((s) => s.rows), low = (t: Todo) => Number(t.done && !held.has(t.id)); // a finished one sinks once its finish has played
  // One without a day that was just finished belongs to today; it stays where it was tapped until its finish has played.
  const loose = useRef(new Set<string>()), finishing = (t: Todo) => held.has(t.id) && loose.current.has(t.id);
  const free = any ? [...any, ...todos.filter(finishing)].sort((a, b) => (a.id < b.id ? -1 : 1)) : NONE;
  loose.current = new Set(free.map((t) => t.id));
  const rest = todos.filter((t) => !finishing(t)).sort((a, b) => low(a) - low(b) || Number(!!b.main) - Number(!!a.main) || (a.time ?? 1e9) - (b.time ?? 1e9));
  const isNew = useArrivals([...rest, ...free].map((t) => t.id), date, fresh);
  const ref = useGlide(rest.map((t) => t.id).join(), date), ref2 = useGlide(free.map((t) => t.id).join(), date);
  const [open, setOpen] = useState(''), [more, setMore] = useState(drawer);
  const tap = (id: string) => { haptic(); setOpen((o) => (o === id ? '' : id)); };
  const row = (t: Todo) => <TodoRow key={t.id} t={t} date={date} arrive={isNew(t.id)} open={open === t.id} onOpen={tap} />;
  return (
    <section className="card tight" aria-label="To-dos">
      <div className="head" style={{ paddingLeft: 12 }}><h2 className="label">To-dos{todos.length ? ` · ${todos.filter((t) => t.done).length}/${todos.length}` : ''}</h2></div>
      <div className="sep" ref={ref}>
        {rest.map(row)}
        <Add label="Add to-do" onClick={() => useApp.getState().open('capture', { mode: 'todo', date })} />
      </div>
      {any && <>
        <button type="button" className="td-h" aria-expanded={more} onClick={() => { haptic(); drawer = !more; setMore(drawer); }}><span className="td-hi"><Icon name="down" size={18} /></span><span className="grow">Any day</span><span className="muted small">{any.length || 'None'}</span></button>
        <Fold open={more}>
          <div className="sep td-any" ref={ref2} role="group" aria-label="To-dos for any day">
            {!free.length && <p className="muted small" style={{ padding: '4px 12px 12px' }}>To-dos without a date wait here.</p>}
            {free.map(row)}
            <Add label="Add to-do for any day" onClick={() => useApp.getState().open('capture', { mode: 'todo', any: true })} />
          </div>
        </Fold>
      </>}
    </section>
  );
});
const Add = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" data-k="add" className="row muted" style={{ width: '100%', minHeight: 52, paddingLeft: 12 }} onClick={onClick}>
    <span className="accent" style={{ display: 'inline-flex' }}><Icon name="plus" size={18} /></span>{label}
  </button>
);

const TodoRow = memo(function TodoRow({ t, date, arrive, open, onOpen }: { t: Todo; date: ISODate; arrive: boolean; open: boolean; onOpen: (id: string) => void }) {
  const n = t.steps?.length ?? 0, note = [n > 0 && !t.done ? `${stepsDone(t)} of ${n} steps` : '', t.when, t.carriedFrom ? 'carried over' : ''].filter(Boolean).join(' · ');
  return (
    <div className={`td${open ? ' open' : ''}`} data-k={t.id}>
      <SwipeRow k={t.id} arrive={arrive} onCommit={(el) => toggleTodo(t, el)}>
        <Check on={t.done} label={`${t.done ? 'Completed' : 'Complete'}: ${t.text}`} onToggle={(el) => toggleTodo(t, el)} parts={t.steps?.map((s) => s.d)} />
        <button type="button" className="do-title" aria-expanded={open} onClick={() => onOpen(t.id)}>
          <span><span className="sr">To-do: </span><span className={`tx${t.done ? ' struck' : ''}`}>{t.text}</span></span>
          {note && <span className="muted small">{note}</span>}
        </button>
        {t.time != null && !t.undated && <span className="mono muted small">{fmtMin(t.time)}</span>}
        {t.remindAt != null && <span className="accent" role="img" aria-label={`Reminder at ${fmtMin(t.remindAt)}`} style={{ display: 'inline-flex' }}><Icon name="bell" size={16} /></span>}
        {t.undated && !t.done && <button type="button" className="td-day" aria-label={`Do it today: ${t.text}`} onClick={() => { haptic(); void moveTodo(t, date); }}>Today</button>}
      </SwipeRow>
      <Fold open={open}><Steps t={t} /></Fold>
    </div>
  );
});
/** What an opened to-do shows under its title: its steps, a line to add one, and where else it can go. */
function Steps({ t }: { t: Todo }) {
  const { today } = useNow(), tomorrow = addDays(today, 1), pick = useRef<HTMLInputElement>(null);
  const tick = async (id: string, el: Element) => {
    haptic();
    // The last step finishes the to-do, and opening a step of a finished one opens it again.
    const all = await toggleStep(t.id, id);
    if (all !== undefined && all !== t.done) toggleTodo(t, el.closest('.td')?.querySelector('.check'));
  };
  const add = (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = e.currentTarget.elements.namedItem('step') as HTMLInputElement, v = f.value.trim(); if (!v) return; f.value = ''; haptic(); void addStep(t.id, v); };
  return (
    <div className="td-l">
      {t.steps?.map((s) => (
        <button type="button" key={s.id} className="td-s" role="checkbox" aria-checked={s.d} onClick={(e) => void tick(s.id, e.currentTarget)}>
          <i aria-hidden="true">{s.d && <motion.svg viewBox="0 0 24 24" initial={{ scale: 0.4 }} animate={{ scale: 1 }}><path d="M6.500 12.500l3.500 3.500 7.500-8" /></motion.svg>}</i><span className={s.d ? 'struck' : undefined}>{s.t}</span>
        </button>))}
      <form onSubmit={add}><i aria-hidden="true"><Icon name="plus" size={16} /></i><input name="step" maxLength={120} autoComplete="off" enterKeyHint="done" placeholder="Add a step" aria-label={`Add a step to ${t.text}`} /></form>
      <div className="td-w">
        {(t.undated || t.date !== today) && <button type="button" className="chip plain" onClick={() => void moveTodo(t, today)}>Today</button>}
        {(t.undated || t.date !== tomorrow) && <button type="button" className="chip plain" onClick={() => void moveTodo(t, tomorrow)}>Tomorrow</button>}
        {!t.undated && !t.done && <button type="button" className="chip plain" onClick={() => void moveTodo(t, null)}>Any day</button>}
        <label className="chip plain td-d">Pick a date<input ref={pick} type="date" aria-label={`Pick a date for ${t.text}`} min="2020-01-01" onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* the field opens it by itself */ } }} onChange={(e) => { const v = e.target.value; if (/^20\d\d-/.test(v)) void moveTodo(t, v); }} /></label>
        <button type="button" className="chip plain" onClick={() => useApp.getState().open('todo', { id: t.id })}>Edit<span className="sr"> to-do {t.text}</span></button>
      </div>
    </div>
  );
}
