package com.agy.ui.lifecycle;

import android.app.Activity;
import android.view.View;

import com.agy.theme.ThemeManager;
import com.agy.ui.splash.SplashController;
import com.agy.ui.webview.WebViewHost;

/** Re-applies the resolved theme to the activity, splash and host WebView. */
public final class ThemeRefresher {

    private ThemeRefresher() {
    }

    public static void refresh(Activity activity, ThemeManager theme, View rootLayout,
                               SplashController splash, WebViewHost host) {
        if (activity != null && activity.isFinishing()) {
            return;
        }
        if (theme != null) {
            theme.updateContext(activity);
            theme.applyToActivity(activity);
        }
        int bgColor = (host != null && host.hasCustomSurfaceColor())
                ? host.getEffectiveBackgroundColor()
                : (theme != null ? theme.getBackgroundColor() : 0xFF101010);
        if (rootLayout != null) {
            rootLayout.setBackgroundColor(bgColor);
        }
        if (splash != null) {
            splash.refresh();
        }
        if (host != null && host.getWebView() != null) {
            if (host.hasCustomSurfaceColor()) {
                host.getWebView().setBackgroundColor(bgColor);
            } else if (theme != null) {
                theme.applyToWebView(host.getWebView());
            }
        }
    }
}
