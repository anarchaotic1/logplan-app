/** Home screen widgets: a picture of each one, drawn by the widget itself from today's entries, and the way to put it on the home screen. */
import { useEffect, useState } from 'react';
import { exactAlarms, haptic } from '../lib/native';
import { useApp } from '../store';
import { pinWidget, previewWidget, readWidgets, useWidgets, type WidgetKind } from '../widgetctl';
import { Icon, Seg } from './common';

const ABOUT: Record<WidgetKind, { name: string; text: string }> = {
  horizon: { name: 'Horizon', text: 'Where your day stands: blocks along the path of the sun, filled when done, amber for the one that is due. Tick it without opening the app.' },
  dial: { name: 'Day dial', text: 'How full your day is: 24 hours round a circle, noon at the top. A timer runs down the block that is on.' },
  habits: { name: 'Habits', text: 'Your first three habits with their days in a row. Tap one to keep it, and again to take it back.' },
  quick: { name: 'Quick add', text: 'A to-do, a block or a meal. Each opens its form, ready to type.' },
};
export function WidgetsSheet() {
  const [kind, setKind] = useState<WidgetKind>('horizon'), [pics, setPics] = useState<Partial<Record<WidgetKind, { image: string; width: number; height: number }>>>({}), [help, setHelp] = useState(false), [exact, setExact] = useState('unsupported');
  const { canPin, placed } = useWidgets(), look = useApp((s) => s.settings.look), locked = useApp((s) => s.settings.lock && !s.settings.lockWidgets);
  useEffect(() => { void readWidgets(); void exactAlarms().then(setExact); }, []);
  useEffect(() => { let off = false; void previewWidget(kind, kind === 'dial' || kind === 'quick' ? 170 : 340).then((p) => { if (p && !off) setPics((c) => ({ ...c, [kind]: p })); }); return () => { off = true; }; }, [kind, look]);
  const p = pics[kind], n = placed[kind] ?? 0;
  const add = async () => { haptic(); if (!canPin || !(await pinWidget(kind))) setHelp(true); };
  return <>
    <div className="wid-pre">{p && <img key={kind} className="in-fade" src={p.image} alt={`${ABOUT[kind].name} widget, as it looks now`} width={p.width} height={p.height} />}</div>
    <Seg label="Widget" value={kind} onChange={(k) => { setKind(k); setHelp(false); }} options={(Object.keys(ABOUT) as WidgetKind[]).map((v) => ({ v, l: ABOUT[v].name }))} />
    <p className="small muted" style={{ minHeight: '5.6em' }}>{ABOUT[kind].text}{n > 0 && ` On your home screen now${n > 1 ? `, ${n} times` : ''}.`}</p>
    <button type="button" className="btn primary block" onClick={() => void add()}><Icon name="widget" size={18} />Add to home screen</button>
    {help && <p className="small" role="status">Your home screen did not take it from here. Hold an empty spot on the home screen, choose Widgets, then Log/Plan.</p>}
    {exact === 'denied' && <><p className="small muted">Widgets can be some minutes behind, because Android's "Alarms & reminders" setting is off for Log/Plan.</p>
      <button type="button" className="btn block" onClick={async () => setExact(await exactAlarms(true))}>Keep widgets on time</button></>}
    {locked && <p className="small muted">Because the app lock is on, widgets show no entries. You can change that in Settings, under Privacy.</p>}
  </>;
}
