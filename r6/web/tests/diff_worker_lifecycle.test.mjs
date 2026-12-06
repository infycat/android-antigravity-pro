import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const source=fs.readFileSync(process.env.DIFF_SOURCE||new URL('../src/patches/web_optimizations/workbench_diff_git.js', import.meta.url),'utf8');
function harness(worker=true){const timers=new Map();let id=0,instance;class Worker{constructor(){instance=this;this.terminated=0;}postMessage(msg){this.msg=msg;}terminate(){this.terminated++;}}
const ctx={window:{},module:{exports:{}},setTimeout(fn){timers.set(++id,fn);return id;},clearTimeout(n){timers.delete(n);},console};if(worker)ctx.Worker=Worker;vm.runInNewContext(source,ctx);return {api:ctx.module.exports,timers,get worker(){return instance;}};}
test('real worker timeout resolves an error and terminates owned worker',async()=>{const h=harness(),p=h.api.computeDiffWithWorker({original:'a',modified:'b'});assert.equal(h.timers.size,1);[...h.timers.values()][0]();assert.match((await p).error,/timeout/i);assert.equal(h.worker.terminated,1);});
test('successful native worker clears timer and terminates',async()=>{const h=harness(),p=h.api.computeDiffWithWorker({});h.worker.onmessage({data:{id:h.worker.msg.id,patchText:'ok'}});assert.equal((await p).patchText,'ok');assert.equal(h.timers.size,0);assert.equal(h.worker.terminated,1);});
test('borrowed worker timeout restores original callback without termination',async()=>{const h=harness(false),prior=()=>{},w={onmessage:prior,postMessage(){}};const p=h.api.computeDiffWithWorker({},w);[...h.timers.values()][0]();assert.match((await p).error,/timeout/i);assert.equal(w.onmessage,prior);});
test('borrowed worker success clears deadline',async()=>{const h=harness(false),prior=()=>{},w={onmessage:prior,postMessage(msg){this.msg=msg;}};const p=h.api.computeDiffWithWorker({},w);w.onmessage({data:{id:w.msg.id,patchText:'ok'}});await p;assert.equal(h.timers.size,0);assert.equal(w.onmessage,prior);});
test('unavailable worker never fabricates empty successful diff',async()=>{const h=harness(false);assert.match((await h.api.computeDiffWithWorker({original:'a',modified:'b'})).error,/unavailable/i);});
