/**
 * patches/i18n_zh/config.js - Multi-language UI localization state, registry & rules.
 *
 * Default language: 'en' (English).
 * First fragment of the bundle: exit early if already installed.
 */
'use strict';

if (window.__agI18n && window.__agI18n.__installed) {
  return;
}

var doc = window.document;
var STORAGE_KEY = 'ag_ui_lang';
var DEFAULT_LANG = 'en';

var SUPPORTED_LANGS = [
  { code: 'en', label: 'English', nativeLabel: 'English', htmlLang: 'en' },
  { code: 'zh-Hant', label: '繁體中文 (Traditional Chinese)', nativeLabel: '繁體中文', htmlLang: 'zh-Hant' },
  { code: 'zh-Hans', label: '简体中文 (Simplified Chinese)', nativeLabel: '简体中文', htmlLang: 'zh-Hans' },
  { code: 'ja', label: '日本語 (Japanese)', nativeLabel: '日本語', htmlLang: 'ja' },
  { code: 'vi', label: 'Tiếng Việt (Vietnamese)', nativeLabel: 'Tiếng Việt', htmlLang: 'vi' },
  { code: 'ko', label: '한국어 (Korean)', nativeLabel: '한국어', htmlLang: 'ko' },
  { code: 'es', label: 'Español (Spanish)', nativeLabel: 'Español', htmlLang: 'es' },
  { code: 'fr', label: 'Français (French)', nativeLabel: 'Français', htmlLang: 'fr' },
  { code: 'de', label: 'Deutsch (German)', nativeLabel: 'Deutsch', htmlLang: 'de' },
  { code: 'ru', label: 'Русский (Russian)', nativeLabel: 'Русский', htmlLang: 'ru' },
  { code: 'pt', label: 'Português (Portuguese)', nativeLabel: 'Português', htmlLang: 'pt' },
  { code: 'it', label: 'Italiano (Italian)', nativeLabel: 'Italiano', htmlLang: 'it' },
  { code: 'tr', label: 'Türkçe (Turkish)', nativeLabel: 'Türkçe', htmlLang: 'tr' },
  { code: 'id', label: 'Bahasa Indonesia (Indonesian)', nativeLabel: 'Bahasa Indonesia', htmlLang: 'id' },
  { code: 'th', label: 'ไทย (Thai)', nativeLabel: 'ไทย', htmlLang: 'th' },
  { code: 'ar', label: 'العربية (Arabic)', nativeLabel: 'العربية', htmlLang: 'ar' },
  { code: 'hi', label: 'हिन्दी (Hindi)', nativeLabel: 'हिन्दी', htmlLang: 'hi' },
  { code: 'pl', label: 'Polski (Polish)', nativeLabel: 'Polski', htmlLang: 'pl' },
  { code: 'uk', label: 'Українська (Ukrainian)', nativeLabel: 'Українська', htmlLang: 'uk' },
  { code: 'nl', label: 'Nederlands (Dutch)', nativeLabel: 'Nederlands', htmlLang: 'nl' }
];

var LANG_ALIASES = {
  'en': 'en',
  'en-us': 'en',
  'en-gb': 'en',
  'zh-hant': 'zh-Hant',
  'zh_hant': 'zh-Hant',
  'zh-tw': 'zh-Hant',
  'zh_tw': 'zh-Hant',
  'zh-hk': 'zh-Hant',
  'zh_hk': 'zh-Hant',
  'zh-mo': 'zh-Hant',
  'hant': 'zh-Hant',
  'tw': 'zh-Hant',
  'zh-hans': 'zh-Hans',
  'zh_hans': 'zh-Hans',
  'zh-cn': 'zh-Hans',
  'zh_cn': 'zh-Hans',
  'zh-sg': 'zh-Hans',
  'zh_sg': 'zh-Hans',
  'hans': 'zh-Hans',
  'cn': 'zh-Hans',
  'zh': 'zh-Hans',
  'ja': 'ja',
  'ja-jp': 'ja',
  'jp': 'ja',
  'vi': 'vi',
  'vi-vn': 'vi',
  'vn': 'vi',
  'ko': 'ko',
  'ko-kr': 'ko',
  'kr': 'ko',
  'es': 'es',
  'es-es': 'es',
  'es-419': 'es',
  'fr': 'fr',
  'fr-fr': 'fr',
  'de': 'de',
  'de-de': 'de',
  'ru': 'ru',
  'ru-ru': 'ru',
  'pt': 'pt',
  'pt-br': 'pt',
  'pt-pt': 'pt',
  'it': 'it',
  'it-it': 'it',
  'tr': 'tr',
  'tr-tr': 'tr',
  'id': 'id',
  'id-id': 'id',
  'th': 'th',
  'th-th': 'th',
  'ar': 'ar',
  'ar-sa': 'ar',
  'hi': 'hi',
  'hi-in': 'hi',
  'pl': 'pl',
  'pl-pl': 'pl',
  'uk': 'uk',
  'uk-ua': 'uk',
  'nl': 'nl',
  'nl-nl': 'nl'
};

