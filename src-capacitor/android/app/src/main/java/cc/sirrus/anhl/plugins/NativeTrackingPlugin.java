package cc.sirrus.anhl.plugins;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** System SQLite, using Code's actual workspace database (no private mirror). */
@CapacitorPlugin(name = "NativeTracking")
public class NativeTrackingPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private File target(PluginCall call) throws Exception {
        String path = call.getString("path");
        if (path == null || !new File(path).isAbsolute()) throw new Exception("SQLite requires an absolute workspace path");
        File file = new File(path).getCanonicalFile();
        if (!file.getPath().replace('\\', '/').endsWith("/novel-helper/.anh-fsdb/tracking.db")) {
            throw new Exception("Invalid Code tracking database path");
        }
        return file;
    }

    private JSONArray query(SQLiteDatabase db, JSONArray queries) throws Exception {
        JSONArray results = new JSONArray();
        for (int i = 0; i < queries.length(); i++) {
            JSONObject statement = queries.getJSONObject(i);
            JSONArray rows = new JSONArray();
            try (Cursor cursor = db.rawQuery(statement.getString("sql"), null)) {
                while (cursor.moveToNext()) {
                    JSONObject row = new JSONObject();
                    for (int c = 0; c < cursor.getColumnCount(); c++) {
                        Object value;
                        switch (cursor.getType(c)) {
                            case Cursor.FIELD_TYPE_NULL: value = JSONObject.NULL; break;
                            case Cursor.FIELD_TYPE_INTEGER: value = cursor.getLong(c); break;
                            case Cursor.FIELD_TYPE_FLOAT: value = cursor.getDouble(c); break;
                            case Cursor.FIELD_TYPE_STRING: value = cursor.getString(c); break;
                            default: throw new Exception("Unexpected binary column in tracking data");
                        }
                        row.put(cursor.getColumnName(c), value);
                    }
                    rows.put(row);
                }
            }
            results.put(rows);
        }
        return results;
    }

    private boolean equal(Object left, Object right) throws Exception {
        if (left instanceof JSONArray && right instanceof JSONArray) {
            JSONArray a = (JSONArray) left, b = (JSONArray) right;
            if (a.length() != b.length()) return false;
            for (int i = 0; i < a.length(); i++) if (!equal(a.get(i), b.get(i))) return false;
            return true;
        }
        if (left instanceof JSONObject && right instanceof JSONObject) {
            JSONObject a = (JSONObject) left, b = (JSONObject) right;
            if (a.length() != b.length()) return false;
            Iterator<String> keys = a.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                if (!b.has(key) || !equal(a.get(key), b.get(key))) return false;
            }
            return true;
        }
        if (left instanceof Number && right instanceof Number) return ((Number) left).doubleValue() == ((Number) right).doubleValue();
        return left.equals(right);
    }

    private void checkpoint(SQLiteDatabase db) throws Exception {
        try (Cursor cursor = db.rawQuery("PRAGMA wal_checkpoint(TRUNCATE)", null)) {
            if (cursor.moveToFirst() && cursor.getInt(0) != 0) throw new Exception("SQLite is busy; close other writers before Git sync");
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        executor.execute(() -> {
            try {
                File file = target(call);
                JSONArray queries = call.getArray("queries");
                JSONArray rows;
                if (!file.exists()) {
                    rows = new JSONArray();
                    for (int i = 0; i < queries.length(); i++) rows.put(new JSONArray());
                } else {
                    try (SQLiteDatabase db = SQLiteDatabase.openDatabase(file.getPath(), null, SQLiteDatabase.OPEN_READONLY)) {
                        // A consistent read snapshot across all tables, including committed WAL data.
                        db.execSQL("BEGIN");
                        try { rows = query(db, queries); }
                        finally { db.execSQL("ROLLBACK"); }
                    }
                }
                JSObject result = new JSObject();
                result.put("rows", rows);
                call.resolve(result);
            } catch (Exception error) { call.reject(error.getMessage(), error); }
        });
    }

    @PluginMethod
    public void commit(PluginCall call) {
        executor.execute(() -> {
            try {
                File file = target(call);
                if (!file.getParentFile().isDirectory() && !file.getParentFile().mkdirs()) throw new Exception("Cannot create database directory");
                try (SQLiteDatabase db = SQLiteDatabase.openOrCreateDatabase(file, null)) {
                    db.beginTransaction();
                    try {
                        for (String sql : call.getString("schema", "").split(";")) if (!sql.trim().isEmpty()) db.execSQL(sql);
                        if (!equal(query(db, call.getArray("queries")), call.getArray("expected"))) {
                            throw new Exception("SQLite 已被其他程序修改，请刷新后重试");
                        }
                        JSONArray statements = call.getArray("statements");
                        for (int i = 0; i < statements.length(); i++) {
                            JSONObject statement = statements.getJSONObject(i);
                            JSONArray values = statement.optJSONArray("params");
                            Object[] args = new Object[values == null ? 0 : values.length()];
                            for (int p = 0; p < args.length; p++) args[p] = values.isNull(p) ? null : values.get(p);
                            db.execSQL(statement.getString("sql"), args);
                        }
                        db.setTransactionSuccessful();
                    } finally { db.endTransaction(); }
                    // Do not report a successfully committed transaction as failed if another
                    // reader delays checkpoint. Git explicitly requires a successful checkpoint.
                }
                call.resolve();
            } catch (Exception error) { call.reject(error.getMessage(), error); }
        });
    }

    @PluginMethod
    public void optimize(PluginCall call) {
        executor.execute(() -> {
            try {
                File file = target(call);
                if (!file.isFile()) throw new Exception("SQLite database does not exist");
                try (SQLiteDatabase db = SQLiteDatabase.openDatabase(file.getPath(), null, SQLiteDatabase.OPEN_READWRITE)) {
                    JSONArray queries = call.getArray("queries"), expected = call.getArray("expected");
                    // A reserved lock makes the initial comparison a consistent snapshot.
                    db.execSQL("BEGIN IMMEDIATE");
                    try {
                        integrity(db);
                        if (!equal(query(db, queries), expected)) throw new Exception("SQLite 已被其他程序修改，请刷新后重试");
                    } finally { db.execSQL("ROLLBACK"); }
                    // VACUUM manages its own transaction and cannot run inside BEGIN.
                    db.execSQL("VACUUM");
                    db.execSQL("ANALYZE");
                    integrity(db);
                    if (!equal(query(db, queries), expected)) throw new Exception("优化期间 SQLite 数据发生变化，请刷新后检查数据库");
                    checkpoint(db);
                }
                call.resolve();
            } catch (Exception error) { call.reject(error.getMessage(), error); }
        });
    }

    private void integrity(SQLiteDatabase db) throws Exception {
        try (Cursor cursor = db.rawQuery("PRAGMA integrity_check", null)) {
            if (!cursor.moveToFirst() || !"ok".equals(cursor.getString(0)) || cursor.moveToNext()) {
                throw new Exception("SQLite 完整性检查失败，取消优化");
            }
        }
    }

    @PluginMethod
    public void checkpoint(PluginCall call) {
        executor.execute(() -> {
            try {
                File file = target(call);
                if (file.exists()) {
                    try (SQLiteDatabase db = SQLiteDatabase.openDatabase(file.getPath(), null, SQLiteDatabase.OPEN_READWRITE)) { checkpoint(db); }
                }
                call.resolve();
            } catch (Exception error) { call.reject(error.getMessage(), error); }
        });
    }

    @Override protected void handleOnDestroy() { executor.shutdown(); }
}
