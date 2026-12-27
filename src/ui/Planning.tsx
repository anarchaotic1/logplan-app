import { useState } from 'react';
import { daysBetween, DOW, fmtMin } from '../lib/dates';
import type { Countdown, Recurring, Template } from '../lib/model';
import { useLiveAt, useNow } from '../hooks';
import { useApp } from '../store';
import { loadSetup } from '../queries';
import { saveDayAsTemplate } from '../data';
import { applyTemplateNow, removeWithUndo, sayUndo, stopRepeatingNow } from './act';
import { Icon } from './common';
import { longDate } from './Day';

/** Things that shape future days (in Calendar, Setup, until 2.5.2). Settings lists them, and each opens a page of its own in the same sheet. */
export const PLANNING = { countdowns: 'Countdowns', templates: 'Day templates', repeating: 'Repeating blocks and to-dos', day: 'Day and categories' } as const;
export type PlanPart = keyof typeof PLANNING;
const go = (kind: string, props?: unknown) => useApp.getState().go(kind, props);
const count = (n: number, one: string, none: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : none);

export function PlanningList() {
  const { today } = useNow();
  const s = useApp((x) => x.settings);
  const d = useLiveAt('setup', '', loadSetup).value;
  const ahead = d?.countdowns.filter((c) => c.target >= today).length;
  const note: Record<PlanPart, string> = {
    countdowns: d ? `${ahead || 'None'} coming up` : '',
    templates: d ? count(d.templates.length, 'template', 'None saved') : '',
    repeating: d ? count(d.rules.length, 'item', 'Nothing repeats') : '',
    day: `Starts at ${String(s.startHour).padStart(2, '0')}:00 · ${s.cats.length} categor${s.cats.length === 1 ? 'y' : 'ies'}`,
  };
  return (
    <section className="col" aria-label="Planning" style={{ gap: 8 }}><h3 className="label">Planning</h3>
      <div className="card tight sep" style={{ paddingLeft: 12 }}>{(Object.keys(PLANNING) as PlanPart[]).map((p) => (
        <button type="button" key={p} className="row between" style={{ width: '100%', minHeight: 60, padding: '6px 0' }} onClick={() => go('planning', { part: p })}>
          <span className="col grow" style={{ gap: 0 }}><span>{PLANNING[p]}</span><span className="small muted">{note[p] || '\u00a0'}</span></span><Icon name="right" size={18} />
        </button>))}</div>
    </section>
  );
}

