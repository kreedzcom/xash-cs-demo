
// Mount the demo and its assets before the engine enters its main loop.
export default async function createViewer(options) {
  const Module = await createXash({ ...options, noInitialRun: true });
  return { Module, FS: Module.FS, start: () => Module.callMain(options.arguments) };
}
