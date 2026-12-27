package com.hari.logplan.widget;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.util.SizeF;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher;
import com.hari.logplan.MainActivity;
import com.hari.logplan.R;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * The four home screen widgets: Horizon, Day dial, Habits and Quick add. Each is a picture (Art.java) with clear buttons on top. Everything
 * runs one after the other on one background thread, so that a tick, a new copy from the app and a redraw never cross.
 */
public final class Widgets {

    private static final String TAG = "LogPlanWidgets";
    /** In the intent that opens the app: what was tapped. */
    public static final String EXTRA_OPEN = "logplan.open";
    /** How long a block that was just ticked still shows, so that the tick is seen and can be taken back. */
    private static final long HOLD = 3000;
    /** A tap that comes just as the next block takes its place was meant for the one before. */
    private static final long GUARD = 700;
    /** The sun moves on this often, while the phone is awake. */
    private static final int STEP = 15;

    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    private static final Handler LATER = new Handler(Looper.getMainLooper());
    private static String heldId;
    private static int heldDay;
    private static long heldUntil;
    /** Tells the open app that there is a new tick. */
    private static volatile Runnable listener;

    private Widgets() {}

    public static class Horizon extends Provider {}

    public static class Dial extends Provider {}

    public static class Habits extends Provider {}

    public static class Quick extends Provider {}

    private static final Class<?>[] KINDS = { Horizon.class, Dial.class, Habits.class, Quick.class };
    private static final String[] NAMES = { "horizon", "dial", "habits", "quick" };
    /** Used when a home screen does not say how large the widget is. */
    private static final float[][] SIZES = { { 340, 178 }, { 164, 178 }, { 340, 84 }, { 164, 84 } };

    public static int kindOf(String name) {
        for (int i = 0; i < NAMES.length; i++) if (NAMES[i].equals(name)) return i;
        return -1;
    }

    public static String nameOf(int kind) {
        return NAMES[kind];
    }

    public static int count() {
        return NAMES.length;
    }

    public static ComponentName component(Context c, int kind) {
        return new ComponentName(c, KINDS[kind]);
    }

