import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '../..');
const MODEL_CATALOG_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/model_catalog.js');
const USAGE_ANALYTICS_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/usage_analytics.js');
const CONTEXT_POWERTOOLS_PATH = path.join(ROOT, 'web/src/patches/web_optimizations/context_powertools.js');

const ModelCatalog = require(MODEL_CATALOG_PATH);

test('mergeCatalogs merges live GetUserStatus, groupedModels, fallback, and historical events', () => {
  const liveConfigs = [
    { label: 'Gemini 4 Neon (Low)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M534' }, modelId: 'gemini-4-neon-low', disabled: false },
    { label: 'Gemini 4 Neon (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M532' }, modelId: 'gemini-4-neon-high', disabled: false },
    { label: 'Claude Opus 4.6 (Thinking)', modelOrAlias: { model: 'MODEL_CLAUDE_OPUS' }, modelId: 'claude-opus-4-6-thinking', disabled: false },
    { label: 'GPT-OSS 120B', modelOrAlias: { model: 'MODEL_GPT_OSS' }, modelId: 'gpt-oss-120b', disabled: true }
  ];
  const groupedModels = {
    neon: {
      displayName: 'Gemini 4 Neon',
      supportedThinkingLevels: [
        { thinkingSuffix: 'low' },
        { thinkingSuffix: 'medium' },
        { thinkingSuffix: 'high' },
        { thinkingSuffix: 'extra high' },
        { thinkingSuffix: 'max' }
      ]
    }
  };
  const historical = {
    ev1: { id: 'ev1', model: 'Hydrogen', modelId: '', at: Date.now(), input: 10, output: 5, cacheRead: 0, cacheWrite: 0 },
    ev2: { id: 'ev2', model: 'Vendor Mystery 9B', modelId: 'MODEL_MYSTERY_9B', at: Date.now(), input: 20, output: 10, cacheRead: 0, cacheWrite: 0 }
  };

  const merged = ModelCatalog.mergeCatalogs(liveConfigs, groupedModels, ModelCatalog.DEFAULT_FALLBACK_CATALOG, historical);
  const neon = ModelCatalog.resolveModel('MODEL_PLACEHOLDER_M534', merged);
  assert.equal(neon.familyId, 'gemini-4-neon');
  assert.equal(neon.displayName, 'Gemini 4 Neon');
  assert.equal(neon.provider, 'gemini');
  assert.equal(neon.availability, 'available');
  assert.deepEqual(neon.supportedReasoningLevels, ['low', 'medium', 'high', 'xhigh', 'max']);

  const claude = ModelCatalog.resolveModel('MODEL_CLAUDE_OPUS', merged);
  assert.equal(claude.provider, 'claude');
  assert.equal(claude.quotaGroup, 'thirdparty');
  assert.equal(claude.availability, 'available');
  assert.equal(claude.isUnknown, false);

  const gpt = ModelCatalog.resolveModel('MODEL_GPT_OSS', merged);
  assert.equal(gpt.provider, 'openai');
  assert.equal(gpt.quotaGroup, 'thirdparty');
  assert.equal(gpt.availability, 'disabled');
});

