package com.hari.logplan;

import android.app.backup.BackupAgent;
import android.app.backup.BackupDataInput;
import android.app.backup.BackupDataOutput;
import android.app.backup.FullBackupDataOutput;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Android's own backup, unchanged, plus a note of when it last asked for the app's data, so Settings can show it.
 * What it collects is set in res/xml/data_extraction_rules.xml and res/xml/backup_rules.xml.
 */
public class LogPlanBackupAgent extends BackupAgent {

    @Override
    public void onFullBackup(FullBackupDataOutput data) throws IOException {
        super.onFullBackup(data);
        // A direct move to another phone is not a backup.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && (data.getTransportFlags() & FLAG_DEVICE_TO_DEVICE_TRANSFER) != 0) return;
        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));
        try (FileOutputStream out = new FileOutputStream(new File(getFilesDir(), "android-backup.txt"))) {
            out.write(iso.format(new Date()).getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            // Only the note is lost; the backup itself is done.
        }
    }

    // Key/value backup is not used (fullBackupOnly in the manifest).
    @Override
    public void onBackup(ParcelFileDescriptor oldState, BackupDataOutput data, ParcelFileDescriptor newState) {}

    @Override
    public void onRestore(BackupDataInput data, int appVersionCode, ParcelFileDescriptor newState) {}
}
