#!/usr/bin/env python3
"""
web/patch_main.py - Dynamic patcher for Antigravity 2.35.2 web/main.js.

Safe, idempotent, and verifies every required upstream anchor before patching.
"""

import os
import re
import sys


def _patch_appearance(content):
    if "ag_desktop_mode" in content and "agy-language-select" in content:
        print("[web-patch] Desktop Mode and Language selector already present in main.js")
        return content

    hook_target = 'C=b!==3;var D=b!==2;'
    if hook_target not in content:
        print("[web-patch] kTd Appearance hook anchor not matched in main.js", file=sys.stderr)
        return None

    theme_target = 'a("themeMode")&&E.createElement(WTb,{label:"Theme",value:b,options:f,resolveOptionToDescription:iTd,resolveOptionToIconName:jTd,onSelect:g})'
    if theme_target not in content:
        print("[web-patch] kTd Appearance Theme element not matched in main.js", file=sys.stderr)
        return None

    injected_hook = (
        'var [isDesktop,setIsDesktop]=(0,E.useState)(()=>{'
        "try{if(window.Android&&typeof window.Android.isDesktopMode==='function')return window.Android.isDesktopMode();"
        "var s=localStorage.getItem('ag_desktop_mode');return s===null?!1:s==='true'}catch(_){return !1}});"
        'var onDesktopToggle=(0,E.useCallback)(v=>{'
        "setIsDesktop(v);try{localStorage.setItem('ag_desktop_mode',String(v));"
        "if(window.Android&&typeof window.Android.setDesktopMode==='function')window.Android.setDesktopMode(window.__AG_NATIVE_BRIDGE_TOKEN__,v)}catch(_){}},[]);"
        'var [uiLang,setUiLang]=(0,E.useState)(()=>{'
        "try{if(window.__agI18n&&typeof window.__agI18n.getLang==='function')return window.__agI18n.getLang();"
        "return localStorage.getItem('ag_ui_lang')||'en'}catch(_){return 'en'}});"
        '(0,E.useEffect)(()=>{var onChg=ev=>{'
        "var next=(ev&&ev.detail&&ev.detail.lang)||(window.__agI18n&&typeof window.__agI18n.getLang==='function'&&window.__agI18n.getLang())||'en';"
        'setUiLang(next)};'
        'window.addEventListener("ag-i18n-change",onChg);'
        'return()=>window.removeEventListener("ag-i18n-change",onChg)},[]);'
        'var onLangChange=(0,E.useCallback)(ev=>{'
        "var lang=ev&&ev.target?ev.target.value:'en';setUiLang(lang);"
        "try{localStorage.setItem('ag_ui_lang',lang);"
        "if(window.__agI18n&&typeof window.__agI18n.setLang==='function')window.__agI18n.setLang(lang)}catch(_){}},[]);"
        'var langOptions=(0,E.useMemo)(()=>{'
        'try{if(window.__agI18n&&typeof window.__agI18n.getSupportedLanguages==="function")return window.__agI18n.getSupportedLanguages()}'
        'catch(_){}return[{code:"en",label:"English"},{code:"zh-Hant",label:"繁體中文 (Traditional Chinese)"},{code:"zh-Hans",label:"简体中文 (Simplified Chinese)"}]},[]);'
        + hook_target
    )

    injected_theme = (
        theme_target
        + ',E.createElement(aV,{label:"Desktop Mode",description:"Use desktop viewport and user agent for the workspace",'
        + 'rightElement:E.createElement(dV,{checked:isDesktop,onCheckedChange:onDesktopToggle})})'
        + ',E.createElement(aV,{label:"Language",description:"Choose the display language for the interface",'
        + 'rightElement:E.createElement("select",{"data-testid":"agy-language-select","data-no-i18n":"1","aria-label":"Language",value:uiLang,onChange:onLangChange,'
        + 'className:"h-8 max-w-[180px] rounded-lg border border-border bg-secondary px-2.5 text-sm text-foreground cursor-pointer outline-none focus:ring-1 focus:ring-primary",'
        + 'style:{colorScheme:v==="dark"?"dark":"light"}},'
        + 'langOptions.map(o=>E.createElement("option",{key:o.code,value:o.code},o.label)))})'
    )

    content = content.replace(hook_target, injected_hook, 1)
    content = content.replace(theme_target, injected_theme, 1)
    print("[web-patch] Successfully patched Desktop Mode and 20-language selector into main.js")
    return content




def _patch_shared_native_brand_icon(content):
    marker = '/*agy-shared-native-header-icon-v1*/'
    if marker in content:
        return content
    # Export the exact existing component; never call its useId outside a React render.
    if content.count('var EWa=({className:a=""})=>{var b=Pz();') != 1 or content.count('var gz=globalThis.ReactDOM;') != 1:
        print("[web-patch] native header icon/ReactDOM anchors not matched", file=sys.stderr)
        return None
    anchor = ';var Qz=({size:a,...b})=>'
    bridge = ';' + marker + ';if(typeof window!=="undefined"){let n=0;window.__agyNativeBrandIcon=Object.freeze({Component:EWa,origin:"header/EWa",mount(host){if(!host||host.nodeType!==1)throw Error("Native brand host required");const r=gz.createRoot(host,{identifierPrefix:"agy-native-brand-"+(++n)+"-"});r.render(E.createElement(EWa,{className:"agy-native-header-component"}));let active=true;return()=>{if(active){active=false;r.unmount();}};}});window.dispatchEvent(new Event("agy-native-brand-icon-ready"));}'
    return _replace_once(content, anchor, bridge + anchor, 'share original header EWa React icon')


def _patch_native_visual_parity(content):
    marker = '/*agy-native-visual-parity-v3*/'
    if marker in content:
        return content
    anchor = 'E.createElement(NV,{screen:"Appearance"}),a?.(),'
    row = 'E.createElement($U,null,E.createElement(function AgySeasonalSetting(){return window.__agyDesktopVisuals?.renderSettings(E,aV,dV)||null})),'
    content = _replace_once(content, anchor, row + anchor, 'seasonal touches shared mobile and desktop Appearance switch')
    if content is None:
        return None
    anchor = 'modelId:a.modelId||void 0,contextWindowOptions:'
    replacement = 'modelId:a.modelId||void 0,iconDetails:a.iconDetails,contextWindowOptions:'
    content = _replace_once(content, anchor, replacement, 'preserve native model icon metadata')
    if content is None:
        return None
    return marker + content


def _patch_public_appearance_contract(content):
    marker = "/*agy-public-appearance-contract-v1*/"
    if marker in content:
        return content
    theme = 'a("themeMode")&&E.createElement(WTb,{label:"Theme",value:b,options:f,resolveOptionToDescription:iTd,resolveOptionToIconName:jTd,onSelect:g})'
    replacement = marker + 'E.createElement("div",{"data-testid":"agy-theme-mode-control"},E.createElement(WTb,{label:"Theme",value:b,options:f,resolveOptionToLabel:iTd,resolveOptionToDescription:iTd,resolveOptionToIconName:jTd,onSelect:g}))'
    content = _replace_once(content, theme, replacement, "always available named theme mode control")
    if content is None:
        return None
    content = _replace_once(content,
        'E.createElement(aV,{label:"Desktop Mode",description:"Use desktop viewport and user agent for the workspace",',
        'E.createElement(aV,{label:"Desktop Mode",labelId:"agy-desktop-mode-label",descriptionId:"agy-desktop-mode-description",description:"Use desktop viewport and user agent for the workspace",',
        "desktop mode label association")
    if content is None:
        return None
    return _replace_once(content,
        'rightElement:E.createElement(dV,{checked:isDesktop,onCheckedChange:onDesktopToggle})',
        'rightElement:E.createElement(dV,{"data-testid":"agy-desktop-mode-toggle","aria-labelledby":"agy-desktop-mode-label","aria-describedby":"agy-desktop-mode-description",checked:isDesktop,onCheckedChange:onDesktopToggle})',
        "desktop mode accessible switch")

def _patch_account_pro_badge(content):
    if "agy-liquid-pro-badge" in content:
        print("[web-patch] Liquid-glass tier badge already present in main.js")
        return content

    marker = '"data-testid":"settings-nav-item-Account"'
    idx = content.find(marker)
    if idx == -1:
        print("[web-patch] settings-nav-item-Account marker not found in main.js", file=sys.stderr)
        return None

    win_start = max(0, idx - 260)
    win_end = min(len(content), idx + 700)
    window_text = content[win_start:win_end]

    pic_pattern = re.compile(r'([A-Za-z0-9_$]+)=\1\?\.profilePictureUrl\|\|void 0;')
    pm = pic_pattern.search(window_text)
    if not pm:
        print("[web-patch] Account profilePictureUrl statement not matched in main.js", file=sys.stderr)
        return None

    F = pm.group(1)
    tier_inject = (
        f'var __agyTierId=({F}?.userTier?.id||"").toLowerCase(),'
        f'__agyTierDesc=({F}?.userTier?.description||"").toLowerCase(),'
        f'__agyTierName=({F}?.userTier?.name||"").toLowerCase(),'
        f'__agyPlanName=({F}?.planStatus?.planInfo?.planName||"").toLowerCase(),'
        f'__agyTierRaw=__agyTierDesc+" "+__agyTierId+" "+__agyTierName,'
        f'__agyTierSrc=/(?:^|[^a-z])free(?:$|[^a-z])/.test(__agyTierRaw)?"":/(?:^|[^a-z])(?:ultra|pro|plus|enterprise)(?:$|[^a-z])/.test(__agyTierRaw)?__agyTierRaw:__agyPlanName,'
        f'__agyPlanBadge=/(?:^|[^a-z])ultra(?:$|[^a-z])/.test(__agyTierSrc)?"Ultra":'
        f'/(?:^|[^a-z])pro(?:$|[^a-z])/.test(__agyTierSrc)?"Pro":'
        f'/(?:^|[^a-z])plus(?:$|[^a-z])/.test(__agyTierSrc)?"Plus":"";'
        + pm.group(0)
    )
    window_text = window_text[:pm.start()] + tier_inject + window_text[pm.end():]

    avatar_pattern = re.compile(
        r'E\.createElement\(Iib,\{src:([A-Za-z0-9_$]+),name:([A-Za-z0-9_$]+),email:([A-Za-z0-9_$]+),\s*size:28\}\)'
    )
    am = avatar_pattern.search(window_text)
    if not am:
        print("[web-patch] Account avatar element pattern not matched in main.js", file=sys.stderr)
        return None

    avatar_el = am.group(0)
    avatar_el_lg = avatar_el.replace("size:28", "size:31")
    avatar_wrapped = f'(__agyPlanBadge?E.createElement("span",{{className:"agy-avatar-sub-ring agy-avatar-sub-ring-sm"}},{avatar_el_lg}):{avatar_el})'
    window_text = window_text[:am.start()] + avatar_wrapped + window_text[am.end():]

    acc_pattern = re.compile(
        r'E\.createElement\("div",\{className:"flex flex-col min-w-0 flex-1"\},'
        r'E\.createElement\("span",\{className:"text-foreground truncate select-none"\},([A-Za-z0-9_$]+)\),'
        r'([A-Za-z0-9_$]+)&&([A-Za-z0-9_$]+)&&E\.createElement\("span",\{className:"text-sm text-muted-foreground truncate select-none"\},\3\)\)'
    )
    m = acc_pattern.search(window_text)
    if not m:
        print("[web-patch] Account profile text block pattern not matched in main.js", file=sys.stderr)
        return None

    K, G, H = m.group(1), m.group(2), m.group(3)
    replacement = (
        f'E.createElement("div",{{className:"flex flex-col min-w-0 flex-1"}},'
        f'E.createElement("div",{{className:"flex items-center gap-1.5 min-w-0"}},'
        f'E.createElement("span",{{className:"text-foreground truncate select-none"}},{K}),'
        f'__agyPlanBadge&&E.createElement("span",{{className:"agy-liquid-pro-badge","data-no-i18n":"1"}},__agyPlanBadge)),'
        f'{G}&&{H}&&E.createElement("span",{{className:"text-sm text-muted-foreground truncate select-none"}},{H}))'
    )

    updated_window = window_text[:m.start()] + replacement + window_text[m.end():]
    print("[web-patch] Successfully patched dynamic liquid-glass tier badge into $Ob")
    return content[:win_start] + updated_window + content[win_end:]


def _patch_mobile_live_pager(content):
    if "data-agy-pager-track" in content:
        print("[web-patch] Mobile live 2-panel pager already present in main.js")
        return content

    # 1. Patch und() mobile header to accept {forceHome, forceChat, onBack},
    #    add desktop-style toolbar next to logo on Home, and remove top-right Settings gear.
    und_sig = 'var und=E.memo(function(){var a=bk(),b=CS(),c=vS(),{product:d}=oL(),f=VZ(),g=a.get("settingsFeature"),h=nQ(),'
    und_idx = content.find(und_sig)
    if und_idx == -1:
        print("[web-patch] und() mobile header signature not matched in main.js", file=sys.stderr)
        return None

    und_win = content[und_idx : und_idx + 2400]
    back_target = 'onClick:()=>{c()},"aria-label":"Back to home",dataTestId:"mobile-back-to-home"'
    logo_target = 'E.createElement(EWa,{className:"!h-[18px] !w-[18px] shrink-0 mx-2"})'
    gear_target = 'b&&g&&E.createElement(ZX,{iconName:"settings",'
    search_right_target = 'b&&h&&E.createElement(ZX,{iconName:"search",'
    if back_target not in und_win or logo_target not in und_win or gear_target not in und_win:
        print("[web-patch] und() inner anchors not matched in main.js", file=sys.stderr)
        return None

    und_sig_repl = 'var und=E.memo(function(__agyP){var a=bk(),b=(__agyP&&__agyP.forceHome)?!0:(__agyP&&__agyP.forceChat)?!1:CS(),c=vS(),{product:d}=oL(),f=VZ(),g=a.get("settingsFeature"),h=nQ(),'
    logo_with_toolbar = (
        logo_target
        + ',E.createElement("div",{className:"flex items-center gap-0.5 ml-1"},'
        + 'E.createElement(ZX,{iconName:"dock_to_right",onClick:()=>{window.__agyPagerSetPane&&window.__agyPagerSetPane("chat",!0)},"aria-label":"Toggle Sidebar",dataTestId:"sidebar-toggle",size:"icon-touch"}),'
        + 'E.createElement(Dkd,null),'
        + 'h&&E.createElement(ZX,{iconName:"search",onClick:()=>{k(Pg.CONVERSATION_PICKER_OPEN,"sidebar_search_button");h.executeCommand("openConvoPicker")},"aria-label":"Search Conversations",dataTestId:"sidebar-search-button",size:"icon-touch"}))'
    )
    back_repl = 'onClick:()=>{if(__agyP&&__agyP.onBack)__agyP.onBack();else c();},"aria-label":"Back to home",dataTestId:"mobile-back-to-home"'
    title_target = 'u?E.createElement("span",{className:"truncate font-medium text-foreground px-1","data-testid":"mobile-plugin-view-title"},u.title):E.createElement(Mkd,{cascadeId:r,hideWorkspace:!0,disableRename:!0})'
    title_repl = (
        'u?E.createElement("span",{className:"truncate font-medium text-foreground px-1","data-testid":"mobile-plugin-view-title"},u.title):'
        '(!r&&typeof window!=="undefined"&&((window.location.pathname||"").startsWith("/customizations")||(window.location.pathname||"").startsWith("/sidecars")))?'
        'E.createElement("span",{className:"truncate font-medium text-foreground px-1","data-testid":"mobile-subpage-title"},'
        '(window.location.pathname||"").startsWith("/sidecars")?"Automations":"Customizations"):'
        'E.createElement(Mkd,{cascadeId:r,hideWorkspace:!0,disableRename:!0})'
    )
    if title_target not in und_win:
        print("[web-patch] und() title anchor not matched in main.js", file=sys.stderr)
        return None

    und_win_patched = (
        und_win.replace(und_sig, und_sig_repl, 1)
        .replace(logo_target, logo_with_toolbar, 1)
        .replace(back_target, back_repl, 1)
        .replace(title_target, title_repl, 1)
        .replace(gear_target, '!1&&' + gear_target, 1)
        .replace(search_right_target, '!1&&' + search_right_target, 1)
    )
    content = content[:und_idx] + und_win_patched + content[und_idx + 2400 :]

    # 2. Patch Dtd + Etd: Dtd renders official sidebar (Atd + grd/ytd/qtd + ztd footer),
    #    Etd renders Vqd at "/".
    dtd_pat = re.compile(
        r'var Dtd=\(\)=>\{var a=G0\(\),b=Ctd\(\),c=lk\(\),\{q:d\}=SR\(\{strict:!1\}\).*?var Etd=\(\)=>\{var a=CS\(\),b=xQ\(\);return a\?b\?E\.createElement\(Dtd,null\):E\.createElement\(Vqd,null\):null\};',
        re.DOTALL,
    )
    if not dtd_pat.search(content):
        print("[web-patch] Dtd/Etd pattern not matched in main.js", file=sys.stderr)
        return None

    dtd_repl = (
        'var Dtd=()=>{var a=G0(),f=(0,E.useRef)(null),g=(0,E.useRef)(null),h=(0,E.useRef)(null),[k,l]=(0,E.useState)(0);'
        '(0,E.useEffect)(()=>{var m=()=>{var p=h.current?.offsetTop??0;l(q=>q!==p?p:q)};m();'
        'if(typeof ResizeObserver!=="undefined"&&g.current){var n=new ResizeObserver(m);n.observe(g.current,{box:"border-box"});return()=>{n.disconnect()}}},[]);'
        'l6("MOBILE_HOME_VIEW");return E.createElement("div",{"data-media-drop-scope":"",className:"w-full h-full flex flex-col min-h-0 bg-sidebar"},'
        'E.createElement("div",{className:"shrink-0 px-2 pt-2"},E.createElement(Atd,{showNewConversation:!0,compact:!1,conciergeTestId:"mobile-home-concierge",surface:"sidebar"})),'
        'E.createElement("div",{className:"mt-2 mx-2 h-px shrink-0 bg-border/50"}),'
        'E.createElement("div",{ref:f,["data-sidebar-scroll-container"]:"true",className:"flex-1 min-h-0 overflow-y-auto flex flex-col relative pb-2"},'
        'E.createElement("div",{ref:g,className:"shrink-0 flex flex-col empty:hidden gap-2 pt-2 pb-2"},!a&&E.createElement(grd,{surface:"sidebar"}),E.createElement(ytd,{surface:"sidebar"})),'
        'E.createElement("div",{ref:h,className:"shrink-0"},E.createElement(W9c,null,E.createElement(qtd,{surface:"sidebar",scrollElementRef:f,scrollMargin:k})))),'
        'E.createElement("div",{className:"shrink-0 border-t border-border/50 pb-[max(8px,env(safe-area-inset-bottom))]"},E.createElement(ztd,null)))};'
        'var Etd=()=>CS()?E.createElement(Vqd,null):null;'
    )
    content = dtd_pat.sub(lambda _: dtd_repl, content, count=1)

    # 3. Patch dxd() mobile shell into 200vw 2-panel live swipe track.
    dxd_target = (
        'E.createElement(Owd,{className:"flex-1 flex flex-col min-h-0 browser-hole-ancestor",'
        'header:E.createElement(und,null),headerHeight:"auto"},E.createElement(XXc.Provider,{value:C},a)),'
    )
    if dxd_target not in content:
        print("[web-patch] dxd() Owd shell pattern not matched in main.js", file=sys.stderr)
        return None

    dxd_repl = (
        'E.createElement("div",{className:"flex-1 min-h-0 w-screen overflow-hidden relative","data-agy-pager-viewport":"1"},'
        'E.createElement("div",{className:"agy-pager-track flex h-full w-[200vw]","data-agy-pager-track":"1"},'
        'E.createElement("div",{className:"w-screen h-full shrink-0 flex flex-col min-w-0 border-r border-border bg-sidebar","data-agy-pager-home":"1"},'
        'E.createElement(Owd,{className:"flex-1 flex flex-col min-h-0",header:E.createElement(und,{forceHome:!0}),headerHeight:"auto"},E.createElement(Dtd,null))),'
        'E.createElement("div",{className:"w-screen h-full shrink-0 flex flex-col min-w-0 bg-background","data-agy-pager-chat":"1"},'
        'E.createElement(Owd,{className:"flex-1 flex flex-col min-h-0 browser-hole-ancestor",'
        'header:E.createElement(und,{forceChat:!0,onBack:()=>{var p=window.location.pathname||"";if((p.startsWith("/customizations/")&&p!=="/customizations/installed")||p.startsWith("/sidecars/")){window.history.back()}else{window.__agyPagerSetPane&&window.__agyPagerSetPane("home",!0)}}}),headerHeight:"auto"},'
        'E.createElement(XXc.Provider,{value:C},a))))),'
    )
    content = content.replace(dxd_target, dxd_repl, 1)
    print("[web-patch] Successfully patched live 2-panel mobile swipe pager into und, Dtd/Etd & dxd")
    return content


