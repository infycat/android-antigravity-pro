package com.agy.core;

public final class CoreServerService {
    public static CoreServerService activeInstance() {
        return null;
    }

    public boolean restartCoreForAccountSwitch(Runnable reassertToken, long timeoutMs) {
        if (reassertToken != null) {
            reassertToken.run();
        }
        return true;
    }

    public boolean restartCoreForHealing(Runnable afterStopBeforeStart, long timeoutMs) {
        return restartCoreForAccountSwitch(afterStopBeforeStart, timeoutMs);
    }
}
