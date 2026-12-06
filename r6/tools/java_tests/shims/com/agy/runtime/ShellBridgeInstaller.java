package com.agy.runtime;

import android.content.Context;
import java.io.File;

public final class ShellBridgeInstaller {
    public static void installFallbackBridges(File binDir, Context ctx) {}
    public static void installOpenUrlShims(File binDir, Context ctx) {}
    public static void install(RuntimeManager rm) {}
    public static void install(RuntimeManager rm, boolean force) {}
}
