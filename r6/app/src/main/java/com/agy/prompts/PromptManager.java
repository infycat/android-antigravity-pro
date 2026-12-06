package com.agy.prompts;

import android.app.*;
import android.content.*;
import android.util.Log;
import android.widget.*;
import com.agy.core.CoreRuntimeState;
import com.agy.core.StartupStage;
import com.agy.runtime.RuntimeConfig;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.json.*;

public final class PromptManager {
 private static final Object LOCK = new Object();
 private static final String PROMPTS_FILE = "system-prompts.json";
 private static final String HISTORY_FILE = "system-prompts-history.json";
 private static final int MAX_HISTORY_PER_PROFILE = 20;
 private static final int MAX_PROMPT_BYTES = 262144;
 private static final int MAX_NAME_CHARS = 100;

 private static String read(File f) throws Exception {
  return new String(com.agy.util.IoUtil.readFileBytes(f), StandardCharsets.UTF_8);
 }

 private static JSONObject load(Context c) throws Exception {
  return loadInternal(c, true);
 }

 private static JSONObject loadReadOnly(Context c) throws Exception {
  return loadInternal(c, false);
 }

 private static JSONObject loadInternal(Context c, boolean persistMigration) throws Exception {
  File f = new File(c.getFilesDir(), PROMPTS_FILE);
  if (!f.isFile() && !persistMigration) {
   return new JSONObject("{\"schemaVersion\":3,\"active\":\"default\",\"profiles\":[]}");
  }
  JSONObject o = f.isFile() ? new JSONObject(read(f)) : new JSONObject("{\"active\":\"default\",\"profiles\":[]}");
  if (o.optInt("schemaVersion") < 2) {
   o.put("legacyActive", o.optString("active", "default"));
   JSONArray rows = o.optJSONArray("profiles");
   if (rows == null) {
    rows = new JSONArray();
    o.put("profiles", rows);
   }
   JSONArray catalog = new JSONArray(MODEL_CATALOG);
   for (int i = 0; i < rows.length(); i++) {
    JSONObject r = rows.getJSONObject(i);
    JSONArray ids = new JSONArray();
    String name = r.optString("name").trim();
    for (int j = 0; j < catalog.length(); j++) {
     JSONObject m = catalog.getJSONObject(j);
     String label = m.getString("label");
     if (label.equalsIgnoreCase(name) || label.toLowerCase(Locale.ROOT).startsWith(name.toLowerCase(Locale.ROOT) + " (")) {
      ids.put(m.getString("id"));
     }
    }
    r.put("models", ids).put("scope", "model").put("enabled", ids.length() > 0);
   }
   validateRules(rows);
   o.put("schemaVersion", 2);
   if (persistMigration) {
    save(c, o);
   }
  }
  if (o.optInt("schemaVersion") < 3) {
   JSONArray rows = o.getJSONArray("profiles"), catalog = new JSONArray(MODEL_CATALOG);
   for (int i = 0; i < rows.length(); i++) {
    JSONObject row = rows.getJSONObject(i);
    JSONArray ids = row.optJSONArray("models"), families = new JSONArray();
    HashSet<String> seen = new HashSet<>();
    if (ids != null) {
     for (int j = 0; j < ids.length(); j++) {
      for (int k = 0; k < catalog.length(); k++) {
       JSONObject m = catalog.getJSONObject(k);
       if (ids.getString(j).equals(m.getString("id"))) {
        String family = modelFamily(m.getString("label"));
        if (seen.add(family.toLowerCase(Locale.ROOT))) {
         families.put(family);
        }
       }
      }
     }
    }
    row.put("families", families);
   }
   validateRules(rows);
   o.put("schemaVersion", 3);
   if (persistMigration) {
    save(c, o);
   }
  }
  return o;
 }

 public static String modelFamily(String label) {
  if (label == null) {
   return "";
  }
  return label.replaceFirst(
      "(?i)\\s*(?:\\((?:none|minimal|low|medium|high|xhigh|extra\\s+high|max|off|auto|default|thinking|non-thinking|standard|extended|低|中|高|極高)\\)|\\s+(?:none|minimal|low|medium|high|xhigh|extra\\s+high|max|低|中|高|極高))\\s*$",
      "").trim();
 }

 public static boolean isOrchestrator(String idOrLabel) {
  if (idOrLabel == null) {
   return false;
  }
  String s = idOrLabel.trim();
  if (s.isEmpty()) {
   return false;
  }
  String low = s.toLowerCase(Locale.ROOT);
  if (low.matches("^orchestrator\\b.*") || low.matches("^model_orchestrator(?:$|[-_:]|\\s).*")) {
   return true;
  }
  if (low.matches("^gemini-pro-(?:coordinator|orchestrator)(?:$|[-_:]|\\s).*")
      || low.matches("^model_gemini_pro_(?:coordinator|orchestrator)(?:$|[-_:]|\\s).*")) {
   return true;
  }
  String fam = modelFamily(s).toLowerCase(Locale.ROOT);
  return fam.matches("^orchestrator\\b.*")
      || fam.matches("^gemini-pro-(?:coordinator|orchestrator)(?:$|[-_:]|\\s).*");
 }

 public static String resolveFamilyId(String idOrLabel) {
  if (idOrLabel == null) {
   return "";
  }
  String raw = idOrLabel.trim();
  if (raw.isEmpty()) {
   return "";
  }
  if (isOrchestrator(raw)) {
   String fam = modelFamily(raw).toLowerCase(Locale.ROOT)
       .replaceAll("[^a-z0-9]+", "-")
       .replaceAll("^-+|-+$", "");
   if (fam.isEmpty() || "orchestrator".equals(fam)) {
    return "orchestrator";
   }
   return fam.startsWith("orchestrator-")
       ? ("orchestrator:" + fam.substring("orchestrator-".length()))
       : ("orchestrator:" + fam);
  }
  String low = raw.toLowerCase(Locale.ROOT);
  String strippedLow = modelFamily(raw).toLowerCase(Locale.ROOT);
  try {
   JSONArray catalog = new JSONArray(MODEL_CATALOG);
   for (int i = 0; i < catalog.length(); i++) {
    JSONObject m = catalog.optJSONObject(i);
    if (m == null) {
     continue;
    }
    String id = m.optString("id", "");
    String label = m.optString("label", "");
    String fid = m.optString("familyId", "");
    String fam = m.optString("family", "");
    if (low.equals(id.toLowerCase(Locale.ROOT))
        || low.equals(fid.toLowerCase(Locale.ROOT))
        || low.equals(fam.toLowerCase(Locale.ROOT))
        || low.equals(label.toLowerCase(Locale.ROOT))
        || strippedLow.equals(fam.toLowerCase(Locale.ROOT))) {
     return fid;
    }
    JSONArray aliases = m.optJSONArray("aliases");
    if (aliases != null) {
     for (int j = 0; j < aliases.length(); j++) {
      String alias = aliases.optString(j, "").trim().toLowerCase(Locale.ROOT);
      if (!alias.isEmpty() && low.equals(alias)) {
       return fid;
      }
     }
    }
   }
  } catch (Exception ignored) {
  }
  if ("neon".equals(strippedLow)) {
   return "gemini-4-neon";
  }
  if ("carbon".equals(strippedLow)) {
   return "gemini-4-carbon";
  }
  if ("argon".equals(strippedLow)) {
   return "gemini-4-argon";
  }
  if ("hydrogen".equals(strippedLow)) {
   return "gemini-4-hydrogen";
  }
  return raw.startsWith("unknown:") ? raw : ("unknown:" + raw);
 }

 private static String familyDisplayName(String familyIdOrRaw) {
  if (familyIdOrRaw == null) {
   return "";
  }
  try {
   JSONArray catalog = new JSONArray(MODEL_CATALOG);
   for (int i = 0; i < catalog.length(); i++) {
    JSONObject m = catalog.optJSONObject(i);
    if (m != null && familyIdOrRaw.equals(m.optString("familyId", ""))) {
     return m.optString("family", familyIdOrRaw);
    }
   }
  } catch (Exception ignored) {
  }
  return familyIdOrRaw.startsWith("unknown:") ? familyIdOrRaw.substring("unknown:".length()) : familyIdOrRaw;
 }

