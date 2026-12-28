import { useEffect, useState, type ReactNode } from 'react';
import { db, kvGet } from '../lib/db';
import { getMigrationReport, importV1Backup, type MigrationReport } from '../lib/migrate';
import { decryptJSON, deriveKey, encryptJSON, randomBytes, b64, unb64, type Envelope } from '../lib/crypto';
import { applyImport, asSource, BACKUP_VERSION, buildBackup, planImport, type Source } from '../lib/backup';
import { backupNow, PHONE_FOLDER, restoreReturned, settleOffer, useBackup } from '../backupctl';
import { checkUpdate, DOWNLOAD_URL, useUpdate } from '../update';
import { biometricAvailable, exactAlarms, isNative, notifPermission, pendingCount, unlock } from '../lib/native';
import { useLive } from '../hooks';
import { useApp } from '../store';
import { connectGoogle, disconnectSync, signInAndSync, syncConfigured, unlockSync, useSync } from '../syncctl';
import { Confirm, Icon, PolicyLinks, Seg, Switch } from './common';
import { PlanningList } from './Planning';
import { useCalNote } from './Events';
import { useWidgets } from '../widgetctl';
import { useSoundNote } from './Sounds';
import { fmtBytes, photoStats } from '../lib/photos';
import { fmtMin, isoDate, MONTHS, nowMin } from '../lib/dates';

const TYPE_LABEL: Record<string, string> = { block: 'blocks', todo: 'to-dos', meal: 'meals', habit: 'habits', habitLog: 'habit ticks', countdown: 'countdowns', mealCat: 'saved meals', weekReview: 'weekly reviews' };
function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function saveFile(name: string, text: string) {
  if (isNative) {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const res = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Share.share({ title: name, url: res.uri }).catch(() => {});
  } else download(name, text);
}

