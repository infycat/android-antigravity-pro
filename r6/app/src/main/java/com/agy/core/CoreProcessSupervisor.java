package com.agy.core;

import android.content.Context;
import android.util.Log;

import com.agy.prompts.DerivedCoreManager;
import com.agy.runtime.EmulatorCoreCompat;
import com.agy.runtime.RuntimeManager;
import com.agy.util.CoreUrl;
import com.agy.util.ErrorText;
import com.agy.util.ProcessUtils;
import com.agy.util.SensitiveDataRedactor;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.Writer;
import java.util.Locale;

/**
 * Supervises the core for its whole life. One pass = install, launch, wait for
 * ready, then block until exit. Intentional stops end the loop; an unexpected
 * exit is auto-restarted with exponential backoff up to MAX_RESTARTS, the
 * budget refilling after SUSTAINED_READY_MS of uptime.
 */
public final class CoreProcessSupervisor {

    private static final String TAG = "CoreProcessSupervisor";

    public enum ExitClassification {
        USER_STOP,
        INTENTIONAL_RESTART,
        EARLY_EXIT,
        READY_TIMEOUT,
        CRASH_RESTARTING,
        CRASH_EXHAUSTED,
        QEMU_RUNNER_ERROR
    }

    public static final class ExitSummary {
        public final ExitClassification classification;
        public final int exitCode;
        public final String signalName;
        public final boolean portInUseHint;
        public final String detail;

        public ExitSummary(ExitClassification classification, int exitCode,
                           String signalName, boolean portInUseHint, String detail) {
            this.classification = classification;
            this.exitCode = exitCode;
            this.signalName = signalName;
            this.portInUseHint = portInUseHint;
            this.detail = detail;
        }
    }

    private final Context appContext;
    private final RuntimeManager runtime;
    private final OpenUrlWatcher openUrlWatcher;
    private final com.agy.log.LogRingBuffer logBuffer;
    private final Runnable terminalListener;

    private volatile Process process;
    private volatile boolean stopping = false;
    private volatile boolean intentionalRestart = false;
    private volatile Runnable beforeRelaunchHook = null;
    private final Object readyMonitor = new Object();
    private Thread worker;

    public CoreProcessSupervisor(Context context, RuntimeManager runtime,
                                 OpenUrlWatcher openUrlWatcher,
                                 com.agy.log.LogRingBuffer logBuffer,
                                 Runnable terminalListener) {
        this.appContext = context.getApplicationContext();
        this.runtime = runtime;
        this.openUrlWatcher = openUrlWatcher;
        this.logBuffer = logBuffer;
        this.terminalListener = terminalListener;
    }

    public void start() {
        stopping = false;
        CoreRuntimeState.resetStartupTelemetry();
        worker = new Thread(this::runCore, "CoreServerThread");
        worker.start();
    }

    public void stop() {
        stopping = true;
        intentionalRestart = false;
        beforeRelaunchHook = null;
        CoreRuntimeState.startupDiagnostic.setExitClassification(ExitClassification.USER_STOP.name());
        destroy(process);
        if (worker != null) {
            worker.interrupt();
        }
        synchronized (readyMonitor) {
            readyMonitor.notifyAll();
        }
    }

    /**
     * Cleanly restarts the language_server process without counting it as a
     * crash or burning the backoff budget. {@code afterStopBeforeStart} runs
     * immediately after the old process terminates and before the new process
     * starts (ideal for re-asserting credential files). Blocks until the new
     * core passes readiness probe or {@code timeoutMs} elapses.
     */
    public boolean restartAndWaitReady(Runnable afterStopBeforeStart, long timeoutMs) {
        if (stopping) {
            return false;
        }
        int prevGen = CoreRuntimeState.readyGeneration;
        beforeRelaunchHook = afterStopBeforeStart;
        intentionalRestart = true;
        CoreRuntimeState.startupDiagnostic.setExitClassification(ExitClassification.INTENTIONAL_RESTART.name());
        CoreRuntimeState.serverUrl = null;
        CoreRuntimeState.lastError = null;
        CoreRuntimeState.restarting = false;
        destroy(process);

        long deadline = System.currentTimeMillis() + Math.max(1000L, timeoutMs);
        synchronized (readyMonitor) {
            while (!stopping) {
                if (CoreRuntimeState.readyGeneration > prevGen && CoreRuntimeState.serverUrl != null) {
                    return true;
                }
                long remaining = deadline - System.currentTimeMillis();
                if (remaining <= 0) {
                    return false;
                }
                try {
                    readyMonitor.wait(Math.min(remaining, 250L));
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    return false;
                }
            }
        }
        return false;
    }

