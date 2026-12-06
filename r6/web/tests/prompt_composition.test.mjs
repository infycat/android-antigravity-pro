import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '../..');
const ModelCatalog = require(path.join(ROOT, 'web/src/patches/web_optimizations/model_catalog.js'));
const SettingsUIMod = require(path.join(ROOT, 'web/src/patches/web_optimizations/settings_ui.js'));
const SystemPrompts = require(path.join(ROOT, 'web/src/patches/web_optimizations/system_prompts.js'));

const CATALOG = [
  { id: 'MODEL_PLACEHOLDER_M534', label: 'Gemini 4 Neon (Low)' },
  { id: 'MODEL_PLACEHOLDER_M532', label: 'Gemini 4 Neon (High)' },
  { id: 'MODEL_PLACEHOLDER_M427', label: 'Gemini 4 Carbon (High)' },
  { id: 'MODEL_ORCH', label: 'Orchestrator (Neon)' }
];

test('selectRules stacks enabled globals in list order, enforces <=1 model rule, and isolates unknown IDs', () => {
  const profiles = [
    { id: 'g1', name: 'Global 1', scope: 'global', enabled: true, content: 'G1', models: [], families: [] },
    { id: 'g2', name: 'Global 2', scope: 'global', enabled: true, content: 'G2', models: [], families: [] },
    { id: 'gOff', name: 'Global Off', scope: 'global', enabled: false, content: 'G_OFF', models: [], families: [] },
    { id: 'mNeon', name: 'Neon Rule', scope: 'model', enabled: true, content: 'NEON', models: ['MODEL_PLACEHOLDER_M534'], families: ['Gemini 4 Neon'] },
    { id: 'mUnk', name: 'Unknown Rule', scope: 'model', enabled: true, content: 'UNK', models: ['MODEL_CUSTOM_XYZ'], families: [] }
  ];

  // Reasoning levels Low and High both resolve to Gemini 4 Neon rule
  const neonLow = SystemPrompts.selectRules(profiles, 'MODEL_PLACEHOLDER_M534', CATALOG);
  const neonHigh = SystemPrompts.selectRules(profiles, 'MODEL_PLACEHOLDER_M532', CATALOG);
  assert.deepEqual(neonLow.map((p) => p.id), ['g1', 'g2', 'mNeon']);
  assert.deepEqual(neonHigh.map((p) => p.id), ['g1', 'g2', 'mNeon']);

  // Carbon matches only globals
  const carbon = SystemPrompts.selectRules(profiles, 'MODEL_PLACEHOLDER_M427', CATALOG);
  assert.deepEqual(carbon.map((p) => p.id), ['g1', 'g2']);

  // Unknown ID matches ONLY its explicit rule, never mapped to Neon
  const custom = SystemPrompts.selectRules(profiles, 'MODEL_CUSTOM_XYZ', CATALOG);
  assert.deepEqual(custom.map((p) => p.id), ['g1', 'g2', 'mUnk']);
  const otherUnknown = SystemPrompts.selectRules(profiles, 'MODEL_OTHER_999', CATALOG);
  assert.deepEqual(otherUnknown.map((p) => p.id), ['g1', 'g2']);

  // Orchestrator never matches model-specific rules
  const orch = SystemPrompts.selectRules(profiles, 'MODEL_ORCH', CATALOG);
  assert.deepEqual(orch.map((p) => p.id), ['g1', 'g2']);

  // Mixed families[] + unknown models[] matches BOTH known family and explicit unknown ID
  const mixedProfiles = [
    { id: 'g1', name: 'Global 1', scope: 'global', enabled: true, content: 'G1', models: [], families: [] },
    { id: 'mix1', name: 'Mixed Neon + Future', scope: 'model', enabled: true, content: 'MIX', models: ['MODEL_PLACEHOLDER_M532', 'MODEL_FUTURE_999'], families: ['Gemini 4 Neon'] }
  ];
  assert.deepEqual(SystemPrompts.selectRules(mixedProfiles, 'MODEL_PLACEHOLDER_M532', CATALOG).map((p) => p.id), ['g1', 'mix1']);
  assert.deepEqual(SystemPrompts.selectRules(mixedProfiles, 'MODEL_FUTURE_999', CATALOG).map((p) => p.id), ['g1', 'mix1']);
  assert.deepEqual(SystemPrompts.selectRules(mixedProfiles, 'MODEL_OTHER_UNKNOWN', CATALOG).map((p) => p.id), ['g1']);
});

