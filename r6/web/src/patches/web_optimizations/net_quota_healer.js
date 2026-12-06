/**
 * patches/web_optimizations/net_quota_healer.js
 *
 * Auto-Diagnostics & Self-Healing Module (State Machine + Backoff + Level 1-4 UI)
 * for Antigravity Android (WebView Chromium 110+ compatible).
 *
 * Strictly read-only verification RPCs only (GetUserStatus / RetrieveUserQuotaSummary / GetAuthStatus);
 * preserves all user credentials, system prompts, and personal preferences during L3 purge.
 */
function __agyInitNetQuotaHealer() {
  'use strict';

  var root = typeof window === 'object' ? window : globalThis;
  if (root.__agyNetQuotaHealer && root.__agyNetQuotaHealer.__installed) {
    return root.__agyNetQuotaHealer;
  }

  // Installed before deferred main.js registers global shortcuts.
  var activeNavigationGuard = null;
  var blockingEvents = ['click','pointerdown','touchstart','touchmove','wheel','keydown','keyup','focusin','submit'];
  if (typeof document !== 'undefined' && typeof root.addEventListener === 'function') {
    blockingEvents.forEach(function (name) {
      root.addEventListener(name, function (event) {
        if (activeNavigationGuard) activeNavigationGuard(event);
      }, {capture:true,passive:false});
    });
  }

  var STATES = {
    IDLE: 'IDLE',
    DETECTING: 'DETECTING',
    HEALING_L1: 'HEALING_L1',
    HEALING_L2: 'HEALING_L2',
    HEALING_L3: 'HEALING_L3',
    FAILED_L4: 'FAILED_L4',
    RECOVERED: 'RECOVERED'
  };

  var VALID_TRANSITIONS = {
    IDLE: ['DETECTING', 'RECOVERED'],
    DETECTING: ['HEALING_L1', 'HEALING_L2', 'HEALING_L3', 'FAILED_L4', 'RECOVERED', 'IDLE'],
    HEALING_L1: ['HEALING_L2', 'FAILED_L4', 'RECOVERED', 'IDLE'],
    HEALING_L2: ['HEALING_L3', 'FAILED_L4', 'RECOVERED', 'IDLE'],
    HEALING_L3: ['FAILED_L4', 'RECOVERED', 'IDLE'],
    FAILED_L4: ['DETECTING', 'RECOVERED', 'IDLE'],
    RECOVERED: ['DETECTING', 'IDLE']
  };

  var AUDIT_STORAGE_KEY = 'agy_net_heal_audit_v1';
  var PROTECTED_LS_PREFIXES = [
    'agy_settings_ui',
    'agy_system_prompts',
    'agy_i18n',
    'agy_workspaces',
    'agy_tasks',
    'agy_theme',
    'agy_usage_preferences',
    'agy_account',
    'auth',
    'token',
    'session',
    'oauth'
  ];

  var TRANSIENT_LS_RE = /(?:^|[._-])(quota|model|models|model_configs|entitlement|route|routing|command_models|network_cache|rpc_cache)(?:[._-]|$)/i;

  function curLang() {
    try {
      if (root.__agI18n && typeof root.__agI18n.getLang === 'function') {
        return root.__agI18n.getLang() || 'en';
      }
    } catch (_) {}
    return 'zh-TW';
  }

  function t(en, zhHant) {
    try {
      if (root.__agI18n && typeof root.__agI18n.t === 'function') {
        return root.__agI18n.t(en, zhHant);
      }
    } catch (_) {}
    return /^zh/i.test(curLang()) ? zhHant : en;
  }

  function isProtectedStorageKey(key) {
    var k = String(key || '').toLowerCase();
    if (!k) return true;
    if (k === AUDIT_STORAGE_KEY) return true;
    if (k.indexOf('preference') !== -1 || k.indexOf('theme') !== -1 || k.indexOf('prompt') !== -1) {
      return true;
    }
    for (var i = 0; i < PROTECTED_LS_PREFIXES.length; i++) {
      if (k.indexOf(PROTECTED_LS_PREFIXES[i]) === 0 || k.indexOf(':' + PROTECTED_LS_PREFIXES[i]) !== -1) {
        return true;
      }
    }
    return false;
  }

  function computeBackoffMs(attemptIndex, baseMs, maxMs, rngFn) {
    var idx = Math.max(0, Number(attemptIndex) || 0);
    var base = Math.max(50, Number(baseMs) || 800);
    var cap = Math.max(base, Number(maxMs) || 15000);
    var exp = Math.min(cap, base * Math.pow(2, idx));
    var rand = typeof rngFn === 'function' ? Number(rngFn()) : Math.random();
    if (!Number.isFinite(rand)) rand = 0.5;
    var jitterFactor = 0.8 + (Math.max(0, Math.min(1, rand)) * 0.4); // +/- 20%
    return Math.round(exp * jitterFactor);
  }

  function getNativeBridge() {
    try {
      return root.Android || root.AndroidBridge || root.AntigravityBridge || null;
    } catch (_) {
      return null;
    }
  }

  function getNativeBridgeToken() {
    try {
      if (typeof root.__AG_NATIVE_BRIDGE_TOKEN__ === 'string' && root.__AG_NATIVE_BRIDGE_TOKEN__) {
        return root.__AG_NATIVE_BRIDGE_TOKEN__;
      }
      if (typeof root.__AG_NATIVE_TOKEN__ === 'string' && root.__AG_NATIVE_TOKEN__) {
        return root.__AG_NATIVE_TOKEN__;
      }
    } catch (_) {}
    return '';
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

  function invokeNativeAsync(methodName, argVal, emptyFallback, timeoutMs) {
    return new Promise(function (resolve) {
      var bridge = getNativeBridge();
      var token = getNativeBridgeToken();
      if (!bridge || typeof bridge[methodName] !== 'function' || !token) {
        resolve(emptyFallback);
        return;
      }
      ensureEnvCbDispatcher();
      var reqId = 'nh_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      var timer = null;
      var settled = false;
      function cleanup(res) {
        if (settled) return;
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (root.__agyEnvCbs && root.__agyEnvCbs[reqId]) {
          delete root.__agyEnvCbs[reqId];
        }
        try {
          if (root.removeEventListener) root.removeEventListener('agy-env-result', onRes);
        } catch (_) {}
        resolve(res || emptyFallback);
      }
      function parseVal(raw) {
        if (typeof raw === 'string') {
          try { return JSON.parse(raw); } catch (_) { return { ok: false, raw: raw }; }
        }
        return raw || emptyFallback;
      }
      function onRes(ev) {
        var d = ev && ev.detail;
        if (!d || d.reqId !== reqId) return;
        cleanup(parseVal(d.result));
      }
      root.__agyEnvCbs[reqId] = function (res) { cleanup(res); };
      if (root.addEventListener) root.addEventListener('agy-env-result', onRes);
      timer = setTimeout(function () {
        cleanup(Object.assign({}, emptyFallback, { error: 'Native bridge timeout: ' + methodName }));
      }, timeoutMs || 30000);
      try {
        bridge[methodName](token, argVal, reqId);
      } catch (err) {
        cleanup(Object.assign({}, emptyFallback, {
          error: String((err && err.message) || err || 'Native invocation failed')
        }));
      }
    });
  }

  function callNativeBridge(methodName, arg0) {
    var payload = typeof arg0 === 'string' ? arg0 : JSON.stringify(arg0 || {});
    return invokeNativeAsync(methodName, payload, { ok: false, error: 'Native healing bridge unavailable' }, 45000);
  }

  function callNativeIntBridge(methodName, intVal) {
    return invokeNativeAsync(methodName, Number(intVal) || 20, { ok: false, events: [] }, 15000);
  }

  function buildRpcHeaders() {
    var headers = { 'Content-Type': 'application/json' };
    try {
      var csrf = (typeof root.__AG_CSRF__ === 'string' && root.__AG_CSRF__)
        || (typeof root.__AG_CSRF_TOKEN__ === 'string' && root.__AG_CSRF_TOKEN__)
        || '';
      if (csrf) {
        headers['X-Codeium-Csrf-Token'] = csrf;
      }
    } catch (_) {}
    return headers;
  }

  function readErrorSnippetSafe(resp) {
    if (typeof root.__agyReadRpcErrorSnippet === 'function') {
      return root.__agyReadRpcErrorSnippet(resp, 512, 2000);
    }
    // Missing diagnostics must not turn into an unbounded body read.
    return Promise.resolve('');
  }

  function defaultProbeRpc(opts) {
    var fetchFn = typeof root.fetch === 'function' ? root.fetch.bind(root) : null;
    if (!fetchFn) {
      return Promise.resolve({ ok: false, unverified: true, status: 0, reason: 'Verification transport unavailable' });
    }
    var timeoutMs = (opts && opts.timeoutMs) || 5000;
    var controller = typeof root.AbortController === 'function' ? new root.AbortController() : null;
    var timer = null;
    var reqOpts = {
      method: 'POST',
      headers: buildRpcHeaders(),
      body: '{}'
    };
    if (controller) {
      reqOpts.signal = controller.signal;
      timer = setTimeout(function () {
        try { controller.abort(); } catch (_) {}
      }, timeoutMs);
    }
    // Strict read-only endpoints only (GetUserStatus + RetrieveUserQuotaSummary); zero generation requests.
    function checkResponse(resp) {
      if (!resp || !resp.ok) {
        return readErrorSnippetSafe(resp).then(function (snippet) {
          return { ok: false, status: (resp && resp.status) || 0,
            reason: snippet || (resp && resp.statusText) || 'Quota RPC HTTP error' };
        });
      }
      if (typeof root.__agyReadQuotaRpcOutcome !== 'function') {
        return Promise.resolve({ ok: false, unverified: true, status: 0, reason: 'RPC envelope verifier unavailable' });
      }
      return root.__agyReadQuotaRpcOutcome(resp, timeoutMs);
    }
    return fetchFn('/exa.language_server_pb.LanguageServerService/GetUserStatus', reqOpts)
      .then(checkResponse).then(function (status) {
        if (!status.ok) return status;
        return fetchFn('/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary', reqOpts).then(checkResponse);
      }).then(function (outcome) {
        if (timer) clearTimeout(timer);
        return outcome;
      }).catch(function (err) {
        if (timer) clearTimeout(timer);
        return { ok: false, status: 0, reason: (err && err.name === 'AbortError')
          ? ('Verification timeout > ' + timeoutMs + 'ms')
          : ((err && err.message) || String(err || 'Network error')) };
      });
  }

  function defaultProbeAuthStatus(timeoutMs) {
    var fetchFn = typeof root.fetch === 'function' ? root.fetch.bind(root) : null;
    if (!fetchFn) {
      return Promise.resolve({ accountIneligible: false, authUiMessage: '' });
    }
    var ms = timeoutMs || 4000;
    var controller = typeof root.AbortController === 'function' ? new root.AbortController() : null;
    var timer = null;
    var reqOpts = {
      method: 'POST',
      headers: buildRpcHeaders(),
      body: '{}'
    };
    if (controller) {
      reqOpts.signal = controller.signal;
      timer = setTimeout(function () {
        try { controller.abort(); } catch (_) {}
      }, ms);
    }
    return fetchFn('/exa.language_server_pb.LanguageServerService/GetAuthStatus', reqOpts).then(function (resp) {
      if (timer) clearTimeout(timer);
      if (!resp || !resp.ok || typeof resp.json !== 'function') {
        return { accountIneligible: false, authUiMessage: '' };
      }
      return Promise.resolve(resp.json()).then(function (data) {
        var ar = (data && data.authResult) || {};
        var uiMsg = String(ar.uiMessage || '');
        var hasIneligible = (ar.ineligible && typeof ar.ineligible === 'object')
          || /UNSUPPORTED_LOCATION|not currently available in your location/i.test(uiMsg);
        return {
          accountIneligible: !!hasIneligible,
          authUiMessage: uiMsg,
          detectedLocation: detectedLocationInfo({detectedLocation: ar.ineligible && ar.ineligible.detectedLocation, authUiMessage: uiMsg})?.code || ''
        };
      }, function () {
        return { accountIneligible: false, authUiMessage: '' };
      });
    }, function () {
      if (timer) clearTimeout(timer);
      return { accountIneligible: false, authUiMessage: '' };
    });
  }

  function defaultIsSignedIn() {
    try {
      if (root.__AG_ACCOUNT_STATE__ && (root.__AG_ACCOUNT_STATE__.currentEmail || root.__AG_ACCOUNT_STATE__.signedIn)) {
        return true;
      }
      if (getNativeBridge() && getNativeBridgeToken()) {
        return true;
      }
      var ls = root.localStorage;
      if (ls) {
        for (var i = 0; i < ls.length; i++) {
          var k = ls.key(i);
          if (k && /account|oauth|auth/i.test(k)) {
            var v = ls.getItem(k);
            if (v && v.indexOf('@') !== -1) return true;
          }
        }
      }
    } catch (_) {}
    return false;
  }

  function inspectWebLocalStorage(ls) {
    var storage = ls || (typeof root.localStorage !== 'undefined' ? root.localStorage : null);
    var corruptKeys = [];
    var transientKeys = [];
    var protectedCount = 0;
    if (!storage) {
      return { healthy: true, corruptKeys: corruptKeys, transientKeys: transientKeys, protectedCount: 0 };
    }
    try {
      for (var i = 0; i < storage.length; i++) {
        var key = storage.key(i);
        if (!key) continue;
        if (isProtectedStorageKey(key)) {
          protectedCount++;
          continue;
        }
        if (TRANSIENT_LS_RE.test(key)) {
          transientKeys.push(key);
          var raw = storage.getItem(key);
          if (typeof raw === 'string') {
            var trimmed = raw.trim();
            if (trimmed.length === 0 || (trimmed[0] === '{' || trimmed[0] === '[')) {
              try {
                if (trimmed.length === 0) throw new Error('empty');
                JSON.parse(trimmed);
              } catch (_) {
                corruptKeys.push(key);
              }
            }
          }
        }
      }
    } catch (_) {}
    return {
      healthy: corruptKeys.length === 0,
      corruptKeys: corruptKeys,
      transientKeys: transientKeys,
      protectedCount: protectedCount
    };
  }

  function purgeWebTransientStorage(ls) {
    var storage = ls || (typeof root.localStorage !== 'undefined' ? root.localStorage : null);
    var removed = [];
    var preserved = [];
    if (!storage) return { removed: removed, preserved: preserved };
    var keys = [];
    try {
      for (var i = 0; i < storage.length; i++) {
        var k = storage.key(i);
        if (k) keys.push(k);
      }
      for (var j = 0; j < keys.length; j++) {
        var key = keys[j];
        if (isProtectedStorageKey(key)) {
          preserved.push(key);
          continue;
        }
        if (TRANSIENT_LS_RE.test(key)) {
          storage.removeItem(key);
          removed.push(key);
        }
      }
    } catch (_) {}
    return { removed: removed, preserved: preserved };
  }

  function buildGuidedMessage(diagnosis) {
    var rawCause = (diagnosis && diagnosis.rootCause) || 'UPSTREAM_UNREACHABLE';
    var cause = String(rawCause).toUpperCase();
    if (cause === 'ACCOUNT_LOCATION_INELIGIBLE') {
      return {
        title: t('Server Location Not Supported (UNSUPPORTED_LOCATION)', '服務端偵測地區不受支援（UNSUPPORTED_LOCATION）'),
        body: t(
          'The service returned UNSUPPORTED_LOCATION. Chat and other workspace functions are paused until access recovers. Check the server-reported location below and retry after resolving the connection or account access issue.',
          '服務端回報 UNSUPPORTED_LOCATION，已暫停聊天與其他工作區功能。請核對下方服務端提供的地區，在連線或帳戶存取問題解決後重試。'
        ),
        causeLabel: t('Location Access Restricted', '地區存取受限')
      };
    }
    if (cause === 'RPC_RESPONSE_UNVERIFIED') {
      return { title: t('Quota response could not be verified', '無法驗證額度回應'),
        body: t('The RPC response was incomplete, unsupported or exceeded validation limits. Recovery is not confirmed; further automatic auth/cache repairs have stopped.',
          'RPC 回應不完整、格式不支援或超過驗證上限，尚未確認恢復；已停止後續自動授權與快取修復。'),
        causeLabel: t('Unverified RPC response', 'RPC 回應尚未驗證') };
    }
    if (cause === 'SUBSCRIPTION_REQUIRED_403') {
      return {
        title: t('Product entitlement rejected (HTTP 403 #3501)', '產品資格被後端拒絕（HTTP 403 #3501）'),
        body: t(
          'The service returned SUBSCRIPTION_REQUIRED (#3501). A valid sign-in does not establish product entitlement. The response does not identify whether account eligibility, project context or entitlement synchronization is responsible. Automatic token refresh, cache clearing and session reset are not performed for this error.',
          '服務端回傳 SUBSCRIPTION_REQUIRED（#3501）。登入有效不等於具備產品資格；目前回應未能區分帳戶資格、專案上下文或權益同步問題。此錯誤不會自動刷新權杖、清除快取或重置會話。'
        ),
        causeLabel: t('License / Account Tier (#3501)', '授權或帳戶類型不符（#3501）')
      };
    }
    if (cause === 'PROXY_ISOLATION' || cause === 'PROXY_UNREACHABLE' || cause === 'PROXY_BYPASS_ISOLATION') {
      return {
        title: t('Core Engine Network Isolation Detected', '檢測到底層核心網路隔離'),
        body: t(
          'UI traffic can reach the network, but the Antigravity core service cannot connect to the quota server. Please verify your proxy app enables Global or Split-Tunnel routing for Antigravity.',
          '檢測到底層服務無法連接配額伺服器，請確認代理軟體已開啟全局/分流接管本應用（Antigravity）。'
        ),
        causeLabel: t('Proxy Split-Tunnel / Isolation', '代理分流未接管底層進程')
      };
    }
    if (cause === 'PROXY_DRIFT' || cause === 'CORE_PROXY_DRIFT' || cause === 'CORE_UNREACHABLE') {
      return {
        title: t('System Proxy Configuration Changed', '系統代理配置已變更或核心異常'),
        body: t(
          'Your VPN or system proxy changed and the core engine still cannot reach quota servers. Tap Retry Now to re-sync proxy routing.',
          '偵測到系統代理／VPN 節點變動或底層進程未回應。請確認代理節點可用後點擊「一鍵重試」。'
        ),
        causeLabel: t('Proxy Drift / Core Unreachable', '代理節點變動／核心未連通')
      };
    }
    if (cause === 'REGION_OR_ENDPOINT_404' || cause === 'REGION_OR_ENDPOINT_400'
        || cause === 'REGION_OR_ENTITLEMENT_403' || cause === 'REGION_OR_ENDPOINT_MISMATCH') {
      return {
        title: t('Quota Endpoint or Region Unavailable (400/403/404)', '配額端點或節點地區不受支援（400/403/404）'),
        body: t(
          'Your current proxy exit IP or project entitlement returned HTTP 400/403/404. Switch to a supported region node, then tap Retry Now or reset your session.',
          '目前代理節點地區或帳號專案路由回傳 400/403/404。請切換至支援地區的代理節點後點擊「一鍵重試」，或嘗試重置會話重新登入。'
        ),
        causeLabel: t('Region / Endpoint Mismatch', '節點地區或配額端點異常')
      };
    }
    if (cause === 'AUTH_EXPIRED_401' || cause === 'AUTH_TOKEN_EXPIRED_NO_REFRESH') {
      return {
        title: t('Session Expired & Cannot Auto-Refresh', '登入會話已過期且無法靜默更新'),
        body: t(
          'Your OAuth token expired or lacks a refresh token. Tap Reset Session to sign in again cleanly without losing local preferences.',
          '目前帳戶授權已失效或缺乏 Refresh Token。請點擊「重置會話（重新登入）」，此操作不會清除您的系統提示詞與個人偏好。'
        ),
        causeLabel: t('OAuth Session Expired', '憑證過期')
      };
    }
    if (cause === 'CACHE_CORRUPTED' || cause === 'LOCAL_CACHE_CORRUPT') {
      return {
        title: t('Local Quota Cache Damaged', '本機配額快取異常'),
        body: t(
          'Corrupted quota cache was cleared, yet the quota server still did not respond. Please verify network/proxy access and retry.',
          '已嘗試清理損毀的本機配額快取，但伺服器仍未正常回應。請確認代理連線正常後點擊「一鍵重試」。'
        ),
        causeLabel: t('Cache Corruption & Unreachable', '快取損毀／連線失敗')
      };
    }
    return {
      title: t('Unable to Load Quota & Model List', '無法載入配額與模型列表'),
      body: t(
        'Automatic recovery across proxy rebind, silent token refresh, and cache cleanup could not restore quota access. Check your proxy node or reset your session.',
        '已完成代理重綁、靜默刷新與快取清理但仍無法恢復。請確認代理軟體已開啟全局/分流接管本應用，或重置會話重新登入。'
      ),
      causeLabel: t('Auto-Healing Exhausted', '三級自癒皆未恢復')
    };
  }

  function detectedLocationInfo(diagnosis) {
    var d = diagnosis || {}, session = d.session || {};
    var code = String(d.detectedLocation || session.detectedLocation || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) {
      var text = String(d.authUiMessage || session.authUiMessage || '') + '\n' + String(d.reason || '');
      var match = /detected\s+location\s*[:=]\s*([A-Z]{2})\b/i.exec(text);
      code = match ? match[1].toUpperCase() : '';
    }
    if (!code) return null;
    var name = code;
    try {
      if (typeof Intl !== 'undefined' && Intl.DisplayNames) name = new Intl.DisplayNames(['zh-Hant'], { type: 'region' }).of(code) || code;
    } catch (_) {}
    if (code === 'HK') name = '香港';
    if (code === 'MO') name = '澳門';
    return { code: code, name: name };
  }

  function createHealer(deps) {
    var d = deps || {};
    var bridge = d.bridge || {
      diagnose: function (p) { return callNativeBridge('netHealDiagnoseAsync', p); },
      level1: function (p) { return callNativeBridge('netHealLevel1ProxyAsync', p); },
      level2: function (p) { return callNativeBridge('netHealLevel2RefreshAsync', p); },
      level3: function (p) { return callNativeBridge('netHealLevel3PurgeCacheAsync', p); },
      resetSession: function (p) { return callNativeBridge('netHealResetSessionAsync', p); },
      getLogs: function (limit) { return callNativeIntBridge('netHealGetLogsAsync', limit || 20); }
    };
    var rawProbeRpc = d.probeRpc || defaultProbeRpc;
    function probeRpc(opts) {
      return Promise.resolve().then(function () { return rawProbeRpc(opts); }).then(function (outcome) {
        if (outcome && outcome.unverified) {
          var error = new Error(outcome.reason || 'RPC response could not be validated');
          error.code = 'AGY_RPC_UNVERIFIED'; throw error;
        }
        return outcome;
      });
    }
    var probeAuthStatus = d.probeAuthStatus || defaultProbeAuthStatus;
    var isSignedIn = d.isSignedIn || defaultIsSignedIn;
    var storage = d.storage || (typeof root.localStorage !== 'undefined' ? root.localStorage : null);
    var sleepFn = d.sleepFn || function (ms) {
      return new Promise(function (resolve) { setTimeout(resolve, Math.max(0, ms)); });
    };
    var nowFn = d.nowFn || function () { return Date.now(); };
    var rngFn = d.rngFn || Math.random;
    var baseBackoffMs = typeof d.baseBackoffMs === 'number' ? d.baseBackoffMs : 600;
    var maxBackoffMs = typeof d.maxBackoffMs === 'number' ? d.maxBackoffMs : 8000;
    var cooldownMs = typeof d.cooldownMs === 'number' ? d.cooldownMs : 12000;
    var enableUi = d.enableUi !== undefined ? !!d.enableUi : (typeof document !== 'undefined');

    var state = {
      status: STATES.IDLE,
      consecutiveFailures: 0,
      cooldownUntilMs: 0,
      lastSessionId: '',
      lastTrigger: '',
      lastDiagnosis: null,
      recoveredByLevel: null,
      timeline: []
    };
    var inFlightPromise = null;
    var inFlightEpoch = null;
    var coldStartChecked = false;
    var liveQuotaHealth = null;
    var lastRealFailureAt = 0;
    function recentLiveQuota() {
      return liveQuotaHealth && liveQuotaHealth.epoch === (Number(root.__agyAccountEpoch) || 0)
        && nowFn() >= liveQuotaHealth.at && nowFn() - liveQuotaHealth.at < 30000;
    }
    function acceptLiveQuota(ev) {
      if (!ev || ev.envelopeVerified !== true || ev.quotaDataValid !== true || Number(ev.status) !== 200
          || !/\/RetrieveUserQuotaSummary(?:$|\?)/i.test(String(ev.url || ''))
          || ev.accountEpoch !== (Number(root.__agyAccountEpoch) || 0)
          || !Number.isFinite(ev.requestStartedAt) || (lastRealFailureAt > 0 && ev.requestStartedAt <= lastRealFailureAt)) return false;
      liveQuotaHealth = {epoch:ev.accountEpoch, at:nowFn()};
      return true;
    }

    var fallbackVisible = false;
    var bannerEl = null;
    var releaseBlocker = null;

    function transition(nextState) {
      var allowed = VALID_TRANSITIONS[state.status] || [];
      if (state.status !== nextState && allowed.indexOf(nextState) === -1) {
        return false;
      }
      state.status = nextState;
      emitStateEvent();
      return true;
    }

    function appendAudit(entry) {
      var rec = {
        ts: new Date(nowFn()).toISOString(),
        sessionId: entry.sessionId || state.lastSessionId || '',
        trigger: entry.trigger || '',
        level: entry.level || '',
        action: entry.action || '',
        outcome: entry.outcome || '',
        detail: entry.detail || ''
      };
      state.timeline.push(rec);
      if (state.timeline.length > 60) {
        state.timeline = state.timeline.slice(-60);
      }
      if (storage) {
        try {
          var existing = [];
          var raw = storage.getItem(AUDIT_STORAGE_KEY);
          if (raw) existing = JSON.parse(raw);
          if (!Array.isArray(existing)) existing = [];
          existing.push(rec);
          if (existing.length > 60) existing = existing.slice(-60);
          storage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(existing));
        } catch (_) {}
      }
    }

    function emitStateEvent() {
      try {
        if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
          root.dispatchEvent(new root.CustomEvent('agy:healer-state', {
            detail: getSnapshot()
          }));
        }
      } catch (_) {}
    }

    function getSnapshot() {
      return {
        status: state.status,
        consecutiveFailures: state.consecutiveFailures,
        cooldownUntilMs: state.cooldownUntilMs,
        lastSessionId: state.lastSessionId,
        lastTrigger: state.lastTrigger,
        lastDiagnosis: state.lastDiagnosis,
        recoveredByLevel: state.recoveredByLevel,
        fallbackVisible: fallbackVisible,
        timeline: state.timeline.slice(-20)
      };
    }

    function dismissFallbackUI() {
      fallbackVisible = false;
      if (releaseBlocker) { releaseBlocker(); releaseBlocker = null; }
      if (bannerEl && bannerEl.parentNode) {
        try { bannerEl.parentNode.removeChild(bannerEl); } catch (_) {}
      }
      bannerEl = null;
    }

    function isDarkTheme() {
      try {
        var de = document.documentElement;
        return !!(de && (de.classList.contains('dark') || (de.getAttribute('data-theme') || '').toLowerCase() === 'dark'));
      } catch (_) {
        return true;
      }
    }

    function mountBlockingPage(card) {
      var records = new Map(), host = null, oldPosition = '', oldIsolation = '', disposed = false;
      var css = document.createElement('style');
      css.textContent = '[data-agy-heal-inert]{pointer-events:none!important}';
      (document.head || document.body).appendChild(css);
      document.documentElement.classList.add('agy-net-blocked');
      function restore(node, attrs) {
        ['inert','aria-hidden','data-agy-heal-inert'].forEach(function (key, i) {
          if (attrs[i] === null) node.removeAttribute(key); else node.setAttribute(key, attrs[i]);
        });
      }
      function sync() {
        if (disposed) return;
        var target = document.querySelector('[data-testid="agy-wb-main-content"]') || document.querySelector('main');
        if (!target) return;
        if (target !== host || card.parentNode !== target) {
          records.forEach(function (attrs, node) { restore(node, attrs); }); records.clear();
          if (host && host !== document.body) { host.style.position = oldPosition; host.style.isolation = oldIsolation; }
          host = target; oldPosition = host.style.position; oldIsolation = host.style.isolation;
          // Contain the page's z-index so external Settings dialogs remain above it.
          host.style.isolation = 'isolate';
          if (host !== document.body && getComputedStyle(host).position === 'static') host.style.position = 'relative';
          card.style.position = host === document.body ? 'fixed' : 'absolute';
          host.appendChild(card);
        }
        Array.prototype.forEach.call(host.children, function (sibling) {
          if (sibling === card || /^(SCRIPT|STYLE|LINK)$/.test(sibling.tagName)) return;
          if (!records.has(sibling)) records.set(sibling, ['inert','aria-hidden','data-agy-heal-inert'].map(function (a) { return sibling.getAttribute(a); }));
          if (!sibling.hasAttribute('inert')) sibling.setAttribute('inert', '');
          if (sibling.getAttribute('aria-hidden') !== 'true') sibling.setAttribute('aria-hidden', 'true');
          if (!sibling.hasAttribute('data-agy-heal-inert')) sibling.setAttribute('data-agy-heal-inert', '');
        });
      }
      function guard(event) {
        // The sidebar, Settings portals and application toolbar remain interactive.
        if (!host || !host.contains(event.target)) return;
        if (card.contains(event.target)) {
          if (event.type === 'keydown' || event.type === 'keyup') {
            event.stopImmediatePropagation();
          }
          return;
        }
        if (event.cancelable) event.preventDefault();
        event.stopImmediatePropagation();
      }
      var events = blockingEvents;
      activeNavigationGuard = guard;
      events.forEach(function (name) { document.addEventListener(name, guard, {capture:true,passive:false}); });
      sync();
      var observer = typeof MutationObserver === 'function' ? new MutationObserver(sync) : null;
      if (observer) observer.observe(document.body, {childList:true,subtree:true,attributes:true,attributeFilter:['inert','aria-hidden']});
      return function () {
        disposed = true; if (activeNavigationGuard === guard) activeNavigationGuard = null;
        if (observer) observer.disconnect();
        events.forEach(function (name) { document.removeEventListener(name, guard, true); });
        records.forEach(function (attrs, node) { restore(node, attrs); }); records.clear();
        if (host && host !== document.body) { host.style.position = oldPosition; host.style.isolation = oldIsolation; }
        document.documentElement.classList.remove('agy-net-blocked'); css.remove();
      };
    }

    function renderFallbackUI(diagnosis) {
      if (!enableUi || typeof document === 'undefined' || !document.body) {
        fallbackVisible = true;
        return;
      }
      fallbackVisible = true;
      dismissFallbackUI();
      fallbackVisible = true;

      var dark = isDarkTheme();
      var copy = buildGuidedMessage(diagnosis);
      var card = document.createElement('section');
      card.setAttribute('data-testid', 'agy-net-heal-banner');
      card.setAttribute('role', 'alert');
      card.setAttribute('aria-label', copy.title);
      card.setAttribute('tabindex', '-1');
      card.style.cssText = 'position:absolute;inset:0;z-index:99998;box-sizing:border-box;overflow:auto;display:flex;flex-direction:column;padding:clamp(20px,4vw,48px);font-family:system-ui,-apple-system,sans-serif;';
      card.style.background = dark ? '#080808' : '#FFFFFF';
      card.style.color = dark ? '#F4F4F5' : '#18181B';
      var content = document.createElement('div');
      content.style.cssText = 'width:100%;max-width:720px;margin:auto;flex:0 0 auto;min-width:0;overflow-wrap:anywhere;';
      card.appendChild(content);
      var topRow = document.createElement('div');
      topRow.style.display = 'flex';
      topRow.style.alignItems = 'center';
      topRow.style.justifyContent = 'space-between';
      topRow.style.gap = '8px';

      var pill = document.createElement('span');
      pill.textContent = t('Quota & Model Auto-Diagnostics', '配額與模型自動診斷') + ' · ' + copy.causeLabel;
      pill.style.fontSize = '11px';
      pill.style.fontWeight = '600';
      pill.style.padding = '3px 9px';
      pill.style.borderRadius = '9999px';
      pill.style.background = dark ? 'rgba(239, 68, 68, 0.16)' : 'rgba(220, 38, 38, 0.1)';
      pill.style.color = dark ? '#FCA5A5' : '#B91C1C';

      topRow.appendChild(pill);
      content.appendChild(topRow);

      var titleEl = document.createElement('div');
      titleEl.textContent = copy.title;
      titleEl.style.fontSize = 'clamp(22px,2.4vw,30px)';
      titleEl.style.fontWeight = '600';
      titleEl.style.marginTop = '20px';
      titleEl.style.lineHeight = '1.35';
      content.appendChild(titleEl);

      var bodyEl = document.createElement('p');
      bodyEl.textContent = copy.body;
      bodyEl.style.fontSize = '15px';
      bodyEl.style.lineHeight = '1.5';
      bodyEl.style.margin = '6px 0 12px 0';
      bodyEl.style.color = dark ? '#D1D5DB' : '#374151';
      content.appendChild(bodyEl);
      var location = detectedLocationInfo(diagnosis);
      var locationEl = document.createElement('p');
      locationEl.setAttribute('data-testid', 'agy-net-heal-location');
      locationEl.style.cssText = 'font-size:16px;line-height:1.6;margin:12px 0 24px;font-weight:500;';
      locationEl.textContent = location
        ? t('Detected location: ', '服務端偵測到不符合的地區：') + t(location.code, location.name + '（' + location.code + '）')
        : t('The server did not provide a detected location.', '服務端未提供具體地區。');
      if (location || (diagnosis && diagnosis.rootCause === 'ACCOUNT_LOCATION_INELIGIBLE')) content.appendChild(locationEl);

      var actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.flexWrap = 'wrap';
      actions.style.gap = '8px';

      var retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.setAttribute('data-testid', 'agy-net-heal-retry-btn');
      retryBtn.textContent = t('Retry Now', '一鍵重試');
      retryBtn.style.flex = '0 1 auto';
      retryBtn.style.minHeight = '44px';
      retryBtn.style.padding = '0 14px';
      retryBtn.style.borderRadius = '8px';
      retryBtn.style.border = 'none';
      retryBtn.style.background = 'var(--primary, #2D6CDF)';
      retryBtn.style.color = '#FFFFFF';
      retryBtn.style.fontSize = '13px';
      retryBtn.style.fontWeight = '600';
      retryBtn.style.cursor = 'pointer';
      retryBtn.onclick = function () {
        retryBtn.disabled = true;
        retryBtn.textContent = t('Retrying...', '正在重試診斷...');
        api.retryNow().then(function () {
          if (bannerEl) {
            retryBtn.disabled = false;
            retryBtn.textContent = t('Retry Now', '一鍵重試');
          }
        });
      };

      var resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.setAttribute('data-testid', 'agy-net-heal-reset-btn');
      resetBtn.textContent = t('Reset Session (Sign In Again)', '重置會話（重新登入）');
      resetBtn.style.flex = '0 1 auto';
      resetBtn.style.minHeight = '44px';
      resetBtn.style.padding = '0 14px';
      resetBtn.style.borderRadius = '9999px';
      resetBtn.style.border = dark ? '1px solid rgba(255,255,255,0.18)' : '1px solid rgba(17,24,39,0.18)';
      resetBtn.style.background = dark ? 'rgba(255,255,255,0.06)' : 'rgba(17,24,39,0.05)';
      resetBtn.style.color = dark ? '#F3F4F6' : '#111827';
      resetBtn.style.fontSize = '13px';
      resetBtn.style.fontWeight = '500';
      resetBtn.style.cursor = 'pointer';
      resetBtn.onclick = function () {
        resetBtn.disabled = true;
        api.resetSession().then(function () {
          resetBtn.disabled = false;
        });
      };

      actions.appendChild(retryBtn);
      var accountsBtn = document.createElement('button');
      accountsBtn.type = 'button';
      accountsBtn.setAttribute('data-testid', 'agy-net-heal-accounts-btn');
      accountsBtn.textContent = t('Manage Accounts', '帳號管理');
      accountsBtn.style.cssText = 'flex:0 1 auto;min-height:44px;padding:0 14px;border-radius:8px;border:1px solid var(--border,rgba(148,163,184,.2));background:var(--secondary,#242428);color:inherit;font-size:13px;font-weight:500;cursor:pointer;';
      accountsBtn.onclick = async function () {
        accountsBtn.disabled = true;
        try {
          var item = document.querySelector('[data-testid="settings-nav-item-Account"]');
          if (!item || !item.getBoundingClientRect().width) {
            var settings = document.querySelector('[data-testid="settings-button"]');
            if (!settings || settings.closest('[inert]')) throw Error('Settings unavailable');
            settings.click();
          }
          var until = Date.now() + 5000;
          while (Date.now() < until) {
            item = document.querySelector('[data-testid="settings-nav-item-Account"]');
            if (item && !item.closest('[inert]') && item.getBoundingClientRect().width > 0) { item.click(); return; }
            await new Promise(function(resolve) { setTimeout(resolve, 50); });
          }
          throw Error('Account settings unavailable');
        } catch (_) {
          accountsBtn.textContent = t('Open Settings → Accounts', '請開啟設定 → 帳戶');
        } finally { accountsBtn.disabled = false; }
      };
      actions.appendChild(accountsBtn);
      if (!diagnosis || !/^(SUBSCRIPTION_REQUIRED_403|ACCOUNT_LOCATION_INELIGIBLE)$/.test(diagnosis.rootCause)) actions.appendChild(resetBtn);
      content.appendChild(actions);

      var details = document.createElement('details');
      details.style.marginTop = '10px';
      var summary = document.createElement('summary');
      summary.textContent = t('Diagnostic Details & Recovery Log', '診斷詳情與修復紀錄');
      summary.style.fontSize = '12px';
      summary.style.cursor = 'pointer';
      summary.style.color = dark ? '#9CA3AF' : '#4B5563';
      summary.style.minHeight = '28px';
      summary.style.lineHeight = '28px';

      var pre = document.createElement('pre');
      pre.setAttribute('data-testid', 'agy-net-heal-log-pre');
      pre.style.margin = '6px 0 0 0';
      pre.style.padding = '8px';
      pre.style.borderRadius = '10px';
      pre.style.maxHeight = '140px';
      pre.style.overflow = 'auto';
      pre.style.fontSize = '11px';
      pre.style.lineHeight = '1.4';
      pre.style.whiteSpace = 'pre-wrap';
      pre.style.wordBreak = 'break-word';
      pre.style.background = dark ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.04)';
      pre.textContent = JSON.stringify({
        rootCause: diagnosis && diagnosis.rootCause,
        proxy: diagnosis && diagnosis.proxy,
        session: diagnosis && diagnosis.session,
        recentSteps: state.timeline.slice(-6)
      }, null, 2);

      details.ontoggle = function () {
        if (!details.open) return;
        bridge.getLogs(12).then(function (logRes) {
          if (logRes && logRes.ok && Array.isArray(logRes.events)) {
            pre.textContent = JSON.stringify({
              rootCause: diagnosis && diagnosis.rootCause,
              nativeLogs: logRes.events.slice(-8),
              webTimeline: state.timeline.slice(-6)
            }, null, 2);
          }
        });
      };

      details.appendChild(summary);
      details.appendChild(pre);
      content.appendChild(details);

      bannerEl = card;
      releaseBlocker = mountBlockingPage(card);
    }

    function finalizeRecovered(sessionId, trigger, level) {
      state.consecutiveFailures = 0;
      state.recoveredByLevel = level;
      state.cooldownUntilMs = 0;
      dismissFallbackUI();
      transition(STATES.RECOVERED);
      appendAudit({
        sessionId: sessionId,
        trigger: trigger,
        level: level,
        action: 'verifyQuotaAndModels',
        outcome: 'RECOVERED',
        detail: 'Quota & model endpoint verified after ' + level
      });
      try {
        if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
          root.dispatchEvent(new root.CustomEvent('agy:healer-recovered', {
            detail: { sessionId: sessionId, trigger: trigger, level: level }
          }));
        }
      } catch (_) {}
      transition(STATES.IDLE);
      return {
        ok: true,
        recovered: true,
        level: level,
        sessionId: sessionId,
        diagnosis: state.lastDiagnosis
      };
    }

    function verificationReadOnly() {
      if (root.__AGY_ZERO_GEN_GUARD__ === true) return true;
      try { return !!(root.localStorage && root.localStorage.getItem('agy_zero_gen_guard') === '1'); }
      catch (_) { return false; }
    }

    function assertHealingAllowed() {
      if (hasActiveTask()) { var active = new Error('Recovery deferred while a task is active'); active.code = 'AGY_TASK_ACTIVE'; throw active; }
      if (inFlightEpoch !== null && recentLiveQuota()) { var healthy = new Error("Live quota recovered during diagnostics"); healthy.code="AGY_LIVE_QUOTA_HEALTHY"; throw healthy; }
      if (inFlightEpoch !== null && inFlightEpoch !== (Number(root.__agyAccountEpoch) || 0)) { var changed = new Error("Account changed during diagnostics"); changed.code="AGY_ACCOUNT_CHANGED"; throw changed; }
      if (verificationReadOnly()) {
        var err = new Error('Recovery suspended by read-only verification');
        err.code = 'AGY_VERIFICATION_READ_ONLY';
        throw err;
      }
    }

    function suspendForVerification() {
      // Already-started native work is not interrupted; only subsequent steps stop.
      transition(STATES.IDLE);
      return { ok: false, skipped: true, reason: 'verification_read_only' };
    }

    function isLocationIneligible(status, reason, diagnosis, authInfo) {
      if (diagnosis && diagnosis.rootCause === 'ACCOUNT_LOCATION_INELIGIBLE') return true;
      if (authInfo && authInfo.accountIneligible) return true;
      return /UNSUPPORTED_LOCATION|not currently available in your location/i.test(String(reason || ''));
    }

    function blockLocationIneligible(sessionId, trigger, diagnosis) {
      state.lastDiagnosis = Object.assign({}, state.lastDiagnosis || {}, diagnosis || {}, {
        rootCause: 'ACCOUNT_LOCATION_INELIGIBLE', healthy: false
      });
      state.cooldownUntilMs = nowFn() + cooldownMs;
      transition(STATES.FAILED_L4);
      appendAudit({ sessionId: sessionId, trigger: trigger, level: 'L4',
        action: 'locationIneligible', outcome: 'BLOCKED',
        detail: 'Google account marked UNSUPPORTED_LOCATION server-side; L1-L3 skipped and session preserved' });
      renderFallbackUI(state.lastDiagnosis);
      try {
        if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
          root.dispatchEvent(new root.CustomEvent('agy:quota-load-halted', {
            detail: { sessionId: sessionId, diagnosis: state.lastDiagnosis }
          }));
        }
      } catch (_) {}
      return { ok: false, recovered: false, blocked: true, reason: 'account_location_ineligible',
        level: 'L4', sessionId: sessionId, diagnosis: state.lastDiagnosis };
    }

    function isEntitlementDenial(status, reason, diagnosis) {
      var st = Number(status);
      return !!(diagnosis && diagnosis.rootCause === 'SUBSCRIPTION_REQUIRED_403')
        || ((st === 403 || st === 500) && /SUBSCRIPTION_REQUIRED|#3501|PERMISSION_DENIED\s*\(code\s*403\)|valid license/i.test(String(reason || '')));
    }

    function blockEntitlement(sessionId, trigger, diagnosis) {
      state.lastDiagnosis = Object.assign({}, state.lastDiagnosis || {}, diagnosis || {}, {
        rootCause: 'SUBSCRIPTION_REQUIRED_403', healthy: false
      });
      state.cooldownUntilMs = nowFn() + cooldownMs;
      transition(STATES.FAILED_L4);
      appendAudit({ sessionId: sessionId, trigger: trigger, level: 'L4',
        action: 'entitlementRequired', outcome: 'BLOCKED',
        detail: 'Backend subscription denial; token, proxy, caches and session preserved' });
      renderFallbackUI(state.lastDiagnosis);
      try {
        if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
          root.dispatchEvent(new root.CustomEvent('agy:quota-load-halted', {
            detail: { sessionId: sessionId, diagnosis: state.lastDiagnosis }
          }));
        }
      } catch (_) {}
      return { ok: false, recovered: false, blocked: true, reason: 'entitlement_required',
        level: 'L4', sessionId: sessionId, diagnosis: state.lastDiagnosis };
    }

    function hasActiveTask() {
      try { return !!root.__agyTaskStore?.listTasks?.().some(function (task) {
        return task.runStatus === 'RUNNING' || task.runStatus === 'BUSY' || task.runStatus === 'CANCELING';
      }); } catch (_) { return true; }
    }

    function runPipeline(event) {
      if (hasActiveTask()) return Promise.resolve({ok:false,skipped:true,reason:'active_task'});
      // Verification must never turn an observed error into an auth/cache mutation.
      if (verificationReadOnly()) {
        return Promise.resolve({ ok: false, skipped: true, reason: 'verification_read_only' });
      }
      var ev = event || {};
      var trigger = String(ev.trigger || 'unknown');
      var rpcStatus = Number(ev.status) || 0;
      var rpcReason = String(ev.reason || '');
      var forceRun = !!ev.force;
      if (trigger === 'account_switch') { liveQuotaHealth = null; lastRealFailureAt = 0; }
      if (rpcStatus >= 400 || (trigger.indexOf('rpc_') === 0 && /error|timeout|failure/.test(trigger))) { liveQuotaHealth = null; lastRealFailureAt = nowFn(); }
      if (trigger === 'cold_start_signed_in' && recentLiveQuota()) return Promise.resolve({ok:true,skipped:true,reason:'live_quota_healthy'});
      var now = nowFn();

      if (!forceRun && state.cooldownUntilMs > now && trigger !== 'account_switch' && trigger !== 'manual_quota_refresh') {
        return Promise.resolve({
          ok: false,
          skipped: true,
          reason: 'cooldown_active',
          cooldownRemainingMs: state.cooldownUntilMs - now
        });
      }

      if (inFlightPromise) {
        return inFlightPromise;
      }

      var sessionId = 'heal_' + now + '_' + Math.random().toString(36).slice(2, 7);
      state.lastSessionId = sessionId;
      state.lastTrigger = trigger;
      state.recoveredByLevel = null;

      inFlightEpoch = Number(root.__agyAccountEpoch) || 0;
      inFlightPromise = (function () {
        transition(STATES.DETECTING);
        var lsHealth = inspectWebLocalStorage(storage);

        return Promise.resolve(probeAuthStatus(4000)).catch(function () {
          return { accountIneligible: false, authUiMessage: '' };
        }).then(function (authInfo) {
          assertHealingAllowed();
          if (trigger === 'cold_start_signed_in' && recentLiveQuota()) return {diag:{rootCause:'OK',healthy:true},authInfo:authInfo};
          return bridge.diagnose({
            sessionId: sessionId,
            trigger: trigger,
            httpStatus: rpcStatus,
            reason: rpcReason,
            accountIneligible: !!(authInfo && authInfo.accountIneligible),
            authUiMessage: (authInfo && authInfo.authUiMessage) || '',
            consecutiveFailures: state.consecutiveFailures,
            webCacheHealthy: lsHealth.healthy,
            webCorruptKeys: lsHealth.corruptKeys
          }).then(function (diag) {
            return { diag: diag, authInfo: authInfo };
          });
        }).then(function (pair) {
          if (trigger === 'cold_start_signed_in' && recentLiveQuota()) {
            state.consecutiveFailures = 0; state.cooldownUntilMs = 0; state.lastDiagnosis = null; dismissFallbackUI(); transition(STATES.IDLE);
            return {ok:true,healthy:true,reason:'live_quota_healthy'};
          }
          var diag = pair.diag;
          var authInfo = pair.authInfo;
          assertHealingAllowed();
          state.lastDiagnosis = Object.assign({}, diag || {}, {
            authUiMessage: (authInfo && authInfo.authUiMessage) || (diag && diag.session && diag.session.authUiMessage) || '',
            detectedLocation: (authInfo && authInfo.detectedLocation) || (diag && diag.detectedLocation) || (detectedLocationInfo({reason:rpcReason}) || {}).code || ''
          });
          var isDiagHealthy = !!(diag && (diag.healthy === true || diag.rootCause === 'OK'));
          appendAudit({
            sessionId: sessionId,
            trigger: trigger,
            level: 'DETECT',
            action: 'diagnostics',
            outcome: (isDiagHealthy && lsHealth.healthy) ? 'HEALTHY' : 'ANOMALY',
            detail: 'cause=' + ((diag && diag.rootCause) || 'unknown') + ' status=' + rpcStatus
              + ' webCorrupt=' + lsHealth.corruptKeys.length
          });

          // If passive check found system completely healthy and caller didn't report an error, verify & finish.
          if (isDiagHealthy && lsHealth.healthy && rpcStatus === 0 && trigger.indexOf('rpc_') !== 0 && !forceRun) {
            transition(STATES.IDLE);
            return { ok: true, recovered: false, healthy: true, level: null, sessionId: sessionId, diagnosis: diag };
          }

          state.consecutiveFailures += 1;
          if (isLocationIneligible(rpcStatus, rpcReason, diag, authInfo)) {
            return blockLocationIneligible(sessionId, trigger, diag);
          }
          if (isEntitlementDenial(rpcStatus, rpcReason, diag)) {
            return blockEntitlement(sessionId, trigger, diag);
          }

          function runLevel2AndBeyond(effStatus) {
            assertHealingAllowed();
            transition(STATES.HEALING_L2);
            return bridge.level2({
              sessionId: sessionId,
              trigger: trigger,
              httpStatus: effStatus
            }).then(function (l2Res) {
              assertHealingAllowed();
              appendAudit({
                sessionId: sessionId,
                trigger: trigger,
                level: 'L2',
                action: 'silentRefresh',
                outcome: (l2Res && l2Res.ok) ? 'APPLIED' : 'FAIL',
                detail: (l2Res && l2Res.refreshError) || ('tokenRefreshed=' + !!(l2Res && l2Res.tokenRefreshed))
              });
              return sleepFn(computeBackoffMs(1, baseBackoffMs, maxBackoffMs, rngFn));
            }).then(function () {
              assertHealingAllowed();
              return probeRpc({ level: 'L2', timeoutMs: 5000 });
            }).then(function (v2) {
              assertHealingAllowed();
              if (v2 && v2.ok) {
                return finalizeRecovered(sessionId, trigger, 'L2');
              }

              var st2 = (v2 && v2.status) || effStatus;
              if (isEntitlementDenial(st2, v2 && v2.reason)) {
                return blockEntitlement(sessionId, trigger);
              }
              appendAudit({
                sessionId: sessionId,
                trigger: trigger,
                level: 'L2',
                action: 'verify',
                outcome: 'STILL_FAILING',
                detail: 'status=' + st2 + ' reason=' + ((v2 && v2.reason) || '')
              });

              // Level 3: Targeted Cache Purge (strictly preserving credentials & preferences)
              var shouldPurge = state.consecutiveFailures >= 2 || !lsHealth.healthy || (v2 && !v2.ok);
              if (!shouldPurge) {
                return null;
              }
              transition(STATES.HEALING_L3);
              var lsPurged = purgeWebTransientStorage(storage);
              return bridge.level3({
                sessionId: sessionId,
                trigger: trigger,
                webPurgedKeys: lsPurged.removed
              }).then(function (l3Res) {
              assertHealingAllowed();
                appendAudit({
                  sessionId: sessionId,
                  trigger: trigger,
                  level: 'L3',
                  action: 'targetedCachePurge',
                  outcome: (l3Res && l3Res.ok) ? 'APPLIED' : 'FAIL',
                  detail: 'webRemoved=' + lsPurged.removed.length + ' webPreserved=' + lsPurged.preserved.length
                    + ' nativeRemoved=' + ((l3Res && l3Res.purgedCount) || 0)
                });
                return sleepFn(computeBackoffMs(2, baseBackoffMs, maxBackoffMs, rngFn));
              }).then(function () {
                assertHealingAllowed();
                return probeRpc({ level: 'L3', timeoutMs: 5000 });
              }).then(function (v3) {
              assertHealingAllowed();
                if (v3 && v3.ok) {
                  return finalizeRecovered(sessionId, trigger, 'L3');
                }
                appendAudit({
                  sessionId: sessionId,
                  trigger: trigger,
                  level: 'L3',
                  action: 'verify',
                  outcome: 'STILL_FAILING',
                  detail: 'status=' + ((v3 && v3.status) || st2) + ' reason=' + ((v3 && v3.reason) || '')
                });
                return null;
              });
            });
          }

          var pipelineChain;
          {
            // Level 1: Proxy / VPN Rebind + Connection Pool Reset (No logout)
            transition(STATES.HEALING_L1);
            pipelineChain = bridge.level1({ sessionId: sessionId, trigger: trigger }).then(function (l1Res) {
              if (l1Res && l1Res.deferred) { var deferred = new Error('Core restart deferred'); deferred.code = 'AGY_RESTART_DEFERRED'; throw deferred; }
              assertHealingAllowed();
              appendAudit({
                sessionId: sessionId,
                trigger: trigger,
                level: 'L1',
                action: 'proxyRebind',
                outcome: (l1Res && l1Res.ok) ? 'APPLIED' : 'ERROR',
                detail: (l1Res && l1Res.error) || ('restarted=' + !!(l1Res && l1Res.coreRestarted))
              });
              return sleepFn(computeBackoffMs(0, baseBackoffMs, maxBackoffMs, rngFn));
            }).then(function () {
              assertHealingAllowed();
              return probeRpc({ level: 'L1', timeoutMs: 5000 });
            }).then(function (v1) {
              assertHealingAllowed();
              if (v1 && v1.ok) {
                return finalizeRecovered(sessionId, trigger, 'L1');
              }

              var effStatus = (v1 && v1.status) || rpcStatus;
              if (isEntitlementDenial(effStatus, v1 && v1.reason)) {
                return blockEntitlement(sessionId, trigger);
              }
              appendAudit({
                sessionId: sessionId,
                trigger: trigger,
                level: 'L1',
                action: 'verify',
                outcome: 'STILL_FAILING',
                detail: 'status=' + effStatus + ' reason=' + ((v1 && v1.reason) || '')
              });

              return runLevel2AndBeyond(effStatus);
            });
          }

          return pipelineChain.then(function (resolvedResult) {
              assertHealingAllowed();
            if (resolvedResult && (resolvedResult.ok || resolvedResult.blocked)) {
              return resolvedResult;
            }
            // Level 4: Guided Fallback UI + halt infinite spinner
            state.cooldownUntilMs = nowFn() + cooldownMs;
            transition(STATES.FAILED_L4);
            appendAudit({
              sessionId: sessionId,
              trigger: trigger,
              level: 'L4',
              action: 'showFallbackUI',
              outcome: 'EXHAUSTED',
              detail: 'rootCause=' + ((state.lastDiagnosis && state.lastDiagnosis.rootCause) || 'unknown')
            });
            renderFallbackUI(state.lastDiagnosis);
            try {
              if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
                root.dispatchEvent(new root.CustomEvent('agy:quota-load-halted', {
                  detail: { sessionId: sessionId, diagnosis: state.lastDiagnosis }
                }));
              }
            } catch (_) {}
            return {
              ok: false,
              recovered: false,
              level: 'L4',
              sessionId: sessionId,
              diagnosis: state.lastDiagnosis
            };
          });
        }).catch(function (err) {
          if (err && err.code === 'AGY_LIVE_QUOTA_HEALTHY') {
            state.lastDiagnosis = null; state.consecutiveFailures = 0; state.cooldownUntilMs = 0; dismissFallbackUI();
            if (state.status !== STATES.IDLE && state.status !== STATES.RECOVERED) transition(STATES.RECOVERED);
            if (state.status === STATES.RECOVERED) transition(STATES.IDLE);
            return {ok:true,healthy:true,reason:'live_quota_healthy'};
          }
            if (err && err.code === 'AGY_TASK_ACTIVE') { transition(STATES.IDLE); return {ok:false,skipped:true,reason:'active_task'}; }
            if (err && err.code === 'AGY_RESTART_DEFERRED') { transition(STATES.IDLE); return {ok:false,skipped:true,reason:'core_restart_deferred'}; }
            if (verificationReadOnly() || (err && /^(AGY_VERIFICATION_READ_ONLY|AGY_ACCOUNT_CHANGED)$/.test(err.code))) return suspendForVerification();
          if (err && err.code === 'AGY_RPC_UNVERIFIED') state.lastDiagnosis = { rootCause: 'RPC_RESPONSE_UNVERIFIED', healthy: false };
          state.cooldownUntilMs = nowFn() + cooldownMs;
          transition(STATES.FAILED_L4);
          appendAudit({
            sessionId: sessionId,
            trigger: trigger,
            level: 'L4',
            action: 'pipelineError',
            outcome: 'ERROR',
            detail: String((err && err.message) || err || 'unknown error')
          });
          renderFallbackUI(state.lastDiagnosis);
          return {
            ok: false,
            recovered: false,
            level: 'L4',
            sessionId: sessionId,
            error: String((err && err.message) || err)
          };
        }).finally(function () {
          inFlightPromise = null; inFlightEpoch = null;
        });
      })();

      return inFlightPromise;
    }

    var api = {
      __installed: true,
      STATES: STATES,
      VALID_TRANSITIONS: VALID_TRANSITIONS,
      computeBackoffMs: computeBackoffMs,
      isProtectedStorageKey: isProtectedStorageKey,
      inspectWebLocalStorage: inspectWebLocalStorage,
      purgeWebTransientStorage: purgeWebTransientStorage,
      buildGuidedMessage: buildGuidedMessage,
      getSnapshot: getSnapshot,
      dismissFallbackUI: dismissFallbackUI,
      reportRpcAnomaly: function (ev) {
        return runPipeline(ev || { trigger: 'rpc_anomaly' });
      },
      noteAccountChanged: function () { liveQuotaHealth = null; lastRealFailureAt = 0; coldStartChecked = false; state.lastDiagnosis = null; state.consecutiveFailures = 0; state.cooldownUntilMs = 0; dismissFallbackUI(); },
      reportRpcSuccess: function (ev) {
        if (verificationReadOnly()) return;
        var quotaHealthy = acceptLiveQuota(ev);
        // A validated live quota body is stronger than a stale diagnostic; metadata alone is not.
        if (state.lastDiagnosis && state.lastDiagnosis.rootCause === 'ACCOUNT_LOCATION_INELIGIBLE' && !quotaHealthy) return;
        if (quotaHealthy) {
          state.consecutiveFailures = 0; state.cooldownUntilMs = 0; state.lastDiagnosis = null;
          dismissFallbackUI();
          if (!inFlightPromise) { if (state.status !== STATES.IDLE && state.status !== STATES.RECOVERED) transition(STATES.RECOVERED); if (state.status === STATES.RECOVERED) transition(STATES.IDLE); }
          return;
        }
        // UserStatus/loader can succeed with cached or empty tier information.
        // Only successful quota retrieval establishes recovery from a quota entitlement denial.
        if (state.lastDiagnosis && state.lastDiagnosis.rootCause === 'SUBSCRIPTION_REQUIRED_403'
            && !/\/RetrieveUserQuotaSummary(?:$|\?)/i.test(String(ev && ev.url || ''))) return;
        if (inFlightPromise) {
          return;
        }
        if (state.consecutiveFailures > 0 || fallbackVisible) {
          state.consecutiveFailures = 0;
          state.cooldownUntilMs = 0;
          dismissFallbackUI();
          if (state.status !== STATES.IDLE && state.status !== STATES.RECOVERED) {
            transition(STATES.RECOVERED);
          }
          if (state.status === STATES.RECOVERED) {
            transition(STATES.IDLE);
          }
        }
      },
      triggerColdStartCheck: function () {
        if (verificationReadOnly()) return Promise.resolve({ ok: false, skipped: true, reason: 'verification_read_only' });
        if (coldStartChecked) return Promise.resolve({ ok: true, skipped: true });
        coldStartChecked = true;
        if (recentLiveQuota()) return Promise.resolve({ok:true,skipped:true,reason:'live_quota_healthy'});
        if (!isSignedIn()) return Promise.resolve({ ok: true, skipped: true, reason: 'not_signed_in' });
        return Promise.resolve({ok:true,skipped:true,reason:'awaiting_functional_signal'});
      },
      retryNow: function () {
        if (verificationReadOnly()) return Promise.resolve({ ok: false, skipped: true, reason: 'verification_read_only' });
        state.cooldownUntilMs = 0;
        return runPipeline({ trigger: 'manual_retry', force: true });
      },
      triggerRefreshHealthCheck: function () {
        if (verificationReadOnly()) return Promise.resolve({ ok: false, skipped: true, reason: 'verification_read_only' });
        if (recentLiveQuota()) return Promise.resolve({ok:true,skipped:true,reason:'live_quota_healthy'});
        state.cooldownUntilMs = 0;
        return runPipeline({ trigger: 'manual_quota_refresh' });
      },
      resetSession: function () {
        if (verificationReadOnly()) return Promise.resolve({ ok: false, skipped: true, reason: 'verification_read_only' });
        return bridge.resetSession({ sessionId: state.lastSessionId, trigger: 'l4_user_click' });
      }
    };

    return api;
  }

  var singleton = createHealer();
  root.__agyNetQuotaHealer = singleton;

  if (Array.isArray(root.__AGY_EARLY_RPC_ANOMALIES__) && root.__AGY_EARLY_RPC_ANOMALIES__.length > 0) {
    var firstEarly = root.__AGY_EARLY_RPC_ANOMALIES__[0];
    root.__AGY_EARLY_RPC_ANOMALIES__.length = 0;
    setTimeout(function () {
      if (firstEarly && typeof singleton.reportRpcAnomaly === 'function') {
        singleton.reportRpcAnomaly(firstEarly);
      }
    }, 350);
  }

  if (typeof root.addEventListener === 'function') {
    root.addEventListener('agy:account-switched', function () {
      root.__agyAccountEpoch = (Number(root.__agyAccountEpoch) || 0) + 1;
      singleton.noteAccountChanged();
      singleton.triggerColdStartCheck();
    });
    root.addEventListener('agy:quota-refresh-requested', function () {
      singleton.triggerRefreshHealthCheck();
    });
    if (typeof document !== 'undefined') {
      var scheduleColdCheck = function () {
        setTimeout(function () { singleton.triggerColdStartCheck(); }, 1800);
      };
      if (document.readyState === 'complete') {
        scheduleColdCheck();
      } else {
        root.addEventListener('load', scheduleColdCheck, { once: true });
      }
    }
  }

  var exported = Object.assign({ createHealer: createHealer, detectedLocationInfo: detectedLocationInfo }, singleton);
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
  return singleton;
}

__agyInitNetQuotaHealer();
