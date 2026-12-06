package com.agy.backup;

import java.io.File;

/**
 * Abstraction over filesystem available-space queries so backup and migration
 * pre-flight space checks can be deterministically tested in pure-JVM suites.
 */
public interface StorageSpaceProvider {
    long getAvailableBytes(File path);
}
