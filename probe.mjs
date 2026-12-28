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

if (process.env.PART === 's') { await import('./emu-sounds.mjs'); } else {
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

const part=process.env.PART; const alive=()=>{try{return /device$/m.test(adb('devices').toString())}catch{return false}};
await setup(); sh('date 122814302026.00'); await wait(8000);
if(part==='k4'){ for(let i=0;i<8;i++){sh('am start -a android.settings.APP_SEARCH_SETTINGS');await wait(3000);sh('input text hello');await wait(1200);log(i,'alive',alive(),sh('dumpsys input_method | grep -m1 mInputShown'));sh('input keyevent KEYCODE_BACK');await wait(700);sh('input keyevent KEYCODE_HOME');await wait(900);} process.exit(0); }
adb('install','-r','-t',part==='k1'?'apk/old.apk':'apk/new.apk'); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); sh(`appops set ${PKG} SCHEDULE_EXACT_ALARM allow`);
if(part==='k3'){ for(const m of sh('ime list -s').split('\n').filter(Boolean)) sh(`ime disable ${m.trim()}`); }
await start(); await wait(4000); await put(recs,{name:'Hari',haptics:false,startHour:0,look:'light'}); await reload(); await wait(3000);
const css={m:'.tape{-webkit-mask:none!important;mask:none!important}',t:'.tape-w{display:none!important}',r:'.tape-r{display:none!important}',c:'.lg-more,.lg-cats{display:none!important}'}[part]; if(css) await js(`document.head.insertAdjacentHTML('beforeend','<style>${css}</style>')`);
for(let i=0;i<6;i++){ await click(part==='k1'?'/^Quick capture$/':'/^Log$/'); await wait(2200); log(i,'open, alive',alive(),sh('dumpsys input_method | grep -m1 mInputShown').trim()); shot(`${part}-${i}`); await js(`[...document.querySelectorAll('[role=dialog]:not([inert]) button[aria-label=Close]')].at(-1)?.click()`); await wait(1200); }
log('survived'); process.exit(0);
}