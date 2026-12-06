package android.content.pm;

public class PackageInfo {
    public String packageName = "com.agy";
    public String versionName = "2.4.1";
    public int versionCode = 17;
    public long lastUpdateTime = 0L;

    public long getLongVersionCode() {
        return versionCode;
    }
}
