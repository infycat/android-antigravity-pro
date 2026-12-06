package com.agy.core;

import android.content.Context;
import android.util.Log;

import com.agy.util.CoreUrl;
import com.agy.util.ProcessUtils;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.Certificate;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLSession;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/** Staged HTTPS, certificate-pin, and read-only ConnectRPC probe of the embedded core origin. */
public final class CoreReadyProbe {

    private static final String TAG = "CoreReadyProbe";
    public static final long READY_TIMEOUT_MS = 60000;
    /** Re-probe gap while the core boots. */
    private static final long RETRY_SLEEP_MS = 60;
    private static final String READ_ONLY_RPC_PATH =
            "exa.language_server_pb.LanguageServerService/GetUserStatus";
    private static volatile byte[] expectedCertDigest;

    public enum ProbeStatus {
        CONN_REFUSED,
        TLS_PIN_MISMATCH,
        CERT_MISSING,
        HTTP_UNEXPECTED,
        RPC_UNAVAILABLE,
        READY
    }

    public static final class ProbeResult {
        public final ProbeStatus status;
        public final int httpCode;
        public final String errorCode;
        public final String detail;

        public ProbeResult(ProbeStatus status, int httpCode, String errorCode, String detail) {
            this.status = status;
            this.httpCode = httpCode;
            this.errorCode = errorCode;
            this.detail = detail;
        }

        public boolean isReady() {
            return status == ProbeStatus.READY;
        }

        public boolean isTerminal() {
            return status == ProbeStatus.TLS_PIN_MISMATCH || status == ProbeStatus.CERT_MISSING;
        }
    }

    private CoreReadyProbe() {
    }

    /** Fail closed: healing must not destroy terminal ownership or background work. */
    public static boolean isIdleForHealing(Context context) {
        try {
            return isIdleForHealing("https://127.0.0.1:" + CoreRuntimeState.httpsPort + "/",
                    CoreRuntimeState.csrfToken, expectedCertDigest(context));
        } catch (Exception error) { return false; }
    }

    public static boolean isIdleForHealing(String base, String csrf, byte[] pin) {
        try {
            URL target = new URL(base);
            if (!"https".equals(target.getProtocol()) || !"127.0.0.1".equals(target.getHost())) return false;
            SSLSocketFactory factory = buildPinnedSocketFactory(pin, new AtomicBoolean(false));
            for (String method : new String[] {"ListTerminals", "ListBackgroundTasks"}) {
                HttpsURLConnection conn = openPinnedConnection(new URL(
                        normalizeRootUrl(base) + "exa.language_server_pb.LanguageServerService/" + method), factory);
                try {
                    conn.setRequestMethod("POST"); conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/json");
                    if (csrf != null) conn.setRequestProperty("X-Codeium-Csrf-Token", csrf);
                    conn.setFixedLengthStreamingMode(2);
                    try (OutputStream out = conn.getOutputStream()) { out.write(new byte[] {123,125}); }
                    if (conn.getResponseCode() != 200) return false;
                    java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
                    try (InputStream in = conn.getInputStream()) {
                        byte[] buffer = new byte[1024]; int count;
                        while ((count = in.read(buffer)) != -1) {
                            if (bytes.size() + count > 65536) return false;
                            bytes.write(buffer, 0, count);
                        }
                    }
                    org.json.JSONObject value = new org.json.JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
                    java.util.Iterator<String> keys = value.keys();
                    while (keys.hasNext()) {
                        Object field = value.opt(keys.next());
                        if (!(field instanceof org.json.JSONArray) || ((org.json.JSONArray) field).length() != 0) return false;
                    }
                } finally { conn.disconnect(); }
            }
            return true;
        } catch (Exception error) { return false; }
    }

    public static boolean probeOnce(Context context, int port) {
        return probeDetailed(context, port).isReady();
    }

    public static ProbeResult probeDetailed(Context context, int port) {
        return probeDetailed(context, port, CoreRuntimeState.csrfToken);
    }

    public static ProbeResult probeDetailed(Context context, int port, String csrfToken) {
        if (context == null) {
            return new ProbeResult(ProbeStatus.CERT_MISSING, 0, "ERR_CERT_MISSING", "null context");
        }
        final byte[] expected;
        try {
            expected = expectedCertDigest(context);
        } catch (Exception e) {
            return new ProbeResult(ProbeStatus.CERT_MISSING, 0, "ERR_CERT_MISSING",
                    "cannot load bundled core cert: " + e.getMessage());
        }
        if (expected == null || expected.length != 32) {
            return new ProbeResult(ProbeStatus.CERT_MISSING, 0, "ERR_CERT_MISSING",
                    "bundled core certificate resource is missing");
        }
        return probeDetailed(CoreUrl.startUrl(port), csrfToken, expected, true);
    }

