package com.agy.shell;
/** Device Root configuration and an app's granted su capability are separate. */
public final class RootStatusPolicy {
    private RootStatusPolicy() {}
    public static String classify(boolean authorized, boolean suDetected, boolean timedOut,
                                  boolean deviceRootEnabled, boolean adbRootEnabled) {
        if (authorized) return "authorized";
        if (timedOut && suDetected) return "pending";
        if (suDetected) return "denied";
        if (adbRootEnabled) return "adb_only";
        if (deviceRootEnabled) return "detected";
        return "unavailable";
    }
}
