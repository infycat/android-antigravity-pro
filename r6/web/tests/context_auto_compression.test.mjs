import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../src/patches/web_optimizations/context_powertools.js',import.meta.url),'utf8');
function api(){const window={__agI18n:{getLang:()=> 'zh-Hant'}};vm.runInNewContext(source,{window,console,Map,Date,setTimeout,clearTimeout});return window.__agyContextPowertools;}
const cw=(used,max=100000)=>({usedTokens:used,autoCompressionMaxTokens:max});
const options={enabled:true,running:false,blocked:false,now:1000000,revision:'one'};
test('automatic compression requires reported capacity and75% usage, never every turn',()=>{const a=api();assert.equal(a.shouldAutoCompress('a',cw(74000),options),false);assert.equal(a.shouldAutoCompress('a',cw(75000),options),true);assert.equal(a.shouldAutoCompress('unknown',{usedTokens:999999,maxTokens:1000000},options),false);assert.equal(a.shouldAutoCompress('bad',cw(100,0),options),false);assert.equal(a.shouldAutoCompress('inferred',{usedTokens:80000,reportedMaxTokens:100000},options),false);});
test('disabled, running, verification and pending states cannot submit compression',()=>{for(const opts of [{enabled:false},{running:true},{blocked:true}])assert.equal(api().shouldAutoCompress('a',cw(90000),{...options,...opts}),false);assert.equal(api().shouldAutoCompress('a',{...cw(90000),compactedPending:true},options),false);});
test('same snapshot dedup, cooldown, independent conversations and reset hysteresis',()=>{const a=api();assert.equal(a.shouldAutoCompress('a',cw(80000),options),true);assert.equal(a.shouldAutoCompress('a',cw(80000),{...options,now:2000000}),false);assert.equal(a.shouldAutoCompress('a',cw(82000),{...options,now:1000001,revision:'two'}),false);assert.equal(a.shouldAutoCompress('b',cw(80000),options),true);assert.equal(a.shouldAutoCompress('a',cw(20000),{...options,now:2000000}),false);assert.equal(a.shouldAutoCompress('a',cw(80000),{...options,now:2000001}),true);});
test('patch never prepends compact to user message; effect uses persisted zero-generation guard',()=>{const patch=fs.readFileSync(new URL('../patch_main.py',import.meta.url),'utf8');assert.ok(!patch.includes('qc=[__agyMakeCompactItem()'));assert.ok(patch.includes('localStorage.getItem("agy_zero_gen_guard")==="1"'));assert.ok(patch.includes('shouldAutoCompress(conversationId,__agyParsed?.contextWindow'));});
test('automatic compression copy describes threshold instead of each-turn processing',()=>{assert.ok(!source.includes('開啟後每次對話先壓縮提取重點'));assert.ok(source.includes('75%'));});
