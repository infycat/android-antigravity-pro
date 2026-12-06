package com.agy.ui.splash;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.widget.Toast;

import com.agy.core.CoreRuntimeState;
import com.agy.core.StartupDiagnostic;
import com.agy.runtime.EmulatorCoreCompat;
import com.agy.runtime.RuntimeConfig;
import com.agy.util.SensitiveDataRedactor;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.Locale;

/** Collects diagnostics and core logs for user export and debugging. */
public final class LogExporter {

    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final int MAX_LOG_BYTES = 300_000;

    private LogExporter() {
    }

    public static String collectDiagnostics(Context context) {
        return collectDiagnostics(context, false);
    }

    public static String collectDiagnostics(Context context, boolean includeCoreLog) {
        StringBuilder sb = new StringBuilder();
        sb.append("=== Antigravity Pro Diagnostics ===\n");
        sb.append("Timestamp: ").append(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date())).append("\n");
        String verName = RuntimeConfig.APP_VERSION_NAME;
        long verCode = RuntimeConfig.APP_VERSION_CODE;
        if (context != null) {
            try {
                android.content.pm.PackageInfo pi = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
                verName = pi.versionName;
                verCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? pi.getLongVersionCode() : pi.versionCode;
            } catch (Exception ignored) {
            }
        }
        sb.append("App Version: ").append(verName).append(" (versionCode ").append(verCode).append(")\n");
        sb.append("Device: ").append(Build.MANUFACTURER).append(" ").append(Build.MODEL)
                .append(" (").append(Build.DEVICE).append(")\n");
        sb.append("Android OS: ").append(Build.VERSION.RELEASE)
                .append(" (API ").append(Build.VERSION.SDK_INT).append(")\n");
        sb.append("Supported ABIs: ").append(Arrays.toString(Build.SUPPORTED_ABIS)).append("\n");
        StartupDiagnostic diag = CoreRuntimeState.startupDiagnostic;
        String compatMode = diag.getCompatMode() != null ? diag.getCompatMode() : EmulatorCoreCompat.compatMode();
        sb.append("Compat Mode: ").append(compatMode).append("\n");
        sb.append("QEMU Runner Verified: ").append(diag.getQemuRunnerVerified() != null
                ? diag.getQemuRunnerVerified().toString() : "n/a").append("\n");
        sb.append("WebView Layer Type: ").append(diag.getWebviewLayerType() != null
                ? diag.getWebviewLayerType()
                : EmulatorCoreCompat.webViewLayerType()).append("\n");
        sb.append("WebView Package: ").append(resolveWebViewPackage()).append("\n");
        sb.append("Core Version: ").append(diag.getCoreVersion() != null
                ? diag.getCoreVersion() : RuntimeConfig.CORE_VERSION).append("\n");
        sb.append("Patch Profile: ").append(diag.getPatchProfile() != null
                ? diag.getPatchProfile() : "none").append("\n");
        sb.append("Base Core SHA-256: ").append(diag.getBaseCoreSha256() != null
                ? diag.getBaseCoreSha256() : "none").append("\n");
        sb.append("Derived Core SHA-256: ").append(diag.getDerivedCoreSha256() != null
                ? diag.getDerivedCoreSha256() : "none").append("\n");
        sb.append("Derived Cache Hit: ").append(diag.getCacheHit() != null
                ? diag.getCacheHit().toString() : "n/a")
                .append(" (bytesWritten=").append(diag.getBytesWritten() != null
                        ? diag.getBytesWritten().toString() : "n/a")
                .append(", durationMs=").append(diag.getDerivedDurationMs()).append(")\n");
        sb.append("Startup Stage: ").append(diag.getStage() != null ? diag.getStage().name() : "unknown")
                .append(" (errorCode=").append(diag.getErrorCode() != null
                        ? SensitiveDataRedactor.redactLine(diag.getErrorCode()) : "none")
                .append(", exitClass=").append(diag.getExitClassification() != null
                        ? SensitiveDataRedactor.redactLine(diag.getExitClassification()) : "none")
                .append(")\n");
        sb.append("Stage Timings: ").append(SensitiveDataRedactor.redactLine(diag.formatTimingsSummary())).append("\n");
        sb.append("Last Error: ").append(includeCoreLog && CoreRuntimeState.lastError != null
                ? SensitiveDataRedactor.redactLine(CoreRuntimeState.lastError)
                : (diag.getErrorCode() != null ? SensitiveDataRedactor.redactLine(diag.getErrorCode()) : "none")).append("\n");
        sb.append("Server URL: ").append(CoreRuntimeState.serverUrl != null
                ? SensitiveDataRedactor.safeUrl(CoreRuntimeState.serverUrl) : "none").append("\n");
        if (!includeCoreLog) {
            sb.append("\nCore log and free-form error details excluded; include them explicitly in the preview if needed.\n");
            return sb.toString();
        }
        sb.append("\n=== Core Log (files/logs/core.log) ===\n");

        if (context == null) {
            sb.append("(context is null; cannot locate log file)\n");
            return sb.toString();
        }

