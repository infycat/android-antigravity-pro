package com.agy.usage;

import android.content.Context;

import com.agy.backup.AndroidStorageSpaceProvider;
import com.agy.backup.StorageSpaceProvider;
import com.agy.util.SensitiveDataRedactor;
import com.agy.util.Sha256;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Coordinates incremental usage persistence, legacy {@code agy.usage.events.v1}
 * copy-first verified migration, and selective backup/restore for {@code "usage_index"}.
 */
public final class UsageIndexManager {

    public static final String CATEGORY_USAGE_INDEX = "usage_index";
    private static final long MIN_SPACE_BYTES = 4L * 1024L * 1024L;

    private final UsageStorageBackend backend;
    private final StorageSpaceProvider spaceProvider;
    private final File storageDir;
    private final Object lock = new Object();

    public UsageIndexManager(Context context) {
        this(new UsageIndexSqliteStore(context),
                new AndroidStorageSpaceProvider(),
                context != null ? context.getFilesDir() : new File("."));
    }

    public UsageIndexManager(UsageStorageBackend backend, StorageSpaceProvider spaceProvider) {
        this(backend, spaceProvider, new File("."));
    }

    public UsageIndexManager(UsageStorageBackend backend,
                             StorageSpaceProvider spaceProvider,
                             File storageDir) {
        this.backend = backend;
        this.spaceProvider = spaceProvider != null ? spaceProvider : new AndroidStorageSpaceProvider();
        this.storageDir = storageDir != null ? storageDir : new File(".");
    }

    public String getUsageIndexStateJson() {
        synchronized (lock) {
            try {
                int ver = backend.getSchemaVersion();
                if (ver > UsageEventContract.SCHEMA_VERSION) {
                    return errorJson("ERR_UNSUPPORTED_VERSION",
                            "Unsupported usage index version " + ver + " > " + UsageEventContract.SCHEMA_VERSION);
                }
                UsageStorageBackend.UsageSnapshot snap = backend.loadSnapshot();
                JSONObject resp = new JSONObject();
                resp.put("ok", true);
                resp.put("schemaVersion", snap.schemaVersion);
                JSONArray eventsArr = new JSONArray();
                for (UsageEventContract.UsageEvent ev : snap.events) {
                    eventsArr.put(ev.toJson());
                }
                resp.put("events", eventsArr);

                JSONArray cursorsArr = new JSONArray();
                for (UsageEventContract.ConversationCursor cur : snap.cursors) {
                    cursorsArr.put(cur.toJson());
                }
                resp.put("cursors", cursorsArr);

                JSONObject metaObj = new JSONObject();
                for (Map.Entry<String, String> entry : snap.meta.entrySet()) {
                    metaObj.put(entry.getKey(), entry.getValue());
                }
                resp.put("meta", metaObj);
                return resp.toString();
            } catch (Throwable t) {
                return errorJson(extractCode(t, "ERR_USAGE_LOAD"), safeMsg(t));
            }
        }
    }

