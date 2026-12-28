import { AnimatePresence, motion, useDragControls, useIsPresent, useMotionValue, useTransform } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent, type ReactNode } from 'react';
import { haptic, isNative } from '../lib/native';
import { useReduce } from '../hooks';
import { DRAG_BACK, ENTER, FADE, LEAVE, waapi, type Origin } from '../motion';

const P: Record<string, ReactNode> = {
  today: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3 2" /></>,
  calendar: <><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
  meals: <><path d="M4.5 16a7.5 7.5 0 0115 0zM3 19.5h18M12 8.5V6.8" /><circle cx="12" cy="5.4" r="1.4" /></>,
  habits: <path d="M12 3c3 4 4 6 2 9 1 0 3 1 3 4a5 5 0 01-10 0c0-3 3-4 3-6 0-2 1-4 2-7z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  sleep: <path d="M20 13.500A8.200 8.200 0 1110.500 4a6.600 6.600 0 009.500 9.500z" />,
  left: <path d="M15 18l-6-6 6-6" />, right: <path d="M9 6l6 6-6 6" />,
  bell: <><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 01-3.4 0" /></>,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M19 12a7 7 0 00-.1-1.3l2-1.5-2-3.4-2.3 1a7 7 0 00-2.3-1.3L14 3h-4l-.3 2.5a7 7 0 00-2.3 1.3l-2.3-1-2 3.4 2 1.5a7 7 0 000 2.6l-2 1.5 2 3.4 2.3-1a7 7 0 002.3 1.3L10 21h4l.3-2.5a7 7 0 002.3-1.3l2.3 1 2-3.4-2-1.5c.1-.4.1-.9.1-1.3z" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>,
  hours: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  play: <path d="M7 5l12 7-12 7V5z" />, stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></>,
  unlock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V7.500a4 4 0 017.600-1.700" /></>,
  pen: <path d="M4.500 19.500l1-4.200L15.800 5a2.200 2.200 0 013.200 3.200L8.700 18.500zM13.800 7l3.200 3.200" />,
  grow: <path d="M14 5h5v5M10 19H5v-5M19 5l-6 6M5 19l6-6" />,
  dots: <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" strokeWidth="2.600" />,
  week: <path d="M5 19v-6M10 19V8M15 19v-9M20 19V5" />,
  cloud: <path d="M7 18a4 4 0 01-.5-8A6 6 0 0118 9.5a4.2 4.2 0 01-.5 8.5H7z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  up: <path d="M6 15l6-6 6 6" />, down: <path d="M6 9l6 6 6-6" />,
  star: <path d="M12 2.5l2.2 7.3 7.3 2.2-7.3 2.2-2.2 7.3-2.2-7.3L2.5 12l7.3-2.2z" fill="currentColor" stroke="none" />,
  grip: <path d="M5 9h14M5 15h14" />,
  arrange: <path d="M8 20V5M4.5 8.5L8 5l3.5 3.5M16 4v15M12.5 15.5L16 19l3.5-3.5" />,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4V8z" /><circle cx="12" cy="13" r="3.5" /></>,
  image: <><rect x="4" y="5" width="16" height="14" rx="2.5" /><path d="M4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 17" /><circle cx="15" cy="9.5" r="1.3" /></>,
  eye: <><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" /><circle cx="12" cy="12" r="2.6" /></>,
  phone: <><rect x="7" y="3" width="10" height="18" rx="2.5" /><path d="M11 18h2" /></>,
  layers: <path d="M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4" />,
  widget: <><rect x="3.5" y="4" width="17" height="7.5" rx="2.2" /><rect x="3.5" y="15" width="7.5" height="5" rx="1.6" /><rect x="14" y="15" width="6.5" height="5" rx="1.6" /></>,
  moon: <path d="M21 12.8A9 9 0 1111.2 3 7 7 0 0021 12.8z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8" /></>,
};
export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>{P[name]}</svg>;
}
/** A birthday candle, drawn for a height of 14 px beside a date. */
export const Candle = ({ size = 14, className = '' }: { size?: number; className?: string }) => <svg className={`candle ${className}`} width={size / 2} height={size} viewBox="0 0 10 20" aria-hidden="true">
  <path className="fl" d="M5 0C7 2.3 8 3.7 8 5.2A3 3 0 012 5.2C2 3.7 3 2.3 5 0z" /><rect className="wx" x="2" y="9.6" width="6" height="10.4" rx="1.5" /><path className="st" d="M1.4 14.6L8.6 11.6M1.4 18.6L8.6 15.6" strokeWidth="1.3" />
