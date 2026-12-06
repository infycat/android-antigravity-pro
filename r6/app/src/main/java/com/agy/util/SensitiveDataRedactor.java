package com.agy.util;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Redacts credentials and query strings before URLs enter logs or exported reports. */
public final class SensitiveDataRedactor {

    private static final Pattern URL = Pattern.compile("(?i)(?:https?|wss?)://[^\\s\\\"'<>]+");
    private static final Pattern URL_AUTHORITY_FALLBACK = Pattern.compile(
            "(?i)^(https?|wss?)://(?:[^@/\\s]+@)?(\\[[^\\]]+\\]|[^:/?#\\s]+)(?::(\\d+))?");
    private static final Pattern RAW_STORED_TOKEN_JSON = Pattern.compile(
            "(?i)((?:\\\\?[\"'])?\\braw[_-]?stored[_-]?token[_-]?json\\b(?:\\\\?[\"'])?\\s*[:=]\\s*(?:\\\\?[\"'])?)"
                    + "(?:\\{[^\\r\\n]*?\\}|[^\"'\\\\\\s,;&}]+)");
    private static final Pattern SECRET_FIELD = Pattern.compile(
            "(?i)((?:\\\\?[\"'])?\\b(?:access[_-]?token|refresh[_-]?token|id[_-]?token|"
                    + "raw[_-]?stored[_-]?token[_-]?json|"
                    + "csrf[_-]?token|auth[_-]?token|oauth[_-]?token|client[_-]?secret|"
                    + "device[_-]?code|code[_-]?verifier|session[_-]?state|password|passwd|"
                    + "api[_-]?key|secret)\\b(?:\\\\?[\"'])?"
                    + "\\s*[:=]\\s*(?:\\\\?[\"'])?)([^\\\"'\\\\\\s,;&}]+)");
    private static final Pattern CLI_CSRF_FLAG = Pattern.compile(
            "(?i)(--csrf[_-]?token\\s+)([^\\s\\\"']+)");
    private static final Pattern SENSITIVE_HEADER = Pattern.compile(
            "(?i)((?:\\\\?[\"'])?\\b(?:authorization|cookie)\\b(?:\\\\?[\"'])?\\s*[:=]\\s*)[^,}\\r\\n]+");
    private static final Pattern BEARER = Pattern.compile(
            "(?i)(\\bBearer\\s+)(?!Bearer\\b)[A-Za-z0-9._~+/-]+=*");
    private static final Pattern GOOGLE_REFRESH_TOKEN = Pattern.compile(
            "1//[A-Za-z0-9._~+/-]{16,}");
    private static final Pattern GOOGLE_ACCESS_TOKEN = Pattern.compile(
            "ya29\\.[A-Za-z0-9._-]{16,}");
    private static final Pattern JWT_TOKEN = Pattern.compile(
            "eyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}");
    private static final Pattern SECRET_KEY_VALUE = Pattern.compile(
            "(?i)(?:\\\\?[\"'])?\\b(?:access[_-]?token|refresh[_-]?token|id[_-]?token|"
                    + "raw[_-]?stored[_-]?token[_-]?json|csrf[_-]?token|client[_-]?secret)\\b(?:\\\\?[\"'])?"
                    + "\\s*[:=]\\s*(?:\\\\?[\"'])?(?!null\\b|\"\"|''|false\\b|true\\b|\\s*[,}])([^\"'\\\\\\s,;&}]+)");

    private SensitiveDataRedactor() {
    }

    /** Returns only the scheme, host, and port; path, credentials, query and fragment are omitted. */
    public static String safeUrl(String value) {
        if (value == null || value.isEmpty()) {
            return "<url>";
        }
        try {
            URI uri = new URI(value);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme != null && host != null && !host.isEmpty()) {
                StringBuilder safe = new StringBuilder()
                        .append(scheme.toLowerCase(Locale.US)).append("://").append(host);
                int port = uri.getPort();
                if (port >= 0) {
                    safe.append(':').append(port);
                }
                return safe.append("/<redacted>").toString();
            }
        } catch (Exception ignored) {
            // Fall through to authority regex fallback if query/fragment has unescaped chars.
        }
        Matcher fallback = URL_AUTHORITY_FALLBACK.matcher(value);
        if (fallback.find()) {
            String scheme = fallback.group(1);
            String host = fallback.group(2);
            String port = fallback.group(3);
            if (scheme != null && host != null && !host.isEmpty()) {
                StringBuilder safe = new StringBuilder()
                        .append(scheme.toLowerCase(Locale.US)).append("://").append(host);
                if (port != null && !port.isEmpty()) {
                    safe.append(':').append(port);
                }
                return safe.append("/<redacted>").toString();
            }
        }
        return "<url>";
    }

    /** Redacts full URL paths and sensitive token fields embedded in arbitrary log text. */
    public static String redactLine(String line) {
        if (line == null || line.isEmpty()) {
            return line;
        }
        Matcher urls = URL.matcher(line);
        StringBuffer output = new StringBuffer();
        while (urls.find()) {
            urls.appendReplacement(output, Matcher.quoteReplacement(safeUrl(urls.group())));
        }
        urls.appendTail(output);
        String redacted = RAW_STORED_TOKEN_JSON.matcher(output.toString()).replaceAll("$1<redacted>");
        redacted = SECRET_FIELD.matcher(redacted).replaceAll("$1<redacted>");
        redacted = CLI_CSRF_FLAG.matcher(redacted).replaceAll("$1<redacted>");
        redacted = SENSITIVE_HEADER.matcher(redacted).replaceAll("$1<redacted>");
        redacted = BEARER.matcher(redacted).replaceAll("$1<redacted>");
        redacted = GOOGLE_REFRESH_TOKEN.matcher(redacted).replaceAll("<redacted>");
        redacted = GOOGLE_ACCESS_TOKEN.matcher(redacted).replaceAll("<redacted>");
        return JWT_TOKEN.matcher(redacted).replaceAll("<redacted>");
    }

    /** Returns true if text appears to contain unredacted OAuth/JWT/CSRF secret material. */
    public static boolean containsSecretMaterial(String text) {
        if (text == null || text.isEmpty()) {
            return false;
        }
        return GOOGLE_REFRESH_TOKEN.matcher(text).find()
                || GOOGLE_ACCESS_TOKEN.matcher(text).find()
                || JWT_TOKEN.matcher(text).find()
                || SECRET_KEY_VALUE.matcher(text).find()
                || BEARER.matcher(text).find();
    }

    /** Returns true if UTF-8 bytes appear to contain unredacted OAuth/JWT/CSRF secret material. */
    public static boolean containsSecretMaterial(byte[] bytes) {
        if (bytes == null || bytes.length == 0) {
            return false;
        }
        return containsSecretMaterial(new String(bytes, StandardCharsets.UTF_8));
    }
}
