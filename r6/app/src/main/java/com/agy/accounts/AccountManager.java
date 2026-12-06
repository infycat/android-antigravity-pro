package com.agy.accounts;

import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;

import com.agy.core.CoreRuntimeState;
import com.agy.core.CoreServerService;
import com.agy.core.CoreServiceLauncher;
import com.agy.oauth.CustomTabLauncher;
import com.agy.ui.MainActivity;
import com.agy.util.SensitiveDataRedactor;
import com.agy.util.Sha256;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Orchestrates multi-account storage, streamlined Google OAuth login via
 * loopback server + Chrome Custom Tab, Refresh Token batch import/export, and
 * atomic account switching with clean language_server restart.
 */
public final class AccountManager {

    private static final String TAG = "AccountManager";
    private static final long TOKEN_REFRESH_SKEW_MS = 900L * 1000L; // 15 minutes
    private static final long CORE_RESTART_TIMEOUT_MS = 15000L;
    private static final Pattern REFRESH_TOKEN_PATTERN =
            Pattern.compile("1//[A-Za-z0-9._~+/-]+=*");

    private static final String EXPORT_FORMAT = "agy-accounts-encrypted";
    private static final int EXPORT_SCHEMA_VERSION = 1;
    private static final String EXPORT_KDF = "PBKDF2WithHmacSHA256";
    private static final int EXPORT_KDF_ITERATIONS = 120_000;
    private static final int EXPORT_KEY_BITS = 256;
    private static final int EXPORT_SALT_BYTES = 16;
    private static final int EXPORT_IV_BYTES = 12;
    private static final int EXPORT_GCM_TAG_BITS = 128;
    private static final int EXPORT_MIN_PASSPHRASE_LEN = 8;
    private static final String EXPORT_AAD = "agy-accounts-export-v1";

    private final Context appContext;
    private final AccountVault vault;
    private final GoogleOAuthClient oauthClient;
    private final AccountOAuthServer oauthServer;
    private final CustomTabLauncher customTabLauncher;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Object switchLock = new Object();
    private final AtomicBoolean backgroundRefreshRunning = new AtomicBoolean(false);
    private final AtomicLong lastBackgroundRefreshMs = new AtomicLong(0L);
    private static final long BACKGROUND_REFRESH_COOLDOWN_MS = 30_000L;

    public AccountManager(Context context) {
        this(context, new AccountVault(context.getApplicationContext()), new GoogleOAuthClient());
    }

    public AccountManager(Context context, AccountVault vault) {
        this(context, vault, new GoogleOAuthClient());
    }

    public AccountManager(Context context, AccountVault vault, GoogleOAuthClient oauthClient) {
        this.appContext = context.getApplicationContext();
        this.vault = vault != null ? vault : new AccountVault(this.appContext);
        this.oauthClient = oauthClient != null ? oauthClient : new GoogleOAuthClient();
        this.oauthServer = new AccountOAuthServer(this.oauthClient);
        this.customTabLauncher = new CustomTabLauncher();
    }

    public AccountVault getVault() {
        return vault;
    }

    /**
     * Silently refreshes the active account's OAuth token via {@link #refreshAccountTokenJson(String)}
     * without prompting the user or changing the active account selection.
     */
    public JSONObject refreshActiveAccountSilent() {
        JSONObject resp = new JSONObject();
        try {
            String activeId = vault.getActiveAccountId();
            if (activeId == null || activeId.isEmpty()) {
                resp.put("ok", false);
                resp.put("error", "No active account");
                return resp;
            }
            JSONObject req = new JSONObject();
            req.put("id", activeId);
            return new JSONObject(refreshAccountTokenJson(req.toString()));
        } catch (Throwable t) {
            try {
                resp.put("ok", false);
                resp.put("error", "Silent refresh failed: " + safeMsg(t));
            } catch (Exception ignored) {
            }
            return resp;
        }
    }

    public String listAccountsJson() {
        try {
            // Auto-sync currently signed-in standalone token into vault if present
            vault.syncFromActiveTokenFile(null, oauthClient, true);
            return vault.buildListResponse().toString();
        } catch (Throwable t) {
            return errorJson("Failed to list accounts: " + safeMsg(t));
        }
    }

    public String syncCurrentAccountJson(String payloadJson) {
        try {
            JSONObject payload = parsePayload(payloadJson);
            AccountVault.AccountRecord synced = vault.syncFromActiveTokenFile(payload, oauthClient, true);
            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            if (synced != null) {
                resp.put("account", synced.toSummaryJson(vault.isActiveAccount(synced.id)));
            } else {
                resp.put("account", JSONObject.NULL);
            }
            resp.put("accounts", vault.buildAccountsSummaryArray());
            return resp.toString();
        } catch (Throwable t) {
            return errorJson("Failed to sync current account: " + safeMsg(t));
        }
    }