        File logFile = new File(context.getFilesDir(), "logs/core.log");
        if (!logFile.exists() || logFile.length() == 0) {
            sb.append("(logs/core.log is empty or does not exist)\n");
        } else {
            try {
                long len = logFile.length();
                long skipBytes = Math.max(0, len - MAX_LOG_BYTES);
                try (FileInputStream fis = new FileInputStream(logFile)) {
                    if (skipBytes > 0) {
                        long skipped = fis.skip(skipBytes);
                        sb.append("... [truncated ").append(skipped).append(" bytes; showing last ")
                                .append(len - skipped).append(" bytes of ").append(len).append(" total] ...\n");
                    }
                    try (BufferedReader reader = new BufferedReader(new InputStreamReader(fis, UTF8))) {
                        String line;
                        while ((line = reader.readLine()) != null) {
                            sb.append(SensitiveDataRedactor.redactLine(line)).append("\n");
                        }
                    }
                }
            } catch (Exception e) {
                sb.append("Error reading log file: ").append(e.getMessage()).append("\n");
            }
        }
        return sb.toString();
    }

    private static String resolveWebViewPackage() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                android.content.pm.PackageInfo pkg = android.webkit.WebView.getCurrentWebViewPackage();
                if (pkg != null) {
                    return SensitiveDataRedactor.redactLine(
                            pkg.packageName + " (" + pkg.versionName + ")");
                }
            }
        } catch (Throwable ignored) {
        }
        return "unknown";
    }

    /** Opens a read-only preview. Clipboard stays unchanged until explicit confirmation. */
    public static void copyToClipboard(Context context) {
        preview(context, false, false);
    }

    /** Opens a read-only preview. No file or share Intent exists before confirmation. */
    public static void saveAndShare(Context context) {
        preview(context, true, false);
    }

    private static void preview(Context context, boolean share, boolean includeCoreLog) {
        if (context == null) return;
        try {
            final String report = collectDiagnostics(context, includeCoreLog);
            int mode = com.agy.theme.ThemePrefs.load(context);
            String themeName = mode == com.agy.theme.ThemeColors.MODE_LIGHT
                    ? "Theme.DeviceDefault.Light.Dialog.Alert" : "Theme.DeviceDefault.Dialog.Alert";
            int theme = context.getResources().getIdentifier(themeName, "style", "android");
            android.app.AlertDialog.Builder builder = new android.app.AlertDialog.Builder(context, theme)
                    .setTitle(context.getString(com.agy.R.string.logs_preview_title));
            DiagnosticPreviewLayout.Content content = DiagnosticPreviewLayout.create(builder.getContext(),
                    context.getString(includeCoreLog ? com.agy.R.string.logs_preview_with_logs
                            : com.agy.R.string.logs_preview_summary) + "\n\n" + report,
                    context.getString(com.agy.R.string.logs_preview_include_logs), includeCoreLog);
            android.app.AlertDialog dialog = builder.setView(content.root)
                    .setNegativeButton(context.getString(com.agy.R.string.logs_preview_cancel), null)
                    .setPositiveButton(context.getString(share ? com.agy.R.string.logs_preview_share
                            : com.agy.R.string.logs_preview_copy), (ignored, which) -> {
                        if (share) shareConfirmed(context, report);
                        else copyConfirmed(context, report);
                    }).show();
            content.setOnScopeChanged(checked -> {
                dialog.dismiss();
                preview(context, share, checked.booleanValue());
            });
        } catch (Exception error) {
            Toast.makeText(context, context.getString(com.agy.R.string.logs_export_failed,
                    error.getClass().getSimpleName()), Toast.LENGTH_SHORT).show();
        }
    }

    private static void copyConfirmed(Context context, String report) {
        try {
            ClipboardManager manager = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
            if (manager == null) throw new IllegalStateException("Clipboard unavailable");
            manager.setPrimaryClip(ClipData.newPlainText(context.getString(com.agy.R.string.logs_clip_label), report));
            Toast.makeText(context, context.getString(com.agy.R.string.logs_copied), Toast.LENGTH_SHORT).show();
        } catch (Exception error) {
            Toast.makeText(context, context.getString(com.agy.R.string.logs_copy_failed,
                    error.getClass().getSimpleName()), Toast.LENGTH_SHORT).show();
        }
    }

    private static void shareConfirmed(Context context, String report) {
        try {
            File directory = new File(context.getCacheDir(), "diagnostic-shares");
            if (!directory.isDirectory() && !directory.mkdirs()) throw new java.io.IOException("Private cache unavailable");
            File target = new File(directory, "antigravity-diagnostics-" + java.util.UUID.randomUUID() + ".txt");
            if (!com.agy.util.AtomicFileWriter.writePrivateBytes(target, report.getBytes(UTF8))) {
                throw new java.io.IOException("Private report write failed");
            }
            android.net.Uri uri = com.agy.util.AppFileProvider.getUriForFile(context, target);
            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, context.getString(com.agy.R.string.logs_share_subject))
                    .putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(context.getString(com.agy.R.string.logs_clip_label), uri));
            Intent chooser = Intent.createChooser(send, context.getString(com.agy.R.string.logs_share_title));
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            context.startActivity(chooser);
        } catch (Exception error) {
            Toast.makeText(context, context.getString(com.agy.R.string.logs_export_failed,
                    error.getClass().getSimpleName()), Toast.LENGTH_SHORT).show();
        }
    }
}
