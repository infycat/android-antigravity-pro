package com.agy.gateway;
import java.io.*;
import java.nio.charset.StandardCharsets;
public final class GatewayFramingTest {
 static GatewayRequestReader read(String text)throws Exception{GatewayRequestReader r=new GatewayRequestReader(new ByteArrayInputStream(text.getBytes(StandardCharsets.US_ASCII)));r.readHead();return r;}
 static void reject(String text)throws Exception{try{read(text);throw new AssertionError("accepted invalid framing");}catch(IOException expected){}}
 public static void main(String[]args)throws Exception{
  GatewayRequestReader r=read("POST /gateway HTTP/1.1\r\nAuthorization: Bearer synthetic\r\nContent-Length: 2\r\n\r\n{}");if(!r.readBody().equals("{}"))throw new AssertionError();
  reject("POST /gateway HTTP/1.1\r\nContent-Length: 1\r\nContent-Length: 1\r\n\r\n");
  reject("POST /gateway HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n");
  reject("POST /gateway HTTP/1.1\r\nContent-Length: 4194305\r\n\r\n");
  reject("GET /gateway HTTP/1.1\n\n");reject("GET /gateway HTTP/1.1\r\nAuthorization : x\r\n\r\n");
  reject("GET /gateway HTTP/1.1\r\n"+new String(new char[65]).replace("\0","X: y\r\n")+"\r\n");
  reject("GET /gateway HTTP/1.1\r\nX: "+new String(new char[8200]).replace('\0','x')+"\r\n\r\n");
  reject("GET /gateway HTTP/1.1\r\n"+new String(new char[5]).replace("\0","X: "+new String(new char[7000]).replace('\0','x')+"\r\n")+"\r\n");
  r=read("GET /gateway HTTP/1.1\r\nAuthorization: a\r\nAuthorization: b\r\n\r\n");if(!r.duplicateAuthorization)throw new AssertionError();
  r=read("POST /gateway HTTP/1.1\r\nContent-Length: 2\r\n\r\n{");try{r.readBody();throw new AssertionError();}catch(EOFException expected){}
  System.out.println("GATEWAY_FRAMING_RESULT:passed=11 failed=0");
 }
}
