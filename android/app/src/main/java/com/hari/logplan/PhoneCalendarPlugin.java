package com.hari.logplan;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.database.ContentObserver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.CalendarContract;
import android.provider.CalendarContract.Calendars;
import android.provider.CalendarContract.Instances;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.Locale;

/**
 * The calendars that are already on the phone (Google, Outlook, Samsung and others), to read and nothing else: the app has no permission to
 * write to them, and this class holds no way to do so. Android works out the repeats (CalendarContract.Instances).
 */
@CapacitorPlugin(name = "PhoneCalendar", permissions = { @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR }) })
public class PhoneCalendarPlugin extends Plugin {

    private ContentObserver watcher;

    private boolean allowed() {
        return getPermissionState("calendar") == PermissionState.GRANTED;
    }

    @Override
    public void load() {
        watch();
    }

    /** Tells the app when anything in the calendars changes while it is open. */
    private synchronized void watch() {
        if (watcher != null || !allowed()) return;
        ContentObserver o = new ContentObserver(new Handler(Looper.getMainLooper())) {
            @Override
            public void onChange(boolean self) {
                notifyListeners("changed", new JSObject());
            }
        };
        try {
            getContext().getContentResolver().registerContentObserver(CalendarContract.CONTENT_URI, true, o);
            watcher = o;
        } catch (RuntimeException e) {
            // Then the events are read again when the app comes back to the front.
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (watcher != null) getContext().getContentResolver().unregisterContentObserver(watcher);
        watcher = null;
    }

    @PluginMethod
    public void access(PluginCall call) {
        watch();
        call.resolve(new JSObject().put("calendar", getPermissionState("calendar").toString()));
    }

    /** Android's own question. It asks at most twice; after that the answer is "denied" without a question. */
    @PluginMethod
    public void ask(PluginCall call) {
        if (allowed()) access(call);
        else requestPermissionForAlias("calendar", call, "answered");
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        if (call != null) access(call);
    }

    @PluginMethod
    public void calendars(PluginCall call) {
        if (!allowed()) {
            call.reject("The calendars are closed.", "CLOSED");
            return;
        }
        JSArray out = new JSArray();
        String[] want = { Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.ACCOUNT_NAME, Calendars.ACCOUNT_TYPE, Calendars.CALENDAR_COLOR, Calendars.VISIBLE, Calendars.OWNER_ACCOUNT };
        try (Cursor c = resolver().query(Calendars.CONTENT_URI, want, null, null, Calendars.ACCOUNT_NAME + ", " + Calendars.IS_PRIMARY + " DESC, " + Calendars.CALENDAR_DISPLAY_NAME)) {
            while (c != null && c.moveToNext()) {
                String account = text(c, 2), local = CalendarContract.ACCOUNT_TYPE_LOCAL.equals(c.getString(3)) ? "On this phone" : account;
                out.put(
                    new JSObject()
                        .put("id", c.getString(0))
                        .put("name", text(c, 1).isEmpty() ? account : text(c, 1))
                        .put("account", local)
                        .put("color", String.format(Locale.US, "#%06X", c.getInt(4) & 0xFFFFFF))
                        .put("shown", c.getInt(5) != 0)
                        .put("owner", text(c, 6))
                );
            }
        } catch (RuntimeException e) {
            call.reject("The calendars could not be read.", "FAILED", e);
            return;
        }
        call.resolve(new JSObject().put("calendars", out));
    }

    /** Every occurrence between two moments, without those that were cancelled or that the person declined. */
    @PluginMethod
    public void events(PluginCall call) {
        Long from = call.getLong("from"), to = call.getLong("to");
        if (from == null || to == null || to < from) {
            call.reject("Two moments are needed.");
            return;
        }
        if (!allowed()) {
            call.reject("The calendars are closed.", "CLOSED");
            return;
        }
        Uri.Builder uri = Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(uri, from);
        ContentUris.appendId(uri, to);
        String[] want = {
            Instances.EVENT_ID, Instances.ORIGINAL_ID, Instances.ORIGINAL_INSTANCE_TIME, Instances.RRULE, Instances.RDATE, Instances.CALENDAR_ID, Instances.TITLE,
            Instances.EVENT_LOCATION, Instances.BEGIN, Instances.END, Instances.ALL_DAY, Instances.START_DAY, Instances.END_DAY, Instances.AVAILABILITY,
            Instances.STATUS, Instances.SELF_ATTENDEE_STATUS
        };
        JSArray out = new JSArray();
        try (Cursor c = resolver().query(uri.build(), want, null, null, Instances.BEGIN)) {
            while (c != null && c.moveToNext()) {
                if (!c.isNull(14) && c.getInt(14) == Instances.STATUS_CANCELED) continue;
                if (c.getInt(15) == CalendarContract.Attendees.ATTENDEE_STATUS_DECLINED) continue;
                JSObject e = new JSObject()
                    .put("id", c.getString(0))
                    .put("repeats", !text(c, 3).isEmpty() || !text(c, 4).isEmpty())
                    .put("yearly", text(c, 3).toUpperCase(Locale.US).contains("FREQ=YEARLY"))
                    .put("cal", c.getString(5))
                    .put("title", text(c, 6))
                    .put("place", text(c, 7))
                    .put("begin", c.getLong(8))
                    .put("end", c.getLong(9))
                    .put("allDay", c.getInt(10) != 0)
                    .put("startDay", c.getInt(11))
                    .put("endDay", c.getInt(12))
                    .put("free", c.getInt(13) == Instances.AVAILABILITY_FREE);
                // One occurrence that was changed is an event of its own; these two lead back to the one it belongs to.
                if (!text(c, 1).isEmpty()) e.put("from", c.getString(1));
                if (!c.isNull(2) && c.getLong(2) > 0) e.put("planned", c.getLong(2));
                out.put(e);
            }
        } catch (RuntimeException e) {
            call.reject("The events could not be read.", "FAILED", e);
            return;
        }
        call.resolve(new JSObject().put("events", out));
    }

    /** Shows one event in the person's own calendar app. */
    @PluginMethod
    public void open(PluginCall call) {
        try {
            long id = Long.parseLong(call.getString("id", ""));
            Intent view = new Intent(Intent.ACTION_VIEW, ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id))
                .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, call.getLong("begin", 0L))
                .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, call.getLong("end", 0L));
            getActivity().startActivity(view);
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("No calendar app opened it.", "NONE", e);
        }
    }

    /** Android's page for this app, where a refused permission can be changed. */
    @PluginMethod
    public void settings(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null)));
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("The settings did not open.", "NONE", e);
        }
    }

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }

    private static String text(Cursor c, int i) {
        String s = c.getString(i);
        return s == null ? "" : s;
    }
}
