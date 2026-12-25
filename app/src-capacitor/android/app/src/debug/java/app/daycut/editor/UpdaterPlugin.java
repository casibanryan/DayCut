package app.daycut.editor;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.journeyapps.barcodescanner.ScanContract;
import com.journeyapps.barcodescanner.ScanIntentResult;
import com.journeyapps.barcodescanner.ScanOptions;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;

/**
 * Updates a test build from the computer that runs "npm run qr". Android asks the user before it installs anything.
 * Only in debug builds: Google Play forbids apps that update themselves.
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {

    /** The running download. Cancelling clears it. */
    private volatile Object job;

    @PluginMethod
    public void info(PluginCall call) {
        try {
            PackageInfo app = installed();
            JSObject result = new JSObject();
            result.put("version", app.versionName);
            result.put("build", app.getLongVersionCode());
            result.put("allowed", getContext().getPackageManager().canRequestPackageInstalls());
            call.resolve(result);
        } catch (PackageManager.NameNotFoundException e) {
            call.reject("The installed version could not be read", e);
        }
    }

    @PluginMethod
    public void scan(PluginCall call) {
        ScanOptions options = new ScanOptions()
            .setCaptureActivity(ScannerActivity.class)
            .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            .setPrompt("Scan the code shown by npm run qr")
            .setBeepEnabled(false)
            .setOrientationLocked(false);
        startActivityForResult(call, new ScanContract().createIntent(getContext(), options), "scanned");
    }

    @ActivityCallback
    private void scanned(PluginCall call, ActivityResult activityResult) {
        if (call == null) return;
        ScanIntentResult scan = ScanIntentResult.parseActivityResult(activityResult.getResultCode(), activityResult.getData());
        Intent data = activityResult.getData();
        if (scan.getContents() != null) {
            JSObject result = new JSObject();
            result.put("text", scan.getContents());
            call.resolve(result);
        } else if (data != null && data.hasExtra("MISSING_CAMERA_PERMISSION")) {
            call.reject("The camera is not allowed", "CAMERA");
        } else {
            call.reject("Scanning was cancelled", "CANCELLED");
        }
    }

    /** Opens the Android setting that lets DayCut install apps. */
    @PluginMethod
    public void allow(PluginCall call) {
        openSetting(call, Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
    }

    /** Opens DayCut's page in the phone's settings, where the camera can be allowed. */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        openSetting(call, Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
    }

    private void openSetting(PluginCall call, String action) {
        try {
            getActivity().startActivity(new Intent(action, Uri.parse("package:" + getContext().getPackageName())));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("This phone does not have that settings screen", e);
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        job = null;
        call.resolve();
    }

    /** Downloads the app, checks it, and opens Android's install screen. */
    @PluginMethod
    public void install(PluginCall call) {
        String url = call.getString("url");
        if (url == null) {
            call.reject("url is required");
            return;
        }
        Object mine = new Object();
        job = mine;
        new Thread(() -> {
            File file = new File(getContext().getCacheDir(), "update/daycut.apk");
            try {
                if (!download(url, file, mine)) {
                    file.delete();
                    call.reject("The update was cancelled", "CANCELLED");
                    return;
                }
                String problem = check(file);
                if (problem != null) {
                    file.delete();
                    call.reject("This file cannot be installed", problem);
                    return;
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
                getActivity().startActivity(
                    new Intent(Intent.ACTION_VIEW)
                        .setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                );
                call.resolve();
            } catch (IOException | RuntimeException | PackageManager.NameNotFoundException e) {
                file.delete();
                call.reject("The update could not be downloaded", "DOWNLOAD", e);
            } finally {
                if (job == mine) job = null;
            }
        }).start();
    }

    /** False when it was cancelled. */
    private boolean download(String url, File file, Object mine) throws IOException {
        File folder = file.getParentFile();
        if (folder != null && !folder.isDirectory() && !folder.mkdirs()) throw new IOException("No space for the update");
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(10_000);
        connection.setReadTimeout(20_000);
        connection.setInstanceFollowRedirects(false);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("Status " + connection.getResponseCode());
            long total = connection.getContentLengthLong();
            long done = 0;
            int shown = -1;
            try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(file)) {
                byte[] buffer = new byte[1 << 16];
                for (int n; (n = in.read(buffer)) > 0; ) {
                    if (job != mine) return false;
                    out.write(buffer, 0, n);
                    done += n;
                    int percent = total > 0 ? (int) ((done * 100) / total) : 0;
                    if (percent != shown) {
                        shown = percent;
                        notifyListeners("progress", new JSObject().put("percent", percent));
                    }
                }
            }
            if (total > 0 && done != total) throw new IOException("The download stopped early");
            return job == mine;
        } finally {
            connection.disconnect();
        }
    }

    /** A QR code can point anywhere, so only a newer DayCut from the same maker gets through. Null when the file is fine. */
    private String check(File file) throws PackageManager.NameNotFoundException {
        PackageInfo update = getContext()
            .getPackageManager()
            .getPackageArchiveInfo(file.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
        PackageInfo app = installed();
        if (update == null || !app.packageName.equals(update.packageName)) return "NOT_DAYCUT";
        HashSet<Signature> signers = signers(update);
        if (signers.isEmpty() || !signers.equals(signers(app))) return "OTHER_KEY";
        return update.getLongVersionCode() > app.getLongVersionCode() ? null : "NOT_NEWER";
    }

    private PackageInfo installed() throws PackageManager.NameNotFoundException {
        return getContext()
            .getPackageManager()
            .getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
    }

    private static HashSet<Signature> signers(PackageInfo app) {
        return app.signingInfo == null ? new HashSet<>() : new HashSet<>(Arrays.asList(app.signingInfo.getApkContentsSigners()));
    }
}
