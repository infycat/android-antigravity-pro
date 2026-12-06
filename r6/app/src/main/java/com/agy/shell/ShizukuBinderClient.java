package com.agy.shell;

import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Binder;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Parcel;
import android.os.ParcelFileDescriptor;
import android.os.RemoteException;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import moe.shizuku.api.BinderContainer;

/**
 * Pure-Android AIDL/Binder client for Shizuku (v11-v13+), avoiding external SDK JARs
 * and MIUI broadcast restrictions on background `rish` invocations.
 */
public final class ShizukuBinderClient {

    private static final String TAG = "ShizukuBinderClient";

    private static final String SERVICE_DESCRIPTOR = "moe.shizuku.server.IShizukuService";
    private static final String APP_DESCRIPTOR = "moe.shizuku.server.IShizukuApplication";
    private static final String PROC_DESCRIPTOR = "moe.shizuku.server.IRemoteProcess";

    private static final String MANAGER_PROVIDER_URI = "content://moe.shizuku.privileged.api.shizuku";
    private static final String EXTRA_BINDER = "moe.shizuku.privileged.api.intent.extra.BINDER";
    private static final int SERVER_VERSION = 13;

    // IShizukuService transaction codes (FIRST_CALL_TRANSACTION + id from IShizukuService.aidl)
    private static final int TX_GET_VERSION = 3;
    private static final int TX_GET_UID = 4;
    private static final int TX_NEW_PROCESS = 8;
    private static final int TX_REQUEST_PERMISSION = 15;
    private static final int TX_CHECK_SELF_PERMISSION = 16;
    private static final int TX_ATTACH_APPLICATION_V11 = 14;
    private static final int TX_ATTACH_APPLICATION_V13 = 18;

    // IShizukuApplication transaction codes
    private static final int TX_APP_BIND_APPLICATION = 2;
    private static final int TX_APP_DISPATCH_PERMISSION_RESULT = 3;

    // IRemoteProcess transaction codes
    private static final int TX_PROC_GET_OUTPUT_STREAM = 1; // remote stdin
    private static final int TX_PROC_GET_INPUT_STREAM = 2;  // remote stdout
    private static final int TX_PROC_GET_ERROR_STREAM = 3;  // remote stderr
    private static final int TX_PROC_WAIT_FOR = 4;
    private static final int TX_PROC_EXIT_VALUE = 5;
    private static final int TX_PROC_DESTROY = 6;
    private static final int TX_PROC_WAIT_FOR_TIMEOUT = 8;

    private static final Object LOCK = new Object();
    private static IBinder cachedBinder;
    private static boolean attached;
    private static volatile int serverUid = -1;
    private static volatile int serverVersion = -1;
    private static volatile boolean permissionGranted;
    private static volatile CountDownLatch bindLatch;
    private static volatile PermissionResultCallback permissionCallback;

    public interface PermissionResultCallback {
        void onPermissionResult(int requestCode, boolean granted);
    }

    public static final class Status {
        public final boolean alive;
        public final int uid;
        public final int version;
        public final boolean permissionGranted;
        public final String detail;

        Status(boolean alive, int uid, int version, boolean permissionGranted, String detail) {
            this.alive = alive;
            this.uid = uid;
            this.version = version;
            this.permissionGranted = permissionGranted;
            this.detail = detail;
        }
    }

    private ShizukuBinderClient() {
    }

    public static void setPermissionResultCallback(PermissionResultCallback cb) {
        permissionCallback = cb;
    }

    private static final IBinder.DeathRecipient DEATH_RECIPIENT = new IBinder.DeathRecipient() {
        @Override
        public void binderDied() {
            resetState();
        }
    };

    private static void resetState() {
        synchronized (LOCK) {
            if (cachedBinder != null) {
                try {
                    cachedBinder.unlinkToDeath(DEATH_RECIPIENT, 0);
                } catch (Throwable ignored) {
                }
            }
            cachedBinder = null;
            attached = false;
            serverUid = -1;
            serverVersion = -1;
            permissionGranted = false;
            bindLatch = null;
        }
    }

