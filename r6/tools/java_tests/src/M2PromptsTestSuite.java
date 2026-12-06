import android.content.Context;
import com.agy.prompts.PromptManager;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;

public final class M2PromptsTestSuite {

    private static int passed = 0;
    private static int failed = 0;
    private static File workRoot;

    public static void main(String[] args) throws Exception {
        String scratchArg = args.length > 0 ? args[0] : System.getProperty("java.io.tmpdir");
        workRoot = new File(scratchArg, "m2_suite_" + System.currentTimeMillis());
        if (!workRoot.mkdirs() && !workRoot.isDirectory()) {
            throw new IOException("Cannot create test workRoot: " + workRoot);
        }
        System.out.println("=== M2 Pure-JVM Prompts Test Suite ===");
        System.out.println("WorkRoot: " + workRoot.getAbsolutePath());

        try {
            runTest("M2_T01_ModelCatalogAndHelpers", M2PromptsTestSuite::testModelCatalogAndHelpers);
            runTest("M2_T02_ConflictDetectionAndResolution", M2PromptsTestSuite::testConflictDetectionAndResolution);
            runTest("M2_T03_OrchestratorRejection", M2PromptsTestSuite::testOrchestratorRejection);
            runTest("M2_T04_UnknownIdPreservation", M2PromptsTestSuite::testUnknownIdPreservation);
            runTest("M2_T05_CompanionHistoryAndExactRestore", M2PromptsTestSuite::testCompanionHistoryAndExactRestore);
            runTest("M2_T06_ImportPreviewAndCommit", M2PromptsTestSuite::testImportPreviewAndCommit);
            runTest("M2_T07_CorruptHistoryQuarantineAndRecovery", M2PromptsTestSuite::testCorruptHistoryQuarantineAndRecovery);
        } finally {
            deleteTree(workRoot);
        }

        System.out.println("=== M2 Summary: passed=" + passed + " failed=" + failed + " ===");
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

    private static Context newCtx(String sub) throws Exception {
        File filesDir = new File(workRoot, sub + "/files");
        filesDir.mkdirs();
        return new Context(filesDir);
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

    private static JSONObject findProfile(JSONObject state, String id) {
        JSONArray arr = state.optJSONArray("profiles");
        if (arr == null) return null;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject p = arr.optJSONObject(i);
            if (p != null && id.equals(p.optString("id", ""))) {
                return p;
            }
        }
        return null;
    }

    private static void assertProfileSchemaExact(JSONObject p) {
        Set<String> keys = new HashSet<>();
        Iterator<String> it = p.keys();
        while (it.hasNext()) {
            keys.add(it.next());
        }
        Set<String> expected = new HashSet<>(Arrays.asList(
                "id", "name", "content", "enabled", "scope", "models", "families", "bytes"));
        assertEquals(expected, keys, "profiles[] schema must stay strictly backwards-compatible");
    }

    // ---- Tests ----

    private static void testModelCatalogAndHelpers() throws Exception {
        Context c = newCtx("t01");
        JSONObject state = new JSONObject(PromptManager.getStateJson(c));
        assertTrue(state.optBoolean("ok"), "getStateJson ok");
        assertEquals(3, state.optInt("schemaVersion"), "schemaVersion must be 3");

        JSONArray catalog = state.optJSONArray("modelCatalog");
        assertTrue(catalog != null && catalog.length() == 14, "modelCatalog must have 14 entries");
        Set<String> expectedCatalogKeys = new HashSet<>(Arrays.asList("id", "label"));
        for (int i = 0; i < catalog.length(); i++) {
            JSONObject m = catalog.getJSONObject(i);
            Set<String> keys = new HashSet<>();
            Iterator<String> it = m.keys();
            while (it.hasNext()) {
                keys.add(it.next());
            }
            assertEquals(2, keys.size(), "state.modelCatalog entry must have strictly 2 keys (id, label)");
            assertEquals(expectedCatalogKeys, keys, "state.modelCatalog entry keys must be strictly {id, label}");
            assertTrue(!m.optString("id").isEmpty(), "id required");
            assertTrue(!m.optString("label").isEmpty(), "label required");
        }

        JSONObject richCatalogResp = new JSONObject(PromptManager.getModelCatalogJson());
        assertTrue(richCatalogResp.optBoolean("ok"), "getModelCatalogJson ok");
        JSONArray richCatalog = richCatalogResp.optJSONArray("modelCatalog");
        assertTrue(richCatalog != null && richCatalog.length() == 14, "getModelCatalogJson must have 14 entries");
        for (int i = 0; i < richCatalog.length(); i++) {
            JSONObject m = richCatalog.getJSONObject(i);
            assertTrue(!m.optString("id").isEmpty(), "id required");
            assertTrue(!m.optString("label").isEmpty(), "label required");
            assertTrue(!m.optString("familyId").isEmpty(), "familyId required");
            assertTrue(!m.optString("family").isEmpty(), "family required");
            assertEquals("gemini", m.optString("provider"), "provider");
            assertEquals("gemini", m.optString("quotaGroup"), "quotaGroup");
            assertTrue(m.optJSONArray("aliases") != null && m.optJSONArray("aliases").length() > 0, "aliases required");
        }

        assertEquals("Gemini 4 Neon", PromptManager.modelFamily("Gemini 4 Neon (XHigh)"), "strip XHigh");
        assertEquals("Claude Opus 4", PromptManager.modelFamily("Claude Opus 4 (Thinking)"), "strip Thinking");
        assertEquals("GPT-5", PromptManager.modelFamily("GPT-5 (Extra High)"), "strip Extra High");
        assertEquals("My Custom Model", PromptManager.modelFamily("My Custom Model"), "keep unknown");

        assertEquals("gemini-4-neon", PromptManager.resolveFamilyId("MODEL_PLACEHOLDER_M532"), "resolve M532");
        assertEquals("gemini-4-neon", PromptManager.resolveFamilyId("MODEL_NEON_LOW"), "resolve alias MODEL_NEON_LOW");
        assertEquals("gemini-4-hydrogen", PromptManager.resolveFamilyId("Hydrogen"), "resolve alias Hydrogen");
        assertEquals("gemini-4-carbon", PromptManager.resolveFamilyId("Gemini 4 Carbon (High)"), "resolve Carbon label");
        assertEquals("unknown:MODEL_CUSTOM_XYZ", PromptManager.resolveFamilyId("MODEL_CUSTOM_XYZ"), "unknown preserved raw");

        assertTrue(PromptManager.isOrchestrator("Orchestrator"), "Orchestrator");
        assertTrue(PromptManager.isOrchestrator("orchestrator (High)"), "orchestrator (High)");
        assertTrue(PromptManager.isOrchestrator("gemini-pro-coordinator"), "gemini-pro-coordinator");
        assertTrue(PromptManager.isOrchestrator("gemini-pro-orchestrator"), "gemini-pro-orchestrator");
        assertTrue(PromptManager.isOrchestrator("gemini-pro-orchestrator-v2"), "gemini-pro-orchestrator-v2");
        assertTrue(PromptManager.isOrchestrator("MODEL_ORCHESTRATOR"), "MODEL_ORCHESTRATOR");
        assertTrue(PromptManager.isOrchestrator("MODEL_ORCHESTRATOR_HIGH"), "MODEL_ORCHESTRATOR_HIGH");
        assertTrue(PromptManager.isOrchestrator("model_orchestrator-v2"), "model_orchestrator-v2");
        assertTrue(PromptManager.isOrchestrator("model_gemini_pro_coordinator"), "model_gemini_pro_coordinator");
        assertTrue(PromptManager.isOrchestrator("model_gemini_pro_orchestrator_v2"), "model_gemini_pro_orchestrator_v2");
        assertTrue(!PromptManager.isOrchestrator("MODEL_ORCHESTRATED_FOO"), "MODEL_ORCHESTRATED_FOO must not match");
        assertTrue(!PromptManager.isOrchestrator("Gemini 4 Neon (High)"), "non-orchestrator");

        String[][] all28Aliases = new String[][]{
                {"MODEL_NEON_HIGH", "gemini-4-neon"}, {"gemini-4-neon-high", "gemini-4-neon"},
                {"MODEL_NEON_XHIGH", "gemini-4-neon"}, {"gemini-4-neon-xhigh", "gemini-4-neon"},
                {"MODEL_NEON_MEDIUM", "gemini-4-neon"}, {"gemini-4-neon-medium", "gemini-4-neon"},
                {"MODEL_NEON_LOW", "gemini-4-neon"}, {"gemini-4-neon-low", "gemini-4-neon"},
                {"MODEL_CARBON_MEDIUM", "gemini-4-carbon"}, {"gemini-4-carbon-medium", "gemini-4-carbon"},
                {"MODEL_CARBON_HIGH", "gemini-4-carbon"}, {"gemini-4-carbon-high", "gemini-4-carbon"},
                {"MODEL_CARBON_LOW", "gemini-4-carbon"}, {"gemini-4-carbon-low", "gemini-4-carbon"},
                {"MODEL_ARGON_MEDIUM", "gemini-4-argon"}, {"gemini-4-argon-medium", "gemini-4-argon"},
                {"MODEL_ARGON_HIGH", "gemini-4-argon"}, {"gemini-4-argon-high", "gemini-4-argon"},
                {"MODEL_ARGON_LOW", "gemini-4-argon"}, {"gemini-4-argon-low", "gemini-4-argon"},
                {"MODEL_HYDROGEN_HIGH", "gemini-4-hydrogen"}, {"gemini-4-hydrogen-high", "gemini-4-hydrogen"},
                {"MODEL_HYDROGEN_XHIGH", "gemini-4-hydrogen"}, {"gemini-4-hydrogen-xhigh", "gemini-4-hydrogen"},
                {"MODEL_HYDROGEN_MEDIUM", "gemini-4-hydrogen"}, {"gemini-4-hydrogen-medium", "gemini-4-hydrogen"},
                {"MODEL_HYDROGEN_LOW", "gemini-4-hydrogen"}, {"gemini-4-hydrogen-low", "gemini-4-hydrogen"}
        };
        assertEquals(28, all28Aliases.length, "expected 28 catalog aliases");
        for (String[] pair : all28Aliases) {
            assertEquals(pair[1], PromptManager.resolveFamilyId(pair[0]), "alias " + pair[0]);
        }
    }

    private static void testConflictDetectionAndResolution() throws Exception {
        Context c = newCtx("t02");
        JSONObject p1 = new JSONObject()
                .put("id", "p1")
                .put("name", "Neon Primary")
                .put("content", "Rule 1")
                .put("enabled", true)
                .put("scope", "model")
                .put("families", new JSONArray().put("Gemini 4 Neon"))
                .put("models", new JSONArray().put("MODEL_PLACEHOLDER_M532"));
        JSONObject r1 = new JSONObject(PromptManager.saveProfileJson(c, p1.toString()));
        assertTrue(r1.optBoolean("ok"), "p1 save ok");

        JSONObject p3 = new JSONObject()
                .put("id", "p3")
                .put("name", "Carbon Unrelated")
                .put("content", "Rule 3")
                .put("enabled", true)
                .put("scope", "model")
                .put("families", new JSONArray().put("Gemini 4 Carbon"))
                .put("models", new JSONArray().put("MODEL_PLACEHOLDER_M427"));
        JSONObject r3 = new JSONObject(PromptManager.saveProfileJson(c, p3.toString()));
        assertTrue(r3.optBoolean("ok"), "p3 save ok");

        // Attempt to save conflicting p2 enabled WITHOUT disableConflictIds -> must fail closed!
        JSONObject p2 = new JSONObject()
                .put("id", "p2")
                .put("name", "Neon Secondary")
                .put("content", "Rule 2")
                .put("enabled", true)
                .put("scope", "model")
                .put("families", new JSONArray())
                .put("models", new JSONArray().put("MODEL_PLACEHOLDER_M533"));
        JSONObject failSave = new JSONObject(PromptManager.saveProfileJson(c, p2.toString()));
        assertTrue(!failSave.optBoolean("ok"), "conflict save without disableConflictIds must fail");
        assertEquals("CONFLICT_MODEL_FAMILY", failSave.optString("code"), "conflict error code");
        JSONArray conflicts = failSave.optJSONArray("conflicts");
        assertTrue(conflicts != null && conflicts.length() == 1, "1 structured conflict expected");
        assertEquals("p1", conflicts.getJSONObject(0).optString("conflictingProfileId"), "conflict id p1");
        assertEquals("Neon Primary", conflicts.getJSONObject(0).optString("conflictingProfileName"), "conflict name");
        assertEquals("gemini-4-neon", conflicts.getJSONObject(0).optString("familyId"), "conflict familyId");

        // Verify p1 still enabled and p2 was NOT persisted
        JSONObject stAfterFail = new JSONObject(PromptManager.getStateJson(c));
        assertTrue(findProfile(stAfterFail, "p1").optBoolean("enabled"), "p1 must stay enabled");
        assertTrue(findProfile(stAfterFail, "p2") == null, "p2 must not be saved on conflict");

        // Save p2 disabled, then test applyProfileJson fail-closed & incomplete disableConflictIds
        p2.put("enabled", false);
        assertTrue(new JSONObject(PromptManager.saveProfileJson(c, p2.toString())).optBoolean("ok"), "p2 disabled save ok");

        JSONObject failApply = new JSONObject(PromptManager.applyProfileJson(
                c, new JSONObject().put("id", "p2").put("enabled", true).toString()));
        assertTrue(!failApply.optBoolean("ok"), "apply without disableConflictIds must fail closed");
        assertEquals("CONFLICT_MODEL_FAMILY", failApply.optString("code"), "apply conflict code");

        JSONObject failIncomplete = new JSONObject(PromptManager.applyProfileJson(
                c, new JSONObject().put("id", "p2").put("enabled", true)
                        .put("disableConflictIds", new JSONArray().put("nonexistent")).toString()));
        assertTrue(!failIncomplete.optBoolean("ok"), "incomplete disableConflictIds must fail closed");
        assertTrue(findProfile(new JSONObject(PromptManager.getStateJson(c)), "p1").optBoolean("enabled"), "p1 unchanged");

        // Explicit disableConflictIds -> atomic switch, p3 untouched!
        JSONObject okApply = new JSONObject(PromptManager.applyProfileJson(
                c, new JSONObject().put("id", "p2").put("enabled", true)
                        .put("disableConflictIds", new JSONArray().put("p1")).toString()));
        assertTrue(okApply.optBoolean("ok"), "atomic conflict switch ok");
        assertTrue(!findProfile(okApply, "p1").optBoolean("enabled"), "p1 disabled");
        assertTrue(findProfile(okApply, "p2").optBoolean("enabled"), "p2 enabled");
        assertTrue(findProfile(okApply, "p3").optBoolean("enabled"), "unrelated p3 preserved enabled");

        // Also test saveProfileJson with disableConflictIds switching back to p1
        p1.put("content", "Rule 1 updated");
        p1.put("disableConflictIds", new JSONArray().put("p2"));
        JSONObject okSaveSwitch = new JSONObject(PromptManager.saveProfileJson(c, p1.toString()));
        assertTrue(okSaveSwitch.optBoolean("ok"), "saveProfileJson conflict switch ok");
        assertTrue(findProfile(okSaveSwitch, "p1").optBoolean("enabled"), "p1 re-enabled");
        assertTrue(!findProfile(okSaveSwitch, "p2").optBoolean("enabled"), "p2 disabled");
        assertTrue(findProfile(okSaveSwitch, "p3").optBoolean("enabled"), "p3 still enabled");
    }

    private static void testOrchestratorRejection() throws Exception {
        Context c = newCtx("t03");
        String[] badTargets = new String[]{
                "Orchestrator",
                "orchestrator (High)",
                "gemini-pro-coordinator",
                "gemini-pro-orchestrator",
                "gemini-pro-orchestrator-v2",
                "MODEL_ORCHESTRATOR",
                "MODEL_ORCHESTRATOR_HIGH",
                "model_orchestrator-v2",
                "model_gemini_pro_coordinator",
                "model_gemini_pro_orchestrator_v2"
        };
        for (int i = 0; i < badTargets.length; i++) {
            String target = badTargets[i];
            JSONObject byFam = new JSONObject()
                    .put("id", "orch_f_" + i)
                    .put("name", "Orch Fam " + i)
                    .put("content", "bad")
                    .put("enabled", true)
                    .put("scope", "model")
                    .put("families", new JSONArray().put(target))
                    .put("models", new JSONArray());
            JSONObject rf = new JSONObject(PromptManager.saveProfileJson(c, byFam.toString()));
            assertTrue(!rf.optBoolean("ok"), "Orchestrator family must be rejected: " + target);

            JSONObject byModel = new JSONObject()
                    .put("id", "orch_m_" + i)
                    .put("name", "Orch Model " + i)
                    .put("content", "bad")
                    .put("enabled", true)
                    .put("scope", "model")
                    .put("families", new JSONArray())
                    .put("models", new JSONArray().put(target));
            JSONObject rm = new JSONObject(PromptManager.saveProfileJson(c, byModel.toString()));
            assertTrue(!rm.optBoolean("ok"), "Orchestrator model must be rejected: " + target);
        }
    }

    private static void testUnknownIdPreservation() throws Exception {
        Context c = newCtx("t04");
        // Write a schema v2 file containing both known and unknown model IDs to test migration preservation.
        JSONObject v2 = new JSONObject()
                .put("schemaVersion", 2)
                .put("active", "default")
                .put("profiles", new JSONArray()
                        .put(new JSONObject()
                                .put("id", "u1")
                                .put("name", "Unknown Alpha")
                                .put("content", "Alpha prompt")
                                .put("enabled", true)
                                .put("scope", "model")
                                .put("models", new JSONArray().put("MODEL_CUSTOM_ALPHA"))));
        File f = new File(c.getFilesDir(), "system-prompts.json");
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(v2.toString().getBytes(StandardCharsets.UTF_8));
        }

        JSONObject migrated = new JSONObject(PromptManager.getStateJson(c));
        assertTrue(migrated.optBoolean("ok"), "migration ok");
        assertEquals(3, migrated.optInt("schemaVersion"), "migrated to schemaVersion 3");
        JSONObject u1 = findProfile(migrated, "u1");
        assertTrue(u1 != null, "u1 exists");
        assertEquals("MODEL_CUSTOM_ALPHA", u1.getJSONArray("models").getString(0), "unknown model preserved raw");
        assertEquals(0, u1.getJSONArray("families").length(), "unknown model must not be mapped to known family");

        // Distinct unknown model ID u2 must NOT conflict with u1
        JSONObject u2 = new JSONObject()
                .put("id", "u2")
                .put("name", "Unknown Beta")
                .put("content", "Beta prompt")
                .put("enabled", true)
                .put("scope", "model")
                .put("models", new JSONArray().put("MODEL_CUSTOM_BETA"))
                .put("families", new JSONArray());
        JSONObject r2 = new JSONObject(PromptManager.saveProfileJson(c, u2.toString()));
        assertTrue(r2.optBoolean("ok"), "distinct unknown IDs must not conflict");

        // Identical unknown model ID u3 MUST conflict with u1
        JSONObject u3 = new JSONObject()
                .put("id", "u3")
                .put("name", "Unknown Alpha Dup")
                .put("content", "Dup")
                .put("enabled", true)
                .put("scope", "model")
                .put("models", new JSONArray().put("MODEL_CUSTOM_ALPHA"))
                .put("families", new JSONArray());
        JSONObject r3 = new JSONObject(PromptManager.saveProfileJson(c, u3.toString()));
        assertTrue(!r3.optBoolean("ok"), "identical unknown ID must conflict");
        assertEquals("CONFLICT_MODEL_FAMILY", r3.optString("code"), "conflict code on identical unknown ID");
        assertEquals("unknown:MODEL_CUSTOM_ALPHA", r3.getJSONArray("conflicts").getJSONObject(0).optString("familyId"), "unknown familyId");
    }

