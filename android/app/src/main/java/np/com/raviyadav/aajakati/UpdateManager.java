package np.com.raviyadav.aajakati;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.ProgressDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.DigestOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Signed update channel.
 * Basic updates: small web bundle (index/styles/app) downloaded OTA,
 * hash + RSA-signature verified, applied without reinstalling the APK.
 * Feature updates: full signed APK downloaded, hash verified, then handed
 * to Android's installer. User data is never sent anywhere. */
public final class UpdateManager {
    static final String MANIFEST_URL = "https://aaja-kati.pages.dev/update.json";
    static final int BUNDLED_BASIC_CODE = 464;
    static final String BUNDLED_BASIC_VERSION = "4.0.64";
    private static final String PUBLIC_KEY_B64 = "MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAoygc0Q7vI3jSmU4BcIUlPpUU3l0/0rrNK7lygsBrr63UihfID5UUZKAwgBIJ3M3QIISRxcIOyhjgmEhmcwSXkkpICP0fuRFpDBm002p39HSMXK1Ppk8yE+WistY10tc6tdVTdwzGPAh2tBtp9Dqqtix9HYAB89rWRSDIoG/cAhYjEvLkuIBhllPdqqoMrgySuJG7gCBqHIQ+lv6l8nK6SWC/wtkbWPaXKtE7vsNkdoc7QT04VaiYrp4xmPxnYhG2Sxc9A2qY61MWtZ/PwztP97PzOAx7S9BIc3gsHzT+hHX0QId1bhF4S0e5Ah7XGheVBu204dNXQs09mDtS3t4sbesqabVUU41CSL2jwGj/5L4hKhd0tItlHYOc4k2zC/LlwDJ0h6Tn4zPmlFnWd9xsAk8SrfErtJq+c57GF9XLS7rYwTD5IAI5jhhoQFmDWoWVvxNr9VsrnP3L/PVdnnJ8dGEBqeOKUsFgNGx/1KyG5yq2M1L9YyFrv+SKYR3MrAjNAgMBAAE=";
    private static final Set<String> BASIC_FILES = new HashSet<>();
    static {
        BASIC_FILES.add("index.html");
        BASIC_FILES.add("styles.css");
        BASIC_FILES.add("app.js");
    }

    private static final ExecutorService EXEC = Executors.newSingleThreadExecutor();
    private static boolean alive(Activity a){ return a!=null && !a.isFinishing() && !a.isDestroyed(); }
    private UpdateManager() { }

