package app.daycut.editor;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Picks a song, starting in the Download folder. The picker a web page opens starts in Recent, which does not show songs
 * that were just downloaded. Needs no permission.
 */
@CapacitorPlugin(name = "AudioPicker")
public class AudioPickerPlugin extends Plugin {

    private static final Uri DOWNLOADS = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Download");

    private File copy() {
        return new File(getContext().getCacheDir(), "picked-audio");
    }

    /** Resolves without a path when the user goes back. */
    @PluginMethod
    public void pick(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("audio/*")
            .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DOWNLOADS);
        try {
            startActivityForResult(call, intent, "picked");
        } catch (ActivityNotFoundException e) {
            call.reject("This phone has no app to choose files with", e);
        }
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        if (uri == null) {
            call.resolve();
            return;
        }
        new Thread(() -> {
            ContentResolver resolver = getContext().getContentResolver();
            try (InputStream in = resolver.openInputStream(uri); OutputStream out = new FileOutputStream(copy())) {
                if (in == null) throw new IOException("Empty file");
                byte[] buffer = new byte[1 << 16];
                for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
                JSObject song = new JSObject();
                song.put("path", Uri.fromFile(copy()).toString());
                song.put("name", name(uri));
                song.put("type", resolver.getType(uri));
                call.resolve(song);
            } catch (IOException | RuntimeException e) {
                call.reject("The song could not be opened", e);
            }
        }).start();
    }

    /** Removes the copy once the app has stored the song. */
    @PluginMethod
    public void clear(PluginCall call) {
        copy().delete();
        call.resolve();
    }

    private String name(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            return c != null && c.moveToFirst() && c.getString(0) != null ? c.getString(0) : "Song";
        }
    }
}
