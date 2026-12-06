package com.agy.usage;

import com.agy.util.SensitiveDataRedactor;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;
import java.util.regex.Pattern;

/**
 * Canonical schema v2 contract, validation, and zero-PII/secret whitelist for
 * incremental usage analytics events, conversation cursors, and metadata.
 */
public final class UsageEventContract {

    public static final int SCHEMA_VERSION = 2;
    public static final long RETENTION_MS = 90L * 86400_000L;
    public static final long FUTURE_SKEW_MS = 60_000L;

    public static final String TIER_RESPONSE_ID = "responseId";
    public static final String TIER_EXECUTION_ID = "executionId";
    public static final String TIER_CASCADE_INDEX = "cascadeIndex";

    public static final String SCOPE_DEVICE_CROSS_ACCOUNT = "device_cross_account";
    public static final String SCOPE_VERIFIED_ACCOUNT = "verified_account";

    private static final Pattern SHA256_HEX = Pattern.compile("^[0-9a-fA-F]{64}$");

    private static final Set<String> FORBIDDEN_KEYS = new HashSet<String>(Arrays.asList(
            "prompt", "prompts", "messages", "content", "text",
            "thinkingoutputtokens", "thinking_output_tokens",
            "email", "useremail", "user_email",
            "accesstoken", "access_token",
            "refreshtoken", "refresh_token",
            "idtoken", "id_token",
            "csrftoken", "csrf_token",
            "rawstoredtokenjson", "raw_stored_token_json",
            "authorization", "cookie", "password", "passwd", "secret"
    ));

    private static final Set<String> ALLOWED_META_KEYS = new HashSet<String>(Arrays.asList(
            "missingTimestampCount",
            "missingUsageCount",
            "unknownModelCount",
            "fetchFailureCount",
            "legacyV1MigratedHash",
            "lastMigrationAtMs",
            "lastUpdatedAtMs",
            "lastRefreshAtMs",
            "migrationStatus",
            "lastError",
            "completeness",
            "activeAccountScope",
            "activeAccountId"
    ));

    private UsageEventContract() {
    }

    public static final class ContractException extends Exception {
        public final String errorCode;

        public ContractException(String errorCode, String message) {
            super(message);
            this.errorCode = errorCode;
        }
    }

    public static final class UsageEvent {
        public final int schemaVersion;
        public final String eventId;
        public final String dedupTier;
        public final String responseId;
        public final String executionId;
        public final String cascadeId;
        public final int sourceIndex;
        public final String rawModelId;
        public final String rawModelLabel;
        public final String familyId;
        public final String displayName;
        public final boolean isUnknownModel;
        public final long timestamp;
        public final String timestampSource;
        public final long inputTokens;
        public final long outputTokens;
        public final long cacheReadTokens;
        public final long cacheWriteTokens;
        public final long sourceCursor;
        public final String accountScope;
        public final String accountId;

        public UsageEvent(int schemaVersion, String eventId, String dedupTier,
                          String responseId, String executionId, String cascadeId,
                          int sourceIndex, String rawModelId, String rawModelLabel,
                          String familyId, String displayName, boolean isUnknownModel,
                          long timestamp, String timestampSource,
                          long inputTokens, long outputTokens,
                          long cacheReadTokens, long cacheWriteTokens,
                          long sourceCursor, String accountScope, String accountId) {
            this.schemaVersion = schemaVersion;
            this.eventId = eventId;
            this.dedupTier = dedupTier;
            this.responseId = responseId;
            this.executionId = executionId;
            this.cascadeId = cascadeId;
            this.sourceIndex = sourceIndex;
            this.rawModelId = rawModelId;
            this.rawModelLabel = rawModelLabel;
            this.familyId = familyId;
            this.displayName = displayName;
            this.isUnknownModel = isUnknownModel;
            this.timestamp = timestamp;
            this.timestampSource = timestampSource;
            this.inputTokens = inputTokens;
            this.outputTokens = outputTokens;
            this.cacheReadTokens = cacheReadTokens;
            this.cacheWriteTokens = cacheWriteTokens;
            this.sourceCursor = sourceCursor;
            this.accountScope = accountScope;
            this.accountId = accountId;
        }

