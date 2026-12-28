/** What finishing something looks like. Saved at the tap; only the picture takes its time, and every row runs on its own, so the next one can
 *  be ticked at once. Light runs round the circle while it fills, the tick is drawn, and a comet crosses the words out. With reduced motion
 *  a still highlight stands in for all of it. Transforms, opacity and small paints only, on top of the page, and none of it takes taps. */
import { create } from 'zustand';
import { reducedNow } from './store';
import { FALLBACK } from './motion';
import { haptic, type Feel } from './lib/native';

/** Finished items that keep their place until their finish has played: a to-do sinks to the end of its list, and a block leaves the Now card, only then. */
export const useHeld = create<{ rows: ReadonlySet<string>; now: string | null }>(() => ({ rows: new Set(), now: null }));
function hold(id: string, ms: number) {
  useHeld.setState((s) => ({ rows: new Set(s.rows).add(id) }));
  setTimeout(() => letGo(id), ms);
}
export function letGo(id: string) { useHeld.setState((s) => { if (!s.rows.has(id) && s.now !== id) return s; const rows = new Set(s.rows); rows.delete(id); return { rows, now: s.now === id ? null : s.now }; }); }

/** Everything one finish has started, so that tapping the same thing again ends it cleanly. */
interface Bag { a<T extends Animation | null | undefined>(x: T): T; t(f: () => void, ms: number): void; e<T extends Element>(x: T): T; f(x: () => void): void }
const bags = new Map<string, () => void>();
const drop = (key: string) => { bags.get(key)?.(); bags.delete(key); };
function bag(key: string): Bag {
  drop(key);
  const A: Animation[] = [], T: ReturnType<typeof setTimeout>[] = [], F: (() => void)[] = [];
  bags.set(key, () => { A.forEach((x) => x.cancel()); T.forEach(clearTimeout); F.forEach((x) => x()); });
  return { a: (x) => { if (x) A.push(x); return x; }, t: (f, ms) => { T.push(setTimeout(f, ms)); }, e: (x) => { F.push(() => x.remove()); return x; }, f: (x) => { F.push(x); } };
}
const go = (e: Element | null | undefined, frames: Keyframe[], ms: number, o: KeyframeAnimationOptions = {}) => e?.animate(frames, { duration: ms, fill: 'backwards', easing: FALLBACK, ...o });
const sample = (f: (t: number) => Keyframe, n: number) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const make = (cls: string, html = '', tag = 'span') => { const e = document.createElement(tag); e.className = cls; e.setAttribute('aria-hidden', 'true'); e.innerHTML = html; return e; };
const mid = (e: Element, root: Element) => { const r = e.getBoundingClientRect(), R = root.getBoundingClientRect(); return [r.left - R.left + r.width / 2, r.top - R.top + r.height / 2] as const; };

