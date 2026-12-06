/**
 * core/fetch-rewrite.js - file:// WebView -> core origin fetch rewrite.
 *
 * The WebView loads from file:///android_asset/web/, so main.js builds its
 * transport from window.location.origin ("file://") and the Connect/grpc-web
 * transport then fetches e.g.
 *   file://exa.language_server_pb.languageserverservice/Method
 * which the WebView rejects: URL scheme "file" is not supported.
 *
 * Rewrite file:// or relative ConnectRPC URLs onto the core origin, preserving
 * method/headers/body and attaching the CSRF token. Idempotent and a no-op for
 * non-RPC / already-absolute http(s) URLs.
 *
 * The original periodic HEAD ping is not ported (it referenced an undefined
 * helper; see docs/DEADCODE.md).
 */
var RPC_MARKERS = ['exa.language_server_pb.', 'exa.host_bridge_pb.', '/exa.'];
var QUOTA_MODEL_RPC_RE = /\/(GetUserStatus|RetrieveUserQuotaSummary|GetAuthStatus|GetLoadCodeAssist|GetCommandModelConfigs|GetModelConfigs|GetAvailableModels|GetModelStatuses|GetPlanStatus|GetUsageMetrics|GetCascadeModelConfigData|FetchAvailableModels)(?:$|\?)/i;
var ZERO_GEN_EXACT_RE = /\/(SendUserCascadeMessage|StartBattleMode|SendAgentMessage|StartCascade|GenerateEnvironmentName|ForkConversation|DetectBattleModeAutoTrigger)(?:$|\?)/;
var ZERO_GEN_VERB_RE = /\/[^/]*(Generate|Title|Summarize|Translate|Wakeup|Warmup)[^/]*(?:$|\?)/i;

function isConnectRpcString(s) {
  for (var i = 0; i < RPC_MARKERS.length; i++) {
    if (s.indexOf(RPC_MARKERS[i]) !== -1) return true;
  }
  return false;
}

// Error diagnostics must never wait for an unlimited response body.
function readRpcErrorSnippet(resp, maxBytes, timeoutMs) {
  var limit = Math.max(1, Math.min(Number(maxBytes) || 2048, 2048));
  return new Promise(function (resolve) {
    var done = false, reader = null, chunks = [], size = 0;
    var timer = setTimeout(function () { finish(''); }, Math.max(1, Math.min(Number(timeoutMs) || 2000, 5000)));
    function finish(text) {
      if (done) return;
      done = true; clearTimeout(timer);
      if (reader) { try { Promise.resolve(reader.cancel()).catch(function () {}); } catch (_) {} }
      resolve(text);
    }
    function decode() {
      try {
        var bytes = new Uint8Array(size), offset = 0;
        chunks.forEach(function (chunk) { bytes.set(chunk, offset); offset += chunk.length; });
        finish(new TextDecoder().decode(bytes));
      } catch (_) { finish(''); }
    }
    try {
      if (!resp || typeof resp.clone !== 'function') { finish(''); return; }
      var copy = resp.clone();
      if (copy.body && typeof copy.body.getReader === 'function') {
        reader = copy.body.getReader();
        function next() {
          if (done) return;
          reader.read().then(function (item) {
            if (done) return;
            if (item.done) { decode(); return; }
            var chunk = item.value.slice(0, limit - size);
            size += chunk.byteLength; chunks.push(chunk);
            if (size >= limit) decode(); else next();
          }, function () { finish(''); });
        }
        next();
      } else if (typeof copy.text === 'function') {
        Promise.resolve(copy.text()).then(function (text) { finish(String(text || '').slice(0, limit)); }, function () { finish(''); });
      } else finish('');
    } catch (_) { finish(''); }
  });
}
global.__agyReadRpcErrorSnippet = readRpcErrorSnippet;
function readRespSnippetSafe(resp) { return readRpcErrorSnippet(resp, 2048, 2000); }

