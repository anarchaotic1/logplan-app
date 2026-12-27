import { useEffect, useLayoutEffect, useMemo, useRef, type MouseEvent, type ReactNode } from 'react';
import { dow, MONTHS, parseISO, isoWeek, mondayOf, weekDays, fmtMin, type ISODate } from '../lib/dates';
import type { Block } from '../lib/model';
import { adherenceByDay, blockClock, nowBlock } from '../lib/day';
import { arc, flightPath, heading, PLAIN_SUN, pos, skyColors, skyPart } from '../lib/horizon';
import { sunTimes } from '../lib/sky';
import { haptic } from '../lib/native';
import { FALLBACK } from '../motion';
import { useLiveAt } from '../hooks';
import { loadWeek } from '../queries';
import { reducedNow, useApp } from '../store';
import { loadSpace, turning, useLook, useSpace } from '../look';
import { Icon } from './common';

import { noonOf, usePlace } from './Sky';

const LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const month = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long' });
const toMin = (d: Date) => d.getHours() * 60 + d.getMinutes();
/** Sunrise and sunset of a day where the person is, in minutes, or null where the sun does neither. */
export function useSun(date: ISODate) {
  const place = usePlace();
  return useMemo(() => { const s = sunTimes(noonOf(date), place); return s && { rise: toMin(s.rise), set: toMin(s.set) }; }, [date, place]);
}
/** What the ship needs to know to take off from here and to land here (src/space/flight.ts). */
export const here = { sun: 0.5, ship: 0, sky: { dark: ['#071A3C', '#123A63'], light: ['#B4D6F4', '#EAF4FB'] } as Record<'dark' | 'light', [string, string]> };

/** Light on, light off. In space it shows the way home instead. */
export function LookSwitch() {
  const look = useLook((s) => s.look), sp = useSpace(), set = useApp((s) => s.setSetting);
  if (sp) return <button type="button" className="sp-home" aria-label="Fly home" onClick={() => { haptic(); set('space', false); }}><span className="dn-track"><sp.Ship size={24} turn={-135} /></span></button>;
  return <button type="button" role="switch" aria-checked={look === 'light'} aria-label="Light mode" className="dn" onClick={flip}><span className="dn-track"><i className="dn-knob" /></span></button>;
}
const flip = () => { haptic(); useApp.getState().setSetting('look', useLook.getState().look === 'light' ? 'dark' : 'light'); };

interface Hold { on: boolean; off: (done: boolean) => void }
/** Holding the sun or the moon. A ring counts down while a ship comes up behind the hills; let go early and it sinks back. In space, holding the ship flies home. */
function useHold(sp: boolean) {
  const st = useRef<Hold | null>(null), swallow = useRef(false);
  const end = (done = false) => { const s = st.current; st.current = null; if (s?.on) { swallow.current = true; setTimeout(() => { swallow.current = false; }, done ? 900 : 350); } s?.off(done); };
  useEffect(() => () => st.current?.off(true), []);
  const begin = (b: HTMLElement) => {
    if (st.current || turning()) return;
    const ms = sp ? 1100 : 1800, me: Hold = st.current = { on: false, off: () => {} };
    void loadSpace().then((m) => { if (st.current === me) me.off = m.holdRing(b, sp ? 'down' : 'up', ms, () => { me.on = true; }, () => { end(true); if (!sp) useApp.getState().setSetting('spaceFound', true); useApp.getState().setSetting('space', !sp); }); });
  };
  return {
    swallow,
    on: {
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => { if (e.button) return; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the hold still works */ } begin(e.currentTarget); },
      onPointerUp: () => end(), onPointerCancel: () => end(), onBlur: () => end(), onContextMenu: (e: MouseEvent) => e.preventDefault(),
      onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => { if (e.key === ' ' && !e.repeat) begin(e.currentTarget); },
      onKeyUp: (e: React.KeyboardEvent) => { if (e.key === ' ') { if (st.current?.on) e.preventDefault(); end(); } },
    },
  };
}

