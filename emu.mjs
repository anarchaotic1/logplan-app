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
const PART = process.env.PART || '', SECOND = ['the calendar', 'the lock', 'time goes on without the app', 'after a restart of the phone'], BOTH = ['2.6 with data, then 2.7 over it', 'widgets before and after they are added from the app', 'widgets on an older Android'];
const step = async (name, fn) => { if (PART && !BOTH.includes(name) && SECOND.includes(name) !== (PART === 'b')) return; log('---', name); try { await fn(); } catch (e) { bad.push(name); log('FAIL', name, String(e.stack || e).slice(0, 600)); shot(`failed-${name.replace(/\W+/g, '-')}`); } };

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
const file = (f) => sh(`run-as ${PKG} cat ${f}`);
const ticks = () => { const t = file('files/widget-ticks.json'); try { return JSON.parse(t); } catch { return []; } };
const copy = () => { try { return JSON.parse(file('no_backup/widget-copy.json')); } catch { return null; } };

const sdk = +sh('getprop ro.build.version.sdk'); sh('settings put global window_animation_scale 1'); sh('settings put global hide_error_dialogs 1');
try { adb('root'); await wait(3000); adb('wait-for-device'); } catch { log('no root'); }
sh('settings put global auto_time 0'); sh('settings put global auto_time_zone 0'); sh('setprop persist.sys.timezone Asia/Kolkata'); sh('settings put system time_12_24 24');
sh('date 122714102026.00'); sh('settings put system screen_off_timeout 1800000'); sh('svc power stayon true'); sh('input keyevent 82'); sh('wm dismiss-keyguard');
log('sdk', sdk, sh('date')); await home(); await wait(25000);
const D = '2026-12-27', S = '001798300000000:00000:seed', B = (id, start, dur, title, done) => ({ id, type: 'block', updatedAt: S, date: D, start, dur, title, log: '', cat: 'Work', done, remindLead: null });
const recs = [B('b1', 420, 45, 'Morning run', true), B('b2', 540, 120, 'Deep work: RTL review', true), B('b3', 690, 30, 'Stand-up notes', true), B('b4', 780, 45, 'Lunch', true), B('b5', 870, 90, 'Study: recall practice', false), B('b6', 1005, 10, 'Mail', false), B('b7', 1080, 60, 'Gym', false), B('b8', 1290, 30, 'Read', false)];
[['h1', 'Gym', { kind: 'daily' }], ['h2', 'Water', { kind: 'count', count: 3 }], ['h3', 'Read', { kind: 'daily' }]].forEach(([id, name, target], order) => recs.push({ id, type: 'habit', updatedAt: S, name, cue: '', target, restDays: [], createdOn: '2026-12-01', order }));
for (let i = 1; i < 13; i++) for (const h of ['h1', 'h3']) if (!(h === 'h3' && i > 5)) recs.push({ id: `hl:${h}:2026-12-${String(27 - i).padStart(2, '0')}`, type: 'habitLog', updatedAt: S, date: `2026-12-${String(27 - i).padStart(2, '0')}`, habitId: h, value: 1 });

