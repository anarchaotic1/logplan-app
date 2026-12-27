package com.hari.logplan.widget;

import android.content.Context;
import android.util.AtomicFile;
import android.util.Log;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The two files behind the widgets: the app's copy of the coming days, and the ticks the app has not taken in yet. Both are written whole,
 * beside the old file, and then swapped in, so that a phone that stops in between keeps the old one.
 * The copy is left out of every backup. The ticks move along to a new phone, because until the app has them they exist nowhere else.
 */
public final class Store {

    private static final String TAG = "LogPlanWidgets";

    private Store() {}

    private static AtomicFile copyFile(Context c) {
        return new AtomicFile(new File(c.getNoBackupFilesDir(), "widget-copy.json"));
    }

    private static AtomicFile tickFile(Context c) {
        return new AtomicFile(new File(c.getFilesDir(), "widget-ticks.json"));
    }

    private static String read(AtomicFile f) {
        try {
            return new String(f.readFully(), StandardCharsets.UTF_8);
        } catch (FileNotFoundException e) {
            return null;
        } catch (IOException e) {
            Log.w(TAG, "read", e);
            return null;
        }
    }

    private static void write(AtomicFile f, String text) throws IOException {
        FileOutputStream out = f.startWrite();
        try {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            f.finishWrite(out);
        } catch (IOException e) {
            f.failWrite(out);
            throw e;
        }
    }

    public static synchronized JSONArray ticks(Context c) {
        String s = read(tickFile(c));
        try {
            return s == null ? new JSONArray() : new JSONArray(s);
        } catch (JSONException e) {
            Log.w(TAG, "ticks", e);
            return new JSONArray();
        }
    }

    /** A new copy from the app, and the names of the ticks that are in it. Ticks made since stay on the list. */
    public static synchronized void save(Context c, String copy, List<String> taken) throws IOException {
        write(copyFile(c), copy);
        if (taken.isEmpty()) return;
        JSONArray all = ticks(c), rest = new JSONArray();
        Set<String> gone = new HashSet<>(taken);
        for (int i = 0; i < all.length(); i++) {
            JSONObject t = all.optJSONObject(i);
            if (t != null && !gone.contains(t.optString("n"))) rest.put(t);
        }
        write(tickFile(c), rest.toString());
    }

    static synchronized void add(Context c, JSONObject tick) throws IOException {
        write(tickFile(c), ticks(c).put(tick).toString());
    }

    /** What the widgets show, or null before the app was opened for the first time. */
    static synchronized Copy load(Context c) {
        String s = read(copyFile(c));
        if (s == null) return null;
        try {
            return Copy.read(s, ticks(c));
        } catch (JSONException | RuntimeException e) {
            Log.w(TAG, "copy", e);
            return null;
        }
    }
}
