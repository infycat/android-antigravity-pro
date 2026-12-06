package com.agy.core;

import com.agy.runtime.RuntimeManager;
import java.io.File;
import java.io.IOException;

public final class CoreLauncher {
    public static void killOrphanCoreProcesses() {}
    public static Process launch(RuntimeManager runtime, File filesDir) throws IOException {
        throw new IOException("stub launch");
    }
}
