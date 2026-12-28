package com.hari.logplan;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import androidx.core.app.NotificationChannelCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The running timer as one quiet notification: no sound, no vibration, and Android itself keeps its clock ticking, also on the lock screen,
 * so nothing of the app has to run. The app puts it up, changes it and takes it away. Without the permission for notifications nothing shows.
 */
@CapacitorPlugin(name = "TimerNote")
public class TimerNotePlugin extends Plugin {

    private static final String CHANNEL = "timer";
    /** Apart from the reminders, whose numbers are never below one. */
    private static final int ID = -7;

    @SuppressLint("MissingPermission") // asked for just before
    @PluginMethod
    public void show(PluginCall call) {
        Context context = getContext();
        NotificationManagerCompat notes = NotificationManagerCompat.from(context);
        Long at = call.getLong("at");
        if (at == null || !notes.areNotificationsEnabled()) {
            call.resolve();
            return;
        }
        notes.createNotificationChannel(
            new NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW).setName("Running timer").setShowBadge(false).build()
        );
        Intent open = new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        notes.notify(
            ID,
            new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_timer)
                .setContentTitle(call.getString("title", "Timer"))
                .setContentText("Tap to open Log/Plan")
                .setWhen(at)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setGroup("timer")
                .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                .build()
        );
        call.resolve();
    }

    @PluginMethod
    public void hide(PluginCall call) {
        NotificationManagerCompat.from(getContext()).cancel(ID);
        call.resolve();
    }
}