    /**
     * Pure-Java probe entry point for both Android runtime and host JVM tests.
     * Performs HTTPS root check + TLS SHA-256 leaf pin check + read-only GetUserStatus RPC check.
     * Never sends any generation requests (0 generation requests).
     */
    public static ProbeResult probeDetailed(
            String baseStartUrl, String csrfToken, byte[] expectedCertSha256, boolean sleepOnRetry) {
        if (expectedCertSha256 == null || expectedCertSha256.length != 32) {
            return new ProbeResult(ProbeStatus.CERT_MISSING, 0, "ERR_CERT_MISSING",
                    "missing 32-byte core cert SHA-256 pin");
        }
        String normalizedBase = normalizeRootUrl(baseStartUrl);
        AtomicBoolean pinMismatch = new AtomicBoolean(false);
        SSLSocketFactory pinnedFactory;
        try {
            pinnedFactory = buildPinnedSocketFactory(expectedCertSha256, pinMismatch);
        } catch (Exception e) {
            return new ProbeResult(ProbeStatus.CERT_MISSING, 0, "ERR_TLS_INIT",
                    "cannot build pinned SSL context: " + e.getMessage());
        }

        // Stage 1: HTTPS + TLS certificate pin probe.
        HttpsURLConnection rootConn = null;
        try {
            URL url = new URL(normalizedBase);
            rootConn = openPinnedConnection(url, pinnedFactory);
            rootConn.setRequestMethod("GET");
            rootConn.connect();

            int responseCode = rootConn.getResponseCode();
            if (responseCode < 100 || responseCode > 599) {
                if (sleepOnRetry) {
                    ProcessUtils.sleep(RETRY_SLEEP_MS);
                }
                return new ProbeResult(ProbeStatus.HTTP_UNEXPECTED, responseCode,
                        "ERR_HTTP_UNEXPECTED", "unexpected HTTPS status: " + responseCode);
            }
            Certificate[] chain = rootConn.getServerCertificates();
            if (chain.length == 0 || !(chain[0] instanceof X509Certificate)) {
                return new ProbeResult(ProbeStatus.TLS_PIN_MISMATCH, responseCode,
                        "ERR_TLS_PIN_MISMATCH", "empty or non-X509 server certificate chain");
            }
            byte[] actual = sha256(chain[0].getEncoded());
            if (!MessageDigest.isEqual(expectedCertSha256, actual)) {
                return new ProbeResult(ProbeStatus.TLS_PIN_MISMATCH, responseCode,
                        "ERR_TLS_PIN_MISMATCH", "server certificate pin mismatch");
            }
        } catch (SSLException sslEx) {
            if (pinMismatch.get()) {
                return new ProbeResult(ProbeStatus.TLS_PIN_MISMATCH, 0,
                        "ERR_TLS_PIN_MISMATCH", "server certificate pin mismatch");
            }
            if (sleepOnRetry) {
                ProcessUtils.sleep(RETRY_SLEEP_MS);
            }
            return new ProbeResult(ProbeStatus.CONN_REFUSED, 0,
                    "ERR_TLS_HANDSHAKE", "TLS handshake not ready: " + sslEx.getMessage());
        } catch (ConnectException | SocketTimeoutException connEx) {
            if (sleepOnRetry) {
                ProcessUtils.sleep(RETRY_SLEEP_MS);
            }
            return new ProbeResult(ProbeStatus.CONN_REFUSED, 0,
                    "ERR_CONN_REFUSED", connEx.getMessage());
        } catch (Exception e) {
            if (pinMismatch.get()) {
                return new ProbeResult(ProbeStatus.TLS_PIN_MISMATCH, 0,
                        "ERR_TLS_PIN_MISMATCH", "server certificate pin mismatch");
            }
            if (sleepOnRetry) {
                ProcessUtils.sleep(RETRY_SLEEP_MS);
            }
            return new ProbeResult(ProbeStatus.CONN_REFUSED, 0,
                    "ERR_HTTPS_PROBE", e.getMessage());
        } finally {
            if (rootConn != null) {
                rootConn.disconnect();
            }
        }

        // Stage 2: lightweight read-only ConnectRPC health/metadata probe (0 generation requests).
        HttpsURLConnection rpcConn = null;
        try {
            URL rpcUrl = new URL(normalizedBase + READ_ONLY_RPC_PATH);
            rpcConn = openPinnedConnection(rpcUrl, pinnedFactory);
            rpcConn.setRequestMethod("POST");
            rpcConn.setDoOutput(true);
            rpcConn.setRequestProperty("Content-Type", "application/json");
            if (csrfToken != null && !csrfToken.isEmpty()) {
                rpcConn.setRequestProperty("x-codeium-csrf-token", csrfToken);
            }
            byte[] body = "{}".getBytes(StandardCharsets.UTF_8);
            rpcConn.setFixedLengthStreamingMode(body.length);
            try (OutputStream out = rpcConn.getOutputStream()) {
                out.write(body);
            }
            int rpcCode = rpcConn.getResponseCode();
            String contentType = rpcConn.getContentType();
            boolean jsonType = contentType != null
                    && contentType.toLowerCase(Locale.US).contains("json");
            boolean rpcAlive = rpcCode == 200
                    || (rpcCode >= 400 && rpcCode < 500 && rpcCode != 404 && rpcCode != 405)
                    || (rpcCode == 500 && jsonType);
            if (!rpcAlive) {
                if (sleepOnRetry) {
                    ProcessUtils.sleep(RETRY_SLEEP_MS);
                }
                return new ProbeResult(ProbeStatus.RPC_UNAVAILABLE, rpcCode,
                        "ERR_RPC_UNAVAILABLE", "read-only RPC probe returned HTTP " + rpcCode);
            }
            return new ProbeResult(ProbeStatus.READY, rpcCode, "OK", "HTTPS + read-only RPC ready");
        } catch (SSLException sslEx) {
            if (pinMismatch.get()) {
                return new ProbeResult(ProbeStatus.TLS_PIN_MISMATCH, 0,
                        "ERR_TLS_PIN_MISMATCH", "server certificate pin mismatch on RPC");
            }
            if (sleepOnRetry) {
                ProcessUtils.sleep(RETRY_SLEEP_MS);
            }
            return new ProbeResult(ProbeStatus.RPC_UNAVAILABLE, 0,
                    "ERR_RPC_TLS", sslEx.getMessage());
        } catch (ConnectException | SocketTimeoutException connEx) {
            if (sleepOnRetry) {
                ProcessUtils.sleep(RETRY_SLEEP_MS);
            }
            return new ProbeResult(ProbeStatus.CONN_REFUSED, 0,
                    "ERR_CONN_REFUSED", connEx.getMessage());
        } catch (Exception e) {
            if (sleepOnRetry) {
                ProcessUtils.sleep(RETRY_SLEEP_MS);
            }
            return new ProbeResult(ProbeStatus.RPC_UNAVAILABLE, 0,
                    "ERR_RPC_UNAVAILABLE", e.getMessage());
        } finally {
            if (rpcConn != null) {
                rpcConn.disconnect();
            }
        }
    }

