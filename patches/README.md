# Monaco deferred content batches

`monaco-editor+0.55.1.patch` fixes the inline completion consumer of combined text/EOL undo and redo events. Monaco's deferred emitter concatenates sequential content-event batches. Their offsets use different document versions. Treating all changes as a single simultaneous StringEdit throws `Edits must be disjoint and sorted`.

The event already provides `detailedReasonsChangeLengths`, preserving the boundaries. Pass those lengths to `offsetEditFromContentChanges`; reverse simultaneous changes within each batch, then use Monaco's own `StringEdit.compose` to compose sequential batches. The fallback without metadata remains unchanged. No completion feature, error reporting, content event, undo entry or document data is disabled or replaced.

Monaco is pinned to 0.55.1. `build:compat` applies this patch with `patch-package --error-on-fail`, covering postinstall, dev, test and production builds. A patch mismatch fails explicitly. On a Monaco upgrade, inspect the upstream converter and consumer and rerun the regression/browser checks before updating or removing the patch. The latest registry version inspected during diagnosis (0.57.0) still used the unpartitioned consumer, so a version upgrade alone was not adopted as a fix.

`test/monacoContentBatches.test.ts` executes the actual dependency converter and its real StringEdit implementation, covering the original failure, simultaneous edits, sequential coordinate spaces, Unicode, length changes and LF/CRLF directions. `test/browser/codeActionResources.html` exercises actual Monaco split views and keyboard undo/redo in a disposable OPFS Code project.
