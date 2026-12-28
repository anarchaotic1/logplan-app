import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { addDays, dayMin, DOW, dow, fmtDur, fmtMin, nowMin, parseHM, parseISO, snap15, type ISODate } from '../lib/dates';
import { byType, byTypeDate, db, plannedBlocks } from '../lib/db';
import { ANY_DAY } from '../lib/model';
import type { Block, Countdown, Habit, HabitLog, MealCat, Recurring, Todo } from '../lib/model';
import { nextSlot, slotAfter } from '../lib/day';
import { reminderTime } from '../lib/notif';
import { useLive, useNow } from '../hooks';
import { useApp, type SheetState } from '../store';
import { HabitInfo } from './Habits';
import { addBlock, addHabit, addMeal, addStep, addTodo, dropIfEmpty, getFocus, makeRepeat, moveItem, patch, placeTodo, put, removeStep, renameStep, ruleFor, shiftBlock, stopRepeating, tagFor, uid } from '../data';
import { isDone } from '../lib/habits';
import { haptic, notifPermission, showKeyboard } from '../lib/native';
import { AutoText, Check, Icon, Seg, Sheet } from './common';
import { longDate } from './Day';
import { SettingsSheet } from './Settings';
import { ArrangeSheet } from './Arrange';
import { PLANNING, PlanningSheet, type PlanPart } from './Planning';
import { CalendarsSheet, EventSheet } from './Events';
import { WidgetsSheet } from './Widgets';
import { nowOn } from '../lib/logs';
import { LogForm, LogSheet, openLog, StopSheet } from './Log';
import { beginTimer, removeWithUndo, sayUndo, stopRepeatingNow, stopTimer, tickHabit, toggleBlock, toggleTodo } from './act';
import { CutSheet, SoundsSheet } from './Sounds';
import { KINDS } from '../lib/sounds';

function useRec<T>(id: string | undefined): T | undefined {
  return useLive(async () => (id ? ((await db.rec.get(id)) as T | undefined) : undefined), [id], undefined);
}
/** Saves the sheets have started. Anything that reads a record back waits for these first. */
let writes: Promise<unknown> = Promise.resolve();
const track = (p: Promise<unknown>) => { writes = Promise.all([writes, p]).catch((e) => console.error(e)); };

/** A text field that owns what is typed, so a save never moves the cursor. It saves after a pause (`ms`; 0 = at once, null = no pause),
 *  on blur, on Enter, when the app goes to the background and when the sheet closes. Text that is not `ok` is never saved, and on blur
 *  the field goes back to what is stored. `save` may return the text to show instead. */
