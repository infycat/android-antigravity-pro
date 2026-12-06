package android.system;

import java.io.File;

public final class Os {
    private Os() {
    }

    public static void rename(String source, String target) throws ErrnoException {
        try {
            java.nio.file.Files.move(new File(source).toPath(), new File(target).toPath(),
                java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        } catch (java.io.IOException e) {
            throw new RuntimeException(e);
        }
    }

    public static void chmod(String path, int mode) throws ErrnoException {
        File f = new File(path);
        if ((mode & 0100) != 0) {
            f.setExecutable(true, false);
        }
        if ((mode & 0400) != 0) {
            f.setReadable(true, false);
        }
        if ((mode & 0200) != 0) {
            f.setWritable(true, false);
        }
    }

    public static StructStat stat(String path) throws ErrnoException {
        File f = new File(path);
        int mode = 0644;
        if (f.canExecute()) {
            mode |= 0111;
        }
        return new StructStat(mode);
    }

    public static StructStat lstat(String path) throws ErrnoException {
        File f = new File(path);
        if (java.nio.file.Files.isSymbolicLink(f.toPath())) {
            return new StructStat(OsConstants.S_IFLNK | 0777);
        }
        if (!f.exists()) throw new ErrnoException("lstat", OsConstants.ENOENT);
        return stat(path);
    }
}
