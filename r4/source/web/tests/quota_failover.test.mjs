import {createRequire} from 'node:module';const require=createRequire(import.meta.url);
const {test}=require('node:test'),assert=require('node:assert/strict');
const {family,score,choose,create}=require('../src/patches/web_optimizations/quota_failover.js');
const now=1800000000000;
const account=(id,q={gemini5h:40,geminiWeekly:60,claude5h:30,claudeWeekly:50,updatedAt:now})=>({id,expiryMs:now+3600000,quota:q});
function fixture(){
 let saved={ok:true,enabled:true,pending:{},activeAccountId:'a',accounts:[{...account('a'),isActive:true},account('b'),account('c')]},calls=[],retry=0,tasks=[];
 const env={now:()=>now,tasks:()=>tasks,call:async(method,p)=>{
  calls.push({method,p});if(method==='switchAccount'){saved.activeAccountId=p.id;saved.accounts=saved.accounts.map(a=>({...a,isActive:a.id===p.id}));return {ok:true,reloaded:true};}
  if(p.action==='set'){saved.enabled=p.enabled;saved.pending={};}
  if(p.action==='prepare'){saved.pending={...p,status:'switching',nonce:'nonce',tried:[p.source,p.target]};}
  if(p.action==='claim'){assert.equal(saved.pending.status,'switching');assert.equal(saved.activeAccountId,saved.pending.target);saved.pending.status='claimed';}
  if(p.action==='stop')saved.pending.status='stopped';
  return structuredClone(saved);
 }};
 const b={kind:'longTermQuotaExceeded',cascadeId:'cid',step:12,modelId:'gemini-neon-high',families:['gemini'],modelAvailable:true,quotaPositive:true,retry:async()=>{retry++;}};
 return {env,b,calls,get saved(){return saved},get retry(){return retry},set tasks(x){tasks=x}};
}
test('only known positive, recent both-window quota and valid existing token is eligible',()=>{
 assert.equal(score(account('b'),['gemini'],now),40);
 for(const change of [{isActive:true},{isExpired:true},{expiryMs:now},{quota:null},{quota:{gemini5h:100,updatedAt:now}},{quota:{gemini5h:0,geminiWeekly:100,updatedAt:now}},{quota:{gemini5h:100,geminiWeekly:100,updatedAt:now-900001}},{quota:{gemini5h:100,geminiWeekly:100,updatedAt:now+1}}])assert.equal(score({...account('b'),...change},['gemini'],now),0);
 assert.equal(choose([account('b'),account('c')],['gemini'],['b'],now).id,'c');
 assert.equal(score(account('b',{gemini5h:20,geminiWeekly:40,claude5h:0,claudeWeekly:100,updatedAt:now}),['gemini','claude'],now),0);
});
test('native families match quota pools, unknown excluded',()=>{assert.equal(family('Gemini 4 Neon'),'gemini');assert.equal(family('GPT OSS'),'claude');assert.equal(family('unknown'),null);});
test('durable reload handoff retries same cascade once with no original prompt replay',async()=>{
 const f=fixture(),first=create(f.env);await first.init();first.observe(f.b);await new Promise(r=>setImmediate(r));
 assert.equal(f.calls.filter(x=>x.method==='switchAccount').length,1);assert.equal(f.retry,0);
 const after=create(f.env);await after.init();after.observe(f.b);await new Promise(r=>setImmediate(r));await after.tick();await after.tick();
 assert.equal(f.retry,1);assert.equal(f.saved.pending.status,'claimed');
 const again=create(f.env);await again.init();again.observe(f.b);await new Promise(r=>setImmediate(r));assert.equal(f.retry,1);
 assert.ok(!JSON.stringify(f.saved.pending).includes('items'));assert.ok(!JSON.stringify(f.saved.pending).includes('token'));
});
for(const kind of ['unauthenticated','verificationRequired','tosViolation','generic','retryable','insufficientCredits',undefined])test('no account rotation for '+kind,async()=>{
 const f=fixture(),a=create(f.env);await a.init();a.observe({...f.b,kind});await new Promise(r=>setImmediate(r));assert.equal(f.calls.filter(x=>x.method==='switchAccount').length,0);
});
test('no candidate or other active task stops before mutation',async()=>{
 for(const blocked of ['quota','task','disabled','model']){const f=fixture();if(blocked==='quota')f.saved.accounts.forEach(a=>a.quota=null);if(blocked==='task')f.tasks=[{runStatus:'RUNNING'}];if(blocked==='disabled')f.saved.enabled=false;const a=create(f.env);await a.init();a.observe({...f.b,modelSupported:blocked!=='model'});await new Promise(r=>setImmediate(r));assert.equal(f.calls.filter(x=>x.method==='switchAccount').length,0);}
});
test('post-restart model mismatch never invokes retry',async()=>{
 const f=fixture(),a=create(f.env);await a.init();a.observe(f.b);await new Promise(r=>setImmediate(r));const b=create(f.env);await b.init();b.observe({...f.b,modelId:'other'});await new Promise(r=>setImmediate(r));assert.equal(f.retry,0);assert.equal(f.saved.pending.status,'stopped');
});
test('uncertain retry is committed first and never repeated',async()=>{
 const f=fixture(),a=create(f.env);await a.init();a.observe(f.b);await new Promise(r=>setImmediate(r));const b=create(f.env);await b.init();let attempts=0;b.observe({...f.b,retry:async()=>{attempts++;throw Error('uncertain transport');}});await new Promise(r=>setImmediate(r));await b.tick();assert.equal(attempts,1);assert.equal(f.saved.pending.status,'claimed');
});
test('disabling during in-flight discovery prevents prepare/switch',async()=>{
 const f=fixture();let release;const original=f.env.call;f.env.call=async(m,p)=>{if(p.action==='get'&&release===undefined){release=null;return original(m,p);}if(p.action==='get')return new Promise(r=>{release=()=>original(m,p).then(r)});return original(m,p)};
 const a=create(f.env);await a.init();a.observe(f.b);await a.setEnabled(false);release();await new Promise(r=>setImmediate(r));assert.equal(a.getState().enabled,false);assert.equal(f.calls.filter(x=>x.method==='switchAccount').length,0);
});

test('quota-disabled source can hand off; target must become usable before resume',async()=>{const f=fixture(),a=create(f.env);await a.init();a.observe({...f.b,modelAvailable:false,quotaPositive:false});await new Promise(r=>setImmediate(r));assert.equal(f.calls.filter(x=>x.method==='switchAccount').length,1);const b=create(f.env);await b.init();b.observe({...f.b,quotaPositive:false});await new Promise(r=>setImmediate(r));assert.equal(f.retry,0);assert.equal(f.saved.pending.status,'stopped');});