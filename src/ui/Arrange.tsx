import { useEffect, useRef } from 'react';
import { Reorder, useDragControls } from 'motion/react';
import { DAY_PARTS, dayOrder, movePart, type DayPart } from '../lib/day';
import { haptic } from '../lib/native';
import { useReduce } from '../hooks';
import { ENTER } from '../motion';
import { useApp } from '../store';
import { Icon } from './common';

/** The order of the parts of a day. It is one setting, so it holds on every day. Drag by the handle, or use the arrows. */
export function ArrangeSheet() {
  const saved = useApp((s) => s.settings.dayOrder), sky = useApp((s) => s.settings.sky), set = useApp((s) => s.setSetting);
  const order = dayOrder(saved);
  const name: Record<DayPart, string> = { sky: sky ? 'Night sky' : 'Day ring', now: 'Now and next', journal: 'Journal', blocks: 'Blocks', todos: 'To-dos', sleep: 'Sleep' };
  const list = useRef<HTMLUListElement>(null), pressed = useRef<{ part: DayPart; by: -1 | 1 } | null>(null);
  const move = (part: DayPart, by: -1 | 1) => {
    const next = movePart(order, part, by);
    if (next === order) return;
    haptic(); pressed.current = { part, by }; set('dayOrder', next);
    useApp.getState().announce(`${name[part]} is number ${next.indexOf(part) + 1} of ${next.length}`);
  };
  // The row moved in the page, so the arrow that was pressed gets the focus back; at the end of the list the other one does.
  useEffect(() => {
    const p = pressed.current; pressed.current = null;
    if (!p) return;
    const at = (by: number) => list.current?.querySelector<HTMLButtonElement>(`[data-move="${p.part}:${by}"]:not(:disabled)`);
    (at(p.by) ?? at(-p.by))?.focus({ preventScroll: true });
  }, [saved]);
  const usual = order.every((p, i) => p === DAY_PARTS[i]);
  return <>
    <p className="small muted">Drag a section by its handle, or use the arrows. Every day uses this order.</p>
    <Reorder.Group as="ul" axis="y" values={order} onReorder={(v: DayPart[]) => { haptic(); set('dayOrder', v); }} ref={list} className="arrange" aria-label="Sections, top to bottom">
      {order.map((p, i) => <Row key={p} part={p} name={name[p]} first={i === 0} last={i === order.length - 1} onMove={move} />)}
    </Reorder.Group>
    <button type="button" className="btn quiet" style={{ alignSelf: 'center' }} disabled={usual} onClick={() => { haptic(); set('dayOrder', [...DAY_PARTS]); }}>Back to the usual order</button>
  </>;
}
function Row({ part, name, first, last, onMove }: { part: DayPart; name: string; first: boolean; last: boolean; onMove: (p: DayPart, by: -1 | 1) => void }) {
  const drag = useDragControls(), reduce = useReduce();
  return (
    <Reorder.Item as="li" value={part} dragListener={false} dragControls={drag} transition={reduce ? { duration: 0 } : ENTER} whileDrag={reduce ? undefined : { scale: 1.02 }} className="card arrange-row">
      <span className="arrange-grip muted" data-grip={part} aria-hidden="true" onPointerDown={(e) => { e.preventDefault(); drag.start(e); }}><Icon name="grip" /></span>
      <span className="grow">{name}</span>
      <button type="button" className="icon-btn bare" data-move={`${part}:-1`} aria-label={`Move ${name} up`} disabled={first} onClick={() => onMove(part, -1)}><Icon name="up" /></button>
      <button type="button" className="icon-btn bare" data-move={`${part}:1`} aria-label={`Move ${name} down`} disabled={last} onClick={() => onMove(part, 1)}><Icon name="down" /></button>
    </Reorder.Item>
  );
}
