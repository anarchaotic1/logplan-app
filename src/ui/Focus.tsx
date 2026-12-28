import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { db } from '../lib/db';
import type { Block } from '../lib/model';
import { focusMinutes, getFocus, renameTimer, type Focus } from '../data';
import { endFocus, LONG, showTimer, stopTimer } from './act';
import { haptic, timerNote } from '../lib/native';
import { fmtDur, fmtMin, nowMin } from '../lib/dates';
import { AutoText, Icon } from './common';
import { useDebounced, useLive, useNow, useReduce } from '../hooks';
import { useSpace } from '../look';
import { FADE } from '../motion';
import { useApp } from '../store';

const mmss = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

/** Gives focus to a control on the page under an overlay, which may need another frame before it takes focus again. */
export function focusSoon(find: () => HTMLElement | null | undefined, tries = 6) {
  requestAnimationFrame(() => { const el = find(); el?.focus({ preventScroll: true }); if (el && document.activeElement !== el && tries > 1) focusSoon(find, tries - 1); });
}
/** The eclipse of a timer: the moon crosses the sun over the planned length of the block. Time is always computed from the start, so it stays
 *  right when the app was in the background. It does not silence notifications, and it opens only when it is asked for. */
export function FocusOverlay() {
  // The timer and the name of its block come together, so the title never changes while the screen fades in.
  const focus = useLive(async () => { const f = await getFocus(), b = f?.blockId ? ((await db.rec.get(f.blockId)) as Block | undefined) : undefined; return f?.len ? { ...f, len: f.len, title: b?.title || b?.log || f.title || 'Block' } : null; }, [], null);
  const hidden = useApp((s) => s.focusHidden);
  return <AnimatePresence>{focus && !hidden && <Eclipse key={focus.startedAt} startedAt={focus.startedAt} len={focus.len * 60000} title={focus.title} />}</AnimatePresence>;
}
function Eclipse({ startedAt, len, title }: { startedAt: number; len: number; title: string }) {
  const reduce = useReduce(), present = useIsPresent();
  const announce = useApp((s) => s.announce);
  const [now, setNow] = useState(Date.now());
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, []);
  const elapsed = now - startedAt, total = elapsed >= len;
  // With reduced motion the picture changes once a minute instead of sliding.
  const p = Math.min(1, (reduce ? Math.floor(elapsed / 60000) * 60000 : elapsed) / len);
  useEffect(() => { if (total && present) { haptic('medium'); announce(`The planned time is up for ${title}.`); } }, [total, title, announce, present]);
  const hide = () => useApp.setState({ focusHidden: true });
  useEffect(() => {
    if (!present) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { hide(); return; }
      if (e.key !== 'Tab') return;
      e.preventDefault();
      const b = [...(ref.current?.querySelectorAll<HTMLElement>('button') || [])];
      b[(b.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? b.length - 1 : 1)) % b.length]?.focus();
    };
    document.addEventListener('keydown', key);
    // It fades out while the page under it can already be used; focus goes back at once.
    return () => { document.removeEventListener('keydown', key); focusSoon(() => document.querySelector<HTMLElement>('[data-focus-btn]') ?? prev); };
  }, [present]);
  const end = (done: boolean) => { hide(); if (done) void stopTimer(); else endFocus(false, title); };
  return (
    <motion.div ref={ref} className={`eclipse${total ? ' total' : ''}`} inert={!present} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={FADE} role="dialog" aria-modal="true" aria-label={`Timer for ${title}`}>
      <span className="label">Eclipse · {Math.round(len / 60000)} min</span>
      <svg viewBox="0 0 280 280" role="img" aria-label={total ? 'Totality: the moon covers the sun' : `The moon has covered ${Math.round(p * 100)} percent of the sun`}>
        <circle className="corona" cx="140" cy="140" r="96" fill="var(--accent)" opacity={total ? 0.34 : 0.16} />
        <circle cx="140" cy="140" r="70" fill="var(--text)" />
        <circle className="disc" cx="140" cy="140" r="72" fill="#02050F" style={{ transform: `translateX(${(-(1 - p) * 190).toFixed(1)}px)` }} />
      </svg>
      <span className="eclipse-time" role="timer" aria-label={total ? 'Time is up' : `${Math.ceil((len - elapsed) / 60000)} minutes left`}>{total ? 'Totality' : mmss(len - elapsed)}</span>
      <span className="muted small" style={{ overflowWrap: 'anywhere' }}>{title}{total ? ' · time is up' : ''}</span>
      <div className="row wrap" style={{ justifyContent: 'center', marginTop: 18, gap: 8 }}>
        <button type="button" className={`btn${total ? ' primary' : ''}`} onClick={() => end(true)}>Mark complete</button>
        <button type="button" className="btn" onClick={() => end(false)}>Discard</button>
        <button type="button" className="btn quiet" onClick={hide}>Hide</button>
      </div>
    </motion.div>
  );
}

