package com.hari.logplan.widget;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** The widgets count days in a row and choose the block of the moment themselves. tests/widget-cases.json holds what the app says about the same
 *  days (tests/widget.test.ts checks the app against the same file), so the two can never drift apart. */
public class CopyTest {

    private static JSONObject cases() throws Exception {
        Path p = Paths.get("tests/widget-cases.json");
        for (String up = "../"; !Files.exists(p); up += "../") p = Paths.get(up + "tests/widget-cases.json");
        return new JSONObject(new String(Files.readAllBytes(p), StandardCharsets.UTF_8));
    }

    private static JSONArray tick(String kind, String id, String date, int to) throws Exception {
        return new JSONArray().put(new JSONObject().put("kind", kind).put("id", id).put("date", date).put("to", to));
    }

    @Test
    public void saysTheSameAsTheApp() throws Exception {
        JSONArray all = cases().getJSONArray("cases");
        assertTrue(all.length() > 20);
        for (int i = 0; i < all.length(); i++) {
            JSONObject o = all.getJSONObject(i);
            String json = o.getJSONObject("copy").toString(), today = o.getString("today");
            Copy c = Copy.read(json, null);
            int day = Days.parse(today);
            JSONArray now = o.getJSONArray("now"), streaks = o.getJSONArray("streaks");
            for (int k = 0; k < now.length(); k++) {
                int min = now.getJSONObject(k).getInt("min");
                Copy.Item it = c.current(c.days.get(day), c.at(min));
                assertEquals("case " + i + " at " + min, now.getJSONObject(k).isNull("current") ? null : now.getJSONObject(k).getString("current"), it == null ? null : it.id);
            }
            for (int k = 0; k < streaks.length(); k++) {
                JSONObject s = streaks.getJSONObject(k);
                Copy.Habit h = c.habits.get(k);
                String at = "case " + i + ", habit " + k;
                assertEquals(at, s.getInt("today"), h.streak(day));
                assertEquals(at + " the day after", s.getInt("tomorrow"), h.streak(day + 1));
                assertEquals(at + " tapped", s.getInt("tap"), h.tap(day));
                Copy then = Copy.read(json, tick("habit", h.id, today, h.tap(day)));
                assertEquals(at + " after the tap", s.getInt("afterTap"), then.habits.get(k).streak(day));
            }
        }
    }

    @Test
    public void ticksLieOnTopOfTheCopy() throws Exception {
        String json = "{\"startHour\":0,\"days\":[{\"d\":\"2026-12-27\",\"b\":[{\"i\":\"a\",\"t\":\"Run\",\"s\":420,\"l\":30,\"d\":0},{\"i\":\"b\",\"t\":\"Read\",\"s\":600,\"l\":60,\"d\":0}]}],\"habits\":[]}";
        int day = Days.parse("2026-12-27");
        Copy c = Copy.read(json, tick("block", "a", "2026-12-27", 1));
        assertTrue(c.item(day, "a").done);
        assertEquals("b", c.current(c.days.get(day), 430).id);
        assertEquals(600, c.nextChange(c.days.get(day), 430));
        assertEquals(660, c.nextChange(c.days.get(day), 600));
        assertEquals(1440, c.nextChange(c.days.get(day), 700));
        assertEquals("a tick on something that is gone", 2, Copy.read(json, tick("block", "gone", "2026-12-27", 1)).days.get(day).items.size());
        assertNull(c.item(day + 1, "a"));
    }

    @Test
    public void aDayCanStartLate() throws Exception {
        TimeZone was = TimeZone.getDefault();
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("Asia/Kolkata"));
            int day = Days.parse("2026-12-27");
            long night = Days.moment(day + 1, 90); // 01:30 on the 28th
            assertEquals(day, Days.at(night, 4)[0]);
            assertEquals(1530, Days.at(night, 4)[1]);
            assertEquals(day + 1, Days.at(night, 0)[0]);
            assertEquals(night, Days.moment(day, 1530));
            // the hour that is skipped in spring
            TimeZone.setDefault(TimeZone.getTimeZone("Europe/Berlin"));
            int spring = Days.parse("2027-03-28");
            assertEquals(23 * 3600000L, Days.moment(spring + 1, 0) - Days.moment(spring, 0));
            assertEquals(600, Days.at(Days.moment(spring, 600), 0)[1]);
        } finally {
            TimeZone.setDefault(was);
        }
    }

    @Test
    public void datesAreRight() {
        assertEquals(0, Days.parse("1970-01-01"));
        assertEquals("2026-12-27", Days.iso(Days.parse("2026-12-27")));
        assertEquals("2028-02-29", Days.iso(Days.parse("2028-02-28") + 1));
        assertEquals("Sun 27 Dec", Days.label(Days.parse("2026-12-27")));
        assertEquals("00:30", Days.hm(1470));
        for (int d = Days.parse("2024-01-01"); d < Days.parse("2030-01-01"); d++) assertEquals(d, Days.parse(Days.iso(d)));
    }

    @Test
    public void lightAndDark() throws Exception {
        JSONObject o = new JSONObject("{\"days\":[{\"d\":\"2026-12-27\",\"sun\":[400,1080],\"b\":[]}],\"habits\":[]}");
        Copy c = Copy.read(o.put("look", "sunset").toString(), null);
        Copy.Day d = c.days.get(Days.parse("2026-12-27"));
        assertFalse(c.lightAt(d, 399, true));
        assertTrue(c.lightAt(d, 400, false));
        assertFalse(c.lightAt(d, 1080, true));
        assertEquals(1080, c.nextChange(d, 400));
        assertTrue(Copy.read(o.put("look", "phone").toString(), null).lightAt(d, 0, true));
        assertFalse(Copy.read(o.put("look", "dark").toString(), null).lightAt(d, 600, true));
    }
}
