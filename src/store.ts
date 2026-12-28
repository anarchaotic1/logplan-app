import { create } from 'zustand';
import { isoDate, logicalDay, type ISODate } from './lib/dates';
import { kvGet, kvSet } from './lib/db';
import { DAY_PARTS, type DayPart } from './lib/day';
import { CATS } from './lib/model';
import { setHaptics } from './lib/native';
import type { SoundSetting } from './lib/sounds';

export type Tab = 'today' | 'calendar' | 'meals' | 'habits' | 'sleep';
export const TABS: Tab[] = ['today', 'calendar', 'meals', 'habits', 'sleep'];
export interface Settings {
  name: string; startHour: number; lock: boolean; remindLead: number; sleepTarget: number;
  /** 'system' follows the phone's "remove animations" setting; the other two override it. */
  motion: 'system' | 'reduce' | 'full'; haptics: boolean; largeText: boolean; cats: string[];
  /** v2.2: `sky` chose between the night sky and a ring until 2.4; nothing reads it since 2.5, it is kept for older versions. `showCalories` and `macroTargets` (grams a day) are kept in the same way since 2.5.3, for Pro Mode. Also new in 2.2:
   *  the length of a focus session (nothing reads it since 2.9: a timer is as long as its block), and where the sky is computed for ('default' = Bengaluru; the position never leaves the device unless settings sync). */
  sky: boolean; showCalories: boolean; macroTargets: { protein: number; carbs: number; fat: number }; focusLen: number;
  place: { mode: 'default' | 'device' | 'manual'; lat: number; lon: number };
  /** The order of the parts of a day, the same on every day. Read it through dayOrder(). */
  dayOrder: DayPart[];
  /** v2.6: the look. 'phone' follows the phone's own light or dark setting, 'sunset' is light from sunrise to sunset. The hidden space look
   *  lies on top of it: `space` is whether it is on, `spaceFound` whether it was ever found (only then do the Settings mention it). */
  look: LookChoice; space: boolean; spaceFound: boolean;
  /** v2.7: with the app lock on, the home screen widgets show no entries unless this is on. */
  lockWidgets: boolean;
  /** v2.9: the hours on Today are folded to their top line. */
  hoursFolded: boolean;
  /** The sound of reminders in the Android app. */
  sound: SoundSetting;
}
export type LookChoice = 'dark' | 'light' | 'phone' | 'sunset';
export const DEFAULTS: Settings = { name: '', startHour: 0, lock: false, remindLead: 10, sleepTarget: 480, motion: 'system', haptics: true, largeText: false, cats: [...CATS],
  sky: true, showCalories: false, macroTargets: { protein: 90, carbs: 260, fat: 70 }, focusLen: 25, place: { mode: 'default', lat: 12.97, lon: 77.59 }, dayOrder: [...DAY_PARTS],
  look: 'dark', space: false, spaceFound: false, lockWidgets: false, hoursFolded: false, sound: { all: 'phone', each: false } };
/** `back` is the sheet this one was opened from, `n` counts the openings: one that opens while the last one still leaves starts anew. */
export interface SheetState { kind: string; props?: any; back?: SheetState; n?: number }
export interface Toast { id: number; text: string; ms: number; action?: { label: string; run: () => void } }

