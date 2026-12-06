package com.agy.net;

import android.content.Context;
import android.util.Log;

import com.agy.accounts.AccountManager;
import com.agy.accounts.AccountVault;
import com.agy.core.CoreReadyProbe;
import com.agy.core.CoreRuntimeState;
import com.agy.core.CoreServerService;
import com.agy.oauth.OAuthConstants;
import com.agy.oauth.OAuthTokenStore;
import com.agy.runtime.NetworkConfigWriter;
import com.agy.runtime.RuntimePaths;
import com.agy.util.SensitiveDataRedactor;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Native companion for the Auto-Diagnostics & Self-Healing Module:
 * <ul>
 *   <li>Detection: proxy/VPN drift &amp; reachability, core health probe, OAuth/entitlement status, cache integrity.</li>
 *   <li>Level 1: Proxy rebind (inject env/JVM proxy, rewrite DNS, force connection rebuild, restart core if needed).</li>
 *   <li>Level 2: Silent token refresh + transient endpoint/route cache reset.</li>
 *   <li>Level 3: Targeted quota/model/network cache purge while strictly preserving user credentials &amp; prefs.</li>
 *   <li>Level 4: User-initiated relogin reset and structured audit log retrieval.</li>
 * </ul>
 */
public final class NetQuotaHealingManager {

    private static final String TAG = "NetQuotaHealer";
    private static final String UPSTREAM_HOST = "oauth2.googleapis.com";
    private static final int UPSTREAM_PORT = 443;
    private static final int TCP_PROBE_TIMEOUT_MS = 2500;
    private static final long CORE_RESTART_TIMEOUT_MS = 30000L;

