package com.agy.runtime;

import android.content.Context;
import android.util.Log;

import com.agy.core.CoreRuntimeState;
import com.agy.core.StartupStage;
import com.agy.install.EnvInstaller;
import com.agy.prompts.CoreOffsetProfile;
import com.agy.prompts.CoreProfileRegistry;
import com.agy.prompts.DerivedCoreManager;
import com.agy.util.AssetUnpacker;
import com.agy.util.FileModeUtil;

import java.io.File;
import java.io.IOException;
import java.util.Map;

/** Phase 1: extract + verify the core runtime and the web UI (fail-closed). */
public final class CoreInstaller {

    private static final String TAG = "CoreInstaller";
    private static final String CORE_REL = "bin/" + RuntimePaths.CORE_NAME;
    private static final String LOADER_REL = "bin/" + RuntimePaths.LOADER_NAME;
    private static final String LSE_COMPAT_REL = "lib/liblse_compat.so";

    private CoreInstaller() {
    }

    public static void installCore(RuntimeManager rm) {
        Context ctx = rm.appContext();
        CoreRuntimeState.setStage(StartupStage.ASSETS_VERIFYING);
        try {
            EmulatorRunnerInstaller.ensure(ctx.getFilesDir(), EmulatorCoreCompat.required());
        } catch (Exception failure) {
            CoreRuntimeState.markFailed("ERR_EMULATOR_RUNNER", failure.getMessage());
            throw new IllegalStateException("Cannot prepare verified emulator runner: " + failure.getMessage(), failure);
        }
        EmulatorCoreCompat.RunnerDiagnostic runnerDiag = EmulatorCoreCompat.checkRunner(ctx);
        CoreRuntimeState.startupDiagnostic.recordCompat(
                runnerDiag.compatMode,
                EmulatorCoreCompat.required() ? Boolean.valueOf(runnerDiag.isReadyOrNotRequired()) : null,
                EmulatorCoreCompat.webViewLayerType());
        CoreRuntimeState.startupDiagnostic.setCoreVersion(RuntimeManager.CORE_VERSION);

        File runtimeDir = rm.getRuntimeDir();
        String expectedHash = getAssetManifestHash(ctx);
        Map<String, String> manifestHashes = readManifestHashesQuietly(ctx);
        boolean upToDate = isRuntimeUpToDate(rm, expectedHash, manifestHashes);

        if (!upToDate) {
            Log.i(TAG, "extracting assets/runtime (first launch or runtime update)");
            try {
                wipe(rm, runtimeDir);
                AssetUnpacker.unpackTree(ctx.getAssets(), RuntimePaths.RUNTIME_ASSET, runtimeDir);
            } catch (IOException e) {
                CoreRuntimeState.markFailed("ERR_UNPACK_FAILED", e.getMessage());
                throw new IllegalStateException(
                        "cannot unpack assets/runtime into " + runtimeDir
                                + ": " + e.getMessage(), e);
            }
            FileModeUtil.recursiveSetReadableExecutable(rm.getBinDir());
            FileModeUtil.recursiveSetReadableExecutable(rm.getLibDir());
            File rishDex = new File(rm.getBinDir(), "rish_shizuku.dex");
            if (rishDex.isFile()) {
                rishDex.setReadable(true, false);
                rishDex.setWritable(false, false);
                rishDex.setExecutable(false, false);
                try {
                    android.system.Os.chmod(rishDex.getAbsolutePath(), 0400);
                } catch (Throwable ignored) {
                }
            }
            ManifestVerifier.VerificationResult manifestRes = ManifestVerifier.verifyRuntime(ctx, runtimeDir);
            if (!manifestRes.ok) {
                CoreRuntimeState.markFailed(manifestRes.errorCode, manifestRes.message);
                throw new IllegalStateException(
                        "runtime integrity check failed: " + manifestRes.message);
            }
            manifestHashes = readManifestHashesQuietly(ctx);
            writeMarker(rm.getRuntimeDir(), RuntimePaths.RUNTIME_MARKER, expectedHash);
        } else {
            Log.i(TAG, "runtime up to date (manifest + core hashes matched); skipping extract");
        }

        // Enforce known base core profile on every boot (both cold and warm).
        String expectedCoreSha = manifestHashes != null ? manifestHashes.get(CORE_REL) : null;
        CoreOffsetProfile profile = CoreProfileRegistry.lookup(expectedCoreSha);
        if (profile == null) {
            String msg = "unsupported base core profile: " + expectedCoreSha;
            CoreRuntimeState.markFailed(DerivedCoreManager.ERR_UNSUPPORTED_CORE_PROFILE, msg);
            throw new IllegalStateException(DerivedCoreManager.ERR_UNSUPPORTED_CORE_PROFILE + ": " + msg);
        }
        File baseCore = new File(rm.getBinDir(), RuntimePaths.CORE_NAME);
        if (baseCore.length() != profile.expectedBaseSize) {
            String msg = "base core size mismatch: expected=" + profile.expectedBaseSize
                    + " actual=" + baseCore.length();
            CoreRuntimeState.markFailed(ManifestVerifier.ERR_SIZE_MISMATCH, msg);
            throw new IllegalStateException(ManifestVerifier.ERR_SIZE_MISMATCH + ": " + msg);
        }
        CoreRuntimeState.startupDiagnostic.setBaseCoreSha256(profile.baseCoreSha256);
        CoreRuntimeState.startupDiagnostic.setPatchProfile(profile.id);
        if (!isWebExtracted(rm)) {
            try {
                AssetUnpacker.unpackTree(ctx.getAssets(), RuntimePaths.WEB_ASSET, rm.getWebDir());
                writeMarker(rm.getWebDir(), RuntimePaths.WEB_MARKER);
            } catch (IOException e) {
                throw new IllegalStateException(
                        "cannot unpack assets/web into " + rm.getWebDir()
                                + ": " + e.getMessage(), e);
            }
        }
        // Exec bits are set once at extraction (and on every generated bridge), so
        // no recursive chmod is needed on a warm launch.
        rm.writeNetworkConfig();
        rm.startNetworkMonitor();
        OnboardingSeeder.seed(ctx, rm.getAppDataDir(), rm.getProjectsDir());
        // Always ensure fallback shells and open-url shims are installed
        // in runtime/bin immediately regardless of whether the bionic prefix is extracted.
        ShellBridgeInstaller.installFallbackBridges(rm.getBinDir(), ctx);
        ShellBridgeInstaller.installOpenUrlShims(rm.getBinDir(), ctx);
        // If the env prefix survived a previous launch, its bridges are cheap to
        // (re)write now. A fresh env install rewrites them when it finishes.
        if (EnvInstaller.isInstalled(ctx)) {
            ShellBridgeInstaller.install(rm);
        }
    }

