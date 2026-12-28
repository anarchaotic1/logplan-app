import { describe, expect, it } from 'vitest';
import { CAL_PREFS, clashOf, clearSpot, eventDays, eventNow, eventSoon, freeFrom, julianDate, markMoved, shownEvents, type CalEvent, type PhoneCal, type RawEvent } from '../src/lib/phonecal';
import { birthdayKey, calendarKind, isBirthday, said } from '../src/lib/birthdays';
import { CAL_FILE, readEvents, sendEvents } from '../src/lib/calsync';
import { firstFree, offers, placeFor, plansTomorrow } from '../src/lib/welcome';
import { MemoryStore, newSalt, readManifest, saltBytes } from '../src/lib/sync';
import { deriveKey } from '../src/lib/crypto';
import type { Block } from '../src/lib/model';

const cals: PhoneCal[] = [{ id: '1', name: 'Work', account: 'a', color: '#f00' }, { id: '2', name: 'Home', account: 'a', color: '#0f0' }];
const at = (d: string, t: string) => +new Date(`${d}T${t}:00`); // in the time zone of the machine, as on a phone
const raw = (o: Partial<RawEvent>): RawEvent => ({ id: '7', repeats: false, cal: '1', title: 'Stand-up', place: '', begin: at('2026-12-28', '10:00'), end: at('2026-12-28', '10:30'), allDay: false, startDay: 0, endDay: 0, free: false, ...o });
const ev = (o: Partial<CalEvent>): CalEvent => ({ uid: 'e', series: 'e', repeats: false, cal: '1', calName: 'Work', title: 'E', place: '', date: '2026-12-28', start: 600, dur: 60, allDay: false, free: false, ...o });
const block = (o: Partial<Block>): Block => ({ id: 'b', type: 'block', updatedAt: '', date: '2026-12-28', start: 600, dur: 60, title: 'B', log: '', cat: '', done: false, ...o }) as Block;
const J = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86400000) + 2440588;

describe('events of the phone on their days', () => {
  it('puts an event on its day, at its time', () => {
    const d = eventDays([raw({ title: '  Stand-up ', place: 'Room 2' })], cals, '2026-12-27', '2026-12-29');
    expect(Object.keys(d)).toEqual(['2026-12-28']);
    expect(d['2026-12-28'][0]).toMatchObject({ uid: '7', title: 'Stand-up', place: 'Room 2', calName: 'Work', start: 600, dur: 30, allDay: false });
    expect(eventDays([raw({ title: ' ' })], cals, '2026-12-28', '2026-12-28')['2026-12-28'][0].title).toBe('No title');
  });
  it('an event after midnight belongs to the night before when the day starts at four', () => {
    const e = raw({ begin: at('2026-12-29', '01:00'), end: at('2026-12-29', '02:00') });
    expect(Object.keys(eventDays([e], cals, '2026-12-28', '2026-12-29', 4))).toEqual(['2026-12-28']);
    expect(Object.keys(eventDays([e], cals, '2026-12-28', '2026-12-29', 0))).toEqual(['2026-12-29']);
  });
  it('all-day events use the calendar\'s own days, whatever the time zone', () => {
    expect(julianDate(J('2026-12-28'))).toBe('2026-12-28');
    const d = eventDays([raw({ allDay: true, begin: Date.parse('2026-12-28T00:00:00Z'), end: Date.parse('2026-12-31T00:00:00Z'), startDay: J('2026-12-28'), endDay: J('2026-12-30') })], cals, '2026-12-27', '2027-01-02');
    expect(Object.keys(d)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);
    expect(d['2026-12-29'][0].allDay).toBe(true);
  });
  it('an event of two days is on both, one that ends at midnight only on its own', () => {
    expect(Object.keys(eventDays([raw({ begin: at('2026-12-28', '18:00'), end: at('2026-12-30', '09:00') })], cals, '2026-12-27', '2027-01-02'))).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);
    expect(Object.keys(eventDays([raw({ begin: at('2026-12-28', '23:00'), end: at('2026-12-29', '00:00') })], cals, '2026-12-27', '2027-01-02'))).toEqual(['2026-12-28']);
    expect(Object.keys(eventDays([raw({ begin: at('2026-12-28', '00:00'), end: at('2026-12-29', '00:00') })], cals, '2026-12-27', '2027-01-02'))).toEqual(['2026-12-28']);
  });
  it('one time of a repeating event keeps its name when it is moved, so it stays hidden or stays a block', () => {
    const planned = at('2026-12-28', '10:00');
    const before = eventDays([raw({ id: '9', repeats: true, begin: planned })], cals, '2026-12-28', '2026-12-28')['2026-12-28'][0];
    const after = eventDays([raw({ id: '44', from: '9', planned, begin: at('2026-12-28', '15:00'), end: at('2026-12-28', '15:30') })], cals, '2026-12-28', '2026-12-28')['2026-12-28'][0];
    expect(after.uid).toBe(before.uid); expect(after.series).toBe('9'); expect(after.start).toBe(900);
  });
  it('shows what is switched on and not hidden, and not what is a block already', () => {
    const on = { ...CAL_PREFS, on: true }, list = [ev({ uid: 'a@1', series: 'a' }), ev({ uid: 'b', cal: '2' }), ev({ uid: 'c', allDay: true })];
    const ids = (p: object, blocks: { ev?: string }[] = []) => shownEvents(list, { ...on, ...p }, blocks).map((e) => e.uid);
    expect(shownEvents(list, CAL_PREFS)).toEqual([]);
    expect(ids({})).toEqual(['a@1', 'b', 'c']);
    expect(ids({ off: ['2'] })).toEqual(['a@1', 'c']);
    expect(ids({ allDay: false })).toEqual(['a@1', 'b']);
    expect(ids({ hidden: ['a'] })).toEqual(['b', 'c']);
    expect(ids({ hidden: ['a@1', 'b'] })).toEqual(['c']);
    expect(ids({}, [{ ev: 'b' }, {}])).toEqual(['a@1', 'c']);
  });
  it('says when an event has moved since it was first seen', () => {
    const seen = {};
    expect(markMoved([ev({})], seen)[0].was).toBeUndefined();
    expect(markMoved([ev({ start: 660 })], seen)[0].was).toBe(600);
    expect(markMoved([ev({})], seen)[0].was).toBeUndefined();
  });
});

