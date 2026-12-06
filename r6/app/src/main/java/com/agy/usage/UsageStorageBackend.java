package com.agy.usage;

import java.io.IOException;
import java.util.List;
import java.util.Map;

/**
 * Pure-Java persistence contract for incremental usage events, cursors, and metadata.
 * Implemented by {@link UsageIndexSqliteStore} on Android and by deterministic
 * in-memory/fault-injectable backends in pure-JVM tests.
 */
public interface UsageStorageBackend {

    final class UsageSnapshot {
        public final int schemaVersion;
        public final List<UsageEventContract.UsageEvent> events;
        public final List<UsageEventContract.ConversationCursor> cursors;
        public final Map<String, String> meta;

        public UsageSnapshot(int schemaVersion,
                             List<UsageEventContract.UsageEvent> events,
                             List<UsageEventContract.ConversationCursor> cursors,
                             Map<String, String> meta) {
            this.schemaVersion = schemaVersion;
            this.events = events;
            this.cursors = cursors;
            this.meta = meta;
        }
    }

    final class BatchResult {
        public final int upserted;
        public final int deleted;
        public final int totalEvents;

        public BatchResult(int upserted, int deleted, int totalEvents) {
            this.upserted = upserted;
            this.deleted = deleted;
            this.totalEvents = totalEvents;
        }
    }

    final class ParityResult {
        public final boolean committed;
        public final boolean parityVerified;
        public final int affectedCount;
        public final String errorCode;
        public final String errorMessage;
        public final boolean originalPreserved, originalRestored;
        public final String recoveryBackup;

        public ParityResult(boolean committed, boolean parityVerified, int affectedCount,
                            String errorCode, String errorMessage) {
            this(committed, parityVerified, affectedCount, errorCode, errorMessage, true, false, null);
        }

        private ParityResult(boolean committed, boolean parityVerified, int affectedCount,
                             String errorCode, String errorMessage, boolean preserved,
                             boolean restored, String backup) {
            this.originalPreserved = preserved;
            this.originalRestored = restored;
            this.recoveryBackup = backup;
            this.committed = committed;
            this.parityVerified = parityVerified;
            this.affectedCount = affectedCount;
            this.errorCode = errorCode;
            this.errorMessage = errorMessage;
        }

        public static ParityResult failureWithRecovery(String code, String message,
                boolean preserved, boolean restored, String backup) {
            return new ParityResult(false, false, 0, code, message, preserved, restored, backup);
        }

        public static ParityResult success(int count) {
            return new ParityResult(true, true, count, null, null);
        }

        public static ParityResult failure(String errorCode, String errorMessage) {
            return new ParityResult(false, false, 0, errorCode, errorMessage);
        }
    }

    UsageSnapshot loadSnapshot() throws IOException;

    BatchResult upsertBatch(List<UsageEventContract.UsageEvent> events,
                            List<String> supersedeIds,
                            List<UsageEventContract.ConversationCursor> cursors,
                            Map<String, String> metaPatch,
                            long pruneBeforeMs) throws IOException;

    ParityResult migrateFromLegacy(List<UsageEventContract.UsageEvent> events,
                                   UsageMigrationVerifier.UsageParityDigest expectedDigest,
                                   String legacyHash,
                                   String timeZoneId,
                                   Map<String, String> metaPatch) throws IOException;

    ParityResult restoreSnapshot(List<UsageEventContract.UsageEvent> events,
                                 List<UsageEventContract.ConversationCursor> cursors,
                                 Map<String, String> meta,
                                 boolean replaceAll,
                                 UsageMigrationVerifier.UsageParityDigest expectedDigest,
                                 String timeZoneId) throws IOException;

    int getSchemaVersion() throws IOException;

    boolean verifyIntegrity() throws IOException;

    long getEstimatedSizeBytes();

    void clearIndex() throws IOException;
}
