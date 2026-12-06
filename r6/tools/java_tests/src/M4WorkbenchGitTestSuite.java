import com.agy.util.Sha256;
import com.agy.workbench.WorkspaceGitBridge;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Pure-JVM M4 Read-Only Git & Diff Workbench Test Suite (Feature #16).
 * Creates and cleans up disposable temp workspaces and {@code git init} repos
 * exclusively inside {@code WorkDir}.
 */
public final class M4WorkbenchGitTestSuite {

    private static int passed = 0;
    private static int failed = 0;
    private static File workRoot;
    private static File hostGitBin;

    public static void main(String[] args) throws Exception {
        String scratchArg = args.length > 0 ? args[0] : System.getProperty("java.io.tmpdir");
        workRoot = new File(scratchArg, "m4_workbench_git_suite_" + System.currentTimeMillis());
        if (!workRoot.mkdirs() && !workRoot.isDirectory()) {
            throw new IOException("Cannot create test workRoot: " + workRoot);
        }
        hostGitBin = findHostGitBinary();
        if (hostGitBin == null) {
            throw new IllegalStateException("Host git binary not found in PATH — required for M4WorkbenchGitTestSuite");
        }
        System.out.println("=== M4 Pure-JVM Workbench Git & Diff Test Suite ===");
        System.out.println("WorkRoot: " + workRoot.getAbsolutePath());
        System.out.println("HostGit: " + hostGitBin.getAbsolutePath());

        try {
            runTest("M4WG_T01_GitUnavailableNeverFakesStatusAndFilesStillWork",
                    M4WorkbenchGitTestSuite::testGitUnavailableHonesty);
            runTest("M4WG_T02_RealGitInitStatusPorcelainZDiffAndLog",
                    M4WorkbenchGitTestSuite::testRealGitRepoStatusDiffLog);
            runTest("M4WG_T03_PathTraversalAndSymlinkEscapeRejected",
                    M4WorkbenchGitTestSuite::testPathTraversalAndSymlinkEscapeRejected);
            runTest("M4WG_T04_LargeFileAndDiffLazyThresholds",
                    M4WorkbenchGitTestSuite::testLargeFileAndDiffLazyThresholds);
            runTest("M4WG_T05_PreviewRevertBlastRadiusAndNonMutation",
                    M4WorkbenchGitTestSuite::testPreviewRevertBlastRadiusAndNonMutation);
        } finally {
            deleteTree(workRoot);
        }

        System.out.println("=== M4 Workbench Git Summary: passed=" + passed + " failed=" + failed + " ===");
        if (failed > 0) {
            System.exit(1);
        }
    }

    private interface ThrowingRunnable {
        void run() throws Exception;
    }

    private static void runTest(String name, ThrowingRunnable body) {
        try {
            body.run();
            passed++;
            System.out.println("[PASS] " + name);
        } catch (Throwable t) {
            failed++;
            System.out.println("[FAIL] " + name + ": " + t);
            t.printStackTrace(System.out);
        }
    }

    private static void assertTrue(boolean cond, String msg) {
        if (!cond) {
            throw new AssertionError(msg);
        }
    }

    private static void assertEquals(Object expected, Object actual, String msg) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError(msg + " (expected=" + expected + " actual=" + actual + ")");
        }
    }

    private static void writeUtf8(File file, String content) throws IOException {
        File parent = file.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("Cannot create parent: " + parent);
        }
        Files.write(file.toPath(), content.getBytes(StandardCharsets.UTF_8));
    }

    private static void testGitUnavailableHonesty() throws Exception {
        File repo = initTempGitRepo("t01_repo");
        writeUtf8(new File(repo, "hello.txt"), "line1\nline2\n");

        WorkspaceGitBridge missingGitBridge = new WorkspaceGitBridge(new File(workRoot, "nonexistent/git-bin"));

        JSONObject probe = new JSONObject(missingGitBridge.probeCapabilitiesJson(repo.getAbsolutePath()));
        assertTrue(probe.getBoolean("ok"), "probe must return ok=true envelope");
        assertTrue(!probe.getBoolean("gitAvailable"), "gitAvailable must be false when binary missing");
        assertEquals("GIT_UNAVAILABLE", probe.getString("capability"), "capability must be GIT_UNAVAILABLE");
        assertTrue(!probe.getBoolean("isGitRepo"), "isGitRepo must be false when git unavailable");

        JSONObject status = new JSONObject(missingGitBridge.getGitStatusJson(repo.getAbsolutePath()));
        assertTrue(!status.getBoolean("gitAvailable"), "status gitAvailable must be false");
        assertEquals("GIT_UNAVAILABLE", status.getString("capability"), "status capability must be GIT_UNAVAILABLE");
        assertEquals(0, status.getJSONArray("entries").length(), "no faked git status entries");

        JSONObject diff = new JSONObject(missingGitBridge.getGitDiffJson(repo.getAbsolutePath(), "hello.txt", false, 0));
        assertEquals("GIT_UNAVAILABLE", diff.getString("capability"), "diff capability must be GIT_UNAVAILABLE");

        JSONObject log = new JSONObject(missingGitBridge.getGitLogJson(repo.getAbsolutePath(), 10));
        assertEquals("GIT_UNAVAILABLE", log.getString("capability"), "log capability must be GIT_UNAVAILABLE");

        // Pure-Java file listing and file reading MUST still work without git
        JSONObject listed = new JSONObject(missingGitBridge.listWorkspaceFilesJson(repo.getAbsolutePath(), "", 100));
        assertTrue(listed.getBoolean("ok"), "listWorkspaceFilesJson must work even without git");
        assertTrue(listed.getJSONArray("entries").length() >= 1, "should list files in workspace");

        JSONObject read = new JSONObject(missingGitBridge.readFileWindowJson(repo.getAbsolutePath(), "hello.txt", 0, 10, false));
        assertTrue(read.getBoolean("ok"), "readFileWindowJson must work even without git");
        assertEquals("line1\nline2", read.getString("content"), "file content must match");
    }

    private static void testRealGitRepoStatusDiffLog() throws Exception {
        WorkspaceGitBridge bridge = new WorkspaceGitBridge(hostGitBin);

        // Non-git directory check
        File nonGitDir = new File(workRoot, "t02_plain");
        nonGitDir.mkdirs();
        JSONObject nonGitProbe = new JSONObject(bridge.probeCapabilitiesJson(nonGitDir.getAbsolutePath()));
        assertTrue(nonGitProbe.getBoolean("ok"), "non-git probe ok");
        assertTrue(nonGitProbe.getBoolean("gitAvailable"), "gitAvailable must be true");
        assertEquals("NOT_A_GIT_REPO", nonGitProbe.getString("capability"), "capability must be NOT_A_GIT_REPO");
        assertTrue(!nonGitProbe.getBoolean("isGitRepo"), "isGitRepo must be false");

        // Real git init temp repo
        File repo = initTempGitRepo("t02_repo");
        writeUtf8(new File(repo, "a.txt"), "alpha\nbeta\ngamma\n");
        writeUtf8(new File(repo, "dir/b.txt"), "inside dir\n");
        runHostGit(repo, "add", ".");
        runHostGit(repo, "commit", "-m", "Initial commit");

        JSONObject probe = new JSONObject(bridge.probeCapabilitiesJson(repo.getAbsolutePath()));
        assertTrue(probe.getBoolean("gitAvailable"), "gitAvailable must be true");
        assertEquals("OK", probe.getString("capability"), "capability must be OK");
        assertTrue(probe.getBoolean("isGitRepo"), "isGitRepo must be true");
        assertTrue(!probe.optString("branch", "").isEmpty(), "branch must be non-empty");

        // Modify a.txt, add file with spaces, and add file with shell metacharacters
        writeUtf8(new File(repo, "a.txt"), "alpha\nbeta-modified\ngamma\nadded-line\n");
        writeUtf8(new File(repo, "space name.txt"), "spaces ok\n");
        String metacharName = "; echo PWNED.txt";
        writeUtf8(new File(repo, metacharName), "safe literal filename\n");

        JSONObject status = new JSONObject(bridge.getGitStatusJson(repo.getAbsolutePath()));
        assertEquals("OK", status.getString("capability"), "status capability OK");
        JSONArray entries = status.getJSONArray("entries");
        boolean foundA = false;
        boolean foundSpace = false;
        boolean foundMeta = false;
        for (int i = 0; i < entries.length(); i++) {
            JSONObject e = entries.getJSONObject(i);
            String p = e.getString("path");
            String code = e.getString("code");
            if ("a.txt".equals(p)) {
                foundA = true;
                assertEquals(" M", code, "a.txt must be unstaged modified");
            } else if ("space name.txt".equals(p)) {
                foundSpace = true;
                assertEquals("??", code, "space name.txt must be untracked");
            } else if (metacharName.equals(p)) {
                foundMeta = true;
                assertEquals("??", code, "metachar filename must be preserved literally");
            }
        }
        assertTrue(foundA, "a.txt missing in status");
        assertTrue(foundSpace, "space name.txt missing in status");
        assertTrue(foundMeta, "shell metachar filename missing in status");
        assertTrue(!new File(repo, "PWNED.txt").exists(), "shell injection must NOT execute");

        // Unstaged diff on a.txt
        JSONObject unstagedDiff = new JSONObject(bridge.getGitDiffJson(repo.getAbsolutePath(), "a.txt", false, 0));
        assertEquals("OK", unstagedDiff.getString("capability"), "diff OK");
        assertTrue(unstagedDiff.getString("diff").contains("-beta"), "diff must contain -beta");
        assertTrue(unstagedDiff.getString("diff").contains("+beta-modified"), "diff must contain +beta-modified");
        assertTrue(!unstagedDiff.getBoolean("truncated"), "small diff must not be truncated");

        // Stage a.txt and verify staged diff
        runHostGit(repo, "add", "a.txt");
        JSONObject stagedDiff = new JSONObject(bridge.getGitDiffJson(repo.getAbsolutePath(), "a.txt", true, 0));
        assertTrue(stagedDiff.getString("diff").contains("+added-line"), "staged diff must contain +added-line");

        // Git log verification (including limit clamping)
        JSONObject log = new JSONObject(bridge.getGitLogJson(repo.getAbsolutePath(), 999));
        assertEquals("OK", log.getString("capability"), "log OK");
        JSONArray commits = log.getJSONArray("commits");
        assertEquals(1, commits.length(), "should have 1 commit");
        JSONObject c0 = commits.getJSONObject(0);
        assertEquals("Initial commit", c0.getString("subject"), "commit subject");
        assertEquals("Test User", c0.getString("authorName"), "authorName");
        assertTrue(c0.getString("hash").length() == 40, "full SHA-1 commit hash");
    }

    private static void testPathTraversalAndSymlinkEscapeRejected() throws Exception {
        WorkspaceGitBridge bridge = new WorkspaceGitBridge(hostGitBin);
        File repo = initTempGitRepo("t03_repo");
        writeUtf8(new File(repo, "inside.txt"), "safe\n");
        runHostGit(repo, "add", ".");
        runHostGit(repo, "commit", "-m", "commit");

        File outsideDir = new File(workRoot, "t03_outside");
        outsideDir.mkdirs();
        File outsideFile = new File(outsideDir, "secret.txt");
        writeUtf8(outsideFile, "TOP SECRET\n");

        String[] badRelPaths = new String[]{
                "../t03_outside/secret.txt",
                "sub/../../t03_outside/secret.txt",
                "/etc/passwd",
                "\\Windows\\win.ini",
                "C:\\Windows\\win.ini",
                "inside\0.txt"
        };
        for (String bad : badRelPaths) {
            JSONObject rRead = new JSONObject(bridge.readFileWindowJson(repo.getAbsolutePath(), bad, 0, 10, false));
            assertTrue(!rRead.getBoolean("ok"), "readFileWindow must reject traversal/escape: " + bad);

            JSONObject rList = new JSONObject(bridge.listWorkspaceFilesJson(repo.getAbsolutePath(), bad, 50));
            assertTrue(!rList.getBoolean("ok"), "listWorkspaceFiles must reject traversal/escape: " + bad);

            JSONObject rDiff = new JSONObject(bridge.getGitDiffJson(repo.getAbsolutePath(), bad, false, 0));
            assertTrue(!rDiff.getBoolean("ok"), "getGitDiff must reject traversal/escape: " + bad);

            JSONObject rRev = new JSONObject(bridge.previewRevertJson(
                    repo.getAbsolutePath(), new JSONArray().put(bad).toString()));
            assertTrue(!rRev.getBoolean("ok"), "previewRevert must reject traversal/escape: " + bad);
        }

        // Symlink / Windows NTFS junction escape test
        File linkDir = new File(repo, "escape_dir");
        if (tryCreateDirLink(linkDir, outsideDir)) {
            JSONObject rSymlinkRead = new JSONObject(bridge.readFileWindowJson(
                    repo.getAbsolutePath(), "escape_dir/secret.txt", 0, 10, false));
            assertTrue(!rSymlinkRead.getBoolean("ok"), "readFileWindow must reject escaping symlink/junction");
            assertEquals("ERR_PATH_OUTSIDE_WORKSPACE", rSymlinkRead.getString("errorCode"),
                    "symlink escape must fail with ERR_PATH_OUTSIDE_WORKSPACE");

            JSONObject rListRoot = new JSONObject(bridge.listWorkspaceFilesJson(repo.getAbsolutePath(), "", 100));
            JSONArray entries = rListRoot.getJSONArray("entries");
            for (int i = 0; i < entries.length(); i++) {
                assertTrue(!"escape_dir".equals(entries.getJSONObject(i).getString("name")),
                        "listWorkspaceFiles must omit escaping symlink/junction");
            }
        }
    }

    private static void testLargeFileAndDiffLazyThresholds() throws Exception {
        WorkspaceGitBridge bridge = new WorkspaceGitBridge(hostGitBin);
        File repo = initTempGitRepo("t04_repo");

        // Build file > PREVIEW_MAX_LINES (2500 lines) and > PREVIEW_MAX_BYTES (~300 KiB)
        StringBuilder sb = new StringBuilder();
        String pad = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        for (int i = 0; i < 2500; i++) {
            sb.append("LINE_").append(i).append("_").append(pad).append('\n');
        }
        File bigFile = new File(repo, "big.txt");
        writeUtf8(bigFile, sb.toString());
        assertTrue(bigFile.length() > WorkspaceGitBridge.PREVIEW_MAX_BYTES, "big.txt must exceed PREVIEW_MAX_BYTES");

        runHostGit(repo, "add", "big.txt");
        runHostGit(repo, "commit", "-m", "Add big file");

        // Default read -> lazyRequired=true, truncated=true
        JSONObject defRead = new JSONObject(bridge.readFileWindowJson(repo.getAbsolutePath(), "big.txt", 0, 0, false));
        assertTrue(defRead.getBoolean("ok"), "default big read ok");
        assertTrue(defRead.getBoolean("truncated"), "default big read must be truncated");
        assertTrue(defRead.getBoolean("lazyRequired"), "default big read must set lazyRequired=true");
        assertEquals(2500, defRead.getInt("totalLines"), "totalLines must be 2500");
        assertTrue(defRead.getInt("linesReturned") <= WorkspaceGitBridge.PREVIEW_MAX_LINES,
                "linesReturned bounded by PREVIEW_MAX_LINES");

        // Paginated read starting at line 2100
        JSONObject pageRead = new JSONObject(bridge.readFileWindowJson(repo.getAbsolutePath(), "big.txt", 2100, 50, false));
        assertTrue(pageRead.getBoolean("ok"), "page read ok");
        assertEquals(2100, pageRead.getInt("linesOffset"), "linesOffset");
        assertEquals(50, pageRead.getInt("linesReturned"), "linesReturned");
        assertTrue(pageRead.getString("content").startsWith("LINE_2100_"), "page content starts at LINE_2100");

        // forceFull=true -> full content, lazyRequired=false, truncated=false
        JSONObject fullRead = new JSONObject(bridge.readFileWindowJson(repo.getAbsolutePath(), "big.txt", 0, 0, true));
        assertTrue(fullRead.getBoolean("ok"), "full read ok");
        assertTrue(!fullRead.getBoolean("truncated"), "forceFull must not truncate 350KiB file");
        assertTrue(!fullRead.getBoolean("lazyRequired"), "forceFull must set lazyRequired=false");
        assertEquals(2500, fullRead.getInt("linesReturned"), "forceFull must return all 2500 lines");

        // Modify big.txt and test bounded git diff truncation
        StringBuilder modified = new StringBuilder(sb.length());
        for (int i = 0; i < 2500; i++) {
            modified.append("MOD_").append(i).append("_").append(pad).append('\n');
        }
        writeUtf8(bigFile, modified.toString());

        JSONObject smallCapDiff = new JSONObject(bridge.getGitDiffJson(repo.getAbsolutePath(), "big.txt", false, 4096));
        assertTrue(smallCapDiff.getBoolean("ok"), "capped diff ok");
        assertTrue(smallCapDiff.getBoolean("truncated"), "diff > 4096 bytes must set truncated=true");
        assertTrue(smallCapDiff.getBoolean("lazyRequired"), "diff > 4096 bytes must set lazyRequired=true");
        assertTrue(smallCapDiff.getInt("totalBytes") > 4096, "totalBytes must report full diff size");
    }

    private static void testPreviewRevertBlastRadiusAndNonMutation() throws Exception {
        WorkspaceGitBridge bridge = new WorkspaceGitBridge(hostGitBin);
        File repo = initTempGitRepo("t05_repo");
        File fileA = new File(repo, "a.txt");
        File fileB = new File(repo, "b.txt");
        writeUtf8(fileA, "one\ntwo\nthree\n");
        writeUtf8(fileB, "keep\n");
        runHostGit(repo, "add", ".");
        runHostGit(repo, "commit", "-m", "Base commit");

        // Modify a.txt in working tree
        writeUtf8(fileA, "one\ntwo-changed\nthree\nfour-added\n");
        String shaBefore = Sha256.of(fileA);
        String bShaBefore = Sha256.of(fileB);

        // Whole-workspace / empty / wildcard targets MUST be blocked
        String[] blockedTargets = new String[]{
                "[]",
                "[\"\"]",
                "[\".\"]",
                "[\"./\"]",
                "[\"*\"]",
                "[\"**\"]",
                "[\"a.txt\", \".\"]",
                "[\"src/*\"]"
        };
        for (String payload : blockedTargets) {
            JSONObject blocked = new JSONObject(bridge.previewRevertJson(repo.getAbsolutePath(), payload));
            assertTrue(!blocked.getBoolean("ok"), "whole-workspace target must be blocked: " + payload);
            assertTrue(blocked.optBoolean("wholeWorkspaceBlocked", false),
                    "wholeWorkspaceBlocked must be true for: " + payload);
        }

        // Single-file previewRevert must compute exact blast radius without mutating fileA or fileB
        JSONObject preview = new JSONObject(bridge.previewRevertJson(
                repo.getAbsolutePath(), new JSONArray().put("a.txt").toString()));
        assertTrue(preview.getBoolean("ok"), "single-file previewRevert must succeed: " + preview);
        assertTrue(preview.getBoolean("wholeWorkspaceBlocked"), "wholeWorkspaceBlocked guard flag");
        assertTrue(preview.getBoolean("requiresConfirmation"), "requiresConfirmation must be true");
        assertEquals(1, preview.getInt("blastRadiusCount"), "blastRadiusCount must be 1");
        assertTrue(preview.getInt("totalLinesAffected") >= 3, "totalLinesAffected must reflect delta");

        JSONArray previews = preview.getJSONArray("previews");
        assertEquals(1, previews.length(), "previews length must be 1");
        JSONObject p0 = previews.getJSONObject(0);
        assertEquals("a.txt", p0.getString("path"), "preview path");
        assertEquals(" M", p0.getString("status"), "preview status");
        assertTrue(p0.getString("diff").contains("+two-changed"), "preview diff contains working tree change");

        assertEquals(shaBefore, Sha256.of(fileA), "previewRevert MUST NOT mutate target file");
        assertEquals(bShaBefore, Sha256.of(fileB), "previewRevert MUST NOT mutate sibling file");
    }

    // ---- Host Git Helpers (temp repo only) ----

    private static File initTempGitRepo(String name) throws Exception {
        File repo = new File(workRoot, name);
        if (!repo.mkdirs() && !repo.isDirectory()) {
            throw new IOException("Cannot create temp repo: " + repo);
        }
        runHostGit(repo, "init");
        runHostGit(repo, "config", "user.email", "test@example.invalid");
        runHostGit(repo, "config", "user.name", "Test User");
        return repo;
    }

    private static void runHostGit(File cwd, String... args) throws Exception {
        List<String> cmd = new ArrayList<String>();
        cmd.add(hostGitBin.getAbsolutePath());
        cmd.addAll(Arrays.asList(args));
        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.directory(cwd);
        pb.redirectErrorStream(true);
        pb.environment().put("GIT_TERMINAL_PROMPT", "0");
        Process proc = pb.start();
        StringBuilder out = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(proc.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                out.append(line).append('\n');
            }
        }
        boolean done = proc.waitFor(10, TimeUnit.SECONDS);
        if (!done) {
            proc.destroyForcibly();
            throw new IOException("Host git timed out: " + cmd);
        }
        if (proc.exitValue() != 0) {
            throw new IOException("Host git failed (" + proc.exitValue() + "): " + cmd + "\n" + out);
        }
    }

    private static File findHostGitBinary() {
        String pathEnv = System.getenv("PATH");
        if (pathEnv != null) {
            boolean isWin = File.separatorChar == '\\';
            for (String dir : pathEnv.split(Pattern.quote(File.pathSeparator))) {
                if (dir == null || dir.trim().isEmpty()) {
                    continue;
                }
                if (isWin) {
                    File exe = new File(dir, "git.exe");
                    if (exe.isFile()) {
                        return exe;
                    }
                }
                File bin = new File(dir, "git");
                if (bin.isFile()) {
                    return bin;
                }
            }
        }
        for (String fallback : new String[]{"/usr/bin/git", "/bin/git", "/usr/local/bin/git"}) {
            File f = new File(fallback);
            if (f.isFile()) {
                return f;
            }
        }
        return null;
    }

    private static boolean tryCreateDirLink(File link, File target) {
        try {
            Path p = Files.createSymbolicLink(link.toPath(), target.toPath());
            return Files.exists(p);
        } catch (Throwable ignored) {
        }
        if (File.separatorChar == '\\') {
            try {
                Process proc = new ProcessBuilder(
                        "cmd", "/c", "mklink", "/J", link.getAbsolutePath(), target.getAbsolutePath()
                ).redirectErrorStream(true).start();
                return proc.waitFor() == 0 && link.exists();
            } catch (Throwable ignored) {
            }
        }
        return false;
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) {
            return;
        }
        if (Files.isSymbolicLink(f.toPath())) {
            f.delete();
            return;
        }
        if (f.isDirectory()) {
            try {
                if (!f.getAbsolutePath().equals(f.getCanonicalPath())) {
                    f.delete();
                    return;
                }
            } catch (IOException ignored) {
            }
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) {
                    deleteTree(c);
                }
            }
        }
        f.delete();
    }
}
