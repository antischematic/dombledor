<p align="center"><img src="logo.svg" width="128" alt="dombledor"></p>

# @antischematic/dombledor

Runner-agnostic locators, harnesses and loaders for browser test authoring.
The core holds the query algebra, the harness/predicate contract, the `Action`
unit and the environment seam. Zero runtime dependencies and no runner types —
pair it with an adapter.

## Install

```sh
npm install @antischematic/dombledor
```

## Author a harness

A harness is a class with a `hostSelector` and generator methods. Generators,
not async functions: `await` is illegal inside them, and the adapter's drain
loop is what awaits each yielded `Action`.

```ts
import { HTMLHarness } from '@antischematic/dombledor';

export class Button extends HTMLHarness {
  static hostSelector = '[data-slot=button]';

  *state() {
    return {
      label: yield* this.textContent(),
      visible: yield* this.isVisible(),
    };
  }
}
```

## Resolve one

Resolution needs an adapter, because only a backend knows what a locator and an
`Action` are:

```ts
import { PlaywrightEnvironment } from '@antischematic/dombledor-playwright';

const environment = PlaywrightEnvironment.fromPage(page);
const save = environment.getHarness(Button.with('Save'));

await save.click();
```

`getHarness(...)` takes any number of queries; they race and the first match
wins. `Button.with(...)` builds a query from text, from a `HarnessFilters`
object (`{ role: 'dialog' }`), or from a descendant harness query.

## Surface

`Harness`, `HTMLHarness`, `HarnessEnvironment`, `QueryRoot`, `HarnessLoader`,
`HarnessPredicate`, `HarnessQuery`, `HarnessFilters`, `HarnessFor`,
`Drainable`, `Action`, `TestLocator`, `parseKey`, `FlowTimeoutError`, and the
option types their signatures mention. Each source file has an adjacent `.mdx`
recording the design decisions behind it.

`@antischematic/dombledor/internal` is a second entry point holding the
execution vocabulary (`FlowBuilder`, `FlowStep`, `FlowExecutor`, `FlowReads`,
`sequentialExecutor`, `DEFAULT_FLOW_TIMEOUT_MS`). Only an adapter imports it;
a harness composes `yield*` and never touches it.

## Notes

- ESM only, `target: es2022`, shipped with source maps and declarations.
- No dependencies. Both adapters list this package as a **peer** dependency,
  so install it explicitly alongside whichever adapter you use.