export function useDraft(stored: string, save: (v: string) => string | void, ms: number | null = 400, ok: (v: string) => boolean = () => true) {
  const [value, setValue] = useState(stored);
  const st = useRef({ v: stored, dirty: false, typing: false, stored, save, ok, t: undefined as ReturnType<typeof setTimeout> | undefined }).current;
  st.save = save; st.stored = stored; st.ok = ok;
  const flush = useRef(() => {
    clearTimeout(st.t);
    if (!st.dirty || !st.ok(st.v)) return;
    st.dirty = false;
    const shown = st.save(st.v);
    if (typeof shown === 'string') { st.v = shown; setValue(shown); }
  }).current;
  useEffect(() => { if (!st.typing && !st.dirty) { st.v = stored; setValue(stored); } }, [st, stored]);
  useEffect(() => {
    const hide = () => { if (document.hidden) flush(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); flush(); };
  }, [flush]);
  const onChange = (v: string) => {
    st.v = v; st.dirty = true; st.typing = true; setValue(v);
    clearTimeout(st.t);
    if (ms === 0) flush(); else if (ms != null) st.t = setTimeout(flush, ms);
  };
  const onBlur = () => { st.typing = false; flush(); if (st.dirty) { st.dirty = false; st.v = st.stored; setValue(st.stored); } };
  const input = { value, onChange: (e: { target: { value: string } }) => onChange(e.target.value), onBlur, onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter') flush(); } };
  return { value, onChange, onBlur, flush, input };
}
/** A time, kept exactly as typed. */
const Time = ({ value, onChange, label, ms, required }: { value: number | null; onChange: (v: number | null) => void; label: string; ms?: number; required?: boolean }) => {
  const d = useDraft(value == null ? '' : fmtMin(value), (v) => onChange(v ? parseHM(v) : null), ms, (v) => !!v || !required);
  return <input className="input" type="time" aria-label={label} {...d.input} />;
};
const DateField = ({ value, onChange }: { value: ISODate; onChange: (v: ISODate) => void }) => {
  // While a year is being typed the field passes through dates like 0202-11-14; those are not a choice.
  const d = useDraft(value, (v) => { if (v !== value) onChange(v); }, 700, (v) => /^20\d\d-\d\d-\d\d$/.test(v));
  return <label className="field"><span>Date</span><input className="input" type="date" aria-label="Date" {...d.input} /></label>;
};
async function wantReminder(): Promise<boolean> {
  const p = await notifPermission(true);
  if (p === 'unsupported') { useApp.getState().say('Reminders ring in the installed Android app.'); return true; }
  if (p !== 'granted') { useApp.getState().say('Notifications are off for Log/Plan in Android settings.'); return false; }
  return true;
}
/** Shown under a reminder that cannot ring any more. */
function PastNote({ item }: { item: Block | Todo }) {
  useNow(); // looks again every minute
  const at = reminderTime(item, useApp((s) => s.settings.startHour));
  return at && !item.done && +at <= Date.now() ? <p className="small muted" role="status">That time has passed, so this reminder will not ring.</p> : null;
}
const shortDate = (d: ISODate) => parseISO(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const dayName = (d: ISODate, today: ISODate) => (d === today ? 'today' : d === addDays(today, 1) ? 'tomorrow' : longDate(d));
/** Moves an item to another day, with Undo. If its sheet stays open, the sheet follows the item (a repeating one gets that day's id). */
async function moveTo(item: Block | Todo, to: ISODate | null, today: ISODate) {
  await writes;
  const { id, undo } = item.type === 'todo' ? await placeTodo(item.id, to) : await moveItem(item.id, to!);
  const follow = (from: string, now: string) => { const s = useApp.getState(); if (from !== now && s.sheet?.kind === item.type && s.sheet.props?.id === from) s.open(item.type, { id: now }); };
  follow(item.id, id);
  sayUndo(to === null ? 'Kept for any day.' : `Moved to ${dayName(to, today)}.`, async () => { await undo(); follow(id, item.id); });
}
/** "Repeat", or what the item already repeats on and a way to stop it. */
function Repeat({ item, name }: { item: Block | Todo; name: string }) {
  const { today } = useNow();
  const say = useApp((s) => s.say), close = useApp((s) => s.close);
  const [open, setOpen] = useState(false);
  const rule = useLive<Recurring | undefined>(() => ruleFor(item), [item.id, item.updatedAt], undefined);
  const save = async (days: number[]) => {
    await writes;
    const cur = (await db.rec.get(item.id)) as Block | Todo | undefined;
    if (!cur || cur.deleted) return;
    const made = await makeRepeat(cur, days);
    setOpen(false);
    say('Repeats from the next day. Manage it in Settings, Planning.', { label: 'Undo', run: () => void stopRepeating(made, today) });
  };
  const stop = async (r: Recurring) => {
    await writes;
    await stopRepeatingNow(r, today);
    if ((await db.rec.get(item.id))?.deleted) close(); // it was itself one of the later copies
  };
  if (rule) return (
    <div className="row wrap between" style={{ gap: 8 }}>
      <span className="small muted">Repeats {[...rule.days].sort().map((d) => DOW[d]).join(' ')}</span>
      <button type="button" className="chip plain" onClick={() => void stop(rule)}>Stop repeating</button>
    </div>
  );
  return <>
    <div className="chips"><button type="button" className={`chip plain${open ? ' on' : ''}`} aria-expanded={open} disabled={!name.trim()} onClick={() => setOpen(!open)}>Repeat</button></div>
    {open && <RepeatRow onSave={(days) => void save(days)} initial={[dow(item.date)]} />}
  </>;
}

function BlockSheet({ id, fresh }: { id: string; fresh?: boolean }) {
  const b = useRec<Block>(id);
  return b && !b.deleted ? <BlockForm b={b} fresh={fresh} /> : null;
}
function BlockForm({ b, fresh }: { b: Block; fresh?: boolean }) {
  const close = useApp((s) => s.close), say = useApp((s) => s.say), lead = useApp((s) => s.settings.remindLead), cats = useApp((s) => s.settings.cats), startHour = useApp((s) => s.settings.startHour);
  const { today, min } = useNow();
  const focus = useLive(getFocus, [], null);
  const titleRef = useRef<HTMLInputElement>(null);
  const opened = useRef(b);
  const [rest, setRest] = useState(false);
  const set = (c: Partial<Block>) => track(patch<Block>(b.id, c));
  const title = useDraft(b.title, (v) => set({ title: v }));
  const cue = useDraft(b.cue || '', (v) => set({ cue: v }));
  const log = useDraft(b.log, (v) => set({ log: v }));
  const mins = useDraft(String(b.dur), (v) => { const dur = Math.max(5, Math.min(1440, Math.round(+v))); set({ dur }); return String(dur); }, null, (v) => !!v.trim() && Number.isFinite(+v));
  useEffect(() => { if (!fresh) return; const t = setTimeout(() => { if (useApp.getState().sheet) titleRef.current?.focus(); }, 250); return () => clearTimeout(t); }, [fresh]);
  // A block left without a title and a log goes when the sheet closes: silently if it was new, with Undo if it had a name before.
  useEffect(() => () => {
    const was = opened.current;
    void writes.then(() => dropIfEmpty(was.id)).then((x) => { if (x && (was.title.trim() || was.log.trim() || x.cue?.trim())) sayUndo('Empty block removed.', async () => { await put<Block>({ ...x, title: x.title.trim() ? x.title : was.title, log: x.log.trim() ? x.log : was.log }); }); });
  }, []);
  // The time of the block that is already over: what was done instead can be logged on it.
  const at = dayMin(b.start, startHour), clock = nowOn(b.date, today, min, startHour), begun = clock - at >= 5, over = { s: at, l: Math.max(5, Math.min(b.dur, clock - at)) };
  const running = focus?.blockId === b.id, named = !!(title.value.trim() || log.value.trim());
  const saved = async () => { title.flush(); cue.flush(); log.flush(); mins.flush(); await writes; };
  const jump = async (to: ISODate | null) => { await saved(); close(); await moveTo(b, to, today); };
  const later = async () => {
    await saved();
    const { moved, undo } = await shiftBlock(b.id, 15, { rest, startHour });
    const now = (await db.rec.get(b.id)) as Block | undefined;
    if (!moved || !now) { say('No room left in this day.'); return; }
    haptic();
    sayUndo(`Starts at ${fmtMin(now.start)}${moved > 1 ? `, with ${moved - 1} more after it` : ''}.`, undo);
  };
  return <>
    <div className="row">
      <Check big on={b.done} label={b.done ? 'Completed' : 'Complete this block'} onToggle={(el) => toggleBlock(b, el)} />
      <input ref={titleRef} className="input grow" aria-label="Block title" placeholder="What will you do?" {...title.input} style={{ fontFamily: 'var(--f-head)', fontSize: '1.0625rem' }} />
    </div>
    <label className="field"><span>Cue: after what, or where?</span>
      <input className="input" placeholder="After lunch, at my desk…" {...cue.input} />
    </label>
    <div className="row">
      <label className="field grow"><span>Start</span><Time required label="Start time" value={b.start} onChange={(v) => { if (v != null && v !== b.start) set({ start: v }); }} /></label>
      <label className="field grow"><span>Minutes</span>
        <input className="input" type="number" inputMode="numeric" min={5} max={1440} {...mins.input} />
      </label>
    </div>
    <div className="chips" role="group" aria-label="Duration">{[15, 30, 45, 60, 90, 120].map((d) => <button type="button" key={d} className={`chip${b.dur === d ? ' on' : ''}`} aria-pressed={b.dur === d} onClick={() => set({ dur: d })}>{fmtDur(d)}</button>)}</div>
    <DateField value={b.date} onChange={(to) => void moveTo(b, to, today)} />
    {!b.done && named && <div className="chips" role="group" aria-label="Move this block">
      {b.date < today && <button type="button" className="chip plain" onClick={() => void jump(today)}>Today</button>}
      {b.date > today ? <button type="button" className="chip plain" onClick={() => void jump(addDays(b.date, 1))}>Next day</button> : <button type="button" className="chip plain" onClick={() => void jump(addDays(today, 1))}>Tomorrow</button>}
      <button type="button" className="chip plain" onClick={() => void later()}>+15 min</button>
      <button type="button" className={`chip${rest ? ' on' : ''}`} aria-pressed={rest} onClick={() => setRest(!rest)}>Shift the rest too</button>
    </div>}
    <div className="chips" role="group" aria-label="Category">{[...new Set([...cats, ...(b.cat ? [b.cat] : [])])].map((c) => <button type="button" key={c} className={`chip${b.cat === c ? ' on' : ''}`} aria-pressed={b.cat === c} onClick={() => set({ cat: b.cat === c ? '' : c })}>{c}</button>)}</div>
    <label className="field"><span>Log: what actually happened</span><AutoText label="Log" rows={2} value={log.value} onChange={log.onChange} onBlur={log.onBlur} placeholder="Notes, result, what got in the way…" /></label>
    {b.done && (
      <div className="field"><span>How long did it take?</span>
        <div className="chips">{[-15, 0, 15, 30, 60].map((d) => { const v = Math.max(5, b.dur + d); return <button type="button" key={d} className={`chip${b.actualDur === v ? ' on' : ''}`} aria-pressed={b.actualDur === v} onClick={() => set({ actualDur: v })}>{d === 0 ? 'As planned' : `${d > 0 ? '+' : '−'}${Math.abs(d)}m`}</button>; })}</div>
      </div>
    )}
    <div className="chips">
      <button type="button" className={`chip${b.remindLead != null ? ' on' : ''}`} aria-pressed={b.remindLead != null} onClick={async () => { if (b.remindLead != null) set({ remindLead: null }); else if (await wantReminder()) set({ remindLead: lead }); }}>
        <Icon name="bell" size={16} />{b.remindLead != null ? `Remind ${b.remindLead}m before` : 'Remind me'}
      </button>
      {!b.done && <button type="button" className={`chip plain${running ? ' on' : ''}`} onClick={async () => { await saved(); close(); if (running) await stopTimer(); else { const now = (await db.rec.get(b.id)) as Block | undefined; if (now && !now.deleted) await beginTimer({ blockId: b.id, len: now.dur }); } }}>
        <Icon name={running ? 'stop' : 'play'} size={14} />{running ? 'Stop and mark done' : 'Start timer'}
      </button>}
      {!b.done && named && b.date <= today && begun && <button type="button" className="chip plain" onClick={async () => { await saved(); close(); openLog(b.date, over); }}><Icon name="pen" size={14} />Did something else</button>}
    </div>
    <PastNote item={b} />
    <Repeat item={b} name={title.value} />
    <button type="button" className="btn danger block" onClick={async () => { await saved(); close(); await removeWithUndo(b, 'Block'); }}><Icon name="trash" size={16} />Delete block</button>
  </>;
}
function RepeatRow({ onSave, initial }: { onSave: (days: number[]) => void; initial: number[] }) {
  const [days, setDays] = useState<number[]>(initial);
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="dots" role="group" aria-label="Repeat on days">{DOW.map((d, i) => <button type="button" key={d} role="checkbox" aria-checked={days.includes(i)} aria-label={d} className={days.includes(i) ? 'on' : ''} onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i])}>{d[0]}<i /></button>)}</div>
      <button type="button" className="btn primary" disabled={!days.length} onClick={() => onSave(days)}>Save repeat</button>
    </div>
  );
}

