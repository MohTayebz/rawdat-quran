package dz.rawdat.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.*;
import android.widget.Toast;
import androidx.webkit.WebViewAssetLoader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private static final int PICK = 1, SAVE = 2;
    private WebView web;
    private ValueCallback<Uri[]> picker;
    private String pending;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        final WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return assets.shouldInterceptRequest(r.getUrl());
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if ("tel".equals(r.getUrl().getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_DIAL, r.getUrl())); }
                    catch (android.content.ActivityNotFoundException e) { Toast.makeText(MainActivity.this, "لا يمكن الاتصال من هذا الجهاز", Toast.LENGTH_LONG).show(); }
                    return true;
                }
                return !"appassets.androidplatform.net".equals(r.getUrl().getHost());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picker != null) picker.onReceiveValue(null);
                picker = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                startActivityForResult(i, PICK);
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        web.loadUrl("https://appassets.androidplatform.net/assets/index.html");
    }

    private class Bridge {
        @JavascriptInterface
        public void pushOn() {
            runOnUiThread(() -> Push.on(MainActivity.this,
                    t -> web.evaluateJavascript("window.onPushToken&&onPushToken(" + org.json.JSONObject.quote(t) + ")", null)));
        }
        @JavascriptInterface
        public void pushOff() { runOnUiThread(Push::off); }
        @JavascriptInterface
        public void copy(final String text) {
            runOnUiThread(() -> ((android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE))
                    .setPrimaryClip(android.content.ClipData.newPlainText("code", text)));
        }
        @JavascriptInterface
        public void print(final String title) {
            runOnUiThread(() -> ((PrintManager) getSystemService(PRINT_SERVICE))
                    .print(title, web.createPrintDocumentAdapter(title), new PrintAttributes.Builder()
                            .setMediaSize(PrintAttributes.MediaSize.ISO_A4).build()));
        }
        @JavascriptInterface
        public void save(final String name, final String text) {
            runOnUiThread(() -> {
                pending = text;
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("application/json")
                        .putExtra(Intent.EXTRA_TITLE, name), SAVE);
            });
        }
    }

    /* لتسجيل دخول الأستاذ وخروجه عند فتح التطبيق وإغلاقه */
    @Override
    protected void onStart() {
        super.onStart();
        web.evaluateJavascript("window.presence&&presence(true)", null);
    }

    @Override
    protected void onStop() {
        web.evaluateJavascript("window.presence&&presence(false)", null);
        super.onStop();
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == PICK && picker != null) {
            picker.onReceiveValue(uri == null ? null : new Uri[]{uri});
            picker = null;
        } else if (code == SAVE && uri != null && pending != null) {
            try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                out.write(pending.getBytes(StandardCharsets.UTF_8));
                Toast.makeText(this, "حُفظت النسخة الاحتياطية", Toast.LENGTH_LONG).show();
            } catch (Exception e) {
                Toast.makeText(this, "تعذّر حفظ الملف", Toast.LENGTH_LONG).show();
            }
            pending = null;
        }
    }
}
