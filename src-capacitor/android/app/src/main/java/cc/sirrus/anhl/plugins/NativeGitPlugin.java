package cc.sirrus.anhl.plugins;

import android.os.Environment;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.eclipse.jgit.api.AddCommand;
import org.eclipse.jgit.api.CheckoutCommand;
import org.eclipse.jgit.api.FetchCommand;
import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.api.ResetCommand;
import org.eclipse.jgit.api.RmCommand;
import org.eclipse.jgit.api.Status;
import org.eclipse.jgit.diff.DiffEntry;
import org.eclipse.jgit.diff.DiffFormatter;
import org.eclipse.jgit.dircache.DirCache;
import org.eclipse.jgit.dircache.DirCacheEntry;
import org.eclipse.jgit.lib.BranchTrackingStatus;
import org.eclipse.jgit.lib.Constants;
import org.eclipse.jgit.lib.ObjectId;
import org.eclipse.jgit.lib.ObjectLoader;
import org.eclipse.jgit.lib.ObjectReader;
import org.eclipse.jgit.lib.Ref;
import org.eclipse.jgit.lib.Repository;
import org.eclipse.jgit.revwalk.RevCommit;
import org.eclipse.jgit.revwalk.RevWalk;
import org.eclipse.jgit.storage.file.FileBasedConfig;
import org.eclipse.jgit.storage.file.FileRepositoryBuilder;
import org.eclipse.jgit.transport.CredentialsProvider;
import org.eclipse.jgit.transport.RefSpec;
import org.eclipse.jgit.transport.UsernamePasswordCredentialsProvider;
import org.eclipse.jgit.treewalk.AbstractTreeIterator;
import org.eclipse.jgit.treewalk.CanonicalTreeParser;
import org.eclipse.jgit.treewalk.EmptyTreeIterator;
import org.eclipse.jgit.treewalk.TreeWalk;
import org.eclipse.jgit.util.FS;
import org.eclipse.jgit.util.io.DisabledOutputStream;

import java.io.File;
import java.io.FileInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

@CapacitorPlugin(name = "NativeGit")
public class NativeGitPlugin extends Plugin {
  private interface GitAction {
    JSObject run() throws Exception;
  }

  private void execute(PluginCall call, GitAction action) {
    new Thread(() -> {
      try {
        call.resolve(action.run());
      } catch (Exception error) {
        call.reject(safeMessage(error), error);
      }
    }, "anh-native-git").start();
  }

  /** App-wide Git identity is private to this Android app, never an invented system Git installation. */
  private FileBasedConfig appGitConfig() throws Exception {
    FileBasedConfig config = new FileBasedConfig(new File(getContext().getFilesDir(), "gitconfig"), FS.DETECTED);
    config.load();
    return config;
  }

  private String identityValue(org.eclipse.jgit.lib.Config config, String key) {
    String value = config.getString("user", null, key);
    return value == null ? "" : value;
  }

  @PluginMethod
  public void identity(PluginCall call) {
    execute(call, () -> {
      File root = call.getString("path") == null ? null : workspace(call);
      FileBasedConfig global = appGitConfig();
      JSObject result = new JSObject();
      boolean hasRepo = root != null && new File(root, ".git").exists();
      result.put("version", "JGit");
      result.put("installed", true);
      result.put("hasRepo", hasRepo);
      result.put("globalName", identityValue(global, "name"));
      result.put("globalEmail", identityValue(global, "email"));
      result.put("globalScopeLabel", "此设备的 ANH Lite");
      String name = "", email = "";
      if (hasRepo) {
        try (Repository repository = openRepository(root)) {
          name = identityValue(repository.getConfig(), "name");
          email = identityValue(repository.getConfig(), "email");
        }
      }
      result.put("localName", name);
      result.put("localEmail", email);
      return result;
    });
  }

  @PluginMethod
  public void configureIdentity(PluginCall call) {
    execute(call, () -> {
      String name = required(call, "name"), email = required(call, "email"), scope = required(call, "scope");
      if (!email.matches(".+@.+") || (name + email).matches("(?s).*[\\r\\n\\x00].*")) {
        throw new IllegalArgumentException("请填写有效的 Git 用户名和邮箱");
      }
      if ("local".equals(scope)) {
        File root = workspace(call);
        try (Repository repository = openRepository(root)) {
          org.eclipse.jgit.lib.StoredConfig config = repository.getConfig();
          config.setString("user", null, "name", name);
          config.setString("user", null, "email", email);
          config.save();
        }
      } else if ("global".equals(scope)) {
        FileBasedConfig config = appGitConfig();
        config.setString("user", null, "name", name);
        config.setString("user", null, "email", email);
        config.save();
      } else {
        throw new IllegalArgumentException("Git 身份作用域必须为 local 或 global");
      }
      return new JSObject();
    });
  }

