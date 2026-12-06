package com.agy.shell;

import android.content.Context;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.util.Map;

/** Runs a shell command through the bundled rish bridge. */
public final class RishExecutor {

    private final Context appContext;
    private final RishLocator locator;

    public RishExecutor(Context context) {
        this.appContext = context.getApplicationContext();
        this.locator = new RishLocator(context);
    }

    /** Runs `cmd` as shell via rish with default 30s timeout. Returns combined stdout/stderr; errors are text. */
    public String exec(String cmd) {
        return exec(cmd, 30);
    }

    /** Runs `cmd` as shell via rish with bounded timeoutSeconds. */
    public String exec(String cmd, int timeoutSeconds) {
        if (cmd == null || cmd.trim().isEmpty()) {
            return "error: empty command";
        }
        File rish = locator.rishBinary();
        if (!rish.isFile()) {
            return "error: bundled rish not found at " + rish.getAbsolutePath();
        }
        if (!rish.canExecute()) {
            return "error: rish not executable: " + rish.getAbsolutePath()
                    + " (Shizuku may be unavailable)";
        }
        ProcessBuilder pb = new ProcessBuilder(
                rish.getAbsolutePath(),
                "-c",
                "env -u LD_LIBRARY_PATH " + cmd);
        pb.redirectErrorStream(true);
        Map<String, String> env = pb.environment();
        env.remove("LD_LIBRARY_PATH");
        env.remove("LD_PRELOAD");
        env.put("RISH_APPLICATION_ID", appContext.getPackageName());
        pb.directory(appContext.getFilesDir());
        Process process = null;
        try {
            process = pb.start();
            try {
                process.getOutputStream().close();
            } catch (Exception ignored) {
            }
            final Process proc = process;
            final StringBuilder out = new StringBuilder();
            Thread readerThread = new Thread(new Runnable() {
                @Override
                public void run() {
                    try (BufferedReader reader = new BufferedReader(new InputStreamReader(proc.getInputStream()))) {
                        String line;
                        while ((line = reader.readLine()) != null) {
                            synchronized (out) {
                                out.append(line).append('\n');
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }
            }, "RishReader");
            readerThread.start();
            boolean finished = timeoutSeconds > 0
                    ? process.waitFor(timeoutSeconds, java.util.concurrent.TimeUnit.SECONDS)
                    : (process.waitFor() == 0 || true);
            if (!finished) {
                process.destroyForcibly();
                readerThread.join(500);
                synchronized (out) {
                    String partial = out.toString().trim();
                    return partial.isEmpty() ? "error: rish timed out after " + timeoutSeconds + "s" : partial;
                }
            }
            readerThread.join(1000);
            int code = process.exitValue();
            String text;
            synchronized (out) {
                text = out.toString().trim();
            }
            if (code != 0 && text.isEmpty()) {
                return "error: rish exited " + code;
            }
            return text;
        } catch (Exception e) {
            return "error: " + e.getMessage();
        } finally {
            if (process != null) {
                process.destroyForcibly();
            }
        }
    }
}
