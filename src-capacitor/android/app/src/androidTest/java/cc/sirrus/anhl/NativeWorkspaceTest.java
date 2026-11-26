package cc.sirrus.anhl;

import static org.junit.Assert.*;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.os.Handler;
import android.os.Looper;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import cc.sirrus.anhl.plugins.NativeWorkspaceWatchPlugin;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginHandle;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.lib.Constants;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Real Android bridge, JGit, SQLite and FileObserver; no mock storage or user repositories. */
@RunWith(AndroidJUnit4.class)
public class NativeWorkspaceTest {
    private ActivityScenario<MainActivity> activity;
    private Bridge bridge;
    private File root;

    @Before public void setUp() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("cc.sirrus.anhl", context.getPackageName());
        root = new File(context.getExternalFilesDir(null), "native-validation-" + UUID.randomUUID());
        assertTrue(root.mkdirs());
        activity = ActivityScenario.launch(MainActivity.class);
        activity.onActivity(value -> bridge = value.getBridge());
        assertNotNull(bridge);
    }

    @After public void tearDown() throws Exception {
        if (activity != null) activity.close();
        if (root != null) deleteTree(root);
    }

    private static void deleteTree(File file) throws Exception {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteTree(child);
        if (file.exists() && !file.delete()) throw new Exception("Cannot delete test file: " + file);
    }

    private Plugin plugin(String id) {
        PluginHandle handle = bridge.getPlugin(id);
        assertNotNull("Plugin registered before bridge creation: " + id, handle);
        return handle.getInstance();
    }

    private static class ResultCall extends PluginCall {
        final CountDownLatch done = new CountDownLatch(1);
        JSObject result = new JSObject();
        String error;
        ResultCall(String method, JSObject data) { super(null, "native-test", "test", method, data); }
        @Override public void resolve(JSObject value) { result = value; done.countDown(); }
        @Override public void resolve() { done.countDown(); }
        @Override public void reject(String message, String code, Exception exception, JSObject data) {
            error = message; done.countDown();
        }
        ResultCall await() throws Exception {
            assertTrue("Native call timed out: " + getMethodName(), done.await(60, TimeUnit.SECONDS));
            return this;
        }
    }

    private static ResultCall callResult(Plugin plugin, String method, JSObject options) throws Exception {
        ResultCall call = new ResultCall(method, options);
        plugin.getClass().getMethod(method, PluginCall.class).invoke(plugin, call);
        return call.await();
    }

    private static JSObject call(Plugin plugin, String method, JSObject options) throws Exception {
        ResultCall result = callResult(plugin, method, options);
        assertNull("Native " + method + " rejected: " + result.error, result.error);
        return result.result;
    }

    private static JSObject options(File directory) { return new JSObject().put("path", directory.getAbsolutePath()); }

    private static void write(File file, String text) throws Exception {
        assertTrue(file.getParentFile().isDirectory() || file.getParentFile().mkdirs());
        try (FileOutputStream stream = new FileOutputStream(file)) { stream.write(text.getBytes(StandardCharsets.UTF_8)); }
    }

    @Test public void bridgeExposesAllLocalPluginsAndPermissionMethods() throws Exception {
        for (String id : Arrays.asList("AllFilesPermission", "NativeGit", "NativeTracking", "NativeWorkspaceWatch")) plugin(id);
        Set<String> methods = new HashSet<>();
        bridge.getPlugin("AllFilesPermission").getMethods().forEach(method -> methods.add(method.getName()));
        assertTrue(methods.containsAll(Arrays.asList("check", "request")));
        Set<String> trackingMethods = new HashSet<>();
        bridge.getPlugin("NativeTracking").getMethods().forEach(method -> trackingMethods.add(method.getName()));
        assertTrue(trackingMethods.containsAll(Arrays.asList("read", "commit", "checkpoint", "optimize")));
        assertTrue(call(plugin("AllFilesPermission"), "check", new JSObject()).get("granted") instanceof Boolean);
    }

    @Test public void packagedWebAppInvokesActualNativeBridge() throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        String[] answer = new String[1];
        Handler main = new Handler(Looper.getMainLooper());
        String script = "(() => {"
            + "if (!window.Capacitor || !window.Capacitor.nativePromise || !document.querySelector('#q-app')?.children.length) return null;"
            + "if (!window.__anhNativeBridgeProbe) { window.__anhNativeBridgeProbe = { pending: true };"
            + "window.Capacitor.nativePromise('AllFilesPermission', 'check', {}).then(result => {"
            + "window.__anhNativeBridgeProbe = { platform: window.Capacitor.getPlatform(), granted: result.granted,"
            + "plugins: ['NativeGit','NativeTracking','NativeWorkspaceWatch','AllFilesPermission'].every(id => window.Capacitor.isPluginAvailable(id)) };"
            + "}).catch(error => { window.__anhNativeBridgeProbe = { error: String(error) }; }); }"
            + "return window.__anhNativeBridgeProbe.pending ? null : JSON.stringify(window.__anhNativeBridgeProbe); })()";
        Runnable probe = new Runnable() {
            @Override public void run() {
                if (done.getCount() == 0) return;
                bridge.getWebView().evaluateJavascript(script, value -> {
                    if (value == null || value.equals("null")) main.postDelayed(this, 100);
                    else { answer[0] = value; done.countDown(); }
                });
            }
        };
        main.post(probe);
        boolean completed = done.await(45, TimeUnit.SECONDS);
        done.countDown(); main.removeCallbacks(probe);
        assertTrue("Packaged ANH Lite did not mount and invoke the actual native bridge", completed);
        JSONObject result = new JSONObject((String) new JSONTokener(answer[0]).nextValue());
        assertFalse(result.optString("error"), result.has("error"));
        assertEquals("android", result.getString("platform"));
        assertTrue(result.getBoolean("plugins"));
        assertTrue(result.get("granted") instanceof Boolean);
    }

    @Test public void nativeGitRoundTripsUnicodeAndProtectsDirtyWriting() throws Exception {
        Plugin git = plugin("NativeGit");
        File remote = new File(root, "remote.git"), desktop = new File(root, "desktop"), mobile = new File(root, "mobile");
        assertTrue(desktop.mkdirs()); assertTrue(mobile.mkdirs());
        try (Git bare = Git.init().setDirectory(remote).setBare(true).setInitialBranch("main").call()) { }
        JSObject desktopOptions = options(desktop).put("branch", "main").put("remoteUrl", remote.toURI().toString());
        call(git, "init", desktopOptions);
        String prose = "# 桌面工程\r\n手机记录灵感😀𠮷\r\n";
        write(new File(desktop, "Chapters/第一章.md"), prose);
        write(new File(desktop, ".vscode/settings.json"), "{ // Code 原配置\r\n  \"future\": true\r\n}\r\n");
        File desktopDatabase = new File(desktop, "novel-helper/.anh-fsdb/tracking.db");
        assertTrue(desktopDatabase.getParentFile().mkdirs());
        try (java.io.InputStream input = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open("desktop-tracking.db");
             FileOutputStream output = new FileOutputStream(desktopDatabase)) {
            byte[] buffer = new byte[4096]; int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        }
        assertEquals(3, call(git, "status", desktopOptions).getInt("changed"));
        call(git, "commit", desktopOptions.put("message", "desktop original"));
        call(git, "push", desktopOptions);
        JSObject mobileOptions = options(mobile).put("branch", "main").put("remoteUrl", remote.toURI().toString());
        assertTrue(call(git, "cloneRepository", mobileOptions).getBoolean("clean"));
        assertArrayEquals(Files.readAllBytes(new File(desktop, "Chapters/第一章.md").toPath()),
            Files.readAllBytes(new File(mobile, "Chapters/第一章.md").toPath()));
        String continued = prose + "回家继续写作。\r\n";
        write(new File(mobile, "Chapters/第一章.md"), continued);
        call(git, "commit", mobileOptions.put("message", "mobile continuation"));
        call(git, "push", mobileOptions);
        File desktopFile = new File(desktop, "Chapters/第一章.md");
        String unsaved = prose + "本地尚未提交的内容\r\n";
        write(desktopFile, unsaved);
        String head;
        try (Git repo = Git.open(desktop)) { head = repo.getRepository().resolve(Constants.HEAD).name(); }
        assertNotNull(callResult(git, "pull", desktopOptions).error);
        assertArrayEquals(unsaved.getBytes(StandardCharsets.UTF_8), Files.readAllBytes(desktopFile.toPath()));
        try (Git repo = Git.open(desktop)) { assertEquals(head, repo.getRepository().resolve(Constants.HEAD).name()); }
        write(desktopFile, prose);
        assertTrue(call(git, "pull", desktopOptions).getBoolean("clean"));
        assertArrayEquals(continued.getBytes(StandardCharsets.UTF_8), Files.readAllBytes(desktopFile.toPath()));
        assertArrayEquals(Files.readAllBytes(new File(desktop, ".vscode/settings.json").toPath()),
            Files.readAllBytes(new File(mobile, ".vscode/settings.json").toPath()));
        assertArrayEquals(Files.readAllBytes(desktopDatabase.toPath()),
            Files.readAllBytes(new File(mobile, "novel-helper/.anh-fsdb/tracking.db").toPath()));
    }

    @Test public void nativeSqliteUsesCodeSchemaAndRejectsStaleCommit() throws Exception {
        Context testContext = InstrumentationRegistry.getInstrumentation().getContext();
        JSONObject fixture;
        try (java.io.InputStream stream = testContext.getAssets().open("code-tracking.json")) {
            java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
            byte[] buffer = new byte[4096]; int count;
            while ((count = stream.read(buffer)) != -1) bytes.write(buffer, 0, count);
            fixture = new JSONObject(bytes.toString("UTF-8"));
        }
        File database = new File(root, "novel-helper/.anh-fsdb/tracking.db");
        Plugin tracking = plugin("NativeTracking");
        JSObject query = options(database).put("queries", fixture.getJSONArray("queries"));
        assertEquals(fixture.getJSONArray("emptyRows").toString(), call(tracking, "read", query).getJSONArray("rows").toString());
        JSObject commit = options(database).put("queries", fixture.getJSONArray("queries"))
            .put("schema", fixture.getString("schema")).put("expected", fixture.getJSONArray("emptyRows"))
            .put("statements", fixture.getJSONArray("initialStatements"));
        call(tracking, "commit", commit);
        assertEquals(fixture.getJSONArray("firstRows").toString(), call(tracking, "read", query).getJSONArray("rows").toString());
        // Now continue an actual Code-created workspace database, not just an empty native one.
        assertTrue(database.delete());
        try (java.io.InputStream input = testContext.getAssets().open("desktop-tracking.db");
             FileOutputStream output = new FileOutputStream(database)) {
            byte[] buffer = new byte[4096]; int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        }
        assertEquals(fixture.getJSONArray("firstRows").toString(), call(tracking, "read", query).getJSONArray("rows").toString());
        try (SQLiteDatabase db = SQLiteDatabase.openOrCreateDatabase(database, null)) {
            db.execSQL("ALTER TABLE file_metadata ADD COLUMN future_column TEXT DEFAULT 'keep-future-column'");
            db.execSQL("CREATE TABLE future_table (value TEXT)");
            db.execSQL("INSERT INTO future_table VALUES ('原数据📖')");
        }
        commit.put("expected", fixture.getJSONArray("firstRows")).put("statements", fixture.getJSONArray("updateStatements"));
        call(tracking, "commit", commit);
        assertNotNull("A stale desktop snapshot must not overwrite mobile changes", callResult(tracking, "commit", commit).error);
        assertEquals(fixture.getJSONArray("secondRows").toString(), call(tracking, "read", query).getJSONArray("rows").toString());
        call(tracking, "checkpoint", options(database));
        call(tracking, "optimize", options(database).put("queries", fixture.getJSONArray("queries")).put("expected", fixture.getJSONArray("secondRows")));
        try (SQLiteDatabase db = SQLiteDatabase.openDatabase(database.getPath(), null, SQLiteDatabase.OPEN_READONLY);
             Cursor column = db.rawQuery("SELECT future_column FROM file_metadata", null);
             Cursor table = db.rawQuery("SELECT value FROM future_table", null)) {
            assertTrue(column.moveToFirst()); assertEquals("keep-future-column", column.getString(0));
            assertTrue(table.moveToFirst()); assertEquals("原数据📖", table.getString(0));
        }
        // Only synthetic fixture data; leave an app-private artifact for Code's desktop backend to reopen.
        File exported = new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getFilesDir(), "android-code-roundtrip.db");
        try (FileOutputStream output = new FileOutputStream(exported)) { output.write(Files.readAllBytes(database.toPath())); }
    }

    @Test public void nativeOptimizationReclaimsPagesAndPreservesCodeData() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getContext();
        File database = new File(root, "novel-helper/.anh-fsdb/tracking.db");
        assertTrue(database.getParentFile().mkdirs());
        try (java.io.InputStream input = context.getAssets().open("desktop-tracking.db");
             FileOutputStream output = new FileOutputStream(database)) {
            byte[] buffer = new byte[4096]; int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        }
        JSONObject fixture;
        try (java.io.InputStream input = context.getAssets().open("code-tracking.json")) {
            java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
            byte[] buffer = new byte[4096]; int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            fixture = new JSONObject(output.toString("UTF-8"));
        }
        try (SQLiteDatabase db = SQLiteDatabase.openDatabase(database.getPath(), null, SQLiteDatabase.OPEN_READWRITE)) {
            db.execSQL("ALTER TABLE file_metadata ADD COLUMN future_column TEXT DEFAULT 'preserve'");
            db.execSQL("CREATE TABLE future_data(value BLOB)");
            db.execSQL("INSERT INTO future_data VALUES (X'00ff10')");
            db.execSQL("CREATE TABLE free_space(value BLOB)");
            db.execSQL("INSERT INTO free_space VALUES (zeroblob(1048576))");
            db.execSQL("DELETE FROM free_space");
            try (Cursor free = db.rawQuery("PRAGMA freelist_count", null)) {
                assertTrue(free.moveToFirst()); assertTrue(free.getLong(0) > 0);
            }
        }
        Plugin tracking = plugin("NativeTracking");
        JSObject optimize = options(database).put("queries", fixture.getJSONArray("queries"));
        byte[] before = Files.readAllBytes(database.toPath());
        assertNotNull(callResult(tracking, "optimize", optimize.put("expected", fixture.getJSONArray("emptyRows"))).error);
        assertArrayEquals("Stale optimization must not change the original file", before, Files.readAllBytes(database.toPath()));
        long originalSize = database.length();
        call(tracking, "optimize", optimize.put("expected", fixture.getJSONArray("firstRows")));
        assertTrue("VACUUM must reclaim actual space", database.length() < originalSize);
        assertEquals(fixture.getJSONArray("firstRows").toString(), call(tracking, "read", optimize).getJSONArray("rows").toString());
        try (SQLiteDatabase db = SQLiteDatabase.openDatabase(database.getPath(), null, SQLiteDatabase.OPEN_READONLY)) {
            try (Cursor free = db.rawQuery("PRAGMA freelist_count", null);
                 Cursor stats = db.rawQuery("SELECT name FROM sqlite_master WHERE name='sqlite_stat1'", null);
                 Cursor binary = db.rawQuery("SELECT hex(value) FROM future_data", null);
                 Cursor extra = db.rawQuery("SELECT future_column FROM file_metadata", null);
                 Cursor integrity = db.rawQuery("PRAGMA integrity_check", null)) {
                assertTrue(free.moveToFirst()); assertEquals(0, free.getLong(0));
                assertTrue("ANALYZE must create real statistics", stats.moveToFirst());
                assertTrue(binary.moveToFirst()); assertEquals("00FF10", binary.getString(0));
                assertTrue(extra.moveToFirst()); assertEquals("preserve", extra.getString(0));
                assertTrue(integrity.moveToFirst()); assertEquals("ok", integrity.getString(0)); assertFalse(integrity.moveToNext());
            }
        }
        File missing = new File(root, "missing/novel-helper/.anh-fsdb/tracking.db");
        assertNotNull(callResult(tracking, "optimize", options(missing)).error); assertFalse(missing.exists());
        assertNotNull(callResult(tracking, "optimize", options(new File(root, "wrong.db"))).error);
        assertFalse(new File(root, "wrong.db").exists());
    }

    private static class ObservedWatch extends NativeWorkspaceWatchPlugin {
        final LinkedBlockingQueue<JSObject> changes = new LinkedBlockingQueue<>();
        @Override protected void notifyListeners(String event, JSObject data) { if (event.equals("change")) changes.add(data); }
        void close() { handleOnDestroy(); }
        void expectPath(String path) throws Exception {
            long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
            while (System.nanoTime() < until) {
                JSObject change = changes.poll(until - System.nanoTime(), TimeUnit.NANOSECONDS);
                if (change != null && path.equals(change.getString("path"))) return;
            }
            fail("Missing real FileObserver event: " + path);
        }
    }

    @Test public void nativeWatcherFollowsNewDirectoriesAndStops() throws Exception {
        File watched = new File(root, "watched");
        assertTrue(new File(watched, "Chapters").mkdirs());
        ObservedWatch watch = new ObservedWatch();
        try {
            call(watch, "start", options(watched).put("id", "writing"));
            write(new File(watched, "Chapters/灵感.md"), "手机灵感😀");
            watch.expectPath("Chapters/灵感.md");
            assertTrue(new File(watched, "new").mkdirs()); watch.expectPath("new");
            // An executor barrier lets the directory CREATE event finish reconciliation.
            call(watch, "stop", new JSObject().put("id", "barrier-only"));
            write(new File(watched, "new/接续.md"), "接续"); watch.expectPath("new/接续.md");
            call(watch, "stop", new JSObject().put("id", "writing"));
            watch.changes.clear();
            write(new File(watched, "Chapters/已停止.md"), "stop");
            assertNull(watch.changes.poll(300, TimeUnit.MILLISECONDS));
        } finally { watch.close(); }
    }
}