function TodoSheet({ id }: { id: string }) {
  const t = useRec<Todo>(id);
  return t && !t.deleted ? <TodoForm t={t} /> : null;
}
function TodoForm({ t }: { t: Todo }) {
  const { today } = useNow();
  const close = useApp((s) => s.close);
  const [refused, setRefused] = useState(0); // remounts the reminder field, so a refused time does not stay in it
  const set = (c: Partial<Todo>) => track(patch<Todo>(t.id, c));
  // A to-do always keeps some text: an emptied one goes back to what it said.
  const text = useDraft(t.text, (v) => set({ text: v }), 400, (v) => !!v.trim());
  const when = useDraft(t.when || '', (v) => set({ when: v }));
  const saved = async () => { text.flush(); when.flush(); await writes; };
  const jump = async (to: ISODate | null) => { await saved(); close(); await moveTo(t, to, today); };
  return <>
    <div className="row"><Check big on={t.done} label={t.done ? 'Completed' : 'Complete this to-do'} onToggle={(el) => toggleTodo(t, el)} />
      <input className="input grow" aria-label="To-do" {...text.input} /></div>
    <label className="field"><span>When and where will you do it?</span>
      <input className="input" placeholder="Right after stand-up, at my desk" {...when.input} /></label>
    <StepFields t={t} />
    {!t.undated && <div className="row">
      <label className="field grow"><span>Time</span><Time label="Time" value={t.time ?? null} onChange={(v) => set({ time: v })} /></label>
      <label className="field grow"><span>Reminder</span><Time key={refused} label="Reminder time" value={t.remindAt ?? null} onChange={async (v) => { if (v == null || (await wantReminder())) set({ remindAt: v }); else setRefused((n) => n + 1); }} /></label>
    </div>}
    <PastNote item={t} />
    {t.undated ? <p className="small muted">It has no day yet and waits under Any day on Today. Give it a day to add a time, a reminder or a repeat.</p> : null}
    <DateField value={t.undated ? '' : t.date} onChange={(to) => void moveTo(t, to, today)} />
    <div className="chips">
      {(t.undated || t.date < today) && <button type="button" className="chip plain" onClick={() => void jump(today)}>Move to today</button>}
      {!t.undated && <button type="button" className="chip plain" onClick={() => void jump(addDays(t.date, 1))}>Move to the next day</button>}
      {!t.undated && !t.done && <button type="button" className="chip plain" onClick={() => void jump(null)}>Any day</button>}
    </div>
    {!t.undated && <Repeat item={t} name={text.value} />}
    <button type="button" className="btn danger block" onClick={async () => { await saved(); close(); await removeWithUndo(t, 'To-do'); }}><Icon name="trash" size={16} />Delete to-do</button>
  </>;
}
/** The steps of a to-do, to add, reword and remove. They are ticked on the to-do itself. */
function StepFields({ t }: { t: Todo }) {
  const add = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = e.currentTarget.elements.namedItem('step') as HTMLInputElement, v = f.value.trim(); if (!v) return; f.value = ''; haptic(); void track(addStep(t.id, v)); };
  return <div className="field" role="group" aria-label="Steps"><span>Steps</span>
    {t.steps?.map((s) => <StepField key={s.id} todo={t.id} id={s.id} text={s.t} />)}
    <form onSubmit={add} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.requestSubmit(); }}><input className="input" name="step" maxLength={120} autoComplete="off" enterKeyHint="done" placeholder="Add a step" aria-label="Add a step" /></form>
  </div>;
}
function StepField({ todo, id, text }: { todo: string; id: string; text: string }) {
  const d = useDraft(text, (v) => void track(renameStep(todo, id, v.trim())), 400, (v) => !!v.trim());
  return <div className="row" style={{ gap: 4 }}><input className="input grow" maxLength={120} aria-label={`Step: ${text}`} {...d.input} /><button type="button" className="icon-btn bare" aria-label={`Remove step: ${text}`} onClick={() => { haptic(); void track(removeStep(todo, id)); }}><Icon name="close" size={18} /></button></div>;
}

