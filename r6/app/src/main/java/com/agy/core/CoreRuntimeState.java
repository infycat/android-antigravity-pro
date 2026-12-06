package com.agy.core;

import com.agy.runtime.RuntimeConfig;

/** Cross-component state shared by the service, the bridge and the UI. */
public final class CoreRuntimeState {

    private CoreRuntimeState() {
    }

    /** Published once the core answers on its loopback port. */
    public static volatile String serverUrl = null;
    public static volatile int httpsPort = RuntimeConfig.DEFAULT_HTTPS_PORT;
    public static volatile String csrfToken = null;

    /** Fail-closed startup error, surfaced to the UI instead of a hung splash. */
    public static volatile String lastError = null;
    /** True while an unexpected exit is being auto-restarted (transient, not fatal). */
    public static volatile boolean restarting = false;
    /** Bumped on every successful ready; the UI reloads the app when it changes. */
    public static volatile int readyGeneration = 0;

    /** Structured startup stage and telemetry for diagnostics. */
    public static volatile StartupStage startupStage = StartupStage.ASSETS_VERIFYING;
    public static final StartupDiagnostic startupDiagnostic = new StartupDiagnostic();

    /** Proxy fingerprint currently injected into the active language_server process. */
    public static volatile String activeProxyFingerprint = "";
    /** When true, next HTTP client connection closes instead of reusing a stale socket. */
    public static volatile boolean forceConnectionCloseOnce = false;

    public static void setStage(StartupStage stage) {
        if (stage == null) {
            return;
        }
        startupStage = stage;
        startupDiagnostic.enterStage(stage);
    }

    public static void markFailed(String errorCode, String detail) {
        startupStage = StartupStage.FAILED;
        startupDiagnostic.markFailed(errorCode, detail);
    }

    public static void resetStartupTelemetry() {
        startupStage = StartupStage.ASSETS_VERIFYING;
        startupDiagnostic.reset(StartupStage.ASSETS_VERIFYING);
    }
}
