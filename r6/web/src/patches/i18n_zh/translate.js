/**
 * patches/i18n_zh/translate.js - Safe DOM text/attribute localization with WeakMap restore.
 */
var origTextMap = typeof WeakMap === 'function' ? new WeakMap() : null;
var origAttrMap = typeof WeakMap === 'function' ? new WeakMap() : null;
var origDocTitle = doc ? doc.title : '';
var lastTranslatedDocTitle = '';

// Extend shared config.js lists in the same IIFE without modifying config.js.
if (typeof ATTR_LIST !== 'undefined') {
  if (ATTR_LIST.indexOf('data-tooltip') === -1) ATTR_LIST.push('data-tooltip');
  if (ATTR_LIST.indexOf('alt') === -1) ATTR_LIST.push('alt');
}
if (typeof SKIP_ATTR_ANCESTOR_SELECTOR === 'string') {
  SKIP_ATTR_ANCESTOR_SELECTOR += ', .monaco-diff-editor, .diff-line, .code-block, .line-content, .shiki, .view-lines';
}
if (typeof SKIP_TEXT_ANCESTOR_SELECTOR === 'string') {
  SKIP_TEXT_ANCESTOR_SELECTOR += ', .monaco-diff-editor, .diff-line, .code-block, .line-content, .code-line, .shiki, .view-lines, pre, code';
}
if (typeof NOUN_MAP === 'object' && NOUN_MAP) {
  var extraNouns = {
    'featured': '精選推薦',
    'bundle': '套件包',
    'bundles': '套件包',
    'connector': '連接器',
    'connectors': '連接器',
    'agent': '代理',
    'agents': '代理',
    'subagent': '子代理',
    'subagents': '子代理',
    'environment': '環境',
    'environments': '環境',
    'worktree': '工作樹',
    'worktrees': '工作樹',
    'branch': '分支',
    'branches': '分支',
    'file': '檔案',
    'files': '檔案',
    'folder': '資料夾',
    'hook': '掛鉤',
    'hooks': '掛鉤',
    'trigger': '觸發條件',
    'triggers': '觸發條件',
    'credential': '憑證',
    'credentials': '憑證',
    'shortcut': '快捷鍵',
    'shortcuts': '快捷鍵',
    'theme': '佈景主題',
    'extension': '擴充功能',
    'extensions': '擴充功能',
    'account': '帳戶',
    'accounts': '帳戶',
    'mcp server': 'MCP 伺服器',
    'mcp servers': 'MCP 伺服器',
    'tab': '分頁',
    'tabs': '分頁',
    'attachment': '附件',
    'attachments': '附件',
    'comment': '評論',
    'comments': '評論',
    'notification': '通知',
    'notifications': '通知',
    'settings': '設定',
    'preferences': '偏好設定',
    'terminal': '終端機',
    'browser': '瀏覽器',
    'preview': '預覽',
    'review': '審查',
    'overview': '概覽',
    'chat': '對話',
    'conversation': '對話',
    'side question': '旁支提問',
    'side questions': '旁支提問',
    'download': '下載',
    'downloads': '下載',
    'schedule': '排程',
    'schedules': '排程',
    'model': '模型',
    'models': '模型',
    'quota': '配額',
    'usage': '用量',
    'permissions': '權限',
    'tools': '工具',
    'filters': '篩選條件',
    'sidebar': '側邊欄',
    'panel': '面板',
    'window': '視窗',
    'repository': '儲存庫',
    'repositories': '儲存庫',
    'host': '主機',
    'hosts': '主機',
    'server': '伺服器',
    'servers': '伺服器',
    'context': '上下文',
    'artifact': '產物',
    'artifacts': '產物',
    'prompt': '提示詞',
    'prompts': '提示詞',
    'response': '回覆',
    'responses': '回覆',
    'run': '執行',
    'runs': '執行紀錄',
    'step': '步驟',
    'steps': '步驟',
    'task': '任務',
    'tasks': '任務',
    'accent': '強調色',
    'background': '背景',
    'foreground': '前景',
    'audio': '音訊',
    'video': '影片',
    'image': '圖片',
    'images': '圖片',
    'sidecar': 'Sidecar',
    'firebase': 'Firebase'
  };
  for (var nk in extraNouns) {
    if (Object.prototype.hasOwnProperty.call(extraNouns, nk) && !Object.prototype.hasOwnProperty.call(NOUN_MAP, nk)) {
      NOUN_MAP[nk] = extraNouns[nk];
    }
  }
}

