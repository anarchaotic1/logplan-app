/** The sounds of reminders on the phone: plays them, keeps a part of the person's own file, and sends every reminder on the channel of its sound.
 *  The native side is SoundsPlugin.java. In a browser reminders do not ring and all of this does nothing. */
import { create } from 'zustand';
import { registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { b64 } from './lib/crypto';
import { kvGet, kvSet } from './lib/db';
import { applyNotifications, groupOf, isNative, notifPermission } from './lib/native';
import type { PlannedNotif } from './lib/notif';
import { channelOf, soundFor, soundsInUse, toneOf, type Channel, type OwnSound, type SoundId, type SoundKind } from './lib/sounds';
import { useApp } from './store';

export type Quiet = '' | 'silent' | 'vibrate' | 'dnd' | 'volume';
export type Changed = '' | 'off' | 'quiet' | 'other';
const native = registerPlugin<{
  status(o: { id: string; sound: string }): Promise<{ channels: boolean; own: boolean; quiet: Quiet; changed: Changed }>;
  /** Makes the channel if it is not there. */
  channel(o: Channel): Promise<void>;
  tidy(o: { keep: string[] }): Promise<void>;
  play(o: { sound: string }): Promise<{ ms: number; quiet: Quiet }>;
  stop(): Promise<void>;
  keep(o: { wav: string; name: string }): Promise<{ uri: string; row: string }>;
  there(o: { uri: string }): Promise<{ there: boolean }>;
  drop(o: { uri: string }): Promise<void>;
  settings(o: { id: string }): Promise<void>;
}>('Sounds');

interface S {
  /** Sounds are per channel since Android 8, and a sound of one's own needs Android 10. */
  channels: boolean; canOwn: boolean; own: OwnSound | null; quiet: Quiet; changed: Changed;
  playing: { id: string; at: number; ms: number; peaks: string } | null;
}
export const useSounds = create<S>(() => ({ channels: true, canOwn: false, own: null, quiet: '', changed: '', playing: null }));
/** The phone's own sound can be any; this is only the drawing for it. */
const PLAIN = 'cvzxutsrqponmlkjihgfedcba99887766554433222211111';

let read: Promise<OwnSound | null> | null = null;
/** The person's own sound, if it is still on this phone. Looked up once per start. */
export const ownSound = () => (read ??= (async () => {
  const own = await kvGet<OwnSound | null>('ownSound', null);
  const there = !!own && isNative && (await native.there({ uri: own.uri }).catch(() => ({ there: false }))).there;
  useSounds.setState({ own: there ? own : null });
  return there ? own : null;
})());

let queue: Promise<unknown> = Promise.resolve();
/** One after the other, so that two plans never mix. */
const next = <T>(fn: () => Promise<T>): Promise<T> => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };
/** Puts the planned reminders in place, each on the channel of its sound. The channels are made first: Android drops a notification whose
 *  channel is not there. Those that are no longer needed go last, when nothing waits on them any more. */
export const ring = (planned: PlannedNotif[]) => next(async () => {
  const set = useApp.getState().settings.sound, own = isNative ? await ownSound() : null, ready = new Map<SoundId, Channel>();
  if (isNative) for (const id of soundsInUse(set)) { const c = channelOf(id, own); if (c) await native.channel(c).then(() => ready.set(id, c)).catch((e) => console.warn('sounds', e)); }
  await applyNotifications(planned, (n) => { const id = soundFor(set, n.extra.kind), c = ready.get(id); return c ? { channelId: c.id, ...(toneOf(id) ? { sound: c.sound } : {}) } : {}; });
  if (isNative) await native.tidy({ keep: [...ready.values()].map((c) => c.id) }).catch(() => {});
});