type Mode = 'log' | 'todo' | 'block' | 'meal' | 'habit';
/** What was typed in quick capture but not added yet. It outlives the sheet, so closing it by accident loses nothing. */
let draft: { mode: Mode; text: string; time: number | null; bell: boolean; to?: When } | null = null;
/** Quick capture: what happened, a to-do, a block, a meal or a habit tick in two taps. It adds to the day that is on screen.
 *  To-dos and blocks can be added one after another; "Done" closes. */
/** Where a new to-do goes: the day on screen, another date, or none. */
type When = { on: 'day' | 'next' | 'date' | 'any'; date?: ISODate };
function CaptureSheet({ mode: initial, date: forDate, any, type }: { mode?: Mode; date?: ISODate; /** A to-do for any day. */ any?: boolean; /** Opened from the home screen: the keyboard comes up by itself. */ type?: boolean }) {
  const shown = useApp((s) => s.date), calDay = useApp((s) => s.calDay), tab = useApp((s) => s.tab), close = useApp((s) => s.close), say = useApp((s) => s.say), announce = useApp((s) => s.announce);
  const startHour = useApp((s) => s.settings.startHour);
  const { today, min } = useNow();
  const date = forDate || (tab === 'calendar' ? calDay || today : tab === 'habits' ? today : shown), over = date <= today; // only a day that has begun can be logged
  const [mode, setMode] = useState<Mode>(initial || draft?.mode || (over ? 'log' : 'todo'));
  const [text, setText] = useState(draft?.text ?? '');
  const [time, setTime] = useState<number | null>(draft?.time ?? null), [bell, setBell] = useState(draft?.bell ?? false);
  const [to, setTo] = useState<When>(any ? { on: 'any' } : initial === 'todo' ? { on: 'day' } : draft?.to ?? { on: 'day' }), next = addDays(date, 1);
  const day = mode !== 'todo' || to.on === 'day' ? date : to.on === 'next' ? next : to.on === 'date' ? to.date ?? date : null; // null: any day
  useEffect(() => { if (mode !== 'log') draft = text.trim() ? { mode: mode === 'habit' ? 'todo' : mode, text, time, bell, to } : null; }, [mode, text, time, bell, to]);
  const blocks = useLive(async () => (await plannedBlocks(date)).filter((b) => b.title.trim() || b.log.trim()), [date], []);
  const [picked, setPicked] = useState<number | null>(null); // a start the user chose, or the one after the block just added
  const start = picked ?? nextSlot(blocks, date === today ? min : null, startHour);
  const [dur, setDur] = useState(60);
  const [added, setAdded] = useState('');
  const habits = useLive(async () => (await byType<Habit>('habit')).filter((h) => !h.archived).sort((a, b) => a.order - b.order), [], []);
  const logs = useLive(() => byTypeDate<HabitLog>('habitLog', date), [date], []);
  const favs = useLive(() => byType<MealCat>('mealCat'), [], []);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => { if (!useApp.getState().sheet) return; ref.current?.focus(); if (type) void showKeyboard(); }, 250); return () => clearTimeout(t); }, [mode, type]);
  const where = date === today ? 'today' : date;
  const remindAt = mode === 'todo' && bell && day ? time : null;
  const past = remindAt != null && +reminderTime({ type: 'todo', date: day, remindAt } as Todo, startHour)! <= Date.now();
  const add = async (v: string): Promise<string> => {
    if (mode === 'block') { await addBlock(date, start, dur, { title: v }); return `Added at ${fmtMin(start)}, ${where}: ${v}`; }
    if (mode === 'meal') { const t = date === today ? snap15(nowMin()) : 720; await addMeal(date, t, v, tagFor(t)); return `Meal added to ${where}. Add a photo in Meals.`; }
    await addTodo(day ?? ANY_DAY, v, day ? { time, remindAt: past ? null : remindAt } : { undated: true });
    return day ? `Added to ${dayName(day, today)}: ${v}` : `Kept for any day: ${v}`;
  };
  const submit = async (favourite?: string) => {
    const v = favourite ?? text.trim();
    if (!v) return;
    // The field is cleared before the save, so a second tap cannot add twice and the next item can be typed at once.
    if (!favourite) { ref.current?.focus(); setText(''); }
    try {
      const line = await add(v);
      haptic('success');
      if (mode === 'meal') { say(line); close(); return; }
      if (mode === 'block') setPicked(slotAfter(start, dur, startHour));
      else { setTime(null); setBell(false); }
      setAdded(line); announce(line);
    } catch (e) {
      console.error(e);
      if (!favourite) setText((now) => now || v);
      say('That could not be saved. Try again.');
    }
  };
  return <>
    <Seg label="Capture type" value={mode} onChange={(m) => { setMode(m); setAdded(''); }} options={[...(over ? [{ v: 'log' as const, l: 'Log' }] : []), { v: 'todo', l: 'To-do' }, { v: 'block', l: 'Block' }, { v: 'meal', l: 'Meal' }, { v: 'habit', l: 'Habit' }]} />
    {date !== today && mode !== 'log' && mode !== 'todo' && <p className="small muted">Adding to {longDate(date)}.</p>}
    {mode === 'log' ? <LogForm date={date} timer /> : mode === 'habit' ? (
      habits.length ? <div className="col" style={{ gap: 8 }}>{habits.map((h) => { const cur = logs.find((l) => l.habitId === h.id)?.value; return (
        <div key={h.id} className="row card" style={{ padding: '4px 14px 4px 4px' }}><Check big on={isDone(h, cur)} label={`${isDone(h, cur) ? 'Completed' : 'Complete'}: ${h.name}`} onToggle={(el) => tickHabit(h, date, cur, el)} /><span className="grow">{h.name}</span>{h.target.kind === 'count' && <span className="mono muted small">{cur || 0}/{h.target.count || 1}</span>}</div>); })}</div>
        : <p className="empty">No habits yet. Add one in the Habits tab.</p>
    ) : (
      <form className="col" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <input ref={ref} className="input" aria-label={mode === 'todo' ? 'New to-do' : mode === 'block' ? 'New block title' : 'What did you eat?'} placeholder={mode === 'todo' ? 'What needs doing?' : mode === 'block' ? 'What will you do?' : 'What did you eat?'} value={text} onChange={(e) => setText(e.target.value)} enterKeyHint="done" />
        {mode === 'todo' && <div className="chips" role="group" aria-label="When">
          {([['day', date === today ? 'Today' : longDate(date)], ['next', date === today ? 'Tomorrow' : 'The next day']] as const).map(([k, n]) => <button type="button" key={k} className={`chip${to.on === k ? ' on' : ''}`} aria-pressed={to.on === k} onClick={() => setTo({ on: k })}>{n}</button>)}
          <label className={`chip td-d${to.on === 'date' ? ' on' : ''}`}>{to.on === 'date' && to.date ? shortDate(to.date) : 'Pick a date'}<input type="date" aria-label="Pick a date" value={to.date ?? ''} onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* the field opens it by itself */ } }} onChange={(e) => { const v = e.target.value; if (/^20\d\d-/.test(v)) setTo({ on: 'date', date: v }); }} /></label>
          <button type="button" className={`chip${to.on === 'any' ? ' on' : ''}`} aria-pressed={to.on === 'any'} onClick={() => setTo({ on: 'any' })}>Any day</button>
        </div>}
        {mode === 'todo' && day && <div className="row wrap" style={{ alignItems: 'flex-end' }}>
          <label className="field" style={{ width: 'min(8.75rem, 100%)', flex: 'none' }}><span>Time</span><Time ms={0} label="Time" value={time} onChange={(v) => { setTime(v); if (v == null) setBell(false); }} /></label>
          {time != null && <button type="button" className={`chip${bell ? ' on' : ''}`} aria-pressed={bell} onClick={async () => { if (bell) setBell(false); else if (await wantReminder()) setBell(true); }}><Icon name="bell" size={16} />Remind me</button>}
        </div>}
        {past && <p className="small muted" role="status">That time has passed, so it will be added without a reminder.</p>}
        {mode === 'block' && <div className="row wrap" style={{ alignItems: 'flex-start' }}>
          <label className="field" style={{ width: 'min(8.75rem, 100%)', flex: 'none' }}><span>Start</span><Time required ms={0} label="Start time" value={start} onChange={(v) => { if (v != null) setPicked(v); }} /></label>
          <div className="field" style={{ flex: '1 1 9rem', minWidth: 0 }}><span>Length</span><div className="chips" role="group" aria-label="Length">{[30, 60, 90].map((d) => <button type="button" key={d} className={`chip${dur === d ? ' on' : ''}`} aria-pressed={dur === d} onClick={() => setDur(d)}>{fmtDur(d)}</button>)}</div></div>
        </div>}
        {mode === 'meal' && favs.length > 0 && <div className="chips" role="group" aria-label="Favourites">{favs.map((c) => <button type="button" key={c.id} className="chip plain" onClick={() => void submit(c.name)}><Icon name="plus" size={14} />{c.name}</button>)}</div>}
        {added && <p className="small accent" style={{ overflowWrap: 'anywhere' }}>{added}</p>}
        <div className="row">
          {mode !== 'meal' && <button type="button" className="btn" onClick={close}>Done</button>}
          <button type="submit" className="btn primary grow" disabled={!text.trim()}>Add</button>
        </div>
      </form>
    )}
  </>;
}