function normalizeSmartQuotes(str) {
  return str.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
}

function lookupExactIn(dict, str) {
  if (!dict) return null;
  if (Object.prototype.hasOwnProperty.call(dict, str)) {
    return dict[str];
  }
  var norm = normalizeSmartQuotes(str);
  if (norm !== str && Object.prototype.hasOwnProperty.call(dict, norm)) {
    return dict[norm];
  }
  if (/[\r\n]|\s{2,}/.test(norm)) {
    var collapsed = norm.replace(/\s+/g, ' ');
    if (Object.prototype.hasOwnProperty.call(dict, collapsed)) {
      return dict[collapsed];
    }
  }
  return null;
}

function matchPatternsIn(patterns, trimmed) {
  if (!patterns || !patterns.length || trimmed.length > 4000) return null;
  var norm = null;
  for (var i = 0; i < patterns.length; i++) {
    var rule = patterns[i];
    if (rule[0].test(trimmed)) {
      return trimmed.replace(rule[0], rule[1]);
    }
    if (norm === null) {
      norm = normalizeSmartQuotes(trimmed);
      if (/[\r\n]|\s{2,}/.test(norm)) {
        norm = norm.replace(/\s+/g, ' ');
      }
    }
    if (norm !== trimmed && rule[0].test(norm)) {
      return norm.replace(rule[0], rule[1]);
    }
  }
  return null;
}

function lookupExact(str) {
  if (!str || currentLang === 'en') return null;
  if (currentLang === 'zh-Hant') {
    return lookupExactIn(EXACT, str);
  }
  if (currentLang === 'zh-Hans') {
    var zh = lookupExactIn(EXACT, str);
    return zh !== null ? (typeof zhHantToHans === 'function' ? zhHantToHans(zh) : zh) : null;
  }
  var pack = LOCALE_CACHE[currentLang];
  return pack ? lookupExactIn(pack.exact, str) : null;
}

function translateString(trimmed) {
  if (!trimmed || currentLang === 'en') return null;
  if (currentLang === 'zh-Hant' || currentLang === 'zh-Hans') {
    var exactZh = lookupExactIn(EXACT, trimmed);
    var res = exactZh !== null ? exactZh : matchPatternsIn(PATTERNS, trimmed);
    if (res !== null && currentLang === 'zh-Hans' && typeof zhHantToHans === 'function') {
      return zhHantToHans(res);
    }
    return res;
  }
  var pack = LOCALE_CACHE[currentLang];
  if (!pack) return null;
  var exactHit = lookupExactIn(pack.exact, trimmed);
  if (exactHit !== null) {
    return exactHit;
  }
  return matchPatternsIn(pack.patterns, trimmed);
}

function shouldSkipAttrElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (SKIP_ATTR_TAGS[el.tagName]) return true;
  if (el.closest) {
    try {
      if (el.closest(SKIP_ATTR_ANCESTOR_SELECTOR)) return true;
    } catch (e) { /* ignore */ }
  }
  return false;
}

function shouldSkipTextElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (SKIP_TEXT_TAGS[el.tagName] || el.tagName === 'SAMP' || el.tagName === 'VAR') return true;
  if (el.isContentEditable) return true;
  if (el.closest) {
    try {
      if (el.closest(SKIP_TEXT_ANCESTOR_SELECTOR)) return true;
    } catch (e) { /* ignore */ }
  }
  return false;
}

