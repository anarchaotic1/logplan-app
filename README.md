# Log/Plan v2.9

A local-first app for daily planning and for logging what you really did. One codebase builds the Android app
(`com.hari.logplan`) and the laptop version (an installable web app). Data lives on the device in
IndexedDB and works offline. Optional sync goes through your own Google Drive, encrypted on the
device before upload.

Screenshots of every screen are in [`docs/screenshots`](docs/screenshots).

## What is in the app

Five tabs and a quick-capture button. Settings opens from the gear in the Today header. Its first part, **Planning**, has the countdowns, day templates, repeating blocks and to-dos, the day-start hour and the categories.

| Tab | What it does |
| --- | --- |
| **Today** | The top shows the sun or the moon, the **light switch** and the days of the week. The **hourly card** has one segment per block, the hours around now with what was planned and what was logged, and **Add block**, **Log** and **Hour view**; its arrow folds it to the top line and it stays that way. The **Next card** shows the block that is running or next, with Complete and **Start**; while a timer runs, the timer is in its place. Below: to-dos with steps, carry-over and an **Any day** drawer, the **Journal** line, a line for last night's sleep, and countdowns. Swipe the date line or use the arrows to move to another day. **Arrange sections**, at the bottom of Today and in Settings, moves any section up or down, countdowns and birthdays among them; the order is a setting of the device, and every day uses it. |
| **Calendar** | A month grid with a completion ring per day and a small diamond on days with a countdown, and a small candle on birthdays from the phone's calendars. Tap a day and its card rises with that day's blocks; **Open this day** shows it in full, where anything can be edited. The search icon finds blocks, to-dos, meals and journal lines on any day. **Look back on this week** shows where the hours went. |
| **Meals** | A header card with the day drawn as the sun's path and a dot per meal. Meals sit on a time line; each shows its photo. Tap a meal to open it full screen: name, time, type, and photos from the camera or gallery. Nothing to count. |
| **Habits** | An orb per habit that fills when you tick today, a Monday-to-Sunday row per habit where earlier days of the week can be ticked too, and a history sheet with the last 12 weeks, the best streak and the 12-week rate. A streak forgives one missed day. |
| **Sleep** | The night as an arc with the moon and the sun (locked once logged; Unlock lets you drag the handles or type the times), and the record of the last 7 or 30 nights. |

**Completing things takes one tap.** Every block and to-do has its own check. You can also swipe a
row to the right, or on a laptop press `X` on a focused row (or `Space` on its title). Every
completion and every delete can be undone from the notice that appears.

Quick capture is the round button, or `N` on a laptop. Other keys: `1`–`5` change tab, `T` goes to
today, `←` `→` change day, `/` searches.

### Changed in v2.9 (from v2.8)

- **Logging what was not planned.** Log is on the hourly card, in the hour view (a free hour that is over opens it) and first in quick capture. A name, a time range on a **tape** that is pulled under the fingers, or typed, a category, and a note without a limit.
  - A logged entry is a `block` record with `logged: true` and `done: true`. It never counts in "blocks done", week rings, streaks, widgets, reminders or templates. Version 2.8 on another device shows it as a finished block and keeps the mark.
- **The hour view** (`src/ui/Hours.tsx`, `src/lib/hours.ts`): hours grow where there is more in them, so no card covers another; what overlaps in time stands side by side. Logged entries are **locked** and the page scrolls past them; Unlock, then drag an entry or its ends.
- **One hourly card and one Next card** on Today, in place of the strip, the Now card and the block list. Finished blocks and to-dos stay where they are, struck through.
- **Start and stop timer** in place of the focus session (`src/ui/Focus.tsx`, `src/ui/Log.tsx`, `TimerNotePlugin.java`): on a planned block, or on anything else, which it logs when it stops. It is a start time in `kv`, so it goes on when the app is closed. On Android it counts in a quiet notification. A block's timer still opens the eclipse. After a long time it asks when it really ended. A focus session that ran during the update goes on as a timer.
- **To-dos have steps, and need no day.** Without a day they wait in **Any day**, under the to-dos of today. In the data they have the date `9999-12-31` and `undated: true`, so older versions leave them alone.
- **Look back on the week** (`src/lib/week.ts`, `src/ui/Week.tsx`): hours per day and per category, what was not on the plan, the longest stretch, and two lines to keep, saved in the `weekReview` record that existed already. From Sunday evening Today has a card for it, until it was opened.
- **Sleep has a tab of its own**, as on the old card. Today keeps one line for last night.
- **Countdowns and birthdays are a section** of Today and move with Arrange sections.
- New fields: `logged` on blocks; `steps` and `undated` on to-dos. No record is changed by the update, and `tests` and `e2e/upgrade.spec.ts` hold that.

