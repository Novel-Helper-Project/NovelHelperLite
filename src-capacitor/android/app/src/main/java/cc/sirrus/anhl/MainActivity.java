package cc.sirrus.anhl;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import cc.sirrus.anhl.plugins.AllFilesPermissionPlugin;
import cc.sirrus.anhl.plugins.NativeGitPlugin;
import cc.sirrus.anhl.plugins.NativeTrackingPlugin;
import cc.sirrus.anhl.plugins.NativeWorkspaceWatchPlugin;
import cc.sirrus.anhl.plugins.ExternalNavigationPlugin;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(AllFilesPermissionPlugin.class);
    registerPlugin(NativeGitPlugin.class);
    registerPlugin(NativeTrackingPlugin.class);
    registerPlugin(NativeWorkspaceWatchPlugin.class);
    registerPlugin(ExternalNavigationPlugin.class);
    // BridgeActivity builds the bridge in super.onCreate; register local plugins first.
    super.onCreate(savedInstanceState);
  }
}