describe('birthdays', () => {
  const yearly = { kind: 'any', yearly: true, allDay: true, oneDay: true } as const, once = { ...yearly, yearly: false };
  it('knows the ways people write them', () => {
    for (const t of ["Asha's Birthday 🎂 ", 'Asha’s birthday', 'Ravi Birthday', 'Meeras birthday', "Mom's Birthday 🎂 🥳", 'Happy birthday!', 'Birthday: Ravi Kumar', 'Ravi bday', "Ravi's B'day", 'Asha b-day', 'Geburtstag von Lena', 'Lena hat Geburtstag', 'आशा का जन्मदिन', 'ಆಶಾ ಹುಟ್ಟುಹಬ್ಬ', 'Asha 🎂']) { expect(isBirthday(t, yearly), t).toBe(true); expect(isBirthday(t, once), `${t}, one year`).toBe(true); }
  });
  it('leaves out what only mentions one, other yearly days, and public holidays', () => {
    for (const t of ["Buy a gift for Asha's birthday", 'Order birthday cake', "Ravi's birthday party", 'Birthday dinner', 'Plan Mom birthday', 'Birthday week', 'Asha and Ravi anniversary', 'Wedding anniversary 🎂', 'Rebirthdays', 'Birthdays', 'Plan B day', 'Rent', '', ' ']) expect(isBirthday(t, yearly), t).toBe(false);
    expect(isBirthday('Office closed for the birthday of the founder of the company', once)).toBe(false);
    expect(isBirthday("Asha's birthday", { ...yearly, oneDay: false })).toBe(false);
    expect(isBirthday("Asha's birthday", { ...once, allDay: false })).toBe(false); // a meeting with that name
    expect(isBirthday("Asha's birthday", { ...yearly, allDay: false })).toBe(true); // every year at midnight
    expect(isBirthday("A saint's Birthday", { ...yearly, kind: calendarKind({ name: 'Holidays in India', owner: 'en.indian#holiday@group.v.calendar.google.com' }) })).toBe(false);
  });
  it('takes every name in a calendar of birthdays, but not its anniversaries', () => {
    for (const c of [{ name: 'Kontakte', owner: 'addressbook#contacts@group.v.calendar.google.com' }, { name: 'x', owner: 'local.samsungbirthday' }, { name: 'Birthdays' }, { name: "Contacts' birthdays" }, { name: 'Contact birthdays' }]) expect(calendarKind(c), c.name).toBe('birthdays');
    for (const c of [{ name: 'Work', owner: 'me@work' }, { name: 'Birthday parties' }, { name: '' }]) expect(calendarKind(c), c.name).toBe('any');
    const kind = 'birthdays' as const;
    expect(isBirthday('Asha Rao', { ...once, kind })).toBe(true); expect(isBirthday('Asha Rao Anniversary', { ...yearly, kind })).toBe(false); expect(isBirthday('Asha Rao', { ...yearly, kind, allDay: false })).toBe(false);
  });
  it('says a title without its pictures, and knows one birthday in two calendars', () => {
    expect(said("Mom's Birthday 🎂 🥳 ")).toBe("Mom's Birthday"); expect(said('🎂')).toBe('🎂');
    expect(new Set(["Asha Rao's Birthday 🎂", 'Asha Rao birthday', 'asha rao', "Birthday - Asha Rao"].map(birthdayKey)).size).toBe(1);
    expect(birthdayKey('Asha')).not.toBe(birthdayKey('Ravi'));
  });
  it('are marked on their day, whatever is done with other all-day events', () => {
    const day = (o: Partial<RawEvent>) => raw({ allDay: true, yearly: true, repeats: true, startDay: J('2026-12-28'), endDay: J('2026-12-28'), begin: Date.parse('2026-12-28T00:00:00Z'), end: Date.parse('2026-12-29T00:00:00Z'), ...o });
    const list = eventDays([day({ id: '1', title: "Asha's Birthday 🎂" }), day({ id: '2', title: 'Ravi birthday' }), day({ id: '3', title: 'Trip' }), day({ id: '4', cal: '2', title: 'Asha' })], [cals[0], { ...cals[1], owner: 'local.samsungbirthday' }], '2026-12-28', '2026-12-28')['2026-12-28'];
    const see = (p: object) => shownEvents(list, { ...CAL_PREFS, on: true, ...p }).map((e) => `${e.title}${e.bday ? '*' : ''}`), series = (t: string) => list.find((e) => e.title === t)!.series;
    expect(see({})).toEqual(['Asha*', 'Ravi birthday*', 'Trip']); // Asha is in both calendars
    expect(see({ allDay: false })).toEqual(['Asha*', 'Ravi birthday*']);
    expect(see({ bdays: false })).toEqual(['Asha', "Asha's Birthday 🎂", 'Ravi birthday', 'Trip']);
    expect(see({ bdays: false, allDay: false })).toEqual([]);
    expect(see({ hidden: [series('Asha')] })).toEqual(['Ravi birthday*', 'Trip']); // hidden in one, gone from both
    expect(see({ off: ['2'] })).toEqual(["Asha's Birthday 🎂*", 'Ravi birthday*', 'Trip']);
    expect(see({ off: ['2'], marks: { [series('Trip')]: true, [series('Ravi birthday')]: false } })).toEqual(["Asha's Birthday 🎂*", 'Ravi birthday', 'Trip*']);
    expect(see({ on: false })).toEqual([]);
  });
});

