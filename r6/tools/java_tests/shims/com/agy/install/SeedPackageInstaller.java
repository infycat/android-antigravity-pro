package com.agy.install;

import android.content.Context;
import java.io.File;
import java.util.Collections;
import java.util.List;

public final class SeedPackageInstaller {
    public static boolean installDefaults(Context ctx, File prefix, List<String> pkgs) { return false; }
    public static List<String> pendingPackages(Context ctx, List<String> pkgs) { return Collections.emptyList(); }
}