    private static void testCompanionHistoryAndExactRestore() throws Exception {
        Context c = newCtx("t05");
        String exactContentV1 = "  Line 1 leading spaces\n\tLine 2 tab\n中文內容 \uD83D\uDE80  \n";
        JSONObject p1 = new JSONObject()
                .put("id", "h1")
                .put("name", "History Rule")
                .put("content", exactContentV1)
                .put("enabled", true)
                .put("scope", "model")
                .put("families", new JSONArray().put("Gemini 4 Neon"))
                .put("models", new JSONArray().put("MODEL_PLACEHOLDER_M532"));
        JSONObject s1 = new JSONObject(PromptManager.saveProfileJson(c, p1.toString()));
        assertTrue(s1.optBoolean("ok"), "save v1 ok");
        assertProfileSchemaExact(findProfile(s1, "h1"));

        // Verify system-prompts-history.json exists separately and system-prompts.json remains schemaVersion 3
        File promptsFile = new File(c.getFilesDir(), "system-prompts.json");
        File historyFile = new File(c.getFilesDir(), "system-prompts-history.json");
        assertTrue(promptsFile.isFile(), "system-prompts.json exists");
        assertTrue(historyFile.isFile(), "system-prompts-history.json exists");
        JSONObject rawPrompts = new JSONObject(new String(Files.readAllBytes(promptsFile.toPath()), StandardCharsets.UTF_8));
        assertEquals(3, rawPrompts.optInt("schemaVersion"), "system-prompts.json stays schemaVersion 3");

        // Save v2
        p1.put("content", "Edited V2");
        assertTrue(new JSONObject(PromptManager.saveProfileJson(c, p1.toString())).optBoolean("ok"), "save v2 ok");

        JSONObject hist = new JSONObject(PromptManager.getHistoryJson(
                c, new JSONObject().put("profileId", "h1").toString()));
        assertTrue(hist.optBoolean("ok"), "getHistoryJson ok");
        JSONArray versions = hist.getJSONArray("versions");
        assertEquals(2, versions.length(), "2 versions recorded");
        String v1Id = versions.getJSONObject(1).getString("versionId");
        assertEquals(exactContentV1, versions.getJSONObject(1).getJSONObject("snapshot").getString("content"),
                "exact whitespace preserved in history snapshot");

        // Enable conflicting rule h2 so restoring h1 (enabled: true) hits conflict safely
        assertTrue(new JSONObject(PromptManager.saveProfileJson(
                c, new JSONObject().put("id", "h1").put("name", "History Rule").put("content", "Edited V2")
                        .put("enabled", false).put("scope", "model")
                        .put("families", new JSONArray().put("Gemini 4 Neon"))
                        .put("models", new JSONArray().put("MODEL_PLACEHOLDER_M532")).toString())).optBoolean("ok"),
                "disable h1 ok");
        JSONObject h2 = new JSONObject()
                .put("id", "h2")
                .put("name", "Competing Neon")
                .put("content", "Competing")
                .put("enabled", true)
                .put("scope", "model")
                .put("families", new JSONArray().put("Gemini 4 Neon"))
                .put("models", new JSONArray().put("MODEL_PLACEHOLDER_M533"));
        assertTrue(new JSONObject(PromptManager.saveProfileJson(c, h2.toString())).optBoolean("ok"), "save h2 ok");

        // Restore v1 without disableConflictIds -> fail closed
        JSONObject restoreFail = new JSONObject(PromptManager.restoreVersionJson(
                c, new JSONObject().put("profileId", "h1").put("versionId", v1Id).toString()));
        assertTrue(!restoreFail.optBoolean("ok"), "restore conflict without disableConflictIds must fail");
        assertEquals("CONFLICT_MODEL_FAMILY", restoreFail.optString("code"), "restore conflict code");

        // Restore v1 with restoreDisabled: true -> succeeds with enabled: false and exact whitespace
        JSONObject restoreDisabledOk = new JSONObject(PromptManager.restoreVersionJson(
                c, new JSONObject().put("profileId", "h1").put("versionId", v1Id).put("restoreDisabled", true).toString()));
        assertTrue(restoreDisabledOk.optBoolean("ok"), "restoreDisabled ok");
        JSONObject restoredP1 = findProfile(restoreDisabledOk, "h1");
        assertTrue(!restoredP1.optBoolean("enabled"), "restored disabled");
        assertEquals(exactContentV1, restoredP1.getString("content"), "exact whitespace restored");
        assertTrue(findProfile(restoreDisabledOk, "h2").optBoolean("enabled"), "h2 still enabled");

        // Restore v1 enabled with disableConflictIds: ["h2"] -> atomic switch
        JSONObject restoreSwitchOk = new JSONObject(PromptManager.restoreVersionJson(
                c, new JSONObject().put("profileId", "h1").put("versionId", v1Id)
                        .put("disableConflictIds", new JSONArray().put("h2")).toString()));
        assertTrue(restoreSwitchOk.optBoolean("ok"), "restore with disableConflictIds ok");
        assertTrue(findProfile(restoreSwitchOk, "h1").optBoolean("enabled"), "h1 enabled after restore switch");
        assertTrue(!findProfile(restoreSwitchOk, "h2").optBoolean("enabled"), "h2 disabled after restore switch");
        assertEquals(exactContentV1, findProfile(restoreSwitchOk, "h1").getString("content"), "exact whitespace restored again");

        // Test 20-version cap
        for (int i = 0; i < 25; i++) {
            JSONObject capReq = new JSONObject()
                    .put("id", "cap1")
                    .put("name", "Cap Rule")
                    .put("content", "Version " + i)
                    .put("enabled", false)
                    .put("scope", "global")
                    .put("families", new JSONArray())
                    .put("models", new JSONArray());
            assertTrue(new JSONObject(PromptManager.saveProfileJson(c, capReq.toString())).optBoolean("ok"), "cap save " + i);
        }
        JSONObject capHist = new JSONObject(PromptManager.getHistoryJson(
                c, new JSONObject().put("profileId", "cap1").toString()));
        assertEquals(20, capHist.getJSONArray("versions").length(), "history capped at 20 versions per profile");
        assertEquals("Version 24", capHist.getJSONArray("versions").getJSONObject(0).getJSONObject("snapshot").getString("content"),
                "newest version kept at index 0");
    }

