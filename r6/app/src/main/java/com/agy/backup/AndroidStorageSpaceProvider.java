package com.agy.backup;

import android.os.StatFs;

import java.io.File;

/**
 * Android {@link StatFs}-backed storage space provider (MIN_API=24 safe).
 */
public final class AndroidStorageSpaceProvider implements StorageSpaceProvider {

    @Override
    public long getAvailableBytes(File path) {
        if (path == null) {
            return 0L;
        }
        File target = resolveExistingAncestor(path);
        if (target == null) {
            return 0L;
        }
        try {
            StatFs stat = new StatFs(target.getAbsolutePath());
            long avail = stat.getAvailableBytes();
            if (avail > 0L) {
                return avail;
            }
        } catch (Throwable ignored) {
        }
        try {
            return target.getUsableSpace();
        } catch (Throwable ignored) {
            return 0L;
        }
    }

    private static File resolveExistingAncestor(File path) {
        File cur = path;
        while (cur != null && !cur.exists()) {
            cur = cur.getParentFile();
        }
        return cur;
    }
}
