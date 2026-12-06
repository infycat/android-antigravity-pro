package android.os;

import java.io.File;

public class StatFs {
    private final File target;

    public StatFs(String path) {
        this.target = resolveExisting(path == null ? new File(".") : new File(path));
    }

    private static File resolveExisting(File f) {
        File cur = f;
        while (cur != null && !cur.exists()) {
            cur = cur.getParentFile();
        }
        return cur != null ? cur : new File(".");
    }

    public long getAvailableBytes() {
        return target.getUsableSpace();
    }

    public long getFreeBytes() {
        return target.getFreeSpace();
    }

    public long getTotalBytes() {
        return target.getTotalSpace();
    }
}
