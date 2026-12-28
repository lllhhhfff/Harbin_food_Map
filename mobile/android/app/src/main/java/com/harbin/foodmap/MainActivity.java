package com.harbin.foodmap;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends Activity {
    private static final int REQ_SAVE_DOCUMENT = 1001;
    private static final String[] REMOTE_URLS = new String[] {
            "https://gitee.com/lu-haifeng23333/food_map/raw/main/shared/markers.json",
            "https://raw.githubusercontent.com/lllhhhfff/Harbin_food_Map/main/shared/markers.json",
            "https://cdn.jsdelivr.net/gh/lllhhhfff/Harbin_food_Map@main/shared/markers.json"
    };

    private WebView webView;
    private String pendingJson;
    private String pendingName;
    private final AtomicBoolean syncRunning = new AtomicBoolean(false);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(false);
        settings.setBuiltInZoomControls(false);
        settings.setSupportZoom(false);
        settings.setTextZoom(100);

        webView.setBackgroundColor(0xFFDFE6EC);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return url == null || !url.startsWith("file:///android_asset/");
            }
        });
        webView.setWebChromeClient(new WebChromeClient());
        webView.addJavascriptInterface(new Bridge(), "HarbinBridge");

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFFDFE6EC);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(mask, mask);
            }
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
        } else {
            getWindow().setStatusBarColor(0xFFDFE6EC);
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            getWindow().getDecorView().setSystemUiVisibility(flags);
        }

        setContentView(root);
        root.requestApplyInsets();
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{return (window.__handleBack && window.__handleBack()) ? '1' : '0';}catch(e){return '0';}})()",
                value -> {
                    if (value != null && value.contains("1")) {
                        return;
                    }
                    if (webView != null && webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        finish();
                    }
                });
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("HarbinBridge");
            webView.destroy();
        }
        super.onDestroy();
    }

    private File storageFile() {
        return new File(getFilesDir(), "markers.json");
    }

    private String readTextFile(File file) throws Exception {
        try (InputStream in = new FileInputStream(file)) {
            return readAll(in);
        }
    }

    private String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int read;
        while ((read = in.read(buffer)) != -1) {
            out.write(buffer, 0, read);
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private String readAsset(String assetPath) {
        try (InputStream in = getAssets().open(assetPath)) {
            return readAll(in);
        } catch (Exception e) {
            return null;
        }
    }

    private void toast(final String message) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_SAVE_DOCUMENT) return;

        if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingJson != null) {
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                if (out != null) {
                    out.write(pendingJson.getBytes(StandardCharsets.UTF_8));
                    out.flush();
                    toast("提交文件已保存");
                }
            } catch (Exception e) {
                toast("保存失败：" + e.getMessage());
            }
        }
        pendingJson = null;
        pendingName = null;
    }

    private static String sanitizeFileName(String name) {
        String cleaned = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\s]+", "_").trim();
        if (cleaned.isEmpty()) {
            cleaned = "提交-" + System.currentTimeMillis() + ".json";
        }
        if (!cleaned.toLowerCase().endsWith(".json")) {
            cleaned += ".json";
        }
        return cleaned;
    }

    private class Bridge {
        @JavascriptInterface
        public String listMarkers() {
            File file = storageFile();
            if (file.exists()) {
                try {
                    return readTextFile(file);
                } catch (Exception ignored) {
                }
            }
            String seed = readAsset("www/assets/seed-markers.json");
            return seed != null ? seed : "[]";
        }

        @JavascriptInterface
        public boolean saveMarkers(String json) {
            if (json == null) return false;
            File target = storageFile();
            File tmp = new File(getFilesDir(), "markers.json.tmp");
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(json.getBytes(StandardCharsets.UTF_8));
                out.flush();
            } catch (Exception e) {
                return false;
            }
            return tmp.renameTo(target);
        }

        @JavascriptInterface
        public String exportSubmission(String json, String fileName) {
            if (json == null) return "";
            final String safeName = sanitizeFileName(fileName);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                return exportToDownloads(json, safeName);
            }
            pendingJson = json;
            pendingName = safeName;
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("application/json");
                    intent.putExtra(Intent.EXTRA_TITLE, safeName);
                    startActivityForResult(intent, REQ_SAVE_DOCUMENT);
                } catch (Exception e) {
                    toast("无法打开保存窗口，请重试");
                }
            });
            return "请选择保存位置，保存后把文件发给管理员";
        }

        @JavascriptInterface
        public void requestLatestMarkers() {
            if (!syncRunning.compareAndSet(false, true)) {
                postRemoteError("正在同步中，请稍候");
                return;
            }
            new Thread(() -> {
                String lastError = "网络不可用";
                for (int i = 0; i < REMOTE_URLS.length; i++) {
                    try {
                        String body = httpGet(REMOTE_URLS[i], i == 0 ? 5000 : 7000, 9000);
                        if (isMarkerArray(body)) {
                            deliverRemote(body, null);
                            return;
                        }
                        lastError = "返回内容不是有效的标记数据";
                    } catch (UnknownHostException e) {
                        lastError = "无法连接服务器，请检查网络";
                    } catch (SocketTimeoutException e) {
                        lastError = "连接超时，请检查网络后重试";
                    } catch (Exception e) {
                        lastError = e.getMessage() != null ? e.getMessage() : "网络请求失败";
                    }
                }
                deliverRemote(null, "同步失败：" + lastError);
            }, "harbin-sync").start();
        }
    }

    private String httpGet(String urlString, int connectTimeout, int readTimeout) throws Exception {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(urlString);
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(connectTimeout);
            connection.setReadTimeout(readTimeout);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", "HarbinFoodMap-Android/1.1");
            connection.setRequestProperty("Accept", "application/json");
            int code = connection.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) {
                throw new Exception("HTTP " + code);
            }
            try (InputStream in = connection.getInputStream()) {
                String body = readAll(in);
                if (body.length() > 2 * 1024 * 1024) {
                    throw new Exception("数据过大");
                }
                return body;
            }
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private boolean isMarkerArray(String body) {
        if (body == null || body.isEmpty()) return false;
        try {
            JSONArray array = new JSONArray(body);
            return array.length() >= 0;
        } catch (Exception e) {
            return false;
        }
    }

    private void deliverRemote(String json, String error) {
        syncRunning.set(false);
        final String script;
        if (error != null) {
            script = "window.__onRemoteMarkers && window.__onRemoteMarkers(null, " + JSONObject.quote(error) + ");";
        } else {
            script = "window.__onRemoteMarkers && window.__onRemoteMarkers(" + JSONObject.quote(json) + ");";
        }
        runJs(script);
    }

    private void postRemoteError(String error) {
        runJs("window.__onRemoteMarkers && window.__onRemoteMarkers(null, " + JSONObject.quote(error) + ");");
    }

    private void runJs(final String script) {
        runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(script, null);
            }
        });
    }

    private String exportToDownloads(String json, String fileName) {
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/HarbinMap");

            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) return "导出失败：无法写入下载目录";

            try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                if (out == null) return "导出失败：无法写入下载目录";
                out.write(json.getBytes(StandardCharsets.UTF_8));
                out.flush();
            }

            try {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("application/json");
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.putExtra(Intent.EXTRA_SUBJECT, fileName);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> {
                    try {
                        startActivity(Intent.createChooser(send, "把提交文件发给管理员"));
                    } catch (Exception ignored) {
                    }
                });
            } catch (Exception ignored) {
            }

            return "已保存到 手机存储/Download/HarbinMap/" + fileName + "，可在微信或 QQ 中通过「文件」发送给管理员";
        } catch (Exception e) {
            return "导出失败：" + e.getMessage();
        }
    }
}