    /** Refresh all saved account profiles and quota snapshots without switching the live account. */
    public String refreshAllAccountsJson(String payloadJson) {
        JSONObject response = new JSONObject();
        ExecutorService workers = null;
        boolean acquired = false;
        try {
            JSONObject request = parsePayload(payloadJson);
            boolean force = request.optBoolean("force", false);
            long now = System.currentTimeMillis();
            long previous = lastBackgroundRefreshMs.get();
            if (shouldSkipBackgroundRefresh(previous, now, force)) {
                response.put("ok", true);
                response.put("skipped", true);
                response.put("reason", "cooldown");
                response.put("accounts", vault.buildAccountsSummaryArray());
                response.put("activeAccountId", vault.getActiveAccountId());
                return response.toString();
            }
            if (!backgroundRefreshRunning.compareAndSet(false, true)) {
                response.put("ok", true);
                response.put("busy", true);
                response.put("accounts", vault.buildAccountsSummaryArray());
                response.put("activeAccountId", vault.getActiveAccountId());
                return response.toString();
            }
            acquired = true;
            List<AccountVault.AccountRecord> snapshot = vault.snapshotAccounts();
            final AtomicBoolean batchCancelled = new AtomicBoolean(false);
            workers = Executors.newFixedThreadPool(Math.min(3, Math.max(1, snapshot.size())));
            List<Future<BackgroundRefreshResult>> pending = new ArrayList<Future<BackgroundRefreshResult>>();
            for (int accountIndex = 0; accountIndex < snapshot.size(); accountIndex++) {
                final AccountVault.AccountRecord record = snapshot.get(accountIndex);
                final int diagnosticAccountIndex = accountIndex;
                pending.add(workers.submit(new java.util.concurrent.Callable<BackgroundRefreshResult>() {
                    @Override public BackgroundRefreshResult call() {
                        return refreshSavedAccount(record, batchCancelled, diagnosticAccountIndex);
                    }
                }));
            }
            int refreshed = 0;
            int quotaUpdated = 0;
            int authoritativeQuotaSnapshots = 0;
            int failed = 0;
            org.json.JSONArray refreshResults = new org.json.JSONArray();
            long deadline = System.currentTimeMillis() + 105_000L;
            for (int index = 0; index < pending.size(); index++) {
                try {
                    long remaining = deadline - System.currentTimeMillis();
                    if (remaining <= 0L) throw new java.util.concurrent.TimeoutException();
                    BackgroundRefreshResult result = pending.get(index).get(remaining, TimeUnit.MILLISECONDS);
                    if (result.merged) refreshed++;
                    if (!result.merged || !result.quotaSnapshotAccepted
                            || "active_token_sync_failed".equals(result.status)) failed++;
                    if (result.quotaUpdated) quotaUpdated++;
                    if (result.quotaSnapshotAccepted) authoritativeQuotaSnapshots++;
                    refreshResults.put(result.toJson());
                } catch (java.util.concurrent.TimeoutException timeout) {
                    batchCancelled.set(true);
                    for (Future<BackgroundRefreshResult> future : pending) future.cancel(true);
                    failed += pending.size() - index;
                    for (int rest = index; rest < snapshot.size(); rest++) {
                        refreshResults.put(new JSONObject().put("accountId", snapshot.get(rest).id)
                                .put("status", "timed_out"));
                    }
                    break;
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    batchCancelled.set(true);
                    for (Future<BackgroundRefreshResult> future : pending) future.cancel(true);
                    failed += pending.size() - index;
                    break;
                } catch (Exception ignored) {
                    failed++;
                    refreshResults.put(new JSONObject().put("accountId", snapshot.get(index).id)
                            .put("status", "failed"));
                }
            }
            // Failed batches must not suppress an immediate manual retry. An
            // authoritative empty response counts as a completed snapshot, but
            // only numeric quota values contribute to quotaUpdatedCount.
            if (authoritativeQuotaSnapshots > 0) {
                lastBackgroundRefreshMs.set(System.currentTimeMillis());
            }
            response.put("ok", true);
            response.put("refreshedCount", refreshed);
            response.put("quotaUpdatedCount", quotaUpdated);
            response.put("failedCount", failed);
            response.put("refreshResults", refreshResults);
            response.put("accounts", vault.buildAccountsSummaryArray());
            response.put("activeAccountId", vault.getActiveAccountId());
            return response.toString();
        } catch (Throwable t) {
            return errorJson("Failed to refresh saved accounts");
        } finally {
            if (workers != null) workers.shutdownNow();
            if (acquired) backgroundRefreshRunning.set(false);
        }
    }

    static boolean shouldSkipBackgroundRefresh(long previousMs, long nowMs, boolean force) {
        return !force && previousMs > 0L && nowMs >= previousMs
                && nowMs - previousMs < BACKGROUND_REFRESH_COOLDOWN_MS;
    }

    static boolean shouldRefreshAfterQuota401(int httpStatus, boolean alreadyRefreshed,
                                               String refreshToken) {
        return httpStatus == 401 && !alreadyRefreshed
                && refreshToken != null && !refreshToken.isEmpty();
    }

    private static final class BackgroundRefreshResult {
        String accountId;
        String status = "failed";
        boolean merged;
        boolean quotaUpdated;
        boolean quotaSnapshotAccepted;

        JSONObject toJson() {
            JSONObject out = new JSONObject();
            try {
                out.put("accountId", accountId != null ? accountId : "");
                out.put("status", status);
                out.put("quotaUpdated", quotaUpdated);
            } catch (Exception ignored) {}
            return out;
        }
    }

