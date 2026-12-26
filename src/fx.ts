/** Completion effects: a few sparks from the check and a light over its row and along the day strip, or (with reduced motion) a still highlight.
 *  All of them are transform and opacity only, lie on top of the page and take no taps. */
import { reducedNow } from './store';
import { FALLBACK } from './motion';

function sparks(x: number, y: number) {
  const box = document.createElement('div');
  box.className = 'sparks'; box.setAttribute('aria-hidden', 'true');
  box.style.transform = `translate(${x}px,${y}px)`;
  const N = 12;
  for (let i = 0; i < N; i++) {
    const s = document.createElement('i');
    const a = (i / N) * Math.PI * 2 + Math.random() * 0.5, d = 26 + Math.random() * 34;
    box.appendChild(s);
    s.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d - 6}px) scale(.2)`, opacity: 0 }],
      { duration: 520 + Math.random() * 260, easing: FALLBACK, fill: 'forwards' });
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 900);
}
/** One pass of light over the row of the item with this id, if it is on the page. */
function sweep(id: string) {
  const row = document.querySelector(`.swipe[data-k="${CSS.escape(id)}"]`);
  if (!row) return;
  const s = document.createElement('span');
  s.className = 'sweep'; s.setAttribute('aria-hidden', 'true');
  row.appendChild(s);
  s.animate([{ transform: 'translateX(-100%)' }, { transform: 'translateX(100%)' }], { duration: 620, easing: 'cubic-bezier(.3,.5,.3,1)', fill: 'both' }).onfinish = () => s.remove();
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
/** Call with the check that was tapped when something is completed, and the id of its row when it has one. */
export function celebrate(el: Element | null | undefined, id?: string) {
  if (id && !reducedNow()) sweep(id);
  if (!el) return;
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  if (reducedNow()) { el.classList.remove('flash'); void (el as HTMLElement).offsetWidth; el.classList.add('flash'); return; }
  sparks(x, y);
}
