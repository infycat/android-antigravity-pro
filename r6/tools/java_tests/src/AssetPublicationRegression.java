import android.content.res.AssetManager;
import com.agy.util.AssetUnpacker;
import java.io.*;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
public final class AssetPublicationRegression {
 public static void main(String[]args)throws Exception{
  File root=new File(args[0]);File target=new File(root,"existing-runtime-asset");byte[] old="existing valid asset".getBytes(StandardCharsets.UTF_8);Files.write(target.toPath(),old);
  AssetManager assets=new AssetManager(null){public InputStream open(String path){return new InputStream(){int count;public int read()throws IOException{if(count++<12)return 'x';throw new IOException("injected asset read failure");}};}};
  boolean failure=false;try{AssetUnpacker.copyFile(assets,"synthetic-asset",target);}catch(IOException expected){failure=true;}
  if(!failure||!Arrays.equals(old,Files.readAllBytes(target.toPath())))throw new AssertionError("asset read failure must preserve existing destination byte-exact");
  System.out.println("ASSET_PUBLICATION_RESULT: existing destination preserved after midstream I/O failure");
 }
}
