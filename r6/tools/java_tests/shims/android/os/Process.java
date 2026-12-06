package android.os;

public final class Process {
    public static final int SIGNAL_KILL = 9;

    private Process() {
    }

    public static int myPid() {
        try {
            String name = java.lang.management.ManagementFactory.getRuntimeMXBean().getName();
            int at = name.indexOf('@');
            if (at > 0) {
                return Integer.parseInt(name.substring(0, at));
            }
        } catch (Throwable ignored) {
        }
        return 1000;
    }

    public static void sendSignal(int pid, int signal) {
    }
}
