/**
 * patches/theme_sync/install.js - observe class/style/storage/orientation changes.
 */
function install() {
  if (state.installed) return;
  state.installed = true;

  ensureSurfaceStyle();

  if (window.MutationObserver && doc.documentElement) {
    try {
      state.observer = new MutationObserver(function (mutations) {
        var classChanged = false;
        for (var i = 0; i < mutations.length; i++) {
          if (mutations[i].attributeName === 'class') {
            classChanged = true;
            break;
          }
        }
        if (classChanged) {
          notify(false);
        } else {
          syncSurfaceBackground(resolveTheme());
        }
      });
      state.observer.observe(doc.documentElement, {
        attributes: true, attributeFilter: ['class', 'style']
      });
      if (doc.body) {
        state.observer.observe(doc.body, {
          attributes: true, attributeFilter: ['class']
        });
      } else if (doc.addEventListener) {
        doc.addEventListener('DOMContentLoaded', function () {
          if (doc.body && state.observer) {
            try {
              state.observer.observe(doc.body, {
                attributes: true, attributeFilter: ['class']
              });
            } catch (e) { /* ignore */ }
            notify(true);
          }
        });
      }
    } catch (e) { /* ignore */ }
  }

  try {
    if (!state.storageBound) {
      window.addEventListener('storage', function () { notify(false); }, false);
      window.addEventListener('agy:orientationchange', function () { notify(true); }, false);
      state.storageBound = true;
    }
    if (window.matchMedia) {
      var mql = window.matchMedia('(prefers-color-scheme: dark)');
      if (mql.addEventListener) {
        mql.addEventListener('change', function () { notify(true); });
      }
    }
  } catch (e) { /* ignore */ }

  notify(true);
}