// Verify the RPC envelope, not just HTTP headers. Clone reads never consume the
// caller's response. Unsupported, oversized or stalled bodies are unverified.
function readQuotaRpcOutcome(resp, timeoutMs) {
  var limit = 1024 * 1024;
  function unknown(reason) { return { ok: false, unverified: true, status: 0, reason: reason }; }
  function rpcError(error) {
    var code = String(error && error.code || 'unknown');
    var reason = String(error && error.message || code).slice(0, 512);
    var status = /permission_denied|^7$/i.test(code) || /SUBSCRIPTION_REQUIRED|#3501/.test(reason) ? 403
      : (/unauthenticated|^16$/i.test(code) ? 401 : 500);
    return { ok: false, status: status, reason: reason };
  }
  function parseObject(text) {
    var value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid RPC object');
    return value;
  }
  return new Promise(function (resolve) {
    var done = false, reader = null;
    var quotaDataValid = false;
    function hasQuotaData(value, depth) {
      if (!value || typeof value !== "object" || depth > 12) return false;
      if (typeof value.remainingFraction === "number" && Number.isFinite(value.remainingFraction) && value.remainingFraction >= 0 && value.remainingFraction <= 1) return true;
      if (value.case === "remainingFraction" && typeof value.value === "number" && Number.isFinite(value.value) && value.value >= 0 && value.value <= 1) return true;
      return Object.keys(value).some(function(key) { return hasQuotaData(value[key], depth + 1); });
    }
    var timer = setTimeout(function () { finish(unknown('RPC response validation timeout')); }, timeoutMs || 2000);
    function finish(value) {
      if (done) return;
      done = true; clearTimeout(timer);
      if (reader) { try { Promise.resolve(reader.cancel()).catch(function () {}); } catch (_) {} }
      resolve(value);
    }
    try {
      if (!resp || !resp.ok || typeof resp.clone !== 'function') {
        finish(unknown('RPC response unavailable')); return;
      }
      var headers = resp.headers;
      var grpcStatus = headers && headers.get && headers.get('grpc-status');
      if (grpcStatus && grpcStatus !== '0') { finish(rpcError({ code: grpcStatus })); return; }
      var type = String(headers && headers.get && headers.get('content-type') || 'application/json').toLowerCase();
      if (type.indexOf('json') < 0) { finish(unknown('Unsupported RPC response encoding')); return; }
      var copy = resp.clone();
      function parse(bytes, text) {
        if (done) return;
        try {
          if (type.indexOf('application/connect+json') >= 0) {
            if (!bytes || typeof TextDecoder !== 'function') throw Error('Connect decoder unavailable');
            var at = 0, ended = false;
            while (at < bytes.length) {
              if (bytes.length - at < 5 || ended) throw Error('Invalid Connect envelope');
              var flags = bytes[at], length = new DataView(bytes.buffer, bytes.byteOffset + at + 1, 4).getUint32(0);
              if (length > limit || at + 5 + length > bytes.length || (flags !== 0 && flags !== 2)) throw Error('Invalid Connect frame');
              var obj = parseObject(new TextDecoder('utf-8', { fatal: true }).decode(bytes.slice(at + 5, at + 5 + length)));
              if (obj.error) { finish(rpcError(obj.error)); return; }
              if (flags === 0 && hasQuotaData(obj, 0)) quotaDataValid = true;
              if (flags === 2) ended = true;
              at += 5 + length;
            }
            if (!ended) throw Error('Incomplete Connect response');
          } else {
            var obj = parseObject(text !== undefined ? text : new TextDecoder('utf-8', { fatal: true }).decode(bytes));
            if (obj.error || (typeof obj.code === 'string' && typeof obj.message === 'string')) {
              finish(rpcError(obj.error || obj)); return;
            }
          }
          if (type.indexOf('application/connect+json') < 0) quotaDataValid = hasQuotaData(obj, 0);
          finish({ ok: true, verified: true, quotaDataValid: quotaDataValid, status: 200, reason: 'ok' });
        } catch (_) { finish(unknown('Invalid or incomplete RPC response')); }
      }
      if (copy.body && typeof copy.body.getReader === 'function') {
        reader = copy.body.getReader(); var chunks = [], size = 0;
        function readNext() {
          if (done) return;
          reader.read().then(function (item) {
            if (done) return;
            if (item.done) {
              var bytes = new Uint8Array(size), offset = 0;
              chunks.forEach(function (chunk) { bytes.set(chunk, offset); offset += chunk.length; });
              parse(bytes); return;
            }
            size += item.value.byteLength;
            if (size > limit) { finish(unknown('RPC response exceeds validation limit')); return; }
            chunks.push(item.value); readNext();
          }, function () { finish(unknown('RPC response read failed')); });
        }
        readNext();
      } else if (typeof copy.text === 'function' && type.indexOf('connect+json') < 0) {
        Promise.resolve(copy.text()).then(function (text) {
          if (String(text).length > limit) finish(unknown('RPC response exceeds validation limit'));
          else parse(null, String(text));
        }, function () { finish(unknown('RPC response read failed')); });
      } else { finish(unknown('RPC response reader unavailable')); }
    } catch (_) { finish(unknown('RPC response validation failed')); }
  });
}
global.__agyReadQuotaRpcOutcome = readQuotaRpcOutcome;

