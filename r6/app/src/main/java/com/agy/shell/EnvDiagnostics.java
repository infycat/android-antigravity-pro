package com.agy.shell;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import com.agy.install.EnvInstaller;
import com.agy.install.PrefixSandboxEnv;
import com.agy.runtime.RuntimeManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

/** Native diagnostics and repair helpers for Shizuku, Root, and the Bionic toolchain. */
public final class EnvDiagnostics {

    public static final String SHIZUKU_PACKAGE = "moe.shizuku.privileged.api";
    public static final String SHIZUKU_PERMISSION = "moe.shizuku.manager.permission.API_V23";
    private static final int REQUEST_SHIZUKU_PERMISSION = 1003;
    private static final Object PKG_INSTALL_LOCK = new Object();

    private EnvDiagnostics() {
    }

    /** Maps a UI toolchain entry name to its verified Termux package name, or null if unsupported. */
    public static String resolvePackageForTool(String toolName) {
        if (toolName == null) {
            return null;
        }
        switch (toolName.trim()) {
            case "git":
                return "git";
            case "python3":
                return "python";
            case "node":
                return "nodejs-lts";
            case "java":
                return "openjdk-17";
            case "gradle":
                return "gradle";
            case "aapt2":
                return "aapt2";
            case "clang":
                return "clang";
            case "cmake":
                return "cmake";
            default:
                return null;
        }
    }

    private static String versionArgForTool(String toolName) {
        if ("java".equals(toolName)) {
            return "-version";
        }
        if ("gradle".equals(toolName)) {
            return "-v";
        }
        if ("aapt2".equals(toolName)) {
            return "version";
        }
        return "--version";
    }

    public static final class PkgCheck {
        public final boolean ok;
        public final String output;

        public PkgCheck(boolean ok, String output) {
            this.ok = ok;
            this.output = output;
        }
    }

    public static PkgCheck runPkgSelftest(Context context) {
        Context ctx = context.getApplicationContext();
        File prefix = EnvInstaller.prefix(ctx);
        File pkg = new File(prefix, "bin/pkg");
        if (!pkg.isFile()) {
            return new PkgCheck(false, "pkg missing at " + pkg.getAbsolutePath());
        }
        CmdResult res = runInPrefix(ctx, prefix, new String[]{pkg.getAbsolutePath(), "selftest"}, 10);
        boolean bad = res.code != 0
                || res.output.contains("bad interpreter")
                || res.output.contains("\r")
                || res.output.contains("FAIL");
        return new PkgCheck(!bad, res.output);
    }

