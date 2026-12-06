package com.agy.util;
import java.io.*;
import java.util.Arrays;
/** Synthetic streamed data; shared by JVM and real Android fixture. */
public final class StreamPublicationTestSuite {
 static void check(boolean b,String why){if(!b)throw new AssertionError(why);}
 static final class Source extends InputStream {
  final int length,failAt;int position;boolean closed,zero=true;
  Source(int length,int failAt){this.length=length;this.failAt=failAt;}
  public int read()throws IOException{if(failAt>=0&&position>=failAt)throw new IOException("injected stream read failure");return position<length?(position++%251):-1;}
  public int read(byte[] b,int off,int count)throws IOException{
   if(zero){zero=false;return 0;}
   if(failAt>=0&&position>=failAt)throw new IOException("injected stream read failure");
   if(position==length)return -1;
   int n=Math.min(count,length-position);if(failAt>=0)n=Math.min(n,failAt-position);
   for(int i=0;i<n;i++)b[off+i]=(byte)(position++%251);return n;
  }
  public void close(){closed=true;}
 }
 public static void main(String[]args)throws Exception{
  File root=new File(args[0],"stream-publication-suite");check(root.mkdir(),"unique stream fixture root");
  File target=new File(root,"existing");byte[] old=new byte[]{4,3,2,1};check(AtomicFileWriter.writeBytes(target,old),"seed old");
  Source failed=new Source(1024*1024,70000);check(!AtomicFileWriter.writeStream(target,failed),"midstream error reports failure");check(Arrays.equals(old,IoUtil.readFileBytes(target)),"original bytes preserved");check(!failed.closed,"borrowed stream ownership preserved");
  File absent=new File(root,"absent");check(!AtomicFileWriter.writeStream(absent,new Source(100,17))&&!absent.exists(),"failed create leaves no canonical");
  System.out.println("PASS:STREAM_PUBLICATION:midstream failure preserves existing and absent canonical");
  int length=8*1024*1024+19;Source success=new Source(length,-1);check(AtomicFileWriter.writeStream(target,success),"stream success");check(target.length()==length,"full large stream length including zero read");
  try(InputStream in=new FileInputStream(target)){byte[] buffer=new byte[65536];int count,position=0;while((count=in.read(buffer))!=-1){for(int i=0;i<count;i++)check((buffer[i]&255)==position++%251,"stream content exact");}check(position==length,"all content checked");}
  check(!success.closed,"successful borrowed input remains caller owned");System.out.println("PASS:STREAM_PUBLICATION:8MiB exact replacement and transient zero read");
  check(AtomicFileWriter.writeStream(target,new ByteArrayInputStream(new byte[0]))&&target.length()==0,"empty stream valid");
  File dir=new File(root,"directory");check(dir.mkdir(),"directory seed");check(!AtomicFileWriter.writeStream(dir,new Source(10,-1))&&dir.isDirectory(),"directory retained");
  check(!AtomicFileWriter.writeStream(target,null),"null input rejected");
  for(String name:root.list())check(!name.startsWith("agy-"),"owned staging cleaned");
  System.out.println("STREAM_PUBLICATION_RESULT:passed=3 failed=0");
 }
}