#### Reminder sounds

- **Settings, Notifications, Reminder sound** (Android): eight sounds made for the app, the phone's own sound, no sound, or a part of a song. One for all reminders, or with a switch one each for blocks, to-dos, habits and the end of a timer. Whoever never opens it keeps what they had, on the same notification channel.
  - Since Android 8 a sound belongs to a notification channel and is fixed when the channel is made; after that only the person can change it. So every sound has a channel of its own (`src/lib/sounds.ts`, `SoundsPlugin.java`). Changing the sound makes the new channel, plans all reminders again on it (`src/soundctl.ts`), and then removes the old one. What was changed in the phone's settings wins, and the screen says so.
  - The eight sounds are in `android/app/src/main/res/raw`. They were computed from sine tones and noise, so there is no recording and no licence behind them. The four space sounds are listed once the hidden space look was found.
  - **A part of a song**: 3, 6 or 10 seconds of an audio file of up to 10 minutes, cut on the phone (`src/lib/cut.ts`), brought to the loudness of the other sounds and faded out. It is saved in the phone's folder Notifications/LogPlan, because Android can play it from there also after a restart. This needs Android 10. The file belongs to that phone: it is in no backup and no sync, and if it is gone, reminders use the phone's sound.
  - Sounds play at the phone's volume for notifications. Silent mode and Do Not Disturb keep them quiet.
  - The website does not ring, so it has no sound setting.
- **Fixed: reminders without a sound on Android 16.** While one reminder was still showing, every one after it came silently: the system groups notifications that have no group from the second on, and mutes them. Now each reminder has a group of its own and rings first. Android's own notification cooldown still lowers what comes within a minute or two of another.
- **Fixed: Android's "Alarms & reminders" page opening by itself.** Since its version 8.3 the notification plugin opens that page whenever reminders are planned without the permission for exact alarms. Now they are planned without it, some minutes late at worst, and Settings has the button for the permission, as before.
- Nothing changes in the stored records. The settings have one more field, `sound`.

### Changed in v2.8 (from v2.7.1)

- **Birthdays have a candle in Calendar**, at the top left of the date, across from the diamond of a countdown, so a day can have both. Today and the day's card show the candle beside the name. They come from the phone's calendars, so those have to be on; they show also while **All-day events** is off, and have a switch of their own (Settings, Calendars, **Birthdays**).
  - Android's calendar store does not say that an event is a birthday, not even for those that Google Calendar makes as one. `src/lib/birthdays.ts` goes by the calendar (a calendar of birthdays, never one of public holidays), by whether the event comes back every year, and by the words of its title. What only mentions a birthday, like a cake to order, gets no candle. Tap an all-day event to mark it as a birthday, or to say that it is not one.
  - The same birthday in two calendars shows once.
  - The app has no permission for contacts. Birthdays that are only in the contacts and in no calendar of the phone do not show.
  - On the website they come with the events that the phone sends, from a month back to two months ahead.
- **Count down to this day**: a day after today, picked in Calendar, can get its countdown right there.
- **Fixed: a stray circle on the page when a habit was ticked.** The ring of light round the small circle of a day took on the style of that circle (`.dots button i` matched it too), so it was filled and stood 100 px lower.
- Nothing changes in the stored data.

### Changed in v2.7.1

- **The light and dark switch can be pressed at any moment.** A second press while Sunrise was still running started a second change over the first, and the clean-up of the first took the styling away from the second. Now there is one change at a time (`src/look.ts`): a press halfway turns the sun round, and the opening closes again from where it is. The last press always counts, also with quick presses, from Settings, and right after a flight to or from space.

### Changed in v2.7 (from v2.6)

- **The phone's calendars among the blocks** (Android; off until it is turned on in Settings or in Calendar). `PhoneCalendarPlugin.java` reads what is on the phone (Google, Outlook, Samsung and others) and can do nothing else: the app has no permission to write. Android works out the repeats. `src/lib/phonecal.ts` puts events on their days, `src/calctl.ts` holds the permission and what is shown, `src/ui/Events.tsx` draws them. Events are never records of the app.
  - A block that runs into an event says so and offers the next free time. Tap an event to hide it, hide every one of a repeating event, make it a block, or open it in the calendar app.
  - On the website events show only if the phone's owner switches that on. They travel as one more encrypted file in the app's Drive folder, `calendar.json` (`src/lib/calsync.ts`), from a month back to two months ahead. Older versions ignore the file.
