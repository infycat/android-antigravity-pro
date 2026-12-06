import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '../..');
const HEALER_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/net_quota_healer.js');
const FETCH_REWRITE_PATH = path.join(ROOT, 'web/src/core/fetch-rewrite.js');
const SRC_MANIFEST_PATH = path.join(ROOT, 'web/src.manifest');

function createMockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key(idx) { return Array.from(map.keys())[idx] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

function loadHealerModule() {
  if (typeof globalThis.window === 'undefined') {
    globalThis.window = globalThis;
  }
  return require(HEALER_PATH);
}

test('active task defers recovery before any native mutation',async()=>{
 const mod=loadHealerModule(), prior=window.__agyTaskStore;
 let mutations=0;
 window.__agyTaskStore={listTasks:()=>[{runStatus:'RUNNING'}]};
 try {
   const healer=mod.createHealer({enableUi:false,bridge:{diagnose:async()=>{mutations++;return {};},level1:async()=>{mutations++;return {};}}});
   const result=await healer.reportRpcAnomaly({trigger:'rpc_timeout',status:0});
   assert.equal(result.reason,'active_task');assert.equal(mutations,0);
 }finally{if(prior===undefined)delete window.__agyTaskStore;else window.__agyTaskStore=prior;}
});

test('native restart refusal does not escalate to refresh or cache purge',async()=>{
 const mod=loadHealerModule();let escalations=0;
 const healer=mod.createHealer({enableUi:false,sleepFn:async()=>{},probeAuthStatus:async()=>({}),bridge:{
 diagnose:async()=>({ok:true,rootCause:'PROXY_DRIFT',healthy:false}),
 level1:async()=>({ok:false,deferred:true}),
 level2:async()=>{escalations++;return {};},level3:async()=>{escalations++;return {};}
 }});
 const result=await healer.reportRpcAnomaly({trigger:'rpc_timeout',status:0});
 assert.equal(result.reason,'core_restart_deferred');assert.equal(escalations,0);
});

test('net_quota_healer: exponential backoff grows and stays within +/-20% jitter bounds', () => {
  const mod = loadHealerModule();
  const min0 = mod.computeBackoffMs(0, 1000, 8000, () => 0);
  const max0 = mod.computeBackoffMs(0, 1000, 8000, () => 1);
  assert.equal(min0, 800);
  assert.equal(max0, 1200);

  const mid1 = mod.computeBackoffMs(1, 1000, 8000, () => 0.5);
  const mid2 = mod.computeBackoffMs(2, 1000, 8000, () => 0.5);
  const capped = mod.computeBackoffMs(5, 1000, 8000, () => 0.5);
  assert.equal(mid1, 2000);
  assert.equal(mid2, 4000);
  assert.equal(capped, 8000);
});

test('net_quota_healer: L1 recovery stops pipeline and deduplicates concurrent anomalies', async () => {
  const mod = loadHealerModule();
  const calls = [];
  const sleeps = [];
  let nowMs = 10000;

  const healer = mod.createHealer({
    enableUi: false,
    sleepFn: (ms) => { sleeps.push(ms); return Promise.resolve(); },
    nowFn: () => nowMs,
    rngFn: () => 0.5,
    baseBackoffMs: 500,
    maxBackoffMs: 4000,
    probeRpc: async ({ level }) => {
      calls.push('verify:' + level);
      return { ok: true, status: 200 };
    },
    bridge: {
      diagnose: async () => { calls.push('diag'); return { ok: true, rootCause: 'PROXY_DRIFT', healthy: false }; },
      level1: async () => { calls.push('L1'); return { ok: true, coreRestarted: true }; },
      level2: async () => { calls.push('L2'); return { ok: true }; },
      level3: async () => { calls.push('L3'); return { ok: true }; },
      resetSession: async () => ({ ok: true }),
      getLogs: async () => ({ ok: true, events: [] })
    }
  });

  const [r1, r2] = await Promise.all([
    healer.reportRpcAnomaly({ trigger: 'rpc_timeout', status: 0 }),
    healer.reportRpcAnomaly({ trigger: 'rpc_timeout', status: 0 })
  ]);

  assert.equal(r1.ok, true);
  assert.equal(r1.level, 'L1');
  assert.equal(r2.level, 'L1');
  assert.deepEqual(calls, ['diag', 'L1', 'verify:L1']);
  assert.deepEqual(sleeps, [500]);
  const snap = healer.getSnapshot();
  assert.equal(snap.status, 'IDLE');
  assert.equal(snap.consecutiveFailures, 0);
  assert.equal(snap.recoveredByLevel, 'L1');
});

test('net_quota_healer: L1 fails with 404 -> L2 silent refresh recovers', async () => {
  const mod = loadHealerModule();
  const calls = [];

  const healer = mod.createHealer({
    enableUi: false,
    sleepFn: () => Promise.resolve(),
    rngFn: () => 0.5,
    probeRpc: async ({ level }) => {
      calls.push('verify:' + level);
      if (level === 'L1') return { ok: false, status: 404, reason: 'HTTP 404' };
      return { ok: true, status: 200 };
    },
    bridge: {
      diagnose: async () => { calls.push('diag'); return { ok: true, rootCause: 'REGION_OR_ENDPOINT_404', healthy: false }; },
      level1: async () => { calls.push('L1'); return { ok: true }; },
      level2: async () => { calls.push('L2'); return { ok: true, tokenRefreshed: true }; },
      level3: async () => { calls.push('L3'); return { ok: true }; },
      resetSession: async () => ({ ok: true }),
      getLogs: async () => ({ ok: true, events: [] })
    }
  });

  const res = await healer.reportRpcAnomaly({ trigger: 'rpc_http_404', status: 404 });
  assert.equal(res.ok, true);
  assert.equal(res.level, 'L2');
  assert.deepEqual(calls, ['diag', 'L1', 'verify:L1', 'L2', 'verify:L2']);
});

test('net_quota_healer: L3 targeted purge removes transient caches while preserving credentials & preferences', async () => {
  const mod = loadHealerModule();
  const storage = createMockStorage({
    quota_cache: '{"broken":1}',
    model_configs_cache: '{"models":[]}',
    entitlement_route_cache: '{"route":"old"}',
    agy_system_prompts: '[{"id":"p1","content":"important"}]',
    agy_settings_ui_theme: 'dark',
    agy_i18n_lang: 'zh-TW',
    agy_workspaces_v1: '[{"id":"ws1"}]',
    auth_session: 'keep-me',
    oauth_token: '1//KEEP'
  });

  const calls = [];
  const healer = mod.createHealer({
    enableUi: false,
    storage,
    sleepFn: () => Promise.resolve(),
    probeRpc: async ({ level }) => {
      calls.push('verify:' + level);
      if (level === 'L3') return { ok: true, status: 200 };
      return { ok: false, status: 400, reason: 'HTTP 400' };
    },
    bridge: {
      diagnose: async () => ({ ok: true, rootCause: 'CACHE_CORRUPTED', healthy: false }),
      level1: async () => { calls.push('L1'); return { ok: true }; },
      level2: async () => { calls.push('L2'); return { ok: false, refreshError: 'still 400' }; },
      level3: async (p) => { calls.push('L3:' + (p.webPurgedKeys || []).length); return { ok: true, purgedCount: 2 }; },
      resetSession: async () => ({ ok: true }),
      getLogs: async () => ({ ok: true, events: [] })
    }
  });

  const res = await healer.reportRpcAnomaly({ trigger: 'rpc_http_400', status: 400 });
  assert.equal(res.ok, true);
  assert.equal(res.level, 'L3');
  assert.equal(storage.getItem('quota_cache'), null);
  assert.equal(storage.getItem('model_configs_cache'), null);
  assert.equal(storage.getItem('entitlement_route_cache'), null);

  assert.equal(storage.getItem('agy_system_prompts'), '[{"id":"p1","content":"important"}]');
  assert.equal(storage.getItem('agy_settings_ui_theme'), 'dark');
  assert.equal(storage.getItem('agy_i18n_lang'), 'zh-TW');
  assert.equal(storage.getItem('agy_workspaces_v1'), '[{"id":"ws1"}]');
  assert.equal(storage.getItem('auth_session'), 'keep-me');
  assert.equal(storage.getItem('oauth_token'), '1//KEEP');
});

test('net_quota_healer: L1-L3 exhausted -> L4 fallback UI & retryNow bypasses cooldown', async () => {
  const mod = loadHealerModule();
  let allowSuccess = false;
  let nowMs = 50000;

  const healer = mod.createHealer({
    enableUi: false,
    sleepFn: () => Promise.resolve(),
    nowFn: () => nowMs,
    cooldownMs: 10000,
    probeRpc: async () => allowSuccess ? { ok: true, status: 200 } : { ok: false, status: 0, reason: 'ECONNREFUSED' },
    bridge: {
      diagnose: async () => ({ ok: true, rootCause: 'PROXY_ISOLATION', healthy: false }),
      level1: async () => ({ ok: false }),
      level2: async () => ({ ok: false }),
      level3: async () => ({ ok: false }),
      resetSession: async () => ({ ok: true }),
      getLogs: async () => ({ ok: true, events: [] })
    }
  });

  const failRes = await healer.reportRpcAnomaly({ trigger: 'rpc_network_error', status: 0 });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.level, 'L4');
  assert.equal(healer.getSnapshot().status, 'FAILED_L4');
  assert.equal(healer.getSnapshot().fallbackVisible, true);

  // Automatic anomaly during cooldown is skipped
  const skipped = await healer.reportRpcAnomaly({ trigger: 'rpc_network_error', status: 0 });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.reason, 'cooldown_active');

  // Explicit user retry bypasses cooldown and recovers when probe passes
  allowSuccess = true;
  const retryRes = await healer.retryNow();
  assert.equal(retryRes.ok, true);
  assert.equal(retryRes.level, 'L1');
  assert.equal(healer.getSnapshot().fallbackVisible, false);
});

