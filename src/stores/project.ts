import { reactive } from 'vue';
import { codeConfiguration } from 'src/services/codeConfiguration';
import type { FsEntry } from 'src/services/filesystem';
import { createAnhProjectTextBatch } from 'src/anh/projectTextFile';
import { CancellationTokenSource } from 'src/services/codeRuntimePrimitives';
import {
  getCodeProjectStatus,
  initializeCodeProject,
  type CodeProjectStatus,
  type InitializeProjectInput,
} from 'src/services/projectCompatibility';

type ProjectState = {
  root: FsEntry | null;
  status: CodeProjectStatus | null;
  loading: boolean;
  error: string;
};

const state = reactive<ProjectState>({
  root: null,
  status: null,
  loading: false,
  error: '',
});

let refreshSequence = 0;
let rootRevision = 0;
let initializationRunning = false;

async function refresh(): Promise<CodeProjectStatus | null> {
  const sequence = ++refreshSequence;
  state.loading = true;
  state.error = '';
  try {
    const status = await getCodeProjectStatus(state.root);
    if (sequence === refreshSequence) state.status = status;
    return status;
  } catch (error) {
    if (sequence === refreshSequence) {
      state.error = error instanceof Error ? error.message : String(error);
      state.status = null;
    }
    return null;
  } finally {
    if (sequence === refreshSequence) state.loading = false;
  }
}

async function setRoot(root: FsEntry | null): Promise<void> {
  const revision = ++rootRevision;
  state.root = root;
  state.status = null;
  await refresh();
  if (rootRevision !== revision) return;
  try { await codeConfiguration.setRoot(root); }
  catch (error) { if (rootRevision === revision) state.error = String(error); }
}

async function initialize(input: InitializeProjectInput): Promise<CodeProjectStatus> {
  if (!state.root) throw new Error('请先打开一个工作区');
  if (initializationRunning) throw new Error('项目初始化正在执行，请稍候');
  const root = state.root, revision = rootRevision, batch = createAnhProjectTextBatch();
  const cancellation = new CancellationTokenSource();
  const current = () => state.root === root && rootRevision === revision && batch.root === root && batch.isCurrent();
  const assert = () => { if (!current()) throw new Error('工作区已切换，请重新打开初始化向导'); };
  initializationRunning = true;
  ++refreshSequence;
  state.loading = true;
  state.error = '';
  try {
    const status = await initializeCodeProject(root, input, {
      assertCurrent: assert,
      apply: (plan) => batch.write(plan.changes, plan.expected, cancellation.token),
    });
    assert();
    state.status = status;
    return status;
  } catch (error) {
    if (current()) state.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    cancellation.dispose();
    initializationRunning = false;
    if (current()) state.loading = false;
  }
}

export function useProjectStore() {
  return { state, setRoot, refresh, initialize };
}
