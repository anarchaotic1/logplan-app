/** Plain text search across everything the user logs by day. No ranking beyond "newest day first". */
import type { Block, Journal, Meal, Rec, Todo } from './model';
import type { ISODate } from './dates';

export interface Hit { id: string; date: ISODate; kind: 'block' | 'log' | 'todo' | 'meal' | 'intention'; text: string; time?: number; done?: boolean; /** A to-do without a day. */ undated?: boolean }

export function searchRecs(recs: Rec[], query: string, limit = 60): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const match = (s: string) => { const t = s.toLowerCase(); return words.every((w) => t.includes(w)); };
  /** The text to show for a match, or null. The cue (or a to-do's "when") is searched too, and shown only when it is what matched. */
  const shown = (text: string, extra?: string) => (match(text) ? text : extra && match(`${text} ${extra}`) ? [text, extra].filter(Boolean).join(' · ') : null);
  const hits: Hit[] = [];
  for (const r of recs) {
    if (r.deleted || !r.date) continue;
    if (r.type === 'block') { const b = r as Block; const text = shown([b.title, b.log].filter(Boolean).join(' — '), b.cue); if (text) hits.push({ id: b.id, date: b.date, kind: b.logged ? 'log' : 'block', text, time: b.start, done: b.done }); }
    else if (r.type === 'todo') { const t = r as Todo; const text = shown(t.text, t.when); if (text) hits.push({ id: t.id, date: t.date, kind: 'todo', text, time: t.time ?? undefined, done: t.done, ...(t.undated ? { undated: true } : {}) }); }
    else if (r.type === 'meal') { const m = r as Meal; if (match(`${m.name} ${m.tag}`)) hits.push({ id: m.id, date: m.date, kind: 'meal', text: m.name, time: m.time }); }
    else if (r.type === 'journal') { const j = r as Journal; if (j.intention && match(j.intention)) hits.push({ id: j.id, date: j.date, kind: 'intention', text: j.intention }); }
  }
  hits.sort((a, b) => (a.date === b.date ? (a.time ?? -1) - (b.time ?? -1) : a.date < b.date ? 1 : -1));
  return hits.slice(0, limit);
}
