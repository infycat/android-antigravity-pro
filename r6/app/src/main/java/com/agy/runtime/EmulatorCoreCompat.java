package com.agy.runtime;

import android.content.Context;
import android.os.Build;
import com.agy.util.Sha256;
import java.io.File;
import java.util.List;

/** Optional x86 emulator runner. ARM devices keep their original launch path.
 * A missing QEMU runner is downloaded by EmulatorRunnerInstaller from a pinned source and hash.
 */
public final class EmulatorCoreCompat {
    public static final String RUNNER_REL_PATH = "compat/qemu-aarch64";
    public static final String EXPECTED_RUNNER_SHA256 =
            "dce64b2dc6b005485c7aa735a7ea39cb0006bf7e5badc28b324b2cd0c73d883f";

    public enum RunnerState {
        NOT_REQUIRED,
        READY,
        MISSING,
        NOT_EXECUTABLE,
        HASH_MISMATCH,
        ERROR
    }

    public static final class RunnerDiagnostic {
        public final boolean required;
        public final RunnerState state;
        public final String compatMode;
        public final String sha256Prefix;
        public final String detail;

        public RunnerDiagnostic(boolean required, RunnerState state, String compatMode,
                                String sha256Prefix, String detail) {
            this.required = required;
            this.state = state;
            this.compatMode = compatMode;
            this.sha256Prefix = sha256Prefix;
            this.detail = detail;
        }

        public boolean isReadyOrNotRequired() {
            return state == RunnerState.NOT_REQUIRED || state == RunnerState.READY;
        }
    }

    private EmulatorCoreCompat() {}

    public static boolean required() {
        return Build.SUPPORTED_ABIS != null
                && Build.SUPPORTED_ABIS.length > 0
                && "x86_64".equals(Build.SUPPORTED_ABIS[0]);
    }

    /** Rendering policy shared by the factory and startup diagnostics. */
    public static boolean useSoftwareWebView() {
        return required() && !com.agy.BuildConfig.PUBLIC_RELEASE;
    }

    public static String webViewLayerType() {
        return useSoftwareWebView() ? "SOFTWARE" : "NONE";
    }

    public static String compatMode() {
        return required() ? "qemu-aarch64" : "native-arm64";
    }

    public static boolean isRunnerReady(Context context) {
        return checkRunner(context).isReadyOrNotRequired();
    }

    public static RunnerDiagnostic checkRunner(Context context) {
        boolean req = required();
        if (!req) {
            return new RunnerDiagnostic(false, RunnerState.NOT_REQUIRED, "native-arm64", "", "native ABI");
        }
        if (context == null || context.getFilesDir() == null) {
            return new RunnerDiagnostic(true, RunnerState.ERROR, "qemu-aarch64", "", "null context or filesDir");
        }
        return checkRunnerForFilesDir(context.getFilesDir(), true);
    }

    public static RunnerDiagnostic checkRunnerForFilesDir(File filesDir, boolean compatRequired) {
        if (!compatRequired) {
            return new RunnerDiagnostic(false, RunnerState.NOT_REQUIRED, "native-arm64", "", "native ABI");
        }
        if (filesDir == null) {
            return new RunnerDiagnostic(true, RunnerState.ERROR, "qemu-aarch64", "", "null filesDir");
        }
        File runner = new File(filesDir, RUNNER_REL_PATH);
        if (!runner.isFile()) {
            return new RunnerDiagnostic(true, RunnerState.MISSING, "qemu-aarch64", "",
                    "missing " + RUNNER_REL_PATH);
        }
        if (!runner.canExecute()) {
            return new RunnerDiagnostic(true, RunnerState.NOT_EXECUTABLE, "qemu-aarch64", "",
                    "not executable: " + RUNNER_REL_PATH);
        }
        try {
            String actual = Sha256.of(runner);
            String prefix = actual != null && actual.length() >= 12 ? actual.substring(0, 12) : "";
            if (!EXPECTED_RUNNER_SHA256.equals(actual)) {
                return new RunnerDiagnostic(true, RunnerState.HASH_MISMATCH, "qemu-aarch64", prefix,
                        "runner sha256 mismatch");
            }
            return new RunnerDiagnostic(true, RunnerState.READY, "qemu-aarch64", prefix, "verified");
        } catch (Exception e) {
            return new RunnerDiagnostic(true, RunnerState.ERROR, "qemu-aarch64", "",
                    "cannot hash runner: " + e.getMessage());
        }
    }

    public static void prepend(Context context, List<String> command) {
        if (!required()) return;
        File runner = new File(context.getFilesDir(), RUNNER_REL_PATH);
        try {
            if (!runner.isFile() || !runner.canExecute()
                    || !EXPECTED_RUNNER_SHA256.equals(Sha256.of(runner))) {
                throw new IllegalStateException("MuMu requires the verified optional QEMU runner in files/compat/qemu-aarch64");
            }
        } catch (IllegalStateException ise) {
            throw ise;
        } catch (Exception e) {
            throw new IllegalStateException("Cannot verify emulator runner", e);
        }
        command.add(runner.getAbsolutePath());
        command.add("-cpu");
        command.add("max");
    }
}
