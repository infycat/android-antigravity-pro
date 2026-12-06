package com.agy.gateway;
import android.app.Activity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
/** Authenticated, fixed read-only UI diagnostics. No script supplied by callers and no CDP. */
public final class GatewayUiSnapshot {
 private GatewayUiSnapshot() {}
 private static WebView find(View v) {
  if(v instanceof WebView)return (WebView)v;
  if(v instanceof ViewGroup){ViewGroup g=(ViewGroup)v;for(int i=0;i<g.getChildCount();i++){WebView w=find(g.getChildAt(i));if(w!=null)return w;}}
  return null;
 }
 public static JSONObject capture() {
  final AtomicReference<JSONObject> result=new AtomicReference<>();final CountDownLatch done=new CountDownLatch(1);
  Activity a=com.agy.ui.MainActivity.activeActivity;
  if(a==null)return error("NO_ACTIVE_ACTIVITY");
  if(!((com.agy.ui.MainActivity)a).isUiPainted())return error("UI_NOT_PAINTED");
  a.runOnUiThread(()->{
   WebView w=((com.agy.ui.MainActivity)a).getDiagnosticWebView();if(w==null){result.set(error("NO_WEBVIEW"));done.countDown();return;}
   String script="(function(){var visible=function(e){return e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';};var name=function(e){var ids=(e.getAttribute('aria-labelledby')||'').split(/\\s+/);return e.getAttribute('aria-label')||ids.map(function(id){var n=document.getElementById(id);return n?n.textContent:'';}).join(' ').trim()||e.textContent.trim();};var switches=Array.from(document.querySelectorAll('[role=switch]')).filter(visible);return JSON.stringify({ok:true,port:location.port,width:innerWidth,height:innerHeight,loginVisible:document.body.innerText.indexOf('Continue with Google')>=0||document.body.innerText.indexOf('Google 帳戶')>=0,unnamedSwitches:switches.filter(function(e){return !name(e);}).length,visibleSwitches:switches.length,background:getComputedStyle(document.body).backgroundColor,readyState:document.readyState});})()";
   w.evaluateJavascript(script,value->{try{String json=new JSONArray("["+value+"]").getString(0);result.set(new JSONObject(json));}catch(Exception e){result.set(error("INVALID_UI_SNAPSHOT"));}finally{done.countDown();}});
  });
  try{if(!done.await(5,TimeUnit.SECONDS))return error("UI_SNAPSHOT_TIMEOUT");}catch(InterruptedException e){Thread.currentThread().interrupt();return error("INTERRUPTED");}
  return result.get()!=null?result.get():error("EMPTY_UI_SNAPSHOT");
 }
 private static JSONObject error(String code){JSONObject o=new JSONObject();try{o.put("ok",false);o.put("error",code);}catch(Exception ignored){}return o;}
}
