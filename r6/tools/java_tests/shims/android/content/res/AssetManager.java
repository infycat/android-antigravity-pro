package android.content.res;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;

public class AssetManager {
    private final File baseDir;

    public AssetManager(File baseDir) {
        this.baseDir = baseDir;
    }

    public InputStream open(String fileName) throws IOException {
        if (baseDir == null) {
            throw new IOException("No asset dir");
        }
        return new FileInputStream(new File(baseDir, fileName));
    }

    public String[] list(String path) throws IOException {
        if (baseDir == null) {
            return new String[0];
        }
        File dir = (path == null || path.isEmpty()) ? baseDir : new File(baseDir, path);
        String[] list = dir.list();
        return list == null ? new String[0] : list;
    }
}