function dispatchHealerAnomaly(ev) {
  var h = global.__agyNetQuotaHealer;
  if (h && typeof h.reportRpcAnomaly === 'function') {
    h.reportRpcAnomaly(ev);
    return;
  }
  if (!Array.isArray(global.__AGY_EARLY_RPC_ANOMALIES__)) {
    global.__AGY_EARLY_RPC_ANOMALIES__ = [];
  }
  if (global.__AGY_EARLY_RPC_ANOMALIES__.length < 8) {
    global.__AGY_EARLY_RPC_ANOMALIES__.push(ev);
  }
}

function observeQuotaModelFetch(urlStr, fetchPromise, signal) {
  var s = String(urlStr || '');
  var isQuotaModel = QUOTA_MODEL_RPC_RE.test(s);
  var isAnyRpc = isQuotaModel || isConnectRpcString(s);
  if (!isAnyRpc) {
    return fetchPromise;
  }
  var startedAt = Date.now();
  var accountEpoch = Number(global.__agyAccountEpoch) || 0;
  var timeoutMs = (typeof global.__AGY_HEAL_TIMEOUT_MS__ === 'number' && global.__AGY_HEAL_TIMEOUT_MS__ > 0)
    ? global.__AGY_HEAL_TIMEOUT_MS__
    : 5000;
  var settled = false;
  var timedOut = false;
  var timer = isQuotaModel ? setTimeout(function () {
    if (settled) return;
    if (signal && signal.aborted) return;
    timedOut = true;
    dispatchHealerAnomaly({
      trigger: 'rpc_timeout',
      url: s,
      status: 0,
      reason: 'Timeout > ' + timeoutMs + 'ms',
      elapsedMs: Date.now() - startedAt
    });
  }, timeoutMs) : null;

  return Promise.resolve(fetchPromise).then(function (resp) {
    settled = true;
    if (timer) clearTimeout(timer);
    var elapsed = Date.now() - startedAt;
    var status = resp && typeof resp.status === 'number' ? resp.status : 0;
    var h = global.__agyNetQuotaHealer;
    if (isQuotaModel && resp && resp.ok && !timedOut) {
      readQuotaRpcOutcome(resp).then(function (outcome) {
        if (signal && signal.aborted) return;
        if (outcome.ok && h && typeof h.reportRpcSuccess === 'function') {
          h.reportRpcSuccess({ url: s, status: status, elapsedMs: elapsed, envelopeVerified: true, quotaDataValid: outcome.quotaDataValid === true, accountEpoch: accountEpoch, requestStartedAt: startedAt });
        } else if (!outcome.ok && !outcome.unverified) {
          dispatchHealerAnomaly({ trigger: 'rpc_envelope_error', url: s, status: outcome.status,
            reason: outcome.reason, elapsedMs: Date.now() - startedAt });
        }
      });
    } else if (status === 403 || status === 500) {
      readRespSnippetSafe(resp).then(function (snippet) {
        var isSubReq = /SUBSCRIPTION_REQUIRED|#3501|PERMISSION_DENIED\s*\(code\s*403\)|cloudaicompanion\.googleapis\.com/i.test(snippet);
        var isLocIneligible = /UNSUPPORTED_LOCATION|not currently available in your location/i.test(snippet);
        if (isQuotaModel || isSubReq || isLocIneligible) {
          var reportedStatus = (status === 403 || isSubReq) ? 403 : status;
          var triggerName = isLocIneligible
            ? 'rpc_http_' + reportedStatus + '_location_ineligible'
            : (isSubReq ? 'rpc_http_403_subscription_required' : ('rpc_http_' + status));
          var reason = snippet
            ? snippet.slice(0, 320)
            : ((resp && resp.statusText) || ('HTTP ' + status));
          dispatchHealerAnomaly({
            trigger: triggerName,
            url: s,
            status: reportedStatus,
            reason: reason,
            elapsedMs: elapsed
          });
        }
      });
    } else if (isQuotaModel && (status === 400 || status === 401 || status === 404 || status === 502 || status === 503 || status === 504)) {
      dispatchHealerAnomaly({
        trigger: 'rpc_http_' + status,
        url: s,
        status: status,
        reason: (resp && resp.statusText) || ('HTTP ' + status),
        elapsedMs: elapsed
      });
    }
    return resp;
  }, function (err) {
    settled = true;
    if (timer) clearTimeout(timer);
    var elapsed = Date.now() - startedAt;
    var isAbort = err && (err.name === 'AbortError' || String(err).indexOf('AbortError') !== -1);
    if (isQuotaModel && !isAbort && !(signal && signal.aborted)) {
      dispatchHealerAnomaly({
        trigger: 'rpc_network_error',
        url: s,
        status: 0,
        reason: (err && err.message) ? err.message : String(err || 'Network error'),
        elapsedMs: elapsed
      });
    }
    throw err;
  });
}

