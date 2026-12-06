package com.agy.prompts;

import com.agy.util.AtomicFileWriter;
import com.agy.util.FileModeUtil;
import com.agy.util.IoUtil;
import com.agy.util.Sha256;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Content-keyed derived core cache, concurrency lock, disk-space preflight,
 * and atomic publishing engine for {@code files/prompt-core/liblanguage_server.so}.
 */
public final class DerivedCoreManager {

    public static final int SCHEMA_VERSION = 1;
    public static final int IDENTITY_VERSION = 1;
    public static final int TEMPLATE_VERSION = 1;
    public static final long MIN_FREE_MARGIN_BYTES = 32L * 1024L * 1024L;

    public static final String PROMPT_CORE_DIR = "prompt-core";
    public static final String DERIVED_SO_NAME = "liblanguage_server.so";
    public static final String DERIVED_MANIFEST_NAME = "manifest.json";
    public static final String PREPARE_LOCK_NAME = ".prepare.lock";

    public static final String ERR_BASE_MISSING = "ERR_BASE_MISSING";
    public static final String ERR_BASE_HASH_MISMATCH = "ERR_BASE_HASH_MISMATCH";
    public static final String ERR_UNSUPPORTED_CORE_PROFILE = "ERR_UNSUPPORTED_CORE_PROFILE";
    public static final String ERR_BASE_PRECONDITION_FAILED = "ERR_BASE_PRECONDITION_FAILED";
    public static final String ERR_LOW_DISK_SPACE = "ERR_LOW_DISK_SPACE";
    public static final String ERR_DERIVED_VALIDATION_FAILED = "ERR_DERIVED_VALIDATION_FAILED";
    public static final String ERR_ATOMIC_PUBLISH_FAILED = "ERR_ATOMIC_PUBLISH_FAILED";

    private static final ReentrantLock PROCESS_LOCK = new ReentrantLock();
    private static final DerivedCoreManager DEFAULT_INSTANCE = new DerivedCoreManager(
            CoreProfileRegistry.DEFAULT,
            new UsableSpaceProvider() {
                @Override
                public long getUsableSpace(File dir) {
                    return dir.getUsableSpace();
                }
            },
            new PermissionSetter() {
                @Override
                public void setExecutable0755(File file) {
                    try {
                        FileModeUtil.setExec(file);
                    } catch (Throwable ignored) {
                        file.setReadable(true, false);
                        file.setExecutable(true, false);
                    }
                }
            },
            MIN_FREE_MARGIN_BYTES);

    public interface UsableSpaceProvider {
        long getUsableSpace(File dir);
    }

    public interface PermissionSetter {
        void setExecutable0755(File file);
    }

    public static final class DerivedCoreException extends IOException {
        public final String errorCode;

        public DerivedCoreException(String errorCode, String message) {
            super(errorCode + ": " + message);
            this.errorCode = errorCode;
        }

        public DerivedCoreException(String errorCode, String message, Throwable cause) {
            super(errorCode + ": " + message, cause);
            this.errorCode = errorCode;
        }
    }

    public static final class DerivedManifest {
        public final int schemaVersion;
        public final String baseCoreSha256;
        public final long baseCoreSize;
        public final String profileId;
        public final int identityVersion;
        public final int templateVersion;
        public final int patchVersion;
        public final String templateBytesSha256;
        public final String cacheKey;
        public final String outputSha256;
        public final long outputSize;
        public final long createdAtMs;

        public DerivedManifest(
                int schemaVersion,
                String baseCoreSha256,
                long baseCoreSize,
                String profileId,
                int identityVersion,
                int templateVersion,
                int patchVersion,
                String templateBytesSha256,
                String cacheKey,
                String outputSha256,
                long outputSize,
                long createdAtMs) {
            this.schemaVersion = schemaVersion;
            this.baseCoreSha256 = baseCoreSha256;
            this.baseCoreSize = baseCoreSize;
            this.profileId = profileId;
            this.identityVersion = identityVersion;
            this.templateVersion = templateVersion;
            this.patchVersion = patchVersion;
            this.templateBytesSha256 = templateBytesSha256;
            this.cacheKey = cacheKey;
            this.outputSha256 = outputSha256;
            this.outputSize = outputSize;
            this.createdAtMs = createdAtMs;
        }