        public long totalTokens() {
            return inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("schemaVersion", schemaVersion);
                obj.put("eventId", eventId);
                obj.put("dedupTier", dedupTier);
                obj.put("responseId", responseId);
                obj.put("executionId", executionId);
                obj.put("cascadeId", cascadeId);
                obj.put("sourceIndex", sourceIndex);
                obj.put("rawModelId", rawModelId);
                obj.put("rawModelLabel", rawModelLabel);
                obj.put("familyId", familyId);
                obj.put("displayName", displayName);
                obj.put("isUnknownModel", isUnknownModel);
                obj.put("timestamp", timestamp);
                obj.put("timestampSource", timestampSource);
                obj.put("inputTokens", inputTokens);
                obj.put("outputTokens", outputTokens);
                obj.put("cacheReadTokens", cacheReadTokens);
                obj.put("cacheWriteTokens", cacheWriteTokens);
                obj.put("sourceCursor", sourceCursor);
                obj.put("accountScope", accountScope);
                if (accountId != null) {
                    obj.put("accountId", accountId);
                } else {
                    obj.put("accountId", JSONObject.NULL);
                }
            } catch (JSONException ignored) {
            }
            return obj;
        }
    }

    public static final class ConversationCursor {
        public final String cascadeId;
        public final long cursor;
        public final long stepCursor;
        public final long lastModifiedMs;
        public final long lastReadAtMs;
        public final boolean completed;
        public final String lastError;

        public ConversationCursor(String cascadeId, long cursor, long stepCursor,
                                  long lastModifiedMs, long lastReadAtMs,
                                  boolean completed, String lastError) {
            this.cascadeId = cascadeId;
            this.cursor = cursor;
            this.stepCursor = stepCursor;
            this.lastModifiedMs = lastModifiedMs;
            this.lastReadAtMs = lastReadAtMs;
            this.completed = completed;
            this.lastError = lastError;
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("cascadeId", cascadeId);
                obj.put("cursor", cursor);
                obj.put("stepCursor", stepCursor);
                obj.put("lastModifiedMs", lastModifiedMs);
                obj.put("lastReadAtMs", lastReadAtMs);
                obj.put("completed", completed);
                obj.put("lastError", lastError != null ? lastError : "");
            } catch (JSONException ignored) {
            }
            return obj;
        }
    }

    public static void assertNoForbiddenFields(JSONObject obj, String context) throws ContractException {
        if (obj == null) {
            return;
        }
        Iterator<String> keys = obj.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (key == null) {
                continue;
            }
            String low = key.trim().toLowerCase(Locale.US);
            if (FORBIDDEN_KEYS.contains(low)) {
                throw new ContractException("ERR_FORBIDDEN_FIELD",
                        "Forbidden PII/secret field '" + key + "' in " + context);
            }
            Object val = obj.opt(key);
            if (val instanceof String) {
                if (SensitiveDataRedactor.containsSecretMaterial((String) val)) {
                    throw new ContractException("ERR_SECRET_MATERIAL",
                            "Secret material detected in field '" + key + "' in " + context);
                }
            } else if (val instanceof JSONObject) {
                assertNoForbiddenFields((JSONObject) val, context + "." + key);
            } else if (val instanceof JSONArray) {
                JSONArray arr = (JSONArray) val;
                for (int i = 0; i < arr.length(); i++) {
                    Object item = arr.opt(i);
                    if (item instanceof JSONObject) {
                        assertNoForbiddenFields((JSONObject) item, context + "." + key + "[" + i + "]");
                    } else if (item instanceof String && SensitiveDataRedactor.containsSecretMaterial((String) item)) {
                        throw new ContractException("ERR_SECRET_MATERIAL",
                                "Secret material detected in array '" + key + "' in " + context);
                    }
                }
            }
        }
    }

    public static UsageEvent parseAndValidateEvent(JSONObject obj) throws ContractException {
        if (obj == null) {
            throw new ContractException("ERR_INVALID_EVENT", "Event must be a JSON object");
        }
        assertNoForbiddenFields(obj, "usageEvent");

        int sv = obj.optInt("schemaVersion", SCHEMA_VERSION);
        if (sv < 1 || sv > SCHEMA_VERSION) {
            throw new ContractException("ERR_UNSUPPORTED_VERSION",
                    "Unsupported usage event schemaVersion: " + sv);
        }

        String eventId = firstNonEmpty(obj, "eventId", "id");
        if (eventId == null) {
            throw new ContractException("ERR_INVALID_EVENT", "Missing eventId");
        }

        long timestamp = obj.has("timestamp") ? obj.optLong("timestamp", -1L) : obj.optLong("at", -1L);
        if (timestamp <= 0L) {
            throw new ContractException("ERR_INVALID_EVENT", "Invalid or missing timestamp for " + eventId);
        }

        long input = nonNegativeLong(obj, "inputTokens", "input");
        long output = nonNegativeLong(obj, "outputTokens", "output");
        long cacheRead = nonNegativeLong(obj, "cacheReadTokens", "cacheRead");
        long cacheWrite = nonNegativeLong(obj, "cacheWriteTokens", "cacheWrite");

        String dedupTier = normalizeDedupTier(obj.optString("dedupTier", ""), eventId);
        String responseId = safeString(obj.optString("responseId", ""));
        String executionId = safeString(obj.optString("executionId", ""));
        String cascadeId = safeString(obj.optString("cascadeId", ""));
        int sourceIndex = Math.max(0, obj.optInt("sourceIndex", 0));

        String rawModelId = firstNonEmpty(obj, "rawModelId", "modelId");
        if (rawModelId == null) rawModelId = "";
        String rawModelLabel = firstNonEmpty(obj, "rawModelLabel", "model");
        if (rawModelLabel == null) rawModelLabel = "";
        String displayName = safeString(obj.optString("displayName", ""));
        if (displayName.isEmpty()) {
            displayName = !rawModelLabel.isEmpty() ? rawModelLabel : (!rawModelId.isEmpty() ? rawModelId : "Unknown");
        }
        String familyId = safeString(obj.optString("familyId", ""));
        if (familyId.isEmpty()) {
            String fallbackKey = !rawModelId.isEmpty() ? rawModelId : displayName;
            familyId = fallbackKey.startsWith("unknown:") ? fallbackKey : ("unknown:" + fallbackKey);
        }
        boolean isUnknownModel = obj.has("isUnknownModel")
                ? obj.optBoolean("isUnknownModel", false)
                : familyId.startsWith("unknown:");

        String timestampSource = safeString(obj.optString("timestampSource", ""));
        if (timestampSource.isEmpty()) {
            timestampSource = sv == 1 ? "legacy_v1" : "unknown";
        }
        long sourceCursor = Math.max(0L, obj.optLong("sourceCursor", sourceIndex > 0 ? sourceIndex + 1L : 0L));

        String rawScope = safeString(obj.optString("accountScope", SCOPE_DEVICE_CROSS_ACCOUNT));
        String accountScope = SCOPE_VERIFIED_ACCOUNT.equals(rawScope)
                ? SCOPE_VERIFIED_ACCOUNT
                : SCOPE_DEVICE_CROSS_ACCOUNT;
        String rawAccountId = obj.isNull("accountId") ? null : safeString(obj.optString("accountId", ""));
        String accountId = null;
        if (SCOPE_VERIFIED_ACCOUNT.equals(accountScope)
                && rawAccountId != null
                && SHA256_HEX.matcher(rawAccountId).matches()) {
            accountId = rawAccountId.toLowerCase(Locale.US);
        } else {
            // Never guess or attach non-SHA-256 / unverified account attribution
            accountScope = SCOPE_DEVICE_CROSS_ACCOUNT;
            accountId = null;
        }

        return new UsageEvent(
                SCHEMA_VERSION,
                eventId,
                dedupTier,
                responseId,
                executionId,
                cascadeId,
                sourceIndex,
                rawModelId,
                rawModelLabel,
                familyId,
                displayName,
                isUnknownModel,
                timestamp,
                timestampSource,
                input,
                output,
                cacheRead,
                cacheWrite,
                sourceCursor,
                accountScope,
                accountId
        );
    }

    public static ConversationCursor parseAndValidateCursor(JSONObject obj) throws ContractException {
        if (obj == null) {
            throw new ContractException("ERR_INVALID_CURSOR", "Cursor must be a JSON object");
        }
        assertNoForbiddenFields(obj, "conversationCursor");
        String cascadeId = safeString(obj.optString("cascadeId", ""));
        if (cascadeId.isEmpty()) {
            throw new ContractException("ERR_INVALID_CURSOR", "Missing cascadeId in cursor");
        }
        long cursor = Math.max(0L, obj.optLong("cursor", 0L));
        long stepCursor = Math.max(0L, obj.optLong("stepCursor", 0L));
        long lastModifiedMs = Math.max(0L, obj.optLong("lastModifiedMs", 0L));
        long lastReadAtMs = Math.max(0L, obj.optLong("lastReadAtMs", 0L));
        boolean completed = obj.optBoolean("completed", false);
        String rawErr = obj.isNull("lastError") ? "" : safeString(obj.optString("lastError", ""));
        String lastError = rawErr.isEmpty() ? "" : SensitiveDataRedactor.redactLine(rawErr);
        return new ConversationCursor(cascadeId, cursor, stepCursor, lastModifiedMs, lastReadAtMs, completed, lastError);
    }

    public static boolean isAllowedMetaKey(String key) {
        return key != null && ALLOWED_META_KEYS.contains(key);
    }

    public static String sanitizeMetaValue(String key, String value) {
        if (value == null) {
            return "";
        }
        if ("activeAccountId".equals(key)) {
            String trimmed = value.trim();
            return SHA256_HEX.matcher(trimmed).matches() ? trimmed.toLowerCase(Locale.US) : "";
        }
        return SensitiveDataRedactor.redactLine(value);
    }

    public static String dayKey(long epochMs, TimeZone tz) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        sdf.setTimeZone(tz != null ? tz : TimeZone.getDefault());
        return sdf.format(new Date(epochMs));
    }

    private static String normalizeDedupTier(String raw, String eventId) {
        if (TIER_RESPONSE_ID.equals(raw) || TIER_EXECUTION_ID.equals(raw) || TIER_CASCADE_INDEX.equals(raw)) {
            return raw;
        }
        if (eventId.startsWith("message:")) {
            return TIER_RESPONSE_ID;
        }
        if (eventId.startsWith("execution:")) {
            return TIER_EXECUTION_ID;
        }
        return TIER_CASCADE_INDEX;
    }

    private static long nonNegativeLong(JSONObject obj, String primary, String fallback) throws ContractException {
        long val;
        if (obj.has(primary) && !obj.isNull(primary)) {
            val = obj.optLong(primary, -1L);
        } else if (obj.has(fallback) && !obj.isNull(fallback)) {
            val = obj.optLong(fallback, -1L);
        } else {
            return 0L;
        }
        if (val < 0L) {
            throw new ContractException("ERR_INVALID_EVENT", "Negative token count in " + primary);
        }
        return val;
    }

    private static String firstNonEmpty(JSONObject obj, String a, String b) {
        String va = obj.isNull(a) ? null : safeString(obj.optString(a, ""));
        if (va != null && !va.isEmpty()) {
            return va;
        }
        String vb = obj.isNull(b) ? null : safeString(obj.optString(b, ""));
        return (vb != null && !vb.isEmpty()) ? vb : null;
    }

    private static String safeString(String s) {
        return s == null ? "" : s.trim();
    }
}
