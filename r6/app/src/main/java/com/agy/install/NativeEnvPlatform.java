package com.agy.install;
import java.io.File;
import java.io.FileInputStream;

/** Native Bionic tools follow the host ABI; the Go core can still use QEMU. */
public final class NativeEnvPlatform {
    private NativeEnvPlatform() {}
    public static String architecture(String primaryAbi) {
        return "x86_64".equals(primaryAbi) ? "x86_64" : "aarch64";
    }
    public static String assetRoot(String primaryAbi) {
        return "x86_64".equals(architecture(primaryAbi)) ? "env/x86_64" : "env";
    }
    public static boolean matchesElf(File file, String arch) {
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] h = new byte[20];
            if (in.read(h) != h.length || h[0] != 127 || h[1] != 69 || h[2] != 76 || h[3] != 70
                    || h[4] != 2 || h[5] != 1) return false;
            int machine = (h[18] & 255) | ((h[19] & 255) << 8);
            return machine == ("x86_64".equals(arch) ? 62 : 183);
        } catch (Exception e) { return false; }
    }
}
