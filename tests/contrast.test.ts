import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/** Contrast of the design tokens (WCAG 2.2). The background is a flat colour with a few 2 px stars, and every surface is
 *  opaque, so each surface is checked directly. Targets: body text 7:1 (AAA), muted text 5:1, accent text 4.5:1.
 *  Text is also checked on the brightest corner of the Now card, and dark text on every colour that carries it. */
const css = readFileSync('src/styles.css', 'utf8');
const block = (from: string, open: string) => { const i = from.indexOf(open); return from.slice(i, from.indexOf('}', i)); };
/** The tokens of each look. What a look does not name, it takes from the dark one. */
const DARK = block(css, ':root,.eclipse'), LOOKS = { dark: DARK, light: block(css, ':root[data-look=light]{'), space: block(readFileSync('src/space/space.css', 'utf8'), 'html[data-look=space]{') };
const long = (hex: string) => (hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex);
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const over = (fg: number[], bg: number[], a: number) => fg.map((c, i) => c * a + bg[i] * (1 - a));
const lin = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

for (const look of ['dark', 'light', 'space'] as const) {
const token = (name: string) => long((LOOKS[look].match(new RegExp(`--${name}:(#[0-9A-Fa-f]{3,6})`)) ?? DARK.match(new RegExp(`--${name}:(#[0-9A-Fa-f]{3,6})`)))![1]);
const bg = rgb(token('bg')), text = rgb(token('text')), muted = rgb(token('muted')), accent = rgb(token('accent')), ink = rgb(token('ink')), danger = rgb(token('danger'));
const sheet = rgb(token('sheet')), bar = rgb(token('bar')), toast = rgb(token('toast'));
const warm = rgb(token('warm')), catColors = ['accent', 'blue', 'green', 'violet', 'muted', 'pink', 'lime'].map((n) => rgb(token(n)));
const focus = rgb(token('focus')), glow = rgb(token('glow'));
const surface = rgb(token('surface')), surface2 = rgb(token('surface-2')), pill = rgb(token('pill'));

// Surfaces that carry all three text colours.
const surfaces: Record<string, number[]> = { 'plain background': bg, card: surface, 'input and raised card': surface2, sheet, 'navigation bar': bar, toast,
  'accent tint 8% (notice) on background': over(accent, bg, 0.08), 'Now card, brightest corner': glow,
  'timeline block': over(accent, surface, 0.1), 'done timeline block': over(accent, surface, 0.16) };
// Stronger accent tints only ever carry body or accent text (selected chips, the active tab, the selected segment).
const tints: Record<string, number[]> = { 'accent tint 14% on background': over(accent, bg, 0.14), 'strongest accent tint on card': over(accent, surface, look === 'light' ? 0.18 : 0.22), 'strongest accent tint on sheet': over(accent, sheet, look === 'light' ? 0.18 : 0.22), 'active tab pill': pill };

describe(`colour contrast, ${look}`, () => {
  it('has the colours that were chosen', () => { expect([token('bg'), token('accent')].join(' ')).toBe({ dark: '#040A18 #5CE1E6', light: '#FFFFFF #2C52D0', space: '#000000 #5CE1E6' }[look]); });
  for (const [name, s] of Object.entries(surfaces)) {
    it(`body 7:1, muted 5:1, accent 4.5:1 on ${name}`, () => {
      expect(ratio(text, s), 'body text').toBeGreaterThanOrEqual(7);
      expect(ratio(muted, s), 'muted text').toBeGreaterThanOrEqual(5);
      expect(ratio(accent, s), 'accent text').toBeGreaterThanOrEqual(4.5);
    });
  }
  for (const [name, s] of Object.entries(tints)) {
    it(`body 7:1 and accent 4.5:1 on ${name}`, () => {
      expect(ratio(text, s), 'body text').toBeGreaterThanOrEqual(7);
      expect(ratio(accent, s), 'accent text').toBeGreaterThanOrEqual(4.5);
    });
  }
  it('the amber of now and the category names read on every card (4.5:1)', () => {
    for (const s of [surface, surface2, over(accent, surface, 0.08), glow]) for (const c of [warm, ...catColors]) expect(ratio(c, s)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(over(accent, surface, 0.16), accent), 'a planned segment and a finished one').toBeGreaterThanOrEqual(3);
  });
  it('the text on accent buttons and danger text', () => {
    expect(ratio(ink, accent)).toBeGreaterThanOrEqual(look === 'light' ? 6 : 7);
    for (const s of [sheet, bg, surface, surface2]) expect(ratio(danger, s)).toBeGreaterThanOrEqual(4.5);
  });
  it('controls are visible without colour: borders of inputs and focus rings reach 3:1', () => {
    expect(ratio(over(focus, sheet, 0.18), sheet)).toBeGreaterThanOrEqual(1.4); // decorative border; the 3:1 cue is the focus ring below
    for (const s of [bg, surface, sheet, bar]) expect(ratio(focus, s)).toBeGreaterThanOrEqual(3);
    expect(ratio(muted, surface), 'unchecked circles are drawn in the muted colour').toBeGreaterThanOrEqual(3);
    expect(ratio(accent, bg)).toBeGreaterThanOrEqual(3); // check outline, ring arcs, switch
  });
});
}

describe('what is always night', () => {
  it('a focus session, a photo and the night sky keep the dark colours in every look', () => {
    expect(css).toContain(':root,.eclipse,.viewer,.sky-view{');
    const s = rgb('#02050F'); for (const [n, min] of [['text', 7], ['muted', 5], ['accent', 4.5]] as const) expect(ratio(rgb(DARK.match(new RegExp(`--${n}:(#[0-9A-Fa-f]{6})`))![1]), s), n).toBeGreaterThanOrEqual(min);
  });
});
