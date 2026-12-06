import android.content.Context;
import android.content.res.Resources;
import android.os.Build;

import com.agy.core.CoreLogWriter;
import com.agy.core.CoreProcessSupervisor;
import com.agy.core.CoreReadyProbe;
import com.agy.core.CoreRestartPolicy;
import com.agy.core.CoreRuntimeState;
import com.agy.core.StartupDiagnostic;
import com.agy.core.StartupStage;
import com.agy.core.WakeLockHolder;
import com.agy.install.EnvInstaller;
import com.agy.install.EnvPaths;
import com.agy.install.NativeEnvPlatform;
import com.agy.install.PrefixSandboxEnv;
import com.agy.install.TermuxShebangRewriter;
import com.agy.log.CrashRecorder;
import com.agy.log.LogRingBuffer;
import com.agy.prompts.CoreOffsetProfile;
import com.agy.prompts.CoreProfileRegistry;
import com.agy.prompts.DerivedCoreManager;
import com.agy.prompts.DerivedCoreValidator;
import com.agy.prompts.PromptManager;
import com.agy.runtime.CoreInstaller;
import com.agy.runtime.EmulatorCoreCompat;
import com.agy.runtime.EnvInstallScheduler;
import com.agy.runtime.ManifestVerifier;
import com.agy.runtime.RuntimeManager;
import com.agy.shell.RootStatusPolicy;
import com.agy.shell.ToolProbePolicy;
import com.agy.ui.splash.LogExporter;
import com.agy.util.SensitiveDataRedactor;
import com.agy.util.Sha256;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpsConfigurator;
import com.sun.net.httpserver.HttpsServer;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.io.Writer;
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;

public final class M1RuntimeTestSuite {

    private static int passed = 0;
    private static int failed = 0;
    private static File workRoot;

    public static void main(String[] args) throws Exception {
        String scratchArg = args.length > 0 ? args[0] : System.getProperty("java.io.tmpdir");
        workRoot = new File(scratchArg, "m1_suite_" + System.currentTimeMillis());
        if (!workRoot.mkdirs() && !workRoot.isDirectory()) {
            throw new IOException("Cannot create test workRoot: " + workRoot);
        }
        System.out.println("=== M1 Pure-JVM Test Suite ===");
        System.out.println("WorkRoot: " + workRoot.getAbsolutePath());

        try {
            runTest("S01a_SyntheticElfColdAndWarmReuse", M1RuntimeTestSuite::testSyntheticColdAndWarm);
            runTest("S01b_Real216MBBypassCoreColdAndWarm", M1RuntimeTestSuite::testReal216MbBypassCore);
            runTest("S02_PromptRulesEditSkipsRebuild", M1RuntimeTestSuite::testPromptEditSkipsRebuild);
            runTest("S03_TamperedBaseFailsClosed", M1RuntimeTestSuite::testTamperedBaseFailsClosed);
            runTest("S04_CorruptDerivedOutputRebuilds", M1RuntimeTestSuite::testCorruptDerivedOutputRebuilds);
            runTest("S05_UnknownAndStandardCoreRejected", M1RuntimeTestSuite::testUnknownAndStandardCoreRejected);
            runTest("S06_IncompleteCacheRebuilds", M1RuntimeTestSuite::testIncompleteCacheRebuilds);
            runTest("S07_LowDiskSpacePreservesValidDest", M1RuntimeTestSuite::testLowDiskSpacePreservesDest);
            runTest("S08_Concurrent8ThreadLaunch", M1RuntimeTestSuite::testConcurrentLaunch);
            runTest("S09_StaleTmpCleanupAndCompatProtection", M1RuntimeTestSuite::testStaleTmpAndCompatProtection);
            runTest("S10_ManifestVerifierAndCoreInstallerWarmCheck", M1RuntimeTestSuite::testManifestAndWarmInstaller);
            runTest("S11a_CoreReadyProbeTlsAndRpc", M1RuntimeTestSuite::testCoreReadyProbeTlsAndRpc);
            runTest("S11b_CoreLogWriterRotationFlushRedaction", M1RuntimeTestSuite::testCoreLogWriter);
            runTest("S11c_SupervisorExitClassificationAndBackoff", M1RuntimeTestSuite::testSupervisorClassification);
            runTest("S11d_WakeLockHolderRefCountedLeases", M1RuntimeTestSuite::testWakeLockHolder);
            runTest("S11e_EmulatorCoreCompatAndEnvSchedulerGuard", M1RuntimeTestSuite::testEmulatorCompatAndEnvGuard);
            runTest("S11f_RedactorCrashRecorderLogExporter", M1RuntimeTestSuite::testRedactionAndDiagnostics);
            runTest("S12_TermuxShebangRewriterCrLfAndBinaryPreservation", M1RuntimeTestSuite::testTermuxShebangRewriterCrLf);
            runTest("S13_EnvInstallSchedulerQuiescenceAndBundleId", M1RuntimeTestSuite::testEnvInstallSchedulerQuiescence);
            runTest("S14_PrefixSandboxEnvAndNoDuplication", M1RuntimeTestSuite::testPrefixSandboxEnv);
            runTest("S15_ToolProbePolicyClassification", M1RuntimeTestSuite::testToolProbePolicy);
        } finally {
            deleteTree(workRoot);
        }

        System.out.println("=== Summary: passed=" + passed + " failed=" + failed + " ===");
        if (failed > 0) {
            System.exit(1);
        }
    }

    private interface ThrowingRunnable {
        void run() throws Exception;
    }

    private static void runTest(String name, ThrowingRunnable body) {
        try {
            body.run();
            passed++;
            System.out.println("[PASS] " + name);
        } catch (Throwable t) {
            failed++;
            System.out.println("[FAIL] " + name + ": " + t);
            t.printStackTrace(System.out);
        }
    }

    // ---- Helpers: Realistic ELF64 AArch64 fixture builder ----

    private static final class SyntheticElfFixture {
        final File dir;
        final File baseFile;
        final CoreOffsetProfile profile;
        final CoreProfileRegistry registry;
        final String baseSha256;

        SyntheticElfFixture(File dir, File baseFile, CoreOffsetProfile profile,
                            CoreProfileRegistry registry, String baseSha256) {
            this.dir = dir;
            this.baseFile = baseFile;
            this.profile = profile;
            this.registry = registry;
            this.baseSha256 = baseSha256;
        }
    }

    private static SyntheticElfFixture createSyntheticElfFixture(String subName) throws Exception {
        File dir = new File(workRoot, subName);
        File filesDir = new File(dir, "files");
        File binDir = new File(filesDir, "runtime/bin");
        binDir.mkdirs();
        File baseFile = new File(binDir, "liblanguage_server.so");

        // Layout:
        // [0..64): ELF64 LE AArch64 header
        // [64..120): 1 PT_LOAD program header (off=0, va=0x400000, filesz=totalLen, memsz=totalLen)
        // [0x200..0x208): ptr1Offset
        // [0x300..0x308): ptr2Offset
        // [0x308..0x310): lenOffset
        // [0x310..0x320): hash16Offset
        // [0x400..0x400+tplLen): original template containing "antigravity pro ... <about_me> ..."
        String oldTemplate = "You are antigravity pro assistant.\n<about_me>\nDefault user rules.\n";
        byte[] tplBytes = oldTemplate.getBytes(StandardCharsets.UTF_8);
        int tplOffset = 0x400;
        int totalLen = tplOffset + tplBytes.length;

        byte[] image = new byte[totalLen];
        ByteBuffer bb = ByteBuffer.wrap(image).order(ByteOrder.LITTLE_ENDIAN);
        bb.putInt(0, DerivedCoreValidator.ELF_MAGIC_LE);
        image[4] = DerivedCoreValidator.ELF_CLASS_64;
        image[5] = DerivedCoreValidator.ELF_DATA_LSB;
        bb.putShort(18, (short) DerivedCoreValidator.EM_AARCH64);
        bb.putLong(32, 64L); // phoff
        bb.putShort(54, (short) 56); // phentsize
        bb.putShort(56, (short) 1);  // phnum

        // PT_LOAD entry at offset 64
        long va = 0x400000L;
        bb.putInt(64, DerivedCoreValidator.PT_LOAD);
        bb.putLong(64 + 8, 0L);        // p_offset
        bb.putLong(64 + 16, va);       // p_vaddr
        bb.putLong(64 + 32, totalLen); // p_filesz
        bb.putLong(64 + 40, totalLen); // p_memsz

        long ptr1Off = 0x200L;
        long ptr2Off = 0x300L;
        long lenOff = 0x308L;
        long hash16Off = 0x310L;
        long tplVa = va + tplOffset;

        bb.putLong((int) ptr1Off, tplVa);
        bb.putLong((int) ptr2Off, tplVa);
        bb.putLong((int) lenOff, tplBytes.length);
        byte[] hash16 = DerivedCoreValidator.templateHash16(tplBytes);
        System.arraycopy(hash16, 0, image, (int) hash16Off, 16);
        System.arraycopy(tplBytes, 0, image, tplOffset, tplBytes.length);

        try (FileOutputStream out = new FileOutputStream(baseFile)) {
            out.write(image);
        }
        String baseSha = Sha256.of(baseFile);
        CoreOffsetProfile profile = new CoreOffsetProfile(
                "synthetic-2.35.2-test",
                baseSha,
                totalLen,
                ptr1Off,
                ptr2Off,
                lenOff,
                hash16Off,
                DerivedCoreValidator.toHex(hash16),
                "<about_me>",
                1);
        CoreProfileRegistry reg = CoreProfileRegistry.DEFAULT.withAdditionalProfile(profile);
        return new SyntheticElfFixture(dir, baseFile, profile, reg, baseSha);
    }

