package com.agy.prompts;

import com.agy.util.Sha256;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;

/**
 * Pure-Java ELF64 AArch64 and template integrity validator for base and derived cores.
 */
public final class DerivedCoreValidator {

    public static final int ELF_MAGIC_LE = 0x464c457f;
    public static final int ELF_CLASS_64 = 2;
    public static final int ELF_DATA_LSB = 1;
    public static final int EM_AARCH64 = 183;
    public static final int PT_LOAD = 1;
    public static final int MAX_TEMPLATE_BYTES = 2 * 1024 * 1024;

    private DerivedCoreValidator() {
    }

    public static final class ElfLayout {
        public final long phoff;
        public final int phentsize;
        public final int phnum;
        public final long lastLoadOffset;
        public final long off;
        public final long va;
        public final long filesz;
        public final long memsz;

        public ElfLayout(long phoff, int phentsize, int phnum, long lastLoadOffset,
                         long off, long va, long filesz, long memsz) {
            this.phoff = phoff;
            this.phentsize = phentsize;
            this.phnum = phnum;
            this.lastLoadOffset = lastLoadOffset;
            this.off = off;
            this.va = va;
            this.filesz = filesz;
            this.memsz = memsz;
        }
    }

    public static final class BaseTemplateInfo {
        public final ElfLayout elf;
        public final String originalTemplate;

        public BaseTemplateInfo(ElfLayout elf, String originalTemplate) {
            this.elf = elf;
            this.originalTemplate = originalTemplate;
        }
    }

    public static final class DerivedValidationResult {
        public final ElfLayout elf;
        public final String outputSha256;
        public final long outputSize;

        public DerivedValidationResult(ElfLayout elf, String outputSha256, long outputSize) {
            this.elf = elf;
            this.outputSha256 = outputSha256;
            this.outputSize = outputSize;
        }
    }

