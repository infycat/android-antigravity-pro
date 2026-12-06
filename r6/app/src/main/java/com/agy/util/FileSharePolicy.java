package com.agy.util;
import java.io.*;
import java.util.Locale;
/** Canonical share boundary. Credentials and app state are never implicit exports. */
public final class FileSharePolicy {
 private FileSharePolicy(){}
 private static boolean within(File root,File file)throws IOException{if(root==null)return false;String a=root.getCanonicalPath(),b=file.getCanonicalPath();return a.equals(b)||b.startsWith(a+File.separator);}
 public static File resolve(File file,File[] allowed,File[] denied)throws IOException{
  if(file==null)throw new SecurityException("Missing share file");File canonical=file.getCanonicalFile();
  for(File root:denied)if(within(root,canonical))throw new SecurityException("Private app state is not shareable");
  String name=canonical.getName().toLowerCase(Locale.ROOT);
  if(name.equals(".agy-gateway-capability")||name.equals("jetski-standalone-oauth-token")||name.endsWith(".keystore")||name.endsWith(".jks")||name.endsWith(".p12"))throw new SecurityException("Credential material is not shareable");
  for(File root:allowed)if(within(root,canonical))return canonical;
  throw new SecurityException("File outside shareable roots");
 }
}
