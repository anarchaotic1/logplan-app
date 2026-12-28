/** Cutting a sound for reminders out of a song: how loud the song is over its length, the part itself, and the file Android gets. Only numbers. */
import { packLevels } from './sounds';

export const CUT_LENGTHS = [3, 6, 10] as const;
/** Steps of the drawing for one second of the song. */
export const PER_SECOND = 6;
/** A longer file would take more memory than a phone gives to one app. */
export const LONGEST_MIN = 10;
type Sound = { sampleRate: number; duration: number; numberOfChannels: number; getChannelData(c: number): Float32Array };

const loudness = (d: Float32Array, from: number, to: number, step = 1) => { let s = 0, n = 0; for (let i = from; i < to; i += step) { s += d[i] * d[i]; n++; } return n ? Math.sqrt(s / n) : 0; };
/** How loud the song is, in steps from 0 to 1 of its loudest moment. */
export function levelsOf(song: Sound, perSecond = PER_SECOND): number[] {
  const d = song.getChannelData(0), n = Math.max(1, Math.floor(song.duration * perSecond)), size = d.length / n, out: number[] = [];
  for (let i = 0; i < n; i++) out.push(loudness(d, Math.floor(i * size), Math.floor((i + 1) * size), 7));
  const top = Math.max(...out.slice(0, 1), out.reduce((a, b) => Math.max(a, b), 0));
  return out.map((v) => (top > 0 ? v / top : 0));
}
/** The part from `at`, `len` seconds long: one channel, starting without a click, fading out at the end, and as loud as the app's own sounds.
 *  Loudness goes by the loudest 0.4 seconds, and the peaks stay under full scale, so nothing is distorted. */
export function cutPart(song: Sound, at: number, len: number): Float32Array {
  const rate = song.sampleRate, from = Math.max(0, Math.round(at * rate)), n = Math.min(Math.round(len * rate), song.getChannelData(0).length - from), out = new Float32Array(Math.max(0, n));
  for (let c = 0; c < song.numberOfChannels; c++) { const d = song.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[from + i] / song.numberOfChannels; }
  let peak = 0, loud = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0, w = Math.round(rate * 0.4); i < n; i += w >> 1) loud = Math.max(loud, loudness(out, i, Math.min(n, i + w)));
  const gain = peak > 0.0005 ? Math.min(0.85 / peak, 0.2 / loud, 20) : 0, rise = Math.min(n, Math.round(rate * 0.012)), fall = Math.min(n, Math.round(rate * Math.min(1, len / 4)));
  for (let i = 0; i < n; i++) out[i] *= gain * Math.min(1, i / rise) * Math.min(1, (n - 1 - i) / fall);
  return out;
}
/** 16 bits, one channel. */
export function wavOf(part: Float32Array, rate: number): Uint8Array {
  const b = new Uint8Array(44 + part.length * 2), v = new DataView(b.buffer), text = (o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); v.setUint32(4, 36 + part.length * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, part.length * 2, true);
  for (let i = 0; i < part.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, part[i])) * 32767), true);
  return b;
}
/** The small drawing of the kept part. */
export function peaksOf(part: Float32Array, steps = 48): string {
  const size = part.length / steps, v = Array.from({ length: steps }, (_, i) => loudness(part, Math.floor(i * size), Math.floor((i + 1) * size))), top = Math.max(...v);
  return packLevels(v.map((x) => (top > 0 ? x / top : 0)));
}
