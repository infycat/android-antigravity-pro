package com.agy.accounts;

import android.content.Context;
import android.util.Base64;
import android.util.Log;

import com.agy.oauth.OAuthConstants;
import com.agy.oauth.OAuthTokenStore;
import com.agy.util.SensitiveDataRedactor;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;

/**
 * Atomic Keystore-encrypted vault storing saved Antigravity accounts at
 * {@code <filesDir>/.gemini/agy-accounts/accounts.vault.enc} + secret-free
 * {@code accounts-summary.json}, synchronized with the standalone
 * {@code language_server} token file
 * {@code <filesDir>/.gemini/jetski-standalone-oauth-token}.
 */
public final class AccountVault {

    private static final String TAG = "AccountVault";
    private static final String VAULT_SUBDIR = "agy-accounts";
    private static final String VAULT_FILENAME = "accounts.json";
    private static final String VAULT_ENC_FILENAME = "accounts.vault.enc";
    private static final String VAULT_SUMMARY_FILENAME = "accounts-summary.json";
    private static final int LEGACY_VAULT_VERSION = 1;
    private static final int VAULT_VERSION = 2;
    public static final String VAULT_AAD = "agy-vault-v2|accounts-secrets";

    private final Context appContext;
    private final VaultCryptoProvider crypto;
    private static final Object PROCESS_LOCK = new Object();
    private final Object lock = PROCESS_LOCK;
    private String loadedFingerprint;

    private String activeAccountId;
    private final List<AccountRecord> accounts = new ArrayList<AccountRecord>();
    private boolean loaded = false;
    private boolean vaultLockedError = false;
    private String lastLoadError = null;

    public static final class QuotaInfo {
        public Double gemini5h;
        public Double geminiWeekly;
        public Double claude5h;
        public Double claudeWeekly;
        public long updatedAt;

        public boolean hasAnyValue() {
            return gemini5h != null || geminiWeekly != null
                    || claude5h != null || claudeWeekly != null;
        }

        public QuotaInfo copy() {
            QuotaInfo q = new QuotaInfo();
            q.gemini5h = this.gemini5h;
            q.geminiWeekly = this.geminiWeekly;
            q.claude5h = this.claude5h;
            q.claudeWeekly = this.claudeWeekly;
            q.updatedAt = this.updatedAt;
            return q;
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                if (gemini5h != null) obj.put("gemini5h", gemini5h.doubleValue());
                if (geminiWeekly != null) obj.put("geminiWeekly", geminiWeekly.doubleValue());
                if (claude5h != null) obj.put("claude5h", claude5h.doubleValue());
                if (claudeWeekly != null) obj.put("claudeWeekly", claudeWeekly.doubleValue());
                if (updatedAt > 0) obj.put("updatedAt", updatedAt);
            } catch (Exception ignored) {
            }
            return obj;
        }

