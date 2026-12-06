package com.agy.ui.webview;

import android.content.Context;
import android.os.Build;
import android.view.MotionEvent;
import android.view.View;
import android.webkit.WebView;

import com.agy.BuildConfig;
import com.agy.bridge.AndroidBridge;
import com.agy.theme.ThemeManager;

/** Creates and hardware-configures the host WebView. */
public final class WebViewFactory {

    private WebViewFactory() {
    }

    /** One policy for all WebViews; public builds never expose a devtools socket. */
    public static void configureDebugging() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            WebView.setWebContentsDebuggingEnabled(BuildConfig.WEBVIEW_DEBUGGING_ENABLED);
        }
    }

    public static WebView create(Context context, AndroidBridge bridge, ThemeManager theme) {
        WebView view = new WebView(context);
        view.setBackgroundColor(theme.getBackgroundColor());
        if (com.agy.runtime.EmulatorCoreCompat.useSoftwareWebView()) {
            // Retain the legacy diagnostic emulator workaround. Public MuMu tests
            // proved that this software layer can freeze CSS animation time at0
            // after a cold start/resize; use the manifest's hardware renderer there.
            view.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
        }
        view.setFocusable(true);
        view.setFocusableInTouchMode(true);
        view.requestFocus(View.FOCUS_DOWN);
        // Manifest enables hardwareAccelerated="true"; keep LAYER_TYPE_NONE so Chromium renders
        // directly via its GPU functor without an offscreen FBO that clips or lags on resize.
        view.addJavascriptInterface(bridge, "Android");
        // Android WebView needs an explicit focus grant for the soft keyboard to show.
        view.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (event.getAction() == MotionEvent.ACTION_DOWN) {
                    ((WebView) v).requestFocus(View.FOCUS_DOWN);
                }
                return false;
            }
        });

        WebSettingsFactory.configure(view);

        configureDebugging();
        return view;
    }
}
