package cc.sirrus.anhl.plugins;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

@CapacitorPlugin(name = "ExternalNavigation")
public class ExternalNavigationPlugin extends Plugin {
  @PluginMethod
  public void open(PluginCall call) {
    String url = call.getString("url", "");
    Uri uri = Uri.parse(url);
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
    boolean supported = scheme.equals("https") || scheme.equals("http") || scheme.equals("mailto") || scheme.equals("tel");
    boolean opened = false;
    if (supported && (!(scheme.equals("https") || scheme.equals("http")) || uri.getHost() != null)) {
      try {
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        opened = true;
      } catch (ActivityNotFoundException | SecurityException ignored) {
        // Match env.openExternal's boolean result when the OS has no available handler.
      }
    }
    JSObject result = new JSObject();
    result.put("opened", opened);
    call.resolve(result);
  }
}
