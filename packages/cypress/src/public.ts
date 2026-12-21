// The published surface: the test author's entry points plus the types their
// signatures mention. Adapter internals (the scan op list, the queue and
// chainable symbols, the drain pump) stay on deep source paths — see
// environment.mdx.

export type {
  CypressAction,
  CypressAuthoring,
  CypressChainable,
  CypressCommands,
  CypressGlobal,
  CypressHarnessFor,
  CypressLoader,
  CypressRuntime,
} from './environment.ts';

export {
  CypressEnvironment,
  CypressLocator,
  getHarness,
  getLoader,
  overwriteNativeGetByRole,
} from './environment.ts';