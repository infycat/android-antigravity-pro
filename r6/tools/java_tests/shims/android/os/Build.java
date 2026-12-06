package android.os;

public class Build {
    public static String MANUFACTURER = "TestManufacturer";
    public static String MODEL = "TestModel";
    public static String DEVICE = "TestDevice";
    public static String[] SUPPORTED_ABIS = new String[] { "arm64-v8a" };

    public static class VERSION {
        public static String RELEASE = "15";
        public static int SDK_INT = 35;
    }

    public static class VERSION_CODES {
        public static final int KITKAT = 19;
        public static final int N = 24;
        public static final int O = 26;
        public static final int P = 28;
    }
}
