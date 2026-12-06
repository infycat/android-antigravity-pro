package android.content.pm;

public class PackageManager {
    public PackageInfo getPackageInfo(String packageName, int flags) {
        PackageInfo info = new PackageInfo();
        info.packageName = packageName;
        return info;
    }
}
