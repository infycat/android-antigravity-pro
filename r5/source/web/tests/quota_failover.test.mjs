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
test('quota failover UI follows locale changes without account or toggle writes',async()=>{
const fs=require('node:fs'),vm=require('node:vm');
const source=new URL('../src/patches/web_optimizations/quota_failover.js',import.meta.url);let language='en',renders=0,cleanups=[],listeners=new Map(),calls=[];
const E={createElement:(type,props,...children)=>({type,props:props||{},children}),useState:()=>[0,()=>renders++],useEffect:fn=>{cleanups.push(fn());}};
const root={document:{},__agI18n:{t:(en,zh)=>language==='en'?en:zh},__agyAccountSwitcher:{callNative:async(method,payload)=>{calls.push({method,payload});return {ok:true,enabled:true,pending:{},activeAccountId:'SYNTHETIC',accounts:[]};}},setInterval:()=>1,addEventListener:(name,fn)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},removeEventListener:(name,fn)=>listeners.get(name)?.delete(fn)};
vm.runInNewContext(fs.readFileSync(source,'utf8'),{window:root,globalThis:root,Date,Set,Number,module:{exports:{}}},{filename:String(source)});
await new Promise(resolve=>setImmediate(resolve));assert.equal(root.__agyQuotaFailover.getState().ready,true,'fixture native state initialized');
const Component=root.__agyQuotaFailover.renderSetting(E).type;
function tree(){cleanups=[];const value=Component();for(const f of cleanups)if(f)f();return value;}
function flatten(t){return [t,...t.children.flat(Infinity).filter(x=>x&&typeof x==='object').flatMap(flatten)];}
function text(t){return t.children.flat(Infinity).map(x=>typeof x==='object'?text(x):x||'').join('');}
const state=root.__agyQuotaFailover.getState(),messages=JSON.parse(fs.readFileSync(source,'utf8').match(/var messages=(\{[^\n]*\});/)[1]);
let cases=0;
for(const lang of ['en','zh-Hant']){language=lang;for(const [key,pair]of Object.entries(messages)){state.message=key;const t=tree(),nodes=flatten(t),status=nodes.find(n=>n.props.role==='status'),toggle=nodes.find(n=>n.props.role==='switch');assert.equal(text(status),pair[lang==='en'?0:1],key+' status language');assert.equal(/[\u3400-\u9fff]/.test(text(status)),lang!=='en',key+' must use selected locale');assert.equal(toggle.props['aria-label'],lang==='en'?'Auto-switch accounts and resume on quota exhaustion':'額度不足自動切換帳戶並續跑');assert.equal(toggle.props['aria-checked'],true);assert.equal(toggle.props.disabled,false);cases++;}}
language='en';state.message='UNKNOWN';assert.equal(text(flatten(tree()).find(n=>n.props.role==='status')),messages.idle[0]);cases++;
cleanups=[];Component();const before=renders;language='zh-Hant';for(const f of listeners.get('ag-i18n-change')||[])f();assert.equal(renders,before+1,'language event re-renders mounted component');for(const f of cleanups)if(f)f();assert.equal(listeners.get('ag-i18n-change')?.size||0,0,'locale listener removed on unmount');
assert(calls.every(c=>c.method==='quotaFailover'&&c.payload.action==='get'),'UI locale checks must not switch accounts or change enabled state');
console.log(JSON.stringify({cases,eventRerender:true,listenerCleanup:true,enabledPreserved:true,onlySyntheticReadCalls:true,status:'PASS_QUOTA_FAILOVER_LOCALIZATION'}));

});
