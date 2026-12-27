package com.hari.logplan.widget;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Build;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.TextUtils;
import androidx.core.content.res.ResourcesCompat;
import androidx.core.graphics.ColorUtils;
import androidx.core.graphics.PathParser;
import com.hari.logplan.R;
import java.util.Locale;

/**
 * Draws the widgets. An Android widget can hold only ready-made views, so each one is a picture in the size the home screen gives it, in the
 * fonts and colours of the app, with clear buttons on top (Widgets.java). All measures are in dp, as in the app's own styles.
 */
final class Art {

    static final int HORIZON = 0, DIAL = 1, HABITS = 2, QUICK = 3;

    /** The colours of one look, from src/styles.css and src/space/space.css. */
    private static final class Look {

        final int accent, bg, text, muted, ink, line, line2, track, warm, faint;
        final boolean light, space;

        Look(boolean light, boolean space, String... c) {
            this.light = light;
            this.space = space;
            int[] v = new int[c.length];
            for (int i = 0; i < v.length; i++) v[i] = Color.parseColor(c[i]);
            accent = v[0];
            bg = v[1];
            text = v[2];
            muted = v[3];
            ink = v[4];
            line = v[5];
            line2 = v[6];
            track = v[7];
            warm = v[8];
            faint = v[9];
        }
    }

    private static final Look DARK = new Look(false, false, "#5CE1E6", "#040A18", "#EAF0FF", "#98A8C6", "#040A18", "#1B2740", "#31426B", "#1FFFFFFF", "#FFC46B", "#C9D6F5");
    private static final Look LIGHT = new Look(true, false, "#2C52D0", "#FFFFFF", "#0A1733", "#4A5872", "#FFFFFF", "#DEE5EF", "#8291AB", "#1A0A1733", "#8F4F00", "#53617C");
    private static final Look SPACE = new Look(false, true, "#5CE1E6", "#05061A", "#F5F7FF", "#AEB8DA", "#04051A", "#343A7C", "#5058A0", "#33AAB4FF", "#FFC46B", "#C9D2FF");

    /** What a widget shows besides the copy itself. */
    static final class Scene {

        Copy copy;
        Copy.Day day;
        /** The day, the minute of it, and the moment. */
        int date, now;
        long ms;
        /** A block that was ticked a moment ago still shows, so that the tick is seen. */
        Copy.Item held;
        boolean phoneLight;

        Copy.Item item() {
            return held != null ? held : day == null || copy.locked ? null : copy.current(day, now);
        }

        boolean running(Copy.Item i) {
            return i != null && !i.done && copy.at(i.start) <= now && copy.at(i.start) + i.dur > now;
        }

        /** Its time has come: it is on, or late. Amber means this and nothing else, as in the app. */
        boolean due(Copy.Item i) {
            return i != null && !i.done && copy.at(i.start) <= now;
        }

        /** What stands where a block's name would, when there is none. */
        String title() {
            if (copy == null || day == null) return "Open Log/Plan";
            if (copy.locked) return "Locked";
            Copy.Item i = item();
            return i != null ? i.title : day.items.isEmpty() ? "Nothing planned yet" : "All blocks done";
        }

        String sub() {
            if (copy == null) return "Your day shows here after that";
            if (day == null) return "It has been a while. It loads your day.";
            if (copy.locked) return "Open Log/Plan to see your day";
            Copy.Item i = item();
            if (i == null) return day.items.isEmpty() ? "Tap to plan your day" : day.items.size() + " of " + day.items.size();
            if (i.done) return "Done";
            if (running(i)) return "Until " + Days.hm(i.start + i.dur);
            return (copy.at(i.start) + i.dur <= now ? "Was due at " : "At ") + Days.hm(i.start);
        }
    }

    private static Typeface head, regular, medium, semi;
    private static Bitmap nebula;

    private final Canvas c;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final TextPaint t = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private final Look k;
    private final float w, h, zoom;

    private Art(Canvas c, Look k, float w, float h, float zoom) {
        this.c = c;
        this.k = k;
        this.w = w;
        this.h = h;
        this.zoom = zoom;
    }

