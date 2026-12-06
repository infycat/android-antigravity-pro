package com.agy.backup;

import android.content.Context;
import android.util.Base64;
import android.util.Log;

import com.agy.prompts.PromptManager;
import com.agy.runtime.RuntimeConfig;
import com.agy.runtime.RuntimePaths;
import com.agy.theme.ThemePrefs;
import com.agy.ui.webview.DesktopModePrefs;
import com.agy.usage.UsageIndexManager;
import com.agy.util.PathSafety;
import com.agy.util.SensitiveDataRedactor;
import com.agy.util.Sha256;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * Granular, secret-excluding ZIP backup, pre-flight dry-run, and copy-first
 * atomic restore manager for Antigravity Pro categories:
 * {@code prompts}, {@code settings}, {@code usage_index}, and {@code projects}.
 * <p>
 * NEVER includes or modifies {@code agy-accounts/*} or
 * {@code jetski-standalone-oauth-token}.
 */
public final class BackupManager {

    private static final String TAG = "BackupManager";

    public static final String FORMAT_ID = "agy-pro-backup";
    public static final int SCHEMA_VERSION = 1;

    public static final String CATEGORY_PROMPTS = "prompts";
    public static final String CATEGORY_SETTINGS = "settings";
    public static final String CATEGORY_USAGE_INDEX = "usage_index";
    public static final String CATEGORY_PROJECTS = "projects";

    private static final List<String> ALL_CATEGORIES = Collections.unmodifiableList(Arrays.asList(
            CATEGORY_PROMPTS, CATEGORY_SETTINGS, CATEGORY_USAGE_INDEX, CATEGORY_PROJECTS
    ));

    private static final Set<String> ALLOWED_WEB_SETTINGS_KEYS = Collections.unmodifiableSet(new HashSet<String>(Arrays.asList(
            "ag_ui_lang",
            "ag_desktop_mode",
            "agy_auto_compact",
            "agy.workflows.deprecation_banner_dismissed"
    )));

    private static final int MAX_ZIP_ENTRIES = 2000;
    private static final long MAX_ENTRY_BYTES = 32L * 1024L * 1024L;
    private static final long MAX_TOTAL_UNCOMPRESSED_BYTES = 128L * 1024L * 1024L;
    private static final long MAX_BASE64_EXPORT_BYTES = 32L * 1024L * 1024L;
    private static final long SPACE_MARGIN_BYTES = 16L * 1024L * 1024L;

    private static final Pattern SAFE_FILENAME = Pattern.compile("^[A-Za-z0-9._-]+$");
    private static final Pattern SAFE_PROJECT_JSON = Pattern.compile("^[A-Za-z0-9._-]+\\.json$");

    private final Context appContext;
    private final UsageIndexManager usageIndexManager;
    private final StorageSpaceProvider spaceProvider;
    private final Object lock = new Object();

    public BackupManager(Context context) {
        this(context, new UsageIndexManager(context), new AndroidStorageSpaceProvider());
    }

    public BackupManager(Context context, UsageIndexManager usageIndexManager, StorageSpaceProvider spaceProvider) {
        this.appContext = context.getApplicationContext();
        this.usageIndexManager = usageIndexManager != null ? usageIndexManager : new UsageIndexManager(this.appContext);
        this.spaceProvider = spaceProvider != null ? spaceProvider : new AndroidStorageSpaceProvider();
    }

    public File backupsDir() {
        return new File(appContext.getFilesDir(), "backups");
    }

    public String listBackupFilesJson() {
        synchronized (lock) {
            try {
                File dir = backupsDir();
                JSONArray arr = new JSONArray();
                if (dir.isDirectory()) {
                    File[] files = dir.listFiles();
                    if (files != null) {
                        Arrays.sort(files, new Comparator<File>() {
                            @Override
                            public int compare(File a, File b) {
                                return Long.compare(b.lastModified(), a.lastModified());
                            }
                        });
                        for (File f : files) {
                            if (f.isFile() && f.getName().endsWith(".zip") && !com.agy.util.IoUtil.isSymbolicLink(f)) {
                                arr.put(new JSONObject()
                                        .put("fileName", f.getName())
                                        .put("filePath", f.getAbsolutePath())
                                        .put("bytes", f.length())
                                        .put("modifiedAtMs", f.lastModified()));
                            }
                        }
                    }
                }
                return new JSONObject()
                        .put("ok", true)
                        .put("backupsDir", dir.getAbsolutePath())
                        .put("backups", arr)
                        .toString();
            } catch (Throwable t) {
                return errorJson("ERR_LIST_BACKUPS", safeMsg(t));
            }
        }
    }

    public String exportBackupJson(String payloadJson) {
        synchronized (lock) {
            File tmpZip = null;
            try {
                JSONObject req = parseJsonObject(payloadJson);
                List<String> categories = parseRequestedCategories(req, true);
                if (categories.isEmpty()) {
                    return errorJson("ERR_NO_CATEGORIES", "Select at least one backup category");
                }

                String fileName = sanitizeArchiveFileName(req.optString("fileName", ""));
                boolean includeBase64 = req.optBoolean("includeBase64", false);
                JSONObject rawWebSettings = req.optJSONObject("webSettings");
                if (rawWebSettings == null) {
                    rawWebSettings = req.optJSONObject("webPrefs");
                }
                JSONObject webSettings = sanitizeWebSettings(rawWebSettings);

                Map<String, byte[]> entryBytes = new LinkedHashMap<String, byte[]>();
                Map<String, String> entryCategories = new LinkedHashMap<String, String>();

                for (String cat : categories) {
                    if (CATEGORY_PROMPTS.equals(cat)) {
                        collectPromptsEntries(entryBytes, entryCategories);
                    } else if (CATEGORY_SETTINGS.equals(cat)) {
                        collectSettingsEntries(entryBytes, entryCategories, webSettings);
                    } else if (CATEGORY_USAGE_INDEX.equals(cat)) {
                        collectUsageEntries(entryBytes, entryCategories);
                    } else if (CATEGORY_PROJECTS.equals(cat)) {
                        collectProjectsEntries(entryBytes, entryCategories);
                    }
                }

                JSONArray manifestEntries = new JSONArray();
                for (Map.Entry<String, byte[]> e : entryBytes.entrySet()) {
                    String entryPath = e.getKey();
                    byte[] data = e.getValue();
                    if (isForbiddenSecretPath(entryPath)) {
                        return errorJson("ERR_SECRET_MATERIAL_BLOCKED",
                                "Refused to export forbidden credential path: " + entryPath);
                    }
                    if (SensitiveDataRedactor.containsSecretMaterial(data)) {
                        return errorJson("ERR_SECRET_MATERIAL_BLOCKED",
                                "Refused to export entry containing secret material: " + entryPath);
                    }
                    String sha = Sha256.of(new ByteArrayInputStream(data));
                    manifestEntries.put(new JSONObject()
                            .put("path", entryPath)
                            .put("category", entryCategories.get(entryPath))
                            .put("sha256", sha)
                            .put("bytes", data.length));
                }

                JSONObject manifest = new JSONObject();
                manifest.put("format", FORMAT_ID);
                manifest.put("schemaVersion", SCHEMA_VERSION);
                manifest.put("createdAtMs", System.currentTimeMillis());
                manifest.put("appVersionName", RuntimeConfig.APP_VERSION_NAME);
                manifest.put("appVersionCode", RuntimeConfig.APP_VERSION_CODE);
                manifest.put("categories", new JSONArray(categories));
                manifest.put("secretExcluded", true);
                manifest.put("excludedItems", new JSONArray(Arrays.asList(
                        "agy-accounts",
                        "jetski-standalone-oauth-token",
                        "oauth_tokens",
                        "agy_session_csrf_token"
                )));
                manifest.put("entries", manifestEntries);

                byte[] manifestBytes = manifest.toString(2).getBytes(StandardCharsets.UTF_8);

                File dir = backupsDir();
                if (!dir.exists() && !dir.mkdirs()) {
                    return errorJson("ERR_STORAGE_IO", "Cannot create backups directory");
                }
                tmpZip = new File(dir, fileName + ".tmp." + UUID.randomUUID().toString());
                try (FileOutputStream zipFileStream = new FileOutputStream(tmpZip);
                     ZipOutputStream zos = new ZipOutputStream(zipFileStream)) {
                    writeZipEntry(zos, "manifest.json", manifestBytes);
                    for (Map.Entry<String, byte[]> e : entryBytes.entrySet()) {
                        writeZipEntry(zos, e.getKey(), e.getValue());
                    }
                    zos.finish();
                    zos.flush();
                    zipFileStream.getFD().sync();
                }

                File finalZip = new File(dir, fileName);
                // One atomic replacement: never delete a prior backup to retry publication.
                android.system.Os.rename(tmpZip.getAbsolutePath(), finalZip.getAbsolutePath());
                tmpZip = null;

                String zipSha256 = Sha256.of(finalZip);
                JSONObject resp = new JSONObject();
                resp.put("ok", true);
                resp.put("format", FORMAT_ID);
                resp.put("schemaVersion", SCHEMA_VERSION);
                resp.put("fileName", finalZip.getName());
                resp.put("filePath", finalZip.getAbsolutePath());
                resp.put("bytes", finalZip.length());
                resp.put("sha256", zipSha256);
                resp.put("categories", new JSONArray(categories));
                resp.put("secretExcluded", true);
                resp.put("manifest", manifest);

                if (includeBase64 && finalZip.length() <= MAX_BASE64_EXPORT_BYTES) {
                    byte[] rawZip = com.agy.util.IoUtil.readFileBytes(finalZip);
                    resp.put("zipBase64", Base64.encodeToString(rawZip, Base64.NO_WRAP));
                }
                return resp.toString();
            } catch (IllegalArgumentException iae) {
                return errorJson("ERR_INVALID_REQUEST", safeMsg(iae));
            } catch (Throwable t) {
                return errorJson("ERR_EXPORT_FAILED", safeMsg(t));
            } finally {
                if (tmpZip != null && tmpZip.exists()) {
                    tmpZip.delete();
                }
            }
        }
    }

    public String preflightBackupImportJson(String payloadJson) {
        synchronized (lock) {
            File stagingDir = null;
            try {
                JSONObject req = parseJsonObject(payloadJson);
                File baseStaging = new File(appContext.getFilesDir(), ".backup-staging");
                stagingDir = new File(baseStaging, UUID.randomUUID().toString());
                if (!stagingDir.mkdirs()) {
                    return errorJson("ERR_STORAGE_IO", "Cannot create staging directory");
                }
                PreflightResult pf = runPreflightIntoStaging(req, stagingDir);
                return pf.response.toString();
            } catch (Throwable t) {
                return errorJson("ERR_PREFLIGHT_FAILED", safeMsg(t));
            } finally {
                deleteTree(stagingDir);
            }
        }
    }

    public String commitBackupImportJson(String payloadJson) {
        synchronized (lock) {
            File stagingDir = null;
            File rollbackDir = null;
            RollbackSnapshot rollbackSnap = null;
            boolean restoreStarted = false;
            boolean retainRollback = false;
            try {
                JSONObject req = parseJsonObject(payloadJson);
                File baseStaging = new File(appContext.getFilesDir(), ".backup-staging");
                stagingDir = new File(baseStaging, UUID.randomUUID().toString());
                if (!stagingDir.mkdirs()) {
                    return errorJsonWithPreserved("ERR_STORAGE_IO", "Cannot create staging directory", false);
                }

                PreflightResult pf = runPreflightIntoStaging(req, stagingDir);
                if (!pf.ok || !pf.canCommit) {
                    JSONObject err = new JSONObject(pf.response.toString());
                    err.put("committed", false);
                    err.put("preservedOriginal", true);
                    if (!err.has("ok") || err.optBoolean("ok", false)) {
                        err.put("ok", false);
                        err.put("errorCode", pf.errorCode != null ? pf.errorCode : "ERR_PREFLIGHT_BLOCKED");
                        if (!err.has("error")) {
                            err.put("error", "Pre-flight checks blocked commit");
                        }
                    }
                    return err.toString();
                }

                File baseRollback = new File(appContext.getFilesDir(), ".backup-rollback");
                rollbackDir = new File(baseRollback, UUID.randomUUID().toString());
                if (!rollbackDir.mkdirs()) {
                    return errorJsonWithPreserved("ERR_STORAGE_IO", "Cannot create rollback directory", false);
                }

                // Copy-first rollback snapshot of ONLY the selected categories
                rollbackSnap = captureRollbackSnapshot(pf.selectedCategories, rollbackDir);
                persistRollbackJournal(rollbackSnap);
                restoreStarted = true;

                JSONObject appliedWebPrefs = null;
                List<String> appliedCategories = new ArrayList<String>();

                for (String cat : pf.selectedCategories) {
                    if (CATEGORY_PROMPTS.equals(cat)) {
                        applyPromptsRestore(pf, req);
                        appliedCategories.add(cat);
                    } else if (CATEGORY_SETTINGS.equals(cat)) {
                        appliedWebPrefs = applySettingsRestore(pf);
                        appliedCategories.add(cat);
                    } else if (CATEGORY_USAGE_INDEX.equals(cat)) {
                        applyUsageRestore(pf);
                        appliedCategories.add(cat);
                    } else if (CATEGORY_PROJECTS.equals(cat)) {
                        applyProjectsRestore(pf, req);
                        appliedCategories.add(cat);
                    }
                }

                JSONObject resp = new JSONObject();
                resp.put("ok", true);
                resp.put("committed", true);
                resp.put("mode", pf.mode);
                resp.put("appliedCategories", new JSONArray(appliedCategories));
                resp.put("accountsUntouched", true);
                resp.put("preservedOriginal", false);
                if (appliedWebPrefs != null) {
                    resp.put("webPrefs", appliedWebPrefs);
                }
                resp.put("categories", pf.response.optJSONObject("categories"));
                return resp.toString();
            } catch (Throwable t) {
                boolean rolledBack = false;
                if (restoreStarted && rollbackSnap != null) {
                    rolledBack = restoreFromRollbackSnapshot(rollbackSnap);
                }
                retainRollback = restoreStarted && !rolledBack && rollbackDir != null && rollbackDir.isDirectory();
                String error = errorJsonWithPreserved(
                        extractCode(t, "ERR_COMMIT_FAILED"), safeMsg(t), rolledBack, !restoreStarted || rolledBack);
                try {
                    JSONObject failure = new JSONObject(error);
                    failure.put("rollbackRetained", retainRollback);
                    if (retainRollback) {
                        failure.put("rollbackDirectory", rollbackDir.getAbsolutePath());
                    }
                    return failure.toString();
                } catch (JSONException ignored) {
                    return error;
                }
            } finally {
                deleteTree(stagingDir);
                if (!retainRollback) deleteTree(rollbackDir);
            }
        }
    }

    // ---- Export collectors ----

    private void collectPromptsEntries(Map<String, byte[]> entries, Map<String, String> cats) throws Exception {
        File promptsFile = new File(appContext.getFilesDir(), "system-prompts.json");
        byte[] promptsBytes;
        if (promptsFile.isFile()) {
            promptsBytes = com.agy.util.IoUtil.readFileBytes(promptsFile);
        } else {
            JSONObject state = new JSONObject(PromptManager.getStateJson(appContext));
            JSONObject fallback = new JSONObject()
                    .put("schemaVersion", state.optInt("schemaVersion", 3))
                    .put("active", state.optString("active", "default"))
                    .put("profiles", state.optJSONArray("profiles") != null ? state.optJSONArray("profiles") : new JSONArray());
            promptsBytes = fallback.toString(2).getBytes(StandardCharsets.UTF_8);
        }
        entries.put("prompts/system-prompts.json", promptsBytes);
        cats.put("prompts/system-prompts.json", CATEGORY_PROMPTS);

        File histFile = new File(appContext.getFilesDir(), "system-prompts-history.json");
        if (histFile.isFile()) {
            entries.put("prompts/system-prompts-history.json", com.agy.util.IoUtil.readFileBytes(histFile));
            cats.put("prompts/system-prompts-history.json", CATEGORY_PROMPTS);
        }
    }

    private void collectSettingsEntries(Map<String, byte[]> entries, Map<String, String> cats,
                                        JSONObject webSettings) throws Exception {
        JSONObject nativePrefs = new JSONObject();
        nativePrefs.put("themeMode", ThemePrefs.load(appContext));
        nativePrefs.put("desktopMode", DesktopModePrefs.isDesktopMode(appContext));

        JSONObject settingsObj = new JSONObject();
        settingsObj.put("schemaVersion", 1);
        settingsObj.put("nativePrefs", nativePrefs);
        settingsObj.put("webPrefs", webSettings != null ? webSettings : new JSONObject());
        settingsObj.put("accountsExcluded", true);

        File geminiConfigDir = new File(new RuntimePaths(appContext).getGeminiDir(), "config");
        File agentsMd = new File(geminiConfigDir, "AGENTS.md");
        if (agentsMd.isFile() && !com.agy.util.IoUtil.isSymbolicLink(agentsMd)) {
            settingsObj.put("agentsMd", new String(com.agy.util.IoUtil.readFileBytes(agentsMd), StandardCharsets.UTF_8));
        } else {
            settingsObj.put("agentsMd", JSONObject.NULL);
        }

        byte[] bytes = settingsObj.toString(2).getBytes(StandardCharsets.UTF_8);
        entries.put("settings/settings.json", bytes);
        cats.put("settings/settings.json", CATEGORY_SETTINGS);
    }

    private void collectUsageEntries(Map<String, byte[]> entries, Map<String, String> cats) throws Exception {
        JSONObject exported = usageIndexManager.exportBackupCategoryJson();
        if (!exported.optBoolean("ok", false)) {
            throw new IOException(exported.optString("error", "Failed to export usage_index"));
        }
        byte[] bytes = exported.toString(2).getBytes(StandardCharsets.UTF_8);
        entries.put("usage/usage_index_v2.json", bytes);
        cats.put("usage/usage_index_v2.json", CATEGORY_USAGE_INDEX);
    }

    private void collectProjectsEntries(Map<String, byte[]> entries, Map<String, String> cats) throws Exception {
        File projectsDir = new RuntimePaths(appContext).getProjectsDir();
        JSONArray fileList = new JSONArray();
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
                    if (!SAFE_PROJECT_JSON.matcher(name).matches() || isForbiddenSecretPath(name)) {
                        continue;
                    }
                    if (!PathSafety.isInside(projectsDir, f)) {
                        continue;
                    }
                    byte[] raw = com.agy.util.IoUtil.readFileBytes(f);
                    String entryPath = "projects/files/" + name;
                    entries.put(entryPath, raw);
                    cats.put(entryPath, CATEGORY_PROJECTS);
                    fileList.put(name);
                }
            }
        }
        JSONObject idx = new JSONObject();
        idx.put("schemaVersion", 1);
        idx.put("files", fileList);
        byte[] idxBytes = idx.toString(2).getBytes(StandardCharsets.UTF_8);
        entries.put("projects/projects.json", idxBytes);
        cats.put("projects/projects.json", CATEGORY_PROJECTS);
    }

    // ---- Pre-flight verification ----

    private static final class PreflightResult {
        boolean ok;
        boolean canCommit;
        String errorCode;
        String mode;
        List<String> selectedCategories = new ArrayList<String>();
        File stagingDir;
        JSONObject manifest;
        JSONObject promptsSource;
        JSONObject promptsHistorySource;
        JSONObject settingsSource;
        JSONObject usageSource;
        List<String> projectFileNames = new ArrayList<String>();
        JSONObject response = new JSONObject();
    }

    private PreflightResult runPreflightIntoStaging(JSONObject req, File stagingDir) throws Exception {
        PreflightResult res = new PreflightResult();
        res.stagingDir = stagingDir;

        String mode = req.optString("mode", "merge").trim();
        if (!"merge".equals(mode) && !"replace".equals(mode)) {
            return failPreflight(res, "ERR_INVALID_MODE", "Unsupported restore mode: " + mode);
        }
        res.mode = mode;

        File sourceZip = resolveInputZipFile(req, stagingDir);
        if (sourceZip == null || !sourceZip.isFile()) {
            return failPreflight(res, "ERR_ARCHIVE_NOT_FOUND", "Backup archive not found");
        }

        Map<String, ExtractedEntry> extracted = new LinkedHashMap<String, ExtractedEntry>();
        try {
            extractAndValidateZip(sourceZip, stagingDir, extracted);
        } catch (PreflightAbortException pae) {
            return failPreflight(res, pae.errorCode, pae.getMessage());
        } catch (Throwable t) {
            return failPreflight(res, "ERR_CORRUPT_ARCHIVE", "Failed reading backup ZIP: " + safeMsg(t));
        }

        ExtractedEntry manifestEntry = extracted.get("manifest.json");
        if (manifestEntry == null) {
            return failPreflight(res, "ERR_MISSING_MANIFEST", "Backup archive missing manifest.json");
        }
        JSONObject manifest;
        try {
            manifest = new JSONObject(new String(com.agy.util.IoUtil.readFileBytes(manifestEntry.file), StandardCharsets.UTF_8));
        } catch (Exception e) {
            return failPreflight(res, "ERR_INVALID_MANIFEST", "Corrupt manifest.json: " + safeMsg(e));
        }
        res.manifest = manifest;

        if (!FORMAT_ID.equals(manifest.optString("format", ""))) {
            return failPreflight(res, "ERR_INVALID_FORMAT",
                    "Unsupported backup format: " + manifest.optString("format", ""));
        }

        Object svObj = manifest.opt("schemaVersion");
        if (!isExactInt(svObj, SCHEMA_VERSION)) {
            return failPreflight(res, "ERR_UNSUPPORTED_VERSION",
                    "Unsupported backup schemaVersion: " + svObj + " (supported: " + SCHEMA_VERSION + ")");
        }

        JSONArray manifestCatsArr = manifest.optJSONArray("categories");
        if (manifestCatsArr == null || manifestCatsArr.length() == 0) {
            return failPreflight(res, "ERR_INVALID_MANIFEST", "Manifest missing non-empty categories");
        }
        Set<String> manifestCats = new LinkedHashSet<String>();
        for (int i = 0; i < manifestCatsArr.length(); i++) {
            String c = manifestCatsArr.optString(i, "").trim();
            if (!ALL_CATEGORIES.contains(c)) {
                return failPreflight(res, "ERR_INVALID_MANIFEST", "Unknown manifest category: " + c);
            }
            manifestCats.add(c);
        }

        JSONArray manifestEntriesArr = manifest.optJSONArray("entries");
        if (manifestEntriesArr == null) {
            return failPreflight(res, "ERR_INVALID_MANIFEST", "Manifest missing entries array");
        }
        Map<String, JSONObject> manifestedByPath = new LinkedHashMap<String, JSONObject>();
        long totalManifestBytes = 0L;
        for (int i = 0; i < manifestEntriesArr.length(); i++) {
            JSONObject me = manifestEntriesArr.optJSONObject(i);
            if (me == null) {
                return failPreflight(res, "ERR_INVALID_MANIFEST", "Invalid manifest entry at index " + i);
            }
            String p = me.optString("path", "").trim();
            if (p.isEmpty() || "manifest.json".equals(p) || manifestedByPath.containsKey(p)) {
                return failPreflight(res, "ERR_INVALID_MANIFEST", "Invalid or duplicate manifest entry path: " + p);
            }
            if (isForbiddenSecretPath(p)) {
                return failPreflight(res, "ERR_SECRET_DETECTED", "Forbidden secret path in manifest: " + p);
            }
            manifestedByPath.put(p, me);
            ExtractedEntry ex = extracted.get(p);
            if (ex == null) {
                return failPreflight(res, "ERR_CORRUPT_CHECKSUM", "Missing archive entry declared in manifest: " + p);
            }
            long expectedBytes = me.optLong("bytes", -1L);
            String expectedSha = me.optString("sha256", "").trim().toLowerCase(Locale.US);
            if (expectedBytes != ex.bytes || expectedSha.isEmpty() || !expectedSha.equals(ex.sha256)) {
                return failPreflight(res, "ERR_CORRUPT_CHECKSUM", "Checksum or size mismatch for entry: " + p);
            }
            totalManifestBytes += ex.bytes;
        }

        // Reject any unmanifested payload files inside the archive
        for (String p : extracted.keySet()) {
            if (!"manifest.json".equals(p) && !manifestedByPath.containsKey(p)) {
                return failPreflight(res, "ERR_UNMANIFESTED_ENTRY", "Archive contains unmanifested entry: " + p);
            }
        }

        // Determine requested categories
        List<String> requestedCats;
        if (req.has("categories") && !req.isNull("categories")) {
            requestedCats = parseRequestedCategories(req, false);
            if (requestedCats.isEmpty()) {
                return failPreflight(res, "ERR_NO_CATEGORIES", "No categories selected for restore");
            }
            for (String rc : requestedCats) {
                if (!manifestCats.contains(rc)) {
                    return failPreflight(res, "ERR_CATEGORY_MISSING",
                            "Category '" + rc + "' is not present in this backup archive");
                }
            }
        } else {
            requestedCats = new ArrayList<String>(manifestCats);
        }
        res.selectedCategories.addAll(requestedCats);

        // Storage space check via StorageSpaceProvider
        long selectedBytes = 0L;
        for (Map.Entry<String, JSONObject> me : manifestedByPath.entrySet()) {
            String cat = me.getValue().optString("category", "");
            if (requestedCats.contains(cat)) {
                selectedBytes += me.getValue().optLong("bytes", 0L);
            }
        }
        if (selectedBytes == 0L) {
            selectedBytes = totalManifestBytes;
        }
        long availableBytes = spaceProvider.getAvailableBytes(appContext.getFilesDir());
        long requiredBytes = (selectedBytes * 2L) + SPACE_MARGIN_BYTES;
        JSONObject spaceCheck = new JSONObject()
                .put("ok", availableBytes >= requiredBytes)
                .put("availableBytes", availableBytes)
                .put("requiredBytes", requiredBytes);
        if (availableBytes < requiredBytes) {
            res.response.put("spaceCheck", spaceCheck);
            return failPreflight(res, "ERR_LOW_SPACE",
                    "Insufficient storage space for copy-first restore (available="
                            + availableBytes + ", required=" + requiredBytes + ")");
        }

        // Validate each selected category & build diff/collision preview
        JSONObject categoriesPreview = new JSONObject();
        boolean allCategoriesValid = true;
        boolean allCanCommit = true;

        for (String cat : requestedCats) {
            if (CATEGORY_PROMPTS.equals(cat)) {
                JSONObject catPrev = preflightPromptsCategory(res, extracted, req);
                categoriesPreview.put(cat, catPrev);
                if (!catPrev.optBoolean("valid", false)) {
                    allCategoriesValid = false;
                }
                if (!catPrev.optBoolean("canCommit", false)) {
                    allCanCommit = false;
                }
            } else if (CATEGORY_SETTINGS.equals(cat)) {
                JSONObject catPrev = preflightSettingsCategory(res, extracted);
                categoriesPreview.put(cat, catPrev);
                if (!catPrev.optBoolean("valid", false)) {
                    allCategoriesValid = false;
                    allCanCommit = false;
                }
            } else if (CATEGORY_USAGE_INDEX.equals(cat)) {
                JSONObject catPrev = preflightUsageCategory(res, extracted);
                categoriesPreview.put(cat, catPrev);
                if (!catPrev.optBoolean("valid", false)) {
                    allCategoriesValid = false;
                    allCanCommit = false;
                }
            } else if (CATEGORY_PROJECTS.equals(cat)) {
                JSONObject catPrev = preflightProjectsCategory(res, extracted);
                categoriesPreview.put(cat, catPrev);
                if (!catPrev.optBoolean("valid", false)) {
                    allCategoriesValid = false;
                    allCanCommit = false;
                }
            }
        }

        res.ok = true;
        res.canCommit = allCategoriesValid && allCanCommit;
        if (!res.canCommit) {
            res.errorCode = "ERR_CATEGORY_BLOCKED";
        }
        res.response.put("ok", true);
        res.response.put("valid", allCategoriesValid);
        res.response.put("canCommit", res.canCommit);
        res.response.put("mode", mode);
        res.response.put("selectedCategories", new JSONArray(requestedCats));
        res.response.put("accountsUntouched", true);
        res.response.put("spaceCheck", spaceCheck);
        res.response.put("manifest", new JSONObject()
                .put("format", FORMAT_ID)
                .put("schemaVersion", SCHEMA_VERSION)
                .put("createdAtMs", manifest.optLong("createdAtMs", 0L))
                .put("categories", manifestCatsArr)
                .put("secretExcluded", manifest.optBoolean("secretExcluded", true)));
        res.response.put("categories", categoriesPreview);
        return res;
    }

    private JSONObject preflightPromptsCategory(PreflightResult res, Map<String, ExtractedEntry> extracted,
                                              JSONObject req) throws Exception {
        ExtractedEntry entry = extracted.get("prompts/system-prompts.json");
        if (entry == null) {
            return new JSONObject().put("valid", false).put("canCommit", false)
                    .put("errorCode", "ERR_MISSING_ENTRY").put("error", "Missing prompts/system-prompts.json");
        }
        String rawPrompts = new String(com.agy.util.IoUtil.readFileBytes(entry.file), StandardCharsets.UTF_8);
        JSONObject promptsObj = new JSONObject(rawPrompts);
        res.promptsSource = promptsObj;

        ExtractedEntry histEntry = extracted.get("prompts/system-prompts-history.json");
        if (histEntry != null) {
            JSONObject histObj = new JSONObject(new String(com.agy.util.IoUtil.readFileBytes(histEntry.file), StandardCharsets.UTF_8));
            if (histObj.optJSONObject("profiles") == null) {
                return new JSONObject().put("valid", false).put("canCommit", false)
                        .put("errorCode", "ERR_INVALID_PAYLOAD").put("error", "Invalid prompts history JSON");
            }
            res.promptsHistorySource = histObj;
        }

        JSONObject pmReq = new JSONObject();
        pmReq.put("data", promptsObj);
        pmReq.put("mode", res.mode);
        if (req.has("disableConflictIds") && !req.isNull("disableConflictIds")) {
            pmReq.put("disableConflictIds", req.optJSONArray("disableConflictIds"));
        }
        if (req.has("skipPromptIds") && !req.isNull("skipPromptIds")) {
            pmReq.put("skipIds", req.optJSONArray("skipPromptIds"));
        }
        if (req.has("renamePromptMap") && !req.isNull("renamePromptMap")) {
            pmReq.put("renameMap", req.optJSONObject("renamePromptMap"));
        }
        JSONObject pmPreview = new JSONObject(PromptManager.previewImportJson(appContext, pmReq.toString()));
        if (!pmPreview.optBoolean("ok", false)) {
            return new JSONObject()
                    .put("valid", false)
                    .put("canCommit", false)
                    .put("errorCode", pmPreview.optString("code", "ERR_PROMPTS_INVALID"))
                    .put("error", pmPreview.optString("error", "Prompts preview failed"));
        }
        // PromptManager.previewImportJson returns valid=canCommit (false when conflicts exist);
        // keep schemaValid=true when errorCount==0 and expose canCommit + conflicts/unknownConditions.
        JSONObject summary = pmPreview.optJSONObject("summary");
        int errCount = summary != null ? summary.optInt("errorCount", 0) : 0;
        int dupCount = summary != null ? summary.optInt("duplicateIdCount", 0) : 0;
        boolean schemaValid = errCount == 0 && dupCount == 0;
        pmPreview.put("valid", schemaValid);
        return pmPreview;
    }

    private JSONObject preflightSettingsCategory(PreflightResult res, Map<String, ExtractedEntry> extracted) throws Exception {
        ExtractedEntry entry = extracted.get("settings/settings.json");
        if (entry == null) {
            return new JSONObject().put("valid", false)
                    .put("errorCode", "ERR_MISSING_ENTRY").put("error", "Missing settings/settings.json");
        }
        JSONObject settingsObj = new JSONObject(new String(com.agy.util.IoUtil.readFileBytes(entry.file), StandardCharsets.UTF_8));
        if (!isExactInt(settingsObj.opt("schemaVersion"), 1)) {
            return new JSONObject().put("valid", false)
                    .put("errorCode", "ERR_UNSUPPORTED_VERSION")
                    .put("error", "Unsupported settings schemaVersion");
        }
        JSONObject nativePrefs = settingsObj.optJSONObject("nativePrefs");
        if (nativePrefs == null) {
            return new JSONObject().put("valid", false)
                    .put("errorCode", "ERR_INVALID_PAYLOAD").put("error", "Missing nativePrefs");
        }
        int incomingTheme = nativePrefs.optInt("themeMode", -1);
        if (incomingTheme < 0 || incomingTheme > 2) {
            return new JSONObject().put("valid", false)
                    .put("errorCode", "ERR_INVALID_PAYLOAD").put("error", "Invalid themeMode: " + incomingTheme);
        }
        JSONObject webPrefsRaw = settingsObj.optJSONObject("webPrefs");
        if (webPrefsRaw != null) {
            Iterator<String> keys = webPrefsRaw.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                if (!ALLOWED_WEB_SETTINGS_KEYS.contains(k)) {
                    return new JSONObject().put("valid", false)
                            .put("errorCode", "ERR_FORBIDDEN_SETTING")
                            .put("error", "Disallowed web preference key in backup: " + k);
                }
            }
        }
        res.settingsSource = settingsObj;

        int curTheme = ThemePrefs.load(appContext);
        boolean curDesktop = DesktopModePrefs.isDesktopMode(appContext);
        boolean incDesktop = nativePrefs.optBoolean("desktopMode", false);

        return new JSONObject()
                .put("valid", true)
                .put("accountsUntouched", true)
                .put("currentThemeMode", curTheme)
                .put("incomingThemeMode", incomingTheme)
                .put("currentDesktopMode", curDesktop)
                .put("incomingDesktopMode", incDesktop)
                .put("hasAgentsMd", settingsObj.has("agentsMd") && !settingsObj.isNull("agentsMd"))
                .put("webPrefKeys", webPrefsRaw != null ? webPrefsRaw.length() : 0);
    }

    private JSONObject preflightUsageCategory(PreflightResult res, Map<String, ExtractedEntry> extracted) throws Exception {
        ExtractedEntry entry = extracted.get("usage/usage_index_v2.json");
        if (entry == null) {
            return new JSONObject().put("valid", false)
                    .put("errorCode", "ERR_MISSING_ENTRY").put("error", "Missing usage/usage_index_v2.json");
        }
        JSONObject usageObj = new JSONObject(new String(com.agy.util.IoUtil.readFileBytes(entry.file), StandardCharsets.UTF_8));
        res.usageSource = usageObj;
        return usageIndexManager.preflightRestore(usageObj, res.mode);
    }

    private JSONObject preflightProjectsCategory(PreflightResult res, Map<String, ExtractedEntry> extracted) throws Exception {
        ExtractedEntry idxEntry = extracted.get("projects/projects.json");
        if (idxEntry == null) {
            return new JSONObject().put("valid", false)
                    .put("errorCode", "ERR_MISSING_ENTRY").put("error", "Missing projects/projects.json");
        }
        JSONObject idxObj = new JSONObject(new String(com.agy.util.IoUtil.readFileBytes(idxEntry.file), StandardCharsets.UTF_8));
        if (!isExactInt(idxObj.opt("schemaVersion"), 1)) {
            return new JSONObject().put("valid", false)
                    .put("errorCode", "ERR_UNSUPPORTED_VERSION").put("error", "Unsupported projects schemaVersion");
        }
        JSONArray filesArr = idxObj.optJSONArray("files");
        if (filesArr == null) {
            return new JSONObject().put("valid", false)
                    .put("errorCode", "ERR_INVALID_PAYLOAD").put("error", "Missing projects files array");
        }

        List<String> incomingNames = new ArrayList<String>();
        for (int i = 0; i < filesArr.length(); i++) {
            String name = filesArr.optString(i, "").trim();
            if (!SAFE_PROJECT_JSON.matcher(name).matches() || isForbiddenSecretPath(name)) {
                return new JSONObject().put("valid", false)
                        .put("errorCode", "ERR_PATH_TRAVERSAL")
                        .put("error", "Unsafe project filename: " + name);
            }
            String entryPath = "projects/files/" + name;
            ExtractedEntry pe = extracted.get(entryPath);
            if (pe == null) {
                return new JSONObject().put("valid", false)
                        .put("errorCode", "ERR_MISSING_ENTRY")
                        .put("error", "Missing project entry: " + entryPath);
            }
            String raw = new String(com.agy.util.IoUtil.readFileBytes(pe.file), StandardCharsets.UTF_8);
            // Validate parseable JSON
            String trimmed = raw.trim();
            if (trimmed.startsWith("[")) {
                new JSONArray(trimmed);
            } else {
                new JSONObject(trimmed);
            }
            incomingNames.add(name);
        }
        res.projectFileNames.addAll(incomingNames);

        File projectsDir = new RuntimePaths(appContext).getProjectsDir();
        Set<String> existingNames = new LinkedHashSet<String>();
        if (projectsDir.isDirectory()) {
            File[] existing = projectsDir.listFiles();
            if (existing != null) {
                for (File f : existing) {
                    if (f.isFile() && SAFE_PROJECT_JSON.matcher(f.getName()).matches()) {
                        existingNames.add(f.getName());
                    }
                }
            }
        }
        JSONArray collisions = new JSONArray();
        int newCount = 0;
        for (String name : incomingNames) {
            if (existingNames.contains(name)) {
                collisions.put(name);
            } else {
                newCount++;
            }
        }
        int removedOnReplace = 0;
        if ("replace".equals(res.mode)) {
            for (String ex : existingNames) {
                if (!incomingNames.contains(ex)) {
                    removedOnReplace++;
                }
            }
        }

        return new JSONObject()
                .put("valid", true)
                .put("existingCount", existingNames.size())
                .put("incomingCount", incomingNames.size())
                .put("newCount", newCount)
                .put("collisionCount", collisions.length())
                .put("collisions", collisions)
                .put("removedOnReplaceCount", removedOnReplace);
    }

    // ---- Rollback snapshot & atomic category commit ----

    private static final class RollbackSnapshot {
        final List<String> categories;
        final File rollbackDir;
        boolean hadPromptsFile;
        File promptsBackup;
        boolean hadPromptsHistoryFile;
        File promptsHistoryBackup;
        int prevThemeMode;
        boolean prevDesktopMode;
        boolean hadAgentsMd;
        File agentsMdBackup;
        JSONObject prevUsageSnapshot;
        final List<String> prevProjectFiles = new ArrayList<String>();
        final Map<String, String> projectFileHashes = new LinkedHashMap<String, String>();
        final Map<String, String> snapshotFileHashes = new LinkedHashMap<String, String>();
        File projectsBackupDir;

        RollbackSnapshot(List<String> categories, File rollbackDir) {
            this.categories = new ArrayList<String>(categories);
            this.rollbackDir = rollbackDir;
        }
    }

    private RollbackSnapshot captureRollbackSnapshot(List<String> categories, File rollbackDir) throws Exception {
        RollbackSnapshot snap = new RollbackSnapshot(categories, rollbackDir);
        File filesDir = appContext.getFilesDir();

        for (String cat : categories) {
            if (CATEGORY_PROMPTS.equals(cat)) {
                File pf = new File(filesDir, "system-prompts.json");
                snap.hadPromptsFile = pf.isFile();
                if (snap.hadPromptsFile) {
                    snap.promptsBackup = new File(rollbackDir, "system-prompts.json");
                    copyRollbackFile(snap, pf, snap.promptsBackup, "system-prompts.json");
                }
                File hf = new File(filesDir, "system-prompts-history.json");
                snap.hadPromptsHistoryFile = hf.isFile();
                if (snap.hadPromptsHistoryFile) {
                    snap.promptsHistoryBackup = new File(rollbackDir, "system-prompts-history.json");
                    copyRollbackFile(snap, hf, snap.promptsHistoryBackup, "system-prompts-history.json");
                }
            } else if (CATEGORY_SETTINGS.equals(cat)) {
                snap.prevThemeMode = ThemePrefs.load(appContext);
                snap.prevDesktopMode = DesktopModePrefs.isDesktopMode(appContext);
                File agentsMd = new File(new File(new RuntimePaths(appContext).getGeminiDir(), "config"), "AGENTS.md");
                snap.hadAgentsMd = agentsMd.isFile();
                if (snap.hadAgentsMd) {
                    snap.agentsMdBackup = new File(rollbackDir, "AGENTS.md");
                    copyRollbackFile(snap, agentsMd, snap.agentsMdBackup, "AGENTS.md");
                }
            } else if (CATEGORY_USAGE_INDEX.equals(cat)) {
                snap.prevUsageSnapshot = usageIndexManager.exportBackupCategoryJson();
            } else if (CATEGORY_PROJECTS.equals(cat)) {
                File projectsDir = new RuntimePaths(appContext).getProjectsDir();
                snap.projectsBackupDir = new File(rollbackDir, "projects");
                if (!snap.projectsBackupDir.mkdirs() && !snap.projectsBackupDir.isDirectory()) {
                    throw new IOException("Cannot create project rollback snapshot directory");
                }
                if (projectsDir.exists() && (!projectsDir.isDirectory()
                        || com.agy.util.IoUtil.isSymbolicLink(projectsDir) || !PathSafety.isInside(filesDir, projectsDir))) {
                    throw new IOException("Invalid project source directory for rollback snapshot");
                }
                if (projectsDir.isDirectory()) {
                    File[] files = projectsDir.listFiles();
                    if (files == null) throw new IOException("Cannot list original project files");
                    for (File f : files) {
                        if (!SAFE_PROJECT_JSON.matcher(f.getName()).matches()) continue;
                        if (com.agy.util.IoUtil.isSymbolicLink(f) || !PathSafety.isInside(projectsDir, f)) {
                            throw new IOException("Invalid project source file for rollback snapshot");
                        }
                        if (f.isFile()) {
                            File backup = new File(snap.projectsBackupDir, f.getName());
                            copyRollbackFile(snap, f, backup, "projects/" + f.getName());
                            snap.projectFileHashes.put(f.getName(), snap.snapshotFileHashes.get("projects/" + f.getName()));
                            snap.prevProjectFiles.add(f.getName());
                        }
                    }
                }
            }
        }
        return snap;
    }

    private void copyRollbackFile(RollbackSnapshot snap, File source, File target, String key) throws Exception {
        if (com.agy.util.IoUtil.isSymbolicLink(source) || !PathSafety.isInside(appContext.getFilesDir(), source)) {
            throw new IOException("Invalid source file for rollback snapshot");
        }
        copyFile(source, target);
        try (FileInputStream in = new FileInputStream(target)) {
            snap.snapshotFileHashes.put(key, Sha256.of(in));
        }
    }

    private void persistRollbackJournal(RollbackSnapshot snap) throws Exception {
        JSONObject projectHashes = new JSONObject();
        for (Map.Entry<String, String> entry : snap.projectFileHashes.entrySet()) {
            projectHashes.put(entry.getKey(), entry.getValue());
        }
        JSONObject fileHashes = new JSONObject();
        for (Map.Entry<String, String> entry : snap.snapshotFileHashes.entrySet()) {
            fileHashes.put(entry.getKey(), entry.getValue());
        }
        JSONObject journal = new JSONObject()
                .put("fileSHA256", fileHashes)
                .put("format", "agy-backup-rollback")
                .put("schemaVersion", 1)
                .put("categories", new JSONArray(snap.categories))
                .put("hadPromptsFile", snap.hadPromptsFile)
                .put("hadPromptsHistoryFile", snap.hadPromptsHistoryFile)
                .put("hadAgentsMd", snap.hadAgentsMd)
                .put("previousThemeMode", snap.prevThemeMode)
                .put("previousDesktopMode", snap.prevDesktopMode)
                .put("previousProjectFiles", new JSONArray(snap.prevProjectFiles))
                .put("projectFileSHA256", projectHashes);
        if (snap.categories.contains(CATEGORY_USAGE_INDEX)) {
            if (snap.prevUsageSnapshot == null || !snap.prevUsageSnapshot.optBoolean("ok", false)) {
                throw new IOException("ERR_ROLLBACK_SNAPSHOT: Original usage snapshot unavailable");
            }
            journal.put("usageSnapshot", snap.prevUsageSnapshot);
        }
        writeBytesAtomic(new File(snap.rollbackDir, "rollback-state.json"),
                journal.toString().getBytes(StandardCharsets.UTF_8));
    }

    private static void deleteRollbackTarget(File file) throws IOException {
        if (file.exists() && !file.delete()) {
            throw new IOException("Cannot remove restore target during rollback: " + file.getName());
        }
    }

    private static void validateRollbackFile(RollbackSnapshot snap, String key, File backup) throws Exception {
        String expected = snap.snapshotFileHashes.get(key);
        if (backup == null || !backup.isFile() || com.agy.util.IoUtil.isSymbolicLink(backup)
                || !PathSafety.isInside(snap.rollbackDir, backup) || expected == null) {
            throw new IOException("Required rollback snapshot missing: " + key);
        }
        try (FileInputStream in = new FileInputStream(backup)) {
            if (!expected.equals(Sha256.of(in))) {
                throw new IOException("Rollback snapshot checksum mismatch: " + key);
            }
        }
    }

    private static void validateProjectRollbackSnapshot(RollbackSnapshot snap) throws Exception {
        if (snap.prevProjectFiles.isEmpty()) return;
        if (snap.projectsBackupDir == null || !snap.projectsBackupDir.isDirectory()
                || com.agy.util.IoUtil.isSymbolicLink(snap.projectsBackupDir)) {
            throw new IOException("Required project rollback snapshot directory missing");
        }
        for (String name : snap.prevProjectFiles) {
            File backup = new File(snap.projectsBackupDir, name);
            validateRollbackFile(snap, "projects/" + name, backup);
        }
    }

    private boolean restoreFromRollbackSnapshot(RollbackSnapshot snap) {
        boolean allOk = true;
        File filesDir = appContext.getFilesDir();
        for (String cat : snap.categories) {
            try {
                if (CATEGORY_PROMPTS.equals(cat)) {
                    if (snap.hadPromptsFile) validateRollbackFile(snap, "system-prompts.json", snap.promptsBackup);
                    if (snap.hadPromptsHistoryFile) validateRollbackFile(snap, "system-prompts-history.json", snap.promptsHistoryBackup);
                    File pf = new File(filesDir, "system-prompts.json");
                    if (snap.hadPromptsFile) {
                        if (snap.promptsBackup == null || !snap.promptsBackup.isFile()) {
                            throw new IOException("Required rollback snapshot missing: promptsBackup");
                        }
                        writeBytesAtomic(pf, com.agy.util.IoUtil.readFileBytes(snap.promptsBackup));
                    } else {
                        deleteRollbackTarget(pf);
                    }
                    File hf = new File(filesDir, "system-prompts-history.json");
                    if (snap.hadPromptsHistoryFile) {
                        if (snap.promptsHistoryBackup == null || !snap.promptsHistoryBackup.isFile()) {
                            throw new IOException("Required rollback snapshot missing: promptsHistoryBackup");
                        }
                        writeBytesAtomic(hf, com.agy.util.IoUtil.readFileBytes(snap.promptsHistoryBackup));
                    } else {
                        deleteRollbackTarget(hf);
                    }
                } else if (CATEGORY_SETTINGS.equals(cat)) {
                    if (snap.hadAgentsMd) validateRollbackFile(snap, "AGENTS.md", snap.agentsMdBackup);
                    ThemePrefs.save(appContext, snap.prevThemeMode);
                    DesktopModePrefs.setDesktopMode(appContext, snap.prevDesktopMode);
                    File agentsMd = new File(new File(new RuntimePaths(appContext).getGeminiDir(), "config"), "AGENTS.md");
                    if (snap.hadAgentsMd) {
                        if (snap.agentsMdBackup == null || !snap.agentsMdBackup.isFile()) {
                            throw new IOException("Required rollback snapshot missing: agentsMdBackup");
                        }
                        writeBytesAtomic(agentsMd, com.agy.util.IoUtil.readFileBytes(snap.agentsMdBackup));
                    } else {
                        deleteRollbackTarget(agentsMd);
                    }
                } else if (CATEGORY_USAGE_INDEX.equals(cat)) {
                    if (snap.prevUsageSnapshot == null || !snap.prevUsageSnapshot.optBoolean("ok", false)) {
                        throw new IOException("Original usage snapshot unavailable during rollback");
                    }
                    JSONObject restored = usageIndexManager.commitRestore(snap.prevUsageSnapshot, "replace");
                    if (!restored.optBoolean("ok", false) || !restored.optBoolean("committed", false)
                            || !restored.optBoolean("parityVerified", false)) {
                        throw new IOException("Usage rollback failed: " + restored.optString("errorCode", "ERR_USAGE_RESTORE"));
                    }
                } else if (CATEGORY_PROJECTS.equals(cat)) {
                    // Validate every original before deleting any current project data.
                    validateProjectRollbackSnapshot(snap);
                    File projectsDir = new RuntimePaths(appContext).getProjectsDir();
                    if (projectsDir.isDirectory()) {
                        File[] cur = projectsDir.listFiles();
                        if (cur != null) {
                            for (File f : cur) {
                                if (f.isFile() && SAFE_PROJECT_JSON.matcher(f.getName()).matches()) {
                                    deleteRollbackTarget(f);
                                }
                            }
                        } else {
                            throw new IOException("Cannot list projects during rollback");
                        }
                    } else if (!projectsDir.mkdirs()) {
                        throw new IOException("Cannot create projects during rollback");
                    }
                    if (snap.projectsBackupDir != null && snap.projectsBackupDir.isDirectory()) {
                        for (String name : snap.prevProjectFiles) {
                            File bak = new File(snap.projectsBackupDir, name);
                            if (!bak.isFile()) {
                                throw new IOException("Required project rollback snapshot missing");
                            }
                            writeBytesAtomic(new File(projectsDir, name), com.agy.util.IoUtil.readFileBytes(bak));
                        }
                    }
                }
            } catch (Throwable t) {
                Log.w(TAG, "rollback failed for category " + cat + ": " + safeMsg(t));
                allOk = false;
            }
        }
        return allOk;
    }

    private void applyPromptsRestore(PreflightResult pf, JSONObject req) throws Exception {
        JSONObject pmReq = new JSONObject();
        pmReq.put("data", pf.promptsSource);
        pmReq.put("mode", pf.mode);
        if (req.has("disableConflictIds") && !req.isNull("disableConflictIds")) {
            pmReq.put("disableConflictIds", req.optJSONArray("disableConflictIds"));
        }
        if (req.has("skipPromptIds") && !req.isNull("skipPromptIds")) {
            pmReq.put("skipIds", req.optJSONArray("skipPromptIds"));
        }
        if (req.has("renamePromptMap") && !req.isNull("renamePromptMap")) {
            pmReq.put("renameMap", req.optJSONObject("renamePromptMap"));
        }
        JSONObject commitRes = new JSONObject(PromptManager.commitImportJson(appContext, pmReq.toString()));
        if (!commitRes.optBoolean("ok", false)) {
            throw new IOException(commitRes.optString("code", "ERR_PROMPTS_COMMIT")
                    + ": " + commitRes.optString("error", "Failed committing prompts"));
        }
        if ("replace".equals(pf.mode) && pf.promptsHistorySource != null) {
            File hf = new File(appContext.getFilesDir(), "system-prompts-history.json");
            writeBytesAtomic(hf, pf.promptsHistorySource.toString().getBytes(StandardCharsets.UTF_8));
        }
    }

    private JSONObject applySettingsRestore(PreflightResult pf) throws Exception {
        JSONObject nativePrefs = pf.settingsSource.getJSONObject("nativePrefs");
        int themeMode = nativePrefs.getInt("themeMode");
        boolean desktopMode = nativePrefs.optBoolean("desktopMode", false);
        ThemePrefs.save(appContext, themeMode);
        DesktopModePrefs.setDesktopMode(appContext, desktopMode);

        File configDir = new File(new RuntimePaths(appContext).getGeminiDir(), "config");
        File agentsMd = new File(configDir, "AGENTS.md");
        if (pf.settingsSource.has("agentsMd") && !pf.settingsSource.isNull("agentsMd")) {
            String agentsText = pf.settingsSource.optString("agentsMd", "");
            writeBytesAtomic(agentsMd, agentsText.getBytes(StandardCharsets.UTF_8));
        } else if ("replace".equals(pf.mode) && agentsMd.exists()) {
            agentsMd.delete();
        }
        return sanitizeWebSettings(pf.settingsSource.optJSONObject("webPrefs"));
    }

    private void applyUsageRestore(PreflightResult pf) throws Exception {
        JSONObject commitRes = usageIndexManager.commitRestore(pf.usageSource, pf.mode);
        if (!commitRes.optBoolean("ok", false) || !commitRes.optBoolean("committed", false)) {
            String code = commitRes.optString("errorCode", "ERR_USAGE_RESTORE");
            String msg = commitRes.optString("error", "Usage index restore failed");
            throw new IOException(code + ": " + msg);
        }
    }

    private void applyProjectsRestore(PreflightResult pf, JSONObject req) throws Exception {
        File projectsDir = new RuntimePaths(appContext).getProjectsDir();
        if (!projectsDir.exists() && !projectsDir.mkdirs()) {
            throw new IOException("ERR_STORAGE_IO: Cannot create projects directory");
        }
        if ("replace".equals(pf.mode)) {
            File[] existing = projectsDir.listFiles();
            if (existing != null) {
                for (File f : existing) {
                    if (f.isFile() && SAFE_PROJECT_JSON.matcher(f.getName()).matches()) {
                        if (!f.delete()) {
                            throw new IOException("ERR_STORAGE_IO: Cannot remove old project file " + f.getName());
                        }
                    }
                }
            }
        }
        Set<String> skipProjects = new HashSet<String>();
        JSONArray skipArr = req.optJSONArray("skipProjects");
        if (skipArr != null) {
            for (int i = 0; i < skipArr.length(); i++) {
                skipProjects.add(skipArr.optString(i, "").trim());
            }
        }
        for (String name : pf.projectFileNames) {
            if ("merge".equals(pf.mode) && skipProjects.contains(name)) {
                continue;
            }
            File stagedFile = new File(pf.stagingDir, "projects/files/" + name);
            File targetFile = new File(projectsDir, name);
            if (!PathSafety.isInside(projectsDir, targetFile)) {
                throw new IOException("ERR_PATH_TRAVERSAL: Invalid target path " + name);
            }
            writeBytesAtomic(targetFile, com.agy.util.IoUtil.readFileBytes(stagedFile));
        }
    }

    // ---- ZIP extraction & security helpers ----

    private static final class ExtractedEntry {
        final File file;
        final long bytes;
        final String sha256;

        ExtractedEntry(File file, long bytes, String sha256) {
            this.file = file;
            this.bytes = bytes;
            this.sha256 = sha256;
        }
    }

    private static final class PreflightAbortException extends Exception {
        final String errorCode;

        PreflightAbortException(String errorCode, String message) {
            super(message);
            this.errorCode = errorCode;
        }
    }

    private void extractAndValidateZip(File zipFile, File stagingDir,
                                        Map<String, ExtractedEntry> extracted) throws Exception {
        int entryCount = 0;
        long totalBytes = 0L;
        byte[] buf = new byte[16384];

        try (ZipInputStream zis = new ZipInputStream(new FileInputStream(zipFile))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                entryCount++;
                if (entryCount > MAX_ZIP_ENTRIES) {
                    throw new PreflightAbortException("ERR_ARCHIVE_LIMIT",
                            "ZIP exceeds max entries limit (" + MAX_ZIP_ENTRIES + ")");
                }
                String safePath = normalizeSafeZipEntryPath(entry.getName());
                if (safePath == null) {
                    throw new PreflightAbortException("ERR_PATH_TRAVERSAL",
                            "Rejected unsafe ZIP entry path: " + entry.getName());
                }
                if (entry.isDirectory()) {
                    zis.closeEntry();
                    continue;
                }
                if (extracted.containsKey(safePath)) {
                    throw new PreflightAbortException("ERR_DUPLICATE_ENTRY",
                            "Duplicate ZIP entry: " + safePath);
                }
                if (isForbiddenSecretPath(safePath)) {
                    throw new PreflightAbortException("ERR_SECRET_DETECTED",
                            "Forbidden credential entry in archive: " + safePath);
                }

                File outFile = new File(stagingDir, safePath);
                if (!PathSafety.isInside(stagingDir, outFile)) {
                    throw new PreflightAbortException("ERR_PATH_TRAVERSAL",
                            "Entry escapes staging dir: " + safePath);
                }
                File parent = outFile.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    throw new IOException("Cannot create staging subdir: " + parent);
                }

                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                long entryBytes = 0L;
                int n;
                while ((n = zis.read(buf)) >= 0) {
                    if (n == 0) continue;
                    entryBytes += n;
                    totalBytes += n;
                    if (entryBytes > MAX_ENTRY_BYTES) {
                        throw new PreflightAbortException("ERR_ARCHIVE_LIMIT",
                                "Entry exceeds max size (32 MiB): " + safePath);
                    }
                    if (totalBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
                        throw new PreflightAbortException("ERR_ARCHIVE_LIMIT",
                                "Archive exceeds max total uncompressed size (128 MiB)");
                    }
                    baos.write(buf, 0, n);
                }
                zis.closeEntry();

                byte[] data = baos.toByteArray();
                if (!"manifest.json".equals(safePath) && SensitiveDataRedactor.containsSecretMaterial(data)) {
                    throw new PreflightAbortException("ERR_SECRET_DETECTED",
                            "Secret credential material detected in entry: " + safePath);
                }
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(data);
                    fos.flush();
                }
                String sha = Sha256.of(new ByteArrayInputStream(data));
                extracted.put(safePath, new ExtractedEntry(outFile, entryBytes, sha));
            }
        }
    }

    public static String normalizeSafeZipEntryPath(String rawName) {
        if (rawName == null || rawName.isEmpty()) {
            return null;
        }
        for (int i = 0; i < rawName.length(); i++) {
            char c = rawName.charAt(i);
            if (c == '\0' || c < 0x20) {
                return null;
            }
        }
        if (rawName.indexOf('\\') >= 0 || rawName.startsWith("/") || rawName.indexOf(':') >= 0) {
            return null;
        }
        String trimmed = rawName.endsWith("/") ? rawName.substring(0, rawName.length() - 1) : rawName;
        if (trimmed.isEmpty()) {
            return null;
        }
        String[] parts = trimmed.split("/", -1);
        List<String> clean = new ArrayList<String>();
        for (String p : parts) {
            if (p.isEmpty() || ".".equals(p) || "..".equals(p)) {
                return null;
            }
            clean.add(p);
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < clean.size(); i++) {
            if (i > 0) sb.append('/');
            sb.append(clean.get(i));
        }
        return sb.toString();
    }

    public static boolean isForbiddenSecretPath(String path) {
        if (path == null) {
            return false;
        }
        String low = path.toLowerCase(Locale.US);
        return low.contains(".agy-gateway-capability")
                || low.contains("agy-accounts")
                || low.contains("jetski-standalone-oauth-token")
                || low.contains("accounts.vault.enc")
                || low.contains("accounts-summary.json")
                || low.endsWith("/accounts.json")
                || "accounts.json".equals(low)
                || low.contains("agy_session_csrf_token");
    }

    private File resolveInputZipFile(JSONObject req, File stagingDir) throws Exception {
        String zipB64 = req.optString("zipBase64", "").trim();
        if (zipB64.isEmpty()) {
            zipB64 = req.optString("base64Zip", "").trim();
        }
        if (!zipB64.isEmpty()) {
            byte[] raw = Base64.decode(zipB64, Base64.DEFAULT);
            File tempZip = new File(stagingDir, "incoming_upload.zip");
            try (FileOutputStream fos = new FileOutputStream(tempZip)) {
                fos.write(raw);
                fos.flush();
            }
            return tempZip;
        }
        String fileName = req.optString("fileName", "").trim();
        if (!fileName.isEmpty()) {
            if (!SAFE_FILENAME.matcher(fileName).matches()) {
                return null;
            }
            File dir = backupsDir();
            File f = new File(dir, fileName);
            return PathSafety.isInside(dir, f) ? f : null;
        }
        String filePath = req.optString("filePath", "").trim();
        if (!filePath.isEmpty()) {
            return new File(filePath);
        }
        return null;
    }

    private static List<String> parseRequestedCategories(JSONObject req, boolean defaultAll) {
        if (req == null || !req.has("categories") || req.isNull("categories")) {
            return defaultAll ? new ArrayList<String>(ALL_CATEGORIES) : new ArrayList<String>();
        }
        JSONArray arr = req.optJSONArray("categories");
        if (arr == null) {
            throw new IllegalArgumentException("categories must be an array");
        }
        Set<String> selected = new LinkedHashSet<String>();
        for (int i = 0; i < arr.length(); i++) {
            String cat = arr.optString(i, "").trim();
            if (!ALL_CATEGORIES.contains(cat)) {
                throw new IllegalArgumentException("Unknown backup category: " + cat);
            }
            selected.add(cat);
        }
        return new ArrayList<String>(selected);
    }

    private static JSONObject sanitizeWebSettings(JSONObject raw) throws JSONException {
        JSONObject clean = new JSONObject();
        if (raw == null) {
            return clean;
        }
        Iterator<String> keys = raw.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            if (ALLOWED_WEB_SETTINGS_KEYS.contains(k) && !raw.isNull(k)) {
                clean.put(k, raw.opt(k));
            }
        }
        return clean;
    }

    private static String sanitizeArchiveFileName(String raw) {
        String s = raw == null ? "" : raw.trim();
        if (s.isEmpty()) {
            String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date());
            return "agy-backup-" + stamp + "-" + UUID.randomUUID().toString().substring(0, 6) + ".zip";
        }
        if (!SAFE_FILENAME.matcher(s).matches() || s.contains("..")) {
            throw new IllegalArgumentException("Unsafe archive fileName: " + s);
        }
        if (!s.toLowerCase(Locale.US).endsWith(".zip")) {
            s = s + ".zip";
        }
        return s;
    }

    private static boolean isExactInt(Object val, int expected) {
        if (val instanceof Integer || val instanceof Long || val instanceof Short || val instanceof Byte) {
            return ((Number) val).longValue() == (long) expected;
        }
        return false;
    }

    private static void writeZipEntry(ZipOutputStream zos, String path, byte[] data) throws IOException {
        ZipEntry ze = new ZipEntry(path);
        zos.putNextEntry(ze);
        zos.write(data);
        zos.closeEntry();
    }

    private static void writeBytesAtomic(File target, byte[] data) throws IOException {
        if (!com.agy.util.AtomicFileWriter.writeBytes(target, data)) {
            throw new IOException("Atomic write failed for " + target.getName());
        }
    }

    private static void copyFile(File src, File dst) throws IOException {
        try (FileInputStream in = new FileInputStream(src);
             FileOutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) >= 0) {
                out.write(buf, 0, n);
            }
            out.flush();
            out.getFD().sync();
        }
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) {
            return;
        }
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) {
                    deleteTree(c);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private static PreflightResult failPreflight(PreflightResult res, String code, String msg) throws JSONException {
        res.ok = false;
        res.canCommit = false;
        res.errorCode = code;
        res.response.put("ok", false);
        res.response.put("valid", false);
        res.response.put("canCommit", false);
        res.response.put("errorCode", code);
        res.response.put("error", msg);
        res.response.put("accountsUntouched", true);
        return res;
    }

    private static JSONObject parseJsonObject(String raw) throws JSONException {
        if (raw == null || raw.trim().isEmpty()) {
            return new JSONObject();
        }
        return new JSONObject(raw);
    }

    private static String extractCode(Throwable t, String fallback) {
        if (t != null && t.getMessage() != null && t.getMessage().startsWith("ERR_")) {
            int idx = t.getMessage().indexOf(':');
            if (idx > 0) {
                return t.getMessage().substring(0, idx).trim();
            }
        }
        return fallback;
    }

    private static String safeMsg(Throwable t) {
        if (t == null) {
            return "Unknown error";
        }
        String m = t.getMessage();
        String raw = (m != null && !m.trim().isEmpty()) ? m.trim() : t.getClass().getSimpleName();
        return SensitiveDataRedactor.redactLine(raw);
    }

    private static String errorJson(String code, String message) {
        try {
            return new JSONObject()
                    .put("ok", false)
                    .put("errorCode", code)
                    .put("error", message)
                    .toString();
        } catch (JSONException ignored) {
            return "{\"ok\":false,\"errorCode\":" + JSONObject.quote(code) + "}";
        }
    }

    private static String errorJsonWithPreserved(String code, String message, boolean rolledBack) {
        return errorJsonWithPreserved(code, message, rolledBack, true);
    }

    private static String errorJsonWithPreserved(String code, String message, boolean rolledBack, boolean preservedOriginal) {
        try {
            return new JSONObject()
                    .put("ok", false)
                    .put("committed", false)
                    .put("rolledBack", rolledBack)
                    .put("preservedOriginal", preservedOriginal)
                    .put("accountsUntouched", true)
                    .put("errorCode", code)
                    .put("error", message)
                    .toString();
        } catch (JSONException ignored) {
            return "{\"ok\":false,\"committed\":false,\"rolledBack\":" + rolledBack
                    + ",\"preservedOriginal\":" + preservedOriginal + "}";
        }
    }
}
