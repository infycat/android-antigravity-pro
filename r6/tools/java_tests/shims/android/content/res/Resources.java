package android.content.res;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

public class Resources {
    private final Map<String, Integer> ids = new HashMap<>();
    private final Map<Integer, byte[]> rawResources = new HashMap<>();
    private final Map<Integer, Integer> integers = new HashMap<>();

    public void putRawResource(String name, int id, byte[] data) {
        ids.put("raw/" + name, Integer.valueOf(id));
        rawResources.put(Integer.valueOf(id), data);
    }

    public void putInteger(String name, int id, int value) {
        ids.put("integer/" + name, Integer.valueOf(id));
        integers.put(Integer.valueOf(id), Integer.valueOf(value));
    }

    public int getIdentifier(String name, String defType, String defPackage) {
        Integer id = ids.get(defType + "/" + name);
        return id != null ? id.intValue() : 0;
    }

    public InputStream openRawResource(int id) {
        byte[] data = rawResources.get(Integer.valueOf(id));
        if (data == null) {
            throw new IllegalArgumentException("Missing raw resource " + id);
        }
        return new ByteArrayInputStream(data);
    }

    public int getInteger(int id) {
        Integer v = integers.get(Integer.valueOf(id));
        if (v == null) {
            throw new IllegalArgumentException("Missing integer resource " + id);
        }
        return v.intValue();
    }
}
