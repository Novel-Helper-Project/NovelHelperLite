/** Monaco's implementation has no declaration at this test-only deep import. */
declare module 'monaco-editor/esm/vs/base/common/uri.js' {
  import type { Uri } from 'monaco-editor';
  export const URI: typeof Uri;
}
