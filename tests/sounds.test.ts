import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { channelOf, KINDS, levels, packLevels, soundFor, soundsInUse, TONES, type OwnSound } from '../src/lib/sounds';
import { cutPart, levelsOf, peaksOf, wavOf } from '../src/lib/cut';
import { DEFAULTS } from '../src/store';

const own: OwnSound = { uri: 'content://media/external_primary/audio/media/7', row: '7', name: 'My song', len: 6, peaks: 'z' };
describe('which sound a reminder has', () => {
  it('starts with the phone’s own, on the channel that was always there', () => {
    expect(DEFAULTS.sound).toEqual({ all: 'phone', each: false });
    for (const k of KINDS) expect(channelOf(soundFor(DEFAULTS.sound, k.id), own)).toBeNull();
    expect(soundFor(undefined, 'block')).toBe('phone'); // settings saved before 2.9 have none
  });
  it('is one for all, or one for each kind', () => {
    const s = { all: 'noon', each: false, kinds: { habit: 'orbit' } } as const;
    expect(KINDS.map((k) => soundFor(s, k.id))).toEqual(['noon', 'noon', 'noon', 'noon']); expect(soundsInUse(s)).toEqual(['noon']);
    const e = { ...s, each: true };
    expect(KINDS.map((k) => soundFor(e, k.id))).toEqual(['noon', 'noon', 'orbit', 'noon']); expect(soundFor(e, 'topup')).toBe('noon'); expect(soundsInUse(e)).toEqual(['noon', 'orbit']);
  });
  it('falls back to the phone’s own when the sound is not here', () => {
    expect(channelOf('own', null)).toBeNull(); expect(soundFor({ all: 'from a newer version' as any, each: false })).toBe('phone');
    expect(channelOf(soundFor({ all: 'none', each: false }), null)).toMatchObject({ id: 'sound-none', sound: 'none' });
  });
  it('gives every sound a channel of its own, and a new own sound a new one', () => {
    const ids = [...TONES.map((t) => channelOf(t.id, own)!.id), channelOf('own', own)!.id, channelOf('own', { ...own, row: '8' })!.id, channelOf('none', own)!.id];
    expect(new Set(ids).size).toBe(ids.length); for (const id of ids) expect(id).toMatch(/^sound-/);
  });
  it('has a file for each, and no file without a sound', () => {
    const dir = 'android/app/src/main/res/raw'; expect(existsSync(dir)).toBe(true);
    expect(readdirSync(dir).sort()).toEqual(TONES.map((t) => `lp_${t.id}.ogg`).sort());
    for (const t of TONES) { expect(t.peaks).toMatch(/^[0-9a-z]{48}$/); expect(Math.max(...levels(t.peaks))).toBe(1); }
    expect(packLevels([0, 0.5, 1, 2, -1])).toBe('0izz0');
  });
});

const song = (seconds: number, rate = 8000, f = (t: number) => Math.sin(2 * Math.PI * 440 * t) * (t > 5 ? 0.9 : 0.05), channels = 2) => {
  const d = Float32Array.from({ length: seconds * rate }, (_, i) => f(i / rate));
  return { sampleRate: rate, duration: seconds, numberOfChannels: channels, getChannelData: () => d };
};
describe('a part of a song', () => {
  it('draws how loud the song is', () => { const l = levelsOf(song(10)); expect(l).toHaveLength(60); expect(l[2]).toBeLessThan(0.1); expect(l[50]).toBeCloseTo(1, 1); });
  it('starts and ends in silence and is never distorted, also from a quiet place', () => {
    for (const [at, len] of [[0, 3], [2, 6], [6, 3], [8.5, 6]]) {
      const p = cutPart(song(10), at, len), top = p.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
      expect(p.length).toBe(Math.min(len, 10 - at) * 8000); expect(Math.abs(p[0])).toBe(0); expect(Math.abs(p[p.length - 1])).toBe(0); expect(top).toBeLessThanOrEqual(0.851); expect(top).toBeGreaterThan(0.2);
    }
  });
  it('stays silent when the part is, without noise', () => { expect(cutPart(song(5, 8000, () => 0), 0, 3).every((v) => Math.abs(v) === 0)).toBe(true); });
  it('makes a file that says what it is', () => {
    const p = cutPart(song(10), 6, 3), w = wavOf(p, 8000), v = new DataView(w.buffer), s = (a: number, b: number) => String.fromCharCode(...w.subarray(a, b));
    expect([s(0, 4), s(8, 16), s(36, 40), v.getUint32(24, true), v.getUint32(40, true), w.length]).toEqual(['RIFF', 'WAVEfmt ', 'data', 8000, p.length * 2, 44 + p.length * 2]);
    expect(v.getInt16(44 + 2 * 9000, true) / 32767).toBeCloseTo(p[9000], 3); expect(peaksOf(p)).toMatch(/^[0-9a-z]{48}$/);
  });
});