interface State {
  tab: Tab; date: ISODate; calDay: ISODate | null; calMonth: ISODate; viewer: { mealId: string; photoId: string } | null; /** The eclipse of the timer is not on screen. */ focusHidden: boolean; /** Today shows the hour view or another page of its own. */ deep: boolean; mealOpen: string | null;
  /** One logged entry on a page of its own; `fresh` is one that was only just made. */
  logOpen: { id: string; fresh?: boolean } | null;
  /** The night sky: the day it belongs to, and the point on screen it opens from. */
  skyOpen: { date: ISODate; x: number; y: number } | null;
  /** The night the Sleep tab opens on (the last one when null), and whether it can be changed at once. */
  night: { date: ISODate; edit?: boolean } | null;
  /** The search box of the Calendar is open. */
  calFind: boolean;
  sheet: SheetState | null; toast: Toast | null; live: string; settings: Settings; ready: boolean;
  setTab(t: Tab): void; setDate(d: ISODate): void; setCalDay(d: ISODate | null): void; open(kind: string, props?: any): void; close(): void;
  /** One level deeper in the open sheet, and back up (closes the sheet at the top level). */
  go(kind: string, props?: any): void; back(): void;
  say(text: string, action?: Toast['action']): void; announce(text: string): void;
  setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void; load(): Promise<void>;
}
/** True when movement should be replaced by short fades: the in-app setting wins, otherwise the system setting. */
export function reducedNow(): boolean {
  const m = useApp.getState().settings.motion;
  return m === 'reduce' || (m === 'system' && typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
}
/** What the Android back button (and a second tap on Today) closes first inside a page, like the hour view. */
let inner: (() => void) | null = null;
export const setInnerBack = (f: (() => void) | null) => { inner = f; };
export const innerBack = () => { if (!inner) return false; inner(); return true; };
/** Opens Today on today's date; when it is already there, goes back to its top. */
export function goToday(today: ISODate) {
  const s = useApp.getState();
  if (s.tab === 'today' && s.date === today) { if (!innerBack()) document.getElementById('main')?.scrollTo({ top: 0, behavior: reducedNow() ? 'auto' : 'smooth' }); return; }
  if (s.tab === 'today') innerBack();
  useApp.setState({ tab: 'today', date: today });
}
const monthOf = (d: ISODate) => `${d.slice(0, 7)}-01`;
let opener: HTMLElement | null = null;
let openings = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export const useApp = create<State>((set, get) => ({
  tab: 'today', date: isoDate(new Date()), calDay: null, calMonth: monthOf(isoDate(new Date())), viewer: null, focusHidden: true, deep: false, mealOpen: null, logOpen: null, skyOpen: null, night: null, calFind: false,
  sheet: null, toast: null, live: '', settings: DEFAULTS, ready: false,
  // Tabs swap at once and nothing is held back while a page settles, so quick taps always end on the last one.
  setTab: (tab) => { if (tab !== get().tab) set({ tab, night: null }); },
  setDate: (date) => { if (date !== get().date) set({ date }); },
  setCalDay: (calDay) => set(calDay ? { calDay, calMonth: monthOf(calDay) } : { calDay }),
  // The control that opened a sheet gets focus back when the sheet closes (it may be hidden while the sheet is up).
  open: (kind, props) => { if (!get().sheet) opener = document.activeElement as HTMLElement | null; const now = get().sheet; set({ sheet: { kind, props, n: now ? now.n : ++openings } }); },
  close: () => { set({ sheet: null }); const el = opener; opener = null; requestAnimationFrame(() => { if (el?.isConnected && !get().sheet) el.focus({ preventScroll: true }); }); },
  go: (kind, props) => { const back = get().sheet; if (back) set({ sheet: { kind, props, back, n: back.n } }); else get().open(kind, props); },
  back: () => { const b = get().sheet?.back; if (b) set({ sheet: b }); else get().close(); },
  say: (text, action) => {
    clearTimeout(toastTimer);
    const id = Date.now(), ms = action ? 7000 : 3000;
    set({ toast: { id, text, ms, action } });
    toastTimer = setTimeout(() => { if (get().toast?.id === id) set({ toast: null }); }, ms);
  },
  // Screen readers only announce a change, so the same sentence twice in a row gets an invisible suffix.
  announce: (text) => set({ live: text === get().live ? `${text} ` : text }),
  setSetting: (k, v) => { const settings = { ...get().settings, [k]: v }; set({ settings }); setHaptics(settings.haptics); void kvSet('settings', settings); },
  load: async () => {
    const saved = await kvGet<Partial<Settings>>('settings', {});
    const lead = await kvGet<number | null>('remindLead', null);
    const settings = { ...DEFAULTS, ...(lead != null ? { remindLead: lead } : {}), ...saved };
    setHaptics(settings.haptics);
    const date = logicalDay(new Date(), settings.startHour);
    set({ settings, date, calMonth: monthOf(date) }); // `ready` is set at the end of the start (src/main.tsx), when everything the first frame needs is here
  },
}));
