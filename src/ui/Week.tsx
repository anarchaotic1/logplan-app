/** The look back on a week: how many hours went where, day by day, what was not on the plan, and two lines for the next one. */
import { useMemo, useState, type CSSProperties } from 'react';
import { addDays, DOW, fmtDur, isoWeek, mondayOf, MONTHS, parseISO, type ISODate } from '../lib/dates';
import type { WeekReview } from '../lib/model';
import { catColor } from '../lib/day';
import { ENOUGH_DAYS, readyWeek, weekSum, type WeekSum } from '../lib/week';
import { useDirection, useLive, useLiveAt, useNow } from '../hooks';
import { loadLook } from '../queries';
import { saveReview } from '../data';
import { kvGet, kvSet } from '../lib/db';
import { haptic } from '../lib/native';
import { useApp } from '../store';
import { AutoText, Icon } from './common';
import { useDraft } from './Sheets';

const LONG_DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const span = (mon: ISODate) => { const a = parseISO(mon), b = parseISO(addDays(mon, 6)), long = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long' });
  return a.getMonth() === b.getMonth() ? `${a.getDate()} to ${b.getDate()} ${long(b)}` : `${a.getDate()} ${MONTHS[a.getMonth()]} to ${b.getDate()} ${MONTHS[b.getMonth()]}`; };
const color = (c: string, cats: string[]) => catColor(c, cats) ?? 'var(--line-2)';
const W = 320, H = 150, TOP = 14, BAR = 26, STEP = W / 7;

/** One bar per day, its categories on top of each other. A tap on a day shows that day alone. */
function Bars({ w, cats, sel, today, onPick }: { w: WeekSum; cats: string[]; sel: number | null; today: number; onPick: (i: number) => void }) {
  const top = Math.max(120, ...w.day);
  return (
    <div className="wkc">
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">{w.day.map((d, i) => { let y = H; const x = STEP * i + (STEP - BAR) / 2; return (
        <g key={i} className={sel !== null && sel !== i ? 'off' : undefined} style={{ ['--i' as string]: i }}>
          {d ? w.cats.filter((c) => c.days[i]).map((c) => { const h = (c.days[i] / top) * (H - TOP); y -= h; return <rect key={c.cat} x={x} y={y} width={BAR} height={Math.max(1.5, h - 2)} rx="3" fill={color(c.cat, cats)} />; }) : <rect x={x} y={H - 3} width={BAR} height="2" rx="1" fill="var(--line-2)" />}
        </g>); })}</svg>
      <div className="wkd">{DOW.map((n, i) => <button type="button" key={n} aria-pressed={sel === i} className={sel === i || (sel === null && i === today) ? 'on' : undefined} aria-label={`${LONG_DAY[i]}, ${w.day[i] ? fmtDur(w.day[i]) : 'nothing'}`} onClick={() => { haptic(); onPick(i); }}>{n}</button>)}</div>
    </div>
  );
}