test('net_quota_healer: SUBSCRIPTION_REQUIRED_403 (#3501) skips L1 and provides guided license guidance', async () => {
  const mod = loadHealerModule();
  const calls = [];

  const healer = mod.createHealer({
    enableUi: false,
    sleepFn: () => Promise.resolve(),
    probeRpc: async () => ({ ok: false, status: 403, reason: 'SUBSCRIPTION_REQUIRED' }),
    bridge: {
      diagnose: async () => ({ ok: true, rootCause: 'SUBSCRIPTION_REQUIRED_403', healthy: false }),
      level1: async () => { calls.push('L1'); return { ok: true }; },
      level2: async () => { calls.push('L2'); return { ok: true }; },
      level3: async () => { calls.push('L3'); return { ok: true }; },
      resetSession: async () => ({ ok: true }),
      getLogs: async () => ({ ok: true, events: [] })
    }
  });

  const res = await healer.reportRpcAnomaly({
    trigger: 'rpc_http_403_subscription_required',
    status: 403,
    reason: 'SUBSCRIPTION_REQUIRED (#3501)'
  });
  assert.equal(res.ok, false);
  assert.equal(res.level, 'L4');
  assert.deepEqual(calls, []);
  assert.equal(res.blocked, true);
  assert.equal(res.reason, 'entitlement_required');
  const msg = mod.buildGuidedMessage(res.diagnosis);
  assert.match(msg.title, /3501|403/);
  assert.match(msg.body, /資格|entitlement/);
  assert.doesNotMatch(msg.body, /tap Reset Session|清除舊的專案/);
});

