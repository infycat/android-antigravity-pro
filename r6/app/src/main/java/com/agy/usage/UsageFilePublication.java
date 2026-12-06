package com.agy.usage;

import com.agy.util.Sha256;
import java.io.*;

/** Shared production filesystem publication path; never unlinks the live file before replacement. */
public final class UsageFilePublication {
    private UsageFilePublication() {}
    public interface AtomicReplace { void replace(File from, File to) throws IOException; }
    public interface Verifier { boolean verify() throws IOException; }
    public static class FileOps {
        private final AtomicReplace replacer;
        public FileOps(AtomicReplace replacer) { this.replacer = replacer; }
        public void copy(File from, File to) throws IOException {
            try (FileInputStream in = new FileInputStream(from); FileOutputStream out = new FileOutputStream(to)) {
                byte[] buffer = new byte[16384]; int n;
                while ((n = in.read(buffer)) != -1) out.write(buffer, 0, n);
                out.flush(); out.getFD().sync();
            }
        }
        public void replace(File from, File to) throws IOException { replacer.replace(from, to); }
        public boolean delete(File file) { return !file.exists() || file.delete(); }
    }
    public static final class Outcome {
        public final boolean committed, originalPreserved, originalRestored, backupRetained;
        public final String errorCode, message, recoveryBackup;
        Outcome(boolean committed, boolean preserved, boolean restored, boolean retained,
                String code, String message, String backup) {
            this.committed=committed; originalPreserved=preserved; originalRestored=restored;
            backupRetained=retained; errorCode=code; this.message=message; recoveryBackup=backup;
        }
    }
    /** TRUNCATE checkpoint may also report (0,-1,-1) when the DB has no WAL. */
    public static void requireCheckpointComplete(int busy, int frames, int completed) throws IOException {
        if (busy != 0 || frames != completed || frames < -1)
            throw new IOException("ERR_WAL_CHECKPOINT: usage checkpoint incomplete");
    }
    public static void requireNoSidecars(File file) throws IOException {
        for (String suffix : new String[]{"-wal", "-shm", "-journal"})
            if (new File(file.getPath()+suffix).exists())
                throw new IOException("ERR_USAGE_DB_BUSY: sidecar remains after close: " + file.getName() + suffix + " bytes=" + new File(file.getPath()+suffix).length());
    }
    private static boolean matches(File file, String hash) {
        try { return file.isFile() && hash != null && hash.equals(Sha256.of(file)); }
        catch (Exception e) { return false; }
    }
    public static Outcome publish(File staging, File live, File backup, FileOps io, Verifier verifier) {
        boolean hadOriginal=live.isFile(), validBackup=false, restored=false, restoreOwned=false;
        String originalHash=null, phase="ERR_BACKUP_IO";
        File restoreTmp=new File(backup.getPath()+".restore");
        try {
            File parent=live.getCanonicalFile().getParentFile();
            if (!parent.equals(staging.getCanonicalFile().getParentFile())
                    || !parent.equals(backup.getCanonicalFile().getParentFile())
                    || staging.getCanonicalFile().equals(live.getCanonicalFile())
                    || backup.getCanonicalFile().equals(live.getCanonicalFile())
                    || backup.exists() || restoreTmp.exists())
                throw new IOException("Invalid usage publication paths or existing recovery file");
            if (hadOriginal) {
                originalHash=Sha256.of(live);
                io.copy(live, backup);
                if (!matches(backup, originalHash)) throw new IOException("Original usage backup checksum mismatch");
                validBackup=true;
            }
            phase="ERR_ATOMIC_SWAP";
            io.replace(staging, live); // One rename-over operation, without deleting live first.
            phase="ERR_POST_VERIFY";
            if (!verifier.verify()) throw new IOException("Post-publication usage integrity check failed");
            boolean retained=validBackup && !io.delete(backup);
            return new Outcome(true, true, false, retained, null, null, retained?backup.getName():null);
        } catch (Exception error) {
            boolean preserved=hadOriginal ? matches(live, originalHash) : !live.exists();
            if (!preserved && validBackup) {
                try {
                    restoreOwned=true;
                    io.copy(backup, restoreTmp);
                    if (!matches(restoreTmp, originalHash)) throw new IOException("Recovery copy checksum mismatch");
                    io.replace(restoreTmp, live);
                    restored=preserved=matches(live, originalHash);
                    if (!preserved) throw new IOException("Restored usage checksum mismatch");
                } catch (Exception rollbackError) {
                    phase="ERR_ROLLBACK_FAILED";
                }
            }
            boolean retained=validBackup && matches(backup, originalHash);
            String message=phase+": "+error.getClass().getSimpleName()
                    +(restored?"; original file restored":"; original restoration not verified")
                    +(retained?"; recovery backup retained: "+backup.getName():"");
            return new Outcome(false, preserved, restored, retained, phase, message,
                    retained?backup.getName():null);
        } finally {
            // A failed publication/rollback must never delete the intact original backup.
            if (restoreOwned && restoreTmp.exists()) io.delete(restoreTmp);
        }
    }
}
