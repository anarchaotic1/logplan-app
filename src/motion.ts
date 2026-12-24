/** One set of motion values for the whole app. They are our own reading of "smooth": instant to the touch, short, quiet and interruptible.
 *  Every movement is one of these springs (mass 1). The CSS copies in styles.css (`--touch`, `--enter`…) are generated from the same
 *  numbers by `cssToken` below, and tests/motion.test.ts fails when the two drift apart. */
import { useEffect, useState } from 'react';

type Spring = readonly [stiffness: number, damping: number];
export const SPRINGS = {
  /** Under the finger: press and release, pills, toggles. */ touch: [1400, 67],
  /** Something new arrives: rows, toasts, sheets, cards. */ enter: [700, 48],
  /** A whole screen or a day settles. */ screen: [300, 31],
  /** Let go of after a drag: keeps the finger's speed, a touch of give. */ fling: [380, 31],
  /** On its way out. */ leave: [1400, 75],
  /** Opacity only. */ fade: [1600, 80],
} as const satisfies Record<string, Spring>;
export type SpringName = keyof typeof SPRINGS;

/** The same springs for the motion library. */
const spring = (n: SpringName) => ({ type: 'spring', stiffness: SPRINGS[n][0], damping: SPRINGS[n][1], mass: 1 }) as const;
export const TOUCH = spring('touch'), ENTER = spring('enter'), SCREEN = spring('screen'), FLING = spring('fling'), LEAVE = spring('leave'), FADE = spring('fade');
/** How a dragged row or picture returns to its place. */
export const DRAG_BACK = { bounceStiffness: SPRINGS.fling[0], bounceDamping: SPRINGS.fling[1] } as const;
/** Delay between neighbours that arrive together, and how many get one. Never used on text that has to be read. */
export const STEP_MS = 20, MAX_STEPS = 6;
/** The place in a stagger, for `--i` in CSS. */
export const nth = (i: number) => ({ ['--i' as string]: Math.min(i, MAX_STEPS - 1) });

/** Position (0 to 1) of a spring let go at rest, `t` seconds in. */
export function springAt([k, c]: Spring, t: number): number {
  const w = Math.sqrt(k), z = c / (2 * w);
  if (z >= 1) return 1 - Math.exp(-w * t) * (1 + w * t); // critically damped (leave is 0.2% over, which nobody can see)
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
}
/** Milliseconds until a spring stays within half a percent of its target, rounded up to 10. */
export function springMs(s: Spring): number {
  let last = 0;
  for (let ms = 0; ms <= 1500; ms++) if (Math.abs(1 - springAt(s, ms / 1000)) > 0.005) last = ms;
  return Math.ceil((last + 1) / 10) * 10;
}
/** CSS linear() with 18 even stops along the spring. */
export function springEasing(s: Spring, stops = 18): string {
  const T = springMs(s) / 1000;
  return `linear(${Array.from({ length: stops + 1 }, (_, i) => (i === stops ? 1 : +springAt(s, (T * i) / stops).toFixed(3))).join(',')})`;
}
/** WebViews before 113 have no linear(): the nearest plain curve, without the last sliver of overshoot. */
export const FALLBACK = 'cubic-bezier(.2,.75,.25,1)';
/** `duration easing`, ready for a transition or animation shorthand. `slow` stretches it for the few drawings that are meant to be watched. */
export const cssToken = (n: SpringName, slow = 1, plain = false) => `${Math.round(springMs(SPRINGS[n]) * slow)}ms ${plain ? FALLBACK : springEasing(SPRINGS[n])}`;
/** Drawings that may take longer than a screen, and never block one: ticks, rings, lines, liquid. */
export const DRAW = 1.6;
/** The three things that are not springs: the step of a stagger, a flourish (flare, burst, ignite) and the perfect-day wash. */
export const EXTRA = { step: `${STEP_MS}ms`, flourish: `900ms ${FALLBACK}`, wash: '1.2s ease-in-out' };
/** Everything styles.css declares. `plain` is the set for old WebViews. */
export const cssTokens = (plain: boolean): string[] => [...(Object.keys(SPRINGS) as SpringName[]).map((n) => `--${n}:${cssToken(n, 1, plain)}`), `--draw:${cssToken('screen', DRAW, plain)}`];

let linear: boolean | undefined;
/** Timing for element.animate(). */
export const waapi = (n: SpringName) => ({ duration: springMs(SPRINGS[n]), easing: (linear ??= !!globalThis.CSS?.supports?.('transition-timing-function', 'linear(0,1)')) ? springEasing(SPRINGS[n]) : FALLBACK });

/** Long entrances play once per app start. True during the first visit to `name`, then false: later visits only fade in. */
const visited = new Set<string>();
export function useFirstVisit(name: string, ready = true, ms = 1300): boolean {
  const [first, setFirst] = useState(() => !visited.has(name));
  useEffect(() => {
    if (!first || !ready) return;
    visited.add(name);
    const t = setTimeout(() => setFirst(false), ms);
    return () => clearTimeout(t);
  }, [name, first, ready, ms]);
  return first && ready;
}

/** Where the next screen grows from: the middle of what was tapped, relative to the top left of the page. */
export interface Origin { x: number; y: number }
export function originOf(el: Element | null | undefined): Origin | null {
  const m = document.getElementById('main'), p = m?.firstElementChild;
  if (!el || !m || !p) return null;
  const r = el.getBoundingClientRect(), b = p.getBoundingClientRect();
  return { x: r.left + r.width / 2 - b.left, y: r.top + r.height / 2 - b.top - m.scrollTop };
}

/** Press feedback. A listener on the document marks the touched control at pointer down, in the same frame, and unmarks it when the finger
 *  lifts, drags or scrolls. (`:active` waits on a touch screen until the browser has ruled out a scroll.) The looks are in styles.css. */
export function initPress(): () => void {
  let el: Element | null = null, x = 0, y = 0;
  const off = () => { el?.removeAttribute('data-press'); el = null; document.removeEventListener('pointermove', move); };
  const move = (e: PointerEvent) => { if (Math.abs(e.clientX - x) + Math.abs(e.clientY - y) > 10) off(); };
  const down = (e: PointerEvent) => {
    off();
    if (e.button) return;
    const t = (e.target as Element | null)?.closest?.('button,label.btn,.pick');
    if (!t || (t as HTMLButtonElement).disabled) return;
    el = t; x = e.clientX; y = e.clientY;
    t.setAttribute('data-press', '');
    document.addEventListener('pointermove', move, { passive: true });
  };
  const evs = ['pointerup', 'pointercancel', 'blur'] as const;
  document.addEventListener('pointerdown', down, { capture: true, passive: true });
  evs.forEach((n) => window.addEventListener(n, off, { capture: true, passive: true }));
  return () => { off(); document.removeEventListener('pointerdown', down, { capture: true }); evs.forEach((n) => window.removeEventListener(n, off, { capture: true })); };
}

/** Endless movements (a plate's satellites) stop while they are off screen. Use as a ref. */
let io: IntersectionObserver | undefined;
export const loopRef = (el: Element | null) => {
  if (!el || typeof IntersectionObserver === 'undefined') return;
  io ??= new IntersectionObserver((es) => { for (const e of es) e.target.toggleAttribute('data-off', !e.isIntersecting); });
  const o = io; o.observe(el);
  return () => o.unobserve(el);
};
