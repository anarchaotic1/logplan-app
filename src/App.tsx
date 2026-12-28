import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { addDays, fmtMin } from './lib/dates';
import { byType, byTypeDate, db, kvGet, kvSet, onDirty, plannedBlocks } from './lib/db';
import type { Block, Habit, HabitLog, Todo } from './lib/model';
import { ENTER, FADE, LEAVE, initPress } from './motion';
import { loadBlocks, primeTabs } from './queries';
import { adherence } from './lib/day';
import { planNotifications } from './lib/notif';
import { onBack, onKeyboard, onNotificationTap, onPause, onResume, unlock } from './lib/native';
import { checkUpdate } from './update';
import { referencedPhotos } from './lib/sync';
import { useLive, useMedia, useNow, useReduce } from './hooks';
import { comingCopies, getFocus } from './data';
import { goToday, innerBack, TABS, useApp, type Tab } from './store';
import { Check, Icon, Mark } from './ui/common';
import { useSun } from './ui/Horizon';
import { baseLook, paint, showLook, useLook } from './look';
import { useHeld } from './fx';
import { Logo } from './ui/Logo';
import { DayView, dateLabel } from './ui/Day';
import { Calendar } from './ui/Calendar';
import { Meals, MealView, PhotoViewer } from './ui/Meals';
import { Habits } from './ui/Habits';
import { SleepTab } from './ui/SleepRecord';
import { Sheets } from './ui/Sheets';
import { MiniRing } from './ui/Ring';
import { SkyBackground } from './ui/Sky';
import { SkyView } from './ui/SkyView';
import { FocusOverlay, TimerBar, TimerNote } from './ui/Focus';
import { LogView } from './ui/Log';
import { ring, useSounds } from './soundctl';
import { openFromNotification, openFromWidget, toggleBlock, toggleTodo } from './ui/act';
import { useWidgets } from './widgetctl';

const LABEL: Record<Tab, string> = { today: 'Today', calendar: 'Calendar', meals: 'Meals', habits: 'Habits', sleep: 'Sleep' };

function Cursor() {
  // Both are moved by `transform` and nothing else. A press only changes how the ring is painted (a halo): it used to grow with `scale`,
  // and a second movement on the moving element threw it toward the bottom right.
  const dot = useRef<HTMLDivElement>(null), ring = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let x = -100, y = -100, rx = x, ry = y, raf = 0, moving = false;
    const loop = () => { rx += (x - rx) * 0.18; ry += (y - ry) * 0.18; if (ring.current) ring.current.style.transform = `translate(${rx}px,${ry}px)`; if (Math.abs(x - rx) + Math.abs(y - ry) > 0.3) raf = requestAnimationFrame(loop); else moving = false; };
    const move = (e: PointerEvent) => { x = e.clientX; y = e.clientY; if (dot.current) dot.current.style.transform = `translate(${x}px,${y}px)`; if (!moving) { moving = true; raf = requestAnimationFrame(loop); } };
    const down = () => ring.current?.classList.add('down'), up = () => ring.current?.classList.remove('down');
    window.addEventListener('pointermove', move, { passive: true }); window.addEventListener('pointerdown', down); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('pointermove', move); window.removeEventListener('pointerdown', down); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, []);
  return <><div ref={ring} className="cursor-ring" aria-hidden="true" /><div ref={dot} className="cursor-dot" aria-hidden="true" /></>;
}
/** Laptop only: today at a glance, with the same one-tap checks as the main pane. */
function Glance() {
  const { today, min } = useNow();
  const blocks = useLive(() => loadBlocks(today), [today], null, 'glance-blocks');
  const todos = useLive(() => byTypeDate<Todo>('todo', today), [today], null, 'glance-todos');
  const held = useHeld((s) => s.rows); // a finished one stays for the moment its finish takes
  if (!blocks || !todos) return <aside className="glance" aria-label="Today at a glance" />;
  const adh = adherence(blocks);
  const next = blocks.filter((b) => (!b.done || held.has(b.id)) && b.title.trim() && b.start + b.dur > min).slice(0, 4);
  const open = todos.filter((t) => !t.done || held.has(t.id)).slice(0, 6);
  return (
    <aside className="glance" aria-label="Today at a glance">
      <span className="label">{dateLabel(today)}</span>
      <button type="button" className="card row" style={{ width: '100%' }} onClick={() => goToday(today)}>
        <MiniRing value={adh?.value ?? 0} size={44} />
        <span className="col" style={{ gap: 0 }}><span className="big-num" style={{ fontSize: '1.625rem' }}>{adh ? `${adh.done}/${adh.n}` : '0'}</span><span className="label">blocks done · {fmtMin(min)}</span></span>
      </button>
      <h2 className="label">Up next</h2>
      <div className="card tight sep">{next.length ? next.map((b) => <div key={b.id} className="row" style={{ gap: 4, minHeight: 52 }}><Check on={b.done} label={`Complete: ${b.title}`} onToggle={(el) => toggleBlock(b, el)} /><span className="do-time">{fmtMin(b.start)}</span><span className="grow small" style={{ overflowWrap: 'anywhere' }}>{b.title}</span></div>) : <p className="empty">Nothing planned next.</p>}</div>
      <h2 className="label">To-dos · {todos.filter((t) => t.done).length}/{todos.length}</h2>
      <div className="card tight sep">{open.map((t) => <div key={t.id} className="row" style={{ gap: 4, minHeight: 52 }}><Check on={t.done} label={`Complete: ${t.text}`} onToggle={(el) => toggleTodo(t, el)} /><span className="grow small">{t.text}</span></div>)}{open.length === 0 && <p className="empty">All clear.</p>}</div>
      <p className="small muted" style={{ marginTop: 'auto', lineHeight: 2 }}><kbd>N</kbd> capture · <kbd>1</kbd>–<kbd>5</kbd> sections · <kbd>T</kbd> today · <kbd>←</kbd><kbd>→</kbd> day · <kbd>/</kbd> search · <kbd>X</kbd> complete the focused row</p>
    </aside>
  );
}