    private static String normalizeRootUrl(String baseStartUrl) {
        if (baseStartUrl == null || baseStartUrl.isEmpty()) {
            return "https://127.0.0.1:" + com.agy.BuildConfig.PORT + "/";
        }
        return baseStartUrl.endsWith("/") ? baseStartUrl : (baseStartUrl + "/");
    }

    private static HttpsURLConnection openPinnedConnection(URL url, SSLSocketFactory factory)
            throws Exception {
        HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
        connection.setSSLSocketFactory(factory);
        connection.setHostnameVerifier(new HostnameVerifier() {
            @Override
            public boolean verify(String hostname, SSLSession session) {
                return "127.0.0.1".equals(hostname) || "localhost".equalsIgnoreCase(hostname);
            }
        });
        connection.setConnectTimeout(800);
        connection.setReadTimeout(800);
        connection.setUseCaches(false);
        connection.setInstanceFollowRedirects(false);
        return connection;
    }

    private static SSLSocketFactory buildPinnedSocketFactory(
            final byte[] expectedPin, final AtomicBoolean pinMismatch) throws Exception {
        TrustManager[] tms = new TrustManager[] {
                new X509TrustManager() {
                    @Override
                    public void checkClientTrusted(X509Certificate[] chain, String authType) {
                    }

                    @Override
                    public void checkServerTrusted(X509Certificate[] chain, String authType)
                            throws CertificateException {
                        if (chain == null || chain.length == 0) {
                            pinMismatch.set(true);
                            throw new CertificateException("empty certificate chain");
                        }
                        try {
                            byte[] actual = sha256(chain[0].getEncoded());
                            if (!MessageDigest.isEqual(expectedPin, actual)) {
                                pinMismatch.set(true);
                                throw new CertificateException("TLS certificate pin mismatch");
                            }
                        } catch (CertificateException ce) {
                            throw ce;
                        } catch (Exception e) {
                            pinMismatch.set(true);
                            throw new CertificateException("TLS pin verification failed", e);
                        }
                    }

                    @Override
                    public X509Certificate[] getAcceptedIssuers() {
                        return new X509Certificate[0];
                    }
                }
        };
        SSLContext sc = SSLContext.getInstance("TLS");
        sc.init(null, tms, null);
        return sc.getSocketFactory();
    }

    private static byte[] expectedCertDigest(Context context) throws Exception {
        byte[] cached = expectedCertDigest;
        if (cached != null) {
            return cached;
        }
        synchronized (CoreReadyProbe.class) {
            cached = expectedCertDigest;
            if (cached != null) {
                return cached;
            }
            int resourceId = context.getResources().getIdentifier(
                    "agy_core_cert", "raw", context.getPackageName());
            if (resourceId == 0) {
                Log.e(TAG, "bundled core certificate resource is missing");
                return null;
            }
            try (InputStream input = context.getResources().openRawResource(resourceId)) {
                Certificate certificate = CertificateFactory.getInstance("X.509")
                        .generateCertificate(input);
                if (!(certificate instanceof X509Certificate)) {
                    return null;
                }
                cached = sha256(certificate.getEncoded());
                expectedCertDigest = cached;
                return cached;
            }
        }
    }

    private static byte[] sha256(byte[] input) throws Exception {
        return MessageDigest.getInstance("SHA-256").digest(input);
    }
}
