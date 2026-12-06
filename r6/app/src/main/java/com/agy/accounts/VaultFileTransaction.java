package com.agy.accounts;

import android.util.Base64;
import com.agy.util.AtomicFileWriter;
import com.agy.util.IoUtil;
import com.agy.util.Sha256;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Recoverable pair publication. The private journal contains only old encrypted bytes
 * and secret-free summary bytes. Removing it after both live files verify is the commit.
 * Callers must hold AccountVault's process-wide lock. No canonical is renamed away. */
final class VaultFileTransaction {
    static final String JOURNAL = "accounts-publish-journal.json";
    static final String[] NAMES = {"accounts.vault.enc", "accounts-summary.json"};
    interface Verify { void check(File encrypted) throws Exception; }
    interface Checkpoint { void reached(String step) throws IOException; }
    private static final Checkpoint NORMAL = step -> {};
    private static final int MAX_BYTES = 32 * 1024 * 1024;

    static void publish(File dir, byte[] encrypted, byte[] summary, Verify verify) throws IOException {
        publish(dir, encrypted, summary, verify, NORMAL);
    }

    static void publish(File dir, byte[] encrypted, byte[] summary, Verify verify,
                        Checkpoint checkpoint) throws IOException {
        if ((!dir.isDirectory() && !dir.mkdirs()) || IoUtil.isSymbolicLink(dir))
            throw new IOException("Invalid vault directory");
        recover(dir);
        byte[][] next = {encrypted, summary};
        JSONObject journal = new JSONObject();
        try {
            journal.put("version", 1);
            for (int i = 0; i < 2; i++) {
                File target = new File(dir, NAMES[i]);
                byte[] old = readOptional(target);
                JSONObject entry = new JSONObject();
                entry.put("existed", old != null);
                entry.put("old", old == null ? "" : Base64.encodeToString(old, Base64.NO_WRAP));
                entry.put("oldHash", old == null ? "" : hash(old));
                entry.put("newHash", hash(next[i]));
                journal.put(NAMES[i], entry);
            }
            byte[] journalBytes = journal.toString().getBytes(StandardCharsets.UTF_8);
            if (journalBytes.length > MAX_BYTES) throw new IOException("Vault recovery snapshot too large");
            write(new File(dir, JOURNAL), journalBytes);
        } catch (Exception e) { throw io("Cannot prepare vault transaction", e); }
        try {
            checkpoint.reached("prepared");
            for (int i = 0; i < 2; i++) {
                write(new File(dir, NAMES[i]), next[i]);
                checkpoint.reached(i == 0 ? "encrypted-published" : "summary-published");
            }
            verify.check(new File(dir, NAMES[0]));
            for (int i = 0; i < 2; i++)
                if (!Arrays.equals(next[i], readOptional(new File(dir, NAMES[i]))))
                    throw new IOException("Vault publication verification mismatch");
            checkpoint.reached("verified");
            if (!new File(dir, JOURNAL).delete()) throw new IOException("Cannot commit vault transaction");
        } catch (Exception failure) {
            try { recover(dir); } catch (IOException rollback) { failure.addSuppressed(rollback); }
            throw io("Vault publication failed; recovery evidence retained if incomplete", failure);
        }
    }

    /** Validate every recovery input and live hash before touching either canonical. */
    static void recover(File dir) throws IOException {
        File file = new File(dir, JOURNAL);
        byte[] serialized = readOptional(file);
        if (serialized == null) return;
        byte[][] old = new byte[2][];
        boolean[] existed = new boolean[2];
        try {
            JSONObject journal = new JSONObject(new String(serialized, StandardCharsets.UTF_8));
            if (journal.getInt("version") != 1) throw new IOException("Unknown vault journal version");
            for (int i = 0; i < 2; i++) {
                JSONObject entry = journal.getJSONObject(NAMES[i]);
                existed[i] = entry.getBoolean("existed");
                old[i] = existed[i] ? Base64.decode(entry.getString("old"), Base64.NO_WRAP) : null;
                String oldHash = entry.getString("oldHash"), newHash = entry.getString("newHash");
                if (!newHash.matches("[0-9a-f]{64}") ||
                    (existed[i] ? !hash(old[i]).equals(oldHash) : !oldHash.isEmpty()))
                    throw new IOException("Invalid vault recovery snapshot");
                byte[] live = readOptional(new File(dir, NAMES[i]));
                if (live != null && !hash(live).equals(oldHash) && !hash(live).equals(newHash))
                    throw new IOException("Vault changed outside pending transaction; preserving evidence");
            }
            for (int i = 0; i < 2; i++) {
                File target = new File(dir, NAMES[i]);
                if (existed[i]) write(target, old[i]);
                else if (target.exists() && !target.delete()) throw new IOException("Cannot restore absent vault file");
            }
            for (int i = 0; i < 2; i++)
                if (!Arrays.equals(old[i], readOptional(new File(dir, NAMES[i]))))
                    throw new IOException("Vault rollback verification mismatch");
            if (!file.delete()) throw new IOException("Cannot finish vault rollback");
        } catch (Exception e) { throw io("Vault recovery failed; journal preserved", e); }
    }

    private static byte[] readOptional(File file) throws IOException {
        if (IoUtil.isSymbolicLink(file)) throw new IOException("Vault transaction rejects symbolic links");
        if (!file.exists()) return null;
        if (!file.isFile() || file.length() > MAX_BYTES) throw new IOException("Invalid vault transaction file");
        return IoUtil.readFileBytes(file);
    }
    private static String hash(byte[] data) throws Exception {
        if (data == null || data.length > MAX_BYTES) throw new IOException("Invalid vault transaction bytes");
        return Sha256.of(new ByteArrayInputStream(data));
    }
    private static void write(File file, byte[] data) throws IOException {
        if (!AtomicFileWriter.writePrivateBytes(file, data)) throw new IOException("Atomic vault replacement failed");
    }
    private static IOException io(String message, Exception cause) { return new IOException(message, cause); }
}
