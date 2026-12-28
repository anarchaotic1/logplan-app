// Drives the app and its widgets on an Android emulator and keeps pictures. Only for the check branch.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
mkdirSync('out', { recursive: true });
const PKG = 'com.hari.logplan', bad = [];
const log = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); appendFileSync('out/log.txt', s + '\n'); };
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1e8, timeout: 60000 });
const sh = (c) => { try { return adb('shell', c).toString().trim(); } catch (e) { return `ERR ${e.stdout ?? ''}${e.stderr ?? e}`.trim(); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (name, v, more = '') => { log(v ? 'PASS' : 'FAIL', name, more); if (!v) bad.push(name); };
let n = 0; const shot = (name) => { try { writeFileSync(`out/${String(++n).padStart(2, '0')}-${name}.png`, adb('exec-out', 'screencap', '-p')); } catch (e) { log('no picture', name); } };
const step = async (name, fn) => { log('---', name); try { await fn(); } catch (e) { bad.push(name); log('FAIL', name, String(e.stack || e).slice(0, 600)); shot(`failed-${name.replace(/\W+/g, '-')}`); } };

/* what is on the screen */
const dump = () => { for (let i = 0; i < 4; i++) { sh('uiautomator dump /sdcard/u.xml'); const x = sh('cat /sdcard/u.xml'); if (x.includes('<hierarchy')) return x; } return ''; };
const nodes = () => [...dump().matchAll(/<node [^>]*>/g)].map(([t]) => { const g = (k) => (new RegExp(` ${k}="([^"]*)"`).exec(t)?.[1] ?? '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'"), b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(g('bounds')) ?? [0, 0, 0, 0, 0]; return { text: g('text'), desc: g('content-desc'), id: g('resource-id'), pkg: g('package'), cls: g('class'), l: +b[1], t: +b[2], r: +b[3], b: +b[4] }; });
const find = (re) => nodes().filter((x) => re.test(x.text) || re.test(x.desc));
const tap = (x) => sh(`input tap ${Math.round((x.l + x.r) / 2)} ${Math.round((x.t + x.b) / 2)}`);
const tapText = async (re, tries = 8) => { for (let i = 0; i < tries; i++) { const x = find(re).at(-1); if (x) { tap(x); return x; } await wait(700); } throw new Error(`not on screen: ${re}`); };

/* the page inside the app */
let ws, seq = 0; const open = new Map();
async function page() {
  for (let i = 0; i < 40; i++) {
    try {
      const pid = sh(`pidof ${PKG}`).split(' ')[0]; if (!pid || pid.startsWith('ERR')) throw 0;
      adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
      const t = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => x.type === 'page');
      ws?.close(); ws = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
      ws.onmessage = (m) => { const d = JSON.parse(m.data); open.get(d.id)?.(d); open.delete(d.id); };
      if (await js(`!!document.querySelector('#main h1, .first-card, .lock')`)) return;
    } catch { /* not yet */ }
    await wait(700);
  }
  throw new Error('the app did not come up');
}
const send = (method, params = {}) => new Promise((r, j) => { const id = ++seq; open.set(id, r); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => j(new Error(`${method} timed out`)), 25000); });
async function js(expression) { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails)); return r.result?.result?.value; }
const click = async (sel) => { for (let i = 0; i < 12; i++) { if (await js(`(()=>{const re=${sel};const e=[...document.querySelectorAll('button,[role=checkbox],[role=switch],[role=radio],input')].filter(e=>!e.closest('[inert]')&&re.test((e.getAttribute('aria-label')||e.closest('label')?.innerText||e.innerText||'').trim())).at(-1);if(!e)return false;e.click();return true})()`)) return; await wait(400); } throw new Error(`no button ${sel}`); };
const DB = `const db=await new Promise(r=>{const q=indexedDB.open('logplan-v2');q.onsuccess=()=>r(q.result)});`;
const put = (recs, settings) => js(`(async()=>{${DB}const tx=db.transaction(['rec','kv'],'readwrite');for(const r of ${JSON.stringify(recs)})tx.objectStore('rec').put(r);const s=${JSON.stringify(settings ?? null)};if(s){const c=await new Promise(r=>{const q=tx.objectStore('kv').get('settings');q.onsuccess=()=>r(q.result)});tx.objectStore('kv').put({key:'settings',value:{...(c?.value||{}),...s}})}await new Promise(r=>{tx.oncomplete=r});db.close()})()`);
const all = () => js(`(async()=>{${DB}const v=await new Promise(r=>{const q=db.transaction('rec').objectStore('rec').getAll();q.onsuccess=()=>r(q.result)});db.close();return v})()`);
const start = async (o = '') => { for (let i = 0; ; i++) { sh(`am start -W -n ${PKG}/.MainActivity ${o}`); try { await page(); if (/visible/.test(await js('document.visibilityState'))) return; } catch (e) { if (i > 2) throw e; log('again', String(e).slice(0, 80)); } if (i > 3) return; await wait(1500); } };
const reload = async () => { await js('location.reload()').catch(() => {}); await wait(1500); await page(); await wait(1500); };
const home = async () => { sh('input keyevent KEYCODE_HOME'); await wait(1500); sh('input keyevent KEYCODE_HOME'); await wait(1300); }; // the second press goes to its first page

const sdk = +sh('getprop ro.build.version.sdk'); sh('settings put global hide_error_dialogs 1');
const setup = async () => { try { adb('root'); await wait(3000); adb('wait-for-device'); } catch { log('no root'); }
  sh('settings put global auto_time 0'); sh('settings put global auto_time_zone 0'); sh('setprop persist.sys.timezone Asia/Kolkata'); sh('settings put system screen_off_timeout 1800000'); sh('svc power stayon true'); sh('input keyevent 82'); sh('wm dismiss-keyguard'); };
await setup(); const date = (d) => sh(`date ${d}`); // MMDDhhmmYYYY.ss
date('122909002026.00'); log('sdk', sdk, sh('date')); await wait(15000);
const D = '2026-12-30', S = '001798300000000:00000:seed', B = (id, start, title, lead) => ({ id, type: 'block', updatedAt: S, date: D, start, dur: 30, title, log: '', cat: 'Work', done: false, remindLead: lead });
const recs = [B('b1', 610, 'Deep work', 10), B('b2', 670, 'Gym', 10), B('b3', 730, 'Lunch', 10), B('b4', 790, 'Reading', 10), B('b5', 850, 'Mail', 10), B('b6', 910, 'Walk', 10), { id: 't1', type: 'todo', updatedAt: S, date: D, text: 'Call the bank', done: false, remindAt: 1200, order: 0 }, { id: 'h1', type: 'habit', updatedAt: S, name: 'Read', cue: '', target: { kind: 'daily' }, restDays: [], createdOn: '2026-12-01', order: 0, remindTime: 1260 }];
const P = (plugin, method, o = {}) => js(`Capacitor.nativePromise('${plugin}','${method}',${JSON.stringify(o)})`);
const channels = async () => (await P('LocalNotifications', 'listChannels')).channels.map((c) => ({ id: c.id, name: c.name, sound: c.sound, importance: c.importance }));
/** The list Android will ring, as the plugin keeps it (its answer to the app leaves the channel out). */
const kept = () => { const x = sh(`cat /data/data/${PKG}/shared_prefs/NOTIFICATION_STORE.xml`); const now = +sh('date +%s') * 1000; return [...x.matchAll(/<string name="[^"]*">([^<]*)<\/string>/g)].map(([, v]) => { try { return JSON.parse(v.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')); } catch { return null; } }).filter((n) => n?.schedule?.at && !(Date.parse(n.schedule.at) <= now)); };
const pend = async () => { const ids = new Set((await P('LocalNotifications', 'getPending')).notifications.map((n) => n.id)); return kept().filter((n) => ids.has(n.id)).map((n) => n.channelId ?? 'default'); };
const on = async (id) => { const p = await pend(); const s = [...new Set(p)]; return p.length > 10 && s.length === 1 && s[0] === id; };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(400); } return false; };
/** What Android did for the newest notification: did it sound, and which program played what. */
const clear = () => { sh('logcat -c'); sh('logcat -b events -c'); };
const nid = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (Math.abs(h) % 2000000000) || 1; };
const heard = (name, id) => {
  const alert = sh('logcat -b events -d').split('\n').filter((l) => /notification_alert/.test(l) && l.includes(`${PKG}|${id}|`)); const main = sh('logcat -d');
  const errs = main.split('\n').filter((l) => /(NotificationPlayer|RingtonePlayer|MediaPlayer|NotificationService|NotificationAttention|MediaProvider|FileSource|SecurityException).*(rror|xception|denied|fail)/i.test(l)).slice(0, 12);
  const audio = sh('dumpsys audio'); const uiuid = sh('pm list packages -U com.android.systemui').match(/uid:(\d+)/)?.[1];
  const played = audio.split('\n').filter((l) => /USAGE_NOTIFICATION\b/.test(l)).slice(-6);
  log(name, 'alert:', alert.slice(-2), 'errors:', errs, 'players:', played, 'systemui', uiuid);
  writeFileSync(`out/audio-${name.replace(/\W+/g, '-')}.txt`, audio + '\n\n' + main.split('\n').filter((l) => /otification|ingtone|MediaPlayer|MediaProvider|LogPlan/.test(l)).join('\n'));
  return { beep: alert.some((l) => /,\d,1,/.test(l.replace(/\s/g, ''))), errs, played };
};
const shown = () => { const d = sh('dumpsys notification --noredact'); return [...d.matchAll(new RegExp(`NotificationRecord\\([^\\n]*pkg=${PKG}[^\\n]*`, 'g'))].map(([l]) => l.slice(0, 260)); };
const text = () => js(`document.querySelector('[role=dialog]')?.innerText ?? ''`);
const toSounds = async () => { await click('/^Settings$/'); await wait(900); await click('/^Reminder sound/'); await wait(1100); };
const shut = async () => { await js(`[...document.querySelectorAll('[role=dialog] button[aria-label=Close]')].at(-1)?.click()`); await wait(700); };
/** Lets the clock run over a reminder and looks at what comes. */
const fire = async (name, when, key, channel) => {
  date(when); await wait(5000); clear(); sh('input keyevent KEYCODE_HOME');
  const came = await until(() => shown().some((l) => l.includes(`channel=${channel}`) && l.includes(`id=${nid(key)} `)), 45000); await wait(3500); shot(`fired-${name}`);
  const s = shown(); log(s); ok(`${name}: it came on ${channel}`, came); return heard(name, nid(key));
};

