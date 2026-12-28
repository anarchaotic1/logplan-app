import { useCallback, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { addDays, DOW, dow, fmtMin, MONTHS, parseISO, type ISODate } from '../lib/dates';
import { sleepStats, toNight, type Night } from '../lib/nights';
import { useLiveAt, useNow } from '../hooks';
import { loadNight, loadNights } from '../queries';
import { haptic } from '../lib/native';
import { reducedNow, useApp } from '../store';
import { Icon, Seg } from './common';
import { SleepCard } from './SleepArc';

const dur = (m: number) => { const v = Math.round(m); return `${Math.floor(v / 60)}h ${String(v % 60).padStart(2, '0')}m`; };
const some = (m: number) => { const v = Math.abs(Math.round(m)); return v < 60 ? `${v}m` : dur(v); };
const short = (d: ISODate) => { const x = parseISO(d); return `${x.getDate()} ${MONTHS[x.getMonth()]}`; };
const nightName = (d: ISODate, today: ISODate) => (d === today ? 'Last night' : `${DOW[dow(d)]} ${short(d)}`);
export const useNights = (today: ISODate) => { const v = useLiveAt('nights', today, loadNights(today)).value; return useMemo(() => v?.map(toNight).sort((a, b) => (a.date < b.date ? 1 : -1)), [v]); };

/** Every night from bedtime to wake time, one bar each, the newest on the right. Dotted lines show what is usual. */
function Chart({ nights, today, days, bed, wake, picked, onPick }: { nights: Night[]; today: ISODate; days: number; bed: number; wake: number; picked?: ISODate; onPick: (d: ISODate) => void }) {
  const lo = Math.floor((Math.min(...nights.map((n) => n.b)) - 10) / 60) * 60, hi = Math.ceil((Math.max(...nights.map((n) => n.w)) + 10) / 60) * 60;
  const H = 190, T = 8, L = 40, W = 342 - L - 42, step = W / days, w = days === 7 ? 20 : 5, y = (m: number) => T + ((m - lo) / (hi - lo)) * H, x = (i: number) => L + W - step * (i + 0.5);
  const every = hi - lo > 900 ? 240 : 180, hours: number[] = []; for (let h = Math.ceil(lo / every) * every; h <= hi; h += every) hours.push(h);
  const by = new Map(nights.map((n) => [n.date, n])), all = Array.from({ length: days }, (_, i) => addDays(today, -i));
  // A finger anywhere on the chart picks the nearest night that was logged.
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    if (e.type === 'pointermove' && !e.buttons) return;
    const r = e.currentTarget.getBoundingClientRect(), i = (L + W - ((e.clientX - r.left) / r.width) * 342) / step - 0.5;
    const near = all.map((d, k) => ({ d, k })).filter((o) => by.has(o.d)).sort((a, b) => Math.abs(a.k - i) - Math.abs(b.k - i))[0];
    if (near && near.d !== picked) { haptic(); onPick(near.d); }
  };
  const apart = Math.abs(y(wake) - y(bed)) > 14;
  return (
    <svg className="zc in" viewBox="0 0 342 226" role="img" aria-label={`Bedtime to wake time, one bar per night. Usually ${fmtMin(Math.round(bed))} to ${fmtMin(Math.round(wake))}. The same nights are listed below.`} onPointerDown={pick} onPointerMove={pick}>
      {hours.map((h) => <g key={h}><path d={`M${L} ${y(h)}H${L + W}`} stroke="var(--line)" /><text x={L - 8} y={y(h) + 4} textAnchor="end">{fmtMin(h)}</text></g>)}
      {all.map((d, i) => { const n = by.get(d); return n
        ? <rect key={d} className={`zb${d === picked ? ' on' : ''}`} style={{ ['--i' as string]: Math.min(days - 1 - i, 20) }} x={x(i) - w / 2} y={y(n.b)} width={w} height={Math.max(w, y(n.w) - y(n.b))} rx={w / 2} />
        : <circle key={d} className="zn" cx={x(i)} cy={T + H - 3} r="1.6" />; })}
      {[bed, ...(apart ? [wake] : [])].map((m, i) => <g key={i}><path className="zu" d={`M${L} ${y(m)}H${L + W}`} /><text className="zt" x={L + W + 6} y={y(m) + 4}>{fmtMin(Math.round(m))}</text></g>)}
      {all.map((d, i) => (days === 7 || i % 7 === 0) && <text key={d} className={d === picked ? 'zt' : undefined} x={x(i)} y="220" textAnchor={days > 7 && i === 0 ? 'end' : 'middle'}>{days === 7 ? DOW[dow(d)][0] : short(d)}</text>)}
    </svg>
  );
}