  @PluginMethod
  public void status(PluginCall call) {
    execute(call, () -> {
      try (Repository repository = openRepository(workspace(call)); Git git = new Git(repository)) {
        return statusPayload(repository, git.status().call());
      }
    });
  }

  @PluginMethod
  public void init(PluginCall call) {
    execute(call, () -> {
      File workspace = workspace(call);
      String branch = value(call, "branch", "main");
      try (Git git = Git.init().setDirectory(workspace).setInitialBranch(branch).call()) {
        configureRemote(git.getRepository(), call.getString("remoteUrl"));
        return statusPayload(git.getRepository(), git.status().call());
      }
    });
  }

  @PluginMethod
  public void cloneRepository(PluginCall call) {
    execute(call, () -> {
      File workspace = workspace(call);
      String remoteUrl = required(call, "remoteUrl");
      ensureCloneTarget(workspace);
      CredentialsProvider credentials = credentials(call.getString("token"));
      org.eclipse.jgit.api.CloneCommand command = Git.cloneRepository().setURI(remoteUrl).setDirectory(workspace);
      String branch = call.getString("branch");
      if (branch != null && !branch.trim().isEmpty()) command.setBranch(branch.trim()).setBranchesToClone(Collections.singleton("refs/heads/" + branch.trim()));
      if (credentials != null) command.setCredentialsProvider(credentials);
      try (Git git = command.call()) {
        return statusPayload(git.getRepository(), git.status().call());
      }
    });
  }

  @PluginMethod
  public void stage(PluginCall call) {
    execute(call, () -> {
      File root = workspace(call);
      List<String> paths = stringList(call, "paths");
      try (Repository repository = openRepository(root); Git git = new Git(repository)) {
        if (paths.isEmpty()) {
          git.add().addFilepattern(".").call();
          git.add().setUpdate(true).addFilepattern(".").call();
        } else {
          AddCommand addExisting = git.add();
          AddCommand addDeleted = git.add().setUpdate(true);
          boolean hasExisting = false;
          boolean hasDeleted = false;
          for (String raw : paths) {
            String normalized = normalizeRelativeGitPath(raw);
            if (new File(root, normalized).exists()) {
              addExisting.addFilepattern(normalized);
              hasExisting = true;
            } else {
              addDeleted.addFilepattern(normalized);
              hasDeleted = true;
            }
          }
          if (hasExisting) addExisting.call();
          if (hasDeleted) addDeleted.call();
        }
        return statusPayload(repository, git.status().call());
      }
    });
  }

  @PluginMethod
  public void unstage(PluginCall call) {
    execute(call, () -> {
      File root = workspace(call);
      List<String> paths = stringList(call, "paths");
      try (Repository repository = openRepository(root); Git git = new Git(repository)) {
        boolean hasHead = repository.resolve(Constants.HEAD) != null;
        if (hasHead) {
          ResetCommand reset = git.reset();
          if (paths.isEmpty()) {
            reset.setRef(Constants.HEAD);
          } else {
            for (String raw : paths) reset.addPath(normalizeRelativeGitPath(raw));
          }
          reset.call();
        } else {
          Status current = git.status().call();
          List<String> targets = paths.isEmpty() ? new ArrayList<>(current.getAdded()) : paths;
          if (!targets.isEmpty()) {
            RmCommand rm = git.rm().setCached(true);
            for (String raw : targets) rm.addFilepattern(normalizeRelativeGitPath(raw));
            rm.call();
          }
        }
        return statusPayload(repository, git.status().call());
      }
    });
  }