        public JSONObject toJson() throws Exception {
            JSONObject obj = new JSONObject();
            obj.put("schemaVersion", schemaVersion);
            obj.put("baseCoreSHA256", baseCoreSha256);
            obj.put("baseCoreSize", baseCoreSize);
            obj.put("profileId", profileId);
            obj.put("identityVersion", identityVersion);
            obj.put("templateVersion", templateVersion);
            obj.put("patchVersion", patchVersion);
            obj.put("templateBytesSHA256", templateBytesSha256);
            obj.put("cacheKey", cacheKey);
            obj.put("outputSHA256", outputSha256);
            obj.put("outputSize", outputSize);
            obj.put("createdAtMs", createdAtMs);
            return obj;
        }

        public static DerivedManifest fromJson(JSONObject obj) {
            if (obj == null) {
                return null;
            }
            return new DerivedManifest(
                    obj.optInt("schemaVersion", -1),
                    obj.optString("baseCoreSHA256", ""),
                    obj.optLong("baseCoreSize", -1L),
                    obj.optString("profileId", ""),
                    obj.optInt("identityVersion", -1),
                    obj.optInt("templateVersion", -1),
                    obj.optInt("patchVersion", -1),
                    obj.optString("templateBytesSHA256", ""),
                    obj.optString("cacheKey", ""),
                    obj.optString("outputSHA256", ""),
                    obj.optLong("outputSize", -1L),
                    obj.optLong("createdAtMs", 0L));
        }
    }

    public static final class PrepareResult {
        public final File derivedFile;
        public final boolean cacheHit;
        public final long bytesWritten;
        public final long durationMs;
        public final DerivedManifest manifest;

        public PrepareResult(File derivedFile, boolean cacheHit, long bytesWritten,
                             long durationMs, DerivedManifest manifest) {
            this.derivedFile = derivedFile;
            this.cacheHit = cacheHit;
            this.bytesWritten = bytesWritten;
            this.durationMs = durationMs;
            this.manifest = manifest;
        }
    }

    private final CoreProfileRegistry registry;
    private final UsableSpaceProvider spaceProvider;
    private final PermissionSetter permissionSetter;
    private final long freeMarginBytes;

    public DerivedCoreManager(
            CoreProfileRegistry registry,
            UsableSpaceProvider spaceProvider,
            PermissionSetter permissionSetter,
            long freeMarginBytes) {
        this.registry = registry;
        this.spaceProvider = spaceProvider;
        this.permissionSetter = permissionSetter;
        this.freeMarginBytes = freeMarginBytes;
    }

    public static DerivedCoreManager getDefault() {
        return DEFAULT_INSTANCE;
    }

