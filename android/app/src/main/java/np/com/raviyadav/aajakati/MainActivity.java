package np.com.raviyadav.aajakati;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;

public class MainActivity extends Activity {
    private static final int REQ_FILE = 1001;
    private static final int REQ_SAVE = 1002;
    private static final int REQ_NOTIF = 1003;
    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingSaveName;
    private String pendingSaveContent;
    private String pendingSaveType;

    public static class ReminderReceiver extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            SharedPreferences prefs = context.getSharedPreferences("aaja-kati", MODE_PRIVATE);
            if (!prefs.getBoolean("reminder", false)) return;
            NotificationManager nm = (NotificationManager) context.getSystemService(NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 26) {
                nm.createNotificationChannel(new NotificationChannel(
                        "reminder", "Evening reminder", NotificationManager.IMPORTANCE_DEFAULT));
            }
            Intent open = new Intent(context, MainActivity.class);
            PendingIntent pi = PendingIntent.getActivity(context, 7, open,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            android.app.Notification.Builder b = Build.VERSION.SDK_INT >= 26
                    ? new android.app.Notification.Builder(context, "reminder")
                    : new android.app.Notification.Builder(context);
            nm.notify(7, b.setSmallIcon(android.R.drawable.ic_dialog_info)
                    .setContentTitle("Aaja Kati?")
                    .setContentText("Logged today's spending?")
                    .setContentIntent(pi).setAutoCancel(true).build());
            scheduleReminder(context);
        }
    }

    static void scheduleReminder(Context context) {
        SharedPreferences prefs = context.getSharedPreferences("aaja-kati", MODE_PRIVATE);
        AlarmManager am = (AlarmManager) context.getSystemService(ALARM_SERVICE);
        Intent intent = new Intent(context, ReminderReceiver.class);
        PendingIntent pi = PendingIntent.getBroadcast(context, 7, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (!prefs.getBoolean("reminder", false)) { am.cancel(pi); return; }
        String time = prefs.getString("reminderTime", "20:00");
        int hour = 20, minute = 0;
        try {
            String[] parts = time.split(":");
            hour = Integer.parseInt(parts[0]); minute = Integer.parseInt(parts[1]);
        } catch (Exception ignored) { }
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, hour);
        cal.set(Calendar.MINUTE, minute);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        if (cal.getTimeInMillis() <= System.currentTimeMillis()) cal.add(Calendar.DAY_OF_YEAR, 1);
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
    }

    public class Bridge {
        @JavascriptInterface public String getPendingTxns(){ android.content.SharedPreferences p=getSharedPreferences("txn",MODE_PRIVATE); String v=p.getString("pending",""); p.edit().remove("pending").apply(); return v; }
        @JavascriptInterface public void openNotificationAccess(){ try{ startActivity(new android.content.Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")); }catch(Exception ignored){} }
        @JavascriptInterface public void saveFile(String name, String content, String type) {
            runOnUiThread(() -> {
                pendingSaveName = name;
                pendingSaveContent = content;
                pendingSaveType = (type == null || type.isEmpty()) ? "application/octet-stream" : type;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(pendingSaveType);
                intent.putExtra(Intent.EXTRA_TITLE, pendingSaveName);
                startActivityForResult(intent, REQ_SAVE);
            });
        }

        @JavascriptInterface public String saveReceipt(String name, String mime, String base64) {
            try {
                String safe = (name == null ? "receipt.jpg" : name)
                        .replaceAll("[^A-Za-z0-9._-]", "-");
                byte[] bytes = Base64.decode(base64 == null ? "" : base64, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                    values.put(MediaStore.Downloads.MIME_TYPE,
                            mime == null ? "application/octet-stream" : mime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH,
                            Environment.DIRECTORY_DOWNLOADS + "/Aaja Kati Receipts");
                    values.put(MediaStore.Downloads.IS_PENDING, 1);
                    Uri uri = getContentResolver().insert(
                            MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return "";
                    try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                        out.write(bytes);
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    getContentResolver().update(uri, values, null, null);
                    return "Downloads/Aaja Kati Receipts";
                }
                File dir = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),
                        "Aaja Kati Receipts");
                if (!dir.exists()) dir.mkdirs();
                try (FileOutputStream out = new FileOutputStream(new File(dir, safe))) {
                    out.write(bytes);
                }
                return "Downloads/Aaja Kati Receipts";
            } catch (Exception e) {
                return "";
            }
        }
        @JavascriptInterface public void checkUpdates() {
            runOnUiThread(() -> UpdateManager.check(MainActivity.this, true,
                    MainActivity.this::loadApp));
        }
        @JavascriptInterface public String getUpdateInfo() {
            return UpdateManager.infoJson(MainActivity.this);
        }
        @JavascriptInterface public void resetOta() {
            runOnUiThread(() -> UpdateManager.resetOta(MainActivity.this,
                    MainActivity.this::loadApp));
        }
        @JavascriptInterface public void setReminder(boolean enabled, String time) {
            runOnUiThread(() -> {
                getSharedPreferences("aaja-kati", MODE_PRIVATE).edit()
                        .putBoolean("reminder", enabled)
                        .putString("reminderTime", time == null ? "20:00" : time).apply();
                if (enabled && Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                           != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
                }
                scheduleReminder(MainActivity.this);
            });
        }
    }

    void downloadBackup() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "window.__aajaDownloadBackup&&window.__aajaDownloadBackup()", null);
            Toast.makeText(this, "Save the backup, then check for updates again",
                    Toast.LENGTH_LONG).show();
        }
    }

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.parseColor("#FDF6EC"));
        // Target SDK 36 draws edge-to-edge: dark status/nav icons on cream.
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                        | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        getWindow().setNavigationBarColor(Color.parseColor("#FDF6EC"));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#FDF6EC"));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        if (Build.VERSION.SDK_INT >= 26) settings.setSafeBrowsingEnabled(true);
        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("file".equals(scheme) || "about".equals(scheme) || "blob".equals(scheme)
                        || "data".equals(scheme)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) { }
                return true;
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = params.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(intent, REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        if (savedInstanceState == null) {
            loadApp();
        } else {
            webView.restoreState(savedInstanceState);
        }
        scheduleReminder(this);
        // Basic updates arrive OTA; feature updates prompt APK download/install.
        UpdateManager.check(this, false, this::loadApp);
    }

    private void loadApp() {
        String ota = UpdateManager.otaHtml(this);
        if (ota != null) {
            webView.loadDataWithBaseURL("file:///android_asset/", ota,
                    "text/html", "UTF-8", null);
        } else {
            webView.loadUrl("file:///android_asset/index.html");
        }
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override public void onBackPressed() {
        if (webView == null) { super.onBackPressed(); return; }
        webView.evaluateJavascript(
                "(function(){var m=document.getElementById('modalRoot');" +
                "if(m&&m.innerHTML){m.innerHTML='';return 'closed';}return 'open';})()",
                value -> {
                    if (value == null || !value.contains("closed")) moveTaskToBack(true);
                });
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
            if (fileCallback != null) fileCallback.onReceiveValue(result);
            fileCallback = null;
        } else if (requestCode == REQ_SAVE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null
                    && pendingSaveContent != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    out.write(pendingSaveContent.getBytes(StandardCharsets.UTF_8));
                    Toast.makeText(this, "Saved " + pendingSaveName, Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(this, "Could not save file", Toast.LENGTH_SHORT).show();
                }
            }
            pendingSaveName = null; pendingSaveContent = null; pendingSaveType = null;
        }
    }
}
