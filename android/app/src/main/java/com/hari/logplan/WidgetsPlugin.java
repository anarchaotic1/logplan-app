package com.hari.logplan;

import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.hari.logplan.widget.Store;
import com.hari.logplan.widget.Widgets;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;

/** Between the app and its home screen widgets: the copy they draw from, the ticks made on them, and what was tapped to open the app. */
@CapacitorPlugin(name = "Widgets")
public class WidgetsPlugin extends Plugin {

    /** Android started the screen again by itself, with the old intent. That is not a new tap. */
    static boolean restored;
    private String opened;

    @Override
    public void load() {
        if (!restored) take(getActivity().getIntent());
        Widgets.onTick(() -> notifyListeners("tick", new JSObject()));
    }

    @Override
    protected void handleOnDestroy() {
        Widgets.onTick(null);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (take(intent)) notifyListeners("open", new JSObject());
    }

    private boolean take(Intent i) {
        String what = i == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0 ? null : i.getStringExtra(Widgets.EXTRA_OPEN);
        if (what == null) return false;
        opened = what;
        i.removeExtra(Widgets.EXTRA_OPEN);
        return true;
    }

    @PluginMethod
    public void opened(PluginCall call) {
        JSObject r = new JSObject();
        if (opened != null) r.put("target", opened);
        opened = null;
        call.resolve(r);
    }

    @PluginMethod
    public void ticks(PluginCall call) {
        try {
            call.resolve(new JSObject().put("ticks", new JSArray(Store.ticks(getContext()).toString())));
        } catch (JSONException e) {
            call.reject("The ticks could not be read.", e);
        }
    }

    @PluginMethod
    public void save(PluginCall call) {
        String copy = call.getString("copy");
        if (copy == null) {
            call.reject("There is no copy.");
            return;
        }
        List<String> done = new ArrayList<>();
        JSArray names = call.getArray("done", new JSArray());
        for (int i = 0; i < names.length(); i++) done.add(names.optString(i));
        try {
            Store.save(getContext(), copy, done);
        } catch (IOException e) {
            call.reject("The copy for the widgets could not be written.", e);
            return;
        }
        Widgets.redraw(getContext(), null);
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject placed = new JSObject();
        for (int k = 0; k < Widgets.count(); k++) placed.put(Widgets.nameOf(k), Widgets.ids(getContext(), k).length);
        call.resolve(new JSObject().put("canPin", canPin()).put("placed", placed));
    }

    private boolean canPin() {
        return Build.VERSION.SDK_INT >= 26 && AppWidgetManager.getInstance(getContext()).isRequestPinAppWidgetSupported();
    }

    /** The home screen asks the person whether to add the widget. */
    @PluginMethod
    public void pin(PluginCall call) {
        int kind = Widgets.kindOf(call.getString("kind"));
        boolean asked = kind >= 0 && canPin() && AppWidgetManager.getInstance(getContext()).requestPinAppWidget(Widgets.component(getContext(), kind), null, null);
        call.resolve(new JSObject().put("asked", asked));
    }

    @PluginMethod
    public void preview(PluginCall call) {
        int kind = Widgets.kindOf(call.getString("kind")), width = Math.max(100, Math.min(420, call.getInt("width", 340)));
        if (kind < 0) {
            call.reject("There is no such widget.");
            return;
        }
        Bitmap b;
        try {
            b = Widgets.preview(getContext(), kind, width);
        } catch (RuntimeException e) {
            call.reject("The picture could not be drawn.", e);
            return;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.PNG, 100, out);
        call.resolve(new JSObject().put("image", "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)).put("width", width).put("height", Math.round((float) width * b.getHeight() / b.getWidth())));
    }
}
