package com.agy.accounts;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyInfo;
import android.security.keystore.KeyProperties;

import java.io.IOException;
import java.security.Key;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;

/**
 * AndroidKeyStore AES-256-GCM implementation of {@link VaultCryptoProvider}.
 * Accepts software-backed Keystore keys on API 24-28 emulators ({@link #isHardwareBacked()}
 * is informational only).
 */
public final class AndroidKeystoreVaultCrypto implements VaultCryptoProvider {

    public static final String DEFAULT_KEY_ALIAS = "agy_account_vault_aes256_v1";
    public static final String ALG_NAME = "AES-256-GCM";
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int GCM_TAG_BITS = 128;

    private final String alias;

    public AndroidKeystoreVaultCrypto() {
        this(DEFAULT_KEY_ALIAS);
    }

    public AndroidKeystoreVaultCrypto(String alias) {
        this.alias = (alias != null && !alias.trim().isEmpty()) ? alias.trim() : DEFAULT_KEY_ALIAS;
    }

    @Override
    public String keyAlias() {
        return alias;
    }

    @Override
    public boolean isHardwareBacked() {
        try {
            SecretKey key = loadExistingKey();
            if (key == null) {
                return false;
            }
            SecretKeyFactory factory = SecretKeyFactory.getInstance(key.getAlgorithm(), ANDROID_KEYSTORE);
            KeyInfo info = (KeyInfo) factory.getKeySpec(key, KeyInfo.class);
            return info != null && info.isInsideSecureHardware();
        } catch (Throwable ignored) {
            return false;
        }
    }

    @Override
    public synchronized EncryptedPayload encrypt(byte[] plaintext, byte[] aad) throws IOException {
        if (plaintext == null) {
            throw new IOException("Cannot encrypt null plaintext");
        }
        try {
            SecretKey key = getOrCreateKey();
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, key);
            if (aad != null && aad.length > 0) {
                cipher.updateAAD(aad);
            }
            byte[] ciphertext = cipher.doFinal(plaintext);
            byte[] iv = cipher.getIV();
            if (iv == null || iv.length == 0) {
                throw new IOException("Keystore cipher returned empty IV");
            }
            return new EncryptedPayload(iv, ciphertext, ALG_NAME, alias);
        } catch (IOException e) {
            throw e;
        } catch (Throwable t) {
            throw new IOException("Keystore encrypt failed: " + t.getMessage(), t);
        }
    }

    @Override
    public synchronized byte[] decrypt(EncryptedPayload payload, byte[] aad) throws IOException {
        if (payload == null || payload.iv == null || payload.iv.length == 0
                || payload.ciphertext == null || payload.ciphertext.length < 16) {
            throw new IOException("Invalid encrypted vault payload");
        }
        try {
            SecretKey key = loadExistingKey();
            if (key == null) {
                throw new IOException("Keystore key missing for alias: " + alias);
            }
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(GCM_TAG_BITS, payload.iv));
            if (aad != null && aad.length > 0) {
                cipher.updateAAD(aad);
            }
            return cipher.doFinal(payload.ciphertext);
        } catch (IOException e) {
            throw e;
        } catch (Throwable t) {
            throw new IOException("Keystore decrypt failed: " + t.getMessage(), t);
        }
    }

    private SecretKey loadExistingKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (!ks.containsAlias(alias)) {
            return null;
        }
        Key key = ks.getKey(alias, null);
        return (key instanceof SecretKey) ? (SecretKey) key : null;
    }

    private SecretKey getOrCreateKey() throws Exception {
        SecretKey existing = loadExistingKey();
        if (existing != null) {
            return existing;
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build();
        kg.init(spec);
        return kg.generateKey();
    }
}
