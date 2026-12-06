/**
 * patches/web_optimizations/public-api.js - install and expose.
 */
var global = window;

if (global.__AG_WEB_OPTIMIZATIONS__) return;
global.__AG_WEB_OPTIMIZATIONS__ = true;

var doc = global.document;
if (!doc) return;

installTaps(doc);
var orientationApi = installViewport(global, doc);
installGpu(doc);
installSwipeNav(global, doc, orientationApi);

global.__agWebOptimizations = {
  installed: true,
  orientation: orientationApi
};
