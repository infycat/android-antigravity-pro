import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const file=process.env.AGY_FETCH_SOURCE || new URL('../src/core/fetch-rewrite.js',import.meta.url);
const source=fs.readFileSync(file,'utf8');
function make(body,headers={'content-type':'application/json'},override=null){
 const successes=[],anomalies=[];
 const response=override || new Response(body,{status:200,headers});
 const sandbox={Response,Headers,Request,URL,TextDecoder,TextEncoder,Date,Promise,setTimeout,clearTimeout,
  fetch:async()=>response,warn(){},coreBase:()=> 'https://127.0.0.1:45157',appendCsrfQuery:u=>u,ensureCsrf(){},
  __agyNetQuotaHealer:{reportRpcSuccess:e=>successes.push(e),reportRpcAnomaly:e=>anomalies.push(e)}};
 sandbox.global=sandbox;sandbox.window=sandbox;vm.runInNewContext(source,sandbox);
 return {sandbox,response,successes,anomalies};
}
function frame(flags,obj){const bytes=new TextEncoder().encode(JSON.stringify(obj)),out=new Uint8Array(bytes.length+5);out[0]=flags;new DataView(out.buffer).setUint32(1,bytes.length);out.set(bytes,5);return out;}
test('HTTP 200 JSON error does not falsely clear quota failure or consume caller response',async()=>{
 const body=JSON.stringify({error:{code:'permission_denied',message:'SUBSCRIPTION_REQUIRED (#3501)'}});
 const x=make(body);const response=await x.sandbox.fetch('/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary',{method:'POST'});
 assert.equal(await response.text(),body);await new Promise(r=>setTimeout(r,30));
 assert.equal(x.successes.length,0);assert.equal(x.anomalies.length,1);assert.equal(x.anomalies[0].status,403);
});
test('HTTP 200 Connect end-stream error is not success',async()=>{
 const a=frame(0,{}),b=frame(2,{error:{code:'permission_denied',message:'SUBSCRIPTION_REQUIRED'}});
 const bytes=new Uint8Array(a.length+b.length);bytes.set(a);bytes.set(b,a.length);
 const x=make(bytes,{'content-type':'application/connect+json'});
 await x.sandbox.fetch('/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary',{method:'POST'});
 await new Promise(r=>setTimeout(r,30));assert.equal(x.successes.length,0);assert.equal(x.anomalies.length,1);
});
test('successful JSON and completed Connect responses can report recovery',async()=>{
 for(const [body,headers] of [['{}',{'content-type':'application/json'}],[frame(2,{}),{'content-type':'application/connect+json'}]]){
  const x=make(body,headers);await x.sandbox.fetch('/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary',{method:'POST'});
  await new Promise(r=>setTimeout(r,30));assert.equal(x.successes.length,1);assert.equal(x.anomalies.length,0);
 }
});
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
test('incomplete, malformed and unsupported responses never report healthy',async()=>{
 for(const [body,headers] of [[frame(0,{}),{'content-type':'application/connect+json'}],['not-json',{'content-type':'application/json'}],['{}',{'content-type':'application/proto'}]]){
  const x=make(body,headers);const outcome=await x.sandbox.__agyReadQuotaRpcOutcome(x.response);
  assert.equal(outcome.ok,false);assert.equal(outcome.unverified,true);assert.equal(x.successes.length,0);
 }
});
test('oversized and stalled clone reads are bounded',async()=>{
 const x=make('{}');
 const big=new Response(' '.repeat(1024*1024+1),{headers:{'content-type':'application/json'}});
 const outcome=await x.sandbox.__agyReadQuotaRpcOutcome(big,100);
 assert.equal(outcome.unverified,true);assert.match(outcome.reason,/limit/);
 let canceled=false;
 const stalled={ok:true,headers:new Headers({'content-type':'application/json'}),clone(){return {body:{getReader(){return {read:()=>new Promise(()=>{}),cancel(){canceled=true;return Promise.resolve();}}}}};}};
 const timed=await x.sandbox.__agyReadQuotaRpcOutcome(stalled,15);
 assert.equal(timed.unverified,true);assert.match(timed.reason,/timeout/);assert.equal(canceled,true);
});
test('RPC status header rejection is not HTTP success',async()=>{
 const x=make('{}',{'content-type':'application/json','grpc-status':'7'});
 const outcome=await x.sandbox.__agyReadQuotaRpcOutcome(x.response);
 assert.equal(outcome.ok,false);assert.equal(outcome.status,403);
});
test('default healer probe checks JSON error body and stops before L2 refresh',async()=>{
 const previous={window:globalThis.window,fetch:globalThis.fetch,reader:globalThis.__agyReadQuotaRpcOutcome};
 globalThis.window=globalThis;
 const mod=require('../src/patches/web_optimizations/net_quota_healer.js');
 const x=make('{}');globalThis.__agyReadQuotaRpcOutcome=x.sandbox.__agyReadQuotaRpcOutcome;
 const calls=[];
 globalThis.fetch=async url=>{calls.push(url);return new Response(url.includes('RetrieveUserQuotaSummary')?JSON.stringify({error:{code:'permission_denied',message:'SUBSCRIPTION_REQUIRED'}}):'{}',{headers:{'content-type':'application/json'}});};
 try{
  const repairs=[];
  const h=mod.createHealer({enableUi:false,sleepFn:async()=>{},probeAuthStatus:async()=>({}),bridge:{
   diagnose:async()=>({rootCause:'CORE_UNREACHABLE'}),level1:async()=>{repairs.push('L1');return {ok:true};},
   level2:async()=>{repairs.push('L2');return {ok:true};}}});
  const result=await h.reportRpcAnomaly({trigger:'rpc_network_error'});
  assert.equal(result.reason,'entitlement_required');assert.deepEqual(repairs,['L1']);assert.equal(calls.length,2);
 }finally{globalThis.fetch=previous.fetch;globalThis.window=previous.window;globalThis.__agyReadQuotaRpcOutcome=previous.reader;}
});
test('unverified probe halts further repair and reports accurate guidance',async()=>{
 const oldWindow=globalThis.window;globalThis.window=globalThis;
 const mod=require('../src/patches/web_optimizations/net_quota_healer.js');const repairs=[];
 try{
  const h=mod.createHealer({enableUi:false,sleepFn:async()=>{},probeAuthStatus:async()=>({}),
   probeRpc:async()=>({ok:false,unverified:true,reason:'Incomplete Connect response'}),bridge:{
    diagnose:async()=>({rootCause:'CORE_UNREACHABLE'}),level1:async()=>{repairs.push('L1');return {ok:true};},
    level2:async()=>{repairs.push('L2');return {ok:true};}}});
  const r=await h.reportRpcAnomaly({trigger:'rpc_network_error'});
  assert.equal(r.ok,false);assert.deepEqual(repairs,['L1']);
  assert.equal(h.getSnapshot().lastDiagnosis.rootCause,'RPC_RESPONSE_UNVERIFIED');
  assert.match(mod.buildGuidedMessage(h.getSnapshot().lastDiagnosis).body,/incomplete|不完整/);
 }finally{globalThis.window=oldWindow;}
});
test('error snippet reads are bounded in size and time without consuming caller body',async()=>{
 const x=make('{}');assert.equal(typeof x.sandbox.__agyReadRpcErrorSnippet,'function');
 const body='x'.repeat(1024*1024);const response=new Response(body);
 const snippet=await x.sandbox.__agyReadRpcErrorSnippet(response,512,50);
 assert.equal(snippet.length,512);assert.equal(await response.text(),body);
 let canceled=false;
 const stalled={clone(){return {body:{getReader(){return {read:()=>new Promise(()=>{}),cancel(){canceled=true;return Promise.resolve();}}}}};}};
 assert.equal(await x.sandbox.__agyReadRpcErrorSnippet(stalled,512,15),'');assert.equal(canceled,true);
 const mock={clone(){return {text:()=>new Promise(()=>{})};}};
 assert.equal(await x.sandbox.__agyReadRpcErrorSnippet(mock,512,15),'');
});

test('stalled HTTP error body still reports failure within the error-read deadline',async()=>{
 let canceled=false;
 const response={ok:false,status:403,statusText:'Forbidden',clone(){return {
  text:()=>new Promise(()=>{}),body:{getReader(){return {read:()=>new Promise(()=>{}),cancel(){canceled=true;return Promise.resolve();}}}}
 };},text:async()=> 'original-caller-body'};
 const x=make('',{},response);
 const caller=await x.sandbox.fetch('/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary',{method:'POST'});
 assert.equal(await caller.text(),'original-caller-body');
 await new Promise(r=>setTimeout(r,2200));
 assert.equal(x.anomalies.length,1);assert.equal(x.anomalies[0].status,403);assert.equal(canceled,true);
});
