import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.ProxyInfo;
import android.net.Uri;

import com.agy.accounts.AccountManager;
import com.agy.accounts.AccountVault;
import com.agy.core.CoreRuntimeState;
import com.agy.net.HealingLogStore;
import com.agy.net.NetQuotaHealingManager;
import com.agy.net.SystemProxyResolver;
import com.agy.oauth.OAuthTokenStore;
import com.agy.runtime.RuntimePaths;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Pure-JVM Test Suite for Network & Quota Auto-Diagnostics and Self-Healing.
 */
public final class NetQuotaHealingTestSuite {

    private static int passed = 0;
    private static int failed = 0;
    private static File workRoot;

    public static void main(String[] args) throws Exception {
        String scratchArg = args.length > 0 ? args[0] : System.getProperty("java.io.tmpdir");
        workRoot = new File(scratchArg, "net_quota_healing_suite_" + System.currentTimeMillis());
        if (!workRoot.mkdirs() && !workRoot.isDirectory()) {
            throw new IOException("Cannot create test workRoot: " + workRoot);
        }
        System.out.println("=== Pure-JVM Net & Quota Self-Healing Test Suite ===");
        System.out.println("WorkRoot: " + workRoot.getAbsolutePath());

        try {
            runTest("NQH_T01_ProxyResolverPriorityEnvAndJavaProxy", NetQuotaHealingTestSuite::testProxyResolverPriorityAndEnv);
            runTest("NQH_T02_ProxyResolverConnectivityManagerAndVpn", NetQuotaHealingTestSuite::testProxyResolverConnectivityManagerAndVpn);
            runTest("NQH_T03_HealingLogStoreRedactionAndRotation", NetQuotaHealingTestSuite::testHealingLogStoreRedactionAndRotation);
            runTest("NQH_T04_DiagnosticsRootCauseAndSubscription403", NetQuotaHealingTestSuite::testDiagnosticsRootCauseAndSubscription403);
            runTest("NQH_T05_Level1ProxyRebindRestartsCoreOnDrift", NetQuotaHealingTestSuite::testLevel1ProxyRebind);
            runTest("NQH_T06_Level3PurgePreservesCredentialsPromptsAndPrefs", NetQuotaHealingTestSuite::testLevel3TargetedPurgePreservesProtected);
        } finally {
            deleteRecursively(workRoot);
        }

        System.out.println("SUMMARY: passed=" + passed + ", failed=" + failed);
        if (failed > 0) {
            System.exit(1);
        }
    }

