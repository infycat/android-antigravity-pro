import java.io.*;
import java.lang.reflect.*;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;
public final class NextPublicationSafetyTestSuite {
 interface Case{void run()throws Exception;}
 static int failed;
 static void check(boolean b,String why){if(!b)throw new AssertionError(why);}
 static void run(String n,Case c){try{c.run();System.out.println("PASS:"+n);}catch(Throwable e){failed++;System.out.println("FAIL:"+n+":"+e);}}
 public static void main(String[]args)throws Exception{
  File root=new File(args[0]);check(root.isDirectory(),"owned scratch");
  run("prompt canonical path survives failed directory replacement",()->{
   File target=new File(root,"prompt-directory");check(target.mkdir(),"directory");File original=new File(target,"original");Files.write(original.toPath(),"original".getBytes(StandardCharsets.UTF_8));
   Method m=com.agy.prompts.PromptManager.class.getDeclaredMethod("writeAtomicJson",File.class,JSONObject.class);m.setAccessible(true);boolean rejected=false;try{m.invoke(null,target,new JSONObject().put("fixture",true));}catch(InvocationTargetException e){rejected=e.getCause() instanceof IOException;}
   check(rejected&&target.isDirectory()&&original.isFile(),"original target must remain without relocation");
  });
  run("private-account write never overwrites a foreign staging file",()->{
   File target=new File(root,"private-fixture.json"),foreign=new File(root,"private-fixture.json.tmp");byte[] saved="foreign recovery fixture".getBytes(StandardCharsets.UTF_8);Files.write(foreign.toPath(),saved);
   com.agy.accounts.AccountVault.writeFileAtomic(target,"fictional test data");
   check(foreign.isFile()&&java.util.Arrays.equals(saved,Files.readAllBytes(foreign.toPath())),"foreign staging must remain byte-exact");
  });
  run("corrupt history survives failed quarantine and backup",()->{
   File original=new File(root,"quarantine-original");byte[] saved="{broken synthetic history".getBytes(StandardCharsets.UTF_8);Files.write(original.toPath(),saved);
   File blockedParent=new File(root,"quarantine-parent-file");Files.write(blockedParent.toPath(),new byte[]{1});
   File injected=new File(original.getPath()){
    public File getParentFile(){return blockedParent;}
    public boolean renameTo(File target){return false;}
   };
   Method m=com.agy.prompts.PromptManager.class.getDeclaredMethod("quarantineCorruptHistoryLocked",File.class,Exception.class);m.setAccessible(true);
   boolean rejected=false;try{m.invoke(null,injected,new IOException("synthetic corruption"));}catch(InvocationTargetException e){rejected=e.getCause() instanceof IOException;}
   check(rejected&&original.isFile()&&java.util.Arrays.equals(saved,Files.readAllBytes(original.toPath())),"failed quarantine must retain original and fail closed");
  });
  System.out.println("NEXT_PUBLICATION_RESULT:failed="+failed);if(failed>0)System.exit(1);
 }
}
