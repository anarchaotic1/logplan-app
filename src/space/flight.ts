/** The way into space and back. One picture covers the app while the ship flies, so there is a single thing that moves; the app changes its look
 *  underneath, unseen, while the ship still stands. A tap, Escape, Enter or Space skips the rest. */
import { heading, hex, pos } from '../lib/horizon';
import { logicalDay } from '../lib/dates';
import { haptic } from '../lib/native';
import { FALLBACK } from '../motion';
import { innerBack, reducedNow, useApp } from '../store';
import type { Look } from '../look';
import { here } from '../ui/Horizon';
import { FLIGHTS, radius, scene, SHIP_D, SKYPIC, skyPictures, type Place } from './scene';

const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
const urls = new Map<string, string>();
const keep = (c: HTMLCanvasElement, name: string, type: string) => new Promise<void>((done) => c.toBlob((b) => {
  if (b) { const url = URL.createObjectURL(b), old = urls.get(name); urls.set(name, url); document.documentElement.style.setProperty(`--${name}`, `url(${url})`); if (old) setTimeout(() => URL.revokeObjectURL(old), 4000); }
  done();
}, type, 0.92));
let pictures: Promise<unknown> | null = null, width = 0;
/** Draws the sky and the planet's edge for this screen, once, and again only when its size has changed. */
export function ready() {
  const w = innerWidth, h = innerHeight, tw = document.getElementById('main')?.offsetWidth || w;
  if (!pictures || SKYPIC.w !== w || SKYPIC.h !== h || width !== tw) {
    width = tw;
    const r = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.2e6 / (w * h * 1.26))), [sky, edge] = skyPictures(w, h, tw, r, canvas);
    pictures = Promise.all([keep(sky, 'sp-sky', 'image/jpeg'), keep(edge, 'sp-limb', 'image/png')]);
  }
  return pictures;
}

const go = (e: Element | null | undefined, frames: Keyframe[], ms: number, o: KeyframeAnimationOptions = {}) => e?.animate(frames, { duration: ms, fill: 'backwards', easing: FALLBACK, ...o });
/** The stops of the day light up along the path, and a shooting star passes. */
function settleIn() {
  document.querySelectorAll('.sp-stop').forEach((e, i) => go(e, [{ scale: '0' }, { scale: '1.5', offset: 0.6 }, { scale: '1' }], 420, { delay: 260 + Math.min(i, 14) * 55 }));
  go(document.querySelector('.sp-shoot'), [{ opacity: 0, transform: 'translate(0,0) rotate(24deg) scaleX(.2)' }, { opacity: 1, transform: 'translate(70px,31px) rotate(24deg) scaleX(1)', offset: 0.35 }, { opacity: 0, transform: 'translate(230px,102px) rotate(24deg) scaleX(.5)' }], 900, { delay: 700, easing: 'ease-in', fill: 'none' });
}

