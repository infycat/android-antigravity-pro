/* Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '../..');
const MODEL_CATALOG_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/model_catalog.js');
const SETTINGS_UI_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/settings_ui.js');
const USAGE_REPO_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/usage_repository.js');
const USAGE_EXPORT_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/usage_export.js');
const USAGE_ANALYTICS_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/usage_analytics.js');

const ModelCatalog = require(MODEL_CATALOG_PATH);
const UsageRepo = require(USAGE_REPO_PATH);
const UsageExport = require(USAGE_EXPORT_PATH);

function createMockReact() {
  let stateSlots = [];
  let cursor = 0;
  let idSeq = 0;

  function createElement(type, props, ...children) {
    const flat = children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true);
    return { type, props: props || {}, children: flat };
  }
  function resolveNode(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(resolveNode);
    if (typeof node.type === 'function') {
      return resolveNode(node.type({ ...(node.props || {}), children: node.children }));
    }
    return { ...node, children: (node.children || []).map(resolveNode) };
  }
  function renderTree(fn, props) {
    cursor = 0;
    return resolveNode(fn(props));
  }
  function findAll(node, pred, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) { node.forEach((n) => findAll(n, pred, out)); return out; }
    if (pred(node)) out.push(node);
    (node.children || []).forEach((c) => findAll(c, pred, out));
    return out;
  }
  return {
    E: {
      createElement,
      Fragment: (p) => p.children,
      useState(init) {
        const idx = cursor++;
        if (!(idx in stateSlots)) stateSlots[idx] = typeof init === 'function' ? init() : init;
        return [stateSlots[idx], (v) => { stateSlots[idx] = typeof v === 'function' ? v(stateSlots[idx]) : v; }];
      },
      useEffect() {},
      useRef(init) { return { current: init }; },
      useId() { return 'id-' + (++idSeq); }
    },
    renderTree,
    findAll
  };
}

test('copy-first migrateFromLegacyV1 verifies digest parity and preserves agy.usage.events.v1', async () => {
  const now = Date.UTC(2026, 10, 20, 12, 0, 0);
  const legacyObj = {
    version: 1,
    events: {
      'message:r1:Gemini 4 Neon': {
        id: 'message:r1:Gemini 4 Neon',
        at: now,
        model: 'Gemini 4 Neon (High)',
        modelId: 'MODEL_PLACEHOLDER_M532',
        input: 120,
        output: 45,
        cacheRead: 30,
        cacheWrite: 10
      },
      'c2:0': {
        id: 'c2:0',
        at: now - 86400000,
        model: 'Custom Vendor 9B',
        modelId: 'MODEL_CUSTOM_9B',
        input: 50,
        output: 20,
        cacheRead: 0,
        cacheWrite: 0
      }
    }
  };
  const legacyRaw = JSON.stringify(legacyObj);
  const stored = { 'agy.usage.events.v1': legacyRaw };
  const mockStorage = {
    getItem: (k) => stored[k] || null,
    setItem: (k, v) => { stored[k] = v; },
    removeItem: (k) => { delete stored[k]; }
  };

  const driver = UsageRepo.createMemoryDriver();
  const res = await UsageRepo.migrateFromLegacyV1(null, null, { driver, localStorage: mockStorage });
  assert.equal(res.ok, true);
  assert.equal(res.parityVerified, true);
  assert.equal(res.migratedCount, 2);
  assert.equal(res.preservedOriginal, true);
  assert.equal(stored['agy.usage.events.v1'], legacyRaw);

  const loaded = await driver.loadState();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.events.length, 2);
  for (const ev of loaded.events) {
    assert.equal(ev.schemaVersion, 2);
    assert.equal(ev.accountScope, 'device_cross_account');
    assert.equal(ev.accountId, null);
  }
  const unknownEv = loaded.events.find((e) => e.rawModelId === 'MODEL_CUSTOM_9B');
  assert.equal(unknownEv.isUnknownModel, true);
  assert.equal(unknownEv.familyId, 'unknown:MODEL_CUSTOM_9B');

  // Re-running with same legacy payload skips cleanly via legacy_v1_migrated_hash
  const res2 = await UsageRepo.migrateFromLegacyV1(null, null, { driver, localStorage: mockStorage });
  assert.equal(res2.ok, true);
  assert.equal(res2.skipped, true);
  assert.equal(res2.reason, 'already_migrated');
});

test('migrateFromLegacyV1 failure paths (corrupt, low-space, unsupported version, parity mismatch) preserve original data', async () => {
  const existingEv = UsageRepo.toCanonicalEvent({
    id: 'existing:0',
    at: Date.UTC(2026, 10, 19, 8, 0, 0),
    model: 'Gemini 4 Neon',
    modelId: 'MODEL_PLACEHOLDER_M532',
    input: 10,
    output: 5,
    cacheRead: 0,
    cacheWrite: 0
  });
  const validLegacyRaw = JSON.stringify({
    version: 1,
    events: {
      'm1:0': { id: 'm1:0', at: Date.UTC(2026, 10, 20, 9, 0, 0), model: 'Gemini 4 Neon', modelId: 'MODEL_PLACEHOLDER_M532', input: 100, output: 25, cacheRead: 0, cacheWrite: 0 }
    }
  });

  // 1. Corrupt JSON
  const corruptStore = { 'agy.usage.events.v1': '{broken-json' };
  const d1 = UsageRepo.createMemoryDriver({ initialState: { events: [existingEv] } });
  const r1 = await UsageRepo.migrateFromLegacyV1(corruptStore['agy.usage.events.v1'], null, { driver: d1 });
  assert.equal(r1.ok, false);
  assert.equal(r1.errorCode, 'corrupt_legacy_json');
  assert.equal(r1.preservedOriginal, true);
  assert.equal((await d1.loadState()).events.length, 1);
  assert.equal(corruptStore['agy.usage.events.v1'], '{broken-json');

  // 2. Corrupt event record
  const badRecordRaw = JSON.stringify({ version: 1, events: { x: { id: 'x', at: 'not-a-number' } } });
  const r2 = await UsageRepo.migrateFromLegacyV1(badRecordRaw, null, { driver: d1 });
  assert.equal(r2.ok, false);
  assert.equal(r2.errorCode, 'corrupt_legacy_record');
  assert.equal(r2.preservedOriginal, true);

  // 3. Low space / quota exceeded
  const dLow = UsageRepo.createMemoryDriver({ quotaBytes: 50, initialState: { events: [existingEv] } });
  const r3 = await UsageRepo.migrateFromLegacyV1(validLegacyRaw, null, { driver: dLow });
  assert.equal(r3.ok, false);
  assert.equal(r3.errorCode, 'ERR_LOW_SPACE');
  assert.equal(r3.preservedOriginal, true);
  assert.equal((await dLow.loadState()).events.length, 1);

  // 4. Unsupported version (target DB schemaVersion > 2, and legacy version > 2)
  const dFuture = UsageRepo.createMemoryDriver({ schemaVersion: 3, initialState: { events: [existingEv] } });
  const r4a = await UsageRepo.migrateFromLegacyV1(validLegacyRaw, null, { driver: dFuture });
  assert.equal(r4a.ok, false);
  assert.equal(r4a.errorCode, 'unsupported_version');
  assert.equal(r4a.preservedOriginal, true);

  const r4b = await UsageRepo.migrateFromLegacyV1(JSON.stringify({ version: 99, events: {} }), null, { driver: d1 });
  assert.equal(r4b.ok, false);
  assert.equal(r4b.errorCode, 'unsupported_version');
  assert.equal(r4b.preservedOriginal, true);

  // 5. Parity mismatch rolls back staging cleanly
  const dParity = UsageRepo.createMemoryDriver({ forceParityMismatch: true, initialState: { events: [existingEv] } });
  const r5 = await UsageRepo.migrateFromLegacyV1(validLegacyRaw, null, { driver: dParity });
  assert.equal(r5.ok, false);
  assert.equal(r5.errorCode, 'parity_mismatch');
  assert.equal(r5.parityVerified, false);
  assert.equal(r5.preservedOriginal, true);
  assert.equal((await dParity.loadState()).events.length, 1);
});

test('usage_analytics.js incremental cursors skip unchanged conversations, use 2-item overlap, and dedup streaming tiers', async () => {
  const stored = {};
  const requests = [];
  const baseTs = new Date(Date.now() - 3600000).toISOString();
  let modifiedIso = baseTs;
  let stepRows = [{ metadata: { createdAt: baseTs } }, { metadata: { createdAt: baseTs } }];
  let genRows = [
    {
      executionId: 'exec-1',
      stepIndices: [0],
      chatModel: {
        responseModel: 'Gemini 4 Neon (Low)',
        model: 'MODEL_PLACEHOLDER_M534',
        chatStartMetadata: {},
        usage: { inputTokens: 100, outputTokens: 20, thinkingOutputTokens: 5, cacheReadTokens: 10, cacheWriteTokens: 0, providerAssignedMessageId: 'msg-1' }
      }
    }
  ];

  const windowObj = { __agI18n: { getLang: () => 'en' } };
  const context = {
    window: windowObj,
    localStorage: { getItem: (k) => stored[k] || null, setItem: (k, v) => { stored[k] = v; } },
    Date, Intl, Set, Map, AbortController, TextEncoder, TextDecoder, Uint8Array, DataView, setTimeout, clearTimeout, console,
    fetch: async (url, opts) => {
      if (url.endsWith('JetboxSubscribeToSummaries')) {
        const body = JSON.parse(new TextDecoder().decode(opts.body.slice(5)));
        requests.push({ url, body });
        const payload = new TextEncoder().encode(JSON.stringify({ updates: { conv1: { lastModifiedTime: modifiedIso } } }));
        const frame = new Uint8Array(5 + payload.length);
        new DataView(frame.buffer).setUint32(1, payload.length);
        frame.set(payload, 5);
        return { ok: true, body: new ReadableStream({ start(c) { c.enqueue(frame); c.close(); } }) };
      }
      const body = JSON.parse(opts.body);
      requests.push({ url, body });
      if (url.endsWith('GetUserStatus')) {
        return { ok: true, json: async () => ({ userStatus: { cascadeModelConfigData: { clientModelConfigs: [{ label: 'Gemini 4 Neon (Low)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M534' } }] } } }) };
      }
      if (url.endsWith('GetCascadeTrajectorySteps')) {
        return { ok: true, json: async () => ({ steps: stepRows.slice(body.stepOffset || 0) }) };
      }
      if (url.endsWith('GetCascadeTrajectoryGeneratorMetadata')) {
        return { ok: true, json: async () => ({ generatorMetadata: genRows.slice(body.generatorMetadataOffset || 0) }) };
      }
      throw new Error('Unexpected URL ' + url);
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(MODEL_CATALOG_PATH, 'utf8'), context);
  vm.runInContext(fs.readFileSync(USAGE_REPO_PATH, 'utf8'), context);
  vm.runInContext(fs.readFileSync(USAGE_EXPORT_PATH, 'utf8'), context);
  vm.runInContext(fs.readFileSync(USAGE_ANALYTICS_PATH, 'utf8'), context);

  const ua = windowObj.__agyUsageAnalytics;
  await ua.refresh();
  const reqCountAfterFirst = requests.length;
  assert.ok(requests.every((r) => !/(Send|StartBattle)/.test(r.url)));
  assert.equal(Object.keys(ua.snapshot().events).length, 1);

  // Second refresh with unchanged lastModifiedTime skips trajectory step/metadata calls
  requests.length = 0;
  await ua.refresh();
  assert.equal(requests.some((r) => r.url.endsWith('GetCascadeTrajectoryGeneratorMetadata')), false);
  assert.equal(requests.some((r) => r.url.endsWith('GetCascadeTrajectorySteps')), false);

  // Advance conversation with 2 more steps and a streaming update that upgrades from cascadeIndex -> executionId -> responseId
  modifiedIso = new Date().toISOString();
  stepRows.push({ metadata: { createdAt: modifiedIso } }, { metadata: { createdAt: modifiedIso } });
  genRows.push({
    executionId: 'exec-2',
    stepIndices: [2],
    chatModel: {
      responseModel: 'Gemini 4 Neon (Low)',
      model: 'MODEL_PLACEHOLDER_M534',
      chatStartMetadata: {},
      usage: { inputTokens: 60, outputTokens: 15, cacheReadTokens: 0, cacheWriteTokens: 0, providerAssignedMessageId: 'msg-2' }
    }
  });
  requests.length = 0;
  await ua.refresh();
  const metaReqs = requests.filter((r) => r.url.endsWith('GetCascadeTrajectoryGeneratorMetadata'));
  assert.ok(metaReqs.length >= 1);
  assert.equal(metaReqs[0].body.generatorMetadataOffset, 0); // max(0, 1 - 2) = 0 overlap
  assert.equal(Object.keys(ua.snapshot().events).length, 2);

  // Streaming supersede test: cascadeIndex -> executionId -> responseId on conv-stream:0
  const ts = Date.now();
  ua.ingest('conv-stream', [{ chatModel: { responseModel: 'Gemini 4 Neon', model: 'MODEL_PLACEHOLDER_M534', chatStartMetadata: { createdAt: new Date(ts).toISOString() }, usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 } } }], 0);
  ua.ingest('conv-stream', [{ executionId: 'exec-stream', chatModel: { responseModel: 'Gemini 4 Neon', model: 'MODEL_PLACEHOLDER_M534', chatStartMetadata: { createdAt: new Date(ts).toISOString() }, usage: { inputTokens: 20, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 } } }], 0);
  ua.ingest('conv-stream', [{ executionId: 'exec-stream', chatModel: { responseModel: 'Gemini 4 Neon (High)', model: 'MODEL_PLACEHOLDER_M532', chatStartMetadata: { createdAt: new Date(ts).toISOString() }, usage: { inputTokens: 30, outputTokens: 15, cacheReadTokens: 5, cacheWriteTokens: 0, providerAssignedMessageId: 'resp-stream' } } }], 0);
  const streamEvents = Object.values(ua.snapshot().events).filter((e) => e.cascadeId === 'conv-stream');
  assert.equal(streamEvents.length, 1);
  assert.equal(streamEvents[0].id, 'message:resp-stream:Gemini 4 Neon (High)');
  assert.equal(streamEvents[0].input, 30);

  // Diagnostic counters check
  ua.ingest('diag-conv', [
    { chatModel: { responseModel: 'Gemini 4 Neon', usage: { inputTokens: 10 } } }, // missing timestamp
    { chatModel: { responseModel: 'Gemini 4 Neon', chatStartMetadata: { createdAt: new Date(ts).toISOString() } } } // missing usage
  ], 0);
  const diag = ua.getDiagnostics();
  assert.ok(diag.missingTimestampCount >= 1);
  assert.ok(diag.missingUsageCount >= 1);
  assert.ok(reqCountAfterFirst >= 4);
});

test('summarizeUsage and CSV/JSON export verify exact parity, formula neutralization, no_records semantics, and zero secrets', () => {
  const now = new Date(2026, 10, 20, 12, 0, 0).getTime();
  const day0 = new Date(2026, 10, 20, 9, 0, 0).getTime();
  const day1 = new Date(2026, 10, 18, 15, 0, 0).getTime();
  const catalog = [
    { label: 'Gemini 4 Neon (Low)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M534' } },
    { label: 'Gemini 4 Neon (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M532' } }
  ];
  const sampleEvents = [
    {
      eventId: 'message:e1:Gemini 4 Neon (Low)',
      rawModelId: 'MODEL_PLACEHOLDER_M534',
      rawModelLabel: 'Gemini 4 Neon (Low)',
      timestamp: day0,
      inputTokens: 100,
      outputTokens: 40,
      cacheReadTokens: 20,
      cacheWriteTokens: 5,
      accountScope: 'verified_account',
      accountId: 'abcdef0123456789abcdef0123456789'
    },
    {
      eventId: 'message:e2:=CMD("evil")',
      rawModelId: '=BAD_ID',
      rawModelLabel: '+InjectionModel user@example.com 1//0gABCDEFGH1234567890',
      timestamp: day1,
      inputTokens: 50,
      outputTokens: 25,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      accountScope: 'device_cross_account',
      accountId: null
    }
  ];

  const agg = UsageExport.summarizeUsage(sampleEvents, { days: 7, now, catalog });
  assert.equal(agg.summary.total, agg.summary.input + agg.summary.output + agg.summary.cacheRead + agg.summary.cacheWrite);
  assert.equal(agg.summary.total, 240);
  assert.equal(agg.buckets.reduce((s, b) => s + b.total, 0), agg.summary.total);
  assert.equal(agg.byModel.reduce((s, m) => s + m.total, 0), agg.summary.total);
  assert.equal(agg.provenance.accountScope, 'device_cross_account');
  assert.equal(agg.provenance.accountId, null);

  // Numeric b.models[label] + detailed b.modelBreakdown[label]
  const todayBucket = agg.buckets.find((b) => b.requests > 0 && b.models['Gemini 4 Neon']);
  assert.equal(typeof todayBucket.models['Gemini 4 Neon'], 'number');
  assert.equal(todayBucket.models['Gemini 4 Neon'], 165);
  assert.equal(todayBucket.modelBreakdown['Gemini 4 Neon'].input, 100);
  assert.equal(todayBucket.modelBreakdown['Gemini 4 Neon'].output, 40);
  assert.equal(agg.buckets.some((b) => b.recordState === 'no_records'), true);

  // Verified-account provenance only when 100% of events share verified account hash
  const verifiedOnly = UsageExport.summarizeUsage([sampleEvents[0]], { days: 7, now, catalog, verifiedAccountHash: 'abcdef0123456789abcdef0123456789' });
  assert.equal(verifiedOnly.provenance.accountScope, 'verified_account');
  assert.equal(verifiedOnly.provenance.accountId, 'abcdef0123456789abcdef0123456789');

  const jsonExport = UsageExport.buildUsageExportJson(sampleEvents, { days: 7, now, catalog });
  assert.equal(jsonExport.format, 'agy-usage-analytics-export');
  assert.equal(jsonExport.schemaVersion, 2);
  assert.equal(typeof jsonExport.timezone, 'string');
  assert.equal(typeof jsonExport.utcOffsetMinutes, 'number');
  assert.equal(jsonExport.aggregationRules.thinkingIncludedInOutput, true);
  assert.equal(jsonExport.summary.total, 240);
  const jsonText = JSON.stringify(jsonExport);
  assert.equal(/1\/\/0gABCDEFGH|user@example\.com|ya29\.|eyJ/.test(jsonText), false);

  const csvExport = UsageExport.buildUsageExportCsv(sampleEvents, { days: 7, now, catalog });
  assert.ok(csvExport.includes('# schemaVersion=2'));
  assert.ok(csvExport.includes('# accountScope=device_cross_account'));
  assert.ok(csvExport.includes('# thinkingIncludedInOutput=true'));
  assert.ok(csvExport.includes(',no_records'));
  assert.ok(csvExport.includes("'=BAD_ID"));
  assert.ok(csvExport.includes("'+InjectionModel"));
  assert.equal(/1\/\/0gABCDEFGH|user@example\.com/.test(csvExport), false);
});

test('usage_analytics.js renders provenance, 104px chart, export buttons, and diagnostics without forbidden WebView patterns', () => {
  const settingsUi = fs.readFileSync(SETTINGS_UI_PATH, 'utf8');
  const windowObj = { __agI18n: { getLang: () => 'zh-Hant', t: (en, zh) => zh } };
  const context = {
    window: windowObj,
    localStorage: { getItem: () => null, setItem: () => {} },
    Date, Intl, Set, Map, AbortController, TextEncoder, TextDecoder, Uint8Array, DataView, setTimeout, clearTimeout, console
  };
  vm.createContext(context);
  vm.runInContext(settingsUi, context);
  vm.runInContext(fs.readFileSync(MODEL_CATALOG_PATH, 'utf8'), context);
  vm.runInContext(fs.readFileSync(USAGE_REPO_PATH, 'utf8'), context);
  vm.runInContext(fs.readFileSync(USAGE_EXPORT_PATH, 'utf8'), context);
  vm.runInContext(fs.readFileSync(USAGE_ANALYTICS_PATH, 'utf8'), context);

  const mock = createMockReact();
  const tree = mock.renderTree(() => windowObj.__agyUsageAnalytics.render({ E: mock.E, active: false }));
  const chart = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-usage-chart')[0];
  assert.equal(chart.props.style.height, '104px');

  const prov = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-usage-provenance')[0];
  assert.ok(prov);
  assert.ok(JSON.stringify(prov).includes('此裝置跨帳戶'));

  assert.ok(mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-usage-export-csv').length === 1);
  assert.ok(mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-usage-export-json').length === 1);
  assert.ok(mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-usage-diagnostics').length === 1);
  const noRecordsNote = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-usage-no-records-note')[0];
  assert.ok(noRecordsNote);
  assert.ok(JSON.stringify(noRecordsNote).includes('不代表消耗為零'));

  for (const file of [USAGE_REPO_PATH, USAGE_EXPORT_PATH, USAGE_ANALYTICS_PATH]) {
    const clean = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/backdrop-filter/i.test(clean), false);
    assert.equal(/\bblur\(/i.test(clean), false);
    assert.equal(clean.includes("h('select'"), false);
    assert.equal(clean.includes("type: 'date'"), false);
  }
});

test('readSummarySnapshot resolves empty {} flags=0 frame immediately on open stream and handles error frames cleanly', async () => {
  function encodeFrame(flags, obj) {
    const payload = new TextEncoder().encode(JSON.stringify(obj));
    const frame = new Uint8Array(5 + payload.length);
    frame[0] = flags;
    new DataView(frame.buffer).setUint32(1, payload.length);
    frame.set(payload, 5);
    return frame;
  }

  function loadAnalyticsWithStream(makeBody, lang = 'zh-Hant') {
    const stored = {};
    const settingsUi = fs.readFileSync(SETTINGS_UI_PATH, 'utf8');
    const windowObj = { __agI18n: { getLang: () => lang, t: (en, zh) => (lang.startsWith('zh') ? zh : en) } };
    const context = {
      window: windowObj,
      localStorage: { getItem: (k) => stored[k] || null, setItem: (k, v) => { stored[k] = v; } },
      Date, Intl, Set, Map, AbortController, TextEncoder, TextDecoder, Uint8Array, DataView, setTimeout, clearTimeout, console,
      fetch: async (url) => {
        if (url.endsWith('JetboxSubscribeToSummaries')) {
          return { ok: true, body: makeBody() };
        }
        if (url.endsWith('GetUserStatus')) {
          return { ok: true, json: async () => ({ userStatus: { cascadeModelConfigData: { clientModelConfigs: [{ label: 'Gemini 4 Neon', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M534' } }] } } }) };
        }
        throw new Error('Unexpected URL ' + url);
      }
    };
    vm.createContext(context);
    vm.runInContext(settingsUi, context);
    vm.runInContext(fs.readFileSync(MODEL_CATALOG_PATH, 'utf8'), context);
    vm.runInContext(fs.readFileSync(USAGE_REPO_PATH, 'utf8'), context);
    vm.runInContext(fs.readFileSync(USAGE_EXPORT_PATH, 'utf8'), context);
    vm.runInContext(fs.readFileSync(USAGE_ANALYTICS_PATH, 'utf8'), context);
    return windowObj.__agyUsageAnalytics;
  }

  // 1. Empty {} flags=0 frame followed by an open stream that never closes or sends a second frame
  let streamCancelled = false;
  const uaEmpty = loadAnalyticsWithStream(() => new ReadableStream({
    start(controller) {
      controller.enqueue(encodeFrame(0, {}));
      // Intentionally do NOT close stream or enqueue a second frame
    },
    cancel() {
      streamCancelled = true;
    }
  }), 'zh-Hant');

  await uaEmpty.refresh();
  assert.equal(streamCancelled, true);
  assert.equal(Object.keys(uaEmpty.snapshot().events).length, 0);
  assert.equal(uaEmpty.getDiagnostics().fetchFailureCount, 0);
  assert.equal(uaEmpty.getProvenance(7, '').completeness, 'empty');

  const mock = createMockReact();
  const tree = mock.renderTree(() => uaEmpty.render({ E: mock.E, active: false }));
  const badge = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-usage-provenance-badge')[0];
  assert.ok(badge);
  assert.ok(JSON.stringify(badge).includes('無記錄'));
  assert.equal(JSON.stringify(badge).includes('錯誤'), false);
  const statusEl = mock.findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-usage-status')[0];
  assert.ok(statusEl);
  assert.equal(JSON.stringify(statusEl).includes('歷史讀取未完成'), false);

  // 2. flags=0 frame with explicit error object must NOT resolve as empty
  const uaFrameErr = loadAnalyticsWithStream(() => new ReadableStream({
    start(controller) {
      controller.enqueue(encodeFrame(0, { error: { code: 'internal', message: 'snapshot failed' } }));
      controller.close();
    }
  }), 'en');
  await uaFrameErr.refresh();
  assert.equal(uaFrameErr.getDiagnostics().fetchFailureCount, 1);
  assert.equal(uaFrameErr.getProvenance(7, '').completeness, 'error');

  // 3. flags=2 trailer frame with error must report error cleanly
  const uaTrailerErr = loadAnalyticsWithStream(() => new ReadableStream({
    start(controller) {
      controller.enqueue(encodeFrame(2, { error: { code: 'unavailable', message: 'stream closed with error' } }));
      controller.close();
    }
  }), 'en');
  await uaTrailerErr.refresh();
  assert.equal(uaTrailerErr.getDiagnostics().fetchFailureCount, 1);
  assert.equal(uaTrailerErr.getProvenance(7, '').completeness, 'error');
});

test('cross-layer JS <-> Java usage contract: computeParityDigest emits eventCount+count, legacyV1MigratedHash idempotency, canonical metaPatch, and migration error surfacing', async () => {
  const now = Date.UTC(2026, 10, 20, 12, 0, 0);
  const ev = UsageRepo.toCanonicalEvent({
    id: 'message:cross-1:Gemini 4 Neon',
    at: now,
    model: 'Gemini 4 Neon (High)',
    modelId: 'MODEL_PLACEHOLDER_M532',
    input: 100,
    output: 50,
    cacheRead: 10,
    cacheWrite: 5
  });
  const digest = UsageRepo.computeParityDigest([ev]);
  const dayKeys = Object.keys(digest.byDay);
  assert.equal(dayKeys.length, 1);
  assert.equal(digest.byDay[dayKeys[0]].eventCount, 1);
  assert.equal(digest.byDay[dayKeys[0]].count, 1);
  const modelKeys = Object.keys(digest.byModel);
  assert.equal(modelKeys.length, 1);
  assert.equal(digest.byModel[modelKeys[0]].eventCount, 1);
  assert.equal(digest.byModel[modelKeys[0]].count, 1);

  // Test NativeSqliteDriver meta alignment (lastUpdatedAtMs + flat scalar counters + legacyV1MigratedHash + migration error surfacing)
  const upsertPayloads = [];
  const warnings = [];
  const legacyRaw = JSON.stringify({
    version: 1,
    events: {
      'm1:0': { id: 'm1:0', at: now, model: 'Gemini 4 Neon', modelId: 'MODEL_PLACEHOLDER_M532', input: 40, output: 10, cacheRead: 0, cacheWrite: 0 }
    }
  });
  const stored = { 'agy.usage.events.v1': legacyRaw };
  let migrationShouldFail = true;
  let sqliteEvents = [];
  let sqliteMeta = {
    schemaVersion: '2',
    lastUpdatedAtMs: String(now - 5000),
    missingTimestampCount: '2',
    missingUsageCount: '1',
    unknownModelCount: '0',
    fetchFailureCount: '0'
  };

  const windowObj = {
    __AG_NATIVE_BRIDGE_TOKEN__: 'tok-usage',
    __agI18n: { getLang: () => 'en', t: (en) => en },
    Android: {
      getUsageIndexStateAsync(tk, reqId) {
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          schemaVersion: 2,
          events: sqliteEvents,
          cursors: [],
          meta: sqliteMeta
        })));
      },
      upsertUsageBatchAsync(tk, payloadJson, reqId) {
        upsertPayloads.push(JSON.parse(payloadJson));
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          upserted: 1,
          deleted: 0,
          totalEvents: 1,
          meta: sqliteMeta
        })));
      },
      migrateLegacyUsageAsync(tk, payloadJson, reqId) {
        const p = JSON.parse(payloadJson);
        if (migrationShouldFail) {
          queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({
            ok: false,
            errorCode: 'ERR_PARITY_MISMATCH',
            error: 'Simulated parity error',
            preservedOriginal: true
          })));
          return;
        }
        sqliteMeta.legacyV1MigratedHash = p.legacyHash;
        queueMicrotask(() => windowObj.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          migratedCount: p.events.length,
          parityVerified: true,
          preservedOriginal: true
        })));
      }
    }
  };
  const ctx = {
    window: windowObj,
    localStorage: { getItem: (k) => stored[k] || null, setItem: (k, v) => { stored[k] = v; } },
    Date, Intl, Set, Map, AbortController, TextEncoder, TextDecoder, Uint8Array, DataView, setTimeout, clearTimeout,
    console: { warn: (...args) => warnings.push(args.join(' ')) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(SETTINGS_UI_PATH, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(MODEL_CATALOG_PATH, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(USAGE_REPO_PATH, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(USAGE_EXPORT_PATH, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(USAGE_ANALYTICS_PATH, 'utf8'), ctx);

  const ua = windowObj.__agyUsageAnalytics;
  await ua.ensureRepositoryReady();
  assert.ok(warnings.some((w) => w.includes('ERR_PARITY_MISMATCH')));
  assert.equal(ua.getProvenance(7, '').lastUpdatedAt, now - 5000);
  assert.equal(ua.getDiagnostics().missingTimestampCount, 2);
  assert.equal(ua.getDiagnostics().missingUsageCount, 1);

  // Ingest sends canonical lastUpdatedAtMs and flat scalar diagnostic counters
  ua.ingest('c-meta', [{ chatModel: { responseModel: 'Gemini 4 Neon', model: 'MODEL_PLACEHOLDER_M532', chatStartMetadata: { createdAt: new Date(now).toISOString() }, usage: { inputTokens: 10, outputTokens: 5 } } }], 0);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(upsertPayloads.length, 1);
  const mp = upsertPayloads[0].metaPatch;
  assert.equal(typeof mp.lastUpdatedAtMs, 'number');
  assert.equal(mp.missingTimestampCount, 2);
  assert.equal(mp.missingUsageCount, 1);
  assert.equal('diagnostics' in mp, false);

  // legacyV1MigratedHash prevents duplicate native migration on second run
  migrationShouldFail = false;
  const r1 = await ua.getRepository().migrateFromLegacyV1(legacyRaw);
  assert.equal(r1.ok, true);
  assert.equal(r1.migratedCount, 1);
  const r2 = await ua.getRepository().migrateFromLegacyV1(legacyRaw);
  assert.equal(r2.ok, true);
  assert.equal(r2.skipped, true);
  assert.equal(r2.reason, 'already_migrated');

  // reload() replaces in-memory events from SQLite state
  sqliteEvents = [ev];
  const reloaded = await ua.reload();
  assert.equal(reloaded.ok, true);
  assert.ok(ua.snapshot().events[ev.eventId]);
});