  @PluginMethod
  public void discard(PluginCall call) {
    execute(call, () -> {
      File root = workspace(call);
      List<String> paths = stringList(call, "paths");
      if (paths.isEmpty()) throw new IllegalArgumentException("缺少需要放弃更改的文件路径");
      try (Repository repository = openRepository(root); Git git = new Git(repository)) {
        Status current = git.status().call();
        Set<String> untracked = current.getUntracked();
        List<String> checkoutPaths = new ArrayList<>();
        for (String raw : paths) {
          String normalized = normalizeRelativeGitPath(raw);
          if (untracked.contains(normalized)) {
            File target = resolveInsideWorkspace(root, normalized);
            if (target.exists()) deleteRecursively(target);
          } else {
            checkoutPaths.add(normalized);
          }
        }
        if (!checkoutPaths.isEmpty()) {
          CheckoutCommand checkout = git.checkout();
          for (String p : checkoutPaths) checkout.addPath(p);
          checkout.call();
        }
        return statusPayload(repository, git.status().call());
      }
    });
  }

  @PluginMethod
  public void diff(PluginCall call) {
    execute(call, () -> {
      File root = workspace(call);
      String filePath = normalizeRelativeGitPath(required(call, "filePath"));
      boolean staged = Boolean.TRUE.equals(call.getBoolean("staged", false));
      try (Repository repository = openRepository(root)) {
        ObjectId headId = repository.resolve(Constants.HEAD);
        String original;
        String modified;
        String originalLabel;
        String modifiedLabel;
        if (staged) {
          original = headId == null ? "" : readCommitBlobText(repository, headId, filePath);
          modified = readIndexBlobText(repository, filePath);
          originalLabel = "HEAD";
          modifiedLabel = "已暂存 (Index)";
        } else {
          String indexText = readIndexBlobText(repository, filePath);
          if (indexText != null) {
            original = indexText;
            originalLabel = "Index";
          } else {
            original = headId == null ? "" : readCommitBlobText(repository, headId, filePath);
            originalLabel = "HEAD";
          }
          modified = readWorkdirText(root, filePath);
          modifiedLabel = "工作区";
        }
        JSObject result = new JSObject();
        result.put("path", filePath);
        result.put("staged", staged);
        result.put("original", original == null ? "" : original);
        result.put("modified", modified == null ? "" : modified);
        result.put("originalLabel", originalLabel);
        result.put("modifiedLabel", modifiedLabel);
        return result;
      }
    });
  }

  @PluginMethod
  public void commitFiles(PluginCall call) {
    execute(call, () -> {
      File root = workspace(call);
      String oidStr = required(call, "oid");
      try (Repository repository = openRepository(root); RevWalk revWalk = new RevWalk(repository)) {
        ObjectId commitId = repository.resolve(oidStr);
        if (commitId == null) throw new IllegalArgumentException("未找到提交: " + oidStr);
        RevCommit commit = revWalk.parseCommit(commitId);
        RevCommit parent = commit.getParentCount() > 0 ? revWalk.parseCommit(commit.getParent(0).getId()) : null;
        JSArray files = new JSArray();
        try (ObjectReader reader = repository.newObjectReader();
             DiffFormatter formatter = new DiffFormatter(DisabledOutputStream.INSTANCE)) {
          formatter.setRepository(repository);
          AbstractTreeIterator oldTree = parent == null ? new EmptyTreeIterator() : createTreeIterator(reader, parent.getTree().getId());
          AbstractTreeIterator newTree = createTreeIterator(reader, commit.getTree().getId());
          List<DiffEntry> diffs = formatter.scan(oldTree, newTree);
          diffs.sort(Comparator.comparing(entry -> entry.getChangeType() == DiffEntry.ChangeType.DELETE ? entry.getOldPath() : entry.getNewPath()));
          for (DiffEntry entry : diffs) {
            JSObject item = new JSObject();
            String status;
            String entryPath;
            if (entry.getChangeType() == DiffEntry.ChangeType.ADD) {
              status = "A";
              entryPath = entry.getNewPath();
            } else if (entry.getChangeType() == DiffEntry.ChangeType.DELETE) {
              status = "D";
              entryPath = entry.getOldPath();
            } else {
              status = "M";
              entryPath = entry.getNewPath();
            }
            item.put("path", entryPath);
            item.put("status", status);
            files.put(item);
          }
        }
        JSObject result = new JSObject();
        String fullOid = commit.getName();
        result.put("oid", fullOid);
        result.put("shortOid", fullOid.substring(0, Math.min(7, fullOid.length())));
        result.put("parentOid", parent == null ? JSObject.NULL : parent.getName());
        result.put("message", commit.getFullMessage().trim());
        result.put("author", commit.getAuthorIdent().getName());
        result.put("email", commit.getAuthorIdent().getEmailAddress());
        result.put("timestamp", commit.getAuthorIdent().getWhen().getTime());
        result.put("files", files);
        return result;
      }
    });
  }