    public String upsertUsageBatchJson(String payloadJson) {
        synchronized (lock) {
            try {
                if (payloadJson == null || payloadJson.trim().isEmpty()) {
                    return errorJson("ERR_INVALID_JSON", "Empty usage batch payload");
                }
                JSONObject req = new JSONObject(payloadJson);
                UsageEventContract.assertNoForbiddenFields(req, "upsertUsageBatch");

                List<UsageEventContract.UsageEvent> events = new ArrayList<UsageEventContract.UsageEvent>();
                JSONArray rawEvents = req.optJSONArray("events");
                if (rawEvents != null) {
                    for (int i = 0; i < rawEvents.length(); i++) {
                        events.add(UsageEventContract.parseAndValidateEvent(rawEvents.optJSONObject(i)));
                    }
                }

                List<String> supersedeIds = new ArrayList<String>();
                JSONArray supArr = req.optJSONArray("supersedeIds");
                if (supArr != null) {
                    for (int i = 0; i < supArr.length(); i++) {
                        String id = supArr.optString(i, "").trim();
                        if (!id.isEmpty()) {
                            supersedeIds.add(id);
                        }
                    }
                }

                List<UsageEventContract.ConversationCursor> cursors = new ArrayList<UsageEventContract.ConversationCursor>();
                JSONArray curArr = req.optJSONArray("cursors");
                if (curArr != null) {
                    for (int i = 0; i < curArr.length(); i++) {
                        cursors.add(UsageEventContract.parseAndValidateCursor(curArr.optJSONObject(i)));
                    }
                }

                Map<String, String> metaPatch = extractSafeMeta(req.optJSONObject("metaPatch"));
                if (!metaPatch.containsKey("lastUpdatedAtMs") || metaPatch.get("lastUpdatedAtMs").isEmpty()) {
                    metaPatch.put("lastUpdatedAtMs", String.valueOf(System.currentTimeMillis()));
                }
                long pruneBeforeMs = Math.max(0L, req.optLong("pruneBeforeMs", 0L));

                UsageStorageBackend.BatchResult res = backend.upsertBatch(
                        events, supersedeIds, cursors, metaPatch, pruneBeforeMs);
                UsageStorageBackend.UsageSnapshot after = backend.loadSnapshot();

                JSONObject resp = new JSONObject();
                resp.put("ok", true);
                resp.put("upserted", res.upserted);
                resp.put("deleted", res.deleted);
                resp.put("totalEvents", res.totalEvents);
                resp.put("meta", mapToJson(after.meta));
                return resp.toString();
            } catch (UsageEventContract.ContractException ce) {
                return errorJson(ce.errorCode, ce.getMessage());
            } catch (JSONException je) {
                return errorJson("ERR_INVALID_JSON", safeMsg(je));
            } catch (Throwable t) {
                return errorJson(extractCode(t, "ERR_USAGE_UPSERT"), safeMsg(t));
            }
        }
    }