export function PlanningSheet({ part }: { part: PlanPart }) {
  const d = useLiveAt('setup', '', loadSetup).value;
  if (!d) return null;
  return <div className="col in-fade" style={{ gap: 14 }}>{part === 'countdowns' ? <Countdowns countdowns={d.countdowns} /> : part === 'templates' ? <Templates templates={d.templates} /> : part === 'repeating' ? <Repeating rules={d.rules} /> : <DayAndCategories />}</div>;
}
function Countdowns({ countdowns }: { countdowns: Countdown[] }) {
  const { today } = useNow();
  return (
    <section className="col" style={{ gap: 8 }} aria-label="Countdowns">
      {countdowns.length === 0 && <p className="empty">Exams, deadlines, trips. They show on the calendar and on the days before.</p>}
      {countdowns.length > 0 && <div className="card tight sep" style={{ paddingLeft: 12 }}>{countdowns.map((c) => { const n = daysBetween(today, c.target); return (
        <button type="button" key={c.id} className="row between" style={{ width: '100%', minHeight: 52 }} onClick={() => go('countdown', { id: c.id })}>
          <span style={{ overflowWrap: 'anywhere' }}><span className="sr">Edit countdown </span>{c.label}</span><span className={`mono small ${n >= 0 && n <= 7 ? 'accent' : 'muted'}`} style={{ whiteSpace: 'nowrap' }}>{n > 0 ? `${n} days` : n === 0 ? 'today' : `${-n}d ago`}</span></button>); })}</div>}
      <button type="button" className="btn block" onClick={() => go('countdown')}><Icon name="plus" size={16} />Add countdown</button>
    </section>
  );
}
function Templates({ templates }: { templates: Template[] }) {
  const { today } = useNow();
  const say = useApp((s) => s.say), date = useApp((s) => s.date);
  const [tname, setTname] = useState('');
  const label = date === today ? 'today' : longDate(date);
  return (
    <section className="col" style={{ gap: 8 }} aria-label="Day templates">
      <p className="small muted">Save the blocks of a day, then put them on another day with one tap.</p>
      <form className="row" onSubmit={async (e) => { e.preventDefault(); const name = tname.trim(); if (!name) return; const n = await saveDayAsTemplate(name, date); if (n) { setTname(''); say(`Saved "${name}" with ${n} blocks.`); } else say(`${label === 'today' ? 'Today' : label} has no blocks to save.`); }}>
        <input className="input grow" aria-label={`Name for a template made from the blocks of ${label}`} placeholder={`Save ${label} as…`} value={tname} onChange={(e) => setTname(e.target.value)} />
        <button type="submit" className="btn" disabled={!tname.trim()}>Save</button>
      </form>
      {templates.length > 0 && <div className="card tight sep" style={{ paddingLeft: 12 }}>{templates.map((t) => (
        <div key={t.id} className="row" style={{ minHeight: 56, gap: 6 }}>
          <span className="col grow" style={{ gap: 0 }}><span>{t.name}</span><span className="small muted clip">{t.blocks.length} blocks · {t.blocks.slice(0, 3).map((b) => `${fmtMin(b.start)} ${b.title}`).join(', ')}</span></span>
          <button type="button" className="chip plain" aria-label={`Apply template ${t.name} to ${label}`} onClick={() => void applyTemplateNow(t, date, label)}>Apply</button>
          <button type="button" className="icon-btn bare" aria-label={`Delete template ${t.name}`} onClick={() => void removeWithUndo(t, 'Template')}><Icon name="trash" size={18} /></button>
        </div>))}</div>}
    </section>
  );
}
function Repeating({ rules }: { rules: Recurring[] }) {
  const { today } = useNow();
  return (
    <section className="col" style={{ gap: 8 }} aria-label="Repeating">
      {rules.length === 0 && <p className="empty">Open a block or a to-do and choose "Repeat" to make it recur.</p>}
      {rules.length > 0 && <div className="card tight sep" style={{ paddingLeft: 12 }}>{rules.map((r) => (
        <div key={r.id} className="row" style={{ minHeight: 56 }}>
          <span className="col grow" style={{ gap: 0 }}><span>{r.title || 'Untitled'}</span><span className="small muted">{r.kind === 'todo' ? 'To-do' : 'Block'} · {r.start != null ? `${fmtMin(r.start)} · ` : ''}{[...r.days].sort().map((d) => DOW[d]).join(' ')}</span></span>
          <button type="button" className="icon-btn bare" aria-label={`Stop repeating ${r.title}`} onClick={() => void stopRepeatingNow(r, today)}><Icon name="trash" size={18} /></button>
        </div>))}</div>}
    </section>
  );
}
function DayAndCategories() {
  const s = useApp((x) => x.settings), set = useApp((x) => x.setSetting);
  const [cat, setCat] = useState('');
  return (
    <section className="col" style={{ gap: 8 }} aria-label="Day and categories">
      <label className="field"><span>Day starts at</span><select className="input" value={s.startHour} onChange={(e) => set('startHour', +e.target.value)}>{[0, 1, 2, 3, 4, 5, 6].map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select></label>
      <p className="small muted">Before this hour, the app still treats the previous date as today. The timeline always shows 00 to 24.</p>
      <ul className="chips" aria-label="Block categories" style={{ listStyle: 'none', margin: 0, padding: 0 }}>{s.cats.map((c) => (
        <li key={c}><button type="button" className="chip plain" aria-label={`Remove category ${c}`} onClick={() => { const all = s.cats; set('cats', all.filter((x) => x !== c)); sayUndo(`Category ${c} removed.`, async () => set('cats', all)); }}>{c}<Icon name="close" size={14} /></button></li>))}</ul>
      <form className="row" onSubmit={(e) => { e.preventDefault(); const c = cat.trim(); if (c && !s.cats.includes(c)) set('cats', [...s.cats, c]); setCat(''); }}>
        <input className="input grow" aria-label="New category" placeholder="New category" value={cat} maxLength={20} onChange={(e) => setCat(e.target.value)} />
        <button type="submit" className="btn" disabled={!cat.trim()}>Add</button>
      </form>
      <p className="small muted">Removing a category does not change blocks that already use it.</p>
    </section>
  );
}
