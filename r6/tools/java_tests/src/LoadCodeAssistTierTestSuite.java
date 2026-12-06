package com.agy.accounts;

import android.content.Context;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Pure-JVM tests for LoadCodeAssist tier parsing, 5xx retry / fallback,
 * 401 token-refresh retry in AccountManager.refreshAllAccountsJson, and
 * immediate tier population during AccountManager.importRefreshTokensJson.
 * Uses synthetic fixture data and a local loopback HTTP server only.
 */
public final class LoadCodeAssistTierTestSuite {
    private static int passed;

    private static void check(boolean condition, String label) {
        if (!condition) {
            throw new AssertionError(label);
        }
        passed++;
    }

    public static void main(String[] args) throws Exception {
        testParsingAndNormalization();
        File workRoot = new File(args[0], "load-code-assist-tier");
        check(workRoot.mkdir(), "create isolated work dir");
        testHttpClientRetryFallbackAndAccountManagerFlows(workRoot);
        System.out.println("PASS loadCodeAssist tier suite " + passed + " assertions; synthetic fixtures only");
    }

    private static void testParsingAndNormalization() throws Exception {
        // Real raw-load.json shape: paidTier overrides free-tier currentTier
        JSONObject rawLoadShape = new JSONObject()
                .put("currentTier", new JSONObject()
                        .put("id", "free-tier")
                        .put("description", "Gemini-powered code suggestions and chat in multiple IDEs"))
                .put("paidTier", new JSONObject()
                        .put("id", "g1-pro-tier")
                        .put("description", "Google AI Pro"));
        check("Pro".equals(GoogleOAuthClient.parseTierFromLoadCodeAssist(rawLoadShape)),
                "paidTier g1-pro-tier overrides free-tier currentTier");

        JSONObject ultra = new JSONObject()
                .put("currentTier", new JSONObject().put("id", "free-tier"))
                .put("paidTier", new JSONObject().put("id", "g1-ultra-tier").put("description", "Google AI Ultra"));
        check("Ultra".equals(GoogleOAuthClient.parseTierFromLoadCodeAssist(ultra)), "Ultra tier parsed");

        JSONObject plus = new JSONObject()
                .put("currentTier", new JSONObject().put("id", "free-tier"))
                .put("paidTier", new JSONObject().put("id", "g1-plus-tier").put("description", "Google AI Plus"));
        check("Plus".equals(GoogleOAuthClient.parseTierFromLoadCodeAssist(plus)), "Plus tier parsed");

        JSONObject enterprise = new JSONObject()
                .put("paidTier", new JSONObject().put("id", "agy-business-paygo-tier")
                        .put("description", "Gemini Enterprise"));
        check("Enterprise".equals(GoogleOAuthClient.parseTierFromLoadCodeAssist(enterprise)),
                "Enterprise tier parsed from description when id lacks keyword");

        JSONObject nameFallback = new JSONObject()
                .put("paidTier", new JSONObject().put("id", "sku-12345").put("name", "Google AI Ultra"));
        check("Ultra".equals(GoogleOAuthClient.parseTierFromLoadCodeAssist(nameFallback)),
                "Ultra tier parsed from name fallback");

        JSONObject freeOnly = new JSONObject()
                .put("currentTier", new JSONObject()
                        .put("id", "free-tier")
                        .put("description", "Gemini-powered code suggestions and chat in multiple IDEs"));
        check("Free".equals(GoogleOAuthClient.parseTierFromLoadCodeAssist(freeOnly)),
                "Free tier parsed when paidTier absent");

        JSONObject wrapped = new JSONObject().put("response", rawLoadShape);
        check("Pro".equals(GoogleOAuthClient.parseTierFromLoadCodeAssist(wrapped)),
                "nested response wrapper supported");

        check(GoogleOAuthClient.normalizeTier("project-x") == null,
                "word-boundary rejects substring pro in project");
        check(GoogleOAuthClient.normalizeTier("freedom") == null,
                "word-boundary rejects substring free in freedom");
        check(GoogleOAuthClient.parseTierFromLoadCodeAssist(new JSONObject()) == null,
                "empty JSON returns null");
        check(GoogleOAuthClient.parseTierFromLoadCodeAssist(null) == null,
                "null JSON returns null");
    }

