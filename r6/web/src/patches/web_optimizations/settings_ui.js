/**
 * patches/web_optimizations/settings_ui.js
 *
 * Shared Settings UI component library wrapping Antigravity native React primitives
 * (YU, bV, $U, aV, dV, lJ, IV, JV, rx, __agyBadge) with flat, compact density,
 * 392px narrow-screen overflow safety, >=44px touch targets, software-WebView-safe
 * styling (zero backdrop-filter), accessibility attributes, and Node test fallbacks.
 *
 * Exports window.__agySettingsUI = { createSettingsUI } and module.exports.
 */
function __agyInitSettingsUI() {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});
  var STYLE_ID = 'agy-settings-ui-css';
  var idCounter = 0;

  function nextId(prefix) {
    idCounter += 1;
    return (prefix || 'agy-sui') + '-' + idCounter;
  }

  function t(en, zhHant) {
    try {
      var i18n = typeof window !== 'undefined' ? window.__agI18n : root.__agI18n;
      if (i18n && typeof i18n.t === 'function') {
        return i18n.t(en, zhHant);
      }
    } catch (_) {}
    return en;
  }

  function ensureStyles() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.agy-settings-focus:focus-visible { outline: 2px solid var(--primary, #2F71E3); outline-offset: 2px; }',
      '.agy-settings-row-text { min-width: 0; overflow-wrap: anywhere; word-break: break-word; }',
      '.agy-settings-touch { min-height: 44px; }',
      '.agy-badge-green { background-color: rgba(34, 197, 94, 0.12); border: 1px solid rgba(34, 197, 94, 0.28); color: #166534; }',
      '.agy-badge-orange { background-color: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.28); color: #b45309; }',
      '.agy-badge-red { background-color: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.28); color: #b91c1c; }',
      '.agy-badge-blue { background-color: rgba(47, 113, 227, 0.14); border: 1px solid rgba(47, 113, 227, 0.30); color: #1d4ed8; }',
      '.agy-badge-neutral { background-color: var(--secondary, rgba(128, 128, 128, 0.12)); border: 1px solid var(--border, rgba(128, 128, 128, 0.24)); color: var(--foreground, #27272a); }',
      '.dark .agy-badge-green, html.dark .agy-badge-green, body.theme-dark .agy-badge-green { background-color: rgba(34, 197, 94, 0.12); border-color: rgba(34, 197, 94, 0.28); color: #4ade80; }',
      '.dark .agy-badge-orange, html.dark .agy-badge-orange, body.theme-dark .agy-badge-orange { background-color: rgba(245, 158, 11, 0.12); border-color: rgba(245, 158, 11, 0.28); color: #fbbf24; }',
      '.dark .agy-badge-red, html.dark .agy-badge-red, body.theme-dark .agy-badge-red { background-color: rgba(239, 68, 68, 0.12); border-color: rgba(239, 68, 68, 0.28); color: #f87171; }',
      '.dark .agy-badge-blue, html.dark .agy-badge-blue, body.theme-dark .agy-badge-blue { background-color: rgba(47, 113, 227, 0.18); border-color: rgba(47, 113, 227, 0.38); color: #93c5fd; }',
      '.dark .agy-badge-neutral, html.dark .agy-badge-neutral, body.theme-dark .agy-badge-neutral { background-color: var(--secondary, #272727); border-color: var(--border, #2e2e2e); color: var(--foreground, #e4e4e7); }',
      '.agy-banner-warning { background-color: rgba(245, 158, 11, 0.10); border: 1px solid rgba(245, 158, 11, 0.28); color: #b45309; }',
      '.agy-banner-error { background-color: rgba(239, 68, 68, 0.10); border: 1px solid rgba(239, 68, 68, 0.28); color: #b91c1c; }',
      '.agy-banner-green { background-color: rgba(34, 197, 94, 0.10); border: 1px solid rgba(34, 197, 94, 0.28); color: #166534; }',
      '.agy-banner-subtle { background-color: var(--secondary, rgba(128, 128, 128, 0.08)); border: 1px solid var(--border, rgba(128, 128, 128, 0.22)); color: var(--foreground, inherit); }',
      '.dark .agy-banner-warning, html.dark .agy-banner-warning, body.theme-dark .agy-banner-warning { background-color: rgba(245, 158, 11, 0.12); border-color: rgba(245, 158, 11, 0.28); color: #fbbf24; }',
      '.dark .agy-banner-error, html.dark .agy-banner-error, body.theme-dark .agy-banner-error { background-color: rgba(239, 68, 68, 0.12); border-color: rgba(239, 68, 68, 0.28); color: #f87171; }',
      '.dark .agy-banner-green, html.dark .agy-banner-green, body.theme-dark .agy-banner-green { background-color: rgba(34, 197, 94, 0.12); border-color: rgba(34, 197, 94, 0.28); color: #4ade80; }',
      '.dark .agy-banner-subtle, html.dark .agy-banner-subtle, body.theme-dark .agy-banner-subtle { background-color: var(--secondary, #272727); border-color: var(--border, #2e2e2e); color: var(--foreground, #cccccc); }',
      '.agy-border-red { border-color: rgba(239, 68, 68, 0.35); }',
      '.agy-bg-accent-subtle { background-color: rgba(47, 113, 227, 0.08); }',
      '.dark .agy-bg-accent-subtle, html.dark .agy-bg-accent-subtle, body.theme-dark .agy-bg-accent-subtle { background-color: rgba(47, 113, 227, 0.12); }',
      '.agy-hover-red:hover { background-color: rgba(239, 68, 68, 0.10); color: #dc2626; }',
      '.dark .agy-hover-red:hover, html.dark .agy-hover-red:hover, body.theme-dark .agy-hover-red:hover { background-color: rgba(239, 68, 68, 0.16); color: #f87171; }',
      '.agy-hover-subtle:hover { background-color: rgba(128, 128, 128, 0.08); }',
      '.agy-settings-action-target { display:inline-flex; align-items:center; justify-content:center; min-height:44px; min-width:44px; max-width:100%; vertical-align:middle; }',
      '.agy-settings-action { min-height: 32px !important; height: auto !important; width: auto !important; max-width: 100%; flex: 0 0 auto; padding: 5px 10px !important; gap: 6px !important; border-radius: 8px !important; font-size: 12px !important; line-height: 20px !important; white-space: normal; overflow-wrap: anywhere; }',
      '@media (pointer: coarse) { .agy-settings-action { min-height: 36px !important; } }',
      'html.agy-phone .agy-settings-row, html.agy-phone .agy-native-row { padding: 6px 10px !important; gap: 6px !important; }',
      'html.agy-short-viewport .agy-settings-row, html.agy-short-viewport .agy-native-row { padding: 5px 10px !important; gap: 4px !important; }',
      'html.agy-phone .agy-settings-toggle-wrap, html.agy-phone .agy-settings-select-wrap { min-height: 36px !important; }',
      'html.agy-short-viewport .agy-settings-toggle-wrap, html.agy-short-viewport .agy-settings-select-wrap { min-height: 32px !important; }',
      'html.agy-phone .agy-settings-action-target { min-height: 38px !important; min-width: 38px !important; }',
      'html.agy-short-viewport .agy-settings-action-target { min-height: 34px !important; min-width: 36px !important; }',
      'html.agy-phone .agy-settings-action { min-height: 32px !important; padding: 4px 9px !important; font-size: 12px !important; line-height: 18px !important; }',
      'html.agy-phone .agy-settings-section-toggle, html.agy-phone .agy-native-section-toggle { min-height: 36px !important; }',
      'html.agy-short-viewport .agy-settings-section-toggle, html.agy-short-viewport .agy-native-section-toggle { min-height: 32px !important; }',
      'html.agy-phone .agy-settings-inline-editor { padding: 10px !important; gap: 8px !important; }',
      '.agy-wb-btn { border-radius: 8px !important; -webkit-tap-highlight-color: transparent; }',
      '.agy-wb-page button.agy-wb-btn, .agy-wb-page button.agy-wb-btn-accent { min-height: 32px !important; height: auto; width: auto; flex: 0 0 auto; padding: 5px 10px !important; font-size: 12px !important; line-height: 20px !important; border-radius: 7px !important; }',
      '.agy-wb-page [role="tablist"] { padding: 5px 12px; gap: 8px; }',
      '.agy-wb-page input:not([type="checkbox"]):not([type="radio"]):not([aria-hidden="true"]) { min-height: 32px !important; padding-top: 4px !important; padding-bottom: 4px !important; font-size: 13px !important; line-height: 20px; }',
      '.agy-wb-page .agy-wb-model-field button { min-height: 32px !important; padding: 5px 10px !important; font-size: 12px !important; line-height: 20px; }',
      '.agy-wb-page .agy-wb-search, .agy-wb-page .agy-wb-model-field > div { min-height: 34px !important; }',
      '.agy-wb-page .agy-card { border-radius: 10px; }',
      '.agy-wb-page [data-testid="agy-wb-scroll-region"] { padding: 12px 16px; }',
      '@media (max-width: 600px) { .agy-wb-page [data-testid="agy-wb-scroll-region"] { padding: 10px; } .agy-wb-page .agy-wb-model-field { flex-basis: 100% !important; width: 100% !important; } }',
      'html.agy-phone .agy-wb-page [data-testid="agy-wb-scroll-region"], html.agy-short-viewport .agy-wb-page [data-testid="agy-wb-scroll-region"] { padding: 8px 10px; }',
      'html.agy-device-phone-portrait .agy-wb-page .agy-wb-model-field { flex-basis: 100% !important; width: 100% !important; }',
      '@media (pointer: coarse) { .agy-wb-page button.agy-wb-btn, .agy-wb-page button.agy-wb-btn-accent, .agy-wb-page .agy-wb-model-field button { min-height: 34px !important; } .agy-wb-page .agy-wb-search, .agy-wb-page .agy-wb-model-field > div { min-height: 34px !important; } }',
      '.agy-wb-btn:focus:not(:focus-visible) { outline: none !important; box-shadow: none !important; }',
      '.agy-wb-btn-accent { background-color: rgba(47, 113, 227, 0.10); border: 1px solid rgba(47, 113, 227, 0.38); color: #1d4ed8; border-radius: 8px !important; -webkit-tap-highlight-color: transparent; }',
      '.dark .agy-wb-btn-accent, html.dark .agy-wb-btn-accent, body.theme-dark .agy-wb-btn-accent { background-color: rgba(47, 113, 227, 0.12); border-color: rgba(47, 113, 227, 0.42); color: #93c5fd; }',
      '.agy-wb-btn-accent:hover { background-color: rgba(47, 113, 227, 0.16); border-color: rgba(47, 113, 227, 0.52); }',
      '.agy-wb-btn-accent:focus:not(:focus-visible) { outline: none !important; box-shadow: none !important; }',
      '.agy-sidebar-wb-btn { -webkit-tap-highlight-color: transparent; }',
      '.agy-sidebar-wb-btn:focus:not(:focus-visible) { outline: none !important; box-shadow: none !important; }',
      '.agy-sidebar-wb-btn:focus-visible { outline: 2px solid var(--nux-focus-ring, var(--primary, #2F71E3)) !important; outline-offset: 2px; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  function cx() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) {
      var a = arguments[i];
      if (a) out.push(String(a));
    }
    return out.join(' ');
  }

  function utf8ByteLength(str) {
    var s = String(str || '');
    if (typeof TextEncoder === 'function') {
      return new TextEncoder().encode(s).length;
    }
    try {
      return unescape(encodeURIComponent(s)).length;
    } catch (_) {
      return s.length;
    }
  }

  function formatBytes(n) {
    var v = Number(n) || 0;
    if (v >= 1024) {
      var kb = v / 1024;
      return (kb >= 100 ? Math.round(kb) : kb.toFixed(1)) + ' KB';
    }
    return v + ' B';
  }

  var uiCacheByE = typeof WeakMap === 'function' ? new WeakMap() : null;
  var uiCacheFallback = [];
  var MAX_CACHE_PER_E = 8;

  function findCachedUI(entries, norm) {
    for (var i = 0; i < entries.length; i++) {
      var t = entries[i].tuple;
      var match = true;
      for (var j = 0; j < norm.length; j++) {
        if (t[j] !== norm[j]) { match = false; break; }
      }
      if (match) return entries[i].ui;
    }
    return null;
  }

  function createSettingsUI(deps) {
    deps = deps || {};
    var E = deps.E;
    if (!E || typeof E.createElement !== 'function') {
      throw new Error('createSettingsUI requires deps.E');
    }
    ensureStyles();

    var h = E.createElement;
    var NativeSection = deps.bV || null;
    var NativeCard = deps.$U || null;
    var NativeRow = deps.aV || null;
    var NativeSwitch = deps.dV || null;
    var NativeButton = deps.lJ || null;
    var NativeSelect = deps.IV || deps.Select || null;
    var NativeIcon = deps.rx || null;

    var norm = [E, h, NativeSection, NativeCard, NativeRow, NativeSwitch, NativeButton, NativeSelect, NativeIcon];
    var bucket = null;
    if (uiCacheByE) {
      bucket = uiCacheByE.get(E);
      if (!bucket) { bucket = []; uiCacheByE.set(E, bucket); }
    } else {
      bucket = uiCacheFallback;
    }
    var cached = findCachedUI(bucket, norm);
    if (cached) return cached;

    function StatusBadge(props) {
      props = props || {};
      var tone = props.tone || 'neutral';
      var toneCls = tone === 'green'
        ? 'agy-badge-green'
        : tone === 'orange'
          ? 'agy-badge-orange'
          : tone === 'red'
            ? 'agy-badge-red'
            : 'agy-badge-neutral';

      var badgeProps = {
        'data-testid': props['data-testid'],
        'data-tone': tone,
        'data-no-i18n': props['data-no-i18n'],
        title: typeof props.text === 'string' ? props.text : props.title,
        className: cx(
          'inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border max-w-full truncate shrink-0',
          toneCls,
          props.className
        )
      };
      return h('span', badgeProps, props.text !== undefined ? props.text : props.children);
    }

    function CardContainer(props) {
      props = props || {};
      if (NativeCard) {
        return h(NativeCard, null, props.children);
      }
      return h(
        'div',
        {
          'data-testid': props['data-testid'],
          className: cx(
            'agy-card bg-card rounded-xl border border-card-border overflow-hidden divide-y divide-border',
            props.className
          )
        },
        props.children
      );
    }

    function touchTarget(button, props) {
      return h('span', {
        className: 'agy-settings-action-target',
        onClick: function (event) {
          // Only the transparent outer area forwards activation. The button's own
          // event bubbles normally, preserving one activation and native keyboard semantics.
          if (event.target !== event.currentTarget || props.disabled) return;
          var target = event.currentTarget.querySelector('button');
          if (!target || target.disabled) return;
          event.stopPropagation();
          target.focus({ preventScroll: true });
          target.click();
        }
      }, button);
    }

    function ActionButton(props) {
      props = props || {};
      var variant = props.variant || 'secondary';
      var isCustom = variant === 'accent' || variant === 'danger' || props.size === 'custom';
      var customVariantCls = variant === 'accent'
        ? 'agy-wb-btn-accent font-medium'
        : variant === 'danger'
          ? 'agy-badge-red agy-wb-btn font-medium'
          : variant === 'primary'
            ? 'bg-primary text-primary-foreground border border-transparent agy-wb-btn font-medium'
            : variant === 'ghost'
              ? 'bg-transparent text-muted-foreground hover:text-foreground hover:bg-secondary border border-transparent agy-wb-btn font-medium'
              : 'bg-secondary text-foreground border border-border hover:bg-muted agy-wb-btn font-medium';
      var className = cx(
        'min-h-[44px] agy-settings-focus agy-settings-action',
        isCustom ? 'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs cursor-pointer transition-colors disabled:opacity-50' : '',
        isCustom ? customVariantCls : '',
        props.className
      );
      if (NativeButton) {
        return touchTarget(h(
          NativeButton,
          Object.assign({}, props, {
            variant: isCustom ? 'custom' : variant,
            size: isCustom ? 'custom' : props.size,
            className: className,
            style: Object.assign({ minHeight: '44px' }, props.style || {})
          }),
          props.children
        ), props);
      }
      var btnCls = isCustom
        ? customVariantCls
        : (variant === 'primary'
          ? 'bg-primary text-primary-foreground border border-transparent'
          : variant === 'ghost'
            ? 'bg-transparent text-foreground border border-transparent hover:bg-secondary'
            : 'bg-secondary text-secondary-foreground border border-border');
      var btnProps = Object.assign({}, props, {
        type: props.type || 'button',
        className: cx('inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50', btnCls, 'min-h-[44px] agy-settings-focus agy-settings-action', props.className),
        style: Object.assign({ minHeight: '44px' }, props.style || {})
      });
      delete btnProps.variant;
      delete btnProps.size;
      delete btnProps.children;
      return touchTarget(h('button', btnProps, props.children), props);
    }

    function SettingsRow(props) {
      props = props || {};
      var labelNode = props.label !== undefined && props.label !== null
        ? h('span', { id: props.labelId, className: 'agy-settings-row-text min-w-0 break-words block' }, props.label)
        : null;
      var descNode = props.description
        ? h('span', { id: props.descriptionId, className: 'agy-settings-row-text min-w-0 break-words block text-xs text-muted-foreground' }, props.description)
        : null;

      if (NativeRow) {
        return h(NativeRow, {
          label: labelNode,
          description: descNode,
          rightElement: props.rightElement
            ? h('div', { className: 'shrink-0 flex items-center gap-2 min-w-0 max-w-full' }, props.rightElement)
            : undefined,
          extraContent: props.extraContent
            ? h('div', { className: 'min-w-0 break-words' }, props.extraContent)
            : undefined,
          badge: props.badge,
          alignItems: props.alignItems || 'center',
          unpadded: props.unpadded,
          labelId: props.labelId,
          descriptionId: props.descriptionId,
          disabled: props.disabled,
          'data-testid': props['data-testid']
        });
      }

      return h(
        'div',
        {
          'data-testid': props['data-testid'],
          'data-disabled': props.disabled ? 'true' : undefined,
          className: cx(
            props.unpadded ? '' : 'py-2 px-3',
            'agy-settings-row w-full bg-transparent flex flex-wrap sm:flex-nowrap justify-between gap-2 sm:gap-4',
            props.alignItems === 'start' ? 'items-start' : 'items-center'
          )
        },
        h(
          'div',
          { className: 'flex-1 min-w-0 flex flex-col gap-0.5 agy-settings-row-text' },
          h(
            'div',
            { className: 'flex items-center gap-1.5 min-w-0' },
            labelNode,
            props.badge !== undefined && props.badge !== null
              ? h('span', {
                  'data-testid': 'settings-row-badge',
                  className: 'text-[10px] font-semibold leading-none bg-secondary text-secondary-foreground px-1.5 py-0.5 rounded-full border border-border shrink-0'
                }, props.badge)
              : null
          ),
          descNode,
          props.extraContent ? h('div', { className: 'min-w-0 break-words' }, props.extraContent) : null
        ),
        props.rightElement
          ? h('div', { className: 'shrink-0 flex items-center gap-2 min-w-0 max-w-full' }, props.rightElement)
          : null
      );
    }

    function ToggleRow(props) {
      props = props || {};
      var generatedId = typeof E.useId === 'function' ? E.useId() : nextId('toggle');
      var labelId = props.labelId || (generatedId + '-label');
      var descId = props.description ? (props.descriptionId || (generatedId + '-desc')) : props.descriptionId;
      var checked = !!props.checked;

      var switchEl = NativeSwitch
        ? h(NativeSwitch, {
            checked: checked,
            onCheckedChange: function (next) {
              if (props.onCheckedChange) props.onCheckedChange(!!next);
            },
            disabled: !!props.disabled,
            tooltip: props.tooltip,
            size: props.size || 'default',
            'data-testid': props['data-testid'],
            'aria-label': props['aria-label'] || props.ariaLabel,
            ariaLabel: props.ariaLabel || props['aria-label'],
            'aria-labelledby': props.ariaLabelledBy || (props.label ? labelId : undefined),
            'aria-describedby': props.ariaDescribedBy || descId,
            ariaLabelledBy: props.ariaLabelledBy || (props.label ? labelId : undefined),
            ariaDescribedBy: props.ariaDescribedBy || descId
          })
        : h(
            'button',
            {
              type: 'button',
              role: 'switch',
              'aria-checked': checked,
              'aria-label': props['aria-label'] || props.ariaLabel,
              'aria-labelledby': props.ariaLabelledBy || (props.label ? labelId : undefined),
              'aria-describedby': props.ariaDescribedBy || descId,
              'data-testid': props['data-testid'],
              disabled: !!props.disabled,
              onClick: function () {
                if (!props.disabled && props.onCheckedChange) props.onCheckedChange(!checked);
              },
              className: cx(
                'agy-settings-focus relative inline-flex items-center rounded-full shrink-0 h-6 w-11 border border-border',
                checked ? 'bg-primary' : 'bg-secondary',
                props.disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              )
            },
            h('span', {
              className: 'inline-block rounded-full bg-white h-4 w-4',
              style: { transform: checked ? 'translateX(22px)' : 'translateX(2px)' }
            })
          );

      var rightWrap = h(
        'div',
        {
          className: 'agy-settings-toggle-wrap min-h-[44px] flex items-center gap-2 shrink-0',
          style: { minHeight: '44px' }
        },
        props.rightExtras || null,
        switchEl
      );

      return h(SettingsRow, {
        label: props.label,
        description: props.description,
        badge: props.badge,
        extraContent: props.extraContent,
        labelId: labelId,
        descriptionId: descId,
        disabled: props.disabled,
        unpadded: props.unpadded,
        alignItems: props.alignItems || 'center',
        'data-testid': props.rowTestId,
        rightElement: rightWrap
      });
    }

    function SettingsSelect(props) {
      props = props || {};
      var options = Array.isArray(props.options) ? props.options : [];
      var resolveDisplay = typeof props.displayResolver === 'function'
        ? props.displayResolver
        : function (opt) {
            if (opt && typeof opt === 'object') return String(opt.label !== undefined ? opt.label : (opt.name !== undefined ? opt.name : opt.value || ''));
            return String(opt === undefined || opt === null ? '' : opt);
          };
      var resolveVal = typeof props.valueResolver === 'function'
        ? props.valueResolver
        : function (opt) {
            if (opt && typeof opt === 'object' && opt.value !== undefined) return String(opt.value);
            return resolveDisplay(opt);
          };
      var rawValue = props.value !== undefined && props.value !== null ? String(props.value) : '';
      var matched = options.find(function (opt) {
        return resolveVal(opt) === rawValue || resolveDisplay(opt) === rawValue;
      });
      var displayText = props.displayValue !== undefined
        ? String(props.displayValue)
        : (matched ? resolveDisplay(matched) : rawValue);

      var testId = props['data-testid'];
      var dataValue = props['data-value'] !== undefined ? String(props['data-value']) : rawValue;

      var triggerCls = cx(
        'text-xs min-h-[34px] max-w-full w-full normal-case agy-settings-focus',
        props.triggerClassName
      );

      var inner = NativeSelect
        ? h(NativeSelect, {
            value: displayText,
            options: options,
            displayResolver: resolveDisplay,
            onSelect: function (opt) {
              if (props.onSelect) props.onSelect(opt, resolveVal(opt));
            },
            isOptionDisabled: props.isOptionDisabled,
            getOptionTooltip: props.getOptionTooltip,
            resolveOptionToDescription: props.resolveOptionToDescription,
            resolveOptionToTrailing: props.resolveOptionToTrailing,
            wide: props.wide,
            disabled: !!props.disabled,
            nativeOnMobile: false,
            scrollable: props.scrollable !== false,
            triggerClassName: triggerCls,
            ariaLabelledBy: props.ariaLabelledBy,
            ariaDescribedBy: props.ariaDescribedBy,
            'data-testid': testId,
            'data-value': dataValue,
            'data-no-i18n': props['data-no-i18n'],
            'aria-label': props['aria-label'] || props.ariaLabel
          })
        : h(
            'button',
            {
              type: 'button',
              role: 'combobox',
              'aria-expanded': 'false',
              'aria-label': props['aria-label'] || props.ariaLabel,
              'aria-labelledby': props.ariaLabelledBy,
              'aria-describedby': props.ariaDescribedBy,
              'data-testid': testId,
              'data-value': dataValue,
              'data-no-i18n': props['data-no-i18n'],
              disabled: !!props.disabled,
              className: cx(
                'agy-select-trigger appearance-none px-2.5 py-1.5 bg-secondary text-secondary-foreground rounded-md border border-border flex items-center justify-between gap-2 text-left',
                triggerCls,
                props.disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              ),
              onClick: function () {
                if (props.disabled || !options.length || !props.onSelect) return;
                var curIdx = options.indexOf(matched);
                var nextOpt = options[(curIdx + 1) % options.length];
                props.onSelect(nextOpt, resolveVal(nextOpt));
              }
            },
            h('span', { className: 'truncate min-w-0' }, displayText),
            NativeIcon ? h(NativeIcon, { name: 'keyboard_arrow_down', size: 14, className: 'shrink-0 opacity-70' }) : h('span', { 'aria-hidden': 'true' }, '▾')
          );

      return h(
        'div',
        {
          className: cx('agy-settings-select-wrap min-h-[44px] flex items-center min-w-0 max-w-full', props.wrapperClassName),
          style: Object.assign({ minHeight: '44px' }, props.style || {})
        },
        inner
      );
    }

    function DetailSection(props) {
      props = props || {};
      var collapsible = props.collapsible !== undefined ? !!props.collapsible : true;
      var collapsedState = typeof E.useState === 'function'
        ? E.useState(props.defaultCollapsed !== undefined ? !!props.defaultCollapsed : true)
        : [!!props.defaultCollapsed, function () {}];
      var collapsed = props.forceExpanded ? false : collapsedState[0];
      var setCollapsed = collapsedState[1];

      if (NativeSection) {
        var sectionEl = h(NativeSection, {
          title: props.title,
          subtitle: props.subtitle,
          headerRight: props.headerRight,
          id: props.id,
          count: props.count,
          collapsible: collapsible,
          defaultCollapsed: props.defaultCollapsed,
          forceExpanded: props.forceExpanded
        }, props.children);
        if (props['data-testid']) {
          return h('div', { 'data-testid': props['data-testid'], className: cx('min-w-0', props.className) }, sectionEl);
        }
        return sectionEl;
      }

      return h(
        'section',
        { 'data-testid': props['data-testid'], id: props.id, className: cx('space-y-2', props.className) },
        (props.title || props.subtitle || props.headerRight)
          ? h(
              'div',
              { className: 'flex flex-col gap-1' },
              h(
                'div',
                { className: 'flex items-center justify-between gap-2' },
                collapsible
                  ? h(
                      'button',
                      {
                        type: 'button',
                        'aria-expanded': !collapsed,
                        onClick: function () { setCollapsed(!collapsed); },
                        className: 'agy-settings-section-toggle agy-settings-focus min-h-[44px] w-full flex items-center justify-between gap-2 bg-transparent border-none py-1 px-0 text-left cursor-pointer text-foreground',
                        style: { minHeight: '44px' }
                      },
                      h(
                        'span',
                        { className: 'flex items-center gap-1.5 min-w-0' },
                        props.title ? h('h3', { className: 'm-0 font-medium truncate' }, props.title) : null,
                        props.count !== undefined
                          ? h('span', { className: 'text-[10px] font-semibold leading-none bg-secondary text-secondary-foreground px-1.5 py-0.5 rounded-full border border-border shrink-0' }, props.count)
                          : null
                      ),
                      h('span', { 'aria-hidden': 'true', className: 'shrink-0 text-xs text-muted-foreground' }, collapsed ? '▸' : '▾')
                    )
                  : h(
                      'div',
                      { className: 'flex items-center gap-1.5 min-w-0' },
                      props.title ? h('h3', { className: 'm-0 font-medium truncate' }, props.title) : null,
                      props.count !== undefined
                        ? h('span', { className: 'text-[10px] font-semibold leading-none bg-secondary text-secondary-foreground px-1.5 py-0.5 rounded-full border border-border shrink-0' }, props.count)
                        : null
                    ),
                props.headerRight ? h('div', { className: 'shrink-0' }, props.headerRight) : null
              ),
              props.subtitle ? h('p', { className: 'm-0 text-xs text-muted-foreground break-words' }, props.subtitle) : null
            )
          : null,
        (!collapsible || !collapsed) ? props.children : null
      );
    }

    function InlineEditor(props) {
      props = props || {};
      var editorRef = typeof E.useRef === 'function' ? E.useRef(null) : { current: null };
      if (typeof E.useEffect === 'function') E.useEffect(function () {
        var node = editorRef.current;
        var trigger = typeof document !== 'undefined' ? document.activeElement : null;
        var first = node && node.querySelector('input:not([disabled]),textarea:not([disabled]),button:not([disabled])');
        if (first) { first.focus({ preventScroll: true }); first.scrollIntoView({ block: 'nearest' }); }
        return function () {
          if (!trigger || !trigger.isConnected || typeof trigger.focus !== 'function') return;
          var active = document.activeElement;
          if (active === document.body || (node && node.contains(active))) trigger.focus({ preventScroll: true });
        };
      }, []);
      var bytes = props.bytes !== undefined ? Number(props.bytes) : undefined;
      var maxBytes = props.maxBytes || 262144;
      var overLimit = bytes !== undefined && bytes > maxBytes;
      var nearLimit = bytes !== undefined && !overLimit && bytes >= Math.floor(maxBytes * 0.8);
      var byteTone = overLimit ? 'red' : (nearLimit ? 'orange' : 'green');

      return h(
        DetailSection,
        {
          title: props.title || t('Edit Prompt & Conditions', '編輯提示詞與條件'),
          collapsible: false,
          forceExpanded: true
        },
        h(
          CardContainer,
          null,
          h(
            'div',
            {
              className: 'agy-settings-inline-editor p-3 flex flex-col gap-3 min-w-0',
              'data-testid': props['data-testid'] || 'agy-sysprompt-editor',
              ref: editorRef,
              role: 'region',
              'aria-label': props.title || t('Edit Prompt & Conditions', '編輯提示詞與條件'),
              onKeyDown: function (event) {
                if (event.key === 'Escape' && !props.busy && !props.cancelDisabled && props.onCancel) {
                  event.preventDefault(); event.stopPropagation(); props.onCancel();
                }
              }
            },
            props.error
              ? h('div', {
                  role: 'alert',
                  'data-testid': props.errorTestId || 'agy-sysprompt-inline-error',
                  className: 'p-2 rounded-lg agy-banner-error text-xs break-words'
                }, props.error)
              : null,
            props.children,
            bytes !== undefined
              ? h(
                  'div',
                  { className: 'flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground' },
                  h(
                    'span',
                    { 'data-no-i18n': '1', 'data-testid': 'agy-sysprompt-byte-count', className: 'tabular-nums' },
                    formatBytes(bytes) + ' (' + bytes + ' B) / 256 KB'
                  ),
                  h(StatusBadge, {
                    text: overLimit ? t('Over 256 KiB', '超過 256 KiB') : (nearLimit ? t('Near limit', '接近上限') : t('UTF-8 OK', '容量正常')),
                    tone: byteTone
                  })
                )
              : null,
            h(
              'div',
              { className: 'flex flex-wrap items-center gap-2 pt-1' },
              h(ActionButton, {
                variant: 'primary',
                disabled: !!props.busy || !!props.saveDisabled,
                onClick: props.onSave,
                'data-testid': props.saveTestId || 'agy-sysprompt-save'
              }, props.saveLabel || t('Save Rules', '儲存規則')),
              h(ActionButton, {
                variant: 'ghost',
                disabled: !!props.busy || !!props.cancelDisabled,
                onClick: props.onCancel,
                'data-testid': props.cancelTestId || 'agy-sysprompt-cancel'
              }, props.cancelLabel || t('Cancel', '取消'))
            )
          )
        )
      );
    }

    var bundle = {
      SettingsSelect: SettingsSelect,
      SettingsRow: SettingsRow,
      ToggleRow: ToggleRow,
      InlineEditor: InlineEditor,
      StatusBadge: StatusBadge,
      DetailSection: DetailSection,
      CardContainer: CardContainer,
      ActionButton: ActionButton,
      utf8ByteLength: utf8ByteLength,
      formatBytes: formatBytes
    };
    if (bucket.length >= MAX_CACHE_PER_E) bucket.shift();
    bucket.push({ tuple: norm, ui: bundle });
    return bundle;
  }

  // Restore the non-editable Settings trigger after the real Settings session closes.
  // A newer interaction or another dialog wins; never focus the composer to reopen IME.
  var focusState = root.__agySettingsFocusState || (root.__agySettingsFocusState = { open: false, epoch: 0, interaction: 0, trigger: null });
  function focusVisible(element) {
    if (!element || !element.isConnected || element.disabled || element.closest('[inert],[aria-hidden="true"]')) return false;
    for (var parent = element; parent; parent = parent.parentElement) {
      var inherited = getComputedStyle(parent);
      if (inherited.display === 'none' || inherited.visibility === 'hidden' || Number(inherited.opacity) === 0) return false;
    }
    var r = element.getBoundingClientRect(), style = getComputedStyle(element);
    return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight && style.display !== 'none' && style.visibility !== 'hidden';
  }
  function settingsOpenChanged(open) {
    if (typeof document === 'undefined') return;
    open = !!open;
    if (open === focusState.open) return;
    focusState.open = open;
    var epoch = ++focusState.epoch;
    if (open) {
      if (!focusVisible(focusState.trigger)) focusState.trigger = document.querySelector('[data-testid="settings-button"]');
      return;
    }
    var interaction = focusState.interaction, attempts = 0;
    function restore() {
      if (focusState.open || focusState.epoch !== epoch || focusState.interaction !== interaction) return;
      var panels = Array.from(document.querySelectorAll('.settings-modal-container,[data-agy-settings-scroll]'));
      if (panels.some(focusVisible)) { if (++attempts < 30) requestAnimationFrame(restore); return; }
      var otherDialog = Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"]')).some(focusVisible);
      if (otherDialog || !focusVisible(focusState.trigger)) return;
      focusState.trigger.focus({ preventScroll: true });
    }
    requestAnimationFrame(function () { requestAnimationFrame(restore); });
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !root.__agySettingsFocusCaptureInstalled) {
    root.__agySettingsFocusCaptureInstalled = true;
    function interaction(event) {
      focusState.interaction += 1;
      var trigger = event.target && event.target.closest && event.target.closest('[data-testid="settings-button"]');
      if (trigger) focusState.trigger = trigger;
    }
    document.addEventListener('pointerdown', interaction, true);
    document.addEventListener('click', interaction, true);
    document.addEventListener('keydown', interaction, true);
  }

  var api = {
    createSettingsUI: createSettingsUI,
    settingsOpenChanged: settingsOpenChanged,
    ensureStyles: ensureStyles,
    utf8ByteLength: utf8ByteLength,
    formatBytes: formatBytes
  };

  try { ensureStyles(); } catch (_) {}

  root.__agySettingsUI = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
}
__agyInitSettingsUI();