test('fetch-rewrite: intercepts quota HTTP 404, >timeout, network error, 200 recovery, and 403 #3501 chat error', async () => {
  const source = fs.readFileSync(FETCH_REWRITE_PATH, 'utf8');
  const anomalies = [];
  let successes = 0;

  let fetchResponder = async () => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    clone() { return { text: async () => '{}' }; }
  });

  const sandbox = {
    window: null,
    global: null,
    Headers: class MockHeaders {
      constructor(init = {}) { this.map = { ...init }; }
      has(k) { return Object.prototype.hasOwnProperty.call(this.map, k); }
      set(k, v) { this.map[k] = v; }
    },
    Request: class MockRequest {},
    fetch: (res, init) => fetchResponder(res, init),
    URL,
    Date,
    Promise,
    setTimeout,
    clearTimeout,
    console,
    warn: () => {},
    coreBase: () => 'https://127.0.0.1:45157',
    appendCsrfQuery: (u) => u,
    ensureCsrf: () => {},
    __AG_CORE_ORIGIN__: 'https://127.0.0.1:45157',
    __AG_CSRF_TOKEN__: 'test-csrf',
    __AGY_HEAL_TIMEOUT_MS__: 40,
    __agyNetQuotaHealer: {
      reportRpcAnomaly: (ev) => anomalies.push(ev),
      reportRpcSuccess: () => { successes += 1; }
    }
  };
  sandbox.window = sandbox;
  sandbox.global = sandbox;
  vm.runInNewContext(source, sandbox);

  // 1) HTTP 404 on GetUserStatus
  fetchResponder = async () => ({
    ok: false,
    status: 404,
    statusText: 'Not Found',
    clone() { return { text: async () => '{}' }; }
  });
  await sandbox.fetch('/exa.language_server_pb.LanguageServerService/GetUserStatus', { method: 'POST' });
  assert.equal(anomalies.length, 1);
  assert.equal(anomalies[0].status, 404);

  // 2) Timeout (> 40ms) on GetCommandModelConfigs
  fetchResponder = () => new Promise((resolve) => setTimeout(() => resolve({
    ok: true, status: 200, statusText: 'OK', clone() { return { text: async () => '{}' }; }
  }), 90));
  await sandbox.fetch('/exa.language_server_pb.LanguageServerService/GetCommandModelConfigs', { method: 'POST' });
  assert.ok(anomalies.some((a) => a.trigger === 'rpc_timeout'));

  // 3) Network error on GetUserStatus
  fetchResponder = async () => { throw new Error('ECONNRESET'); };
  await assert.rejects(() => sandbox.fetch('/exa.language_server_pb.LanguageServerService/GetUserStatus', { method: 'POST' }), /ECONNRESET/);
  assert.ok(anomalies.some((a) => a.trigger === 'rpc_network_error'));

  // 4) 403 SUBSCRIPTION_REQUIRED (#3501) on chat RPC without consuming caller stream
  const errPayload = JSON.stringify({ error: { code: 403, message: '... (#3501)', details: [{ reason: 'SUBSCRIPTION_REQUIRED' }] } });
  fetchResponder = async () => ({
    ok: false,
    status: 403,
    statusText: 'Forbidden',
    clone() { return { text: async () => errPayload }; },
    text: async () => errPayload
  });
  const callerResp = await sandbox.fetch('/exa.language_server_pb.LanguageServerService/StreamAgentState', { method: 'POST' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(await callerResp.text(), errPayload);
  assert.ok(anomalies.some((a) => a.trigger === 'rpc_http_403_subscription_required' && a.status === 403));

  // 4b) HTTP 500 wrapped PERMISSION_DENIED (code 403) (#3501) from RetrieveUserQuotaSummary
  const wrapped500 = JSON.stringify({ code: 'internal', message: 'internal: PERMISSION_DENIED (code 403): You do not have a valid license... (#3501)' });
  fetchResponder = async () => ({
    ok: false,
    status: 500,
    statusText: 'Internal Server Error',
    clone() { return { text: async () => wrapped500 }; },
    text: async () => wrapped500
  });
  await sandbox.fetch('/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary', { method: 'POST' });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(anomalies.some((a) => a.trigger === 'rpc_http_403_subscription_required' && a.status === 403 && a.url.includes('RetrieveUserQuotaSummary')));

  // 5) 200 OK notifies reportRpcSuccess
  fetchResponder = async () => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    clone() { return { text: async () => '{}' }; }
  });
  await sandbox.fetch('/exa.language_server_pb.LanguageServerService/GetUserStatus', { method: 'POST' });
  await new Promise(r => setTimeout(r, 10));
  assert.ok(successes >= 1);
});

