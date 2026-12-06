package android.content;

import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.content.res.Resources;
import android.os.PowerManager;

import java.io.File;
import java.util.HashMap;
import java.util.Map;

public class Context {
    public static final int MODE_PRIVATE = 0;
    public static final String POWER_SERVICE = "power";
    public static final String CLIPBOARD_SERVICE = "clipboard";
    public static final String CONNECTIVITY_SERVICE = "connectivity";

    private final File filesDir;
    private final AssetManager assets;
    private final Resources resources;
    private final PowerManager powerManager = new PowerManager();
    private final PackageManager packageManager = new PackageManager();
    private final Map<String, SharedPreferences> sharedPrefs = new HashMap<>();

    public Context() {
        this(null, null, new Resources());
    }

    public Context(File filesDir) {
        this(filesDir, null, new Resources());
    }

    public Context(File filesDir, File assetsDir, Resources resources) {
        this.filesDir = filesDir;
        this.assets = new AssetManager(assetsDir);
        this.resources = resources != null ? resources : new Resources();
    }

    public Context getApplicationContext() {
        return this;
    }

    public File getFilesDir() {
        return filesDir;
    }

    public File getCacheDir() {
        return filesDir != null ? new File(filesDir, "cache") : null;
    }

    public AssetManager getAssets() {
        return assets;
    }

    public Resources getResources() {
        return resources;
    }

    public String getPackageName() {
        return "com.agy";
    }

    public PackageManager getPackageManager() {
        return packageManager;
    }

    public Object getSystemService(String name) {
        if (POWER_SERVICE.equals(name)) {
            return powerManager;
        }
        return null;
    }

    public File getExternalFilesDir(String type) {
        return filesDir;
    }

    public String getString(int resId, Object... args) {
        return "res:" + resId;
    }

    public void startActivity(Intent intent) {
    }

    public synchronized SharedPreferences getSharedPreferences(String name, int mode) {
        String key = name != null ? name : "default";
        SharedPreferences prefs = sharedPrefs.get(key);
        if (prefs == null) {
            prefs = new SharedPreferences.InMemorySharedPreferences();
            sharedPrefs.put(key, prefs);
        }
        return prefs;
    }
}
