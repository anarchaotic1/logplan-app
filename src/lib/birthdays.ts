/** Which events of the phone's calendars are birthdays. Android's calendar store has no field for it, not even for the ones that Google Calendar
 *  itself makes as birthdays, so this goes by three things: the calendar an event is in, whether it comes back every year, and its words.
 *  A wrong candle is worse than a missing one: what only mentions a birthday (a cake to order, a party, a public holiday) gets none, and the
 *  person can mark or unmark any all-day event by hand (CalPrefs.marks). */

/** The word itself, in the languages of Google's and Samsung's own titles that are most likely here, or the cake. */
const LATIN = "birth ?day|b['\u2019-]?day|geburtstag|anniversaire|cumplea\u00f1os|compleanno|anivers\u00e1rio|verjaardag";
const INDIC = 'जन्मदिन|जन्म दिन|वाढदिवस|ಹುಟ್ಟುಹಬ್ಬ|ಹುಟ್ಟು ಹಬ್ಬ|ಜನ್ಮದಿನ|பிறந்தநாள்|பிறந்த நாள்|పుట్టినరోజు|పుట్టిన రోజు|ജന്മദിനം|പിറന്നാൾ';
const WORD = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${LATIN})(?![\\p{L}\\p{N}])|${INDIC}|\u{1F382}`, 'iu');
/** Another yearly day, which calendars of birthdays hold too. */
const OTHER = /(?:^|\P{L})(?:anniversary|wedding|marriage|mariage|hochzeit(?:stag)?|jahrestag|engagement)(?!\p{L})/iu;
/** Something to do around a birthday, not the day itself. */
const AROUND = /(?:^|\P{L})(?:gifts?|presents?|surprise|part(?:y|ies)|dinner|lunch|brunch|breakfast|treat|cakes?|cards?|buy|order|collect|pick up|plan(?:ning)?|prep(?:are)?|book(?:ing)?|shop(?:ping)?|invit(?:e|es|ation|ations)|rsvp|venue|decorations?|celebrations?|trip|travel|flight|holidays?|sale|offers?|discount|voucher|deadline|meet(?:ing)?|call|about|week|month|eve of|geschenke?|kuchen|feier)(?!\p{L})|birth ?day eve/iu;

export type CalendarKind = 'birthdays' | 'public' | 'any';
/** Google's separate calendar of contacts' birthdays, where an account still has one, and the one a Samsung phone makes from its contacts, are known by their
 *  address. Every other calendar that Google makes (public holidays, moon phases, sports) is about nobody the person knows. */
export function calendarKind(c: { name: string; owner?: string }): CalendarKind {
  const owner = (c.owner ?? '').toLowerCase(), name = c.name.trim();
  if (owner.endsWith('#contacts@group.v.calendar.google.com') || owner === 'local.samsungbirthday') return 'birthdays';
  if (owner.endsWith('@group.v.calendar.google.com') || /holiday|feiertag|festival/i.test(name)) return 'public';
  return /^(?:contacts?['\u2019]?s? )?(?:birth ?days?|geburtstage?)(?: (?:calendar|from contacts))?$/i.test(name) ? 'birthdays' : 'any';
}
export function isBirthday(title: string, e: { kind: CalendarKind; yearly: boolean; allDay: boolean; oneDay: boolean }): boolean {
  const t = title.trim();
  if (!t || !e.oneDay || e.kind === 'public' || OTHER.test(t)) return false;
  if (e.kind === 'birthdays' && e.allDay) return true;
  if (!WORD.test(t) || AROUND.test(t)) return false;
  // Once a year is what birthdays do. One that was entered for a single year counts when it lasts all day and is little more than a name.
  return e.yearly || (e.allDay && said(t).split(/\s+/).length <= 5);
}
/** The words without the little pictures, for a screen reader and for counting. */
export const said = (title: string) => title.replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]/gu, '').replace(/\s+/g, ' ').trim() || title.trim();
/** Whose it is, as far as the title says: "Asha's Birthday", "Asha birthday" and "Asha" are one birthday. */
export const birthdayKey = (title: string) => said(title).toLowerCase().replace(/['\u2019]s(?!\p{L})/gu, '').replace(new RegExp(LATIN, 'giu'), ' ').replace(new RegExp(INDIC, 'gu'), ' ').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
