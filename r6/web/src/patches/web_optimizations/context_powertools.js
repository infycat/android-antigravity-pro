/**
 * patches/web_optimizations/context_powertools.js
 *
 * Complete Context Window engine & breakdown UI ported from WhiteBr1ck/agy-powertools,
 * preserving all existing mobile Antigravity controls (auto-compact toggle, compact-now
 * button, 5h/weekly quota jump, and untranslated Orchestrator / model proper nouns).
 *
 * Exports window.__agyContextPowertools:
 *   - parseTrajectory(trajectoryJson, liveSlice, liveCtx, compactedStepIndices, currentModelConfig)
 *   - renderContextIndicator(opts)
 *   - shortModelName(name)
 */
function __agyInitContextPowertools() {
  'use strict';

  if (typeof window === 'undefined') return;

  function curLang() {
    try {
      if (window.__agI18n && typeof window.__agI18n.getLang === 'function') {
        return window.__agI18n.getLang() || 'en';
      }
    } catch (_) {}
    return 'en';
  }

  function t(en, zh) {
    try {
      if (window.__agI18n && typeof window.__agI18n.t === 'function') {
        return window.__agI18n.t(en, zh);
      }
    } catch (_) {}
    return en;
  }

  var PALETTE = {
    'Chat Messages': '#2563eb',
    'System Prompt': '#ea580c',
    'Tools': '#0d9488',
    'MCP Tools': '#64748b',
    'MCP tools': '#64748b',
    'Skills': '#78716c',
    'Subagents': '#6366f1',
    'Plugins': '#8b5cf6',
    'Rules': '#94a3b8',
    'Memories': '#a1a1aa',
    'Memory files': '#a1a1aa',
    'Workflows': '#14b8a6',
    'Flows': '#0ea5e9',
    'Unspecified': '#9ca3af',
    'Input Context': '#2563eb',
    '輸入上下文': '#2563eb',
    '输入上下文': '#2563eb',
    'Free Space': 'var(--secondary, rgba(148,163,184,0.22))',
    '剩餘空間': 'var(--secondary, rgba(148,163,184,0.22))',
    '剩余空间': 'var(--secondary, rgba(148,163,184,0.22))'
  };

  var FALLBACK_SWATCHES = ['#64748b', '#78716c', '#94a3b8', '#a1a1aa'];

  var CATEGORY_MAP = {
    'Chat Messages': ['Chat Messages', '消息'],
    'System Prompt': ['System Prompt', '系統提示'],
    'Tools': ['Tools', '系統工具'],
    'MCP Tools': ['MCP Tools', 'MCP 工具'],
    'MCP tools': ['MCP Tools', 'MCP 工具'],
    'Skills': ['Skills', '技能'],
    'Subagents': ['Subagents', '子代理'],
    'Plugins': ['Plugins', '外掛'],
    'Rules': ['Rules', '規則'],
    'Memories': ['Memories', '記憶文件'],
    'Memory files': ['Memory files', '記憶文件'],
    'Workflows': ['Workflows', '工作流'],
    'Flows': ['Flows', '流程'],
    'Unspecified': ['Unspecified', '其他開銷'],
    'Input Context': ['Input Context', '輸入上下文'],
    '輸入上下文': ['Input Context', '輸入上下文'],
    '输入上下文': ['Input Context', '輸入上下文'],
    'Free Space': ['Free Space', '剩餘空間'],
    '剩餘空間': ['Free Space', '剩餘空間'],
    '剩余空间': ['Free Space', '剩餘空間']
  };

  var TOKEN_TYPE_MAP = {
    1: 'System Prompt',
    TOKEN_TYPE_SYSTEM_PROMPT: 'System Prompt',
    2: 'Tools',
    TOKEN_TYPE_TOOLS: 'Tools',
    3: 'Rules',
    TOKEN_TYPE_RULES: 'Rules',
    4: 'MCP Tools',
    TOKEN_TYPE_MCP_TOOLS: 'MCP Tools',
    5: 'Skills',
    TOKEN_TYPE_SKILLS: 'Skills',
    6: 'Subagents',
    TOKEN_TYPE_SUBAGENTS: 'Subagents',
    7: 'Chat Messages',
    TOKEN_TYPE_CHAT_MESSAGES: 'Chat Messages',
    8: 'Workflows',
    TOKEN_TYPE_WORKFLOWS: 'Workflows',
    9: 'Plugins',
    TOKEN_TYPE_PLUGINS: 'Plugins',
    10: 'Flows',
    TOKEN_TYPE_FLOWS: 'Flows'
  };

  function num(v) {
    if (v === null || v === undefined || v === '') return 0;
    var n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function hasNumericField(obj, key) {
    if (!obj || typeof obj !== 'object') return false;
    var v = obj[key];
    return v !== undefined && v !== null && v !== '';
  }

  function parseDurationMs(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
    if (typeof v === 'string') {
      var m = v.trim().match(/^(-?\d+(?:\.\d+)?)s$/i);
      if (m) {
        var ms = Math.round(parseFloat(m[1]) * 1000);
        return Number.isFinite(ms) && ms >= 0 ? ms : null;
      }
      return null;
    }
    if (typeof v === 'object' && (v.seconds !== undefined || v.nanos !== undefined)) {
      var s = Number(v.seconds || 0);
      var ns = Number(v.nanos || 0);
      if (!Number.isFinite(s) || !Number.isFinite(ns)) return null;
      var total = Math.round(s * 1000 + ns / 1e6);
      return total >= 0 ? total : null;
    }
    return null;
  }

  function formatTok(n) {
    if (n === null || n === undefined) return '-';
    var v = Number(n);
    if (!Number.isFinite(v) || v < 0) return '-';
    if (v === 0) return '0';
    if (v >= 1e6) {
      var m = v / 1e6;
      return (m >= 10 || Math.abs(m - Math.round(m)) < 0.05 ? Math.round(m) : m.toFixed(1)) + 'M';
    }
    if (v >= 1000) {
      return (v / 1000).toFixed(1) + 'K';
    }
    return String(Math.round(v));
  }

  function formatDuration(ms) {
    if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return '-';
    var val = Math.max(0, Number(ms));
    if (val < 1000) return Math.round(val) + 'ms';
    var lang = curLang();
    var isZh = lang === 'zh-Hant' || lang === 'zh-Hans';
    if (val >= 60000) {
      var mins = Math.floor(val / 60000);
      var secs = Math.floor((val % 60000) / 1000);
      return isZh ? (mins + '分' + secs + '秒') : (mins + 'm ' + secs + 's');
    }
    var secNum = val < 10000 ? (val / 1000).toFixed(1) : Math.round(val / 1000);
    return isZh ? (secNum + '秒') : (secNum + 's');
  }

  function formatReset(sub, compact) {
    if (!sub) return '';
    var lang = curLang();
    var raw = String(sub).replace(/^Resets\s+in\s+/i, '').trim();
    if (lang === 'zh-Hant' || lang === 'zh-Hans') {
      if (/<\s*1m/i.test(raw)) return t('<1m', compact ? '<1分' : '小於 1 分鐘後重置');
      var d = raw.match(/(\d+)d/);
      var h = raw.match(/(\d+)h/);
      var m = raw.match(/(\d+)m/);
      var parts = [];
      if (compact) {
        if (d) parts.push(d[1] + '天');
        if (h) parts.push(h[1] + (lang === 'zh-Hans' ? '时' : '時'));
        if (!d && m) parts.push(m[1] + '分');
        return parts.join('');
      }
      if (d) parts.push(d[1] + '天');
      if (h) parts.push(h[1] + (lang === 'zh-Hans' ? '小时' : '小時'));
      if (!d && m) parts.push(m[1] + (lang === 'zh-Hans' ? '分钟' : '分鐘'));
      return parts.length ? parts.join(' ') + (lang === 'zh-Hans' ? '后重置' : '後重置') : raw;
    }
    if (/<\s*1m/i.test(raw)) return compact ? '<1m' : (t('Resets in', '重置時間：') + ' <1m');
    if (compact) return raw.replace(/\s+/g, '');
    return t('Resets in', '重置時間：') + ' ' + raw;
  }

  function inferMaxContext(cfg) {
    if (typeof window.__agyInferMaxContext === 'function') {
      try {
        var inferred = Number(window.__agyInferMaxContext(cfg));
        if (Number.isFinite(inferred) && inferred > 0) return inferred;
      } catch (_) {}
    }
    var mc = typeof window !== 'undefined' ? window.__agyModelCatalog : null;
    if (mc && typeof mc.inferMaxContext === 'function') {
      return mc.inferMaxContext(cfg);
    }
    var s = ((cfg?.label || '') + ' ' + (cfg?.model || '') + ' ' + (cfg?.modelId || '')).toLowerCase();
    if (/claude/.test(s)) return /1m|1000k/.test(s) ? 1000000 : 200000;
    if (/gpt|oss/.test(s)) return 128000;
    if (/1m|1000k|flash|3\.8/.test(s)) return 1000000;
    return 512000;
  }

  function shortModelName(name) {
    var mc = typeof window !== 'undefined' ? window.__agyModelCatalog : null;
    if (mc && typeof mc.shortModelName === 'function') {
      return mc.shortModelName(name);
    }
    var clean = String(name || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim();
    if (!clean) return 'Unknown';
    if (/^orchestrator\b/i.test(clean)) return clean;
    var g4 = clean.match(/^gemini[\s-]+4[\s-]+([a-z0-9]+)/i);
    if (g4) return g4[1].charAt(0).toUpperCase() + g4[1].slice(1).toLowerCase();
    var gVer = clean.match(/^gemini[\s-]+(\d+(?:\.\d+)?)[\s-]+(pro|flash)/i);
    if (gVer) return gVer[1] + ' ' + gVer[2].charAt(0).toUpperCase() + gVer[2].slice(1).toLowerCase();
    return clean.replace(/-(?:high|xhigh|medium|low|trial|n)$/i, '');
  }

  function categoryRank(label) {
    if (label === 'Chat Messages' || label === '輸入上下文' || label === '输入上下文') return 0;
    if (label === 'System Prompt') return 1;
    if (label === 'Tools') return 2;
    if (label === 'Skills') return 3;
    if (label === 'Subagents') return 4;
    if (label === 'Plugins') return 5;
    if (label === 'MCP Tools' || label === 'MCP tools') return 6;
    if (label === 'Rules') return 7;
    if (label === 'Memories' || label === 'Memory files') return 8;
    if (label === '剩餘空間' || label === '剩余空间') return 99;
    return 10;
  }

  function categoryDisplayName(raw) {
    if (!raw) return t('Unspecified', '其他開銷');
    var pair = CATEGORY_MAP[raw];
    if (pair) return t(pair[0], pair[1]);
    return t(raw, raw);
  }

  function estimateTextTokens(text) {
    if (!text) return 0;
    var s = String(text);
    var cjk = 0;
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if (
        (code >= 0x4E00 && code <= 0x9FFF) ||
        (code >= 0x3400 && code <= 0x4DBF) ||
        (code >= 0x3000 && code <= 0x303F) ||
        (code >= 0xFF00 && code <= 0xFFEF)
      ) {
        cjk++;
      }
    }
    var other = s.length - cjk;
    return Math.ceil(cjk * 1.15 + other / 3.8);
  }

  function estimateCheckpointTokens(step) {
    var cp = step?.checkpoint || step?.step?.value || null;
    if (!cp || typeof cp !== 'object') return 0;
    var summary = cp.sessionSummary || cp.summary || '';
    var tokens = estimateTextTokens(summary);
    var reqs = Array.isArray(cp.capturedUserRequests) ? cp.capturedUserRequests : [];
    for (var i = 0; i < reqs.length; i++) {
      tokens += estimateTextTokens(reqs[i]?.text || '');
    }
    var artifacts = Array.isArray(cp.artifactSnapshots) ? cp.artifactSnapshots : [];
    tokens += Math.min(artifacts.length, 200) * 35;
    return tokens > 0 ? Math.max(500, tokens) : 0;
  }

  function modelIdentity(label) {
    var mc = typeof window !== 'undefined' ? window.__agyModelCatalog : null;
    if (mc && typeof mc.modelIdentity === 'function') {
      return mc.modelIdentity(label);
    }
    var raw = String(label || '').trim();
    var effort = raw.match(/\((low|medium|high|xhigh|extra\s+high|max|minimal|thinking)\)|[-_\s](low|medium|high|xhigh|extra\s+high|max|minimal)$/i);
    var depth = (effort?.[1] || effort?.[2] || '').toLowerCase().replace(/^extra\s+high$/, 'xhigh');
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

  function isBufferedTailFlush(outputTokens, streamingMs, durationMs) {
    return Boolean(
      durationMs > 0 &&
      streamingMs != null &&
      streamingMs < 1500 &&
      (streamingMs / durationMs) < 0.06 &&
      outputTokens >= 500
    );
  }

  function resolveRequestSpeed(params) {
    var outputTokens = params?.outputTokens;
    var ttftMs = params?.ttftMs;
    var streamingMs = params?.streamingMs;
    var durationMs = params?.durationMs;
    var outTok = Number.isFinite(outputTokens) ? outputTokens : 0;
    var resolvedDurationMs = durationMs != null
      ? durationMs
      : (ttftMs != null && streamingMs != null ? ttftMs + streamingMs : null);
    var bufferedTail = isBufferedTailFlush(outTok, streamingMs, resolvedDurationMs);
    var isStreamed = Boolean(
      streamingMs != null &&
      streamingMs >= 500 &&
      outTok >= 20 &&
      !bufferedTail
    );
    var tpsDurationMs = isStreamed ? streamingMs : resolvedDurationMs;
    var tps = tpsDurationMs != null && tpsDurationMs > 0 ? Number((outTok * 1000 / tpsDurationMs).toFixed(1)) : null;
    var wholeTps = resolvedDurationMs != null && resolvedDurationMs > 0 ? Number((outTok * 1000 / resolvedDurationMs).toFixed(1)) : null;
    var tpsMode = tps == null ? null : (isStreamed ? 'stream' : 'whole');
    return { durationMs: resolvedDurationMs, tpsDurationMs: tpsDurationMs, tps: tps, wholeTps: wholeTps, tpsMode: tpsMode, isStreamed: isStreamed };
  }

  function robustPeakTps(rows, opts) {
    var cfg = opts || {};
    var minStreamMs = cfg.minStreamMs ?? 3000;
    var minOutputTokens = cfg.minOutputTokens ?? 100;
    var iqrFactor = cfg.iqrFactor ?? 1.5;
    var minSamplesForFence = cfg.minSamplesForFence ?? 5;
    if (!Array.isArray(rows) || !rows.length) return null;
    var valid = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r) continue;
      var outTok = Number(r.outputTokens);
      if (!(outTok > 0)) continue;
      var fullDur = Number.isFinite(r.durationMs) && r.durationMs > 0
        ? r.durationMs
        : (r.ttftMs != null && r.streamingMs != null && (r.ttftMs + r.streamingMs) > 0 ? r.ttftMs + r.streamingMs : null);
      var bufferedTail = (r.tpsMode === 'stream' || (r.tpsMode == null && r.tpsDurationMs != null && r.streamingMs != null && r.tpsDurationMs === r.streamingMs))
        && isBufferedTailFlush(outTok, r.streamingMs, fullDur);
      var tpsMode = bufferedTail ? 'whole' : r.tpsMode;
      var speedDur = bufferedTail ? fullDur : (r.tpsDurationMs > 0 ? r.tpsDurationMs : fullDur);
      if (!(speedDur > 0)) continue;
      var wholeTps = Number.isFinite(r.wholeTps) && r.wholeTps > 0
        ? r.wholeTps
        : (fullDur > 0 ? Number((outTok * 1000 / fullDur).toFixed(1)) : null);
      var tps = bufferedTail
        ? wholeTps
        : (Number.isFinite(r.tps) ? r.tps : outTok * 1000 / speedDur);
      if (!(tps > 0) || !Number.isFinite(tps)) continue;
      valid.push({ outputTokens: outTok, streamingMs: r.streamingMs, tpsMode: tpsMode, tps: tps, wholeTps: wholeTps });
    }
    if (!valid.length) return null;
    var sustained = valid.filter(function (r) {
      return r.streamingMs != null &&
        r.streamingMs >= minStreamMs &&
        r.outputTokens >= minOutputTokens &&
        r.tpsMode !== 'whole';
    });
    var pool = sustained.length ? sustained : valid;
    var maxOf = function (list) {
      var peak = -Infinity;
      for (var j = 0; j < list.length; j++) if (list[j].tps > peak) peak = list[j].tps;
      return Number.isFinite(peak) ? peak : null;
    };
    if (pool.length < minSamplesForFence) return maxOf(pool);
    var sorted = pool.map(function (r) { return r.tps; }).sort(function (a, b) { return a - b; });
    var quantile = function (p) {
      var pos = (sorted.length - 1) * p;
      var lo = Math.floor(pos);
      var hi = Math.ceil(pos);
      return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
    };
    var q1 = quantile(0.25);
    var q3 = quantile(0.75);
    var fence = Math.max(q3 + iqrFactor * (q3 - q1), q3 * 1.25);
    var accepted = pool.filter(function (r) { return r.tps <= fence || (r.wholeTps != null && r.wholeTps >= r.tps * 0.5); });
    return accepted.length ? maxOf(accepted) : sorted[sorted.length - 1];
  }

  function normalizeModelEnum(v) {
    if (v === null || v === undefined || v === '' || v === 0 || v === 'MODEL_UNSPECIFIED') return null;
    return String(v);
  }

  function isUnspecifiedEnum(v) {
    return v === null || v === undefined || v === '' || v === 0 || v === '0' || v === 'MODEL_UNSPECIFIED';
  }

  function mapRawCategories(rawGroups) {
    if (!Array.isArray(rawGroups)) return [];
    return rawGroups.map(function (group, index) {
      var rawLabel = group?.name || group?.label || TOKEN_TYPE_MAP[group?.type] || 'Unspecified';
      var rawChildren = Array.isArray(group?.children) ? group.children : [];
      var children = rawChildren.map(function (ch) {
        return {
          label: ch?.name || ch?.label || '',
          tokens: num(ch?.numTokens ?? ch?.tokens)
        };
      });
      return {
        key: 'group-' + index,
        label: rawLabel,
        tokens: num(group?.numTokens ?? group?.tokens),
        children: children,
        tone: 'active'
      };
    });
  }

  function normalizeGeneration(gm, index, currentModelConfig) {
    var chat = gm?.chatModel || {};
    var usage = chat?.usage || {};
    var plannerConfig = gm?.plannerConfig || {};
    var startMeta = chat?.chatStartMetadata || {};
    var cwm = startMeta?.contextWindowMetadata || null;

    var inputTokens = num(usage.inputTokens);
    var cacheReadTokens = num(usage.cacheReadTokens);
    var cacheWriteTokens = num(usage.cacheWriteTokens);
    var outputTokens = num(usage.outputTokens);
    var thinkingTokens = num(usage.thinkingOutputTokens ?? usage.thinkingTokens);
    var responseTokens = num(usage.responseOutputTokens ?? usage.responseTokens);

    var hasProviderInput = (hasNumericField(usage, 'inputTokens') || hasNumericField(usage, 'cacheReadTokens'))
      && (inputTokens + cacheReadTokens > 0);
    var providerInputTokens = hasProviderInput ? (inputTokens + cacheReadTokens) : null;

    var modelEnum = normalizeModelEnum(chat?.model ?? plannerConfig?.planModel);
    var executionModelEnum = normalizeModelEnum(plannerConfig?.planExecuteConfig?.executionModel);
    if (isUnspecifiedEnum(executionModelEnum)) executionModelEnum = null;

    var role = '';
    if (executionModelEnum && modelEnum) {
      role = String(modelEnum) === String(executionModelEnum) ? 'execution' : 'planner';
    }

    var rawName = plannerConfig?.modelName || chat?.responseModel || '';
    if (!rawName && typeof modelEnum === 'string' && !/^MODEL_PLACEHOLDER|^MODEL_UNSPECIFIED|^\d+$/.test(modelEnum)) {
      rawName = modelEnum;
    }
    if (!rawName && currentModelConfig) {
      var cfgEnum = normalizeModelEnum(currentModelConfig.model ?? currentModelConfig.modelOrAlias?.value);
      if (!cfgEnum || !modelEnum || String(cfgEnum) === String(modelEnum)) {
        rawName = currentModelConfig.label || currentModelConfig.modelId || '';
      }
    }

    var rawGroups = cwm?.tokenBreakdown?.groups || [];
    var usedEst = num(cwm?.estimatedTokensUsed) || num(cwm?.tokenBreakdown?.totalTokens);
    var maxCtx = num(cwm?.maxContextTokens);
    var context = (maxCtx > 0 || usedEst > 0 || rawGroups.length > 0) ? {
      usedTokens: usedEst,
      maxTokens: maxCtx > 0 ? maxCtx : null,
      categories: mapRawCategories(rawGroups)
    } : null;

    var stepIndices = Array.isArray(gm?.stepIndices)
      ? gm.stepIndices.map(Number).filter(Number.isFinite)
      : [];

    return {
      index: index,
      executionId: gm?.executionId || '',
      error: gm?.error || '',
      stepIndices: stepIndices,
      modelName: rawName,
      modelEnum: modelEnum,
      executionModelEnum: executionModelEnum,
      role: role,
      providerInputTokens: providerInputTokens,
      inputTokens: inputTokens,
      cacheReadTokens: cacheReadTokens,
      cacheWriteTokens: cacheWriteTokens,
      outputTokens: outputTokens,
      thinkingTokens: thinkingTokens,
      responseTokens: responseTokens,
      ttftMs: parseDurationMs(chat?.timeToFirstToken),
      streamingMs: parseDurationMs(chat?.streamingDuration),
      context: context
    };
  }

  function mergeGenerations(trajGms, sliceGms, totalSliceLen, currentModelConfig) {
    var base = Array.isArray(trajGms) ? trajGms.slice() : [];
    var slice = Array.isArray(sliceGms) ? sliceGms : [];
    if (!base.length && slice.length) {
      return slice.map(function (gm, i) { return normalizeGeneration(gm, i, currentModelConfig); });
    }
    if (slice.length) {
      var totalLen = Number(totalSliceLen) || slice.length;
      var sliceStart = Math.max(0, totalLen - slice.length);
      for (var i = 0; i < slice.length; i++) {
        var targetIdx = sliceStart + i;
        if (targetIdx >= base.length || !base[targetIdx]) {
          base[targetIdx] = slice[i];
        } else if (slice[i]) {
          var prevGm = base[targetIdx];
          var nextGm = slice[i];
          var existingUsage = prevGm?.chatModel?.usage;
          var liveUsage = nextGm?.chatModel?.usage;
          if (!existingUsage || liveUsage) {
            var mergedChat = Object.assign({}, prevGm?.chatModel || {}, nextGm?.chatModel || {});
            if (!nextGm?.chatModel?.chatStartMetadata && prevGm?.chatModel?.chatStartMetadata) {
              mergedChat.chatStartMetadata = prevGm.chatModel.chatStartMetadata;
            }
            var mergedPlanner = Object.assign({}, prevGm?.plannerConfig || {}, nextGm?.plannerConfig || {});
            if (!nextGm?.plannerConfig?.modelName && prevGm?.plannerConfig?.modelName) {
              mergedPlanner.modelName = prevGm.plannerConfig.modelName;
            }
            base[targetIdx] = Object.assign({}, prevGm, nextGm, {
              chatModel: mergedChat,
              plannerConfig: mergedPlanner
            });
          }
        }
      }
      base = base.filter(Boolean);
    }
    return base.map(function (gm, i) { return normalizeGeneration(gm, i, currentModelConfig); });
  }

  function mergeSteps(trajSteps, sliceSteps, totalSliceLen) {
    var base = Array.isArray(trajSteps) ? trajSteps.slice() : [];
    var slice = Array.isArray(sliceSteps) ? sliceSteps : [];
    if (!base.length && slice.length) return slice;
    if (slice.length) {
      var totalLen = Number(totalSliceLen) || slice.length;
      var sliceStart = Math.max(0, totalLen - slice.length);
      for (var i = 0; i < slice.length; i++) {
        var targetIdx = sliceStart + i;
        if (targetIdx >= base.length || slice[i]) {
          base[targetIdx] = slice[i];
        }
      }
    }
    return base;
  }

  function isUserInputStep(step) {
    if (!step) return false;
    return step.type === 'CORTEX_STEP_TYPE_USER_INPUT' ||
      step.type === 14 ||
      step.step?.case === 'userInput' ||
      Boolean(step.userInput);
  }

  function isErrorStep(step) {
    if (!step) return false;
    return step.type === 'CORTEX_STEP_TYPE_ERROR_MESSAGE' ||
      step.type === 12 ||
      step.step?.case === 'errorMessage' ||
      Boolean(step.errorMessage);
  }

  function isCheckpointStep(step) {
    if (!step) return false;
    return step.type === 'CORTEX_STEP_TYPE_CHECKPOINT' ||
      step.type === 23 ||
      step.step?.case === 'checkpoint' ||
      Boolean(step.checkpoint);
  }

  function isCheckpointDone(step) {
    if (!step) return false;
    if (step.status === undefined || step.status === null) return true;
    return step.status === 'CORTEX_STEP_STATUS_DONE' || step.status === 3;
  }

  function stepIndexOf(step, fallbackIdx) {
    var idx = step?.metadata?.sourceTrajectoryStepInfo?.stepIndex;
    if (Number.isInteger(idx) && idx >= 0) return idx;
    return fallbackIdx;
  }

  function contextSnapshot(generation, fallbackTokens, latestCheckpoint, liveCtx, currentModelConfig) {
    var metadata = generation?.context || null;
    var liveGroups = Array.isArray(liveCtx?.tokenGroups) && liveCtx.tokenGroups.length
      ? mapRawCategories(liveCtx.tokenGroups)
      : [];
    var liveMaxTokens = num(liveCtx?.maxContextTokens);
    var liveEstTokens = num(liveCtx?.estimatedTokensUsed);

    var reportedMaxTokens = (metadata?.maxTokens > 0 ? metadata.maxTokens : null) ??
      (liveMaxTokens > 0 ? liveMaxTokens : null) ??
      inferMaxContext(currentModelConfig || (generation?.modelName ? { label: generation.modelName } : null));

    var actual = generation?.providerInputTokens;
    var hasActual = Number.isFinite(actual) && actual > 0;
    var estimatedUsedTokens = metadata?.usedTokens ?? (liveEstTokens > 0 ? liveEstTokens : null);
    var baseUsedTokens = hasActual ? actual : Math.max(0, estimatedUsedTokens ?? fallbackTokens ?? 0);

    var sourceCategories = (metadata?.categories && metadata.categories.length)
      ? metadata.categories
      : liveGroups;

    var rawGroups = sourceCategories.flatMap(function (group) {
      var skills = group.label === 'System Prompt' && Array.isArray(group.children)
        ? group.children.find(function (child) { return String(child?.label || '').toLowerCase() === 'skills'; })
        : null;
      if (skills && skills.tokens > 0) {
        return [
          Object.assign({}, group, { tokens: Math.max(0, group.tokens - skills.tokens) }),
          { key: 'skills', label: 'Skills', tokens: skills.tokens, tone: 'active' }
        ];
      }
      return [group];
    }).filter(function (group) { return Number.isFinite(group.tokens) && group.tokens > 0; });

    var genMaxStep = Array.isArray(generation?.stepIndices) && generation.stepIndices.length
      ? Math.max.apply(null, generation.stepIndices)
      : -1;

    var isPostCompact = Boolean(
      latestCheckpoint &&
      Number.isFinite(latestCheckpoint.stepIndex) &&
      latestCheckpoint.stepIndex > genMaxStep &&
      genMaxStep >= 0 &&
      baseUsedTokens > 0
    );

    var usedTokens = baseUsedTokens;
    var groups = rawGroups;
    var compactedPending = false;
    var preCompactUsedTokens = null;
    var preCompactPercent = null;

    if (isPostCompact) {
      var summaryEst = Number(latestCheckpoint.summaryTokens) > 0
        ? Number(latestCheckpoint.summaryTokens)
        : Math.min(Math.round(baseUsedTokens * 0.12), 12000);
      var nonMessages = rawGroups.filter(function (g) {
        return !/^(?:chat\s+)?messages$/i.test(String(g.label || ''));
      });
      var fixedTokens = nonMessages.length
        ? nonMessages.reduce(function (sum, g) { return sum + Math.max(0, g.tokens); }, 0)
        : Math.min(Math.round(baseUsedTokens * 0.12), 18000);
      var estTotal = fixedTokens + summaryEst;
      if (estTotal < baseUsedTokens) {
        compactedPending = true;
        preCompactUsedTokens = baseUsedTokens;
        var baseMax = reportedMaxTokens != null && baseUsedTokens <= reportedMaxTokens ? reportedMaxTokens : null;
        preCompactPercent = baseMax ? Number((baseUsedTokens / baseMax * 100).toFixed(1)) : null;
        usedTokens = estTotal;
        if (nonMessages.length) {
          groups = nonMessages.concat([{ key: 'messages-compacted', label: 'Chat Messages', tokens: summaryEst, tone: 'active' }]);
        } else {
          groups = [];
        }
      }
    }

    // An inconsistent capacity cannot support an honest utilization percentage.
    var maxTokens = reportedMaxTokens != null && usedTokens <= reportedMaxTokens ? reportedMaxTokens : null;
    var percent = function (tokens) { return maxTokens ? Number((tokens / maxTokens * 100).toFixed(1)) : null; };

    var total = groups.reduce(function (sum, group) { return sum + Math.max(0, group.tokens); }, 0);
    // Largest remainders preserve the exact total across estimated category shares.
    var apportioned = groups.map(function (group) { return total ? usedTokens * Math.max(0, group.tokens) / total : 0; });
    var counts = apportioned.map(Math.floor);
    var order = apportioned.map(function (value, index) {
      return { index: index, remainder: value - counts[index] };
    }).sort(function (a, b) { return b.remainder - a.remainder; });

    if (total && order.length) {
      var sumCounts = counts.reduce(function (a, b) { return a + b; }, 0);
      for (var i = 0, remaining = usedTokens - sumCounts; i < remaining; i++) {
        counts[order[i % order.length].index]++;
      }
    }

    var categories = groups.map(function (group, index) {
      var tok = total ? counts[index] : group.tokens;
      return Object.assign({}, group, {
        reportedTokens: group.tokens,
        tokens: tok,
        estimated: true,
        percent: percent(tok)
      });
    });

    if (!categories.length && usedTokens > 0) {
      categories.push({
        key: 'input',
        label: '輸入上下文',
        tokens: usedTokens,
        estimated: !hasActual || compactedPending,
        percent: percent(usedTokens),
        tone: 'active'
      });
    }

    var freeTokens = maxTokens == null ? null : maxTokens - usedTokens;
    if (freeTokens != null) {
      categories.push({
        key: 'free',
        label: '剩餘空間',
        tokens: freeTokens,
        percent: percent(freeTokens),
        tone: 'free'
      });
    }

    return {
      usedTokens: usedTokens,
      maxTokens: maxTokens,
      reportedMaxTokens: reportedMaxTokens,
      autoCompressionMaxTokens: metadata?.maxTokens > 0 ? metadata.maxTokens : (liveMaxTokens > 0 ? liveMaxTokens : null),
      estimatedUsedTokens: estimatedUsedTokens,
      usedPercent: percent(usedTokens),
      freePercent: freeTokens == null ? null : percent(freeTokens),
      categories: categories,
      compactedPending: compactedPending,
      preCompactUsedTokens: preCompactUsedTokens,
      preCompactPercent: preCompactPercent,
      source: compactedPending ? 'post-compact-estimate' : hasActual ? 'provider-usage' : metadata ? 'client-estimate' : 'fallback'
    };
  }

  function computeModelContexts(generations, checkpointSteps, postCompactSnapshot, currentModelConfig) {
    var gens = Array.isArray(generations) ? generations : [];
    var valid = gens.filter(function (g) {
      return g && (g.modelName || g.modelEnum) &&
        ((Number.isFinite(g.providerInputTokens) && g.providerInputTokens > 0) || (g.context && g.context.usedTokens > 0));
    });
    var knownExecutionEnum = (valid.find(function (g) { return g.executionModelEnum; }) || {}).executionModelEnum || null;
    var hasOrchestrator = Boolean(knownExecutionEnum) ||
      valid.some(function (g) { return g.role === 'execution' || g.role === 'planner' || /orchestrator/i.test(g.modelName || ''); }) ||
      /orchestrator/i.test(currentModelConfig?.label || currentModelConfig?.modelId || '');

    var map = new Map();
    var lastKey = '';
    for (var i = 0; i < valid.length; i++) {
      var g = valid[i];
      var used = Number.isFinite(g.providerInputTokens) && g.providerInputTokens > 0 ? g.providerInputTokens : g.context.usedTokens;
      var rawMax = g.context?.maxTokens > 0 ? g.context.maxTokens : null;
      var maxTokens = rawMax != null && used <= rawMax ? rawMax : null;
      var inferredRole = g.role || (knownExecutionEnum && g.modelEnum ? (String(g.modelEnum) === String(knownExecutionEnum) ? 'execution' : 'planner') : '');
      var role = hasOrchestrator ? (inferredRole || 'planner') : '';
      var fullName = g.modelName || (g.modelEnum ? String(g.modelEnum) : 'Unknown');
      var shortName = shortModelName(fullName);
      var key = role + ':' + shortName.toLowerCase();
      var prev = map.get(key);
      var compactions = prev?.compactions || 0;
      if (prev && prev.usedTokens > 0 && used < prev.usedTokens * 0.72 && prev.usedTokens - used > 30000) {
        compactions++;
      }
      var resolvedMax = maxTokens ?? prev?.maxTokens ?? null;
      var usedPercent = resolvedMax ? Number((used / resolvedMax * 100).toFixed(1)) : null;
      map.set(key, {
        key: key,
        role: role,
        shortName: shortName,
        fullName: fullName,
        usedTokens: used,
        maxTokens: resolvedMax,
        usedPercent: usedPercent,
        compactions: compactions,
        isCurrent: false
      });
      lastKey = key;
    }

    var models = Array.from(map.values()).map(function (entry) {
      var isCurrent = entry.key === lastKey;
      if (isCurrent && postCompactSnapshot?.compactedPending && postCompactSnapshot.usedTokens > 0) {
        var resolvedMax = postCompactSnapshot.maxTokens ?? entry.maxTokens;
        return Object.assign({}, entry, {
          isCurrent: isCurrent,
          usedTokens: postCompactSnapshot.usedTokens,
          maxTokens: resolvedMax,
          usedPercent: resolvedMax ? Number((postCompactSnapshot.usedTokens / resolvedMax * 100).toFixed(1)) : entry.usedPercent
        });
      }
      return Object.assign({}, entry, { isCurrent: isCurrent });
    });

    var detectedCompactions = models.reduce(function (sum, entry) { return sum + entry.compactions; }, 0);
    var cpCount = Array.isArray(checkpointSteps) ? checkpointSteps.length : 0;
    var compactions = Math.max(cpCount, detectedCompactions);
    if (models.length === 1 && compactions > models[0].compactions) {
      models[0].compactions = compactions;
    }
    return { models: models, hasOrchestrator: hasOrchestrator, compactions: compactions };
  }

  function computeTelemetry(generations, steps, totalStepsLength) {
    var turnCount = 0;
    var errorStepCount = 0;
    var stepInputFallback = 0;
    var stepCacheFallback = 0;
    var stepOutputFallback = 0;
    var latestStepInput = 0;
    var latestStepCache = 0;
    var latestStepOutput = 0;

    for (var i = 0; i < steps.length; i++) {
      var st = steps[i];
      if (!st) continue;
      if (isUserInputStep(st)) {
        var content = st.userInput?.userResponse || st.step?.value?.userResponse || st.content || '';
        if (!/^Error: The stream was interrupted/i.test(String(content))) {
          turnCount++;
        }
      }
      if (isErrorStep(st)) {
        errorStepCount++;
      }
      var mu = st.metadata?.modelUsage;
      if (mu) {
        var si = num(mu.inputTokens);
        var sc = num(mu.cacheReadTokens);
        var so = num(mu.outputTokens);
        stepInputFallback += si;
        stepCacheFallback += sc;
        stepOutputFallback += so;
        if (si + sc + so > 0) {
          latestStepInput = si;
          latestStepCache = sc;
          latestStepOutput = so;
        }
      }
    }

    var totalInput = 0;
    var totalCache = 0;
    var totalOutput = 0;
    var totalThinking = 0;
    var requests = [];
    var ttfts = [];
    var modelTimeMs = 0;
    var reqErrorCount = 0;

    for (var gIdx = 0; gIdx < generations.length; gIdx++) {
      var g = generations[gIdx];
      if (!g) continue;
      totalInput += g.inputTokens;
      totalCache += g.cacheReadTokens;
      totalOutput += g.outputTokens;
      totalThinking += g.thinkingTokens;
      if (g.error) reqErrorCount++;

      if (g.modelName || g.modelEnum || g.error || g.outputTokens > 0) {
        var speed = resolveRequestSpeed({
          outputTokens: g.outputTokens,
          ttftMs: g.ttftMs,
          streamingMs: g.streamingMs
        });
        if (g.outputTokens > 0 && g.streamingMs > 0 && g.ttftMs != null) {
          modelTimeMs += g.ttftMs + g.streamingMs;
          ttfts.push(g.ttftMs);
        } else if (g.ttftMs != null && g.outputTokens > 0) {
          ttfts.push(g.ttftMs);
        }
        requests.push({
          model: g.modelName || g.modelEnum || '',
          outputTokens: g.outputTokens,
          ttftMs: g.ttftMs,
          streamingMs: g.streamingMs,
          durationMs: speed.durationMs,
          tpsDurationMs: speed.tpsDurationMs,
          tps: speed.tps,
          wholeTps: speed.wholeTps,
          tpsMode: speed.tpsMode
        });
      }
    }

    if (totalInput + totalCache + totalOutput === 0 && (stepInputFallback + stepCacheFallback + stepOutputFallback > 0)) {
      totalInput = stepInputFallback;
      totalCache = stepCacheFallback;
      totalOutput = stepOutputFallback;
    }

    var totalInputAndCache = totalInput + totalCache;
    var cacheHitPercent = totalInputAndCache > 0
      ? Number((totalCache / totalInputAndCache * 100).toFixed(1))
      : null;

    var speeds = requests.map(function (r) { return r.tps; }).filter(Number.isFinite);
    var completeRequests = requests.filter(function (r) { return r.tps != null && r.outputTokens > 0; });
    var requestDuration = completeRequests.reduce(function (sum, r) {
      return sum + (r.tpsDurationMs > 0 ? r.tpsDurationMs : (r.durationMs || 0));
    }, 0);
    var totalCompleteOut = completeRequests.reduce(function (sum, r) { return sum + r.outputTokens; }, 0);
    var avgTps = requestDuration > 0 ? Number((totalCompleteOut * 1000 / requestDuration).toFixed(1)) : null;

    var requestsByModel = new Map();
    for (var rIdx = 0; rIdx < requests.length; rIdx++) {
      var req = requests[rIdx];
      var mId = modelIdentity(req.model).id || '__unknown__';
      if (!requestsByModel.has(mId)) requestsByModel.set(mId, []);
      requestsByModel.get(mId).push(req);
    }
    var peakTps = null;
    requestsByModel.forEach(function (group) {
      var groupPeak = robustPeakTps(group);
      if (groupPeak != null && (peakTps == null || groupPeak > peakTps)) {
        peakTps = groupPeak;
      }
    });

    var avgTtftMs = ttfts.length ? Math.round(ttfts.reduce(function (a, b) { return a + b; }, 0) / ttfts.length) : null;
    var latestTps = speeds.length ? speeds[speeds.length - 1] : null;
    var stepCount = Math.max(steps.length, Number(totalStepsLength) || 0);

    return {
      turnCount: turnCount,
      stepCount: stepCount,
      totalTokens: totalInputAndCache + totalOutput,
      inputTokens: totalInput,
      cacheReadTokens: totalCache,
      outputTokens: totalOutput,
      thinkingTokens: totalThinking,
      cacheHitPercent: cacheHitPercent,
      tps: avgTps,
      peakTps: peakTps,
      latestTps: latestTps,
      avgTtftMs: avgTtftMs,
      modelTimeMs: modelTimeMs || null,
      requestCount: requests.length,
      errorCount: errorStepCount + reqErrorCount,
      latestStepInput: latestStepInput,
      latestStepCache: latestStepCache,
      latestStepOutput: latestStepOutput
    };
  }

  function parseTrajectory(trajectoryJson, liveSlice, liveCtx, compactedStepIndices, currentModelConfig) {
    var traj = trajectoryJson?.trajectory || trajectoryJson || {};
    var trajGms = Array.isArray(traj.generatorMetadata) ? traj.generatorMetadata : [];
    var sliceGms = Array.isArray(liveSlice?.generatorMetadatasInSlice) ? liveSlice.generatorMetadatasInSlice : [];
    var generations = mergeGenerations(trajGms, sliceGms, liveSlice?.totalGeneratorMetadataLength, currentModelConfig);

    var trajSteps = Array.isArray(traj.steps) ? traj.steps : [];
    var sliceSteps = Array.isArray(liveSlice?.stepsInSlice) ? liveSlice.stepsInSlice : [];
    var steps = mergeSteps(trajSteps, sliceSteps, liveSlice?.totalStepsLength);
    var totalStepsLength = Number(trajectoryJson?.numTotalSteps) || Number(liveSlice?.totalStepsLength) || steps.length;

    var checkpointSet = new Set();
    var latestCompletedCp = null;
    for (var i = 0; i < steps.length; i++) {
      var st = steps[i];
      if (!isCheckpointStep(st)) continue;
      var sIdx = stepIndexOf(st, i);
      checkpointSet.add(sIdx);
      if (isCheckpointDone(st)) {
        if (!latestCompletedCp || sIdx >= latestCompletedCp.stepIndex) {
          latestCompletedCp = {
            stepIndex: sIdx,
            summaryTokens: estimateCheckpointTokens(st)
          };
        }
      }
    }

    if (Array.isArray(compactedStepIndices)) {
      for (var c = 0; c < compactedStepIndices.length; c++) {
        var ci = Number(compactedStepIndices[c]);
        if (!Number.isFinite(ci) || ci < 0) continue;
        checkpointSet.add(ci);
        if (!latestCompletedCp || ci > latestCompletedCp.stepIndex) {
          latestCompletedCp = { stepIndex: ci, summaryTokens: 0 };
        }
      }
    }

    var checkpointSteps = Array.from(checkpointSet).sort(function (a, b) { return a - b; });
    var latestGen = null;
    for (var g = generations.length - 1; g >= 0; g--) {
      var cand = generations[g];
      if (cand && (cand.context || cand.providerInputTokens > 0 || cand.inputTokens > 0 || cand.cacheReadTokens > 0)) {
        latestGen = cand;
        break;
      }
    }
    if (!latestGen && generations.length) {
      latestGen = generations[generations.length - 1];
    }

    var telemetry = computeTelemetry(generations, steps, totalStepsLength);
    var fallbackTokens = latestGen
      ? (latestGen.inputTokens + latestGen.cacheReadTokens)
      : (telemetry.latestStepInput + telemetry.latestStepCache);

    var snapshot = contextSnapshot(latestGen, fallbackTokens, latestCompletedCp, liveCtx, currentModelConfig);
    var multiModel = computeModelContexts(generations, checkpointSteps, snapshot, currentModelConfig);

    var resolvedInputTokens = latestGen ? latestGen.inputTokens : telemetry.latestStepInput;
    var resolvedCacheTokens = latestGen ? latestGen.cacheReadTokens : telemetry.latestStepCache;
    var resolvedOutputTokens = latestGen ? latestGen.outputTokens : telemetry.latestStepOutput;

    var rawModelLabel = currentModelConfig?.label || latestGen?.modelName || currentModelConfig?.modelId || t('Model', '模型');
    // Preserve Orchestrator and all model proper nouns untranslated.
    var displayModel = String(rawModelLabel).replace(/^Gemini\s+/i, '');

    return {
      modelName: rawModelLabel,
      shortModel: displayModel,
      contextWindow: Object.assign({}, snapshot, multiModel, {
        inputTokens: resolvedInputTokens,
        cacheReadTokens: resolvedCacheTokens,
        outputTokens: resolvedOutputTokens
      }),
      telemetry: telemetry,
      generationsCount: generations.length
    };
  }

  function renderRing(E, frac, size, color) {
    var r = 13;
    var C = 2 * Math.PI * r;
    var f = (frac === undefined || frac === null || isNaN(frac)) ? 0 : Math.max(0, Math.min(1, Number(frac)));
    return E.createElement('svg', {
      width: size,
      height: size,
      viewBox: '0 0 32 32',
      className: 'shrink-0 transform -rotate-90',
      'aria-hidden': 'true'
    },
    E.createElement('circle', {
      cx: 16, cy: 16, r: r, fill: 'none',
      stroke: 'currentColor', strokeOpacity: 0.24, strokeWidth: 3.4
    }),
    E.createElement('circle', {
      cx: 16, cy: 16, r: r, fill: 'none',
      stroke: color, strokeWidth: 3.6, strokeLinecap: 'round',
      strokeDasharray: C.toFixed(2),
      strokeDashoffset: (C * (1 - f)).toFixed(2)
    }));
  }

  function colorForCategory(c, idx) {
    if (c.key === 'free' || c.tone === 'free') return PALETTE['剩餘空間'];
    return PALETTE[c.label] || FALLBACK_SWATCHES[idx % FALLBACK_SWATCHES.length];
  }

  function renderContextIndicator(opts) {
    if (!opts || !opts.E) return null;
    try {
      if (typeof window !== 'undefined' && window.__agySettingsUI && typeof window.__agySettingsUI.ensureStyles === 'function') {
        window.__agySettingsUI.ensureStyles();
      }
    } catch (_) {}
    var E = opts.E;
    var gz = opts.gz;
    var rx = opts.rx;
    var conversationId = opts.conversationId;
    var isRunning = Boolean(opts.isRunning);
    var onCompactNow = opts.onCompactNow;
    var autoCompact = Boolean(opts.autoCompact);
    var setAutoCompact = opts.setAutoCompact;
    var open = Boolean(opts.open);
    var setOpen = opts.setOpen;
    var activePool = opts.activePool;
    var onRefreshQuota = opts.onRefreshQuota;
    var onJumpUsage = opts.onJumpUsage;
    var parsed = opts.parsed || parseTrajectory(null, null, null, null, opts.currentModelConfig);

    var cw = parsed.contextWindow || {};
    var stats = parsed.telemetry || {};
    var compactPrefix = cw.compactedPending ? '≈' : '';

    var usedPctNum = cw.usedPercent;
    var usedFrac = usedPctNum != null
      ? Math.max(0.04, Math.min(1, usedPctNum / 100))
      : (cw.usedTokens > 0 ? 0.08 : 0);
    var ringColor = usedPctNum >= 95 ? '#ef4444' : usedPctNum >= 80 ? '#f59e0b' : '#3b82f6';

    var pillText = usedPctNum != null
      ? compactPrefix + (usedPctNum >= 10 || Math.abs(usedPctNum - Math.round(usedPctNum)) < 0.05
        ? Math.round(usedPctNum)
        : usedPctNum.toFixed(1)) + '%'
      : (cw.usedTokens > 0 ? compactPrefix + formatTok(cw.usedTokens) : '0%');

    var sortedCategories = (Array.isArray(cw.categories) ? cw.categories.slice() : []).sort(function (a, b) {
      var ra = categoryRank(a.label);
      var rb = categoryRank(b.label);
      if (ra !== rb) return ra - rb;
      return (b.tokens || 0) - (a.tokens || 0);
    });

    var usedWord = t('Used', '已使用');
    var remWord = t('Remaining', '剩餘');
    var usedHeadline = cw.usedPercent == null
      ? compactPrefix + formatTok(cw.usedTokens)
      : (cw.compactedPending ? '≈' : '') + usedWord + ' ' + cw.usedPercent.toFixed(1) + '%';
    var remainHeadline = cw.freePercent != null ? remWord + ' ' + cw.freePercent.toFixed(1) + '%' : '';
    var capacityRight = cw.maxTokens == null
      ? compactPrefix + formatTok(cw.usedTokens)
      : compactPrefix + formatTok(cw.usedTokens) + ' / ' + formatTok(cw.maxTokens);

    var stepTotalIn = (cw.cacheReadTokens || 0) + (cw.inputTokens || 0);
    var stepCachePct = stepTotalIn > 0 ? (cw.cacheReadTokens / stepTotalIn * 100).toFixed(1) + '%' : null;
    var stepNewPct = stepTotalIn > 0 ? (cw.inputTokens / stepTotalIn * 100).toFixed(1) + '%' : null;

    var multiModels = Array.isArray(cw.models) ? cw.models : [];
    var showOrchestrator = Boolean(cw.hasOrchestrator) && (multiModels.length > 1 || multiModels.some(function (m) { return Boolean(m.role); }));

    var lang = opts.lang || curLang();
    var h5Pct = activePool?.h5?.remainingFraction !== undefined ? Math.round(activePool.h5.remainingFraction * 100) + '%' : '--';
    var wkPct = activePool?.weekly?.remainingFraction !== undefined ? Math.round(activePool.weekly.remainingFraction * 100) + '%' : '--';
    var h5Reset = formatReset(activePool?.h5?.subtext, true);
    var wkReset = formatReset(activePool?.weekly?.subtext, true);
    var compactCountLabel = t('Compacted ' + cw.compactions + 'x', '已壓縮 ' + cw.compactions + ' 次');
    var preCompactNote = lang === 'zh-Hant'
      ? ('壓縮前 ' + cw.preCompactPercent + '% (' + formatTok(cw.preCompactUsedTokens) + ')，下次發送後更新精確值')
      : lang === 'zh-Hans'
        ? ('压缩前 ' + cw.preCompactPercent + '% (' + formatTok(cw.preCompactUsedTokens) + ')，下次发送后更新精确值')
        : ('Pre-compact ' + cw.preCompactPercent + '% (' + formatTok(cw.preCompactUsedTokens) + '), exact count updates on next send');

    var vw = typeof window !== 'undefined' ? (window.innerWidth || 0) : 0;
    var vh = typeof window !== 'undefined' ? (window.innerHeight || 0) : 0;
    var isShortViewport = vh > 0 && vh < 500;
    var isWideViewport = vw >= 640;

    var popover = (open && typeof document !== 'undefined' && gz && typeof gz.createPortal === 'function')
      ? gz.createPortal(
        E.createElement('div', {
          style: {
            position: 'fixed',
            inset: 0,
            zIndex: 5100,
            backgroundColor: 'rgba(0,0,0,0.35)',
            display: 'flex',
            alignItems: isShortViewport ? 'center' : 'flex-end',
            justifyContent: isWideViewport ? 'flex-end' : 'center',
            padding: isShortViewport ? '8px 12px' : '12px 12px 76px 12px'
          },
          'data-testid': 'agy-context-backdrop',
          onClick: function () { setOpen && setOpen(false); }
        },
        E.createElement('div', {
          'data-testid': 'agy-context-popover',
          'data-no-i18n': '1',
          onClick: function (ev) { ev.stopPropagation(); },
          style: {
            width: 'min(368px, calc(100vw - 24px))',
            maxHeight: isShortViewport ? 'calc(100vh - 20px)' : 'calc(100vh - 96px)',
            overflowY: 'auto',
            backgroundColor: 'var(--card, var(--background, #161618))',
            color: 'var(--foreground, #f4f4f5)',
            borderColor: 'var(--border, rgba(148,163,184,0.28))',
            boxShadow: '0 20px 50px rgba(0,0,0,0.55)'
          },
          className: 'border rounded-2xl p-3.5 flex flex-col gap-2.5 text-sm'
        },
        // Header: title + compaction badge + untranslated model pill
        E.createElement('div', { className: 'flex items-center justify-between gap-2' },
          E.createElement('div', { className: 'flex items-center gap-1.5 min-w-0' },
            E.createElement('span', { className: 'text-xs font-medium text-foreground' }, t('Context Window', '上下文視窗')),
            cw.compactedPending
              ? E.createElement('span', {
                'data-testid': 'agy-compact-pending-badge',
                style: {
                  fontSize: '10.5px', padding: '1px 6px', borderRadius: '9999px',
                  background: 'rgba(59, 130, 246, 0.16)',
                  color: 'var(--primary, #60a5fa)', whiteSpace: 'nowrap'
                }
              }, t('Just compacted (est.)', '剛完成壓縮（估）'))
              : (cw.compactions > 0 && E.createElement('span', {
                'data-testid': 'agy-compaction-count-badge',
                style: {
                  fontSize: '10.5px', padding: '1px 6px', borderRadius: '9999px',
                  background: 'var(--secondary, rgba(148,163,184,0.16))',
                  color: 'var(--muted-foreground)', whiteSpace: 'nowrap'
                }
              }, compactCountLabel))
          ),
          E.createElement('span', {
            'data-testid': 'agy-context-model-badge',
            'data-ag-no-i18n': '1',
            className: 'px-2 py-0.5 rounded-md text-[11px] font-medium border agy-badge-blue truncate max-w-[165px] notranslate'
          }, parsed.shortModel)
        ),

        // Breakdown section
        E.createElement('div', { className: 'flex flex-col gap-1.5 pb-2 border-b border-border/60', 'data-testid': 'agy-context-breakdown' },
          E.createElement('div', { className: 'flex items-baseline justify-between gap-2 tabular-nums' },
            E.createElement('div', { className: 'flex items-baseline gap-2 min-w-0' },
              E.createElement('span', { className: 'text-sm font-bold text-foreground' }, usedHeadline),
              remainHeadline && E.createElement('span', { className: 'text-xs font-medium text-blue-400' }, remainHeadline)
            ),
            E.createElement('span', { className: 'text-xs text-muted-foreground whitespace-nowrap' }, capacityRight)
          ),
          cw.compactedPending && cw.preCompactPercent != null && E.createElement('div', {
            className: 'text-[11px] text-muted-foreground tabular-nums'
          }, preCompactNote),

          // Stacked multi-segment bar
          E.createElement('div', {
            style: { display: 'flex', height: '7px', gap: '1px', borderRadius: '9999px', overflow: 'hidden', background: 'var(--secondary, rgba(148,163,184,0.18))' },
            role: cw.usedPercent == null ? 'img' : 'meter',
            'aria-label': t('Context Usage', '上下文用量'),
            'aria-valuenow': cw.usedPercent ?? undefined,
            'aria-valuemin': 0,
            'aria-valuemax': 100
          },
          sortedCategories.some(function (c) { return c.key !== 'free' && (c.percent || 0) > 0; })
            ? sortedCategories.filter(function (c) { return c.key !== 'free' && (c.percent || 0) > 0; }).map(function (c, i) {
              return E.createElement('span', {
                key: c.key || i,
                style: {
                  width: Math.max(0.8, c.percent || 0) + '%',
                  background: colorForCategory(c, i),
                  height: '100%'
                }
              });
            })
            : (cw.usedTokens > 0 && E.createElement('span', {
              style: {
                width: Math.max(3, cw.usedPercent || 100) + '%',
                background: '#3b82f6',
                height: '100%'
              }
            }))
          ),

          // Category list
          sortedCategories.length > 0 && E.createElement('div', { className: 'flex flex-col gap-0.5 pt-1' },
            sortedCategories.map(function (c, i) {
              var isFree = c.key === 'free' || c.tone === 'free';
              return E.createElement('div', {
                key: c.key || i,
                className: 'flex items-center gap-2 py-0.5 text-xs tabular-nums'
              },
              E.createElement('span', {
                style: {
                  width: '9px', height: '9px', borderRadius: '2.5px', flexShrink: 0,
                  background: colorForCategory(c, i),
                  boxShadow: isFree ? 'inset 0 0 0 1px var(--border, rgba(148,163,184,0.35))' : 'none'
                }
              }),
              E.createElement('span', { className: 'flex-1 min-w-0 truncate text-secondary-foreground' }, categoryDisplayName(c.label)),
              E.createElement('span', { className: 'text-muted-foreground text-right whitespace-nowrap' }, formatTok(c.tokens)),
              E.createElement('span', { className: 'text-foreground font-medium text-right whitespace-nowrap', style: { minWidth: '3.3em' } },
                c.percent == null ? '-' : Number(c.percent).toFixed(1) + '%'
              ));
            })
          ),

          // Step cache reuse vs new input
          stepTotalIn > 0 && E.createElement('div', {
            className: 'flex flex-col gap-0.5 mt-1 pt-1.5 border-t border-border/50',
            'data-testid': 'agy-step-cache-breakdown'
          },
          E.createElement('div', { className: 'flex items-center gap-2 py-0.5 text-xs tabular-nums' },
            E.createElement('span', { style: { width: '7px', height: '7px', borderRadius: '9999px', flexShrink: 0, background: '#2563eb' } }),
            E.createElement('span', { className: 'flex-1 min-w-0 truncate text-secondary-foreground' }, t('Cached context', '快取複用上下文')),
            E.createElement('span', { className: 'text-muted-foreground text-right whitespace-nowrap' }, formatTok(cw.cacheReadTokens)),
            E.createElement('span', { className: 'text-foreground font-medium text-right whitespace-nowrap', style: { minWidth: '3.3em' } }, stepCachePct)
          ),
          E.createElement('div', { className: 'flex items-center gap-2 py-0.5 text-xs tabular-nums' },
            E.createElement('span', { style: { width: '7px', height: '7px', borderRadius: '9999px', flexShrink: 0, background: '#38bdf8' } }),
            E.createElement('span', { className: 'flex-1 min-w-0 truncate text-secondary-foreground' }, t('New input this step', '本步新增輸入')),
            E.createElement('span', { className: 'text-muted-foreground text-right whitespace-nowrap' }, formatTok(cw.inputTokens)),
            E.createElement('span', { className: 'text-foreground font-medium text-right whitespace-nowrap', style: { minWidth: '3.3em' } }, stepNewPct)
          ))
        ),

        // Orchestrator multi-model contexts
        showOrchestrator && E.createElement('div', {
          className: 'flex flex-col gap-1.5 pb-2 border-b border-border/60',
          'data-testid': 'agy-model-contexts'
        },
        E.createElement('div', { className: 'text-xs font-medium text-muted-foreground' }, t('Orchestrator Context', 'Orchestrator 上下文')),
        multiModels.map(function (entry) {
          var roleText = entry.role === 'execution' ? 'Execution' : entry.role === 'planner' ? 'Planner' : '';
          var barPct = Math.min(100, Math.max(0, entry.usedPercent ?? 0));
          var barColor = entry.usedPercent >= 95 ? '#ef4444' : entry.usedPercent >= 80 ? '#f59e0b' : entry.isCurrent ? '#2563eb' : '#60a5fa';
          return E.createElement('div', { key: entry.key, className: 'flex flex-col gap-1' },
            E.createElement('div', { className: 'flex items-center justify-between gap-2 text-xs tabular-nums' },
              E.createElement('div', { className: 'flex items-center gap-1.5 min-w-0' },
                E.createElement('span', {
                  style: {
                    width: '7px', height: '7px', borderRadius: '9999px', flexShrink: 0,
                    background: entry.isCurrent ? '#2563eb' : 'transparent',
                    border: entry.isCurrent ? 'none' : '1.5px solid var(--muted-foreground)'
                  }
                }),
                roleText && E.createElement('span', {
                  'data-ag-no-i18n': '1',
                  className: 'notranslate',
                  style: {
                    fontSize: '10px', padding: '0 4px', borderRadius: '4px',
                    background: 'var(--secondary, rgba(148,163,184,0.18))',
                    color: 'var(--muted-foreground)', flexShrink: 0
                  }
                }, roleText),
                E.createElement('span', {
                  'data-ag-no-i18n': '1',
                  className: 'truncate notranslate ' + (entry.isCurrent ? 'font-medium text-foreground' : 'text-secondary-foreground')
                }, entry.shortName),
                entry.isCurrent && E.createElement('span', {
                  style: {
                    fontSize: '10px', padding: '0 5px', borderRadius: '4px',
                    background: 'rgba(59, 130, 246, 0.16)',
                    color: 'var(--primary, #60a5fa)', flexShrink: 0
                  }
                }, t('Current', '當前')),
                entry.compactions > 0 && E.createElement('span', {
                  style: {
                    fontSize: '10px', padding: '0 4px', borderRadius: '9999px',
                    background: 'var(--secondary, rgba(148,163,184,0.18))',
                    color: 'var(--muted-foreground)', flexShrink: 0
                  }
                }, t('Compacted ' + entry.compactions + 'x', '壓縮 ' + entry.compactions + ' 次'))
              ),
              entry.usedPercent != null && E.createElement('span', { className: 'font-medium text-foreground shrink-0' }, entry.usedPercent.toFixed(1) + '%')
            ),
            E.createElement('div', { className: 'flex items-center gap-2 tabular-nums' },
              E.createElement('div', {
                style: { flex: 1, height: '4px', borderRadius: '9999px', overflow: 'hidden', background: 'var(--secondary, rgba(148,163,184,0.18))' }
              },
              E.createElement('div', { style: { width: barPct + '%', height: '100%', background: barColor, borderRadius: '9999px' } })),
              E.createElement('span', { style: { fontSize: '11px' }, className: 'text-muted-foreground whitespace-nowrap shrink-0' },
                entry.maxTokens ? formatTok(entry.usedTokens) + ' / ' + formatTok(entry.maxTokens) : formatTok(entry.usedTokens)
              )
            )
          );
        })),

        // Session telemetry stats
        E.createElement('div', {
          className: 'flex flex-col gap-1 pb-2 border-b border-border/60 text-xs tabular-nums',
          'data-testid': 'agy-session-stats'
        },
        E.createElement('div', { className: 'text-xs font-medium text-muted-foreground mb-0.5' }, t('Session Stats', '會話統計')),
        E.createElement('div', { className: 'flex items-center justify-between gap-2' },
          E.createElement('span', { className: 'text-muted-foreground' }, t('Turns / Steps', '輪次 / 步數')),
          E.createElement('span', { className: 'text-foreground font-medium' }, stats.turnCount + ' / ' + stats.stepCount)
        ),
        E.createElement('div', { className: 'flex items-center justify-between gap-2' },
          E.createElement('span', { className: 'text-muted-foreground' }, t('Total Tokens', '累計 Token')),
          E.createElement('span', { className: 'text-foreground font-medium' }, formatTok(stats.totalTokens))
        ),
        E.createElement('div', { className: 'flex items-center justify-between gap-2' },
          E.createElement('span', { className: 'text-muted-foreground' }, t('Avg / Peak / Latest speed', '平均 / 峰值 / 最近速度')),
          E.createElement('span', { className: 'text-foreground font-medium' },
            (stats.tps != null ? stats.tps : '-') + ' / ' +
            (stats.peakTps != null ? stats.peakTps : '-') + ' / ' +
            (stats.latestTps != null ? stats.latestTps : '-') + ' tok/s'
          )
        ),
        E.createElement('div', { className: 'flex items-center justify-between gap-2' },
          E.createElement('span', { className: 'text-muted-foreground' }, t('First Token Latency', '首 Token 延遲')),
          E.createElement('span', { className: 'text-foreground font-medium' }, formatDuration(stats.avgTtftMs))
        ),
        E.createElement('div', { className: 'flex items-center justify-between gap-2' },
          E.createElement('span', { className: 'text-muted-foreground' }, t('Cache Hit Rate', '快取命中率')),
          E.createElement('span', { className: 'text-foreground font-medium' }, stats.cacheHitPercent == null ? '-' : stats.cacheHitPercent + '%')
        )),

        // Preserved auto-compact toggle + compact-now button
        E.createElement('div', { className: 'flex flex-col gap-2 pb-2 border-b border-border/60' },
          E.createElement('div', { className: 'flex items-center justify-between gap-2' },
            E.createElement('div', { className: 'min-w-0 flex flex-col' },
              E.createElement('span', { className: 'text-xs font-medium text-foreground' }, t('Auto-Compact Context', '自動壓縮上下文')),
              E.createElement('span', { className: 'text-[10px] text-muted-foreground' }, t('Automatically summarize older context at 75% of the reported context window; keep recent work in the native conversation.', '上下文達已知容量 75% 時，自動整理較早內容並沿用原生對話；不再每輪壓縮。'))
            ),
            E.createElement('button', {
              type: 'button',
              role: 'switch',
              'aria-checked': autoCompact,
              'data-testid': 'agy-auto-compact-toggle',
              onClick: function () { setAutoCompact && setAutoCompact(!autoCompact); },
              style: {
                width: '36px', height: '20px', borderRadius: '9999px', padding: '2px',
                backgroundColor: autoCompact ? '#22c55e' : 'rgba(148,163,184,0.35)',
                transition: 'background-color 150ms'
              },
              className: 'relative inline-flex items-center shrink-0 cursor-pointer border-none outline-none'
            },
            E.createElement('span', {
              style: {
                width: '16px', height: '16px', borderRadius: '9999px', backgroundColor: '#ffffff',
                transform: autoCompact ? 'translateX(16px)' : 'translateX(0px)',
                transition: 'transform 150ms', display: 'block'
              }
            }))
          ),
          E.createElement('button', {
            type: 'button',
            'data-testid': 'agy-compact-now-btn',
            disabled: !onCompactNow || !conversationId || isRunning,
            onClick: function () { setOpen && setOpen(false); onCompactNow && onCompactNow(); },
            className: 'w-full flex items-center justify-center gap-1.5 h-7 px-2.5 rounded-lg border border-border/70 bg-secondary/50 hover:bg-secondary text-xs font-medium text-foreground transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed'
          },
          rx ? E.createElement(rx, { name: 'collapse_all', size: 13 }) : null,
          E.createElement('span', null, !conversationId ? t('Start a conversation first', '需先開始對話') : isRunning ? t('Conversation running...', '對話執行中...') : t('Compact current context now', '立即壓縮目前上下文')))
        ),

        // Preserved 5h & weekly quota jump
        E.createElement('button', {
          type: 'button',
          'data-testid': 'agy-context-quota-jump',
          onClick: function () { setOpen && setOpen(false); onJumpUsage && onJumpUsage(); },
          className: 'flex flex-col gap-1 text-xs w-full text-left hover:bg-secondary/50 rounded-lg p-1 -m-1 transition-colors cursor-pointer'
        },
        E.createElement('div', { className: 'flex items-center justify-between gap-2' },
          E.createElement('span', { className: 'text-muted-foreground truncate' }, (activePool?.title || t('Gemini Models', 'Gemini 模型')) + ' · ' + (lang === 'zh-Hant' ? '5 小時' : lang === 'zh-Hans' ? '5 小时' : '5h')),
          E.createElement('span', { className: 'font-medium text-foreground tabular-nums' }, remWord + ' ' + h5Pct + (h5Reset ? ' (' + h5Reset + ')' : ''))
        ),
        E.createElement('div', { className: 'flex items-center justify-between gap-2' },
          E.createElement('span', { className: 'text-muted-foreground' }, t('Weekly pool remaining', '每週池餘量')),
          E.createElement('span', { className: 'font-medium text-foreground tabular-nums' }, remWord + ' ' + wkPct + (wkReset ? ' (' + wkReset + ')' : ''))
        ))
        )),
        document.body
      )
      : null;

    var pctNum = usedPctNum != null ? Math.round(usedPctNum) : 0;
    var ringPctLabel = (usedPctNum != null && usedPctNum > 0 && pctNum === 0)
      ? '<1%'
      : (usedPctNum != null ? pctNum + '%' : (cw.usedTokens > 0 ? formatTok(cw.usedTokens) : '0%'));
    var rSvg = 15.5;
    var cSvg = 2 * Math.PI * rSvg;
    var ringSvg = E.createElement(
      'svg',
      {
        viewBox: '0 0 36 36',
        width: '100%',
        height: '100%',
        className: 'transform -rotate-90 block',
        'aria-hidden': 'true'
      },
      E.createElement('circle', {
        cx: 18, cy: 18, r: rSvg, fill: 'none',
        stroke: 'currentColor', strokeOpacity: 0.22, strokeWidth: 2.8
      }),
      E.createElement('circle', {
        cx: 18, cy: 18, r: rSvg, fill: 'none',
        stroke: ringColor, strokeWidth: 3.0, strokeLinecap: 'round',
        strokeDasharray: cSvg.toFixed(2),
        strokeDashoffset: (cSvg * (1 - usedFrac)).toFixed(2)
      })
    );

    return E.createElement(
      E.Fragment,
      null,
      E.createElement('button', {
        type: 'button',
        'data-testid': 'agy-context-indicator',
        'data-no-i18n': '1',
        'aria-label': t('Context Usage', '上下文用量') + ' ' + pillText,
        title: t('Context Usage', '上下文用量') + ' ' + pillText,
        onClick: function (ev) {
          ev.stopPropagation();
          if (setOpen) {
            setOpen(function (v) {
              var nxt = !v;
              if (nxt && onRefreshQuota) onRefreshQuota();
              return nxt;
            });
          }
        },
        className: 'agy-ctx-ring-btn relative inline-flex items-center justify-center rounded-full text-foreground tabular-nums shrink-0 cursor-pointer transition-colors hover:bg-secondary/60'
      },
      ringSvg,
      E.createElement('span', {
        className: 'agy-ctx-ring-pct pointer-events-none select-none',
        'data-wide': ringPctLabel.length >= 4 ? '1' : '0'
      }, ringPctLabel),
      autoCompact && E.createElement('span', {
        'data-testid': 'agy-auto-compact-dot',
        style: {
          position: 'absolute',
          top: '-1px',
          right: '-1px',
          width: '6px',
          height: '6px',
          borderRadius: '9999px',
          backgroundColor: '#22c55e',
          boxShadow: '0 0 0 1.5px var(--background, #0e0e10)'
        }
      })),
      popover
    );
  }

  // One bounded, in-memory decision per context snapshot; never synthesize usage.
  var autoCompressionStates = new Map();
  function shouldAutoCompress(id, cw, opts) {
    opts = opts || {};
    if (!id || !cw || !opts.enabled || opts.running || opts.blocked || cw.compactedPending) return false;
    var used = Number(cw.usedTokens), max = Number(cw.autoCompressionMaxTokens);
    if (!Number.isFinite(used) || !Number.isFinite(max) || used <= 0 || max <= 0) return false;
    var key = String(id), previous = autoCompressionStates.get(key), ratio = used / max;
    if (ratio < 0.55) { autoCompressionStates.delete(key); return false; }
    if (ratio < 0.75) return false;
    var now = Number.isFinite(opts.now) ? opts.now : Date.now();
    var signature = String(opts.revision || '') + ':' + used + ':' + max;
    if (previous && (previous.signature === signature || now - previous.at < 120000)) return false;
    autoCompressionStates.set(key, {signature: signature, at: now});
    if (autoCompressionStates.size > 256) autoCompressionStates.delete(autoCompressionStates.keys().next().value);
    return true;
  }

  window.__agyContextPowertools = {
    parseTrajectory: parseTrajectory,
    shouldAutoCompress: shouldAutoCompress,
    renderContextIndicator: renderContextIndicator,
    shortModelName: shortModelName,
    modelIdentity: modelIdentity,
    inferMaxContext: inferMaxContext
  };
}

__agyInitContextPowertools();