    private BackgroundRefreshResult refreshSavedAccount(AccountVault.AccountRecord original,
                                                         AtomicBoolean batchCancelled,
                                                         int accountIndex) {
        BackgroundRefreshResult result = new BackgroundRefreshResult();
        result.accountId = original.id;
        String expectedAccess = original.accessToken;
        String expectedRefresh = original.refreshToken;
        boolean tokenRefreshed = false;
        boolean quota401Retried = false;
        int firstQuotaHttpStatus = 0;
        int retryQuotaHttpStatus = 0;
        int tierHttpStatus = 0;
        String tierResult = "none";
        JSONObject quotaResponseForDiagnostics = null;
        try {
            AccountVault.AccountRecord updated = original.copy();
            if (updated.accessToken == null || updated.accessToken.isEmpty()
                    || updated.expiryMs <= System.currentTimeMillis() + TOKEN_REFRESH_SKEW_MS) {
                if (updated.refreshToken == null || updated.refreshToken.isEmpty()) {
                    result.status = "missing_credentials";
                    return result;
                }
                GoogleOAuthClient.TokenResult token = oauthClient.refreshToken(
                        updated.refreshToken, updated.oauthClientKey);
                applyRefreshedToken(updated, token);
                tokenRefreshed = true;
            }
            populateProfileBestEffort(updated);
            try {
                JSONObject rawQuota;
                try {
                    GoogleOAuthClient.QuotaStatusResponse quotaResponse =
                            oauthClient.fetchQuotaStatusWithStatus(updated.accessToken);
                    firstQuotaHttpStatus = quotaResponse.httpStatus;
                    rawQuota = quotaResponse.body;
                } catch (GoogleOAuthClient.OAuthException unauthorized) {
                    firstQuotaHttpStatus = unauthorized.httpStatus;
                    if (!shouldRefreshAfterQuota401(unauthorized.httpStatus, tokenRefreshed,
                            updated.refreshToken)) {
                        throw unauthorized;
                    }
                    quota401Retried = true;
                    GoogleOAuthClient.TokenResult token = oauthClient.refreshToken(
                            updated.refreshToken, updated.oauthClientKey);
                    applyRefreshedToken(updated, token);
                    tokenRefreshed = true;
                    // UserInfo may also have rejected the prior access token;
                    // retry profile lookup with the freshly refreshed credential.
                    populateProfileBestEffort(updated);
                    try {
                        GoogleOAuthClient.QuotaStatusResponse retryResponse =
                                oauthClient.fetchQuotaStatusWithStatus(updated.accessToken);
                        retryQuotaHttpStatus = retryResponse.httpStatus;
                        rawQuota = retryResponse.body;
                    } catch (GoogleOAuthClient.OAuthException retryFailure) {
                        retryQuotaHttpStatus = retryFailure.httpStatus;
                        throw retryFailure;
                    }
                }
                quotaResponseForDiagnostics = rawQuota;
                AccountVault.QuotaInfo quota = QuotaStatusParser.parse(rawQuota, System.currentTimeMillis());
                if (quota != null) {
                    updated.quota = quota;
                    result.quotaSnapshotAccepted = true;
                    result.quotaUpdated = quota.hasAnyValue();
                    if (!result.quotaUpdated) result.status = "quota_unknown";
                } else {
                    result.status = "quota_unrecognized";
                }
            } catch (Exception quotaFailure) {
                if (quotaFailure instanceof GoogleOAuthClient.OAuthException) {
                    int status = ((GoogleOAuthClient.OAuthException) quotaFailure).httpStatus;
                    if (quota401Retried) retryQuotaHttpStatus = status;
                    else if (firstQuotaHttpStatus == 0) firstQuotaHttpStatus = status;
                }
                // Keep cached quota intact. Do not expose upstream response bodies or credentials.
                result.status = "quota_unavailable";
            }
            TierRefreshOutcome tierOutcome = populateTierWith401Retry(updated, tokenRefreshed);
            tokenRefreshed = tierOutcome.tokenRefreshed;
            tierHttpStatus = tierOutcome.httpStatus;
            tierResult = tierOutcome.tierResult;

            if (batchCancelled.get() || Thread.currentThread().isInterrupted()) {
                result.status = "timed_out";
                return result;
            }
            synchronized (switchLock) {
                if (batchCancelled.get() || Thread.currentThread().isInterrupted()) {
                    result.status = "timed_out";
                    return result;
                }
                result.merged = vault.mergeBackgroundRefresh(updated, expectedAccess, expectedRefresh);
                result.quotaUpdated = result.merged && result.quotaUpdated;
                result.quotaSnapshotAccepted = result.merged && result.quotaSnapshotAccepted;
                result.status = !result.merged ? "account_changed"
                        : result.quotaUpdated ? "updated" : result.status;
                if (result.merged && vault.isActiveAccount(updated.id)
                        && (!sameToken(expectedAccess, updated.accessToken)
                        || !sameToken(expectedRefresh, updated.refreshToken))) {
                    AccountVault.AccountRecord current = vault.getAccountById(updated.id);
                    if (current != null && vault.isActiveAccount(updated.id)
                            && sameToken(current.accessToken, updated.accessToken)
                            && sameToken(current.refreshToken, updated.refreshToken)) {
                        try {
                            String stored = vault.buildStoredTokenJson(current);
                            vault.writeActiveTokenFileAtomic(stored);
                            current.rawStoredTokenJson = stored;
                            if (!vault.mergeBackgroundRefresh(current, current.accessToken, current.refreshToken)) {
                                result.status = "active_token_sync_failed";
                            }
                        } catch (Exception tokenFileFailure) {
                            result.status = "active_token_sync_failed";
                        }
                    }
                }
            }
        } catch (Exception ignored) {
            // Per-account failure is intentionally isolated from other accounts.
            if ("failed".equals(result.status)) result.status = "refresh_failed";
        } finally {
            Log.i("AgyQuotaRefresh", QuotaRefreshDiagnostics.format(
                    accountIndex, firstQuotaHttpStatus, retryQuotaHttpStatus,
                    quota401Retried, tokenRefreshed, quotaResponseForDiagnostics,
                    result.status, tierHttpStatus, tierResult));
        }
        return result;
    }

    private static boolean sameToken(String left, String right) {
        return left == null ? right == null : left.equals(right);
    }

    public String prepareOAuthJson(String payloadJson) {
        try {
            JSONObject payload = parsePayload(payloadJson);
            String clientKey = GoogleOAuthClient.normalizeClientKey(payload.optString("clientKey", null));
            boolean switchAfter = payload.optBoolean("switchAfter", true);
            AccountOAuthServer.PreparedFlow flow = oauthServer.prepare(
                    clientKey, switchAfter, createOAuthCallbackListener());

            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("authUrl", flow.authUrl);
            resp.put("redirectUri", flow.redirectUri);
            resp.put("state", flow.state);
            resp.put("clientKey", flow.clientKey);
            return resp.toString();
        } catch (Throwable t) {
            return errorJson("Failed to prepare OAuth login: " + safeMsg(t));
        }
    }

    public String startOAuthLoginJson(String payloadJson) {
        try {
            JSONObject payload = parsePayload(payloadJson);
            String clientKey = GoogleOAuthClient.normalizeClientKey(payload.optString("clientKey", null));
            boolean switchAfter = payload.optBoolean("switchAfter", true);
            final AccountOAuthServer.PreparedFlow flow = oauthServer.prepare(
                    clientKey, switchAfter, createOAuthCallbackListener());

            boolean launched = launchBrowserOnMainThread(flow.authUrl);

            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("authUrl", flow.authUrl);
            resp.put("launched", launched);
            return resp.toString();
        } catch (Throwable t) {
            return errorJson("Failed to start OAuth login: " + safeMsg(t));
        }
    }

    public String submitOAuthCodeJson(String payloadJson) {
        try {
            JSONObject payload = parsePayload(payloadJson);
            String input = payload.optString("input", "").trim();
            if (input.isEmpty()) {
                return errorJson("Please enter a callback URL or authorization code");
            }
            AccountOAuthServer.ParsedManualInput parsed = AccountOAuthServer.parseManualInput(input);
            if (parsed == null || parsed.code == null || parsed.code.isEmpty()) {
                return errorJson("Could not extract an authorization code from input");
            }

            AccountOAuthServer.PreparedFlow flow = oauthServer.getActiveFlow();
            if (flow == null) {
                return errorJson("No active OAuth session. Reopen Add Account to prepare a fresh sign-in link.");
            }
            if (parsed.state != null && !parsed.state.isEmpty() && !flow.state.equals(parsed.state)) {
                return errorJson("OAuth state mismatch. Please paste the callback URL from the current sign-in session.");
            }

            String clientKey = payload.has("clientKey") && !payload.isNull("clientKey")
                    ? GoogleOAuthClient.normalizeClientKey(payload.optString("clientKey", flow.clientKey))
                    : flow.clientKey;
            boolean switchAfter = payload.has("switchAfter")
                    ? payload.optBoolean("switchAfter", flow.switchAfter)
                    : flow.switchAfter;
            String redirectUri = flow.redirectUri;

            oauthServer.cancel();
            return completeOAuthExchange(parsed.code, redirectUri, clientKey, switchAfter).toString();
        } catch (Throwable t) {
            return errorJson("Failed to complete OAuth sign-in: " + safeMsg(t));
        }
    }

