package com.agy.usage;

import android.content.Context;

import com.agy.backup.AndroidStorageSpaceProvider;
import com.agy.backup.StorageSpaceProvider;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Pure-JVM shim for {@link UsageIndexSqliteStore} when running host tests without
 * {@code tools/android.jar}. Real SQLite behavior is compiled against {@code tools/android.jar},
 * while {@code M3UsageIndexTestSuite} tests {@link UsageIndexManager} via custom backends.
 */
public final class UsageIndexSqliteStore implements UsageStorageBackend {
    private final Map<String, UsageEventContract.UsageEvent> events = new LinkedHashMap<>();
    private final Map<String, UsageEventContract.ConversationCursor> cursors = new LinkedHashMap<>();
    private final Map<String, String> meta = new LinkedHashMap<>();
    private final StorageSpaceProvider spaceProvider;
    private int schemaVersion = UsageEventContract.SCHEMA_VERSION;

    public UsageIndexSqliteStore(Context context) {
        this(context, new AndroidStorageSpaceProvider());
    }

    public UsageIndexSqliteStore(Context context, StorageSpaceProvider spaceProvider) {
        this.spaceProvider = spaceProvider != null ? spaceProvider : new AndroidStorageSpaceProvider();
    }

    @Override
    public synchronized UsageSnapshot loadSnapshot() throws IOException {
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
        int deleted = 0;
        int upserted = 0;
        if (supersedeIds != null) {
            for (String id : supersedeIds) {
                if (events.remove(id) != null) deleted++;
            }
        }
        if (inEvents != null) {
            for (UsageEventContract.UsageEvent ev : inEvents) {
                if (ev == null) continue;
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
                if (c != null) cursors.put(c.cascadeId, c);
            }
        }
        if (metaPatch != null) {
            for (Map.Entry<String, String> e : metaPatch.entrySet()) {
                if (UsageEventContract.isAllowedMetaKey(e.getKey())) {
                    meta.put(e.getKey(), UsageEventContract.sanitizeMetaValue(e.getKey(), e.getValue()));
                }
            }
        }
        return new BatchResult(upserted, deleted, events.size());
    }

    @Override
    public synchronized ParityResult migrateFromLegacy(List<UsageEventContract.UsageEvent> inEvents,
                                                       UsageMigrationVerifier.UsageParityDigest expectedDigest,
                                                       String legacyHash,
                                                       String timeZoneId,
                                                       Map<String, String> metaPatch) throws IOException {
        if (inEvents != null) {
            for (UsageEventContract.UsageEvent ev : inEvents) {
                if (ev != null && !events.containsKey(ev.eventId)) {
                    events.put(ev.eventId, ev);
                }
            }
        }
        if (legacyHash != null && !legacyHash.isEmpty()) {
            meta.put("legacyV1MigratedHash", legacyHash);
        }
        if (metaPatch != null) {
            meta.putAll(metaPatch);
        }
        return ParityResult.success(inEvents != null ? inEvents.size() : 0);
    }

    @Override
    public synchronized ParityResult restoreSnapshot(List<UsageEventContract.UsageEvent> inEvents,
                                                     List<UsageEventContract.ConversationCursor> inCursors,
                                                     Map<String, String> inMeta,
                                                     boolean replaceAll,
                                                     UsageMigrationVerifier.UsageParityDigest expectedDigest,
                                                     String timeZoneId) throws IOException {
        if (replaceAll) {
            events.clear();
            cursors.clear();
            meta.clear();
        }
        if (inEvents != null) {
            for (UsageEventContract.UsageEvent ev : inEvents) {
                if (ev != null) events.put(ev.eventId, ev);
            }
        }
        if (inCursors != null) {
            for (UsageEventContract.ConversationCursor c : inCursors) {
                if (c != null) cursors.put(c.cascadeId, c);
            }
        }
        if (inMeta != null) {
            meta.putAll(inMeta);
        }
        return ParityResult.success(inEvents != null ? inEvents.size() : 0);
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
            throw new IOException("ERR_UNSUPPORTED_VERSION: DB version " + schemaVersion);
        }
        events.clear();
        cursors.clear();
        meta.clear();
    }
}
