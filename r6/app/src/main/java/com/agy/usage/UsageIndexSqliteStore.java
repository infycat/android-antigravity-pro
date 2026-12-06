package com.agy.usage;

import android.content.ContentValues;
import android.content.Context;
import android.system.Os;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import android.database.sqlite.SQLiteOpenHelper;

import com.agy.backup.AndroidStorageSpaceProvider;
import com.agy.backup.StorageSpaceProvider;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.TreeMap;
import java.util.UUID;

/**
 * Android SQLite (WAL mode) implementation of {@link UsageStorageBackend}.
 * Enforces {@code PRAGMA user_version = 2}, fails closed on {@code user_version > 2},
 * and uses copy-first staging + {@code PRAGMA quick_check} + parity verification
 * before atomically swapping {@code agy_usage_index.db}.
 */
public final class UsageIndexSqliteStore implements UsageStorageBackend {

    public static final String DB_NAME = "agy_usage_index.db";
    public static final int SCHEMA_VERSION = UsageEventContract.SCHEMA_VERSION;
    private static final long MIN_MIGRATION_SPACE_BYTES = 4L * 1024L * 1024L;

    private final Context appContext;
    private final File dbFile;
    private final StorageSpaceProvider spaceProvider;
    private static final Map<String, DatabaseState> DATABASES = new HashMap<String, DatabaseState>();
    private static final class DatabaseState { final Object lock = new Object(); Helper helper; }
    private static DatabaseState sharedDatabase(File file) {
        String key;
        try { key = file.getCanonicalPath(); } catch (IOException e) { key = file.getAbsolutePath(); }
        synchronized (DATABASES) {
            DatabaseState value = DATABASES.get(key);
            if (value == null) { value = new DatabaseState(); DATABASES.put(key, value); }
            return value;
        }
    }
    private final DatabaseState shared;
    private final Object lock;

    public UsageIndexSqliteStore(Context context) {
        this(context, new AndroidStorageSpaceProvider());
    }

    public UsageIndexSqliteStore(Context context, StorageSpaceProvider spaceProvider) {
        this.appContext = context.getApplicationContext();
        this.dbFile = this.appContext.getDatabasePath(DB_NAME);
        this.shared = sharedDatabase(this.dbFile);
        this.lock = shared.lock;
        this.spaceProvider = spaceProvider != null ? spaceProvider : new AndroidStorageSpaceProvider();
    }

    private static final class Helper extends SQLiteOpenHelper {
        Helper(Context context, String name) {
            super(context, name, null, SCHEMA_VERSION);
        }

        @Override
        public void onConfigure(SQLiteDatabase db) {
            super.onConfigure(db);
            try {
                db.enableWriteAheadLogging();
            } catch (Throwable ignored) {
            }
        }

        @Override
        public void onCreate(SQLiteDatabase db) {
            createSchema(db);
        }

        @Override
        public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
            createSchema(db);
        }

