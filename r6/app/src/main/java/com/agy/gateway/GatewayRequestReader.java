package com.agy.gateway;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Bounded HTTP framing. No dispatch or body allocation before authorization. */
public final class GatewayRequestReader {
    public static final int MAX_HEADERS = 64, MAX_HEAD_BYTES = 32768, MAX_BODY_BYTES = 4 * 1024 * 1024;
    private final InputStream input;
    private final long deadline = System.nanoTime() + 3_000_000_000L;
    private int headBytes;
    public String method, path, authorization, origin;
    public int contentLength;
    public boolean duplicateAuthorization;
    public GatewayRequestReader(InputStream input) { this.input = input; }
    private void checkTime() throws IOException {
        if (System.nanoTime() > deadline || Thread.currentThread().isInterrupted()) throw new IOException("HTTP request read deadline exceeded");
    }
    private String line() throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        while (true) {
            checkTime(); int b = input.read(); checkTime();
            if (b < 0) throw new EOFException("Incomplete HTTP headers");
            if (++headBytes > MAX_HEAD_BYTES || out.size() > 8192) throw new IOException("HTTP header limit exceeded");
            if (b == '\n') {
                byte[] bytes = out.toByteArray();
                if (bytes.length == 0 || bytes[bytes.length - 1] != '\r') throw new IOException("HTTP line missing CRLF");
                return new String(bytes, 0, bytes.length - 1, StandardCharsets.US_ASCII);
            }
            if (b < 32 && b != '\r' && b != '\t' || b > 126) throw new IOException("Invalid HTTP header byte");
            out.write(b);
        }
    }
    public void readHead() throws IOException {
        String[] request = line().split(" ", -1);
        if (request.length != 3 || !request[0].matches("[A-Z]+") || !request[1].startsWith("/") || !request[2].matches("HTTP/1\\.[01]")) throw new IOException("Invalid HTTP request line");
        method=request[0]; path=request[1]; boolean hasLength=false;
        for (int count=0; ; count++) {
            String line=line(); if (line.isEmpty()) break;
            if (count >= MAX_HEADERS || line.startsWith(" ") || line.startsWith("\t")) throw new IOException("HTTP header count/folding limit");
            int colon=line.indexOf(':'); if(colon<1)throw new IOException("Invalid HTTP header");
            String name=line.substring(0,colon).toLowerCase(Locale.ROOT), value=line.substring(colon+1).trim();
            if(!name.matches("[a-z0-9!#$%&'*+.^_`|~-]+"))throw new IOException("Invalid HTTP header name");
            if(name.equals("authorization")){if(authorization!=null)duplicateAuthorization=true;authorization=value;}
            if(name.equals("origin")){if(origin!=null)duplicateAuthorization=true;origin=value;}
            if(name.equals("transfer-encoding"))throw new IOException("Transfer encoding unsupported");
            if(name.equals("content-length")){
                if(hasLength||!value.matches("[0-9]{1,8}"))throw new IOException("Ambiguous Content-Length");
                hasLength=true;try{contentLength=Integer.parseInt(value);}catch(NumberFormatException e){throw new IOException("Invalid Content-Length");}
                if(contentLength>MAX_BODY_BYTES)throw new IOException("Payload too large");
            }
        }
    }
    public String readBody() throws IOException {
        byte[] bytes=new byte[contentLength];int offset=0;
        while(offset<bytes.length){checkTime();int n=input.read(bytes,offset,bytes.length-offset);checkTime();if(n<=0)throw new EOFException("Incomplete HTTP body");offset+=n;}
        return new String(bytes,StandardCharsets.UTF_8);
    }
}
