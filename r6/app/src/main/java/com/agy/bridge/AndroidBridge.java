package com.agy.bridge;

import android.content.Context;
import android.webkit.JavascriptInterface;

import com.agy.accounts.AccountManager;
import com.agy.backup.BackupManager;
import com.agy.net.NetQuotaHealingManager;
import com.agy.runtime.RuntimeManager;
import com.agy.shell.ShizukuBridge;
import com.agy.theme.ThemeManager;
import com.agy.ui.MainActivity;
import com.agy.usage.UsageIndexManager;
import com.agy.workbench.WorkspaceGitBridge;
import com.agy.workspace.WorkspaceIndexManager;

import org.json.JSONObject;

import java.lang.ref.WeakReference;
import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Minimal, low-privilege JavaScript bridge for the app UI. It is visible to
 * embedded frames, so shell, notification, and arbitrary URL capabilities must
 * not be exposed here. Native-only getters below are intentionally unannotated.
 */
public final class AndroidBridge {

    private final UiBridge ui = new UiBridge();
    private final ThemeBridge themeBridge;
    private final EngineBridge engine;
    private final EngineConfigJson config;
    private final Context appContext;
    private final RuntimeManager runtimeManager;
    private final ShizukuBridge shizukuBridge;
    private final AccountManager accountManager;
    private final NetQuotaHealingManager healingManager;
    private final UsageIndexManager usageIndexManager;
    private final BackupManager backupManager;
    private final WorkspaceIndexManager workspaceIndexManager;
    private final WorkspaceGitBridge workspaceGitBridge;
    private final String blobBridgeToken = createBlobBridgeToken();
    private final ExecutorService envExecutor = Executors.newCachedThreadPool();
    private volatile WeakReference<MainActivity> activityRef;

    public AndroidBridge(Context context, RuntimeManager runtime,
                         ShizukuBridge shizuku, ThemeManager theme) {
        this.appContext = context.getApplicationContext();
        this.runtimeManager = runtime;
        this.shizukuBridge = shizuku;
        this.accountManager = new AccountManager(this.appContext);
        this.healingManager = new NetQuotaHealingManager(this.appContext, this.accountManager);
        this.usageIndexManager = new UsageIndexManager(this.appContext);
        this.backupManager = new BackupManager(this.appContext, this.usageIndexManager, null);
        this.workspaceIndexManager = new WorkspaceIndexManager(this.appContext);
        this.workspaceGitBridge = new WorkspaceGitBridge(this.appContext);
        this.themeBridge = new ThemeBridge(theme);
        this.engine = new EngineBridge(runtime);
        this.config = new EngineConfigJson(this.appContext, runtime, engine, shizuku, themeBridge);
    }

    /** Host activity, used to dismiss the native splash once the UI has painted. */
    public void setActivity(MainActivity activity) {
        this.activityRef = activity != null ? new WeakReference<MainActivity>(activity) : null;
        ui.setActivity(activity);
    }

    @JavascriptInterface
    public void onUiReady(String token) {
        if (matchesNativeBridgeToken(token)) {
            ui.onUiReady();
        }
    }

