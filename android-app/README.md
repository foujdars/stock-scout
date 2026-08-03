# Stock Scout Android

This is a small native Android shell for the live Stock Scout website:

`https://stock-scout-blue.vercel.app/`

The website is loaded from Vercel at runtime, so normal website changes appear in the Android app without publishing a new APK. A new APK is required only when the Android shell, app permissions, icon, or package version changes.

## Included Android behavior

- CSV files can be selected from the Android file picker.
- The saved Upstox access token remains in the WebView's local browser storage.
- Website CSV exports are saved under `Downloads/Stock Scout`.
- Screener company pages and Upstox charts open inside the app with Back and Close controls.
- Open simulations schedule Android notifications for their 1, 3, 6, or 12-month review dates and restore those reminders after a device restart.
- HTTP traffic is blocked; the wrapper accepts secure HTTPS pages.
- The Android Back button follows website history before closing the app.

## Build an APK with Android Studio

1. Open Android Studio.
2. Choose **Open** and select the `android-app` folder.
3. Allow Gradle sync to finish. Use Android Studio's embedded JDK and install Android SDK 36 if prompted.
4. For a test APK, choose **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
5. Android Studio will place it under `android-app/app/build/outputs/apk/debug/`.

If the project drive is low on space, set `STOCK_SCOUT_ANDROID_BUILD_DIR` to a folder on another drive before running Gradle. This changes only generated output, not app source.

For Play Store distribution, use **Build → Generate Signed App Bundle or APK**, create and safely back up a signing key, then generate an Android App Bundle (`.aab`). Never commit the signing key or its passwords to Git.

## Change the live website address

Edit `app/src/main/res/values/strings.xml` and keep the matching host in `MainActivity.java` synchronized. The current production alias is intentionally used so individual Vercel deployment URLs never need to be placed in the APK.
