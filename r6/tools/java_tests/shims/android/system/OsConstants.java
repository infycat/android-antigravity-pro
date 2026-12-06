package android.system;

public final class OsConstants {
    public static final int ENOENT = 2;
    public static final int ENOTDIR = 20;
    public static final int S_IFMT = 0170000;
    public static final int S_IFLNK = 0120000;

    private OsConstants() {
    }

    public static boolean S_ISLNK(int mode) {
        return (mode & S_IFMT) == S_IFLNK;
    }
}
