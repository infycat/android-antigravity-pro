package com.agy.runtime;

import android.system.Os;
import com.agy.util.IoUtil;
import com.agy.util.Sha256;
import java.io.*;
import java.net.*;

/** Bounded, hash-pinned optional emulator bootstrap. No Root or account data. */
public final class EmulatorRunnerInstaller {
    public static final String SOURCE = "https://github.com/multiarch/qemu-user-static/releases/download/v7.2.0-1/qemu-aarch64-static";
    private static final long MAX_BYTES = 12L * 1024 * 1024;
    public interface Fetcher { InputStream open() throws IOException; }
    private EmulatorRunnerInstaller() {}
    public static synchronized void ensure(File filesDir, boolean required) throws Exception {
        ensure(filesDir, required, new Fetcher() { public InputStream open() throws IOException { return download(); } },
                EmulatorCoreCompat.EXPECTED_RUNNER_SHA256, MAX_BYTES);
    }
    static synchronized void ensure(File filesDir, boolean required, Fetcher fetcher, String expected, long maximum) throws Exception {
        if (!required) return;
        File dir = new File(filesDir, "compat"), target = new File(dir, "qemu-aarch64");
        if (IoUtil.isSymbolicLink(dir) || IoUtil.isSymbolicLink(target)) throw new IOException("Emulator runner path is a symbolic link");
        if (target.exists()) {
            if (target.isFile() && target.canExecute() && expected.equals(Sha256.of(target))) return;
            throw new IOException("Existing emulator runner invalid; original retained");
        }
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Cannot create emulator runtime directory");
        Os.chmod(dir.getAbsolutePath(), 0700);
        File tmp = File.createTempFile("qemu-", ".partial", dir);
        try {
            Os.chmod(tmp.getAbsolutePath(), 0700);
            long deadline = System.nanoTime() + 60_000_000_000L, count = 0;
            try (InputStream in = fetcher.open(); FileOutputStream out = new FileOutputStream(tmp)) {
                byte[] buffer = new byte[65536]; int n;
                while ((n = in.read(buffer)) != -1) {
                    if (Thread.currentThread().isInterrupted() || System.nanoTime() > deadline) throw new IOException("Emulator download timed out");
                    if (n == 0) { int one=in.read(); if(one<0)break; buffer[0]=(byte)one; n=1; }
                    count += n; if (count > maximum) throw new IOException("Emulator download exceeds size limit");
                    out.write(buffer,0,n);
                }
                out.flush(); out.getFD().sync();
            }
            if (!expected.equals(Sha256.of(tmp))) throw new IOException("Emulator download SHA-256 mismatch");
            if (target.exists()) throw new IOException("Emulator runner appeared concurrently; original retained");
            Os.rename(tmp.getAbsolutePath(), target.getAbsolutePath());
        } finally { if (tmp.exists() && !tmp.delete()) tmp.deleteOnExit(); }
    }
    private static InputStream download() throws IOException {
        URL url=new URL(SOURCE);
        for (int hop=0;hop<5;hop++) {
            String host=url.getHost();
            if (!"https".equals(url.getProtocol()) || !(host.equals("github.com") || host.equals("release-assets.githubusercontent.com") || host.equals("objects.githubusercontent.com")))
                throw new IOException("Emulator download redirect is not an approved HTTPS source");
            final HttpURLConnection c=(HttpURLConnection)url.openConnection();
            c.setConnectTimeout(10000);c.setReadTimeout(15000);c.setInstanceFollowRedirects(false);
            int status=c.getResponseCode();
            if(status>=300&&status<400){String next=c.getHeaderField("Location");c.disconnect();if(next==null)throw new IOException("Emulator redirect missing location");url=new URL(url,next);continue;}
            if(status!=200){c.disconnect();throw new IOException("Emulator source HTTP "+status);}
            long length=c.getContentLengthLong();if(length>MAX_BYTES){c.disconnect();throw new IOException("Emulator download too large");}
            return new FilterInputStream(c.getInputStream()) { public void close() throws IOException {try{super.close();}finally{c.disconnect();}} };
        }
        throw new IOException("Emulator download redirect limit");
    }
}
