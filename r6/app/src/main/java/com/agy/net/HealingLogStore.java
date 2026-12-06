package com.agy.net;

import android.content.Context;
import android.util.Log;

import com.agy.util.SensitiveDataRedactor;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Bounded, secret-redacted JSONL audit log for network & quota auto-diagnostics
 * and self-healing actions, persisted at {@code <filesDir>/logs/self-healing.jsonl}.
 */
public final class HealingLogStore {

    private static final String TAG = "HealingLogStore";
    public static final String LOG_REL_PATH = "logs/self-healing.jsonl";
    public static final long DEFAULT_MAX_BYTES = 256L * 1024L;

    private final File logFile;
    private final long maxBytes;
    private final Object lock = new Object();

    public HealingLogStore(Context context) {
        this(resolveDefaultFile(context), DEFAULT_MAX_BYTES);
    }

    public HealingLogStore(File logFile, long maxBytes) {
        this.logFile = logFile;
        this.maxBytes = maxBytes >= 4096L ? maxBytes : DEFAULT_MAX_BYTES;
    }

    private static File resolveDefaultFile(Context context) {
        if (context == null || context.getApplicationContext().getFilesDir() == null) {
            return new File(LOG_REL_PATH);
        }
        return new File(context.getApplicationContext().getFilesDir(), LOG_REL_PATH);
    }

    public File getLogFile() {
        return logFile;
    }

    public void record(
            String sessionId,
            String trigger,
            String level,
            String action,
            String outcome,
            String detail,
            JSONObject extra) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("ts", System.currentTimeMillis());
            ev.put("sessionId", sessionId != null ? sessionId : "");
            ev.put("trigger", trigger != null ? trigger : "");
            ev.put("level", level != null ? level : "SYSTEM");
            ev.put("action", action != null ? action : "");
            ev.put("outcome", outcome != null ? outcome : "OK");
            if (detail != null && !detail.isEmpty()) {
                ev.put("detail", SensitiveDataRedactor.redactLine(detail));
            }
            if (extra != null) {
                String[] keys = new String[] {
                        "httpStatus", "backoffMs", "durationMs", "proxyFingerprint",
                        "rootCause", "purgedCount", "purgedBytes", "preservedCount",
                        "endpointReset", "tokenRefreshed", "coreRestarted"
                };
                for (String k : keys) {
                    if (extra.has(k) && !extra.isNull(k)) {
                        Object val = extra.opt(k);
                        if (val instanceof String) {
                            ev.put(k, SensitiveDataRedactor.redactLine((String) val));
                        } else {
                            ev.put(k, val);
                        }
                    }
                }
            }
            appendEvent(ev);
        } catch (Throwable t) {
            Log.w(TAG, "failed recording healing event: " + t.getMessage());
        }
    }

    public void appendEvent(JSONObject event) {
        if (event == null || logFile == null) {
            return;
        }
        String rawLine = SensitiveDataRedactor.redactLine(event.toString()) + "\n";
        synchronized (lock) {
            try {
                File parent = logFile.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    return;
                }
                if (logFile.exists() && logFile.length() + rawLine.length() > maxBytes) {
                    rotateLocked();
                }
                try (FileOutputStream out = new FileOutputStream(logFile, true)) {
                    out.write(rawLine.getBytes(StandardCharsets.UTF_8));
                    out.flush();
                }
            } catch (Throwable t) {
                Log.w(TAG, "failed appending healing log: " + t.getMessage());
            }
        }
    }

    public JSONArray readRecentEvents(int limit) {
        int max = limit > 0 ? Math.min(limit, 500) : 50;
        List<JSONObject> parsed = new ArrayList<>();
        synchronized (lock) {
            File backup = new File(logFile.getAbsolutePath() + ".1");
            readLinesInto(backup, parsed);
            readLinesInto(logFile, parsed);
        }
        if (parsed.size() > max) {
            parsed = new ArrayList<>(parsed.subList(parsed.size() - max, parsed.size()));
        }
        Collections.reverse(parsed);
        JSONArray out = new JSONArray();
        for (JSONObject obj : parsed) {
            out.put(obj);
        }
        return out;
    }

    private void rotateLocked() {
        File rotated = new File(logFile.getAbsolutePath() + ".1");
        if (rotated.exists()) {
            //noinspection ResultOfMethodCallIgnored
            rotated.delete();
        }
        if (!logFile.renameTo(rotated)) {
            //noinspection ResultOfMethodCallIgnored
            logFile.delete();
        }
    }

    private static void readLinesInto(File file, List<JSONObject> out) {
        if (file == null || !file.isFile()) {
            return;
        }
        try (BufferedReader br = new BufferedReader(new InputStreamReader(
                new FileInputStream(file), StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                String trimmed = line.trim();
                if (trimmed.isEmpty()) {
                    continue;
                }
                try {
                    out.add(new JSONObject(SensitiveDataRedactor.redactLine(trimmed)));
                } catch (Exception ignored) {
                }
            }
        } catch (Throwable ignored) {
        }
    }
}
