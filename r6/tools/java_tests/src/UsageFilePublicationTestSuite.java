import com.agy.usage.UsageFilePublication;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;

/** Tests the same filesystem publication code called by the Android SQLite store. */
public final class UsageFilePublicationTestSuite {
    static int passed;
    static void check(boolean v,String m){if(!v)throw new AssertionError(m);}
    static void write(File f,String s)throws Exception{Files.write(f.toPath(),s.getBytes(StandardCharsets.UTF_8));}
    static String read(File f)throws Exception{return new String(Files.readAllBytes(f.toPath()),StandardCharsets.UTF_8);}
    static UsageFilePublication.AtomicReplace atomic(){return (a,b)->{
        // Any destination that was present must still exist immediately before replacement.
        Files.move(a.toPath(),b.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
    };}
    public static void main(String[]args)throws Exception{
      File root=Files.createTempDirectory(Paths.get(args[0]),"sqlite-publication-").toFile();
      try{
        for(int mode=0;mode<5;mode++){
          final int fault=mode;File dir=new File(root,"case"+mode);dir.mkdirs();
          File live=new File(dir,"live.db"),stage=new File(dir,"stage.db"),backup=new File(dir,"backup.db");write(live,"original");write(stage,"candidate");
          UsageFilePublication.FileOps io=new UsageFilePublication.FileOps((a,b)->{
            check(live.exists(),"live must not be unlinked before atomic replace");
            if(fault==1)throw new IOException("swap failure");
            atomic().replace(a,b);
          }){
            public void copy(File a,File b)throws IOException{
              if(fault==3&&a.equals(backup))throw new IOException("persistent rollback copy failure");
              if(fault==4&&a.equals(live))throw new IOException("backup copy failure");
              super.copy(a,b);
            }
          };
          UsageFilePublication.Outcome out=UsageFilePublication.publish(stage,live,backup,io,()->fault==0||fault==1||fault==4);
          if(mode==0){check(out.committed,"success committed");check(read(live).equals("candidate"),"candidate visible");check(!backup.exists(),"verified success removes backup");}
          if(mode==1||mode==4){check(!out.committed&&out.originalPreserved,"prepublication failure preserves live");check(read(live).equals("original"),"original bytes unchanged");}
          if(mode==2){check(!out.committed&&out.originalRestored,"failed verify restores original; code="+out.errorCode+" message="+out.message+" restored="+out.originalRestored+" preserved="+out.originalPreserved+" backup="+out.backupRetained);check(read(live).equals("original")&&read(backup).equals("original"),"original and recovery retained");}
          if(mode==3){check(!out.committed&&!out.originalPreserved&&out.backupRetained,"rollback IO does not promise live restoration");check(read(backup).equals("original"),"only intact original retained");check(out.errorCode.equals("ERR_ROLLBACK_FAILED"),"explicit rollback error");}
          passed++;System.out.println("[PASS] SQLitePublication_case"+mode);
        }
        UsageFilePublication.requireCheckpointComplete(0,0,0);UsageFilePublication.requireCheckpointComplete(0,-1,-1);UsageFilePublication.requireCheckpointComplete(0,3,3);
        for(int[]v:new int[][]{{1,3,3},{0,4,3},{0,-2,-2},{0,-1,0}}){try{UsageFilePublication.requireCheckpointComplete(v[0],v[1],v[2]);throw new AssertionError("incomplete checkpoint accepted");}catch(IOException expected){}}
        passed++;System.out.println("[PASS] SQLitePublication_checkpoint_results");
        File marker=new File(root,"sidecar.db"),wal=new File(marker.getPath()+"-wal");write(wal,"committed wal fixture");try{UsageFilePublication.requireNoSidecars(marker);throw new AssertionError("live WAL accepted");}catch(IOException expected){}check(read(wal).equals("committed wal fixture"),"WAL never deleted by guard");passed++;System.out.println("[PASS] SQLitePublication_preserves_sidecars");
        File live=new File(root,"existing.db"),stage=new File(root,"staging.db"),backup=new File(root,"existing.bak"),recovery=new File(backup.getPath()+".restore");write(live,"original");write(stage,"candidate");write(recovery,"prior recovery");UsageFilePublication.Outcome rejected=UsageFilePublication.publish(stage,live,backup,new UsageFilePublication.FileOps(atomic()),()->true);check(!rejected.committed&&read(recovery).equals("prior recovery")&&read(live).equals("original"),"existing recovery never touched");passed++;System.out.println("[PASS] SQLitePublication_rejects_owned_path_collision");
        System.out.println("SQLite publication summary: passed="+passed+" failed=0");
      }finally{try(java.util.stream.Stream<Path>s=Files.walk(root.toPath())){s.sorted(java.util.Comparator.reverseOrder()).forEach(p->{try{Files.delete(p);}catch(IOException e){throw new RuntimeException(e);}});}}
    }
}