    public String migrateLegacyUsageJson(String payloadJson) {
        synchronized (lock) {
            try {
                if (payloadJson == null || payloadJson.trim().isEmpty()) {
                    return errorJsonWithPreserved("ERR_INVALID_JSON", "Empty migration payload");
                }
                JSONObject req = new JSONObject(payloadJson);
                String timeZoneId = req.optString("timeZone", "");
                String legacyHash = req.optString("legacyHash", "").trim();

                int ver = backend.getSchemaVersion();
                if (ver > UsageEventContract.SCHEMA_VERSION) {
                    return errorJsonWithPreserved("ERR_UNSUPPORTED_VERSION",
                            "Unsupported usage index version " + ver + " > " + UsageEventContract.SCHEMA_VERSION);
                }

                UsageStorageBackend.UsageSnapshot existingSnap = backend.loadSnapshot();
                String alreadyMigrated = existingSnap.meta.get("legacyV1MigratedHash");

                List<UsageEventContract.UsageEvent> events = new ArrayList<UsageEventContract.UsageEvent>();
                if (req.has("legacyV1Json") && !req.isNull("legacyV1Json")) {
                    String rawLegacy = req.optString("legacyV1Json", "");
                    if (legacyHash.isEmpty()) {
                        legacyHash = Sha256.of(new ByteArrayInputStream(rawLegacy.getBytes(StandardCharsets.UTF_8)));
                    }
                    if (alreadyMigrated != null && alreadyMigrated.equals(legacyHash)) {
                        return new JSONObject()
                                .put("ok", true)
                                .put("alreadyMigrated", true)
                                .put("migratedCount", 0)
                                .put("parityVerified", true)
                                .put("preservedOriginal", true)
                                .toString();
                    }
                    JSONObject legacyRoot;
                    try {
                        legacyRoot = new JSONObject(rawLegacy);
                    } catch (Exception e) {
                        return errorJsonWithPreserved("ERR_CORRUPT_LEGACY",
                                "Corrupt legacy usage JSON: " + safeMsg(e));
                    }
                    int lv = legacyRoot.optInt("version", 1);
                    if (lv > UsageEventContract.SCHEMA_VERSION) {
                        return errorJsonWithPreserved("ERR_UNSUPPORTED_VERSION",
                                "Unsupported legacy usage version: " + lv);
                    }
                    JSONObject eventsMap = legacyRoot.optJSONObject("events");
                    if (eventsMap == null) {
                        return errorJsonWithPreserved("ERR_CORRUPT_LEGACY",
                                "Legacy usage JSON missing 'events' object");
                    }
                    Iterator<String> keys = eventsMap.keys();
                    while (keys.hasNext()) {
                        String key = keys.next();
                        JSONObject item = eventsMap.optJSONObject(key);
                        if (item == null) {
                            return errorJsonWithPreserved("ERR_CORRUPT_LEGACY",
                                    "Corrupt legacy event entry for key: " + key);
                        }
                        if (!item.has("id") && !item.has("eventId")) {
                            item.put("eventId", key);
                        }
                        item.put("accountScope", UsageEventContract.SCOPE_DEVICE_CROSS_ACCOUNT);
                        item.remove("accountId");
                        events.add(UsageEventContract.parseAndValidateEvent(item));
                    }
                } else {
                    if (!legacyHash.isEmpty() && alreadyMigrated != null && alreadyMigrated.equals(legacyHash)) {
                        return new JSONObject()
                                .put("ok", true)
                                .put("alreadyMigrated", true)
                                .put("migratedCount", 0)
                                .put("parityVerified", true)
                                .put("preservedOriginal", true)
                                .toString();
                    }
                    JSONArray rawEvents = req.optJSONArray("events");
                    if (rawEvents == null) {
                        return errorJsonWithPreserved("ERR_CORRUPT_LEGACY",
                                "Migration payload missing 'events' array");
                    }
                    for (int i = 0; i < rawEvents.length(); i++) {
                        JSONObject evObj = rawEvents.optJSONObject(i);
                        if (evObj == null) {
                            return errorJsonWithPreserved("ERR_CORRUPT_LEGACY",
                                    "Invalid event object at index " + i);
                        }
                        events.add(UsageEventContract.parseAndValidateEvent(evObj));
                    }
                }

                long estimatedBytes = Math.max(256L * 1024L,
                        backend.getEstimatedSizeBytes() + (events.size() * 512L));
                long avail = spaceProvider.getAvailableBytes(storageDir);
                long required = Math.max(MIN_SPACE_BYTES, estimatedBytes * 3L);
                if (avail < required) {
                    return errorJsonWithPreserved("ERR_LOW_SPACE",
                            "Insufficient space for migration (available=" + avail + ", required=" + required + ")");
                }

                UsageMigrationVerifier.UsageParityDigest actualDigest =
                        UsageMigrationVerifier.compute(events, timeZoneId);
                JSONObject baselineObj = req.optJSONObject("baselineDigest");
                if (baselineObj != null) {
                    UsageMigrationVerifier.UsageParityDigest baseline =
                            UsageMigrationVerifier.UsageParityDigest.fromJson(baselineObj);
                    UsageMigrationVerifier.ParityCheckResult check =
                            UsageMigrationVerifier.verifyParity(baseline, actualDigest);
                    if (!check.matched) {
                        return errorJsonWithPreserved("ERR_PARITY_MISMATCH", check.mismatchReason);
                    }
                }

                Map<String, String> metaPatch = new LinkedHashMap<String, String>();
                metaPatch.put("lastUpdatedAtMs", String.valueOf(System.currentTimeMillis()));
                UsageStorageBackend.ParityResult result = backend.migrateFromLegacy(
                        events, actualDigest, legacyHash, timeZoneId, metaPatch);
                if (!result.committed || !result.parityVerified) {
                    return new JSONObject().put("ok", false)
                            .put("preservedOriginal", result.originalPreserved)
                            .put("originalRestored", result.originalRestored)
                            .put("recoveryBackup", result.recoveryBackup != null ? result.recoveryBackup : JSONObject.NULL)
                            .put("errorCode", result.errorCode != null ? result.errorCode : "ERR_MIGRATION_FAILED")
                            .put("error", result.errorMessage != null ? result.errorMessage : "Migration verification failed").toString();
                }

                return new JSONObject()
                        .put("ok", true)
                        .put("alreadyMigrated", false)
                        .put("migratedCount", result.affectedCount)
                        .put("parityVerified", true)
                        .put("preservedOriginal", true)
                        .put("digest", actualDigest.toJson())
                        .toString();
            } catch (UsageEventContract.ContractException ce) {
                return errorJsonWithPreserved(ce.errorCode, ce.getMessage());
            } catch (JSONException je) {
                return errorJsonWithPreserved("ERR_CORRUPT_LEGACY", safeMsg(je));
            } catch (Throwable t) {
                try {
                    return new JSONObject().put("ok", false).put("preservedOriginal", false)
                            .put("errorCode", extractCode(t, "ERR_MIGRATION_FAILED")).put("error", safeMsg(t)).toString();
                } catch (JSONException ignored) { return "{\"ok\":false,\"preservedOriginal\":false}"; }
            }
        }
    }