        @Override
        public void onDowngrade(SQLiteDatabase db, int oldVersion, int newVersion) {
            throw new SQLiteException("ERR_UNSUPPORTED_VERSION: Cannot downgrade usage index v"
                    + oldVersion + " to v" + newVersion);
        }
    }

    private static void createSchema(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS usage_events ("
                + "event_id TEXT PRIMARY KEY, "
                + "dedup_tier TEXT NOT NULL, "
                + "response_id TEXT NOT NULL DEFAULT '', "
                + "execution_id TEXT NOT NULL DEFAULT '', "
                + "cascade_id TEXT NOT NULL DEFAULT '', "
                + "source_index INTEGER NOT NULL DEFAULT 0, "
                + "raw_model_id TEXT NOT NULL DEFAULT '', "
                + "raw_model_label TEXT NOT NULL DEFAULT '', "
                + "family_id TEXT NOT NULL, "
                + "display_name TEXT NOT NULL, "
                + "is_unknown_model INTEGER NOT NULL DEFAULT 0, "
                + "timestamp_ms INTEGER NOT NULL, "
                + "timestamp_source TEXT NOT NULL DEFAULT 'unknown', "
                + "day_key TEXT NOT NULL, "
                + "input_tokens INTEGER NOT NULL DEFAULT 0, "
                + "output_tokens INTEGER NOT NULL DEFAULT 0, "
                + "cache_read_tokens INTEGER NOT NULL DEFAULT 0, "
                + "cache_write_tokens INTEGER NOT NULL DEFAULT 0, "
                + "source_cursor INTEGER NOT NULL DEFAULT 0, "
                + "account_scope TEXT NOT NULL DEFAULT 'device_cross_account', "
                + "account_id TEXT, "
                + "schema_version INTEGER NOT NULL DEFAULT 2)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_usage_events_ts ON usage_events(timestamp_ms)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_usage_events_family ON usage_events(family_id)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_usage_events_cascade ON usage_events(cascade_id, source_index)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_usage_events_exec ON usage_events(execution_id)");

        db.execSQL("CREATE TABLE IF NOT EXISTS conversation_cursors ("
                + "cascade_id TEXT PRIMARY KEY, "
                + "meta_cursor INTEGER NOT NULL DEFAULT 0, "
                + "step_cursor INTEGER NOT NULL DEFAULT 0, "
                + "last_modified_ms INTEGER NOT NULL DEFAULT 0, "
                + "last_read_at_ms INTEGER NOT NULL DEFAULT 0, "
                + "completed INTEGER NOT NULL DEFAULT 0, "
                + "last_error TEXT NOT NULL DEFAULT '')");

        db.execSQL("CREATE TABLE IF NOT EXISTS usage_meta ("
                + "meta_key TEXT PRIMARY KEY, "
                + "meta_value TEXT NOT NULL)");
    }

    private void assertVersionSupportedOnDiskLocked() throws IOException {
        if (!dbFile.isFile() || dbFile.length() < 100L) {
            return;
        }
        int headerVersion = readSqliteUserVersionFromHeader(dbFile);
        if (headerVersion > SCHEMA_VERSION) {
            throw new IOException("ERR_UNSUPPORTED_VERSION: usage index DB version "
                    + headerVersion + " > supported " + SCHEMA_VERSION);
        }
    }

    private static int readSqliteUserVersionFromHeader(File file) throws IOException {
        byte[] header = new byte[64];
        try (FileInputStream in = new FileInputStream(file)) {
            int offset = 0;
            while (offset < header.length) {
                int n = in.read(header, offset, header.length - offset);
                if (n < 0) break;
                offset += n;
            }
            if (offset < 64) {
                return 0;
            }
        }
        String magic = new String(header, 0, 15, StandardCharsets.US_ASCII);
        if (!"SQLite format 3".equals(magic)) {
            throw new IOException("ERR_CORRUPT_DB: Invalid SQLite header");
        }
        return ((header[60] & 0xFF) << 24)
                | ((header[61] & 0xFF) << 16)
                | ((header[62] & 0xFF) << 8)
                | (header[63] & 0xFF);
    }

    private Helper getHelperLocked() throws IOException {
        assertVersionSupportedOnDiskLocked();
        if (shared.helper == null) {
            File parent = dbFile.getParentFile();
            if (parent != null && !parent.exists()) {
                parent.mkdirs();
            }
            shared.helper = new Helper(appContext, DB_NAME);
        }
        return shared.helper;
    }

    private void closeHelperLocked() {
        if (shared.helper != null) {
            try {
                shared.helper.close();
            } catch (Throwable ignored) {
            }
            shared.helper = null;
        }
    }

    private static void checkpointOrThrow(SQLiteDatabase database) throws IOException {
        Cursor cursor = null;
        try {
            cursor = database.rawQuery("PRAGMA wal_checkpoint(TRUNCATE)", null);
            if (cursor == null || !cursor.moveToFirst() || cursor.getColumnCount() < 3)
                throw new IOException("ERR_WAL_CHECKPOINT: missing usage checkpoint result");
            UsageFilePublication.requireCheckpointComplete(cursor.getInt(0), cursor.getInt(1), cursor.getInt(2));
        } finally { if (cursor != null) cursor.close(); }
    }

    private static void prepareForPublication(SQLiteDatabase database) throws IOException {
        checkpointOrThrow(database);
        // SQLite owns persistent WAL/SHM cleanup. Request a verified rollback-journal
        // mode while the connection is locked, rather than unlinking its sidecars.
        database.disableWriteAheadLogging();
        Cursor mode = null;
        try {
            mode = database.rawQuery("PRAGMA journal_mode=DELETE", null);
            if (mode == null || !mode.moveToFirst() || !"delete".equalsIgnoreCase(mode.getString(0)))
                throw new IOException("ERR_USAGE_DB_BUSY: could not leave WAL mode for publication");
        } finally { if (mode != null) mode.close(); }
    }

    private void closeForPublicationLocked() throws IOException {
        if (shared.helper != null) {
            prepareForPublication(shared.helper.getWritableDatabase());
            shared.helper.close();
            shared.helper = null;
        }
        UsageFilePublication.requireNoSidecars(dbFile);
    }

    @Override
    public int getSchemaVersion() throws IOException {
        synchronized (lock) {
            assertVersionSupportedOnDiskLocked();
            if (!dbFile.isFile()) {
                return SCHEMA_VERSION;
            }
            SQLiteDatabase db = getHelperLocked().getReadableDatabase();
            Cursor c = null;
            try {
                c = db.rawQuery("PRAGMA user_version", null);
                if (c.moveToFirst()) {
                    return c.getInt(0);
                }
                return SCHEMA_VERSION;
            } finally {
                if (c != null) c.close();
            }
        }
    }

    @Override
    public boolean verifyIntegrity() throws IOException {
        synchronized (lock) {
            assertVersionSupportedOnDiskLocked();
            if (!dbFile.isFile()) {
                return true;
            }
            SQLiteDatabase db = getHelperLocked().getReadableDatabase();
            return quickCheckOk(db);
        }
    }

    @Override
    public long getEstimatedSizeBytes() {
        return dbFile.isFile() ? dbFile.length() : 0L;
    }

    @Override
    public void clearIndex() throws IOException {
        synchronized (lock) {
            assertVersionSupportedOnDiskLocked();
            if (!dbFile.isFile()) {
                return;
            }
            SQLiteDatabase db = getHelperLocked().getWritableDatabase();
            db.beginTransaction();
            try {
                db.delete("usage_events", null, null);
                db.delete("conversation_cursors", null, null);
                db.delete("usage_meta", null, null);
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        }
    }

    @Override
    public UsageSnapshot loadSnapshot() throws IOException {
        synchronized (lock) {
            assertVersionSupportedOnDiskLocked();
            SQLiteDatabase db = getHelperLocked().getReadableDatabase();
            return readSnapshotFromDb(db);
        }
    }

    private UsageSnapshot readSnapshotFromDb(SQLiteDatabase db) {
        List<UsageEventContract.UsageEvent> events = new ArrayList<UsageEventContract.UsageEvent>();
        Cursor ec = null;
        try {
            ec = db.rawQuery(
                    "SELECT schema_version, event_id, dedup_tier, response_id, execution_id, cascade_id, "
                            + "source_index, raw_model_id, raw_model_label, family_id, display_name, is_unknown_model, "
                            + "timestamp_ms, timestamp_source, input_tokens, output_tokens, cache_read_tokens, "
                            + "cache_write_tokens, source_cursor, account_scope, account_id "
                            + "FROM usage_events ORDER BY timestamp_ms ASC, event_id ASC",
                    null);
            while (ec.moveToNext()) {
                events.add(new UsageEventContract.UsageEvent(
                        ec.getInt(0),
                        ec.getString(1),
                        ec.getString(2),
                        ec.getString(3),
                        ec.getString(4),
                        ec.getString(5),
                        ec.getInt(6),
                        ec.getString(7),
                        ec.getString(8),
                        ec.getString(9),
                        ec.getString(10),
                        ec.getInt(11) != 0,
                        ec.getLong(12),
                        ec.getString(13),
                        ec.getLong(14),
                        ec.getLong(15),
                        ec.getLong(16),
                        ec.getLong(17),
                        ec.getLong(18),
                        ec.getString(19),
                        ec.isNull(20) ? null : ec.getString(20)
                ));
            }
        } finally {
            if (ec != null) ec.close();
        }

        List<UsageEventContract.ConversationCursor> cursors = new ArrayList<UsageEventContract.ConversationCursor>();
        Cursor cc = null;
        try {
            cc = db.rawQuery(
                    "SELECT cascade_id, meta_cursor, step_cursor, last_modified_ms, last_read_at_ms, completed, last_error "
                            + "FROM conversation_cursors ORDER BY cascade_id ASC",
                    null);
            while (cc.moveToNext()) {
                cursors.add(new UsageEventContract.ConversationCursor(
                        cc.getString(0),
                        cc.getLong(1),
                        cc.getLong(2),
                        cc.getLong(3),
                        cc.getLong(4),
                        cc.getInt(5) != 0,
                        cc.getString(6)
                ));
            }
        } finally {
            if (cc != null) cc.close();
        }

        Map<String, String> meta = new LinkedHashMap<String, String>();
        Cursor mc = null;
        try {
            mc = db.rawQuery("SELECT meta_key, meta_value FROM usage_meta ORDER BY meta_key ASC", null);
            while (mc.moveToNext()) {
                meta.put(mc.getString(0), mc.getString(1));
            }
        } finally {
            if (mc != null) mc.close();
        }

        return new UsageSnapshot(SCHEMA_VERSION, events, cursors, meta);
    }

    @Override
    public BatchResult upsertBatch(List<UsageEventContract.UsageEvent> events,
                                   List<String> supersedeIds,
                                   List<UsageEventContract.ConversationCursor> cursors,
                                   Map<String, String> metaPatch,
                                   long pruneBeforeMs) throws IOException {
        synchronized (lock) {
            SQLiteDatabase db = getHelperLocked().getWritableDatabase();
            int upserted = 0;
            int deleted = 0;
            TimeZone tz = TimeZone.getDefault();
            db.beginTransaction();
            try {
                if (supersedeIds != null) {
                    for (String sid : supersedeIds) {
                        if (sid != null && !sid.isEmpty()) {
                            deleted += db.delete("usage_events", "event_id = ?", new String[]{sid});
                        }
                    }
                }
                if (events != null) {
                    for (UsageEventContract.UsageEvent ev : events) {
                        if (ev == null) continue;
                        if (UsageEventContract.TIER_RESPONSE_ID.equals(ev.dedupTier)
                                || UsageEventContract.TIER_EXECUTION_ID.equals(ev.dedupTier)) {
                            if (!ev.cascadeId.isEmpty()) {
                                String provisionalId = ev.cascadeId + ":" + ev.sourceIndex;
                                if (!provisionalId.equals(ev.eventId)) {
                                    deleted += db.delete("usage_events", "event_id = ?", new String[]{provisionalId});
                                }
                            }
                        }
                        if (UsageEventContract.TIER_RESPONSE_ID.equals(ev.dedupTier)
                                && !ev.executionId.isEmpty()
                                && !ev.cascadeId.isEmpty()) {
                            deleted += db.delete("usage_events",
                                    "dedup_tier = ? AND execution_id = ? AND cascade_id = ? AND source_index = ? AND event_id != ?",
                                    new String[]{UsageEventContract.TIER_EXECUTION_ID, ev.executionId,
                                            ev.cascadeId, String.valueOf(ev.sourceIndex), ev.eventId});
                        }
                        upsertEventRow(db, ev, tz, false);
                        upserted++;
                    }
                }
                if (pruneBeforeMs > 0L) {
                    deleted += db.delete("usage_events", "timestamp_ms < ?",
                            new String[]{String.valueOf(pruneBeforeMs)});
                }
                if (cursors != null) {
                    for (UsageEventContract.ConversationCursor cur : cursors) {
                        if (cur != null) {
                            upsertCursorRow(db, cur);
                        }
                    }
                }
                if (metaPatch != null) {
                    for (Map.Entry<String, String> entry : metaPatch.entrySet()) {
                        upsertMetaRow(db, entry.getKey(), entry.getValue());
                    }
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }

            int total = 0;
            Cursor countCursor = null;
            try {
                countCursor = db.rawQuery("SELECT COUNT(*) FROM usage_events", null);
                if (countCursor.moveToFirst()) {
                    total = countCursor.getInt(0);
                }
            } finally {
                if (countCursor != null) countCursor.close();
            }
            return new BatchResult(upserted, deleted, total);
        }
    }

    @Override
    public ParityResult migrateFromLegacy(List<UsageEventContract.UsageEvent> events,
                                          UsageMigrationVerifier.UsageParityDigest expectedDigest,
                                          String legacyHash,
                                          String timeZoneId,
                                          Map<String, String> metaPatch) throws IOException {
        synchronized (lock) {
            assertVersionSupportedOnDiskLocked();
            long estimatedBytes = Math.max(256L * 1024L,
                    getEstimatedSizeBytes() + (events != null ? events.size() * 512L : 0L));
            long avail = spaceProvider.getAvailableBytes(dbFile.getParentFile());
            long required = Math.max(MIN_MIGRATION_SPACE_BYTES, estimatedBytes * 3L);
            if (avail < required) {
                return ParityResult.failure("ERR_LOW_SPACE",
                        "Insufficient space for copy-first usage migration (available="
                                + avail + ", required=" + required + ")");
            }

            Map<String, String> fullMeta = new LinkedHashMap<String, String>();
            if (metaPatch != null) {
                fullMeta.putAll(metaPatch);
            }
            if (legacyHash != null && !legacyHash.isEmpty()) {
                fullMeta.put("legacyV1MigratedHash", legacyHash);
            }
            fullMeta.put("lastMigrationAtMs", String.valueOf(System.currentTimeMillis()));
            fullMeta.put("migrationStatus", "verified");

            return runStagedCopyFirstWrite(events, Collections.<UsageEventContract.ConversationCursor>emptyList(),
                    fullMeta, false, true, expectedDigest, timeZoneId);
        }
    }

    @Override
    public ParityResult restoreSnapshot(List<UsageEventContract.UsageEvent> events,
                                        List<UsageEventContract.ConversationCursor> cursors,
                                        Map<String, String> meta,
                                        boolean replaceAll,
                                        UsageMigrationVerifier.UsageParityDigest expectedDigest,
                                        String timeZoneId) throws IOException {
        synchronized (lock) {
            assertVersionSupportedOnDiskLocked();
            long estimatedBytes = Math.max(256L * 1024L,
                    getEstimatedSizeBytes() + (events != null ? events.size() * 512L : 0L));
            long avail = spaceProvider.getAvailableBytes(dbFile.getParentFile());
            long required = Math.max(MIN_MIGRATION_SPACE_BYTES, estimatedBytes * 3L);
            if (avail < required) {
                return ParityResult.failure("ERR_LOW_SPACE",
                        "Insufficient space for usage index restore (available="
                                + avail + ", required=" + required + ")");
            }

            return runStagedCopyFirstWrite(events, cursors, meta, replaceAll, false, expectedDigest, timeZoneId);
        }
    }

    private ParityResult runStagedCopyFirstWrite(List<UsageEventContract.UsageEvent> events,
                                                 List<UsageEventContract.ConversationCursor> cursors,
                                                 Map<String, String> meta,
                                                 boolean replaceAll,
                                                 boolean ignoreExistingEvents,
                                                 UsageMigrationVerifier.UsageParityDigest expectedDigest,
                                                 String timeZoneId) throws IOException {
        File parent = dbFile.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("Cannot create database dir: " + parent);
        }

        String token = UUID.randomUUID().toString();
        File stagingFile = new File(parent, DB_NAME + ".staging." + token);
        File backupFile = new File(parent, DB_NAME + ".pre-migrate.bak." + token);
        cleanupSqliteSidecars(stagingFile);

        SQLiteDatabase stagingDb = null;
        TimeZone tz = UsageMigrationVerifier.resolveTimeZone(timeZoneId);
        try {
            boolean hadExistingDb = dbFile.isFile() && dbFile.length() > 0L;
            closeForPublicationLocked();
            if (hadExistingDb && !replaceAll) copyFile(dbFile, stagingFile);
            stagingDb = SQLiteDatabase.openOrCreateDatabase(stagingFile, null);
            int curVersion = stagingDb.getVersion();
            if (curVersion > SCHEMA_VERSION) {
                return ParityResult.failure("ERR_UNSUPPORTED_VERSION",
                        "Staging DB version " + curVersion + " > " + SCHEMA_VERSION);
            }
            createSchema(stagingDb);
            stagingDb.setVersion(SCHEMA_VERSION);

            Set<String> targetEventIds = new HashSet<String>();
            stagingDb.beginTransaction();
            try {
                if (events != null) {
                    for (UsageEventContract.UsageEvent ev : events) {
                        if (ev == null) continue;
                        targetEventIds.add(ev.eventId);
                        upsertEventRow(stagingDb, ev, tz, ignoreExistingEvents);
                    }
                }
                if (cursors != null) {
                    for (UsageEventContract.ConversationCursor cur : cursors) {
                        if (cur != null) {
                            if (replaceAll) {
                                upsertCursorRow(stagingDb, cur);
                            } else {
                                mergeCursorRow(stagingDb, cur);
                            }
                        }
                    }
                }
                if (meta != null) {
                    for (Map.Entry<String, String> entry : meta.entrySet()) {
                        upsertMetaRow(stagingDb, entry.getKey(), entry.getValue());
                    }
                }
                stagingDb.setTransactionSuccessful();
            } finally {
                stagingDb.endTransaction();
            }

            if (!quickCheckOk(stagingDb)) {
                return ParityResult.failure("ERR_STAGING_CORRUPT", "PRAGMA quick_check failed on staged DB");
            }

            if (expectedDigest != null) {
                UsageMigrationVerifier.UsageParityDigest stagedDigest = computeDigestFromStagingSql(
                        stagingDb, tz, (ignoreExistingEvents || !replaceAll) ? targetEventIds : null);
                UsageMigrationVerifier.ParityCheckResult parity =
                        UsageMigrationVerifier.verifyParity(expectedDigest, stagedDigest);
                if (!parity.matched) {
                    return ParityResult.failure("ERR_PARITY_MISMATCH", parity.mismatchReason);
                }
            }

            prepareForPublication(stagingDb);
            stagingDb.close();
            stagingDb = null;
            UsageFilePublication.requireNoSidecars(stagingFile);
            UsageFilePublication.FileOps io = new UsageFilePublication.FileOps((from, to) -> {
                // Android's rename-over is atomic; never unlink the destination first.
                closeForPublicationLocked();
                try { Os.rename(from.getAbsolutePath(), to.getAbsolutePath()); }
                catch (Exception e) { throw new IOException("Atomic usage replacement failed", e); }
            });
            UsageFilePublication.Outcome result = UsageFilePublication.publish(
                    stagingFile, dbFile, backupFile, io, () -> {
                        try { return verifyIntegrity(); }
                        finally { closeForPublicationLocked(); }
                    });
            if (result.committed) return ParityResult.success(events != null ? events.size() : 0);
            return ParityResult.failureWithRecovery(result.errorCode, result.message,
                    result.originalPreserved, result.originalRestored, result.recoveryBackup);
        } catch (Throwable t) {
            if (stagingDb != null) {
                try {
                    stagingDb.close();
                } catch (Throwable ignored) {
                }
                stagingDb = null;
            }
            return ParityResult.failureWithRecovery("ERR_STAGING_IO", t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName(), false, false, null);
        } finally {
            if (stagingDb != null) {
                try {
                    stagingDb.close();
                } catch (Throwable ignored) {
                }
            }
            cleanupSqliteSidecars(stagingFile);
            if (stagingFile.exists()) {
                stagingFile.delete();
            }
        }
    }

    private static UsageMigrationVerifier.UsageParityDigest computeDigestFromStagingSql(
            SQLiteDatabase db, TimeZone tz, Set<String> filterIds) {
        int count = 0;
        long totalIn = 0L;
        long totalOut = 0L;
        long totalCr = 0L;
        long totalCw = 0L;
        Map<String, UsageMigrationVerifier.BucketTotals> byDay = new TreeMap<String, UsageMigrationVerifier.BucketTotals>();
        Map<String, UsageMigrationVerifier.BucketTotals> byModel = new TreeMap<String, UsageMigrationVerifier.BucketTotals>();

        Cursor c = null;
        try {
            c = db.rawQuery(
                    "SELECT event_id, timestamp_ms, family_id, display_name, "
                            + "input_tokens, output_tokens, cache_read_tokens, cache_write_tokens "
                            + "FROM usage_events",
                    null);
            while (c.moveToNext()) {
                String eid = c.getString(0);
                if (filterIds != null && !filterIds.contains(eid)) {
                    continue;
                }
                long ts = c.getLong(1);
                String fam = c.getString(2);
                String disp = c.getString(3);
                long in = c.getLong(4);
                long out = c.getLong(5);
                long cr = c.getLong(6);
                long cw = c.getLong(7);

                count++;
                totalIn += in;
                totalOut += out;
                totalCr += cr;
                totalCw += cw;

                String day = UsageEventContract.dayKey(ts, tz);
                UsageMigrationVerifier.BucketTotals dt = byDay.get(day);
                if (dt == null) {
                    dt = new UsageMigrationVerifier.BucketTotals();
                    byDay.put(day, dt);
                }
                dt.add(in, out, cr, cw);

                String modelKey = (fam != null && !fam.isEmpty()) ? fam : ((disp != null && !disp.isEmpty()) ? disp : "unknown");
                UsageMigrationVerifier.BucketTotals mt = byModel.get(modelKey);
                if (mt == null) {
                    mt = new UsageMigrationVerifier.BucketTotals();
                    byModel.put(modelKey, mt);
                }
                mt.add(in, out, cr, cw);
            }
        } finally {
            if (c != null) c.close();
        }
        return new UsageMigrationVerifier.UsageParityDigest(count, totalIn, totalOut, totalCr, totalCw, byDay, byModel);
    }

    private static void upsertEventRow(SQLiteDatabase db, UsageEventContract.UsageEvent ev,
                                       TimeZone tz, boolean ignoreConflict) {
        ContentValues cv = new ContentValues();
        cv.put("event_id", ev.eventId);
        cv.put("dedup_tier", ev.dedupTier);
        cv.put("response_id", ev.responseId);
        cv.put("execution_id", ev.executionId);
        cv.put("cascade_id", ev.cascadeId);
        cv.put("source_index", ev.sourceIndex);
        cv.put("raw_model_id", ev.rawModelId);
        cv.put("raw_model_label", ev.rawModelLabel);
        cv.put("family_id", ev.familyId);
        cv.put("display_name", ev.displayName);
        cv.put("is_unknown_model", ev.isUnknownModel ? 1 : 0);
        cv.put("timestamp_ms", ev.timestamp);
        cv.put("timestamp_source", ev.timestampSource);
        cv.put("day_key", UsageEventContract.dayKey(ev.timestamp, tz));
        cv.put("input_tokens", ev.inputTokens);
        cv.put("output_tokens", ev.outputTokens);
        cv.put("cache_read_tokens", ev.cacheReadTokens);
        cv.put("cache_write_tokens", ev.cacheWriteTokens);
        cv.put("source_cursor", ev.sourceCursor);
        cv.put("account_scope", ev.accountScope);
        if (ev.accountId != null) {
            cv.put("account_id", ev.accountId);
        } else {
            cv.putNull("account_id");
        }
        cv.put("schema_version", UsageEventContract.SCHEMA_VERSION);
        db.insertWithOnConflict("usage_events", null, cv,
                ignoreConflict ? SQLiteDatabase.CONFLICT_IGNORE : SQLiteDatabase.CONFLICT_REPLACE);
    }

    private static void upsertCursorRow(SQLiteDatabase db, UsageEventContract.ConversationCursor cur) {
        ContentValues cv = new ContentValues();
        cv.put("cascade_id", cur.cascadeId);
        cv.put("meta_cursor", cur.cursor);
        cv.put("step_cursor", cur.stepCursor);
        cv.put("last_modified_ms", cur.lastModifiedMs);
        cv.put("last_read_at_ms", cur.lastReadAtMs);
        cv.put("completed", cur.completed ? 1 : 0);
        cv.put("last_error", cur.lastError != null ? cur.lastError : "");
        db.insertWithOnConflict("conversation_cursors", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    private static void mergeCursorRow(SQLiteDatabase db, UsageEventContract.ConversationCursor cur) {
        Cursor existing = null;
        long prevMeta = 0L;
        long prevStep = 0L;
        long prevMod = 0L;
        long prevRead = 0L;
        boolean prevCompleted = false;
        try {
            existing = db.rawQuery(
                    "SELECT meta_cursor, step_cursor, last_modified_ms, last_read_at_ms, completed "
                            + "FROM conversation_cursors WHERE cascade_id = ?",
                    new String[]{cur.cascadeId});
            if (existing.moveToFirst()) {
                prevMeta = existing.getLong(0);
                prevStep = existing.getLong(1);
                prevMod = existing.getLong(2);
                prevRead = existing.getLong(3);
                prevCompleted = existing.getInt(4) != 0;
            }
        } finally {
            if (existing != null) existing.close();
        }
        UsageEventContract.ConversationCursor merged = new UsageEventContract.ConversationCursor(
                cur.cascadeId,
                Math.max(prevMeta, cur.cursor),
                Math.max(prevStep, cur.stepCursor),
                Math.max(prevMod, cur.lastModifiedMs),
                Math.max(prevRead, cur.lastReadAtMs),
                prevCompleted || cur.completed,
                cur.lastError
        );
        upsertCursorRow(db, merged);
    }

    private static void upsertMetaRow(SQLiteDatabase db, String key, String value) {
        if (!UsageEventContract.isAllowedMetaKey(key)) {
            return;
        }
        ContentValues cv = new ContentValues();
        cv.put("meta_key", key);
        cv.put("meta_value", UsageEventContract.sanitizeMetaValue(key, value));
        db.insertWithOnConflict("usage_meta", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    private static boolean quickCheckOk(SQLiteDatabase db) {
        Cursor c = null;
        try {
            c = db.rawQuery("PRAGMA quick_check", null);
            return c.moveToFirst() && "ok".equalsIgnoreCase(c.getString(0));
        } catch (Throwable t) {
            return false;
        } finally {
            if (c != null) c.close();
        }
    }

    private static void cleanupSqliteSidecars(File base) {
        if (base == null) return;
        File wal = new File(base.getAbsolutePath() + "-wal");
        File shm = new File(base.getAbsolutePath() + "-shm");
        File journal = new File(base.getAbsolutePath() + "-journal");
        if (wal.exists()) wal.delete();
        if (shm.exists()) shm.delete();
        if (journal.exists()) journal.delete();
    }

    private static void copyFile(File src, File dst) throws IOException {
        try (FileInputStream in = new FileInputStream(src);
             FileOutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) >= 0) {
                out.write(buf, 0, n);
            }
            out.flush();
            out.getFD().sync();
        }
    }
}
