/** The look on screen: dark, light, or the hidden space look. What the person chose is a setting; this file turns it into the look that is
 *  painted now, and moves from one to the other: Sunrise between light and dark, a flight (src/space/flight.ts) to space and back. */
import { create } from 'zustand';
import { flushSync } from 'react-dom';
import type * as SpaceModule from './space';
import type { LookChoice } from './store';
import { reducedNow } from './store';
import { systemBars } from './lib/native';

export type Look = 'dark' | 'light' | 'space';
type Space = typeof SpaceModule;
const KEY = 'look'; // read by index.html before anything is drawn, so a light app never starts with a dark flash
const remembered = (): Look => { try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; } };
/** `space` holds the drawings of the space look once they are loaded; it is there whenever `look` is 'space'. */
export const useLook = create<{ look: Look; space: Space | null }>(() => ({ look: remembered(), space: null }));
/** The space drawings while that look is on, else null. */
export const useSpace = () => useLook((s) => (s.look === 'space' ? s.space : null));

/** Which of the two ordinary looks a choice means right now. `rise` and `set` are minutes of the day, or null where the sun does neither. */
export function baseLook(choice: LookChoice, min: number, sun: { rise: number; set: number } | null, phoneLight: boolean): 'dark' | 'light' {
  if (choice === 'light') return 'light';
  if (choice === 'phone') return phoneLight ? 'light' : 'dark';
  if (choice === 'sunset') return sun && min >= sun.rise && min < sun.set ? 'light' : 'dark';
  return 'dark';
}

const BAR: Record<Look, string> = { dark: '#040A18', light: '#FFFFFF', space: '#000000' };
export function paint(look: Look) {
  const r = document.documentElement;
  r.dataset.look = look;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', BAR[look]);
  document.querySelector('meta[name=color-scheme]')?.setAttribute('content', look === 'light' ? 'light' : 'dark');
  systemBars(look === 'light');
  try { localStorage.setItem(KEY, look); } catch { /* only costs the first frame of the next start */ }
}
const apply = (look: Look) => { paint(look); flushSync(() => useLook.setState({ look })); };

export async function loadSpace(): Promise<Space> {
  const had = useLook.getState().space;
  if (had) return had;
  const space = await import('./space');
  useLook.setState({ space });
  return space;
}

/** What is moving now. A flight can only be put to its end; Sunrise can also turn round halfway, or hurry when something else has to follow it. */
interface Moving { stop(): void; steer?(look: Look): void; rush?(): Promise<void> }
let moving: Moving | null = null, asked = 0, heading: Look | null = null;
export const turning = () => !!moving;
/** The look that was asked for last. While one opens over the other this is where it is going, which a second press has to take back. */
export const headed = () => heading ?? useLook.getState().look;
/** The end of a flight fades out over the app. A new change waits for it, so that it is not in the picture of the old screen. */
const landed = () => { const f = [...document.querySelectorAll('.sp-film')].flatMap((e) => e.getAnimations()); f.forEach((a) => a.updatePlaybackRate(3)); return f.length ? Promise.allSettled(f.map((a) => a.finished)) : null; };
export async function showLook(look: Look, move = true) {
  const mine = ++asked;
  heading = look;
  if (look === 'space') { await loadSpace(); if (mine !== asked) return; }
  if (moving?.steer && look !== 'space') { moving.steer(look); return; }
  if (moving?.rush) { await moving.rush(); if (mine !== asked) return; }
  moving?.stop();
  if (look !== useLook.getState().look && move && !document.hidden) { const fade = landed(); if (fade) { await fade; if (mine !== asked) return; } }
  const from = useLook.getState().look;
  if (look === from) { paint(look); return; }
  if (!move || document.hidden) { apply(look); return; }
  let me: Moving | null = null, over = false;
  const done = () => { over = true; if (moving === me) moving = null; };
  if ((look === 'space' || from === 'space') && !reducedNow()) me = { stop: useLook.getState().space!.fly(look, from, () => apply(look), done) };
  else me = turn(look, done);
  if (me && !over) moving = me;
}

const sine = (t: number) => 0.5 - Math.cos(Math.PI * t) / 2;
const MS = { light: 1500, dark: 1400 };
interface Turn { ready: Promise<void>; finished: Promise<void>; skipTransition(): void }
/** Sunrise. The browser takes a picture of the old screen; the new one opens in a circle behind a sun that climbs from below the edge
 *  to the sun on Today. Going dark, the same path runs backwards. With reduced motion, and in a WebView without view transitions, it
 *  is a plain change.
 *
 *  There is one transition at a time. Asking for the look it came from does not start a second one: the sun turns round where it is and the
 *  opening closes again, as often as it is asked. Two transitions that overlap would share their names and the classes on the page. */
