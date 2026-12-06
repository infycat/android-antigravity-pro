package com.agy.core;

import android.content.Context;
import android.os.PowerManager;
import android.util.Log;

import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/**
 * Ref-counted, task-scoped partial wake lock manager.
 * Keeps {@link #acquire(Context)} and {@link #release()} compatible for existing callers
 * while supporting bounded startup leases and per-task leases.
 */
public final class WakeLockHolder {

    private static final String TAG = "WakeLockHolder";
    public static final long DEFAULT_STARTUP_TIMEOUT_MS = 120_000L;
    public static final long DEFAULT_TASK_TIMEOUT_MS = 600_000L;

    public interface Backend {
        void acquire(long timeoutMs);
        void release();
        boolean isHeld();
    }

    private static final class AndroidBackend implements Backend {
        private final PowerManager.WakeLock wakeLock;

        AndroidBackend(PowerManager.WakeLock wakeLock) {
            this.wakeLock = wakeLock;
        }

        @Override
        public void acquire(long timeoutMs) {
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(timeoutMs);
            }
        }

        @Override
        public void release() {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        }

        @Override
        public boolean isHeld() {
            return wakeLock != null && wakeLock.isHeld();
        }
    }

    public static final class LeaseRegistry {
        private Backend backend;
        private boolean startupHeld = false;
        private long startupExpiresAtMs = 0L;
        private final Map<String, Long> activeTasks = new HashMap<>();

        public LeaseRegistry() {
        }

        public LeaseRegistry(Backend backend) {
            this.backend = backend;
        }

        public synchronized void setBackend(Backend backend) {
            this.backend = backend;
        }

        public synchronized void acquireStartup(Context context, long timeoutMs) {
            ensureBackend(context);
            long bounded = timeoutMs > 0 ? timeoutMs : DEFAULT_STARTUP_TIMEOUT_MS;
            startupHeld = true;
            startupExpiresAtMs = System.currentTimeMillis() + bounded;
            syncBackend(bounded);
        }

        public synchronized void releaseStartup() {
            startupHeld = false;
            startupExpiresAtMs = 0L;
            pruneExpiredTasks();
            syncBackend(0L);
        }

        public synchronized void acquireTask(Context context, String taskId, long timeoutMs) {
            if (taskId == null || taskId.isEmpty()) {
                return;
            }
            ensureBackend(context);
            long bounded = timeoutMs > 0 ? timeoutMs : DEFAULT_TASK_TIMEOUT_MS;
            activeTasks.put(taskId, Long.valueOf(System.currentTimeMillis() + bounded));
            syncBackend(bounded);
        }

        public synchronized void releaseTask(String taskId) {
            if (taskId != null) {
                activeTasks.remove(taskId);
            }
            pruneExpiredTasks();
            syncBackend(0L);
        }

        public synchronized int activeTaskCount() {
            pruneExpiredTasks();
            return activeTasks.size();
        }

        public synchronized boolean isStartupHeld() {
            if (startupHeld && System.currentTimeMillis() >= startupExpiresAtMs) {
                startupHeld = false;
                startupExpiresAtMs = 0L;
            }
            return startupHeld;
        }

        public synchronized boolean isHeld() {
            pruneExpiredTasks();
            boolean shouldHold = isStartupHeld() || !activeTasks.isEmpty();
            if (!shouldHold && backend != null && backend.isHeld()) {
                backend.release();
            }
            return backend != null ? backend.isHeld() : shouldHold;
        }

        public synchronized void releaseAll() {
            startupHeld = false;
            startupExpiresAtMs = 0L;
            activeTasks.clear();
            if (backend != null && backend.isHeld()) {
                try {
                    backend.release();
                } catch (Exception e) {
                    Log.w(TAG, "wakelock release failed", e);
                }
            }
        }

        private void pruneExpiredTasks() {
            long now = System.currentTimeMillis();
            if (startupHeld && now >= startupExpiresAtMs) {
                startupHeld = false;
                startupExpiresAtMs = 0L;
            }
            Iterator<Map.Entry<String, Long>> it = activeTasks.entrySet().iterator();
            while (it.hasNext()) {
                if (now >= it.next().getValue().longValue()) {
                    it.remove();
                }
            }
        }

        private void syncBackend(long requestedMs) {
            if (backend == null) {
                return;
            }
            boolean shouldHold = startupHeld || !activeTasks.isEmpty();
            if (shouldHold) {
                long maxRemaining = requestedMs;
                long now = System.currentTimeMillis();
                if (startupHeld) {
                    maxRemaining = Math.max(maxRemaining, Math.max(1000L, startupExpiresAtMs - now));
                }
                for (Long exp : activeTasks.values()) {
                    maxRemaining = Math.max(maxRemaining, Math.max(1000L, exp.longValue() - now));
                }
                try {
                    if (!backend.isHeld()) {
                        backend.acquire(maxRemaining);
                    }
                } catch (Exception e) {
                    Log.w(TAG, "wakelock acquire failed", e);
                }
            } else if (backend.isHeld()) {
                try {
                    backend.release();
                } catch (Exception e) {
                    Log.w(TAG, "wakelock release failed", e);
                }
            }
        }

        private void ensureBackend(Context context) {
            if (backend != null || context == null) {
                return;
            }
            try {
                PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    PowerManager.WakeLock wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "agy::core");
                    wl.setReferenceCounted(false);
                    backend = new AndroidBackend(wl);
                }
            } catch (Exception e) {
                Log.w(TAG, "wakelock failed", e);
            }
        }
    }

    private static final LeaseRegistry GLOBAL = new LeaseRegistry();

    public void acquire(Context context) {
        acquireStartup(context, DEFAULT_STARTUP_TIMEOUT_MS);
    }

    public void release() {
        GLOBAL.releaseAll();
    }

    public static void acquireStartup(Context context, long timeoutMs) {
        GLOBAL.acquireStartup(context, timeoutMs);
    }

    public static void releaseStartup() {
        GLOBAL.releaseStartup();
    }

    public static void releaseStartupGlobal() {
        GLOBAL.releaseStartup();
    }

    public static void acquireTask(Context context, String taskId, long timeoutMs) {
        GLOBAL.acquireTask(context, taskId, timeoutMs);
    }

    public static void releaseTask(String taskId) {
        GLOBAL.releaseTask(taskId);
    }

    public static int activeTaskCount() {
        return GLOBAL.activeTaskCount();
    }
}
