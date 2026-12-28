/** What the phone's calendar looks like in the app: events among the blocks, in one colour of their own and with a calendar where a block has its circle. */
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { addDays, dayMin, fmtDur, fmtMin, type ISODate } from '../lib/dates';
import { said } from '../lib/birthdays';
import type { Block } from '../lib/model';
import { birthdayOf, clearSpot, clashOf, eventSoon, shownEvents, type CalEvent } from '../lib/phonecal';
import { askCalendar, needDay, openAppSettings, openInCalendar, setCal, stopCalendar, useCal } from '../calctl';
import { useNow } from '../hooks';
import { useApp } from '../store';
import { addBlock, patch, remove } from '../data';
import { haptic, isNative } from '../lib/native';
import { useSync } from '../syncctl';
import { Candle, Icon, Switch } from './common';
import { sayUndo } from './act';

const NONE: CalEvent[] = [];
const end = (e: { start: number; dur: number }) => (e.start + e.dur) % 1440;
/** The events of a day that are left after the person's choices. `blocks` are the day's blocks: an event made into one shows once. */
export function useEvents(date: ISODate, blocks: Block[]): CalEvent[] {
  const list = useCal((s) => s.days[date]), prefs = useCal((s) => s.prefs), ready = useCal((s) => s.allowed && s.prefs.on);
  useEffect(() => { if (ready) needDay(date); }, [date, ready]);
  return useMemo(() => { const l = shownEvents(list, prefs, blocks); return l.length ? l : NONE; }, [list, prefs, blocks]);
}
/** The birthdays of a month, by day: whose they are, in one line. The months on either side are read ahead, so their candles are there when they slide in. */
export function useBirthdays(grid: ISODate[]): Map<ISODate, string> {
  const days = useCal((s) => s.days), prefs = useCal((s) => s.prefs), ready = useCal((s) => s.allowed && s.prefs.on), a = grid[0], z = grid[grid.length - 1];
  useEffect(() => { if (ready && a) needDay(addDays(a, -35), addDays(z, 35)); }, [a, z, ready]);
  return useMemo(() => { const out = new Map<ISODate, string>(); for (const g of grid) { const b = shownEvents(days[g], prefs).filter((e) => e.bday); if (b.length) out.set(g, b.map((e) => said(e.title)).join(', ')); } return out; }, [grid, days, prefs]);
}
/** Whether birthdays can show at all here, for the line that explains the marks. */
export const useHasBirthdays = () => useCal((s) => s.prefs.on && s.prefs.bdays && (s.allowed || !!s.sentAt));
/** The sign in front of an event: a candle for a birthday, else a calendar. */
const Sign = ({ e, size }: { e: CalEvent; size: number }) => (e.bday ? <Candle size={size + 2} /> : <Icon name="calendar" size={size} />);
export const openEvent = (e: CalEvent) => useApp.getState().open('event', { uid: e.uid, date: e.date });

