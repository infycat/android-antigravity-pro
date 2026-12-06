package com.agy.net;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.ProxyInfo;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Proxy;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Resolves the active Android system HTTP proxy and VPN transport state, builds
 * consistent proxy snapshots, and injects or clears proxy environment variables
 * ({@code HTTP_PROXY}, {@code HTTPS_PROXY}, {@code NO_PROXY}) for both the JVM
 * HTTP client and the embedded {@code language_server} child process.
 */
public final class SystemProxyResolver {

    private static final String TAG = "SystemProxyResolver";
    private static final String BASE_NO_PROXY =
            "127.0.0.1,localhost,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16";
    private static final String BASE_JVM_NON_PROXY_HOSTS =
            "127.0.0.1|localhost|::1|10.*|172.16.*|192.168.*";

    private static volatile ProxySnapshot lastSnapshot = ProxySnapshot.direct(false, "uninitialized");

    private SystemProxyResolver() {
    }

    /** Immutable snapshot of the resolved network proxy & VPN configuration. */
    public static final class ProxySnapshot {
        public final String proxyHost;
        public final int proxyPort;
        public final String pacUrl;
        public final List<String> exclusionList;
        public final String httpProxyUrl;
        public final String noProxy;
        public final boolean vpnActive;
        public final String source;
        public final String fingerprint;
        public final long capturedAtMs;

        public ProxySnapshot(
                String proxyHost,
                int proxyPort,
                String pacUrl,
                List<String> exclusionList,
                String noProxy,
                boolean vpnActive,
                String source,
                long capturedAtMs) {
            this.proxyHost = proxyHost != null ? proxyHost.trim() : "";
            this.proxyPort = (this.proxyHost.isEmpty() || proxyPort <= 0 || proxyPort > 65535)
                    ? 0 : proxyPort;
            this.pacUrl = pacUrl != null ? pacUrl.trim() : "";
            this.exclusionList = exclusionList != null
                    ? Collections.unmodifiableList(new ArrayList<>(exclusionList))
                    : Collections.<String>emptyList();
            this.httpProxyUrl = (!this.proxyHost.isEmpty() && this.proxyPort > 0)
                    ? ("http://" + this.proxyHost + ":" + this.proxyPort) : "";
            this.noProxy = (noProxy != null && !noProxy.trim().isEmpty()) ? noProxy.trim() : BASE_NO_PROXY;
            this.vpnActive = vpnActive;
            this.source = source != null ? source : "direct";
            this.capturedAtMs = capturedAtMs;
            this.fingerprint = computeFingerprint(this.proxyHost, this.proxyPort, this.pacUrl,
                    this.vpnActive, this.source);
        }

        public static ProxySnapshot direct(boolean vpnActive, String source) {
            return new ProxySnapshot("", 0, "", Collections.<String>emptyList(),
                    BASE_NO_PROXY, vpnActive, source, System.currentTimeMillis());
        }

