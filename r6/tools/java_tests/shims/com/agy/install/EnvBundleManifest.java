package com.agy.install;

import android.content.res.AssetManager;
import java.util.Collections;
import java.util.List;

public final class EnvBundleManifest {
    public final String bundleId = "test";
    public final List<String> seedPackages = Collections.emptyList();
    public static EnvBundleManifest load(AssetManager assets) { return new EnvBundleManifest(); }
}
