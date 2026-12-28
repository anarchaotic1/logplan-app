/** Settings, Reminder sound: choose and hear the sounds of reminders, one for all or one for each kind, and cut one out of a song. */
import { useEffect, useRef, useState } from 'react';
import { CUT_LENGTHS, cutPart, levelsOf, LONGEST_MIN, peaksOf, PER_SECOND, wavOf } from '../lib/cut';
import { haptic, onResume } from '../lib/native';
import { KINDS, levels, soundFor, toneOf, TONES, type SoundId, type SoundKind } from '../lib/sounds';
import { useReduce } from '../hooks';
import { useLook } from '../look';
import { chooseSound, hush, keepOwn, lookAt, openPhoneSettings, ownSound, playSound, showPlaying, soundForEach, tryReminder, useSounds, type Changed, type Quiet } from '../soundctl';
import { useApp } from '../store';
import { Icon, Seg, Switch } from './common';

const PHONE = "Your phone's own sound";
const useNames = () => { const own = useSounds((s) => s.own); return (id: SoundId) => (id === 'none' ? 'No sound' : id === 'own' ? own?.name ?? PHONE : toneOf(id)?.name ?? PHONE); };
export function useSoundNote() {
  const s = useApp((x) => x.settings.sound), name = useNames();
  useEffect(() => { void ownSound(); }, []);
  return s.each ? 'A sound for each kind' : name(soundFor(s));
}

/* ---------- drawings ---------- */
const BARS = 13;
/** The sound as thirteen strokes, filled from left to right while it plays. */
function Wave({ id, peaks }: { id: string; peaks: string }) {
  const p = useSounds((s) => (s.playing?.id === id ? s.playing : null)), v = levels(peaks), end = Math.max(BARS, v.reduce((a, x, i) => (x > 0.1 ? i + 1 : a), 0));
  let d = '';
  for (let i = 0; i < BARS; i++) { const h = 1.5 + 11 * Math.max(...v.slice(Math.floor((i * end) / BARS), Math.floor(((i + 1) * end) / BARS) + 1)); d += `M${2 + i * 4} ${(15 - h).toFixed(1)}V${(15 + h).toFixed(1)}`; }
  return <svg className="snd-w" viewBox="0 0 52 30" aria-hidden="true"><path className="dim" d={d} />{p && <svg key={p.at} className="run" width="52" height="30" style={{ animationDuration: `${p.ms}ms` }}><path d={d} /></svg>}</svg>;
}
const pictureOf = (id: SoundId, own: string | undefined) => { const peaks = id === 'own' ? own : toneOf(id)?.peaks; return peaks ? <Wave id={id} peaks={peaks} /> : id === 'none' ? <svg className="snd-w" viewBox="0 0 52 30" aria-hidden="true"><path className="dim" d="M4 15H48" /></svg> : <span className="snd-w phone"><Icon name="phone" size={26} /></span>; };

