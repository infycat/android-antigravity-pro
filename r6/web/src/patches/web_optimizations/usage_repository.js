/**
 * patches/web_optimizations/usage_repository.js
 *
 * Canonical UsageEvent v2 contract, incremental cursor repository,
 * storage drivers (NativeSqliteDriver, IndexedDbDriver, MemoryDriver),
 * and copy-first parity-verified migration from agy.usage.events.v1.
 *
 * Exports window.__agyUsageRepository and module.exports.
 */
function __agyInitUsageRepository() {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});
  var LEGACY_KEY = 'agy.usage.events.v1';
  var SCHEMA_VERSION = 2;
  var RETENTION_MS = 90 * 86400000;
  var IDB_NAME = 'agy_usage_index_v2';
  var IDB_VERSION = 2;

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

  function resolveModelInfo(rawId, rawLabel, catalog) {
    var mc = getCatalog();
    var id = String(rawId || '').trim();
    var label = String(rawLabel || '').trim();
    if (mc && typeof mc.resolveModel === 'function') {
      var res = mc.resolveModel({ id: id, label: label || id }, catalog || undefined);
      if (res) {
        return {
          familyId: String(res.familyId || (id ? 'unknown:' + id : 'unknown:Unknown')),
          displayName: String(res.displayName || label || id || 'Unknown'),
          isUnknownModel: !!res.isUnknown
        };
      }
    }
    var clean = stripEffortFallback(label || id || 'Unknown') || 'Unknown';
    var slug = clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return {
      familyId: slug ? slug : ('unknown:' + (id || label || 'Unknown')),
      displayName: clean,
      isUnknownModel: !id && !label
    };
  }

  function inferDedupTier(eventId, rawTier) {
    if (rawTier === 'responseId' || rawTier === 'executionId' || rawTier === 'cascadeIndex') return rawTier;
    var id = String(eventId || '');
    if (id.indexOf('message:') === 0) return 'responseId';
    if (id.indexOf('execution:') === 0) return 'executionId';
    return 'cascadeIndex';
  }

  function isValidAnonAccountHash(val) {
    return typeof val === 'string' && /^[a-f0-9]{16,64}$/i.test(val);
  }

  function toCanonicalEvent(raw, opts) {
    opts = opts || {};
    if (!raw || typeof raw !== 'object') return null;
    var eventId = String(raw.eventId || raw.id || '').trim();
    var ts = Number(raw.timestamp !== undefined ? raw.timestamp : raw.at);
    if (!eventId || !Number.isFinite(ts)) return null;

    var rawModelId = String(raw.rawModelId !== undefined ? raw.rawModelId : (raw.modelId || ''));
    var rawModelLabel = String(raw.rawModelLabel !== undefined ? raw.rawModelLabel : (raw.model || rawModelId || 'Unknown'));
    var resolved = resolveModelInfo(rawModelId, rawModelLabel, opts.catalog);

    var familyId = raw.familyId ? String(raw.familyId) : resolved.familyId;
    var displayName = raw.displayName ? String(raw.displayName) : resolved.displayName;
    var isUnknownModel = raw.isUnknownModel !== undefined ? !!raw.isUnknownModel : resolved.isUnknownModel;

    var accountScope = 'device_cross_account';
    var accountId = null;
    var candidateScope = raw.accountScope || opts.accountScope;
    var candidateAccountId = raw.accountId !== undefined ? raw.accountId : opts.accountId;
    if (candidateScope === 'verified_account' && isValidAnonAccountHash(candidateAccountId)) {
      accountScope = 'verified_account';
      accountId = String(candidateAccountId).toLowerCase();
    }

    var sourceIndex = safeInt(raw.sourceIndex);
    var sourceCursor = raw.sourceCursor !== undefined ? safeInt(raw.sourceCursor) : (raw.cascadeId ? sourceIndex + 1 : 0);

    return {
      schemaVersion: SCHEMA_VERSION,
      eventId: eventId,
      dedupTier: inferDedupTier(eventId, raw.dedupTier),
      responseId: String(raw.responseId || ''),
      executionId: String(raw.executionId || ''),
      cascadeId: String(raw.cascadeId || ''),
      sourceIndex: sourceIndex,
      rawModelId: rawModelId,
      rawModelLabel: rawModelLabel,
      familyId: familyId,
      displayName: displayName,
      isUnknownModel: isUnknownModel,
      timestamp: ts,
      timestampSource: String(raw.timestampSource || 'unknown'),
      inputTokens: safeInt(raw.inputTokens !== undefined ? raw.inputTokens : raw.input),
      outputTokens: safeInt(raw.outputTokens !== undefined ? raw.outputTokens : raw.output),
      cacheReadTokens: safeInt(raw.cacheReadTokens !== undefined ? raw.cacheReadTokens : raw.cacheRead),
      cacheWriteTokens: safeInt(raw.cacheWriteTokens !== undefined ? raw.cacheWriteTokens : raw.cacheWrite),
      sourceCursor: sourceCursor,
      accountScope: accountScope,
      accountId: accountId
    };
  }

  function toSnapshotEvent(ev) {
    var c = toCanonicalEvent(ev);
    if (!c) return null;
    return {
      id: c.eventId,
      at: c.timestamp,
      model: c.rawModelLabel,
      modelId: c.rawModelId,
      input: c.inputTokens,
      output: c.outputTokens,
      cacheRead: c.cacheReadTokens,
      cacheWrite: c.cacheWriteTokens,
      schemaVersion: c.schemaVersion,
      eventId: c.eventId,
      dedupTier: c.dedupTier,
      responseId: c.responseId,
      executionId: c.executionId,
      cascadeId: c.cascadeId,
      sourceIndex: c.sourceIndex,
      rawModelId: c.rawModelId,
      rawModelLabel: c.rawModelLabel,
      familyId: c.familyId,
      displayName: c.displayName,
      isUnknownModel: c.isUnknownModel,
      timestamp: c.timestamp,
      timestampSource: c.timestampSource,
      inputTokens: c.inputTokens,
      outputTokens: c.outputTokens,
      cacheReadTokens: c.cacheReadTokens,
      cacheWriteTokens: c.cacheWriteTokens,
      sourceCursor: c.sourceCursor,
      accountScope: c.accountScope,
      accountId: c.accountId
    };
  }

  function hashString(str) {
    var s = String(str || '');
    var h1 = 0x811c9dc5;
    var h2 = 0x01000193;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (ch + i) & 0xff;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8);
  }

  function computeParityDigest(eventsList) {
    var list = Array.isArray(eventsList)
      ? eventsList
      : (eventsList && typeof eventsList === 'object' ? Object.values(eventsList) : []);
    var digest = {
      eventCount: 0,
      totalInput: 0,
      totalOutput: 0,
      totalCacheRead: 0,
      totalCacheWrite: 0,
      grandTotal: 0,
      byDay: {},
      byModel: {}
    };
    for (var i = 0; i < list.length; i++) {
      var ev = toCanonicalEvent(list[i]);
      if (!ev) continue;
      var inp = ev.inputTokens;
      var out = ev.outputTokens;
      var cr = ev.cacheReadTokens;
      var cw = ev.cacheWriteTokens;
      var tot = inp + out + cr + cw;
      digest.eventCount += 1;
      digest.totalInput += inp;
      digest.totalOutput += out;
      digest.totalCacheRead += cr;
      digest.totalCacheWrite += cw;
      digest.grandTotal += tot;

      var dk = dayKey(ev.timestamp);
      if (!digest.byDay[dk]) digest.byDay[dk] = { eventCount: 0, count: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
      digest.byDay[dk].eventCount += 1;
      digest.byDay[dk].count += 1;
      digest.byDay[dk].input += inp;
      digest.byDay[dk].output += out;
      digest.byDay[dk].cacheRead += cr;
      digest.byDay[dk].cacheWrite += cw;
      digest.byDay[dk].total += tot;

      var mk = ev.familyId || ev.rawModelLabel || 'Unknown';
      if (!digest.byModel[mk]) digest.byModel[mk] = { eventCount: 0, count: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
      digest.byModel[mk].eventCount += 1;
      digest.byModel[mk].count += 1;
      digest.byModel[mk].input += inp;
      digest.byModel[mk].output += out;
      digest.byModel[mk].cacheRead += cr;
      digest.byModel[mk].cacheWrite += cw;
      digest.byModel[mk].total += tot;
    }
    return digest;
  }

  function digestsEqual(a, b) {
    if (!a || !b) return false;
    if (a.eventCount !== b.eventCount ||
        a.totalInput !== b.totalInput ||
        a.totalOutput !== b.totalOutput ||
        a.totalCacheRead !== b.totalCacheRead ||
        a.totalCacheWrite !== b.totalCacheWrite ||
        a.grandTotal !== b.grandTotal) {
      return false;
    }
    var bucketKeys = ['byDay', 'byModel'];
    for (var bi = 0; bi < bucketKeys.length; bi++) {
      var bk = bucketKeys[bi];
      var ma = a[bk] || {};
      var mb = b[bk] || {};
      var ka = Object.keys(ma).sort();
      var kb = Object.keys(mb).sort();
      if (ka.length !== kb.length) return false;
      for (var i = 0; i < ka.length; i++) {
        if (ka[i] !== kb[i]) return false;
        var va = ma[ka[i]];
        var vb = mb[kb[i]];
        var ca = va ? (va.eventCount !== undefined ? va.eventCount : va.count) : -1;
        var cb = vb ? (vb.eventCount !== undefined ? vb.eventCount : vb.count) : -1;
        if (!va || !vb ||
            ca !== cb ||
            va.input !== vb.input ||
            va.output !== vb.output ||
            va.cacheRead !== vb.cacheRead ||
            va.cacheWrite !== vb.cacheWrite ||
            va.total !== vb.total) {
          return false;
        }
      }
    }
    return true;
  }

  function collectSupersedeIds(existingMap, incomingEvents, explicitIds) {
    var remove = Object.create(null);
    var i;
    if (Array.isArray(explicitIds)) {
      for (i = 0; i < explicitIds.length; i++) {
        if (explicitIds[i]) remove[String(explicitIds[i])] = true;
      }
    }
    var existingValues = Object.values(existingMap || {});
    for (i = 0; i < incomingEvents.length; i++) {
      var ev = incomingEvents[i];
      if (!ev) continue;
      if (ev.dedupTier === 'responseId' || ev.dedupTier === 'executionId') {
        if (ev.cascadeId) {
          var idxId = ev.cascadeId + ':' + ev.sourceIndex;
          if (idxId !== ev.eventId) remove[idxId] = true;
        }
        if (ev.dedupTier === 'responseId' && ev.executionId) {
          var prefix = 'execution:' + ev.executionId + ':';
          for (var j = 0; j < existingValues.length; j++) {
            var old = existingValues[j];
            if (!old || old.eventId === ev.eventId) continue;
            if (old.eventId.indexOf(prefix) === 0 ||
                (old.executionId && old.executionId === ev.executionId &&
                 (!ev.cascadeId || !old.cascadeId || (old.cascadeId === ev.cascadeId && old.sourceIndex === ev.sourceIndex)))) {
              remove[old.eventId] = true;
            }
          }
        }
      }
    }
    return Object.keys(remove);
  }

  function applyBatchToState(state, payload) {
    payload = payload || {};
    var incomingRaw = Array.isArray(payload.events) ? payload.events : [];
    var incoming = [];
    for (var i = 0; i < incomingRaw.length; i++) {
      var ce = toCanonicalEvent(incomingRaw[i]);
      if (ce) incoming.push(ce);
    }
    var removeIds = collectSupersedeIds(state.events, incoming, payload.supersedeIds);
    var deleted = 0;
    for (var r = 0; r < removeIds.length; r++) {
      var rid = removeIds[r];
      if (Object.prototype.hasOwnProperty.call(state.events, rid)) {
        delete state.events[rid];
        deleted += 1;
      }
    }
    var upserted = 0;
    for (var u = 0; u < incoming.length; u++) {
      var ev = incoming[u];
      state.events[ev.eventId] = ev;
      upserted += 1;
    }
    if (Number.isFinite(payload.pruneBeforeMs) && payload.pruneBeforeMs > 0) {
      var keys = Object.keys(state.events);
      for (var k = 0; k < keys.length; k++) {
        if (state.events[keys[k]].timestamp < payload.pruneBeforeMs) {
          delete state.events[keys[k]];
          deleted += 1;
        }
      }
    }
    if (Array.isArray(payload.cursors)) {
      for (var c = 0; c < payload.cursors.length; c++) {
        var cur = payload.cursors[c];
        if (cur && cur.cascadeId) {
          state.cursors[cur.cascadeId] = {
            cascadeId: String(cur.cascadeId),
            cursor: safeInt(cur.cursor),
            stepCursor: safeInt(cur.stepCursor),
            lastModifiedMs: Number.isFinite(cur.lastModifiedMs) ? cur.lastModifiedMs : 0,
            lastReadAtMs: Number.isFinite(cur.lastReadAtMs) ? cur.lastReadAtMs : Date.now(),
            completed: !!cur.completed,
            lastError: String(cur.lastError || '')
          };
        }
      }
    }
    if (payload.metaPatch && typeof payload.metaPatch === 'object') {
      state.meta = Object.assign({}, state.meta, payload.metaPatch);
    }
    return { upserted: upserted, deleted: deleted, totalEvents: Object.keys(state.events).length };
  }

  function ensureEnvCbDispatcher() {
    root.__agyEnvCbs = root.__agyEnvCbs || {};
    if (typeof root.__agyEnvCb !== 'function') {
      root.__agyEnvCb = function (id, raw) {
        var fn = root.__agyEnvCbs && root.__agyEnvCbs[id];
        if (fn) {
          delete root.__agyEnvCbs[id];
          try {
            fn(raw ? JSON.parse(raw) : null);
          } catch (e) {
            fn({ ok: false, error: String(e) });
          }
        }
      };
    }
  }

  function createNativeSqliteDriver(opts) {
    opts = opts || {};
    function getBridge() {
      return opts.bridge || root.Android || root.AndroidBridge || null;
    }
    function isAvailable() {
      var br = getBridge();
      return !!(br && typeof br.getUsageIndexStateAsync === 'function' && typeof br.upsertUsageBatchAsync === 'function');
    }
    function callAsync(method, payload) {
      var hasPayload = arguments.length > 1 && payload !== undefined;
      return new Promise(function (resolve) {
        try {
          var br = getBridge();
          var tk = typeof opts.token === 'string'
            ? opts.token
            : (typeof root.__AG_NATIVE_BRIDGE_TOKEN__ === 'string' ? root.__AG_NATIVE_BRIDGE_TOKEN__ : '');
          if (!br || typeof br[method] !== 'function') {
            resolve({ ok: false, unavailable: true, error: 'Native usage index bridge unavailable' });
            return;
          }
          ensureEnvCbDispatcher();
          var reqId = 'usage_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
          var settled = false;
          var timer = setTimeout(function () {
            if (settled) return;
            settled = true;
            if (root.__agyEnvCbs && root.__agyEnvCbs[reqId]) delete root.__agyEnvCbs[reqId];
            resolve({ ok: false, timeout: true, error: 'Usage index request timed out' });
          }, opts.timeoutMs || 25000);
          root.__agyEnvCbs[reqId] = function (res) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(res || { ok: false, error: 'Empty response' });
          };
          if (hasPayload) {
            br[method](tk, typeof payload === 'string' ? payload : JSON.stringify(payload), reqId);
          } else {
            br[method](tk, reqId);
          }
        } catch (ex) {
          resolve({ ok: false, error: String(ex && ex.message ? ex.message : ex) });
        }
      });
    }
    return {
      name: 'sqlite',
      isAvailable: isAvailable,
      loadState: function () { return callAsync('getUsageIndexStateAsync'); },
      upsertBatch: function (payload) { return callAsync('upsertUsageBatchAsync', payload); },
      migrateLegacy: function (payload) { return callAsync('migrateLegacyUsageAsync', payload); },
      clearIndex: function () { return callAsync('clearUsageIndexAsync'); }
    };
  }

  function createIndexedDbDriver(opts) {
    opts = opts || {};
    function getIdb() {
      return opts.indexedDB || root.indexedDB || null;
    }
    function isAvailable() {
      var idb = getIdb();
      return !!(idb && typeof idb.open === 'function');
    }
    function openDb() {
      return new Promise(function (resolve, reject) {
        var idb = getIdb();
        if (!idb) return reject(Object.assign(new Error('IndexedDB unavailable'), { code: 'unavailable' }));
        try {
          var req = idb.open(opts.dbName || IDB_NAME, opts.dbVersion || IDB_VERSION);
          req.onupgradeneeded = function (ev) {
            var db = ev.target.result;
            if (!db.objectStoreNames.contains('events')) db.createObjectStore('events', { keyPath: 'eventId' });
            if (!db.objectStoreNames.contains('cursors')) db.createObjectStore('cursors', { keyPath: 'cascadeId' });
            if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
          };
          req.onsuccess = function (ev) { resolve(ev.target.result); };
          req.onerror = function (ev) {
            var err = (ev && ev.target && ev.target.error) || new Error('IndexedDB open failed');
            if (err && err.name === 'VersionError') {
              err = Object.assign(new Error('Unsupported usage index schema version'), { code: 'unsupported_version' });
            }
            reject(err);
          };
        } catch (ex) {
          reject(ex);
        }
      });
    }
    function readAllFromStore(store) {
      return new Promise(function (resolve, reject) {
        var req = store.getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error || new Error('IndexedDB getAll failed')); };
      });
    }
    function txDone(tx) {
      return new Promise(function (resolve, reject) {
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB transaction error')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB transaction aborted')); };
      });
    }
    function normalizeErrorCode(err) {
      var msg = String((err && err.message) || err || '');
      var name = String((err && err.name) || '');
      if (err && err.code) return String(err.code);
      if (name === 'QuotaExceededError' || /quota|space/i.test(msg)) return 'ERR_LOW_SPACE';
      if (name === 'VersionError' || /version/i.test(msg)) return 'unsupported_version';
      return 'storage_error';
    }
    return {
      name: 'indexeddb',
      isAvailable: isAvailable,
      loadState: async function () {
        var db;
        try {
          db = await openDb();
          var tx = db.transaction(['events', 'cursors', 'meta'], 'readonly');
          var evList = await readAllFromStore(tx.objectStore('events'));
          var curList = await readAllFromStore(tx.objectStore('cursors'));
          var metaList = await readAllFromStore(tx.objectStore('meta'));
          await txDone(tx);
          var meta = { schemaVersion: SCHEMA_VERSION };
          for (var i = 0; i < metaList.length; i++) {
            if (metaList[i] && metaList[i].key) meta[metaList[i].key] = metaList[i].value;
          }
          if (Number(meta.schemaVersion || SCHEMA_VERSION) > SCHEMA_VERSION) {
            return { ok: false, errorCode: 'unsupported_version', preservedOriginal: true };
          }
          return { ok: true, schemaVersion: SCHEMA_VERSION, events: evList, cursors: curList, meta: meta };
        } catch (err) {
          return { ok: false, errorCode: normalizeErrorCode(err), error: String((err && err.message) || err), preservedOriginal: true };
        } finally {
          if (db && typeof db.close === 'function') db.close();
        }
      },
      upsertBatch: async function (payload) {
        payload = payload || {};
        var db;
        try {
          db = await openDb();
          var tx = db.transaction(['events', 'cursors', 'meta'], 'readwrite');
          var evStore = tx.objectStore('events');
          var curStore = tx.objectStore('cursors');
          var metaStore = tx.objectStore('meta');

          var existingList = await readAllFromStore(evStore);
          var metaList = await readAllFromStore(metaStore);
          var meta = { schemaVersion: SCHEMA_VERSION };
          for (var mi = 0; mi < metaList.length; mi++) {
            if (metaList[mi] && metaList[mi].key) meta[metaList[mi].key] = metaList[mi].value;
          }
          if (Number(meta.schemaVersion || SCHEMA_VERSION) > SCHEMA_VERSION) {
            tx.abort();
            return { ok: false, errorCode: 'unsupported_version', preservedOriginal: true };
          }
          var existingMap = Object.create(null);
          for (var ei = 0; ei < existingList.length; ei++) {
            if (existingList[ei] && existingList[ei].eventId) existingMap[existingList[ei].eventId] = existingList[ei];
          }
          var incomingRaw = Array.isArray(payload.events) ? payload.events : [];
          var incoming = [];
          for (var ii = 0; ii < incomingRaw.length; ii++) {
            var ce = toCanonicalEvent(incomingRaw[ii]);
            if (ce) incoming.push(ce);
          }
          var removeIds = collectSupersedeIds(existingMap, incoming, payload.supersedeIds);
          var deleted = 0;
          for (var ri = 0; ri < removeIds.length; ri++) {
            if (existingMap[removeIds[ri]]) {
              evStore.delete(removeIds[ri]);
              delete existingMap[removeIds[ri]];
              deleted += 1;
            }
          }
          for (var ui = 0; ui < incoming.length; ui++) {
            evStore.put(incoming[ui]);
            existingMap[incoming[ui].eventId] = incoming[ui];
          }
          if (Number.isFinite(payload.pruneBeforeMs) && payload.pruneBeforeMs > 0) {
            Object.keys(existingMap).forEach(function (eid) {
              if (existingMap[eid].timestamp < payload.pruneBeforeMs) {
                evStore.delete(eid);
                delete existingMap[eid];
                deleted += 1;
              }
            });
          }
          if (Array.isArray(payload.cursors)) {
            for (var ci = 0; ci < payload.cursors.length; ci++) {
              if (payload.cursors[ci] && payload.cursors[ci].cascadeId) curStore.put(payload.cursors[ci]);
            }
          }
          if (payload.metaPatch && typeof payload.metaPatch === 'object') {
            Object.keys(payload.metaPatch).forEach(function (k) {
              meta[k] = payload.metaPatch[k];
              metaStore.put({ key: k, value: payload.metaPatch[k] });
            });
          }
          metaStore.put({ key: 'schemaVersion', value: SCHEMA_VERSION });
          await txDone(tx);
          return { ok: true, upserted: incoming.length, deleted: deleted, totalEvents: Object.keys(existingMap).length, meta: meta };
        } catch (err) {
          return { ok: false, errorCode: normalizeErrorCode(err), error: String((err && err.message) || err), preservedOriginal: true };
        } finally {
          if (db && typeof db.close === 'function') db.close();
        }
      },
      migrateLegacy: async function (payload) {
        payload = payload || {};
        var db;
        try {
          db = await openDb();
          var tx = db.transaction(['events', 'meta'], 'readwrite');
          var evStore = tx.objectStore('events');
          var metaStore = tx.objectStore('meta');
          var metaList = await readAllFromStore(metaStore);
          var meta = { schemaVersion: SCHEMA_VERSION };
          for (var mi = 0; mi < metaList.length; mi++) {
            if (metaList[mi] && metaList[mi].key) meta[metaList[mi].key] = metaList[mi].value;
          }
          if (Number(meta.schemaVersion || SCHEMA_VERSION) > SCHEMA_VERSION) {
            tx.abort();
            return { ok: false, errorCode: 'unsupported_version', parityVerified: false, preservedOriginal: true };
          }
          var existingList = await readAllFromStore(evStore);
          var existingMap = Object.create(null);
          for (var ei = 0; ei < existingList.length; ei++) {
            if (existingList[ei] && existingList[ei].eventId) existingMap[existingList[ei].eventId] = existingList[ei];
          }
          var incoming = (Array.isArray(payload.events) ? payload.events : []).map(function (e) { return toCanonicalEvent(e); }).filter(Boolean);
          var migratedIds = [];
          for (var ii = 0; ii < incoming.length; ii++) {
            var ev = incoming[ii];
            if (!existingMap[ev.eventId]) evStore.put(ev);
            migratedIds.push(ev.eventId);
          }
          var postList = await readAllFromStore(evStore);
          var postMap = Object.create(null);
          for (var pi = 0; pi < postList.length; pi++) {
            if (postList[pi] && postList[pi].eventId) postMap[postList[pi].eventId] = postList[pi];
          }
          var stagedSlice = [];
          for (var si = 0; si < migratedIds.length; si++) {
            if (postMap[migratedIds[si]]) stagedSlice.push(postMap[migratedIds[si]]);
          }
          var stagedDigest = computeParityDigest(stagedSlice);
          var baselineDigest = payload.baselineDigest || computeParityDigest(incoming);
          if (!digestsEqual(baselineDigest, stagedDigest)) {
            tx.abort();
            return { ok: false, errorCode: 'parity_mismatch', parityVerified: false, preservedOriginal: true };
          }
          metaStore.put({ key: 'schemaVersion', value: SCHEMA_VERSION });
          metaStore.put({ key: 'legacyV1MigratedHash', value: String(payload.legacyHash || '') });
          metaStore.put({ key: 'migrationStatus', value: 'migrated_verified' });
          metaStore.put({ key: 'lastMigrationAtMs', value: Date.now() });
          await txDone(tx);
          return { ok: true, migratedCount: incoming.length, parityVerified: true, preservedOriginal: true };
        } catch (err) {
          return { ok: false, errorCode: normalizeErrorCode(err), parityVerified: false, error: String((err && err.message) || err), preservedOriginal: true };
        } finally {
          if (db && typeof db.close === 'function') db.close();
        }
      },
      clearIndex: async function () {
        var db;
        try {
          db = await openDb();
          var tx = db.transaction(['events', 'cursors', 'meta'], 'readwrite');
          tx.objectStore('events').clear();
          tx.objectStore('cursors').clear();
          tx.objectStore('meta').clear();
          await txDone(tx);
          return { ok: true };
        } catch (err) {
          return { ok: false, errorCode: normalizeErrorCode(err), error: String((err && err.message) || err) };
        } finally {
          if (db && typeof db.close === 'function') db.close();
        }
      }
    };
  }

  function createMemoryDriver(opts) {
    opts = opts || {};
    var state = {
      events: Object.create(null),
      cursors: Object.create(null),
      meta: {
        schemaVersion: Number.isFinite(opts.schemaVersion) ? opts.schemaVersion : SCHEMA_VERSION
      }
    };
    if (opts.initialState && typeof opts.initialState === 'object') {
      if (Array.isArray(opts.initialState.events)) {
        opts.initialState.events.forEach(function (e) {
          var ce = toCanonicalEvent(e);
          if (ce) state.events[ce.eventId] = ce;
        });
      }
      if (Array.isArray(opts.initialState.cursors)) {
        opts.initialState.cursors.forEach(function (c) {
          if (c && c.cascadeId) state.cursors[c.cascadeId] = Object.assign({}, c);
        });
      }
      if (opts.initialState.meta) {
        state.meta = Object.assign({}, state.meta, opts.initialState.meta);
      }
    }

    function cloneState() {
      return {
        events: JSON.parse(JSON.stringify(state.events)),
        cursors: JSON.parse(JSON.stringify(state.cursors)),
        meta: JSON.parse(JSON.stringify(state.meta))
      };
    }

    return {
      name: 'memory',
      isAvailable: function () { return true; },
      _getRawState: function () { return cloneState(); },
      loadState: async function () {
        if (state.meta.schemaVersion > SCHEMA_VERSION) {
          return { ok: false, errorCode: 'unsupported_version', preservedOriginal: true };
        }
        return {
          ok: true,
          schemaVersion: state.meta.schemaVersion,
          events: Object.values(state.events),
          cursors: Object.values(state.cursors),
          meta: Object.assign({}, state.meta)
        };
      },
      upsertBatch: async function (payload) {
        if (state.meta.schemaVersion > SCHEMA_VERSION) {
          return { ok: false, errorCode: 'unsupported_version', preservedOriginal: true };
        }
        if (opts.failOnWrite) {
          return { ok: false, errorCode: String(opts.failOnWrite), preservedOriginal: true };
        }
        var staged = cloneState();
        var counts = applyBatchToState(staged, payload);
        if (Number.isFinite(opts.quotaBytes)) {
          var approxBytes = JSON.stringify(staged).length;
          if (approxBytes > opts.quotaBytes) {
            return { ok: false, errorCode: 'ERR_LOW_SPACE', preservedOriginal: true };
          }
        }
        state = staged;
        return { ok: true, upserted: counts.upserted, deleted: counts.deleted, totalEvents: counts.totalEvents, meta: Object.assign({}, state.meta) };
      },
      migrateLegacy: async function (payload) {
        payload = payload || {};
        if (state.meta.schemaVersion > SCHEMA_VERSION) {
          return { ok: false, errorCode: 'unsupported_version', parityVerified: false, preservedOriginal: true };
        }
        if (opts.failOnWrite) {
          return { ok: false, errorCode: String(opts.failOnWrite), parityVerified: false, preservedOriginal: true };
        }
        // Copy-first into staging clone before committing
        var staged = cloneState();
        var incoming = (Array.isArray(payload.events) ? payload.events : []).map(function (e) { return toCanonicalEvent(e); }).filter(Boolean);
        var migratedSlice = [];
        for (var i = 0; i < incoming.length; i++) {
          var ev = incoming[i];
          if (!staged.events[ev.eventId]) {
            staged.events[ev.eventId] = ev;
          }
          migratedSlice.push(staged.events[ev.eventId]);
        }
        if (Number.isFinite(opts.quotaBytes)) {
          var approxBytes = JSON.stringify(staged).length;
          if (approxBytes > opts.quotaBytes) {
            return { ok: false, errorCode: 'ERR_LOW_SPACE', parityVerified: false, preservedOriginal: true };
          }
        }
        var baselineDigest = payload.baselineDigest || computeParityDigest(incoming);
        var stagedDigest = opts.forceParityMismatch
          ? Object.assign({}, computeParityDigest(migratedSlice), { grandTotal: -1 })
          : computeParityDigest(migratedSlice);
        if (!digestsEqual(baselineDigest, stagedDigest)) {
          return { ok: false, errorCode: 'parity_mismatch', parityVerified: false, preservedOriginal: true };
        }
        staged.meta.legacyV1MigratedHash = String(payload.legacyHash || '');
        staged.meta.migrationStatus = 'migrated_verified';
        staged.meta.lastMigrationAtMs = Date.now();
        state = staged;
        return { ok: true, migratedCount: incoming.length, parityVerified: true, preservedOriginal: true };
      },
      replaceAll: async function (newEvents, newCursors, newMeta) {
        if (state.meta.schemaVersion > SCHEMA_VERSION) {
          return { ok: false, errorCode: 'unsupported_version', preservedOriginal: true };
        }
        if (opts.failOnWrite) {
          return { ok: false, errorCode: String(opts.failOnWrite), preservedOriginal: true };
        }
        var staged = {
          events: Object.create(null),
          cursors: Object.create(null),
          meta: Object.assign({}, state.meta, newMeta || {}, { schemaVersion: SCHEMA_VERSION })
        };
        (newEvents || []).forEach(function (e) {
          var ce = toCanonicalEvent(e);
          if (ce) staged.events[ce.eventId] = ce;
        });
        (newCursors || []).forEach(function (c) {
          if (c && c.cascadeId) staged.cursors[c.cascadeId] = Object.assign({}, c);
        });
        if (Number.isFinite(opts.quotaBytes) && JSON.stringify(staged).length > opts.quotaBytes) {
          return { ok: false, errorCode: 'ERR_LOW_SPACE', preservedOriginal: true };
        }
        state = staged;
        return { ok: true, totalEvents: Object.keys(state.events).length, preservedOriginal: true };
      },
      clearIndex: async function () {
        state = { events: Object.create(null), cursors: Object.create(null), meta: { schemaVersion: SCHEMA_VERSION } };
        return { ok: true };
      }
    };
  }

  function selectDriver(opts) {
    opts = opts || {};
    if (opts.driver) return opts.driver;
    var nativeDriver = createNativeSqliteDriver(opts);
    if (nativeDriver.isAvailable()) return nativeDriver;
    var idbDriver = createIndexedDbDriver(opts);
    if (idbDriver.isAvailable()) return idbDriver;
    return createMemoryDriver(opts);
  }

  async function migrateFromLegacyV1(legacyInput, catalog, opts) {
    opts = opts || {};
    var driver = selectDriver(opts);
    var storage = opts.localStorage !== undefined ? opts.localStorage : (typeof localStorage !== 'undefined' ? localStorage : null);
    var key = opts.storageKey || LEGACY_KEY;
    var rawString = '';
    if (typeof legacyInput === 'string') {
      rawString = legacyInput;
    } else if (legacyInput && typeof legacyInput === 'object') {
      rawString = JSON.stringify(legacyInput);
    } else if (storage && typeof storage.getItem === 'function') {
      try {
        rawString = storage.getItem(key) || '';
      } catch (_) {
        return { ok: false, errorCode: 'legacy_read_failed', preservedOriginal: true };
      }
    }

    if (!rawString || !String(rawString).trim()) {
      return { ok: true, skipped: true, reason: 'no_legacy_data', preservedOriginal: true };
    }

    var parsed;
    try {
      parsed = typeof legacyInput === 'object' && legacyInput !== null ? legacyInput : JSON.parse(rawString);
    } catch (_) {
      return { ok: false, errorCode: 'corrupt_legacy_json', migrationStatus: 'corrupt_legacy_preserved', preservedOriginal: true };
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, errorCode: 'corrupt_legacy_structure', migrationStatus: 'corrupt_legacy_preserved', preservedOriginal: true };
    }
    if (Number(parsed.version) > 2) {
      return { ok: false, errorCode: 'unsupported_version', preservedOriginal: true };
    }
    if (parsed.version !== 1 || !parsed.events || typeof parsed.events !== 'object' || Array.isArray(parsed.events)) {
      return { ok: false, errorCode: 'corrupt_legacy_structure', migrationStatus: 'corrupt_legacy_preserved', preservedOriginal: true };
    }

    var stateRes = await driver.loadState();
    if (!stateRes || !stateRes.ok) {
      return {
        ok: false,
        errorCode: (stateRes && stateRes.errorCode) || 'target_unavailable',
        preservedOriginal: true
      };
    }

    var legacyHash = hashString(rawString);
    var migratedHash = stateRes.meta ? (stateRes.meta.legacyV1MigratedHash || stateRes.meta.legacy_v1_migrated_hash || '') : '';
    if (!opts.force && migratedHash === legacyHash) {
      return { ok: true, skipped: true, reason: 'already_migrated', legacyHash: legacyHash, preservedOriginal: true };
    }

    var rawEntries = Object.values(parsed.events);
    var v2Events = [];
    for (var i = 0; i < rawEntries.length; i++) {
      var item = rawEntries[i];
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim() || !Number.isFinite(Number(item.at))) {
        return { ok: false, errorCode: 'corrupt_legacy_record', migrationStatus: 'corrupt_legacy_preserved', preservedOriginal: true };
      }
      var ce = toCanonicalEvent({
        id: item.id,
        at: Number(item.at),
        model: typeof item.model === 'string' ? item.model : 'Unknown',
        modelId: String(item.modelId || ''),
        input: item.input,
        output: item.output,
        cacheRead: item.cacheRead,
        cacheWrite: item.cacheWrite,
        timestampSource: 'legacy_v1',
        sourceCursor: 0,
        accountScope: 'device_cross_account',
        accountId: null
      }, { catalog: catalog, accountScope: 'device_cross_account', accountId: null });
      if (!ce) {
        return { ok: false, errorCode: 'corrupt_legacy_record', migrationStatus: 'corrupt_legacy_preserved', preservedOriginal: true };
      }
      v2Events.push(ce);
    }

    var baselineDigest = computeParityDigest(v2Events);
    var migRes = await driver.migrateLegacy({
      events: v2Events,
      baselineDigest: baselineDigest,
      legacyHash: legacyHash
    });

    if (!migRes || !migRes.ok || !migRes.parityVerified) {
      return {
        ok: false,
        errorCode: (migRes && migRes.errorCode) || 'migration_failed',
        parityVerified: false,
        preservedOriginal: true
      };
    }

    // Never delete agy.usage.events.v1; legacy_v1_migrated_hash prevents duplicate migration.
    return {
      ok: true,
      migratedCount: v2Events.length,
      parityVerified: true,
      legacyHash: legacyHash,
      baselineDigest: baselineDigest,
      preservedOriginal: true
    };
  }

  function createRepository(opts) {
    opts = opts || {};
    var driver = selectDriver(opts);
    var eventsMap = Object.create(null);
    var cursorsMap = Object.create(null);
    var meta = { schemaVersion: SCHEMA_VERSION };

    async function load() {
      var res = await driver.loadState();
      if (!res || !res.ok) return res || { ok: false, errorCode: 'load_failed' };
      eventsMap = Object.create(null);
      (res.events || []).forEach(function (raw) {
        var ce = toCanonicalEvent(raw, { catalog: opts.catalog });
        if (ce) eventsMap[ce.eventId] = ce;
      });
      cursorsMap = Object.create(null);
      (res.cursors || []).forEach(function (c) {
        if (c && c.cascadeId) cursorsMap[c.cascadeId] = Object.assign({}, c);
      });
      meta = Object.assign({ schemaVersion: SCHEMA_VERSION }, res.meta || {});
      return { ok: true, driver: driver.name, events: eventsMap, cursors: cursorsMap, meta: meta };
    }

    async function upsertBatch(payload) {
      payload = payload || {};
      var incoming = (Array.isArray(payload.events) ? payload.events : [])
        .map(function (e) { return toCanonicalEvent(e, { catalog: opts.catalog }); })
        .filter(Boolean);
      var supersedeIds = collectSupersedeIds(eventsMap, incoming, payload.supersedeIds);
      var res = await driver.upsertBatch({
        events: incoming,
        supersedeIds: supersedeIds,
        cursors: payload.cursors || [],
        metaPatch: payload.metaPatch || null,
        pruneBeforeMs: payload.pruneBeforeMs || 0
      });
      if (!res || !res.ok) return res || { ok: false, errorCode: 'upsert_failed', preservedOriginal: true };
      applyBatchToState({ events: eventsMap, cursors: cursorsMap, meta: meta }, {
        events: incoming,
        supersedeIds: supersedeIds,
        cursors: payload.cursors || [],
        metaPatch: payload.metaPatch || null,
        pruneBeforeMs: payload.pruneBeforeMs || 0
      });
      return res;
    }

    async function exportBackupPayload() {
      var loaded = await load();
      if (!loaded.ok) return loaded;
      return {
        ok: true,
        category: 'usage_index',
        schemaVersion: SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        source: driver.name,
        events: Object.values(eventsMap).map(function (e) { return Object.assign({}, e, { accountId: e.accountScope === 'verified_account' ? e.accountId : null }); }),
        cursors: Object.values(cursorsMap).map(function (c) { return Object.assign({}, c); }),
        meta: (function () {
          var diag = meta.diagnostics && typeof meta.diagnostics === 'object' ? meta.diagnostics : meta;
          var updatedMs = Number(meta.lastUpdatedAtMs !== undefined ? meta.lastUpdatedAtMs : meta.lastUpdatedAt);
          var outMeta = { schemaVersion: SCHEMA_VERSION };
          if (Number.isFinite(updatedMs) && updatedMs > 0) outMeta.lastUpdatedAtMs = String(updatedMs);
          ['missingTimestampCount', 'missingUsageCount', 'unknownModelCount', 'fetchFailureCount'].forEach(function (dk) {
            if (diag && diag[dk] !== undefined && diag[dk] !== null) outMeta[dk] = String(safeInt(diag[dk]));
          });
          return outMeta;
        })()
      };
    }

    async function preflightBackupPayload(payload, mode) {
      mode = mode === 'replace' ? 'replace' : 'merge';
      if (!payload || typeof payload !== 'object') {
        return { ok: false, valid: false, mode: mode, errorCode: 'invalid_payload' };
      }
      var ver = Number(payload.schemaVersion || payload.version || 0);
      if (!Number.isInteger(ver) || ver < 1 || ver > SCHEMA_VERSION) {
        return { ok: false, valid: false, mode: mode, errorCode: 'unsupported_version' };
      }
      var rawEvents = Array.isArray(payload.events)
        ? payload.events
        : (payload.events && typeof payload.events === 'object' ? Object.values(payload.events) : []);
      var incomingValid = [];
      for (var i = 0; i < rawEvents.length; i++) {
        var ce = toCanonicalEvent(rawEvents[i], { catalog: opts.catalog });
        if (!ce) {
          return { ok: false, valid: false, mode: mode, errorCode: 'corrupt_event_record' };
        }
        incomingValid.push(ce);
      }
      await load();
      var existingCount = Object.keys(eventsMap).length;
      var overlapCount = 0;
      for (var j = 0; j < incomingValid.length; j++) {
        if (eventsMap[incomingValid[j].eventId]) overlapCount += 1;
      }
      var newCount = incomingValid.length - overlapCount;
      var projectedCount = mode === 'replace' ? incomingValid.length : (existingCount + newCount);
      return {
        ok: true,
        valid: true,
        mode: mode,
        existingCount: existingCount,
        incomingCount: incomingValid.length,
        newCount: newCount,
        overlapCount: overlapCount,
        projectedCount: projectedCount
      };
    }

    async function commitBackupPayload(payload, mode) {
      mode = mode === 'replace' ? 'replace' : 'merge';
      var pre = await preflightBackupPayload(payload, mode);
      if (!pre.ok) return Object.assign({ committed: false, preservedOriginal: true }, pre);

      var rawEvents = Array.isArray(payload.events)
        ? payload.events
        : Object.values(payload.events || {});
      var incoming = rawEvents.map(function (e) { return toCanonicalEvent(e, { catalog: opts.catalog }); }).filter(Boolean);
      var incomingCursors = Array.isArray(payload.cursors) ? payload.cursors : [];

      if (mode === 'replace') {
        if (typeof driver.replaceAll === 'function') {
          var repRes = await driver.replaceAll(incoming, incomingCursors, { lastUpdatedAt: Date.now(), restoredAt: Date.now() });
          if (!repRes || !repRes.ok) return Object.assign({ committed: false, preservedOriginal: true }, repRes);
          await load();
          return { ok: true, committed: true, mode: mode, restoredCount: incoming.length, preservedOriginal: true };
        }
        var clearIds = Object.keys(eventsMap);
        var res = await upsertBatch({
          events: incoming,
          supersedeIds: clearIds,
          cursors: incomingCursors,
          metaPatch: { lastUpdatedAt: Date.now(), restoredAt: Date.now() }
        });
        if (!res || !res.ok) return Object.assign({ committed: false, preservedOriginal: true }, res);
        await load();
        return { ok: true, committed: true, mode: mode, restoredCount: incoming.length, preservedOriginal: true };
      }

      var mergeCursors = incomingCursors.map(function (c) {
        var cur = cursorsMap[c.cascadeId];
        if (!cur) return c;
        return {
          cascadeId: c.cascadeId,
          cursor: Math.max(safeInt(cur.cursor), safeInt(c.cursor)),
          stepCursor: Math.max(safeInt(cur.stepCursor), safeInt(c.stepCursor)),
          lastModifiedMs: Math.max(Number(cur.lastModifiedMs || 0), Number(c.lastModifiedMs || 0)),
          lastReadAtMs: Math.max(Number(cur.lastReadAtMs || 0), Number(c.lastReadAtMs || 0)),
          completed: Boolean(cur.completed && c.completed),
          lastError: ''
        };
      });
      var mRes = await upsertBatch({
        events: incoming,
        cursors: mergeCursors,
        metaPatch: { lastUpdatedAt: Date.now(), restoredAt: Date.now() }
      });
      if (!mRes || !mRes.ok) return Object.assign({ committed: false, preservedOriginal: true }, mRes);
      await load();
      return { ok: true, committed: true, mode: mode, restoredCount: incoming.length, preservedOriginal: true };
    }

    return {
      driverName: driver.name,
      driver: driver,
      load: load,
      upsertBatch: upsertBatch,
      migrateFromLegacyV1: function (legacyInput, catalog, migOpts) {
        return migrateFromLegacyV1(legacyInput, catalog || opts.catalog, Object.assign({}, migOpts, { driver: driver }));
      },
      exportBackupPayload: exportBackupPayload,
      preflightBackupPayload: preflightBackupPayload,
      commitBackupPayload: commitBackupPayload,
      getEvents: function () { return Object.assign({}, eventsMap); },
      getCursors: function () { return Object.assign({}, cursorsMap); },
      getMeta: function () { return Object.assign({}, meta); }
    };
  }

  var api = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    LEGACY_KEY: LEGACY_KEY,
    RETENTION_MS: RETENTION_MS,
    toCanonicalEvent: toCanonicalEvent,
    toSnapshotEvent: toSnapshotEvent,
    computeParityDigest: computeParityDigest,
    digestsEqual: digestsEqual,
    collectSupersedeIds: collectSupersedeIds,
    applyBatchToState: applyBatchToState,
    createNativeSqliteDriver: createNativeSqliteDriver,
    createIndexedDbDriver: createIndexedDbDriver,
    createMemoryDriver: createMemoryDriver,
    selectDriver: selectDriver,
    migrateFromLegacyV1: migrateFromLegacyV1,
    createRepository: createRepository
  };

  root.__agyUsageRepository = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
}
__agyInitUsageRepository();
