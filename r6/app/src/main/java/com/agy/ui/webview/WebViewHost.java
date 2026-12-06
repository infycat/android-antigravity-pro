package com.agy.ui.webview;

import android.content.Context;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.view.animation.PathInterpolator;
import android.webkit.WebView;

import com.agy.bridge.AndroidBridge;
import com.agy.oauth.OAuthManager;
import com.agy.theme.ThemeManager;
import com.agy.util.CoreUrl;

/**
 * Builds and configures the single WebView that hosts *our* patched UI
 * (assets/web/index.html). The HTML is injected inline but based at the core's
 * https origin. The native object is exposed as `Android`.
 */
public final class WebViewHost {

    public static final String DESKTOP_UA = WebSettingsFactory.DESKTOP_UA;

    public interface Listener {
        void onPageFinished(String url);
    }

    private static final String TAG = "WebViewHost";
    private static final long ORIENTATION_MAX_HOLD_MS = 1800L;
    private static final long ORIENTATION_REVEAL_MS = 180L;

    private final Context context;
    private final ThemeManager theme;
    private final OAuthManager oauth;
    private final AndroidBridge bridge;
    private final WebView webView;
    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private View orientationCurtain;
    private Runnable pendingOrientationWatchdog;
    private int orientationSeq = 0;
    private boolean awaitingOrientationSettle = false;
    private boolean expectedLandscape = false;
    private boolean nativeLayoutReady = false;
    private boolean jsSettledForSeq = false;
    private boolean visualStateRequested = false;
    private View.OnLayoutChangeListener pendingLayoutListener;
    private Runnable pendingPostDrawReveal;
    private int surfaceColor = 0;
    private boolean hasCustomSurfaceColor = false;
    private Listener listener;

