/** Bridges to the Android shell. Every function is a safe no-op in the browser. */
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import { App as CapApp } from '@capacitor/app';
import { Keyboard } from '@capacitor/keyboard';
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { notifTarget, type NotifTarget, type PlannedNotif } from './notif';

export const isNative = Capacitor.isNativePlatform();

let hapticsOn = true;
/** The in-app Haptics switch. */
export function setHaptics(on: boolean) { hapticsOn = on; }
export type Feel = 'light' | 'medium' | 'heavy' | 'success' | 'rumble';
/** The engines of the ship: seven small beats that grow. */
const RUMBLE: Feel[] = ['light', 'light', 'medium', 'medium', 'medium', 'heavy', 'heavy'];
export function haptic(kind: Feel = 'light') {
  if (!isNative || !hapticsOn) return;
  if (kind === 'rumble') { RUMBLE.forEach((f, i) => setTimeout(() => haptic(f), i * 85)); return; }
  if (kind === 'success') void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
  else void Haptics.impact({ style: kind === 'heavy' ? ImpactStyle.Heavy : kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {});
}
/** Dark or light clock and icons in the phone's own bars, whichever reads on the look of the app. */
export function systemBars(onLight: boolean) { if (isNative) void SystemBars.setStyle({ style: onLight ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => {}); }
export async function notifPermission(request: boolean): Promise<'granted' | 'denied' | 'prompt' | 'unsupported'> {
  if (!isNative) return 'unsupported';
  try {
    let s = await LocalNotifications.checkPermissions();
    if (s.display !== 'granted' && request) s = await LocalNotifications.requestPermissions();
    return s.display === 'granted' ? 'granted' : s.display === 'denied' ? 'denied' : 'prompt';
  } catch { return 'unsupported'; }
}
/** Since Android 16 a notification without a group is put in one by the system as soon as another of the app is still showing, and is then muted.
 *  With a group of its own it rings first. */
export const groupOf = (id: number) => `reminder-${id}`;
/** Replaces everything pending with the planned list. On time where Android's "Alarms & reminders" is allowed, otherwise some minutes late at
 *  worst. That has to be said for each one: asked for an exact alarm without the permission, the plugin (since 8.3) opens Android's settings
 *  over the app, every time, and plans nothing until the person comes back. `voice` says how one rings;
 *  without an answer it rings with the phone's own sound. */
export async function applyNotifications(planned: PlannedNotif[], voice: (n: PlannedNotif) => { channelId?: string; sound?: string } = () => ({})): Promise<number> {
  if (!isNative) return 0;
  if ((await notifPermission(false)) !== 'granted') return 0;
  const isExactNotification = (await exactAlarms()) !== 'denied';
  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
  if (planned.length) await LocalNotifications.schedule({ notifications: planned.map((n) => ({ id: n.id, title: n.title, body: n.body, extra: n.extra, ...voice(n), group: groupOf(n.id), isExactNotification, schedule: { at: n.at, allowWhileIdle: true } })) });
  return planned.length;
}
const timer = registerPlugin<{ show(o: { title: string; at: number }): Promise<void>; hide(): Promise<void> }>('TimerNote');
/** The quiet notification of a running timer (TimerNotePlugin.java); null takes it away. Nothing is asked for: without the permission there is none. */
export async function timerNote(t: { title: string; at: number } | null) {
  if (!isNative) return;
  try { if (t) await timer.show(t); else await timer.hide(); } catch { /* an older shell */ }
}
/** Calls the handler when a reminder is tapped, also when the tap started the app (the plugin holds the event until someone listens). */
export function onNotificationTap(handler: (target: NotifTarget) => void) {
  if (!isNative) return () => {};
  const h = LocalNotifications.addListener('localNotificationActionPerformed', (e) => { const t = notifTarget(e.notification.extra); if (t) handler(t); });
  return () => { void h.then((x) => x.remove()); };
}
/** Android 12+: exact alarms are a user setting. Without it reminders still fire, but may be late by several minutes. */
export async function exactAlarms(change = false): Promise<'granted' | 'denied' | 'unsupported'> {
  if (!isNative) return 'unsupported';
  try {
    const r = change ? await LocalNotifications.changeExactNotificationSetting() : await LocalNotifications.checkExactNotificationSetting();
    return r.exact_alarm === 'granted' ? 'granted' : 'denied';
  } catch { return 'unsupported'; }
}
export async function pendingCount(): Promise<number> {
  if (!isNative) return 0;
  try { return (await LocalNotifications.getPending()).notifications.length; } catch { return 0; }
}
export async function biometricAvailable(): Promise<boolean> {
  if (!isNative) return false;
  try { const r = await BiometricAuth.checkBiometry(); return r.isAvailable || r.deviceIsSecure; } catch { return false; }
}
export async function unlock(reason = 'Unlock Log/Plan'): Promise<boolean> {
  if (!isNative) return true;
  try { await BiometricAuth.authenticate({ reason, allowDeviceCredential: true, androidTitle: 'Log/Plan', androidSubtitle: reason, cancelTitle: 'Cancel' }); return true; }
  catch { return false; }
}
/** Android Keystore-backed storage on the device; in the browser the plugin falls back to localStorage,
 *  so the web build does not use it for key material (see sync.ts). */
export const secure = {
  get: async (k: string): Promise<string | null> => { try { const v = await SecureStorage.get(k); return typeof v === 'string' ? v : null; } catch { return null; } },
  set: async (k: string, v: string) => { await SecureStorage.set(k, v); },
  remove: async (k: string) => { try { await SecureStorage.remove(k); } catch { /* not set */ } },
};
/** Access to the app's own hidden Drive folder, through Google Play services (DriveAccessPlugin.java). `token` shows something only with `ask`;
 *  without it, it answers silently or fails with the code SIGN_IN. */
export const driveAccess = registerPlugin<{
  token(o: { ask: boolean; account: string }): Promise<{ token: string; account: string }>;
  forget(o: { token: string }): Promise<void>;
}>('DriveAccess');
export function onBack(handler: () => boolean) {
  if (!isNative) return () => {};
  const h = CapApp.addListener('backButton', () => { if (!handler()) void CapApp.minimizeApp(); });
  return () => { void h.then((x) => x.remove()); };
}
export function onPause(fn: () => void) {
  if (!isNative) return () => {};
  const h = CapApp.addListener('pause', fn);
  return () => { void h.then((x) => x.remove()); };
}
export function onResume(fn: () => void) {
  if (!isNative) return () => {};
  const h = CapApp.addListener('resume', fn);
  return () => { void h.then((x) => x.remove()); };
}
/** Tells when the on-screen keyboard opens and closes. Null outside the Android app. */
export function onKeyboard(fn: (up: boolean) => void): (() => void) | null {
  if (!isNative) return null;
  const hs = [Keyboard.addListener('keyboardWillShow', () => fn(true)), Keyboard.addListener('keyboardWillHide', () => fn(false))];
  return () => { hs.forEach((h) => void h.then((x) => x.remove())); };
}
/** Android opens the keyboard for a field only after a touch in the app itself. A tap on the home screen is one too, so it is asked for.
 *  While the app is still opening, Android turns that down without a word, so it is asked again until the keyboard comes, the person moves on, or a few seconds are over. */
export async function showKeyboard() {
  if (!isNative) return;
  const field = document.activeElement;
  let up = false;
  const h = Keyboard.addListener('keyboardWillShow', () => { up = true; });
  for (let i = 0; i < 8 && !up && field?.isConnected && document.activeElement === field; i++) {
    if (document.hasFocus()) await Keyboard.show().catch(() => {});
    await new Promise((r) => setTimeout(r, 600));
  }
  void h.then((x) => x.remove());
}