export const EventRow = memo(function EventRow({ e, past, live }: { e: CalEvent; past: boolean; live: boolean }) {
  return (
    <div className={`ev${past ? ' past' : ''}`} data-k={`ev:${e.uid}`}>
      <button type="button" className="ev-row" onClick={() => openEvent(e)}>
        <span className="ev-ic" aria-hidden="true"><Sign e={e} size={22} /></span>
        <span className="do-time">{fmtMin(e.start)}</span>
        <span className="do-title"><span><span className="sr">Calendar event </span><span style={{ fontWeight: 500 }}>{e.title}</span></span>
          <span className="muted small do-meta"><span>{fmtDur(e.dur)}{e.calName && <> · <span className="ev-c">{e.calName}</span></>}</span>
            {live ? <span className="tag ev-tag">Now</span> : e.was != null && !past ? <span className="tag ev-tag">Was {fmtMin(e.was)}</span> : null}</span></span>
      </button>
    </div>
  );
});
export const AllDay = ({ events }: { events: CalEvent[] }) => (
  <ul className="chips ev-days" aria-label="All day">{events.map((e) => <li key={e.uid}><button type="button" className="ev-day" onClick={() => openEvent(e)}><Sign e={e} size={15} /><span><span className="sr">{e.bday ? 'Birthday' : 'All day'}: </span>{e.title}</span></button></li>)}</ul>
);
/** Under a block that runs into an event: which one, and one tap to the next free time. */
export const Clash = memo(function Clash({ b, blocks, events, now, startHour }: { b: Block; blocks: Block[]; events: CalEvent[]; now: number | null; startHour: number }) {
  const e = clashOf(b, events, startHour);
  if (!e || b.done) return null;
  const to = clearSpot(b, e, blocks, events, now, startHour);
  const move = () => { haptic(); void patch<Block>(b.id, { start: to! }); sayUndo(`${b.title || b.log} moved to ${fmtMin(to!)}.`, async () => patch<Block>(b.id, { start: b.start })); };
  return <div className="ev-clash" data-k={`${b.id}:clash`}><span>Overlaps {e.title}</span>{to != null && <button type="button" onClick={move}>Move to {fmtMin(to)}<span className="sr">: {b.title || b.log}</span></button>}</div>;
});
/** Takes the place of the Now card while an event is on, or when one comes before the next block. */
export function EventNow({ e, min, startHour }: { e: CalEvent; min: number; startHour: number }) {
  const now = dayMin(min, startHour), at = dayMin(e.start, startHour), run = at <= now, left = run ? at + e.dur - now : at - now, state = run ? 'Now' : 'Next';
  return (
    <section className="now evnow" aria-label={`${state}, from your calendar: ${e.title}`}>
      <div className="now-top">
        <div className="col grow" style={{ gap: 4 }}>
          <span className="label ev-c">{state}{e.calName && ` · ${e.calName}`}</span>
          <h2 style={{ padding: '2px 0 4px' }}>{e.title}</h2>
          <span className="mono muted small" style={{ overflowWrap: 'anywhere' }}>{fmtMin(e.start)} · {fmtDur(e.dur)}{e.place && ` · ${e.place}`}</span>
        </div>
        <span className="now-ring" role="img" aria-label={run ? `${fmtDur(left)} left` : `Starts in ${fmtDur(left)}`}>
          <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" fill="none" stroke="var(--line)" strokeWidth="7" />
            {run && e.dur > 0 && <circle cx="50" cy="50" r="42" fill="none" stroke="var(--blue)" strokeWidth="7" strokeLinecap="round" pathLength={100} transform="rotate(-90 50 50)" style={{ strokeDasharray: `${(((e.dur - left) / e.dur) * 100).toFixed(1)} 100`, transition: 'stroke-dasharray var(--draw)' }} />}</svg>
          <span aria-hidden="true">{!run && <small>in</small>}{fmtDur(left)}</span>
        </span>
      </div>
      <button type="button" className="btn block" onClick={() => openEvent(e)}><Icon name="calendar" size={18} />Details</button>
    </section>
  );
}
/** One line on the Now card: the next event, when it is near. */
export function Soon({ events, min, startHour }: { events: CalEvent[]; min: number; startHour: number }) {
  const e = eventSoon(events, min, startHour);
  return e ? <button type="button" className="ev-then" onClick={() => openEvent(e)}><Icon name="calendar" size={16} /><span>{e.title} at {fmtMin(e.start)}</span></button> : null;
}
/** An event in the hour view. */
export const HourEvent = ({ e, style }: { e: CalEvent; style: React.CSSProperties }) => (
  <button type="button" className="tl-block tl-ev" style={{ ...style, minHeight: 48 }} onClick={() => openEvent(e)}>
    <span className="ev-ic" aria-hidden="true"><Icon name="calendar" size={16} /></span>
    <span className="col grow" style={{ gap: 0 }}><span className="clip" style={{ fontWeight: 500 }}><span className="sr">Calendar event </span>{e.title}</span>{e.dur >= 45 && <span className="muted small clip">{fmtMin(e.start)} · {fmtDur(e.dur)}</span>}</span>
  </button>
);
export const EventLine = ({ e }: { e: CalEvent }) => <div className="row between ev-line" style={{ gap: 10 }}><span className="row" style={{ gap: 8, minWidth: 0 }}><Sign e={e} size={16} /><span className="clip"><span className="sr">{e.bday ? 'Birthday: ' : 'Calendar event '}</span>{e.title}</span></span><span className="mono muted small">{e.allDay ? 'all day' : fmtMin(e.start)}</span></div>;

