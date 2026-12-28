/** The hour view as numbers. Every card keeps a line of its own for its name and its time. Where two things meet, the later one is set in under
 *  the name of the earlier one, and an hour with a lot in it grows until everything has its place. Minutes are minutes of the logical day. */

export type Kind = 'block' | 'event' | 'timer' | 'log' | 'ghost';
export interface HourItem { id: string; k: Kind; s: number; l: number; title: string; when: string }
export type Cell<T extends HourItem = HourItem> = T & {
  /** Where it is drawn from and to, in minutes; a hair apart when two start together. */ at: number; end: number;
  /** How far it is set in, and the place from the left. */ lane: number; x: number;
  /** Name and time share one line. */ one: boolean; lines: number;
  /** From the top, its height, and the part of it that no other card covers. */ top: number; h: number; room: number; need: number;
};
export interface TimeMap { y(min: number): number; min(y: number): number }
export interface HourOptions {
  /** The width of the cards and their hours together. */ w: number; from: number; to: number;
  /** Pixels for an hour that nothing crowds. */ hour: number;
  /** The size of the text next to its usual 16 px. */ scale?: number;
  /** The grips show, so a logged card has less room for its name. */ edit?: boolean;
  /** Width of a text in pixels. */ measure(text: string, bold: boolean): number;
}
export const GUTTER = 54, INSET = 14, SPACE = 3;
const ORDER: Record<Kind, number> = { block: 0, event: 1, timer: 2, log: 3, ghost: 4 };

const wrap = (text: string, w: number, measure: HourOptions['measure']) => {
  let n = 1, line = '';
  for (const p of text.split(/\s+/)) { const next = line ? `${line} ${p}` : p; if (line && measure(next, true) > w) { n++; line = p; } else line = next; }
  return Math.min(3, n + (measure(line, true) > w ? 1 : 0));
};
function mapOf(pts: number[], ys: number[]): TimeMap {
  const at = (list: number[], v: number) => { let i = list.length - 2; while (i > 0 && list[i] > v) i--; return i; };
  return {
    y: (m) => { const i = at(pts, m); return ys[i] + ((m - pts[i]) / (pts[i + 1] - pts[i])) * (ys[i + 1] - ys[i]); },
    min: (y) => { const i = at(ys, y); return pts[i] + ((y - ys[i]) / (ys[i + 1] - ys[i] || 1)) * (pts[i + 1] - pts[i]); },
  };
}
export function layoutHours<T extends HourItem>(items: T[], o: HourOptions): { cells: Cell<T>[]; map: TimeMap; height: number } {
  const { w, from, to, hour, measure } = o, k = o.scale ?? 1, line = 20 * k, time = 18 * k, least = Math.max(48, 32 + 16 * k);
  const cells = items.filter((x) => x.s < to && x.s + Math.max(x.l, 1) > from).sort((a, b) => a.s - b.s || ORDER[a.k] - ORDER[b.k] || b.l - a.l).map((x) => ({ ...x }) as Cell<T>);
  const marks: number[] = [];
  for (let h = from; h <= to; h += 60) marks.push(h);
  cells.forEach((x, i) => {
    const p = cells[i - 1], s = Math.max(from, x.s);
    x.at = p && p.at >= s ? p.at + 0.01 : s;
    x.end = Math.min(to, Math.max(x.s + x.l, x.at + 0.01));
    if (x.end <= x.at) x.at = x.end - 0.01; // the last minute of what is shown
    const on = cells.slice(0, i).filter((y) => y.end > x.at);
    x.lane = Math.min(5, on.length ? Math.max(...on.map((y) => y.lane)) + 1 : 0);
    x.x = GUTTER + x.lane * INSET;
    const free = w - x.x - (x.k === 'block' ? 60 : x.k === 'event' ? 56 : o.edit && x.k === 'log' ? 62 : 26);
    x.lines = wrap(x.title, free, measure);
    const full = 16 + x.lines * line + time;
    x.one = x.k === 'ghost' || (measure(x.title, true) + measure(x.when, false) + 16 <= free && ((x.end - x.at) / 60) * hour - SPACE < full);
    x.need = x.one ? least : Math.max(least, full);
    marks.push(x.at, x.end);
  });
  // The part of a card above the next one has to hold its name.
  const until = cells.map((x, i) => { const n = cells[i + 1]; return n && n.at < x.end ? n.at : x.end; });
  const pts = [...new Set(marks)].sort((a, b) => a - b), size = pts.slice(1).map((p, i) => ((p - pts[i]) / 60) * hour);
  for (const i of cells.map((_, n) => n).sort((a, b) => until[a] - until[b] || cells[b].at - cells[a].at)) {
    const x = cells[i], a = pts.indexOf(x.at), b = pts.indexOf(until[i]);
    let sum = 0;
    for (let j = a; j < b; j++) sum += size[j];
    const more = x.need + SPACE - sum;
    if (more > 0) for (let j = a; j < b; j++) size[j] += (more * (pts[j + 1] - pts[j])) / (until[i] - x.at);
  }
  const ys = [0];
  size.forEach((v, i) => ys.push(ys[i] + v));
  const map = mapOf(pts, ys);
  cells.forEach((x, i) => { x.top = map.y(x.at) + 1; x.h = map.y(x.end) - map.y(x.at) - SPACE; x.room = map.y(until[i]) - map.y(x.at) - SPACE; });
  return { cells, map, height: ys[ys.length - 1] };
}
