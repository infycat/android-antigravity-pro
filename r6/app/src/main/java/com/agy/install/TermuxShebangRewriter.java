package com.agy.install;

import android.util.Log;

import com.agy.util.IoUtil;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;

/** Rewrites termux shebangs to the app prefix, preserving interpreter args, and strips CRLF on safe text files. */
public final class TermuxShebangRewriter {

    private static final String TAG = "TermuxShebangRewriter";
    private static final long MAX_TEXT_BYTES = 2L * 1024L * 1024L;
    private static final String[] EXCLUDED_EXTENSIONS = {
            ".pem", ".crt", ".dex", ".so", ".gz", ".tar", ".zip", ".deb",
            ".png", ".jpg", ".jar", ".bin", ".xz", ".bz2"
    };
    private static final String[] TEXT_EXTENSIONS = {
            ".sh", ".awk", ".conf", ".cnf", ".py", ".profile"
    };

    private TermuxShebangRewriter() {
    }

    public static void rewrite(File prefix) {
        rewrite(prefix, prefix.getAbsolutePath());
    }

    /** Rewrites a staging tree while emitting shebangs for its eventual install location. */
    public static void rewrite(File root, String targetPrefix) {
        int rewritten = 0;
        for (String dir : EnvPaths.SCRIPT_DIRS) {
            rewritten += rewriteIn(new File(root, dir), dir, targetPrefix);
        }
        if (rewritten > 0) {
            Log.i(TAG, "rewrote " + rewritten + " termux shebang(s)/text file(s) -> " + targetPrefix);
        }
    }

    private static int rewriteIn(File dir, String relPath, String newPrefix) {
        File[] children = dir.listFiles();
        if (children == null) {
            return 0;
        }
        int rewritten = 0;
        for (File child : children) {
            if (TextFileDetector.isSymlink(child)) {
                continue;
            }
            String childRel = (relPath == null || relPath.isEmpty())
                    ? child.getName()
                    : relPath + "/" + child.getName();
            if (child.isDirectory()) {
                rewritten += rewriteIn(child, childRel, newPrefix);
            } else if (child.isFile() && rewriteFile(child, childRel, newPrefix)) {
                rewritten++;
            }
        }
        return rewritten;
    }

    private static boolean rewriteFile(File file, String relPath, String newPrefix) {
        long length = file.length();
        if (length <= 0 || length > MAX_TEXT_BYTES) {
            return false;
        }
        byte[] head = new byte[256];
        int headLen;
        try (InputStream in = new FileInputStream(file)) {
            headLen = IoUtil.readFully(in, head);
        } catch (IOException e) {
            return false;
        }
        boolean hasShebang = headLen >= 4 && head[0] == '#' && head[1] == '!';
        if (!hasShebang) {
            return stripNonShebangCrLf(file, relPath);
        }
        int nl = -1;
        for (int i = 2; i < headLen; i++) {
            if (head[i] == '\n') {
                nl = i;
                break;
            }
        }
        // A line longer than the window is not safe to rewrite blindly.
        if (nl < 0 && headLen == head.length) {
            return false;
        }
        int lineEnd = nl >= 0 ? nl : headLen;
        String firstLine = new String(head, 0, lineEnd, StandardCharsets.ISO_8859_1);
        if (firstLine.endsWith("\r")) {
            firstLine = firstLine.substring(0, firstLine.length() - 1);
        }
        boolean isTermux = EnvPaths.TERMUX_SHEBANG.matcher(firstLine).matches();
        boolean isEnv = EnvPaths.ENV_SHEBANG.matcher(firstLine).matches();
        byte[] full;
        try (InputStream in = new FileInputStream(file)) {
            full = IoUtil.readAllBytes(in);
        } catch (IOException e) {
            Log.w(TAG, "cannot read " + file + ": " + e);
            return false;
        }
        if (!TextFileDetector.isTextFile(full)) {
            return false;
        }
        String content = new String(full, StandardCharsets.ISO_8859_1);
        if (!isTermux && !isEnv && content.indexOf('\r') < 0) {
            return false;
        }
        String replaced = content.replace("\r\n", "\n").replace("\r", "\n");
        if (isTermux) {
            replaced = EnvPaths.TERMUX_SHEBANG_LINES.matcher(replaced)
                    .replaceAll("#!" + Matcher.quoteReplacement(newPrefix) + "$2");
        }
        if (isEnv || EnvPaths.ENV_SHEBANG_LINES.matcher(replaced).find()) {
            replaced = EnvPaths.ENV_SHEBANG_LINES.matcher(replaced)
                    .replaceAll("#!" + Matcher.quoteReplacement(newPrefix) + "/bin/$1$2");
        }
        if (replaced.equals(content)) {
            return false;
        }
        try (OutputStream out = new FileOutputStream(file)) {
            out.write(replaced.getBytes(StandardCharsets.ISO_8859_1));
        } catch (IOException e) {
            Log.w(TAG, "cannot rewrite shebang " + file + ": " + e);
            return false;
        }
        return true;
    }

    private static boolean stripNonShebangCrLf(File file, String relPath) {
        if (!isNonShebangCrLfTarget(relPath)) {
            return false;
        }
        byte[] full;
        try (InputStream in = new FileInputStream(file)) {
            full = IoUtil.readAllBytes(in);
        } catch (IOException e) {
            Log.w(TAG, "cannot read " + file + ": " + e);
            return false;
        }
        if (full.length == 0 || !TextFileDetector.isTextFile(full)) {
            return false;
        }
        String content = new String(full, StandardCharsets.ISO_8859_1);
        if (content.indexOf('\r') < 0) {
            return false;
        }
        String replaced = content.replace("\r\n", "\n").replace("\r", "\n");
        if (replaced.equals(content)) {
            return false;
        }
        try (OutputStream out = new FileOutputStream(file)) {
            out.write(replaced.getBytes(StandardCharsets.ISO_8859_1));
        } catch (IOException e) {
            Log.w(TAG, "cannot normalize LF " + file + ": " + e);
            return false;
        }
        return true;
    }

    static boolean isNonShebangCrLfTarget(String relPath) {
        if (relPath == null || relPath.isEmpty()) {
            return false;
        }
        String relLower = relPath.replace('\\', '/').toLowerCase(Locale.ROOT);
        if (relLower.equals("share/tabset") || relLower.startsWith("share/tabset/")) {
            return false;
        }
        for (String ext : EXCLUDED_EXTENSIONS) {
            if (relLower.endsWith(ext)) {
                return false;
            }
        }
        if (relLower.startsWith("bin/")
                || relLower.startsWith("libexec/pkg/")
                || relLower.startsWith("etc/")) {
            return true;
        }
        for (String ext : TEXT_EXTENSIONS) {
            if (relLower.endsWith(ext)) {
                return true;
            }
        }
        return false;
    }

    /** Strips CRLF and normalizes shebangs inside an arbitrary directory (e.g. runtime/bin). */
    public static int repairDirectory(File dir, String targetPrefix) {
        if (dir == null || !dir.isDirectory()) {
            return 0;
        }
        int count = rewriteIn(dir, "bin", targetPrefix);
        if (count > 0) {
            Log.i(TAG, "repaired " + count + " script(s) under " + dir);
        }
        return count;
    }
}
