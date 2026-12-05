/* Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution. */
/** Local, metadata-only token analytics. No model generation or external CDN. */
function __agyInitUsageAnalytics() {
  'use strict';
  if (typeof window === 'undefined') return;
  var KEY = 'agy.usage.events.v1', events = {}, cursors = {}, listeners = new Set(), revision = 0;
  var storageError = '', loadError = '', lastRefresh = null, activeRefresh = null;
  var catalogModels = [], catalogError = false, verifiedAccountHash = null;
  var diagnostics = { missingTimestampCount: 0, missingUsageCount: 0, unknownModelCount: 0, fetchFailureCount: 0 };
  var repo = null, repoReady = false, repoInitStarted = false, exportFeedback = '';
  var colors = ['#3b82f6', '#a78bfa', '#14b8a6', '#f59e0b'];
  var t = function (en, zh) {
    try {
      if (window.__agI18n && typeof window.__agI18n.t === 'function') return window.__agI18n.t(en, zh);
    } catch (_) {}
    return /^zh/.test(window.__agI18n?.getLang?.() || '') ? zh : en;
  };

  function getModelCatalog() {
    return typeof window !== 'undefined' && window.__agyModelCatalog ? window.__agyModelCatalog : null;
  }
  function getRepositoryModule() {
    return typeof window !== 'undefined' && window.__agyUsageRepository ? window.__agyUsageRepository : null;
  }
  function getExportModule() {
    return typeof window !== 'undefined' && window.__agyUsageExport ? window.__agyUsageExport : null;
  }
  function getSettingsUIModule() {
    return typeof window !== 'undefined' && window.__agySettingsUI ? window.__agySettingsUI : null;
  }

  function notify() { revision++; listeners.forEach(function (fn) { fn(revision); }); }
  function count(v) { var n = Number(v); return Number.isSafeInteger(n) && n >= 0 ? n : 0; }
  function formatTokenAmount(value, short) {
    return new Intl.NumberFormat(short ? 'en-US' : undefined, short ? { notation: 'compact', maximumFractionDigits: 1 } : {}).format(count(value)) + ' tokens';
  }
  function timestamp(v) {
    if (v && typeof v === 'object' && v.seconds !== undefined) return Number(v.seconds) * 1000 + Number(v.nanos || 0) / 1e6;
    if (typeof v === 'string') return Date.parse(v);
    return NaN;
  }
  function dayKey(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function recomputeUnknownCount() {
    var mc = getModelCatalog();
    var unk = 0;
    Object.values(events).forEach(function (e) {
      if (!e) return;
      if (e.isUnknownModel) { unk += 1; return; }
      if (mc && typeof mc.resolveModel === 'function') {
        var r = mc.resolveModel({ id: e.modelId || '', label: e.model || '' }, catalogModels.length ? catalogModels : undefined);
        if (r && r.isUnknown) unk += 1;
      }
    });
    diagnostics.unknownModelCount = unk;
  }

  function hasAnyUsageKey(usage) {
    if (!usage || typeof usage !== 'object') return false;
    return ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'].some(function (k) {
      return Object.prototype.hasOwnProperty.call(usage, k);
    });
  }

  function normalize(cascadeId, gm, index, stepTimes, opts) {
    opts = opts || {};
    var chat = gm?.chatModel, usage = chat?.usage;
    var hasUsage = hasAnyUsageKey(usage);
    var tsSource = 'unknown';
    var ms = timestamp(chat?.chatStartMetadata?.createdAt);
    if (Number.isFinite(ms)) {
      tsSource = 'chatStartMetadata.createdAt';
    } else {
      var joined = (gm?.stepIndices || []).map(function (i) { return stepTimes?.[i]; }).filter(Number.isFinite);
      if (joined.length) {
        ms = Math.min.apply(null, joined);
        tsSource = 'stepMetadata';
      }
    }
    if (opts.trackDiagnostics) {
      if (cascadeId && chat && !hasUsage) diagnostics.missingUsageCount += 1;
      else if (cascadeId && hasUsage && !Number.isFinite(ms)) diagnostics.missingTimestampCount += 1;
    }
    if (!cascadeId || !usage || !Number.isFinite(ms) || !hasUsage) return null;
    var model = String(chat.responseModel || gm.plannerConfig?.modelName || chat.model || gm.plannerConfig?.planModel || 'Unknown');
    var modelId = String(chat.model || usage.model || gm.plannerConfig?.planModel || '');
    var responseId = usage.providerAssignedMessageId || usage.responseId || usage.messageId || '';
    var executionId = gm.executionId ? String(gm.executionId) : '';
    var dedupTier = responseId ? 'responseId' : (executionId ? 'executionId' : 'cascadeIndex');
    var id = responseId
      ? ('message:' + responseId + ':' + model)
      : (executionId ? ('execution:' + executionId + ':' + ms + ':' + model) : (cascadeId + ':' + index));
    var mc = getModelCatalog();
    var resolved = mc && typeof mc.resolveModel === 'function'
      ? mc.resolveModel({ id: modelId, label: model }, catalogModels.length ? catalogModels : undefined)
      : null;
    var scope = opts.accountScope === 'verified_account' && typeof opts.accountId === 'string' && /^[a-f0-9]{16,64}$/i.test(opts.accountId)
      ? 'verified_account'
      : 'device_cross_account';
    var acctId = scope === 'verified_account' ? opts.accountId.toLowerCase() : null;

    return {
      id: id,
      at: ms,
      model: model,
      modelId: modelId,
      input: count(usage.inputTokens),
      output: count(usage.outputTokens),
      cacheRead: count(usage.cacheReadTokens),
      cacheWrite: count(usage.cacheWriteTokens),
      schemaVersion: 2,
      dedupTier: dedupTier,
      responseId: String(responseId),
      executionId: executionId,
      cascadeId: String(cascadeId),
      sourceIndex: count(index),
      familyId: resolved ? resolved.familyId : '',
      displayName: resolved ? resolved.displayName : familyName(model),
      isUnknownModel: resolved ? !!resolved.isUnknown : false,
      timestampSource: tsSource,
      sourceCursor: count(index) + 1,
      accountScope: scope,
      accountId: acctId
    };
  }

  function hydrateLegacyLocalStorageSync() {
    try {
      if (typeof localStorage === 'undefined') return;
      var saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      if (saved.version === 1 && saved.events && typeof saved.events === 'object') {
        Object.values(saved.events).forEach(function (e) {
          if (e && typeof e.id === 'string' && Number.isFinite(e.at) && typeof e.model === 'string') {
            events[e.id] = {
              id: e.id,
              at: e.at,
              model: e.model,
              modelId: String(e.modelId || ''),
              input: count(e.input),
              output: count(e.output),
              cacheRead: count(e.cacheRead),
              cacheWrite: count(e.cacheWrite),
              schemaVersion: 2,
              dedupTier: e.id.indexOf('message:') === 0 ? 'responseId' : (e.id.indexOf('execution:') === 0 ? 'executionId' : 'cascadeIndex'),
              accountScope: 'device_cross_account',
              accountId: null
            };
          }
        });
        recomputeUnknownCount();
      }
    } catch (_) { storageError = 'read'; }
  }
  hydrateLegacyLocalStorageSync();

  function persistLegacyCacheIfNeeded() {
    if (repo && repo.driverName === 'sqlite') return;
    try {
      if (typeof localStorage === 'undefined') return;
      var legacyOut = {};
      Object.values(events).forEach(function (e) {
        if (!e) return;
        legacyOut[e.id] = { id: e.id, at: e.at, model: e.model, modelId: e.modelId || '', input: count(e.input), output: count(e.output), cacheRead: count(e.cacheRead), cacheWrite: count(e.cacheWrite) };
      });
      localStorage.setItem(KEY, JSON.stringify({ version: 1, events: legacyOut }));
      storageError = '';
    } catch (_) { storageError = 'write'; }
  }

  function buildMetaPatch() {
    return {
      lastUpdatedAtMs: Date.now(),
      missingTimestampCount: count(diagnostics.missingTimestampCount),
      missingUsageCount: count(diagnostics.missingUsageCount),
      unknownModelCount: count(diagnostics.unknownModelCount),
      fetchFailureCount: count(diagnostics.fetchFailureCount)
    };
  }

  function applyRepoSnapshot(loaded, opts) {
    if (!loaded || !loaded.ok) return;
    opts = opts || {};
    var nextEvents = {};
    Object.values(loaded.events || {}).forEach(function (ce) {
      if (!ce) return;
      var repoMod = getRepositoryModule();
      var proj = repoMod && typeof repoMod.toSnapshotEvent === 'function' ? repoMod.toSnapshotEvent(ce) : ce;
      if (proj && proj.id) nextEvents[proj.id] = proj;
    });
    if (opts.replace) {
      events = nextEvents;
      cursors = {};
    } else if (Object.keys(nextEvents).length > 0 || Object.keys(events).length === 0) {
      events = nextEvents;
    }
    if (loaded.cursors && typeof loaded.cursors === 'object') {
      Object.keys(loaded.cursors).forEach(function (cid) {
        cursors[cid] = Object.assign({}, loaded.cursors[cid]);
      });
    }
    if (loaded.meta) {
      var rawUpdated = loaded.meta.lastUpdatedAtMs !== undefined ? loaded.meta.lastUpdatedAtMs : loaded.meta.lastUpdatedAt;
      var parsedUpdated = Number(rawUpdated);
      if (Number.isFinite(parsedUpdated) && parsedUpdated > 0 && (opts.replace || !lastRefresh)) {
        lastRefresh = parsedUpdated;
      }
      var diagSrc = (loaded.meta.diagnostics && typeof loaded.meta.diagnostics === 'object')
        ? loaded.meta.diagnostics
        : loaded.meta;
      if (diagSrc && typeof diagSrc === 'object') {
        diagnostics.missingTimestampCount = Math.max(diagnostics.missingTimestampCount, count(diagSrc.missingTimestampCount));
        diagnostics.missingUsageCount = Math.max(diagnostics.missingUsageCount, count(diagSrc.missingUsageCount));
        diagnostics.unknownModelCount = Math.max(diagnostics.unknownModelCount, count(diagSrc.unknownModelCount));
        diagnostics.fetchFailureCount = Math.max(diagnostics.fetchFailureCount, count(diagSrc.fetchFailureCount));
      }
    }
    recomputeUnknownCount();
    notify();
  }

  async function ensureRepositoryReady() {
    var repoMod = getRepositoryModule();
    if (!repoMod) return null;
    if (!repo) repo = repoMod.createRepository({ catalog: catalogModels });
    if (repoReady) return repo;
    if (repoInitStarted) return repo;
    repoInitStarted = true;
    try {
      var rawLegacy = null;
      try { if (typeof localStorage !== 'undefined') rawLegacy = localStorage.getItem(KEY); } catch (_) {}
      if (rawLegacy && repo.driverName !== 'memory') {
        var migRes = await repo.migrateFromLegacyV1(rawLegacy, catalogModels).catch(function (err) {
          return { ok: false, errorCode: 'migration_exception', error: String((err && err.message) || err) };
        });
        if (migRes && !migRes.ok) {
          var migErr = migRes.errorCode || migRes.error || 'migration_failed';
          storageError = String(migErr);
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn('[agy-usage] legacy v1 migration failed:', migErr, migRes.error || '');
          }
          notify();
        }
      }
      var loaded = await repo.load();
      if (loaded && loaded.ok) {
        applyRepoSnapshot(loaded);
        repoReady = true;
      } else if (loaded && loaded.errorCode) {
        storageError = loaded.errorCode;
        notify();
      }
    } catch (_) {
      storageError = 'read';
    }
    return repo;
  }

  async function hydrateFromRepository(opts) {
    var r = await ensureRepositoryReady();
    if (!r || typeof r.load !== 'function') return { ok: false, unavailable: true };
    var loaded = await r.load();
    if (loaded && loaded.ok) {
      applyRepoSnapshot(loaded, { replace: !opts || opts.replace !== false });
      repoReady = true;
      storageError = '';
    } else if (loaded && loaded.errorCode) {
      storageError = loaded.errorCode;
      notify();
    }
    return loaded;
  }

  function findSupersedeIds(cascadeId, offsetIndex, gm, e) {
    var remove = [];
    var idxKey = cascadeId + ':' + offsetIndex;
    if (idxKey !== e.id && events[idxKey]) remove.push(idxKey);
    if (gm && gm.executionId) {
      var execExact = 'execution:' + gm.executionId + ':' + e.at + ':' + e.model;
      if (execExact !== e.id && events[execExact]) remove.push(execExact);
      if (e.dedupTier === 'responseId') {
        var prefix = 'execution:' + gm.executionId + ':';
        Object.keys(events).forEach(function (eid) {
          if (eid === e.id) return;
          var old = events[eid];
          if (!old) return;
          if (eid.indexOf(prefix) === 0 || (old.executionId === String(gm.executionId) && old.cascadeId === String(cascadeId) && old.sourceIndex === offsetIndex)) {
            if (remove.indexOf(eid) < 0) remove.push(eid);
          }
        });
      }
    }
    return remove;
  }

  function ingest(cascadeId, generations, offset, steps, stepOffset, ingestOpts) {
    ingestOpts = ingestOpts || {};
    var changed = false, now = Date.now(), cutoff = now - 90 * 86400000;
    var stepTimes = {};
    if (steps && !Array.isArray(steps) && typeof steps === 'object') {
      stepTimes = steps;
    } else {
      (steps || []).forEach(function (s, i) {
        var m = s?.metadata;
        stepTimes[(stepOffset || 0) + i] = timestamp(m?.startedAt || m?.createdAt || m?.finishedGeneratingAt || m?.completedAt);
      });
    }
    var batchEvents = [];
    var batchSupersede = [];
    (generations || []).forEach(function (gm, i) {
      var idx = (offset || 0) + i;
      var e = normalize(cascadeId, gm, idx, stepTimes, {
        trackDiagnostics: true,
        accountScope: ingestOpts.accountScope || (verifiedAccountHash && ingestOpts.liveObservation ? 'verified_account' : 'device_cross_account'),
        accountId: ingestOpts.accountId || (ingestOpts.liveObservation ? verifiedAccountHash : null)
      });
      if (!e || e.at < cutoff || e.at > now + 60000) return;
      // Upgrade earlier index/execution keys without counting the same response twice.
      findSupersedeIds(cascadeId, idx, gm, e).forEach(function (id) {
        if (events[id]) { delete events[id]; changed = true; }
        if (batchSupersede.indexOf(id) < 0) batchSupersede.push(id);
      });
      var prev = events[e.id];
      var coreChanged = !prev || prev.at !== e.at || prev.model !== e.model || prev.modelId !== e.modelId ||
        prev.input !== e.input || prev.output !== e.output || prev.cacheRead !== e.cacheRead || prev.cacheWrite !== e.cacheWrite;
      if (coreChanged) {
        events[e.id] = e;
        changed = true;
        batchEvents.push(e);
      }
    });
    if (!changed) return;
    Object.keys(events).forEach(function (id) { if (events[id].at < cutoff) delete events[id]; });
    recomputeUnknownCount();
    persistLegacyCacheIfNeeded();
    if (repo) {
      repo.upsertBatch({
        events: batchEvents,
        supersedeIds: batchSupersede,
        cursors: ingestOpts.cursorUpdate ? [ingestOpts.cursorUpdate] : [],
        metaPatch: buildMetaPatch(),
        pruneBeforeMs: cutoff
      }).then(function (res) {
        if (res && !res.ok && res.errorCode) {
          storageError = res.errorCode;
          notify();
        }
      }).catch(function () {});
    }
    notify();
  }

  function familyName(label) {
    var mc = getModelCatalog();
    if (mc && typeof mc.modelFamily === 'function') return mc.modelFamily(label);
    return String(label || '').replace(/\s*(?:\((?:none|minimal|low|medium|high|xhigh|max|auto|default|thinking|non-thinking|standard|extended)\)|\s+(?:none|minimal|low|medium|high|xhigh|max))\s*$/i, '').trim();
  }
  function familyKey(label) { return familyName(label).toLowerCase().replace(/[^a-z0-9]/g, ''); }

  function summarize(source, days, model, now, catalog) {
    var expMod = getExportModule();
    if (expMod && typeof expMod.summarizeUsage === 'function') {
      return expMod.summarizeUsage(source, { days: days, model: model, now: now, catalog: catalog || catalogModels, verifiedAccountHash: verifiedAccountHash }).buckets;
    }
    var groups = modelOptions(catalog || catalogModels, source), byId = {}, byName = {};
    groups.forEach(function (g) { g.ids.forEach(function (id) { byId[id] = g; }); g.models.forEach(function (name) { byName[name] = g; }); });
    var end = new Date(now || Date.now()); end.setHours(0, 0, 0, 0);
    var buckets = [];
    for (var i = days - 1; i >= 0; i--) {
      var date = new Date(end); date.setDate(date.getDate() - i);
      buckets.push({ date: dayKey(date.getTime()), input: 0, output: 0, cacheRead: 0, cacheWrite: 0, requests: 0, recordState: 'no_records', models: {}, modelBreakdown: {} });
    }
    var map = Object.fromEntries(buckets.map(function (b) { return [b.date, b]; }));
    Object.values(source).forEach(function (e) {
      var family = byId[e.modelId] || byName[e.model];
      if (model && ((model.startsWith('family:') || model.startsWith('unknown:')) ? family?.value !== model : model.startsWith('id:') ? e.modelId !== model.slice(3) : e.model !== model)) return;
      var b = map[dayKey(e.at)]; if (!b) return;
      ['input', 'output', 'cacheRead', 'cacheWrite'].forEach(function (k) { b[k] += count(e[k]); });
      var label = family?.label || familyName(e.model);
      var evTotal = e.input + e.output + e.cacheRead + e.cacheWrite;
      b.requests++; b.recordState = 'has_usage';
      b.models[label] = (b.models[label] || 0) + evTotal;
      if (!b.modelBreakdown[label]) b.modelBreakdown[label] = { familyId: family?.familyId || ('family:' + familyKey(label)), displayName: label, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, requests: 0 };
      b.modelBreakdown[label].input += count(e.input);
      b.modelBreakdown[label].output += count(e.output);
      b.modelBreakdown[label].cacheRead += count(e.cacheRead);
      b.modelBreakdown[label].cacheWrite += count(e.cacheWrite);
      b.modelBreakdown[label].total += evTotal;
      b.modelBreakdown[label].requests += 1;
    });
    buckets.forEach(function (b) { b.total = b.input + b.output + b.cacheRead + b.cacheWrite; });
    return buckets;
  }

  function modelOptions(catalog, source) {
    var mc = getModelCatalog();
    if (mc && typeof mc.buildUsageModelOptions === 'function') {
      return mc.buildUsageModelOptions(catalog, source);
    }
    var choices = [], byKey = new Map(), byId = new Map();
    (catalog || []).forEach(function (m) {
      var id = m.modelOrAlias?.model, name = familyName(m.label || id);
      if (!id || /^orchestrator\b/i.test(name)) return;
      var key = familyKey(name), group = byKey.get(key);
      if (!group) { group = { value: 'family:' + key, label: name, ids: [], models: [], historical: false }; choices.push(group); byKey.set(key, group); }
      if (!group.ids.includes(id)) group.ids.push(id);
      byId.set(id, group);
    });
    Object.values(source).forEach(function (e) {
      var group = byId.get(e.modelId) || byKey.get(familyKey(e.model));
      if (!group) { var key = familyKey(e.model); group = { value: 'family:' + key, label: familyName(e.model), ids: [], models: [], historical: true }; choices.push(group); byKey.set(key, group); }
      if (e.modelId && !group.ids.includes(e.modelId)) group.ids.push(e.modelId);
      if (!group.models.includes(e.model)) group.models.push(e.model);
    });
    return choices;
  }

  async function rpc(name, data, signal) {
    var response = await fetch('/exa.language_server_pb.LanguageServerService/' + name, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'connect-protocol-version': '1', 'x-codeium-csrf-token': window.__APP_CONFIG__?.csrfToken || window.__AG_CSRF__ || '' },
      body: JSON.stringify(data), signal: signal
    });
    if (!response.ok) throw Error(name + ': HTTP ' + response.status);
    return response.json();
  }
  async function readSummarySnapshot(signal) {
    var payload = new TextEncoder().encode(JSON.stringify({ backend: 1 }));
    var body = new Uint8Array(5 + payload.length); new DataView(body.buffer).setUint32(1, payload.length); body.set(payload, 5);
    var response = await fetch('/exa.language_server_pb.LanguageServerService/JetboxSubscribeToSummaries', {
      method: 'POST', headers: { 'Content-Type': 'application/connect+json', 'connect-protocol-version': '1', 'x-codeium-csrf-token': window.__APP_CONFIG__?.csrfToken || window.__AG_CSRF__ || '' }, body: body, signal: signal
    });
    if (!response.ok || !response.body) throw Error('History index unavailable');
    var reader = response.body.getReader(), bytes = new Uint8Array();
    try {
      for (;;) {
        var chunk = await reader.read(); if (chunk.done) throw Error('History snapshot missing');
        var next = new Uint8Array(bytes.length + chunk.value.length); next.set(bytes); next.set(chunk.value, bytes.length); bytes = next;
        while (bytes.length >= 5) {
          var length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1);
          if (length > 16 * 1024 * 1024) throw Error('History frame too large');
          if (bytes.length < length + 5) break;
          var flags = bytes[0], data = bytes.slice(5, 5 + length); bytes = bytes.slice(5 + length);
          if (flags === 2) {
            var trailer = null;
            try { trailer = JSON.parse(new TextDecoder().decode(data)); } catch (_) {}
            if (trailer && trailer.error) throw Error(typeof trailer.error === 'string' ? trailer.error : (trailer.error.message || 'History stream error'));
            throw Error('History stream ended before snapshot');
          }
          if (flags !== 0) throw Error('Unsupported history frame');
          var value = JSON.parse(new TextDecoder().decode(data));
          if (value && typeof value === 'object') {
            if (value.error) throw Error(typeof value.error === 'string' ? value.error : (value.error.message || 'History stream error'));
            if ('updates' in value || !('error' in value)) return value.updates || {};
          }
        }
      }
    } finally { await reader.cancel().catch(function () {}); }
  }

  function refresh(opts) {
    opts = opts || {};
    if (activeRefresh) return activeRefresh;
    activeRefresh = (async function () {
      var controller = new AbortController(), timer = setTimeout(function () { controller.abort(); }, 60000);
      var incomplete = false;
      var force = !!opts.force;
      try {
        await ensureRepositoryReady();
        catalogModels = []; catalogError = false;
        try {
          var user = await rpc('GetUserStatus', {}, controller.signal);
          catalogModels = user.userStatus?.cascadeModelConfigData?.clientModelConfigs || [];
          if (!catalogModels.length) catalogError = true;
        } catch (_) { catalogError = true; }
        notify();
        var summaries = Object.entries(await readSummarySnapshot(controller.signal));
        // Only request usage metadata: includeMessages is deliberately false.
        // 120 recent local conversations per refresh, with incremental cursors & bounded pagination.
        summaries.sort(function (a, b) { return timestamp(b[1].lastModifiedTime) - timestamp(a[1].lastModifiedTime); });
        if (summaries.length > 120) incomplete = true;
        var cursorUpdates = [];
        var cutoffMs = Date.now() - 90 * 86400000;

        for (var entry of summaries.slice(0, 120)) {
          var cascadeId = entry[0];
          var modified = timestamp(entry[1].lastModifiedTime);
          if (Number.isFinite(modified) && modified < cutoffMs) continue;

          var prevCursor = cursors[cascadeId];
          if (!force && prevCursor && prevCursor.completed && Number.isFinite(modified) && modified <= prevCursor.lastModifiedMs) {
            continue;
          }

          var stepStart = force ? 0 : Math.max(0, (prevCursor ? prevCursor.stepCursor : 0) - 2);
          var metaStart = force ? 0 : Math.max(0, (prevCursor ? prevCursor.cursor : 0) - 2);
          var offset = metaStart;
          var stepOffset = stepStart;
          var convErrored = false;
          var convIncomplete = false;
          var convErrorMsg = '';
          // Some histories omit generation.createdAt. Join only the generated
          // steps' timestamp metadata; never use conversation modified time.
          var stepTimeMap = {};
          var prefixFetched = stepStart === 0;
          try {
            for (var stepPage = 0; stepPage < 20; stepPage++) {
              var stepResult = await rpc('GetCascadeTrajectorySteps', { cascadeId: cascadeId, stepOffset: stepOffset, verbosity: 'CLIENT_TRAJECTORY_VERBOSITY_PROD_UI', trajectoryVerbosity: 'CLIENT_TRAJECTORY_VERBOSITY_PROD_UI' }, controller.signal);
              var stepBatch = stepResult.steps || [];
              if (!stepBatch.length) break;
              stepBatch.forEach(function (s, idx) {
                var m = s?.metadata;
                stepTimeMap[stepOffset + idx] = timestamp(m?.startedAt || m?.createdAt || m?.finishedGeneratingAt || m?.completedAt);
              });
              stepOffset += stepBatch.length;
              if (stepPage === 19) { incomplete = true; convIncomplete = true; }
            }
            for (var page = 0; page < 20; page++) {
              var result = await rpc('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: cascadeId, generatorMetadataOffset: offset, includeMessages: false }, controller.signal);
              var generations = result.generatorMetadata || [];
              if (!generations.length) break;
              if (!prefixFetched) {
                var needsEarlyStep = generations.some(function (gm) {
                  return Array.isArray(gm?.stepIndices) && gm.stepIndices.some(function (si) { return si < stepStart && !Number.isFinite(stepTimeMap[si]); });
                });
                if (needsEarlyStep) {
                  prefixFetched = true;
                  var preOff = 0;
                  while (preOff < stepStart) {
                    var preRes = await rpc('GetCascadeTrajectorySteps', { cascadeId: cascadeId, stepOffset: preOff, verbosity: 'CLIENT_TRAJECTORY_VERBOSITY_PROD_UI', trajectoryVerbosity: 'CLIENT_TRAJECTORY_VERBOSITY_PROD_UI' }, controller.signal);
                    var preBatch = preRes.steps || [];
                    if (!preBatch.length) break;
                    preBatch.forEach(function (s, idx) {
                      var m = s?.metadata;
                      stepTimeMap[preOff + idx] = timestamp(m?.startedAt || m?.createdAt || m?.finishedGeneratingAt || m?.completedAt);
                    });
                    preOff += preBatch.length;
                  }
                }
              }
              ingest(cascadeId, generations, offset, stepTimeMap, 0, { accountScope: 'device_cross_account', accountId: null });
              offset += generations.length;
              if (page === 19) { incomplete = true; convIncomplete = true; }
            }
          } catch (convErr) {
            convErrored = true;
            incomplete = true;
            diagnostics.fetchFailureCount += 1;
            convErrorMsg = String((convErr && convErr.message) || convErr || 'fetch_error');
          }

          var curRec = {
            cascadeId: String(cascadeId),
            cursor: offset,
            stepCursor: stepOffset,
            lastModifiedMs: Number.isFinite(modified) ? modified : 0,
            lastReadAtMs: Date.now(),
            completed: !convIncomplete && !convErrored,
            lastError: convErrorMsg
          };
          cursors[cascadeId] = curRec;
          cursorUpdates.push(curRec);
        }

        if (repo && cursorUpdates.length) {
          await repo.upsertBatch({
            events: [],
            cursors: cursorUpdates,
            metaPatch: buildMetaPatch()
          }).catch(function () {});
        }
        loadError = incomplete ? 'partial' : '';
        lastRefresh = Date.now();
      } catch (_) {
        diagnostics.fetchFailureCount += 1;
        loadError = 'fetch';
      } finally {
        clearTimeout(timer);
        activeRefresh = null;
        recomputeUnknownCount();
        notify();
      }
    })();
    notify(); return activeRefresh;
  }

  function getProvenanceSnapshot(days, model) {
    var expMod = getExportModule();
    var completeness = loadError === 'fetch' ? 'error' : (loadError === 'partial' ? 'partial' : (Object.keys(events).length ? 'complete' : 'empty'));
    if (expMod && typeof expMod.summarizeUsage === 'function') {
      var res = expMod.summarizeUsage(events, {
        days: days || 7,
        model: model || '',
        catalog: catalogModels,
        lastUpdatedAt: lastRefresh,
        completeness: completeness,
        diagnostics: Object.assign({}, diagnostics),
        verifiedAccountHash: verifiedAccountHash
      });
      return Object.assign({}, res.provenance, { driver: repo ? repo.driverName : 'localStorage' });
    }
    var buckets = summarize(events, days || 7, model || '');
    return {
      accountScope: 'device_cross_account',
      accountId: null,
      coverageStart: buckets.length ? buckets[0].date : null,
      coverageEnd: buckets.length ? buckets[buckets.length - 1].date : null,
      lastUpdatedAt: lastRefresh,
      completeness: completeness,
      driver: repo ? repo.driverName : 'localStorage'
    };
  }

  async function runExport(kind, days, model) {
    var expMod = getExportModule();
    var opts = {
      days: days || 7,
      model: model || '',
      catalog: catalogModels,
      lastUpdatedAt: lastRefresh,
      completeness: loadError === 'fetch' ? 'error' : (loadError === 'partial' ? 'partial' : (Object.keys(events).length ? 'complete' : 'empty')),
      diagnostics: Object.assign({}, diagnostics),
      verifiedAccountHash: verifiedAccountHash
    };
    var stamp = dayKey(Date.now());
    if (kind === 'csv') {
      var csv = expMod ? expMod.buildUsageExportCsv(events, opts) : '';
      var csvRes = expMod ? await expMod.downloadUsageExport(csv, 'agy-usage-' + stamp + '.csv', 'text/csv;charset=utf-8') : { ok: false };
      exportFeedback = csvRes.ok ? t('CSV exported (' + csvRes.method + ')', '已匯出 CSV（' + csvRes.method + '）') : t('CSV export unavailable', 'CSV 匯出失敗');
      notify();
      return { ok: !!csvRes.ok, format: 'csv', content: csv, delivery: csvRes };
    }
    var jsonObj = expMod ? expMod.buildUsageExportJson(events, opts) : { format: 'agy-usage-analytics-export', schemaVersion: 2, events: Object.values(events) };
    var jsonStr = JSON.stringify(jsonObj, null, 2);
    var jsonRes = expMod ? await expMod.downloadUsageExport(jsonStr, 'agy-usage-' + stamp + '.json', 'application/json;charset=utf-8') : { ok: false };
    exportFeedback = jsonRes.ok ? t('JSON exported (' + jsonRes.method + ')', '已匯出 JSON（' + jsonRes.method + '）') : t('JSON export unavailable', 'JSON 匯出失敗');
    notify();
    return { ok: !!jsonRes.ok, format: 'json', content: jsonStr, data: jsonObj, delivery: jsonRes };
  }

  function render(props) { return props.E.createElement(Panel, props); }
  function Panel(props) {
    var E = props.E, h = E.createElement;
    var rangeState = E.useState(7), days = rangeState[0], setDays = rangeState[1];
    var modelState = E.useState(''), model = modelState[0], setModel = modelState[1];
    var selectedState = E.useState(dayKey(Date.now())), selected = selectedState[0], setSelected = selectedState[1];
    var tick = E.useState(revision), update = tick[1];
    var langTick = E.useState(0), bumpLang = langTick[1];
    var modelLabelId = E.useId(), dateLabelId = E.useId();
    E.useEffect(function () {
      listeners.add(update);
      ensureRepositoryReady();
      var onLang = function () { bumpLang(function (v) { return v + 1; }); };
      if (typeof window.addEventListener === 'function') window.addEventListener('ag-i18n-change', onLang);
      return function () {
        listeners.delete(update);
        if (typeof window.removeEventListener === 'function') window.removeEventListener('ag-i18n-change', onLang);
      };
    }, []);
    E.useEffect(function () { if (props.active) refresh(); }, [props.active]);
    var buckets = summarize(events, days, model), total = buckets.reduce(function (sum, b) { return sum + b.total; }, 0);
    var requestCount = buckets.reduce(function (sum, b) { return sum + b.requests; }, 0);
    var detail = buckets.find(function (b) { return b.date === selected; }) || buckets[buckets.length - 1];
    var maximum = Math.max(1, ...buckets.map(function (b) { return b.total; }));
    var nf = new Intl.NumberFormat(), compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
    var choices = [{ value: '', label: t('All models', '全部模型') }].concat(modelOptions(catalogModels, events));
    var modelChoice = choices.find(function (o) { return o.value === model; }) || choices[0];
    var prov = getProvenanceSnapshot(days, model);
    var suiMod = getSettingsUIModule();
    var sui = suiMod ? suiMod.createSettingsUI({ E: E, IV: props.Select || props.IV, lJ: props.lJ, bV: props.bV, $U: props.$U, aV: props.aV, dV: props.dV, rx: props.rx }) : null;
    var StatusBadge = sui ? sui.StatusBadge : null;

    var scopeLabel = prov.accountScope === 'verified_account' && prov.accountId
      ? t('Verified account', '已驗證帳戶') + ' (' + prov.accountId.slice(0, 8) + ')'
      : t('This device (cross-account)', '此裝置跨帳戶');
    var completenessTone = prov.completeness === 'error' ? 'red' : (prov.completeness === 'partial' ? 'orange' : (prov.completeness === 'complete' ? 'green' : 'neutral'));
    var completenessLabel = prov.completeness === 'error' ? t('Error', '錯誤') : (prov.completeness === 'partial' ? t('Partial', '部分') : (prov.completeness === 'complete' ? t('Complete', '完整') : t('No records', '無記錄')));
    var updatedLabel = prov.lastUpdatedAt ? new Date(prov.lastUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : t('Pending', '待更新');

    var buttonStyle = { minHeight: '34px', padding: '4px 10px', borderRadius: '6px', border: 'none', cursor: 'pointer', background: 'transparent', color: 'inherit', fontSize: '12px' };
    var exportBtnStyle = { minHeight: '44px', padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--border)', cursor: 'pointer', background: 'var(--secondary)', color: 'var(--foreground)', fontSize: '12px', fontWeight: 500 };
    var small = { fontSize: '12px', color: 'var(--muted-foreground)', lineHeight: 1.6 };
    var stat = function (label, value) { return h('div', { style: { minWidth: 0 } }, h('div', { style: { ...small, fontSize: '11px' } }, label), h('div', { style: { fontSize: '18px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' } }, value)); };
    return h('section', { 'data-testid': 'agy-usage-analytics', 'data-no-i18n': '1', style: { border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--card, var(--background))', padding: '12px', marginBottom: '12px', color: 'var(--foreground)', minWidth: 0, maxWidth: '100%', overflow: 'hidden', boxSizing: 'border-box' } },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: '12px', minWidth: 0 } },
        h('div', { style: { minWidth: 0 } }, h('h3', { style: { margin: '0 0 2px', fontSize: '14px', fontWeight: 600 } }, t('Usage analytics', '用量分析')), h('p', { style: { ...small, margin: 0 } }, t('Daily tokens recorded on this device', '此裝置記錄的每日 Token 用量'))),
        h('button', { type: 'button', style: buttonStyle, onClick: function () { refresh(); }, disabled: !!activeRefresh, 'data-testid': 'agy-usage-refresh' }, activeRefresh ? t('Loading…', '載入中…') : t('Refresh', '重新整理'))),
      h('div', { 'data-testid': 'agy-usage-provenance', style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginTop: '8px', padding: '6px 8px', borderRadius: '6px', background: 'var(--secondary)', fontSize: '11px', color: 'var(--foreground)', minWidth: 0, maxWidth: '100%' } },
        h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, scopeLabel + ' · ' + (prov.coverageStart || '') + '..' + (prov.coverageEnd || '') + ' · ' + updatedLabel),
        StatusBadge
          ? h(StatusBadge, { text: completenessLabel, tone: completenessTone, 'data-testid': 'agy-usage-provenance-badge' })
          : h('span', { 'data-testid': 'agy-usage-provenance-badge', style: { padding: '1px 6px', borderRadius: '9999px', border: '1px solid var(--border)', fontSize: '11px', flexShrink: 0 } }, completenessLabel)),
      h('div', { style: { display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', margin: '10px 0' } },
        h('div', { role: 'group', 'aria-label': t('Date range', '日期範圍'), style: { display: 'flex', background: 'var(--secondary)', borderRadius: '10px', padding: '3px' } }, [7, 30].map(function (n) {
          return h('button', { key: n, type: 'button', 'aria-pressed': days === n, 'data-testid': 'agy-usage-range-' + n, onClick: function () { setDays(n); }, style: { ...buttonStyle, background: days === n ? 'var(--background)' : 'transparent', boxShadow: days === n ? '0 1px 4px #0002' : 'none' } }, n + t(' days', ' 天'));
        })),
        h('div', { style: { ...small, display: 'flex', gap: '8px', alignItems: 'center', maxWidth: '100%', minWidth: 0 } }, h('span', { id: modelLabelId }, t('Model', '模型')), h('div', { 'data-testid': 'agy-usage-model', style: { width: '180px', maxWidth: '55vw', minWidth: 0 } }, props.Select ? h(props.Select, { value: modelChoice.label, options: choices, displayResolver: function (o) { return o.label; }, onSelect: function (o) { setModel(o.value); }, ariaLabelledBy: modelLabelId, nativeOnMobile: false, scrollable: true, triggerClassName: 'text-xs min-h-[34px] max-w-full w-full', resolveOptionToDescription: function (o) {
          if (!o.value) return t('All recorded models', '所有已記錄模型');
          if (/^Orchestrator\b/i.test(o.label)) return t('Usage is recorded under the actual planner and executor models', '用量記錄在實際規劃與執行模型');
          var rows = summarize(events, days, o.value), n = rows.reduce(function (s, b) { return s + b.requests; }, 0), tokens = rows.reduce(function (s, b) { return s + b.total; }, 0);
          return n ? nf.format(tokens) + ' tokens · ' + nf.format(n) + t(' calls', ' 次') : t('No usage recorded in this period', '此區間無用量紀錄');
        } }) : h('span', { role: 'status' }, t('Loading selector…', '載入選單…'))))),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: '12px', marginBottom: '16px' } }, stat(t('Recorded tokens', '已記錄 Token'), compact.format(total)), stat(t('Model calls', '模型呼叫'), nf.format(requestCount)), stat(t('Daily average', '每日平均'), compact.format(Math.round(total / days)))),
      h('div', { style: { ...small, display: 'flex', justifyContent: 'space-between' } }, h('span', null, buckets[0].date + ' — ' + buckets[buckets.length - 1].date), h('span', null, requestCount ? compact.format(maximum) + ' tokens' : t('No records yet', '尚無記錄'))),
      h('div', { role: 'group', 'aria-label': t('Daily token chart. Select a day for details.', '每日 Token 圖，點選日期檢視明細'), 'data-testid': 'agy-usage-chart', style: { display: 'flex', alignItems: 'stretch', gap: days === 30 ? '1px' : '6px', height: '104px', borderBottom: '1px solid var(--border)', marginTop: '6px', backgroundImage: 'repeating-linear-gradient(to top,transparent 0,transparent 25px,var(--border) 26px)' } }, buckets.map(function (b, index) {
        return h('button', { key: b.date, type: 'button', 'data-date': b.date, 'data-testid': 'agy-usage-day', 'aria-pressed': b.date === detail.date, 'aria-label': b.date + ': ' + (b.requests ? nf.format(b.total) + ' tokens' : t('No recorded data', '無記錄')), title: b.date + ': ' + (b.requests ? nf.format(b.total) + ' tokens' : t('No recorded data', '無記錄')), onClick: function () { setSelected(b.date); }, onKeyDown: function (e) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); var next = Math.max(0, Math.min(buckets.length - 1, index + (e.key === 'ArrowLeft' ? -1 : 1))); setSelected(buckets[next].date); e.currentTarget.parentNode.children[next].focus(); } }, style: { flex: '1 1 0', minWidth: 0, display: 'flex', alignItems: 'end', justifyContent: 'center', border: 'none', borderRadius: '5px 5px 0 0', padding: '0 1px', background: b.date === detail.date ? 'rgba(128, 128, 128, 0.12)' : 'transparent', cursor: 'pointer' } },
          h('span', { style: { width: '100%', maxWidth: '44px', height: b.requests ? Math.max(2, b.total / maximum * 98) + 'px' : '2px', display: 'flex', flexDirection: 'column-reverse', borderRadius: '4px 4px 0 0', overflow: 'hidden', background: 'var(--muted-foreground)' } }, ['input', 'output', 'cacheRead', 'cacheWrite'].map(function (k, i) { return b.total ? h('span', { key: k, style: { height: b[k] / b.total * 100 + '%', background: colors[i] } }) : null; })));
      })),
      h('div', { style: { ...small, display: 'flex', justifyContent: 'space-between', margin: '4px 0 8px' } }, h('span', null, buckets[0].date.slice(5)), h('span', null, t('Tap a day for details', '點選日期查看明細')), h('span', null, buckets[buckets.length - 1].date.slice(5))),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '12px', ...small } }, [t('Input', '輸入'), t('Output', '輸出'), t('Cache read', '快取讀取'), t('Cache write', '快取寫入')].map(function (label, i) { return h('span', { key: label }, h('span', { 'aria-hidden': true, style: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '2px', background: colors[i], marginRight: '5px' } }), label); })),
      h('div', { 'data-testid': 'agy-usage-day-detail', 'aria-live': 'polite', style: { marginTop: '8px', padding: '10px', borderRadius: '10px', border: '1px solid var(--border)', background: 'var(--secondary)' } },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontWeight: 600, marginBottom: '6px' } }, h('div', { 'data-testid': 'agy-usage-date', style: { width: '140px', maxWidth: '55%', minWidth: 0 } }, h('span', { id: dateLabelId, className: 'sr-only' }, t('Selected date', '選擇日期')), props.Select ? h(props.Select, { value: detail.date, options: buckets.map(function (b) { return b.date; }), displayResolver: function (date) { return date; }, onSelect: setSelected, ariaLabelledBy: dateLabelId, nativeOnMobile: false, scrollable: true, triggerClassName: 'text-xs min-h-[34px] max-w-full w-full' }) : detail.date), h('span', { 'data-testid': 'agy-usage-day-total', title: formatTokenAmount(detail.total, false), 'aria-label': formatTokenAmount(detail.total, false) }, detail.requests ? formatTokenAmount(detail.total, true) : t('No recorded data', '無用量記錄'))),
        detail.requests ? h('div', null,
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: '6px', fontSize: '12px', fontVariantNumeric: 'tabular-nums' } }, [t('Input', '輸入'), t('Output', '輸出'), t('Cache read', '快取讀取'), t('Cache write', '快取寫入')].map(function (label, i) { return h('div', { key: label }, label + ': ' + nf.format(detail[['input', 'output', 'cacheRead', 'cacheWrite'][i]])); })),
          h('div', { style: { ...small, marginTop: '6px' } }, nf.format(detail.requests) + t(' model calls', ' 次模型呼叫')),
          Object.entries(detail.models).map(function (pair) { return h('div', { key: pair[0], style: { display: 'flex', justifyContent: 'space-between', gap: '10px', fontSize: '12px', marginTop: '6px', overflowWrap: 'anywhere' } }, h('span', null, pair[0]), h('span', { 'data-testid': 'agy-usage-model-total', title: formatTokenAmount(pair[1], true), style: { flexShrink: 0 } }, formatTokenAmount(pair[1], false))); })) : h('p', { 'data-testid': 'agy-usage-no-records-note', style: { ...small, color: 'var(--foreground)', margin: 0 } }, t('No usage records for this day; not confirmed zero.', '本日無用量記錄，不代表消耗為零。'))),
      h('div', { 'data-testid': 'agy-usage-export-bar', style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginTop: '8px', minWidth: 0 } },
        h('button', { type: 'button', 'data-testid': 'agy-usage-export-csv', style: exportBtnStyle, onClick: function () { runExport('csv', days, model); } }, t('Export CSV', '匯出 CSV')),
        h('button', { type: 'button', 'data-testid': 'agy-usage-export-json', style: exportBtnStyle, onClick: function () { runExport('json', days, model); } }, t('Export JSON', '匯出 JSON')),
        exportFeedback ? h('span', { 'data-testid': 'agy-usage-export-status', role: 'status', style: { ...small, fontSize: '11px' } }, exportFeedback) : null),
      h('details', { 'data-testid': 'agy-usage-diagnostics', style: { ...small, marginTop: '6px' } },
        h('summary', { style: { cursor: 'pointer', minHeight: '28px', lineHeight: '28px' } }, t('Local records · device timezone · diagnostics', '本機紀錄 · 裝置時區 · 診斷計數')),
        h('p', { style: { margin: '4px 0' } }, t('Local records from accounts used on this device, not official billing or remaining quota. Total = input + output + cache; thinking is included in output. Dates use device timezone.', '僅涵蓋此裝置已取得的紀錄（跨帳戶），不等於官方帳單或剩餘額度。總計＝輸入＋輸出＋快取，思考包含於輸出；日期依裝置時區。')),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: '4px', fontSize: '11px', fontVariantNumeric: 'tabular-nums', marginTop: '4px' } },
          h('div', null, t('Missing timestamp: ', '缺時間戳：') + diagnostics.missingTimestampCount),
          h('div', null, t('Missing usage: ', '缺用量欄位：') + diagnostics.missingUsageCount),
          h('div', null, t('Unknown models: ', '未知模型：') + diagnostics.unknownModelCount),
          h('div', null, t('Fetch failures: ', '讀取失敗：') + diagnostics.fetchFailureCount),
          h('div', null, t('Indexed events: ', '已索引事件：') + Object.keys(events).length),
          h('div', null, t('Index driver: ', '索引驅動：') + (repo ? repo.driverName : 'localStorage')))),
      h('div', { role: storageError || loadError || catalogError ? 'status' : undefined, style: { ...small, marginTop: '6px' }, 'data-testid': 'agy-usage-status' }, storageError ? t('Local storage unavailable; new data may not survive restart.', '本機儲存失敗，新資料可能無法在重啟後保留。') : loadError ? t('History refresh incomplete. Showing saved metadata only; refresh to retry.', '歷史讀取未完成，目前顯示已保存紀錄，可重新整理重試。') : catalogError ? t('Available model list unavailable; showing historical models.', '暫時無法取得完整模型清單，目前顯示歷史模型。') : lastRefresh ? t('Last refreshed: ', '最近更新：') + new Date(lastRefresh).toLocaleTimeString() : t('Reading local history…', '正在讀取本機歷史…')));
  }
  window.__agyUsageAnalytics = {
    render: render,
    ingest: ingest,
    summarize: summarize,
    normalize: normalize,
    formatTokenAmount: formatTokenAmount,
    modelOptions: modelOptions,
    refresh: refresh,
    exportCsv: function (days, model) { return runExport('csv', days, model); },
    exportJson: function (days, model) { return runExport('json', days, model); },
    getDiagnostics: function () { return Object.assign({}, diagnostics); },
    getProvenance: function (days, model) { return getProvenanceSnapshot(days, model); },
    getRepository: function () { return repo; },
    ensureRepositoryReady: ensureRepositoryReady,
    reload: hydrateFromRepository,
    hydrateFromRepository: hydrateFromRepository,
    setVerifiedAccountHash: function (h) { verifiedAccountHash = typeof h === 'string' && /^[a-f0-9]{16,64}$/i.test(h) ? h.toLowerCase() : null; notify(); },
    snapshot: function () {
      return {
        version: 1,
        schemaVersion: 2,
        events: { ...events },
        cursors: { ...cursors },
        diagnostics: { ...diagnostics },
        provenance: getProvenanceSnapshot(7, ''),
        availableModels: catalogModels.map(function (m) { return { label: m.label, modelOrAlias: m.modelOrAlias }; })
      };
    }
  };
}
__agyInitUsageAnalytics();
