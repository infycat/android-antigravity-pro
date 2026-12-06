package com.agy.gateway;
import java.io.File;
import java.nio.charset.StandardCharsets;
import com.agy.util.AtomicFileWriter;
public final class GatewayAuthTestSuite {
 static void check(boolean b,String m){if(!b)throw new AssertionError(m);}
 public static void main(String[] args)throws Exception {
  File root=new File(args[0],"gateway-auth-"+System.nanoTime());check(root.mkdirs(),"fixture root");
  String token=GatewayAuth.loadOrCreate(root);check(token.matches("[0-9a-f]{64}"),"random capability format");check(token.equals(GatewayAuth.loadOrCreate(root)),"warm capability preserved");
  check(!GatewayAuth.authorized(token,null,null,45159),"missing auth rejected");
  check(!GatewayAuth.authorized(token,"Bearer "+(token.charAt(0)=='0'?"1":"0")+token.substring(1),null,45159),"wrong token rejected");
  check(!GatewayAuth.authorized(token,"Bearer "+token,"https://attacker.invalid",45159),"untrusted origin rejected even with token");
  check(!GatewayAuth.authorized(token,"Bearer "+token,"null",45159),"opaque origin rejected");
  check(!GatewayAuth.authorized(token,"Bearer "+token,"https://127.0.0.1:45157",45159),"other app origin rejected");
  check(GatewayAuth.authorized(token,"Bearer "+token,"https://127.0.0.1:45159",45159),"correct origin accepted");
  check(GatewayAuth.authorized(token,"Bearer "+token,null,45159),"local CLI capability accepted");
  File bad=new File(root,"bad");check(bad.mkdir(),"bad fixture");File original=new File(bad,GatewayAuth.FILE_NAME);check(AtomicFileWriter.writeBytes(original,"preserve-invalid".getBytes(StandardCharsets.US_ASCII)),"seed malformed original");
  try{GatewayAuth.loadOrCreate(bad);throw new AssertionError("invalid original accepted");}catch(java.io.IOException expected){}
  check(new String(com.agy.util.IoUtil.readFileBytes(original),StandardCharsets.US_ASCII).equals("preserve-invalid"),"invalid capability preserved");
  System.out.println("GATEWAY_AUTH_RESULT:passed=10 failed=0");
 }
}