test('buildLocalEffectivePreview composes ordered sections, real UTF-8 bytes, Plan/Execute split, and triggers 0 fetches', () => {
  const prevFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = () => { fetchCount++; throw new Error('Network/generation must never be called in preview'); };

  try {
    const cjkEmojiContent = '中文測試 🚀🔥'; // 4*3 + 1 + 2*4 = 21 UTF-8 bytes vs 9 UTF-16 code units
    assert.equal(SystemPrompts.utf8ByteLength(cjkEmojiContent), Buffer.byteLength(cjkEmojiContent, 'utf8'));
    assert.notEqual(SystemPrompts.utf8ByteLength(cjkEmojiContent), cjkEmojiContent.length);

    const profiles = [
      { id: 'g1', name: 'First Global', scope: 'global', enabled: true, content: 'Alpha', models: [], families: [] },
      { id: 'g2', name: 'Second Global', scope: 'global', enabled: true, content: cjkEmojiContent, models: [], families: [] },
      { id: 'mNeon', name: 'Neon Planner', scope: 'model', enabled: true, content: 'Plan carefully', models: ['MODEL_PLACEHOLDER_M532'], families: ['Gemini 4 Neon'] },
      { id: 'mCarbon', name: 'Carbon Exec', scope: 'model', enabled: true, content: 'Execute cleanly', models: ['MODEL_PLACEHOLDER_M427'], families: ['Gemini 4 Carbon'] }
    ];

    const preview = SystemPrompts.buildLocalEffectivePreview(profiles, CATALOG, {
      mode: 'plan_execute',
      planModel: 'MODEL_PLACEHOLDER_M532',
      executionModel: 'MODEL_PLACEHOLDER_M427',
      modelEnum: { PLACEHOLDER_M532: 532, PLACEHOLDER_M427: 427 },
      includeDraft: true,
      draftRule: {
        id: 'g2',
        name: 'Second Global (Draft)',
        scope: 'global',
        enabled: true,
        content: cjkEmojiContent + '!',
        models: [],
        families: []
      }
    });

    assert.equal(fetchCount, 0);
    assert.equal(preview.generationRequestsSent, 0);
    assert.match(preview.localOnlyNotice, /not server receipt/i);
    assert.equal(preview.plan.sections.map((s) => s.kind).join(','), 'identity,global,global,model');
    assert.equal(preview.plan.sections[2].bytes, Buffer.byteLength(cjkEmojiContent + '!', 'utf8'));
    assert.equal(preview.plan.sections[3].id, 'mNeon');
    assert.equal(preview.execution.sections[3].id, 'mCarbon');
    assert.ok(preview.dispatchTemplate.includes('GetPlanModel'));
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('computeLineDiff computes exact additions, deletions, and UTF-8 byte delta', () => {
  const diff = SystemPrompts.computeLineDiff('line1\nold2\nline3', 'line1\nnew2\nline3\nline4');
  assert.equal(diff.addedCount, 2);
  assert.equal(diff.removedCount, 1);
  assert.equal(diff.byteDelta, Buffer.byteLength('line1\nnew2\nline3\nline4', 'utf8') - Buffer.byteLength('line1\nold2\nline3', 'utf8'));
  assert.deepEqual(
    diff.lines.map((l) => `${l.type}:${l.text}`),
    ['same:line1', 'del:old2', 'add:new2', 'same:line3', 'add:line4']
  );
});

test('validateImportPayload rejects invalid schema/oversized rules and flags collisions, unknown families, and conflicts', () => {
  const existing = [
    { id: 'p1', name: 'Existing Neon', scope: 'model', enabled: true, content: 'Hi', models: ['MODEL_PLACEHOLDER_M532'], families: ['Gemini 4 Neon'] }
  ];

  assert.equal(SystemPrompts.validateImportPayload('{bad json', existing, CATALOG).ok, false);
  assert.equal(SystemPrompts.validateImportPayload(JSON.stringify({ schemaVersion: 99, profiles: [] }), existing, CATALOG).ok, false);

  const oversized = '字'.repeat(90000); // 270,000 UTF-8 bytes > 262,144
  const tooBigRes = SystemPrompts.validateImportPayload(JSON.stringify({
    schemaVersion: 3,
    profiles: [{ id: 'big', name: 'Too Big', scope: 'global', enabled: false, content: oversized, models: [], families: [] }]
  }), existing, CATALOG);
  assert.equal(tooBigRes.ok, false);
  assert.equal(tooBigRes.rows[0].blocking, true);

  const dupRes = SystemPrompts.validateImportPayload(JSON.stringify({
    schemaVersion: 3,
    profiles: [
      { id: 'dup1', name: 'A', scope: 'global', enabled: false, content: 'x', models: [], families: [] },
      { id: 'dup1', name: 'B', scope: 'global', enabled: false, content: 'y', models: [], families: [] }
    ]
  }), existing, CATALOG);
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.rows[1].action, 'duplicate_id');

  const warnRes = SystemPrompts.validateImportPayload(JSON.stringify({
    schemaVersion: 3,
    profiles: [
      { id: 'p2', name: 'Existing Neon', scope: 'model', enabled: true, content: 'ok', models: [], families: ['Gemini 4 Neon', 'Alien Model 9000'] }
    ]
  }), existing, CATALOG);
  assert.equal(warnRes.ok, true);
  assert.ok(warnRes.rows[0].warnings.some((w) => /collides/i.test(w)));
  assert.ok(warnRes.rows[0].warnings.some((w) => /Unknown family/i.test(w)));
  assert.ok(warnRes.rows[0].warnings.some((w) => /Conflict/i.test(w)));

  // Reject fractional or string schemaVersion
  assert.equal(SystemPrompts.validateImportPayload(JSON.stringify({ schemaVersion: 2.5, profiles: [] }), existing, CATALOG).ok, false);
  assert.equal(SystemPrompts.validateImportPayload(JSON.stringify({ schemaVersion: '3', profiles: [] }), existing, CATALOG).ok, false);

  // Reject enabled model rule with no families[] and no models[]
  const emptyCond = SystemPrompts.validateImportPayload(JSON.stringify({
    schemaVersion: 3,
    profiles: [{ id: 'e1', name: 'Empty Cond', scope: 'model', enabled: true, content: 'x', models: [], families: [] }]
  }), existing, CATALOG);
  assert.equal(emptyCond.ok, false);
  assert.equal(emptyCond.canCommit, false);

  // Reject Orchestrator in models[] both alone and with non-empty families[], and empty model IDs
  for (const fams of [[], ['Gemini 4 Neon']]) {
    for (const orchId of ['Orchestrator', 'MODEL_ORCHESTRATOR_HIGH']) {
      const orchMod = SystemPrompts.validateImportPayload(JSON.stringify({
        schemaVersion: 3,
        profiles: [{ id: 'om', name: 'Bad Orch', scope: 'model', enabled: true, content: 'x', models: [orchId], families: fams }]
      }), existing, CATALOG);
      assert.equal(orchMod.ok, false, `Expected models:[${orchId}] with families:${JSON.stringify(fams)} rejected`);
      assert.equal(orchMod.canCommit, false);
    }
  }
  const emptyMid = SystemPrompts.validateImportPayload(JSON.stringify({
    schemaVersion: 3,
    profiles: [{ id: 'em', name: 'Empty Mid', scope: 'model', enabled: true, content: 'x', models: ['  '], families: ['Gemini 4 Neon'] }]
  }), existing, CATALOG);
  assert.equal(emptyMid.ok, false);
  assert.equal(emptyMid.canCommit, false);

  // Recognize Java catalog aliases like MODEL_CARBON_HIGH as known (no Unknown model ID warning)
  const aliasRes = SystemPrompts.validateImportPayload(JSON.stringify({
    schemaVersion: 3,
    profiles: [{ id: 'al1', name: 'Carbon Alias', scope: 'model', enabled: false, content: 'x', models: ['MODEL_CARBON_HIGH'], families: [] }]
  }), existing, CATALOG);
  assert.equal(aliasRes.ok, true);
  assert.equal(aliasRes.canCommit, true);
  assert.equal(aliasRes.rows[0].warnings.some((w) => /Unknown model ID/i.test(w)), false);
});

test('SystemPromptsView interactive conflict chooser, cancel isolation, duplicate, and preview hooks work with 0 generation', async () => {
  let stateSlots = [];
  let cursor = 0;
  let effects = [];
  let mountedEffects = new Set();
  let cleanups = [];
  let calls = [];

  const mockProfiles = [
    { id: 'p1', name: 'Neon Primary', scope: 'model', enabled: true, content: 'First', models: ['MODEL_PLACEHOLDER_M532'], families: ['Gemini 4 Neon'], bytes: 5 },
    { id: 'p2', name: 'Neon Alt', scope: 'model', enabled: false, content: 'Second', models: ['MODEL_PLACEHOLDER_M534'], families: ['Gemini 4 Neon'], bytes: 6 }
  ];

  globalThis.window = {
    __agyModelCatalog: ModelCatalog,
    __agySettingsUI: SettingsUIMod,
    __AG_CSRF__: '',
    Android: {
      getSystemPromptsAsync(tk, reqId) {
        calls.push({ method: 'getSystemPromptsAsync' });
        queueMicrotask(() => globalThis.window.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          schemaVersion: 3,
          modelCatalog: CATALOG.slice(0, 3),
          active: 'default',
          profiles: mockProfiles.map((p) => ({ ...p })),
          protectedIdentity: SystemPrompts.DEFAULT_PROTECTED_IDENTITY
        })));
      },
      applySystemPromptAsync(tk, payloadJson, reqId) {
        const req = JSON.parse(payloadJson);
        calls.push({ method: 'applySystemPromptAsync', req });
        if (req.enabled && !req.disableConflictIds) {
          queueMicrotask(() => globalThis.window.__agyEnvCb(reqId, JSON.stringify({
            ok: false,
            code: 'CONFLICT_MODEL_FAMILY',
            error: 'Model family Gemini 4 Neon already enabled by Neon Primary; disable it first',
            conflicts: [{ family: 'Gemini 4 Neon', conflictingProfileId: 'p1', conflictingProfileName: 'Neon Primary' }]
          })));
          return;
        }
        if (req.disableConflictIds) {
          req.disableConflictIds.forEach((cid) => {
            const c = mockProfiles.find((x) => x.id === cid);
            if (c) c.enabled = false;
          });
        }
        const target = mockProfiles.find((x) => x.id === req.id);
        if (target) target.enabled = req.enabled;
        queueMicrotask(() => globalThis.window.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          schemaVersion: 3,
          modelCatalog: CATALOG.slice(0, 3),
          active: 'default',
          profiles: mockProfiles.map((p) => ({ ...p })),
          protectedIdentity: SystemPrompts.DEFAULT_PROTECTED_IDENTITY
        })));
      },
      saveSystemPromptAsync(tk, payloadJson, reqId) {
        calls.push({ method: 'saveSystemPromptAsync', payloadJson });
        queueMicrotask(() => globalThis.window.__agyEnvCb(reqId, JSON.stringify({ ok: true, schemaVersion: 3, modelCatalog: CATALOG.slice(0, 3), profiles: mockProfiles })));
      }
    }
  };
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(url.includes('SendUserCascadeMessage') || url.includes('StartBattleMode'), false);
    return { ok: true, json: async () => ({ userStatus: { cascadeModelConfigData: { clientModelConfigs: [] } } }) };
  };

  const E = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true) };
    },
    Fragment: (p) => p.children,
    useState(init) {
      const idx = cursor++;
      if (!(idx in stateSlots)) stateSlots[idx] = typeof init === 'function' ? init() : init;
      return [stateSlots[idx], (v) => { stateSlots[idx] = typeof v === 'function' ? v(stateSlots[idx]) : v; }];
    },
    useEffect(fn, deps) {
      const idx = cursor;
      if (!deps || deps.length === 0) {
        if (!mountedEffects.has(idx)) {
          mountedEffects.add(idx);
          effects.push(fn);
        }
      }
    },
    useRef(init) { return { current: init }; },
    useId() { return 'sp-id'; }
  };

  function resolve(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(resolve);
    if (typeof node.type === 'function') return resolve(node.type({ ...(node.props || {}), children: node.children }));
    return { ...node, children: (node.children || []).map(resolve) };
  }
  function render() {
    cursor = 0;
    const tree = resolve(SystemPrompts.renderSystemPrompts({ E, YU: (p) => E.createElement('div', null, p.children) }));
    const pending = effects.splice(0, effects.length);
    pending.forEach((fn) => {
      const c = fn();
      if (typeof c === 'function') cleanups.push(c);
    });
    return tree;
  }
  function findAll(node, pred, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) { node.forEach((n) => findAll(n, pred, out)); return out; }
    if (pred(node)) out.push(node);
    (node.children || []).forEach((c) => findAll(c, pred, out));
    return out;
  }

  try {
    render();
    await new Promise((r) => setTimeout(r, 20));
    let tree = render();

    // 1. Existing cards & ToggleRow switch hooks
    const toggles = findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-enabled');
    assert.equal(toggles.length, 2);
    assert.equal(toggles[0].props.role, 'switch');
    assert.equal(toggles[0].props['aria-checked'], true);
    assert.equal(toggles[1].props['aria-checked'], false);

    // 2. Toggle conflicting rule p2 -> conflict dialog opens AND error stays populated
    toggles[1].props.onClick();
    await new Promise((r) => setTimeout(r, 20));
    tree = render();

    const errBanner = findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-error')[0];
    assert.match(JSON.stringify(errBanner), /already enabled by/i);
    const conflictDialog = findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-conflict-dialog')[0];
    assert.ok(conflictDialog);
    assert.equal(mockProfiles[0].enabled, true);
    assert.equal(mockProfiles[1].enabled, false);

    // 3. Switch to this rule (disable old)
    const switchBtn = findAll(conflictDialog, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-conflict-switch')[0];
    switchBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 20));
    tree = render();
    assert.equal(mockProfiles[0].enabled, false);
    assert.equal(mockProfiles[1].enabled, true);

    // 4. Duplicate opens unsaved editor with enabled: false & Cancel discards without saving
    const dupBtn = findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-duplicate')[0];
    dupBtn.props.onClick();
    tree = render();
    const scopeEl = findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-scope')[0];
    assert.equal(scopeEl.props['data-value'], 'model');
    const cancelBtn = findAll(tree, (n) => n.type === 'button' && n.children.includes('Cancel'))[0];
    cancelBtn.props.onClick();
    tree = render();
    assert.equal(calls.some((c) => c.method === 'saveSystemPromptAsync'), false);

    // 5. Preview notice exists when preview section is expanded
    const previewSection = findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-preview-section')[0];
    const previewExpandBtn = findAll(previewSection, (n) => n.type === 'button' && n.props['aria-expanded'] === false)[0];
    previewExpandBtn.props.onClick();
    tree = render();
    const notice = findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-preview-notice')[0];
    assert.ok(notice);
    assert.match(JSON.stringify(notice), /Zero generation requests sent/);
  } finally {
    cleanups.forEach((c) => c());
    globalThis.fetch = prevFetch;
    delete globalThis.window;
  }
});