    private static final Binder SHIZUKU_APP_STUB = new Binder() {
        @Override
        protected boolean onTransact(int code, Parcel data, Parcel reply, int flags) throws RemoteException {
            if (code == INTERFACE_TRANSACTION) {
                if (reply != null) {
                    reply.writeString(APP_DESCRIPTOR);
                }
                return true;
            }
            if (code == TX_APP_BIND_APPLICATION) {
                data.enforceInterface(APP_DESCRIPTOR);
                Bundle b = data.readInt() != 0 ? Bundle.CREATOR.createFromParcel(data) : null;
                if (b != null) {
                    serverUid = b.getInt("shizuku:attach-reply-uid", -1);
                    serverVersion = b.getInt("shizuku:attach-reply-version", -1);
                    permissionGranted = b.getBoolean("shizuku:attach-reply-permission-granted", false);
                }
                CountDownLatch latch = bindLatch;
                if (latch != null) {
                    latch.countDown();
                }
                return true;
            }
            if (code == TX_APP_DISPATCH_PERMISSION_RESULT) {
                data.enforceInterface(APP_DESCRIPTOR);
                int reqCode = data.readInt();
                Bundle b = data.readInt() != 0 ? Bundle.CREATOR.createFromParcel(data) : null;
                boolean granted = b != null && b.getBoolean("shizuku:request-permission-reply-allowed", false);
                permissionGranted = granted;
                PermissionResultCallback cb = permissionCallback;
                if (cb != null) {
                    try {
                        cb.onPermissionResult(reqCode, granted);
                    } catch (Throwable ignored) {
                    }
                }
                return true;
            }
            return super.onTransact(code, data, reply, flags);
        }
    };

    public static void onBinderReceived(IBinder newBinder, String packageName) {
        if (newBinder == null) {
            resetState();
            return;
        }
        synchronized (LOCK) {
            if (cachedBinder == newBinder && newBinder.pingBinder()) {
                return;
            }
            resetState();
            try {
                newBinder.linkToDeath(DEATH_RECIPIENT, 0);
            } catch (Throwable ignored) {
            }
            cachedBinder = newBinder;
        }
        try {
            attachIfNeeded(newBinder, packageName);
        } catch (Throwable t) {
            Log.w(TAG, "attach onBinderReceived failed: " + t.getMessage());
        }
    }

    public static IBinder getCurrentBinder() {
        synchronized (LOCK) {
            if (cachedBinder != null && cachedBinder.pingBinder()) {
                return cachedBinder;
            }
            return null;
        }
    }

    public static IBinder ensureBinder(Context context) {
        if (context == null) {
            return null;
        }
        Context appCtx = context.getApplicationContext();
        String pkg = appCtx.getPackageName();

        IBinder binder = getCurrentBinder();
        if (binder == null) {
            binder = fetchBinderFromManagerProvider(appCtx);
            if (binder != null) {
                onBinderReceived(binder, pkg);
            }
        }
        if (binder == null || !binder.pingBinder()) {
            return null;
        }
        attachIfNeeded(binder, pkg);
        return binder;
    }

    private static IBinder fetchBinderFromManagerProvider(Context ctx) {
        try {
            Bundle reply = ctx.getContentResolver().call(
                    Uri.parse(MANAGER_PROVIDER_URI),
                    "getBinder",
                    null,
                    new Bundle());
            if (reply == null) {
                return null;
            }
            reply.setClassLoader(BinderContainer.class.getClassLoader());
            BinderContainer container = reply.getParcelable(EXTRA_BINDER);
            if (container != null && container.binder != null && container.binder.pingBinder()) {
                return container.binder;
            }
        } catch (Throwable t) {
            Log.d(TAG, "getBinder from ShizukuManagerProvider failed: " + t.getMessage());
        }
        return null;
    }

