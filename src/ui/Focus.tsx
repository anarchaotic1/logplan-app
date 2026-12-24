import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { db } from '../lib/db';
import type { Block } from '../lib/model';
import { getFocus, stopFocus } from '../data';
import { haptic } from '../lib/native';
import { useLive, useReduce } from '../hooks';
import { FADE } from '../motion';
import { useApp } from '../store';

const mmss = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

/** Gives focus to a control on the page under an overlay, which may need another frame before it takes focus again. */
export function focusSoon(find: () => HTMLElement | null | undefined, tries = 6) {
  requestAnimationFrame(() => { const el = find(); el?.focus({ preventScroll: true }); if (el && document.activeElement !== el && tries > 1) focusSoon(find, tries - 1); });
}
/** Eclipse focus: the moon crosses the sun over the real length of the session. Time is always computed from the
 *  start timestamp, so it stays right when the app was in the background. It does not silence notifications. */
export function FocusOverlay() {
  // The session and the name of its block come together, so the title never changes while the screen fades in.
  const focus = useLive(async () => { const f = await getFocus(), b = f ? ((await db.rec.get(f.blockId)) as Block | undefined) : undefined; return f ? { ...f, title: b?.title || b?.log || 'Block' } : null; }, [], null);
  const hidden = useApp((s) => s.focusHidden), defLen = useApp((s) => s.settings.focusLen);
  return <AnimatePresence>{focus && !hidden && <Eclipse key={focus.startedAt} startedAt={focus.startedAt} len={(focus.len || defLen) * 60000} title={focus.title} />}</AnimatePresence>;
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
  useEffect(() => { if (total && present) { haptic('medium'); announce(`Focus time is up for ${title}.`); } }, [total, title, announce, present]);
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
  const end = (done: boolean) => { haptic(done ? 'success' : 'light'); void stopFocus(done); useApp.getState().say(done ? `Done: ${title}` : 'Focus ended.'); };
  return (
    <motion.div ref={ref} className={`eclipse${total ? ' total' : ''}`} inert={!present} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={FADE} role="dialog" aria-modal="true" aria-label={`Focus on ${title}`}>
      <span className="label">Eclipse focus · {Math.round(len / 60000)} min</span>
      <svg viewBox="0 0 280 280" role="img" aria-label={total ? 'Totality: the moon covers the sun' : `The moon has covered ${Math.round(p * 100)} percent of the sun`}>
        <circle className="corona" cx="140" cy="140" r="96" fill="var(--accent)" opacity={total ? 0.34 : 0.16} />
        <circle cx="140" cy="140" r="70" fill="var(--text)" />
        <circle className="disc" cx="140" cy="140" r="72" fill="#02050F" style={{ transform: `translateX(${(-(1 - p) * 190).toFixed(1)}px)` }} />
      </svg>
      <span className="eclipse-time" role="timer" aria-label={total ? 'Time is up' : `${Math.ceil((len - elapsed) / 60000)} minutes left`}>{total ? 'Totality' : mmss(len - elapsed)}</span>
      <span className="muted small" style={{ overflowWrap: 'anywhere' }}>{title}{total ? ' · time is up' : ''}</span>
      <div className="row wrap" style={{ justifyContent: 'center', marginTop: 18, gap: 8 }}>
        <button type="button" className={`btn${total ? ' primary' : ''}`} onClick={() => end(true)}>Mark complete</button>
        <button type="button" className="btn" onClick={() => end(false)}>End focus</button>
        {!total && <button type="button" className="btn quiet" onClick={hide}>Hide</button>}
      </div>
    </motion.div>
  );
}