    public String cancelOAuthJson() {
        try {
            oauthServer.cancel();
            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            return resp.toString();
        } catch (Throwable t) {
            return errorJson("Failed to cancel OAuth: " + safeMsg(t));
        }
    }

    public String importRefreshTokensJson(String payloadJson) {
        try {
            JSONObject payload = parsePayload(payloadJson);
            String input = payload.optString("input", "").trim();
            if (input.isEmpty()) {
                return errorJson("Please paste at least one refresh token or encrypted accounts backup");
            }
            if (input.startsWith("{")) {
                try {
                    JSONObject maybeEnv = new JSONObject(input);
                    if (EXPORT_FORMAT.equals(maybeEnv.optString("format", ""))) {
                        String passphrase = payload.optString("passphrase", "");
                        if (passphrase.isEmpty()) {
                            return errorJsonWithCode("PASSPHRASE_REQUIRED",
                                    "Passphrase required to decrypt encrypted accounts backup");
                        }
                        try {
                            input = decryptExportEnvelope(maybeEnv, passphrase);
                        } catch (Exception decErr) {
                            return errorJsonWithCode("DECRYPT_FAILED",
                                    "Failed to decrypt accounts backup: incorrect passphrase or corrupted data");
                        }
                    }
                } catch (Exception ignored) {
                }
            }
            String clientKey = GoogleOAuthClient.normalizeClientKey(payload.optString("clientKey", null));
            boolean switchAfter = payload.optBoolean("switchAfter", false);

            List<ImportEntry> entries = parseImportEntries(input);
            if (entries.isEmpty()) {
                return errorJson("No valid refresh tokens found in input");
            }

            int importedCount = 0;
            JSONArray failed = new JSONArray();
            AccountVault.AccountRecord lastImported = null;

            for (ImportEntry entry : entries) {
                try {
                    GoogleOAuthClient.TokenResult tr = oauthClient.refreshToken(entry.refreshToken, clientKey);
                    AccountVault.AccountRecord rec = buildRecordFromTokenResult(tr, entry.emailHint);
                    lastImported = vault.upsertAccount(rec, false);
                    importedCount++;
                } catch (Throwable itemErr) {
                    JSONObject failObj = new JSONObject();
                    failObj.put("input", entry.emailHint != null && !entry.emailHint.isEmpty()
                            ? entry.emailHint : maskToken(entry.refreshToken));
                    failObj.put("error", safeMsg(itemErr));
                    failed.put(failObj);
                }
            }

            boolean switched = false;
            String csrfToken = null;
            boolean reloaded = false;
            if (switchAfter && lastImported != null) {
                JSONObject sw = performSwitchAccount(lastImported.id);
                if (sw.optBoolean("ok", false)) {
                    switched = true;
                    csrfToken = sw.optString("csrfToken", null);
                    reloaded = sw.optBoolean("reloaded", false);
                }
            }

            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("imported", importedCount);
            resp.put("failed", failed);
            resp.put("switched", switched);
            if (csrfToken != null && !csrfToken.isEmpty()) {
                resp.put("csrfToken", csrfToken);
            }
            if (reloaded) {
                resp.put("reloaded", true);
            }
            resp.put("accounts", vault.buildAccountsSummaryArray());
            return resp.toString();
        } catch (Throwable t) {
            return errorJson("Failed to import refresh tokens: " + safeMsg(t));
        }
    }

    public String switchAccountJson(String payloadJson) {
        try {
            JSONObject payload = parsePayload(payloadJson);
            String id = payload.optString("id", "").trim();
            if (id.isEmpty()) {
                return errorJson("Missing account id");
            }
            return performSwitchAccount(id, payload.optBoolean("automatic", false) ? payload.optString("nonce", "") : null).toString();
        } catch (Throwable t) {
            return errorJson("Failed to switch account: " + safeMsg(t));
        }
    }

    /** Metadata-only quota handoff control. Existing OAuth credentials are never returned. */
    public String quotaFailoverJson(String payloadJson) {
        synchronized (switchLock) {
            try {
                if (payloadJson != null && payloadJson.length() > 4096) return errorJson("INVALID_HANDOFF_REQUEST");
                return new QuotaFailover(appContext, vault).command(parsePayload(payloadJson)).toString();
            } catch (Exception error) { return errorJson("QUOTA_HANDOFF_REJECTED"); }
        }
    }

    public String deleteAccountJson(String payloadJson) {
        try {
            JSONObject payload = parsePayload(payloadJson);
            String id = payload.optString("id", "").trim();
            if (id.isEmpty()) {
                return errorJson("Missing account id");
            }
            vault.deleteAccount(id);
            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("accounts", vault.buildAccountsSummaryArray());
            return resp.toString();
        } catch (Throwable t) {
            return errorJson("Failed to delete account: " + safeMsg(t));
        }
    }

    public String exportAccountsJson() {
        return errorJsonWithCode("PASSPHRASE_REQUIRED",
                "Passphrase required (minimum " + EXPORT_MIN_PASSPHRASE_LEN
                        + " characters) to export encrypted accounts.");
    }

