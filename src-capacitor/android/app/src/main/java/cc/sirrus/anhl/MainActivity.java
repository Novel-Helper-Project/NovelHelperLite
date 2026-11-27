package cc.sirrus.anhl;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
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
    int surfaceBg = Color.parseColor("#0f1216");
    getWindow().getDecorView().setBackgroundColor(surfaceBg);
    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
    if (webView != null) {
      webView.setBackgroundColor(surfaceBg);
      // Capacitor 7's edgeToEdgeHandler on Android 15+ (API 35+) only applies systemBars/displayCutout
      // margins and returns CONSUMED, which swallows IME insets and prevents the WebView from shrinking
      // above the soft keyboard. Apply max(systemBars.bottom, ime.bottom) so the UI resizes cleanly.
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
        ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
          Insets sys = windowInsets.getInsets(
              WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
          Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
          ViewGroup.LayoutParams lp = v.getLayoutParams();
          if (lp instanceof ViewGroup.MarginLayoutParams mlp) {
            mlp.leftMargin = sys.left;
            mlp.rightMargin = sys.right;
            mlp.topMargin = sys.top;
            mlp.bottomMargin = Math.max(sys.bottom, ime.bottom);
            v.setLayoutParams(mlp);
          }
          return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(webView);
      }
    }
  }
}