/** "Done: Gym" becomes a tick, the name, and the state under it. Every other message is one line. */
function ToastText({ text }: { text: string }) {
  const m = /^(Done|Not done): ([\s\S]*)$/.exec(text);
  if (!m) return <span className="t-tx"><b>{text}</b></span>;
  return <><span className={`t-ic${m[1] === 'Done' ? ' on' : ''}`} aria-hidden="true">{m[1] === 'Done' && <Mark />}</span><span className="t-tx"><b><span className="sr">{m[1]}: </span>{m[2]}</b><small aria-hidden="true">{m[1]}</small></span></>;
}
/** Leaf components for everything that changes often, so a toast, a spoken line or a sheet never redraws the page under it. */
function ToastZone() {
  const toast = useApp((s) => s.toast), up = useApp((s) => !!s.sheet), reduce = useReduce();
  // Always in the page, so screen readers announce what appears inside.
  return (
    <div className={`toast-zone${up ? ' up' : ''}`} role="status" aria-live="polite">
      <AnimatePresence>
        {toast && <motion.div key={toast.id} className="toast" initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }} animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, ...(reduce ? {} : { y: 4 }), transition: reduce ? FADE : LEAVE }} transition={reduce ? FADE : { ...ENTER, opacity: FADE }}>
          <ToastText text={toast.text} />{toast.action && <button type="button" onClick={() => { toast.action!.run(); useApp.setState({ toast: null }); useApp.getState().announce('Undone'); }}>{toast.action.label}</button>}
          <i className="t-time" aria-hidden="true" style={{ animationDuration: `${toast.ms}ms` }} />
        </motion.div>}
      </AnimatePresence>
    </div>
  );
}
const LiveText = () => <div className="sr" role="status" aria-live="polite">{useApp((s) => s.live)}</div>;
/** Kept mounted while a sheet is open, so focus can return to it when the sheet closes. */
function Fab() {
  const out = useApp((s) => !!s.sheet || s.tab === 'sleep'); // nothing to capture among the nights
  return <button type="button" className={`fab${out ? ' out' : ''}`} aria-label="Quick capture" onClick={() => useApp.getState().open('capture')}><Icon name="plus" size={24} /></button>;
}
/** The section buttons with one highlight that slides between them. Positions are measured when sizes change, never on a tap. */
function Tabs({ side }: { side?: boolean }) {
  const tab = useApp((s) => s.tab), i = TABS.indexOf(tab), { today } = useNow();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number; w: number; h: number }[] | null>(null);
  useLayoutEffect(() => {
    const els = [...ref.current!.querySelectorAll<HTMLElement>('.tab')];
    const measure = () => setPos((c) => { const n = els.map((e) => ({ x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight })); return c && JSON.stringify(c) === JSON.stringify(n) ? c : n; });
    measure();
    const ro = new ResizeObserver(measure);
    els.forEach((e) => ro.observe(e));
    return () => ro.disconnect();
  }, []);
  const p = pos?.[i];
  return (
    <div className="tabs" ref={ref}>
      {p && <span className="pill" aria-hidden="true" style={{ width: p.w, height: p.h, transform: `translate(${p.x}px,${p.y}px)` }} />}
      {TABS.map((t, k) => (
        <button type="button" key={t} className={`tab${tab === t ? ' on' : ''}`} aria-current={tab === t ? 'page' : undefined} onClick={() => (t === 'today' ? goToday(today) : useApp.getState().setTab(t))}>
          <Icon name={t} size={22} />{LABEL[t]}{side && <kbd>{k + 1}</kbd>}
        </button>
      ))}
    </div>
  );
}
const TodayTab = () => <DayView date={useApp((s) => s.date)} onDate={useApp((s) => s.setDate)} mode="today" />;
const PAGES: Record<Tab, () => ReactNode> = { today: TodayTab, calendar: Calendar, meals: Meals, habits: Habits, sleep: SleepTab };
/** The section on screen. It is swapped at once; the new one fades and rises a little while it can already be used. */
const Page = memo(function Page() {
  const tab = useApp((s) => s.tab), P = PAGES[tab];
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => { ref.current!.scrollTop = 0; }, [tab]);
  // Once the page has moved up, the clock of the phone gets a plain ground.
  const scrolled = useRef(false), onScroll = () => { const on = ref.current!.scrollTop > (tab === 'today' ? 90 : 6); if (on !== scrolled.current) { scrolled.current = on; ref.current!.parentElement!.classList.toggle('scrolled', on); } };
  return <main className="main" ref={ref} id="main" onScroll={onScroll}><div key={tab} className="in-tab"><P /></div></main>;
});
/** Whether something covers the whole page (the eclipse of a timer, a meal, a photo, the night sky). A sheet only pauses what loops. */
function useCovered() {
  const focus = useLive(getFocus, [], null, 'focus');
  const over = useApp((s) => !!s.viewer || !!s.mealOpen || !!s.logOpen || !!s.skyOpen), focusHidden = useApp((s) => s.focusHidden);
  return over || (!!focus?.len && !focusHidden);
}
/** Endless movements stand still under anything that covers them and while the app is in the background. */
function LoopPause() {
  const covered = useCovered(), sheet = useApp((s) => !!s.sheet);
  useEffect(() => { document.documentElement.classList.toggle('covered', covered || sheet); }, [covered, sheet]);
  useEffect(() => { const h = () => document.documentElement.classList.toggle('away', document.hidden); document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }, []);
  return null;
}
function Shell({ locked, wide }: { locked: boolean; wide: boolean }) {
  const covered = useCovered();
  return (
    <div className="shell" inert={locked || covered || undefined}>
      {wide && <nav className="side" aria-label="Sections">
        <div className="row" style={{ padding: '0 14px 18px', fontFamily: 'var(--f-head)', fontWeight: 600, fontSize: '1.125rem', gap: 10 }}><Logo size={30} /><span>LOG<span className="muted" style={{ fontWeight: 400 }}>/PLAN</span></span></div>
        <Tabs side />
        <button type="button" className="tab" style={{ marginTop: 'auto' }} onClick={() => useApp.getState().open('settings')}><Icon name="gear" />Settings</button>
      </nav>}
      <Page />
      {wide && <GlancePane />}
      {!wide && <nav className="nav" aria-label="Sections"><Tabs /></nav>}
      <TimerBar />
      <Fab />
    </div>
  );
}
const GlancePane = memo(Glance);
/** Keeps the look on screen in step with what was chosen, with the phone's own setting and with the sun. */
function LookKeeper() {
  const { today, min } = useNow(), sun = useSun(today), phoneLight = useMedia('(prefers-color-scheme: light)');
  const choice = useApp((s) => s.settings.look), space = useApp((s) => s.settings.space);
  const want = space ? 'space' : baseLook(choice, min, sun, phoneLight), first = useRef(true);
  useLayoutEffect(() => { const start = first.current; first.current = false; if (start && useLook.getState().look === want) paint(want); else void showLook(want, !start); }, [want]);
  return null;
}
const eclipseUp = () => !!document.querySelector('.eclipse:not([inert])');

