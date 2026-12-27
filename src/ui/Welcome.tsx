/** The first card. It shows once, on a Today that has never held anything: tap a thing and it is a block in a free gap. */
import { useRef, useState } from 'react';
import { create } from 'zustand';
import { addDays, dayMin, type ISODate } from '../lib/dates';
import { db, kvGet, kvSet } from '../lib/db';
import type { Block } from '../lib/model';
import type { CalEvent } from '../lib/phonecal';
import { firstFree, offers, placeFor, plansTomorrow } from '../lib/welcome';
import { addBlock, remove } from '../data';
import { haptic, isNative } from '../lib/native';
import { useBackup } from '../backupctl';
import { useSync } from '../syncctl';
import { useNow } from '../hooks';
import { useApp } from '../store';

/** `date` is the day it plans, or null when there is nothing to welcome. `picks` are the blocks it made, by the name on the tile. */
interface W { date: ISODate | null; picks: { name: string; id: string; own?: boolean }[] }
export const useWelcome = create<W>(() => ({ date: null, picks: [] }));
/** Decided before the first frame, so that a person with entries never sees it, not even for a moment. */
export async function loadWelcome() {
  if ((await db.rec.count()) || (await kvGet('welcomed', false))) return;
  const { date, settings } = useApp.getState(), d = new Date(), min = d.getHours() * 60 + d.getMinutes(), late = plansTomorrow(min, settings.startHour);
  useWelcome.setState({ date: late && min >= settings.startHour * 60 ? addDays(date, 1) : date });
  if (useWelcome.getState().date !== date) useApp.setState({ date: useWelcome.getState().date! });
}
/** Whether the card is what this day shows now. A backup that came back, a sync that is on, or entries from anywhere else end it.
 *  'wait' is the moment in which the app still looks for such a backup. */
export function useWelcoming(date: ISODate, blocks: Block[], others: number): 'yes' | 'no' | 'wait' {
  const w = useWelcome(), sync = useSync((s) => s.connected), { offer, offerHidden, looked } = useBackup();
  if (w.date !== date || sync || (offer && !offerHidden) || others || !blocks.every((b) => w.picks.some((p) => p.id === b.id))) return 'no';
  return isNative && !looked ? 'wait' : 'yes';
}
const finish = async () => { useWelcome.setState({ date: null, picks: [] }); await kvSet('welcomed', true); };

export function Welcome({ date, blocks, events }: { date: ISODate; blocks: Block[]; events: CalEvent[] }) {
  const { today, min } = useNow(), { picks } = useWelcome(), startHour = useApp((s) => s.settings.startHour);
  const isToday = date === today, from = firstFree(isToday ? dayMin(min, startHour) : null);
  const [typing, setTyping] = useState(false), [text, setText] = useState(''), busy = useRef(false), had = useRef(offers(from)).current;
  const say = useApp.getState().say;
  const put = async (name: string, dur: number, at: number, cat: string, own = false) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const start = placeFor({ at, dur }, from, blocks, events);
      if (start == null) { say(`No free time left for ${name}.`); return; }
      haptic();
      const b = await addBlock(date, start, dur, { title: name, cat });
      useWelcome.setState((s) => ({ picks: [...s.picks, { name, id: b.id, own }] }));
    } finally { busy.current = false; }
  };
  const take = async (id: string) => { haptic(); useWelcome.setState((s) => ({ picks: s.picks.filter((p) => p.id !== id) })); await remove(id); };
  const live = picks.filter((p) => blocks.some((b) => b.id === p.id)), n = live.length;
  const tile = (key: string, name: string, on: boolean, tap: () => void) => <button type="button" key={key} className={`tile${on ? ' on' : ''}`} aria-pressed={on} onClick={tap}>{name}</button>;
  const own = () => { const t = text.trim(); if (!t) return; setText(''); setTyping(false); void put(t, 60, from, 'Life', true); };
  return <>
    <section className="card col first-card" aria-label="Welcome">
      <h2>What's on {isToday ? 'today' : 'tomorrow'}?</h2>
      <p className="muted">Tap to add. Change anything later.</p>
      <div className="tiles" role="group" aria-label="Things to add">
        {had.map((p) => { const at = live.find((x) => !x.own && x.name === p.name); return tile(p.id, p.name, !!at, () => void (at ? take(at.id) : put(p.name, p.dur, p.at, p.cat))); })}
        {live.filter((p) => p.own).map((p) => tile(p.id, p.name, true, () => void take(p.id)))}
        {tile('other', 'Other', typing, () => { haptic(); setTyping(!typing); })}
      </div>
      {typing && <form className="row" onSubmit={(e) => { e.preventDefault(); own(); }}>
        <input className="input grow" autoFocus aria-label="Something else" placeholder="Something else" maxLength={60} enterKeyHint="done" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn" disabled={!text.trim()}>Add</button>
      </form>}
      <div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className={`btn ${n ? 'primary grow' : 'quiet'}`} onClick={() => { haptic(n ? 'medium' : 'light'); void finish(); if (!n) useApp.setState({ date: today }); document.getElementById('main')?.scrollTo({ top: 0 }); say(!n ? 'Add things with the plus button, any time.' : isToday ? 'Tap a circle when a block is done.' : 'Tomorrow is ready.'); }}>{n ? "That's my day" : 'Not now'}</button></div>
    </section>
    {n === 0 && <button type="button" className="btn quiet muted" style={{ alignSelf: 'flex-start' }} onClick={() => useApp.getState().open('settings')}>New phone? Restore a backup</button>}
  </>;
}
