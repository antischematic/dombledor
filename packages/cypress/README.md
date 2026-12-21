<p align="center"><img src="logo.svg" width="128" alt="dombledor"></p>

# @antischematic/dombledor-cypress

The Cypress adapter for `@antischematic/dombledor`. Harnesses compile into the
Cypress queue rather than into promises, so a composed sequence stays one flat
pipeline and the runner keeps its retry budget.

## Install

```sh
npm install @antischematic/dombledor @antischematic/dombledor-cypress
```

`@antischematic/dombledor` and `cypress` are **peer dependencies**.
`dom-accessibility-api` is the one direct dependency.

## Use

```ts
import { HTMLHarness } from '@antischematic/dombledor';
import { getHarness } from '@antischematic/dombledor-cypress';

class Button extends HTMLHarness {
  static hostSelector = '[data-slot=button]';
}

it('clicks through the harness', () => {
  cy.visit('/');
  const save = getHarness(Button.with('Save'));

  save.should('be.visible');
  save.click().then(() => {
    cy.window().its('clicks').should('deep.equal', ['save']);
  });
});
```

`getHarness` is the test author's entry point: a harness resolved against the
global `cy`, with no environment to build and nothing to await. `getLoader`
does the same from a root query. Test bodies author with native `cy.*`
commands and harness methods, and never `await`.

Raw Cypress commands hang straight off a harness (`should`, `invoke`, `get`,
…) — they are forwarded to the host's element chainable, strict and lazy. A
harness authoring method that must work as a **bare statement** is a generator:
`*close() { yield* this.getHarness(Closer).click(); }`.

## Notes

- No promise crosses the adapter boundary. The `action` seam composes
  **chainables**, because a `then` callback returning a Promise pauses the
  Cypress queue.
- `@antischematic/dombledor-cypress/internal` exports `CYPRESS_QUEUE` — the
  symbol a spec uses to link a raw `Action` onto the queue. Test bodies do not
  need it; `getHarness` already does.
- `overwriteNativeGetByRole()` registers an opt-in overwrite of `cy.getByRole`
  with the harness engine; options the harness cannot express fall back to the
  captured native implementation.
- A negative outcome is asserted from a `cy.on('fail')` handler — a failing
  command skips every later command, so nothing queued behind it can run.
- ESM only, shipped with source maps and declarations.