    private static void testImportPreviewAndCommit() throws Exception {
        Context c = newCtx("t06");
        // 1. previewImportJson must be strictly read-only (no files created on fresh dir)
        JSONObject validExport = new JSONObject()
                .put("format", "agy-system-prompts")
                .put("exportVersion", 1)
                .put("schemaVersion", 3)
                .put("profiles", new JSONArray()
                        .put(new JSONObject()
                                .put("id", "imp1")
                                .put("name", "Imported Global")
                                .put("content", "Global rule")
                                .put("enabled", true)
                                .put("scope", "global")
                                .put("models", new JSONArray())
                                .put("families", new JSONArray()))
                        .put(new JSONObject()
                                .put("id", "imp_unk")
                                .put("name", "Imported Unknown")
                                .put("content", "Unknown model rule")
                                .put("enabled", true)
                                .put("scope", "model")
                                .put("models", new JSONArray().put("MODEL_FUTURE_999"))
                                .put("families", new JSONArray())));
        JSONObject previewClean = new JSONObject(PromptManager.previewImportJson(c, validExport.toString()));
        assertTrue(previewClean.optBoolean("ok"), "preview ok");
        assertTrue(previewClean.optBoolean("canCommit"), "preview canCommit");
        assertEquals(1, previewClean.getJSONObject("summary").optInt("unknownModelCount"), "unknown model flagged");
        assertEquals(1, previewClean.getJSONArray("unknownConditions").length(), "unknownConditions populated");
        assertTrue(!new File(c.getFilesDir(), "system-prompts.json").exists(), "preview must not create system-prompts.json");
        assertTrue(!new File(c.getFilesDir(), "system-prompts-history.json").exists(), "preview must not create history");

        // Commit initial clean import
        JSONObject commit1 = new JSONObject(PromptManager.commitImportJson(c, validExport.toString()));
        assertTrue(commit1.optBoolean("ok"), "commit1 ok");
        assertEquals(3, commit1.optInt("schemaVersion"), "schemaVersion stays 3");
        assertEquals("MODEL_FUTURE_999", findProfile(commit1, "imp_unk").getJSONArray("models").getString(0),
                "unknown model preserved raw on commit");

        // 2. Reject unsupported schemaVersion (4) & corrupt JSON without modifying system-prompts.json
        String beforeRaw = new String(Files.readAllBytes(new File(c.getFilesDir(), "system-prompts.json").toPath()), StandardCharsets.UTF_8);

        JSONObject badSchema = new JSONObject().put("schemaVersion", 4).put("profiles", new JSONArray());
        JSONObject rBadSchema = new JSONObject(PromptManager.commitImportJson(c, badSchema.toString()));
        assertTrue(!rBadSchema.optBoolean("ok"), "schemaVersion 4 rejected");
        assertEquals("UNSUPPORTED_SCHEMA", rBadSchema.optString("code"), "UNSUPPORTED_SCHEMA");

        String[] badSchemaPayloads = new String[]{
                "{\"schemaVersion\":2.5,\"profiles\":[]}",
                "{\"schemaVersion\":3.9,\"profiles\":[]}",
                "{\"schemaVersion\":\"2.5\",\"profiles\":[]}",
                "{\"schemaVersion\":\"3\",\"profiles\":[]}",
                "{\"schemaVersion\":true,\"profiles\":[]}",
                "{\"schemaVersion\":null,\"profiles\":[]}"
        };
        for (String payload : badSchemaPayloads) {
            JSONObject prevBad = new JSONObject(PromptManager.previewImportJson(c, payload));
            assertTrue(!prevBad.optBoolean("ok"), "preview bad schema ok=false: " + payload);
            assertTrue(!prevBad.optBoolean("valid"), "preview bad schema valid=false: " + payload);
            assertTrue(!prevBad.optBoolean("canCommit"), "preview bad schema canCommit=false: " + payload);
            assertEquals("UNSUPPORTED_SCHEMA", prevBad.optString("code"), "preview UNSUPPORTED_SCHEMA: " + payload);

            JSONObject commitBad = new JSONObject(PromptManager.commitImportJson(c, payload));
            assertTrue(!commitBad.optBoolean("ok"), "commit bad schema ok=false: " + payload);
            assertEquals("UNSUPPORTED_SCHEMA", commitBad.optString("code"), "commit UNSUPPORTED_SCHEMA: " + payload);
        }

        JSONObject rCorrupt = new JSONObject(PromptManager.commitImportJson(c, "{not-valid-json"));
        assertTrue(!rCorrupt.optBoolean("ok"), "corrupt json rejected");
        assertEquals("INVALID_JSON", rCorrupt.optString("code"), "INVALID_JSON");

        // 3. Reject > 262144 UTF-8 bytes (multi-byte CJK: 90,000 chars = 270,000 bytes > 262144)
        StringBuilder bigCjk = new StringBuilder(90000);
        for (int i = 0; i < 90000; i++) {
            bigCjk.append('\u4e2d');
        }
        JSONObject oversizedExport = new JSONObject()
                .put("schemaVersion", 3)
                .put("profiles", new JSONArray()
                        .put(new JSONObject()
                                .put("id", "imp_big")
                                .put("name", "Too Big")
                                .put("content", bigCjk.toString())
                                .put("enabled", false)
                                .put("scope", "global")
                                .put("models", new JSONArray())
                                .put("families", new JSONArray())));
        JSONObject prevBig = new JSONObject(PromptManager.previewImportJson(c, oversizedExport.toString()));
        assertTrue(!prevBig.optBoolean("canCommit"), "oversized UTF-8 cannot commit");
        JSONObject commitBig = new JSONObject(PromptManager.commitImportJson(c, oversizedExport.toString()));
        assertTrue(!commitBig.optBoolean("ok"), "oversized UTF-8 commit rejected");

        // 4. Duplicate IDs inside payload rejected
        JSONObject dupIdExport = new JSONObject()
                .put("schemaVersion", 3)
                .put("profiles", new JSONArray()
                        .put(new JSONObject().put("id", "dup1").put("name", "A").put("content", "1").put("enabled", false).put("scope", "global"))
                        .put(new JSONObject().put("id", "dup1").put("name", "B").put("content", "2").put("enabled", false).put("scope", "global")));
        JSONObject prevDup = new JSONObject(PromptManager.previewImportJson(c, dupIdExport.toString()));
        assertTrue(!prevDup.optBoolean("canCommit"), "duplicate ID cannot commit");
        assertEquals(1, prevDup.getJSONArray("duplicateIds").length(), "duplicateIds flagged");
        assertTrue(!new JSONObject(PromptManager.commitImportJson(c, dupIdExport.toString())).optBoolean("ok"), "duplicate ID commit rejected");

        // Verify disk unchanged after all rejected commits
        String afterRaw = new String(Files.readAllBytes(new File(c.getFilesDir(), "system-prompts.json").toPath()), StandardCharsets.UTF_8);
        assertEquals(beforeRaw, afterRaw, "failed imports must never mutate system-prompts.json");

        // 5. Name collision + model conflict detection and resolution + schemaVersion 2 support
        JSONObject v2Import = new JSONObject()
                .put("schemaVersion", 2)
                .put("profiles", new JSONArray()
                        .put(new JSONObject()
                                .put("id", "imp_neon_1")
                                .put("name", "Imported Global") // collides in name with imp1!
                                .put("content", "Neon 1")
                                .put("enabled", true)
                                .put("scope", "model")
                                .put("models", new JSONArray().put("MODEL_PLACEHOLDER_M532")))
                        .put(new JSONObject()
                                .put("id", "imp_neon_2")
                                .put("name", "Neon 2")
                                .put("content", "Neon 2")
                                .put("enabled", true)
                                .put("scope", "model")
                                .put("models", new JSONArray().put("MODEL_PLACEHOLDER_M533"))));
        JSONObject prevV2 = new JSONObject(PromptManager.previewImportJson(c, v2Import.toString()));
        assertTrue(prevV2.optBoolean("ok"), "v2 preview ok");
        assertTrue(!prevV2.optBoolean("canCommit"), "conflicting neon rules cannot commit");
        assertEquals(1, prevV2.getJSONArray("nameCollisions").length(), "name collision detected");
        assertEquals(1, prevV2.getJSONArray("conflicts").length(), "model conflict detected");

        // Commit v2 with renameMap + disableConflictIds -> resolves cleanly and snapshots pre-import!
        JSONObject commitResolved = new JSONObject(PromptManager.commitImportJson(
                c, new JSONObject()
                        .put("data", v2Import)
                        .put("mode", "merge")
                        .put("renameMap", new JSONObject().put("imp_neon_1", "Neon 1 Renamed"))
                        .put("disableConflictIds", new JSONArray().put("imp_neon_2"))
                        .toString()));
        assertTrue(commitResolved.optBoolean("ok"), "resolved import commit ok");
        assertEquals(3, commitResolved.optInt("schemaVersion"), "committed state stays schemaVersion 3");
        assertTrue(findProfile(commitResolved, "imp_neon_1").optBoolean("enabled"), "imp_neon_1 enabled");
        assertEquals("Neon 1 Renamed", findProfile(commitResolved, "imp_neon_1").optString("name"), "renamed");
        assertTrue(!findProfile(commitResolved, "imp_neon_2").optBoolean("enabled"), "imp_neon_2 disabled");
        assertEquals("Gemini 4 Neon", findProfile(commitResolved, "imp_neon_1").getJSONArray("families").getString(0),
                "schema v2 known model derived family");

        JSONObject preImportHist = new JSONObject(PromptManager.getHistoryJson(
                c, new JSONObject().put("profileId", "imp1").toString()));
        assertTrue(preImportHist.getJSONArray("versions").length() >= 1, "pre-import snapshot recorded");
    }

