package app.daycut.editor;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GallerySaverPlugin.class);
        registerPlugin(AudioPickerPlugin.class);
        BuildPlugins.register(this);
        super.onCreate(savedInstanceState);
    }
}