    /** Exact files that Level 2 / Level 3 cache purge MUST NEVER delete or overwrite. */
    public static final Set<String> PROTECTED_FILES = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
            "accounts.vault.enc",
            "accounts-summary.json",
            "accounts.json",
            "jetski-standalone-oauth-token",
            "system-prompts.json",
            "system-prompts-history.json",
            "pro-workspaces.json",
            "agy_usage_index.db",
            "agy_usage_index.db-wal",
            "agy_usage_index.db-shm",
            "env-install-status.json"
    )));

    /** Hook interface enabling deterministic unit tests without live network or daemon. */
    public interface NetworkProbeRunner {
        JSONObject probe(Context context, SystemProxyResolver.ProxySnapshot proxy, int rpcStatus, String reason);
    }

    /** Hook interface for restarting the embedded core process safely. */
    public interface CoreRestarter {
        boolean restartCore(Runnable beforeRelaunch, long timeoutMs);
    }

    private final Context appContext;
    private final AccountManager accountManager;
    private final AccountVault vault;
    private final HealingLogStore logStore;
    private final NetworkProbeRunner probeRunner;
    private final CoreRestarter coreRestarter;

    public NetQuotaHealingManager(Context context, AccountManager accountManager) {
        this(context, accountManager, null, new HealingLogStore(context), null, null);
    }

    public NetQuotaHealingManager(
            Context context,
            AccountManager accountManager,
            AccountVault vault,
            HealingLogStore logStore,
            NetworkProbeRunner probeRunner,
            CoreRestarter coreRestarter) {
        this.appContext = context.getApplicationContext();
        this.accountManager = accountManager != null ? accountManager : new AccountManager(this.appContext);
        this.vault = vault != null ? vault : this.accountManager.getVault();
        this.logStore = logStore != null ? logStore : new HealingLogStore(this.appContext);
        this.probeRunner = probeRunner != null ? probeRunner : new DefaultNetworkProbeRunner();
        this.coreRestarter = coreRestarter != null ? coreRestarter : new DefaultCoreRestarter();
    }

    public HealingLogStore getLogStore() {
        return logStore;
    }

    /** Detection: runs network/proxy, entitlement/session, and local cache integrity checks. */
    public String runDiagnosticsJson(String payloadJson) {
        long t0 = System.currentTimeMillis();
        JSONObject payload = parsePayload(payloadJson);
        String sessionId = nonEmptyOr(payload.optString("sessionId", ""), newSessionId());
        String trigger = nonEmptyOr(payload.optString("trigger", ""), "manual");
        int rpcStatus = payload.optInt("httpStatus", 0);
        String rpcReason = payload.optString("reason", "");
        boolean accountIneligible = payload.optBoolean("accountIneligible", false);
        String authUiMessage = payload.optString("authUiMessage", "");

        try {
            SystemProxyResolver.ProxySnapshot proxy = SystemProxyResolver.resolve(appContext);
            String coreProxyFp = CoreRuntimeState.activeProxyFingerprint != null
                    ? CoreRuntimeState.activeProxyFingerprint : "";
            boolean proxyDrift = !coreProxyFp.isEmpty() && !coreProxyFp.equals(proxy.fingerprint);

            JSONObject netProbe = probeRunner.probe(appContext, proxy, rpcStatus, rpcReason);
            JSONObject sessionDiag = inspectSessionEntitlement(rpcStatus, rpcReason, accountIneligible, authUiMessage);
            JSONObject cacheDiag = inspectLocalCacheIntegrity();

            boolean coreReachable = netProbe.optBoolean("coreReachable", false);
            boolean proxyReachable = netProbe.optBoolean("proxyReachable", true);
            boolean upstreamReachable = netProbe.optBoolean("upstreamReachable", false);
            boolean proxyIsolation = proxy.hasExplicitProxy() && !upstreamReachable;

            String rootCause = classifyRootCause(
                    rpcStatus, rpcReason, accountIneligible, authUiMessage, proxy, proxyDrift,
                    proxyReachable, coreReachable, upstreamReachable,
                    sessionDiag, cacheDiag);
            int recommendedLevel = recommendedLevelFor(rootCause, payload.optInt("consecutiveFailures", 0));

            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("sessionId", sessionId);
            resp.put("trigger", trigger);
            resp.put("rootCause", rootCause);
            resp.put("healthy", "OK".equals(rootCause));
            resp.put("recommendedStartLevel", recommendedLevel);
            resp.put("proxy", proxy.toJson());
            resp.put("coreProxyFingerprint", coreProxyFp);
            resp.put("proxyDrift", proxyDrift);
            resp.put("proxyIsolation", proxyIsolation);
            resp.put("network", netProbe);
            resp.put("session", sessionDiag);
            resp.put("cache", cacheDiag);
            resp.put("durationMs", Math.max(0L, System.currentTimeMillis() - t0));

            JSONObject extra = new JSONObject();
            extra.put("httpStatus", rpcStatus);
            extra.put("durationMs", resp.optLong("durationMs"));
            extra.put("proxyFingerprint", proxy.fingerprint);
            extra.put("rootCause", rootCause);
            logStore.record(sessionId, trigger, "DETECT", "runDiagnostics", "OK",
                    "rootCause=" + rootCause + " recommended=L" + recommendedLevel
                            + " proxySrc=" + proxy.source + " upstream=" + upstreamReachable,
                    extra);
            return resp.toString();
        } catch (Throwable t) {
            logError(sessionId, trigger, "DETECT", "runDiagnostics", t);
            return errorJson("Diagnostics failed: " + safeMsg(t), sessionId);
        }
    }

    /** Level 1: Re-resolve system proxy & VPN, apply JVM + child env, rebuild connections, restart core if needed. */
    public String healLevel1ProxyRebindJson(String payloadJson) {
        long t0 = System.currentTimeMillis();
        JSONObject payload = parsePayload(payloadJson);
        String sessionId = nonEmptyOr(payload.optString("sessionId", ""), newSessionId());
        String trigger = nonEmptyOr(payload.optString("trigger", ""), "l1");
        boolean forceRestart = payload.optBoolean("forceCoreRestart", false);

        try {
            String prevFp = CoreRuntimeState.activeProxyFingerprint != null
                    ? CoreRuntimeState.activeProxyFingerprint : "";
            SystemProxyResolver.ProxySnapshot snap = SystemProxyResolver.refreshAndApplyJvm(appContext);
            NetworkConfigWriter.write(appContext);
            CoreRuntimeState.forceConnectionCloseOnce = true;

            boolean fpChanged = !prevFp.equals(snap.fingerprint);
            JSONObject preProbe = probeRunner.probe(appContext, snap, 0, "l1_pre");
            boolean needRestart = forceRestart || fpChanged || !preProbe.optBoolean("coreReachable", true);
            boolean coreRestarted = false;
            boolean coreReadyAfter = preProbe.optBoolean("coreReachable", false);

            if (needRestart) {
                coreRestarted = coreRestarter.restartCore(null, CORE_RESTART_TIMEOUT_MS);
                if (!coreRestarted) {
                    JSONObject deferred = new JSONObject();
                    deferred.put("ok", false); deferred.put("deferred", true);
                    deferred.put("reason", "core_restart_not_completed");
                    deferred.put("coreRestarted", false); deferred.put("sessionId", sessionId);
                    return deferred.toString();
                }
                if (coreRestarted) {
                    CoreRuntimeState.activeProxyFingerprint = snap.fingerprint;
                }
                JSONObject postProbe = probeRunner.probe(appContext, snap, 0, "l1_post");
                coreReadyAfter = postProbe.optBoolean("coreReachable", coreRestarted);
            }
            if (coreReadyAfter && (CoreRuntimeState.activeProxyFingerprint == null
                    || CoreRuntimeState.activeProxyFingerprint.isEmpty())) {
                CoreRuntimeState.activeProxyFingerprint = snap.fingerprint;
            }

            long dur = Math.max(0L, System.currentTimeMillis() - t0);
            JSONObject resp = new JSONObject();
            resp.put("ok", coreReadyAfter);
            resp.put("level", 1);
            resp.put("sessionId", sessionId);
            resp.put("proxy", snap.toJson());
            resp.put("proxyChanged", fpChanged);
            resp.put("coreRestarted", coreRestarted);
            resp.put("coreReady", coreReadyAfter);
            resp.put("durationMs", dur);

            JSONObject extra = new JSONObject();
            extra.put("durationMs", dur);
            extra.put("proxyFingerprint", snap.fingerprint);
            extra.put("coreRestarted", coreRestarted);
            logStore.record(sessionId, trigger, "L1", "proxyRebind",
                    coreReadyAfter ? "OK" : "FAIL",
                    "source=" + snap.source + " explicit=" + snap.hasExplicitProxy()
                            + " fpChanged=" + fpChanged + " restarted=" + coreRestarted,
                    extra);
            return resp.toString();
        } catch (Throwable t) {
            logError(sessionId, trigger, "L1", "proxyRebind", t);
            return errorJson("Level 1 proxy rebind failed: " + safeMsg(t), sessionId);
        }
    }

    /** Level 2: Silent token refresh + clear transient endpoint/project-route caches + reload core session. */
    public String healLevel2SilentRefreshJson(String payloadJson) {
        long t0 = System.currentTimeMillis();
        JSONObject payload = parsePayload(payloadJson);
        String sessionId = nonEmptyOr(payload.optString("sessionId", ""), newSessionId());
        String trigger = nonEmptyOr(payload.optString("trigger", ""), "l2");

        if (payload.optInt("httpStatus", 0) == 403) {
            return errorJson("Product permission denial does not authorize token refresh", sessionId);
        }

        try {
            SystemProxyResolver.ProxySnapshot snap = SystemProxyResolver.refreshAndApplyJvm(appContext);
            CoreRuntimeState.forceConnectionCloseOnce = true;

            JSONObject refreshRes = accountManager.refreshActiveAccountSilent();
            boolean tokenRefreshed = refreshRes != null && refreshRes.optBoolean("ok", false);

            List<String> routePurged = new ArrayList<>();
            long bytesPurged = purgeRouteCachesOnly(routePurged);

            boolean coreRestarted = coreRestarter.restartCore(null, CORE_RESTART_TIMEOUT_MS);
            JSONObject postProbe = probeRunner.probe(appContext, snap, 0, "l2_post");
            boolean coreReady = postProbe.optBoolean("coreReachable", coreRestarted);

            long dur = Math.max(0L, System.currentTimeMillis() - t0);
            boolean ok = tokenRefreshed && coreReady;

            JSONObject resp = new JSONObject();
            resp.put("ok", ok);
            resp.put("level", 2);
            resp.put("sessionId", sessionId);
            resp.put("tokenRefreshed", tokenRefreshed);
            resp.put("endpointReset", true);
            resp.put("purgedRouteFiles", new JSONArray(routePurged));
            resp.put("purgedBytes", bytesPurged);
            resp.put("coreRestarted", coreRestarted);
            resp.put("coreReady", coreReady);
            if (!tokenRefreshed && refreshRes != null) {
                resp.put("refreshError", refreshRes.optString("error", "Silent refresh failed"));
            }
            resp.put("durationMs", dur);

            JSONObject extra = new JSONObject();
            extra.put("durationMs", dur);
            extra.put("proxyFingerprint", snap.fingerprint);
            extra.put("tokenRefreshed", tokenRefreshed);
            extra.put("endpointReset", true);
            extra.put("coreRestarted", coreRestarted);
            extra.put("purgedCount", routePurged.size());
            extra.put("purgedBytes", bytesPurged);
            logStore.record(sessionId, trigger, "L2", "silentRefresh",
                    ok ? "OK" : "FAIL",
                    "tokenRefreshed=" + tokenRefreshed + " routeFilesPurged=" + routePurged.size()
                            + " coreReady=" + coreReady,
                    extra);
            return resp.toString();
        } catch (Throwable t) {
            logError(sessionId, trigger, "L2", "silentRefresh", t);
            return errorJson("Level 2 silent refresh failed: " + safeMsg(t), sessionId);
        }
    }

    /**
     * Level 3: Purges transient quota/model/session caches while strictly preserving
     * user credentials ({@code accounts.vault.enc}, {@code jetski-standalone-oauth-token}),
     * system prompts ({@code system-prompts.json}), workspaces, and personal preferences.
     */
    public String healLevel3TargetedCachePurgeJson(String payloadJson) {
        long t0 = System.currentTimeMillis();
        JSONObject payload = parsePayload(payloadJson);
        String sessionId = nonEmptyOr(payload.optString("sessionId", ""), newSessionId());
        String trigger = nonEmptyOr(payload.optString("trigger", ""), "l3");

        try {
            List<String> purgedFiles = new ArrayList<>();
            long purgedBytes = purgeTargetedCaches(purgedFiles);
            int clearedVaultQuotas = vault != null ? vault.clearCachedQuotasOnly() : 0;

            SystemProxyResolver.ProxySnapshot snap = SystemProxyResolver.refreshAndApplyJvm(appContext);
            NetworkConfigWriter.write(appContext);
            CoreRuntimeState.forceConnectionCloseOnce = true;

            boolean coreRestarted = coreRestarter.restartCore(null, CORE_RESTART_TIMEOUT_MS);
            JSONObject postProbe = probeRunner.probe(appContext, snap, 0, "l3_post");
            boolean coreReady = postProbe.optBoolean("coreReachable", coreRestarted);
            int preservedCount = countExistingProtectedFiles();

            long dur = Math.max(0L, System.currentTimeMillis() - t0);
            JSONObject resp = new JSONObject();
            resp.put("ok", coreReady);
            resp.put("level", 3);
            resp.put("sessionId", sessionId);
            resp.put("purgedFiles", new JSONArray(purgedFiles));
            resp.put("purgedCount", purgedFiles.size());
            resp.put("purgedBytes", purgedBytes);
            resp.put("clearedVaultQuotas", clearedVaultQuotas);
            resp.put("preservedProtectedCount", preservedCount);
            resp.put("coreRestarted", coreRestarted);
            resp.put("coreReady", coreReady);
            resp.put("durationMs", dur);

            JSONObject extra = new JSONObject();
            extra.put("durationMs", dur);
            extra.put("proxyFingerprint", snap.fingerprint);
            extra.put("coreRestarted", coreRestarted);
            extra.put("purgedCount", purgedFiles.size());
            extra.put("purgedBytes", purgedBytes);
            extra.put("preservedCount", preservedCount);
            logStore.record(sessionId, trigger, "L3", "targetedCachePurge",
                    coreReady ? "OK" : "FAIL",
                    "purged=" + purgedFiles.size() + " files (" + purgedBytes + "B), clearedVaultQuotas="
                            + clearedVaultQuotas + ", preservedProtected=" + preservedCount,
                    extra);
            return resp.toString();
        } catch (Throwable t) {
            logError(sessionId, trigger, "L3", "targetedCachePurge", t);
            return errorJson("Level 3 cache purge failed: " + safeMsg(t), sessionId);
        }
    }

    /** Level 4 explicit action: initiates fresh OAuth sign-in without erasing existing vault records. */
    public String resetSessionForReloginJson(String payloadJson) {
        JSONObject payload = parsePayload(payloadJson);
        String sessionId = nonEmptyOr(payload.optString("sessionId", ""), newSessionId());
        String trigger = nonEmptyOr(payload.optString("trigger", ""), "l4_user_click");
        try {
            JSONObject oauthPayload = new JSONObject();
            oauthPayload.put("switchAfter", true);
            String res = accountManager.startOAuthLoginJson(oauthPayload.toString());
            JSONObject parsed = new JSONObject(res);
            logStore.record(sessionId, trigger, "L4", "resetSessionForRelogin",
                    parsed.optBoolean("ok", false) ? "OK" : "FAIL",
                    "user initiated OAuth re-login", null);
            return res;
        } catch (Throwable t) {
            logError(sessionId, trigger, "L4", "resetSessionForRelogin", t);
            return errorJson("Failed to start re-login: " + safeMsg(t), sessionId);
        }
    }

    public String getHealingLogsJson(int limit) {
        try {
            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("events", logStore.readRecentEvents(limit));
            resp.put("activeProxy", SystemProxyResolver.getCached().toJson());
            resp.put("coreProxyFingerprint", CoreRuntimeState.activeProxyFingerprint != null
                    ? CoreRuntimeState.activeProxyFingerprint : "");
            return resp.toString();
        } catch (Throwable t) {
            return errorJson("Failed to read healing logs: " + safeMsg(t), "");
        }
    }

    private JSONObject inspectSessionEntitlement(
            int rpcStatus, String rpcReason, boolean accountIneligible, String authUiMessage) {
        JSONObject session = new JSONObject();
        try {
            boolean tokenFilePresent = OAuthTokenStore.hasToken(appContext);
            AccountVault.HealthSummary vs = vault != null
                    ? vault.getActiveAccountSummaryForHealth()
                    : new AccountVault.HealthSummary();
            long now = System.currentTimeMillis();
            boolean tokenExpired = vs.expiryMs > 0L && vs.expiryMs <= now;
            boolean expiringSoon = vs.expiryMs > 0L && (vs.expiryMs - now) < 300_000L;

            session.put("tokenFilePresent", tokenFilePresent);
            session.put("hasActiveAccount", vs.hasActiveAccount);
            session.put("hasRefreshToken", vs.hasRefreshToken);
            session.put("vaultLockedError", vs.vaultLockedError);
            session.put("authMethod", vs.authMethod != null ? vs.authMethod : "");
            session.put("oauthClientKey", vs.oauthClientKey != null ? vs.oauthClientKey : "");
            session.put("tokenExpired", tokenExpired);
            session.put("expiringSoon", expiringSoon);
            session.put("httpStatus", rpcStatus);
            session.put("accountLocationIneligible",
                    isAccountLocationIneligible(accountIneligible, authUiMessage, rpcReason));
            if (authUiMessage != null && !authUiMessage.isEmpty()) {
                session.put("authUiMessage", authUiMessage);
            }
            session.put("subscriptionRequired", isSubscriptionRequired(rpcStatus, rpcReason));
            session.put("regionOrEndpointMismatch", rpcStatus == 403 || rpcStatus == 404
                    || (rpcReason != null && rpcReason.toLowerCase(Locale.US).contains("not_found")));
        } catch (Exception ignored) {
        }
        return session;
    }

    private JSONObject inspectLocalCacheIntegrity() {
        JSONObject cache = new JSONObject();
        List<String> corrupt = new ArrayList<>();
        try {
            File filesDir = appContext.getFilesDir();
            if (filesDir != null) {
                File gemini = new File(filesDir, RuntimePaths.GEMINI_DIR);
                File appData = new File(gemini, RuntimePaths.APP_DATA_DIR_NAME);
                checkJsonFileIfPresent(new File(new File(gemini, "agy-accounts"), "accounts-summary.json"),
                        "accounts-summary.json", corrupt);
                checkJsonFileIfPresent(new File(new File(gemini, "config"), "system-prompts.json"),
                        "system-prompts.json", corrupt);
                checkDirTransientJson(appData, corrupt);
                checkSqliteHeaderIfPresent(new File(gemini, "usage/agy_usage_index.db"), corrupt);
            }
            cache.put("corruptFiles", new JSONArray(corrupt));
            cache.put("healthy", corrupt.isEmpty());
        } catch (Exception e) {
            try {
                cache.put("healthy", false);
                cache.put("error", safeMsg(e));
            } catch (Exception ignored) {
            }
        }
        return cache;
    }

    private static void checkDirTransientJson(File dir, List<String> corrupt) {
        if (dir == null || !dir.isDirectory()) {
            return;
        }
        File[] list = dir.listFiles();
        if (list == null) {
            return;
        }
        for (File f : list) {
            if (f != null && f.isFile() && isTransientCacheFilename(f.getName())
                    && f.getName().endsWith(".json")) {
                checkJsonFileIfPresent(f, f.getName(), corrupt);
            }
        }
    }

    private static void checkJsonFileIfPresent(File file, String label, List<String> corrupt) {
        if (file == null || !file.isFile()) {
            return;
        }
        if (file.length() == 0L) {
            corrupt.add(label + ":empty");
            return;
        }
        if (file.length() > 4L * 1024L * 1024L) {
            return;
        }
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[(int) file.length()];
            int off = 0;
            while (off < buf.length) {
                int r = in.read(buf, off, buf.length - off);
                if (r < 0) break;
                off += r;
            }
            String txt = new String(buf, 0, off, StandardCharsets.UTF_8).trim();
            if (txt.startsWith("{")) {
                new JSONObject(txt);
            } else if (txt.startsWith("[")) {
                new JSONArray(txt);
            } else {
                corrupt.add(label + ":not_json");
            }
        } catch (Exception e) {
            corrupt.add(label + ":invalid_json");
        }
    }

    private static void checkSqliteHeaderIfPresent(File db, List<String> corrupt) {
        if (db == null || !db.isFile()) {
            return;
        }
        if (db.length() == 0L) {
            return;
        }
        if (db.length() < 16L) {
            corrupt.add(db.getName() + ":truncated");
            return;
        }
        try (FileInputStream in = new FileInputStream(db)) {
            byte[] hdr = new byte[15];
            int r = in.read(hdr);
            String sig = r == 15 ? new String(hdr, StandardCharsets.US_ASCII) : "";
            if (!"SQLite format 3".equals(sig)) {
                corrupt.add(db.getName() + ":bad_header");
            }
        } catch (Exception e) {
            corrupt.add(db.getName() + ":unreadable");
        }
    }

    private static String classifyRootCause(
            int rpcStatus,
            String rpcReason,
            boolean accountIneligible,
            String authUiMessage,
            SystemProxyResolver.ProxySnapshot proxy,
            boolean proxyDrift,
            boolean proxyReachable,
            boolean coreReachable,
            boolean upstreamReachable,
            JSONObject sessionDiag,
            JSONObject cacheDiag) {
        if (!cacheDiag.optBoolean("healthy", true)) {
            return "CACHE_CORRUPTED";
        }
        if (proxy.hasExplicitProxy() && !proxyReachable) {
            return "PROXY_UNREACHABLE";
        }
        if (proxyDrift) {
            return "PROXY_DRIFT";
        }
        if (!coreReachable) {
            return "CORE_UNREACHABLE";
        }
        if (isAccountLocationIneligible(accountIneligible, authUiMessage, rpcReason)) {
            return "ACCOUNT_LOCATION_INELIGIBLE";
        }
        if (isSubscriptionRequired(rpcStatus, rpcReason)) {
            return "SUBSCRIPTION_REQUIRED_403";
        }
        if (rpcStatus == 401 || sessionDiag.optBoolean("tokenExpired", false)
                || !sessionDiag.optBoolean("tokenFilePresent", true)) {
            return "AUTH_EXPIRED_401";
        }
        if (rpcStatus == 404 || rpcStatus == 400) {
            return "REGION_OR_ENDPOINT_" + rpcStatus;
        }
        if (rpcStatus == 403) {
            return "REGION_OR_ENTITLEMENT_403";
        }
        if (!upstreamReachable) {
            return proxy.hasExplicitProxy() ? "PROXY_ISOLATION" : "UPSTREAM_UNREACHABLE";
        }
        if ("timeout".equals(rpcReason) || "network_error".equals(rpcReason)) {
            return "PROXY_ISOLATION";
        }
        return "OK";
    }

    static boolean isAccountLocationIneligible(
            boolean accountIneligible, String authUiMessage, String rpcReason) {
        if (accountIneligible) {
            return true;
        }
        String combined = ((authUiMessage != null ? authUiMessage : "")
                + " " + (rpcReason != null ? rpcReason : "")).toLowerCase(Locale.US);
        return combined.contains("unsupported_location")
                || combined.contains("not currently available in your location")
                || combined.contains("location is not eligible");
    }

    static boolean isSubscriptionRequired(int rpcStatus, String rpcReason) {
        if ((rpcStatus != 403 && rpcStatus != 500) || rpcReason == null) {
            return false;
        }
        String lower = rpcReason.toLowerCase(Locale.US);
        return lower.contains("subscription_required")
                || lower.contains("#3501")
                || lower.contains("3501")
                || lower.contains("\"error_number\":\"1001\"")
                || lower.contains("permission_denied (code 403)")
                || lower.contains("valid license");
    }

    private static int recommendedLevelFor(String rootCause, int consecutiveFailures) {
        // Server-side location or product denial cannot be repaired by proxy/auth/cache mutation.
        if ("ACCOUNT_LOCATION_INELIGIBLE".equals(rootCause)
                || "SUBSCRIPTION_REQUIRED_403".equals(rootCause)) {
            return 4;
        }
        if ("CACHE_CORRUPTED".equals(rootCause) || consecutiveFailures >= 2) {
            return 3;
        }
        if ("AUTH_EXPIRED_401".equals(rootCause)
                || "REGION_OR_ENDPOINT_404".equals(rootCause)
                || "REGION_OR_ENDPOINT_400".equals(rootCause)
                || "REGION_OR_ENTITLEMENT_403".equals(rootCause)) {
            return 2;
        }
        if ("PROXY_DRIFT".equals(rootCause)
                || "PROXY_ISOLATION".equals(rootCause)
                || "PROXY_UNREACHABLE".equals(rootCause)
                || "CORE_UNREACHABLE".equals(rootCause)
                || "UPSTREAM_UNREACHABLE".equals(rootCause)) {
            return 1;
        }
        return 0;
    }

    private long purgeRouteCachesOnly(List<String> outNames) {
        long bytes = 0L;
        File filesDir = appContext.getFilesDir();
        if (filesDir != null) {
            File appData = new File(new File(filesDir, RuntimePaths.GEMINI_DIR), RuntimePaths.APP_DATA_DIR_NAME);
            bytes += deleteMatchingFilesInDir(appData, true, false, outNames);
        }
        File cacheDir = appContext.getCacheDir();
        if (cacheDir != null) {
            bytes += deleteMatchingFilesInDir(cacheDir, true, false, outNames);
        }
        return bytes;
    }

    private long purgeTargetedCaches(List<String> outNames) {
        long bytes = 0L;
        File filesDir = appContext.getFilesDir();
        if (filesDir != null) {
            File appData = new File(new File(filesDir, RuntimePaths.GEMINI_DIR), RuntimePaths.APP_DATA_DIR_NAME);
            bytes += deleteMatchingFilesInDir(appData, false, true, outNames);
            File appDataCacheSubdir = new File(appData, "cache");
            bytes += deleteSubdirContents(appDataCacheSubdir, outNames);
        }
        File cacheDir = appContext.getCacheDir();
        if (cacheDir != null) {
            bytes += deleteMatchingFilesInDir(cacheDir, false, true, outNames);
            bytes += deleteSubdirContents(new File(cacheDir, "http_cache"), outNames);
            bytes += deleteSubdirContents(new File(cacheDir, "agy-quota-cache"), outNames);
            bytes += deleteSubdirContents(new File(cacheDir, "agy-model-cache"), outNames);
        }
        return bytes;
    }

    private long deleteMatchingFilesInDir(
            File dir, boolean routeOnly, boolean includeAllTransient, List<String> outNames) {
        if (dir == null || !dir.isDirectory()) {
            return 0L;
        }
        File[] files = dir.listFiles();
        if (files == null) {
            return 0L;
        }
        long bytes = 0L;
        for (File f : files) {
            if (f == null || !f.isFile()) {
                continue;
            }
            String name = f.getName();
            if (isProtectedPath(f)) {
                continue;
            }
            boolean match = routeOnly
                    ? isRouteCacheFilename(name)
                    : (includeAllTransient && (isRouteCacheFilename(name) || isTransientCacheFilename(name)));
            if (match) {
                long len = f.length();
                if (f.delete()) {
                    bytes += len;
                    outNames.add(name);
                }
            }
        }
        return bytes;
    }

    private long deleteSubdirContents(File subdir, List<String> outNames) {
        if (subdir == null || !subdir.isDirectory()) {
            return 0L;
        }
        File[] files = subdir.listFiles();
        if (files == null) {
            return 0L;
        }
        long bytes = 0L;
        for (File f : files) {
            if (f == null || isProtectedPath(f)) {
                continue;
            }
            if (f.isDirectory()) {
                bytes += deleteSubdirContents(f, outNames);
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            } else if (f.isFile()) {
                long len = f.length();
                if (f.delete()) {
                    bytes += len;
                    outNames.add(subdir.getName() + "/" + f.getName());
                }
            }
        }
        return bytes;
    }

    private static boolean isProtectedPath(File file) {
        if (file == null) {
            return true;
        }
        String name = file.getName();
        if (PROTECTED_FILES.contains(name)) {
            return true;
        }
        String norm = file.getAbsolutePath().replace('\\', '/').toLowerCase(Locale.US);
        return norm.contains("/agy-accounts/")
                || norm.endsWith("/" + OAuthConstants.TOKEN_NAME)
                || norm.contains("/prompts/");
    }

    private static boolean isRouteCacheFilename(String rawName) {
        if (rawName == null) return false;
        String n = rawName.toLowerCase(Locale.US);
        return n.startsWith("endpoint-cache") || n.startsWith("route-cache")
                || n.startsWith("project-route") || n.startsWith("endpoint_route")
                || n.startsWith("endpoint-route");
    }

    private static boolean isTransientCacheFilename(String rawName) {
        if (rawName == null) return false;
        String n = rawName.toLowerCase(Locale.US);
        return n.startsWith("quota-cache") || n.startsWith("model-cache")
                || n.startsWith("model-configs-cache") || n.startsWith("network-session-cache")
                || n.startsWith("session-cache") || n.startsWith("agy-quota")
                || n.startsWith("agy-model") || n.startsWith("http-cache");
    }

    private int countExistingProtectedFiles() {
        File filesDir = appContext.getFilesDir();
        if (filesDir == null) return 0;
        File gemini = new File(filesDir, RuntimePaths.GEMINI_DIR);
        int count = 0;
        File[] candidates = new File[] {
                new File(new File(gemini, "agy-accounts"), "accounts.vault.enc"),
                new File(new File(gemini, "agy-accounts"), "accounts-summary.json"),
                new File(gemini, OAuthConstants.TOKEN_NAME),
                new File(new File(gemini, "config"), "system-prompts.json"),
                new File(new File(gemini, "config"), "system-prompts-history.json"),
                new File(new File(gemini, "config"), "pro-workspaces.json"),
                new File(gemini, "usage/agy_usage_index.db")
        };
        for (File c : candidates) {
            if (c.exists()) {
                count++;
            }
        }
        return count;
    }

    private void logError(String sessionId, String trigger, String level, String action, Throwable t) {
        logStore.record(sessionId, trigger, level, action, "FAIL", safeMsg(t), null);
        Log.w(TAG, level + " " + action + " failed: " + safeMsg(t));
    }

    private static JSONObject parsePayload(String payloadJson) {
        if (payloadJson == null || payloadJson.trim().isEmpty()) {
            return new JSONObject();
        }
        try {
            return new JSONObject(payloadJson);
        } catch (Exception ignored) {
            return new JSONObject();
        }
    }

    private static String nonEmptyOr(String val, String fallback) {
        if (val != null) {
            String trimmed = val.trim();
            if (!trimmed.isEmpty()) {
                return trimmed;
            }
        }
        return fallback;
    }

    private static String newSessionId() {
        return "heal_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    private static String safeMsg(Throwable t) {
        if (t == null) return "Unknown error";
        String m = t.getMessage();
        String raw = (m != null && !m.trim().isEmpty()) ? m.trim() : t.getClass().getSimpleName();
        return SensitiveDataRedactor.redactLine(raw);
    }

    private static String errorJson(String message, String sessionId) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("ok", false);
            obj.put("error", message != null ? SensitiveDataRedactor.redactLine(message) : "Unknown error");
            if (sessionId != null && !sessionId.isEmpty()) {
                obj.put("sessionId", sessionId);
            }
        } catch (Exception ignored) {
        }
        return obj.toString();
    }

    private static final class DefaultNetworkProbeRunner implements NetworkProbeRunner {
        @Override
        public JSONObject probe(Context context, SystemProxyResolver.ProxySnapshot proxy,
                                int rpcStatus, String reason) {
            JSONObject out = new JSONObject();
            boolean proxyReachable = true;
            String proxyDetail = "direct";
            if (proxy != null && proxy.hasExplicitProxy()) {
                proxyReachable = tcpPing(proxy.proxyHost, proxy.proxyPort, TCP_PROBE_TIMEOUT_MS);
                proxyDetail = proxyReachable ? "reachable" : "tcp_unreachable";
            }

            boolean coreReachable = false;
            int coreHttpCode = 0;
            String coreErrorCode = "ERR_NO_PORT";
            try {
                int port = CoreRuntimeState.httpsPort;
                if (port > 0) {
                    CoreReadyProbe.ProbeResult pr = CoreReadyProbe.probeDetailed(
                            context, port, CoreRuntimeState.csrfToken);
                    coreReachable = pr.isReady();
                    coreHttpCode = pr.httpCode;
                    coreErrorCode = pr.errorCode;
                }
            } catch (Throwable t) {
                coreErrorCode = t.getClass().getSimpleName();
            }

            boolean upstreamReachable = false;
            String upstreamDetail = "";
            if (proxy != null && proxy.hasExplicitProxy() && !proxyReachable) {
                upstreamDetail = "skipped_proxy_unreachable";
            } else {
                try {
                    Proxy javaProxy = SystemProxyResolver.toJavaProxy(proxy);
                    URL url = new URL("https://" + UPSTREAM_HOST + "/token");
                    HttpURLConnection conn = (HttpURLConnection) url.openConnection(javaProxy);
                    conn.setRequestMethod("HEAD");
                    conn.setConnectTimeout(TCP_PROBE_TIMEOUT_MS);
                    conn.setReadTimeout(TCP_PROBE_TIMEOUT_MS);
                    conn.setUseCaches(false);
                    int code = conn.getResponseCode();
                    conn.disconnect();
                    upstreamReachable = code > 0 && code < 500;
                    upstreamDetail = "http_" + code;
                } catch (Throwable t) {
                    upstreamReachable = false;
                    upstreamDetail = SensitiveDataRedactor.redactLine(String.valueOf(t.getMessage()));
                }
            }

            try {
                out.put("proxyReachable", proxyReachable);
                out.put("proxyDetail", proxyDetail);
                out.put("coreReachable", coreReachable);
                out.put("coreHttpCode", coreHttpCode);
                out.put("coreErrorCode", coreErrorCode);
                out.put("upstreamReachable", upstreamReachable);
                out.put("upstreamDetail", upstreamDetail);
                out.put("upstreamHost", UPSTREAM_HOST + ":" + UPSTREAM_PORT);
            } catch (Exception ignored) {
            }
            return out;
        }

        private static boolean tcpPing(String host, int port, int timeoutMs) {
            try (Socket s = new Socket()) {
                s.connect(new InetSocketAddress(host, port), timeoutMs);
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }
    }

    private static final class DefaultCoreRestarter implements CoreRestarter {
        @Override
        public boolean restartCore(Runnable beforeRelaunch, long timeoutMs) {
            CoreServerService svc = CoreServerService.activeInstance();
            if (svc != null) {
                return svc.restartCoreForHealing(beforeRelaunch, timeoutMs);
            }
            return false;
        }
    }
}
