/** The numbers behind the top of Today: where the sun, the moon or the ship stands, and the colours of the sky at a time of day. */
import { dayMin } from './dates';

/** A point on the arc for a position 0..1: percent of the width, and pixels from the top. */
export const pos = (t: number): [number, number] => [9 + 82 * t, 130 - 62 * Math.sin(Math.PI * t)];
/** The way the ship's nose points there, in degrees, for an arc `w` pixels wide. */
export const heading = (t: number, w = 380) => 90 + (Math.atan2(-62 * Math.PI * Math.cos(Math.PI * t), 0.82 * w) * 180) / Math.PI;
export const arc = (from: number, to: number, n = 40) => `M${Array.from({ length: n + 1 }, (_, i) => pos(from + ((to - from) * i) / n).map((v) => v.toFixed(2)).join(' ')).join('L')}`;

export interface Sun { rise: number; set: number }
/** Where the sun does not rise or set that day, a plain day of twelve hours stands in. */
export const PLAIN_SUN: Sun = { rise: 360, set: 1080 };
/** How far the sun has come on its arc, or at night the moon. */
export function skyPart(min: number, { rise, set }: Sun): number {
  return min >= rise && min < set ? (min - rise) / (set - rise) : ((min - set + 1440) % 1440) / (1440 - set + rise);
}
type Stop = [min: number, top: string, low: string];
/** Drawn for a day from 06:39 to 18:01; other days are stretched to fit. */
const SKY: Record<'dark' | 'light', Stop[]> = {
  light: [[0, '#93A9DA', '#DCE3F4'], [330, '#93A9DA', '#DCE3F4'], [405, '#BBD0F0', '#FFDCC0'], [510, '#B4D6F4', '#EAF4FB'], [960, '#B4D6F4', '#EAF4FB'], [1060, '#B9C3EC', '#FFCFA8'], [1110, '#A9A6DC', '#F6C9C4'], [1180, '#93A9DA', '#DCE3F4'], [1440, '#93A9DA', '#DCE3F4']],
  dark: [[0, '#050C20', '#0C1A3C'], [330, '#050C20', '#0C1A3C'], [405, '#141B48', '#5B3350'], [510, '#071A3C', '#123A63'], [960, '#071A3C', '#123A63'], [1060, '#1A1A4C', '#7A3F45'], [1110, '#1B1444', '#53284C'], [1180, '#050C20', '#0C1A3C'], [1440, '#050C20', '#0C1A3C']],
};
export const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const blend = (a: string, b: string, t: number) => { const B = hex(b); return `rgb(${hex(a).map((v, i) => Math.round(v + (B[i] - v) * t)).join()})`; };
/** The two colours of the sky, up high and near the ground. `min` null is a day that is not today: plain daylight or a plain evening. */
export function skyColors(min: number | null, look: 'dark' | 'light', { rise, set }: Sun): [string, string] {
  const K = SKY[look], R = 399, S = 1081;
  const m = min == null ? 700 : min < rise ? (min / rise) * R : min < set ? R + ((min - rise) / (set - rise)) * (S - R) : S + ((min - set) / (1440 - set)) * (1440 - S);
  const i = Math.max(1, K.findIndex((k) => k[0] >= m)), a = K[i - 1], b = K[i], t = (m - a[0]) / (b[0] - a[0]);
  return [blend(a[1], b[1], t), blend(a[2], b[2], t)];
}

/** The flight path of a day: from 06:30 to 22:30, and wider when blocks lie outside it. Times are minutes of the logical day, so a day that
 *  starts at 04:00 ends after midnight. */
export function flightPath(blocks: { start: number; dur: number }[], startHour = 0) {
  const at = blocks.map((b) => dayMin(b.start, startHour)), from = Math.min(390, ...at.map((m) => m - 20)), to = Math.max(1350, ...at.map((m, i) => m + Math.min(blocks[i].dur, 30)));
  return (min: number) => Math.max(0, Math.min(1, (dayMin(min, startHour) - from) / (to - from)));
}
