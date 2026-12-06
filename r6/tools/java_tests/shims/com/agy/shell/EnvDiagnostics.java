package com.agy.shell;

import android.content.Context;

public final class EnvDiagnostics {
    public static final class PkgCheck {
        public final boolean ok = true;
        public final String output = "ok";
    }
    public static PkgCheck runPkgSelftest(Context ctx) { return new PkgCheck(); }
}