    private static void testCorruptHistoryQuarantineAndRecovery() throws Exception {
        Context c = newCtx("t07");
        JSONObject healthy = new JSONObject()
                .put("id", "p_healthy")
                .put("name", "Healthy Global")
                .put("content", "Healthy rule")
                .put("enabled", true)
                .put("scope", "global")
                .put("families", new JSONArray())
                .put("models", new JSONArray());
        assertTrue(new JSONObject(PromptManager.saveProfileJson(c, healthy.toString())).optBoolean("ok"), "seed p_healthy ok");

        File promptsFile = new File(c.getFilesDir(), "system-prompts.json");
        File historyFile = new File(c.getFilesDir(), "system-prompts-history.json");
        byte[] promptsBefore = Files.readAllBytes(promptsFile.toPath());

        String[] corruptPayloads = new String[]{"{corrupt", "[1,2,3]", "{\"profiles\":[]}"};
        for (int idx = 0; idx < corruptPayloads.length; idx++) {
            try (FileOutputStream out = new FileOutputStream(historyFile)) {
                out.write(corruptPayloads[idx].getBytes(StandardCharsets.UTF_8));
            }
            JSONObject st = new JSONObject(PromptManager.getStateJson(c));
            assertTrue(st.optBoolean("ok"), "getStateJson ok during corrupt history " + idx);
            assertTrue(!st.has("historyRecovered"), "getStateJson must never emit historyRecovered");
            assertTrue(findProfile(st, "p_healthy") != null, "p_healthy preserved");

            JSONObject hist = new JSONObject(PromptManager.getHistoryJson(c, "{}"));
            assertTrue(hist.optBoolean("ok"), "getHistoryJson recovers from corrupt " + idx);
            assertEquals(0, hist.getJSONArray("versions").length(), "recovered versions empty");
            assertTrue(hist.optBoolean("historyRecovered"), "getHistoryJson emits historyRecovered=true");
            assertTrue(!historyFile.exists(), "corrupt history file moved out of active path");
            assertTrue(Arrays.equals(promptsBefore, Files.readAllBytes(promptsFile.toPath())), "system-prompts.json bytes preserved");
        }
        File[] quarantinedFiles = c.getFilesDir().listFiles((dir, name) -> name.startsWith("system-prompts-history.json.corrupt."));
        assertTrue(quarantinedFiles != null && quarantinedFiles.length == 3, "3 quarantined corrupt files created");

        JSONObject cleanHist = new JSONObject(PromptManager.getHistoryJson(c, new JSONObject().put("profileId", "p_healthy").toString()));
        assertTrue(cleanHist.optBoolean("ok"), "second getHistoryJson clean ok");
        assertTrue(!cleanHist.has("historyRecovered"), "clean getHistoryJson does not emit historyRecovered");

        // Re-corrupt and verify saveProfileJson succeeds & preserves exact 8-key schema
        try (FileOutputStream out = new FileOutputStream(historyFile)) {
            out.write("{corrupt_save".getBytes(StandardCharsets.UTF_8));
        }
        JSONObject pNew = new JSONObject()
                .put("id", "p_after_corrupt")
                .put("name", "After Corrupt")
                .put("content", "New content")
                .put("enabled", false)
                .put("scope", "global")
                .put("families", new JSONArray())
                .put("models", new JSONArray());
        JSONObject saveRes = new JSONObject(PromptManager.saveProfileJson(c, pNew.toString()));
        assertTrue(saveRes.optBoolean("ok"), "saveProfileJson recovers from corrupt history");
        assertTrue(!saveRes.has("historyRecovered"), "saveProfileJson must not emit historyRecovered");
        assertProfileSchemaExact(findProfile(saveRes, "p_after_corrupt"));

        // Re-corrupt and verify commitImportJson succeeds & preserves exact 8-key schema
        try (FileOutputStream out = new FileOutputStream(historyFile)) {
            out.write("{corrupt_import".getBytes(StandardCharsets.UTF_8));
        }
        JSONObject impPayload = new JSONObject()
                .put("schemaVersion", 3)
                .put("profiles", new JSONArray().put(new JSONObject()
                        .put("id", "p_imp_ok")
                        .put("name", "Imported After Corrupt")
                        .put("content", "Imported")
                        .put("enabled", false)
                        .put("scope", "global")
                        .put("families", new JSONArray())
                        .put("models", new JSONArray())));
        JSONObject impRes = new JSONObject(PromptManager.commitImportJson(c, impPayload.toString()));
        assertTrue(impRes.optBoolean("ok"), "commitImportJson recovers from corrupt history");
        assertTrue(!impRes.has("historyRecovered"), "commitImportJson must not emit historyRecovered");
        assertProfileSchemaExact(findProfile(impRes, "p_imp_ok"));

        // Re-corrupt and verify restoreVersionJson returns ok:false without throwing parse errors
        try (FileOutputStream out = new FileOutputStream(historyFile)) {
            out.write("{corrupt_restore".getBytes(StandardCharsets.UTF_8));
        }
        JSONObject restoreRes = new JSONObject(PromptManager.restoreVersionJson(
                c, new JSONObject().put("profileId", "p_healthy").put("versionId", "missing-ver").toString()));
        assertTrue(!restoreRes.optBoolean("ok"), "restoreVersionJson returns ok:false when history quarantined");
        assertEquals("Version not found", restoreRes.optString("error"), "restoreVersionJson error");
        assertTrue(restoreRes.optBoolean("historyRecovered"), "restoreVersionJson emits historyRecovered when quarantined");
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteTree(child);
                }
            }
        }
        f.delete();
    }
}