    static int nativeCode(Activity a) {
        try {
            PackageInfo info = a.getPackageManager().getPackageInfo(a.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28
                    ? (int) info.getLongVersionCode() : info.versionCode;
        } catch (Exception e) { return 0; }
    }
    static String nativeVersion(Activity a) {
        try {
            return a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionName;
        } catch (Exception e) { return ""; }
    }
    private static SharedPreferences prefs(Activity a) {
        return a.getSharedPreferences("aaja-kati-updates", Activity.MODE_PRIVATE);
    }
    static int currentBasicCode(Activity a) {
        return Math.max(BUNDLED_BASIC_CODE, prefs(a).getInt("otaCode", 0));
    }
    static String currentBasicVersion(Activity a) {
        int code = prefs(a).getInt("otaCode", 0);
        return code > BUNDLED_BASIC_CODE
                ? prefs(a).getString("otaVersion", BUNDLED_BASIC_VERSION)
                : BUNDLED_BASIC_VERSION;
    }
    static String infoJson(Activity a) {
        try {
            return new JSONObject()
                    .put("nativeVersion", nativeVersion(a))
                    .put("nativeCode", nativeCode(a))
                    .put("basicVersion", currentBasicVersion(a))
                    .put("basicCode", currentBasicCode(a))
                    .put("otaApplied", prefs(a).getInt("otaCode", 0) > BUNDLED_BASIC_CODE)
                    .toString();
        } catch (Exception e) { return "{}"; }
    }
    static void resetOta(Activity a, Runnable reload) {
        prefs(a).edit().remove("otaCode").remove("otaVersion").remove("otaHashes").apply();
        Toast.makeText(a, "Basic OTA reset to bundled version", Toast.LENGTH_SHORT).show();
        reload.run();
    }

    /** Returns OTA index HTML with CSS/JS inlined, or null to use bundled assets.
     * Base URL stays file:///android_asset/ so localStorage/IndexedDB origin
     * (and therefore the user's hisab) is unchanged. */
    static String otaHtml(Activity a) {
        try {
            int code = prefs(a).getInt("otaCode", 0);
            if (code <= BUNDLED_BASIC_CODE) return null;
            File dir = new File(a.getFilesDir(), "ota/" + code);
            JSONObject hashes = new JSONObject(prefs(a).getString("otaHashes", "{}"));
            String index = readVerified(new File(dir, "index.html"), hashes.optString("index.html"));
            String styles = readVerified(new File(dir, "styles.css"), hashes.optString("styles.css"));
            String app = readVerified(new File(dir, "app.js"), hashes.optString("app.js"));
            if (index == null || styles == null || app == null) return null;
            index = index.replace("<link rel=\"stylesheet\" href=\"styles.css\">",
                    "<style>" + styles.replace("</style>", "<\\/style>") + "</style>");
            index = index.replace("<script src=\"app.js\"></script>",
                    "<script>" + app.replace("</script>", "<\\/script>") + "</script>");
            return index;
        } catch (Exception e) { return null; }
    }
    private static String readVerified(File file, String expectedSha) throws Exception {
        if (!file.isFile() || expectedSha == null || expectedSha.isEmpty()) return null;
        byte[] bytes = Files.readAllBytes(file.toPath());
        if (!sha256(bytes).equalsIgnoreCase(expectedSha)) return null;
        return new String(bytes, StandardCharsets.UTF_8);
    }

    /** Fresh install: no update prefs and no app prefs yet, so there is no
     * hisab to back up. Existing users always have one of the two. */
    private static boolean isFreshInstall(Activity a) {
        return prefs(a).getAll().isEmpty()
                && a.getSharedPreferences("aaja-kati", Activity.MODE_PRIVATE)
                        .getAll().isEmpty();
    }

    static void check(Activity a, boolean manual, Runnable reload) {
        EXEC.execute(() -> {
            // First launch after a fresh install: apply a basic update
            // silently and defer a feature prompt to the next launch, so a
            // new user is not asked to back up an empty hisab. Manual checks
            // always show the dialog.
            boolean fresh = !manual && isFreshInstall(a);
            prefs(a).edit().putBoolean("launchedBefore", true).apply();
            try {
                JSONObject manifest = new JSONObject(fetchText(
                        MANIFEST_URL + "?t=" + System.currentTimeMillis()));
                verifySignature(manifest);
                JSONObject basic = manifest.getJSONObject("basic");
                JSONObject feature = manifest.getJSONObject("feature");
                int featureCode = feature.getInt("code");
                int basicCode = basic.getInt("code");
                int skippedFeature = prefs(a).getInt("skippedFeatureCode", 0);
                boolean showFeature = featureCode > nativeCode(a) && (manual || featureCode > skippedFeature);
                if (showFeature) {
                    if (!fresh) a.runOnUiThread(() -> { if (alive(a)) showFeatureDialog(a, feature); });
                } else if (basicCode > currentBasicCode(a)
                        && basic.optInt("minNativeCode", 0) <= nativeCode(a)) {
                    if (fresh) {
                        downloadBasic(a, basic);
                        a.runOnUiThread(() -> { if (alive(a)) reload.run(); });
                    } else
                    a.runOnUiThread(() -> { if (!alive(a)) return; new AlertDialog.Builder(a)
                            .setTitle("Basic update available")
                            .setMessage("Aaja Kati basic update " + basic.optString("version")
                                    + " is ready over the air."
                                    + "\n\n" + basic.optString("notes")
                                    + "\n\nDownload a backup before updating?")
                            .setPositiveButton("Update now", (d, w) ->
                                    EXEC.execute(() -> {
                                        try {
                                            downloadBasic(a, basic);
                                            a.runOnUiThread(() -> { if (!alive(a)) return; new AlertDialog.Builder(a)
                                                    .setTitle("Basic update ready")
                                                    .setMessage("Restart the app view now?")
                                                    .setPositiveButton("Restart now",
                                                            (d2, w2) -> reload.run())
                                                    .setNegativeButton("Later", null)
                                                    .show(); });
                                        } catch (Exception e) {
                                            a.runOnUiThread(() -> { if (alive(a)) Toast.makeText(a,
                                                    "Update download failed. Try again.",
                                                    Toast.LENGTH_LONG).show(); });
                                        }
                                    }))
                            .setNeutralButton("Download backup", (d, w) -> {
                                if (a instanceof MainActivity) {
                                    ((MainActivity) a).downloadBackup();
                                }
                            })
                            .setNegativeButton("Later", null)
                            .show(); });
                } else if (manual) {
                    a.runOnUiThread(() -> { if (alive(a)) Toast.makeText(a,
                            "Aaja Kati is up to date", Toast.LENGTH_SHORT).show(); });
                }
            } catch (Exception e) {
                if (manual) a.runOnUiThread(() -> { if (alive(a)) Toast.makeText(a,
                        "Update check failed. Check internet and try again.",
                        Toast.LENGTH_LONG).show(); });
            }
        });
    }

    private static void showFeatureDialog(Activity a, JSONObject feature) {
        int code = feature.optInt("code", 0);
        new AlertDialog.Builder(a)
                .setTitle("Feature update available")
                .setMessage("Aaja Kati " + feature.optString("version")
                        + " is a feature update, so it installs as an APK file."
                        + "\n\n" + feature.optString("notes")
                        + "\n\nYour hisab stays on this phone. Install over the old app; "
                        + "do not uninstall first."
                        + "\n\nDownload a backup before updating?")
                .setPositiveButton("Download & install", (d, w) -> downloadFeature(a, feature))
                .setNeutralButton("Download backup", (d, w) -> {
                    if (a instanceof MainActivity) ((MainActivity) a).downloadBackup();
                })
                .setNegativeButton("Later", (d, w) -> {
                    if (code > 0) prefs(a).edit().putInt("skippedFeatureCode", code).apply();
                })
                .show();
    }

    private static void downloadBasic(Activity a, JSONObject basic) throws Exception {
        int code = basic.getInt("code");
        JSONArray files = basic.getJSONArray("files");
        if (files.length() != BASIC_FILES.size()) throw new Exception("bad basic bundle");
        File tmp = new File(a.getFilesDir(), "ota/tmp-" + code);
        deleteRecursively(tmp);
        if (!tmp.mkdirs()) throw new Exception("cannot create ota dir");
        JSONObject hashes = new JSONObject();
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < files.length(); i++) {
            JSONObject f = files.getJSONObject(i);
            String path = f.getString("path");
            if (!BASIC_FILES.contains(path) || !seen.add(path)) throw new Exception("bad path");
            byte[] bytes = fetchBytes(f.getString("url"), 2_000_000);
            String sha = f.getString("sha256");
            if (!sha256(bytes).equalsIgnoreCase(sha)) throw new Exception("hash mismatch");
            try (OutputStream out = new FileOutputStream(new File(tmp, path))) {
                out.write(bytes);
            }
            hashes.put(path, sha);
        }
        File dest = new File(a.getFilesDir(), "ota/" + code);
        deleteRecursively(dest);
        if (!tmp.renameTo(dest)) throw new Exception("cannot apply ota");
        prefs(a).edit().putInt("otaCode", code)
                .putString("otaVersion", basic.optString("version"))
                .putString("otaHashes", hashes.toString()).apply();
        File otaRoot=new File(a.getFilesDir(),"ota"); File[] oldDirs=otaRoot.listFiles();
        if(oldDirs!=null) for(File d:oldDirs){ if(!d.getName().equals(String.valueOf(code))) deleteRecursively(d); }
    }