 private static final String MODEL_CATALOG = "["
     + "{\"id\":\"MODEL_PLACEHOLDER_M532\",\"label\":\"Gemini 4 Neon (High)\",\"familyId\":\"gemini-4-neon\",\"family\":\"Gemini 4 Neon\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_NEON_HIGH\",\"gemini-4-neon-high\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M535\",\"label\":\"Gemini 4 Neon (XHigh)\",\"familyId\":\"gemini-4-neon\",\"family\":\"Gemini 4 Neon\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_NEON_XHIGH\",\"gemini-4-neon-xhigh\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M533\",\"label\":\"Gemini 4 Neon (Medium)\",\"familyId\":\"gemini-4-neon\",\"family\":\"Gemini 4 Neon\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_NEON_MEDIUM\",\"gemini-4-neon-medium\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M534\",\"label\":\"Gemini 4 Neon (Low)\",\"familyId\":\"gemini-4-neon\",\"family\":\"Gemini 4 Neon\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_NEON_LOW\",\"gemini-4-neon-low\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M437\",\"label\":\"Gemini 4 Carbon (Medium)\",\"familyId\":\"gemini-4-carbon\",\"family\":\"Gemini 4 Carbon\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_CARBON_MEDIUM\",\"gemini-4-carbon-medium\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M427\",\"label\":\"Gemini 4 Carbon (High)\",\"familyId\":\"gemini-4-carbon\",\"family\":\"Gemini 4 Carbon\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_CARBON_HIGH\",\"gemini-4-carbon-high\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M438\",\"label\":\"Gemini 4 Carbon (Low)\",\"familyId\":\"gemini-4-carbon\",\"family\":\"Gemini 4 Carbon\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_CARBON_LOW\",\"gemini-4-carbon-low\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M418\",\"label\":\"Gemini 4 Argon (Medium)\",\"familyId\":\"gemini-4-argon\",\"family\":\"Gemini 4 Argon\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_ARGON_MEDIUM\",\"gemini-4-argon-medium\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M417\",\"label\":\"Gemini 4 Argon (High)\",\"familyId\":\"gemini-4-argon\",\"family\":\"Gemini 4 Argon\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_ARGON_HIGH\",\"gemini-4-argon-high\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M419\",\"label\":\"Gemini 4 Argon (Low)\",\"familyId\":\"gemini-4-argon\",\"family\":\"Gemini 4 Argon\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_ARGON_LOW\",\"gemini-4-argon-low\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M525\",\"label\":\"Gemini 4 Hydrogen (High)\",\"familyId\":\"gemini-4-hydrogen\",\"family\":\"Gemini 4 Hydrogen\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_HYDROGEN_HIGH\",\"gemini-4-hydrogen-high\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M528\",\"label\":\"Gemini 4 Hydrogen (XHigh)\",\"familyId\":\"gemini-4-hydrogen\",\"family\":\"Gemini 4 Hydrogen\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_HYDROGEN_XHIGH\",\"gemini-4-hydrogen-xhigh\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M526\",\"label\":\"Gemini 4 Hydrogen (Medium)\",\"familyId\":\"gemini-4-hydrogen\",\"family\":\"Gemini 4 Hydrogen\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_HYDROGEN_MEDIUM\",\"gemini-4-hydrogen-medium\"]},"
     + "{\"id\":\"MODEL_PLACEHOLDER_M527\",\"label\":\"Gemini 4 Hydrogen (Low)\",\"familyId\":\"gemini-4-hydrogen\",\"family\":\"Gemini 4 Hydrogen\",\"provider\":\"gemini\",\"quotaGroup\":\"gemini\",\"aliases\":[\"MODEL_HYDROGEN_LOW\",\"gemini-4-hydrogen-low\"]}"
     + "]";

 private static final class TargetKey {
  final String key;
  final String family;
  final String familyId;
  final boolean isRawId;

  TargetKey(String key, String family, String familyId, boolean isRawId) {
   this.key = key;
   this.family = family;
   this.familyId = familyId;
   this.isRawId = isRawId;
  }
 }

 private static List<TargetKey> extractRuleTargetKeys(JSONObject r, boolean strict) throws Exception {
  List<TargetKey> out = new ArrayList<>();
  if (r == null) {
   return out;
  }
  String scope = r.optString("scope", "model");
  if (!"global".equals(scope) && !"model".equals(scope)) {
   if (strict) {
    throw new Exception("Unknown prompt scope");
   }
   return out;
  }
  if (!r.optBoolean("enabled") || "global".equals(scope)) {
   return out;
  }
  JSONArray models = r.optJSONArray("models");
  JSONArray families = r.optJSONArray("families");
  if ((models == null || models.length() == 0) && (families == null || families.length() == 0)) {
   if (strict) {
    throw new Exception("Select at least one model family before enabling this prompt");
   }
   return out;
  }
  Map<String, TargetKey> dedup = new LinkedHashMap<>();
  if (families != null) {
   for (int j = 0; j < families.length(); j++) {
    String family = families.optString(j, "").trim();
    if (family.isEmpty() || family.length() > 160) {
     if (strict) {
      throw new Exception("Invalid model family");
     }
     continue;
    }
    if (isOrchestrator(family)) {
     if (strict) {
      throw new Exception("Orchestrator models cannot be used as prompt conditions");
     }
     continue;
    }
    String fid = resolveFamilyId(family);
    if (!fid.startsWith("unknown:")) {
     String key = "family:" + fid;
     if (!dedup.containsKey(key)) {
      dedup.put(key, new TargetKey(key, familyDisplayName(fid), fid, false));
     }
    } else {
     String rawFam = family.startsWith("unknown:") ? family.substring("unknown:".length()) : family;
     String key = "family:" + rawFam.toLowerCase(Locale.ROOT);
     if (!dedup.containsKey(key)) {
      dedup.put(key, new TargetKey(key, rawFam, fid, false));
     }
    }
   }
  }
  if (models != null) {
   for (int j = 0; j < models.length(); j++) {
    String id = models.optString(j, "").trim();
    if (id.isEmpty()) {
     if (strict) {
      throw new Exception("Empty model ID");
     }
     continue;
    }
    if (isOrchestrator(id)) {
     if (strict) {
      throw new Exception("Orchestrator models cannot be used as prompt conditions");
     }
     continue;
    }
    String fid = resolveFamilyId(id);
    if (!fid.startsWith("unknown:")) {
     String key = "family:" + fid;
     if (!dedup.containsKey(key)) {
      dedup.put(key, new TargetKey(key, familyDisplayName(fid), fid, false));
     }
    } else {
     // Unknown ID stays raw: never mapped to any known family!
     String key = "id:" + id;
     if (!dedup.containsKey(key)) {
      dedup.put(key, new TargetKey(key, id, fid, true));
     }
    }
   }
  }
  out.addAll(dedup.values());
  return out;
 }

 public static JSONArray findConflicts(JSONArray rows, JSONObject candidateRule) {
  JSONArray conflicts = new JSONArray();
  if (rows == null || candidateRule == null) {
   return conflicts;
  }
  List<TargetKey> candidateKeys;
  try {
   candidateKeys = extractRuleTargetKeys(candidateRule, false);
  } catch (Exception ignored) {
   return conflicts;
  }
  if (candidateKeys.isEmpty()) {
   return conflicts;
  }
  Map<String, TargetKey> candidateMap = new LinkedHashMap<>();
  for (TargetKey tk : candidateKeys) {
   candidateMap.put(tk.key, tk);
  }
  String candidateId = candidateRule.optString("id", "");
  Set<String> emitted = new HashSet<>();
  for (int i = 0; i < rows.length(); i++) {
   JSONObject row = rows.optJSONObject(i);
   if (row == null) {
    continue;
   }
   String rowId = row.optString("id", "");
   if (!candidateId.isEmpty() && candidateId.equals(rowId)) {
    continue;
   }
   List<TargetKey> rowKeys;
   try {
    rowKeys = extractRuleTargetKeys(row, false);
   } catch (Exception ignored) {
    continue;
   }
   for (TargetKey rk : rowKeys) {
    TargetKey matched = candidateMap.get(rk.key);
    if (matched != null) {
     String dedupKey = rowId + "|" + matched.familyId;
     if (emitted.add(dedupKey)) {
      try {
       conflicts.put(new JSONObject()
           .put("family", matched.family)
           .put("familyId", matched.familyId)
           .put("conflictingProfileId", rowId)
           .put("conflictingProfileName", row.optString("name", "")));
      } catch (Exception ignored) {
      }
     }
    }
   }
  }
  return conflicts;
 }