function HabitSheet({ id }: { id?: string }) {
  const existing = useRec<Habit>(id);
  const { today } = useNow();
  const close = useApp((s) => s.close), say = useApp((s) => s.say);
  const [h, setH] = useState<Partial<Habit>>({ name: '', cue: '', target: { kind: 'daily' }, restDays: [], remindTime: null });
  useEffect(() => { if (existing) setH(existing); }, [existing?.id]); // once: a later change to the record must not undo what is being typed
  const t = h.target!;
  const save = async () => {
    if (!h.name?.trim()) return;
    if (h.remindTime != null && !(await wantReminder())) h.remindTime = null;
    if (existing) await patch<Habit>(existing.id, { ...h, name: h.name.trim() });
    else await addHabit({ ...h, name: h.name.trim() } as Habit, today, (await byType<Habit>('habit')).length);
    haptic('success'); close();
  };
  return <>
    <label className="field"><span>Habit</span><input className="input" placeholder="Gym" value={h.name || ''} onChange={(e) => setH({ ...h, name: e.target.value })} /></label>
    <label className="field"><span>Cue: after what, when, or where?</span><input className="input" placeholder="After work, once I've changed clothes" value={h.cue || ''} onChange={(e) => setH({ ...h, cue: e.target.value })} /></label>
    <Seg label="Target" value={t.kind} onChange={(kind) => setH({ ...h, target: { kind, perWeek: 3, count: 8 } })} options={[{ v: 'daily', l: 'Daily' }, { v: 'weekly', l: 'Per week' }, { v: 'count', l: 'Count' }]} />
    {t.kind === 'weekly' && <div className="field"><span>Times a week</span><div className="chips" role="group" aria-label="Times a week">{[1, 2, 3, 4, 5, 6].map((n) => <button type="button" key={n} className={`chip${t.perWeek === n ? ' on' : ''}`} aria-pressed={t.perWeek === n} onClick={() => setH({ ...h, target: { ...t, perWeek: n } })}>{n}×</button>)}</div></div>}
    {t.kind === 'count' && <div className="row"><label className="field grow"><span>Daily count</span><input className="input" type="number" inputMode="numeric" min={1} value={t.count || 1} onChange={(e) => setH({ ...h, target: { ...t, count: Math.max(1, +e.target.value || 1) } })} /></label>
      <label className="field grow"><span>Unit</span><input className="input" placeholder="glasses" value={t.unit || ''} onChange={(e) => setH({ ...h, target: { ...t, unit: e.target.value } })} /></label></div>}
    {t.kind !== 'weekly' && <div className="field"><span>Rest days</span><div className="dots" role="group" aria-label="Rest days">{DOW.map((d, i) => { const on = h.restDays!.includes(i); return <button type="button" key={d} role="checkbox" aria-checked={on} aria-label={`${d} is a rest day`} className={on ? 'on' : ''} onClick={() => setH({ ...h, restDays: on ? h.restDays!.filter((x) => x !== i) : [...h.restDays!, i] })}>{d[0]}<i /></button>; })}</div></div>}
    <label className="field"><span>Reminder at the cue</span><Time ms={0} label="Reminder time" value={h.remindTime ?? null} onChange={(v) => setH({ ...h, remindTime: v })} /></label>
    <button type="button" className="btn primary block" disabled={!h.name?.trim()} onClick={() => void save()}>{existing ? 'Save habit' : 'Add habit'}</button>
    {existing && <button type="button" className="btn danger block" onClick={async () => { await patch<Habit>(existing.id, { archived: true }); close(); say('Habit archived. History is kept.', { label: 'Undo', run: () => void patch<Habit>(existing.id, { archived: false }) }); }}>Archive habit</button>}
  </>;
}