    public PrepareResult prepare(File filesDir, File baseCore, String extra) throws IOException {
        long startNs = System.nanoTime();
        if (filesDir == null) {
            throw new DerivedCoreException(ERR_ATOMIC_PUBLISH_FAILED, "filesDir is null");
        }
        if (baseCore == null || !baseCore.isFile() || baseCore.length() <= 0L) {
            throw new DerivedCoreException(ERR_BASE_MISSING, "Base core missing: " + baseCore);
        }

        File promptCoreDir = new File(filesDir, PROMPT_CORE_DIR);

        PROCESS_LOCK.lock();
        try {
            if (!promptCoreDir.isDirectory() && !promptCoreDir.mkdirs() && !promptCoreDir.isDirectory()) {
                throw new DerivedCoreException(ERR_ATOMIC_PUBLISH_FAILED,
                        "Cannot create prompt-core dir: " + promptCoreDir);
            }
            File lockFile = new File(promptCoreDir, PREPARE_LOCK_NAME);
            try (RandomAccessFile lockRaf = new RandomAccessFile(lockFile, "rw");
                 FileChannel lockChannel = lockRaf.getChannel();
                 FileLock ignored = lockChannel.lock()) {

                cleanupStaleTempAndGc(promptCoreDir);

                final String baseCoreSha256;
                try {
                    baseCoreSha256 = Sha256.of(baseCore).toLowerCase(Locale.US);
                } catch (Exception e) {
                    throw new DerivedCoreException(ERR_BASE_HASH_MISMATCH,
                            "Cannot hash base core: " + e.getMessage(), e);
                }

                CoreOffsetProfile profile = registry.requireProfile(baseCoreSha256);
                long baseLength = baseCore.length();

                DerivedCoreValidator.BaseTemplateInfo baseInfo;
                try (RandomAccessFile baseRaf = new RandomAccessFile(baseCore, "r")) {
                    baseInfo = DerivedCoreValidator.validateBasePreconditions(baseRaf, baseLength, profile);
                }

                byte[] templateBytes = buildTemplateBytes(baseInfo.originalTemplate, profile, extra);
                String templateBytesSha256 = sha256Hex(templateBytes);
                String cacheKey = computeCacheKey(baseCoreSha256, profile, templateBytesSha256);

                File dest = new File(promptCoreDir, DERIVED_SO_NAME);
                File manifestFile = new File(promptCoreDir, DERIVED_MANIFEST_NAME);

                DerivedManifest cached = tryReadMatchingManifest(
                        manifestFile, dest, cacheKey, baseCoreSha256, baseLength, profile, templateBytesSha256);
                if (cached != null) {
                    try {
                        DerivedCoreValidator.validateDerivedBinary(
                                dest, profile, baseLength, templateBytes, cached.outputSha256);
                        permissionSetter.setExecutable0755(dest);
                        long elapsedMs = (System.nanoTime() - startNs) / 1_000_000L;
                        return new PrepareResult(dest, true, 0L, elapsedMs, cached);
                    } catch (IOException invalidCache) {
                        // Cache binary failed structural or hash validation; rebuild cleanly.
                    }
                }

                long at = (baseLength + 15L) & ~15L;
                long requiredSpace = baseLength + (long) templateBytes.length + freeMarginBytes;
                long usableSpace = spaceProvider.getUsableSpace(promptCoreDir);
                if (usableSpace < requiredSpace) {
                    throw new DerivedCoreException(ERR_LOW_DISK_SPACE,
                            "Low disk space in " + promptCoreDir
                                    + " (usable=" + usableSpace + ", required=" + requiredSpace + ")");
                }

                String uniqueSuffix = ".tmp." + Thread.currentThread().getId()
                        + "." + UUID.randomUUID().toString();
                File tmp = new File(promptCoreDir, DERIVED_SO_NAME + uniqueSuffix);
                long bytesWritten = 0L;
                try {
                    bytesWritten += writeDerivedCopyAndPayload(baseCore, baseLength, at, templateBytes, tmp);
                    bytesWritten += patchElfAndOffsets(tmp, baseInfo.elf, profile, at, templateBytes);
                    permissionSetter.setExecutable0755(tmp);

                    DerivedCoreValidator.DerivedValidationResult validation =
                            DerivedCoreValidator.validateDerivedBinary(
                                    tmp, profile, baseLength, templateBytes, null);

                    publishAtomically(tmp, dest);

                    DerivedManifest newManifest = new DerivedManifest(
                            SCHEMA_VERSION,
                            baseCoreSha256,
                            baseLength,
                            profile.id,
                            IDENTITY_VERSION,
                            TEMPLATE_VERSION,
                            profile.patchVersion,
                            templateBytesSha256,
                            cacheKey,
                            validation.outputSha256,
                            validation.outputSize,
                            System.currentTimeMillis());
                    String manifestJson = newManifest.toJson().toString(2) + "\n";
                    AtomicFileWriter.writeText(manifestFile, manifestJson);
                    if (!manifestFile.isFile()) {
                        throw new DerivedCoreException(ERR_ATOMIC_PUBLISH_FAILED,
                                "Failed to persist derived manifest: " + manifestFile);
                    }
                    long elapsedMs = (System.nanoTime() - startNs) / 1_000_000L;
                    return new PrepareResult(dest, false, bytesWritten, elapsedMs, newManifest);
                } catch (DerivedCoreException dce) {
                    throw dce;
                } catch (Exception e) {
                    throw new DerivedCoreException(ERR_ATOMIC_PUBLISH_FAILED,
                            "Failed to derive prompt core: " + e.getMessage(), e);
                } finally {
                    IoUtil.deleteQuietly(tmp);
                }
            }
        } finally {
            PROCESS_LOCK.unlock();
        }
    }