    public static String getStatusJson(Context context, RuntimeManager rm, ShizukuBridge shizuku) {
        final Context ctx = context.getApplicationContext();
        JSONObject root = new JSONObject();
        ExecutorService pool = Executors.newFixedThreadPool(4);
        try {
            final boolean shizukuInstalled = isPackageInstalled(ctx, SHIZUKU_PACKAGE);
            final boolean apiPermGranted = hasShizukuPermission(ctx);
            final boolean rishDex = (shizuku != null && shizuku.isRishDexPresent())
                    || new File(EnvInstaller.prefix(ctx), "share/rish/rish_shizuku.dex").isFile();

            Future<String[]> shizukuFuture = pool.submit(new Callable<String[]>() {
                @Override
                public String[] call() {
                    if (!shizukuInstalled) {
                        return new String[]{"not_installed", "未安裝 Shizuku（moe.shizuku.privileged.api）", "false"};
                    }
                    ShizukuBinderClient.Status st = ShizukuBinderClient.probe(ctx);
                    if (st.alive) {
                        if (st.permissionGranted) {
                            String idOut = shizuku != null ? shizuku.exec("id", 3) : st.detail;
                            if (idOut != null && (idOut.contains("uid=2000") || idOut.contains("uid=0"))) {
                                String concise = idOut.replaceAll("\\s+groups=[^\\s]+", "");
                                return new String[]{"authorized", concise + " (API v" + st.version + ")", "true"};
                            }
                            return new String[]{"authorized", st.detail, "true"};
                        }
                        return new String[]{
                                "unauthorized",
                                "Shizuku 服務已運行（API v" + st.version + "），請點「一鍵請求 Shizuku 授權」授予權限",
                                "false"
                        };
                    }
                    if (!rishDex) {
                        return new String[]{"not_running", "缺少 rish_shizuku.dex，請點擊「修復環境」", "false"};
                    }
                    String idOut = shizuku != null ? shizuku.exec("id", 2) : "error: ShizukuBridge unavailable";
                    if (idOut.contains("uid=2000") || idOut.contains("uid=0")) {
                        return new String[]{"authorized", idOut, "true"};
                    }
                    String lower = idOut.toLowerCase(Locale.ROOT);
                    if (!apiPermGranted || lower.contains("permission") || lower.contains("denied")
                            || lower.contains("authorize") || lower.contains("security")) {
                        return new String[]{"unauthorized", idOut, "false"};
                    }
                    return new String[]{"not_running", "Shizuku 服務未運行或無法取得 Binder：" + idOut, "false"};
                }
            });

            Future<RootResult> rootFuture = pool.submit(new Callable<RootResult>() {
                @Override
                public RootResult call() {
                    return probeRoot();
                }
            });

            final File prefix = EnvInstaller.prefix(ctx);
            final boolean prefixInstalled = EnvInstaller.isInstalled(ctx);
            Future<PkgCheck> pkgFuture = pool.submit(new Callable<PkgCheck>() {
                @Override
                public PkgCheck call() {
                    return prefixInstalled
                            ? runPkgSelftest(ctx)
                            : new PkgCheck(false, "內置執行環境尚未解壓完成");
                }
            });

            String[][] specs = new String[][]{
                    {"git", "--version"},
                    {"python3", "--version"},
                    {"node", "--version"},
                    {"java", "-version"},
                    {"gradle", "-v"},
                    {"aapt2", "version"},
                    {"clang", "--version"},
                    {"cmake", "--version"}
            };
            List<Future<JSONObject>> toolFutures = new ArrayList<Future<JSONObject>>();
            for (final String[] spec : specs) {
                toolFutures.add(pool.submit(new Callable<JSONObject>() {
                    @Override
                    public JSONObject call() throws Exception {
                        return probeTool(ctx, prefix, spec[0], spec[1]);
                    }
                }));
            }

            String[] shizukuRes = shizukuFuture.get();
            RootResult rr = rootFuture.get();
            PkgCheck pkgCheck = pkgFuture.get();

            root.put("shizukuInstalled", shizukuInstalled);
            root.put("apiPermissionGranted", "true".equals(shizukuRes[2]) || apiPermGranted);
            root.put("rishDexPresent", rishDex);
            root.put("shizukuStatus", shizukuRes[0]);
            root.put("shizukuDetail", shizukuRes[1]);

            root.put("rootStatus", rr.status);
            root.put("rootDetail", rr.detail);

            root.put("environmentArchitecture", com.agy.install.EnvPaths.ARCHITECTURE);
            root.put("environmentAssetRoot", com.agy.install.EnvPaths.ASSET_ROOT);
            root.put("appRootAuthorized", "authorized".equals(rr.status));
            root.put("deviceRootDetected", "authorized".equals(rr.status) || "adb_only".equals(rr.status) || "detected".equals(rr.status));
            root.put("environmentInstall", com.agy.runtime.EnvInstallScheduler.getStatus(ctx));
            root.put("pid", com.agy.runtime.EnvInstallScheduler.currentPid());
            root.put("envBundleId", com.agy.runtime.EnvInstallScheduler.computeBundleId(ctx));
            root.put("installerActive", com.agy.runtime.EnvInstallScheduler.isInstallerActive());
            root.put("activeWorkers", com.agy.runtime.EnvInstallScheduler.getActiveWorkers());
            root.put("currentStage", com.agy.runtime.EnvInstallScheduler.getCurrentStage());
            root.put("prefix", prefix.getAbsolutePath());
            root.put("prefixInstalled", prefixInstalled);
            root.put("pkgOk", pkgCheck.ok);
            root.put("pkgDetail", pkgCheck.output);

            JSONArray tools = new JSONArray();
            for (Future<JSONObject> tf : toolFutures) {
                tools.put(tf.get());
            }
            root.put("tools", tools);
        } catch (Exception e) {
            try {
                root.put("error", e.getMessage());
            } catch (Exception ignored) {
            }
        } finally {
            pool.shutdownNow();
        }
        return root.toString();
    }