    // ---- BackupManager UsageIndexBackupAdapter contract ----

    public JSONObject exportBackupCategoryJson() throws Exception {
        synchronized (lock) {
            int ver = backend.getSchemaVersion();
            if (ver > UsageEventContract.SCHEMA_VERSION) {
                return new JSONObject()
                        .put("ok", false)
                        .put("errorCode", "ERR_UNSUPPORTED_VERSION")
                        .put("error", "Unsupported usage index version: " + ver);
            }
            UsageStorageBackend.UsageSnapshot snap = backend.loadSnapshot();
            JSONArray eventsArr = new JSONArray();
            for (UsageEventContract.UsageEvent ev : snap.events) {
                JSONObject ej = ev.toJson();
                UsageEventContract.assertNoForbiddenFields(ej, "backupExport.event");
                eventsArr.put(ej);
            }
            JSONArray cursorsArr = new JSONArray();
            for (UsageEventContract.ConversationCursor cur : snap.cursors) {
                JSONObject cj = cur.toJson();
                UsageEventContract.assertNoForbiddenFields(cj, "backupExport.cursor");
                cursorsArr.put(cj);
            }
            JSONObject metaObj = mapToJson(snap.meta);
            UsageEventContract.assertNoForbiddenFields(metaObj, "backupExport.meta");

            JSONObject payload = new JSONObject();
            payload.put("schemaVersion", UsageEventContract.SCHEMA_VERSION);
            payload.put("events", eventsArr);
            payload.put("cursors", cursorsArr);
            payload.put("meta", metaObj);

            return new JSONObject()
                    .put("ok", true)
                    .put("category", CATEGORY_USAGE_INDEX)
                    .put("schemaVersion", UsageEventContract.SCHEMA_VERSION)
                    .put("exportedAt", System.currentTimeMillis())
                    .put("payload", payload);
        }
    }

