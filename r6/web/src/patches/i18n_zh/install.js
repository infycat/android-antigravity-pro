/**
 * patches/i18n_zh/install.js - MutationObserver batching, async locale loading & language switching.
 */
var langSwitchSeq = 0;

function emitLangChange() {
  try {
    if (typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('ag-i18n-change', { detail: { lang: currentLang } }));
    } else if (doc && doc.createEvent) {
      var ev = doc.createEvent('CustomEvent');
      ev.initCustomEvent('ag-i18n-change', false, false, { lang: currentLang });
      window.dispatchEvent(ev);
    }
  } catch (e) { /* ignore */ }
}

function isBuiltInLang(lang) {
  return lang === 'en' || lang === 'zh-Hant' || lang === 'zh-Hans';
}

function compileLocalePack(raw) {
  var exact = Object.create(null);
  var rawExact = raw && (raw.exact || raw.entries);
  if (rawExact && typeof rawExact === 'object') {
    for (var k in rawExact) {
      if (Object.prototype.hasOwnProperty.call(rawExact, k) && typeof rawExact[k] === 'string') {
        exact[k] = rawExact[k];
      }
    }
  }
  var patterns = [];
  var rawPatterns = raw && raw.patterns;
  if (Array.isArray(rawPatterns)) {
    for (var i = 0; i < rawPatterns.length; i++) {
      var item = rawPatterns[i];
      if (!Array.isArray(item) || item.length < 2) continue;
      if (typeof item[0] !== 'string' || typeof item[1] !== 'string') continue;
      try {
        patterns.push([new RegExp(item[0], item[2] || ''), item[1]]);
      } catch (e) { /* skip invalid regex */ }
    }
  }
  var relTime = (raw && raw.relTime && typeof raw.relTime === 'object') ? raw.relTime : null;
  return { exact: exact, patterns: patterns, relTime: relTime, loaded: true };
}

function loadLocalePack(lang) {
  if (isBuiltInLang(lang)) {
    return Promise.resolve(null);
  }
  if (LOCALE_CACHE[lang]) {
    return Promise.resolve(LOCALE_CACHE[lang]);
  }
  if (LOCALE_INFLIGHT[lang]) {
    return LOCALE_INFLIGHT[lang];
  }
  if (typeof window.fetch !== 'function') {
    return Promise.resolve(null);
  }
  var url = './locales/' + encodeURIComponent(lang) + '.json';
  var p = window.fetch(url).then(function (resp) {
    if (!resp || !resp.ok) {
      throw new Error('HTTP ' + (resp ? resp.status : 0) + ' loading locale ' + lang);
    }
    return resp.json();
  }).then(function (json) {
    var compiled = compileLocalePack(json);
    LOCALE_CACHE[lang] = compiled;
    delete LOCALE_INFLIGHT[lang];
    return compiled;
  }).catch(function () {
    delete LOCALE_INFLIGHT[lang];
    return null;
  });
  LOCALE_INFLIGHT[lang] = p;
  return p;
}

function flushPending() {
  if (state.rafId && typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(state.rafId);
  }
  state.rafId = 0;
  if (!doc || !doc.body) return;

  if (state.fullRescan) {
    state.fullRescan = false;
    state.pendingNodes.length = 0;
    applyAll();
    return;
  }

  var nodes = state.pendingNodes.splice(0, state.pendingNodes.length);
  if (!nodes.length) return;

  var active = currentLang !== 'en';
  if (!active) return;
  if (!isBuiltInLang(currentLang) && !LOCALE_CACHE[currentLang]) return;

  state.applying = true;
  try {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (!n || !n.isConnected) continue;
      if (n.nodeType === 3) {
        processTextNode(n, active);
      } else if (n.nodeType === 1) {
        applyTree(n, active);
      }
    }
  } finally {
    if (state.observer && state.observer.takeRecords) {
      try { state.observer.takeRecords(); } catch (e) { /* ignore */ }
    }
    state.applying = false;
  }
}

function scheduleFlush() {
  if (state.rafId) return;
  var raf = window.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); };
  state.rafId = raf(flushPending);
}

function enqueueNode(node) {
  if (!node) return;
  if (state.pendingNodes.length > 400) {
    state.fullRescan = true;
    scheduleFlush();
    return;
  }
  state.pendingNodes.push(node);
  scheduleFlush();
}

function setLang(lang) {
  var next = normalizeLang(lang);
  var seq = ++langSwitchSeq;
  currentLang = next;
  try {
    if (window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, next);
    }
  } catch (e) { /* ignore */ }
  state.fullRescan = false;
  state.pendingNodes.length = 0;

  if (isBuiltInLang(next) || LOCALE_CACHE[next]) {
    applyAll();
    emitLangChange();
  } else {
    // First clear any previous language's translations back to English cleanly,
    // then apply the external locale pack once fetched.
    applyAll();
    emitLangChange();
    loadLocalePack(next).then(function (pack) {
      if (seq !== langSwitchSeq || currentLang !== next) return;
      if (pack) {
        applyAll();
        emitLangChange();
      }
    });
  }
  return currentLang;
}

function isZh() {
  return currentLang === 'zh-Hant' || currentLang === 'zh-Hans';
}

function translatePair(enText, zhHantFallback) {
  var key = String(enText === undefined || enText === null ? '' : enText);
  if (!key || currentLang === 'en') return key;
  if (currentLang === 'zh-Hant') {
    return zhHantFallback || translateString(key) || key;
  }
  if (currentLang === 'zh-Hans') {
    var base = zhHantFallback || translateString(key);
    return base ? (typeof zhHantToHans === 'function' ? zhHantToHans(base) : base) : key;
  }
  return translateString(key) || key;
}

function startObserver() {
  if (!window.MutationObserver || !doc || !doc.body || state.observer) return;
  try {
    state.observer = new MutationObserver(function (mutations) {
      if (state.applying || currentLang === 'en') return;
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === 'childList') {
          for (var j = 0; j < m.addedNodes.length; j++) {
            enqueueNode(m.addedNodes[j]);
          }
        } else if (m.type === 'characterData' || m.type === 'attributes') {
          enqueueNode(m.target);
        }
      }
    });
    state.observer.observe(doc.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTR_LIST
    });
  } catch (e) { /* ignore */ }
}

function activateCurrentDom() {
  startObserver();
  if (isBuiltInLang(currentLang) || LOCALE_CACHE[currentLang]) {
    applyAll();
  } else {
    var bootLang = currentLang;
    var seq = langSwitchSeq;
    loadLocalePack(bootLang).then(function (pack) {
      if (seq !== langSwitchSeq || currentLang !== bootLang) return;
      if (pack) {
        applyAll();
        emitLangChange();
      }
    });
  }
}

function install() {
  if (state.installed) return;
  state.installed = true;

  // Pre-warm external pack ASAP if non-built-in language is saved
  if (!isBuiltInLang(currentLang)) {
    loadLocalePack(currentLang);
  }

  try {
    window.addEventListener('storage', function (ev) {
      if (ev && ev.key === STORAGE_KEY) {
        var next = getLang();
        if (next !== currentLang) {
          setLang(next);
        }
      }
    }, false);
  } catch (e) { /* ignore */ }

  if (doc && doc.body) {
    activateCurrentDom();
  } else if (doc && doc.addEventListener) {
    doc.addEventListener('DOMContentLoaded', activateCurrentDom);
  }
}