    private static DerivedCoreManager newManager(CoreProfileRegistry reg, long usableBytes) {
        return new DerivedCoreManager(
                reg,
                dir -> usableBytes,
                f -> {
                    f.setReadable(true, false);
                    f.setExecutable(true, false);
                },
                DerivedCoreManager.MIN_FREE_MARGIN_BYTES);
    }

    private static void assertTrue(boolean cond, String msg) {
        if (!cond) {
            throw new AssertionError(msg);
        }
    }

    private static void assertEquals(Object expected, Object actual, String msg) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError(msg + " (expected=" + expected + " actual=" + actual + ")");
        }
    }

    // ---- Scenarios ----

    private static void testSyntheticColdAndWarm() throws Exception {
        SyntheticElfFixture fx = createSyntheticElfFixture("s01a");
        File filesDir = new File(fx.dir, "files");
        DerivedCoreManager mgr = newManager(fx.registry, 512L * 1024L * 1024L);

        DerivedCoreManager.PrepareResult cold = mgr.prepare(filesDir, fx.baseFile, "");
        assertTrue(!cold.cacheHit, "cold build must be cacheHit=false");
        assertTrue(cold.bytesWritten > fx.baseFile.length(), "cold build bytesWritten must exceed base");
        assertTrue(cold.derivedFile.isFile(), "derivedFile missing");

        File manifestFile = new File(filesDir, "prompt-core/manifest.json");
        assertTrue(manifestFile.isFile(), "derived manifest missing");
        JSONObject mJson = new JSONObject(readText(manifestFile));
        assertEquals(1, mJson.optInt("schemaVersion", -1), "schemaVersion");
        assertEquals(fx.baseSha256, mJson.optString("baseCoreSHA256"), "manifest baseCoreSHA256");
        assertEquals(cold.manifest.outputSha256, Sha256.of(cold.derivedFile), "manifest outputSHA256");

        DerivedCoreManager.PrepareResult warm = mgr.prepare(filesDir, fx.baseFile, "");
        assertTrue(warm.cacheHit, "warm build must be cacheHit=true");
        assertEquals(0L, warm.bytesWritten, "warm build must write 0 bytes");
        assertEquals(cold.manifest.outputSha256, warm.manifest.outputSha256, "warm outputSHA256");
        System.out.println("  [Metric s01a synthetic] coldMs=" + cold.durationMs
                + " coldBytes=" + cold.bytesWritten + " warmMs=" + warm.durationMs
                + " warmBytes=" + warm.bytesWritten);
    }

    private static void testReal216MbBypassCore() throws Exception {
        File cachedBypass = new File(System.getProperty("java.io.tmpdir"),
                "agy_cache/language_server_patched_427d8985");
        if (!cachedBypass.isFile()) {
            System.out.println("  [SKIP-NOTE] real 216MB bypass core not in %TEMP%/agy_cache; skipping 216MB benchmark");
            return;
        }
        String sha = Sha256.of(cachedBypass);
        assertEquals(CoreProfileRegistry.BASE_CORE_2_35_2_SHA256, sha, "cached bypass SHA-256");

        File filesDir = new File(workRoot, "s01b/files");
        filesDir.mkdirs();
        DerivedCoreManager mgr = DerivedCoreManager.getDefault();

        DerivedCoreManager.PrepareResult cold = mgr.prepare(filesDir, cachedBypass, "");
        assertTrue(!cold.cacheHit, "real 216MB cold must be cacheHit=false");
        assertTrue(cold.bytesWritten > 216_437_542L, "real 216MB cold bytesWritten > 216437542");

        DerivedCoreManager.PrepareResult warm = mgr.prepare(filesDir, cachedBypass, "");
        assertTrue(warm.cacheHit, "real 216MB warm must be cacheHit=true");
        assertEquals(0L, warm.bytesWritten, "real 216MB warm bytesWritten must be 0");
        assertEquals(cold.manifest.outputSha256, warm.manifest.outputSha256, "real 216MB warm SHA match");

        System.out.println("  [Metric s01b REAL 216MB] coldMs=" + cold.durationMs
                + " coldBytesWritten=" + cold.bytesWritten
                + " warmMs=" + warm.durationMs
                + " warmBytesWritten=" + warm.bytesWritten
                + " profile=" + cold.manifest.profileId
                + " cacheKey=" + cold.manifest.cacheKey.substring(0, 16) + "...");
    }

    private static void testPromptEditSkipsRebuild() throws Exception {
        File cachedBypass = new File(System.getProperty("java.io.tmpdir"),
                "agy_cache/language_server_patched_427d8985");
        if (!cachedBypass.isFile()) {
            return;
        }
        File filesDir = new File(workRoot, "s02/files");
        filesDir.mkdirs();
        Context ctx = new Context(filesDir);

        File first = PromptManager.prepare(ctx, cachedBypass);
        assertTrue(first.isFile(), "initial PromptManager.prepare failed");
        assertEquals(Boolean.FALSE, CoreRuntimeState.startupDiagnostic.getCacheHit(), "initial cold");
        String firstSha = Sha256.of(first);
        long firstMtime = first.lastModified();

        String saved = PromptManager.saveProfileJson(ctx,
                "{\"id\":\"rule-1\",\"name\":\"Global Rule\",\"content\":\"Be concise.\",\"enabled\":true,\"scope\":\"global\"}");
        assertTrue(new JSONObject(saved).optBoolean("ok"), "saveProfileJson failed: " + saved);

        String savedModel = PromptManager.saveProfileJson(ctx,
                "{\"id\":\"rule-2\",\"name\":\"Neon Rule\",\"content\":\"Think step by step.\",\"enabled\":true,\"scope\":\"model\",\"models\":[\"MODEL_PLACEHOLDER_M532\"]}");
        assertTrue(new JSONObject(savedModel).optBoolean("ok"), "saveProfileJson model failed: " + savedModel);

        String toggled = PromptManager.applyProfileJson(ctx, "{\"id\":\"rule-2\",\"enabled\":false}");
        assertTrue(new JSONObject(toggled).optBoolean("ok"), "applyProfileJson failed: " + toggled);

        File second = PromptManager.prepare(ctx, cachedBypass);
        assertEquals(Boolean.TRUE, CoreRuntimeState.startupDiagnostic.getCacheHit(),
                "PromptManager.prepare after prompt edit MUST hit cache");
        assertEquals(Long.valueOf(0L), CoreRuntimeState.startupDiagnostic.getBytesWritten(),
                "PromptManager.prepare after prompt edit MUST write 0 bytes");
        assertEquals(firstSha, Sha256.of(second), "derived .so unchanged");
        assertEquals(firstMtime, second.lastModified(), "derived .so mtime untouched");
    }

    private static void testTamperedBaseFailsClosed() throws Exception {
        SyntheticElfFixture fx = createSyntheticElfFixture("s03");
        File filesDir = new File(fx.dir, "files");
        // Flip 1 byte in base core
        try (RandomAccessFile raf = new RandomAccessFile(fx.baseFile, "rw")) {
            raf.seek(fx.baseFile.length() - 10L);
            int b = raf.read();
            raf.seek(fx.baseFile.length() - 10L);
            raf.write(b ^ 0x01);
        }
        ManifestVerifier.VerificationResult res =
                ManifestVerifier.verifyBaseCore(fx.baseFile, fx.baseSha256, fx.profile.expectedBaseSize);
        assertTrue(!res.ok, "ManifestVerifier must reject 1-byte tampered base");
        assertEquals(ManifestVerifier.ERR_HASH_MISMATCH, res.errorCode, "tamper error code");

        DerivedCoreManager mgr = newManager(fx.registry, 512L * 1024L * 1024L);
        boolean threw = false;
        try {
            mgr.prepare(filesDir, fx.baseFile, "");
        } catch (DerivedCoreManager.DerivedCoreException dce) {
            threw = true;
            assertEquals(DerivedCoreManager.ERR_UNSUPPORTED_CORE_PROFILE, dce.errorCode, "fail closed code");
        }
        assertTrue(threw, "tampered base must throw DerivedCoreException");
        assertTrue(!new File(filesDir, "prompt-core/liblanguage_server.so").exists(),
                "no derived .so should be published on tampered base");
    }

    private static void testCorruptDerivedOutputRebuilds() throws Exception {
        SyntheticElfFixture fx = createSyntheticElfFixture("s04");
        File filesDir = new File(fx.dir, "files");
        DerivedCoreManager mgr = newManager(fx.registry, 512L * 1024L * 1024L);

        DerivedCoreManager.PrepareResult cold = mgr.prepare(filesDir, fx.baseFile, "");
        String cleanSha = cold.manifest.outputSha256;

        // Corrupt 1 byte in derived .so
        try (RandomAccessFile raf = new RandomAccessFile(cold.derivedFile, "rw")) {
            raf.seek(cold.derivedFile.length() - 5L);
            int b = raf.read();
            raf.seek(cold.derivedFile.length() - 5L);
            raf.write(b ^ 0xFF);
        }

        DerivedCoreManager.PrepareResult rebuilt = mgr.prepare(filesDir, fx.baseFile, "");
        assertTrue(!rebuilt.cacheHit, "corrupt derived output must force rebuild");
        assertTrue(rebuilt.bytesWritten > 0, "rebuild must write bytes");
        assertEquals(cleanSha, Sha256.of(rebuilt.derivedFile), "rebuilt SHA must match clean output");
    }

    private static void testUnknownAndStandardCoreRejected() throws Exception {
        SyntheticElfFixture fx = createSyntheticElfFixture("s05");
        File filesDir = new File(fx.dir, "files");
        // Use production CoreProfileRegistry.DEFAULT (which does NOT contain synthetic SHA)
        DerivedCoreManager prodMgr = newManager(CoreProfileRegistry.DEFAULT, 512L * 1024L * 1024L);

        boolean threwUnknown = false;
        try {
            prodMgr.prepare(filesDir, fx.baseFile, "");
        } catch (DerivedCoreManager.DerivedCoreException dce) {
            threwUnknown = true;
            assertEquals(DerivedCoreManager.ERR_UNSUPPORTED_CORE_PROFILE, dce.errorCode, "unknown core rejected");
        }
        assertTrue(threwUnknown, "unknown core must fail closed");

        File standardCore = new File(System.getProperty("java.io.tmpdir"),
                "agy_cache/language_server_patched_nobypass_04a94a3b");
        if (standardCore.isFile()) {
            boolean threwStd = false;
            try {
                prodMgr.prepare(filesDir, standardCore, "");
            } catch (DerivedCoreManager.DerivedCoreException dce) {
                threwStd = true;
                assertEquals(DerivedCoreManager.ERR_UNSUPPORTED_CORE_PROFILE, dce.errorCode, "standard core rejected");
            }
            assertTrue(threwStd, "standard (nobypass) core MUST fail closed");
            assertTrue(!new File(filesDir, "prompt-core/liblanguage_server.so").exists(),
                    "standard core must not publish derived binary");
        }
    }

    private static void testIncompleteCacheRebuilds() throws Exception {
        SyntheticElfFixture fx = createSyntheticElfFixture("s06");
        File filesDir = new File(fx.dir, "files");
        DerivedCoreManager mgr = newManager(fx.registry, 512L * 1024L * 1024L);

        DerivedCoreManager.PrepareResult r1 = mgr.prepare(filesDir, fx.baseFile, "");
        File manifest = new File(filesDir, "prompt-core/manifest.json");
        assertTrue(manifest.delete(), "delete manifest");
        DerivedCoreManager.PrepareResult r2 = mgr.prepare(filesDir, fx.baseFile, "");
        assertTrue(!r2.cacheHit, "missing manifest must trigger rebuild");
        assertTrue(manifest.isFile(), "manifest regenerated");

        assertTrue(r2.derivedFile.delete(), "delete derived .so");
        DerivedCoreManager.PrepareResult r3 = mgr.prepare(filesDir, fx.baseFile, "");
        assertTrue(!r3.cacheHit, "missing derived .so must trigger rebuild");
        assertEquals(r1.manifest.outputSha256, r3.manifest.outputSha256, "output SHA stable");

        // Corrupt manifest outputSize
        JSONObject m = new JSONObject(readText(manifest));
        m.put("outputSize", 123L);
        try (FileOutputStream out = new FileOutputStream(manifest)) {
            out.write(m.toString(2).getBytes(StandardCharsets.UTF_8));
        }
        DerivedCoreManager.PrepareResult r4 = mgr.prepare(filesDir, fx.baseFile, "");
        assertTrue(!r4.cacheHit, "mismatched outputSize must trigger rebuild");
    }

    private static void testLowDiskSpacePreservesDest() throws Exception {
        SyntheticElfFixture fx = createSyntheticElfFixture("s07");
        File filesDir = new File(fx.dir, "files");
        DerivedCoreManager okMgr = newManager(fx.registry, 512L * 1024L * 1024L);
        DerivedCoreManager.PrepareResult initial = okMgr.prepare(filesDir, fx.baseFile, "");
        String expectedSha = initial.manifest.outputSha256;

        // Delete manifest so it attempts a rebuild, then inject low disk space
        assertTrue(new File(filesDir, "prompt-core/manifest.json").delete(), "delete manifest");
        DerivedCoreManager lowSpaceMgr = newManager(fx.registry, 1024L); // way below 32 MiB margin
        boolean threw = false;
        try {
            lowSpaceMgr.prepare(filesDir, fx.baseFile, "");
        } catch (DerivedCoreManager.DerivedCoreException dce) {
            threw = true;
            assertEquals(DerivedCoreManager.ERR_LOW_DISK_SPACE, dce.errorCode, "low disk space code");
        }
        assertTrue(threw, "low disk space must fail closed");
        assertTrue(initial.derivedFile.isFile(), "pre-existing valid dest must be preserved");
        assertEquals(expectedSha, Sha256.of(initial.derivedFile), "pre-existing dest SHA preserved");
        File[] tmps = new File(filesDir, "prompt-core").listFiles((d, n) -> n.contains(".tmp"));
        assertTrue(tmps == null || tmps.length == 0, "no .tmp left on disk full failure");
    }

    private static void testConcurrentLaunch() throws Exception {
        SyntheticElfFixture fx = createSyntheticElfFixture("s08");
        File filesDir = new File(fx.dir, "files");
        DerivedCoreManager mgr = newManager(fx.registry, 512L * 1024L * 1024L);

        int threads = 8;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<DerivedCoreManager.PrepareResult>> futures = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            futures.add(pool.submit((Callable<DerivedCoreManager.PrepareResult>) () -> {
                ready.countDown();
                go.await();
                return mgr.prepare(filesDir, fx.baseFile, "");
            }));
        }
        ready.await();
        go.countDown();

        int coldCount = 0;
        int warmCount = 0;
        String sha = null;
        for (Future<DerivedCoreManager.PrepareResult> f : futures) {
            DerivedCoreManager.PrepareResult res = f.get();
            if (res.cacheHit) {
                warmCount++;
                assertEquals(0L, res.bytesWritten, "concurrent warm waiter must write 0 bytes");
            } else {
                coldCount++;
                assertTrue(res.bytesWritten > 0, "cold builder writes > 0");
            }
            if (sha == null) {
                sha = res.manifest.outputSha256;
            } else {
                assertEquals(sha, res.manifest.outputSha256, "all concurrent callers see identical SHA");
            }
        }
        pool.shutdownNow();
        assertEquals(1, coldCount, "exactly 1 cold build across 8 concurrent callers");
        assertEquals(threads - 1, warmCount, "7 warm hits across 8 concurrent callers");
    }

    private static void testStaleTmpAndCompatProtection() throws Exception {
        SyntheticElfFixture fx = createSyntheticElfFixture("s09");
        File filesDir = new File(fx.dir, "files");
        File promptCoreDir = new File(filesDir, "prompt-core");
        File compatDir = new File(filesDir, "compat");
        promptCoreDir.mkdirs();
        compatDir.mkdirs();

        File qemu = new File(compatDir, "qemu-aarch64");
        try (FileOutputStream out = new FileOutputStream(qemu)) {
            out.write("QEMU-PRESERVED".getBytes(StandardCharsets.UTF_8));
        }
        File staleTmp1 = new File(promptCoreDir, "liblanguage_server.so.tmp.1234");
        File staleTmp2 = new File(promptCoreDir, "liblanguage_server.so.tmp.deadbeef");
        File staleCacheDir = new File(promptCoreDir, "cache/old");
        staleCacheDir.mkdirs();
        new FileOutputStream(staleTmp1).close();
        new FileOutputStream(staleTmp2).close();
        new FileOutputStream(new File(staleCacheDir, "old.so")).close();

        DerivedCoreManager mgr = newManager(fx.registry, 512L * 1024L * 1024L);
        DerivedCoreManager.PrepareResult res = mgr.prepare(filesDir, fx.baseFile, "");
        assertTrue(res.derivedFile.isFile(), "derived file published");
        assertTrue(!staleTmp1.exists() && !staleTmp2.exists(), "stale .tmp files cleaned up");
        assertTrue(!new File(promptCoreDir, "cache").exists(), "stale cache dir cleaned up");
        assertTrue(qemu.isFile() && "QEMU-PRESERVED".equals(readText(qemu)), "files/compat/ untouched");

        assertTrue(!CoreInstaller.isSafeToWipe(filesDir, compatDir), "files/compat MUST be protected from wipe");
        assertTrue(!CoreInstaller.isSafeToWipe(filesDir, qemu), "files/compat/* MUST be protected from wipe");
        assertTrue(!CoreInstaller.isSafeToWipe(filesDir, promptCoreDir), "files/prompt-core MUST be protected from wipe");
        assertTrue(!CoreInstaller.isSafeToWipe(filesDir, new File(filesDir, ".gemini")), ".gemini protected");
        assertTrue(CoreInstaller.isSafeToWipe(filesDir, new File(filesDir, "runtime")), "files/runtime wipeable");
    }

    private static void testManifestAndWarmInstaller() throws Exception {
        File dir = new File(workRoot, "s10");
        File runtimeDir = new File(dir, "runtime");
        File binDir = new File(runtimeDir, "bin");
        File libDir = new File(runtimeDir, "lib");
        binDir.mkdirs();
        libDir.mkdirs();

        // Write dummy core matching profile size only for ManifestVerifier hash test,
        // and test CoreInstaller.verifyWarmCriticalFiles with real bypass core if present.
        File core = new File(binDir, "liblanguage_server.so");
        File loader = new File(binDir, "libloader.so");
        File compat = new File(libDir, "liblse_compat.so");
        try (FileOutputStream o = new FileOutputStream(core)) { o.write("CORE-DATA".getBytes(StandardCharsets.UTF_8)); }
        try (FileOutputStream o = new FileOutputStream(loader)) { o.write("LOADER".getBytes(StandardCharsets.UTF_8)); }
        try (FileOutputStream o = new FileOutputStream(compat)) { o.write("COMPAT".getBytes(StandardCharsets.UTF_8)); }

        String coreSha = Sha256.of(core);
        String loaderSha = Sha256.of(loader);
        String compatSha = Sha256.of(compat);
        JSONObject filesObj = new JSONObject();
        filesObj.put("bin/liblanguage_server.so", coreSha);
        filesObj.put("bin/libloader.so", loaderSha);
        filesObj.put("lib/liblse_compat.so", compatSha);
        String manifestStr = new JSONObject().put("schema", 1).put("files", filesObj).toString();

        ManifestVerifier.VerificationResult okRes = ManifestVerifier.verifyRuntime(
                new ByteArrayInputStream(manifestStr.getBytes(StandardCharsets.UTF_8)), runtimeDir);
        assertTrue(okRes.ok, "valid runtime manifest should pass");

        // Tamper 1 byte in liblanguage_server.so -> MUST NOT be skipped anymore!
        try (RandomAccessFile raf = new RandomAccessFile(core, "rw")) {
            raf.seek(0);
            raf.write('X');
        }
        ManifestVerifier.VerificationResult tamperedRes = ManifestVerifier.verifyRuntime(
                new ByteArrayInputStream(manifestStr.getBytes(StandardCharsets.UTF_8)), runtimeDir);
        assertTrue(!tamperedRes.ok, "ManifestVerifier MUST NOT skip liblanguage_server.so hash");
        assertEquals(ManifestVerifier.ERR_HASH_MISMATCH, tamperedRes.errorCode, "hash mismatch code");

        // Test CoreInstaller.verifyWarmCriticalFiles with real bypass core if available
        File cachedBypass = new File(System.getProperty("java.io.tmpdir"),
                "agy_cache/language_server_patched_427d8985");
        if (cachedBypass.isFile()) {
            File wRt = new File(dir, "warm_rt");
            File wBin = new File(wRt, "bin");
            File wLib = new File(wRt, "lib");
            wBin.mkdirs();
            wLib.mkdirs();
            File wCore = new File(wBin, "liblanguage_server.so");
            File wLoader = new File(wBin, "libloader.so");
            File wCompat = new File(wLib, "liblse_compat.so");
            copyFile(cachedBypass, wCore);
            try (FileOutputStream o = new FileOutputStream(wLoader)) { o.write("LOADER".getBytes(StandardCharsets.UTF_8)); }
            try (FileOutputStream o = new FileOutputStream(wCompat)) { o.write("COMPAT".getBytes(StandardCharsets.UTF_8)); }

            Map<String, String> hashes = new LinkedHashMap<>();
            hashes.put("bin/liblanguage_server.so", CoreProfileRegistry.BASE_CORE_2_35_2_SHA256);
            hashes.put("bin/libloader.so", Sha256.of(wLoader));
            hashes.put("lib/liblse_compat.so", Sha256.of(wCompat));
            assertTrue(CoreInstaller.verifyWarmCriticalFiles(wRt, hashes), "warm check passes for valid files");

            // Flip 1 byte in libloader.so -> warm check fails
            try (RandomAccessFile raf = new RandomAccessFile(wLoader, "rw")) {
                raf.seek(0);
                raf.write('Z');
            }
            assertTrue(!CoreInstaller.verifyWarmCriticalFiles(wRt, hashes),
                    "warm check fails when libloader.so tampered");
        }
    }

    private static void testCoreReadyProbeTlsAndRpc() throws Exception {
        File dir = new File(workRoot, "s11a");
        dir.mkdirs();
        File p12Good = new File(dir, "good.p12");
        File p12Bad = new File(dir, "bad.p12");
        String pass = "testpass";
        generateTestCertP12(p12Good, pass);
        generateTestCertP12(p12Bad, pass);

        KeyStore ksGood = KeyStore.getInstance("PKCS12");
        try (FileInputStream fis = new FileInputStream(p12Good)) {
            ksGood.load(fis, pass.toCharArray());
        }
        Certificate goodCert = ksGood.getCertificate("test");
        byte[] goodPin = MessageDigest.getInstance("SHA-256").digest(goodCert.getEncoded());

        // Missing pin -> CERT_MISSING
        CoreReadyProbe.ProbeResult missingRes =
                CoreReadyProbe.probeDetailed("https://127.0.0.1:1/", "tok", null, false);
        assertEquals(CoreReadyProbe.ProbeStatus.CERT_MISSING, missingRes.status, "null pin -> CERT_MISSING");
        assertTrue(missingRes.isTerminal(), "CERT_MISSING is terminal");

        // Closed port -> CONN_REFUSED
        int closedPort;
        try (java.net.ServerSocket ss = new java.net.ServerSocket(0)) {
            closedPort = ss.getLocalPort();
        }
        CoreReadyProbe.ProbeResult refusedRes =
                CoreReadyProbe.probeDetailed("https://127.0.0.1:" + closedPort + "/", "tok", goodPin, false);
        assertEquals(CoreReadyProbe.ProbeStatus.CONN_REFUSED, refusedRes.status, "closed port -> CONN_REFUSED");

        // Real local HTTPS server with good cert
        KeyManagerFactory kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        kmf.init(ksGood, pass.toCharArray());
        SSLContext sslCtx = SSLContext.getInstance("TLS");
        sslCtx.init(kmf.getKeyManagers(), null, null);

        AtomicBoolean rpcEnabled = new AtomicBoolean(false);
        AtomicInteger genRequests = new AtomicInteger(0);
        AtomicInteger rpcRequests = new AtomicInteger(0);
        java.util.concurrent.atomic.AtomicReference<String> activityJson = new java.util.concurrent.atomic.AtomicReference<String>("{}");
        HttpsServer server = HttpsServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setHttpsConfigurator(new HttpsConfigurator(sslCtx));
        server.createContext("/", new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                String path = ex.getRequestURI().getPath();
                if ("/".equals(path)) {
                    byte[] body = "ok".getBytes(StandardCharsets.UTF_8);
                    ex.sendResponseHeaders(200, body.length);
                    ex.getResponseBody().write(body);
                } else if ("/exa.language_server_pb.LanguageServerService/GetUserStatus".equals(path)) {
                    rpcRequests.incrementAndGet();
                    if (!rpcEnabled.get()) {
                        byte[] body = "unavailable".getBytes(StandardCharsets.UTF_8);
                        ex.sendResponseHeaders(503, body.length);
                        ex.getResponseBody().write(body);
                    } else {
                        ex.getResponseHeaders().set("Content-Type", "application/json");
                        byte[] body = "{}".getBytes(StandardCharsets.UTF_8);
                        ex.sendResponseHeaders(200, body.length);
                        ex.getResponseBody().write(body);
                    }
                } else if (path.endsWith("/ListTerminals") || path.endsWith("/ListBackgroundTasks")) {
                    byte[] body = activityJson.get().getBytes(StandardCharsets.UTF_8);
                    ex.sendResponseHeaders(200, body.length); ex.getResponseBody().write(body);
                } else {
                    genRequests.incrementAndGet();
                    ex.sendResponseHeaders(500, -1);
                }
                ex.close();
            }
        });
        server.start();
        try {
            int port = server.getAddress().getPort();
            String url = "https://127.0.0.1:" + port + "/";

            // Wrong pin against live server -> TLS_PIN_MISMATCH (terminal)
            KeyStore ksBad = KeyStore.getInstance("PKCS12");
            try (FileInputStream fis = new FileInputStream(p12Bad)) {
                ksBad.load(fis, pass.toCharArray());
            }
            byte[] wrongPin = MessageDigest.getInstance("SHA-256")
                    .digest(ksBad.getCertificate("test").getEncoded());
            CoreReadyProbe.ProbeResult pinRes = CoreReadyProbe.probeDetailed(url, "tok", wrongPin, false);
            assertEquals(CoreReadyProbe.ProbeStatus.TLS_PIN_MISMATCH, pinRes.status, "wrong pin -> TLS_PIN_MISMATCH");
            assertTrue(pinRes.isTerminal(), "TLS_PIN_MISMATCH is terminal");

            // Valid pin, RPC returning 503 -> RPC_UNAVAILABLE
            CoreReadyProbe.ProbeResult rpcDown = CoreReadyProbe.probeDetailed(url, "tok", goodPin, false);
            assertEquals(CoreReadyProbe.ProbeStatus.RPC_UNAVAILABLE, rpcDown.status, "503 RPC -> RPC_UNAVAILABLE");

            // Valid pin + GetUserStatus 200 -> READY
            rpcEnabled.set(true);
            CoreReadyProbe.ProbeResult ready = CoreReadyProbe.probeDetailed(url, "tok", goodPin, false);
            assertEquals(CoreReadyProbe.ProbeStatus.READY, ready.status, "valid pin + GetUserStatus 200 -> READY");
            assertTrue(CoreReadyProbe.isIdleForHealing(url, "tok", goodPin), "empty terminal and task registries permit healing");
            activityJson.set("{\"terminals\":[{\"terminalId\":\"active\"}]}");
            assertTrue(!CoreReadyProbe.isIdleForHealing(url, "tok", goodPin), "registered terminal blocks destructive restart");
            activityJson.set("{\"tasks\":[{\"id\":\"background\"}]}");
            assertTrue(!CoreReadyProbe.isIdleForHealing(url, "tok", goodPin), "background task blocks restart");
            activityJson.set("invalid-json");
            assertTrue(!CoreReadyProbe.isIdleForHealing(url, "tok", goodPin), "invalid activity response fails closed");
            activityJson.set("{}");
            assertTrue(!CoreReadyProbe.isIdleForHealing(url, "tok", wrongPin), "wrong TLS pin blocks activity query");
            assertEquals(0, genRequests.get(), "ZERO generation requests allowed");
            assertTrue(rpcRequests.get() >= 2, "read-only GetUserStatus probed");
        } finally {
            server.stop(0);
        }
    }

    private static void testCoreLogWriter() throws Exception {
        File filesDir = new File(workRoot, "s11b/files");
        filesDir.mkdirs();

        // Session 1: write lines (including sensitive tokens) and reopen -> must NOT truncate!
        Writer w1 = CoreLogWriter.open(filesDir, 1024L);
        CoreLogWriter.writeLine(w1, "boot csrf_token=secret_12345 url=https://127.0.0.1:45157/?csrf_token=secret_12345");
        CoreLogWriter.writeFatalLine(w1, "FATAL Authorization: Bearer topSecretJwt123");
        CoreLogWriter.closeQuietly(w1);

        File log0 = new File(filesDir, "logs/core.log");
        assertTrue(log0.isFile(), "core.log created");
        String firstContent = readText(log0);
        assertTrue(!firstContent.contains("secret_12345") && !firstContent.contains("topSecretJwt123"),
                "secrets redacted in core.log");
        assertTrue(firstContent.contains("FATAL"), "fatal line flushed");

        // Reopen and verify prior lines preserved + rotate past 1024 bytes
        Writer w2 = CoreLogWriter.open(filesDir, 1024L);
        for (int i = 0; i < 40; i++) {
            CoreLogWriter.writeLine(w2, "line_" + i + "_padding_0123456789abcdef0123456789abcdef0123456789abcdef");
        }
        CoreLogWriter.closeQuietly(w2);

        File log1 = new File(filesDir, "logs/core.log.1");
        File log2 = new File(filesDir, "logs/core.log.2");
        File log3 = new File(filesDir, "logs/core.log.3");
        assertTrue(log0.isFile() && log1.isFile() && log2.isFile(), "rotation produced .1 and .2");
        assertTrue(!log3.exists(), "rotation capped at 3 files (core.log, .1, .2)");
        assertTrue(CoreLogWriter.readRecentLines(filesDir, 5).contains("line_39"), "readRecentLines works");
    }

    private static void testSupervisorClassification() {
        CoreProcessSupervisor.ExitSummary uStop = CoreProcessSupervisor.classifyExit(
                true, false, true, false, false, 143, 1, 3, "");
        assertEquals(CoreProcessSupervisor.ExitClassification.USER_STOP, uStop.classification, "USER_STOP");

        CoreProcessSupervisor.ExitSummary iRestart = CoreProcessSupervisor.classifyExit(
                false, true, true, false, false, 143, 1, 3, "");
        assertEquals(CoreProcessSupervisor.ExitClassification.INTENTIONAL_RESTART, iRestart.classification, "INTENTIONAL_RESTART");

        CoreProcessSupervisor.ExitSummary qemuErr = CoreProcessSupervisor.classifyExit(
                false, false, false, false, true, -1, 0, 3, "");
        assertEquals(CoreProcessSupervisor.ExitClassification.QEMU_RUNNER_ERROR, qemuErr.classification, "QEMU_RUNNER_ERROR");

        CoreProcessSupervisor.ExitSummary earlySig = CoreProcessSupervisor.classifyExit(
                false, false, false, false, false, 139, 0, 3, "bind: address already in use");
        assertEquals(CoreProcessSupervisor.ExitClassification.EARLY_EXIT, earlySig.classification, "EARLY_EXIT");
        assertEquals("SIGSEGV", earlySig.signalName, "139 -> SIGSEGV");
        assertTrue(earlySig.portInUseHint, "EADDRINUSE hint detected");

        assertEquals("SIGILL", CoreProcessSupervisor.signalNameForExitCode(132), "132 -> SIGILL");
        assertEquals("SIGABRT", CoreProcessSupervisor.signalNameForExitCode(134), "134 -> SIGABRT");
        assertEquals("SIGKILL", CoreProcessSupervisor.signalNameForExitCode(137), "137 -> SIGKILL");

        CoreProcessSupervisor.ExitSummary timeout = CoreProcessSupervisor.classifyExit(
                false, false, false, true, false, -1, 0, 3, "EADDRINUSE");
        assertEquals(CoreProcessSupervisor.ExitClassification.READY_TIMEOUT, timeout.classification, "READY_TIMEOUT");
        assertTrue(timeout.portInUseHint, "timeout EADDRINUSE detected");

        CoreProcessSupervisor.ExitSummary restarting = CoreProcessSupervisor.classifyExit(
                false, false, true, false, false, 134, 1, 3, "");
        assertEquals(CoreProcessSupervisor.ExitClassification.CRASH_RESTARTING, restarting.classification, "CRASH_RESTARTING");

        CoreProcessSupervisor.ExitSummary exhausted = CoreProcessSupervisor.classifyExit(
                false, false, true, false, false, 134, 4, 3, "");
        assertEquals(CoreProcessSupervisor.ExitClassification.CRASH_EXHAUSTED, exhausted.classification, "CRASH_EXHAUSTED");

        assertEquals(1000L, CoreRestartPolicy.delayFor(1), "backoff 1");
        assertEquals(2000L, CoreRestartPolicy.delayFor(2), "backoff 2");
        assertEquals(4000L, CoreRestartPolicy.delayFor(3), "backoff 3");
    }

    private static void testWakeLockHolder() {
        final AtomicBoolean heldFlag = new AtomicBoolean(false);
        final AtomicInteger acquireCalls = new AtomicInteger(0);
        final AtomicInteger releaseCalls = new AtomicInteger(0);

        WakeLockHolder.LeaseRegistry reg = new WakeLockHolder.LeaseRegistry(new WakeLockHolder.Backend() {
            @Override
            public void acquire(long timeoutMs) {
                acquireCalls.incrementAndGet();
                heldFlag.set(true);
            }

            @Override
            public void release() {
                releaseCalls.incrementAndGet();
                heldFlag.set(false);
            }

            @Override
            public boolean isHeld() {
                return heldFlag.get();
            }
        });

        reg.acquireStartup(null, 60_000L);
        assertTrue(reg.isHeld() && reg.isStartupHeld(), "startup holds wakelock");
        reg.acquireTask(null, "task-1", 60_000L);
        reg.acquireTask(null, "task-1", 60_000L); // duplicate idempotent
        reg.acquireTask(null, "task-2", 60_000L);
        assertEquals(2, reg.activeTaskCount(), "2 unique active tasks");

        reg.releaseStartup();
        assertTrue(!reg.isStartupHeld(), "startup lease released");
        assertTrue(reg.isHeld(), "wakelock stays held while tasks active");

        reg.releaseTask("task-1");
        assertEquals(1, reg.activeTaskCount(), "1 task left");
        assertTrue(reg.isHeld(), "wakelock still held for task-2");

        reg.releaseTask("task-2");
        assertEquals(0, reg.activeTaskCount(), "0 tasks left");
        assertTrue(!reg.isHeld(), "wakelock released after last task");
        assertEquals(1, acquireCalls.get(), "acquired once");
        assertEquals(1, releaseCalls.get(), "released once");
    }

    private static void testEmulatorCompatAndEnvGuard() throws Exception {
        String[] savedAbis = Build.SUPPORTED_ABIS;
        try {
            File filesDir = new File(workRoot, "s11e/files");
            filesDir.mkdirs();
            Context ctx = new Context(filesDir);

            // ARM64 mode
            Build.SUPPORTED_ABIS = new String[] { "arm64-v8a" };
            assertTrue(!EmulatorCoreCompat.required(), "arm64 does not require compat");
            assertEquals(EmulatorCoreCompat.RunnerState.NOT_REQUIRED,
                    EmulatorCoreCompat.checkRunner(ctx).state, "arm64 NOT_REQUIRED");
            List<String> armCmd = new ArrayList<>();
            EmulatorCoreCompat.prepend(ctx, armCmd);
            assertEquals(0, armCmd.size(), "arm64 prepend is no-op");

            // x86_64 mode (MuMu)
            Build.SUPPORTED_ABIS = new String[] { "x86_64", "arm64-v8a" };
            assertTrue(EmulatorCoreCompat.required(), "x86_64 requires compat");
            assertEquals(EmulatorCoreCompat.RunnerState.MISSING,
                    EmulatorCoreCompat.checkRunner(ctx).state, "missing qemu -> MISSING");
            boolean threwMissing = false;
            try {
                EmulatorCoreCompat.prepend(ctx, new ArrayList<>());
            } catch (IllegalStateException ise) {
                threwMissing = true;
            }
            assertTrue(threwMissing, "missing qemu must fail closed");

            File compatDir = new File(filesDir, "compat");
            compatDir.mkdirs();
            File fakeQemu = new File(compatDir, "qemu-aarch64");
            try (FileOutputStream out = new FileOutputStream(fakeQemu)) {
                out.write("FAKE-QEMU".getBytes(StandardCharsets.UTF_8));
            }
            fakeQemu.setExecutable(true, false);
            assertEquals(EmulatorCoreCompat.RunnerState.HASH_MISMATCH,
                    EmulatorCoreCompat.checkRunner(ctx).state, "tampered qemu -> HASH_MISMATCH");

            // NativeEnvPlatform architecture, assetRoot, and ELF header checks
            assertEquals("x86_64", NativeEnvPlatform.architecture("x86_64"), "x86_64 arch");
            assertEquals("env/x86_64", NativeEnvPlatform.assetRoot("x86_64"), "x86_64 asset root");
            assertEquals("aarch64", NativeEnvPlatform.architecture("arm64-v8a"), "arm64 arch");
            assertEquals("env", NativeEnvPlatform.assetRoot("arm64-v8a"), "arm64 asset root");

            File elfDir = new File(workRoot, "s11e/elf");
            elfDir.mkdirs();
            File elfX86 = new File(elfDir, "bash-x86_64");
            byte[] x86Hdr = new byte[20];
            x86Hdr[0] = 127; x86Hdr[1] = 69; x86Hdr[2] = 76; x86Hdr[3] = 70;
            x86Hdr[4] = 2; x86Hdr[5] = 1; x86Hdr[18] = 62; x86Hdr[19] = 0;
            try (FileOutputStream out = new FileOutputStream(elfX86)) { out.write(x86Hdr); }
            assertTrue(NativeEnvPlatform.matchesElf(elfX86, "x86_64"), "ELF64 machine 62 matches x86_64");
            assertTrue(!NativeEnvPlatform.matchesElf(elfX86, "aarch64"), "ELF64 machine 62 rejects aarch64");

            File elfArm = new File(elfDir, "bash-aarch64");
            byte[] armHdr = new byte[20];
            armHdr[0] = 127; armHdr[1] = 69; armHdr[2] = 76; armHdr[3] = 70;
            armHdr[4] = 2; armHdr[5] = 1; armHdr[18] = (byte) 183; armHdr[19] = 0;
            try (FileOutputStream out = new FileOutputStream(elfArm)) { out.write(armHdr); }
            assertTrue(NativeEnvPlatform.matchesElf(elfArm, "aarch64"), "ELF64 machine 183 matches aarch64");
            assertTrue(!NativeEnvPlatform.matchesElf(elfArm, "x86_64"), "ELF64 machine 183 rejects x86_64");

            File elfCorrupt = new File(elfDir, "bash-corrupt");
            try (FileOutputStream out = new FileOutputStream(elfCorrupt)) {
                out.write("NOT-ELF".getBytes(StandardCharsets.UTF_8));
            }
            assertTrue(!NativeEnvPlatform.matchesElf(elfCorrupt, "x86_64"), "corrupt ELF rejected");

            // RootStatusPolicy all states including adb_only without deviceRootEnabled
            assertEquals("authorized", RootStatusPolicy.classify(true, false, false, false, false), "root authorized");
            assertEquals("pending", RootStatusPolicy.classify(false, true, true, false, false), "root pending");
            assertEquals("denied", RootStatusPolicy.classify(false, true, false, false, false), "root denied");
            assertEquals("adb_only", RootStatusPolicy.classify(false, false, false, true, true), "root adb_only");
            assertEquals("adb_only", RootStatusPolicy.classify(false, false, false, false, true), "root adb_only without deviceRootEnabled");
            assertEquals("detected", RootStatusPolicy.classify(false, false, false, true, false), "root detected");
            assertEquals("unavailable", RootStatusPolicy.classify(false, false, false, false, false), "root unavailable");

            // EnvInstallScheduler runs on x86_64 and persists status JSON
            int beforeCalls = EnvInstaller.INSTALL_CALLS.get();
            AtomicBoolean started = new AtomicBoolean(false);
            RuntimeManager rm = new RuntimeManager(ctx);
            EnvInstallScheduler.schedule(rm, started);
            assertTrue(started.get(), "EnvInstallScheduler MUST set started=true on x86_64");
            JSONObject schedStatus = null;
            for (int w = 0; w < 40; w++) {
                Thread.sleep(25L);
                schedStatus = EnvInstallScheduler.getStatus(ctx);
                if (EnvInstaller.INSTALL_CALLS.get() > beforeCalls && schedStatus.has("status")
                        && "ready".equals(schedStatus.optString("status"))) {
                    break;
                }
            }
            assertTrue(EnvInstaller.INSTALL_CALLS.get() > beforeCalls,
                    "EnvInstaller.install MUST be called on x86_64");
            assertTrue(schedStatus != null && "ready".equals(schedStatus.optString("status")),
                    "EnvInstallScheduler.getStatus must return valid JSON with status=ready, got: " + schedStatus);
        } finally {
            Build.SUPPORTED_ABIS = savedAbis;
        }
    }

    private static void testRedactionAndDiagnostics() throws Exception {
        String rawLine = "connect https://127.0.0.1:45157/?csrf_token=abc-123&access_token=tok1 "
                + "--csrf_token cli-secret-99 Authorization: Bearer myBearerToken99 "
                + "{\"refresh_token\":\"ref_secret\",\"id_token\":\"id_secret\"}";
        String safe = SensitiveDataRedactor.redactLine(rawLine);
        assertTrue(!safe.contains("abc-123") && !safe.contains("tok1")
                && !safe.contains("cli-secret-99") && !safe.contains("myBearerToken99")
                && !safe.contains("ref_secret") && !safe.contains("id_secret"),
                "all sensitive tokens redacted: " + safe);
        assertTrue(safe.contains("https://127.0.0.1:45157/<redacted>"), "safeUrl preserved host+port");

        File filesDir = new File(workRoot, "s11f/files");
        filesDir.mkdirs();
        Context ctx = new Context(filesDir);
        CoreRuntimeState.resetStartupTelemetry();
        CoreRuntimeState.startupDiagnostic.recordCompat("qemu-aarch64", Boolean.TRUE, "SOFTWARE");
        CoreRuntimeState.startupDiagnostic.recordDerivedCore(
                "2.35.2",
                CoreProfileRegistry.BASE_CORE_2_35_2_SHA256,
                "abcd1234abcd1234abcd1234abcd1234abcd1234abcd1234abcd1234abcd1234",
                CoreProfileRegistry.PROFILE_2_35_2_ID,
                "key123",
                true,
                0L,
                4L);
        CoreRuntimeState.setStage(StartupStage.UI_READY);
        CoreRuntimeState.serverUrl = "https://127.0.0.1:45157/?csrf_token=super-secret-csrf";
        CoreRuntimeState.lastError = "err https://example.com/auth?code_verifier=xyz";

        LogRingBuffer ring = new LogRingBuffer();
        ring.appendLine("bearer Bearer leakedTokenXYZ");
        JSONObject crash = CrashRecorder.recordCrash(ctx, 139, 500L,
                "failed access_token=leak123", ring);
        String crashStr = crash.toString();
        assertTrue(!crashStr.contains("leak123") && !crashStr.contains("leakedTokenXYZ"),
                "CrashRecorder redacted secrets");

        String diag = LogExporter.collectDiagnostics(ctx);
        assertTrue(diag.contains("Compat Mode: qemu-aarch64"), "diag has compat mode");
        assertTrue(diag.contains("Patch Profile: 2.35.2-bypass-go1.28"), "diag has patch profile");
        assertTrue(diag.contains("Derived Cache Hit: true (bytesWritten=0"), "diag has cache telemetry");
        assertTrue(diag.contains("Startup Stage: UI_READY"), "diag has startup stage");
        assertTrue(!diag.contains("super-secret-csrf") && !diag.contains("xyz"),
                "LogExporter redacted all secrets");
    }

    private static void testTermuxShebangRewriterCrLf() throws Exception {
        File root = new File(workRoot, "s12/usr");
        String targetPrefix = "/data/user/0/com.agy/files/usr";

        // 1. Non-#! text files under etc/ and libexec/pkg/ that MUST have CRLF stripped
        File repoConf = new File(root, "etc/pkg/repo.conf");
        File envSh = new File(root, "etc/profile.d/00-env.sh");
        File utilSh = new File(root, "libexec/pkg/lib/util.sh");
        File indexAwk = new File(root, "libexec/pkg/lib/index.awk");
        File opensslCnf = new File(root, "etc/tls/openssl.cnf");
        writeRawBytes(repoConf, "PKG_ARCH=x86_64\r\nPKG_CHANNEL=stable\r\n".getBytes(StandardCharsets.UTF_8));
        writeRawBytes(envSh, "export PREFIX=\"$PREFIX\"\r\nexport PATH=\"$PREFIX/bin\"\r\n".getBytes(StandardCharsets.UTF_8));
        writeRawBytes(utilSh, "die() {\r\n  exit 1\r\n}\r\n".getBytes(StandardCharsets.UTF_8));
        writeRawBytes(indexAwk, "BEGIN {\r\n  FS=\"\\n\"\r\n}\r\n".getBytes(StandardCharsets.UTF_8));
        writeRawBytes(opensslCnf, "[default]\r\nssl_conf = ssl_sect\r\n".getBytes(StandardCharsets.UTF_8));

        // 2. #! script must still rewrite Termux shebang AND strip CRLF
        File binScript = new File(root, "bin/mytool");
        writeRawBytes(binScript, "#!/data/data/com.termux/files/usr/bin/bash -e\r\necho ok\r\n".getBytes(StandardCharsets.UTF_8));

        // 3. Files that MUST remain untouched byte-for-byte
        File elfBin = new File(root, "bin/elf_bin");
        byte[] elfBytes = new byte[] { 0x7f, 'E', 'L', 'F', 2, 1, 1, 0, '\r', '\n', 0x42, 0x00 };
        writeRawBytes(elfBin, elfBytes);

        File debFile = new File(root, "libexec/pkg/pkg.deb");
        byte[] debBytes = "!<arch>\r\ndebian-binary\r\n".getBytes(StandardCharsets.ISO_8859_1);
        writeRawBytes(debFile, debBytes);

        File soFile = new File(root, "etc/libfake.so");
        byte[] soBytes = new byte[] { 0x7f, 'E', 'L', 'F', '\r', '\n', 0, 1 };
        writeRawBytes(soFile, soBytes);

        File gzFile = new File(root, "etc/archive.tar.gz");
        byte[] gzBytes = new byte[] { 0x1f, (byte) 0x8b, 0x08, '\r', '\n', 0x00, 0x03 };
        writeRawBytes(gzFile, gzBytes);

        File pemFile = new File(root, "etc/tls/cert.pem");
        byte[] pemBytes = "-----BEGIN CERTIFICATE-----\r\nAAAA\r\n-----END CERTIFICATE-----\r\n".getBytes(StandardCharsets.UTF_8);
        writeRawBytes(pemFile, pemBytes);

        File tabsetFile = new File(root, "share/tabset/vt100");
        byte[] tabsetBytes = "vt100\r\ntabset\r\n".getBytes(StandardCharsets.UTF_8);
        writeRawBytes(tabsetFile, tabsetBytes);

        File varTxt = new File(root, "var/log/data.txt");
        byte[] varBytes = "line1\r\nline2\r\n".getBytes(StandardCharsets.UTF_8);
        writeRawBytes(varTxt, varBytes);

        TermuxShebangRewriter.rewrite(root, targetPrefix);

        assertEquals("PKG_ARCH=x86_64\nPKG_CHANNEL=stable\n", readText(repoConf), "repo.conf LF stripped");
        assertEquals("export PREFIX=\"$PREFIX\"\nexport PATH=\"$PREFIX/bin\"\n", readText(envSh), "00-env.sh LF stripped");
        assertEquals("die() {\n  exit 1\n}\n", readText(utilSh), "util.sh LF stripped");
        assertEquals("BEGIN {\n  FS=\"\\n\"\n}\n", readText(indexAwk), "index.awk LF stripped");
        assertEquals("[default]\nssl_conf = ssl_sect\n", readText(opensslCnf), "openssl.cnf LF stripped");
        assertEquals("#!" + targetPrefix + "/bin/bash -e\necho ok\n", readText(binScript), "shebang rewritten and LF stripped");

        assertTrue(Arrays.equals(elfBytes, readRawBytes(elfBin)), "ELF binary untouched");
        assertTrue(Arrays.equals(debBytes, readRawBytes(debFile)), ".deb untouched");
        assertTrue(Arrays.equals(soBytes, readRawBytes(soFile)), ".so untouched");
        assertTrue(Arrays.equals(gzBytes, readRawBytes(gzFile)), ".gz untouched");
        assertTrue(Arrays.equals(pemBytes, readRawBytes(pemFile)), ".pem untouched");
        assertTrue(Arrays.equals(tabsetBytes, readRawBytes(tabsetFile)), "share/tabset/vt100 untouched");
        assertTrue(Arrays.equals(varBytes, readRawBytes(varTxt)), "var/log/data.txt untouched");
    }

    private static void testEnvInstallSchedulerQuiescence() throws Exception {
        File filesDir = new File(workRoot, "s13/files");
        File assetsDir = new File(workRoot, "s13/assets");
        filesDir.mkdirs();

        // Write manifest asset matching EnvPaths.ASSET_MANIFEST and check SHA-256 bundleId computation
        File manifestAsset = new File(assetsDir, EnvPaths.ASSET_MANIFEST);
        byte[] manifestBytes = ("{\"schema\":1,\"bundleId\":\"inner\",\"seedPackages\":[]}\n").getBytes(StandardCharsets.UTF_8);
        writeRawBytes(manifestAsset, manifestBytes);
        Context ctx = new Context(filesDir, assetsDir, new Resources());
        String expectedBundleId = Sha256.of(manifestAsset);
        assertEquals(64, expectedBundleId.length(), "64-char SHA-256");
        assertEquals(expectedBundleId, EnvInstallScheduler.computeBundleId(ctx), "computeBundleId matches asset manifest SHA-256");

        // Ensure clean initial idle state
        EnvInstallScheduler.releaseRestartHold("");
        assertTrue(!EnvInstallScheduler.isInstallerActive(), "initially idle");
        assertEquals(0, EnvInstallScheduler.getActiveWorkers(), "0 active workers initially");

        // 1. Active work blocks quiescence without waiting or holding lock across work
        assertTrue(EnvInstallScheduler.tryBeginWork("scheduler", "installing-bootstrap"), "begin work succeeds");
        try {
            assertTrue(EnvInstallScheduler.isInstallerActive(), "installerActive true");
            assertEquals(1, EnvInstallScheduler.getActiveWorkers(), "activeWorkers == 1");
            JSONObject busyRes = EnvInstallScheduler.requestQuiescenceForRestart("one-click", 10000L);
            assertTrue(!busyRes.optBoolean("quiescent", true), "quiescent=false while activeWorkers>0");
            assertTrue(!busyRes.optBoolean("holdClaimed", true), "holdClaimed=false while activeWorkers>0");
            assertEquals(1, busyRes.optInt("activeWorkers", -1), "busy activeWorkers");
            assertEquals("scheduler", busyRes.optString("activeOwner"), "busy activeOwner");
            assertEquals("installing-bootstrap", busyRes.optString("currentStage"), "busy currentStage");
            assertEquals(EnvInstallScheduler.currentPid(), busyRes.optInt("pid", -1), "busy pid");
        } finally {
            EnvInstallScheduler.endWork();
        }
        assertTrue(!EnvInstallScheduler.isInstallerActive(), "installerActive false after endWork");
        assertEquals(0, EnvInstallScheduler.getActiveWorkers(), "activeWorkers == 0 after endWork");
        assertEquals("idle", EnvInstallScheduler.getCurrentStage(), "stage idle after endWork");

        // 2. Idle state grants quiescence + restartHold, blocking new work until released or expired
        JSONObject idleRes = EnvInstallScheduler.requestQuiescenceForRestart("one-click", 15000L);
        assertTrue(idleRes.optBoolean("quiescent", false), "quiescent=true when idle");
        assertTrue(idleRes.optBoolean("holdClaimed", false), "holdClaimed=true when idle");
        assertEquals("one-click", idleRes.optString("holdOwner"), "holdOwner matches");
        assertTrue(idleRes.optLong("holdExpiresAtMs", 0L) > System.currentTimeMillis(), "holdExpiresAtMs in future");
        assertEquals(0, idleRes.optInt("activeWorkers", -1), "idle activeWorkers == 0");
        assertEquals("idle", idleRes.optString("currentStage"), "idle currentStage");

        // New work blocked while hold active
        assertTrue(!EnvInstallScheduler.tryBeginWork("scheduler", "installing-bootstrap"),
                "tryBeginWork blocked while restartHold active");
        assertTrue(!EnvInstallScheduler.tryBeginWork("repairEnvironment", "repairing-env"),
                "repairEnvironment blocked while restartHold active");

        // Release via prepareRestartJson({"action":"release",...})
        JSONObject relRes = new JSONObject(EnvInstallScheduler.prepareRestartJson(
                "{\"action\":\"release\",\"owner\":\"one-click\"}"));
        assertTrue(relRes.optBoolean("ok", false), "release ok");
        assertTrue(relRes.optBoolean("released", false), "released=true");
        assertTrue(!relRes.optBoolean("holdClaimed", true), "holdClaimed=false after release");

        // Work succeeds again after release
        assertTrue(EnvInstallScheduler.tryBeginWork("repairEnvironment", "repairing-env"),
                "tryBeginWork succeeds after release");
        EnvInstallScheduler.endWork();

        // TTL clamping check [1000, 60000]
        long t0 = System.currentTimeMillis();
        JSONObject minClamped = EnvInstallScheduler.requestQuiescenceForRestart("ttl-test", 10L);
        long minDelta = minClamped.optLong("holdExpiresAtMs", 0L) - t0;
        assertTrue(minDelta >= 900L && minDelta <= 5000L, "TTL clamped to >= 1000ms: " + minDelta);
        EnvInstallScheduler.releaseRestartHold("ttl-test");
    }

    private static void testPrefixSandboxEnv() {
        File filesDir = new File(workRoot, "s14/files");
        File prefix = new File(filesDir, "usr");
        File expectedHome = new File(filesDir, "home");
        File expectedGradleHome = new File(expectedHome, ".gradle");
        File expectedTmp = new File(prefix, "tmp");

        Map<String, String> env = new LinkedHashMap<>();
        PrefixSandboxEnv.applySandboxEnv(env, filesDir, prefix);
        assertTrue(expectedHome.isDirectory(), "files/home created");
        assertTrue(expectedGradleHome.isDirectory(), "files/home/.gradle created");
        assertTrue(expectedTmp.isDirectory(), "prefix/tmp created");
        assertEquals(expectedHome.getAbsolutePath(), env.get("HOME"), "HOME=<files/home>");
        assertEquals(expectedTmp.getAbsolutePath(), env.get("TMPDIR"), "TMPDIR=<prefix/tmp>");
        assertEquals(expectedGradleHome.getAbsolutePath(), env.get("GRADLE_USER_HOME"), "GRADLE_USER_HOME");

        String userHomeFlag = "-Duser.home=" + expectedHome.getAbsolutePath();
        String tmpDirFlag = "-Djava.io.tmpdir=" + expectedTmp.getAbsolutePath();
        String jto = env.get("JAVA_TOOL_OPTIONS");
        assertTrue(jto != null && jto.contains(userHomeFlag) && jto.contains(tmpDirFlag),
                "JAVA_TOOL_OPTIONS has sandbox flags: " + jto);
        assertTrue(!jto.contains("/data/data/com.termux"), "no hardcoded termux path in JAVA_TOOL_OPTIONS");
        String gopts = env.get("GRADLE_OPTS");
        assertTrue(gopts != null && gopts.contains(userHomeFlag) && gopts.contains(tmpDirFlag),
                "GRADLE_OPTS has sandbox flags: " + gopts);

        // Preserve existing flags and avoid duplication across repeated calls
        Map<String, String> existingEnv = new LinkedHashMap<>();
        existingEnv.put("JAVA_TOOL_OPTIONS", "-Xmx512m -XX:+UseG1GC");
        existingEnv.put("GRADLE_OPTS", "-Dorg.gradle.daemon=false");
        PrefixSandboxEnv.applySandboxEnv(existingEnv, filesDir, prefix);
        String firstJto = existingEnv.get("JAVA_TOOL_OPTIONS");
        assertTrue(firstJto.contains("-Xmx512m") && firstJto.contains("-XX:+UseG1GC"),
                "preserved existing JAVA_TOOL_OPTIONS flags: " + firstJto);
        assertTrue(firstJto.contains(userHomeFlag) && firstJto.contains(tmpDirFlag),
                "appended sandbox flags: " + firstJto);
        PrefixSandboxEnv.applySandboxEnv(existingEnv, filesDir, prefix);
        assertEquals(firstJto, existingEnv.get("JAVA_TOOL_OPTIONS"), "idempotent JAVA_TOOL_OPTIONS without duplication");
        assertTrue(existingEnv.get("GRADLE_OPTS").contains("-Dorg.gradle.daemon=false"), "preserved GRADLE_OPTS");

        // Replace any inherited /data/data/com.termux JVM overrides
        String sanitized = PrefixSandboxEnv.mergeJvmFlags(
                "-Xmx256m -Duser.home=/data/data/com.termux/files/home -Djava.io.tmpdir=/data/data/com.termux/files/usr/tmp",
                expectedHome, expectedTmp);
        assertTrue(sanitized.contains("-Xmx256m"), "preserved -Xmx256m");
        assertTrue(!sanitized.contains("/data/data/com.termux"), "stripped termux path: " + sanitized);
        assertTrue(sanitized.contains(userHomeFlag) && sanitized.contains(tmpDirFlag), "replaced with sandbox flags");

        // applyJvmSandboxEnv keeps CoreEnvironment HOME=<files> & TMPDIR=<cache> intact
        Map<String, String> coreEnv = new LinkedHashMap<>();
        coreEnv.put("HOME", filesDir.getAbsolutePath());
        coreEnv.put("TMPDIR", new File(workRoot, "s14/cache").getAbsolutePath());
        PrefixSandboxEnv.applyJvmSandboxEnv(coreEnv, filesDir, prefix);
        assertEquals(filesDir.getAbsolutePath(), coreEnv.get("HOME"), "CoreEnvironment HOME preserved");
        assertEquals(expectedGradleHome.getAbsolutePath(), coreEnv.get("GRADLE_USER_HOME"), "CoreEnvironment GRADLE_USER_HOME");
        assertTrue(coreEnv.get("JAVA_TOOL_OPTIONS").contains(userHomeFlag), "CoreEnvironment JAVA_TOOL_OPTIONS");
    }

    private static void testToolProbePolicy() {
        ToolProbePolicy.Result missing = ToolProbePolicy.classify(false, -1, "");
        assertTrue(!missing.installed, "missing binary -> installed=false");
        assertEquals("", missing.version, "missing binary -> empty version");

        ToolProbePolicy.Result gradleFail = ToolProbePolicy.classify(
                true, 1, "Gradle could not start your build.\n> Could not initialize native services.");
        assertTrue(!gradleFail.installed, "non-zero exit MUST report installed=false");
        assertEquals("exit 1: Gradle could not start your build.", gradleFail.version,
                "non-zero exit surfaces exit code + first line");

        ToolProbePolicy.Result gradleFailWithNotice = ToolProbePolicy.classify(
                true, 1, "Picked up JAVA_TOOL_OPTIONS: -Duser.home=/x\nFAILURE: Build failed with an exception.\nGradle could not start your build.");
        assertTrue(!gradleFailWithNotice.installed, "non-zero exit with JAVA_TOOL_OPTIONS notice -> installed=false");
        assertTrue(gradleFailWithNotice.version.startsWith("exit 1: ")
                && !gradleFailWithNotice.version.contains("Picked up JAVA_TOOL_OPTIONS"),
                "ignores JAVA_TOOL_OPTIONS notice: " + gradleFailWithNotice.version);

        ToolProbePolicy.Result emptyFail = ToolProbePolicy.classify(true, 127, "");
        assertTrue(!emptyFail.installed, "empty non-zero -> installed=false");
        assertEquals("exit 127", emptyFail.version, "empty non-zero -> exit code");

        ToolProbePolicy.Result emptyOk = ToolProbePolicy.classify(true, 0, "   \n");
        assertTrue(!emptyOk.installed, "exit 0 with empty output -> installed=false");
        assertTrue(emptyOk.version.startsWith("exit 0"), "empty output reports exit 0");

        ToolProbePolicy.Result javaOk = ToolProbePolicy.classify(
                true, 0, "Picked up JAVA_TOOL_OPTIONS: -Duser.home=/x\nopenjdk version \"21.0.13.1\" 2026-11-17\nOpenJDK Runtime");
        assertTrue(javaOk.installed, "valid java -> installed=true");
        assertEquals("openjdk version \"21.0.13.1\" 2026-11-17", javaOk.version, "java version parsed past notice");

        ToolProbePolicy.Result gradleOk = ToolProbePolicy.classify(
                true, 0, "Picked up JAVA_TOOL_OPTIONS: -Duser.home=/x\n\n------------------------------------------------------------\nGradle 9.9.3\n------------------------------------------------------------\n");
        assertTrue(gradleOk.installed, "valid gradle -> installed=true");
        assertEquals("Gradle 9.9.3", gradleOk.version, "gradle version parsed past notice & banner");
    }

    private static void writeRawBytes(File file, byte[] data) throws IOException {
        File parent = file.getParentFile();
        if (parent != null && !parent.isDirectory()) {
            parent.mkdirs();
        }
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(data);
        }
    }

    private static byte[] readRawBytes(File file) throws IOException {
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[(int) file.length()];
            int off = 0;
            while (off < buf.length) {
                int r = in.read(buf, off, buf.length - off);
                if (r < 0) break;
                off += r;
            }
            return buf;
        }
    }

    // ---- Low-level test utilities ----

    private static void generateTestCertP12(File outFile, String password) throws Exception {
        String javaHome = System.getProperty("java.home");
        File keytool = new File(javaHome, "bin/keytool.exe");
        if (!keytool.isFile()) {
            keytool = new File(javaHome, "bin/keytool");
        }
        if (outFile.exists()) {
            outFile.delete();
        }
        ProcessBuilder pb = new ProcessBuilder(
                keytool.getAbsolutePath(),
                "-genkeypair",
                "-alias", "test",
                "-keyalg", "RSA",
                "-keysize", "2048",
                "-validity", "1",
                "-dname", "CN=127.0.0.1",
                "-storetype", "PKCS12",
                "-keystore", outFile.getAbsolutePath(),
                "-storepass", password,
                "-keypass", password);
        pb.redirectErrorStream(true);
        Process p = pb.start();
        byte[] output = new byte[4096];
        int n = p.getInputStream().read(output);
        int rc = p.waitFor();
        if (rc != 0) {
            throw new IOException("keytool failed rc=" + rc + ": "
                    + (n > 0 ? new String(output, 0, n, StandardCharsets.UTF_8) : ""));
        }
    }

    private static String readText(File f) throws IOException {
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[(int) f.length()];
            int off = 0;
            while (off < buf.length) {
                int r = in.read(buf, off, buf.length - off);
                if (r < 0) break;
                off += r;
            }
            return new String(buf, 0, off, StandardCharsets.UTF_8);
        }
    }

    private static void copyFile(File src, File dst) throws IOException {
        try (FileInputStream in = new FileInputStream(src);
             FileOutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
        }
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) {
                    deleteTree(c);
                }
            }
        }
        f.delete();
    }
}