    public static byte[] buildTemplateBytes(String oldTemplate, CoreOffsetProfile profile, String extra) {
        int end = oldTemplate.indexOf(profile.requiredMarker);
        if (end < 0) {
            throw new IllegalStateException("Required marker missing: " + profile.requiredMarker);
        }
        String core = oldTemplate.substring(0, end).replace("antigravity pro", "Antigravity Pro");
        String boundaries = "\n<system_boundaries>\n"
                + "EPHEMERAL_MESSAGE blocks are injected by the system, not the user. "
                + "Do not respond to or acknowledge them; follow their instructions. "
                + "Slash commands are user-triggered commands: you cannot execute them yourself; "
                + "recommend them to the user when appropriate.\n"
                + "</system_boundaries>\n";
        String body = (extra == null || extra.isEmpty())
                ? oldTemplate.substring(end)
                : extra.replace("{{", "{ {");
        return ("<antigravity_identity>\n" + core + boundaries + "</antigravity_identity>\n" + body)
                .getBytes(StandardCharsets.UTF_8);
    }

    public static String computeCacheKey(
            String baseCoreSha256, CoreOffsetProfile profile, String templateBytesSha256) {
        String material = baseCoreSha256 + ":" + profile.id + ":" + profile.patchVersion + ":" + templateBytesSha256;
        return sha256Hex(material.getBytes(StandardCharsets.UTF_8));
    }

    private static DerivedManifest tryReadMatchingManifest(
            File manifestFile,
            File dest,
            String expectedCacheKey,
            String baseCoreSha256,
            long baseLength,
            CoreOffsetProfile profile,
            String templateBytesSha256) {
        if (!manifestFile.isFile() || !dest.isFile()) {
            return null;
        }
        try (FileInputStream in = new FileInputStream(manifestFile)) {
            String raw = IoUtil.readAll(in, "UTF-8");
            DerivedManifest m = DerivedManifest.fromJson(new JSONObject(raw));
            if (m == null || m.schemaVersion != SCHEMA_VERSION) {
                return null;
            }
            if (!expectedCacheKey.equals(m.cacheKey)
                    || !baseCoreSha256.equalsIgnoreCase(m.baseCoreSha256)
                    || m.baseCoreSize != baseLength
                    || !profile.id.equals(m.profileId)
                    || m.identityVersion != IDENTITY_VERSION
                    || m.templateVersion != TEMPLATE_VERSION
                    || m.patchVersion != profile.patchVersion
                    || !templateBytesSha256.equalsIgnoreCase(m.templateBytesSha256)
                    || m.outputSize != dest.length()
                    || m.outputSha256 == null || m.outputSha256.length() != 64) {
                return null;
            }
            return m;
        } catch (Exception ignored) {
            return null;
        }
    }