function translateSidebarRelativeTime(node, parent, trimmed) {
  if (currentLang === 'en') return null;
  var isVolatile = parent.hasAttribute && parent.hasAttribute('data-screenshot-volatile');
  var inSidebar = isVolatile || (parent.closest && parent.closest('[data-agy-pager-home], aside, nav, [role="navigation"], [data-testid*="sidebar"], [data-testid*="sidecar"], [data-testid*="automation"]'));
  if (!inSidebar) return null;

  var units = null;
  if (currentLang === 'zh-Hant') {
    units = { now: '剛剛', m: '分鐘', h: '小時', d: '天', w: '週', mo: '個月', y: '年' };
  } else if (currentLang === 'zh-Hans') {
    units = { now: '刚刚', m: '分钟', h: '小时', d: '天', w: '周', mo: '个月', y: '年' };
  } else {
    var pack = LOCALE_CACHE[currentLang];
    units = pack && pack.relTime ? pack.relTime : null;
  }
  if (!units) return null;

  if (trimmed === 'now') return units.now || null;
  var m = trimmed.match(/^(\d+)(mo|[mhdwy])$/);
  if (!m) return null;
  var u = units[m[2]];
  return u ? (m[1] + u) : null;
}

function isCodeIdentifierContext(node, core) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(core)) return false;
  var parent = node.parentElement || node.parentNode;
  var inlineParent = parent && /^(SPAN|EM|STRONG|I|B|A|U|FONT)$/.test(parent.tagName);
  var prev = node.previousSibling || (inlineParent && !node.previousSibling ? parent.previousSibling : null);
  if (prev) {
    var pt = prev.textContent || '';
    if (/[A-Za-z0-9_](?:\.|::|->|\/)$/.test(pt)) return true;
  }
  var next = node.nextSibling || (inlineParent && !node.nextSibling ? parent.nextSibling : null);
  if (next) {
    var nt = next.textContent || '';
    if (/^(?:\.|::|->)[A-Za-z_]/.test(nt)) return true;
  }
  return false;
}

function translateContextualFragment(node, parent, core) {
  if (currentLang !== 'zh-Hant' && currentLang !== 'zh-Hans') return null;
  var res = null;
  var pText = parent.textContent || '';
  if (core === 'Type' && ((node.nextSibling && node.nextSibling.nodeType === 1 && (node.nextSibling.tagName === 'CODE' || node.nextSibling.tagName === 'KBD' || node.nextSibling.tagName === 'SPAN')) || pText.indexOf('select') !== -1)) {
    res = '輸入';
  } else if (core === 'including' && (pText.indexOf('永久刪除') !== -1 || pText.indexOf('永久删除') !== -1 || pText.indexOf('Permanently delete') !== -1 || pText.indexOf('進行中對話') !== -1 || pText.indexOf('进行中对话') !== -1 || pText.indexOf('active conversation') !== -1)) {
    res = '，包含';
  } else if (core === 'Hold' && ((node.nextSibling && node.nextSibling.nodeType === 1 && node.nextSibling.tagName === 'KBD') || pText.indexOf('to upload') !== -1 || pText.indexOf('to add to Agent') !== -1 || pText.indexOf('以上傳') !== -1 || pText.indexOf('以上传') !== -1 || pText.indexOf('以加入代理') !== -1)) {
    res = '按住';
  } else if (core === 'Card' && ((parent.getAttribute && parent.getAttribute('data-testid') === 'card-deck-counter') || (parent.closest && parent.closest('[data-testid="card-deck-counter"]')) || /Card\s+\d+\s+of\s+\d+/.test((parent.parentElement && parent.parentElement.textContent) || ''))) {
    res = '卡片';
  } else if (core === 'at') {
    var gpText = (parent.parentElement && parent.parentElement.textContent) || pText;
    if (/Every\s+(day|week|weekday)|每天|每週|每周|每個週間|每个周间|Repeat|重複|重复/i.test(gpText)) {
      res = '於';
    }
  } else if (core === 'around' && /Daily|Weekdays|Weekly|每天|週間|周间|每週|每周/.test(pText)) {
    res = '約';
  } else if (core === 'on' && /Weekly|每週|每周/.test(pText)) {
    res = '於';
  } else if (core === 'Runs' && (/on this computer|於本電腦上|于本电脑上|於本機|于本地/.test(pText) || (node.nextSibling && node.nextSibling.nodeType === 1 && node.nextSibling.tagName === 'BUTTON'))) {
    res = '執行排程：';
  } else if (core === 'with') {
    if (/on this computer|於本電腦上|于本电脑上|於本機|于本地/.test(pText)) res = '使用';
    else if (/model_decision|trigger:|規則|规则|Rules/.test(pText)) res = '搭配';
  } else if (core === 'in' && /on this computer|於本電腦上|于本电脑上|於本機|于本地|自動化|自动化|automation/.test(pText)) {
    res = '於';
  } else if ((core === 'and' || core === 'or') && ((node.previousSibling && node.previousSibling.nodeType === 1 && (node.previousSibling.tagName === 'CODE' || node.previousSibling.tagName === 'A' || node.previousSibling.tagName === 'STRONG')) || (node.nextSibling && node.nextSibling.nodeType === 1 && (node.nextSibling.tagName === 'CODE' || node.nextSibling.tagName === 'A' || node.nextSibling.tagName === 'STRONG')) || (parent.closest && parent.closest('.prose, [role="dialog"]')))) {
    res = core === 'and' ? '與' : '或';
  } else if (core === '(or' && node.nextSibling && node.nextSibling.nodeType === 1 && node.nextSibling.tagName === 'CODE') {
    res = '（或';
  }
  if (res && currentLang === 'zh-Hans' && typeof zhHantToHans === 'function') {
    return zhHantToHans(res);
  }
  return res;
}

