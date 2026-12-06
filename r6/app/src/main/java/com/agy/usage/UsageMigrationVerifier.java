package com.agy.usage;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import java.util.TreeMap;

/**
 * Computes and verifies deterministic parity digests (total event counts,
 * per-day sums, per-model sums, and token breakdown totals) across copy-first
 * migrations and backup restores.
 */
public final class UsageMigrationVerifier {

    private UsageMigrationVerifier() {
    }

    public static final class BucketTotals {
        public int eventCount;
        public long inputTokens;
        public long outputTokens;
        public long cacheReadTokens;
        public long cacheWriteTokens;

        public void add(long in, long out, long cr, long cw) {
            add(1, in, out, cr, cw);
        }

        public void add(int count, long in, long out, long cr, long cw) {
            this.eventCount += count;
            this.inputTokens += in;
            this.outputTokens += out;
            this.cacheReadTokens += cr;
            this.cacheWriteTokens += cw;
        }

        public long grandTotal() {
            return inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;
        }

        public boolean matches(BucketTotals other) {
            if (other == null) return false;
            return eventCount == other.eventCount
                    && inputTokens == other.inputTokens
                    && outputTokens == other.outputTokens
                    && cacheReadTokens == other.cacheReadTokens
                    && cacheWriteTokens == other.cacheWriteTokens;
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("eventCount", eventCount);
                obj.put("inputTokens", inputTokens);
                obj.put("outputTokens", outputTokens);
                obj.put("cacheReadTokens", cacheReadTokens);
                obj.put("cacheWriteTokens", cacheWriteTokens);
                obj.put("grandTotal", grandTotal());
            } catch (JSONException ignored) {
            }
            return obj;
        }

