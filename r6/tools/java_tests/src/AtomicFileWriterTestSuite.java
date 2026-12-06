package com.agy.util;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Arrays;
public final class AtomicFileWriterTestSuite {
 static void check(boolean ok,String label) { if(!ok) throw new AssertionError(label); }
 static byte[] bytes(String s){return s.getBytes(StandardCharsets.UTF_8);}
 public static void main(String[] args) throws Exception {
  File dir=Files.createTempDirectory(new File(args[0]).toPath(),"atomic-writer-").toFile();
  File target=new File(dir,"x");
  check(AtomicFileWriter.writeBytes(target,bytes("original")),"create");
  check(AtomicFileWriter.writeBytes(target,bytes("replacement")),"atomic overwrite");
  check(Arrays.equals(Files.readAllBytes(target.toPath()),bytes("replacement")),"exact replacement");
  AtomicFileWriter.Replacer fail=(src,dst)-> {check(dst.isFile(),"live destination remains during failed rename");throw new IOException("injected rename failure");};
  check(!AtomicFileWriter.writeBytes(target,bytes("lost"),fail),"failure reported");
  check(Arrays.equals(Files.readAllBytes(target.toPath()),bytes("replacement")),"old bytes preserved");
  check(dir.list().length==1,"owned staging cleaned");
  File missing=new File(dir,"absent");check(!AtomicFileWriter.writeBytes(missing,bytes("lost"),failMissing()),"missing failure");check(!missing.exists(),"no partial new destination");
  File foreign=new File(dir,"x.tmp");Files.write(foreign.toPath(),bytes("foreign"));
  AtomicFileWriter.writeText(target,"unicode 中文");check(Arrays.equals(Files.readAllBytes(target.toPath()),bytes("unicode 中文")),"UTF8");
  check(Arrays.equals(Files.readAllBytes(foreign.toPath()),bytes("foreign")),"foreign staging untouched");
  check(!AtomicFileWriter.writeBytes(target,null),"null data rejected");check(!AtomicFileWriter.writeBytes(target,new byte[0],fail),"empty failed write");check(target.length()>0,"empty failure preserved");
  Files.delete(foreign.toPath());Files.delete(target.toPath());Files.delete(dir.toPath());
  System.out.println("ATOMIC_WRITER_PASS: 6 cases (create/replace, failed replace, failed create, owned cleanup, UTF8/foreign staging, invalid/empty failure)");
 }
 static AtomicFileWriter.Replacer failMissing(){return (src,dst)->{throw new IOException("injected");};}
}
