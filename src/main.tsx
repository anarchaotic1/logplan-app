import { createRoot } from 'react-dom/client';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/space-grotesk/latin-500.css';
import '@fontsource/space-grotesk/latin-600.css';
import './styles.css';
import { App } from './App';
import { useApp } from './store';
import { runMigration } from './lib/migrate';
import { setNode } from './lib/hlc';
import { kvGet, kvSet } from './lib/db';
import { uid } from './lib/model';
import { initSync } from './syncctl';
import { initBackup } from './backupctl';
import { checkUpdate } from './update';
import { isNative } from './lib/native';
import { initCalendar, loadCalendar } from './calctl';
import { dayDrawn } from './drawn';
import { loadWelcome } from './ui/Welcome';
import { initWidgets, takeWidgetTicks } from './widgetctl';

/** A browser looks for a new version only when a page is opened, so a tab or an installed window that stays open would keep the old one for days.
 *  This looks whenever the window comes back into view, and every 15 minutes while it is on screen. */
function lookForUpdates(reg: ServiceWorkerRegistration) {
  let last = Date.now();
  const look = () => { if (document.hidden || !navigator.onLine || Date.now() - last < 60000) return; last = Date.now(); void reg.update().catch(() => {}); };
  document.addEventListener('visibilitychange', look); window.addEventListener('focus', look); window.addEventListener('online', look);
  setInterval(look, 15 * 60000);
}
/** The new version is in place; the page still runs the old one. Reload, but never while something is being typed or a sheet is open. */
function reloadWhenFree() {
  const free = () => !document.querySelector('[role=dialog]') && !document.activeElement?.matches('input:not([type=checkbox]),textarea,select,[contenteditable]');
  let calm = 0; // two looks in a row, so what was just typed has been saved
  const t = setInterval(() => { calm = free() ? calm + 1 : 0; if (calm > 1) { clearInterval(t); location.reload(); } }, 1000);
}
/** Browser: keep the installable, offline copy up to date and reload when a new version is ready.
 *  Android app: the files are inside the APK, so a service worker only risks serving an old copy.
 *  Remove any left over from an earlier version and reload once so the new files show at once. */
async function offline() {
  if (!('serviceWorker' in navigator)) return;
  if (!isNative) { const { registerSW } = await import('virtual:pwa-register'); registerSW({ immediate: true, onNeedReload: reloadWhenFree, onRegisteredSW: (_url, reg) => { if (reg) lookForUpdates(reg); } }); return; }
  const regs = await navigator.serviceWorker.getRegistrations();
  if (!regs.length) return;
  await Promise.all(regs.map((r) => r.unregister()));
  if (self.caches) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  location.reload();
}
void offline();

async function boot() {
  let node = await kvGet<string>('node', '');
  if (!node) { node = uid('d').slice(0, 8); await kvSet('node', node); }
  setNode(node);
  try {
    const r = await runMigration();
    if (r.status === 'done' && !(await kvGet('migrationSeen', false))) {
      await kvSet('migrationSeen', true);
      setTimeout(() => useApp.getState().say(`Welcome to Log/Plan 2. ${r.inserted} items moved from v1; your old data is untouched.`, { label: 'Details', run: () => useApp.getState().open('settings') }), 1200);
    }
  } catch (e) { console.error('migration', e); setTimeout(() => useApp.getState().say('Could not read your v1 data. It is untouched; see Settings.'), 1200); }
  const calendar = loadCalendar();
  await useApp.getState().load();
  // What was ticked on the home screen is in the day before it is first drawn. Should Android not answer, the app starts without it and takes it in later.
  await Promise.all([calendar, loadWelcome(), Promise.race([takeWidgetTicks(), new Promise((r) => setTimeout(r, 1500))])]);
  useApp.setState({ ready: true });
  void initSync();
  void initBackup();
  void initWidgets();
  void dayDrawn().then(initCalendar);
  void checkUpdate();
  // Ask the browser not to evict our storage under pressure.
  void navigator.storage?.persist?.();
}
createRoot(document.getElementById('root')!).render(<App />);
boot().catch((e) => {
  // The phone's storage could not be opened (full, or busy after an update). Nothing is lost; say so instead of showing an empty sky.
  console.error('start', e);
  const box = document.createElement('div'); box.className = 'lock'; box.setAttribute('role', 'alert');
  const h = document.createElement('h1'); h.textContent = 'Log/Plan could not open its data';
  const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Your data has not been changed. Free some space on the phone if it is full, then try again.';
  const b = document.createElement('button'); b.className = 'btn primary'; b.textContent = 'Try again'; b.onclick = () => location.reload();
  box.append(h, p, b); document.body.append(box);
});