    private static void testProxyResolverPriorityAndEnv() throws Exception {
        // ConnectivityManager takes priority over sysprops
        SystemProxyResolver.ProxySnapshot cmSnap = SystemProxyResolver.resolveFromInputs(
                "127.0.0.1", 7890, "http://127.0.0.1/pac.js",
                new String[]{"internal.corp", "*.local"},
                "10.0.0.2", "3128",
                "10.0.0.3", "8443",
                false);
        assertEquals("connectivity_manager", cmSnap.source, "CM source priority");
        assertEquals("http://127.0.0.1:7890", cmSnap.httpProxyUrl, "CM HTTP proxy URL");
        assertTrue(cmSnap.hasExplicitProxy(), "hasExplicitProxy true");
        assertTrue(cmSnap.noProxy.contains("127.0.0.1") && cmSnap.noProxy.contains("internal.corp"), "NO_PROXY merges exclusions");

        Proxy javaProxy = SystemProxyResolver.toJavaProxy(cmSnap);
        assertTrue(javaProxy != null && javaProxy.type() == Proxy.Type.HTTP, "Java HTTP proxy created");
        InetSocketAddress addr = (InetSocketAddress) javaProxy.address();
        assertEquals(7890, addr.getPort(), "Java proxy port");

        // Sysprop HTTPS takes priority over sysprop HTTP when CM is absent
        SystemProxyResolver.ProxySnapshot sysSnap = SystemProxyResolver.resolveFromInputs(
                "", 0, "", null,
                "192.168.1.5", "3128",
                "192.168.1.9", "8888",
                true);
        assertEquals("jvm_sysprop", sysSnap.source, "JVM sysprop fallback");
        assertEquals("http://192.168.1.9:8888", sysSnap.httpProxyUrl, "HTTPS sysprop wins");
        assertTrue(sysSnap.vpnActive, "VPN active preserved");

        // applyToProcessEnvironment sets and clears cleanly
        Map<String, String> env = new LinkedHashMap<>();
        SystemProxyResolver.applyToProcessEnvironment(env, cmSnap);
        assertEquals("http://127.0.0.1:7890", env.get("HTTP_PROXY"), "HTTP_PROXY injected");
        assertEquals("http://127.0.0.1:7890", env.get("https_proxy"), "https_proxy injected");
        assertTrue(env.get("NO_PROXY").contains("localhost"), "NO_PROXY injected");

        SystemProxyResolver.ProxySnapshot directSnap = SystemProxyResolver.resolveFromInputs(
                "", 0, "", null, "", "", "", "", false);
        assertTrue(!directSnap.hasExplicitProxy(), "Direct has no explicit proxy");
        assertEquals(Proxy.NO_PROXY, SystemProxyResolver.toJavaProxy(directSnap), "Direct returns Proxy.NO_PROXY");
        SystemProxyResolver.applyToProcessEnvironment(env, directSnap);
        assertTrue(!env.containsKey("HTTP_PROXY") && !env.containsKey("https_proxy"), "Proxy env vars cleared on direct");
    }

    private static void testProxyResolverConnectivityManagerAndVpn() throws Exception {
        File dir = new File(workRoot, "cm_test");
        dir.mkdirs();
        final ConnectivityManager fakeCm = new ConnectivityManager();
        Network net = new Network();
        LinkProperties lp = new LinkProperties(
                new ProxyInfo("127.0.0.1", 10809, Uri.parse("http://127.0.0.1/proxy.pac"), new String[]{"10.1.0.0/16"}),
                null);
        fakeCm.setActiveState(net, lp, new NetworkCapabilities(true), null);

        Context ctx = new Context(dir) {
            @Override
            public Object getSystemService(String name) {
                if (Context.CONNECTIVITY_SERVICE.equals(name)) {
                    return fakeCm;
                }
                return super.getSystemService(name);
            }
        };

        try {
            SystemProxyResolver.ProxySnapshot snap = SystemProxyResolver.refreshAndApplyJvm(ctx);
            assertEquals("127.0.0.1", snap.proxyHost, "Resolved host from CM");
            assertEquals(10809, snap.proxyPort, "Resolved port from CM");
            assertTrue(snap.vpnActive, "VPN capability detected");
            assertEquals("127.0.0.1", System.getProperty("http.proxyHost"), "JVM http.proxyHost applied");
            assertEquals("10809", System.getProperty("https.proxyPort"), "JVM https.proxyPort applied");
        } finally {
            System.clearProperty("http.proxyHost");
            System.clearProperty("http.proxyPort");
            System.clearProperty("https.proxyHost");
            System.clearProperty("https.proxyPort");
            System.clearProperty("http.nonProxyHosts");
        }
    }

