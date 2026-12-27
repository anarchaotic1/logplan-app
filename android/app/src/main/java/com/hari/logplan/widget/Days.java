package com.hari.logplan.widget;

import java.util.Calendar;
import java.util.Locale;

/** Dates as whole numbers of days since 1970, and times as minutes, the way the app counts them (src/lib/dates.ts). No Android in here. */
final class Days {

    private static final String[] DOW = { "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun" };
    private static final String[] MONTHS = { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" };

    private Days() {}

    static int of(int y, int m, int d) {
        int a = m <= 2 ? y - 1 : y, era = Math.floorDiv(a, 400), yoe = a - era * 400, doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
        return era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
    }

    /** Year, month and day of a day number. */
    static int[] parts(int day) {
        int z = day + 719468, era = Math.floorDiv(z, 146097), doe = z - era * 146097, yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        int doy = doe - (365 * yoe + yoe / 4 - yoe / 100), mp = (5 * doy + 2) / 153, m = mp < 10 ? mp + 3 : mp - 9;
        return new int[] { yoe + era * 400 + (m <= 2 ? 1 : 0), m, doy - (153 * mp + 2) / 5 + 1 };
    }

    static int parse(String iso) {
        return of(Integer.parseInt(iso.substring(0, 4)), Integer.parseInt(iso.substring(5, 7)), Integer.parseInt(iso.substring(8, 10)));
    }

    static String iso(int day) {
        int[] p = parts(day);
        return String.format(Locale.US, "%04d-%02d-%02d", p[0], p[1], p[2]);
    }

    /** 0 = Monday … 6 = Sunday. */
    static int dow(int day) {
        return Math.floorMod(day + 3, 7);
    }

    /** "Sun 27 Dec" */
    static String label(int day) {
        int[] p = parts(day);
        return DOW[dow(day)] + " " + p[2] + " " + MONTHS[p[1] - 1];
    }

    static String hm(int min) {
        int m = Math.floorMod(min, 1440);
        return String.format(Locale.US, "%02d:%02d", m / 60, m % 60);
    }

    /** The day a moment belongs to when the person's day starts at `startHour`, and the minute of that day (past 1440 after midnight). */
    static int[] at(long ms, int startHour) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(ms);
        int h = c.get(Calendar.HOUR_OF_DAY), day = of(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
        int min = h * 60 + c.get(Calendar.MINUTE);
        return h < startHour ? new int[] { day - 1, min + 1440 } : new int[] { day, min };
    }

    /** The moment of a minute of a day. `min` may be past 1440. */
    static long moment(int day, int min) {
        int[] p = parts(day);
        Calendar c = Calendar.getInstance();
        c.clear();
        c.set(p[0], p[1] - 1, p[2], 0, 0, 0);
        c.set(Calendar.MINUTE, min);
        return c.getTimeInMillis();
    }
}