/** The Sleep tab: one night on the arc, last night unless another one was picked below, and what the nights add up to. */
export function SleepTab() {
  const { today } = useNow(), at = useApp((s) => s.night), date = at?.date ?? today;
  const [range, setRange] = useState<'7' | '30'>('7'), [all, setAll] = useState(false), [unlocked, setUnlockedState] = useState(!!at?.edit);
  const night = useLiveAt('night', date, loadNight(date)), top = useRef<HTMLDivElement>(null);
  const setUnlocked = useCallback((on: boolean) => setUnlockedState(on), []);
  const setChosen = (d: ISODate) => { setUnlocked(false); useApp.setState({ night: d === today ? null : { date: d } }); };
  const change = () => { haptic(); setUnlocked(true); document.getElementById('main')?.scrollTo({ top: 0, behavior: reducedNow() ? 'auto' : 'smooth' }); requestAnimationFrame(() => top.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })); };
  const target = useApp((s) => s.settings.sleepTarget), setSetting = useApp((s) => s.setSetting);
  const nights = useNights(today), days = +range;
  const from = addDays(today, 1 - days), N = (nights ?? []).filter((n) => n.date >= from && n.date <= today), s = nights && sleepStats(nights, today, days, target);
  const picked = N.find((n) => n.date === date), gap = picked ? picked.dur - target : 0;
  const tile = (label: string, value: string, note: string, icon?: string): ReactNode => <div className="z-tile"><span className="label row" style={{ gap: 6 }}>{icon && <Icon name={icon} size={16} />}{label}</span><b>{value}</b><span className="muted tiny">{note}</span></div>;
  const aim = (by: number) => { haptic(); setSetting('sleepTarget', Math.max(240, Math.min(720, target + by))); };
  return (
    <div className="page z-tab">
      <header><h1>Sleep</h1></header>
      <div ref={top}>{night.value !== undefined && <SleepCard key={night.at} date={night.at} name={night.at === today ? 'last night' : nightName(night.at, today)} rec={night.value} unlocked={unlocked} setUnlocked={setUnlocked} />}</div>
      <div className="row between z-rec"><h2>Your nights</h2><div className="z-seg"><Seg value={range} label="How many nights" options={[{ v: '7', l: '7 nights' }, { v: '30', l: '30 nights' }]} onChange={(v) => { setRange(v); setAll(false); }} /></div></div>
      {nights && !s && <div className="card empty">No nights logged in the last {days} days.{nights.length > 0 && days === 7 ? ' The last 30 may have some.' : ' Log one above, and it shows here.'}</div>}
      {s && <>
        <section className="card col" aria-label="Average and chart" style={{ gap: 10 }}>
          <div className="row between" style={{ alignItems: 'flex-end' }}>
            <span className="col" style={{ gap: 0 }}><span className="label">Average a night</span><span className="big-num z-num">{dur(s.avg)}</span></span>
            <span className="small muted" style={{ textAlign: 'right', paddingBottom: 5 }}>{s.change == null ? `${s.n} night${s.n === 1 ? '' : 's'} logged` : s.change ? <>{some(s.change)} {s.change > 0 ? 'more' : 'less'} than<br />the {days} days before</> : <>the same as the<br />{days} days before</>}</span>
          </div>
          <Chart key={range} nights={N} today={today} days={days} bed={s.bed} wake={s.wake} picked={picked?.date} onPick={setChosen} />
          {picked && <div className="row between z-pick" role="status">
            <span className="col" style={{ gap: 0 }}><b>{nightName(picked.date, today)}</b><span className="muted small mono">{fmtMin(picked.b)} to {fmtMin(picked.w)}</span></span>
            <span className="col" style={{ gap: 0, textAlign: 'right' }}><b className="mono">{dur(picked.dur)}</b><span className="muted small">{gap ? `${some(gap)} ${gap > 0 ? 'over' : 'under'} your target` : 'right on your target'}</span></span>
          </div>}
          {picked && picked.date !== today && <button type="button" className="btn small" onClick={change}>Change this night</button>}
        </section>
        <div className="z-tiles">
          {tile('Usual bedtime', fmtMin(Math.round(s.bed)), s.n > 1 ? `varies by ~${some(s.bedOff)}` : 'from one night', 'moon')}
          {tile('Usual wake time', fmtMin(Math.round(s.wake)), s.n > 1 ? `varies by ~${some(s.wakeOff)}` : 'from one night', 'sun')}
          {tile('On target', `${s.hit} of ${s.n}`, `at ${dur(target).replace(' 00m', '')} or more`)}
          {tile('Weekends', s.weekend == null ? '–' : s.weekend ? `${some(s.weekend)} ${s.weekend > 0 ? 'more' : 'less'}` : 'The same', s.weekend == null ? 'needs a few more nights' : 'than on weekdays')}
        </div>
      </>}
      {nights && <section className="card tight" aria-label="Sleep target"><div className="row between" style={{ padding: '6px 6px 6px 12px' }}><span>Sleep target</span><span className="row" style={{ gap: 2 }}>
        <button type="button" className="icon-btn bare" aria-label="15 minutes less" onClick={() => aim(-15)}><Icon name="minus" /></button>
        <b className="mono" role="status" style={{ minWidth: 64, textAlign: 'center', fontWeight: 500 }}>{dur(target)}</b>
        <button type="button" className="icon-btn bare" aria-label="15 minutes more" onClick={() => aim(15)}><Icon name="plus" /></button></span></div></section>}
      {s && <section className="card tight" aria-label="Your nights" style={{ padding: '4px 0' }}>
        <div className="head" style={{ paddingLeft: 14 }}><h2 className="label">Your nights</h2></div>
        <div className="sep">{!N.some((n) => n.date === today) && <button type="button" className={`row z-row${date === today ? ' on' : ''}`} aria-pressed={date === today} onClick={() => { haptic(); setChosen(today); }}><span className="z-day">Last night</span><span className="muted small">Not logged</span></button>}
          {(all ? N : N.slice(0, 7)).map((n) => (
          <button type="button" key={n.date} className={`row z-row${n.date === picked?.date ? ' on' : ''}`} aria-pressed={n.date === picked?.date} onClick={() => { haptic(); setChosen(n.date); }}>
            <span className="z-day">{nightName(n.date, today)}{n.date === s.longest ? <small>longest</small> : n.date === s.shortest ? <small>shortest</small> : null}</span>
            <span className="mono z-times">{fmtMin(n.b)}<i aria-hidden="true" /><span className="sr"> to </span>{fmtMin(n.w)}</span><span className="mono z-dur">{dur(n.dur)}</span>
          </button>))}</div>
        {N.length > 7 && <button type="button" className="btn quiet small" style={{ width: '100%' }} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${N.length}`}</button>}
      </section>}
    </div>
  );
}