    public static int[] ids(Context c, int kind) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(component(c, kind));
    }

    public static void onTick(Runnable r) {
        listener = r;
    }

    /** Android calls these when a widget is added, resized, due for a redraw, after a restart and after an update of the app. */
    public abstract static class Provider extends AppWidgetProvider {

        @Override
        public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
            redraw(c, goAsync());
        }

        @Override
        public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) {
            redraw(c, goAsync());
        }

        @Override
        public void onDisabled(Context c) {
            redraw(c, goAsync()); // so that the clock stops with the last widget
        }
    }

    /** The clock of the widgets: the next block, the sun, a new day, and the phone's own clock or time zone being changed. */
    public static class Clock extends BroadcastReceiver {

        @Override
        public void onReceive(Context c, Intent i) {
            redraw(c, goAsync());
        }
    }

    /** A tap on a block's circle or on a habit. */
    public static class Tap extends BroadcastReceiver {

        @Override
        public void onReceive(Context context, Intent i) {
            Context c = context.getApplicationContext();
            PendingResult done = goAsync();
            WORK.execute(() -> {
                try {
                    tapped(c, i.getStringExtra("kind"), i.getStringExtra("id"), i.getStringExtra("date"), i.getIntExtra("to", 0));
                } catch (Exception e) {
                    Log.w(TAG, "tap", e);
                }
                drawAll(c);
                done.finish();
                Runnable tell = listener;
                if (tell != null) tell.run();
            });
        }
    }

    /** Draws everything again, off the main thread. */
    public static void redraw(Context context, BroadcastReceiver.PendingResult done) {
        Context c = context.getApplicationContext();
        WORK.execute(() -> {
            drawAll(c);
            if (done != null) done.finish();
        });
    }

    /** `to` is what the widget showed as the result of this tap, so the same tap delivered twice changes nothing the second time. */
    private static void tapped(Context c, String kind, String id, String date, int to) throws Exception {
        Copy copy = Store.load(c);
        if (copy == null || copy.locked || kind == null || id == null || date == null) return;
        int day = Days.parse(date), was;
        JSONObject t = new JSONObject().put("n", UUID.randomUUID().toString()).put("at", System.currentTimeMillis()).put("kind", kind).put("id", id).put("date", date).put("to", to);
        if (kind.equals("habit")) {
            Copy.Habit h = copy.habit(id);
            if (h == null) return;
            was = h.value(day);
            if (to >= h.full()) quiet(c, "habit:" + id + ":" + date);
        } else {
            Copy.Item b = copy.item(day, id);
            if (b == null) return;
            if (heldId != null && !heldId.equals(id) && SystemClock.elapsedRealtime() < heldUntil + GUARD) return;
            was = b.done ? 1 : 0;
            t.put("title", b.title).put("start", b.start).put("dur", b.dur).put("cat", b.cat);
            if (to > 0) quiet(c, "block:" + id);
        }
        if (was == to) return;
        Store.add(c, t.put("was", was));
        if (kind.equals("block")) {
            heldId = to > 0 ? id : null;
            heldDay = day;
            heldUntil = SystemClock.elapsedRealtime() + HOLD;
            if (to > 0) LATER.postDelayed(() -> redraw(c, null), HOLD + 30);
        }
    }

    /** What was finished here needs no reminder any more. The app plans all of them again when it opens. The number is made as in src/lib/notif.ts. */
    private static void quiet(Context c, String key) {
        long n = Math.abs((long) key.hashCode()) % 2000000000L;
        int id = n == 0 ? 1 : (int) n;
        int flags = PendingIntent.FLAG_NO_CREATE | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        PendingIntent p = PendingIntent.getBroadcast(c, id, new Intent(c, TimedNotificationPublisher.class), flags);
        AlarmManager a = c.getSystemService(AlarmManager.class);
        if (p != null && a != null) a.cancel(p);
        NotificationManager m = c.getSystemService(NotificationManager.class);
        if (m != null) m.cancel(id);
    }

    private static boolean phoneLight(Context c) {
        return (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) != Configuration.UI_MODE_NIGHT_YES;
    }

    private static Art.Scene scene(Context c) {
        Art.Scene s = new Art.Scene();
        s.copy = Store.load(c);
        s.ms = System.currentTimeMillis();
        int[] at = Days.at(s.ms, s.copy == null ? 0 : s.copy.startHour);
        s.date = at[0];
        s.now = at[1];
        s.day = s.copy == null ? null : s.copy.days.get(s.date);
        s.phoneLight = phoneLight(c);
        if (heldId != null && SystemClock.elapsedRealtime() < heldUntil && s.copy != null && heldDay == s.date) s.held = s.copy.item(s.date, heldId);
        return s;
    }

    /** A picture of a widget as it looks now, for the app's own settings. */
    public static Bitmap preview(Context c, int kind, float width) {
        float h = kind == Art.HORIZON ? 178 : kind == Art.DIAL ? width : 84;
        return Art.draw(c, kind, scene(c), width, h, false);
    }

    private static void drawAll(Context c) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            Art.Scene s = scene(c);
            boolean any = false, sun = false;
            for (int kind = 0; kind < KINDS.length; kind++) for (int id : ids(c, kind)) {
                any = true;
                sun |= kind == Art.HORIZON || kind == Art.DIAL;
                try {
                    m.updateAppWidget(id, views(c, kind, s, m.getAppWidgetOptions(id)));
                } catch (RuntimeException e) {
                    Log.w(TAG, NAMES[kind], e); // one widget never keeps the others from being drawn
                }
            }
            wind(c, s, any, sun);
        } catch (RuntimeException e) {
            Log.w(TAG, "draw", e); // for example a home screen that is restarting; the next change draws again
        }
    }

    /** Sets the clock for the next moment that changes a widget. It never wakes a sleeping phone: what is due then happens when the screen comes on. */
    private static void wind(Context c, Art.Scene s, boolean any, boolean sun) {
        AlarmManager a = c.getSystemService(AlarmManager.class);
        PendingIntent p = PendingIntent.getBroadcast(c, 0, new Intent(c, Clock.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (a == null) return;
        if (!any) {
            a.cancel(p);
            return;
        }
        int next = s.copy == null ? 1440 : s.copy.nextChange(s.day, s.now);
        long at = Days.moment(s.date, next) + 500;
        if (sun) at = Math.min(at, s.ms + STEP * 60000L);
        if (s.held != null) at = Math.min(at, s.ms + HOLD);
        if (Build.VERSION.SDK_INT < 31 || a.canScheduleExactAlarms()) a.setExact(AlarmManager.RTC, at, p);
        else a.set(AlarmManager.RTC, at, p); // Android may take some minutes longer
    }

    /* ---------- one widget ---------- */

    private static RemoteViews views(Context c, int kind, Art.Scene s, Bundle o) {
        if (Build.VERSION.SDK_INT >= 31) {
            ArrayList<SizeF> sizes = o == null ? null : o.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> all = new HashMap<>();
                for (SizeF z : sizes) if (all.size() < 4) all.put(z, one(c, kind, s, z.getWidth(), z.getHeight()));
                return new RemoteViews(all);
            }
        }
        int minW = size(o, AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), maxW = size(o, AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH);
        int minH = size(o, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT), maxH = size(o, AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        RemoteViews tall = one(c, kind, s, minW > 0 ? minW : SIZES[kind][0], maxH > 0 ? maxH : SIZES[kind][1]);
        if (maxW <= minW || minH <= 0 || minH == maxH) return tall;
        return new RemoteViews(one(c, kind, s, maxW, minH), tall); // held sideways, held upright
    }

    private static int size(Bundle o, String key) {
        return o == null ? 0 : o.getInt(key);
    }

    private static final int[] TAPS = { R.id.tap1, R.id.tap2, R.id.tap3 };

    private static RemoteViews one(Context c, int kind, Art.Scene s, float w, float h) {
        w = Math.max(60, Math.min(900, w));
        h = Math.max(40, Math.min(700, h));
        RemoteViews v = new RemoteViews(c.getPackageName(), kind == Art.HORIZON ? R.layout.widget_horizon : kind == Art.DIAL ? R.layout.widget_dial : R.layout.widget_three);
        Bitmap art = Art.draw(c, kind, s, w, h, true);
        // "As the phone": both pictures go along, and the home screen itself picks one when the phone changes between light and dark.
        boolean both = Build.VERSION.SDK_INT >= 31 && s.copy != null && !s.copy.space && s.copy.look.equals("phone");
        int text = Art.textColor(s);
        if (both) {
            s.phoneLight = !s.phoneLight;
            Bitmap other = Art.draw(c, kind, s, w, h, true);
            int otherText = Art.textColor(s);
            s.phoneLight = !s.phoneLight;
            v.setIcon(R.id.art, "setImageIcon", Icon.createWithBitmap(s.phoneLight ? art : other), Icon.createWithBitmap(s.phoneLight ? other : art));
            if (kind == Art.DIAL) v.setColorInt(R.id.timer, "setTextColor", s.phoneLight ? text : otherText, s.phoneLight ? otherText : text);
        } else v.setImageViewBitmap(R.id.art, art);
        v.setContentDescription(R.id.art, words(s, kind));
        String date = Days.iso(s.date);

        if (kind == Art.HORIZON) {
            v.setOnClickPendingIntent(android.R.id.background, open(c, "today"));
            Copy.Item i = s.item();
            v.setViewVisibility(R.id.tap1, i == null ? View.GONE : View.VISIBLE);
            if (i != null) {
                v.setOnClickPendingIntent(R.id.tap1, tap(c, "block", i.id, date, i.done ? 0 : 1));
                v.setContentDescription(R.id.tap1, (i.done ? "Completed: " : "Complete: ") + i.title);
            }
        } else if (kind == Art.DIAL) {
            v.setOnClickPendingIntent(android.R.id.background, open(c, "today"));
            Copy.Item i = s.item();
            boolean run = s.running(i);
            v.setViewVisibility(R.id.timer, run ? View.VISIBLE : View.GONE);
            if (run) {
                // Android counts this down by itself, once a second, without the app.
                long left = Days.moment(s.date, s.copy.at(i.start) + i.dur) - s.ms;
                v.setChronometerCountDown(R.id.timer, true);
                v.setChronometer(R.id.timer, SystemClock.elapsedRealtime() + left, null, true);
                float d = c.getResources().getDisplayMetrics().density, z = Math.min(w, h) / 170;
                v.setTextViewTextSize(R.id.timer, TypedValue.COMPLEX_UNIT_DIP, (left >= 3600000 ? 22 : 25) * z);
                v.setViewPadding(R.id.timer, 0, 0, 0, Math.round(20 * z * d));
                if (!both) v.setTextColor(R.id.timer, text);
            } else v.setChronometer(R.id.timer, SystemClock.elapsedRealtime(), null, false);
        } else if (kind == Art.HABITS) {
            v.setOnClickPendingIntent(android.R.id.background, open(c, "habits"));
            List<Copy.Habit> hs = s.copy == null || s.copy.locked ? new ArrayList<>() : s.copy.habits;
            for (int i = 0; i < 3; i++) {
                boolean on = i < hs.size();
                v.setViewVisibility(TAPS[i], on ? View.VISIBLE : View.GONE);
                if (!on) continue;
                Copy.Habit b = hs.get(i);
                v.setOnClickPendingIntent(TAPS[i], tap(c, "habit", b.id, date, b.tap(s.date)));
                v.setContentDescription(TAPS[i], b.name + ", " + (b.done(s.date) ? "done today" : b.full() > 1 ? b.value(s.date) + " of " + b.full() + " today" : "not done today") + ", " + Art.days(b, s.date));
            }
        } else {
            String[] to = { "todo", "block", "meal" }, say = { "Add a to-do", "Add a block", "Add a meal" };
            for (int i = 0; i < 3; i++) {
                v.setOnClickPendingIntent(TAPS[i], open(c, to[i]));
                v.setContentDescription(TAPS[i], say[i]);
            }
        }
        return v;
    }

    /** What the picture says, for screen readers. */
    private static String words(Art.Scene s, int kind) {
        if (kind == Art.QUICK) return "Log/Plan, quick add";
        if (kind == Art.HABITS) return "Log/Plan, habits";
        String count = s.day == null || s.copy.locked || s.day.items.isEmpty() ? "" : Copy.doneCount(s.day) + " of " + s.day.items.size() + " blocks done. ";
        return Days.label(s.date) + ". " + count + s.title() + ". " + s.sub();
    }

    private static PendingIntent open(Context c, String what) {
        Intent i = new Intent(c, MainActivity.class).setAction("com.hari.logplan.OPEN").setData(Uri.parse("logplan-widget:open/" + what)).putExtra(EXTRA_OPEN, what).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent tap(Context c, String kind, String id, String date, int to) {
        Intent i = new Intent(c, Tap.class)
            .setData(new Uri.Builder().scheme("logplan-widget").opaquePart("tap/" + Uri.encode(kind + "/" + id + "/" + date + "/" + to)).build())
            .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
            .putExtra("kind", kind)
            .putExtra("id", id)
            .putExtra("date", date)
            .putExtra("to", to);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