    private static void testHealingLogStoreRedactionAndRotation() throws Exception {
        File logFile = new File(workRoot, "logs/healing_test.jsonl");
        HealingLogStore store = new HealingLogStore(logFile, 4096L);

        String secretLine = "Authorization: Bearer ya29.a0SecretAccessToken123456789 refresh=1//0gSecretRefreshTokenABCDEF";
        store.record("s1", "rpc_http_401", "L2", "silentRefresh", "OK", secretLine, null);

        String persisted = readText(logFile);
        assertTrue(!persisted.contains("ya29.a0SecretAccessToken"), "Access token redacted");
        assertTrue(!persisted.contains("1//0gSecretRefreshToken"), "Refresh token redacted");

        for (int i = 0; i < 60; i++) {
            JSONObject extra = new JSONObject();
            extra.put("durationMs", i);
            store.record("s_rot", "test", "L1", "proxyRebind", "OK",
                    "padding_detail_for_rotation_test_0123456789abcdef_" + i, extra);
        }

        File rotated = new File(logFile.getAbsolutePath() + ".1");
        assertTrue(rotated.isFile() && rotated.length() > 0, "Rotated .1 log created when exceeding maxBytes");

        JSONArray recent = store.readRecentEvents(5);
        assertEquals(5, recent.length(), "readRecentEvents respects limit");
        assertEquals("s_rot", recent.getJSONObject(0).optString("sessionId"), "Latest event returned first");
    }