/** The offer in Calendar, until it is used or closed. Only where there are calendars to show: in the Android app. */
export function Invite() {
  const { on, invite } = useCal((s) => s.prefs);
  if (!isNative || on || !invite) return null;
  return (
    <div className="card row ev-invite">
      <button type="button" className="row grow" onClick={() => useApp.getState().open('calendars')}><Icon name="calendar" size={22} /><span>Show your phone's calendars here</span></button>
      <button type="button" className="icon-btn bare" aria-label="Not now" onClick={() => { void setCal({ invite: false }); useApp.getState().say('It stays in Settings, under Calendars.'); }}><Icon name="close" size={18} /></button>
    </div>
  );
}

/** One event: what it is, and what can be done with it here. The calendar itself never changes. */
export function EventSheet({ uid, date }: { uid: string; date: ISODate }) {
  const e = useCal((s) => s.days[date]?.find((x) => x.uid === uid)), prefs = useCal((s) => s.prefs), { hidden } = prefs;
  const { today } = useNow(), close = useApp((s) => s.close);
  if (!e) return <p className="empty">This event is no longer in your calendar.</p>;
  const hide = (key: string, text: string) => { haptic(); close(); void setCal({ hidden: [...hidden, key] }); sayUndo(text, async () => setCal({ hidden: useCal.getState().prefs.hidden.filter((x) => x !== key) })); };
  const bday = birthdayOf(e, prefs);
  const mark = (is: boolean) => { haptic(); close(); void setCal({ marks: { ...prefs.marks, [e.series]: is } }); sayUndo(is ? `${e.title} has a candle now.` : `${e.title} is not a birthday.`, async () => setCal({ marks: prefs.marks })); };
  const make = async () => {
    haptic('success'); close();
    const b = await addBlock(date, e.start, Math.max(5, e.dur), { title: e.title, ev: e.uid, ...(e.place ? { cue: e.place } : {}) });
    sayUndo(`${e.title} is a block now.`, async () => { await remove(b.id); });
  };
  return <>
    <div className="ev-sheet"><h2>{e.title}</h2>
      <p>{e.allDay ? (bday ? 'Birthday' : 'All day') : `${fmtMin(e.start)} to ${fmtMin(end(e))}`}{e.was != null && <span className="muted"> (was {fmtMin(e.was)})</span>}</p>
      {e.place && <p className="muted" style={{ overflowWrap: 'anywhere' }}>{e.place}</p>}
      <p className="muted small">{[e.repeats && 'Repeats', e.calName].filter(Boolean).join(' · ')}</p></div>
    {!e.allDay && <button type="button" className="btn block" onClick={() => void make()}><Icon name="check" size={18} />{date < today ? 'Make it a block' : 'Make it a block I can tick'}</button>}
    {prefs.bdays && (e.allDay || e.bday) && <button type="button" className="btn block" onClick={() => mark(!bday)}>{bday ? 'Not a birthday' : 'Mark as a birthday'}</button>}
    <button type="button" className="btn block" onClick={() => hide(e.uid, `${e.title} is hidden.`)}>Hide {e.repeats ? 'this one' : 'it'} from Log/Plan</button>
    {e.repeats && <button type="button" className="btn block" onClick={() => hide(e.series, `Every ${e.title} is hidden.`)}>Hide every one</button>}
    {e.open && <button type="button" className="btn quiet block" onClick={() => { close(); openInCalendar(e); }}>Open in your calendar app</button>}
    <p className="small muted">Hiding changes nothing in your calendar{isNative ? '' : ', and only this browser'}.</p>
  </>;
}