describe('events and blocks', () => {
  it('a block clashes with an event it overlaps, not with one that is free, lasts all day or only touches it', () => {
    expect(clashOf(block({ start: 630 }), [ev({})])?.uid).toBe('e');
    expect(clashOf(block({ start: 660 }), [ev({})])).toBeUndefined();
    expect(clashOf(block({}), [ev({ free: true }), ev({ allDay: true, start: 0, dur: 1440 })])).toBeUndefined();
    expect(clashOf(block({ start: 1410, dur: 60 }), [ev({ start: 15 })], 4)?.uid).toBe('e'); // past midnight, in a day that starts at four
  });
  it('offers the next free time after the event, never one that has passed', () => {
    const b = block({ start: 630, dur: 60 }), other = block({ id: 'c', start: 660, dur: 45 });
    expect(clearSpot(b, ev({}), [b, other], [ev({})], null)).toBe(705);
    expect(clearSpot(b, ev({}), [b], [ev({})], 800)).toBe(810);
    expect(clearSpot(b, ev({ dur: 840 }), [b], [ev({ dur: 840 })], null)).toBeNull();
    expect(freeFrom(601, 30, [])).toBe(615);
  });
  it('the event that is on comes before a block that is still to come', () => {
    expect(eventNow([ev({})], block({ start: 700 }), 610)?.uid).toBe('e');
    expect(eventNow([ev({})], block({ start: 580 }), 610)).toBeUndefined();
    expect(eventNow([ev({})], undefined, 500)).toBeUndefined();
    expect(eventNow([ev({})], block({ start: 700 }), 500)?.uid).toBe('e');
    expect(eventSoon([ev({}), ev({ uid: 'f', start: 540 })], 500)?.uid).toBe('f');
    expect(eventSoon([ev({})], 470)).toBeUndefined();
  });
});

