/** Milkdown's timers must finish initializing before teardown removes them. */
export function startMilkdownLifecycle(editor: {
  create(): Promise<unknown>;
  destroy(): Promise<unknown>;
}) {
  const ready = Promise.resolve().then(() => editor.create());
  let disposal: Promise<void> | undefined;
  return {
    ready,
    dispose(): Promise<void> {
      return (disposal ??= ready
        .catch(() => undefined)
        .then(async () => {
          await editor.destroy();
        }));
    },
  };
}