    private static void testDiagnosticsRootCauseAndSubscription403() throws Exception {
        File filesDir = new File(workRoot, "diag_files");
        filesDir.mkdirs();
        Context ctx = new Context(filesDir);
        AccountManager am = new AccountManager(ctx);
        HealingLogStore logs = new HealingLogStore(ctx);

        // Prepare valid active OAuth token file so signed-in healthy checks pass
        writeText(OAuthTokenStore.tokenFile(ctx), "{\"token\":{\"access_token\":\"test\",\"refresh_token\":\"1//TEST\"}}");

        // Prepare corrupt transient cache file
        File appData = new File(new File(filesDir, RuntimePaths.GEMINI_DIR), RuntimePaths.APP_DATA_DIR_NAME);
        appData.mkdirs();
        File quotaCache = new File(appData, "quota-cache.json");
        writeText(quotaCache, "{corrupt_json_missing_brace");

        NetQuotaHealingManager corruptMgr = new NetQuotaHealingManager(
                ctx, am, am.getVault(), logs,
                (c, proxy, status, reason) -> {
                    JSONObject o = new JSONObject();
                    try {
                        o.put("coreReachable", true);
                        o.put("proxyReachable", true);
                        o.put("upstreamReachable", true);
                    } catch (Exception ignored) {}
                    return o;
                },
                (r, t) -> true);

        JSONObject corruptDiag = new JSONObject(corruptMgr.runDiagnosticsJson("{\"trigger\":\"cold_start\"}"));
        assertEquals("CACHE_CORRUPTED", corruptDiag.optString("rootCause"), "Corrupt JSON cache detected");
        assertTrue(!corruptDiag.optBoolean("healthy", true), "healthy=false on corruption");
        assertEquals(3, corruptDiag.optInt("recommendedStartLevel"), "Recommends L3 on corruption");

        // Remove corrupt file to verify healthy & #3501 checks
        quotaCache.delete();

        NetQuotaHealingManager subMgr = new NetQuotaHealingManager(
                ctx, am, am.getVault(), logs,
                (c, proxy, status, reason) -> {
                    JSONObject o = new JSONObject();
                    try {
                        o.put("coreReachable", true);
                        o.put("proxyReachable", true);
                        o.put("upstreamReachable", true);
                    } catch (Exception ignored) {}
                    return o;
                },
                (r, t) -> true);

        CoreRuntimeState.activeProxyFingerprint = SystemProxyResolver.resolve(ctx).fingerprint;

        JSONObject okDiag = new JSONObject(subMgr.runDiagnosticsJson("{\"trigger\":\"manual\"}"));
        assertEquals("OK", okDiag.optString("rootCause"), "Healthy root cause OK");
        assertTrue(okDiag.optBoolean("healthy", false), "healthy=true when all probes pass");

        // HTTP 403 SUBSCRIPTION_REQUIRED (#3501) classification
        JSONObject p403 = new JSONObject();
        p403.put("trigger", "rpc_http_403_subscription_required");
        p403.put("httpStatus", 403);
        p403.put("reason", "SUBSCRIPTION_REQUIRED (#3501) cloudaicompanion.googleapis.com");
        JSONObject diag403 = new JSONObject(subMgr.runDiagnosticsJson(p403.toString()));
        assertEquals("SUBSCRIPTION_REQUIRED_403", diag403.optString("rootCause"), "403 #3501 classified");
        assertEquals(4, diag403.optInt("recommendedStartLevel"), "403 #3501 requires non-mutating guidance");
        JSONObject blockedRefresh = new JSONObject(subMgr.healLevel2SilentRefreshJson(p403.toString()));
        assertTrue(!blockedRefresh.optBoolean("ok", true), "403 cannot trigger token refresh");
        assertTrue(diag403.getJSONObject("session").optBoolean("subscriptionRequired", false), "session.subscriptionRequired=true");

        // HTTP 500 wrapped PERMISSION_DENIED (code 403) (#3501) from RetrieveUserQuotaSummary
        JSONObject p500 = new JSONObject();
        p500.put("trigger", "rpc_http_403_subscription_required");
        p500.put("httpStatus", 500);
        p500.put("reason", "{\"code\":\"internal\",\"message\":\"internal: PERMISSION_DENIED (code 403): ... (#3501)\"}");
        JSONObject diag500 = new JSONObject(subMgr.runDiagnosticsJson(p500.toString()));
        assertEquals("SUBSCRIPTION_REQUIRED_403", diag500.optString("rootCause"), "HTTP 500 wrapping 403 #3501 classified");
        assertEquals(4, diag500.optInt("recommendedStartLevel"), "Wrapped 500 #3501 recommends L4");

        // Account-level UNSUPPORTED_LOCATION classification from GetAuthStatus
        JSONObject pLoc = new JSONObject();
        pLoc.put("trigger", "cold_start_signed_in");
        pLoc.put("httpStatus", 403);
        pLoc.put("reason", "SUBSCRIPTION_REQUIRED (#3501)");
        pLoc.put("accountIneligible", true);
        pLoc.put("authUiMessage", "Your current account is not eligible for Antigravity, because it is not currently available in your location.");
        JSONObject diagLoc = new JSONObject(subMgr.runDiagnosticsJson(pLoc.toString()));
        assertEquals("ACCOUNT_LOCATION_INELIGIBLE", diagLoc.optString("rootCause"), "UNSUPPORTED_LOCATION classified");
        assertEquals(4, diagLoc.optInt("recommendedStartLevel"), "UNSUPPORTED_LOCATION recommends L4 immediately");
        assertTrue(diagLoc.getJSONObject("session").optBoolean("accountLocationIneligible", false), "session.accountLocationIneligible=true");

        // Proxy isolation check
        final ConnectivityManager isolatedCm = new ConnectivityManager();
        isolatedCm.setActiveState(
                new Network(),
                new LinkProperties(new ProxyInfo("127.0.0.1", 7897), null),
                new NetworkCapabilities(false),
                null);
        Context proxyCtx = new Context(filesDir) {
            @Override
            public Object getSystemService(String name) {
                return Context.CONNECTIVITY_SERVICE.equals(name) ? isolatedCm : super.getSystemService(name);
            }
        };
        CoreRuntimeState.activeProxyFingerprint = "stale_direct_fp";
        NetQuotaHealingManager driftMgr = new NetQuotaHealingManager(
                proxyCtx, am, am.getVault(), logs,
                (c, proxy, status, reason) -> {
                    JSONObject o = new JSONObject();
                    try {
                        o.put("coreReachable", true);
                        o.put("proxyReachable", true);
                        o.put("upstreamReachable", false);
                    } catch (Exception ignored) {}
                    return o;
                },
                (r, t) -> true);
        JSONObject driftDiag = new JSONObject(driftMgr.runDiagnosticsJson("{\"trigger\":\"rpc_timeout\"}"));
        assertEquals("PROXY_DRIFT", driftDiag.optString("rootCause"), "Proxy drift classified");
        assertEquals(1, driftDiag.optInt("recommendedStartLevel"), "Proxy drift starts at L1");
        CoreRuntimeState.activeProxyFingerprint = "";
    }

