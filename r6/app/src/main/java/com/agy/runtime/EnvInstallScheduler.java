package com.agy.runtime;

import android.content.Context;
import android.util.Log;

import com.agy.install.EnvBundleManifest;
import com.agy.install.EnvInstaller;
import com.agy.install.EnvPaths;
import com.agy.install.SeedPackageInstaller;
import com.agy.util.Sha256;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Phase 2: extract the bionic toolchain and regenerate runtime/bin bridges on a
 * daemon thread, in parallel with core startup. Best-effort; a failed attempt
 * clears the guard so a later retry can run again.
 *
 * Uses a lightweight in-memory coordinator lock ({@code COORD_LOCK}) held only
 * across brief state transitions (never across I/O or waiting) to coordinate
 * installer quiescence before app cold restarts.
 */
public final class EnvInstallScheduler {

    private static final String TAG = "EnvInstallScheduler";
    private static final long MIN_HOLD_TTL_MS = 1000L;
    private static final long MAX_HOLD_TTL_MS = 60000L;
    private static final long DEFAULT_HOLD_TTL_MS = 30000L;

    private static final Object COORD_LOCK = new Object();
    private static int activeWorkers = 0;
    private static String activeOwner = "";
    private static String currentStage = "idle";
    private static String restartHoldOwner = "";
    private static long restartHoldExpiresAtMs = 0L;

    private EnvInstallScheduler() {
    }

    public static int currentPid() {
        return android.os.Process.myPid();
    }

    public static String computeBundleId(Context context) {
        if (context == null) {
            return "";
        }
        try (InputStream in = context.getAssets().open(EnvPaths.ASSET_MANIFEST)) {
            return Sha256.of(in);
        } catch (Throwable ignored) {
            return "";
        }
    }

    /**
     * Attempts to enter an installer/repair/tool-install work section.
     * Returns false immediately if no work is active and an unexpired restart hold is active.
     */
    public static boolean tryBeginWork(String owner, String stage) {
        long now = System.currentTimeMillis();
        synchronized (COORD_LOCK) {
            if (restartHoldExpiresAtMs > 0L && now >= restartHoldExpiresAtMs) {
                restartHoldOwner = "";
                restartHoldExpiresAtMs = 0L;
            }
            if (activeWorkers == 0 && restartHoldExpiresAtMs > now) {
                return false;
            }
            activeWorkers++;
            if (activeWorkers == 1) {
                activeOwner = owner != null ? owner : "";
                currentStage = stage != null ? stage : "working";
            }
            return true;
        }
    }

    public static void updateWorkStage(String stage) {
        synchronized (COORD_LOCK) {
            if (activeWorkers > 0 && stage != null) {
                currentStage = stage;
            }
        }
    }

    public static void endWork() {
        synchronized (COORD_LOCK) {
            if (activeWorkers > 0) {
                activeWorkers--;
            }
            if (activeWorkers == 0) {
                activeOwner = "";
                currentStage = "idle";
            }
        }
    }

    public static boolean isInstallerActive() {
        synchronized (COORD_LOCK) {
            return activeWorkers > 0;
        }
    }

    public static int getActiveWorkers() {
        synchronized (COORD_LOCK) {
            return activeWorkers;
        }
    }

    public static String getCurrentStage() {
        synchronized (COORD_LOCK) {
            return activeWorkers > 0 ? currentStage : "idle";
        }
    }

    public static String getActiveOwner() {
        synchronized (COORD_LOCK) {
            return activeWorkers > 0 ? activeOwner : "";
        }
    }

    public static boolean isRestartHoldActive() {
        long now = System.currentTimeMillis();
        synchronized (COORD_LOCK) {
            if (restartHoldExpiresAtMs > 0L && now >= restartHoldExpiresAtMs) {
                restartHoldOwner = "";
                restartHoldExpiresAtMs = 0L;
            }
            return restartHoldExpiresAtMs > now;
        }
    }