 private static JSONObject buildConflictResponse(JSONArray conflicts) throws Exception {
  JSONObject first = conflicts.getJSONObject(0);
  String fam = first.optString("family", "");
  String prevName = first.optString("conflictingProfileName", "");
  String prefix = fam.startsWith("MODEL_") ? "Model " : "Model family ";
  String msg = prefix + fam + " already enabled by " + prevName + "; disable it first";
  return new JSONObject()
      .put("ok", false)
      .put("code", "CONFLICT_MODEL_FAMILY")
      .put("error", msg)
      .put("conflicts", conflicts);
 }

 private static void validateRules(JSONArray rows) throws Exception {
  HashMap<String, String> used = new HashMap<>();
  for (int i = 0; i < rows.length(); i++) {
   JSONObject r = rows.getJSONObject(i);
   List<TargetKey> keys = extractRuleTargetKeys(r, true);
   if (keys.isEmpty()) {
    continue;
   }
   String name = r.optString("name", "");
   for (TargetKey tk : keys) {
    String previous = used.put(tk.key, name);
    if (previous != null) {
     String prefix = tk.isRawId ? "Model " : "Model family ";
     throw new Exception(prefix + tk.family + " already enabled by " + previous + "; disable it first");
    }
   }
  }
 }

 private static void writeAtomicJson(File target, JSONObject o) throws IOException {
  if (!com.agy.util.AtomicFileWriter.writeBytes(target, o.toString().getBytes(StandardCharsets.UTF_8))) {
   throw new IOException("Cannot atomically save " + target.getName() + "; original retained");
  }
 }

 private static void save(Context c, JSONObject o) throws Exception {
  File f = new File(c.getFilesDir(), PROMPTS_FILE);
  writeAtomicJson(f, o);
 }

 private static JSONObject snapshotOf(JSONObject r) throws Exception {
  String content = r.optString("content", "");
  return new JSONObject()
      .put("id", r.optString("id", ""))
      .put("name", r.optString("name", ""))
      .put("content", content)
      .put("enabled", r.optBoolean("enabled"))
      .put("scope", r.optString("scope", "model"))
      .put("models", cloneStringArray(r.optJSONArray("models")))
      .put("families", cloneStringArray(r.optJSONArray("families")));
 }

 private static JSONArray cloneStringArray(JSONArray arr) {
  JSONArray copy = new JSONArray();
  if (arr != null) {
   for (int i = 0; i < arr.length(); i++) {
    copy.put(arr.optString(i, ""));
   }
  }
  return copy;
 }

 private static JSONArray cloneRows(JSONArray rows) throws Exception {
  JSONArray out = new JSONArray();
  if (rows != null) {
   for (int i = 0; i < rows.length(); i++) {
    JSONObject row = rows.optJSONObject(i);
    if (row != null) {
     out.put(new JSONObject(row.toString()));
    }
   }
  }
  return out;
 }

 private static boolean snapshotsEqual(JSONObject a, JSONObject b) {
  if (a == null || b == null) {
   return false;
  }
  return a.optString("id", "").equals(b.optString("id", ""))
      && a.optString("name", "").equals(b.optString("name", ""))
      && a.optString("content", "").equals(b.optString("content", ""))
      && a.optBoolean("enabled") == b.optBoolean("enabled")
      && a.optString("scope", "model").equals(b.optString("scope", "model"))
      && cloneStringArray(a.optJSONArray("models")).toString()
          .equals(cloneStringArray(b.optJSONArray("models")).toString())
      && cloneStringArray(a.optJSONArray("families")).toString()
          .equals(cloneStringArray(b.optJSONArray("families")).toString());
 }

 private static final class HistoryLoadResult {
  final JSONObject history;
  final boolean recovered;

  HistoryLoadResult(JSONObject history, boolean recovered) {
   this.history = history;
   this.recovered = recovered;
  }
 }

 private static void quarantineCorruptHistoryLocked(File f, Exception cause) throws IOException {
  File dir = f.getParentFile();
  long ts = System.currentTimeMillis();
  File corrupt = new File(dir, HISTORY_FILE + ".corrupt." + ts);
  if (corrupt.exists()) {
   corrupt = new File(dir, HISTORY_FILE + ".corrupt." + ts + "." + UUID.randomUUID().toString());
  }
  boolean quarantined = f.renameTo(corrupt);
  if (!quarantined && f.exists()) {
   try {
    byte[] rawBytes = com.agy.util.IoUtil.readFileBytes(f);
    if (com.agy.util.AtomicFileWriter.writeBytes(corrupt, rawBytes)
        && java.util.Arrays.equals(rawBytes, com.agy.util.IoUtil.readFileBytes(corrupt))) {
     quarantined = f.delete() || !f.exists();
    }
   } catch (Exception ignored) {
   }
  }
  if (!quarantined) {
   throw new IOException("Cannot preserve corrupt prompt history; original retained", cause);
  }
  Log.w("PromptManager", "Quarantined corrupt " + HISTORY_FILE + " to " + corrupt.getName()
      + " (quarantined=" + quarantined + "): " + cause.getMessage(), cause);
 }

 private static HistoryLoadResult loadHistoryWithStatusLocked(Context c) throws Exception {
  File f = new File(c.getFilesDir(), HISTORY_FILE);
  if (!f.isFile()) {
   return new HistoryLoadResult(
       new JSONObject().put("schemaVersion", 1).put("profiles", new JSONObject()),
       false);
  }
  try {
   JSONObject h = new JSONObject(read(f));
   if (h.optJSONObject("profiles") == null) {
    throw new JSONException("History root missing object 'profiles'");
   }
   if (h.optInt("schemaVersion", 0) < 1) {
    h.put("schemaVersion", 1);
   }
   return new HistoryLoadResult(h, false);
  } catch (Exception e) {
   quarantineCorruptHistoryLocked(f, e);
   return new HistoryLoadResult(
       new JSONObject().put("schemaVersion", 1).put("profiles", new JSONObject()),
       true);
  }
 }

 private static JSONObject loadHistoryLocked(Context c) throws Exception {
  return loadHistoryWithStatusLocked(c).history;
 }

 private static void saveHistoryLocked(Context c, JSONObject history) throws Exception {
  File f = new File(c.getFilesDir(), HISTORY_FILE);
  writeAtomicJson(f, history);
 }

 private static boolean appendHistoryEntry(JSONObject history, JSONObject profileRow, String reason, boolean skipIfMatchesLatest) throws Exception {
  if (profileRow == null) {
   return false;
  }
  String profileId = profileRow.optString("id", "").trim();
  if (profileId.isEmpty()) {
   return false;
  }
  JSONObject snap = snapshotOf(profileRow);
  JSONObject profilesMap = history.optJSONObject("profiles");
  if (profilesMap == null) {
   profilesMap = new JSONObject();
   history.put("profiles", profilesMap);
  }
  JSONArray existingList = profilesMap.optJSONArray(profileId);
  if (skipIfMatchesLatest && existingList != null && existingList.length() > 0) {
   JSONObject latest = existingList.optJSONObject(0);
   if (latest != null && snapshotsEqual(snap, latest.optJSONObject("snapshot"))) {
    return false;
   }
  }
  String content = snap.optString("content", "");
  JSONObject entry = new JSONObject()
      .put("versionId", UUID.randomUUID().toString())
      .put("profileId", profileId)
      .put("savedAtMs", System.currentTimeMillis())
      .put("reason", reason)
      .put("bytes", content.getBytes(StandardCharsets.UTF_8).length)
      .put("snapshot", snap);
  JSONArray nextList = new JSONArray();
  nextList.put(entry);
  if (existingList != null) {
   for (int i = 0; i < existingList.length() && nextList.length() < MAX_HISTORY_PER_PROFILE; i++) {
    JSONObject old = existingList.optJSONObject(i);
    if (old != null) {
     nextList.put(old);
    }
   }
  }
  profilesMap.put(profileId, nextList);
  return true;
 }