function getNodeOrigValue(node) {
  var current = node.nodeValue;
  var rec = origTextMap ? origTextMap.get(node) : null;
  if (rec && (current === rec.orig || current === rec.translated)) {
    return rec.orig;
  }
  return current;
}

function restoreTextRun(run, origs) {
  for (var i = 0; i < run.length; i++) {
    var n = run[i];
    var rec = origTextMap ? origTextMap.get(n) : null;
    if (rec && n.nodeValue === rec.translated && n.nodeValue !== origs[i]) {
      n.nodeValue = origs[i];
    }
  }
}

function processAdjacentTextRunFromNode(node, active) {
  var hasTextSib = (node.previousSibling && node.previousSibling.nodeType === 3) || (node.nextSibling && node.nextSibling.nodeType === 3);
  if (!hasTextSib) return false;

  var start = node;
  while (start.previousSibling && start.previousSibling.nodeType === 3) {
    start = start.previousSibling;
  }
  var run = [];
  var origs = [];
  var cur = start;
  while (cur && cur.nodeType === 3) {
    run.push(cur);
    origs.push(getNodeOrigValue(cur));
    cur = cur.nextSibling;
  }
  if (run.length < 2) return false;

  if (!active) {
    restoreTextRun(run, origs);
    return true;
  }

  var combined = origs.join('');
  var m = combined.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m || !m[2]) {
    restoreTextRun(run, origs);
    return false;
  }

  var translated = translateString(m[2]);
  if (!translated) {
    restoreTextRun(run, origs);
    return false;
  }

  var next0 = m[1] + translated + m[3];
  for (var i = 0; i < run.length; i++) {
    var n = run[i];
    var targetVal = i === 0 ? next0 : '';
    if (origTextMap) {
      origTextMap.set(n, { orig: origs[i], translated: targetVal });
    }
    if (n.nodeValue !== targetVal) {
      n.nodeValue = targetVal;
    }
  }
  return true;
}

function processTextNode(node, active) {
  var parent = node.parentElement || node.parentNode;
  if (!parent || parent.nodeType !== 1 || shouldSkipTextElement(parent)) return;

  var current = node.nodeValue;
  if (current === null || current === undefined) return;

  var rec = origTextMap ? origTextMap.get(node) : null;
  var orig;
  if (rec && (current === rec.orig || current === rec.translated)) {
    orig = rec.orig;
  } else {
    orig = current;
  }

  if (!active) {
    if (processAdjacentTextRunFromNode(node, false)) {
      return;
    }
    if (rec && current === rec.translated && current !== orig) {
      node.nodeValue = orig;
    }
    return;
  }

  if (processAdjacentTextRunFromNode(node, active)) {
    return;
  }
  current = node.nodeValue;
  rec = origTextMap ? origTextMap.get(node) : null;
  orig = (rec && (current === rec.orig || current === rec.translated)) ? rec.orig : current;
  if (!orig) return;

  var m = orig.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m || !m[2]) {
    if (rec && current === rec.translated && current !== orig) {
      node.nodeValue = orig;
    }
    return;
  }
  var core = m[2];
  if (isCodeIdentifierContext(node, core)) return;

  var translated = translateContextualFragment(node, parent, core)
    || translateString(core)
    || translateSidebarRelativeTime(node, parent, core);
  if (!translated) {
    if (rec && current === rec.translated && current !== orig) {
      node.nodeValue = orig;
    }
    return;
  }

  var nextVal = m[1] + translated + m[3];
  if (origTextMap) {
    origTextMap.set(node, { orig: orig, translated: nextVal });
  }
  if (current !== nextVal) {
    node.nodeValue = nextVal;
  }
}

