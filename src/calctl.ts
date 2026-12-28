/** The phone's calendars inside the app: permission, reading, what is shown, and the copy the website gets.
 *  On Android the events come from the phone itself (PhoneCalendarPlugin.java), which can only read. The website has only what a phone sent. */
import { create } from 'zustand';
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { addDays, logicalDay, mondayOf, momentOf, type ISODate } from './lib/dates';
import { kvGet, kvSet } from './lib/db';
import { CAL_PREFS, eventDays, markMoved, shownEvents, type CalEvent, type CalPrefs, type EventDays, type PhoneCal, type RawEvent } from './lib/phonecal';
import { readEvents, sendEvents } from './lib/calsync';
import type { RemoteStore } from './lib/sync';
import { isNative, onResume } from './lib/native';
import { useApp } from './store';

type Access = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale';
const phone = registerPlugin<{
  access(): Promise<{ calendar: Access }>;
  ask(): Promise<{ calendar: Access }>;
  calendars(): Promise<{ calendars: PhoneCal[] }>;
  events(o: { from: number; to: number }): Promise<{ events: RawEvent[] }>;
  open(o: { id: string; begin: number; end: number }): Promise<void>;
  settings(): Promise<void>;
  addListener(name: 'changed', fn: () => void): Promise<PluginListenerHandle>;
}>('PhoneCalendar');

interface C { prefs: CalPrefs; /** Android lets the app read the calendars. Always false on the website. */ allowed: boolean; /** Android will not ask again: only its settings can change it. */ blocked: boolean;
  cals: PhoneCal[]; days: EventDays; /** When the phone sent what the website shows ('' = nothing here). */ sentAt: string }
export const useCal = create<C>(() => ({ prefs: CAL_PREFS, allowed: false, blocked: false, cals: [], days: {}, sentAt: '' }));
const get = useCal.getState;

/** Weeks that have been read since the last change, by their Monday, so that opening another day reads only what is new, and weeks that were asked
 *  for and are on their way: a refresh that overtakes the one that was to read them takes them along. */
let weeks = new Set<ISODate>(), asked = new Set<ISODate>(), seen: { date: ISODate; at: Record<string, number> } = { date: '', at: {} };
let changed: () => void = () => {};
/** Tells sync that what the website gets may be different now. */
export const onCalChange = (fn: () => void) => { changed = fn; };
const now = () => { const { startHour } = useApp.getState().settings; return { startHour, today: logicalDay(new Date(), startHour) }; };

export async function setCal(p: Partial<CalPrefs>) {
  const prefs = { ...get().prefs, ...p };
  useCal.setState({ prefs });
  await kvSet('cal', prefs);
  changed();
}
/** The days from yesterday to two weeks ahead stay in the app's storage, so that Today has its events in the first frame. */
async function keep() {
  const { today } = now(), { days, prefs, allowed } = get(), to = addDays(today, 14);
  await kvSet('calDays', prefs.on && allowed ? Object.fromEntries(Object.entries(days).filter(([d]) => d >= addDays(today, -1) && d <= to)) : {});
}
async function readDays(from: ISODate, to: ISODate): Promise<EventDays> {
  const { startHour } = now();
  const { events } = await phone.events({ from: +momentOf(addDays(from, -1), 0), to: +momentOf(addDays(to, 2), 0) });
  return eventDays(events, get().cals, from, to, startHour);
}
let turn = 0;
/** Reads the calendars again: at the start, on return, and when Android says that something in them changed. */
export async function refreshCalendar() {
  if (!isNative || !get().prefs.on) return;
  const mine = ++turn;
  try {
    const allowed = (await phone.access()).calendar === 'granted';
    if (!allowed) { weeks.clear(); asked.clear(); useCal.setState({ allowed, cals: [], days: {} }); await keep(); changed(); return; }
    const { today } = now(), { calendars } = await phone.calendars();
    if (mine !== turn) return;
    useCal.setState({ allowed, blocked: false, cals: calendars });
    // The weeks around today and the whole month that Calendar opens with, so its birthdays are there at once.
    const mon = mondayOf(today), month = mondayOf(`${today.slice(0, 7)}-01`), near: ISODate[] = [];
    for (let w = month < addDays(mon, -7) ? month : addDays(mon, -7); w <= addDays(mon, 14) || w <= addDays(month, 35); w = addDays(w, 7)) near.push(w);
    const want = [...new Set([...near, ...weeks, ...asked])].sort();
    const days: EventDays = {};
    // Weeks that follow each other are one question to Android.
    for (let i = 0; i < want.length;) { let j = i; while (want[j + 1] === addDays(want[j], 7)) j++; Object.assign(days, await readDays(want[i], addDays(want[j], 6))); i = j + 1; }
    if (mine !== turn) return;
    if (seen.date !== today) seen = { date: today, at: {} };
    const had = Object.keys(seen.at).length;
    if (days[today]) days[today] = markMoved(days[today], seen.at);
    if (Object.keys(seen.at).length !== had) void kvSet('calSeen', seen);
    weeks = new Set(want); for (const w of want) asked.delete(w);
    const same = JSON.stringify(days) === JSON.stringify(get().days);
    if (!same) useCal.setState({ days });
    await keep();
    if (!same) changed();
  } catch (e) { console.warn('calendar', e); } // the events of last time stay
}
/** Asks for the week of a day (and the ones to `to`) unless it is here already. */
export function needDay(date: ISODate, to = date) {
  if (!isNative || !get().prefs.on || !get().allowed) return;
  const more: ISODate[] = [];
  for (let w = mondayOf(date); w <= to; w = addDays(w, 7)) if (!weeks.has(w) && !asked.has(w)) more.push(w);
  if (!more.length) return;
  for (const w of more) asked.add(w);
  void refreshCalendar();
}