        public static QuotaInfo fromJson(JSONObject obj) {
            if (obj == null) {
                return null;
            }
            QuotaInfo q = new QuotaInfo();
            q.gemini5h = optDoubleObj(obj, "gemini5h");
            q.geminiWeekly = optDoubleObj(obj, "geminiWeekly");
            q.claude5h = optDoubleObj(obj, "claude5h");
            q.claudeWeekly = optDoubleObj(obj, "claudeWeekly");
            q.updatedAt = obj.optLong("updatedAt", 0L);
            if (!q.hasAnyValue() && q.updatedAt <= 0L) {
                return null;
            }
            if (q.updatedAt <= 0L) {
                q.updatedAt = System.currentTimeMillis();
            }
            return q;
        }
    }

    public static final class AccountRecord {
        public String id;
        public String email;
        public String name;
        public String picture;
        public String tier;
        public String customLabel;
        public String accessToken;
        public String refreshToken;
        public long expiryMs;
        public String idToken;
        public String authMethod;
        public String oauthClientKey;
        public String rawStoredTokenJson;
        public QuotaInfo quota;
        public long createdAt;
        public long lastUsedAt;

        public AccountRecord copy() {
            AccountRecord r = new AccountRecord();
            r.id = this.id;
            r.email = this.email;
            r.name = this.name;
            r.picture = this.picture;
            r.tier = this.tier;
            r.customLabel = this.customLabel;
            r.accessToken = this.accessToken;
            r.refreshToken = this.refreshToken;
            r.expiryMs = this.expiryMs;
            r.idToken = this.idToken;
            r.authMethod = this.authMethod;
            r.oauthClientKey = this.oauthClientKey;
            r.rawStoredTokenJson = this.rawStoredTokenJson;
            r.quota = this.quota != null ? this.quota.copy() : null;
            r.createdAt = this.createdAt;
            r.lastUsedAt = this.lastUsedAt;
            return r;
        }

        public JSONObject toVaultJson() {
            JSONObject obj = new JSONObject();
            try {
                putIfNotNull(obj, "id", id);
                putIfNotNull(obj, "email", email);
                putIfNotNull(obj, "name", name);
                putIfNotNull(obj, "picture", picture);
                putIfNotNull(obj, "tier", tier);
                putIfNotNull(obj, "customLabel", customLabel);
                putIfNotNull(obj, "accessToken", accessToken);
                putIfNotNull(obj, "refreshToken", refreshToken);
                obj.put("expiryMs", expiryMs);
                putIfNotNull(obj, "idToken", idToken);
                putIfNotNull(obj, "authMethod", authMethod);
                putIfNotNull(obj, "oauthClientKey",
                        GoogleOAuthClient.normalizeClientKey(oauthClientKey));
                putIfNotNull(obj, "rawStoredTokenJson", rawStoredTokenJson);
                if (quota != null && (quota.hasAnyValue() || quota.updatedAt > 0L)) {
                    obj.put("quota", quota.toJson());
                }
                obj.put("createdAt", createdAt);
                obj.put("lastUsedAt", lastUsedAt);
            } catch (Exception ignored) {
            }
            return obj;
        }

        public static AccountRecord fromVaultJson(JSONObject obj) {
            if (obj == null) {
                return null;
            }
            AccountRecord r = new AccountRecord();
            r.id = optNonEmpty(obj, "id");
            if (r.id == null) {
                r.id = UUID.randomUUID().toString();
            }
            r.email = optNonEmpty(obj, "email");
            r.name = optNonEmpty(obj, "name");
            r.picture = optNonEmpty(obj, "picture");
            r.tier = optNonEmpty(obj, "tier");
            r.customLabel = optNonEmpty(obj, "customLabel");
            r.accessToken = optNonEmpty(obj, "accessToken");
            r.refreshToken = optNonEmpty(obj, "refreshToken");
            r.expiryMs = obj.optLong("expiryMs", 0L);
            r.idToken = optNonEmpty(obj, "idToken");
            r.authMethod = optNonEmpty(obj, "authMethod");
            r.oauthClientKey = GoogleOAuthClient.normalizeClientKey(optNonEmpty(obj, "oauthClientKey"));
            r.rawStoredTokenJson = optNonEmpty(obj, "rawStoredTokenJson");
            r.quota = QuotaInfo.fromJson(obj.optJSONObject("quota"));
            long now = System.currentTimeMillis();
            r.createdAt = obj.optLong("createdAt", now);
            r.lastUsedAt = obj.optLong("lastUsedAt", r.createdAt);
            return r;
        }

        /**
         * Safe UI summary: NEVER includes accessToken, refreshToken, idToken,
         * or rawStoredTokenJson.
         */
        public JSONObject toSummaryJson(boolean isActive) {
            JSONObject obj = new JSONObject();
            try {
                obj.put("id", id);
                obj.put("email", email != null ? email : "");
                obj.put("name", name != null ? name : "");
                obj.put("picture", picture != null ? picture : "");
                obj.put("tier", tier != null ? tier : "");
                obj.put("customLabel", customLabel != null ? customLabel : "");
                obj.put("oauthClientKey", GoogleOAuthClient.normalizeClientKey(oauthClientKey));
                obj.put("hasRefreshToken", refreshToken != null && !refreshToken.isEmpty());
                obj.put("expiryMs", expiryMs);
                obj.put("isExpired", expiryMs > 0L && expiryMs <= System.currentTimeMillis());
                obj.put("isActive", isActive);
                obj.put("createdAt", createdAt);
                obj.put("lastUsedAt", lastUsedAt);
                if (quota != null && (quota.hasAnyValue() || quota.updatedAt > 0L)) {
                    obj.put("quota", quota.toJson());
                } else {
                    obj.put("quota", JSONObject.NULL);
                }
            } catch (Exception ignored) {
            }
            return obj;
        }
    }

    public AccountVault(Context context) {
        this(context, new AndroidKeystoreVaultCrypto());
    }

    public AccountVault(Context context, VaultCryptoProvider crypto) {
        this.appContext = context.getApplicationContext();
        this.crypto = crypto != null ? crypto : new AndroidKeystoreVaultCrypto();
    }

    private File vaultDir() {
        File geminiDir = new File(appContext.getFilesDir(), OAuthConstants.TOKEN_DIR);
        return new File(geminiDir, VAULT_SUBDIR);
    }

    public File vaultFile() {
        return new File(vaultDir(), VAULT_FILENAME);
    }

    public File vaultEncryptedFile() {
        return new File(vaultDir(), VAULT_ENC_FILENAME);
    }

    public File summaryFile() {
        return new File(vaultDir(), VAULT_SUMMARY_FILENAME);
    }

    public File activeTokenFile() {
        return OAuthTokenStore.tokenFile(appContext);
    }

    public boolean isVaultLockedError() {
        synchronized (lock) {
            return vaultLockedError;
        }
    }

    public String getLastLoadError() {
        synchronized (lock) {
            return lastLoadError;
        }
    }

    private void ensureLoadedLocked() {
        try {
            VaultFileTransaction.recover(vaultDir());
            File canonical = vaultEncryptedFile();
            if (com.agy.util.IoUtil.isSymbolicLink(canonical)
                    || (canonical.exists() && (!canonical.isFile() || canonical.length() == 0L)))
                throw new IOException("Invalid encrypted vault target");
            if (!canonical.exists()) {
                File[] remnants = vaultDir().listFiles((parent, name) ->
                        name.startsWith(VAULT_ENC_FILENAME + ".bak."));
                if (remnants != null && remnants.length > 0)
                    throw new IOException("Legacy interrupted vault publication requires recovery");
            }
            String fingerprint = vaultEncryptedFile().isFile()
                    ? com.agy.util.Sha256.of(vaultEncryptedFile()) : "absent";
            if (loaded && !vaultLockedError && fingerprint.equals(loadedFingerprint)) return;
            loadedFingerprint = fingerprint;
        } catch (Exception e) {
            loaded = false;
            vaultLockedError = true;
            lastLoadError = "Vault transaction recovery requires attention; files preserved";
            accounts.clear();
            activeAccountId = null;
            return;
        }
        accounts.clear();
        activeAccountId = null;

        File encFile = vaultEncryptedFile();
        if (encFile.isFile() && encFile.length() > 0L) {
            try {
                ParsedVaultState state = readAndDecryptVaultFile(encFile);
                activeAccountId = state.activeAccountId;
                accounts.addAll(state.records);
                loaded = true;
                vaultLockedError = false;
                lastLoadError = null;
                if (!summaryFile().isFile()) {
                    try {
                        writeSummaryAtomicLocked();
                    } catch (Throwable ignored) {
                    }
                }
            } catch (Exception e) {
                // Fail closed: NEVER overwrite or delete encrypted vault on decrypt/auth/parse errors.
                loaded = false;
                vaultLockedError = true;
                lastLoadError = SensitiveDataRedactor.redactLine(
                        e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
                accounts.clear();
                activeAccountId = null;
                Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.VAULT_LOAD));
            }
            return;
        }

        File legacyFile = vaultFile();
        if (legacyFile.isFile() && legacyFile.length() > 0L) {
            try {
                migratePlaintextVaultLocked(legacyFile);
                loaded = true;
                vaultLockedError = false;
                lastLoadError = null;
            } catch (Exception e) {
                // Copy-first failure preservation: keep plaintext accounts.json 100% intact.
                loaded = false;
                vaultLockedError = true;
                lastLoadError = SensitiveDataRedactor.redactLine(
                        e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
                accounts.clear();
                activeAccountId = null;
                Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.VAULT_MIGRATION));
            }
            return;
        }

        loaded = true;
        vaultLockedError = false;
        lastLoadError = null;
    }

    private void requireUnlockedLocked() throws IOException {
        ensureLoadedLocked();
        if (vaultLockedError) {
            throw new IOException("AccountVault is locked: "
                    + (lastLoadError != null ? lastLoadError : "encrypted vault unreadable"));
        }
    }

    private static final class ParsedVaultState {
        final String activeAccountId;
        final List<AccountRecord> records;

        ParsedVaultState(String activeAccountId, List<AccountRecord> records) {
            this.activeAccountId = activeAccountId;
            this.records = records;
        }
    }

    private ParsedVaultState parsePlaintextVaultJson(String raw) throws Exception {
        if (raw == null || raw.trim().isEmpty()) {
            throw new IOException("Empty vault JSON");
        }
        String text = raw;
        if (text.charAt(0) == '\uFEFF') {
            text = text.substring(1);
        }
        JSONObject root = new JSONObject(text);
        int ver = root.optInt("version", LEGACY_VAULT_VERSION);
        if (ver < 1 || ver > VAULT_VERSION) {
            throw new IOException("Unsupported vault version: " + ver);
        }
        String activeId = optNonEmpty(root, "activeAccountId");
        JSONArray arr = root.optJSONArray("accounts");
        List<AccountRecord> list = new ArrayList<AccountRecord>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) {
                    throw new IOException("Corrupt account entry at index " + i);
                }
                AccountRecord rec = AccountRecord.fromVaultJson(item);
                if (rec != null) {
                    list.add(rec);
                }
            }
        }
        return new ParsedVaultState(activeId, list);
    }

    private ParsedVaultState readAndDecryptVaultFile(File encFile) throws Exception {
        String raw = readTextFile(encFile);
        if (raw == null || raw.trim().isEmpty()) {
            throw new IOException("Encrypted vault file is empty");
        }
        JSONObject env = new JSONObject(raw);
        int ver = env.optInt("version", -1);
        if (ver != VAULT_VERSION) {
            throw new IOException("Unsupported encrypted vault version: " + ver);
        }
        String alg = optNonEmpty(env, "alg");
        if (!"AES-256-GCM".equals(alg)) {
            throw new IOException("Unsupported encrypted vault algorithm: " + alg);
        }
        String aadStr = env.optString("aad", VAULT_AAD);
        if (!VAULT_AAD.equals(aadStr)) {
            throw new IOException("Encrypted vault AAD mismatch");
        }
        String ivB64 = optNonEmpty(env, "iv");
        String ctB64 = optNonEmpty(env, "ciphertext");
        if (ivB64 == null || ctB64 == null) {
            throw new IOException("Missing IV or ciphertext in encrypted vault");
        }
        byte[] iv = Base64.decode(ivB64, Base64.NO_WRAP);
        byte[] ct = Base64.decode(ctB64, Base64.NO_WRAP);
        String keyAlias = env.optString("keyAlias", crypto.keyAlias());
        byte[] plainBytes = crypto.decrypt(
                new VaultCryptoProvider.EncryptedPayload(iv, ct, alg, keyAlias),
                VAULT_AAD.getBytes(StandardCharsets.UTF_8));
        String plainJson = new String(plainBytes, StandardCharsets.UTF_8);
        JSONObject root = new JSONObject(plainJson);
        int innerVer = root.optInt("version", -1);
        if (innerVer != VAULT_VERSION) {
            throw new IOException("Unsupported decrypted vault version: " + innerVer);
        }
        String activeId = optNonEmpty(root, "activeAccountId");
        JSONObject secretsObj = root.optJSONObject("secrets");
        JSONArray arr = root.optJSONArray("accounts");
        List<AccountRecord> list = new ArrayList<AccountRecord>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                AccountRecord rec = AccountRecord.fromVaultJson(item);
                if (rec != null) {
                    if (secretsObj != null && rec.id != null) {
                        JSONObject sec = secretsObj.optJSONObject(rec.id);
                        if (sec != null) {
                            if (rec.accessToken == null) rec.accessToken = optNonEmpty(sec, "accessToken");
                            if (rec.refreshToken == null) rec.refreshToken = optNonEmpty(sec, "refreshToken");
                            if (rec.idToken == null) rec.idToken = optNonEmpty(sec, "idToken");
                            if (rec.rawStoredTokenJson == null) rec.rawStoredTokenJson = optNonEmpty(sec, "rawStoredTokenJson");
                        }
                    }
                    list.add(rec);
                }
            }
        }
        return new ParsedVaultState(activeId, list);
    }

    private void migratePlaintextVaultLocked(File legacyFile) throws Exception {
        String raw = readTextFile(legacyFile);
        ParsedVaultState parsed = parsePlaintextVaultJson(raw);

        activeAccountId = parsed.activeAccountId;
        accounts.clear();
        accounts.addAll(parsed.records);

        // Step 1-4: Encrypt & write staging files, verify pre-publish decrypt + deep equality,
        // atomic publish, and verify post-publish decrypt on live encrypted vault.
        saveVaultLocked();

        // Step 5: Post-publish verification on live file before touching legacy plaintext.
        ParsedVaultState postRead = readAndDecryptVaultFile(vaultEncryptedFile());
        assertVaultStatesEqual(activeAccountId, accounts, postRead.activeAccountId, postRead.records);

        // Step 6: Only after post-publish verification succeeds, zero & delete legacy accounts.json.
        retirePlaintextFile(legacyFile);
    }

    private void saveVaultLocked() throws IOException {
        try {
            saveVaultContentsLocked();
        } finally {
            // Includes failures during serialization/encryption, before staging exists.
            loaded = false;
        }
    }

    private void saveVaultContentsLocked() throws IOException {
        File dir = vaultDir();
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IOException("Could not create vault directory: " + dir.getAbsolutePath());
        }
        String encSerialized;
        String summarySerialized;
        try {
            encSerialized = buildEncryptedEnvelopeStringLocked();
            summarySerialized = buildSummaryJsonLocked().toString(2);
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IOException("Failed to serialize encrypted vault", e);
        }

        if (SensitiveDataRedactor.containsSecretMaterial(summarySerialized)) {
            throw new IOException("Refusing to write accounts-summary.json containing secret material");
        }

        File staged = File.createTempFile("agy-vault-verify-", ".tmp", dir);
        try {
            byte[] encrypted = encSerialized.getBytes(StandardCharsets.UTF_8);
            writeBytesWithSyncAndPerms(staged, encrypted);
            ParsedVaultState pre = readAndDecryptVaultFile(staged);
            assertVaultStatesEqual(activeAccountId, accounts, pre.activeAccountId, pre.records);
            VaultFileTransaction.publish(dir, encrypted,
                    summarySerialized.getBytes(StandardCharsets.UTF_8), live -> {
                        ParsedVaultState post = readAndDecryptVaultFile(live);
                        assertVaultStatesEqual(activeAccountId, accounts, post.activeAccountId, post.records);
                    });
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IOException("Encrypted vault save verification failed", e);
        } finally {
            // A failed mutation must never remain as a successful in-memory state.
            loaded = false;
            if (staged.exists()) staged.delete();
        }
    }

    private void writeSummaryAtomicLocked() throws IOException {
        try {
            String summarySerialized = buildSummaryJsonLocked().toString(2);
            if (!SensitiveDataRedactor.containsSecretMaterial(summarySerialized)) {
                writeFileAtomic(summaryFile(), summarySerialized);
            }
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IOException("Failed writing accounts summary", e);
        }
    }

    private String buildEncryptedEnvelopeStringLocked() throws Exception {
        JSONObject inner = new JSONObject();
        inner.put("version", VAULT_VERSION);
        if (activeAccountId != null && !activeAccountId.isEmpty()) {
            inner.put("activeAccountId", activeAccountId);
        }
        JSONObject secrets = new JSONObject();
        JSONArray arr = new JSONArray();
        for (AccountRecord rec : accounts) {
            arr.put(rec.toVaultJson());
            if (rec.id != null) {
                JSONObject sec = new JSONObject();
                putIfNotNull(sec, "accessToken", rec.accessToken);
                putIfNotNull(sec, "refreshToken", rec.refreshToken);
                putIfNotNull(sec, "idToken", rec.idToken);
                putIfNotNull(sec, "rawStoredTokenJson", rec.rawStoredTokenJson);
                secrets.put(rec.id, sec);
            }
        }
        inner.put("secrets", secrets);
        inner.put("accounts", arr);

        byte[] plainBytes = inner.toString().getBytes(StandardCharsets.UTF_8);
        VaultCryptoProvider.EncryptedPayload enc = crypto.encrypt(
                plainBytes, VAULT_AAD.getBytes(StandardCharsets.UTF_8));

        JSONObject env = new JSONObject();
        env.put("version", VAULT_VERSION);
        env.put("alg", enc.alg);
        env.put("keyAlias", enc.keyAlias);
        env.put("aad", VAULT_AAD);
        env.put("iv", Base64.encodeToString(enc.iv, Base64.NO_WRAP));
        env.put("ciphertext", Base64.encodeToString(enc.ciphertext, Base64.NO_WRAP));
        return env.toString(2);
    }

    private JSONObject buildSummaryJsonLocked() throws Exception {
        JSONObject root = new JSONObject();
        root.put("version", VAULT_VERSION);
        root.put("activeAccountId", activeAccountId != null ? activeAccountId : "");
        JSONArray arr = new JSONArray();
        for (AccountRecord rec : accounts) {
            boolean isActive = activeAccountId != null && activeAccountId.equals(rec.id);
            JSONObject summary = rec.toSummaryJson(isActive);
            if (rec.authMethod != null && !rec.authMethod.isEmpty()) {
                summary.put("authMethod", rec.authMethod);
            }
            arr.put(summary);
        }
        root.put("accounts", arr);
        return root;
    }

    private static void assertVaultStatesEqual(String expectedActiveId, List<AccountRecord> expected,
                                               String actualActiveId, List<AccountRecord> actual) throws IOException {
        if (!strEquals(expectedActiveId, actualActiveId)) {
            throw new IOException("Vault verification activeAccountId mismatch");
        }
        if (expected.size() != actual.size()) {
            throw new IOException("Vault verification record count mismatch: "
                    + expected.size() + " vs " + actual.size());
        }
        for (int i = 0; i < expected.size(); i++) {
            AccountRecord a = expected.get(i);
            AccountRecord b = actual.get(i);
            if (!strEquals(a.id, b.id)
                    || !strEquals(a.email, b.email)
                    || !strEquals(a.accessToken, b.accessToken)
                    || !strEquals(a.refreshToken, b.refreshToken)
                    || !strEquals(a.idToken, b.idToken)
                    || !strEquals(a.rawStoredTokenJson, b.rawStoredTokenJson)) {
                throw new IOException("Vault verification field mismatch at index " + i);
            }
        }
    }

    private static boolean strEquals(String a, String b) {
        if (a == null || a.isEmpty()) {
            return b == null || b.isEmpty();
        }
        return a.equals(b);
    }

    private static void retirePlaintextFile(File legacyFile) {
        if (legacyFile == null || !legacyFile.isFile()) {
            return;
        }
        try {
            long len = legacyFile.length();
            if (len > 0L && len <= 8L * 1024L * 1024L) {
                byte[] zeros = new byte[(int) len];
                Arrays.fill(zeros, (byte) 0);
                try (FileOutputStream out = new FileOutputStream(legacyFile)) {
                    out.write(zeros);
                    out.flush();
                    out.getFD().sync();
                }
            }
        } catch (Throwable ignored) {
        }
        //noinspection ResultOfMethodCallIgnored
        legacyFile.delete();
    }

    private static void writeBytesWithSyncAndPerms(File target, byte[] bytes) throws IOException {
        if (!com.agy.util.AtomicFileWriter.writePrivateBytes(target, bytes))
            throw new IOException("Cannot write private vault staging file");
    }

    /**
     * Reads {@code jetski-standalone-oauth-token} and optional web metadata,
     * upserting the active account into the vault. Network userinfo lookup
     * (when email is absent) happens outside the vault lock.
     */
    public AccountRecord syncFromActiveTokenFile(JSONObject webMetadata,
                                                 GoogleOAuthClient oauthClient,
                                                 boolean allowNetworkUserInfo) {
        String webEmail = optNonEmpty(webMetadata, "email");
        String webName = optNonEmpty(webMetadata, "name");
        String webPicture = optNonEmpty(webMetadata, "picture");
        String webTier = optNonEmpty(webMetadata, "tier");
        QuotaInfo webQuota = webMetadata != null
                ? QuotaInfo.fromJson(webMetadata.optJSONObject("quota")) : null;

        AccountRecord parsed = parseActiveTokenFile();
        if (parsed == null) {
            // Core is signed out; if web sent metadata for a known account, update metadata only.
            if (webEmail != null) {
                synchronized (lock) {
                    ensureLoadedLocked();
                    if (vaultLockedError) {
                        return null;
                    }
                    AccountRecord existing = findByEmailLocked(webEmail);
                    if (existing != null) {
                        applyMetadataIfPresent(existing, webName, webPicture, webTier, webQuota);
                        try {
                            saveVaultLocked();
                        } catch (IOException e) {
                            Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.VAULT_METADATA));
                        }
                        return existing.copy();
                    }
                }
            }
            return null;
        }

        // Fill email/name/picture from Web metadata if missing from stored token/JWT
        if (parsed.email == null && webEmail != null) {
            parsed.email = webEmail;
        }
        if (webName != null) {
            parsed.name = webName;
        }
        if (webPicture != null) {
            parsed.picture = webPicture;
        }
        if (webTier != null) {
            parsed.tier = webTier;
        }
        if (webQuota != null) {
            parsed.quota = webQuota;
        }

        // If still no email, check if refreshToken matches an existing vaulted account first
        if (parsed.email == null && parsed.refreshToken != null) {
            synchronized (lock) {
                ensureLoadedLocked();
                AccountRecord match = findByRefreshTokenLocked(parsed.refreshToken);
                if (match != null && match.email != null) {
                    parsed.email = match.email;
                }
            }
        }

        // Fallback to Google userinfo endpoint when email is still missing
        if (parsed.email == null && allowNetworkUserInfo
                && oauthClient != null && parsed.accessToken != null) {
            try {
                GoogleOAuthClient.UserInfo info = oauthClient.fetchUserInfo(parsed.accessToken);
                if (info != null) {
                    if (info.email != null) parsed.email = info.email;
                    if (parsed.name == null && info.name != null) parsed.name = info.name;
                    if (parsed.picture == null && info.picture != null) parsed.picture = info.picture;
                }
            } catch (Exception e) {
                Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.VAULT_USERINFO));
            }
        }

        if (parsed.email == null && parsed.refreshToken == null && parsed.accessToken == null) {
            return null;
        }

        try {
            return upsertAccount(parsed, true);
        } catch (IOException e) {
            Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.VAULT_SYNC));
            return parsed;
        }
    }

    private AccountRecord parseActiveTokenFile() {
        File tokenFile = activeTokenFile();
        if (tokenFile == null || !tokenFile.isFile() || tokenFile.length() == 0L) {
            return null;
        }
        try {
            String raw = readTextFile(tokenFile);
            if (raw == null || raw.trim().isEmpty()) {
                return null;
            }
            JSONObject root = new JSONObject(raw);
            JSONObject tokenObj = root.optJSONObject("token");
            if (tokenObj == null) {
                return null;
            }
            String accessToken = optNonEmpty(tokenObj, "access_token");
            String refreshToken = optNonEmpty(tokenObj, "refresh_token");
            if (accessToken == null && refreshToken == null) {
                return null;
            }

            AccountRecord rec = new AccountRecord();
            rec.accessToken = accessToken;
            rec.refreshToken = refreshToken;
            String expiryStr = optNonEmpty(tokenObj, "expiry");
            if (expiryStr != null) {
                rec.expiryMs = parseRfc3339ToEpochMs(expiryStr);
            }
            if (rec.expiryMs <= 0L) {
                long expSec = tokenObj.optLong("expiry_timestamp", 0L);
                if (expSec > 0L) {
                    rec.expiryMs = expSec > 100000000000L ? expSec : expSec * 1000L;
                }
            }
            rec.idToken = optNonEmpty(root, "id_token");
            if (rec.idToken == null) {
                rec.idToken = optNonEmpty(root, "remembered_id_token");
            }
            rec.authMethod = optNonEmpty(root, "auth_method");
            if ("enterprise".equalsIgnoreCase(rec.authMethod) || root.optBoolean("is_gcp_tos", false)) {
                rec.oauthClientKey = GoogleOAuthClient.CLIENT_KEY_GCP;
            } else {
                rec.oauthClientKey = GoogleOAuthClient.CLIENT_KEY_PERSONAL;
            }
            rec.tier = optNonEmpty(root, "user_tier");
            rec.email = optNonEmpty(root, "id_token_email");
            if (rec.email == null) {
                rec.email = optNonEmpty(root, "email");
            }
            if (rec.email == null) {
                rec.email = optNonEmpty(tokenObj, "email");
            }

            if (rec.idToken != null) {
                GoogleOAuthClient.UserInfo jwtInfo = GoogleOAuthClient.decodeJwtProfile(rec.idToken);
                if (jwtInfo != null) {
                    if (rec.email == null && jwtInfo.email != null) rec.email = jwtInfo.email;
                    if (rec.name == null && jwtInfo.name != null) rec.name = jwtInfo.name;
                    if (rec.picture == null && jwtInfo.picture != null) rec.picture = jwtInfo.picture;
                }
            }
            rec.rawStoredTokenJson = raw;
            rec.lastUsedAt = System.currentTimeMillis();
            return rec;
        } catch (Exception e) {
            Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.parseFailureMessage());
            return null;
        }
    }

    public AccountRecord upsertAccount(AccountRecord incoming, boolean markActive) throws IOException {
        synchronized (lock) {
            requireUnlockedLocked();
            long now = System.currentTimeMillis();
            AccountRecord target = null;
            if (incoming.id != null) {
                target = findByIdLocked(incoming.id);
            }
            if (target == null && incoming.email != null) {
                target = findByEmailLocked(incoming.email);
            }
            if (target == null && incoming.refreshToken != null) {
                target = findByRefreshTokenLocked(incoming.refreshToken);
            }

            if (target == null) {
                target = new AccountRecord();
                target.id = incoming.id != null ? incoming.id : UUID.randomUUID().toString();
                target.createdAt = incoming.createdAt > 0L ? incoming.createdAt : now;
                target.lastUsedAt = incoming.lastUsedAt > 0L ? incoming.lastUsedAt : now;
                target.oauthClientKey = GoogleOAuthClient.normalizeClientKey(incoming.oauthClientKey);
                accounts.add(target);
            }

            if (incoming.email != null) target.email = incoming.email;
            if (incoming.name != null) target.name = incoming.name;
            if (incoming.picture != null) target.picture = incoming.picture;
            if (incoming.tier != null && !incoming.tier.trim().isEmpty()) {
                target.tier = incoming.tier.trim();
            }
            if (incoming.customLabel != null) target.customLabel = incoming.customLabel;
            if (incoming.accessToken != null) target.accessToken = incoming.accessToken;
            if (incoming.refreshToken != null) target.refreshToken = incoming.refreshToken;
            if (incoming.expiryMs > 0L) target.expiryMs = incoming.expiryMs;
            if (incoming.idToken != null) target.idToken = incoming.idToken;
            if (incoming.authMethod != null) target.authMethod = incoming.authMethod;
            if (incoming.oauthClientKey != null) {
                target.oauthClientKey = GoogleOAuthClient.normalizeClientKey(incoming.oauthClientKey);
            }
            if (incoming.rawStoredTokenJson != null) {
                target.rawStoredTokenJson = incoming.rawStoredTokenJson;
            }
            if (incoming.quota != null
                    && (incoming.quota.hasAnyValue() || incoming.quota.updatedAt > 0L)) {
                target.quota = incoming.quota.copy();
                if (target.quota.updatedAt <= 0L) {
                    target.quota.updatedAt = now;
                }
            }
            if (incoming.lastUsedAt > 0L) {
                target.lastUsedAt = incoming.lastUsedAt;
            }

            if (markActive) {
                activeAccountId = target.id;
                target.lastUsedAt = now;
            }

            saveVaultLocked();
            return target.copy();
        }
    }

    public AccountRecord getAccountById(String id) {
        if (id == null || id.trim().isEmpty()) {
            return null;
        }
        synchronized (lock) {
            ensureLoadedLocked();
            AccountRecord rec = findByIdLocked(id.trim());
            return rec != null ? rec.copy() : null;
        }
    }

    /** Immutable copies used for network refresh work outside the vault lock. */
    public List<AccountRecord> snapshotAccounts() {
        synchronized (lock) {
            ensureLoadedLocked();
            List<AccountRecord> snapshot = new ArrayList<AccountRecord>(accounts.size());
            for (AccountRecord rec : accounts) snapshot.add(rec.copy());
            return snapshot;
        }
    }

    /**
     * Compare-and-merge for background refreshes. Never recreates a deleted row,
     * changes the active account, or overwrites a newer token set.
     */
    public boolean mergeBackgroundRefresh(AccountRecord refreshed,
                                          String expectedAccessToken,
                                          String expectedRefreshToken) throws IOException {
        if (refreshed == null || refreshed.id == null) return false;
        synchronized (lock) {
            requireUnlockedLocked();
            AccountRecord target = findByIdLocked(refreshed.id);
            if (target == null
                    || !same(target.accessToken, expectedAccessToken)
                    || !same(target.refreshToken, expectedRefreshToken)) return false;
            if (refreshed.email != null) target.email = refreshed.email;
            if (refreshed.name != null) target.name = refreshed.name;
            if (refreshed.picture != null) target.picture = refreshed.picture;
            if (refreshed.tier != null && !refreshed.tier.trim().isEmpty()) {
                target.tier = refreshed.tier.trim();
            }
            if (refreshed.accessToken != null) target.accessToken = refreshed.accessToken;
            if (refreshed.refreshToken != null) target.refreshToken = refreshed.refreshToken;
            if (refreshed.expiryMs > 0L) target.expiryMs = refreshed.expiryMs;
            if (refreshed.idToken != null) target.idToken = refreshed.idToken;
            if (refreshed.oauthClientKey != null) {
                target.oauthClientKey = GoogleOAuthClient.normalizeClientKey(refreshed.oauthClientKey);
            }
            if (refreshed.rawStoredTokenJson != null) target.rawStoredTokenJson = refreshed.rawStoredTokenJson;
            if (refreshed.quota != null
                    && (refreshed.quota.hasAnyValue() || refreshed.quota.updatedAt > 0L)) {
                target.quota = refreshed.quota.copy();
            }
            saveVaultLocked();
            return true;
        }
    }

    private static boolean same(String a, String b) {
        return a == null ? b == null : a.equals(b);
    }

    public boolean isActiveAccount(String id) {
        if (id == null) {
            return false;
        }
        synchronized (lock) {
            ensureLoadedLocked();
            return id.equals(activeAccountId);
        }
    }

    public AccountRecord markActiveAndSave(String id, String updatedStoredJson) throws IOException {
        synchronized (lock) {
            requireUnlockedLocked();
            AccountRecord rec = findByIdLocked(id);
            if (rec == null) {
                return null;
            }
            activeAccountId = rec.id;
            rec.lastUsedAt = System.currentTimeMillis();
            if (updatedStoredJson != null && !updatedStoredJson.isEmpty()) {
                rec.rawStoredTokenJson = updatedStoredJson;
            }
            saveVaultLocked();
            return rec.copy();
        }
    }

    public boolean deleteAccount(String id) throws IOException {
        if (id == null || id.trim().isEmpty()) {
            return false;
        }
        synchronized (lock) {
            requireUnlockedLocked();
            String targetId = id.trim();
            // The core still owns this live sign-in. Removing only its vault row would
            // be undone by the next token-file sync and would falsely report removal.
            if (targetId.equals(activeAccountId)) {
                throw new IOException("Switch to another account before removing the active account");
            }
            boolean removed = false;
            for (int i = 0; i < accounts.size(); i++) {
                if (targetId.equals(accounts.get(i).id)) {
                    accounts.remove(i);
                    removed = true;
                    break;
                }
            }
            if (removed) {
                if (targetId.equals(activeAccountId)) {
                    activeAccountId = null;
                }
                saveVaultLocked();
            }
            return removed;
        }
    }

    public JSONArray buildAccountsSummaryArray() {
        synchronized (lock) {
            ensureLoadedLocked();
            JSONArray arr = new JSONArray();
            for (AccountRecord rec : accounts) {
                boolean isActive = activeAccountId != null && activeAccountId.equals(rec.id);
                arr.put(rec.toSummaryJson(isActive));
            }
            return arr;
        }
    }

    public JSONObject buildListResponse() {
        synchronized (lock) {
            ensureLoadedLocked();
            if (vaultLockedError) {
                JSONObject errResp = new JSONObject();
                try {
                    errResp.put("ok", false);
                    errResp.put("vaultLocked", true);
                    errResp.put("error", lastLoadError != null ? lastLoadError : "Encrypted vault unreadable");
                    errResp.put("currentEmail", "");
                    errResp.put("activeAccountId", "");
                    errResp.put("accounts", new JSONArray());
                } catch (Exception ignored) {
                }
                return errResp;
            }
            String currentEmail = null;
            String resolvedActiveId = activeAccountId;
            if (resolvedActiveId != null) {
                AccountRecord activeRec = findByIdLocked(resolvedActiveId);
                if (activeRec != null) {
                    currentEmail = activeRec.email;
                } else {
                    resolvedActiveId = null;
                }
            }
            JSONArray arr = new JSONArray();
            for (AccountRecord rec : accounts) {
                boolean isActive = resolvedActiveId != null && resolvedActiveId.equals(rec.id);
                arr.put(rec.toSummaryJson(isActive));
            }
            JSONObject resp = new JSONObject();
            try {
                resp.put("ok", true);
                resp.put("currentEmail", currentEmail != null ? currentEmail : "");
                resp.put("activeAccountId", resolvedActiveId != null ? resolvedActiveId : "");
                resp.put("accounts", arr);
            } catch (Exception ignored) {
            }
            return resp;
        }
    }

    /** Lightweight read-only summary used by {@code NetQuotaHealingManager} health checks. */
    public static final class HealthSummary {
        public boolean hasActiveAccount;
        public String activeAccountId = "";
        public long expiryMs;
        public boolean hasRefreshToken;
        public boolean vaultLockedError;
        public String authMethod = "";
        public String oauthClientKey = "";
    }

    public String getActiveAccountId() {
        synchronized (lock) {
            ensureLoadedLocked();
            return activeAccountId != null ? activeAccountId : "";
        }
    }

    public HealthSummary getActiveAccountSummaryForHealth() {
        synchronized (lock) {
            ensureLoadedLocked();
            HealthSummary s = new HealthSummary();
            s.vaultLockedError = vaultLockedError;
            if (!vaultLockedError && activeAccountId != null) {
                s.activeAccountId = activeAccountId;
                AccountRecord rec = findByIdLocked(activeAccountId);
                if (rec != null) {
                    s.hasActiveAccount = true;
                    s.expiryMs = rec.expiryMs;
                    s.hasRefreshToken = rec.refreshToken != null && !rec.refreshToken.isEmpty();
                    s.authMethod = rec.authMethod != null ? rec.authMethod : "";
                    s.oauthClientKey = rec.oauthClientKey != null ? rec.oauthClientKey : "";
                }
            }
            return s;
        }
    }

    /**
     * Clears only cached quota summaries inside the encrypted vault while preserving
     * all accounts, OAuth tokens, active selection, and user metadata.
     */
    public int clearCachedQuotasOnly() {
        synchronized (lock) {
            ensureLoadedLocked();
            if (vaultLockedError) {
                return 0;
            }
            int cleared = 0;
            for (AccountRecord rec : accounts) {
                if (rec.quota != null) {
                    rec.quota = null;
                    cleared++;
                }
            }
            if (cleared > 0) {
                try {
                    saveVaultLocked();
                } catch (IOException e) {
                    Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.VAULT_QUOTA_SAVE));
                }
            }
            return cleared;
        }
    }

    /**
     * Exports accounts in Antigravity-Manager compatible JSON array format:
     * {@code [{"email":"...","refresh_token":"..."}]}.
     */
    public JSONArray buildExportArray() {
        synchronized (lock) {
            ensureLoadedLocked();
            JSONArray arr = new JSONArray();
            for (AccountRecord rec : accounts) {
                if (rec.refreshToken == null || rec.refreshToken.isEmpty()) {
                    continue;
                }
                JSONObject item = new JSONObject();
                try {
                    item.put("email", rec.email != null ? rec.email : "");
                    item.put("refresh_token", rec.refreshToken);
                    arr.put(item);
                } catch (Exception ignored) {
                }
            }
            return arr;
        }
    }

    /**
     * Builds a Go {@code codeassistclient.StoredToken} JSON payload for
     * {@code jetski-standalone-oauth-token}, preserving any extra fields from
     * {@code rawStoredTokenJson}.
     */
    public String buildStoredTokenJson(AccountRecord rec) throws IOException {
        JSONObject root;
        if (rec.rawStoredTokenJson != null && !rec.rawStoredTokenJson.trim().isEmpty()) {
            try {
                root = new JSONObject(rec.rawStoredTokenJson);
            } catch (Exception e) {
                root = new JSONObject();
            }
        } else {
            root = new JSONObject();
        }

        try {
            JSONObject tokenObj = root.optJSONObject("token");
            if (tokenObj == null) {
                tokenObj = new JSONObject();
            }
            if (rec.accessToken != null) {
                tokenObj.put("access_token", rec.accessToken);
            }
            tokenObj.put("token_type", "Bearer");
            if (rec.refreshToken != null && !rec.refreshToken.isEmpty()) {
                tokenObj.put("refresh_token", rec.refreshToken);
            }
            long expiryMs = rec.expiryMs > 0L
                    ? rec.expiryMs
                    : (System.currentTimeMillis() + 3600L * 1000L);
            tokenObj.put("expiry", formatRfc3339Utc(expiryMs));
            root.put("token", tokenObj);

            if (rec.idToken != null && !rec.idToken.isEmpty()) {
                root.put("id_token", rec.idToken);
            }
            if (rec.email != null && !rec.email.isEmpty()) {
                root.put("id_token_email", rec.email);
            }
            String authMethod = rec.authMethod;
            if (authMethod == null || authMethod.isEmpty()) {
                authMethod = GoogleOAuthClient.CLIENT_KEY_GCP.equals(rec.oauthClientKey)
                        ? "enterprise" : "consumer";
            }
            root.put("auth_method", authMethod);
            root.put("timestamp", formatRfc3339Utc(System.currentTimeMillis()));
            root.put("writer_id", "agy-account-switcher-" + UUID.randomUUID().toString());
            return root.toString();
        } catch (Exception e) {
            throw new IOException("Failed to build StoredToken JSON", e);
        }
    }

    public void writeActiveTokenFileAtomic(String storedTokenJson) throws IOException {
        File tokenFile = activeTokenFile();
        if (tokenFile == null) {
            throw new IOException("Active token file path unavailable");
        }
        writeFileAtomic(tokenFile, storedTokenJson);
    }

    private AccountRecord findByIdLocked(String id) {
        if (id == null) return null;
        for (AccountRecord rec : accounts) {
            if (id.equals(rec.id)) {
                return rec;
            }
        }
        return null;
    }

    private AccountRecord findByEmailLocked(String email) {
        if (email == null) return null;
        String needle = email.trim().toLowerCase(Locale.US);
        if (needle.isEmpty()) return null;
        for (AccountRecord rec : accounts) {
            if (rec.email != null && needle.equals(rec.email.trim().toLowerCase(Locale.US))) {
                return rec;
            }
        }
        return null;
    }

    private AccountRecord findByRefreshTokenLocked(String refreshToken) {
        if (refreshToken == null || refreshToken.isEmpty()) return null;
        for (AccountRecord rec : accounts) {
            if (refreshToken.equals(rec.refreshToken)) {
                return rec;
            }
        }
        return null;
    }

    private static void applyMetadataIfPresent(AccountRecord target, String name, String picture,
                                               String tier, QuotaInfo quota) {
        if (name != null) target.name = name;
        if (picture != null) target.picture = picture;
        if (tier != null && !tier.trim().isEmpty()) target.tier = tier.trim();
        if (quota != null && (quota.hasAnyValue() || quota.updatedAt > 0L)) {
            target.quota = quota.copy();
        }
    }

    public static void writeFileAtomic(File target, String content) throws IOException {
        if (content == null || !com.agy.util.AtomicFileWriter.writePrivateBytes(target, content.getBytes(StandardCharsets.UTF_8))) {
            throw new IOException("Atomic private-file replacement failed; original retained");
        }
    }

    private static String readTextFile(File file) throws IOException {
        try (FileInputStream in = new FileInputStream(file)) {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) >= 0) {
                baos.write(buf, 0, n);
            }
            return new String(baos.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    /** Formats epoch milliseconds as RFC3339 UTC (API 24 compatible). */
    public static String formatRfc3339Utc(long epochMs) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date(epochMs));
    }

    /**
     * Parses RFC3339 / RFC3339Nano timestamps emitted by Go's {@code time.Time}
     * (e.g. {@code 2026-11-27T13:45:00.123456789Z} or {@code +08:00}) without
     * requiring Java 8 {@code java.time} (API 26+).
     */
    public static long parseRfc3339ToEpochMs(String raw) {
        if (raw == null) {
            return 0L;
        }
        String s = raw.trim();
        if (s.isEmpty() || s.startsWith("0001-01-01")) {
            return 0L;
        }
        try {
            int tIdx = s.indexOf('T');
            if (tIdx < 0) tIdx = s.indexOf('t');
            if (tIdx < 10) return 0L;

            String datePart = s.substring(0, tIdx);
            String rest = s.substring(tIdx + 1);

            int tzIdx = -1;
            int offsetMinutes = 0;
            if (rest.endsWith("Z") || rest.endsWith("z")) {
                tzIdx = rest.length() - 1;
                offsetMinutes = 0;
            } else {
                int plus = rest.lastIndexOf('+');
                int minus = rest.lastIndexOf('-');
                tzIdx = Math.max(plus, minus);
                if (tzIdx > 0) {
                    String tz = rest.substring(tzIdx);
                    int sign = tz.charAt(0) == '-' ? -1 : 1;
                    String digits = tz.substring(1).replace(":", "");
                    if (digits.length() >= 4) {
                        int th = Integer.parseInt(digits.substring(0, 2));
                        int tm = Integer.parseInt(digits.substring(2, 4));
                        offsetMinutes = sign * (th * 60 + tm);
                    }
                }
            }

            String timePart = tzIdx >= 0 ? rest.substring(0, tzIdx) : rest;
            int millis = 0;
            int dotIdx = timePart.indexOf('.');
            if (dotIdx >= 0) {
                String frac = timePart.substring(dotIdx + 1);
                timePart = timePart.substring(0, dotIdx);
                if (frac.length() > 3) {
                    frac = frac.substring(0, 3);
                } else {
                    while (frac.length() < 3) {
                        frac += "0";
                    }
                }
                millis = Integer.parseInt(frac);
            }

            String[] dParts = datePart.split("-");
            String[] tParts = timePart.split(":");
            if (dParts.length < 3 || tParts.length < 3) {
                return 0L;
            }
            Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
            cal.clear();
            cal.set(Calendar.YEAR, Integer.parseInt(dParts[0]));
            cal.set(Calendar.MONTH, Integer.parseInt(dParts[1]) - 1);
            cal.set(Calendar.DAY_OF_MONTH, Integer.parseInt(dParts[2]));
            cal.set(Calendar.HOUR_OF_DAY, Integer.parseInt(tParts[0]));
            cal.set(Calendar.MINUTE, Integer.parseInt(tParts[1]));
            cal.set(Calendar.SECOND, Integer.parseInt(tParts[2]));
            cal.set(Calendar.MILLISECOND, millis);
            return cal.getTimeInMillis() - (offsetMinutes * 60L * 1000L);
        } catch (Exception ignored) {
            return 0L;
        }
    }

    private static void putIfNotNull(JSONObject obj, String key, String value) {
        if (value != null) {
            try {
                obj.put(key, value);
            } catch (Exception ignored) {
            }
        }
    }

    private static String optNonEmpty(JSONObject obj, String key) {
        if (obj == null || !obj.has(key) || obj.isNull(key)) {
            return null;
        }
        String val = obj.optString(key, null);
        if (val == null) {
            return null;
        }
        String trimmed = val.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static Double optDoubleObj(JSONObject obj, String key) {
        if (obj == null || !obj.has(key) || obj.isNull(key)) {
            return null;
        }
        try {
            double v = obj.getDouble(key);
            if (Double.isNaN(v) || Double.isInfinite(v)) {
                return null;
            }
            return Double.valueOf(v);
        } catch (Exception ignored) {
            return null;
        }
    }
}