function SyncSection() {
  const sync = useSync();
  const say = useApp((s) => s.say);
  const [step, setStep] = useState<'idle' | 'new' | 'existing' | 'recovery'>('idle');
  const [pass, setPass] = useState(''), [pass2, setPass2] = useState(''), [useRec, setUseRec] = useState(false);
  const [recovery, setRecovery] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [askOff, setAskOff] = useState(false);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(false); } };
  if (!syncConfigured) return <p className="small muted">Off in this version of the app. It needs a one-time setup in Google Cloud (README, "Google Drive sync"). {isNative ? 'Automatic backup above works without it.' : 'Until then, export a backup now and then.'}</p>;
  if (step === 'recovery') return <>
    <p><b>Save your recovery key now.</b> It is shown only once.</p>
    <p className="mono" style={{ wordBreak: 'break-all', fontSize: '.875rem', background: 'var(--surface-2)', padding: 12, borderRadius: 12 }} data-testid="recovery">{recovery}</p>
    <p className="small muted">If you forget your passphrase, this key is the only other way to open your synced data. Without either, the data in your Drive cannot be recovered by anyone. Data on this device is not affected.</p>
    <div className="row"><button type="button" className="btn grow" onClick={() => { void navigator.clipboard?.writeText(recovery); say('Recovery key copied.'); }}>Copy</button>
      <button type="button" className="btn primary grow" onClick={() => { setRecovery(''); setStep('idle'); }}>I saved it</button></div>
  </>;
  if (sync.connected) return <>
    <div className="row between"><span className="row"><span className="accent"><Icon name="cloud" /></span><span>Google Drive · encrypted</span></span><span className="small muted" role="status">{sync.busy ? 'Syncing…' : sync.needSignIn ? 'Waiting for Google' : sync.lastResult || 'Connected'}</span></div>
    {sync.account && <p className="small muted">Account: {sync.account}. Use the same one on your other device.</p>}
    {sync.needSignIn && <p className="small muted">Google asks for a tap about once an hour in a browser. Nothing is lost meanwhile: changes wait here.</p>}
    {sync.lastSync && <p className="small muted">Last sync {new Date(sync.lastSync).toLocaleString()}</p>}
    {sync.error && <p className="small" style={{ color: 'var(--danger)' }} role="alert">{sync.error}</p>}
    <div className="row"><button type="button" className="btn primary grow" disabled={sync.busy} onClick={() => void signInAndSync()}>{sync.needSignIn ? 'Sign in and sync' : 'Sync now'}</button>
      <button type="button" className="btn grow" onClick={() => setAskOff(true)}>Disconnect</button></div>
    {sync.photoNote && <p className="small muted" role="status">{sync.photoNote}</p>}
    <p className="small muted">Meal photos sync too, as separate encrypted files, a few at a time.</p>
    {askOff && <Confirm text="Disconnect sync on this device? Your data stays here and in your Drive." yes="Disconnect" onYes={() => { setAskOff(false); void disconnectSync(); }} onNo={() => setAskOff(false)} />}
  </>;
  if (step === 'idle') return <>
    <p className="small muted">Sync between your phone and laptop through a hidden app folder in your own Google Drive. Everything is encrypted on this device before upload; Google cannot read it.</p>
    <button type="button" className="btn primary block" disabled={busy} onClick={() => run(async () => setStep(await connectGoogle()))}><Icon name="cloud" size={18} />{busy ? 'Connecting…' : 'Connect Google Drive'}</button>
    {err && <p className="small" style={{ color: 'var(--danger)' }} role="alert">{err}</p>}
  </>;
  const isNew = step === 'new';
  const ok = useRec ? pass.replace(/[^0-9a-f]/gi, '').length === 64 : isNew ? pass.length >= 10 && pass === pass2 : pass.length > 0;
  return <>
    <p className="small muted">{isNew ? 'Choose a passphrase of at least 10 characters. It encrypts your data and is never sent anywhere. If you forget it and lose the recovery key, the synced copy cannot be recovered.' : 'This Drive already has Log/Plan data. Enter the passphrase you chose on your other device.'}</p>
    {sync.account && <p className="small">{isNew ? `The Drive of ${sync.account} has no Log/Plan data yet. If you already set up sync on another device, go back and choose the account you used there.` : `Account: ${sync.account}`}</p>}
    <label className="field"><span>{useRec ? 'Recovery key' : 'Passphrase'}</span><input className="input" type={useRec ? 'text' : 'password'} autoComplete={isNew ? 'new-password' : 'current-password'} value={pass} onChange={(e) => setPass(e.target.value)} /></label>
    {isNew && <label className="field"><span>Repeat passphrase</span><input className="input" type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} /></label>}
    {!isNew && <button type="button" className="chip plain" onClick={() => { setUseRec(!useRec); setPass(''); }}>{useRec ? 'Use passphrase instead' : 'Use recovery key instead'}</button>}
    {err && <p className="small" style={{ color: 'var(--danger)' }} role="alert">{err}</p>}
    <button type="button" className="btn primary block" disabled={!ok || busy} onClick={() => run(async () => { const r = await unlockSync(pass, useRec); setPass(''); setPass2(''); if (isNew) { setRecovery(r); setStep('recovery'); } else setStep('idle'); })}>{busy ? 'Working…' : isNew ? 'Turn on encrypted sync' : 'Unlock and sync'}</button>
    <button type="button" className="btn quiet block" disabled={busy} onClick={() => { setPass(''); setPass2(''); setUseRec(false); setErr(''); setStep('idle'); void disconnectSync(); }}>Back</button>
  </>;
}

