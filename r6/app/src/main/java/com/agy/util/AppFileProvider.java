package com.agy.util;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

/**
 * Lightweight, zero-dependency ContentProvider for sharing files securely
 * with external applications via content:// URIs.
 */
public class AppFileProvider extends ContentProvider {

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new SecurityException("Shared files are read-only");
        File file = getFileForUri(uri);
        if (!file.exists()) {
            throw new FileNotFoundException("File not found: " + file.getAbsolutePath());
        }
        int fileMode = ParcelFileDescriptor.MODE_READ_ONLY;
        if ("w".equalsIgnoreCase(mode) || "wt".equalsIgnoreCase(mode)) {
            fileMode = ParcelFileDescriptor.MODE_WRITE_ONLY | ParcelFileDescriptor.MODE_CREATE;
        } else if ("rw".equalsIgnoreCase(mode) || "rwt".equalsIgnoreCase(mode)) {
            fileMode = ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_CREATE;
        }
        return ParcelFileDescriptor.open(file, fileMode);
    }

    @Override
    public String getType(Uri uri) {
        File file = getFileForUri(uri);
        if (file.isDirectory()) {
            return "vnd.android.document/directory";
        }
        String name = file.getName();
        int lastDot = name.lastIndexOf('.');
        if (lastDot >= 0) {
            String extension = name.substring(lastDot + 1).toLowerCase();
            String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
            if (mime != null) {
                return mime;
            }
        }
        return "application/octet-stream";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        File file = getFileForUri(uri);
        if (projection == null) {
            projection = new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        }
        MatrixCursor cursor = new MatrixCursor(projection, 1);
        MatrixCursor.RowBuilder row = cursor.newRow();
        for (String col : projection) {
            if (OpenableColumns.DISPLAY_NAME.equals(col)) {
                row.add(file.getName());
            } else if (OpenableColumns.SIZE.equals(col)) {
                row.add(file.length());
            } else {
                row.add(null);
            }
        }
        return cursor;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }

    public static Uri getUriForFile(Context context, File file) {
        try { file = shareable(context, file); }
        catch (IOException e) { throw new IllegalArgumentException("Cannot resolve share file", e); }
        String authority = context.getPackageName() + ".fileprovider";
        return new Uri.Builder()
                .scheme("content")
                .authority(authority)
                .path(file.getAbsolutePath())
                .build();
    }

    private File getFileForUri(Uri uri) {
        String path = uri.getPath();
        if (path == null) {
            throw new IllegalArgumentException("Invalid URI: " + uri);
        }
        try { return shareable(getContext(), new File(path)); }
        catch (IOException e) { throw new IllegalArgumentException("Cannot resolve share path", e); }
    }

    private static File shareable(Context context, File file) throws IOException {
        if (context == null) throw new SecurityException("Missing share context");
        File files = context.getFilesDir(), cache = context.getCacheDir();
        File data = new File(context.getApplicationInfo().dataDir);
        File gemini = new File(files, ".gemini");
        return FileSharePolicy.resolve(file,
                new File[] { files, cache, Environment.getExternalStorageDirectory(), context.getExternalFilesDir(null), context.getExternalCacheDir() },
                new File[] { new File(data,"app_webview"), new File(data,"shared_prefs"), new File(data,"databases"), new File(data,"no_backup"), new File(gemini,"agy-accounts"), new File(gemini,"oauth_creds.json"), new File(gemini,"settings.json"), new File(gemini,"jetski-standalone-oauth-token") });
    }
}