/** Turns the calendars on: Android asks the person once. Returns whether the app may read them. */
export async function askCalendar(): Promise<boolean> {
  let a: Access = 'denied';
  try { a = (await phone.access()).calendar; const first = a !== 'granted'; if (first) a = (await phone.ask()).calendar; } catch (e) { console.warn('calendar', e); }
  const allowed = a === 'granted';
  useCal.setState({ allowed, blocked: a === 'denied' });
  if (!allowed) return false;
  // The first time, it starts with the calendars that the phone's own calendar app shows. They are asked for here and not taken from a refresh:
  // the end of Android's question is a return to the app, which refreshes too, and only the last refresh counts.
  let off = get().prefs.off;
  if (!(await kvGet('calChosen', false))) try { off = (await phone.calendars()).calendars.filter((c) => c.shown === false).map((c) => c.id); await kvSet('calChosen', true); } catch (e) { console.warn('calendar', e); }
  await setCal({ on: true, invite: false, off });
  await refreshCalendar();
  return true;
}
export async function stopCalendar(): Promise<() => Promise<void>> {
  const was = get().prefs;
  turn++;
  await setCal({ on: false });
  weeks.clear(); asked.clear(); seen = { date: '', at: {} };
  useCal.setState({ days: {} });
  await kvSet('calDays', {}); await kvSet('calSeen', seen);
  return async () => { await setCal(was); await refreshCalendar(); };
}
export const openInCalendar = (e: CalEvent) => { if (e.open) void phone.open(e.open).catch(() => useApp.getState().say('No calendar app opened it.')); };
export const openAppSettings = () => void phone.settings().catch(() => {});

/** Part of every sync. A phone sends what it shows, from a month back to two months ahead, or takes it away again; the website fetches it. */
export async function syncCalendar(remote: RemoteStore, key: CryptoKey) {
  if (!isNative) {
    const f = await readEvents(remote, key), had = get().sentAt;
    if ((f?.at ?? '') === had) return;
    await kvSet('calSent', f);
    useCal.setState({ days: f?.days ?? {}, sentAt: f?.at ?? '' });
    return;
  }
  const { prefs, allowed } = get(), sent = await kvGet('calSentMark', '');
  let days: EventDays | null = null;
  if (prefs.on && prefs.web && allowed) {
    const { today } = now(), all = await readDays(addDays(today, -31), addDays(today, 60));
    days = {};
    for (const d of Object.keys(all).sort()) { const list = shownEvents(all[d], prefs).map(({ open: _o, ...e }) => { void _o; return e; }); if (list.length) days[d] = list; }
  } else if (!sent) return;
  const mark = await sendEvents(remote, key, days, sent);
  if (mark !== sent) await kvSet('calSentMark', mark);
}
/** Sync was set up again or disconnected: what this phone believes to be in Drive no longer counts, and the website forgets what it was sent. */
export async function forgetSentEvents() {
  await kvSet('calSentMark', '');
  if (isNative) return;
  await kvSet('calSent', null);
  useCal.setState({ days: {}, sentAt: '' });
}

/** Before the first frame: the choices and the events of last time. */
export async function loadCalendar() {
  const prefs = { ...CAL_PREFS, on: !isNative, ...(await kvGet<Partial<CalPrefs>>('cal', {})) }; // the website shows whatever a phone sends
  if (isNative) {
    const on = prefs.on;
    seen = await kvGet('calSeen', seen);
    useCal.setState({ prefs, allowed: on, days: on ? await kvGet<EventDays>('calDays', {}) : {} });
  } else {
    const f = await kvGet<{ at: string; days: EventDays } | null>('calSent', null);
    useCal.setState({ prefs, days: f?.days ?? {}, sentAt: f?.at ?? '' });
  }
}
export function initCalendar() {
  if (!isNative) return;
  let t: ReturnType<typeof setTimeout>;
  const soon = (ms: number) => { clearTimeout(t); t = setTimeout(() => void refreshCalendar(), ms); };
  onResume(() => soon(150));
  void phone.addListener('changed', () => soon(500)).catch(() => {}); // calendar apps write several times for one change
  let last = now();
  setInterval(() => { const n = now(); if (n.today !== last.today || n.startHour !== last.startHour) { last = n; void refreshCalendar(); } }, 30000);
  void refreshCalendar();
}
