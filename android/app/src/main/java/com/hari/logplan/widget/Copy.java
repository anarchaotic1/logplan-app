package com.hari.logplan.widget;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The app's copy of the coming days (src/lib/widget.ts) with the ticks on top that the app has not taken in yet, and the few questions the
 * widgets ask of it. The rules are those of the app: src/lib/day.ts for the block of the moment, src/lib/habits.ts for days in a row.
 */
final class Copy {

    static final class Item {

        String id, title, cat;
        int start, dur;
        boolean done;
    }

    static final class Day {

        int day, rise = 360, set = 1080;
        final List<Item> items = new ArrayList<>();
    }

    static final class Habit {

        String id, name, kind;
        int count, since;
        final boolean[] rest = new boolean[7];
        final Map<Integer, Integer> values = new HashMap<>();

        int value(int day) {
            Integer v = values.get(day);
            return v == null ? 0 : v;
        }

        /** What a full day is: 1, or the daily count. */
        int full() {
            return kind.equals("count") ? Math.max(1, count) : 1;
        }

        boolean done(int day) {
            return value(day) >= full();
        }

        /** The value after one tap. */
        int tap(int day) {
            return done(day) ? 0 : kind.equals("count") ? value(day) + 1 : 1;
        }

        String unit() {
            return kind.equals("weekly") ? "week" : "day";
        }

        /** Days in a row; one missed day does not end them, two do. For a weekly habit: weeks in a row that met the target. */
        int streak(int today) {
            if (kind.equals("weekly")) return weeks(today);
            int streak = 0, misses = 0, d = today;
            if (!done(d)) d--;
            for (int guard = 0; guard < 3700 && d >= since; guard++, d--) {
                if (rest[Days.dow(d)]) continue;
                if (done(d)) {
                    streak++;
                    misses = 0;
                } else if (++misses >= 2) break;
            }
            return streak;
        }

        private int inWeek(int monday) {
            int n = 0;
            for (int i = 0; i < 7; i++) if (value(monday + i) > 0) n++;
            return n;
        }

        private int weeks(int today) {
            int need = Math.max(1, count), week = today - Days.dow(today), first = since - Days.dow(since), streak = inWeek(week) >= need ? 1 : 0;
            for (week -= 7; week >= first && inWeek(week) >= need; week -= 7) streak++;
            return streak;
        }
    }

    int startHour;
    String look = "dark";
    boolean space, locked;
    final Map<Integer, Day> days = new HashMap<>();
    final List<Habit> habits = new ArrayList<>();

    static Copy read(String json, JSONArray ticks) throws JSONException {
        JSONObject o = new JSONObject(json);
        Copy c = new Copy();
        c.startHour = o.optInt("startHour");
        c.look = o.optString("look", "dark");
        c.space = o.optBoolean("space");
        c.locked = o.optBoolean("locked");
        JSONArray ds = o.getJSONArray("days");
        for (int i = 0; i < ds.length(); i++) {
            JSONObject d = ds.getJSONObject(i);
            Day day = new Day();
            day.day = Days.parse(d.getString("d"));
            JSONArray sun = d.optJSONArray("sun");
            if (sun != null) {
                day.rise = sun.getInt(0);
                day.set = sun.getInt(1);
            }
            JSONArray bs = d.getJSONArray("b");
            for (int k = 0; k < bs.length(); k++) {
                JSONObject b = bs.getJSONObject(k);
                Item it = new Item();
                it.id = b.getString("i");
                it.title = b.getString("t");
                it.cat = b.optString("c");
                it.start = b.getInt("s");
                it.dur = b.getInt("l");
                it.done = b.optInt("d") != 0;
                day.items.add(it);
            }
            c.days.put(day.day, day);
        }
        JSONArray hs = o.getJSONArray("habits");
        for (int i = 0; i < hs.length(); i++) {
            JSONObject h = hs.getJSONObject(i);
            Habit x = new Habit();
            x.id = h.getString("i");
            x.name = h.getString("n");
            x.kind = h.getString("k");
            x.count = h.getInt("c");
            x.since = Days.parse(h.getString("since"));
            JSONArray rest = h.getJSONArray("rest"), v = h.getJSONArray("v");
            for (int k = 0; k < rest.length(); k++) x.rest[rest.getInt(k)] = true;
            int from = Days.parse(h.getString("from"));
            for (int k = 0; k < v.length(); k++) if (v.getInt(k) != 0) x.values.put(from + k, v.getInt(k));
            c.habits.add(x);
        }
        for (int i = 0; ticks != null && i < ticks.length(); i++) {
            JSONObject t = ticks.getJSONObject(i);
            String id = t.getString("id");
            int day = Days.parse(t.getString("date")), to = t.getInt("to");
            if (t.getString("kind").equals("habit")) {
                Habit h = c.habit(id);
                if (h != null) h.values.put(day, to);
            } else {
                Item it = c.item(day, id);
                if (it != null) it.done = to > 0;
            }
        }
        return c;
    }

    Item item(int day, String id) {
        Day d = days.get(day);
        if (d != null) for (Item i : d.items) if (i.id.equals(id)) return i;
        return null;
    }

    Habit habit(String id) {
        for (Habit h : habits) if (h.id.equals(id)) return h;
        return null;
    }

    /** Minutes of the person's own day: times before it starts belong to the night after it. */
    int at(int min) {
        return min < startHour * 60 ? min + 1440 : min;
    }

    /** The block of the moment: the one that is on or comes next, else the first one that is still open. */
    Item current(Day d, int now) {
        Item next = null, first = null;
        for (Item i : d.items) {
            if (i.done) continue;
            if (first == null || at(i.start) < at(first.start)) first = i;
            if (at(i.start) + i.dur > now && (next == null || at(i.start) < at(next.start))) next = i;
        }
        return next != null ? next : first;
    }

    static int doneCount(Day d) {
        int n = 0;
        for (Item i : d.items) if (i.done) n++;
        return n;
    }

    /** The next moment at which a widget has to look different, in minutes of the day; at the latest when the next day starts. */
    int nextChange(Day d, int now) {
        int next = 1440 + startHour * 60;
        if (d == null) return next;
        for (Item i : d.items) {
            if (i.done) continue;
            int a = at(i.start), b = a + i.dur;
            if (a > now) next = Math.min(next, a);
            if (b > now) next = Math.min(next, b);
        }
        if (look.equals("sunset")) for (int s : new int[] { d.rise, d.set }) if (at(s) > now) next = Math.min(next, at(s));
        return next;
    }

    boolean lightAt(Day d, int now, boolean phoneLight) {
        switch (look) {
            case "light":
                return true;
            case "phone":
                return phoneLight;
            case "sunset":
                int m = now % 1440;
                return d != null && m >= d.rise && m < d.set;
            default:
                return false;
        }
    }
}