    public static String signalNameForExitCode(int exitCode) {
        switch (exitCode) {
            case 132:
                return "SIGILL";
            case 134:
                return "SIGABRT";
            case 137:
                return "SIGKILL";
            case 139:
                return "SIGSEGV";
            case 143:
                return "SIGTERM";
            default:
                if (exitCode > 128 && exitCode <= 192) {
                    return "SIGNAL_" + (exitCode - 128);
                }
                return null;
        }
    }

    public static boolean hasPortInUseHint(String logTail) {
        if (logTail == null || logTail.isEmpty()) {
            return false;
        }
        String lower = logTail.toLowerCase(Locale.US);
        return lower.contains("eaddrinuse") || lower.contains("address already in use");
    }

    public static ExitSummary classifyExit(
            boolean stopping,
            boolean intentionalRestart,
            boolean wasReady,
            boolean readyTimedOut,
            boolean qemuRunnerError,
            int exitCode,
            int attemptAfterIncrement,
            int maxRestarts,
            String logTail) {
        if (stopping) {
            return new ExitSummary(ExitClassification.USER_STOP, exitCode, null, false, "user stop");
        }
        if (intentionalRestart) {
            return new ExitSummary(ExitClassification.INTENTIONAL_RESTART, exitCode, null, false,
                    "intentional restart");
        }
        if (qemuRunnerError) {
            return new ExitSummary(ExitClassification.QEMU_RUNNER_ERROR, exitCode, null, false,
                    "verified QEMU runner unavailable or invalid");
        }
        if (readyTimedOut) {
            boolean portBusy = hasPortInUseHint(logTail);
            String detail = portBusy ? "ready timeout (EADDRINUSE detected in core.log)" : "ready timeout";
            return new ExitSummary(ExitClassification.READY_TIMEOUT, exitCode, null, portBusy, detail);
        }
        String sig = signalNameForExitCode(exitCode);
        boolean portBusy = hasPortInUseHint(logTail);
        if (!wasReady) {
            StringBuilder sb = new StringBuilder("early exit code=").append(exitCode);
            if (sig != null) {
                sb.append(" signal=").append(sig);
            }
            if (portBusy) {
                sb.append(" (EADDRINUSE)");
            }
            return new ExitSummary(ExitClassification.EARLY_EXIT, exitCode, sig, portBusy, sb.toString());
        }
        if (attemptAfterIncrement > maxRestarts) {
            StringBuilder sb = new StringBuilder("crashed max restarts exhausted code=").append(exitCode);
            if (sig != null) {
                sb.append(" signal=").append(sig);
            }
            return new ExitSummary(ExitClassification.CRASH_EXHAUSTED, exitCode, sig, portBusy, sb.toString());
        }
        StringBuilder sb = new StringBuilder("crash restarting code=").append(exitCode);
        if (sig != null) {
            sb.append(" signal=").append(sig);
        }
        return new ExitSummary(ExitClassification.CRASH_RESTARTING, exitCode, sig, portBusy, sb.toString());
    }

    private void runCore() {
        try {
            runCoreLoop();
        } finally {
            WakeLockHolder.releaseStartupGlobal();
            if (!stopping && terminalListener != null) {
                try {
                    terminalListener.run();
                } catch (Exception e) {
                    Log.w(TAG, "terminal callback failed", e);
                }
            }
        }
    }