const HILL: [string, number, number][] = [['M0 60V26C60 4 100 8 160 26S270 46 320 30S380 10 400 20V60Z', 98, 62], ['M0 60V34C60 44 100 20 160 16S270 20 320 38S380 44 400 30V60Z', 112, 52], ['M0 60V18C60 8 100 14 160 22S270 24 320 14S380 8 400 16V60Z', 134, 40]];
const Hill = ({ i, color }: { i: number; color: string }) => <svg className="hz-hill" viewBox="0 0 400 60" preserveAspectRatio="none" style={{ top: HILL[i][1], height: HILL[i][2] }}><path fill={color} d={HILL[i][0]} /></svg>;
const Arc = ({ children }: { children: ReactNode }) => <svg className="hz-arc" viewBox="0 0 100 200" preserveAspectRatio="none">{children}</svg>;
const ARC = arc(0, 1);
const go = (e: Element | null | undefined, frames: Keyframe[], ms: number, o: KeyframeAnimationOptions = {}) => e?.animate(frames, { duration: ms, fill: 'backwards', easing: FALLBACK, ...o });
const sine = (t: number) => 0.5 - Math.cos(Math.PI * t) / 2;

/** The top of Today: the sky at this hour, the date on the ground under it and the week. Tapping the sun or the moon changes the light.
 *  In space it is the edge of a planet with the flight path of the day: every block is a stop, and the ship is where the clock is. */
