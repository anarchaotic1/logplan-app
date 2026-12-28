import { memo, useEffect, useRef } from 'react';
import type { Block, Todo } from '../lib/model';
import { fmtMin, type ISODate } from '../lib/dates';
import { blockClock, nowBlock } from '../lib/day';
import { justCompleted } from '../cache';
import { runLight, waveStrip } from '../fx';
import { haptic } from '../lib/native';
import { Roll } from './common';
import { useSpace } from '../look';

/** The day at a glance: one equal segment per block, in the order of the day. Filled = done, amber outline = on now, dashed = its time has passed.
 *  Finishing a block sends a small light to the one that comes next; finishing the last one makes the strip wave. */
export const Strip = memo(function Strip({ date, blocks, logged = 0, fresh, today, min, startHour, todos, onOpen }: { date: ISODate; todos: Todo[]; blocks: Block[]; /** How many things were logged beside the plan. */ logged?: number; fresh: boolean; today: ISODate; min: number; startHour: number; onOpen: (el: Element) => void }) {
  const isToday = date === today, n = blocks.length, done = blocks.filter((b) => b.done).length;
  const cur = isToday ? nowBlock(blocks, min, startHour) : undefined, clock = cur && blockClock(cur, min, startHour);
  const look = (b: Block) => {
    if (b.done) return 'done';
    if (!isToday) return date < today ? 'miss' : 'plan';
    const c = blockClock(b, min, startHour);
    return c.running ? 'live' : c.late ? 'miss' : 'plan';
  };
  const left = n - done, also = logged ? ` · ${logged} logged` : '';
  const state = !n ? 'Tap to plan' : !left ? 'All done' : !isToday ? `${left} ${date < today ? 'not done' : 'planned'}`
    : clock?.running ? `Now, until ${fmtMin((cur!.start + cur!.dur) % 1440)}` : clock && !clock.late ? `Next at ${fmtMin(cur!.start)}` : `${left} left`;

  // The light and the wave follow a block that was finished on screen. Reading a day, adding, importing or deleting blocks stays quiet.
  const segs = useRef<HTMLSpanElement>(null), prev = useRef<Block[] | null>(null);
  useEffect(() => {
    if (!fresh) return;
    const p = prev.current; prev.current = blocks;
    if (!p || !justCompleted(p, blocks)) return;
    const open = new Set(p.filter((b) => !b.done).map((b) => b.id)), just = blocks.findIndex((b) => b.done && open.has(b.id));
    if (blocks.every((b) => b.done)) { haptic('medium'); waveStrip(segs.current); return; }
    const next = isToday ? nowBlock(blocks, min, startHour) : undefined;
    if (next) runLight(segs.current, just, blocks.indexOf(next));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh, blocks]);

  // In space the day is a constellation: one star for each block and to-do.
  const sp = useSpace(), lit = sp ? [...blocks.map((b) => b.done), ...todos.map((t) => t.done)] : [];
  return (
    <button type="button" className="strip" onClick={(e) => onOpen(e.currentTarget)}>
      <span className="sr">{n ? `${done}/${n} blocks done. ${logged ? `${logged} logged. ` : ''}${state}.` : `Nothing planned yet. ${logged ? `${logged} logged. ` : ''}Tap to plan.`} Opens the hour-by-hour timeline.</span>
      {sp && lit.length > 0 ? <sp.Constellation done={lit.map(Number).join('')} cur={cur ? blocks.indexOf(cur) : -1} date={date} /> : <span className={`segs${n > 12 ? ' many' : ''}${n ? '' : ' none'}`} ref={segs} aria-hidden="true">{blocks.map((b) => <i key={b.id} className={look(b)} />)}</span>}
      <span className="strip-foot" aria-hidden="true">
        {lit.length ? <span className="strip-count"><Roll value={lit.filter(Boolean).length} /><span className="muted">/{lit.length}</span><small>stars lit{isToday ? ' today' : ''}</small></span>
          : n ? <span className="strip-count"><Roll value={done} /><span className="muted">/{n}</span><small>done{also}</small></span> : <span className="strip-count"><small style={{ margin: 0 }}>{logged ? `${logged} logged` : 'Nothing planned yet'}</small></span>}
        <span className={`small ${clock?.running ? 'warm' : 'muted'}`}>{state}</span>
      </span>
    </button>
  );
});
