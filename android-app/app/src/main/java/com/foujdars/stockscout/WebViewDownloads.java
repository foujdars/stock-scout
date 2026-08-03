package com.foujdars.stockscout;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.OutputStream;

final class WebViewDownloads {
    private static final String BRIDGE_NAME = "StockScoutDownloads";

    private WebViewDownloads() {}

    static void attach(Activity activity, WebView webView, boolean allowBlobDownloads) {
        if (allowBlobDownloads) {
            webView.addJavascriptInterface(new DownloadBridge(activity), BRIDGE_NAME);
        }
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
            if (url != null && url.startsWith("blob:") && allowBlobDownloads) {
                downloadBlob(webView, url, mimeType, fileName);
                return;
            }
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
                toast(activity, "This download type is not supported.");
                return;
            }

            try {
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                request.setMimeType(mimeType);
                request.addRequestHeader("User-Agent", userAgent);
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null && !cookies.isBlank()) {
                    request.addRequestHeader("Cookie", cookies);
                }
                request.setTitle(fileName);
                request.setDescription("Downloaded by Stock Scout");
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "Stock Scout/" + fileName);
                DownloadManager manager = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
                manager.enqueue(request);
                toast(activity, "Download started");
            } catch (Exception error) {
                toast(activity, "Could not start the download.");
            }
        });
    }

    private static void downloadBlob(WebView webView, String url, String mimeType, String fileName) {
        String script = "(async function(){" +
            "try{" +
            "const response=await fetch(" + JSONObject.quote(url) + ");" +
            "const blob=await response.blob();" +
            "const reader=new FileReader();" +
            "reader.onloadend=function(){" + BRIDGE_NAME + ".saveBase64(reader.result," +
            JSONObject.quote(mimeType == null ? "text/csv" : mimeType) + "," +
            JSONObject.quote(fileName) + ");};" +
            "reader.readAsDataURL(blob);" +
            "}catch(e){}" +
            "})();";
        webView.evaluateJavascript(script, null);
    }

    static void toast(Activity activity, String message) {
        activity.runOnUiThread(() -> Toast.makeText(activity, message, Toast.LENGTH_SHORT).show());
    }

    public static final class DownloadBridge {
        private final Activity activity;

        DownloadBridge(Activity activity) {
            this.activity = activity;
        }

        @JavascriptInterface
        public void saveBase64(String dataUri, String mimeType, String suggestedName) {
            try {
                int comma = dataUri.indexOf(',');
                String encoded = comma >= 0 ? dataUri.substring(comma + 1) : dataUri;
                byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
                String fileName = sanitizeFileName(suggestedName);

                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType == null ? "text/csv" : mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Stock Scout");
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                Uri destination = activity.getContentResolver().insert(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    values
                );
                if (destination == null) throw new IllegalStateException("No download destination");

                try (OutputStream stream = activity.getContentResolver().openOutputStream(destination)) {
                    if (stream == null) throw new IllegalStateException("Could not open download");
                    stream.write(bytes);
                } catch (Exception error) {
                    activity.getContentResolver().delete(destination, null, null);
                    throw error;
                }

                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                activity.getContentResolver().update(destination, values, null, null);
                toast(activity, fileName + " saved in Downloads/Stock Scout");
            } catch (Exception error) {
                toast(activity, "Could not save this download.");
            }
        }

        private String sanitizeFileName(String value) {
            String fallback = "stock-scout-export-" + System.currentTimeMillis() + ".csv";
            if (value == null || value.isBlank()) return fallback;
            String cleaned = value.replaceAll("[\\\\/:*?\"<>|]", "-").trim();
            return cleaned.isBlank() ? fallback : cleaned;
        }
    }
}