- **A first card instead of an empty Today** (`src/ui/Welcome.tsx`, `src/lib/welcome.ts`), for someone with no entries at all: tap a thing and it is a block in a free gap. It shows once.
- **Four home screen widgets**: Horizon, Day dial, Habits and Quick add (`android/.../widget`). They work without the app running: they draw from a copy of the coming two weeks (`src/lib/widget.ts`), written after every change.
  - A tap on a widget is kept in a list on the phone until the app has taken it in. Every tap has a name, and the names already dealt with are stored in the same transaction as the change (`src/ticks.ts`), so none is lost or counted twice, also after a crash, a restart of the phone or a sync.
  - Days in a row and the block of the moment are worked out in Java as well. `tests/widget-cases.json` holds the app's answers for random days, and both sides are tested against it.
  - With the app lock on, widgets show no entries unless **Show my day on widgets** is on.
- Nothing changes in the stored data. A block made from an event carries one more field, `ev`.

### Changed in v2.6 (from v2.5.3, which was never released on its own)

- **Looks.** `src/look.ts` holds what is painted: dark, light, or a hidden third look. The choice is the setting `look` (`dark`, `light`, `phone`, `sunset`); a missing one means dark, so nothing changes for an existing installation. A small script in `index.html` sets the look before the first frame.
- **Sunrise** moves between light and dark with a view transition: the new screen opens in a circle behind a rising sun, on whole pixels. Without view transitions, or with reduced motion, it is a plain change.
- **A new top for Today** (`src/ui/Horizon.tsx`): the sun or the moon over the hills, the light switch, the weekday, and the seven days of the week, each with a ring for its blocks. A tap opens a day. "Back to today" shows once today is off the row.
- **Ticks.** The circle fills like water while a light runs round it, the tick is drawn, and the light leaves through the words and strikes them out (`src/fx.ts`). Finished to-dos sink to the bottom once that has played.
- **Messages** at the bottom show what happened to what, and how long they stay.
- **Meals without a photo** show a drawing of the food on a plate, chosen by the words of the meal (`src/lib/food.ts`).
- **Sleep record** (`src/ui/SleepRecord.tsx`, `src/lib/nights.ts`): tap Sleep on Today for 7 or 30 nights, with averages, regularity and nights on target.
- **New icon**, Star dart. `scripts/icon.mjs` is the one drawing behind every size; Android uses vectors, with a one-colour version for themed icons.
- The hidden look lives in `src/space/` and is loaded only when it is used.

### Changed in v2.5.3 (from v2.5.2)

- **Meals has a new icon**, a covered dish, in the tab bar and in the side bar of the laptop version. No other icon changed.
- **No macros or calories on screen.** The macro rings, the fields for grams and calories in a meal, and their settings are gone. The header of Meals is now the sun's path alone, so it no longer flips.
- **No plate groups either** (protein, veg, carbs, fruit or dairy), for now: a later update brings them back. The four circles that turned around a meal went with them.
- **What was logged is kept.** `groups`, `macros` and `calories` on a meal and `showCalories` and `macroTargets` in the settings are stored, backed up and synced as before. A later version can show them again behind an optional Pro Mode switch.
- **Calendar is only the calendar.** The month, and the day you pick (today when it opens). The line above its heading is gone, and so are the dot and dash under a date (meals and sleep logged). The day card still says both. **Setup moved into Settings**, at the top, as **Planning**: countdowns, day templates, repeating blocks and to-dos, and day and categories each open a page of their own, with a way back. Everything in them is kept.
- **Search in the Calendar is an icon** at the top right. It opens the search box; the cross, `Esc` or Android's Back closes it. `/` works as before.
- The line with the date reads "Sun 27 Dec · Week 52", with a capital W.

### Changed in v2.5.2 (from v2.5.1)

- **Google Drive sync can be turned on**, in Settings, on the phone and on the website. The client ID of the Google project is now part of the code (`src/syncctl.ts`), so no build depends on a GitHub setting any more.

### Changed in v2.5.1 (from v2.5)