 private static Set<String> toStringSet(JSONArray arr) {
  Set<String> set = new LinkedHashSet<>();
  if (arr != null) {
   for (int i = 0; i < arr.length(); i++) {
    String s = arr.optString(i, "").trim();
    if (!s.isEmpty()) {
     set.add(s);
    }
   }
  }
  return set;
 }

 private static boolean applyConflictResolution(JSONArray rows, JSONArray conflicts, JSONArray disableConflictIds) {
  if (conflicts == null || conflicts.length() == 0) {
   return true;
  }
  if (disableConflictIds == null) {
   return false;
  }
  Set<String> requestedDisable = toStringSet(disableConflictIds);
  Set<String> requiredConflictIds = new HashSet<>();
  for (int i = 0; i < conflicts.length(); i++) {
   JSONObject cf = conflicts.optJSONObject(i);
   if (cf != null) {
    String cid = cf.optString("conflictingProfileId", "");
    if (!cid.isEmpty()) {
     requiredConflictIds.add(cid);
    }
   }
  }
  if (requiredConflictIds.isEmpty() || !requestedDisable.containsAll(requiredConflictIds)) {
   return false;
  }
  for (int i = 0; i < rows.length(); i++) {
   JSONObject row = rows.optJSONObject(i);
   if (row != null && requiredConflictIds.contains(row.optString("id", ""))) {
    try {
     row.put("enabled", false);
    } catch (Exception ignored) {
    }
   }
  }
  return true;
 }

 private static void error(Activity a, Exception e) {
  new AlertDialog.Builder(a).setMessage(e.toString()).setPositiveButton("OK", null).show();
 }

 public static final String PROTECTED_IDENTITY_DESC = "Always included: antigravity_identity, USER_REQUEST priority, autonomous-mode condition, EPHEMERAL_MESSAGE system origin, slash-command capability boundaries. Custom prompts cannot remove this block.";

 private static JSONArray buildCompatModelCatalogArray() throws Exception {
  JSONArray src = new JSONArray(MODEL_CATALOG);
  JSONArray out = new JSONArray();
  for (int i = 0; i < src.length(); i++) {
   JSONObject m = src.getJSONObject(i);
   out.put(new JSONObject()
       .put("id", m.getString("id"))
       .put("label", m.getString("label")));
  }
  return out;
 }

 private static JSONObject buildStateJson(JSONObject o) throws Exception {
  JSONArray rows = o.optJSONArray("profiles");
  JSONArray out = new JSONArray();
  if (rows != null) {
   for (int i = 0; i < rows.length(); i++) {
    JSONObject r = rows.optJSONObject(i);
    if (r == null) {
     continue;
    }
    String content = r.optString("content", "");
    JSONObject item = new JSONObject();
    item.put("id", r.optString("id", ""));
    item.put("name", r.optString("name", ""));
    item.put("content", content);
    item.put("enabled", r.optBoolean("enabled"));
    item.put("scope", r.optString("scope", "model"));
    item.put("models", r.optJSONArray("models") == null ? new JSONArray() : r.getJSONArray("models"));
    item.put("families", r.optJSONArray("families") == null ? new JSONArray() : r.getJSONArray("families"));
    item.put("bytes", content.getBytes(StandardCharsets.UTF_8).length);
    out.put(item);
   }
  }
  return new JSONObject()
      .put("ok", true)
      .put("schemaVersion", 3)
      .put("modelCatalog", buildCompatModelCatalogArray())
      .put("active", o.optString("active", "default"))
      .put("profiles", out)
      .put("protectedIdentity", PROTECTED_IDENTITY_DESC);
 }

 public static String getModelCatalogJson() {
  try {
   return new JSONObject()
       .put("ok", true)
       .put("modelCatalog", new JSONArray(MODEL_CATALOG))
       .toString();
  } catch (Exception e) {
   return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
  }
 }

 public static String getStateJson(Context c) {
  try {
   synchronized (LOCK) {
    return buildStateJson(load(c)).toString();
   }
  } catch (Exception e) {
   return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
  }
 }

 public static String saveProfileJson(Context c, String payloadJson) {
  try {
   JSONObject req = new JSONObject(payloadJson == null ? "{}" : payloadJson);
   String id = req.optString("id", "").trim();
   String name = req.optString("name", "").trim();
   String content = req.optString("content", "");
   if (name.isEmpty() || name.length() > MAX_NAME_CHARS) {
    return "{\"ok\":false,\"error\":\"Name required (max 100 chars)\"}";
   }
   int contentBytes = content.getBytes(StandardCharsets.UTF_8).length;
   if (contentBytes > MAX_PROMPT_BYTES) {
    return "{\"ok\":false,\"error\":\"Prompt max 256 KiB\"}";
   }
   synchronized (LOCK) {
    JSONObject state = load(c);
    JSONArray rows = state.optJSONArray("profiles");
    if (rows == null) {
     rows = new JSONArray();
    }
    String key = id.isEmpty() ? UUID.randomUUID().toString() : id;
    JSONObject existing = null;
    for (int i = 0; i < rows.length(); i++) {
     JSONObject row = rows.optJSONObject(i);
     if (row != null && key.equals(row.optString("id"))) {
      existing = row;
     }
    }
    JSONObject rule = new JSONObject()
        .put("id", key)
        .put("name", name)
        .put("content", content)
        .put("enabled", req.has("enabled") ? req.getBoolean("enabled") : existing != null && existing.optBoolean("enabled"))
        .put("scope", req.optString("scope", existing == null ? "model" : existing.optString("scope", "model")))
        .put("models", req.has("models") ? cloneStringArray(req.getJSONArray("models")) : existing == null ? new JSONArray() : cloneStringArray(existing.optJSONArray("models")))
        .put("families", req.has("families") ? cloneStringArray(req.getJSONArray("families")) : existing == null ? new JSONArray() : cloneStringArray(existing.optJSONArray("families")));

    // Validate single rule shape, scope, non-empty condition, and Orchestrator exclusion before conflict checks.
    extractRuleTargetKeys(rule, true);

    JSONArray next = cloneRows(rows);
    JSONArray conflicts = findConflicts(next, rule);
    if (conflicts.length() > 0) {
     JSONArray disableIds = (req.has("disableConflictIds") && !req.isNull("disableConflictIds"))
         ? req.optJSONArray("disableConflictIds")
         : null;
     if (!applyConflictResolution(next, conflicts, disableIds)) {
      return buildConflictResponse(conflicts).toString();
     }
    }

    JSONArray finalRows = new JSONArray();
    boolean replaced = false;
    for (int i = 0; i < next.length(); i++) {
     JSONObject row = next.optJSONObject(i);
     if (row != null && key.equals(row.optString("id"))) {
      finalRows.put(rule);
      replaced = true;
     } else if (row != null) {
      finalRows.put(row);
     }
    }
    if (!replaced) {
     finalRows.put(rule);
    }

    validateRules(finalRows);

    JSONObject history = loadHistoryLocked(c);
    boolean historyDirty = false;
    if (existing != null) {
     historyDirty |= appendHistoryEntry(history, existing, "pre_save", true);
    }
    historyDirty |= appendHistoryEntry(history, rule, "save", existing != null);
    if (historyDirty) {
     saveHistoryLocked(c, history);
    }

    state.put("profiles", finalRows);
    save(c, state);
    JSONObject res = buildStateJson(state);
    res.put("id", key);
    return res.toString();
   }
  } catch (Exception e) {
   return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
  }
 }