const when = (iso: string) => { const d = new Date(iso), day = isoDate(d), t = fmtMin(nowMin(d)); return day === isoDate(new Date()) ? `today ${t}` : `${d.getDate()} ${MONTHS[d.getMonth()]} ${t}`; };
/** What is backed up, when it last worked, and what each copy is good for. The restore button is in the same place. */
function BackupSection({ picker }: { picker: ReactNode }) {
  const { state: st, busy, android, offer } = useBackup();
  if (!isNative) return <><p className="small muted">Backups run by themselves in the Android app. A browser cannot do that, so export a copy now and then.</p>{picker}</>;
  return <>
    <div className="row" style={{ alignItems: 'flex-start' }} role="status" data-testid="backup">
      <span className="accent" style={{ paddingTop: 2 }}><Icon name={st.lastOk ? 'check' : 'cloud'} /></span>
      <span className="col grow" style={{ gap: 2 }}>
        <span>{busy ? 'Backing up…' : st.lastOk ? `Last backup ${when(st.lastOk)}` : 'No backup yet'}</span>
        {st.lastOk && <span className="small muted">{st.records} records{st.photos ? ` and ${st.photos} photo${st.photos === 1 ? '' : 's'}` : ''} in {PHONE_FOLDER}</span>}
      </span>
    </div>
    {st.error && !busy && <p className="small" style={{ color: 'var(--danger)' }} role="alert">The last try{st.errorAt ? `, ${when(st.errorAt)},` : ''} did not finish. {st.error}</p>}
    <button type="button" className="btn primary block" disabled={busy} onClick={() => void backupNow(true)}>Back up now</button>
    {offer && <button type="button" className="btn block" onClick={() => void restoreReturned()}>Restore {offer.records} records from {when(offer.exportedAt)}</button>}
    {picker}
    <p className="small muted">Runs after you change something and when you leave the app. The last 14 days are kept, and the files stay on the phone if you uninstall. To restore, choose the newest dated file together with the photo files.</p>
    <p className="small muted">For a lost phone, Android's own backup also takes the records, without photos, if the phone has backup and a screen lock turned on. {android ? `It last asked for them ${when(android)}.` : 'It has not asked for them yet.'}</p>
  </>;
}
function VersionRow() {
  const { build, newer, status } = useUpdate();
  if (!isNative) return <p className="mono muted tiny" style={{ textAlign: 'center' }}>Log/Plan {__APP_VERSION__}</p>;
  return <section className="col" aria-label="App version" style={{ gap: 8 }}><h3 className="label">App version</h3>
    <div className="row between"><span className="col" style={{ gap: 0 }}><span>Log/Plan {__APP_VERSION__}</span><span className="small muted" role="status">{newer ? `Version ${newer.version} is ready` : status === 'checking' ? 'Checking…' : status === 'failed' ? 'Could not check for updates' : status === 'current' ? 'Up to date' : `Build ${build}`}</span></span>
      {newer ? <a className="btn primary" href={DOWNLOAD_URL} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>Download</a> : <button type="button" className="btn" disabled={status === 'checking'} onClick={() => void checkUpdate(true)}>Check</button>}</div>
    {newer && <p className="small muted">It downloads in your browser. Open the file and tap Update. Your data stays.</p>}
  </section>;
}

/** The way to the phone's calendars and, in the Android app, to the widgets. */
function Outside() {
  const note = useCalNote(), can = useWidgets((x) => x.ready), rows: [string, string, string][] = [['calendars', 'Calendars', note], ...(can ? [['widgets', 'Home screen widgets', 'Horizon, Day dial, Habits and Quick add'] as [string, string, string]] : [])];
  return <section className="col" aria-label="Calendars and home screen" style={{ gap: 8 }}><h3 className="label">{can ? 'Calendars and home screen' : 'Calendars'}</h3>
    <div className="card tight sep" style={{ paddingLeft: 12 }}>{rows.map(([kind, title, text]) => (
      <button type="button" key={kind} className="row between" style={{ width: '100%', minHeight: 60, padding: '6px 0' }} onClick={() => useApp.getState().go(kind)}>
        <span className="col grow" style={{ gap: 0 }}><span>{title}</span><span className="small muted">{text}</span></span><Icon name="right" size={18} />
      </button>))}</div>
  </section>;
}

function SoundRow() {
  const note = useSoundNote();
  return <div className="card tight" style={{ paddingLeft: 12 }}><button type="button" className="row between" style={{ width: '100%', minHeight: 60, padding: '6px 0' }} onClick={() => useApp.getState().go('sounds')}>
    <span className="col grow" style={{ gap: 0 }}><span>Reminder sound</span><span className="small muted">{note}</span></span><Icon name="right" size={18} />
  </button></div>;
}

