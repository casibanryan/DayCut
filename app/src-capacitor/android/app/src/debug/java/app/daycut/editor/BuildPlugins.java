package app.daycut.editor;

import com.getcapacitor.BridgeActivity;

/** Plugins only test builds have. The release folder has the empty version for store builds. */
final class BuildPlugins {

    private BuildPlugins() {}

    static void register(BridgeActivity activity) {
        activity.registerPlugin(UpdaterPlugin.class);
    }
}
