import { useEffect, useRef, useState } from 'react';
import type { Block } from '../lib/model';
import { fmtMin } from '../lib/dates';
import { nth, useFirstVisit } from '../motion';
import { Roll } from './common';

const R = 108, C = 2 * Math.PI * R, CX = 130;
/** The day as a 24-hour ring: one arc per block (thick and bright with a glow = done, thin and translucent = planned) and a marker for now.
 *  On the first visit after a start the arcs fade in one after another; later they are simply there. The marker moves once a minute. */
export function Ring({ blocks, fresh, now, onOpen, caption }: { blocks: Block[]; fresh: boolean; now: number | null; onOpen: (el: Element) => void; caption?: string }) {
  const first = useFirstVisit('ring', true, 900);
  const planned = blocks.filter((b) => b.title.trim() || b.log.trim());
  const done = planned.filter((b) => b.done).length;
  const shown = caption ?? (now != null ? fmtMin(now) : '');
  // Blocks that go from open to done while the day is on screen "ignite"; a day that is only being read does not.
  const seen = useRef<Map<string, boolean> | null>(null);
  const [lit, setLit] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!fresh) return;
    const p = seen.current; seen.current = new Map(blocks.map((b) => [b.id, b.done]));
    const now = p ? blocks.filter((b) => b.done && p.get(b.id) === false).map((b) => b.id) : [];
    if (now.length) setLit(new Set(now));
  }, [fresh, blocks]);
  // The spoken name repeats the visible text, then says what the control does.
  const text = planned.length ? `${done}/${planned.length} blocks done` : '0 tap to plan the day';
  return (
    <button type="button" className={`ring-wrap${first ? ' first' : ''}`} onClick={(e) => onOpen(e.currentTarget)}>
      <span className="sr">{`${shown} ${text}. Opens the hour-by-hour timeline.`.trim()}</span>
      <svg width="260" height="260" viewBox="0 0 260 260" aria-hidden="true" style={{ display: 'block' }}>
        <circle cx={CX} cy={CX} r={R} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="10" />
        {now != null && <circle cx={CX} cy={CX} r={R} fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" strokeDasharray={`${(now / 1440) * C} ${C}`} transform={`rotate(-90 ${CX} ${CX})`} />}
        {planned.map((b) => {
          const start = Math.max(0, b.start), end = Math.min(1440, b.start + b.dur);
          const len = ((end - start) / 1440) * C;
          const round = len > 14;
          const dash = `${Math.max(1, round ? len - 10 : len)} ${C}`;
          const rot = (start / 1440) * 360 - 90 + (round ? (5 / C) * 360 : 0);
          const fire = lit.has(b.id);
          return (
            <g key={b.id} className="arc-in" style={nth(Math.floor(start / 240))}>
              {b.done && <circle className={`arc-glow${fire ? ' ignite' : ''}`} cx={CX} cy={CX} r={R} fill="none" stroke="var(--accent)" strokeWidth="20" strokeLinecap={round ? 'round' : 'butt'} strokeDasharray={dash} transform={`rotate(${rot} ${CX} ${CX})`} />}
              <circle className="arc" cx={CX} cy={CX} r={R} fill="none" stroke="var(--accent)" strokeWidth={b.done ? 10 : 5} strokeLinecap={round ? 'round' : 'butt'} strokeDasharray={dash}
                transform={`rotate(${rot} ${CX} ${CX})`} style={{ strokeOpacity: b.done ? 1 : 0.34 }} />
            </g>
          );
        })}
        <g fontFamily="Space Mono, monospace" fontSize="12" fill="var(--muted)" textAnchor="middle">
          <text x="130" y="14">00</text><text x="247" y="135">06</text><text x="130" y="256">12</text><text x="13" y="135">18</text>
        </g>
      </svg>
      {now != null && (
        <div aria-hidden="true" className="ring-now" style={{ transform: `rotate(${(now / 1440) * 360}deg)` }}>
          <span className="comet" />
          <span style={{ position: 'absolute', left: '50%', top: 9, width: 26, height: 26, marginLeft: -13, borderRadius: '50%', border: '1px solid rgba(255,255,255,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'radial-gradient(circle, rgba(255,255,255,.5), transparent 70%)' }}>
            <span style={{ width: 14, height: 14, borderRadius: '50%', background: '#fff' }} />
          </span>
        </div>
      )}
      <span className="ring-center" aria-hidden="true">
        <span className="mono muted tiny" style={{ letterSpacing: '.12em' }}>{shown}</span>
        {planned.length
          ? <span className="big-num"><Roll value={done} /><span className="muted" style={{ fontWeight: 400 }}>/{planned.length}</span></span>
          : <span className="big-num muted" style={{ fontWeight: 400 }}>0</span>}
        <span className="muted small">{planned.length ? 'blocks done' : 'tap to plan the day'}</span>
      </span>
    </button>
  );
}
export function MiniRing({ value, size = 30, label }: { value: number; size?: number; label?: string }) {
  const r = 11, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} style={{ flex: 'none' }}>
      <circle cx="15" cy="15" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="3.5" />
      <circle cx="15" cy="15" r={r} fill="none" stroke="var(--accent)" strokeWidth="3.5" strokeLinecap="round" transform="rotate(-90 15 15)"
        strokeDasharray={c} style={{ strokeDashoffset: c * (1 - Math.max(0, Math.min(1, value))), transition: 'stroke-dashoffset var(--draw)', opacity: value > 0 ? 1 : 0 }} />
    </svg>
  );
}
