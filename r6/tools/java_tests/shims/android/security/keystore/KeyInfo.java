package android.security.keystore;

import java.security.spec.KeySpec;

public class KeyInfo implements KeySpec {
    private final boolean insideSecureHardware;

    public KeyInfo(boolean insideSecureHardware) {
        this.insideSecureHardware = insideSecureHardware;
    }

    public boolean isInsideSecureHardware() {
        return insideSecureHardware;
    }
}
