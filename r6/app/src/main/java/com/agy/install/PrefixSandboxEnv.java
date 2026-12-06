package com.agy.install;

import java.io.File;
import java.util.Map;

/**
 * Configures sandbox-safe HOME, TMPDIR, GRADLE_USER_HOME, and JVM options for
 * Bionic prefix subprocesses so Termux OpenJDK/Gradle never touch hardcoded
 * /data/data/com.termux paths under the app UID.
 */
public final class PrefixSandboxEnv {

    private static final String TERMUX_PREFIX_ROOT = "/data/data/com.termux";

    private PrefixSandboxEnv() {
    }

    public static File homeDir(File filesDir) {
        return new File(filesDir, "home");
    }

    public static File gradleUserHomeDir(File filesDir) {
        return new File(homeDir(filesDir), ".gradle");
    }

    public static File tmpDir(File prefix) {
        return new File(prefix, "tmp");
    }

    public static void ensureDirs(File filesDir, File prefix) {
        if (filesDir != null) {
            homeDir(filesDir).mkdirs();
            gradleUserHomeDir(filesDir).mkdirs();
        }
        if (prefix != null) {
            tmpDir(prefix).mkdirs();
        }
    }

    /**
     * Applies full sandbox paths (HOME, TMPDIR, GRADLE_USER_HOME, JAVA_TOOL_OPTIONS,
     * GRADLE_OPTS) for prefix commands and tool probes.
     */
    public static void applySandboxEnv(Map<String, String> env, File filesDir, File prefix) {
        if (env == null || filesDir == null || prefix == null) {
            return;
        }
        ensureDirs(filesDir, prefix);
        File home = homeDir(filesDir);
        File gradleHome = gradleUserHomeDir(filesDir);
        File tmp = tmpDir(prefix);
        env.put("HOME", home.getAbsolutePath());
        env.put("TMPDIR", tmp.getAbsolutePath());
        env.put("GRADLE_USER_HOME", gradleHome.getAbsolutePath());
        applyJvmOptions(env, home, tmp);
    }

    /**
     * Applies only JVM/Gradle sandbox overrides without altering HOME or TMPDIR
     * (used by CoreEnvironment where HOME must stay getFilesDir() for .gemini).
     */
    public static void applyJvmSandboxEnv(Map<String, String> env, File filesDir, File prefix) {
        if (env == null || filesDir == null || prefix == null) {
            return;
        }
        ensureDirs(filesDir, prefix);
        File home = homeDir(filesDir);
        File gradleHome = gradleUserHomeDir(filesDir);
        File tmp = tmpDir(prefix);
        env.put("GRADLE_USER_HOME", gradleHome.getAbsolutePath());
        applyJvmOptions(env, home, tmp);
    }

    private static void applyJvmOptions(Map<String, String> env, File home, File tmp) {
        env.put("JAVA_TOOL_OPTIONS", mergeJvmFlags(env.get("JAVA_TOOL_OPTIONS"), home, tmp));
        env.put("GRADLE_OPTS", mergeJvmFlags(env.get("GRADLE_OPTS"), home, tmp));
    }

    public static String mergeJvmFlags(String existing, File home, File tmp) {
        String userHomeFlag = "-Duser.home=" + home.getAbsolutePath();
        String tmpDirFlag = "-Djava.io.tmpdir=" + tmp.getAbsolutePath();
        StringBuilder sb = new StringBuilder();
        boolean hasUserHome = false;
        boolean hasTmpDir = false;
        if (existing != null && !existing.trim().isEmpty()) {
            String[] tokens = existing.trim().split("\\s+");
            for (String tok : tokens) {
                if (tok.isEmpty()) {
                    continue;
                }
                if (tok.startsWith("-Duser.home=")) {
                    if (tok.contains(TERMUX_PREFIX_ROOT)) {
                        tok = userHomeFlag;
                    }
                    if (!hasUserHome) {
                        appendToken(sb, tok);
                        hasUserHome = true;
                    }
                    continue;
                }
                if (tok.startsWith("-Djava.io.tmpdir=")) {
                    if (tok.contains(TERMUX_PREFIX_ROOT)) {
                        tok = tmpDirFlag;
                    }
                    if (!hasTmpDir) {
                        appendToken(sb, tok);
                        hasTmpDir = true;
                    }
                    continue;
                }
                appendToken(sb, tok);
            }
        }
        if (!hasUserHome) {
            appendToken(sb, userHomeFlag);
        }
        if (!hasTmpDir) {
            appendToken(sb, tmpDirFlag);
        }
        return sb.toString();
    }

    private static void appendToken(StringBuilder sb, String token) {
        if (sb.length() > 0) {
            sb.append(' ');
        }
        sb.append(token);
    }
}