const SHIP: [string, string][] = [['M0 -34L-18.2 18.2L0 12.1Z', '#E6EDFF'], ['M0 -34L18.2 18.2L0 12.1Z', '#5CD3E4'], ['M0 -34L0 12.1L4.9 21.9L8.5 12.1Z', '#7E5EF5'], ['M0 -34L0 12.1L8.5 12.1Z', '#A9BAE4']];
const part = (n: number) => { const x = Math.sin(n) * 43758.5; return x - Math.floor(x); };
/** The horizon takes the shape of the sound while it plays, and the sun, the moon or the ship lifts a little. It is drawn only while something plays. */
function Stage() {
  const ref = useRef<HTMLCanvasElement>(null), playing = useSounds((s) => s.playing), look = useLook((s) => s.look), still = useReduce();
  useEffect(() => {
    const cv = ref.current!, c = cv.getContext('2d'), dpr = Math.min(3, window.devicePixelRatio || 1);
    if (!c) return;
    const css = getComputedStyle(document.documentElement), col = (n: string) => css.getPropertyValue(n).trim(), sun = col('--sun'), sunText = sun.startsWith('var') || !sun ? col('--text') : sun, land = col('--glow'), accent = col('--accent');
    const v = playing && !still ? levels(playing.peaks) : null;
    let raf = 0;
    const draw = () => {
      const w = cv.clientWidth, h = cv.clientHeight;
      if (!w) return;
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
      const T = v ? (performance.now() - playing!.at) / 1000 : 0, u = v ? Math.min(1, (T * 1000) / playing!.ms) : 0, i = u * ((v?.length ?? 1) - 1), k = Math.floor(i), a = v ? (v[k] || 0) * (1 - i + k) + (v[k + 1] || 0) * (i - k) : 0;
      const lift = Math.sin(Math.PI * u) * 20, x0 = w * 0.72, y0 = h * 0.7;
      const Y = (x: number) => { const e = Math.sin((Math.PI * x) / w); return y0 + (look === 'space' ? 4 - 10 * e : -7 * Math.sin((Math.PI * x * 1.3) / w + 0.2)) + a * 17 * e * Math.sin(x * 0.085 - T * 13) * (0.6 + 0.4 * Math.sin(x * 0.031 + T * 5)); };
      if (look === 'space') {
        c.fillStyle = '#fff'; for (let n = 1; n < 35; n++) { c.globalAlpha = 0.3 + 0.6 * part(n * 311.7); c.fillRect(part(n * 127.1) * w, part(n * 311.7) * h * 0.66, 1.4, 1.4); } c.globalAlpha = 1;
        c.save(); c.translate(x0, y0 - 34 - lift * 1.2); c.rotate(0.5); c.scale(0.56, 0.56);
        if (a > 0.02) { const g = c.createLinearGradient(0, 14, 0, 26 + 90 * a); g.addColorStop(0, '#fff'); g.addColorStop(0.3, '#96F0FF'); g.addColorStop(0.7, 'rgba(123,92,255,.6)'); g.addColorStop(1, 'rgba(255,95,196,0)'); c.fillStyle = g; c.beginPath(); c.moveTo(-5, 13); c.quadraticCurveTo(0, 30 + 110 * a, 5, 13); c.fill(); }
        for (const [d, f] of SHIP) { c.fillStyle = f; c.fill(new Path2D(d)); } c.restore();
      } else {
        const y = y0 - 4 - lift * 1.5, R = 21, far = R * (2.3 + a);
        c.fillStyle = sunText; for (let q = 1; q < 9; q++) { c.globalAlpha = 0.045; c.beginPath(); c.arc(x0, y, R + ((far - R) * q) / 8, 0, 7); c.fill(); } c.globalAlpha = 1; c.beginPath(); c.arc(x0, y, R, 0, 7); c.fill();
      }
      const line = new Path2D(); for (let x = 0; x <= w + 1; x += 2) x ? line.lineTo(x, Y(x)) : line.moveTo(x, Y(x));
      const ground = new Path2D(line); ground.lineTo(w + 2, h); ground.lineTo(0, h); c.fillStyle = land; c.fill(ground);
      if (look === 'space') { const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#8F6BFF'); g.addColorStop(0.4, '#6FEFFF'); g.addColorStop(0.75, '#fff'); g.addColorStop(1, '#FF9BD8'); c.strokeStyle = g; } else c.strokeStyle = accent;
      c.lineWidth = 2.5; c.lineJoin = 'round'; c.stroke(line);
      if (v) raf = requestAnimationFrame(draw);
    };
    draw();
    const seen = new ResizeObserver(() => { if (!v) draw(); }); seen.observe(cv);
    return () => { cancelAnimationFrame(raf); seen.disconnect(); };
  }, [playing, look, still]);
  return <canvas ref={ref} className="snd-stage" aria-hidden="true" />;
}

/* ---------- the list ---------- */
const QUIET: Record<Exclude<Quiet, ''>, string> = { silent: 'Your phone is on silent, so you will not hear anything now.', vibrate: 'Your phone only vibrates now, so you will not hear anything.', dnd: 'Do Not Disturb is on, so your phone may keep reminders quiet.', volume: 'The volume for notifications is at zero.' };
const CHANGED: Record<Exclude<Changed, ''>, string> = { off: "These reminders are turned off in your phone's settings.", quiet: "Your phone's settings keep these reminders without a sound.", other: "Your phone's settings give these reminders another sound." };
export function SoundsSheet({ of }: { of?: SoundKind }) {
  const s = useApp((x) => x.settings.sound), found = useApp((x) => x.settings.spaceFound), say = useApp((x) => x.say), go = useApp((x) => x.go);
  const { own, channels, canOwn, quiet, changed, playing } = useSounds(), name = useNames(), cur = soundFor(s, of), lost = cur === 'own' && !own, sel: SoundId = lost ? 'phone' : cur;
  const each = s.each && !of;
  useEffect(() => { const look = () => void lookAt(cur); look(); return onResume(look); }, [cur, own]);
  useEffect(() => hush, []);
  const pick = async (id: SoundId) => {
    haptic();
    if (id === sel && playing?.id === id) { hush(); return; }
    if (id !== cur) chooseSound(id, of);
    if (!(await playSound(id))) say('This sound could not be played.');
  };
  const row = (id: SoundId, text: string) => (
    <button type="button" key={id} className="snd-row" aria-pressed={sel === id} onClick={() => void pick(id)}>
      {pictureOf(id, own?.peaks)}<span className="grow"><span style={{ display: 'block', overflowWrap: 'anywhere' }}>{name(id)}</span><span className="small muted">{text}</span></span><i aria-hidden="true"><Icon name="check" size={16} /></i>
    </button>);
  const group = (title: string, rows: ReturnType<typeof row>[]) => <section className="col" style={{ gap: 6 }} aria-label={title}><h3 className="label">{title}</h3><div className="card snd-card">{rows}</div></section>;
  return <>
    <Stage />
    <div className="snd-list">
      {!of && <Switch label="A sound for each kind" checked={s.each} onChange={soundForEach} />}
      {each ? <div className="card snd-card">{KINDS.map((k) => { const id = soundFor(s, k.id); return (
        <button type="button" key={k.id} className="snd-row" onClick={() => go('sounds', { of: k.id })}>{pictureOf(id === 'own' && !own ? 'phone' : id, own?.peaks)}<span className="grow"><span style={{ display: 'block' }}>{k.name}</span><span className="small muted clip" style={{ display: 'block' }}>{name(id)}</span></span><Icon name="right" size={18} /></button>); })}</div> : <>
        {lost && <p className="small" role="status">Your own sound is not on this phone, so reminders use the phone's sound. You can cut it out again below.</p>}
        <div className="card snd-card">{row('phone', 'What reminders always had')}{channels && row('none', 'They show without a sound')}</div>
        {group('Day', TONES.filter((t) => t.part === 'day').map((t) => row(t.id, t.text)))}
        {found && group('Space', TONES.filter((t) => t.part === 'space').map((t) => row(t.id, t.text)))}
        <section className="col" style={{ gap: 6 }} aria-label="Yours"><h3 className="label">Yours</h3>
          {canOwn ? <div className="card snd-card">{own && row('own', `${own.len} seconds, on this phone only`)}
            <button type="button" className="snd-row" onClick={() => { hush(); go('cut', { of }); }}><span className="snd-w phone"><Icon name="plus" size={24} /></span><span className="grow"><span style={{ display: 'block' }}>Use a part of a song</span><span className="small muted">An MP3 or another audio file</span></span><Icon name="right" size={18} /></button></div>
            : <p className="small muted">A sound from your own files needs Android 10 or newer.</p>}
        </section>
        <button type="button" className="btn block" onClick={async () => { haptic(); try { say((await tryReminder(sel)) ? 'Sent. It is in your notifications.' : 'Notifications are off for Log/Plan in Android settings.'); } catch { say('Android did not send it.'); } }}><Icon name="bell" size={18} />Try it as a reminder</button>
        {changed && <div className="note"><p>{CHANGED[changed]}</p><button type="button" className="chip plain" style={{ marginTop: 8 }} onClick={() => void openPhoneSettings(sel)}>Open phone settings</button></div>}
      </>}
      <p className="small muted" role="status">{quiet ? QUIET[quiet] : "Rings at your phone's volume for notifications. Silent mode and Do Not Disturb keep it quiet."}</p>
    </div>
  </>;
}

/* ---------- a part of a song ---------- */
const PX = 24, STEP = PX / PER_SECOND, clock = (s: number) => `${Math.floor(s / 60)}:${(Math.floor(s * 10) / 10 % 60).toFixed(1).padStart(4, '0')}`;
interface Song { buf: AudioBuffer; name: string; levels: number[] }
/** How long a file is, before it is opened whole. */
const lengthOf = (f: File) => new Promise<number>((ok, no) => { const a = new Audio(), url = URL.createObjectURL(f), done = (fn: () => void) => { URL.revokeObjectURL(url); fn(); }; a.preload = 'metadata'; a.onloadedmetadata = () => done(() => ok(a.duration)); a.onerror = () => done(() => no(new Error('unreadable'))); a.src = url; });
export function CutSheet({ of }: { of?: SoundKind }) {
  const [song, setSong] = useState<Song | null>(null), [note, setNote] = useState('Choose an MP3, M4A, WAV or OGG file. Your file stays as it is.'), [len, setLen] = useState<(typeof CUT_LENGTHS)[number]>(6), [at, setAt] = useState(0), [busy, setBusy] = useState(false), [wide, setWide] = useState(0);
  const run = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), ctx = useRef<AudioContext | null>(null), src = useRef<AudioBufferSourceNode | null>(null), ours = useRef(false);
  const playing = useSounds((s) => s.playing?.id === 'cut' ? s.playing : null), back = useApp((x) => x.back), say = useApp((x) => x.say);
  const max = song ? Math.max(0, song.buf.duration - len) : 0, from = Math.min(at, max), frame = Math.min(len, song?.buf.duration ?? len) * PX, side = Math.max(0, (wide - frame) / 2);
  const stop = () => { try { src.current?.stop(); } catch { /* it had ended */ } src.current = null; hush(); };
  useEffect(() => () => { stop(); void ctx.current?.close(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const el = box.current; if (!el) return; const r = new ResizeObserver(() => setWide(el.clientWidth)); r.observe(el); return () => r.disconnect(); }, []);
  // The frame stands still and the song slides under it. `ours` tells a move made here from one made with the finger.
  const slide = (s: number) => { const el = run.current; if (!el) return; ours.current = true; el.scrollLeft = s * PX; requestAnimationFrame(() => requestAnimationFrame(() => { ours.current = false; })); };
  useEffect(() => { slide(from); }, [song, len, wide]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = async (f: File) => {
    stop(); setBusy(true); setNote('Opening…');
    try {
      const long = await lengthOf(f);
      if (!(long <= LONGEST_MIN * 60)) { setNote(`This file is longer than ${LONGEST_MIN} minutes. Choose a shorter one.`); return; }
      const buf = await new OfflineAudioContext(1, 1, 32000).decodeAudioData(await f.arrayBuffer());
      setAt(0); setSong({ buf, name: f.name.replace(/\.[^.]+$/, '').trim().slice(0, 40) || 'Your sound', levels: levelsOf(buf) }); setNote('');
    } catch { setNote('This file could not be read as sound. Try an MP3 or M4A.'); } finally { setBusy(false); }
  };
  const play = () => {
    haptic();
    if (playing) { stop(); return; }
    stop();
    const p = cutPart(song!.buf, from, len), c = (ctx.current ??= new AudioContext()), b = c.createBuffer(1, p.length, song!.buf.sampleRate), n = c.createBufferSource();
    b.getChannelData(0).set(p); n.buffer = b; n.connect(c.destination); void c.resume(); n.start(); src.current = n;
    showPlaying('cut', b.duration * 1000, peaksOf(p));
  };
  const use = async () => {
    stop(); setBusy(true);
    try {
      const p = cutPart(song!.buf, from, len);
      await keepOwn(wavOf(p, song!.buf.sampleRate), song!.name, Math.round(p.length / song!.buf.sampleRate), peaksOf(p));
      chooseSound('own', of); haptic('success'); back(); setTimeout(() => void playSound('own'), 150); // after this page has gone, which stops what it played
    } catch (e) { setNote(e instanceof Error ? e.message : 'The sound could not be saved.'); say('The sound could not be saved.'); } finally { setBusy(false); }
  };
  let d = ''; song?.levels.forEach((v, i) => { const h = 2 + v * 44; d += `M${(side + i * STEP + 2).toFixed(0)} ${(59 - h).toFixed(1)}V${(59 + h).toFixed(1)}`; });
  return <>
    <label className={`btn block${song ? '' : ' primary'}`} style={{ position: 'relative', cursor: 'pointer' }}>{song ? 'Choose another file' : 'Choose an audio file'}<input type="file" accept="audio/*" disabled={busy} style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', cursor: 'pointer' }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void open(f); }} /></label>
    {song && <p className="clip"><b style={{ fontWeight: 500 }}>{song.name}</b> <span className="muted mono small">{clock(song.buf.duration)}</span></p>}
    {note && <p className="small muted" role="status">{note}</p>}
    <div ref={box} className="snd-cut" hidden={!song}>{song && <>
      <div ref={run} className="run" tabIndex={0} role="group" aria-label="The song. Slide it to choose the part." onScroll={(e) => { if (!ours.current) setAt(Math.max(0, Math.min(max, e.currentTarget.scrollLeft / PX))); }}><svg width={song.levels.length * STEP + 2 * side} height="118" aria-hidden="true"><path d={d} /></svg></div>
      <div className="frame" style={{ width: frame }} aria-hidden="true">{playing && <u key={playing.at} style={{ animationDuration: `${playing.ms}ms` }} />}</div></>}</div>
    {song && <>
      <div className="field"><span>Starts at <output className="mono">{clock(from)}</output></span><input type="range" className="snd-at" aria-label="Starts at" min="0" max={max.toFixed(1)} step="0.1" value={from.toFixed(1)} aria-valuetext={clock(from)} onChange={(e) => { setAt(+e.target.value); slide(+e.target.value); }} /></div>
      <Seg label="Length" value={String(len)} onChange={(v) => { stop(); setLen(+v as typeof len); }} options={CUT_LENGTHS.map((n) => ({ v: String(n), l: `${n} sec` }))} />
      <button type="button" className="btn block" onClick={play}><Icon name={playing ? 'stop' : 'play'} size={18} />{playing ? 'Stop' : 'Play this part'}</button>
      <button type="button" className="btn primary block" disabled={busy} onClick={() => void use()}>{busy ? 'Saving…' : 'Use this part'}</button>
      <p className="small muted">It fades out at the end. The part is kept in this phone's Notifications folder and is not in your backups or sync. On a new phone, reminders use the phone's sound until you choose again.</p></>}
  </>;
}
