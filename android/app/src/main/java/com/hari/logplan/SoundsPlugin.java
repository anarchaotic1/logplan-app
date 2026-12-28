package com.hari.logplan;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.util.HashSet;
import java.util.Objects;
import java.util.Set;

/**
 * The sounds of reminders. Since Android 8 a sound belongs to a notification channel and is fixed when the channel is made; from then on only
 * the person can change it, in the phone's settings. So every sound has a channel of its own, and a reminder is sent on the channel of its sound.
 * Without a choice the app stays on the channel it always had, with the phone's own sound.
 */
@CapacitorPlugin(name = "Sounds")
public class SoundsPlugin extends Plugin {

    /** Every channel made here starts with this. The others are not touched. */
    private static final String OURS = "sound-";
    private MediaPlayer player;

    private NotificationManager manager() {
        return (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
    }

    /** What a name from the app stands for: `phone`, `none`, a file in res/raw, or a sound in the phone's own store. Null for silence. */
    private Uri uriOf(String sound) throws IOException {
        if ("none".equals(sound)) return null;
        if ("phone".equals(sound)) return RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (sound != null && sound.startsWith("content://" + MediaStore.AUTHORITY + "/")) return Uri.parse(sound);
        if (sound != null && sound.matches("lp_[a-z_]+") && getContext().getResources().getIdentifier(sound, "raw", getContext().getPackageName()) != 0) return Uri.parse(
            ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + getContext().getPackageName() + "/raw/" + sound
        );
        throw new IOException("There is no such sound.");
    }

    private static AudioAttributes asNotification() {
        return new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
    }

    /** Why nothing would be heard right now, or an empty string. */
    private String quiet() {
        if (manager().getCurrentInterruptionFilter() > NotificationManager.INTERRUPTION_FILTER_ALL) return "dnd";
        AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (audio.getRingerMode() == AudioManager.RINGER_MODE_SILENT) return "silent";
        if (audio.getRingerMode() == AudioManager.RINGER_MODE_VIBRATE) return "vibrate";
        return audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION) == 0 ? "volume" : "";
    }

    /** What the person made of a channel in the phone's settings: `off`, `quiet` (shown without a sound), `other` (a sound of their own), or nothing. */
    private String changed(String id, Uri sound) {
        if (Build.VERSION.SDK_INT < 26) return "";
        NotificationChannel c = manager().getNotificationChannel(id);
        if (c == null) return "";
        if (c.getImportance() == NotificationManager.IMPORTANCE_NONE) return "off";
        if (sound == null) return "";
        if (c.getImportance() < NotificationManager.IMPORTANCE_DEFAULT || c.getSound() == null) return "quiet";
        return Objects.equals(c.getSound(), sound) ? "" : "other";
    }

    /** What this phone can do and how things stand for one sound. */
    @PluginMethod
    public void status(PluginCall call) {
        String state = "";
        try {
            state = changed(call.getString("id", "default"), uriOf(call.getString("sound", "phone")));
        } catch (IOException e) {
            // A sound that is not there has nothing to say.
        }
        call.resolve(new JSObject().put("channels", Build.VERSION.SDK_INT >= 26).put("own", Build.VERSION.SDK_INT >= 29).put("quiet", quiet()).put("changed", state));
    }

    /** Makes the channel of a sound. One that is there already stays as it is, with whatever the person set on it. */
    @PluginMethod
    public void channel(PluginCall call) {
        String id = call.getString("id", ""), name = call.getString("name", "");
        if (Build.VERSION.SDK_INT < 26) {
            call.resolve();
            return;
        }
        if (!id.startsWith(OURS) || name.isEmpty()) {
            call.reject("A channel needs a name.");
            return;
        }
        try {
            Uri sound = uriOf(call.getString("sound"));
            if (manager().getNotificationChannel(id) == null) {
                NotificationChannel c = new NotificationChannel(id, name, NotificationManager.IMPORTANCE_DEFAULT); // the same as the channel "Default", so only the sound differs
                c.setDescription(call.getString("text", ""));
                c.setSound(sound, sound == null ? null : asNotification());
                manager().createNotificationChannel(c);
            }
            call.resolve();
        } catch (IOException | RuntimeException e) {
            call.reject("Android did not take the sound.", e);
        }
    }

