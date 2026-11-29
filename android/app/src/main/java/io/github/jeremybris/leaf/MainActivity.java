package io.github.jeremybris.leaf;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.system.Os;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.core.content.FileProvider;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Leaf Book Library on Android. Leaf's own program (the one that runs under Electron on Windows) runs here in the Node runtime packed with
 * the app; this screen is the window: a web view on the page that program serves to this phone only (127.0.0.1). What only the phone can do
 * is offered to the page as window.LeafNative: fullscreen, opening a link, the permission to read the phone's files, reading aloud, and
 * installing an update.
 */
public class MainActivity extends Activity {
    static {
        System.loadLibrary("node");
        System.loadLibrary("leafnode");
    }

    private static final String TAG = "Leaf";
    private static boolean nodeStarted = false;   // Node can be started once in a process; the activity may be made again in the same process
    private static volatile String pageUrl = null;
    private static NativeService nativeService = null;   // the colorization model and pictures, for Leaf's program (kept for the life of the process, like Node)

    private WebView web;
    private TextView status;
    private FrameLayout root;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private ValueCallback<Uri[]> fileCallback;
    private TextToSpeech speech;
    private boolean speechReady = false;
    private final Handler main = new Handler(Looper.getMainLooper());

    public native Integer startNodeWithArguments(String[] arguments);

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#10151B"));
        status = new TextView(this);
        status.setTextColor(Color.parseColor("#9AA7A1"));
        status.setTextSize(16);
        status.setGravity(Gravity.CENTER);
        status.setText("Opening Leaf…");
        root.addView(status, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        makeWebView();
        new Thread(this::prepareAndStart, "leaf-start").start();
    }

    // ---- Leaf's files: packed as one zip in the app, unpacked into the app's own storage when the app is new or was updated ----
    private void prepareAndStart() {
        try {
            File home = new File(getFilesDir(), "leaf"), data = new File(getFilesDir(), "data"), cache = new File(getCacheDir(), "leaf");
            // (which app this is: when it was installed or updated, and the app's own file, so that files of an earlier build are never run by a later one)
            android.content.pm.PackageInfo installed = getPackageManager().getPackageInfo(getPackageName(), 0);
            File apk = new File(getApplicationInfo().sourceDir);
            String stamp = installed.lastUpdateTime + ":" + installed.versionName + ":" + apk.length() + ":" + apk.lastModified();
            SharedPreferences prefs = getSharedPreferences("leaf", MODE_PRIVATE);
            synchronized (MainActivity.class) {   // (the activity made a second time while the first is still unpacking waits for it: one unpacking, one Node)
            if (!nodeStarted && (!stamp.equals(prefs.getString("unpackedFrom", "")) || !new File(home, "android/node/main-android.cjs").exists())) {
                say("Getting Leaf ready (only after an install or an update)…");
                prefs.edit().remove("unpackedFrom").apply();   // (cut short, it is done again)
                deleteAll(home);
                unzipAsset("leaf.zip", home);
                prefs.edit().remove("unpacked").putString("unpackedFrom", stamp).apply();
            }
            data.mkdirs();
            cache.mkdirs();
            if (!nodeStarted) {
                nodeStarted = true;
                File shared = Environment.getExternalStorageDirectory();
                Os.setenv("LEAF_ANDROID_DATA", data.getAbsolutePath(), true);
                Os.setenv("LEAF_ANDROID_CACHE", cache.getAbsolutePath(), true);
                Os.setenv("LEAF_ANDROID_SHARED", shared.getAbsolutePath(), true);
                try { nativeService = new NativeService(); Os.setenv("LEAF_ANDROID_NATIVE", nativeService.address(), true); } catch (Throwable error) { Log.w(TAG, "the native service could not start: colorization will not be there", error); }
                Os.setenv("TMPDIR", cache.getAbsolutePath(), true);
                Os.setenv("HOME", data.getAbsolutePath(), true);
                new File(data, "leaf-url.txt").delete();
                final String script = new File(home, "android/node/main-android.cjs").getAbsolutePath();
                Thread node = new Thread(null, () -> startNodeWithArguments(new String[]{"node", "--max-old-space-size=1024", "-r", new File(home, "android/node/polyfills.cjs").getAbsolutePath(), script}), "leaf-node", 16L * 1024 * 1024);
                node.start();
            }
            }
            File note = new File(data, "leaf-url.txt");
            for (int tries = 0; pageUrl == null && tries < 600; tries++) {
                if (note.exists() && note.length() > 0) {
                    try (FileInputStream in = new FileInputStream(note)) {
                        byte[] bytes = new byte[(int) note.length()];
                        int read = in.read(bytes);
                        String url = new String(bytes, 0, Math.max(0, read), StandardCharsets.UTF_8).trim();
                        if (url.startsWith("http://127.0.0.1:")) pageUrl = url;
                    }
                }
                if (pageUrl == null) Thread.sleep(100);
            }
            if (pageUrl == null) { say("Leaf could not start. Close the app and open it again."); return; }
            main.post(() -> { web.loadUrl(pageUrl); });
        } catch (Throwable error) {
            Log.e(TAG, "start failed", error);
            say("Leaf could not start: " + error.getMessage());
        }
    }