    private static void downloadFeature(Activity a, JSONObject feature) {
        if (!alive(a)) return;
        ProgressDialog progress = new ProgressDialog(a);
        progress.setMessage("Downloading Aaja Kati " + feature.optString("version") + "…");
        progress.setCancelable(false);
        progress.show();
        EXEC.execute(() -> {
            try {
                File dir = new File(a.getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("cache dir");
                File apk = new File(dir, "update.apk");
                String gotSha = downloadToFile(feature.getString("apkUrl"), apk, 40_000_000);
                if (!gotSha.equalsIgnoreCase(feature.getString("sha256"))) { apk.delete(); throw new Exception("APK hash mismatch"); }
                a.runOnUiThread(() -> { if(alive(a)){ try{ progress.dismiss(); }catch(Exception ignored){} installApk(a); } });
            } catch (Exception e) {
                a.runOnUiThread(() -> {
                    if (alive(a)) {
                        try { progress.dismiss(); } catch (Exception ignored) { }
                        Toast.makeText(a, "Update download failed. Try again.",
                                Toast.LENGTH_LONG).show();
                    }
                });
            }
        });
    }

    private static String downloadToFile(String url, File dest, int maxBytes) throws Exception {
        String current=url;
        for(int redirects=0; redirects<6; redirects++){
            if(!current.startsWith("https://")) throw new Exception("https only");
            HttpURLConnection conn=(HttpURLConnection)new URL(current).openConnection();
            conn.setConnectTimeout(15000); conn.setReadTimeout(60000); conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("User-Agent","AajaKati-Android");
            int status=conn.getResponseCode();
            if(status>=300 && status<400){ String loc=conn.getHeaderField("Location"); conn.disconnect(); if(loc==null) throw new Exception("bad redirect"); current=new URL(new URL(current),loc).toString(); continue; }
            if(status!=200) throw new Exception("HTTP "+status);
            MessageDigest md=MessageDigest.getInstance("SHA-256");
            try(InputStream in=conn.getInputStream(); DigestOutputStream out=new DigestOutputStream(new FileOutputStream(dest),md)){
                byte[] buf=new byte[16384]; int total=0,read;
                while((read=in.read(buf))!=-1){ total+=read; if(total>maxBytes) throw new Exception("download too large"); out.write(buf,0,read); }
            } finally { conn.disconnect(); }
            StringBuilder sb=new StringBuilder(); for(byte b:md.digest()) sb.append(String.format("%02x",b)); return sb.toString();
        }
        throw new Exception("too many redirects");
    }
    private static void installApk(Activity a) {
        if (Build.VERSION.SDK_INT >= 26
                && !a.getPackageManager().canRequestPackageInstalls()) {
            Toast.makeText(a, "Allow install from Aaja Kati, then tap update again",
                    Toast.LENGTH_LONG).show();
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + a.getPackageName()));
            try { a.startActivity(settings); } catch (Exception ignored) { }
            return;
        }
        Uri uri = Uri.parse("content://" + a.getPackageName() + ".fileprovider/update.apk");
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_ACTIVITY_NEW_TASK);
        try { a.startActivity(intent); }
        catch (Exception e) {
            Toast.makeText(a, "Could not open installer", Toast.LENGTH_LONG).show();
        }
    }

    private static void verifySignature(JSONObject m) throws Exception {
        JSONObject basic = m.getJSONObject("basic");
        JSONObject feature = m.getJSONObject("feature");
        StringBuilder canonical = new StringBuilder();
        canonical.append(m.getInt("schema")).append('|')
                .append(basic.getInt("code")).append('|')
                .append(basic.getString("version")).append('|')
                .append(basic.optInt("minNativeCode", 0)).append('|');
        JSONArray files = basic.getJSONArray("files");
        for (int i = 0; i < files.length(); i++) {
            JSONObject f = files.getJSONObject(i);
            canonical.append(f.getString("path")).append(':')
                    .append(f.getString("sha256")).append(';');
        }
        canonical.append('|').append(feature.getInt("code")).append('|')
                .append(feature.getString("version")).append('|')
                .append(feature.getString("apkUrl")).append('|')
                .append(feature.getString("sha256"));
        byte[] keyBytes = Base64.decode(PUBLIC_KEY_B64, Base64.DEFAULT);
        PublicKey key = KeyFactory.getInstance("RSA")
                .generatePublic(new X509EncodedKeySpec(keyBytes));
        Signature sig = Signature.getInstance("SHA256withRSA");
        sig.initVerify(key);
        sig.update(canonical.toString().getBytes(StandardCharsets.UTF_8));
        if (!sig.verify(Base64.decode(m.getString("signature"), Base64.DEFAULT))) {
            throw new Exception("bad update signature");
        }
    }

    private static String fetchText(String url) throws Exception {
        return new String(fetchBytes(url, 200_000), StandardCharsets.UTF_8);
    }
    private static byte[] fetchBytes(String url, int maxBytes) throws Exception {
        String current = url;
        for (int redirects = 0; redirects < 6; redirects++) {
            if (!current.startsWith("https://")) throw new Exception("https only");
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(60000);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("User-Agent", "AajaKati-Android");
            int status = conn.getResponseCode();
            if (status >= 300 && status < 400) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null) throw new Exception("bad redirect");
                current = new URL(new URL(current), location).toString();
                continue;
            }
            if (status != 200) throw new Exception("HTTP " + status);
            try (InputStream in = conn.getInputStream();
                 java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream()) {
                byte[] buffer = new byte[16384];
                int total = 0, read;
                while ((read = in.read(buffer)) != -1) {
                    total += read;
                    if (total > maxBytes) throw new Exception("download too large");
                    out.write(buffer, 0, read);
                }
                return out.toByteArray();
            } finally { conn.disconnect(); }
        }
        throw new Exception("too many redirects");
    }
    private static String sha256(byte[] bytes) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
        StringBuilder sb = new StringBuilder();
        for (byte b : digest) sb.append(String.format("%02x", b));
        return sb.toString();
    }
    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteRecursively(child);
        file.delete();
    }
}