test('React-faithful fiber reconciler preserves SettingsUI component identities, DOM connectedness, DetailSection state, and sends rawJson on import', async () => {
  const calls = [];
  const mockProfiles = [
    { id: 'p1', name: 'Neon Primary', scope: 'model', enabled: true, content: 'First', models: ['MODEL_PLACEHOLDER_M532'], families: ['Gemini 4 Neon'], bytes: 5 }
  ];

  globalThis.window = {
    __agyModelCatalog: ModelCatalog,
    __agySettingsUI: SettingsUIMod,
    __AG_CSRF__: '',
    Android: {
      getSystemPromptsAsync(tk, reqId) {
        calls.push({ method: 'getSystemPromptsAsync' });
        queueMicrotask(() => globalThis.window.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          schemaVersion: 3,
          modelCatalog: CATALOG.slice(0, 3),
          active: 'default',
          profiles: mockProfiles.map((p) => ({ ...p })),
          protectedIdentity: SystemPrompts.DEFAULT_PROTECTED_IDENTITY
        })));
      },
      previewSystemPromptsImportAsync(tk, payloadJson, reqId) {
        const req = JSON.parse(payloadJson);
        calls.push({ method: 'previewSystemPromptsImportAsync', req });
        queueMicrotask(() => globalThis.window.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          rows: [{ index: 0, id: 'imp-1', name: 'Imported Rule', action: 'create', blocking: false, warnings: [] }]
        })));
      },
      commitSystemPromptsImportAsync(tk, payloadJson, reqId) {
        const req = JSON.parse(payloadJson);
        calls.push({ method: 'commitSystemPromptsImportAsync', req });
        queueMicrotask(() => globalThis.window.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          schemaVersion: 3,
          modelCatalog: CATALOG.slice(0, 3),
          active: 'default',
          profiles: mockProfiles.map((p) => ({ ...p })),
          protectedIdentity: SystemPrompts.DEFAULT_PROTECTED_IDENTITY
        })));
      }
    }
  };
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(url.includes('SendUserCascadeMessage') || url.includes('StartBattleMode'), false);
    return { ok: true, json: async () => ({ userStatus: { cascadeModelConfigData: { clientModelConfigs: [] } } }) };
  };

  function createFiberReconciler({ withUseMemo }) {
    let activeFiber = null;
    let hookCursor = 0;
    let idSeq = 0;
    let pendingEffects = [];
    let rootFiber = null;

    function depsEqual(prevDeps, nextDeps) {
      if (!Array.isArray(prevDeps) || !Array.isArray(nextDeps) || prevDeps.length !== nextDeps.length) return false;
      for (let i = 0; i < prevDeps.length; i++) {
        if (!Object.is(prevDeps[i], nextDeps[i])) return false;
      }
      return true;
    }

    function disconnectFiber(fiber) {
      if (!fiber) return;
      if (fiber.kind === 'host' && fiber.dom) {
        fiber.dom.isConnected = false;
        (fiber.children || []).forEach(disconnectFiber);
      } else if (fiber.kind === 'text' && fiber.dom) {
        fiber.dom.isConnected = false;
      } else if (fiber.kind === 'func') {
        for (const h of fiber.hooks || []) {
          if (h && h.kind === 'effect' && typeof h.cleanup === 'function') {
            h.cleanup();
            h.cleanup = null;
          }
        }
        disconnectFiber(fiber.child);
      } else if (fiber.kind === 'list') {
        (fiber.children || []).forEach(disconnectFiber);
      }
    }

    const E = {
      createElement(type, props, ...children) {
        return { type, props: props || {}, children };
      },
      Fragment: (p) => p.children,
      useState(init) {
        const fiber = activeFiber;
        const idx = hookCursor++;
        if (idx >= fiber.hooks.length) {
          fiber.hooks.push({ kind: 'state', value: typeof init === 'function' ? init() : init });
        }
        const slot = fiber.hooks[idx];
        return [slot.value, (v) => { slot.value = typeof v === 'function' ? v(slot.value) : v; }];
      },
      useRef(init) {
        const fiber = activeFiber;
        const idx = hookCursor++;
        if (idx >= fiber.hooks.length) {
          fiber.hooks.push({ kind: 'ref', current: init });
        }
        return fiber.hooks[idx];
      },
      useId() {
        const fiber = activeFiber;
        const idx = hookCursor++;
        if (idx >= fiber.hooks.length) {
          fiber.hooks.push({ kind: 'id', value: 'fiber-id-' + (++idSeq) });
        }
        return fiber.hooks[idx].value;
      },
      useEffect(fn, deps) {
        const fiber = activeFiber;
        const idx = hookCursor++;
        const prev = fiber.hooks[idx];
        const changed = !prev || !deps || !depsEqual(prev.deps, deps);
        if (!prev) {
          fiber.hooks[idx] = { kind: 'effect', deps: deps ? deps.slice() : null, cleanup: null };
        } else {
          prev.deps = deps ? deps.slice() : null;
        }
        if (changed) {
          const slot = fiber.hooks[idx];
          pendingEffects.push(() => {
            if (typeof slot.cleanup === 'function') slot.cleanup();
            const c = fn();
            slot.cleanup = typeof c === 'function' ? c : null;
          });
        }
      }
    };
    if (withUseMemo) {
      E.useMemo = function useMemo(factory, deps) {
        const fiber = activeFiber;
        const idx = hookCursor++;
        const prev = fiber.hooks[idx];
        if (prev && prev.kind === 'memo' && deps && depsEqual(prev.deps, deps)) {
          return prev.value;
        }
        const value = factory();
        fiber.hooks[idx] = { kind: 'memo', deps: deps ? deps.slice() : null, value };
        return value;
      };
    }

    function reconcileList(nextArr, prevArr) {
      const oldList = Array.isArray(prevArr) ? prevArr : [];
      const used = new Set();
      const byKey = new Map();
      oldList.forEach((f, idx) => {
        if (f && f.key !== undefined && f.key !== null) byKey.set(f.key, { fiber: f, idx });
      });
      const nextFibers = [];
      const nextDoms = [];
      nextArr.forEach((childEl, idx) => {
        const key = childEl && typeof childEl === 'object' && !Array.isArray(childEl) && childEl.props
          ? childEl.props.key
          : undefined;
        let match = null;
        if (key !== undefined && key !== null && byKey.has(key)) {
          const hit = byKey.get(key);
          used.add(hit.idx);
          match = hit.fiber;
        } else if (idx < oldList.length && !used.has(idx) && (oldList[idx]?.key === undefined || oldList[idx]?.key === null)) {
          used.add(idx);
          match = oldList[idx];
        }
        const res = reconcileNode(childEl, match, key);
        nextFibers.push(res.fiber);
        if (Array.isArray(res.dom)) nextDoms.push(...res.dom);
        else if (res.dom !== null && res.dom !== undefined) nextDoms.push(res.dom);
      });
      oldList.forEach((f, idx) => {
        if (!used.has(idx)) disconnectFiber(f);
      });
      return { fiber: { kind: 'list', children: nextFibers }, dom: nextDoms };
    }

    function reconcileNode(el, prevFiber, key) {
      if (el === null || el === undefined || typeof el === 'boolean') {
        if (prevFiber) disconnectFiber(prevFiber);
        return { fiber: null, dom: null };
      }
      if (Array.isArray(el)) {
        return reconcileList(el, prevFiber && prevFiber.kind === 'list' ? prevFiber.children : []);
      }
      if (typeof el === 'string' || typeof el === 'number') {
        const text = String(el);
        if (prevFiber && prevFiber.kind === 'text') {
          prevFiber.text = text;
          prevFiber.dom.text = text;
          return { fiber: prevFiber, dom: prevFiber.dom };
        }
        if (prevFiber) disconnectFiber(prevFiber);
        const dom = { nodeType: 3, text, isConnected: true };
        return { fiber: { kind: 'text', key, text, dom }, dom };
      }
      if (typeof el.type === 'function') {
        const sameType = prevFiber && prevFiber.kind === 'func' && prevFiber.type === el.type;
        if (!sameType && prevFiber) disconnectFiber(prevFiber);
        const fiber = sameType
          ? { kind: 'func', type: el.type, key, hooks: prevFiber.hooks, child: prevFiber.child }
          : { kind: 'func', type: el.type, key, hooks: [], child: null };
        const prevActive = activeFiber;
        const prevCursor = hookCursor;
        activeFiber = fiber;
        hookCursor = 0;
        let out;
        try {
          out = el.type({ ...(el.props || {}), children: el.children });
        } finally {
          activeFiber = prevActive;
          hookCursor = prevCursor;
        }
        const childRes = reconcileNode(out, sameType ? prevFiber.child : null);
        fiber.child = childRes.fiber;
        return { fiber, dom: childRes.dom };
      }
      const sameHost = prevFiber && prevFiber.kind === 'host' && prevFiber.type === el.type;
      if (!sameHost && prevFiber) disconnectFiber(prevFiber);
      const dom = sameHost
        ? prevFiber.dom
        : { tag: el.type, props: {}, children: [], isConnected: true };
      dom.props = { ...(el.props || {}) };
      const childRes = reconcileList(el.children || [], sameHost ? prevFiber.children : []);
      dom.children = childRes.dom;
      return { fiber: { kind: 'host', type: el.type, key, dom, children: childRes.fiber.children }, dom };
    }

    function render(getElement) {
      const res = reconcileNode(getElement(E), rootFiber);
      rootFiber = res.fiber;
      const fx = pendingEffects.splice(0, pendingEffects.length);
      fx.forEach((fn) => fn());
      return { dom: res.dom, rootFiber };
    }

    function findDomAll(node, pred, out = []) {
      if (!node || typeof node !== 'object') return out;
      if (Array.isArray(node)) { node.forEach((n) => findDomAll(n, pred, out)); return out; }
      if (pred(node)) out.push(node);
      (node.children || []).forEach((c) => findDomAll(c, pred, out));
      return out;
    }

    function findFibers(fiber, pred, out = []) {
      if (!fiber || typeof fiber !== 'object') return out;
      if (pred(fiber)) out.push(fiber);
      if (fiber.child) findFibers(fiber.child, pred, out);
      if (Array.isArray(fiber.children)) fiber.children.forEach((c) => findFibers(c, pred, out));
      return out;
    }

    return {
      E,
      render,
      findDomAll,
      findFibers,
      cleanup() { disconnectFiber(rootFiber); rootFiber = null; }
    };
  }

  try {
    for (const withUseMemo of [true, false]) {
      const rec = createFiberReconciler({ withUseMemo });
      const DummyYU = (p) => rec.E.createElement('div', null, p.children);
      // Simulate web/patch_main.py:441 creating a brand-new deps object wrapper on every render
      const renderApp = () => rec.render((E) => SystemPrompts.renderSystemPrompts({ E, YU: DummyYU }));

      renderApp();
      await new Promise((r) => setTimeout(r, 20));
      let snap = renderApp();

      // (iii) Expand Preview DetailSection (defaultCollapsed: true) and verify it stays expanded across re-renders
      const previewSection1 = rec.findDomAll(snap.dom, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-preview-section')[0];
      const previewExpandBtn = rec.findDomAll(previewSection1, (d) => d.tag === 'button' && d.props['aria-expanded'] === false)[0];
      previewExpandBtn.props.onClick();
      snap = renderApp();
      assert.ok(rec.findDomAll(snap.dom, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-preview-notice')[0]);

      // Open + New Prompt InlineEditor
      const addBtn = rec.findDomAll(snap.dom, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-add-btn')[0];
      addBtn.props.onClick();
      snap = renderApp();

      const ed1 = rec.findDomAll(snap.dom, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-editor')[0];
      const cancelBtn1 = rec.findDomAll(ed1, (d) => d.tag === 'button' && (d.children || []).some((c) => c === 'Cancel' || (c && c.text === 'Cancel')))[0];
      const nameInput1 = rec.findDomAll(ed1, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-name-input')[0];
      const contentInput1 = rec.findDomAll(ed1, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-content-input')[0];

      const captureTypes = (rootFiber) => {
        const names = ['InlineEditor', 'DetailSection', 'SettingsSelect', 'ToggleRow', 'ActionButton'];
        const map = {};
        for (const n of names) {
          const hit = rec.findFibers(rootFiber, (f) => f.kind === 'func' && f.type && f.type.name === n)[0];
          assert.ok(hit, `Missing fiber for ${n}`);
          map[n] = hit.type;
        }
        return map;
      };
      const types1 = captureTypes(snap.rootFiber);

      // (i) Type into name & content inputs and re-render with fresh deps wrappers
      nameInput1.props.onChange({ target: { value: 'New prompt cancel check' } });
      snap = renderApp();
      contentInput1.props.onChange({ target: { value: 'Draft content' } });
      snap = renderApp();

      const types2 = captureTypes(snap.rootFiber);
      for (const [compName, fn1] of Object.entries(types1)) {
        assert.equal(types2[compName], fn1, `${compName} .type changed across keystrokes/fresh deps (withUseMemo=${withUseMemo})`);
      }

      // (ii) Editor DOM & Cancel button stayed connected; previously captured Cancel handler closes editor
      assert.equal(ed1.isConnected, true);
      assert.equal(cancelBtn1.isConnected, true);
      assert.equal(rec.findDomAll(snap.dom, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-editor')[0], ed1);
      // (iii) Preview DetailSection stayed expanded across typing/re-renders
      assert.ok(rec.findDomAll(snap.dom, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-preview-notice')[0]);

      cancelBtn1.props.onClick();
      snap = renderApp();
      assert.equal(rec.findDomAll(snap.dom, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-editor').length, 0);

      if (withUseMemo) {
        // (iv) Interactive Import UI helper sends { rawJson: ... } matching PromptManager.extractImportSource()
        const portSection = rec.findDomAll(snap.dom, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-portability-section')[0];
        const portExpandBtn = rec.findDomAll(portSection, (d) => d.tag === 'button' && d.props['aria-expanded'] === false)[0];
        portExpandBtn.props.onClick();
        snap = renderApp();

        const importPayload = JSON.stringify({
          schemaVersion: 3,
          profiles: [{ id: 'imp-1', name: 'Imported Rule', scope: 'global', enabled: false, content: 'Hello', models: [], families: [] }]
        });
        const importInput = rec.findDomAll(snap.dom, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-import-input')[0];
        importInput.props.onChange({ target: { value: importPayload } });
        snap = renderApp();

        const previewBtn = rec.findDomAll(snap.dom, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-import-preview-btn')[0];
        previewBtn.props.onClick();
        await new Promise((r) => setTimeout(r, 20));
        snap = renderApp();

        const previewCall = calls.find((c) => c.method === 'previewSystemPromptsImportAsync');
        assert.ok(previewCall);
        assert.equal(previewCall.req.rawJson, importPayload);
        assert.equal(previewCall.req.json, undefined);

        const commitBtn = rec.findDomAll(snap.dom, (d) => d.props && d.props['data-testid'] === 'agy-sysprompt-import-commit-btn')[0];
        assert.ok(commitBtn);
        commitBtn.props.onClick();
        await new Promise((r) => setTimeout(r, 20));
        snap = renderApp();

        const commitCall = calls.find((c) => c.method === 'commitSystemPromptsImportAsync');
        assert.ok(commitCall);
        assert.equal(commitCall.req.rawJson, importPayload);
        assert.equal(commitCall.req.json, undefined);
      }
      rec.cleanup();
    }
  } finally {
    globalThis.fetch = prevFetch;
    delete globalThis.window;
  }
});

test('SystemPromptsView hides agy-sysprompt-import-commit-btn and surfaces error when Java dry-run returns canCommit=false or localCheck fails', async () => {
  const prevFetch = globalThis.fetch;
  let serverPreviewResponse = {
    ok: true,
    valid: false,
    canCommit: false,
    items: [{ index: 0, id: 'p-bad', name: 'Conflict Rule', scope: 'model', enabled: true, bytes: 5, action: 'create', errors: ['CONFLICT_MODEL_FAMILY'], warnings: [] }],
    errors: ['Model family Gemini 4 Neon already enabled'],
    conflicts: [{ family: 'Gemini 4 Neon', conflictingProfileId: 'p1', conflictingProfileName: 'Neon Primary' }]
  };

  globalThis.window = {
    __agyModelCatalog: ModelCatalog,
    __agySettingsUI: SettingsUIMod,
    __AG_CSRF__: '',
    Android: {
      getSystemPromptsAsync(tk, reqId) {
        queueMicrotask(() => globalThis.window.__agyEnvCb(reqId, JSON.stringify({
          ok: true,
          schemaVersion: 3,
          modelCatalog: CATALOG.slice(0, 3),
          active: 'default',
          profiles: [{ id: 'p1', name: 'Neon Primary', scope: 'model', enabled: true, content: 'First', models: ['MODEL_PLACEHOLDER_M532'], families: ['Gemini 4 Neon'], bytes: 5 }],
          protectedIdentity: SystemPrompts.DEFAULT_PROTECTED_IDENTITY
        })));
      },
      previewSystemPromptsImportAsync(tk, payloadJson, reqId) {
        queueMicrotask(() => globalThis.window.__agyEnvCb(reqId, JSON.stringify(serverPreviewResponse)));
      }
    }
  };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ userStatus: { cascadeModelConfigData: { clientModelConfigs: [] } } }) });

  let stateSlots = [];
  let cursor = 0;
  let effects = [];
  let mounted = new Set();
  const E = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true) };
    },
    Fragment: (p) => p.children,
    useState(init) {
      const idx = cursor++;
      if (!(idx in stateSlots)) stateSlots[idx] = typeof init === 'function' ? init() : init;
      return [stateSlots[idx], (v) => { stateSlots[idx] = typeof v === 'function' ? v(stateSlots[idx]) : v; }];
    },
    useEffect(fn, deps) {
      const idx = cursor;
      if (!deps || deps.length === 0) {
        if (!mounted.has(idx)) { mounted.add(idx); effects.push(fn); }
      }
    },
    useRef(init) { return { current: init }; },
    useId() { return 'imp-gate-id'; }
  };
  function resolve(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(resolve);
    if (typeof node.type === 'function') return resolve(node.type({ ...(node.props || {}), children: node.children }));
    return { ...node, children: (node.children || []).map(resolve) };
  }
  function render() {
    cursor = 0;
    const tree = resolve(SystemPrompts.renderSystemPrompts({ E, YU: (p) => E.createElement('div', null, p.children) }));
    effects.splice(0, effects.length).forEach((fn) => fn());
    return tree;
  }
  function findAll(node, pred, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) { node.forEach((n) => findAll(n, pred, out)); return out; }
    if (pred(node)) out.push(node);
    (node.children || []).forEach((c) => findAll(c, pred, out));
    return out;
  }

  try {
    render();
    await new Promise((r) => setTimeout(r, 20));
    let tree = render();

    const portSection = findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-portability-section')[0];
    const portExpandBtn = findAll(portSection, (n) => n.type === 'button' && n.props['aria-expanded'] === false)[0];
    portExpandBtn.props.onClick();
    tree = render();

    const conflictPayload = JSON.stringify({
      schemaVersion: 3,
      profiles: [{ id: 'p-bad', name: 'Conflict Rule', scope: 'model', enabled: true, content: 'Hello', models: [], families: ['Gemini 4 Neon'] }]
    });
    findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-import-input')[0].props.onChange({ target: { value: conflictPayload } });
    tree = render();
    findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-import-preview-btn')[0].props.onClick();
    await new Promise((r) => setTimeout(r, 20));
    tree = render();

    assert.equal(findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-import-commit-btn').length, 0);
    const errBanner = findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-error')[0];
    assert.match(JSON.stringify(errBanner), /Model family Gemini 4 Neon already enabled/);

    // Also verify localCheck failure hides commit button
    const badLocalPayload = JSON.stringify({
      schemaVersion: 3,
      profiles: [{ id: 'o1', name: 'Orch', scope: 'model', enabled: true, content: 'Hello', models: ['MODEL_ORCHESTRATOR_HIGH'], families: [] }]
    });
    findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-import-input')[0].props.onChange({ target: { value: badLocalPayload } });
    tree = render();
    findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-import-preview-btn')[0].props.onClick();
    tree = render();
    assert.equal(findAll(tree, (n) => n.props && n.props['data-testid'] === 'agy-sysprompt-import-commit-btn').length, 0);
  } finally {
    globalThis.fetch = prevFetch;
    delete globalThis.window;
  }
});
