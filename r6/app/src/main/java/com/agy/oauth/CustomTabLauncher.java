package com.agy.oauth;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

import com.agy.ui.MainActivity;
import com.agy.util.SensitiveDataRedactor;

import java.util.List;

/**
 * Opens URLs and OAuth flows in a Chrome Custom Tab (in-app overlay) when a
 * Custom-Tabs-capable browser is available, with safe fallback to external
 * ACTION_VIEW / chooser.
 */
public final class CustomTabLauncher {

    private static final String TAG = OAuthConstants.TAG;

    private static final String[] PREFERRED_CUSTOM_TAB_PACKAGES = new String[]{
            OAuthConstants.CHROME_PACKAGE,
            "com.chrome.beta",
            "com.chrome.dev",
            "com.chrome.canary",
            "org.chromium.chrome",
            "com.sec.android.app.sbrowser",
            "com.microsoft.emmx",
            "com.brave.browser",
            "org.mozilla.firefox"
    };

    /**
     * Resolves the user's default web browser package using a neutral HTTPS URL,
     * specifically filtering out Google Play Services and system disambiguation.
     */
    public static String resolveDefaultBrowserPackage(Context context) {
        if (context == null) return null;
        PackageManager pm = context.getPackageManager();
        if (pm == null) return null;

        Intent testIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com"));
        testIntent.addCategory(Intent.CATEGORY_BROWSABLE);

        // Only target an explicitly selected default. Do not pick the first
        // arbitrary app that registered an HTTPS intent filter.
        try {
            ResolveInfo defaultResolve = pm.resolveActivity(testIntent, PackageManager.MATCH_DEFAULT_ONLY);
            if (defaultResolve != null && defaultResolve.activityInfo != null) {
                String pkg = defaultResolve.activityInfo.packageName;
                if (isRealBrowserPackage(pkg)) {
                    return pkg;
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "resolveActivity failed: " + t.getMessage());
        }
        return null;
    }

    /**
     * Finds the best Custom-Tabs-capable browser package, preferring the user's
     * default browser first, then Chrome and other known browsers.
     */
    public static String resolveCustomTabsPackage(Context context, String defaultPkg) {
        if (context == null) return null;
        PackageManager pm = context.getPackageManager();
        if (pm == null) return null;

        if (defaultPkg != null && supportsCustomTabs(pm, defaultPkg)) {
            return defaultPkg;
        }

        for (String candidate : PREFERRED_CUSTOM_TAB_PACKAGES) {
            if (supportsCustomTabs(pm, candidate)) {
                return candidate;
            }
        }

        try {
            Intent testIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com"));
            testIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            List<ResolveInfo> resolved = pm.queryIntentActivities(testIntent, 0);
            if (resolved != null) {
                for (ResolveInfo info : resolved) {
                    if (info != null && info.activityInfo != null) {
                        String pkg = info.activityInfo.packageName;
                        if (isRealBrowserPackage(pkg) && supportsCustomTabs(pm, pkg)) {
                            return pkg;
                        }
                    }
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "queryIntentActivities for Custom Tabs failed: " + t.getMessage());
        }
        return null;
    }

    private static boolean supportsCustomTabs(PackageManager pm, String packageName) {
        if (!isRealBrowserPackage(packageName)) {
            return false;
        }
        try {
            Intent serviceIntent = new Intent(OAuthConstants.ACTION_CUSTOM_TABS_CONNECTION);
            serviceIntent.setPackage(packageName);
            return pm.resolveService(serviceIntent, 0) != null;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static boolean isRealBrowserPackage(String pkg) {
        if (pkg == null || pkg.isEmpty()) return false;
        if ("android".equals(pkg)) return false;
        if ("com.android.internal.app.ResolverActivity".equals(pkg)) return false;
        if ("com.android.internal.app.ChooserActivity".equals(pkg)) return false;
        if ("com.google.android.gms".equals(pkg)) return false;
        if ("com.google.android.googlequicksearchbox".equals(pkg)) return false;
        return true;
    }

    public boolean openInBrowser(Context context, String url) {
        if (context == null || url == null || url.trim().isEmpty()) {
            return false;
        }
        final Uri uri;
        try {
            uri = Uri.parse(url.trim());
        } catch (Exception e) {
            Log.e(TAG, "bad url: " + SensitiveDataRedactor.safeUrl(url), e);
            return false;
        }

        String scheme = uri.getScheme();
        if (!("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme))
                || uri.getHost() == null || uri.getHost().isEmpty()
                || uri.getUserInfo() != null) {
            Log.w(TAG, "refusing non-web or credential-bearing URL: "
                    + SensitiveDataRedactor.safeUrl(uri.toString()));
            return false;
        }

        final Context target = (MainActivity.activeActivity != null
                && !MainActivity.activeActivity.isFinishing())
                ? MainActivity.activeActivity
                : context;

        return doOpen(target, uri);
    }

    private boolean doOpen(Context context, Uri uri) {
        String defaultPkg = resolveDefaultBrowserPackage(context);

        // 1. Prefer a genuine Chrome Custom Tab so sign-in opens as an in-app overlay
        String customTabsPkg = resolveCustomTabsPackage(context, defaultPkg);
        if (customTabsPkg != null) {
            Intent customTab = buildCustomTabIntent(context, uri, customTabsPkg);
            try {
                context.startActivity(customTab);
                Log.i(TAG, "opened Custom Tab pkg=" + customTabsPkg + " url="
                        + SensitiveDataRedactor.safeUrl(uri.toString()));
                return true;
            } catch (Exception e) {
                Log.w(TAG, "failed to launch Custom Tab pkg=" + customTabsPkg + ": " + e.getMessage());
            }
        }

        // 2. Fallback: target resolved default browser with plain ACTION_VIEW
        if (defaultPkg != null) {
            Intent view = new Intent(Intent.ACTION_VIEW, uri);
            view.addCategory(Intent.CATEGORY_BROWSABLE);
            view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            view.setPackage(defaultPkg);
            try {
                context.startActivity(view);
                Log.i(TAG, "opened external browser pkg=" + defaultPkg + " url="
                        + SensitiveDataRedactor.safeUrl(uri.toString()));
                return true;
            } catch (Exception e) {
                Log.w(TAG, "failed to launch default browser pkg=" + defaultPkg + ": " + e.getMessage());
            }
        }

        // 3. No verified default is configured: require an explicit user choice
        // instead of silently launching an arbitrary HTTPS intent handler.
        Intent fallback = new Intent(Intent.ACTION_VIEW, uri);
        fallback.addCategory(Intent.CATEGORY_BROWSABLE);
        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            Intent chooser = Intent.createChooser(fallback, context.getString(com.agy.R.string.chooser_open_browser));
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(chooser);
            Log.i(TAG, "opened chooser for url="
                    + SensitiveDataRedactor.safeUrl(uri.toString()));
            return true;
        } catch (Exception e) {
            Log.e(TAG, "browser chooser launch failed for url: "
                    + SensitiveDataRedactor.safeUrl(uri.toString()), e);
            return false;
        }
    }

    private static Intent buildCustomTabIntent(Context context, Uri uri, String packageName) {
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        intent.addCategory(Intent.CATEGORY_BROWSABLE);

        Bundle sessionExtras = new Bundle();
        sessionExtras.putBinder(OAuthConstants.EXTRA_SESSION, null);
        intent.putExtras(sessionExtras);

        intent.putExtra(OAuthConstants.EXTRA_TOOLBAR_COLOR, OAuthConstants.TOOLBAR_COLOR_DARK);
        intent.putExtra(OAuthConstants.EXTRA_ENABLE_INSTANT_APPS, true);
        intent.putExtra(OAuthConstants.EXTRA_SHARE_STATE, OAuthConstants.SHARE_STATE_OFF);
        intent.putExtra(OAuthConstants.EXTRA_APP_ID, context.getPackageName());
        intent.setPackage(packageName);

        if (!(context instanceof Activity)) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        }
        return intent;
    }
}
