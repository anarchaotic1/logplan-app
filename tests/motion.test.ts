import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { cssTokens, EXTRA, SPRINGS, springAt, springMs } from '../src/motion';
import { justCompleted, LastResults, reuse } from '../src/cache';

const css = readFileSync('src/styles.css', 'utf8');

describe('motion tokens', () => {
  it('styles.css carries exactly the springs of src/motion.ts, and their plain fallbacks', () => {
    for (const t of [...cssTokens(true), ...cssTokens(false), ...Object.entries(EXTRA).map(([k, v]) => `--${k}:${v}`)]) expect(css).toContain(`${t};`.replace(/;$/, ''));
  });
  it('every screen settles within about 350 ms, and nothing swings visibly past its target', () => {
    for (const n of ['touch', 'enter', 'screen', 'leave', 'fade'] as const) {
      expect(springMs(SPRINGS[n]), n).toBeLessThanOrEqual(350);
      const peak = Math.max(...Array.from({ length: 600 }, (_, i) => springAt(SPRINGS[n], i / 1000)));
      expect(peak, n).toBeLessThan(1.005);
    }
  });
  it('has no leftover curves: every transition and entrance uses a token', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*--|html\.rm|infinite|@keyframes/.test(l));
    const loose = rules.flatMap((l) => l.match(/transition:[^;}]*/g) ?? []).filter((t) => !/var\(--|:none/.test(t));
    expect(loose).toEqual(['transition:transform 1s linear']); // the moon of a focus session follows the clock
  });
});

describe('remembered results', () => {
  it('keeps only the most recently used', () => {
    const c = new LastResults(2);
    c.set('a', 1); c.set('b', 2); c.get('a'); c.set('c', 3);
    expect([c.has('a'), c.has('b'), c.has('c'), c.size]).toEqual([true, false, true, 2]);
  });
  it('rows that did not change keep their identity, changed ones do not', () => {
    const a = { id: 'a', updatedAt: '1', n: 1 }, b = { id: 'b', updatedAt: '1', n: 1 };
    const prev = { rows: [a, b], note: 'x' };
    const same = reuse(prev, { rows: [{ ...a }, { ...b }], note: 'x' });
    expect(same).toBe(prev);
    const next = reuse(prev, { rows: [{ ...b, updatedAt: '2', n: 2 }, { ...a }], note: 'x' });
    expect(next.rows[1]).toBe(a);
    expect(next.rows[0]).toEqual({ id: 'b', updatedAt: '2', n: 2 });
    expect(next).not.toBe(prev);
    expect(reuse([1, 2, 3], [1, 2])).toEqual([1, 2]);
    expect(reuse({ a: 1, b: undefined }, { a: 1 } as object)).toEqual({ a: 1 });
    expect(reuse(undefined, null)).toBe(null);
  });
  it('a record without a change stamp is compared by value', () => {
    const p = { id: 'a', updatedAt: '', n: 1 };
    expect(reuse(p, { id: 'a', updatedAt: '', n: 2 })).toEqual({ id: 'a', updatedAt: '', n: 2 });
  });
});

describe('what counts as a completion', () => {
  const open = { id: 'a', done: false }, done = { id: 'a', done: true }, other = { id: 'b', done: true }, late = { id: 'c', done: false };
  it('an open block that becomes done', () => { expect(justCompleted([open, other], [done, other])).toBe(true); });
  it('not loading, adding a finished block, deleting an open one, or undoing', () => {
    expect(justCompleted([], [done, other])).toBe(false);
    expect(justCompleted([open], [open, other])).toBe(false);
    expect(justCompleted([other, late], [other])).toBe(false);
    expect(justCompleted([done], [open])).toBe(false);
  });
});