 public static String deleteProfileJson(Context c, String payloadJson) {
  try {
   JSONObject req = new JSONObject(payloadJson == null ? "{}" : payloadJson);
   String id = req.optString("id", "").trim();
   if (id.isEmpty() || "default".equals(id)) {
    return "{\"ok\":false,\"error\":\"Cannot delete built-in prompt\"}";
   }
   boolean wasActive;
   JSONObject res;
   synchronized (LOCK) {
    JSONObject state = load(c);
    JSONArray old = state.optJSONArray("profiles");
    JSONArray next = new JSONArray();
    if (old != null) {
     for (int i = 0; i < old.length(); i++) {
      JSONObject row = old.optJSONObject(i);
      if (row != null && !id.equals(row.optString("id"))) {
       next.put(row);
      }
     }
    }
    state.put("profiles", next);
    wasActive = id.equals(state.optString("active", "default"));
    if (wasActive) {
     state.put("active", "default");
    }
    save(c, state);
    res = buildStateJson(state);
   }
   boolean restarted = false;
   res.put("wasActive", wasActive);
   res.put("restarted", restarted);
   return res.toString();
  } catch (Exception e) {
   return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
  }
 }

 public static String applyProfileJson(Context c, String payloadJson) {
  try {
   synchronized (LOCK) {
    JSONObject req = new JSONObject(payloadJson == null ? "{}" : payloadJson);
    String targetId = req.getString("id");
    JSONObject state = load(c);
    JSONArray rows = cloneRows(state.getJSONArray("profiles"));
    JSONObject target = null;
    for (int i = 0; i < rows.length(); i++) {
     JSONObject r = rows.getJSONObject(i);
     if (targetId.equals(r.getString("id"))) {
      r.put("enabled", req.optBoolean("enabled", !r.optBoolean("enabled")));
      target = r;
      break;
     }
    }
    if (target == null) {
     throw new Exception("Prompt profile not found");
    }
    extractRuleTargetKeys(target, true);
    JSONArray conflicts = findConflicts(rows, target);
    if (conflicts.length() > 0) {
     JSONArray disableIds = (req.has("disableConflictIds") && !req.isNull("disableConflictIds"))
         ? req.optJSONArray("disableConflictIds")
         : null;
     if (!applyConflictResolution(rows, conflicts, disableIds)) {
      return buildConflictResponse(conflicts).toString();
     }
    }
    validateRules(rows);
    state.put("profiles", rows);
    save(c, state);
    return buildStateJson(state).toString();
   }
  } catch (Exception e) {
   return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
  }
 }

 public static String getHistoryJson(Context c, String payloadJson) {
  try {
   JSONObject req = (payloadJson == null || payloadJson.trim().isEmpty())
       ? new JSONObject()
       : new JSONObject(payloadJson);
   String profileId = req.optString("profileId", req.optString("id", "")).trim();
   synchronized (LOCK) {
    HistoryLoadResult loadRes = loadHistoryWithStatusLocked(c);
    JSONObject history = loadRes.history;
    JSONObject profilesMap = history.optJSONObject("profiles");
    if (profilesMap == null) {
     profilesMap = new JSONObject();
    }
    if (!profileId.isEmpty()) {
     JSONArray list = profilesMap.optJSONArray(profileId);
     if (list == null) {
      list = new JSONArray();
     }
     JSONObject resp = new JSONObject()
         .put("ok", true)
         .put("schemaVersion", 1)
         .put("profileId", profileId)
         .put("versions", list);
     if (loadRes.recovered) {
      resp.put("historyRecovered", true);
     }
     return resp.toString();
    }
    JSONArray all = new JSONArray();
    Iterator<String> keys = profilesMap.keys();
    while (keys.hasNext()) {
     String k = keys.next();
     JSONArray list = profilesMap.optJSONArray(k);
     if (list != null) {
      for (int i = 0; i < list.length(); i++) {
       JSONObject item = list.optJSONObject(i);
       if (item != null) {
        all.put(item);
       }
      }
     }
    }
    JSONObject resp = new JSONObject()
        .put("ok", true)
        .put("schemaVersion", 1)
        .put("profiles", profilesMap)
        .put("versions", all);
    if (loadRes.recovered) {
     resp.put("historyRecovered", true);
    }
    return resp.toString();
   }
  } catch (Exception e) {
   return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
  }
 }

 public static String restoreVersionJson(Context c, String payloadJson) {
  try {
   JSONObject req = new JSONObject(payloadJson == null ? "{}" : payloadJson);
   String profileId = req.optString("profileId", req.optString("id", "")).trim();
   String versionId = req.optString("versionId", "").trim();
   boolean restoreDisabled = req.optBoolean("restoreDisabled", false);
   if (versionId.isEmpty()) {
    return "{\"ok\":false,\"error\":\"versionId is required\"}";
   }
   synchronized (LOCK) {
    HistoryLoadResult loadRes = loadHistoryWithStatusLocked(c);
    JSONObject history = loadRes.history;
    JSONObject profilesMap = history.optJSONObject("profiles");
    JSONObject matchedEntry = null;
    if (profilesMap != null) {
     if (!profileId.isEmpty()) {
      JSONArray list = profilesMap.optJSONArray(profileId);
      if (list != null) {
       for (int i = 0; i < list.length(); i++) {
        JSONObject item = list.optJSONObject(i);
        if (item != null && versionId.equals(item.optString("versionId", ""))) {
         matchedEntry = item;
         break;
        }
       }
      }
     } else {
      Iterator<String> keys = profilesMap.keys();
      while (keys.hasNext() && matchedEntry == null) {
       String k = keys.next();
       JSONArray list = profilesMap.optJSONArray(k);
       if (list != null) {
        for (int i = 0; i < list.length(); i++) {
         JSONObject item = list.optJSONObject(i);
         if (item != null && versionId.equals(item.optString("versionId", ""))) {
          matchedEntry = item;
          profileId = k;
          break;
         }
        }
       }
      }
     }
    }
    if (matchedEntry == null || matchedEntry.optJSONObject("snapshot") == null) {
     JSONObject err = new JSONObject().put("ok", false).put("error", "Version not found");
     if (loadRes.recovered) {
      err.put("historyRecovered", true);
     }
     return err.toString();
    }
    JSONObject snap = matchedEntry.optJSONObject("snapshot");
    String targetId = snap.optString("id", profileId).trim();
    if (targetId.isEmpty()) {
     targetId = profileId;
    }
    String name = snap.optString("name", "").trim();
    String content = snap.optString("content", "");
    if (name.isEmpty() || name.length() > MAX_NAME_CHARS) {
     return "{\"ok\":false,\"error\":\"Name required (max 100 chars)\"}";
    }
    if (content.getBytes(StandardCharsets.UTF_8).length > MAX_PROMPT_BYTES) {
     return "{\"ok\":false,\"error\":\"Prompt max 256 KiB\"}";
    }
    JSONObject restored = new JSONObject()
        .put("id", targetId)
        .put("name", name)
        .put("content", content)
        .put("enabled", restoreDisabled ? false : snap.optBoolean("enabled"))
        .put("scope", snap.optString("scope", "model"))
        .put("models", cloneStringArray(snap.optJSONArray("models")))
        .put("families", cloneStringArray(snap.optJSONArray("families")));

    extractRuleTargetKeys(restored, true);

    JSONObject state = load(c);
    JSONArray existingRows = state.optJSONArray("profiles");
    if (existingRows == null) {
     existingRows = new JSONArray();
    }
    JSONObject existing = null;
    for (int i = 0; i < existingRows.length(); i++) {
     JSONObject row = existingRows.optJSONObject(i);
     if (row != null && targetId.equals(row.optString("id"))) {
      existing = row;
      break;
     }
    }
    JSONArray next = cloneRows(existingRows);
    JSONArray conflicts = findConflicts(next, restored);
    if (conflicts.length() > 0) {
     JSONArray disableIds = (req.has("disableConflictIds") && !req.isNull("disableConflictIds"))
         ? req.optJSONArray("disableConflictIds")
         : null;
     if (!applyConflictResolution(next, conflicts, disableIds)) {
      return buildConflictResponse(conflicts).toString();
     }
    }

    JSONArray finalRows = new JSONArray();
    boolean replaced = false;
    for (int i = 0; i < next.length(); i++) {
     JSONObject row = next.optJSONObject(i);
     if (row != null && targetId.equals(row.optString("id"))) {
      finalRows.put(restored);
      replaced = true;
     } else if (row != null) {
      finalRows.put(row);
     }
    }
    if (!replaced) {
     finalRows.put(restored);
    }

    validateRules(finalRows);

    boolean historyDirty = false;
    if (existing != null) {
     historyDirty |= appendHistoryEntry(history, existing, "pre_restore", true);
    }
    historyDirty |= appendHistoryEntry(history, restored, "restore", existing != null);
    if (historyDirty) {
     saveHistoryLocked(c, history);
    }

    state.put("profiles", finalRows);
    save(c, state);

    JSONObject res = buildStateJson(state);
    res.put("id", targetId);
    res.put("restoredVersionId", versionId);
    return res.toString();
   }
  } catch (Exception e) {
   return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
  }
 }

