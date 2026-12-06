package com.agy.util;

import android.content.res.AssetManager;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

public final class AssetUnpacker {
    public static void unpackTree(AssetManager assets, String assetRoot, File destDir) throws IOException {
        destDir.mkdirs();
        String[] entries = assets.list(assetRoot);
        if (entries == null) {
            return;
        }
        for (String name : entries) {
            String assetPath = assetRoot + "/" + name;
            File target = new File(destDir, name);
            String[] children = assets.list(assetPath);
            if (children != null && children.length > 0) {
                unpackTree(assets, assetPath, target);
            } else {
                target.getParentFile().mkdirs();
                try (InputStream in = assets.open(assetPath);
                     FileOutputStream out = new FileOutputStream(target)) {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                    }
                }
            }
        }
    }
}