    private static void testHttpClientRetryFallbackAndAccountManagerFlows(File workRoot) throws Exception {
        final AtomicInteger loadMode = new AtomicInteger(0);
        // modes:
        // 0: daily 500 twice, then 200 Pro
        // 1: daily 404, prod 404, fetchLicenses 200 Ultra
        // 2: 401 when Bearer expired-access, 200 Pro when Bearer fresh-access-2
        // 3: always 500 across CCPA and fetchLicenses (transient failure)
        // 4: 200 Plus for import test
        // 5: 2-step cloudaicompanionProject LoadCodeAssist (1st free+project -> 2nd Pro)
        // 6: CCPA 400 -> fetchLicenses 200 Ultra
        // 7: CCPA 200 Free (no project) -> fetchLicenses 200 Plus upgrade
        // 8: CCPA 200 Free (no project) -> fetchLicenses 200 empty -> preserves Free
        final AtomicInteger dailyCalls = new AtomicInteger(0);
        final AtomicReference<String> lastMethod = new AtomicReference<String>();
        final AtomicReference<String> lastBody = new AtomicReference<String>();
        final AtomicReference<String> lastAuth = new AtomicReference<String>();
        final AtomicReference<String> lastUserAgent = new AtomicReference<String>();
        final AtomicReference<String> lastLicensesUserAgent = new AtomicReference<String>();
        final AtomicInteger tokenRefreshCalls = new AtomicInteger(0);

        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        int port = server.getAddress().getPort();
        String baseUrl = "http://127.0.0.1:" + port;

        server.createContext("/token", new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                int n = tokenRefreshCalls.incrementAndGet();
                String resp = "{\"access_token\":\"fresh-access-" + n
                        + "\",\"refresh_token\":\"rt-fresh\",\"expires_in\":3600,\"token_type\":\"Bearer\"}";
                sendJson(ex, 200, resp);
            }
        });
        server.createContext("/userinfo", new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                String auth = ex.getRequestHeaders().getFirst("Authorization");
                String email = "imported@example.invalid";
                if ("Bearer tok-active".equals(auth)) {
                    email = "active-acct@example.invalid";
                } else if (auth != null && auth.startsWith("Bearer fresh-access-")) {
                    // Only return other-acct email for the 401-refreshed token; import uses the later token.
                    email = "other-acct@example.invalid";
                } else if ("Bearer expired-access".equals(auth)) {
                    sendJson(ex, 401, "{\"error\":\"unauthorized\"}");
                    return;
                }
                if (loadMode.get() == 4) {
                    email = "imported@example.invalid";
                }
                sendJson(ex, 200, "{\"email\":\"" + email + "\",\"name\":\"Fixture User\"}");
            }
        });
        server.createContext("/quota", new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                String resp = "{\"quotaSummary\":{\"groups\":[{\"displayName\":\"Gemini models\","
                        + "\"buckets\":[{\"bucketId\":\"gemini-5h\",\"window\":\"5h\",\"remainingFraction\":0.9}]}]}}";
                sendJson(ex, 200, resp);
            }
        });
        server.createContext("/loadDaily", new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                String auth = ex.getRequestHeaders().getFirst("Authorization");
                String bodyStr = readAll(ex.getRequestBody());
                lastMethod.set(ex.getRequestMethod());
                lastAuth.set(auth);
                lastBody.set(bodyStr);
                lastUserAgent.set(ex.getRequestHeaders().getFirst("User-Agent"));
                int call = dailyCalls.incrementAndGet();
                int mode = loadMode.get();
                if (mode == 0) {
                    if (call <= 2) {
                        sendJson(ex, 500, "{\"error\":\"transient\"}");
                    } else {
                        sendJson(ex, 200, "{\"currentTier\":{\"id\":\"free-tier\"},\"paidTier\":{\"id\":\"g1-pro-tier\",\"description\":\"Google AI Pro\"}}");
                    }
                } else if (mode == 1) {
                    sendJson(ex, 404, "{\"error\":\"not found\"}");
                } else if (mode == 2) {
                    if ("Bearer expired-access".equals(auth)) {
                        sendJson(ex, 401, "{\"error\":\"unauthorized\"}");
                    } else if ("Bearer tok-active".equals(auth)) {
                        sendJson(ex, 200, "{\"currentTier\":{\"id\":\"free-tier\"},\"paidTier\":{\"id\":\"g1-ultra-tier\",\"description\":\"Google AI Ultra\"}}");
                    } else {
                        sendJson(ex, 200, "{\"currentTier\":{\"id\":\"free-tier\"},\"paidTier\":{\"id\":\"g1-pro-tier\",\"description\":\"Google AI Pro\"}}");
                    }
                } else if (mode == 3) {
                    sendJson(ex, 500, "{\"error\":\"upstream down\"}");
                } else if (mode == 5) {
                    if (bodyStr.contains("\"cloudaicompanionProject\":\"aicode-consumers\"")) {
                        sendJson(ex, 200, "{\"currentTier\":{\"id\":\"free-tier\"},\"paidTier\":{\"id\":\"g1-pro-tier\",\"description\":\"Google AI Pro\"}}");
                    } else {
                        sendJson(ex, 200, "{\"currentTier\":{\"id\":\"free-tier\"},\"cloudaicompanionProject\":\"aicode-consumers\"}");
                    }
                } else if (mode == 6) {
                    sendJson(ex, 400, "{\"error\":\"bad request\"}");
                } else if (mode == 7 || mode == 8) {
                    sendJson(ex, 200, "{\"currentTier\":{\"id\":\"free-tier\"}}");
                } else {
                    sendJson(ex, 200, "{\"currentTier\":{\"id\":\"free-tier\"},\"paidTier\":{\"id\":\"g1-plus-tier\",\"description\":\"Google AI Plus\"}}");
                }
            }
        });
        server.createContext("/loadProd", new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                int mode = loadMode.get();
                if (mode == 3) {
                    sendJson(ex, 500, "{\"error\":\"upstream down\"}");
                } else if (mode == 6) {
                    sendJson(ex, 400, "{\"error\":\"bad request\"}");
                } else {
                    sendJson(ex, 404, "{\"error\":\"not found\"}");
                }
            }
        });
        server.createContext("/fetchLicenses", new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                lastLicensesUserAgent.set(ex.getRequestHeaders().getFirst("User-Agent"));
                int mode = loadMode.get();
                if (mode == 3) {
                    sendJson(ex, 500, "{\"error\":\"upstream down\"}");
                } else if (mode == 7) {
                    sendJson(ex, 200, "{\"licenses\":[{\"user_tier\":\"g1-plus-tier\",\"tier_display_name\":\"Google AI Plus\"}]}");
                } else if (mode == 8) {
                    sendJson(ex, 200, "{\"licenses\":[]}");
                } else {
                    sendJson(ex, 200, "{\"licenses\":[{\"userTier\":\"g1-ultra-tier\",\"tierDisplayName\":\"Google AI Ultra\"}]}");
                }
            }
        });
        server.start();

        try {
            GoogleOAuthClient client = new GoogleOAuthClient(
                    baseUrl + "/token",
                    baseUrl + "/userinfo",
                    baseUrl + "/quota",
                    baseUrl + "/loadDaily",
                    baseUrl + "/loadProd",
                    baseUrl + "/fetchLicenses");

            // 1. 5xx retry + exact POST method/headers/body
            loadMode.set(0);
            dailyCalls.set(0);
            String tier = client.fetchUserTier("tok-1", GoogleOAuthClient.CLIENT_KEY_PERSONAL);
            check("Pro".equals(tier), "5xx retry recovers and parses Pro");
            check("POST".equals(lastMethod.get()), "loadCodeAssist uses POST");
            check("Bearer tok-1".equals(lastAuth.get()), "loadCodeAssist sends Bearer token");
            check(GoogleOAuthClient.LOAD_CODE_ASSIST_REQUEST_BODY.equals(lastBody.get()),
                    "loadCodeAssist sends verified ANTIGRAVITY ClientMetadata body");
            check(lastUserAgent.get() != null && lastUserAgent.get().startsWith("antigravity/"),
                    "loadCodeAssist sends antigravity User-Agent header");
            check(dailyCalls.get() == 3, "retried twice on HTTP 500 before succeeding");

            // 2. Fallback to fetchLicenses on 404 + User-Agent on GET
            loadMode.set(1);
            GoogleOAuthClient.TierLookupResult fallbackResult =
                    client.fetchUserTierWithStatus("tok-1", GoogleOAuthClient.CLIENT_KEY_PERSONAL);
            check("Ultra".equals(fallbackResult.tier) && fallbackResult.httpStatus == 200,
                    "404 CCPA fallback to fetchLicenses parses Ultra with status 200");
            check(lastLicensesUserAgent.get() != null && lastLicensesUserAgent.get().startsWith("antigravity/"),
                    "fetchLicenses sends antigravity User-Agent header");

            // 2b. 2-step cloudaicompanionProject LoadCodeAssist retry
            loadMode.set(5);
            dailyCalls.set(0);
            GoogleOAuthClient.TierLookupResult twoStepResult =
                    client.fetchUserTierWithStatus("tok-1", GoogleOAuthClient.CLIENT_KEY_PERSONAL);
            check("Pro".equals(twoStepResult.tier) && twoStepResult.httpStatus == 200,
                    "2-step cloudaicompanionProject LoadCodeAssist resolves Pro");
            check(dailyCalls.get() == 2 && lastBody.get().contains("aicode-consumers"),
                    "2nd LoadCodeAssist POST sent cloudaicompanionProject");

            // 2c. Non-401 CCPA error (HTTP 400) falls back to fetchLicenses
            loadMode.set(6);
            GoogleOAuthClient.TierLookupResult badReqFallback =
                    client.fetchUserTierWithStatus("tok-1", GoogleOAuthClient.CLIENT_KEY_PERSONAL);
            check("Ultra".equals(badReqFallback.tier) && badReqFallback.httpStatus == 200,
                    "HTTP 400 CCPA falls back to fetchLicenses");

            // 2d. CCPA 200 Free -> fetchLicenses upgrades to Plus; empty licenses preserves Free
            loadMode.set(7);
            GoogleOAuthClient.TierLookupResult upgradedFromLicenses =
                    client.fetchUserTierWithStatus("tok-1", GoogleOAuthClient.CLIENT_KEY_PERSONAL);
            check("Plus".equals(upgradedFromLicenses.tier),
                    "CCPA 200 Free upgrades via fetchLicenses snake_case response");
            loadMode.set(8);
            GoogleOAuthClient.TierLookupResult preservedFree =
                    client.fetchUserTierWithStatus("tok-1", GoogleOAuthClient.CLIENT_KEY_PERSONAL);
            check("Free".equals(preservedFree.tier),
                    "CCPA 200 Free preserved when fetchLicenses returns empty array");

            // 3. AccountManager.refreshAllAccountsJson with 401 retry + tier preservation on failure
            Context ctx = new Context(workRoot);
            AccountVault vault = new AccountVault(ctx, new VaultIntegrationTestSuite.Crypto());
            AccountVault.AccountRecord active = VaultIntegrationTestSuite.account("active-acct");
            active.accessToken = "tok-active";
            active.expiryMs = System.currentTimeMillis() + 3_600_000L;
            active.tier = "Ultra";
            vault.upsertAccount(active, true);

            AccountVault.AccountRecord nonActive = VaultIntegrationTestSuite.account("other-acct");
            nonActive.accessToken = "expired-access";
            nonActive.refreshToken = "1//fixture-rt-1";
            nonActive.expiryMs = System.currentTimeMillis() + 3_600_000L; // not past skew, so 401 tests retry path
            nonActive.tier = "";
            vault.upsertAccount(nonActive, false);

            AccountManager mgr = new AccountManager(ctx, vault, client);

            // Note: quota returns 200 for active & other, while loadDaily returns 401 on expired-access
            // -> populateTierWith401Retry refreshes token and retries -> nonActive gets "Pro"!
            loadMode.set(2);
            tokenRefreshCalls.set(0);
            JSONObject refreshResp = new JSONObject(mgr.refreshAllAccountsJson("{\"force\":true}"));
            check(refreshResp.optBoolean("ok", false), "refreshAllAccountsJson succeeded");
            check("Pro".equals(vault.getAccountById("other-acct").tier),
                    "401 on loadCodeAssist triggered token refresh and populated Pro tier");
            check(tokenRefreshCalls.get() >= 1, "token refresh called on 401");

            // Transient 500 failure preserves existing non-empty tier ("Pro" and "Ultra")
            loadMode.set(3);
            JSONObject failRefreshResp = new JSONObject(mgr.refreshAllAccountsJson("{\"force\":true}"));
            check(failRefreshResp.optBoolean("ok", false), "refreshAllAccountsJson completes even when tier endpoint 500s");
            check("Ultra".equals(vault.getAccountById("active-acct").tier),
                    "active Ultra tier preserved on transient 500 failure");
            check("Pro".equals(vault.getAccountById("other-acct").tier),
                    "non-active Pro tier preserved on transient 500 failure");

            // 4. importRefreshTokensJson immediately populates tier
            loadMode.set(4);
            String importOut = mgr.importRefreshTokensJson(
                    "{\"input\":\"1//fixture-import-token-12345\"}");
            JSONObject importJson = new JSONObject(importOut);
            check(importJson.optBoolean("ok", false) && importJson.optInt("imported", 0) == 1,
                    "importRefreshTokensJson imported 1 account");
            JSONArray accts = importJson.optJSONArray("accounts");
            String importedTier = null;
            for (int i = 0; i < accts.length(); i++) {
                JSONObject a = accts.optJSONObject(i);
                if ("imported@example.invalid".equals(a.optString("email"))) {
                    importedTier = a.optString("tier");
                }
            }
            check("Plus".equals(importedTier),
                    "newly imported account immediately has Plus tier without requiring active switch");
        } finally {
            server.stop(0);
        }
    }

    private static void sendJson(HttpExchange ex, int status, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = ex.getResponseBody()) {
            out.write(bytes);
        }
    }

    private static String readAll(InputStream in) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[1024];
        int n;
        while ((n = in.read(buf)) >= 0) {
            baos.write(buf, 0, n);
        }
        return new String(baos.toByteArray(), StandardCharsets.UTF_8);
    }
}
