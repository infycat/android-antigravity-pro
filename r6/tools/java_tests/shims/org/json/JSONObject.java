package org.json;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class JSONObject {
    public static final Object NULL = new Object() {
        @Override
        public boolean equals(Object o) {
            return o == this || o == null;
        }

        @Override
        public String toString() {
            return "null";
        }
    };

    private final Map<String, Object> map = new LinkedHashMap<>();

    public JSONObject() {
    }

    public JSONObject(String json) throws JSONException {
        if (json == null) {
            throw new JSONException("Null JSON string");
        }
        JsonParser parser = new JsonParser(json);
        Object parsed = parser.parseValue();
        parser.skipWhitespace();
        if (!parser.eof()) {
            throw new JSONException("Trailing characters in JSONObject");
        }
        if (!(parsed instanceof JSONObject)) {
            throw new JSONException("Expected JSONObject");
        }
        this.map.putAll(((JSONObject) parsed).map);
    }

    public Object remove(String key) {
        return key == null ? null : map.remove(key);
    }

    public boolean isNull(String key) {
        Object v = opt(key);
        return v == null || v == NULL;
    }

    public boolean has(String key) {
        return key != null && map.containsKey(key);
    }

    public Object opt(String key) {
        return key == null ? null : map.get(key);
    }

    public JSONObject put(String key, Object value) throws JSONException {
        if (key == null) {
            throw new JSONException("Null key");
        }
        if (value == null) {
            map.remove(key);
        } else {
            map.put(key, value);
        }
        return this;
    }

    public JSONObject put(String key, boolean value) throws JSONException {
        return put(key, Boolean.valueOf(value));
    }

    public JSONObject put(String key, int value) throws JSONException {
        return put(key, Integer.valueOf(value));
    }

    public JSONObject put(String key, long value) throws JSONException {
        return put(key, Long.valueOf(value));
    }

    public JSONObject put(String key, double value) throws JSONException {
        if (Double.isNaN(value) || Double.isInfinite(value)) {
            throw new JSONException("Forbidden numeric value: " + value);
        }
        return put(key, Double.valueOf(value));
    }

    public int length() {
        return map.size();
    }

    public String getString(String key) throws JSONException {
        Object v = map.get(key);
        if (v == null || v == NULL) {
            throw new JSONException("Missing string key: " + key);
        }
        return String.valueOf(v);
    }

    public String optString(String key) {
        return optString(key, "");
    }

    public String optString(String key, String fallback) {
        Object v = map.get(key);
        if (v == null || v == NULL) {
            return fallback;
        }
        return String.valueOf(v);
    }

    public boolean getBoolean(String key) throws JSONException {
        Object v = map.get(key);
        if (v instanceof Boolean) {
            return ((Boolean) v).booleanValue();
        }
        throw new JSONException("Not a boolean: " + key);
    }

    public boolean optBoolean(String key) {
        return optBoolean(key, false);
    }

    public boolean optBoolean(String key, boolean fallback) {
        Object v = map.get(key);
        return v instanceof Boolean ? ((Boolean) v).booleanValue() : fallback;
    }

    public int getInt(String key) throws JSONException {
        Object v = map.get(key);
        if (v instanceof Number) {
            return ((Number) v).intValue();
        }
        throw new JSONException("Not an int: " + key);
    }

    public int optInt(String key) {
        return optInt(key, 0);
    }

    public int optInt(String key, int fallback) {
        Object v = map.get(key);
        if (v instanceof Number) {
            return ((Number) v).intValue();
        }
        return fallback;
    }

    public long getLong(String key) throws JSONException {
        Object v = map.get(key);
        if (v instanceof Number) {
            return ((Number) v).longValue();
        }
        throw new JSONException("Not a long: " + key);
    }

    public long optLong(String key) {
        return optLong(key, 0L);
    }

    public long optLong(String key, long fallback) {
        Object v = map.get(key);
        if (v instanceof Number) {
            return ((Number) v).longValue();
        }
        return fallback;
    }

    public double getDouble(String key) throws JSONException {
        Object v = map.get(key);
        if (v instanceof Number) {
            return ((Number) v).doubleValue();
        }
        throw new JSONException("Not a double: " + key);
    }

    public double optDouble(String key) {
        return optDouble(key, Double.NaN);
    }

    public double optDouble(String key, double fallback) {
        Object v = map.get(key);
        if (v instanceof Number) {
            return ((Number) v).doubleValue();
        }
        return fallback;
    }

    public JSONObject getJSONObject(String key) throws JSONException {
        Object v = map.get(key);
        if (v instanceof JSONObject) {
            return (JSONObject) v;
        }
        throw new JSONException("Not a JSONObject: " + key);
    }

    public JSONObject optJSONObject(String key) {
        Object v = map.get(key);
        return v instanceof JSONObject ? (JSONObject) v : null;
    }

    public JSONArray getJSONArray(String key) throws JSONException {
        Object v = map.get(key);
        if (v instanceof JSONArray) {
            return (JSONArray) v;
        }
        throw new JSONException("Not a JSONArray: " + key);
    }

    public JSONArray optJSONArray(String key) {
        Object v = map.get(key);
        return v instanceof JSONArray ? (JSONArray) v : null;
    }

    public Iterator<String> keys() {
        return Collections.unmodifiableSet(map.keySet()).iterator();
    }

    public static String quote(String s) {
        if (s == null) {
            return "\"\"";
        }
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < ' ') {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
            }
        }
        sb.append('"');
        return sb.toString();
    }

    @Override
    public String toString() {
        return write(0, 0);
    }

    public String toString(int indentFactor) throws JSONException {
        return write(indentFactor, 0);
    }

    String write(int indentFactor, int indent) {
        StringBuilder sb = new StringBuilder();
        sb.append('{');
        boolean first = true;
        for (Map.Entry<String, Object> e : map.entrySet()) {
            if (!first) {
                sb.append(',');
            }
            first = false;
            if (indentFactor > 0) {
                sb.append('\n');
                appendIndent(sb, indent + indentFactor);
            }
            sb.append(quote(e.getKey())).append(':');
            if (indentFactor > 0) {
                sb.append(' ');
            }
            sb.append(valueToString(e.getValue(), indentFactor, indent + indentFactor));
        }
        if (!first && indentFactor > 0) {
            sb.append('\n');
            appendIndent(sb, indent);
        }
        sb.append('}');
        return sb.toString();
    }

    static String valueToString(Object v, int indentFactor, int indent) {
        if (v == null || v == NULL) {
            return "null";
        }
        if (v instanceof JSONObject) {
            return ((JSONObject) v).write(indentFactor, indent);
        }
        if (v instanceof JSONArray) {
            return ((JSONArray) v).write(indentFactor, indent);
        }
        if (v instanceof Number || v instanceof Boolean) {
            return v.toString();
        }
        return quote(String.valueOf(v));
    }

    static void appendIndent(StringBuilder sb, int count) {
        for (int i = 0; i < count; i++) {
            sb.append(' ');
        }
    }

    static final class JsonParser {
        private final String s;
        private int pos = 0;

        JsonParser(String s) {
            this.s = s;
        }

        boolean eof() {
            return pos >= s.length();
        }

        void skipWhitespace() {
            while (pos < s.length()) {
                char c = s.charAt(pos);
                if (c == ' ' || c == '\t' || c == '\n' || c == '\r') {
                    pos++;
                } else {
                    break;
                }
            }
        }

        Object parseValue() throws JSONException {
            skipWhitespace();
            if (eof()) {
                throw new JSONException("Unexpected end of JSON");
            }
            char c = s.charAt(pos);
            if (c == '{') {
                return parseObject();
            }
            if (c == '[') {
                return parseArray();
            }
            if (c == '"') {
                return parseString();
            }
            if (c == 't' && s.startsWith("true", pos)) {
                pos += 4;
                return Boolean.TRUE;
            }
            if (c == 'f' && s.startsWith("false", pos)) {
                pos += 5;
                return Boolean.FALSE;
            }
            if (c == 'n' && s.startsWith("null", pos)) {
                pos += 4;
                return NULL;
            }
            return parseNumber();
        }

        private JSONObject parseObject() throws JSONException {
            JSONObject obj = new JSONObject();
            pos++; // '{'
            skipWhitespace();
            if (!eof() && s.charAt(pos) == '}') {
                pos++;
                return obj;
            }
            while (true) {
                skipWhitespace();
                if (eof() || s.charAt(pos) != '"') {
                    throw new JSONException("Expected key at " + pos);
                }
                String key = parseString();
                skipWhitespace();
                if (eof() || s.charAt(pos) != ':') {
                    throw new JSONException("Expected ':' at " + pos);
                }
                pos++;
                Object val = parseValue();
                obj.put(key, val);
                skipWhitespace();
                if (eof()) {
                    throw new JSONException("Unterminated JSONObject");
                }
                char next = s.charAt(pos++);
                if (next == '}') {
                    return obj;
                }
                if (next != ',') {
                    throw new JSONException("Expected ',' or '}' at " + (pos - 1));
                }
            }
        }

        private JSONArray parseArray() throws JSONException {
            JSONArray arr = new JSONArray();
            pos++; // '['
            skipWhitespace();
            if (!eof() && s.charAt(pos) == ']') {
                pos++;
                return arr;
            }
            while (true) {
                arr.put(parseValue());
                skipWhitespace();
                if (eof()) {
                    throw new JSONException("Unterminated JSONArray");
                }
                char next = s.charAt(pos++);
                if (next == ']') {
                    return arr;
                }
                if (next != ',') {
                    throw new JSONException("Expected ',' or ']' at " + (pos - 1));
                }
            }
        }

        private String parseString() throws JSONException {
            pos++; // '"'
            StringBuilder sb = new StringBuilder();
            while (pos < s.length()) {
                char c = s.charAt(pos++);
                if (c == '"') {
                    return sb.toString();
                }
                if (c == '\\') {
                    if (eof()) {
                        throw new JSONException("Unterminated escape");
                    }
                    char esc = s.charAt(pos++);
                    switch (esc) {
                        case '"': sb.append('"'); break;
                        case '\\': sb.append('\\'); break;
                        case '/': sb.append('/'); break;
                        case 'b': sb.append('\b'); break;
                        case 'f': sb.append('\f'); break;
                        case 'n': sb.append('\n'); break;
                        case 'r': sb.append('\r'); break;
                        case 't': sb.append('\t'); break;
                        case 'u':
                            if (pos + 4 > s.length()) {
                                throw new JSONException("Bad unicode escape");
                            }
                            sb.append((char) Integer.parseInt(s.substring(pos, pos + 4), 16));
                            pos += 4;
                            break;
                        default:
                            throw new JSONException("Bad escape: \\" + esc);
                    }
                } else {
                    sb.append(c);
                }
            }
            throw new JSONException("Unterminated string");
        }

        private Number parseNumber() throws JSONException {
            int start = pos;
            while (pos < s.length()) {
                char c = s.charAt(pos);
                if ((c >= '0' && c <= '9') || c == '-' || c == '+' || c == '.' || c == 'e' || c == 'E') {
                    pos++;
                } else {
                    break;
                }
            }
            if (start == pos) {
                throw new JSONException("Unexpected token at " + pos);
            }
            String num = s.substring(start, pos);
            if (num.indexOf('.') >= 0 || num.indexOf('e') >= 0 || num.indexOf('E') >= 0) {
                return Double.valueOf(Double.parseDouble(num));
            }
            long l = Long.parseLong(num);
            if (l >= Integer.MIN_VALUE && l <= Integer.MAX_VALUE) {
                return Integer.valueOf((int) l);
            }
            return Long.valueOf(l);
        }
    }
}