 private static final class ImportAnalysis {
  JSONObject resultJson;
  JSONArray simulatedProfiles;
  JSONArray conflicts;
  int errorCount;
  int duplicateIdCount;
  boolean fatal;
  String fatalCode;
  String fatalError;
 }

 private static JSONObject extractImportSource(JSONObject req) throws Exception {
  if (req.has("rawJson") && !req.isNull("rawJson")) {
   Object raw = req.opt("rawJson");
   if (!(raw instanceof String)) {
    throw new JSONException("rawJson must be a JSON string");
   }
   return new JSONObject((String) raw);
  }
  if (req.has("data") && !req.isNull("data")) {
   Object data = req.opt("data");
   if (data instanceof String) {
    return new JSONObject((String) data);
   }
   if (data instanceof JSONObject) {
    return (JSONObject) data;
   }
   throw new JSONException("data must be a JSON object or string");
  }
  return req;
 }

 private static ImportAnalysis analyzeImportLocked(Context c, JSONObject req) throws Exception {
  ImportAnalysis analysis = new ImportAnalysis();
  JSONObject source;
  try {
   source = extractImportSource(req);
  } catch (Exception e) {
   analysis.fatal = true;
   analysis.fatalCode = "INVALID_JSON";
   analysis.fatalError = "Invalid import JSON: " + e.getMessage();
   return analysis;
  }

  if (!source.has("schemaVersion")) {
   analysis.fatal = true;
   analysis.fatalCode = "UNSUPPORTED_SCHEMA";
   analysis.fatalError = "Missing schemaVersion (supported: 2 or 3)";
   return analysis;
  }
  Object svRaw = source.opt("schemaVersion");
  int schemaVersion = -1;
  if (svRaw instanceof Integer || svRaw instanceof Long || svRaw instanceof Short || svRaw instanceof Byte) {
   long lv = ((Number) svRaw).longValue();
   if (lv == 2L || lv == 3L) {
    schemaVersion = (int) lv;
   }
  } else if (svRaw instanceof Double || svRaw instanceof Float) {
   double dv = ((Number) svRaw).doubleValue();
   if (Double.isFinite(dv) && dv == Math.rint(dv) && (dv == 2.0d || dv == 3.0d)) {
    schemaVersion = (int) dv;
   }
  }
  if (schemaVersion != 2 && schemaVersion != 3) {
   analysis.fatal = true;
   analysis.fatalCode = "UNSUPPORTED_SCHEMA";
   analysis.fatalError = "Unsupported schemaVersion: " + svRaw + " (supported: 2 or 3)";
   return analysis;
  }

  JSONArray rawProfiles = source.optJSONArray("profiles");
  if (rawProfiles == null) {
   analysis.fatal = true;
   analysis.fatalCode = "INVALID_SCHEMA";
   analysis.fatalError = "Missing profiles array";
   return analysis;
  }

  String mode = req.optString("mode", "merge").trim();
  if (!"merge".equals(mode) && !"replace".equals(mode)) {
   analysis.fatal = true;
   analysis.fatalCode = "INVALID_MODE";
   analysis.fatalError = "Unsupported import mode: " + mode;
   return analysis;
  }

  Set<String> skipIds = toStringSet(req.optJSONArray("skipIds"));
  JSONObject renameMap = req.optJSONObject("renameMap");
  boolean importDisabled = req.optBoolean("importDisabled", false);

  JSONObject currentState = loadReadOnly(c);
  JSONArray existingRows = currentState.optJSONArray("profiles");
  if (existingRows == null) {
   existingRows = new JSONArray();
  }
  Map<String, JSONObject> existingById = new LinkedHashMap<>();
  Map<String, JSONObject> existingByNameLower = new LinkedHashMap<>();
  for (int i = 0; i < existingRows.length(); i++) {
   JSONObject er = existingRows.optJSONObject(i);
   if (er == null) {
    continue;
   }
   String eid = er.optString("id", "").trim();
   if (!eid.isEmpty()) {
    existingById.put(eid, er);
   }
   String ename = er.optString("name", "").trim().toLowerCase(Locale.ROOT);
   if (!ename.isEmpty() && !existingByNameLower.containsKey(ename)) {
    existingByNameLower.put(ename, er);
   }
  }

  // First pass: count duplicate IDs and duplicate names inside payload
  Map<String, Integer> payloadIdCounts = new HashMap<>();
  Map<String, List<String>> payloadNamesToIds = new HashMap<>();
  for (int i = 0; i < rawProfiles.length(); i++) {
   JSONObject item = rawProfiles.optJSONObject(i);
   if (item == null) {
    continue;
   }
   String iid = item.optString("id", "").trim();
   if (!iid.isEmpty()) {
    payloadIdCounts.put(iid, Integer.valueOf(payloadIdCounts.getOrDefault(iid, 0) + 1));
   }
   String iname = item.optString("name", "").trim();
   if (renameMap != null && !iid.isEmpty() && renameMap.has(iid)) {
    iname = renameMap.optString(iid, iname).trim();
   }
   String nameLower = iname.toLowerCase(Locale.ROOT);
   if (!nameLower.isEmpty()) {
    List<String> idsForName = payloadNamesToIds.get(nameLower);
    if (idsForName == null) {
     idsForName = new ArrayList<>();
     payloadNamesToIds.put(nameLower, idsForName);
    }
    idsForName.add(iid.isEmpty() ? ("#" + i) : iid);
   }
  }

  JSONArray duplicateIdsArr = new JSONArray();
  Set<String> duplicateIdSet = new HashSet<>();
  for (Map.Entry<String, Integer> e : payloadIdCounts.entrySet()) {
   if (e.getValue().intValue() > 1) {
    duplicateIdSet.add(e.getKey());
    duplicateIdsArr.put(e.getKey());
   }
  }

  JSONArray itemsReport = new JSONArray();
  JSONArray nameCollisionsArr = new JSONArray();
  JSONArray unknownConditionsArr = new JSONArray();
  JSONArray topErrors = new JSONArray();

  List<JSONObject> normalizedImports = new ArrayList<>();
  int createCount = 0;
  int updateCount = 0;
  int skipCount = 0;
  int errorCount = 0;
  int warningCount = 0;
  int unknownModelCount = 0;

  for (int i = 0; i < rawProfiles.length(); i++) {
   JSONObject raw = rawProfiles.optJSONObject(i);
   JSONArray itemErrors = new JSONArray();
   JSONArray itemWarnings = new JSONArray();
   JSONArray unknownModels = new JSONArray();
   JSONArray unknownFamilies = new JSONArray();

   if (raw == null) {
    errorCount++;
    itemErrors.put("INVALID_PROFILE: Profile entry at index " + i + " is not an object");
    topErrors.put("Profile entry at index " + i + " is not an object");
    itemsReport.put(new JSONObject()
        .put("index", i)
        .put("id", "")
        .put("name", "")
        .put("action", "error")
        .put("errors", itemErrors)
        .put("warnings", itemWarnings)
        .put("unknownModels", unknownModels)
        .put("unknownFamilies", unknownFamilies)
        .put("needsManualReselection", false));
    continue;
   }

   String pid = raw.optString("id", "").trim();
   String name = raw.optString("name", "").trim();
   if (renameMap != null && !pid.isEmpty() && renameMap.has(pid)) {
    name = renameMap.optString(pid, name).trim();
   }
   String content = raw.optString("content", "");
   int contentBytes = content.getBytes(StandardCharsets.UTF_8).length;
   boolean enabled = importDisabled ? false : raw.optBoolean("enabled", false);
   String scope = raw.optString("scope", "model");
   JSONArray models = cloneStringArray(raw.optJSONArray("models"));
   JSONArray families = cloneStringArray(raw.optJSONArray("families"));

   // Schema v2 import: derive known catalog families while preserving unknown models raw.
   if (schemaVersion == 2 && (raw.optJSONArray("families") == null || families.length() == 0)) {
    Set<String> seenKnownFams = new HashSet<>();
    for (int m = 0; m < models.length(); m++) {
     String mid = models.optString(m, "").trim();
     String fid = resolveFamilyId(mid);
     if (!fid.isEmpty() && !fid.startsWith("unknown:") && !isOrchestrator(mid)) {
      String famDisplay = familyDisplayName(fid);
      if (seenKnownFams.add(famDisplay.toLowerCase(Locale.ROOT))) {
       families.put(famDisplay);
      }
     }
    }
   }

   boolean skipped = !pid.isEmpty() && skipIds.contains(pid);
   String action = skipped ? "skip" : (existingById.containsKey(pid) && "merge".equals(mode) ? "update" : "create");

   if (skipped) {
    skipCount++;
   } else {
    if ("update".equals(action)) {
     updateCount++;
    } else {
     createCount++;
    }
   }

   if (!pid.isEmpty() && duplicateIdSet.contains(pid)) {
    itemErrors.put("DUPLICATE_ID: Duplicate profile id '" + pid + "' in import payload");
    topErrors.put("Duplicate profile id '" + pid + "' in import payload");
   }
   if (name.isEmpty() || name.length() > MAX_NAME_CHARS) {
    itemErrors.put("INVALID_NAME: Name required (1.." + MAX_NAME_CHARS + " chars)");
    topErrors.put("Profile '" + pid + "' invalid name length");
   }
   if (contentBytes > MAX_PROMPT_BYTES) {
    itemErrors.put("CONTENT_TOO_LARGE: Content exceeds " + MAX_PROMPT_BYTES + " UTF-8 bytes (" + contentBytes + ")");
    topErrors.put("Profile '" + name + "' exceeds 256 KiB UTF-8 limit");
   }
   if (!"global".equals(scope) && !"model".equals(scope)) {
    itemErrors.put("INVALID_SCOPE: Unknown prompt scope '" + scope + "'");
    topErrors.put("Profile '" + name + "' has unknown scope '" + scope + "'");
   }

   if ("model".equals(scope)) {
    if (enabled && models.length() == 0 && families.length() == 0) {
     itemErrors.put("EMPTY_MODEL_CONDITION: Select at least one model family before enabling");
     topErrors.put("Enabled model prompt '" + name + "' has no models or families");
    }
    boolean hasOrchestrator = false;
    for (int m = 0; m < models.length(); m++) {
     String mid = models.optString(m, "").trim();
     if (mid.isEmpty()) {
      itemErrors.put("EMPTY_MODEL_ID: Empty model ID in models[]");
      continue;
     }
     if (isOrchestrator(mid)) {
      hasOrchestrator = true;
     } else {
      String fid = resolveFamilyId(mid);
      if (fid.startsWith("unknown:")) {
       unknownModels.put(mid);
      }
     }
    }
    for (int f = 0; f < families.length(); f++) {
     String fam = families.optString(f, "").trim();
     if (fam.isEmpty() || fam.length() > 160) {
      itemErrors.put("INVALID_FAMILY: Invalid model family entry");
      continue;
     }
     if (isOrchestrator(fam)) {
      hasOrchestrator = true;
     } else {
      String fid = resolveFamilyId(fam);
      if (fid.startsWith("unknown:")) {
       unknownFamilies.put(fam);
      }
     }
    }
    if (hasOrchestrator && enabled) {
     itemErrors.put("ORCHESTRATOR_EXCLUDED: Orchestrator models cannot be enabled as prompt conditions");
     topErrors.put("Profile '" + name + "' targets excluded Orchestrator model");
    } else if (hasOrchestrator) {
     itemWarnings.put("ORCHESTRATOR_CONDITION: Orchestrator conditions cannot be enabled");
    }
   }

   boolean needsManualReselection = unknownModels.length() > 0 || unknownFamilies.length() > 0;
   if (needsManualReselection) {
    unknownModelCount += unknownModels.length() + unknownFamilies.length();
    itemWarnings.put("UNKNOWN_MODEL_FAMILY: Unknown models/families preserved raw; manual re-selection recommended");
    unknownConditionsArr.put(new JSONObject()
        .put("profileId", pid)
        .put("profileName", name)
        .put("unknownModels", unknownModels)
        .put("unknownFamilies", unknownFamilies)
        .put("needsManualReselection", true));
   }

   // Name collision checks (with existing different ID, or within payload across distinct IDs)
   if (!skipped && !name.isEmpty()) {
    String nameLower = name.toLowerCase(Locale.ROOT);
    JSONObject existingSameName = existingByNameLower.get(nameLower);
    if ("merge".equals(mode) && existingSameName != null && !existingSameName.optString("id", "").equals(pid)) {
     itemWarnings.put("NAME_COLLISION: Name '" + name + "' collides with existing profile '" + existingSameName.optString("id", "") + "'");
     nameCollisionsArr.put(new JSONObject()
         .put("name", name)
         .put("importedId", pid)
         .put("existingId", existingSameName.optString("id", ""))
         .put("reason", "existing_profile"));
    }
    List<String> payloadIds = payloadNamesToIds.get(nameLower);
    if (payloadIds != null && payloadIds.size() > 1) {
     itemWarnings.put("NAME_COLLISION: Name '" + name + "' appears multiple times in import payload");
     nameCollisionsArr.put(new JSONObject()
         .put("name", name)
         .put("importedId", pid)
         .put("existingId", "")
         .put("reason", "duplicate_in_payload"));
    }
   }

   if (itemErrors.length() > 0) {
    errorCount += itemErrors.length();
   }
   if (itemWarnings.length() > 0) {
    warningCount += itemWarnings.length();
   }

   itemsReport.put(new JSONObject()
       .put("index", i)
       .put("id", pid)
       .put("name", name)
       .put("scope", scope)
       .put("enabled", enabled)
       .put("bytes", contentBytes)
       .put("action", action)
       .put("errors", itemErrors)
       .put("warnings", itemWarnings)
       .put("unknownModels", unknownModels)
       .put("unknownFamilies", unknownFamilies)
       .put("needsManualReselection", needsManualReselection));

   if (!skipped && itemErrors.length() == 0) {
    String finalId = pid.isEmpty() ? UUID.randomUUID().toString() : pid;
    normalizedImports.add(new JSONObject()
        .put("id", finalId)
        .put("name", name)
        .put("content", content)
        .put("enabled", enabled)
        .put("scope", scope)
        .put("models", models)
        .put("families", families));
   }
  }

  // Build simulated merged/replaced profile list for conflict detection
  JSONArray simulated = new JSONArray();
  Map<String, JSONObject> importedById = new LinkedHashMap<>();
  for (JSONObject imp : normalizedImports) {
   importedById.put(imp.optString("id", ""), imp);
  }
  if ("merge".equals(mode)) {
   for (int i = 0; i < existingRows.length(); i++) {
    JSONObject er = existingRows.optJSONObject(i);
    if (er == null) {
     continue;
    }
    String eid = er.optString("id", "");
    if (importedById.containsKey(eid)) {
     simulated.put(new JSONObject(importedById.get(eid).toString()));
    } else {
     simulated.put(new JSONObject(er.toString()));
    }
   }
   for (JSONObject imp : normalizedImports) {
    if (!existingById.containsKey(imp.optString("id", ""))) {
     simulated.put(new JSONObject(imp.toString()));
    }
   }
  } else {
   for (JSONObject imp : normalizedImports) {
    simulated.put(new JSONObject(imp.toString()));
   }
  }

  // Apply explicit disableConflictIds if supplied (e.g. during commit)
  JSONArray disableIds = (req.has("disableConflictIds") && !req.isNull("disableConflictIds"))
      ? req.optJSONArray("disableConflictIds")
      : null;

  JSONArray conflicts = collectAllConflicts(simulated);
  if (conflicts.length() > 0 && disableIds != null) {
   applyConflictResolution(simulated, conflicts, disableIds);
   conflicts = collectAllConflicts(simulated);
  }

  boolean canCommit = errorCount == 0 && duplicateIdsArr.length() == 0 && conflicts.length() == 0;
  JSONObject summary = new JSONObject()
      .put("total", rawProfiles.length())
      .put("createCount", createCount)
      .put("updateCount", updateCount)
      .put("skipCount", skipCount)
      .put("errorCount", errorCount)
      .put("warningCount", warningCount)
      .put("conflictCount", conflicts.length())
      .put("unknownModelCount", unknownModelCount)
      .put("duplicateIdCount", duplicateIdsArr.length())
      .put("nameCollisionCount", nameCollisionsArr.length());

  JSONObject res = new JSONObject()
      .put("ok", true)
      .put("valid", canCommit)
      .put("canCommit", canCommit)
      .put("schemaVersion", schemaVersion)
      .put("mode", mode)
      .put("summary", summary)
      .put("items", itemsReport)
      .put("duplicateIds", duplicateIdsArr)
      .put("nameCollisions", nameCollisionsArr)
      .put("unknownConditions", unknownConditionsArr)
      .put("conflicts", conflicts)
      .put("errors", topErrors);

  analysis.resultJson = res;
  analysis.simulatedProfiles = simulated;
  analysis.conflicts = conflicts;
  analysis.errorCount = errorCount;
  analysis.duplicateIdCount = duplicateIdsArr.length();
  return analysis;
 }

