/**
 * patches/web_optimizations/model_catalog.js
 *
 * Canonical ModelCatalog shared across System Prompts, Chat Model Selector,
 * Context Powertools, and Usage Analytics.
 *
 * Exports window.__agyModelCatalog (browser) and module.exports (Node tests).
 */
function __agyInitModelCatalog() {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});

  var EFFORT_ORDER = ['off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

  var EFFORT_ALIAS_MAP = {
    off: 'off',
    none: 'none',
    minimal: 'minimal',
    low: 'low',
    medium: 'medium',
    med: 'medium',
    high: 'high',
    xhigh: 'xhigh',
    extra: 'xhigh',
    'extra high': 'xhigh',
    'extra-high': 'xhigh',
    'extra_high': 'xhigh',
    max: 'max',
    '關閉': 'off',
    '極簡': 'minimal',
    '极简': 'minimal',
    '低': 'low',
    '中': 'medium',
    '高': 'high',
    '極高': 'xhigh',
    '极高': 'xhigh',
    '最高': 'max'
  };

  // Aligned with PromptManager.java MODEL_CATALOG fallback entries.
  var DEFAULT_FALLBACK_CATALOG = [
    { id: 'MODEL_PLACEHOLDER_M532', label: 'Gemini 4 Neon (High)', familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_NEON_HIGH', 'gemini-4-neon-high'] },
    { id: 'MODEL_PLACEHOLDER_M535', label: 'Gemini 4 Neon (XHigh)', familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'xhigh', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_NEON_XHIGH', 'gemini-4-neon-xhigh'] },
    { id: 'MODEL_PLACEHOLDER_M533', label: 'Gemini 4 Neon (Medium)', familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_NEON_MEDIUM', 'gemini-4-neon-medium'] },
    { id: 'MODEL_PLACEHOLDER_M534', label: 'Gemini 4 Neon (Low)', familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_NEON_LOW', 'gemini-4-neon-low'] },
    { id: 'MODEL_PLACEHOLDER_M437', label: 'Gemini 4 Carbon (Medium)', familyId: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_CARBON_MEDIUM', 'gemini-4-carbon-medium'] },
    { id: 'MODEL_PLACEHOLDER_M427', label: 'Gemini 4 Carbon (High)', familyId: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_CARBON_HIGH', 'gemini-4-carbon-high'] },
    { id: 'MODEL_PLACEHOLDER_M438', label: 'Gemini 4 Carbon (Low)', familyId: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_CARBON_LOW', 'gemini-4-carbon-low'] },
    { id: 'MODEL_PLACEHOLDER_M418', label: 'Gemini 4 Argon (Medium)', familyId: 'gemini-4-argon', displayName: 'Gemini 4 Argon', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_ARGON_MEDIUM', 'gemini-4-argon-medium'] },
    { id: 'MODEL_PLACEHOLDER_M417', label: 'Gemini 4 Argon (High)', familyId: 'gemini-4-argon', displayName: 'Gemini 4 Argon', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_ARGON_HIGH', 'gemini-4-argon-high'] },
    { id: 'MODEL_PLACEHOLDER_M419', label: 'Gemini 4 Argon (Low)', familyId: 'gemini-4-argon', displayName: 'Gemini 4 Argon', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_ARGON_LOW', 'gemini-4-argon-low'] },
    { id: 'MODEL_PLACEHOLDER_M525', label: 'Gemini 4 Hydrogen (High)', familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_HYDROGEN_HIGH', 'gemini-4-hydrogen-high'] },
    { id: 'MODEL_PLACEHOLDER_M528', label: 'Gemini 4 Hydrogen (XHigh)', familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'xhigh', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_HYDROGEN_XHIGH', 'gemini-4-hydrogen-xhigh'] },
    { id: 'MODEL_PLACEHOLDER_M526', label: 'Gemini 4 Hydrogen (Medium)', familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_HYDROGEN_MEDIUM', 'gemini-4-hydrogen-medium'] },
    { id: 'MODEL_PLACEHOLDER_M527', label: 'Gemini 4 Hydrogen (Low)', familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini', maxContextTokens: 512000, aliases: ['MODEL_HYDROGEN_LOW', 'gemini-4-hydrogen-low'] }
  ];

  // Historical/internal aliases that map cleanly to canonical families without guessing unknown IDs.
  var ALIAS_TABLE = {
    'model_neon_low': { familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini' },
    'gemini-4-neon-low': { familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini' },
    'model_neon_medium': { familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini' },
    'gemini-4-neon-medium': { familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini' },
    'model_neon_high': { familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini' },
    'gemini-4-neon-high': { familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini' },
    'model_neon_xhigh': { familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'xhigh', quotaGroup: 'gemini' },
    'gemini-4-neon-xhigh': { familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: 'xhigh', quotaGroup: 'gemini' },
    'model_carbon_low': { familyId: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini' },
    'gemini-4-carbon-low': { familyId: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini' },
    'model_carbon_medium': { familyId: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini' },
    'gemini-4-carbon-medium': { familyId: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini' },
    'model_carbon_high': { familyId: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini' },
    'gemini-4-carbon-high': { familyId: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini' },
    'model_argon_low': { familyId: 'gemini-4-argon', displayName: 'Gemini 4 Argon', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini' },
    'gemini-4-argon-low': { familyId: 'gemini-4-argon', displayName: 'Gemini 4 Argon', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini' },
    'model_argon_medium': { familyId: 'gemini-4-argon', displayName: 'Gemini 4 Argon', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini' },
    'gemini-4-argon-medium': { familyId: 'gemini-4-argon', displayName: 'Gemini 4 Argon', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini' },
    'model_argon_high': { familyId: 'gemini-4-argon', displayName: 'Gemini 4 Argon', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini' },
    'gemini-4-argon-high': { familyId: 'gemini-4-argon', displayName: 'Gemini 4 Argon', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini' },
    'model_hydrogen_low': { familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini' },
    'gemini-4-hydrogen-low': { familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'low', quotaGroup: 'gemini' },
    'model_hydrogen_medium': { familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini' },
    'gemini-4-hydrogen-medium': { familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'medium', quotaGroup: 'gemini' },
    'model_hydrogen_high': { familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini' },
    'gemini-4-hydrogen-high': { familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'high', quotaGroup: 'gemini' },
    'model_hydrogen_xhigh': { familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'xhigh', quotaGroup: 'gemini' },
    'gemini-4-hydrogen-xhigh': { familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: 'xhigh', quotaGroup: 'gemini' },
    'neon': { familyId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', provider: 'gemini', reasoningLevel: '', quotaGroup: 'gemini' },
    'carbon': { familyId: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon', provider: 'gemini', reasoningLevel: '', quotaGroup: 'gemini' },
    'argon': { familyId: 'gemini-4-argon', displayName: 'Gemini 4 Argon', provider: 'gemini', reasoningLevel: '', quotaGroup: 'gemini' },
    'hydrogen': { familyId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', provider: 'gemini', reasoningLevel: '', quotaGroup: 'gemini' },
    'gemini-pro-coordinator': { familyId: 'orchestrator:gemini-pro-coordinator', displayName: 'Orchestrator', provider: 'orchestrator', isOrchestrator: true, quotaGroup: 'gemini' },
    'gemini-pro-orchestrator': { familyId: 'orchestrator:gemini-pro-orchestrator', displayName: 'Orchestrator', provider: 'orchestrator', isOrchestrator: true, quotaGroup: 'gemini' }
  };

  function normalizeEffort(value) {
    var s = String(value || '').trim().toLowerCase().replace(/^thinking[-\s_]+/, '');
    if (!s) return '';
    return EFFORT_ALIAS_MAP[s] || '';
  }

  function stripEffortSuffix(label, effortGroup) {
    if (effortGroup && effortGroup.base) return String(effortGroup.base);
    return String(label || '')
      .replace(/\s*\((?:none|minimal|low|medium|med|high|xhigh|extra\s+high|extra|max|auto|default|thinking|non-thinking|standard|extended|off|低|中|高|極高|极高)\)\s*$/i, '')
      .replace(/\s+(?:none|minimal|low|medium|high|xhigh|extra\s+high|max|低|中|高|極高|极高)\s*$/i, '')
      .trim();
  }

  function extractReasoningLevel(rawLabel, rawId, slugId) {
    var lbl = String(rawLabel || '').trim();
    var m = lbl.match(/\((none|minimal|low|medium|med|high|xhigh|extra\s+high|extra|max|off|低|中|高|極高|极高)\)\s*$/i)
      || lbl.match(/\s+(none|minimal|low|medium|high|xhigh|extra\s+high|max|低|中|高|極高|极高)\s*$/i);
    if (m) {
      var norm = normalizeEffort(m[1]);
      if (norm) return norm;
    }
    var src = String(slugId || rawId || '').toLowerCase();
    var sm = src.match(/(?:^|[-_])(minimal|low|medium|high|xhigh|extra[-_]high|max)$/);
    return sm ? normalizeEffort(sm[1]) : '';
  }

  function modelFamily(label) {
    return stripEffortSuffix(label);
  }

  function slugifyFamily(name) {
    return String(name || '')
      .trim()
      .toLowerCase()
      .replace(/(\d+)\.(\d+)/g, '$1-$2')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function isOrchestrator(input) {
    if (!input) return false;
    if (typeof input === 'string') {
      var s = input.trim();
      return /^orchestrator\b/i.test(s)
        || /^model_orchestrator(?:$|[-_:]|\s)/i.test(s)
        || /^gemini-pro-(?:coordinator|orchestrator)(?:$|[-_:]|\s)/i.test(s)
        || /^model_gemini_pro_(?:coordinator|orchestrator)(?:$|[-_:]|\s)/i.test(s)
        || /^orchestrator:/i.test(s);
    }
    if (input.isOrchestrator === true) return true;
    var candidates = [
      input.rawLabel,
      input.label,
      input.displayName,
      input.name,
      input.familyId,
      input.rawId,
      input.id,
      input.slugId,
      input.modelId,
      input.modelOrAlias && input.modelOrAlias.model,
      input.modelOrAlias && input.modelOrAlias.alias
    ];
    for (var i = 0; i < candidates.length; i++) {
      var v = candidates[i];
      if (!v) continue;
      if (isOrchestrator(String(v))) return true;
    }
    return false;
  }

  function detectProvider(input, baseName, forceOrch) {
    if (forceOrch || isOrchestrator(input) || (baseName && isOrchestrator(String(baseName)))) {
      return 'orchestrator';
    }
    var txt = '';
    if (typeof input === 'string') {
      txt = input + ' ' + (baseName || '');
    } else if (input && typeof input === 'object') {
      if (input.provider && input.provider !== 'unknown') return String(input.provider).toLowerCase();
      txt = [input.displayName, input.rawLabel, input.label, input.slugId, input.modelId, input.rawId, input.id, baseName].filter(Boolean).join(' ');
    }
    txt = txt.trim();
    if (!txt) return 'unknown';
    if (/\b(claude|opus|sonnet|haiku|anthropic)\b/i.test(txt)) return 'claude';
    if (/\b(gpt|openai|oss|codex|o[134](?:-|\b))\b/i.test(txt)) return 'openai';
    if (/\b(gemini|neon|carbon|argon|hydrogen|flash|pro|ultra)\b/i.test(txt)) return 'gemini';
    return 'unknown';
  }

  function resolveQuotaGroup(entry, quotaSummaryGroups) {
    if (entry && entry.quotaGroup) return entry.quotaGroup;
    var bucketId = '';
    if (entry && entry.quotaInfo && entry.quotaInfo.bucketId) {
      bucketId = String(entry.quotaInfo.bucketId).toLowerCase();
    } else if (entry && entry.bucketId) {
      bucketId = String(entry.bucketId).toLowerCase();
    }
    if (bucketId) {
      if (bucketId.indexOf('3p-') === 0 || /claude|gpt|3p/.test(bucketId)) return 'thirdparty';
      if (bucketId.indexOf('gemini-') === 0) return 'gemini';
    }
    if (Array.isArray(quotaSummaryGroups)) {
      var prov = entry && entry.provider ? entry.provider : detectProvider(entry);
      for (var i = 0; i < quotaSummaryGroups.length; i++) {
        var g = quotaSummaryGroups[i];
        var dName = String(g && g.displayName || '').toLowerCase();
        var buckets = Array.isArray(g && g.buckets) ? g.buckets : [];
        if (prov === 'gemini' && (/gemini/.test(dName) || buckets.some(function (b) { return String(b.bucketId || '').toLowerCase().indexOf('gemini-') === 0; }))) {
          return 'gemini';
        }
        if ((prov === 'claude' || prov === 'openai') && (/claude|gpt|3p/.test(dName) || buckets.some(function (b) { return String(b.bucketId || '').toLowerCase().indexOf('3p-') === 0; }))) {
          return 'thirdparty';
        }
      }
    }
    var provider = (entry && entry.provider) || detectProvider(entry);
    if (provider === 'claude' || provider === 'openai') return 'thirdparty';
    if (provider === 'gemini') return 'gemini';
    if (provider === 'orchestrator') return 'gemini';
    return null;
  }

  function inferMaxContext(cfg) {
    if (!cfg || typeof cfg !== 'object') return 512000;
    if (cfg.capabilities && Number(cfg.capabilities.maxContextTokens) > 0) {
      return Number(cfg.capabilities.maxContextTokens);
    }
    if (Number(cfg.maxContextTokens) > 0) return Number(cfg.maxContextTokens);
    var opts = cfg.contextWindowOptions || (cfg.capabilities && cfg.capabilities.contextWindowOptions);
    if (Array.isArray(opts) && opts.length) {
      var best = 0;
      for (var i = 0; i < opts.length; i++) {
        var n = Number(opts[i] && (opts[i].maxTokens || opts[i].tokens || opts[i].contextLength || opts[i]));
        if (Number.isFinite(n) && n > best) best = n;
      }
      if (best > 0) return best;
    }
    var s = ((cfg.label || cfg.rawLabel || cfg.displayName || '') + ' ' + (cfg.model || cfg.rawId || cfg.id || '') + ' ' + (cfg.modelId || cfg.slugId || '')).toLowerCase();
    if (/claude/.test(s)) return /1m|1000k/.test(s) ? 1000000 : 200000;
    if (/gpt|oss/.test(s)) return 128000;
    if (/1m|1000k|flash|3\.8/.test(s)) return 1000000;
    return 512000;
  }

  function sortEffortLevels(levels) {
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < levels.length; i++) {
      var norm = normalizeEffort(levels[i]);
      if (!norm || seen[norm]) continue;
      seen[norm] = true;
      out.push(norm);
    }
    out.sort(function (a, b) {
      var ia = EFFORT_ORDER.indexOf(a);
      var ib = EFFORT_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    return out;
  }

  function shortModelName(name) {
    var clean = String(name || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim();
    if (!clean) return 'Unknown';
    if (/^orchestrator\b/i.test(clean)) return clean;
    var g4 = clean.match(/^gemini[\s-]+4[\s-]+([a-z0-9]+)/i);
    if (g4) return g4[1].charAt(0).toUpperCase() + g4[1].slice(1).toLowerCase();
    var gVer = clean.match(/^gemini[\s-]+(\d+(?:\.\d+)?)[\s-]+(pro|flash)/i);
    if (gVer) return gVer[1] + ' ' + gVer[2].charAt(0).toUpperCase() + gVer[2].slice(1).toLowerCase();
    return clean.replace(/-(?:high|xhigh|medium|low|trial|n)$/i, '');
  }

  function modelIdentity(label) {
    var raw = String(label || '').trim();
    var effortMatch = raw.match(/\((low|medium|high|xhigh|extra\s+high|max|minimal|thinking)\)|[-_\s](low|medium|high|xhigh|extra\s+high|max|minimal)$/i);
    var depth = (effortMatch && (effortMatch[1] || effortMatch[2]) || '').toLowerCase().replace(/^extra\s+high$/, 'xhigh');
    var orch = raw.match(/^orchestrator(?:\s*\(([^)]+)\)|\s+(.+))?$/i);
    if (orch) {
      var tail = (orch[1] || orch[2] || '').replace(/\([^)]*\)/g, '').replace(/\s+(low|medium|high|xhigh|extra\s+high|max|minimal|thinking)$/i, '').trim().toLowerCase();
      if (/claude/i.test(tail)) {
        var norm = tail.replace(/\s+/g, '-').replace(/(claude-(?:opus|sonnet|haiku)-\d+)\.(\d+)/, '$1-$2');
        return { id: 'orchestrator-' + norm, effort: depth };
      }
      var g4 = tail.match(/(?:gemini[\s-]*4[\s-]*)?(neon|carbon|argon|hydrogen)$/);
      var variant = g4 ? g4[1] : tail.replace(/\s+/g, '-');
      var id = !variant || variant === 'carbon' ? 'gemini-pro-orchestrator' : 'gemini-pro-orchestrator-' + variant;
      return { id: id, effort: depth };
    }
    var id2 = raw.toLowerCase().replace(/\([^)]*\)/g, '').trim().replace(/\s+/g, '-').replace(/-(low|medium|high|xhigh|extra-high|max|minimal)$/, '');
    id2 = id2.replace(/(claude-(?:opus|sonnet|haiku)-\d+)\.(\d+)/, '$1-$2');
    return { id: id2 || '__unknown__', effort: depth };
  }

  function extractRawIds(raw) {
    if (!raw || typeof raw !== 'object') return { rawId: '', aliasId: null, slugId: '' };
    var rawId = (raw.modelOrAlias && (raw.modelOrAlias.model || raw.modelOrAlias.alias))
      || raw.rawId
      || raw.id
      || raw.model
      || raw.modelId
      || '';
    var aliasId = (raw.modelOrAlias && raw.modelOrAlias.alias) || raw.aliasId || raw.alias || null;
    if (aliasId && aliasId === rawId) aliasId = raw.modelOrAlias && raw.modelOrAlias.model ? raw.modelOrAlias.alias : null;
    var slugId = raw.slugId || raw.modelId || '';
    return {
      rawId: String(rawId || '').trim(),
      aliasId: aliasId ? String(aliasId).trim() : null,
      slugId: String(slugId || '').trim()
    };
  }

  function makeCanonicalEntry(raw, availability, isKnownSource) {
    var ids = typeof raw === 'string'
      ? { rawId: raw.trim(), aliasId: null, slugId: '' }
      : extractRawIds(raw);
    var rawLabel = typeof raw === 'string'
      ? raw.trim()
      : String((raw && (raw.rawLabel || raw.label || raw.displayName || raw.model)) || ids.rawId || ids.slugId || '').trim();
    var rawKey = ids.rawId || ids.aliasId || ids.slugId || rawLabel;
    var aliasHit = ALIAS_TABLE[String(ids.rawId || '').toLowerCase()]
      || (ids.aliasId && ALIAS_TABLE[ids.aliasId.toLowerCase()])
      || (ids.slugId && ALIAS_TABLE[ids.slugId.toLowerCase()])
      || (!ids.rawId && rawLabel && ALIAS_TABLE[rawLabel.toLowerCase()])
      || null;

    var orch = isOrchestrator(raw) || Boolean(aliasHit && aliasHit.isOrchestrator);
    var baseLabel = stripEffortSuffix(rawLabel);
    var displayName = (raw && raw.displayName)
      || (aliasHit && aliasHit.displayName)
      || baseLabel
      || ids.rawId
      || ids.slugId
      || 'Unknown';

    var isUnknown = !isKnownSource && !aliasHit && !orch;
    var familyId = '';
    if (orch) {
      var orchSlug = slugifyFamily(ids.slugId || baseLabel || ids.rawId || 'orchestrator');
      familyId = (aliasHit && aliasHit.familyId) || ('orchestrator:' + (orchSlug || 'default'));
      if (!rawLabel || /^gemini-pro-(?:coordinator|orchestrator)/i.test(displayName)) {
        displayName = 'Orchestrator';
      }
    } else if (isUnknown) {
      familyId = 'unknown:' + (rawKey || 'empty');
      displayName = rawLabel || rawKey || 'Unknown';
    } else {
      familyId = (raw && raw.familyId)
        || (aliasHit && aliasHit.familyId)
        || slugifyFamily(displayName)
        || ('unknown:' + rawKey);
    }

    var provider = (raw && raw.provider)
      || (aliasHit && aliasHit.provider)
      || (isUnknown ? 'unknown' : detectProvider({ displayName: displayName, rawLabel: rawLabel, slugId: ids.slugId, rawId: ids.rawId }, displayName, orch));
    if (isUnknown && provider !== 'unknown') {
      // Preserve unknown classification even if a prefix resembles a provider, unless explicitly known.
      // Wait: if provider is 'unknown', keep 'unknown'; if someone inspects provider on unknown raw ID, keep 'unknown' if unrecognizable.
    }

    var reasoningLevel = (raw && raw.reasoningLevel)
      || (aliasHit && aliasHit.reasoningLevel)
      || extractReasoningLevel(rawLabel, ids.rawId, ids.slugId);

    var supportedLevels = Array.isArray(raw && raw.supportedReasoningLevels)
      ? sortEffortLevels(raw.supportedReasoningLevels)
      : (reasoningLevel ? [reasoningLevel] : []);

    var capabilities = {
      supportsThoughtCirculation: Boolean((raw && raw.capabilities && raw.capabilities.supportsThoughtCirculation) || (raw && raw.supportsThoughtCirculation)),
      contextWindowOptions: Array.isArray(raw && raw.capabilities && raw.capabilities.contextWindowOptions)
        ? raw.capabilities.contextWindowOptions.slice()
        : (Array.isArray(raw && raw.contextWindowOptions) ? raw.contextWindowOptions.slice() : []),
      maxContextTokens: inferMaxContext(raw || { label: rawLabel, model: ids.rawId, modelId: ids.slugId }),
      supportedMimeTypes: Array.isArray(raw && raw.capabilities && raw.capabilities.supportedMimeTypes)
        ? raw.capabilities.supportedMimeTypes.slice()
        : (Array.isArray(raw && raw.supportedMimeTypes) ? raw.supportedMimeTypes.slice() : [])
    };

    var entry = {
      rawId: ids.rawId || rawKey,
      aliasId: ids.aliasId,
      slugId: ids.slugId || '',
      aliases: Array.isArray(raw && raw.aliases) ? raw.aliases.slice() : [],
      familyId: familyId,
      displayName: displayName,
      rawLabel: rawLabel || displayName,
      provider: provider,
      availability: availability || (isUnknown ? 'unknown' : 'available'),
      reasoningLevel: reasoningLevel || '',
      supportedReasoningLevels: supportedLevels,
      capabilities: capabilities,
      quotaGroup: null,
      isOrchestrator: orch,
      isUnknown: isUnknown
    };
    entry.quotaGroup = resolveQuotaGroup(Object.assign({}, raw || {}, entry));
    return entry;
  }

  function extractGroupedLevels(groupedModels) {
    var byFamilyKey = Object.create(null);
    if (!groupedModels) return byFamilyKey;
    var items = Array.isArray(groupedModels) ? groupedModels : Object.keys(groupedModels).map(function (k) {
      var v = groupedModels[k];
      return Object.assign({ _groupKey: k }, v || {});
    });
    for (var i = 0; i < items.length; i++) {
      var g = items[i];
      if (!g) continue;
      var dName = stripEffortSuffix(g.displayName || g.label || g._groupKey || '');
      var fId = slugifyFamily(dName);
      if (!fId) continue;
      var levels = [];
      if (Array.isArray(g.supportedThinkingLevels)) {
        for (var j = 0; j < g.supportedThinkingLevels.length; j++) {
          var lv = g.supportedThinkingLevels[j];
          var norm = normalizeEffort(
            (lv && (lv.thinkingSuffix || lv.thinkingDisplayName || lv.label)) || lv
          );
          if (norm) levels.push(norm);
        }
      }
      if (Array.isArray(g.supportedReasoningLevels)) {
        levels = levels.concat(g.supportedReasoningLevels);
      }
      byFamilyKey[fId] = sortEffortLevels((byFamilyKey[fId] || []).concat(levels));
    }
    return byFamilyKey;
  }

  function mergeCatalogs(liveConfigs, groupedModels, fallbackCatalog, historicalEvents) {
    var fallbackList = fallbackCatalog === undefined ? DEFAULT_FALLBACK_CATALOG : (Array.isArray(fallbackCatalog) ? fallbackCatalog : []);
    var groupedLevels = extractGroupedLevels(groupedModels);
    var byRawId = Object.create(null);
    var entries = [];

    function upsert(entry) {
      var key = entry.rawId || entry.slugId || entry.rawLabel;
      if (!key) return;
      if (byRawId[key]) {
        var prev = byRawId[key];
        var mergedLevels = sortEffortLevels((prev.supportedReasoningLevels || []).concat(entry.supportedReasoningLevels || []));
        Object.assign(prev, entry, {
          supportedReasoningLevels: mergedLevels,
          capabilities: Object.assign({}, prev.capabilities || {}, entry.capabilities || {}, {
            maxContextTokens: entry.capabilities.maxContextTokens || prev.capabilities.maxContextTokens
          })
        });
      } else {
        byRawId[key] = entry;
        entries.push(entry);
      }
    }

    // 1. Offline fallback first
    for (var f = 0; f < fallbackList.length; f++) {
      var fb = fallbackList[f];
      if (!fb) continue;
      upsert(makeCanonicalEntry(fb, fb.availability || 'offline_fallback', true));
    }

    // 2. Live GetUserStatus configs override fallback
    var liveList = Array.isArray(liveConfigs) ? liveConfigs : [];
    for (var i = 0; i < liveList.length; i++) {
      var cfg = liveList[i];
      if (!cfg) continue;
      var avail = cfg.disabled ? 'disabled' : 'available';
      upsert(makeCanonicalEntry(cfg, avail, true));
    }

    // 3. Historical usage events (only added if not already present)
    var histList = Array.isArray(historicalEvents)
      ? historicalEvents
      : (historicalEvents && typeof historicalEvents === 'object' ? Object.keys(historicalEvents).map(function (k) { return historicalEvents[k]; }) : []);
    for (var h = 0; h < histList.length; h++) {
      var ev = histList[h];
      if (!ev) continue;
      var evId = String(ev.modelId || '').trim();
      var evLabel = String(ev.model || '').trim();
      if (!evId && !evLabel) continue;
      var existing = (evId && byRawId[evId]) || entries.find(function (x) {
        return x.rawLabel === evLabel || x.displayName === stripEffortSuffix(evLabel);
      });
      if (existing) continue;
      var alias = (evId && ALIAS_TABLE[evId.toLowerCase()]) || (evLabel && ALIAS_TABLE[evLabel.toLowerCase()]);
      var histEntry = makeCanonicalEntry({
        id: evId || ('hist:' + evLabel),
        label: evLabel || evId
      }, 'historical', Boolean(alias));
      if (!evId) histEntry.rawId = evLabel;
      upsert(histEntry);
    }

    // 4. Merge supportedReasoningLevels across all entries sharing the same familyId
    var familyLevels = Object.create(null);
    for (var e = 0; e < entries.length; e++) {
      var item = entries[e];
      var fid = item.familyId;
      if (!familyLevels[fid]) familyLevels[fid] = (groupedLevels[fid] || []).slice();
      if (item.reasoningLevel) familyLevels[fid].push(item.reasoningLevel);
      if (Array.isArray(item.supportedReasoningLevels)) {
        familyLevels[fid] = familyLevels[fid].concat(item.supportedReasoningLevels);
      }
    }
    for (var e2 = 0; e2 < entries.length; e2++) {
      var it = entries[e2];
      it.supportedReasoningLevels = sortEffortLevels(familyLevels[it.familyId] || []);
    }

    return buildCatalogIndex(entries);
  }

  function buildCatalogIndex(entries) {
    var byId = Object.create(null);
    var bySlug = Object.create(null);
    var byAlias = Object.create(null);
    var byFamilyId = Object.create(null);
    var byLabelLower = Object.create(null);

    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (e.rawId) byId[e.rawId] = e;
      if (e.aliasId) byAlias[e.aliasId] = e;
      if (e.slugId) bySlug[e.slugId] = e;
      if (e.rawLabel) byLabelLower[e.rawLabel.toLowerCase()] = e;
      if (!byFamilyId[e.familyId]) byFamilyId[e.familyId] = [];
      byFamilyId[e.familyId].push(e);
    }

    return {
      entries: entries,
      byId: byId,
      byAlias: byAlias,
      bySlug: bySlug,
      byFamilyId: byFamilyId,
      byLabelLower: byLabelLower
    };
  }

  function ensureIndex(catalogState) {
    if (!catalogState) return mergeCatalogs([], null, DEFAULT_FALLBACK_CATALOG, []);
    if (catalogState.byId && Array.isArray(catalogState.entries)) return catalogState;
    if (Array.isArray(catalogState)) return mergeCatalogs(catalogState, null, [], []);
    return mergeCatalogs(catalogState.clientModelConfigs || [], catalogState.groupedModels || null, catalogState.fallbackCatalog, catalogState.historicalEvents);
  }

  function resolveModel(input, catalogState) {
    var idx = ensureIndex(catalogState);
    if (!input) {
      return makeCanonicalEntry('', 'unknown', false);
    }
    var ids = typeof input === 'string'
      ? { rawId: input.trim(), aliasId: null, slugId: '' }
      : extractRawIds(input);
    var rawLabel = typeof input === 'string'
      ? input.trim()
      : String(input.rawLabel || input.label || input.displayName || input.model || ids.rawId || '').trim();

    var hit = (ids.rawId && (idx.byId[ids.rawId] || idx.byAlias[ids.rawId] || idx.bySlug[ids.rawId]))
      || (ids.aliasId && (idx.byId[ids.aliasId] || idx.byAlias[ids.aliasId]))
      || (ids.slugId && (idx.bySlug[ids.slugId] || idx.byId[ids.slugId]))
      || (rawLabel && idx.byLabelLower[rawLabel.toLowerCase()]);
    if (hit) return Object.assign({}, hit);

    // Check alias table (e.g. MODEL_NEON_LOW or 'Hydrogen')
    var aliasKey = [ids.rawId, ids.aliasId, ids.slugId, rawLabel].find(function (k) {
      return k && ALIAS_TABLE[String(k).toLowerCase()];
    });
    if (aliasKey) {
      var aliased = ALIAS_TABLE[String(aliasKey).toLowerCase()];
      var familyMembers = idx.byFamilyId[aliased.familyId] || [];
      var baseMember = familyMembers[0] || null;
      return makeCanonicalEntry({
        id: ids.rawId || aliasKey,
        aliasId: ids.aliasId,
        slugId: ids.slugId,
        label: rawLabel || aliased.displayName,
        displayName: (baseMember && baseMember.displayName) || aliased.displayName,
        familyId: aliased.familyId,
        provider: aliased.provider,
        reasoningLevel: aliased.reasoningLevel || extractReasoningLevel(rawLabel, ids.rawId, ids.slugId),
        supportedReasoningLevels: baseMember ? baseMember.supportedReasoningLevels : [],
        quotaGroup: aliased.quotaGroup,
        isOrchestrator: Boolean(aliased.isOrchestrator)
      }, baseMember ? baseMember.availability : 'offline_fallback', true);
    }

    // Check if rawLabel matches a known family displayName in catalog (for non-unknown catalog items)
    if (rawLabel) {
      var stripped = stripEffortSuffix(rawLabel).toLowerCase();
      for (var i = 0; i < idx.entries.length; i++) {
        var c = idx.entries[i];
        if (!c.isUnknown && c.displayName.toLowerCase() === stripped && !ids.rawId) {
          return Object.assign({}, c, {
            rawLabel: rawLabel,
            reasoningLevel: extractReasoningLevel(rawLabel, '', '') || c.reasoningLevel
          });
        }
      }
    }

    // Unknown IDs MUST remain preserved raw and NEVER map to another family!
    return makeCanonicalEntry(input, 'unknown', false);
  }

  function listModels(catalogState) {
    return ensureIndex(catalogState).entries.map(function (e) { return Object.assign({}, e); });
  }

  function listPromptFamilies(catalogState) {
    var idx = ensureIndex(catalogState);
    var map = Object.create(null);
    var out = [];
    for (var i = 0; i < idx.entries.length; i++) {
      var e = idx.entries[i];
      if (e.isOrchestrator || isOrchestrator(e)) continue;
      if (e.isUnknown) continue;
      var fam = map[e.familyId];
      if (!fam) {
        fam = {
          familyId: e.familyId,
          name: e.displayName,
          displayName: e.displayName,
          provider: e.provider,
          availability: e.availability,
          quotaGroup: e.quotaGroup,
          ids: [],
          supportedReasoningLevels: (e.supportedReasoningLevels || []).slice(),
          isUnknown: false
        };
        map[e.familyId] = fam;
        out.push(fam);
      } else {
        fam.supportedReasoningLevels = sortEffortLevels(fam.supportedReasoningLevels.concat(e.supportedReasoningLevels || []));
        if (fam.availability !== 'available' && e.availability === 'available') {
          fam.availability = 'available';
        }
      }
      if (e.rawId && fam.ids.indexOf(e.rawId) < 0) fam.ids.push(e.rawId);
    }
    return out;
  }

  function buildUsageModelOptions(liveConfigs, sourceEvents, groupedModels) {
    var idx = mergeCatalogs(liveConfigs || [], groupedModels || null, [], []);
    var choices = [];
    var byFamily = Object.create(null);
    var byId = Object.create(null);

    for (var i = 0; i < idx.entries.length; i++) {
      var e = idx.entries[i];
      if (e.isOrchestrator || isOrchestrator(e)) continue;
      var optKey = e.isUnknown ? e.familyId : ('family:' + e.familyId.replace(/[^a-z0-9]/gi, ''));
      var group = byFamily[e.familyId];
      if (!group) {
        group = {
          value: optKey,
          familyId: e.familyId,
          label: e.displayName,
          provider: e.provider,
          quotaGroup: e.quotaGroup,
          ids: [],
          models: [],
          historical: false,
          isUnknown: e.isUnknown
        };
        choices.push(group);
        byFamily[e.familyId] = group;
      }
      if (e.rawId && group.ids.indexOf(e.rawId) < 0) group.ids.push(e.rawId);
      if (e.rawId) byId[e.rawId] = group;
    }

    var evList = Array.isArray(sourceEvents)
      ? sourceEvents
      : (sourceEvents && typeof sourceEvents === 'object' ? Object.keys(sourceEvents).map(function (k) { return sourceEvents[k]; }) : []);
    for (var j = 0; j < evList.length; j++) {
      var ev = evList[j];
      if (!ev) continue;
      var evId = String(ev.modelId || '').trim();
      var evModel = String(ev.model || '').trim();
      if (!evId && !evModel) continue;

      var resolved = null;
      if (evId && byId[evId]) {
        resolved = byId[evId];
      } else {
        var probe = resolveModel({ id: evId, label: evModel }, idx);
        if (probe.isOrchestrator) continue;
        if (!probe.isUnknown && byFamily[probe.familyId]) {
          resolved = byFamily[probe.familyId];
        } else {
          var stripped = stripEffortSuffix(evModel);
          var existingByName = choices.find(function (c) {
            return c.label.toLowerCase() === stripped.toLowerCase();
          });
          if (existingByName) {
            resolved = existingByName;
          } else {
            var valKey = probe.isUnknown
              ? ('unknown:' + (evId || evModel))
              : ('family:' + probe.familyId.replace(/[^a-z0-9]/gi, ''));
            resolved = {
              value: valKey,
              familyId: probe.familyId,
              label: probe.isUnknown ? (evModel || evId) : probe.displayName,
              provider: probe.provider,
              quotaGroup: probe.quotaGroup,
              ids: [],
              models: [],
              historical: true,
              isUnknown: probe.isUnknown
            };
            choices.push(resolved);
            byFamily[probe.familyId] = resolved;
          }
        }
      }
      if (evId && resolved.ids.indexOf(evId) < 0) resolved.ids.push(evId);
      if (evModel && resolved.models.indexOf(evModel) < 0) resolved.models.push(evModel);
    }

    return choices;
  }

  var api = {
    DEFAULT_FALLBACK_CATALOG: DEFAULT_FALLBACK_CATALOG.slice(),
    normalizeEffort: normalizeEffort,
    stripEffortSuffix: stripEffortSuffix,
    modelFamily: modelFamily,
    slugifyFamily: slugifyFamily,
    isOrchestrator: isOrchestrator,
    detectProvider: detectProvider,
    resolveQuotaGroup: resolveQuotaGroup,
    inferMaxContext: inferMaxContext,
    shortModelName: shortModelName,
    modelIdentity: modelIdentity,
    mergeCatalogs: mergeCatalogs,
    resolveModel: resolveModel,
    listModels: listModels,
    listPromptFamilies: listPromptFamilies,
    buildUsageModelOptions: buildUsageModelOptions
  };

  root.__agyModelCatalog = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
}
__agyInitModelCatalog();
