package com.agy.gateway;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import com.agy.util.AtomicFileWriter;
import com.agy.util.IoUtil;
/** Private per-install gateway capability; never an OAuth credential. */
public final class GatewayAuth {
 public static final String FILE_NAME = ".agy-gateway-capability";
 private GatewayAuth() {}
 public static synchronized String loadOrCreate(File files) throws IOException {
  File token = new File(files, FILE_NAME);
  if (IoUtil.isSymbolicLink(token)) throw new IOException("Gateway capability path is a link");
  if (!token.exists()) {
   byte[] bytes=new byte[32];new SecureRandom().nextBytes(bytes);StringBuilder s=new StringBuilder();
   for(byte b:bytes)s.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
   if(!AtomicFileWriter.writeBytes(token,s.toString().getBytes(StandardCharsets.US_ASCII)))throw new IOException("Cannot persist gateway capability");
  }
  if(!token.isFile()||token.length()!=64)throw new IOException("Invalid gateway capability; original retained");
  try { android.system.Os.chmod(token.getAbsolutePath(),0600); }
  catch (Exception e) { throw new IOException("Cannot protect gateway capability", e); }
  String value=new String(IoUtil.readFileBytes(token),StandardCharsets.US_ASCII);
  if(!value.matches("[0-9a-f]{64}"))throw new IOException("Malformed gateway capability; original retained");
  return value;
 }
 public static boolean authorized(String expected,String authorization,String origin,int enginePort) {
  if(expected==null || !expected.matches("[0-9a-f]{64}") || authorization==null)return false;
  if(origin!=null && !origin.isEmpty() && !origin.equals("https://127.0.0.1:"+enginePort) && !origin.equals("https://localhost:"+enginePort))return false;
  return MessageDigest.isEqual(("Bearer "+expected).getBytes(StandardCharsets.US_ASCII),authorization.getBytes(StandardCharsets.US_ASCII));
 }
}
