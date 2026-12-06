package com.agy.prompts;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Registry of supported base core binaries keyed by exact SHA-256.
 * Fails closed on unknown, standard (unbypassed), or tampered cores.
 */
public final class CoreProfileRegistry {

    public static final String PROFILE_2_35_2_ID = "2.35.2-bypass-go1.28";
    public static final String BASE_CORE_2_35_2_SHA256 =
            "427d898571875366fa5ab061916ed8715ca6f11a511641170d831cd647ee1669";
    public static final long BASE_CORE_2_35_2_SIZE = 216437542L;
    public static final String BASE_CORE_2_35_2_TEMPLATE_HASH16 =
            "bedc3cd46b11b2f518eeb343af132d5b";

    public static final CoreOffsetProfile PROFILE_2_35_2_BYPASS = new CoreOffsetProfile(
            PROFILE_2_35_2_ID,
            BASE_CORE_2_35_2_SHA256,
            BASE_CORE_2_35_2_SIZE,
            0x1ed5f8L,
            0x8b760b8L,
            0x8b760c0L,
            0x8b760c8L,
            BASE_CORE_2_35_2_TEMPLATE_HASH16,
            "<about_me>",
            1);

    public static final CoreProfileRegistry DEFAULT;

    static {
        Map<String, CoreOffsetProfile> map = new LinkedHashMap<>();
        map.put(PROFILE_2_35_2_BYPASS.baseCoreSha256, PROFILE_2_35_2_BYPASS);
        DEFAULT = new CoreProfileRegistry(map);
    }

    private final Map<String, CoreOffsetProfile> profilesBySha256;

    public CoreProfileRegistry(Map<String, CoreOffsetProfile> profiles) {
        Map<String, CoreOffsetProfile> copy = new LinkedHashMap<>();
        if (profiles != null) {
            for (Map.Entry<String, CoreOffsetProfile> entry : profiles.entrySet()) {
                if (entry.getKey() != null && entry.getValue() != null) {
                    copy.put(entry.getKey().toLowerCase(Locale.US), entry.getValue());
                }
            }
        }
        this.profilesBySha256 = Collections.unmodifiableMap(copy);
    }

    public static CoreOffsetProfile lookup(String baseCoreSha256) {
        return DEFAULT.find(baseCoreSha256);
    }

    public static CoreOffsetProfile require(String baseCoreSha256) throws DerivedCoreManager.DerivedCoreException {
        return DEFAULT.requireProfile(baseCoreSha256);
    }

    public CoreOffsetProfile find(String baseCoreSha256) {
        if (baseCoreSha256 == null) {
            return null;
        }
        return profilesBySha256.get(baseCoreSha256.trim().toLowerCase(Locale.US));
    }

    public CoreOffsetProfile requireProfile(String baseCoreSha256) throws DerivedCoreManager.DerivedCoreException {
        CoreOffsetProfile profile = find(baseCoreSha256);
        if (profile == null) {
            throw new DerivedCoreManager.DerivedCoreException(
                    DerivedCoreManager.ERR_UNSUPPORTED_CORE_PROFILE,
                    "Unsupported or unknown base core profile for SHA-256: " + baseCoreSha256);
        }
        return profile;
    }

    public CoreProfileRegistry withAdditionalProfile(CoreOffsetProfile extra) {
        Map<String, CoreOffsetProfile> copy = new LinkedHashMap<>(profilesBySha256);
        copy.put(extra.baseCoreSha256, extra);
        return new CoreProfileRegistry(copy);
    }
}
