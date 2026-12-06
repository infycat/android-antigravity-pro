package com.agy.util;

import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;

/** Generic stream/file plumbing shared across installers and runtime code. */
public final class IoUtil {

    private IoUtil() {
    }

    /** File reads compatible with minSDK24; java.nio.file requires API26. */
    public static byte[] readFileBytes(File file) throws IOException {
        try (java.io.FileInputStream in = new java.io.FileInputStream(file)) {
            return readAllBytes(in);
        }
    }

    /** Inspect the entry itself, including dangling links. Unknown access errors fail closed. */
    public static boolean isSymbolicLink(File file) throws IOException {
        try {
            return android.system.OsConstants.S_ISLNK(android.system.Os.lstat(file.getAbsolutePath()).st_mode);
        } catch (android.system.ErrnoException e) {
            if (e.errno == android.system.OsConstants.ENOENT || e.errno == android.system.OsConstants.ENOTDIR) return false;
            throw new IOException("Cannot inspect file entry", e);
        }
    }

    public static void pipe(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        int read;
        while ((read = in.read(buffer)) > 0) {
            out.write(buffer, 0, read);
        }
    }

    public static byte[] readAllBytes(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int read;
        while ((read = in.read(buffer)) > 0) {
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
    }

    public static String readAll(InputStream in, String charset) throws IOException {
        return new String(readAllBytes(in), Charset.forName(charset));
    }

    public static int readFully(InputStream in, byte[] buf) throws IOException {
        int off = 0;
        while (off < buf.length) {
            int read = in.read(buf, off, buf.length - off);
            if (read < 0) {
                break;
            }
            off += read;
        }
        return off;
    }

    public static void closeQuietly(Closeable closeable) {
        if (closeable != null) {
            try {
                closeable.close();
            } catch (Exception ignored) {
            }
        }
    }

    public static void deleteQuietly(File file) {
        if (file != null && file.exists() && !file.delete()) {
            // best-effort cleanup
        }
    }
}
