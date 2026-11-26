declare module 'wasm-git-fsa/lg2_fsa_jspi.mjs' {
  export interface WasmGitFsaModule {
    fsaRoot: string;
    fsaMount(host: unknown): void;
    fsaInvalidateWorkingTree(): void;
    fsaClearAll(): void;
    callMain(args: string[]): Promise<number>;
    callAnhJson<T>(
      fnName: string,
      argTypes: ReadonlyArray<'string' | 'number'>,
      args: readonly unknown[],
    ): Promise<T>;
  }
  const createWasmGitModule: (options?: Record<string, unknown>) => Promise<WasmGitFsaModule>;
  export default createWasmGitModule;
}

declare module 'wasm-git-fsa/lg2_fsa_jspi.wasm?url' {
  const wasmUrl: string;
  export default wasmUrl;
}
