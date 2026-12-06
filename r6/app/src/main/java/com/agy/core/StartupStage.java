package com.agy.core;

/**
 * Ordered startup lifecycle stages for the embedded Antigravity core and UI.
 */
public enum StartupStage {
    ASSETS_VERIFYING,
    CORE_DERIVING,
    PROCESS_STARTING,
    HTTPS_PROBING,
    RPC_PROBING,
    BRIDGE_LOADING,
    UI_READY,
    FAILED
}