  @PluginMethod
  public void commitFileDiff(PluginCall call) {
    execute(call, () -> {
      File root = workspace(call);
      String oidStr = required(call, "oid");
      String parentOidStr = call.getString("parentOid");
      String filePath = normalizeRelativeGitPath(required(call, "filePath"));
      try (Repository repository = openRepository(root); RevWalk revWalk = new RevWalk(repository)) {
        ObjectId commitId = repository.resolve(oidStr);
        if (commitId == null) throw new IllegalArgumentException("未找到提交: " + oidStr);
        RevCommit commit = revWalk.parseCommit(commitId);
        ObjectId parentId = null;
        if (parentOidStr != null && !parentOidStr.trim().isEmpty()) {
          parentId = repository.resolve(parentOidStr.trim());
        } else if (commit.getParentCount() > 0) {
          parentId = commit.getParent(0).getId();
        }
        String original = parentId == null ? "" : readCommitBlobText(repository, parentId, filePath);
        String modified = readCommitBlobText(repository, commitId, filePath);
        String shortOid = commit.getName().substring(0, Math.min(7, commit.getName().length()));
        String parentLabel = parentId == null ? "空树" : parentId.getName().substring(0, Math.min(7, parentId.getName().length()));
        JSObject result = new JSObject();
        result.put("path", filePath);
        result.put("staged", false);
        result.put("original", original == null ? "" : original);
        result.put("modified", modified == null ? "" : modified);
        result.put("originalLabel", parentLabel);
        result.put("modifiedLabel", shortOid);
        return result;
      }
    });
  }

  @PluginMethod
  public void checkout(PluginCall call) {
    execute(call, () -> {
      File root = workspace(call);
      String branch = required(call, "branch");
      boolean create = Boolean.TRUE.equals(call.getBoolean("create", false));
      try (Repository repository = openRepository(root); Git git = new Git(repository)) {
        git.checkout().setName(branch).setCreateBranch(create).call();
        return statusPayload(repository, git.status().call());
      }
    });
  }

  @PluginMethod
  public void fetch(PluginCall call) {
    execute(call, () -> {
      File root = workspace(call);
      try (Repository repository = openRepository(root); Git git = new Git(repository)) {
        configureRemote(repository, call.getString("remoteUrl"));
        CredentialsProvider credentials = credentials(call.getString("token"));
        FetchCommand command = git.fetch().setRemote("origin").setRemoveDeletedRefs(true);
        if (credentials != null) command.setCredentialsProvider(credentials);
        command.call();
        return statusPayload(repository, git.status().call());
      }
    });
  }

  @PluginMethod
  public void commit(PluginCall call) {
    execute(call, () -> {
      try (Repository repository = openRepository(workspace(call)); Git git = new Git(repository)) {
        if (!git.status().call().getConflicting().isEmpty()) throw new IllegalStateException("存在 Git 冲突，请先处理后再提交");
        boolean stagedOnly = Boolean.TRUE.equals(call.getBoolean("stagedOnly", false));
        if (!stagedOnly) {
          git.add().addFilepattern(".").call();
          git.add().setUpdate(true).addFilepattern(".").call();
        }
        Status status = git.status().call();
        boolean hasStaged = !status.getAdded().isEmpty() || !status.getChanged().isEmpty() || !status.getRemoved().isEmpty();
        if (stagedOnly ? !hasStaged : !status.hasUncommittedChanges()) {
          if (Boolean.TRUE.equals(call.getBoolean("requireChanges", false))) throw new IllegalStateException("没有需要创建初始提交的变更");
          return statusPayload(repository, status);
        }
        FileBasedConfig global = appGitConfig();
        String configuredName = identityValue(repository.getConfig(), "name");
        String configuredEmail = identityValue(repository.getConfig(), "email");
        if (configuredName.isEmpty()) configuredName = identityValue(global, "name");
        if (configuredEmail.isEmpty()) configuredEmail = identityValue(global, "email");
        String name = value(call, "authorName", configuredName.isEmpty() ? "ANH Lite" : configuredName);
        String email = value(call, "authorEmail", configuredEmail.isEmpty() ? "anh-lite@local" : configuredEmail);
        String message = value(call, "message", "Sync from ANH Lite");
        git.commit().setMessage(message).setAuthor(name, email).setCommitter(name, email).call();
        return statusPayload(repository, git.status().call());
      }
    });
  }

