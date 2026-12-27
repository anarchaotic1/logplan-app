/** The phone's events on their way to the website: one file of its own beside the synced records, locked with the same key.
 *  Older versions of the app do not know the file and leave it alone. Only a phone writes it, and only while its owner has that switched on. */
import type { RemoteStore } from './sync';
import type { EventDays } from './phonecal';
import { decryptJSON, encryptJSON, type Envelope } from './crypto';

export const CAL_FILE = 'calendar.json';
export interface SentEvents { v: 1; at: string; days: EventDays }

/** A short mark that differs when the text does. */
const markOf = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return `${(h >>> 0).toString(36)}.${s.length}`; };
/** `days` null takes the file away. Returns the mark of what is in Drive now; the same mark means there was nothing to send. */
export async function sendEvents(remote: RemoteStore, key: CryptoKey, days: EventDays | null, sent: string, now = new Date()): Promise<string> {
  const mark = days ? markOf(JSON.stringify(days)) : '';
  if (mark === sent) return sent;
  if (days) await remote.write(CAL_FILE, JSON.stringify(await encryptJSON(key, { v: 1, at: now.toISOString(), days } satisfies SentEvents, CAL_FILE)));
  else await remote.remove?.(CAL_FILE);
  return mark;
}
export async function readEvents(remote: RemoteStore, key: CryptoKey): Promise<SentEvents | null> {
  const raw = await remote.read(CAL_FILE);
  if (!raw) return null;
  const f = await decryptJSON<SentEvents>(key, JSON.parse(raw) as Envelope, CAL_FILE);
  return f?.v === 1 && f.days ? f : null;
}