    public JSONObject preflightRestore(JSONObject categoryPayload, String mode) {
        synchronized (lock) {
            try {
                if (categoryPayload == null) {
                    return preflightError("ERR_INVALID_PAYLOAD", "Missing usage_index payload", mode);
                }
                String normMode = (mode == null || mode.trim().isEmpty()) ? "merge" : mode.trim();
                if (!"merge".equals(normMode) && !"replace".equals(normMode)) {
                    return preflightError("ERR_INVALID_MODE", "Unsupported mode: " + normMode, normMode);
                }

                JSONObject inner = categoryPayload.optJSONObject("payload");
                if (inner == null) {
                    inner = categoryPayload;
                }
                UsageEventContract.assertNoForbiddenFields(inner, "backupPreflight.usage_index");

                if (!inner.has("schemaVersion")) {
                    return preflightError("ERR_UNSUPPORTED_VERSION", "Missing schemaVersion", normMode);
                }
                int sv = inner.optInt("schemaVersion", -1);
                if (sv < 1 || sv > UsageEventContract.SCHEMA_VERSION) {
                    return preflightError("ERR_UNSUPPORTED_VERSION",
                            "Unsupported usage backup schemaVersion: " + sv, normMode);
                }

                int backendVer = backend.getSchemaVersion();
                if (backendVer > UsageEventContract.SCHEMA_VERSION) {
                    return preflightError("ERR_UNSUPPORTED_VERSION",
                            "Live usage index version " + backendVer + " > supported " + UsageEventContract.SCHEMA_VERSION,
                            normMode);
                }

                ParsedRestorePayload parsed = parseRestorePayload(inner);
                UsageStorageBackend.UsageSnapshot existing = backend.loadSnapshot();

                Map<String, UsageEventContract.UsageEvent> existingMap = new LinkedHashMap<String, UsageEventContract.UsageEvent>();
                for (UsageEventContract.UsageEvent ev : existing.events) {
                    existingMap.put(ev.eventId, ev);
                }
                int newCount = 0;
                int overlapCount = 0;
                int updatedCount = 0;
                for (UsageEventContract.UsageEvent ev : parsed.events) {
                    UsageEventContract.UsageEvent prev = existingMap.get(ev.eventId);
                    if (prev == null) {
                        newCount++;
                    } else {
                        overlapCount++;
                        if (prev.inputTokens != ev.inputTokens || prev.outputTokens != ev.outputTokens
                                || prev.cacheReadTokens != ev.cacheReadTokens
                                || prev.cacheWriteTokens != ev.cacheWriteTokens) {
                            updatedCount++;
                        }
                    }
                }
                int projectedCount = "replace".equals(normMode)
                        ? parsed.events.size()
                        : existing.events.size() + newCount;

                long estimatedBytes = Math.max(128L * 1024L, parsed.events.size() * 512L);
                return new JSONObject()
                        .put("ok", true)
                        .put("valid", true)
                        .put("mode", normMode)
                        .put("existingCount", existing.events.size())
                        .put("incomingCount", parsed.events.size())
                        .put("newCount", newCount)
                        .put("overlapCount", overlapCount)
                        .put("updatedCount", updatedCount)
                        .put("projectedCount", projectedCount)
                        .put("cursorCount", parsed.cursors.size())
                        .put("estimatedBytes", estimatedBytes);
            } catch (UsageEventContract.ContractException ce) {
                return preflightError(ce.errorCode, ce.getMessage(), mode);
            } catch (Throwable t) {
                return preflightError(extractCode(t, "ERR_PREFLIGHT_FAILED"), safeMsg(t), mode);
            }
        }
    }