    /** One widget as a picture. `live` leaves out what a real view shows on top of it: the running timer of the dial. */
    static Bitmap draw(Context ctx, int kind, Scene s, float w, float h, boolean live) {
        if (head == null) {
            head = font(ctx, R.font.space_grotesk_600);
            regular = font(ctx, R.font.inter_400);
            medium = font(ctx, R.font.inter_500);
            semi = font(ctx, R.font.inter_600);
        }
        float d = ctx.getResources().getDisplayMetrics().density;
        // Android limits what the pictures of one widget may take together; a very large widget is drawn a little coarser.
        d = Math.min(d, (float) Math.sqrt(1600000 / Math.max(1f, w * h)));
        Bitmap b = Bitmap.createBitmap(Math.max(1, Math.round(w * d)), Math.max(1, Math.round(h * d)), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.scale(b.getWidth() / w, b.getHeight() / h);
        Look k = s.copy != null && s.copy.space ? SPACE : s.copy != null && s.copy.lightAt(s.day, s.now, s.phoneLight) ? LIGHT : DARK;
        Art a = new Art(c, k, w, h, Math.min(1.3f, Math.max(0.9f, ctx.getResources().getConfiguration().fontScale)));
        if (kind != DIAL) {
            float r = 24;
            if (Build.VERSION.SDK_INT >= 31) r = ctx.getResources().getDimension(android.R.dimen.system_app_widget_background_radius) / ctx.getResources().getDisplayMetrics().density;
            Path card = new Path();
            card.addRoundRect(new RectF(0, 0, w, h), r, r, Path.Direction.CW);
            c.save();
            c.clipPath(card);
            c.drawColor(k.bg);
            if (kind == HORIZON) a.horizon(ctx, s);
            else if (kind == HABITS) a.habits(s);
            else a.quick();
            c.restore();
            a.p.setStyle(Paint.Style.STROKE);
            a.p.setStrokeWidth(1);
            a.p.setColor(k.line);
            c.drawRoundRect(new RectF(0.5f, 0.5f, w - 0.5f, h - 0.5f), r - 0.5f, r - 0.5f, a.p);
        } else a.dial(s, live);
        return b;
    }

    static int textColor(Scene s) {
        return s.copy != null && s.copy.space ? SPACE.text : s.copy != null && s.copy.lightAt(s.day, s.now, s.phoneLight) ? LIGHT.text : DARK.text;
    }

    private static Typeface font(Context ctx, int id) {
        try {
            Typeface f = ResourcesCompat.getFont(ctx, id);
            if (f != null) return f;
        } catch (RuntimeException e) {
            // The phone's own font stands in.
        }
        return Typeface.create("sans-serif-medium", Typeface.NORMAL);
    }

    /* ---------- small tools ---------- */

    private void fill(int color) {
        p.setShader(null);
        p.setPathEffect(null);
        p.setStyle(Paint.Style.FILL);
        p.setColor(color);
    }

    private void stroke(int color, float width) {
        p.setShader(null);
        p.setPathEffect(null);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(width);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeJoin(Paint.Join.ROUND);
        p.setColor(color);
    }

    private static int mix(int a, int b, float part) {
        return ColorUtils.blendARGB(b, a, part);
    }

    private static int alpha(int color, float a) {
        return ColorUtils.setAlphaComponent(color, Math.round(255 * a));
    }

    private void type(Typeface f, float size, int color, Paint.Align align) {
        t.setTypeface(f);
        t.setTextSize(size * zoom);
        t.setColor(color);
        t.setTextAlign(align);
        t.setStrikeThruText(false);
        t.setFontFeatureSettings("'tnum'");
    }

    /** One line, cut with three dots where it would leave its room. */
    private void line(String s, float x, float y, float room) {
        c.drawText(TextUtils.ellipsize(s, t, room, TextUtils.TruncateAt.END).toString(), x, y, t);
    }

    private static Path path(String d) {
        return PathParser.createPathFromPathData(d);
    }

    /** The app's tick, for a circle of 28 around x, y. */
    private void mark(float x, float y, float size, int color) {
        c.save();
        c.translate(x - size / 2, y - size / 2);
        c.scale(size / 28, size / 28);
        stroke(color, 2.77f);
        c.drawPath(path("M7.63 15.35L10.93 18.72L20.44 9.21"), p);
        c.restore();
    }

    /* ---------- Horizon ---------- */

    private static final float[][] SKY_LIGHT = { { 0, 0x93A9DA, 0xDCE3F4 }, { 330, 0x93A9DA, 0xDCE3F4 }, { 405, 0xBBD0F0, 0xFFDCC0 }, { 510, 0xB4D6F4, 0xEAF4FB }, { 960, 0xB4D6F4, 0xEAF4FB }, { 1060, 0xB9C3EC, 0xFFCFA8 }, { 1110, 0xA9A6DC, 0xF6C9C4 }, { 1180, 0x93A9DA, 0xDCE3F4 }, { 1440, 0x93A9DA, 0xDCE3F4 } };
    private static final float[][] SKY_DARK = { { 0, 0x050C20, 0x0C1A3C }, { 330, 0x050C20, 0x0C1A3C }, { 405, 0x141B48, 0x5B3350 }, { 510, 0x071A3C, 0x123A63 }, { 960, 0x071A3C, 0x123A63 }, { 1060, 0x1A1A4C, 0x7A3F45 }, { 1110, 0x1B1444, 0x53284C }, { 1180, 0x050C20, 0x0C1A3C }, { 1440, 0x050C20, 0x0C1A3C } };

    /** The colours of the sky up high and near the ground, as in src/lib/horizon.ts. */
    static int[] sky(boolean light, int min, int rise, int set) {
        float[][] stops = light ? SKY_LIGHT : SKY_DARK;
        float r = 399, s = 1081, m = min < rise ? (float) min / rise * r : min < set ? r + (float) (min - rise) / (set - rise) * (s - r) : s + (float) (min - set) / (1440 - set) * (1440 - s);
        int i = 1;
        while (i < stops.length - 1 && stops[i][0] < m) i++;
        float part = (m - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
        return new int[] { 0xFF000000 | mix((int) stops[i][1], (int) stops[i - 1][1], part), 0xFF000000 | mix((int) stops[i][2], (int) stops[i - 1][2], part) };
    }

    private void horizon(Context ctx, Scene s) {
        Copy.Day d = s.day;
        boolean open = d != null && !s.copy.locked;
        float drop = h - 178, base = 100 + drop, rise = Math.max(18, Math.min(70 + drop, w * 0.42f)), wide = w / 340;
        int[] sky = sky(k.light, Math.floorMod(s.now, 1440), d == null ? 360 : d.rise, d == null ? 1080 : d.set);
        // The path of the day: from 06:30 to 22:30, and wider when blocks lie outside it.
        int from = 390, to = 1350;
        if (open) for (Copy.Item i : d.items) {
            from = Math.min(from, s.copy.at(i.start) - 20);
            to = Math.max(to, s.copy.at(i.start) + Math.min(i.dur, 30));
        }
        float nowPart = part(s.now, from, to), x = ax(nowPart), y = ay(nowPart, base, rise);

        if (k.space) {
            if (nebula == null) nebula = BitmapFactory.decodeResource(ctx.getResources(), R.drawable.widget_space);
            fill(Color.BLACK);
            float z = Math.max(w / nebula.getWidth(), h / nebula.getHeight());
            Matrix m = new Matrix();
            m.setScale(z, z);
            m.postTranslate((w - nebula.getWidth() * z) / 2, (h - nebula.getHeight() * z) / 2);
            c.drawBitmap(nebula, m, p);
        } else {
            fill(Color.BLACK);
            p.setShader(new LinearGradient(0, 0, 0, h * 0.62f, sky[0], sky[1], Shader.TileMode.CLAMP));
            c.drawRect(0, 0, w, h, p);
            if (!k.light) {
                fill(0x99EAF0FF);
                for (int i = 0; i < 18; i++) c.drawCircle((i * 61.8f + 9) % 340 * wide, (i * 23) % 78 + 6, i % 4 == 0 ? 1.3f : 0.8f, p);
            }
        }
        // the way of the day, and how far it has come
        stroke(alpha(k.light ? 0xFF53617C : 0xFFFFFFFF, 0.5f), 1.5f);
        p.setPathEffect(new DashPathEffect(new float[] { 1.5f, 5 }, 0));
        c.drawPath(arc(0, 1, base, rise), p);
        if (nowPart > 0.01f) {
            stroke(k.accent, 2.6f);
            c.drawPath(arc(0, nowPart, base, rise), p);
        }
        if (k.space) {
            fill(0xFF05081F);
            RectF planet = new RectF(w / 2 - 420 * wide, 104 + drop, w / 2 + 420 * wide, 496 + drop);
            c.drawOval(planet, p);
            stroke(0x807B5CFF, 5);
            RectF air = new RectF(planet);
            air.inset(-6 * wide, -4);
            c.drawOval(air, p);
            stroke(0xFF5CE1E6, 2.5f);
            c.drawOval(planet, p);
        } else {
            hill("M0 104C50 78 92 84 140 100S236 116 280 92 326 88 340 94V400H0Z", mix(k.accent, sky[1], k.light ? 0.26f : 0.2f), wide, drop);
            hill("M0 116C40 122 78 100 130 102S214 124 262 116 318 100 340 108V400H0Z", mix(k.accent, sky[1], k.light ? 0.12f : 0.08f), wide, drop);
            hill("M0 122C70 112 120 126 190 122S300 114 340 122V400H0Z", k.bg, wide, drop);
        }
        Copy.Item cur = s.item();
        int hole = k.space ? 0xFF05061A : sky[0];
        if (open) for (Copy.Item i : d.items) {
            float a = part(s.copy.at(i.start), from, to), px = ax(a), py = ay(a, base, rise);
            fill(i.done ? k.accent : hole);
            c.drawCircle(px, py, i.done ? 5 : 4.2f, p);
            if (i.done) stroke(hole, 2);
            else if (i == cur) stroke(s.due(i) ? k.warm : k.accent, 2.6f);
            else stroke(k.faint, 1.8f);
            c.drawCircle(px, py, i.done ? 5 : 4.2f, p);
        }
        if (k.space) ship(x, y, nowPart, rise);
        else if (k.light) {
            fill(0x47FFBE5A);
            c.drawCircle(x, y, 19, p);
            fill(0xFFFFC04F);
            c.drawCircle(x, y, 11.5f, p);
            fill(0xFFFFE6AE);
            c.drawCircle(x, y, 7, p);
        } else {
            fill(0x29C8D7FF);
            c.drawCircle(x, y, 18, p);
            fill(0xFFE8EDFB);
            c.drawCircle(x, y, 11.5f, p);
            fill(0xFFA9B7DA);
            c.drawCircle(x - 3.5f, y - 3, 2.3f, p);
            fill(0xFFB7C3E2);
            c.drawCircle(x + 3.5f, y + 3, 3, p);
        }
        type(semi, 14, k.text, Paint.Align.LEFT);
        line(Days.label(s.date), 16, 11 + 13 * zoom, w * 0.6f);
        if (open && !d.items.isEmpty()) {
            t.setTextAlign(Paint.Align.RIGHT);
            c.drawText(Copy.doneCount(d) + "/" + d.items.size(), w - 16, 11 + 13 * zoom, t);
        }
        // the ground: the block of the moment and its tick
        float mid = h - 30, left = 18;
        if (cur != null) {
            left = 56;
            if (cur.done) {
                fill(k.accent);
                c.drawCircle(30, mid, 15, p);
                mark(30, mid, 28, k.ink);
            } else {
                stroke(k.accent, 2);
                c.drawCircle(30, mid, 14, p);
            }
        }
        type(head, 18, cur != null && cur.done ? k.muted : k.text, Paint.Align.LEFT);
        t.setStrikeThruText(cur != null && cur.done);
        line(s.title(), left, mid - 2.5f, w - left - 14);
        type(regular, 14, s.due(cur) ? k.warm : k.muted, Paint.Align.LEFT);
        line(s.sub(), left, mid + 15.5f * Math.min(zoom, 1.12f), w - left - 14);
    }

    private static float part(int min, int from, int to) {
        return Math.max(0, Math.min(1, (float) (min - from) / (to - from)));
    }

    private float ax(float part) {
        return 22 + (w - 44) * part;
    }

    private static float ay(float part, float base, float rise) {
        return base - rise * (float) Math.sin(Math.PI * part);
    }

    private Path arc(float a, float b, float base, float rise) {
        Path q = new Path();
        for (int i = 0; i <= 40; i++) {
            float u = a + (b - a) * i / 40;
            if (i == 0) q.moveTo(ax(u), ay(u, base, rise));
            else q.lineTo(ax(u), ay(u, base, rise));
        }
        return q;
    }

    private void hill(String d, int color, float wide, float drop) {
        Path q = path(d);
        Matrix m = new Matrix();
        m.setScale(wide, 1);
        m.postTranslate(0, drop);
        q.transform(m);
        fill(color);
        c.drawPath(q, p);
    }

    /** Star dart, the ship of the logo, with its nose along the path (src/space/scene.ts). */
    private void ship(float x, float y, float part, float rise) {
        String[] d = { "M0 -34L-18.2 18.2L0 12.1Z", "M0 -34L18.2 18.2L0 12.1Z", "M0 -34L0 12.1L4.9 21.9L8.5 12.1Z", "M0 -34L0 12.1L8.5 12.1Z" };
        int[][] col = { { 0xFFFFFFFF, 0xFFC9D6F7 }, { 0xFFA6F6F8, 0xFF38C6DC }, { 0xFFA78BFF, 0xFF6A48F2 }, { 0xFFC4D2F6, 0xFF7D93CC } };
        c.save();
        c.translate(x, y);
        c.rotate(90 + (float) Math.toDegrees(Math.atan2(-rise * Math.PI * Math.cos(Math.PI * part), w - 44)));
        c.scale(0.5f, 0.5f);
        fill(Color.WHITE);
        p.setShader(new LinearGradient(0, 11, 0, 24, new int[] { 0xFFFFFFFF, 0xFF5CE1E6, 0x007B5CFF }, new float[] { 0, 0.4f, 1 }, Shader.TileMode.CLAMP));
        c.drawPath(path("M-3.5 11H3.5L0 24ZM-9.5 14H-6.5L-8 19.5ZM6.5 14H9.5L8 19.5Z"), p);
        for (int i = 0; i < d.length; i++) {
            fill(Color.WHITE);
            p.setShader(new LinearGradient(0, -34, 0, i == 2 ? 21.9f : i < 2 ? 18.2f : 12.1f, col[i][0], col[i][1], Shader.TileMode.CLAMP));
            c.drawPath(path(d[i]), p);
        }
        c.restore();
        p.setShader(null);
    }

    /* ---------- Day dial ---------- */

    private void dial(Scene s, boolean live) {
        float size = Math.min(w, h), z = size / 170;
        c.save();
        c.translate((w - size) / 2, (h - size) / 2);
        c.scale(z, z);
        fill(k.bg);
        c.drawCircle(85, 85, 84.5f, p);
        stroke(k.line, 1);
        c.drawCircle(85, 85, 84, p);
        stroke(k.track, 13);
        c.drawCircle(85, 85, 70, p);
        for (int i = 0; i < 24; i++) {
            double a = Math.toRadians(i * 15);
            float cos = (float) Math.cos(a), sin = (float) Math.sin(a), in = i % 6 == 0 ? 54 : 56.5f;
            stroke(alpha(k.muted, i % 6 == 0 ? 1 : 0.45f), i % 6 == 0 ? 2 : 1.2f);
            c.drawLine(85 + 59 * cos, 85 + 59 * sin, 85 + in * cos, 85 + in * sin, p);
        }
        Copy.Item cur = s.item();
        RectF ring = new RectF(15, 15, 155, 155);
        if (s.day != null && !s.copy.locked) for (int pass = 0; pass < 2; pass++) for (Copy.Item i : s.day.items) {
            if ((i == cur) != (pass == 1)) continue; // the block of the moment lies on top
            stroke(i.done ? k.accent : s.due(i) && i == cur ? k.light ? 0xFFD98200 : k.warm : mix(k.accent, k.bg, i == cur ? 0.62f : 0.38f), 13);
            p.setStrokeCap(Paint.Cap.BUTT);
            float gap = i.dur > 20 ? 1 : 0.4f;
            c.drawArc(ring, angle(i.start) + gap, Math.max(2, Math.min(i.dur, 1440) / 4f - 2 * gap), false, p);
        }
        double a = Math.toRadians(angle(s.now));
        float x = 85 + 70 * (float) Math.cos(a), y = 85 + 70 * (float) Math.sin(a);
        fill(k.bg);
        c.drawCircle(x, y, 11, p);
        fill(k.light ? 0xFFFFB23E : 0xFFE8EDFB);
        c.drawCircle(x, y, 8, p);

        boolean run = s.running(cur);
        String big = s.copy == null || s.day == null || s.copy.locked ? "" : run ? clock((Days.moment(s.date, s.copy.at(cur.start) + cur.dur) - s.ms) / 1000) : cur != null ? Days.hm(cur.start) : s.day.items.isEmpty() ? "" : Copy.doneCount(s.day) + "/" + s.day.items.size();
        type(head, 25, k.text, Paint.Align.CENTER);
        while (t.measureText(big) > 100) t.setTextSize(t.getTextSize() - 1);
        if (!run || !live) c.drawText(big, 85, 84, t);
        type(regular, big.isEmpty() ? 15 : 13, big.isEmpty() ? k.text : k.muted, Paint.Align.LEFT);
        t.setStrikeThruText(cur != null && cur.done);
        StaticLayout l = StaticLayout.Builder.obtain(s.title(), 0, s.title().length(), t, big.isEmpty() ? 84 : 92).setAlignment(Layout.Alignment.ALIGN_CENTER).setMaxLines(big.isEmpty() ? 3 : 2).setEllipsize(TextUtils.TruncateAt.END).build();
        c.save();
        c.translate(85 - l.getWidth() / 2f, big.isEmpty() ? 85 - l.getHeight() / 2f : 90);
        l.draw(c);
        c.restore();
        c.restore();
    }

    /** Noon is at the top and midnight at the bottom. */
    private static float angle(int min) {
        return min / 4f + 90;
    }

    private static String clock(long q) {
        q = Math.max(0, q);
        return q >= 3600 ? String.format(Locale.US, "%d:%02d:%02d", q / 3600, q / 60 % 60, q % 60) : String.format(Locale.US, "%02d:%02d", q / 60, q % 60);
    }

    /* ---------- Habits ---------- */

    private void habits(Scene s) {
        if (s.copy == null || s.copy.locked || s.copy.habits.isEmpty()) {
            boolean none = s.copy != null && !s.copy.locked;
            type(head, 17, k.text, Paint.Align.LEFT);
            line(none ? "No habits yet" : s.title(), 18, h / 2 - 2, w - 32);
            type(regular, 14, k.muted, Paint.Align.LEFT);
            line(none ? "Tap to add your first one" : s.copy == null ? "Your habits show here after that" : "Open Log/Plan to see them", 18, h / 2 + 16 * Math.min(zoom, 1.12f), w - 32);
            return;
        }
        int n = s.copy.habits.size();
        float cell = (w - 12) / n, mid = h / 2, r = Math.min(21, h / 2 - 8);
        // Where the words would have to be cut beside the ring, they go under it.
        float widest = 0;
        for (Copy.Habit b : s.copy.habits) {
            type(semi, 14, k.text, Paint.Align.LEFT);
            widest = Math.max(widest, t.measureText(b.name));
            type(regular, 13, k.muted, Paint.Align.LEFT);
            widest = Math.max(widest, t.measureText(days(b, s.date)));
        }
        boolean under = widest > cell - 2 * r - 13 && h >= 62, both = h >= 60 + 20 * zoom;
        if (under) {
            float words = (both ? 31 : 17) * zoom;
            r = Math.min(21, (h - 16 - words) / 2);
            mid = (h - words) / 2;
        }
        for (int i = 0; i < n; i++) {
            Copy.Habit b = s.copy.habits.get(i);
            float x = under ? 6 + cell * (i + 0.5f) : 12 + cell * i + r;
            int v = b.value(s.date), full = b.full(), streak = b.streak(s.date);
            boolean on = b.done(s.date);
            if (on) {
                fill(k.accent);
                c.drawCircle(x, mid, r, p);
                mark(x, mid, r * 32 / 21, k.ink);
            } else {
                stroke(k.line2, 2.5f);
                c.drawCircle(x, mid, r - 1.25f, p);
                if (v > 0) {
                    stroke(k.accent, 2.5f);
                    c.drawArc(new RectF(x - r + 1.25f, mid - r + 1.25f, x + r - 1.25f, mid + r - 1.25f), -90, 360f * v / full, false, p);
                }
                type(head, 15, k.text, Paint.Align.CENTER);
                String in = full > 1 ? v + "/" + full : String.valueOf(streak);
                while (t.measureText(in) > 2 * r - 10) t.setTextSize(t.getTextSize() - 0.5f);
                c.drawText(in, x, mid - (t.ascent() + t.descent()) / 2, t);
            }
            if (under) {
                type(medium, 13, k.text, Paint.Align.CENTER);
                line(b.name, x, mid + r + 3 + 12 * zoom, cell - 6);
                type(regular, 12, k.muted, Paint.Align.CENTER);
                if (both) line(days(b, s.date), x, mid + r + 3 + 26 * zoom, cell - 6);
                continue;
            }
            float left = x + r + 7, room = 12 + cell * (i + 1) - left - 4;
            type(semi, 14, k.text, Paint.Align.LEFT);
            line(b.name, left, mid - 3, room);
            type(regular, 13, k.muted, Paint.Align.LEFT);
            line(days(b, s.date), left, mid + 14 * Math.min(zoom, 1.12f), room);
        }
    }

    /** "12 days" */
    static String days(Copy.Habit b, int day) {
        int n = b.streak(day);
        return n + " " + b.unit() + (n == 1 ? "" : "s");
    }

    /* ---------- Quick add ---------- */

    private static final String[] QUICK_NAMES = { "To-do", "Block", "Meal" };
    /** As in src/ui/common.tsx, with a space between all numbers: Android does not read the short way to write an arc. */
    private static final String[] QUICK_ICONS = { "M5 12.5l4.5 4.5L19 7.5", "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0 -17M12 7v5l3 2", "M4.5 16a7.5 7.5 0 0 1 15 0zM3 19.5h18M12 8.5V6.8M12 4a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 1 0 0 -2.8" };

    private void quick() {
        float cell = (w - 12) / 3, r = Math.min(20, (h - 30) / 2), y = h / 2 - 8.5f * zoom;
        for (int i = 0; i < 3; i++) {
            float x = 6 + cell * (i + 0.5f);
            fill(i == 0 ? k.accent : mix(k.accent, k.bg, 0.16f));
            c.drawCircle(x, y, r, p);
            c.save();
            c.translate(x - 10.5f * r / 20, y - 10.5f * r / 20);
            c.scale(21 / 24f * r / 20, 21 / 24f * r / 20);
            stroke(i == 0 ? k.ink : k.accent, 1.8f);
            c.drawPath(path(QUICK_ICONS[i]), p);
            c.restore();
            type(medium, 13, k.text, Paint.Align.CENTER);
            line2(QUICK_NAMES[i], x, y + r + 4 + 11.5f * zoom, cell - 2);
        }
    }

    /** Centred: made smaller instead of cut. */
    private void line2(String s, float x, float y, float room) {
        while (t.measureText(s) > room) t.setTextSize(t.getTextSize() - 0.5f);
        c.drawText(s, x, y, t);
    }
}