    public static JSONObject requestQuiescenceForRestart(String owner, long ttlMs) {
        String normalizedOwner = (owner == null || owner.trim().isEmpty()) ? "restart" : owner.trim();
        long clampedTtl = Math.max(MIN_HOLD_TTL_MS, Math.min(MAX_HOLD_TTL_MS, ttlMs));
        long now = System.currentTimeMillis();
        int workers;
        String ownerSnap;
        String stageSnap;
        boolean holdClaimed;
        String holdOwnerSnap;
        long holdExpiresSnap;
        synchronized (COORD_LOCK) {
            if (restartHoldExpiresAtMs > 0L && now >= restartHoldExpiresAtMs) {
                restartHoldOwner = "";
                restartHoldExpiresAtMs = 0L;
            }
            workers = activeWorkers;
            if (workers > 0) {
                ownerSnap = activeOwner;
                stageSnap = currentStage;
                holdClaimed = false;
                holdOwnerSnap = "";
                holdExpiresSnap = 0L;
            } else if (restartHoldExpiresAtMs > now
                    && !restartHoldOwner.isEmpty()
                    && !restartHoldOwner.equals(normalizedOwner)) {
                ownerSnap = "";
                stageSnap = "idle";
                holdClaimed = false;
                holdOwnerSnap = restartHoldOwner;
                holdExpiresSnap = restartHoldExpiresAtMs;
            } else {
                restartHoldOwner = normalizedOwner;
                restartHoldExpiresAtMs = now + clampedTtl;
                ownerSnap = "";
                stageSnap = "idle";
                holdClaimed = true;
                holdOwnerSnap = restartHoldOwner;
                holdExpiresSnap = restartHoldExpiresAtMs;
            }
        }
        JSONObject res = new JSONObject();
        try {
            boolean quiescent = workers == 0;
            res.put("ok", quiescent && holdClaimed);
            res.put("quiescent", quiescent);
            res.put("holdClaimed", holdClaimed);
            res.put("holdOwner", holdOwnerSnap);
            res.put("holdExpiresAtMs", holdExpiresSnap);
            res.put("activeWorkers", workers);
            res.put("activeOwner", ownerSnap);
            res.put("currentStage", stageSnap);
            res.put("pid", currentPid());
        } catch (Exception ignored) {
        }
        return res;
    }

    public static JSONObject releaseRestartHold(String owner) {
        String normalizedOwner = owner == null ? "" : owner.trim();
        long now = System.currentTimeMillis();
        boolean released = false;
        int workers;
        String ownerSnap;
        String stageSnap;
        String holdOwnerSnap;
        long holdExpiresSnap;
        synchronized (COORD_LOCK) {
            if (restartHoldExpiresAtMs > 0L && now >= restartHoldExpiresAtMs) {
                restartHoldOwner = "";
                restartHoldExpiresAtMs = 0L;
                released = true;
            } else if (restartHoldExpiresAtMs > 0L
                    && (normalizedOwner.isEmpty() || normalizedOwner.equals(restartHoldOwner))) {
                restartHoldOwner = "";
                restartHoldExpiresAtMs = 0L;
                released = true;
            }
            workers = activeWorkers;
            ownerSnap = workers > 0 ? activeOwner : "";
            stageSnap = workers > 0 ? currentStage : "idle";
            holdOwnerSnap = restartHoldOwner;
            holdExpiresSnap = restartHoldExpiresAtMs;
        }
        JSONObject res = new JSONObject();
        try {
            boolean holdStillActive = holdExpiresSnap > System.currentTimeMillis() && !holdOwnerSnap.isEmpty();
            res.put("ok", released || !holdStillActive);
            res.put("released", released);
            res.put("quiescent", workers == 0);
            res.put("holdClaimed", holdStillActive);
            res.put("holdOwner", holdOwnerSnap);
            res.put("holdExpiresAtMs", holdExpiresSnap);
            res.put("activeWorkers", workers);
            res.put("activeOwner", ownerSnap);
            res.put("currentStage", stageSnap);
            res.put("pid", currentPid());
        } catch (Exception ignored) {
        }
        return res;
    }

    public static String prepareRestartJson(String payloadJson) {
        String action = "acquire";
        String owner = "one-click";
        long ttlMs = DEFAULT_HOLD_TTL_MS;
        if (payloadJson != null && !payloadJson.trim().isEmpty()) {
            try {
                JSONObject payload = new JSONObject(payloadJson);
                action = payload.optString("action", "acquire");
                owner = payload.optString("owner", "one-click");
                ttlMs = payload.optLong("ttlMs", DEFAULT_HOLD_TTL_MS);
            } catch (Exception e) {
                JSONObject err = new JSONObject();
                try {
                    err.put("ok", false);
                    err.put("quiescent", !isInstallerActive());
                    err.put("holdClaimed", false);
                    err.put("error", "invalid payload: " + e.getMessage());
                } catch (Exception ignored) {
                }
                return err.toString();
            }
        }
        if ("release".equalsIgnoreCase(action)) {
            return releaseRestartHold(owner).toString();
        }
        return requestQuiescenceForRestart(owner, ttlMs).toString();
    }