    private void runCoreLoop() {
        int attempt = 0;
        while (!stopping) {
            Writer log = CoreLogWriter.open(appContext.getFilesDir());
            try {
                CoreRuntimeState.lastError = null;
                CoreRuntimeState.restarting = false;
                CoreRuntimeState.setStage(StartupStage.ASSETS_VERIFYING);

                // Bootstrap before the diagnostic gate: an empty supported emulator is recoverable.
                com.agy.runtime.EmulatorRunnerInstaller.ensure(appContext.getFilesDir(), EmulatorCoreCompat.required());
                EmulatorCoreCompat.RunnerDiagnostic runnerDiag = EmulatorCoreCompat.checkRunner(appContext);
                CoreRuntimeState.startupDiagnostic.recordCompat(
                        runnerDiag.compatMode,
                        EmulatorCoreCompat.required() ? Boolean.valueOf(runnerDiag.isReadyOrNotRequired()) : null,
                        EmulatorCoreCompat.webViewLayerType());
                if (!runnerDiag.isReadyOrNotRequired()) {
                    ExitSummary summary = classifyExit(false, false, false, false, true, -1, 0,
                            CoreRestartPolicy.MAX_RESTARTS, "");
                    CoreRuntimeState.startupDiagnostic.setExitClassification(summary.classification.name());
                    CoreRuntimeState.lastError = "QEMU runner error (" + runnerDiag.state + "): " + runnerDiag.detail;
                    CoreRuntimeState.markFailed("ERR_QEMU_RUNNER", CoreRuntimeState.lastError);
                    CoreLogWriter.writeFatalLine(log, CoreRuntimeState.lastError);
                    break;
                }

                CoreRuntimeState.setStage(StartupStage.PROCESS_STARTING);
                Process proc = CoreLauncher.launch(runtime, appContext.getFilesDir());
                process = proc;

                final Writer streamWriter = log;
                Thread streamer = new Thread(() -> streamLog(proc, streamWriter), "CoreStreamThread");
                streamer.setDaemon(true);
                streamer.start();

                if (!waitForReady(proc, log)) {
                    if (stopping) {
                        CoreRuntimeState.startupDiagnostic.setExitClassification(ExitClassification.USER_STOP.name());
                        break;
                    }
                    if (intentionalRestart) {
                        runIntentionalRelaunchHook();
                        attempt = 0;
                        continue;
                    }
                    // Ready timeout / launch death / pin mismatch is fatal: no blind auto-restart.
                    if (CoreRuntimeState.lastError == null) {
                        String tail = CoreLogWriter.readRecentLines(appContext.getFilesDir(), 10);
                        ExitSummary summary = classifyExit(false, false, false, true, false, -1, 0,
                                CoreRestartPolicy.MAX_RESTARTS, tail);
                        CoreRuntimeState.startupDiagnostic.setExitClassification(summary.classification.name());
                        String msg = appContext.getString(
                                com.agy.R.string.error_core_ready_timeout, CoreReadyProbe.READY_TIMEOUT_MS);
                        if (summary.portInUseHint) {
                            msg += " (EADDRINUSE detected)";
                        }
                        if (!tail.isEmpty()) {
                            msg += "\n--- core.log tail ---\n" + tail;
                        }
                        CoreRuntimeState.lastError = msg;
                        CoreRuntimeState.markFailed("ERR_READY_TIMEOUT", summary.detail);
                        CoreLogWriter.writeFatalLine(log, CoreRuntimeState.lastError);
                    }
                    WakeLockHolder.releaseStartupGlobal();
                    destroy(proc);
                    break;
                }

                long readyAt = System.currentTimeMillis();
                try {
                    proc.waitFor();
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                }
                if (stopping) {
                    CoreRuntimeState.startupDiagnostic.setExitClassification(ExitClassification.USER_STOP.name());
                    break;
                }
                if (intentionalRestart) {
                    runIntentionalRelaunchHook();
                    attempt = 0;
                    continue;
                }

                int code = ProcessUtils.exitCode(proc);
                if (System.currentTimeMillis() - readyAt >= CoreRestartPolicy.SUSTAINED_READY_MS) {
                    attempt = 0;
                }
                CoreRuntimeState.serverUrl = null;
                attempt++;
                String tail = CoreLogWriter.readRecentLines(appContext.getFilesDir(), 15);
                ExitSummary summary = classifyExit(false, false, true, false, false, code,
                        attempt, CoreRestartPolicy.MAX_RESTARTS, tail);
                CoreRuntimeState.startupDiagnostic.setExitClassification(summary.classification.name());
                String extraInfo = (summary.signalName != null ? " [" + summary.signalName + "]" : "")
                        + (summary.portInUseHint ? " [EADDRINUSE]" : "");

                if (summary.classification == ExitClassification.CRASH_EXHAUSTED) {
                    CoreRuntimeState.restarting = false;
                    CoreRuntimeState.lastError = appContext.getString(
                            com.agy.R.string.error_core_crashed_max, CoreRestartPolicy.MAX_RESTARTS, code)
                            + extraInfo
                            + (tail.isEmpty() ? "" : "\n--- core.log tail ---\n" + tail);
                    CoreRuntimeState.markFailed("ERR_CRASH_EXHAUSTED", summary.detail);
                    CoreLogWriter.writeFatalLine(log, CoreRuntimeState.lastError);
                    com.agy.log.CrashRecorder.recordCrash(appContext, code, System.currentTimeMillis() - readyAt,
                            CoreRuntimeState.lastError, logBuffer);
                    break;
                }
                long delay = CoreRestartPolicy.delayFor(attempt);
                CoreRuntimeState.restarting = true;
                CoreRuntimeState.lastError = appContext.getString(
                        com.agy.R.string.error_core_restarting,
                        code, (delay / 1000), attempt, CoreRestartPolicy.MAX_RESTARTS)
                        + extraInfo
                        + (tail.isEmpty() ? "" : "\n--- core.log tail ---\n" + tail);
                Log.w(TAG, CoreRuntimeState.lastError);
                CoreLogWriter.writeFatalLine(log, CoreRuntimeState.lastError);
                com.agy.log.CrashRecorder.recordCrash(appContext, code, System.currentTimeMillis() - readyAt,
                        CoreRuntimeState.lastError, logBuffer);
                CoreLogWriter.closeQuietly(log);
                log = null;
                sleepInterruptible(delay);
            } catch (Exception e) {
                if (stopping) {
                    break;
                }
                Log.e(TAG, "core start failed", e);
                String errCode = extractErrorCode(e);
                if ("ERR_QEMU_RUNNER".equals(errCode)) {
                    CoreRuntimeState.startupDiagnostic.setExitClassification(
                            ExitClassification.QEMU_RUNNER_ERROR.name());
                }
                CoreRuntimeState.lastError = ErrorText.describe(e);
                CoreRuntimeState.markFailed(errCode, CoreRuntimeState.lastError);
                CoreLogWriter.writeFatalLine(log, "core start failed: " + CoreRuntimeState.lastError);
                // install/launch failure: fail-closed, user retries from the splash.
                break;
            } finally {
                CoreLogWriter.closeQuietly(log);
            }
        }
    }

