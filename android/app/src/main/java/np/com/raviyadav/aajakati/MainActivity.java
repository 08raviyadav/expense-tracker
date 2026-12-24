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
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Display;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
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
    private volatile boolean copyableTouch;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingSaveName;
    private String pendingSaveContent;
    private String pendingSaveType;
    private String pendingShopTitle;
    private String pendingShopBody;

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

    private void postShoppingNotif(String title, String body) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("shopping", "Shopping list", NotificationManager.IMPORTANCE_LOW));
        }
        Intent open = new Intent(MainActivity.this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(MainActivity.this, 8, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        android.app.Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new android.app.Notification.Builder(MainActivity.this, "shopping")
                : new android.app.Notification.Builder(MainActivity.this);
        b.setSmallIcon(android.R.drawable.ic_menu_agenda)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new android.app.Notification.BigTextStyle().bigText(body))
                .setOnlyAlertOnce(true)
                .setContentIntent(pi);
        nm.notify(8, b.build());
    }

    public class Bridge {
        @JavascriptInterface public void setCopyable(boolean ok){ copyableTouch=ok; }
        @JavascriptInterface public void setTheme(boolean dark){ runOnUiThread(()->{ int bg=android.graphics.Color.parseColor(dark?"#1C1917":"#FDF6EC"); getWindow().setStatusBarColor(bg); getWindow().setNavigationBarColor(bg); getWindow().getDecorView().setSystemUiVisibility(dark?0:android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR); if(webView!=null) webView.setBackgroundColor(bg); }); }
        @JavascriptInterface public String getPendingTxns(){
            try{
                SharedPreferences p=getSharedPreferences("txn",MODE_PRIVATE);
                org.json.JSONArray arr;
                try{ arr=new org.json.JSONArray(p.getString("pending_json","[]")); }
                catch(Exception e){ arr=new org.json.JSONArray(); }
                String legacy=p.getString("pending","");
                if(!legacy.isEmpty()){
                    for(String x:legacy.split("\n---\n")){
                        String trimmed=x.trim();
                        if(!trimmed.isEmpty()) arr.put(new org.json.JSONObject().put("id",java.util.UUID.randomUUID().toString()).put("body",trimmed));
                    }
                    p.edit().putString("pending_json",arr.toString()).remove("pending").apply();
                }
                return arr.length()>0 ? arr.toString() : "";
            }catch(Exception e){ return ""; }
        }
        @JavascriptInterface public void ackPendingTxns(String idsJson){
            try{
                SharedPreferences p=getSharedPreferences("txn",MODE_PRIVATE);
                org.json.JSONArray ackArr=new org.json.JSONArray(idsJson==null?"[]":idsJson);
                java.util.HashSet<String> acked=new java.util.HashSet<>();
                for(int i=0;i<ackArr.length();i++) acked.add(ackArr.optString(i));
                if(acked.isEmpty()) return;
                org.json.JSONArray arr=new org.json.JSONArray(p.getString("pending_json","[]"));
                org.json.JSONArray keep=new org.json.JSONArray();
                for(int i=0;i<arr.length();i++){
                    org.json.JSONObject obj=arr.optJSONObject(i);
                    if(obj!=null && !acked.contains(obj.optString("id"))) keep.put(obj);
                }
                p.edit().putString("pending_json",keep.toString()).apply();
            }catch(Exception ignored){}
        }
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

        private String saveToDownloads(String folder, String name, String mime, String base64) {
            try {
                String safe = (name == null ? "file" : name)
                        .replaceAll("[^A-Za-z0-9._-]", "-");
                byte[] bytes = Base64.decode(base64 == null ? "" : base64, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                    values.put(MediaStore.Downloads.MIME_TYPE,
                            mime == null ? "application/octet-stream" : mime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH,
                            Environment.DIRECTORY_DOWNLOADS + "/" + folder);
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
                    return "Downloads/" + folder;
                }
                File dir = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), folder);
                if (!dir.exists()) dir.mkdirs();
                try (FileOutputStream out = new FileOutputStream(new File(dir, safe))) {
                    out.write(bytes);
                }
                return "Downloads/" + folder;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface public String saveReceipt(String name, String mime, String base64) {
            return saveToDownloads("Aaja Kati Receipts", name, mime, base64);
        }

        @JavascriptInterface public String saveBinary(String name, String mime, String base64) {
            return saveToDownloads("Aaja Kati", name, mime, base64);
        }

        /**
         * Native receipt preprocessing for OCR: bounds-decode, EXIF rotate,
         * downscale to 1000px and grayscale/contrast in Android instead of
         * allocating several full-size canvases in the WebView renderer.
         * Returns JPEG base64, or "" so JS can use its fallback path.
         */
        @JavascriptInterface public String prepareReceiptImage(String base64) {
            Bitmap bitmap = null;
            Bitmap rotated = null;
            Bitmap scaled = null;
            Bitmap gray = null;
            try {
                byte[] bytes = Base64.decode(base64 == null ? "" : base64, Base64.DEFAULT);
                if (bytes.length == 0 || bytes.length > 12 * 1024 * 1024) return "";
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return "";
                int sample = 1;
                while (Math.max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 1000) sample *= 2;
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sample;
                opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
                bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
                if (bitmap == null) return "";

                int rotation = 0;
                try {
                    ExifInterface exif = new ExifInterface(new ByteArrayInputStream(bytes));
                    int orientation = exif.getAttributeInt(
                            ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                    if (orientation == ExifInterface.ORIENTATION_ROTATE_90) rotation = 90;
                    else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) rotation = 180;
                    else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) rotation = 270;
                } catch (Exception ignored) { }
                if (rotation != 0) {
                    Matrix matrix = new Matrix();
                    matrix.postRotate(rotation);
                    rotated = Bitmap.createBitmap(bitmap, 0, 0,
                            bitmap.getWidth(), bitmap.getHeight(), matrix, true);
                } else {
                    rotated = bitmap;
                }

                int maxSide = Math.max(rotated.getWidth(), rotated.getHeight());
                float scale = maxSide > 1400 ? 1400f / maxSide : 1f;
                int width = Math.max(1, Math.round(rotated.getWidth() * scale));
                int height = Math.max(1, Math.round(rotated.getHeight() * scale));
                scaled = Bitmap.createScaledBitmap(rotated, width, height, true);
                gray = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(gray);
                canvas.drawColor(Color.WHITE);
                Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                ColorMatrix matrix = new ColorMatrix();
                matrix.setSaturation(0f);
                // Mild contrast stretch; hard thresholding destroys blue text.
                ColorMatrix contrast = new ColorMatrix(new float[] {
                        1.25f, 0, 0, 0, -32,
                        0, 1.25f, 0, 0, -32,
                        0, 0, 1.25f, 0, -32,
                        0, 0, 0, 1, 0
                });
                matrix.postConcat(contrast);
                paint.setColorFilter(new ColorMatrixColorFilter(matrix));
                canvas.drawBitmap(scaled, 0, 0, paint);
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                if (!gray.compress(Bitmap.CompressFormat.JPEG, 92, out)) return "";
                return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            } catch (Throwable e) {
                return "";
            } finally {
                if (gray != null && !gray.isRecycled()) gray.recycle();
                if (scaled != null && scaled != rotated && !scaled.isRecycled()) scaled.recycle();
                if (rotated != null && rotated != bitmap && !rotated.isRecycled()) rotated.recycle();
                if (bitmap != null && !bitmap.isRecycled()) bitmap.recycle();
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

        @JavascriptInterface public void updateShoppingNotif(String title, String body, boolean show) {
            runOnUiThread(() -> {
                android.app.NotificationManager nm=(android.app.NotificationManager)getSystemService(NOTIFICATION_SERVICE);
                if(!show){ pendingShopTitle=null; pendingShopBody=null; nm.cancel(8); return; }
                pendingShopTitle=title; pendingShopBody=body;
                if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){ requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},REQ_NOTIF); return; }
                postShoppingNotif(title, body);
            });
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

    private void requestHighRefreshRate() {
        try {
            Display display = (Build.VERSION.SDK_INT >= 30) ? getDisplay() : getWindowManager().getDefaultDisplay();
            if (display == null) return;
            Display.Mode current = display.getMode();
            Display.Mode best = current;
            for (Display.Mode m : display.getSupportedModes()) {
                if (m.getPhysicalWidth() == current.getPhysicalWidth()
                        && m.getPhysicalHeight() == current.getPhysicalHeight()
                        && m.getRefreshRate() > best.getRefreshRate()) {
                    best = m;
                }
            }
            if (best.getModeId() != current.getModeId()) {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.preferredDisplayModeId = best.getModeId();
                getWindow().setAttributes(lp);
            }
        } catch (Exception ignored) { }
    }

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestHighRefreshRate();
        getWindow().setStatusBarColor(Color.parseColor("#FDF6EC"));
        // Target SDK 36 draws edge-to-edge: dark status/nav icons on cream.
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                        | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        getWindow().setNavigationBarColor(Color.parseColor("#FDF6EC"));
        android.widget.FrameLayout root = new android.widget.FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FDF6EC"));
        webView = new WebView(this);
        // Native feel, selective: JS marks copyable user data / typing boxes
        // via Bridge.setCopyable on touchstart. Only those get the native
        // selection/copy menu; tabs/buttons/headings/empty space get nothing.
        // Haptic is JS-driven (navigator.vibrate) only for real long-press
        // options and copyable text, never for UI chrome.
        webView.setHapticFeedbackEnabled(false);
        webView.setOnLongClickListener(v -> !copyableTouch);
        webView.setBackgroundColor(Color.parseColor("#FDF6EC"));
        if (Build.VERSION.SDK_INT >= 26) webView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        root.addView(webView, new android.widget.FrameLayout.LayoutParams(
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT));
        // targetSdk 36 edge-to-edge: adjustResize no longer shrinks WebView for
        // keyboard, so apply IME inset as bottom padding (Gemini audit fix).
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets ime = insets.getInsets(android.view.WindowInsets.Type.ime());
                v.setPadding(0, 0, 0, ime.bottom);
                return insets;
            });
        }
        setContentView(root);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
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
                "if(m&&m.innerHTML){if(window.__aajaCloseModal)window.__aajaCloseModal();else m.innerHTML='';return 'closed';}return 'open';})()",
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

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIF && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED
                && pendingShopTitle != null && pendingShopBody != null) {
            postShoppingNotif(pendingShopTitle, pendingShopBody);
        }
    }
}
