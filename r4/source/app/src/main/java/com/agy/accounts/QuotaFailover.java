package com.agy.accounts;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONObject;

/** Durable, non-secret, at-most-once handoff. Never stores messages or credentials. */
public final class QuotaFailover {
    private final SharedPreferences prefs;
    private final AccountVault vault;
    public QuotaFailover(Context context, AccountVault vault) {
        this.prefs = context.getSharedPreferences("agy_quota_failover_v1", Context.MODE_PRIVATE);
        this.vault = vault;
    }
    private JSONObject pending() throws Exception {
        return new JSONObject(prefs.getString("pending", "{}"));
    }
    private void save(JSONObject p) throws Exception {
        if (!prefs.edit().putString("pending", p.toString()).commit()) throw new Exception("WRITE_FAILED");
    }
    private static String id(JSONObject p, String key) throws Exception {
        String s = p.optString(key, "");
        if (!s.matches("[A-Za-z0-9._:@/-]{1,160}")) throw new Exception("INVALID_ID");
        return s;
    }
    public static boolean quotaAvailable(AccountVault.QuotaInfo q, String families, long now) {
        if (q == null || q.updatedAt > now || now-q.updatedAt > 900000L) return false;
        if (!families.matches("gemini|claude|gemini,claude")) return false;
        if (families.contains("gemini") && !positive(q.gemini5h, q.geminiWeekly)) return false;
        if (families.contains("claude") && !positive(q.claude5h, q.claudeWeekly)) return false;
        return true;
    }
    private static boolean positive(Double a, Double b) {
        return a != null && b != null && a > 0 && b > 0 && a <= 100 && b <= 100;
    }
    public synchronized JSONObject command(JSONObject req) throws Exception {
        String action = req.optString("action", "get");
        JSONObject p = pending();
        long now = System.currentTimeMillis();
        if (action.equals("set")) {
            if (!prefs.edit().putBoolean("enabled", req.optBoolean("enabled", false))
                    .remove("pending").commit()) throw new Exception("WRITE_FAILED");
            p = new JSONObject();
        } else if (action.equals("prepare")) {
            if (!prefs.getBoolean("enabled", false)) throw new Exception("DISABLED");
            String source = id(req,"source"), target = id(req,"target"), cascade = id(req,"cascadeId");
            String model = id(req,"modelId"), family = req.optString("families", "");
            int step = req.optInt("step", -1);
            if (step < 0 || step > 1000000 || source.equals(target) || !vault.isActiveAccount(source)) throw new Exception("STALE_SOURCE");
            JSONArray tried = new JSONArray();
            if (cascade.equals(p.optString("cascadeId"))) {
                if (step == p.optInt("step", -1) || "switching".equals(p.optString("status"))) throw new Exception("DUPLICATE_HANDOFF");
                JSONArray old = p.optJSONArray("tried");
                if (old != null) for (int i=0;i<old.length();i++) tried.put(old.getString(i));
            }
            for (int i=0;i<tried.length();i++) if (target.equals(tried.getString(i))) throw new Exception("ACCOUNT_ALREADY_TRIED");
            if (tried.length() >= 3) throw new Exception("ATTEMPTS_EXHAUSTED");
            AccountVault.AccountRecord rec = vault.getAccountById(target);
            if (rec == null || rec.expiryMs < now+900000L || !quotaAvailable(rec.quota,family,now)) throw new Exception("TARGET_NOT_ELIGIBLE");
            boolean sourceSeen=false;
            for(int i=0;i<tried.length();i++) if(source.equals(tried.getString(i))) sourceSeen=true;
            if(!sourceSeen) tried.put(source);
            tried.put(target);
            p = new JSONObject().put("status","switching").put("source",source).put("target",target)
                    .put("cascadeId",cascade).put("modelId",model).put("families",family)
                    .put("step",step).put("createdAt",now).put("deadline",now+300000L)
                    .put("nonce",java.util.UUID.randomUUID().toString()).put("tried",tried);
            save(p);
        } else if (action.equals("claim")) {
            if (!prefs.getBoolean("enabled",false) || !"switching".equals(p.optString("status"))
                    || now > p.optLong("deadline",0) || !vault.isActiveAccount(p.optString("target"))
                    || !id(req,"cascadeId").equals(p.optString("cascadeId"))
                    || !id(req,"modelId").equals(p.optString("modelId"))
                    || req.optInt("step",-1)!=p.optInt("step",-2)) throw new Exception("RESUME_NOT_CLAIMABLE");
            p.put("status","claimed"); save(p); // Commit BEFORE model invocation; ambiguous failures never auto-replay.
        } else if (action.equals("stop")) {
            p.put("status","stopped");save(p);
        } else if (!action.equals("get")) throw new Exception("INVALID_ACTION");
        if ("switching".equals(p.optString("status")) && now > p.optLong("deadline",0)) {
            p.put("status","expired");save(p);
        }
        return new JSONObject().put("ok",true).put("enabled",prefs.getBoolean("enabled",false))
                .put("pending",p).put("activeAccountId",vault.getActiveAccountId())
                .put("accounts",vault.buildAccountsSummaryArray());
    }
    public synchronized boolean permitsSwitch(String nonce, String target) throws Exception {
        JSONObject p = pending();long now=System.currentTimeMillis();
        AccountVault.AccountRecord rec=vault.getAccountById(target);
        return prefs.getBoolean("enabled",false) && "switching".equals(p.optString("status"))
                && nonce.equals(p.optString("nonce")) && target.equals(p.optString("target"))
                && vault.isActiveAccount(p.optString("source")) && now<=p.optLong("deadline",0)
                && rec!=null && rec.expiryMs>=now+900000L && quotaAvailable(rec.quota,p.optString("families"),now);
    }
}