</svg>;
/** The tick, drawn on a finished circle. */
export const Mark = () => <svg className="mk" viewBox="0 0 28 28" aria-hidden="true"><path d="M7.63 15.35L10.93 18.72L20.44 9.21" /></svg>;
/** One-tap completion control: a 48 px target. `onToggle` receives the element so effects can start from it. */
export function Check({ on, onToggle, label, big, parts }: { on: boolean; onToggle: (el: HTMLElement) => void; label: string; big?: boolean; /** The steps in it: the ring around the check has one piece for each. */ parts?: boolean[] }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} className={`check${big ? ' big' : ''}`}
      onClick={(e) => { e.stopPropagation(); onToggle(e.currentTarget); }}>
      <span className={`box${parts?.length ? ' bs' : ''}`}>{parts && parts.length > 0 && <Pieces of={parts} />}<Mark /></span>
    </button>
  );
}
function Pieces({ of }: { of: boolean[] }) {
  const n = of.length, C = 2 * Math.PI * 13, gap = n > 1 ? Math.min(5, C / n / 2) : 0, l = C / n - gap;
  return <svg className="td-r" viewBox="0 0 28 28" aria-hidden="true">{of.map((d, i) => <circle key={i} cx="14" cy="14" r="13" className={d ? 'on' : undefined} strokeDasharray={`${l.toFixed(2)} ${(C - l).toFixed(2)}`} transform={`rotate(${(-90 + (i * 360) / n + (gap / C) * 180).toFixed(1)} 14 14)`} />)}</svg>;
}
/** Opens and closes in place. What stands below moves along with it, so nothing jumps, and a second tap turns it around from where it is. */
export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const [kept, setKept] = useState(open), ref = useRef<HTMLDivElement>(null), was = useRef(open), reduce = useReduce();
  if (open && !kept) setKept(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (was.current === open || !el) return;
    was.current = open;
    const run = el.getAnimations().find((a) => a.id === 'fold'), h = run ? el.offsetHeight : open ? 0 : el.scrollHeight, o = run ? +getComputedStyle(el).opacity : open ? 0 : 1;
    run?.cancel();
    if (reduce) { if (!open) setKept(false); return; }
    el.style.overflow = 'clip';
    const a = el.animate([{ height: `${h}px`, opacity: o }, { height: `${open ? el.scrollHeight : 0}px`, opacity: open ? 1 : 0 }], { ...waapi('screen'), fill: open ? 'none' : 'forwards' });
    a.id = 'fold';
    a.onfinish = () => { if (open) el.style.overflow = ''; else setKept(false); };
  }, [open, reduce]);
  return kept || open ? <div ref={ref} inert={!open || undefined}>{children}</div> : null;
}
/** One screen inside a tab. `how` says where it came from: 'grow' out of what was tapped, 'back' to what was there before, 'fade' in place,
 *  or nothing (the tab around it is already moving). Only a fade and a small scale, so tall pages cost nothing extra.
 *  `top` is where the page is scrolled to when it opens this way. Give it a key per screen. */