    private static void testLevel1ProxyRebind() throws Exception {
        File filesDir = new File(workRoot, "l1_files");
        filesDir.mkdirs();
        final ConnectivityManager cm = new ConnectivityManager();
        cm.setActiveState(
                new Network(),
                new LinkProperties(new ProxyInfo("127.0.0.1", 9091), null),
                new NetworkCapabilities(true),
                null);
        Context ctx = new Context(filesDir) {
            @Override
            public Object getSystemService(String name) {
                return Context.CONNECTIVITY_SERVICE.equals(name) ? cm : super.getSystemService(name);
            }
        };
        AccountManager am = new AccountManager(ctx);
        HealingLogStore logs = new HealingLogStore(ctx);
        CoreRuntimeState.activeProxyFingerprint = "old_fp";
        CoreRuntimeState.forceConnectionCloseOnce = false;
        AtomicInteger restarts = new AtomicInteger(0);

        NetQuotaHealingManager mgr = new NetQuotaHealingManager(
                ctx, am, am.getVault(), logs,
                (c, proxy, status, reason) -> {
                    JSONObject o = new JSONObject();
                    try {
                        o.put("coreReachable", true);
                        o.put("proxyReachable", true);
                        o.put("upstreamReachable", true);
                    } catch (Exception ignored) {}
                    return o;
                },
                (r, t) -> {
                    restarts.incrementAndGet();
                    if (r != null) r.run();
                    return true;
                });

        try {
            JSONObject l1 = new JSONObject(mgr.healLevel1ProxyRebindJson("{\"trigger\":\"rpc_network_error\"}"));
            assertTrue(l1.optBoolean("ok", false), "L1 succeeds");
            assertEquals(1, restarts.get(), "Core restarted when proxy drifted");
            assertTrue(l1.optBoolean("proxyChanged", false), "proxyChanged=true");
            assertTrue(CoreRuntimeState.forceConnectionCloseOnce, "forceConnectionCloseOnce set");
            assertTrue(!"old_fp".equals(CoreRuntimeState.activeProxyFingerprint), "activeProxyFingerprint updated");
        } finally {
            CoreRuntimeState.activeProxyFingerprint = "";
            CoreRuntimeState.forceConnectionCloseOnce = false;
            System.clearProperty("http.proxyHost");
            System.clearProperty("http.proxyPort");
            System.clearProperty("https.proxyHost");
            System.clearProperty("https.proxyPort");
            System.clearProperty("http.nonProxyHosts");
        }
    }