    public static String requestShizukuPermission(final Activity activity, Context context, ShizukuBridge shizuku) {
        Context ctx = context.getApplicationContext();
        JSONObject res = new JSONObject();
        try {
            if (!isPackageInstalled(ctx, SHIZUKU_PACKAGE)) {
                res.put("ok", false);
                res.put("action", "not_installed");
                res.put("message", "未偵測到 Shizuku 應用程式（moe.shizuku.privileged.api）。");
                return res.toString();
            }
            ShizukuBinderClient.Status st = ShizukuBinderClient.probe(ctx);
            if (st.alive && st.permissionGranted) {
                String idOut = shizuku != null ? shizuku.exec("id", 3) : st.detail;
                res.put("ok", true);
                res.put("action", "already_authorized");
                res.put("message", "Shizuku 已啟動且已授權：" + idOut);
                return res.toString();
            }
            if (st.alive && !st.permissionGranted) {
                if (ShizukuBinderClient.requestPermission(ctx, REQUEST_SHIZUKU_PERMISSION)) {
                    res.put("ok", true);
                    res.put("action", "requested_binder_permission");
                    res.put("message", "已透過 Shizuku 送出授權視窗，請點選「一律允許」。");
                    return res.toString();
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    && ctx.checkSelfPermission(SHIZUKU_PERMISSION) != PackageManager.PERMISSION_GRANTED
                    && activity != null) {
                activity.runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            activity.requestPermissions(new String[]{SHIZUKU_PERMISSION}, REQUEST_SHIZUKU_PERMISSION);
                        } catch (Throwable ignored) {
                        }
                    }
                });
                res.put("ok", true);
                res.put("action", "requested_permission");
                res.put("message", "已發出 Shizuku 授權請求，請在系統彈窗中點選「一律允許」。");
                return res.toString();
            }
            Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(SHIZUKU_PACKAGE);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (activity != null) {
                    final Intent fIntent = launch;
                    activity.runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                activity.startActivity(fIntent);
                            } catch (Throwable ignored) {
                            }
                        }
                    });
                } else {
                    ctx.startActivity(launch);
                }
                res.put("ok", true);
                res.put("action", "opened_shizuku");
                res.put("message", "已開啟 Shizuku，請確認 Shizuku 服務已啟動並於「已授權的應用程式」允許 Antigravity Pro。");
                return res.toString();
            }
            res.put("ok", false);
            res.put("action", "failed");
            res.put("message", "無法開啟 Shizuku 授權畫面：" + st.detail);
        } catch (Exception e) {
            try {
                res.put("ok", false);
                res.put("message", e.getMessage());
            } catch (Exception ignored) {
            }
        }
        return res.toString();
    }

    public static String testRishJson(ShizukuBridge shizuku) {
        JSONObject res = new JSONObject();
        try {
            String out = shizuku != null ? shizuku.exec("id", 6) : "error: ShizukuBridge unavailable";
            boolean ok = out.contains("uid=2000") || out.contains("uid=0");
            res.put("ok", ok);
            res.put("output", out);
        } catch (Exception e) {
            try {
                res.put("ok", false);
                res.put("output", String.valueOf(e.getMessage()));
            } catch (Exception ignored) {
            }
        }
        return res.toString();
    }

    public static String repairEnvironmentJson(Context context) {
        JSONObject res = new JSONObject();
        try {
            String summary = EnvInstaller.repairEnvironment(context);
            PkgCheck check = runPkgSelftest(context);
            res.put("ok", check.ok);
            res.put("summary", summary);
            res.put("output", check.output);
        } catch (Exception e) {
            try {
                res.put("ok", false);
                res.put("summary", "error");
                res.put("output", String.valueOf(e.getMessage()));
            } catch (Exception ignored) {
            }
        }
        return res.toString();
    }

    /** Installs a missing CLI toolchain package via `$PREFIX/bin/pkg install -y <pkg>`. */
    public static String installToolJson(Context context, String toolName) {
        JSONObject res = new JSONObject();
        try {
            String key = toolName != null ? toolName.trim() : "";
            String pkgName = resolvePackageForTool(key);
            res.put("tool", key);
            if (pkgName == null) {
                res.put("ok", false);
                res.put("pkg", "");
                res.put("installed", false);
                res.put("version", "");
                res.put("output", "不支援的工具名稱：" + key);
                return res.toString();
            }
            res.put("pkg", pkgName);
            Context ctx = context.getApplicationContext();
            File prefix = EnvInstaller.prefix(ctx);
            File pkg = new File(prefix, "bin/pkg");
            if (!EnvInstaller.isInstalled(ctx) || !pkg.isFile()) {
                res.put("ok", false);
                res.put("installed", false);
                res.put("version", "");
                res.put("output", "內置執行環境或 pkg 尚未就緒，請先點擊「修復環境」");
                return res.toString();
            }
            CmdResult r;
            if (!com.agy.runtime.EnvInstallScheduler.tryBeginWork("installEnvTool:" + key, "installing-tool:" + key)) {
                res.put("ok", false);
                res.put("installed", false);
                res.put("version", "");
                res.put("output", "blockedByRestartHold");
                return res.toString();
            }
            JSONObject probed;
            try {
                synchronized (PKG_INSTALL_LOCK) {
                    r = runInPrefix(ctx, prefix, new String[]{pkg.getAbsolutePath(), "install", "-y", pkgName}, 300);
                    if (r.code == 0) {
                        File fixPaths = new File(prefix, "bin/agy-fix-paths");
                        if (fixPaths.isFile()) {
                            runInPrefix(ctx, prefix, new String[]{fixPaths.getAbsolutePath()}, 30);
                        }
                    }
                }
                probed = probeTool(ctx, prefix, key, versionArgForTool(key));
            } finally {
                com.agy.runtime.EnvInstallScheduler.endWork();
            }
            boolean installed = probed.optBoolean("installed", false);
            String out = r.output != null ? r.output : "";
            if (out.length() > 4000) {
                out = "...(truncated)...\n" + out.substring(out.length() - 4000);
            }
            res.put("ok", r.code == 0 && installed);
            res.put("installed", installed);
            res.put("version", probed.optString("version", ""));
            res.put("output", out);
        } catch (Exception e) {
            try {
                res.put("ok", false);
                res.put("installed", false);
                res.put("version", "");
                res.put("output", String.valueOf(e.getMessage()));
            } catch (Exception ignored) {
            }
        }
        return res.toString();
    }

    private static boolean isPackageInstalled(Context ctx, String pkg) {
        try {
            ctx.getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static boolean hasShizukuPermission(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        return ctx.checkSelfPermission(SHIZUKU_PERMISSION) == PackageManager.PERMISSION_GRANTED;
    }

    private static File findToolBinary(File prefix, String name) {
        File bin = new File(prefix, "bin/" + name);
        if (bin.exists()) {
            return bin;
        }
        if ("java".equals(name)) {
            File jvmRoot = new File(prefix, "lib/jvm");
            File[] jvms = jvmRoot.listFiles();
            if (jvms != null) {
                for (File jvm : jvms) {
                    File cand = new File(jvm, "bin/java");
                    if (jvm.isDirectory() && cand.exists()) {
                        return cand;
                    }
                }
            }
        }
        return null;
    }

    private static JSONObject probeTool(Context ctx, File prefix, String name, String arg) throws Exception {
        JSONObject obj = new JSONObject();
        obj.put("name", name);
        String pkgName = resolvePackageForTool(name);
        if (pkgName != null) {
            obj.put("pkg", pkgName);
        }
        File bin = findToolBinary(prefix, name);
        if (bin == null) {
            ToolProbePolicy.Result missing = ToolProbePolicy.classify(false, -1, "");
            obj.put("installed", missing.installed);
            obj.put("version", missing.version);
            return obj;
        }
        int timeoutSec = "gradle".equals(name) ? 8 : 4;
        CmdResult r = runInPrefix(ctx, prefix, new String[]{bin.getAbsolutePath(), arg}, timeoutSec);
        ToolProbePolicy.Result probed = ToolProbePolicy.classify(true, r.code, r.output);
        obj.put("installed", probed.installed);
        obj.put("version", probed.version);
        return obj;
    }

    private static String firstInterestingLine(String out) {
        return ToolProbePolicy.firstInterestingLine(out);
    }

    private static final class RootResult {
        final String status;
        final String detail;

        RootResult(String status, String detail) {
            this.status = status;
            this.detail = detail;
        }
    }

    private static RootResult probeRoot() {
        CmdResult ownId = runSimple(new String[]{"/system/bin/id", "-u"}, 2);
        if (ownId.code == 0 && "0".equals(ownId.output.trim())) {
            return new RootResult("authorized", "應用程式程序 uid=0");
        }
        String[] candidates = {"/system/bin/su", "/system/xbin/su", "/sbin/su",
                "/su/bin/su", "/vendor/bin/su", "/data/local/bin/su", "/data/local/xbin/su",
                "/debug_ramdisk/su", "/system/bin/.ext/.su"};
        String found = null;
        for (String path : candidates) {
            File f = new File(path);
            if (f.isFile() && f.canExecute()) { found = path; break; }
        }
        String executable = found == null ? "su" : found;
        CmdResult r = runSimple(new String[]{executable, "-c", "id"}, found == null ? 3 : 10);
        boolean authorized = r.code == 0 && r.output.matches("(?s).*\\buid=0\\b.*");
        boolean suDetected = found != null || r.code == 0;
        boolean rootOpen = "open".equals(runSimple(new String[]{"/system/bin/getprop", "persist.nemu.root_state"}, 2).output.trim());
        boolean adbRoot = "1".equals(runSimple(new String[]{"/system/bin/getprop", "service.adb.root"}, 2).output.trim());
        String status = RootStatusPolicy.classify(authorized, suDetected, r.code == -1 && r.output.contains("(timed out)"), rootOpen, adbRoot);
        if ("authorized".equals(status)) return new RootResult(status, executable + ": " + r.output.trim());
        if ("adb_only".equals(status)) return new RootResult(status,
                "ADB Root 通道可用（service.adb.root=1）；應用程式未取得 su 通道（與裝置未 Root 不同）");
        if ("detected".equals(status)) return new RootResult(status,
                "模擬器 Root 開關已開啟，應用程式尚無可用的 su 授權通道");
        if ("pending".equals(status)) return new RootResult(status, "su 授權檢查逾時，請檢查 Root 管理器授權");
        if ("denied".equals(status)) return new RootResult(status, "已偵測 su，但此應用程式尚未取得 Root 授權：" + r.output.trim());
        return new RootResult("unavailable", "目前應用程式可見範圍未找到 su；未確認可用的 Root 通道");
    }

    private static final class CmdResult {
        final int code;
        final String output;

        CmdResult(int code, String output) {
            this.code = code;
            this.output = output;
        }
    }

    private static CmdResult runInPrefix(Context ctx, File prefix, String[] cmd, int timeoutSec) {
        ProcessBuilder pb = new ProcessBuilder(cmd);
        File files = ctx.getFilesDir();
        pb.directory(files);
        pb.redirectErrorStream(true);
        Map<String, String> env = pb.environment();
        String prefixPath = prefix.getAbsolutePath();
        File runtimeBin = new File(files, "runtime/bin");
        env.put("PREFIX", prefixPath);
        PrefixSandboxEnv.applySandboxEnv(env, files, prefix);
        env.put("PATH", prefixPath + "/bin:" + runtimeBin.getAbsolutePath() + ":/system/bin");
        env.put("LD_LIBRARY_PATH", prefixPath + "/lib");
        File preload = new File(prefix, "lib/libtermux-exec.so");
        if (preload.isFile()) {
            env.put("LD_PRELOAD", preload.getAbsolutePath());
        } else {
            env.remove("LD_PRELOAD");
        }
        env.put("AGY_APPLICATION_ID", ctx.getPackageName());
        env.put("SSL_CERT_FILE", prefixPath + "/etc/tls/cert.pem");
        env.put("CURL_CA_BUNDLE", prefixPath + "/etc/tls/cert.pem");
        env.put("OPENSSL_CONF", prefixPath + "/etc/tls/openssl.cnf");
        File jvmRoot = new File(prefix, "lib/jvm");
        File[] jvms = jvmRoot.listFiles();
        if (jvms != null) {
            for (File jvm : jvms) {
                if (jvm.isDirectory() && new File(jvm, "bin/java").isFile()) {
                    env.put("JAVA_HOME", jvm.getAbsolutePath());
                    break;
                }
            }
        }
        return execProcess(pb, timeoutSec);
    }

    private static CmdResult runSimple(String[] cmd, int timeoutSec) {
        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.redirectErrorStream(true);
        return execProcess(pb, timeoutSec);
    }

    private static CmdResult execProcess(ProcessBuilder pb, int timeoutSec) {
        Process process = null;
        try {
            process = pb.start();
            final Process proc = process;
            final StringBuilder out = new StringBuilder();
            Thread reader = new Thread(new Runnable() {
                @Override
                public void run() {
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(proc.getInputStream()))) {
                        String line;
                        while ((line = br.readLine()) != null) {
                            synchronized (out) {
                                out.append(line).append('\n');
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }
            }, "DiagReader");
            reader.start();
            boolean finished = process.waitFor(timeoutSec, TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                reader.join(300);
                synchronized (out) {
                    return new CmdResult(-1, out.toString().trim() + " (timed out)");
                }
            }
            reader.join(500);
            synchronized (out) {
                return new CmdResult(process.exitValue(), out.toString().trim());
            }
        } catch (Exception e) {
            return new CmdResult(-1, String.valueOf(e.getMessage()));
        } finally {
            if (process != null) {
                process.destroyForcibly();
            }
        }
    }
}