def _patch_orchestrator_and_plugins(content):
    if "agy-orch-plugins-patched" in content:
        print("[web-patch] Orchestrator & plugins gating already patched in main.js")
        return content

    # 1. Unlock Orchestrator gating (O2d) for both model selector (Pdd/Ydd) and Models Settings (UVb).
    o2d_target = 'O2d={feature:{visible:!1},applyAll:[{runtimeGating:{customFlag:"enable-orchestrator-model-selection"},feature:{visible:!0}}],important:[W$]}'
    o2d_repl = 'O2d={/*agy-orch-plugins-patched*/feature:{visible:!0},applyAll:[{runtimeGating:{customFlag:"enable-orchestrator-model-selection"},feature:{visible:!0}}],important:[W$]}'
    if o2d_target not in content:
        print("[web-patch] O2d orchestrator gating not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(o2d_target, o2d_repl, 1)

    # 2. Override feature getter for plugins & pluginAuth.
    vka_target = '}get(a){var b=this.getCache.get(a);if(b!==void 0)return b;'
    vka_repl = '}get(a){if(a==="plugins"||a==="pluginAuth")return!0;var b=this.getCache.get(a);if(b!==void 0)return b;'
    if vka_target not in content:
        print("[web-patch] Feature store get(a) signature not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(vka_target, vka_repl, 1)

    # 3. Default plugins & pluginAuth configs to true.
    p_cfg_target = 'plugins:{feature:!1,applyAll:[{runtimeGating:{customFlag:"enable-plugins"},feature:!0}]}'
    p_cfg_repl = 'plugins:{feature:!0,applyAll:[{runtimeGating:{customFlag:"enable-plugins"},feature:!0}]}'
    if p_cfg_target not in content:
        print("[web-patch] plugins feature config not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(p_cfg_target, p_cfg_repl, 1)

    pa_target = 'pluginAuth:{feature:!1,applyAll:[{runtimeGating:{customFlag:"enable-plugin-auth"},feature:!0}]}'
    pa_repl = 'pluginAuth:{feature:!0,applyAll:[{runtimeGating:{customFlag:"enable-plugin-auth"},feature:!0}]}'
    if pa_target in content:
        content = content.replace(pa_target, pa_repl, 1)

    print("[web-patch] Successfully enabled Orchestrator (O2d) and Plugins/PluginAuth")
    return content


def _patch_local_orchestrator(content):
    if "agy-local-orchestrator-routing" in content:
        return content
    changes = [
        ('Pdd=({model:a})=>{var {setSelectedModel:b,', 'Pdd=({model:a})=>{var {modelOptions:__agyRowModels,setSelectedModel:b,'),
        ('p=YV(a)&&g.length>0,q=YV(c),r=q&&c', 'p=YV(a)&&g.length>0,__agyRowLocal=Boolean(window.__agyLocalOrchestrator?.resolvePlan(window.__agyLocalOrchestrator.getConfiguration(),__agyRowModels)),q=!__agyRowLocal&&YV(c),r=q&&c'),
        ('M=H?L:c?.label===a.label,N=jhc', 'M=H?L:!__agyRowLocal&&c?.label===a.label,N=jhc'),

        ('Hdd=a=>{var b=a.setSelectedModel,', 'Hdd=a=>{var b=opt=>{window.__agyLocalOrchestrator?.disable();a.setSelectedModel(opt)},'),
        ('function vYb(a,b=!0,c){var d=', 'function vYb(a,b=!0,c){/*agy-local-orchestrator-routing*/var __agyAllowLocal=b,__agyLocal=window.__agyLocalOrchestrator,__agyLocalCfg=__agyLocal?__agyLocal.useConfiguration(E):null;var d='),
        ('var v=b?.planModel,w=b?.executionModel;return(0,E.useMemo)', 'var __agyLocalModels=ul(RB),__agyLocalPlan=__agyAllowLocal&&__agyLocal?__agyLocal.resolvePlan(__agyLocalCfg,__agyLocalModels):null;var v=__agyLocalPlan?.planModel??b?.planModel,w=__agyLocalPlan?.executionModel??b?.executionModel;return(0,E.useMemo)'),
        ('var Idd=E.forwardRef(({suppressShortcutTooltip:a,tooltipNote:b,className:c,...d},f)=>{var {selectedModel:g,', 'var Idd=E.forwardRef(({suppressShortcutTooltip:a,tooltipNote:b,className:c,...d},f)=>{var __agyLocal=window.__agyLocalOrchestrator,__agyLocalCfg=__agyLocal?__agyLocal.useConfiguration(E):null;var {modelOptions:__agyLocalOptions,selectedModel:g,'),
        ('H=g?.quotaInfo!=void 0&&g.quotaInfo.remainingFraction>0&&g.quotaInfo.remainingFraction<.2,{label:I,', 'H=g?.quotaInfo!=void 0&&g.quotaInfo.remainingFraction>0&&g.quotaInfo.remainingFraction<.2,__agyLocalActive=Boolean(__agyLocal?.resolvePlan(__agyLocalCfg,__agyLocalOptions)),{label:I,'),
        ('g&&(u?(S="Orchestrator",ca=\nv?"Default (Gemini Pro)"', 'g&&((u||__agyLocalActive)?(S="Orchestrator",ca=\n__agyLocalActive?uVb(__agyLocalOptions.find(o=>o.value===__agyLocalCfg.architect)??g,k):v?"Default (Gemini Pro)"'),
        ('[g,h,k,u,l,n,p,v,w]),N=r?.selected', '[g,h,k,u,l,n,p,v,w,__agyLocalActive,__agyLocalCfg,__agyLocalOptions]),N=r?.selected'),
    ]
    for target, replacement in changes:
        content = _replace_once(content, target, replacement, "local Orchestrator available-model wiring")
        if content is None:
            return None
    return content


def _patch_settings_layout(content):
    if "agy-settings-layout-patched" in content:
        print("[web-patch] Settings layout patch already present in main.js")
        return content

    # 1. Insert AgyEnvironment right after App (Application) in bPb and cPb, and always show App screen.
    bpb_target = 'var bPb=[{screen:"General"},{screen:"Projects",label:"Projects"},{screen:"Agents",label:"Agents"},{screen:"Environments",label:"Environments"},{screen:"App",label:"Application"},'
    bpb_repl = 'var bPb=[/*agy-settings-layout-patched*/{screen:"General"},{screen:"Projects",label:"Projects"},{screen:"Agents",label:"Agents"},{screen:"Environments",label:"Environments"},{screen:"App",label:"Application"},{screen:"AgyEnvironment",label:"Permissions & Environment"},{screen:"AgySystemPrompts",label:"System Prompts"},'
    if bpb_target not in content:
        print("[web-patch] bPb settings screens array not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(bpb_target, bpb_repl, 1)

    cpb_target = 'function cPb(a,b){return bPb.map(c=>c.screen).filter(c=>(!dj.includes(c)||b.includes(c))&&a(c))}'
    cpb_repl = 'function cPb(a,b){return bPb.map(c=>c.screen).filter(c=>c==="AgyEnvironment"||c==="AgySystemPrompts"||(!dj.includes(c)||b.includes(c))&&a(c))}'
    if cpb_target not in content:
        print("[web-patch] cPb filter function not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(cpb_target, cpb_repl, 1)

    app_gate_target = 'App:{feature:{visible:!1},applyFirst:[{runtimeGating:{host:[Zi.Electron,Zi.Web.Desktop.RemoteControl,Zi.Web.Mobile.RemoteControl]},feature:{visible:!0}}],important:[W$]}'
    app_gate_repl = 'App:{feature:{visible:!0},important:[W$]}'
    if app_gate_target not in content:
        print("[web-patch] S2d.App gating not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(app_gate_target, app_gate_repl, 1)

    # 2. Patch zRb (Application -> Version) to show App version + Core version,
    #    and guard ARb notificationService safely.
    zrb_target = (
        'function zRb(){var {currentVersion:a}=yRb(),b=bk().get("electronNativeFeature");'
        'return(a=a||b?.appVersion)?E.createElement("div",{className:"flex flex-col gap-4"},'
        'E.createElement("div",{className:"font-medium"},"Version"),E.createElement($U,null,'
        'E.createElement(aV,{label:"App version",rightElement:E.createElement("span",{"data-testid":"app-version",className:"text-muted-foreground font-mono select-text"},a)}))):null};'
    )
    zrb_repl = (
        'function zRb(){var {currentVersion:a}=yRb(),b=bk().get("electronNativeFeature"),'
        '__agyCfg=(typeof window!=="undefined"&&window.__APP_CONFIG__)||{},'
        '__agyApp=b?.appVersion||__agyCfg.appVersion||a,'
        '__agyCore=__agyCfg.coreVersion||"2.35.2";'
        'return(__agyApp||__agyCore)?E.createElement("div",{className:"flex flex-col gap-4"},'
        'E.createElement("div",{className:"font-medium"},"Version"),E.createElement($U,null,'
        '__agyApp&&E.createElement(aV,{label:"App version",rightElement:E.createElement("span",{"data-testid":"app-version",className:"text-muted-foreground font-mono select-text"},__agyApp)}),'
        '__agyCore&&__agyCore!==__agyApp&&E.createElement(aV,{label:"Core version",rightElement:E.createElement("span",{"data-testid":"core-version",className:"text-muted-foreground font-mono select-text"},__agyCore)}))):null};'
    )
    if zrb_target not in content:
        print("[web-patch] zRb() Version component not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(zrb_target, zrb_repl, 1)

    arb_target = 'var ARb=({title:a="Notifications"})=>{var b=ud().core.notificationService,c=(0,E.useCallback)(async()=>{var d=e,f=e;try{f(await d(b.openPreferences()))}finally{d()}},[b]);'
    arb_repl = 'var ARb=({title:a="Notifications"})=>{var b=ud()?.core?.notificationService,c=(0,E.useCallback)(async()=>{var d=e,f=e;try{b?.openPreferences&&f(await d(b.openPreferences()))}finally{d()}},[b]);if(!b)return null;'
    if arb_target not in content:
        print("[web-patch] ARb() notificationService binding not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(arb_target, arb_repl, 1)

    # 3. Inject __agyEnvironmentSettings (clean full-width action buttons) & wire into w0b and J3b.
    w0b_target = 'function w0b(a,b=!0){'
    if w0b_target not in content:
        print("[web-patch] w0b() switch not matched in main.js", file=sys.stderr)
        return None

    env_screen_comp = (
        'function __agyCallNativeJson(m,arg){'
        'try{var br=typeof window!=="undefined"?window.Android:null,tk=typeof window!=="undefined"?window.__AG_NATIVE_BRIDGE_TOKEN__:null;'
        'if(!br||typeof br[m]!=="function")return null;'
        'var raw=arguments.length>1?br[m](tk,arg):br[m](tk);return raw?JSON.parse(raw):null}catch(ex){return{error:String(ex)}}}'
        'function __agyCallNativeAsync(m,arg){'
        'var hasArg=arguments.length>1;'
        'return new Promise(function(resolve){'
        'try{var br=typeof window!=="undefined"?window.Android:null,tk=typeof window!=="undefined"?window.__AG_NATIVE_BRIDGE_TOKEN__:null;'
        'if(!br)return resolve(null);'
        'var am=m+"Async";'
        'if(typeof br[am]==="function"){'
        'window.__agyEnvCbs=window.__agyEnvCbs||{};'
        'if(!window.__agyEnvCb){window.__agyEnvCb=function(id,raw){'
        'var fn=window.__agyEnvCbs&&window.__agyEnvCbs[id];'
        'if(fn){delete window.__agyEnvCbs[id];try{fn(raw?JSON.parse(raw):null)}catch(e){fn({error:String(e)})}}};}'
        'var reqId="env_"+Date.now()+"_"+Math.random().toString(36).slice(2);'
        'window.__agyEnvCbs[reqId]=resolve;'
        'hasArg?br[am](tk,arg,reqId):br[am](tk,reqId);return}'
        'resolve(hasArg?__agyCallNativeJson(m,arg):__agyCallNativeJson(m))'
        '}catch(ex){resolve({error:String(ex)})}})}'
        'function __agyBadge(text,tone){'
        'try{typeof window!=="undefined"&&window.__agySettingsUI&&typeof window.__agySettingsUI.ensureStyles==="function"&&window.__agySettingsUI.ensureStyles()}catch(_){}'
        'var cls=tone==="green"?"agy-badge-green":tone==="orange"?"agy-badge-orange":tone==="red"?"agy-badge-red":tone==="blue"?"agy-badge-blue":"agy-badge-neutral";'
        'return E.createElement("span",{className:"inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border max-w-full truncate shrink-0 "+cls},text)}'
        'function __agyEnvironmentSettings(){'
        'if(typeof window!=="undefined"&&window.__agyEnvSettings&&typeof window.__agyEnvSettings.render==="function"){'
        'return window.__agyEnvSettings.render({E,YU,bV,$U,aV,dV,lJ,IV,JV,rx,__agyBadge,callNativeAsync:__agyCallNativeAsync})}'
        'return E.createElement(YU,{title:"Permissions & Environment"},E.createElement(bV,{title:"Permissions & Environment"},E.createElement($U,null,E.createElement(aV,{label:"Environment Settings",rightElement:__agyBadge("Loading...","orange")}))))}'
    )

    sys_prompt_comp = (
        'function __agySystemPromptsSettings(){'
        'return(typeof window!=="undefined"&&window.__agySystemPrompts&&typeof window.__agySystemPrompts.renderSystemPrompts==="function")'
        '?window.__agySystemPrompts.renderSystemPrompts({E,YU,bV,$U,aV,dV,lJ,IV,JV,rx,__agyBadge,Select:IV}):null}'
    )

    content = content.replace(
        w0b_target,
        env_screen_comp + sys_prompt_comp + 'function w0b(a,b=!0){if(a==="AgyEnvironment")return E.createElement(__agyEnvironmentSettings,null);if(a==="AgySystemPrompts")return E.createElement(__agySystemPromptsSettings,null);',
        1,
    )

    j3b_app_lf = 'E.createElement("div",{style:{display:b==="App"?"block":"none"}},E.createElement(bUb,null)),'
    j3b_app_repl = j3b_app_lf + 'E.createElement("div",{style:{display:b==="AgyEnvironment"?"block":"none"}},E.createElement(__agyEnvironmentSettings,null)),E.createElement("div",{style:{display:b==="AgySystemPrompts"?"block":"none"}},E.createElement(__agySystemPromptsSettings,null)),'
    if j3b_app_lf not in content:
        print("[web-patch] J3b App panel not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(j3b_app_lf, j3b_app_repl, 1)

    print("[web-patch] Successfully patched Application/Version, AgyEnvironment screen & J3b wiring")
    return content


def _replace_once(content, target, repl, label):
    if target in content:
        return content.replace(target, repl, 1)
    alt = target.replace("\n", "")
    if alt != target and alt in content:
        return content.replace(alt, repl, 1)
    print(f"[web-patch] {label} anchor not matched in main.js", file=sys.stderr)
    return None


def _patch_ui_unify_and_sync(content):
    if "agy-ui-unify-sync-patched" in content:
        print("[web-patch] UI unification & orientation state sync already present in main.js")
        return content

    # 1. Shared orientation-safe state + CVb(a, initPath) with replace() & duplicate push guard.
    cvb_target = (
        'function CVb(a){var [b,c]=E.useState([]),[d,f]=E.useState([]),[g,h]=E.useState(null),[k,l]=E.useState(void 0),'
        'm=E.useCallback(q=>{c(r=>[...r,q]);f(r=>r.filter(u=>u!==q))},[]),'
        'n=E.useCallback(()=>{c(q=>{if(q.length===0)return q;var r=q[q.length-1];f(u=>u.includes(r)?u:[...u,r]);return q.slice(0,-1)})},[]),'
        'p=E.useCallback(q=>{f(r=>r.filter(u=>u!==q))},[]);'
        'E.useEffect(()=>{a||(c([]),f([]))},[a]);'
        'return E.useMemo(()=>({path:b,exiting:d,push:m,pop:n,onExited:p,host:g,setHost:h,activeHeight:k,setActiveHeight:l}),\n[b,d,m,n,p,g,k])}'
    )
    cvb_repl = (
        '/*agy-ui-unify-sync-patched*/'
        'var __agySettingsState={sessionOpen:!1,lastTargetKey:"",atMobileRoot:!0,generalSubview:"main",projectSubview:"main",browserSubview:!1,autoCreateOpen:!1};'
        'function __agyDeriveSettingsPath(sc,ws,pid,cid){'
        'if(ws)return "workspace:"+ws;'
        'if(pid)return "project:"+pid;'
        'if(cid&&(sc==="Project General"||sc==="Project Folders"||sc==="Project Agent"))return "project:"+cid;'
        'return sc||"General"}'
        'function CVb(a,__init){'
        'var [b,c]=E.useState(()=>Array.isArray(__init)&&__init.length>0?__init:[]),'
        '[d,f]=E.useState([]),[g,h]=E.useState(null),[k,l]=E.useState(void 0),'
        'm=E.useCallback(q=>{c(r=>r.length>0&&r[r.length-1]===q?r:[...r,q]);f(r=>r.filter(u=>u!==q))},[]),'
        '__rep=E.useCallback(q=>{c(q?[q]:[]);f([])},[]),'
        'n=E.useCallback(()=>{c(q=>{if(q.length===0)return q;var r=q[q.length-1];f(u=>u.includes(r)?u:[...u,r]);return q.slice(0,-1)})},[]),'
        'p=E.useCallback(q=>{f(r=>r.filter(u=>u!==q))},[]);'
        'E.useEffect(()=>{a||(c([]),f([]))},[a]);'
        'return E.useMemo(()=>({path:b,exiting:d,push:m,replace:__rep,pop:n,onExited:p,host:g,setHost:h,activeHeight:k,setActiveHeight:l}),[b,d,m,__rep,n,p,g,k])}'
    )
    content = _replace_once(content, cvb_target, cvb_repl, "CVb")
    if content is None:
        return None

    # 2. EVb: support instant mount (no slide-in flash on landscape->portrait rotation),
    #    pin full-height header outside masked scroll area, and tag active detail scroll for viewport.js.
    evb_head_target = (
        'function EVb({offset:a,active:b,depth:c,exiting:d=!1,header:f,footer:g,onExited:h,setActiveHeight:k,panelRef:l,pad:m=!0,children:n}){'
        'var p=E.useRef(null),q=E.useCallback(B=>{p.current=B;l?.(B)},[l]),r=E.useRef(null),{scrollRef:u,scrollElement:v,overflow:w,onScroll:x}=MJ(),y=E.useRef(h);y.current=h;var [z,A]=E.useState(c===0);'
    )
    evb_head_repl = (
        'function EVb({offset:a,active:b,depth:c,exiting:d=!1,instant:__inst=!1,header:f,footer:g,onExited:h,setActiveHeight:k,panelRef:l,pad:m=!0,children:n}){'
        'var p=E.useRef(null),q=E.useCallback(B=>{p.current=B;l?.(B)},[l]),r=E.useRef(null),{scrollRef:u,scrollElement:v,overflow:w,onScroll:x}=MJ(),y=E.useRef(h);y.current=h;var [z,A]=E.useState(c===0||!!__inst);'
    )
    content = _replace_once(content, evb_head_target, evb_head_repl, "EVb head")
    if content is None:
        return None

    evb_ret_target = (
        'E.createElement("div",{ref:u,onScroll:x,className:b?"flex-1 overflow-y-auto overscroll-contain":"overflow-hidden",'
        'style:{maskImage:w.top&&w.bottom?"linear-gradient(to bottom, transparent, black 12px, black calc(100% - 12px), transparent)":w.top?"linear-gradient(to bottom, transparent, black 12px)":\n'
        'w.bottom?"linear-gradient(to bottom, black calc(100% - 12px), transparent)":void 0}},'
        'E.createElement("div",{ref:r},f,E.createElement("div",{className:kj("flex flex-col",m?"gap-px p-1":"")},n))),g)}'
    )
    evb_ret_repl = (
        '(!k&&f?f:null),'
        'E.createElement("div",{ref:u,onScroll:x,"data-agy-settings-scroll":(!k&&b&&c>0)?"1":void 0,'
        'className:b?"flex-1 overflow-y-auto overscroll-contain":"overflow-hidden",'
        'style:{maskImage:w.top&&w.bottom?"linear-gradient(to bottom, transparent, black 12px, black calc(100% - 12px), transparent)":w.top?"linear-gradient(to bottom, transparent, black 12px)":'
        'w.bottom?"linear-gradient(to bottom, black calc(100% - 12px), transparent)":void 0}},'
        'E.createElement("div",{ref:r},(k?f:null),E.createElement("div",{className:kj("flex flex-col",m?"gap-px p-1":"")},n))),g)}'
    )
    content = _replace_once(content, evb_ret_target, evb_ret_repl, "EVb return")
    if content is None:
        return None

    # 3. Unify x0b (active highlight), z0b (breadcrumb header), and A0b (portrait Settings synced with Redux
    #    + restored Projects list & Not in Project / Conversations matching desktop w3b).
    x0b_target = (
        'function x0b({text:a,label:b,onClick:c}){return E.createElement("button",{type:"button","data-testid":`settings-nav-item-${a}`,'
        'className:kj("flex items-center gap-1.5 group mx-1 px-3 py-2.5 rounded-lg cursor-pointer","border-none bg-transparent text-left outline-none transition-colors","hover:bg-sidebar-muted"),onClick:c},'
        'E.createElement("span",{className:"flex-1 truncate text-foreground select-none"},b??a),E.createElement(rx,{name:"chevron_right",size:20,className:"text-muted-foreground"}))}'
    )
    x0b_repl = (
        'function x0b({text:a,label:b,onClick:c,isActive:d=!1}){return E.createElement("button",{type:"button","data-testid":`settings-nav-item-${a}`,'
        'className:kj("flex items-center gap-1.5 group mx-1 px-3 py-2.5 rounded-lg cursor-pointer","border-none text-left outline-none transition-colors",'
        'd?"bg-sidebar-secondary text-foreground font-medium":"bg-transparent hover:bg-sidebar-muted"),onClick:c},'
        'E.createElement("span",{className:"flex-1 truncate text-foreground select-none"},b??a),E.createElement(rx,{name:"chevron_right",size:20,className:"text-muted-foreground"}))}'
    )
    content = _replace_once(content, x0b_target, x0b_repl, "x0b")
    if content is None:
        return None

    z0b_target = (
        'function z0b({onBack:a}){return E.createElement("div",{className:"sticky top-0 z-10 flex items-center border-b border-border bg-background px-1 py-1"},'
        'E.createElement(lJ,{type:"button",variant:"ghost",size:"md","aria-label":"Back",onClick:a},E.createElement(rx,{name:"chevron_left",size:20}),"Back"))}'
    )
    z0b_repl = (
        'function z0b({onBack:a}){var b=B0b(),c=b[b.length-1]||"";'
        'return E.createElement("div",{className:"shrink-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-background px-2 py-1.5"},'
        'E.createElement(lJ,{type:"button",variant:"ghost",size:"md","aria-label":"Back",onClick:a},E.createElement(rx,{name:"chevron_left",size:20}),"Back"),'
        'c&&E.createElement("span",{className:"text-sm font-medium text-muted-foreground truncate pr-2 select-none"},c))}'
    )
    content = _replace_once(content, z0b_target, z0b_repl, "z0b")
    if content is None:
        return None

    a0b_target = (
        'var A0b=()=>{var a=tl(),b=bk().settings.isScreenVisible("Provide Feedback"),{sharedNavItems:c,globalScreens:d,workspaces:f,showWorkspacesSection:g}=t0b();'
        'b=[...c.filter(p=>p!=="Account"),...d,...(b?["Provide Feedback"]:[])];'
        'var h=CVb(!0),k=h.path.length,l=k===0,m=h.path[0]??h.exiting[0],n=m?.startsWith("workspace:");'
        'return E.createElement("div",{ref:h.setHost,className:"relative h-full w-full overflow-hidden"},'
        'E.createElement(EVb,{offset:-k,active:l,depth:0,footer:c.includes("Account")?E.createElement("div",\n{className:"flex flex-col border-t border-border p-1"},'
        'E.createElement($Ob,{showChevron:!0,className:"mx-1 px-3 py-2.5",onClick:()=>{a(BE("Account"));h.push("Account")}})):void 0},'
        'E.createElement(y0b,{text:"Settings"}),b.map(p=>E.createElement(x0b,{key:p,text:p,label:ZU(p),onClick:()=>{a(BE(p));h.push(p)}})),'
        'g&&E.createElement(E.Fragment,null,E.createElement(y0b,{text:"Workspaces"}),f.map(p=>E.createElement(x0b,{key:p.uri,text:p.name,onClick:()=>{var q=p.uri;a(u8a({workspaceUri:q}));h.push(`workspace:${q}`)}})))),\n'
        'm&&E.createElement(EVb,{offset:1-k,active:k===1,depth:1,exiting:h.exiting.includes(m),onExited:()=>{h.onExited(m)},header:E.createElement(z0b,{onBack:h.pop})},'
        'E.createElement(aPb.Provider,{value:!0},n?E.createElement(cZb,null):w0b(m,k===1))))};'
    )
    a0b_repl = (
        'function __agyMobileProjItem({projectId:a,isActive:b,onSelect:c}){'
        'var d=um(a),f=Il(),g=a?f.getProjectStateProvider(a):void 0;'
        'return xl(g)?.project?.isWorkspaceOnly?null:E.createElement(x0b,{text:d??"Project",label:d??"Project",isActive:b,onClick:()=>{a&&c(a)}})}'
        'var A0b=()=>{var a=tl(),__bk=bk(),__showFb=__bk.settings.isScreenVisible("Provide Feedback"),'
        '__hideProjs=!!__bk.get("settings")?.hideProjects,'
        '{sharedNavItems:c,globalScreens:d,workspaces:f,showWorkspacesSection:g}=t0b(),'
        '__actScr=ul(EE),__wsUri=ul(FE),__projId=ul(GE),__ctxProj=ul(HE),__navTs=ul(IE),'
        '__il=Il(),__allPids=ul(sm),__projs=xl(__il.projectsStateProvider),__arch=t3b(),'
        '__outProv=(0,E.useMemo)(()=>__il.getProjectStateProvider("outside-of-project"),[__il]),'
        '__outData=xl(__outProv),__showOut=n3b(__outData,__projs??[],__bk.get("commandSetupScript")?.enabled??!1),'
        '[__expProjs,__setExpProjs]=(0,E.useState)(!1),'
        '__nonWs=(0,E.useMemo)(()=>{if(!__projs)return __allPids;var O=new Set(__projs.filter(P=>P.project?.isWorkspaceOnly).map(P=>P.project.id));return __allPids.filter(P=>!O.has(P))},[__allPids,__projs]),'
        '__hidSet=s3b(),__visProjs=(0,E.useMemo)(()=>u3b(__nonWs,__arch,__hidSet,__ctxProj),[__nonWs,__arch,__hidSet,__ctxProj]),'
        '__shownProjs=(0,E.useMemo)(()=>{if(__expProjs||__visProjs.length<=3)return __visProjs;var O=__visProjs.slice(0,3);if(__ctxProj){let P=__visProjs.find(R=>R===__ctxProj);if(P&&!O.includes(P))return[...O,P]}return O},[__visProjs,__expProjs,__ctxProj]),'
        '__derived=__agyDeriveSettingsPath(__actScr,__wsUri,__projId,__ctxProj),'
        '__instRef=(0,E.useRef)(!__agySettingsState.atMobileRoot),'
        'h=CVb(!0,__instRef.current?[__derived]:[]),'
        'k=Math.min(1,h.path.length),l=k===0,m=h.path[0]??h.exiting[0],'
        'n=m?.startsWith("workspace:"),__isProj=m?.startsWith("project:"),__isGlobal=!__wsUri&&!__projId;'
        '(0,E.useEffect)(()=>{if(!__agySettingsState.atMobileRoot&&h.path[0]!==__derived){h.replace(__derived)}},[__derived,__navTs]);'
        'var __open=(target,fn)=>{__agySettingsState.atMobileRoot=!1;__instRef.current=!1;fn();h.path.length===0?h.push(target):h.replace(target)};'
        'var __back=()=>{__agySettingsState.atMobileRoot=!0;__instRef.current=!1;h.pop()};'
        'var __settingsItems=[...c.filter(p=>p!=="Account"),...d];'
        'return E.createElement("div",{ref:h.setHost,className:"relative h-full w-full overflow-hidden bg-background"},'
        'E.createElement(EVb,{offset:-k,active:l,depth:0,footer:c.includes("Account")?E.createElement("div",{className:"flex flex-col border-t border-border bg-background p-1"},'
        'E.createElement($Ob,{isActive:__isGlobal&&__actScr==="Account",showChevron:!0,className:"mx-1 px-3 py-2.5",onClick:()=>{__open("Account",()=>a(BE("Account")))}})):void 0},'
        'E.createElement(y0b,{text:"Settings"}),'
        '__settingsItems.map(p=>E.createElement(x0b,{key:p,text:p,label:ZU(p),isActive:__isGlobal&&__actScr===p,onClick:()=>{__open(p,()=>a(BE(p)))}})),'
        'g&&E.createElement(E.Fragment,null,E.createElement(y0b,{text:"Workspaces"}),'
        'f.map(p=>E.createElement(x0b,{key:p.uri,text:p.name,isActive:__wsUri===p.uri,onClick:()=>{var q=p.uri;__open(`workspace:${q}`,()=>a(u8a({workspaceUri:q})))}}))),'
        '!__hideProjs&&__visProjs.length>0&&E.createElement(E.Fragment,null,E.createElement(y0b,{text:"Projects"}),'
        '__shownProjs.map(p=>E.createElement(__agyMobileProjItem,{key:p,projectId:p,isActive:__projId===p,onSelect:id=>{__open(`project:${id}`,()=>a(DE({projectId:id})))}})),'
        '__visProjs.length>3&&E.createElement("button",{type:"button",className:"text-sm text-muted-foreground hover:text-foreground mx-4 py-1.5 cursor-pointer border-none bg-transparent text-left transition-colors select-none font-medium outline-none",onClick:()=>{__setExpProjs(!__expProjs)}},__expProjs?"Show Less":"Show All")),'
        '__showOut&&E.createElement(E.Fragment,null,E.createElement(y0b,{text:"Not in Project"}),'
        'E.createElement(x0b,{text:"Conversations",label:"Conversations",isActive:__projId==="outside-of-project",onClick:()=>{__open("project:outside-of-project",()=>a(DE({projectId:"outside-of-project"})))}})),'
        '__showFb&&E.createElement("div",{className:"mt-2 pt-2 border-t border-border/50 flex flex-col"},'
        'E.createElement(x0b,{text:"Provide Feedback",label:ZU("Provide Feedback"),isActive:__isGlobal&&__actScr==="Provide Feedback",onClick:()=>{__open("Provide Feedback",()=>a(BE("Provide Feedback")))}}))),'
        'm&&E.createElement(EVb,{offset:1-k,active:k===1,depth:1,instant:__instRef.current,exiting:h.exiting.includes(m),onExited:()=>{h.onExited(m)},header:E.createElement(z0b,{onBack:__back})},'
        'E.createElement(aPb.Provider,{value:!0},n?E.createElement(cZb,null):__isProj?E.createElement(o3b,null):w0b(m,k===1))))};'
    )
    content = _replace_once(content, a0b_target, a0b_repl, "A0b")
    if content is None:
        return None

    # 4. Fix Workspace Settings (cZb) double wrapper/heading so it matches YU layout across portrait & landscape.
    czb_target = 'return a?f?E.createElement("div",{className:"p-6 space-y-6 max-w-3xl"},E.createElement("div",{className:"mb-2"},E.createElement("h2",{className:"text-xl font-medium"},d)),E.createElement(bZb,{key:a,workspaceUri:a,workspaceName:d})):'
    czb_repl = 'return a?f?E.createElement(bZb,{key:a,workspaceUri:a,workspaceName:d}):'
    content = _replace_once(content, czb_target, czb_repl, "cZb")
    if content is None:
        return None

    # 5. Unify w3b Account footer border class (border-sidebar-border is uncompiled in tailwind -> use border-border).
    content = _replace_once(content, 'border-t border-solid border-sidebar-border py-2', 'border-t border-solid border-border py-2', "w3b footer border")
    if content is None:
        return None

    # 6. J3b: mark desktop mode as non-root for landscape->portrait sync & tag content scroll for viewport.js.
    j3b_ret_target = 'return xQ()?E.createElement(E.Fragment,null,E.createElement(A0b,null),E.createElement(I3b,null)):E.createElement("div",{className:"relative w-full h-full flex flex-col overflow-hidden"},'
    j3b_ret_repl = 'var __agyMob=xQ();(0,E.useEffect)(()=>{__agyMob||(__agySettingsState.atMobileRoot=!1)},[__agyMob]);return __agyMob?E.createElement(E.Fragment,null,E.createElement(A0b,null),E.createElement(I3b,null)):E.createElement("div",{className:"relative w-full h-full flex flex-col overflow-hidden bg-background"},'
    content = _replace_once(content, j3b_ret_target, j3b_ret_repl, "J3b return")
    if content is None:
        return None

    j3b_scroll_target = 'E.createElement("div",{ref:v,onScroll:r,className:"flex w-full h-full overflow-auto min-h-0",'
    j3b_scroll_repl = 'E.createElement("div",{ref:v,onScroll:r,"data-agy-settings-scroll":"1",className:"flex w-full h-full overflow-auto min-h-0 bg-background",'
    content = _replace_once(content, j3b_scroll_target, j3b_scroll_repl, "J3b scroll")
    if content is None:
        return None

    # 7. L3b & P3b: single-session Settings sync across N3b (portrait) <-> O3b (landscape) remounts.
    l3b_target = 'const L3b=({targetScreen:a,targetProjectId:b,isOpen:c})=>{var d=tl(),{refresh:f}=bM();(0,E.useEffect)(()=>{c&&(f(),b?(d(v8a(b)),d(DE({projectId:b})),a&&d(BE(a))):a?d(BE(a)):d(BE("Account")))},[a,b,d,c,f]);return E.createElement("div",{className:"h-full w-full bg-background text-foreground overflow-hidden"},E.createElement(K3b,{isOpen:c}),E.createElement(J3b,null))};'
    l3b_repl = (
        'const L3b=({targetScreen:a,targetProjectId:b,isOpen:c})=>{'
        'var d=tl(),{refresh:f}=bM(),__agyMob=xQ(),__agySec=GR({select:u=>RQ(u).settingsSection}),'
        '__tk=(b||"")+"|"+(a||"")+"|"+(__agySec||"");'
        'if(c&&(!__agySettingsState.sessionOpen||__agySettingsState.lastTargetKey!==__tk)){'
        '__agySettingsState.atMobileRoot=__agyMob&&!b&&!__agySec&&(!a||a==="General")}'
        '(0,E.useEffect)(()=>{if(!c)return;'
        'if(__agySettingsState.sessionOpen&&__agySettingsState.lastTargetKey===__tk)return;'
        '__agySettingsState.sessionOpen=!0;__agySettingsState.lastTargetKey=__tk;'
        'f();b?(d(v8a(b)),d(DE({projectId:b})),a&&d(BE(a))):a?d(BE(a)):d(BE("Account"))},[a,b,__tk,d,c,f]);'
        'return E.createElement("div",{className:"h-full w-full bg-background text-foreground overflow-hidden"},E.createElement(K3b,{isOpen:c}),E.createElement(J3b,null))};'
    )
    content = _replace_once(content, l3b_target, l3b_repl, "L3b")
    if content is None:
        return None

    p3b_target = 'var P3b=()=>{var a=GR({select:u=>RQ(u).settingsOpen===!0}),b=GR({select:u=>RQ(u).settingsScreen}),c=GR({select:u=>RQ(u).settingsProjectId}),d=xQ(),'
    p3b_repl = (
        'var P3b=()=>{var a=GR({select:u=>RQ(u).settingsOpen===!0}),b=GR({select:u=>RQ(u).settingsScreen}),c=GR({select:u=>RQ(u).settingsProjectId}),d=xQ();'
        '(0,E.useEffect)(()=>{window.__agySettingsUI?.settingsOpenChanged?.(a);if(!a){__agySettingsState.sessionOpen=!1;__agySettingsState.lastTargetKey="";__agySettingsState.atMobileRoot=!0;'
        '__agySettingsState.generalSubview="main";__agySettingsState.projectSubview="main";__agySettingsState.browserSubview=!1}},[a]);var '
    )
    content = _replace_once(content, p3b_target, p3b_repl, "P3b")
    if content is None:
        return None

    # 8. O3b (landscape Settings dialog): explicit border-border + landscape-phone-friendly padding & height.
    o3b_target = (
        'f?"p-0":"p-8",c?"animate-modalFadeOut pointer-events-none bg-transparent":"animate-modalFadeIn bg-black/30"),'
        'style:{WebkitAppRegion:"no-drag",zIndex:5E3},onAnimationEnd:d,"aria-hidden":a?void 0:"true"},'
        'E.createElement(Qhb,{ref:l,"aria-label":"Settings",className:kj("agy-dialog bg-background w-full h-full overflow-hidden flex flex-col relative settings-modal-container outline-none",'
        'f?"rounded-none shadow-none border-transparent max-w-full max-h-full":"max-w-5xl max-h-[80vh] rounded-2xl shadow-2xl border",'
    )
    o3b_repl = (
        'f?"p-0":"p-3 sm:p-6",c?"animate-modalFadeOut pointer-events-none bg-transparent":"animate-modalFadeIn bg-black/30"),'
        'style:{WebkitAppRegion:"no-drag",zIndex:5E3},onAnimationEnd:d,"aria-hidden":a?void 0:"true"},'
        'E.createElement(Qhb,{ref:l,"aria-label":"Settings",className:kj("agy-dialog bg-background w-full h-full overflow-hidden flex flex-col relative settings-modal-container outline-none",'
        'f?"rounded-none shadow-none border-transparent max-w-full max-h-full":"max-w-5xl max-h-[85vh] rounded-2xl shadow-2xl border border-border",'
    )
    content = _replace_once(content, o3b_target, o3b_repl, "O3b")
    if content is None:
        return None

    # 9. Unify Settings card surface ($U) with bg-card + border-card-border across all Settings screens.
    card_target = 'var $U=({children:a})=>E.createElement("div",{className:"agy-card bg-transparent rounded-xl border border-border overflow-hidden divide-y divide-border"},a);'
    card_repl = 'var $U=({children:a})=>E.createElement("div",{className:"agy-card bg-card rounded-xl border border-card-border overflow-hidden divide-y divide-border"},a);'
    content = _replace_once(content, card_target, card_repl, "$U card")
    if content is None:
        return None

    # 10. Preserve subview state across portrait <-> landscape remounts in General (N_b), Project Settings (o3b),
    #     Browser (mUb), and Automations (uBd), plus unify Plugin Detail (kkd) responsive padding.
    nb_target = (
        '[C,D]=(0,E.useState)("main"),F=ul(IE),H=ul(A8a),I=H!==void 0&&l.some(X=>X.advanced&&X.id===H)||A&&H==="agent-permissions",J=ul(y8a)??!A,L=tl(),\n'
        'M=(0,E.useCallback)(X=>L(w8a(X)),[L]),N=(0,E.useRef)(void 0);(0,E.useEffect)(()=>{N.current!==H&&(N.current=H,I&&!J&&L(w8a(!0)))},[I,J,H,L]);(0,E.useEffect)(()=>{F>0&&D("main")},[F]);'
    )
    nb_repl = (
        '[C,__setC]=(0,E.useState)(()=>__agySettingsState.generalSubview),D=(0,E.useCallback)(_v=>{__agySettingsState.generalSubview=_v;__setC(_v)},[]),'
        'F=ul(IE),__prevF=(0,E.useRef)(F),H=ul(A8a),I=H!==void 0&&l.some(X=>X.advanced&&X.id===H)||A&&H==="agent-permissions",J=ul(y8a)??!A,L=tl(),'
        'M=(0,E.useCallback)(X=>L(w8a(X)),[L]),N=(0,E.useRef)(void 0);(0,E.useEffect)(()=>{N.current!==H&&(N.current=H,I&&!J&&L(w8a(!0)))},[I,J,H,L]);'
        '(0,E.useEffect)(()=>{__prevF.current!==F&&(__prevF.current=F,F>0&&D("main"))},[F,D]);'
    )
    content = _replace_once(content, nb_target, nb_repl, "N_b subview")
    if content is None:
        return None

    o3b_sub_target = '[g,h]=k3b("main");j3b(()=>{b>0&&h("main")},[b,h]);'
    o3b_sub_repl = '[g,__setG]=k3b(()=>__agySettingsState.projectSubview),h=RX(_v=>{__agySettingsState.projectSubview=_v;__setG(_v)},[]),__prevB=(0,E.useRef)(b);j3b(()=>{__prevB.current!==b&&(__prevB.current=b,b>0&&h("main"))},[b,h]);'
    content = _replace_once(content, o3b_sub_target, o3b_sub_repl, "o3b subview")
    if content is None:
        return None

    mub_target = '[x,y]=(0,E.useState)(!1),z=ul(IE);(0,E.useEffect)(()=>{z>0&&y(!1)},[z]);'
    mub_repl = '[x,__setX]=(0,E.useState)(()=>__agySettingsState.browserSubview),y=(0,E.useCallback)(_v=>{__agySettingsState.browserSubview=_v;__setX(_v)},[]),z=ul(IE),__prevZ=(0,E.useRef)(z);(0,E.useEffect)(()=>{__prevZ.current!==z&&(__prevZ.current=z,z>0&&y(!1))},[z,y]);'
    content = _replace_once(content, mub_target, mub_repl, "mUb subview")
    if content is None:
        return None

    ubd_target = '[Y,T]=(0,E.useState)(!1),[W,V]=(0,E.useState)(0),'
    ubd_repl = '[Y,__setY]=(0,E.useState)(()=>__agySettingsState.autoCreateOpen),T=(0,E.useCallback)(_v=>{__agySettingsState.autoCreateOpen=_v;__setY(_v)},[]),[W,V]=(0,E.useState)(0),'
    content = _replace_once(content, ubd_target, ubd_repl, "uBd create state")
    if content is None:
        return None

    kkd_target = 'className:"w-full max-w-4xl mx-auto px-8 py-6"},function(){switch(a.kind)'
    kkd_repl = 'className:"w-full max-w-4xl mx-auto px-4 sm:px-8 py-6"},function(){switch(a.kind)'
    content = _replace_once(content, kkd_target, kkd_repl, "kkd padding")
    if content is None:
        return None

    print("[web-patch] Successfully unified Settings & sub-pages layout, colors, Projects list & portrait<->landscape state sync")
    return content


def _patch_avatar_persistence(content):
    if "agy-avatar-persist-patched" in content:
        print("[web-patch] Avatar persistence & retry patch already present in main.js")
        return content

    # 1. Ensure <img> in Iib sets referrerPolicy="no-referrer" so external avatar URLs never fail on Android WebView referer checks.
    iib_target = 'E.createElement("img",{src:a,alt:b??\nc??"",draggable:!1,className:"h-full w-full object-cover",onError:()=>{k(a)}})'
    iib_repl = 'E.createElement("img",{src:a,alt:b??c??"",referrerPolicy:"no-referrer",draggable:!1,className:"h-full w-full object-cover",onError:()=>{k(a)}})'
    content = _replace_once(content, iib_target, iib_repl, "Iib img referrerPolicy")
    if content is None:
        return None

    # 2. Cache profilePictureUrl per email in localStorage and retry getUserStatus shortly after boot if backend hasn't finished fetching Google photo yet.
    w3b_target = (
        'async function W3b({agentService:a,store:b,geminiModelsOnly:c,onTelemetrySettingChanged:d,isDisposed:f,onStatusUnavailable:g,ifFetchFails:h}){'
        'var k=e,l=e;try{let p=b.dispatch;try{if(typeof a.getUserStatus!=="function")h==="clearStatus"&&p(ZB(kc(G.UserStatusSchema)));'
        'else{var {userStatus:m}=l(await k(a.getUserStatus()));if(!f()){if(m){'
    )
    w3b_repl = (
        '/*agy-avatar-persist-patched*/'
        'function __agyAvatarCacheKey(em){return em?"agy_avatar_v1:"+String(em).trim().toLowerCase():""}'
        'function __agyHydrateAvatar(m){try{var k=__agyAvatarCacheKey(m?.email);if(!k)return m;'
        'if(m.profilePictureUrl){try{localStorage.setItem(k,m.profilePictureUrl)}catch(_){}}else{var c=localStorage.getItem(k)||(typeof window!=="undefined"&&typeof window.__agyGetVaultAvatar==="function"?window.__agyGetVaultAvatar(m?.email):"");if(c)return{...m,profilePictureUrl:c}}}catch(_){}return m}'
        'async function W3b({agentService:a,store:b,geminiModelsOnly:c,onTelemetrySettingChanged:d,isDisposed:f,onStatusUnavailable:g,ifFetchFails:h}){'
        'var k=e,l=e;try{let p=b.dispatch;try{if(typeof a.getUserStatus!=="function")h==="clearStatus"&&p(ZB(kc(G.UserStatusSchema)));'
        'else{var {userStatus:m}=l(await k(a.getUserStatus()));if(!f()){if(m){'
        'if(typeof window!=="undefined"){window.__agyRehydrateUserAvatar=()=>{try{if(f())return;var st=b.getState()?.userStatus;if(st?.email&&!st.profilePictureUrl){var __ah=__agyHydrateAvatar(st);if(__ah&&__ah.profilePictureUrl)p(ZB({...st,profilePictureUrl:__ah.profilePictureUrl}))}}catch(_){}};if(!window.__agyAvatarEvtBound){window.__agyAvatarEvtBound=!0;window.addEventListener("agy:avatar-cache-updated",()=>{try{window.__agyRehydrateUserAvatar&&window.__agyRehydrateUserAvatar()}catch(_){}})}}'
        'var __agyHadPic=!!(m&&m.profilePictureUrl);m=__agyHydrateAvatar(m);'
        'if(__agyHadPic&&typeof window!=="undefined"){window.__agyAvatarRetryCount=0;if(window.__agyAvatarRetryTimer){clearTimeout(window.__agyAvatarRetryTimer);window.__agyAvatarRetryTimer=0}}'
        'else if(m.email&&typeof window!=="undefined"){var __rc=window.__agyAvatarRetryCount||0,__delays=[2500,5000,10000,20000];'
        'if(__rc<__delays.length&&!window.__agyAvatarRetryTimer){window.__agyAvatarRetryCount=__rc+1;window.__agyAvatarRetryTimer=setTimeout(()=>{window.__agyAvatarRetryTimer=0;!f()&&W3b({agentService:a,store:b,geminiModelsOnly:c,onTelemetrySettingChanged:d,isDisposed:f,onStatusUnavailable:g,ifFetchFails:"keepStatus"})},__delays[__rc])}}'
    )
    content = _replace_once(content, w3b_target, w3b_repl, "W3b avatar cache & retry")
    if content is None:
        return None

    print("[web-patch] Successfully patched avatar localStorage caching, Iib referrerPolicy, and startup retry")
    return content


def _patch_marketplace_github_and_disclaimer(content):
    if "agy-marketplace-github-disclaimer" in content:
        print("[web-patch] Marketplace disclaimer patch already present in main.js")
        return content

    # Ensure Google third-party tools disclaimer ALWAYS appears in ikd Marketplace even without server flag.
    target_disc = 'ya=U_c(V_c()?.marketplace),'
    repl_disc = (
        'ya=/*agy-marketplace-github-disclaimer*/U_c(V_c()?.marketplace)'
        '||"Google does not control the availability or functionality of third party developer tools. '
        'Your data from third party developer tools connected to your Antigravity instance may be shared with Google. '
        'Google will protect any such data in accordance with the {privacyPolicyLink}.",'
    )
    if target_disc not in content:
        print("[web-patch] ikd disclaimer target not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(target_disc, repl_disc, 1)

    print("[web-patch] Successfully patched Marketplace Google privacy disclaimer fallback")
    return content


def _patch_native_text_selection(content):
    if "agy-native-text-selection" in content:
        print("[web-patch] Native text selection patch already present in main.js")
        return content

    # 1. Disable QI custom context menu wrapper so native Android text selection & copy/paste toolbar works unblocked.
    qi_target = (
        'var QI=({children:a,items:b,nativeOnly:c=!1,legacyPopupFn:d,className:f,disabled:g=!1,as:h="div",asChild:k=!1,disableLegacyFallback:l=!1,allowNativeBrowserMenu:m=!1,triggerRef:n,onOpenChange:p})=>{'
    )
    qi_repl = (
        'var QI=({children:a,items:b,nativeOnly:c=!1,legacyPopupFn:d,className:f,disabled:g=!1,as:h="div",asChild:k=!1,disableLegacyFallback:l=!1,allowNativeBrowserMenu:m=!1,triggerRef:n,onOpenChange:p})=>{'
        '/*agy-native-text-selection*/if(!0)return PI(a,k,h,f,void 0,n);'
    )
    if qi_target not in content:
        print("[web-patch] QI() signature not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(qi_target, qi_repl, 1)

    # 2. Disable floating Quote selection popup (Uod).
    uod_target = (
        'function Uod({containerRef:a,onSideQuestion:b,trajectorySlice:c,firstVisibleStep:d,paginationRef:f,autoScrollRef:g,children:h})'
        '{return bk().get("conversationView")?.quoteSelectionEnabled??!1?E.createElement(Vod,{containerRef:a,onSideQuestion:b,trajectorySlice:c,firstVisibleStep:d,paginationRef:f,autoScrollRef:g},h):E.createElement(E.Fragment,null,h)}'
    )
    uod_repl = (
        'function Uod({containerRef:a,onSideQuestion:b,trajectorySlice:c,firstVisibleStep:d,paginationRef:f,autoScrollRef:g,children:h})'
        '{return E.createElement(E.Fragment,null,h)}'
    )
    if uod_target not in content:
        print("[web-patch] Uod() quote selection popup not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(uod_target, uod_repl, 1)

    # 3. Make inline Markdown pills selectable instead of select-none <button>.
    pill1_target = '"select-none inline-flex items-baseline align-baseline text-base font-medium inline-pill"'
    pill1_repl = '"select-text inline-flex items-baseline align-baseline text-base font-medium inline-pill"'
    if pill1_target not in content:
        print("[web-patch] inline-pill class not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(pill1_target, pill1_repl)

    pill1_tail_target = ',!x&&"select-none")'
    pill1_tail_repl = ',!x&&"select-text")'
    if pill1_tail_target in content:
        content = content.replace(pill1_tail_target, pill1_tail_repl, 1)

    pill1_btn_target = 'n):E.createElement("button",{...H,...P,type:"button",ref:r,onKeyDown:D,onKeyUp:F},n)'
    pill1_btn_repl = 'n):E.createElement("span",{...H,...P,role:"button",tabIndex:0,ref:r,onKeyDown:D,onKeyUp:F},n)'
    if pill1_btn_target not in content:
        print("[web-patch] inline-pill <button> fallback not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(pill1_btn_target, pill1_btn_repl, 1)

    crc_target = 'function crc({onClick:a,icon:b,title:c,variant:d="inline",disabled:f,children:g}){return E.createElement("button",{type:"button",className:kj("select-text inline-flex items-baseline align-baseline text-base font-medium inline-pill",'
    crc_repl = 'function crc({onClick:a,icon:b,title:c,variant:d="inline",disabled:f,children:g}){return E.createElement("span",{role:"button",tabIndex:0,className:kj("select-text inline-flex items-baseline align-baseline text-base font-medium inline-pill",'
    if crc_target not in content:
        print("[web-patch] crc() inline pill button not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(crc_target, crc_repl, 1)

    # 4. Preserve selected inline-pill text inside clipboard copy normalizer.
    cqa_target = 'for(let m of Array.from(k.querySelectorAll(".select-none, .line-number, button, svg, script, iframe, object, embed, noscript, style")))'
    cqa_repl = 'for(let m of Array.from(k.querySelectorAll(".line-number, svg, script, iframe, object, embed, noscript, style")))'
    if cqa_target not in content:
        print("[web-patch] clipboard normalizer selector not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(cqa_target, cqa_repl, 1)

    print("[web-patch] Successfully patched native text selection and disabled custom copy/paste popups")
    return content


def _patch_model_selector_and_permissions(content):
    if "agy-model-perm-mobile-patched" in content:
        print("[web-patch] Model selector & permissions patch already present in main.js")
        return content

    # 1. Expand "Extra" effort label to "Extra High" so it matches desktop display.
    fvb_target = 'fVb={low:"Low",medium:"Medium",high:"High",xhigh:"Extra",max:"Max"}'
    fvb_repl = 'fVb={low:"Low",medium:"Medium",high:"High",xhigh:"Extra High",max:"Max"}'
    if fvb_target not in content:
        print("[web-patch] fVb effort labels not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(fvb_target, fvb_repl, 1)

    # 2. Live server refresh on open (force=true, rate-limited to 15s) + explicit Refresh button in Rdd.
    fdd_target = 'Fdd=({open:a})=>{var b=Gl();(0,E.useEffect)(()=>{a&&Gpc(b)},[a,b]);return null}'
    fdd_repl = (
        'Fdd=({open:a,refreshModels:c})=>{var b=Gl(),d=(0,E.useRef)(0);'
        '(0,E.useEffect)(()=>{if(a){Gpc(b,!0);var now=Date.now();'
        'if(c&&now-d.current>15e3){d.current=now;try{Promise.resolve(c()).catch(()=>{})}catch(_){}}}},[a,b,c]);return null}'
    )
    if fdd_target not in content:
        print("[web-patch] Fdd component not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(fdd_target, fdd_repl, 1)

    fdd_call_target = 'E.createElement(Fdd,{open:a.open})'
    fdd_call_repl = 'E.createElement(Fdd,{open:a.open,refreshModels:a.refreshModels})'
    if fdd_call_target in content:
        content = content.replace(fdd_call_target, fdd_call_repl, 1)

    rdd_base = (
        'var Rdd=()=>{var {groups:a,refreshModels:b,customModels:c,onAddCustomModel:d,onEditCustomModel:f,showCustomModelHeader:g,bestOfNConfig:h,isModelListLoading:k}=N5(),{scrollRef:l,overflow:m,onScroll:n}=MJ(),p=h?.isBestOfNEnabled??!1;if(k)return E.createElement(Mdd,{refreshModels:b});var q=a.some(r=>r.options.length>0);p=E.createElement(E.Fragment,null,E.createElement("div",{"data-testid":"model-selector-header",className:"text-sm px-2 pb-1 text-muted-foreground font-medium"},p?"Best of N Models":"Model"),\n'
        'q?a.map(r=>r.options.length>0&&E.createElement(Qdd,{key:r.groupName,group:r})):E.createElement("div",{"data-testid":"model-selector-empty",className:"flex flex-col items-center gap-3 px-2 py-4"},E.createElement("span",{className:"text-sm opacity-50"},"No models available"),E.createElement(Ldd,{refreshModels:b})),g&&E.createElement(Kdd,{customModels:c,onAddCustomModel:d,onEditCustomModel:f}));return E.createElement("div",{className:"relative flex flex-col flex-grow min-h-0"},E.createElement("div",\n'
        '{ref:l,onScroll:n,className:"flex flex-col flex-grow min-h-0 pt-0 overflow-y-auto overscroll-y-none pb-1 gap-px scrollbar-none"},p),m.top&&E.createElement("div",{"aria-hidden":"true",className:"bg-gradient-to-b pointer-events-none absolute top-0 left-0 right-0 h-6 from-card to-transparent"}),m.bottom&&E.createElement("div",{"aria-hidden":"true",className:"bg-gradient-to-t pointer-events-none absolute bottom-0 left-0 right-0 h-6 from-card to-transparent"}))}'
    )
    rdd_repl = (
        'function __agyPrismModelSelectorHost({renderNativeModelList,isBestOfN,isRefreshing,onRefresh}){'
        'var {groups:a,selectedModel:c,setSelectedModel:b,setSelectedModelLive:__agySetLive,effortIndex:f,orchestratorPlanners:g,orchestratorExecutors:h,orchestratorPlannerIndex:k,orchestratorDefaultPlanner:l,orchestratorPick:m,modelOptions:__agyRawModels}=N5();'
        'var __agyLiveSetter=__agySetLive||b;'
        'var __agyAllOpts=(0,E.useMemo)(()=>{var out=[];for(var grp of (a||[])){if(Array.isArray(grp?.options))out.push(...grp.options)}return out},[a]);'
        'var __agyOrchOpt=(0,E.useMemo)(()=>YV(c)&&!c?.disabled?c:(__agyAllOpts.find(opt=>YV(opt)&&!opt?.disabled)??__agyAllOpts.find(opt=>YV(opt))??null),[c,__agyAllOpts]);'
        'var __agyLocal=window.__agyLocalOrchestrator,__agyCfg=__agyLocal?__agyLocal.useConfiguration(E):null;'
        'var __agyAvailable=__agyLocal?__agyLocal.available(__agyRawModels):[],__agyLocalMode=Boolean(__agyLocal?.resolvePlan(__agyCfg,__agyRawModels));'
        'var __agyNeedLocal=!__agyOrchOpt||__agyOrchOpt.disabled||!g.length||!h.length;'
        'if(__agyLocalMode){g=__agyAvailable.filter(o=>o.value!==__agyCfg.engineer);h=__agyAvailable.filter(o=>o.value!==__agyCfg.architect);k=mVb(g);l=g.find(o=>o.value===__agyCfg.architect)}'
        'var __agyIsOrch=__agyLocalMode||Boolean(YV(c)&&(g.length>0||h.length>0));' 
        'var __agyOrchCoord=Boolean(__agyOrchOpt&&rVb(__agyOrchOpt.modelId));'
        'var {defaultPlanner:v,isSettingsCustom:w,isServerDefault:x,planner:y,setOverride:z}=Cdd(g,g.length>0,m,h,__agyOrchCoord);'
        'var __agyYl=(0,E.useContext)(yl);'
        'var __agyRoles=AVb(g.length>0||h.length>0);'
        'var __agyPrefArch=Cl("orchestratorModel",g.length>0)??G.Model.UNSPECIFIED;'
        'var __agyPrefEng=Cl("orchestratorExecutorModel",h.length>0)??G.Model.UNSPECIFIED;'
        'var __agyExecIdx=(0,E.useMemo)(()=>mVb([...(h||[])]),[h]);'
        'var __agyDefPlanner=(0,E.useMemo)(()=>g.find(X=>X.value===v)??l??g[0],[g,v,l]);'
        'var __agyActiveArch=(0,E.useMemo)(()=>__agyLocalMode?g.find(o=>o.value===__agyCfg.architect):x?void 0:(g.find(X=>X.value===y)??__agyDefPlanner),[x,g,y,__agyDefPlanner,__agyLocalMode,__agyCfg]);'
        'var __agyDefExec=(0,E.useMemo)(()=>ZV(h||[],"executor",__agyRoles)??(h||[])[0],[h,__agyRoles]);'
        'var __agyActiveEng=(0,E.useMemo)(()=>__agyLocalMode?h.find(o=>o.value===__agyCfg.engineer):(__agyPrefEng!==G.Model.UNSPECIFIED?(h||[]).find(X=>X.value===__agyPrefEng):void 0)??__agyDefExec,[h,__agyPrefEng,__agyDefExec,__agyLocalMode,__agyCfg]);'
        'var __agyArchRows=(0,E.useMemo)(()=>yVb(g||[],k),[g,k]);'
        'var __agyExecRows=(0,E.useMemo)(()=>yVb(h||[],__agyExecIdx),[h,__agyExecIdx]);'
        'var __agyEffGroup=c&&!__agyIsOrch?oVb(c,f):void 0;'
        'var __agyEffKey=__agyEffGroup?(VV(c,f)??__agyEffGroup.base):void 0;'
        'var __agyCurEff=__agyEffGroup&&__agyEffKey?(pVb(f,c,__agyEffKey)??__agyEffGroup.efforts?.[0]):void 0;'
        'var __agyArchGroup=__agyActiveArch?oVb(__agyActiveArch,k):void 0;'
        'var __agyArchKey=__agyArchGroup?(VV(__agyActiveArch,k)??__agyArchGroup.base):void 0;'
        'var __agyArchEff=__agyArchGroup&&__agyArchKey?(pVb(k,__agyActiveArch,__agyArchKey)??__agyArchGroup.efforts?.[0]):void 0;'
        'var __agyEngGroup=__agyActiveEng?oVb(__agyActiveEng,__agyExecIdx):void 0;'
        'var __agyEngKey=__agyEngGroup?(VV(__agyActiveEng,__agyExecIdx)??__agyEngGroup.base):void 0;'
        'var __agyEngEff=__agyEngGroup&&__agyEngKey?(pVb(__agyExecIdx,__agyActiveEng,__agyEngKey)??__agyEngGroup.efforts?.[0]):void 0;'
        'var __agyPickArch=(0,E.useCallback)(opt=>{'
        'var st=__agyYl?.getState?.();'
        'if(__agyLocalMode){if(opt)__agyLocal.setRole("architect",opt.value,__agyRawModels);return}'
        'if(!opt){if(z)z(w?"default":G.Model.UNSPECIFIED);if(__agyOrchOpt)__agyLiveSetter(__agyOrchOpt);return}'
        'var val=opt?.value!==void 0?opt.value:opt;'
        'if(st){if(__agyPrefEng===G.Model.UNSPECIFIED&&__agyDefExec&&typeof st.setPrefValues==="function"){st.setPrefValues({orchestratorModel:val,orchestratorExecutorModel:__agyDefExec.value})}else if(typeof st.setPrefValue==="function"){st.setPrefValue("orchestratorModel",val)}}'
        'if(z)z(G.Model.UNSPECIFIED);'
        'if(__agyOrchOpt)__agyLiveSetter(__agyOrchOpt)'
        '},[__agyYl,z,w,__agyPrefEng,__agyDefExec,__agyOrchOpt,__agyLiveSetter,__agyLocalMode,__agyRawModels]);'
        'var __agyPickEng=(0,E.useCallback)(opt=>{'
        'if(__agyLocalMode){if(opt)__agyLocal.setRole("engineer",opt.value,__agyRawModels);return}'
        'if(!opt)return;'
        'var st=__agyYl?.getState?.();'
        'var val=opt?.value!==void 0?opt.value:opt;'
        'if(st){var curA=__agyPrefArch!==G.Model.UNSPECIFIED?__agyPrefArch:__agyDefPlanner?.value;'
        'if(__agyPrefArch===G.Model.UNSPECIFIED&&curA&&typeof st.setPrefValues==="function"){st.setPrefValues({orchestratorModel:curA,orchestratorExecutorModel:val})}else if(typeof st.setPrefValue==="function"){st.setPrefValue("orchestratorExecutorModel",val)}}'
        'if(__agyOrchOpt)__agyLiveSetter(__agyOrchOpt)'
        '},[__agyYl,__agyPrefArch,__agyDefPlanner,__agyOrchOpt,__agyLiveSetter,__agyLocalMode,__agyRawModels]);'
        'return window.__agyPrismModelSelector?.renderModelSelectorShell?.({'
        'E,rx,selectedModel:c,setSelectedModel:__agyLiveSetter,'
        'effortGroup:__agyEffGroup,currentEffort:__agyCurEff,'
        'formatEffortLabel:(eff,opt)=>WV(eff,f,opt),'
        'isOrchestratorSelected:__agyIsOrch,isBestOfN:isBestOfN,'
        'isRefreshing:isRefreshing,onRefresh:onRefresh,'
        'renderNativeModelList:()=>renderNativeModelList(__agyNeedLocal&&__agyAvailable.length>0?E.createElement(kW,{selected:__agyLocalMode,disabled:!__agyCfg?.ready||!__agyLocal.canEnable(__agyRawModels),title:__agyCfg?.ready&&!__agyLocal.canEnable(__agyRawModels)?__agyT("Two distinct model or effort configurations are required","需要兩個不同的模型或推理配置"):void 0,closeOnClick:!1,"data-testid":"agy-local-orchestrator-entry","data-model-label":"Orchestrator",onClick:ev=>{ev.stopPropagation();__agyLocal.enable(__agyRawModels,c?.value)}},E.createElement("span",{className:"flex items-center gap-1.5 min-w-0"},window.__agyPrismModelSelector?.renderModelBadge?.({E,label:"Orchestrator",baseName:"Orchestrator",isOrchestrator:!0,isSelected:__agyLocalMode,disabled:!__agyCfg?.ready}),E.createElement("span",{className:"shrink-0 text-sm text-left"},"Orchestrator"),E.createElement(G5,{option:Odd}))) : null),'
        'architect:{rows:__agyArchRows,activeOption:__agyActiveArch,effortGroup:__agyArchGroup,currentEffort:__agyArchEff,allowDefault:!__agyLocalMode&&Boolean(__agyOrchCoord),isServerDefault:!__agyLocalMode&&x,formatEffortLabel:(eff,opt)=>WV(eff,k,opt),onPickOption:__agyPickArch},'
        'engineer:{rows:__agyExecRows,activeOption:__agyActiveEng,effortGroup:__agyEngGroup,currentEffort:__agyEngEff,formatEffortLabel:(eff,opt)=>WV(eff,__agyExecIdx,opt),onPickOption:__agyPickEng}'
        '})??renderNativeModelList()}'
        'var Rdd=()=>{var {groups:a,refreshModels:b,customModels:c,onAddCustomModel:d,onEditCustomModel:f,showCustomModelHeader:g,bestOfNConfig:h,isModelListLoading:k}=N5(),{scrollRef:l,overflow:m,onScroll:n}=MJ(),__agyGl=Gl(),[__agyRef,__agySetRef]=(0,E.useState)(!1),p=h?.isBestOfNEnabled??!1;'
        'if(k)return E.createElement(Mdd,{refreshModels:b});var q=a.some(r=>r.options.length>0);'
        'var __agyDoRefresh=ev=>{ev?.stopPropagation?.();__agySetRef(!0);Promise.allSettled([Promise.resolve(b?.()),Promise.resolve(Gpc(__agyGl,!0))]).finally(()=>{setTimeout(()=>{__agySetRef(!1)},350)})};'
        'var __agyRenderList=(localEntry)=>{var flat=a.flatMap(r=>r.options),target=flat.filter(o=>/hydrogen/i.test(o.modelId||o.label||"")).at(-1)??flat.find(o=>!o.disabled&&!YV(o))??flat[0];var lst=E.createElement(E.Fragment,null,q?a.map(r=>r.options.length>0&&E.createElement("div",{key:r.groupName,className:"flex flex-col gap-px"},r.options.filter(o=>!localEntry||!YV(o)).map(o=>E.createElement(E.Fragment,{key:o.modelId||o.label},E.createElement(Pdd,{model:o}),localEntry&&o===target?localEntry:null)))):E.createElement("div",{"data-testid":"model-selector-empty",className:"flex flex-col items-center gap-3 px-2 py-4"},E.createElement("span",{className:"text-sm opacity-50"},"No models available"),E.createElement(Ldd,{refreshModels:b})),g&&E.createElement(Kdd,{customModels:c,onAddCustomModel:d,onEditCustomModel:f}));'
        'return E.createElement("div",{className:"relative flex flex-col flex-grow min-h-0"},E.createElement("div",{ref:l,onScroll:n,className:"flex flex-col flex-grow min-h-0 pt-0 overflow-y-auto overscroll-y-none pb-1 gap-px scrollbar-none"},lst),m.top&&E.createElement("div",{"aria-hidden":"true",className:"bg-gradient-to-b pointer-events-none absolute top-0 left-0 right-0 h-6 from-card to-transparent"}),m.bottom&&E.createElement("div",{"aria-hidden":"true",className:"bg-gradient-to-t pointer-events-none absolute bottom-0 left-0 right-0 h-6 from-card to-transparent"}))};'
        'return window.__agyPrismModelSelector?.renderModelSelectorShell?E.createElement(__agyPrismModelSelectorHost,{renderNativeModelList:__agyRenderList,isBestOfN:p,isRefreshing:__agyRef,onRefresh:__agyDoRefresh}):E.createElement("div",{className:"relative flex flex-col flex-grow min-h-0"},E.createElement("div",{ref:l,onScroll:n,className:"flex flex-col flex-grow min-h-0 pt-0 overflow-y-auto overscroll-y-none pb-1 gap-px scrollbar-none"},E.createElement("div",{"data-testid":"model-selector-header",className:"text-sm px-2 pb-1 text-muted-foreground font-medium"},p?"Best of N Models":"Model"),__agyRenderList()))}'
    )
    content = _replace_once(content, rdd_base, rdd_repl, "Rdd Codex & Dual-Orchestrator shell")
    if content is None:
        return None

    # 2b. Wire Obsidian Prism provider SVG icons into Pdd model rows and simplify
    #     Orchestrator & effort-group rows into direct kW selections (Codex 2-step flow).
    pdd_std_target = (
        'R=E.createElement("span",{className:kj("flex items-center gap-1.5 min-w-0",O?"text-muted-foreground":"")},\n'
        'E.createElement("span",{className:"truncate text-sm text-left"},a.label),N&&E.createElement(Ndd,{modelWarning:N}),E.createElement(G5,{option:a}));'
    )
    pdd_std_repl = (
        'R=E.createElement("span",{className:kj("flex items-center gap-1.5 min-w-0",O?"text-muted-foreground":"")},\n'
        'window.__agyPrismModelSelector?.renderModelBadge?.({E,label:a.label,baseName:a.label,isOrchestrator:!1,isSelected:M,disabled:O}),'
        'E.createElement("span",{className:"truncate text-sm text-left"},a.label),N&&E.createElement(Ndd,{modelWarning:N}),E.createElement(G5,{option:a}));'
    )
    content = _replace_once(content, pdd_std_target, pdd_std_repl, "Pdd standard model icon")
    if content is None:
        return None

    pdd_orch_target = (
        'if(p&&z){let S=g.find(X=>X.value===v)??l;F=x?void 0:g.find(X=>X.value===y)??S;H=x?"Default (Gemini Pro)":F?uVb(F,k):"The Orchestrator\'s own planner";M=()=>{z(w?"default":G.Model.UNSPECIFIED);b(r)};return E.createElement(rW,{title:"Orchestrator"},E.createElement(sW,{selected:q,disabled:O,\n'
        '"data-testid":"model-selector-orchestrator","data-model-label":"Orchestrator",onDesktopClick:()=>{b(r)}},E.createElement("span",{className:"shrink-0 text-sm text-left"},"Orchestrator"),E.createElement("span",{"data-testid":"model-selector-orchestrator-model",className:"min-w-0 truncate opacity-70 text-sm"},H),N&&E.createElement(Ndd,{modelWarning:N}),E.createElement(G5,{option:O?a:Odd})),E.createElement(jW,{side:"right",align:"start",className:"min-w-56"},E.createElement(RVb,{rows:A,index:k,selected:q?\n'
        'F:void 0,defaultOption:u?{selected:q&&x,onPick:M}:void 0,onPick:X=>{X=X.value;z((u?w&&X===S?.value:X===S?.value)?G.Model.UNSPECIFIED:X);b(r)},submenuCollisionBoundary:"viewport"})))}'
    )
    pdd_orch_repl = (
        'if(p&&z){return E.createElement(kW,{selected:q,disabled:O,"data-testid":"model-selector-orchestrator","data-model-label":"Orchestrator",onClick:()=>{b(r)}},'
        'E.createElement("span",{className:"flex items-center gap-1.5 min-w-0"},'
        'window.__agyPrismModelSelector?.renderModelBadge?.({E,label:"Orchestrator",baseName:"Orchestrator",isOrchestrator:!0,isSelected:q,disabled:O}),'
        'E.createElement("span",{className:"shrink-0 text-sm text-left"},"Orchestrator"),N&&E.createElement(Ndd,{modelWarning:N}),E.createElement(G5,{option:O?a:Odd})))}'
    )
    content = _replace_once(content, pdd_orch_target, pdd_orch_repl, "Pdd Orchestrator direct kW row")
    if content is None:
        return None

    pdd_eff_target = (
        'var Q=oVb(a,f);if(Q){q=VV(a,f)??Q.base;let S=pVb(f,c,q)??Q.efforts[0],X=c?VV(c,f)===q:!1;return E.createElement(rW,{title:Q.base},E.createElement(sW,{selected:X,disabled:O,onDesktopClick:()=>{var U=Q.byEffort.get(S);U&&b(U)}},E.createElement("span",{"data-testid":"model-selector-effort-group","data-model-base":Q.base,\n'
        'className:"truncate text-sm text-left"},Q.base),E.createElement("span",{className:"shrink-0 opacity-70 text-sm"},WV(S,f,Q.byEffort.get(S)??a)),N&&E.createElement(Ndd,{modelWarning:N}),E.createElement(G5,{option:a})),E.createElement(jW,{side:"right",align:"start",className:"min-w-40"},E.createElement("div",{"data-testid":"model-selector-effort-header",className:"flex items-center justify-between gap-1.5 px-2 py-1 text-sm font-medium text-muted-foreground select-none"},E.createElement("span",{className:"whitespace-nowrap"},\n'
        '"Thinking effort"),E.createElement("span",{"data-testid":"model-selector-effort-info","data-tooltip-id":F,role:"img","aria-label":"Controls how much time and quota the model spends reasoning before responding. Higher effort improves accuracy on hard problems, at the cost of slower responses and higher quota use.",className:"inline-flex shrink-0 items-center text-muted-foreground hover:text-foreground cursor-default"},E.createElement(rx,{name:"info",size:13})),E.createElement(jJ,{id:F,place:"top",\n'
        'className:"max-w-[240px] whitespace-normal"},"Controls how much time and quota the model spends reasoning before responding. Higher effort improves accuracy on hard problems, at the cost of slower responses and higher quota use.")),n&&D&&hYb(Q.efforts.map(U=>Q.byEffort.get(U)))?Q.efforts.map(U=>{var ca=Q.byEffort.get(U);if(!ca)return null;var aa=X&&U===S;return ca.contextWindowOptions?.length?E.createElement(D,{key:U,option:ca,effort:U,selected:aa,contextWindow:n}):E.createElement(kW,{key:U,selected:aa,\n'
        'onClick:()=>{b(ca)}},E.createElement("span",{"data-testid":"model-selector-effort-option","data-effort":U,className:"truncate"},WV(U,f,ca)))}):E.createElement(mW,{value:S,onValueChange:U=>{(U=Q.byEffort.get(U))&&b(U)}},Q.efforts.map(U=>E.createElement(nW,{key:U,value:U},E.createElement("span",{"data-testid":"model-selector-effort-option","data-effort":U},WV(U,f,Q.byEffort.get(U)??a)))))))}'
    )
    pdd_eff_repl = (
        'var Q=oVb(a,f);if(Q){q=VV(a,f)??Q.base;let S=pVb(f,c,q)??Q.efforts[0],X=c&&!__agyRowLocal?VV(c,f)===q:!1;return E.createElement(kW,{selected:X,disabled:O,"data-testid":"model-selector-effort-group-row",onClick:()=>{var U=Q.byEffort.get(S);U&&b(U)}},'
        'E.createElement("span",{className:"flex items-center gap-1.5 min-w-0"},'
        'window.__agyPrismModelSelector?.renderModelBadge?.({E,label:Q.base,baseName:Q.base,isOrchestrator:!1,isSelected:X,disabled:O}),'
        'E.createElement("span",{"data-testid":"model-selector-effort-group","data-model-base":Q.base,className:"truncate text-sm text-left"},Q.base),'
        'N&&E.createElement(Ndd,{modelWarning:N}),E.createElement(G5,{option:a})))}'
    )
    content = _replace_once(content, pdd_eff_target, pdd_eff_repl, "Pdd effort-group direct kW row")
    if content is None:
        return None

    # 2c. Expose non-closing setSelectedModelLive in Vdd so Prism effort slider & planner chips
    #     update live without dismissing the model selector.
    vdd_target = 'return E.createElement(Hdd,{...a,setSelectedModel:h},'
    vdd_repl = 'return E.createElement(Hdd,{...a,setSelectedModel:h,setSelectedModelLive:b},'
    content = _replace_once(content, vdd_target, vdd_repl, "Vdd setSelectedModelLive")
    if content is None:
        return None

    # 2d. Show active provider SVG icon left of the model name inside the Idd composer trigger button.
    idd_target = (
        'onMouseDown:S=>{S.preventDefault();d.onMouseDown?.(S)}},E.createElement("span",{"data-tooltip-id":J?C:void 0,className:"min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"},\n'
        'I,L&&E.createElement("span",{className:"opacity-70"}," ",L+R),M&&E.createElement("span",{className:"opacity-70"}'
    )
    idd_repl = (
        'onMouseDown:S=>{S.preventDefault();d.onMouseDown?.(S)}},'
        'window.__agyPrismModelSelector?.renderModelBadge?.({E,label:I,baseName:I,isOrchestrator:u||__agyLocalActive,isSelected:!0,disabled:!1}),'
        'E.createElement("span",{"data-tooltip-id":J?C:void 0,className:"min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"},\n'
        'I,L&&E.createElement("span",{className:"opacity-70"}," ",L+R),M&&E.createElement("span",{className:"opacity-70"}'
    )
    content = _replace_once(content, idd_target, idd_repl, "Idd composer trigger provider icon")
    if content is None:
        return None

    # 3. Enable Execution Mode / Permissions Selector (Turbo, Auto, Default, Request Review) on Mobile.
    perm_target = 'inputComponent:{feature:{hideAgentSelectorIfEmpty:!1,hideInSubagentConversation:!1,showPermissionsSelector:!1,'
    perm_repl = 'inputComponent:{feature:{hideAgentSelectorIfEmpty:!1,hideInSubagentConversation:!1,/*agy-model-perm-mobile-patched*/showPermissionsSelector:!0,'
    if perm_target not in content:
        print("[web-patch] inputComponent.showPermissionsSelector not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(perm_target, perm_repl, 1)

    auto_target = 'additionalPermissionPresets:{feature:{auto:!1},'
    auto_repl = 'additionalPermissionPresets:{feature:{auto:!0},'
    if auto_target not in content:
        print("[web-patch] additionalPermissionPresets.auto not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(auto_target, auto_repl, 1)

    resp_400_target = '@max-[400px]/input-footer:'
    if resp_400_target not in content:
        print("[web-patch] @max-[400px]/input-footer not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(resp_400_target, '@max-[280px]/input-footer:')

    # 4. Prevent closing or selecting in mobile menus/sheets from focusing the Lexical editor (soft keyboard popup).
    #    Evaluate qT() in Ydd's render body (never inside useCallback I) to satisfy React Rules of Hooks.
    ydd_hook_target = 'I=(0,E.useCallback)((ea,Z)=>\n{'
    ydd_hook_repl = '__agyNoFocus=qT(),I=(0,E.useCallback)((ea,Z)=>\n{'
    if ydd_hook_target not in content:
        print("[web-patch] Ydd useCallback anchor not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(ydd_hook_target, ydd_hook_repl, 1)

    ydd_focus_target = 'else console.error(`[Model Select] Invalid model label: ${ea.label}`);C()?.focus()},\n[p,w,q,b,c,C,l,n,H])'
    ydd_focus_repl = 'else console.error(`[Model Select] Invalid model label: ${ea.label}`);__agyNoFocus||C()?.focus()},\n[p,w,q,b,c,C,l,n,H,__agyNoFocus])'
    if ydd_focus_target not in content:
        print("[web-patch] Ydd selection focus not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(ydd_focus_target, ydd_focus_repl, 1)

    ydd_final_target = 'finalFocus:M?N:void 0,'
    ydd_final_repl = 'finalFocus:M?!1:void 0,'
    if ydd_final_target not in content:
        print("[web-patch] Ydd finalFocus not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(ydd_final_target, ydd_final_repl, 1)

    add_ctx_target = 'E.createElement(jW,{side:p,align:b,finalFocus:k?l:void 0,className:"border-border w-max p-1 flex flex-col gap-px"}'
    add_ctx_repl = 'E.createElement(jW,{side:p,align:b,finalFocus:k?!1:void 0,className:"border-border w-max p-1 flex flex-col gap-px"}'
    if add_ctx_target not in content:
        print("[web-patch] AddContext finalFocus not matched in main.js", file=sys.stderr)
        return None
    content = content.replace(add_ctx_target, add_ctx_repl, 1)

    gq_target_lf = (
        'return E.createElement(yxb,{open:a,onOpenChange:(I,\n'
        'J)=>{var L;(L=I||J?.reason!=="escape-key"&&J?.reason!=="outside-press")||(L=M9a(y),L=!(L===null?0:V9a(L.stackIndex,J.event))&&!iF(n.current));L?b(I):(J.cancel?.(),J.allowPropagation?.())},'
        'onOpenChangeComplete:c,modal:!0,swipeDirection:"down"},E.createElement(Rhb,{keepMounted:k},'
        'E.createElement(mxb,{forceRender:w>0||m.aboveModal,"data-testid":"bottom-sheet-backdrop",style:{zIndex:F},className:"aux-drawer-backdrop fixed inset-0 bg-black/25"}),'
        'E.createElement(Sxb,{style:A,className:"fixed inset-0 flex items-end justify-center pointer-events-none",\n'
        'render:I=>Vxb(I,u)},E.createElement(xxb,{ref:r,finalFocus:l??q,"data-testid":"bottom-sheet"'
    )
    gq_target_nolf = gq_target_lf.replace("onOpenChange:(I,\nJ)", "onOpenChange:(I,J)").replace("pointer-events-none\",\nrender:", "pointer-events-none\",render:")
    gq_repl = (
        'var __agyBlurEd=()=>{try{var ae=document.activeElement;ae&&(ae.isContentEditable||ae.tagName==="TEXTAREA"||ae.tagName==="INPUT")&&ae.blur()}catch(_){}};'
        '(0,E.useEffect)(()=>{if(a)__agyBlurEd()},[a]);'
        'return E.createElement(yxb,{open:a,onOpenChange:(I,J)=>{'
        'var L;(L=I||J?.reason!=="escape-key"&&J?.reason!=="outside-press")||(L=M9a(y),L=!(L===null?0:V9a(L.stackIndex,J.event))&&!iF(n.current));'
        'L?(!I&&(__agyBlurEd(),requestAnimationFrame(__agyBlurEd)),b(I)):(J.cancel?.(),J.allowPropagation?.())},'
        'onOpenChangeComplete:c,modal:!0,swipeDirection:"down"},E.createElement(Rhb,{keepMounted:k},'
        'E.createElement(mxb,{forceRender:w>0||m.aboveModal,"data-testid":"bottom-sheet-backdrop",style:{zIndex:F},className:"aux-drawer-backdrop fixed inset-0 bg-black/25"}),'
        'E.createElement(Sxb,{style:A,className:"fixed inset-0 flex items-end justify-center pointer-events-none",render:I=>Vxb(I,u)},'
        'E.createElement(xxb,{ref:r,finalFocus:!1,"data-testid":"bottom-sheet"'
    )
    if gq_target_lf in content:
        content = content.replace(gq_target_lf, gq_repl, 1)
    elif gq_target_nolf in content:
        content = content.replace(gq_target_nolf, gq_repl, 1)
    else:
        print("[web-patch] GQ bottom sheet not matched in main.js", file=sys.stderr)
        return None

    print("[web-patch] Successfully patched model selector live refresh, Orchestrator effort label, Turbo selector & bottom-sheet UX")
    return content


def _patch_context_and_quota_widgets(content):
    if "agy-context-quota-widgets-patched" in content:
        print("[web-patch] Context & quota widgets already present in main.js")
        return content

    ahd_anchor = 'var ahd=({isLoading:a,dropdownPlacement:b,openConversationOptimistically:c,conversationId:d,agentSelector:f,'
    if ahd_anchor not in content:
        print("[web-patch] ahd anchor not matched in main.js", file=sys.stderr)
        return None

    widgets_code = (
        '/*agy-context-quota-widgets-patched*/'
        'var __agyCtxSel={selector:a=>a?.contextWindowUsage};'
        'var __agySliceSel={selector:a=>a?.trajectorySlice};'
        'var __agyCompactedSel={selector:a=>a?.compactedAtStepIndices};'
        'var __agyGenSel={selector:a=>a?.trajectorySlice?.generatorMetadatasInSlice?.at(-1)};'
        'var __agyTrajCache=new Map;'
        'var __agyQuotaListeners=new Set;'
        'function __agyEmitQuota(){__agyQuotaListeners.forEach(fn=>{try{fn()}catch(_){}})}'
        'function __agyCurLang(){try{return(typeof window!=="undefined"&&window.__agI18n&&typeof window.__agI18n.getLang==="function"&&window.__agI18n.getLang())||"en"}catch(_){return"en"}}'
        'function __agyT(en,zh){try{if(typeof window!=="undefined"&&window.__agI18n&&typeof window.__agI18n.t==="function")return window.__agI18n.t(en,zh)}catch(_){}return en}'
        'function __agyUseLang(){var [l,sl]=(0,E.useState)(__agyCurLang);(0,E.useEffect)(()=>{var h=()=>sl(__agyCurLang());window.addEventListener("ag-i18n-change",h);return()=>window.removeEventListener("ag-i18n-change",h)},[]);return l}'
        'function __agyFormatTok(n){n=Number(n)||0;if(n<=0)return "0";if(n>=1E6){var m=n/1E6;return(m>=10||Math.abs(m-Math.round(m))<0.05?Math.round(m):m.toFixed(1))+"M"}if(n>=1E3){var k=n/1E3;return(k>=100||Math.abs(k-Math.round(k))<0.05?Math.round(k):k.toFixed(1))+"K"}return String(Math.round(n))}'
        'function __agyFormatReset(sub,compact){if(!sub)return "";var lang=__agyCurLang();'
        'var raw=String(sub).replace(/^Resets\\s+in\\s+/i,"").trim();'
        'if(lang==="zh-Hant"||lang==="zh-Hans"){'
        'if(/<\\s*1m/i.test(raw))return __agyT("<1m",compact?"<1分":"小於 1 分鐘後重置");'
        'var d=raw.match(/(\\d+)d/),h=raw.match(/(\\d+)h/),m=raw.match(/(\\d+)m/),parts=[];'
        'if(compact){if(d)parts.push(d[1]+"天");if(h)parts.push(h[1]+(lang==="zh-Hans"?"时":"時"));if(!d&&m)parts.push(m[1]+"分");return parts.join("")}'
        'if(d)parts.push(d[1]+"天");if(h)parts.push(h[1]+(lang==="zh-Hans"?"小时":"小時"));if(!d&&m)parts.push(m[1]+(lang==="zh-Hans"?"分钟":"分鐘"));return parts.length?parts.join(" ")+(lang==="zh-Hans"?"后重置":"後重置"):raw}'
        'if(/<\\s*1m/i.test(raw))return compact?"<1m":(__agyT("Resets in","重置時間：")+" <1m");'
        'if(compact)return raw.replace(/\\s+/g,"");'
        'return __agyT("Resets in","重置時間：")+" "+raw}'
        'function __agyTrPoolTitle(t){if(!t)return t;if(t==="Gemini Models")return __agyT("Gemini Models","Gemini 模型");if(/^claude\\s+and\\s+gpt\\s+models$/i.test(t))return __agyT("Claude and GPT models","Claude 與 GPT 模型");return t}'
        'function __agySplitGroups(groups){'
        'var arr=Array.isArray(groups)?groups:[];'
        'var matchPool=(re,bPrefix)=>arr.find(g=>re.test(g.displayName||"")||(g.buckets||[]).some(b=>(b.bucketId||"").toLowerCase().startsWith(bPrefix)));'
        'var parsePool=(g,fallbackTitle)=>{'
        'var buckets=g?.buckets||[];'
        'var findB=(win,idSub)=>buckets.find(b=>(b.window||"").toLowerCase()===win||(b.bucketId||"").toLowerCase().includes(idSub));'
        'var b5=findB("5h","5h"),bw=findB("weekly","weekly");'
        'var p5=b5?dra(b5):{remainingFraction:void 0,subtext:void 0,refreshText:""};'
        'var pw=bw?dra(bw):{remainingFraction:void 0,subtext:void 0,refreshText:""};'
        'return{title:__agyTrPoolTitle(g?.displayName)||fallbackTitle,description:g?.description||"",h5:p5,weekly:pw,buckets:buckets}};'
        'var gem=matchPool(/gemini/i,"gemini-");'
        'var tp=matchPool(/claude|gpt|3p/i,"3p-")||arr.find(g=>g!==gem);'
        'return{gemini:parsePool(gem,__agyT("Gemini Models","Gemini 模型")),thirdParty:parsePool(tp,__agyT("Claude and GPT models","Claude 與 GPT 模型"))}}'
        'function __agyUseQuotaPools(){'
        'var gl=Gl(),[,bump]=(0,E.useState)(0),[loading,setLoading]=(0,E.useState)(()=>!X0);'
        'var refresh=(0,E.useCallback)(force=>{setLoading(!0);return Gpc(gl,!!force).finally(()=>{setLoading(!1);__agyEmitQuota()})},[gl]);'
        '(0,E.useEffect)(()=>{var cb=()=>bump(v=>v+1);__agyQuotaListeners.add(cb);X0||refresh(!1);'
        'var iv=setInterval(()=>{typeof document==="undefined"||document.visibilityState==="visible"?refresh(!1):0},6E4);'
        'return()=>{__agyQuotaListeners.delete(cb);clearInterval(iv)}},[refresh]);'
        'var pools=(0,E.useMemo)(()=>__agySplitGroups(X0),[X0,loading]);'
        'return{pools,loading,refresh}}'
        'function __agyQuotaArcColor(frac){if(frac===void 0||frac===null||!Number.isFinite(Number(frac)))return null;return Number(frac)>=0.5?"#22c55e":Number(frac)>=0.2?"#f59e0b":"#ef4444";}'
        'function __agySplitArcRing({topFrac,botFrac,size=28}){'
        'var r=13.5,C=2*Math.PI*r,arcLen=C*0.40;'
        'var clampF=v=>v===void 0||v===null||isNaN(v)?1:Math.max(0,Math.min(1,Number(v)));'
        'var tf=clampF(topFrac),bf=clampF(botFrac);'
        'var topDash=`${(tf*arcLen).toFixed(2)} ${C.toFixed(2)}`;'
        'var botDash=`${(bf*arcLen).toFixed(2)} ${C.toFixed(2)}`;'
        'var trkDash=`${arcLen.toFixed(2)} ${C.toFixed(2)}`;'
        'return E.createElement("svg",{width:size,height:size,viewBox:"0 0 36 36",className:"shrink-0","aria-hidden":"true"},'
        'E.createElement("circle",{cx:18,cy:18,r:r,fill:"none",stroke:"currentColor",strokeOpacity:0.22,strokeWidth:3.2,strokeLinecap:"round",strokeDasharray:trkDash,transform:"rotate(198 18 18)"}),'
        'tf>0&&__agyQuotaArcColor(topFrac)&&E.createElement("circle",{cx:18,cy:18,r:r,fill:"none",stroke:__agyQuotaArcColor(topFrac),strokeWidth:3.2,strokeLinecap:"round",strokeDasharray:topDash,transform:"rotate(198 18 18)"}),'
        'E.createElement("circle",{cx:18,cy:18,r:r,fill:"none",stroke:"currentColor",strokeOpacity:0.22,strokeWidth:3.2,strokeLinecap:"round",strokeDasharray:trkDash,transform:"translate(0 36) scale(1 -1) rotate(198 18 18)"}),'
        'bf>0&&__agyQuotaArcColor(botFrac)&&E.createElement("circle",{cx:18,cy:18,r:r,fill:"none",stroke:__agyQuotaArcColor(botFrac),strokeWidth:3.2,strokeLinecap:"round",strokeDasharray:botDash,transform:"translate(0 36) scale(1 -1) rotate(198 18 18)"}),'
        'E.createElement("rect",{x:15.6,y:15.6,width:4.8,height:4.8,rx:1.1,transform:"rotate(45 18 18)",fill:"currentColor",fillOpacity:0.42}))}'
        'function __agyFullGreenRing({frac,size=18,color}){'
        'var r=13,C=2*Math.PI*r,f=frac===void 0||frac===null||isNaN(frac)?1:Math.max(0,Math.min(1,Number(frac)));'
        'return E.createElement("svg",{width:size,height:size,viewBox:"0 0 32 32",className:"shrink-0 transform -rotate-90","aria-hidden":"true"},'
        'E.createElement("circle",{cx:16,cy:16,r:r,fill:"none",stroke:"currentColor",strokeOpacity:0.24,strokeWidth:3.4}),'
        'E.createElement("circle",{cx:16,cy:16,r:r,fill:"none",stroke:color||__agyQuotaArcColor(frac)||"currentColor",strokeWidth:3.6,strokeLinecap:"round",strokeDasharray:C.toFixed(2),strokeDashoffset:(C*(1-f)).toFixed(2)}))}'
        'function __agyFindScrollParent(el){'
        'var p=el?el.parentElement:null;'
        'while(p&&p!==document.body&&p!==document.documentElement){'
        'if(p.scrollHeight>p.clientHeight+4){var oy=window.getComputedStyle?window.getComputedStyle(p).overflowY:"";if(oy==="auto"||oy==="scroll"||p.hasAttribute("data-agy-settings-scroll"))return p}'
        'p=p.parentElement}'
        'return el?.closest?.(\'[data-agy-settings-scroll="1"]\')||null}'
        'function __agyOpenModelsUsage(openFn){'
        'try{openFn&&openFn({targetScreen:"Models"})}catch(_){}'
        'if(typeof window==="undefined"||typeof document==="undefined")return;'
        'var prev=window.__agyModelsScrollTimers;if(Array.isArray(prev))prev.forEach(clearTimeout);'
        'var timers=[];window.__agyModelsScrollTimers=timers;'
        'var delays=[80,180,320,520,800,1150,1550];'
        'delays.forEach(ms=>{timers.push(setTimeout(()=>{'
        'var cands=Array.from(document.querySelectorAll(\'[data-agy-models-quota="1"]\'));'
        'var el=cands.find(x=>{var r=x.getBoundingClientRect();return r.width>0&&r.height>0});'
        'if(!el)return;'
        'var sc=__agyFindScrollParent(el);if(!sc)return;'
        'var top=Math.max(0,el.getBoundingClientRect().top-sc.getBoundingClientRect().top+sc.scrollTop-16);'
        'try{sc.scrollTo({top:top,behavior:"smooth"})}catch(_){sc.scrollTop=top}'
        'if(sc.scrollTop<Math.max(0,top-8))sc.scrollTop=top;'
        'if(el.querySelector(\'[data-testid="quota-progress-circle"]\')&&sc.scrollTop>0){timers.forEach(clearTimeout);window.__agyModelsScrollTimers=[]}'
        '},ms))})}'
        'function __agySidebarQuotaWidget({onManageUsage}){'
        'try{typeof window!=="undefined"&&window.__agySettingsUI&&typeof window.__agySettingsUI.ensureStyles==="function"&&window.__agySettingsUI.ensureStyles()}catch(_){}'
        'var __lang=__agyUseLang();'
        'var {pools,loading,refresh}=__agyUseQuotaPools();'
        'var [openPool,setOpenPool]=(0,E.useState)(null);'
        'var [,__agyQpBump]=(0,E.useState)(0);'
        '(0,E.useEffect)(()=>{var fn=()=>__agyQpBump(v=>v+1);window.addEventListener("agy:orientationchange",fn);window.addEventListener("resize",fn);return()=>{window.removeEventListener("agy:orientationchange",fn);window.removeEventListener("resize",fn)}},[]);'
        'var __agyVp=typeof window!=="undefined"&&window.__agyOrientation&&typeof window.__agyOrientation.getState==="function"?window.__agyOrientation.getState():null;'
        'var isCompact=!xQ()||Boolean(__agyVp?.isPhone||__agyVp?.shortViewport);'
        'var uSt=ul($B),creditsObj=ul(XZa);'
        'var planName=uSt?.planStatus?.planInfo?.planName||uSt?.userTier?.name||uSt?.userTier?.description||"Pro";'
        'var creditsVal=creditsObj?.availableCredits??uSt?.planStatus?.availablePromptCredits??0;'
        'var fmtPct=f=>f===void 0||f===null?"--":Math.round(f*100)+"%";'
        'var h5Tag=__lang==="zh-Hant"?"5時":__lang==="zh-Hans"?"5时":"5h";'
        'var wkTag=__lang==="zh-Hant"?"週":__lang==="zh-Hans"?"周":"W";'
        'var openDetail=poolKey=>{setOpenPool(poolKey);refresh(!0)};'
        'var renderPoolCard=(key,label,testId,pool)=>E.createElement("button",{type:"button","data-testid":testId,"data-no-i18n":"1",'
        'onClick:()=>openDetail(key),'
        'style:{padding:"2px 4px",gap:"4px",flex:"1 1 0",width:0,minWidth:0,alignSelf:"stretch"},'
        'className:"min-w-0 flex items-center rounded-lg border border-border/60 bg-sidebar-secondary/50 hover:bg-sidebar-muted text-left transition-colors cursor-pointer"},'
        'E.createElement(__agySplitArcRing,{topFrac:pool.h5.remainingFraction,botFrac:pool.weekly.remainingFraction,size:__agyVp?.shortViewport?20:__agyVp?.isPhone?24:isCompact?32:36}),'
        'E.createElement("div",{className:"min-w-0 flex flex-col"},'
        'E.createElement("span",{style:isCompact?{fontSize:"10px",lineHeight:"1.15"}:{fontSize:"11px",lineHeight:"1.2"},className:"font-medium text-foreground truncate"},label),'
        'E.createElement("span",{style:isCompact?{fontSize:"8.5px",lineHeight:"1.15",letterSpacing:"-0.02em"}:{fontSize:"10px",lineHeight:"1.2"},className:"text-foreground tabular-nums truncate"},'
        'isCompact?(h5Tag+" "+fmtPct(pool.h5.remainingFraction)+" "+wkTag+fmtPct(pool.weekly.remainingFraction)):(h5Tag+" "+fmtPct(pool.h5.remainingFraction)+" · "+wkTag+" "+fmtPct(pool.weekly.remainingFraction)))));'
        'var renderDetailSection=(pool,title,highlight)=>E.createElement("div",{className:kj("flex flex-col gap-1.5 py-2.5 px-3 border-b border-border/60",highlight&&"agy-bg-accent-subtle")},'
        'E.createElement("div",{className:"text-xs font-semibold text-foreground"},title),'
        '[{lbl:__agyT("5-hour limit","五小時限制"),b:pool.h5},{lbl:__agyT("Weekly limit","每週限制"),b:pool.weekly}].map((row,idx)=>E.createElement("div",{key:idx,className:"flex items-center justify-between gap-2 text-xs"},'
        'E.createElement("div",{className:"min-w-0 flex flex-col"},'
        'E.createElement("span",{className:"text-foreground/90"},row.lbl),'
        'row.b.subtext&&E.createElement("span",{className:"text-[11px] text-muted-foreground"},__agyFormatReset(row.b.subtext,!1))),'
        'E.createElement("div",{className:"flex items-center gap-1.5 shrink-0 tabular-nums"},'
        'E.createElement("span",{className:"text-foreground/90 font-medium"},fmtPct(row.b.remainingFraction)," ",__agyT("left","剩餘")),'
        'E.createElement(__agyFullGreenRing,{frac:row.b.remainingFraction,size:17})))));'
        'var planLine=__lang==="zh-Hant"?("用量來源："+planName+" 方案"):__lang==="zh-Hans"?("用量来源："+planName+" 套餐"):(__agyT("Usage source","用量來源")+": "+planName+" "+__agyT("Plan","方案"));'
        'var creditsStr=creditsObj?.useAICredits?(creditsVal+" "+__agyT("credits","點")):( __agyT("Not enabled","未啟用")+" ("+creditsVal+" "+__agyT("credits","點")+")");'
        'var portalEl=openPool&&typeof document!=="undefined"?gz.createPortal('
        'E.createElement("div",{style:{position:"fixed",inset:0,zIndex:5100,backgroundColor:"rgba(0,0,0,0.48)"},className:"flex items-end sm:items-center justify-center p-3 pb-16 sm:pb-3","data-testid":"agy-quota-detail-backdrop",onClick:()=>setOpenPool(null)},'
        'E.createElement("div",{"data-testid":"agy-quota-detail-popover","data-no-i18n":"1",onClick:ev=>ev.stopPropagation(),'
        'style:{width:"min(360px, calc(100vw - 24px))",maxHeight:"calc(100vh - 20px)",overflowY:"auto",backgroundColor:"var(--card, var(--background, #161618))",color:"var(--foreground, #f4f4f5)",borderColor:"var(--border, rgba(148,163,184,0.28))",boxShadow:"0 20px 50px rgba(0,0,0,0.55)"},'
        'className:"border rounded-2xl overflow-hidden text-sm"},'
        'E.createElement("div",{className:"flex items-center justify-between px-3 py-2.5 border-b border-border/60"},'
        'E.createElement("span",{className:"text-xs text-muted-foreground truncate"},planLine),'
        'E.createElement("button",{type:"button","aria-label":__agyT("Refresh usage","重新整理用量"),onClick:()=>refresh(!0),className:"p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"},'
        'E.createElement(rx,{name:"refresh",size:14,className:loading?"animate-spin":""}))),'
        'renderDetailSection(pools.gemini,__agyT("Gemini Models","Gemini 模型"),openPool==="gemini"),'
        'renderDetailSection(pools.thirdParty,__agyT("Claude and GPT models","Claude 與 GPT 模型"),openPool==="thirdparty"),'
        'E.createElement("div",{className:"flex items-center justify-between px-3 py-2 border-b border-border/60 text-xs"},'
        'E.createElement("span",{className:"text-muted-foreground"},__agyT("Overage Credits","超額點數")),'
        'E.createElement("span",{className:"font-medium tabular-nums text-foreground"},creditsStr)),'
        'E.createElement("button",{type:"button","data-testid":"agy-manage-usage-btn",onClick:()=>{setOpenPool(null);onManageUsage&&onManageUsage()},'
        'className:"w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium text-foreground hover:bg-secondary/70 transition-colors cursor-pointer text-left"},'
        'E.createElement("span",null,__agyT("Manage Usage","管理用量")),E.createElement(rx,{name:"chevron_right",size:16,className:"text-muted-foreground"})))),document.body):null;'
        'return E.createElement(E.Fragment,null,'
        'E.createElement("div",{style:{gap:"4px",paddingBottom:"4px",width:"100%",alignItems:"stretch"},className:"flex items-center","data-testid":"agy-sidebar-quota-rings"},'
        'renderPoolCard("gemini","Gemini","agy-quota-ring-gemini",pools.gemini),'
        'renderPoolCard("thirdparty","Claude/GPT","agy-quota-ring-thirdparty",pools.thirdParty)),'
        'portalEl)}'
        'var __agyAutoCompactKey="agy_auto_compact";'
        'var __agyCompactListeners=new Set;'
        'function __agyIsAutoCompact(){try{return typeof localStorage!=="undefined"&&localStorage.getItem(__agyAutoCompactKey)==="true"}catch(_){return !1}}'
        'function __agySetAutoCompact(v){try{typeof localStorage!=="undefined"&&localStorage.setItem(__agyAutoCompactKey,v?"true":"false")}catch(_){};__agyCompactListeners.forEach(fn=>{try{fn(!!v)}catch(_){}})}'
        'function __agyUseAutoCompact(){var [on,setOn]=(0,E.useState)(__agyIsAutoCompact);(0,E.useEffect)(()=>{var cb=v=>setOn(!!v);__agyCompactListeners.add(cb);return()=>{__agyCompactListeners.delete(cb)}},[]);return[on,__agySetAutoCompact]}'
        'function __agyMakeCompactItem(){return kc(G.TextOrScopeItemSchema,{chunk:{case:"item",value:kc(G.ContextScopeItemSchema,{scopeItem:{case:"slashCommand",value:kc(G.SlashCommandScopeItemSchema,{info:kc(G.SlashCommandInfoSchema,{name:"compact",type:G.SlashCommandType.SYSTEM,icon:"collapse_all"}),argumentValues:{}})}})}})}'
        'function __agyHasCompactCmd(items){return Array.isArray(items)&&items.some(x=>x?.chunk?.case==="item"&&x?.chunk?.value?.scopeItem?.case==="slashCommand"&&x?.chunk?.value?.scopeItem?.value?.info?.name==="compact")}'
        'function __agyInferMaxContext(cfg){'
        'var s=((cfg?.label||"")+" "+(cfg?.model||"")+" "+(cfg?.modelId||"")).toLowerCase();'
        'if(/claude/.test(s))return /1m|1000k/.test(s)?1E6:2E5;'
        'if(/gpt|oss/.test(s))return 128E3;'
        'if(/1m|1000k|flash|3\\.8/.test(s))return 1E6;'
        'return 512E3}'
        'function __agyContextIndicator({conversationId,currentModelConfig,onCompactNow,isRunning}){'
        'try{typeof window!=="undefined"&&window.__agySettingsUI&&typeof window.__agySettingsUI.ensureStyles==="function"&&window.__agySettingsUI.ensureStyles()}catch(_){}'
        'var __lang=__agyUseLang();'
        'var prov=VJ(conversationId);'
        'var liveCtx=vl(prov??Fh,__agyCtxSel);'
        'var liveSlice=vl(prov??Fh,__agySliceSel);'
        'var compactedStepIndices=vl(prov??Fh,__agyCompactedSel);'
        'var liveGen=vl(prov??Fh,__agyGenSel);'
        'var [trajJson,setTrajJson]=(0,E.useState)(()=>conversationId?(__agyTrajCache.get(conversationId)||null):null);'
        'var [open,setOpen]=(0,E.useState)(!1);'
        'var [autoCompact,setAutoCompact]=__agyUseAutoCompact();'
        'var {pools,refresh:refreshQuota}=__agyUseQuotaPools();'
        'var vz=VZ();'
        'var __agySliceGmLen=isRunning?0:Number(liveSlice?.totalGeneratorMetadataLength||liveSlice?.generatorMetadatasInSlice?.length||0);'
        'var __agySliceStepsLen=isRunning?0:Number(liveSlice?.totalStepsLength||liveSlice?.stepsInSlice?.length||0);'
        '(0,E.useEffect)(()=>{if(!conversationId){setTrajJson(null);return}'
        'var cached=__agyTrajCache.get(conversationId)||null;'
        'if(cached)setTrajJson(cached);'
        'var cachedGmLen=Number(cached?.trajectory?.generatorMetadata?.length||0);'
        'var cachedStepLen=Number(cached?.trajectory?.steps?.length||0);'
        'var needsFetch=!cached||open||(__agySliceGmLen>cachedGmLen)||(__agySliceStepsLen>cachedStepLen);'
        'if(!needsFetch)return;'
        'var aborted=!1,csrf=(typeof window!=="undefined"&&window.__APP_CONFIG__?.csrfToken)||"";'
        'fetch("/exa.language_server_pb.LanguageServerService/GetCascadeTrajectory",{method:"POST",'
        'headers:{"Content-Type":"application/json","x-codeium-csrf-token":csrf,"connect-protocol-version":"1"},'
        'body:JSON.stringify({cascadeId:conversationId})}).then(r=>r.ok?r.json():null).then(j=>{'
        'if(aborted||!j?.trajectory)return;'
        '__agyTrajCache.set(conversationId,j);setTrajJson(j)}).catch(()=>{});'
        'return()=>{aborted=!0}},[conversationId,open,__agySliceGmLen,__agySliceStepsLen]);'
        'var gm=liveGen?.chatModel?.usage?liveGen:trajJson?.trajectory?.generatorMetadata?.at(-1);'
        'var modelLabel=currentModelConfig?.label||gm?.plannerConfig?.modelName||gm?.chatModel?.responseModel||gm?.chatModel?.model||__agyT("Model","模型");'
        'var is3p=/claude|gpt|opus|sonnet|haiku|oss/i.test(modelLabel);'
        'var activePool=is3p?pools.thirdParty:pools.gemini;'
        'var __agyPt=typeof window!=="undefined"?window.__agyContextPowertools:null;'
        'var __agyParsed=(0,E.useMemo)(()=>__agyPt&&typeof __agyPt.parseTrajectory==="function"?__agyPt.parseTrajectory(trajJson,liveSlice,liveCtx,compactedStepIndices,currentModelConfig):null,[__agyPt,trajJson,liveSlice,liveCtx,compactedStepIndices,currentModelConfig]);'
        '(0,E.useEffect)(()=>{if(!__agyPt||typeof __agyPt.shouldAutoCompress!=="function"||!onCompactNow)return;'
        'var w=typeof window!=="undefined"?window:{};var blocked=!!(w.__recheckFetchGuard||w.__agyZeroGenerationGuard||w.__AGY_ZERO_GENERATION__||w.__agyVerificationGuard);try{blocked=blocked||localStorage.getItem("agy_zero_gen_guard")==="1"}catch(_){blocked=!0}'
        'if(__agyPt.shouldAutoCompress(conversationId,__agyParsed?.contextWindow,{enabled:autoCompact,running:isRunning,blocked,revision:__agySliceGmLen+":"+__agySliceStepsLen})){try{Promise.resolve(onCompactNow()).catch(()=>{})}catch(_){}}'
        '},[conversationId,__agyParsed,autoCompact,isRunning,__agySliceGmLen,__agySliceStepsLen]);'
        'if(__agyParsed&&typeof __agyPt.renderContextIndicator==="function"){'
        'return __agyPt.renderContextIndicator({E,gz,rx,lang:__lang,conversationId,currentModelConfig,isRunning,onCompactNow,autoCompact,setAutoCompact,open,setOpen,activePool,onRefreshQuota:()=>refreshQuota(!1),onJumpUsage:()=>__agyOpenModelsUsage(vz),parsed:__agyParsed})}'
        'var usage=gm?.chatModel?.usage;'
        'var inTok=Number(usage?.inputTokens||0),cacheRead=Number(usage?.cacheReadTokens||0),cacheWrite=Number(usage?.cacheWriteTokens||0);'
        'var thinkTok=Number(usage?.thinkingOutputTokens||0),respTok=Number(usage?.responseOutputTokens||0),outTok=Number(usage?.outputTokens||0);'
        'var maxCtx=Number(liveCtx?.maxContextTokens||0)||__agyInferMaxContext(currentModelConfig);'
        'var usedTok=Number(liveCtx?.estimatedTokensUsed||0)||(inTok+cacheRead)||(inTok+cacheWrite+outTok);'
        'if(maxCtx>0&&usedTok>maxCtx)maxCtx=usedTok;'
        'var usedPct=maxCtx>0?Math.min(100,Math.round(usedTok*100/maxCtx)):0;'
        'var remainPct=Math.max(0,100-usedPct);'
        'var totalPrompt=inTok+cacheRead;'
        'var cacheHitPct=totalPrompt>0&&cacheRead>0?Math.min(99,Math.round(cacheRead*100/totalPrompt)):0;'
        'var rawSegs=[];'
        'if(Array.isArray(liveCtx?.tokenGroups)&&liveCtx.tokenGroups.length){'
        'var cols=["#14b8a6","#3b82f6","#d97706","#6b7280","#8b5cf6"];'
        'rawSegs=liveCtx.tokenGroups.slice(0,5).map((g,i)=>({v:Number(g.numTokens||0),c:cols[i%cols.length],n:g.name||""}))'
        '}else if(usedTok>0){'
        'var newIn=Math.max(0,inTok);'
        'rawSegs=[{v:cacheRead,c:"#14b8a6"},{v:newIn,c:"#3b82f6"},{v:thinkTok,c:"#d97706"},{v:respTok||(outTok-thinkTok),c:"#8b5cf6"}].filter(x=>x.v>0)'
        '}'
        'var segSum=rawSegs.reduce((s,x)=>s+x.v,0)||1;'
        'var sd=gm?.chatModel?.streamingDuration,sdSec=0;'
        'if(typeof sd==="string"&&sd.endsWith("s"))sdSec=parseFloat(sd)||0;else if(sd&&typeof sd==="object")sdSec=(Number(sd.seconds||0)+Number(sd.nanos||0)/1E9);'
        'var speedText=sdSec>0&&outTok>0?(outTok/sdSec).toFixed(1)+" tok/s":(outTok>0?__agyFormatTok(outTok)+" out":__agyT("Context Usage","即時上下文"));'
        'var shortModel=modelLabel.replace(/^Gemini\\s+/i,"").replace(/Claude\\s+/i,"Claude ");'
        'var h5Pct=activePool.h5.remainingFraction!==void 0?Math.round(activePool.h5.remainingFraction*100)+"%":"--";'
        'var wkPct=activePool.weekly.remainingFraction!==void 0?Math.round(activePool.weekly.remainingFraction*100)+"%":"--";'
        'var h5Reset=__agyFormatReset(activePool.h5.subtext,!0);'
        'var wkReset=__agyFormatReset(activePool.weekly.subtext,!0);'
        'var popover=(open&&typeof document!=="undefined")?gz.createPortal('
        'E.createElement("div",{style:{position:"fixed",inset:0,zIndex:5100,backgroundColor:"rgba(0,0,0,0.35)"},className:"flex items-end justify-center sm:justify-end p-3 pb-20 sm:pb-14","data-testid":"agy-context-backdrop",onClick:()=>setOpen(!1)},'
        'E.createElement("div",{"data-testid":"agy-context-popover","data-no-i18n":"1",onClick:ev=>ev.stopPropagation(),'
        'style:{width:"min(350px, calc(100vw - 24px))",maxHeight:"calc(100vh - 20px)",overflowY:"auto",backgroundColor:"var(--card, var(--background, #161618))",color:"var(--foreground, #f4f4f5)",borderColor:"var(--border, rgba(148,163,184,0.28))",boxShadow:"0 20px 50px rgba(0,0,0,0.55)"},'
        'className:"border rounded-2xl p-3.5 flex flex-col gap-2.5 text-sm"},'
        'E.createElement("div",{className:"flex items-center justify-between gap-2"},'
        'E.createElement("span",{className:"text-xs font-medium text-foreground"},__agyT("Context Window","上下文視窗")),'
        'E.createElement("span",{className:"px-2 py-0.5 rounded-md text-[11px] font-medium border agy-badge-blue truncate max-w-[180px]"},shortModel)),'
        'E.createElement("div",{className:"flex items-baseline justify-between gap-2"},'
        'E.createElement("div",{className:"tabular-nums"},E.createElement("span",{className:"text-lg font-bold text-foreground"},__agyFormatTok(usedTok)),E.createElement("span",{className:"text-xs text-muted-foreground ml-1"},"/ ",__agyFormatTok(maxCtx))),'
        'E.createElement("span",{className:"text-xs font-medium text-blue-400 tabular-nums"},__agyT("Remaining","剩餘")," ",remainPct,"%")),'
        'E.createElement("div",{className:"w-full h-2 rounded-full bg-muted overflow-hidden flex gap-0.5"},'
        'rawSegs.length?rawSegs.map((seg,idx)=>E.createElement("div",{key:idx,style:{width:Math.max(3,Math.round(seg.v*100/Math.max(maxCtx,segSum)))+"%",backgroundColor:seg.c,height:"100%",borderRadius:"9999px"}})):E.createElement("div",{style:{width:Math.max(usedPct,usedTok>0?3:0)+"%",backgroundColor:"#3b82f6",height:"100%",borderRadius:"9999px"}})),'
        'E.createElement("div",{className:"flex items-center justify-between text-xs text-muted-foreground tabular-nums pb-2 border-b border-border/60"},'
        'E.createElement("span",null,__agyT("Cache Hit Rate","快取命中率")," ",cacheHitPct,"%"),'
        'E.createElement("span",null,speedText)),'
        'E.createElement("div",{className:"flex flex-col gap-2 py-2 border-b border-border/60"},'
        'E.createElement("div",{className:"flex items-center justify-between gap-2"},'
        'E.createElement("div",{className:"min-w-0 flex flex-col"},'
        'E.createElement("span",{className:"text-xs font-medium text-foreground"},__agyT("Auto-Compact Context","自動壓縮上下文")),'
        'E.createElement("span",{className:"text-[10px] text-muted-foreground"},__agyT("Automatically summarize older context when the reported window reaches 75%","上下文達已知容量75%時自動整理較早內容"))),'
        'E.createElement("button",{type:"button",role:"switch","aria-checked":autoCompact,"data-testid":"agy-auto-compact-toggle",'
        'onClick:()=>setAutoCompact(!autoCompact),'
        'style:{width:"36px",height:"20px",borderRadius:"9999px",padding:"2px",backgroundColor:autoCompact?"#22c55e":"rgba(148,163,184,0.35)",transition:"background-color 150ms"},'
        'className:"relative inline-flex items-center shrink-0 cursor-pointer border-none outline-none"},'
        'E.createElement("span",{style:{width:"16px",height:"16px",borderRadius:"9999px",backgroundColor:"#ffffff",transform:autoCompact?"translateX(16px)":"translateX(0px)",transition:"transform 150ms",display:"block"}}))),'
        'E.createElement("button",{type:"button","data-testid":"agy-compact-now-btn",disabled:!onCompactNow||!conversationId||isRunning,'
        'onClick:()=>{setOpen(!1);onCompactNow&&onCompactNow()},'
        'className:"w-full flex items-center justify-center gap-1.5 h-7 px-2.5 rounded-lg border border-border/70 bg-secondary/50 hover:bg-secondary text-xs font-medium text-foreground transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"},'
        'E.createElement(rx,{name:"collapse_all",size:13}),'
        'E.createElement("span",null,!conversationId?__agyT("Start a conversation first","需先開始對話"):isRunning?__agyT("Conversation running...","對話執行中..."):__agyT("Compact current context now","立即壓縮目前上下文")))),'
        'E.createElement("button",{type:"button","data-testid":"agy-context-quota-jump",onClick:()=>{setOpen(!1);__agyOpenModelsUsage(vz)},className:"flex flex-col gap-1 text-xs w-full text-left hover:bg-secondary/50 rounded-lg p-1 -m-1 transition-colors cursor-pointer"},'
        'E.createElement("div",{className:"flex items-center justify-between gap-2"},'
        'E.createElement("span",{className:"text-muted-foreground truncate"},(activePool.title||__agyT("Gemini Models","Gemini 模型"))," · ",__lang==="zh-Hant"?"5 小時":__lang==="zh-Hans"?"5 小时":"5h"),'
        'E.createElement("span",{className:"font-medium text-foreground tabular-nums"},__agyT("Remaining","剩餘")," ",h5Pct,h5Reset?" ("+h5Reset+")":"")),'
        'E.createElement("div",{className:"flex items-center justify-between gap-2"},'
        'E.createElement("span",{className:"text-muted-foreground"},__agyT("Weekly pool remaining","每週池餘量")),'
        'E.createElement("span",{className:"font-medium text-foreground tabular-nums"},__agyT("Remaining","剩餘")," ",wkPct,wkReset?" ("+wkReset+")":"")))'
        ')),document.body):null;'
        'return E.createElement(E.Fragment,null,'
        'E.createElement("button",{type:"button","data-testid":"agy-context-indicator","data-no-i18n":"1",'
        'onClick:ev=>{ev.stopPropagation();setOpen(v=>{var nxt=!v;nxt&&refreshQuota(!1);return nxt})},'
        'className:"agy-ctx-ring-btn relative inline-flex items-center justify-center rounded-full text-foreground tabular-nums shrink-0 cursor-pointer transition-colors hover:bg-secondary/60"},'
        'E.createElement(__agyFullGreenRing,{frac:usedTok>0?Math.max(0.05,usedPct/100):0,size:26,color:"#3b82f6"}),'
        'E.createElement("span",{className:"agy-ctx-ring-pct pointer-events-none select-none","data-wide":usedPct>=100?"1":"0"},usedPct,"%"),'
        'autoCompact&&E.createElement("span",{"data-testid":"agy-auto-compact-dot",style:{position:"absolute",top:"-1px",right:"-1px",width:"6px",height:"6px",borderRadius:"9999px",backgroundColor:"#22c55e",boxShadow:"0 0 0 1.5px var(--background, #0e0e10)"}})),'
        'popover)}'
    )

    content = content.replace(ahd_anchor, widgets_code + ahd_anchor, 1)

    ztd_anchor = (
        'return E.createElement("div",{className:"flex flex-col gap-px pt-2 px-2"},q&&E.createElement(q),k&&p&&E.createElement(p),'
        'b?E.createElement("div",{className:"flex items-center min-w-0"},\ng,E.createElement(rtd,null)):g,'
    )
    ztd_repl = (
        'return E.createElement("div",{className:"flex flex-col gap-px pt-2 px-2"},'
        'E.createElement(__agySidebarQuotaWidget,{onManageUsage:()=>{__agyOpenModelsUsage(d)}}),'
        'q&&E.createElement(q),k&&p&&E.createElement(p),'
        'b?E.createElement("div",{className:"flex items-center min-w-0"},g,E.createElement(rtd,null)):g,'
    )
    content = _replace_once(content, ztd_anchor, ztd_repl, "ztd sidebar quota rings")
    if content is None:
        return None

    awb_quota_target = ')):E.createElement("div",{className:"flex flex-col gap-4"},C()))};function bWb(){'
    awb_quota_repl = ')):E.createElement("div",{"data-agy-models-quota":"1",className:"flex flex-col gap-4"},C()))};function bWb(){'
    content = _replace_once(content, awb_quota_target, awb_quota_repl, "aWb models quota section")
    if content is None:
        return None

    ahd_ctx_target = 'contextUsageIndicator:Go&&En&&d?E.createElement(Go,{conversationId:d}):void 0,'
    ahd_ctx_repl = 'contextUsageIndicator:E.createElement(__agyContextIndicator,{conversationId:d,currentModelConfig:va,isRunning:cc,onCompactNow:d&&!cc?()=>{Eo([__agyMakeCompactItem()],[],()=>{},void 0,void 0)}:void 0}),'
    content = _replace_once(content, ahd_ctx_target, ahd_ctx_repl, "ahd contextUsageIndicator")
    if content is None:
        return None

    eo_ret_target = 'ai.current=null;Fo(null)}return qj(qc,\nyd,Re,fe,pj)}finally{Bh()}}'
    eo_ret_repl = 'ai.current=null;Fo(null)}/*agy-auto-compression-is-threshold-driven-no-user-text-prefix*/return qj(qc,yd,Re,fe,pj)}finally{Bh()}}'
    content = _replace_once(content, eo_ret_target, eo_ret_repl, "Eo auto-compact prepend")
    if content is None:
        return None

    compact_notif_target = 'enableCompactionNotification:Q.appType==="internal"'
    compact_notif_repl = 'enableCompactionNotification:!0'
    content = _replace_once(content, compact_notif_target, compact_notif_repl, "enableCompactionNotification")
    if content is None:
        return None

    wgd_order_target = 'E.createElement("div",{className:"shrink-0 flex items-center gap-0.5"},\nU,ca,E.createElement(Ffd,{'
    wgd_order_repl = 'E.createElement("div",{className:"shrink-0 flex items-center gap-0.5"},ca,U,E.createElement(Ffd,{'
    content = _replace_once(content, wgd_order_target, wgd_order_repl, "Wgd context pill placement")
    if content is None:
        return None

    print("[web-patch] Successfully patched context usage pill & dual independent green quota rings")
    return content


def _patch_titlebar_app_icon_and_nav(content):
    target = (
        'titlebarComponent:{feature:{hideTitleBar:!1,promoteNavigationToHeader:!1,showMenuBar:!1,showTrafficLightSpacer:!1,showAppIcon:!1,showLogoMenu:!1,showOpenInHub:!1,showOpenIde:!1,hideSourceControl:!1,hideWorkspaceBreadcrumb:!1,updateNudge:"full",\n'
        'showNavigationActions:!1,showSettingsInOverflow:!1,openInHubIcon:a.buildBindings?.openInHub?.icon,resolveOpenInHubUrl:a.buildBindings?.openInHub?.resolveUrl},applyFirst:[{runtimeGating:{host:[Zi.Electron],userCohort:["enterprise"]},feature:{showOpenIde:!1,showNavigationActions:!0}},{runtimeGating:{host:[Zi.Web.Desktop],userCohort:["enterprise"]},feature:{showNavigationActions:!1}}'
    )
    repl = (
        'titlebarComponent:{feature:{hideTitleBar:!1,promoteNavigationToHeader:!1,showMenuBar:!1,showTrafficLightSpacer:!1,showAppIcon:!0,showLogoMenu:!1,showOpenInHub:!1,showOpenIde:!1,hideSourceControl:!1,hideWorkspaceBreadcrumb:!1,updateNudge:"full",\n'
        'showNavigationActions:!0,showSettingsInOverflow:!1,openInHubIcon:a.buildBindings?.openInHub?.icon,resolveOpenInHubUrl:a.buildBindings?.openInHub?.resolveUrl},applyFirst:[{runtimeGating:{host:[Zi.Electron],userCohort:["enterprise"]},feature:{showOpenIde:!1,showNavigationActions:!0}},{runtimeGating:{host:[Zi.Web.Desktop],userCohort:["enterprise"]},feature:{showNavigationActions:!0}}'
    )
    content = _replace_once(content, target, repl, "titlebarComponent showAppIcon/showNavigationActions")
    if content is None:
        return None
    print("[web-patch] Successfully enabled titlebar showAppIcon and showNavigationActions")
    return content


def _patch_account_switcher(content):
    if "agy-account-switcher-patched" in content:
        print("[web-patch] Account switcher already patched into uRb")
        return content

    # 1. Inject hooks unconditionally at top of uRb (strictly honoring React Rules of Hooks).
    hook_target = 'z=(0,E.useId)();h=h?.context.authMode===5;'
    hook_repl = (
        'z=(0,E.useId)();'
        'var __agyQ=__agyUseQuotaPools(),__agyRefUser=Y3b(),'
        '__agyOnAfterSwitch=(0,E.useCallback)(async()=>{'
        'try{b?.checkCurrentAuthStatus&&await b.checkCurrentAuthStatus()}catch(_){}'
        'try{__agyRefUser&&await __agyRefUser()}catch(_){}'
        'try{__agyQ?.refresh&&__agyQ.refresh(!0)}catch(_){}'
        'try{n?.fetchUserSettings&&n.fetchUserSettings()}catch(_){}'
        '},[b,__agyRefUser,__agyQ.refresh,n.fetchUserSettings]);'
        'h=h?.context.authMode===5;'
    )
    content = _replace_once(content, hook_target, hook_repl, "uRb account switcher hooks")
    if content is None:
        return None

    # 2. Mount Account Switcher section right at the top of Settings -> Account (YU),
    #    preserving all upstream Account settings below it.
    yu_target = 'E.createElement(YU,{title:"Account",description:"Manage your plan, credentials, and general preferences."},'
    yu_repl = (
        'E.createElement(YU,{title:"Account",description:"Manage your plan, credentials, and general preferences."},'
        '/*agy-account-switcher-patched*/'
        '(typeof window!=="undefined"&&window.__agyAccountSwitcher&&typeof window.__agyAccountSwitcher.renderAccountManager==="function"?'
        'window.__agyAccountSwitcher.renderAccountManager({E,gz,rx,userStatus:g,authService:b,pools:__agyQ?.pools,onAfterSwitch:__agyOnAfterSwitch}):null),'
    )
    content = _replace_once(content, yu_target, yu_repl, "uRb account switcher mount")
    if content is None:
        return None

    print("[web-patch] Successfully patched Account Switcher into Settings -> Account (uRb)")
    return content


def _patch_app_brand_name(content):
    target = 'var sRb=AC("app.name","Antigravity");'
    repl = 'var sRb=AC("app.name","Antigravity Pro");'
    if repl in content:
        return content
    content = _replace_once(content, target, repl, 'app.name "Antigravity Pro"')
    if content is None:
        return None
    print("[web-patch] Successfully patched app.name to Antigravity Pro")
    return content


def _patch_archived_shortcut(content):
    start = content.find('const iBc=({isSearchPopulated:')
    end = content.find(';function jBc(', start)
    if start < 0 or end < 0:
        raise RuntimeError('Conversation filter component changed')
    old = content[start:end]
    marker = 'data-agy-archive-shortcut'
    if marker in old:
        return content
    target = 'return E.createElement(hW,'
    replacement = 'return E.createElement(E.Fragment,null,E.createElement(lJ,{"data-agy-archive-shortcut":"true",variant:d.includes("archived")?"secondary":"ghost",size:"sm","aria-pressed":d.includes("archived"),onClick:()=>f("archived")},"Archived / 已封存"),E.createElement(hW,'
    if old.count(target) != 1 or not old.endswith('}'):
        raise RuntimeError('Conversation filter shape changed')
    new = old.replace(target, replacement)
    new = new[:-1] + ')' + '}'
    return content[:start] + new + content[end:]


def _patch_prompt_model_routing(content):
    marker = '/*agy-prompt-model-routing*/'
    if marker in content:
        return content
    target = 'return f(y=>v?y.sendUserCascadeMessage(x,{signal:v}):'
    replacement = '/*agy-prompt-model-routing*/if(!window.__agySystemPrompts?.routeRequest)throw Error("System prompt router unavailable");x=kc(wi,await window.__agySystemPrompts.routeRequest(x,G.Model,p=>kc(K.PromptSectionItemSchema,p),p=>kc(K.DeclarativeComponentConfigSchema,p)));' + target
    return _replace_once(content, target, replacement, 'central SendUserCascadeMessage model routing')


def _patch_backup_restore(content):
    marker = '/*agy-backup-restore-v1*/'
    if marker in content:
        return content
    target = 'E.createElement(kSb,null),E.createElement(zRb,null)'
    replacement = (
        'E.createElement(kSb,null),'
        '/*agy-backup-restore-v1*/'
        '(typeof window!=="undefined"&&window.__agyBackupRestore&&typeof window.__agyBackupRestore.render==="function"?'
        'window.__agyBackupRestore.render({E,YU,bV,$U,aV,dV,lJ,IV,JV,rx,__agyBadge,Select:IV}):null),'
        'E.createElement(zRb,null)'
    )
    return _replace_once(content, target, replacement, 'Settings -> Application selective backup & restore')



def _patch_usage_analytics(content):
    if '/*agy-usage-analytics-v1*/' in content:
        return content
    target = 'E.createElement("div",{"data-agy-models-quota":"1",className:"flex flex-col gap-4"},C())'
    replacement = 'E.createElement("div",{"data-agy-models-quota":"1",className:"flex flex-col gap-4"},/*agy-usage-analytics-v1*/window.__agyUsageAnalytics?window.__agyUsageAnalytics.render({E,active:a,Select:IV,YU,bV,$U,aV,dV,lJ,IV,JV,rx,__agyBadge}):null,C())'
    content = _replace_once(content, target, replacement, 'usage analytics before model quota')
    if content is None:
        return None
    anchor = 'var __agyParsed=(0,E.useMemo)('
    capture = '(0,E.useEffect)(()=>{var ua=window.__agyUsageAnalytics;if(!ua||!conversationId)return;var full=trajJson?.trajectory?.generatorMetadata||[];if(full.length)ua.ingest(conversationId,full,0,trajJson?.trajectory?.steps||[]);var slice=liveSlice?.generatorMetadatasInSlice||[];if(slice.length)ua.ingest(conversationId,slice,Math.max(0,Number(liveSlice?.totalGeneratorMetadataLength||slice.length)-slice.length),liveSlice?.stepsInSlice||[],Math.max(0,Number(liveSlice?.totalStepsLength||0)-(liveSlice?.stepsInSlice?.length||0)))},[conversationId,trajJson,liveSlice]);'
    return _replace_once(content, anchor, capture + anchor, 'metadata-only usage observer')

def _patch_m2_settings_ui(content):
    if '/*agy-m2-settings-ui*/' in content:
        return content

    # 1. Forward data-testid / data-value / data-no-i18n / aria-label onto IV trigger button.
    iv_sig_target = (
        'IV=({value:a,options:b,displayResolver:c,onSelect:d,isOptionDisabled:f,getOptionTooltip:g,'
        'resolveOptionToDescription:h,resolveOptionToTrailing:k,wide:l=!1,triggerClassName:m,'
        'disabled:n=!1,nativeOnMobile:p=!1,scrollable:q=!1,ariaLabelledBy:r,ariaDescribedBy:u})=>{'
    )
    iv_sig_repl = (
        '/*agy-m2-settings-ui*/'
        'IV=({value:a,options:b,displayResolver:c,onSelect:d,isOptionDisabled:f,getOptionTooltip:g,'
        'resolveOptionToDescription:h,resolveOptionToTrailing:k,wide:l=!1,triggerClassName:m,'
        'disabled:n=!1,nativeOnMobile:p=!1,scrollable:q=!1,ariaLabelledBy:r,ariaDescribedBy:u,'
        '"data-testid":__dt,"data-value":__dv,"data-no-i18n":__dni,"aria-label":__al})=>{'
    )
    content = _replace_once(content, iv_sig_target, iv_sig_repl, "IV signature")
    if content is None:
        return None

    iv_x_target = 'var v=`dropdown-value-${NL()}`,w=E.useMemo(()=>new Map(b.map(y=>[c(y),y])),[b,c]),x={};r&&(x["aria-labelledby"]=`${r} ${v}`);u&&(x["aria-describedby"]=u);'
    iv_x_repl = (
        'var v=`dropdown-value-${NL()}`,w=E.useMemo(()=>new Map(b.map(y=>[c(y),y])),[b,c]),x={};'
        'r&&(x["aria-labelledby"]=`${r} ${v}`);u&&(x["aria-describedby"]=u);'
        '__dt!==void 0&&(x["data-testid"]=__dt);__dv!==void 0&&(x["data-value"]=__dv);'
        '__dni!==void 0&&(x["data-no-i18n"]=__dni);__al!==void 0&&(x["aria-label"]=__al);'
    )
    content = _replace_once(content, iv_x_target, iv_x_repl, "IV trigger attrs")
    if content is None:
        return None

    # 2. Fix aV missing min-w-0 / flex-wrap so long CJK/EN row labels & right controls wrap cleanly at 392px.
    av_wrap_target = 'w-full bg-transparent flex justify-between gap-4 ${g==="start"?"items-start":"items-center"}'
    av_wrap_repl = 'agy-native-row w-full bg-transparent flex flex-wrap justify-between gap-2 sm:gap-4 ${g==="start"?"items-start":"items-center"}'
    content = _replace_once(content, av_wrap_target, av_wrap_repl, "aV flex-wrap")
    if content is None:
        return None

    av_target = (
        'E.createElement("div",{className:"flex-1 flex flex-col gap-0.5"},'
        'E.createElement("div",{className:"flex items-center gap-1.5"},E.createElement("span",\n'
        '{className:m?"text-muted-foreground":"",id:k},a)'
    )
    av_repl = (
        'E.createElement("div",{className:"flex-1 min-w-0 flex flex-col gap-0.5"},'
        'E.createElement("div",{className:"flex items-center gap-1.5 min-w-0"},E.createElement("span",'
        '{className:kj("min-w-0 break-words",m&&"text-muted-foreground"),id:k},a)'
    )
    content = _replace_once(content, av_target, av_repl, "aV min-w-0")
    if content is None:
        return None

    av_right_target = 'd&&E.createElement("div",{className:"w-full"},d)),c&&E.createElement("div",{className:"shrink-0"},c))'
    av_right_repl = 'd&&E.createElement("div",{className:"w-full min-w-0"},d)),c&&E.createElement("div",{className:"shrink-0 min-w-0 max-w-full"},c))'
    content = _replace_once(content, av_right_target, av_right_repl, "aV right slot max-w-full")
    if content is None:
        return None

    # 3. Expand bV collapsible section trigger to >=44px touch target & isolate decorative chevron rotation.
    bv_target = 'className:"flex items-center gap-1.5 select-none cursor-pointer bg-transparent border-none p-0 m-0 text-foreground"},p,E.createElement(rx,{name:"chevron_right",className:`w-4 h-4 text-muted-foreground transition-transform ${m?"":"rotate-90"}`})'
    bv_repl = 'className:"agy-native-section-toggle flex items-center justify-between gap-1.5 w-full min-h-[44px] py-1 px-0.5 select-none cursor-pointer bg-transparent border-none m-0 text-foreground text-left",style:{minHeight:"44px"}},p,E.createElement("span",{"aria-hidden":"true",className:"inline-flex items-center justify-center w-6 h-6 shrink-0 overflow-hidden"},E.createElement(rx,{name:"chevron_right",className:`w-4 h-4 text-muted-foreground transition-transform ${m?"":"rotate-90"}`}))'
    content = _replace_once(content, bv_target, bv_repl, "bV collapsible 44px target")
    if content is None:
        return None

    # 4. Prevent ltd() sidebar project title & More/Add buttons from colliding on narrow 392px screens.
    ltd_container_target = 'return E.createElement("div",{"data-testid":"project-header-container",className:"relative w-full group/header"},I&&E.createElement(jJ,{id:u,content:I,place:"top",style:{maxWidth:"240px"}}),\nE.createElement(QI,{items:n??[],disabled:R||!n||n.length===0,className:"relative w-full group/headerbtn"}'
    ltd_container_repl = 'return E.createElement("div",{"data-testid":"project-header-container",className:"relative w-full group/header flex items-center justify-between gap-1"},I&&E.createElement(jJ,{id:u,content:I,place:"top",style:{maxWidth:"240px"}}),\nE.createElement(QI,{items:n??[],disabled:R||!n||n.length===0,className:"relative min-w-0 flex-1 group/headerbtn"}'
    content = _replace_once(content, ltd_container_target, ltd_container_repl, "ltd container flex")
    if content is None:
        return None

    ltd_pad_target = 'M?kj("rounded-[7px] group-hover/headerbtn:bg-sidebar-muted",L?"pr-[calc(4.75rem+6.5*var(--text-sm,0.75rem))]":k||v?"pr-16":"pr-2 group-hover/header:pr-16 group-focus-within/header:pr-16"):kj("rounded-lg group-hover/headerbtn:bg-muted",L?"pr-[calc(4.75rem+6.5*var(--text-sm,0.75rem))]":"pr-16")'
    ltd_pad_repl = 'M?kj("rounded-[7px] group-hover/headerbtn:bg-sidebar-muted",L?"pr-[calc(1rem+6.5*var(--text-sm,0.75rem))]":"pr-2"):kj("rounded-lg group-hover/headerbtn:bg-muted",L?"pr-[calc(1rem+6.5*var(--text-sm,0.75rem))]":"pr-2")'
    content = _replace_once(content, ltd_pad_target, ltd_pad_repl, "ltd header padding")
    if content is None:
        return None

    ltd_actions_target = 'E.createElement("div",{"data-testid":"project-header-actions",className:kj("absolute right-1 top-0 flex h-full items-center gap-1",\nk||v?"opacity-100":"opacity-0 group-hover/header:opacity-100 group-focus-within/header:opacity-100")}'
    ltd_actions_repl = 'E.createElement("div",{"data-testid":"project-header-actions",className:kj("shrink-0 pr-1 flex items-center gap-1",\nk||v?"opacity-100":"opacity-0 group-hover/header:opacity-100 group-focus-within/header:opacity-100")}'
    content = _replace_once(content, ltd_actions_target, ltd_actions_repl, "ltd actions flow")
    if content is None:
        return None

    print("[web-patch] Successfully patched M2 Settings UI primitives & ltd() non-colliding project header")
    return content


def _patch_pro_workbench(content):
    marker = '/*agy-pro-workbench-v1*/'
    if marker in content:
        print("[web-patch] Pro Workbench already patched into main.js")
        return content

    # 1. Subscribe Atd to Pro Workbench open/close state and add native sidebar entry [data-testid="pro-workbench-button"]
    atd_hook_target = 'var R=tL(),Q=erd().length>0,'
    atd_hook_repl = (
        'var [,__agyWbTick]=(0,E.useState)(0);'
        '(0,E.useEffect)(()=>typeof window!=="undefined"&&window.__agyProWorkbench?.subscribe?'
        'window.__agyProWorkbench.subscribe(()=>__agyWbTick(v=>v+1)):void 0,[]);'
        'var __agyWbOpen=Boolean(typeof window!=="undefined"&&window.__agyProWorkbench?.isOpen?.());'
        'var R=tL(),Q=erd().length>0,'
    )
    content = _replace_once(content, atd_hook_target, atd_hook_repl, "Atd workbench subscription")
    if content is None:
        return None

    atd_target = (
        'tooltipText:g?\nvoid 0:"New Conversation",tooltipKeybinding:g?void 0:F?.keybindings}),'
    )
    atd_repl = (
        'tooltipText:g?\nvoid 0:"New Conversation",tooltipKeybinding:g?void 0:F?.keybindings}),'
        + marker
        + 'E.createElement(r6,{icon:E.createElement(rx,{name:"folder_open"}),variant:"ghost",'
        + 'selected:Boolean(typeof window!=="undefined"&&window.__agyProWorkbench?.isOpen?.()),'
        + 'className:"agy-sidebar-wb-btn",'
        + 'text:(typeof window!=="undefined"&&window.__agI18n?.t)?window.__agI18n.t("Workbench","工作台"):"Workbench",'
        + '"data-testid":"pro-workbench-button",'
        + 'onClick:(ev)=>{if(ev&&ev.detail>0&&ev.currentTarget&&typeof ev.currentTarget.blur==="function")ev.currentTarget.blur();'
        + 'typeof window!=="undefined"&&window.__agyProWorkbench?.open?.({tab:"workspaces"})},'
        + 'tooltipText:g?void 0:((typeof window!=="undefined"&&window.__agI18n?.t)?window.__agI18n.t("Workbench","工作台"):"Workbench")}),'
    )
    content = _replace_once(content, atd_target, atd_repl, "Atd pro-workbench-button")
    if content is None:
        return None

    # Use the same native row geometry and a single active navigation entry.
    # Workbench is an overlay: route-selected siblings must not stay highlighted
    # behind it, and selecting a sibling must close the overlay first.
    for target, replacement in (
        ('selected:p,tooltipText:g?void 0:m.sidebarLabel',
         'selected:p&&!__agyWbOpen,tooltipText:g?void 0:m.sidebarLabel'),
        ('selected:l,tooltipText:"Customizations"',
         'selected:l&&!__agyWbOpen,tooltipText:"Customizations"'),
        ('selected:l}),f==="sidebar"',
         'selected:l&&!__agyWbOpen}),f==="sidebar"'),
        ('onClick:()=>{R(Pg.SIDECARS_OPEN,\n"scheduled_tasks_button")',
         'onClick:()=>{window.__agyProWorkbench?.close?.();R(Pg.SIDECARS_OPEN,\n"scheduled_tasks_button")'),
        ('onClick:()=>{R(Pg.SIDECARS_OPEN,"plugins_sidebar_button")',
         'onClick:()=>{window.__agyProWorkbench?.close?.();R(Pg.SIDECARS_OPEN,"plugins_sidebar_button")'),
    ):
        content = _replace_once(content, target, replacement, "Atd exclusive workbench selection")
        if content is None:
            return None

    # 2. Body portal host (__agyProWorkbenchHost) mounted in layout root alongside mobile dxd / desktop wxd
    host_anchor = 'function dxd({content:a,sidePanel:b,statusBar:c}){'
    host_comp = (
        'function __agyProWorkbenchHost(){'
        'var store=sl(),svc=ud(),agentCtx=(0,E.useContext)(uA),switchConvo=wS(),openNewProj=D0(),'
        'archiveAct=OAc(),pinAct=NAc(),updateAnn=I1(),unarchiveProj=FAc();'
        'var pms=svc?.core?.projectManagementService,lsCore=svc?.core?.languageServerService;'
        'var wb=typeof window!=="undefined"?window.__agyProWorkbench:null;'
        'if(!wb||typeof wb.renderPage!=="function")return null;'
        'return wb.renderPage({'
        'E,gz,YU,bV,$U,aV,dV,lJ,IV,JV,rx,__agyBadge,Select:IV,'
        'store,projectManagementService:pms,'
        'openConversation:(cid,opts)=>{try{wb.close();switchConvo&&switchConvo(cid,opts)}catch(_){}},'
        'openProject:(pid)=>{try{wb.close();openNewProj&&openNewProj(pid)}catch(_){}},'
        'archiveConversation:cid=>{try{archiveAct&&archiveAct([cid])}catch(_){}},'
        'restoreConversation:cid=>{try{unarchiveProj&&unarchiveProj(cid);updateAnn&&updateAnn({cascadeId:cid,annotations:{archived:!1},onError:{action:"restore"}})}catch(_){}},'
        'pinConversation:cid=>{try{pinAct&&pinAct(cid)}catch(_){}},'
        'unpinConversation:cid=>{try{updateAnn&&updateAnn({cascadeId:cid,annotations:{pinned:!1},onError:{action:"unpin"}})}catch(_){}},'
        'updateConversationAnnotations:agentCtx?.updateConversationAnnotations,'
        'deleteCascadeTrajectory:agentCtx?.deleteCascadeTrajectory,'
        'forceStopCascadeTree:agentCtx?.forceStopCascadeTree,'
        'cancelCascadeInvocation:u=>lsCore?.cancelCascadeInvocation?.(u)'
        '})}'
    )
    page_comp = (
        'function __agyProWorkbenchContent({children:a}){'
        'var wb=typeof window!=="undefined"?window.__agyProWorkbench:null;'
        'var [open,setOpen]=(0,E.useState)(()=>Boolean(wb?.isOpen?.()));'
        '(0,E.useEffect)(()=>wb?.subscribe?.(()=>setOpen(Boolean(wb.isOpen()))),[wb]);'
        '(0,E.useEffect)(()=>{if(!wb)return;'
        'var pop=()=>wb.close(),click=ev=>{var a=ev.target?.closest?.("a[href]");'
        'if(a&&a.origin===window.location.origin&&a.pathname!==window.location.pathname)wb.close()};'
        'window.addEventListener("popstate",pop);document.addEventListener("click",click,true);'
        'return()=>{window.removeEventListener("popstate",pop);document.removeEventListener("click",click,true)}},[wb]);'
        'return E.createElement("div",{"data-testid":"agy-wb-main-content",style:{display:"flex",flexDirection:"column",flex:"1 1 auto",width:"100%",height:"100%",minWidth:0,minHeight:0,overflow:"hidden"}},'
        'E.createElement("div",{inert:open?"":void 0,"aria-hidden":open?"true":void 0,style:{display:open?"none":"flex",flexDirection:"column",flex:"1 1 auto",width:"100%",height:"100%",minHeight:0,minWidth:0}},a),'
        'open?E.createElement(__agyProWorkbenchHost,null):null)}'
    )
    content = _replace_once(content, host_anchor, host_comp + page_comp + host_anchor, "dxd __agyProWorkbenchHost def")
    if content is None:
        return None

    # Mount inside the native main pane rather than in a body portal.
    for target, replacement in (
        ('E.createElement(XXc.Provider,{value:C},a)',
         'E.createElement(XXc.Provider,{value:C},E.createElement(__agyProWorkbenchContent,null,a))'),
        ('footer:f,className:"flex-1 flex flex-col min-w-0 min-h-0"},c)),second:',
         'footer:f,className:"flex-1 flex flex-col min-w-0 min-h-0"},E.createElement(__agyProWorkbenchContent,null,c))),second:'),
        ('onActivate:()=>{v();O&&w()}',
         'onActivate:()=>{window.__agyProWorkbench?.close?.();v();O&&w()}'),
    ):
        content = _replace_once(content, target, replacement, "native main-pane workbench page")
        if content is None:
            return None

    # 3. Stream transport & state hooks in pda + qda
    pda_start_target = 'let {initialStepsSlice:l,initialGeneratorMetadatasSlice:m,initialExecutorMetadatasSlice:n,onWillUpdate:p,onSubscriberIdChanged:q,trajectoryVerbosity:r,onDidUpdate:u,onError:v,onAuthError:w,onNotFoundError:x,enableLatencyTelemetry:y,waitUntilReady:z}=f??{},A=Gf(b),B=l,C=0,D=0,F=0;'
    pda_start_repl = pda_start_target + 'typeof window!=="undefined"&&window.__agyTaskStore?.onStreamState?.(b,"connecting");'
    content = _replace_once(content, pda_start_target, pda_start_repl, "pda connecting hook")
    if content is None:
        return None

    pda_update_target = 'A=hda(A,M.update),B=A.trajectorySlice?.stepsSlice??l,c(A),u?.(A)'
    pda_update_repl = (
        'A=hda(A,M.update),B=A.trajectorySlice?.stepsSlice??l,c(A),u?.(A),'
        'typeof window!=="undefined"&&window.__agyTaskStore?.ingest?.('
        '{type:"agent_state_update",cascadeId:b,transport:"connected",'
        'payload:{status:A.status,steps:A.trajectorySlice?.stepsInSlice||[],terminationReason:A.executorLoopStatus?.terminationReason}})'
    )
    content = _replace_once(content, pda_update_target, pda_update_repl, "pda agent_state_update hook")
    if content is None:
        return None

    pda_err_target = 'if(!k)break}d.signal.aborted||h(await g(mda(I,d.signal)));A=Gf(b)}}finally{g()}}'
    pda_err_repl = (
        'typeof window!=="undefined"&&window.__agyTaskStore?.onStreamState?.(b,k?"reconnecting":"disconnected",{error:String(J),retryAttempt:F+C+D});'
        'if(!k)break}d.signal.aborted||h(await g(mda(I,d.signal)));A=Gf(b)}'
        'typeof window!=="undefined"&&window.__agyTaskStore?.onStreamState?.(b,"disconnected",{reason:d.signal.aborted?"aborted":"closed"})'
        '}finally{g()}}'
    )
    content = _replace_once(content, pda_err_target, pda_err_repl, "pda reconnect/disconnect hook")
    if content is None:
        return None

    # 4. Cancel RPC & optimistic abort hooks in qob & eLc + snapshot step sync
    qob_cancel_target = 'cancelCascadeInvocation:async(...u)=>{var v=e,w=e;try{w(await v(h(...u)))}finally{v()}},forceStopCascadeTree:async(...u)=>{var v=e,w=e;try{w(await v(k(...u)))}finally{v()}},'
    qob_cancel_repl = (
        'cancelCascadeInvocation:async(...u)=>{var v=e,w=e;try{w(await v(h(...u)));'
        'typeof window!=="undefined"&&window.__agyTaskStore?.ingest?.({type:"cancel_confirmed",cascadeId:u[0]?.cascadeId,payload:{status:"CANCELING"}})}'
        'catch(__ce){typeof window!=="undefined"&&window.__agyTaskStore?.onLocalStreamAbort?.(u[0]?.cascadeId,String(__ce));throw __ce}finally{v()}},'
        'forceStopCascadeTree:async(...u)=>{var v=e,w=e;try{w(await v(k(...u)));'
        'typeof window!=="undefined"&&window.__agyTaskStore?.ingest?.({type:"cancel_confirmed",cascadeId:u[0]?.conversationId,payload:{status:"CANCELING"}})}'
        'catch(__fe){typeof window!=="undefined"&&window.__agyTaskStore?.onLocalStreamAbort?.(u[0]?.conversationId,String(__fe));throw __fe}finally{v()}},'
    )
    content = _replace_once(content, qob_cancel_target, qob_cancel_repl, "qob cancel RPC hook")
    if content is None:
        return None

    elc_abort_target = 'onCancel:()=>{m.abort()},...g})'
    elc_abort_repl = 'onCancel:()=>{typeof window!=="undefined"&&window.__agyTaskStore?.onLocalStreamAbort?.(l,"optimistic_draft_abort");m.abort()},...g})'
    content = _replace_once(content, elc_abort_target, elc_abort_repl, "eLc optimistic abort hook")
    if content is None:
        return None

    snap_anchor = 'var __agyParsed=(0,E.useMemo)('
    snap_capture = '(0,E.useEffect)(()=>{typeof window!=="undefined"&&window.__agyTaskStore?.ingestSnapshot?.(conversationId,trajJson,liveSlice,isRunning)},[conversationId,trajJson,liveSlice,isRunning]);'
    content = _replace_once(content, snap_anchor, snap_capture + snap_anchor, "TaskStore snapshot observer")
    if content is None:
        return None

    print("[web-patch] Successfully patched M4 Pro Workbench entry, portal host, and TaskStore hooks")
    return content



def _patch_quota_failover(content):
    if "agy-quota-failover-native-v1" in content:
        return content
    anchor = 'E.useEffect(()=>{y?.kind==="tosViolation"&&b?.checkCurrentAuthStatus?.()},[y?.kind,b]);'
    hook = '/*agy-quota-failover-native-v1*/var __agyFm=ul(RB),__agyFp=vYb(f);E.useEffect(()=>{const model=a.cascadeContext.state.selectedModel;const roles=__agyFp?[__agyFp.planModel,__agyFp.executionModel].map(value=>__agyFm.find(m=>m.value===value)):[model];const families=[...new Set(roles.map(m=>/^(gemini|neon|carbon|argon|hydrogen)\\b/i.test(m?.label||"")?"gemini":/^(claude|gpt|codex|openai|sonnet|opus)\\b/i.test(m?.label||"")?"claude":null))].sort((a,b)=>a==="gemini"?-1:b==="gemini"?1:0);return window.__agyQuotaFailover?.observe?.({kind:y?.kind,cascadeId:f,step:h,modelId:model?.modelId?model.modelId+(__agyFp?":"+__agyFp.planModel+":"+__agyFp.executionModel:""):"",families:families.includes(null)?[]:families,modelSupported:roles.every(m=>!!m&&!m.isCustom),modelAvailable:roles.every(m=>!!m&&!m.disabled&&!m.isCustom),quotaPositive:roles.every(m=>Number(m?.quotaInfo?.remainingFraction)>0),retry:()=>d({type:7,cascadeId:f})})},[f,h,y?.kind,d,a.cascadeContext.state.selectedModel,__agyFm,__agyFp]);'
    return _replace_once(content, anchor, anchor + hook, "native quota-only handoff and original type7 retry")


def _patch_unscoped_project_lists(content):
    # Presentation only: unscoped conversations remain in their original list.
    content = _replace_once(
        content,
        'y=c.filter(L=>!J.get(L)?.project.coordinator);',
        'y=c.filter(L=>{var P=J.get(L)?.project;return !!L&&L!=="outside-of-project"&&!!P&&!P.coordinator&&(!!P.name?.trim()||bA(P).length>0||P.backendType===2)});',
        'hide unscoped placeholder project sections',
    )
    if content is None:
        return None
    return _replace_once(
        content,
        'function u3b(a,b,c,d){return a.filter(f=>!b.has(f)&&(f===d||!c.has(f)))}',
        'function u3b(a,b,c,d){return a.filter(f=>!!f&&f!=="outside-of-project"&&!b.has(f)&&(f===d||!c.has(f)))}',
        'exclude unscoped placeholder from settings project navigation',
    )


def _patch_quota_numeric_details(content):
    return _replace_once(content,
        'return E.createElement(YVb,{key:d.bucketId||f,label:d.displayName,remainingFraction:g.remainingFraction,refreshText:g.refreshText,disabled:g.disabled})',
        'return E.createElement("div",{key:d.bucketId||f,"data-testid":"agy-quota-bucket"},E.createElement(YVb,{label:d.displayName,remainingFraction:g.remainingFraction,refreshText:g.refreshText,disabled:g.disabled}),window.__agyQuotaDetails.render({E,bucket:d}))',
        'quota numeric detail disclosure')

def _patch_notification_volume_control(content):
    marker = '/*agy-notification-volume-v1*/'
    if marker in content:
        return content
    content = _replace_once(content,
        '"aria-label":"Chime volume",type:"range",min:"0",max:"100",value:b',
        '"data-testid":"agy-agent-sound-volume","aria-label":"Chime volume",type:"range",min:"0",max:"100",step:"1",value:b',
        'notification volume range identity and step')
    if content is None:
        return None
    content = _replace_once(content,
        'className:"appearance-none cursor-pointer max-w-[120px] h-1.5 rounded-full outline-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary",style:{background:',
        'className:"agy-agent-volume",style:{"--agy-volume-track":',
        'notification volume WebView-compatible track style')
    return None if content is None else marker + content


def _patch_responsive_layout(content):
    marker = '/*agy-responsive-layout-v1*/'
    if marker in content:
        print("[web-patch] Responsive phone/landscape layout already patched in main.js")
        return content

    # 1. Define shared viewport state helpers before YU, and tag YU body for phone density.
    yu_target = 'var aPb=E.createContext(!1),YU=({title:a,description:b,children:c,scrollable:d=!0,headerRight:f,onBack:g})=>{var h=E.useContext(aPb);d=kj("w-full bg-transparent",d?"h-full overflow-y-auto":"");return E.createElement("div",{className:d},E.createElement("div",{className:kj(h?"p-4":"p-6","flex flex-col gap-4 w-full max-w-2xl mx-auto")},'
    yu_helpers = (
        marker
        + 'function __agyReadVpMeta(){try{var st=typeof window!=="undefined"&&window.__agyOrientation&&typeof window.__agyOrientation.getState==="function"?window.__agyOrientation.getState():null;'
        + 'if(st)return{isPhone:!!st.isPhone,shortViewport:!!st.shortViewport,deviceClass:st.deviceClass||"tablet"};'
        + 'var el=typeof document!=="undefined"?document.documentElement:null;'
        + 'if(el)return{isPhone:el.classList.contains("agy-phone"),shortViewport:el.classList.contains("agy-short-viewport"),deviceClass:el.getAttribute("data-agy-device")||"tablet"}'
        + '}catch(_){}return{isPhone:!1,shortViewport:!1,deviceClass:"tablet"}}'
        + 'function __agyUseVpMeta(){var [v,sv]=(0,E.useState)(__agyReadVpMeta);(0,E.useEffect)(()=>{var sync=()=>{var n=__agyReadVpMeta();sv(p=>p.isPhone===n.isPhone&&p.shortViewport===n.shortViewport&&p.deviceClass===n.deviceClass?p:n)};'
        + 'sync();var unsub=typeof window!=="undefined"&&window.__agyOrientation&&typeof window.__agyOrientation.subscribe==="function"?window.__agyOrientation.subscribe(sync):null;'
        + 'window.addEventListener("agy:orientationchange",sync);window.addEventListener("resize",sync);'
        + 'return()=>{if(unsub)try{unsub()}catch(_){};window.removeEventListener("agy:orientationchange",sync);window.removeEventListener("resize",sync)}},[]);return v}'
    )
    yu_repl = (
        yu_helpers
        + 'var aPb=E.createContext(!1),YU=({title:a,description:b,children:c,scrollable:d=!0,headerRight:f,onBack:g})=>{var h=E.useContext(aPb);d=kj("w-full bg-transparent",d?"h-full overflow-y-auto":"");return E.createElement("div",{className:d},E.createElement("div",{className:kj(h?"p-4":"p-6","agy-settings-page-body flex flex-col gap-4 w-full max-w-2xl mx-auto")},'
    )
    content = _replace_once(content, yu_target, yu_repl, "YU responsive body + vp helpers")
    if content is None:
        return None

    content = _replace_once(
        content,
        'E.createElement("div",{className:kj("flex justify-between items-start gap-4 w-full bg-transparent",h?"":"pr-8 lg:pr-0")},',
        'E.createElement("div",{className:"flex justify-between items-start gap-4 w-full bg-transparent"},',
        "YU headerRight full width clearance",
    )
    if content is None:
        return None

    # 2. Tag A0b mobile settings root + account footer, w3b account footer, and x3b fullscreen bar.
    content = _replace_once(
        content,
        'return E.createElement("div",{ref:h.setHost,className:"relative h-full w-full overflow-hidden bg-background"},',
        'return E.createElement("div",{ref:h.setHost,"data-agy-mobile-settings-root":"1",className:"relative h-full w-full overflow-hidden bg-background"},',
        "A0b root tag",
    )
    if content is None:
        return None

    content = _replace_once(
        content,
        'footer:c.includes("Account")?E.createElement("div",{className:"flex flex-col border-t border-border bg-background p-1"},',
        'footer:c.includes("Account")?E.createElement("div",{"data-agy-settings-account-footer":"1",className:"flex flex-col border-t border-border bg-background p-1"},',
        "A0b account footer tag",
    )
    if content is None:
        return None

    content = _replace_once(
        content,
        'L&&E.createElement("div",{className:"flex flex-col border-t border-solid border-border py-2"},E.createElement($Ob,{isActive:N&&c==="Account",onClick:()=>{M(BE("Account"))}}))',
        'L&&E.createElement("div",{"data-agy-settings-account-footer":"1",className:"flex flex-col border-t border-solid border-border py-2"},E.createElement($Ob,{isActive:N&&c==="Account",onClick:()=>{M(BE("Account"))}}))',
        "w3b account footer tag",
    )
    if content is None:
        return None

    content = _replace_once(
        content,
        'E.createElement("div",{className:"h-12 w-full bg-background flex items-center px-16 shrink-0 z-20"},',
        'E.createElement("div",{"data-agy-settings-fullscreen-bar":"1",className:"h-12 w-full bg-background flex items-center px-16 shrink-0 z-20"},',
        "x3b fullscreen bar tag",
    )
    if content is None:
        return None

    # 3. Dedicated top header in J3b right pane & compact left nav width on phone-landscape/short viewports,
    #    plus matching HJ close button placement in O3b so X never overlaps right-side controls.
    content = _replace_once(
        content,
        'function J3b(){var a=tl(),b=ul(EE),c=ul(FE),d=ul(HE),f=uK()?.internalModalsOnboarding?.JetskiChatScreen,g=bk(),',
        'function J3b(){var __agyVp=__agyUseVpMeta(),a=tl(),b=ul(EE),c=ul(FE),d=ul(HE),f=uK()?.internalModalsOnboarding?.JetskiChatScreen,g=bk(),',
        "J3b vp hook",
    )
    if content is None:
        return None

    content = _replace_once(
        content,
        'E.createElement(E3b,{axis:0,sizingStrategy:{size:g?0:200,for:"first"},first:!g&&E.createElement(w3b,null),second:E.createElement("div",{className:"relative w-full h-full min-h-0 flex-grow flex flex-col"},E.createElement("div",{ref:v,onScroll:r,"data-agy-settings-scroll":"1",className:"flex w-full h-full overflow-auto min-h-0 bg-background",',
        'E.createElement(E3b,{axis:0,sizingStrategy:{size:g?0:(__agyVp.isPhone||__agyVp.shortViewport?172:200),for:"first"},first:!g&&E.createElement(w3b,null),second:E.createElement("div",{className:"relative w-full h-full min-h-0 flex-grow flex flex-col"},'
        '!g&&E.createElement("div",{"data-agy-settings-header":"1",className:"shrink-0 h-11 flex items-center justify-between gap-2 px-4 pr-12 border-b border-border/50 bg-background select-none"},'
        'E.createElement("div",{className:"flex items-center gap-1.5 min-w-0 truncate"},'
        'B0b().map((__h,__k,__l)=>E.createElement(E.Fragment,{key:__h},'
        'E.createElement("span",{className:"text-xs font-medium text-muted-foreground truncate"},__h),'
        '__k<__l.length-1&&E.createElement(rx,{name:"chevron_right",size:14,className:"text-muted-foreground/60 shrink-0"}))))),'
        'E.createElement("div",{ref:v,onScroll:r,"data-agy-settings-scroll":"1",className:"flex w-full flex-1 min-h-0 overflow-auto bg-background",',
        "J3b dedicated header & compact split",
    )
    if content is None:
        return None

    content = _replace_once(
        content,
        'E.createElement(HJ,{onClick:b,autoFocus:!0,"data-autofocus":"true",className:kj("absolute z-30 no-focus-ring",f?"top-1.5":"top-4",!(f&&g!==void 0)&&"right-4"),style:f&&g!==void 0?{right:g}:void 0})',
        'E.createElement(HJ,{onClick:b,autoFocus:!0,"data-autofocus":"true","data-agy-settings-close":"1",className:kj("absolute z-30 no-focus-ring",!f&&"agy-settings-close-in-header",f?"top-1.5":"top-2",!(f&&g!==void 0)&&(f?"right-4":"right-3")),style:f&&g!==void 0?{right:g}:void 0})',
        "O3b close button header alignment",
    )
    if content is None:
        return None

    # 4. Sidebar (wtd, xtd, ztd, Dtd) constrained-budget layout on short viewports & compact phone density,
    #    plus compact landscape sidebar width in yxd.
    wtd_target = (
        'function wtd(){var {scrollRef:a,overflow:b,onScroll:c}=MJ({startThreshold:12,endThreshold:1}),{toggleSidebar:d}=h0(),f=g0(),g=qT(),h=G0(),k=(0,E.useRef)(null),{dragStyle:l}=YZ(),m=CJ();'
        'return E.createElement("div",{ref:k,role:"navigation","aria-label":"Sidebar",className:"h-full w-full flex flex-col pb-2 bg-sidebar"},'
        'h&&!g&&E.createElement(vtd,{sidebarRef:k}),'
        'E.createElement("div",{className:kj("shrink-0 flex items-center pr-2",f&&"mb-3"),style:{height:m.heightPx,paddingTop:m.topPaddingPx,...l}},\n'
        'f?E.createElement("div",{className:"flex items-center justify-start w-full pl-2"},E.createElement(ZX,{iconName:"close",onClick:d,"aria-label":"Close Sidebar"})):E.createElement("div",null)),'
        'E.createElement("div",{className:"px-2"},E.createElement(xtd,null)),'
        'h?E.createElement("div",{className:"mt-3 h-px shrink-0"}):E.createElement("div",{className:"mt-3 mx-2 h-px shrink-0",style:{backgroundColor:b.top?"rgba(128, 128, 128, 0.15)":"transparent",transition:"background-color 150ms"}}),'
        'E.createElement("div",\n{ref:a,tabIndex:-1,onScroll:c,className:"flex-1 min-h-0 overflow-y-auto outline-none flex flex-col py-3",style:{gap:g?12:h?14:16,maskImage:b.top&&b.bottom?"linear-gradient(to bottom, transparent, black 24px, black calc(100% - 24px), transparent)":b.top?"linear-gradient(to bottom, transparent, black 24px)":b.bottom?"linear-gradient(to bottom, black calc(100% - 24px), transparent)":void 0}},'
        '!h&&E.createElement(grd,null),E.createElement(ytd,null),E.createElement(W9c,null,E.createElement(qtd,null))),\n'
        'E.createElement("div",{className:"mx-2 h-px shrink-0",style:{backgroundColor:b.bottom?"rgba(128, 128, 128, 0.15)":"transparent",transition:"background-color 150ms"}}),E.createElement(ztd,null))}'
    )
    wtd_repl = (
        'function wtd(){var {scrollRef:a,overflow:b,onScroll:c}=MJ({startThreshold:12,endThreshold:1}),{toggleSidebar:d}=h0(),f=g0(),g=qT(),h=G0(),k=(0,E.useRef)(null),{dragStyle:l}=YZ(),m=CJ(),'
        '__agyVp=__agyUseVpMeta(),__agyShort=!!__agyVp.shortViewport,__agyPhone=!!(__agyVp.isPhone||__agyShort),'
        '__agyNavEl=E.createElement("div",{"data-agy-sidebar-nav":"1",className:"px-2 shrink-0"},E.createElement(xtd,{compact:__agyPhone})),'
        '__agyDivEl=h?E.createElement("div",{"data-agy-sidebar-divider":"1",className:__agyShort?"mt-1.5 mb-1 h-px shrink-0":"mt-3 h-px shrink-0"}):E.createElement("div",{"data-agy-sidebar-divider":"1",className:__agyShort?"mt-1.5 mb-1 mx-2 h-px shrink-0":"mt-3 mx-2 h-px shrink-0",style:{backgroundColor:b.top?"rgba(128, 128, 128, 0.15)":"transparent",transition:"background-color 150ms"}});'
        'return E.createElement("div",{ref:k,role:"navigation","aria-label":"Sidebar",className:"h-full w-full flex flex-col pb-2 bg-sidebar"},'
        'h&&!g&&E.createElement(vtd,{sidebarRef:k}),'
        'E.createElement("div",{"data-agy-sidebar-top-spacer":"1",className:kj("shrink-0 flex items-center pr-2",f&&"mb-3"),style:{height:m.heightPx,paddingTop:m.topPaddingPx,...l}},'
        'f?E.createElement("div",{className:"flex items-center justify-start w-full pl-2"},E.createElement(ZX,{iconName:"close",onClick:d,"aria-label":"Close Sidebar"})):null),'
        '!__agyShort&&__agyNavEl,!__agyShort&&__agyDivEl,'
        'E.createElement("div",{ref:a,tabIndex:-1,onScroll:c,"data-agy-desktop-sidebar-scroll":"1",className:"flex-1 min-h-0 overflow-y-auto outline-none flex flex-col py-3",style:{gap:__agyShort?6:__agyPhone?10:g?12:h?14:16,maskImage:b.top&&b.bottom?"linear-gradient(to bottom, transparent, black 24px, black calc(100% - 24px), transparent)":b.top?"linear-gradient(to bottom, transparent, black 24px)":b.bottom?"linear-gradient(to bottom, black calc(100% - 24px), transparent)":void 0}},'
        '__agyShort&&__agyNavEl,__agyShort&&__agyDivEl,!h&&E.createElement(grd,null),E.createElement(ytd,null),E.createElement(W9c,null,E.createElement(qtd,null))),'
        'E.createElement("div",{className:"mx-2 h-px shrink-0",style:{backgroundColor:b.bottom?"rgba(128, 128, 128, 0.15)":"transparent",transition:"background-color 150ms"}}),E.createElement(ztd,null))}'
    )
    content = _replace_once(content, wtd_target, wtd_repl, "wtd responsive sidebar")
    if content is None:
        return None

    content = _replace_once(
        content,
        'function xtd(){return E.createElement(Atd,null)}',
        'function xtd(a){return E.createElement(Atd,a)}',
        "xtd forward compact prop",
    )
    if content is None:
        return None

    content = _replace_once(
        content,
        'return E.createElement("div",{className:"flex flex-col gap-px pt-2 px-2"},E.createElement(__agySidebarQuotaWidget,{onManageUsage:()=>{__agyOpenModelsUsage(d)}}),',
        'return E.createElement("div",{"data-agy-sidebar-footer":"1",className:"flex flex-col gap-px pt-2 px-2"},E.createElement(__agySidebarQuotaWidget,{onManageUsage:()=>{__agyOpenModelsUsage(d)}}),',
        "ztd sidebar footer tag",
    )
    if content is None:
        return None

    dtd_body_target = (
        'var Dtd=()=>{var a=G0(),f=(0,E.useRef)(null),g=(0,E.useRef)(null),h=(0,E.useRef)(null),[k,l]=(0,E.useState)(0);'
        '(0,E.useEffect)(()=>{var m=()=>{var p=h.current?.offsetTop??0;l(q=>q!==p?p:q)};m();'
        'if(typeof ResizeObserver!=="undefined"&&g.current){var n=new ResizeObserver(m);n.observe(g.current,{box:"border-box"});return()=>{n.disconnect()}}},[]);'
        'l6("MOBILE_HOME_VIEW");return E.createElement("div",{"data-media-drop-scope":"",className:"w-full h-full flex flex-col min-h-0 bg-sidebar"},'
        'E.createElement("div",{className:"shrink-0 px-2 pt-2"},E.createElement(Atd,{showNewConversation:!0,compact:!1,conciergeTestId:"mobile-home-concierge",surface:"sidebar"})),'
        'E.createElement("div",{className:"mt-2 mx-2 h-px shrink-0 bg-border/50"}),'
        'E.createElement("div",{ref:f,["data-sidebar-scroll-container"]:"true",className:"flex-1 min-h-0 overflow-y-auto flex flex-col relative pb-2"},'
        'E.createElement("div",{ref:g,className:"shrink-0 flex flex-col empty:hidden gap-2 pt-2 pb-2"},!a&&E.createElement(grd,{surface:"sidebar"}),E.createElement(ytd,{surface:"sidebar"})),'
        'E.createElement("div",{ref:h,className:"shrink-0"},E.createElement(W9c,null,E.createElement(qtd,{surface:"sidebar",scrollElementRef:f,scrollMargin:k})))),'
        'E.createElement("div",{className:"shrink-0 border-t border-border/50 pb-[max(8px,env(safe-area-inset-bottom))]"},E.createElement(ztd,null)))'
    )
    dtd_body_repl = (
        'var Dtd=()=>{var __agyVp=__agyUseVpMeta(),__agyShort=!!__agyVp.shortViewport,__agyPhone=!!(__agyVp.isPhone||__agyShort),'
        'a=G0(),f=(0,E.useRef)(null),g=(0,E.useRef)(null),h=(0,E.useRef)(null),[k,l]=(0,E.useState)(0);'
        '(0,E.useEffect)(()=>{var m=()=>{var p=h.current?.offsetTop??0;l(q=>q!==p?p:q)};m();'
        'if(typeof ResizeObserver!=="undefined"&&g.current){var n=new ResizeObserver(m);n.observe(g.current,{box:"border-box"});return()=>{n.disconnect()}}},[__agyShort]);'
        'var __agyNavEl=E.createElement("div",{"data-agy-sidebar-nav":"1",className:__agyShort?"px-2 pt-1 shrink-0":"shrink-0 px-2 pt-2"},E.createElement(Atd,{showNewConversation:!0,compact:__agyPhone,conciergeTestId:"mobile-home-concierge",surface:"sidebar"})),'
        '__agyDivEl=E.createElement("div",{"data-agy-sidebar-divider":"1",className:__agyShort?"mt-1.5 mb-1 mx-2 h-px shrink-0 bg-border/50":"mt-2 mx-2 h-px shrink-0 bg-border/50"});'
        'l6("MOBILE_HOME_VIEW");return E.createElement("div",{"data-media-drop-scope":"",className:"w-full h-full flex flex-col min-h-0 bg-sidebar"},'
        '!__agyShort&&__agyNavEl,!__agyShort&&__agyDivEl,'
        'E.createElement("div",{ref:f,["data-sidebar-scroll-container"]:"true",className:"flex-1 min-h-0 overflow-y-auto flex flex-col relative pb-2"},'
        '__agyShort&&__agyNavEl,__agyShort&&__agyDivEl,'
        'E.createElement("div",{ref:g,className:"shrink-0 flex flex-col empty:hidden gap-2 pt-2 pb-2"},!a&&E.createElement(grd,{surface:"sidebar"}),E.createElement(ytd,{surface:"sidebar"})),'
        'E.createElement("div",{ref:h,className:"shrink-0"},E.createElement(W9c,null,E.createElement(qtd,{surface:"sidebar",scrollElementRef:f,scrollMargin:k})))),'
        'E.createElement("div",{"data-agy-sidebar-footer":"1",className:"shrink-0 border-t border-border/50 pb-[max(8px,env(safe-area-inset-bottom))]"},E.createElement(ztd,null)))'
    )
    content = _replace_once(content, dtd_body_target, dtd_body_repl, "Dtd responsive sidebar")
    if content is None:
        return None

    content = _replace_once(
        content,
        'var yxd=()=>{var a=Abc(),',
        'var yxd=()=>{var __agyYxdVp=__agyUseVpMeta(),a=Abc(),',
        "yxd vp hook",
    )
    if content is None:
        return None

    content = _replace_once(
        content,
        'sidebarWidth:X,\nisSidebarOpen:r?!1:n,onSidebarResize:U,minSidebarSize:256,maxSidebarSize:456,',
        'sidebarWidth:__agyYxdVp.deviceClass==="phone-landscape"?Math.min(X,212):X,\nisSidebarOpen:r?!1:n,onSidebarResize:U,minSidebarSize:__agyYxdVp.deviceClass==="phone-landscape"?180:256,maxSidebarSize:456,',
        "yxd compact landscape sidebar width",
    )
    if content is None:
        return None

    print("[web-patch] Successfully patched responsive 3-tier layout, sidebar Projects budget, and Settings header clearance")
    return content


def patch_main(file_path):
    if not os.path.isfile(file_path):
        print(f"[web-patch] file not found: {file_path}", file=sys.stderr)
        return False

    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    for step in (
        _patch_appearance,
        _patch_shared_native_brand_icon,
        _patch_native_visual_parity,
        _patch_public_appearance_contract,
        _patch_account_pro_badge,
        _patch_mobile_live_pager,
        _patch_orchestrator_and_plugins,
        _patch_local_orchestrator,
        _patch_settings_layout,
        _patch_ui_unify_and_sync,
        _patch_marketplace_github_and_disclaimer,
        _patch_avatar_persistence,
        _patch_native_text_selection,
        _patch_model_selector_and_permissions,
        _patch_context_and_quota_widgets,
        _patch_usage_analytics,
        _patch_m2_settings_ui,
        _patch_titlebar_app_icon_and_nav,
        _patch_account_switcher,
        _patch_app_brand_name,
        _patch_archived_shortcut,
        _patch_prompt_model_routing,
        _patch_backup_restore,
        _patch_pro_workbench,
        _patch_unscoped_project_lists,
        _patch_quota_numeric_details,
        _patch_notification_volume_control,
        _patch_quota_failover,
        _patch_responsive_layout,
    ):
        content = step(content)
        if content is None:
            return False

    with open(file_path, "w", encoding="utf-8") as f:
        f.write(content)

    return True


if __name__ == "__main__":
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "main.js")
    if not patch_main(path):
        sys.exit(1)
