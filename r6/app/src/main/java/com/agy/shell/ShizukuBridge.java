package com.agy.shell;

import android.content.Context;

/**
 * Rootless shell access through the bundled Shizuku `rish` bridge.
 * No Shizuku API library is linked; `rish` is executed as a child process.
 */
public final class ShizukuBridge {

    private final Context appContext;
    private final RishLocator locator;
    private final RishExecutor executor;

    public ShizukuBridge(Context context) {
        this.appContext = context.getApplicationContext();
        this.locator = new RishLocator(context);
        this.executor = new RishExecutor(context);
    }

    public boolean isAvailable() {
        ShizukuBinderClient.Status st = ShizukuBinderClient.probe(appContext);
        if (st.alive && st.permissionGranted) {
            return true;
        }
        java.io.File rish = locator.rishBinary();
        return rish.exists() && rish.canExecute();
    }

    public ShizukuBinderClient.Status probeBinder() {
        return ShizukuBinderClient.probe(appContext);
    }

    public boolean requestBinderPermission(int requestCode) {
        return ShizukuBinderClient.requestPermission(appContext, requestCode);
    }

    /** Runs `cmd` as shell via native Shizuku Binder IPC first, falling back to `rish`. */
    public String exec(String cmd) {
        return exec(cmd, 30);
    }

    public String exec(String cmd, int timeoutSeconds) {
        String binderResult = ShizukuBinderClient.exec(appContext, cmd, timeoutSeconds);
        if (binderResult != null) {
            return binderResult;
        }
        return executor.exec(cmd, timeoutSeconds);
    }

    public boolean isRishDexPresent() {
        java.io.File rish = locator.rishBinary();
        java.io.File parent = rish.getParentFile();
        if (parent != null && new java.io.File(parent, "rish_shizuku.dex").isFile()) {
            return true;
        }
        return false;
    }
}
