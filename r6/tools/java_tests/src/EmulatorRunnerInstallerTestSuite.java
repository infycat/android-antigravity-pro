package com.agy.runtime;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import com.agy.util.*;
public final class EmulatorRunnerInstallerTestSuite {
 static void check(boolean b,String message){if(!b)throw new AssertionError(message);}
 static void fails(File root,EmulatorRunnerInstaller.Fetcher f,String hash,long max)throws Exception{try{EmulatorRunnerInstaller.ensure(root,true,f,hash,max);throw new AssertionError("expected failure");}catch(IOException expected){}check(!new File(root,"compat/qemu-aarch64").exists(),"failure has no canonical runner");File[] files=new File(root,"compat").listFiles();check(files==null||files.length==0,"owned partial cleaned");}
 public static void main(String[]args)throws Exception{
  File root=new File(args[0],"emulator-runner-fixtures");check(root.mkdir(),"unique fixture");byte[] bytes="synthetic executable data".getBytes(StandardCharsets.UTF_8);File seed=new File(root,"hash-seed");check(AtomicFileWriter.writeBytes(seed,bytes),"hash seed");String hash=Sha256.of(seed);final int[] fetched={0};EmulatorRunnerInstaller.Fetcher good=()->{fetched[0]++;return new ByteArrayInputStream(bytes);};
  File unused=new File(root,"arm");EmulatorRunnerInstaller.ensure(unused,false,good,hash,100);check(fetched[0]==0&&!unused.exists(),"ARM no download or file writes");
  File first=new File(root,"first");EmulatorRunnerInstaller.ensure(first,true,good,hash,100);File target=new File(first,"compat/qemu-aarch64");check(Arrays.equals(bytes,IoUtil.readFileBytes(target))&&target.canExecute(),"verified runner published executable");EmulatorRunnerInstaller.ensure(first,true,good,hash,100);check(fetched[0]==1,"warm reuse no fetch");
  File bad=new File(root,"bad");fails(bad,good,"0"+hash.substring(1),100);
  fails(new File(root,"large"),good,hash,3);
  fails(new File(root,"offline"),()->{throw new IOException("synthetic offline");},hash,100);
  try{EmulatorRunnerInstaller.ensure(first,true,good,"0"+hash.substring(1),100);throw new AssertionError("corrupt runner accepted");}catch(IOException expected){}check(Arrays.equals(bytes,IoUtil.readFileBytes(target)),"invalid existing runner retained");
  File blocked=new File(root,"blocked");check(blocked.mkdir(),"blocked root");File marker=new File(blocked,"compat");check(AtomicFileWriter.writeBytes(marker,bytes),"unrelated file seed");try{EmulatorRunnerInstaller.ensure(blocked,true,good,hash,100);throw new AssertionError("non-directory accepted");}catch(IOException expected){}check(Arrays.equals(bytes,IoUtil.readFileBytes(marker)),"non-directory preserved");
  System.out.println("EMULATOR_RUNNER_RESULT:passed=7 failed=0");
 }
}