if (sdk < 31) { // the app's own page needs a newer WebView than this image has; the widgets do not
  await step('widgets on an older Android', async () => {
    adb('install', '-r', '-t', 'apk/new.apk'); sh(`am start -W -n ${PKG}/.MainActivity`); await wait(6000);
    const pid = sh(`pidof ${PKG}`).split(' ')[0]; adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
    const t = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => x.type === 'page'); ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    ws.onmessage = (m) => { const d = JSON.parse(m.data); open.get(d.id)?.(d); open.delete(d.id); };
    const days = Array.from({ length: 15 }, (_, i) => ({ d: new Date(Date.UTC(2026, 11, 26 + i)).toISOString().slice(0, 10), sun: [398, 1081], b: i === 1 ? recs.filter((r) => r.type === 'block').map((b) => ({ i: b.id, t: b.title, s: b.start, l: b.dur, d: +b.done })) : [] }));
    const C = JSON.stringify({ v: 1, startHour: 0, look: 'dark', space: false, locked: false, days, habits: [{ i: 'h1', n: 'Gym', k: 'daily', c: 1, rest: [], since: '2026-12-20', from: '2026-12-20', v: [1, 1, 1, 1, 1, 1, 1, 0] }, { i: 'h2', n: 'Water', k: 'count', c: 3, rest: [], since: '2026-12-20', from: '2026-12-20', v: [3, 3, 3, 0, 0, 0, 0, 1] }, { i: 'h3', n: 'Read a book', k: 'daily', c: 1, rest: [], since: '2026-12-20', from: '2026-12-20', v: [1, 1, 1, 1, 1, 1, 1, 1] }] });
    const save = (c) => js(`Capacitor.nativePromise('Widgets','save',{copy:${JSON.stringify(c)},done:[]})`);
    log('webview', await js('navigator.userAgent')); await save(C);
    for (const k of ['horizon', 'dial', 'habits', 'quick']) { await js(`Capacitor.nativePromise('Widgets','pin',{kind:'${k}'})`); await wait(2000); await tapText(/^(Add automatically|Add to home screen)$/i); await wait(1500); }
    await home(); shot('home'); sh('input swipe 900 1200 150 1200 250'); await wait(1200); shot('home-2'); await home();
    let x = find(/^Complete: /)[0]; if (!x) { sh('input swipe 900 1200 150 1200 250'); await wait(1200); x = find(/^Complete: /)[0]; } tap(x); await wait(400); shot('tapped'); await wait(3000); shot('next');
    const k = ticks(); log(k); ok('one tick is kept', k.length === 1 && k[0].id === 'b5'); ok('the next block stands there', find(/^Complete: Mail/).length === 1);
    await save(C.replace('"look":"dark"', '"look":"light"')).catch(log); await wait(1500); shot('light');
  });
  const crash = sh('logcat -b crash -d'); writeFileSync('out/crash.txt', crash); ok('the app never crashed', !crash.includes(PKG)); const w = sh('logcat -d -s LogPlanWidgets'); log(w); ok('every widget was drawn', !/LogPlanWidgets:/.test(w));
  log(bad.length ? `FAILED: ${bad.join('; ')}` : 'all good'); process.exit(bad.length ? 1 : 0);
}
await step('2.6 with data, then 2.7 over it', async () => {
  adb('install', '-r', 'apk/old.apk'); await start(); await wait(6000); for (let i = 0; i < 3; i++) try { await put(recs, { name: 'Test', haptics: false }); break; } catch (e) { log('again', String(e)); sh(`am force-stop ${PKG}`); await start(); await wait(4000); } await reload(); await wait(1500); shot('v26');
  const cold = async (v) => { try { sh(`am force-stop ${PKG}`); await wait(1500); const t = Date.now(); await start(); const up = Date.now() - t; while (Date.now() - t < 25000 && !(await js(`!!document.querySelector('.strip')`))) await wait(50); log(v, 'cold start: page', up, 'ms, day drawn', Date.now() - t, 'ms;', await js(`JSON.stringify([performance.now(), performance.getEntriesByType('paint').map(x=>[x.name,Math.round(x.startTime)])])`)); } catch (e) { log(v, 'cold start not measured', String(e)); await start(); } }; for (let i = 0; i < 4; i++) await cold('2.6');
  const before = await all();
  sh(`am force-stop ${PKG}`); log(adb('install', '-r', 'apk/new.apk').toString().trim());
  await start(); await wait(600); shot('v27-first-moment'); await wait(3500); shot('v27-after-update');
  const after = await all(), s = (l) => JSON.stringify([...l].sort((a, b) => (a.id < b.id ? -1 : 1)));
  ok('every record is as it was', s(before) === s(after), `${before.length} ${after.length}`);
  for (let i = 0; i < 4; i++) await cold('2.7');
  ok('no first card for someone with entries', !(await js(`!!document.querySelector('.first-card')`)));
  ok('the copy for the widgets is written', copy()?.days?.length === 15);
});
await step('widgets before and after they are added from the app', async () => {
  await click('/^Settings$/'); await wait(900); await click('/^Home screen widgets/'); await wait(1200); shot('sheet-horizon');
  for (const [i, name] of ['Quick add', 'Horizon', 'Day dial', 'Habits'].entries()) {
    await click(`/^${name}$/`); await wait(1200); shot(`sheet-${name.replace(' ', '-')}`);
    await click('/^Add to home screen$/'); await wait(1800); if (!i) shot('pin-question');
    await tapText(/^(Add automatically|Add to home screen|Add to Home screen|ADD AUTOMATICALLY|Add)$/i); await wait(5000); await start(); await wait(1200); if (!(await js(`!!document.querySelector('[role=dialog]')`))) { await click('/^Settings$/'); await wait(900); await click('/^Home screen widgets/'); await wait(900); }
  }
  await wait(1500); const st = sh('dumpsys appwidget'); writeFileSync('out/appwidget.txt', st);
  await js(`document.querySelector('[role=dialog] button[aria-label=Close]')?.click()`); await home(); await wait(1500); shot('home-dark'); sh('date 122714522026.00'); await wait(2500); shot('home-dark-timer'); sh('date 122714122026.00'); await wait(2500);
  for (let i = 0; i < 2; i++) { sh('input swipe 900 1200 150 1200 250'); await wait(1200); shot(`home-dark-page${i + 2}`); }
});
const showPage = async (re) => { await home(); // some launchers stay on the page of the last widget: look to the left first, then to the right
  for (const dir of ['150 1200 900 1200', '900 1200 150 1200']) { for (let i = 0; i < 4; i++) { const x = find(re); if (x.length) return x[0]; if (i < 3) { sh(`input swipe ${dir} 250`); await wait(1200); } } await home(); } throw new Error(`no widget with ${re}`); };
