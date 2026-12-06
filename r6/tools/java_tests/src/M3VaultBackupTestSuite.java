import android.content.Context;

import com.agy.accounts.AccountManager;
import com.agy.accounts.AccountVault;
import com.agy.accounts.VaultCryptoProvider;
import com.agy.backup.BackupManager;
import com.agy.backup.StorageSpaceProvider;
import com.agy.core.CoreLogWriter;
import com.agy.log.LogRingBuffer;
import com.agy.prompts.PromptManager;
import com.agy.theme.ThemePrefs;
import com.agy.ui.webview.DesktopModePrefs;
import com.agy.usage.UsageIndexManager;
import com.agy.util.SensitiveDataRedactor;
import com.agy.util.Sha256;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

public final class M3VaultBackupTestSuite {

    private static int passed = 0;
    private static int failed = 0;
    private static File workRoot;

    public static void main(String[] args) throws Exception {
        String scratchArg = args.length > 0 ? args[0] : System.getProperty("java.io.tmpdir");
        workRoot = new File(scratchArg, "m3_vault_backup_suite_" + System.currentTimeMillis());
        if (!workRoot.mkdirs() && !workRoot.isDirectory()) {
            throw new IOException("Cannot create test workRoot: " + workRoot);
        }
        System.out.println("=== M3 Pure-JVM Vault & Backup Test Suite ===");
        System.out.println("WorkRoot: " + workRoot.getAbsolutePath());

        try {
            runTest("M3VB_T01_AccountVaultEncryptDecryptAndFailClosed", M3VaultBackupTestSuite::testAccountVaultEncryptDecryptAndFailClosed);
            runTest("M3VB_T02_AccountVaultCopyFirstMigrationPreservesIdsAndPlaintextOnFailure", M3VaultBackupTestSuite::testAccountVaultCopyFirstMigration);
            runTest("M3VB_T03_AccountManagerEncryptedExportImportAndRedaction", M3VaultBackupTestSuite::testAccountManagerEncryptedExportImport);
            runTest("M3VB_T04_SensitiveDataRedactorLogWriterAndRingBuffer", M3VaultBackupTestSuite::testRedactorLogWriterAndRingBuffer);
            runTest("M3VB_T05_BackupExportSecretExclusionAndManifest", M3VaultBackupTestSuite::testBackupExportSecretExclusionAndManifest);
            runTest("M3VB_T06_BackupPreflightSecurityAndFailurePaths", M3VaultBackupTestSuite::testBackupPreflightSecurityAndFailurePaths);
            runTest("M3VB_T07_BackupMergeReplaceUnknownFamilyAndMidCommitRollback", M3VaultBackupTestSuite::testBackupMergeReplaceAndRollback);
            runTest("M3VB_T08_CrossLayerBackupJsJavaCompatibility", M3VaultBackupTestSuite::testCrossLayerBackupJsJavaCompatibility);
            runTest("M3VB_T09_ProjectRollbackValidatesSnapshotsBeforeDeletingTargets", M3VaultBackupTestSuite::testProjectRollbackSnapshotIntegrity);
            runTest("M3VB_T10_PromptAndSettingsRollbackRejectCorruptSnapshots", M3VaultBackupTestSuite::testPromptSettingsRollbackSnapshotIntegrity);
            runTest("M3VB_T11_AccountRemovalPreservesLiveSignIn", M3VaultBackupTestSuite::testAccountRemovalPreservesLiveSignIn);
        } finally {
            deleteTree(workRoot);
        }

        System.out.println("=== M3 Vault/Backup Summary: passed=" + passed + " failed=" + failed + " ===");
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

    private static void assertTrue(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    private static void assertEquals(Object expected, Object actual, String msg) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError(msg + " (expected=" + expected + " actual=" + actual + ")");
        }
    }

    private static Context newCtx(String sub) throws Exception {
        File filesDir = new File(workRoot, sub + "/files");
        filesDir.mkdirs();
        return new Context(filesDir);
    }

    // ---- Pure-JVM JCE AES-256-GCM Provider (simulating software-backed Keystore) ----

    static final class JvmTestVaultCrypto implements VaultCryptoProvider {
        private final SecretKey key;
        private final String alias;
        private final boolean hardwareBacked;
        private final SecureRandom rng = new SecureRandom();
        boolean failOnEncrypt = false;
        boolean corruptOnDecrypt = false;

        JvmTestVaultCrypto(byte[] keyBytes, String alias, boolean hardwareBacked) {
            this.key = new SecretKeySpec(keyBytes, "AES");
            this.alias = alias;
            this.hardwareBacked = hardwareBacked;
        }

        static JvmTestVaultCrypto random(boolean hardwareBacked) {
            byte[] k = new byte[32];
            new SecureRandom().nextBytes(k);
            return new JvmTestVaultCrypto(k, "agy_account_vault_aes256_v1", hardwareBacked);
        }