    public JSONObject commitRestore(JSONObject categoryPayload, String mode) {
        synchronized (lock) {
            try {
                JSONObject preflight = preflightRestore(categoryPayload, mode);
                if (!preflight.optBoolean("ok", false) || !preflight.optBoolean("valid", false)) {
                    return new JSONObject()
                            .put("ok", false)
                            .put("committed", false)
                            .put("parityVerified", false)
                            .put("preservedOriginal", true)
                            .put("errorCode", preflight.optString("errorCode", "ERR_PREFLIGHT_FAILED"))
                            .put("error", preflight.optString("error", "Preflight failed"));
                }
                String normMode = preflight.optString("mode", "merge");
                boolean replaceAll = "replace".equals(normMode);

                JSONObject inner = categoryPayload.optJSONObject("payload");
                if (inner == null) {
                    inner = categoryPayload;
                }
                ParsedRestorePayload parsed = parseRestorePayload(inner);
                long estimatedBytes = Math.max(256L * 1024L,
                        backend.getEstimatedSizeBytes() + (parsed.events.size() * 512L));
                long avail = spaceProvider.getAvailableBytes(storageDir);
                long required = Math.max(MIN_SPACE_BYTES, estimatedBytes * 3L);
                if (avail < required) {
                    return new JSONObject()
                            .put("ok", false)
                            .put("committed", false)
                            .put("parityVerified", false)
                            .put("preservedOriginal", true)
                            .put("errorCode", "ERR_LOW_SPACE")
                            .put("error", "Insufficient space for usage restore (available=" + avail + ", required=" + required + ")");
                }

                UsageMigrationVerifier.UsageParityDigest expectedDigest =
                        UsageMigrationVerifier.compute(parsed.events, "");
                UsageStorageBackend.ParityResult res = backend.restoreSnapshot(
                        parsed.events, parsed.cursors, parsed.meta, replaceAll, expectedDigest, "");
                if (!res.committed || !res.parityVerified) {
                    return new JSONObject()
                            .put("ok", false)
                            .put("committed", false)
                            .put("parityVerified", false)
                            .put("preservedOriginal", res.originalPreserved)
                            .put("originalRestored", res.originalRestored)
                            .put("recoveryBackup", res.recoveryBackup != null ? res.recoveryBackup : JSONObject.NULL)
                            .put("errorCode", res.errorCode != null ? res.errorCode : "ERR_RESTORE_FAILED")
                            .put("error", res.errorMessage != null ? res.errorMessage : "Restore failed");
                }
                return new JSONObject()
                        .put("ok", true)
                        .put("committed", true)
                        .put("parityVerified", true)
                        .put("preservedOriginal", true)
                        .put("restoredCount", res.affectedCount);
            } catch (Throwable t) {
                try {
                    return new JSONObject()
                            .put("ok", false)
                            .put("committed", false)
                            .put("parityVerified", false)
                            .put("preservedOriginal", false)
                            .put("errorCode", extractCode(t, "ERR_RESTORE_FAILED"))
                            .put("error", safeMsg(t));
                } catch (JSONException ignored) {
                    return new JSONObject();
                }
            }
        }
    }

    private static final class ParsedRestorePayload {
        final List<UsageEventContract.UsageEvent> events;
        final List<UsageEventContract.ConversationCursor> cursors;
        final Map<String, String> meta;

        ParsedRestorePayload(List<UsageEventContract.UsageEvent> events,
                             List<UsageEventContract.ConversationCursor> cursors,
                             Map<String, String> meta) {
            this.events = events;
            this.cursors = cursors;
            this.meta = meta;
        }
    }

    private static ParsedRestorePayload parseRestorePayload(JSONObject inner) throws UsageEventContract.ContractException {
        List<UsageEventContract.UsageEvent> events = new ArrayList<UsageEventContract.UsageEvent>();
        JSONArray eventsArr = inner.optJSONArray("events");
        if (eventsArr == null) {
            throw new UsageEventContract.ContractException("ERR_INVALID_PAYLOAD", "Missing 'events' array");
        }
        for (int i = 0; i < eventsArr.length(); i++) {
            events.add(UsageEventContract.parseAndValidateEvent(eventsArr.optJSONObject(i)));
        }

        List<UsageEventContract.ConversationCursor> cursors = new ArrayList<UsageEventContract.ConversationCursor>();
        JSONArray cursorsArr = inner.optJSONArray("cursors");
        if (cursorsArr != null) {
            for (int i = 0; i < cursorsArr.length(); i++) {
                cursors.add(UsageEventContract.parseAndValidateCursor(cursorsArr.optJSONObject(i)));
            }
        }

        Map<String, String> meta = extractSafeMeta(inner.optJSONObject("meta"));
        return new ParsedRestorePayload(events, cursors, meta);
    }

