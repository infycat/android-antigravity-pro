package android.util;

import java.nio.charset.StandardCharsets;

public final class Base64 {
    public static final int DEFAULT = 0;
    public static final int NO_PADDING = 1;
    public static final int NO_WRAP = 2;
    public static final int CRLF = 4;
    public static final int URL_SAFE = 8;
    public static final int NO_CLOSE = 16;

    private Base64() {
    }

    public static String encodeToString(byte[] input, int flags) {
        if (input == null) {
            return null;
        }
        java.util.Base64.Encoder encoder;
        if ((flags & URL_SAFE) != 0) {
            encoder = java.util.Base64.getUrlEncoder();
        } else if ((flags & NO_WRAP) != 0) {
            encoder = java.util.Base64.getEncoder();
        } else {
            byte[] sep = (flags & CRLF) != 0
                    ? "\r\n".getBytes(StandardCharsets.US_ASCII)
                    : "\n".getBytes(StandardCharsets.US_ASCII);
            encoder = java.util.Base64.getMimeEncoder(76, sep);
        }
        if ((flags & NO_PADDING) != 0) {
            encoder = encoder.withoutPadding();
        }
        return encoder.encodeToString(input);
    }

    public static byte[] encode(byte[] input, int flags) {
        String s = encodeToString(input, flags);
        return s == null ? null : s.getBytes(StandardCharsets.US_ASCII);
    }

    public static byte[] decode(String str, int flags) {
        if (str == null) {
            throw new IllegalArgumentException("null base64 string");
        }
        if ((flags & URL_SAFE) != 0) {
            return java.util.Base64.getUrlDecoder().decode(str);
        }
        return java.util.Base64.getMimeDecoder().decode(str);
    }

    public static byte[] decode(byte[] input, int flags) {
        if (input == null) {
            throw new IllegalArgumentException("null base64 bytes");
        }
        return decode(new String(input, StandardCharsets.US_ASCII), flags);
    }
}
