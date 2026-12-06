package com.agy.accounts;
import android.content.Context;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import com.agy.util.IoUtil;
import com.agy.util.AtomicFileWriter;

public final class VaultIntegrationTestSuite {
    static void check(boolean b,String why){if(!b)throw new AssertionError(why);}
    static final class Crypto implements VaultCryptoProvider {
        final byte[] key=new byte[32]; int calls, failAt=-1; boolean failEncrypt;
        Crypto(){new SecureRandom().nextBytes(key);}
        public EncryptedPayload encrypt(byte[] plain,byte[] aad)throws IOException{ try {
            if(failEncrypt)throw new IOException("injected encryption failure");
            byte[] iv=new byte[12];new SecureRandom().nextBytes(iv);
            Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,new SecretKeySpec(key,"AES"),new GCMParameterSpec(128,iv));c.updateAAD(aad);
            return new EncryptedPayload(iv,c.doFinal(plain),"AES-256-GCM","fixture-key");
            } catch(Exception e){throw new IOException("fixture encryption",e);}
        }
        public byte[] decrypt(EncryptedPayload p,byte[] aad)throws IOException{ try {
            if(++calls==failAt)throw new IOException("injected postpublication decrypt failure");
            Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,new SecretKeySpec(key,"AES"),new GCMParameterSpec(128,p.iv));c.updateAAD(aad);return c.doFinal(p.ciphertext);
            } catch(Exception e){throw new IOException("fixture decryption",e);}
        }
        public String keyAlias(){return "fixture-key";}
        public boolean isHardwareBacked(){return false;}
    }
    static AccountVault.AccountRecord account(String id){AccountVault.AccountRecord r=new AccountVault.AccountRecord();r.id=id;r.email=id+"@example.invalid";r.name="Synthetic "+id;r.accessToken="fixture-access-"+id;r.refreshToken="fixture-refresh-"+id;return r;}
    public static void run(Context context)throws Exception{
        Crypto crypto=new Crypto();AccountVault a=new AccountVault(context,crypto),b=new AccountVault(context,crypto);
        b.buildListResponse();a.upsertAccount(account("fixture-a"),true);b.upsertAccount(account("fixture-b"),false);
        check(a.buildListResponse().getJSONArray("accounts").length()==2,"cross-instance updates retained");
        check(a.getAccountById("fixture-b")!=null,"cached instance reloads changed encrypted vault");
        System.out.println("PASS:VAULT_INTEGRATION:cross-instance cache invalidation");
        crypto.failEncrypt=true;
        try{a.upsertAccount(account("failed-encrypt"),false);throw new AssertionError("encryption failure required");}catch(IOException expected){}
        crypto.failEncrypt=false;
        check(a.getAccountById("failed-encrypt")==null,"encryption failure cannot leave phantom cache");
        System.out.println("PASS:VAULT_INTEGRATION:encryption failure cache reset");
        // The next upsert uses one staging decrypt, then one live decrypt.
        crypto.failAt=crypto.calls+2;
        try{a.upsertAccount(account("failed-c"),false);throw new AssertionError("verification failure required");}catch(IOException expected){}
        crypto.failAt=-1;
        check(a.getAccountById("failed-c")==null,"failed mutation not retained in memory");
        check(b.buildListResponse().getJSONArray("accounts").length()==2,"old account pair restored");
        System.out.println("PASS:VAULT_INTEGRATION:live-decrypt failure rollback and cache reset");
        File dir=a.vaultEncryptedFile().getParentFile();byte[] old=IoUtil.readFileBytes(a.vaultEncryptedFile()),summary=IoUtil.readFileBytes(a.summaryFile());
        try{VaultFileTransaction.publish(dir,"fake-crash-new-encrypted".getBytes(StandardCharsets.UTF_8),summary,f->{},step->{if(step.equals("encrypted-published"))throw new VaultTransactionTestSuite.Crash();});}catch(VaultTransactionTestSuite.Crash expected){}
        AccountVault restarted=new AccountVault(context,crypto);
        check(restarted.buildListResponse().getJSONArray("accounts").length()==2,"startup restores interrupted pair before decryption");
        check(java.util.Arrays.equals(old,IoUtil.readFileBytes(a.vaultEncryptedFile())),"encrypted bytes restored exactly");
        check(!new File(dir,VaultFileTransaction.JOURNAL).exists(),"completed recovery cleaned journal");
        System.out.println("PASS:VAULT_INTEGRATION:startup recovery before account load");
        File backup=new File(dir,"accounts.vault.enc.bak.legacy-fixture");
        check(a.vaultEncryptedFile().renameTo(backup),"fake old crash setup");
        check(!new AccountVault(context,crypto).buildListResponse().optBoolean("ok"),"legacy backup prevents empty initialization");
        check(backup.isFile() && !a.vaultEncryptedFile().exists(),"legacy evidence preserved");
        check(backup.renameTo(a.vaultEncryptedFile()),"restore owned legacy fixture");
        System.out.println("PASS:VAULT_INTEGRATION:legacy interrupted backup fails closed");
        check(AtomicFileWriter.writePrivateBytes(a.vaultEncryptedFile(),new byte[0]),"owned truncated fixture");
        check(!new AccountVault(context,crypto).buildListResponse().optBoolean("ok"),"empty encrypted vault fails closed");
        check(a.vaultEncryptedFile().isFile()&&a.vaultEncryptedFile().length()==0,"truncation evidence retained");
        check(AtomicFileWriter.writePrivateBytes(a.vaultEncryptedFile(),old),"restore owned encrypted fixture");
        System.out.println("PASS:VAULT_INTEGRATION:zero-length encrypted vault fails closed");
        System.out.println("VAULT_INTEGRATION_RESULT:passed=6 failed=0");
    }
    public static void main(String[]args)throws Exception{
        File root=new File(args[0],"vault-integration-suite");check(root.mkdir(),"unique fake context");
        Context context=Context.class.getConstructor(File.class).newInstance(root);run(context);
    }
}
