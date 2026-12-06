package com.agy.oauth;

import android.content.Context;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;

/** Local persisted-token readiness only; never proves server authorization or expiry validity. */
public final class OAuthTokenStore {
    private static final int MAX_SCAN = 65536;
    private OAuthTokenStore() {}

    public static File tokenFile(Context context) {
        if (context == null) return null;
        return new File(new File(context.getFilesDir(), OAuthConstants.TOKEN_DIR), OAuthConstants.TOKEN_NAME);
    }

    /** Bounded full snapshot: placeholders, missing fields, partial writes and wrong types are not ready. */
    public static boolean hasToken(Context context) {
        File file = tokenFile(context);
        if (file == null || !file.isFile() || file.length() == 0 || file.length() > MAX_SCAN) return false;
        try (FileInputStream in = new FileInputStream(file)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) {
                if (out.size() + n > MAX_SCAN) return false;
                out.write(buf, 0, n);
            }
            return !isNullOrBlankToken(new String(out.toByteArray(), StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            // Never log parser exceptions or snapshot contents.
            return false;
        }
    }

    private static boolean isNullOrBlankToken(String text) {
        if (text == null) return true;
        String t = text.trim();
        if (!singleObject(t)) return true;
        try {
            JSONObject root = new JSONObject(t);
            JSONObject token = root.optJSONObject("token");
            if (token == null) return true;
            return !nonBlankString(token.opt("access_token")) && !nonBlankString(token.opt("refresh_token"));
        } catch (Exception ignored) {
            return true;
        }
    }

    private static boolean nonBlankString(Object value) {
        return value instanceof String && !((String) value).trim().isEmpty();
    }

    // Android JSONObject accepts trailing input; require the entire snapshot to be one object.
    private static boolean singleObject(String text) {
        if (text.length() < 2 || text.charAt(0) != '{') return false;
        int depth = 0;
        boolean quoted = false, escaped = false;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (quoted) {
                if (escaped) escaped = false;
                else if (c == '\\') escaped = true;
                else if (c == '"') quoted = false;
            } else if (c == '"') quoted = true;
            else if (c == '{') depth++;
            else if (c == '}' && --depth == 0) return i == text.length() - 1;
        }
        return false;
    }
}
