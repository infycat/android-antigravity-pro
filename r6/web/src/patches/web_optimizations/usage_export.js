/**
 * patches/web_optimizations/usage_export.js
 *
 * Parity-verified daily/model/token-breakdown aggregation and
 * secret-free timezone-aware CSV/JSON export for Usage Analytics.
 *
 * Exports window.__agyUsageExport and module.exports.
 */
function __agyInitUsageExport() {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});

  function getCatalog() {
    if (root.__agyModelCatalog) return root.__agyModelCatalog;
    if (typeof require === 'function') {
      try { return require('./model_catalog.js'); } catch (_) {}
    }
    return null;
  }

  function safeInt(v) {
    var n = Number(v);
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  }

  function dayKey(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function stripEffortFallback(label) {
    return String(label || '')
      .replace(/\s*(?:\((?:none|minimal|low|medium|high|xhigh|extra\s*high|max|auto|default|thinking|non-thinking|standard|extended)\)|\s+(?:none|minimal|low|medium|high|xhigh|max))\s*$/i, '')
      .trim();
  }

  function familyKeyFallback(label) {
    return stripEffortFallback(label).toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function isValidAnonHash(val) {
    return typeof val === 'string' && /^[a-f0-9]{16,64}$/i.test(val);
  }

  function scrubSensitiveText(str) {
    var s = String(str === undefined || str === null ? '' : str);
    s = s.replace(/1\/\/[A-Za-z0-9._~+\/-]{16,}/g, '[REDACTED_TOKEN]');
    s = s.replace(/ya29\.[A-Za-z0-9._-]{16,}/g, '[REDACTED_TOKEN]');
    s = s.replace(/eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[REDACTED_JWT]');
    s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]');
    return s;
  }

  function buildCatalogLookup(catalog, eventsList) {
    var mc = getCatalog();
    if (mc && typeof mc.buildUsageModelOptions === 'function') {
      var groups = mc.buildUsageModelOptions(catalog || [], eventsList);
      var byId = Object.create(null);
      var byName = Object.create(null);
      for (var i = 0; i < groups.length; i++) {
        var g = groups[i];
        for (var j = 0; j < g.ids.length; j++) byId[g.ids[j]] = g;
        for (var k = 0; k < g.models.length; k++) byName[g.models[k]] = g;
      }
      return { groups: groups, byId: byId, byName: byName, catalog: catalog || [] };
    }
    var byIdFb = Object.create(null);
    var byNameFb = Object.create(null);
    var byKeyFb = Object.create(null);
    var choicesFb = [];
    (catalog || []).forEach(function (m) {
      var id = m && m.modelOrAlias && m.modelOrAlias.model;
      var name = stripEffortFallback((m && m.label) || id);
      if (!id || /^orchestrator\b/i.test(name)) return;
      var key = familyKeyFallback(name);
      var grp = byKeyFb[key];
      if (!grp) {
        grp = { value: 'family:' + key, familyId: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: name, ids: [], models: [], isUnknown: false };
        choicesFb.push(grp);
        byKeyFb[key] = grp;
      }
      if (grp.ids.indexOf(id) < 0) grp.ids.push(id);
      byIdFb[id] = grp;
    });
    eventsList.forEach(function (e) {
      var rawId = String(e.rawModelId !== undefined ? e.rawModelId : (e.modelId || ''));
      var rawLabel = String(e.rawModelLabel !== undefined ? e.rawModelLabel : (e.model || rawId || 'Unknown'));
      var grp = (rawId && byIdFb[rawId]) || byKeyFb[familyKeyFallback(rawLabel)];
      if (!grp) {
        var key = familyKeyFallback(rawLabel);
        grp = { value: 'family:' + key, familyId: rawId ? ('unknown:' + rawId) : (key || 'unknown'), label: stripEffortFallback(rawLabel) || rawLabel, ids: [], models: [], isUnknown: !key };
        choicesFb.push(grp);
        byKeyFb[key] = grp;
      }
      if (rawId && grp.ids.indexOf(rawId) < 0) grp.ids.push(rawId);
      if (rawLabel && grp.models.indexOf(rawLabel) < 0) grp.models.push(rawLabel);
      if (rawLabel) byNameFb[rawLabel] = grp;
    });
    return { groups: choicesFb, byId: byIdFb, byName: byNameFb, catalog: catalog || [] };
  }

  function normalizeEventShape(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var id = String(raw.eventId || raw.id || '').trim();
    var ts = Number(raw.timestamp !== undefined ? raw.timestamp : raw.at);
    if (!id || !Number.isFinite(ts)) return null;
    var rawModelId = scrubSensitiveText(raw.rawModelId !== undefined ? raw.rawModelId : (raw.modelId || ''));
    var rawModelLabel = scrubSensitiveText(raw.rawModelLabel !== undefined ? raw.rawModelLabel : (raw.model || rawModelId || 'Unknown'));
    var scope = raw.accountScope === 'verified_account' && isValidAnonHash(raw.accountId)
      ? 'verified_account'
      : 'device_cross_account';
    return {
      eventId: scrubSensitiveText(id),
      dedupTier: String(raw.dedupTier || (id.indexOf('message:') === 0 ? 'responseId' : (id.indexOf('execution:') === 0 ? 'executionId' : 'cascadeIndex'))),
      rawModelId: rawModelId,
      rawModelLabel: rawModelLabel,
      familyId: raw.familyId ? scrubSensitiveText(raw.familyId) : '',
      displayName: raw.displayName ? scrubSensitiveText(raw.displayName) : '',
      isUnknownModel: !!raw.isUnknownModel,
      timestamp: ts,
      timestampSource: String(raw.timestampSource || 'unknown'),
      inputTokens: safeInt(raw.inputTokens !== undefined ? raw.inputTokens : raw.input),
      outputTokens: safeInt(raw.outputTokens !== undefined ? raw.outputTokens : raw.output),
      cacheReadTokens: safeInt(raw.cacheReadTokens !== undefined ? raw.cacheReadTokens : raw.cacheRead),
      cacheWriteTokens: safeInt(raw.cacheWriteTokens !== undefined ? raw.cacheWriteTokens : raw.cacheWrite),
      accountScope: scope,
      accountId: scope === 'verified_account' ? String(raw.accountId).toLowerCase() : null
    };
  }

  function summarizeUsage(source, opts) {
    opts = opts || {};
    var days = Number.isInteger(opts.days) && opts.days > 0 ? opts.days : (Number(opts.days) > 0 ? Math.floor(Number(opts.days)) : 7);
    var model = String(opts.model || '');
    var now = Number.isFinite(opts.now) ? opts.now : Date.now();
    var rawList = Array.isArray(source)
      ? source
      : (source && typeof source === 'object' ? Object.values(source) : []);
    var events = [];
    for (var i = 0; i < rawList.length; i++) {
      var n = normalizeEventShape(rawList[i]);
      if (n) events.push(n);
    }

    var lookup = buildCatalogLookup(opts.catalog || [], events);
    var mc = getCatalog();

    var end = new Date(now);
    end.setHours(0, 0, 0, 0);
    var buckets = [];
    var map = Object.create(null);
    for (var di = days - 1; di >= 0; di--) {
      var d = new Date(end);
      d.setDate(d.getDate() - di);
      var dk = dayKey(d.getTime());
      var b = {
        date: dk,
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        total: 0,
        requests: 0,
        recordState: 'no_records',
        models: {},
        modelBreakdown: {}
      };
      buckets.push(b);
      map[dk] = b;
    }

    var byModelMap = Object.create(null);
    var matchedEvents = [];
    var earliestEventAt = null;
    var latestEventAt = null;

    for (var ei = 0; ei < events.length; ei++) {
      var ev = events[ei];
      var family = lookup.byId[ev.rawModelId] || lookup.byName[ev.rawModelLabel];
      if (model) {
        if (model.indexOf('family:') === 0 || model.indexOf('unknown:') === 0) {
          if (!family || family.value !== model) continue;
        } else if (model.indexOf('id:') === 0) {
          if (ev.rawModelId !== model.slice(3)) continue;
        } else {
          if (ev.rawModelLabel !== model) continue;
        }
      }

      var bkt = map[dayKey(ev.timestamp)];
      if (!bkt) continue;

      var label = (family && family.label) || ev.displayName || stripEffortFallback(ev.rawModelLabel) || ev.rawModelLabel || 'Unknown';
      var familyId = (family && family.familyId) || ev.familyId || '';
      var isUnknown = (family && !!family.isUnknown) || ev.isUnknownModel;
      if (!familyId && mc && typeof mc.resolveModel === 'function') {
        var resolved = mc.resolveModel({ id: ev.rawModelId, label: ev.rawModelLabel }, opts.catalog || undefined);
        familyId = resolved.familyId;
        isUnknown = !!resolved.isUnknown;
      }
      if (!familyId) {
        familyId = ev.rawModelId ? ('unknown:' + ev.rawModelId) : ('family:' + familyKeyFallback(label));
      }

      var evTotal = ev.inputTokens + ev.outputTokens + ev.cacheReadTokens + ev.cacheWriteTokens;
      bkt.input += ev.inputTokens;
      bkt.output += ev.outputTokens;
      bkt.cacheRead += ev.cacheReadTokens;
      bkt.cacheWrite += ev.cacheWriteTokens;
      bkt.requests += 1;
      bkt.recordState = 'has_usage';
      bkt.models[label] = (bkt.models[label] || 0) + evTotal;

      if (!bkt.modelBreakdown[label]) {
        bkt.modelBreakdown[label] = {
          familyId: familyId,
          displayName: label,
          rawModelIds: [],
          isUnknown: isUnknown,
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          total: 0,
          requests: 0,
          accountScopes: []
        };
      }
      var bd = bkt.modelBreakdown[label];
      bd.input += ev.inputTokens;
      bd.output += ev.outputTokens;
      bd.cacheRead += ev.cacheReadTokens;
      bd.cacheWrite += ev.cacheWriteTokens;
      bd.total += evTotal;
      bd.requests += 1;
      if (ev.rawModelId && bd.rawModelIds.indexOf(ev.rawModelId) < 0) bd.rawModelIds.push(ev.rawModelId);
      if (bd.accountScopes.indexOf(ev.accountScope) < 0) bd.accountScopes.push(ev.accountScope);

      if (!byModelMap[label]) {
        byModelMap[label] = {
          familyId: familyId,
          displayName: label,
          rawModelIds: [],
          isUnknown: isUnknown,
          requests: 0,
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          total: 0,
          accountScopes: []
        };
      }
      var mm = byModelMap[label];
      mm.requests += 1;
      mm.input += ev.inputTokens;
      mm.output += ev.outputTokens;
      mm.cacheRead += ev.cacheReadTokens;
      mm.cacheWrite += ev.cacheWriteTokens;
      mm.total += evTotal;
      if (ev.rawModelId && mm.rawModelIds.indexOf(ev.rawModelId) < 0) mm.rawModelIds.push(ev.rawModelId);
      if (mm.accountScopes.indexOf(ev.accountScope) < 0) mm.accountScopes.push(ev.accountScope);

      if (earliestEventAt === null || ev.timestamp < earliestEventAt) earliestEventAt = ev.timestamp;
      if (latestEventAt === null || ev.timestamp > latestEventAt) latestEventAt = ev.timestamp;
      matchedEvents.push(Object.assign({}, ev, {
        familyId: familyId,
        displayName: label,
        isUnknownModel: isUnknown,
        totalTokens: evTotal,
        date: bkt.date
      }));
    }

    var summary = {
      days: days,
      total: 0,
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      requests: 0,
      activeDays: 0,
      noRecordDays: 0
    };

    for (var bi = 0; bi < buckets.length; bi++) {
      var bk = buckets[bi];
      bk.total = bk.input + bk.output + bk.cacheRead + bk.cacheWrite;
      summary.input += bk.input;
      summary.output += bk.output;
      summary.cacheRead += bk.cacheRead;
      summary.cacheWrite += bk.cacheWrite;
      summary.total += bk.total;
      summary.requests += bk.requests;
      if (bk.requests > 0) summary.activeDays += 1;
      else summary.noRecordDays += 1;
    }

    var byModel = Object.values(byModelMap).sort(function (a, b) {
      return b.total - a.total || a.displayName.localeCompare(b.displayName);
    });

    // Verified-only account scope check: never guess or mix cross-account history into an active account claim.
    var accountScope = 'device_cross_account';
    var accountId = null;
    if (matchedEvents.length > 0 &&
        matchedEvents.every(function (e) { return e.accountScope === 'verified_account' && isValidAnonHash(e.accountId); })) {
      var uniqueHashes = {};
      matchedEvents.forEach(function (e) { uniqueHashes[e.accountId] = true; });
      var hashKeys = Object.keys(uniqueHashes);
      if (hashKeys.length === 1 && (!opts.verifiedAccountHash || opts.verifiedAccountHash === hashKeys[0])) {
        accountScope = 'verified_account';
        accountId = hashKeys[0];
      }
    }

    var completeness = opts.completeness;
    if (!completeness) {
      completeness = matchedEvents.length > 0 ? 'complete' : 'empty';
    }

    var provenance = {
      accountScope: accountScope,
      accountId: accountId,
      coverageStart: buckets.length ? buckets[0].date : null,
      coverageEnd: buckets.length ? buckets[buckets.length - 1].date : null,
      earliestEventAt: earliestEventAt,
      latestEventAt: latestEventAt,
      lastUpdatedAt: opts.lastUpdatedAt || null,
      completeness: completeness
    };

    return {
      buckets: buckets,
      byModel: byModel,
      summary: summary,
      provenance: provenance,
      diagnostics: opts.diagnostics ? Object.assign({}, opts.diagnostics) : null,
      events: matchedEvents
    };
  }

  function sanitizeEventForExport(ev) {
    return {
      schemaVersion: 2,
      eventId: scrubSensitiveText(ev.eventId),
      dedupTier: scrubSensitiveText(ev.dedupTier),
      familyId: scrubSensitiveText(ev.familyId),
      displayName: scrubSensitiveText(ev.displayName),
      rawModelId: scrubSensitiveText(ev.rawModelId),
      rawModelLabel: scrubSensitiveText(ev.rawModelLabel),
      isUnknownModel: !!ev.isUnknownModel,
      timestamp: ev.timestamp,
      date: ev.date || dayKey(ev.timestamp),
      timestampSource: scrubSensitiveText(ev.timestampSource),
      inputTokens: safeInt(ev.inputTokens),
      outputTokens: safeInt(ev.outputTokens),
      cacheReadTokens: safeInt(ev.cacheReadTokens),
      cacheWriteTokens: safeInt(ev.cacheWriteTokens),
      totalTokens: safeInt(ev.totalTokens !== undefined ? ev.totalTokens : (ev.inputTokens + ev.outputTokens + ev.cacheReadTokens + ev.cacheWriteTokens)),
      accountScope: ev.accountScope === 'verified_account' ? 'verified_account' : 'device_cross_account',
      accountId: ev.accountScope === 'verified_account' && isValidAnonHash(ev.accountId) ? ev.accountId : null
    };
  }

  function resolveTimezoneInfo(now) {
    var tz = 'UTC';
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch (_) {}
    var offsetMinutes = -new Date(now).getTimezoneOffset();
    return { timezone: tz, utcOffsetMinutes: offsetMinutes };
  }

  function buildUsageExportJson(events, opts) {
    opts = opts || {};
    var now = Number.isFinite(opts.now) ? opts.now : Date.now();
    var res = summarizeUsage(events, opts);
    var tz = resolveTimezoneInfo(now);
    return {
      format: 'agy-usage-analytics-export',
      schemaVersion: 2,
      exportedAt: new Date(now).toISOString(),
      timezone: tz.timezone,
      utcOffsetMinutes: tz.utcOffsetMinutes,
      aggregationRules: {
        totalFormula: 'input + output + cacheRead + cacheWrite',
        thinkingIncludedInOutput: true,
        calendarTimezone: 'device_local',
        noRecordsMeaning: 'no_recorded_events_not_confirmed_zero'
      },
      provenance: res.provenance,
      diagnostics: res.diagnostics,
      filters: {
        days: res.summary.days,
        model: String(opts.model || '')
      },
      summary: res.summary,
      daily: res.buckets.map(function (b) {
        return {
          date: b.date,
          recordState: b.recordState,
          requests: b.requests,
          input: b.input,
          output: b.output,
          cacheRead: b.cacheRead,
          cacheWrite: b.cacheWrite,
          total: b.total,
          models: b.models,
          modelBreakdown: b.modelBreakdown
        };
      }),
      byModel: res.byModel,
      events: res.events.map(sanitizeEventForExport)
    };
  }

  function neutralizeCsvCell(val) {
    var s = scrubSensitiveText(val === undefined || val === null ? '' : String(val));
    if (/^[=+\-@\t\r]/.test(s) || /^\s*[=+\-@]/.test(s)) {
      s = "'" + s;
    }
    if (/[",\r\n]/.test(s) || s.indexOf("'") === 0) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function buildUsageExportCsv(events, opts) {
    opts = opts || {};
    var now = Number.isFinite(opts.now) ? opts.now : Date.now();
    var res = summarizeUsage(events, opts);
    var tz = resolveTimezoneInfo(now);
    var cov = (res.provenance.coverageStart || '') + '..' + (res.provenance.coverageEnd || '');

    var lines = [
      '# format=agy-usage-analytics-export',
      '# schemaVersion=2',
      '# exportedAt=' + new Date(now).toISOString(),
      '# timezone=' + scrubSensitiveText(tz.timezone),
      '# utcOffsetMinutes=' + String(tz.utcOffsetMinutes),
      '# coverage=' + cov,
      '# accountScope=' + res.provenance.accountScope + (res.provenance.accountId ? (' (' + res.provenance.accountId.slice(0, 12) + ')') : ''),
      '# completeness=' + res.provenance.completeness,
      '# totalFormula=input+output+cacheRead+cacheWrite',
      '# thinkingIncludedInOutput=true',
      '# noRecordsMeaning=no_recorded_events_not_confirmed_zero',
      'date,family_id,model_label,raw_model_id,requests,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,total_tokens,account_scope,record_state'
    ];

    for (var i = 0; i < res.buckets.length; i++) {
      var b = res.buckets[i];
      if (b.requests === 0) {
        lines.push([
          b.date,
          '',
          '',
          '',
          0,
          0,
          0,
          0,
          0,
          0,
          res.provenance.accountScope,
          'no_records'
        ].map(neutralizeCsvCell).join(','));
        continue;
      }
      var breakdownEntries = Object.values(b.modelBreakdown).sort(function (a, c) {
        return c.total - a.total || a.displayName.localeCompare(c.displayName);
      });
      for (var j = 0; j < breakdownEntries.length; j++) {
        var m = breakdownEntries[j];
        var scope = m.accountScopes.length === 1 ? m.accountScopes[0] : 'device_cross_account';
        lines.push([
          b.date,
          m.familyId,
          m.displayName,
          m.rawModelIds.join('|'),
          m.requests,
          m.input,
          m.output,
          m.cacheRead,
          m.cacheWrite,
          m.total,
          scope,
          'has_usage'
        ].map(neutralizeCsvCell).join(','));
      }
    }
    return lines.join('\r\n') + '\r\n';
  }

  function utf8ToBase64(str) {
    var bytes = typeof TextEncoder === 'function'
      ? new TextEncoder().encode(String(str || ''))
      : null;
    if (bytes && typeof btoa === 'function') {
      var bin = '';
      var chunk = 0x8000;
      for (var i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(bin);
    }
    if (typeof Buffer === 'function') {
      return Buffer.from(String(str || ''), 'utf8').toString('base64');
    }
    return '';
  }

  async function downloadUsageExport(content, filename, mimeType) {
    var text = String(content || '');
    var name = String(filename || 'agy-usage-export.txt');
    var mime = String(mimeType || 'text/plain;charset=utf-8');

    try {
      var br = root.Android || root.AndroidBridge || null;
      var tk = typeof root.__AG_NATIVE_BRIDGE_TOKEN__ === 'string' ? root.__AG_NATIVE_BRIDGE_TOKEN__ : '';
      if (br && typeof br.saveBlob === 'function' && tk) {
        var b64 = utf8ToBase64(text);
        if (b64) {
          br.saveBlob(tk, b64, name, mime);
          return { ok: true, method: 'saveBlob', filename: name };
        }
      }
    } catch (_) {}

    try {
      if (typeof Blob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined' && document.body) {
        var blob = new Blob([text], { type: mime });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (_) {} }, 1000);
        return { ok: true, method: 'blobDownload', filename: name };
      }
    } catch (_) {}

    try {
      if (root.navigator && root.navigator.clipboard && typeof root.navigator.clipboard.writeText === 'function') {
        await root.navigator.clipboard.writeText(text);
        return { ok: true, method: 'clipboard', filename: name };
      }
    } catch (_) {}

    return { ok: false, method: 'none', filename: name };
  }

  var api = {
    summarizeUsage: summarizeUsage,
    buildUsageExportJson: buildUsageExportJson,
    buildUsageExportCsv: buildUsageExportCsv,
    neutralizeCsvCell: neutralizeCsvCell,
    sanitizeEventForExport: sanitizeEventForExport,
    scrubSensitiveText: scrubSensitiveText,
    downloadUsageExport: downloadUsageExport
  };

  root.__agyUsageExport = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
}
__agyInitUsageExport();