  @PluginMethod
  public void pull(PluginCall call) {
    execute(call, () -> {
      try (Repository repository = openRepository(workspace(call)); Git git = new Git(repository)) {
        Status before = git.status().call();
        if (!before.isClean()) throw new IllegalStateException("工作区存在未提交变更，请先提交后再拉取");
        configureRemote(repository, call.getString("remoteUrl"));
        CredentialsProvider credentials = credentials(call.getString("token"));
        org.eclipse.jgit.api.PullCommand command = git.pull().setRemote("origin");
        String branch = call.getString("branch");
        if (branch != null && !branch.trim().isEmpty()) command.setRemoteBranchName(branch.trim());
        if (credentials != null) command.setCredentialsProvider(credentials);
        org.eclipse.jgit.api.PullResult result = command.call();
        if (!result.isSuccessful()) throw new IllegalStateException("Git pull 未完成: " + result);
        return statusPayload(repository, git.status().call());
      }
    });
  }

  @PluginMethod
  public void push(PluginCall call) {
    execute(call, () -> {
      try (Repository repository = openRepository(workspace(call)); Git git = new Git(repository)) {
        Status before = git.status().call();
        if (!before.isClean()) throw new IllegalStateException("工作区存在未提交变更，请先提交后再推送");
        configureRemote(repository, call.getString("remoteUrl"));
        CredentialsProvider credentials = credentials(call.getString("token"));
        String branch = currentBranch(repository);
        org.eclipse.jgit.api.PushCommand command = git.push().setRemote("origin").setRefSpecs(new RefSpec("refs/heads/" + branch + ":refs/heads/" + branch));
        if (credentials != null) command.setCredentialsProvider(credentials);
        for (org.eclipse.jgit.transport.PushResult result : command.call()) {
          result.getRemoteUpdates().forEach(update -> {
            org.eclipse.jgit.transport.RemoteRefUpdate.Status status = update.getStatus();
            if (status != org.eclipse.jgit.transport.RemoteRefUpdate.Status.OK
              && status != org.eclipse.jgit.transport.RemoteRefUpdate.Status.UP_TO_DATE) {
              throw new IllegalStateException("Git push 失败: " + status);
            }
          });
        }
        return statusPayload(repository, git.status().call());
      }
    });
  }

  private File workspace(PluginCall call) throws Exception {
    String path = required(call, "path").replace('\\', '/');
    File externalRoot = Environment.getExternalStorageDirectory().getCanonicalFile();
    File appExternal = getContext().getExternalFilesDir(null);
    File appExternalRoot = appExternal == null ? null : appExternal.getCanonicalFile();
    File appInternalRoot = getContext().getFilesDir().getCanonicalFile();
    File target = new File(path);
    if (!target.isAbsolute()) target = new File(externalRoot, path);
    target = target.getCanonicalFile();
    boolean allowed = isWithinRoot(target, externalRoot)
      || (appExternalRoot != null && isWithinRoot(target, appExternalRoot))
      || isWithinRoot(target, appInternalRoot);
    if (!allowed) {
      throw new SecurityException("工作区必须位于已授权的外部存储目录");
    }
    if (!target.exists()) throw new IllegalStateException("工作区目录不存在");
    if (!target.isDirectory()) throw new IllegalArgumentException("工作区路径不是目录");
    return target;
  }

  private boolean isWithinRoot(File target, File root) {
    return target.equals(root) || target.getPath().startsWith(root.getPath() + File.separator);
  }

  private File resolveInsideWorkspace(File root, String relativePath) throws Exception {
    File target = new File(root, relativePath).getCanonicalFile();
    if (!isWithinRoot(target, root)) {
      throw new SecurityException("非法的文件路径: " + relativePath);
    }
    return target;
  }

  private void deleteRecursively(File file) {
    if (file.isDirectory()) {
      File[] children = file.listFiles();
      if (children != null) {
        for (File child : children) deleteRecursively(child);
      }
    }
    //noinspection ResultOfMethodCallIgnored
    file.delete();
  }