        public static BucketTotals fromJson(JSONObject obj) {
            BucketTotals b = new BucketTotals();
            if (obj == null) {
                return b;
            }
            b.eventCount = obj.has("eventCount") ? obj.optInt("eventCount", 0) : obj.optInt("count", 0);
            b.inputTokens = obj.optLong("inputTokens", obj.optLong("input", 0L));
            b.outputTokens = obj.optLong("outputTokens", obj.optLong("output", 0L));
            b.cacheReadTokens = obj.optLong("cacheReadTokens", obj.optLong("cacheRead", 0L));
            b.cacheWriteTokens = obj.optLong("cacheWriteTokens", obj.optLong("cacheWrite", 0L));
            return b;
        }
    }

    public static final class UsageParityDigest {
        public final int eventCount;
        public final long totalInput;
        public final long totalOutput;
        public final long totalCacheRead;
        public final long totalCacheWrite;
        public final long grandTotal;
        public final Map<String, BucketTotals> byDay;
        public final Map<String, BucketTotals> byModel;

        public UsageParityDigest(int eventCount, long totalInput, long totalOutput,
                                 long totalCacheRead, long totalCacheWrite,
                                 Map<String, BucketTotals> byDay,
                                 Map<String, BucketTotals> byModel) {
            this.eventCount = eventCount;
            this.totalInput = totalInput;
            this.totalOutput = totalOutput;
            this.totalCacheRead = totalCacheRead;
            this.totalCacheWrite = totalCacheWrite;
            this.grandTotal = totalInput + totalOutput + totalCacheRead + totalCacheWrite;
            this.byDay = new TreeMap<String, BucketTotals>(byDay);
            this.byModel = new TreeMap<String, BucketTotals>(byModel);
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("eventCount", eventCount);
                obj.put("totalInput", totalInput);
                obj.put("totalOutput", totalOutput);
                obj.put("totalCacheRead", totalCacheRead);
                obj.put("totalCacheWrite", totalCacheWrite);
                obj.put("grandTotal", grandTotal);

                JSONObject dayObj = new JSONObject();
                for (Map.Entry<String, BucketTotals> e : byDay.entrySet()) {
                    dayObj.put(e.getKey(), e.getValue().toJson());
                }
                obj.put("byDay", dayObj);

                JSONObject modelObj = new JSONObject();
                for (Map.Entry<String, BucketTotals> e : byModel.entrySet()) {
                    modelObj.put(e.getKey(), e.getValue().toJson());
                }
                obj.put("byModel", modelObj);
            } catch (JSONException ignored) {
            }
            return obj;
        }

        public static UsageParityDigest fromJson(JSONObject obj) {
            if (obj == null) {
                return null;
            }
            int eventCount = obj.optInt("eventCount", 0);
            long totalInput = obj.optLong("totalInput", 0L);
            long totalOutput = obj.optLong("totalOutput", 0L);
            long totalCacheRead = obj.optLong("totalCacheRead", 0L);
            long totalCacheWrite = obj.optLong("totalCacheWrite", 0L);

            Map<String, BucketTotals> byDay = new TreeMap<String, BucketTotals>();
            JSONObject dayObj = obj.optJSONObject("byDay");
            if (dayObj != null) {
                Iterator<String> keys = dayObj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    byDay.put(k, BucketTotals.fromJson(dayObj.optJSONObject(k)));
                }
            }

            Map<String, BucketTotals> byModel = new TreeMap<String, BucketTotals>();
            JSONObject modelObj = obj.optJSONObject("byModel");
            if (modelObj != null) {
                Iterator<String> keys = modelObj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    byModel.put(k, BucketTotals.fromJson(modelObj.optJSONObject(k)));
                }
            }

            return new UsageParityDigest(eventCount, totalInput, totalOutput, totalCacheRead, totalCacheWrite, byDay, byModel);
        }
    }

    public static final class ParityCheckResult {
        public final boolean matched;
        public final String mismatchReason;

        public ParityCheckResult(boolean matched, String mismatchReason) {
            this.matched = matched;
            this.mismatchReason = mismatchReason;
        }
    }

    public static UsageParityDigest compute(List<UsageEventContract.UsageEvent> events, String timeZoneId) {
        TimeZone tz = resolveTimeZone(timeZoneId);
        // Deduplicate by eventId in-list so duplicate source items never inflate expected totals
        Map<String, UsageEventContract.UsageEvent> unique = new LinkedHashMap<String, UsageEventContract.UsageEvent>();
        if (events != null) {
            for (UsageEventContract.UsageEvent ev : events) {
                if (ev != null && ev.eventId != null) {
                    unique.put(ev.eventId, ev);
                }
            }
        }

        int count = 0;
        long totalIn = 0L;
        long totalOut = 0L;
        long totalCr = 0L;
        long totalCw = 0L;
        Map<String, BucketTotals> byDay = new TreeMap<String, BucketTotals>();
        Map<String, BucketTotals> byModel = new TreeMap<String, BucketTotals>();

        for (UsageEventContract.UsageEvent ev : unique.values()) {
            count++;
            totalIn += ev.inputTokens;
            totalOut += ev.outputTokens;
            totalCr += ev.cacheReadTokens;
            totalCw += ev.cacheWriteTokens;

            String day = UsageEventContract.dayKey(ev.timestamp, tz);
            BucketTotals dt = byDay.get(day);
            if (dt == null) {
                dt = new BucketTotals();
                byDay.put(day, dt);
            }
            dt.add(ev.inputTokens, ev.outputTokens, ev.cacheReadTokens, ev.cacheWriteTokens);

            String modelKey = canonicalModelDigestKey(ev);
            BucketTotals mt = byModel.get(modelKey);
            if (mt == null) {
                mt = new BucketTotals();
                byModel.put(modelKey, mt);
            }
            mt.add(ev.inputTokens, ev.outputTokens, ev.cacheReadTokens, ev.cacheWriteTokens);
        }

        return new UsageParityDigest(count, totalIn, totalOut, totalCr, totalCw, byDay, byModel);
    }

    public static String canonicalModelDigestKey(UsageEventContract.UsageEvent ev) {
        if (ev == null) {
            return "unknown";
        }
        if (ev.familyId != null && !ev.familyId.isEmpty()) {
            return ev.familyId;
        }
        if (ev.displayName != null && !ev.displayName.isEmpty()) {
            return ev.displayName;
        }
        return "unknown";
    }

    public static ParityCheckResult verifyParity(UsageParityDigest expected, UsageParityDigest actual) {
        if (expected == null || actual == null) {
            return new ParityCheckResult(false, "Null parity digest");
        }
        if (expected.eventCount != actual.eventCount) {
            return new ParityCheckResult(false,
                    "eventCount mismatch: expected=" + expected.eventCount + " actual=" + actual.eventCount);
        }
        if (expected.totalInput != actual.totalInput
                || expected.totalOutput != actual.totalOutput
                || expected.totalCacheRead != actual.totalCacheRead
                || expected.totalCacheWrite != actual.totalCacheWrite
                || expected.grandTotal != actual.grandTotal) {
            return new ParityCheckResult(false,
                    "token totals mismatch: expected=" + expected.grandTotal + " actual=" + actual.grandTotal);
        }
        if (!expected.byDay.keySet().equals(actual.byDay.keySet())) {
            return new ParityCheckResult(false,
                    "day bucket keys mismatch: expected=" + expected.byDay.keySet() + " actual=" + actual.byDay.keySet());
        }
        for (Map.Entry<String, BucketTotals> e : expected.byDay.entrySet()) {
            if (!e.getValue().matches(actual.byDay.get(e.getKey()))) {
                return new ParityCheckResult(false, "day bucket mismatch for " + e.getKey());
            }
        }
        if (!expected.byModel.keySet().equals(actual.byModel.keySet())) {
            return new ParityCheckResult(false,
                    "model bucket keys mismatch: expected=" + expected.byModel.keySet() + " actual=" + actual.byModel.keySet());
        }
        for (Map.Entry<String, BucketTotals> e : expected.byModel.entrySet()) {
            if (!e.getValue().matches(actual.byModel.get(e.getKey()))) {
                return new ParityCheckResult(false, "model bucket mismatch for " + e.getKey());
            }
        }
        return new ParityCheckResult(true, null);
    }

    public static TimeZone resolveTimeZone(String timeZoneId) {
        if (timeZoneId != null && !timeZoneId.trim().isEmpty()) {
            TimeZone tz = TimeZone.getTimeZone(timeZoneId.trim());
            if (tz != null) {
                return tz;
            }
        }
        return TimeZone.getDefault();
    }
}
