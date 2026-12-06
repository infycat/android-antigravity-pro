package com.agy.shell;

/** Classifies CLI tool probe results so non-zero exit codes never report installed=true. */
public final class ToolProbePolicy {

    private ToolProbePolicy() {
    }

    public static final class Result {
        public final boolean installed;
        public final String version;

        public Result(boolean installed, String version) {
            this.installed = installed;
            this.version = version;
        }
    }

    public static Result classify(boolean binaryExists, int exitCode, String output) {
        if (!binaryExists) {
            return new Result(false, "");
        }
        String firstLine = firstInterestingLine(output);
        if (exitCode == 0 && !firstLine.isEmpty()) {
            return new Result(true, firstLine);
        }
        if (exitCode != 0) {
            String ver = firstLine.isEmpty() ? ("exit " + exitCode) : ("exit " + exitCode + ": " + firstLine);
            return new Result(false, ver);
        }
        return new Result(false, "exit 0: empty version output");
    }

    public static String firstInterestingLine(String out) {
        if (out == null || out.isEmpty()) {
            return "";
        }
        String[] lines = out.split("\\r?\\n");
        for (String line : lines) {
            String t = line.trim();
            if (isIgnorableLine(t)) {
                continue;
            }
            if (t.startsWith("Gradle ") || t.contains("version") || Character.isDigit(t.charAt(0))) {
                return t;
            }
        }
        for (String line : lines) {
            String t = line.trim();
            if (!isIgnorableLine(t)) {
                return t;
            }
        }
        return "";
    }

    private static boolean isIgnorableLine(String trimmed) {
        return trimmed.isEmpty()
                || trimmed.startsWith("---")
                || trimmed.startsWith("Picked up JAVA_TOOL_OPTIONS:")
                || trimmed.startsWith("Picked up _JAVA_OPTIONS:");
    }
}