const nameFor = (id: SoundId, own: OwnSound | null) => channelOf(id, own)?.sound ?? 'phone';
/** Looks again at what the phone allows and what was changed there for this sound. */
export async function lookAt(id: SoundId) {
  if (!isNative) return;
  const own = await ownSound(), c = channelOf(id, own);
  try { const s = await native.status({ id: c?.id ?? 'default', sound: c?.sound ?? 'phone' }); useSounds.setState({ channels: s.channels, canOwn: s.own, quiet: s.quiet, changed: s.changed }); } catch { /* nothing to say then */ }
}
let turn = 0, end: ReturnType<typeof setTimeout> | undefined;
export function hush() { turn++; clearTimeout(end); if (useSounds.getState().playing) useSounds.setState({ playing: null }); if (isNative) void native.stop().catch(() => {}); }
/** Shows something as playing for its length. */
export function showPlaying(id: string, ms: number, peaks: string) {
  clearTimeout(end);
  const p = { id, at: performance.now(), ms, peaks };
  useSounds.setState({ playing: p });
  end = setTimeout(() => { if (useSounds.getState().playing === p) useSounds.setState({ playing: null }); }, ms);
}
export async function playSound(id: SoundId): Promise<boolean> {
  hush();
  const mine = turn, own = await ownSound();
  if (id === 'none' || !isNative) return true;
  try {
    const r = await native.play({ sound: nameFor(id, own) });
    if (mine !== turn) return true;
    useSounds.setState({ quiet: r.quiet });
    showPlaying(id, Math.max(300, Math.min(r.ms, 15000)), id === 'own' && own ? own.peaks : toneOf(id)?.peaks ?? PLAIN);
    return true;
  } catch { return mine !== turn; }
}
/** Chooses a sound for everything, or for one kind of reminder. */
export function chooseSound(id: SoundId, of?: SoundKind) {
  const s = useApp.getState().settings.sound;
  useApp.getState().setSetting('sound', of ? { ...s, kinds: { ...s.kinds, [of]: id } } : { ...s, all: id });
}
/** With a sound for each kind, every kind starts with the one that all had. */
export function soundForEach(on: boolean) {
  const s = useApp.getState().settings.sound;
  useApp.getState().setSetting('sound', { ...s, each: on, kinds: s.kinds ?? { block: s.all, todo: s.all, habit: s.all, focus: s.all } });
}
/** Saves the cut part on the phone and forgets the one before it. The old file goes only after the reminders have moved to the new one. */
export async function keepOwn(wav: Uint8Array, name: string, len: number, peaks: string) {
  const before = await ownSound(), at = await native.keep({ wav: b64(wav), name });
  const own: OwnSound = { ...at, name, len, peaks };
  await kvSet('ownSound', own);
  read = Promise.resolve(own);
  useSounds.setState({ own });
  if (before) setTimeout(() => void next(() => native.drop({ uri: before.uri })).catch(() => {}), 8000);
}
let tries = 0;
/** A real notification, now. Null when the phone does not allow notifications. */
export async function tryReminder(id: SoundId): Promise<boolean> {
  if ((await notifPermission(true)) !== 'granted') return false;
  hush();
  const own = await ownSound(), c = channelOf(id, own), base = 2000000100;
  if (c) await native.channel(c);
  // Android gives no sound to a notification that is only updated, so each try is a new one and the last one leaves.
  await LocalNotifications.removeDeliveredNotifications({ notifications: [{ id: base + (tries % 2), title: '', body: '' }] }).catch(() => {});
  tries++;
  await LocalNotifications.schedule({ notifications: [{ id: base + (tries % 2), group: groupOf(base), title: '14:00 · Deep work', body: 'This is how your reminders sound.', isExactNotification: false, ...(c ? { channelId: c.id, ...(toneOf(id) ? { sound: c.sound } : {}) } : {}) }] });
  return true;
}
export async function openPhoneSettings(id: SoundId) { const c = channelOf(id, await ownSound()); if (c) await native.channel(c).catch(() => {}); await native.settings({ id: c?.id ?? 'default' }).catch(() => {}); }
