package com.agy.accounts;

import android.util.Log;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Ephemeral loopback HTTP server bound on {@code 127.0.0.1:0} for capturing
 * Google OAuth redirects ({@code http://localhost:<port>/oauth-callback})
 * without disturbing the running language_server session.
 */
public final class AccountOAuthServer {

    private static final String TAG = "AccountOAuthServer";
    private static final String CALLBACK_PATH = "/oauth-callback";
    private static final long FLOW_TTL_MS = 10L * 60L * 1000L;

    public interface CallbackListener {
        void onOAuthCodeReceived(String code, String redirectUri, String clientKey, boolean switchAfter);
        void onOAuthCallbackError(String errorMessage);
    }

    public static final class PreparedFlow {
        public final int port;
        public final String redirectUri;
        public final String state;
        public final String clientKey;
        public volatile boolean switchAfter;
        public final String authUrl;
        final long createdAt;

        PreparedFlow(int port, String redirectUri, String state,
                     String clientKey, boolean switchAfter, String authUrl) {
            this.port = port;
            this.redirectUri = redirectUri;
            this.state = state;
            this.clientKey = clientKey;
            this.switchAfter = switchAfter;
            this.authUrl = authUrl;
            this.createdAt = System.currentTimeMillis();
        }
    }

    public static final class ParsedManualInput {
        public final String code;
        public final String state;

        ParsedManualInput(String code, String state) {
            this.code = code;
            this.state = state;
        }
    }

    private final GoogleOAuthClient oauthClient;
    private final Object lock = new Object();

    private ServerSocket serverSocket;
    private PreparedFlow activeFlow;
    private volatile boolean activeCancelled = false;

    public AccountOAuthServer(GoogleOAuthClient oauthClient) {
        this.oauthClient = oauthClient;
    }

    /**
     * Ensures a loopback server is listening and returns the prepared OAuth
     * flow metadata. Reuses an existing live flow if {@code clientKey} matches.
     */
    public PreparedFlow prepare(String rawClientKey, boolean switchAfter, final CallbackListener listener)
            throws IOException {
        final String clientKey = GoogleOAuthClient.normalizeClientKey(rawClientKey);
        synchronized (lock) {
            if (activeFlow != null && serverSocket != null && !serverSocket.isClosed()
                    && !activeCancelled
                    && clientKey.equals(activeFlow.clientKey)
                    && (System.currentTimeMillis() - activeFlow.createdAt) < (FLOW_TTL_MS - 30000L)) {
                activeFlow.switchAfter = switchAfter;
                return activeFlow;
            }
            closeActiveLocked();

            final ServerSocket sock = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
            sock.setSoTimeout(3000);
            int port = sock.getLocalPort();
            String redirectUri = "http://localhost:" + port + CALLBACK_PATH;
            String state = UUID.randomUUID().toString();
            String authUrl = oauthClient.buildAuthUrl(redirectUri, state, clientKey);

            final PreparedFlow flow = new PreparedFlow(port, redirectUri, state, clientKey, switchAfter, authUrl);
            this.serverSocket = sock;
            this.activeFlow = flow;
            this.activeCancelled = false;

            Thread acceptor = new Thread(new Runnable() {
                @Override
                public void run() {
                    runAcceptLoop(sock, flow, listener);
                }
            }, "AgyAccountOAuthServer-" + port);
            acceptor.setDaemon(true);
            acceptor.start();

            Log.i(TAG, "loopback OAuth server listening on 127.0.0.1:" + port + " client=" + clientKey);
            return flow;
        }
    }

    public PreparedFlow getActiveFlow() {
        synchronized (lock) {
            return activeFlow;
        }
    }

    public void cancel() {
        synchronized (lock) {
            closeActiveLocked();
        }
    }

    private void closeActiveLocked() {
        activeCancelled = true;
        activeFlow = null;
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (Exception ignored) {
            }
            serverSocket = null;
        }
    }

    private void runAcceptLoop(ServerSocket sock, PreparedFlow flow, CallbackListener listener) {
        long deadline = flow.createdAt + FLOW_TTL_MS;
        try {
            while (!sock.isClosed() && System.currentTimeMillis() < deadline) {
                Socket client;
                try {
                    client = sock.accept();
                } catch (SocketTimeoutException timeout) {
                    continue;
                } catch (IOException io) {
                    break;
                }
                boolean handled = handleClient(client, flow, listener);
                if (handled) {
                    break;
                }
            }
        } finally {
            synchronized (lock) {
                if (this.serverSocket == sock) {
                    closeActiveLocked();
                } else {
                    try {
                        sock.close();
                    } catch (Exception ignored) {
                    }
                }
            }
        }
    }

    private boolean handleClient(Socket client, final PreparedFlow flow, final CallbackListener listener) {
        try (Socket s = client) {
            s.setSoTimeout(5000);
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) {
                return false;
            }
            // Drain HTTP headers
            String headerLine;
            while ((headerLine = reader.readLine()) != null && !headerLine.isEmpty()) {
                // ignore headers
            }

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                writeHttpResponse(s, "400 Bad Request", "text/plain; charset=UTF-8", "Bad Request");
                return false;
            }
            String target = parts[1];
            int qIdx = target.indexOf('?');
            String path = qIdx >= 0 ? target.substring(0, qIdx) : target;
            String query = qIdx >= 0 ? target.substring(qIdx + 1) : "";

            if ("/favicon.ico".equals(path)) {
                writeHttpResponse(s, "204 No Content", "text/plain", "");
                return false;
            }
            if (!CALLBACK_PATH.equals(path) && !"/auth/callback".equals(path)) {
                writeHttpResponse(s, "404 Not Found", "text/plain; charset=UTF-8", "Not Found");
                return false;
            }

            Map<String, String> params = parseQueryString(query);
            String oauthError = params.get("error");
            if (oauthError != null && !oauthError.isEmpty()) {
                String desc = params.get("error_description");
                final String errMsg = desc != null && !desc.isEmpty()
                        ? (oauthError + ": " + desc) : oauthError;
                writeHttpResponse(s, "200 OK", "text/html; charset=UTF-8",
                        buildHtmlPage(false, "Sign-in cancelled or denied", errMsg));
                if (listener != null) {
                    dispatchAsync(new Runnable() {
                        @Override
                        public void run() {
                            listener.onOAuthCallbackError(errMsg);
                        }
                    });
                }
                return true;
            }

            String returnedState = params.get("state");
            if (returnedState == null || !flow.state.equals(returnedState)) {
                writeHttpResponse(s, "400 Bad Request", "text/html; charset=UTF-8",
                        buildHtmlPage(false, "Security check failed",
                                "Invalid or expired OAuth state parameter. Please retry from Antigravity Pro."));
                return false;
            }

            final String code = params.get("code");
            if (code == null || code.trim().isEmpty()) {
                writeHttpResponse(s, "400 Bad Request", "text/html; charset=UTF-8",
                        buildHtmlPage(false, "Missing authorization code",
                                "Google did not return an authorization code. Please retry from Antigravity Pro."));
                return false;
            }

            // Reply immediately so the Custom Tab / browser can close cleanly
            writeHttpResponse(s, "200 OK", "text/html; charset=UTF-8",
                    buildHtmlPage(true, "Sign-in successful!",
                            "Returning to Antigravity Pro... You can close this tab if it does not close automatically."));

            final boolean switchAfter = flow.switchAfter;
            if (listener != null) {
                dispatchAsync(new Runnable() {
                    @Override
                    public void run() {
                        listener.onOAuthCodeReceived(code.trim(), flow.redirectUri, flow.clientKey, switchAfter);
                    }
                });
            }
            return true;
        } catch (Exception e) {
            Log.w(TAG, com.agy.oauth.CoreAuthFilePolicy.failureMessage(
                    com.agy.oauth.CoreAuthFilePolicy.Failure.OAUTH_CALLBACK));
            return false;
        }
    }

    private static void dispatchAsync(Runnable r) {
        Thread t = new Thread(r, "AgyAccountOAuthComplete");
        t.setDaemon(true);
        t.start();
    }

    private static void writeHttpResponse(Socket socket, String status, String contentType, String body) {
        try {
            byte[] bodyBytes = body.getBytes(StandardCharsets.UTF_8);
            String headers = "HTTP/1.1 " + status + "\r\n"
                    + "Content-Type: " + contentType + "\r\n"
                    + "Content-Length: " + bodyBytes.length + "\r\n"
                    + "Cache-Control: no-store\r\n"
                    + "Connection: close\r\n\r\n";
            OutputStream out = socket.getOutputStream();
            out.write(headers.getBytes(StandardCharsets.UTF_8));
            out.write(bodyBytes);
            out.flush();
        } catch (Exception ignored) {
        }
    }

    private static String buildHtmlPage(boolean success, String title, String subtitle) {
        String accent = success ? "#22c55e" : "#ef4444";
        String icon = success ? "&#10003;" : "&#10007;";
        String closeScript = success
                ? "<script>setTimeout(function(){try{window.close();}catch(e){}},600);</script>"
                : "";
        return "<!doctype html><html><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<title>" + escapeHtml(title) + "</title>"
                + "<style>"
                + "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;"
                + "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;"
                + "background:#0f1115;color:#f3f4f6;padding:24px;box-sizing:border-box;}"
                + ".card{max-width:400px;width:100%;background:#181b22;border:1px solid #2b303b;"
                + "border-radius:16px;padding:28px 24px;text-align:center;box-shadow:0 12px 32px rgba(0,0,0,.35);}"
                + ".badge{width:52px;height:52px;border-radius:50%;margin:0 auto 16px;display:flex;"
                + "align-items:center;justify-content:center;font-size:26px;font-weight:700;"
                + "background:" + accent + "22;color:" + accent + ";border:1px solid " + accent + "66;}"
                + "h1{margin:0 0 10px;font-size:20px;font-weight:600;}"
                + "p{margin:0;font-size:14px;line-height:1.5;color:#9ca3af;}"
                + "</style></head><body><div class=\"card\">"
                + "<div class=\"badge\">" + icon + "</div>"
                + "<h1>" + escapeHtml(title) + "</h1>"
                + "<p>" + escapeHtml(subtitle) + "</p>"
                + "</div>" + closeScript + "</body></html>";
    }

    private static String escapeHtml(String text) {
        if (text == null) return "";
        return text.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;");
    }

    /**
     * Parses manual OAuth rescue input: full callback URL, schemeless URL,
     * query string, or raw/URL-encoded authorization code.
     */
    public static ParsedManualInput parseManualInput(String rawInput) {
        if (rawInput == null) {
            return null;
        }
        String trimmed = rawInput.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        // Strip accidental surrounding quotes
        if ((trimmed.startsWith("\"") && trimmed.endsWith("\""))
                || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
            trimmed = trimmed.substring(1, trimmed.length() - 1).trim();
        }
        if (trimmed.isEmpty()) {
            return null;
        }

        // Remove URL fragment if any
        int hashIdx = trimmed.indexOf('#');
        if (hashIdx >= 0) {
            trimmed = trimmed.substring(0, hashIdx).trim();
        }

        String query = null;
        int qIdx = trimmed.indexOf('?');
        if (qIdx >= 0) {
            query = trimmed.substring(qIdx + 1);
        } else if (trimmed.contains("code=")) {
            query = trimmed;
        }

        if (query != null) {
            Map<String, String> params = parseQueryString(query);
            String code = params.get("code");
            String state = params.get("state");
            if (code != null && !code.trim().isEmpty()) {
                return new ParsedManualInput(code.trim(), state);
            }
            return null;
        }

        // Raw or URL-encoded code
        String decoded = urlDecode(trimmed);
        if (decoded == null || decoded.trim().isEmpty()) {
            return null;
        }
        return new ParsedManualInput(decoded.trim(), null);
    }

    public static Map<String, String> parseQueryString(String query) {
        Map<String, String> map = new HashMap<String, String>();
        if (query == null || query.isEmpty()) {
            return map;
        }
        String[] pairs = query.split("&");
        for (String pair : pairs) {
            if (pair == null || pair.isEmpty()) {
                continue;
            }
            int eq = pair.indexOf('=');
            String key;
            String val;
            if (eq >= 0) {
                key = urlDecode(pair.substring(0, eq));
                val = urlDecode(pair.substring(eq + 1));
            } else {
                key = urlDecode(pair);
                val = "";
            }
            if (key != null && !key.isEmpty()) {
                map.put(key, val != null ? val : "");
            }
        }
        return map;
    }

    private static String urlDecode(String s) {
        try {
            return URLDecoder.decode(s, "UTF-8");
        } catch (Exception e) {
            return s;
        }
    }
}
