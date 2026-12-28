import { describe, expect, it } from 'vitest';
import type { Block } from '../src/lib/model';
import { readyWeek, weekSum } from '../src/lib/week';

const b = (id: string, date: string, dur: number, o: Partial<Block> = {}): Block => ({ id, type: 'block', updatedAt: '', date, start: 540, dur, title: id, log: '', cat: 'Work', done: true, ...o });
describe('the look back on a week', () => {
  const CATS = ['Work', 'Study', 'Health', 'Life', 'Rest'];
  it('adds up what was done and what was logged, and nothing else', () => {
    const w = weekSum([b('a', '2026-12-21', 120), b('timed', '2026-12-21', 60, { actualDur: 45 }), b('open', '2026-12-22', 60, { done: false }), b('empty', '2026-12-22', 60, { title: ' ' }), b('gone', '2026-12-22', 60, { deleted: true }),
      b('sofa', '2026-12-27', 90, { logged: true, cat: 'Life', actualDur: 5 }), b('none', '2026-12-23', 30, { cat: '' }), b('before', '2026-12-20', 60), b('after', '2026-12-28', 60)], '2026-12-21', CATS);
    expect(w.day).toEqual([165, 0, 30, 0, 0, 0, 90]); expect(w.total).toBe(285); expect(w.days).toBe(3);
    expect(w.cats.map((c) => [c.cat, c.total])).toEqual([['Work', 165], ['Life', 90], ['', 30]]);
    expect(w.logs.map((l) => l.id)).toEqual(['sofa']); expect(w.longest).toMatchObject({ id: 'a', day: 0, min: 120 }); expect(w.full).toBe(0);
  });
  it('is empty for an empty week', () => { expect(weekSum([], '2026-12-21', CATS)).toMatchObject({ total: 0, days: 0, longest: null, cats: [] }); });
  it('is ready from Sunday evening until Monday night', () => {
    const at = (day: string, mon: string, h: number, start = 0) => readyWeek(day, mon, h * 60, start);
    expect([at('2026-12-26', '2026-12-21', 20), at('2026-12-27', '2026-12-21', 17), at('2026-12-27', '2026-12-21', 18), at('2026-12-28', '2026-12-28', 23), at('2026-12-29', '2026-12-28', 9)]).toEqual([null, null, '2026-12-21', '2026-12-21', null]);
    expect(at('2026-12-27', '2026-12-21', 1, 4)).toBe('2026-12-21'); // one in the night still belongs to Sunday when the day starts at four
  });
});