test('listPromptFamilies merges reasoning levels without duplicates and excludes Orchestrator & unknown', () => {
  const liveConfigs = [
    { label: 'Gemini 4 Neon (Low)', modelOrAlias: { model: 'MODEL_NEON_LOW' } },
    { label: 'Gemini 4 Neon (Medium)', modelOrAlias: { model: 'MODEL_NEON_MED' } },
    { label: 'Gemini 4 Neon (High)', modelOrAlias: { model: 'MODEL_NEON_HIGH' } },
    { label: 'Gemini 4 Neon (Extra High)', modelOrAlias: { model: 'MODEL_NEON_XHIGH' } },
    { label: 'Gemini 4 Neon (Max)', modelOrAlias: { model: 'MODEL_NEON_MAX' } },
    { label: 'Orchestrator (Neon)', modelOrAlias: { model: 'MODEL_ORCH_NEON' } },
    { label: 'Orchestrator', modelOrAlias: { model: 'MODEL_ORCH' }, modelId: 'gemini-pro-orchestrator' },
    { label: 'Coordinator', modelOrAlias: { model: 'MODEL_COORD' }, modelId: 'gemini-pro-coordinator' }
  ];
  const idx = ModelCatalog.mergeCatalogs(liveConfigs, null, []);
  const families = ModelCatalog.listPromptFamilies(idx);

  assert.equal(families.length, 1);
  assert.equal(families[0].displayName, 'Gemini 4 Neon');
  assert.equal(families[0].ids.length, 5);
  assert.deepEqual(families[0].supportedReasoningLevels, ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.equal(families.some((f) => /orchestrator|coordinator/i.test(f.displayName)), false);
  assert.equal(ModelCatalog.isOrchestrator('gemini-pro-orchestrator-neon'), true);
  assert.equal(ModelCatalog.isOrchestrator('gemini-pro-coordinator'), true);
});

test('unknown model IDs are preserved raw and never mapped to another family', () => {
  const idx = ModelCatalog.mergeCatalogs([], null, ModelCatalog.DEFAULT_FALLBACK_CATALOG);
  const unknown = ModelCatalog.resolveModel('MODEL_UNKNOWN_999', idx);
  assert.equal(unknown.isUnknown, true);
  assert.equal(unknown.rawId, 'MODEL_UNKNOWN_999');
  assert.equal(unknown.familyId, 'unknown:MODEL_UNKNOWN_999');
  assert.equal(unknown.displayName, 'MODEL_UNKNOWN_999');
  assert.equal(unknown.provider, 'unknown');
  assert.equal(unknown.quotaGroup, null);
});

test('quotaGroup is strictly independent of familyId', () => {
  const geminiEntry = ModelCatalog.resolveModel('MODEL_PLACEHOLDER_M532');
  const customBucketOverride = ModelCatalog.resolveQuotaGroup(
    { ...geminiEntry, quotaGroup: null, quotaInfo: { bucketId: '3p-weekly' } }
  );
  assert.equal(geminiEntry.familyId, 'gemini-4-neon');
  assert.equal(geminiEntry.quotaGroup, 'gemini');
  assert.equal(customBucketOverride, 'thirdparty');

  const claudeEntry = ModelCatalog.makeCanonicalEntry
    ? null
    : ModelCatalog.resolveModel({ id: 'MODEL_C4', label: 'Claude 4 Sonnet' }, ModelCatalog.mergeCatalogs([{ id: 'MODEL_C4', label: 'Claude 4 Sonnet' }], null, []));
  assert.equal(claudeEntry.familyId, 'claude-4-sonnet');
  assert.equal(claudeEntry.quotaGroup, 'thirdparty');
});

test('usage_analytics.js and context_powertools.js consume shared ModelCatalog consistently in VM', () => {
  const stored = {};
  const windowObj = { __agI18n: { getLang: () => 'en' } };
  const context = {
    window: windowObj,
    localStorage: { getItem: (k) => stored[k] || null, setItem: (k, v) => { stored[k] = v; } },
    Date,
    Intl,
    Set,
    Map,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(MODEL_CATALOG_PATH, 'utf8'), context);
  vm.runInContext(fs.readFileSync(USAGE_ANALYTICS_PATH, 'utf8'), context);
  vm.runInContext(fs.readFileSync(CONTEXT_POWERTOOLS_PATH, 'utf8'), context);

  const catalog = [
    { label: 'Gemini 4 Neon (Low)', modelOrAlias: { model: 'MODEL_NEON_LOW' } },
    { label: 'Gemini 4 Neon (High)', modelOrAlias: { model: 'MODEL_NEON_HIGH' } },
    { label: 'Claude Sonnet 4.5 (Thinking)', modelOrAlias: { model: 'MODEL_CLAUDE_S45' } },
    { label: 'Orchestrator (Neon)', modelOrAlias: { model: 'MODEL_ORCH' } }
  ];
  const opts = windowObj.__agyUsageAnalytics.modelOptions(catalog, {
    e1: { id: 'e1', at: Date.now(), model: 'Unrecognized Custom 7B', modelId: 'MODEL_CUSTOM_7B', input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }
  });

  assert.equal(opts.filter((o) => o.label === 'Gemini 4 Neon').length, 1);
  assert.equal(opts.some((o) => /orchestrator/i.test(o.label)), false);
  const unknownOpt = opts.find((o) => o.ids.includes('MODEL_CUSTOM_7B'));
  assert.ok(unknownOpt);
  assert.equal(unknownOpt.value, 'unknown:MODEL_CUSTOM_7B');

  assert.equal(windowObj.__agyContextPowertools.shortModelName('Gemini 4 Neon (High)'), 'Neon');
  const ident = windowObj.__agyContextPowertools.modelIdentity('Gemini 4 Neon (Extra High)');
  assert.equal(ident.id, 'gemini-4-neon');
  assert.equal(ident.effort, 'xhigh');
});

test('DEFAULT_FALLBACK_CATALOG preserves 14 entries and all 28 Java catalog aliases resolve consistently', () => {
  assert.equal(ModelCatalog.DEFAULT_FALLBACK_CATALOG.length, 14);
  const allAliases = [];
  for (const entry of ModelCatalog.DEFAULT_FALLBACK_CATALOG) {
    assert.ok(Array.isArray(entry.aliases) && entry.aliases.length === 2, `Missing 2 aliases on ${entry.id}`);
    for (const a of entry.aliases) {
      allAliases.push({ alias: a, entry });
    }
  }
  assert.equal(allAliases.length, 28);

  const emptyIdx = ModelCatalog.mergeCatalogs([], null, []);
  for (const { alias, entry } of allAliases) {
    for (const resolved of [ModelCatalog.resolveModel(alias), ModelCatalog.resolveModel(alias, emptyIdx)]) {
      assert.equal(resolved.isUnknown, false, `Expected ${alias} not to be unknown`);
      assert.equal(resolved.familyId, entry.familyId);
      assert.equal(resolved.displayName, entry.displayName);
      assert.equal(resolved.provider, 'gemini');
      assert.equal(resolved.quotaGroup, 'gemini');
      assert.equal(resolved.reasoningLevel, entry.reasoningLevel);
    }
  }
});

test('isOrchestrator symmetry matches Java PromptManager.isOrchestrator', () => {
  for (const target of [
    'Orchestrator',
    'orchestrator (High)',
    'gemini-pro-coordinator',
    'gemini-pro-orchestrator',
    'gemini-pro-orchestrator-v2',
    'MODEL_ORCHESTRATOR',
    'MODEL_ORCHESTRATOR_HIGH',
    'model_orchestrator-v2',
    'model_gemini_pro_coordinator',
    'model_gemini_pro_orchestrator_v2'
  ]) {
    assert.equal(ModelCatalog.isOrchestrator(target), true, `Expected isOrchestrator(${target}) === true`);
  }
  assert.equal(ModelCatalog.isOrchestrator('MODEL_ORCHESTRATED_FOO'), false);
  assert.equal(ModelCatalog.isOrchestrator('Gemini 4 Neon (High)'), false);
});
