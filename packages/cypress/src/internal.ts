// A named subpath, not the main barrel: the conformance suite drives the queue
// directly, and routing it through the package keeps one instance of the
// environment module in any runner.
export { CYPRESS_QUEUE } from './environment.ts';