        public boolean hasExplicitProxy() {
            return !proxyHost.isEmpty() && proxyPort > 0;
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("proxyHost", proxyHost);
                obj.put("proxyPort", proxyPort);
                obj.put("pacUrl", pacUrl);
                obj.put("httpProxyUrl", httpProxyUrl);
                obj.put("noProxy", noProxy);
                obj.put("hasExplicitProxy", hasExplicitProxy());
                obj.put("vpnActive", vpnActive);
                obj.put("source", source);
                obj.put("fingerprint", fingerprint);
                obj.put("capturedAtMs", capturedAtMs);
                JSONArray excl = new JSONArray();
                for (String host : exclusionList) {
                    excl.put(host);
                }
                obj.put("exclusionList", excl);
            } catch (Exception ignored) {
            }
            return obj;
        }
    }

    /**
     * Resolves system proxy & VPN state from {@link ConnectivityManager} first,
     * falling back to JVM system properties and network interfaces.
     */
    public static ProxySnapshot resolve(Context context) {
        String cmHost = null;
        int cmPort = 0;
        String pacUrl = null;
        String[] exclusions = null;
        boolean vpnActive = false;

        if (context != null) {
            try {
                ConnectivityManager cm = (ConnectivityManager) context.getApplicationContext()
                        .getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm != null) {
                    ProxyInfo info = null;
                    if (Build.VERSION.SDK_INT >= 23) {
                        Network active = cm.getActiveNetwork();
                        if (active != null) {
                            NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                            if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
                                vpnActive = true;
                            }
                            LinkProperties lp = cm.getLinkProperties(active);
                            if (lp != null && lp.getHttpProxy() != null) {
                                info = lp.getHttpProxy();
                            }
                        }
                        if (!vpnActive) {
                            Network[] all = cm.getAllNetworks();
                            if (all != null) {
                                for (Network net : all) {
                                    NetworkCapabilities caps = net != null ? cm.getNetworkCapabilities(net) : null;
                                    if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
                                        vpnActive = true;
                                        break;
                                    }
                                }
                            }
                        }
                        if (info == null) {
                            info = cm.getDefaultProxy();
                        }
                    }
                    if (info != null) {
                        cmHost = info.getHost();
                        cmPort = info.getPort();
                        if (info.getPacFileUrl() != null) {
                            pacUrl = info.getPacFileUrl().toString();
                        }
                        exclusions = info.getExclusionList();
                    }
                }
            } catch (SecurityException se) {
                Log.w(TAG, "ACCESS_NETWORK_STATE missing while resolving proxy: " + se.getMessage());
            } catch (Throwable t) {
                Log.w(TAG, "ConnectivityManager proxy lookup failed: " + t.getMessage());
            }
        }

        if (!vpnActive) {
            vpnActive = detectVpnInterface();
        }

        ProxySnapshot snap = resolveFromInputs(
                cmHost,
                cmPort,
                pacUrl,
                exclusions,
                safeGetSysProp("http.proxyHost"),
                safeGetSysProp("http.proxyPort"),
                safeGetSysProp("https.proxyHost"),
                safeGetSysProp("https.proxyPort"),
                vpnActive);
        lastSnapshot = snap;
        return snap;
    }

    /** Refreshes the cached snapshot and updates JVM HTTP/HTTPS proxy system properties. */
    public static ProxySnapshot refreshAndApplyJvm(Context context) {
        ProxySnapshot snap = resolve(context);
        applyJvmProxyProperties(snap);
        return snap;
    }

    public static ProxySnapshot getCached() {
        return lastSnapshot;
    }

    /**
     * Pure-Java resolver entry point shared by Android runtime and host JVM unit tests.
     */
    public static ProxySnapshot resolveFromInputs(
            String cmHost,
            int cmPort,
            String pacUrl,
            String[] exclusions,
            String sysHttpHost,
            String sysHttpPort,
            String sysHttpsHost,
            String sysHttpsPort,
            boolean vpnActive) {
        String host = "";
        int port = 0;
        String source;

        String cleanCmHost = normalizeHost(cmHost);
        if (!cleanCmHost.isEmpty() && cmPort > 0 && cmPort <= 65535) {
            host = cleanCmHost;
            port = cmPort;
            source = "connectivity_manager";
        } else {
            String cleanHttpsHost = normalizeHost(sysHttpsHost);
            int parsedHttpsPort = parsePort(sysHttpsPort);
            String cleanHttpHost = normalizeHost(sysHttpHost);
            int parsedHttpPort = parsePort(sysHttpPort);
            if (!cleanHttpsHost.isEmpty() && parsedHttpsPort > 0) {
                host = cleanHttpsHost;
                port = parsedHttpsPort;
                source = "jvm_sysprop";
            } else if (!cleanHttpHost.isEmpty() && parsedHttpPort > 0) {
                host = cleanHttpHost;
                port = parsedHttpPort;
                source = "jvm_sysprop";
            } else if (vpnActive) {
                source = "vpn_tun";
            } else {
                source = "direct";
            }
        }

        List<String> cleanExclusions = new ArrayList<>();
        if (exclusions != null) {
            for (String item : exclusions) {
                if (item != null) {
                    String trimmed = item.trim();
                    if (!trimmed.isEmpty() && !cleanExclusions.contains(trimmed)) {
                        cleanExclusions.add(trimmed);
                    }
                }
            }
        }

        StringBuilder noProxyBuilder = new StringBuilder(BASE_NO_PROXY);
        for (String excl : cleanExclusions) {
            if (!containsToken(noProxyBuilder.toString(), excl)) {
                noProxyBuilder.append(',').append(excl);
            }
        }

        return new ProxySnapshot(
                host,
                port,
                pacUrl,
                cleanExclusions,
                noProxyBuilder.toString(),
                vpnActive,
                source,
                System.currentTimeMillis());
    }

    /**
     * Injects or clears {@code HTTP_PROXY}, {@code HTTPS_PROXY}, {@code ALL_PROXY}, and
     * {@code NO_PROXY} into the child process environment map ({@code language_server}).
     */
    public static void applyToProcessEnvironment(Map<String, String> env, ProxySnapshot snap) {
        if (env == null) {
            return;
        }
        ProxySnapshot s = snap != null ? snap : ProxySnapshot.direct(false, "direct");
        if (s.hasExplicitProxy()) {
            env.put("HTTP_PROXY", s.httpProxyUrl);
            env.put("HTTPS_PROXY", s.httpProxyUrl);
            env.put("http_proxy", s.httpProxyUrl);
            env.put("https_proxy", s.httpProxyUrl);
            env.put("ALL_PROXY", s.httpProxyUrl);
            env.put("all_proxy", s.httpProxyUrl);
        } else {
            env.remove("HTTP_PROXY");
            env.remove("HTTPS_PROXY");
            env.remove("http_proxy");
            env.remove("https_proxy");
            env.remove("ALL_PROXY");
            env.remove("all_proxy");
        }
        env.put("NO_PROXY", s.noProxy);
        env.put("no_proxy", s.noProxy);
    }

    /** Applies or clears JVM system properties so {@link java.net.HttpURLConnection} matches. */
    public static void applyJvmProxyProperties(ProxySnapshot snap) {
        ProxySnapshot s = snap != null ? snap : ProxySnapshot.direct(false, "direct");
        try {
            if (s.hasExplicitProxy()) {
                String p = String.valueOf(s.proxyPort);
                System.setProperty("http.proxyHost", s.proxyHost);
                System.setProperty("http.proxyPort", p);
                System.setProperty("https.proxyHost", s.proxyHost);
                System.setProperty("https.proxyPort", p);
                StringBuilder nonProxy = new StringBuilder(BASE_JVM_NON_PROXY_HOSTS);
                for (String ex : s.exclusionList) {
                    if (ex != null && !ex.trim().isEmpty()) {
                        nonProxy.append('|').append(ex.trim());
                    }
                }
                System.setProperty("http.nonProxyHosts", nonProxy.toString());
            } else {
                System.clearProperty("http.proxyHost");
                System.clearProperty("http.proxyPort");
                System.clearProperty("https.proxyHost");
                System.clearProperty("https.proxyPort");
                System.clearProperty("http.nonProxyHosts");
            }
        } catch (Throwable t) {
            Log.w(TAG, "failed applying JVM proxy properties: " + t.getMessage());
        }
    }

    public static Proxy toJavaProxy(ProxySnapshot snap) {
        if (snap != null && snap.hasExplicitProxy()) {
            return new Proxy(Proxy.Type.HTTP,
                    InetSocketAddress.createUnresolved(snap.proxyHost, snap.proxyPort));
        }
        return Proxy.NO_PROXY;
    }

    private static boolean detectVpnInterface() {
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface nif = ifaces.nextElement();
                if (nif == null || !nif.isUp()) {
                    continue;
                }
                String name = nif.getName();
                if (name == null) {
                    continue;
                }
                String low = name.toLowerCase(Locale.US);
                if (low.startsWith("tun") || low.startsWith("ppp")
                        || low.startsWith("wg") || low.startsWith("utun")
                        || low.startsWith("ipsec")) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    private static String computeFingerprint(
            String host, int port, String pacUrl, boolean vpn, String source) {
        return (host != null ? host : "") + ":" + port
                + "|pac=" + (pacUrl != null ? pacUrl : "")
                + "|vpn=" + vpn
                + "|src=" + (source != null ? source : "");
    }

    private static String normalizeHost(String raw) {
        if (raw == null) {
            return "";
        }
        String s = raw.trim();
        if (s.startsWith("http://")) {
            s = s.substring(7);
        } else if (s.startsWith("https://")) {
            s = s.substring(8);
        }
        int slash = s.indexOf('/');
        if (slash >= 0) {
            s = s.substring(0, slash);
        }
        return s.trim();
    }

    private static int parsePort(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return 0;
        }
        try {
            int p = Integer.parseInt(raw.trim());
            return (p > 0 && p <= 65535) ? p : 0;
        } catch (NumberFormatException ignored) {
            return 0;
        }
    }

    private static String safeGetSysProp(String key) {
        try {
            return System.getProperty(key);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static boolean containsToken(String csv, String token) {
        if (csv == null || token == null) {
            return false;
        }
        String[] parts = csv.split(",");
        for (String part : parts) {
            if (token.equalsIgnoreCase(part.trim())) {
                return true;
            }
        }
        return false;
    }
}
