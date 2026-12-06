package com.agy.core;

import android.util.Log;

import com.agy.util.SensitiveDataRedactor;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.List;

/**
 * Writes redacted core stdout/stderr to {@code files/logs/core.log} with size rotation
 * ({@code core.log}, {@code core.log.1}, {@code core.log.2} at 512 KiB each),
 * 8 KiB buffering, periodic flush, and immediate fatal flush.
 */
public final class CoreLogWriter {

    private static final String TAG = "CoreLogWriter";
    private static final Charset UTF8 = Charset.forName("UTF-8");
    public static final int MAX_FILE_BYTES = 512 * 1024;
    public static final int MAX_FILES = 3;
    public static final int BUFFER_CHARS = 8192;
    private static final int FLUSH_INTERVAL_LINES = 16;
    private static final long FLUSH_INTERVAL_MS = 250L;

    private CoreLogWriter() {
    }

    public static final class RotatingLogWriter extends Writer {
        private final File logDir;
        private final long maxFileBytes;
        private BufferedWriter delegate;
        private long currentBytes;
        private int linesSinceFlush = 0;
        private long lastFlushMs = System.currentTimeMillis();
        private boolean closed = false;
        private final StringBuilder pendingLine = new StringBuilder();

        RotatingLogWriter(File logDir, long maxFileBytes) throws IOException {
            this.logDir = logDir;
            this.maxFileBytes = maxFileBytes;
            File active = new File(logDir, "core.log");
            if (active.isFile() && active.length() >= maxFileBytes) {
                rotateFiles(logDir);
            }
            openDelegate(active);
        }

        private void openDelegate(File active) throws IOException {
            this.currentBytes = active.isFile() ? active.length() : 0L;
            this.delegate = new BufferedWriter(
                    new OutputStreamWriter(new FileOutputStream(active, true), UTF8),
                    BUFFER_CHARS);
        }

        public synchronized void writeRedactedLine(String line, boolean forceFlush) throws IOException {
            if (closed || line == null) {
                return;
            }
            String safe = SensitiveDataRedactor.redactLine(line);
            byte[] encoded = safe.getBytes(UTF8);
            if (currentBytes > 0 && currentBytes + encoded.length + 1L > maxFileBytes) {
                rotateNow();
            }
            delegate.write(safe);
            delegate.write('\n');
            currentBytes += encoded.length + 1L;
            linesSinceFlush++;
            long now = System.currentTimeMillis();
            if (forceFlush || linesSinceFlush >= FLUSH_INTERVAL_LINES
                    || (now - lastFlushMs) >= FLUSH_INTERVAL_MS) {
                delegate.flush();
                linesSinceFlush = 0;
                lastFlushMs = now;
            }
        }

        private void rotateNow() throws IOException {
            if (delegate != null) {
                delegate.flush();
                delegate.close();
            }
            rotateFiles(logDir);
            openDelegate(new File(logDir, "core.log"));
            linesSinceFlush = 0;
            lastFlushMs = System.currentTimeMillis();
        }

        @Override
        public synchronized void write(char[] cbuf, int off, int len) throws IOException {
            if (closed || cbuf == null || len <= 0) {
                return;
            }
            int end = off + len;
            for (int i = off; i < end; i++) {
                char c = cbuf[i];
                if (c == '\n') {
                    String line = pendingLine.toString();
                    pendingLine.setLength(0);
                    writeRedactedLine(line, false);
                } else if (c != '\r') {
                    pendingLine.append(c);
                    if (pendingLine.length() >= 65536) {
                        String chunk = pendingLine.toString();
                        pendingLine.setLength(0);
                        writeRedactedLine(chunk, false);
                    }
                }
            }
        }

        @Override
        public synchronized void flush() throws IOException {
            if (!closed) {
                if (pendingLine.length() > 0) {
                    String line = pendingLine.toString();
                    pendingLine.setLength(0);
                    writeRedactedLine(line, true);
                }
                if (delegate != null) {
                    delegate.flush();
                    linesSinceFlush = 0;
                    lastFlushMs = System.currentTimeMillis();
                }
            }
        }

        @Override
        public synchronized void close() throws IOException {
            if (!closed) {
                try {
                    if (pendingLine.length() > 0) {
                        String line = pendingLine.toString();
                        pendingLine.setLength(0);
                        writeRedactedLine(line, true);
                    }
                } finally {
                    closed = true;
                    if (delegate != null) {
                        try {
                            delegate.flush();
                        } finally {
                            delegate.close();
                        }
                    }
                }
            }
        }
    }

    public static Writer open(File filesDir) {
        return open(filesDir, MAX_FILE_BYTES);
    }

    public static Writer open(File filesDir, long maxFileBytes) {
        try {
            File dir = new File(filesDir, "logs");
            if (!dir.exists() && !dir.mkdirs()) {
                return null;
            }
            return new RotatingLogWriter(dir, maxFileBytes);
        } catch (Exception e) {
            Log.w(TAG, "cannot open core log", e);
            return null;
        }
    }

    public static void writeLine(Writer log, String line) {
        if (log == null || line == null) {
            return;
        }
        try {
            if (log instanceof RotatingLogWriter) {
                ((RotatingLogWriter) log).writeRedactedLine(line, false);
            } else {
                log.write(SensitiveDataRedactor.redactLine(line));
                log.write('\n');
                log.flush();
            }
        } catch (Exception ignored) {
        }
    }

    public static void writeFatalLine(Writer log, String line) {
        if (log == null || line == null) {
            return;
        }
        try {
            if (log instanceof RotatingLogWriter) {
                ((RotatingLogWriter) log).writeRedactedLine(line, true);
            } else {
                log.write(SensitiveDataRedactor.redactLine(line));
                log.write('\n');
                log.flush();
            }
        } catch (Exception ignored) {
        }
    }

    public static void flushNow(Writer log) {
        if (log != null) {
            try {
                log.flush();
            } catch (Exception ignored) {
            }
        }
    }

    public static void closeQuietly(Writer writer) {
        if (writer != null) {
            try {
                writer.close();
            } catch (Exception ignored) {
            }
        }
    }

    static void rotateFiles(File logDir) {
        File f2 = new File(logDir, "core.log.2");
        if (f2.exists()) {
            f2.delete();
        }
        File f1 = new File(logDir, "core.log.1");
        if (f1.exists()) {
            f1.renameTo(f2);
        }
        File f0 = new File(logDir, "core.log");
        if (f0.exists()) {
            f0.renameTo(f1);
        }
    }

    public static String readRecentLines(File filesDir, int maxLines) {
        if (filesDir == null || maxLines <= 0) {
            return "";
        }
        File logFile = new File(filesDir, "logs/core.log");
        if (!logFile.isFile()) {
            return "";
        }
        List<String> lines = new ArrayList<>();
        try (BufferedReader br = new BufferedReader(
                new InputStreamReader(new FileInputStream(logFile), UTF8))) {
            String l;
            while ((l = br.readLine()) != null) {
                lines.add(SensitiveDataRedactor.redactLine(l));
                if (lines.size() > maxLines) {
                    lines.remove(0);
                }
            }
        } catch (Exception ignored) {
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < lines.size(); i++) {
            if (i > 0) {
                sb.append('\n');
            }
            sb.append(lines.get(i));
        }
        return sb.toString();
    }
}
