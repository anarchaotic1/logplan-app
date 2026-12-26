import { useEffect, useRef, type PointerEvent as RPointerEvent } from 'react';
import { DAY_PARTS, dayOrder, movePart, type DayPart } from '../lib/day';
import { haptic } from '../lib/native';
import { waapi } from '../motion';
import { reducedNow, useApp } from '../store';
import { Icon, useGlide } from './common';

const GAP = 8; // between the rows, as in styles.css
/** The order of the parts of a day. It is one setting, so it holds on every day. Drag by the handle, or use the arrows. */
export function ArrangeSheet() {
  const saved = useApp((s) => s.settings.dayOrder), sky = useApp((s) => s.settings.sky), set = useApp((s) => s.setSetting);
  const order = dayOrder(saved), now = useRef(order);
  now.current = order;
  const name: Record<DayPart, string> = { sky: sky ? 'Night sky' : 'Day ring', now: 'Now and next', journal: 'Journal', blocks: 'Blocks', todos: 'To-dos', sleep: 'Sleep' };
  const list = useGlide(order.join(), 'arrange');
  const say = (part: DayPart, to: DayPart[]) => useApp.getState().announce(`${name[part]} is number ${to.indexOf(part) + 1} of ${to.length}`);

  const pressed = useRef<{ part: DayPart; by: -1 | 1 } | null>(null);
  const move = (part: DayPart, by: -1 | 1) => {
    const next = movePart(order, part, by);
    if (next === order) return;
    haptic(); pressed.current = { part, by }; set('dayOrder', next); say(part, next);
  };
  // The row moved in the page, so the arrow that was pressed gets the focus back; at the end of the list the other one does.
  useEffect(() => {
    const p = pressed.current; pressed.current = null;
    if (!p) return;
    const at = (by: number) => list.current?.querySelector<HTMLButtonElement>(`[data-move="${p.part}:${by}"]:not(:disabled)`);
    (at(p.by) ?? at(-p.by))?.focus({ preventScroll: true });
  }, [saved, list]);

  // A dragged row follows the finger, and the others glide out of its way as soon as it is past the middle of one.
  // The listeners are on the window, because the row itself changes its place in the page while it is held.
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const grab = (part: DayPart, e: RPointerEvent<HTMLElement>) => {
    const row = e.currentTarget.closest<HTMLElement>('.arrange-row');
    if (e.button || !row || stop.current) return;
    e.preventDefault();
    const id = e.pointerId, y0 = e.clientY, step = row.offsetHeight + GAP, from = now.current.indexOf(part);
    let at = from;
    row.dataset.held = ''; haptic();
    const drag = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const dy = ev.clientY - y0, to = Math.max(0, Math.min(now.current.length - 1, Math.round(from + dy / step)));
      if (to !== at) {
        const next = now.current.filter((p) => p !== part);
        next.splice(to, 0, part);
        at = to; now.current = next; haptic(); set('dayOrder', next);
      }
      row.style.transform = `translateY(${dy - (at - from) * step}px)`;
    };
    const end = () => {
      window.removeEventListener('pointermove', drag); window.removeEventListener('pointerup', drop); window.removeEventListener('pointercancel', drop);
      stop.current = null; delete row.dataset.held;
      const t = row.style.transform; row.style.transform = '';
      if (t && !reducedNow()) row.animate([{ transform: t }, { transform: 'none' }], waapi('fling'));
    };
    const drop = (ev: PointerEvent) => { if (ev.pointerId !== id) return; end(); if (at !== from) say(part, now.current); };
    window.addEventListener('pointermove', drag); window.addEventListener('pointerup', drop); window.addEventListener('pointercancel', drop);
    stop.current = end;
  };
  return <>
    <p className="small muted">Drag a section by its handle, or use the arrows. Every day uses this order.</p>
    <div className="arrange" role="list" aria-label="Sections, top to bottom" ref={list}>
      {order.map((p, i) => (
        <div key={p} data-k={p} role="listitem" className="card arrange-row">
          <span className="arrange-grip muted" data-grip={p} aria-hidden="true" onPointerDown={(e) => grab(p, e)}><Icon name="grip" /></span>
          <span className="grow">{name[p]}</span>
          <button type="button" className="icon-btn bare" data-move={`${p}:-1`} aria-label={`Move ${name[p]} up`} disabled={i === 0} onClick={() => move(p, -1)}><Icon name="up" /></button>
          <button type="button" className="icon-btn bare" data-move={`${p}:1`} aria-label={`Move ${name[p]} down`} disabled={i === order.length - 1} onClick={() => move(p, 1)}><Icon name="down" /></button>
        </div>
      ))}
    </div>
    <button type="button" className="btn quiet" style={{ alignSelf: 'center' }} disabled={order.every((p, i) => p === DAY_PARTS[i])} onClick={() => { haptic(); set('dayOrder', [...DAY_PARTS]); }}>Back to the usual order</button>
  </>;
}
