package com.agy.accounts;

import java.io.IOException;

/**
 * Encryption abstraction for {@link AccountVault} secrets.
 * Implemented by {@link AndroidKeystoreVaultCrypto} on Android devices/emulators
 * and by deterministic JCE AES-256-GCM providers in pure-JVM tests.
 */
public interface VaultCryptoProvider {

    final class EncryptedPayload {
        public final byte[] iv;
        public final byte[] ciphertext;
        public final String alg;
        public final String keyAlias;

        public EncryptedPayload(byte[] iv, byte[] ciphertext, String alg, String keyAlias) {
            this.iv = iv;
            this.ciphertext = ciphertext;
            this.alg = alg != null ? alg : "AES-256-GCM";
            this.keyAlias = keyAlias != null ? keyAlias : "";
        }
    }

    EncryptedPayload encrypt(byte[] plaintext, byte[] aad) throws IOException;

    byte[] decrypt(EncryptedPayload payload, byte[] aad) throws IOException;

    String keyAlias();

    boolean isHardwareBacked();
}