 private static JSONArray collectAllConflicts(JSONArray rows) {
  JSONArray allConflicts = new JSONArray();
  if (rows == null) {
   return allConflicts;
  }
  Set<String> seenPairs = new HashSet<>();
  for (int i = 0; i < rows.length(); i++) {
   JSONObject a = rows.optJSONObject(i);
   if (a == null) {
    continue;
   }
   JSONArray rowConflicts = findConflicts(rows, a);
   for (int j = 0; j < rowConflicts.length(); j++) {
    JSONObject cf = rowConflicts.optJSONObject(j);
    if (cf == null) {
     continue;
    }
    String aid = a.optString("id", "");
    String bid = cf.optString("conflictingProfileId", "");
    String fid = cf.optString("familyId", "");
    String pairKey = (aid.compareTo(bid) <= 0 ? (aid + "|" + bid) : (bid + "|" + aid)) + "|" + fid;
    if (seenPairs.add(pairKey)) {
     try {
      allConflicts.put(new JSONObject()
          .put("family", cf.optString("family", ""))
          .put("familyId", fid)
          .put("profileId", aid)
          .put("profileName", a.optString("name", ""))
          .put("conflictingProfileId", bid)
          .put("conflictingProfileName", cf.optString("conflictingProfileName", "")));
     } catch (Exception ignored) {
     }
    }
   }
  }
  return allConflicts;
 }