    private static Map<String, String> readManifestHashesQuietly(Context ctx) {
        try {
            return ManifestVerifier.readManifestHashes(ctx);
        } catch (Exception e) {
            Log.w(TAG, "cannot read manifest hashes: " + e.getMessage());
            return null;
        }
    }

    private static boolean isRuntimeUpToDate(
            RuntimeManager rm, String expectedHash, Map<String, String> manifestHashes) {
        if (expectedHash == null || expectedHash.isEmpty() || manifestHashes == null) {
            return false;
        }
        File marker = new File(rm.getRuntimeDir(), RuntimePaths.RUNTIME_MARKER);
        File core = new File(rm.getBinDir(), RuntimePaths.CORE_NAME);
        File loader = new File(rm.getBinDir(), RuntimePaths.LOADER_NAME);
        File lseCompat = new File(rm.getLibDir(), "liblse_compat.so");
        if (!marker.isFile() || !core.isFile() || !loader.isFile() || !lseCompat.isFile()) {
            return false;
        }
        try (java.io.FileInputStream fis = new java.io.FileInputStream(marker)) {
            String actual = com.agy.util.IoUtil.readAll(fis, "UTF-8").trim();
            if (!expectedHash.equals(actual)) {
                return false;
            }
        } catch (Exception e) {
            return false;
        }
        return verifyWarmCriticalFiles(rm.getRuntimeDir(), manifestHashes);
    }

