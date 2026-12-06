package com.agy.util;
import java.io.*;
import java.nio.file.*;
public final class FileSharePolicyTest {
 static void reject(File p,File[]a,File[]d)throws Exception{try{FileSharePolicy.resolve(p,a,d);throw new AssertionError("private path accepted");}catch(SecurityException expected){}}
 public static void main(String[]args)throws Exception{
  File root=Files.createTempDirectory("agy-share-policy-").toFile();File files=new File(root,"files"),privateDir=new File(files,".gemini/agy-accounts");privateDir.mkdirs();File[]a={files},d={privateDir};
  if(!FileSharePolicy.resolve(new File(files,"report.txt"),a,d).equals(new File(files,"report.txt").getCanonicalFile()))throw new AssertionError();
  reject(new File(privateDir,"accounts.vault.enc"),a,d);reject(new File(files,".agy-gateway-capability"),a,d);reject(new File(files,"secret.jks"),a,d);reject(new File(root,"files-evil/report.txt"),a,d);reject(new File(files,"../shared_prefs/preferences.xml"),a,d);
  File peer=new File(files,"private-link");try{Files.createSymbolicLink(peer.toPath(),privateDir.toPath());reject(new File(peer,"accounts.json"),a,d);}catch(UnsupportedOperationException|FileSystemException e){System.out.println("Symlink supplement deferred to Android native test");}
  System.out.println("FILE_SHARE_POLICY_RESULT:passed=6 failed=0; synthetic paths only");
 }
}
