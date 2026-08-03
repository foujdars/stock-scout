package com.foujdars.stockscout;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;

public final class ReviewReminderReceiver extends BroadcastReceiver {
    private static final String CHANNEL_ID = "simulation_review_dates";

    @Override
    public void onReceive(Context context, Intent intent) {
        String id = intent.getStringExtra("id");
        if (id == null || id.isBlank()) return;
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        String safeBody = body == null ? "A simulation has reached its review date." : body;

        ReviewNotificationScheduler.removeStored(context, id);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }

        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Simulation review reminders",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.setDescription("Notifies when a Stock Scout simulation reaches its selected horizon.");
        manager.createNotificationChannel(channel);

        Intent launch = new Intent(context, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launch.putExtra(MainActivity.EXTRA_OPEN_PAPER_TRACKER, true);
        PendingIntent content = PendingIntent.getActivity(
            context,
            id.hashCode(),
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notification = new Notification.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(Color.rgb(16, 36, 33))
            .setContentTitle(title == null ? "Stock Scout review" : title)
            .setContentText(safeBody)
            .setStyle(new Notification.BigTextStyle().bigText(safeBody))
            .setContentIntent(content)
            .setAutoCancel(true)
            .build();
        manager.notify(id.hashCode(), notification);
    }
}