export type How = '' | 'grow' | 'back' | 'fade';
export function Screen({ how, origin, top, children }: { how: How; origin?: Origin | null; top?: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const m = document.getElementById('main');
    if (!how || !m || !ref.current) return;
    if (top !== undefined) m.scrollTop = top;
    if (origin && how !== 'fade') ref.current.style.transformOrigin = `${origin.x.toFixed(0)}px ${(origin.y + m.scrollTop).toFixed(0)}px`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={ref} className={how ? `in-${how}` : undefined}>{children}</div>;
}
/** Rows glide to their new places when the order changes or one is added (children need a `data-k`; one with `data-held` is left alone). */
export function useGlide(order: string, scope: string) {
  const ref = useRef<HTMLDivElement>(null), was = useRef<{ scope: string; at: Map<string, number> } | null>(null);
  const reduce = useReduce();
  useLayoutEffect(() => {
    if (!ref.current) return;
    const rows = ([...ref.current.children] as HTMLElement[]).filter((el) => el.dataset.k), base = rows[0]?.offsetParent === ref.current ? 0 : ref.current.offsetTop, at = new Map(rows.map((el) => [el.dataset.k!, el.offsetTop - base])); // measured from the list, since what stands above it can come and go
    const p = was.current; was.current = { scope, at };
    if (!p || p.scope !== scope || reduce) return;
    for (const el of rows) {
      const from = p.at.get(el.dataset.k!), d = from === undefined ? 0 : from - at.get(el.dataset.k!)!;
      if (!d || el.dataset.held !== undefined) continue; // a row under the finger follows the finger
      const now = el.getAnimations().length ? new DOMMatrixReadOnly(getComputedStyle(el).transform).m42 : 0; // still gliding: go on from there
      el.animate([{ transform: `translateY(${d + now}px)` }, { transform: 'none' }], waapi('screen'));
    }
  }, [order, scope, reduce]);
  return ref;
}
/** Tells which rows were added while the list was on screen: those arrive, the ones that were already there do not. */
export function useArrivals(ids: string[], scope: string, fresh: boolean): (id: string) => boolean {
  const r = useRef({ scope: '', live: false, known: new Set<string>(), at: new Map<string, number>() });
  const c = r.current, t = performance.now();
  if (c.scope !== scope || !c.live) r.current = { scope, live: fresh, known: new Set(ids), at: new Map() };
  else for (const id of ids) if (!c.known.has(id)) { c.known.add(id); c.at.set(id, t); }
  return (id) => t - (r.current.at.get(id) ?? -1e9) < 500;
}
/** A list row that can also be completed by swiping right (the check inside it is the non-gesture alternative),
 *  and from the keyboard with X, or Space on its title. Spring physics, rubber-banding, and a velocity-based commit. */
export function SwipeRow({ onCommit, children, k, arrive }: { onCommit: (el: HTMLElement | null) => void; children: ReactNode; k?: string; arrive?: boolean }) {
  const reduce = useReduce();
  const x = useMotionValue(0);
  const reveal = useTransform(x, [0, 84], [0, 1]);
  const pop = useTransform(x, [0, 84, 130], [0.5, 1, 1.25]);
  const ref = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  const commit = () => onCommit(ref.current?.querySelector<HTMLElement>('.check') ?? null);
  const key = (e: RKeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('input,textarea')) return;
    if (e.key === 'x' || e.key === 'X' || (e.key === ' ' && t.classList.contains('do-title'))) { e.preventDefault(); commit(); }
  };
  return (
    <div className={`swipe${arrive ? ' arrive' : ''}`} data-k={k} ref={ref} onKeyDown={key}>
      <motion.div className="swipe-bg" style={{ opacity: reveal }} aria-hidden="true"><motion.span style={{ scale: pop, display: 'flex' }}><Icon name="check" size={24} /></motion.span></motion.div>
      <motion.div className="swipe-fg" style={{ x }} drag={reduce ? false : 'x'} dragDirectionLock dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0.03, right: 0.55 }} dragSnapToOrigin
        dragTransition={DRAG_BACK}
        onDragStart={() => { dragged.current = true; }}
        onDragEnd={(_, i) => { setTimeout(() => { dragged.current = false; }, 60); if (i.offset.x > 84 || (i.velocity.x > 520 && i.offset.x > 24)) commit(); }}
        onClickCapture={(e) => { if (dragged.current) { e.stopPropagation(); e.preventDefault(); } }}>
        {children}
      </motion.div>
    </div>
  );
}
const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
/** Modal sheet: traps focus and closes on Escape. The store gives focus back to what opened it. */
export interface SheetBack { to: string; go: () => void }
export function Sheet({ open, ...p }: { open: boolean; onClose: () => void; title: string; back?: SheetBack; children: ReactNode }) {
  return <AnimatePresence>{open && <SheetParts key="sheet" {...p} />}</AnimatePresence>;
}
function SheetParts({ onClose, title, back, children }: { onClose: () => void; title: string; back?: SheetBack; children: ReactNode }) {
  const reduce = useReduce(), present = useIsPresent();
  const ref = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null);
  const drag = useDragControls();
  // The slide waits (a few ms, at most 150) until the content has been read, so nothing pops in while the sheet moves.
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const b = body.current!;
    if (b.childElementCount) { setReady(true); return; }
    const go = () => { mo.disconnect(); clearTimeout(t); setReady(true); };
    const mo = new MutationObserver(() => { if (b.childElementCount) go(); }), t = setTimeout(go, 150);
    mo.observe(b, { childList: true });
    return () => { mo.disconnect(); clearTimeout(t); };
  }, []);
  // Another page in the same sheet starts at its top, with the focus in the sheet.
  const page = useRef(title);
  useEffect(() => {
    if (page.current === title) return;
    page.current = title;
    body.current!.scrollTop = 0;
    if (!ref.current!.contains(document.activeElement)) ref.current!.focus({ preventScroll: true });
  }, [title]);
  useEffect(() => {
    if (!present) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      const f = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1], cur = document.activeElement;
      if (e.shiftKey && (cur === first || !ref.current.contains(cur))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (cur === last || !ref.current.contains(cur))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key); // focus goes back to the opener in the store's close()
  }, [present, onClose]);
  const settled = (what: unknown) => { if (what === 'shown' && present && ref.current && !ref.current.contains(document.activeElement)) ref.current.focus({ preventScroll: true }); };
  // A sheet that is thrown down leaves at the speed of the finger.
  const speed = useRef(0);
  const how = reduce
    ? { hidden: { opacity: 0, y: 0 }, shown: { opacity: 1, y: 0, transition: FADE }, gone: { opacity: 0, transition: FADE } }
    : { hidden: { y: '100%' }, shown: { y: 0, opacity: 1, transition: ENTER }, gone: () => ({ y: '100%', transition: { ...LEAVE, velocity: speed.current } }) };
  return <>
    <motion.div className="scrim" inert={!present} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={FADE} onClick={onClose} />
    <motion.div ref={ref} className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} inert={!present}
      variants={how} initial="hidden" animate={ready ? 'shown' : 'hidden'} exit="gone" onAnimationComplete={settled}
      drag={reduce ? false : 'y'} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }} dragTransition={DRAG_BACK} dragListener={false} dragControls={drag}
      onDragEnd={(_, i) => { if (i.offset.y > 110 || i.velocity.y > 600) { speed.current = Math.max(0, i.velocity.y); onClose(); } }}>
      <div className="grab" aria-hidden="true" onPointerDown={(e) => drag.start(e)} style={{ touchAction: 'none' }} />
      <div className="row between" style={{ marginBottom: 8, touchAction: 'none' }} onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('button')) drag.start(e); }}>
        {back && <button type="button" className="icon-btn bare" style={{ marginLeft: -12 }} aria-label={`Back to ${back.to}`} onClick={back.go}><Icon name="left" /></button>}
        <h2 className="grow">{title}</h2>
        <button type="button" className="icon-btn bare" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="sheet-body" ref={body}>{children}</div>
    </motion.div>
  </>;
}
/** Segmented choice. The thumb is one element that slides with a transform, so it cannot be mis-measured mid-transition. */
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; label: string }) {
  const i = Math.max(0, options.findIndex((o) => o.v === value));
  return (
    <div className="seg" role="group" aria-label={label}>
      <span className="seg-pill" aria-hidden="true" style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${i * 100}%)` }} />
      {options.map((o) => <button key={o.v} type="button" aria-pressed={o.v === value} onClick={() => { haptic(); onChange(o.v); }}>{o.l}</button>)}
    </div>
  );
}
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return <label className="row between" style={{ minHeight: 48, gap: 16 }}><span className="grow">{label}</span><input type="checkbox" role="switch" className="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /></label>;
}
export function AutoText({ value, onChange, onBlur, placeholder, label, rows = 1, className = 'input' }: { value: string; onChange: (v: string) => void; onBlur?: () => void; placeholder?: string; label: string; rows?: number; className?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; } };
  useLayoutEffect(fit, [value]);
  return <textarea ref={ref} rows={rows} className={className} aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} />;
}
/** Animated number: counts toward the new value so a change reads as a change. */
export function Count({ value, digits = 0 }: { value: number; digits?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(value);
  const reduce = useReduce();
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const from = prev.current; prev.current = value;
    if (reduce || from === value) { el.textContent = value.toFixed(digits); return; }
    const t0 = performance.now(); let raf = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 320); const e = 1 - Math.pow(1 - k, 3); el.textContent = (from + (value - from) * e).toFixed(digits); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, digits, reduce]);
  return <span ref={ref}>{value.toFixed(digits)}</span>;
}
/** Rolling numerals: each digit slides up and the new one arrives from below. */
export function Roll({ value }: { value: number }) {
  const reduce = useReduce();
  return (
    <span aria-hidden="true" style={{ display: 'inline-flex' }}>
      {String(value).split('').map((ch, i) => (
        <span className="roll" key={i}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={ch} initial={reduce ? { opacity: 0 } : { y: '90%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={reduce ? { opacity: 0 } : { y: '-90%', opacity: 0 }} transition={ENTER}>{ch}</motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}
/** A small inline "are you sure" row, used instead of browser dialogs. */
export function Confirm({ text, yes, onYes, onNo, danger }: { text: string; yes: string; onYes: () => void; onNo: () => void; danger?: boolean }) {
  return (
    <div className="notice" role="alertdialog" aria-label={text}>
      <span className="grow" style={{ minWidth: 160 }}>{text}</span>
      <span className="row" style={{ gap: 4 }}>
        <button type="button" className={`btn ${danger ? 'danger' : 'primary'}`} onClick={onYes}>{yes}</button>
        <button type="button" className="btn quiet" onClick={onNo}>Cancel</button>
      </span>
    </div>
  );
}

/** The website's two plain pages (public/privacy.html, public/terms.html). The Android app opens them in the browser, always as they are now. */
const SITE = isNative ? 'https://anarchaotic1.github.io/logplan-app/' : './';
export const PolicyLinks = () => <div className="row policy">
  <a href={`${SITE}privacy.html`} target="_blank" rel="noreferrer">Privacy policy</a><a href={`${SITE}terms.html`} target="_blank" rel="noreferrer">Terms</a>
</div>;
