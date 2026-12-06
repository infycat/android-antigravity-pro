import android.content.Context;

import com.agy.backup.StorageSpaceProvider;
import com.agy.usage.UsageEventContract;
import com.agy.usage.UsageIndexManager;
import com.agy.usage.UsageMigrationVerifier;
import com.agy.usage.UsageStorageBackend;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class M3UsageIndexTestSuite {

    private static int passed = 0;
    private static int failed = 0;
    private static File workRoot;

    public static void main(String[] args) throws Exception {
        String scratchArg = args.length > 0 ? args[0] : System.getProperty("java.io.tmpdir");
        workRoot = new File(scratchArg, "m3_usage_suite_" + System.currentTimeMillis());
        if (!workRoot.mkdirs() && !workRoot.isDirectory()) {
            throw new IOException("Cannot create test workRoot: " + workRoot);
        }
        System.out.println("=== M3 Pure-JVM Usage Index Test Suite ===");
        System.out.println("WorkRoot: " + workRoot.getAbsolutePath());

        try {
            runTest("M3U_T01_CanonicalContractAndZeroPiiWhitelist", M3UsageIndexTestSuite::testCanonicalContractAndZeroPii);
            runTest("M3U_T02_UpsertBatchTieredDedupAndCursors", M3UsageIndexTestSuite::testUpsertBatchTieredDedupAndCursors);
            runTest("M3U_T03_CopyFirstLegacyMigrationAndParity", M3UsageIndexTestSuite::testCopyFirstLegacyMigrationAndParity);
            runTest("M3U_T04_MigrationFailurePathsPreserveOriginal", M3UsageIndexTestSuite::testMigrationFailurePathsPreserveOriginal);
            runTest("M3U_T05_BackupAdapterExportPreflightMergeReplaceAndRollback", M3UsageIndexTestSuite::testBackupAdapterMergeReplaceAndRollback);
            runTest("M3U_T06_CrossLayerJsJavaContractAndClearIndex", M3UsageIndexTestSuite::testCrossLayerJsJavaContractAndClearIndex);
            runTest("M3U_T07_RecoveryFlagsAreNotFabricated", M3UsageIndexTestSuite::testRecoveryFlagsAreNotFabricated);
        } finally {
            deleteTree(workRoot);
        }

        System.out.println("=== M3 Usage Summary: passed=" + passed + " failed=" + failed + " ===");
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

    // ---- Test In-Memory Backend with Fault Injection ----

    static final class TestUsageBackend implements UsageStorageBackend {
        final Map<String, UsageEventContract.UsageEvent> events = new LinkedHashMap<>();
        final Map<String, UsageEventContract.ConversationCursor> cursors = new LinkedHashMap<>();
        final Map<String, String> meta = new LinkedHashMap<>();
        int schemaVersion = UsageEventContract.SCHEMA_VERSION;
        boolean failOnRestore = false;
        ParityResult forcedRestoreFailure;
        int failRestoreCallsRemaining = 0;
        boolean forceParityMismatchOnMigrate = false;

        @Override
        public synchronized UsageSnapshot loadSnapshot() throws IOException {
            if (schemaVersion > UsageEventContract.SCHEMA_VERSION) {
                throw new IOException("ERR_UNSUPPORTED_VERSION: DB version " + schemaVersion);
            }
            return new UsageSnapshot(schemaVersion,
                    new ArrayList<>(events.values()),
                    new ArrayList<>(cursors.values()),
                    new LinkedHashMap<>(meta));
        }

        @Override
        public synchronized BatchResult upsertBatch(List<UsageEventContract.UsageEvent> inEvents,
                                                    List<String> supersedeIds,
                                                    List<UsageEventContract.ConversationCursor> inCursors,
                                                    Map<String, String> metaPatch,
                                                    long pruneBeforeMs) throws IOException {
            if (schemaVersion > UsageEventContract.SCHEMA_VERSION) {
                throw new IOException("ERR_UNSUPPORTED_VERSION: DB version " + schemaVersion);
            }
            int deleted = 0;
            int upserted = 0;
            if (supersedeIds != null) {
                for (String id : supersedeIds) {
                    if (events.remove(id) != null) deleted++;
                }
            }
            if (inEvents != null) {
                for (UsageEventContract.UsageEvent ev : inEvents) {
                    if ((UsageEventContract.TIER_RESPONSE_ID.equals(ev.dedupTier)
                            || UsageEventContract.TIER_EXECUTION_ID.equals(ev.dedupTier))
                            && !ev.cascadeId.isEmpty()) {
                        String prov = ev.cascadeId + ":" + ev.sourceIndex;
                        if (!prov.equals(ev.eventId) && events.remove(prov) != null) deleted++;
                    }
                    if (UsageEventContract.TIER_RESPONSE_ID.equals(ev.dedupTier)
                            && !ev.executionId.isEmpty() && !ev.cascadeId.isEmpty()) {
                        Iterator<Map.Entry<String, UsageEventContract.UsageEvent>> it = events.entrySet().iterator();
                        while (it.hasNext()) {
                            UsageEventContract.UsageEvent cur = it.next().getValue();
                            if (UsageEventContract.TIER_EXECUTION_ID.equals(cur.dedupTier)
                                    && ev.executionId.equals(cur.executionId)
                                    && ev.cascadeId.equals(cur.cascadeId)
                                    && ev.sourceIndex == cur.sourceIndex
                                    && !ev.eventId.equals(cur.eventId)) {
                                it.remove();
                                deleted++;
                            }
                        }
                    }
                    events.put(ev.eventId, ev);
                    upserted++;
                }
            }
            if (pruneBeforeMs > 0L) {
                Iterator<Map.Entry<String, UsageEventContract.UsageEvent>> it = events.entrySet().iterator();
                while (it.hasNext()) {
                    if (it.next().getValue().timestamp < pruneBeforeMs) {
                        it.remove();
                        deleted++;
                    }
                }
            }
            if (inCursors != null) {
                for (UsageEventContract.ConversationCursor c : inCursors) {
                    cursors.put(c.cascadeId, c);
                }
            }
            if (metaPatch != null) {
                meta.putAll(metaPatch);
            }
            return new BatchResult(upserted, deleted, events.size());
        }

        @Override
        public synchronized ParityResult migrateFromLegacy(List<UsageEventContract.UsageEvent> inEvents,
                                                           UsageMigrationVerifier.UsageParityDigest expectedDigest,
                                                           String legacyHash,
                                                           String timeZoneId,
                                                           Map<String, String> metaPatch) throws IOException {
            if (schemaVersion > UsageEventContract.SCHEMA_VERSION) {
                return ParityResult.failure("ERR_UNSUPPORTED_VERSION", "Unsupported version " + schemaVersion);
            }
            // Copy-first staging simulation: stage into temp maps, verify parity before committing
            Map<String, UsageEventContract.UsageEvent> stagedSubset = new LinkedHashMap<>();
            for (UsageEventContract.UsageEvent ev : inEvents) {
                stagedSubset.put(ev.eventId, ev);
            }
            UsageMigrationVerifier.UsageParityDigest actual =
                    UsageMigrationVerifier.compute(new ArrayList<>(stagedSubset.values()), timeZoneId);
            if (forceParityMismatchOnMigrate) {
                return ParityResult.failure("ERR_PARITY_MISMATCH", "Simulated staging parity mismatch");
            }
            UsageMigrationVerifier.ParityCheckResult check =
                    UsageMigrationVerifier.verifyParity(expectedDigest, actual);
            if (!check.matched) {
                return ParityResult.failure("ERR_PARITY_MISMATCH", check.mismatchReason);
            }
            for (UsageEventContract.UsageEvent ev : inEvents) {
                if (!events.containsKey(ev.eventId)) {
                    events.put(ev.eventId, ev);
                }
            }
            if (legacyHash != null && !legacyHash.isEmpty()) {
                meta.put("legacyV1MigratedHash", legacyHash);
            }
            if (metaPatch != null) meta.putAll(metaPatch);
            return ParityResult.success(inEvents.size());
        }

        @Override
        public synchronized ParityResult restoreSnapshot(List<UsageEventContract.UsageEvent> inEvents,
                                                         List<UsageEventContract.ConversationCursor> inCursors,
                                                         Map<String, String> inMeta,
                                                         boolean replaceAll,
                                                         UsageMigrationVerifier.UsageParityDigest expectedDigest,
                                                         String timeZoneId) throws IOException {
            if (forcedRestoreFailure != null) return forcedRestoreFailure;
            if (failOnRestore || failRestoreCallsRemaining > 0) {
                if (failRestoreCallsRemaining > 0) failRestoreCallsRemaining--;
                throw new IOException("ERR_STORAGE_IO: Simulated mid-commit SQLite restore failure");
            }
            if (schemaVersion > UsageEventContract.SCHEMA_VERSION) {
                return ParityResult.failure("ERR_UNSUPPORTED_VERSION", "Unsupported version " + schemaVersion);
            }
            UsageMigrationVerifier.UsageParityDigest actual =
                    UsageMigrationVerifier.compute(inEvents, timeZoneId);
            UsageMigrationVerifier.ParityCheckResult check =
                    UsageMigrationVerifier.verifyParity(expectedDigest, actual);
            if (!check.matched) {
                return ParityResult.failure("ERR_PARITY_MISMATCH", check.mismatchReason);
            }
            if (replaceAll) {
                events.clear();
                cursors.clear();
                meta.clear();
            }
            for (UsageEventContract.UsageEvent ev : inEvents) {
                events.put(ev.eventId, ev);
            }
            for (UsageEventContract.ConversationCursor c : inCursors) {
                UsageEventContract.ConversationCursor prev = cursors.get(c.cascadeId);
                if (!replaceAll && prev != null) {
                    cursors.put(c.cascadeId, new UsageEventContract.ConversationCursor(
                            c.cascadeId,
                            Math.max(prev.cursor, c.cursor),
                            Math.max(prev.stepCursor, c.stepCursor),
                            Math.max(prev.lastModifiedMs, c.lastModifiedMs),
                            Math.max(prev.lastReadAtMs, c.lastReadAtMs),
                            prev.completed || c.completed,
                            c.lastError
                    ));
                } else {
                    cursors.put(c.cascadeId, c);
                }
            }
            if (inMeta != null) meta.putAll(inMeta);
            return ParityResult.success(inEvents.size());
        }

        @Override
        public int getSchemaVersion() {
            return schemaVersion;
        }

        @Override
        public boolean verifyIntegrity() {
            return true;
        }

        @Override
        public long getEstimatedSizeBytes() {
            return events.size() * 256L;
        }

        @Override
        public synchronized void clearIndex() throws IOException {
            if (schemaVersion > UsageEventContract.SCHEMA_VERSION) {
                throw new IOException("ERR_UNSUPPORTED_VERSION: Unsupported version " + schemaVersion);
            }
            events.clear();
            cursors.clear();
            meta.clear();
        }
    }

    private static StorageSpaceProvider fixedSpace(long bytes) {
        return path -> bytes;
    }

    // ---- Tests ----

    private static void testCanonicalContractAndZeroPii() throws Exception {
        // Legacy alias normalization + unverified accountId stripping
        JSONObject raw = new JSONObject()
                .put("id", "message:r1:Gemini 4 Neon")
                .put("at", 1764300000000L)
                .put("model", "Gemini 4 Neon (High)")
                .put("modelId", "MODEL_PLACEHOLDER_M532")
                .put("familyId", "gemini-4-neon")
                .put("input", 100)
                .put("output", 250)
                .put("cacheRead", 40)
                .put("cacheWrite", 10)
                .put("accountScope", "verified_account")
                .put("accountId", "user@example.com"); // Not a SHA-256 -> must strip!

        UsageEventContract.UsageEvent ev = UsageEventContract.parseAndValidateEvent(raw);
        assertEquals(UsageEventContract.SCOPE_DEVICE_CROSS_ACCOUNT, ev.accountScope,
                "Non-SHA256 accountId must downgrade scope to device_cross_account");
        assertTrue(ev.accountId == null, "Non-SHA256 accountId must be nulled");
        assertEquals(400L, ev.totalTokens(), "totalTokens = input + output + cacheRead + cacheWrite");

        // Valid SHA-256 accountId accepted under verified_account
        String sha = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        raw.put("accountId", sha);
        UsageEventContract.UsageEvent verified = UsageEventContract.parseAndValidateEvent(raw);
        assertEquals(UsageEventContract.SCOPE_VERIFIED_ACCOUNT, verified.accountScope, "Valid SHA256 accepted");
        assertEquals(sha, verified.accountId, "SHA256 preserved");

        // Forbidden PII / secret fields rejected
        String[] badKeys = {"prompt", "thinkingOutputTokens", "email", "accessToken", "refresh_token", "rawStoredTokenJson"};
        for (String bk : badKeys) {
            JSONObject bad = new JSONObject(raw.toString()).put(bk, "val");
            boolean rejected = false;
            try {
                UsageEventContract.parseAndValidateEvent(bad);
            } catch (UsageEventContract.ContractException ce) {
                rejected = "ERR_FORBIDDEN_FIELD".equals(ce.errorCode);
            }
            assertTrue(rejected, "Forbidden key '" + bk + "' must be rejected");
        }

        // Embedded token string rejected
        JSONObject secretInModel = new JSONObject(raw.toString())
                .put("rawModelLabel", "1//0gAbCdEfGhIjKlMnOpQrStUvWxYz");
        boolean secretRejected = false;
        try {
            UsageEventContract.parseAndValidateEvent(secretInModel);
        } catch (UsageEventContract.ContractException ce) {
            secretRejected = "ERR_SECRET_MATERIAL".equals(ce.errorCode);
        }
        assertTrue(secretRejected, "Embedded Google refresh token must be rejected");
    }

    private static void testUpsertBatchTieredDedupAndCursors() throws Exception {
        TestUsageBackend backend = new TestUsageBackend();
        UsageIndexManager mgr = new UsageIndexManager(backend, fixedSpace(100L * 1024 * 1024), workRoot);

        long ts = 1764300000000L;
        // Step 1: provisional cascadeIndex event
        JSONObject b1 = new JSONObject()
                .put("events", new JSONArray().put(new JSONObject()
                        .put("eventId", "conv-1:0")
                        .put("dedupTier", "cascadeIndex")
                        .put("cascadeId", "conv-1")
                        .put("sourceIndex", 0)
                        .put("familyId", "gemini-4-neon")
                        .put("displayName", "Gemini 4 Neon")
                        .put("timestamp", ts)
                        .put("inputTokens", 10)
                        .put("outputTokens", 20)))
                .put("cursors", new JSONArray().put(new JSONObject()
                        .put("cascadeId", "conv-1")
                        .put("cursor", 1)
                        .put("stepCursor", 2)
                        .put("lastModifiedMs", ts)
                        .put("lastReadAtMs", ts)
                        .put("completed", false)));
        JSONObject r1 = new JSONObject(mgr.upsertUsageBatchJson(b1.toString()));
        assertTrue(r1.optBoolean("ok"), "batch 1 ok");
        assertEquals(1, r1.optInt("totalEvents"), "1 event after provisional");

        // Step 2: upgrade to executionId
        JSONObject b2 = new JSONObject()
                .put("events", new JSONArray().put(new JSONObject()
                        .put("eventId", "execution:exec-99:" + ts + ":Gemini 4 Neon")
                        .put("dedupTier", "executionId")
                        .put("executionId", "exec-99")
                        .put("cascadeId", "conv-1")
                        .put("sourceIndex", 0)
                        .put("familyId", "gemini-4-neon")
                        .put("displayName", "Gemini 4 Neon")
                        .put("timestamp", ts)
                        .put("inputTokens", 15)
                        .put("outputTokens", 35)));
        JSONObject r2 = new JSONObject(mgr.upsertUsageBatchJson(b2.toString()));
        assertTrue(r2.optBoolean("ok"), "batch 2 ok");
        assertEquals(1, r2.optInt("deleted"), "provisional cascadeIndex superseded");
        assertEquals(1, r2.optInt("totalEvents"), "still 1 event after executionId upgrade");

        // Step 3: upgrade to responseId
        JSONObject b3 = new JSONObject()
                .put("events", new JSONArray().put(new JSONObject()
                        .put("eventId", "message:resp-777:Gemini 4 Neon")
                        .put("dedupTier", "responseId")
                        .put("responseId", "resp-777")
                        .put("executionId", "exec-99")
                        .put("cascadeId", "conv-1")
                        .put("sourceIndex", 0)
                        .put("familyId", "gemini-4-neon")
                        .put("displayName", "Gemini 4 Neon")
                        .put("timestamp", ts)
                        .put("inputTokens", 20)
                        .put("outputTokens", 50)));
        JSONObject r3 = new JSONObject(mgr.upsertUsageBatchJson(b3.toString()));
        assertTrue(r3.optBoolean("ok"), "batch 3 ok");
        assertEquals(1, r3.optInt("deleted"), "executionId superseded by responseId");
        assertEquals(1, r3.optInt("totalEvents"), "still 1 event after responseId upgrade");

        // Step 4: duplicate responseId overwrites without inflating count
        JSONObject b4 = new JSONObject()
                .put("events", new JSONArray().put(new JSONObject()
                        .put("eventId", "message:resp-777:Gemini 4 Neon")
                        .put("dedupTier", "responseId")
                        .put("responseId", "resp-777")
                        .put("executionId", "exec-99")
                        .put("cascadeId", "conv-1")
                        .put("sourceIndex", 0)
                        .put("familyId", "gemini-4-neon")
                        .put("displayName", "Gemini 4 Neon")
                        .put("timestamp", ts)
                        .put("inputTokens", 25)
                        .put("outputTokens", 60)))
                .put("cursors", new JSONArray().put(new JSONObject()
                        .put("cascadeId", "conv-1")
                        .put("cursor", 1)
                        .put("stepCursor", 2)
                        .put("lastModifiedMs", ts + 1000)
                        .put("lastReadAtMs", ts + 1000)
                        .put("completed", true)));
        JSONObject r4 = new JSONObject(mgr.upsertUsageBatchJson(b4.toString()));
        assertTrue(r4.optBoolean("ok"), "batch 4 ok");
        assertEquals(1, r4.optInt("totalEvents"), "idempotent overwrite keeps 1 event");

        JSONObject state = new JSONObject(mgr.getUsageIndexStateJson());
        assertEquals(25L, state.getJSONArray("events").getJSONObject(0).getLong("inputTokens"),
                "latest token value persisted");
        assertTrue(state.getJSONArray("cursors").getJSONObject(0).getBoolean("completed"),
                "cursor completed=true persisted");
    }

    private static void testCopyFirstLegacyMigrationAndParity() throws Exception {
        TestUsageBackend backend = new TestUsageBackend();
        UsageIndexManager mgr = new UsageIndexManager(backend, fixedSpace(100L * 1024 * 1024), workRoot);

        long day1 = 1764201600000L; // 2025-11-27 UTC
        long day2 = 1764288000000L; // 2025-11-28 UTC
        JSONObject legacyEvents = new JSONObject()
                .put("message:m1:Gemini 4 Neon", new JSONObject()
                        .put("id", "message:m1:Gemini 4 Neon")
                        .put("at", day1)
                        .put("model", "Gemini 4 Neon (High)")
                        .put("modelId", "MODEL_PLACEHOLDER_M532")
                        .put("familyId", "gemini-4-neon")
                        .put("input", 100)
                        .put("output", 200)
                        .put("cacheRead", 50)
                        .put("cacheWrite", 10))
                .put("message:m2:Gemini 4 Carbon", new JSONObject()
                        .put("id", "message:m2:Gemini 4 Carbon")
                        .put("at", day2)
                        .put("model", "Gemini 4 Carbon (Medium)")
                        .put("modelId", "MODEL_PLACEHOLDER_M437")
                        .put("familyId", "gemini-4-carbon")
                        .put("input", 300)
                        .put("output", 400)
                        .put("cacheRead", 0)
                        .put("cacheWrite", 25));
        JSONObject legacyRoot = new JSONObject()
                .put("version", 1)
                .put("events", legacyEvents);

        List<UsageEventContract.UsageEvent> expectedList = new ArrayList<>();
        expectedList.add(UsageEventContract.parseAndValidateEvent(legacyEvents.getJSONObject("message:m1:Gemini 4 Neon")));
        expectedList.add(UsageEventContract.parseAndValidateEvent(legacyEvents.getJSONObject("message:m2:Gemini 4 Carbon")));
        UsageMigrationVerifier.UsageParityDigest baseline =
                UsageMigrationVerifier.compute(expectedList, "UTC");

        JSONObject req = new JSONObject()
                .put("legacyV1Json", legacyRoot.toString())
                .put("baselineDigest", baseline.toJson())
                .put("timeZone", "UTC");

        JSONObject res = new JSONObject(mgr.migrateLegacyUsageJson(req.toString()));
        assertTrue(res.optBoolean("ok"), "migration succeeds: " + res);
        assertTrue(res.optBoolean("parityVerified"), "parityVerified=true");
        assertTrue(res.optBoolean("preservedOriginal"), "preservedOriginal=true");
        assertEquals(2, res.optInt("migratedCount"), "2 events migrated");

        JSONObject state = new JSONObject(mgr.getUsageIndexStateJson());
        assertEquals(2, state.getJSONArray("events").length(), "2 events stored");
        assertEquals("device_cross_account",
                state.getJSONArray("events").getJSONObject(0).getString("accountScope"),
                "migrated v1 events strictly marked device_cross_account");

        // Idempotent second run
        JSONObject res2 = new JSONObject(mgr.migrateLegacyUsageJson(req.toString()));
        assertTrue(res2.optBoolean("ok"), "second migration call ok");
        assertTrue(res2.optBoolean("alreadyMigrated"), "idempotent alreadyMigrated=true");
        assertEquals(0, res2.optInt("migratedCount"), "0 re-migrated");
    }

    private static void testMigrationFailurePathsPreserveOriginal() throws Exception {
        TestUsageBackend backend = new TestUsageBackend();
        UsageIndexManager mgr = new UsageIndexManager(backend, fixedSpace(100L * 1024 * 1024), workRoot);

        // Seed existing live event
        mgr.upsertUsageBatchJson(new JSONObject().put("events", new JSONArray().put(new JSONObject()
                .put("eventId", "live-1")
                .put("familyId", "gemini-4-neon")
                .put("displayName", "Gemini 4 Neon")
                .put("timestamp", 1764300000000L)
                .put("inputTokens", 500)
                .put("outputTokens", 500))).toString());

        // 1. Corrupt legacy JSON
        JSONObject corruptRes = new JSONObject(mgr.migrateLegacyUsageJson(
                new JSONObject().put("legacyV1Json", "{not-valid-json").toString()));
        assertTrue(!corruptRes.optBoolean("ok"), "corrupt legacy rejected");
        assertEquals("ERR_CORRUPT_LEGACY", corruptRes.optString("errorCode"), "ERR_CORRUPT_LEGACY");
        assertTrue(corruptRes.optBoolean("preservedOriginal"), "preservedOriginal=true");
        assertEquals(1, backend.events.size(), "live-1 preserved after corrupt migration");

        // 2. Low disk space
        UsageIndexManager lowSpaceMgr = new UsageIndexManager(backend, fixedSpace(1024L), workRoot);
        JSONObject validLegacy = new JSONObject()
                .put("version", 1)
                .put("events", new JSONObject().put("e1", new JSONObject()
                        .put("id", "e1").put("at", 1764300000000L).put("model", "Gemini 4 Neon")
                        .put("input", 10).put("output", 20)));
        JSONObject lowRes = new JSONObject(lowSpaceMgr.migrateLegacyUsageJson(
                new JSONObject().put("legacyV1Json", validLegacy.toString()).toString()));
        assertTrue(!lowRes.optBoolean("ok"), "low space rejected");
        assertEquals("ERR_LOW_SPACE", lowRes.optString("errorCode"), "ERR_LOW_SPACE");
        assertTrue(lowRes.optBoolean("preservedOriginal"), "preservedOriginal=true");
        assertEquals(1, backend.events.size(), "live-1 preserved after low space");

        // 3. Parity mismatch
        backend.forceParityMismatchOnMigrate = true;
        JSONObject parityRes = new JSONObject(mgr.migrateLegacyUsageJson(
                new JSONObject().put("legacyV1Json", validLegacy.toString()).toString()));
        backend.forceParityMismatchOnMigrate = false;
        assertTrue(!parityRes.optBoolean("ok"), "parity mismatch rejected");
        assertEquals("ERR_PARITY_MISMATCH", parityRes.optString("errorCode"), "ERR_PARITY_MISMATCH");
        assertEquals(1, backend.events.size(), "live-1 preserved after parity mismatch");

        // 4. Unsupported legacy version > 2
        JSONObject futureLegacy = new JSONObject()
                .put("version", 99)
                .put("events", new JSONObject());
        JSONObject futureRes = new JSONObject(mgr.migrateLegacyUsageJson(
                new JSONObject().put("legacyV1Json", futureLegacy.toString()).toString()));
        assertTrue(!futureRes.optBoolean("ok"), "unsupported legacy version rejected");
        assertEquals("ERR_UNSUPPORTED_VERSION", futureRes.optString("errorCode"), "ERR_UNSUPPORTED_VERSION");
        assertEquals(1, backend.events.size(), "live-1 preserved after unsupported legacy version");

        // 5. Unsupported target DB version > 2
        backend.schemaVersion = 3;
        JSONObject dbFutureRes = new JSONObject(mgr.getUsageIndexStateJson());
        assertTrue(!dbFutureRes.optBoolean("ok"), "DB version > 2 fails closed");
        assertEquals("ERR_UNSUPPORTED_VERSION", dbFutureRes.optString("errorCode"), "ERR_UNSUPPORTED_VERSION on DB v3");
    }

    private static void testRecoveryFlagsAreNotFabricated() throws Exception {
        TestUsageBackend backend = new TestUsageBackend();
        UsageIndexManager mgr = new UsageIndexManager(backend, fixedSpace(100L * 1024 * 1024), workRoot);
        JSONObject exported = mgr.exportBackupCategoryJson();
        backend.forcedRestoreFailure = UsageStorageBackend.ParityResult.failureWithRecovery(
                "ERR_ROLLBACK_FAILED", "retained recovery", false, false, "test.pre-migrate.bak");
        JSONObject result = mgr.commitRestore(exported, "replace");
        assertTrue(!result.optBoolean("ok"), "restore failure remains failure");
        assertTrue(!result.optBoolean("preservedOriginal", true), "active original restoration is not invented");
        assertTrue(!result.optBoolean("originalRestored", true), "restoration flag propagated");
        assertEquals("test.pre-migrate.bak", result.optString("recoveryBackup"), "retained recovery filename propagated");
    }

    private static void testBackupAdapterMergeReplaceAndRollback() throws Exception {
        TestUsageBackend backend = new TestUsageBackend();
        UsageIndexManager mgr = new UsageIndexManager(backend, fixedSpace(100L * 1024 * 1024), workRoot);

        mgr.upsertUsageBatchJson(new JSONObject()
                .put("events", new JSONArray().put(new JSONObject()
                        .put("eventId", "ev-1")
                        .put("familyId", "gemini-4-neon")
                        .put("displayName", "Gemini 4 Neon")
                        .put("timestamp", 1764300000000L)
                        .put("inputTokens", 100)
                        .put("outputTokens", 200)))
                .put("cursors", new JSONArray().put(new JSONObject()
                        .put("cascadeId", "c1").put("cursor", 5).put("stepCursor", 10)
                        .put("lastModifiedMs", 1764300000000L).put("completed", false)))
                .toString());

        JSONObject exported = mgr.exportBackupCategoryJson();
        assertTrue(exported.optBoolean("ok"), "exportBackupCategoryJson ok");
        assertEquals(2, exported.optInt("schemaVersion"), "schemaVersion=2");

        // Modify incoming backup to have ev-1 (updated) + ev-2 (new) and higher cursor
        JSONObject payload = exported.getJSONObject("payload");
        JSONArray eventsArr = payload.getJSONArray("events");
        eventsArr.getJSONObject(0).put("inputTokens", 150);
        eventsArr.put(new JSONObject()
                .put("schemaVersion", 2)
                .put("eventId", "ev-2")
                .put("familyId", "gemini-4-carbon")
                .put("displayName", "Gemini 4 Carbon")
                .put("timestamp", 1764300500000L)
                .put("inputTokens", 50)
                .put("outputTokens", 80));
        payload.getJSONArray("cursors").getJSONObject(0).put("cursor", 12).put("completed", true);

        JSONObject pfMerge = mgr.preflightRestore(exported, "merge");
        assertTrue(pfMerge.optBoolean("ok") && pfMerge.optBoolean("valid"), "preflight merge ok");
        assertEquals(1, pfMerge.optInt("existingCount"), "existing=1");
        assertEquals(2, pfMerge.optInt("incomingCount"), "incoming=2");
        assertEquals(1, pfMerge.optInt("newCount"), "new=1");
        assertEquals(1, pfMerge.optInt("overlapCount"), "overlap=1");
        assertEquals(1, pfMerge.optInt("updatedCount"), "updated=1");
        assertEquals(2, pfMerge.optInt("projectedCount"), "projected=2");

        // Reject unsupported schemaVersion
        JSONObject badSchema = new JSONObject(exported.toString());
        badSchema.getJSONObject("payload").put("schemaVersion", 9);
        JSONObject pfBad = mgr.preflightRestore(badSchema, "merge");
        assertTrue(!pfBad.optBoolean("ok"), "unsupported version blocked");
        assertEquals("ERR_UNSUPPORTED_VERSION", pfBad.optString("errorCode"), "ERR_UNSUPPORTED_VERSION");

        // Simulated restore failure preserves live state
        backend.failOnRestore = true;
        JSONObject failCommit = mgr.commitRestore(exported, "replace");
        backend.failOnRestore = false;
        assertTrue(!failCommit.optBoolean("ok") && !failCommit.optBoolean("committed"), "failed commit returns false");
        assertTrue(!failCommit.optBoolean("preservedOriginal", true), "unverified backend exception must not promise original preservation");
        assertEquals(1, backend.events.size(), "live state untouched after restore failure");
        assertEquals(100L, backend.events.get("ev-1").inputTokens, "ev-1 original tokens untouched");

        // Real merge commit succeeds
        JSONObject okCommit = mgr.commitRestore(exported, "merge");
        assertTrue(okCommit.optBoolean("ok") && okCommit.optBoolean("committed"), "merge commit ok");
        assertTrue(okCommit.optBoolean("parityVerified"), "parityVerified=true");
        assertEquals(2, backend.events.size(), "2 events after merge");
        assertEquals(12L, backend.cursors.get("c1").cursor, "cursor advanced to max(5, 12)");
        assertTrue(backend.cursors.get("c1").completed, "cursor completed=true");
    }

    private static void testCrossLayerJsJavaContractAndClearIndex() throws Exception {
        TestUsageBackend backend = new TestUsageBackend();
        UsageIndexManager mgr = new UsageIndexManager(backend, fixedSpace(100L * 1024 * 1024), workRoot);

        long dayTs = 1764288000000L; // 2025-11-28 UTC
        JSONObject jsEvent = new JSONObject()
                .put("schemaVersion", 2)
                .put("eventId", "message:js1:Gemini 4 Neon")
                .put("dedupTier", "responseId")
                .put("rawModelId", "MODEL_PLACEHOLDER_M532")
                .put("rawModelLabel", "Gemini 4 Neon (High)")
                .put("familyId", "gemini-4-neon")
                .put("displayName", "Gemini 4 Neon")
                .put("timestamp", dayTs)
                .put("inputTokens", 100)
                .put("outputTokens", 50)
                .put("cacheReadTokens", 10)
                .put("cacheWriteTokens", 5)
                .put("accountScope", "device_cross_account")
                .put("accountId", JSONObject.NULL);

        // 1. JS computeParityDigest bucket shape with ONLY legacy "count" (and with both "eventCount"+"count")
        JSONObject jsCountOnlyDigest = new JSONObject()
                .put("eventCount", 1)
                .put("totalInput", 100)
                .put("totalOutput", 50)
                .put("totalCacheRead", 10)
                .put("totalCacheWrite", 5)
                .put("grandTotal", 165)
                .put("byDay", new JSONObject().put("2025-11-28", new JSONObject()
                        .put("count", 1).put("input", 100).put("output", 50).put("cacheRead", 10).put("cacheWrite", 5).put("total", 165)))
                .put("byModel", new JSONObject().put("gemini-4-neon", new JSONObject()
                        .put("count", 1).put("input", 100).put("output", 50).put("cacheRead", 10).put("cacheWrite", 5).put("total", 165)));

        JSONObject migRes = new JSONObject(mgr.migrateLegacyUsageJson(new JSONObject()
                .put("events", new JSONArray().put(jsEvent))
                .put("baselineDigest", jsCountOnlyDigest)
                .put("legacyHash", "deadbeef01")
                .put("timeZone", "UTC")
                .toString()));
        assertTrue(migRes.optBoolean("ok") && migRes.optBoolean("parityVerified"),
                "count-only JS digest passes BucketTotals.fromJson parity: " + migRes);

        // 2. upsertUsageBatchJson accepts both canonical flat counters and nested diagnostics/lastUpdatedAt
        JSONObject nestedMetaRes = new JSONObject(mgr.upsertUsageBatchJson(new JSONObject()
                .put("events", new JSONArray())
                .put("metaPatch", new JSONObject()
                        .put("lastUpdatedAt", 1764288001234L)
                        .put("diagnostics", new JSONObject()
                                .put("missingTimestampCount", 3)
                                .put("missingUsageCount", 2)
                                .put("unknownModelCount", 1)
                                .put("fetchFailureCount", 4)))
                .toString()));
        assertTrue(nestedMetaRes.optBoolean("ok"), "nested metaPatch accepted");
        JSONObject metaAfterNested = nestedMetaRes.getJSONObject("meta");
        assertEquals("1764288001234", metaAfterNested.getString("lastUpdatedAtMs"), "lastUpdatedAt normalized to lastUpdatedAtMs");
        assertEquals("3", metaAfterNested.getString("missingTimestampCount"), "missingTimestampCount flattened");
        assertEquals("2", metaAfterNested.getString("missingUsageCount"), "missingUsageCount flattened");
        assertEquals("1", metaAfterNested.getString("unknownModelCount"), "unknownModelCount flattened");
        assertEquals("4", metaAfterNested.getString("fetchFailureCount"), "fetchFailureCount flattened");

        JSONObject flatMetaRes = new JSONObject(mgr.upsertUsageBatchJson(new JSONObject()
                .put("events", new JSONArray())
                .put("metaPatch", new JSONObject()
                        .put("lastUpdatedAtMs", 1764288009999L)
                        .put("missingTimestampCount", 7)
                        .put("fetchFailureCount", 0))
                .toString()));
        assertTrue(flatMetaRes.optBoolean("ok"), "flat metaPatch accepted");
        assertEquals("1764288009999", flatMetaRes.getJSONObject("meta").getString("lastUpdatedAtMs"), "flat lastUpdatedAtMs preserved");
        assertEquals("7", flatMetaRes.getJSONObject("meta").getString("missingTimestampCount"), "flat missingTimestampCount updated");

        // 3. clearUsageIndexJson clears index cleanly and fails closed on unsupported DB version
        JSONObject clrRes = new JSONObject(mgr.clearUsageIndexJson());
        assertTrue(clrRes.optBoolean("ok") && clrRes.optBoolean("cleared"), "clearUsageIndexJson ok");
        assertEquals(0, backend.events.size(), "events cleared");
        assertEquals(0, backend.meta.size(), "meta cleared");

        backend.schemaVersion = 3;
        JSONObject failClr = new JSONObject(mgr.clearUsageIndexJson());
        assertTrue(!failClr.optBoolean("ok"), "clearUsageIndexJson fails closed on schemaVersion > 2");
        assertEquals("ERR_UNSUPPORTED_VERSION", failClr.optString("errorCode"), "ERR_UNSUPPORTED_VERSION");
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