    private static void testLevel3TargetedPurgePreservesProtected() throws Exception {
        File filesDir = new File(workRoot, "l3_files");
        File gemini = new File(filesDir, RuntimePaths.GEMINI_DIR);
        File appData = new File(gemini, RuntimePaths.APP_DATA_DIR_NAME);
        File agyAccounts = new File(gemini, "agy-accounts");
        File configDir = new File(gemini, "config");
        appData.mkdirs();
        agyAccounts.mkdirs();
        configDir.mkdirs();

        // Protected credential & preference files that MUST survive L3 purge intact
        Context pathCtx = new Context(filesDir);
        File vaultEnc = new File(agyAccounts, "accounts.vault.enc");
        File summaryJson = new File(agyAccounts, "accounts-summary.json");
        File standaloneToken = OAuthTokenStore.tokenFile(pathCtx);
        File sysPrompts = new File(configDir, "system-prompts.json");
        File uiSettings = new File(configDir, "settings.json");

        writeText(vaultEnc, "ENCRYPTED_VAULT_KEEP");
        writeText(summaryJson, "{\"accounts\":[{\"id\":\"a1\"}]}");
        writeText(standaloneToken, "{\"refresh_token\":\"1//KEEP_ME\"}");
        writeText(sysPrompts, "{\"prompts\":[{\"id\":\"p1\",\"text\":\"keep\"}]}");
        writeText(uiSettings, "{\"theme\":\"dark\",\"lang\":\"zh-TW\"}");

        // Transient quota/model/route cache files that SHOULD be purged
        File quotaCache = new File(appData, "quota-cache.json");
        File modelCache = new File(appData, "model-configs-cache.json");
        File routeCache = new File(appData, "endpoint-route-cache.json");
        File sessionCache = new File(appData, "network-session-cache.json");

        writeText(quotaCache, "{\"stale\":true}");
        writeText(modelCache, "{\"models\":[]}");
        writeText(routeCache, "{\"endpoint\":\"old\"}");
        writeText(sessionCache, "{\"session\":\"bad\"}");

        Context ctx = new Context(filesDir);
        AccountManager am = new AccountManager(ctx);
        HealingLogStore logs = new HealingLogStore(ctx);

        NetQuotaHealingManager mgr = new NetQuotaHealingManager(
                ctx, am, am.getVault(), logs,
                (c, proxy, status, reason) -> {
                    JSONObject o = new JSONObject();
                    try {
                        o.put("coreReachable", true);
                        o.put("proxyReachable", true);
                        o.put("upstreamReachable", true);
                    } catch (Exception ignored) {}
                    return o;
                },
                (r, t) -> true);

        JSONObject l3 = new JSONObject(mgr.healLevel3TargetedCachePurgeJson("{\"trigger\":\"rpc_http_404\"}"));
        assertTrue(l3.optBoolean("ok", false), "L3 succeeds");
        assertTrue(l3.optInt("purgedCount") >= 4, "All 4 transient cache files purged");
        assertTrue(!quotaCache.exists(), "quota-cache.json purged");
        assertTrue(!modelCache.exists(), "model-configs-cache.json purged");
        assertTrue(!routeCache.exists(), "endpoint-route-cache.json purged");
        assertTrue(!sessionCache.exists(), "network-session-cache.json purged");

        assertEquals("ENCRYPTED_VAULT_KEEP", readText(vaultEnc), "accounts.vault.enc preserved");
        assertEquals("{\"accounts\":[{\"id\":\"a1\"}]}", readText(summaryJson), "accounts-summary.json preserved");
        assertEquals("{\"refresh_token\":\"1//KEEP_ME\"}", readText(standaloneToken), "jetski-standalone-oauth-token preserved");
        assertEquals("{\"prompts\":[{\"id\":\"p1\",\"text\":\"keep\"}]}", readText(sysPrompts), "system-prompts.json preserved");
        assertEquals("{\"theme\":\"dark\",\"lang\":\"zh-TW\"}", readText(uiSettings), "settings.json preserved");
    }

    private interface ThrowingRunnable {
        void run() throws Exception;
    }

    private static void runTest(String name, ThrowingRunnable r) {
        try {
            r.run();
            passed++;
            System.out.println("[PASS] " + name);
        } catch (Throwable t) {
            failed++;
            System.err.println("[FAIL] " + name + ": " + t.getMessage());
            t.printStackTrace(System.err);
        }
    }

    private static void assertTrue(boolean cond, String msg) {
        if (!cond) {
            throw new AssertionError("Assertion failed: " + msg);
        }
    }

    private static void assertEquals(Object expected, Object actual, String msg) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError("Assertion failed (" + msg + "): expected=<" + expected + "> actual=<" + actual + ">");
        }
    }

    private static void writeText(File f, String content) throws IOException {
        if (f.getParentFile() != null) f.getParentFile().mkdirs();
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(content.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static String readText(File f) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) >= 0) {
                out.write(buf, 0, n);
            }
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void deleteRecursively(File f) {
        if (f == null || !f.exists()) return;
        File[] children = f.listFiles();
        if (children != null) {
            for (File c : children) deleteRecursively(c);
        }
        f.delete();
    }
}