    private boolean waitForReady(Process proc, Writer log) {
        long start = System.currentTimeMillis();
        String csrf = runtime.getCsrfToken();
        int port = CoreRuntimeState.httpsPort;
        CoreRuntimeState.setStage(StartupStage.HTTPS_PROBING);
        while (System.currentTimeMillis() - start < CoreReadyProbe.READY_TIMEOUT_MS) {
            if (stopping || intentionalRestart) {
                return false;
            }
            if (!ProcessUtils.isAlive(proc)) {
                if (intentionalRestart) {
                    return false;
                }
                int code = ProcessUtils.exitCode(proc);
                ProcessUtils.sleep(200);
                String lastLogs = CoreLogWriter.readRecentLines(appContext.getFilesDir(), 10);
                ExitSummary summary = classifyExit(false, false, false, false, false, code, 0,
                        CoreRestartPolicy.MAX_RESTARTS, lastLogs);
                CoreRuntimeState.startupDiagnostic.setExitClassification(summary.classification.name());
                String extraInfo = (summary.signalName != null ? " [" + summary.signalName + "]" : "")
                        + (summary.portInUseHint ? " [EADDRINUSE]" : "");
                CoreRuntimeState.lastError = appContext.getString(
                        com.agy.R.string.error_core_exited_early, code)
                        + extraInfo
                        + (lastLogs.isEmpty() ? "" : "\n--- core.log tail ---\n" + lastLogs);
                CoreRuntimeState.markFailed("ERR_EARLY_EXIT", summary.detail);
                CoreLogWriter.writeFatalLine(log, CoreRuntimeState.lastError);
                return false;
            }
            CoreReadyProbe.ProbeResult probe = CoreReadyProbe.probeDetailed(appContext, port, csrf);
            if (probe.status == CoreReadyProbe.ProbeStatus.RPC_UNAVAILABLE) {
                CoreRuntimeState.setStage(StartupStage.RPC_PROBING);
            } else if (probe.isTerminal()) {
                CoreRuntimeState.lastError = "Core security/probe check failed (" + probe.errorCode + "): "
                        + probe.detail;
                CoreRuntimeState.markFailed(probe.errorCode, probe.detail);
                CoreLogWriter.writeFatalLine(log, CoreRuntimeState.lastError);
                return false;
            } else if (probe.isReady()) {
                CoreRuntimeState.setStage(StartupStage.RPC_PROBING);
                CoreRuntimeState.serverUrl = CoreUrl.startUrl(port, csrf);
                CoreRuntimeState.lastError = null;
                CoreRuntimeState.restarting = false;
                CoreRuntimeState.readyGeneration++;
                CoreRuntimeState.setStage(StartupStage.BRIDGE_LOADING);
                WakeLockHolder.releaseStartupGlobal();
                synchronized (readyMonitor) {
                    readyMonitor.notifyAll();
                }
                String readyStatus = "core ready on 127.0.0.1:" + port;
                Log.i(TAG, readyStatus);
                CoreLogWriter.writeLine(log, readyStatus);
                CoreLogWriter.flushNow(log);
                return true;
            }
        }
        return false;
    }