function normalizeLang(val) {
  if (!val) return DEFAULT_LANG;
  var low = String(val).trim().toLowerCase().replace(/_/g, '-');
  if (Object.prototype.hasOwnProperty.call(LANG_ALIASES, low)) {
    return LANG_ALIASES[low];
  }
  var base = low.split('-')[0];
  if (Object.prototype.hasOwnProperty.call(LANG_ALIASES, base)) {
    return LANG_ALIASES[base];
  }
  return DEFAULT_LANG;
}

function getLang() {
  try {
    var saved = window.localStorage && window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      return normalizeLang(saved);
    }
  } catch (e) { /* ignore */ }
  return DEFAULT_LANG;
}

var currentLang = getLang();
var LOCALE_CACHE = Object.create(null);
var LOCALE_INFLIGHT = Object.create(null);

var SKIP_ATTR_TAGS = {
  SCRIPT: 1,
  STYLE: 1,
  NOSCRIPT: 1,
  SVG: 1,
  MATH: 1,
  CANVAS: 1,
  IFRAME: 1
};

var SKIP_TEXT_TAGS = {
  SCRIPT: 1,
  STYLE: 1,
  NOSCRIPT: 1,
  CODE: 1,
  PRE: 1,
  TEXTAREA: 1,
  SVG: 1,
  MATH: 1,
  CANVAS: 1,
  IFRAME: 1
};

var SKIP_ATTR_ANCESTOR_SELECTOR =
  '.xterm, .xterm-screen, .monaco-editor, .cm-editor, .CodeMirror, .notranslate, [data-terminal], [data-no-i18n], [data-ag-no-i18n]';

var SKIP_TEXT_ANCESTOR_SELECTOR =
  '.xterm, .xterm-screen, .monaco-editor, .cm-editor, .CodeMirror, .notranslate, ' +
  '[data-terminal], [data-no-i18n], [data-ag-no-i18n], [contenteditable="true"], .prose pre, .prose code';

var ATTR_LIST = ['placeholder', 'title', 'aria-label', 'data-tooltip-content'];

function addExact(map) {
  if (!map) return;
  for (var k in map) {
    if (Object.prototype.hasOwnProperty.call(map, k)) {
      EXACT[k] = map[k];
    }
  }
}

function addPatterns(list) {
  if (!list || !list.length) return;
  for (var i = 0; i < list.length; i++) {
    PATTERNS.push(list[i]);
  }
}

var NOUN_MAP = {
  'skills and rules': '技能與規則',
  'custom agents': '自訂代理',
  'plugins': '外掛',
  'plugin': '外掛',
  'skills': '技能',
  'skill': '技能',
  'rules': '規則',
  'rule': '規則',
  'scheduled tasks': '排程任務',
  'scheduled task': '排程任務',
  'automations': '自動化任務',
  'automation': '自動化任務',
  'conversations': '對話',
  'workspaces': '工作區',
  'workspace': '工作區',
  'projects': '專案',
  'project': '專案',
  'folders': '資料夾',
  'resources': '資源',
  'items': '項目'
};

function tSub(str) {
  if (!str) return str;
  var trimmed = String(str).trim();
  if (!trimmed || currentLang === 'en') return trimmed;
  if (currentLang === 'zh-Hant' || currentLang === 'zh-Hans') {
    var hit = null;
    if (typeof EXACT !== 'undefined' && Object.prototype.hasOwnProperty.call(EXACT, trimmed)) {
      hit = EXACT[trimmed];
    } else {
      var low = trimmed.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(NOUN_MAP, low)) {
        hit = NOUN_MAP[low];
      } else {
        var m = trimmed.match(/^(.*)\s+(Low|Medium|High)$/);
        if (m) {
          var suf = m[2] === 'Low' ? '低' : (m[2] === 'Medium' ? '中' : '高');
          hit = tSub(m[1]) + ' ' + suf;
        } else if (typeof translateString === 'function') {
          hit = translateString(trimmed);
        }
      }
    }
    if (hit) {
      return currentLang === 'zh-Hans' && typeof zhHantToHans === 'function' ? zhHantToHans(hit) : hit;
    }
    return trimmed;
  }
  if (typeof translateString === 'function') {
    var tr = translateString(trimmed);
    if (tr) return tr;
  }
  return trimmed;
}

var state = {
  installed: false,
  applying: false,
  observer: null,
  rafId: 0,
  fullRescan: false,
  pendingNodes: []
};