function isZeroGenGuardActive() {
  if (global.__AGY_ZERO_GEN_GUARD__ === true) return true;
  try {
    if (typeof global.localStorage !== 'undefined' && global.localStorage &&
        typeof global.localStorage.getItem === 'function') {
      return global.localStorage.getItem('agy_zero_gen_guard') === '1';
    }
  } catch (_) {}
  return false;
}

function isBlockedGenerationUrl(url) {
  if (!url) return false;
  var s = String(url);
  return ZERO_GEN_EXACT_RE.test(s) || ZERO_GEN_VERB_RE.test(s);
}

// RPC path (no leading slash) when `url` is a file:// or relative ConnectRPC
// URL; null for anything else (http(s), blob, data, static assets).
function rpcPathFrom(url) {
  if (!url) return null;
  var s = String(url);
  if (/^(https?|blob|data|wss?|chrome-extension):/i.test(s)) return null;
  var best = -1;
  for (var i = 0; i < RPC_MARKERS.length; i++) {
    var at = s.indexOf(RPC_MARKERS[i]);
    if (at >= 0 && (best === -1 || at < best)) best = at;
  }
  if (best === -1) return null;
  return s.slice(best).replace(/^\/+/, '') || null;
}

function installFetchRewrite() {
  if (global.__AG_FETCH_REWRITE__ || typeof global.fetch !== 'function') return;
  var origFetch = global.fetch.bind(global);

  function createAbortError(reason) {
    if (reason instanceof Error) return reason;
    if (typeof DOMException === 'function') {
      return new DOMException(String(reason || 'The operation was aborted.'), 'AbortError');
    }
    var err = new Error(String(reason || 'The operation was aborted.'));
    err.name = 'AbortError';
    return err;
  }

  function isAbortedSignal(signal) {
    return !!(signal && signal.aborted);
  }

  function fetchWithStartupRetry(u, opts, retries) {
    var signal = opts && opts.signal;
    if (isAbortedSignal(signal)) {
      return Promise.reject(createAbortError(signal.reason));
    }
    return origFetch(u, opts).catch(function (err) {
      if (isAbortedSignal(signal) || (err && err.name === 'AbortError')) {
        throw err;
      }
      // A failed fetch may already have reached the core. Never replay writes,
      // streams or generation; only the explicit read-only status allowlist is safe.
      var method = String((opts && opts.method) || 'GET').toUpperCase();
      if (retries > 0 && QUOTA_MODEL_RPC_RE.test(String(u))
          && (method === 'GET' || method === 'POST')) {
        return new Promise(function (resolve, reject) {
          var timer = null;
          var onAbort = null;
          function cleanup() {
            if (signal && onAbort && typeof signal.removeEventListener === 'function') {
              try { signal.removeEventListener('abort', onAbort); } catch (_) {}
            }
          }
          if (signal && typeof signal.addEventListener === 'function') {
            onAbort = function () {
              if (timer !== null) clearTimeout(timer);
              cleanup();
              reject(createAbortError(signal.reason));
            };
            signal.addEventListener('abort', onAbort, { once: true });
          }
          timer = setTimeout(function () {
            cleanup();
            if (isAbortedSignal(signal)) {
              reject(createAbortError(signal.reason));
              return;
            }
            fetchWithStartupRetry(u, opts, retries - 1).then(resolve, reject);
          }, 120);
        });
      }
      throw err;
    });
  }

  global.fetch = function (resource, init) {
    try {
      var rawUrl = typeof resource === 'string'
        ? resource
        : (resource && typeof resource === 'object' && typeof resource.url === 'string' ? resource.url : '');
      if (isZeroGenGuardActive() && isBlockedGenerationUrl(rawUrl)) {
        if (!Array.isArray(global.__agyZeroGenBlocked)) {
          global.__agyZeroGenBlocked = [];
        }
        global.__agyZeroGenBlocked.push(rawUrl);
        return Promise.reject(new Error('Generation blocked by local zero-gen guard: ' + rawUrl));
      }

      // Request object: rebuild against the core origin, keep method/body/signal.
      if (resource && typeof resource === 'object' && typeof resource.url === 'string') {
        var rpath = rpcPathFrom(resource.url);
        if (rpath) {
          try {
            var targetUrl = appendCsrfQuery(coreBase() + '/' + rpath);
            var reqMethod = resource.method || (init && init.method) || 'POST';
            var reqHeaders = new Headers(resource.headers || (init && init.headers) || {});
            var reqSignal = (init && init.signal !== undefined) ? init.signal : resource.signal;
            ensureCsrf(reqHeaders);

            if (isAbortedSignal(reqSignal)) {
              return Promise.reject(createAbortError(reqSignal.reason));
            }

            var bodyPromise;
            if (init && init.body !== undefined) {
              bodyPromise = Promise.resolve(init.body);
            } else {
              try {
                bodyPromise = resource.clone().arrayBuffer().then(function (buf) {
                  return buf.byteLength > 0 ? buf : undefined;
                }).catch(function () { return undefined; });
              } catch (e) {
                bodyPromise = Promise.resolve(undefined);
              }
            }

            return bodyPromise.then(function (bodyData) {
              var nextOpts = {
                method: reqMethod,
                headers: reqHeaders,
                body: bodyData,
                credentials: 'omit'
              };
              if (reqSignal) {
                nextOpts.signal = reqSignal;
              }
              return observeQuotaModelFetch(targetUrl, fetchWithStartupRetry(targetUrl, nextOpts, 30), nextOpts.signal);
            });
          } catch (e) { warn('fetch rewrite (Request)', e); }
        }
        return observeQuotaModelFetch(resource && resource.url ? resource.url : String(resource || ''), origFetch(resource, init), init && init.signal);
      }

      // String URL: the Connect/grpc-web transport's common path.
      if (typeof resource === 'string') {
        var path = rpcPathFrom(resource);
        if (path) {
          var url = appendCsrfQuery(coreBase() + '/' + path);
          var headers = new Headers((init && init.headers) || {});
          ensureCsrf(headers);
          var next = {};
          if (init) {
            for (var k in init) {
              if (Object.prototype.hasOwnProperty.call(init, k)) next[k] = init[k];
            }
          }
          next.headers = headers;

          return observeQuotaModelFetch(url, fetchWithStartupRetry(url, next, 30), next.signal);
        }
      }
    } catch (e) { warn('fetch rewrite', e); }
    return observeQuotaModelFetch(String(resource || ''), origFetch(resource, init), init && init.signal);
  };
  global.__AG_FETCH_REWRITE__ = true;
}

installFetchRewrite();
