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

if (/^k/.test(process.env.PART)) { await import('./probe.mjs'); } else if (process.env.PART === 's') { await import('./emu-sounds.mjs'); } else {
const P = (plugin, method, o = {}) => js(`Capacitor.nativePromise('${plugin}','${method}',${JSON.stringify(o)})`);
const D = '2026-12-28', S = '001798300000000:00000:seed', day = (n) => new Date(Date.UTC(2026, 11, 28 + n)).toISOString().slice(0, 10);
const R = (type, id, o) => ({ id, type, updatedAt: S, ...o }), B = (id, date, start, dur, title, o = {}) => R('block', id, { date, start, dur, title, log: '', cat: 'Work', done: false, remindLead: null, ...o });
const recs = [];
for (let i = 1; i < 60; i++) recs.push(B(`p1-${i}`, day(-i), 540, 90, 'Deep work', { done: i % 4 > 0, actualDur: i % 5 ? undefined : 70, log: i % 3 ? '' : 'Closed two reviews\nand one more' }), B(`p2-${i}`, day(-i), 1080, 60, 'Gym', { done: i % 3 > 0, cat: 'Health', cue: 'after work' }), R('todo', `pt-${i}`, { date: day(-i), text: `Task ${i}`, done: i > 3, time: i % 2 ? 600 : null, remindAt: null, when: i % 7 ? undefined : 'after lunch' }), R('sleep', `sleep:${day(-i)}`, { date: day(-i), bed: 1380, wake: 420 + i }), R('journal', `journal:${day(-i)}`, { date: day(-i), intention: `Line ${i}`, text: 'Free text', win: 'w', lesson: '', ifThen: '', mood: 3, energy: null, tags: ['x'], photos: [] }), R('meal', `m-${i}`, { date: day(-i), time: 790, name: 'Dal rice', tag: 'Lunch', plate: ['veg'], kcal: 500 }), R('habitLog', `hl:h1:${day(-i)}`, { date: day(-i), habitId: 'h1', value: 1 }));
recs.push(B('b1', D, 540, 60, 'Deep work', { done: true }), B('b2', D, 870, 90, 'Study', { cat: 'Study' }), B('b3', D, 1080, 60, 'Gym', { remindLead: 10 }), B('b4', day(1), 600, 60, 'Dentist', { remindLead: 30 }), R('todo', 't1', { date: D, text: 'Call the bank', done: false, time: 1140, remindAt: 1140 }), R('todo', 't2', { date: D, text: 'Renew card', done: true, main: true }),
  R('habit', 'h1', { name: 'Read', cue: 'tea', target: { kind: 'daily' }, restDays: [6], createdOn: '2026-10-01', order: 0, remindTime: 1260 }), R('countdown', 'c1', { label: 'IELTS', target: day(5) }), R('weekReview', 'wr:2026-12-14', { date: '2026-12-14', good: 'Mornings', drop: 'Phone late', obstacle: '', plan: '' }), R('template', 'tp1', { name: 'Standard', blocks: [{ start: 540, dur: 60, title: 'Deep work', cat: 'Work' }] }), R('mealCat', 'mc1', { name: 'Dal rice' }), R('recurring', 'rc1', { kind: 'todo', title: 'Water plants', days: [0, 2, 4], from: day(20) }), R('block', 'gone', { date: day(-2), deleted: true }));
const kv = (k, v) => js(`(async()=>{${DB}const tx=db.transaction('kv','readwrite');tx.objectStore('kv').put({key:${JSON.stringify(k)},value:${JSON.stringify(v)}});await new Promise(r=>{tx.oncomplete=r});db.close()})()`);
const kvOf = (k) => js(`(async()=>{${DB}const v=await new Promise(r=>{const q=db.transaction('kv').objectStore('kv').get(${JSON.stringify(k)});q.onsuccess=()=>r(q.result)});db.close();return v?.value})()`);
const body = () => js(`document.querySelector('#main').innerText`), same = (l) => JSON.stringify([...l].sort((a, b) => (a.id < b.id ? -1 : 1)));
const notes = () => { const d = sh('dumpsys notification --noredact'); return d.split('NotificationRecord(').slice(1).filter((x) => x.includes(`pkg=${PKG}`)); };
const files = () => sh('ls -la /sdcard/Documents/LogPlan 2>&1'), shut2 = async () => { await js(`[...document.querySelectorAll('[role=dialog]:not([inert]) button[aria-label=Close]')].at(-1)?.click()`); await wait(900); };
const pull = () => { const f = sh('ls -t /sdcard/Documents/LogPlan/logplan-2*.json').split('\n')[0]; return JSON.parse(adb('shell', `cat '${f}'`).toString()); };
/** Gives a file to "Restore from backup files", in pieces that fit through. */
const restore = async (o) => {
  const t = JSON.stringify(o); await js('window.__t=""'); for (let i = 0; i < t.length; i += 2e5) await js(`window.__t+=${JSON.stringify(t.slice(i, i + 2e5))};0`);
  await click('/^Settings$/'); await wait(1200); ok('the file box is there', await js(`(()=>{const i=document.querySelector('[role=dialog] input[type=file][accept*=json]');if(!i)return false;const d=new DataTransfer();d.items.add(new File([window.__t],'logplan-2026-12-28-x.json',{type:'application/json'}));i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}));return true})()`));
  await wait(2500); log(await js(`[...document.querySelectorAll('[role=dialog]')].map(e=>e.innerText).join(' ').match(/Import \\d[^\\n]*/)?.[0]??'no question'`)); await click('/^(Import|Restore)$/'); await wait(3500); await shut2();
};
await setup(); const date = (d) => sh(`date ${d}`); date('122814302026.00'); log('sdk', sdk, sh('date')); await wait(12000);
let old28, before, set;
await step('2.8 with everything in it and a Focus session running, then 2.9 over it', async () => {
  adb('install', '-r', '-t', 'apk/old.apk'); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); sh(`appops set ${PKG} SCHEDULE_EXACT_ALARM allow`); await start(); await wait(5000);
  await put(recs, { name: 'Hari', haptics: false, startHour: 0, remindLead: 15, sleepTarget: 450, cats: ['Work', 'Study', 'Health', 'Life', 'Rest', 'Errands'], focusLen: 45, look: 'light', dayOrder: ['journal', 'strip', 'now', 'days', 'todos', 'blocks', 'sleep'] }); await reload(); await wait(3500);
  await click('/^Start a focus timer for Study/'); await wait(1500); shot('v28-focus'); const f = await kvOf('focus'); log('focus in 2.8', f); ok('a session runs in 2.8', f?.blockId === 'b2' && f.len > 0);
  await click('/^(Hide|Keep in the background)$/').catch(() => sh('input keyevent KEYCODE_BACK')); await wait(900); shot('v28');
  await click('/^Settings$/'); await wait(900); await click('/^Back up now$/'); await wait(6000); await shut2(); log(files()); old28 = pull(); ok('2.8 made a backup', old28.recs.length >= recs.length, old28.recs.length);
  before = await all(); set = await kvOf('settings'); const pend = (await P('LocalNotifications', 'getPending')).notifications.length; log('pending', pend);
  sh(`am force-stop ${PKG}`); date('122814402026.00'); log(adb('install', '-r', '-t', 'apk/new.apk').toString().trim()); await start(); await wait(700); shot('v29-first-moment'); await wait(4500); shot('v29');
  const after = await all(); ok('every record is as it was', same(before) === same(after), `${before.length} ${after.length}`); if (same(before) !== same(after)) { const m = new Map(before.map((r) => [r.id, JSON.stringify(r)])); log(after.filter((r) => m.get(r.id) !== JSON.stringify(r)).slice(0, 5)); }
  const s2 = await kvOf('settings'); ok('every setting is as it was', Object.entries(set).every(([k, v]) => JSON.stringify(s2[k]) === JSON.stringify(v))); const p2 = (await P('LocalNotifications', 'getPending')).notifications.length; ok('the reminders are planned', p2 === pend, `${pend} ${p2}`);
  const t = await body(); ok('the session goes on as a timer', /On your plan · since 14:3/.test(t)); ok('the old order holds', t.indexOf('Journal') < t.indexOf('On your plan')); ok('no welcome card', !(await js(`!!document.querySelector('.first-card')`)));
  const g = notes().find((x) => /channel=timer/.test(x)); ok('the timer is among the notifications', !!g && /showChronometer=Boolean \(true\)/.test(g)); if (g) log(g.slice(0, 300)); sh('cmd statusbar expand-notifications'); await wait(1800); shot('v29-timer-note'); sh('cmd statusbar collapse'); await wait(900);
  await click('/^Stop, done$/'); await wait(1500); const b = (await all()).find((r) => r.id === 'b2'); ok('stopped: at most its own length', b.done && b.actualDur >= 9 && b.actualDur <= f.len, b.actualDur); await wait(800); ok('and off the notifications', !notes().some((x) => /channel=timer/.test(x)));
});
const lg = (l) => l.filter((r) => r.logged && !r.deleted);
await step('logging, a timer without a block, steps and any day, on the phone', async () => {
  await click('/^Log$/'); await wait(1500); shot('log-sheet'); sh('input text Fixed%sthe%stap'); await wait(900); shot('log-typed'); ok('the keyboard writes into the name', (await js(`document.querySelector('[role=dialog] .lg-name').value`)) === 'Fixed the tap');
  sh('input keyevent KEYCODE_BACK'); await wait(900); // the keyboard goes, the sheet stays
  ok('Back only puts the keyboard away', await js(`!!document.querySelector('[role=dialog]:not([inert]) .lg-name')`));
  sh('uiautomator dump /sdcard/u.xml'); const topY = +(sh('cat /sdcard/u.xml').match(/class="android.webkit.WebView"[^>]*bounds="\[(\d+),(\d+)\]/)?.[2] ?? 0); log('the page begins at', topY); const k = await js(`(()=>{const r=document.querySelector('[role=dialog] .kn.a').getBoundingClientRect();const d=devicePixelRatio;return [Math.round((r.left+r.width/2)*d),Math.round((r.top+r.height/2)*d),d]})()`), was = await js(`document.querySelector('[role=dialog] .lg-len').innerText`);
  sh(`input swipe ${k[0]} ${k[1] + topY} ${Math.round(k[0] - 70 * k[2])} ${k[1] + topY} 700`); await wait(900); const now = await js(`document.querySelector('[role=dialog] .lg-len').innerText`); ok('a finger pulls the start on the tape', was !== now, `${was} ${now}`); shot('log-pulled'); ok('the sheet stays in place', (await js(`document.querySelector('[role=dialog] .sheet-body').scrollLeft`)) === 0);
  await click('/^Log it$/'); await wait(1500); ok('it is logged', lg(await all())[0]?.title === 'Fixed the tap', lg(await all())); shot('today-logged');
  await click('/^Quick capture$/'); await wait(1200); await click('/^Start timer$/'); await wait(1500); ok('the timer runs', notes().some((x) => /channel=timer/.test(x))); await home(); sh(`am force-stop ${PKG}`); await start(); await wait(3000); ok('also after the app was closed', /Timer · since/.test(await body())); shot('timer-after-restart');
  await click('/^Discard$/'); await wait(900); ok('discarded', !/Timer · since/.test(await body()));
  await click('/^To-do:\\s*Call the bank/'); await wait(900); await click('/^Any day$/'); await wait(900); const u = (await all()).find((r) => r.id === 't1'); ok('kept for any day', u.undated === true && u.date === '9999-12-31' && u.remindAt === null); shot('any-day');
  await click('/^Hours of the day$/'); await wait(1200); shot('folded'); await reload(); await wait(1000); ok('stays folded', !(await js(`!!document.querySelector('.tl')`))); await click('/^Hours of the day$/'); await wait(1200);
  await click('/^Hour view$/'); await wait(1500); shot('hour-view'); sh('input keyevent KEYCODE_BACK'); await wait(1200); ok('Back leaves the hour view', !(await js(`!!document.querySelector('.hv')`)));
  for (const t of ['Calendar', 'Meals', 'Habits', 'Sleep']) { await click(`/^${t}/`); await wait(1100); shot(`tab-${t}`); } sh('input keyevent KEYCODE_BACK'); await wait(1000); ok('Back from Sleep is Today', /December/.test(await body()));
});
await step('a backup of 2.9, a fresh install, and everything back', async () => {
  await click('/^Settings$/'); await wait(900); await click('/^Back up now$/'); await wait(6000); await shut2(); const a = await all(), file = pull(); ok('the file holds the new kinds', lg(file.recs).length === 1 && file.recs.some((r) => r.undated)); log(files());
  adb('uninstall', PKG); adb('install', '-t', 'apk/new.apk'); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); await start(); await wait(5000); shot('fresh'); const none = (await all()).length; log('records in the fresh install', none);
  if (await js(`!!document.querySelector('.first-card')`)) { await click('/^Not now$/'); await wait(900); }
  await restore(file); const c = await all(), live = (l) => l.filter((r) => !r.deleted); ok('all records are back', same(live(a)) === same(live(c)), `${live(a).length} ${live(c).length}`); await reload(); await wait(2500); shot('restored'); ok('and shown', /Fixed the tap/.test(await body()));
  const s = await kvOf('settings'); ok('settings too', s.name === 'Hari' && s.sleepTarget === 450, s.name);
});
await step('a backup made by 2.8 into a fresh 2.9', async () => {
  adb('uninstall', PKG); adb('install', '-t', 'apk/new.apk'); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); await start(); await wait(5000); if (await js(`!!document.querySelector('.first-card')`)) { await click('/^Not now$/'); await wait(900); }
  await restore(old28); const c = await all(), live = (l) => same(l.filter((r) => !r.deleted && !r.id.startsWith('rc:'))); ok('all records of 2.8 are there', live(old28.recs) === live(c), `${old28.recs.length} ${c.length}`); await reload(); await wait(2500); shot('from-28');
});
await step('the three looks', async () => { for (const [n2, s] of [['light', { look: 'light' }], ['dark', { look: 'dark' }], ['space', { look: 'dark', space: true, spaceFound: true }]]) { await put([], s); await reload(); await wait(2500); shot(`look-${n2}`); } });
const crash = sh('logcat -b crash -d'); writeFileSync('out/crash.txt', crash); ok('the app never crashed', !crash.includes(PKG));
log(bad.length ? `FAILED: ${bad.join('; ')}` : 'all good'); process.exit(bad.length ? 1 : 0);
}