/** `on` is the day it was asked for from, in Calendar. */
function CountdownSheet({ id, on = '' }: { id?: string; on?: string }) {
  const ex = useRec<Countdown>(id);
  const close = useApp((s) => s.back); // to the list it was opened from, if there is one
  const [label, setLabel] = useState(''), [target, setTarget] = useState(on);
  useEffect(() => { if (ex) { setLabel(ex.label); setTarget(ex.target); } }, [ex?.id]);
  return <>
    <label className="field"><span>Label</span><input className="input" placeholder="IELTS exam" value={label} onChange={(e) => setLabel(e.target.value)} /></label>
    <label className="field"><span>Date</span><input className="input" type="date" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
    <button type="button" className="btn primary block" disabled={!label.trim() || !target} onClick={async () => { await put<Countdown>({ id: ex?.id || uid('c'), type: 'countdown', label: label.trim(), target }); close(); }}>Save</button>
    {ex && <button type="button" className="btn danger block" onClick={() => { close(); void removeWithUndo(ex, 'Countdown'); }}>Delete countdown</button>}
  </>;
}
const TITLES: Record<string, string> = { block: 'Block', todo: 'To-do', capture: 'Quick capture', log: 'Log', stop: 'Stop the timer', habit: 'Habit', habitInfo: 'Habit history', countdown: 'Countdown', settings: 'Settings', arrange: 'Arrange sections', calendars: 'Calendars', event: 'From your calendar', widgets: 'Home screen widgets', sounds: 'Reminder sound', cut: 'A part of a song' };
const titleOf = (s: SheetState) => (s.kind === 'sounds' && s.props?.of ? KINDS.find((k) => k.id === s.props.of)!.name : s.kind === 'planning' ? PLANNING[s.props.part as PlanPart] : TITLES[s.kind] || '');
export function Sheets() {
  const sheet = useApp((s) => s.sheet), close = useApp((s) => s.close), goBack = useApp((s) => s.back);
  const last = useRef(sheet);
  if (sheet) last.current = sheet;
  const s = sheet || last.current;
  const p = s?.props || {};
  return (
    <Sheet open={!!sheet} onClose={close} title={s ? titleOf(s) : ''} back={s?.back && { to: titleOf(s.back), go: goBack }}>
      {s?.kind === 'block' && <BlockSheet key={p.id} id={p.id} fresh={p.fresh} />}
      {s?.kind === 'todo' && <TodoSheet key={p.id} id={p.id} />}
      {s?.kind === 'capture' && <CaptureSheet key={`${s.n}${p.type ? p.mode : ''}`} mode={p.mode} date={p.date} any={p.any} type={p.type} />}
      {s?.kind === 'log' && <LogSheet key={`${s.n}`} date={p.date} range={p.range} />}
      {s?.kind === 'stop' && <StopSheet key={s.n} />}
      {s?.kind === 'habit' && <HabitSheet key={p.id || 'new'} id={p.id} />}
      {s?.kind === 'habitInfo' && <HabitInfo key={p.id} id={p.id} />}
      {s?.kind === 'countdown' && <CountdownSheet key={p.id || `new${p.target ?? ''}`} id={p.id} on={p.target} />}
      {s?.kind === 'settings' && <SettingsSheet />}
      {s?.kind === 'planning' && <PlanningSheet part={p.part} />}
      {s?.kind === 'arrange' && <ArrangeSheet />}
      {s?.kind === 'calendars' && <CalendarsSheet />}
      {s?.kind === 'event' && <EventSheet key={p.uid} uid={p.uid} date={p.date} />}
      {s?.kind === 'widgets' && <WidgetsSheet />}
      {s?.kind === 'sounds' && <SoundsSheet key={p.of || 'all'} of={p.of} />}
      {s?.kind === 'cut' && <CutSheet of={p.of} />}
    </Sheet>
  );
}