/** Hours, minutes and seconds of the timer, ticking on their own so that nothing around them is drawn again. */
export const hms = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), p = (v: number) => String(v).padStart(2, '0'); return `${h ? `${h}:` : ''}${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`; };
function useTick(ms = 1000) {
  const [, force] = useState(0);
  useEffect(() => { const tick = () => force((n) => n + 1), t = setInterval(tick, ms); document.addEventListener('visibilitychange', tick); return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); }; }, [ms]);
}
export const Clocking = ({ at }: { at: number }) => { useTick(); return <>{hms(Date.now() - at)}</>; };
/** Once round for every hour. */
function Ring({ at }: { at: number }) {
  useTick();
  const sp = useSpace(), R = 52, C = 2 * Math.PI * R, f = (((Date.now() - at) / 1000) % 3600) / 3600, a = f * 2 * Math.PI - Math.PI / 2;
  return <>
    <svg className="tm-ring" viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r={R} className="r0" /><circle cx="60" cy="60" r={R} className="r1" transform="rotate(-90 60 60)" strokeDasharray={`${(f * C).toFixed(1)} ${C.toFixed(1)}`} />
      {(Date.now() - at < 36e5 ? [0, 90, 180, 270] : [0, 180]).map((d) => <path key={d} className="r2" d={`M60 ${60 - R + 9}v5`} transform={`rotate(${d} 60 60)`} />)}
      {!sp && <circle cx={60 + R * Math.cos(a)} cy={60 + R * Math.sin(a)} r="8" className="r3" />}
    </svg>
    {sp && <span className="tm-ship" aria-hidden="true" style={{ transform: `translate(${(((60 + R * Math.cos(a)) / 120) * 128 - 13).toFixed(1)}px,${(((60 + R * Math.sin(a)) / 120) * 128 - 13).toFixed(1)}px)` }}><sp.Ship size={26} turn={f * 360 + 90} flame={9} /></span>}
    <span className="tm-n" role="timer" aria-label={fmtDur(Math.max(0, Math.floor((Date.now() - at) / 60000)))}>{hms(Date.now() - at)}</span>
  </>;
}
/** The timer on Today, in the place of the Now card. On a block it says how long was planned; without one it can be named at any time. */
export function TimerCard({ f, b, next }: { f: Focus; b?: Block; next?: Block }) {
  useNow(); // the line about a forgotten timer comes with the minute
  const [name, setName] = useState(f.title ?? ''), save = useDebounced((title: string) => { void renameTimer({ title }); }, 400), since = fmtMin(nowMin(new Date(f.startedAt))), min = focusMinutes({ startedAt: f.startedAt, open: true });
  return (
    <section className="now live tm-card arrive" aria-label={`Timer${b ? `: ${b.title || b.log}` : ''}`}>
      <div className="tm-top">
        {b && f.len ? <button type="button" className="tm-r" data-focus-btn aria-label="Show the eclipse" onClick={() => { haptic(); useApp.setState({ focusHidden: false }); }}><Ring at={f.startedAt} /></button> : <div className="tm-r"><Ring at={f.startedAt} /></div>}
        <div className="col grow" style={{ gap: 4 }}>
          <span className="label accent">{b ? 'On your plan' : 'Timer'} · since {since}</span>
          {b ? <><h2><button type="button" className="now-title" onClick={() => useApp.getState().open('block', { id: b.id })}><span className="sr">Edit </span>{b.title || b.log}</button></h2><span className="mono muted small">{fmtDur(b.dur)} planned</span></>
            : <><h2 className="sr">Timer</h2><AutoText className="tm-name" label="What are you doing?" placeholder="Name it now, or later" value={name} onChange={(v) => { const t = v.replace(/\n/g, ' ').slice(0, 120); setName(t); save(t); }} /></>}
        </div>
      </div>
      {min >= LONG && <p className="tm-long">Still on it? It started {fmtDur(min)} ago. You can stop it at an earlier time.</p>}
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn primary grow" onClick={() => void stopTimer()}><Icon name="stop" size={18} />{b ? 'Stop, done' : 'Stop'}</button>
        <button type="button" className="btn" onClick={() => endFocus(false, '')}>Discard</button>
      </div>
      {next && <span className="muted small">Then {next.title || next.log} at {fmtMin(next.start)}</span>}
    </section>
  );
}
/** Everywhere else in the app the timer is a bar above the sections. */
export function TimerBar() {
  const f = useLive(async () => { const t = await getFocus(), b = t?.blockId ? ((await db.rec.get(t.blockId)) as Block | undefined) : undefined; return t && { at: t.startedAt, title: b?.title || b?.log || t.title || 'Timer' }; }, [], null, 'timer-bar');
  const { today } = useNow(), here = useApp((s) => s.tab === 'today' && s.date === today && !s.deep), sheet = useApp((s) => !!s.sheet);
  if (!f || here) return null;
  return (
    <div className={`tm-bar${sheet ? ' out' : ''}`} role="group" aria-label="Timer">
      <button type="button" className="grow" onClick={() => { haptic(); showTimer(); }}><i aria-hidden="true" /><span className="clip"><span className="sr">Show the timer: </span>{f.title}</span><b><Clocking at={f.at} /></b></button>
      <button type="button" className="tm-s" aria-label="Stop the timer" onClick={() => void stopTimer()}><Icon name="stop" size={20} /></button>
    </div>
  );
}
/** In the installed app the running timer is also a quiet line among the notifications, with its clock ticking on the lock screen. */
export function TimerNote() {
  const lock = useApp((s) => s.settings.lock);
  const f = useLive(async () => { const t = await getFocus(), b = t?.blockId ? ((await db.rec.get(t.blockId)) as Block | undefined) : undefined; return t ? { at: t.startedAt, title: b?.title || b?.log || t.title || '' } : { at: 0, title: '' }; }, [], null);
  useEffect(() => { if (f) void timerNote(f.at ? { at: f.at, title: (!lock && f.title) || 'Timer' } : null); }, [f, lock]);
  return null;
}