    public String exportAccountsJson(String payloadJson) {
        try {
            JSONObject payload = parsePayload(payloadJson);
            String passphrase = payload.optString("passphrase", "");
            if (passphrase.length() < EXPORT_MIN_PASSPHRASE_LEN) {
                return errorJsonWithCode("WEAK_PASSPHRASE",
                        "Passphrase must be at least " + EXPORT_MIN_PASSPHRASE_LEN + " characters.");
            }
            vault.syncFromActiveTokenFile(null, oauthClient, false);
            if (vault.isVaultLockedError()) {
                return errorJsonWithCode("VAULT_LOCKED",
                        vault.getLastLoadError() != null ? vault.getLastLoadError() : "Vault is locked");
            }
            JSONArray arr = vault.buildExportArray();
            String plainText = arr.toString(2);
            JSONObject envelope = encryptExportEnvelope(plainText, passphrase);

            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("encrypted", true);
            resp.put("format", EXPORT_FORMAT);
            resp.put("schemaVersion", EXPORT_SCHEMA_VERSION);
            resp.put("count", arr.length());
            resp.put("payloadSha256", envelope.optString("payloadSha256", ""));
            resp.put("json", envelope.toString(2));
            resp.put("warning", "Encrypted with your passphrase; store securely. Device Keystore keys are not transferable across devices.");
            return resp.toString();
        } catch (Throwable t) {
            return errorJson("Failed to export accounts: " + safeMsg(t));
        }
    }

