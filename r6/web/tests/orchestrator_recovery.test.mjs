import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import http from 'node:http';
import {once} from 'node:events';
import fs from 'node:fs';
import vm from 'node:vm';
const require=createRequire(import.meta.url);
const api=require('../src/patches/web_optimizations/task_store.js');
const step=(status,extra={})=>({stepIndex:0,type:21,status,...extra});
const send=(store,s)=>store.ingest({type:'agent_state_update',cascadeId:'local',payload:{status:2,steps:[s]}});

test('waiting duration comes from native transitions and permission reason requires explicit interaction',()=>{
 const summary=api.summarizeStep({status:9,requestedInteraction:{permission:{}},metadata:{internalMetadata:{statusTransitions:[
 {updatedStatus:9,timestamp:1000},{updatedStatus:2,timestamp:2500}
 ]}}});
 assert.equal(summary.waitMs,1500);assert.equal(summary.waitReason,'permission');
 assert.equal(api.summarizeStep({status:9}).waitReason,'');
 assert.equal(api.summarizeStep({status:3,completedInteractions:[{request:{permission:{}}}]}).waitReason,'');
});

test('shipped native subscription loop rehydrates same conversation after interruption without invoking a generation API',async()=>{
 const source=fs.readFileSync(new URL('../generated/main.js',import.meta.url),'utf8');
 const start=source.indexOf('async function pda('),end=source.indexOf(';var Sf=',start);
 assert.ok(start>=0&&end>start);
 const store=api.createTaskStore(),controller=new AbortController(),requests=[];
 const ctx={window:{__agyTaskStore:store},console:{error(){}},e:x=>x,Gf:()=>({}),Rf:()=>String(requests.length),
  kc:(_schema,x)=>x,Ef:{StreamAgentStateUpdatesRequestSchema:{},ClientTrajectoryVerbosity:{PROD_UI:1}},
  Qf(){},hda:(_old,update)=>update,lda:()=>1,mda:async()=>{},oda:()=>false,nda:()=>undefined,kda:new Set()};
 vm.runInNewContext(source.slice(start,end)+';globalThis.run=pda',ctx);
 let streams=0;
 const stream=async function*(request){requests.push(request);streams++;
   if(streams===1){yield {update:{status:2,trajectorySlice:{stepsInSlice:[step(9)],stepsSlice:{start:0,end:1}}}};throw Error('transport interrupted');}
   yield {update:{status:1,trajectorySlice:{stepsInSlice:[step(3,{runCommand:{exitCode:0,output:'verified'}})]}}};
 };
 await ctx.run(stream,'same-task',()=>{},controller,{onDidUpdate:state=>{if(state.status===1)controller.abort();}});
 assert.equal(streams,2);assert.ok(requests.every(x=>x.conversationId==='same-task'));
 assert.equal(requests[1].initialStepsPageBounds.end,1);
 assert.equal(store.getTask('same-task').steps[0].exitCode,0);
 assert.equal(store.getTask('same-task').transport,'disconnected');
});

test('live waiting transitions, historical frames and partial results preserve authoritative evidence',async()=>{
 const store=api.createTaskStore();
 send(store,step(2,{updatedAt:100,runCommand:{commandLine:'check'}}));
 send(store,step(9,{updatedAt:200}));
 assert.equal(store.getTask('local').steps[0].status,'WAITING');
 send(store,step(2,{updatedAt:300}));
 send(store,step(9,{updatedAt:200}));
 assert.equal(store.getTask('local').steps[0].status,'RUNNING');
 send(store,step(3,{updatedAt:400,runCommand:{exitCode:7,output:'assertion failed'}}));
 send(store,step(3,{updatedAt:500}));
 const s=store.getTask('local').steps[0];
 assert.equal(s.exitCode,7);
 assert.match((await store.expandStep('local',0)).detailText,/assertion failed/);
 store.onStreamState('local','disconnected');
 store.ingestSnapshot('local',null,{status:2,stepsInSlice:[step(2)]},true);
 assert.equal(store.getTask('local').transport,'disconnected');
 assert.equal(store.getTask('local').steps[0].exitCode,7);
});

test('late detail loads cannot overwrite a completed tool; reopening reads fresh output',async()=>{
 const store=api.createTaskStore();let release;
 store.ingest({type:'agent_state_update',cascadeId:'local',payload:{steps:[step(2)]},detailLoaderFactory:()=>()=>new Promise(r=>release=r)});
 const old=store.expandStep('local',0);
 send(store,step(3,{runCommand:{exitCode:0,output:'new output'}}));
 release('stale output');await old;
 const current=await store.expandStep('local',0);
 assert.match(current.detailText,/new output/);assert.doesNotMatch(current.detailText,/stale/);
});

test('actual child continues across dropped HTTP subscription without duplicate tool execution',async()=>{
 let starts=0,body='',done=false,exitCode=null;
 const child=spawn(process.execPath,['-e',"process.stdout.write('START\\n');setTimeout(()=>{process.stdout.write('ALL_CHECKS_PASSED\\n')},180)"]);
 starts++;child.stdout.on('data',x=>body+=x);
 const finished=once(child,'close').then(([code])=>{done=true;exitCode=code});
 const server=http.createServer((req,res)=>{
   res.writeHead(200,{'content-type':'application/json'});
   res.end(JSON.stringify({status:done?3:2,runCommand:{commandLine:'node local-check',exitCodeUnknown:!done,...(done?{exitCode}:{}),output:body}}));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url=`http://127.0.0.1:${server.address().port}`;
 try{
   let store=api.createTaskStore();send(store,step(2,await(await fetch(url)).json()));
   store.onStreamState('local','disconnected');
   // Recreate the subscriber, retaining the same native task rather than starting a tool.
   store=api.createTaskStore();await finished;
   const result=await(await fetch(url)).json();send(store,step(result.status,result));
   assert.equal(starts,1);assert.equal(exitCode,0);
   assert.match((await store.expandStep('local',0)).detailText,/ALL_CHECKS_PASSED/);
   assert.equal(store.getTask('local').steps[0].exitCode,0);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));if(!done)child.kill();}
});

test('real failed assertion remains nonzero and is not a successful validation',async()=>{
 const child=spawn(process.execPath,['-e',"require('node:assert/strict').equal(1,2)"]);
 let stderr='';child.stderr.on('data',x=>stderr+=x);
 const [code]=await once(child,'close');
 assert.notEqual(code,0);assert.match(stderr,/AssertionError/);
 const store=api.createTaskStore();send(store,step(3,{runCommand:{exitCode:code,output:stderr}}));
 assert.equal(store.getTask('local').steps[0].exitCode,code);
 send(store,step(3,{runCommand:{commandLine:'node test.js || true',exitCode:0}}));
 assert.equal(store.getTask('local').steps[0].masksFailure,true);
});
