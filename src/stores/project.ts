import { reactive } from 'vue';
import type { FsEntry } from 'src/services/filesystem';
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
  state.root = root;
  state.status = null;
  await refresh();
}

async function initialize(input: InitializeProjectInput): Promise<CodeProjectStatus> {
  if (!state.root) throw new Error('请先打开一个工作区');
  state.loading = true;
  state.error = '';
  try {
    const status = await initializeCodeProject(state.root, input);
    state.status = status;
    return status;
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    state.loading = false;
  }
}

export function useProjectStore() {
  return { state, setRoot, refresh, initialize };
}
