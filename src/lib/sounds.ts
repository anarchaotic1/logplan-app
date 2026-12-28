/** The sounds a reminder can have, and which notification channel each one needs. Plain data and rules; what Android does with them is in
 *  src/soundctl.ts and SoundsPlugin.java. The sounds themselves are in android/app/src/main/res/raw (lp_<id>.ogg). They were computed for this
 *  app from sine tones and noise; there is no recording and nobody else's work in them. */
import type { NotifTarget } from './notif';

/** `peaks`: how loud the sound is over its length, in 48 steps from 0 to z, for the drawings. */
export const TONES = [
  { id: 'first_light', name: 'First light', text: 'Four soft notes, rising', part: 'day', peaks: '4fd9jigpkiuzyvqqqpnlkhfddcba98776655444333222210' },
  { id: 'noon', name: 'Noon', text: 'Two clear bells', part: 'day', peaks: 'oopljmztsqnlihfedba98766555444332222221111111100' },
  { id: 'dusk', name: 'Dusk', text: 'Three notes settling down', part: 'day', peaks: 'urhgaxrjjcxzsrplhfdddcca988765443333333222211110' },
  { id: 'dewdrop', name: 'Dewdrop', text: 'Two quick drops, the shortest', part: 'day', peaks: 'pzrlhcda9jgc986554422221121111111000000000000000' },
  { id: 'star_dart', name: 'Star dart', text: 'A rush upward, then a spark', part: 'space', peaks: '257eeklnomkfrzrwvxpigaa9a96555543322221111110000' },
  { id: 'orbit', name: 'Orbit', text: 'Glass notes, twice round', part: 'space', peaks: 'kjdnleomkvqmwqmzuqplklgdba8755443222111110000000' },
  { id: 'totality', name: 'Totality', text: 'A singing bowl, fading', part: 'space', peaks: 'zutmqqpopnlkgecccdccca98766555554443333322221110' },
  { id: 'liftoff', name: 'Liftoff', text: 'Three, two, one, up', part: 'space', peaks: 'chc237nl435mqc26wzuqqpmkigecb9876654433222211000' },
] as const;
export type ToneId = (typeof TONES)[number]['id'];
/** `phone` is the phone's own notification sound, and what everyone starts with. `own` is a part of a file of the person's own. */
export type SoundId = 'phone' | 'none' | 'own' | ToneId;
export const KINDS = [{ id: 'block', name: 'Blocks' }, { id: 'todo', name: 'To-dos' }, { id: 'habit', name: 'Habits' }, { id: 'focus', name: 'End of a focus session' }] as const;
export type SoundKind = (typeof KINDS)[number]['id'];
/** One sound for all reminders, or with `each` one for every kind. */
export interface SoundSetting { all: SoundId; each: boolean; kinds?: Partial<Record<SoundKind, SoundId>> }
/** The kept part of a file: where Android has it, its number there, and what it is called. It belongs to this phone and is in no backup. */
export interface OwnSound { uri: string; row: string; name: string; len: number; peaks: string }
export interface Channel { id: string; name: string; text: string; sound: string }

export const toneOf = (id: string) => TONES.find((t) => t.id === id);
/** A name this version does not know, as from the backup of a newer one, counts as the phone's own sound. */
const known = (id: unknown): SoundId => (id === 'none' || id === 'own' || toneOf(String(id)) ? (id as SoundId) : 'phone');
export function soundFor(s: SoundSetting | undefined, kind?: NotifTarget['kind']): SoundId {
  if (s?.each && kind && KINDS.some((k) => k.id === kind)) return known(s.kinds?.[kind as SoundKind] ?? s.all);
  return known(s?.all);
}
/** Every sound that a reminder can ring with as things are set. */
export const soundsInUse = (s: SoundSetting | undefined): SoundId[] => [...new Set([soundFor(s), ...(s?.each ? KINDS.map((k) => soundFor(s, k.id)) : [])])];
/** The channel a sound rings on, or null for the one the app always had, with the phone's own sound. That is also the way out when the person's
 *  own sound is not on this phone, as after a move to a new one. */
export function channelOf(id: SoundId, own: OwnSound | null): Channel | null {
  if (id === 'none') return { id: 'sound-none', name: 'No sound', text: 'Reminders that show without a sound', sound: 'none' };
  if (id === 'own') return own ? { id: `sound-own-${own.row}`, name: own.name, text: 'Reminders with a sound of your own', sound: own.uri } : null;
  const t = toneOf(id);
  return t ? { id: `sound-${t.id}`, name: t.name, text: 'Reminders with this sound', sound: `lp_${t.id}` } : null;
}
export const levels = (peaks: string) => [...peaks].map((c) => parseInt(c, 36) / 35);
export const packLevels = (v: number[]) => v.map((x) => Math.round(Math.max(0, Math.min(1, x)) * 35).toString(36)).join('');
