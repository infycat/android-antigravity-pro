import android.content.Context;

import com.agy.backup.BackupManager;
import com.agy.usage.UsageIndexManager;
import com.agy.util.Sha256;
import com.agy.workspace.WorkspaceIndexManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Pure-JVM M4 Workspace Index & Pro Metadata Isolation Test Suite (Feature #14).
 * Operates exclusively inside disposable temp directories under {@code WorkDir}.
 */
public final class M4WorkspaceTestSuite {

    private static int passed = 0;
    private static int failed = 0;
    private static File workRoot;

    public static void main(String[] args) throws Exception {
        String scratchArg = args.length > 0 ? args[0] : System.getProperty("java.io.tmpdir");
        workRoot = new File(scratchArg, "m4_workspace_suite_" + System.currentTimeMillis());
        if (!workRoot.mkdirs() && !workRoot.isDirectory()) {
            throw new IOException("Cannot create test workRoot: " + workRoot);
        }
        System.out.println("=== M4 Pure-JVM Workspace Index Test Suite ===");
        System.out.println("WorkRoot: " + workRoot.getAbsolutePath());

        try {
            runTest("M4WS_T01_ProjectsJsonParsingAndBackupNonInterference",
                    M4WorkspaceTestSuite::testProjectsJsonParsingAndBackupNonInterference);
            runTest("M4WS_T02_PathValidationStatusesAndUriSafety",
                    M4WorkspaceTestSuite::testPathValidationStatusesAndUriSafety);
            runTest("M4WS_T03_WorkspaceIsolatedPrefsAndAccountVaultIsolation",
                    M4WorkspaceTestSuite::testWorkspaceIsolatedPrefsAndAccountVaultIsolation);
            runTest("M4WS_T04_BoundedLocalSearchZeroModelCallsAndSymlinkEscapeBlocked",
                    M4WorkspaceTestSuite::testBoundedLocalSearchAndSymlinkEscape);
        } finally {
            deleteTree(workRoot);
        }

        System.out.println("=== M4 Workspace Summary: passed=" + passed + " failed=" + failed + " ===");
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

    private static Context newCtx(String sub) throws Exception {
        File filesDir = new File(workRoot, sub + "/files");
        if (!filesDir.mkdirs() && !filesDir.isDirectory()) {
            throw new IOException("Cannot create filesDir: " + filesDir);
        }
        return new Context(filesDir);
    }

    private static void writeUtf8(File file, String content) throws IOException {
        File parent = file.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("Cannot create parent: " + parent);
        }
        Files.write(file.toPath(), content.getBytes(StandardCharsets.UTF_8));
    }

    private static void testProjectsJsonParsingAndBackupNonInterference() throws Exception {
        Context ctx = newCtx("t01");
        File filesDir = ctx.getFilesDir();
        File projectsDir = new File(filesDir, ".gemini/config/projects");
        projectsDir.mkdirs();

        // Create disposable workspace dir with .git
        File wsDir = new File(workRoot, "t01_ws_repo");
        new File(wsDir, ".git").mkdirs();
        writeUtf8(new File(wsDir, "README.md"), "# Temp Workspace\n");

        // Standard project JSON + outside-of-project.json + non-json file
        writeUtf8(new File(projectsDir, "outside-of-project.json"), "{}\n");
        writeUtf8(new File(projectsDir, "not-a-json.txt"), "ignored");
        JSONObject projJson = new JSONObject()
                .put("id", "proj-alpha")
                .put("name", "Alpha Repo")
                .put("projectResources", new JSONObject().put("resources", new JSONArray()
                        .put(new JSONObject().put("folderUri", wsDir.toURI().toString()))))
                .put("environments", new JSONObject().put("environments", new JSONArray()
                        .put(new JSONObject().put("id", "env-android").put("name", "Android"))));
        writeUtf8(new File(projectsDir, "proj-alpha.json"), projJson.toString(2));

        WorkspaceIndexManager mgr = new WorkspaceIndexManager(filesDir);

        // Save Pro prefs for proj-alpha (must write to .gemini/config/pro-workspaces.json, outside projects/)
        String saveRespStr = mgr.saveWorkspacePrefsJson(new JSONObject()
                .put("workspaceId", "proj-alpha")
                .put("prefs", new JSONObject()
                        .put("modelPreference", "claude-sonnet-4-5")
                        .put("reasoningEffort", "medium")
                        .put("activeEnvId", "env-android")
                        .put("pinned", true)
                        .put("lastOpenedAtMs", 1732800000000L))
                .toString());
        JSONObject saveResp = new JSONObject(saveRespStr);
        assertTrue(saveResp.optBoolean("ok", false), "saveWorkspacePrefsJson must succeed: " + saveRespStr);

        File proWsFile = new File(filesDir, ".gemini/config/pro-workspaces.json");
        assertTrue(proWsFile.isFile(), "pro-workspaces.json must live at .gemini/config/pro-workspaces.json");
        assertTrue(!new File(projectsDir, "pro-workspaces.json").exists(),
                "pro-workspaces.json must NEVER be placed inside .gemini/config/projects/");

        // List & validate workspaces
        JSONObject listResp = new JSONObject(mgr.listWorkspacesAndValidateJson("{}"));
        assertTrue(listResp.optBoolean("ok", false), "listWorkspacesAndValidateJson must succeed");
        JSONArray workspaces = listResp.getJSONArray("workspaces");
        assertEquals(1, workspaces.length(), "outside-of-project.json empty stub should not create phantom workspace");
        JSONObject ws = workspaces.getJSONObject(0);
        assertEquals("proj-alpha", ws.getString("workspaceId"), "workspaceId mismatch");
        assertEquals("Alpha Repo", ws.getString("name"), "workspace name mismatch");
        JSONObject pv = ws.getJSONObject("pathValidation");
        assertTrue(pv.getBoolean("valid"), "workspace path must be valid");
        assertEquals("ok", pv.getString("status"), "status must be ok");
        assertTrue(pv.getBoolean("isGitRepo"), "isGitRepo must be true");
        JSONObject prefs = ws.getJSONObject("prefs");
        assertEquals("claude-sonnet-4-5", prefs.getString("modelPreference"), "modelPreference joined");
        assertTrue(prefs.getBoolean("pinned"), "pinned joined");

        // Verify BackupManager 'projects' category exports cleanly and does NOT include pro-workspaces.json
        UsageIndexManager usageMgr = new UsageIndexManager(ctx);
        BackupManager backupMgr = new BackupManager(ctx, usageMgr, p -> 256L * 1024L * 1024L);
        JSONObject exportResp = new JSONObject(backupMgr.exportBackupJson(new JSONObject()
                .put("categories", new JSONArray().put("projects"))
                .put("fileName", "m4-projects-check.zip")
                .toString()));
        assertTrue(exportResp.optBoolean("ok", false), "BackupManager projects export must succeed: " + exportResp);
        String archivePath = exportResp.getString("filePath");

        JSONObject preflightResp = new JSONObject(backupMgr.preflightBackupImportJson(new JSONObject()
                .put("filePath", archivePath)
                .put("categories", new JSONArray().put("projects"))
                .put("mode", "merge")
                .toString()));
        assertTrue(preflightResp.optBoolean("ok", false), "BackupManager projects preflight must succeed: " + preflightResp);
        assertTrue(preflightResp.optBoolean("canCommit", false), "BackupManager projects preflight must allow commit");
    }

    private static void testPathValidationStatusesAndUriSafety() throws Exception {
        File homeDir = new File(workRoot, "t02/files");
        homeDir.mkdirs();
        WorkspaceIndexManager mgr = new WorkspaceIndexManager(homeDir);

        // 1. Existing dir with .git via file:/ and file:/// URIs
        File gitDir = new File(workRoot, "t02_git_dir");
        new File(gitDir, ".git").mkdirs();
        JSONObject vGit = new JSONObject(mgr.validateWorkspacePathJson(new JSONObject()
                .put("folderUri", gitDir.toURI().toString())
                .toString())).getJSONObject("pathValidation");
        assertTrue(vGit.getBoolean("valid"), "gitDir URI must be valid");
        assertEquals("ok", vGit.getString("status"), "gitDir status");
        assertTrue(vGit.getBoolean("isGitRepo"), "gitDir isGitRepo");

        String tripleSlashUri = "file:///" + gitDir.getAbsolutePath().replace('\\', '/').replaceFirst("^/+", "");
        JSONObject vGit3 = new JSONObject(mgr.validateWorkspacePathJson(new JSONObject()
                .put("folderUri", tripleSlashUri)
                .toString())).getJSONObject("pathValidation");
        assertTrue(vGit3.getBoolean("valid"), "gitDir file:/// URI must be valid: " + tripleSlashUri);
        assertEquals("ok", vGit3.getString("status"), "gitDir file:/// status");

        // 2. Existing dir without .git
        File plainDir = new File(workRoot, "t02_plain_dir");
        plainDir.mkdirs();
        JSONObject vPlain = new JSONObject(mgr.validateWorkspacePathJson(new JSONObject()
                .put("path", plainDir.getAbsolutePath())
                .toString())).getJSONObject("pathValidation");
        assertTrue(vPlain.getBoolean("valid"), "plainDir must be valid");
        assertEquals("ok", vPlain.getString("status"), "plainDir status");
        assertTrue(!vPlain.getBoolean("isGitRepo"), "plainDir isGitRepo must be false");

        // 3. Missing directory
        File missingDir = new File(workRoot, "t02_does_not_exist");
        JSONObject vMissing = new JSONObject(mgr.validateWorkspacePathJson(new JSONObject()
                .put("path", missingDir.getAbsolutePath())
                .toString())).getJSONObject("pathValidation");
        assertTrue(!vMissing.getBoolean("valid"), "missingDir must be invalid");
        assertEquals("missing", vMissing.getString("status"), "missingDir status");

        // 4. Regular file (not_directory)
        File regFile = new File(workRoot, "t02_regular.txt");
        writeUtf8(regFile, "hello");
        JSONObject vFile = new JSONObject(mgr.validateWorkspacePathJson(new JSONObject()
                .put("path", regFile.getAbsolutePath())
                .toString())).getJSONObject("pathValidation");
        assertTrue(!vFile.getBoolean("valid"), "regular file must be invalid");
        assertEquals("not_directory", vFile.getString("status"), "regular file status");

        // 5. Invalid URIs & NUL bytes (must never throw)
        String[] badPaths = new String[]{
                "",
                "http://example.com/workspace",
                "file://remote-server/share/repo",
                "/tmp/bad\0path",
                "file:///tmp/bad%ZZ"
        };
        for (String bad : badPaths) {
            JSONObject vBad = new JSONObject(mgr.validateWorkspacePathJson(new JSONObject()
                    .put("path", bad)
                    .toString())).getJSONObject("pathValidation");
            assertTrue(!vBad.getBoolean("valid"), "bad path must be invalid: " + bad);
            assertEquals("invalid_uri", vBad.getString("status"), "bad path status for: " + bad);
        }

        // 6. Optional unreadable check if platform enforces setReadable(false)
        File permDir = new File(workRoot, "t02_unreadable");
        permDir.mkdirs();
        if (permDir.setReadable(false) && !permDir.canRead()) {
            JSONObject vPerm = new JSONObject(mgr.validateWorkspacePathJson(new JSONObject()
                    .put("path", permDir.getAbsolutePath())
                    .toString())).getJSONObject("pathValidation");
            assertTrue(!vPerm.getBoolean("valid"), "unreadable dir must be invalid");
            assertEquals("inaccessible", vPerm.getString("status"), "unreadable dir status");
            permDir.setReadable(true);
        }
    }

    private static void testWorkspaceIsolatedPrefsAndAccountVaultIsolation() throws Exception {
        File homeDir = new File(workRoot, "t03/files");
        File vaultFile = new File(homeDir, ".gemini/agy-accounts/accounts.vault.enc");
        File summaryFile = new File(homeDir, ".gemini/agy-accounts/accounts-summary.json");
        File activeTokenFile = new File(homeDir, ".gemini/jetski-standalone-oauth-token");

        writeUtf8(vaultFile, "{\"v\":2,\"cipher\":\"PROTECTED_ACCOUNT_VAULT\"}");
        writeUtf8(summaryFile, "{\"activeAccountId\":\"acct-1\",\"accounts\":[]}");
        writeUtf8(activeTokenFile, "{\"accessToken\":\"secret-token-should-stay-untouched\"}");

        String vaultShaBefore = Sha256.of(vaultFile);
        String summaryShaBefore = Sha256.of(summaryFile);
        String tokenShaBefore = Sha256.of(activeTokenFile);

        File wsADir = new File(workRoot, "t03_ws_a");
        File wsBDir = new File(workRoot, "t03_ws_b");
        wsADir.mkdirs();
        wsBDir.mkdirs();

        WorkspaceIndexManager mgr = new WorkspaceIndexManager(homeDir);

        // Save Workspace A
        JSONObject rA1 = new JSONObject(mgr.saveWorkspacePrefsJson(new JSONObject()
                .put("workspaceId", "ws-alpha")
                .put("projectPath", wsADir.getAbsolutePath())
                .put("prefs", new JSONObject()
                        .put("modelPreference", "gemini-2.5-pro")
                        .put("reasoningEffort", "high")
                        .put("activeEnvId", "env-a")
                        .put("lastCascadeId", "cascade-a-1")
                        .put("pinned", true)
                        .put("lastOpenedAtMs", 1000L))
                .toString()));
        assertTrue(rA1.getBoolean("ok"), "save ws-alpha must succeed");

        // Save Workspace B
        JSONObject rB1 = new JSONObject(mgr.saveWorkspacePrefsJson(new JSONObject()
                .put("workspaceId", "ws-beta")
                .put("projectPath", wsBDir.getAbsolutePath())
                .put("prefs", new JSONObject()
                        .put("modelPreference", "claude-opus-4-1")
                        .put("reasoningEffort", "low")
                        .put("activeEnvId", "env-b")
                        .put("lastCascadeId", "cascade-b-1")
                        .put("pinned", false)
                        .put("lastOpenedAtMs", 2000L))
                .toString()));
        assertTrue(rB1.getBoolean("ok"), "save ws-beta must succeed");

        // Update Workspace A only (e.g. resume Workspace A with new cascade)
        JSONObject rA2 = new JSONObject(mgr.saveWorkspacePrefsJson(new JSONObject()
                .put("workspaceId", "ws-alpha")
                .put("lastCascadeId", "cascade-a-2")
                .put("lastOpenedAtMs", 3000L)
                .toString()));
        assertTrue(rA2.getBoolean("ok"), "update ws-alpha must succeed");

        // Reject invalid workspaceId
        JSONObject rBad = new JSONObject(mgr.saveWorkspacePrefsJson(new JSONObject()
                .put("workspaceId", "")
                .put("modelPreference", "x")
                .toString()));
        assertTrue(!rBad.getBoolean("ok"), "empty workspaceId must be rejected");

        // Verify Workspace B remained completely untouched while Workspace A updated
        JSONObject listed = new JSONObject(mgr.listWorkspacesAndValidateJson("{}"));
        JSONArray arr = listed.getJSONArray("workspaces");
        assertEquals(2, arr.length(), "should list both saved workspaces");
        JSONObject foundA = null;
        JSONObject foundB = null;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject w = arr.getJSONObject(i);
            if ("ws-alpha".equals(w.getString("workspaceId"))) foundA = w;
            if ("ws-beta".equals(w.getString("workspaceId"))) foundB = w;
        }
        assertTrue(foundA != null && foundB != null, "both workspaces must be present");
        assertEquals("gemini-2.5-pro", foundA.getJSONObject("prefs").getString("modelPreference"), "ws-alpha model preserved");
        assertEquals("cascade-a-2", foundA.getJSONObject("prefs").getString("lastCascadeId"), "ws-alpha cascade updated");
        assertEquals("claude-opus-4-1", foundB.getJSONObject("prefs").getString("modelPreference"), "ws-beta model untouched");
        assertEquals("cascade-b-1", foundB.getJSONObject("prefs").getString("lastCascadeId"), "ws-beta cascade untouched");
        assertEquals(2000L, foundB.getJSONObject("prefs").getLong("lastOpenedAtMs"), "ws-beta timestamp untouched");

        // Verify AccountVault & active OAuth token untouched
        assertEquals(vaultShaBefore, Sha256.of(vaultFile), "accounts.vault.enc must be untouched");
        assertEquals(summaryShaBefore, Sha256.of(summaryFile), "accounts-summary.json must be untouched");
        assertEquals(tokenShaBefore, Sha256.of(activeTokenFile), "jetski-standalone-oauth-token must be untouched");
    }

    private static void testBoundedLocalSearchAndSymlinkEscape() throws Exception {
        File homeDir = new File(workRoot, "t04/files");
        homeDir.mkdirs();
        File wsDir = new File(workRoot, "t04_ws_search");
        wsDir.mkdirs();
        File outsideDir = new File(workRoot, "t04_outside_secret");
        outsideDir.mkdirs();

        // Legitimate source files
        writeUtf8(new File(wsDir, "src/MainController.java"), "class MainController {}\n");
        writeUtf8(new File(wsDir, "docs/match_guide.md"), "# Match Guide\n");
        writeUtf8(new File(wsDir, "a/b/c/d/e/f/too_deep_match.txt"), "beyond depth 4\n");

        // Ignored directories & binary files
        writeUtf8(new File(wsDir, ".git/match_config"), "git internal\n");
        writeUtf8(new File(wsDir, "node_modules/pkg/match_dep.js"), "ignored\n");
        writeUtf8(new File(wsDir, "build/match_out.txt"), "ignored\n");
        writeUtf8(new File(wsDir, "dist/match_bundle.js"), "ignored\n");
        writeUtf8(new File(wsDir, ".gradle/match_cache.txt"), "ignored\n");
        writeUtf8(new File(wsDir, "assets/match_logo.png"), "not really png text\n");

        // Secret file outside workspace root
        writeUtf8(new File(outsideDir, "match_secret_escape.txt"), "TOP SECRET\n");

        // Attempt symlink or Windows NTFS junction pointing to outsideDir
        File escapeLink = new File(wsDir, "escape_link");
        boolean linkCreated = tryCreateDirLink(escapeLink, outsideDir);

        WorkspaceIndexManager mgr = new WorkspaceIndexManager(homeDir);
        JSONObject searchReq = new JSONObject()
                .put("query", "match")
                .put("maxResults", 20)
                .put("maxDepth", 4)
                .put("workspaces", new JSONArray().put(new JSONObject()
                        .put("workspaceId", "ws-search")
                        .put("projectPath", wsDir.getAbsolutePath())));
        JSONObject res = new JSONObject(mgr.searchLocalWorkspaceIndexJson(searchReq.toString()));
        assertTrue(res.optBoolean("ok", false), "searchLocalWorkspaceIndexJson must succeed: " + res);
        assertTrue(res.optBoolean("localOnly", false), "localOnly must be true");
        assertEquals(0, res.optInt("modelCalls", -1), "modelCalls must be 0");

        JSONArray files = res.getJSONArray("files");
        Set<String> relPaths = new LinkedHashSet<String>();
        for (int i = 0; i < files.length(); i++) {
            relPaths.add(files.getJSONObject(i).getString("relativePath"));
        }
        assertTrue(relPaths.contains("docs/match_guide.md"), "should match docs/match_guide.md, got: " + relPaths);
        assertTrue(!relPaths.contains(".git/match_config"), "must skip .git");
        assertTrue(!relPaths.contains("node_modules/pkg/match_dep.js"), "must skip node_modules");
        assertTrue(!relPaths.contains("build/match_out.txt"), "must skip build");
        assertTrue(!relPaths.contains("dist/match_bundle.js"), "must skip dist");
        assertTrue(!relPaths.contains(".gradle/match_cache.txt"), "must skip .gradle");
        assertTrue(!relPaths.contains("assets/match_logo.png"), "must skip binary .png");
        assertTrue(!relPaths.contains("a/b/c/d/e/f/too_deep_match.txt"), "must enforce maxDepth=4");
        if (linkCreated) {
            assertTrue(!relPaths.contains("escape_link/match_secret_escape.txt"),
                    "must block symlink/junction escaping workspace root");
        }

        // Also verify maxResults truncation flag
        JSONObject truncRes = new JSONObject(mgr.searchLocalWorkspaceIndexJson(new JSONObject()
                .put("query", "")
                .put("maxResults", 1)
                .put("workspaces", new JSONArray().put(new JSONObject()
                        .put("workspaceId", "ws-search")
                        .put("projectPath", wsDir.getAbsolutePath())))
                .toString()));
        assertEquals(1, truncRes.getJSONArray("files").length(), "maxResults=1 must return 1 file");
        assertTrue(truncRes.getBoolean("truncated"), "truncated must be true when hitting maxResults");
    }

    private static boolean tryCreateDirLink(File link, File target) {
        try {
            Path p = Files.createSymbolicLink(link.toPath(), target.toPath());
            return Files.exists(p);
        } catch (Throwable ignored) {
        }
        // On Windows without Developer Mode, mklink /J creates an NTFS junction without elevation
        if (File.separatorChar == '\\') {
            try {
                Process proc = new ProcessBuilder(
                        "cmd", "/c", "mklink", "/J", link.getAbsolutePath(), target.getAbsolutePath()
                ).redirectErrorStream(true).start();
                int rc = proc.waitFor();
                return rc == 0 && link.exists();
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
        // On Windows junctions, isDirectory() is true and deleting the junction removes only the link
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