 public static String previewImportJson(Context c, String payloadJson) {
  try {
   JSONObject req;
   try {
    req = new JSONObject(payloadJson == null || payloadJson.trim().isEmpty() ? "{}" : payloadJson);
   } catch (Exception e) {
    return new JSONObject()
        .put("ok", false)
        .put("valid", false)
        .put("canCommit", false)
        .put("code", "INVALID_JSON")
        .put("error", "Invalid JSON: " + e.getMessage())
        .toString();
   }
   synchronized (LOCK) {
    ImportAnalysis analysis = analyzeImportLocked(c, req);
    if (analysis.fatal) {
     return new JSONObject()
         .put("ok", false)
         .put("valid", false)
         .put("canCommit", false)
         .put("code", analysis.fatalCode)
         .put("error", analysis.fatalError)
         .toString();
    }
    return analysis.resultJson.toString();
   }
  } catch (Exception e) {
   return "{\"ok\":false,\"valid\":false,\"canCommit\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
  }
 }

 public static String commitImportJson(Context c, String payloadJson) {
  try {
   JSONObject req;
   try {
    req = new JSONObject(payloadJson == null || payloadJson.trim().isEmpty() ? "{}" : payloadJson);
   } catch (Exception e) {
    return new JSONObject()
        .put("ok", false)
        .put("code", "INVALID_JSON")
        .put("error", "Invalid JSON: " + e.getMessage())
        .toString();
   }
   synchronized (LOCK) {
    ImportAnalysis analysis = analyzeImportLocked(c, req);
    if (analysis.fatal) {
     return new JSONObject()
         .put("ok", false)
         .put("code", analysis.fatalCode)
         .put("error", analysis.fatalError)
         .toString();
    }
    if (analysis.errorCount > 0 || analysis.duplicateIdCount > 0) {
     JSONArray errors = analysis.resultJson.optJSONArray("errors");
     String firstErr = (errors != null && errors.length() > 0)
         ? errors.optString(0, "Import validation failed")
         : "Import validation failed";
     return new JSONObject()
         .put("ok", false)
         .put("code", "IMPORT_VALIDATION_FAILED")
         .put("error", firstErr)
         .put("preview", analysis.resultJson)
         .toString();
    }
    if (analysis.conflicts != null && analysis.conflicts.length() > 0) {
     return buildConflictResponse(analysis.conflicts)
         .put("preview", analysis.resultJson)
         .toString();
    }

    JSONArray next = analysis.simulatedProfiles;
    validateRules(next);

    JSONObject state = load(c);
    JSONArray existingRows = state.optJSONArray("profiles");
    JSONObject history = loadHistoryLocked(c);
    boolean historyDirty = false;
    if (existingRows != null) {
     for (int i = 0; i < existingRows.length(); i++) {
      JSONObject er = existingRows.optJSONObject(i);
      if (er != null) {
       historyDirty |= appendHistoryEntry(history, er, "pre_import", true);
      }
     }
    }
    for (int i = 0; i < next.length(); i++) {
     JSONObject nr = next.optJSONObject(i);
     if (nr != null) {
      historyDirty |= appendHistoryEntry(history, nr, "import", true);
     }
    }
    if (historyDirty) {
     saveHistoryLocked(c, history);
    }

    state.put("profiles", next);
    state.put("schemaVersion", 3);
    save(c, state);

    JSONObject res = buildStateJson(state);
    res.put("importedCount", next.length());
    res.put("unknownConditions", analysis.resultJson.optJSONArray("unknownConditions"));
    res.put("nameCollisions", analysis.resultJson.optJSONArray("nameCollisions"));
    return res.toString();
   }
  } catch (Exception e) {
   return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
  }
 }

 public static void show(Activity a) {
  new AlertDialog.Builder(a).setTitle("System prompts").setMessage("Manage prompt rules in Settings > System Prompts.").setPositiveButton("OK", null).show();
 }

 public static File prepare(Context c, File base) throws Exception {
  CoreRuntimeState.setStage(StartupStage.CORE_DERIVING);
  String extra = "";
  synchronized (LOCK) {
   load(c);
  }
  try {
   DerivedCoreManager.PrepareResult result = DerivedCoreManager.getDefault().prepare(c.getFilesDir(), base, extra);
   String profileId = result.manifest != null ? result.manifest.profileId : "";
   String outputSha = result.manifest != null && result.manifest.outputSha256 != null ? result.manifest.outputSha256 : "";
   String outputShaPrefix = outputSha.length() > 12 ? outputSha.substring(0, 12) : outputSha;
   Log.i("PromptManager", "prepare cacheHit=" + result.cacheHit + " bytesWritten=" + result.bytesWritten + " durationMs=" + result.durationMs + " profileId=" + profileId + " outputShaPrefix=" + outputShaPrefix);
   if (result.manifest != null) {
    CoreRuntimeState.startupDiagnostic.recordDerivedCore(
        RuntimeConfig.CORE_VERSION,
        result.manifest.baseCoreSha256,
        result.manifest.outputSha256,
        result.manifest.profileId,
        result.manifest.cacheKey,
        result.cacheHit,
        result.bytesWritten,
        result.durationMs);
   }
   return result.derivedFile;
  } catch (DerivedCoreManager.DerivedCoreException dce) {
   CoreRuntimeState.markFailed(dce.errorCode, dce.getMessage());
   throw dce;
  } catch (Exception e) {
   CoreRuntimeState.markFailed(DerivedCoreManager.ERR_ATOMIC_PUBLISH_FAILED, e.getMessage());
   throw e;
  }
 }
}