    private static String extractErrorCode(Exception e) {
        Throwable cur = e;
        while (cur != null) {
            if (cur instanceof DerivedCoreManager.DerivedCoreException) {
                return ((DerivedCoreManager.DerivedCoreException) cur).errorCode;
            }
            if (cur instanceof IllegalStateException && cur.getMessage() != null
                    && cur.getMessage().contains("QEMU")) {
                return "ERR_QEMU_RUNNER";
            }
            cur = cur.getCause();
        }
        return "ERR_CORE_START";
    }

    private void runIntentionalRelaunchHook() {
        intentionalRestart = false;
        CoreRuntimeState.serverUrl = null;
        CoreRuntimeState.lastError = null;
        CoreRuntimeState.restarting = false;
        Runnable hook = beforeRelaunchHook;
        beforeRelaunchHook = null;
        if (hook != null) {
            try {
                hook.run();
            } catch (Exception e) {
                Log.w(TAG, "before-relaunch hook failed", e);
            }
        }
        Log.i(TAG, "relaunching core after intentional account-switch restart");
    }

    private void streamLog(Process proc, Writer log) {
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(proc.getInputStream()))) {
            String line;
            while ((line = reader.readLine()) != null) {
                String safeLine = SensitiveDataRedactor.redactLine(line);
                Log.d(TAG, safeLine);
                if (logBuffer != null) {
                    logBuffer.appendLine(safeLine);
                }
                CoreLogWriter.writeLine(log, safeLine);
                openUrlWatcher.handleStreamLine(line);
            }
        } catch (Exception e) {
            Log.w(TAG, "log stream ended", e);
        } finally {
            CoreLogWriter.flushNow(log);
        }
    }

    private void sleepInterruptible(long ms) {
        long end = System.currentTimeMillis() + ms;
        while (!stopping) {
            long left = end - System.currentTimeMillis();
            if (left <= 0) {
                return;
            }
            ProcessUtils.sleep(Math.min(left, 250));
        }
    }

    private static void destroy(Process proc) {
        if (proc != null) {
            try {
                proc.destroy();
            } catch (Exception ignored) {
            }
            try {
                proc.destroyForcibly();
            } catch (Exception ignored) {
            }
        }
        CoreLauncher.killOrphanCoreProcesses();
    }
}
