package org.json;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

public class JSONArray {
    private final List<Object> list = new ArrayList<>();

    public JSONArray() {
    }

    public JSONArray(Collection<?> copyFrom) {
        if (copyFrom != null) {
            list.addAll(copyFrom);
        }
    }

    public JSONArray(String json) throws JSONException {
        if (json == null) {
            throw new JSONException("Null JSONArray");
        }
        JSONObject.JsonParser parser = new JSONObject.JsonParser(json);
        Object parsed = parser.parseValue();
        parser.skipWhitespace();
        if (!parser.eof() || !(parsed instanceof JSONArray)) {
            throw new JSONException("Expected JSONArray");
        }
        this.list.addAll(((JSONArray) parsed).list);
    }

    public int length() {
        return list.size();
    }

    public JSONArray put(Object value) {
        list.add(value);
        return this;
    }

    public JSONArray put(boolean value) {
        list.add(Boolean.valueOf(value));
        return this;
    }

    public JSONArray put(int value) {
        list.add(Integer.valueOf(value));
        return this;
    }

    public JSONArray put(long value) {
        list.add(Long.valueOf(value));
        return this;
    }

    public JSONArray put(double value) throws JSONException {
        if (Double.isNaN(value) || Double.isInfinite(value)) {
            throw new JSONException("Forbidden numeric value: " + value);
        }
        list.add(Double.valueOf(value));
        return this;
    }

    public JSONArray put(int index, Object value) throws JSONException {
        if (index < 0) {
            throw new JSONException("Negative index: " + index);
        }
        while (list.size() <= index) {
            list.add(JSONObject.NULL);
        }
        list.set(index, value);
        return this;
    }

    public int getInt(int index) throws JSONException {
        Object o = get(index);
        if (o instanceof Number) return ((Number) o).intValue();
        throw new JSONException("Not an int at " + index);
    }

    public int optInt(int index) {
        return optInt(index, 0);
    }

    public int optInt(int index, int fallback) {
        Object o = opt(index);
        return o instanceof Number ? ((Number) o).intValue() : fallback;
    }

    public long getLong(int index) throws JSONException {
        Object o = get(index);
        if (o instanceof Number) return ((Number) o).longValue();
        throw new JSONException("Not a long at " + index);
    }

    public long optLong(int index) {
        return optLong(index, 0L);
    }

    public long optLong(int index, long fallback) {
        Object o = opt(index);
        return o instanceof Number ? ((Number) o).longValue() : fallback;
    }

    public double getDouble(int index) throws JSONException {
        Object o = get(index);
        if (o instanceof Number) return ((Number) o).doubleValue();
        throw new JSONException("Not a double at " + index);
    }

    public double optDouble(int index) {
        return optDouble(index, Double.NaN);
    }

    public double optDouble(int index, double fallback) {
        Object o = opt(index);
        return o instanceof Number ? ((Number) o).doubleValue() : fallback;
    }

    public boolean getBoolean(int index) throws JSONException {
        Object o = get(index);
        if (o instanceof Boolean) return ((Boolean) o).booleanValue();
        throw new JSONException("Not a boolean at " + index);
    }

    public boolean optBoolean(int index) {
        return optBoolean(index, false);
    }

    public boolean optBoolean(int index, boolean fallback) {
        Object o = opt(index);
        return o instanceof Boolean ? ((Boolean) o).booleanValue() : fallback;
    }

    public Object get(int index) throws JSONException {
        if (index < 0 || index >= list.size()) {
            throw new JSONException("Index out of bounds: " + index);
        }
        return list.get(index);
    }

    public Object opt(int index) {
        if (index < 0 || index >= list.size()) {
            return null;
        }
        return list.get(index);
    }

    public String getString(int index) throws JSONException {
        return String.valueOf(get(index));
    }

    public String optString(int index) {
        return optString(index, "");
    }

    public String optString(int index, String fallback) {
        Object o = opt(index);
        if (o == null || o == JSONObject.NULL) {
            return fallback;
        }
        return String.valueOf(o);
    }

    public JSONObject getJSONObject(int index) throws JSONException {
        Object o = get(index);
        if (o instanceof JSONObject) {
            return (JSONObject) o;
        }
        throw new JSONException("Not a JSONObject at " + index);
    }

    public JSONObject optJSONObject(int index) {
        if (index < 0 || index >= list.size()) {
            return null;
        }
        Object o = list.get(index);
        return o instanceof JSONObject ? (JSONObject) o : null;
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
        sb.append('[');
        for (int i = 0; i < list.size(); i++) {
            if (i > 0) {
                sb.append(',');
            }
            if (indentFactor > 0) {
                sb.append('\n');
                JSONObject.appendIndent(sb, indent + indentFactor);
            }
            sb.append(JSONObject.valueToString(list.get(i), indentFactor, indent + indentFactor));
        }
        if (!list.isEmpty() && indentFactor > 0) {
            sb.append('\n');
            JSONObject.appendIndent(sb, indent);
        }
        sb.append(']');
        return sb.toString();
    }
}