    private void say(String text) { main.post(() -> status.setText(text)); }

    private static void deleteAll(File file) {
        File[] inside = file.listFiles();
        if (inside != null) for (File item : inside) deleteAll(item);
        file.delete();
    }

    private void unzipAsset(String name, File target) throws Exception {
        target.mkdirs();
        String base = target.getCanonicalPath() + File.separator;
        byte[] buffer = new byte[1 << 16];
        try (InputStream raw = getAssets().open(name); ZipInputStream zip = new ZipInputStream(new BufferedInputStream(raw, 1 << 16))) {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
                File out = new File(target, entry.getName());
                if (!out.getCanonicalPath().startsWith(base)) continue;   // (a name that would leave the folder)
                if (entry.isDirectory()) { out.mkdirs(); continue; }
                File parent = out.getParentFile();
                if (parent != null) parent.mkdirs();
                try (OutputStream to = new FileOutputStream(out)) { for (int count; (count = zip.read(buffer)) > 0; ) to.write(buffer, 0, count); }
            }
        }
    }

    // ---- the window ----
    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private void makeWebView() {
        // (a build made for testing can be looked into from a computer; the published app cannot)
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#10151B"));
        web.setVisibility(View.INVISIBLE);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setTextZoom(100);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " LeafAndroid/" + versionName());
        web.addJavascriptInterface(new Native(), "LeafNative");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("127.0.0.1".equals(uri.getHost())) return false;
                openOutside(uri.toString());   // anything that is not Leaf's own page opens in the phone's browser
                return true;
            }
            @Override
            public void onPageFinished(WebView view, String url) {
                web.setVisibility(View.VISIBLE);
                status.setVisibility(View.GONE);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {   // an element of the page asked for fullscreen
                if (customView != null) { callback.onCustomViewHidden(); return; }
                customView = view; customViewCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                immersive(true);
            }
            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                root.removeView(customView); customView = null;
                if (customViewCallback != null) customViewCallback.onCustomViewHidden();
                customViewCallback = null;
                immersive(false);
            }
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {   // a "choose a file" box of the page (a cover picture)
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try { startActivityForResult(params.createIntent(), 41); } catch (ActivityNotFoundException error) { fileCallback = null; return false; }
                return true;
            }
        });
        root.addView(web, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private String versionName() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception error) { return "0"; } }

    private void immersive(boolean on) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller == null) return;
            if (on) { controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); controller.hide(WindowInsets.Type.systemBars()); }
            else controller.show(WindowInsets.Type.systemBars());
        } else {
            getWindow().getDecorView().setSystemUiVisibility(on ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE : View.SYSTEM_UI_FLAG_VISIBLE);
        }
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web.evaluateJavascript("fetch('/__leaf/fullscreen',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({on:" + on + "})}).catch(()=>{})", null);
    }

    private void openOutside(String url) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception error) { Log.w(TAG, "could not open " + url); }
    }

    private boolean canReadFiles() {
        if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
        return checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private void askForFiles() {
        if (canReadFiles()) return;
        if (Build.VERSION.SDK_INT >= 30) {
            try { startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName()))); }
            catch (Exception error) { try { startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)); } catch (Exception ignored) { } }
        } else requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE, Manifest.permission.READ_EXTERNAL_STORAGE}, 42);
    }

    /** What the page may ask of the phone (window.LeafNative). Every method is called on a thread of the web view. */
    private class Native {
        @JavascriptInterface public void setFullscreen(boolean on) { main.post(() -> immersive(on)); }
        @JavascriptInterface public void openExternal(String url) { if (url != null && (url.startsWith("https://") || url.startsWith("http://") || url.startsWith("mailto:"))) main.post(() -> openOutside(url)); }
        @JavascriptInterface public void quit() { main.post(() -> moveTaskToBack(true)); }
        @JavascriptInterface public boolean canReadFiles() { return MainActivity.this.canReadFiles(); }
        @JavascriptInterface public void askStorage() { main.post(MainActivity.this::askForFiles); }
        @JavascriptInterface public String version() { return versionName(); }

        // Reading aloud with the phone's own voice (the web view has no speechSynthesis of its own).
        @JavascriptInterface public boolean speak(String text, float rate, String id) {
            if (speech == null || !speechReady || text == null) return false;
            speech.setSpeechRate(rate > 0 ? rate : 1f);
            return speech.speak(text, TextToSpeech.QUEUE_ADD, null, id) == TextToSpeech.SUCCESS;
        }
        @JavascriptInterface public void stopSpeaking() { if (speech != null) speech.stop(); }
        @JavascriptInterface public boolean speechReady() { return speechReady; }

        // An update that Leaf downloaded (an .apk in the app's cache): Android is asked to install it.
        @JavascriptInterface public boolean installUpdate(String path) {
            try {
                File file = new File(path).getCanonicalFile(), updates = new File(getCacheDir(), "updates").getCanonicalFile();
                if (!file.getPath().startsWith(updates.getPath() + File.separator) || !file.getName().endsWith(".apk") || !file.exists()) return false;
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", file);
                Intent intent = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                main.post(() -> { try { startActivity(intent); } catch (Exception error) { Log.w(TAG, "install", error); } });
                return true;
            } catch (Exception error) { return false; }
        }
    }

    private void startSpeech() {
        if (speech != null) return;
        speech = new TextToSpeech(getApplicationContext(), result -> {
            speechReady = result == TextToSpeech.SUCCESS;
            if (speechReady) {
                speech.setLanguage(Locale.getDefault());
                speech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) { tell("start", id); }
                    @Override public void onDone(String id) { tell("end", id); }
                    @Override public void onError(String id) { tell("error", id); }
                    private void tell(String what, String id) { main.post(() -> web.evaluateJavascript("window.__leafSpeech&&window.__leafSpeech(" + org.json.JSONObject.quote(what) + "," + org.json.JSONObject.quote(id) + ")", null)); }
                });
            }
        });
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == 41 && fileCallback != null) { fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data)); fileCallback = null; }
    }

    @Override
    protected void onResume() {
        super.onResume();
        startSpeech();
        if (web != null) { web.onResume(); web.evaluateJavascript("window.dispatchEvent(new Event('leaf-android-resume'))", null); }
    }

    @Override
    protected void onPause() { if (web != null) web.onPause(); super.onPause(); }

    @Override
    protected void onDestroy() { if (speech != null) { speech.shutdown(); speech = null; } super.onDestroy(); }

    /** Back: first whatever is open in the page closes (a menu, a dialog, the reader), as Escape does on Windows; with nothing open, Leaf goes to the background. */
    @Override
    public void onBackPressed() {
        if (customView != null) { web.getWebChromeClient().onHideCustomView(); return; }
        if (web == null || pageUrl == null) { moveTaskToBack(true); return; }
        web.evaluateJavascript("(window.__leafBack?window.__leafBack():false)", handled -> { if (!"true".equals(handled)) moveTaskToBack(true); });
    }
}
