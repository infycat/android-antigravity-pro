import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(process.env.WB_SOURCE||new URL('../src/patches/web_optimizations/pro_workbench.js',import.meta.url),'utf8');
function setup(pane){const calls=[],window={__agyPagerGetPane:()=>pane,__agyPagerSetPane:(p,animate)=>calls.push({p,animate})},ctx={window,module:{exports:{}},console};vm.runInNewContext(source,ctx);return{calls,wb:ctx.module.exports.createWorkbenchController()};}
test('opening Workbench in mobile home moves to visible content pane',()=>{const h=setup('home');h.wb.open({tab:'workspaces'});assert.equal(h.wb.isOpen(),true);assert.equal(h.calls.length,1);assert.equal(h.calls[0].p,'chat');});
test('desktop Workbench does not change saved mobile pane',()=>{const h=setup('desktop');h.wb.open({tab:'tasks'});assert.equal(h.calls.length,0);assert.equal(h.wb.getState().activeTab,'tasks');});