    public WebViewHost(Context context, ThemeManager theme, OAuthManager oauth,
                       AndroidBridge bridge, AgyWebChromeClient.FileChooserCallback fileChooserCallback) {
        this.context = context;
        this.theme = theme;
        this.oauth = oauth;
        this.bridge = bridge;
        this.webView = WebViewFactory.create(context, bridge, theme);
        this.webView.setWebChromeClient(new AgyWebChromeClient(
                new PopupWindowHandler(context, oauth), fileChooserCallback));
        this.webView.setWebViewClient(new AgyWebViewClient(
                context, oauth, new LocalAssetServer(), bridge, new Listener() {
            @Override
            public void onPageFinished(String url) {
                if (WebViewHost.this.listener != null) {
                    WebViewHost.this.listener.onPageFinished(url);
                }
            }
        }));
        this.webView.setDownloadListener(new android.webkit.DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimetype, long contentLength) {
                if (com.agy.ui.MainActivity.activeActivity != null) {
                    com.agy.ui.download.FileDownloader.handleDownload(
                            com.agy.ui.MainActivity.activeActivity, webView, url,
                            userAgent, contentDisposition, mimetype, contentLength);
                }
            }
        });
    }

    public WebViewHost(Context context, ThemeManager theme, OAuthManager oauth,
                       AndroidBridge bridge) {
        this(context, theme, oauth, bridge, null);
    }

    public WebView getWebView() {
        return webView;
    }

    /** Releases WebView renderer caches; safe to call repeatedly. */
    public void freeMemory() {
        WebViewLifecycle.freeMemory(webView);
    }

    public void setListener(Listener listener) {
        this.listener = listener;
    }

    public static String startUrl(int port) {
        return CoreUrl.startUrl(port);
    }

    public static String startUrl(int port, String csrfToken) {
        return CoreUrl.startUrl(port, csrfToken);
    }

    public boolean isDesktopMode() {
        return DesktopModePrefs.isDesktopMode(context);
    }

    public void setDesktopMode(boolean enabled) {
        DesktopModePrefs.setDesktopMode(context, enabled);
        webView.post(new Runnable() {
            @Override
            public void run() {
                WebSettingsFactory.applyDesktopMode(webView, enabled);
                webView.reload();
            }
        });
    }

    public boolean hasCustomSurfaceColor() {
        return hasCustomSurfaceColor;
    }

    public int getEffectiveBackgroundColor() {
        return hasCustomSurfaceColor
                ? surfaceColor
                : (theme != null ? theme.getBackgroundColor() : 0xFF101010);
    }

    private boolean isWebViewOriented(boolean landscape) {
        if (webView == null) {
            return false;
        }
        int w = webView.getWidth();
        int h = webView.getHeight();
        return w > 0 && h > 0 && (landscape ? w > h : h >= w);
    }

    public void attachOrientationCurtain(View curtain) {
        this.orientationCurtain = curtain;
    }

    public void setSurfaceColor(int color) {
        this.surfaceColor = color;
        this.hasCustomSurfaceColor = true;
        if (webView != null) {
            webView.setBackgroundColor(color);
        }
        if (orientationCurtain != null && orientationCurtain.getVisibility() == View.VISIBLE) {
            orientationCurtain.setBackgroundColor(color);
        }
    }

    /**
     * Smoothly bridges portrait <-> landscape configuration changes using a
     * JS + Android layout + VisualStateCallback-synchronized native surface curtain
     * so Chromium never exposes stale half-width tiles mid-rotation.
     */
    public void onOrientationChanged(Configuration newConfig, boolean animate) {
        if (webView == null) {
            return;
        }
        int bgColor = getEffectiveBackgroundColor();
        if (hasCustomSurfaceColor) {
            webView.setBackgroundColor(bgColor);
        } else if (theme != null) {
            theme.applyToWebView(webView);
        }
        cancelPendingOrientationAnim();

        final int seq = ++orientationSeq;
        boolean isLandscape = newConfig != null
                && (newConfig.orientation == Configuration.ORIENTATION_LANDSCAPE
                || (newConfig.screenWidthDp > 0 && newConfig.screenHeightDp > 0
                && newConfig.screenWidthDp > newConfig.screenHeightDp));
        String orientationName = isLandscape ? "landscape" : "portrait";
        int widthDp = newConfig != null ? newConfig.screenWidthDp : 0;
        int heightDp = newConfig != null ? newConfig.screenHeightDp : 0;

        expectedLandscape = isLandscape;
        jsSettledForSeq = false;
        visualStateRequested = false;
        nativeLayoutReady = isWebViewOriented(isLandscape);

        webView.setAlpha(1f);
        webView.setScaleX(1f);
        webView.setScaleY(1f);

        boolean nativeManaged = animate && orientationCurtain != null;
        if (nativeManaged) {
            awaitingOrientationSettle = true;
            orientationCurtain.animate().cancel();
            orientationCurtain.setBackgroundColor(bgColor);
            orientationCurtain.setAlpha(1f);
            orientationCurtain.setVisibility(View.VISIBLE);

            if (!nativeLayoutReady) {
                pendingLayoutListener = new View.OnLayoutChangeListener() {
                    @Override
                    public void onLayoutChange(View v, int left, int top, int right, int bottom,
                                               int oldLeft, int oldTop, int oldRight, int oldBottom) {
                        int w = right - left;
                        int h = bottom - top;
                        if (w > 0 && h > 0 && (expectedLandscape ? w > h : h >= w)) {
                            if (pendingLayoutListener != null && webView != null) {
                                webView.removeOnLayoutChangeListener(pendingLayoutListener);
                                pendingLayoutListener = null;
                            }
                            nativeLayoutReady = true;
                            Log.i(TAG, "orientation layoutReady seq=" + seq + " wv=" + w + "x" + h);
                            maybeRequestVisualState(seq);
                        }
                    }
                };
                webView.addOnLayoutChangeListener(pendingLayoutListener);
            }

            pendingOrientationWatchdog = new Runnable() {
                @Override
                public void run() {
                    pendingOrientationWatchdog = null;
                    if (awaitingOrientationSettle && orientationSeq == seq) {
                        revealOrientationCurtain(seq, "watchdog");
                    }
                }
            };
            uiHandler.postDelayed(pendingOrientationWatchdog, ORIENTATION_MAX_HOLD_MS);
        } else if (orientationCurtain != null) {
            awaitingOrientationSettle = false;
            orientationCurtain.setVisibility(View.GONE);
            orientationCurtain.setAlpha(1f);
        }

        Log.i(TAG, "orientation start seq=" + seq + " land=" + isLandscape
                + " wv=" + webView.getWidth() + "x" + webView.getHeight()
                + " layoutReady=" + nativeLayoutReady);

        final String script = "window.__agOnOrientationChanged && window.__agOnOrientationChanged({"
                + "seq:" + seq + ","
                + "orientation:'" + orientationName + "',"
                + "isLandscape:" + isLandscape + ","
                + "widthDp:" + widthDp + ","
                + "heightDp:" + heightDp + ","
                + "nativeManaged:" + nativeManaged
                + "});";
        webView.evaluateJavascript(script, null);
    }

    /** Called by JS after React/swipe_nav/i18n reflow has painted the new orientation. */
    public void onOrientationSettled(int seq) {
        if (!awaitingOrientationSettle || seq < orientationSeq) {
            return;
        }
        jsSettledForSeq = true;
        if (!nativeLayoutReady && isWebViewOriented(expectedLandscape)) {
            nativeLayoutReady = true;
        }
        int w = webView != null ? webView.getWidth() : 0;
        int h = webView != null ? webView.getHeight() : 0;
        Log.i(TAG, "orientation jsSettled seq=" + seq + " layoutReady=" + nativeLayoutReady
                + " wv=" + w + "x" + h);
        maybeRequestVisualState(orientationSeq);
    }

    private void maybeRequestVisualState(final int seq) {
        if (!awaitingOrientationSettle || seq != orientationSeq
                || !nativeLayoutReady || !jsSettledForSeq || visualStateRequested || webView == null) {
            return;
        }
        visualStateRequested = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            webView.postVisualStateCallback(seq, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long requestId) {
                    if (!awaitingOrientationSettle || requestId != orientationSeq || webView == null) {
                        return;
                    }
                    pendingPostDrawReveal = new Runnable() {
                        @Override
                        public void run() {
                            pendingPostDrawReveal = null;
                            if (awaitingOrientationSettle && seq == orientationSeq) {
                                revealOrientationCurtain(seq, "visualState");
                            }
                        }
                    };
                    webView.postOnAnimation(pendingPostDrawReveal);
                }
            });
        } else {
            revealOrientationCurtain(seq, "fallback");
        }
    }

    private void revealOrientationCurtain(int seq, String reason) {
        if (pendingOrientationWatchdog != null) {
            uiHandler.removeCallbacks(pendingOrientationWatchdog);
            pendingOrientationWatchdog = null;
        }
        if (pendingLayoutListener != null && webView != null) {
            webView.removeOnLayoutChangeListener(pendingLayoutListener);
            pendingLayoutListener = null;
        }
        if (pendingPostDrawReveal != null && webView != null) {
            webView.removeCallbacks(pendingPostDrawReveal);
            pendingPostDrawReveal = null;
        }
        awaitingOrientationSettle = false;
        visualStateRequested = false;

        Log.i(TAG, "orientation reveal seq=" + seq + " via=" + reason
                + " wv=" + (webView != null ? webView.getWidth() + "x" + webView.getHeight() : "null"));

        PathInterpolator ease = new PathInterpolator(0.22f, 1f, 0.36f, 1f);
        if (webView != null) {
            webView.animate().cancel();
            webView.setAlpha(1f);
            webView.setScaleX(1f);
            webView.setScaleY(1f);
        }
        if (orientationCurtain != null && orientationCurtain.getVisibility() == View.VISIBLE) {
            orientationCurtain.animate().cancel();
            orientationCurtain.animate()
                    .alpha(0f)
                    .setDuration(ORIENTATION_REVEAL_MS)
                    .setInterpolator(ease)
                    .withEndAction(new Runnable() {
                        @Override
                        public void run() {
                            if (!awaitingOrientationSettle && orientationCurtain != null) {
                                orientationCurtain.setVisibility(View.GONE);
                                orientationCurtain.setAlpha(1f);
                            }
                        }
                    })
                    .start();
        }
    }

    /** Guarantees the WebView is never left obscured after pause/resume or interrupted rotation. */
    public void ensureVisible() {
        cancelPendingOrientationAnim();
        awaitingOrientationSettle = false;
        if (orientationCurtain != null) {
            orientationCurtain.setVisibility(View.GONE);
            orientationCurtain.setAlpha(1f);
        }
        if (webView != null) {
            webView.setAlpha(1f);
            webView.setScaleX(1f);
            webView.setScaleY(1f);
        }
    }

    /** Cancels pending UI animations/callbacks before WebView destruction. */
    public void release() {
        cancelPendingOrientationAnim();
        awaitingOrientationSettle = false;
        orientationCurtain = null;
    }

    private void cancelPendingOrientationAnim() {
        if (pendingOrientationWatchdog != null) {
            uiHandler.removeCallbacks(pendingOrientationWatchdog);
            pendingOrientationWatchdog = null;
        }
        if (pendingLayoutListener != null && webView != null) {
            webView.removeOnLayoutChangeListener(pendingLayoutListener);
            pendingLayoutListener = null;
        }
        if (pendingPostDrawReveal != null && webView != null) {
            webView.removeCallbacks(pendingPostDrawReveal);
            pendingPostDrawReveal = null;
        }
        visualStateRequested = false;
        if (orientationCurtain != null) {
            orientationCurtain.animate().cancel();
        }
        if (webView != null) {
            webView.animate().cancel();
        }
    }

    /** Loads our asset UI with the app config injected ahead of every app script. */
    public void loadApp() {
        AppLoader.load(context, webView, theme, bridge);
    }
}