function processElementAttrs(el, active) {
  if (!el || el.nodeType !== 1 || shouldSkipAttrElement(el)) return;

  var store = origAttrMap ? origAttrMap.get(el) : null;
  for (var i = 0; i < ATTR_LIST.length; i++) {
    var attr = ATTR_LIST[i];
    if (!el.hasAttribute(attr)) continue;
    var current = el.getAttribute(attr);
    if (!current) continue;

    var rec = store && store[attr] ? store[attr] : null;
    var orig = (rec && (current === rec.orig || current === rec.translated)) ? rec.orig : current;

    if (!active) {
      if (rec && current === rec.translated && current !== orig) {
        el.setAttribute(attr, orig);
      }
      continue;
    }

    var trimmed = orig.trim();
    var translated = translateString(trimmed);
    if (!translated) {
      if (rec && current === rec.translated && current !== orig) {
        el.setAttribute(attr, orig);
      }
      continue;
    }

    if (origAttrMap) {
      if (!store) {
        store = {};
        origAttrMap.set(el, store);
      }
      store[attr] = { orig: orig, translated: translated };
    }
    if (current !== translated) {
      el.setAttribute(attr, translated);
    }
  }
}

function applyTree(root, active) {
  if (!root || !doc) return;
  if (root.nodeType === 3) {
    processTextNode(root, active);
    return;
  }
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) {
    return;
  }
  var startNode = root.nodeType === 9 ? root.body : root;
  if (!startNode) return;
  if (startNode.nodeType === 1) {
    if (shouldSkipAttrElement(startNode)) return;
    processElementAttrs(startNode, active);
  }

  if (!doc.createTreeWalker) return;
  var walker = doc.createTreeWalker(
    startNode,
    1 | 4, // NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT
    {
      acceptNode: function (node) {
        if (node.nodeType === 1 && (shouldSkipAttrElement(node) || node.tagName === 'PRE')) {
          return 2; // NodeFilter.FILTER_REJECT
        }
        return 1; // NodeFilter.FILTER_ACCEPT
      }
    },
    false
  );

  var cur;
  while ((cur = walker.nextNode())) {
    if (cur.nodeType === 3) {
      processTextNode(cur, active);
    } else if (cur.nodeType === 1) {
      processElementAttrs(cur, active);
    }
  }
}

function applyDocTitle(active) {
  if (!doc) return;
  var cur = doc.title || '';
  if (cur && cur !== lastTranslatedDocTitle && cur !== origDocTitle) {
    origDocTitle = cur;
  }
  if (active) {
    var tr = translateString(origDocTitle || cur);
    if (tr) {
      lastTranslatedDocTitle = tr;
      if (doc.title !== tr) doc.title = tr;
      return;
    }
  }
  lastTranslatedDocTitle = '';
  if (origDocTitle && doc.title !== origDocTitle) {
    doc.title = origDocTitle;
  }
}

function applyAll() {
  if (!doc) return;
  var active = currentLang !== 'en';
  state.applying = true;
  try {
    if (doc.documentElement) {
      doc.documentElement.setAttribute('lang', currentLang || 'en');
    }
    applyDocTitle(active);
    if (doc.body) {
      applyTree(doc.body, active);
    }
  } finally {
    if (state.observer && state.observer.takeRecords) {
      try { state.observer.takeRecords(); } catch (e) { /* ignore */ }
    }
    state.applying = false;
  }
}
