package io.github.vbroughus.sudoku;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.Locale;

/**
 * Die native Hülle: ein einziges Fenster mit einer WebView, die das Spiel aus den
 * mitgelieferten Dateien (assets/www) zeigt. Es gibt keinen Netzwerkzugriff.
 */
public final class MainActivity extends Activity {

    /** Erfundene Adresse, unter der die WebView die eigenen Dateien "abruft". */
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";

    private FrameLayout root;
    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        int paper = getColor(R.color.paper);

        root = new FrameLayout(this);
        root.setBackgroundColor(paper);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            applySystemBarPadding(view, insets);
            return insets;
        });

        webView = new WebView(this);
        webView.setBackgroundColor(paper);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);
        settings.setTextZoom(100);

        webView.setWebViewClient(new AssetClient());
        webView.addJavascriptInterface(new Store(), "SudokuStore");
        webView.addJavascriptInterface(new Haptics(), "SudokuHaptics");

        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        webView.loadUrl(START_URL);
    }

    /** Hält das Spiel aus Statusleiste, Navigationsleiste und Kamera-Aussparung heraus. */
    private static void applySystemBarPadding(View view, WindowInsets insets) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Insets bars = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
        } else {
            view.setPadding(
                    insets.getSystemWindowInsetLeft(),
                    insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),
                    insets.getSystemWindowInsetBottom());
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onPause() {
        webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        root.removeView(webView);
        webView.destroy();
        super.onDestroy();
    }

    /** Zurück schliesst zuerst einen offenen Dialog im Spiel, erst dann die App. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        webView.evaluateJavascript(
                "Boolean(window.sudokuBack && window.sudokuBack())",
                handled -> {
                    if (!"true".equals(handled)) {
                        finish();
                    }
                });
    }

    /** Liefert die Spieldateien aus dem App-Paket und lässt nichts anderes laden. */
    private final class AssetClient extends WebViewClient {

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String scheme = uri.getScheme();
            if (!"https".equals(scheme) && !"http".equals(scheme)) {
                return null; // data:, blob: und Ähnliches erledigt die WebView selbst
            }
            if (!HOST.equals(uri.getHost())) {
                return notFound();
            }
            String path = uri.getPath();
            if (path == null || path.isEmpty() || path.equals("/")) {
                path = "/index.html";
            }
            if (path.contains("..")) {
                return notFound();
            }
            try {
                InputStream data = getAssets().open("www" + path);
                String type = mimeType(path);
                boolean text = type.startsWith("text/");
                return new WebResourceResponse(type, text ? "utf-8" : null, data);
            } catch (IOException missing) {
                return notFound();
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            // Das Spiel verlässt seine eigene Seite nie.
            return !HOST.equals(request.getUrl().getHost());
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // Android hat den Seitenprozess beendet (etwa wegen Speichermangel). Ohne diese
            // Behandlung würde die App abstürzen; so baut sie sich neu auf und lädt den Spielstand.
            recreate();
            return true;
        }

        private WebResourceResponse notFound() {
            return new WebResourceResponse(
                    "text/plain", "utf-8", 404, "Not Found",
                    Collections.<String, String>emptyMap(),
                    new ByteArrayInputStream(new byte[0]));
        }

        private String mimeType(String path) {
            String lower = path.toLowerCase(Locale.ROOT);
            if (lower.endsWith(".html")) return "text/html";
            if (lower.endsWith(".js")) return "text/javascript";
            if (lower.endsWith(".css")) return "text/css";
            if (lower.endsWith(".woff2")) return "font/woff2";
            if (lower.endsWith(".png")) return "image/png";
            if (lower.endsWith(".svg")) return "image/svg+xml";
            if (lower.endsWith(".txt")) return "text/plain";
            return "application/octet-stream";
        }
    }

    /**
     * Tippgefühl für das Spiel (im JavaScript als window.SudokuHaptics sichtbar).
     * Nutzt das Berührungs-Feedback des Systems: Es braucht keine Berechtigung und bleibt
     * still, wenn die Haptik in den Android-Einstellungen ausgeschaltet ist.
     */
    private final class Haptics {

        @JavascriptInterface
        public void tick() {
            // Aufrufe aus dem JavaScript kommen nicht auf dem UI-Thread an.
            webView.post(() -> webView.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP));
        }
    }

    /** Spielstand-Ablage für das Spiel (im JavaScript als window.SudokuStore sichtbar). */
    private final class Store {

        private final SharedPreferences prefs = getSharedPreferences("sudoku", MODE_PRIVATE);

        @JavascriptInterface
        public String load() {
            return prefs.getString("state", "");
        }

        @JavascriptInterface
        public void save(String json) {
            prefs.edit().putString("state", json).apply();
        }
    }
}
