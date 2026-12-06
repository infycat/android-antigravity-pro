import java.io.*;
import java.net.*;
import java.lang.reflect.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/** Host-only fault cases; all files live below an independent scratch root. */
public final class PublicationCompatibilityTestSuite {
 static int failed=0;
 static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
 interface Case {void run()throws Exception;}
 static void run(String name,Case c){try{c.run();System.out.println("PASS:"+name);}catch(Throwable t){failed++;System.out.println("FAIL:"+name+":"+t);}}
 public static void main(String[]args)throws Exception{
  File root=new File(args[0]);check(root.isDirectory(),"scratch required");
  run("atomic write rejects directory target without moving original",()->{
   File target=new File(root,"directory-target");check(target.mkdir(),"create directory");
   File original=new File(target,"original");Files.write(original.toPath(),"original".getBytes(StandardCharsets.UTF_8));
   Method m=com.agy.backup.BackupManager.class.getDeclaredMethod("writeBytesAtomic",File.class,byte[].class);m.setAccessible(true);
   boolean rejected=false;try{m.invoke(null,target,"replacement".getBytes(StandardCharsets.UTF_8));}catch(InvocationTargetException e){rejected=e.getCause() instanceof IOException;}
   check(rejected,"invalid destination must fail, not relocate it");check(target.isDirectory()&&original.isFile(),"original target and contents remain at original path");
   for(String name:root.list())check(!name.contains(".bak."),"no implicit alternate destination");
  });
  run("prompt read without API26 java.nio.file linkage",()->{
   File input=new File(root,"prompt-input.json");Files.write(input.toPath(),"{\"profiles\":[]}".getBytes(StandardCharsets.UTF_8));
   URL classes=new File(args[1]).toURI().toURL();
   try(URLClassLoader loader=new URLClassLoader(new URL[]{classes},null){
    protected Class<?> loadClass(String name,boolean resolve)throws ClassNotFoundException{
     if(name.startsWith("java.nio.file."))throw new ClassNotFoundException("API24 fixture excludes "+name);
     return super.loadClass(name,resolve);
    }
   }){
    Class<?> pm=Class.forName("com.agy.prompts.PromptManager",true,loader);
    Method m=pm.getDeclaredMethod("read",File.class);m.setAccessible(true);
    Object value=m.invoke(null,input);check("{\"profiles\":[]}".equals(value),"exact original data read without API26 classes");
   }
  });
  run("corrupt workspace preferences are not silently replaced",()->{
   com.agy.workspace.WorkspaceIndexManager manager=new com.agy.workspace.WorkspaceIndexManager(new File(root,"workspace-context"));
   File target=manager.getProWorkspacesFile();check(target.getParentFile().mkdirs(),"workspace parent");
   byte[] original="{broken:truncated".getBytes(StandardCharsets.UTF_8);Files.write(target.toPath(),original);
   org.json.JSONObject result=new org.json.JSONObject(manager.saveWorkspacePrefsJson("{\"workspaceId\":\"fixture\",\"prefs\":{\"pinned\":true}}"));
   check(!result.optBoolean("ok"),"corrupt input must not become a successful save");
   check(java.util.Arrays.equals(original,Files.readAllBytes(target.toPath())),"corrupt original retained for recovery");
  });
  run("backup ZIP publication rejects directory without deleting it",()->{
   File files=new File(root,"archive-context");check(files.mkdir(),"archive context");
   com.agy.backup.BackupManager manager=new com.agy.backup.BackupManager(new android.content.Context(files));
   check(manager.backupsDir().mkdirs(),"backups directory");File protectedTarget=new File(manager.backupsDir(),"protected.zip");check(protectedTarget.mkdir(),"existing directory target");
   org.json.JSONObject result=new org.json.JSONObject(manager.exportBackupJson("{\"categories\":[\"projects\"],\"fileName\":\"protected.zip\"}"));
   check(!result.optBoolean("ok"),"failed publication must not delete/retry destination");check(protectedTarget.isDirectory(),"original directory remains");
   org.json.JSONObject first=new org.json.JSONObject(manager.exportBackupJson("{\"categories\":[\"projects\"],\"fileName\":\"normal.zip\"}"));check(first.optBoolean("ok"),"normal ZIP export succeeds");
   org.json.JSONObject replacement=new org.json.JSONObject(manager.exportBackupJson("{\"categories\":[\"projects\"],\"fileName\":\"normal.zip\"}"));check(replacement.optBoolean("ok"),"same-name atomic ZIP replacement succeeds");
   File archive=new File(manager.backupsDir(),"normal.zip");try(java.util.zip.ZipFile zip=new java.util.zip.ZipFile(archive)){check(zip.getEntry("manifest.json")!=null,"complete ZIP manifest");}
  });
  System.out.println("PUBLICATION_COMPATIBILITY_RESULT:failed="+failed);
  if(failed>0)System.exit(1);
 }
}
