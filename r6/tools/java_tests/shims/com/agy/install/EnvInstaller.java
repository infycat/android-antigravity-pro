package com.agy.install;

import android.content.Context;
import java.io.File;
import java.util.concurrent.atomic.AtomicInteger;

public final class EnvInstaller {
    public static final AtomicInteger INSTALL_CALLS = new AtomicInteger(0);
    public static boolean isInstalled(Context ctx) { return false; }
    public static boolean install(Context ctx) { INSTALL_CALLS.incrementAndGet(); return false; }
    public static File prefix(Context ctx) { return new File(ctx.getFilesDir(), "usr"); }
    public static String repairEnvironment(Context ctx) { return "noop"; }
}
