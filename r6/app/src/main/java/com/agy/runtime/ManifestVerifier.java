package com.agy.runtime;

import android.content.Context;

import com.agy.util.IoUtil;
import com.agy.util.Sha256;

import org.json.JSONObject;

import java.io.File;
import java.io.InputStream;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/** Verifies every runtime file against assets/runtime/manifest.json (fail-closed). */
public final class ManifestVerifier {

    public static final String OK = "OK";
    public static final String ERR_MANIFEST_UNREADABLE = "ERR_MANIFEST_UNREADABLE";
    public static final String ERR_MISSING_FILE = "ERR_MISSING_FILE";
    public static final String ERR_EMPTY_FILE = "ERR_EMPTY_FILE";
    public static final String ERR_SIZE_MISMATCH = "ERR_SIZE_MISMATCH";
    public static final String ERR_HASH_MISMATCH = "ERR_HASH_MISMATCH";

    public static final class VerificationResult {
        public final boolean ok;
        public final String errorCode;
        public final String message;

        public VerificationResult(boolean ok, String errorCode, String message) {
            this.ok = ok;
            this.errorCode = errorCode;
            this.message = message;
        }

        public static VerificationResult success() {
            return new VerificationResult(true, OK, null);
        }

        public static VerificationResult fail(String errorCode, String message) {
            return new VerificationResult(false, errorCode, message);
        }
    }

    private ManifestVerifier() {
    }

    /** Returns null on success, or a human-readable reason on the first failure. */
    public static String verifyError(Context appContext, File runtimeDir) {
        VerificationResult res = verifyRuntime(appContext, runtimeDir);
        return res.ok ? null : res.message;
    }

    public static VerificationResult verifyRuntime(Context appContext, File runtimeDir) {
        if (appContext == null) {
            return VerificationResult.fail(ERR_MANIFEST_UNREADABLE, "manifest unreadable: null context");
        }
        try (InputStream raw = appContext.getAssets().open(RuntimePaths.MANIFEST_ASSET)) {
            return verifyRuntime(raw, runtimeDir);
        } catch (Exception e) {
            return VerificationResult.fail(ERR_MANIFEST_UNREADABLE,
                    "manifest unreadable: " + e.getMessage());
        }
    }

    public static VerificationResult verifyRuntime(InputStream manifestStream, File runtimeDir) {
        try {
            Map<String, String> hashes = readManifestHashes(manifestStream);
            for (Map.Entry<String, String> entry : hashes.entrySet()) {
                String relative = entry.getKey();
                if (relative.endsWith("manifest.json")) {
                    continue;
                }
                String expected = entry.getValue();
                File target = new File(runtimeDir, relative);
                if (expected == null || expected.isEmpty() || !target.isFile()) {
                    return VerificationResult.fail(ERR_MISSING_FILE,
                            "missing runtime file: " + relative);
                }
                if (target.length() <= 0L) {
                    return VerificationResult.fail(ERR_EMPTY_FILE,
                            "empty runtime file: " + relative);
                }
                String actual = Sha256.of(target);
                if (!expected.equalsIgnoreCase(actual)) {
                    return VerificationResult.fail(ERR_HASH_MISMATCH,
                            "hash mismatch for " + relative
                                    + " (expected=" + expected + " actual=" + actual + ")");
                }
            }
            return VerificationResult.success();
        } catch (Exception e) {
            return VerificationResult.fail(ERR_MANIFEST_UNREADABLE,
                    "manifest unreadable: " + e.getMessage());
        }
    }

    public static VerificationResult verifyBaseCore(
            File coreFile, String expectedSha256, long expectedSize) {
        if (coreFile == null || !coreFile.isFile()) {
            return VerificationResult.fail(ERR_MISSING_FILE,
                    "missing base core: " + coreFile);
        }
        long actualSize = coreFile.length();
        if (actualSize <= 0L) {
            return VerificationResult.fail(ERR_EMPTY_FILE,
                    "empty base core: " + coreFile.getName());
        }
        if (expectedSize > 0L && actualSize != expectedSize) {
            return VerificationResult.fail(ERR_SIZE_MISMATCH,
                    "size mismatch for " + coreFile.getName()
                            + " (expected=" + expectedSize + " actual=" + actualSize + ")");
        }
        if (expectedSha256 == null || expectedSha256.isEmpty()) {
            return VerificationResult.fail(ERR_HASH_MISMATCH,
                    "missing expected sha256 for " + coreFile.getName());
        }
        try {
            String actual = Sha256.of(coreFile);
            if (!expectedSha256.equalsIgnoreCase(actual)) {
                return VerificationResult.fail(ERR_HASH_MISMATCH,
                        "hash mismatch for " + coreFile.getName()
                                + " (expected=" + expectedSha256 + " actual=" + actual + ")");
            }
            return VerificationResult.success();
        } catch (Exception e) {
            return VerificationResult.fail(ERR_HASH_MISMATCH,
                    "cannot hash " + coreFile.getName() + ": " + e.getMessage());
        }
    }

    public static Map<String, String> readManifestHashes(Context appContext) throws Exception {
        try (InputStream raw = appContext.getAssets().open(RuntimePaths.MANIFEST_ASSET)) {
            return readManifestHashes(raw);
        }
    }

    public static Map<String, String> readManifestHashes(InputStream manifestStream) throws Exception {
        JSONObject root = new JSONObject(IoUtil.readAll(manifestStream, "UTF-8"));
        JSONObject files = root.optJSONObject("files");
        if (files == null) {
            files = root; // accept a flat {path: sha256} object too
        }
        Map<String, String> result = new LinkedHashMap<>();
        Iterator<String> keys = files.keys();
        while (keys.hasNext()) {
            String relative = keys.next();
            String expected = files.optString(relative, null);
            if (expected != null) {
                result.put(relative, expected.toLowerCase(Locale.US));
            }
        }
        return Collections.unmodifiableMap(result);
    }
}