    /**
     * Pure-Java warm-boot verification of critical extracted files and base core profile.
     * Fails closed (returns false -> forces re-extraction) on any size/SHA/profile mismatch.
     */
    public static boolean verifyWarmCriticalFiles(File runtimeDir, Map<String, String> manifestHashes) {
        if (runtimeDir == null || manifestHashes == null) {
            return false;
        }
        String coreSha = manifestHashes.get(CORE_REL);
        CoreOffsetProfile profile = CoreProfileRegistry.lookup(coreSha);
        if (profile == null) {
            Log.w(TAG, "warm check failed: unknown core profile sha=" + coreSha);
            return false;
        }
        File core = new File(runtimeDir, CORE_REL);
        ManifestVerifier.VerificationResult coreRes =
                ManifestVerifier.verifyBaseCore(core, coreSha, profile.expectedBaseSize);
        if (!coreRes.ok) {
            Log.w(TAG, "warm check failed for core: " + coreRes.message);
            return false;
        }
        String loaderSha = manifestHashes.get(LOADER_REL);
        ManifestVerifier.VerificationResult loaderRes =
                ManifestVerifier.verifyBaseCore(new File(runtimeDir, LOADER_REL), loaderSha, -1L);
        if (!loaderRes.ok) {
            Log.w(TAG, "warm check failed for loader: " + loaderRes.message);
            return false;
        }
        String compatSha = manifestHashes.get(LSE_COMPAT_REL);
        ManifestVerifier.VerificationResult compatRes =
                ManifestVerifier.verifyBaseCore(new File(runtimeDir, LSE_COMPAT_REL), compatSha, -1L);
        if (!compatRes.ok) {
            Log.w(TAG, "warm check failed for liblse_compat.so: " + compatRes.message);
            return false;
        }
        return true;
    }

    private static String getAssetManifestHash(Context ctx) {
        try (java.io.InputStream in = ctx.getAssets().open(RuntimePaths.MANIFEST_ASSET)) {
            return com.agy.util.Sha256.of(in);
        } catch (Exception e) {
            Log.w(TAG, "cannot hash asset manifest: " + e.getMessage());
            return "";
        }
    }

    private static boolean isWebExtracted(RuntimeManager rm) {
        File marker = new File(rm.getWebDir(), RuntimePaths.WEB_MARKER);
        if (!marker.isFile() || !new File(rm.getWebDir(), "main.js").isFile()) {
            return false;
        }
        try {
            long lastUpdate = rm.appContext().getPackageManager()
                    .getPackageInfo(rm.appContext().getPackageName(), 0).lastUpdateTime;
            if (marker.lastModified() < lastUpdate) {
                Log.i(TAG, "APK updated; refreshing assets/web");
                return false;
            }
        } catch (Exception ignored) {
        }
        return true;
    }

    private static void writeMarker(File dir, String name) {
        writeMarker(dir, name, "1");
    }

    private static void writeMarker(File dir, String name, String content) {
        try {
            com.agy.util.AtomicFileWriter.writeText(new File(dir, name), content + "\n");
        } catch (Exception e) {
            Log.w(TAG, "cannot write marker " + name + ": " + e.getMessage());
        }
    }

    private static void wipe(RuntimeManager rm, File dir) throws IOException {
        assertSafeToWipe(rm, dir);
        if (!dir.exists()) {
            return;
        }
        File[] children = dir.listFiles();
        if (children != null) {
            for (File child : children) {
                wipe(rm, child);
            }
        }
        if (!dir.delete()) {
            throw new IOException("cannot delete " + dir);
        }
    }

    /**
     * Hard safety net: only regenerable state may be wiped. Refuses the app
     * files dir itself, {@code $HOME/.gemini} user data, {@code files/compat/},
     * {@code files/prompt-core/}, any ancestor of them, and anything outside {@code getFilesDir()}.
     */
    private static void assertSafeToWipe(RuntimeManager rm, File dir) throws IOException {
        if (!isSafeToWipe(rm.appContext().getFilesDir(), dir)) {
            throw new IOException("refusing to wipe protected or external path: " + dir);
        }
    }

    public static boolean isSafeToWipe(File filesDir, File dir) throws IOException {
        if (filesDir == null || dir == null) {
            return false;
        }
        String filesPath = filesDir.getCanonicalPath();
        String target = dir.getCanonicalPath();
        if (!target.startsWith(filesPath + File.separator)) {
            return false;
        }
        String[] protectedDirs = {
                RuntimePaths.GEMINI_DIR,
                "compat",
                "prompt-core"
        };
        for (String rel : protectedDirs) {
            String protectedPath = new File(filesDir, rel).getCanonicalPath();
            if (target.equals(protectedPath)
                    || target.startsWith(protectedPath + File.separator)
                    || protectedPath.startsWith(target + File.separator)) {
                return false;
            }
        }
        return true;
    }
}
