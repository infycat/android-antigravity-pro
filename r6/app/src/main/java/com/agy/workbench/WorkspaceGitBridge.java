package com.agy.workbench;

import android.content.Context;

import com.agy.install.EnvInstaller;
import com.agy.util.PathSafety;
import com.agy.util.SensitiveDataRedactor;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.BufferedReader;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Capability-probed, {@link PathSafety}-confined, read-only Workspace File & Git Bridge
 * for M4 Pro Workbench (Feature #16).
 * <p>
 * Security & Honesty guarantees:
 * <ul>
 *   <li>Every path is validated against {@link PathSafety#isInside(File, File)} and rejects
 *       {@code ..} traversal, NUL bytes, absolute escapes, and symlink escapes.</li>
 *   <li>All git invocations use argv-only {@link ProcessBuilder} ({@code git -C &lt;root&gt; ...}),
 *       never {@code sh -c} or shell interpolation, with bounded timeouts.</li>
 *   <li>Never fakes git status or availability when {@code git} is absent
 *       ({@code capability: "GIT_UNAVAILABLE", gitAvailable: false}).</li>
 *   <li>{@link #previewRevertJson(String, String)} is strictly read-only and blocks
 *       whole-workspace targets ({@code ""}, {@code "."}, {@code "*"}).</li>
 * </ul>
 */
public final class WorkspaceGitBridge {

    public static final int PREVIEW_MAX_BYTES = 262144; // 256 KiB
    public static final int PREVIEW_MAX_LINES = 2000;
    public static final int FORCE_FULL_MAX_BYTES = 4 * 1024 * 1024; // 4 MiB WebView safety cap
    public static final int GIT_TIMEOUT_SECONDS = 10;
    public static final int MAX_LOG_LIMIT = 50;

    public static final String CAPABILITY_OK = "OK";
    public static final String CAPABILITY_GIT_UNAVAILABLE = "GIT_UNAVAILABLE";
    public static final String CAPABILITY_NOT_A_GIT_REPO = "NOT_A_GIT_REPO";

    private static final Pattern URI_SCHEME_PREFIX = Pattern.compile("^[A-Za-z][A-Za-z0-9+.-]+:/.*");

    private final Context appContext;
    private final File explicitGitBin;
    private final boolean useExplicitGitBin;

    public WorkspaceGitBridge(Context context) {
        this.appContext = context != null ? context.getApplicationContext() : null;
        this.explicitGitBin = null;
        this.useExplicitGitBin = false;
    }

    /**
     * Injectable constructor for deterministic pure-JVM testing of both
     * {@code GIT_UNAVAILABLE} (nonexistent binary) and real host {@code git} repos.
     */
    public WorkspaceGitBridge(File explicitGitBin) {
        this.appContext = null;
        this.explicitGitBin = explicitGitBin;
        this.useExplicitGitBin = true;
    }

    public String probeCapabilitiesJson(String workspacePath) {
        try {
            File canonicalRoot = resolveWorkspaceRoot(workspacePath);
            GitProbe probe = probeGitInternal(canonicalRoot);

            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("workspacePath", canonicalRoot.getAbsolutePath());
            resp.put("gitAvailable", probe.gitAvailable);
            resp.put("capability", probe.capability);
            resp.put("isGitRepo", probe.isGitRepo);
            if (!probe.gitVersion.isEmpty()) {
                resp.put("gitVersion", probe.gitVersion);
            }
            if (!probe.branch.isEmpty()) {
                resp.put("branch", probe.branch);
            }
            if (!probe.message.isEmpty()) {
                resp.put("message", probe.message);
            }
            return resp.toString();
        } catch (PathSecurityException pse) {
            return errorJson(pse.code, pse.getMessage());
        } catch (Throwable t) {
            return errorJson("ERR_PROBE_CAPABILITIES", safeMsg(t));
        }
    }

    public String listWorkspaceFilesJson(String workspacePath, String relSubdir, int maxEntries) {
        try {
            File canonicalRoot = resolveWorkspaceRoot(workspacePath);
            int limit = maxEntries <= 0 ? 200 : Math.min(maxEntries, 2000);

            String normSubdir = normalizeOptionalRelPath(relSubdir);
            File targetDir;
            if (normSubdir.isEmpty() || ".".equals(normSubdir)) {
                normSubdir = "";
                targetDir = canonicalRoot;
            } else {
                targetDir = resolveConfinedTarget(canonicalRoot, normSubdir, true);
                if (!targetDir.isDirectory()) {
                    return errorJson("ERR_NOT_DIRECTORY", "Target subdirectory is not a directory");
                }
            }

            File[] children = targetDir.listFiles();
            if (children == null) {
                return errorJson("ERR_INACCESSIBLE", "Cannot list directory contents");
            }

            Arrays.sort(children, new Comparator<File>() {
                @Override
                public int compare(File a, File b) {
                    boolean ad = a.isDirectory();
                    boolean bd = b.isDirectory();
                    if (ad != bd) {
                        return ad ? -1 : 1;
                    }
                    return a.getName().compareToIgnoreCase(b.getName());
                }
            });

            JSONArray entries = new JSONArray();
            boolean truncated = false;
            for (File child : children) {
                String name = child.getName();
                if (".".equals(name) || "..".equals(name) || ".git".equals(name)) {
                    continue;
                }
                if (!PathSafety.isInside(canonicalRoot, child)) {
                    continue;
                }
                if (entries.length() >= limit) {
                    truncated = true;
                    break;
                }
                String relPath = normSubdir.isEmpty() ? name : (normSubdir + "/" + name);
                JSONObject item = new JSONObject();
                item.put("name", name);
                item.put("relativePath", relPath);
                item.put("isDirectory", child.isDirectory());
                item.put("sizeBytes", child.isFile() ? child.length() : 0L);
                item.put("modifiedAtMs", child.lastModified());
                entries.put(item);
            }

            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("workspacePath", canonicalRoot.getAbsolutePath());
            resp.put("relSubdir", normSubdir);
            resp.put("entries", entries);
            resp.put("truncated", truncated);
            return resp.toString();
        } catch (PathSecurityException pse) {
            return errorJson(pse.code, pse.getMessage());
        } catch (Throwable t) {
            return errorJson("ERR_LIST_FILES", safeMsg(t));
        }
    }

    public String readFileWindowJson(
            String workspacePath,
            String relPath,
            int offsetLine,
            int lineCount,
            boolean forceFull
    ) {
        try {
            File canonicalRoot = resolveWorkspaceRoot(workspacePath);
            String normRel = requireRelPath(relPath);
            File target = resolveConfinedTarget(canonicalRoot, normRel, true);
            if (!target.isFile()) {
                return errorJson("ERR_NOT_FILE", "Target path is not a regular file");
            }
            if (!target.canRead()) {
                return errorJson("ERR_INACCESSIBLE", "Target file is not readable");
            }

            long sizeBytes = target.length();
            boolean isBinary = detectBinaryHead(target);

            int safeOffset = Math.max(0, offsetLine);
            int maxLinesToReturn;
            int maxBytesToReturn;
            if (forceFull) {
                maxLinesToReturn = lineCount > 0 ? lineCount : Integer.MAX_VALUE;
                maxBytesToReturn = FORCE_FULL_MAX_BYTES;
            } else {
                maxLinesToReturn = lineCount > 0
                        ? Math.min(lineCount, PREVIEW_MAX_LINES)
                        : PREVIEW_MAX_LINES;
                maxBytesToReturn = PREVIEW_MAX_BYTES;
            }

            StringBuilder contentSb = new StringBuilder();
            int totalLines = 0;
            int linesReturned = 0;
            int capturedUtf8Bytes = 0;
            boolean hitByteCap = false;
            boolean hitLineCap = false;

            if (!isBinary) {
                try (BufferedReader reader = new BufferedReader(
                        new InputStreamReader(new FileInputStream(target), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        int lineIndex = totalLines;
                        totalLines++;
                        if (lineIndex < safeOffset) {
                            continue;
                        }
                        if (linesReturned >= maxLinesToReturn) {
                            hitLineCap = true;
                            continue;
                        }
                        int addBytes = line.getBytes(StandardCharsets.UTF_8).length + (linesReturned > 0 ? 1 : 0);
                        if (capturedUtf8Bytes + addBytes > maxBytesToReturn) {
                            hitByteCap = true;
                            continue;
                        }
                        if (linesReturned > 0) {
                            contentSb.append('\n');
                        }
                        contentSb.append(line);
                        capturedUtf8Bytes += addBytes;
                        linesReturned++;
                    }
                }
            }

            boolean hasMoreLines = (safeOffset + linesReturned) < totalLines;
            boolean truncated = isBinary
                    ? sizeBytes > 0
                    : (hitByteCap || hitLineCap || hasMoreLines);
            boolean lazyRequired;
            if (forceFull) {
                lazyRequired = hitByteCap;
            } else {
                lazyRequired = isBinary
                        || sizeBytes > PREVIEW_MAX_BYTES
                        || totalLines > PREVIEW_MAX_LINES
                        || hitByteCap
                        || hitLineCap;
            }

            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("path", normRel);
            resp.put("sizeBytes", sizeBytes);
            resp.put("totalLines", totalLines);
            resp.put("linesOffset", safeOffset);
            resp.put("linesReturned", linesReturned);
            resp.put("truncated", truncated);
            resp.put("lazyRequired", lazyRequired);
            resp.put("isBinary", isBinary);
            resp.put("content", contentSb.toString());
            return resp.toString();
        } catch (PathSecurityException pse) {
            return errorJson(pse.code, pse.getMessage());
        } catch (Throwable t) {
            return errorJson("ERR_READ_FILE", safeMsg(t));
        }
    }

    public String getGitStatusJson(String workspacePath) {
        try {
            File canonicalRoot = resolveWorkspaceRoot(workspacePath);
            GitProbe probe = probeGitInternal(canonicalRoot);
            if (!probe.gitAvailable || !probe.isGitRepo) {
                return nonRepoCapabilityResponse(probe, "entries", new JSONArray()).toString();
            }

            List<String> argv = Arrays.asList(
                    probe.gitBin.getAbsolutePath(),
                    "-c", "core.quotePath=false",
                    "-C", canonicalRoot.getAbsolutePath(),
                    "status", "--porcelain=v1", "-z", "--untracked-files=all"
            );
            ExecResult res = runGit(argv, canonicalRoot, 2 * 1024 * 1024);
            if (res.timedOut) {
                return errorJson("ERR_GIT_TIMEOUT", "git status timed out");
            }
            if (res.exitCode != 0) {
                return errorJson("ERR_GIT_STATUS", stderrOrFallback(res, "git status failed"));
            }

            JSONArray entries = parsePorcelainZEntries(res.stdoutBytes);
            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("gitAvailable", true);
            resp.put("capability", CAPABILITY_OK);
            resp.put("isGitRepo", true);
            resp.put("branch", probe.branch);
            resp.put("entries", entries);
            return resp.toString();
        } catch (PathSecurityException pse) {
            return errorJson(pse.code, pse.getMessage());
        } catch (Throwable t) {
            return errorJson("ERR_GIT_STATUS", safeMsg(t));
        }
    }

    public String getGitDiffJson(String workspacePath, String relPath, boolean staged, int maxBytes) {
        try {
            File canonicalRoot = resolveWorkspaceRoot(workspacePath);
            String normRel = normalizeOptionalRelPath(relPath);
            if (!normRel.isEmpty()) {
                resolveConfinedTarget(canonicalRoot, normRel, false);
            }

            GitProbe probe = probeGitInternal(canonicalRoot);
            if (!probe.gitAvailable || !probe.isGitRepo) {
                JSONObject resp = nonRepoCapabilityResponse(probe, "diff", "");
                resp.put("path", normRel);
                resp.put("staged", staged);
                resp.put("totalBytes", 0);
                resp.put("truncated", false);
                resp.put("lazyRequired", false);
                return resp.toString();
            }

            int capBytes = maxBytes > 0 ? Math.min(maxBytes, FORCE_FULL_MAX_BYTES) : PREVIEW_MAX_BYTES;
            List<String> argv = new ArrayList<String>();
            argv.add(probe.gitBin.getAbsolutePath());
            argv.add("-c");
            argv.add("core.quotePath=false");
            argv.add("-C");
            argv.add(canonicalRoot.getAbsolutePath());
            argv.add("diff");
            if (staged) {
                argv.add("--cached");
            }
            argv.add("--no-ext-diff");
            argv.add("--no-color");
            if (!normRel.isEmpty()) {
                argv.add("--");
                argv.add(normRel);
            }

            ExecResult res = runGit(argv, canonicalRoot, capBytes);
            if (res.timedOut) {
                return errorJson("ERR_GIT_TIMEOUT", "git diff timed out");
            }
            if (res.exitCode != 0) {
                return errorJson("ERR_GIT_DIFF", stderrOrFallback(res, "git diff failed"));
            }

            String diffText = new String(res.stdoutBytes, StandardCharsets.UTF_8);
            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("gitAvailable", true);
            resp.put("capability", CAPABILITY_OK);
            resp.put("isGitRepo", true);
            resp.put("path", normRel);
            resp.put("staged", staged);
            resp.put("diff", diffText);
            resp.put("totalBytes", res.totalStdoutBytes);
            resp.put("truncated", res.stdoutTruncated);
            resp.put("lazyRequired", res.stdoutTruncated);
            return resp.toString();
        } catch (PathSecurityException pse) {
            return errorJson(pse.code, pse.getMessage());
        } catch (Throwable t) {
            return errorJson("ERR_GIT_DIFF", safeMsg(t));
        }
    }

    public String getGitLogJson(String workspacePath, int limit) {
        try {
            File canonicalRoot = resolveWorkspaceRoot(workspacePath);
            GitProbe probe = probeGitInternal(canonicalRoot);
            if (!probe.gitAvailable || !probe.isGitRepo) {
                return nonRepoCapabilityResponse(probe, "commits", new JSONArray()).toString();
            }

            int clampedLimit = Math.max(1, Math.min(MAX_LOG_LIMIT, limit <= 0 ? 20 : limit));

            // Check if HEAD exists (empty repo after `git init` has 0 commits)
            ExecResult headCheck = runGit(Arrays.asList(
                    probe.gitBin.getAbsolutePath(),
                    "-C", canonicalRoot.getAbsolutePath(),
                    "rev-parse", "--verify", "HEAD"
            ), canonicalRoot, 4096);
            if (headCheck.exitCode != 0) {
                JSONObject emptyResp = new JSONObject();
                emptyResp.put("ok", true);
                emptyResp.put("gitAvailable", true);
                emptyResp.put("capability", CAPABILITY_OK);
                emptyResp.put("isGitRepo", true);
                emptyResp.put("branch", probe.branch);
                emptyResp.put("emptyRepo", true);
                emptyResp.put("commits", new JSONArray());
                return emptyResp.toString();
            }

            List<String> argv = Arrays.asList(
                    probe.gitBin.getAbsolutePath(),
                    "-C", canonicalRoot.getAbsolutePath(),
                    "log", "-n", String.valueOf(clampedLimit),
                    "--date=iso-strict",
                    "--format=%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%s%x1e"
            );
            ExecResult res = runGit(argv, canonicalRoot, 1024 * 1024);
            if (res.timedOut) {
                return errorJson("ERR_GIT_TIMEOUT", "git log timed out");
            }
            if (res.exitCode != 0) {
                return errorJson("ERR_GIT_LOG", stderrOrFallback(res, "git log failed"));
            }

            JSONArray commits = parseGitLogRecords(new String(res.stdoutBytes, StandardCharsets.UTF_8));
            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("gitAvailable", true);
            resp.put("capability", CAPABILITY_OK);
            resp.put("isGitRepo", true);
            resp.put("branch", probe.branch);
            resp.put("emptyRepo", false);
            resp.put("commits", commits);
            return resp.toString();
        } catch (PathSecurityException pse) {
            return errorJson(pse.code, pse.getMessage());
        } catch (Throwable t) {
            return errorJson("ERR_GIT_LOG", safeMsg(t));
        }
    }

    /**
     * Strictly read-only blast-radius calculator for single/multi-file revert preview.
     * Blocks empty or whole-workspace targets ({@code ""}, {@code "."}, {@code "*"}),
     * validates every target via {@link PathSafety}, and NEVER mutates the working tree.
     */
    public String previewRevertJson(String workspacePath, String pathsJson) {
        try {
            File canonicalRoot = resolveWorkspaceRoot(workspacePath);
            List<String> rawPaths = parseRevertPathsJson(pathsJson);
            if (rawPaths.isEmpty()) {
                return blockedWholeWorkspaceJson("No revert target paths specified");
            }

            Set<String> validatedPaths = new LinkedHashSet<String>();
            for (String raw : rawPaths) {
                if (isWholeWorkspaceTarget(raw)) {
                    return blockedWholeWorkspaceJson("Whole-workspace or wildcard revert target is blocked: " + raw);
                }
                String normRel = requireRelPath(raw);
                resolveConfinedTarget(canonicalRoot, normRel, false);
                validatedPaths.add(normRel);
            }

            GitProbe probe = probeGitInternal(canonicalRoot);
            if (!probe.gitAvailable || !probe.isGitRepo) {
                JSONObject resp = nonRepoCapabilityResponse(probe, "previews", new JSONArray());
                resp.put("wholeWorkspaceBlocked", true);
                resp.put("requiresConfirmation", true);
                resp.put("blastRadiusCount", 0);
                resp.put("totalLinesAffected", 0);
                resp.put("targetFiles", new JSONArray(validatedPaths));
                return resp.toString();
            }

            boolean hasHead = runGit(Arrays.asList(
                    probe.gitBin.getAbsolutePath(),
                    "-C", canonicalRoot.getAbsolutePath(),
                    "rev-parse", "--verify", "HEAD"
            ), canonicalRoot, 4096).exitCode == 0;

            JSONArray previews = new JSONArray();
            int totalLinesAffected = 0;

            for (String relPath : validatedPaths) {
                ExecResult statusRes = runGit(Arrays.asList(
                        probe.gitBin.getAbsolutePath(),
                        "-c", "core.quotePath=false",
                        "-C", canonicalRoot.getAbsolutePath(),
                        "status", "--porcelain=v1", "-z", "--untracked-files=all", "--", relPath
                ), canonicalRoot, 65536);
                String statusCode = "";
                if (statusRes.exitCode == 0) {
                    JSONArray statusEntries = parsePorcelainZEntries(statusRes.stdoutBytes);
                    if (statusEntries.length() > 0) {
                        statusCode = statusEntries.getJSONObject(0).optString("code", "");
                    }
                }

                List<String> diffArgv = new ArrayList<String>();
                diffArgv.add(probe.gitBin.getAbsolutePath());
                diffArgv.add("-c");
                diffArgv.add("core.quotePath=false");
                diffArgv.add("-C");
                diffArgv.add(canonicalRoot.getAbsolutePath());
                diffArgv.add("diff");
                if (hasHead) {
                    diffArgv.add("HEAD");
                }
                diffArgv.add("--no-ext-diff");
                diffArgv.add("--no-color");
                diffArgv.add("--");
                diffArgv.add(relPath);

                ExecResult diffRes = runGit(diffArgv, canonicalRoot, PREVIEW_MAX_BYTES);
                String diffText = diffRes.exitCode == 0
                        ? new String(diffRes.stdoutBytes, StandardCharsets.UTF_8)
                        : "";
                DiffLineStats stats = countDiffLines(diffText);
                int lineDelta = stats.additions + stats.deletions;
                totalLinesAffected += lineDelta;

                JSONObject preview = new JSONObject();
                preview.put("path", relPath);
                preview.put("status", statusCode);
                preview.put("additions", stats.additions);
                preview.put("deletions", stats.deletions);
                preview.put("lineDelta", lineDelta);
                preview.put("diff", diffText);
                preview.put("truncated", diffRes.stdoutTruncated);
                previews.put(preview);
            }

            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("gitAvailable", true);
            resp.put("capability", CAPABILITY_OK);
            resp.put("isGitRepo", true);
            resp.put("wholeWorkspaceBlocked", true);
            resp.put("requiresConfirmation", true);
            resp.put("blastRadiusCount", validatedPaths.size());
            resp.put("totalLinesAffected", totalLinesAffected);
            resp.put("targetFiles", new JSONArray(validatedPaths));
            resp.put("previews", previews);
            return resp.toString();
        } catch (PathSecurityException pse) {
            return errorJson(pse.code, pse.getMessage());
        } catch (JSONException je) {
            return errorJson("ERR_INVALID_JSON", safeMsg(je));
        } catch (Throwable t) {
            return errorJson("ERR_PREVIEW_REVERT", safeMsg(t));
        }
    }

    // ---- Git Probe & Execution ----

    private static final class GitProbe {
        File gitBin;
        boolean gitAvailable;
        String capability;
        boolean isGitRepo;
        String gitVersion = "";
        String branch = "";
        String message = "";
    }

    private GitProbe probeGitInternal(File canonicalRoot) {
        GitProbe probe = new GitProbe();
        ResolvedGit resolved = resolveGitBinary();
        if (resolved == null) {
            probe.gitAvailable = false;
            probe.capability = CAPABILITY_GIT_UNAVAILABLE;
            probe.isGitRepo = false;
            probe.message = "git binary not installed or unavailable";
            return probe;
        }
        probe.gitBin = resolved.bin;
        probe.gitAvailable = true;
        probe.gitVersion = resolved.version;

        ExecResult treeCheck = runGit(Arrays.asList(
                resolved.bin.getAbsolutePath(),
                "-C", canonicalRoot.getAbsolutePath(),
                "rev-parse", "--is-inside-work-tree"
        ), canonicalRoot, 8192);
        String out = new String(treeCheck.stdoutBytes, StandardCharsets.UTF_8).trim();
        if (treeCheck.exitCode != 0 || !"true".equals(out)) {
            probe.capability = CAPABILITY_NOT_A_GIT_REPO;
            probe.isGitRepo = false;
            probe.message = "Directory is not a Git repository";
            return probe;
        }

        probe.capability = CAPABILITY_OK;
        probe.isGitRepo = true;
        probe.branch = resolveCurrentBranch(resolved.bin, canonicalRoot);
        return probe;
    }

    private String resolveCurrentBranch(File gitBin, File canonicalRoot) {
        ExecResult abbrev = runGit(Arrays.asList(
                gitBin.getAbsolutePath(),
                "-C", canonicalRoot.getAbsolutePath(),
                "rev-parse", "--abbrev-ref", "HEAD"
        ), canonicalRoot, 4096);
        if (abbrev.exitCode == 0) {
            String b = new String(abbrev.stdoutBytes, StandardCharsets.UTF_8).trim();
            if (!b.isEmpty() && !"HEAD".equals(b)) {
                return b;
            }
        }
        ExecResult sym = runGit(Arrays.asList(
                gitBin.getAbsolutePath(),
                "-C", canonicalRoot.getAbsolutePath(),
                "symbolic-ref", "--short", "HEAD"
        ), canonicalRoot, 4096);
        if (sym.exitCode == 0) {
            String b = new String(sym.stdoutBytes, StandardCharsets.UTF_8).trim();
            if (!b.isEmpty()) {
                return b;
            }
        }
        return "HEAD";
    }

    private static final class ResolvedGit {
        final File bin;
        final String version;

        ResolvedGit(File bin, String version) {
            this.bin = bin;
            this.version = version;
        }
    }

    private ResolvedGit resolveGitBinary() {
        if (useExplicitGitBin) {
            if (explicitGitBin == null || !explicitGitBin.isFile()) {
                return null;
            }
            String ver = queryGitVersion(explicitGitBin);
            return ver != null ? new ResolvedGit(explicitGitBin, ver) : null;
        }

        List<File> candidates = new ArrayList<File>();
        if (appContext != null) {
            File prefix = EnvInstaller.prefix(appContext);
            if (prefix != null) {
                candidates.add(new File(prefix, "bin/git"));
            }
        }
        candidates.add(new File("/usr/bin/git"));
        candidates.add(new File("/bin/git"));
        candidates.add(new File("/usr/local/bin/git"));

        String pathEnv = System.getenv("PATH");
        if (pathEnv != null && !pathEnv.isEmpty()) {
            String[] dirs = pathEnv.split(Pattern.quote(File.pathSeparator));
            boolean isWin = File.separatorChar == '\\';
            for (String d : dirs) {
                if (d == null || d.trim().isEmpty()) {
                    continue;
                }
                if (isWin) {
                    candidates.add(new File(d, "git.exe"));
                }
                candidates.add(new File(d, "git"));
            }
        }

        for (File cand : candidates) {
            if (cand != null && cand.isFile()) {
                String ver = queryGitVersion(cand);
                if (ver != null) {
                    return new ResolvedGit(cand, ver);
                }
            }
        }
        return null;
    }

    private String queryGitVersion(File gitBin) {
        ExecResult res = runGit(Arrays.asList(gitBin.getAbsolutePath(), "--version"), gitBin.getParentFile(), 4096);
        if (res.exitCode != 0 || res.timedOut) {
            return null;
        }
        String out = new String(res.stdoutBytes, StandardCharsets.UTF_8).trim();
        return out.isEmpty() ? null : out;
    }

    private static final class ExecResult {
        final int exitCode;
        final byte[] stdoutBytes;
        final int totalStdoutBytes;
        final boolean stdoutTruncated;
        final String stderrText;
        final boolean timedOut;

        ExecResult(int exitCode, byte[] stdoutBytes, int totalStdoutBytes,
                   boolean stdoutTruncated, String stderrText, boolean timedOut) {
            this.exitCode = exitCode;
            this.stdoutBytes = stdoutBytes;
            this.totalStdoutBytes = totalStdoutBytes;
            this.stdoutTruncated = stdoutTruncated;
            this.stderrText = stderrText;
            this.timedOut = timedOut;
        }
    }

    private ExecResult runGit(List<String> argv, File workingDir, final int maxCaptureBytes) {
        ProcessBuilder pb = new ProcessBuilder(argv);
        if (workingDir != null && workingDir.isDirectory()) {
            pb.directory(workingDir);
        }
        pb.redirectErrorStream(false);
        Map<String, String> env = pb.environment();
        env.put("GIT_TERMINAL_PROMPT", "0");
        env.put("LC_ALL", "C");
        if (appContext != null) {
            File prefix = EnvInstaller.prefix(appContext);
            if (prefix != null && prefix.isDirectory()) {
                String prefixPath = prefix.getAbsolutePath();
                File gitPath = argv.isEmpty() ? null : new File(argv.get(0));
                if (gitPath != null && gitPath.getAbsolutePath().startsWith(prefixPath)) {
                    env.put("PREFIX", prefixPath);
                    env.put("HOME", appContext.getFilesDir().getAbsolutePath());
                    env.put("LD_LIBRARY_PATH", prefixPath + "/lib");
                    File preload = new File(prefix, "lib/libtermux-exec.so");
                    if (preload.isFile()) {
                        env.put("LD_PRELOAD", preload.getAbsolutePath());
                    } else {
                        env.remove("LD_PRELOAD");
                    }
                }
            }
        }

        Process proc = null;
        try {
            proc = pb.start();
            try {
                proc.getOutputStream().close();
            } catch (Exception ignored) {
            }

            final InputStream stdoutStream = proc.getInputStream();
            final InputStream stderrStream = proc.getErrorStream();
            final ByteArrayOutputStream stdoutCap = new ByteArrayOutputStream();
            final ByteArrayOutputStream stderrCap = new ByteArrayOutputStream();
            final int[] totalOut = new int[]{0};
            final boolean[] outTruncated = new boolean[]{false};

            Thread outThread = new Thread(new Runnable() {
                @Override
                public void run() {
                    readBounded(stdoutStream, stdoutCap, maxCaptureBytes, totalOut, outTruncated);
                }
            }, "GitStdoutDrain");
            Thread errThread = new Thread(new Runnable() {
                @Override
                public void run() {
                    readBounded(stderrStream, stderrCap, 65536, new int[]{0}, new boolean[]{false});
                }
            }, "GitStderrDrain");

            outThread.start();
            errThread.start();

            boolean finished = proc.waitFor(GIT_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (!finished) {
                proc.destroyForcibly();
                outThread.join(300);
                errThread.join(300);
                return new ExecResult(-1, stdoutCap.toByteArray(), totalOut[0], outTruncated[0],
                        stderrCap.toString("UTF-8"), true);
            }
            outThread.join(500);
            errThread.join(500);
            return new ExecResult(proc.exitValue(), stdoutCap.toByteArray(), totalOut[0], outTruncated[0],
                    stderrCap.toString("UTF-8"), false);
        } catch (Exception e) {
            return new ExecResult(-1, new byte[0], 0, false, String.valueOf(e.getMessage()), false);
        } finally {
            if (proc != null) {
                proc.destroyForcibly();
            }
        }
    }

    private static void readBounded(
            InputStream in,
            ByteArrayOutputStream out,
            int maxBytes,
            int[] totalCount,
            boolean[] truncated
    ) {
        byte[] buf = new byte[8192];
        try {
            int read;
            while ((read = in.read(buf)) > 0) {
                totalCount[0] += read;
                int remaining = maxBytes - out.size();
                if (remaining > 0) {
                    out.write(buf, 0, Math.min(read, remaining));
                }
                if (out.size() >= maxBytes && read > remaining) {
                    truncated[0] = true;
                }
            }
        } catch (IOException ignored) {
        }
    }

    // ---- Parsers ----

    static JSONArray parsePorcelainZEntries(byte[] raw) throws JSONException {
        JSONArray arr = new JSONArray();
        if (raw == null || raw.length == 0) {
            return arr;
        }
        int i = 0;
        while (i < raw.length) {
            int nul = indexOfNul(raw, i);
            int end = nul >= 0 ? nul : raw.length;
            if (end - i >= 4 && raw[i + 2] == ' ') {
                char x = (char) (raw[i] & 0xFF);
                char y = (char) (raw[i + 1] & 0xFF);
                String code = new String(new char[]{x, y});
                String path = new String(raw, i + 3, end - (i + 3), StandardCharsets.UTF_8);

                JSONObject entry = new JSONObject();
                entry.put("code", code);
                entry.put("stagedCode", String.valueOf(x));
                entry.put("unstagedCode", String.valueOf(y));
                entry.put("path", path);

                i = (nul >= 0) ? (nul + 1) : raw.length;
                if (x == 'R' || x == 'C') {
                    int nextNul = indexOfNul(raw, i);
                    int nextEnd = nextNul >= 0 ? nextNul : raw.length;
                    if (nextEnd > i) {
                        String origPath = new String(raw, i, nextEnd - i, StandardCharsets.UTF_8);
                        entry.put("origPath", origPath);
                    }
                    i = (nextNul >= 0) ? (nextNul + 1) : raw.length;
                }
                arr.put(entry);
            } else {
                i = (nul >= 0) ? (nul + 1) : raw.length;
            }
        }
        return arr;
    }

    private static int indexOfNul(byte[] data, int from) {
        for (int i = from; i < data.length; i++) {
            if (data[i] == 0) {
                return i;
            }
        }
        return -1;
    }

    static JSONArray parseGitLogRecords(String raw) throws JSONException {
        JSONArray commits = new JSONArray();
        if (raw == null || raw.isEmpty()) {
            return commits;
        }
        String[] records = raw.split("\u001e");
        for (String rec : records) {
            String trimmed = rec.trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            String[] fields = rec.split("\u001f", -1);
            if (fields.length < 6) {
                continue;
            }
            JSONObject c = new JSONObject();
            c.put("hash", fields[0].trim());
            c.put("shortHash", fields[1].trim());
            c.put("authorName", fields[2]);
            c.put("authorEmail", fields[3]);
            c.put("date", fields[4].trim());
            c.put("subject", fields[5]);
            commits.put(c);
        }
        return commits;
    }

    private static final class DiffLineStats {
        int additions;
        int deletions;
    }

    private static DiffLineStats countDiffLines(String diffText) {
        DiffLineStats stats = new DiffLineStats();
        if (diffText == null || diffText.isEmpty()) {
            return stats;
        }
        String[] lines = diffText.split("\n");
        for (String line : lines) {
            if (line.startsWith("+++ ") || line.startsWith("--- ")
                    || line.startsWith("diff --git ") || line.startsWith("index ")
                    || line.startsWith("@@ ")) {
                continue;
            }
            if (line.startsWith("+")) {
                stats.additions++;
            } else if (line.startsWith("-")) {
                stats.deletions++;
            }
        }
        return stats;
    }

    private static List<String> parseRevertPathsJson(String pathsJson) throws JSONException {
        List<String> result = new ArrayList<String>();
        if (pathsJson == null || pathsJson.trim().isEmpty()) {
            return result;
        }
        String trimmed = pathsJson.trim();
        if (trimmed.startsWith("[")) {
            JSONArray arr = new JSONArray(trimmed);
            for (int i = 0; i < arr.length(); i++) {
                result.add(arr.optString(i, ""));
            }
            return result;
        }
        if (trimmed.startsWith("{")) {
            JSONObject obj = new JSONObject(trimmed);
            JSONArray arr = obj.optJSONArray("paths");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    result.add(arr.optString(i, ""));
                }
            }
            return result;
        }
        return result;
    }

    private static boolean isWholeWorkspaceTarget(String raw) {
        if (raw == null) {
            return true;
        }
        String s = raw.trim();
        if (s.isEmpty() || ".".equals(s) || "./".equals(s) || ".\\".equals(s)
                || "/".equals(s) || "\\".equals(s)
                || "*".equals(s) || "**".equals(s) || "*.*".equals(s)
                || s.indexOf('*') >= 0 || s.indexOf('?') >= 0) {
            return true;
        }
        return false;
    }

    // ---- Path Confinement & Security Helpers ----

    private static final class PathSecurityException extends Exception {
        final String code;

        PathSecurityException(String code, String message) {
            super(message);
            this.code = code;
        }
    }

    private static File resolveWorkspaceRoot(String workspacePath) throws PathSecurityException {
        if (workspacePath == null || workspacePath.trim().isEmpty()) {
            throw new PathSecurityException("ERR_INVALID_WORKSPACE", "Workspace path is empty");
        }
        if (workspacePath.indexOf('\0') >= 0) {
            throw new PathSecurityException("ERR_INVALID_WORKSPACE", "Workspace path contains NUL byte");
        }
        String decoded = decodeWorkspacePath(workspacePath.trim());
        if (decoded.indexOf('\0') >= 0 || decoded.trim().isEmpty()) {
            throw new PathSecurityException("ERR_INVALID_WORKSPACE", "Decoded workspace path is empty");
        }
        File dir = new File(decoded);
        if (!dir.exists() || !dir.isDirectory()) {
            throw new PathSecurityException("ERR_INVALID_WORKSPACE", "Workspace directory does not exist");
        }
        try {
            return dir.getCanonicalFile();
        } catch (IOException e) {
            throw new PathSecurityException("ERR_INVALID_WORKSPACE", "Cannot canonicalize workspace path");
        }
    }

    private static String decodeWorkspacePath(String raw) throws PathSecurityException {
        if (raw.regionMatches(true, 0, "file:/", 0, 6)) {
            try {
                URI uri = new URI(raw);
                if (!"file".equalsIgnoreCase(uri.getScheme())) {
                    throw new PathSecurityException("ERR_INVALID_WORKSPACE", "Unsupported URI scheme");
                }
                if (uri.getAuthority() != null && !uri.getAuthority().isEmpty()
                        && !"localhost".equalsIgnoreCase(uri.getAuthority())) {
                    throw new PathSecurityException("ERR_INVALID_WORKSPACE", "Unsupported non-local file URI host");
                }
                String path = uri.getPath();
                if (path == null || path.isEmpty()) {
                    throw new PathSecurityException("ERR_INVALID_WORKSPACE", "Empty file URI path");
                }
                if (File.separatorChar == '\\' && path.length() >= 3
                        && path.charAt(0) == '/'
                        && Character.isLetter(path.charAt(1))
                        && path.charAt(2) == ':') {
                    path = path.substring(1);
                }
                return path;
            } catch (PathSecurityException pse) {
                throw pse;
            } catch (Exception e) {
                throw new PathSecurityException("ERR_INVALID_WORKSPACE", "Invalid file URI");
            }
        }
        if (URI_SCHEME_PREFIX.matcher(raw).matches()) {
            throw new PathSecurityException("ERR_INVALID_WORKSPACE", "Unsupported URI scheme");
        }
        return raw;
    }

    private static String normalizeOptionalRelPath(String relPath) throws PathSecurityException {
        if (relPath == null || relPath.isEmpty()) {
            return "";
        }
        return validateRelPathSyntax(relPath);
    }

    private static String requireRelPath(String relPath) throws PathSecurityException {
        if (relPath == null || relPath.trim().isEmpty()) {
            throw new PathSecurityException("ERR_INVALID_PATH", "Relative path is empty");
        }
        String norm = validateRelPathSyntax(relPath);
        if (norm.isEmpty() || ".".equals(norm)) {
            throw new PathSecurityException("ERR_INVALID_PATH", "Relative path must point to a child entry");
        }
        return norm;
    }

    private static String validateRelPathSyntax(String relPath) throws PathSecurityException {
        if (relPath.indexOf('\0') >= 0) {
            throw new PathSecurityException("ERR_INVALID_PATH", "Path contains NUL byte");
        }
        if (relPath.startsWith("/") || relPath.startsWith("\\")) {
            throw new PathSecurityException("ERR_PATH_OUTSIDE_WORKSPACE", "Absolute paths are not allowed");
        }
        if (relPath.length() >= 2 && Character.isLetter(relPath.charAt(0)) && relPath.charAt(1) == ':') {
            throw new PathSecurityException("ERR_PATH_OUTSIDE_WORKSPACE", "Drive-qualified paths are not allowed");
        }
        String slashNorm = relPath.replace('\\', '/');
        String[] parts = slashNorm.split("/");
        List<String> cleanParts = new ArrayList<String>();
        for (String part : parts) {
            if (part.isEmpty() || ".".equals(part)) {
                continue;
            }
            if ("..".equals(part)) {
                throw new PathSecurityException("ERR_PATH_OUTSIDE_WORKSPACE", "Path traversal '..' is forbidden");
            }
            cleanParts.add(part);
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < cleanParts.size(); i++) {
            if (i > 0) {
                sb.append('/');
            }
            sb.append(cleanParts.get(i));
        }
        return sb.toString();
    }

    private static File resolveConfinedTarget(File canonicalRoot, String normRelPath, boolean mustExist)
            throws PathSecurityException {
        File target = new File(canonicalRoot, normRelPath);
        try {
            if (!PathSafety.isInside(canonicalRoot, target)) {
                throw new PathSecurityException(
                        "ERR_PATH_OUTSIDE_WORKSPACE",
                        "Target escapes workspace root via symlink or traversal"
                );
            }
            File parent = target.getParentFile();
            if (parent != null && !PathSafety.isInside(canonicalRoot, parent)) {
                throw new PathSecurityException(
                        "ERR_PATH_OUTSIDE_WORKSPACE",
                        "Target parent escapes workspace root"
                );
            }
            if (mustExist && !target.exists()) {
                throw new PathSecurityException("ERR_NOT_FOUND", "Target path does not exist: " + normRelPath);
            }
            return target.getCanonicalFile();
        } catch (PathSecurityException pse) {
            throw pse;
        } catch (IOException ioe) {
            throw new PathSecurityException("ERR_INVALID_PATH", "Cannot resolve canonical path: " + safeMsg(ioe));
        }
    }

    private static boolean detectBinaryHead(File file) throws IOException {
        byte[] buf = new byte[8192];
        try (FileInputStream in = new FileInputStream(file)) {
            int read = in.read(buf);
            for (int i = 0; i < read; i++) {
                if (buf[i] == 0) {
                    return true;
                }
            }
        }
        return false;
    }

    // ---- Response Helpers ----

    private static JSONObject nonRepoCapabilityResponse(GitProbe probe, String dataKey, Object emptyData)
            throws JSONException {
        JSONObject resp = new JSONObject();
        resp.put("ok", true);
        resp.put("gitAvailable", probe.gitAvailable);
        resp.put("capability", probe.capability);
        resp.put("isGitRepo", false);
        if (!probe.gitVersion.isEmpty()) {
            resp.put("gitVersion", probe.gitVersion);
        }
        if (!probe.message.isEmpty()) {
            resp.put("message", probe.message);
        }
        resp.put(dataKey, emptyData);
        return resp;
    }

    private static String blockedWholeWorkspaceJson(String msg) {
        try {
            return new JSONObject()
                    .put("ok", false)
                    .put("wholeWorkspaceBlocked", true)
                    .put("errorCode", "ERR_WHOLE_WORKSPACE_BLOCKED")
                    .put("error", msg)
                    .toString();
        } catch (JSONException e) {
            return "{\"ok\":false,\"wholeWorkspaceBlocked\":true,\"errorCode\":\"ERR_WHOLE_WORKSPACE_BLOCKED\"}";
        }
    }

    private static String stderrOrFallback(ExecResult res, String fallback) {
        String err = res.stderrText != null ? res.stderrText.trim() : "";
        return err.isEmpty() ? fallback : SensitiveDataRedactor.redactLine(err);
    }

    private static String safeMsg(Throwable t) {
        if (t == null || t.getMessage() == null) {
            return t == null ? "unknown error" : t.getClass().getSimpleName();
        }
        return SensitiveDataRedactor.redactLine(t.getMessage());
    }

    private static String errorJson(String code, String msg) {
        try {
            return new JSONObject()
                    .put("ok", false)
                    .put("errorCode", code)
                    .put("error", msg)
                    .toString();
        } catch (JSONException e) {
            return "{\"ok\":false,\"errorCode\":" + JSONObject.quote(code) + "}";
        }
    }
}
