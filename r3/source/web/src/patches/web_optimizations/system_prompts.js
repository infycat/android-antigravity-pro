/* Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution. */
/**
 * patches/web_optimizations/system_prompts.js
 *
 * Native Antigravity Settings UI for System Prompts (`AgySystemPrompts`).
 * Uses shared ModelCatalog & SettingsUI components (wrapping YU, bV, $U, aV, dV, lJ, IV, rx, __agyBadge)
 * plus Local Effective Prompt Preview, Interactive Conflict Chooser, Duplicate, Version Diff/Restore,
 * and Validated Import/Export — strictly zero generation requests.
 *
 * Exports window.__agySystemPrompts and module.exports.
 */
function __agyInitSystemPrompts() {
  'use strict';

  function getRoot() {
    return typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});
  }

  var DEFAULT_PROTECTED_IDENTITY =
    'Always included: antigravity_identity, USER_REQUEST priority, autonomous-mode condition, EPHEMERAL_MESSAGE system origin, slash-command capability boundaries. Custom prompts cannot remove this block.';

  function getModelCatalog() {
    var root = getRoot();
    if (root.__agyModelCatalog) return root.__agyModelCatalog;
    if (typeof require === 'function') {
      try { return require('./model_catalog.js'); } catch (_) {}
    }
    return null;
  }

  function getSettingsUIModule() {
    var root = getRoot();
    if (root.__agySettingsUI) return root.__agySettingsUI;
    if (typeof require === 'function') {
      try { return require('./settings_ui.js'); } catch (_) {}
    }
    return null;
  }

  function t(en, zhHant) {
    try {
      var i18n = getRoot().__agI18n;
      if (i18n && typeof i18n.t === 'function') {
        return i18n.t(en, zhHant);
      }
    } catch (_) {}
    return en;
  }

  function curLang() {
    try {
      var root = getRoot();
      if (root.__agI18n && typeof root.__agI18n.getLang === 'function') {
        return root.__agI18n.getLang() || 'en';
      }
    } catch (_) {}
    return 'en';
  }

  function getNativeBridge() {
    try {
      var root = getRoot();
      return root.Android || root.AndroidBridge || null;
    } catch (_) {
      return null;
    }
  }

  function ensureEnvCbDispatcher() {
    var root = getRoot();
    root.__agyEnvCbs = root.__agyEnvCbs || {};
    if (typeof root.__agyEnvCb !== 'function') {
      root.__agyEnvCb = function (id, raw) {
        var r = getRoot();
        var fn = r.__agyEnvCbs && r.__agyEnvCbs[id];
        if (fn) {
          delete r.__agyEnvCbs[id];
          try {
            fn(raw ? JSON.parse(raw) : null);
          } catch (e) {
            fn({ ok: false, error: String(e) });
          }
        }
      };
    }
  }

  function callNative(method, payload) {
    var hasPayload = arguments.length > 1 && payload !== undefined;
    return new Promise(function (resolve) {
      try {
        var root = getRoot();
        var br = getNativeBridge();
        var tk = typeof root.__AG_NATIVE_BRIDGE_TOKEN__ === 'string' ? root.__AG_NATIVE_BRIDGE_TOKEN__ : '';
        var am = String(method || '');
        if (am && am.slice(-5) !== 'Async') am = am + 'Async';
        if (!br || typeof br[am] !== 'function') {
          resolve({ ok: false, unavailable: true, error: 'Native system prompt bridge unavailable' });
          return;
        }
        ensureEnvCbDispatcher();
        var reqId = 'sysprompt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
        var settled = false;
        var timeoutMs = /apply|delete|restore|commit/i.test(am) ? 65000 : 25000;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          var r = getRoot();
          if (r.__agyEnvCbs && r.__agyEnvCbs[reqId]) {
            delete r.__agyEnvCbs[reqId];
          }
          resolve({ ok: false, timeout: true, error: t('Request timed out', '請求逾時') });
        }, timeoutMs);

        getRoot().__agyEnvCbs[reqId] = function (res) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(res || { ok: false, error: 'Empty response' });
        };

        if (hasPayload) {
          br[am](tk, typeof payload === 'string' ? payload : JSON.stringify(payload), reqId);
        } else {
          br[am](tk, reqId);
        }
      } catch (ex) {
        resolve({ ok: false, error: String(ex && ex.message ? ex.message : ex) });
      }
    });
  }

  function utf8ByteLength(str) {
    var s = String(str || '');
    if (typeof TextEncoder === 'function') {
      return new TextEncoder().encode(s).length;
    }
    try {
      return unescape(encodeURIComponent(s)).length;
    } catch (_) {
      return s.length;
    }
  }

  function formatBytes(n) {
    var v = Number(n) || 0;
    if (v >= 1024) {
      var kb = v / 1024;
      return (kb >= 100 ? Math.round(kb) : kb.toFixed(1)) + ' KB';
    }
    return v + ' B';
  }

  function contentPreview(text) {
    var line = String(text || '').replace(/\s+/g, ' ').trim();
    if (!line) return t('(empty)', '(空白內容)');
    return line.length > 140 ? (line.slice(0, 140) + '...') : line;
  }

  function modelFamily(label) {
    var mc = getModelCatalog();
    if (mc && typeof mc.modelFamily === 'function') return mc.modelFamily(label);
    return String(label || '').replace(/\s*(?:\((?:none|minimal|low|medium|high|xhigh|max|auto|default|thinking|non-thinking|standard|extended)\)|\s+(?:none|minimal|low|medium|high|xhigh|max))\s*$/i, '').trim();
  }

  function groupModels(catalog) {
    var mc = getModelCatalog();
    if (mc && typeof mc.listPromptFamilies === 'function' && typeof mc.mergeCatalogs === 'function') {
      var idx = mc.mergeCatalogs(catalog || [], null, []);
      return mc.listPromptFamilies(idx).map(function (fam) {
        return {
          name: fam.displayName,
          displayName: fam.displayName,
          familyId: fam.familyId,
          provider: fam.provider,
          availability: fam.availability,
          supportedReasoningLevels: fam.supportedReasoningLevels,
          ids: fam.ids.slice(),
          isUnknown: fam.isUnknown
        };
      });
    }
    var groups = [];
    (catalog || []).forEach(function (m) {
      var name = modelFamily(m.label || m.id);
      if (/^orchestrator\b/i.test(name)) return;
      var group = groups.find(function (g) { return g.name.toLowerCase() === name.toLowerCase(); });
      if (!group) { group = { name: name, ids: [] }; groups.push(group); }
      if (group.ids.indexOf(m.id) < 0) group.ids.push(m.id);
    });
    return groups;
  }

  function profileFamilies(profile, catalog) {
    if ((profile.families || []).length) return profile.families.slice();
    var names = [];
    var groups = groupModels(catalog);
    groups.forEach(function (g) {
      if ((profile.models || []).some(function (id) { return g.ids.indexOf(id) >= 0; })
        && !names.some(function (n) { return n.toLowerCase() === g.name.toLowerCase(); })) {
        names.push(g.name);
      }
    });
    return names;
  }

  function selectRules(profiles, model, catalog) {
    var globals = [];
    var specific = [];
    var mc = getModelCatalog();
    var idx = mc && typeof mc.mergeCatalogs === 'function'
      ? mc.mergeCatalogs(catalog || [], null, [])
      : null;
    var resolved = mc && typeof mc.resolveModel === 'function'
      ? mc.resolveModel(model, idx)
      : null;

    var entry = (catalog || []).find(function (m) { return m.id === model; });
    var isUnknownModel = resolved ? resolved.isUnknown : !entry;
    var isOrchModel = resolved ? resolved.isOrchestrator : (entry ? /^orchestrator\b/i.test(entry.label || '') : /^orchestrator\b/i.test(String(model || '')));
    var targetFamily = resolved && !isUnknownModel
      ? resolved.displayName.toLowerCase()
      : (entry ? modelFamily(entry.label).toLowerCase() : '');
    var targetFamilyId = resolved && !isUnknownModel ? resolved.familyId : '';
    var rawModelId = (resolved && resolved.rawId) || String(model || '');

    (profiles || []).forEach(function (p) {
      if (!p || !p.enabled) return;
      if (p.scope === 'global') {
        globals.push(p);
        return;
      }
      if (isOrchModel) return;
      if (!isUnknownModel && targetFamily) {
        var fams = profileFamilies(p, catalog);
        var matchedFam = fams.some(function (name) {
          if (name.toLowerCase() === targetFamily) return true;
          if (mc && targetFamilyId && mc.slugifyFamily(name) === targetFamilyId) return true;
          return false;
        });
        var matchedDirectId = (p.models || []).some(function (mid) {
          if (rawModelId && mid === rawModelId) return true;
          if (mc && targetFamilyId) {
            var rm = mc.resolveModel(mid, idx);
            return rm && !rm.isUnknown && rm.familyId === targetFamilyId;
          }
          return false;
        });
        if (matchedFam || matchedDirectId) specific.push(p);
      } else {
        // Unknown IDs MUST ONLY match rules explicitly carrying that raw ID (never mapped to another family).
        if (rawModelId && (p.models || []).indexOf(rawModelId) >= 0) {
          specific.push(p);
        }
      }
    });
    if (specific.length > 1) {
      throw Error('Multiple enabled prompts match ' + model + ': ' + specific.map(function (p) { return p.name; }).join(', '));
    }
    return globals.concat(specific);
  }

  var catalogCache = null;
  var catalogTime = 0;
  async function liveCatalog(fallback) {
    if (!catalogCache || Date.now() - catalogTime > 60000) {
      catalogTime = Date.now();
      catalogCache = fetch('/exa.language_server_pb.LanguageServerService/GetUserStatus', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-codeium-csrf-token': getRoot().__AG_CSRF__ || '' },
        body: '{}'
      })
        .then(function (r) { if (!r.ok) throw Error('Model catalog unavailable'); return r.json(); })
        .then(function (r) {
          var data = (r.userStatus || {}).cascadeModelConfigData || {};
          return {
            configs: (data.clientModelConfigs || []).map(function (m) {
              return {
                id: m.modelOrAlias && m.modelOrAlias.model,
                label: m.label,
                modelId: m.modelId,
                disabled: !!m.disabled,
                quotaInfo: m.quotaInfo,
                contextWindowOptions: m.contextWindowOptions,
                supportsThoughtCirculation: m.supportsThoughtCirculation
              };
            }).filter(function (m) { return m.id; }),
            groupedModels: data.groupedModels || null
          };
        })
        .catch(function () { catalogCache = null; return { configs: [], groupedModels: null }; });
    }
    var live = await catalogCache || { configs: [], groupedModels: null };
    var liveConfigs = Array.isArray(live) ? live : (live.configs || []);
    var mc = getModelCatalog();
    if (mc && typeof mc.mergeCatalogs === 'function') {
      var idx = mc.mergeCatalogs(liveConfigs, live.groupedModels || null, fallback || []);
      return mc.listModels(idx).map(function (e) {
        return Object.assign({}, e, { id: e.rawId, label: e.rawLabel });
      });
    }
    var merged = (fallback || []).slice();
    liveConfigs.forEach(function (m) {
      var at = merged.findIndex(function (x) { return x.id === m.id; });
      if (at < 0) merged.push(m);
      else merged[at] = m;
    });
    return merged;
  }

  function modelDispatch(profiles, catalog, modelEnum) {
    if (!modelEnum) return null;
    var bindings = [];
    var mc = getModelCatalog();
    (catalog || []).forEach(function (m) {
      var isOrch = mc ? mc.isOrchestrator(m) : /^orchestrator\b/i.test(m.label || '');
      if (isOrch) return;
      var mid = m.id || m.rawId || '';
      var numeric = modelEnum[String(mid).replace(/^MODEL_/, '')];
      if (typeof numeric !== 'number' || !Number.isFinite(numeric) || numeric <= 0) return;
      var rule = selectRules(profiles, mid, catalog).find(function (p) { return p.scope === 'model'; });
      if (!rule) return;
      var binding = bindings.find(function (b) { return b.profile.id === rule.id; });
      if (!binding) { binding = { profile: rule, models: [] }; bindings.push(binding); }
      if (binding.models.indexOf(numeric) < 0) binding.models.push(numeric);
    });
    if (!bindings.length) return null;
    var parts = ['{{$agyModel := .CascadeConfig.GetPlannerConfig.GetPlanModel}}'];
    bindings.forEach(function (b, index) {
      var matches = b.models.map(function (n) { return '(eq $agyModel ' + n + ')'; }).join(' ');
      parts.push('{{' + (index ? 'else if' : 'if') + ' or ' + matches + '}}{{print ' + JSON.stringify(b.profile.content || '') + '}}');
    });
    parts.push('{{end}}');
    return { template: parts.join(''), bindings: bindings.map(function (b) { return { id: b.profile.id, models: b.models }; }) };
  }

  async function routeRequest(request, modelEnum, makeItem, makeMixin) {
    var state = await callNative('getSystemPrompts');
    if (!state || !state.ok || state.schemaVersion !== 3) throw Error((state && state.error) || 'System prompt rules unavailable');
    var config = request.cascadeConfig || {};
    var planner = config.plannerConfig || {};
    var raw = planner.planModel;
    var model = typeof raw === 'number' ? modelEnum[raw] : raw;
    if (model && model.indexOf('MODEL_') !== 0) model = 'MODEL_' + model;
    if (!model || model === 'MODEL_UNSPECIFIED') {
      if (state.profiles.some(function (p) { return p.enabled && p.scope === 'model'; })) throw Error('Select a model before sending so system prompt conditions can be resolved.');
    }
    var catalog = await liveCatalog(state.modelCatalog);
    var rules = selectRules(state.profiles, model, catalog);
    var isPlanExecute = !!planner.planExecuteConfig;
    var dispatch = isPlanExecute ? modelDispatch(state.profiles, catalog, modelEnum) : null;
    if (isPlanExecute) rules = rules.filter(function (p) { return p.scope === 'global'; });
    var type = planner.plannerTypeConfig || {};
    if (type.case && type.case !== 'declarativeMixinConfig') throw Error('This planner does not support model-conditioned system prompts.');
    var mixin = type.value || {};
    var prefix = 'agy_profile:';
    var sections = (mixin.promptSections || []).filter(function (p) {
      return !(p.item && p.item.case === 'custom' && String(p.item.value.title || '').indexOf(prefix) === 0);
    });
    rules.forEach(function (p) {
      sections.push(makeItem({ item: { case: 'custom', value: { title: prefix + p.id, content: p.content || '' } } }));
    });
    if (dispatch) sections.push(makeItem({ item: { case: 'custom', value: { title: prefix + 'model_dispatch', templatedDynamicContent: dispatch.template } } }));
    // Contains IDs and model only, never the user's prompt body or message text.
    getRoot().__agyLastPromptRoute = {
      model: model,
      profileIds: rules.map(function (p) { return p.id; }),
      scopes: rules.map(function (p) { return p.scope; }),
      mode: isPlanExecute ? 'plan_execute' : 'single_model',
      modelBindings: dispatch ? dispatch.bindings : []
    };
    function copy(value, changes) { return Object.assign(Object.create(Object.getPrototypeOf(value)), value, changes); }
    var nextMixin = copy(mixin, { promptSections: sections });
    if (makeMixin) nextMixin = makeMixin(nextMixin);
    return copy(request, { cascadeConfig: copy(config, { plannerConfig: copy(planner, { plannerTypeConfig: { case: 'declarativeMixinConfig', value: nextMixin } }) }) });
  }

  function buildTargetResolution(activeProfiles, catalog, targetModelId, protectedIdentity) {
    var mc = getModelCatalog();
    var idx = mc && typeof mc.mergeCatalogs === 'function'
      ? mc.mergeCatalogs(catalog || [], null, [])
      : null;
    var resolved = mc && typeof mc.resolveModel === 'function'
      ? mc.resolveModel(targetModelId || '', idx)
      : { rawId: String(targetModelId || ''), displayName: String(targetModelId || ''), isUnknown: false, isOrchestrator: false };

    var identityContent = protectedIdentity || DEFAULT_PROTECTED_IDENTITY;
    var sections = [
      {
        kind: 'identity',
        order: 0,
        id: 'antigravity_identity',
        tag: '<antigravity_identity>',
        source: t('Built-in Core Identity', '內建受保護核心身分'),
        content: identityContent,
        bytes: utf8ByteLength(identityContent),
        maxBytes: 262144
      }
    ];

    var matchedRules = [];
    var conflictError = '';
    try {
      matchedRules = targetModelId ? selectRules(activeProfiles, targetModelId, catalog) : (activeProfiles || []).filter(function (p) { return p && p.enabled && p.scope === 'global'; });
    } catch (err) {
      conflictError = String(err && err.message ? err.message : err);
      matchedRules = (activeProfiles || []).filter(function (p) { return p && p.enabled && p.scope === 'global'; });
    }

    var globalOrder = 0;
    matchedRules.forEach(function (p) {
      var content = String(p.content || '');
      var bytes = utf8ByteLength(content);
      if (p.scope === 'global') {
        globalOrder += 1;
        sections.push({
          kind: 'global',
          order: globalOrder,
          id: p.id || '(unsaved-draft)',
          name: p.name || t('(Untitled)', '(未命名)'),
          source: 'Global #' + globalOrder + ' · ' + (p.name || t('(Untitled)', '(未命名)')) + ' (' + (p.id || 'draft') + ')',
          content: content,
          bytes: bytes,
          maxBytes: 262144,
          overLimit: bytes > 262144,
          nearLimit: bytes <= 262144 && bytes >= Math.floor(262144 * 0.8)
        });
      } else {
        sections.push({
          kind: 'model',
          order: globalOrder + 1,
          id: p.id || '(unsaved-draft)',
          name: p.name || t('(Untitled)', '(未命名)'),
          source: 'Model · ' + (p.name || t('(Untitled)', '(未命名)')) + ' (' + (p.id || 'draft') + ')',
          matchedTarget: resolved.displayName || resolved.rawId,
          content: content,
          bytes: bytes,
          maxBytes: 262144,
          overLimit: bytes > 262144,
          nearLimit: bytes <= 262144 && bytes >= Math.floor(262144 * 0.8)
        });
      }
    });

    var customBytes = sections.slice(1).reduce(function (sum, s) { return sum + s.bytes; }, 0);
    var totalBytes = sections.reduce(function (sum, s) { return sum + s.bytes; }, 0);
    var hasOver = sections.slice(1).some(function (s) { return s.overLimit; });
    var hasNear = !hasOver && sections.slice(1).some(function (s) { return s.nearLimit; });

    return {
      target: resolved,
      sections: sections,
      customBytes: customBytes,
      totalBytes: totalBytes,
      maxRuleBytes: 262144,
      capacityStatus: hasOver ? 'over_limit' : (hasNear ? 'near_limit' : 'ok'),
      conflictError: conflictError
    };
  }

  function buildLocalEffectivePreview(profiles, catalog, opts) {
    opts = opts || {};
    var mode = opts.mode === 'plan_execute' ? 'plan_execute' : 'single';
    var workingProfiles = (profiles || []).map(function (p) { return Object.assign({}, p); });
    if (opts.includeDraft && opts.draftRule) {
      var draft = Object.assign({}, opts.draftRule);
      if (draft.id) {
        var idx = workingProfiles.findIndex(function (p) { return p.id === draft.id; });
        if (idx >= 0) workingProfiles[idx] = draft;
        else workingProfiles.push(draft);
      } else {
        draft.id = '__unsaved_draft__';
        workingProfiles.push(draft);
      }
    }

    var planTarget = opts.planModel || opts.model || '';
    var planView = buildTargetResolution(workingProfiles, catalog, planTarget, opts.protectedIdentity);
    var execView = mode === 'plan_execute'
      ? buildTargetResolution(workingProfiles, catalog, opts.executionModel || planTarget, opts.protectedIdentity)
      : null;

    var dispatch = mode === 'plan_execute' && opts.modelEnum
      ? modelDispatch(workingProfiles, catalog, opts.modelEnum)
      : null;

    return {
      mode: mode,
      plan: planView,
      execution: execView,
      dispatchTemplate: dispatch ? dispatch.template : null,
      planExecuteNote: mode === 'plan_execute'
        ? t(
            'Plan / Execute mode injects enabled global rules directly and emits agy_profile:model_dispatch evaluating .CascadeConfig.GetPlannerConfig.GetPlanModel. Executor view below shows which rule matches the selected execution model.',
            '規劃／執行模式會直接注入已啟用的全局規則，並以 agy_profile:model_dispatch 依 .CascadeConfig.GetPlannerConfig.GetPlanModel 分流；下方同時顯示執行模型所對應的專用規則供本地對照。'
          )
        : '',
      localOnlyNotice: t(
        'Local template composition preview only (not server receipt). Zero generation requests sent.',
        '僅為本機模板組合預覽（非服務端接收確認），未發送任何生成請求。'
      ),
      generationRequestsSent: 0
    };
  }

  function computeLineDiff(oldText, newText) {
    var a = String(oldText || '').split(/\r?\n/);
    var b = String(newText || '').split(/\r?\n/);
    var oldBytes = utf8ByteLength(oldText || '');
    var newBytes = utf8ByteLength(newText || '');
    var byteDelta = newBytes - oldBytes;

    // Guard quadratic DP for huge prompts (>600 lines) with fast prefix/suffix trim + linear fallback.
    var start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    var endA = a.length - 1;
    var endB = b.length - 1;
    while (endA >= start && endB >= start && a[endA] === b[endB]) {
      endA--;
      endB--;
    }

    var lines = [];
    for (var p = 0; p < start; p++) {
      lines.push({ type: 'same', text: a[p], oldLine: p + 1, newLine: p + 1 });
    }

    var midA = a.slice(start, endA + 1);
    var midB = b.slice(start, endB + 1);
    var addedCount = 0;
    var removedCount = 0;

    if (midA.length * midB.length <= 250000) {
      var m = midA.length;
      var n = midB.length;
      var dp = new Array(m + 1);
      for (var i = 0; i <= m; i++) dp[i] = new Int32Array(n + 1);
      for (var i2 = m - 1; i2 >= 0; i2--) {
        for (var j2 = n - 1; j2 >= 0; j2--) {
          if (midA[i2] === midB[j2]) dp[i2][j2] = 1 + dp[i2 + 1][j2 + 1];
          else dp[i2][j2] = dp[i2 + 1][j2] >= dp[i2][j2 + 1] ? dp[i2 + 1][j2] : dp[i2][j2 + 1];
        }
      }
      var x = 0;
      var y = 0;
      while (x < m && y < n) {
        if (midA[x] === midB[y]) {
          lines.push({ type: 'same', text: midA[x], oldLine: start + x + 1, newLine: start + y + 1 });
          x++;
          y++;
        } else if (dp[x + 1][y] >= dp[x][y + 1]) {
          lines.push({ type: 'del', text: midA[x], oldLine: start + x + 1, newLine: null });
          removedCount++;
          x++;
        } else {
          lines.push({ type: 'add', text: midB[y], oldLine: null, newLine: start + y + 1 });
          addedCount++;
          y++;
        }
      }
      while (x < m) {
        lines.push({ type: 'del', text: midA[x], oldLine: start + x + 1, newLine: null });
        removedCount++;
        x++;
      }
      while (y < n) {
        lines.push({ type: 'add', text: midB[y], oldLine: null, newLine: start + y + 1 });
        addedCount++;
        y++;
      }
    } else {
      for (var da = 0; da < midA.length; da++) {
        lines.push({ type: 'del', text: midA[da], oldLine: start + da + 1, newLine: null });
        removedCount++;
      }
      for (var db = 0; db < midB.length; db++) {
        lines.push({ type: 'add', text: midB[db], oldLine: null, newLine: start + db + 1 });
        addedCount++;
      }
    }

    for (var s = endA + 1, sb = endB + 1; s < a.length; s++, sb++) {
      lines.push({ type: 'same', text: a[s], oldLine: s + 1, newLine: sb + 1 });
    }

    return {
      lines: lines,
      addedCount: addedCount,
      removedCount: removedCount,
      oldBytes: oldBytes,
      newBytes: newBytes,
      byteDelta: byteDelta
    };
  }

  function validateImportPayload(rawInput, existingProfiles, catalog) {
    var parsed = null;
    if (typeof rawInput === 'string') {
      try {
        parsed = JSON.parse(rawInput);
      } catch (e) {
        return { ok: false, canCommit: false, error: t('Invalid JSON: ', 'JSON 格式無效：') + String(e && e.message ? e.message : e), rows: [] };
      }
    } else if (rawInput && typeof rawInput === 'object') {
      parsed = rawInput;
    } else {
      return { ok: false, canCommit: false, error: t('Import payload is empty.', '匯入內容為空。'), rows: [] };
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, canCommit: false, error: t('Import root must be a JSON object.', '匯入根節點必須是 JSON 物件。'), rows: [] };
    }
    var ver = parsed.schemaVersion;
    if (typeof ver !== 'number' || !Number.isInteger(ver) || (ver !== 2 && ver !== 3)) {
      return { ok: false, canCommit: false, error: t('Unsupported schemaVersion (must be 2 or 3).', '不支援的 schemaVersion（僅支援 2 或 3）。'), rows: [] };
    }
    if (!Array.isArray(parsed.profiles)) {
      return { ok: false, canCommit: false, error: t('Missing profiles array.', '缺少 profiles 陣列。'), rows: [] };
    }

    var mc = getModelCatalog();
    var mcIdx = mc && typeof mc.mergeCatalogs === 'function' ? mc.mergeCatalogs(catalog || [], null, []) : null;
    function checkOrch(val) {
      if (mc && typeof mc.isOrchestrator === 'function') return mc.isOrchestrator(val);
      return /^(?:orchestrator\b|model_orchestrator(?:$|[-_:]|\s)|gemini-pro-(?:coordinator|orchestrator)(?:$|[-_:]|\s)|model_gemini_pro_(?:coordinator|orchestrator)(?:$|[-_:]|\s)|orchestrator:)/i.test(String(val || '').trim());
    }
    var knownGroups = groupModels(catalog || []);
    var existingById = Object.create(null);
    var existingByNameLower = Object.create(null);
    (existingProfiles || []).forEach(function (p) {
      if (!p) return;
      if (p.id) existingById[p.id] = p;
      var nm = String(p.name || '').trim().toLowerCase();
      if (nm) existingByNameLower[nm] = p;
    });

    var payloadIds = Object.create(null);
    var payloadNames = Object.create(null);
    var enabledFamilyOwners = Object.create(null);
    var enabledIdOwners = Object.create(null);

    // Pre-populate enabled owners from existing rules that won't be overwritten
    var importIdSet = Object.create(null);
    parsed.profiles.forEach(function (r) {
      if (r && r.id) importIdSet[String(r.id).trim()] = true;
    });
    (existingProfiles || []).forEach(function (p) {
      if (!p || !p.enabled || p.scope !== 'model' || importIdSet[p.id]) return;
      profileFamilies(p, catalog || []).forEach(function (f) {
        enabledFamilyOwners[f.toLowerCase()] = p;
      });
      (p.models || []).forEach(function (mid) {
        enabledIdOwners[mid] = p;
      });
    });

    var rows = [];
    var hasBlockingError = false;
    var warningCount = 0;

    for (var i = 0; i < parsed.profiles.length; i++) {
      var item = parsed.profiles[i];
      if (!item || typeof item !== 'object') {
        hasBlockingError = true;
        rows.push({ index: i, id: '', name: '', scope: 'model', enabled: false, bytes: 0, action: 'invalid', warnings: ['Invalid profile entry'], blocking: true });
        continue;
      }
      var id = String(item.id || '').trim();
      var name = String(item.name || '').trim();
      var scope = String(item.scope || 'model');
      var enabled = !!item.enabled;
      var content = String(item.content || '');
      var bytes = utf8ByteLength(content);
      var fams = Array.isArray(item.families) ? item.families.map(String) : [];
      var mods = Array.isArray(item.models) ? item.models.map(String) : [];
      var warnings = [];
      var blocking = false;

      if (!name || name.length > 100) {
        warnings.push(t('Invalid name (1-100 chars required)', '名稱無效（需 1–100 字元）'));
        blocking = true;
      }
      if (scope !== 'global' && scope !== 'model') {
        warnings.push(t('Unknown scope: ', '未知 scope：') + scope);
        blocking = true;
      }
      if (bytes > 262144) {
        warnings.push(t('Exceeds 256 KiB limit', '超過 256 KiB 上限'));
        blocking = true;
      }

      var action = 'new';
      if (id) {
        if (payloadIds[id]) {
          warnings.push(t('Duplicate ID in import payload', '匯入內容中有重複 ID'));
          blocking = true;
          action = 'duplicate_id';
        } else {
          payloadIds[id] = true;
          if (existingById[id]) action = 'update';
        }
      }

      var nameKey = name.toLowerCase();
      if (nameKey) {
        if (payloadNames[nameKey] && payloadNames[nameKey] !== id) {
          warnings.push(t('Name collision inside import', '匯入項目名稱重複'));
        }
        payloadNames[nameKey] = id || ('idx:' + i);
        if (existingByNameLower[nameKey] && existingByNameLower[nameKey].id !== id) {
          warnings.push(t('Name collides with existing rule: ', '與現有規則同名：') + existingByNameLower[nameKey].name);
        }
      }

      // Check unknown families / models (preserve raw, flag warning, never auto-bind)
      if (scope === 'model') {
        if (enabled && !fams.length && !mods.length) {
          warnings.push(t('Select at least one model family before enabling', '啟用模型專用規則前請至少選擇一個模型族群'));
          blocking = true;
        }
        fams.forEach(function (famName) {
          var trimmedFam = String(famName || '').trim();
          if (!trimmedFam || trimmedFam.length > 160) {
            warnings.push(t('Invalid model family entry', '模型族群欄位無效'));
            blocking = true;
            return;
          }
          if (checkOrch(trimmedFam)) {
            warnings.push(t('Orchestrator cannot be a model condition', 'Orchestrator 不可作為模型條件'));
            blocking = true;
            return;
          }
          var resolvedFam = mc && typeof mc.resolveModel === 'function' ? mc.resolveModel(trimmedFam, mcIdx) : null;
          var known = knownGroups.some(function (g) {
            return g.name.toLowerCase() === trimmedFam.toLowerCase()
              || (mc && g.familyId === mc.slugifyFamily(trimmedFam));
          }) || Boolean(resolvedFam && !resolvedFam.isUnknown);
          if (!known) {
            warnings.push(t('Unknown family (kept raw): ', '未知模型族群（原樣保留）：') + trimmedFam);
          }
        });
        mods.forEach(function (mid) {
          var trimmed = String(mid || '').trim();
          if (!trimmed) {
            warnings.push(t('Empty model ID in models[]', 'models[] 中包含空白模型 ID'));
            blocking = true;
            return;
          }
          if (checkOrch(trimmed)) {
            warnings.push(t('Orchestrator cannot be a model condition', 'Orchestrator 不可作為模型條件'));
            blocking = true;
            return;
          }
          var resolvedMid = mc && typeof mc.resolveModel === 'function' ? mc.resolveModel(trimmed, mcIdx) : null;
          var knownId = knownGroups.some(function (g) { return g.ids.indexOf(trimmed) >= 0; })
            || Boolean(resolvedMid && !resolvedMid.isUnknown);
          if (!knownId) {
            warnings.push(t('Unknown model ID (kept raw): ', '未知模型 ID（原樣保留）：') + trimmed);
          }
        });
        if (enabled) {
          var effectiveFams = fams.length ? fams : profileFamilies({ families: fams, models: mods }, catalog || []);
          effectiveFams.forEach(function (f) {
            var owner = enabledFamilyOwners[f.toLowerCase()];
            if (owner && owner.id !== id) {
              warnings.push(t('Conflict with enabled rule: ', '與已啟用規則衝突：') + owner.name);
            } else {
              enabledFamilyOwners[f.toLowerCase()] = { id: id || name, name: name };
            }
          });
          mods.forEach(function (mid) {
            var owner = enabledIdOwners[mid];
            if (owner && owner.id !== id) {
              warnings.push(t('Model ID conflict with: ', '模型 ID 衝突：') + owner.name);
            } else {
              enabledIdOwners[mid] = { id: id || name, name: name };
            }
          });
        }
      }

      if (blocking) hasBlockingError = true;
      if (warnings.length) warningCount += warnings.length;
      rows.push({
        index: i,
        id: id,
        name: name,
        scope: scope,
        enabled: enabled,
        bytes: bytes,
        action: action,
        warnings: warnings,
        blocking: blocking
      });
    }

    return {
      ok: !hasBlockingError,
      canCommit: !hasBlockingError,
      error: hasBlockingError ? t('Import contains blocking validation errors.', '匯入資料包含阻擋性驗證錯誤。') : '',
      rows: rows,
      summary: {
        total: rows.length,
        newCount: rows.filter(function (r) { return r.action === 'new'; }).length,
        updateCount: rows.filter(function (r) { return r.action === 'update'; }).length,
        warningCount: warningCount,
        blockingCount: rows.filter(function (r) { return r.blocking; }).length
      }
    };
  }

  function parseConflictsFromResponse(res, targetRule, profiles, catalog) {
    if (res && Array.isArray(res.conflicts) && res.conflicts.length) {
      return res.conflicts;
    }
    var msg = String((res && res.error) || '');
    var m = msg.match(/Model family (.+?) already enabled by (.+?); disable it first/i)
      || msg.match(/Model (.+?) already enabled by (.+?); disable it first/i);
    if (!m) return [];
    var famOrId = m[1].trim();
    var ownerName = m[2].trim();
    var owner = (profiles || []).find(function (p) {
      return p && p.enabled && p.scope === 'model' && (p.name === ownerName || profileFamilies(p, catalog).indexOf(famOrId) >= 0);
    });
    return [{
      family: famOrId,
      conflictingProfileId: owner ? owner.id : '',
      conflictingProfileName: owner ? owner.name : ownerName
    }];
  }

  function uniqueCopyName(baseName, profiles) {
    var base = String(baseName || 'Prompt').trim() || 'Prompt';
    var existing = Object.create(null);
    (profiles || []).forEach(function (p) {
      if (p && p.name) existing[String(p.name).trim().toLowerCase()] = true;
    });
    var cand = base + ' (Copy)';
    var n = 2;
    while (existing[cand.toLowerCase()]) {
      cand = base + ' (Copy ' + n + ')';
      n++;
    }
    return cand.slice(0, 100);
  }

  function SystemPromptsView(props) {
    var deps = props.deps || {};
    var E = deps.E;
    var YU = deps.YU;
    var suiMod = getSettingsUIModule();
    var buildUI = function () {
      return suiMod ? suiMod.createSettingsUI(deps) : null;
    };
    var ui = typeof E.useMemo === 'function'
      ? E.useMemo(buildUI, [
          suiMod,
          deps.E,
          deps.bV,
          deps.$U,
          deps.aV,
          deps.dV,
          deps.lJ,
          deps.IV,
          deps.Select,
          deps.rx
        ])
      : buildUI();
    if (!ui) return null;
    var SettingsSelect = ui.SettingsSelect;
    var SettingsRow = ui.SettingsRow;
    var ToggleRow = ui.ToggleRow;
    var InlineEditor = ui.InlineEditor;
    var StatusBadge = ui.StatusBadge;
    var DetailSection = ui.DetailSection;
    var CardContainer = ui.CardContainer;
    var ActionButton = ui.ActionButton;

    var stateHook = E.useState(null), state = stateHook[0], setState = stateHook[1];
    var editorHook = E.useState(null), editor = editorHook[0], setEditor = editorHook[1];
    var busyHook = E.useState(false), busy = busyHook[0], setBusy = busyHook[1];
    var errorHook = E.useState(''), error = errorHook[0], setError = errorHook[1];
    var statusHook = E.useState(''), statusMsg = statusHook[0], setStatusMsg = statusHook[1];
    var deleteHook = E.useState(''), deleting = deleteHook[0], setDeleting = deleteHook[1];
    var modelsHook = E.useState([]), models = modelsHook[0], setModels = modelsHook[1];
    var groupedHook = E.useState(null), groupedModels = groupedHook[0], setGroupedModels = groupedHook[1];
    var conflictHook = E.useState(null), conflictPrompt = conflictHook[0], setConflictPrompt = conflictHook[1];
    var previewModeHook = E.useState('single'), previewMode = previewModeHook[0], setPreviewMode = previewModeHook[1];
    var planModelHook = E.useState(''), planModelId = planModelHook[0], setPlanModelId = planModelHook[1];
    var execModelHook = E.useState(''), execModelId = execModelHook[0], setExecModelId = execModelHook[1];
    var draftToggleHook = E.useState(true), includeDraft = draftToggleHook[0], setIncludeDraft = draftToggleHook[1];
    var historyOpenHook = E.useState(''), historyProfileId = historyOpenHook[0], setHistoryProfileId = historyOpenHook[1];
    var historyListHook = E.useState([]), historyList = historyListHook[0], setHistoryList = historyListHook[1];
    var historySelHook = E.useState(null), selectedVersion = historySelHook[0], setSelectedVersion = historySelHook[1];
    var importTextHook = E.useState(''), importText = importTextHook[0], setImportText = importTextHook[1];
    var importPreviewHook = E.useState(null), importPreview = importPreviewHook[0], setImportPreview = importPreviewHook[1];
    var langTick = E.useState(0), bumpLang = langTick[1];
    var alive = E.useRef(true);

    function receive(res) {
      if (!alive.current) return false;
      setBusy(false);
      if (!res || !res.ok) {
        setError((res && res.error) || t('Unable to save rules.', '無法儲存規則。'));
        return false;
      }
      setState(res);
      setError('');
      setConflictPrompt(null);
      return true;
    }

    function refresh() {
      setBusy(true);
      return callNative('getSystemPrompts').then(receive);
    }

    E.useEffect(function () {
      alive.current = true;
      refresh();
      var onLang = function () { if (alive.current) bumpLang(function (v) { return v + 1; }); };
      var evRoot = getRoot();
      if (typeof evRoot.addEventListener === 'function') evRoot.addEventListener('ag-i18n-change', onLang);
      if (typeof fetch === 'function') {
        fetch('/exa.language_server_pb.LanguageServerService/GetUserStatus', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-codeium-csrf-token': evRoot.__AG_CSRF__ || '' },
          body: '{}'
        })
          .then(function (r) { if (!r.ok) throw Error('Model catalog unavailable'); return r.json(); })
          .then(function (r) {
            if (!alive.current) return;
            var data = (r.userStatus || {}).cascadeModelConfigData || {};
            setModels(data.clientModelConfigs || []);
            if (data.groupedModels) setGroupedModels(data.groupedModels);
          })
          .catch(function () {});
      }
      return function () {
        alive.current = false;
        var r2 = getRoot();
        if (typeof r2.removeEventListener === 'function') r2.removeEventListener('ag-i18n-change', onLang);
      };
    }, []);

    var profiles = (state && state.profiles) || [];
    var catalog = (state && state.modelCatalog || []).slice();
    models.forEach(function (m) {
      var id = m.modelOrAlias && m.modelOrAlias.model;
      if (id && !catalog.some(function (x) { return x.id === id; })) {
        catalog.push({
          id: id,
          label: m.label || id,
          modelId: m.modelId,
          disabled: !!m.disabled,
          quotaInfo: m.quotaInfo,
          contextWindowOptions: m.contextWindowOptions
        });
      }
    });

    var mc = getModelCatalog();
    var mergedIdx = mc ? mc.mergeCatalogs(catalog, groupedModels, []) : null;
    var groups = mc
      ? mc.listPromptFamilies(mergedIdx).map(function (fam) {
          return {
            name: fam.displayName,
            familyId: fam.familyId,
            provider: fam.provider,
            availability: fam.availability,
            supportedReasoningLevels: fam.supportedReasoningLevels,
            ids: fam.ids.slice(),
            isUnknown: false
          };
        })
      : groupModels(catalog);

    // Collect unknown raw model IDs or unknown family names saved on existing profiles / active editor without remapping!
    var unknownFamiliesInEditor = [];
    var unknownModelIdsInRules = [];
    function collectUnknownFromRule(rule) {
      if (!rule) return;
      (rule.families || []).forEach(function (name) {
        if (mc && mc.isOrchestrator(name)) return;
        var found = groups.some(function (g) {
          return g.name.toLowerCase() === String(name).toLowerCase()
            || (mc && g.familyId === mc.slugifyFamily(name));
        });
        if (!found && unknownFamiliesInEditor.indexOf(name) < 0) unknownFamiliesInEditor.push(name);
      });
      (rule.models || []).forEach(function (id) {
        var found = catalog.some(function (m) { return (m.id || m.rawId) === id; });
        if (!found && unknownModelIdsInRules.indexOf(id) < 0) unknownModelIdsInRules.push(id);
      });
    }
    profiles.forEach(collectUnknownFromRule);
    if (editor) collectUnknownFromRule(editor);

    // Ensure preview target options exist from ModelCatalog + raw unknown IDs in existing rules.
    var previewTargetOptions = groups.map(function (g) {
      return {
        value: g.ids[0] || g.name,
        label: g.name + (g.availability === 'disabled' ? (' · ' + t('Disabled', '已停用')) : ''),
        familyName: g.name,
        provider: g.provider,
        isUnknown: false
      };
    });
    unknownModelIdsInRules.forEach(function (uid) {
      previewTargetOptions.push({
        value: uid,
        label: uid + ' · ' + t('Unknown', '未知'),
        familyName: uid,
        provider: 'unknown',
        isUnknown: true
      });
    });
    unknownFamiliesInEditor.forEach(function (uf) {
      if (!previewTargetOptions.some(function (o) { return o.value === uf; })) {
        previewTargetOptions.push({
          value: uf,
          label: uf + ' · ' + t('Unknown', '未知'),
          familyName: uf,
          provider: 'unknown',
          isUnknown: true
        });
      }
    });

    var effectivePlanTarget = planModelId || (previewTargetOptions[0] && previewTargetOptions[0].value) || '';
    var effectiveExecTarget = execModelId || effectivePlanTarget;

    function buildSavePayload(ed, disableConflictIds) {
      var mappedModels = groups
        .filter(function (g) { return (ed.families || []).indexOf(g.name) >= 0; })
        .reduce(function (ids, g) { return ids.concat(g.ids); }, (ed.models || []).filter(function (id) {
          return !catalog.some(function (m) { return m.id === id; });
        }));
      // Preserve stable saved order for unchanged IDs; append newly selected IDs only.
      var originalOrder = (ed.models || []).filter(function (id) { return mappedModels.indexOf(id) >= 0; });
      mappedModels = originalOrder.concat(mappedModels.filter(function (id) { return originalOrder.indexOf(id) < 0; }));
      var payload = Object.assign({}, ed, { models: mappedModels });
      if (Array.isArray(disableConflictIds) && disableConflictIds.length) {
        payload.disableConflictIds = disableConflictIds;
      }
      return payload;
    }

    function handleConflictFailure(res, action, targetRule) {
      var conflicts = parseConflictsFromResponse(res, targetRule, profiles, catalog);
      if ((res && res.code === 'CONFLICT_MODEL_FAMILY') || conflicts.length) {
        setConflictPrompt({
          action: action,
          targetRule: targetRule,
          conflicts: conflicts,
          message: res.error || t('Model family conflict detected.', '偵測到模型族群規則衝突。')
        });
      }
    }

    function patchEditor(change) {
      setEditor(function (p) { return Object.assign({}, p, change); });
    }

    function save(disableConflictIds) {
      if (!editor || busy) return;
      if (!String(editor.name || '').trim()) {
        setError(t('Name is required.', '請輸入名稱。'));
        return;
      }
      if (editor.enabled && editor.scope === 'model' && !(editor.families || []).length && !(editor.models || []).length) {
        setError(t('Select at least one model.', '請至少選一個模型。'));
        return;
      }
      if (utf8ByteLength(editor.content || '') > 262144) {
        setError(t('Maximum prompt size is 256 KiB.', '提示詞上限為 256 KiB。'));
        return;
      }
      var payload = buildSavePayload(editor, disableConflictIds);
      setBusy(true);
      callNative('saveSystemPrompt', payload).then(function (r) {
        if (receive(r)) {
          setEditor(null);
          setStatusMsg(t('Saved prompt rule.', '已儲存提示詞規則。'));
        } else {
          handleConflictFailure(r, 'save', editor);
        }
      });
    }

    function toggle(p, enabled, disableConflictIds) {
      if (busy) return;
      setBusy(true);
      var req = { id: p.id, enabled: enabled };
      if (Array.isArray(disableConflictIds) && disableConflictIds.length) {
        req.disableConflictIds = disableConflictIds;
      }
      callNative('applySystemPrompt', req).then(function (r) {
        if (!receive(r)) {
          handleConflictFailure(r, 'toggle', p);
        }
      });
    }

    function resolveConflictSwitch() {
      if (!conflictPrompt || busy) return;
      var ids = conflictPrompt.conflicts.map(function (c) { return c.conflictingProfileId; }).filter(Boolean);
      if (conflictPrompt.action === 'save') {
        save(ids);
      } else if (conflictPrompt.action === 'toggle') {
        toggle(conflictPrompt.targetRule, true, ids);
      } else if (conflictPrompt.action === 'restore') {
        restoreVersion(conflictPrompt.targetRule.profileId, conflictPrompt.targetRule.versionId, ids);
      }
    }

    function remove(p) {
      setBusy(true);
      callNative('deleteSystemPrompt', { id: p.id }).then(function (r) {
        if (receive(r)) {
          setDeleting('');
          if (editor && editor.id === p.id) setEditor(null);
          if (historyProfileId === p.id) setHistoryProfileId('');
        }
      });
    }

    function openHistory(p) {
      if (historyProfileId === p.id) {
        setHistoryProfileId('');
        setSelectedVersion(null);
        return;
      }
      setHistoryProfileId(p.id);
      setSelectedVersion(null);
      setHistoryList([]);
      setBusy(true);
      callNative('getSystemPromptHistory', { profileId: p.id }).then(function (res) {
        if (!alive.current) return;
        setBusy(false);
        if (!res || !res.ok) {
          setError((res && res.error) || t('History unavailable.', '無法載入版本紀錄。'));
          return;
        }
        var versions = Array.isArray(res.versions) ? res.versions : [];
        setHistoryList(versions);
        if (versions.length) setSelectedVersion(versions[0]);
      });
    }

    function restoreVersion(profileId, versionId, disableConflictIds) {
      if (busy) return;
      setBusy(true);
      var req = { profileId: profileId, versionId: versionId };
      if (Array.isArray(disableConflictIds) && disableConflictIds.length) {
        req.disableConflictIds = disableConflictIds;
      }
      callNative('restoreSystemPromptVersion', req).then(function (res) {
        if (receive(res)) {
          setHistoryProfileId('');
          setSelectedVersion(null);
          setStatusMsg(t('Restored selected prompt version.', '已還原所選提示詞版本。'));
        } else {
          handleConflictFailure(res, 'restore', { profileId: profileId, versionId: versionId });
        }
      });
    }

    function exportProfilesJson() {
      var payload = {
        format: 'agy-system-prompts',
        exportVersion: 1,
        schemaVersion: 3,
        exportedAt: new Date().toISOString(),
        profiles: profiles.map(function (p) {
          return {
            id: p.id,
            name: p.name,
            content: p.content || '',
            enabled: !!p.enabled,
            scope: p.scope || 'model',
            models: (p.models || []).slice(),
            families: (p.families || []).slice()
          };
        })
      };
      var json = JSON.stringify(payload, null, 2);
      try {
        if (typeof Blob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined') {
          var blob = new Blob([json], { type: 'application/json' });
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = 'antigravity-system-prompts.json';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(function () { try { URL.revokeObjectURL(url); } catch (_) {} }, 1000);
        }
      } catch (_) {}
      setImportText(json);
      setStatusMsg(t('Exported ' + profiles.length + ' rules (schemaVersion 3).', '已匯出 ' + profiles.length + ' 條規則（schemaVersion 3）。'));
    }

    function runImportPreview(rawJson) {
      var localCheck = validateImportPayload(rawJson, profiles, catalog);
      if (!localCheck.ok) {
        setImportPreview(Object.assign({}, localCheck, { canCommit: false }));
        setError(localCheck.error);
        return;
      }
      setBusy(true);
      callNative('previewSystemPromptsImport', { rawJson: rawJson }).then(function (res) {
        if (!alive.current) return;
        setBusy(false);
        if (res && res.ok) {
          var serverCanCommit = res.canCommit !== undefined
            ? !!res.canCommit
            : (res.valid !== undefined ? !!res.valid : true);
          var effectiveCanCommit = Boolean(res.ok && localCheck.ok && serverCanCommit);
          var normalizedRows = res.rows || (Array.isArray(res.items) ? res.items.map(function (it, idx) {
            var localRow = (localCheck.rows || [])[idx] || {};
            var itemErrors = Array.isArray(it.errors) ? it.errors : [];
            var itemWarnings = Array.isArray(it.warnings) ? it.warnings : [];
            var combined = itemErrors.concat(itemWarnings);
            if (!combined.length && Array.isArray(localRow.warnings)) combined = localRow.warnings;
            return {
              index: it.index !== undefined ? it.index : idx,
              id: it.id !== undefined ? it.id : (localRow.id || ''),
              name: it.name !== undefined ? it.name : (localRow.name || ''),
              scope: it.scope || localRow.scope || 'model',
              enabled: it.enabled !== undefined ? !!it.enabled : !!localRow.enabled,
              bytes: it.bytes !== undefined ? it.bytes : (localRow.bytes || 0),
              action: it.action || localRow.action || 'new',
              warnings: combined,
              blocking: itemErrors.length > 0 || !!localRow.blocking
            };
          }) : localCheck.rows);
          var blockingErr = '';
          if (!effectiveCanCommit) {
            blockingErr = (res.error && String(res.error))
              || (Array.isArray(res.errors) && res.errors.length ? res.errors.join(' · ') : '')
              || (Array.isArray(res.conflicts) && res.conflicts.length
                ? t('Import has unresolved model family conflicts.', '匯入項目存在未解決的模型族群衝突。')
                : (localCheck.error || t('Import preview contains blocking errors.', '匯入預檢包含阻擋性錯誤。')));
          }
          setImportPreview(Object.assign({}, localCheck, res, {
            ok: !!res.ok,
            canCommit: effectiveCanCommit,
            error: blockingErr,
            rows: normalizedRows
          }));
          setError(blockingErr);
        } else if (res && res.unavailable) {
          setImportPreview(Object.assign({}, localCheck, { canCommit: !!localCheck.ok }));
          setError('');
        } else {
          var failErr = (res && res.error) || t('Import preview failed.', '匯入預檢失敗。');
          setImportPreview({ ok: false, valid: false, canCommit: false, error: failErr, rows: localCheck.rows || [] });
          setError(failErr);
        }
      });
    }

    function commitImport() {
      if (!importText || busy) return;
      setBusy(true);
      callNative('commitSystemPromptsImport', { rawJson: importText }).then(function (res) {
        if (receive(res)) {
          setImportPreview(null);
          setStatusMsg(t('Import committed successfully.', '已成功套用匯入規則。'));
        } else {
          handleConflictFailure(res, 'import', null);
        }
      });
    }

    var inputClass = 'w-full px-3 py-2 rounded-lg border border-border bg-secondary/40 text-foreground text-sm focus:ring-1 focus:ring-primary min-w-0';
    var touchClass = 'flex items-center gap-3 min-h-[44px] cursor-pointer text-sm text-foreground min-w-0';
    function checkbox(label, checked, action, attrs) {
      return E.createElement(
        'label',
        { className: touchClass, style: { minHeight: '44px' } },
        E.createElement('input', Object.assign({
          type: 'checkbox',
          checked: !!checked,
          disabled: busy,
          onChange: function (e) { action(e.target.checked); },
          className: 'h-5 w-5 shrink-0 accent-primary'
        }, attrs || {})),
        E.createElement('span', { className: 'min-w-0 break-words' }, label)
      );
    }

    function renderConflictDialog() {
      if (!conflictPrompt) return null;
      return E.createElement(
        'div',
        {
          role: 'alertdialog',
          'aria-label': t('Model family conflict', '模型族群規則衝突'),
          'data-testid': 'agy-sysprompt-conflict-dialog',
          className: 'p-3 rounded-xl agy-banner-error flex flex-col gap-2 min-w-0'
        },
        E.createElement(
          'div',
          { className: 'flex items-center justify-between gap-2' },
          E.createElement('strong', { className: 'text-sm text-error' }, t('Rule Conflict Detected', '偵測到規則衝突')),
          E.createElement(StatusBadge, { text: t('1 rule per model', '每模型最多一條'), tone: 'red' })
        ),
        E.createElement('p', { className: 'm-0 text-xs text-foreground break-words' }, conflictPrompt.message),
        conflictPrompt.conflicts.length > 0 && E.createElement(
          'div',
          { className: 'flex flex-col gap-1 text-xs text-muted-foreground' },
          conflictPrompt.conflicts.map(function (c, idx) {
            return E.createElement(
              'div',
              { key: idx, className: 'flex flex-wrap items-center gap-1.5 break-words' },
              E.createElement('span', null, t('Conflicting rule:', '目前啟用中規則：')),
              E.createElement('strong', { className: 'text-foreground' }, c.conflictingProfileName || c.conflictingProfileId || t('Unknown', '未知')),
              c.conflictingProfileId && E.createElement('code', { 'data-no-i18n': '1', className: 'text-[11px]' }, '(' + c.conflictingProfileId + ')'),
              c.family && E.createElement('span', { 'data-no-i18n': '1' }, '· ' + c.family)
            );
          })
        ),
        E.createElement(
          'div',
          { className: 'flex flex-wrap items-center gap-2 pt-1' },
          E.createElement(ActionButton, {
            variant: 'primary',
            disabled: busy,
            'data-testid': 'agy-sysprompt-conflict-switch',
            onClick: resolveConflictSwitch
          }, t('Switch to this rule (disable old)', '改用此規則（停用舊規則）')),
          E.createElement(ActionButton, {
            variant: 'ghost',
            disabled: busy,
            'data-testid': 'agy-sysprompt-conflict-keep',
            onClick: function () { setConflictPrompt(null); }
          }, t('Keep existing', '保留現有規則'))
        )
      );
    }

    function renderEditor() {
      if (!editor) return null;
      var editorBytes = utf8ByteLength(editor.content || '');
      var scopeOptions = [
        { value: 'model', label: t('Selected models only', '只限指定模型') },
        { value: 'global', label: t('Global · all models', '全局 · 所有模型') }
      ];
      return E.createElement(
        InlineEditor,
        {
          title: editor.id ? t('Edit Prompt & Conditions', '編輯提示詞與條件') : t('New Prompt Rule', '新增提示詞規則'),
          bytes: editorBytes,
          maxBytes: 262144,
          busy: busy,
          onSave: function () { save(); },
          onCancel: function () { setEditor(null); setError(''); setConflictPrompt(null); }
        },
        E.createElement(
          'label',
          { className: 'flex flex-col gap-1 text-sm min-w-0' },
          t('Name', '名稱'),
          E.createElement('input', {
            className: inputClass,
            maxLength: 100,
            value: editor.name,
            disabled: busy,
            'data-testid': 'agy-sysprompt-name-input',
            onChange: function (e) { patchEditor({ name: e.target.value }); }
          })
        ),
        E.createElement(ToggleRow, {
          label: t('Enabled', '啟用'),
          checked: !!editor.enabled,
          disabled: busy,
          onCheckedChange: function (v) { patchEditor({ enabled: v }); },
          'data-testid': 'agy-sysprompt-editor-enabled'
        }),
        E.createElement(
          'div',
          { className: 'flex flex-col gap-1 text-sm min-w-0' },
          E.createElement('span', { className: 'text-sm text-foreground' }, t('Condition', '生效條件')),
          E.createElement(SettingsSelect, {
            value: editor.scope || 'model',
            'data-value': editor.scope || 'model',
            'data-testid': 'agy-sysprompt-scope',
            'aria-label': t('Condition', '生效條件'),
            options: scopeOptions,
            displayResolver: function (o) { return o.label; },
            disabled: busy,
            onSelect: function (opt) { patchEditor({ scope: opt.value }); }
          })
        ),
        editor.scope === 'model' && E.createElement(
          'fieldset',
          {
            className: 'border border-border rounded-lg p-3 max-h-80 overflow-y-auto min-w-0',
            style: { maxHeight: '320px', overflowY: 'auto' },
            'data-testid': 'agy-sysprompt-models'
          },
          E.createElement('legend', null, t('Models · all reasoning levels (Orchestrator excluded)', '模型 · 包含全部推理等級（不含 Orchestrator）')),
          groups.map(function (g) {
            var conflict = profiles.find(function (p) {
              return p.id !== editor.id && p.enabled && p.scope === 'model'
                && profileFamilies(p, catalog).some(function (name) { return name.toLowerCase() === g.name.toLowerCase(); });
            });
            var checked = (editor.families || []).indexOf(g.name) >= 0;
            return E.createElement(
              'div',
              { key: g.name, className: 'py-0.5' },
              checkbox(
                E.createElement(
                  'span',
                  { className: 'flex flex-wrap items-center gap-1.5 min-w-0' },
                  E.createElement('span', { 'data-no-i18n': '1', className: 'break-words' }, g.name),
                  g.provider && g.provider !== 'unknown' && E.createElement(StatusBadge, { text: g.provider, tone: 'neutral', 'data-no-i18n': '1' }),
                  g.availability === 'disabled' && E.createElement(StatusBadge, { text: t('Disabled', '已停用'), tone: 'orange' })
                ),
                checked,
                function (value) {
                  patchEditor({
                    families: value
                      ? (editor.families || []).concat(g.name)
                      : (editor.families || []).filter(function (name) { return name !== g.name; }),
                    models: (editor.models || []).filter(function (id) { return g.ids.indexOf(id) < 0; })
                  });
                },
                { value: g.name, 'data-model-family': g.name }
              ),
              conflict && E.createElement('p', { className: 'm-0 text-xs text-error break-words' }, t('Already enabled by: ', '已由以下提示詞啟用：') + conflict.name)
            );
          }),
          unknownFamiliesInEditor.filter(function (name) {
            return (editor.families || []).indexOf(name) >= 0;
          }).map(function (name) {
            return E.createElement(
              'div',
              { key: 'unk-' + name, className: 'py-0.5 flex items-center justify-between gap-2' },
              checkbox(
                E.createElement('span', { 'data-no-i18n': '1', className: 'break-words' }, name),
                true,
                function (value) {
                  if (!value) {
                    patchEditor({ families: (editor.families || []).filter(function (n) { return n !== name; }) });
                  }
                },
                { value: name, 'data-model-family': name }
              ),
              E.createElement(StatusBadge, { text: t('Unknown / Unrecognized', '未知／未識別'), tone: 'orange' })
            );
          }),
          (editor.models || []).filter(function (id) {
            return !catalog.some(function (m) { return m.id === id; });
          }).map(function (rawId) {
            return E.createElement(
              'div',
              { key: 'raw-' + rawId, className: 'py-0.5 flex items-center justify-between gap-2 text-xs text-muted-foreground' },
              E.createElement('span', { 'data-no-i18n': '1', className: 'break-words' }, rawId),
              E.createElement(StatusBadge, { text: t('Unknown Raw ID', '未知原始 ID'), tone: 'orange' })
            );
          })
        ),
        E.createElement(
          'label',
          { className: 'flex flex-col gap-1 text-sm min-w-0' },
          t('Prompt Instructions', '提示詞內容'),
          E.createElement('textarea', {
            className: inputClass + ' font-mono',
            rows: 10,
            value: editor.content,
            disabled: busy,
            'data-testid': 'agy-sysprompt-content-input',
            onChange: function (e) { patchEditor({ content: e.target.value }); }
          })
        )
      );
    }

    function renderResolutionPane(title, view) {
      if (!view) return null;
      return E.createElement(
        'div',
        { className: 'p-3 flex flex-col gap-2 min-w-0' },
        E.createElement(
          'div',
          { className: 'flex flex-wrap items-center justify-between gap-2' },
          E.createElement('strong', { className: 'text-xs text-foreground break-words min-w-0 max-w-full' }, title + ': ' + (view.target.displayName || view.target.rawId || t('(none)', '（無）'))),
          E.createElement(StatusBadge, {
            text: formatBytes(view.customBytes) + ' (' + view.customBytes + ' B)',
            tone: view.capacityStatus === 'over_limit' ? 'red' : (view.capacityStatus === 'near_limit' ? 'orange' : 'green'),
            'data-no-i18n': '1'
          })
        ),
        view.conflictError && E.createElement('div', { role: 'alert', className: 'text-xs text-error break-words' }, view.conflictError),
        view.sections.map(function (sec, idx) {
          return E.createElement(
            'div',
            {
              key: sec.id + '-' + idx,
              'data-testid': 'agy-sysprompt-preview-section-item',
              'data-section-kind': sec.kind,
              className: 'p-2 rounded-lg border border-border bg-secondary/30 flex flex-col gap-1 min-w-0'
            },
            E.createElement(
              'div',
              { className: 'flex flex-wrap items-center justify-between gap-1 text-xs' },
              E.createElement('span', { className: 'font-medium text-foreground break-words min-w-0 max-w-full', 'data-no-i18n': sec.kind === 'identity' ? undefined : '1' }, (idx + 1) + '. ' + sec.source),
              E.createElement('span', { 'data-no-i18n': '1', className: 'text-muted-foreground tabular-nums shrink-0' }, sec.bytes + ' B')
            ),
            E.createElement('pre', { 'data-no-i18n': '1', className: 'm-0 text-[11px] font-mono text-muted-foreground whitespace-pre-wrap break-words max-h-24 overflow-y-auto', style: { maxHeight: '96px', overflowWrap: 'anywhere' } }, sec.content || '(empty)')
          );
        })
      );
    }

    function renderPreviewSection() {
      var previewData = buildLocalEffectivePreview(profiles, catalog, {
        mode: previewMode,
        planModel: effectivePlanTarget,
        executionModel: effectiveExecTarget,
        protectedIdentity: state && state.protectedIdentity,
        includeDraft: Boolean(editor && includeDraft),
        draftRule: editor
      });
      var modeOptions = [
        { value: 'single', label: t('Single Model', '單一模型') },
        { value: 'plan_execute', label: t('Plan / Execute (Orchestrator)', '規劃／執行分流') }
      ];
      return E.createElement(
        DetailSection,
        {
          title: t('Effective Preview (Local)', '生效預覽（本機）'),
          subtitle: t('Inspect exact ordered composition & UTF-8 bytes without sending any model request.', '檢視實際疊加順序與 UTF-8 位元組大小，不發送任何模型請求。'),
          collapsible: true,
          defaultCollapsed: true,
          'data-testid': 'agy-sysprompt-preview-section'
        },
        E.createElement(
          CardContainer,
          null,
          E.createElement(
            'div',
            { className: 'p-3 flex flex-col gap-3 min-w-0' },
            E.createElement(
              'div',
              {
                role: 'note',
                'data-testid': 'agy-sysprompt-preview-notice',
                className: 'p-2 rounded-lg border border-border bg-secondary/40 text-xs text-muted-foreground break-words'
              },
              previewData.localOnlyNotice
            ),
            E.createElement(
              'div',
              { className: 'flex flex-col gap-2' },
              E.createElement(SettingsRow, {
                label: t('Routing Mode', '路由模式'),
                rightElement: E.createElement(SettingsSelect, {
                  value: previewMode,
                  'data-value': previewMode,
                  'data-testid': 'agy-sysprompt-preview-mode',
                  'aria-label': t('Routing Mode', '路由模式'),
                  style: { maxWidth: '58vw', minWidth: 0 },
                  options: modeOptions,
                  displayResolver: function (o) { return o.label; },
                  onSelect: function (opt) { setPreviewMode(opt.value); }
                })
              }),
              previewTargetOptions.length > 0 && E.createElement(SettingsRow, {
                label: previewMode === 'plan_execute' ? t('Plan Model (Architect)', '規劃模型（Architect）') : t('Target Model', '目標模型'),
                rightElement: E.createElement(SettingsSelect, {
                  value: effectivePlanTarget,
                  'data-value': effectivePlanTarget,
                  'data-testid': 'agy-sysprompt-preview-model',
                  'data-no-i18n': '1',
                  'aria-label': t('Target Model', '目標模型'),
                  style: { maxWidth: '58vw', minWidth: 0 },
                  options: previewTargetOptions,
                  displayResolver: function (o) { return o.label; },
                  onSelect: function (opt) { setPlanModelId(opt.value); }
                })
              }),
              previewMode === 'plan_execute' && previewTargetOptions.length > 0 && E.createElement(SettingsRow, {
                label: t('Execution Model (Engineer)', '執行模型（Engineer）'),
                rightElement: E.createElement(SettingsSelect, {
                  value: effectiveExecTarget,
                  'data-value': effectiveExecTarget,
                  'data-testid': 'agy-sysprompt-preview-exec-model',
                  'data-no-i18n': '1',
                  'aria-label': t('Execution Model', '執行模型'),
                  style: { maxWidth: '58vw', minWidth: 0 },
                  options: previewTargetOptions,
                  displayResolver: function (o) { return o.label; },
                  onSelect: function (opt) { setExecModelId(opt.value); }
                })
              }),
              editor && E.createElement(ToggleRow, {
                label: t('Include unsaved editor draft', '納入未儲存編輯草稿'),
                checked: !!includeDraft,
                onCheckedChange: function (v) { setIncludeDraft(v); },
                'data-testid': 'agy-sysprompt-preview-draft-toggle'
              })
            ),
            previewData.planExecuteNote && E.createElement('p', { className: 'm-0 text-xs text-muted-foreground break-words' }, previewData.planExecuteNote),
            renderResolutionPane(previewMode === 'plan_execute' ? t('Plan Role', '規劃角色') : t('Resolved Composition', '生效組合'), previewData.plan),
            previewData.execution && renderResolutionPane(t('Execute Role', '執行角色'), previewData.execution)
          )
        )
      );
    }

    function renderPortabilitySection() {
      return E.createElement(
        DetailSection,
        {
          title: t('Import / Export Rules', '匯入／匯出規則'),
          subtitle: t('Validate JSON schema, duplicate IDs, unknown families, and conflicts before applying.', '匯入前先預檢 JSON 結構、重複 ID、未知族群與規則衝突。'),
          collapsible: true,
          defaultCollapsed: true,
          'data-testid': 'agy-sysprompt-portability-section'
        },
        E.createElement(
          CardContainer,
          null,
          E.createElement(
            'div',
            { className: 'p-3 flex flex-col gap-3 min-w-0' },
            E.createElement(
              'div',
              { className: 'flex flex-wrap items-center gap-2' },
              E.createElement(ActionButton, {
                variant: 'secondary',
                disabled: busy,
                'data-testid': 'agy-sysprompt-export-btn',
                onClick: exportProfilesJson
              }, t('Export JSON', '匯出 JSON')),
              E.createElement(
                'label',
                { className: 'min-h-[44px] inline-flex items-center px-3 py-2 rounded-lg border border-border bg-secondary text-secondary-foreground text-sm cursor-pointer', style: { minHeight: '44px' } },
                t('Choose JSON File', '選擇 JSON 檔案'),
                E.createElement('input', {
                  type: 'file',
                  accept: '.json,application/json',
                  className: 'sr-only',
                  onChange: function (e) {
                    var file = e.target && e.target.files && e.target.files[0];
                    if (!file || typeof FileReader !== 'function') return;
                    var reader = new FileReader();
                    reader.onload = function () {
                      var txt = String(reader.result || '');
                      setImportText(txt);
                      runImportPreview(txt);
                    };
                    reader.readAsText(file);
                  }
                })
              )
            ),
            E.createElement('textarea', {
              className: inputClass + ' font-mono text-xs',
              rows: 4,
              value: importText,
              placeholder: t('Paste exported schemaVersion 3 JSON here…', '在此貼上匯出的 schemaVersion 3 JSON…'),
              'data-testid': 'agy-sysprompt-import-input',
              onChange: function (e) { setImportText(e.target.value); setImportPreview(null); }
            }),
            E.createElement(
              'div',
              { className: 'flex flex-wrap items-center gap-2' },
              E.createElement(ActionButton, {
                variant: 'secondary',
                disabled: busy || !importText.trim(),
                'data-testid': 'agy-sysprompt-import-preview-btn',
                onClick: function () { runImportPreview(importText); }
              }, t('Dry-Run Preview', '預檢（不寫入）')),
              importPreview && importPreview.canCommit && E.createElement(ActionButton, {
                variant: 'primary',
                disabled: busy || !importPreview.canCommit,
                'data-testid': 'agy-sysprompt-import-commit-btn',
                onClick: commitImport
              }, t('Confirm Import', '確認匯入'))
            ),
            importPreview && E.createElement(
              'div',
              { 'data-testid': 'agy-sysprompt-import-preview-table', className: 'flex flex-col gap-1.5 text-xs min-w-0' },
              importPreview.error && E.createElement('div', { role: 'alert', className: 'text-foreground break-words' }, importPreview.error),
              importPreview.rows.map(function (row) {
                return E.createElement(
                  'div',
                  { key: row.index, className: 'p-2 rounded border border-border bg-secondary/30 flex flex-col gap-1 min-w-0' },
                  E.createElement(
                    'div',
                    { className: 'flex flex-wrap items-center justify-between gap-2' },
                    E.createElement('span', { className: 'font-medium text-foreground break-words min-w-0 max-w-full' }, row.name || row.id || ('#' + row.index)),
                    E.createElement(StatusBadge, {
                      text: row.blocking ? t('Blocked', '阻擋') : row.action.toUpperCase(),
                      tone: row.blocking ? 'red' : (row.warnings.length ? 'orange' : 'green'),
                      'data-no-i18n': '1'
                    })
                  ),
                  row.warnings.length > 0 && E.createElement('div', { className: 'text-warning break-words' }, row.warnings.join(' · '))
                );
              })
            )
          )
        )
      );
    }

    function renderHistoryPanel(p) {
      if (historyProfileId !== p.id) return null;
      var diff = selectedVersion && selectedVersion.snapshot
        ? computeLineDiff(p.content || '', selectedVersion.snapshot.content || '')
        : null;
      return E.createElement(
        'div',
        { 'data-testid': 'agy-sysprompt-history-panel', className: 'mt-2 p-2.5 rounded-lg border border-border bg-secondary/30 flex flex-col gap-2 min-w-0' },
        E.createElement('div', { className: 'text-xs font-medium text-foreground' }, t('Version History (Preview before Restore)', '版本紀錄（還原前預覽差異）')),
        !historyList.length && E.createElement('p', { className: 'm-0 text-xs text-muted-foreground' }, t('No saved versions yet.', '尚無歷史版本紀錄。')),
        historyList.length > 0 && E.createElement(
          'div',
          { className: 'flex flex-wrap gap-1.5' },
          historyList.map(function (v) {
            var active = selectedVersion && selectedVersion.versionId === v.versionId;
            return E.createElement(ActionButton, {
              key: v.versionId,
              variant: active ? 'primary' : 'secondary',
              onClick: function () { setSelectedVersion(v); }
            }, E.createElement('span', { 'data-no-i18n': '1', className: 'text-xs' }, new Date(v.savedAtMs || Date.now()).toLocaleString() + ' · ' + formatBytes(v.bytes || 0)));
          })
        ),
        selectedVersion && diff && E.createElement(
          'div',
          { className: 'flex flex-col gap-1.5 min-w-0' },
          E.createElement(
            'div',
            { 'data-no-i18n': '1', className: 'text-[11px] text-muted-foreground' },
            '+' + diff.addedCount + ' / -' + diff.removedCount + ' lines · ' + (diff.byteDelta >= 0 ? '+' : '') + diff.byteDelta + ' B'
          ),
          E.createElement(
            'pre',
            { 'data-no-i18n': '1', 'data-testid': 'agy-sysprompt-history-diff', className: 'm-0 p-2 rounded border border-border bg-background text-[11px] font-mono max-h-48 overflow-y-auto whitespace-pre-wrap break-words' },
            diff.lines.map(function (l) {
              return (l.type === 'add' ? '+ ' : (l.type === 'del' ? '- ' : '  ')) + l.text;
            }).join('\n')
          ),
          E.createElement(ActionButton, {
            variant: 'primary',
            disabled: busy,
            'data-testid': 'agy-sysprompt-restore-btn',
            onClick: function () { restoreVersion(p.id, selectedVersion.versionId); }
          }, t('Restore this version', '還原此版本'))
        )
      );
    }

    return E.createElement(
      YU,
      {
        title: t('System Prompts', '系統提示詞'),
        description: t('Enable global prompts and one matching prompt per model. Changes apply to the next message.', '勾選啟用全局提示詞與模型專用提示詞；每個模型最多一條專用規則，下則訊息即生效。')
      },
      E.createElement(
        'div',
        { className: 'flex flex-col gap-4 min-w-0' },
        E.createElement(
          'div',
          {
            role: error ? 'alert' : 'status',
            'aria-live': 'polite',
            className: 'min-h-[24px] text-sm break-words ' + (error ? 'text-error' : 'text-muted-foreground'),
            'data-testid': 'agy-sysprompt-error'
          },
          error || (busy ? t('Saving / Loading…', '儲存／載入中…') : statusMsg)
        ),
        renderConflictDialog(),
        E.createElement(
          'div',
          { className: 'flex flex-wrap gap-2' },
          E.createElement(ActionButton, {
            variant: 'primary',
            disabled: busy,
            'data-testid': 'agy-sysprompt-add-btn',
            onClick: function () {
              setEditor({ id: '', name: '', content: '', enabled: false, scope: 'model', models: [], families: [] });
              setError('');
              setConflictPrompt(null);
            }
          }, t('+ New Prompt', '+ 新增提示詞')),
          E.createElement(ActionButton, {
            variant: 'secondary',
            disabled: busy,
            onClick: refresh
          }, t('Refresh', '重新整理'))
        ),
        editor && !editor.id && renderEditor(),
        E.createElement(
          DetailSection,
          {
            title: t('Prompt Rules', '提示詞規則'),
            subtitle: t('Multiple global prompts may be enabled. Overlapping model rules cannot be enabled.', '可同時啟用多條全局提示詞；模型條件重疊時會阻止啟用。'),
            count: profiles.length,
            collapsible: false,
            forceExpanded: true
          },
          E.createElement(
            CardContainer,
            null,
            profiles.map(function (p) {
              var isEditing = !!editor && editor.id === p.id;
              var names = profileFamilies(p, catalog);
              if (!names.length) names = (p.models || []).slice();
              var hasUnknown = (p.families || []).some(function (f) {
                return !groups.some(function (g) { return g.name.toLowerCase() === String(f).toLowerCase(); });
              }) || (!(p.families || []).length && (p.models || []).some(function (id) {
                return !catalog.some(function (m) { return m.id === id; });
              }));
              var ruleBytes = p.bytes !== undefined ? p.bytes : utf8ByteLength(p.content || '');
              return E.createElement(
                'div',
                { key: p.id, className: 'p-3 flex flex-col gap-2 min-w-0', 'data-testid': 'agy-sysprompt-card', 'data-profile-id': p.id },
                isEditing
                  ? E.createElement('div', { className: 'font-medium text-sm text-foreground break-words' }, p.name)
                  : E.createElement(ToggleRow, {
                      label: p.name,
                      checked: !!p.enabled,
                      disabled: busy,
                      unpadded: true,
                      'aria-label': t('Enable ', '啟用 ') + p.name,
                      'data-testid': 'agy-sysprompt-enabled',
                      rightExtras: E.createElement(StatusBadge, { text: formatBytes(ruleBytes), tone: 'neutral', 'data-no-i18n': '1' }),
                      onCheckedChange: function (enabled) { toggle(p, enabled); }
                    }),
                E.createElement(
                  'div',
                  { className: 'flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground break-words' },
                  E.createElement('span', { className: 'break-words min-w-0 max-w-full' }, p.scope === 'global'
                    ? t('Global · every model', '全局 · 所有模型')
                    : (names.length ? names.join('、') + t(' · all reasoning levels', ' · 全部推理等級') : '') || t('No model selected · disabled', '尚未選擇模型 · 停用')),
                  hasUnknown && E.createElement(StatusBadge, { text: t('Unknown / Unrecognized', '未知／未識別模型'), tone: 'orange' })
                ),
                !isEditing && E.createElement('p', { className: 'm-0 text-xs text-muted-foreground break-words' }, contentPreview(p.content)),
                !isEditing && E.createElement(
                  'div',
                  { className: 'flex flex-wrap gap-2' },
                  E.createElement(ActionButton, {
                    variant: 'secondary',
                    disabled: busy,
                    onClick: function () {
                      setEditor(Object.assign({}, p, { models: (p.models || []).slice(), families: profileFamilies(p, catalog) }));
                      setError('');
                      setConflictPrompt(null);
                    }
                  }, t('Edit', '編輯')),
                  E.createElement(ActionButton, {
                    variant: 'ghost',
                    disabled: busy,
                    'data-testid': 'agy-sysprompt-duplicate',
                    onClick: function () {
                      setEditor({
                        id: '',
                        name: uniqueCopyName(p.name, profiles),
                        content: p.content || '',
                        enabled: false,
                        scope: p.scope || 'model',
                        models: (p.models || []).slice(),
                        families: profileFamilies(p, catalog)
                      });
                      setError('');
                      setConflictPrompt(null);
                    }
                  }, t('Duplicate', '複製')),
                  E.createElement(ActionButton, {
                    variant: 'ghost',
                    disabled: busy,
                    'data-testid': 'agy-sysprompt-history-btn',
                    onClick: function () { openHistory(p); }
                  }, t('History', '版本紀錄')),
                  E.createElement(ActionButton, {
                    variant: 'ghost',
                    disabled: busy,
                    onClick: function () { if (deleting === p.id) remove(p); else setDeleting(p.id); }
                  }, deleting === p.id ? t('Confirm Delete', '確認刪除') : t('Delete', '刪除')),
                  deleting === p.id && E.createElement(ActionButton, {
                    variant: 'ghost',
                    onClick: function () { setDeleting(''); }
                  }, t('Cancel', '取消'))
                ),
                renderHistoryPanel(p),
                editor && editor.id === p.id && renderEditor()
              );
            })
          )
        ),
        renderPreviewSection(),
        renderPortabilitySection(),
        E.createElement(
          DetailSection,
          { title: t('Protected Identity', '受保護的核心身分'), collapsible: true, defaultCollapsed: false },
          E.createElement(
            CardContainer,
            null,
            E.createElement(
              'p',
              { className: 'p-3 m-0 text-sm text-muted-foreground break-words' },
              t('Always included. Global prompts are added first, followed by the matching model prompt. No restart required.', '核心身分永遠保留。全局提示詞依清單順序疊加，再加入符合模型的專用提示詞；調整規則不需重啟。')
            )
          )
        )
      )
    );
  }

  var api = {
    renderSystemPrompts: function (deps) { return deps.E.createElement(SystemPromptsView, { deps: deps }); },
    callNative: callNative,
    modelDispatch: modelDispatch,
    modelFamily: modelFamily,
    groupModels: groupModels,
    profileFamilies: profileFamilies,
    selectRules: selectRules,
    routeRequest: routeRequest,
    buildLocalEffectivePreview: buildLocalEffectivePreview,
    computeLineDiff: computeLineDiff,
    validateImportPayload: validateImportPayload,
    utf8ByteLength: utf8ByteLength,
    formatBytes: formatBytes,
    DEFAULT_PROTECTED_IDENTITY: DEFAULT_PROTECTED_IDENTITY
  };

  getRoot().__agySystemPrompts = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
}
__agyInitSystemPrompts();
