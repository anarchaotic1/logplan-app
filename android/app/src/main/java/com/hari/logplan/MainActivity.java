package com.hari.logplan;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DriveAccessPlugin.class); // the app's own plugin: access to its Drive folder, for sync
        registerPlugin(PhoneCalendarPlugin.class); // the phone's calendars, only to read
        registerPlugin(WidgetsPlugin.class); // the home screen widgets
        registerPlugin(TimerNotePlugin.class); // the running timer among the notifications
        registerPlugin(SoundsPlugin.class); // the sounds of reminders
        WidgetsPlugin.restored = savedInstanceState != null;
        super.onCreate(savedInstanceState);
    }
}
