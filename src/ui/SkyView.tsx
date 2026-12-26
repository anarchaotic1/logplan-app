import { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import type { Block } from '../lib/model';
import { byTypeDate } from '../lib/db';
import type { ISODate } from '../lib/dates';
import { useLive, useNow, useReduce } from '../hooks';
import { FADE, LEAVE, SCREEN } from '../motion';
import { useApp } from '../store';
import { Icon } from './common';
import { eggSeen, Sky } from './Sky';
import { focusSoon } from './Focus';

const close = () => useApp.setState({ skyOpen: null });
/** The night sky behind the day. Nothing in the app mentions it: the star of a finished day opens it, and so do seven taps on the date. */
export function SkyView() {
  const at = useApp((s) => s.skyOpen);
  return <AnimatePresence>{at && <SkyBody key="sky" {...at} />}</AnimatePresence>;
}
/** Small still stars in a fixed pattern; every fourth one twinkles. */
const STARS = Array.from({ length: 44 }, (_, i) => ({ x: (i * 61.8 + 7) % 100, y: (i * 38.2 + (i % 5) * 9) % 100, r: i % 5 ? 1.5 : 2.5 }));
function SkyBody({ date, x, y }: { date: ISODate; x: number; y: number }) {
  const reduce = useReduce(), present = useIsPresent(), { today, min } = useNow();
  const blocks = useLive(async () => (await byTypeDate<Block>('block', date)).filter((b) => b.title.trim() || b.log.trim()), [date], null as Block[] | null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { void eggSeen('sky'); }, []);
  useEffect(() => {
    if (!present) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { close(); return; }
      if (e.key !== 'Tab') return;
      e.preventDefault();
      const b = [...(ref.current?.querySelectorAll<HTMLElement>('button') || [])];
      b[(b.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? b.length - 1 : 1)) % b.length]?.focus();
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); if (prev && prev !== document.body) focusSoon(() => prev); };
  }, [present]);
  const n = blocks?.length ?? 0, done = blocks?.filter((b) => b.done).length ?? 0;
  return (
    <motion.div ref={ref} className="sky-view" inert={!present} style={{ transformOrigin: `${x}px ${y}px` }} role="dialog" aria-modal="true" aria-label="Night sky"
      initial={reduce ? { opacity: 0 } : { opacity: 0, transform: 'scale(0.7)' }} animate={reduce ? { opacity: 1 } : { opacity: 1, transform: 'scale(1)' }}
      exit={{ opacity: 0, ...(reduce ? {} : { transform: 'scale(0.86)' }), transition: { ...LEAVE, opacity: FADE } }} transition={{ ...SCREEN, opacity: FADE }}>
      <div className="sky-stars" aria-hidden="true">{STARS.map((s, i) => <i key={i} className={i % 4 ? '' : 'glim'} style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.r, height: s.r, animationDelay: `${(i % 7) * 0.6}s` }} />)}</div>
      <button type="button" className="icon-btn sky-close" aria-label="Close the night sky" onClick={close}><Icon name="close" /></button>
      <div className="sky-mid">
        {blocks && <Sky date={date} n={n} done={done} now={date === today ? min : null} />}
        <p className="muted" style={{ textAlign: 'center', maxWidth: 300, margin: '0 auto' }}>{!blocks ? '' : !n ? 'Every finished block lights a star.' : done === n ? 'All blocks done, so every star is lit.' : 'Every finished block lights more of it.'}</p>
      </div>
    </motion.div>
  );
}