/** Flies to space or home. `apply` changes the look of the app under the picture; `done` is called once, at the end. Returns what ends it at once. */
export function fly(to: Look, from: Look, apply: () => void, done: () => void): () => void {
  const up = to === 'space', ordinary = (up ? from : to) as 'dark' | 'light', score = FLIGHTS[up ? 'up' : 'down'], w = innerWidth, h = innerHeight;
  // The flight starts and ends at the top of today.
  innerBack();
  useApp.setState((s) => ({ tab: 'today', date: logicalDay(new Date(), s.settings.startHour), sheet: null, mealOpen: null, logOpen: null, skyOpen: null, viewer: null }));
  const d = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3e6 / (w * h))), c = canvas(w * d, h * d), x = c.getContext('2d', { alpha: false })!;
  c.className = 'sp-film'; c.setAttribute('aria-hidden', 'true');
  void ready();
  let place: Place | null = null, swapped = false, over = false, raf = 0;
  const top = () => { const m = document.getElementById('main'); if (m) m.scrollTop = 0; };
  const measure = (): Place => {
    top();
    const m = document.getElementById('main')?.getBoundingClientRect(), left = m?.left ?? 0, mw = m?.width ?? w, hz = document.querySelector('.hz')?.getBoundingClientRect().top ?? -30;
    const at = (p: number) => left + (mw * p) / 100, sun = pos(here.sun), dock = pos(here.ship), sky = here.sky[ordinary], light = ordinary === 'light';
    const a = hex(light ? '#2C52D0' : '#5CE1E6'), b = sky[1].match(/\d+/g)!.map(Number), mix = (q: number) => `rgb(${a.map((v, i) => Math.round(b[i] + (v - b[i]) * q)).join()})`;
    return { w, h, hz, light, sky, land: light ? [mix(0.24), mix(0.11), '#FFFFFF'] : [mix(0.16), mix(0.07), '#040A18'], disc: [at(sun[0]), hz + sun[1]], pad: [at(sun[0] > 50 ? 26 : 74), hz + 130], s0: 0.8, dock: [at(dock[0]), hz + dock[1], 42 / 68, heading(here.ship, mw)], R: radius(w) };
  };
  x.scale((w * d) / w, (h * d) / h);
  const swap = () => { if (swapped) return; swapped = true; apply(); top(); };
  const beats: ReturnType<typeof setTimeout>[] = [], born = performance.now();
  const end = (now: boolean) => {
    if (over) return; over = true;
    cancelAnimationFrame(raf); beats.forEach(clearTimeout); removeEventListener('keydown', key, true);
    swap(); c.style.pointerEvents = 'none';
    if (now) c.remove(); else c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => c.remove();
    done();
  };
  const skip = () => { if (performance.now() - born > 500) end(false); };
  const key = (e: KeyboardEvent) => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopPropagation(); skip(); } };
  c.onclick = skip; addEventListener('keydown', key, true);
  raf = requestAnimationFrame(() => { // Today is on screen now, so the first picture can be drawn exactly over it
    if (over) return;
    place = measure(); scene(x, place, score.at(0, place), 0); document.body.append(c);
    c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'linear' }).onfinish = () => {
      if (over) return;
      swap(); place = measure();
      // It takes off once the new look is drawn underneath and two frames in a row came on time.
      let n = 0, ok = 0, t = 0, T = 0, last = 0, flying = false;
      const f = (now: number) => {
        if (over) return;
        if (!flying) {
          ok = n && now - last < 22 ? ok + 1 : 0; last = now;
          if (++n < 4 || (ok < 2 && n < 14)) { raf = requestAnimationFrame(f); return; }
          flying = true;
          const at = (ms: number, k: Parameters<typeof haptic>[0]) => beats.push(setTimeout(() => haptic(k), ms));
          if (up) { at(120, 'rumble'); at(4900, 'success'); } else { at(1500, 'rumble'); at(4350, 'heavy'); }
        }
        const dt = Math.min(now - last, 40); last = now; t = Math.min(1, t + dt / score.ms); T += dt / 1000;
        scene(x, place!, score.at(t, place!), T);
        if (t < 1) raf = requestAnimationFrame(f); else { if (up) settleIn(); end(false); }
      };
      raf = requestAnimationFrame(f);
    };
  });
  return () => end(true);
}

/** The hidden switch while it is held: a ring runs round the sun or the moon, 3, 2, 1, and a ship rises behind the hills. Returns what stops it. */
export function holdRing(b: HTMLElement, way: 'up' | 'down', ms: number, started: () => void, done: () => void): (finished: boolean) => void {
  void ready();
  const T: ReturnType<typeof setTimeout>[] = [], q = (t: number, f: () => void) => T.push(setTimeout(f, t)), calm = reducedNow(), up = way === 'up';
  const ring = document.createElement('span'); ring.className = 'sp-hold'; ring.setAttribute('aria-hidden', 'true');
  ring.innerHTML = '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="3"/><circle class="a" cx="32" cy="32" r="27" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" transform="rotate(-90 32 32)" stroke-dasharray="170" stroke-dashoffset="170"/></svg><b></b>';
  const num = ring.lastElementChild!, bay = document.querySelector('.hz-bay');
  let pad: HTMLElement | null = null, rise: Animation | undefined, on = false;
  q(300, () => {
    on = true; started(); b.append(ring);
    go(ring, [{ opacity: 0 }, { opacity: 1 }], 160); go(ring.querySelector('.a'), [{ strokeDashoffset: 170 }, { strokeDashoffset: 0 }], ms, { easing: 'linear', fill: 'forwards' });
    if (up && bay && !calm) {
      pad = document.createElement('span'); pad.className = 'hz-pad'; pad.style.visibility = 'visible';
      pad.innerHTML = `<svg class="sp-ship" width="54.4" height="54.4" viewBox="-34 -34 68 68">${SHIP_D.map(([d], i) => `<path d="${d}" fill="url(#sp-s${i})"/>`).join('')}</svg>`; bay.append(pad);
      rise = go(pad, [{ transform: 'translateY(56px)' }, { transform: 'none' }], ms * 0.86, { easing: 'cubic-bezier(.3,.1,.3,1)', fill: 'both' });
    }
  });
  for (let i = 0; i < 3; i++) q(300 + (ms / 3) * i, () => { haptic(i < 2 ? 'light' : 'medium'); if (up) { num.textContent = String(3 - i); if (!calm) go(num, [{ opacity: 0, transform: 'scale(1.5)' }, { opacity: 1, transform: 'none' }], 200); } });
  q(300 + ms, done);
  return (finished) => {
    T.forEach(clearTimeout);
    if (!on) return;
    const p = pad;
    if (finished) { ring.remove(); if (p) setTimeout(() => p.remove(), 700); return; }
    const a = calm ? null : go(ring, [{ opacity: 1 }, { opacity: 0 }], 200, { fill: 'forwards' });
    if (a) a.onfinish = () => ring.remove(); else ring.remove();
    if (p && rise) { rise.updatePlaybackRate(-2.4); rise.play(); rise.onfinish = () => p.remove(); }
  };
}