    public String clearUsageIndexJson() {
        synchronized (lock) {
            try {
                int ver = backend.getSchemaVersion();
                if (ver > UsageEventContract.SCHEMA_VERSION) {
                    return errorJson("ERR_UNSUPPORTED_VERSION",
                            "Unsupported usage index version " + ver + " > " + UsageEventContract.SCHEMA_VERSION);
                }
                backend.clearIndex();
                return new JSONObject()
                        .put("ok", true)
                        .put("cleared", true)
                        .toString();
            } catch (Throwable t) {
                return errorJson(extractCode(t, "ERR_USAGE_CLEAR"), safeMsg(t));
            }
        }
    }

    private static Map<String, String> extractSafeMeta(JSONObject obj) {
        Map<String, String> map = new LinkedHashMap<String, String>();
        if (obj == null) {
            return map;
        }
        Iterator<String> keys = obj.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            if (UsageEventContract.isAllowedMetaKey(k) && !obj.isNull(k)) {
                map.put(k, UsageEventContract.sanitizeMetaValue(k, obj.optString(k, "")));
            }
        }
        if (!map.containsKey("lastUpdatedAtMs") && obj.has("lastUpdatedAt") && !obj.isNull("lastUpdatedAt")) {
            long ts = obj.optLong("lastUpdatedAt", -1L);
            if (ts > 0L) {
                map.put("lastUpdatedAtMs", String.valueOf(ts));
            }
        }
        JSONObject diag = obj.optJSONObject("diagnostics");
        if (diag != null) {
            String[] diagKeys = {"missingTimestampCount", "missingUsageCount", "unknownModelCount", "fetchFailureCount"};
            for (String dk : diagKeys) {
                if (!map.containsKey(dk) && diag.has(dk) && !diag.isNull(dk)) {
                    long dv = diag.optLong(dk, -1L);
                    if (dv >= 0L) {
                        map.put(dk, String.valueOf(dv));
                    }
                }
            }
        }
        return map;
    }

    private static JSONObject mapToJson(Map<String, String> meta) throws JSONException {
        JSONObject obj = new JSONObject();
        if (meta != null) {
            for (Map.Entry<String, String> e : meta.entrySet()) {
                obj.put(e.getKey(), e.getValue());
            }
        }
        return obj;
    }

    private static JSONObject preflightError(String code, String msg, String mode) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("ok", false);
            obj.put("valid", false);
            obj.put("errorCode", code);
            obj.put("error", msg);
            if (mode != null) {
                obj.put("mode", mode);
            }
        } catch (JSONException ignored) {
        }
        return obj;
    }

    private static String errorJson(String code, String message) {
        try {
            return new JSONObject()
                    .put("ok", false)
                    .put("errorCode", code)
                    .put("error", message)
                    .toString();
        } catch (JSONException ignored) {
            return "{\"ok\":false,\"errorCode\":" + JSONObject.quote(code) + "}";
        }
    }

    private static String errorJsonWithPreserved(String code, String message) {
        try {
            return new JSONObject()
                    .put("ok", false)
                    .put("errorCode", code)
                    .put("error", message)
                    .put("preservedOriginal", true)
                    .toString();
        } catch (JSONException ignored) {
            return "{\"ok\":false,\"preservedOriginal\":true,\"errorCode\":" + JSONObject.quote(code) + "}";
        }
    }

    private static String extractCode(Throwable t, String fallback) {
        if (t != null && t.getMessage() != null && t.getMessage().startsWith("ERR_")) {
            int idx = t.getMessage().indexOf(':');
            if (idx > 0) {
                return t.getMessage().substring(0, idx).trim();
            }
        }
        return fallback;
    }

    private static String safeMsg(Throwable t) {
        if (t == null) {
            return "Unknown error";
        }
        String raw = t.getMessage();
        if (raw == null || raw.trim().isEmpty()) {
            return t.getClass().getSimpleName();
        }
        return SensitiveDataRedactor.redactLine(raw.trim());
    }
}