    public static JSONObject encryptExportEnvelope(String plainText, String passphrase) throws Exception {
        if (passphrase == null || passphrase.length() < EXPORT_MIN_PASSPHRASE_LEN) {
            throw new IllegalArgumentException("Passphrase must be at least " + EXPORT_MIN_PASSPHRASE_LEN + " characters");
        }
        byte[] plainBytes = (plainText != null ? plainText : "[]").getBytes(StandardCharsets.UTF_8);
        String payloadSha256 = Sha256.of(new ByteArrayInputStream(plainBytes));

        SecureRandom rng = new SecureRandom();
        byte[] salt = new byte[EXPORT_SALT_BYTES];
        byte[] iv = new byte[EXPORT_IV_BYTES];
        rng.nextBytes(salt);
        rng.nextBytes(iv);

        byte[] keyBytes = deriveExportKey(passphrase, salt, EXPORT_KDF_ITERATIONS);
        try {
            SecretKeySpec keySpec = new SecretKeySpec(keyBytes, "AES");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, keySpec, new GCMParameterSpec(EXPORT_GCM_TAG_BITS, iv));
            cipher.updateAAD(EXPORT_AAD.getBytes(StandardCharsets.UTF_8));
            byte[] ciphertext = cipher.doFinal(plainBytes);

            JSONObject env = new JSONObject();
            env.put("format", EXPORT_FORMAT);
            env.put("schemaVersion", EXPORT_SCHEMA_VERSION);
            env.put("kdf", EXPORT_KDF);
            env.put("iterations", EXPORT_KDF_ITERATIONS);
            env.put("salt", Base64.encodeToString(salt, Base64.NO_WRAP));
            env.put("alg", "AES-256-GCM");
            env.put("iv", Base64.encodeToString(iv, Base64.NO_WRAP));
            env.put("payloadSha256", payloadSha256);
            env.put("ciphertext", Base64.encodeToString(ciphertext, Base64.NO_WRAP));
            return env;
        } finally {
            Arrays.fill(keyBytes, (byte) 0);
        }
    }

    public static String decryptExportEnvelope(JSONObject env, String passphrase) throws Exception {
        if (env == null || !EXPORT_FORMAT.equals(env.optString("format", ""))) {
            throw new IOException("Invalid encrypted accounts format");
        }
        int sv = env.optInt("schemaVersion", -1);
        if (sv != EXPORT_SCHEMA_VERSION) {
            throw new IOException("Unsupported encrypted accounts schemaVersion: " + sv);
        }
        String kdf = env.optString("kdf", "");
        if (!EXPORT_KDF.equals(kdf)) {
            throw new IOException("Unsupported KDF: " + kdf);
        }
        int iterations = env.optInt("iterations", 0);
        if (iterations < 10_000 || iterations > 1_000_000) {
            throw new IOException("Invalid KDF iterations: " + iterations);
        }
        if (passphrase == null || passphrase.isEmpty()) {
            throw new IOException("Passphrase required");
        }
        byte[] salt = Base64.decode(env.getString("salt"), Base64.NO_WRAP);
        byte[] iv = Base64.decode(env.getString("iv"), Base64.NO_WRAP);
        byte[] ct = Base64.decode(env.getString("ciphertext"), Base64.NO_WRAP);
        String expectedSha = env.optString("payloadSha256", "");

        byte[] keyBytes = deriveExportKey(passphrase, salt, iterations);
        try {
            SecretKeySpec keySpec = new SecretKeySpec(keyBytes, "AES");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, keySpec, new GCMParameterSpec(EXPORT_GCM_TAG_BITS, iv));
            cipher.updateAAD(EXPORT_AAD.getBytes(StandardCharsets.UTF_8));
            byte[] plainBytes = cipher.doFinal(ct);
            if (!expectedSha.isEmpty()) {
                String actualSha = Sha256.of(new ByteArrayInputStream(plainBytes));
                if (!MessageDigest.isEqual(
                        expectedSha.toLowerCase(java.util.Locale.US).getBytes(StandardCharsets.UTF_8),
                        actualSha.toLowerCase(java.util.Locale.US).getBytes(StandardCharsets.UTF_8))) {
                    throw new IOException("Encrypted accounts payload SHA-256 mismatch");
                }
            }
            return new String(plainBytes, StandardCharsets.UTF_8);
        } finally {
            Arrays.fill(keyBytes, (byte) 0);
        }
    }

    private static byte[] deriveExportKey(String passphrase, byte[] salt, int iterations) throws Exception {
        char[] chars = passphrase.toCharArray();
        PBEKeySpec spec = new PBEKeySpec(chars, salt, iterations, EXPORT_KEY_BITS);
        try {
            SecretKeyFactory skf = SecretKeyFactory.getInstance(EXPORT_KDF);
            return skf.generateSecret(spec).getEncoded();
        } finally {
            spec.clearPassword();
            Arrays.fill(chars, '\0');
        }
    }

    public String refreshAccountTokenJson(String payloadJson) {
        try {
            JSONObject payload = parsePayload(payloadJson);
            String id = payload.optString("id", "").trim();
            if (id.isEmpty()) {
                return errorJson("Missing account id");
            }
            AccountVault.AccountRecord existing = vault.getAccountById(id);
            if (existing == null) {
                return errorJson("Account not found");
            }
            if (existing.refreshToken == null || existing.refreshToken.isEmpty()) {
                return errorJson("This account has no refresh token saved");
            }

            GoogleOAuthClient.TokenResult tr = oauthClient.refreshToken(
                    existing.refreshToken, existing.oauthClientKey);
            existing.accessToken = tr.accessToken;
            if (tr.refreshToken != null && !tr.refreshToken.isEmpty()) {
                existing.refreshToken = tr.refreshToken;
            }
            if (tr.idToken != null && !tr.idToken.isEmpty()) {
                existing.idToken = tr.idToken;
            }
            existing.expiryMs = tr.expiryMs;
            existing.oauthClientKey = tr.clientKey;

            populateProfileBestEffort(existing);
            populateTierBestEffort(existing);

            boolean isActive = vault.isActiveAccount(existing.id);
            if (isActive) {
                try {
                    String storedJson = vault.buildStoredTokenJson(existing);
                    vault.writeActiveTokenFileAtomic(storedJson);
                    existing.rawStoredTokenJson = storedJson;
                } catch (Exception e) {
                    Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.ACTIVE_TOKEN_WRITE));
                }
            }

            AccountVault.AccountRecord saved = vault.upsertAccount(existing, isActive);
            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("account", saved.toSummaryJson(isActive));
            resp.put("accounts", vault.buildAccountsSummaryArray());
            return resp.toString();
        } catch (Throwable t) {
            return errorJson("Failed to refresh token: " + safeMsg(t));
        }
    }

    private AccountOAuthServer.CallbackListener createOAuthCallbackListener() {
        return new AccountOAuthServer.CallbackListener() {
            @Override
            public void onOAuthCodeReceived(String code, String redirectUri,
                                            String clientKey, boolean switchAfter) {
                JSONObject result;
                try {
                    result = completeOAuthExchange(code, redirectUri, clientKey, switchAfter);
                } catch (Throwable t) {
                    result = errorJsonObject("OAuth completion failed: " + safeMsg(t));
                }
                bringMainActivityToForeground();
                notifyWebOAuthResult(result.toString());
            }

            @Override
            public void onOAuthCallbackError(String errorMessage) {
                bringMainActivityToForeground();
                notifyWebOAuthResult(errorJson("Google sign-in failed: " + errorMessage));
            }
        };
    }

    private JSONObject completeOAuthExchange(String code, String redirectUri,
                                             String clientKey, boolean switchAfter) throws Exception {
        GoogleOAuthClient.TokenResult tr = oauthClient.exchangeCode(code, redirectUri, clientKey);
        AccountVault.AccountRecord rec = buildRecordFromTokenResult(tr, null);
        AccountVault.AccountRecord saved = vault.upsertAccount(rec, false);

        boolean switched = false;
        String csrfToken = null;
        boolean reloaded = false;
        if (switchAfter) {
            JSONObject switchResult = performSwitchAccount(saved.id);
            if (!switchResult.optBoolean("ok", false)) {
                // Account was saved, even if switch failed; return informative result
                JSONObject partial = new JSONObject();
                partial.put("ok", true);
                partial.put("switched", false);
                partial.put("switchError", switchResult.optString("error", "Switch failed"));
                partial.put("account", saved.toSummaryJson(vault.isActiveAccount(saved.id)));
                partial.put("accounts", vault.buildAccountsSummaryArray());
                return partial;
            }
            switched = true;
            csrfToken = switchResult.optString("csrfToken", null);
            reloaded = switchResult.optBoolean("reloaded", false);
            saved = vault.getAccountById(saved.id);
            if (saved == null) {
                saved = rec;
            }
        }

        JSONObject resp = new JSONObject();
        resp.put("ok", true);
        resp.put("switched", switched);
        if (csrfToken != null && !csrfToken.isEmpty()) {
            resp.put("csrfToken", csrfToken);
        }
        if (reloaded) {
            resp.put("reloaded", true);
        }
        resp.put("account", saved.toSummaryJson(vault.isActiveAccount(saved.id)));
        resp.put("accounts", vault.buildAccountsSummaryArray());
        return resp;
    }

    private JSONObject performSwitchAccount(String accountId) { return performSwitchAccount(accountId, null); }

    private JSONObject performSwitchAccount(String accountId, String automaticNonce) {
        synchronized (switchLock) {
            try {
                AccountVault.AccountRecord rec = vault.getAccountById(accountId);
                if (rec == null) {
                    return errorJsonObject("Account not found");
                }

                if (automaticNonce != null && (!new QuotaFailover(appContext, vault).permitsSwitch(automaticNonce, accountId)
                        || !com.agy.core.CoreReadyProbe.isIdleForHealing(appContext))) {
                    return errorJsonObject("AUTOMATIC_SWITCH_NOT_QUIESCENT_OR_STALE");
                }
                long now = System.currentTimeMillis();
                boolean needsRefresh = rec.accessToken == null || rec.accessToken.isEmpty()
                        || rec.expiryMs <= 0L
                        || (rec.expiryMs - now) < TOKEN_REFRESH_SKEW_MS;

                if (needsRefresh && rec.refreshToken != null && !rec.refreshToken.isEmpty()) {
                    try {
                        GoogleOAuthClient.TokenResult tr = oauthClient.refreshToken(
                                rec.refreshToken, rec.oauthClientKey);
                        rec.accessToken = tr.accessToken;
                        if (tr.refreshToken != null && !tr.refreshToken.isEmpty()) {
                            rec.refreshToken = tr.refreshToken;
                        }
                        if (tr.idToken != null && !tr.idToken.isEmpty()) {
                            rec.idToken = tr.idToken;
                        }
                        rec.expiryMs = tr.expiryMs;
                        rec.oauthClientKey = tr.clientKey;
                        populateProfileBestEffort(rec);
                        rec = vault.upsertAccount(rec, false);
                    } catch (Exception refreshErr) {
                        boolean stillUsable = rec.accessToken != null && !rec.accessToken.isEmpty()
                                && rec.expiryMs > now;
                        if (!stillUsable) {
                            return errorJsonObject("Failed to refresh token before switching: " + safeMsg(refreshErr));
                        }
                        Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                                com.agy.oauth.CoreAuthFilePolicy.Failure.REFRESH_FALLBACK));
                    }
                }

                if (rec.accessToken == null || rec.accessToken.isEmpty()) {
                    return errorJsonObject("Account has no valid access token or refresh token");
                }

                final String storedJson = vault.buildStoredTokenJson(rec);
                vault.writeActiveTokenFileAtomic(storedJson);

                final Runnable reassertToken = new Runnable() {
                    @Override
                    public void run() {
                        try {
                            vault.writeActiveTokenFileAtomic(storedJson);
                        } catch (IOException e) {
                            Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.TOKEN_REASSERT));
                        }
                    }
                };

                boolean ready = restartCoreAndWaitReady(reassertToken, CORE_RESTART_TIMEOUT_MS);
                AccountVault.AccountRecord activeSaved = vault.markActiveAndSave(rec.id, storedJson);
                if (activeSaved == null) {
                    activeSaved = rec;
                }

                if (!ready) {
                    return errorJsonObject("Token switched, but core server restart timed out. Please wait a moment or reload.");
                }

                JSONObject resp = new JSONObject();
                resp.put("ok", true);
                resp.put("account", activeSaved.toSummaryJson(true));
                resp.put("accounts", vault.buildAccountsSummaryArray());
                if (CoreRuntimeState.csrfToken != null) {
                    resp.put("csrfToken", CoreRuntimeState.csrfToken);
                }
                // CoreProcessSupervisor incremented readyGeneration -> MainActivity.watchCore() reloads WebView
                resp.put("reloaded", true);
                return resp;
            } catch (Throwable t) {
                return errorJsonObject("Account switch failed: " + safeMsg(t));
            }
        }
    }

    private boolean restartCoreAndWaitReady(Runnable reassertToken, long timeoutMs) {
        CoreServerService service = CoreServerService.activeInstance();
        if (service != null) {
            return service.restartCoreForAccountSwitch(reassertToken, timeoutMs);
        }

        // Fallback if CoreServerService is not active yet
        int prevGen = CoreRuntimeState.readyGeneration;
        CoreServiceLauncher.stop(appContext);
        try {
            Thread.sleep(300L);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }
        reassertToken.run();
        try {
            CoreServiceLauncher.start(appContext);
        } catch (Exception e) {
            Log.e(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.CORE_RESTART));
            return false;
        }
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            if (CoreRuntimeState.serverUrl != null && CoreRuntimeState.readyGeneration > prevGen) {
                return true;
            }
            try {
                Thread.sleep(150L);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return CoreRuntimeState.serverUrl != null;
    }

    private AccountVault.AccountRecord buildRecordFromTokenResult(GoogleOAuthClient.TokenResult tr,
                                                                  String emailHint) {
        AccountVault.AccountRecord rec = new AccountVault.AccountRecord();
        rec.accessToken = tr.accessToken;
        rec.refreshToken = tr.refreshToken;
        rec.idToken = tr.idToken;
        rec.expiryMs = tr.expiryMs;
        rec.oauthClientKey = tr.clientKey;
        rec.authMethod = GoogleOAuthClient.CLIENT_KEY_GCP.equals(tr.clientKey) ? "enterprise" : "consumer";
        rec.email = emailHint;
        rec.lastUsedAt = System.currentTimeMillis();

        populateProfileBestEffort(rec);
        populateTierBestEffort(rec);
        return rec;
    }

    private static void applyRefreshedToken(AccountVault.AccountRecord record,
                                            GoogleOAuthClient.TokenResult token) {
        record.accessToken = token.accessToken;
        if (token.refreshToken != null && !token.refreshToken.isEmpty()) {
            record.refreshToken = token.refreshToken;
        }
        if (token.idToken != null && !token.idToken.isEmpty()) {
            record.idToken = token.idToken;
        }
        record.expiryMs = token.expiryMs;
        record.oauthClientKey = token.clientKey;
    }

    private static final class TierRefreshOutcome {
        boolean tokenRefreshed;
        int httpStatus;
        String tierResult = "none";
    }

    private TierRefreshOutcome populateTierWith401Retry(AccountVault.AccountRecord updated,
                                                        boolean tokenRefreshed) {
        TierRefreshOutcome outcome = new TierRefreshOutcome();
        outcome.tokenRefreshed = tokenRefreshed;
        if (updated == null || updated.accessToken == null || updated.accessToken.isEmpty()) {
            return outcome;
        }
        try {
            GoogleOAuthClient.TierLookupResult lookup;
            try {
                lookup = oauthClient.fetchUserTierWithStatus(
                        updated.accessToken, updated.oauthClientKey);
            } catch (GoogleOAuthClient.OAuthException unauthorized) {
                if (!shouldRefreshAfterQuota401(unauthorized.httpStatus, outcome.tokenRefreshed,
                        updated.refreshToken)) {
                    throw unauthorized;
                }
                GoogleOAuthClient.TokenResult token = oauthClient.refreshToken(
                        updated.refreshToken, updated.oauthClientKey);
                applyRefreshedToken(updated, token);
                outcome.tokenRefreshed = true;
                populateProfileBestEffort(updated);
                lookup = oauthClient.fetchUserTierWithStatus(
                        updated.accessToken, updated.oauthClientKey);
            }
            outcome.httpStatus = lookup.httpStatus;
            if (lookup.tier != null && !lookup.tier.trim().isEmpty()) {
                String normalized = lookup.tier.trim();
                updated.tier = normalized;
                outcome.tierResult = normalized;
            } else {
                outcome.tierResult = "none";
            }
        } catch (Exception failure) {
            if (failure instanceof GoogleOAuthClient.OAuthException) {
                outcome.httpStatus = ((GoogleOAuthClient.OAuthException) failure).httpStatus;
            }
            // Best-effort only: preserve existing non-empty tier on transient failure.
            outcome.tierResult = "error";
        }
        return outcome;
    }

    private void populateTierBestEffort(AccountVault.AccountRecord rec) {
        if (rec == null || rec.accessToken == null || rec.accessToken.isEmpty()) {
            return;
        }
        try {
            String tier = oauthClient.fetchUserTier(rec.accessToken, rec.oauthClientKey);
            if (tier != null && !tier.trim().isEmpty()) {
                rec.tier = tier.trim();
            }
        } catch (Exception ignored) {
            // Best-effort only: preserve existing non-empty tier on transient failure.
        }
    }

    private void populateProfileBestEffort(AccountVault.AccountRecord rec) {
        if (rec.idToken != null) {
            GoogleOAuthClient.UserInfo jwtInfo = GoogleOAuthClient.decodeJwtProfile(rec.idToken);
            if (jwtInfo != null) {
                if (jwtInfo.email != null) rec.email = jwtInfo.email;
                if (jwtInfo.name != null) rec.name = jwtInfo.name;
                if (jwtInfo.picture != null) rec.picture = jwtInfo.picture;
            }
        }
        if (rec.accessToken != null) {
            try {
                GoogleOAuthClient.UserInfo info = oauthClient.fetchUserInfo(rec.accessToken);
                if (info != null) {
                    if (info.email != null) rec.email = info.email;
                    if (info.name != null) rec.name = info.name;
                    if (info.picture != null) rec.picture = info.picture;
                }
            } catch (Exception e) {
                Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.USERINFO));
            }
        }
    }

    private boolean launchBrowserOnMainThread(final String url) {
        final AtomicBoolean result = new AtomicBoolean(false);
        final CountDownLatch latch = new CountDownLatch(1);
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    Context target = (MainActivity.activeActivity != null
                            && !MainActivity.activeActivity.isFinishing())
                            ? MainActivity.activeActivity : appContext;
                    result.set(customTabLauncher.openInBrowser(target, url));
                } catch (Throwable t) {
                    Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.BROWSER_LAUNCH));
                    result.set(false);
                } finally {
                    latch.countDown();
                }
            }
        });
        try {
            latch.await(3000L, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }
        return result.get();
    }

    private void bringMainActivityToForeground() {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    Intent intent = new Intent(appContext, MainActivity.class);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                            | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                            | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    appContext.startActivity(intent);
                } catch (Throwable t) {
                    Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.FOREGROUND));
                }
            }
        });
    }

    private void notifyWebOAuthResult(final String resultJson) {
        final MainActivity act = MainActivity.activeActivity;
        if (act != null) {
            act.evaluateJs("window.__agyOnAccountOAuthResult&&window.__agyOnAccountOAuthResult("
                    + JSONObject.quote(resultJson) + ");");
        }
    }

    private static final class ImportEntry {
        final String refreshToken;
        final String emailHint;

        ImportEntry(String refreshToken, String emailHint) {
            this.refreshToken = refreshToken;
            this.emailHint = emailHint;
        }
    }

    /**
     * Parses a single {@code 1//...} token, multi-line tokens, or an
     * Antigravity-Manager JSON array {@code [{"email":"...","refresh_token":"..."}]}.
     */
    private static List<ImportEntry> parseImportEntries(String input) {
        Map<String, ImportEntry> dedup = new LinkedHashMap<String, ImportEntry>();
        String trimmed = input.trim();

        // 1. Try JSON array or JSON object
        if (trimmed.startsWith("[")) {
            try {
                JSONArray arr = new JSONArray(trimmed);
                for (int i = 0; i < arr.length(); i++) {
                    Object item = arr.opt(i);
                    if (item instanceof JSONObject) {
                        JSONObject obj = (JSONObject) item;
                        String rt = extractRefreshTokenFromJson(obj);
                        String email = obj.optString("email", "").trim();
                        if (rt != null && !rt.isEmpty() && !dedup.containsKey(rt)) {
                            dedup.put(rt, new ImportEntry(rt, email.isEmpty() ? null : email));
                        }
                    } else if (item instanceof String) {
                        String rt = ((String) item).trim();
                        if (!rt.isEmpty() && !dedup.containsKey(rt)) {
                            dedup.put(rt, new ImportEntry(rt, null));
                        }
                    }
                }
                if (!dedup.isEmpty()) {
                    return new ArrayList<ImportEntry>(dedup.values());
                }
            } catch (Exception ignored) {
            }
        } else if (trimmed.startsWith("{")) {
            try {
                JSONObject obj = new JSONObject(trimmed);
                String rt = extractRefreshTokenFromJson(obj);
                String email = obj.optString("email", "").trim();
                if (rt != null && !rt.isEmpty()) {
                    dedup.put(rt, new ImportEntry(rt, email.isEmpty() ? null : email));
                    return new ArrayList<ImportEntry>(dedup.values());
                }
            } catch (Exception ignored) {
            }
        }

        // 2. Regex scan for Google refresh tokens (1//...)
        Matcher m = REFRESH_TOKEN_PATTERN.matcher(trimmed);
        while (m.find()) {
            String rt = m.group().trim();
            if (!rt.isEmpty() && !dedup.containsKey(rt)) {
                dedup.put(rt, new ImportEntry(rt, null));
            }
        }
        if (!dedup.isEmpty()) {
            return new ArrayList<ImportEntry>(dedup.values());
        }

        // 3. Fallback: line-by-line non-empty tokens
        String[] lines = trimmed.split("\\r?\\n");
        for (String line : lines) {
            String t = line.trim();
            if (!t.isEmpty() && !t.startsWith("#") && !dedup.containsKey(t)) {
                dedup.put(t, new ImportEntry(t, null));
            }
        }
        return new ArrayList<ImportEntry>(dedup.values());
    }

    private static String extractRefreshTokenFromJson(JSONObject obj) {
        if (obj == null) return null;
        String rt = obj.optString("refresh_token", "").trim();
        if (!rt.isEmpty()) return rt;
        rt = obj.optString("refreshToken", "").trim();
        if (!rt.isEmpty()) return rt;
        JSONObject nested = obj.optJSONObject("token");
        if (nested != null) {
            rt = nested.optString("refresh_token", "").trim();
            if (!rt.isEmpty()) return rt;
        }
        return null;
    }

    public static String maskToken(String token) {
        if (token == null || token.length() <= 4) {
            return "***";
        }
        return "***" + token.substring(token.length() - 4);
    }

    private static JSONObject parsePayload(String payloadJson) {
        if (payloadJson == null || payloadJson.trim().isEmpty()) {
            return new JSONObject();
        }
        try {
            return new JSONObject(payloadJson);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private static String safeMsg(Throwable t) {
        if (t == null) return "Unknown error";
        String m = t.getMessage();
        String raw = (m != null && !m.trim().isEmpty()) ? m.trim() : t.getClass().getSimpleName();
        return SensitiveDataRedactor.redactLine(raw);
    }

    private static JSONObject errorJsonObject(String message) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("ok", false);
            obj.put("error", message != null ? SensitiveDataRedactor.redactLine(message) : "Unknown error");
        } catch (Exception ignored) {
        }
        return obj;
    }

    private static String errorJson(String message) {
        return errorJsonObject(message).toString();
    }

    private static String errorJsonWithCode(String code, String message) {
        JSONObject obj = errorJsonObject(message);
        try {
            obj.put("code", code);
        } catch (Exception ignored) {
        }
        return obj.toString();
    }
}
