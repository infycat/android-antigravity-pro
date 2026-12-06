/**
 * patches/web_optimizations/taps.js - kill the 300ms double-tap delay.
 */
'use strict';

function installTaps(doc) {
  try {
    var style = doc.createElement('style');
    style.setAttribute('data-agy', 'web-optimizations');
    style.textContent =
      // Flat rules are required on the shipped WebView; upstream nested
      // Tailwind pseudo-element rules leave the range thumb unstyled there.
      // Keep the visual track slim while reserving a full-height touch target.
      'input.agy-agent-volume{appearance:none;-webkit-appearance:none;width:128px;max-width:32vw;height:44px!important;margin:0;padding:0;border:0;background:transparent!important;cursor:pointer;touch-action:pan-y!important;-webkit-user-select:none!important;user-select:none!important;}' +
      'input.agy-agent-volume::-webkit-slider-runnable-track{height:6px;border-radius:999px;background:var(--agy-volume-track,var(--secondary,#333));}' +
      'input.agy-agent-volume::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:18px;height:18px;margin-top:-6px;border:0;border-radius:50%;background:var(--primary,#3b82f6);}' +
      'input.agy-agent-volume::-moz-range-track{height:6px;border-radius:999px;background:var(--agy-volume-track,var(--secondary,#333));}' +
      'input.agy-agent-volume::-moz-range-thumb{width:18px;height:18px;border:0;border-radius:50%;background:var(--primary,#3b82f6);}' +
      'input.agy-agent-volume:focus-visible{outline:2px solid var(--primary,#3b82f6);outline-offset:2px;}' +
      'button,a,[role="button"],input,select,textarea{touch-action:manipulation;}' +
      '[aria-label="Agent response"],' +
      '[aria-label="Agent response"] *:not(button):not(.line-number):not([aria-hidden="true"]),' +
      '[data-testid="user-input-step"],' +
      '[data-testid="user-input-step"] *:not(button):not([aria-hidden="true"]),' +
      '[data-quotable="true"],' +
      '[data-quotable="true"] *:not(button):not(.line-number):not([aria-hidden="true"]),' +
      '.inline-pill,.inline-pill *,' +
      '.context-scope-mention,.context-scope-mention *,' +
      '.code-block .line-content,.code-block .line-content *,' +
      '[contenteditable="true"],[contenteditable="true"] *,' +
      'textarea,input{' +
      '-webkit-user-select:text !important;' +
      'user-select:text !important;' +
      '-webkit-touch-callout:default !important;' +
      '}' +
      '.line-number,[aria-hidden="true"]{' +
      '-webkit-user-select:none !important;' +
      'user-select:none !important;' +
      '}';
    (doc.head || doc.documentElement).appendChild(style);
  } catch (e) {}
}