    /** Removes the channels of sounds that are no longer in use. One that still has a notification on screen stays, because it would take that away too. */
    @PluginMethod
    public void tidy(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 26) {
            Set<String> keep = new HashSet<>();
            JSArray names = call.getArray("keep", new JSArray());
            for (int i = 0; i < names.length(); i++) keep.add(names.optString(i));
            for (StatusBarNotification n : manager().getActiveNotifications()) keep.add(n.getNotification().getChannelId());
            for (NotificationChannel c : manager().getNotificationChannels()) if (c.getId().startsWith(OURS) && !keep.contains(c.getId())) manager().deleteNotificationChannel(c.getId());
        }
        call.resolve();
    }

    /** Plays a sound the way a reminder would: at the volume for notifications, and not at all while the phone is on silent. */
    @PluginMethod
    public synchronized void play(PluginCall call) {
        halt();
        MediaPlayer p = new MediaPlayer();
        player = p;
        try {
            p.setAudioAttributes(asNotification());
            p.setDataSource(getContext(), Objects.requireNonNull(uriOf(call.getString("sound"))));
            p.setOnPreparedListener((m) -> {
                synchronized (this) {
                    if (player != p) {
                        call.reject("Another sound was started.");
                        return;
                    }
                    p.start();
                    call.resolve(new JSObject().put("ms", p.getDuration()).put("quiet", quiet()));
                }
            });
            p.setOnErrorListener((m, what, extra) -> {
                call.reject("The sound could not be played.");
                halt();
                return true;
            });
            p.setOnCompletionListener((m) -> {
                synchronized (this) {
                    if (player == p) halt();
                }
            });
            p.prepareAsync();
        } catch (IOException | RuntimeException e) {
            halt();
            call.reject("The sound could not be played.");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        halt();
        call.resolve();
    }

    private synchronized void halt() {
        if (player != null) player.release();
        player = null;
    }

    @Override
    protected void handleOnPause() {
        halt();
    }

    @Override
    protected void handleOnDestroy() {
        halt();
    }

    /**
     * Keeps a sound that the person cut from a file of their own, in the phone's folder for notification sounds. Android itself plays it there,
     * also after a restart, which it could not do with a file inside the app. No permission is needed for a file that the app makes.
     */
    @PluginMethod
    public void keep(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29) {
            call.reject("This needs Android 10 or newer.");
            return;
        }
        ContentResolver store = getContext().getContentResolver();
        Uri at = null;
        try {
            byte[] wav = Base64.decode(call.getString("wav", ""), Base64.DEFAULT);
            if (wav.length < 1000) throw new IOException("There is no sound in it.");
            ContentValues v = new ContentValues();
            v.put(MediaStore.Audio.Media.DISPLAY_NAME, "LogPlan " + call.getString("name", "sound").replaceAll("[^\\p{L}\\p{N} ._-]", "").trim() + ".wav");
            v.put(MediaStore.Audio.Media.MIME_TYPE, MimeTypeMap.getSingleton().getMimeTypeFromExtension("wav"));
            v.put(MediaStore.Audio.Media.RELATIVE_PATH, "Notifications/LogPlan");
            v.put(MediaStore.Audio.Media.IS_NOTIFICATION, 1);
            v.put(MediaStore.Audio.Media.IS_PENDING, 1);
            at = store.insert(MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            if (at == null) throw new IOException("The phone has no place for it.");
            try (OutputStream out = Objects.requireNonNull(store.openOutputStream(at))) {
                out.write(wav);
            }
            v.clear();
            v.put(MediaStore.Audio.Media.IS_PENDING, 0);
            store.update(at, v, null, null);
            call.resolve(new JSObject().put("uri", at.toString()).put("row", at.getLastPathSegment()));
        } catch (IOException | RuntimeException e) {
            if (at != null) store.delete(at, null, null);
            call.reject("The sound could not be saved. " + e.getMessage());
        }
    }

    /** Whether a kept sound is still in the phone's folder. */
    @PluginMethod
    public void there(PluginCall call) {
        boolean there = false;
        try (java.io.InputStream in = getContext().getContentResolver().openInputStream(Objects.requireNonNull(uriOf(call.getString("uri"))))) {
            there = in != null && in.read() >= 0;
        } catch (IOException | RuntimeException e) {
            // Deleted, or no longer ours after the app was installed anew.
        }
        call.resolve(new JSObject().put("there", there));
    }

    @PluginMethod
    public void drop(PluginCall call) {
        try {
            getContext().getContentResolver().delete(Objects.requireNonNull(uriOf(call.getString("uri"))), null, null);
        } catch (IOException | RuntimeException e) {
            // It is gone already, or no longer ours: then it stays.
        }
        call.resolve();
    }

    /** The page of one sound in the phone's settings. */
    @PluginMethod
    public void settings(PluginCall call) {
        Intent i = new Intent(Build.VERSION.SDK_INT >= 26 ? Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS : Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        if (Build.VERSION.SDK_INT >= 26) i.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, call.getString("id", "default"));
        else i.setData(Uri.fromParts("package", getContext().getPackageName(), null));
        getActivity().startActivity(i);
        call.resolve();
    }
}
