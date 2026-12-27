/** The small drawings of the space look, as components, and what the rest of the app needs from it. This whole folder is loaded only when the
 *  look is on, or while the sun or the moon is being held. */
import { memo, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { arcPoint, arcPos, moon } from '../lib/sky';
import { fmtMin } from '../lib/dates';
import { FALLBACK } from '../motion';
import { reducedNow, TABS, useApp } from '../store';
import { ready } from './flight';
import { SHIP_D } from './scene';
import './space.css';

export { fly, holdRing } from './flight';

const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
${SHIP_D.map(([, k], i) => `<linearGradient id="sp-s${i}" x2="0" y2="1"><stop stop-color="${k[0]}"/><stop offset="1" stop-color="${k[1]}"/></linearGradient>`).join('')}<linearGradient id="sp-fl" x2="0" y2="1"><stop stop-color="#fff"/><stop offset=".4" stop-color="#5CE1E6"/><stop offset="1" stop-color="#7B5CFF" stop-opacity="0"/></linearGradient>
<radialGradient id="sp-gl"><stop stop-color="#8FF3FF" stop-opacity=".75"/><stop offset="1" stop-color="#7B5CFF" stop-opacity="0"/></radialGradient><radialGradient id="sp-gw"><stop stop-color="#FFC46B" stop-opacity=".7"/><stop offset="1" stop-color="#FF7AC0" stop-opacity="0"/></radialGradient>
<radialGradient id="sp-sh" cx=".32" cy=".28" r=".85"><stop stop-color="#fff" stop-opacity=".34"/><stop offset=".32" stop-color="#fff" stop-opacity="0"/><stop offset=".62" stop-color="#04021A" stop-opacity=".12"/><stop offset="1" stop-color="#04021A" stop-opacity=".78"/></radialGradient>
${[['#2F6BFF','#0B2C9E','#5CE1E6'],['#FF9CCB','#8B3FD0','#FF7AC8'],['#FFB35C','#C0408F','#FFA25C']].map(([a,b,g],i)=>`<linearGradient id="sp-p${i}" x2=".4" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><radialGradient id="sp-a${i}"><stop offset=".5" stop-color="${g}" stop-opacity=".55"/><stop offset=".72" stop-color="${g}" stop-opacity=".18"/><stop offset="1" stop-color="${g}" stop-opacity="0"/></radialGradient>`).join('')}
${[['#2C2A86','#0B0C34'],['#58268A','#150A36'],['#1D4A8C','#081334']].map(([a,b],i)=>`<radialGradient id="sp-w${i}" cx=".32" cy=".26" r=".9"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient>`).join('')}
<linearGradient id="sp-gd" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="342" y2="0"><stop stop-color="#7B5CFF"/><stop offset=".5" stop-color="#6FEFFF"/><stop offset="1" stop-color="#FF8AD0"/></linearGradient><linearGradient id="sp-pa" gradientUnits="userSpaceOnUse" x1="9" y1="0" x2="91" y2="0"><stop stop-color="#7B5CFF"/><stop offset=".55" stop-color="#5CE1E6"/><stop offset="1" stop-color="#FF7AC8"/></linearGradient><clipPath id="sp-c"><circle cx="50" cy="50" r="27"/></clipPath></defs></svg>`;
if (!document.getElementById('sp-defs')) { const d = document.createElement('div'); d.id = 'sp-defs'; d.setAttribute('aria-hidden', 'true'); d.innerHTML = DEFS; document.body.prepend(d); }

const go = (e: Element | null | undefined, frames: Keyframe[], ms: number, o: KeyframeAnimationOptions = {}) => (reducedNow() ? null : e?.animate(frames, { duration: ms, fill: 'backwards', easing: FALLBACK, ...o }));

const Parts = ({ flame = 0 }: { flame?: number }) => <>
  {flame > 0 && <path d={`M-3.5 11H3.5L0 ${12 + flame}ZM-9.5 14H-6.5L-8 ${14 + flame * 0.55}ZM6.5 14H9.5L8 ${14 + flame * 0.55}Z`} fill="url(#sp-fl)" />}
  {SHIP_D.map(([d], i) => <path key={i} d={d} fill={`url(#sp-s${i})`} />)}
</>;
/** Star dart, with its nose turned `turn` degrees from straight up. */
export const Ship = ({ size, turn = 0, flame }: { size: number; turn?: number; flame?: number }) => <svg className="sp-ship" width={size} height={size} viewBox="-34 -34 68 68" aria-hidden="true" style={{ transform: `rotate(${turn.toFixed(1)}deg)` }}><Parts flame={flame} /></svg>;

/** The night behind every screen. It moves a little from tab to tab, and is darker where there is much to read. */
export function Night() {
  const i = useApp((s) => TABS.indexOf(s.tab));
  useEffect(() => { void ready(); let t: ReturnType<typeof setTimeout>; const h = () => { clearTimeout(t); t = setTimeout(() => void ready(), 400); }; addEventListener('resize', h); return () => { clearTimeout(t); removeEventListener('resize', h); }; }, []);
  return <><div className="sp-sky" style={{ transform: `translateX(${-i * 5.5}%)` }} /><div className="sp-dim" /></>;
}

/** The constellation of the day: one star for each block and to-do. All of them lit make the ship. */
const CS = [[42, 9], [106, 20], [170, 25], [234, 36], [298, 42], [238, 51], [178, 58], [116, 70], [54, 77], [84, 45], [140, 41], [194, 43], [24, 30], [18, 62], [318, 14], [312, 74], [262, 10], [200, 8], [272, 76], [140, 82]];
const LINES = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 0], [9, 10], [10, 11], [11, 4]];
const SPARK = (r: number) => `M0 ${-r}Q${r * 0.14} ${-r * 0.14} ${r} 0Q${r * 0.14} ${r * 0.14} 0 ${r}Q${-r * 0.14} ${r * 0.14} ${-r} 0Q${-r * 0.14} ${-r * 0.14} 0 ${-r}Z`;
/** One entry per star, true when it is lit. A day with more than twenty things keeps twenty stars, each standing for its share of them. */
export function stars(done: boolean[]): boolean[] {
  if (done.length <= CS.length) return done;
  const lit = Math.floor((done.filter(Boolean).length * CS.length) / done.length + 1e-9);
  return CS.map((_, i) => i < lit);
}
export const Constellation = memo(function Constellation({ done, cur, date }: { done: string; cur: number; date: string }) {
  const L = stars([...done].map((c) => c === '1')), n = L.length, all = n > 0 && L.every(Boolean), few = done.length <= CS.length;
  const ref = useRef<SVGSVGElement>(null), was = useRef({ date, L });
  // A star that was just earned flares up; the last one completes the ship.
  useLayoutEffect(() => {
    const p = was.current; was.current = { date, L };
    if (p.date !== date || p.L.length !== L.length || !ref.current) return;
    const s = ref.current.querySelectorAll('.cs-s');
    let any = false;
    L.forEach((v, i) => { if (v && !p.L[i]) { any = true; go(s[i], [{ transform: 'scale(0)' }, { transform: 'scale(2.3)', offset: 0.45 }, { transform: 'none' }], 720, { delay: 560 }); } });
    if (any && all) { go(ref.current.querySelector('.cs-hull'), [{ opacity: 0 }, { opacity: 1 }], 1100, { delay: 1100 }); ref.current.querySelectorAll('.cs-l').forEach((e, i) => go(e, [{ opacity: 0.2 }, { opacity: 1 }], 400, { delay: 700 + i * 60 })); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, date]);
  return (
    <svg ref={ref} className={`cs${all ? ' all' : ''}`} viewBox="0 0 330 84" aria-hidden="true">
      {all && n > 2 && <path className="cs-hull" d={`M${CS.slice(0, Math.min(n, 10)).map((p) => p.join(' ')).join('L')}Z`} />}
      {LINES.filter(([a, b]) => a < n && b < n).map(([a, b]) => <path key={`${a}-${b}`} className={`cs-l${L[a] && L[b] ? ' on' : ''}`} d={`M${CS[a].join(' ')}L${CS[b].join(' ')}`} />)}
      {CS.slice(0, n).map(([x, y], i) => <g key={i} transform={`translate(${x} ${y})`}><g className="cs-s">{L[i] ? <><circle r="9" fill="url(#sp-gl)" /><path d={SPARK(i % 3 ? 6.5 : 8)} /></> : few && i === cur ? <><circle r="8" fill="url(#sp-gw)" /><circle r="3.4" className="c" /></> : <circle r="2.2" className="o" />}</g></g>)}
    </svg>
  );
});

/** A small satellite at the end of a day's ring. */
export const Sat = ({ v }: { v: number }) => { const a = 2 * Math.PI * v - Math.PI / 2; return v > 0 && v < 1 ? <circle className="sat" cx={(20 + 16 * Math.cos(a)).toFixed(2)} cy={(20 + 16 * Math.sin(a)).toFixed(2)} r="3" /> : null; };

const LAND = [
  '<g fill="#7CF5D0" opacity=".95"><path d="M28 34c9-9 17-4 20 1s-3 8-8 8-3 7-8 7-11-8-4-16z"/><path d="M56 48c8-5 19-3 20 5s-8 9-10 15-9 4-9-3-8-12-1-17z"/><path d="M36 66c5-2 9 1 8 5s-9 3-10 0 0-4 2-5z"/></g><g stroke="#fff" stroke-opacity=".6" stroke-width="2.4" stroke-linecap="round"><path d="M30 55q9-4 17 0M54 36q8-3 15 1"/></g>',
  '<g><path d="M16 33q34 8 68-2v7q-34 10-68 2z" fill="#FFC9A8" opacity=".8"/><path d="M16 47q34 9 68-1v9q-34 11-68 2z" fill="#7B5CFF" opacity=".75"/><path d="M16 64q34 8 68-2v5q-34 9-68 2z" fill="#FFE1F1" opacity=".55"/><ellipse cx="60" cy="59" rx="7" ry="3.6" fill="#FFE9F5"/></g>',
  '<g><circle cx="38" cy="40" r="7" fill="#7E3BD0" opacity=".7"/><circle cx="60" cy="57" r="9" fill="#7E3BD0" opacity=".6"/><circle cx="62" cy="35" r="4" fill="#7E3BD0" opacity=".6"/><circle cx="40" cy="63" r="4.5" fill="#7E3BD0" opacity=".55"/><path d="M24 52q12 6 20 1t16-8" fill="none" stroke="#FFE7A8" stroke-width="2.2" stroke-linecap="round"/></g>'];
const orbitB = (q: number) => `M${50 - q} 50A${q} ${q * 0.26} 0 0 1 ${50 + q} 50`, orbitF = (q: number) => `M${50 - q} 50A${q} ${q * 0.26} 0 0 0 ${50 + q} 50`;
/** A habit's planet. Its night slides away as today gets done (`fill` 0 to 1). A moon after 7 in a row, a ring after 30, a second ring after 50. */
export function Planet({ i, streak, fill }: { i: number; streak: number; fill: number }) {
  const n = i % 3, rings: [number, string, number][] = streak >= 50 ? [[44, '#6FE6F2', 3.6], [37.5, '#C2A8FF', 3]] : streak >= 30 ? [[42, '#C2A8FF', 3.8]] : [];
  const ring = (d: (q: number) => string): ReactNode => <g transform="rotate(-20 50 50)">{rings.map(([q, c, w]) => <path key={q} d={d(q)} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" />)}</g>;
  const mx = rings.length ? 80 : 82, my = rings.length ? 19 : 27;
  return (
    <svg className={`sp-pl${fill >= 1 ? ' on' : ''}`} viewBox="0 0 100 100" aria-hidden="true">
      <circle className="sp-air" cx="50" cy="50" r="44" fill={`url(#sp-a${n})`} />{ring(orbitB)}
      <g clipPath="url(#sp-c)"><circle cx="50" cy="50" r="27" fill={`url(#sp-p${n})`} /><g transform="translate(9.5 9.5) scale(.81)" dangerouslySetInnerHTML={{ __html: LAND[n] }} /><circle cx="50" cy="50" r="27" fill="url(#sp-sh)" />
        <circle className="sp-shade" cx="50" cy="50" r="31" style={{ transform: `translate(${9 + 57 * fill}px,${7 + 43 * fill}px)` }} /></g>{ring(orbitF)}
      {streak >= 7 && <g className="sp-moon"><circle cx={mx} cy={my} r="5" fill="#E9EEFF" /><circle cx={mx + 1.5} cy={my + 1} r="1.3" fill="#9AA6CF" /></g>}
    </svg>
  );
}
/** The plate of a meal as a small world, with a moon at its edge. */
export const World = ({ i }: { i: number }) => { const a = ((-50 + i * 38) * Math.PI) / 180; return <svg className="sp-world" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="31.5" fill="none" stroke="#6C63C9" strokeOpacity=".6" strokeDasharray="1 4.5" strokeLinecap="round" /><circle cx="32" cy="32" r="26.5" fill={`url(#sp-w${i % 3})`} /><circle cx={(32 + 31.5 * Math.cos(a)).toFixed(1)} cy={(32 + 31.5 * Math.sin(a)).toFixed(1)} r="3.2" fill="#F0F3FF" /></svg>; };

const PHASES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
/** The real moon of a date, from the app's own sky maths. */
export function MoonPhase({ at }: { at: Date }) {
  const m = moon(at), r = 26, k = Math.cos(2 * Math.PI * m.phase), s = m.waxing ? 1 : 0, e = k < 0 ? s : 1 - s;
  return (
    <span className="row sp-tonight"><span className="small">{PHASES[Math.floor(m.phase * 8 + 0.5) % 8]}<br /><span className="muted">{Math.round(m.lit * 100)}% lit</span></span>
      <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true" className="sp-phase"><circle cx="32" cy="32" r="31" fill="url(#sp-gl)" opacity={(m.lit * 0.7).toFixed(2)} /><circle cx="32" cy="32" r={r} fill="#12152F" stroke="#3A4180" />
        <path d={`M32 ${32 - r}A${r} ${r} 0 0 ${s} 32 ${32 + r}A${(r * Math.abs(k)).toFixed(2)} ${r} 0 0 ${e} 32 ${32 - r}Z`} fill="#EEF1FF" /><g fill="#8E99C8" opacity=".38"><circle cx="24" cy="25" r="5" /><circle cx="39" cy="38" r="6.5" /><circle cx="37" cy="20" r="3" /><circle cx="24" cy="42" r="3.5" /></g></svg></span>
  );
}

const line = (a: number, b: number) => Array.from({ length: 31 }, (_, i) => { const p = arcPoint(a + ((b - a) * i) / 30); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(' ');
/** Meals along the day: planets on an orbit, and the ship where the clock is. */
export function MealOrbit({ meals, min, label }: { meals: { id: string; time: number }[]; min: number | null; label: string }) {
  const n = min == null ? 1 : arcPos(min), p = arcPoint(n), q = arcPoint(Math.min(1, n + 0.01)), o = arcPoint(Math.max(0, n - 0.01)), turn = 90 + (Math.atan2(q.y - o.y, q.x - o.x) * 180) / Math.PI;
  let last = -99;
  return (
    <svg viewBox="0 0 342 128" role="img" aria-label={label}>
      <path d="M-20 106Q171 78 362 106V140H-20Z" fill="#0B0F38" /><path d="M-20 106Q171 78 362 106" fill="none" stroke="url(#sp-gd)" strokeWidth="2" />
      <polyline points={line(0, 1)} fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="1.5" strokeDasharray="1 6" strokeLinecap="round" />
      {min != null && n > 0 && <polyline points={line(0, n)} fill="none" stroke="var(--violet)" strokeWidth="2.5" strokeLinecap="round" />}
      {meals.map((m, i) => { const c = arcPoint(arcPos(m.time)), show = c.x - last > 40; if (show) last = c.x; return <g key={m.id}><circle cx={c.x} cy={c.y} r="8" fill={`url(#sp-p${i % 3})`} />{show && <text x={c.x} y="122" textAnchor="middle" fontFamily="Inter, sans-serif" fontSize="11" fill="var(--text)" aria-hidden="true">{fmtMin(m.time)}</text>}</g>; })}
      {min != null && <g transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${turn.toFixed(1)}) scale(.5)`}><Parts flame={16} /></g>}
    </svg>
  );
}
