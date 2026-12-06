/**
 * patches/web_optimizations/account_switcher.js
 *
 * Multi-Account Switcher & Google-style Account Chooser UI for Antigravity Android.
 * Reuses .agy-avatar-sub-ring, .agy-liquid-pro-badge, and .agy-card Settings styling,
 * while preserving all 11 Android native bridge methods and payloads.
 *
 * Exports window.__agyAccountSwitcher = { renderAccountManager(opts), callNative(method, payload), cacheAccountAvatar(email, picture), seedAvatarCacheFromAccounts(list) }
 * and window.__agyGetVaultAvatar(email).
 */
function __agyInitAccountSwitcher() {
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

  function t(en, zhHant) {
    try {
      if (window.__agI18n && typeof window.__agI18n.t === 'function') {
        return window.__agI18n.t(en, zhHant);
      }
    } catch (_) {}
    return en;
  }

  function detectLightTheme() {
    try {
      var docEl = document.documentElement;
      if (docEl && docEl.classList && docEl.classList.contains('light')) return true;
      if (docEl && docEl.classList && docEl.classList.contains('dark')) return false;
      if (document.body && document.body.classList && document.body.classList.contains('theme-light')) return true;
      if (docEl && docEl.style && docEl.style.colorScheme === 'light') return true;
    } catch (_) {}
    return false;
  }

  function getNativeBridge() {
    try {
      return window.Android || window.AndroidBridge || null;
    } catch (_) {
      return null;
    }
  }

  function ensureEnvCbDispatcher() {
    window.__agyEnvCbs = window.__agyEnvCbs || {};
    if (typeof window.__agyEnvCb !== 'function') {
      window.__agyEnvCb = function (id, raw) {
        var fn = window.__agyEnvCbs && window.__agyEnvCbs[id];
        if (fn) {
          delete window.__agyEnvCbs[id];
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
        var br = getNativeBridge();
        var tk = typeof window.__AG_NATIVE_BRIDGE_TOKEN__ === 'string' ? window.__AG_NATIVE_BRIDGE_TOKEN__ : '';
        var am = String(method || '');
        if (am && am.slice(-5) !== 'Async') am = am + 'Async';
        if (!br || typeof br[am] !== 'function') {
          resolve({ ok: false, unavailable: true, error: 'Native account bridge unavailable' });
          return;
        }
        ensureEnvCbDispatcher();
        var reqId = 'acct_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
        var settled = false;
        var timeoutMs = /refreshAllAccounts/i.test(am) ? 120000
          : /oauth|import|switch|refresh/i.test(am) ? 60000 : 25000;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          if (window.__agyEnvCbs && window.__agyEnvCbs[reqId]) {
            delete window.__agyEnvCbs[reqId];
          }
          resolve({ ok: false, timeout: true, error: t('Request timed out', '請求逾時') });
        }, timeoutMs);
        if (timer && typeof timer.unref === 'function') {
          timer.unref();
        }

        window.__agyEnvCbs[reqId] = function (res) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(res || { ok: false, error: 'Empty response' });
        };

        if (hasPayload) {
          var serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
          br[am](tk, serialized, reqId);
        } else {
          br[am](tk, reqId);
        }
      } catch (ex) {
        resolve({ ok: false, error: String(ex && ex.message ? ex.message : ex) });
      }
    });
  }

  function applyCsrfToken(token) {
    if (!token || typeof token !== 'string') return;
    try {
      window.__AG_CSRF__ = token;
      if (window.__APP_CONFIG__ && typeof window.__APP_CONFIG__ === 'object') {
        window.__APP_CONFIG__.csrfToken = token;
        window.__APP_CONFIG__.csrf_token = token;
      }
      if (typeof document !== 'undefined' && document.cookie !== undefined) {
        document.cookie = 'csrfToken=' + token + '; path=/; SameSite=Lax';
        document.cookie = 'csrf_token=' + token + '; path=/; SameSite=Lax';
      }
    } catch (_) {}
  }

  function copyToClipboard(text) {
    var str = String(text || '');
    if (!str) return Promise.resolve(false);
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).then(function () {
        return true;
      }).catch(function () {
        return fallbackCopy(str);
      });
    }
    return Promise.resolve(fallbackCopy(str));
  }

  function fallbackCopy(str) {
    try {
      if (typeof document === 'undefined' || !document.body) return false;
      var ta = document.createElement('textarea');
      ta.value = str;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      var ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (_) {
        ok = false;
      }
      document.body.removeChild(ta);
      return !!ok;
    } catch (_) {
      return false;
    }
  }

  function normalizeTier(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    var low = s.toLowerCase();
    if (/(?:^|[^a-z])ultra(?:$|[^a-z])/.test(low)) return 'Ultra';
    if (/(?:^|[^a-z])enterprise(?:$|[^a-z])/.test(low)) return 'Enterprise';
    if (/(?:^|[^a-z])pro(?:$|[^a-z])/.test(low)) return 'Pro';
    if (/(?:^|[^a-z])plus(?:$|[^a-z])/.test(low)) return 'Plus';
    if (/(?:^|[^a-z])free(?:$|[^a-z])/.test(low)) return 'Free';
    return s.length <= 16 ? s : '';
  }

  function hasHaloTier(tier) {
    return tier === 'Pro' || tier === 'Ultra' || tier === 'Plus';
  }

  function extractTierFromUserStatus(userStatus) {
    if (!userStatus) return '';
    var candidates = [
      userStatus.userTier && userStatus.userTier.id,
      userStatus.userTier && userStatus.userTier.description,
      userStatus.userTier && userStatus.userTier.name,
      userStatus.planStatus && userStatus.planStatus.planInfo && userStatus.planStatus.planInfo.planName
    ];
    for (var i = 0; i < candidates.length; i++) {
      var norm = normalizeTier(candidates[i]);
      if (norm) return norm;
    }
    return '';
  }

  var AVATAR_CACHE_PREFIX = 'agy_avatar_v1:';
  var vaultAvatarCache = Object.create(null);

  function getStorage() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    } catch (_) {}
    try {
      if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
    } catch (_) {}
    return null;
  }

  function normalizeAvatarEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function isSafeAvatarUrl(url) {
    if (typeof url !== 'string') return false;
    var s = url.trim();
    if (s.length <= 8) return false;
    if (s.slice(0, 8).toLowerCase() !== 'https://') return false;
    if (/[\s"'<>\\\x00-\x1f]/.test(s)) return false;
    return true;
  }

  function writeAvatarToCache(email, picture) {
    var em = normalizeAvatarEmail(email);
    if (!em || !isSafeAvatarUrl(picture)) return 0;
    var pic = picture.trim();
    var ls = getStorage();
    var prev = vaultAvatarCache[em] || '';
    if (!prev && ls) {
      try {
        prev = ls.getItem(AVATAR_CACHE_PREFIX + em) || '';
      } catch (_) {}
    }
    vaultAvatarCache[em] = pic;
    if (ls) {
      try {
        ls.setItem(AVATAR_CACHE_PREFIX + em, pic);
      } catch (_) {}
    }
    return prev !== pic ? 2 : 1;
  }

  function notifyAvatarCacheUpdated(emails) {
    if (!emails || !emails.length) return;
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('agy:avatar-cache-updated', {
          detail: { emails: emails.slice() }
        }));
      }
    } catch (_) {}
  }

  function cacheAccountAvatar(email, picture) {
    var status = writeAvatarToCache(email, picture);
    if (status === 2) {
      notifyAvatarCacheUpdated([normalizeAvatarEmail(email)]);
    }
    return status > 0;
  }

  function seedAvatarCacheFromAccounts(list) {
    if (!Array.isArray(list)) return 0;
    var seeded = 0;
    var changedEmails = [];
    for (var i = 0; i < list.length; i++) {
      var acct = list[i];
      if (!acct || typeof acct !== 'object') continue;
      var status = writeAvatarToCache(acct.email, acct.picture);
      if (status > 0) {
        seeded++;
        if (status === 2) {
          changedEmails.push(normalizeAvatarEmail(acct.email));
        }
      }
    }
    if (changedEmails.length > 0) {
      notifyAvatarCacheUpdated(changedEmails);
    }
    return seeded;
  }

  function seedAvatarCacheFromResponse(res) {
    if (!res || typeof res !== 'object') return 0;
    var count = 0;
    if (Array.isArray(res.accounts)) {
      count += seedAvatarCacheFromAccounts(res.accounts);
    }
    if (res.account && typeof res.account === 'object') {
      if (cacheAccountAvatar(res.account.email, res.account.picture)) {
        count++;
      }
    }
    return count;
  }

  function extractCachedAvatar(email) {
    var em = normalizeAvatarEmail(email);
    if (!em) return '';
    if (vaultAvatarCache[em] && isSafeAvatarUrl(vaultAvatarCache[em])) {
      return vaultAvatarCache[em];
    }
    var ls = getStorage();
    if (ls) {
      try {
        var stored = ls.getItem(AVATAR_CACHE_PREFIX + em) || '';
        if (isSafeAvatarUrl(stored)) {
          vaultAvatarCache[em] = stored.trim();
          return vaultAvatarCache[em];
        }
      } catch (_) {}
    }
    return '';
  }

  function fracToPct(v) {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v === 'object') {
      if (v.remainingFraction !== undefined) v = v.remainingFraction;
      else if (v.percentage !== undefined) v = v.percentage;
      else return null;
    }
    var n = Number(v);
    if (!Number.isFinite(n)) return null;
    if (n > 0 && n < 1) return Math.max(0, Math.min(100, Math.round(n * 100)));
    if (n === 1) return 100;
    return Math.max(0, Math.min(100, Math.round(n)));
  }

  function rawQuotaPct(v) {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v === 'object') {
      if (v.remainingFraction !== undefined) return fracToPct(v.remainingFraction);
      if (v.percentage !== undefined) v = v.percentage;
      else return null;
    }
    var n = Number(v);
    if (!Number.isFinite(n)) return null;
    if (n > 0 && n < 1) return Math.max(0, Math.min(100, Math.round(n * 100)));
    return Math.max(0, Math.min(100, Math.round(n)));
  }

  function extractLiveQuota(pools) {
    if (!pools) return null;
    var g5 = fracToPct(pools.gemini && pools.gemini.h5 && pools.gemini.h5.remainingFraction);
    var gw = fracToPct(pools.gemini && pools.gemini.weekly && pools.gemini.weekly.remainingFraction);
    var c5 = fracToPct(pools.thirdParty && pools.thirdParty.h5 && pools.thirdParty.h5.remainingFraction);
    var cw = fracToPct(pools.thirdParty && pools.thirdParty.weekly && pools.thirdParty.weekly.remainingFraction);
    if (g5 === null && gw === null && c5 === null && cw === null) return null;
    var out = {};
    if (g5 !== null) out.gemini5h = g5;
    if (gw !== null) out.geminiWeekly = gw;
    if (c5 !== null) out.claude5h = c5;
    if (cw !== null) out.claudeWeekly = cw;
    return out;
  }

  function avatarBgFor(seed) {
    var palette = ['#1a73e8', '#7c3aed', '#0891b2', '#188038', '#e37400', '#c5221f', '#5f6368', '#0d9488'];
    var s = String(seed || 'A');
    var h = 0;
    for (var i = 0; i < s.length; i++) {
      h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    }
    return palette[Math.abs(h) % palette.length];
  }

  function quotaArcColor(pct) {
    if (pct === null || pct === undefined || !Number.isFinite(Number(pct))) return null;
    var frac = Number(pct) / 100;
    if (frac >= 0.5) return '#22c55e';
    if (frac >= 0.2) return '#f59e0b';
    return '#ef4444';
  }

  function buildComponent(E) {
    function Icon(props) {
      if (props.rx) {
        return E.createElement(props.rx, { name: props.name, size: props.size || 16, className: props.className || '', style: props.style });
      }
      return null;
    }

    function GoogleGIcon(props) {
      var sz = props.size || 18;
      return E.createElement('svg', {
        width: sz,
        height: sz,
        viewBox: '0 0 24 24',
        'aria-hidden': 'true',
        style: { flexShrink: 0, display: 'block' }
      },
      E.createElement('path', {
        fill: '#4285F4',
        d: 'M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z'
      }),
      E.createElement('path', {
        fill: '#34A853',
        d: 'M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z'
      }),
      E.createElement('path', {
        fill: '#FBBC05',
        d: 'M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z'
      }),
      E.createElement('path', {
        fill: '#EA4335',
        d: 'M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z'
      }));
    }

    function SpinnerSvg(props) {
      var sz = props.size || 18;
      var strokeColor = props.color || 'currentColor';
      return E.createElement('svg', {
        width: sz,
        height: sz,
        viewBox: '0 0 24 24',
        fill: 'none',
        className: 'animate-spin',
        'aria-hidden': 'true',
        style: { flexShrink: 0, display: 'block' }
      },
      E.createElement('circle', {
        cx: '12',
        cy: '12',
        r: '9',
        stroke: strokeColor,
        strokeOpacity: '0.25',
        strokeWidth: '2.5'
      }),
      E.createElement('path', {
        d: 'M21 12a9 9 0 0 0-9-9',
        stroke: strokeColor,
        strokeWidth: '2.5',
        strokeLinecap: 'round'
      }));
    }

    function AvatarBubble(props) {
      var imgFailedState = E.useState(false);
      var imgFailed = imgFailedState[0];
      var setImgFailed = imgFailedState[1];
      var src = props.src || '';
      var label = String(props.name || props.email || '?').trim();
      var initial = label ? label.charAt(0).toUpperCase() : '?';

      E.useEffect(function () {
        setImgFailed(false);
      }, [src]);

      var core;
      if (src && !imgFailed) {
        core = E.createElement('img', {
          src: src,
          alt: label,
          referrerPolicy: 'no-referrer',
          draggable: false,
          'data-no-i18n': '1',
          onError: function () { setImgFailed(true); },
          style: {
            width: '36px',
            height: '36px',
            borderRadius: '9999px',
            objectFit: 'cover',
            display: 'block'
          }
        });
      } else {
        core = E.createElement('div', {
          'data-no-i18n': '1',
          'aria-hidden': 'true',
          style: {
            width: '36px',
            height: '36px',
            borderRadius: '9999px',
            backgroundColor: avatarBgFor(props.email || props.name),
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '14px',
            fontWeight: 600,
            userSelect: 'none'
          }
        }, initial);
      }

      var wrapProps = props.showHalo
        ? { className: 'agy-avatar-sub-ring', style: { position: 'relative' } }
        : { style: { position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '3.5px', flexShrink: 0 } };

      return E.createElement('span', wrapProps,
        core,
        props.spinning && E.createElement('span', {
          'aria-hidden': 'true',
          style: {
            position: 'absolute',
            inset: props.showHalo ? '6px' : '3.5px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(0,0,0,0.52)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }
        }, E.createElement(SpinnerSvg, { size: 16, color: '#ffffff' }))
      );
    }

    function SplitArcRing(props) {
      var size = props.size || 32;
      var r = 13.5;
      var C = 2 * Math.PI * r;
      var arcLen = C * 0.40;
      var trkDash = arcLen.toFixed(2) + ' ' + C.toFixed(2);
      var hasTop = props.topPct !== null && props.topPct !== undefined && Number.isFinite(Number(props.topPct));
      var hasBot = props.botPct !== null && props.botPct !== undefined && Number.isFinite(Number(props.botPct));
      var topFrac = hasTop ? Math.max(0, Math.min(1, Number(props.topPct) / 100)) : 0;
      var botFrac = hasBot ? Math.max(0, Math.min(1, Number(props.botPct) / 100)) : 0;
      var topDash = (topFrac * arcLen).toFixed(2) + ' ' + C.toFixed(2);
      var botDash = (botFrac * arcLen).toFixed(2) + ' ' + C.toFixed(2);
      var topColor = hasTop ? quotaArcColor(props.topPct) : null;
      var botColor = hasBot ? quotaArcColor(props.botPct) : null;

      return E.createElement('svg', {
        width: size,
        height: size,
        viewBox: '0 0 36 36',
        className: 'shrink-0',
        'aria-hidden': 'true'
      },
      E.createElement('circle', {
        cx: 18, cy: 18, r: r, fill: 'none',
        stroke: 'currentColor', strokeOpacity: 0.22,
        strokeWidth: 3.2, strokeLinecap: 'round',
        strokeDasharray: trkDash,
        transform: 'rotate(198 18 18)'
      }),
      hasTop && topFrac > 0 && E.createElement('circle', {
        cx: 18, cy: 18, r: r, fill: 'none',
        stroke: topColor,
        strokeWidth: 3.2, strokeLinecap: 'round',
        strokeDasharray: topDash,
        transform: 'rotate(198 18 18)'
      }),
      E.createElement('circle', {
        cx: 18, cy: 18, r: r, fill: 'none',
        stroke: 'currentColor', strokeOpacity: 0.22,
        strokeWidth: 3.2, strokeLinecap: 'round',
        strokeDasharray: trkDash,
        transform: 'translate(0 36) scale(1 -1) rotate(198 18 18)'
      }),
      hasBot && botFrac > 0 && E.createElement('circle', {
        cx: 18, cy: 18, r: r, fill: 'none',
        stroke: botColor,
        strokeWidth: 3.2, strokeLinecap: 'round',
        strokeDasharray: botDash,
        transform: 'translate(0 36) scale(1 -1) rotate(198 18 18)'
      }),
      E.createElement('rect', {
        x: 15.6, y: 15.6, width: 4.8, height: 4.8, rx: 1.1,
        transform: 'rotate(45 18 18)',
        fill: 'currentColor', fillOpacity: 0.42
      }));
    }

    function QuotaMiniCard(props) {
      var h5 = props.h5;
      var wk = props.wk;
      var lang = props.lang || 'en';
      var fmtPct = function (v) {
        return (v === null || v === undefined || !Number.isFinite(Number(v))) ? '--' : (Math.round(Number(v)) + '%');
      };
      var subText = lang === 'zh-Hant'
        ? ('5時 ' + fmtPct(h5) + ' 週' + fmtPct(wk))
        : lang === 'zh-Hans'
          ? ('5时 ' + fmtPct(h5) + ' 周' + fmtPct(wk))
          : ('5h ' + fmtPct(h5) + ' · W ' + fmtPct(wk));

      return E.createElement('div', {
        'data-testid': 'agy-account-quota-ring',
        'data-no-i18n': '1',
        className: 'inline-flex items-center rounded-lg border border-border/60 bg-secondary/40 shrink-0',
        style: {
          gap: '4px',
          padding: '2px 4px',
          whiteSpace: 'nowrap',
          width: '100%',
          height: '40px',
          minWidth: 0,
          boxSizing: 'border-box'
        }
      },
      E.createElement(SplitArcRing, { topPct: h5, botPct: wk, size: 32 }),
      E.createElement('div', { className: 'min-w-0 flex flex-col' },
        E.createElement('span', {
          'data-no-i18n': '1',
          className: 'font-medium text-foreground truncate',
          style: { fontSize: '10.5px', lineHeight: '1.15' }
        }, props.title),
        E.createElement('span', {
          'data-no-i18n': '1',
          className: 'text-foreground tabular-nums truncate',
          style: { fontSize: '9.5px', lineHeight: '1.15' }
        }, subText)
      ));
    }

    return function AccountManager(props) {
      var gz = props.gz;
      var rx = props.rx;
      var userStatus = props.userStatus;
      var pools = props.pools;
      var onAfterSwitch = props.onAfterSwitch;

      var langState = E.useState(curLang);
      var lang = langState[0];
      var setLang = langState[1];

      var lightState = E.useState(detectLightTheme);
      var isLight = lightState[0];
      var setIsLight = lightState[1];

      var accountsState = E.useState([]);
      var accounts = accountsState[0];
      var setAccounts = accountsState[1];

      var activeIdState = E.useState('');
      var activeAccountId = activeIdState[0];
      var setActiveAccountId = activeIdState[1];

      var currentEmailState = E.useState('');
      var currentEmail = currentEmailState[0];
      var setCurrentEmail = currentEmailState[1];

      var loadingState = E.useState(true);
      var loading = loadingState[0];
      var setLoading = loadingState[1];

      var unavailableState = E.useState(false);
      var bridgeUnavailable = unavailableState[0];
      var setBridgeUnavailable = unavailableState[1];

      var syncingState = E.useState(false);
      var syncing = syncingState[0];
      var setSyncing = syncingState[1];

      var switchingIdState = E.useState('');
      var switchingId = switchingIdState[0];
      var setSwitchingId = switchingIdState[1];

      var refreshingIdState = E.useState('');
      var refreshingId = refreshingIdState[0];
      var setRefreshingId = refreshingIdState[1];

      var refreshingAllState = E.useState(false);
      var refreshingAll = refreshingAllState[0];
      var setRefreshingAll = refreshingAllState[1];

      var confirmDeleteIdState = E.useState('');
      var confirmDeleteId = confirmDeleteIdState[0];
      var setConfirmDeleteId = confirmDeleteIdState[1];

      var deletingIdState = E.useState('');
      var deletingId = deletingIdState[0];
      var setDeletingId = deletingIdState[1];

      var searchState = E.useState('');
      var search = searchState[0];
      var setSearch = searchState[1];

      var bannerState = E.useState(null);
      var banner = bannerState[0];
      var setBanner = bannerState[1];

      // Overflow menu state { id, top, bottom, right, openUp }
      var menuStatePair = E.useState(null);
      var menuState = menuStatePair[0];
      var setMenuState = menuStatePair[1];

      // Add Account modal states
      var modalOpenState = E.useState(false);
      var modalOpen = modalOpenState[0];
      var setModalOpen = modalOpenState[1];

      var modalTabState = E.useState('oauth');
      var modalTab = modalTabState[0];
      var setModalTab = modalTabState[1];

      var clientKeyState = E.useState('personal');
      var clientKey = clientKeyState[0];
      var setClientKey = clientKeyState[1];

      var switchAfterState = E.useState(true);
      var switchAfter = switchAfterState[0];
      var setSwitchAfter = switchAfterState[1];

      var oauthUrlState = E.useState('');
      var oauthUrl = oauthUrlState[0];
      var setOauthUrl = oauthUrlState[1];

      var oauthPreparingState = E.useState(false);
      var oauthPreparing = oauthPreparingState[0];
      var setOauthPreparing = oauthPreparingState[1];

      var oauthWaitingState = E.useState(false);
      var oauthWaiting = oauthWaitingState[0];
      var setOauthWaiting = oauthWaitingState[1];

      var manualOpenState = E.useState(false);
      var manualOpen = manualOpenState[0];
      var setManualOpen = manualOpenState[1];

      var manualInputState = E.useState('');
      var manualInput = manualInputState[0];
      var setManualInput = manualInputState[1];

      var manualSubmittingState = E.useState(false);
      var manualSubmitting = manualSubmittingState[0];
      var setManualSubmitting = manualSubmittingState[1];

      var tokenInputState = E.useState('');
      var tokenInput = tokenInputState[0];
      var setTokenInput = tokenInputState[1];

      var tokenSwitchAfterState = E.useState(true);
      var tokenSwitchAfter = tokenSwitchAfterState[0];
      var setTokenSwitchAfter = tokenSwitchAfterState[1];

      var tokenImportingState = E.useState(false);
      var tokenImporting = tokenImportingState[0];
      var setTokenImporting = tokenImportingState[1];

      var importReportState = E.useState(null);
      var importReport = importReportState[0];
      var setImportReport = importReportState[1];

      var backupJsonState = E.useState('');
      var backupJson = backupJsonState[0];
      var setBackupJson = backupJsonState[1];

      var backupCountState = E.useState(0);
      var backupCount = backupCountState[0];
      var setBackupCount = backupCountState[1];

      var exportPassphraseState = E.useState('');
      var exportPassphrase = exportPassphraseState[0];
      var setExportPassphrase = exportPassphraseState[1];

      var importPassphraseState = E.useState('');
      var importPassphrase = importPassphraseState[0];
      var setImportPassphrase = importPassphraseState[1];

      var exportingAccountsState = E.useState(false);
      var exportingAccounts = exportingAccountsState[0];
      var setExportingAccounts = exportingAccountsState[1];

      var modalMsgState = E.useState(null);
      var modalMsg = modalMsgState[0];
      var setModalMsg = modalMsgState[1];

      var aliveRef = E.useRef(true);
      var deleteTimerRef = E.useRef(0);
      var bannerTimerRef = E.useRef(0);
      var lastSyncSigRef = E.useRef('');
      var automaticRefreshStartedRef = E.useRef(false);
      var oauthActiveRef = E.useRef(false);
      var onAfterSwitchRef = E.useRef(onAfterSwitch);
      onAfterSwitchRef.current = onAfterSwitch;

      var googleBlue = isLight ? '#1a73e8' : '#8ab4f8';

      var showBanner = E.useCallback(function (tone, text) {
        if (!aliveRef.current) return;
        setBanner(text ? { tone: tone || 'info', text: text } : null);
        if (bannerTimerRef.current) {
          clearTimeout(bannerTimerRef.current);
          bannerTimerRef.current = 0;
        }
        if (text) {
          bannerTimerRef.current = setTimeout(function () {
            if (aliveRef.current) setBanner(null);
          }, tone === 'error' ? 6000 : 4000);
        }
      }, []);

      // Subscribe to language changes
      E.useEffect(function () {
        var onLang = function () {
          setLang(curLang());
        };
        window.addEventListener('ag-i18n-change', onLang);
        return function () {
          window.removeEventListener('ag-i18n-change', onLang);
        };
      }, []);

      // Subscribe to light/dark theme class changes on <html>
      E.useEffect(function () {
        setIsLight(detectLightTheme());
        if (typeof MutationObserver !== 'function' || !document.documentElement) return;
        var mo = new MutationObserver(function () {
          setIsLight(detectLightTheme());
        });
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
        return function () { mo.disconnect(); };
      }, []);

      // Lifecycle cleanup
      E.useEffect(function () {
        aliveRef.current = true;
        return function () {
          aliveRef.current = false;
          if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
          if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
        };
      }, []);

      var closeMenu = E.useCallback(function () {
        setMenuState(null);
        setConfirmDeleteId('');
        if (deleteTimerRef.current) {
          clearTimeout(deleteTimerRef.current);
          deleteTimerRef.current = 0;
        }
      }, []);

      // Close overflow menu on Escape / resize
      E.useEffect(function () {
        if (!menuState) return;
        var onKey = function (ev) {
          if (ev && ev.key === 'Escape') {
            ev.stopPropagation();
            closeMenu();
          }
        };
        var onResize = function () { closeMenu(); };
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('resize', onResize);
        return function () {
          window.removeEventListener('keydown', onKey, true);
          window.removeEventListener('resize', onResize);
        };
      }, [menuState, closeMenu]);

      var applyAccountsResponse = E.useCallback(function (res) {
        if (!res) return;
        seedAvatarCacheFromResponse(res);
        if (!aliveRef.current) return;
        if (res.unavailable) {
          setBridgeUnavailable(true);
          return;
        }
        setBridgeUnavailable(false);
        if (Array.isArray(res.accounts)) {
          setAccounts(res.accounts);
        }
        if (typeof res.activeAccountId === 'string') {
          setActiveAccountId(res.activeAccountId);
        } else if (res.account && res.account.isActive && res.account.id) {
          setActiveAccountId(res.account.id);
        }
        if (typeof res.currentEmail === 'string') {
          setCurrentEmail(res.currentEmail);
        } else if (res.account && res.account.isActive && res.account.email) {
          setCurrentEmail(res.account.email);
        }
      }, []);

      var buildSyncPayload = E.useCallback(function () {
        var payload = {};
        var em = (userStatus && userStatus.email) ? String(userStatus.email).trim() : '';
        if (em) payload.email = em;
        var nm = (userStatus && userStatus.name) ? String(userStatus.name).trim() : '';
        if (nm) payload.name = nm;
        if (em && userStatus && userStatus.profilePictureUrl) {
          cacheAccountAvatar(em, userStatus.profilePictureUrl);
        }
        var pic = (userStatus && isSafeAvatarUrl(userStatus.profilePictureUrl) ? userStatus.profilePictureUrl.trim() : '') || extractCachedAvatar(em);
        if (pic) payload.picture = pic;
        var tier = extractTierFromUserStatus(userStatus);
        if (tier) payload.tier = tier;
        var q = extractLiveQuota(pools);
        if (q) payload.quota = q;
        return payload;
      }, [userStatus, pools]);

      var loadAccounts = E.useCallback(function () {
        return callNative('listAccounts').then(function (res) {
          if (!aliveRef.current) return res;
          applyAccountsResponse(res);
          setLoading(false);
          return res;
        });
      }, [applyAccountsResponse]);

      var syncCurrent = E.useCallback(function (silent) {
        if (!silent) setSyncing(true);
        var payload = buildSyncPayload();
        return callNative('syncCurrentAccount', payload).then(function (res) {
          if (!aliveRef.current) return res;
          if (!silent) setSyncing(false);
          if (res && res.unavailable) {
            setBridgeUnavailable(true);
            setLoading(false);
            return res;
          }
          if (res && res.ok) {
            applyAccountsResponse(res);
            setLoading(false);
            if (!silent) {
              var syncedEmail = (res.account && res.account.email) || payload.email || '';
              showBanner('success', syncedEmail
                ? (t('Account synced:', '帳戶已同步：') + ' ' + syncedEmail)
                : t('Current account synced', '已同步目前帳戶'));
            }
            return res;
          }
          return loadAccounts().then(function () {
            if (!silent && res && res.error) {
              showBanner('error', res.error);
            }
            return res;
          });
        });
      }, [buildSyncPayload, applyAccountsResponse, loadAccounts, showBanner]);

      var refreshAllAccounts = E.useCallback(function (manual) {
        if (refreshingAll) return Promise.resolve({ ok: false, busy: true });
        setRefreshingAll(true);
        return callNative('refreshAllAccounts', { force: !!manual }).then(function (res) {
          if (res && res.ok) {
            seedAvatarCacheFromResponse(res);
          }
          if (!aliveRef.current) return res;
          setRefreshingAll(false);
          if (res && res.ok) {
            applyAccountsResponse(res);
            if (manual && !res.busy && !res.skipped) {
              var refreshed = Number(res.refreshedCount) || 0;
              var quota = Number(res.quotaUpdatedCount) || 0;
              var failed = Number(res.failedCount) || 0;
              showBanner(failed ? 'info' : 'success', t(
                'Updated ' + refreshed + ' accounts; quota refreshed for ' + quota + (failed ? '; ' + failed + ' had an incomplete refresh' : ''),
                '已更新 ' + refreshed + ' 個帳戶；' + quota + ' 個額度已更新' + (failed ? '，' + failed + ' 個帳戶未能完整刷新' : '')
              ));
            } else if (manual && res.skipped) {
              showBanner('info', t('Accounts were refreshed recently; showing the latest saved data', '帳戶剛刷新過，現正顯示最新資料'));
            }
          } else if (manual) {
            showBanner('error', t('Could not refresh saved accounts', '無法刷新已儲存的帳戶'));
          }
          return res;
        }).catch(function () {
          if (aliveRef.current) {
            setRefreshingAll(false);
            if (manual) showBanner('error', t('Could not refresh saved accounts', '無法刷新已儲存的帳戶'));
          }
          return { ok: false };
        });
      }, [refreshingAll, applyAccountsResponse, showBanner]);

      // Auto-sync on mount and when signed-in email or live quota changes
      var liveQuota = extractLiveQuota(pools);
      var syncSig = [
        userStatus && userStatus.email || '',
        userStatus && userStatus.name || '',
        extractTierFromUserStatus(userStatus),
        liveQuota ? (liveQuota.gemini5h + ',' + liveQuota.geminiWeekly + ',' + liveQuota.claude5h + ',' + liveQuota.claudeWeekly) : ''
      ].join('|');

      E.useEffect(function () {
        if (lastSyncSigRef.current === syncSig && !loading) return;
        lastSyncSigRef.current = syncSig;
        syncCurrent(true).then(function () {
          if (!automaticRefreshStartedRef.current) {
            automaticRefreshStartedRef.current = true;
            refreshAllAccounts(false);
          }
        });
      }, [syncSig, syncCurrent, refreshAllAccounts]);

      var handlePostSwitch = E.useCallback(function (res) {
        if (res && res.csrfToken) {
          applyCsrfToken(res.csrfToken);
        }
        if (res && res.reloaded) {
          return;
        }
        try {
          if (typeof onAfterSwitchRef.current === 'function') {
            onAfterSwitchRef.current(res);
          }
        } catch (_) {}
      }, []);

      // Register Android push callback for OAuth completion
      E.useEffect(function () {
        var prevCb = window.__agyOnAccountOAuthResult;
        window.__agyOnAccountOAuthResult = function (raw) {
          var res = null;
          try {
            res = typeof raw === 'string' ? JSON.parse(raw) : raw;
          } catch (e) {
            res = { ok: false, error: String(e) };
          }
          if (res && res.ok) {
            seedAvatarCacheFromResponse(res);
          }
          if (!aliveRef.current) return;
          oauthActiveRef.current = false;
          setOauthWaiting(false);
          setManualSubmitting(false);
          if (res && res.ok) {
            applyAccountsResponse(res);
            var addedEmail = (res.account && res.account.email) || '';
            setModalOpen(false);
            setModalMsg(null);
            setManualInput('');
            showBanner('success', res.switched
              ? (t('Signed in and switched to', '已登入並切換至') + (addedEmail ? ' ' + addedEmail : ''))
              : (t('Account added:', '已新增帳戶：') + (addedEmail ? ' ' + addedEmail : '')));
            if (res.switched) {
              handlePostSwitch(res);
            }
          } else {
            var errMsg = (res && res.error) || t('Google sign-in failed', 'Google 登入失敗');
            setModalMsg({ tone: 'error', text: errMsg });
          }
        };
        return function () {
          if (window.__agyOnAccountOAuthResult !== prevCb) {
            if (prevCb) window.__agyOnAccountOAuthResult = prevCb;
            else delete window.__agyOnAccountOAuthResult;
          }
        };
      }, [applyAccountsResponse, handlePostSwitch, showBanner]);

      // Prepare OAuth flow automatically whenever modal opens on OAuth tab or clientKey changes
      E.useEffect(function () {
        if (!modalOpen || modalTab !== 'oauth') return;
        var cancelled = false;
        setOauthPreparing(true);
        setModalMsg(null);
        callNative('prepareOAuth', { clientKey: clientKey, switchAfter: switchAfter }).then(function (res) {
          if (cancelled || !aliveRef.current) return;
          setOauthPreparing(false);
          if (res && res.ok && res.authUrl) {
            oauthActiveRef.current = true;
            setOauthUrl(res.authUrl);
          } else {
            setOauthUrl('');
            if (res && res.error && !res.unavailable) {
              setModalMsg({ tone: 'error', text: res.error });
            }
          }
        });
        return function () {
          cancelled = true;
        };
      }, [modalOpen, modalTab, clientKey]);

      var closeModal = E.useCallback(function () {
        if (oauthActiveRef.current || oauthWaiting) {
          oauthActiveRef.current = false;
          callNative('cancelOAuth');
        }
        setOauthWaiting(false);
        setOauthPreparing(false);
        setModalOpen(false);
        setModalMsg(null);
        setImportReport(null);
        setExportPassphrase('');
        setImportPassphrase('');
      }, [oauthWaiting]);

      // Escape key closes modal
      E.useEffect(function () {
        if (!modalOpen) return;
        var onKey = function (ev) {
          if (ev && ev.key === 'Escape') {
            ev.stopPropagation();
            closeModal();
          }
        };
        window.addEventListener('keydown', onKey, true);
        return function () {
          window.removeEventListener('keydown', onKey, true);
        };
      }, [modalOpen, closeModal]);

      var handleStartOAuth = function () {
        setModalMsg(null);
        setOauthWaiting(true);
        oauthActiveRef.current = true;
        callNative('startOAuthLogin', { clientKey: clientKey, switchAfter: switchAfter }).then(function (res) {
          if (!aliveRef.current) return;
          if (res && res.authUrl) setOauthUrl(res.authUrl);
          if (!res || !res.ok) {
            setOauthWaiting(false);
            setModalMsg({ tone: 'error', text: (res && res.error) || t('Failed to start Google sign-in', '無法啟動 Google 登入') });
          }
        });
      };

      var handleCancelOAuth = function () {
        oauthActiveRef.current = false;
        setOauthWaiting(false);
        callNative('cancelOAuth').then(function () {
          if (!aliveRef.current) return;
          setModalMsg({ tone: 'info', text: t('Sign-in cancelled', '已取消登入') });
        });
      };

      var handleCopyOAuthUrl = function () {
        if (!oauthUrl) return;
        copyToClipboard(oauthUrl).then(function (ok) {
          if (!aliveRef.current) return;
          setModalMsg(ok
            ? { tone: 'success', text: t('Auth link copied. Open it in any browser or incognito profile.', '已複製登入連結，可在任何瀏覽器或無痕視窗中開啟。') }
            : { tone: 'error', text: t('Failed to copy link', '複製連結失敗') });
        });
      };

      var handleSubmitManualCode = function () {
        var val = String(manualInput || '').trim();
        if (!val) {
          setModalMsg({ tone: 'error', text: t('Please paste a callback URL or authorization code', '請貼上回呼網址或授權碼') });
          return;
        }
        setManualSubmitting(true);
        setModalMsg(null);
        callNative('submitOAuthCode', { input: val, clientKey: clientKey, switchAfter: switchAfter }).then(function (res) {
          if (res && res.ok) {
            seedAvatarCacheFromResponse(res);
          }
          if (!aliveRef.current) return;
          setManualSubmitting(false);
          if (res && res.ok) {
            oauthActiveRef.current = false;
            setOauthWaiting(false);
            applyAccountsResponse(res);
            setManualInput('');
            setModalOpen(false);
            var addedEmail = (res.account && res.account.email) || '';
            showBanner('success', res.switched
              ? (t('Signed in and switched to', '已登入並切換至') + (addedEmail ? ' ' + addedEmail : ''))
              : (t('Account added:', '已新增帳戶：') + (addedEmail ? ' ' + addedEmail : '')));
            if (res.switched) handlePostSwitch(res);
          } else {
            setModalMsg({ tone: 'error', text: (res && res.error) || t('Failed to complete sign-in', '無法完成登入') });
          }
        });
      };

      var isEncryptedPayloadText = function (raw) {
        var s = String(raw || '').trim();
        if (!s || s.charAt(0) !== '{') return false;
        try {
          var parsed = JSON.parse(s);
          return !!(parsed && parsed.format === 'agy-accounts-encrypted');
        } catch (_) {
          return /"format"\s*:\s*"agy-accounts-encrypted"/.test(s);
        }
      };

      var containsPlaintextSecretText = function (raw) {
        var s = String(raw || '');
        return /"refresh_token"\s*:|"access_token"\s*:|"id_token"\s*:|1\/\/[A-Za-z0-9._~+\/-]{16,}|ya29\.[A-Za-z0-9._-]{16,}/.test(s);
      };

      var handleImportTokens = function () {
        var val = String(tokenInput || '').trim();
        if (!val) {
          setModalMsg({ tone: 'error', text: t('Please paste one or more Refresh Tokens or JSON', '請貼上一個或多個 Refresh Token 或 JSON') });
          return;
        }
        var encrypted = isEncryptedPayloadText(val);
        if (encrypted && !String(importPassphrase || '')) {
          setModalMsg({ tone: 'error', text: t('Please enter the decryption passphrase for this encrypted backup', '請輸入此加密備份的解密密碼') });
          return;
        }
        setTokenImporting(true);
        setModalMsg(null);
        setImportReport(null);
        var importReq = {
          input: val,
          clientKey: clientKey,
          switchAfter: tokenSwitchAfter
        };
        if (encrypted || importPassphrase) {
          importReq.passphrase = String(importPassphrase || '');
        }
        callNative('importRefreshTokens', importReq).then(function (res) {
          if (res && res.ok) {
            seedAvatarCacheFromResponse(res);
          }
          if (!aliveRef.current) return;
          setTokenImporting(false);
          if (res && res.ok) {
            applyAccountsResponse(res);
            var importedCount = Number(res.imported || 0);
            var failedList = Array.isArray(res.failed) ? res.failed : [];
            setImportReport({ imported: importedCount, failed: failedList });
            if (importedCount > 0 && failedList.length === 0) {
              setTokenInput('');
              setImportPassphrase('');
              setModalOpen(false);
              showBanner('success', t('Imported accounts:', '已匯入帳戶數：') + ' ' + importedCount);
              if (tokenSwitchAfter || res.switched) handlePostSwitch(res);
            } else if (importedCount > 0) {
              setModalMsg({
                tone: 'info',
                text: t('Imported accounts:', '已匯入帳戶數：') + ' ' + importedCount + ' · ' + t('Failed:', '失敗：') + ' ' + failedList.length
              });
              if (tokenSwitchAfter || res.switched) handlePostSwitch(res);
            } else {
              setModalMsg({ tone: 'error', text: (failedList[0] && failedList[0].error) || res.error || t('Import failed', '匯入失敗') });
            }
          } else {
            setModalMsg({ tone: 'error', text: (res && res.error) || t('Import failed', '匯入失敗') });
          }
        });
      };

      var handleExportAccounts = function (inModal) {
        var pass = String(exportPassphrase || '');
        if (pass.length < 8) {
          var passErr = t('Passphrase must be at least 8 characters to encrypt account export.', '加密帳戶匯出需要至少 8 個字元的密碼。');
          if (inModal) setModalMsg({ tone: 'error', text: passErr });
          else showBanner('error', passErr);
          return;
        }
        setExportingAccounts(true);
        setModalMsg(null);
        callNative('exportAccounts', { passphrase: pass }).then(function (res) {
          if (!aliveRef.current) return;
          setExportingAccounts(false);
          if (res && res.ok && typeof res.json === 'string') {
            if (!isEncryptedPayloadText(res.json) || containsPlaintextSecretText(res.json)) {
              setBackupJson('');
              setBackupCount(0);
              var blockedErr = t('Blocked unencrypted account export to protect OAuth secrets.', '已阻擋未加密的帳戶匯出以保護 OAuth 憑證。');
              if (inModal) setModalMsg({ tone: 'error', text: blockedErr });
              else showBanner('error', blockedErr);
              return;
            }
            setBackupJson(res.json);
            setBackupCount(Number(res.count || 0));
            var msgText = t('Encrypted backup ready below. Use Copy Encrypted Payload if needed.', '加密備份已產生於下方，需要時可手動複製加密內容。') + ' (' + (res.count || 0) + ')';
            if (inModal) setModalMsg({ tone: 'success', text: msgText });
            else showBanner('success', msgText);
          } else {
            var errText = (res && res.error) || t('Failed to export encrypted accounts', '匯出加密帳戶失敗');
            if (inModal) setModalMsg({ tone: 'error', text: errText });
            else showBanner('error', errText);
          }
        });
      };

      var handleSwitchAccount = function (acct) {
        if (!acct || !acct.id || switchingId) return;
        closeMenu();
        setSwitchingId(acct.id);
        callNative('switchAccount', { id: acct.id }).then(function (res) {
          if (res && res.ok) {
            seedAvatarCacheFromResponse(res);
          }
          if (!aliveRef.current) return;
          setSwitchingId('');
          if (res && res.ok) {
            applyAccountsResponse(res);
            var targetEmail = (res.account && res.account.email) || acct.email || '';
            showBanner('success', t('Switched to', '已切換至') + (targetEmail ? ' ' + targetEmail : ''));
            try {
              if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
                window.dispatchEvent(new window.CustomEvent('agy:account-switched', {
                  detail: { accountId: acct.id || '', email: targetEmail }
                }));
              }
            } catch (_) {}
            handlePostSwitch(res);
          } else {
            showBanner('error', (res && res.error) || t('Failed to switch account', '切換帳戶失敗'));
          }
        });
      };

      var handleRefreshToken = function (acct) {
        if (!acct || !acct.id || refreshingId) return;
        closeMenu();
        setRefreshingId(acct.id);
        callNative('refreshAccountToken', { id: acct.id }).then(function (res) {
          if (!aliveRef.current) return;
          setRefreshingId('');
          if (res && res.ok) {
            applyAccountsResponse(res);
            showBanner('success', t('Token refreshed for', '已更新權杖：') + ' ' + (acct.email || acct.name || ''));
            try {
              if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
                window.dispatchEvent(new window.CustomEvent('agy:quota-refresh-requested', {
                  detail: { trigger: 'account_token_refreshed', accountId: acct.id || '' }
                }));
              }
            } catch (_) {}
          } else {
            showBanner('error', (res && res.error) || t('Failed to refresh token', '更新權杖失敗'));
          }
        });
      };

      var handleDeleteTap = function (acct) {
        if (!acct || !acct.id || deletingId) return;
        if (confirmDeleteId !== acct.id) {
          setConfirmDeleteId(acct.id);
          if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
          deleteTimerRef.current = setTimeout(function () {
            if (aliveRef.current) setConfirmDeleteId('');
          }, 4000);
          return;
        }
        if (deleteTimerRef.current) {
          clearTimeout(deleteTimerRef.current);
          deleteTimerRef.current = 0;
        }
        closeMenu();
        setDeletingId(acct.id);
        callNative('deleteAccount', { id: acct.id }).then(function (res) {
          if (!aliveRef.current) return;
          setDeletingId('');
          if (res && res.ok) {
            applyAccountsResponse(res);
            showBanner('success', t('Removed account:', '已移除帳戶：') + ' ' + (acct.email || acct.name || ''));
          } else {
            showBanner('error', (res && res.error) || t('Failed to delete account', '刪除帳戶失敗'));
          }
        });
      };

      var openOverflowMenu = function (ev, acct) {
        ev.stopPropagation();
        if (menuState && menuState.id === acct.id) {
          closeMenu();
          return;
        }
        var rect = ev.currentTarget.getBoundingClientRect();
        var winH = window.innerHeight || 800;
        var winW = window.innerWidth || 400;
        var openUp = (winH - rect.bottom < 128) && (rect.top > 128);
        setConfirmDeleteId('');
        setMenuState({
          id: acct.id,
          top: Math.round(rect.bottom + 6),
          bottom: Math.round(winH - rect.top + 6),
          right: Math.max(12, Math.round(winW - rect.right)),
          openUp: openUp
        });
      };

      var activeEmailLower = String((userStatus && userStatus.email) || currentEmail || '').trim().toLowerCase();

      var filteredAccounts = E.useMemo(function () {
        var q = String(search || '').trim().toLowerCase();
        var list = Array.isArray(accounts) ? accounts.slice() : [];
        list.sort(function (a, b) {
          var aAct = !!(a.isActive || (activeAccountId && a.id === activeAccountId) || (activeEmailLower && String(a.email || '').toLowerCase() === activeEmailLower));
          var bAct = !!(b.isActive || (activeAccountId && b.id === activeAccountId) || (activeEmailLower && String(b.email || '').toLowerCase() === activeEmailLower));
          if (aAct !== bAct) return aAct ? -1 : 1;
          return (Number(b.lastUsedAt) || 0) - (Number(a.lastUsedAt) || 0);
        });
        if (!q) return list;
        return list.filter(function (a) {
          var hay = [a.email, a.name, a.customLabel, a.tier].join(' ').toLowerCase();
          return hay.indexOf(q) !== -1;
        });
      }, [accounts, search, activeAccountId, activeEmailLower]);

      function isAccountActive(acct) {
        if (!acct) return false;
        var acctEmail = String(acct.email || '').trim().toLowerCase();
        return !!(acct.isActive || (activeAccountId && acct.id === activeAccountId) || (activeEmailLower && acctEmail === activeEmailLower));
      }

      function renderBanner(msg, onDismiss) {
        if (!msg || !msg.text) return null;
        var st = msg.tone === 'success'
          ? {
            backgroundColor: isLight ? 'rgba(24,128,56,0.08)' : 'rgba(129,201,149,0.12)',
            borderColor: isLight ? 'rgba(24,128,56,0.25)' : 'rgba(129,201,149,0.28)',
            color: isLight ? '#188038' : '#81c995'
          }
          : msg.tone === 'error'
            ? {
              backgroundColor: isLight ? 'rgba(217,48,37,0.08)' : 'rgba(242,139,130,0.12)',
              borderColor: isLight ? 'rgba(217,48,37,0.25)' : 'rgba(242,139,130,0.30)',
              color: isLight ? '#c5221f' : '#f28b82'
            }
            : {
              backgroundColor: isLight ? 'rgba(26,115,232,0.08)' : 'rgba(138,180,248,0.12)',
              borderColor: isLight ? 'rgba(26,115,232,0.24)' : 'rgba(138,180,248,0.28)',
              color: googleBlue
            };

        return E.createElement('div', {
          role: 'status',
          style: Object.assign({
            borderWidth: '1px',
            borderStyle: 'solid',
            borderRadius: '12px',
            padding: '7px 12px',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px'
          }, st)
        },
        E.createElement('span', { className: 'min-w-0 break-words leading-snug' }, msg.text),
        onDismiss && E.createElement('button', {
          type: 'button',
          'aria-label': t('Close', '關閉'),
          onClick: onDismiss,
          className: 'shrink-0 opacity-70 hover:opacity-100 cursor-pointer p-0.5 bg-transparent border-none text-current'
        }, '×'));
      }

      // Overflow Popover Menu (portaled to document.body so card overflow-hidden never clips it)
      var menuAcct = menuState ? accounts.find(function (a) { return a && a.id === menuState.id; }) : null;
      var menuIsAct = isAccountActive(menuAcct);
      var menuEl = (menuState && menuAcct && gz && typeof gz.createPortal === 'function' && typeof document !== 'undefined' && document.body)
        ? gz.createPortal(
          E.createElement('div', {
            'data-testid': 'agy-account-menu-backdrop',
            onClick: closeMenu,
            style: {
              position: 'fixed',
              inset: 0,
              zIndex: 5150,
              backgroundColor: 'transparent'
            }
          },
          E.createElement('div', {
            'data-testid': 'agy-account-menu',
            'data-no-i18n': '1',
            role: 'menu',
            onClick: function (ev) { ev.stopPropagation(); },
            style: Object.assign({
              position: 'fixed',
              right: menuState.right + 'px',
              minWidth: '204px',
              maxWidth: 'calc(100vw - 24px)',
              borderRadius: '14px',
              padding: '6px',
              backgroundColor: 'var(--card, var(--background, ' + (isLight ? '#ffffff' : '#1e1f22') + '))',
              color: 'var(--foreground, ' + (isLight ? '#1f1f1f' : '#e3e3e3') + ')',
              border: '1px solid var(--border, ' + (isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)') + ')',
              boxShadow: isLight ? '0 8px 24px rgba(0,0,0,0.14)' : '0 14px 34px rgba(0,0,0,0.55)',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px'
            }, menuState.openUp ? { bottom: menuState.bottom + 'px' } : { top: menuState.top + 'px' })
          },
          E.createElement('button', {
            type: 'button',
            role: 'menuitem',
            'data-testid': 'agy-refresh-account-btn',
            disabled: !!refreshingId || deletingId === menuAcct.id,
            onClick: function () { handleRefreshToken(menuAcct); },
            className: 'w-full px-3 py-2 rounded-lg text-left text-xs font-medium text-foreground hover:bg-secondary/70 flex items-center gap-2.5 transition-colors cursor-pointer bg-transparent border-none disabled:opacity-45'
          },
          E.createElement(Icon, { rx: rx, name: 'refresh', size: 15, className: refreshingId === menuAcct.id ? 'animate-spin shrink-0' : 'shrink-0 text-muted-foreground' }),
          E.createElement('span', { className: 'leading-snug' }, t('Refresh sign-in', '重新整理登入狀態'))),

          E.createElement('button', {
            type: 'button',
            role: 'menuitem',
            'data-testid': 'agy-delete-account-btn',
            disabled: menuIsAct || deletingId === menuAcct.id || !!switchingId,
            onClick: function () { handleDeleteTap(menuAcct); },
            className: 'w-full px-3 py-2 rounded-lg text-left text-xs font-medium flex items-center gap-2.5 transition-colors bg-transparent border-none ' +
              (menuIsAct
                ? 'opacity-40 cursor-not-allowed text-muted-foreground'
                : confirmDeleteId === menuAcct.id
                  ? 'agy-badge-red cursor-pointer'
                  : 'text-foreground agy-hover-red cursor-pointer')
          },
          E.createElement(Icon, { rx: rx, name: 'delete', size: 15, className: 'shrink-0 ' + (confirmDeleteId === menuAcct.id ? 'text-error' : 'text-muted-foreground') }),
          E.createElement('span', { className: 'leading-snug' },
            deletingId === menuAcct.id
              ? t('Removing...', '移除中...')
              : confirmDeleteId === menuAcct.id
                ? t('Confirm removal?', '確定移除？')
                : t('Remove from this device', '從此裝置移除'))))),
          document.body
        )
        : null;

      // Render Add Account Modal (Google sign-in sheet style, portaled to document.body)
      var calmPrimaryBtnStyle = {
        backgroundColor: googleBlue,
        color: isLight ? '#ffffff' : '#101218',
        border: 'none'
      };
      var googleBrandBtnStyle = isLight
        ? { backgroundColor: '#ffffff', color: '#1f1f1f', border: '1px solid #747775', boxShadow: '0 1px 2px rgba(0,0,0,0.06)' }
        : { backgroundColor: '#131314', color: '#e3e3e3', border: '1px solid #8e918f' };

      var modalEl = (modalOpen && gz && typeof gz.createPortal === 'function' && typeof document !== 'undefined' && document.body)
        ? gz.createPortal(
          E.createElement('div', {
            'data-testid': 'agy-add-account-backdrop',
            onClick: closeModal,
            style: {
              position: 'fixed',
              inset: 0,
              zIndex: 5200,
              backgroundColor: 'rgba(0,0,0,0.52)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '12px'
            }
          },
          E.createElement('div', {
            'data-testid': 'agy-add-account-modal',
            'data-no-i18n': '1',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': t('Add Account', '新增帳戶'),
            onClick: function (ev) { ev.stopPropagation(); },
            className: 'rounded-3xl',
            style: {
              width: 'min(460px, calc(100vw - 24px))',
              maxHeight: 'min(88dvh, 640px)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              backgroundColor: 'var(--card, var(--background, ' + (isLight ? '#ffffff' : '#19191b') + '))',
              color: 'var(--foreground, ' + (isLight ? '#1f1f1f' : '#f4f4f5') + ')',
              border: '1px solid var(--border, rgba(148,163,184,0.24))',
              borderRadius: '24px',
              boxShadow: isLight ? '0 24px 60px rgba(0,0,0,0.20)' : '0 24px 60px rgba(0,0,0,0.60)'
            }
          },
          // Sheet header
          E.createElement('div', {
            className: 'flex items-center justify-between gap-3 px-5 pt-4 pb-2.5 shrink-0'
          },
          E.createElement('div', { className: 'flex items-center gap-2.5 min-w-0' },
            E.createElement(GoogleGIcon, { size: 18 }),
            E.createElement('span', { className: 'font-semibold text-base text-foreground truncate' }, t('Add Account', '新增帳戶'))
          ),
          E.createElement('button', {
            type: 'button',
            'data-testid': 'agy-add-modal-close',
            'aria-label': t('Close', '關閉'),
            onClick: closeModal,
            className: 'h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/70 cursor-pointer bg-transparent border-none'
          }, rx ? E.createElement(rx, { name: 'close', size: 18 }) : '×')),

          // Clean underline tabs
          E.createElement('div', {
            className: 'flex items-center gap-5 px-5 border-b border-border/70 shrink-0 overflow-x-auto'
          },
          [
            { id: 'oauth', testId: 'agy-add-tab-oauth', label: t('Google OAuth', 'Google OAuth 登入') },
            { id: 'token', testId: 'agy-add-tab-token', label: t('Refresh Token / Import', 'Refresh Token / 匯入') },
            { id: 'backup', testId: 'agy-add-tab-backup', label: t('Backup & Sync', '備份與同步') }
          ].map(function (tab) {
            var active = modalTab === tab.id;
            return E.createElement('button', {
              key: tab.id,
              type: 'button',
              'data-testid': tab.testId,
              onClick: function () { setModalTab(tab.id); setModalMsg(null); },
              className: 'relative py-2.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer bg-transparent border-none ' +
                (active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'),
              style: active ? { color: googleBlue } : undefined
            },
            tab.label,
            active && E.createElement('span', {
              'aria-hidden': 'true',
              style: {
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: '2px',
                borderRadius: '9999px',
                backgroundColor: googleBlue
              }
            }));
          })),

          // Modal body
          E.createElement('div', {
            className: 'flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col gap-3.5 text-sm'
          },
          renderBanner(modalMsg, function () { setModalMsg(null); }),

          // Tab 1: Google OAuth
          modalTab === 'oauth' && E.createElement('div', { className: 'flex flex-col gap-3.5' },
            E.createElement('p', { className: 'text-xs text-muted-foreground leading-relaxed m-0' },
              t('Sign in with another Google account without signing out of your active session. Credentials are saved securely in your local vault.',
                '無需登出目前工作階段，即可新增其他 Google 帳戶並安全儲存在本機保險庫中。')
            ),

            // Account type (Personal / Enterprise GCP)
            E.createElement('div', { className: 'flex items-center justify-between gap-2 flex-wrap' },
              E.createElement('span', { className: 'text-xs font-medium text-foreground' }, t('Account Type', '帳戶類型')),
              E.createElement('div', { className: 'inline-flex rounded-full border border-border bg-secondary/40 p-0.5 gap-0.5' },
                E.createElement('button', {
                  type: 'button',
                  'data-testid': 'agy-oauth-client-personal',
                  onClick: function () { setClientKey('personal'); },
                  className: 'px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors border-none ' +
                    (clientKey === 'personal' ? 'bg-background text-foreground shadow-sm' : 'bg-transparent text-muted-foreground hover:text-foreground')
                }, t('Personal', '個人帳戶')),
                E.createElement('button', {
                  type: 'button',
                  'data-testid': 'agy-oauth-client-gcp',
                  onClick: function () { setClientKey('gcp'); },
                  className: 'px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors border-none ' +
                    (clientKey === 'gcp' ? 'bg-background text-foreground shadow-sm' : 'bg-transparent text-muted-foreground hover:text-foreground')
                }, t('Enterprise (GCP)', '企業帳戶 (GCP)'))
              )
            ),

            // Switch immediately toggle
            E.createElement('label', {
              className: 'flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-2xl border border-border/70 bg-secondary/25 cursor-pointer select-none'
            },
            E.createElement('div', { className: 'flex flex-col min-w-0 gap-0.5' },
              E.createElement('span', { className: 'text-xs font-medium text-foreground' }, t('Switch immediately after login', '登入後立即切換至此帳戶')),
              E.createElement('span', { className: 'text-[11px] text-muted-foreground' }, t('Activate the new account right away once sign-in finishes', '完成登入後自動啟用新帳戶'))
            ),
            E.createElement('input', {
              type: 'checkbox',
              'data-testid': 'agy-oauth-switch-after',
              checked: switchAfter,
              onChange: function (ev) { setSwitchAfter(!!ev.target.checked); },
              className: 'h-4 w-4 shrink-0 cursor-pointer',
              style: { accentColor: googleBlue }
            })),

            // Google-brand Primary OAuth CTA or Waiting banner
            !oauthWaiting
              ? E.createElement('button', {
                type: 'button',
                'data-testid': 'agy-oauth-start-btn',
                disabled: oauthPreparing,
                onClick: handleStartOAuth,
                className: 'w-full h-11 px-4 rounded-full font-medium text-sm flex items-center justify-center gap-2.5 transition-opacity cursor-pointer disabled:opacity-55',
                style: googleBrandBtnStyle
              },
              oauthPreparing
                ? E.createElement(SpinnerSvg, { size: 17, color: isLight ? '#1f1f1f' : '#e3e3e3' })
                : E.createElement(GoogleGIcon, { size: 18 }),
              E.createElement('span', null, oauthPreparing ? t('Preparing sign-in...', '正在準備登入...') : t('Sign in with Google', '使用 Google 帳戶登入')))
              : E.createElement('div', {
                'data-testid': 'agy-oauth-waiting-box',
                className: 'flex flex-col gap-2.5 p-3.5 rounded-2xl',
                style: {
                  border: '1px solid ' + (isLight ? 'rgba(26,115,232,0.32)' : 'rgba(138,180,248,0.32)'),
                  backgroundColor: isLight ? 'rgba(26,115,232,0.06)' : 'rgba(138,180,248,0.08)'
                }
              },
              E.createElement('div', { className: 'flex items-center gap-2 text-xs font-medium text-foreground' },
                E.createElement(SpinnerSvg, { size: 15, color: googleBlue }),
                E.createElement('span', null, t('Waiting for Google sign-in...', '正在等待 Google 登入完成...'))
              ),
              E.createElement('p', { className: 'text-[11px] text-muted-foreground m-0 leading-relaxed' },
                t('Complete sign-in in the browser. Antigravity will capture the callback automatically, or paste the callback URL below.',
                  '請在瀏覽器中完成登入。Antigravity 會自動擷取回呼結果，您也可以在下方貼上回呼網址完成驗證。')
              ),
              E.createElement('div', { className: 'flex items-center gap-2' },
                E.createElement('button', {
                  type: 'button',
                  'data-testid': 'agy-oauth-cancel-btn',
                  onClick: handleCancelOAuth,
                  className: 'px-3.5 py-1.5 rounded-full border border-border bg-secondary/70 hover:bg-secondary text-xs font-medium text-foreground cursor-pointer'
                }, t('Cancel', '取消')),
                oauthUrl && E.createElement('button', {
                  type: 'button',
                  onClick: handleCopyOAuthUrl,
                  className: 'px-3.5 py-1.5 rounded-full border border-border bg-secondary/40 hover:bg-secondary text-xs font-medium text-foreground cursor-pointer'
                }, t('Copy Auth Link', '複製登入連結'))
              )),

            // Secondary / Collapsible manual rescue
            E.createElement('div', { className: 'border border-border/70 rounded-2xl overflow-hidden' },
              E.createElement('button', {
                type: 'button',
                'data-testid': 'agy-oauth-manual-toggle',
                onClick: function () { setManualOpen(function (v) { return !v; }); },
                className: 'w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground bg-secondary/20 hover:bg-secondary/40 cursor-pointer border-none'
              },
              E.createElement('span', null, t('Manual Sign-In / Copy Link', '手動驗證 / 複製連結')),
              E.createElement('span', { style: { fontSize: '11px' } }, manualOpen ? '▴' : '▾')),
              (manualOpen || oauthWaiting) && E.createElement('div', { className: 'p-3.5 flex flex-col gap-2.5 border-t border-border/60 bg-background/40' },
                E.createElement('div', { className: 'flex flex-wrap items-center gap-2' },
                  E.createElement('button', {
                    type: 'button',
                    'data-testid': 'agy-oauth-copy-link-btn',
                    disabled: !oauthUrl,
                    onClick: handleCopyOAuthUrl,
                    className: 'h-8 px-3 rounded-full border border-border bg-secondary/60 hover:bg-secondary text-xs font-medium text-foreground inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45'
                  },
                  E.createElement(Icon, { rx: rx, name: 'content_copy', size: 13 }),
                  E.createElement('span', null, t('Copy Auth Link', '複製登入連結'))),
                  E.createElement('span', { className: 'text-[11px] text-muted-foreground min-w-0 leading-snug' },
                    t('Open in another browser or incognito', '可在其他瀏覽器或無痕模式開啟'))
                ),
                E.createElement('input', {
                  type: 'text',
                  'data-testid': 'agy-oauth-manual-input',
                  'data-no-i18n': '1',
                  value: manualInput,
                  onChange: function (ev) { setManualInput(ev.target.value); },
                  placeholder: t('Paste callback URL or code', '貼上回呼網址或授權碼'),
                  className: 'w-full h-9 px-3 rounded-xl border border-border bg-muted/60 text-xs font-mono text-foreground placeholder:text-muted-foreground outline-none'
                }),
                E.createElement('button', {
                  type: 'button',
                  'data-testid': 'agy-oauth-submit-code-btn',
                  disabled: manualSubmitting || !String(manualInput || '').trim(),
                  onClick: handleSubmitManualCode,
                  className: 'self-end h-8 px-4 rounded-full text-xs font-medium cursor-pointer disabled:opacity-45',
                  style: calmPrimaryBtnStyle
                }, manualSubmitting ? t('Verifying...', '驗證中...') : t('Complete Sign-In', '完成登入'))
              )
            )
          ),

          // Tab 2: Refresh Token / Import
          modalTab === 'token' && E.createElement('div', { className: 'flex flex-col gap-3.5' },
            E.createElement('p', { className: 'text-xs text-muted-foreground leading-relaxed m-0' },
              t('Paste a single 1//... Refresh Token, multiple tokens (one per line), an encrypted agy-accounts-encrypted JSON, or an Antigravity-Manager JSON array.',
                '貼上單一 1//... Refresh Token、多行權杖（每行一個）、加密的 agy-accounts-encrypted JSON，或 Antigravity-Manager 匯出的 JSON 陣列。')
            ),
            E.createElement('textarea', {
              'data-testid': 'agy-import-tokens-input',
              'data-no-i18n': '1',
              rows: 5,
              value: tokenInput,
              onChange: function (ev) { setTokenInput(ev.target.value); },
              placeholder: '1//0g...\n' + '{"format":"agy-accounts-encrypted","schemaVersion":1,...}',
              className: 'w-full p-3 rounded-2xl border border-border bg-muted/60 text-xs font-mono text-foreground placeholder:text-muted-foreground outline-none resize-y'
            }),
            isEncryptedPayloadText(tokenInput) && E.createElement('div', { className: 'flex flex-col gap-1.5' },
              E.createElement('label', { className: 'text-xs font-medium text-foreground' },
                t('Decryption Passphrase', '解密密碼')
              ),
              E.createElement('input', {
                type: 'password',
                'data-testid': 'agy-import-passphrase-input',
                'data-no-i18n': '1',
                value: importPassphrase,
                onChange: function (ev) { setImportPassphrase(ev.target.value); },
                placeholder: t('Enter export passphrase', '輸入匯出時設定的密碼'),
                className: 'w-full h-10 px-3 rounded-xl border border-border bg-muted/60 text-xs text-foreground placeholder:text-muted-foreground outline-none'
              })
            ),
            E.createElement('div', { className: 'flex items-center justify-between gap-2 flex-wrap' },
              E.createElement('label', { className: 'flex items-center gap-2 text-xs text-foreground cursor-pointer select-none' },
                E.createElement('input', {
                  type: 'checkbox',
                  'data-testid': 'agy-import-switch-after',
                  checked: tokenSwitchAfter,
                  onChange: function (ev) { setTokenSwitchAfter(!!ev.target.checked); },
                  className: 'h-4 w-4 cursor-pointer',
                  style: { accentColor: googleBlue }
                }),
                E.createElement('span', null, t('Switch immediately', '匯入後立即切換'))
              ),
              E.createElement('div', { className: 'inline-flex rounded-full border border-border bg-secondary/40 p-0.5 gap-0.5' },
                E.createElement('button', {
                  type: 'button',
                  onClick: function () { setClientKey('personal'); },
                  className: 'px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer border-none ' +
                    (clientKey === 'personal' ? 'bg-background text-foreground shadow-sm' : 'bg-transparent text-muted-foreground hover:text-foreground')
                }, t('Personal', '個人帳戶')),
                E.createElement('button', {
                  type: 'button',
                  onClick: function () { setClientKey('gcp'); },
                  className: 'px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer border-none ' +
                    (clientKey === 'gcp' ? 'bg-background text-foreground shadow-sm' : 'bg-transparent text-muted-foreground hover:text-foreground')
                }, t('Enterprise (GCP)', '企業帳戶 (GCP)'))
              )
            ),
            E.createElement('button', {
              type: 'button',
              'data-testid': 'agy-import-tokens-btn',
              disabled: tokenImporting || !String(tokenInput || '').trim(),
              onClick: handleImportTokens,
              className: 'w-full h-10 px-4 rounded-full font-medium text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45',
              style: calmPrimaryBtnStyle
            },
            E.createElement(Icon, { rx: rx, name: tokenImporting ? 'refresh' : 'download', size: 15, className: tokenImporting ? 'animate-spin' : '' }),
            E.createElement('span', null, tokenImporting ? t('Importing...', '正在匯入...') : t('Import Account(s)', '匯入帳戶'))),
            importReport && Array.isArray(importReport.failed) && importReport.failed.length > 0 && E.createElement('div', {
              className: 'rounded-2xl agy-banner-error p-3 flex flex-col gap-1 text-xs'
            },
            E.createElement('div', { className: 'font-medium text-error' },
              t('Some items failed to import', '部分項目匯入失敗') + ' (' + importReport.failed.length + ')'
            ),
            importReport.failed.slice(0, 5).map(function (item, idx) {
              return E.createElement('div', { key: idx, className: 'text-[11px] text-muted-foreground font-mono break-all' },
                (item.input ? String(item.input).slice(0, 28) + ': ' : '') + (item.error || t('Unknown error', '未知錯誤'))
              );
            }))
          ),

          // Tab 3: Backup & Sync
          modalTab === 'backup' && E.createElement('div', { className: 'flex flex-col gap-3.5' },
            E.createElement('p', { className: 'text-xs text-muted-foreground leading-relaxed m-0' },
              t('Save the currently signed-in account into the local switcher vault, or export all saved accounts as passphrase-encrypted JSON.',
                '將目前登入中的帳戶儲存至本機切換器保險庫，或將所有已儲存帳戶匯出為密碼加密的 JSON 備份。')
            ),
            E.createElement('div', {
              'data-testid': 'agy-backup-encryption-warning',
              className: 'p-3 rounded-2xl agy-banner-warning text-xs leading-relaxed'
            },
            t('Security notice: Local vault secrets are protected by Android Keystore and cannot be transferred across devices. Exports are encrypted with AES-256-GCM using your passphrase—never share the payload or passphrase, and never store plaintext refresh tokens.',
              '安全提醒：本機保險庫憑證受 Android Keystore 保護，金鑰無法跨裝置轉移。匯出檔案會以您輸入的密碼進行 AES-256-GCM 加密，請妥善保管密碼與加密內容，切勿外流。')
            ),
            E.createElement('button', {
              type: 'button',
              'data-testid': 'agy-backup-sync-btn',
              disabled: syncing,
              onClick: function () {
                syncCurrent(false).then(function (res) {
                  if (!aliveRef.current) return;
                  if (res && res.ok) {
                    setModalMsg({ tone: 'success', text: t('Current account synced', '已同步目前帳戶') });
                  } else if (res && res.error) {
                    setModalMsg({ tone: 'error', text: res.error });
                  }
                });
              },
              className: 'w-full h-10 px-4 rounded-full border border-border bg-secondary/55 hover:bg-secondary text-xs font-medium text-foreground flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50'
            },
            E.createElement(Icon, { rx: rx, name: 'refresh', size: 15, className: syncing ? 'animate-spin' : '' }),
            E.createElement('span', null, t('Sync Current Signed-In Account', '同步目前登入的帳戶'))),
            E.createElement('div', { className: 'flex flex-col gap-1.5' },
              E.createElement('label', { className: 'text-xs font-medium text-foreground' },
                t('Export Encryption Passphrase (min 8 characters)', '匯出加密密碼（至少 8 個字元）')
              ),
              E.createElement('input', {
                type: 'password',
                'data-testid': 'agy-backup-passphrase-input',
                'data-no-i18n': '1',
                minLength: 8,
                value: exportPassphrase,
                onChange: function (ev) { setExportPassphrase(ev.target.value); },
                placeholder: t('Enter at least 8 characters', '請輸入至少 8 個字元的密碼'),
                className: 'w-full h-10 px-3 rounded-xl border border-border bg-muted/60 text-xs text-foreground placeholder:text-muted-foreground outline-none'
              })
            ),
            E.createElement('button', {
              type: 'button',
              'data-testid': 'agy-backup-export-btn',
              disabled: exportingAccounts || String(exportPassphrase || '').length < 8,
              onClick: function () { handleExportAccounts(true); },
              className: 'w-full h-10 px-4 rounded-full text-xs font-medium flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45',
              style: calmPrimaryBtnStyle
            },
            E.createElement(Icon, { rx: rx, name: exportingAccounts ? 'refresh' : 'lock', size: 15, className: exportingAccounts ? 'animate-spin' : '' }),
            E.createElement('span', null, exportingAccounts ? t('Encrypting...', '加密匯出中...') : t('Export Encrypted Accounts Backup', '匯出加密帳戶備份'))),
            backupJson && isEncryptedPayloadText(backupJson) && !containsPlaintextSecretText(backupJson) && E.createElement('div', { className: 'flex flex-col gap-1.5' },
              E.createElement('div', { className: 'flex items-center justify-between text-[11px] text-muted-foreground' },
                E.createElement('span', null, t('Encrypted Backup Preview', '加密備份預覽') + ' (' + backupCount + ')'),
                E.createElement('button', {
                  type: 'button',
                  'data-testid': 'agy-backup-copy-encrypted-btn',
                  onClick: function () {
                    if (!isEncryptedPayloadText(backupJson) || containsPlaintextSecretText(backupJson)) return;
                    copyToClipboard(backupJson).then(function (ok) {
                      if (ok && aliveRef.current) setModalMsg({ tone: 'success', text: t('Copied encrypted payload', '已複製加密備份內容') });
                    });
                  },
                  className: 'hover:underline cursor-pointer bg-transparent border-none text-xs font-medium',
                  style: { color: googleBlue }
                }, t('Copy Encrypted Payload', '複製加密內容'))
              ),
              E.createElement('pre', {
                'data-testid': 'agy-backup-json-preview',
                'data-no-i18n': '1',
                className: 'p-3 rounded-2xl border border-border bg-muted/60 text-[11px] font-mono text-foreground overflow-auto max-h-40 whitespace-pre-wrap break-all select-text m-0'
              }, backupJson)
            )
          )
          ))),
          document.body
        )
        : null;

      var actionIconCircleStyle = {
        width: '36px',
        height: '36px',
        borderRadius: '9999px',
        backgroundColor: isLight ? 'rgba(0,0,0,0.055)' : 'rgba(255,255,255,0.07)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0
      };

      // Main Account Switcher Section inside Settings -> Account (matching bV + $U)
      return E.createElement('div', {
        'data-testid': 'agy-account-switcher',
        'data-no-i18n': '1',
        className: 'space-y-2',
        style: { scrollMarginTop: '16px' }
      },
      // Section header matching upstream bV ('General' / '一般')
      E.createElement('div', { className: 'flex flex-col gap-1' },
        E.createElement('div', { className: 'flex items-center justify-between gap-2' },
          E.createElement('div', { className: 'flex items-center gap-1.5 min-w-0' },
            E.createElement('h3', { className: 'm-0 font-medium text-foreground' },
              t('Accounts on this device', '此裝置上的帳戶')),
            E.createElement('span', {
              'data-testid': 'agy-account-count-pill',
              'data-no-i18n': '1',
              className: 'text-[10px] font-semibold leading-none bg-secondary text-muted-foreground px-1.5 py-0.5 rounded-full select-none border border-border tabular-nums'
            }, String(accounts.length))
          ),
          E.createElement('button', {
            type: 'button',
            'data-testid': 'agy-refresh-all-accounts',
            'aria-label': t('Refresh all accounts', '刷新全部帳戶'),
            title: t('Refresh all accounts', '刷新全部帳戶'),
            disabled: refreshingAll || loading || accounts.length === 0,
            onClick: function () { refreshAllAccounts(true); },
            className: 'h-7 w-7 shrink-0 rounded-lg border border-border bg-transparent text-muted-foreground hover:bg-secondary/60 hover:text-foreground disabled:opacity-50 flex items-center justify-center cursor-pointer',
            'data-no-i18n': '1'
          }, E.createElement(Icon, {
            rx: rx,
            name: 'refresh',
            size: 14,
            className: refreshingAll ? 'animate-spin' : ''
          }))
        )
      ),

      window.__agyQuotaFailover?.renderSetting?.(E),

      // Small unobtrusive auto-hide toast/status
      renderBanner(banner, function () { setBanner(null); }),

      // Search input only when >= 3 accounts
      accounts.length >= 3 && E.createElement('div', { className: 'relative' },
        E.createElement('input', {
          type: 'text',
          'data-testid': 'agy-account-search',
          value: search,
          onChange: function (ev) { setSearch(ev.target.value); },
          placeholder: t('Search accounts...', '搜尋帳戶...'),
          className: 'w-full h-9 pl-3 pr-8 rounded-xl border border-border bg-secondary/40 text-xs text-foreground placeholder:text-muted-foreground outline-none'
        }),
        search && E.createElement('button', {
          type: 'button',
          'aria-label': t('Clear', '清除'),
          onClick: function () { setSearch(''); },
          className: 'absolute right-2 top-1/2 -translate-y-1/2 h-5 w-5 rounded-full text-muted-foreground hover:text-foreground flex items-center justify-center cursor-pointer bg-transparent border-none'
        }, '×')
      ),

      // ONE grouped card matching upstream $U ('agy-card bg-transparent rounded-2xl border border-border overflow-hidden divide-y divide-border')
      E.createElement('div', {
        className: 'agy-card bg-transparent rounded-2xl border border-border overflow-hidden divide-y divide-border'
      },
      // Account rows
      loading
        ? E.createElement('div', { className: 'px-4 py-5 text-center text-xs text-muted-foreground' },
          t('Loading accounts...', '正在載入帳戶...'))
        : bridgeUnavailable
          ? E.createElement('div', { className: 'px-4 py-5 text-center text-xs text-muted-foreground' },
            t('Multi-account switcher requires the Android native bridge.', '多帳戶切換器需要 Android 原生橋接支援。'))
          : filteredAccounts.length === 0
            ? E.createElement('div', { className: 'px-4 py-5 text-center text-xs text-muted-foreground' },
              accounts.length === 0
                ? t('No saved accounts yet. Add a Google account or import a Refresh Token for one-tap switching.',
                  '尚無已儲存的帳戶。新增 Google 帳戶或匯入 Refresh Token 即可一鍵切換。')
                : t('No accounts match your search.', '找不到符合搜尋條件的帳戶。'))
            : filteredAccounts.map(function (acct) {
              var acctEmail = String(acct.email || '').trim();
              var isAct = isAccountActive(acct);
              var displayName = String(acct.name || (isAct && userStatus && userStatus.name) || (acctEmail ? acctEmail.split('@')[0] : t('Google Account', 'Google 帳戶'))).trim();
              var rawPic = acct.picture || (isAct && userStatus && userStatus.profilePictureUrl) || '';
              var pic = isSafeAvatarUrl(rawPic) ? rawPic.trim() : extractCachedAvatar(acctEmail);
              var tierLabel = normalizeTier(acct.tier || (isAct ? extractTierFromUserStatus(userStatus) : ''));
              var showHalo = hasHaloTier(tierLabel);
              var qObj = acct.quota || (isAct ? liveQuota : null);
              var g5 = qObj ? rawQuotaPct(qObj.gemini5h) : null;
              var gw = qObj ? rawQuotaPct(qObj.geminiWeekly) : null;
              var c5 = qObj ? rawQuotaPct(qObj.claude5h) : null;
              var cw = qObj ? rawQuotaPct(qObj.claudeWeekly) : null;

              var isSwitchingThis = switchingId === acct.id;
              var isDeletingThis = deletingId === acct.id;
              var rowDisabled = (!!switchingId && !isSwitchingThis) || isDeletingThis;

              return E.createElement('div', {
                key: acct.id || acctEmail,
                'data-testid': 'agy-account-card',
                'data-account-active': isAct ? '1' : '0',
                onClick: (!isAct && !switchingId && !isDeletingThis) ? function () { handleSwitchAccount(acct); } : undefined,
                className: 'flex items-start transition-colors ' +
                  (!isAct && !rowDisabled ? 'hover:bg-secondary/35 cursor-pointer' : ''),
                style: {
                  padding: '10px 12px',
                  gap: '10px',
                  opacity: rowDisabled ? 0.5 : 1,
                  pointerEvents: rowDisabled ? 'none' : undefined
                }
              },
              // Avatar column (carries agy-switch-account-btn on identity container)
              E.createElement('div', {
                'data-testid': !isAct ? 'agy-switch-account-btn' : undefined,
                role: !isAct ? 'button' : undefined,
                tabIndex: !isAct && !rowDisabled ? 0 : undefined,
                'aria-label': !isAct ? (t('Switch', '切換') + ' ' + displayName) : undefined,
                onKeyDown: !isAct ? function (ev) {
                  if ((ev.key === 'Enter' || ev.key === ' ') && !switchingId && !isDeletingThis) {
                    ev.preventDefault();
                    handleSwitchAccount(acct);
                  }
                } : undefined,
                className: 'flex-1 min-w-0 flex items-start outline-none',
                style: { gap: '10px' }
              },
              E.createElement(AvatarBubble, {
                src: pic,
                name: displayName,
                email: acctEmail,
                showHalo: showHalo,
                spinning: isSwitchingThis
              }),
              E.createElement('div', { className: 'flex-1 min-w-0 flex flex-col gap-0.5' },
                // Top identity + compact trailing column (check + more_vert, width <= 32px)
                E.createElement('div', { className: 'flex items-start justify-between gap-1.5 min-w-0' },
                  E.createElement('div', { className: 'flex-1 min-w-0 flex flex-col gap-0.5' },
                    // Line 1: Name + liquid Pro/Ultra/Plus badge (allow wrap, no ellipsis)
                    E.createElement('div', { className: 'flex items-center flex-wrap gap-1.5 min-w-0' },
                      E.createElement('span', {
                        'data-no-i18n': '1',
                        className: 'font-medium text-foreground',
                        style: { fontSize: '13.5px', lineHeight: '1.25', overflowWrap: 'anywhere' }
                      }, displayName),
                      showHalo && E.createElement('span', {
                        'data-no-i18n': '1',
                        className: 'agy-liquid-pro-badge'
                      }, tierLabel),
                      tierLabel === 'Enterprise' && E.createElement('span', {
                        'data-no-i18n': '1',
                        className: 'inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium border border-border text-muted-foreground shrink-0'
                      }, tierLabel),
                      acct.isExpired && !acct.hasRefreshToken && E.createElement('span', {
                        className: 'text-[10px] font-medium shrink-0',
                        style: { color: '#f59e0b' }
                      }, t('Re-login required', '需重新登入'))
                    ),
                    // Line 2: Muted email (+ optional customLabel), allowed to wrap
                    E.createElement('div', { className: 'flex items-center flex-wrap gap-1.5 min-w-0' },
                      E.createElement('span', {
                        'data-no-i18n': '1',
                        className: 'text-muted-foreground',
                        style: { fontSize: '12px', lineHeight: '1.3', overflowWrap: 'anywhere', wordBreak: 'break-all' }
                      }, acctEmail || t('No email', '無電子郵件')),
                      acct.customLabel && E.createElement('span', {
                        'data-no-i18n': '1',
                        className: 'px-1.5 py-0.5 rounded bg-secondary text-[10px] text-muted-foreground',
                        style: { overflowWrap: 'anywhere' }
                      }, acct.customLabel)
                    )
                  ),
                  // Compact trailing column (width <= 32px): overflow menu + active Google-blue check
                  E.createElement('div', {
                    className: 'flex flex-col items-center justify-start gap-0.5 shrink-0',
                    style: { width: '28px' },
                    onClick: function (ev) { ev.stopPropagation(); }
                  },
                  E.createElement('button', {
                    type: 'button',
                    'data-testid': 'agy-account-more-btn',
                    'aria-label': t('More options', '更多選項'),
                    'aria-expanded': (menuState && menuState.id === acct.id) ? 'true' : 'false',
                    disabled: rowDisabled,
                    onClick: function (ev) { openOverflowMenu(ev, acct); },
                    className: 'h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors cursor-pointer bg-transparent border-none'
                  }, E.createElement(Icon, { rx: rx, name: 'more_vert', size: 17 })),
                  isAct && E.createElement('span', {
                    'data-testid': 'agy-account-active-badge',
                    'aria-label': t('Active', '使用中'),
                    title: t('Active', '使用中'),
                    className: 'flex items-center justify-center',
                    style: { width: '28px', height: '18px' }
                  },
                  E.createElement(Icon, {
                    rx: rx,
                    name: 'check',
                    size: 16,
                    style: { color: googleBlue, flexShrink: 0 }
                  })))
                ),
                // Line 3: Stable equal quota cards across every account and known/unknown values.
                E.createElement('div', {
                  'data-testid': 'agy-account-quota-pair',
                  className: 'grid gap-1 pt-1',
                  style: { width: '268px', maxWidth: '100%', gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }
                },
                E.createElement(QuotaMiniCard, { title: 'Gemini', h5: g5, wk: gw, lang: lang }),
                E.createElement(QuotaMiniCard, { title: 'Claude/GPT', h5: c5, wk: cw, lang: lang }))
              ))
              );
            }),

      // Bottom Google-style action rows in the same card (allowed to wrap, no ellipsis)
      !bridgeUnavailable && E.createElement('button', {
        type: 'button',
        'data-testid': 'agy-add-account-btn',
        disabled: !!switchingId,
        onClick: function () { setModalTab('oauth'); setModalMsg(null); setModalOpen(true); },
        className: 'w-full flex items-center text-left hover:bg-secondary/35 transition-colors cursor-pointer bg-transparent border-none disabled:opacity-50',
        style: { padding: '10px 12px', gap: '10px', minHeight: '52px' }
      },
      E.createElement('span', {
        style: { padding: '3.5px', display: 'inline-flex', flexShrink: 0 }
      },
      E.createElement('span', { style: actionIconCircleStyle },
        E.createElement(Icon, { rx: rx, name: 'add', size: 18, className: 'text-foreground' })
      )),
      E.createElement('span', {
        className: 'flex-1 min-w-0 font-medium text-foreground',
        style: { fontSize: '13px', lineHeight: '1.3', overflowWrap: 'anywhere' }
      }, t('Add another account', '新增其他帳戶'))),

      !bridgeUnavailable && E.createElement('button', {
        type: 'button',
        'data-testid': 'agy-manage-accounts-btn',
        disabled: !!switchingId,
        onClick: function () { setModalTab('backup'); setModalMsg(null); setModalOpen(true); },
        className: 'w-full flex items-center text-left hover:bg-secondary/35 transition-colors cursor-pointer bg-transparent border-none disabled:opacity-50',
        style: { padding: '10px 12px', gap: '10px', minHeight: '52px' }
      },
      E.createElement('span', {
        style: { padding: '3.5px', display: 'inline-flex', flexShrink: 0 }
      },
      E.createElement('span', { style: actionIconCircleStyle },
        E.createElement(Icon, { rx: rx, name: 'tune', size: 17, className: 'text-foreground' })
      )),
      E.createElement('div', { className: 'flex-1 min-w-0 flex flex-col gap-0.5' },
        E.createElement('span', {
          className: 'font-medium text-foreground',
          style: { fontSize: '13px', lineHeight: '1.3', overflowWrap: 'anywhere' }
        }, t('Manage accounts', '管理帳戶')),
        E.createElement('span', {
          className: 'text-muted-foreground',
          style: { fontSize: '11.5px', lineHeight: '1.3', overflowWrap: 'anywhere' }
        }, t('Sync current account & export backup', '同步目前帳戶與匯出備份'))),
      E.createElement(Icon, { rx: rx, name: 'chevron_right', size: 18, className: 'text-muted-foreground shrink-0' }))
      ),
      menuEl,
      modalEl);
    };
  }

  var cachedE = null;
  var CachedComponent = null;

  function renderAccountManager(opts) {
    if (!opts || !opts.E || typeof opts.E.createElement !== 'function') return null;
    try {
      if (window.__agySettingsUI && typeof window.__agySettingsUI.ensureStyles === 'function') {
        window.__agySettingsUI.ensureStyles();
      }
    } catch (_) {}
    if (cachedE !== opts.E || !CachedComponent) {
      cachedE = opts.E;
      CachedComponent = buildComponent(opts.E);
    }
    return opts.E.createElement(CachedComponent, opts);
  }

  window.__agyGetVaultAvatar = extractCachedAvatar;

  window.__agyAccountSwitcher = {
    renderAccountManager: renderAccountManager,
    callNative: callNative,
    cacheAccountAvatar: cacheAccountAvatar,
    seedAvatarCacheFromAccounts: seedAvatarCacheFromAccounts
  };

  // Seed avatar cache immediately on boot before W3b finishes (sync if available, plus async bridge).
  try {
    var bootBr = getNativeBridge();
    if (bootBr && typeof bootBr.listAccounts === 'function') {
      var bootTk = typeof window.__AG_NATIVE_BRIDGE_TOKEN__ === 'string' ? window.__AG_NATIVE_BRIDGE_TOKEN__ : '';
      var bootRaw = bootBr.listAccounts.length >= 1 ? bootBr.listAccounts(bootTk) : bootBr.listAccounts();
      if (bootRaw) {
        var bootParsed = typeof bootRaw === 'string' ? JSON.parse(bootRaw) : bootRaw;
        if (bootParsed) {
          seedAvatarCacheFromResponse(Array.isArray(bootParsed) ? { accounts: bootParsed } : bootParsed);
        }
      }
    }
  } catch (_) {}
  callNative('listAccounts').then(function (res) {
    if (res && !res.unavailable) {
      seedAvatarCacheFromResponse(res);
    }
  });
}

__agyInitAccountSwitcher();
