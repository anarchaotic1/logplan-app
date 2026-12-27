import { describe, expect, it } from 'vitest';
import { baseLook } from '../src/look';
import { flightPath, PLAIN_SUN, pos, skyColors, skyPart } from '../src/lib/horizon';
import { sleepStats, toNight } from '../src/lib/nights';
import { FOOD, foodOf } from '../src/lib/food';
import { addDays } from '../src/lib/dates';
import { DEFAULTS } from '../src/store';

describe('which look shows', () => {
  const sun = { rise: 390, set: 1080 };
  it('dark is what everyone starts with, and space is neither on nor mentioned', () => { expect(DEFAULTS).toMatchObject({ look: 'dark', space: false, spaceFound: false }); });
  it('always dark, always light, as the phone, or with the sun', () => {
    expect([baseLook('dark', 720, sun, true), baseLook('light', 60, sun, false)]).toEqual(['dark', 'light']);
    expect([baseLook('phone', 720, sun, true), baseLook('phone', 720, sun, false)]).toEqual(['light', 'dark']);
    expect([389, 390, 1079, 1080].map((m) => baseLook('sunset', m, sun, false))).toEqual(['dark', 'light', 'light', 'dark']);
    expect(baseLook('sunset', 720, null, true)).toBe('dark'); // no sunrise that day
    expect(baseLook('something new' as any, 720, sun, true)).toBe('dark');
  });
});

describe('the top of Today', () => {
  it('the sun climbs from sunrise to sunset and the moon crosses the night, also past midnight', () => {
    const s = { rise: 400, set: 1080 };
    expect(skyPart(400, s)).toBe(0); expect(skyPart(740, s)).toBe(0.5);
    const night = [1080, 1200, 1439, 0, 200, 399].map((m) => skyPart(m, s));
    expect(night).toEqual([...night].sort((a, b) => a - b)); expect(night[0]).toBe(0); expect(night[5]).toBeLessThan(1);
    expect(pos(0.5)).toEqual([50, 68]);
  });
  it('has a colour for every minute, in both looks, for any length of day', () => {
    for (const sun of [PLAIN_SUN, { rise: 240, set: 1300 }, { rise: 560, set: 900 }, { rise: 1, set: 1439 }]) for (const look of ['dark', 'light'] as const) for (const m of [null, 0, 1, 239, 400, 720, 1080, 1320, 1439]) for (const c of skyColors(m, look, sun)) expect(c).toMatch(/^rgb\(\d{1,3},\d{1,3},\d{1,3}\)$/);
  });
  it('the flight path holds every block of the day, however early or late, and a day that starts at another hour', () => {
    const empty = flightPath([]);
    expect([empty(0), empty(390), empty(870), empty(1350), empty(1439)]).toEqual([0, 0, 0.5, 1, 1]);
    const early = [{ start: 300, dur: 30 }, { start: 1410, dur: 60 }], p = flightPath(early);
    expect(p(300)).toBeGreaterThan(0); expect(p(1410)).toBeLessThan(1);
    const night = [{ start: 600, dur: 60 }, { start: 90, dur: 60 }], q = flightPath(night, 4); // 01:30 belongs to the end of this day
    expect(q(90)).toBeGreaterThan(q(1380)); expect(q(90)).toBeLessThan(1); expect(q(600)).toBeLessThan(q(1380));
  });
});

describe('the sleep record', () => {
  const today = '2026-12-27', night = (ago: number, bed: number, wake: number) => toNight({ date: addDays(today, -ago), bed, wake });
  it('puts bedtimes before and after midnight on one line', () => {
    expect(night(0, 1395, 405)).toMatchObject({ b: -45, w: 405, dur: 450 });
    expect(night(0, 30, 480)).toMatchObject({ b: 30, w: 480, dur: 450 });
    expect(night(0, 600, 1020)).toMatchObject({ b: 600, w: 1020, dur: 420 }); // slept in the day
  });
  it('averages only the nights that were logged, and says nothing it cannot know', () => {
    expect(sleepStats([], today, 7, 480)).toBeNull();
    expect(sleepStats([night(9, 1380, 420)], today, 7, 480)).toBeNull();
    const one = sleepStats([night(2, 1380, 420)], today, 7, 480)!;
    expect(one).toMatchObject({ n: 1, avg: 480, hit: 1, change: null, weekend: null, longest: null, shortest: null, bedOff: 0 });
    const two = sleepStats([night(1, 1410, 420), night(2, 30, 420)], today, 7, 480)!; // 23:30 and 00:30 average to midnight, not to noon
    expect(two).toMatchObject({ bed: 0, wake: 420, avg: 420, hit: 0, bedOff: 30 });
  });
  it('compares with the days before, weekends with weekdays, and finds the longest and the shortest', () => {
    const all = Array.from({ length: 14 }, (_, i) => night(i, 1380, i < 7 ? 420 : 390)); all[3] = night(3, 1380, 300); all[0] = night(0, 1380, 540);
    const s = sleepStats(all, today, 7, 480)!;
    expect(s.n).toBe(7); expect(s.change).toBe(30); expect(s.longest).toBe(today); expect(s.shortest).toBe(addDays(today, -3)); expect(s.weekend).toBe(84);
    expect(s.hit).toBe(6);
  });
});

describe('food on a plate', () => {
  it('knows common meals by their words, and gives everything else the covered dish', () => {
    const names = { 'Idli and sambar': 'idli', 'Masala DOSA': 'dosa', 'Veg thali': 'thali', 'Dal rice': 'rice', 'Boiled eggs': 'egg', 'Banana and nuts': 'banana', 'Filter coffee': 'tea', Xyz: 'dish', '': 'dish' };
    for (const [n, k] of Object.entries(names)) expect(foodOf(n), n).toBe(k);
    for (const [k, [, a, b]] of Object.entries(FOOD)) for (const d of [a, b]) expect(d, k).not.toMatch(/NaN|undefined/);
  });
});