describe('events on their way to the website', () => {
  it('are one encrypted file that sync itself does not mind, sent only when they changed, and taken away again', async () => {
    const drive = new MemoryStore(), salt = newSalt(), { key } = await deriveKey('pass', saltBytes({ kdf: { name: 'PBKDF2-SHA256', iterations: 1000, salt } }), 1000);
    const days = { '2026-12-28': [ev({ title: 'Doctor' })] };
    expect(await readEvents(drive, key)).toBeNull();
    const mark = await sendEvents(drive, key, days, '');
    expect([...drive.files.keys()]).toEqual([CAL_FILE]);
    expect([...drive.files.values()].join()).not.toContain('Doctor');
    expect((await readEvents(drive, key))!.days).toEqual(days);
    drive.files.set(CAL_FILE, 'untouched');
    expect(await sendEvents(drive, key, structuredClone(days), mark)).toBe(mark);
    expect(drive.files.get(CAL_FILE)).toBe('untouched');
    expect(await sendEvents(drive, key, null, mark)).toBe('');
    expect(drive.files.size).toBe(0);
    expect(await readManifest(drive)).toBeNull();
  });
});

describe('the first card', () => {
  it('starts a little after now, or after getting up', () => { expect(firstFree(613)).toBe(645); expect(firstFree(200)).toBe(420); expect(firstFree(null)).toBe(450); });
  it('plans tomorrow when today is nearly over', () => { expect(plansTomorrow(1199)).toBe(false); expect(plansTomorrow(1200)).toBe(true); expect(plansTomorrow(60, 4)).toBe(true); expect(plansTomorrow(60)).toBe(false); });
  it('offers seven things, and no lunch in the evening', () => { expect(offers(600)).toHaveLength(7); expect(offers(600).map((p) => p.id)).toContain('lunch'); expect(offers(900).map((p) => p.id)).not.toContain('lunch'); });
  it('uses the usual hour, else the next gap, and keeps clear of events', () => {
    expect(placeFor({ at: 780, dur: 45 }, 600, [], [])).toBe(780);
    expect(placeFor({ at: 540, dur: 120 }, 645, [], [])).toBe(645);
    expect(placeFor({ at: 780, dur: 45 }, 600, [{ start: 780, dur: 30 }], [ev({ start: 810, dur: 60 })])).toBe(870);
    expect(placeFor({ at: 1320, dur: 60 }, 600, [{ start: 1300, dur: 80 }], [])).toBe(600);
    expect(placeFor({ at: 1320, dur: 60 }, 1350, [], [])).toBeNull();
  });
  it('whatever is tapped, in any order and at any hour, nothing overlaps and nothing lies in the past', () => {
    for (let from = 420; from < 1380; from += 45) for (let turn = 0; turn < 7; turn++) {
      const o = offers(from), put: { start: number; dur: number }[] = [], events = [ev({ start: 600, dur: 90 })];
      for (let i = 0; i < 7; i++) { const p = o[(i * 3 + turn) % 7], s = placeFor(p, from, put, events); if (s == null) continue; expect(s).toBeGreaterThanOrEqual(from); expect(s + p.dur).toBeLessThanOrEqual(1380); for (const x of [...put, ...events]) expect(s >= x.start + x.dur || s + p.dur <= x.start).toBe(true); put.push({ start: s, dur: p.dur }); }
    }
  });
});