if (sdk < 31) { // its own page needs a newer WebView than this image has: only the native side
  await step('the native side on an older Android', async () => {
    adb('install', '-r', '-t', 'apk/new.apk'); sh(`am start -W -n ${PKG}/.MainActivity`); await wait(6000);
    const pid = sh(`pidof ${PKG}`).split(' ')[0]; adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
    const t = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => x.type === 'page'); ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    ws.onmessage = (m) => { const d = JSON.parse(m.data); open.get(d.id)?.(d); open.delete(d.id); };
    log('status', await P('Sounds', 'status', { id: 'default', sound: 'phone' })); log('play', await P('Sounds', 'play', { sound: 'lp_first_light' }), await P('Sounds', 'play', { sound: 'phone' }).catch(String));
    const n = 32000 * 3, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(32000, 24); b.writeUInt32LE(64000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 12) * 9000), 44 + i * 2);
    const k = await P('Sounds', 'keep', { wav: b.toString('base64'), name: 'Test: song/1' }); log(k, await P('Sounds', 'there', { uri: k.uri })); log(sh('content query --uri content://media/external/audio/media --projection _id:_display_name:relative_path:is_notification:mime_type:duration'));
    for (const [id, name, sound] of [['sound-noon', 'Noon', 'lp_noon'], [`sound-own-${k.row}`, 'Mine', k.uri], ['sound-none', 'No sound', 'none']]) {
      await P('Sounds', 'channel', { id, name, text: 'x', sound }); clear(); await P('LocalNotifications', 'schedule', { notifications: [{ id: 5, title: name, body: 'x', channelId: id }] }); await wait(4500); const h = heard(name, 5); ok(`${name} ${id === 'sound-none' ? 'is silent' : 'sounds'}`, h.beep === (id !== 'sound-none') && !h.errs.length); await P('LocalNotifications', 'removeDeliveredNotifications', { notifications: [{ id: 5, title: '', body: '' }] }); }
    log(await channels()); await P('Sounds', 'tidy', { keep: [] }); await P('Sounds', 'drop', { uri: k.uri }); ok('the file is gone when dropped', (await P('Sounds', 'there', { uri: k.uri })).there === false);
  });
} else {
await step('2.8 with reminders, then this version over it', async () => {
  adb('install', '-r', 'apk/old.apk'); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); if (process.env.PART !== 'b') sh(`appops set ${PKG} SCHEDULE_EXACT_ALARM allow`); else sh(`appops set ${PKG} SCHEDULE_EXACT_ALARM deny`); await start(); await wait(5000); await put(recs, { name: 'Test', haptics: false }); await reload(); await wait(3500);
  let before = await pend(); for (let i = 0; i < 15 && !before.length; i++) { await wait(2000); before = await pend(); } log('pending in 2.8', before.length); const a = await all(); sh(`am force-stop ${PKG}`); adb('install', '-r', 'apk/new.apk'); await start(); await wait(4500);
  ok('every record is as it was', JSON.stringify(a) === JSON.stringify(await all())); log('pending now', (await pend()).join()); ok('reminders are as they were, on the same channel', (await pend()).length === before.length && (await on('default'))); log(await channels()); ok('no new channel', (await channels()).every((c) => c.id === 'default'));
});
const top = () => sh('dumpsys activity activities | grep -E "topResumedActivity|mResumedActivity" | head -1');
await step('all eight', async () => {
  log(top()); ok('no page of Android opens over the app', top().includes(PKG));
  await put([], { spaceFound: true }); await reload(); await wait(1500); await toSounds(); shot('list');
  for (const n of ['First light', 'Noon', 'Dusk', 'Dewdrop', 'Star dart', 'Orbit', 'Totality', 'Liftoff']) { sh('logcat -c'); await click(`/^${n}/`); let s = []; await until(async () => { s = sh('dumpsys audio').split('\n').filter((l) => /AudioPlaybackConfiguration/.test(l) && /USAGE_NOTIFICATION\b/.test(l) && /started/.test(l)); return s.length; }, 2500); if (n === 'First light') { shot('playing'); log(s); } ok(`${n} plays`, s.length > 0); }
  ok('the reminders are on the last one', await until(() => on('sound-liftoff'))); await wait(1500); const c = await channels(); log(c); ok('and only its channel is left', c.map((x) => x.id).sort().join() === 'default,sound-liftoff');
  await click('/^Try it as a reminder/'); await wait(2500); shot('tried'); ok('the try is there', shown().some((l) => l.includes('channel=sound-liftoff')));
  await click('/^First light/'); ok('on First light', await until(() => on('sound-first_light'))); await wait(2000); log(await channels()); await shut();
});
await step('it rings', async () => { const h = await fire('First light', '123009592026.40', 'block:b1', 'sound-first_light'); ok('with its sound, without an error', h.beep && !h.errs.length); });
await step('a real MP3', async () => {
  adb('push', 'song.mp3', '/sdcard/Download/Test song.mp3'); sh('content call --uri content://media --method scan_volume --arg external_primary'); await wait(2500);
  await start(); await wait(1000); await toSounds(); await click('/^Use a part of a song/'); await wait(1000); shot('cut-empty'); await js(`document.querySelector('[role=dialog] input[type=file]').click()`); await wait(4000); shot('file-picker'); log(find(/./).filter((x) => /documentsui/.test(x.pkg)).map((x) => x.text || x.desc).join(' | ').slice(0, 600));
  if (!find(/^Test song/).length) { await tapText(/^Show roots$/i); await wait(1200); await tapText(/^Downloads$/); await wait(1500); shot('file-picker-downloads'); }
  await tapText(/^Test song/); ok('it is opened', await until(async () => /0:48/.test(await text()), 20000)); log(await text()); shot('cut-open');
  await js(`(()=>{const r=document.querySelector('.snd-at');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(r,'20.5');r.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(700); await click('/^Play this part/'); await wait(1200); shot('cut-playing');
  // slide the song with a finger
  const y = await js(`(()=>{const b=document.querySelector('.snd-cut').getBoundingClientRect();return (b.top+b.height/2)*devicePixelRatio})()`), top = +(sh('wm size').match(/(\d+)x(\d+)/)?.[2] ?? 0); log('slide at', y, top); const was = await js(`document.querySelector('.snd-at').value`); sh(`input swipe 800 ${Math.round(y)} 400 ${Math.round(y)} 400`); await wait(1500); const is = await js(`document.querySelector('.snd-at').value`); log('from', was, 'to', is); ok('a finger slides the song', +is > +was); shot('cut-slid');
  await click('/^Use this part/'); await wait(3000); shot('own-chosen'); log(await text()); const own = (await channels()).find((c) => c.id.startsWith('sound-own-')); log(own); ok('the reminders are on it', !!own || (await until(async () => (await channels()).some((c) => c.id.startsWith('sound-own-')))));
  globalThis.own = (await channels()).find((c) => c.id.startsWith('sound-own-'))?.id; ok('all of them', await until(() => on(globalThis.own))); log(sh('content query --uri content://media/external/audio/media --projection _id:_display_name:relative_path:is_notification:mime_type:duration')); log(sh('ls -la /sdcard/Notifications/LogPlan')); try { adb('pull', '/sdcard/Notifications/LogPlan', 'out/kept'); } catch (e) { log('no copy', String(e)); } await shut();
});
await step('the own sound rings', async () => { const h = await fire('own', '123010592026.40', 'block:b2', globalThis.own); ok('own: with its sound, without an error', h.beep && !h.errs.length); });
await step('after a restart of the phone', async () => {
  sh('cmd appops write-settings'); await wait(1500); adb('reboot'); await wait(8000); execFileSync('adb', ['wait-for-device'], { timeout: 200000 }); await until(async () => sh('getprop sys.boot_completed') === '1', 200000); await wait(15000); await setup(); sh('settings put global hide_error_dialogs 1'); date('123011302026.00'); await wait(15000); log('exact alarms', sh(`appops get ${PKG} SCHEDULE_EXACT_ALARM`)); log(sh('date'), 'app running:', sh(`pidof ${PKG}`));
  const h = await fire('own after a restart, app not opened', '123011592026.40', 'block:b3', globalThis.own); ok('after a restart: with its sound, without an error', h.beep && !h.errs.length);
  await start(); await wait(4500); ok('and the app keeps it', await on(globalThis.own)); await toSounds(); shot('after-restart'); ok('chosen in the list', await js(`!!document.querySelector('.snd-row[aria-pressed=true]')?.innerText.includes('Test song')`)); await shut();
});
await step('Do Not Disturb and silent', async () => {
  sh('cmd notification set_dnd none'); await wait(800); await toSounds(); await wait(800); log(await text()); ok('the screen says so', /Do Not Disturb is on/.test(await text())); shot('dnd'); await shut(); let h = await fire('Do Not Disturb', '123012592026.40', 'block:b4', globalThis.own); ok('no sound then', !h.beep); sh('cmd notification set_dnd off'); await wait(800);
  sh('cmd audio set-ringer-mode SILENT 2>/dev/null || cmd media_session volume --stream 5 --set 0'); await start(); await toSounds(); await wait(900); log(await text()); shot('silent'); await shut(); sh('cmd audio set-ringer-mode NORMAL 2>/dev/null; cmd media_session volume --stream 5 --set 5');
});
await step('one for each kind, and none', async () => {
  await start(); await toSounds(); await click('/^A sound for each kind/'); await wait(900); shot('each'); await click('/^To-dos/'); await wait(900); await click('/^No sound/'); await wait(600); await click('/^Back to Reminder sound/'); await wait(800); await click('/^Habits/'); await wait(800); await click('/^Dusk/'); await wait(3500);
  const ids = new Set((await P('LocalNotifications', 'getPending')).notifications.map((n) => n.id)), l = kept().filter((n) => ids.has(n.id)).map((n) => [n.title, n.channelId ?? 'default']); log([...new Set(l.map(String))]); for (let i = 0; i < 3; i++) { shot(`habits-list-${i}`); await wait(900); } try { const r = await send('Page.captureScreenshot'); writeFileSync('out/habits-list-page.png', Buffer.from(r.result.data, 'base64')); } catch (e) { log('no page picture', String(e)); } await js(`document.querySelector('.snd-list').scrollTo(0,300)`); await wait(700); shot('habits-list-scrolled'); ok('each on its own', l.length > 10 && l.every(([t, c]) => c === (t === 'To-do' ? 'sound-none' : t === 'Read' ? 'sound-dusk' : t === 'Log/Plan' ? globalThis.own : globalThis.own))); shot('each-set'); await shut();
  const h = await fire('a silent to-do', '123019592026.40', 'todo:t1', 'sound-none'); ok('it shows without a sound', !h.beep);
});
await step("the phone's settings win", async () => {
  await start(); await toSounds(); await click('/^Blocks/'); await wait(900); await click('/^First light/'); await wait(3500); await js(`document.querySelector('.snd-list').scrollTo(0,9999)`);
  await P('Sounds', 'settings', { id: 'sound-first_light' }); await wait(2500); shot('phone-settings'); log(find(/./).map((x) => x.text || x.desc).join(' | ').slice(0, 500));
  const sw = nodes().find((x) => /Switch/.test(x.cls)); if (sw) { tap(sw); await wait(1200); shot('phone-settings-off'); } sh('input keyevent KEYCODE_BACK'); await wait(2500); const t = await text(); log(t); ok('the screen says that they are off', /turned off in your phone/.test(t)); shot('said-off');
  await P('Sounds', 'settings', { id: 'sound-first_light' }); await wait(2000); const s2 = nodes().find((x) => /Switch/.test(x.cls)); if (s2) { tap(s2); await wait(1000); } sh('input keyevent KEYCODE_BACK'); await wait(2000); ok('and no longer once they are on', !/turned off in your phone/.test(await text())); await shut();
});
await step('the own file is deleted', async () => {
  await toSounds(); await click('/^A sound for each kind/'); await wait(3000); log(sh(`rm -f '/sdcard/Notifications/LogPlan/'*; content delete --uri content://media/external/audio/media/${globalThis.own.slice(10)}`)); sh(`am force-stop ${PKG}`); await start(); await wait(5000); ok("back to the phone's sound", await on('default')); await toSounds(); shot('own-gone'); ok('the screen says why', /not on this phone/.test(await text())); await shut();
});
}
const crash = sh('logcat -b crash -d'); writeFileSync('out/crash.txt', crash); ok('the app never crashed', !crash.includes(PKG));
log(bad.length ? `FAILED: ${bad.join('; ')}` : 'all good'); process.exit(bad.length ? 1 : 0);
