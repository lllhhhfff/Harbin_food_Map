package com.harbin.foodmap;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private static final int REQ_SAVE_DOCUMENT = 1001;

    private WebView webView;
    private String pendingJson;
    private String pendingName;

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
        setContentView(webView);
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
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
