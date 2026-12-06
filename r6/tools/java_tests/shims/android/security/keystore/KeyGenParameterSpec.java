package android.security.keystore;

import java.security.spec.AlgorithmParameterSpec;

public final class KeyGenParameterSpec implements AlgorithmParameterSpec {
    private final String keystoreAlias;
    private final int purposes;
    private final int keySize;

    private KeyGenParameterSpec(String keystoreAlias, int purposes, int keySize) {
        this.keystoreAlias = keystoreAlias;
        this.purposes = purposes;
        this.keySize = keySize;
    }

    public String getKeystoreAlias() {
        return keystoreAlias;
    }

    public int getPurposes() {
        return purposes;
    }

    public int getKeySize() {
        return keySize;
    }

    public static final class Builder {
        private final String keystoreAlias;
        private final int purposes;
        private int keySize = 256;

        public Builder(String keystoreAlias, int purposes) {
            this.keystoreAlias = keystoreAlias;
            this.purposes = purposes;
        }

        public Builder setBlockModes(String... blockModes) {
            return this;
        }

        public Builder setEncryptionPaddings(String... paddings) {
            return this;
        }

        public Builder setKeySize(int keySize) {
            this.keySize = keySize;
            return this;
        }

        public Builder setRandomizedEncryptionRequired(boolean required) {
            return this;
        }

        public KeyGenParameterSpec build() {
            return new KeyGenParameterSpec(keystoreAlias, purposes, keySize);
        }
    }
}