    public static ElfLayout parseAndValidateElfTail(RandomAccessFile raf, long fileLength) throws IOException {
        if (fileLength < 64L) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_BASE_PRECONDITION_FAILED,
                    "ELF file too small: " + fileLength);
        }
        byte[] ehdr = new byte[64];
        raf.seek(0L);
        raf.readFully(ehdr);
        ByteBuffer hb = ByteBuffer.wrap(ehdr).order(ByteOrder.LITTLE_ENDIAN);
        if (hb.getInt(0) != ELF_MAGIC_LE
                || (ehdr[4] & 0xFF) != ELF_CLASS_64
                || (ehdr[5] & 0xFF) != ELF_DATA_LSB
                || (hb.getShort(18) & 0xFFFF) != EM_AARCH64) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                    "Unexpected ELF header (expected ELF64 LE AArch64)");
        }
        long phoff = hb.getLong(32);
        int ents = hb.getShort(54) & 0xFFFF;
        int count = hb.getShort(56) & 0xFFFF;
        if (ents < 56 || count <= 0 || phoff < 64L) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                    "Invalid ELF program header table");
        }
        long tableEnd = phoff + (long) ents * (long) count;
        if (tableEnd < phoff || tableEnd > fileLength) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                    "Program header table exceeds file bounds");
        }

        byte[] phEntry = new byte[56];
        long lastLoad = -1L;
        long lastOff = 0L;
        long lastVa = 0L;
        long lastFilesz = 0L;
        long lastMemsz = 0L;
        for (int i = 0; i < count; i++) {
            long pos = phoff + (long) i * (long) ents;
            raf.seek(pos);
            raf.readFully(phEntry);
            ByteBuffer pb = ByteBuffer.wrap(phEntry).order(ByteOrder.LITTLE_ENDIAN);
            if (pb.getInt(0) == PT_LOAD) {
                lastLoad = pos;
                lastOff = pb.getLong(8);
                lastVa = pb.getLong(16);
                lastFilesz = pb.getLong(32);
                lastMemsz = pb.getLong(40);
            }
        }
        if (lastLoad < 0L) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                    "No PT_LOAD segment found");
        }
        if (lastFilesz != lastMemsz) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                    "Last PT_LOAD p_filesz != p_memsz (" + lastFilesz + " vs " + lastMemsz + ")");
        }
        if (lastOff < 0L || lastFilesz < 0L || lastOff + lastFilesz != fileLength) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                    "Last PT_LOAD segment does not end at EOF (off=" + lastOff
                            + " filesz=" + lastFilesz + " len=" + fileLength + ")");
        }
        return new ElfLayout(phoff, ents, count, lastLoad, lastOff, lastVa, lastFilesz, lastMemsz);
    }

    public static BaseTemplateInfo validateBasePreconditions(
            RandomAccessFile baseRaf, long baseLength, CoreOffsetProfile profile) throws IOException {
        if (baseLength != profile.expectedBaseSize) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_BASE_HASH_MISMATCH,
                    "Base core size mismatch: expected=" + profile.expectedBaseSize + " actual=" + baseLength);
        }
        if (!profile.offsetsFitIn(baseLength)) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_BASE_PRECONDITION_FAILED,
                    "Profile offsets exceed base core length");
        }
        ElfLayout elf = parseAndValidateElfTail(baseRaf, baseLength);
        long ptr1 = readLongLE(baseRaf, profile.ptr1Offset);
        long ptr2 = readLongLE(baseRaf, profile.ptr2Offset);
        long len = readLongLE(baseRaf, profile.lenOffset);
        if (ptr1 != ptr2) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_BASE_PRECONDITION_FAILED,
                    "Base template pointer mismatch: ptr1=" + ptr1 + " ptr2=" + ptr2);
        }
        if (len <= 0L || len > MAX_TEMPLATE_BYTES) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_BASE_PRECONDITION_FAILED,
                    "Invalid base template length: " + len);
        }
        long start = elf.off + ptr1 - elf.va;
        if (start < elf.off || start + len > baseLength) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_BASE_PRECONDITION_FAILED,
                    "Base template slice out of bounds: start=" + start + " len=" + len);
        }
        byte[] oldBytes = new byte[(int) len];
        baseRaf.seek(start);
        baseRaf.readFully(oldBytes);

        byte[] actualHash16 = new byte[16];
        baseRaf.seek(profile.hash16Offset);
        baseRaf.readFully(actualHash16);

        byte[] computedHash16 = templateHash16(oldBytes);
        String actualHashHex = toHex(actualHash16);
        String computedHashHex = toHex(computedHash16);
        if (!profile.expectedOriginalTemplateHash16.equals(computedHashHex)
                || !Arrays.equals(actualHash16, computedHash16)) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_BASE_PRECONDITION_FAILED,
                    "Base template hash16 precondition failed (expected="
                            + profile.expectedOriginalTemplateHash16
                            + " computed=" + computedHashHex
                            + " binary=" + actualHashHex + ")");
        }
        String old = new String(oldBytes, StandardCharsets.UTF_8);
        if (!old.contains(profile.requiredMarker)) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_BASE_PRECONDITION_FAILED,
                    "Base template missing required marker " + profile.requiredMarker);
        }
        return new BaseTemplateInfo(elf, old);
    }

    public static DerivedValidationResult validateDerivedBinary(
            File candidate,
            CoreOffsetProfile profile,
            long baseLength,
            byte[] expectedTemplateBytes,
            String expectedOutputSha256) throws IOException {
        if (candidate == null || !candidate.isFile()) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                    "Derived core candidate missing");
        }
        long fileLength = candidate.length();
        long at = (baseLength + 15L) & ~15L;
        long expectedLength = at + (long) expectedTemplateBytes.length;
        if (fileLength != expectedLength) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                    "Derived core length mismatch: expected=" + expectedLength + " actual=" + fileLength);
        }
        if (!profile.offsetsFitIn(fileLength)) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                    "Profile offsets out of bounds in derived core");
        }

        ElfLayout elf;
        try (RandomAccessFile raf = new RandomAccessFile(candidate, "r")) {
            elf = parseAndValidateElfTail(raf, fileLength);
            long expectedAddr = elf.va + at - elf.off;
            long ptr1 = readLongLE(raf, profile.ptr1Offset);
            long ptr2 = readLongLE(raf, profile.ptr2Offset);
            long len = readLongLE(raf, profile.lenOffset);
            if (ptr1 != expectedAddr || ptr2 != expectedAddr) {
                throw new DerivedCoreManager.DerivedCoreException(
                        DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                        "Derived pointer mismatch: expected=" + expectedAddr
                                + " ptr1=" + ptr1 + " ptr2=" + ptr2);
            }
            if (len != expectedTemplateBytes.length) {
                throw new DerivedCoreManager.DerivedCoreException(
                        DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                        "Derived template length mismatch: expected="
                                + expectedTemplateBytes.length + " actual=" + len);
            }
            byte[] actualHash16 = new byte[16];
            raf.seek(profile.hash16Offset);
            raf.readFully(actualHash16);
            byte[] expectedHash16 = templateHash16(expectedTemplateBytes);
            if (!Arrays.equals(actualHash16, expectedHash16)) {
                throw new DerivedCoreManager.DerivedCoreException(
                        DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                        "Derived template hash16 mismatch");
            }
            byte[] actualTemplateBytes = new byte[expectedTemplateBytes.length];
            raf.seek(at);
            raf.readFully(actualTemplateBytes);
            if (!Arrays.equals(expectedTemplateBytes, actualTemplateBytes)) {
                throw new DerivedCoreManager.DerivedCoreException(
                        DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                        "Derived template payload bytes mismatch");
            }
            String templateText = new String(actualTemplateBytes, StandardCharsets.UTF_8);
            if (!templateText.startsWith("<antigravity_identity>\n")
                    || !templateText.contains("</antigravity_identity>\n")
                    || !templateText.contains("<system_boundaries>")
                    || !templateText.contains(profile.requiredMarker)) {
                throw new DerivedCoreManager.DerivedCoreException(
                        DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                        "Derived template missing required identity/boundary markers");
            }
        }

        final String actualSha256;
        try {
            actualSha256 = Sha256.of(candidate);
        } catch (Exception e) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                    "Cannot hash derived core: " + e.getMessage(), e);
        }
        if (expectedOutputSha256 != null && !expectedOutputSha256.equalsIgnoreCase(actualSha256)) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_DERIVED_VALIDATION_FAILED,
                    "Derived core SHA-256 mismatch (expected=" + expectedOutputSha256
                            + " actual=" + actualSha256 + ")");
        }
        return new DerivedValidationResult(elf, actualSha256.toLowerCase(Locale.US), fileLength);
    }

    public static byte[] templateHash16(byte[] templateBytes) throws IOException {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            md.update((byte) 1);
            byte[] full = md.digest(templateBytes);
            return Arrays.copyOf(full, 16);
        } catch (Exception e) {
            throw new IOException("SHA-256 unavailable", e);
        }
    }

    public static long readLongLE(RandomAccessFile raf, long offset) throws IOException {
        byte[] buf = new byte[8];
        raf.seek(offset);
        raf.readFully(buf);
        return ByteBuffer.wrap(buf).order(ByteOrder.LITTLE_ENDIAN).getLong(0);
    }

    public static void writeLongLE(RandomAccessFile raf, long offset, long value) throws IOException {
        byte[] buf = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putLong(value).array();
        raf.seek(offset);
        raf.write(buf);
    }

    public static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }
}
