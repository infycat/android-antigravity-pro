package com.agy.workspace;

import android.content.Context;

import com.agy.runtime.RuntimePaths;
import com.agy.util.IoUtil;
import com.agy.util.PathSafety;
import com.agy.util.SensitiveDataRedactor;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Pure-local workspace index, path validator, per-workspace preference store,
 * and bounded local file search for M4 Pro Workbench (Feature #14).
 * <p>
 * Stores workspace preferences in {@code $HOME/.gemini/config/pro-workspaces.json},
 * strictly outside {@code $HOME/.gemini/config/projects/} so {@code BackupManager}
 * {@code projects} category validation remains unaffected, and strictly isolated
 * from {@code AccountVault} and {@code jetski-standalone-oauth-token}.
 */
public final class WorkspaceIndexManager {

    public static final String PRO_WORKSPACES_FILENAME = "pro-workspaces.json";
    public static final int PRO_WORKSPACES_SCHEMA_VERSION = 1;
    public static final int DEFAULT_SEARCH_MAX_RESULTS = 100;
    public static final int DEFAULT_SEARCH_MAX_DEPTH = 4;
    public static final int DEFAULT_SEARCH_MAX_FILES_PER_WORKSPACE = 1500;
    public static final long MAX_PROJECT_JSON_BYTES = 8L * 1024L * 1024L;
    public static final long MAX_SEARCH_FILE_BYTES = 10L * 1024L * 1024L;

    private static final Pattern SAFE_PROJECT_JSON = Pattern.compile("^[A-Za-z0-9._-]+\\.json$");
    private static final Pattern URI_SCHEME_PREFIX = Pattern.compile("^[A-Za-z][A-Za-z0-9+.-]+:/.*");

    private static final Set<String> SKIP_DIRS = Collections.unmodifiableSet(new HashSet<String>(Arrays.asList(
            ".git", "node_modules", "build", "dist", ".gradle", ".idea", ".next", "target", "__pycache__"
    )));

    private static final Set<String> BINARY_EXTENSIONS = Collections.unmodifiableSet(new HashSet<String>(Arrays.asList(
            ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico",
            ".so", ".apk", ".aab", ".jar", ".aar", ".zip", ".tar", ".gz", ".xz", ".bz2", ".7z",
            ".exe", ".dll", ".dylib", ".o", ".a", ".class", ".dex", ".bin", ".dat",
            ".pdf", ".woff", ".woff2", ".ttf", ".otf", ".eot",
            ".mp3", ".mp4", ".wav", ".ogg", ".webm", ".avi", ".mov",
            ".db", ".sqlite", ".sqlite3"
    )));

    private final File geminiDir;
    private final File projectsDir;
    private final File proWorkspacesFile;
    private final Object lock = new Object();

    public WorkspaceIndexManager(Context context) {
        this(resolveFilesDir(context));
    }

    /** Injectable constructor for pure-JVM testing against an arbitrary {@code $HOME} / {@code filesDir}. */
    public WorkspaceIndexManager(File filesDir) {
        if (filesDir == null) {
            throw new IllegalArgumentException("filesDir must not be null");
        }
        this.geminiDir = new File(filesDir, RuntimePaths.GEMINI_DIR);
        this.projectsDir = new File(this.geminiDir, RuntimePaths.CONFIG_PROJECTS);
        this.proWorkspacesFile = new File(new File(this.geminiDir, "config"), PRO_WORKSPACES_FILENAME);
    }

    private static File resolveFilesDir(Context context) {
        if (context == null) {
            throw new IllegalArgumentException("context must not be null");
        }
        Context appCtx = context.getApplicationContext();
        File dir = (appCtx != null ? appCtx : context).getFilesDir();
        if (dir == null) {
            throw new IllegalStateException("Context.getFilesDir() returned null");
        }
        return dir;
    }

    public File getGeminiDir() {
        return geminiDir;
    }

    public File getProjectsDir() {
        return projectsDir;
    }

    public File getProWorkspacesFile() {
        return proWorkspacesFile;
    }

    public String listWorkspacesAndValidateJson(String payloadJson) {
        synchronized (lock) {
            try {
                JSONObject req = parseOptionalObject(payloadJson);
                JSONObject proStore = readProWorkspacesStoreLocked();
                JSONObject savedPrefsMap = proStore.optJSONObject("workspaces");
                if (savedPrefsMap == null) {
                    savedPrefsMap = new JSONObject();
                }

                JSONArray projectJsonFiles = new JSONArray();
                Map<String, JSONObject> byId = new LinkedHashMap<String, JSONObject>();
                Map<String, String> pathToId = new LinkedHashMap<String, String>();

                if (projectsDir.isDirectory()) {
                    File[] files = projectsDir.listFiles();
                    if (files != null) {
                        Arrays.sort(files, new Comparator<File>() {
                            @Override
                            public int compare(File a, File b) {
                                return a.getName().compareTo(b.getName());
                            }
                        });
                        for (File f : files) {
                            String name = f.getName();
                            if (!f.isFile() || com.agy.util.IoUtil.isSymbolicLink(f)) {
                                continue;
                            }
                            if (!SAFE_PROJECT_JSON.matcher(name).matches() || isForbiddenSecretName(name)) {
                                continue;
                            }
                            if (!PathSafety.isInside(projectsDir, f)) {
                                continue;
                            }
                            if (f.length() > MAX_PROJECT_JSON_BYTES) {
                                projectJsonFiles.put(new JSONObject()
                                        .put("fileName", name)
                                        .put("validJson", false)
                                        .put("isOutsideOfProject", "outside-of-project.json".equals(name)));
                                continue;
                            }

                            String rawText = new String(com.agy.util.IoUtil.readFileBytes(f), StandardCharsets.UTF_8);
                            boolean isOutside = "outside-of-project.json".equals(name);
                            JSONObject fileInfo = new JSONObject();
                            fileInfo.put("fileName", name);
                            fileInfo.put("isOutsideOfProject", isOutside);
                            try {
                                JSONObject proj = new JSONObject(rawText);
                                fileInfo.put("validJson", true);
                                projectJsonFiles.put(fileInfo);

                                if (isOutside && !hasWorkspacePathData(proj)) {
                                    continue;
                                }
                                JSONObject parsed = extractWorkspaceFromProjectJson(name, proj);
                                if (parsed != null) {
                                    mergeWorkspaceEntry(byId, pathToId, parsed);
                                }
                            } catch (Exception e) {
                                fileInfo.put("validJson", false);
                                projectJsonFiles.put(fileInfo);
                            }
                        }
                    }
                }

                JSONArray extra = req.optJSONArray("extraWorkspaces");
                if (extra != null) {
                    for (int i = 0; i < extra.length(); i++) {
                        JSONObject item = extra.optJSONObject(i);
                        if (item == null) {
                            continue;
                        }
                        JSONObject normalized = normalizeIncomingWorkspace(item);
                        if (normalized != null) {
                            mergeWorkspaceEntry(byId, pathToId, normalized);
                        }
                    }
                }

                // Join saved prefs from pro-workspaces.json; only materialize saved-only
                // records if they include a non-empty projectPath/folderUri.
                Iterator<String> prefKeys = savedPrefsMap.keys();
                while (prefKeys.hasNext()) {
                    String wsId = prefKeys.next();
                    JSONObject saved = savedPrefsMap.optJSONObject(wsId);
                    if (saved == null) {
                        continue;
                    }
                    if (!byId.containsKey(wsId)) {
                        String savedPath = firstNonEmpty(
                                saved.optString("projectPath", ""),
                                saved.optString("folderUri", "")
                        );
                        if (!savedPath.isEmpty()) {
                            JSONObject fromSaved = new JSONObject();
                            fromSaved.put("workspaceId", wsId);
                            fromSaved.put("projectId", saved.optString("projectId", wsId));
                            fromSaved.put("name", saved.optString("name", inferNameFromPath(savedPath, wsId)));
                            fromSaved.put("projectPath", saved.optString("projectPath", ""));
                            fromSaved.put("folderUri", saved.optString("folderUri", ""));
                            fromSaved.put("source", "pro_workspaces");
                            mergeWorkspaceEntry(byId, pathToId, fromSaved);
                        }
                    }
                }

                JSONArray outWorkspaces = new JSONArray();
                for (Map.Entry<String, JSONObject> entry : byId.entrySet()) {
                    String wsId = entry.getKey();
                    JSONObject ws = entry.getValue();
                    String rawTarget = firstNonEmpty(
                            ws.optString("projectPath", ""),
                            ws.optString("folderUri", "")
                    );
                    JSONObject validation = validateWorkspacePathInternal(rawTarget);
                    ws.put("pathValidation", validation);

                    JSONObject savedPrefs = savedPrefsMap.optJSONObject(wsId);
                    ws.put("prefs", buildNormalizedPrefs(savedPrefs));
                    outWorkspaces.put(ws);
                }

                JSONObject resp = new JSONObject();
                resp.put("ok", true);
                resp.put("workspaces", outWorkspaces);
                resp.put("projectJsonFiles", projectJsonFiles);
                resp.put("proWorkspacesFile", proWorkspacesFile.getAbsolutePath());
                return resp.toString();
            } catch (Throwable t) {
                return errorJson("ERR_LIST_WORKSPACES", safeMsg(t));
            }
        }
    }

    public String saveWorkspacePrefsJson(String payloadJson) {
        synchronized (lock) {
            try {
                if (payloadJson == null || payloadJson.trim().isEmpty()) {
                    return errorJson("ERR_INVALID_JSON", "Empty saveWorkspacePrefs payload");
                }
                JSONObject req = new JSONObject(payloadJson);
                String workspaceId = req.optString("workspaceId", "").trim();
                if (!isValidWorkspaceId(workspaceId)) {
                    return errorJson("ERR_INVALID_WORKSPACE_ID", "Invalid or missing workspaceId");
                }

                JSONObject incomingPrefs = req.optJSONObject("prefs");
                if (incomingPrefs == null) {
                    incomingPrefs = req;
                }

                JSONObject store = readProWorkspacesStoreLocked();
                JSONObject workspacesMap = store.optJSONObject("workspaces");
                if (workspacesMap == null) {
                    workspacesMap = new JSONObject();
                    store.put("workspaces", workspacesMap);
                }

                JSONObject existing = workspacesMap.optJSONObject(workspaceId);
                JSONObject updated = existing != null ? copyJsonObject(existing) : new JSONObject();

                copyAllowedStringField(incomingPrefs, updated, "modelPreference", 256);
                copyAllowedStringField(incomingPrefs, updated, "reasoningEffort", 64);
                copyAllowedStringField(incomingPrefs, updated, "activeEnvId", 256);
                copyAllowedStringField(incomingPrefs, updated, "lastCascadeId", 256);
                if (incomingPrefs.has("pinned") && !incomingPrefs.isNull("pinned")) {
                    updated.put("pinned", incomingPrefs.optBoolean("pinned", false));
                }
                if (incomingPrefs.has("lastOpenedAtMs") && !incomingPrefs.isNull("lastOpenedAtMs")) {
                    updated.put("lastOpenedAtMs", Math.max(0L, incomingPrefs.optLong("lastOpenedAtMs", 0L)));
                }

                // Optional metadata continuity fields (never secrets)
                copyAllowedStringField(req, updated, "projectId", 256);
                copyAllowedStringField(req, updated, "name", 256);
                copyAllowedStringField(req, updated, "projectPath", 2048);
                copyAllowedStringField(req, updated, "folderUri", 2048);
                updated.put("updatedAtMs", System.currentTimeMillis());

                workspacesMap.put(workspaceId, updated);
                store.put("schemaVersion", PRO_WORKSPACES_SCHEMA_VERSION);

                writeJsonAtomically(proWorkspacesFile, store);

                JSONObject resp = new JSONObject();
                resp.put("ok", true);
                resp.put("workspaceId", workspaceId);
                resp.put("prefs", buildNormalizedPrefs(updated));
                resp.put("proWorkspacesFile", proWorkspacesFile.getAbsolutePath());
                return resp.toString();
            } catch (JSONException je) {
                return errorJson("ERR_INVALID_JSON", safeMsg(je));
            } catch (Throwable t) {
                return errorJson("ERR_SAVE_WORKSPACE_PREFS", safeMsg(t));
            }
        }
    }

    public String validateWorkspacePathJson(String payloadJson) {
        try {
            JSONObject req = parseOptionalObject(payloadJson);
            String rawPath = firstNonEmpty(
                    req.optString("path", ""),
                    req.optString("projectPath", ""),
                    req.optString("workspacePath", ""),
                    req.optString("folderUri", "")
            );
            JSONObject validation = validateWorkspacePathInternal(rawPath);
            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("pathValidation", validation);
            return resp.toString();
        } catch (JSONException je) {
            return errorJson("ERR_INVALID_JSON", safeMsg(je));
        } catch (Throwable t) {
            return errorJson("ERR_VALIDATE_PATH", safeMsg(t));
        }
    }

    public String searchLocalWorkspaceIndexJson(String payloadJson) {
        try {
            JSONObject req = parseOptionalObject(payloadJson);
            String queryRaw = req.optString("query", "");
            String queryLower = queryRaw.trim().toLowerCase(Locale.US);

            int maxResults = clampInt(req.optInt("maxResults", DEFAULT_SEARCH_MAX_RESULTS), 1, 500);
            int maxDepth = clampInt(req.optInt("maxDepth", DEFAULT_SEARCH_MAX_DEPTH), 1, 8);
            int maxFilesPerWs = clampInt(
                    req.optInt("maxFilesPerWorkspace", DEFAULT_SEARCH_MAX_FILES_PER_WORKSPACE),
                    1, 5000);

            Set<String> filterIds = new LinkedHashSet<String>();
            JSONArray wsIdsArr = req.optJSONArray("workspaceIds");
            if (wsIdsArr != null) {
                for (int i = 0; i < wsIdsArr.length(); i++) {
                    String id = wsIdsArr.optString(i, "").trim();
                    if (!id.isEmpty()) {
                        filterIds.add(id);
                    }
                }
            }

            // Collect candidate workspace roots from payload ("workspaces" / "extraWorkspaces")
            // merged with disk projects/*.json and pro-workspaces.json.
            JSONObject listPayload = new JSONObject();
            JSONArray passedWs = req.optJSONArray("workspaces");
            if (passedWs == null) {
                passedWs = req.optJSONArray("extraWorkspaces");
            }
            if (passedWs != null) {
                listPayload.put("extraWorkspaces", passedWs);
            }
            JSONObject listed = new JSONObject(listWorkspacesAndValidateJson(listPayload.toString()));
            JSONArray workspaces = listed.optJSONArray("workspaces");

            JSONArray matchedFiles = new JSONArray();
            boolean truncated = false;
            int scannedTotal = 0;

            if (workspaces != null) {
                for (int i = 0; i < workspaces.length(); i++) {
                    if (matchedFiles.length() >= maxResults) {
                        truncated = true;
                        break;
                    }
                    JSONObject ws = workspaces.optJSONObject(i);
                    if (ws == null) {
                        continue;
                    }
                    String wsId = ws.optString("workspaceId", "");
                    if (!filterIds.isEmpty() && !filterIds.contains(wsId)) {
                        continue;
                    }
                    JSONObject pv = ws.optJSONObject("pathValidation");
                    if (pv == null || !pv.optBoolean("valid", false)) {
                        continue;
                    }
                    String canonicalRootStr = pv.optString("canonicalPath", "");
                    if (canonicalRootStr.isEmpty()) {
                        continue;
                    }
                    File rootDir = new File(canonicalRootStr).getCanonicalFile();
                    if (!rootDir.isDirectory()) {
                        continue;
                    }

                    SearchCounter counter = new SearchCounter();
                    Set<String> visitedDirs = new HashSet<String>();
                    searchDirectoryBounded(
                            wsId,
                            rootDir,
                            rootDir,
                            "",
                            0,
                            maxDepth,
                            maxFilesPerWs,
                            maxResults,
                            queryLower,
                            visitedDirs,
                            counter,
                            matchedFiles
                    );
                    scannedTotal += counter.scanned;
                    if (counter.truncated) {
                        truncated = true;
                    }
                }
            }

            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("localOnly", true);
            resp.put("modelCalls", 0);
            resp.put("query", queryRaw);
            resp.put("files", matchedFiles);
            resp.put("truncated", truncated);
            resp.put("scannedCount", scannedTotal);
            return resp.toString();
        } catch (JSONException je) {
            return errorJson("ERR_INVALID_JSON", safeMsg(je));
        } catch (Throwable t) {
            return errorJson("ERR_SEARCH_WORKSPACES", safeMsg(t));
        }
    }

    // ---- Internal Search Helpers ----

    private static final class SearchCounter {
        int scanned = 0;
        boolean truncated = false;
    }

    private void searchDirectoryBounded(
            String workspaceId,
            File canonicalRoot,
            File currentDir,
            String relPrefix,
            int depth,
            int maxDepth,
            int maxFilesPerWs,
            int maxResults,
            String queryLower,
            Set<String> visitedDirs,
            SearchCounter counter,
            JSONArray outFiles
    ) throws IOException, JSONException {
        if (outFiles.length() >= maxResults || counter.scanned >= maxFilesPerWs) {
            counter.truncated = true;
            return;
        }
        if (depth > maxDepth) {
            return;
        }
        if (!PathSafety.isInside(canonicalRoot, currentDir)) {
            return;
        }
        String canonicalDirPath = currentDir.getCanonicalPath();
        if (!visitedDirs.add(canonicalDirPath)) {
            return;
        }

        File[] children = currentDir.listFiles();
        if (children == null) {
            return;
        }
        Arrays.sort(children, new Comparator<File>() {
            @Override
            public int compare(File a, File b) {
                return a.getName().compareToIgnoreCase(b.getName());
            }
        });

        for (File child : children) {
            if (outFiles.length() >= maxResults || counter.scanned >= maxFilesPerWs) {
                counter.truncated = true;
                return;
            }
            String name = child.getName();
            if (".".equals(name) || "..".equals(name)) {
                continue;
            }
            if (!PathSafety.isInside(canonicalRoot, child)) {
                continue;
            }
            if (child.isDirectory()) {
                if (SKIP_DIRS.contains(name)) {
                    continue;
                }
                if (depth < maxDepth) {
                    String nextPrefix = relPrefix.isEmpty() ? name : (relPrefix + "/" + name);
                    searchDirectoryBounded(
                            workspaceId, canonicalRoot, child, nextPrefix,
                            depth + 1, maxDepth, maxFilesPerWs, maxResults,
                            queryLower, visitedDirs, counter, outFiles
                    );
                }
                continue;
            }
            if (!child.isFile()) {
                continue;
            }
            if (isBinaryFileName(name) || child.length() > MAX_SEARCH_FILE_BYTES) {
                continue;
            }

            counter.scanned++;
            String relPath = relPrefix.isEmpty() ? name : (relPrefix + "/" + name);
            if (queryLower.isEmpty()
                    || relPath.toLowerCase(Locale.US).contains(queryLower)
                    || name.toLowerCase(Locale.US).contains(queryLower)) {
                JSONObject item = new JSONObject();
                item.put("workspaceId", workspaceId);
                item.put("relativePath", relPath);
                item.put("fullPath", child.getCanonicalPath());
                item.put("name", name);
                item.put("sizeBytes", child.length());
                outFiles.put(item);
            }
        }
    }

    private static boolean isBinaryFileName(String name) {
        String lower = name.toLowerCase(Locale.US);
        int dot = lower.lastIndexOf('.');
        if (dot < 0) {
            return false;
        }
        return BINARY_EXTENSIONS.contains(lower.substring(dot));
    }

    // ---- Path Validation Helpers ----

    static JSONObject validateWorkspacePathInternal(String rawPathOrUri) throws JSONException {
        JSONObject out = new JSONObject();
        out.put("valid", false);
        out.put("readable", false);
        out.put("writable", false);
        out.put("isGitRepo", false);

        if (rawPathOrUri == null || rawPathOrUri.trim().isEmpty()) {
            out.put("status", "invalid_uri");
            out.put("canonicalPath", "");
            out.put("reason", "Workspace path is empty");
            return out;
        }
        if (rawPathOrUri.indexOf('\0') >= 0) {
            out.put("status", "invalid_uri");
            out.put("canonicalPath", "");
            out.put("reason", "Path contains NUL byte");
            return out;
        }

        String decodedPath;
        try {
            decodedPath = decodePathOrFileUri(rawPathOrUri.trim());
        } catch (IllegalArgumentException e) {
            out.put("status", "invalid_uri");
            out.put("canonicalPath", "");
            out.put("reason", e.getMessage());
            return out;
        }

        if (decodedPath.indexOf('\0') >= 0 || decodedPath.trim().isEmpty()) {
            out.put("status", "invalid_uri");
            out.put("canonicalPath", "");
            out.put("reason", "Decoded workspace path is invalid");
            return out;
        }

        try {
            File target = new File(decodedPath);
            String canonical = target.getCanonicalPath();
            out.put("canonicalPath", canonical);
            File canonicalFile = new File(canonical);

            if (!canonicalFile.exists()) {
                out.put("status", "missing");
                out.put("reason", "Directory does not exist");
                return out;
            }
            if (!canonicalFile.isDirectory()) {
                out.put("status", "not_directory");
                out.put("readable", canonicalFile.canRead());
                out.put("reason", "Path exists but is not a directory");
                return out;
            }

            boolean readable = canonicalFile.canRead();
            boolean writable = canonicalFile.canWrite();
            File[] probeList = readable ? canonicalFile.listFiles() : null;
            if (!readable || probeList == null) {
                out.put("status", "inaccessible");
                out.put("readable", false);
                out.put("writable", writable);
                out.put("reason", "Directory is not readable");
                return out;
            }

            File dotGit = new File(canonicalFile, ".git");
            boolean isGitRepo = dotGit.isDirectory() || dotGit.isFile();

            out.put("valid", true);
            out.put("status", "ok");
            out.put("readable", true);
            out.put("writable", writable);
            out.put("isGitRepo", isGitRepo);
            out.put("reason", "");
            return out;
        } catch (SecurityException se) {
            out.put("status", "inaccessible");
            out.put("canonicalPath", "");
            out.put("reason", "Access denied: " + safeMsg(se));
            return out;
        } catch (IOException ioe) {
            out.put("status", "inaccessible");
            out.put("canonicalPath", "");
            out.put("reason", "Cannot resolve canonical path: " + safeMsg(ioe));
            return out;
        }
    }

    static String decodePathOrFileUri(String raw) {
        if (raw.regionMatches(true, 0, "file:/", 0, 6)) {
            try {
                URI uri = new URI(raw);
                if (!"file".equalsIgnoreCase(uri.getScheme())) {
                    throw new IllegalArgumentException("Unsupported URI scheme: " + uri.getScheme());
                }
                if (uri.getAuthority() != null && !uri.getAuthority().isEmpty()
                        && !"localhost".equalsIgnoreCase(uri.getAuthority())) {
                    throw new IllegalArgumentException("Unsupported non-local file URI host: " + uri.getAuthority());
                }
                String path = uri.getPath();
                if (path == null || path.isEmpty()) {
                    throw new IllegalArgumentException("Empty file URI path");
                }
                if (path.indexOf('\0') >= 0) {
                    throw new IllegalArgumentException("NUL byte in file URI");
                }
                // Handle Windows file:///C:/... -> C:/...
                if (File.separatorChar == '\\' && path.length() >= 3
                        && path.charAt(0) == '/'
                        && Character.isLetter(path.charAt(1))
                        && path.charAt(2) == ':') {
                    path = path.substring(1);
                }
                return path;
            } catch (IllegalArgumentException iae) {
                throw iae;
            } catch (Exception e) {
                throw new IllegalArgumentException("Malformed file URI: " + e.getMessage());
            }
        }
        if (URI_SCHEME_PREFIX.matcher(raw).matches()) {
            throw new IllegalArgumentException("Unsupported non-file URI");
        }
        if (raw.indexOf('%') >= 0 && raw.startsWith("/")) {
            try {
                return URLDecoder.decode(raw.replace("+", "%2B"), "UTF-8");
            } catch (Exception e) {
                throw new IllegalArgumentException("Malformed percent-encoded path");
            }
        }
        return raw;
    }

    // ---- Project JSON & Store Helpers ----

    private static boolean hasWorkspacePathData(JSONObject proj) {
        if (proj == null) {
            return false;
        }
        if (!firstNonEmpty(
                proj.optString("projectPath", ""),
                proj.optString("path", ""),
                proj.optString("folderUri", ""),
                proj.optString("workspaceUri", ""),
                proj.optString("uri", "")
        ).isEmpty()) {
            return true;
        }
        JSONObject resObj = proj.optJSONObject("projectResources");
        if (resObj != null) {
            JSONArray resources = resObj.optJSONArray("resources");
            if (resources != null && resources.length() > 0) {
                return true;
            }
        }
        return false;
    }

    private static JSONObject extractWorkspaceFromProjectJson(String fileName, JSONObject proj) throws JSONException {
        if (proj == null) {
            return null;
        }
        String rawFolderUri = firstNonEmpty(
                proj.optString("folderUri", ""),
                proj.optString("workspaceUri", ""),
                proj.optString("uri", "")
        );
        String rawProjectPath = firstNonEmpty(
                proj.optString("projectPath", ""),
                proj.optString("path", "")
        );

        if (rawFolderUri.isEmpty() && rawProjectPath.isEmpty()) {
            JSONObject resObj = proj.optJSONObject("projectResources");
            if (resObj != null) {
                JSONArray resources = resObj.optJSONArray("resources");
                if (resources != null) {
                    for (int i = 0; i < resources.length(); i++) {
                        JSONObject r = resources.optJSONObject(i);
                        if (r == null) {
                            continue;
                        }
                        String fUri = r.optString("folderUri", "");
                        if (fUri.isEmpty()) {
                            JSONObject gitFolder = r.optJSONObject("gitFolder");
                            if (gitFolder != null) {
                                fUri = gitFolder.optString("folderUri", "");
                            }
                        }
                        if (!fUri.isEmpty()) {
                            rawFolderUri = fUri;
                            break;
                        }
                    }
                }
            }
        }

        if (rawProjectPath.isEmpty() && !rawFolderUri.isEmpty()) {
            try {
                rawProjectPath = decodePathOrFileUri(rawFolderUri);
            } catch (IllegalArgumentException ignored) {
                rawProjectPath = rawFolderUri;
            }
        }

        String stem = fileName.endsWith(".json")
                ? fileName.substring(0, fileName.length() - 5)
                : fileName;
        String projectId = firstNonEmpty(proj.optString("projectId", ""), proj.optString("id", ""), stem);
        String workspaceId = firstNonEmpty(
                proj.optString("workspaceId", ""),
                deriveWorkspaceId(projectId, rawProjectPath, rawFolderUri)
        );
        String name = firstNonEmpty(
                proj.optString("name", ""),
                inferNameFromPath(rawProjectPath, projectId)
        );

        String activeEnvId = proj.optString("activeEnvId", "");
        if (activeEnvId.isEmpty()) {
            JSONObject envs = proj.optJSONObject("environments");
            if (envs != null) {
                JSONArray envArr = envs.optJSONArray("environments");
                if (envArr != null && envArr.length() > 0) {
                    JSONObject firstEnv = envArr.optJSONObject(0);
                    if (firstEnv != null) {
                        activeEnvId = firstNonEmpty(firstEnv.optString("id", ""), firstEnv.optString("name", ""));
                    }
                }
            }
        }

        JSONObject ws = new JSONObject();
        ws.put("workspaceId", workspaceId);
        ws.put("projectId", projectId);
        ws.put("name", name);
        ws.put("projectPath", rawProjectPath);
        ws.put("folderUri", rawFolderUri.isEmpty() ? toFileUriIfLocal(rawProjectPath) : rawFolderUri);
        ws.put("activeEnvId", activeEnvId);
        ws.put("source", "project_json");
        ws.put("projectJsonFile", fileName);
        return ws;
    }

    private static JSONObject normalizeIncomingWorkspace(JSONObject item) throws JSONException {
        String rawPath = firstNonEmpty(
                item.optString("projectPath", ""),
                item.optString("path", "")
        );
        String rawUri = firstNonEmpty(
                item.optString("folderUri", ""),
                item.optString("workspaceUri", ""),
                item.optString("uri", "")
        );
        if (rawPath.isEmpty() && !rawUri.isEmpty()) {
            try {
                rawPath = decodePathOrFileUri(rawUri);
            } catch (IllegalArgumentException ignored) {
                rawPath = rawUri;
            }
        }
        String projectId = firstNonEmpty(item.optString("projectId", ""), item.optString("id", ""));
        String workspaceId = firstNonEmpty(
                item.optString("workspaceId", ""),
                deriveWorkspaceId(projectId, rawPath, rawUri)
        );
        if (workspaceId.isEmpty()) {
            return null;
        }
        String name = firstNonEmpty(
                item.optString("name", ""),
                inferNameFromPath(rawPath, !projectId.isEmpty() ? projectId : workspaceId)
        );
        JSONObject ws = new JSONObject();
        ws.put("workspaceId", workspaceId);
        ws.put("projectId", projectId.isEmpty() ? workspaceId : projectId);
        ws.put("name", name);
        ws.put("projectPath", rawPath);
        ws.put("folderUri", rawUri.isEmpty() ? toFileUriIfLocal(rawPath) : rawUri);
        ws.put("activeEnvId", item.optString("activeEnvId", ""));
        ws.put("source", "js");
        return ws;
    }

    private static void mergeWorkspaceEntry(
            Map<String, JSONObject> byId,
            Map<String, String> pathToId,
            JSONObject incoming
    ) throws JSONException {
        String wsId = incoming.optString("workspaceId", "").trim();
        String pathKey = normalizePathKey(firstNonEmpty(
                incoming.optString("projectPath", ""),
                incoming.optString("folderUri", "")
        ));
        if (wsId.isEmpty() && !pathKey.isEmpty()) {
            wsId = pathToId.get(pathKey);
        }
        if (wsId == null || wsId.isEmpty()) {
            return;
        }
        String existingKeyForPath = !pathKey.isEmpty() ? pathToId.get(pathKey) : null;
        if (!byId.containsKey(wsId) && existingKeyForPath != null && byId.containsKey(existingKeyForPath)) {
            wsId = existingKeyForPath;
        }

        JSONObject target = byId.get(wsId);
        if (target == null) {
            incoming.put("workspaceId", wsId);
            byId.put(wsId, incoming);
            if (!pathKey.isEmpty()) {
                pathToId.put(pathKey, wsId);
            }
            return;
        }

        if (target.optString("name", "").isEmpty() && !incoming.optString("name", "").isEmpty()) {
            target.put("name", incoming.optString("name", ""));
        }
        if (target.optString("projectId", "").isEmpty() && !incoming.optString("projectId", "").isEmpty()) {
            target.put("projectId", incoming.optString("projectId", ""));
        }
        if (target.optString("projectPath", "").isEmpty() && !incoming.optString("projectPath", "").isEmpty()) {
            target.put("projectPath", incoming.optString("projectPath", ""));
        }
        if (target.optString("folderUri", "").isEmpty() && !incoming.optString("folderUri", "").isEmpty()) {
            target.put("folderUri", incoming.optString("folderUri", ""));
        }
        if (target.optString("activeEnvId", "").isEmpty() && !incoming.optString("activeEnvId", "").isEmpty()) {
            target.put("activeEnvId", incoming.optString("activeEnvId", ""));
        }
    }

    private JSONObject readProWorkspacesStoreLocked() throws IOException {
        if (IoUtil.isSymbolicLink(proWorkspacesFile)) throw new IOException("Workspace preferences must not be a symbolic link");
        if (!proWorkspacesFile.exists()) return emptyProWorkspacesStore();
        if (!proWorkspacesFile.isFile()) throw new IOException("Workspace preferences are not a regular file");
        try {
            String raw = new String(IoUtil.readFileBytes(proWorkspacesFile), StandardCharsets.UTF_8);
            JSONObject obj = new JSONObject(raw);
            if (obj.optInt("schemaVersion", PRO_WORKSPACES_SCHEMA_VERSION) != PRO_WORKSPACES_SCHEMA_VERSION
                    || obj.optJSONObject("workspaces") == null) {
                throw new IOException("Invalid workspace preference schema; original retained");
            }
            return obj;
        } catch (JSONException malformed) {
            throw new IOException("Cannot parse workspace preferences; original retained", malformed);
        }
    }

    private static JSONObject emptyProWorkspacesStore() {
        JSONObject store = new JSONObject();
        try {
            store.put("schemaVersion", PRO_WORKSPACES_SCHEMA_VERSION);
            store.put("workspaces", new JSONObject());
        } catch (JSONException ignored) {
        }
        return store;
    }

    private static JSONObject buildNormalizedPrefs(JSONObject raw) throws JSONException {
        JSONObject p = new JSONObject();
        if (raw == null) {
            p.put("modelPreference", "");
            p.put("reasoningEffort", "");
            p.put("activeEnvId", "");
            p.put("lastCascadeId", "");
            p.put("pinned", false);
            p.put("lastOpenedAtMs", 0L);
            return p;
        }
        p.put("modelPreference", raw.optString("modelPreference", ""));
        p.put("reasoningEffort", raw.optString("reasoningEffort", ""));
        p.put("activeEnvId", raw.optString("activeEnvId", ""));
        p.put("lastCascadeId", raw.optString("lastCascadeId", ""));
        p.put("pinned", raw.optBoolean("pinned", false));
        p.put("lastOpenedAtMs", Math.max(0L, raw.optLong("lastOpenedAtMs", 0L)));
        return p;
    }

    private static void writeJsonAtomically(File target, JSONObject doc) throws IOException, JSONException {
        if (IoUtil.isSymbolicLink(target)) throw new IOException("Refusing to write to symbolic link: " + target);
        if (!com.agy.util.AtomicFileWriter.writeBytes(target, doc.toString(2).getBytes(StandardCharsets.UTF_8))) {
            throw new IOException("Atomic replacement failed; original workspace preferences retained");
        }
    }

    // ---- Utility Helpers ----

    private static JSONObject parseOptionalObject(String payloadJson) throws JSONException {
        if (payloadJson == null || payloadJson.trim().isEmpty()) {
            return new JSONObject();
        }
        return new JSONObject(payloadJson);
    }

    private static boolean isValidWorkspaceId(String id) {
        if (id == null || id.isEmpty() || id.length() > 512) {
            return false;
        }
        if (id.indexOf('\0') >= 0 || id.indexOf('\n') >= 0 || id.indexOf('\r') >= 0) {
            return false;
        }
        return !isForbiddenSecretName(id);
    }

    private static boolean isForbiddenSecretName(String name) {
        String lower = name.toLowerCase(Locale.US);
        return lower.contains("agy-accounts")
                || lower.contains("accounts.vault")
                || lower.contains("accounts-summary")
                || lower.contains("jetski-standalone-oauth-token")
                || SensitiveDataRedactor.containsSecretMaterial(name);
    }

    private static void copyAllowedStringField(JSONObject src, JSONObject dst, String key, int maxLen) throws JSONException {
        if (!src.has(key)) {
            return;
        }
        if (src.isNull(key)) {
            dst.put(key, "");
            return;
        }
        String val = src.optString(key, "");
        if (val.indexOf('\0') >= 0) {
            val = val.replace("\0", "");
        }
        if (val.length() > maxLen) {
            val = val.substring(0, maxLen);
        }
        dst.put(key, val);
    }

    private static JSONObject copyJsonObject(JSONObject src) throws JSONException {
        JSONObject copy = new JSONObject();
        Iterator<String> keys = src.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            copy.put(k, src.opt(k));
        }
        return copy;
    }

    private static String deriveWorkspaceId(String projectId, String rawPath, String rawUri) {
        if (projectId != null && !projectId.isEmpty()) {
            return projectId;
        }
        String base = firstNonEmpty(rawPath, rawUri);
        if (base.isEmpty()) {
            return "";
        }
        return base.replace('\\', '/');
    }

    private static String normalizePathKey(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "";
        }
        String s = raw.trim();
        try {
            s = decodePathOrFileUri(s);
        } catch (IllegalArgumentException ignored) {
        }
        s = s.replace('\\', '/');
        while (s.length() > 1 && s.endsWith("/")) {
            s = s.substring(0, s.length() - 1);
        }
        if (File.separatorChar == '\\') {
            s = s.toLowerCase(Locale.US);
        }
        return s;
    }

    private static String toFileUriIfLocal(String path) {
        if (path == null || path.isEmpty()) {
            return "";
        }
        if (path.startsWith("file://")) {
            return path;
        }
        String norm = path.replace('\\', '/');
        if (norm.startsWith("/")) {
            return "file://" + norm;
        }
        if (norm.length() >= 2 && Character.isLetter(norm.charAt(0)) && norm.charAt(1) == ':') {
            return "file:///" + norm;
        }
        return "";
    }

    private static String inferNameFromPath(String path, String fallback) {
        if (path == null || path.isEmpty()) {
            return fallback;
        }
        String norm = path.replace('\\', '/');
        while (norm.length() > 1 && norm.endsWith("/")) {
            norm = norm.substring(0, norm.length() - 1);
        }
        int slash = norm.lastIndexOf('/');
        String base = slash >= 0 ? norm.substring(slash + 1) : norm;
        return base.isEmpty() ? fallback : base;
    }

    private static String firstNonEmpty(String... values) {
        for (String v : values) {
            if (v != null && !v.trim().isEmpty()) {
                return v.trim();
            }
        }
        return "";
    }

    private static int clampInt(int value, int min, int max) {
        if (value < min) {
            return min;
        }
        if (value > max) {
            return max;
        }
        return value;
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