test('web/src.manifest registers net_quota_healer.js, uses RetrieveUserQuotaSummary, and stays WebView-110 safe', () => {
  const manifest = fs.readFileSync(SRC_MANIFEST_PATH, 'utf8');
  const healerSrc = fs.readFileSync(HEALER_PATH, 'utf8');
  assert.match(manifest, /src\/patches\/web_optimizations\/net_quota_healer\.js/);
  assert.match(healerSrc, /RetrieveUserQuotaSummary/);
  assert.doesNotMatch(healerSrc, /GetCommandModelConfigs/);
  assert.doesNotMatch(healerSrc, /color-mix\(/);
  assert.doesNotMatch(healerSrc, /backdrop-filter/);
});

test('net_quota_healer: ACCOUNT_LOCATION_INELIGIBLE skips L1/L2/L3 and shows UNSUPPORTED_LOCATION banner guidance', async () => {
  const mod = loadHealerModule();
  const calls = [];
  let diagPayload = null;
  const h = mod.createHealer({
    enableUi: false,
    sleepFn: async () => {},
    probeAuthStatus: async () => ({
      accountIneligible: true,
      authUiMessage: 'Your current account is not eligible for Antigravity, because it is not currently available in your location.'
    }),
    bridge: {
      diagnose: async (p) => { diagPayload = p; calls.push('diagnose'); return { ok: true, rootCause: 'ACCOUNT_LOCATION_INELIGIBLE', healthy: false }; },
      level1: async () => { calls.push('L1'); return { ok: true }; },
      level2: async () => { calls.push('L2'); return { ok: true }; },
      level3: async () => { calls.push('L3'); return { ok: true }; },
      resetSession: async () => ({ ok: true }),
      getLogs: async () => ({ ok: true, events: [] })
    }
  });
  const res = await h.reportRpcAnomaly({ trigger: 'cold_start_signed_in', status: 0 });
  assert.equal(res.ok, false);
  assert.equal(res.level, 'L4');
  assert.equal(res.blocked, true);
  assert.equal(res.reason, 'account_location_ineligible');
  assert.equal(diagPayload.accountIneligible, true);
  assert.deepEqual(calls, ['diagnose']);
  const msg = mod.buildGuidedMessage(res.diagnosis);
  assert.match(msg.title, /UNSUPPORTED_LOCATION/);
  assert.match(msg.body, /server|服務端/);
  assert.doesNotMatch(msg.body, /Even with a supported proxy IP|即使代理/);
});

test('net_quota_healer: default bridge invokes window.Android with __AG_NATIVE_BRIDGE_TOKEN__ and __agyEnvCb', async () => {
  const mod = loadHealerModule();
  const calls = [];
  const prevAndroid = globalThis.window.Android;
  const prevBridge = globalThis.window.AndroidBridge;
  const prevToken = globalThis.window.__AG_NATIVE_BRIDGE_TOKEN__;
  const prevCb = globalThis.window.__agyEnvCb;
  const prevCbs = globalThis.window.__agyEnvCbs;
  try {
    globalThis.window.__AG_NATIVE_BRIDGE_TOKEN__ = 'real-bridge-tok';
    globalThis.window.Android = {
      netHealDiagnoseAsync(tok, payloadJson, reqId) {
        calls.push({ tok, payload: JSON.parse(payloadJson), reqId });
        setTimeout(() => {
          globalThis.window.__agyEnvCb(reqId, JSON.stringify({
            ok: true,
            rootCause: 'ACCOUNT_LOCATION_INELIGIBLE',
            healthy: false
          }));
        }, 5);
      }
    };
    globalThis.window.AndroidBridge = globalThis.window.Android;
    const h = mod.createHealer({
      enableUi: false,
      sleepFn: async () => {},
      probeAuthStatus: async () => ({
        accountIneligible: true,
        authUiMessage: 'Your current account is not eligible for Antigravity, because it is not currently available in your location.'
      })
    });
    const res = await h.reportRpcAnomaly({ trigger: 'cold_start_signed_in', status: 0 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].tok, 'real-bridge-tok');
    assert.equal(calls[0].payload.accountIneligible, true);
    assert.equal(res.blocked, true);
    assert.equal(res.reason, 'account_location_ineligible');
  } finally {
    globalThis.window.Android = prevAndroid;
    globalThis.window.AndroidBridge = prevBridge;
    globalThis.window.__AG_NATIVE_BRIDGE_TOKEN__ = prevToken;
    globalThis.window.__agyEnvCb = prevCb;
    globalThis.window.__agyEnvCbs = prevCbs;
  }
});


test('verification guard blocks healer bridge mutations and explicit session reset', async () => {
  const mod = loadHealerModule();
  const calls = [];
  const h = mod.createHealer({ enableUi: false, bridge: {
    diagnose: async () => { calls.push('diagnose'); return { rootCause: 'SUBSCRIPTION_REQUIRED_403' }; },
    resetSession: async () => { calls.push('reset'); return { ok: true }; }
  }});
  globalThis.__AGY_ZERO_GEN_GUARD__ = true;
  try {
    assert.equal((await h.reportRpcAnomaly({ trigger: 'account_switch', force: true })).reason, 'verification_read_only');
    assert.equal((await h.resetSession()).reason, 'verification_read_only');
    assert.deepEqual(calls, []);
    assert.equal(h.getSnapshot().status, 'IDLE');
  } finally { delete globalThis.__AGY_ZERO_GEN_GUARD__; }
});

test('entitlement denial after L1 verification never escalates to token refresh or purge', async () => {
  const mod = loadHealerModule(); const calls = [];
  const h = mod.createHealer({ enableUi: false, sleepFn: async () => {},
    probeRpc: async () => ({ ok: false, status: 403, reason: 'SUBSCRIPTION_REQUIRED (#3501)' }),
    bridge: { diagnose: async () => ({ rootCause: 'CORE_UNREACHABLE' }),
      level1: async () => { calls.push('L1'); return { ok: true }; },
      level2: async () => { calls.push('L2'); return { ok: true }; },
      level3: async () => { calls.push('L3'); return { ok: true }; }
    }
  });
  const r = await h.reportRpcAnomaly({ trigger: 'rpc_network_error', status: 0 });
  assert.equal(r.reason, 'entitlement_required');
  assert.deepEqual(calls, ['L1']);
});


test('metadata success cannot falsely clear a subscription denial; quota success can', async () => {
  const mod = loadHealerModule();
  const h = mod.createHealer({ enableUi: false,
    bridge: { diagnose: async () => ({ rootCause: 'SUBSCRIPTION_REQUIRED_403', healthy: false }) }
  });
  await h.reportRpcAnomaly({ status: 403, reason: 'SUBSCRIPTION_REQUIRED' });
  h.reportRpcSuccess({ url: '/exa.language_server_pb.LanguageServerService/GetUserStatus' });
  assert.equal(h.getSnapshot().fallbackVisible, true);
  assert.equal(h.getSnapshot().status, 'FAILED_L4');
  h.reportRpcSuccess({ url: '/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary' });
  assert.equal(h.getSnapshot().fallbackVisible, false);
  assert.equal(h.getSnapshot().status, 'IDLE');
});


test('read-only guard suspends an in-flight pipeline at every async boundary', async () => {
  const mod = loadHealerModule();
  const phases = ['diagnose', 'L1', 'wait1', 'verify1', 'L2', 'wait2', 'verify2', 'L3', 'wait3', 'verify3'];
  for (const stopAt of phases) {
    const calls = []; let waits = 0;
    const mark = phase => { calls.push(phase); if (phase === stopAt) globalThis.__AGY_ZERO_GEN_GUARD__ = true; };
    const h = mod.createHealer({ enableUi: false,
      sleepFn: async () => { mark('wait' + (++waits)); },
      probeRpc: async ({ level }) => { mark('verify' + level.slice(1)); return { ok: false, status: 404 }; },
      bridge: {
        diagnose: async () => { mark('diagnose'); return { rootCause: 'CORE_UNREACHABLE' }; },
        level1: async () => { mark('L1'); return { ok: false }; },
        level2: async () => { mark('L2'); return { ok: false }; },
        level3: async () => { mark('L3'); return { ok: false }; }
      }
    });
    try {
      const r = await h.reportRpcAnomaly({ trigger: 'rpc_network_error' });
      assert.equal(r.reason, 'verification_read_only', stopAt);
      assert.deepEqual(calls, phases.slice(0, phases.indexOf(stopAt) + 1), stopAt);
      assert.equal(h.getSnapshot().status, 'IDLE', stopAt);
      assert.equal(h.getSnapshot().fallbackVisible, false, stopAt);
    } finally { delete globalThis.__AGY_ZERO_GEN_GUARD__; }
  }
});


test('startup reconnect retries only explicit read-only RPCs; never replays generation or mutations', async () => {
  const source = fs.readFileSync(FETCH_REWRITE_PATH, 'utf8');
  let calls = 0;
  const sandbox = {
    Headers: class { has() { return false; } set() {} }, Request: class {}, URL, Date, Promise,
    setTimeout: (fn, ms) => setTimeout(fn, ms === 120 ? 0 : ms), clearTimeout,
    fetch: async () => { calls++; throw new TypeError('Failed to fetch'); },
    warn() {}, coreBase: () => 'https://127.0.0.1:45157', appendCsrfQuery: u => u, ensureCsrf() {}
  };
  sandbox.window = sandbox; sandbox.global = sandbox;
  vm.runInNewContext(source, sandbox);
  for (const method of ['SendUserCascadeMessage', 'DeleteConversation', 'UnknownOperation']) {
    calls = 0;
    await assert.rejects(sandbox.fetch('/exa.language_server_pb.LanguageServerService/' + method,
      { method: 'POST', body: 'mock-only' }), /Failed to fetch/);
    assert.equal(calls, 1, method);
  }
  calls = 0;
  await assert.rejects(sandbox.fetch('/exa.language_server_pb.LanguageServerService/GetUserStatus',
    { method: 'POST' }), /Failed to fetch/);
  assert.equal(calls, 31);
  calls = 0;
  await assert.rejects(sandbox.fetch('/exa.language_server_pb.LanguageServerService/GetUserStatus',
    { method: 'DELETE' }), /Failed to fetch/);
  assert.equal(calls, 1);
});


test('server-reported location is preserved without inventing a country', async () => {
  const mod=loadHealerModule();
  assert.equal(mod.detectedLocationInfo({authUiMessage:'UNSUPPORTED_LOCATION. Detected location: HK'}).code,'HK');
  assert.equal(mod.detectedLocationInfo({session:{authUiMessage:'Detected location: MO'}}).name,'澳門');
  assert.equal(mod.detectedLocationInfo({authUiMessage:'UNSUPPORTED_LOCATION'}),null);
  const h=mod.createHealer({enableUi:false,probeAuthStatus:async()=>({accountIneligible:true,authUiMessage:'Detected location: HK'}),bridge:{diagnose:async()=>({rootCause:'ACCOUNT_LOCATION_INELIGIBLE'})}});
  await h.reportRpcAnomaly({status:403,reason:'UNSUPPORTED_LOCATION'});
  assert.equal(mod.detectedLocationInfo(h.getSnapshot().lastDiagnosis).code,'HK');
});


test('location blocker ignores cached metadata successes and recovers only after eligibility recheck', async () => {
  const mod=loadHealerModule(); let eligible=false;
  const h=mod.createHealer({enableUi:false,sleepFn:async()=>{},probeAuthStatus:async()=>({accountIneligible:!eligible,authUiMessage:eligible?'':'Detected location: HK'}),probeRpc:async()=>({ok:true,status:200}),bridge:{diagnose:async()=>({rootCause:eligible?'OK':'ACCOUNT_LOCATION_INELIGIBLE',healthy:eligible}),level1:async()=>({ok:true})}});
  await h.reportRpcAnomaly({status:403,reason:'UNSUPPORTED_LOCATION'});
  for(const name of ['GetUserStatus','GetAuthStatus','RetrieveUserQuotaSummary']) h.reportRpcSuccess({url:'/exa.language_server_pb.LanguageServerService/'+name});
  assert.equal(h.getSnapshot().fallbackVisible,true);
  eligible=true;assert.equal((await h.retryNow()).ok,true);assert.equal(h.getSnapshot().fallbackVisible,false);
});


function verifiedQuota(now=Date.now(),epoch=0){return {url:'/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary',status:200,envelopeVerified:true,quotaDataValid:true,accountEpoch:epoch,requestStartedAt:now};}
test('verified quota clears stale location block and suppresses healthy cold diagnostics', async()=>{
 const mod=loadHealerModule();let diagnoses=0;let time=10000;
 const h=mod.createHealer({enableUi:false,nowFn:()=>time,isSignedIn:()=>true,probeAuthStatus:async()=>({accountIneligible:true}),bridge:{diagnose:async()=>{diagnoses++;return {rootCause:'ACCOUNT_LOCATION_INELIGIBLE'};}}});
 await h.reportRpcAnomaly({status:403,reason:'UNSUPPORTED_LOCATION'});assert.equal(h.getSnapshot().fallbackVisible,true);time++;
 h.reportRpcSuccess(verifiedQuota(time));assert.equal(h.getSnapshot().fallbackVisible,false);assert.equal(h.getSnapshot().lastDiagnosis,null);
 assert.equal((await h.triggerColdStartCheck()).reason,'live_quota_healthy');assert.equal(diagnoses,1);
});
test('empty, unverified, wrong account and pre-error quota responses never clear location block',async()=>{
 const mod=loadHealerModule();const h=mod.createHealer({enableUi:false,nowFn:()=>10000,probeAuthStatus:async()=>({accountIneligible:true}),bridge:{diagnose:async()=>({rootCause:'ACCOUNT_LOCATION_INELIGIBLE'})}});
 await h.reportRpcAnomaly({status:403,reason:'UNSUPPORTED_LOCATION'});
 for(const override of [{quotaDataValid:false},{envelopeVerified:false},{accountEpoch:99},{requestStartedAt:9999},{status:0}]) {h.reportRpcSuccess({...verifiedQuota(10001),...override});assert.equal(h.getSnapshot().fallbackVisible,true);}
});
test('live quota arriving during cold auth probe avoids subsequent diagnostic and blocking',async()=>{
 const mod=loadHealerModule();let resume,diagnoses=0;const pending=new Promise(r=>resume=r);
 const h=mod.createHealer({enableUi:false,isSignedIn:()=>true,probeAuthStatus:()=>pending,bridge:{diagnose:async()=>{diagnoses++;return {rootCause:'ACCOUNT_LOCATION_INELIGIBLE'};}}});
 const running=h.reportRpcAnomaly({trigger:"cold_start_signed_in"});h.reportRpcSuccess(verifiedQuota());resume({accountIneligible:true});assert.equal((await running).healthy,true);assert.equal(diagnoses,0);assert.equal(h.getSnapshot().fallbackVisible,false);
});
test('real later errors invalidate recent success and show actionable failure again',async()=>{
 const mod=loadHealerModule();let time=10000;const h=mod.createHealer({enableUi:false,nowFn:()=>time,probeAuthStatus:async()=>({accountIneligible:true}),bridge:{diagnose:async()=>({rootCause:'ACCOUNT_LOCATION_INELIGIBLE'})}});
 h.reportRpcSuccess(verifiedQuota(time));time++;await h.reportRpcAnomaly({trigger:'rpc_http_error',status:403,reason:'UNSUPPORTED_LOCATION'});assert.equal(h.getSnapshot().fallbackVisible,true);h.reportRpcSuccess(verifiedQuota(10000));assert.equal(h.getSnapshot().fallbackVisible,true);
});

test('cold startup waits for actual functional outcome without auth or diagnostic requests',async()=>{const mod=loadHealerModule();let requests=0;const h=mod.createHealer({enableUi:false,isSignedIn:()=>true,probeAuthStatus:async()=>{requests++;return {};},bridge:{diagnose:async()=>{requests++;return {};}}});assert.equal((await h.triggerColdStartCheck()).reason,'awaiting_functional_signal');assert.equal(requests,0);assert.equal(h.getSnapshot().fallbackVisible,false);});

test('new quota success wins over an older in-flight error diagnosis at the next async boundary',async()=>{const mod=loadHealerModule();let finish,started;const entered=new Promise(r=>started=r),pending=new Promise(r=>finish=r);let time=10000;const h=mod.createHealer({enableUi:false,nowFn:()=>time,probeAuthStatus:async()=>({accountIneligible:false}),bridge:{diagnose:async()=>{started();return pending;}}});const run=h.reportRpcAnomaly({trigger:'rpc_http_error',status:403,reason:'old error'});await entered;time++;h.reportRpcSuccess(verifiedQuota(time));finish({rootCause:'ACCOUNT_LOCATION_INELIGIBLE'});assert.equal((await run).healthy,true);assert.equal(h.getSnapshot().fallbackVisible,false);assert.equal(h.getSnapshot().lastDiagnosis,null);});
