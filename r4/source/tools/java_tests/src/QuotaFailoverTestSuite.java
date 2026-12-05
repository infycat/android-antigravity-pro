package com.agy.accounts;
import org.json.*;import android.content.Context;
public class QuotaFailoverTestSuite {
 static int passed=0;static void check(boolean b,String n){if(!b)throw new AssertionError(n);passed++;}
 static void rejects(QuotaFailover f,JSONObject p)throws Exception{boolean rejected=false;try{f.command(p);}catch(Exception e){rejected=true;}check(rejected,"rejected");}
 public static void main(String[] args)throws Exception{
 java.io.File dir=new java.io.File(args[0],"quota-failover");dir.mkdirs();Context c=new Context(dir);AccountVault v=new AccountVault(c,new VaultIntegrationTestSuite.Crypto());QuotaFailover f=new QuotaFailover(c,v);long now=System.currentTimeMillis();
 AccountVault.QuotaInfo q=new AccountVault.QuotaInfo();q.gemini5h=40.0;q.geminiWeekly=60.0;q.claude5h=20.0;q.claudeWeekly=50.0;q.updatedAt=now;
 AccountVault.AccountRecord b=new AccountVault.AccountRecord();b.id="b";b.expiryMs=now+3600000;b.quota=q;AccountVault.AccountRecord a=VaultIntegrationTestSuite.account("a");v.upsertAccount(a,true);b.email="b@example.invalid";b.accessToken="fixture-token-b";v.upsertAccount(b,false);
 check(!f.command(new JSONObject()).optBoolean("enabled"),"default off");
 JSONObject p=new JSONObject().put("action","prepare").put("source","a").put("target","b").put("cascadeId","cid").put("modelId","gemini-neon-high").put("families","gemini").put("step",12);
 rejects(f,p);f.command(new JSONObject().put("action","set").put("enabled",true));
 JSONObject r=f.command(p),pending=r.getJSONObject("pending");String nonce=pending.getString("nonce");
 check(f.permitsSwitch(nonce,"b"),"switch permitted");check(!f.permitsSwitch("wrong","b"),"wrong nonce");rejects(f,p);
 QuotaFailover reloaded=new QuotaFailover(c,v);check(reloaded.command(new JSONObject()).getJSONObject("pending").getString("nonce").equals(nonce),"restart retained");
 JSONObject claim=new JSONObject().put("action","claim").put("cascadeId","cid").put("modelId","gemini-neon-high").put("step",12);rejects(reloaded,claim);
 v.upsertAccount(b,true);rejects(reloaded,new JSONObject(claim.toString()).put("modelId","other"));
 check(reloaded.command(claim).getJSONObject("pending").getString("status").equals("claimed"),"claim committed");rejects(reloaded,claim);check(!reloaded.permitsSwitch(nonce,"b"),"claimed cannot switch again");
 reloaded.command(new JSONObject().put("action","set").put("enabled",false));check(reloaded.command(new JSONObject()).getJSONObject("pending").length()==0,"disable clears handoff");
 check(QuotaFailover.quotaAvailable(q,"gemini,claude",now),"both pools");q.claude5h=0.0;check(!QuotaFailover.quotaAvailable(q,"gemini,claude",now),"zero pool");check(!QuotaFailover.quotaAvailable(q,"unknown",now),"unknown");q.updatedAt=now-900001;check(!QuotaFailover.quotaAvailable(q,"gemini",now),"stale");q.updatedAt=now+1;check(!QuotaFailover.quotaAvailable(q,"gemini",now),"future");
 System.out.println("PASS native durable handoff policy "+passed+" assertions; fake metadata only");
 }}