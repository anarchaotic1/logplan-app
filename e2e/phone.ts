import type { Page } from '@playwright/test';

/** The Android side of the app, played by the test: the same calls the real one answers (PhoneCalendarPlugin.java, WidgetsPlugin.java), with a
 *  calendar and a home screen that a test can change. The app itself runs as built and believes that it is on a phone. */
export interface FakePhone { access: 'granted' | 'denied' | 'prompt'; answer: 'granted' | 'denied'; asked: number; calendars: object[]; events: object[]; ticks: object[]; copy: string; saves: number; target: string; canPin: boolean; pinned: string[]; opened: string[]; files: Record<string, string>; safe: Record<string, string>; keyboard: number;
  notif: 'granted' | 'denied'; pending: { id: number; title: string; channelId?: string; sound?: string; group?: string }[]; shown: { id: number; channelId?: string }[]; channels: Record<string, { name: string; sound: string }>; heard: string[]; quiet: string; changed: string; kept: Record<string, { name: string; bytes: number }>; rows: number }
declare global { interface Window { phone: FakePhone; Capacitor: any; androidBridge: object; say: (plugin: string, event: string, data?: object) => void } }

export async function onAndroid(page: Page, start: Partial<FakePhone> = {}) {
  await page.addInitScript((start) => {
    // What the "phone" keeps survives a reload of the page, like on a real one.
    const saved = JSON.parse(localStorage.getItem('__phone') || 'null');
    const phone: FakePhone = { access: 'prompt', answer: 'granted', asked: 0, calendars: [], events: [], ticks: [], copy: '', saves: 0, target: '', canPin: true, pinned: [], opened: [], files: {}, safe: {}, keyboard: 0, notif: 'denied', pending: [], shown: [], channels: {}, heard: [], quiet: '', changed: '', kept: {}, rows: 0, ...start, ...saved };
    window.phone = phone;
    window.addEventListener('pagehide', () => localStorage.setItem('__phone', JSON.stringify(phone)));
    const listeners: Record<string, ((d: object) => void)[]> = {};
    const gone = () => { throw Object.assign(new Error('File does not exist.'), { code: 'OS-PLUG-FILE-0008' }); };
    const does: Record<string, Record<string, (o: any) => unknown>> = {
      PhoneCalendar: {
        access: () => ({ calendar: phone.access }),
        ask: () => { if (phone.access === 'prompt') { phone.asked++; phone.access = phone.answer; setTimeout(() => { window.say('App', 'pause'); window.say('App', 'resume'); }, 5); /* Android's question is a screen of its own */ } return { calendar: phone.access }; },
        calendars: () => { if (phone.access !== 'granted') throw new Error('closed'); return { calendars: phone.calendars }; },
        events: ({ from, to }) => { if (phone.access !== 'granted') throw new Error('closed'); return { events: (phone.events as { begin: number; end: number }[]).filter((e) => e.begin < to && e.end > from) }; },
        open: ({ id }) => { phone.opened.push(id); }, settings: () => { phone.opened.push('settings'); },
      },
      Widgets: {
        ticks: () => ({ ticks: phone.ticks }),
        save: ({ copy, done }) => { phone.copy = copy; phone.saves++; phone.ticks = phone.ticks.filter((t: any) => !done.includes(t.n)); },
        status: () => ({ canPin: phone.canPin, placed: { horizon: phone.pinned.filter((k) => k === 'horizon').length } }),
        pin: ({ kind }) => { phone.pinned.push(kind); return { asked: true }; },
        preview: ({ width }) => ({ image: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>', width, height: 178 }),
        opened: () => { const target = phone.target; phone.target = ''; return target ? { target } : {}; },
      },
      App: { minimizeApp: () => {}, getInfo: () => ({ version: '2.8.0', build: '999999' }) }, Haptics: { impact: () => {}, notification: () => {} }, SystemBars: { setStyle: () => {} }, Keyboard: { show: () => { phone.keyboard++; } },
      LocalNotifications: {
        checkPermissions: () => ({ display: phone.notif }), requestPermissions: () => ({ display: phone.notif }), checkExactNotificationSetting: () => ({ exact_alarm: 'denied' }), getPending: () => ({ notifications: phone.pending }),
        cancel: ({ notifications: l }) => { phone.pending = phone.pending.filter((p) => !l.some((x: any) => x.id === p.id)); }, removeDeliveredNotifications: ({ notifications: l }) => { phone.shown = phone.shown.filter((p) => !l.some((x: any) => x.id === p.id)); },
        // Like Android: what goes to a channel that is not there never shows.
        schedule: ({ notifications: l }) => { if (l.some((n: any) => n.isExactNotification !== false)) phone.opened.push('alarms'); /* without the permission the plugin opens Android's settings */ for (const n of l) if (!n.channelId || n.channelId in phone.channels) (n.schedule ? phone.pending : phone.shown).push(n); return { notifications: l }; },
      },
      Sounds: {
        status: () => ({ channels: true, own: true, quiet: phone.quiet, changed: phone.changed }), channel: ({ id, name, sound }) => { phone.channels[id] ??= { name, sound }; },
        tidy: ({ keep }) => { for (const id of Object.keys(phone.channels)) if (!keep.includes(id)) { delete phone.channels[id]; phone.pending = phone.pending.filter((p) => p.channelId !== id); } },
        play: ({ sound }) => { phone.heard.push(sound); return { ms: 1500, quiet: phone.quiet }; }, stop: () => {}, settings: ({ id }) => { phone.opened.push(id); },
        keep: ({ wav, name }) => { const row = String(++phone.rows), uri = `content://media/external_primary/audio/media/${row}`; phone.kept[uri] = { name, bytes: atob(wav).length }; return { uri, row }; },
        there: ({ uri }) => ({ there: uri in phone.kept }), drop: ({ uri }) => { delete phone.kept[uri]; },
      },
      Filesystem: {
        checkPermissions: () => ({ publicStorage: 'granted' }), requestPermissions: () => ({ publicStorage: 'granted' }),
        readFile: ({ path }) => (path in phone.files ? { data: phone.files[path] } : gone()), stat: ({ path }) => (path in phone.files ? { size: phone.files[path].length } : gone()),
        writeFile: ({ path, data }) => { phone.files[path] = data; return { uri: `file:///${path}` }; }, deleteFile: ({ path }) => { if (!(path in phone.files)) gone(); delete phone.files[path]; },
        rename: ({ from, to }) => { phone.files[to] = phone.files[from]; delete phone.files[from]; },
      },
      DriveAccess: { token: () => ({ token: 'tok', account: 'me@example.com' }), forget: () => {} },
      SecureStorage: { internalGetItem: ({ prefixedKey: k }) => ({ data: phone.safe[k] ?? null }), internalSetItem: ({ prefixedKey: k, data }) => { phone.safe[k] = data; }, internalRemoveItem: ({ prefixedKey: k }) => { const success = k in phone.safe; delete phone.safe[k]; return { success }; } },
      BiometricAuthNative: { checkBiometry: () => ({ isAvailable: true, deviceIsSecure: true }), internalAuthenticate: () => { if (phone.safe.__closed) throw new Error('not this finger'); } },
    };
    window.androidBridge = {};
    window.Capacitor = {
      PluginHeaders: Object.entries(does).map(([name, m]) => ({ name, methods: [...Object.keys(m).map((n) => ({ name: n, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] })),
      nativePromise: async (plugin: string, method: string, o: object = {}) => { await new Promise((r) => setTimeout(r, 5)); return structuredClone(does[plugin][method](o) ?? {}); },
      nativeCallback: (plugin: string, method: string, o: { eventName: string }, fn: (d: object) => void) => { const k = `${plugin}.${o.eventName}`; if (method === 'addListener') (listeners[k] ||= []).push(fn); return `${k}.${Math.random()}`; },
    };
    window.say = (plugin, event, data = {}) => (listeners[`${plugin}.${event}`] || []).forEach((f) => f(data));
  }, start);
}
/** The app goes to the background and comes back. */
export const awayAndBack = async (page: Page) => { await page.evaluate(() => window.say('App', 'pause')); await page.waitForTimeout(100); await page.evaluate(() => window.say('App', 'resume')); };