    public static void schedule(final RuntimeManager rm, final AtomicBoolean started) {
        if (isRestartHoldActive()) {
            Log.i(TAG, "env install skipped: restartHold active");
            return;
        }
        if (!started.compareAndSet(false, true)) {
            Log.i(TAG, "env install already started; skipping duplicate");
            return;
        }
        Thread thread = new Thread(new Runnable() {
            @Override
            public void run() {
                if (!tryBeginWork("scheduler", "installing-bootstrap")) {
                    started.set(false);
                    Log.i(TAG, "env install aborted: blockedByRestartHold");
                    return;
                }
                try {
                    writeStatus(rm, "installing-bootstrap",
                            "正在安裝原生 " + EnvPaths.ARCHITECTURE + " 環境", null, true, "installing-bootstrap");
                    boolean fresh = EnvInstaller.install(rm.appContext());
                    EnvBundleManifest manifest = EnvBundleManifest.load(rm.appContext().getAssets());
                    updateWorkStage("installing-packages");
                    writeStatus(rm, "installing-packages",
                            "正在自動下載必要開發套件", manifest.seedPackages, true, "installing-packages");
                    boolean seeded = SeedPackageInstaller.installDefaults(
                            rm.appContext(), EnvInstaller.prefix(rm.appContext()), manifest.seedPackages);
                    // The core is glibc and must not inherit bionic's LD_* vars,
                    // so bridges set the bionic env for each child only. Seeded
                    // packages can add commands, so refresh the bridge inventory after them.
                    updateWorkStage("refreshing-bridges");
                    ShellBridgeInstaller.install(rm, fresh || seeded);
                    updateWorkStage("verifying-pkg");
                    runPkgSelfTestAndAutoRepair(rm);
                    List<String> pending = SeedPackageInstaller.pendingPackages(rm.appContext(), manifest.seedPackages);
                    writeStatus(rm, pending.isEmpty() ? "ready" : "pending-retry",
                            pending.isEmpty() ? "環境與必要套件已就緒" : "部分套件等待網路或下次重試；已完成項目保留",
                            pending, false, "idle");
                    if (!pending.isEmpty()) started.set(false);
                    Log.i(TAG, "env ready; bundle=" + manifest.bundleId
                            + " seeded=" + seeded + "; runtime/bin bridges refreshed");
                } catch (Throwable e) {
                    started.set(false);
                    writeStatus(rm, "failed", String.valueOf(e.getMessage()), null, false, "idle");
                    Log.e(TAG, "env install failed; core continues without bionic tools: "
                            + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()), e);
                } finally {
                    endWork();
                }
            }
        }, "EnvInstallThread");
        thread.setDaemon(true);
        thread.start();
    }

    public static JSONObject getStatus(Context context) {
        JSONObject obj;
        File file = new File(context.getFilesDir(), "env-install-status.json");
        try (FileInputStream input = new FileInputStream(file)) {
            obj = new JSONObject(com.agy.util.IoUtil.readAll(input, "UTF-8"));
        } catch (Exception ignored) {
            obj = new JSONObject();
        }
        int workers;
        String stage;
        synchronized (COORD_LOCK) {
            workers = activeWorkers;
            stage = workers > 0 ? currentStage : "idle";
        }
        try {
            obj.put("installerActive", workers > 0);
            obj.put("activeWorkers", workers);
            if (workers > 0 || !obj.has("currentStage")) {
                obj.put("currentStage", stage);
            }
        } catch (Exception ignored) {
        }
        return obj;
    }

    private static void writeStatus(RuntimeManager rm, String status, String message,
                                    List<String> pending, boolean active, String stage) {
        try {
            Context ctx = rm.appContext();
            JSONObject value = new JSONObject();
            value.put("status", status)
                    .put("message", message)
                    .put("architecture", EnvPaths.ARCHITECTURE)
                    .put("prefix", EnvInstaller.prefix(ctx).getAbsolutePath())
                    .put("bundleId", computeBundleId(ctx))
                    .put("pid", currentPid())
                    .put("installerActive", active)
                    .put("activeWorkers", active ? Math.max(1, getActiveWorkers()) : 0)
                    .put("currentStage", stage != null ? stage : (active ? getCurrentStage() : "idle"))
                    .put("updatedAt", System.currentTimeMillis());
            JSONArray names = new JSONArray();
            if (pending != null) for (String name : pending) names.put(name);
            value.put("pendingPackages", names);
            com.agy.util.AtomicFileWriter.writeText(
                    new File(ctx.getFilesDir(), "env-install-status.json"), value.toString());
        } catch (Exception e) {
            Log.w(TAG, "cannot persist install status: " + e.getMessage());
        }
    }

    private static void runPkgSelfTestAndAutoRepair(RuntimeManager rm) {
        com.agy.shell.EnvDiagnostics.PkgCheck check =
                com.agy.shell.EnvDiagnostics.runPkgSelftest(rm.appContext());
        if (check.ok) {
            Log.i(TAG, "pkg selftest passed");
            return;
        }
        Log.w(TAG, "pkg selftest failed (" + check.output + "); running repairEnvironment");
        String repairSummary = EnvInstaller.repairEnvironment(rm.appContext());
        com.agy.shell.EnvDiagnostics.PkgCheck recheck =
                com.agy.shell.EnvDiagnostics.runPkgSelftest(rm.appContext());
        if (!recheck.ok) throw new IllegalStateException("pkg selftest failed after repair: " + recheck.output);
        Log.i(TAG, "post-repair pkg selftest ok=" + recheck.ok + " repair=[" + repairSummary
                + "] out=" + recheck.output);
    }
}