export function WeekPage({ monday, onBack }: { monday: ISODate; onBack: () => void }) {
  const { today } = useNow(), cats = useApp((s) => s.settings.cats), thisWeek = mondayOf(today);
  const [asked, setAsked] = useState(monday), got = useLiveAt('week-look', asked, loadLook(asked)), at = got.at, dir = useDirection(at);
  const [sel, setSel] = useState<number | null>(null), [all, setAll] = useState(false);
  const go = (n: number) => { const to = addDays(asked, 7 * n); if (to > thisWeek) return; haptic(); setSel(null); setAll(false); setAsked(to); };
  const w = useMemo(() => got.value && weekSum(got.value.blocks, at, cats), [got.value, at, cats]), was = useMemo(() => got.value && weekSum(got.value.blocks, addDays(at, -7), cats), [got.value, at, cats]);
  const few = !!w && w.days < ENOUGH_DAYS, compare = !few && sel === null && !!was && was.days >= ENOUGH_DAYS;
  const rows = (w?.cats ?? []).map((c) => ({ cat: c.cat, min: sel === null ? c.total : c.days[sel], was: was?.cats.find((x) => x.cat === c.cat)?.total ?? 0 })).filter((r) => r.min > 0).sort((a, b) => b.min - a.min), most = rows[0]?.min ?? 1;
  const logs = (w?.logs ?? []).filter((l) => sel === null || l.day === sel);
  return (
    <div className="page wkp">
      <header className="row between">
        <button type="button" className="icon-btn" aria-label="Back" onClick={onBack}><Icon name="left" /></button>
        <span className="label">Week {isoWeek(at).week}</span>
        <span className="row" style={{ gap: 0 }}><button type="button" className="icon-btn bare" aria-label="The week before" onClick={() => go(-1)}><Icon name="left" size={18} /></button>
          <button type="button" className="icon-btn bare" aria-label="The week after" disabled={asked >= thisWeek} onClick={() => go(1)}><Icon name="right" size={18} /></button></span>
      </header>
      <h1>{span(at)}</h1>
      {w && <div key={at} className={`col${dir ? ' in-slide' : ''}`} style={{ gap: 14, ['--dx' as string]: `${dir * 24}px` }}>
        <section className="card col" aria-label="Where the hours went" style={{ gap: 12 }}>
          <div className="col" style={{ gap: 0 }} role="status"><span className="big-num" style={{ fontSize: '2.5rem' }}>{fmtDur(sel === null ? w.total : w.day[sel])}</span><span className="muted small">{sel === null ? 'planned and done, or logged' : `on ${LONG_DAY[sel]}`}</span></div>
          {few && sel === null && w.days > 0 && <p className="wk-few">{['', 'One day has', 'Two days have', 'Three days have'][w.days]} entries, so this is a small part of {at === thisWeek ? 'your' : 'that'} week.</p>}
          <Bars w={w} cats={cats} sel={sel} today={at === thisWeek ? Math.round((+parseISO(today) - +parseISO(at)) / 864e5) : -1} onPick={(i) => setSel(sel === i ? null : i)} />
          <div className="wk-rows">{rows.map((r) => <div key={r.cat} className="wk-r" style={{ ['--c' as string]: color(r.cat, cats) } as CSSProperties}>
            <span>{r.cat || 'No category'}</span><span className="wk-b" aria-hidden="true"><i style={{ width: `${((r.min / most) * 100).toFixed(1)}%` }} /></span><b>{fmtDur(r.min)}</b>{compare && r.was > 0 && <small className="muted">{fmtDur(r.was)} the week before</small>}</div>)}
            {!rows.length && <p className="muted small">{sel === null ? 'Nothing done or logged in this week.' : 'Nothing here, and that\'s fine.'}</p>}</div>
        </section>
        {logs.length > 0 && <section className="card tight" aria-label="Not on the plan">
          <div className="head" style={{ paddingLeft: 12 }}><h2 className="label">Not on the plan · {fmtDur(logs.reduce((n, l) => n + l.min, 0))}</h2></div>
          <div className="sep">{logs.slice(0, all ? undefined : 3).map((l) => <button type="button" key={l.id} className="wk-l" style={{ ['--c' as string]: color(l.cat, cats) } as CSSProperties} onClick={() => { haptic(); useApp.setState({ logOpen: { id: l.id } }); }}><i aria-hidden="true" /><span className="grow"><span className="clip">{l.title}</span><small className="muted">{LONG_DAY[l.day]}</small></span><b>{fmtDur(l.min)}</b></button>)}</div>
          {logs.length > 3 && <button type="button" className="btn quiet small" style={{ width: '100%' }} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${logs.length}`}</button>}
        </section>}
        {sel === null && !few && w.longest && <div className="z-tiles">
          <div className="z-tile"><span className="label">Longest stretch</span><b>{fmtDur(w.longest.min)}</b><span className="muted tiny">{w.longest.title}, {DOW[w.longest.day]}</span></div>
          <div className="z-tile"><span className="label">Fullest day</span><b>{LONG_DAY[w.full]}</b><span className="muted tiny">{fmtDur(w.day[w.full])}</span></div>
        </div>}
        {sel === null ? <Lines key={at} monday={at} rec={got.value!.review} /> : <button type="button" className="btn" onClick={() => { haptic(); setSel(null); }}>Back to the whole week</button>}
      </div>}
    </div>
  );
}
/** What to keep and what to change, saved while it is typed. */
function Lines({ monday, rec }: { monday: ISODate; rec: WeekReview | null }) {
  const keep = useDraft(rec?.good ?? '', (v) => void saveReview(monday, { good: v })), drop = useDraft(rec?.drop ?? '', (v) => void saveReview(monday, { drop: v }));
  const line = (name: string, hint: string, d: typeof keep) => <div><span className="small muted" aria-hidden="true">{name}</span><AutoText className="bare-input" label={name} placeholder={hint} value={d.value} onChange={d.onChange} onBlur={d.onBlur} /></div>;
  return <section className="card col wk-w" aria-label="For next week" style={{ gap: 4 }}><h2 className="label accent">For next week</h2>{line('Keep', 'What went well?', keep)}{line('Change', 'What would you do differently?', drop)}</section>;
}

/** On Today from Sunday evening until Monday night, until it was opened. */
export function WeekCard({ onOpen }: { onOpen: (monday: ISODate, el: Element) => void }) {
  const { today, min } = useNow(), startHour = useApp((s) => s.settings.startHour), cats = useApp((s) => s.settings.cats), monday = readyWeek(today, mondayOf(today), min, startHour);
  const seen = useLive(() => kvGet('weekSeen', ''), [], null, 'week-seen');
  const got = useLive(async () => (monday ? (await loadLook(monday)()).blocks : null), [monday], null, 'week-card'), w = useMemo(() => monday && got ? weekSum(got, monday, cats) : null, [monday, got, cats]);
  if (!monday || seen === null || seen >= monday || !w?.total) return null;
  const top = Math.max(...w.day);
  return (
    <button type="button" className="card wk-card" onClick={(e) => { haptic(); void kvSet('weekSeen', monday); onOpen(monday, e.currentTarget); }}>
      <span className="wk-mini" aria-hidden="true">{w.day.map((v, i) => <i key={i} style={{ height: Math.max(3, Math.round((v / top) * 34)) }} />)}</span>
      <span className="col grow" style={{ gap: 0 }}><b>Your week is ready</b><span className="small muted">Where {fmtDur(w.total)} went</span></span><Icon name="right" size={18} />
    </button>
  );
}
