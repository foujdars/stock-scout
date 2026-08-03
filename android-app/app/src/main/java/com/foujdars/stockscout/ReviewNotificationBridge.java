package com.foujdars.stockscout;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Build;
import android.webkit.JavascriptInterface;

public final class ReviewNotificationBridge {
    private static final int NOTIFICATION_PERMISSION_REQUEST = 5002;
    private final Activity activity;

    ReviewNotificationBridge(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public void requestPermission() {
        activity.runOnUiThread(this::requestPermissionIfNeeded);
    }

    @JavascriptInterface
    public void scheduleReview(String id, String title, String body, long atMillis) {
        if (id == null || id.isBlank() || atMillis <= System.currentTimeMillis()) return;
        activity.runOnUiThread(() -> {
            ReviewNotificationScheduler.schedule(activity, id, title, body, atMillis, true);
        });
    }

    @JavascriptInterface
    public void cancelReview(String id) {
        if (id == null || id.isBlank()) return;
        activity.runOnUiThread(() -> ReviewNotificationScheduler.cancel(activity, id));
    }

    private void requestPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            activity.requestPermissions(
                new String[] { Manifest.permission.POST_NOTIFICATIONS },
                NOTIFICATION_PERMISSION_REQUEST
            );
        }
    }
}