        @Override
        public EncryptedPayload encrypt(byte[] plaintext, byte[] aad) throws IOException {
            if (failOnEncrypt) {
                throw new IOException("Simulated Keystore encrypt error");
            }
            try {
                byte[] iv = new byte[12];
                rng.nextBytes(iv);
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));
                if (aad != null && aad.length > 0) cipher.updateAAD(aad);
                byte[] ct = cipher.doFinal(plaintext);
                return new EncryptedPayload(iv, ct, "AES-256-GCM", alias);
            } catch (Exception e) {
                throw new IOException(e);
            }
        }

        @Override
        public byte[] decrypt(EncryptedPayload payload, byte[] aad) throws IOException {
            if (corruptOnDecrypt) {
                return "{\"version\":2,\"accounts\":[]}".getBytes(StandardCharsets.UTF_8);
            }
            try {
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, payload.iv));
                if (aad != null && aad.length > 0) cipher.updateAAD(aad);
                return cipher.doFinal(payload.ciphertext);
            } catch (Exception e) {
                throw new IOException("GCM decrypt failed: " + e.getMessage(), e);
            }
        }

        @Override
        public String keyAlias() {
            return alias;
        }

        @Override
        public boolean isHardwareBacked() {
            return hardwareBacked;
        }
    }

    // ---- Tests ----

    private static void testAccountVaultEncryptDecryptAndFailClosed() throws Exception {
        Context ctx = newCtx("vb01");
        // Software-backed Keystore (isHardwareBacked == false) MUST be accepted
        JvmTestVaultCrypto crypto = JvmTestVaultCrypto.random(false);
        AccountVault vault = new AccountVault(ctx, crypto);

        AccountVault.AccountRecord rec = new AccountVault.AccountRecord();
        rec.id = "acc-uuid-1111";
        rec.email = "alice@example.com";
        rec.name = "Alice";
        rec.accessToken = "ya29.a0AfB_test_access_token_1234567890";
        rec.refreshToken = "1//0gTestRefreshTokenAbCdEfGhIjKlMnOpQr";
        rec.idToken = "eyJhbGciOiJSUzI1NiJ9.eyJlbWFpbCI6ImFsaWNlQGV4YW1wbGUuY29tIn0.sig_part_here_123";
        rec.rawStoredTokenJson = "{\"token\":{\"refresh_token\":\"1//0gTestRefreshTokenAbCdEfGhIjKlMnOpQr\"}}";
        rec.expiryMs = System.currentTimeMillis() + 3600_000L;

        vault.upsertAccount(rec, true);
        assertTrue(vault.vaultEncryptedFile().isFile(), "accounts.vault.enc created");
        assertTrue(vault.summaryFile().isFile(), "accounts-summary.json created");
        assertTrue(!vault.vaultFile().exists(), "plaintext accounts.json not written");

        String encRaw = readText(vault.vaultEncryptedFile());
        assertTrue(!encRaw.contains("1//0gTestRefreshToken") && !encRaw.contains("ya29.a0AfB_test"),
                "accounts.vault.enc must not expose plaintext tokens");

        String summaryRaw = readText(vault.summaryFile());
        assertTrue(!SensitiveDataRedactor.containsSecretMaterial(summaryRaw),
                "accounts-summary.json must contain zero secret material");
        assertTrue(summaryRaw.contains("acc-uuid-1111") && summaryRaw.contains("alice@example.com"),
                "accounts-summary.json retains non-secret metadata");

        // Reload with same key
        AccountVault vault2 = new AccountVault(ctx, crypto);
        JSONObject list2 = vault2.buildListResponse();
        assertTrue(list2.optBoolean("ok"), "reload with same key ok");
        assertEquals("acc-uuid-1111", list2.optString("activeAccountId"), "activeAccountId preserved");
        assertEquals("1//0gTestRefreshTokenAbCdEfGhIjKlMnOpQr",
                vault2.getAccountById("acc-uuid-1111").refreshToken, "refreshToken decrypted");

        // Wrong key MUST fail closed and MUST NOT wipe accounts.vault.enc
        JvmTestVaultCrypto wrongKey = JvmTestVaultCrypto.random(false);
        AccountVault lockedVault = new AccountVault(ctx, wrongKey);
        JSONObject lockedResp = lockedVault.buildListResponse();
        assertTrue(!lockedResp.optBoolean("ok") && lockedResp.optBoolean("vaultLocked"),
                "wrong key fails closed");
        assertTrue(readText(vault.vaultEncryptedFile()).equals(encRaw),
                "accounts.vault.enc preserved 100% intact on wrong key");

        // Subsequent mutation while locked MUST refuse to overwrite encrypted vault
        boolean threwOnLockedWrite = false;
        try {
            lockedVault.deleteAccount("acc-uuid-1111");
        } catch (IOException expected) {
            threwOnLockedWrite = true;
        }
        assertTrue(threwOnLockedWrite, "mutation while vault locked must throw");
        assertTrue(readText(vault.vaultEncryptedFile()).equals(encRaw),
                "accounts.vault.enc still preserved after rejected mutation");

        // Tampered ciphertext also fails closed and preserves file
        byte[] encBytes = Files.readAllBytes(vault.vaultEncryptedFile().toPath());
        JSONObject tamperedEnv = new JSONObject(new String(encBytes, StandardCharsets.UTF_8));
        tamperedEnv.put("ciphertext", tamperedEnv.getString("ciphertext").replace('A', 'B'));
        Files.write(vault.vaultEncryptedFile().toPath(), tamperedEnv.toString(2).getBytes(StandardCharsets.UTF_8));
        AccountVault tamperedVault = new AccountVault(ctx, crypto);
        assertTrue(!tamperedVault.buildListResponse().optBoolean("ok"), "tampered ciphertext fails closed");
        assertTrue(tamperedVault.vaultEncryptedFile().isFile(), "tampered vault file preserved");
    }

    private static void testAccountRemovalPreservesLiveSignIn() throws Exception {
        Context ctx = newCtx("vb11");
        JvmTestVaultCrypto crypto = JvmTestVaultCrypto.random(false);
        AccountVault vault = new AccountVault(ctx, crypto);
        AccountVault.AccountRecord active = new AccountVault.AccountRecord();
        active.id = "fixture-active";
        active.email = "active@example.invalid";
        AccountVault.AccountRecord inactive = new AccountVault.AccountRecord();
        inactive.id = "fixture-inactive";
        inactive.email = "inactive@example.invalid";
        vault.upsertAccount(active, true);
        vault.upsertAccount(inactive, false);
        String liveFile = "{\"token\":{\"access_token\":\"synthetic-local-only\"}}";
        vault.writeActiveTokenFileAtomic(liveFile);
        byte[] encryptedBefore = Files.readAllBytes(vault.vaultEncryptedFile().toPath());
        byte[] summaryBefore = Files.readAllBytes(vault.summaryFile().toPath());
        AccountManager manager = new AccountManager(ctx, vault);
        JSONObject refused = new JSONObject(manager.deleteAccountJson("{\"id\":\"fixture-active\"}"));
        assertTrue(!refused.optBoolean("ok"), "native API must refuse active-account removal");
        assertTrue(java.util.Arrays.equals(encryptedBefore, Files.readAllBytes(vault.vaultEncryptedFile().toPath())), "refused removal preserves encrypted bytes");
        assertTrue(java.util.Arrays.equals(summaryBefore, Files.readAllBytes(vault.summaryFile().toPath())), "refused removal preserves summary bytes");
        assertEquals(liveFile, readText(vault.activeTokenFile()), "refused removal preserves live core authentication");
        assertEquals("fixture-active", vault.getActiveAccountId(), "active identity unchanged");
        assertTrue(vault.deleteAccount("fixture-inactive"), "inactive saved account can be removed");
        AccountVault reloaded = new AccountVault(ctx, crypto);
        assertTrue(reloaded.getAccountById("fixture-inactive") == null, "inactive removal persists across reload");
        assertTrue(reloaded.getAccountById("fixture-active") != null, "active saved account retained");
        assertEquals(liveFile, readText(reloaded.activeTokenFile()), "inactive removal never deletes live core authentication");
        byte[] after = Files.readAllBytes(reloaded.vaultEncryptedFile().toPath());
        assertTrue(!reloaded.deleteAccount("missing-fixture"), "missing account remains a no-op");
        assertTrue(java.util.Arrays.equals(after, Files.readAllBytes(reloaded.vaultEncryptedFile().toPath())), "missing account leaves original encrypted bytes");
    }

    private static void testAccountVaultCopyFirstMigration() throws Exception {
        Context ctx = newCtx("vb02");
        File legacyFile = new File(ctx.getFilesDir(), ".gemini/agy-accounts/accounts.json");
        legacyFile.getParentFile().mkdirs();

        String origActiveId = "fixed-active-id-9999";
        String origSecondId = "fixed-second-id-8888";
        JSONObject legacyRoot = new JSONObject()
                .put("version", 1)
                .put("activeAccountId", origActiveId)
                .put("accounts", new JSONArray()
                        .put(new JSONObject()
                                .put("id", origActiveId)
                                .put("email", "primary@example.com")
                                .put("accessToken", "ya29.primary_access_secret_token_999")
                                .put("refreshToken", "1//0gPrimaryRefreshTokenSecret99999")
                                .put("idToken", "eyJhbGciOiJSUzI1NiJ9.eyJlbWFpbCI6InByaW1hcnlAZXhhbXBsZS5jb20ifQ.sig12345678")
                                .put("rawStoredTokenJson", "{\"token\":{\"refresh_token\":\"1//0gPrimaryRefreshTokenSecret99999\"}}"))
                        .put(new JSONObject()
                                .put("id", origSecondId)
                                .put("email", "secondary@example.com")
                                .put("refreshToken", "1//0gSecondaryRefreshTokenSecret888")));
        String legacyText = legacyRoot.toString(2);
        Files.write(legacyFile.toPath(), legacyText.getBytes(StandardCharsets.UTF_8));

        // 1. Simulated encrypt failure -> legacy accounts.json preserved 100% intact
        JvmTestVaultCrypto faultyEncrypt = JvmTestVaultCrypto.random(false);
        faultyEncrypt.failOnEncrypt = true;
        AccountVault vFailEnc = new AccountVault(ctx, faultyEncrypt);
        assertTrue(!vFailEnc.buildListResponse().optBoolean("ok"), "encrypt failure surfaces error");
        assertTrue(legacyFile.isFile() && legacyText.equals(readText(legacyFile)),
                "accounts.json preserved 100% intact on encrypt failure");
        assertTrue(!vFailEnc.vaultEncryptedFile().exists(), "no partial accounts.vault.enc published");

        // 2. Simulated pre-publish decrypt verification mismatch -> legacy accounts.json preserved
        JvmTestVaultCrypto faultyVerify = JvmTestVaultCrypto.random(false);
        faultyVerify.corruptOnDecrypt = true;
        AccountVault vFailVerify = new AccountVault(ctx, faultyVerify);
        assertTrue(!vFailVerify.buildListResponse().optBoolean("ok"), "roundtrip verify failure surfaces error");
        assertTrue(legacyFile.isFile() && legacyText.equals(readText(legacyFile)),
                "accounts.json preserved 100% intact when roundtrip verify fails");
        assertTrue(!vFailVerify.vaultEncryptedFile().exists(), "unverified vault not published");

        // 3. Valid migration -> preserves IDs verbatim, writes encrypted + summary, retires accounts.json
        JvmTestVaultCrypto goodCrypto = JvmTestVaultCrypto.random(false);
        AccountVault vGood = new AccountVault(ctx, goodCrypto);
        JSONObject list = vGood.buildListResponse();
        assertTrue(list.optBoolean("ok"), "valid migration ok: " + list);
        assertEquals(origActiveId, list.optString("activeAccountId"), "activeAccountId preserved verbatim");
        assertEquals(2, list.getJSONArray("accounts").length(), "2 accounts migrated");
        assertEquals(origActiveId, list.getJSONArray("accounts").getJSONObject(0).getString("id"),
                "primary id preserved verbatim");
        assertEquals(origSecondId, list.getJSONArray("accounts").getJSONObject(1).getString("id"),
                "secondary id preserved verbatim");
        assertTrue(!legacyFile.exists(), "plaintext accounts.json retired ONLY after post-publish verification");
        assertTrue(vGood.vaultEncryptedFile().isFile(), "accounts.vault.enc present");
        assertTrue(vGood.summaryFile().isFile(), "accounts-summary.json present");

        // 4. Corrupt legacy accounts.json -> preserved untouched
        Context ctxCorrupt = newCtx("vb02_corrupt");
        File corruptLegacy = new File(ctxCorrupt.getFilesDir(), ".gemini/agy-accounts/accounts.json");
        corruptLegacy.getParentFile().mkdirs();
        String corruptContent = "{corrupt-accounts-json";
        Files.write(corruptLegacy.toPath(), corruptContent.getBytes(StandardCharsets.UTF_8));
        AccountVault vCorrupt = new AccountVault(ctxCorrupt, goodCrypto);
        assertTrue(!vCorrupt.buildListResponse().optBoolean("ok"), "corrupt accounts.json fails closed");
        assertTrue(corruptLegacy.isFile() && corruptContent.equals(readText(corruptLegacy)),
                "corrupt accounts.json preserved untouched");
    }

    private static void testAccountManagerEncryptedExportImport() throws Exception {
        Context ctx = newCtx("vb03");
        AccountVault vault = new AccountVault(ctx, JvmTestVaultCrypto.random(false));
        AccountVault.AccountRecord rec = new AccountVault.AccountRecord();
        rec.id = "exp-acc-1";
        rec.email = "export@example.com";
        rec.refreshToken = "1//0gExportSecretRefreshTokenABCD";
        vault.upsertAccount(rec, true);

        AccountManager mgr = new AccountManager(ctx, vault);

        // No-arg export MUST require passphrase
        JSONObject noPass = new JSONObject(mgr.exportAccountsJson());
        assertTrue(!noPass.optBoolean("ok"), "no-arg exportAccountsJson fails closed");
        assertEquals("PASSPHRASE_REQUIRED", noPass.optString("code"), "PASSPHRASE_REQUIRED");

        // Weak passphrase rejected
        JSONObject weak = new JSONObject(mgr.exportAccountsJson(
                new JSONObject().put("passphrase", "12345").toString()));
        assertTrue(!weak.optBoolean("ok"), "short passphrase rejected");
        assertEquals("WEAK_PASSPHRASE", weak.optString("code"), "WEAK_PASSPHRASE");

        // Valid passphrase produces encrypted envelope without plaintext secrets
        String pass = "StrongPassphrase#2026";
        JSONObject exported = new JSONObject(mgr.exportAccountsJson(
                new JSONObject().put("passphrase", pass).toString()));
        assertTrue(exported.optBoolean("ok"), "encrypted export ok");
        assertTrue(exported.optBoolean("encrypted"), "encrypted=true");
        assertEquals("agy-accounts-encrypted", exported.optString("format"), "format");
        String envStr = exported.getString("json");
        assertTrue(!envStr.contains("1//0gExportSecretRefreshTokenABCD"),
                "exported envelope must NOT contain plaintext refresh token");
        JSONObject env = new JSONObject(envStr);
        assertEquals("PBKDF2WithHmacSHA256", env.getString("kdf"), "PBKDF2 KDF");
        assertEquals(120000, env.getInt("iterations"), "120,000 iterations");
        assertEquals("AES-256-GCM", env.getString("alg"), "AES-256-GCM");
        assertTrue(env.getString("payloadSha256").length() == 64, "payloadSha256 present");

        // Wrong passphrase fails decrypt & import
        JSONObject wrongImport = new JSONObject(mgr.importRefreshTokensJson(new JSONObject()
                .put("input", envStr)
                .put("passphrase", "WrongPassphrase!")
                .toString()));
        assertTrue(!wrongImport.optBoolean("ok"), "wrong passphrase rejected on import");
        assertEquals("DECRYPT_FAILED", wrongImport.optString("code"), "DECRYPT_FAILED");

        // Missing passphrase on encrypted import returns PASSPHRASE_REQUIRED
        JSONObject missingPassImport = new JSONObject(mgr.importRefreshTokensJson(new JSONObject()
                .put("input", envStr)
                .toString()));
        assertTrue(!missingPassImport.optBoolean("ok"), "missing passphrase rejected on encrypted import");
        assertEquals("PASSPHRASE_REQUIRED", missingPassImport.optString("code"), "PASSPHRASE_REQUIRED");

        // Correct passphrase decrypts & matches payloadSha256
        String decrypted = AccountManager.decryptExportEnvelope(env, pass);
        JSONArray decArr = new JSONArray(decrypted);
        assertEquals(1, decArr.length(), "1 exported account");
        assertEquals("export@example.com", decArr.getJSONObject(0).getString("email"), "email roundtrip");
        assertEquals("1//0gExportSecretRefreshTokenABCD",
                decArr.getJSONObject(0).getString("refresh_token"), "refresh_token roundtrip");

        // Tampered payloadSha256 rejected
        JSONObject badShaEnv = new JSONObject(envStr);
        badShaEnv.put("payloadSha256", "0000000000000000000000000000000000000000000000000000000000000000");
        boolean shaMismatch = false;
        try {
            AccountManager.decryptExportEnvelope(badShaEnv, pass);
        } catch (IOException e) {
            shaMismatch = true;
        }
        assertTrue(shaMismatch, "tampered payloadSha256 must fail decrypt");

        // maskToken exposes ONLY last 4 chars
        String masked = AccountManager.maskToken("1//0gSecretPrefixExposedCheckWxYz");
        assertEquals("***WxYz", masked, "maskToken keeps only *** + last 4 chars");
        assertTrue(!masked.contains("1//0g"), "maskToken must not expose 1// prefix");
    }

    private static void testRedactorLogWriterAndRingBuffer() throws Exception {
        String sample = "tok1=1//0gRefreshSecretTokenValue999 tok2=ya29.a0AccessSecretTokenValue999 "
                + "jwt=eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SigValue123456 "
                + "{\\\"access_token\\\":\\\"ya29.escapedAccessSecret999\\\","
                + "\\\"rawStoredTokenJson\\\":\\\"{\\\\\\\"token\\\\\\\":\\\\\\\"sec\\\\\\\"}\\\"}";
        String redacted = SensitiveDataRedactor.redactLine(sample);
        assertTrue(!redacted.contains("0gRefreshSecretTokenValue999")
                && !redacted.contains("a0AccessSecretTokenValue999")
                && !redacted.contains("eyJhbGciOiJSUzI1NiJ9")
                && !redacted.contains("escapedAccessSecret999"),
                "All secret patterns redacted: " + redacted);

        // hasRefreshToken: true must NOT trigger false positive
        assertTrue(!SensitiveDataRedactor.containsSecretMaterial("{\"hasRefreshToken\":true,\"email\":\"a@b.com\"}"),
                "hasRefreshToken boolean must not trigger secret material alarm");
        assertTrue(SensitiveDataRedactor.containsSecretMaterial("{\"refresh_token\":\"1//0gSecretTokenValue12345\"}"),
                "1// refresh_token triggers secret material detector");

        // RotatingLogWriter.write(char[], int, int) MUST redact!
        Context ctx = newCtx("vb04");
        try (Writer w = CoreLogWriter.open(ctx.getFilesDir(), 64 * 1024)) {
            char[] raw = "debug 1//0gCharWriterLeakToken123456\n".toCharArray();
            w.write(raw, 0, raw.length);
            w.flush();
        }
        String logContent = readText(new File(ctx.getFilesDir(), "logs/core.log"));
        assertTrue(!logContent.contains("0gCharWriterLeakToken123456"),
                "RotatingLogWriter.write(char[]) redacted secrets");

        // LogRingBuffer MUST redact in memory!
        LogRingBuffer ring = new LogRingBuffer();
        ring.append("core", "INFO", "token ya29.a0RingBufferLeakSecret123456");
        String ringJson = LogRingBuffer.toJsonArray(ring.getRecent(10)).toString();
        assertTrue(!ringJson.contains("a0RingBufferLeakSecret123456"),
                "LogRingBuffer redacted secrets in memory");
    }

    private static void testBackupExportSecretExclusionAndManifest() throws Exception {
        Context ctx = newCtx("vb05");
        // Seed accounts + standalone token (MUST NEVER appear in backups!)
        AccountVault vault = new AccountVault(ctx, JvmTestVaultCrypto.random(false));
        AccountVault.AccountRecord acc = new AccountVault.AccountRecord();
        acc.id = "keep-active-acc-id";
        acc.email = "secret@example.com";
        acc.accessToken = "ya29.a0ShouldNeverBeInBackup123456";
        acc.refreshToken = "1//0gShouldNeverBeInBackup123456";
        vault.upsertAccount(acc, true);
        File standaloneToken = new File(ctx.getFilesDir(), ".gemini/jetski-standalone-oauth-token");
        Files.write(standaloneToken.toPath(),
                "{\"token\":{\"refresh_token\":\"1//0gStandaloneShouldNeverLeak123\"}}".getBytes(StandardCharsets.UTF_8));

        // Seed 4 backup categories
        PromptManager.saveProfileJson(ctx, new JSONObject()
                .put("id", "p1")
                .put("name", "Neon Rule")
                .put("content", "Use structured diffs.")
                .put("enabled", true)
                .put("scope", "model")
                .put("families", new JSONArray().put("Gemini 4 Neon"))
                .toString());
        ThemePrefs.save(ctx, 1);
        DesktopModePrefs.setDesktopMode(ctx, true);
        File agentsMd = new File(ctx.getFilesDir(), ".gemini/config/AGENTS.md");
        agentsMd.getParentFile().mkdirs();
        Files.write(agentsMd.toPath(), "# Project Rules\n".getBytes(StandardCharsets.UTF_8));

        M3UsageIndexTestSuite.TestUsageBackend usageBackend = new M3UsageIndexTestSuite.TestUsageBackend();
        UsageIndexManager usageMgr = new UsageIndexManager(usageBackend, p -> 200L * 1024 * 1024, ctx.getFilesDir());
        usageMgr.upsertUsageBatchJson(new JSONObject().put("events", new JSONArray().put(new JSONObject()
                .put("eventId", "u1").put("familyId", "gemini-4-neon")
                .put("displayName", "Gemini 4 Neon").put("timestamp", 1764300000000L)
                .put("inputTokens", 120).put("outputTokens", 240))).toString());

        File projectsDir = new File(ctx.getFilesDir(), ".gemini/config/projects");
        projectsDir.mkdirs();
        Files.write(new File(projectsDir, "proj-alpha.json").toPath(),
                "{\"name\":\"Alpha\"}".getBytes(StandardCharsets.UTF_8));

        BackupManager bm = new BackupManager(ctx, usageMgr, p -> 200L * 1024 * 1024);
        JSONObject exportRes = new JSONObject(bm.exportBackupJson(new JSONObject()
                .put("fileName", "test-export.zip")
                .put("webSettings", new JSONObject()
                        .put("ag_ui_lang", "zh-Hant")
                        .put("agy_session_csrf_token", "MUST_BE_STRIPPED_CSRF"))
                .toString()));
        assertTrue(exportRes.optBoolean("ok"), "backup export ok: " + exportRes);
        assertTrue(exportRes.optBoolean("secretExcluded"), "secretExcluded=true");

        File zipFile = new File(exportRes.getString("filePath"));
        assertTrue(zipFile.isFile(), "ZIP written in app-private backups dir");

        // Inspect ZIP entries: zero accounts, zero secrets, zero stripped web keys
        List<String> zipPaths = new ArrayList<>();
        try (ZipInputStream zis = new ZipInputStream(new FileInputStream(zipFile))) {
            ZipEntry ze;
            while ((ze = zis.getNextEntry()) != null) {
                zipPaths.add(ze.getName());
                byte[] bytes = readAll(zis);
                String text = new String(bytes, StandardCharsets.UTF_8);
                assertTrue(!text.contains("ShouldNeverBeInBackup")
                        && !text.contains("StandaloneShouldNeverLeak")
                        && !text.contains("MUST_BE_STRIPPED_CSRF"),
                        "ZIP entry " + ze.getName() + " must not contain secrets");
            }
        }
        assertTrue(zipPaths.contains("manifest.json"), "manifest.json present");
        assertTrue(zipPaths.contains("prompts/system-prompts.json"), "prompts present");
        assertTrue(zipPaths.contains("settings/settings.json"), "settings present");
        assertTrue(zipPaths.contains("usage/usage_index_v2.json"), "usage_index present");
        assertTrue(zipPaths.contains("projects/files/proj-alpha.json"), "projects present");
        for (String zp : zipPaths) {
            assertTrue(!zp.contains("agy-accounts") && !zp.contains("jetski-standalone-oauth-token"),
                    "No credential path in ZIP: " + zp);
        }

        // listBackupFilesJson lists exported ZIP
        JSONObject listRes = new JSONObject(bm.listBackupFilesJson());
        assertTrue(listRes.optBoolean("ok") && listRes.getJSONArray("backups").length() == 1,
                "listBackupFilesJson returns 1 backup");

        // Secret content leaked into a project file MUST block export!
        Files.write(new File(projectsDir, "leaked.json").toPath(),
                "{\"oops\":\"1//0gLeakedSecretInsideProject12345\"}".getBytes(StandardCharsets.UTF_8));
        JSONObject blockedExport = new JSONObject(bm.exportBackupJson(new JSONObject()
                .put("fileName", "blocked.zip").toString()));
        assertTrue(!blockedExport.optBoolean("ok"), "export blocked when secret detected in entry");
        assertEquals("ERR_SECRET_MATERIAL_BLOCKED", blockedExport.optString("errorCode"),
                "ERR_SECRET_MATERIAL_BLOCKED");
        assertTrue(!new File(bm.backupsDir(), "blocked.zip").exists(), "blocked ZIP not published");
    }

    private static void testBackupPreflightSecurityAndFailurePaths() throws Exception {
        Context ctx = newCtx("vb06");
        M3UsageIndexTestSuite.TestUsageBackend usageBackend = new M3UsageIndexTestSuite.TestUsageBackend();
        UsageIndexManager usageMgr = new UsageIndexManager(usageBackend, p -> 200L * 1024 * 1024, ctx.getFilesDir());
        BackupManager bm = new BackupManager(ctx, usageMgr, p -> 200L * 1024 * 1024);

        // Create a baseline valid archive first
        PromptManager.saveProfileJson(ctx, new JSONObject()
                .put("id", "keep-1").put("name", "Keep Rule").put("content", "Keep me")
                .put("enabled", true).put("scope", "global").toString());
        JSONObject baseExport = new JSONObject(bm.exportBackupJson(
                new JSONObject().put("fileName", "valid.zip").toString()));
        File validZip = new File(baseExport.getString("filePath"));

        // 1. Path traversal entries in ZIP
        String[] badPaths = {"../evil.json", "..\\evil.json", "/abs/evil.json", "C:\\evil.json", "a\0b.json"};
        for (String bp : badPaths) {
            File badZip = new File(workRoot, "trav_" + Math.abs(bp.hashCode()) + ".zip");
            try (ZipOutputStream zos = new ZipOutputStream(new FileOutputStream(badZip))) {
                zos.putNextEntry(new ZipEntry(bp));
                zos.write("{}".getBytes(StandardCharsets.UTF_8));
                zos.closeEntry();
            }
            JSONObject pf = new JSONObject(bm.preflightBackupImportJson(
                    new JSONObject().put("filePath", badZip.getAbsolutePath()).toString()));
            assertTrue(!pf.optBoolean("ok"), "traversal path rejected: " + bp);
            assertEquals("ERR_PATH_TRAVERSAL", pf.optString("errorCode"), "ERR_PATH_TRAVERSAL for " + bp);
        }

        // 2. Corrupt SHA-256 checksum
        File badShaZip = new File(workRoot, "bad_sha.zip");
        copyZipModifyingEntry(validZip, badShaZip, "prompts/system-prompts.json",
                "{\"schemaVersion\":3,\"active\":\"default\",\"profiles\":[]}".getBytes(StandardCharsets.UTF_8), null);
        JSONObject pfSha = new JSONObject(bm.preflightBackupImportJson(
                new JSONObject().put("filePath", badShaZip.getAbsolutePath()).toString()));
        assertTrue(!pfSha.optBoolean("ok"), "corrupt SHA rejected");
        assertEquals("ERR_CORRUPT_CHECKSUM", pfSha.optString("errorCode"), "ERR_CORRUPT_CHECKSUM");

        // 3. Unsupported manifest schemaVersion (2 and float 1.5)
        File badVerZip = new File(workRoot, "bad_ver.zip");
        JSONObject badManifest = new JSONObject(baseExport.getJSONObject("manifest").toString());
        badManifest.put("schemaVersion", 2);
        copyZipModifyingEntry(validZip, badVerZip, "manifest.json",
                badManifest.toString(2).getBytes(StandardCharsets.UTF_8), null);
        JSONObject pfVer = new JSONObject(bm.preflightBackupImportJson(
                new JSONObject().put("filePath", badVerZip.getAbsolutePath()).toString()));
        assertTrue(!pfVer.optBoolean("ok"), "unsupported version rejected");
        assertEquals("ERR_UNSUPPORTED_VERSION", pfVer.optString("errorCode"), "ERR_UNSUPPORTED_VERSION");

        // 4. Unmanifested extra payload entry
        File unmanZip = new File(workRoot, "unmanifested.zip");
        copyZipModifyingEntry(validZip, unmanZip, null, null, "extra/rogue.json");
        JSONObject pfUnman = new JSONObject(bm.preflightBackupImportJson(
                new JSONObject().put("filePath", unmanZip.getAbsolutePath()).toString()));
        assertTrue(!pfUnman.optBoolean("ok"), "unmanifested entry rejected");
        assertEquals("ERR_UNMANIFESTED_ENTRY", pfUnman.optString("errorCode"), "ERR_UNMANIFESTED_ENTRY");

        // 5. Secret entry inside archive rejected
        File secretZip = new File(workRoot, "secret_entry.zip");
        try (ZipOutputStream zos = new ZipOutputStream(new FileOutputStream(secretZip))) {
            zos.putNextEntry(new ZipEntry("agy-accounts/accounts.vault.enc"));
            zos.write("{}".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        JSONObject pfSec = new JSONObject(bm.preflightBackupImportJson(
                new JSONObject().put("filePath", secretZip.getAbsolutePath()).toString()));
        assertTrue(!pfSec.optBoolean("ok"), "secret path in archive rejected");
        assertEquals("ERR_SECRET_DETECTED", pfSec.optString("errorCode"), "ERR_SECRET_DETECTED");

        // 6. Low storage space rejected
        BackupManager lowSpaceBm = new BackupManager(ctx, usageMgr, p -> 1024L * 1024L); // 1 MiB < 16 MiB margin
        JSONObject pfLow = new JSONObject(lowSpaceBm.preflightBackupImportJson(
                new JSONObject().put("filePath", validZip.getAbsolutePath()).toString()));
        assertTrue(!pfLow.optBoolean("ok"), "low space rejected");
        assertEquals("ERR_LOW_SPACE", pfLow.optString("errorCode"), "ERR_LOW_SPACE");

        // Original prompt still intact
        JSONObject livePrompts = new JSONObject(PromptManager.getStateJson(ctx));
        assertEquals(1, livePrompts.getJSONArray("profiles").length(), "live prompt intact after failed preflights");
    }

    private static void testBackupMergeReplaceAndRollback() throws Exception {
        // Phase A: build a backup archive from source context containing unknown model/family + settings + usage + projects
        Context srcCtx = newCtx("vb07_src");
        PromptManager.saveProfileJson(srcCtx, new JSONObject()
                .put("id", "imp-p1")
                .put("name", "Custom Future Model Rule")
                .put("content", "Future prompt content")
                .put("enabled", true)
                .put("scope", "model")
                .put("models", new JSONArray().put("MODEL_FUTURE_99X"))
                .put("families", new JSONArray().put("Future Family 99"))
                .toString());
        ThemePrefs.save(srcCtx, 2); // light
        DesktopModePrefs.setDesktopMode(srcCtx, true);
        File srcAgents = new File(srcCtx.getFilesDir(), ".gemini/config/AGENTS.md");
        srcAgents.getParentFile().mkdirs();
        Files.write(srcAgents.toPath(), "# Imported Agents\n".getBytes(StandardCharsets.UTF_8));

        M3UsageIndexTestSuite.TestUsageBackend srcUsageBackend = new M3UsageIndexTestSuite.TestUsageBackend();
        UsageIndexManager srcUsageMgr = new UsageIndexManager(srcUsageBackend, p -> 200L * 1024 * 1024, srcCtx.getFilesDir());
        srcUsageMgr.upsertUsageBatchJson(new JSONObject().put("events", new JSONArray().put(new JSONObject()
                .put("eventId", "imp-u1").put("familyId", "gemini-4-neon")
                .put("displayName", "Gemini 4 Neon").put("timestamp", 1764300000000L)
                .put("inputTokens", 777).put("outputTokens", 333))).toString());

        File srcProjDir = new File(srcCtx.getFilesDir(), ".gemini/config/projects");
        srcProjDir.mkdirs();
        Files.write(new File(srcProjDir, "imported-proj.json").toPath(),
                "{\"id\":\"imported\"}".getBytes(StandardCharsets.UTF_8));

        BackupManager srcBm = new BackupManager(srcCtx, srcUsageMgr, p -> 200L * 1024 * 1024);
        JSONObject exportRes = new JSONObject(srcBm.exportBackupJson(new JSONObject()
                .put("fileName", "bundle.zip")
                .put("webSettings", new JSONObject().put("ag_ui_lang", "en"))
                .toString()));
        assertTrue(exportRes.optBoolean("ok"), "source export ok");
        File bundleZip = new File(exportRes.getString("filePath"));

        // Phase B: target context with existing AccountVault + live prompts/settings/usage/projects
        Context dstCtx = newCtx("vb07_dst");
        JvmTestVaultCrypto dstCrypto = JvmTestVaultCrypto.random(false);
        AccountVault dstVault = new AccountVault(dstCtx, dstCrypto);
        AccountVault.AccountRecord dstAcc = new AccountVault.AccountRecord();
        dstAcc.id = "dst-active-uuid-0001";
        dstAcc.email = "dst@example.com";
        dstAcc.refreshToken = "1//0gDstActiveAccountToken99999";
        dstVault.upsertAccount(dstAcc, true);
        File dstStandalone = new File(dstCtx.getFilesDir(), ".gemini/jetski-standalone-oauth-token");
        String standaloneRaw = "{\"token\":{\"refresh_token\":\"1//0gDstStandaloneToken99999\"}}";
        Files.write(dstStandalone.toPath(), standaloneRaw.getBytes(StandardCharsets.UTF_8));
        String encVaultBefore = readText(dstVault.vaultEncryptedFile());

        PromptManager.saveProfileJson(dstCtx, new JSONObject()
                .put("id", "dst-p1")
                .put("name", "Existing Live Rule")
                .put("content", "Original live content")
                .put("enabled", true)
                .put("scope", "global")
                .toString());
        ThemePrefs.save(dstCtx, 1); // dark
        DesktopModePrefs.setDesktopMode(dstCtx, false);
        File dstProjDir = new File(dstCtx.getFilesDir(), ".gemini/config/projects");
        dstProjDir.mkdirs();
        Files.write(new File(dstProjDir, "existing-proj.json").toPath(),
                "{\"id\":\"existing\"}".getBytes(StandardCharsets.UTF_8));

        M3UsageIndexTestSuite.TestUsageBackend dstUsageBackend = new M3UsageIndexTestSuite.TestUsageBackend();
        UsageIndexManager dstUsageMgr = new UsageIndexManager(dstUsageBackend, p -> 200L * 1024 * 1024, dstCtx.getFilesDir());
        dstUsageMgr.upsertUsageBatchJson(new JSONObject().put("events", new JSONArray().put(new JSONObject()
                .put("eventId", "dst-u1").put("familyId", "gemini-4-carbon")
                .put("displayName", "Gemini 4 Carbon").put("timestamp", 1764200000000L)
                .put("inputTokens", 50).put("outputTokens", 50))).toString());

        BackupManager dstBm = new BackupManager(dstCtx, dstUsageMgr, p -> 200L * 1024 * 1024);

        // 1. Pre-flight check shows unknownConditions with needsManualReselection=true and accountsUntouched=true
        JSONObject pf = new JSONObject(dstBm.preflightBackupImportJson(new JSONObject()
                .put("filePath", bundleZip.getAbsolutePath())
                .put("mode", "merge")
                .toString()));
        assertTrue(pf.optBoolean("ok") && pf.optBoolean("canCommit"), "preflight merge ok: " + pf);
        assertTrue(pf.optBoolean("accountsUntouched"), "accountsUntouched=true");
        JSONArray unknownConds = pf.getJSONObject("categories").getJSONObject("prompts").getJSONArray("unknownConditions");
        assertEquals(1, unknownConds.length(), "1 unknown model/family warning");
        assertTrue(unknownConds.getJSONObject(0).getBoolean("needsManualReselection"),
                "needsManualReselection=true");

        // 2. A transient failure must allow the separate rollback restore to succeed.
        dstUsageBackend.failRestoreCallsRemaining = 1;
        JSONObject failCommit = new JSONObject(dstBm.commitBackupImportJson(new JSONObject()
                .put("filePath", bundleZip.getAbsolutePath())
                .put("mode", "replace")
                .toString()));
        dstUsageBackend.failOnRestore = false;
        assertTrue(!failCommit.optBoolean("ok") && !failCommit.optBoolean("committed"),
                "mid-commit failure returns committed=false");
        assertTrue(failCommit.optBoolean("rolledBack"), "rolledBack=true");
        assertTrue(failCommit.optBoolean("preservedOriginal"), "preservedOriginal=true");

        // Verify prompts, settings, usage, projects ALL rolled back to original state!
        JSONObject promptsAfterRollback = new JSONObject(PromptManager.getStateJson(dstCtx));
        assertEquals(1, promptsAfterRollback.getJSONArray("profiles").length(), "prompts rolled back to 1");
        assertEquals("dst-p1", promptsAfterRollback.getJSONArray("profiles").getJSONObject(0).getString("id"),
                "original prompt id restored");
        assertEquals(1, ThemePrefs.load(dstCtx), "theme rolled back to 1");
        assertTrue(!DesktopModePrefs.isDesktopMode(dstCtx), "desktopMode rolled back to false");
        assertTrue(new File(dstProjDir, "existing-proj.json").isFile(), "existing project preserved");
        assertTrue(!new File(dstProjDir, "imported-proj.json").exists(), "imported project not left behind");

        // A persistent storage error must not claim success or delete the original snapshot.
        dstUsageBackend.failOnRestore = true;
        JSONObject failedRollback = new JSONObject(dstBm.commitBackupImportJson(new JSONObject()
                .put("filePath", bundleZip.getAbsolutePath()).put("mode", "replace").toString()));
        dstUsageBackend.failOnRestore = false;
        assertTrue(!failedRollback.optBoolean("rolledBack"), "failed usage rollback must not report rolledBack=true");
        assertTrue(!failedRollback.optBoolean("preservedOriginal", true), "unverified rollback must not promise preserved originals");
        assertTrue(failedRollback.optBoolean("rollbackRetained"), "failed rollback snapshot retained");
        File retained = new File(failedRollback.getString("rollbackDirectory"));
        assertTrue(retained.isDirectory(), "retained rollback directory exists");
        File originalPrompt = new File(retained, "system-prompts.json");
        assertTrue(originalPrompt.isFile(), "original prompt snapshot is not deleted");
        JSONObject journal = new JSONObject(readText(new File(retained, "rollback-state.json")));
        assertEquals(1, journal.getInt("previousThemeMode"), "original settings are persisted in recovery journal");
        assertTrue(journal.getJSONObject("usageSnapshot").optBoolean("ok"), "original usage snapshot persisted");
        assertTrue(journal.getJSONObject("projectFileSHA256").has("existing-proj.json"), "project checksums persisted in recovery journal");
        JSONObject recoveredUsage = dstUsageMgr.commitRestore(journal.getJSONObject("usageSnapshot"), "replace");
        assertTrue(recoveredUsage.optBoolean("ok") && recoveredUsage.optBoolean("committed"), "retained usage snapshot is recoverable after storage error clears");
        assertEquals("dst-p1", new JSONObject(readText(originalPrompt)).getJSONArray("profiles").getJSONObject(0).getString("id"), "retained prompt keeps original id");
        deleteTree(retained);

        // 3. Successful category-scoped replace leaves AccountVault & standalone token 100% untouched!
        JSONObject okCommit = new JSONObject(dstBm.commitBackupImportJson(new JSONObject()
                .put("filePath", bundleZip.getAbsolutePath())
                .put("mode", "replace")
                .toString()));
        assertTrue(okCommit.optBoolean("ok") && okCommit.optBoolean("committed"), "replace commit ok: " + okCommit);
        assertTrue(okCommit.optBoolean("accountsUntouched"), "accountsUntouched=true");
        assertEquals("en", okCommit.getJSONObject("webPrefs").getString("ag_ui_lang"), "webPrefs returned");

        // Verify AccountVault untouched
        assertEquals(encVaultBefore, readText(dstVault.vaultEncryptedFile()),
                "accounts.vault.enc untouched after category replace");
        assertEquals(standaloneRaw, readText(dstStandalone),
                "jetski-standalone-oauth-token untouched after category replace");
        AccountVault checkVault = new AccountVault(dstCtx, dstCrypto);
        assertEquals("dst-active-uuid-0001", checkVault.buildListResponse().getString("activeAccountId"),
                "activeAccountId untouched");

        // Verify unknown model/family preserved raw in PromptManager
        JSONObject promptsAfterCommit = new JSONObject(PromptManager.getStateJson(dstCtx));
        assertEquals(1, promptsAfterCommit.getJSONArray("profiles").length(), "replaced prompts count=1");
        JSONObject impP = promptsAfterCommit.getJSONArray("profiles").getJSONObject(0);
        assertEquals("MODEL_FUTURE_99X", impP.getJSONArray("models").getString(0), "unknown model preserved raw");
        assertEquals("Future Family 99", impP.getJSONArray("families").getString(0), "unknown family preserved raw");

        // Verify settings, usage, projects replaced cleanly
        assertEquals(2, ThemePrefs.load(dstCtx), "theme replaced to 2");
        assertTrue(DesktopModePrefs.isDesktopMode(dstCtx), "desktopMode replaced to true");
        assertTrue(new File(dstCtx.getFilesDir(), ".gemini/config/AGENTS.md").isFile(), "AGENTS.md restored");
        assertEquals(1, dstUsageBackend.events.size(), "usage replaced");
        assertTrue(dstUsageBackend.events.containsKey("imp-u1"), "imp-u1 restored");
        assertTrue(!new File(dstProjDir, "existing-proj.json").exists()
                && new File(dstProjDir, "imported-proj.json").isFile(), "projects replaced cleanly");
    }

    private static void testPromptSettingsRollbackSnapshotIntegrity() throws Exception {
        for (String target : new String[]{"prompt", "history", "settings"}) {
            Context ctx = newCtx("rollback_integrity_" + target);
            boolean settings = "settings".equals(target);
            File current = new File(ctx.getFilesDir(), settings ? ".gemini/config/AGENTS.md" : "system-prompts.json");
            current.getParentFile().mkdirs();
            Files.write(current.toPath(), "original".getBytes(StandardCharsets.UTF_8));
            File history = new File(ctx.getFilesDir(), "system-prompts-history.json");
            if (!settings) Files.write(history.toPath(), "original-history".getBytes(StandardCharsets.UTF_8));
            ThemePrefs.save(ctx, 1);
            BackupManager manager = new BackupManager(ctx);
            File rollback = new File(ctx.getFilesDir(), ".backup-rollback/fixture");
            rollback.mkdirs();
            java.lang.reflect.Method capture = BackupManager.class.getDeclaredMethod("captureRollbackSnapshot", List.class, File.class);
            capture.setAccessible(true);
            Object snapshot = capture.invoke(manager, java.util.Arrays.asList(settings ? BackupManager.CATEGORY_SETTINGS : BackupManager.CATEGORY_PROMPTS), rollback);
            Files.write(current.toPath(), "current".getBytes(StandardCharsets.UTF_8));
            if (!settings) Files.write(history.toPath(), "current-history".getBytes(StandardCharsets.UTF_8));
            ThemePrefs.save(ctx, 2);
            File corrupt = new File(rollback, settings ? "AGENTS.md" : "history".equals(target) ? "system-prompts-history.json" : "system-prompts.json");
            Files.write(corrupt.toPath(), "corrupted".getBytes(StandardCharsets.UTF_8));
            java.lang.reflect.Method restore = BackupManager.class.getDeclaredMethod("restoreFromRollbackSnapshot", snapshot.getClass());
            restore.setAccessible(true);
            assertTrue(!((Boolean) restore.invoke(manager, snapshot)), "corrupt snapshot must fail: " + target);
            assertEquals("current", readText(current), "current file untouched: " + target);
            if (!settings) assertEquals("current-history", readText(history), "current prompt history untouched");
            else assertEquals(2, ThemePrefs.load(ctx), "settings not partly restored before file validation");
        }
    }

    private static void testProjectRollbackSnapshotIntegrity() throws Exception {
        for (String failure : new String[]{"missing-directory", "missing-file", "corrupt-file"}) {
            Context ctx = newCtx("project_rollback_" + failure);
            File projects = new File(ctx.getFilesDir(), ".gemini/config/projects");
            projects.mkdirs();
            File original = new File(projects, "original.json");
            Files.write(original.toPath(), "{\"state\":\"original\"}".getBytes(StandardCharsets.UTF_8));
            BackupManager manager = new BackupManager(ctx);
            File rollback = new File(ctx.getFilesDir(), ".backup-rollback/fixture");
            rollback.mkdirs();
            java.lang.reflect.Method capture = BackupManager.class.getDeclaredMethod(
                    "captureRollbackSnapshot", List.class, File.class);
            capture.setAccessible(true);
            Object snapshot = capture.invoke(manager, java.util.Arrays.asList(BackupManager.CATEGORY_PROJECTS), rollback);
            assertTrue(original.delete(), "fixture original removed to simulate partial commit");
            File current = new File(projects, "current.json");
            String currentJson = "{\"state\":\"partially-applied\"}";
            Files.write(current.toPath(), currentJson.getBytes(StandardCharsets.UTF_8));
            File backupFile = new File(rollback, "projects/original.json");
            if ("missing-directory".equals(failure)) deleteTree(new File(rollback, "projects"));
            else if ("missing-file".equals(failure)) assertTrue(backupFile.delete(), "fixture backup removed");
            else Files.write(backupFile.toPath(), "{\"state\":\"corrupt\"}".getBytes(StandardCharsets.UTF_8));
            java.lang.reflect.Method restore = BackupManager.class.getDeclaredMethod(
                    "restoreFromRollbackSnapshot", snapshot.getClass());
            restore.setAccessible(true);
            assertTrue(!((Boolean) restore.invoke(manager, snapshot)), "invalid project snapshot must fail rollback: " + failure);
            assertTrue(current.isFile(), "invalid snapshot must not delete current project data: " + failure);
            assertEquals(currentJson, readText(current), "current project bytes retained: " + failure);
        }
    }

    private static void testCrossLayerBackupJsJavaCompatibility() throws Exception {
        Context srcCtx = newCtx("vb08_src");
        PromptManager.saveProfileJson(srcCtx, new JSONObject()
                .put("id", "xl-p1")
                .put("name", "Unknown Family Prompt")
                .put("content", "Rule content")
                .put("enabled", true)
                .put("scope", "model")
                .put("models", new JSONArray().put("MODEL_XL_UNKNOWN"))
                .put("families", new JSONArray().put("XL Unknown Family"))
                .toString());
        ThemePrefs.save(srcCtx, 1);

        M3UsageIndexTestSuite.TestUsageBackend srcUsageBackend = new M3UsageIndexTestSuite.TestUsageBackend();
        UsageIndexManager srcUsageMgr = new UsageIndexManager(srcUsageBackend, p -> 200L * 1024 * 1024, srcCtx.getFilesDir());
        BackupManager srcBm = new BackupManager(srcCtx, srcUsageMgr, p -> 200L * 1024 * 1024);

        // Export using legacy "webPrefs" key as fallback AND verify "webSettings" also works
        JSONObject exportLegacyKey = new JSONObject(srcBm.exportBackupJson(new JSONObject()
                .put("fileName", "xl-webprefs.zip")
                .put("includeBase64", true)
                .put("webPrefs", new JSONObject().put("ag_ui_lang", "zh-Hant").put("ag_desktop_mode", "true"))
                .toString()));
        assertTrue(exportLegacyKey.optBoolean("ok"), "export with webPrefs fallback ok");
        String zipB64 = exportLegacyKey.getString("zipBase64");

        JSONObject listRes = new JSONObject(srcBm.listBackupFilesJson());
        assertTrue(listRes.optBoolean("ok") && listRes.getJSONArray("backups").length() == 1, "backups array populated");

        // Destination context: preflight & commit via both zipBase64 and base64Zip fallback
        Context dstCtx = newCtx("vb08_dst");
        M3UsageIndexTestSuite.TestUsageBackend dstUsageBackend = new M3UsageIndexTestSuite.TestUsageBackend();
        UsageIndexManager dstUsageMgr = new UsageIndexManager(dstUsageBackend, p -> 200L * 1024 * 1024, dstCtx.getFilesDir());
        BackupManager dstBm = new BackupManager(dstCtx, dstUsageMgr, p -> 200L * 1024 * 1024);

        JSONObject pfZipB64 = new JSONObject(dstBm.preflightBackupImportJson(new JSONObject()
                .put("fileName", "not-in-backups-dir.zip")
                .put("zipBase64", zipB64)
                .put("mode", "merge")
                .toString()));
        assertTrue(pfZipB64.optBoolean("ok") && pfZipB64.optBoolean("canCommit"), "preflight with zipBase64 ok: " + pfZipB64);
        assertTrue(pfZipB64.getJSONObject("spaceCheck").getBoolean("ok"), "spaceCheck.ok=true");
        assertEquals(1, pfZipB64.getJSONObject("categories").getJSONObject("prompts").getJSONArray("unknownConditions").length(),
                "unknownConditions surfaced");

        JSONObject pfBase64Zip = new JSONObject(dstBm.preflightBackupImportJson(new JSONObject()
                .put("fileName", "not-in-backups-dir.zip")
                .put("base64Zip", zipB64)
                .put("mode", "merge")
                .toString()));
        assertTrue(pfBase64Zip.optBoolean("ok") && pfBase64Zip.optBoolean("canCommit"), "preflight with base64Zip fallback ok");

        JSONObject commitRes = new JSONObject(dstBm.commitBackupImportJson(new JSONObject()
                .put("fileName", "not-in-backups-dir.zip")
                .put("zipBase64", zipB64)
                .put("mode", "merge")
                .toString()));
        assertTrue(commitRes.optBoolean("ok") && commitRes.optBoolean("committed"), "commit with zipBase64 ok");
        assertEquals("zh-Hant", commitRes.getJSONObject("webPrefs").getString("ag_ui_lang"), "webPrefs returned from commit");
        assertEquals("true", commitRes.getJSONObject("webPrefs").getString("ag_desktop_mode"), "ag_desktop_mode returned");
        assertTrue(commitRes.getJSONArray("appliedCategories").toString().contains("settings"), "appliedCategories includes settings");
    }

    // ---- Helpers ----

    private static void copyZipModifyingEntry(File srcZip, File dstZip, String replacePath,
                                              byte[] newBytes, String addExtraPath) throws IOException {
        try (ZipInputStream zis = new ZipInputStream(new FileInputStream(srcZip));
             ZipOutputStream zos = new ZipOutputStream(new FileOutputStream(dstZip))) {
            ZipEntry ze;
            while ((ze = zis.getNextEntry()) != null) {
                byte[] data = readAll(zis);
                if (replacePath != null && replacePath.equals(ze.getName())) {
                    data = newBytes;
                }
                zos.putNextEntry(new ZipEntry(ze.getName()));
                zos.write(data);
                zos.closeEntry();
            }
            if (addExtraPath != null) {
                zos.putNextEntry(new ZipEntry(addExtraPath));
                zos.write("{\"extra\":true}".getBytes(StandardCharsets.UTF_8));
                zos.closeEntry();
            }
            zos.finish();
        }
    }

    private static byte[] readAll(java.io.InputStream in) throws IOException {
        java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) >= 0) {
            baos.write(buf, 0, n);
        }
        return baos.toByteArray();
    }

    private static String readText(File f) throws IOException {
        return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteTree(c);
            }
        }
        f.delete();
    }
}
