package cc.sirrus.anhl.plugins;

import android.os.FileObserver;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/** OS notifications for physical workspaces; SAF remains on the host's scanner backend.
 * All subscriptions and observers are owned by one executor and released on bridge destroy. */
@CapacitorPlugin(name = "NativeWorkspaceWatch")
public class NativeWorkspaceWatchPlugin extends Plugin {
    private static final int MASK = FileObserver.CREATE | FileObserver.DELETE | FileObserver.MOVED_FROM
        | FileObserver.MOVED_TO | FileObserver.CLOSE_WRITE | FileObserver.MODIFY | FileObserver.ATTRIB
        | FileObserver.DELETE_SELF | FileObserver.MOVE_SELF;
    private static final int MAX_DIRECTORIES = 4096;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Map<String, Subscription> subscriptions = new HashMap<>();
    private volatile boolean destroyed;

    private void enqueue(Runnable action) {
        if (destroyed) return;
        try { executor.execute(action); } catch (RejectedExecutionException ignored) { }
    }

    private final class Subscription {
        final String id;
        final File root;
        final Map<String, FileObserver> observers = new HashMap<>();
        Subscription(String id, File root) { this.id = id; this.root = root; }
        boolean current() { return !destroyed && subscriptions.get(id) == this; }
        void close() { for (FileObserver observer : observers.values()) observer.stopWatching(); observers.clear(); }

        @SuppressWarnings("deprecation") // String constructor also supports API 23–28.
        void reconcile() throws IOException {
            Set<String> found = new HashSet<>();
            ArrayDeque<File> queue = new ArrayDeque<>();
            queue.add(root);
            while (!queue.isEmpty() && current()) {
                File directory = queue.removeFirst();
                String absolute = directory.getAbsolutePath(), canonical = directory.getCanonicalPath();
                if (!absolute.equals(canonical) || !(canonical.equals(root.getPath()) || canonical.startsWith(root.getPath() + File.separator))) continue;
                if (!directory.isDirectory()) continue;
                if (found.size() >= MAX_DIRECTORIES) throw new IOException("Workspace exceeds 4096 native watch directories");
                found.add(canonical);
                if (!observers.containsKey(canonical)) {
                    final File watched = directory;
                    FileObserver observer = new FileObserver(canonical, MASK) {
                        @Override public void onEvent(int event, String path) {
                            enqueue(() -> changed(watched, event, path));
                        }
                    };
                    observers.put(canonical, observer);
                    observer.startWatching();
                }
                File[] children = directory.listFiles();
                if (children == null) throw new IOException("Cannot list watched directory");
                for (File child : children) if (child.isDirectory()) queue.add(child);
            }
            for (String path : new HashSet<>(observers.keySet())) if (!found.contains(path)) observers.remove(path).stopWatching();
        }

        void changed(File directory, int event, String child) {
            if (!current()) return;
            File target = child == null ? directory : new File(directory, child);
            String absolute = target.getAbsolutePath(), prefix = root.getPath() + File.separator;
            if (!absolute.equals(root.getPath()) && !absolute.startsWith(prefix)) return;
            JSObject notification = new JSObject();
            notification.put("id", id);
            notification.put("path", absolute.equals(root.getPath()) ? "" : absolute.substring(prefix.length()).replace(File.separatorChar, '/'));
            notifyListeners("change", notification);
            boolean addedDirectory = (event & (FileObserver.CREATE | FileObserver.MOVED_TO)) != 0 && target.isDirectory();
            boolean removedDirectory = (event & (FileObserver.DELETE | FileObserver.MOVED_FROM)) != 0 && observers.containsKey(absolute);
            if (addedDirectory || removedDirectory || (event & (FileObserver.DELETE_SELF | FileObserver.MOVE_SELF)) != 0) {
                try { reconcile(); }
                catch (IOException error) {
                    // Retire an incomplete native subscription; JS still reconciles real files.
                    close(); subscriptions.remove(id);
                }
            }
        }
    }

    @PluginMethod public void start(PluginCall call) {
        enqueue(() -> {
            Subscription subscription = null;
            try {
                String id = call.getString("id"), path = call.getString("path");
                if (id == null || id.isEmpty() || path == null || !new File(path).isAbsolute()) throw new IOException("Expected watch id and absolute local path");
                File root = new File(path).getCanonicalFile();
                if (!root.isDirectory() || !root.canRead()) throw new IOException("Workspace directory is unavailable");
                Subscription previous = subscriptions.remove(id);
                if (previous != null) previous.close();
                subscription = new Subscription(id, root);
                subscriptions.put(id, subscription);
                subscription.reconcile();
                call.resolve();
            } catch (Exception error) {
                if (subscription != null) { subscription.close(); subscriptions.remove(subscription.id); }
                call.reject(error.getMessage(), error);
            }
        });
    }

    @PluginMethod public void stop(PluginCall call) {
        enqueue(() -> {
            Subscription subscription = subscriptions.remove(call.getString("id"));
            if (subscription != null) subscription.close();
            call.resolve();
        });
    }

    @Override protected void handleOnDestroy() {
        destroyed = true;
        executor.execute(() -> { for (Subscription subscription : subscriptions.values()) subscription.close(); subscriptions.clear(); });
        executor.shutdown();
        super.handleOnDestroy();
    }
}
