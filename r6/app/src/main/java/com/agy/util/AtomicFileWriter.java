package com.agy.util;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import android.system.Os;

/** Sibling staging + atomic replacement; failures never delete or truncate the destination. */
public final class AtomicFileWriter {
    private AtomicFileWriter() {}

    interface Replacer { void replace(File source, File target) throws Exception; }

    private static final Replacer ATOMIC_REPLACE = (source, target) ->
        Os.rename(source.getAbsolutePath(), target.getAbsolutePath());

    /** Best-effort legacy API. Failure leaves the previous file intact. */
    public static void writeText(File target, String content) {
        if (content != null) writeBytes(target, content.getBytes(StandardCharsets.UTF_8));
    }

    /** Returns true only after fsync and atomic replacement; no destructive fallback. */
    public static boolean writeBytes(File target, byte[] data) {
        return writeBytes(target, data, ATOMIC_REPLACE);
    }

    /** Owner-only staged data: protect secret bytes before writing, not after publication. */
    public static boolean writePrivateBytes(File target, byte[] data) {
        return writeBytes(target, data, ATOMIC_REPLACE, true);
    }

    /** Streams large assets without buffering them in memory; caller closes the input. */
    public static boolean writeStream(File target, InputStream input) {
        if (input == null) return false;
        return write(target, null, input, ATOMIC_REPLACE, false);
    }

    // Per-call injection tests filesystem failures without changing global production state.
    static boolean writeBytes(File target, byte[] data, Replacer replacer) {
        return writeBytes(target, data, replacer, false);
    }

    private static boolean writeBytes(File target, byte[] data, Replacer replacer, boolean privateFile) {
        return write(target, data, null, replacer, privateFile);
    }

    private static boolean write(File target, byte[] data, InputStream input,
                                 Replacer replacer, boolean privateFile) {
        File tmp = null;
        try {
            if (target == null || (data == null && input == null)) return false;
            File absolute = target.getAbsoluteFile();
            File dir = absolute.getParentFile();
            if (dir == null || (!dir.isDirectory() && !dir.mkdirs())) return false;
            tmp = File.createTempFile("agy-" + absolute.getName() + ".", ".tmp", dir);
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                if (privateFile) Os.chmod(tmp.getAbsolutePath(), 0600);
                if (input == null) {
                    out.write(data);
                } else {
                    byte[] buffer = new byte[64 * 1024];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (count == 0) {
                            int single = input.read();
                            if (single == -1) break;
                            out.write(single);
                        } else {
                            out.write(buffer, 0, count);
                        }
                    }
                }
                out.flush();
                if (!privateFile && absolute.isFile()) FileModeUtil.copyPermissions(absolute, tmp);
                out.getFD().sync();
            }
            replacer.replace(tmp, absolute);
            return true;
        } catch (Exception failure) {
            return false;
        } finally {
            // Only this invocation's unique staging file is owned here.
            if (tmp != null) IoUtil.deleteQuietly(tmp);
        }
    }
}
