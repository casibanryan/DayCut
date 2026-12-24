package app.daycut.editor;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Saves a finished video to Movies/DayCut through MediaStore. It needs no storage permission, never overwrites
 * an earlier video with the same name, and the video stays when the app is removed.
 */
@CapacitorPlugin(name = "GallerySaver")
public class GallerySaverPlugin extends Plugin {

    @PluginMethod
    public void saveVideo(PluginCall call) {
        String path = call.getString("path");
        String name = call.getString("name");
        if (path == null || name == null) {
            call.reject("path and name are required");
            return;
        }
        String source = Uri.parse(path).getPath();
        if (source == null || !new File(source).isFile()) {
            call.reject("The exported file was not found");
            return;
        }

        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Video.Media.DISPLAY_NAME, name);
        values.put(MediaStore.Video.Media.MIME_TYPE, name.endsWith(".webm") ? "video/webm" : "video/mp4");
        values.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/DayCut");
        values.put(MediaStore.Video.Media.IS_PENDING, 1); // hidden from the gallery until it is complete

        Uri target = null;
        try {
            target = resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values);
            if (target == null) throw new IOException("The gallery did not accept the video");
            try (InputStream in = new FileInputStream(source); OutputStream out = resolver.openOutputStream(target)) {
                if (out == null) throw new IOException("The gallery did not accept the video");
                byte[] buffer = new byte[1 << 20];
                for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            }
            values.clear();
            values.put(MediaStore.Video.Media.IS_PENDING, 0);
            resolver.update(target, values, null, null);
            call.resolve();
        } catch (IOException | RuntimeException e) {
            if (target != null) resolver.delete(target, null, null);
            call.reject(e.getMessage() == null ? "Saving failed" : e.getMessage(), e);
        }
    }
}