export function SettingsSheet() {
  const s = useApp((x) => x.settings), set = useApp((x) => x.setSetting), say = useApp((x) => x.say);
  const [mig, setMig] = useState<MigrationReport | null>(null);
  const [bio, setBio] = useState(false), [perm, setPerm] = useState(''), [pend, setPend] = useState(0), [exact, setExact] = useState('unsupported');
  const [photos, setPhotos] = useState({ count: 0, bytes: 0 });
  const [encPass, setEncPass] = useState<string | null>(null);
  const [pending, setPending] = useState<{ text: string; yes: string; run: () => Promise<void> } | null>(null);
  const [locked, setLocked] = useState<{ obj: any; pass: string } | null>(null);
  const count = useLive(() => db.rec.count(), [], 0);
  useEffect(() => { void getMigrationReport().then(setMig); void biometricAvailable().then(setBio); void notifPermission(false).then(setPerm); void pendingCount().then(setPend); void exactAlarms().then(setExact); void photoStats().then(setPhotos); }, []);

  const exportAll = async (pass?: string) => { try {
    const payload = await buildBackup(db);
    const name = `logplan-backup-${isoDate(new Date())}${pass ? '.encrypted' : ''}.json`;
    if (!pass) return saveFile(name, JSON.stringify(payload));
    const salt = randomBytes(16);
    const { key } = await deriveKey(pass, salt);
    await saveFile(name, JSON.stringify({ app: 'logplan', version: BACKUP_VERSION, encrypted: true, salt: b64(salt), body: await encryptJSON(key, payload, 'backup') }));
  } catch (e) { say(`The export did not work: ${e instanceof Error ? e.message : 'unknown error'}`); } };
  const importFrom = async (sources: Source[], v1?: any) => {
    if (v1) { // a backup file made by v1
      if (sources.length > 1) throw new Error('Open the v1 backup by itself, then the newer files.');
      setPending({ text: `This is a v1 backup from ${String(v1.exportedAt).slice(0, 10)}. Import it? Nothing already here is overwritten.`, yes: 'Import', run: async () => { const r = await importV1Backup(v1); setMig(r); say(`Imported ${r.inserted} items from v1.`); } });
      return;
    }
    const plan = await planImport(db, sources);
    const pics = (n: number) => `${n} photo${n === 1 ? '' : 's'}`;
    setPending({ text: `Import ${plan.records} records${plan.photos ? ` and ${pics(plan.photos)}` : ''} from ${plan.exportedAt.slice(0, 10)}? ${plan.fresh} records are new or newer than what is on this device. Nothing newer here is overwritten.`, yes: 'Import', run: async () => {
      const done = await applyImport(db, plan);
      if (done.settings) await useApp.getState().load();
      void photoStats().then(setPhotos); void settleOffer();
      say(`Imported ${done.records} records${done.photos ? ` and ${pics(done.photos)}` : ''}.`);
    } });
  };
  const importFiles = async (list: File[]) => {
    const parse = async (f: File) => { try { return JSON.parse(await f.text()); } catch { throw new Error(`${f.name} is not a complete backup file. Nothing was changed.`); } };
    try {
      if (list.length === 1) {
        const obj = await parse(list[0]);
        if (obj?.app === 'logplan' && obj.encrypted) { setLocked({ obj, pass: '' }); return; }
        if (obj?.app === 'logplan' && !Array.isArray(obj.recs) && obj.data) { await importFrom([asSource(obj)], obj); return; }
      }
      await importFrom(list.map((f) => ({ name: f.name, load: () => parse(f) })));
    } catch (e) { say(e instanceof Error ? e.message : 'Import failed.'); }
  };
  const unlockFile = async () => {
    if (!locked) return;
    try {
      const { key } = await deriveKey(locked.pass, unb64(locked.obj.salt));
      let obj; try { obj = await decryptJSON(key, locked.obj.body as Envelope, 'backup'); } catch { throw new Error('Wrong passphrase, or the file is damaged.'); }
      setLocked(null); await importFrom([asSource(obj, 'This file')], !Array.isArray((obj as any).recs) && (obj as any).data ? obj : undefined);
    } catch (e) { say(e instanceof Error ? e.message : 'Import failed.'); }
  };
  const picker = <>
    <label className="btn block" style={{ cursor: 'pointer', position: 'relative' }}>{isNative ? 'Restore from backup files' : 'Import backup'}<input type="file" multiple accept=".json,application/json" style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', cursor: 'pointer' }} onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; if (f.length) void importFiles(f); }} /></label>
    {locked && <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); void unlockFile(); }}>
      <label className="field grow"><span>Passphrase for this backup</span><input className="input" type="password" autoComplete="current-password" value={locked.pass} onChange={(e) => setLocked({ ...locked, pass: e.target.value })} /></label>
      <button type="submit" className="btn primary" disabled={!locked.pass}>Open</button>
    </form>}
    {pending && <Confirm text={pending.text} yes={pending.yes} onYes={() => { const p = pending; setPending(null); void p.run().catch((e) => say(e instanceof Error ? e.message : 'Import failed.')); }} onNo={() => setPending(null)} />}
  </>;
  return <>
    <PlanningList />
    <Outside />
    <section className="col" aria-label="Backup" style={{ gap: 10 }}><h3 className="label">Backup</h3><BackupSection picker={picker} /></section>
    <section className="col" aria-label="You"><h3 className="label">You</h3>
      <label className="field"><span>Name (for a perfect day)</span><input className="input" autoComplete="given-name" value={s.name} onChange={(e) => set('name', e.target.value)} /></label>
    </section>
    <section className="col" aria-label="Display and touch" style={{ gap: 8 }}><h3 className="label">Display and touch</h3>
      <div className="field" data-looks=""><span>Look</span><Seg label="Look" value={s.look} onChange={(v) => set('look', v)} options={[{ v: 'dark', l: 'Dark' }, { v: 'light', l: 'Light' }, { v: 'phone', l: 'Phone' }, { v: 'sunset', l: 'Sunset' }]} /></div>
      <p className="small muted">{{ dark: 'Always dark.', light: 'Always light.', phone: `Follows the light or dark setting of your ${isNative ? 'phone' : 'device'}.`, sunset: 'Light from sunrise to sunset, dark at night.' }[s.look]}{s.space ? ' Shows once you are back from space.' : ''}</p>
      {s.spaceFound && <Switch label={<span className="col" style={{ gap: 0 }}><span>Space</span><span className="small muted">You found it. Holding the sun or the moon works too.</span></span>} checked={s.space} onChange={(v) => set('space', v)} />}
      <div className="field"><span id="rm-l">Motion</span><Seg label="Motion" value={s.motion} onChange={(v) => set('motion', v)} options={[{ v: 'system', l: 'Follow phone' }, { v: 'reduce', l: 'Reduced' }, { v: 'full', l: 'Full' }]} /></div>
      <p className="small muted">Reduced replaces movement with short fades and keeps the background still.</p>
      <Switch label="Haptics (vibration on taps)" checked={s.haptics} onChange={(v) => set('haptics', v)} />
      <Switch label="Large text" checked={s.largeText} onChange={(v) => set('largeText', v)} />
      <button type="button" className="btn block" onClick={() => useApp.getState().go('arrange')}><Icon name="arrange" size={18} />Arrange sections of the day</button>
    </section>
    <section className="col" aria-label="Sunset and focus" style={{ gap: 8 }}><h3 className="label">Sunset and focus</h3>
      <div className="field"><span>Sunset is worked out for</span><Seg label="Place for the sunset" value={s.place.mode} onChange={(v) => {
        if (v === 'default') set('place', { ...s.place, mode: 'default' });
        else if (v === 'manual') set('place', { ...s.place, mode: 'manual' });
        else if (!navigator.geolocation) say('This device does not share its location. Still using Bengaluru.');
        else navigator.geolocation.getCurrentPosition((p) => { set('place', { mode: 'device', lat: Math.round(p.coords.latitude * 100) / 100, lon: Math.round(p.coords.longitude * 100) / 100 }); say('Location saved on this device.'); },
          () => say('Location was not shared. Nothing changed.'), { maximumAge: 3600000, timeout: 15000 });
      }} options={[{ v: 'default', l: 'Bengaluru' }, { v: 'device', l: 'Device' }, { v: 'manual', l: 'Manual' }]} /></div>
      {s.place.mode !== 'default' && <div className="row">
        <label className="field grow"><span>Latitude</span><input className="input" type="number" inputMode="decimal" step="0.01" min={-90} max={90} readOnly={s.place.mode === 'device'} value={Number.isFinite(s.place.lat) ? s.place.lat : ''} onChange={(e) => set('place', { ...s.place, lat: Math.max(-90, Math.min(90, parseFloat(e.target.value))) })} /></label>
        <label className="field grow"><span>Longitude</span><input className="input" type="number" inputMode="decimal" step="0.01" min={-180} max={180} readOnly={s.place.mode === 'device'} value={Number.isFinite(s.place.lon) ? s.place.lon : ''} onChange={(e) => set('place', { ...s.place, lon: Math.max(-180, Math.min(180, parseFloat(e.target.value))) })} /></label>
      </div>}
      <p className="small muted">Sunset is computed on this device, without the network, and is approximate. The place is rounded to about a kilometre and stays in this device's settings.</p>
      <div className="field"><span>Focus length, minutes</span><Seg label="Focus length in minutes" value={String(s.focusLen)} onChange={(v) => set('focusLen', +v)} options={[15, 25, 45, 60].map((n) => ({ v: String(n), l: String(n) }))} /></div>
    </section>
    <section className="col" aria-label="Sync"><h3 className="label">Google Drive sync</h3><SyncSection /></section>
    <section className="col" aria-label="Privacy" style={{ gap: 8 }}><h3 className="label">Privacy</h3>
      <Switch label={<span className="row" style={{ gap: 8 }}><Icon name="lock" size={18} />Lock the app with fingerprint or screen lock</span>} checked={s.lock} disabled={!bio} onChange={async (on) => { if (await unlock(on ? 'Turn on app lock' : 'Turn off app lock')) set('lock', on); }} />
      {s.lock && <Switch label={<span className="col" style={{ gap: 0 }}><span>Show my day on widgets</span><span className="small muted">Off: while the lock is on, widgets show no entries and nothing can be ticked from them.</span></span>} checked={s.lockWidgets} onChange={(v) => set('lockWidgets', v)} />}
      {!bio && <p className="small muted">Available in the installed Android app on a device with a screen lock.</p>}
      <PolicyLinks />
    </section>
    <section className="col" aria-label="Notifications"><h3 className="label">Notifications</h3>
      <label className="field"><span>Remind this many minutes before a block</span><select className="input" value={s.remindLead} onChange={(e) => set('remindLead', +e.target.value)}>{[0, 5, 10, 15, 30].map((h) => <option key={h} value={h}>{h}</option>)}</select></label>
      <p className="small muted" role="status">{isNative ? `Permission: ${perm} · ${pend} scheduled` : 'Reminders ring in the installed Android app. This browser version stores them but does not ring.'}</p>
      {isNative && <SoundRow />}
      {isNative && perm !== 'granted' && <button type="button" className="btn" onClick={async () => setPerm(await notifPermission(true))}>Allow notifications</button>}
      {isNative && exact === 'denied' && <><p className="small muted">Reminders may arrive a few minutes late because Android's "Alarms & reminders" setting is off for Log/Plan.</p>
        <button type="button" className="btn" onClick={async () => setExact(await exactAlarms(true))}>Allow on-time reminders</button></>}
    </section>
    <section className="col" aria-label="Data"><h3 className="label">Data on this device</h3>
      <p className="small muted" data-testid="storage">{count} records · {photos.count} photo{photos.count === 1 ? '' : 's'}{photos.count ? `, ${fmtBytes(photos.bytes)}` : ''}. Exports include the photos.</p>
      <div className="row wrap"><button type="button" className="btn grow" onClick={() => void exportAll()}>Export backup</button><button type="button" className="btn grow" aria-expanded={encPass != null} onClick={() => setEncPass(encPass == null ? '' : null)}>Export encrypted</button></div>
      {encPass != null && <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); if (encPass) { void exportAll(encPass); setEncPass(null); } }}>
        <label className="field grow"><span>Passphrase for this file</span><input className="input" type="password" autoComplete="new-password" value={encPass} onChange={(e) => setEncPass(e.target.value)} /></label>
        <button type="submit" className="btn primary" disabled={encPass.length < 4}>Export</button>
      </form>}
      <p className="small muted">Records from earlier versions that no longer have a screen (older free-text journal pages, weekly reviews, study topics) are still stored, exported and synced.</p>
      {mig?.status === 'done' && <div className="note" data-testid="migration">
        <p><b style={{ color: 'var(--text)', fontWeight: 500 }}>Moved from v1</b> on {mig.at?.slice(0, 10)}: {Object.entries(mig.byType).map(([k, v]) => `${v} ${TYPE_LABEL[k] || k}`).join(', ')}.{mig.orphanHabitLogs ? ` ${mig.orphanHabitLogs} ticks of deleted habits were left in the backup only.` : ''}{mig.warnings.length ? ` ${mig.warnings.length} unreadable item(s) skipped.` : ''}</p>
        <p style={{ marginTop: 6 }}>Your v1 data is untouched on this device, and a copy is kept here.</p>
        <button type="button" className="chip plain" style={{ marginTop: 8 }} onClick={async () => { const b = await kvGet<object | null>('v1-backup', null); if (b) await saveFile('logplan-v1-backup.json', JSON.stringify(b)); }}>Save the v1 backup file</button>
      </div>}
    </section>
    <VersionRow />
  </>;
}
