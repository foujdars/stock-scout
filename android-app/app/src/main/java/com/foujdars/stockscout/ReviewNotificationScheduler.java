package com.foujdars.stockscout;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.util.Map;

final class ReviewNotificationScheduler {
    private static final String STORE = "stock_scout_review_reminders";

    private ReviewNotificationScheduler() {}

    static void schedule(
        Context context,
        String id,
        String title,
        String body,
        long atMillis,
        boolean persist
    ) {
        if (atMillis <= System.currentTimeMillis()) return;
        if (persist) {
            try {
                JSONObject record = new JSONObject();
                record.put("title", title);
                record.put("body", body);
                record.put("at", atMillis);
                preferences(context).edit().putString(id, record.toString()).apply();
            } catch (Exception ignored) {
                return;
            }
        }

        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        alarms.setAndAllowWhileIdle(
            AlarmManager.RTC_WAKEUP,
            atMillis,
            pendingIntent(context, id, title, body)
        );
    }

    static void cancel(Context context, String id) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        alarms.cancel(pendingIntent(context, id, "", ""));
        preferences(context).edit().remove(id).apply();
    }

    static void removeStored(Context context, String id) {
        preferences(context).edit().remove(id).apply();
    }

    static void restoreAll(Context context) {
        for (Map.Entry<String, ?> entry : preferences(context).getAll().entrySet()) {
            if (!(entry.getValue() instanceof String)) continue;
            try {
                JSONObject record = new JSONObject((String) entry.getValue());
                long atMillis = record.getLong("at");
                if (atMillis > System.currentTimeMillis()) {
                    schedule(
                        context,
                        entry.getKey(),
                        record.optString("title", "Stock Scout review"),
                        record.optString("body", "A simulation has reached its review date."),
                        atMillis,
                        false
                    );
                } else {
                    preferences(context).edit().remove(entry.getKey()).apply();
                }
            } catch (Exception error) {
                preferences(context).edit().remove(entry.getKey()).apply();
            }
        }
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    private static PendingIntent pendingIntent(Context context, String id, String title, String body) {
        Intent intent = new Intent(context, ReviewReminderReceiver.class);
        intent.putExtra("id", id);
        intent.putExtra("title", title);
        intent.putExtra("body", body);
        return PendingIntent.getBroadcast(
            context,
            id.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}
