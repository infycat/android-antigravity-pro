package com.agy.core;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Structured, secret-free startup and core derivation diagnostic snapshot.
 */
public final class StartupDiagnostic {

    private StartupStage stage = StartupStage.ASSETS_VERIFYING;
    private long stageEnteredAtMs = System.currentTimeMillis();
    private final Map<String, Long> stageTimingsMs = new LinkedHashMap<>();

    private String errorCode = null;
    private String detail = null;
    private String exitClassification = null;

    private String coreVersion = null;
    private String baseCoreSha256 = null;
    private String derivedCoreSha256 = null;
    private String patchProfile = null;
    private String cacheKey = null;
    private Boolean cacheHit = null;
    private Long bytesWritten = null;
    private long derivedDurationMs = 0L;

    private String compatMode = null;
    private Boolean qemuRunnerVerified = null;
    private String webviewLayerType = null;

    public synchronized void reset(StartupStage initialStage) {
        this.stage = initialStage == null ? StartupStage.ASSETS_VERIFYING : initialStage;
        this.stageEnteredAtMs = System.currentTimeMillis();
        this.stageTimingsMs.clear();
        this.errorCode = null;
        this.detail = null;
        this.exitClassification = null;
    }

    public synchronized void enterStage(StartupStage nextStage) {
        if (nextStage == null) {
            return;
        }
        long now = System.currentTimeMillis();
        if (this.stage != null && this.stage != nextStage && this.stage != StartupStage.FAILED) {
            long elapsed = Math.max(0L, now - this.stageEnteredAtMs);
            Long prev = this.stageTimingsMs.get(this.stage.name());
            this.stageTimingsMs.put(this.stage.name(), (prev == null ? 0L : prev) + elapsed);
        }
        if (this.stage != nextStage) {
            this.stage = nextStage;
            this.stageEnteredAtMs = now;
        }
    }

    public synchronized void markFailed(String errorCode, String detail) {
        long now = System.currentTimeMillis();
        if (this.stage != null && this.stage != StartupStage.FAILED) {
            long elapsed = Math.max(0L, now - this.stageEnteredAtMs);
            Long prev = this.stageTimingsMs.get(this.stage.name());
            this.stageTimingsMs.put(this.stage.name(), (prev == null ? 0L : prev) + elapsed);
        }
        this.stage = StartupStage.FAILED;
        this.stageEnteredAtMs = now;
        this.errorCode = errorCode;
        this.detail = detail;
    }

    public synchronized void recordDerivedCore(
            String coreVersion,
            String baseCoreSha256,
            String derivedCoreSha256,
            String patchProfile,
            String cacheKey,
            boolean cacheHit,
            long bytesWritten,
            long durationMs) {
        this.coreVersion = coreVersion;
        this.baseCoreSha256 = baseCoreSha256;
        this.derivedCoreSha256 = derivedCoreSha256;
        this.patchProfile = patchProfile;
        this.cacheKey = cacheKey;
        this.cacheHit = Boolean.valueOf(cacheHit);
        this.bytesWritten = Long.valueOf(bytesWritten);
        this.derivedDurationMs = durationMs;
    }

    public synchronized void recordCompat(
            String compatMode,
            Boolean qemuRunnerVerified,
            String webviewLayerType) {
        this.compatMode = compatMode;
        this.qemuRunnerVerified = qemuRunnerVerified;
        this.webviewLayerType = webviewLayerType;
    }

    public synchronized void setCoreVersion(String coreVersion) {
        this.coreVersion = coreVersion;
    }

    public synchronized void setBaseCoreSha256(String baseCoreSha256) {
        this.baseCoreSha256 = baseCoreSha256;
    }

    public synchronized void setPatchProfile(String patchProfile) {
        this.patchProfile = patchProfile;
    }

    public synchronized void setExitClassification(String exitClassification) {
        this.exitClassification = exitClassification;
    }

    public synchronized StartupStage getStage() {
        return stage;
    }

    public synchronized String getErrorCode() {
        return errorCode;
    }

    public synchronized String getDetail() {
        return detail;
    }

    public synchronized String getExitClassification() {
        return exitClassification;
    }

    public synchronized Map<String, Long> getStageTimingsMs() {
        return Collections.unmodifiableMap(new LinkedHashMap<>(stageTimingsMs));
    }

    public synchronized String getCoreVersion() {
        return coreVersion;
    }

    public synchronized String getBaseCoreSha256() {
        return baseCoreSha256;
    }

    public synchronized String getDerivedCoreSha256() {
        return derivedCoreSha256;
    }

    public synchronized String getPatchProfile() {
        return patchProfile;
    }

    public synchronized String getCacheKey() {
        return cacheKey;
    }

    public synchronized Boolean getCacheHit() {
        return cacheHit;
    }

    public synchronized Long getBytesWritten() {
        return bytesWritten;
    }

    public synchronized long getDerivedDurationMs() {
        return derivedDurationMs;
    }

    public synchronized String getCompatMode() {
        return compatMode;
    }

    public synchronized Boolean getQemuRunnerVerified() {
        return qemuRunnerVerified;
    }

    public synchronized String getWebviewLayerType() {
        return webviewLayerType;
    }

    public synchronized String formatTimingsSummary() {
        if (stageTimingsMs.isEmpty()) {
            return "none";
        }
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, Long> entry : stageTimingsMs.entrySet()) {
            if (sb.length() > 0) {
                sb.append(", ");
            }
            sb.append(entry.getKey()).append('=').append(entry.getValue()).append("ms");
        }
        return sb.toString();
    }
}