  private String normalizeRelativeGitPath(String raw) {
    String normalized = raw.trim().replace('\\', '/').replaceAll("^/+", "");
    if (normalized.isEmpty() || normalized.equals("..") || normalized.startsWith("../") || normalized.contains("/../")) {
      throw new IllegalArgumentException("无效的 Git 文件路径: " + raw);
    }
    return normalized;
  }

  private List<String> stringList(PluginCall call, String key) {
    JSArray arr = call.getArray(key);
    List<String> list = new ArrayList<>();
    if (arr == null) return list;
    for (int i = 0; i < arr.length(); i++) {
      String item = arr.optString(i, "").trim();
      if (!item.isEmpty()) list.add(item);
    }
    return list;
  }

  private Repository openRepository(File workspace) throws Exception {
    File gitDir = new File(workspace, ".git");
    if (!gitDir.isDirectory()) throw new IllegalStateException("当前目录不含 .git 仓库目录；暂不支持 worktree 的 .git 指针文件");
    return new FileRepositoryBuilder().setGitDir(gitDir).setWorkTree(workspace).setMustExist(true).build();
  }

  private void ensureCloneTarget(File workspace) {
    String[] entries = workspace.list();
    if (entries != null && entries.length > 0) throw new IllegalStateException("克隆目标目录必须为空");
  }

  private void configureRemote(Repository repository, String remoteUrl) throws Exception {
    if (remoteUrl == null || remoteUrl.trim().isEmpty()) return;
    org.eclipse.jgit.lib.StoredConfig config = repository.getConfig();
    config.setString("remote", "origin", "url", remoteUrl.trim());
    config.setString("remote", "origin", "fetch", "+refs/heads/*:refs/remotes/origin/*");
    config.save();
  }

  private CredentialsProvider credentials(String token) {
    if (token == null || token.isEmpty()) return null;
    return new UsernamePasswordCredentialsProvider("git", token);
  }

  private AbstractTreeIterator createTreeIterator(ObjectReader reader, ObjectId treeId) throws Exception {
    CanonicalTreeParser parser = new CanonicalTreeParser();
    parser.reset(reader, treeId);
    return parser;
  }

  private String readCommitBlobText(Repository repository, ObjectId commitId, String filePath) throws Exception {
    try (RevWalk revWalk = new RevWalk(repository)) {
      RevCommit commit = revWalk.parseCommit(commitId);
      try (TreeWalk treeWalk = TreeWalk.forPath(repository, filePath, commit.getTree())) {
        if (treeWalk == null) return "";
        ObjectLoader loader = repository.open(treeWalk.getObjectId(0));
        return new String(loader.getBytes(), StandardCharsets.UTF_8);
      }
    }
  }

  private String readIndexBlobText(Repository repository, String filePath) throws Exception {
    DirCache cache = repository.readDirCache();
    DirCacheEntry entry = cache.getEntry(filePath);
    if (entry == null) return null;
    ObjectLoader loader = repository.open(entry.getObjectId());
    return new String(loader.getBytes(), StandardCharsets.UTF_8);
  }

