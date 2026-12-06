/**
 * patches/i18n_zh/public-api.js - expose window.__agI18n and bootstrap.
 */
window.__agI18n = {
  __installed: true,
  getLang: function () { return currentLang; },
  setLang: setLang,
  isZh: isZh,
  getSupportedLanguages: function () { return SUPPORTED_LANGS.slice(); },
  t: translatePair,
  translateText: function (s) {
    if (!s) return s;
    return translateString(String(s).trim()) || s;
  },
  apply: applyAll,
  flush: flushPending
};

if (doc && doc.readyState === 'loading') {
  doc.addEventListener('DOMContentLoaded', install);
} else {
  install();
}