    @JavascriptInterface
    public void openDirectoryPicker(String token) {
        if (!matchesNativeBridgeToken(token)) return;
        final MainActivity act = activityRef != null ? activityRef.get() : MainActivity.activeActivity;
        if (act != null) {
            act.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    act.launchDirectoryPicker();
                }
            });
        }
    }

    @JavascriptInterface
    public void onUiError(String token, final String errorMessage) {
        if (matchesNativeBridgeToken(token)) {
            ui.onUiError(errorMessage);
        }
    }

    @JavascriptInterface
    public boolean setTheme(String token, String mode) {
        if (!matchesNativeBridgeToken(token)) return false;
        return themeBridge.setTheme(mode);
    }

    @JavascriptInterface
    public boolean setThemeByUser(String token, final String mode) {
        if (!matchesNativeBridgeToken(token)) return false;
        return themeBridge.setThemeByUser(mode);
    }

    @JavascriptInterface
    public void onVisualThemeChanged(String token, String visual) {
        if (!matchesNativeBridgeToken(token)) return;
        themeBridge.onVisualThemeChanged(visual);
    }

    @JavascriptInterface
    public String getTheme() {
        return themeBridge.getTheme();
    }

    @JavascriptInterface
    public boolean isDesktopMode() {
        return ui.isDesktopMode();
    }

    @JavascriptInterface
    public void setDesktopMode(String token, boolean enabled) {
        if (!matchesNativeBridgeToken(token)) return;
        ui.setDesktopMode(enabled);
    }

    @JavascriptInterface
    public void onOrientationSettled(String token, final int seq) {
        if (!matchesNativeBridgeToken(token)) {
            return;
        }
        final MainActivity act = activityRef != null ? activityRef.get() : MainActivity.activeActivity;
        if (act != null) {
            act.onOrientationSettled(seq);
        }
    }

    @JavascriptInterface
    public void setSurfaceColor(String token, final String colorStr) {
        if (!matchesNativeBridgeToken(token) || colorStr == null) {
            return;
        }
        final Integer parsed = parseCssColor(colorStr);
        if (parsed == null) {
            return;
        }
        final MainActivity act = activityRef != null ? activityRef.get() : MainActivity.activeActivity;
        if (act != null) {
            act.setSurfaceColor(parsed);
        }
    }

    private static Integer parseCssColor(String raw) {
        if (raw == null) {
            return null;
        }
        String s = raw.trim();
        try {
            if (s.startsWith("#")) {
                if (s.length() == 4) {
                    int r = Character.digit(s.charAt(1), 16);
                    int g = Character.digit(s.charAt(2), 16);
                    int b = Character.digit(s.charAt(3), 16);
                    if (r >= 0 && g >= 0 && b >= 0) {
                        return 0xFF000000 | (r * 17 << 16) | (g * 17 << 8) | (b * 17);
                    }
                } else if (s.length() == 7 || s.length() == 9) {
                    return android.graphics.Color.parseColor(s);
                }
            } else if (s.startsWith("rgb(") || s.startsWith("rgba(")) {
                int l = s.indexOf('(');
                int r = s.lastIndexOf(')');
                if (l > 0 && r > l) {
                    String[] parts = s.substring(l + 1, r).split(",");
                    if (parts.length >= 3) {
                        int cr = Math.max(0, Math.min(255, Math.round(Float.parseFloat(parts[0].trim()))));
                        int cg = Math.max(0, Math.min(255, Math.round(Float.parseFloat(parts[1].trim()))));
                        int cb = Math.max(0, Math.min(255, Math.round(Float.parseFloat(parts[2].trim()))));
                        return 0xFF000000 | (cr << 16) | (cg << 8) | cb;
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    // Native-only helpers used while preparing the trusted app document.
    public boolean isEngineReady() {
        return engine.isReady();
    }

    public int getEnginePort() {
        return engine.getPort();
    }

    public String getEngineBaseUrl() {
        return engine.getBaseUrl();
    }

    public String getCsrfToken() {
        return engine.getCsrfToken();
    }

    public String getConfig() {
        return config.get();
    }

    /** Native-only token inserted into the trusted top-level document. */
    public String getBlobBridgeToken() {
        return blobBridgeToken;
    }

    /** Saves a downloaded blob only for scripts holding the top-level document token. */
    @JavascriptInterface
    public void saveBlob(String token, String base64Data, String filename, String mimeType) {
        if (!matchesNativeBridgeToken(token)) {
            return;
        }
        final MainActivity act = activityRef != null ? activityRef.get() : MainActivity.activeActivity;
        if (act != null) {
            com.agy.ui.download.FileDownloader.handleBlobData(
                    act, base64Data, filename, mimeType);
        }
    }

    @JavascriptInterface
    public String getEnvStatus(String token) {
        if (!matchesNativeBridgeToken(token)) {
            return "{\"error\":\"unauthorized\"}";
        }
        return com.agy.shell.EnvDiagnostics.getStatusJson(appContext, runtimeManager, shizukuBridge);
    }

    @JavascriptInterface
    public String requestShizukuPermission(String token) {
        if (!matchesNativeBridgeToken(token)) {
            return "{\"ok\":false,\"message\":\"unauthorized\"}";
        }
        final MainActivity act = activityRef != null ? activityRef.get() : MainActivity.activeActivity;
        return com.agy.shell.EnvDiagnostics.requestShizukuPermission(act, appContext, shizukuBridge);
    }

    @JavascriptInterface
    public String testRish(String token) {
        if (!matchesNativeBridgeToken(token)) {
            return "{\"ok\":false,\"output\":\"unauthorized\"}";
        }
        return com.agy.shell.EnvDiagnostics.testRishJson(shizukuBridge);
    }

    @JavascriptInterface
    public String repairEnvironment(String token) {
        if (!matchesNativeBridgeToken(token)) {
            return "{\"ok\":false,\"output\":\"unauthorized\"}";
        }
        return com.agy.shell.EnvDiagnostics.repairEnvironmentJson(appContext);
    }

    @JavascriptInterface
    public String installEnvTool(String token, String toolName) {
        if (!matchesNativeBridgeToken(token)) {
            return "{\"ok\":false,\"output\":\"unauthorized\"}";
        }
        return com.agy.shell.EnvDiagnostics.installToolJson(appContext, toolName);
    }

    @JavascriptInterface
    public void getEnvStatusAsync(String token, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.shell.EnvDiagnostics.getStatusJson(appContext, runtimeManager, shizukuBridge);
            }
        });
    }

    @JavascriptInterface
    public void requestShizukuPermissionAsync(String token, final String reqId) {
        final MainActivity act = activityRef != null ? activityRef.get() : MainActivity.activeActivity;
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.shell.EnvDiagnostics.requestShizukuPermission(act, appContext, shizukuBridge);
            }
        });
    }

    @JavascriptInterface
    public void testRishAsync(String token, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.shell.EnvDiagnostics.testRishJson(shizukuBridge);
            }
        });
    }

    @JavascriptInterface
    public void repairEnvironmentAsync(String token, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.shell.EnvDiagnostics.repairEnvironmentJson(appContext);
            }
        });
    }

    @JavascriptInterface
    public void installEnvToolAsync(String token, final String toolName, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.shell.EnvDiagnostics.installToolJson(appContext, toolName);
            }
        });
    }

    @JavascriptInterface
    public void prepareEnvRestartAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.runtime.EnvInstallScheduler.prepareRestartJson(payloadJson);
            }
        });
    }

    // ---- Multi-account switcher & simplified OAuth bridge -----------------

    @JavascriptInterface
    public void listAccountsAsync(String token, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.listAccountsJson();
            }
        });
    }

    @JavascriptInterface
    public void refreshAllAccountsAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override public String call() {
                return accountManager.refreshAllAccountsJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void syncCurrentAccountAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.syncCurrentAccountJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void prepareOAuthAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.prepareOAuthJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void startOAuthLoginAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.startOAuthLoginJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void submitOAuthCodeAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.submitOAuthCodeJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void cancelOAuthAsync(String token, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.cancelOAuthJson();
            }
        });
    }

    @JavascriptInterface
    public void importRefreshTokensAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.importRefreshTokensJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void quotaFailoverAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override public String call() { return accountManager.quotaFailoverJson(payloadJson); }
        });
    }

    @JavascriptInterface
    public void switchAccountAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.switchAccountJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void deleteAccountAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.deleteAccountJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void exportAccountsAsync(String token, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.exportAccountsJson();
            }
        });
    }

    @JavascriptInterface
    public void exportAccountsAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.exportAccountsJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void refreshAccountTokenAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return accountManager.refreshAccountTokenJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void openSystemPrompts(String token) {
        if (!matchesNativeBridgeToken(token)) return;
        final MainActivity a = activityRef != null ? activityRef.get() : MainActivity.activeActivity;
        if (a != null) a.runOnUiThread(() -> com.agy.prompts.PromptManager.show(a));
    }

    @JavascriptInterface
    public void getSystemPromptsAsync(String token, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.prompts.PromptManager.getStateJson(appContext);
            }
        });
    }

    @JavascriptInterface
    public void saveSystemPromptAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.prompts.PromptManager.saveProfileJson(appContext, payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void deleteSystemPromptAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.prompts.PromptManager.deleteProfileJson(appContext, payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void applySystemPromptAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.prompts.PromptManager.applyProfileJson(appContext, payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void getSystemPromptHistoryAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.prompts.PromptManager.getHistoryJson(appContext, payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void restoreSystemPromptVersionAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.prompts.PromptManager.restoreVersionJson(appContext, payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void previewSystemPromptsImportAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.prompts.PromptManager.previewImportJson(appContext, payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void commitSystemPromptsImportAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return com.agy.prompts.PromptManager.commitImportJson(appContext, payloadJson);
            }
        });
    }

    // ---- M3 Usage Index & Selective Backup/Restore bridge -----------------

    @JavascriptInterface
    public void getUsageIndexStateAsync(String token, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return usageIndexManager.getUsageIndexStateJson();
            }
        });
    }

    @JavascriptInterface
    public void upsertUsageBatchAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return usageIndexManager.upsertUsageBatchJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void migrateLegacyUsageAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return usageIndexManager.migrateLegacyUsageJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void clearUsageIndexAsync(String token, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return usageIndexManager.clearUsageIndexJson();
            }
        });
    }

    @JavascriptInterface
    public void exportBackupAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return backupManager.exportBackupJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void preflightBackupImportAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return backupManager.preflightBackupImportJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void commitBackupImportAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return backupManager.commitBackupImportJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void listBackupFilesAsync(String token, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return backupManager.listBackupFilesJson();
            }
        });
    }

    // ---- M4 Pro Workbench: Workspace Index & Read-Only Git/Diff bridge ----

    @JavascriptInterface
    public void listWorkspacesAndValidateAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return workspaceIndexManager.listWorkspacesAndValidateJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void saveWorkspacePrefsAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return workspaceIndexManager.saveWorkspacePrefsJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void validateWorkspacePathAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return workspaceIndexManager.validateWorkspacePathJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void searchLocalWorkspaceIndexAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return workspaceIndexManager.searchLocalWorkspaceIndexJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void workbenchProbeAsync(String token, final String reqId, final String workspacePath) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return workspaceGitBridge.probeCapabilitiesJson(workspacePath);
            }
        });
    }

    @JavascriptInterface
    public void workbenchListFilesAsync(
            String token,
            final String reqId,
            final String workspacePath,
            final String relSubdir,
            final int maxEntries
    ) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return workspaceGitBridge.listWorkspaceFilesJson(workspacePath, relSubdir, maxEntries);
            }
        });
    }

    @JavascriptInterface
    public void workbenchReadFileAsync(
            String token,
            final String reqId,
            final String workspacePath,
            final String relPath,
            final int offsetLine,
            final int lineCount,
            final boolean forceFull
    ) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return workspaceGitBridge.readFileWindowJson(
                        workspacePath, relPath, offsetLine, lineCount, forceFull);
            }
        });
    }

    @JavascriptInterface
    public void workbenchGitStatusAsync(String token, final String reqId, final String workspacePath) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return workspaceGitBridge.getGitStatusJson(workspacePath);
            }
        });
    }

    @JavascriptInterface
    public void workbenchGitDiffAsync(
            String token,
            final String reqId,
            final String workspacePath,
            final String relPath,
            final boolean staged,
            final int maxBytes
    ) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return workspaceGitBridge.getGitDiffJson(workspacePath, relPath, staged, maxBytes);
            }
        });
    }

    @JavascriptInterface
    public void workbenchGitLogAsync(
            String token,
            final String reqId,
            final String workspacePath,
            final int limit
    ) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return workspaceGitBridge.getGitLogJson(workspacePath, limit);
            }
        });
    }

    @JavascriptInterface
    public void workbenchPreviewRevertAsync(
            String token,
            final String reqId,
            final String workspacePath,
            final String pathsJson
    ) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return workspaceGitBridge.previewRevertJson(workspacePath, pathsJson);
            }
        });
    }

    @JavascriptInterface
    public void netHealDiagnoseAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return healingManager.runDiagnosticsJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void netHealLevel1ProxyAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return healingManager.healLevel1ProxyRebindJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void netHealLevel2RefreshAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return healingManager.healLevel2SilentRefreshJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void netHealLevel3PurgeCacheAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return healingManager.healLevel3TargetedCachePurgeJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void netHealResetSessionAsync(String token, final String payloadJson, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return healingManager.resetSessionForReloginJson(payloadJson);
            }
        });
    }

    @JavascriptInterface
    public void netHealGetLogsAsync(String token, final int limit, final String reqId) {
        runEnvAsync(token, reqId, new java.util.concurrent.Callable<String>() {
            @Override
            public String call() {
                return healingManager.getHealingLogsJson(limit);
            }
        });
    }

    private void runEnvAsync(String token, final String reqId, final java.util.concurrent.Callable<String> work) {
        if (!matchesNativeBridgeToken(token)) {
            dispatchEnvCallback(reqId, "{\"ok\":false,\"error\":\"unauthorized\"}");
            return;
        }
        envExecutor.execute(new Runnable() {
            @Override
            public void run() {
                String json;
                try {
                    json = work.call();
                } catch (Throwable t) {
                    json = "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(t.getMessage())) + "}";
                }
                dispatchEnvCallback(reqId, json);
            }
        });
    }

    private void dispatchEnvCallback(final String reqId, final String json) {
        final MainActivity act = activityRef != null ? activityRef.get() : MainActivity.activeActivity;
        if (act != null && reqId != null) {
            act.evaluateJs("window.__agyEnvCb&&window.__agyEnvCb("
                    + JSONObject.quote(reqId) + ","
                    + JSONObject.quote(json == null ? "null" : json) + ");");
        }
    }

    private boolean matchesNativeBridgeToken(String candidate) {
        if (candidate == null || candidate.length() != blobBridgeToken.length()) {
            return false;
        }
        try {
            byte[] expected = blobBridgeToken.getBytes(Charset.forName("UTF-8"));
            byte[] actual = candidate.getBytes(Charset.forName("UTF-8"));
            return MessageDigest.isEqual(expected, actual);
        } catch (Exception ignored) {
            return false;
        }
    }

    private static String createBlobBridgeToken() {
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        char[] hex = "0123456789abcdef".toCharArray();
        char[] encoded = new char[random.length * 2];
        for (int i = 0; i < random.length; i++) {
            int value = random[i] & 0xff;
            encoded[i * 2] = hex[value >>> 4];
            encoded[i * 2 + 1] = hex[value & 0x0f];
        }
        return new String(encoded);
    }
}
