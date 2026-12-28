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
sh(`mkdir -p /sdcard/x`); adb('install', '-r', '-t', 'apk/new.apk'); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); sh(`appops set ${PKG} SCHEDULE_EXACT_ALARM allow`);
await start(); await wait(3000); await put(recs, { name: 'Test', haptics: false }); log(await js('navigator.userAgent'));
const go = async (k) => {
  await put([], { name: 'Test', haptics: false, sound: { all: 'phone', each: false } }); await reload();
  await toSounds(); await click('/^A sound for each kind/'); await wait(800); await click('/^To-dos/'); await wait(900); await click('/^No sound/'); await wait(600); await click('/^Back to Reminder sound/'); await wait(800); await click('/^Habits/'); await wait(800); await click('/^Dusk/'); await wait(2600);
  shot(`${k}-2-dusk`); await js(`document.querySelector('.snd-list').scrollTo(0,300)`); await wait(600); shot(`${k}-3-scrolled`); await shut();
};
await step('a', () => go('a')); await step('a2', () => go('a2'));
// a bare page with none of the app's code or styles: a list, then one row changes colour
await step('bare', async () => {
  await js(`(()=>{document.querySelectorAll('link[rel=stylesheet],style').forEach(e=>e.remove());document.body.innerHTML='<div id=v style="position:fixed;inset:0;background:#123"></div>';const v=document.getElementById('v');window.fill=(t)=>{v.innerHTML='<div style="height:60px;color:#fff">'+t+'</div><div id=l style="position:absolute;top:200px;bottom:20px;left:10px;right:10px;overflow:auto">'+Array.from({length:14},(_,i)=>'<div style="height:56px;color:#fff;font:18px sans-serif;border-bottom:1px solid #fff">'+t+' row '+i+'</div>').join('')+'</div>'};fill('first')})()`);
  await wait(900); await js(`fill('second')`); await wait(900); await js(`fill('third')`); await wait(900); shot('bare-1-dusk'); await js(`document.getElementById('l').children[4].style.color='#5ff'`); await wait(500); await js(`document.getElementById('l').children[4].style.fontWeight='700'`); await wait(900); shot('bare-2-scrolled');
});
if (process.env.PART === 'v') await step('whole', async () => { sh(`am force-stop ${PKG}`); sh(`echo '_ --disable-partial-raster' > /data/local/tmp/webview-command-line; chmod 644 /data/local/tmp/webview-command-line; settings put global debug_app ${PKG}`); await start(); await wait(3000); await go('whole'); });
log(sh('dumpsys SurfaceFlinger | grep -m2 GLES')); process.exit(0);
