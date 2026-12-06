package com.agy.prompts;

/**
 * Immutable versioned offset and invariant profile for a specific base core binary.
 */
public final class CoreOffsetProfile {

    public final String id;
    public final String baseCoreSha256;
    public final long expectedBaseSize;
    public final long ptr1Offset;
    public final long ptr2Offset;
    public final long lenOffset;
    public final long hash16Offset;
    public final String expectedOriginalTemplateHash16;
    public final String requiredMarker;
    public final int patchVersion;

    public CoreOffsetProfile(
            String id,
            String baseCoreSha256,
            long expectedBaseSize,
            long ptr1Offset,
            long ptr2Offset,
            long lenOffset,
            long hash16Offset,
            String expectedOriginalTemplateHash16,
            String requiredMarker,
            int patchVersion) {
        if (id == null || id.isEmpty()) {
            throw new IllegalArgumentException("profile id required");
        }
        if (baseCoreSha256 == null || baseCoreSha256.length() != 64) {
            throw new IllegalArgumentException("valid 64-hex baseCoreSha256 required");
        }
        if (expectedBaseSize <= 64) {
            throw new IllegalArgumentException("expectedBaseSize must be > 64");
        }
        if (expectedOriginalTemplateHash16 == null || expectedOriginalTemplateHash16.length() != 32) {
            throw new IllegalArgumentException("valid 32-hex expectedOriginalTemplateHash16 required");
        }
        if (requiredMarker == null || requiredMarker.isEmpty()) {
            throw new IllegalArgumentException("requiredMarker required");
        }
        this.id = id;
        this.baseCoreSha256 = baseCoreSha256.toLowerCase(java.util.Locale.US);
        this.expectedBaseSize = expectedBaseSize;
        this.ptr1Offset = ptr1Offset;
        this.ptr2Offset = ptr2Offset;
        this.lenOffset = lenOffset;
        this.hash16Offset = hash16Offset;
        this.expectedOriginalTemplateHash16 = expectedOriginalTemplateHash16.toLowerCase(java.util.Locale.US);
        this.requiredMarker = requiredMarker;
        this.patchVersion = patchVersion;
    }

    public boolean offsetsFitIn(long fileLength) {
        return ptr1Offset >= 0 && ptr1Offset + 8 <= fileLength
                && ptr2Offset >= 0 && ptr2Offset + 8 <= fileLength
                && lenOffset >= 0 && lenOffset + 8 <= fileLength
                && hash16Offset >= 0 && hash16Offset + 16 <= fileLength;
    }
}