export function App() {
  const ready = useApp((s) => s.ready), lock = useApp((s) => s.settings.lock), largeText = useApp((s) => s.settings.largeText), startHour = useApp((s) => s.settings.startHour);
  const { today } = useNow();
  const reduce = useReduce();
  const wide = useMedia('(min-width: 860px)'), fine = useMedia('(pointer: fine)');
  const [locked, setLocked] = useState(false);
  useLayoutEffect(() => { document.documentElement.classList.toggle('rm', reduce); }, [reduce]);
  useEffect(() => { document.documentElement.classList.toggle('lg', largeText); }, [largeText]);
  useEffect(initPress, []);
  // The other tabs are read ahead once the first one is up, so opening them does not wait for the database.
  useEffect(() => { if (ready) primeTabs(today, useApp.getState().date); }, [ready, today]);
  const askLock = useRef<() => Promise<void>>(async () => {}), open = useRef(false); // open: the lock has been opened since the start
  // App lock: on start and whenever the app returns from the background.
  useEffect(() => {
    if (!ready || !lock) return;
    // The fingerprint prompt, the camera and the file picker are screens of their own, so coming back from them is a "resume" too.
    // Only half a minute away counts as having left. Pause and resume are the app's own events: a system dialog over it does not hide the page.
    let asking = false, left = 0;
    const ask = askLock.current = async () => { if (asking) return; asking = true; setLocked(true); if (await unlock()) { open.current = true; setLocked(false); } asking = false; left = Date.now(); };
    void ask();
    const offs = [onPause(() => { if (!asking) left = Date.now(); }), onResume(() => { if (Date.now() - left > 30000) void ask(); })];
    return () => offs.forEach((off) => off());
  }, [ready, lock]);
  // The app often stays open overnight: whoever was looking at today still is after midnight.
  const lastToday = useRef(today);
  useEffect(() => {
    const was = lastToday.current; lastToday.current = today;
    if (was === today) return;
    useApp.setState((s) => ({ ...(s.date === was ? { date: today } : {}), ...(s.calMonth === `${was.slice(0, 7)}-01` && !s.calDay ? { calMonth: `${today.slice(0, 7)}-01` } : {}) }));
  }, [today]);
  // A tapped reminder opens its day and item.
  useEffect(() => { if (ready) return onNotificationTap((t) => void openFromNotification(t)); }, [ready]);
  useEffect(() => onResume(() => void checkUpdate()), []);
  // A tapped widget opens what it is for, once the lock is open.
  const target = useWidgets((s) => s.target);
  useEffect(() => { if (!target || !ready || locked || (lock && !open.current)) return; useWidgets.setState({ target: null }); openFromWidget(target, today); }, [target, ready, lock, locked, today]);
  // Keep scheduled notifications in step with the data and with the chosen sound (debounced; looks ahead only).
  const sound = useApp((s) => s.settings.sound), ownSound = useSounds((s) => s.own?.row);
  useEffect(() => {
    if (!ready) return;
    let t: ReturnType<typeof setTimeout>;
    const run = async () => {
      const now = new Date(), horizon = addDays(today, 30);
      const habits = await byType<Habit>('habit');
      const doneToday: Record<string, number> = {};
      (await byTypeDate<HabitLog>('habitLog', today)).forEach((l) => (doneToday[l.habitId] = l.value));
      const f = await getFocus(), fb = f?.blockId ? ((await db.rec.get(f.blockId)) as Block | undefined) : undefined;
      const coming = await comingCopies(today, horizon); // repeating items ring too on days that were not opened yet
      await ring(planNotifications({ now, today, startHour, focus: f && { ...f, title: fb?.title || fb?.log || f.title }, habits, doneToday, blocks: [...(await plannedBlocks(today, horizon)), ...coming.filter((x) => x.type === 'block')], todos: [...(await byTypeDate<Todo>('todo', today, horizon)), ...coming.filter((x) => x.type === 'todo')] })).catch(() => {});
    };
    const soon = () => { clearTimeout(t); t = setTimeout(() => void run(), 1500); };
    soon();
    const off = onDirty(soon);
    return () => { clearTimeout(t); off(); };
  }, [ready, today, startHour, sound, ownSound]);
  // Photos removed by the user in an earlier session: drop the bytes now (sync, when connected, also clears the remote copy).
  useEffect(() => {
    if (!ready) return;
    void (async () => {
      const trash = await kvGet<string[]>('photoTrash', []);
      if (!trash.length || (await kvGet('sync', null))) return;
      const used = await referencedPhotos(db);
      await db.photos.bulkDelete(trash.filter((id) => !used.has(id)));
      await kvSet('photoTrash', []);
    })();
  }, [ready]);
  // Android back button: close the photo, a sheet, an opened calendar day, else go to Today, else leave the app.
  useEffect(() => onBack(() => {
    const s = useApp.getState();
    if (s.viewer) { useApp.setState({ viewer: null }); return true; }
    if (eclipseUp()) { useApp.setState({ focusHidden: true }); return true; }
    if (s.skyOpen) { useApp.setState({ skyOpen: null }); return true; }
    if (s.mealOpen) { useApp.setState({ mealOpen: null }); return true; }
    if (s.logOpen) { useApp.setState({ logOpen: null }); return true; }
    if (s.sheet) { s.back(); return true; }
    if (innerBack()) return true;
    if (s.tab === 'calendar' && s.calDay) { s.setCalDay(null); return true; }
    if (s.tab !== 'today' || s.date !== today) { goToday(today); return true; }
    return false;
  }), [today]);
  // Hide the bottom bar while the on-screen keyboard is open.
  useEffect(() => {
    const set = (up: boolean) => document.body.classList.toggle('kb', up);
    const native = onKeyboard(set); // in the Android app the window itself shrinks, so the sizes below never differ
    const vv = window.visualViewport; if (native || !vv) return native || undefined;
    const h = () => set(window.innerHeight - vv.height > 140);
    vv.addEventListener('resize', h); return () => vv.removeEventListener('resize', h);
  }, []);
  // Keyboard shortcuts (laptop). Never while typing.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest('input,textarea,select,[contenteditable],[role=slider]')) return;
      const s = useApp.getState();
      if (s.sheet || s.viewer || s.mealOpen || s.logOpen || s.skyOpen || eclipseUp()) return;
      const k = e.key.toLowerCase();
      const stepDay = (n: number) => { if (s.tab === 'calendar' && s.calDay) s.setCalDay(addDays(s.calDay, n)); else if (s.tab !== 'calendar') s.setDate(addDays(s.date, n)); };
      if (k === 'n') { e.preventDefault(); s.open('capture'); }
      else if (k === '1' || k === 't') goToday(today);
      else if (k >= '2' && k <= '5') s.setTab(TABS[+k - 1]);
      else if (k === '/') { e.preventDefault(); s.setCalDay(null); s.setTab('calendar'); useApp.setState({ calFind: true }); requestAnimationFrame(() => document.querySelector<HTMLInputElement>('input[type=search]')?.focus()); }
      else if (k === 'arrowleft') stepDay(-1);
      else if (k === 'arrowright') stepDay(1);
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [today]);

  if (!ready) return <SkyBackground />;
  return (
    <MotionConfig reducedMotion={reduce ? 'always' : 'never'}>
      <SkyBackground />
      <Shell locked={locked} wide={wide} />
      <div style={{ display: 'contents' }} inert={locked || undefined}>
        <Sheets />
        <MealView />
        <LogView />
        <SkyView />
        <FocusOverlay />
        <PhotoViewer />
        <ToastZone />
      </div>
      <LiveText />
      <LookKeeper />
      <LoopPause />
      <TimerNote />
      {locked && <div className="lock" role="dialog" aria-modal="true" aria-label="Log/Plan is locked">
        <span className="accent"><Icon name="lock" size={40} /></span><h1>Locked</h1>
        <button type="button" className="btn primary" onClick={() => void askLock.current()}>Unlock</button>
      </div>}
      {fine && wide && <Cursor />}
    </MotionConfig>
  );
}
