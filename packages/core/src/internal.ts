// The flow vocabulary, deliberately off the main barrel: a harness is driven
// through `HarnessEnvironment.action`, so nothing an author writes needs a
// `FlowBuilder`. Only a backend that records steps — Playwright, whose unit is
// the flow itself — imports from here, and it keeps the builder module-private
// rather than exposing a `createFlow` member. See flow.mdx.
export {
  DEFAULT_FLOW_TIMEOUT_MS,
  FlowBuilder,
  sequentialExecutor,
} from './flow.ts';
export type {
  FlowContext,
  FlowExecutor,
  FlowReads,
  FlowStep,
} from './flow.ts';