function turn(look: Look, done: () => void): Moving | null {
  const doc = document as Document & { startViewTransition?: (f: () => void) => Turn };
  if (!doc.startViewTransition || reducedNow()) { apply(look); done(); return null; }
  const root = document.documentElement, toLight = look === 'light', w = innerWidth, h = innerHeight;
  const at = document.querySelector('.hz-disc')?.getBoundingClientRect(), seen = at && at.top > -10 && at.bottom < h && !document.querySelector('.sheet');
  const bx = seen ? at.left + at.width / 2 : w - 44, by = seen ? at.top + at.height / 2 : h * 0.13;
  const cls = ['turning', 'hole', toLight ? 'to-light' : 'to-dark'], extra = ['vt-rim', 'vt-sun', ...(toLight ? [] : ['vt-stars'])].map((c) => { const e = document.createElement('i'); e.className = c; e.setAttribute('aria-hidden', 'true'); return e; });
  if (extra[2]) extra[2].innerHTML = Array.from({ length: 20 }, (_, k) => { const r = k % 4 ? 1.5 : 2.6; return `<i style="left:${(k * 61.8 + 7) % 100}%;top:${(k * 38.2 + (k % 5) * 9) % 86}%;width:${r}px;height:${r}px"></i>`; }).join('');
  root.classList.add(...cls);
  const run: Animation[] = [];
  let to: Look = look, speed = 1, over = false, hold: Animation | undefined;
  /** Runs once, whatever ends the turn: its last frame, a new size of the window, the page going out of sight, or `stop`. */
  const finish = () => {
    if (over) return; over = true;
    // The look that was asked for last is in place, and its styles are worked out, before the pictures go and colours may fade again.
    if (useLook.getState().look !== to) { apply(to); void root.offsetWidth; }
    vt.skipTransition(); hold?.cancel(); run.forEach((a) => a.cancel()); extra.forEach((e) => e.remove()); root.classList.remove(...cls, 'back');
    removeEventListener('pointerdown', press, true); done();
  };
  const play = () => {
    const back = to !== look, rate = back ? -speed : speed;
    if (back && !Number(run[0]?.currentTime)) return finish(); // nothing has opened yet
    root.classList.toggle('back', back);
    // Going back, the transition must not end by itself at the first frame: the app underneath still has the other look then.
    if (back) hold ??= root.animate(null, { duration: 1e8, pseudoElement: '::view-transition' }); else { hold?.cancel(); hold = undefined; }
    run.forEach((a) => { a.updatePlaybackRate(rate); a.play(); });
  };
  /** Chrome gives every press during a transition to the page itself, not to what is under the finger. The switches still take theirs. */
  const press = (e: PointerEvent) => {
    if (e.target !== root || e.button || !e.isPrimary) return;
    const b = [...document.querySelectorAll<HTMLElement>('.dn,.hz-disc,[data-looks] button')].find((x) => { const r = x.getBoundingClientRect(); return !x.closest('[inert]') && e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom; });
    b?.click();
  };
  addEventListener('pointerdown', press, true);
  const vt = doc.startViewTransition(() => { if (over) return; apply(look); document.body.append(...extra); });
  vt.ready.then(() => {
    if (over) return;
    if (to !== look) return finish();
    // Everything on whole pixels of the screen, one step per frame at 120 Hz, so the picture in the opening cannot shift or shimmer.
    const d = devicePixelRatio || 1, q = (v: number) => Math.round(v * d) / d, ms = MS[toLight ? 'light' : 'dark'], n = Math.round(ms / 8.33);
    const R = Math.max(Math.hypot(bx, by), Math.hypot(w - bx, by), Math.hypot(bx, h - by), Math.hypot(w - bx, h - by)) * 1.02 + 4;
    const x0 = w * 0.1, y0 = h + 34, cx = w * 0.16, cy = by + h * 0.06;
    const pos = (t: number) => { const p = sine(Math.min(1, t / 0.92)), k = 1 - p; return [k * k * x0 + 2 * k * p * cx + p * p * bx, k * k * y0 + 2 * k * p * cy + p * p * by]; };
    const rad = (t: number) => { if (t < 0.1) return (t / 0.1) * 30; const u = (t - 0.1) / 0.9; return 30 + (R - 30) * Math.pow(u * u * (3 - 2 * u), 1.2); };
    const hole: Keyframe[] = [], rim: Keyframe[] = [], sun: Keyframe[] = [];
    for (let i = 0; i <= n; i++) {
      const t = toLight ? i / n : 1 - i / n, [x, y] = pos(t), r = rad(t), l = q(x - r), tp = q(y - r), size = `${q(2 * Math.max(r, 1))}px`;
      hole.push({ left: `${l}px`, top: `${tp}px`, width: size, height: size, objectPosition: `${-l}px ${-tp}px`, easing: 'step-end' });
      if (i % 4 && i !== n) continue;
      const offset = i / n;
      rim.push({ offset, transform: `translate(${x - 180}px,${y - 180}px) scale(${r / (180 / 1.12)})`, opacity: t > 0.86 ? (1 - t) / 0.14 : 1 });
      sun.push({ offset, transform: `translate(${x - 22}px,${y - 22}px) scale(${t > 0.8 ? 1 - (t - 0.8) * 2.6 : 1})`, opacity: t > 0.93 ? (1 - t) / 0.07 : 1 });
    }
    const go = (what: string, frames: Keyframe[]) => run.push(root.animate(frames, { duration: ms, fill: 'both', easing: 'linear', pseudoElement: `::view-transition-${what}` }));
    go(toLight ? 'new(root)' : 'old(root)', hole); go('group(vt-rim)', rim); go('group(vt-sun)', sun);
    if (!toLight) go('group(vt-stars)', [{ opacity: 0 }, { opacity: 0, offset: 0.36 }, { opacity: 1, offset: 0.62 }, { opacity: 1, offset: 0.76 }, { opacity: 0 }]);
    run[0].onfinish = () => { if (to !== look) finish(); };
    if (speed !== 1) play();
  }).catch(() => {});
  vt.finished.then(finish, finish);
  return {
    stop: finish,
    steer: (next) => { if (over || next === to) return; to = next; speed = 1; if (run.length) play(); },
    rush: () => { speed = 6; if (run.length) play(); return vt.finished.then(finish, finish); },
  };
}
