/** The app's side of the home screen widgets: writes them a small copy of the coming days, takes in what was ticked there, and opens what
 *  was tapped. The widgets themselves are native (android/.../widget). In a browser there are none and all of this does nothing. */
import { create } from 'zustand';
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { addDays, logicalDay, parseISO } from './lib/dates';
import { byType, byTypeDate, kvGet, onDirty, plannedBlocks } from './lib/db';
import type { Block, Habit, HabitLog } from './lib/model';
import type { LogMap } from './lib/habits';
import { COPY_AHEAD, COPY_BACK, COPY_HABIT_DAYS, widgetCopy } from './lib/widget';
import { DEFAULT_PLACE, sunTimes } from './lib/sky';
import { PLAIN_SUN } from './lib/horizon';
import { dayDrawn } from './drawn';
import { applyTicks, type Tick } from './ticks';
import { comingCopies } from './data';
import { isNative, onPause, onResume } from './lib/native';
import { useApp } from './store';

export const WIDGETS = ['horizon', 'dial', 'habits', 'quick'] as const;
export type WidgetKind = (typeof WIDGETS)[number];
export type WidgetTarget = 'today' | 'habits' | 'todo' | 'block' | 'meal';
const native = registerPlugin<{
  /** What was ticked and has not been taken off the list yet. */
  ticks(): Promise<{ ticks: Tick[] }>;
  /** Puts a new copy in place and takes the named ticks off the list, in one step, then draws the widgets again. */
  save(o: { copy: string; done: string[] }): Promise<void>;
  status(): Promise<{ canPin: boolean; placed: Record<WidgetKind, number> }>;
  pin(o: { kind: WidgetKind }): Promise<{ asked: boolean }>;
  preview(o: { kind: WidgetKind; width: number }): Promise<{ image: string; width: number; height: number }>;
  /** What was tapped to open the app, once. */
  opened(): Promise<{ target?: WidgetTarget }>;
  addListener(name: 'open' | 'tick', fn: () => void): Promise<PluginListenerHandle>;
}>('Widgets');

interface W { ready: boolean; canPin: boolean; placed: Partial<Record<WidgetKind, number>>; target: WidgetTarget | null }
export const useWidgets = create<W>(() => ({ ready: false, canPin: false, placed: {}, target: null }));

const toMin = (d: Date) => d.getHours() * 60 + d.getMinutes();
async function build(): Promise<string> {
  const { settings: s } = useApp.getState(), today = logicalDay(new Date(), s.startHour), from = addDays(today, -COPY_BACK), to = addDays(today, COPY_AHEAD);
  const place = s.place.mode === 'default' || !Number.isFinite(s.place.lat) || !Number.isFinite(s.place.lon) ? DEFAULT_PLACE : s.place;
  const locked = s.lock && !s.lockWidgets, logs: Record<string, LogMap> = {};
  let blocks: Block[] = [], habits: Habit[] = [];
  if (!locked) {
    blocks = [...(await plannedBlocks(from, to)), ...(await comingCopies(today, to)).filter((x): x is Block => x.type === 'block')];
    habits = (await byType<Habit>('habit')).filter((h) => !h.archived).sort((a, b) => a.order - b.order);
    for (const l of await byTypeDate<HabitLog>('habitLog', addDays(today, -COPY_HABIT_DAYS), today)) (logs[l.habitId] ||= {})[l.date] = l.value;
  }
  return JSON.stringify(widgetCopy({ today, startHour: s.startHour, look: s.look, space: s.space, locked, blocks, habits, logs,
    sun: (d) => { const noon = parseISO(d); noon.setHours(12); const t = sunTimes(noon, place); return t ? [toMin(t.rise), toMin(t.set)] : [PLAIN_SUN.rise, PLAIN_SUN.set]; } }));
}
let queue: Promise<unknown> = Promise.resolve(), last = '';
/** One after the other: a copy is never written while ticks are being taken in. */
const next = <T>(fn: () => Promise<T>): Promise<T | void> => { const p = queue.then(fn).catch((e) => console.warn('widgets', e)); queue = p; return p; };
async function publish(done: string[] = []) {
  const copy = await build();
  if (copy === last && !done.length) return;
  await native.save({ copy, done });
  last = copy;
}
/** Takes in the ticks from the widgets. The list there is shortened only in the same step that puts the new copy in place, so a widget never falls back to the old state. */
export const takeWidgetTicks = (): Promise<unknown> => (!isNative ? Promise.resolve() : next(async () => {
  const { ticks } = await native.ticks();
  if (!ticks.length) return;
  await applyTicks(ticks, !!(await kvGet('sync', null)));
  await publish(ticks.map((t) => t.n));
}));
const readTarget = async () => { try { const { target } = await native.opened(); if (target) useWidgets.setState({ target }); } catch { /* an older shell */ } };
export async function readWidgets() { try { const { canPin, placed } = await native.status(); useWidgets.setState({ ready: true, canPin, placed }); } catch { useWidgets.setState({ ready: false }); } }
/** Whether the home screen took the question. It asks the person itself and says nothing about the answer. */
export const pinWidget = async (kind: WidgetKind) => { try { return (await native.pin({ kind })).asked; } catch { return false; } };
export const previewWidget = (kind: WidgetKind, width: number) => next(() => publish().then(() => native.preview({ kind, width })));

export async function initWidgets() {
  if (!isNative) return;
  void readTarget(); // what was tapped opens at once; the rest waits until the day is drawn
  void native.addListener('open', () => void readTarget()).catch(() => {});
  void native.addListener('tick', () => void takeWidgetTicks()).catch(() => {}); // the app is on screen beside the home screen
  await dayDrawn();
  let t: ReturnType<typeof setTimeout>, waiting = false;
  const soon = () => { waiting = true; clearTimeout(t); t = setTimeout(flush, 700); }, flush = () => { waiting = false; clearTimeout(t); void next(publish); };
  onDirty(soon);
  let was = useApp.getState().settings;
  useApp.subscribe(({ settings: s }) => { if (s === was) return; const a = was; was = s; if (s.look !== a.look || s.space !== a.space || s.startHour !== a.startHour || s.lock !== a.lock || s.lockWidgets !== a.lockWidgets || s.place !== a.place) soon(); });
  onPause(() => { if (waiting) flush(); });
  onResume(() => { void takeWidgetTicks().then(() => soon()); void readTarget(); });
  await readWidgets();
  soon();
}