- **A privacy policy and terms of use**, each a page of its own on the website: [privacy.html](https://anarchaotic1.github.io/logplan-app/privacy.html) and [terms.html](https://anarchaotic1.github.io/logplan-app/terms.html) (`public/`). Settings → Privacy links both, and so does the bottom of Today on the website. Google asks for them before sync can stay connected for more than 7 days.
- When the app starts to handle data differently, change `public/privacy.html` in the same step.

### Changed in v2.5 (from v2.4.2)

- **Your order for the day.** Every section of Today can move up or down (**Arrange sections**, at the bottom of Today and in Settings), by dragging or with arrows. The order is a setting of the device, and every day uses it. Sleep stays where you put it; it no longer jumps to the top until it is logged.
- **A day strip instead of the night sky**, about a quarter of its height, so the list starts higher. The 24-hour ring and the "Night sky on Today" switch are gone. The sky itself is still in the app, for whoever finds it.
- **Amber means now**, and nothing else: the Now card, its ring, the tag in the list, the strip and the line in the hour view. Finished things stay cyan.
- **Every category has its own colour**, beside its name, in the block list and in the hour view. The built-in ones are fixed; your own take the next free colours.
- **Two fonts instead of three.** The small typewriter capitals are plain text now; figures keep equal widths, so times still line up.
- **Four new movements:** a light over the finished row and along the strip to the next block, a wave when the day is done, days that slide in layers, and a section that lifts while you move it. None of them delays a tap, and reduced motion turns them off.
- The Habits, Meals and Calendar tabs work as before.

### Changed in v2.4.2 (from v2.4.1)

- **The circle around the pointer cannot jump on a click any more.** The circle no longer changes size with a transform when you press; it gets a halo instead, so the only thing that moves it is the pointer.
- **The website moves to a new version by itself.** Until now a new version waited until every tab of the site was closed, so a normal reload brought the old one back, and only a hard reload showed the new one for a moment. Now it takes over at once. The site also looks for a new version when its window comes back into view and every 15 minutes on screen, then reloads by itself, never while you are typing or a sheet is open.

### Changed in v2.4.1 (from v2.4)

Google Drive sync, made ready for daily use between the phone and the website.

- **Moving something to another month** no longer brings its old date back at the next sync.
- **A repeating item you ticked** stays ticked when the other device opens that day before it has synced.
- **Typing during a sync** is never overwritten by it.
- **The phone syncs silently.** Google shows its account picker once, when you connect; before, it would have come up every time the app opened. This is a small plugin of our own (`DriveAccessPlugin.java`), so the general sign-in library is gone.
- **The website asks for a tap** on Today when Google wants one (about once an hour) instead of opening a window that browsers block.
- Changes go out after 5 seconds and when you leave the app; changes from the other device arrive within three minutes while the app is on screen. Reminders follow changes that came from the website.
- Settings shows which Google account sync uses.

### Changed in v2.4 (from v2.3)

**Smoother**

- Screens open on the data they last showed, then update; tab changes are immediate instead of a view transition. Everything you press answers at once.
- One set of springs for all movement (see "Look and motion"). Long entrances play once per app start. Celebrations play only for something you just completed.
- Pressing Back during an animation, or starting the next one, no longer waits for the first to finish.

**Today**

- The Today tab always opens today, and the day turns by itself at your day-start hour. Android's Back closes the hour view.
- An empty day offers to copy the day before or start from a template. For the next block, the Now card has "+15m" to start it later, or "Now" when its time has passed.
- Unfinished to-dos from the last seven days can be brought over together, with Undo. After 18:00 the unfinished rest of today can move to tomorrow.
- Sleep sits at the top until it is logged.

**Editing**

- A block's date can be changed, and "Shift the rest too" moves the later blocks by the same amount. Repeats never appear twice. Deletes and moves have Undo.
- Quick capture stays open for the next item and keeps a draft if you leave it.
- A logged meal's name, time and type can be edited. Habits with a count go up one per tap.
- Search keeps your words when you come back, and opens the item itself.

**Fixes**

- Switching to or from Calendar no longer draws the day card over the tab bar. 2.3 and older lifted the card into a layer of its own for the length of the switch; those layers are gone, and `e2e/layers.spec.ts` checks the frames in between.
- The app lock could ask again right after unlocking; it now locks only after 30 seconds away.
- If the app cannot start, it says so and offers Try again instead of a blank screen.

### Changed in v2.3 (from v2.2)

- **Automatic backup** in the Android app; see "Backup" below. 2.2 had none: its only automatic copy was Google Drive sync, which is
  off in any build made without `GOOGLE_WEB_CLIENT_ID`, as every build so far was.
- **Easy install.** Every merge publishes the APK at one fixed address; Settings shows when a newer one is out.
- **Sleep has a lock.** A saved night changes only after Unlock. It locks again with Done, on leaving the day and in the background.
- **"Morning intention" is now "Journal".** Only the name: entries are stored where they were (`intention` in the day's journal record).
- **Blocks have more room** between time and name, and "next" sits under the name. On very narrow screens or very large text the time goes above the name.
- **Today no longer lists habits and meals**; they have their own tabs. A day opened from the Calendar still shows both, because that is the only place to correct habits from before this week.

### Backup

| Copy | When | Holds | Protects against |
| --- | --- | --- | --- |
| **Documents/LogPlan** on the phone | after a change, on leaving the app, and at least once on every day the app is opened | records, settings, photos; the last 14 days | uninstalling, clearing the app's data, a mistake noticed days later. Not a lost or broken phone. |
| **Android's own backup** (Google account) | when Android decides, usually nightly on Wi-Fi and charging | records and settings, no photos | a lost phone. Needs backup and a screen lock turned on in the phone's settings; Android then encrypts it end to end, otherwise this copy is not made. |
| **Google Drive sync** | on every change, once set up (step 3 below) | records and photos, encrypted with your passphrase | a lost phone, and it keeps the laptop in step |

Settings → Backup shows the last success, and in red why a try failed; Today shows a notice when backups have failed for three days.
**To restore** after a reinstall: if Android brought its copy back, Today offers it with one tap. For the photos, or without that copy,
choose Settings → "Restore from backup files" and pick the newest dated file and the photo files in Documents/LogPlan. Restoring merges:
nothing newer on the phone is replaced, and doing it twice is harmless.

The files in Documents/LogPlan are plain JSON, so a forgotten passphrase can never lock you out. Android 11 and newer keep other apps
out of them unless you granted "All files access"; anyone holding the unlocked phone can open them. The sky's place, the sync key and
tokens are never in a backup.

### Changed in v2.2 (from v2.1)

- **Theme.** Back to the original navy and cyan with Space Grotesk, Inter and Space Mono. The amber supernova and all WebGL code are gone. The background is plain CSS: the background colour and nine 2 px stars, three of which twinkle.
- **Today.** The 24-hour ring is replaced by tonight's constellation (the ring is still there: Settings, "Night sky on Today"). A constellation has S stars and a day has N blocks; star k is lit when done/N is at least k/S, so the last star lights only when every block is done. The Now card and the eclipse focus timer are new. Sleep, the intention, to-dos and habit ticks are where they were.
- **Eclipse focus.** Focus on the Now card (or "Start focus timer" in a block) opens a full-screen timer: the moon crosses the sun over the real length (15, 25, 45 or 60 minutes, in Settings). Time is computed from the start timestamp, so it is right after the app was in the background. It does not silence notifications.
- **Meals.** The flipping header, plate groups and optional macros are new. Three optional fields were added to a meal: `groups`, `macros`, `calories`. Meals logged before 2.2 are untouched and show "0 of 4 groups". Calories are hidden unless "Show calories" is on.
- **Habits.** Orbs, week rows and the 12-week history sheet replace the list with the year heatmap. Habit data is unchanged.
- **Calendar.** Same content; the cells cascade in, finished days glow, today's ring breathes, and a day card rises before the full day opens.
- **Small surprises**, none of which block anything, and none of which run with reduced motion except as plain text: seven taps on the moon, a shooting star on meteor-shower dates, 11:11, a streak of exactly 42, the hours after midnight, and about one start in a hundred.
- **Settings.** Night sky on or off, the place the sky is computed for, focus length, Show calories, macro targets.
- v2.2 installs over v2.0 and v2.1 and keeps all data (`e2e/upgrade.spec.ts`). The service-worker handling from 2.1.2 is unchanged.

### The sky, and how exact it is

`src/lib/sky.ts` (about 120 lines, no dependency, no network) computes:

- **Moon phase** from the mean length of the lunar month. It can be off by up to about a day near new and full moon.
- **Sunrise and sunset** from the standard sunrise equation. Tested against published times for Bengaluru to within 5 minutes. Near the poles, on days when the sun does not rise or set, it says so instead of showing a time.
- **Tonight's constellation**: of eight bundled ones (Orion, Cassiopeia, Pegasus, Taurus, Ursa Major, Leo, Lyra, Cygnus), the one that stands highest at 21:00. Each is treated as one point in the sky, and the star positions on screen are a drawing, not a star chart. "Overhead 19:26" is when that point crosses the meridian.

Times are shown in the phone's own time zone. The place is Bengaluru unless you change it in Settings. "Device" asks the phone for its position once, rounds it to two decimals (about a kilometre) and stores it in this device's settings, which are not part of sync or backups.

### Changed in v2.1 (from v2.0)

The Journal, Insights and Plan tabs, the weekly review, study mode, the year orbit and the "Why this
works" notes are no longer in the interface. **Nothing was deleted:** journal text, mood, tags,
weekly reviews and study topics written in v2.0 stay in the database, in backups and in sync
(`tests/upgrade.test.ts` and `e2e/upgrade.spec.ts` check this).

### Look and motion

Navy background `#040A18`, one accent, cyan `#5CE1E6`, amber `#FFC46B` for what is on now, and supporting colours for the
categories. The accent is a single token: change `--accent` at the top of `src/styles.css` and
every tint and glow follows. `docs/palette-options.png` shows three cyan candidates on the real Today
screen (`npm run palette` redraws it).

Motion comes from six springs in `src/motion.ts`: touch, enter, screen, fling, leave and fade. The same
numbers are written into `src/styles.css` as `linear()` curves, and `tests/motion.test.ts` fails if the
two differ. The values are this app's own: Claude Duet, the model Hari named, publishes no description
of its motion, so "quick to answer, short, quiet, can be interrupted" is a reading of it and not a copy.
With reduced motion turned on, movement becomes a short fade.

`docs/perf-4x-throttle.json` has frame timings from desktop Chrome with the CPU slowed 4x. They show
what the animations cost to compute, not how a phone draws them, and one run differs from the next. Median slowest frame on the same
kind of test machine, four runs of 2.3 (which moves like 2.2) against six of 2.4: opening Calendar 83 to 58 ms, opening Meals 50 to
17 ms, opening the hour view 50 to 17 ms, completing a block 25 to 17 ms, changing day 150 to 92 ms. Changing day is still the heaviest.

### Accessibility

- Settings has **Motion** (follow phone / reduced / full), **Haptics** and **Large text**. Reduced motion replaces movement with instant changes or short fades: the stars do not twinkle, the sun on Meals does not travel, and the eclipse changes once a minute. The lights and the wave of the day strip do not play.
- Controls are at least 48 px, body text is 16 px, and nothing is smaller than 12 px. Layout is tested at 200% text and 400% zoom.
- Every control has a name; sheets trap focus and give it back; Escape and the Android back button close them; completions, undo and saves are announced to screen readers.
- Gestures always have a button: the check for swiping, Complete on the Now card, typed times for the sleep arc, a close button for the photo viewer.
- Meaning never rests on colour alone: done is a filled circle with a tick, the strip says its count and what comes next in words, a category's colour stands beside its name, and every picture has a text description.
- `npm run e2e` runs axe on every screen, sheet and overlay at phone and laptop size and fails on serious or critical findings. `tests/contrast.test.ts` checks every text colour on every surface (body 7:1, muted 5:1, accent 4.5:1). All surfaces are opaque. The only things brighter than the background are the nine 2 px stars, which can pass behind text that sits directly on the background.
- Two places where the approved mockup was changed for accessibility: the habit week cells are 48 px wide in their own row (the mockup had 30 px cells beside the name), and the habit orbs wrap onto more lines instead of scrolling sideways.
- Not tested: TalkBack on a real phone.

### Not verified

These were not checked, because they need a real phone or a real account:

- **Speed and smoothness on a phone.** All timings are from desktop Chrome. If a movement looks wrong in the Android WebView, Motion: Reduced replaces it.
- **Device location on Android.** The manifest now asks for approximate location, used only when you choose "Device" in Settings. The permission prompt was not seen on a phone. If it fails, the app says so and keeps the previous place.
- **TalkBack, the camera, haptics, real Google Drive sync, the app lock.**
- **The sky against a real sky.** The formulas are tested against published values for a few dates; the picture was not compared with the sky.

## Moving from v1 to v2

Your v1 data is never modified or deleted.

**If v2 installs over v1** (same signing key), v2 reads the v1 database on first launch, keeps a
backup copy, and converts everything. Settings shows what was moved.

**If Android refuses to install v2 over v1** ("App not installed" or a signature conflict), that is
because v1 builds were signed with a different, throwaway key each time. Do this instead:

1. In v1, open **Week → Data → Export backup** and keep the file (the GitHub Gist backup also works: download `logplan-backup.json`).
2. Uninstall v1, install v2.
3. In v2, open **Settings → Import backup** and choose that file.

From v2 on, every build is signed with one fixed key, so this is the last time.

What is converted: each hour row with text becomes a one-hour block (the old "12 AM" last row becomes
00:00 of the next day), to-dos keep their time and reminder, habits keep their ticks and reminder,
plus meals, the meal catalogue, countdowns and weekly reflections. Ticks that belonged to habits you
had deleted stay in the backup only. The GitHub token is not copied, and the Gist backup is no longer used.

## Develop

Requirements: Node 22+.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (migration, upgrade from v2.0, merge, crypto, dates, habits, sync, photos, search, contrast)
npm run build      # type-check and build to dist/
npm run e2e        # browser tests at phone and laptop size (needs Google Chrome)
npm run perf       # frame timings of the main animations under 4x CPU throttling
npm run palette    # redraws docs/palette-options.png
```

`npm run e2e` uses the installed Google Chrome. To use another Chromium, set `CHROME_PATH`.

Code map: `src/lib` is plain TypeScript with tests (`migrate`, `merge`, `sync`, `crypto`, `dates`,
`habits`, `notif`, `photos`, `search`, `day`, `phonecal`, `calsync`, `welcome`, `widget`, `sounds`, `cut`, `nova`, `hlc`, `db`). `src/ui` holds the screens. The native parts are in
`android/app/src/main/java/com/hari/logplan`, with their own tests (`scripts/gradle.sh testDebugUnitTest`). `e2e/phone.ts` plays the Android side in the browser tests. `legacy/v1` is the
old single-file app, kept for reference.

## The four things only you can do

### 1. Signing key (once)

```bash
./scripts/make-keystore.sh          # writes ~/logplan-release.keystore and prints the next steps
```

Keep the keystore file and its password somewhere safe (not in the repo). If you lose it, future
builds cannot update the installed app.

### 2. GitHub secrets and variable

In the repository: **Settings → Secrets and variables → Actions**.

Secrets:

| Name | Value |
| --- | --- |
| `LP_KEYSTORE_BASE64` | output of `base64 -w0 ~/logplan-release.keystore` |
| `LP_KEYSTORE_PASSWORD` | the keystore password |
| `LP_KEY_ALIAS` | `logplan` |
| `LP_KEY_PASSWORD` | the same password |

Optional variable (Variables tab): `GOOGLE_WEB_CLIENT_ID` = a web client ID to use in place of the one in
`src/syncctl.ts`, for a copy of the app with its own Google project. Client IDs are public values.

### 3. Google Drive sync (optional; the app works fully without it)

In [Google Cloud Console](https://console.cloud.google.com/):

1. Create a project. Search for **Google Drive API** and enable it.
2. **Google Auth platform → Get started**: app name, your email, audience **External**.
3. **Data Access → Add or remove scopes**: `https://www.googleapis.com/auth/drive.appdata` (Google lists it as non-sensitive).
4. **Branding**: home page `https://anarchaotic1.github.io/logplan-app/`, privacy policy `https://anarchaotic1.github.io/logplan-app/privacy.html`, terms `https://anarchaotic1.github.io/logplan-app/terms.html`, authorized domain `anarchaotic1.github.io`. Leave the logo empty: a logo needs a review by Google.
5. **Audience → Publish app**. While the app is in "Testing", Google ends every permission after 7 days.
6. **Clients → Create client → Web application**. Under *Authorized JavaScript origins* add the origin of the Pages address (`https://anarchaotic1.github.io`) and `http://localhost:5173` for development. Its client ID goes into `src/syncctl.ts`, or into the repository variable `GOOGLE_WEB_CLIENT_ID`, which wins. It is public; the client secret is not used anywhere.
7. **Create client → Android**. Package name `com.hari.logplan`, SHA-1 of the signing certificate (printed by the release build, step "The APK carries the fixed key"). Nothing to copy; it only has to exist in the same project.

How sync works: data goes to Drive's hidden *appDataFolder* (scope `drive.appdata`, the narrowest
available; the files do not appear in your Drive and other apps cannot read them). Everything is
encrypted before upload with AES-256-GCM. The key is derived from your passphrase with
PBKDF2-HMAC-SHA256, 600,000 iterations, and a random 16-byte salt. On Android the key is kept in the
Android Keystore; in the browser it is a non-extractable key. Records merge one by one, the latest
edit wins, and deletes sync too. Files are split by month so a sync only moves what changed.

**If you forget the passphrase and lose the recovery key, the copy in Drive cannot be recovered by
anyone.** The data on your devices is not affected; you can disconnect, and set sync up again.

Meal photos are downscaled to 1280 px when added and sync too, each as its own encrypted file, a few
per sync. Uploading stops once a device holds more than 500 MB of photos; Settings shows how much
space photos use. Not synced: settings.

### 4. GitHub Pages (laptop version)

**Settings → Pages → Build and deployment → Source: GitHub Actions.** The `Deploy laptop version`
workflow publishes `main`. Open the URL in Chrome or Edge and choose **Install** to get an app window.
It works offline after the first visit.

## Build the Android app

**On GitHub (no local setup):** push to `main`, `v2-rebuild` or `v2-redesign`, or run the *Test and build* workflow by
hand. It runs the tests and builds a signed release APK. A push to `main` or `v2-redesign` also publishes it as a
release with the fixed download address below; every run keeps it as the artifact `logplan-release-apk`. The version code is `200000 + run number`, so each build is newer than the last.

**Locally:** needs JDK 21 and the Android SDK (Android Studio installs both).

```bash
# once: android/keystore.properties (git-ignored)
#   storeFile=/home/you/logplan-release.keystore
#   storePassword=…
#   keyAlias=logplan
#   keyPassword=…
npm run android:apk       # → android/app/build/outputs/apk/release/app-release.apk
```

The build refuses to make a release APK without the fixed key, because an APK signed with any other
key cannot update the installed app.

After changing the icon source in `scripts/make-assets.mjs`, run `npm run assets`.

## Android notes

- **Notifications:** Android 13+ asks for permission the first time you set a reminder. Reminders are
  scheduled 30 days ahead and topped up whenever the app opens; if the app is not opened for 30 days,
  one notice says so. On Android 12+, on-time delivery needs the "Alarms & reminders" setting; Settings
  in the app shows a button when it is off. Without it reminders still arrive, possibly a few minutes late.
- **App lock:** Settings → Privacy uses the fingerprint or the screen lock.
- **Back button:** closes a photo, the timer's full screen, the hour view, the look back on a week, an opened meal, a sheet or an opened calendar day, then returns to Today, then leaves the app.
- **Location:** approximate location is requested only if you choose "Device" for the sky in Settings.
- **Photos:** camera and gallery use the system picker, so the app needs no camera or storage permission.
- **Calendars:** `READ_CALENDAR` is asked for only when calendars are turned on. Without it everything else works.
- **Widgets:** each one is a picture drawn with the app's own fonts (`widget/Art.java`), with clear buttons on top. Only the timer of the Day dial is a live view of Android, in Android's font. They are redrawn at the next block (to the minute if "Alarms & reminders" is allowed, otherwise Android may take some minutes), every 15 minutes while the phone is awake (the sun moves in steps), at the start of a new day, after a restart, an update, and a change of the clock or time zone. A block ticked on a widget has its reminder taken off at once; the backup, sync and new reminders follow when the app opens. After 13 days without opening the app they ask you to open it.
- **Fonts in the widgets:** Space Grotesk and Inter, both under the SIL Open Font License, as on every screen of the app.
- **Portrait only** on the phone. The laptop version is the web build.
- Built with Capacitor 8 (min Android 7.0, API 24).

## Known limits

- Sync has no server-side locking. If two devices upload the same month at the same instant, the next sync on either device repairs it (covered by a test).
- Deletes are remembered for 180 days. A device that stays offline longer than that could bring a deleted item back.
- The week starts on Monday.
- Performance figures in `docs/perf-4x-throttle.json` come from desktop Chrome with the CPU slowed 4x, not from a phone.

## Installing and updating on the phone

The newest APK is always at
**https://github.com/anarchaotic1/logplan-app/releases/latest/download/logplan.apk** (no sign-in; the file is public, like this repository).

1. Open that address on the phone, then open the downloaded file. The first time, Android asks to allow installs from the browser.
2. Tap **Update**. Never uninstall first: updating keeps the data.
3. Settings, at the bottom, must show the new version. From then on it says there when a newer one is ready.
