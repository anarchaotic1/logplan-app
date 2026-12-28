import { describe, expect, it } from 'vitest';
import { layoutHours, type HourItem, type Kind } from '../src/lib/hours';
import { busyOf, firstRange, freeNow, gapAt, movedTo, nowOn, snapTo, withEnd, withStart } from '../src/lib/logs';

const measure = (t: string, bold: boolean) => t.length * (bold ? 8.4 : 7.4);
const it2 = (k: Kind, s: number, l: number, title = 'Something', id = `${k}${s}`): HourItem => ({ id, k, s, l, title, when: '10:00 · 1h' });
const lay = (items: HourItem[], o = {}) => layoutHours(items, { w: 360, from: 0, to: 1440, hour: 72, measure, ...o });

describe('the hour view', () => {
  it('leaves an open day at its plain height', () => {
    const { height, map } = lay([]);
    expect(height).toBe(24 * 72);
    expect(map.y(90)).toBe(108); expect(map.min(108)).toBe(90);
  });
  it('gives every card the room its name needs, and no card covers the name of another', () => {
    const days = [
      [it2('block', 540, 60), it2('log', 540, 60), it2('event', 540, 60)],
      [it2('block', 540, 120, 'Deep work on the review of the timing report'), it2('log', 555, 10), it2('log', 565, 5), it2('log', 570, 5)],
      [it2('log', 0, 5), it2('log', 1435, 5), it2('block', 1430, 60)],
      Array.from({ length: 24 }, (_, i) => it2(i % 2 ? 'log' : 'block', 600 + i * 7, 40)),
    ];
    for (const d of days) for (const w of [328, 640]) for (const hour of [52, 72]) for (const scale of [1, 1.1875]) for (const edit of [false, true]) {
      const { cells, height } = lay(d, { w, hour, scale, edit });
      expect(cells).toHaveLength(d.length);
      for (const [i, c] of cells.entries()) {
        expect(c.room, `${c.id} of ${d.length}`).toBeGreaterThanOrEqual(c.need - 0.01);
        expect(c.top + c.h).toBeLessThanOrEqual(height + 0.01);
        const n = cells[i + 1];
        if (n) expect(n.top).toBeGreaterThanOrEqual(c.top + c.need); // the next one starts under this one's name
      }
    }
  });
  it('turns minutes into pixels and back in a day with a lot in it', () => {
    const { map } = lay([it2('block', 540, 10), it2('log', 545, 10), it2('log', 550, 5)]);
    for (let m = 0; m < 1440; m += 13) expect(map.min(map.y(m))).toBeCloseTo(m, 5);
    for (let m = 1; m < 1440; m++) expect(map.y(m)).toBeGreaterThan(map.y(m - 1));
  });
  it('shows only a part of the day, and cuts what reaches into it', () => {
    const { cells, height } = lay([it2('block', 400, 60), it2('log', 700, 90), it2('event', 1010, 120), it2('block', 1200, 30)], { from: 720, to: 1020 });
    expect(cells.map((c) => c.id)).toEqual(['log700', 'event1010']);
    expect(cells[0].top).toBe(1); expect(cells[1].room).toBeGreaterThanOrEqual(48 - 0.01); expect(height).toBeGreaterThan(5 * 72);
  });
});

describe('the time of an entry', () => {
  const b = (start: number, dur: number, done = true) => ({ id: `b${start}`, start, dur, done });
  const day = { blocks: [b(540, 60), b(780, 60, false), b(900, 60, false)], logs: [{ id: 'l', start: 620, dur: 40 }], events: [{ start: 1020, dur: 60 }, { start: 0, dur: 1440, allDay: true }] };
  const busy = busyOf(day, 880);
  it('a block that was not done leaves its time free once it is over', () => { expect(busy).toEqual([[540, 600], [620, 660], [900, 960], [1020, 1080]]); });
  it('starts with the time since the last thing ended', () => {
    expect(freeNow([[540, 600]], 0, 660)).toEqual({ s: 600, l: 60 });
    expect(freeNow([[540, 600]], 0, 605)).toBeNull();
    expect(freeNow([[540, 600]], 0, 900)).toEqual({ s: 840, l: 60 }); // more than three hours: only the last one
    expect(freeNow([], 0, 20)).toEqual({ s: 0, l: 20 });
    expect(firstRange([[540, 600], [630, 700]], 0, 690)).toEqual({ s: 600, l: 30 });
    expect(firstRange(busyOf(day, 1440 + 600), 0, 1440 + 600).s).toBe(1080);
    expect(firstRange([], 0, 3)).toEqual({ s: 0, l: 5 });
  });
  it('a tap on an hour takes the free time around it', () => {
    expect(gapAt(busy, 610, 0, 880)).toEqual({ s: 600, l: 20 });
    expect(gapAt(busy, 725, 0, 880)).toEqual({ s: 720, l: 60 }); // a lot is free there
    expect(gapAt(busy, 555, 0, 880).s).toBeGreaterThanOrEqual(540);
    const late = gapAt([], 878, 0, 880); expect(late.s + late.l).toBeLessThanOrEqual(880);
  });
  it('never ends after now, may cross midnight, and stays at least five minutes long', () => {
    expect(withEnd({ s: 600, l: 30 }, 900, 0, 880)).toEqual({ s: 600, l: 280 });
    expect(withEnd({ s: 1410, l: 20 }, 30, 0, 3000)).toEqual({ s: 1410, l: 60 });
    expect(withStart({ s: 600, l: 30 }, 700, 0, 880)).toEqual({ s: 700, l: 30 });
    expect(withStart({ s: 600, l: 30 }, 879, 0, 880)).toEqual({ s: 875, l: 5 });
    expect(withStart({ s: 600, l: 60 }, 610, 0, 880)).toEqual({ s: 610, l: 50 });
    expect(movedTo({ s: 600, l: 60 }, 860, 0, 880)).toEqual({ s: 820, l: 60 });
    expect(movedTo({ s: 600, l: 60 }, -20, 0, 880)).toEqual({ s: 0, l: 60 });
  });
  it('holds on to the edges of what is there', () => {
    expect(snapTo(604, busy, 880)).toBe(600); expect(snapTo(612, busy, 880)).toBe(610); expect(snapTo(876, busy, 878)).toBe(878); expect(snapTo(702, busy, 880)).toBe(700);
  });
  it('counts the clock from the day it is asked for', () => {
    expect(nowOn('2026-11-14', '2026-11-14', 860)).toBe(860);
    expect(nowOn('2026-11-13', '2026-11-14', 20)).toBe(1460);
    expect(nowOn('2026-11-14', '2026-11-14', 60, 4)).toBe(1500);
    expect(nowOn('2026-11-15', '2026-11-14', 860)).toBeLessThan(0);
  });
});
