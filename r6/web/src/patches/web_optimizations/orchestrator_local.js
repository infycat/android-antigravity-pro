/** Account-scoped local Orchestrator using only actual enabled native model enums. */
(function(root){
 'use strict';
 var prefix='agy_local_orchestrator_v1:',account=null,loading=null,epoch=0,listeners=new Set();
 function available(models){return (Array.isArray(models)?models:[]).filter(function(m){return m&&!m.disabled&&!m.isCustom&&Number.isInteger(m.value)&&m.value>0&&typeof m.modelId==='string'&&m.modelId.length>0&&!/^(?:gemini-pro-(?:coordinator|orchestrator)|agy-local-orchestrator)/i.test(m.modelId);});}
 function read(){
  var value={enabled:false,architect:null,engineer:null,ready:account!==null};
  if(account===null)return value;
  try{var saved=JSON.parse(root.localStorage.getItem(prefix+encodeURIComponent(account))||'null');if(saved&&saved.schemaVersion===1){value.enabled=saved.enabled===true;value.architect=Number.isInteger(saved.architect)?saved.architect:null;value.engineer=Number.isInteger(saved.engineer)?saved.engineer:null;}}catch(_){}
  return value;
 }
 function emit(){listeners.forEach(function(f){try{f(read());}catch(_){}});}
 function ensureAccount(){
  if(account!==null)return Promise.resolve(true);if(loading)return loading;
  var version=epoch,bridge=root.__agyAccountSwitcher;
  if(!bridge||typeof bridge.callNative!=='function')return Promise.resolve(false);
  loading=Promise.resolve().then(function(){return bridge.callNative('listAccounts');}).then(function(res){
   if(version!==epoch)return false;var id=res&&res.activeAccountId;
   if(typeof id!=='string'||!id)return false;account=id;emit();return true;
  }).catch(function(){return false;}).finally(function(){if(version===epoch)loading=null;});return loading;
 }
 function write(config){if(account===null)return false;try{root.localStorage.setItem(prefix+encodeURIComponent(account),JSON.stringify({schemaVersion:1,enabled:config.enabled===true,architect:config.architect,engineer:config.engineer}));emit();return true;}catch(_){return false;}}
 function lowestEffort(selected,opts){var suffix=/-(off|minimal|low|medium|high|xhigh|max)$/i,match=selected.modelId.match(suffix);if(!match)return selected;var base=selected.modelId.replace(suffix,''),rank={off:0,minimal:1,low:2,medium:3,high:4,xhigh:5,max:6};return opts.filter(function(m){return m.modelId.replace(suffix,'')===base&&suffix.test(m.modelId);}).sort(function(a,b){return rank[a.modelId.match(suffix)[1].toLowerCase()]-rank[b.modelId.match(suffix)[1].toLowerCase()];})[0]||selected;}
 function canEnable(models){return new Set(available(models).map(function(m){return m.value;})).size>1;}
 function enable(models,current){var opts=available(models);if(account===null||!canEnable(models))return false;var saved=read();if(resolvePlan(Object.assign({},saved,{enabled:true}),models)){saved.enabled=true;return write(saved);}var selected=opts.find(function(m){return m.value===current;})||opts[0],engineer=lowestEffort(selected,opts);if(engineer.value===selected.value){var family=selected.modelId.replace(/-(off|minimal|low|medium|high|xhigh|max)$/i,''),alternatives=opts.filter(function(m){return m.value!==engineer.value&&m.modelId.replace(/-(off|minimal|low|medium|high|xhigh|max)$/i,'')===family;});if(alternatives.length)selected=alternatives.find(function(m){return /-high$/i.test(m.modelId);})||alternatives[0];else engineer=lowestEffort(opts.find(function(m){return m.value!==selected.value;}),opts);}return write({enabled:true,architect:selected.value,engineer:engineer.value});}
 function disable(){var c=read();if(!c.ready||!c.enabled)return false;c.enabled=false;return write(c);}
 function setRole(role,value,models){if(role!=='architect'&&role!=='engineer')return false;if(!available(models).some(function(m){return m.value===value;}))return false;var c=read();if(!c.ready||value===c[role==='architect'?'engineer':'architect'])return false;c.enabled=true;c[role]=value;return write(c);}
 function resolvePlan(c,models){if(!c||!c.enabled||!c.ready||c.architect===c.engineer)return null;var opts=available(models);if(!opts.some(function(m){return m.value===c.architect;})||!opts.some(function(m){return m.value===c.engineer;}))return null;return {planModel:c.architect,executionModel:c.engineer};}
 function useConfiguration(E){var hook=E.useState(read),value=hook[0],set=hook[1];E.useEffect(function(){listeners.add(set);set(read());ensureAccount();return function(){listeners.delete(set);};},[]);return value;}
 function accountChanged(){epoch++;account=null;loading=null;emit();ensureAccount();}
 if(root.addEventListener)root.addEventListener('agy:account-switched',accountChanged);
 root.__agyLocalOrchestrator={available:available,canEnable:canEnable,ensureAccount:ensureAccount,getConfiguration:read,useConfiguration:useConfiguration,enable:enable,disable:disable,setRole:setRole,resolvePlan:resolvePlan};
})(typeof window==='object'?window:globalThis);
