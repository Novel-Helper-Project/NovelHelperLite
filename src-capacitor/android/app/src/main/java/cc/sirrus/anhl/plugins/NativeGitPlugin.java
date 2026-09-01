package cc.sirrus.anhl.plugins;

import android.os.Environment;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.api.Status;
import org.eclipse.jgit.lib.BranchTrackingStatus;
import org.eclipse.jgit.lib.Repository;
import org.eclipse.jgit.storage.file.FileRepositoryBuilder;
import org.eclipse.jgit.transport.CredentialsProvider;
import org.eclipse.jgit.transport.RefSpec;
import org.eclipse.jgit.transport.UsernamePasswordCredentialsProvider;

import java.io.File;
import java.util.LinkedHashSet;
import java.util.Collections;
import java.util.Set;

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
  public void commit(PluginCall call) {
    execute(call, () -> {
      try (Repository repository = openRepository(workspace(call)); Git git = new Git(repository)) {
        git.add().addFilepattern(".").call();
        git.add().setUpdate(true).addFilepattern(".").call();
        Status status = git.status().call();
        if (!status.hasUncommittedChanges()) return statusPayload(repository, status);
        String name = value(call, "authorName", "ANH Lite");
        String email = value(call, "authorEmail", "anh-lite@local");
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
    File target = new File(path);
    if (!target.isAbsolute()) target = new File(externalRoot, path);
    target = target.getCanonicalFile();
    if (!target.toPath().startsWith(externalRoot.toPath())) throw new SecurityException("工作区必须位于已授权的外部存储目录");
    if (!target.exists() && !target.mkdirs()) throw new IllegalStateException("无法创建工作区目录");
    if (!target.isDirectory()) throw new IllegalArgumentException("工作区路径不是目录");
    return target;
  }

  private Repository openRepository(File workspace) throws Exception {
    return new FileRepositoryBuilder().findGitDir(workspace).setWorkTree(workspace).build();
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

  private JSObject statusPayload(Repository repository, Status status) throws Exception {
    String branch = currentBranch(repository);
    BranchTrackingStatus tracking = BranchTrackingStatus.of(repository, branch);
    Set<String> changed = new LinkedHashSet<>();
    changed.addAll(status.getAdded());
    changed.addAll(status.getChanged());
    changed.addAll(status.getModified());
    changed.addAll(status.getRemoved());
    changed.addAll(status.getMissing());
    changed.addAll(status.getUntracked());
    changed.addAll(status.getConflicting());
    JSObject result = new JSObject();
    result.put("configured", repository.getConfig().getString("remote", "origin", "url") != null);
    result.put("branch", branch);
    result.put("ahead", tracking == null ? 0 : tracking.getAheadCount());
    result.put("behind", tracking == null ? 0 : tracking.getBehindCount());
    result.put("changed", changed.size());
    result.put("clean", status.isClean());
    result.put("files", new JSArray(changed.toArray(new String[0])));
    result.put("conflicts", new JSArray(status.getConflicting().toArray(new String[0])));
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