    private static long writeDerivedCopyAndPayload(
            File baseCore, long baseLength, long at, byte[] templateBytes, File tmp) throws IOException {
        long written = 0L;
        try (FileInputStream in = new FileInputStream(baseCore);
             FileOutputStream out = new FileOutputStream(tmp)) {
            byte[] chunk = new byte[65536];
            int n;
            while ((n = in.read(chunk)) != -1) {
                out.write(chunk, 0, n);
                written += n;
            }
            for (long i = baseLength; i < at; i++) {
                out.write(0);
                written++;
            }
            out.write(templateBytes);
            written += templateBytes.length;
            out.flush();
            out.getFD().sync();
        }
        return written;
    }

    private static long patchElfAndOffsets(
            File tmp, DerivedCoreValidator.ElfLayout elf, CoreOffsetProfile profile,
            long at, byte[] templateBytes) throws IOException {
        long addr = elf.va + at - elf.off;
        long newSegSize = at + (long) templateBytes.length - elf.off;
        byte[] sum16 = DerivedCoreValidator.templateHash16(templateBytes);
        try (RandomAccessFile raf = new RandomAccessFile(tmp, "rw")) {
            DerivedCoreValidator.writeLongLE(raf, elf.lastLoadOffset + 32L, newSegSize);
            DerivedCoreValidator.writeLongLE(raf, elf.lastLoadOffset + 40L, newSegSize);
            DerivedCoreValidator.writeLongLE(raf, profile.ptr2Offset, addr);
            DerivedCoreValidator.writeLongLE(raf, profile.lenOffset, templateBytes.length);
            DerivedCoreValidator.writeLongLE(raf, profile.ptr1Offset, addr);
            raf.seek(profile.hash16Offset);
            raf.write(sum16, 0, 16);
            raf.getFD().sync();
        }
        return 8L * 5L + 16L;
    }

    private static void publishAtomically(File tmp, File dest) throws IOException {
        if (tmp.renameTo(dest)) {
            return;
        }
        // On Windows NTFS File.renameTo fails when dest already exists; swap via short-lived backup.
        File backup = null;
        if (dest.exists()) {
            backup = new File(dest.getParentFile(), dest.getName() + ".bak." + UUID.randomUUID());
            if (!dest.renameTo(backup)) {
                throw new DerivedCoreException(ERR_ATOMIC_PUBLISH_FAILED,
                        "Cannot stage existing derived core for replacement: " + dest);
            }
        }
        if (tmp.renameTo(dest)) {
            if (backup != null) {
                IoUtil.deleteQuietly(backup);
            }
            return;
        }
        if (backup != null && backup.exists()) {
            backup.renameTo(dest);
        }
        throw new DerivedCoreException(ERR_ATOMIC_PUBLISH_FAILED,
                "Cannot atomically publish derived core to " + dest);
    }

    /**
     * Cleans stale temporary/backup artifacts ONLY inside {@code files/prompt-core/}.
     * Never touches {@code files/compat/} or {@code files/runtime/}.
     */
    static void cleanupStaleTempAndGc(File promptCoreDir) {
        File[] children = promptCoreDir.listFiles();
        if (children == null) {
            return;
        }
        for (File child : children) {
            String name = child.getName();
            if (PREPARE_LOCK_NAME.equals(name)
                    || DERIVED_SO_NAME.equals(name)
                    || DERIVED_MANIFEST_NAME.equals(name)) {
                continue;
            }
            if (name.contains(".tmp") || name.contains(".bak") || "cache".equals(name)) {
                deleteRecursive(child);
            }
        }
    }

    private static void deleteRecursive(File target) {
        if (target == null || !target.exists()) {
            return;
        }
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File c : children) {
                    deleteRecursive(c);
                }
            }
        }
        IoUtil.deleteQuietly(target);
    }

    private static String sha256Hex(byte[] input) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(input);
            return DerivedCoreValidator.toHex(digest);
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
