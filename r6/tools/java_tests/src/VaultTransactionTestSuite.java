package com.agy.accounts;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import com.agy.util.IoUtil;
import com.agy.util.AtomicFileWriter;

/** Actual filesystem crash/failure fixtures; all data is synthetic, no account store opened. */
public final class VaultTransactionTestSuite {
    static class Crash extends Error {}
    static int passed;
    static void check(boolean ok, String message) { if(!ok) throw new AssertionError(message); }
    static byte[] bytes(String s) { return s.getBytes(StandardCharsets.UTF_8); }
    static void put(File f, byte[] b) throws Exception { check(AtomicFileWriter.writePrivateBytes(f,b),"fixture write"); }
    static void pair(File dir, byte[] a, byte[] b) throws Exception {
        check(Arrays.equals(a, new File(dir,VaultFileTransaction.NAMES[0]).isFile()?IoUtil.readFileBytes(new File(dir,VaultFileTransaction.NAMES[0])):null),"encrypted exact");
        check(Arrays.equals(b, new File(dir,VaultFileTransaction.NAMES[1]).isFile()?IoUtil.readFileBytes(new File(dir,VaultFileTransaction.NAMES[1])):null),"summary exact");
    }
    static File dir(File root,String n) { File d=new File(root,n);check(d.mkdir(),"unique fixture");return d; }
    static void pass(String label) { passed++;System.out.println("PASS:VAULT_TRANSACTION:"+label); }
    public static void main(String[] args) throws Exception {
        File root=dir(new File(args[0]),"vault-transaction-suite");
        for(boolean original:new boolean[]{true,false}) for(String step:new String[]{"prepared","encrypted-published","summary-published","verified"}) {
            File d=dir(root,"crash-"+original+"-"+step);
            byte[] a=original?bytes("fake encrypted old"):null,b=original?bytes("secret-free old summary"):null;
            if(original){put(new File(d,VaultFileTransaction.NAMES[0]),a);put(new File(d,VaultFileTransaction.NAMES[1]),b);}
            try{VaultFileTransaction.publish(d,bytes("fake new encrypted"),bytes("new summary"),f->{},s->{if(s.equals(step))throw new Crash();});throw new AssertionError("crash required");}catch(Crash expected){}
            check(new File(d,VaultFileTransaction.JOURNAL).isFile(),"recovery journal retained");
            VaultFileTransaction.recover(d);pair(d,a,b);VaultFileTransaction.recover(d);pass("restart "+original+" "+step);
        }
        File d=dir(root,"normal");
        VaultFileTransaction.publish(d,bytes("first"),bytes("summary1"),f->{});
        VaultFileTransaction.publish(d,bytes("second"),bytes("summary2"),f->{});
        pair(d,bytes("second"),bytes("summary2"));check(!new File(d,VaultFileTransaction.JOURNAL).exists(),"committed journal removed");pass("create and replace commit");
        try{VaultFileTransaction.publish(d,bytes("bad"),bytes("bad summary"),f->{throw new IOException("injected decrypt failure");});throw new AssertionError("failure expected");}catch(IOException expected){}
        pair(d,bytes("second"),bytes("summary2"));pass("postpublication verification rolls back both");
        try{VaultFileTransaction.publish(d,bytes("third"),bytes("summary3"),f->{},s->{if(s.equals("encrypted-published"))throw new IOException("injected I/O failure");});throw new AssertionError("failure expected");}catch(IOException expected){}
        pair(d,bytes("second"),bytes("summary2"));pass("midpublication I/O failure rolls back both");
        try{VaultFileTransaction.publish(d,bytes("fourth"),bytes("summary4"),f->{},s->{if(s.equals("encrypted-published"))throw new Crash();});}catch(Crash expected){}
        File sum=new File(d,VaultFileTransaction.NAMES[1]);put(sum,bytes("external change"));
        byte[] enc=IoUtil.readFileBytes(new File(d,VaultFileTransaction.NAMES[0]));
        try{VaultFileTransaction.recover(d);throw new AssertionError("drift must fail closed");}catch(IOException expected){}
        pair(d,enc,bytes("external change"));check(new File(d,VaultFileTransaction.JOURNAL).exists(),"evidence retained");pass("external drift leaves both files and journal intact");
        File corrupt=dir(root,"corrupt-journal");put(new File(corrupt,VaultFileTransaction.JOURNAL),bytes("{broken"));
        try{VaultFileTransaction.recover(corrupt);throw new AssertionError("corrupt must reject");}catch(IOException expected){}
        check(new File(corrupt,VaultFileTransaction.JOURNAL).exists(),"corrupt evidence retained");pass("corrupt journal retained");
        File blocked=dir(root,"directory-target");check(new File(blocked,VaultFileTransaction.NAMES[1]).mkdir(),"blocked target");
        try{VaultFileTransaction.publish(blocked,bytes("new"),bytes("summary"),f->{});throw new AssertionError("directory must reject");}catch(IOException expected){}
        check(!new File(blocked,VaultFileTransaction.NAMES[0]).exists(),"no half commit");pass("invalid second target rejected before any publication");
        System.out.println("VAULT_TRANSACTION_RESULT:passed="+passed+" failed=0");
    }
}