  private String readWorkdirText(File root, String filePath) throws Exception {
    File file = resolveInsideWorkspace(root, filePath);
    if (!file.isFile()) return "";
    try (FileInputStream in = new FileInputStream(file); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
      byte[] buffer = new byte[8192];
      int count;
      while ((count = in.read(buffer)) != -1) out.write(buffer, 0, count);
      return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
  }

  private JSArray buildChangeList(Map<String, String> entries) {
    JSArray array = new JSArray();
    for (Map.Entry<String, String> entry : entries.entrySet()) {
      JSObject obj = new JSObject();
      obj.put("path", entry.getKey());
      obj.put("status", entry.getValue());
      array.put(obj);
    }
    return array;
  }

  private JSObject statusPayload(Repository repository, Status status) throws Exception {
    String branch = currentBranch(repository);
    boolean hasHead = repository.resolve(Constants.HEAD) != null;
    BranchTrackingStatus tracking = BranchTrackingStatus.of(repository, branch);
    int ahead = tracking == null ? 0 : tracking.getAheadCount();
    int behind = tracking == null ? 0 : tracking.getBehindCount();

    Set<String> conflicts = new LinkedHashSet<>(status.getConflicting());
    Set<String> changed = new LinkedHashSet<>();
    changed.addAll(status.getAdded());
    changed.addAll(status.getChanged());
    changed.addAll(status.getModified());
    changed.addAll(status.getRemoved());
    changed.addAll(status.getMissing());
    changed.addAll(status.getUntracked());
    changed.addAll(conflicts);

    Map<String, String> stagedMap = new TreeMap<>();
    for (String p : status.getAdded()) if (!conflicts.contains(p)) stagedMap.put(p, "A");
    for (String p : status.getChanged()) if (!conflicts.contains(p)) stagedMap.put(p, "M");
    for (String p : status.getRemoved()) if (!conflicts.contains(p)) stagedMap.put(p, "D");

    Map<String, String> unstagedMap = new TreeMap<>();
    for (String p : status.getModified()) if (!conflicts.contains(p)) unstagedMap.put(p, "M");
    for (String p : status.getMissing()) if (!conflicts.contains(p)) unstagedMap.put(p, "D");
    for (String p : status.getUntracked()) if (!conflicts.contains(p)) unstagedMap.put(p, "U");

    Set<String> branchNames = new LinkedHashSet<>();
    try (Git git = new Git(repository)) {
      for (Ref ref : git.branchList().call()) {
        branchNames.add(Repository.shortenRefName(ref.getName()));
      }
      if (!branch.isEmpty()) branchNames.add(branch);
    }

    JSArray remotes = new JSArray();
    for (String remoteName : repository.getConfig().getSubsections("remote")) {
      String remoteUrl = repository.getConfig().getString("remote", remoteName, "url");
      if (remoteUrl != null && !remoteUrl.trim().isEmpty()) {
        JSObject remoteObj = new JSObject();
        remoteObj.put("name", remoteName);
        remoteObj.put("url", remoteUrl.trim());
        remotes.put(remoteObj);
      }
    }

    JSArray recentCommits = new JSArray();
    if (hasHead) {
      try (Git git = new Git(repository)) {
        for (RevCommit commit : git.log().setMaxCount(30).call()) {
          String fullOid = commit.getName();
          JSObject c = new JSObject();
          c.put("oid", fullOid);
          c.put("shortOid", fullOid.substring(0, Math.min(7, fullOid.length())));
          c.put("message", commit.getShortMessage());
          c.put("author", commit.getAuthorIdent().getName());
          c.put("timestamp", commit.getAuthorIdent().getWhen().getTime());
          recentCommits.put(c);
        }
      } catch (Exception ignored) {
        // Unborn or shallow log errors should never break status reporting.
      }
    }

    JSObject result = new JSObject();
    result.put("repository", true);
    result.put("hasHead", hasHead);
    result.put("configured", repository.getConfig().getString("remote", "origin", "url") != null);
    result.put("branch", branch);
    result.put("ahead", ahead);
    result.put("behind", behind);
    result.put("diverged", ahead > 0 && behind > 0);
    result.put("changed", changed.size());
    result.put("clean", status.isClean());
    result.put("files", new JSArray(changed.toArray(new String[0])));
    result.put("staged", buildChangeList(stagedMap));
    result.put("unstaged", buildChangeList(unstagedMap));
    result.put("conflicts", new JSArray(conflicts.toArray(new String[0])));
    result.put("branches", new JSArray(branchNames.toArray(new String[0])));
    result.put("remotes", remotes);
    result.put("recentCommits", recentCommits);
    return result;
  }

  private String currentBranch(Repository repository) throws Exception {
    String branch = repository.getBranch();
    return branch == null || branch.isEmpty() ? "main" : branch;
  }

  private String required(PluginCall call, String name) {
    String value = call.getString(name);
    if (value == null || value.trim().isEmpty()) throw new IllegalArgumentException("缺少 " + name);
    return value.trim();
  }

  private String value(PluginCall call, String name, String fallback) {
    String value = call.getString(name);
    return value == null || value.trim().isEmpty() ? fallback : value.trim();
  }

  private String safeMessage(Exception error) {
    String message = error.getMessage();
    if (message == null || message.trim().isEmpty()) message = error.getClass().getSimpleName();
    return message.replaceAll("(?i)(token|password)=?[^\\s,;]+", "$1=[REDACTED]");
  }
}