await step('previews', async () => {
  await start(); for (const [k, w] of [['horizon', 340], ['dial', 170], ['habits', 340], ['quick', 170]]) { const p = await js(`Capacitor.Plugins.Widgets.preview({kind:'${k}',width:${w}})`); writeFileSync(`out/preview-${k}.png`, Buffer.from(p.image.split(',')[1], 'base64')); }
});
await step('a tick on Horizon', async () => {
  let x = await showPage(/^Complete: /); log(x); shot('horizon-before'); tap(x); await wait(350); shot('horizon-tapped-350ms'); await wait(700); shot('horizon-tapped-1s'); await wait(2500); shot('horizon-next');
  const t = ticks(); log(t); const kept = t.length === 1 && t[0].id === 'b5' && t[0].to === 1; ok('one tick is kept, or the running app has it already', kept || (!t.length && (await all().catch(() => [])).find((r) => r.id === 'b5')?.done === true));
  ok('the next block stands there', find(/^Complete: Mail/).length === 1);
  await start(); await wait(2500);
  ok('the app has it', (await all()).find((r) => r.id === 'b5').done === true); ok('and took it off the list', ticks().length === 0); shot('app-after-tick');
});
const all0 = async () => { await start(); await wait(2500); return all(); };
await step('tick and take back at once', async () => {
  const x = await showPage(/^Complete: Mail/); tap(x); await wait(900); shot('mail-ticked'); tap(x); await wait(1500); shot('mail-taken-back'); ok('it is open again', find(/^Complete: Mail/).length === 1);
  tap(x); await wait(3150); tap(x); await wait(1500); shot('mail-and-a-late-tap'); ok('a tap as the next one comes does nothing', find(/^Complete: Gym/).length === 1);
  const a = await all0(); ok('Mail is done and Gym is not', a.find((r) => r.id === 'b6').done && !a.find((r) => r.id === 'b7').done); ok('nothing is left on the list', ticks().length === 0);
});
await step('habits', async () => {
  let x = await showPage(/^Water, /); shot('habits-before'); tap(x); await wait(900); tap(x); await wait(900); tap((await showPage(/^Gym, /))); await wait(1200); shot('habits-after');
  log(find(/^(Water|Gym|Read), /).map((y) => y.desc)); ok('Gym counts 13 days', find(/^Gym, done today, 13 days/).length === 1); ok('Water counts two', find(/^Water, 2 of 3 today/).length === 1);
  await start(); await wait(2500); const a = await all(); ok('the app has the habits', a.find((r) => r.id === `hl:h1:${D}`)?.value === 1 && a.find((r) => r.id === `hl:h2:${D}`)?.value === 2);
});
await step('Quick add', async () => {
  for (const [re, name] of [[/^Add a to-do$/, 'todo'], [/^Add a block$/, 'block'], [/^Add a meal$/, 'meal']]) {
    tap(await showPage(re)); await wait(name === 'todo' ? 3000 : 2500); await page(); shot(`quick-${name}`); await wait(5000); shot(`quick-${name}-later`); log(name, sh('dumpsys input_method | grep -E "mInputShown|mIsInputViewShown|mWindowVisible"'));
    ok(`${name}: a field has the cursor`, /INPUT|TEXTAREA/.test(await js('document.activeElement.tagName'))); ok(`${name}: the keyboard is up`, /mInputShown=true/.test(sh('dumpsys input_method')));
    sh('input keyevent KEYCODE_BACK'); await wait(700); await js(`document.querySelector('[role=dialog] button[aria-label=Close]')?.click()`); await wait(700);
  }
  await showPage(/^Add a to-do$/); sh(`am kill ${PKG}`); await wait(800); log('process', sh(`pidof ${PKG}`)); tap(find(/^Add a to-do$/)[0]); for (const n of [1, 2, 3, 4, 6]) { await wait(n > 4 ? 6000 : 3000); shot(`quick-cold-${n * 3}s`); } await page(); ok('cold: the keyboard is up', /mInputShown=true/.test(sh('dumpsys input_method'))); ok('also when the app was closed', /INPUT|TEXTAREA/.test(await js('document.activeElement.tagName')));
});
await step('the calendar', async () => {
  const acc = 'caller_is_syncadapter=true\\&account_name=me@example.com\\&account_type=com.example', bind = (o) => Object.entries(o).map(([k, [t, v]]) => `--bind ${k}:${t}:${String(v).replace(/ /g, '\\ ')}`).join(' ');
  for (const [i, c] of [['Work', 0xc2413b], ['Family', 0x1e8e5a], ['Football', 0x888888]].entries()) log(sh(`content insert --uri content://com.android.calendar/calendars?${acc} ${bind({ _id: ['i', i + 1], name: ['s', c[0]], calendar_displayName: ['s', c[0]], calendar_color: ['i', c[1] | 0xff000000], visible: ['i', i < 2 ? 1 : 0], sync_events: ['i', 1], calendar_access_level: ['i', 700], ownerAccount: ['s', 'me@example.com'], account_name: ['s', 'me@example.com'], account_type: ['s', 'com.example'] })}`));
  const T = (h, d = '27') => Date.parse(`2026-12-${d}T${h}:00+05:30`), E = (cal, title, a, b, o = {}) => log(sh(`content insert --uri content://com.android.calendar/events?${acc} ${bind({ calendar_id: ['i', cal], title: ['s', title], dtstart: ['l', a], ...(b ? { dtend: ['l', b] } : {}), eventTimezone: ['s', 'Asia/Kolkata'], ...o })}`));
  E(1, 'Design review', T('17:00'), T('18:00'), { eventLocation: ['s', 'Room 2'] }); E(1, 'Stand-up', T('09:30', '21'), 0, { duration: ['s', 'P900S'], rrule: ['s', 'FREQ=DAILY'] }); E(2, 'Call Mom', T('19:30'), T('20:00')); E(3, 'Derby', T('20:00'), T('21:30')); E(2, 'Diwali holiday', Date.parse('2026-12-27T00:00:00Z'), Date.parse('2026-12-28T00:00:00Z'), { allDay: ['i', 1], eventTimezone: ['s', 'UTC'] });
  log(sh('content query --uri content://com.android.calendar/events --projection _id:title:calendar_id:dtstart'));
  await start(); await wait(1000); await click('/^Settings$/'); await wait(900); await click('/^Calendars/'); await wait(900); shot('calendar-why'); await click('/^Choose calendars$/'); await wait(1500); shot('calendar-question');
  await tapText(/^(Don.?t allow|DENY|Deny)$/i); await wait(1500); shot('calendar-refused'); ok('a no is answered in words', /Android did not allow/.test(await js(`document.querySelector('[role=dialog]').innerText`)));
  await click('/^Choose calendars$/'); await wait(1500); await tapText(/^(Allow|ALLOW|While using the app)$/i); await wait(2500); shot('calendar-list');
  const t = await js(`document.querySelector('[role=dialog]').innerText`); log(t); ok('all three calendars', /Work/.test(t) && /Family/.test(t) && /Football/.test(t));
  await click('/^Done$/'); await wait(1500); await js(`[...document.querySelectorAll('[role=dialog] button[aria-label=Close]')].at(-1)?.click()`); await wait(1500); shot('calendar-today');
  const day = await js(`document.querySelector('#main').innerText`); log(day.slice(0, 1500)); ok('events are in the day', /Design review/.test(day) && /Stand-up/.test(day) && /Call Mom/.test(day) && /holiday/.test(day)); ok('the hidden calendar is not', !/Derby/.test(day));
  await js(`document.querySelector('.blocks')?.scrollIntoView()`); await wait(800); shot('calendar-blocks');
  sh('content update --uri content://com.android.calendar/events --bind title:s:Design\\ review\\ B --where "title=\'Design review\'"'); await wait(3000); ok('a change in the calendar shows by itself', /Design review B/.test(await js(`document.querySelector('#main').innerText`)));
  ok('the app cannot write', /SecurityException|Permission Denial|denied/i.test(sh(`dumpsys package ${PKG} | grep WRITE_CALENDAR || echo denied`)));
  sh(`pm revoke ${PKG} android.permission.READ_CALENDAR`); await wait(1000); await start(); await wait(3000); ok('taken away: the events are gone', !/Call Mom/.test(await js(`document.querySelector('#main').innerText`))); shot('calendar-revoked');
  sh(`pm grant ${PKG} android.permission.READ_CALENDAR`);
});
await step('looks', async () => {
  for (const [name, s] of [['light', { look: 'light' }], ['space', { look: 'dark', space: true, spaceFound: true }], ['phone', { look: 'phone', space: false }]]) {
    await start(); await put([], s); await reload(); await wait(2000); await showPage(/^Complete: |^Horizon/).catch(() => {}); for (let i = 1; i < 4; i++) { shot(`home-${name}-page${i}`); sh('input swipe 900 1200 150 1200 250'); await wait(1300); }
    if (name === 'phone') await showPage(/^Complete: /); if (name === 'phone') for (const m of ['yes', 'no']) { sh(`cmd uimode night ${m}`); await wait(2500); shot(`home-phone-night-${m}`); }
  }
  await start(); await put([], { look: 'dark' }); await reload(); await wait(1500);
});
await step('the lock', async () => {
  await put([], { lock: true }); await reload().catch(() => {}); await wait(2500); await showPage(/Locked/); shot('home-locked'); const c = copy(); ok('nothing in the copy', c?.locked === true && !JSON.stringify(c).includes('Gym')); ok('nothing to tick', find(/^Complete/).length === 0);
  sh(`am force-stop ${PKG}`); sh(`am start -W -n ${PKG}/.MainActivity`); await wait(3000); shot('locked-app');
  try { await page(); await put([], { lock: false }); await reload(); await wait(2500); } catch (e) { log(String(e)); }
});
await step('time goes on without the app', async () => {
  sh(`am force-stop ${PKG}`); await home(); await wait(500); // a stopped app gets no alarm: only Android's own calls and taps
  await start(); await wait(2500); await home(); sh(`am kill ${PKG}`); await showPage(/Dec\. /); const before = find(/blocks done/).map((x) => x.desc); log(before);
  sh('date 122716542026.45'); await wait(1500); shot('timer-running'); await wait(20000); log(sh('date')); let now = find(/blocks done/).map((x) => x.desc); log(now); shot('later-1655'); ok('the block of the moment changed by itself', JSON.stringify(now) !== JSON.stringify(before), now[0]);
  sh('date 122723595026.50'.replace('5950', '5920')); await wait(1500); sh('date 122723592026.50'); for (let i = 0; i < 30; i++) { await wait(3000); now = find(/Dec\. /).map((x) => x.desc); if (now.some((x) => /Mon 28/.test(x))) break; } log('seen at', sh('date')); log(now); shot('after-midnight'); ok('a new day begins by itself', now.some((x) => /Mon 28 Dec/.test(x)));
  sh('date 122714152026.00'); await wait(2500);
  if (sdk >= 31) sh('cmd alarm set-timezone Europe/Berlin'); else sh('setprop persist.sys.timezone Europe/Berlin; am broadcast -a android.intent.action.TIMEZONE_CHANGED'); await wait(3500); log(sh('date')); shot('berlin'); log(find(/Dec\./).map((x) => x.desc));
  if (sdk >= 31) sh('cmd alarm set-timezone Asia/Kolkata'); else sh('setprop persist.sys.timezone Asia/Kolkata; am broadcast -a android.intent.action.TIMEZONE_CHANGED'); await wait(1500);
});
await step('after a restart of the phone', async () => {
  await showPage(/^Complete: /); sh(`am kill ${PKG}`); await wait(700); const x = find(/^Complete: /)[0]; log('process', sh(`pidof ${PKG}`)); tap(x); await wait(1500); const kept = ticks(); log(kept.length);
  adb('reboot'); await wait(15000); adb('wait-for-device'); for (let i = 0; i < 90 && sh('getprop sys.boot_completed') !== '1'; i++) await wait(1000); try { adb('root'); await wait(3000); adb('wait-for-device'); } catch { /* no root */ }
  await wait(15000); sh('input keyevent 82'); sh('wm dismiss-keyguard'); await wait(2500); await showPage(/Dec\. |Open Log/); await wait(1500); shot('after-restart'); sh('settings put global auto_time 0'); log(sh('date'));
  ok('the tick is still there', ticks().length === kept.length && kept.length > 0); ok('the widget is drawn without the app', find(/Log.Plan|blocks done|Open Log/).length > 0);
  await start(); await wait(3500); ok('and arrives once', ticks().length === 0); const id = kept.at(-1).id; ok('in the right block', (await all()).find((r) => r.id === id)?.done === true);
});
const crash = sh('logcat -b crash -d'); writeFileSync('out/crash.txt', crash); ok('the app never crashed', !crash.includes(PKG));
log(bad.length ? `FAILED: ${bad.join('; ')}` : 'all good'); process.exit(bad.length ? 1 : 0);