const WAVE = '<path d="M0 5Q18-1 36 5T72 5T108 5T144 5V10H0Z"/>', svg = (cls: string) => `<svg ${cls} viewBox="0 0 144 10" preserveAspectRatio="none">${WAVE}</svg>`;
const RISE = 'cubic-bezier(.45,.05,.35,1)';
/** Liquid that fills a circle from below. */
function pour(box: Element, ms: number, b: Bag) {
  const l = b.e(make('fx-liq', `<b>${svg('')}</b>`)); box.append(l);
  b.a(go(l.firstElementChild, [{ transform: 'translateY(114%)' }, { transform: 'none' }], ms, { easing: RISE, fill: 'both' }));
  b.a(go(l.querySelector('svg'), [{ transform: 'none' }, { transform: 'translateX(-50%)' }], ms * 1.25, { easing: 'linear' }));
  return l;
}
/** A light that runs once round a circle, with a tail. */
function orbit(box: Element, ms: number, b: Bag) {
  const r = b.e(make('fx-orbit')); box.append(r);
  const a = b.a(go(r, [{ transform: 'rotate(-90deg)', opacity: 0 }, { opacity: 1, offset: 0.12 }, { transform: 'rotate(255deg)', opacity: 1, offset: 0.9 }, { transform: 'rotate(290deg)', opacity: 0 }], ms, { fill: 'both', easing: 'cubic-bezier(.45,.05,.45,1)' }));
  a!.onfinish = () => r.remove();
}
const ink = (mk: Element | null | undefined, ms: number, delay: number, b: Bag) => b.a(go(mk, [{ clipPath: 'inset(-30% 102% -20% -20%)' }, { clipPath: 'inset(-30% -30% -20% -20%)' }], ms, { delay, easing: 'cubic-bezier(.5,.1,.3,1)' }));
/** Light that catches the end of a line: a thin streak, a short cross and a soft halo, gone in half a second. */
function glint(root: Element, x: number, y: number, b: Bag) {
  const g = b.e(make('fx-glint', '<i class="g"></i><i class="h"></i><i class="v"></i>')); g.style.transform = `translate(${x}px,${y}px)`; root.append(g);
  const [c, h, v] = g.children;
  b.a(go(c, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(.8)', opacity: 0.9, offset: 0.3 }, { transform: 'scale(1.15)', opacity: 0 }], 620, { fill: 'both' }))!.onfinish = () => g.remove();
  b.a(go(h, [{ transform: 'scale(.1,1)', opacity: 0 }, { transform: 'scale(1.1,1)', opacity: 1, offset: 0.28 }, { transform: 'scale(1.7,.2)', opacity: 0 }], 560, { fill: 'both' }));
  b.a(go(v, [{ transform: 'scale(1,.1)', opacity: 0 }, { transform: 'scale(1,.62)', opacity: 1, offset: 0.28 }, { transform: 'scale(.3,.1)', opacity: 0 }], 480, { fill: 'both' }));
}
/** A thin ring that widens around a circle and fades. */
function bloom(root: Element, x: number, y: number, size: number, b: Bag) {
  const g = b.e(make('fx-glint fx-bloom', '<i></i><i></i>')), z = size / 100; g.style.transform = `translate(${x}px,${y}px)`; root.append(g);
  b.a(go(g.children[0], [{ transform: `scale(${0.9 * z})`, opacity: 0 }, { transform: `scale(${1.15 * z})`, opacity: 0.5, offset: 0.25 }, { transform: `scale(${1.5 * z})`, opacity: 0 }], 560, { fill: 'both' }))!.onfinish = () => g.remove();
  b.a(go(g.children[1], [{ transform: `scale(${0.95 * z})`, opacity: 0.9 }, { transform: `scale(${1.55 * z})`, opacity: 0 }], 520, { fill: 'both' }));
}
const beats = (b: Bag, list: [number, Feel][]) => list.forEach(([t, f]) => (t ? b.t(() => haptic(f), t) : haptic(f)));
/** Reduced motion: the circle lights up and fades, in place. */
const still = (el: Element) => { el.classList.remove('flash'); void (el as HTMLElement).offsetWidth; el.classList.add('flash'); };

/** The row of an item, if it is on the page. */
const rowOf = (id: string) => document.querySelector<HTMLElement>(`:is(.swipe,.tl-block)[data-k="${CSS.escape(id)}"]`);
export const FINISH_MS = 1300;
/** A block or a to-do was finished: `el` is the check that was tapped, or null when something else (the Now card) did it. */
export function finish(id: string, el: Element | null | undefined, feel = true) {
  if (typeof document === 'undefined') return;
  const row = rowOf(id), check = el?.classList.contains('check') ? el : row?.querySelector('.check');
  if (reducedNow()) { drop(id); haptic('success'); if (check) still(check); return; }
  const b = bag(id);
  if (feel) beats(b, [[0, 'light'], [560, 'medium'], [1130, 'success']]);
  hold(id, FINISH_MS); b.f(() => letGo(id));
  const box = check?.querySelector<HTMLElement>('.box');
  if (!check || !box) return;
  // 1. a spark runs round the circle while it fills
  box.dataset.hold = ''; b.f(() => { delete box.dataset.hold; });
  const l = pour(box, 540, b);
  orbit(box, 600, b);
  b.a(go(box, [{ transform: 'none' }, { transform: 'scale(.88)', offset: 0.12 }, { transform: 'scale(.95)', offset: 0.52 }, { transform: 'scale(1.2)', offset: 0.66 }, { transform: 'scale(.97)', offset: 0.84 }, { transform: 'none' }], 960, { easing: 'ease-out' }))!.onfinish = () => { delete box.dataset.hold; l.remove(); };
  // 2. the tick is drawn, and the spark leaves from its end
  ink(box.querySelector('.mk'), 280, 500, b);
  const fg = check.closest<HTMLElement>('.swipe-fg,.tl-hd'), tx = fg?.querySelector<HTMLElement>('.tx');
  if (!fg || !tx || !row) return;
  row.dataset.fx = ''; b.f(() => { delete row.dataset.fx; }); b.t(() => { delete row.dataset.fx; }, 1800);
  // 3. it shoots out level with the words, straight through them. The words cool down right behind it.
  const R = fg.getBoundingClientRect(), rects = [...tx.getClientRects()].filter((r) => r.width > 1), [cx] = mid(box, fg);
  if (!rects.length) return;
  const at = rects.map((r) => ({ l: r.left - R.left, r: r.right - R.left, y: r.top - R.top + (r.height - 1.5) * 0.56 + 0.75 }));
  const x0 = at[0].l - cx > 60 ? at[0].l - 12 : cx + 16, runs = at.map((r, i) => ({ a: i ? r.l : x0, b: r.r, y: r.y })), all = runs.reduce((s, r) => s + r.b - r.a, 0), lead = at[0].l - x0;
  const ease = (u: number) => (u < 0.5 ? 4 * u * u * u * 0.55 + u * 0.45 : 1 - (4 * Math.pow(1 - u, 3) * 0.55 + (1 - u) * 0.45)), n = 36, ms = 560, end = at[at.length - 1];
  let from = 0;
  for (const r of runs) {
    const w = r.b - r.a, f0 = from, s = b.e(make('fx-comet')); from += w; fg.append(s);
    b.a(go(s, sample((u) => { const d = ease(u) * all - f0, g = Math.max(0, Math.min(w, d)); return { transform: `translate(${r.a + g}px,${r.y}px) scaleX(${Math.min(1, g / 56)})`, opacity: d <= 0 || d > w + 0.01 ? 0 : 1 }; }, n), ms, { delay: 580, easing: 'linear', fill: 'both' }))!.onfinish = () => s.remove();
  }
  tx.dataset.line = ''; b.f(() => { delete tx.dataset.line; });
  b.a(go(tx, sample((u) => { const p = Math.max(0, Math.min(1, (ease(u) * all - lead) / (all - lead))); return { backgroundSize: `${p * 100}% 1.5px,220% 100%`, backgroundPosition: `0 56%,${(0.975 - p) * 100}% 0` }; }, n), ms, { delay: 580, easing: 'linear' }))!.onfinish = () => { delete tx.dataset.line; };
  b.t(() => glint(fg, end.r, end.y, b), 1120);
}
/** The same item was opened again: whatever was still running stops, and the line through the words runs back. */
export function unfinish(id: string, el?: Element | null) {
  drop(id); haptic('light');
  if (typeof document === 'undefined' || reducedNow()) return;
  const row = rowOf(id), check = el?.classList.contains('check') ? el : row?.querySelector('.check'), b = bag(id);
  b.a(go(check?.querySelector('.box'), [{ transform: 'scale(.84)' }, { transform: 'none' }], 280));
  const line = { backgroundPosition: '100% 56%', backgroundImage: 'linear-gradient(var(--muted),var(--muted))', backgroundRepeat: 'no-repeat' };
  b.a(go(row?.querySelector('.tx'), [{ ...line, backgroundSize: '100% 1.5px', color: 'var(--muted)' }, { ...line, backgroundSize: '0% 1.5px', color: 'var(--text)' }], 300, { fill: 'none' }));
}
/** Complete on the Now card: the button fills, a light rises through the card, and the card makes room for the next block. */
export function finishCard(id: string, card: Element | null | undefined) {
  finish(id, null);
  if (reducedNow() || !card) return;
  useHeld.setState({ now: id });
  const b = bag(`card:${id}`), btn = card.querySelector('.btn.primary');
  b.f(() => letGo(id));
  if (btn) { const f = b.e(make('fx-btn')); btn.prepend(f); b.a(go(f, [{ transform: 'scaleX(0)' }, { transform: 'none' }], 560, { fill: 'both', easing: RISE })); }
  const d = b.e(make('fx-dawn', '<i></i>')); card.append(d);
  b.a(go(d.firstElementChild, [{ transform: 'translateY(70%)', opacity: 0 }, { opacity: 1, offset: 0.45 }, { transform: 'translateY(0)', opacity: 0.9 }], 820, { delay: 120, fill: 'both', easing: 'cubic-bezier(.3,0,.3,1)' }));
  b.a(go(card, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-14px)', opacity: 0 }], 340, { delay: 960, fill: 'forwards' }));
  b.t(() => { useHeld.setState((s) => (s.now === id ? { now: null } : s)); requestAnimationFrame(() => drop(`card:${id}`)); }, FINISH_MS);
}
export const dropCard = (id: string) => drop(`card:${id}`);

/** Light is placed from the corner of its host, so the host has to be the box it is measured from. */
const stand = (host: HTMLElement, b: Bag) => { if (getComputedStyle(host).position === 'static') { host.style.position = 'relative'; b.f(() => { host.style.position = ''; }); } return host; };
/** A habit was ticked: the small circle of the day, and for today the large one, which fills, shows the tick and then its new count.
 *  `space` is on when the large one is a planet. */
export function finishHabit(id: string, day: string, today: boolean, el: Element | null | undefined, space = false) {
  if (typeof document === 'undefined') return;
  const key = `h:${id}:${day}`, q = CSS.escape(id), dot = document.querySelector<HTMLElement>(`.dots [data-h="${q}"][data-d="${day}"] i`), orb = today ? document.querySelector<HTMLElement>(`.orb[data-h="${q}"]`) : null;
  if (reducedNow()) { drop(key); haptic('success'); return; }
  const b = bag(key);
  beats(b, orb ? [[0, 'light'], [600, 'medium'], [1200, 'success']] : [[0, 'light'], [420, 'success']]);
  if (dot) {
    dot.dataset.hold = ''; b.f(() => { delete dot.dataset.hold; });
    const l = pour(dot, 400, b), host = stand(dot.closest('button')!, b);
    orbit(dot, 460, b); ink(dot.querySelector('.mk'), 220, 380, b);
    b.a(go(dot, [{ transform: 'none' }, { transform: 'scale(.86)', offset: 0.15 }, { transform: 'scale(1.18)', offset: 0.68 }, { transform: 'none' }], 680))!.onfinish = () => { delete dot.dataset.hold; l.remove(); };
    b.t(() => { const [x, y] = mid(dot, host); bloom(host, x, y, 26, b); }, 420);
  } else if (!orb && el) { const host = stand(el.closest<HTMLElement>('button') ?? el.parentElement!, b); const [x, y] = mid(el, host); bloom(host, x, y, 34, b); }
  if (!orb) return;
  const host = stand(orb.parentElement!, b), mark = orb.querySelector('.orb-mark'), rings = (at: number, size: number) => b.t(() => { const [x, y] = mid(orb, host); bloom(host, x, y, size, b); }, at);
  if (space) { // the planet: its night slides away, the tick shows in the middle and fades, a ring of light widens
    b.a(go(orb.querySelector('.sp-pl'), [{ transform: 'none' }, { transform: 'scale(.95)', offset: 0.15 }, { transform: 'scale(1.08)', offset: 0.72 }, { transform: 'none' }], 1000));
    b.a(go(orb.querySelector('.sp-moon'), [{ transform: 'rotate(-360deg)' }, { transform: 'none' }], 1700, { easing: 'cubic-bezier(.4,0,.2,1)' }));
    b.a(go(mark, [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1, transform: 'none', offset: 0.31 }, { opacity: 1, transform: 'none', offset: 0.84 }, { opacity: 0, transform: 'scale(.8)' }], 1900, { easing: 'linear' }));
    ink(mark?.firstElementChild, 280, 580, b); rings(760, 96);
    return;
  }
  const liq = orb.querySelector('.orb-liq'), num = orb.querySelector('.orb-num');
  if (liq) {
    const w = b.e(make('', svg('class="fx-wave"'))); liq.append(w);
    b.a(go(liq, [{ transform: 'translateY(114%)', opacity: 1 }, { transform: 'none', opacity: 1 }], 620, { easing: RISE }))!.onfinish = () => w.remove();
    b.a(go(w.firstElementChild, [{ transform: 'none' }, { transform: 'translateX(-50%)' }], 780, { easing: 'linear' }));
  }
  orbit(orb, 680, b);
  b.a(go(orb, [{ transform: 'none' }, { transform: 'scale(.95)', offset: 0.12 }, { transform: 'scale(1.05)', offset: 0.74 }, { transform: 'none' }], 880));
  b.a(go(num, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.8)', offset: 0.09 }, { opacity: 0, transform: 'scale(.8)', offset: 0.84 }, { opacity: 1, transform: 'none' }], 1600, { easing: 'linear' }));
  b.a(go(mark, [{ opacity: 0 }, { opacity: 0, offset: 0.38 }, { opacity: 1, transform: 'none', offset: 0.39 }, { opacity: 1, transform: 'none', offset: 0.86 }, { opacity: 0, transform: 'scale(.8)' }], 1420, { easing: 'linear' }));
  ink(mark?.firstElementChild, 280, 560, b); rings(620, 84);
}
export function unfinishHabit(id: string, day: string) {
  const key = `h:${id}:${day}`; drop(key); haptic('light');
  if (typeof document === 'undefined' || reducedNow()) return;
  const b = bag(key), q = CSS.escape(id);
  b.a(go(document.querySelector(`.dots [data-h="${q}"][data-d="${day}"] i`), [{ transform: 'scale(.82)' }, { transform: 'none' }], 260));
}

/** A light runs along the strip from the block that was finished to the one that comes next, which then lifts for a moment. */
export function runLight(segs: HTMLElement | null, from: number, to: number) {
  const a = segs?.children[from] as HTMLElement | undefined, b = segs?.children[to] as HTMLElement | undefined;
  if (!segs || !a || !b || a === b || reducedNow()) return;
  const s = document.createElement('b'), mid = (e: HTMLElement) => e.offsetLeft + e.offsetWidth / 2 - 12;
  s.className = 'runner';
  segs.appendChild(s);
  s.animate([{ transform: `translateX(${mid(a)}px) scaleX(.4)`, opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: `translateX(${mid(b)}px)`, opacity: 1 }], { duration: 420, delay: 120, easing: 'cubic-bezier(.4,.1,.2,1)', fill: 'both' }).onfinish = () => {
    s.remove(); b.animate([{ transform: 'none' }, { transform: 'scaleY(1.5)', offset: 0.35 }, { transform: 'none' }], { duration: 420, easing: FALLBACK });
  };
}
/** The whole strip rises and falls in a wave: every block of the day is done. */
export function waveStrip(segs: HTMLElement | null) {
  if (!segs || reducedNow()) return;
  const all = [...segs.children], step = Math.min(45, 500 / all.length);
  all.forEach((e, i) => e.animate([{ transform: 'none' }, { transform: 'translateY(-7px)', offset: 0.4 }, { transform: 'none' }], { duration: 520, delay: i * step, easing: 'cubic-bezier(.3,.6,.3,1)' }));
}
/** A small star where the date was tapped. */
export function starAt(x: number, y: number) {
  if (reducedNow()) return;
  const s = document.createElement('span');
  s.className = 'date-star'; s.setAttribute('aria-hidden', 'true');
  document.body.appendChild(s);
  const dx = (Math.random() - 0.5) * 70;
  s.animate([{ transform: `translate(${x}px,${y}px) scale(.4)`, opacity: 1 }, { transform: `translate(${x + dx}px,${y - 34 - Math.random() * 20}px) scale(1)`, opacity: 0 }], { duration: 700, easing: FALLBACK, fill: 'both' }).onfinish = () => s.remove();
}
