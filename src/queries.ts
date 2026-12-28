/** What each screen reads, as one bundle per screen, so everything on it arrives in the same frame. */
import { addDays, monthGrid, mondayOf, parseISO, type ISODate } from './lib/dates';
import { byType, byTypeDate, db, plannedBlocks } from './lib/db';
import { ANY_DAY } from './lib/model';
import type { Block, Countdown, Habit, HabitLog, Journal, Meal, MealCat, Recurring, Sleep, Template, Todo, WeekReview } from './lib/model';
import type { LogMap } from './lib/habits';
import { carryCandidates, ensureRecurring } from './data';
import { idle, prime } from './hooks';

const byStart = (a: Block, b: Block) => a.start - b.start;
export const loadBlocks = async (date: ISODate) => (await plannedBlocks(date)).sort(byStart);
/** A day's blocks and, apart from them, what was logged on it. */
export const loadHours = async (date: ISODate): Promise<{ blocks: Block[]; logs: Block[] }> => {
  const all = (await byTypeDate<Block>('block', date)).sort(byStart);
  return { blocks: all.filter((b) => !b.logged), logs: all.filter((b) => b.logged) };
};
const activeHabits = async () => (await byType<Habit>('habit')).filter((h) => !h.archived).sort((a, b) => a.order - b.order);

/** The blocks of the seven days from a Monday on, and the nights of the last 60 days. */
export const loadWeek = (monday: ISODate) => () => plannedBlocks(monday, addDays(monday, 6));
/** A week with the one before it, and the two lines that were written about it. */
export const loadLook = (monday: ISODate) => async () => {
  const [blocks, r] = await Promise.all([byTypeDate<Block>('block', addDays(monday, -7), addDays(monday, 6)), db.rec.get(`wr:${monday}`)]);
  return { blocks: blocks.filter((b) => b.done), review: r && !r.deleted ? (r as WeekReview) : null };
};
export const loadNight = (date: ISODate) => async () => { const s = await db.rec.get(`sleep:${date}`); return s && !s.deleted ? (s as Sleep) : null; };
export const loadNights = (today: ISODate) => () => byTypeDate<Sleep>('sleep', addDays(today, -59), today);

export interface DayData { blocks: Block[]; logs: Block[]; todos: Todo[]; /** The to-dos without a day, only with today. */ any: Todo[]; carry: Todo[]; countdowns: Countdown[]; journal: string; sleep: Sleep | null; habits: Habit[]; weekLogs: HabitLog[]; meals: Meal[] }
export type DayMode = 'today' | 'calendar';
/** The query name carries what else changes the answer: whether the day is today, and whether habits and meals are shown. */
export const dayName = (mode: DayMode, isToday: boolean) => `day:${mode}${isToday ? ':now' : ''}`;
export const loadDay = (date: ISODate, isToday: boolean, mode: DayMode) => async (): Promise<DayData> => {
  const cal = mode === 'calendar', mon = mondayOf(date);
  const [{ blocks, logs }, todos, any, carry, countdowns, j, s, habits, weekLogs, meals] = await Promise.all([
    loadHours(date), byTypeDate<Todo>('todo', date), isToday ? byTypeDate<Todo>('todo', ANY_DAY) : [], isToday ? carryCandidates(date) : [], byType<Countdown>('countdown'),
    db.rec.get(`journal:${date}`), db.rec.get(`sleep:${date}`),
    cal ? activeHabits() : [], cal ? byTypeDate<HabitLog>('habitLog', mon, addDays(mon, 6)) : [], cal ? loadMeals(date)() : [],
  ]);
  return { blocks, logs, todos, any, carry, countdowns, journal: j && !j.deleted ? (j as Journal).intention : '', sleep: s && !s.deleted ? (s as Sleep) : null, habits, weekLogs, meals };
};
/** Repeating items of a day from today on are written before that day is first shown, so they do not pop in afterwards. */
const ensured = new Set<ISODate>();
export const ensureDay = async (date: ISODate) => { await ensureRecurring(date); ensured.add(date); };

export const loadMeals = (date: ISODate) => async () => (await byTypeDate<Meal>('meal', date)).sort((a, b) => a.time - b.time);
export const loadMealsScreen = (date: ISODate) => async () => { const [meals, cat] = await Promise.all([loadMeals(date)(), byType<MealCat>('mealCat')]); return { meals, cat }; };

export const loadMonth = (month: ISODate) => async () => {
  const d = parseISO(month), g = monthGrid(d.getFullYear(), d.getMonth());
  const [blocks, meals, sleeps, countdowns] = await Promise.all([byTypeDate<Block>('block', g[0], g[41]), byTypeDate<Meal>('meal', g[0], g[41]), byTypeDate<Sleep>('sleep', g[0], g[41]), byType<Countdown>('countdown')]);
  return { grid: g, blocks: blocks.filter((b) => !b.logged), logs: blocks.filter((b) => b.logged), meals, sleeps, countdowns };
};
export const loadSetup = async () => {
  const [templates, rules, countdowns] = await Promise.all([byType<Template>('template'), byType<Recurring>('recurring'), byType<Countdown>('countdown')]);
  return { templates, rules, countdowns: countdowns.sort((a, b) => (a.target < b.target ? -1 : 1)) };
};

const logMaps = (logs: HabitLog[]) => { const m: Record<string, LogMap> = {}; for (const l of logs) (m[l.habitId] ||= {})[l.date] = l.value; return m; };
export const loadHabits = (today: ISODate) => async () => {
  const [habits, logs] = await Promise.all([activeHabits(), byTypeDate<HabitLog>('habitLog', addDays(today, -420), today)]);
  return { habits, logs: logMaps(logs) };
};
/** One habit with its whole history. `h` is undefined when it does not exist. */
export const loadHabitInfo = (id: string, today: ISODate) => async () => {
  const [h, logs] = await Promise.all([db.rec.get(id) as Promise<Habit | undefined>, byTypeDate<HabitLog>('habitLog', addDays(today, -3700), today)]);
  return { h, log: logMaps(logs.filter((l) => l.habitId === id))[id] || {} };
};

/** Once the first screen is up and the phone is idle: read what the other tabs show first. */
export function primeTabs(today: ISODate, date: ISODate) {
  idle(() => { void (async () => {
    await prime('month', `${today.slice(0, 7)}-01`, loadMonth(`${today.slice(0, 7)}-01`));
    await prime('meals', date, loadMealsScreen(date));
    await prime('habits', today, loadHabits(today));
    await prime('nights', today, loadNights(today));
    await prime('night', today, loadNight(today));
  })(); });
}
/** The days on either side of the one on screen. A later day whose repeating items were never written is left alone. */
export function primeAround(date: ISODate, today: ISODate, mode: DayMode) {
  idle(() => { for (const d of [addDays(date, -1), addDays(date, 1)]) if (d < today || ensured.has(d)) void prime(dayName(mode, d === today), d, loadDay(d, d === today, mode)); });
}