const Why = ({ icon, title, children }: { icon: string; title: string; children: ReactNode }) => <div className="row"><span className="ev-ic big" aria-hidden="true"><Icon name={icon} size={22} /></span><span className="col grow" style={{ gap: 0 }}><b style={{ fontWeight: 600 }}>{title}</b><span className="small muted">{children}</span></span></div>;
/** Calendars: first what it does and what Android will ask, then a switch for each calendar. */
export function CalendarsSheet() {
  const { prefs, allowed, blocked, cals, sentAt } = useCal(), close = useApp((s) => s.close), say = useApp((s) => s.say), connected = useSync((s) => s.connected);
  const [busy, setBusy] = useState(false), [no, setNo] = useState(false);
  if (!isNative) return <>
    <p className="muted">{sentAt ? `These events come from your phone. It last sent them ${new Date(sentAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.` : 'Your phone\'s calendars can show here too. In the Android app, open Settings, Calendars and turn on "Show on the website too". Both need Google Drive sync.'}</p>
    <Switch label="Show events on this website" checked={prefs.on} onChange={(on) => void setCal({ on })} />
    <Hidden />
  </>;
  if (!prefs.on || !allowed) return <>
    <div className="ev-why">
      <Why icon="eye" title="It only reads">Log/Plan never changes, adds or deletes an event.</Why>
      <Why icon="phone" title="It stays on this phone">Nothing is uploaded unless you switch on the website afterwards.</Why>
      <Why icon="layers" title="Any calendar on the phone">Google, Outlook, Samsung and others that your phone already shows.</Why>
    </div>
    {blocked ? <><p className="small warm" role="status">Android keeps your calendars closed for Log/Plan. You can allow them in the app's settings, under Permissions.</p><button type="button" className="btn block" onClick={openAppSettings}>Open Android's settings</button></>
      : no ? <p className="small warm" role="status">Android did not allow it. You can be asked once more.</p> : prefs.on && <p className="small warm" role="status">Android no longer lets Log/Plan read your calendars.</p>}
    <button type="button" className="btn primary block" disabled={busy} onClick={async () => { setBusy(true); setNo(!(await askCalendar())); setBusy(false); }}>Choose calendars</button>
  </>;
  const flip = (id: string, on: boolean) => void setCal({ off: on ? prefs.off.filter((x) => x !== id) : [...prefs.off, id] });
  return <>
    {cals.length === 0 ? <p className="empty">This phone has no calendars yet.</p>
      : <div className="card tight sep" style={{ padding: '4px 12px 4px 14px' }}>{cals.map((c) => (
        <Switch key={c.id} checked={!prefs.off.includes(c.id)} onChange={(on) => flip(c.id, on)} label={<span className="row" style={{ gap: 12, minHeight: 56 }}><i className="cal-dot" style={{ background: c.color }} aria-hidden="true" /><span className="col" style={{ gap: 0, minWidth: 0 }}><span style={{ overflowWrap: 'anywhere' }}>{c.name}</span><span className="small muted" style={{ overflowWrap: 'anywhere' }}>{c.account}</span></span></span>} />))}</div>}
    <Switch label={<span className="col" style={{ gap: 0 }}><span>All-day events</span><span className="small muted">Shown as a line above your blocks.</span></span>} checked={prefs.allDay} onChange={(v) => void setCal({ allDay: v })} />
    <Switch label={<span className="col" style={{ gap: 0 }}><span>Birthdays</span><span className="small muted">Marked with a candle, also when all-day events are off.</span></span>} checked={prefs.bdays} onChange={(v) => void setCal({ bdays: v })} />
    <Switch label={<span className="col" style={{ gap: 0 }}><span>Show on the website too</span><span className="small muted">{connected || prefs.web ? 'Sent with your Drive sync, locked with your passphrase.' : 'Needs Google Drive sync, which is off on this phone.'}</span></span>} checked={prefs.web} disabled={!connected && !prefs.web} onChange={(v) => void setCal({ web: v })} />
    <Hidden />
    <button type="button" className="btn primary block" onClick={close}>Done</button>
    <button type="button" className="btn quiet block" onClick={() => { close(); void stopCalendar().then((undo) => say('Calendars are off.', { label: 'Undo', run: () => void undo() })); }}>Stop showing calendars</button>
  </>;
}
/** A way back for everything that was hidden. */
function Hidden() {
  const { hidden } = useCal((s) => s.prefs);
  if (!hidden.length) return null;
  return <div className="row between"><span className="small muted">{hidden.length} hidden event{hidden.length === 1 ? '' : 's'}</span><button type="button" className="chip plain" onClick={() => { void setCal({ hidden: [] }); sayUndo('Hidden events are back.', async () => setCal({ hidden })); }}>Show them again</button></div>;
}
/** What the row in Settings says. */
export function useCalNote(): string {
  const { prefs, allowed, cals, sentAt } = useCal();
  if (!isNative) return !prefs.on ? 'Hidden on this website' : sentAt ? 'Sent by your phone' : 'Off. Your phone can send them here.';
  if (!prefs.on) return 'Off';
  if (!allowed) return 'Android has closed them';
  const n = cals.filter((c) => !prefs.off.includes(c.id)).length;
  return `${n} shown, only read`;
}