export function Horizon({ bare, date, today, min, blocks, startHour, enter, step, onDate, onTapDate, wrapDate }: { /** Without the row of days: nothing is on any of them yet. */ bare?: boolean; date: ISODate; today: ISODate; min: number; blocks: Block[]; startHour: number; enter: boolean; step: (n: number) => void; onDate: (d: ISODate) => void; onTapDate: (e: MouseEvent) => void; wrapDate: (c: ReactNode) => ReactNode }) {
  const look = useLook((s) => s.look), sp = useSpace(), sun = useSun(date) ?? PLAIN_SUN, isToday = date === today;
  const path = useMemo(() => flightPath(blocks, startHour), [blocks, startHour]);
  const tSun = isToday ? skyPart(min, sun) : 0.5, tShip = isToday ? path(min) : date < today ? 1 : 0, t = sp ? tShip : tSun, [x, y] = pos(t);
  const cur = isToday ? nowBlock(blocks, min, startHour) : undefined;
  here.sun = tSun; here.ship = tShip; here.sky.dark = skyColors(isToday ? min : null, 'dark', sun); here.sky.light = skyColors(isToday ? min : null, 'light', sun);
  const dark = look !== 'light', [a, b] = here.sky[dark ? 'dark' : 'light'], mix = (p: number) => `color-mix(in srgb,var(--accent) ${p}%,${b})`;
  const { swallow, on } = useHold(!!sp);
  const wrap = useRef<HTMLDivElement>(null);

  // Movements: when Today opens, the sun travels to where it stands. When the day changes, it goes down on one side and comes up on the other.
  const was = useRef({ date, t, x, y, i: dow(date), space: !!sp }), first = useRef(true);
  useLayoutEffect(() => {
    const p = was.current, el = wrap.current!; was.current = { date, t, x, y, i: dow(date), space: !!sp };
    const opening = first.current && enter; first.current = false;
    if (reducedNow() || turning() || p.space !== !!sp || (!opening && p.date === date)) return;
    const q = (c: string) => el.querySelector(c), all = (c: string) => [...el.querySelectorAll(c)], w = el.offsetWidth, dir = date > p.date ? 1 : -1;
    const way = opening ? (k: number) => -0.03 + (t + 0.03) * (1 - Math.pow(1 - k, 3)) : sp ? (k: number) => (k < 0.45 ? p.t + (1.04 - p.t) * sine(k / 0.45) : -0.04 + (t + 0.04) * sine((k - 0.45) / 0.55))
      : (k: number) => { const out = dir > 0 ? 1.03 : -0.03, inn = dir > 0 ? -0.03 : 1.03; return k < 0.45 ? p.t + (out - p.t) * sine(k / 0.45) : inn + (t - inn) * sine((k - 0.45) / 0.55); };
    const ms = opening ? 1500 : 1000, K = Array.from({ length: 41 }, (_, i) => way(i / 40));
    go(q('.hz-disc'), K.map((k) => { const [px, py] = pos(Math.max(-0.04, Math.min(1.04, k))); return { transform: `translate(${((px - x) / 100) * w}px,${py - y}px)`, opacity: k < 0 || k > 1 ? 0 : 1 }; }), ms, { easing: 'linear' });
    if (sp) {
      go(q('.hz-disc .sp-ship'), K.map((k) => ({ transform: `rotate(${heading(Math.max(0, Math.min(1, k)), w).toFixed(1)}deg)` })), ms, { easing: 'linear' });
      all('.sp-stop').forEach((e, i) => go(e, [{ scale: '0' }, { scale: '1.5', offset: 0.6 }, { scale: '1' }], 420, { delay: (opening ? 160 : 420) + Math.min(i, 12) * 55 }));
    }
    all('.hz-hill').forEach((e, i) => go(e, [{ transform: opening ? `translateY(${26 - i * 7}px)` : `translateX(${dir * (12 + i * 14)}px)` }, { transform: 'none' }], 900, { delay: opening ? i * 70 : 0 }));
    all('.hz-cloud').forEach((e, i) => go(e, [{ transform: `translateX(${opening ? (i ? 46 : -58) : dir * (70 + i * 30)}px)` }, { transform: 'none' }], opening ? 2600 + i * 600 : 1500));
    if (opening) {
      go(q('.hz-arc'), [{ clipPath: 'inset(-20px 100% -20px -20px)' }, { clipPath: 'inset(-20px)' }], 1300);
      all('.wk-dig>b').forEach((e, i) => go(e, [{ transform: 'translateY(100%)' }, { transform: 'none' }], 650, { delay: i * 90 }));
      return;
    }
    go(q('.hz-night'), [{ opacity: 0 }, { opacity: 0.8, offset: 0.45 }, { opacity: 0 }], 1000, { easing: 'ease-in-out' });
    // Only the digits that changed roll over.
    const old = String(parseISO(p.date).getDate()), now = String(parseISO(date).getDate());
    all('.wk-dig').forEach((d, i) => {
      if (old.length === now.length && old[i] === now[i]) return;
      const o = document.createElement('b'); o.className = 'old'; o.textContent = old[i + old.length - now.length] ?? ''; d.append(o);
      go(d.firstElementChild, [{ transform: `translateY(${dir * 100}%)` }, { transform: 'none' }], 460);
      const out = go(o, [{ transform: 'none' }, { transform: `translateY(${-dir * 100}%)` }], 460, { fill: 'both' })!; out.onfinish = out.oncancel = () => o.remove();
    });
    go(q('.wk-text'), [{ opacity: 0, transform: `translateY(${dir * 8}px)` }, { opacity: 1, transform: 'none' }], 360);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, !!sp]);

  const d = parseISO(date), title = dow(date);
  const next = () => {
    if (swallow.current) return;
    haptic();
    const c = cur && blockClock(cur, min, startHour), name = cur?.title || cur?.log || 'your next block', say = useApp.getState().say;
    say(!isToday ? 'Tap a day to fly to it.' : !cur ? (blocks.length ? 'Every stop is done.' : 'No stops yet. Add a block and it shows on your path.') : c!.running ? `At this stop until ${fmtMin(cur.start + cur.dur)}: ${name}` : c!.late ? `Still open: ${name}` : `Next stop at ${fmtMin(cur.start)}: ${name}`);
  };
  return (
    <div ref={wrap} className="hz-wrap">
      <div className={`hz${sp ? ' sp-hz' : ''}`} aria-hidden="true">
        {sp ? <>
          <i className="sp-limb" />
          <Arc><path d={ARC} fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="1.5" strokeDasharray="1 6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            {t > 0.01 && <path d={arc(0, t, 30)} fill="none" stroke="url(#sp-pa)" strokeWidth="2.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}</Arc>
          {blocks.map((s) => { const [l, top] = pos(path(s.start)); return <i key={s.id} className={`sp-stop${s.done ? ' on' : s.id === cur?.id ? ' cur' : ''}${blocks.length > 14 ? ' small' : ''}`} style={{ left: `${l.toFixed(2)}%`, top: +top.toFixed(1) }} />; })}
          <i className="sp-shoot" />
        </> : <>
          <div className="hz-sky" style={{ background: `linear-gradient(${a},${a} 80px,${b} 222px)` }} />
          {dark ? Array.from({ length: 16 }, (_, i) => <i key={i} className={`hz-star${i % 3 ? '' : ' tw'}`} style={{ left: `${(i * 61.8 + 9) % 100}%`, top: ((i * 23) % 96) + 8, animationDelay: `${i * 0.35}s` }} />)
            : <><i className="hz-cloud" style={{ left: '30%', top: 88 }} /><i className="hz-cloud b" style={{ left: '62%', top: 78 }} /></>}
          <div className="hz-night" />
          <Arc><path d={ARC} fill="none" stroke="var(--text)" strokeOpacity=".34" strokeWidth="1.5" strokeDasharray="2 6" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></Arc>
          <div className="hz-land"><Hill i={0} color={mix(dark ? 16 : 24)} /><Hill i={1} color={mix(dark ? 7 : 11)} /><span className="hz-bay" data-side={x > 50 ? 'left' : 'right'} /><Hill i={2} color="var(--bg)" /><i className="hz-floor" /></div>
        </>}
      </div>
      {sp ? <button type="button" className="hz-disc ship-d" style={{ left: `${x}%`, top: y }} aria-label="Your ship: say the next stop. Hold to fly home." onClick={next} {...on}><sp.Ship size={42} turn={heading(t)} flame={16} /></button>
        : <button type="button" className={`hz-disc ${dark ? 'moon-d' : 'sun-d'}`} style={{ left: `${x}%`, top: y }} aria-label={`Switch to ${dark ? 'light' : 'dark'}`} onClick={() => { if (!swallow.current) flip(); }} {...on}><i /></button>}
      <div className="page hz-page">
        <header className="hz-head">
          <div className="row between hz-bar"><LookSwitch /><button type="button" className="icon-btn" aria-label="Settings" onClick={() => useApp.getState().open('settings')}><Icon name="gear" /></button></div>
          <div className="row hz-ground">
            <div className="grow" style={{ minWidth: 0 }}>{wrapDate(<div className="wk-date" onClick={onTapDate}>
              <span className="wk-num" aria-hidden="true">{[...String(d.getDate())].map((c, i) => <span key={i} className="wk-dig"><b>{c}</b></span>)}</span>
              <span className="wk-text"><h1>{isToday && <span className="sr">Today, </span>}{LONG[title]}<span className="sr"> {d.getDate()} {month(d)}</span></h1><span className="label"><span className="wk-month">{month(d)}</span> · Week {isoWeek(date).week}</span></span>
            </div>)}</div>
            <button type="button" className="icon-btn bare" aria-label="Previous day" onClick={() => step(-1)}><Icon name="left" size={18} /></button>
            <button type="button" className="icon-btn bare" aria-label="Next day" onClick={() => step(1)}><Icon name="right" size={18} /></button>
          </div>
          {!bare && <Week date={date} today={today} onDate={onDate} />}
        </header>
      </div>
    </div>
  );
}

const R = 16, C = 2 * Math.PI * R;
/** The seven days around the one on screen, each with a ring for its blocks. A tap opens that day. */
function Week({ date, today, onDate }: { date: ISODate; today: ISODate; onDate: (d: ISODate) => void }) {
  const mon = mondayOf(date), week = useLiveAt('week', mon, loadWeek(mon)), by = useMemo(() => adherenceByDay(week.value ?? []), [week.value]), sp = useSpace();
  const ref = useRef<HTMLDivElement>(null), was = useRef(mon);
  useLayoutEffect(() => {
    const from = was.current; was.current = mon;
    if (from !== mon && !reducedNow()) go(ref.current, [{ opacity: 0, transform: `translateX(${mon > from ? 60 : -60}px)` }, { opacity: 1, transform: 'none' }], 420);
  }, [mon]);
  const known = week.at === mon;
  return (
    <div className="wk" ref={ref} role="group" aria-label={`Week ${isoWeek(date).week}`}>
      <span className="wk-pill" aria-hidden="true" style={{ transform: `translateX(${dow(date) * 100}%)` }} />
      {weekDays(mon).map((g, i) => {
        const day = known ? by.get(g) : undefined, v = day?.value ?? 0, n = parseISO(g);
        return (
          <button type="button" key={i} className={`${g === date ? 'on' : ''}${g === today ? ' today' : ''}`} aria-current={g === date ? 'date' : undefined} onClick={() => { if (g !== date) { haptic(); onDate(g); } }}>
            <span className="sr">{`${LONG[i]} ${n.getDate()} ${MONTHS[n.getMonth()]}${g === today ? ', today' : ''}. ${day ? `${day.done} of ${day.n} blocks done` : 'No blocks'}.`}</span>
            <span aria-hidden="true">{LONG[i][0]}</span>
            <span className="wk-ring" aria-hidden="true"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r={R} fill="none" stroke="var(--track)" strokeWidth="3" />
              <circle className="wk-arc" cx="20" cy="20" r={R} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" transform="rotate(-90 20 20)" strokeDasharray={C} style={{ strokeDashoffset: C * (1 - v), opacity: v ? 1 : 0 }} />
              {sp && <sp.Sat v={v} />}</svg><em>{n.getDate()}</em></span>
          </button>
        );
      })}
    </div>
  );
}