    private static void attachIfNeeded(IBinder binder, String packageName) {
        if (binder == null || !binder.pingBinder()) {
            return;
        }
        CountDownLatch latch;
        synchronized (LOCK) {
            if (attached) {
                return;
            }
            attached = true;
            latch = new CountDownLatch(1);
            bindLatch = latch;
        }
        boolean ok = transactAttachV13(binder, packageName);
        if (!ok) {
            transactAttachV11(binder, packageName);
        }
        try {
            latch.await(700, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        if (serverVersion < 0) {
            try {
                serverVersion = queryInt(binder, TX_GET_VERSION);
            } catch (Throwable ignored) {
            }
        }
        if (serverUid < 0) {
            try {
                serverUid = queryInt(binder, TX_GET_UID);
            } catch (Throwable ignored) {
            }
        }
        try {
            permissionGranted = queryCheckSelfPermission(binder);
        } catch (Throwable ignored) {
        }
    }

    private static boolean transactAttachV13(IBinder binder, String packageName) {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            Bundle args = new Bundle();
            args.putInt("shizuku:attach-api-version", SERVER_VERSION);
            args.putString("shizuku:attach-package-name", packageName);
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            data.writeStrongBinder(SHIZUKU_APP_STUB);
            data.writeInt(1);
            args.writeToParcel(data, 0);
            binder.transact(TX_ATTACH_APPLICATION_V13, data, reply, 0);
            reply.readException();
            return true;
        } catch (Throwable t) {
            Log.d(TAG, "attachApplicationV13 failed: " + t.getMessage());
            return false;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static boolean transactAttachV11(IBinder binder, String packageName) {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            data.writeStrongBinder(SHIZUKU_APP_STUB);
            data.writeString(packageName);
            binder.transact(TX_ATTACH_APPLICATION_V11, data, reply, 0);
            reply.readException();
            return true;
        } catch (Throwable t) {
            Log.d(TAG, "attachApplicationV11 failed: " + t.getMessage());
            return false;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static int queryInt(IBinder binder, int txCode) throws RemoteException {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            binder.transact(txCode, data, reply, 0);
            reply.readException();
            return reply.readInt();
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static boolean queryCheckSelfPermission(IBinder binder) throws RemoteException {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            binder.transact(TX_CHECK_SELF_PERMISSION, data, reply, 0);
            reply.readException();
            return reply.readInt() != 0;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    public static Status probe(Context context) {
        IBinder binder = ensureBinder(context);
        if (binder == null || !binder.pingBinder()) {
            return new Status(false, -1, -1, false, "Shizuku 服務未運行或無法取得 Binder");
        }
        int ver = serverVersion;
        int uid = serverUid;
        boolean granted = permissionGranted;
        try {
            if (ver < 0) {
                ver = queryInt(binder, TX_GET_VERSION);
                serverVersion = ver;
            }
            if (uid < 0) {
                uid = queryInt(binder, TX_GET_UID);
                serverUid = uid;
            }
            granted = queryCheckSelfPermission(binder);
            permissionGranted = granted;
        } catch (Throwable t) {
            Log.w(TAG, "probe query failed: " + t.getMessage());
        }
        String detail = "uid=" + uid + (ver >= 0 ? " (Shizuku API v" + ver + ")" : "");
        return new Status(true, uid, ver, granted, detail);
    }

    public static boolean requestPermission(Context context, int requestCode) {
        IBinder binder = ensureBinder(context);
        if (binder == null || !binder.pingBinder()) {
            return false;
        }
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            data.writeInt(requestCode);
            binder.transact(TX_REQUEST_PERMISSION, data, reply, 0);
            reply.readException();
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "requestPermission failed: " + t.getMessage());
            return false;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    public static String exec(Context context, String cmd, int timeoutSeconds) {
        if (cmd == null || cmd.trim().isEmpty()) {
            return "error: empty command";
        }
        IBinder binder = ensureBinder(context);
        if (binder == null || !binder.pingBinder()) {
            return null;
        }
        try {
            if (!queryCheckSelfPermission(binder)) {
                permissionGranted = false;
                return "error: permission denied by Shizuku";
            }
            permissionGranted = true;
        } catch (Throwable ignored) {
        }

        IBinder procBinder = newRemoteProcess(binder, new String[]{"/system/bin/sh", "-c", cmd});
        if (procBinder == null) {
            return null;
        }

        ParcelFileDescriptor stdinPfd = null;
        ParcelFileDescriptor stdoutPfd = null;
        ParcelFileDescriptor stderrPfd = null;
        try {
            stdinPfd = getProcPfd(procBinder, TX_PROC_GET_OUTPUT_STREAM);
            if (stdinPfd != null) {
                try {
                    stdinPfd.close();
                } catch (IOException ignored) {
                }
            }
            stdoutPfd = getProcPfd(procBinder, TX_PROC_GET_INPUT_STREAM);
            stderrPfd = getProcPfd(procBinder, TX_PROC_GET_ERROR_STREAM);

            final ByteArrayOutputStream stdoutBuf = new ByteArrayOutputStream();
            final ByteArrayOutputStream stderrBuf = new ByteArrayOutputStream();
            Thread tOut = startDrainThread(stdoutPfd, stdoutBuf, "ShizukuOut");
            Thread tErr = startDrainThread(stderrPfd, stderrBuf, "ShizukuErr");

            boolean finished = waitForProcess(procBinder, timeoutSeconds);
            if (!finished) {
                destroyRemoteProcess(procBinder);
            }
            if (tOut != null) {
                tOut.join(800);
            }
            if (tErr != null) {
                tErr.join(800);
            }

            String outStr = stdoutBuf.toString("UTF-8");
            String errStr = stderrBuf.toString("UTF-8");
            String combined = (outStr + (errStr.isEmpty() ? "" : (outStr.isEmpty() ? "" : "\n") + errStr)).trim();
            if (!finished) {
                return combined.isEmpty() ? ("error: rish timed out after " + timeoutSeconds + "s") : combined;
            }
            int code = getExitValue(procBinder);
            if (code != 0 && combined.isEmpty()) {
                return "error: shizuku command exited " + code;
            }
            return combined;
        } catch (Throwable t) {
            return "error: " + t.getMessage();
        } finally {
            closeQuietly(stdoutPfd);
            closeQuietly(stderrPfd);
        }
    }

    private static IBinder newRemoteProcess(IBinder binder, String[] cmd) {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            data.writeStringArray(cmd);
            data.writeStringArray(null);
            data.writeString(null);
            binder.transact(TX_NEW_PROCESS, data, reply, 0);
            reply.readException();
            return reply.readStrongBinder();
        } catch (SecurityException se) {
            permissionGranted = false;
            Log.w(TAG, "newProcess SecurityException: " + se.getMessage());
            return null;
        } catch (Throwable t) {
            Log.w(TAG, "newProcess failed: " + t.getMessage());
            return null;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static ParcelFileDescriptor getProcPfd(IBinder proc, int tx) {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(PROC_DESCRIPTOR);
            proc.transact(tx, data, reply, 0);
            reply.readException();
            if (reply.readInt() != 0) {
                return ParcelFileDescriptor.CREATOR.createFromParcel(reply);
            }
            return null;
        } catch (Throwable ignored) {
            return null;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static boolean waitForProcess(IBinder proc, int timeoutSec) {
        if (timeoutSec > 0) {
            Parcel data = Parcel.obtain();
            Parcel reply = Parcel.obtain();
            try {
                data.writeInterfaceToken(PROC_DESCRIPTOR);
                data.writeLong((long) timeoutSec);
                data.writeString("SECONDS");
                proc.transact(TX_PROC_WAIT_FOR_TIMEOUT, data, reply, 0);
                reply.readException();
                return reply.readInt() != 0;
            } catch (Throwable ignored) {
            } finally {
                reply.recycle();
                data.recycle();
            }
        }
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(PROC_DESCRIPTOR);
            proc.transact(TX_PROC_WAIT_FOR, data, reply, 0);
            reply.readException();
            return true;
        } catch (Throwable ignored) {
            return false;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static int getExitValue(IBinder proc) {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(PROC_DESCRIPTOR);
            proc.transact(TX_PROC_EXIT_VALUE, data, reply, 0);
            reply.readException();
            return reply.readInt();
        } catch (Throwable ignored) {
            return -1;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static void destroyRemoteProcess(IBinder proc) {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(PROC_DESCRIPTOR);
            proc.transact(TX_PROC_DESTROY, data, reply, 0);
            reply.readException();
        } catch (Throwable ignored) {
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static Thread startDrainThread(final ParcelFileDescriptor pfd, final ByteArrayOutputStream out, String name) {
        if (pfd == null) {
            return null;
        }
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                byte[] buf = new byte[4096];
                try (InputStream is = new ParcelFileDescriptor.AutoCloseInputStream(pfd)) {
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        out.write(buf, 0, n);
                    }
                } catch (IOException ignored) {
                }
            }
        }, name);
        t.start();
        return t;
    }

    private static void closeQuietly(ParcelFileDescriptor pfd) {
        if (pfd != null) {
            try {
                pfd.close();
            } catch (IOException ignored) {
            }
        }
    }
}
